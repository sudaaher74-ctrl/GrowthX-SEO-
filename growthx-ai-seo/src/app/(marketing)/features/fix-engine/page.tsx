import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, CheckCircle2, GitPullRequest, ShieldCheck, Wrench, Zap } from "lucide-react";
import { LandingHeader } from "@/components/marketing/landing-header";
import { LandingFooter } from "@/components/marketing/landing-footer";
import { SITE_URL } from "@/lib/site";

export const metadata: Metadata = {
  title: "Fix Engine & Automated SEO Implementation | Reigel",
  description:
    "Turn SEO findings into real code fixes, developer briefs, or GitHub pull requests—and verify every change on re-crawl with Reigel Fix Engine.",
  alternates: {
    canonical: `${SITE_URL}/features/fix-engine`,
  },
  openGraph: {
    title: "Fix Engine & Automated SEO Implementation | Reigel",
    description:
      "Stop letting SEO audits sit in spreadsheets. Stage fixes, generate developer-ready briefs or PRs, and verify results live.",
    url: `${SITE_URL}/features/fix-engine`,
    type: "website",
  },
};

const HIGHLIGHTS = [
  {
    icon: Wrench,
    title: "From Audit Finding to Exact Solution",
    desc: "Every staged issue includes the affected URLs, root cause, and exact implementation steps—so developers or founders know what to change.",
  },
  {
    icon: GitPullRequest,
    title: "Developer Briefs & GitHub PR Workflows",
    desc: "Generate clean implementation briefs or stage pull-request-ready changes for metadata, headings, schema, and technical SEO fixes.",
  },
  {
    icon: ShieldCheck,
    title: "Live HTML Verification on Re-Crawl",
    desc: "Reigel checks the live page after deployment and only marks a fix as Verified when the latest crawl confirms the issue is gone.",
  },
  {
    icon: Zap,
    title: "Before & After Proof in Monthly Reports",
    desc: "Every verified fix flows automatically into your Monthly Growth Report so founders and clients see measurable progress.",
  },
];

export default function FixEngineFeaturePage() {
  return (
    <div className="min-h-screen bg-surface-0 text-brand-950">
      <LandingHeader />

      <main className="mx-auto max-w-5xl px-6 py-20">
        <div className="text-center">
          <span className="inline-flex items-center rounded-full border border-brand-200 bg-surface-1 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-brand-700">
            Reigel Fix Engine
          </span>
          <h1 className="mt-5 text-4xl font-bold tracking-tight text-brand-950 sm:text-5xl">
            Don&apos;t Just Find SEO Issues—Ship &amp; Verify the Fixes
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-lg text-brand-600">
            Most SEO tools stop at a PDF of warnings. Reigel&apos;s Fix Engine
            turns findings from Website Audit, Organic Search, Competitor
            Intelligence, and AI Visibility into staged, verifiable fixes.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-4">
            <Link
              href="/login"
              className="inline-flex items-center gap-2 rounded-xl bg-brand-950 px-6 py-3 text-sm font-semibold text-white transition hover:bg-brand-800"
            >
              Try Fix Engine Free <ArrowRight size={16} />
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
            Closed-Loop Execution Across Every Module
          </h2>
          <ul className="mt-6 grid gap-3 sm:grid-cols-2">
            {[
              "Prioritizes fixes by business impact, not generic severity",
              "Preserves dismissed, snoozed, and verified customer decisions",
              "Flags regressions automatically if an issue reappears later",
              "Exports complete implementation plans in Markdown, CSV & PDF",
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
