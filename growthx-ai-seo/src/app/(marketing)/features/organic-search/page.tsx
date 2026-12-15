import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, BarChart3, CheckCircle2, Search, TrendingUp, Layers } from "lucide-react";
import { LandingHeader } from "@/components/marketing/landing-header";
import { LandingFooter } from "@/components/marketing/landing-footer";
import { SITE_URL } from "@/lib/site";

export const metadata: Metadata = {
  title: "Organic Search & Keyword Intelligence Software in India | Reigel",
  description:
    "Turn Google Search Console data into actionable growth: find striking-distance queries (pos 4–20), low-CTR pages, declining keywords, and cannibalization.",
  alternates: {
    canonical: `${SITE_URL}/features/organic-search`,
  },
  openGraph: {
    title: "Organic Search & Keyword Intelligence Software in India | Reigel",
    description:
      "Spot ranking opportunities, fix low-CTR titles, and capture Indian buyer search intent using live Search Console data.",
    url: `${SITE_URL}/features/organic-search`,
    type: "website",
  },
};

const HIGHLIGHTS = [
  {
    icon: TrendingUp,
    title: "Striking-Distance Queries (Pos 4–20)",
    desc: "Identify keywords already ranking on page 1–2 that need targeted title, heading, or content improvements to move into the top 3.",
  },
  {
    icon: Search,
    title: "Low-CTR & Declining Query Alerts",
    desc: "Catch pages with high impressions but low click-through rates, and spot ranking drops early before traffic disappears.",
  },
  {
    icon: Layers,
    title: "Cannibalization Detection",
    desc: "See when multiple URLs on your site split impressions for the same query so you can consolidate authority cleanly.",
  },
  {
    icon: BarChart3,
    title: "Indian Buyer Intent & Action Staging",
    desc: "Stage keyword and meta improvements directly into your Action Plan with clear, evidence-backed recommendations.",
  },
];

export default function OrganicSearchFeaturePage() {
  return (
    <div className="min-h-screen bg-surface-0 text-brand-950">
      <LandingHeader />

      <main className="mx-auto max-w-5xl px-6 py-20">
        <div className="text-center">
          <span className="inline-flex items-center rounded-full border border-brand-200 bg-surface-1 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-brand-700">
            Reigel Organic Search
          </span>
          <h1 className="mt-5 text-4xl font-bold tracking-tight text-brand-950 sm:text-5xl">
            Turn Search Console Data Into Real Ranking Wins
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-lg text-brand-600">
            Stop guessing which keywords to target. Reigel surfaces
            striking-distance queries, low-CTR pages, and declining rankings
            from your actual Google Search Console data.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-4">
            <Link
              href="/login"
              className="inline-flex items-center gap-2 rounded-xl bg-brand-950 px-6 py-3 text-sm font-semibold text-white transition hover:bg-brand-800"
            >
              Connect Search Console <ArrowRight size={16} />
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
            Built for Accuracy &amp; Transparency
          </h2>
          <ul className="mt-6 grid gap-3 sm:grid-cols-2">
            {[
              "Separates page URLs from search queries—no mixed metrics",
              "Shows exact reporting windows and Search Console averages",
              "Highlights rising and new queries tailored to Indian markets",
              "One-click staging into your Action Plan & Monthly Report",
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
