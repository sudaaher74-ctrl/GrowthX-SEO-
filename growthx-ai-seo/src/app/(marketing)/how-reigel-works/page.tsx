import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, CheckCircle2, Globe2, LineChart, Search, ShieldCheck, Wrench } from "lucide-react";
import { LandingHeader } from "@/components/marketing/landing-header";
import { LandingFooter } from "@/components/marketing/landing-footer";
import { SITE_URL } from "@/lib/site";

export const metadata: Metadata = {
  title: "How Reigel Works — Closed-Loop SEO & AI Visibility Workflow",
  description:
    "See how Reigel helps businesses in India and worldwide audit websites, fix technical issues, verify changes live, and measure real Search Console & AI visibility results.",
  alternates: { canonical: `${SITE_URL}/how-reigel-works` },
  openGraph: {
    title: "How Reigel Works — Closed-Loop SEO & AI Visibility Workflow",
    description:
      "From technical audit to verified fix and measured search lift—built for global teams and Indian businesses.",
    url: `${SITE_URL}/how-reigel-works`,
    type: "website",
  },
};

const STEPS = [
  {
    icon: Search,
    step: "Step 1 · Audit & Discover",
    title: "Evidence-First Crawling & Intelligence",
    desc: "Reigel inspects initial HTML and triggers selective JavaScript rendering when needed, while pulling live Google Search Console, GA4, competitor, and AI engine data.",
  },
  {
    icon: Wrench,
    step: "Step 2 · Prioritize & Solve",
    title: "Exact Solutions, Not Just Issue Lists",
    desc: "Every finding includes affected URLs, business-aware priority, and developer-ready fix steps—so your team knows what to change and why.",
  },
  {
    icon: ShieldCheck,
    step: "Step 3 · Verify Live",
    title: "Before & After Re-Crawl Verification",
    desc: "After you deploy a fix, Reigel re-crawls the live page and confirms the issue is resolved—or flags a regression if it reappears.",
  },
  {
    icon: LineChart,
    step: "Step 4 · Measure Results",
    title: "Track What Actually Worked",
    desc: "Reigel tracks clicks, rankings, target-area traffic, and ChatGPT/Perplexity recommendations over time so you see which changes delivered real results.",
  },
];

export default function HowReigelWorksPage() {
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "Reigel",
    applicationCategory: "BusinessApplication",
    operatingSystem: "Web",
    url: `${SITE_URL}/how-reigel-works`,
    description:
      "Closed-loop SEO, technical website audit, Search Console & GA4 intelligence, and AI visibility platform.",
  };

  return (
    <div className="min-h-screen bg-surface-0 text-brand-950">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <LandingHeader />

      <main className="mx-auto max-w-5xl px-6 py-20">
        <div className="text-center">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-brand-200 bg-surface-1 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-brand-700">
            <Globe2 size={13} /> Global &amp; India · Closed-Loop Workflow
          </span>
          <h1 className="mt-5 text-4xl font-bold tracking-tight sm:text-5xl">
            How Reigel Turns SEO Audits Into Measured Results
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-lg text-brand-600">
            Whether you serve customers in India or globally, Reigel doesn&apos;t
            stop at a list of warnings. We help you fix technical problems,
            verify them live, and measure what actually grows your traffic.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-4">
            <Link
              href="/login"
              className="inline-flex items-center gap-2 rounded-xl bg-brand-950 px-6 py-3 text-sm font-semibold text-white hover:bg-brand-800"
            >
              Start Free Audit <ArrowRight size={16} />
            </Link>
            <Link
              href="/pricing"
              className="inline-flex items-center gap-2 rounded-xl border border-brand-200 bg-surface-1 px-6 py-3 text-sm font-semibold text-brand-900"
            >
              View Pricing
            </Link>
          </div>
        </div>

        <section className="mt-16 grid gap-6 sm:grid-cols-2">
          {STEPS.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="rounded-2xl border border-brand-200/80 bg-surface-1 p-6"
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-semibold uppercase tracking-wider text-brand-500">
                    {item.step}
                  </span>
                  <Icon size={18} className="text-brand-900" />
                </div>
                <h2 className="mt-3 text-lg font-semibold text-brand-950">
                  {item.title}
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-brand-600">
                  {item.desc}
                </p>
              </div>
            );
          })}
        </section>

        <section className="mt-14 rounded-2xl border border-brand-200/80 bg-surface-1 p-8">
          <h2 className="text-2xl font-bold text-brand-950">
            Built for Global &amp; Local Growth Teams
          </h2>
          <ul className="mt-6 grid gap-3 sm:grid-cols-2">
            {[
              "Works for local, pan-India, and international websites",
              "Separates measured facts from unverified or missing data",
              "Tracks ChatGPT, Gemini, Claude & Perplexity per model",
              "Delivers Before & After Monthly Growth Reports in PDF",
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
