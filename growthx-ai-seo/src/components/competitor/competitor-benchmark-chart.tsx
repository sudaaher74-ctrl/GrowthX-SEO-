"use client";

import { useMemo, useState } from "react";
import type { CompetitorWebsite, TrackedCompetitor } from "@/lib/api-client";
import { cn } from "@/lib/utils";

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

function getInitials(name: string): string {
  return name
    .trim()
    .split(/[\s.-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("") || "?";
}

function faviconUrl(domain: string): string | null {
  try {
    const hostname = new URL(domain.includes("://") ? domain : `https://${domain}`).hostname;
    if (!hostname || !hostname.includes(".")) return null;
    return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(hostname)}&sz=64`;
  } catch {
    return null;
  }
}

function CompanyMark({ name, domain, isYou }: { name: string; domain: string; isYou: boolean }) {
  const [failed, setFailed] = useState(false);
  const src = faviconUrl(domain);

  if (!src || failed) {
    return (
      <span
        aria-hidden="true"
        className={cn(
          "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border text-[10px] font-bold",
          isYou
            ? "border-success-500/25 bg-success-500/10 text-success-600"
            : "border-brand-200 bg-surface-1 text-brand-500",
        )}
      >
        {getInitials(name)}
      </span>
    );
  }

  return (
    <span
      className={cn(
        "inline-flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-xl border bg-white p-1",
        isYou ? "border-success-500/25" : "border-brand-200",
      )}
    >
      <img
        src={src}
        alt=""
        aria-hidden="true"
        loading="lazy"
        decoding="async"
        className="h-full w-full object-contain"
        onError={() => setFailed(true)}
      />
    </span>
  );
}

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
        health: site?.healthScore ?? competitor.healthScore ?? null,
        pages: site?.pagesRead ?? competitor.pagesCrawled ?? null,
        pageTypes: site?.pageTypes?.length ? site.pageTypes.length : null,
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
  const midpoint = Math.round((scaleMax / 2) * 10) / 10;

  return (
    <section className="rounded-2xl border border-brand-200 bg-surface-1 p-5 shadow-2xs" aria-labelledby="competitor-comparison-title">
      <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h2 id="competitor-comparison-title" className="text-[14px] font-semibold tracking-tight text-brand-950">
            Head-to-Head Comparison
          </h2>
          <p className="mt-1 text-[11.5px] leading-relaxed text-brand-500">
            Compare measured results from completed crawls and public listings.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[10.5px] font-medium text-brand-500">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-success-500" /> Your site
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-accent-500" /> Tracked rival
            </span>
            {yourValue != null && (
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3 w-px border-l border-dashed border-success-600" /> Your baseline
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

      <div className="space-y-2.5">
        {chartData.map((row) => {
          const width = Math.max(0, Math.min(100, (row.value / scaleMax) * 100));
          const baseline = yourValue == null ? null : Math.max(0, Math.min(100, (yourValue / scaleMax) * 100));
          const delta = !row.isYou && yourValue != null ? row.value - yourValue : null;

          return (
            <div
              key={row.id}
              className={cn(
                "rounded-xl border p-3 sm:p-3.5",
                row.isYou
                  ? "border-success-500/20 bg-success-500/[0.035]"
                  : "border-brand-200 bg-surface-2/55",
              )}
            >
              <div className="mb-2.5 flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <CompanyMark name={row.name} domain={row.domain} isYou={row.isYou} />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="break-words text-[12px] font-semibold text-brand-950">{row.name}</span>
                      {row.isYou && (
                        <span className="rounded-full border border-success-500/25 bg-success-500/10 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-success-700">
                          You
                        </span>
                      )}
                    </div>
                    <span className="block truncate text-[10.5px] text-brand-500">{row.domain}</span>
                  </div>
                </div>

                <div className="shrink-0 text-right">
                  <div className="text-[13px] font-bold tabular-nums text-brand-950">
                    {activeMetric.format(row.value)}
                  </div>
                  {row.isYou ? (
                    <span className="text-[9.5px] font-medium text-brand-500">Baseline</span>
                  ) : delta != null ? (
                    <span
                      className={cn(
                        "text-[9.5px] font-semibold tabular-nums",
                        delta > 0 ? "text-success-600" : delta < 0 ? "text-brand-500" : "text-brand-500",
                      )}
                    >
                      {delta > 0 ? "+" : ""}{activeMetric.format(delta)} vs you
                    </span>
                  ) : null}
                </div>
              </div>

              <div
                className="relative h-2.5 overflow-hidden rounded-full bg-brand-200/70"
                role="img"
                aria-label={`${activeMetric.label}: ${activeMetric.format(row.value)}${delta != null ? `, ${activeMetric.format(delta)} versus your site` : ""}`}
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
                    row.isYou ? "bg-success-500" : "bg-accent-500",
                  )}
                  style={{ width: `${width}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>

      <div className="mt-2 flex justify-between pl-0.5 text-[9.5px] tabular-nums text-brand-400" aria-hidden="true">
        <span>0</span>
        <span>{activeMetric.format(midpoint)}</span>
        <span>{activeMetric.format(scaleMax)}</span>
      </div>
    </section>
  );
}
