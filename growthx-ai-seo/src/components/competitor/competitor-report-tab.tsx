"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Bot, ChevronDown, Download, ExternalLink, FileSpreadsheet, FileText, Loader2, Printer } from "lucide-react";
import { ActionButton, Panel, Pill, relativeTime } from "@/components/ui/console";
import { DomainLogo } from "@/components/ui/domain-logo";
import { ContentIdeasPanels } from "@/components/content/content-ideas-panels";
import { ImplementationHandoffPanel } from "@/components/reports/implementation-handoff-panel";
import { BusinessContextStrip, ReportPlaybookSections } from "@/components/reports/report-playbook-sections";
import { buildCompetitorImplementationSpecs } from "@/lib/implementation-specs";
import { api, type CompetitorIntelReport, type IntelPriority, type IntelReportRival } from "@/lib/api-client";
import { useWorkspace, useWhiteLabel } from "@/hooks/use-growthx";
import { useSubscription } from "@/lib/subscription-engine";
import {
  aiMentionText,
  download,
  reportFilename,
  reviewText,
  toCsv,
  toMarkdown,
} from "@/lib/competitor-report";
import { renderCompetitorExecutivePrintHtml } from "@/lib/competitor-executive-pdf";
import { openPrintHtmlWindow, triggerBlobDownload } from "@/lib/executive-pdf-chrome";

const PRIORITY_TONE: Record<IntelPriority, "bad" | "warn" | "default"> = { high: "bad", medium: "warn", low: "default" };

/**
 * The end of the Competitor Intelligence flow: why each rival ranks and what
 * they have that you do not, written by Sarvam from everything the other tabs
 * measured, to read here and take away.
 */
