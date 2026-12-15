import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, CheckCircle2, Globe2, LineChart, Search, Sparkles } from "lucide-react";
import { LandingHeader } from "@/components/marketing/landing-header";
import { LandingFooter } from "@/components/marketing/landing-footer";
import { SITE_URL } from "@/lib/site";

export const metadata: Metadata = {
  title: "Best Business Growth Software in India | Reigel",
  description:
    "Reigel is an evidence-backed business growth, technical SEO, and AI visibility platform built for Indian businesses, D2C brands, and agencies.",
  alternates: {
    canonical: `${SITE_URL}/business-growth-software-india`,
  },
  openGraph: {
    title: "Best Business Growth Software in India | Reigel",
    description:
      "Audit your website, track Google Search Console & GA4 growth, monitor AI engine visibility, and verify real SEO fixes.",
    url: `${SITE_URL}/business-growth-software-india`,
    type: "website",
  },
};

const CAPABILITIES = [
  {
    icon: Search,
    title: "Technical Website Audit",
    desc: "Crawl static and JavaScript-rendered pages, catch broken links, missing metadata, schema gaps, and verify every fix on re-crawl.",
  },
  {
    icon: LineChart,
    title: "Google Search & GA4 Intelligence",
    desc: "Connect Search Console and GA4 to track striking-distance queries, organic clicks, city-level traffic, and real conversion trends.",
  },
  {
    icon: Sparkles,
    title: "AI Answer Visibility",
    desc: "Measure how ChatGPT, Gemini, Claude, and Perplexity mention, cite, or recommend your brand across customer prompts.",
  },
  {
    icon: Globe2,
    title: "Local SEO & Competitor Gaps",
    desc: "Track local visibility across Indian cities and compare content depth, schema, and topical gaps against real competitors.",
  },
];

const REASONS = [
  "Evidence-backed findings — no inflated scores or unverified claims",
  "Before-and-after monthly growth reports for founders and clients",
  "Built for Indian D2C brands, local businesses, SaaS teams, and agencies",
  "Transparent INR/USD pricing with free initial website audit",
];

export default function BusinessGrowthSoftwareIndiaPage() {
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "Reigel",
    applicationCategory: "BusinessApplication",
    operatingSystem: "Web",
    url: `${SITE_URL}/business-growth-software-india`,
    areaServed: "IN",
    description:
      "Evidence-backed business growth, technical SEO, and AI visibility platform built for Indian businesses, D2C brands, and agencies.",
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
          <span className="inline-flex items-center rounded-full border border-brand-200 bg-surface-1 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-brand-700">
            Built for Growing Businesses in India
          </span>
          <h1 className="mt-5 text-4xl font-bold tracking-tight text-brand-950 sm:text-5xl">
            Business Growth Software in India Backed by Real Data
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-lg text-brand-600">
            Reigel combines technical SEO audits, Google Search Console &amp; GA4
            analytics, competitor intelligence, and AI visibility tracking in one
            platform—so every growth decision is grounded in measured evidence.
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
              View Pricing
            </Link>
          </div>
        </div>

        <section className="mt-20 grid gap-6 sm:grid-cols-2">
          {CAPABILITIES.map((item) => {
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
            Why Indian Teams Choose Reigel
          </h2>
          <ul className="mt-6 grid gap-3 sm:grid-cols-2">
            {REASONS.map((reason) => (
              <li key={reason} className="flex items-start gap-2.5 text-sm text-brand-700">
                <CheckCircle2 size={18} className="mt-0.5 shrink-0 text-success-600" />
                <span>{reason}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="mt-12 rounded-2xl border border-brand-200/80 bg-surface-1 p-8">
          <h2 className="text-2xl font-bold text-brand-950">
            Businesses Growing Visibility with Reigel
          </h2>
          <div className="mt-6 grid gap-4 sm:grid-cols-2">
            {[
              {
                name: "Brand Kettle",
                scope: "Pan-India · Interior Design",
                desc: "Uses Reigel to audit service pages, strengthen technical SEO across regions, and capture pan-India interior design inquiries.",
              },
              {
                name: "OS Interior",
                scope: "Pan-India · Interior & Turnkey",
                desc: "Uses Reigel to benchmark against national competitors, fix metadata and schema gaps, and grow organic visibility across India.",
              },
              {
                name: "AIVA Enterprises",
                scope: "Global · Food Business",
                desc: "Uses Reigel to keep international product pages crawlable, indexable, and visible across Google and AI search.",
              },
              {
                name: "Drona Archery Academy",
                scope: "Navi Mumbai · Sports Academy",
                desc: "Uses Reigel to build local visibility in Navi Mumbai so students and parents find the academy on Google and AI engines.",
              },
            ].map((b) => (
              <div key={b.name} className="rounded-xl border border-brand-200/70 bg-surface-0 p-5">
                <div className="text-sm font-semibold text-brand-950">{b.name}</div>
                <div className="mt-1 text-xs font-medium text-brand-500">{b.scope}</div>
                <p className="mt-2 text-sm leading-relaxed text-brand-600">{b.desc}</p>
              </div>
            ))}
          </div>
        </section>
      </main>

      <LandingFooter />
    </div>
  );
}
