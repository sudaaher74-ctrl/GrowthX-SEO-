import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Bot, CheckCircle2, FileCode2, Quote, Sparkles } from "lucide-react";
import { LandingHeader } from "@/components/marketing/landing-header";
import { LandingFooter } from "@/components/marketing/landing-footer";
import { SITE_URL } from "@/lib/site";

export const metadata: Metadata = {
  title: "AI Visibility & GEO Tracking Software in India | Reigel",
  description:
    "Track how ChatGPT, Gemini, Claude, and Perplexity mention, cite, and recommend your brand—with clear metrics, Indian buyer prompts, and actionable fixes.",
  alternates: {
    canonical: `${SITE_URL}/features/ai-visibility`,
  },
  openGraph: {
    title: "AI Visibility & GEO Tracking Software in India | Reigel",
    description:
      "Measure brand mentions, citations, and recommendations across AI answer engines and turn gaps into concrete website improvements.",
    url: `${SITE_URL}/features/ai-visibility`,
    type: "website",
  },
};

const HIGHLIGHTS = [
  {
    icon: Bot,
    title: "Multi-Engine AI Tracking",
    desc: "Monitor how ChatGPT, Gemini, Claude, and Perplexity respond to real customer prompts in your category and target Indian cities.",
  },
  {
    icon: Quote,
    title: "Mentions, Citations & Recommendations Separated",
    desc: "Reigel distinguishes whether your brand was mentioned, cited with a link, recommended, or shortlisted—with exact per-engine denominators.",
  },
  {
    icon: FileCode2,
    title: "AI Readiness & /llms.txt Guidance",
    desc: "Identify missing /llms.txt files, FAQ blocks, and structured data that help AI engines understand your offerings and service areas.",
  },
  {
    icon: Sparkles,
    title: "Before & After AI Visibility Tracking",
    desc: "Track how your AI visibility changes across scans and include clear per-model results in your Monthly Growth Report.",
  },
];

export default function AiVisibilityFeaturePage() {
  return (
    <div className="min-h-screen bg-surface-0 text-brand-950">
      <LandingHeader />

      <main className="mx-auto max-w-5xl px-6 py-20">
        <div className="text-center">
          <span className="inline-flex items-center rounded-full border border-brand-200 bg-surface-1 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-brand-700">
            Reigel AI Visibility (GEO)
          </span>
          <h1 className="mt-5 text-4xl font-bold tracking-tight text-brand-950 sm:text-5xl">
            Know When AI Engines Recommend Your Brand—and When They Don&apos;t
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-lg text-brand-600">
            Customers in India increasingly ask ChatGPT, Gemini, and Perplexity
            before buying. Reigel measures your real AI visibility per model and
            turns gaps into clear website fixes.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-4">
            <Link
              href="/login"
              className="inline-flex items-center gap-2 rounded-xl bg-brand-950 px-6 py-3 text-sm font-semibold text-white transition hover:bg-brand-800"
            >
              Check Your AI Visibility <ArrowRight size={16} />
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
            Honest, Evidence-Backed AI Reporting
          </h2>
          <ul className="mt-6 grid gap-3 sm:grid-cols-2">
            {[
              "Per-provider and per-model response counts—never mixed",
              "Separates cited sources from verified business competitors",
              "Custom prompts tailored to Indian cities and buyer intent",
              "Stages AI readiness tasks directly into your Action Plan",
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
