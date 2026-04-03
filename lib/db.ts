import initSqlJs, { Database, SqlJsStatic } from "sql.js"
import fs from "fs"
import path from "path"

// 数据库文件路径
const DB_PATH = path.join(process.cwd(), "data", "review.db")

// 使用 globalThis 共享缓存，解决 Next.js 不同路由模块实例隔离的问题
const globalForDb = globalThis as unknown as {
  dbInstance: Database | null
  sqlEngine: SqlJsStatic | null
}
if (!globalForDb.dbInstance) globalForDb.dbInstance = null
if (!globalForDb.sqlEngine) globalForDb.sqlEngine = null

/**
 * 初始化 SQL.js
 */
async function initSqlJsEngine(): Promise<SqlJsStatic> {
  if (globalForDb.sqlEngine) return globalForDb.sqlEngine

  // 在服务端加载 WASM 文件
  const wasmBinary = fs.readFileSync(
    path.join(process.cwd(), "public", "wasm", "sql-wasm.wasm")
  )

  globalForDb.sqlEngine = await initSqlJs({
    wasmBinary: wasmBinary.buffer as ArrayBuffer,
  })
  return globalForDb.sqlEngine
}

/**
 * 获取数据库实例
 */
export async function getDatabase(): Promise<Database> {
  if (globalForDb.dbInstance) {
    console.log("[DB] 返回缓存的数据库实例")
    return globalForDb.dbInstance
  }

  console.log("[DB] 缓存为空，从文件加载数据库...")
  const SQL = await initSqlJsEngine()

  // 确保数据目录存在
  const dataDir = path.dirname(DB_PATH)
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true })
  }

  // 尝试加载现有数据库
  if (fs.existsSync(DB_PATH)) {
    const buffer = fs.readFileSync(DB_PATH)
    globalForDb.dbInstance = new SQL.Database(buffer)
    console.log(`[DB] 从文件加载数据库成功，文件大小: ${buffer.length} 字节`)
  } else {
    globalForDb.dbInstance = new SQL.Database()
    // 创建表结构
    createTables(globalForDb.dbInstance)
    saveDatabase()
    console.log("[DB] 创建新数据库")
  }

  console.log("数据库初始化成功")
  return globalForDb.dbInstance
}

/**
 * 保存数据库到文件
 */
export function saveDatabase(): void {
  if (!globalForDb.dbInstance) {
    console.log("[DB] saveDatabase: 数据库实例为空，跳过保存")
    return
  }

  const data = globalForDb.dbInstance.export()
  const buffer = Buffer.from(data)
  fs.writeFileSync(DB_PATH, buffer)
  console.log(`[DB] 数据库已保存到文件，大小: ${buffer.length} 字节`)
}

/**
 * 创建表结构
 */
function createTables(db: Database): void {
  db.run(`
    CREATE TABLE IF NOT EXISTS review_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      filename TEXT NOT NULL,
      file_size INTEGER,
      profession_types TEXT,
      document_content TEXT,
      review_result TEXT NOT NULL,
      review_conclusion TEXT,
      knowledge_file TEXT,
      tokens_used INTEGER,
      model_name TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `)

  // 创建索引
  db.run(`CREATE INDEX IF NOT EXISTS idx_created_at ON review_records(created_at)`)
  db.run(`CREATE INDEX IF NOT EXISTS idx_profession_types ON review_records(profession_types)`)

  // 迁移：为已有数据库添加 model_name 列
  try {
    db.run(`ALTER TABLE review_records ADD COLUMN model_name TEXT`)
  } catch {
    // 列已存在，忽略
  }

  console.log("数据库表创建成功")
}

/**
 * 关闭数据库连接
 */
export function closeDatabase(): void {
  if (globalForDb.dbInstance) {
    saveDatabase()
    globalForDb.dbInstance.close()
    globalForDb.dbInstance = null
    console.log("数据库连接已关闭")
  }
}

// 审核记录接口
export interface ReviewRecord {
  id: number
  filename: string
  file_size: number | null
  profession_types: string | null
  document_content: string | null
  review_result: string
  review_conclusion: string | null
  knowledge_file: string | null
  tokens_used: number | null
  model_name: string | null
  created_at: string
}

// 创建审核记录的输入接口
export interface CreateReviewInput {
  filename: string
  file_size?: number
  profession_types?: string[]
  document_content?: string
  review_result: string
  review_conclusion?: string
  knowledge_file?: string
  tokens_used?: number
  model_name?: string
}

