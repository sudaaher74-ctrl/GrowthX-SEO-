import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, CheckCircle2, MapPin, Search, TrendingUp, Bot } from "lucide-react";
import { LandingHeader } from "@/components/marketing/landing-header";
import { LandingFooter } from "@/components/marketing/landing-footer";
import { SITE_URL } from "@/lib/site";

export const metadata: Metadata = {
  title: "SEO & AI Visibility Software for Local Businesses in India | Reigel",
  description:
    "Help local customers in your city find your clinic, academy, interior firm, or service business on Google, ChatGPT, and Perplexity.",
  alternates: { canonical: `${SITE_URL}/industries/local-businesses-india` },
};

export default function LocalBusinessesIndiaPage() {
  return (
    <div className="min-h-screen bg-surface-0 text-brand-950">
      <LandingHeader />
      <main className="mx-auto max-w-5xl px-6 py-20">
        <div className="text-center">
          <span className="inline-flex items-center rounded-full border border-brand-200 bg-surface-1 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-brand-700">
            Industries · Local Businesses India
          </span>
          <h1 className="mt-5 text-4xl font-bold tracking-tight sm:text-5xl">
            SEO &amp; AI Visibility for Local Businesses in India
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-lg text-brand-600">
            Built for interior firms, academies, clinics, and service businesses
            who want steady local leads without paying forever for Meta or Google Ads.
          </p>
          <div className="mt-8 flex justify-center gap-4">
            <Link href="/login" className="inline-flex items-center gap-2 rounded-xl bg-brand-950 px-6 py-3 text-sm font-semibold text-white hover:bg-brand-800">
              Start Free Audit <ArrowRight size={16} />
            </Link>
            <Link href="/pricing" className="inline-flex items-center gap-2 rounded-xl border border-brand-200 bg-surface-1 px-6 py-3 text-sm font-semibold text-brand-900">
              View Pricing
            </Link>
          </div>
        </div>

        <section className="mt-16 grid gap-6 sm:grid-cols-2">
          {[
            { icon: MapPin, title: "Target-Area Traffic Planning", desc: "See which neighborhoods already send traffic and build organic plans for target areas with zero visits." },
            { icon: Bot, title: "Local AI Recommendations", desc: "Track how ChatGPT and Perplexity answer local 'best near me' prompts in your city." },
            { icon: Search, title: "Plain-English Fix Steps", desc: "No confusing jargon—get exact title, meta, FAQ, and schema updates you can apply right away." },
            { icon: TrendingUp, title: "Leads That Compound", desc: "Build lasting local search visibility on a minimum budget." },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <div key={item.title} className="rounded-2xl border border-brand-200/80 bg-surface-1 p-6">
                <Icon size={20} className="text-brand-900" />
                <h2 className="mt-4 text-lg font-semibold">{item.title}</h2>
                <p className="mt-2 text-sm text-brand-600">{item.desc}</p>
              </div>
            );
          })}
        </section>

        <section className="mt-12 rounded-2xl border border-brand-200/80 bg-surface-1 p-8">
          <ul className="grid gap-3 sm:grid-cols-2">
            {[
              "Connects Search Console & GA4 in minutes",
              "Tracks local rankings & city-level sessions",
              "Verifies every website fix on re-crawl",
              "Simple monthly progress reports",
            ].map((p) => (
              <li key={p} className="flex items-start gap-2.5 text-sm text-brand-700">
                <CheckCircle2 size={18} className="mt-0.5 shrink-0 text-success-600" />
                <span>{p}</span>
              </li>
            ))}
          </ul>
        </section>
      </main>
      <LandingFooter />
    </div>
  );
}
