import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { LandingHeader } from "@/components/marketing/landing-header";
import { LandingFooter } from "@/components/marketing/landing-footer";
import { BLOG_POSTS } from "@/lib/blog-posts";
import { SITE_URL } from "@/lib/site";

export const metadata: Metadata = {
  title: "Reigel Blog — Technical SEO, AI Visibility & Organic Growth Guides",
  description:
    "Practical guides on technical SEO, JavaScript rendering, Google Search Console, and AI visibility (ChatGPT & Perplexity) for Indian businesses.",
  alternates: { canonical: `${SITE_URL}/blog` },
};

export default function BlogIndexPage() {
  return (
    <div className="min-h-screen bg-surface-0 text-brand-950">
      <LandingHeader />
      <main className="mx-auto max-w-4xl px-6 py-20">
        <div className="text-center">
          <span className="inline-flex items-center rounded-full border border-brand-200 bg-surface-1 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-brand-700">
            Reigel Blog
          </span>
          <h1 className="mt-5 text-4xl font-bold tracking-tight sm:text-5xl">
            SEO &amp; AI Visibility Guides
          </h1>
          <p className="mx-auto mt-4 max-w-2xl text-base text-brand-600">
            Actionable playbooks for Indian businesses, D2C brands, and agencies.
          </p>
        </div>

        <div className="mt-14 space-y-6">
          {BLOG_POSTS.map((post) => (
            <Link
              key={post.slug}
              href={`/blog/${post.slug}`}
              className="block rounded-2xl border border-brand-200/80 bg-surface-1 p-6 transition hover:border-brand-300"
            >
              <div className="flex items-center gap-3 text-xs text-brand-500">
                <span className="font-semibold text-brand-800">{post.category}</span>
                <span>·</span>
                <span>{post.readTime}</span>
              </div>
              <h2 className="mt-2 text-xl font-bold text-brand-950">
                {post.title}
              </h2>
              <p className="mt-2 text-sm text-brand-600">{post.description}</p>
              <span className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-brand-900">
                Read guide <ArrowRight size={14} />
              </span>
            </Link>
          ))}
        </div>
      </main>
      <LandingFooter />
    </div>
  );
}