/**
 * 保存审核记录
 */
export async function saveReviewRecord(input: CreateReviewInput): Promise<number> {
  console.log(`[DB] 开始保存审核记录: ${input.filename}`)
  const db = await getDatabase()

  // 先清理旧记录，避免刚插入的记录被误删
  console.log("[DB] 开始清理旧记录...")
  await cleanupOldRecords()
  console.log("[DB] 旧记录清理完成")

  db.run(
    `INSERT INTO review_records
     (filename, file_size, profession_types, document_content, review_result, review_conclusion, knowledge_file, tokens_used, model_name, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', 'localtime'))`,
    [
      input.filename,
      input.file_size || null,
      input.profession_types ? JSON.stringify(input.profession_types) : null,
      input.document_content || null,
      input.review_result,
      input.review_conclusion || null,
      input.knowledge_file || null,
      input.tokens_used || null,
      input.model_name || null,
    ]
  )
  console.log("[DB] INSERT 语句执行完成")

  // 先保存到磁盘，再清除缓存
  saveDatabase()
  console.log("[DB] saveDatabase() 调用完成")

  // 清除缓存，确保其他路由能从磁盘读取最新数据
  globalForDb.dbInstance = null
  console.log("[DB] 缓存已清除")

  // 从磁盘重新加载验证
  const db2 = await getDatabase()
  const result = db2.exec("SELECT MAX(id) FROM review_records")
  const id = (result[0]?.values[0]?.[0] as number) || 0
  console.log(`[DB] 插入记录 ID: ${id}`)

  // 验证插入是否成功
  const verifyResult = db2.exec("SELECT COUNT(*) FROM review_records")
  const totalCount = (verifyResult[0]?.values[0]?.[0] as number) || 0
  console.log(`[DB] 当前总记录数: ${totalCount}`)

  return id
}

/**
 * 获取审核记录列表（分页）
 */
export async function getReviewRecords(
  page: number = 1,
  pageSize: number = 10,
  filters?: {
    professionType?: string
    keyword?: string
  }
): Promise<{ records: ReviewRecord[]; total: number }> {
  console.log(`[DB] getReviewRecords 被调用: page=${page}, pageSize=${pageSize}`)
  const db = await getDatabase()
  const offset = (page - 1) * pageSize

  let whereClause = "1=1"
  const params: (string | number)[] = []

  if (filters?.professionType) {
    whereClause += " AND profession_types LIKE ?"
    params.push(`%"${filters.professionType}"%`)
  }

  if (filters?.keyword) {
    whereClause += " AND filename LIKE ?"
    params.push(`%${filters.keyword}%`)
  }

  // 获取总数
  const countResult = db.exec(`SELECT COUNT(*) FROM review_records WHERE ${whereClause}`, params)
  const total = (countResult[0]?.values[0]?.[0] as number) || 0
  console.log(`[DB] 查询到总记录数: ${total}`)

  // 获取记录
  const recordsResult = db.exec(
    `SELECT id, filename, file_size, profession_types, document_content, review_result,
            review_conclusion, knowledge_file, tokens_used, model_name, created_at
     FROM review_records
     WHERE ${whereClause}
     ORDER BY created_at DESC
     LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  )

  const records: ReviewRecord[] = []
  if (recordsResult[0]) {
    for (const row of recordsResult[0].values) {
      records.push({
        id: row[0] as number,
        filename: row[1] as string,
        file_size: row[2] as number | null,
        profession_types: row[3] as string | null,
        document_content: row[4] as string | null,
        review_result: row[5] as string,
        review_conclusion: row[6] as string | null,
        knowledge_file: row[7] as string | null,
        tokens_used: row[8] as number | null,
        model_name: row[9] as string | null,
        created_at: row[10] as string,
      })
    }
  }

  console.log(`[DB] 返回 ${records.length} 条记录`)
  return { records, total }
}

/**
 * 获取单条审核记录
 */
export async function getReviewRecordById(id: number): Promise<ReviewRecord | null> {
  const db = await getDatabase()

  const result = db.exec(
    `SELECT id, filename, file_size, profession_types, document_content, review_result,
            review_conclusion, knowledge_file, tokens_used, model_name, created_at
     FROM review_records
     WHERE id = ?`,
    [id]
  )

  if (!result[0] || result[0].values.length === 0) {
    return null
  }

  const row = result[0].values[0]
  return {
    id: row[0] as number,
    filename: row[1] as string,
    file_size: row[2] as number | null,
    profession_types: row[3] as string | null,
    document_content: row[4] as string | null,
    review_result: row[5] as string,
    review_conclusion: row[6] as string | null,
    knowledge_file: row[7] as string | null,
    tokens_used: row[8] as number | null,
    model_name: row[9] as string | null,
    created_at: row[10] as string,
  }
}

/**
 * 删除审核记录
 */
export async function deleteReviewRecord(id: number): Promise<boolean> {
  const db = await getDatabase()

  db.run("DELETE FROM review_records WHERE id = ?", [id])
  saveDatabase()

  return true
}

/**
 * 清理旧记录（保留最新100条，删除30天前的记录）
 */
export async function cleanupOldRecords(): Promise<void> {
  console.log("[DB] cleanupOldRecords 开始执行...")
  const db = await getDatabase()

  // 先检查当前记录数
  const countResult = db.exec("SELECT COUNT(*) FROM review_records")
  const currentCount = (countResult[0]?.values[0]?.[0] as number) || 0
  console.log(`[DB] 当前记录数: ${currentCount}`)

  // 如果记录数不超过100条，只删除30天前的记录
  if (currentCount <= 100) {
    db.run(
      "DELETE FROM review_records WHERE created_at < datetime('now', '-30 days', 'localtime')"
    )
    console.log("[DB] 记录数<=100，只删除30天前的记录")
  } else {
    // 如果记录数超过100条，只保留最新的100条
    db.run(
      `DELETE FROM review_records
       WHERE id NOT IN (
         SELECT id FROM review_records
         ORDER BY created_at DESC
         LIMIT 100
       )`
    )
    console.log("[DB] 记录数>100，只保留最新100条")
  }

  saveDatabase()
  console.log("[DB] cleanupOldRecords 完成")
}

/**
 * 从审核报告文本中提取指定节的内容
 */
function extractSectionContent(report: string, sectionNumber: number): string {
  const pattern = new RegExp(
    `##\\s*${sectionNumber}\\.[^\\n]*\\n([\\s\\S]*?)(?=##\\s*\\d+\\.|$)`,
    "i"
  )
  const match = report.match(pattern)
  return match ? match[1].trim() : ""
}

