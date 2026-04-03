import Link from "next/link"
import { createClient } from "@/lib/supabase-server"

export async function Blog() {
  const supabase = await createClient()
  const { data: blogs } = await supabase
    .from("blogs")
    .select("id, title, summary, author, created_at")
    .order("created_at", { ascending: false })
    .limit(5)

  if (!blogs || blogs.length === 0) {
    return null
  }

  return (
    <section id="blog" className="py-16 md:py-24 bg-muted/30">
      <div className="mx-auto max-w-6xl px-4">
        <div className="mb-12 text-center">
          <h2 className="text-2xl font-bold text-foreground md:text-3xl">
            最新动态
          </h2>
          <p className="mt-3 text-muted-foreground">
            了解智能审核系统的最新资讯与使用技巧
          </p>
        </div>

        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {blogs.map((blog) => (
            <Link
              key={blog.id}
              href={`/blog/${blog.id}`}
              className="group rounded-xl border border-border/50 bg-card p-6 transition-all hover:border-primary/30 hover:shadow-md"
            >
              <h3 className="mb-2 font-semibold text-foreground group-hover:text-primary transition-colors">
                {blog.title}
              </h3>
              <p className="mb-4 text-sm leading-relaxed text-muted-foreground line-clamp-3">
                {blog.summary}
              </p>
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>{blog.author}</span>
                <span>
                  {new Date(blog.created_at).toLocaleDateString("zh-CN")}
                </span>
              </div>
            </Link>
          ))}
        </div>
      </div>
    </section>
  )
}
