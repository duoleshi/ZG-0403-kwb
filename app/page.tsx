import { Header, Hero, Stats, Features, FAQ, Footer } from "@/components/landing"
import { Blog } from "@/components/landing/blog"

export default function HomePage() {
  return (
    <div className="flex min-h-screen flex-col">
      <Header />
      <main className="flex-1">
        <Hero />
        <Stats />
        <Features />
        <Blog />
        <FAQ />
      </main>
      <Footer />
    </div>
  )
}
