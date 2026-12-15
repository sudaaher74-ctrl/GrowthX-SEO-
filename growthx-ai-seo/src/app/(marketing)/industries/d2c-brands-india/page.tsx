import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Bot, CheckCircle2, ShoppingBag, Sparkles, Code2 } from "lucide-react";
import { LandingHeader } from "@/components/marketing/landing-header";
import { LandingFooter } from "@/components/marketing/landing-footer";
import { SITE_URL } from "@/lib/site";

export const metadata: Metadata = {
  title: "SEO & AI Visibility Software for D2C Brands in India | Reigel",
  description:
    "Grow organic product sales and ChatGPT/Perplexity recommendations for your Indian D2C brand with selective JS rendering, Product schema checks, and city-level traffic planning.",
  alternates: { canonical: `${SITE_URL}/industries/d2c-brands-india` },
};

export default function D2cBrandsIndiaPage() {
  return (
    <div className="min-h-screen bg-surface-0 text-brand-950">
      <LandingHeader />
      <main className="mx-auto max-w-5xl px-6 py-20">
        <div className="text-center">
          <span className="inline-flex items-center rounded-full border border-brand-200 bg-surface-1 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-brand-700">
            Industries · D2C &amp; Ecommerce India
          </span>
          <h1 className="mt-5 text-4xl font-bold tracking-tight sm:text-5xl">
            SEO &amp; AI Visibility for Indian D2C Brands
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-lg text-brand-600">
            Audit React/Next.js/Shopify storefronts, validate Product &amp; Offer
            schema, and track when ChatGPT or Perplexity recommends your products.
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
            { icon: Code2, title: "JS Storefront Auditing", desc: "Selective headless rendering catches missing titles, H1s, and product specs on client-rendered storefronts." },
            { icon: ShoppingBag, title: "Product & Offer Schema", desc: "Verify that every product page outputs valid Product, Offer, and availability structured data." },
            { icon: Bot, title: "AI Product Recommendations", desc: "See when AI engines recommend your D2C brand vs. marketplace competitors." },
            { icon: Sparkles, title: "City-Level Organic Growth", desc: "Spot target Indian cities with zero traffic and build organic landing pages that don't stop when ads pause." },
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
              "Affordable INR pricing for growing D2C teams",
              "Before & After fix verification on every re-crawl",
              "Search Console striking-distance query discovery",
              "Client-ready Monthly Growth Reports",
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
