import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, CheckCircle2, ShieldCheck } from "lucide-react";
import { LandingHeader } from "@/components/marketing/landing-header";
import { LandingFooter } from "@/components/marketing/landing-footer";
import { SITE_URL } from "@/lib/site";

export const metadata: Metadata = {
  title: "SEMrush Alternative in India — Reigel vs SEMrush | Reigel",
  description:
    "Looking for a SEMrush alternative in India? Reigel offers selective JS rendering in INR, step-by-step solutions instead of issue lists, AI visibility tracking, and live fix verification.",
  alternates: {
    canonical: `${SITE_URL}/compare/semrush-alternative-india`,
  },
  openGraph: {
    title: "SEMrush Alternative in India — Reigel vs SEMrush | Reigel",
    description:
      "Compare Reigel vs SEMrush for Indian businesses: affordable INR pricing, JavaScript rendering, Indian search intent, and ChatGPT/Perplexity visibility.",
    url: `${SITE_URL}/compare/semrush-alternative-india`,
    type: "website",
  },
};

const ROWS = [
  {
    feature: "Pricing & Currency",
    reigel: "Affordable INR plans built for Indian startups, D2C & agencies",
    other: "High USD pricing designed for US/EU budgets",
  },
  {
    feature: "JavaScript Rendering",
    reigel: "Selective headless JS rendering included at low cost",
    other: "Expensive tier limits on JS-rendered crawls",
  },
  {
    feature: "Actionable Output",
    reigel: "Step-by-step solutions + Fix Engine briefs + Before & After proof",
    other: "Long issue lists you have to interpret manually",
  },
  {
    feature: "AI Search Visibility",
    reigel: "Tracks ChatGPT, Gemini, Claude & Perplexity per model",
    other: "Traditional search focus with limited local AI tracking",
  },
  {
    feature: "Indian Market Intent",
    reigel: "Built for Indian city/area demand & local consumer queries",
    other: "Generic global keyword templates",
  },
];

export default function SemrushAlternativeIndiaPage() {
  return (
    <div className="min-h-screen bg-surface-0 text-brand-950">
      <LandingHeader />

      <main className="mx-auto max-w-5xl px-6 py-20">
        <div className="text-center">
          <span className="inline-flex items-center rounded-full border border-brand-200 bg-surface-1 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-brand-700">
            Reigel vs SEMrush · India
          </span>
          <h1 className="mt-5 text-4xl font-bold tracking-tight text-brand-950 sm:text-5xl">
            A Practical SEMrush Alternative Built for Indian Businesses
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-lg text-brand-600">
            Instead of paying high USD subscriptions for generic issue lists,
            Reigel gives you selective JS rendering in INR, exact fix steps,
            AI visibility tracking, and live re-crawl verification.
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
            <h2 className="text-2xl font-bold">Reigel vs SEMrush</h2>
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
                  SEMrush: {row.other}
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="mt-12 rounded-2xl border border-brand-200/80 bg-surface-1 p-8">
          <h2 className="text-2xl font-bold text-brand-950">
            A Closed-Loop Workflow—Not Just an Issue List
          </h2>
          <p className="mt-3 text-sm leading-relaxed text-brand-600">
            Traditional SEO tools stop after showing you a list of errors.
            Reigel solves the technical problem with exact implementation
            steps, verifies the fix live on re-crawl, and tracks Search Console
            and AI visibility afterwards—so you know which changes actually
            worked and which did not.
          </p>
        </section>
      </main>

      <LandingFooter />
    </div>
  );
}
