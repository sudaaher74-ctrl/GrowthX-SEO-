import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, CheckCircle2, Eye, FileSearch, Radar, Swords } from "lucide-react";
import { LandingHeader } from "@/components/marketing/landing-header";
import { LandingFooter } from "@/components/marketing/landing-footer";
import { SITE_URL } from "@/lib/site";

export const metadata: Metadata = {
  title: "Competitor Intelligence & Content Gap Software in India | Reigel",
  description:
    "Compare your website against real competitors: uncover content and schema gaps, monitor rival updates with Rival Radar, and turn gaps into an Action Plan.",
  alternates: {
    canonical: `${SITE_URL}/features/competitor-intelligence`,
  },
  openGraph: {
    title: "Competitor Intelligence & Content Gap Software in India | Reigel",
    description:
      "See what verified competitors publish, where your content and schema fall short, and how to outrank them in Indian search.",
    url: `${SITE_URL}/features/competitor-intelligence`,
    type: "website",
  },
};

const HIGHLIGHTS = [
  {
    icon: Swords,
    title: "Side-by-Side Battleground",
    desc: "Compare your readable pages, content depth, and structured data coverage directly against tracked competitors—with clear crawl-coverage disclosure.",
  },
  {
    icon: FileSearch,
    title: "Evidence-Backed Content & Schema Gaps",
    desc: "Spot specific topics, product/service pages, and FAQ/Product schema that competitors have and your site is missing, backed by exact crawled URLs.",
  },
  {
    icon: Radar,
    title: "Rival Radar Monitoring",
    desc: "Track when competitors add new pages or shift their positioning so your team can respond early.",
  },
  {
    icon: Eye,
    title: "Built for Indian Market Realities",
    desc: "Distinguishes true local and D2C competitors from directories, news sites, or app stores—so your Action Plan focuses on real rivals.",
  },
];

export default function CompetitorIntelligenceFeaturePage() {
  return (
    <div className="min-h-screen bg-surface-0 text-brand-950">
      <LandingHeader />

      <main className="mx-auto max-w-5xl px-6 py-20">
        <div className="text-center">
          <span className="inline-flex items-center rounded-full border border-brand-200 bg-surface-1 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-brand-700">
            Reigel Competitor Intelligence
          </span>
          <h1 className="mt-5 text-4xl font-bold tracking-tight text-brand-950 sm:text-5xl">
            See Exactly Why Competitors Outrank You—and Close the Gap
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-lg text-brand-600">
            Reigel crawls your tracked competitors, separates real business rivals
            from directories, and turns content and schema gaps into concrete
            pages you can publish.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-4">
            <Link
              href="/login"
              className="inline-flex items-center gap-2 rounded-xl bg-brand-950 px-6 py-3 text-sm font-semibold text-white transition hover:bg-brand-800"
            >
              Analyze Your Competitors <ArrowRight size={16} />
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
            From Competitor Insights to Published Fixes
          </h2>
          <ul className="mt-6 grid gap-3 sm:grid-cols-2">
            {[
              "Discloses partial/blocked competitor crawls instead of guessing",
              "Separates verified competitors from cited sources & directories",
              "Stages high-impact content & schema briefs into Action Plan",
              "Tracks before-and-after progress in your Monthly Report",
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
