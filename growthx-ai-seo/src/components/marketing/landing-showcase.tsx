"use client";

import { useState } from "react";
import { CheckCircle2, ArrowUpRight, Layers, Search, Shield, FileText } from "lucide-react";
import { cn } from "@/lib/utils";

type ShowcaseId = "audit" | "search" | "competitors" | "reports";

const SHOWCASE_ITEMS: {
  id: ShowcaseId;
  label: string;
  icon: typeof Layers;
  headline: string;
  body: string;
  bullets: string[];
  metrics: { label: string; value: string; note: string }[];
}[] = [
  {
    id: "audit",
    label: "Website Audit",
    icon: Layers,
    headline: "See exactly what crawlers and LLMs see—down to the source field.",
    body: "Every finding cites the literal value observed on your page. When a page is blocked or returns 403, our cascade rule emits one clean alert instead of flooding you with false missing-title errors.",
    bullets: [
      "7 structured tabs: Audit Report, Technical Health, AI & Link Equity, Speed & Vitals, Pages, Content & Meta, Problems to Fix",
      "100-point deterministic On-Page SEO Scorecard per URL with CSV export and bulk staging",
      "Crawl Diff Ribbon highlights new, recurring, and resolved issues between crawls",
    ],
    metrics: [
      { label: "Click Depth", value: "0 → 4+", note: "Surfaces buried & orphan pages" },
      { label: "AI Access", value: "llms.txt", note: "GPTBot, ClaudeBot, PerplexityBot" },
      { label: "Speed", value: "LCP · INP · CLS", note: "PageSpeed + crawl latency buckets" },
    ],
  },
  {
    id: "search",
    label: "Organic & Traffic",
    icon: Search,
    headline: "Spot striking-distance keywords and conversion leaks immediately.",
    body: "Connect Google Search Console and GA4 to see page-2 opportunities (positions 11–20), low-CTR pages, keyword cannibalization, and your crawled-to-indexed funnel in one place.",
    bullets: [
      "One-click jump from any striking-distance query into the AI Content Writer",
      "Dedicated Views for Pages, Data Explorer, Index Status, Changes, Conversions, and Engagement",
      "Honest separation between GSC search data and GA4 website sessions",
    ],
    metrics: [
      { label: "Striking Distance", value: "Pos 11–20", note: "High-impression Page-2 wins" },
      { label: "Index Funnel", value: "Crawled → Live", note: "Grouped by Google's exact reason" },
      { label: "Attribution", value: "Changes View", note: "Correlates fixes with traffic shifts" },
    ],
  },
  {
    id: "competitors",
    label: "Rivals & Backlinks",
    icon: Shield,
    headline: "Track rival moves and verify real backlinks without a paid link index.",
    body: "Crawl up to 5 competitors per website to uncover content gaps and technical shifts. Import candidate referring URLs or GSC Links CSVs and verify live links directly from public pages.",
    bullets: [
      "4 competitor tabs: Battleground, Gaps, Rival Radar, and Full Report",
      "Confirmed Lost links require repeat checks at least 24 hours apart—zero false alarms",
      "Repairs broken destination pages on your site before drafting outreach recovery tasks",
    ],
    metrics: [
      { label: "Rival Cap", value: "Up to 5 / site", note: "Direct crawl + gap analysis" },
      { label: "Link Freshness", value: "7-day verify", note: "10-min rate-limited re-checks" },
      { label: "Outreach", value: "Human-in-loop", note: "Drafted plans, never auto-spammed" },
    ],
  },
  {
    id: "reports",
    label: "Reports & Portals",
    icon: FileText,
    headline: "Lock monthly proof and share zero-login white-label client portals.",
    body: "Stop rebuilding slide decks every month. Freeze historical monthly snapshots with KPIs, verified fixes, AI visibility checks, and account manager commentary—branded with your agency logo and colors.",
    bullets: [
      "Zero-login shareable client links (/share/report/[token]) with CSV export",
      "A4 print/PDF presets for Full Report, Traffic, AI Visibility, Fixes, and Audit",
      "Agency Clients directory tracks portfolio health, open criticals, and 30-day regressions",
    ],
    metrics: [
      { label: "Snapshots", value: "Frozen", note: "Historical KPIs locked per month" },
      { label: "Client Access", value: "Zero-login", note: "Token-gated white-label portal" },
      { label: "Exports", value: "PDF & CSV", note: "Ready for stakeholder handoff" },
    ],
  },
];

export function LandingShowcase() {
  const [selected, setSelected] = useState<ShowcaseId>("audit");
  const current = SHOWCASE_ITEMS.find((item) => item.id === selected) ?? SHOWCASE_ITEMS[0];

  return (
    <section
      id="showcase"
      className="border-b border-brand-200/80 bg-canvas py-20 sm:py-24"
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <div className="max-w-2xl">
          <p className="font-mono text-xs font-semibold uppercase tracking-wider text-primary-600">
            Inside the Workspace
          </p>
          <h2 className="mt-2.5 text-3xl font-bold tracking-[-0.03em] text-brand-950 sm:text-4xl">
            Built for clarity, not cluttered dashboards.
          </h2>
        </div>

        {/* Tab Strip */}
        <div
          role="tablist"
          aria-label="Workspace modules"
          className="mt-8 flex flex-wrap gap-2"
        >
          {SHOWCASE_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = item.id === selected;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSelected(item.id)}
                className={cn(
                  "inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-semibold transition-all cursor-pointer",
                  active
                    ? "border-brand-950 bg-brand-950 text-surface-1 shadow-2xs"
                    : "border-brand-200 bg-surface-1 text-brand-600 hover:border-brand-300 hover:text-brand-950",
                )}
              >
                <Icon size={15} aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* Active Panel */}
        <div className="mt-6 grid grid-cols-1 gap-6 rounded-2xl border border-brand-200 bg-surface-1 p-6 sm:p-8 lg:grid-cols-12 shadow-2xs">
          <div className="lg:col-span-7 space-y-5">
            <h3 className="text-2xl font-bold tracking-[-0.02em] text-brand-950">
              {current.headline}
            </h3>
            <p className="text-sm sm:text-[15px] leading-relaxed text-brand-500">
              {current.body}
            </p>
            <ul className="space-y-2.5 pt-1">
              {current.bullets.map((b) => (
                <li key={b} className="flex items-start gap-2.5 text-sm text-brand-700">
                  <CheckCircle2
                    size={16}
                    className="mt-0.5 shrink-0 text-success-600"
                    aria-hidden="true"
                  />
                  <span>{b}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="lg:col-span-5 flex flex-col justify-between gap-3 rounded-xl border border-brand-200 bg-canvas/70 p-5">
            <div className="space-y-3">
              <p className="font-mono text-[11px] font-semibold uppercase tracking-wider text-brand-500">
                Key Signals Measured
              </p>
              {current.metrics.map((m) => (
                <div
                  key={m.label}
                  className="rounded-xl border border-brand-200 bg-surface-1 p-3.5 flex items-center justify-between gap-3"
                >
                  <div>
                    <p className="text-xs font-medium text-brand-500">{m.label}</p>
                    <p className="text-[11px] text-brand-400 mt-0.5">{m.note}</p>
                  </div>
                  <span className="font-mono text-sm font-bold text-brand-950 shrink-0">
                    {m.value}
                  </span>
                </div>
              ))}
            </div>

            <a
              href="/login?mode=signup"
              className="mt-2 inline-flex items-center justify-center gap-1.5 rounded-xl bg-primary-600 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-primary-700"
            >
              <span>Try this module on your site</span>
              <ArrowUpRight size={14} aria-hidden="true" />
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}
