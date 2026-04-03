import { notFound } from "next/navigation"
import Link from "next/link"
import { ArrowLeft } from "lucide-react"
import { createClient } from "@/lib/supabase-server"

export default async function BlogPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  const supabase = await createClient()
  const { data: blog } = await supabase
    .from("blogs")
    .select("*")
    .eq("id", id)
    .single()

  if (!blog) {
    notFound()
  }

  return (
    <div className="min-h-screen bg-background">
      <div className="mx-auto max-w-3xl px-4 py-12">
        <Link
          href="/#blog"
          className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground mb-8 transition-colors"
        >
          <ArrowLeft className="h-4 w-4" />
          返回首页
        </Link>

        <article>
          <header className="mb-8">
            <h1 className="text-3xl font-bold text-foreground md:text-4xl">
              {blog.title}
            </h1>
            <div className="mt-4 flex items-center gap-4 text-sm text-muted-foreground">
              <span>{blog.author}</span>
              <span>·</span>
              <span>{new Date(blog.created_at).toLocaleDateString("zh-CN")}</span>
            </div>
          </header>

          <div className="prose prose-neutral dark:prose-invert max-w-none">
            {blog.content.split("\n\n").map((paragraph: string, index: number) => (
              <p key={index} className="mb-4 leading-relaxed text-foreground/90">
                {paragraph}
              </p>
            ))}
          </div>
        </article>
      </div>
    </div>
  )
}
