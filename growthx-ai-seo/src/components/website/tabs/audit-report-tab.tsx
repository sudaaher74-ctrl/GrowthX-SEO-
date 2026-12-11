"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, ChevronDown, Copy, Download, FileSpreadsheet, FileText, Loader2, Printer, X } from "lucide-react";
import { ActionButton, Panel, Pill, StatusNote, relativeTime } from "@/components/ui/console";
import { api, type WebsiteAuditReport } from "@/lib/api-client";
import { auditReportFilename, auditToCsv, auditToMarkdown, pageRows, severityWord } from "@/lib/audit-report";
import { download } from "@/lib/competitor-report";
import { renderAuditExecutivePrintHtml } from "@/lib/audit-executive-pdf";
import { openPrintHtmlWindow, triggerBlobDownload } from "@/lib/executive-pdf-chrome";
import { ContentIdeasPanels } from "@/components/content/content-ideas-panels";
import { ImplementationHandoffPanel } from "@/components/reports/implementation-handoff-panel";
import { BusinessContextStrip, ReportPlaybookSections } from "@/components/reports/report-playbook-sections";
import { AuditV2Panel } from "@/components/website/audit-v2-panel";
import { buildAuditImplementationSpecs } from "@/lib/implementation-specs";
import { useWorkspace, useWhiteLabel } from "@/hooks/use-growthx";
import { useSubscription } from "@/lib/subscription-engine";

const PRIORITY_TONE = { high: "bad", medium: "warn", low: "default" } as const;

/**
 * The whole Website Audit as one report a business owner can read: what is
 * wrong, why it matters, how to fix it and who can, written by Gemini from
 * the crawl, and downloadable.
 */
