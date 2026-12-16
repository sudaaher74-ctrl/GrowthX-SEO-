"use client";

import { ArrowRight, History, TrendingDown, TrendingUp } from "lucide-react";
import { cn, formatRelativeTime } from "@/lib/utils";

interface HistoryRunLite {
  id?: string;
  healthScore?: number | null;
  pagesCrawled: number;
  pagesDiscovered?: number;
  attempted?: number | null;
  readable?: number | null;
  redirected?: number | null;
  errored?: number | null;
  blocked?: number | null;
  unreachable?: number | null;
  healthPagesScored?: number | null;
  healthCoverageRatio?: number | null;
  issuesFound: number;
  uniqueIssuesCount?: number;
  finishedAt?: string | null;
  createdAt?: string | null;
}

export function CrawlDiffRibbon({
  historyRuns,
  onJumpToIssues,
}: {
  historyRuns: HistoryRunLite[];
  onJumpToIssues?: () => void;
}) {
  if (historyRuns.length < 2) return null;

  // Runs may be oldest-first or newest-first; sort ascending by timestamp so latest is last
  const sorted = [...historyRuns].sort((a, b) => {
    const ta = new Date(a.finishedAt || a.createdAt || 0).getTime();
    const tb = new Date(b.finishedAt || b.createdAt || 0).getTime();
    return ta - tb;
  });

  const prev = sorted[sorted.length - 2];
  const curr = sorted[sorted.length - 1];

  const healthDelta =
    curr.healthScore != null && prev.healthScore != null
      ? Math.round(curr.healthScore) - Math.round(prev.healthScore)
      : null;
  const issuesDelta = curr.issuesFound - prev.issuesFound;
  const baselineReadable = prev.readable ?? null;
  const currentReadable = curr.readable ?? null;
  const baselineDiscovered = prev.pagesDiscovered ?? null;
  const currentDiscovered = curr.pagesDiscovered ?? null;
  const baselineAttempted = prev.attempted ?? prev.pagesCrawled;
  const currentAttempted = curr.attempted ?? curr.pagesCrawled;
  const baselineRedirected = prev.redirected ?? null;
  const currentRedirected = curr.redirected ?? null;
  const baselineCoverage = baselineDiscovered && baselineReadable != null
    ? Math.round((baselineReadable / baselineDiscovered) * 100)
    : null;
  const currentCoverage = currentDiscovered && currentReadable != null
    ? Math.round((currentReadable / currentDiscovered) * 100)
    : null;
  const comparableIssueCount =
    curr.uniqueIssuesCount != null &&
    prev.uniqueIssuesCount != null &&
    (curr.uniqueIssuesCount > 0 || curr.issuesFound === 0) &&
    (prev.uniqueIssuesCount > 0 || prev.issuesFound === 0);
  const issueDelta = comparableIssueCount
    ? curr.uniqueIssuesCount! - prev.uniqueIssuesCount!
    : issuesDelta;

  return (
    <div
      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-surface-1 px-4 py-2.5 text-xs shadow-2xs"
      style={{ borderColor: "var(--border-color)" }}
    >
      <div className="flex flex-wrap items-center gap-3">
        <span className="inline-flex items-center gap-1.5 font-semibold text-brand-700">
          <History size={13} className="text-signal-400" />
          <span>Since previous audit ({formatRelativeTime(prev.finishedAt || prev.createdAt || "")}):</span>
        </span>

        {healthDelta != null && (
          <span
            className={cn(
              "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-mono text-[11px] font-bold",
              healthDelta > 0
                ? "bg-success-50 text-success-700 border border-success-200/70"
                : healthDelta < 0
                  ? "bg-error-50 text-error-700 border border-error-200/70"
                  : "bg-brand-100 text-brand-600",
            )}
          >
            {healthDelta > 0 ? <TrendingUp size={11} /> : healthDelta < 0 ? <TrendingDown size={11} /> : null}
            <span>Health {healthDelta > 0 ? `+${healthDelta}` : healthDelta} pts</span>
          </span>
        )}

        <span
          className={cn(
            "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-mono text-[11px] font-bold",
            issueDelta < 0
              ? "bg-success-50 text-success-700 border border-success-200/70"
              : issueDelta > 0
                ? "bg-error-50 text-error-700 border border-error-200/70"
                : "bg-brand-100 text-brand-600",
          )}
        >
          {issueDelta < 0
            ? `${Math.abs(issueDelta)} fewer ${comparableIssueCount ? "unique findings" : "finding occurrences"}`
            : issueDelta > 0
              ? `+${issueDelta} ${comparableIssueCount ? "unique findings" : "finding occurrences"}`
              : "No issue-count change"}
        </span>

        {healthDelta === 0 && issueDelta === 0 && baselineReadable === currentReadable && baselineRedirected === currentRedirected ? (
          <span className="rounded-full bg-brand-100 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-brand-600">
            No changes — {currentReadable != null ? `${currentReadable} readable 2xx pages` : "metrics match previous audit"}
          </span>
        ) : (
          <>
            {healthDelta != null && baselineReadable !== currentReadable && (
              <span className="rounded-full bg-brand-100 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-brand-700">
                {baselineReadable != null && currentReadable != null
                  ? `Readable 2xx ${baselineReadable} → ${currentReadable}`
                  : "Readable page coverage unavailable for this comparison"}
              </span>
            )}
            {healthDelta != null && (baselineCoverage !== currentCoverage || baselineAttempted !== currentAttempted || baselineDiscovered !== currentDiscovered) && (
              <span className="rounded-full bg-brand-100 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-brand-700">
                {baselineCoverage != null && currentCoverage != null
                  ? `2xx coverage ${baselineCoverage}% → ${currentCoverage}% · attempted ${baselineAttempted} → ${currentAttempted} of ${baselineDiscovered} → ${currentDiscovered} discovered`
                  : "Coverage comparison unavailable for a legacy crawl"}
              </span>
            )}
            {healthDelta != null && baselineRedirected != null && currentRedirected != null && baselineRedirected !== currentRedirected && (
              <span className="rounded-full bg-brand-100 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-brand-700">
                Redirected {baselineRedirected} → {currentRedirected}
              </span>
            )}
          </>
        )}
        {healthDelta != null && healthDelta > 0 && baselineReadable != null && currentReadable != null && currentReadable < baselineReadable && (
          <span className="rounded-full border border-warning-200 bg-warning-50 px-2.5 py-0.5 font-semibold text-warning-800">
            Score rose while fewer pages returned HTTP 2xx; treat the increase as unverified progress.
          </span>
        )}
        {baselineReadable == null && currentReadable == null && curr.pagesCrawled !== prev.pagesCrawled && (
          <span className="rounded-full bg-brand-100 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-brand-700">
            Attempted URLs {prev.pagesCrawled} → {curr.pagesCrawled}
          </span>
        )}
      </div>

      {onJumpToIssues && issueDelta > 0 && (
        <button
          type="button"
          onClick={onJumpToIssues}
          className="inline-flex items-center gap-1 font-semibold text-error-700 hover:underline cursor-pointer"
        >
          <span>Review higher finding count</span>
          <ArrowRight size={12} />
        </button>
      )}
    </div>
  );
}
