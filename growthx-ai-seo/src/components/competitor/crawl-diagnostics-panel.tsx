"use client";

import { AlertTriangle, CheckCircle2, ChevronDown, Clock, Info, RotateCw, ShieldAlert } from "lucide-react";
import { relativeTime } from "@/components/ui/console";
import type {
  ComparisonReadiness,
  CrawlCoverageConfidence,
  CrawlCoverageState,
  CrawlDiagnosticSummary,
  CrawlFailureCategory,
} from "@/lib/api-client";
import { cn } from "@/lib/utils";

export function failureCategoryShortLabel(category: CrawlFailureCategory | null | undefined): string {
  switch (category) {
    case "CLOUDFLARE_CHALLENGE":
      return "Cloudflare challenge (403)";
    case "BOT_CHALLENGE":
      return "Bot challenge";
    case "HTTP_403_FORBIDDEN":
      return "HTTP 403 Forbidden";
    case "HTTP_429_RATE_LIMITED":
      return "HTTP 429 Rate limited";
    case "HTTP_5XX":
      return "HTTP 5xx Server error";
    case "HTTP_4XX":
      return "HTTP 4xx Error";
    case "ROBOTS_DISALLOWED":
      return "robots.txt disallowed";
    case "TIMEOUT":
      return "Timeout";
    case "DNS_ERROR":
      return "DNS error";
    case "TLS_ERROR":
      return "TLS error";
    case "CONNECTION_ERROR":
      return "Connection error";
    case "REDIRECT_ERROR":
      return "Redirect error";
    case "NON_HTML":
      return "Non-HTML";
    case "PARSE_ERROR":
      return "Parse error";
    case "EMPTY_CONTENT":
      return "Empty content";
    case "SSRF_BLOCKED":
      return "Reserved address";
    case "UNKNOWN_ERROR":
      return "Crawl error";
    default:
      return "Unavailable";
  }
}

export function crawlStateMeta(state: CrawlCoverageState): {
  label: string;
  tone: "good" | "warn" | "bad" | "neutral";
} {
  switch (state) {
    case "COMPLETE":
      return { label: "Complete", tone: "good" };
    case "PARTIAL":
      return { label: "Partial", tone: "warn" };
    case "LIMITED_COVERAGE":
      return { label: "Limited coverage", tone: "warn" };
    case "BLOCKED":
      return { label: "Blocked", tone: "bad" };
    case "FAILED":
      return { label: "Failed", tone: "bad" };
    case "IN_PROGRESS":
      return { label: "Crawling", tone: "neutral" };
    case "NOT_YET_CRAWLED":
    default:
      return { label: "Not yet crawled", tone: "neutral" };
  }
}

export function confidenceLabel(confidence: CrawlCoverageConfidence): string {
  switch (confidence) {
    case "HIGH":
      return "High confidence";
    case "MEDIUM":
      return "Medium confidence";
    case "LOW":
      return "Low confidence";
    case "NONE":
    default:
      return "No coverage";
  }
}

export function isComparisonUnavailable(
  diagnostics: CrawlDiagnosticSummary | null | undefined,
  comparisonState: ComparisonReadiness | undefined,
  pagesRead: number | null | undefined,
): boolean {
  if (comparisonState === "UNAVAILABLE" || diagnostics?.comparisonState === "UNAVAILABLE") return true;
  if (pagesRead === 0) return true;
  return false;
}

function formatDateTag(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return null;
  return `${relativeTime(iso)} (${iso.slice(0, 10)})`;
}

