"use client";

import Link from "next/link";
import { ArrowUpRight, Search, MousePointerClick, AlertCircle } from "lucide-react";

interface CrossSignalProps {
  clicks?: number | null;
  impressions?: number | null;
  strikingCount?: number;
  lowCtrCount?: number;
  ga4Sessions?: number | null;
  ga4Conversions?: number | null;
  ga4Connected?: boolean;
}

export function CrossSignalDiagnosis({
  clicks,
  impressions,
  strikingCount = 0,
  lowCtrCount = 0,
  ga4Sessions,
  ga4Conversions,
  ga4Connected = false,
}: CrossSignalProps) {
  const cards: Array<{
    title: string;
    badge: string;
    detail: string;
    href: string;
    cta: string;
  }> = [];

  if (strikingCount > 0) {
    cards.push({
      title: "Before Click (GSC): Striking-Distance Queries",
      badge: `${strikingCount} queries at pos 4–20`,
      detail:
        "People are already seeing your pages in Google. Improving titles, headings, and internal links can push these onto Page 1 top 3.",
      href: "/fix-engine",
      cta: "Stage in Action Plan",
    });
  }

  if (lowCtrCount > 0) {
    cards.push({
      title: "Before Click (GSC): Low-CTR Pages",
      badge: `${lowCtrCount} low-CTR opportunities`,
      detail:
        "High impressions with low clicks usually mean the title or meta description does not match what the buyer is looking for.",
      href: "/fix-engine",
      cta: "Improve Titles & Meta",
    });
  }

  if (ga4Connected && ga4Sessions != null && ga4Sessions > 0 && ga4Conversions === 0) {
    cards.push({
      title: "After Click (GA4): Visits Without Recorded Conversions",
      badge: `${ga4Sessions} human visits · 0 key events`,
      detail:
        "Visitors are landing on your site, but zero key events were recorded. Verify that WhatsApp, Call, or Order events are configured in GA4.",
      href: "/traffic",
      cta: "Inspect Traffic & Events",
    });
  } else if (!ga4Connected && (clicks ?? 0) > 0) {
    cards.push({
      title: "After Click (GA4): Connect Analytics for Full Funnel",
      badge: `${clicks} GSC clicks · GA4 not connected`,
      detail:
        "You have Google Search clicks, but GA4 is not connected yet—connect GA4 to see which landing pages convert visitors into leads.",
      href: "/settings?tab=integrations",
      cta: "Connect GA4",
    });
  }

  if (cards.length === 0 && (impressions ?? 0) === 0) {
    return null;
  }

  if (cards.length === 0) return null;

  return (
    <section className="rounded-2xl border border-brand-200/80 bg-surface-1 p-5 shadow-2xs">
      <div className="mb-3 flex items-center justify-between">
        <div>
          <h2 className="text-sm font-semibold text-brand-950">
            Cross-Signal Diagnosis (Before Click + After Click)
          </h2>
          <p className="text-xs text-brand-500">
            Combines Google Search Console (before click) with GA4 (after click) to pinpoint what to fix next
          </p>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full bg-brand-100 px-2.5 py-0.5 font-mono text-[10.5px] font-medium text-brand-700">
          <Search size={11} /> + <MousePointerClick size={11} />
        </span>
      </div>

      <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
        {cards.map((c) => (
          <div
            key={c.title}
            className="flex flex-col justify-between rounded-xl border border-brand-200/70 bg-surface-0 p-4"
          >
            <div>
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-brand-700">
                <AlertCircle size={13} className="text-brand-500" />
                <span>{c.badge}</span>
              </div>
              <h3 className="mt-1.5 text-sm font-semibold text-brand-950">
                {c.title}
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-brand-600">
                {c.detail}
              </p>
            </div>
            <Link
              href={c.href}
              className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-brand-900 hover:underline"
            >
              <span>{c.cta}</span>
              <ArrowUpRight size={12} />
            </Link>
          </div>
        ))}
      </div>
    </section>
  );
}
