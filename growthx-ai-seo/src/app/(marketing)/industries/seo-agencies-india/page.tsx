import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, CheckCircle2, FileText, GitPullRequest, Layers, ShieldCheck } from "lucide-react";
import { LandingHeader } from "@/components/marketing/landing-header";
import { LandingFooter } from "@/components/marketing/landing-footer";
import { SITE_URL } from "@/lib/site";

export const metadata: Metadata = {
  title: "SEO & AI Visibility Software for Agencies in India | Reigel",
  description:
    "Manage multiple client websites, ship verified SEO fixes, track AI visibility, and export Before & After Monthly Growth Reports in PDF.",
  alternates: { canonical: `${SITE_URL}/industries/seo-agencies-india` },
};

export default function SeoAgenciesIndiaPage() {
  return (
    <div className="min-h-screen bg-surface-0 text-brand-950">
      <LandingHeader />
      <main className="mx-auto max-w-5xl px-6 py-20">
        <div className="text-center">
          <span className="inline-flex items-center rounded-full border border-brand-200 bg-surface-1 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-brand-700">
            Industries · SEO &amp; Growth Agencies
          </span>
          <h1 className="mt-5 text-4xl font-bold tracking-tight sm:text-5xl">
            Built for Indian Agencies Delivering Measurable SEO Proof
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-lg text-brand-600">
            Audit client sites with selective JS rendering, stage developer-ready
            fix briefs, and send Before &amp; After Monthly Growth Reports clients trust.
          </p>
          <div className="mt-8 flex justify-center gap-4">
            <Link href="/login" className="inline-flex items-center gap-2 rounded-xl bg-brand-950 px-6 py-3 text-sm font-semibold text-white hover:bg-brand-800">
              Start Free Audit <ArrowRight size={16} />
            </Link>
            <Link href="/pricing" className="inline-flex items-center gap-2 rounded-xl border border-brand-200 bg-surface-1 px-6 py-3 text-sm font-semibold text-brand-900">
              Agency Pricing
            </Link>
          </div>
        </div>

        <section className="mt-16 grid gap-6 sm:grid-cols-2">
          {[
            { icon: Layers, title: "Multi-Site Workspace", desc: "Manage multiple client domains, Search Console properties, and GA4 accounts in one place." },
            { icon: FileText, title: "Before & After Monthly PDFs", desc: "Show clients exact verified fixes, Search Console clicks, and AI visibility progress every month." },
            { icon: GitPullRequest, title: "Developer-Ready Fix Briefs", desc: "Hand off clear implementation briefs or GitHub PRs instead of raw spreadsheets." },
            { icon: ShieldCheck, title: "Zero-False-Positive Trust", desc: "Never embarrass your agency with false HTTP 304 redirects or unmeasured speed claims." },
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
              "White-label & shareable client report links",
              "Competitor Battleground & Rival Radar per client",
              "AI Visibility tracking across ChatGPT, Gemini & Perplexity",
              "Predictable INR pricing that scales with your agency",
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