/**
 * 统计指定节文本中审核意见的条数
 */
function countReviewIssues(sectionContent: string): number {
  const matches = sectionContent.match(/审核意见\s*\d+/g)
  return matches ? matches.length : 0
}

/**
 * 判断指定节是否有实质内容（非空、非占位文字）
 */
function hasSubstantiveContent(sectionContent: string): boolean {
  if (!sectionContent) return false
  const placeholderPatterns = [
    /^[\s\n]*$/,
    /^（[^）]*）[\s\n]*$/,
    /^\（[^）]*\）[\s\n]*$/,
  ]
  for (const pattern of placeholderPatterns) {
    if (pattern.test(sectionContent)) return false
  }
  return sectionContent.replace(/[\s\n\-—]/g, "").length > 5
}

/**
 * 从审核报告中提取结论（基于报告结构化内容判定）
 */
export function extractConclusion(reviewResult: string): string {
  // 解析各节内容
  const section2 = extractSectionContent(reviewResult, 2) // 通用性审核
  const section3 = extractSectionContent(reviewResult, 3) // 严重缺陷审核
  const section4 = extractSectionContent(reviewResult, 4) // 内容完整性审核
  const section5 = extractSectionContent(reviewResult, 5) // 专业性审核

  // 判断是否为危大工程：第3节或第4节有实质内容
  const isWeida = hasSubstantiveContent(section3) || hasSubstantiveContent(section4)

  if (isWeida) {
    // 危大工程判定路径
    const hasSeriousDefects = hasSubstantiveContent(section3)
    if (hasSeriousDefects) {
      return "不合规"
    }

    const issueCount = countReviewIssues(section2) + countReviewIssues(section4) + countReviewIssues(section5)
    if (issueCount > 10) return "不合规"
    if (issueCount >= 7) return "部分合规"
    return "合规"
  } else {
    // 非危大工程判定路径（只数第2节和第5节）
    const issueCount = countReviewIssues(section2) + countReviewIssues(section5)
    if (issueCount > 10) return "不合规"
    if (issueCount >= 6) return "部分合规"
    return "合规"
  }
}
