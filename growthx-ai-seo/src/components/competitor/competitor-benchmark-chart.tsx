"use client";

import { useMemo, useState } from "react";
import type { CompetitorWebsite, TrackedCompetitor } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import { DomainLogo } from "@/components/ui/domain-logo";

type MetricId = "health" | "pages" | "pageTypes" | "reviews" | "aiCitations";

interface MetricConfig {
  id: MetricId;
  label: string;
  format: (value: number) => string;
  max?: number;
}

const METRICS: MetricConfig[] = [
  { id: "health", label: "Health", max: 100, format: (value) => `${Math.round(value)}/100` },
  { id: "pages", label: "Pages", format: (value) => Math.round(value).toLocaleString() },
  { id: "pageTypes", label: "Page Types", format: (value) => `${Math.round(value)} types` },
  { id: "reviews", label: "Google Reviews", format: (value) => Math.round(value).toLocaleString() },
  { id: "aiCitations", label: "AI Share", max: 100, format: (value) => `${Math.round(value)}%` },
];

export function CompetitorBenchmarkChart({
  yourBrand,
  yourDomain,
  yourHealth,
  yourPages,
  yourAiSharePct,
  youSite,
  rivals,
  sites,
}: {
  yourBrand: string;
  yourDomain: string;
  yourHealth: number | null;
  yourPages: number | null;
  yourAiSharePct?: number | null;
  youSite?: CompetitorWebsite | null;
  rivals: TrackedCompetitor[];
  sites: CompetitorWebsite[];
}) {
  const entities = useMemo(() => {
    const youRow = {
      id: "you",
      name: yourBrand || yourDomain || "Your Site",
      domain: yourDomain,
      isYou: true,
      health: yourHealth,
      pages: yourPages,
      pageTypes: youSite?.pageTypes?.length ? youSite.pageTypes.length : null,
      reviews: youSite?.reviewCount ?? null,
      aiCitations: yourAiSharePct != null ? Math.round(yourAiSharePct) : null,
    };

    const rivalRows = rivals.map((competitor) => {
      const site = sites.find(
        (candidate) => candidate.competitorId === competitor.id || candidate.domain === competitor.domain,
      );
      const diag = site?.crawlDiagnostics ?? competitor.crawlDiagnostics ?? null;
      const rawPages = site?.pagesRead ?? competitor.pagesCrawled ?? null;
      const unavailable =
        site?.comparisonState === "UNAVAILABLE" ||
        diag?.comparisonState === "UNAVAILABLE" ||
        competitor.comparisonState === "UNAVAILABLE" ||
        rawPages === 0;
      const partial =
        site?.comparisonState === "PARTIAL" ||
        diag?.comparisonState === "PARTIAL" ||
        competitor.comparisonState === "PARTIAL";
      const aiPct =
        competitor.aiCitationSharePct != null
          ? Math.round(competitor.aiCitationSharePct)
          : competitor.aiMentions && competitor.aiMentions.answers > 0
            ? Math.round((competitor.aiMentions.named / competitor.aiMentions.answers) * 100)
            : null;

      return {
        id: competitor.id,
        name: competitor.name || competitor.label || competitor.domain,
        domain: competitor.domain,
        isYou: false,
        health: unavailable || partial ? null : (site?.healthScore ?? competitor.healthScore ?? null),
        pages: unavailable ? null : rawPages,
        pageTypes: unavailable ? null : (site?.pageTypes?.length ? site.pageTypes.length : null),
        reviews: site?.reviewCount ?? competitor.reviewCount ?? null,
        aiCitations: aiPct,
      };
    });

    return [youRow, ...rivalRows];
  }, [yourBrand, yourDomain, yourHealth, yourPages, yourAiSharePct, youSite, rivals, sites]);

  const availableMetrics = useMemo(
    () =>
      METRICS.filter((metric) =>
        entities.some((entity) => {
          const value = entity[metric.id];
          return value != null && Number.isFinite(value);
        }),
      ),
    [entities],
  );

  const [selectedMetric, setSelectedMetric] = useState<MetricId>("health");
  const activeMetric =
    availableMetrics.find((metric) => metric.id === selectedMetric) ?? availableMetrics[0] ?? null;

  const chartData = useMemo(() => {
    if (!activeMetric) return [];
    const rows = entities
      .filter((entity) => entity[activeMetric.id] != null)
      .map((entity) => ({
        id: entity.id,
        name: entity.name,
        domain: entity.domain,
        isYou: entity.isYou,
        value: Number(entity[activeMetric.id]),
      }));
    const you = rows.filter((row) => row.isYou);
    const rivals = rows.filter((row) => !row.isYou).sort((a, b) => b.value - a.value);
    return [...you, ...rivals];
  }, [entities, activeMetric]);

  if (!activeMetric || chartData.length < 2) return null;

  const yourValue = chartData.find((row) => row.isYou)?.value ?? null;
  const scaleMax = activeMetric.max ?? Math.max(1, ...chartData.map((row) => row.value));
  const axisTicks = [0, 0.25, 0.5, 0.75, 1].map((fraction) => activeMetric.format(scaleMax * fraction));

  return (
    <section className="rounded-2xl border border-brand-200 bg-surface-1 p-5 shadow-2xs" aria-labelledby="competitor-comparison-title">
      <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h2 id="competitor-comparison-title" className="text-[14px] font-semibold tracking-tight text-brand-950">
            Head-to-Head Comparison
          </h2>
          <p className="mt-1 text-[11.5px] leading-relaxed text-brand-500">
            Compare crawl and listing data across your sites.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[10.5px] font-medium text-brand-500">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-success-600 dark:bg-success-400" /> Your site
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-accent-500" /> Tracked rival
            </span>
            {yourValue != null && (
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3 w-px border-l border-dashed border-success-600 dark:border-success-400" /> Your baseline
              </span>
            )}
          </div>
        </div>

        <div role="tablist" aria-label="Comparison metric" className="flex max-w-full flex-nowrap gap-1 overflow-x-auto rounded-xl border border-brand-200 bg-surface-2 p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {availableMetrics.map((metric) => {
            const active = metric.id === activeMetric.id;
            return (
              <button
                key={metric.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSelectedMetric(metric.id)}
                className={cn(
                  "whitespace-nowrap rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition-colors",
                  active
                    ? "bg-signal-400 text-signal-ink shadow-2xs"
                    : "text-brand-500 hover:bg-surface-3 hover:text-brand-900",
                )}
              >
                {metric.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="hidden grid-cols-[minmax(0,1.15fr)_minmax(160px,2fr)_auto] items-center gap-3 px-3 text-[10px] font-semibold uppercase tracking-wide text-brand-400 sm:grid">
        <span>Website</span>
        <span className="flex justify-between px-0.5 normal-case font-medium tracking-normal">
          {axisTicks.map((tick, index) => <span key={`${tick}-${index}`}>{tick}</span>)}
        </span>
        <span className="text-right">{activeMetric.label}</span>
      </div>

      <div className="space-y-2">
        {chartData.map((row) => {
          const width = Math.max(0, Math.min(100, (row.value / scaleMax) * 100));
          const baseline = yourValue == null ? null : Math.max(0, Math.min(100, (yourValue / scaleMax) * 100));
          const delta = !row.isYou && yourValue != null ? row.value - yourValue : null;
          const deltaLabel = delta == null
            ? null
            : `${delta > 0 ? "+" : delta < 0 ? "−" : ""}${Math.abs(delta).toLocaleString()} ${activeMetric.id === "health" ? "pts" : activeMetric.id === "aiCitations" ? "pp" : activeMetric.id === "pageTypes" ? "types" : activeMetric.id === "reviews" ? "reviews" : "pages"}`;

          return (
            <div
              key={row.id}
              className={cn(
                "grid grid-cols-1 items-center gap-2.5 rounded-xl border px-3 py-2.5 sm:grid-cols-[minmax(0,1.15fr)_minmax(160px,2fr)_auto] sm:gap-3 sm:px-3.5",
                row.isYou
                  ? "border-success-500/20 bg-success-500/[0.035]"
                  : "border-brand-200 bg-surface-2/55",
              )}
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <DomainLogo name={row.name} domain={row.domain} size={36} className={row.isYou ? "border-success-500/30" : ""} />
                <div className="min-w-0">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span title={row.name} className="min-w-0 truncate text-[12px] font-semibold text-brand-950">{row.name}</span>
                    {row.isYou && (
                      <span className="shrink-0 rounded-full border border-success-500/25 bg-success-500/10 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-success-700">
                        You
                      </span>
                    )}
                  </div>
                  <span title={row.domain} className="block truncate text-[10.5px] text-brand-500">{row.domain}</span>
                </div>
              </div>

              <div
                className="relative h-2.5 overflow-hidden rounded-full bg-brand-200/70"
                role="img"
                aria-label={`${activeMetric.label}: ${activeMetric.format(row.value)}${deltaLabel ? `, ${deltaLabel} versus your site` : ""}`}
              >
                <div className="absolute inset-y-0 left-1/4 z-[1] border-l border-brand-400/35" />
                <div className="absolute inset-y-0 left-1/2 z-[1] border-l border-brand-400/35" />
                <div className="absolute inset-y-0 left-3/4 z-[1] border-l border-brand-400/35" />
                {baseline != null && !row.isYou && (
                  <div className="absolute inset-y-0 z-[2] border-l border-dashed border-success-600/75" style={{ left: `${baseline}%` }} />
                )}
                <div
                  className={cn(
                    "absolute inset-y-0 left-0 rounded-full transition-[width] duration-300",
                    row.isYou ? "bg-success-600 dark:bg-success-400" : "bg-accent-500",
                  )}
                  style={{ width: `${width}%` }}
                />
              </div>

              <div className="flex items-center justify-between gap-2 sm:min-w-[112px] sm:flex-col sm:items-end sm:gap-0">
                <div className="text-[13px] font-bold tabular-nums text-brand-950">
                  {activeMetric.format(row.value)}
                </div>
                {row.isYou ? (
                  <span className="text-[9.5px] font-medium text-brand-500">Baseline</span>
                ) : deltaLabel ? (
                  <span
                    className={cn(
                      "text-[9.5px] font-semibold tabular-nums",
                      delta != null && delta > 0
                        ? "text-warning-700"
                        : delta != null && delta < 0
                          ? "text-success-700 dark:text-success-400"
                          : "text-brand-500",
                    )}
                  >
                    {deltaLabel} vs you
                  </span>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
