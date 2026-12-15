import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Bot, CheckCircle2, MapPin, Search, TrendingUp } from "lucide-react";
import { LandingHeader } from "@/components/marketing/landing-header";
import { LandingFooter } from "@/components/marketing/landing-footer";
import { SITE_URL } from "@/lib/site";

export const metadata: Metadata = {
  title: "Best SEO & AI Visibility Software in Navi Mumbai | Reigel",
  description:
    "Grow organic leads and get recommended by ChatGPT & Perplexity in Navi Mumbai. Reigel helps local businesses, D2C brands, and agencies rank in Google and AI search.",
  alternates: {
    canonical: `${SITE_URL}/seo-software-navi-mumbai`,
  },
  openGraph: {
    title: "Best SEO & AI Visibility Software in Navi Mumbai | Reigel",
    description:
      "Built for Navi Mumbai businesses: technical website audits, local area traffic planning, and AI visibility tracking across ChatGPT, Gemini, and Perplexity.",
    url: `${SITE_URL}/seo-software-navi-mumbai`,
    type: "website",
  },
};

const HIGHLIGHTS = [
  {
    icon: MapPin,
    title: "Hyper-Local Navi Mumbai Demand",
    desc: "Analyze where your website traffic comes from across Vashi, Nerul, Belapur, Kharghar, and Panvel—and build an organic plan for areas with zero traffic.",
  },
  {
    icon: Bot,
    title: "Get Recommended by ChatGPT & Perplexity",
    desc: "Track how AI engines answer local buyer prompts in Navi Mumbai and ship the exact FAQ, schema, and /llms.txt updates they look for.",
  },
  {
    icon: Search,
    title: "Technical SEO & JS Rendering",
    desc: "Audit static and JavaScript-rendered pages at affordable INR pricing, with step-by-step solutions and automatic Before & After verification.",
  },
  {
    icon: TrendingUp,
    title: "Compounding Leads Without Ad Spend",
    desc: "Unlike Meta or Google Ads where leads stop when you pause your budget, organic visibility keeps bringing local inquiries month after month.",
  },
];

export default function SeoSoftwareNaviMumbaiPage() {
  return (
    <div className="min-h-screen bg-surface-0 text-brand-950">
      <LandingHeader />

      <main className="mx-auto max-w-5xl px-6 py-20">
        <div className="text-center">
          <span className="inline-flex items-center rounded-full border border-brand-200 bg-surface-1 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-brand-700">
            Navi Mumbai · SEO &amp; AI Visibility
          </span>
          <h1 className="mt-5 text-4xl font-bold tracking-tight text-brand-950 sm:text-5xl">
            SEO &amp; AI Visibility Software for Navi Mumbai Businesses
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-lg text-brand-600">
            Help local buyers in Navi Mumbai find your business on Google,
            ChatGPT, and Perplexity—with evidence-backed audits, local traffic
            planning, and verified fixes.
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
            Built for Local Brands, D2C &amp; Service Businesses
          </h2>
          <ul className="mt-6 grid gap-3 sm:grid-cols-2">
            {[
              "Tracks Google Search Console & GA4 city-level traffic",
              "Monitors ChatGPT, Gemini, Claude & Perplexity mentions",
              "Turns competitor content gaps into ready-to-publish pages",
              "Delivers Before & After monthly growth reports",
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
