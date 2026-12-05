"use client";

import React, { useMemo, useState } from "react";
import { DonutChart } from "@/components/website/donut-chart";
import { cn } from "@/lib/utils";

export interface SearchQueryRow {
  key: string;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
}

export interface CtrOpportunityRow {
  key: string;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
  estimatedMissedClicks?: number;
}

type ViewMode = "top" | "striking" | "ctr";
const MAX_QUERY_ROWS = 5;

export function OrganicSearchCharts({
  allQueries,
  strikingQueries,
  ctrOpportunities,
  onSelectTab,
}: {
  allQueries: SearchQueryRow[];
  strikingQueries: SearchQueryRow[];
  ctrOpportunities: CtrOpportunityRow[];
  onSelectTab?: (tab: "top" | "page2" | "ctr") => void;
}) {
  const [mode, setMode] = useState<ViewMode>("top");

  const { slices, page1Share } = useMemo(() => {
    const total = allQueries.length;
    if (total === 0) return { slices: [], page1Share: 0 };
    const top3 = allQueries.filter((q) => q.position <= 3).length;
    const pos4to10 = allQueries.filter((q) => q.position > 3 && q.position <= 10).length;
    const pos11to20 = allQueries.filter((q) => q.position > 10 && q.position <= 20).length;
    const pos21plus = allQueries.filter((q) => q.position > 20).length;
    return {
      page1Share: Math.round(((top3 + pos4to10) / total) * 100),
      slices: [
        { label: "Top 3 (#1–3)", value: top3, color: "var(--color-success-500)" },
        { label: "Page 1 (#4–10)", value: pos4to10, color: "var(--color-accent-500)" },
        { label: "Striking (#11–20)", value: pos11to20, color: "var(--color-warning-500)" },
        { label: "Page 3+ (#21+)", value: pos21plus, color: "var(--color-brand-300)" },
      ].filter((s) => s.value > 0),
    };
  }, [allQueries]);

  const modes = useMemo(() => {
    const list: { id: ViewMode; label: string; tabTarget: "top" | "page2" | "ctr" }[] = [
      { id: "top", label: "Top Clicks", tabTarget: "top" },
    ];
    if (strikingQueries.length > 0) {
      list.push({ id: "striking", label: "Striking #11–20", tabTarget: "page2" });
    }
    if (ctrOpportunities.some((c) => (c.estimatedMissedClicks ?? 0) > 0)) {
      list.push({ id: "ctr", label: "Missed Clicks", tabTarget: "ctr" });
    }
    return list;
  }, [strikingQueries, ctrOpportunities]);

  const activeMode = modes.find((m) => m.id === mode) ?? modes[0];

  const barRows = useMemo(() => {
    if (activeMode.id === "striking") {
      return [...strikingQueries]
        .sort((a, b) => b.impressions - a.impressions)
        .slice(0, MAX_QUERY_ROWS)
        .map((q) => ({
          query: q.key,
          metricValue: q.impressions,
          metricLabel: "Impressions",
          clicks: q.clicks,
          impressions: q.impressions,
          position: q.position,
          ctrPct: Math.round((q.ctr || 0) * 1000) / 10,
          color: "var(--color-warning-500)",
        }));
    }
    if (activeMode.id === "ctr") {
      return [...ctrOpportunities]
        .filter((q) => (q.estimatedMissedClicks ?? 0) > 0)
        .sort((a, b) => (b.estimatedMissedClicks ?? 0) - (a.estimatedMissedClicks ?? 0))
        .slice(0, MAX_QUERY_ROWS)
        .map((q) => ({
          query: q.key,
          metricValue: Math.round(q.estimatedMissedClicks ?? 0),
          metricLabel: "Est. missed clicks",
          clicks: q.clicks,
          impressions: q.impressions,
          position: q.position,
          ctrPct: Math.round((q.ctr || 0) * 1000) / 10,
          color: "var(--color-accent-500)",
        }));
    }
    const sortedByClicks = [...allQueries].sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions);
    const hasClicks = sortedByClicks.some((q) => q.clicks > 0);
    return sortedByClicks.slice(0, MAX_QUERY_ROWS).map((q) => ({
      query: q.key,
      metricValue: hasClicks ? q.clicks : q.impressions,
      metricLabel: hasClicks ? "Clicks" : "Impressions",
      clicks: q.clicks,
      impressions: q.impressions,
      position: q.position,
      ctrPct: Math.round((q.ctr || 0) * 1000) / 10,
      color: hasClicks ? "var(--color-query-bar)" : "var(--color-accent-500)",
    }));
  }, [activeMode.id, allQueries, strikingQueries, ctrOpportunities]);

  if (allQueries.length === 0) {
    return null;
  }

  return (
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-12">
      {/* Left: SERP Position Buckets Donut */}
      <div className="lg:col-span-5 flex flex-col rounded-2xl border border-brand-200 bg-surface-1 p-4 shadow-2xs">
        <div className="mb-3 flex items-start justify-between gap-2">
          <div>
            <h3 className="text-[14px] font-semibold tracking-tight text-brand-950">
              SERP Rank Distribution
            </h3>
            <p className="mt-0.5 text-[11.5px] text-brand-500">
              Position spread across {allQueries.length.toLocaleString()} Search Console queries
            </p>
          </div>
          {onSelectTab && (
            <button
              type="button"
              onClick={() => onSelectTab("page2")}
              className="text-[11.5px] font-semibold text-accent-600 hover:text-accent-700 cursor-pointer shrink-0"
            >
              Page 2 →
            </button>
          )}
        </div>
        <div className="mt-2">
          <DonutChart
            data={slices}
            centerValue={`${page1Share}%`}
            centerLabel="Page 1"
            size={160}
            thickness={18}
            legendPosition="right"
            emptyText="No queries"
          />
        </div>
      </div>

      {/* Right: Top Clicks / Striking / Missed Clicks */}
      <div className="lg:col-span-7 flex flex-col rounded-2xl border border-brand-200 bg-surface-1 p-4 shadow-2xs">
        <div className="mb-3 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-[14px] font-semibold tracking-tight text-brand-950">
              {activeMode.id === "striking"
                ? "Page-2 Striking Distance Queries"
                : activeMode.id === "ctr"
                  ? "Highest Missed-Click Opportunities"
                  : "Top Performing Search Queries"}
            </h3>
            <p className="mt-0.5 text-[11.5px] text-brand-500">
              {activeMode.id === "striking"
                ? "Highest-impression queries sitting at #11–#20 ready to break into Page 1"
                : activeMode.id === "ctr"
                  ? "Queries getting fewer clicks than expected for their Google rank"
                  : "Highest-volume search queries driving organic visibility in Google"}
            </p>
          </div>

          {modes.length > 1 && (
            <div
              role="tablist"
              aria-label="Keyword chart view"
              className="inline-flex items-center gap-0.5 rounded-lg border border-brand-200/80 bg-brand-50 p-0.5 self-start sm:self-auto shrink-0"
            >
              {modes.map((m) => {
                const active = m.id === activeMode.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setMode(m.id)}
                    className={cn(
                      "rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap",
                      active
                        ? "bg-surface-1 text-brand-950 shadow-2xs"
                        : "text-brand-500 hover:text-brand-900",
                    )}
                  >
                    {m.label}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {barRows.length > 0 ? (
          <div className="space-y-1.5" role="list" aria-label={activeMode.label}>
            {(() => {
              const maxValue = Math.max(...barRows.map((row) => row.metricValue), 1);
              return barRows.map((row, index) => (
                <button
                  key={row.query}
                  type="button"
                  role="listitem"
                  title={row.query}
                  aria-label={`${row.query}: ${row.metricValue.toLocaleString()} ${row.metricLabel}`}
                  onClick={() => onSelectTab?.(activeMode.tabTarget)}
                  className={cn(
                    "group grid w-full grid-cols-[1.5rem_minmax(0,1fr)_auto] items-center gap-x-3 rounded-lg px-2 py-1 text-left transition-colors",
                    onSelectTab && "cursor-pointer hover:bg-brand-50",
                  )}
                >
                  <span className="text-[10px] font-semibold tabular-nums text-brand-400">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-[12px] font-medium text-brand-800 group-hover:text-brand-950">
                      {row.query}
                    </span>
                    <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-brand-100">
                      <span
                        className="block h-full rounded-full transition-[width]"
                        style={{ width: `${Math.max((row.metricValue / maxValue) * 100, row.metricValue > 0 ? 3 : 0)}%`, backgroundColor: row.color }}
                      />
                    </span>
                  </span>
                  <span className="text-right">
                    <span className="block text-[12px] font-semibold tabular-nums text-brand-950">
                      {row.metricValue.toLocaleString()}
                    </span>
                    <span className="block text-[9px] text-brand-400">{row.metricLabel}</span>
                  </span>
                </button>
              ));
            })()}
          </div>
        ) : (
          <p className="py-8 text-center text-xs text-brand-400">
            No matching opportunities in this period.
          </p>
        )}
      </div>
    </div>
  );
}