export function CrawlDiagnosticsPanel({
  domain,
  diagnostics,
  reading = false,
  onRetry,
  compact = false,
}: {
  domain: string;
  diagnostics: CrawlDiagnosticSummary;
  reading?: boolean;
  onRetry?: () => void;
  compact?: boolean;
}) {
  const state = crawlStateMeta(diagnostics.crawlState);
  const unavailable = diagnostics.comparisonState === "UNAVAILABLE";
  const partial = diagnostics.comparisonState === "PARTIAL";

  const toneContainer =
    state.tone === "bad"
      ? "border-error-200 bg-error-50/60 text-error-700"
      : state.tone === "warn"
        ? "border-warning-200 bg-warning-50/70 text-warning-700"
        : state.tone === "good"
          ? "border-brand-200 bg-surface-2/50 text-brand-700"
          : "border-brand-200 bg-surface-2/60 text-brand-600";

  const stateBadgeClass =
    state.tone === "bad"
      ? "border-error-200 bg-error-100/80 text-error-700"
      : state.tone === "warn"
        ? "border-warning-200 bg-warning-100/80 text-warning-700"
        : state.tone === "good"
          ? "border-success-200 bg-success-50 text-success-700"
          : "border-brand-200 bg-brand-100 text-brand-700";

  const lastSuccessText = formatDateTag(diagnostics.lastSuccessfulCrawlAt);
  const latestAttemptText = formatDateTag(diagnostics.latestAttemptAt);

  return (
    <div className={cn("rounded-xl border p-3.5 space-y-2.5", toneContainer)}>
      {/* Header row: state, confidence, failure badge, retry CTA */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-2 min-w-0">
          {state.tone === "bad" ? (
            <ShieldAlert size={15} className="mt-0.5 shrink-0 text-error-600" />
          ) : state.tone === "warn" ? (
            <AlertTriangle size={15} className="mt-0.5 shrink-0 text-warning-600" />
          ) : state.tone === "good" ? (
            <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-success-600" />
          ) : (
            <Info size={15} className="mt-0.5 shrink-0 text-brand-500" />
          )}
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className={cn("rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide", stateBadgeClass)}>
                {state.label}
              </span>
              <span className="rounded-full border border-brand-200/80 bg-surface-1 px-2 py-0.5 text-[10px] font-semibold text-brand-700">
                {confidenceLabel(diagnostics.coverageConfidence)}
              </span>
              {unavailable && (
                <span className="rounded-full border border-error-200 bg-surface-1 px-2 py-0.5 text-[10px] font-bold text-error-700">
                  Comparison unavailable
                </span>
              )}
              {partial && (
                <span className="rounded-full border border-warning-200 bg-surface-1 px-2 py-0.5 text-[10px] font-bold text-warning-700">
                  Partial comparison
                </span>
              )}
              {diagnostics.primaryFailureCategory && (
                <span className="rounded-md border border-brand-200/80 bg-surface-1 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-brand-800">
                  {failureCategoryShortLabel(diagnostics.primaryFailureCategory)}
                </span>
              )}
            </div>

            <p className="text-[12px] font-semibold text-brand-950 leading-snug">
              {unavailable
                ? `${diagnostics.counts.readable.toLocaleString()} readable pages; comparison unavailable`
                : diagnostics.failureSummary
                  ? `${diagnostics.counts.readable.toLocaleString()} readable of ${diagnostics.counts.attempted.toLocaleString()} attempted URLs`
                  : `${diagnostics.counts.readable.toLocaleString()} readable pages verified for ${domain}`}
            </p>

            {(diagnostics.failureSummary || diagnostics.comparisonUnavailableReason) && (
              <p className="text-[11.5px] leading-relaxed text-brand-700">
                {diagnostics.failureSummary || diagnostics.comparisonUnavailableReason}
              </p>
            )}
          </div>
        </div>

        {onRetry && (diagnostics.canRetry || unavailable || diagnostics.usingHistoricalData) && (
          <button
            type="button"
            onClick={onRetry}
            disabled={reading}
            className={cn(
              "inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition-colors disabled:opacity-40 cursor-pointer",
              diagnostics.canRetry
                ? "border-brand-950 bg-brand-950 text-surface-1 hover:bg-brand-800"
                : "border-brand-200 bg-surface-1 text-brand-700 hover:bg-brand-50 hover:text-brand-950",
            )}
          >
            <RotateCw size={11} className={reading ? "animate-spin" : ""} />
            <span>{reading ? "Crawling…" : diagnostics.canRetry ? "Retry crawl" : "Re-check"}</span>
          </button>
        )}
      </div>

      {/* Historical data preservation banner */}
      {diagnostics.usingHistoricalData && diagnostics.historicalDataNote && (
        <div className="flex items-start gap-2 rounded-lg border border-warning-200 bg-surface-1/90 px-3 py-2 text-[11px] text-warning-700">
          <Clock size={13} className="mt-0.5 shrink-0 text-warning-600" />
          <span>{diagnostics.historicalDataNote}</span>
        </div>
      )}

      {/* Separate attempted / readable / blocked / failed / robots.txt counts */}
      <div className="flex flex-wrap items-center gap-1.5 text-[10.5px]">
        <span className="rounded-md border border-brand-200/70 bg-surface-1 px-2 py-0.5 font-mono text-brand-700">
          Attempted: <strong>{diagnostics.counts.attempted.toLocaleString()}</strong>
        </span>
        <span className="rounded-md border border-brand-200/70 bg-surface-1 px-2 py-0.5 font-mono text-brand-700">
          Readable: <strong>{diagnostics.counts.readable.toLocaleString()}</strong>
        </span>
        <span className="rounded-md border border-brand-200/70 bg-surface-1 px-2 py-0.5 font-mono text-brand-700">
          Blocked: <strong>{diagnostics.counts.blocked.toLocaleString()}</strong>
        </span>
        <span className="rounded-md border border-brand-200/70 bg-surface-1 px-2 py-0.5 font-mono text-brand-700">
          Failed: <strong>{diagnostics.counts.failed.toLocaleString()}</strong>
        </span>
        {diagnostics.counts.robotsDisallowed > 0 && (
          <span className="rounded-md border border-brand-200/70 bg-surface-1 px-2 py-0.5 font-mono text-brand-700">
            robots.txt: <strong>{diagnostics.counts.robotsDisallowed.toLocaleString()}</strong>
          </span>
        )}
        {diagnostics.counts.redirected > 0 && (
          <span className="rounded-md border border-brand-200/70 bg-surface-1 px-2 py-0.5 font-mono text-brand-700">
            Redirected: <strong>{diagnostics.counts.redirected.toLocaleString()}</strong>
          </span>
        )}
      </div>

      {/* Timestamps & retry hint */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[10.5px] text-brand-600">
        <span>
          Last successful crawl:{" "}
          <strong className="text-brand-900">{lastSuccessText ?? "None yet"}</strong>
        </span>
        {latestAttemptText && latestAttemptText !== lastSuccessText && (
          <span>
            Latest attempt: <strong className="text-brand-900">{latestAttemptText}</strong>
          </span>
        )}
      </div>

      {diagnostics.retryHint && (
        <p className="text-[11px] leading-relaxed text-brand-600">{diagnostics.retryHint}</p>
      )}

      {/* Unavailable comparisons list */}
      {!compact && diagnostics.unavailableComparisons.length > 0 && (
        <div className="rounded-lg border border-brand-200/70 bg-surface-1/80 px-3 py-2 text-[11px] text-brand-700">
          <span className="font-semibold text-brand-900">Unavailable comparisons: </span>
          <span>{diagnostics.unavailableComparisons.join(" · ")}</span>
        </div>
      )}

      {/* Expandable per-URL technical details */}
      {diagnostics.sampleFailures.length > 0 && (
        <details className="rounded-lg border border-brand-200/80 bg-surface-1 text-brand-800">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-[11px] font-semibold text-brand-900">
            <span>
              Technical details ({diagnostics.sampleFailures.length} sampled URL
              {diagnostics.sampleFailures.length === 1 ? "" : "s"})
            </span>
            <ChevronDown size={13} className="text-brand-400" />
          </summary>
          <div className="divide-y divide-brand-100 border-t border-brand-100">
            {diagnostics.sampleFailures.map((sample, idx) => (
              <div key={`${sample.url}-${idx}`} className="px-3 py-2.5 space-y-1 text-[11px]">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="font-mono text-[10.5px] font-semibold text-brand-950 break-all">
                    {sample.url}
                  </span>
                  <span className="rounded bg-brand-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-brand-800">
                    {failureCategoryShortLabel(sample.failureCategory)}
                  </span>
                </div>
                <p className="text-brand-700">{sample.reason}</p>
                <div className="flex flex-wrap gap-x-3 gap-y-0.5 font-mono text-[10px] text-brand-500">
                  <span>HTTP: {sample.httpStatus ?? "none"}</span>
                  <span>Source: {sample.discoverySource}</span>
                  <span>Render: {sample.renderingMode}</span>
                  <span>
                    robots.txt:{" "}
                    {sample.robotsAllowed === false
                      ? `disallowed${sample.robotsEvidence ? ` (${sample.robotsEvidence})` : ""}`
                      : sample.robotsAllowed === true
                        ? "allowed"
                        : "unknown"}
                  </span>
                  {sample.contentType && <span>Type: {sample.contentType}</span>}
                  {sample.userAgent && <span>UA: {sample.userAgent}</span>}
                  <span>Retries: {sample.retryCount}</span>
                  {sample.timestamp && <span>At: {sample.timestamp.slice(0, 19).replace("T", " ")}Z</span>}
                </div>
                {sample.finalUrl && sample.finalUrl !== sample.url && (
                  <p className="font-mono text-[10px] text-brand-500 break-all">
                    Final URL: {sample.finalUrl}
                  </p>
                )}
                {sample.redirectChain.length > 1 && (
                  <p className="font-mono text-[10px] text-brand-500 break-all">
                    Chain: {sample.redirectChain.map((h) => `${h.status} ${h.url}`).join(" -> ")}
                  </p>
                )}
                {sample.retryReasons.length > 0 && (
                  <p className="font-mono text-[10px] text-brand-500">
                    Retry reasons: {sample.retryReasons.join(", ")}
                  </p>
                )}
                {sample.technicalDetail && (
                  <p className="font-mono text-[10px] text-brand-500 break-all">
                    Detail: {sample.technicalDetail}
                  </p>
                )}
              </div>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}
