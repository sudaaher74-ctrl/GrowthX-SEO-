import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Bot, CheckCircle2, MapPin, Search, TrendingUp } from "lucide-react";
import { LandingHeader } from "@/components/marketing/landing-header";
import { LandingFooter } from "@/components/marketing/landing-footer";
import { SITE_URL } from "@/lib/site";

export const metadata: Metadata = {
  title: "Best SEO & AI Visibility Software in Bangalore | Reigel",
  description:
    "Grow organic leads and AI search visibility in Bangalore. Reigel helps Bengaluru SaaS companies, D2C brands, and agencies rank on Google, ChatGPT, and Perplexity.",
  alternates: {
    canonical: `${SITE_URL}/seo-software-bangalore`,
  },
  openGraph: {
    title: "Best SEO & AI Visibility Software in Bangalore | Reigel",
    description:
      "Technical website audits, Search Console & GA4 intelligence, and AI visibility tracking built for Bangalore teams.",
    url: `${SITE_URL}/seo-software-bangalore`,
    type: "website",
  },
};

const HIGHLIGHTS = [
  {
    icon: MapPin,
    title: "Bangalore & Global SaaS Demand",
    desc: "Analyze where your organic traffic comes from across Bengaluru and global markets, and build an organic plan for high-intent segments you are missing.",
  },
  {
    icon: Bot,
    title: "AI Engine Visibility (GEO)",
    desc: "Track how ChatGPT, Gemini, Claude, and Perplexity mention, cite, and recommend your product—with per-model denominators and actionable schema fixes.",
  },
  {
    icon: Search,
    title: "Selective JS Rendering for Modern Apps",
    desc: "Built for Next.js, React, and Vue sites: selective headless rendering at low INR cost, plus exact developer fix briefs.",
  },
  {
    icon: TrendingUp,
    title: "Sustainable Growth Beyond Paid Ads",
    desc: "Reduce dependency on expensive paid acquisition by turning technical fixes and competitor gaps into compounding organic traffic.",
  },
];

export default function SeoSoftwareBangalorePage() {
  return (
    <div className="min-h-screen bg-surface-0 text-brand-950">
      <LandingHeader />

      <main className="mx-auto max-w-5xl px-6 py-20">
        <div className="text-center">
          <span className="inline-flex items-center rounded-full border border-brand-200 bg-surface-1 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-brand-700">
            Bangalore · SEO &amp; AI Visibility
          </span>
          <h1 className="mt-5 text-4xl font-bold tracking-tight text-brand-950 sm:text-5xl">
            SEO &amp; AI Visibility Software for Bangalore Teams
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-lg text-brand-600">
            Built for Bengaluru SaaS startups, D2C brands, and agencies—audit
            JavaScript sites, close competitor gaps, and track ChatGPT &amp;
            Perplexity recommendations.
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
            Why Bangalore Teams Switch to Reigel
          </h2>
          <ul className="mt-6 grid gap-3 sm:grid-cols-2">
            {[
              "Selective JS rendering at a fraction of US tool pricing",
              "Separates mentioned, cited, and recommended AI metrics",
              "Verifies every deployed fix automatically on re-crawl",
              "Generates Before & After Monthly Growth Reports",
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
