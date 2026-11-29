"use client";

import Link from "next/link";
import { ArrowRight, Check, Minus } from "lucide-react";

const ROWS = [
  {
    feature: "Deep root-cause forensics (TTFB, CLS, nofollow leaks, AI bots)",
    reigel: "Included & explained in plain English",
    tools: "Raw jargon spreadsheets",
    agency: "Manual periodic audits",
    reigelHas: true,
    toolsHas: false,
    agencyHas: false,
  },
  {
    feature: "Visual Before / After preview on your live website",
    reigel: "Interactive Split Screen preview",
    tools: "Not available",
    agency: "Mockups take days",
    reigelHas: true,
    toolsHas: false,
    agencyHas: false,
  },
  {
    feature: "Platform-specific fix guides (WordPress, Shopify, Webflow, Dev)",
    reigel: "Step-by-step on every issue",
    tools: "Generic 1-line hints",
    agency: "Billed per ticket",
    reigelHas: true,
    toolsHas: false,
    agencyHas: false,
  },
  {
    feature: "Direct CMS / GitHub publishing with 1-click rollback",
    reigel: "Built-in with snapshot undo",
    tools: "Report-only",
    agency: "Manual handoffs",
    reigelHas: true,
    toolsHas: false,
    agencyHas: false,
  },
  {
    feature: "Google + ChatGPT / Perplexity / Claude citation tracking",
    reigel: "Unified workspace",
    tools: "Separate paid add-ons",
    agency: "Rarely tracked",
    reigelHas: true,
    toolsHas: false,
    agencyHas: false,
  },
  {
    feature: "Live verification after every fix ships",
    reigel: "Automated re-crawl proof",
    tools: "Wait for next monthly scan",
    agency: "Self-reported slides",
    reigelHas: true,
    toolsHas: false,
    agencyHas: false,
  },
] as const;

export function LandingComparison() {
  return (
    <section
      id="compare"
      aria-labelledby="compare-heading"
      className="border-b border-brand-200 py-16 sm:py-24"
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 space-y-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="max-w-2xl space-y-2.5">
            <p className="font-mono text-xs font-semibold uppercase tracking-widest text-brand-500">
              Why Reigel
            </p>
            <h2
              id="compare-heading"
              className="landing-h2 font-extrabold tracking-tight text-brand-950 leading-tight"
            >
              Built to fix your site, not hand you another report.
            </h2>
          </div>

          <Link
            href="/pricing"
            className="inline-flex min-h-11 items-center gap-1.5 self-start sm:self-auto rounded-full border border-brand-200 bg-surface-1 px-4 py-2 text-xs font-bold text-brand-950 transition-colors hover:bg-surface-2 whitespace-nowrap"
          >
            <span>View plans &amp; pricing</span>
            <ArrowRight size={13} aria-hidden="true" />
          </Link>
        </div>

        {/* Mobile-Native Stacked Comparison Cards (< md) */}
        <div className="space-y-3 md:hidden">
          {ROWS.map((row) => (
            <div
              key={row.feature}
              className="rounded-2xl border border-brand-200 bg-surface-1 p-4 space-y-3 shadow-2xs"
            >
              <h3 className="text-sm font-bold text-brand-950 leading-snug">{row.feature}</h3>
              <dl className="space-y-2 text-xs">
                <div className="flex items-start justify-between gap-3 rounded-xl bg-success-50/50 px-3 py-2 border border-success-500/30">
                  <dt className="font-bold text-brand-950 shrink-0">Reigel</dt>
                  <dd className="text-right font-semibold text-success-700">{row.reigel}</dd>
                </div>
                <div className="flex items-start justify-between gap-3 px-2 py-1">
                  <dt className="text-brand-500 shrink-0">SEO Tools</dt>
                  <dd className="text-right text-brand-600">{row.tools}</dd>
                </div>
                <div className="flex items-start justify-between gap-3 px-2 py-1 border-t border-brand-100 pt-2">
                  <dt className="text-brand-500 shrink-0">Agencies</dt>
                  <dd className="text-right text-brand-600">{row.agency}</dd>
                </div>
              </dl>
            </div>
          ))}
        </div>

        {/* Desktop Semantic Comparison Table (md+) */}
        <div
          tabIndex={0}
          role="region"
          aria-label="Reigel comparison table"
          className="hidden md:block overflow-x-auto rounded-2xl border border-brand-200 bg-surface-1 shadow-2xs"
        >
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-brand-200 bg-surface-2/80 text-xs font-bold uppercase tracking-wider text-brand-500">
                <th scope="col" className="px-5 py-4">Capability</th>
                <th scope="col" className="px-5 py-4 text-brand-950 bg-signal-400/15">
                  Reigel
                </th>
                <th scope="col" className="px-5 py-4">Typical SEO Tools</th>
                <th scope="col" className="px-5 py-4">Retainer Agencies</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-brand-100">
              {ROWS.map((row) => (
                <tr key={row.feature} className="hover:bg-surface-2/40 transition-colors">
                  <th scope="row" className="px-5 py-4 font-semibold text-brand-900">
                    {row.feature}
                  </th>
                  <td className="px-5 py-4 bg-signal-400/10 font-semibold text-brand-950">
                    <span className="inline-flex items-center gap-2">
                      <Check size={15} aria-hidden="true" className="shrink-0 text-success-600" />
                      <span>{row.reigel}</span>
                    </span>
                  </td>
                  <td className="px-5 py-4 text-brand-600">
                    <span className="inline-flex items-center gap-2">
                      <Minus size={14} aria-hidden="true" className="shrink-0 text-brand-400" />
                      <span>{row.tools}</span>
                    </span>
                  </td>
                  <td className="px-5 py-4 text-brand-600">
                    <span className="inline-flex items-center gap-2">
                      <Minus size={14} aria-hidden="true" className="shrink-0 text-brand-400" />
                      <span>{row.agency}</span>
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