export function CompetitorReportTab({ projectId, rivalCount }: { projectId: string; rivalCount: number }) {
  const { orgId } = useWorkspace();
  const { subscription } = useSubscription(orgId);
  const { data: whiteLabel } = useWhiteLabel(orgId);
  const isWhiteLabeled = subscription?.tierId === "agency" && Boolean(whiteLabel?.whiteLabelEnabled);

  const [comparisonScope, setComparisonScope] = useState<"in_scope" | "all">("in_scope");

  // A query rather than a mutation so the report survives switching tabs.
  // Never fetched on its own: each run spends model tokens.
  const report = useQuery({
    queryKey: ["competitor-intel-report", projectId, comparisonScope],
    queryFn: () => api.generateCompetitorIntelReport(projectId, comparisonScope),
    enabled: false,
    staleTime: Infinity,
    gcTime: 60 * 60 * 1000,
    retry: false,
  });
  // The last report written, by the autopilot or an earlier Generate, so it
  // is here after a reload without spending model tokens again.
  const saved = useQuery({
    queryKey: ["competitor-report-latest", projectId],
    queryFn: () => api.getLatestCompetitorReport(projectId),
    enabled: Boolean(projectId),
    staleTime: 60 * 1000,
    retry: false,
  });
  const liveFacts = useQuery({
    queryKey: ["rival-advantages", projectId, comparisonScope],
    queryFn: () => api.getRivalAdvantages(projectId, comparisonScope),
    enabled: Boolean(projectId),
    staleTime: 5 * 60 * 1000,
    retry: false,
  });
  const data = report.data ?? saved.data ?? undefined;
  const activeFacts = data?.facts ?? liveFacts.data;
  const outOfScopeTotal = (activeFacts?.rivals ?? []).reduce(
    (sum, r) => sum + (r.advantages?.outOfScopeTotal ?? 0),
    0,
  );
  const offeringCount = activeFacts?.businessContext?.offerings?.length ?? 0;

  const [downloadingPdf, setDownloadingPdf] = useState(false);

  const printReport = (r: CompetitorIntelReport) => {
    openPrintHtmlWindow(renderCompetitorExecutivePrintHtml(r, isWhiteLabeled ? whiteLabel : null));
  };

  const downloadExecutivePdf = async (r: CompetitorIntelReport) => {
    setDownloadingPdf(true);
    try {
      const { blob, filename } = await api.downloadCompetitorReportPdf(projectId);
      triggerBlobDownload(blob, filename || reportFilename(r, "pdf"));
    } catch {
      printReport(r);
    } finally {
      setDownloadingPdf(false);
    }
  };

  return (
    <div className="space-y-4">
      <Panel
        title="Full competitor report"
        subtitle={
          comparisonScope === "in_scope" && outOfScopeTotal > 0
            ? `Focused on your ${offeringCount || "core"} products · ${outOfScopeTotal} unrelated rival product pages hidden so your plan stays relevant.`
            : `Compare your ${rivalCount} rival${rivalCount === 1 ? "" : "s"} using saved website audits: topics, page types, structured data, and a 4-week action plan.`
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-brand-200 bg-brand-50 p-0.5 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => setComparisonScope("in_scope")}
                className={`rounded-md px-2.5 py-1 transition cursor-pointer ${
                  comparisonScope === "in_scope"
                    ? "bg-signal-400 text-signal-ink font-bold"
                    : "text-brand-600 hover:text-brand-950"
                }`}
              >
                My products only
              </button>
              <button
                type="button"
                onClick={() => setComparisonScope("all")}
                className={`rounded-md px-2.5 py-1 transition cursor-pointer ${
                  comparisonScope === "all"
                    ? "bg-signal-400 text-signal-ink font-bold"
                    : "text-brand-600 hover:text-brand-950"
                }`}
              >
                All rival products
              </button>
            </div>
            <ActionButton
              variant="primary"
              icon={report.isFetching ? <Loader2 size={13} className="animate-spin" /> : <Bot size={13} />}
              onClick={() => report.refetch()}
              disabled={report.isFetching || !projectId}
            >
              {report.isFetching ? "Writing report…" : data ? "Regenerate" : "Generate report"}
            </ActionButton>
          </div>
        }
        padded
      >
        {report.isFetching ? (
          <p className="py-6 text-center text-[12px] text-brand-500">
            Comparing your site with {rivalCount} rival{rivalCount === 1 ? "" : "s"}. This can take up to a minute.
          </p>
        ) : report.error ? (
          <p className="py-4 text-center text-[12px] text-error-600">{(report.error as Error).message}</p>
        ) : !data ? (
          <p className="py-6 text-center text-[12px] text-brand-500">
            Press Generate report. You can then download it as a document, as a spreadsheet, or print it to PDF.
          </p>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] text-brand-400">
              Generated {relativeTime(data.generatedAt)}
              {isWhiteLabeled && whiteLabel?.agencyName ? ` · White-label: ${whiteLabel.agencyName}` : " · Reigel Competitive Intelligence"}
            </span>
            <span className="ml-auto flex flex-wrap gap-2">
              <ActionButton icon={<FileText size={13} />} onClick={() => download(reportFilename(data, "md"), toMarkdown(data), "text/markdown")}>
                Report (.md)
              </ActionButton>
              <ActionButton icon={<FileSpreadsheet size={13} />} onClick={() => download(reportFilename(data, "csv"), toCsv(data), "text/csv")}>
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
                {downloadingPdf ? "Building PDF…" : isWhiteLabeled ? "White-Label PDF" : "Download Competitor PDF"}
              </ActionButton>
            </span>
          </div>
        )}
      </Panel>

      {activeFacts &&
        ((activeFacts.you?.blockedPages ?? 0) > 0 ||
          activeFacts.rivals.some(
            (r) =>
              r.comparisonState === "UNAVAILABLE" ||
              r.comparisonState === "PARTIAL" ||
              (r.blockedPages ?? 0) > 0,
          )) && (
          <div className="flex items-start gap-2.5 rounded-xl border border-warning-200 bg-warning-50/70 px-4 py-3 text-[12px] text-warning-700">
            <AlertTriangle size={15} className="mt-0.5 shrink-0 text-warning-600" />
            <div className="min-w-0 space-y-0.5">
              <p className="font-semibold text-warning-700">Crawl coverage caveat</p>
              <p className="text-[11.5px] leading-relaxed">
                {(activeFacts.you?.blockedPages ?? 0) > 0
                  ? `Your site (${activeFacts.you?.domain}) had ${(activeFacts.you?.blockedPages ?? 0).toLocaleString()} unreadable URLs (${(activeFacts.you?.pagesCrawled ?? 0).toLocaleString()} readable${activeFacts.you?.crawlDiagnostics?.failureSummary ? ` — ${activeFacts.you.crawlDiagnostics.failureSummary}` : ""}). Comparisons reflect only readable pages.`
                  : activeFacts.rivals
                      .filter((r) => r.comparisonState === "UNAVAILABLE" || (r.blockedPages ?? 0) > 0)
                      .map((r) => {
                        const reason =
                          r.crawlDiagnostics?.failureSummary ||
                          r.crawlDiagnostics?.comparisonUnavailableReason ||
                          `${(r.pagesCrawled ?? 0).toLocaleString()} readable, ${(r.blockedPages ?? 0).toLocaleString()} blocked`;
                        return `${r.name}: ${r.comparisonState === "UNAVAILABLE" ? `0 readable pages; comparison unavailable (${reason})` : reason}`;
                      })
                      .join(" · ")}
              </p>
            </div>
          </div>
        )}

      {!data && liveFacts.data && liveFacts.data.rivals.length > 0 && (() => {
        const rivals = liveFacts.data.rivals;
        const comparableRivals = rivals.filter(
          (r) => r.comparisonState !== "UNAVAILABLE" && (r.pagesCrawled ?? 0) > 0 && r.advantages != null,
        );
        const missingTopicsTotal = comparableRivals.reduce((s, r) => s + (r.advantages?.missingTopicsTotal ?? 0), 0);
        const missingSchemas = Array.from(
          new Set(
            comparableRivals.flatMap((r) =>
              (r.advantages?.schema ?? []).filter((s) => s.them > 0 && s.you === 0).map((s) => s.type),
            ),
          ),
        );
        const topTopics = comparableRivals
          .flatMap((r) => (r.advantages?.missingTopics ?? []).slice(0, 2).map((t) => ({ ...t, rival: r.name })))
          .slice(0, 6);

        return (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <div className="rounded-xl border border-brand-200 bg-surface-1 p-4 shadow-2xs">
                <p className="text-[10.5px] font-semibold uppercase tracking-wider text-brand-400">Rivals Benchmarked</p>
                <p className="mt-1.5 font-mono text-2xl font-black text-brand-950">
                  {comparableRivals.length}/{rivals.length}
                </p>
                <p className="mt-1 text-[11px] text-brand-500">
                  {comparableRivals.length === 0
                    ? "Comparison unavailable (0 readable)"
                    : "Comparable crawls ready"}
                </p>
              </div>
              <div className="rounded-xl border border-brand-200 bg-surface-1 p-4 shadow-2xs">
                <p className="text-[10.5px] font-semibold uppercase tracking-wider text-brand-400">Missing Topic Pages</p>
                <p className="mt-1.5 font-mono text-2xl font-black text-brand-950">
                  {comparableRivals.length === 0 ? "—" : missingTopicsTotal.toLocaleString()}
                </p>
                <p className="mt-1 text-[11px] text-brand-500">
                  {comparableRivals.length === 0 ? "Requires readable rival pages" : "Topics rivals cover that you lack"}
                </p>
              </div>
              <div className="rounded-xl border border-brand-200 bg-surface-1 p-4 shadow-2xs">
                <p className="text-[10.5px] font-semibold uppercase tracking-wider text-brand-400">Missing Schema Types</p>
                <p className="mt-1.5 font-mono text-2xl font-black text-brand-950">
                  {comparableRivals.length === 0 ? "—" : missingSchemas.length}
                </p>
                <p className="mt-1 text-[11px] text-brand-500 truncate">
                  {comparableRivals.length === 0
                    ? "Comparison unavailable"
                    : missingSchemas.length
                      ? missingSchemas.slice(0, 3).join(", ")
                      : "Matched on schema"}
                </p>
              </div>
              <div className="rounded-xl border border-brand-200 bg-surface-1 p-4 shadow-2xs">
                <p className="text-[10.5px] font-semibold uppercase tracking-wider text-brand-400">AI Narrative Plan</p>
                <p className="mt-1.5 text-sm font-bold text-brand-950">Ready to Generate</p>
                <p className="mt-1 text-[11px] text-brand-500">Click Generate report for 4-week plan &amp; PDF</p>
              </div>
            </div>

            {topTopics.length > 0 && (
              <Panel
                title="Instant Crawl Snapshot: Top Missing Topics"
                subtitle="Live measured highlights from completed crawls. Generate the full report above for the complete 4-week action plan, JSON-LD code templates, and PDF export."
                padded
              >
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {topTopics.map((t) => (
                    <a
                      key={t.url}
                      href={t.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center justify-between gap-2 rounded-xl border border-brand-200/70 bg-surface-2/50 px-3.5 py-2.5 hover:border-brand-300 hover:bg-brand-50 transition-colors"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold text-brand-950">{t.title}</p>
                        <p className="text-[11px] text-brand-500">
                          {t.rival} · {t.wordCount.toLocaleString()} words
                        </p>
                      </div>
                      <ExternalLink size={12} className="shrink-0 text-brand-400" />
                    </a>
                  ))}
                </div>
              </Panel>
            )}
          </div>
        );
      })()}

      {data && (() => {
        const totalMissingTopics = data.facts.rivals.reduce((sum, r) => sum + (r.advantages?.missingTopicsTotal ?? 0), 0);
        const missingSchemaCount = new Set(
          data.facts.rivals.flatMap((r) =>
            (r.advantages?.schema ?? []).filter((s) => s.them > 0 && s.you === 0).map((s) => s.type),
          ),
        ).size;
        const aiAsked = data.facts.aiAnswers.asked;
        const aiYou = data.facts.aiAnswers.namedYou;
        return (
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="rounded-xl border border-brand-200 bg-surface-1 p-4 shadow-2xs">
              <p className="text-[10.5px] font-semibold uppercase tracking-wider text-brand-400">Rivals Benchmarked</p>
              <p className="mt-1.5 font-mono text-2xl font-black text-brand-950">{data.facts.rivals.length}</p>
              <p className="mt-1 text-[11px] text-brand-500">
                Your site: {data.facts.you?.pagesCrawled != null ? `${data.facts.you.pagesCrawled} pages crawled` : "not crawled"}
              </p>
            </div>
            <div className="rounded-xl border border-brand-200 bg-surface-1 p-4 shadow-2xs">
              <p className="text-[10.5px] font-semibold uppercase tracking-wider text-brand-400">Missing Topic Pages</p>
              <p className="mt-1.5 font-mono text-2xl font-black text-brand-950">{totalMissingTopics.toLocaleString("en-US")}</p>
              <p className="mt-1 text-[11px] text-brand-500">Topics rivals publish that you lack</p>
            </div>
            <div className="rounded-xl border border-brand-200 bg-surface-1 p-4 shadow-2xs">
              <p className="text-[10.5px] font-semibold uppercase tracking-wider text-brand-400">Missing Schema Types</p>
              <p className="mt-1.5 font-mono text-2xl font-black text-brand-950">{missingSchemaCount}</p>
              <p className="mt-1 text-[11px] text-brand-500">JSON-LD templates generated below</p>
            </div>
            <div className="rounded-xl border border-brand-200 bg-surface-1 p-4 shadow-2xs">
              <p className="text-[10.5px] font-semibold uppercase tracking-wider text-brand-400">AI Answer Citations</p>
              <p className="mt-1.5 font-mono text-2xl font-black text-brand-950">
                {aiAsked > 0 ? `${aiYou}/${aiAsked}` : "—"}
              </p>
              <p className="mt-1 text-[11px] text-brand-500">
                {aiAsked > 0 ? `${((aiYou / aiAsked) * 100).toFixed(1)}% mention rate vs rivals` : "Run AI Visibility to compare"}
              </p>
            </div>
          </div>
        );
      })()}

      {data?.facts.businessContext && <BusinessContextStrip ctx={data.facts.businessContext} />}

      {data && !data.analysis && (
        <Panel padded>
          <p className="text-[12px] text-warning-600">
            {data.analysisError ?? "The analysis could not be written."} The measured facts below are complete and can still be
            downloaded.
          </p>
        </Panel>
      )}

      {data?.analysis && (
        <>
          <Panel title="Summary" padded>
            <p className="text-[13px] leading-relaxed text-brand-950">{data.analysis.executiveSummary || "No summary returned."}</p>
          </Panel>

          {data.analysis.whyTheyRank.length > 0 && (
            <Panel title="Why they rank" subtitle="Suggested ranking factors from crawl evidence; competitor Google positions are not measured" padded>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {data.analysis.whyTheyRank.map((c) => (
                  <div key={c.competitor} className="rounded-xl border p-4">
                    <div className="flex items-center gap-2">
                      <p className="text-[13px] font-semibold text-brand-950">{c.competitor}</p>
                      <span className="ml-auto">
                        <Pill tone={PRIORITY_TONE[c.threat]}>{c.threat} threat</Pill>
                      </span>
                    </div>
                    <ul className="mt-2 space-y-1.5">
                      {c.reasons.map((x) => (
                        <li key={x.factor} className="text-[12px] text-brand-600">
                          <span className="font-semibold text-brand-950">{x.factor}</span>
                          {x.evidence ? `: ${x.evidence}` : ""}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </Panel>
          )}

          <Panel title={`What they have that you don't (${data.analysis.gaps.length})`} subtitle="Highest priority first" padded>
            {data.analysis.gaps.length === 0 && <p className="text-[12px] text-brand-500">No gaps returned.</p>}
            <ol className="space-y-3">
              {data.analysis.gaps.map((g, i) => (
                <li key={`${g.title}-${i}`} className="rounded-xl border p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[11px] text-brand-400">{i + 1}</span>
                    <p className="text-[13px] font-semibold text-brand-950">{g.title}</p>
                    <Pill tone={PRIORITY_TONE[g.priority]}>{g.priority}</Pill>
                    {g.rivals.map((r) => (
                      <Pill key={r}>{r}</Pill>
                    ))}
                    <span className="ml-auto text-[11px] text-brand-400">Effort: {g.effort}</span>
                  </div>
                  {g.evidence && (
                    <p className="mt-2 text-[12px] text-brand-600">
                      <span className="font-semibold text-brand-950">Evidence: </span>
                      {g.evidence}
                    </p>
                  )}
                  {g.whyItHelpsThemRank && (
                    <p className="mt-1 text-[12px] text-brand-600">
                      <span className="font-semibold text-brand-950">Why it helps them rank: </span>
                      {g.whyItHelpsThemRank}
                    </p>
                  )}
                  {g.howToBeatIt.length > 0 && (
                    <>
                      <p className="mt-2 text-[11px] font-semibold uppercase tracking-wide text-brand-400">How to beat it</p>
                      <ol className="mt-1 list-decimal space-y-0.5 pl-5 text-[12px] text-brand-950">
                        {g.howToBeatIt.map((f, n) => (
                          <li key={n}>{f}</li>
                        ))}
                      </ol>
                    </>
                  )}
                </li>
              ))}
            </ol>
          </Panel>

          {data.analysis.whereYouLead.length > 0 && (
            <Panel title="Where you lead" padded>
              <ul className="list-disc space-y-0.5 pl-5 text-[12px] text-brand-600">
                {data.analysis.whereYouLead.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            </Panel>
          )}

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

          {data.analysis.dataGaps.length > 0 && (
            <Panel title="Not measured yet" padded>
              <ul className="list-disc space-y-0.5 pl-5 text-[12px] text-brand-600">
                {data.analysis.dataGaps.map((g) => (
                  <li key={g}>{g}</li>
                ))}
              </ul>
            </Panel>
          )}
        </>
      )}

      {data && (
        <ImplementationHandoffPanel
          reportTitle="Competitor Intelligence"
          domain={data.facts.you?.domain}
          projectId={projectId}
          specs={buildCompetitorImplementationSpecs(data)}
          filenameSlug="competitor-intelligence"
          subtitle="Copy-paste JSON-LD templates for missing competitor schema types and page-build content briefs with exact rival word-count benchmarks — ready for any developer or writer."
        />
      )}

      {data && <ContentIdeasPanels projectId={projectId} ideas={data.ideas} error={data.ideasError} />}

      {data && (
        <Panel
          title="What each rival has, measured"
          subtitle="Counted from both crawls, the AI answer checks and Google listings. Included in both downloads."
        >
          <div className="divide-y">
            {data.facts.rivals.map((r) => (
              <RivalFacts key={r.domain} rival={r} asked={data.facts.aiAnswers.asked} namedYou={data.facts.aiAnswers.namedYou} />
            ))}
            {data.facts.rivals.length === 0 && <p className="px-4 py-3 text-[12px] text-brand-500">No rivals tracked yet.</p>}
          </div>
        </Panel>
      )}
    </div>
  );
}

function Row({ label, you, them }: { label: string; you: React.ReactNode; them: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[2fr_1fr_1fr] gap-2 border-b py-1 text-[12px] last:border-b-0">
      <span className="text-brand-600">{label}</span>
      <span className="text-brand-950">{you}</span>
      <span className="font-semibold text-brand-950">{them}</span>
    </div>
  );
}

function RivalFacts({ rival: r, asked, namedYou }: { rival: IntelReportRival; asked: number; namedYou: number }) {
  const a = r.advantages;
  const unavailable = r.comparisonState === "UNAVAILABLE" || (r.pagesCrawled ?? 0) === 0;
  const failureReason =
    r.crawlDiagnostics?.failureSummary ||
    r.crawlDiagnostics?.comparisonUnavailableReason ||
    "0 readable pages retrieved; comparison unavailable.";
  return (
    <details className="group px-4 py-3">
      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-3">
        <span className="inline-flex min-w-0 items-center gap-2 text-[12.5px] font-semibold text-brand-950"><DomainLogo domain={r.domain} name={r.name} size={24} className="rounded-md" />{r.name}</span>
        <span className="text-[11px] text-brand-400">{r.domain}</span>
        <span className="ml-auto text-[11px] text-brand-500">
          {unavailable
            ? "0 readable pages · comparison unavailable"
            : a
              ? `${a.missingTopicsTotal} topics you don't cover`
              : "needs a readable crawl of both sites"} · AI: {aiMentionText(r, asked)}
        </span>
        <ChevronDown size={13} className="text-brand-400 transition-transform group-open:rotate-180" />
      </summary>
      <div className="mt-3 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div>
          <div className="grid grid-cols-[2fr_1fr_1fr] gap-2 pb-1 text-[10.5px] font-semibold uppercase tracking-wide text-brand-400">
            <span>Measure</span>
            <span>You</span>
            <span>Them</span>
          </div>

          {a && (
            <>
              {a.pageTypes.map((t) => (
                <Row key={t.pageType} label={t.label} you={t.you} them={t.them} />
              ))}
              {a.schema.map((s) => (
                <Row key={s.type} label={`${s.type.toLowerCase()} structured data`} you={s.you} them={s.them} />
              ))}
              <Row label="Median words per page" you={a.depth.yourMedianWords ?? "—"} them={a.depth.theirMedianWords ?? "—"} />
              <Row label="In-depth pages (1,000+ words)" you={a.depth.yourLongPages} them={a.depth.theirLongPages} />
              <Row label="Questions answered in headings" you={a.questions.yourCount} them={a.questions.theirCount} />
              <Row label="Topics only this side covers" you={a.yourUniqueTopicsTotal} them={a.missingTopicsTotal} />
            </>
          )}
          {r.comparison
            .filter((c) => !a?.pageTypes.some((t) => t.label === c.label))
            .map((c) => (
            <Row key={c.label} label={c.label} you={c.you ?? "—"} them={c.them ?? "—"} />
          ))}
        </div>
        <div>
          <p className="text-[10.5px] font-semibold uppercase tracking-wide text-brand-400">Their pages you have no match for</p>
          {unavailable ? (
            <p className="mt-1 text-[12px] text-warning-700">
              Comparison unavailable: {failureReason}
            </p>
          ) : !a ? (
            <p className="mt-1 text-[12px] text-brand-500">Crawl both sites to compare pages.</p>
          ) : a.missingTopics.length === 0 ? (
            <p className="mt-1 text-[12px] text-brand-500">None found. You cover every topic they have a page for.</p>
          ) : (
            <ul className="mt-1 space-y-1">
              {a.missingTopics.map((t) => (
                <li key={t.url} className="flex items-start gap-2 text-[12px]">
                  <a href={/^https?:\/\//.test(t.url) ? t.url : undefined} target="_blank" rel="noopener noreferrer" className="text-brand-950 hover:underline">
                    {t.title}
                  </a>
                  <ExternalLink size={11} className="mt-0.5 shrink-0 text-brand-400" />
                  <span className="ml-auto shrink-0 text-[11px] text-brand-400">{t.wordCount} words</span>
                </li>
              ))}
              {a.missingTopicsTotal > a.missingTopics.length && (
                <li className="text-[11px] text-brand-400">…and {a.missingTopicsTotal - a.missingTopics.length} more</li>
              )}
            </ul>
          )}
          {a && a.questions.theirs.length > 0 && (
            <>
              <p className="mt-3 text-[10.5px] font-semibold uppercase tracking-wide text-brand-400">Questions they answer</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[12px] text-brand-600">
                {a.questions.theirs.map((q) => (
                  <li key={q}>{q}</li>
                ))}
              </ul>
            </>
          )}
          {r.catalogHighlights && r.catalogHighlights.length > 0 && (
            <>
              <p className="mt-3 text-[10.5px] font-semibold uppercase tracking-wide text-brand-400">
                Detected products &amp; pricing
              </p>
              <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[12px] text-brand-600">
                {r.catalogHighlights.map((c) => (
                  <li key={`${c.name}-${c.price ?? ""}`}>
                    <span className="font-medium text-brand-950">{c.name}</span>
                    {c.price ? ` · ${c.price}` : ""}
                  </li>
                ))}
              </ul>
            </>
          )}
          {r.marketingSignals && r.marketingSignals.length > 0 && (
            <>
              <p className="mt-3 text-[10.5px] font-semibold uppercase tracking-wide text-brand-400">
                Offers &amp; trust positioning
              </p>
              <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[12px] text-brand-600">
                {r.marketingSignals.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ul>
            </>
          )}
          {r.notes.length > 0 && <p className="mt-3 text-[11px] text-brand-400">{r.notes.join(" ")}</p>}
        </div>
      </div>
    </details>
  );
}
