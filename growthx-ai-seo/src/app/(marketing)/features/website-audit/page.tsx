import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, CheckCircle2, Code2, Cpu, FileCheck2, ShieldCheck, Sparkles } from "lucide-react";
import { LandingHeader } from "@/components/marketing/landing-header";
import { LandingFooter } from "@/components/marketing/landing-footer";
import { SITE_URL } from "@/lib/site";

export const metadata: Metadata = {
  title: "Website Audit Software in India — JS Rendering & Real Fixes | Reigel",
  description:
    "Reigel's Website Audit crawls static and JavaScript-rendered pages at affordable INR pricing, explains how to fix every issue, and verifies fixes on re-crawl.",
  alternates: {
    canonical: `${SITE_URL}/features/website-audit`,
  },
  openGraph: {
    title: "Website Audit Software in India — JS Rendering & Real Fixes | Reigel",
    description:
      "Go beyond generic issue lists. Get evidence-backed technical SEO audits, selective JS rendering, Indian search-intent solutions, and before-and-after verification.",
    url: `${SITE_URL}/features/website-audit`,
    type: "website",
  },
};

const HOW_IT_WORKS = [
  {
    icon: Code2,
    title: "Static HTML + Selective JS Rendering",
    desc: "We inspect initial HTML first and trigger headless browser rendering only when React, Next.js, Vue, or client-side shells need it—keeping JavaScript rendering fast and affordable in INR.",
  },
  {
    icon: Sparkles,
    title: "Solutions, Not Just Issue Lists",
    desc: "Unlike tools that dump hundreds of generic warnings, Reigel gives step-by-step fix instructions tailored to your page type, business model, and Indian search intent.",
  },
  {
    icon: FileCheck2,
    title: "Before & After Fix Verification",
    desc: "When you deploy a fix and re-crawl, Reigel checks the live page and marks the exact issue as Verified Fixed—or flags if it reappeared.",
  },
  {
    icon: Cpu,
    title: "Trained for Indian Search Behavior",
    desc: "Our analysis understands how Indian consumers search across cities, neighborhoods, D2C products, and local services—so recommendations match real buyer intent.",
  },
];

const COMPARISON = [
  {
    label: "JavaScript Rendering",
    reigel: "Included with smart selective rendering at low INR pricing",
    others: "Expensive enterprise tiers or limited crawl credits",
  },
  {
    label: "Actionable Output",
    reigel: "Exact fix steps + code/schema guidance + priority by business impact",
    others: "Long generic issue lists you have to decode yourself",
  },
  {
    label: "Fix Verification",
    reigel: "Automatic Before & After comparison on every re-crawl",
    others: "Manual spreadsheet tracking",
  },
  {
    label: "Indian Market Context",
    reigel: "Built for Indian consumer search patterns & local/D2C sites",
    others: "Generic US/EU templates",
  },
];

export default function WebsiteAuditFeaturePage() {
  return (
    <div className="min-h-screen bg-surface-0 text-brand-950">
      <LandingHeader />

      <main className="mx-auto max-w-5xl px-6 py-20">
        <div className="text-center">
          <span className="inline-flex items-center rounded-full border border-brand-200 bg-surface-1 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-brand-700">
            Reigel Website Audit
          </span>
          <h1 className="mt-5 text-4xl font-bold tracking-tight text-brand-950 sm:text-5xl">
            Website Audit Built for Real Fixes, Not Just Issue Lists
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-lg text-brand-600">
            Crawl static and JavaScript-rendered websites at a fraction of
            traditional SEO tool costs, get clear solutions tailored to Indian
            search behavior, and verify every fix automatically.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-4">
            <Link
              href="/login"
              className="inline-flex items-center gap-2 rounded-xl bg-brand-950 px-6 py-3 text-sm font-semibold text-white transition hover:bg-brand-800"
            >
              Run Free Website Audit <ArrowRight size={16} />
            </Link>
            <Link
              href="/pricing"
              className="inline-flex items-center gap-2 rounded-xl border border-brand-200 bg-surface-1 px-6 py-3 text-sm font-semibold text-brand-900 transition hover:border-brand-300"
            >
              See INR Pricing
            </Link>
          </div>
        </div>

        <section className="mt-20 grid gap-6 sm:grid-cols-2">
          {HOW_IT_WORKS.map((item) => {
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
          <div className="flex items-center gap-2 text-brand-950">
            <ShieldCheck size={20} />
            <h2 className="text-2xl font-bold">
              How Reigel Differs from SEMrush &amp; Ahrefs
            </h2>
          </div>
          <div className="mt-6 divide-y divide-brand-200/70">
            {COMPARISON.map((row) => (
              <div key={row.label} className="grid gap-4 py-4 sm:grid-cols-3">
                <div className="text-sm font-semibold text-brand-950">
                  {row.label}
                </div>
                <div className="flex items-start gap-2 text-sm text-brand-800">
                  <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-success-600" />
                  <span>{row.reigel}</span>
                </div>
                <div className="text-sm text-brand-500">
                  Others: {row.others}
                </div>
              </div>
            ))}
          </div>
        </section>
      </main>

      <LandingFooter />
    </div>
  );
}
