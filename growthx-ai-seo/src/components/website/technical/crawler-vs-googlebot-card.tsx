"use client";

import { useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, ExternalLink, Loader2, RefreshCw, ShieldCheck } from "lucide-react";
import { api } from "@/lib/api-client";
import type { CrawlerVsGooglebotRow } from "@/lib/api-types";
import { cn } from "@/lib/utils";

function verdictPill(verdict: CrawlerVsGooglebotRow["comparisonVerdict"]) {
  switch (verdict) {
    case "GOOGLE_INDEXED_REIGEL_BLOCKED":
      return {
        label: "Googlebot Indexed · Reigel Refused",
        cls: "bg-success-50 text-success-700 border-success-200",
      };
    case "BOTH_BLOCKED":
      return {
        label: "Both Blocked",
        cls: "bg-error-50 text-error-700 border-error-200",
      };
    case "CANONICAL_MISMATCH":
      return {
        label: "Canonical Mismatch",
        cls: "bg-warning-50 text-warning-700 border-warning-200",
      };
    case "ALIGNED":
      return {
        label: "Aligned",
        cls: "bg-brand-100 text-brand-700 border-brand-200",
      };
    default:
      return {
        label: "Unverified in GSC",
        cls: "bg-warning-50 text-warning-700 border-warning-200",
      };
  }
}

