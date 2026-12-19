"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Filter,
  Info,
  Sparkles,
  X,
} from "lucide-react";
import type { AiVisibilityWorkspaceResponse } from "@/lib/api-client";

type WorkspaceTab = "opportunities" | "answers" | "coverage" | "setup";

interface AiVisibilityOverviewProps {
  workspace: AiVisibilityWorkspaceResponse;
  creditsRemaining?: number | null;
  creditsLimit?: number | null;
  aiCyclesUsed?: number;
  aiCyclesLimit?: number;
  scanBusy?: boolean;
  canRunScan?: boolean;
  onRunScan?: () => void;
  setupContent?: ReactNode;
}

function outcomeBadge(outcome: string) {
  switch (outcome) {
    case "RECOMMENDED":
      return { label: "Recommended", cls: "bg-success-50 text-success-800 border-success-200" };
    case "CITED_AND_MENTIONED":
      return { label: "Cited & Mentioned (Not Recommended)", cls: "bg-warning-50 text-warning-800 border-warning-200" };
    case "CITED_ONLY":
      return { label: "Cited, not mentioned or recommended", cls: "bg-accent-50 text-accent-800 border-accent-200" };
    case "MENTIONED_ONLY":
      return { label: "Mentioned Only (Not Cited)", cls: "bg-accent-50 text-accent-800 border-accent-200" };
    case "FAILED":
      return { label: "Failed", cls: "bg-error-50 text-error-800 border-error-200" };
    case "NOT_MEASURED":
      return { label: "Not measured", cls: "bg-surface-2 text-brand-700 border-line" };
    default:
      return { label: "Measured zero", cls: "bg-surface-2 text-brand-700 border-line" };
  }
}

function sourceTypeLabel(sourceType: string) {
  switch (sourceType) {
    case "DIRECT_COMPETITOR":
      return "Competitor";
    case "APP_STORE":
      return "App Store";
    case "DIRECTORY":
      return "Directory";
    case "MARKETPLACE":
      return "Marketplace";
    case "PUBLISHER":
      return "Publisher";
    default:
      return "Other";
  }
}

