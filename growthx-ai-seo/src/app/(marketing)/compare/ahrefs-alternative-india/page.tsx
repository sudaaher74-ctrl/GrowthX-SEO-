import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, CheckCircle2, ShieldCheck } from "lucide-react";
import { LandingHeader } from "@/components/marketing/landing-header";
import { LandingFooter } from "@/components/marketing/landing-footer";
import { SITE_URL } from "@/lib/site";

export const metadata: Metadata = {
  title: "Ahrefs Alternative in India — Reigel vs Ahrefs | Reigel",
  description:
    "Looking for an Ahrefs alternative in India? Reigel combines technical SEO audits, JS rendering in INR, Search Console & GA4 growth planning, and AI visibility tracking.",
  alternates: {
    canonical: `${SITE_URL}/compare/ahrefs-alternative-india`,
  },
  openGraph: {
    title: "Ahrefs Alternative in India — Reigel vs Ahrefs | Reigel",
    description:
      "Compare Reigel vs Ahrefs for Indian teams: affordable INR pricing, target-area organic traffic planning, AI search tracking, and Before & After fix verification.",
    url: `${SITE_URL}/compare/ahrefs-alternative-india`,
    type: "website",
  },
};

const ROWS = [
  {
    feature: "Pricing & Budget Fit",
    reigel: "Affordable INR plans with free initial audit",
    other: "High USD pricing with strict credit limits",
  },
  {
    feature: "Fix Execution & Proof",
    reigel: "Exact fix steps + Fix Engine + Before & After re-crawl verification",
    other: "Reports issues without verifying deployed fixes",
  },
  {
    feature: "Local & Target-Area Planning",
    reigel: "Maps GA4 + Search Console to target Indian cities with zero-traffic plans",
    other: "No local target-area organic growth planner",
  },
  {
    feature: "AI Search Visibility",
    reigel: "Measures ChatGPT, Gemini, Claude & Perplexity mentions & citations",
    other: "Built primarily around traditional backlinks & SERPs",
  },
  {
    feature: "Client Reporting",
    reigel: "Automated Before & After Monthly Growth Reports in PDF",
    other: "Manual exports and custom spreadsheets",
  },
];

export default function AhrefsAlternativeIndiaPage() {
  return (
    <div className="min-h-screen bg-surface-0 text-brand-950">
      <LandingHeader />

      <main className="mx-auto max-w-5xl px-6 py-20">
        <div className="text-center">
          <span className="inline-flex items-center rounded-full border border-brand-200 bg-surface-1 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-brand-700">
            Reigel vs Ahrefs · India
          </span>
          <h1 className="mt-5 text-4xl font-bold tracking-tight text-brand-950 sm:text-5xl">
            An Ahrefs Alternative Built for Execution &amp; AI Visibility
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-lg text-brand-600">
            Go beyond backlink tables. Reigel connects your Search Console and
            GA4 data, crawls JavaScript sites in INR, tracks ChatGPT &amp;
            Perplexity, and verifies every SEO fix you ship.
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
              See INR Pricing
            </Link>
          </div>
        </div>

        <section className="mt-16 rounded-2xl border border-brand-200/80 bg-surface-1 p-8">
          <div className="flex items-center gap-2 text-brand-950">
            <ShieldCheck size={20} />
            <h2 className="text-2xl font-bold">Reigel vs Ahrefs</h2>
          </div>
          <div className="mt-6 divide-y divide-brand-200/70">
            {ROWS.map((row) => (
              <div key={row.feature} className="grid gap-4 py-4 sm:grid-cols-3">
                <div className="text-sm font-semibold text-brand-950">
                  {row.feature}
                </div>
                <div className="flex items-start gap-2 text-sm text-brand-800">
                  <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-success-600" />
                  <span>{row.reigel}</span>
                </div>
                <div className="text-sm text-brand-500">
                  Ahrefs: {row.other}
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="mt-12 rounded-2xl border border-brand-200/80 bg-surface-1 p-8">
          <h2 className="text-2xl font-bold text-brand-950">
            A Closed-Loop Workflow—Not Just Backlink &amp; Error Tables
          </h2>
          <p className="mt-3 text-sm leading-relaxed text-brand-600">
            Unlike Ahrefs, Reigel helps you fix technical problems, tracks every
            change you ship, and measures Search Console clicks, rankings, and
            AI recommendations afterwards—so you can see what worked on your
            website and what needs adjustment.
          </p>
        </section>
      </main>

      <LandingFooter />
    </div>
  );
}