export function CrawlerVsGooglebotCard({
  projectId,
  blockedCount,
}: {
  projectId: string | null;
  blockedCount: number;
}) {
  const queryClient = useQueryClient();
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);
  const [inspectNote, setInspectNote] = useState<string | null>(null);

  const comparison = useQuery({
    queryKey: ["crawler-vs-googlebot", projectId],
    queryFn: () => api.searchIntelligence.crawlerVsGooglebot(projectId!),
    enabled: Boolean(projectId),
    retry: false,
  });

  const verifyBlocked = useMutation({
    mutationFn: () =>
      api.searchIntelligence.inspect(projectId!, {
        includeBlocked: true,
        limit: 15,
      }),
    onSuccess: (res) => {
      setInspectNote(
        res.note ||
          `Checked ${res.inspected} blocked URL(s) via Google Search Console URL Inspection (${res.quotaLeft} daily quota left).`,
      );
      void queryClient.invalidateQueries({ queryKey: ["crawler-vs-googlebot", projectId] });
    },
    onError: (err) => {
      setInspectNote(err instanceof Error ? err.message : "Could not inspect URLs in Search Console.");
    },
  });

  const data = comparison.data;
  if (!projectId || (!comparison.isLoading && !data)) return null;
  if (data && !data.connected && blockedCount === 0 && data.rows.length === 0) return null;

  return (
    <div
      className="rounded-xl border bg-surface-1 p-5 shadow-card"
      style={{ borderColor: "var(--border-color)" }}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <ShieldCheck size={16} className="text-brand-700" />
            <h3 className="text-sm font-bold text-brand-950">
              Reigel Crawler vs. Real Googlebot (Search Console URL Inspection)
            </h3>
            <span className="rounded-full bg-brand-100 px-2.5 py-0.5 text-[10px] font-bold text-brand-700">
              Observed · Verified Telemetry
            </span>
          </div>
          <p className="mt-1 text-xs text-brand-600">
            Compares what Reigel&apos;s crawler saw (not verified Googlebot) against Google&apos;s actual URL Inspection
            API for the exact same URLs.
          </p>
        </div>

        {data?.connected ? (
          <button
            type="button"
            onClick={() => verifyBlocked.mutate()}
            disabled={verifyBlocked.isPending || blockedCount === 0}
            className="inline-flex items-center gap-1.5 rounded-lg bg-signal-400 px-3 py-1.5 text-xs font-bold text-signal-ink shadow-2xs transition hover:bg-signal-500 disabled:opacity-50 cursor-pointer"
          >
            {verifyBlocked.isPending ? (
              <Loader2 size={13} className="animate-spin" />
            ) : (
              <RefreshCw size={13} />
            )}
            <span>
              {verifyBlocked.isPending
                ? "Checking Googlebot…"
                : blockedCount > 0
                  ? "Verify Blocked URLs in GSC"
                  : "No Blocked URLs to Verify"}
            </span>
          </button>
        ) : (
          <Link
            href="/integrations"
            className="inline-flex items-center gap-1.5 rounded-lg border border-brand-200 bg-surface-1 px-3 py-1.5 text-xs font-semibold text-brand-800 hover:bg-brand-100 transition"
          >
            <span>Connect Search Console to Verify Googlebot</span>
            <ExternalLink size={12} />
          </Link>
        )}
      </div>

      {inspectNote && (
        <div className="mt-3 rounded-lg border border-brand-200 bg-surface-2/60 px-3 py-2 text-xs text-brand-800">
          {inspectNote}
        </div>
      )}

      {data && (
        <div className="mt-3 flex flex-wrap gap-3 text-xs text-brand-700">
          <span className="rounded-md border border-brand-200 bg-surface-2/50 px-2.5 py-1 font-medium">
            Reigel Fetch-Refused: <strong className="font-mono">{data.summary.blockedByReigel.toLocaleString()}</strong>
          </span>
          <span className="rounded-md border border-brand-200 bg-surface-2/50 px-2.5 py-1 font-medium">
            Refused URLs Checked in GSC: <strong className="font-mono">{data.summary.blockedInspected.toLocaleString()}</strong>
          </span>
          {data.summary.blockedInspected > 0 && (
            <span className="rounded-md border border-success-200 bg-success-50 px-2.5 py-1 font-medium text-success-800">
              Googlebot Indexed Anyway: <strong className="font-mono">{data.summary.googleIndexedAmongBlocked.toLocaleString()}</strong>
            </span>
          )}
          {data.summary.canonicalMismatchCount > 0 && (
            <span className="rounded-md border border-warning-200 bg-warning-50 px-2.5 py-1 font-medium text-warning-800">
              Canonical Mismatches: <strong className="font-mono">{data.summary.canonicalMismatchCount.toLocaleString()}</strong>
            </span>
          )}
        </div>
      )}

      {data && data.rows.length > 0 && (
        <div className="mt-4 overflow-x-auto rounded-lg border border-brand-200/80">
          <table className="w-full text-left text-xs">
            <thead className="bg-surface-2/80 text-[10.5px] font-bold uppercase tracking-wider text-brand-500">
              <tr>
                <th className="px-3 py-2">Affected URL (Full)</th>
                <th className="px-3 py-2">Reigel Crawler</th>
                <th className="px-3 py-2">Googlebot (GSC)</th>
                <th className="px-3 py-2">Comparison</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-brand-200/60">
              {data.rows.slice(0, 15).map((row) => {
                const badge = verdictPill(row.comparisonVerdict);
                return (
                  <tr key={row.url} className="hover:bg-surface-2/40">
                    <td className="px-3 py-2 align-top max-w-[340px]">
                      <div className="flex items-start gap-1.5">
                        <span className="font-mono text-[11px] text-brand-900 break-all">{row.url}</span>
                        <button
                          type="button"
                          onClick={() => {
                            void navigator.clipboard.writeText(row.url);
                            setCopiedUrl(row.url);
                            setTimeout(() => setCopiedUrl(null), 1500);
                          }}
                          title="Copy full URL"
                          className="shrink-0 rounded p-1 text-brand-400 hover:bg-brand-100 hover:text-brand-800 cursor-pointer"
                        >
                          {copiedUrl === row.url ? <Check size={11} className="text-success-600" /> : <Copy size={11} />}
                        </button>
                      </div>
                    </td>
                    <td className="px-3 py-2 align-top font-mono text-[11px] text-brand-700 whitespace-nowrap">
                      {row.reigelCrawler.blocked
                        ? `HTTP ${row.reigelCrawler.statusCode ?? "?"} (Fetch refused)`
                        : `HTTP ${row.reigelCrawler.statusCode ?? "—"} · ${row.reigelCrawler.indexability ?? "UNKNOWN"}`}
                    </td>
                    <td className="px-3 py-2 align-top text-[11px] text-brand-700">
                      {row.googlebot ? (
                        <div>
                          <div className="font-semibold text-brand-900">
                            {row.googlebot.coverageState || row.googlebot.verdict || "Checked"}
                          </div>
                          {row.googlebot.lastCrawlTime && (
                            <div className="text-[10px] text-brand-500">
                              Last crawled: {row.googlebot.lastCrawlTime.slice(0, 10)}
                              {row.googlebot.crawledAs ? ` (${row.googlebot.crawledAs})` : ""}
                            </div>
                          )}
                        </div>
                      ) : (
                        <span className="text-brand-400">Not inspected yet</span>
                      )}
                    </td>
                    <td className="px-3 py-2 align-top whitespace-nowrap">
                      <span className={cn("inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold", badge.cls)}>
                        {badge.label}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
