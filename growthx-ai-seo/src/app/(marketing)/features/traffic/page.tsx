import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, CheckCircle2, FileText, Globe, Shield, Users } from "lucide-react";
import { LandingHeader } from "@/components/marketing/landing-header";
import { LandingFooter } from "@/components/marketing/landing-footer";
import { SITE_URL } from "@/lib/site";

export const metadata: Metadata = {
  title: "Website Traffic & GA4 Growth Intelligence in India | Reigel",
  description:
    "Combine GA4 and Google Search Console to measure human visits, city-level traffic across India, landing page performance, and downloadable growth reports.",
  alternates: {
    canonical: `${SITE_URL}/features/traffic`,
  },
  openGraph: {
    title: "Website Traffic & GA4 Growth Intelligence in India | Reigel",
    description:
      "Track real human visits, city-level demand, and landing-page conversions without confusing missing tracking with zero sales.",
    url: `${SITE_URL}/features/traffic`,
    type: "website",
  },
};

const HIGHLIGHTS = [
  {
    icon: Users,
    title: "Human Visits vs. Bot Noise",
    desc: "Filter out cloud/datacenter bot spikes so founders and marketing teams see real human engagement trends.",
  },
  {
    icon: Globe,
    title: "Target-Area Traffic Gap Planning",
    desc: "Compare where your traffic comes from against your target business cities and neighborhoods. If a target area has no traffic yet, Reigel builds a step-by-step organic plan to capture it.",
  },
  {
    icon: Shield,
    title: "Organic Growth That Lasts vs. Paid Ads",
    desc: "With Meta or Google Ads, traffic stops the moment you stop paying. Reigel helps you build compounding organic traffic in your target areas on a minimum budget.",
  },
  {
    icon: FileText,
    title: "Downloadable Traffic Growth Reports",
    desc: "Export clean PDF, Markdown, and CSV traffic reports with clear date windows, channel breakdowns, and next-step priorities.",
  },
];

export default function TrafficFeaturePage() {
  return (
    <div className="min-h-screen bg-surface-0 text-brand-950">
      <LandingHeader />

      <main className="mx-auto max-w-5xl px-6 py-20">
        <div className="text-center">
          <span className="inline-flex items-center rounded-full border border-brand-200 bg-surface-1 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-brand-700">
            Reigel Traffic Intelligence
          </span>
          <h1 className="mt-5 text-4xl font-bold tracking-tight text-brand-950 sm:text-5xl">
            GA4 &amp; Search Traffic You Can Actually Trust
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-lg text-brand-600">
            See which channels, landing pages, and Indian cities drive real
            visitors—with bot filtering, clear data-freshness labels, and
            client-ready Traffic Growth Reports.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-4">
            <Link
              href="/login"
              className="inline-flex items-center gap-2 rounded-xl bg-brand-950 px-6 py-3 text-sm font-semibold text-white transition hover:bg-brand-800"
            >
              Connect GA4 &amp; Search Console <ArrowRight size={16} />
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
            Why Teams Use Reigel for Traffic Reporting
          </h2>
          <ul className="mt-6 grid gap-3 sm:grid-cols-2">
            {[
              "Unified 7d, 28d, and 90d GA4 + Search Console views",
              "Separates Search Console query matches from GA4 city sessions",
              "Tracks AI referral traffic alongside organic and direct channels",
              "Exports clean PDF, Markdown, and CSV reports in one click",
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
