import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Bot, CheckCircle2, MapPin, Search, TrendingUp } from "lucide-react";
import { LandingHeader } from "@/components/marketing/landing-header";
import { LandingFooter } from "@/components/marketing/landing-footer";
import { SITE_URL } from "@/lib/site";

export const metadata: Metadata = {
  title: "Best SEO & AI Visibility Software in Pune | Reigel",
  description:
    "Grow organic leads and AI search visibility in Pune. Reigel helps Pune SaaS startups, D2C brands, and local businesses rank on Google, ChatGPT, and Perplexity.",
  alternates: {
    canonical: `${SITE_URL}/seo-software-pune`,
  },
  openGraph: {
    title: "Best SEO & AI Visibility Software in Pune | Reigel",
    description:
      "Technical website audits, Search Console & GA4 intelligence, and AI visibility tracking built for Pune businesses.",
    url: `${SITE_URL}/seo-software-pune`,
    type: "website",
  },
};

const HIGHLIGHTS = [
  {
    icon: MapPin,
    title: "Pune Local & Pan-India Demand",
    desc: "See which Pune neighborhoods and search queries bring traffic—and build targeted organic pages for areas where you have zero visibility yet.",
  },
  {
    icon: Bot,
    title: "AI Search & Citation Tracking",
    desc: "Measure how ChatGPT, Gemini, Claude, and Perplexity mention or recommend your Pune business, and fix missing schema and /llms.txt signals.",
  },
  {
    icon: Search,
    title: "JS Rendering & Technical SEO in INR",
    desc: "Audit React, Next.js, and static websites at affordable INR pricing, with exact fix steps and Before & After verification.",
  },
  {
    icon: TrendingUp,
    title: "Compounding Organic Leads",
    desc: "Build lasting search visibility that keeps bringing inquiries even when you scale back Meta or Google Ads.",
  },
];

export default function SeoSoftwarePunePage() {
  return (
    <div className="min-h-screen bg-surface-0 text-brand-950">
      <LandingHeader />

      <main className="mx-auto max-w-5xl px-6 py-20">
        <div className="text-center">
          <span className="inline-flex items-center rounded-full border border-brand-200 bg-surface-1 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-brand-700">
            Pune · SEO &amp; AI Visibility
          </span>
          <h1 className="mt-5 text-4xl font-bold tracking-tight text-brand-950 sm:text-5xl">
            SEO &amp; AI Visibility Software for Pune Businesses
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-lg text-brand-600">
            Help buyers in Pune find your business on Google, ChatGPT, and
            Perplexity—with evidence-backed audits, local traffic planning, and
            verified fixes.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-4">
            <Link
              href="/login"
              className="inline-flex items-center gap-2 rounded-xl bg-brand-950 px-6 py-3 text-sm font-semibold text-white transition hover:bg-brand-800"
            >
              Start Free Audit <ArrowRight size={16} />
            </Link>
            <Link
              href="/pricing"
              className="inline-flex items-center gap-2 rounded-xl border border-brand-200 bg-surface-1 px-6 py-3 text-sm font-semibold text-brand-900 transition hover:border-brand-300"
            >
              View Pricing
            </Link>
          </div>
        </div>

        <section className="mt-20 grid gap-6 sm:grid-cols-2">
          {HIGHLIGHTS.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="rounded-2xl border border-brand-200/80 bg-surface-1 p-6"
              >
                <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-brand-950/5 text-brand-900">
                  <Icon size={20} />
                </div>
                <h2 className="mt-4 text-lg font-semibold text-brand-950">
                  {item.title}
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-brand-600">
                  {item.desc}
                </p>
              </div>
            );
          })}
        </section>

        <section className="mt-16 rounded-2xl border border-brand-200/80 bg-surface-1 p-8">
          <h2 className="text-2xl font-bold text-brand-950">
            Built for Pune Startups, D2C &amp; Service Teams
          </h2>
          <ul className="mt-6 grid gap-3 sm:grid-cols-2">
            {[
              "Connects Search Console & GA4 for real Pune traffic insights",
              "Tracks brand mentions & citations across top AI engines",
              "Provides developer-ready fix briefs & live verification",
              "Generates client-ready Monthly Growth Reports in PDF",
            ].map((point) => (
              <li key={point} className="flex items-start gap-2.5 text-sm text-brand-700">
                <CheckCircle2 size={18} className="mt-0.5 shrink-0 text-success-600" />
                <span>{point}</span>
              </li>
            ))}
          </ul>
        </section>
      </main>

      <LandingFooter />
    </div>
  );
}