export function AuditReportTab({ projectId }: { projectId: string }) {
  const { orgId } = useWorkspace();
  const { subscription } = useSubscription(orgId);
  const { data: whiteLabel } = useWhiteLabel(orgId);
  const isWhiteLabeled = subscription?.tierId === "agency" && Boolean(whiteLabel?.whiteLabelEnabled);

  // A query rather than a mutation so the report survives switching tabs.
  // Never fetched on its own: each run spends model tokens.
  const report = useQuery({
    queryKey: ["audit-report", projectId],
    queryFn: () => api.generateAuditReport(projectId),
    enabled: false,
    staleTime: Infinity,
    gcTime: 60 * 60 * 1000,
    retry: false,
  });
  const saved = useQuery({
    queryKey: ["audit-report-latest", projectId],
    queryFn: () => api.getLatestAuditReport(projectId),
    enabled: Boolean(projectId),
    staleTime: 60 * 1000,
    retry: false,
  });
  const data: WebsiteAuditReport | undefined = report.data ?? saved.data ?? undefined;

  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);

  const copyUrl = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedUrl(url);
      window.setTimeout(() => setCopiedUrl((c) => (c === url ? null : c)), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  const printReport = (r: WebsiteAuditReport) => {
    openPrintHtmlWindow(renderAuditExecutivePrintHtml(r, isWhiteLabeled ? whiteLabel : null));
  };

  const downloadExecutivePdf = async (r: WebsiteAuditReport) => {
    setDownloadingPdf(true);
    try {
      const { blob, filename } = await api.downloadAuditReportPdf(projectId, r.snapshotId);
      triggerBlobDownload(blob, filename || auditReportFilename(r, "pdf"));
    } catch {
      printReport(r);
    } finally {
      setDownloadingPdf(false);
    }
  };

  return (
    <div className="space-y-4">
      <Panel
        title="Full website report"
        subtitle="Everything the audit found, in plain words: what's wrong, why it matters, how to fix it and whether you can do it yourself. Based on the saved audit findings."
        actions={
          <ActionButton
            variant="primary"
            icon={report.isFetching ? <Loader2 size={13} className="animate-spin" /> : <FileText size={13} />}
            onClick={() => report.refetch()}
            disabled={report.isFetching || !projectId}
          >
            {report.isFetching ? "Writing report…" : data ? (data.facts.scope?.crawlJobId !== data.facts.scope?.latestCrawlJobId ? "Regenerate for latest crawl" : "Write a new report") : "Write my report"}
          </ActionButton>
        }
        padded
      >
        {report.isFetching ? (
          <p className="py-6 text-center text-[12px] text-brand-500">Gemini is reading your audit. This can take up to a minute.</p>
        ) : report.error ? (
          <p className="py-4 text-center text-[12px] text-error-600">{(report.error as Error).message}</p>
        ) : !data ? (
          <p className="py-6 text-center text-[12px] text-brand-500">
            Press &quot;Write my report&quot;. You can then download it as a document or a spreadsheet, or print it to PDF.
          </p>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] text-brand-400">
              Written {relativeTime(data.generatedAt)}
              {isWhiteLabeled && whiteLabel?.agencyName ? ` · White-label: ${whiteLabel.agencyName}` : " · Reigel Audit Intelligence"}
            </span>
            {data.facts.scope?.runUnavailable ? (
              <Pill tone="warn">Crawl run unavailable · regenerate report</Pill>
            ) : data.facts.scope?.crawlJobId && data.facts.scope.crawlJobId !== data.facts.scope.latestCrawlJobId ? (
              <Pill tone="warn">Older crawl · {data.facts.scope.crawlJobId} · {data.facts.scope.crawledAt ? new Date(data.facts.scope.crawledAt).toLocaleString() : "date unavailable"}</Pill>
            ) : null}
            <span className="ml-auto flex flex-wrap gap-2">
              <ActionButton icon={<FileText size={13} />} onClick={() => download(auditReportFilename(data, "md"), auditToMarkdown(data), "text/markdown")}>
                Report (.md)
              </ActionButton>
              <ActionButton icon={<FileSpreadsheet size={13} />} onClick={() => download(auditReportFilename(data, "csv"), auditToCsv(data), "text/csv")}>
                Data (.csv)
              </ActionButton>
              <ActionButton icon={<Printer size={13} />} onClick={() => printReport(data)}>
                Print View
              </ActionButton>
              <ActionButton
                variant="primary"
                icon={downloadingPdf ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />}
                onClick={() => downloadExecutivePdf(data)}
                disabled={downloadingPdf}
              >
                {downloadingPdf ? "Building PDF…" : isWhiteLabeled ? "White-Label PDF" : "Download Audit PDF"}
              </ActionButton>
            </span>
          </div>
        )}
      </Panel>

      <AuditV2Panel projectId={projectId} />

      {data && (() => {
        const healthSuppressed = data.facts.health?.status === "INSUFFICIENT_DATA" || data.facts.site?.healthScore == null;
        const r = data.facts.reconciliation;
        const s = data.facts.scope;
        return (
          <>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <div className="platform-data-card rounded-xl border border-brand-200 bg-surface-1 p-4 shadow-2xs" data-kpi="health">
                <p className="text-[10.5px] font-semibold uppercase tracking-wider text-brand-400">Health Score</p>
                <p className="mt-1.5 font-mono text-2xl font-black text-brand-950">
                  {healthSuppressed ? "Insufficient data" : `${data.facts.site?.healthScore}/100`}
                </p>
                <p className="mt-1 text-[11px] text-brand-500">
                  {healthSuppressed
                    ? (data.facts.health?.insufficientDataReason || "Suppressed — crawl evidence is incomplete")
                    : data.facts.site?.domain || "Crawled site"}
                </p>
              </div>
              <div className="platform-data-card rounded-xl border border-brand-200 bg-surface-1 p-4 shadow-2xs" data-kpi="search">
                <p className="text-[10.5px] font-semibold uppercase tracking-wider text-brand-400">Readable Pages (2xx)</p>
                <p className="mt-1.5 font-mono text-2xl font-black text-brand-950">
                  {data.facts.pages ? data.facts.pages.read.toLocaleString("en-US") : "—"}
                </p>
                <p className="mt-1 text-[11px] text-brand-500">
                  {data.facts.pages
                    ? `${(data.facts.pages.attempted ?? data.facts.pages.read).toLocaleString("en-US")} attempted${(data.facts.pages.blocked ?? 0) > 0 ? ` · ${(data.facts.pages.blocked ?? 0).toLocaleString("en-US")} fetch-refused` : ""} · ${data.facts.pages.broken} errors`
                    : "Crawl required"}
                </p>
              </div>
              <div className="platform-data-card rounded-xl border border-brand-200 bg-surface-1 p-4 shadow-2xs" data-kpi="health">
                <p className="text-[10.5px] font-semibold uppercase tracking-wider text-brand-400">Critical &amp; High issue groups</p>
                <p className="mt-1.5 font-mono text-2xl font-black text-brand-950">
                  {((data.facts.problemsBySeverity.CRITICAL ?? 0) + (data.facts.problemsBySeverity.HIGH ?? 0)).toLocaleString("en-US")}
                </p>
                <p className="mt-1 text-[11px] text-brand-500">
                  {data.facts.findingOccurrencesBySeverity?.CRITICAL != null
                    ? `${((data.facts.findingOccurrencesBySeverity.CRITICAL ?? 0) + (data.facts.findingOccurrencesBySeverity.HIGH ?? 0)).toLocaleString("en-US")} finding occurrences · `
                    : ""}{data.facts.problems.length + data.facts.moreProblems} groups · {data.facts.uniqueAffectedUrls?.toLocaleString("en-US") ?? "—"} unique URLs
                  {(data.facts.crawlAccessIssuesCount ?? 0) > 0
                    ? ` · ${(data.facts.crawlAccessIssuesCount ?? 0).toLocaleString("en-US")} fetch outcomes separate`
                    : ""}
                </p>
              </div>
              <div className="platform-data-card rounded-xl border border-brand-200 bg-surface-1 p-4 shadow-2xs" data-kpi="ai">
                <p className="text-[10.5px] font-semibold uppercase tracking-wider text-brand-400">Schema &amp; Crawl Signals</p>
                <p className="mt-1.5 font-mono text-2xl font-black text-brand-950">
                  {data.facts.pages ? data.facts.pages.withGoogleDetails.toLocaleString("en-US") : "—"}
                </p>
                <p className="mt-1 text-[11px] text-brand-500">
                  {data.facts.pages
                    ? `readable pages with schema · ${data.facts.pages.hiddenFromGoogle} non-indexable (crawl)`
                    : "Not measured"}
                </p>
              </div>
            </div>

            {(s || r) && (
              <Panel
                title="Audit Scope, Crawler Identity &amp; Population Reconciliation"
                subtitle="Directly observed from a single crawl run. Crawl fetch failures reflect Reigel Crawler only — not verified Googlebot."
                actions={<Pill tone="good">Observed · Measured</Pill>}
                padded
              >
                {s && (
                  <div className="grid grid-cols-1 gap-3 text-[12px] text-brand-700 md:grid-cols-2">
                    <div className="space-y-1">
                      <p><span className="font-semibold text-brand-950">Crawl Run ID:</span> <code className="font-mono text-[11px]">{s.crawlJobId ?? "Run unavailable"}</code></p>
                      <p><span className="font-semibold text-brand-950">Crawled At:</span> {s.crawledAt ? new Date(s.crawledAt).toLocaleString() : "—"}</p>
                      <p><span className="font-semibold text-brand-950">Crawler Identity:</span> {s.crawlerIdentity}</p>
                      <p><span className="font-semibold text-brand-950">Render Mode:</span> {s.renderMode.replace(/_/g, " ")}{s.renderedPages > 0 ? ` (${s.renderedPages.toLocaleString()} JS-rendered)` : ""}</p>
                    </div>
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap gap-1.5">
                        <Pill tone={s.searchConsoleState === "DATA_AVAILABLE" ? "good" : "warn"}>
                          Search Console: {s.searchConsoleState === "NOT_CONNECTED" ? "Not Connected" : (s.searchConsoleState ?? (s.searchConsoleConnected ? "Connected" : "Not Connected"))} · {s.searchConsoleDataUsed ? "used for priority" : "not used"}
                        </Pill>
                        <Pill tone={s.analyticsState === "DATA_AVAILABLE" ? "good" : "warn"}>
                          Analytics (GA4): {s.analyticsState === "NOT_CONNECTED" ? "Not Connected" : (s.analyticsState ?? (s.analyticsConnected ? "Connected" : "Not Connected"))} · {s.analyticsDataUsed ? "used" : "not used"}
                        </Pill>
                      </div>
                      <p className="text-[11.5px] leading-relaxed text-brand-600">
                        {s.searchConsoleState === "NOT_CONNECTED" || !s.searchConsoleConnected
                          ? "Search Console is not connected; search clicks, impressions, and Google indexing data are not included. "
                          : s.searchConsoleDataUsed
                            ? "Search Console clicks informed finding priority; this crawl does not verify Google-selected indexing or Googlebot access. "
                            : "Search Console is connected, but its data was not used in this report. "}
                        {s.analyticsState === "NOT_CONNECTED" || !s.analyticsConnected
                          ? "GA4 is not connected; traffic and conversions are not included."
                          : s.analyticsDataUsed
                            ? "GA4 data was used in this report."
                            : "GA4 is connected, but its traffic and conversion data was not used in this report."}
                      </p>
                    </div>
                  </div>
                )}

                {r && (
                  <div className="mt-3 border-t border-brand-200/70 pt-3">
                    <div className="grid grid-cols-2 gap-2 text-[11.5px] sm:grid-cols-4 lg:grid-cols-6">
                      <div className="rounded-lg border border-brand-200/70 bg-surface-2 px-2.5 py-2">
                        <span className="block text-[10px] uppercase text-brand-400">Discovered</span>
                        <span className="font-mono font-bold text-brand-950">{r.discovered.toLocaleString()}</span>
                      </div>
                      <div className="rounded-lg border border-brand-200/70 bg-surface-2 px-2.5 py-2">
                        <span className="block text-[10px] uppercase text-brand-400">Attempted</span>
                        <span className="font-mono font-bold text-brand-950">{r.attempted.toLocaleString()}</span>
                      </div>
                      <div className="rounded-lg border border-brand-200/70 bg-surface-2 px-2.5 py-2">
                        <span className="block text-[10px] uppercase text-brand-400">Readable 2xx</span>
                        <span className="font-mono font-bold text-success-700">{r.successful.toLocaleString()}</span>
                      </div>
                      <div className="rounded-lg border border-brand-200/70 bg-surface-2 px-2.5 py-2">
                        <span className="block text-[10px] uppercase text-brand-400">Fetch-Refused</span>
                        <span className="font-mono font-bold text-warning-700">{r.blocked.toLocaleString()}</span>
                      </div>
                      <div className="rounded-lg border border-brand-200/70 bg-surface-2 px-2.5 py-2">
                        <span className="block text-[10px] uppercase text-brand-400">HTTP Errors</span>
                        <span className="font-mono font-bold text-error-700">{r.errored.toLocaleString()}</span>
                      </div>
                      <div className="rounded-lg border border-brand-200/70 bg-surface-2 px-2.5 py-2">
                        <span className="block text-[10px] uppercase text-brand-400">Unreachable</span>
                        <span className="font-mono font-bold text-brand-700">{r.unreachable.toLocaleString()}</span>
                      </div>
                    </div>
                    <p className="mt-2 text-[11px] text-brand-500">
                      Reconciliation check: {r.successful.toLocaleString()} OK + {r.redirected.toLocaleString()} redirected + {r.blocked.toLocaleString()} fetch-refused + {r.errored.toLocaleString()} errors + {r.unreachable.toLocaleString()} unreachable = {r.attempted.toLocaleString()} attempted ({r.notFetched.toLocaleString()} discovered not fetched; {r.deduplicated.toLocaleString()} deduplicated; {r.canonicalized.toLocaleString()} canonicalized; {r.excludedFiles.toLocaleString()} non-HTML files excluded).
                    </p>
                  </div>
                )}
              </Panel>
            )}

            {data.facts.crawlComparison?.comparison && (() => {
              const delta = data.facts.crawlComparison!;
              const c = delta.comparison!;
              const date = (value: string | null) => value ? new Date(value).toLocaleString() : "—";
              return (
                <Panel title="Compared with previous crawl" subtitle="Only comparable URLs and exact checks are used to call an issue fixed." actions={<Pill tone="info">Run-to-run evidence</Pill>} padded>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-[11px]">
                      <thead><tr className="text-brand-500"><th className="p-2">Run</th><th className="p-2">Date</th><th className="p-2">Score</th><th className="p-2">Readable 2xx / discovered</th><th className="p-2">Attempted / discovered</th></tr></thead>
                      <tbody>
                        {[{ id: delta.previousCrawlId, run: c.baseline }, { id: delta.currentCrawlId, run: c.current }].map(({ id, run }) => (
                          <tr key={id ?? "missing"} className="border-t border-brand-100"><td className="p-2 font-mono">{id ?? "Unavailable"}</td><td className="p-2">{date(run.crawledAt)}</td><td className="p-2">{run.healthScore == null ? "Insufficient data" : `${run.healthScore}/100`}</td><td className="p-2">{run.readable.toLocaleString()} / {run.discovered.toLocaleString()} ({run.discovered ? Math.round(run.readable / run.discovered * 100) : 0}%)</td><td className="p-2">{run.attempted.toLocaleString()} / {run.discovered.toLocaleString()}</td></tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <p className="mt-2 text-[11.5px] text-brand-700">Comparable URLs: {c.comparableUrls.toLocaleString()} · new: {c.newlyDiscoveredUrls.toLocaleString()} · missing or unfetched: {c.previouslyReadableNowMissingOrUnfetched.toLocaleString()} · readable now: {c.newlyReadableUrls.toLocaleString()}</p>
                  <div className="mt-2 flex flex-wrap gap-1.5"><Pill tone="good">{delta.fixed.length} verified fixed</Pill><Pill tone="warn">{delta.stillBroken.length} still open</Pill><Pill tone="info">{delta.newIssues.length} new</Pill><Pill tone="warn">{delta.unableToVerify?.length ?? 0} unable to verify</Pill></div>
                  {c.warnings.length > 0 && <ul className="mt-2 list-disc pl-5 text-[11px] text-warning-700">{c.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>}
                  {c.fetchOrRedirectStatusChanged.length > 0 && <details className="mt-2"><summary className="cursor-pointer text-[11px] font-semibold text-brand-700">{c.fetchOrRedirectStatusChanged.length} fetch or redirect changes</summary><ul className="mt-1 space-y-1 text-[11px]">{c.fetchOrRedirectStatusChanged.map((item) => <li key={item.previousUrl} className="break-all"><code>{item.previousUrl}</code>: {item.previousStatus ?? "unknown"} → {item.currentStatus ?? "not fetched"}; destination {item.previousFinalUrl ?? "—"} → {item.currentFinalUrl ?? "—"}</li>)}</ul></details>}
                </Panel>
              );
            })()}

            {data.facts.health && (
              <Panel
                title={
                  data.facts.health.status === "INSUFFICIENT_DATA"
                    ? "Health Score Suppressed — Insufficient Data"
                    : `Health Score Calculation (${data.facts.health.score}/100)`
                }
                subtitle="Transparent formula, weights, denominator, and exclusions."
                actions={<Pill tone={data.facts.health.status === "INSUFFICIENT_DATA" ? "warn" : "good"}>Observed · Methodology</Pill>}
                padded
              >
                <p className="text-[12px] text-brand-700">
                  {data.facts.health.insufficientDataReason || data.facts.health.note}
                </p>
                <p className="mt-2 font-mono text-[11px] text-brand-500">
                  {data.facts.health.formula} · Numerator {data.facts.health.totalPenalty.toLocaleString()} capped penalty units ÷ denominator ({data.facts.health.pagesScored.toLocaleString()} score-eligible HTTP-response URLs × {data.facts.health.maxPenaltyPerUrl} = {(data.facts.health.pagesScored * data.facts.health.maxPenaltyPerUrl).toLocaleString()}) · {data.facts.health.pagesScored.toLocaleString()} score-eligible response URLs (2xx, 3xx, confirmed 4xx/5xx) of {data.facts.health.pagesAttempted.toLocaleString()} attempted; {data.facts.health.pagesExcluded.toLocaleString()} fetch-refused/unreachable excluded · Weights: Critical {data.facts.health.weights.CRITICAL}, High {data.facts.health.weights.HIGH}, Medium {data.facts.health.weights.MEDIUM}, Low {data.facts.health.weights.LOW} · Cap: {data.facts.health.maxPenaltyPerUrl}/URL
                </p>
              </Panel>
            )}
          </>
        );
      })()}

      {data?.facts.pages && (
        <StatusNote tone="info">
          Observed crawl (Reigel Crawler — not verified Googlebot): {data.facts.pages.read.toLocaleString("en-US")} readable 2xx pages fetched out of {(data.facts.pages.attempted ?? data.facts.pages.read).toLocaleString("en-US")} attempted{(data.facts.pages.blocked ?? 0) > 0 ? ` (${(data.facts.pages.blocked ?? 0).toLocaleString("en-US")} fetch-refused; cause unconfirmed — check Search Console before changing firewall settings)` : ""}; {data.facts.pages.hiddenFromGoogle.toLocaleString("en-US")} crawl-level non-indexable signals. Sections below are labeled Observed, Inferred, Recommended, or Illustrative.
        </StatusNote>
      )}

      {data?.facts.businessContext && <BusinessContextStrip ctx={data.facts.businessContext} />}

      {data && !data.analysis && (
        <Panel padded>
          <p className="text-[12px] text-warning-600">
            {data.analysisError ?? "The written report could not be made."} The measured facts below are complete and can still be downloaded.
          </p>
        </Panel>
      )}

      {data?.analysis && (
        <>
          <Panel title="Summary" actions={data.analysis.summarySource === "FACTS_AND_ACTION" ? <Pill tone="good">Observed facts · recommended next step</Pill> : <Pill tone="warn">Inferred · AI synthesis</Pill>} padded>
            <p className="text-[13px] leading-relaxed text-brand-950">{data.analysis.summary || "No summary returned."}</p>
            {data.analysis.scoreExplained && (
              <p className="mt-2 text-[12px] text-brand-600">
                <span className="font-semibold text-brand-950">Score note{data.facts.health?.status !== "INSUFFICIENT_DATA" && data.facts.site?.healthScore != null ? ` (${data.facts.site.healthScore}/100)` : " (Insufficient data)"}: </span>
                {data.analysis.scoreExplained}
              </p>
            )}
          </Panel>

          {data.analysis.fixes.length > 0 && (
            <Panel title="Start here · first three actions" subtitle="Ordered by measured impact, evidence confidence, site purpose, and available traffic data." actions={<Pill tone="info">Recommended</Pill>} padded>
              <ol className="space-y-2">{data.analysis.fixes.slice(0, 3).map((f, i) => <li key={`${f.title}-${i}`} className="rounded-lg border border-brand-200 p-3 text-[12px]"><div className="font-semibold text-brand-950">{i + 1}. {f.title}</div><p className="mt-1 text-brand-600">{f.priorityReason ?? "Priority reflects the measured issue and its evidence."} · {f.whoCanFix === "you" ? "Owner/CMS" : "Developer"} · {f.effort} effort</p>{f.steps[0] && <p className="mt-1"><span className="font-semibold">Next:</span> {f.steps[0]}</p>}{f.acceptanceCriteria && <p className="mt-1"><span className="font-semibold">Verify:</span> {f.acceptanceCriteria}</p>}{f.affectedUrls?.[0] && <p className="mt-1 break-all font-mono text-[11px]">Example: {f.affectedUrls[0]}</p>}{(f.affectedUrls?.length ?? 0) > 1 && <details className="mt-1"><summary className="cursor-pointer">All affected URLs ({f.affectedUrls!.length})</summary><ul className="mt-1 list-disc space-y-0.5 pl-5 font-mono text-[11px]">{f.affectedUrls!.map((url) => <li key={url} className="break-all">{url}</li>)}</ul></details>}</li>)}</ol>
            </Panel>
          )}
          {data.analysis.quickWins.length > 0 && <Panel title="Additional quick wins" subtitle="Suggestions grounded in the measured report." padded><ul className="list-disc space-y-0.5 pl-5 text-[12.5px] text-brand-950">{data.analysis.quickWins.map((q) => <li key={q}>{q}</li>)}</ul></Panel>}

          <Panel title={`Recommended actions (${data.analysis.fixes.length})`} subtitle="Recommended next steps from the measured findings; the full issue list follows below." actions={<Pill tone="info">Recommended Actions</Pill>} padded>
            <ol className="space-y-3">
              {data.analysis.fixes.map((f, i) => (
                <li key={`${f.title}-${i}`} className="rounded-xl border p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[11px] text-brand-400">{i + 1}</span>
                    <p className="text-[13px] font-semibold text-brand-950">{f.title}</p>
                    <Pill tone="info">Recommended</Pill>
                    <Pill tone={PRIORITY_TONE[f.priority]}>{f.priority}</Pill>
                    <Pill tone={f.whoCanFix === "you" ? "good" : "info"}>{f.whoCanFix === "you" ? "You can fix this" : "Needs your web developer"}</Pill>
                    <span className="ml-auto text-[11px] text-brand-400">
                      {f.pages ? `${f.pages.toLocaleString()} page${f.pages === 1 ? "" : "s"} · ` : ""}Effort: {f.effort}
                    </span>
                  </div>
                  {f.prerequisites && f.prerequisites.length > 0 && (
                    <div className="mt-2 rounded-lg border border-warning-200 bg-warning-50 px-3 py-2 text-[11.5px] text-warning-700">
                      <span className="font-semibold">Verify first (Prerequisite): </span>
                      {f.prerequisites.join(" · ")}
                    </div>
                  )}
                  {f.whatIsWrong && (
                    <p className="mt-2 text-[12px] text-brand-600">
                      <span className="font-semibold text-brand-950">What&apos;s wrong: </span>
                      {f.whatIsWrong}
                    </p>
                  )}
                  {f.whyItMatters && (
                    <p className="mt-1 text-[12px] text-brand-600">
                      <span className="font-semibold text-brand-950">Why it matters: </span>
                      {f.whyItMatters}
                    </p>
                  )}
                  {f.steps.length > 0 && (
                    <>
                      <p className="mt-2 text-[11px] font-semibold uppercase tracking-wide text-brand-400">How to fix it</p>
                      <ol className="mt-1 list-decimal space-y-0.5 pl-5 text-[12px] text-brand-950">
                        {f.steps.map((s, n) => (
                          <li key={n}>{s}</li>
                        ))}
                      </ol>
                    </>
                  )}
                  {f.priorityReason && <p className="mt-2 text-[11.5px] text-brand-600"><span className="font-semibold text-brand-950">Priority basis: </span>{f.priorityReason}</p>}
                  {f.acceptanceCriteria && <p className="mt-1 text-[11.5px] text-brand-600"><span className="font-semibold text-brand-950">How to verify: </span>{f.acceptanceCriteria}</p>}
                </li>
              ))}
            </ol>
          </Panel>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {data.analysis.whatIsGood.length > 0 && (
              <Panel title="What's already good" padded>
                <ul className="list-disc space-y-0.5 pl-5 text-[12px] text-brand-600">
                  {data.analysis.whatIsGood.map((g) => (
                    <li key={g}>{g}</li>
                  ))}
                </ul>
              </Panel>
            )}
            {data.analysis.dataGaps.length > 0 && (
              <Panel title="Not measured yet" padded>
                <ul className="list-disc space-y-0.5 pl-5 text-[12px] text-brand-600">
                  {data.analysis.dataGaps.map((g) => (
                    <li key={g}>{g}</li>
                  ))}
                </ul>
              </Panel>
            )}
          </div>

          {data.analysis.plan.length > 0 && (
            <Panel title="4-week plan" padded>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-4">
                {data.analysis.plan.map((w) => (
                  <div key={w.week} className="rounded-xl border bg-brand-50 p-3">
                    <p className="text-[12px] font-semibold text-brand-950">{w.week}</p>
                    <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-[12px] text-brand-600">
                      {w.actions.map((a) => (
                        <li key={a}>{a}</li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </Panel>
          )}

          {data.analysis.playbook && <ReportPlaybookSections playbook={data.analysis.playbook} />}
        </>
      )}

      {data && data.facts.problems.length > 0 && (
        <ImplementationHandoffPanel
          reportTitle="Website Audit"
          domain={data.facts.site?.domain}
          projectId={projectId}
          specs={buildAuditImplementationSpecs(data)}
          filenameSlug="website-audit"
          subtitle="Platform-agnostic technical specs with exact affected URLs, standard HTML/JSON-LD/redirect templates, and QA checks — hand directly to any web developer or CMS editor."
        />
      )}

      {data && <ContentIdeasPanels projectId={projectId} ideas={data.ideas} error={data.ideasError} />}

      {data && (
        <Panel title="Your pages, measured" subtitle="Counted from the latest read of your website. Included in both downloads.">
          <div className="divide-y">
            {pageRows(data).map((r) => (
              <div key={r.label} className="flex items-center gap-3 px-4 py-2 text-[12px]">
                <span className="w-4">
                  {r.ok == null ? null : r.ok ? <Check size={13} className="text-success-600" /> : <X size={13} className="text-error-600" />}
                </span>
                <span className="flex-1 text-brand-600">{r.label}</span>
                <span className="font-semibold text-brand-950">{r.value}</span>
              </div>
            ))}
            {pageRows(data).length === 0 && <p className="px-4 py-3 text-[12px] text-brand-500">Your website hasn&apos;t been read yet.</p>}
          </div>
        </Panel>
      )}

      {data && data.facts.problems.length > 0 && (
        <Panel
          title={`Every problem found (${data.facts.problems.length + data.facts.moreProblems})`}
          subtitle="Open any group to inspect full untruncated URLs, crawl evidence, severity rationale, and recommended actions."
          actions={<Pill tone="good">Observed / Inferred</Pill>}
        >
          <div className="divide-y">
            {data.facts.problems.map((p) => {
              const allUrls = p.fullUrls && p.fullUrls.length > 0 ? p.fullUrls : p.exampleUrls;
              return (
                <details key={p.issueType + p.title} className="group px-4 py-3">
                  <summary className="flex cursor-pointer list-none items-center gap-2.5">
                    <Pill tone={p.severity === "CRITICAL" ? "bad" : p.severity === "HIGH" ? "warn" : "default"}>{severityWord(p.severity)}</Pill>
                    <Pill tone={p.epistemicClass === "INFERRED" ? "warn" : "good"}>
                      {p.epistemicClass === "INFERRED" ? "Inferred cause" : "Observed"}
                    </Pill>
                    <span className="flex-1 text-[12.5px] font-semibold text-brand-950">{p.title}</span>
                    <span className="text-[10.5px] text-brand-500">{(p.findingOccurrences ?? p.pages).toLocaleString()} findings · {p.uniqueAffectedUrls?.toLocaleString() ?? p.pages.toLocaleString()} URLs</span>
                    <ChevronDown size={13} className="text-brand-400 transition-transform group-open:rotate-180" />
                  </summary>
                  <div className="mt-2 space-y-1.5 text-[12px] text-brand-600">
                    {p.severityCounts && (
                      <p>Finding severities: {Object.entries(p.severityCounts).map(([severity, count]) => `${count.toLocaleString()} ${severity.toLowerCase()}`).join(", ")}. The group badge shows its most severe finding.</p>
                    )}
                    {p.evidence && (
                      <p className="rounded-lg bg-surface-2 px-2.5 py-1.5 font-mono text-[11px] text-brand-800 break-words">
                        <span className="font-semibold text-brand-950">Captured evidence: </span>
                        {p.evidence}
                      </p>
                    )}
                    {p.priorityEvidence && (
                      <p className="mt-2 text-[11px] text-brand-500">
                        Priority evidence: Search Console property {p.priorityEvidence.propertyId} · {p.priorityEvidence.metric} · {p.priorityEvidence.dateStart}–{p.priorityEvidence.dateEnd} · {p.priorityEvidence.affectedClicks.toLocaleString()} of {p.priorityEvidence.totalClicks.toLocaleString()} project clicks · data for {p.priorityEvidence.affectedPagesWithData} of {p.priorityEvidence.affectedPages} affected pages.
                      </p>
                    )}
                    {p.templateClusters && p.templateClusters.length > 0 && (
                      <div className="pt-1">
                        <p className="text-[11px] font-semibold text-brand-700">Affected Templates (CMS / Route Grouping):</p>
                        <div className="mt-1 flex flex-wrap gap-1.5">
                          {p.templateClusters.map((t) => (
                            <span
                              key={t.key}
                              title={t.fixHint}
                              className="inline-flex items-center gap-1 rounded-md border border-brand-200 bg-surface-2 px-2 py-0.5 text-[10.5px] font-medium text-brand-800"
                            >
                              <span>{t.label}</span>
                              <code className="font-mono text-[10px] text-brand-500">{t.pattern}</code>
                              <strong className="font-mono">{t.count}</strong>
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                    {p.severityRationale && (
                      <p className="text-[11.5px] text-brand-500">
                        <span className="font-semibold text-brand-700">Severity rationale: </span>
                        {p.severityRationale}
                      </p>
                    )}
                    <p>
                      <span className="font-semibold text-brand-950">Why it matters: </span>
                      {p.why}
                    </p>
                    <p>
                      <span className="font-semibold text-brand-950">Recommended action: </span>
                      {p.action}
                    </p>
                    {allUrls.length > 0 && (
                      <div className="pt-1">
                        <p className="text-[11px] font-semibold text-brand-700">
                          Full affected URLs (showing {allUrls.length} of {p.pages.toLocaleString()} — click copy or open):
                        </p>
                        <ul className="mt-1 space-y-1 text-[11px] font-mono text-brand-600">
                          {allUrls.map((u) => (
                            <li key={u} className="flex items-start justify-between gap-2 rounded border border-brand-200/60 bg-surface-2/60 px-2 py-1">
                              {/^https?:\/\//.test(u) ? (
                                <a href={u} target="_blank" rel="noopener noreferrer" className="break-all text-accent-700 hover:underline">
                                  {u}
                                </a>
                              ) : (
                                <span className="break-all">{u}</span>
                              )}
                              <button
                                type="button"
                                onClick={() => copyUrl(u)}
                                className="inline-flex shrink-0 items-center gap-1 rounded border border-brand-200 bg-surface-1 px-1.5 py-0.5 text-[10px] font-sans font-semibold text-brand-700 hover:bg-brand-100 cursor-pointer"
                                title="Copy full URL"
                              >
                                {copiedUrl === u ? <Check size={10} className="text-success-600" /> : <Copy size={10} />}
                                <span>{copiedUrl === u ? "Copied" : "Copy"}</span>
                              </button>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                </details>
              );
            })}
            {data.facts.moreProblems > 0 && (
              <p className="px-4 py-3 text-[11.5px] text-brand-400">…and {data.facts.moreProblems} smaller problems, listed in the Problems to fix tab.</p>
            )}
          </div>
        </Panel>
      )}
    </div>
  );
}