export function AiVisibilityOverview({
  workspace,
  creditsRemaining,
  creditsLimit,
  aiCyclesUsed,
  aiCyclesLimit,
  scanBusy,
  canRunScan,
  onRunScan,
  setupContent,
}: AiVisibilityOverviewProps) {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>("opportunities");
  const [selectedOppId, setSelectedOppId] = useState<string | null>(null);
  const [evidenceDrawerOpen, setEvidenceDrawerOpen] = useState(false);

  // Coverage filters
  const [covProduct, setCovProduct] = useState("ALL");
  const [covLocation, setCovLocation] = useState("ALL");
  const [covState, setCovState] = useState<"ALL" | "MEASURED" | "NOT_MEASURED">("ALL");
  const [showAllMatrix, setShowAllMatrix] = useState(false);
  const [draftedPromptNotice, setDraftedPromptNotice] = useState<string | null>(null);

  // Saved answers filters
  const [ansSearch, setAnsSearch] = useState("");
  const [ansProduct, setAnsProduct] = useState("ALL");
  const [ansLocation, setAnsLocation] = useState("ALL");
  const [ansEngine, setAnsEngine] = useState("ALL");
  const [ansCompetitor, setAnsCompetitor] = useState("ALL");
  const [ansOutcome, setAnsOutcome] = useState("ALL");
  const [expandedAnswerId, setExpandedAnswerId] = useState<string | null>(null);
  const closeDrawerBtnRef = useRef<HTMLButtonElement | null>(null);

  const { results, scanSetup, coverage, opportunities, evidence, gapTasks } = workspace;

  const uniquePromptsTested = useMemo(
    () => new Set(coverage.rows.map((r) => r.buyerQuestion.toLowerCase().trim())).size,
    [coverage.rows],
  );

  const topThreeOpps = useMemo(() => opportunities.slice(0, 3), [opportunities]);
  const selectedOpp = useMemo(
    () => opportunities.find((o) => o.id === selectedOppId) ?? null,
    [opportunities, selectedOppId],
  );
  const selectedOppEvidence = useMemo(
    () => (selectedOpp ? evidence.find((e) => e.responseId === selectedOpp.id) ?? null : null),
    [evidence, selectedOpp],
  );

  useEffect(() => {
    if (!selectedOppId) return;
    closeDrawerBtnRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSelectedOppId(null);
        setEvidenceDrawerOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedOppId]);

  const filterOptions = useMemo(() => {
    const products = new Set<string>();
    const locations = new Set<string>();
    const engines = new Set<string>();
    const competitors = new Set<string>();
    for (const ev of evidence) {
      if (ev.productOrService) products.add(ev.productOrService);
      if (ev.location) locations.add(ev.location);
      if (ev.engine) engines.add(ev.engine);
      for (const c of ev.competitors) {
        if (c.sourceType !== "OWN_DOMAIN") competitors.add(c.name);
      }
    }
    return {
      products: [...products],
      locations: [...locations],
      engines: [...engines],
      competitors: [...competitors],
    };
  }, [evidence]);

  const filteredAnswers = useMemo(() => {
    const q = ansSearch.trim().toLowerCase();
    return evidence.filter((ev) => {
      if (ansProduct !== "ALL" && ev.productOrService !== ansProduct) return false;
      if (ansLocation !== "ALL" && ev.location !== ansLocation) return false;
      if (ansEngine !== "ALL" && ev.engine !== ansEngine) return false;
      if (ansOutcome !== "ALL" && ev.observedOutcome !== ansOutcome) return false;
      if (ansCompetitor !== "ALL" && !ev.competitors.some((c) => c.name === ansCompetitor)) return false;
      if (q && !ev.prompt.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [evidence, ansProduct, ansLocation, ansEngine, ansCompetitor, ansOutcome, ansSearch]);

  const testedComboCount = useMemo(
    () => coverage.productLocationMatrix.filter((c) => c.state === "MEASURED").length,
    [coverage.productLocationMatrix],
  );

  const visibleMatrixCells = useMemo(() => {
    const base = coverage.productLocationMatrix.filter((c) => {
      if (covProduct !== "ALL" && c.product !== covProduct) return false;
      if (covLocation !== "ALL" && c.location !== covLocation) return false;
      if (covState !== "ALL" && c.state !== covState) return false;
      return true;
    });
    if (showAllMatrix || covProduct !== "ALL" || covLocation !== "ALL" || covState !== "ALL") {
      return base;
    }
    // Default view: measured cells (gaps first) + up to 6 high-value untested combinations
    const measured = base.filter((c) => c.state === "MEASURED");
    const untested = base.filter((c) => c.state === "NOT_MEASURED").slice(0, 6);
    return [...measured, ...untested];
  }, [coverage.productLocationMatrix, covProduct, covLocation, covState, showAllMatrix]);

  const creditsExhausted = creditsRemaining !== null && creditsRemaining !== undefined && creditsRemaining <= 0;

  return (
    <div className="space-y-6 pb-12">
      {/* HEADER */}
      <header className="flex flex-wrap items-start justify-between gap-4 rounded-2xl border border-line bg-surface-1 p-5">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-bold tracking-tight text-brand-950">AI Visibility</h1>
            <span className="rounded-full border border-line bg-surface-2 px-2.5 py-0.5 text-xs font-medium text-brand-800">
              {workspace.businessName}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-brand-600">
            <span>
              Last scan: <strong className="text-brand-900">{results.scanDate || "Not yet scanned"}</strong>
            </span>
            <span>·</span>
            <span
              className={
                results.scanStatus === "COMPLETE" || results.scanStatus === "COMPLETED"
                  ? "font-semibold text-success-800"
                  : results.scanStatus === "PARTIAL"
                    ? "font-semibold text-warning-800"
                    : "font-semibold text-brand-700"
              }
            >
              {results.scanStatus === "COMPLETE" || results.scanStatus === "COMPLETED"
                ? "Complete"
                : results.scanStatus === "PARTIAL"
                  ? "Partial"
                  : results.scanStatus}
            </span>
            {results.scanStatusExplanation && (
              <span className="text-brand-500">— {results.scanStatusExplanation}</span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab("setup")}
            className="rounded-lg border border-line bg-surface-1 px-3 py-2 text-xs font-semibold text-brand-800 hover:bg-surface-2"
          >
            Scan setup
          </button>
          {onRunScan && (
            <button
              type="button"
              disabled={scanBusy || !canRunScan || creditsExhausted}
              onClick={onRunScan}
              className="rounded-lg bg-brand-950 px-3.5 py-2 text-xs font-semibold text-white hover:bg-brand-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {scanBusy ? "Running scan…" : "Run scan"}
            </button>
          )}
        </div>
      </header>

      {/* ONE COMPACT RESULTS CARD */}
      <section aria-labelledby="results-card-heading" className="rounded-2xl border border-line bg-surface-1 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="results-card-heading" className="text-sm font-semibold text-brand-950">
            Measured Visibility Summary
          </h2>
          <span className="text-xs text-brand-500">
            Engines measured: {results.measuredEngines.length > 0 ? results.measuredEngines.join(", ") : "None yet"}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <div className="rounded-xl border border-line bg-surface-2/60 p-3.5">
            <div className="text-xs text-brand-600">Recommended</div>
            <div className="mt-1 text-xl font-bold text-brand-950">
              {results.recommended.count} / {results.recommended.denominator}
            </div>
            <div className="text-[11px] text-brand-500">{results.recommended.ratePct}% of answers</div>
          </div>

          <div className="rounded-xl border border-line bg-surface-2/60 p-3.5">
            <div className="text-xs text-brand-600">Mentioned</div>
            <div className="mt-1 text-xl font-bold text-brand-950">
              {results.mentioned.count} / {results.mentioned.denominator}
            </div>
            <div className="text-[11px] text-brand-500">{results.mentioned.ratePct}% named in text</div>
          </div>

          <div className="rounded-xl border border-line bg-surface-2/60 p-3.5">
            <div className="text-xs text-brand-600">Cited</div>
            <div className="mt-1 text-xl font-bold text-brand-950">
              {results.cited.count} / {results.cited.denominator}
            </div>
            <div className="text-[11px] text-brand-500">{results.cited.ratePct}% linked {workspace.domain}</div>
          </div>

          <div className="rounded-xl border border-line bg-surface-2/60 p-3.5">
            <div className="text-xs text-brand-600">Questions tested</div>
            <div className="mt-1 text-xl font-bold text-brand-950">{uniquePromptsTested}</div>
            <div className="text-[11px] text-brand-500">{results.measuredAnswers} engine answers</div>
          </div>

          <div className="col-span-2 lg:col-span-1 rounded-xl border border-accent-200 bg-accent-50/40 p-3.5">
            <div className="flex items-center justify-between gap-1">
              <span className="text-xs font-medium text-accent-900">GA4 AI referral visits</span>
              <span className="rounded border border-accent-200 bg-surface-1 px-1.5 py-0.5 text-[10px] font-semibold text-accent-800">
                Separate
              </span>
            </div>
            <div className="mt-1 text-xl font-bold text-brand-950">
              {results.ga4AiReferrals.state === "DISCONNECTED"
                ? "Disconnected"
                : results.ga4AiReferrals.state === "DATA_UNAVAILABLE"
                  ? "Data unavailable"
                  : results.ga4AiReferrals.sessions}
            </div>
            <div className="text-[11px] text-brand-600">
              {results.ga4AiReferrals.byEngine.length > 0
                ? results.ga4AiReferrals.byEngine.map((e) => `${e.engine}: ${e.sessions}`).join(", ")
                : results.ga4AiReferrals.dateRange || "Last 28 days"}
            </div>
          </div>
        </div>

        <p className="flex items-center gap-2 text-xs text-brand-600">
          <Info className="h-3.5 w-3.5 shrink-0 text-brand-500" />
          <span>
            GA4 visits count real clicks from AI tools to your site; AI Visibility rates count saved answers to sampled test prompts.
          </span>
        </p>
      </section>

      {/* TOP 3 OPPORTUNITIES */}
      <section aria-labelledby="top-opps-heading" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="top-opps-heading" className="text-base font-semibold text-brand-950">
            Top 3 Opportunities
          </h2>
          {opportunities.length > 3 && (
            <button
              type="button"
              onClick={() => setActiveTab("opportunities")}
              className="text-xs font-semibold text-accent-700 hover:underline"
            >
              See all opportunities ({opportunities.length})
            </button>
          )}
        </div>

        {topThreeOpps.length === 0 ? (
          <div className="rounded-xl border border-line bg-surface-1 p-5 text-sm text-brand-600">
            No unrecommended measured opportunities found in the latest scan.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
            {topThreeOpps.map((opp) => {
              const badge = outcomeBadge(opp.observedOutcome);
              const metaLine = [opp.productOrService, opp.location].filter(Boolean).join(" · ");
              const countNotes: string[] = [];
              if ((opp.otherEngineCount ?? 0) > 0) {
                countNotes.push(`${opp.otherEngineCount} other engine answer${opp.otherEngineCount === 1 ? "" : "s"}`);
              }
              if ((opp.distinctPromptCount ?? 1) > 1) {
                countNotes.push(`${opp.distinctPromptCount} questions grouped`);
              }
              return (
                <article
                  key={opp.id}
                  className="flex flex-col justify-between rounded-xl border border-line bg-surface-1 p-4 space-y-3"
                >
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-brand-700">
                        {metaLine || "General"}
                      </span>
                      <span className="rounded bg-brand-950 px-2 py-0.5 text-[11px] font-semibold text-white">
                        {opp.engine}
                      </span>
                    </div>

                    <h3 className="text-sm font-semibold text-brand-950 line-clamp-2">{opp.prompt}</h3>

                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${badge.cls}`}>
                        {badge.label}
                      </span>
                      {countNotes.length > 0 && (
                        <span className="text-[11px] text-brand-500">
                          {countNotes.join(" · ")}
                        </span>
                      )}
                    </div>

                    <p className="text-xs text-brand-700">
                      <strong className="text-brand-950">Why it matters: </strong>
                      {opp.whyPrioritized}
                    </p>
                    <p className="text-xs text-brand-700">
                      <strong className="text-brand-950">Next step: </strong>
                      {opp.recommendedAction.summary}
                    </p>
                  </div>

                  <div className="flex items-center justify-between border-t border-line pt-2.5">
                    <span className="text-[11px] text-brand-500">{opp.freshnessDate || "Latest"}</span>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedOppId(opp.id);
                        setEvidenceDrawerOpen(false);
                      }}
                      className="rounded-lg border border-line bg-surface-2 px-3 py-1.5 text-xs font-semibold text-brand-900 hover:bg-brand-100"
                    >
                      View evidence
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* DEDICATED TABS */}
      <nav
        role="tablist"
        aria-label="AI Visibility sections"
        className="flex flex-wrap gap-1.5 rounded-xl border border-line bg-surface-2 p-1.5"
      >
        {(
          [
            { id: "opportunities", label: `Opportunities (${opportunities.length})` },
            { id: "answers", label: `Saved answers (${evidence.length})` },
            { id: "coverage", label: `Coverage (${testedComboCount}/${coverage.productLocationMatrix.length})` },
            { id: "setup", label: "Scan setup" },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-950 ${
              activeTab === tab.id
                ? "bg-surface-1 text-brand-950 shadow-2xs border border-line"
                : "text-brand-600 hover:text-brand-950"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </nav>

      {/* TAB 1: OPPORTUNITIES + DEDUPLICATED ACTION QUEUE */}
      {activeTab === "opportunities" && (
        <div className="space-y-6">
          <div className="space-y-3">
            {opportunities.map((opp, idx) => {
              const badge = outcomeBadge(opp.observedOutcome);
              return (
                <div
                  key={opp.id}
                  className="flex flex-col justify-between gap-3 rounded-xl border border-line bg-surface-1 p-4 sm:flex-row sm:items-center"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-mono font-semibold text-brand-500">#{idx + 1}</span>
                      <span className="font-semibold text-brand-900">{opp.engine}</span>
                      <span className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${badge.cls}`}>
                        {badge.label}
                      </span>
                      {opp.productOrService && <span className="text-brand-600">{opp.productOrService}</span>}
                      {opp.location && <span className="text-brand-600">· {opp.location}</span>}
                    </div>
                    <div className="text-sm font-semibold text-brand-950">{opp.prompt}</div>
                    <p className="text-xs text-brand-600">{opp.recommendedAction.summary}</p>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    {opp.matchingActionPlanItem ? (
                      <Link
                        href={opp.matchingActionPlanItem.deepLink}
                        className="inline-flex items-center gap-1 rounded-lg border border-accent-200 bg-accent-50 px-2.5 py-1.5 text-xs font-medium text-accent-800 hover:bg-accent-100"
                      >
                        Plan <ArrowUpRight className="h-3 w-3" />
                      </Link>
                    ) : (
                      <span className="text-[11px] text-brand-500">No matching plan yet</span>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedOppId(opp.id);
                        setEvidenceDrawerOpen(false);
                      }}
                      className="rounded-lg border border-line bg-surface-2 px-3 py-1.5 text-xs font-semibold text-brand-900 hover:bg-brand-100"
                    >
                      View evidence
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Short Prioritized Action Queue (deduplicated, own domain excluded) */}
          <div className="rounded-xl border border-line bg-surface-1 p-4 space-y-3">
            <div>
              <h3 className="text-sm font-semibold text-brand-950">
                Prioritized Action Queue ({gapTasks.length})
              </h3>
              <p className="text-xs text-brand-500">
                Deduplicated by product, location, and source type; {workspace.domain} is excluded.
              </p>
            </div>
            {gapTasks.length === 0 ? (
              <p className="text-xs text-brand-600">No deduplicated source tasks queued.</p>
            ) : (
              <div className="space-y-2">
                {gapTasks.map((task) => (
                  <div key={task.id} className="rounded-lg border border-line bg-surface-2/60 p-3 text-xs space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="font-semibold text-brand-950">
                        {task.competitorName}{" "}
                        <span className="ml-1 rounded border border-line bg-surface-1 px-1.5 py-0.5 text-[10px] text-brand-600">
                          {sourceTypeLabel(task.sourceType)}
                        </span>
                        {task.productOrService && <span className="ml-2 text-brand-600">· {task.productOrService}</span>}
                        {task.location && <span className="ml-1 text-brand-600">({task.location})</span>}
                      </div>
                      <span className="text-brand-500">Seen {task.appearanceCount}×</span>
                    </div>
                    <p className="text-brand-700">{task.recommendedTask}</p>
                    <p className="text-[11px] text-brand-500">Recheck: {task.recheckPrompt}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: SAVED ANSWERS */}
      {activeTab === "answers" && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2 rounded-xl border border-line bg-surface-1 p-3 sm:grid-cols-3 lg:grid-cols-6">
            <div className="flex items-center gap-1.5 col-span-2 sm:col-span-1">
              <Filter className="h-3.5 w-3.5 text-brand-400" aria-hidden="true" />
              <input
                type="text"
                value={ansSearch}
                onChange={(e) => setAnsSearch(e.target.value)}
                placeholder="Search prompt..."
                aria-label="Search saved prompts"
                className="w-full rounded border border-line bg-surface-1 px-2 py-1.5 text-xs"
              />
            </div>
            <select value={ansProduct} onChange={(e) => setAnsProduct(e.target.value)} aria-label="Filter product" className="rounded border border-line bg-surface-1 px-2 py-1 text-xs">
              <option value="ALL">All products</option>
              {filterOptions.products.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
            <select value={ansLocation} onChange={(e) => setAnsLocation(e.target.value)} aria-label="Filter location" className="rounded border border-line bg-surface-1 px-2 py-1 text-xs">
              <option value="ALL">All locations</option>
              {filterOptions.locations.map((l) => <option key={l} value={l}>{l}</option>)}
            </select>
            <select value={ansEngine} onChange={(e) => setAnsEngine(e.target.value)} aria-label="Filter engine" className="rounded border border-line bg-surface-1 px-2 py-1 text-xs">
              <option value="ALL">All engines</option>
              {filterOptions.engines.map((eng) => <option key={eng} value={eng}>{eng}</option>)}
            </select>
            <select value={ansCompetitor} onChange={(e) => setAnsCompetitor(e.target.value)} aria-label="Filter source" className="rounded border border-line bg-surface-1 px-2 py-1 text-xs">
              <option value="ALL">All sources</option>
              {filterOptions.competitors.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <select value={ansOutcome} onChange={(e) => setAnsOutcome(e.target.value)} aria-label="Filter outcome" className="rounded border border-line bg-surface-1 px-2 py-1 text-xs">
              <option value="ALL">All outcomes</option>
              <option value="RECOMMENDED">Recommended</option>
              <option value="CITED_AND_MENTIONED">Cited &amp; Mentioned</option>
              <option value="CITED_ONLY">Cited Only</option>
              <option value="MENTIONED_ONLY">Mentioned Only</option>
              <option value="NOT_CITED_OR_MENTIONED">Measured zero</option>
              <option value="FAILED">Failed</option>
            </select>
          </div>

          <div className="space-y-2">
            {filteredAnswers.map((ev) => {
              const isOpen = expandedAnswerId === ev.responseId;
              const badge = outcomeBadge(ev.observedOutcome);
              return (
                <div key={ev.responseId} className="rounded-xl border border-line bg-surface-1">
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setExpandedAnswerId(isOpen ? null : ev.responseId)}
                    className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left focus-visible:outline-2 focus-visible:outline-brand-950"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-semibold text-brand-950">{ev.engine}</span>
                        <span className="text-brand-500">{ev.surfaceLabel}</span>
                        <span className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${badge.cls}`}>
                          {badge.label}
                        </span>
                        {ev.scanDate && <span className="text-brand-400">{ev.scanDate}</span>}
                      </div>
                      <div className="truncate text-sm font-medium text-brand-950">{ev.prompt}</div>
                    </div>
                    {isOpen ? <ChevronUp className="h-4 w-4 text-brand-400" /> : <ChevronDown className="h-4 w-4 text-brand-400" />}
                  </button>

                  {isOpen && (
                    <div className="space-y-3 border-t border-line px-4 py-3 text-xs">
                      <div className="rounded-lg border border-line bg-surface-2 p-3">
                        <div className="font-semibold text-brand-950">Saved Answer</div>
                        <p className="mt-1 whitespace-pre-wrap text-brand-700 max-h-60 overflow-y-auto">
                          {ev.rawResponse || "No answer text recorded."}
                        </p>
                      </div>
                      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                        <div>
                          <div className="font-semibold text-brand-900">Your Cited URLs</div>
                          {ev.ownOutcome.ownCitedUrls.length === 0 ? (
                            <p className="mt-1 text-brand-500">None cited in this answer.</p>
                          ) : (
                            <ul className="mt-1 space-y-1">
                              {ev.ownOutcome.ownCitedUrls.map((u) => (
                                <li key={u} className="truncate">
                                  <a href={u} target="_blank" rel="noreferrer" className="text-accent-700 hover:underline">
                                    {u}
                                  </a>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                        <div>
                          <div className="font-semibold text-brand-900">External Sources (by type)</div>
                          {ev.competitors.length === 0 ? (
                            <p className="mt-1 text-brand-500">None named or cited.</p>
                          ) : (
                            <ul className="mt-1 space-y-1 text-brand-700">
                              {ev.competitors.map((c) => (
                                <li key={`${c.name}-${c.domain}`}>
                                  <strong>{c.name}</strong> ({sourceTypeLabel(c.sourceType)})
                                  {c.citedUrls[0] && (
                                    <>
                                      {" — "}
                                      <a href={c.citedUrls[0]} target="_blank" rel="noreferrer" className="text-accent-700 hover:underline">
                                        {c.citedUrls[0]}
                                      </a>
                                    </>
                                  )}
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 3: COVERAGE */}
      {activeTab === "coverage" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface-1 p-4">
            <div>
              <h3 className="text-sm font-semibold text-brand-950">
                {testedComboCount} of {coverage.productLocationMatrix.length} product/location combinations tested
              </h3>
              <p className="text-xs text-brand-500">
                Click a measured cell to inspect its saved answers, or click an unmeasured cell to draft a prompt for the next scan.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowAllMatrix((v) => !v)}
              className="rounded-lg border border-line bg-surface-2 px-3 py-1.5 text-xs font-semibold text-brand-900 hover:bg-brand-100"
            >
              {showAllMatrix ? "Show priority view" : `View all combinations (${coverage.productLocationMatrix.length})`}
            </button>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 rounded-xl border border-line bg-surface-1 p-3">
            <select value={covProduct} onChange={(e) => setCovProduct(e.target.value)} aria-label="Filter coverage product" className="rounded border border-line bg-surface-1 px-2 py-1.5 text-xs">
              <option value="ALL">All products ({scanSetup.offerings.length})</option>
              {scanSetup.offerings.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
            <select value={covLocation} onChange={(e) => setCovLocation(e.target.value)} aria-label="Filter coverage location" className="rounded border border-line bg-surface-1 px-2 py-1.5 text-xs">
              <option value="ALL">All service areas ({scanSetup.serviceAreas.length})</option>
              {scanSetup.serviceAreas.map((l) => <option key={l} value={l}>{l}</option>)}
            </select>
            <select value={covState} onChange={(e) => setCovState(e.target.value as "ALL" | "MEASURED" | "NOT_MEASURED")} aria-label="Filter coverage status" className="rounded border border-line bg-surface-1 px-2 py-1.5 text-xs">
              <option value="ALL">All states</option>
              <option value="MEASURED">Measured only</option>
              <option value="NOT_MEASURED">Not measured only</option>
            </select>
          </div>

          {draftedPromptNotice && (
            <div className="flex items-center justify-between rounded-xl border border-accent-200 bg-accent-50 px-4 py-3 text-xs text-accent-900">
              <span>
                Suggested prompt for next scan: <strong>&ldquo;{draftedPromptNotice}&rdquo;</strong> — add it in Scan setup.
              </span>
              <button
                type="button"
                onClick={() => setActiveTab("setup")}
                className="rounded bg-brand-950 px-2.5 py-1 font-semibold text-white"
              >
                Open Scan setup
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {visibleMatrixCells.map((cell) => (
              <button
                key={`${cell.product}-${cell.location}`}
                type="button"
                onClick={() => {
                  if (cell.state === "MEASURED") {
                    setAnsProduct(cell.product);
                    setAnsLocation(cell.location);
                    setActiveTab("answers");
                  } else {
                    setDraftedPromptNotice(`Is ${cell.product} available for daily morning delivery in ${cell.location}?`);
                  }
                }}
                className="flex flex-col justify-between rounded-xl border border-line bg-surface-1 p-4 text-left hover:border-brand-400 transition"
              >
                <div className="space-y-1">
                  <div className="text-xs font-semibold text-brand-950">{cell.product}</div>
                  <div className="text-xs text-brand-600">{cell.location}</div>
                </div>
                <div className="mt-3 flex items-center justify-between text-xs">
                  {cell.state === "MEASURED" ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-success-200 bg-success-50 px-2 py-0.5 text-[11px] font-medium text-success-800">
                      <CheckCircle2 className="h-3 w-3" /> {cell.measuredAnswers} answers · {cell.recommendedCount} rec
                    </span>
                  ) : (
                    <span className="rounded-full border border-line bg-surface-2 px-2 py-0.5 text-[11px] font-medium text-brand-700">
                      Not measured
                    </span>
                  )}
                  <span className="text-[11px] font-medium text-accent-700">
                    {cell.state === "MEASURED" ? "Open answers →" : "Draft prompt →"}
                  </span>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* TAB 4: SCAN SETUP */}
      {activeTab === "setup" && (
        <div className="space-y-5">
          <div className="rounded-xl border border-line bg-surface-1 p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
              <div>
                <h3 className="text-sm font-semibold text-brand-950">Scan Configuration &amp; Surface Truth</h3>
                <p className="text-xs text-brand-500">
                  Shows what applied to the last scan ({results.scanDate || "none"}) vs. settings queued for the next scan.
                </p>
              </div>
              <Link
                href={scanSetup.editRoute}
                className="inline-flex items-center gap-1 rounded-lg bg-brand-950 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-800"
              >
                Workspace settings <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            <div className="grid grid-cols-1 gap-4 text-xs sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <div className="text-brand-500">Measured in last scan ({results.scanDate || "—"})</div>
                <div className="mt-0.5 font-semibold text-brand-950">
                  {results.measuredEngines.length > 0 ? results.measuredEngines.join(", ") : "None"}
                </div>
              </div>
              <div>
                <div className="text-brand-500">Configured for next scan</div>
                <div className="mt-0.5 font-semibold text-brand-950">{scanSetup.enabledModels.join(", ")}</div>
              </div>
              <div>
                <div className="text-brand-500">City targeting (next scan)</div>
                <div className="mt-0.5 font-semibold text-brand-950">
                  {scanSetup.cityTargetingMissing ? (
                    <span className="inline-flex items-center gap-1 text-warning-800">
                      <AlertTriangle className="h-3.5 w-3.5" /> Blank (country-level: {scanSetup.targetCountry})
                    </span>
                  ) : (
                    `${scanSetup.targetCity} (${scanSetup.targetCountry})`
                  )}
                </div>
              </div>
              <div>
                <div className="text-brand-500">Offerings ({scanSetup.offerings.length})</div>
                <div className="mt-0.5 text-brand-900">{scanSetup.offerings.join(", ") || "None"}</div>
              </div>
              <div>
                <div className="text-brand-500">Service areas ({scanSetup.serviceAreas.length})</div>
                <div className="mt-0.5 text-brand-900">{scanSetup.serviceAreas.join(", ") || "None"}</div>
              </div>
              <div>
                <div className="text-brand-500">Credits &amp; Monthly Cycles</div>
                <div className="mt-0.5 text-brand-900">
                  Cycles: {aiCyclesUsed ?? 0} / {aiCyclesLimit ?? 1}
                  {creditsRemaining !== null && creditsRemaining !== undefined
                    ? ` · Credits: ${creditsRemaining}${creditsLimit ? ` / ${creditsLimit}` : ""}`
                    : ""}
                </div>
              </div>
            </div>
          </div>

          {setupContent}
        </div>
      )}

      {/* OPPORTUNITY DETAIL PANEL (Desktop side drawer / Mobile full-screen sheet) */}
      {selectedOpp && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/40"
          role="dialog"
          aria-modal="true"
          aria-labelledby="opp-detail-title"
        >
          <div className="flex h-full w-full max-w-xl flex-col bg-surface-1 shadow-xl">
            <div className="flex items-start justify-between gap-3 border-b border-line p-4">
              <div>
                <div className="text-xs font-medium text-brand-500">
                  {selectedOpp.engine} · {selectedOpp.productOrService || "General"}
                  {selectedOpp.location ? ` · ${selectedOpp.location}` : ""}
                </div>
                <h2 id="opp-detail-title" className="mt-0.5 text-base font-bold text-brand-950">
                  {selectedOpp.prompt}
                </h2>
              </div>
              <button
                ref={closeDrawerBtnRef}
                type="button"
                onClick={() => {
                  setSelectedOppId(null);
                  setEvidenceDrawerOpen(false);
                }}
                aria-label="Close opportunity detail"
                className="rounded-lg border border-line p-2 text-brand-600 hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-brand-950"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
              <div>
                <div className="font-semibold uppercase tracking-wider text-[11px] text-brand-500">1 · Status</div>
                <p className="mt-1 text-sm text-brand-950">
                  {outcomeBadge(selectedOpp.observedOutcome).label} in {selectedOpp.engine} ({selectedOpp.scanDate || "latest scan"}).
                </p>
              </div>

              <div>
                <div className="font-semibold uppercase tracking-wider text-[11px] text-brand-500">2 · Why (Observed Facts)</div>
                <ul className="mt-1 list-disc pl-4 space-y-1 text-brand-800">
                  <li>
                    {selectedOpp.relevantOwnPage?.citedUrl
                      ? `Your URL ${selectedOpp.relevantOwnPage.citedUrl} was cited (${selectedOpp.relevantOwnPage.crawlStatus === "CRAWLED" ? `crawled ${selectedOpp.relevantOwnPage.crawlDate || "recently"}` : "not yet crawled"}).`
                      : selectedOpp.relevantOwnPage
                        ? `Relevant page ${selectedOpp.relevantOwnPage.url} (${selectedOpp.relevantOwnPage.crawlStatus === "CRAWLED" ? `crawled ${selectedOpp.relevantOwnPage.crawlDate || "recently"}` : "not crawled"}).`
                        : "No own URL was cited or matched in crawl."}
                  </li>
                  <li>
                    {selectedOpp.relevantCompetitorPage
                      ? `Competitor ${selectedOpp.relevantCompetitorPage.competitorDomain}: ${selectedOpp.relevantCompetitorPage.url} (${selectedOpp.relevantCompetitorPage.coverageState === "CITED_NOT_CRAWLED" ? "Cited in answer, not crawled" : `crawled ${selectedOpp.relevantCompetitorPage.crawlDate || "recently"}`}).`
                      : selectedOpp.namedCompetitors.length > 0
                        ? `Competitors named in answer: ${selectedOpp.namedCompetitors.join(", ")}.`
                        : "No competitor page comparison available."}
                  </li>
                </ul>
              </div>

              <div className="rounded-xl border border-line bg-surface-2 p-3.5 space-y-2">
                <div className="font-semibold uppercase tracking-wider text-[11px] text-brand-500">3 · Next Action</div>
                <p className="text-brand-900 font-medium">{selectedOpp.recommendedAction.summary}</p>
                {selectedOpp.matchingActionPlanItem ? (
                  <Link
                    href={selectedOpp.matchingActionPlanItem.deepLink}
                    className="inline-flex items-center gap-1 rounded-md border border-accent-200 bg-surface-1 px-2.5 py-1 font-semibold text-accent-800 hover:bg-accent-50"
                  >
                    Action Plan: {selectedOpp.matchingActionPlanItem.title} <ArrowUpRight className="h-3 w-3" />
                  </Link>
                ) : (
                  <span className="inline-block text-brand-500">No matching plan yet</span>
                )}
              </div>

              <div>
                <div className="font-semibold uppercase tracking-wider text-[11px] text-brand-500">4 · Measure on Next Scan</div>
                <p className="mt-1 text-brand-800">
                  Recheck prompt: <strong>&ldquo;{selectedOpp.recommendedAction.recheckPrompt}&rdquo;</strong> — {selectedOpp.recommendedAction.metricToCheck}.
                </p>
              </div>

              {/* 5. EVIDENCE DRAWER */}
              <div className="border-t border-line pt-3">
                <button
                  type="button"
                  aria-expanded={evidenceDrawerOpen}
                  onClick={() => setEvidenceDrawerOpen((v) => !v)}
                  className="flex w-full items-center justify-between text-left font-semibold text-brand-950 focus-visible:outline-2 focus-visible:outline-brand-950"
                >
                  <span>5 · Evidence &amp; Saved Answer Records</span>
                  {evidenceDrawerOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                </button>

                {evidenceDrawerOpen && selectedOppEvidence && (
                  <div className="mt-3 space-y-3">
                    <div className="rounded-lg border border-warning-200 bg-warning-50/50 p-3">
                      <div className="font-semibold text-warning-900">Hypothesis (Not a proven cause)</div>
                      <p className="mt-1 text-warning-900">{selectedOppEvidence.possibleExplanation}</p>
                    </div>
                    {selectedOppEvidence.rawResponse && (
                      <div className="rounded-lg border border-line bg-surface-2 p-3">
                        <div className="font-semibold text-brand-900">Saved {selectedOppEvidence.engine} Answer ({selectedOppEvidence.scanDate})</div>
                        <p className="mt-1 whitespace-pre-wrap text-brand-700 max-h-48 overflow-y-auto">
                          {selectedOppEvidence.rawResponse}
                        </p>
                      </div>
                    )}
                    {selectedOppEvidence.matchedGscQueries.length > 0 && (
                      <div>
                        <div className="font-semibold text-brand-900">Related GSC Queries</div>
                        <ul className="mt-1 space-y-0.5 text-brand-700">
                          {selectedOppEvidence.matchedGscQueries.map((g) => (
                            <li key={g.query}>
                              &ldquo;{g.query}&rdquo; — {g.clicks} clicks / {g.impressions} impressions ({g.dateRange})
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {selectedOppEvidence.matchedGa4Pages.length > 0 && (
                      <div>
                        <div className="font-semibold text-brand-900">Related GA4 Landing Pages</div>
                        <ul className="mt-1 space-y-0.5 text-brand-700">
                          {selectedOppEvidence.matchedGa4Pages.map((lp) => (
                            <li key={lp.pagePath}>
                              {lp.pagePath} — {lp.sessions} sessions ({lp.keyEvents ?? 0} key events, {lp.dateRange})
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {selectedOpp.relevantOwnPage?.citedUrl && (
                      <a
                        href={selectedOpp.relevantOwnPage.citedUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-accent-700 hover:underline"
                      >
                        Open cited page <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
