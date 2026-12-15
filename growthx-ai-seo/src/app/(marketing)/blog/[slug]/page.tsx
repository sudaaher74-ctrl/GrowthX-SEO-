import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { LandingHeader } from "@/components/marketing/landing-header";
import { LandingFooter } from "@/components/marketing/landing-footer";
import { BLOG_POSTS } from "@/lib/blog-posts";
import { SITE_URL } from "@/lib/site";

export function generateStaticParams() {
  return BLOG_POSTS.map((post) => ({ slug: post.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const post = BLOG_POSTS.find((p) => p.slug === slug);
  if (!post) return {};
  return {
    title: `${post.title} | Reigel Blog`,
    description: post.description,
    alternates: { canonical: `${SITE_URL}/blog/${post.slug}` },
  };
}

export default async function BlogPostPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const post = BLOG_POSTS.find((p) => p.slug === slug);
  if (!post) notFound();

  return (
    <div className="min-h-screen bg-surface-0 text-brand-950">
      <LandingHeader />
      <main className="mx-auto max-w-3xl px-6 py-20">
        <Link
          href="/blog"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-600 hover:text-brand-950"
        >
          <ArrowLeft size={14} /> Back to Blog
        </Link>

        <div className="mt-6 flex items-center gap-3 text-xs text-brand-500">
          <span className="font-semibold text-brand-800">{post.category}</span>
          <span>·</span>
          <span>{post.readTime}</span>
          <span>·</span>
          <span>{post.publishedAt}</span>
        </div>

        <h1 className="mt-3 text-3xl font-bold tracking-tight sm:text-4xl">
          {post.title}
        </h1>
        <p className="mt-4 text-lg text-brand-600">{post.description}</p>

        <div className="mt-10 space-y-8">
          {post.sections.map((section) => (
            <section key={section.heading}>
              <h2 className="text-xl font-semibold text-brand-950">
                {section.heading}
              </h2>
              <p className="mt-2 text-base leading-relaxed text-brand-700">
                {section.body}
              </p>
            </section>
          ))}
        </div>

        <div className="mt-14 rounded-2xl border border-brand-200/80 bg-surface-1 p-8 text-center">
          <h2 className="text-xl font-bold text-brand-950">
            Ready to audit your website with Reigel?
          </h2>
          <div className="mt-5 flex justify-center gap-4">
            <Link
              href="/login"
              className="inline-flex items-center gap-2 rounded-xl bg-brand-950 px-6 py-3 text-sm font-semibold text-white hover:bg-brand-800"
            >
              Start Free Audit <ArrowRight size={16} />
            </Link>
          </div>
        </div>
      </main>
      <LandingFooter />
    </div>
  );
}
