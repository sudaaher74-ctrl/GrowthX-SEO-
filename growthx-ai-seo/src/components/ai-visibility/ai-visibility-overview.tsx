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
  Search,
  X,
} from "lucide-react";
import type { AiVisibilityWorkspaceResponse } from "@/lib/api-client";
import { FormattedAnswer } from "./formatted-answer";

type WorkspaceTab = "preview" | "fixes" | "answers" | "coverage" | "setup";

interface AiVisibilityOverviewProps {
  workspace: AiVisibilityWorkspaceResponse;
  creditsRemaining?: number | null;
  creditsLimit?: number | null;
  aiCyclesUsed?: number;
  aiCyclesLimit?: number;
  scanBusy?: boolean;
  canRunScan?: boolean;
  onRunScan?: () => void;
  previewContent?: ReactNode;
  setupContent?: ReactNode;
}

function plainOutcome(outcome: string) {
  switch (outcome) {
    case "RECOMMENDED":
      return {
        label: "AI recommended you",
        cls: "bg-success-50 text-success-800 border-success-200",
      };
    case "CITED_AND_MENTIONED":
      return {
        label: "Named you, didn't recommend you",
        cls: "bg-warning-50 text-warning-800 border-warning-200",
      };
    case "CITED_ONLY":
      return {
        label: "Linked your site, didn't name you",
        cls: "bg-accent-50 text-accent-800 border-accent-200",
      };
    case "MENTIONED_ONLY":
      return {
        label: "Named you, didn't link your site",
        cls: "bg-accent-50 text-accent-800 border-accent-200",
      };
    case "FAILED":
      return {
        label: "Check didn't finish",
        cls: "bg-error-50 text-error-800 border-error-200",
      };
    case "NOT_MEASURED":
      return {
        label: "Not checked yet",
        cls: "bg-surface-2 text-brand-700 border-line",
      };
    default:
      return {
        label: "You weren't shown",
        cls: "bg-surface-2 text-brand-700 border-line",
      };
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
      return "Article / News";
    default:
      return "Other site";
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
  previewContent,
  setupContent,
}: AiVisibilityOverviewProps) {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>(previewContent ? "preview" : "fixes");
  const [selectedOppId, setSelectedOppId] = useState<string | null>(null);
  const [showProofDetails, setShowProofDetails] = useState(false);

  // Coverage filters
  const [covProduct, setCovProduct] = useState("ALL");
  const [covLocation, setCovLocation] = useState("ALL");
  const [showAllMatrix, setShowAllMatrix] = useState(false);
  const [draftedPromptNotice, setDraftedPromptNotice] = useState<string | null>(null);

  // Saved answers filters
  const [ansSearch, setAnsSearch] = useState("");
  const [ansProduct, setAnsProduct] = useState("ALL");
  const [ansLocation, setAnsLocation] = useState("ALL");
  const [ansEngine, setAnsEngine] = useState("ALL");
  const [expandedAnswerId, setExpandedAnswerId] = useState<string | null>(null);
  const closeDrawerBtnRef = useRef<HTMLButtonElement | null>(null);

  const { results, scanSetup, coverage, opportunities, evidence, gapTasks } = workspace;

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
        setShowProofDetails(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedOppId]);

  const filterOptions = useMemo(() => {
    const products = new Set<string>();
    const locations = new Set<string>();
    const engines = new Set<string>();
    for (const ev of evidence) {
      if (ev.productOrService) products.add(ev.productOrService);
      if (ev.location) locations.add(ev.location);
      if (ev.engine) engines.add(ev.engine);
    }
    return {
      products: [...products],
      locations: [...locations],
      engines: [...engines],
    };
  }, [evidence]);

  const filteredAnswers = useMemo(() => {
    const q = ansSearch.trim().toLowerCase();
    return evidence.filter((ev) => {
      if (ansProduct !== "ALL" && ev.productOrService !== ansProduct) return false;
      if (ansLocation !== "ALL" && ev.location !== ansLocation) return false;
      if (ansEngine !== "ALL" && ev.engine !== ansEngine) return false;
      if (q && !ev.prompt.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [evidence, ansProduct, ansLocation, ansEngine, ansSearch]);

  const testedComboCount = useMemo(
    () => coverage.productLocationMatrix.filter((c) => c.state === "MEASURED").length,
    [coverage.productLocationMatrix],
  );

  const visibleMatrixCells = useMemo(() => {
    const base = coverage.productLocationMatrix.filter((c) => {
      if (covProduct !== "ALL" && c.product !== covProduct) return false;
      if (covLocation !== "ALL" && c.location !== covLocation) return false;
      return true;
    });
    if (showAllMatrix || covProduct !== "ALL" || covLocation !== "ALL") {
      return base;
    }
    const measured = base.filter((c) => c.state === "MEASURED");
    const untested = base.filter((c) => c.state === "NOT_MEASURED").slice(0, 6);
    return [...measured, ...untested];
  }, [coverage.productLocationMatrix, covProduct, covLocation, showAllMatrix]);

  const creditsExhausted = creditsRemaining !== null && creditsRemaining !== undefined && creditsRemaining <= 0;
  const isComplete = results.scanStatus === "COMPLETE" || results.scanStatus === "COMPLETED";

  const plainTakeaway = useMemo(() => {
    if (results.measuredAnswers === 0) {
      return "Run your first check to see how AI apps talk about your business.";
    }
    if (results.recommended.count === 0 && results.cited.count > 0) {
      return `AI apps linked your website ${results.cited.count} time${results.cited.count === 1 ? "" : "s"}, but haven't recommended you as a top choice yet.`;
    }
    if (results.recommended.count === 0) {
      return "AI apps are not recommending your business for these customer questions yet.";
    }
    return `AI apps recommended your business in ${results.recommended.count} of ${results.recommended.denominator} checked answers.`;
  }, [results]);

  return (
    <div className="space-y-8 pb-12">
      {/* CLEAN HEADER */}
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-brand-950">AI Visibility</h1>
          <p className="text-sm text-brand-600">
            How AI assistants answer customer questions about{" "}
            <strong className="text-brand-900">{workspace.businessName}</strong>
            {results.scanDate ? ` · Last checked ${results.scanDate}` : ""}
            {results.scanDate && (
              <span
                className={`ml-2 inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                  isComplete
                    ? "bg-success-50 text-success-800"
                    : "bg-warning-50 text-warning-800"
                }`}
              >
                {isComplete ? "Complete" : results.scanStatus === "PARTIAL" ? "Partial check" : "Not checked"}
              </span>
            )}
          </p>
          {results.scanStatusExplanation && !isComplete && (
            <p className="text-xs text-brand-500">{results.scanStatusExplanation}</p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab("setup")}
            className="rounded-lg border border-line bg-surface-1 px-3.5 py-2 text-xs font-semibold text-brand-800 hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-brand-950"
          >
            Prompts &amp; settings
          </button>
          {onRunScan && (
            <button
              type="button"
              disabled={scanBusy || !canRunScan || creditsExhausted}
              onClick={onRunScan}
              className="rounded-lg bg-brand-950 px-4 py-2 text-xs font-semibold text-white hover:bg-brand-800 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-brand-950"
            >
              {scanBusy ? "Checking AI…" : "Run new check"}
            </button>
          )}
        </div>
      </header>

      {/* SIMPLE AT-A-GLANCE SUMMARY */}
      <section aria-labelledby="summary-heading" className="rounded-2xl border border-line bg-surface-1 p-5 space-y-4">
        <div className="space-y-1">
          <h2 id="summary-heading" className="text-base font-semibold text-brand-950">
            {plainTakeaway}
          </h2>
          {results.measuredEngines.length > 0 && (
            <p className="text-xs text-brand-500">
              Checked on {results.measuredEngines.join(", ")}
            </p>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-line bg-surface-2/50 p-4">
            <div className="text-xs font-medium text-brand-600">Recommended by AI</div>
            <div className="mt-1 text-2xl font-bold text-brand-950">
              {results.recommended.count}{" "}
              <span className="text-sm font-normal text-brand-500">of {results.recommended.denominator} answers</span>
            </div>
          </div>

          <div className="rounded-xl border border-line bg-surface-2/50 p-4">
            <div className="text-xs font-medium text-brand-600">Business name shown</div>
            <div className="mt-1 text-2xl font-bold text-brand-950">
              {results.mentioned.count}{" "}
              <span className="text-sm font-normal text-brand-500">of {results.mentioned.denominator} answers</span>
            </div>
          </div>

          <div className="rounded-xl border border-line bg-surface-2/50 p-4">
            <div className="text-xs font-medium text-brand-600">Website linked as source</div>
            <div className="mt-1 text-2xl font-bold text-brand-950">
              {results.cited.count}{" "}
              <span className="text-sm font-normal text-brand-500">of {results.cited.denominator} answers</span>
            </div>
          </div>

          <div className="rounded-xl border border-accent-200 bg-accent-50/40 p-4">
            <div className="text-xs font-medium text-accent-900">Visitors from AI apps (28d)</div>
            <div className="mt-1 text-2xl font-bold text-brand-950">
              {results.ga4AiReferrals.state === "DISCONNECTED"
                ? "Not connected"
                : results.ga4AiReferrals.state === "DATA_UNAVAILABLE"
                  ? "Unavailable"
                  : `${results.ga4AiReferrals.sessions} visits`}
            </div>
            <div className="text-[11px] text-brand-600">
              {results.ga4AiReferrals.byEngine.length > 0
                ? results.ga4AiReferrals.byEngine.map((e) => `${e.sessions} from ${e.engine}`).join(", ")
                : "From Google Analytics"}
            </div>
          </div>
        </div>
      </section>

      {/* TOP 3 THINGS TO FIX FIRST */}
      <section aria-labelledby="top-fixes-heading" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 id="top-fixes-heading" className="text-base font-semibold text-brand-950">
              3 Things to Fix First
            </h2>
            <p className="text-xs text-brand-500">
              Your biggest chances to turn AI mentions and links into recommendations.
            </p>
          </div>
          {opportunities.length > 3 && (
            <button
              type="button"
              onClick={() => setActiveTab("fixes")}
              className="text-xs font-semibold text-accent-700 hover:underline"
            >
              See all ({opportunities.length})
            </button>
          )}
        </div>

        {topThreeOpps.length === 0 ? (
          <div className="rounded-xl border border-line bg-surface-1 p-5 text-sm text-brand-600">
            No gaps found in your latest check.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            {topThreeOpps.map((opp) => {
              const badge = plainOutcome(opp.observedOutcome);
              const topic = [opp.productOrService, opp.location].filter(Boolean).join(" in ");
              return (
                <article
                  key={opp.id}
                  className="flex flex-col justify-between rounded-2xl border border-line bg-surface-1 p-5 space-y-4"
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-brand-700">
                        {topic || "General question"}
                      </span>
                      <span className="rounded-md bg-brand-950 px-2 py-0.5 text-[11px] font-semibold text-white">
                        {opp.engine}
                      </span>
                    </div>

                    <h3 className="text-sm font-semibold leading-snug text-brand-950">
                      &ldquo;{opp.prompt}&rdquo;
                    </h3>

                    <div>
                      <span className={`inline-block rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${badge.cls}`}>
                        {badge.label}
                      </span>
                    </div>

                    <p className="text-xs leading-relaxed text-brand-700">
                      {opp.recommendedAction.summary}
                    </p>
                  </div>

                  <div className="flex items-center justify-between border-t border-line pt-3">
                    <span className="text-[11px] text-brand-500">
                      {opp.namedCompetitors[0] ? `Rival shown: ${opp.namedCompetitors[0]}` : "No rival named"}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedOppId(opp.id);
                        setShowProofDetails(false);
                      }}
                      className="rounded-lg border border-line bg-surface-2 px-3 py-1.5 text-xs font-semibold text-brand-950 hover:bg-brand-100 focus-visible:outline-2 focus-visible:outline-brand-950"
                    >
                      See details
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* SIMPLE TABS */}
      <nav
        role="tablist"
        aria-label="AI Visibility sections"
        className="flex flex-wrap gap-1.5 rounded-xl border border-line bg-surface-2 p-1.5"
      >
        {(
          [
            ...(previewContent ? [{ id: "preview", label: "Answer Preview" }] as const : []),
            { id: "fixes", label: `What to fix (${opportunities.length})` },
            { id: "answers", label: `AI answers (${evidence.length})` },
            { id: "coverage", label: `Products & areas (${testedComboCount}/${coverage.productLocationMatrix.length})` },
            { id: "setup", label: "Prompts & settings" },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`rounded-lg px-4 py-2 text-xs font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-950 ${
              activeTab === tab.id
                ? "bg-surface-1 text-brand-950 shadow-2xs border border-line"
                : "text-brand-600 hover:text-brand-950"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </nav>

      {/* TAB 0: ANSWER PREVIEW (SERP VISUALIZER) */}
      {activeTab === "preview" && previewContent && (
        <div>{previewContent}</div>
      )}

      {/* TAB 1: WHAT TO FIX */}
      {activeTab === "fixes" && (
        <div className="space-y-6">
          <div className="space-y-3">
            {opportunities.map((opp, idx) => {
              const badge = plainOutcome(opp.observedOutcome);
              return (
                <div
                  key={opp.id}
                  className="flex flex-col justify-between gap-3 rounded-xl border border-line bg-surface-1 p-4 sm:flex-row sm:items-center"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-semibold text-brand-500">#{idx + 1}</span>
                      <span className="rounded bg-brand-950 px-2 py-0.5 text-[11px] font-semibold text-white">
                        {opp.engine}
                      </span>
                      <span className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${badge.cls}`}>
                        {badge.label}
                      </span>
                      {(opp.productOrService || opp.location) && (
                        <span className="text-brand-600">
                          {[opp.productOrService, opp.location].filter(Boolean).join(" · ")}
                        </span>
                      )}
                    </div>
                    <div className="text-sm font-semibold text-brand-950">{opp.prompt}</div>
                    <p className="text-xs text-brand-700">{opp.recommendedAction.summary}</p>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    {opp.matchingActionPlanItem && (
                      <Link
                        href={opp.matchingActionPlanItem.deepLink}
                        className="inline-flex items-center gap-1 rounded-lg border border-accent-200 bg-accent-50 px-2.5 py-1.5 text-xs font-medium text-accent-800 hover:bg-accent-100"
                      >
                        Open task <ArrowUpRight className="h-3 w-3" />
                      </Link>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedOppId(opp.id);
                        setShowProofDetails(false);
                      }}
                      className="rounded-lg border border-line bg-surface-2 px-3 py-1.5 text-xs font-semibold text-brand-950 hover:bg-brand-100"
                    >
                      See details
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {gapTasks.length > 0 && (
            <details className="rounded-xl border border-line bg-surface-1 p-4">
              <summary className="cursor-pointer text-sm font-semibold text-brand-950">
                Other websites &amp; directories AI used ({gapTasks.length})
              </summary>
              <p className="mt-1 text-xs text-brand-500">
                Directories, marketplaces, and rivals mentioned by AI instead of recommending you.
              </p>
              <div className="mt-3 space-y-2">
                {gapTasks.map((task) => (
                  <div key={task.id} className="rounded-lg border border-line bg-surface-2/60 p-3 text-xs space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-brand-950">
                        {task.competitorName} ({sourceTypeLabel(task.sourceType)})
                      </span>
                      <span className="text-brand-500">Seen {task.appearanceCount}×</span>
                    </div>
                    <p className="text-brand-700">{task.recommendedTask}</p>
                  </div>
                ))}
              </div>
            </details>
          )}
        </div>
      )}

      {/* TAB 2: AI ANSWERS */}
      {activeTab === "answers" && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-2 rounded-xl border border-line bg-surface-1 p-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="flex items-center gap-2 rounded border border-line bg-surface-1 px-2.5 py-1.5">
              <Search className="h-3.5 w-3.5 text-brand-400" aria-hidden="true" />
              <input
                type="text"
                value={ansSearch}
                onChange={(e) => setAnsSearch(e.target.value)}
                placeholder="Search questions..."
                aria-label="Search saved prompts"
                className="w-full bg-transparent text-xs outline-none"
              />
            </div>
            <select value={ansProduct} onChange={(e) => setAnsProduct(e.target.value)} aria-label="Filter product" className="rounded border border-line bg-surface-1 px-2.5 py-1.5 text-xs">
              <option value="ALL">All products</option>
              {filterOptions.products.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
            <select value={ansLocation} onChange={(e) => setAnsLocation(e.target.value)} aria-label="Filter location" className="rounded border border-line bg-surface-1 px-2.5 py-1.5 text-xs">
              <option value="ALL">All areas</option>
              {filterOptions.locations.map((l) => <option key={l} value={l}>{l}</option>)}
            </select>
            <select value={ansEngine} onChange={(e) => setAnsEngine(e.target.value)} aria-label="Filter engine" className="rounded border border-line bg-surface-1 px-2.5 py-1.5 text-xs">
              <option value="ALL">All AI apps</option>
              {filterOptions.engines.map((eng) => <option key={eng} value={eng}>{eng}</option>)}
            </select>
          </div>

          <div className="space-y-2">
            {filteredAnswers.map((ev) => {
              const isOpen = expandedAnswerId === ev.responseId;
              const badge = plainOutcome(ev.observedOutcome);
              return (
                <div key={ev.responseId} className="rounded-xl border border-line bg-surface-1">
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setExpandedAnswerId(isOpen ? null : ev.responseId)}
                    className="flex w-full items-center justify-between gap-3 rounded-xl px-4 py-3.5 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-950/25 focus-visible:ring-inset"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="rounded bg-brand-950 px-2 py-0.5 text-[11px] font-semibold text-white">
                          {ev.engine}
                        </span>
                        <span className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${badge.cls}`}>
                          {badge.label}
                        </span>
                        {ev.scanDate && <span className="text-brand-400">{ev.scanDate}</span>}
                      </div>
                      <div className="truncate text-sm font-medium text-brand-950">{ev.prompt}</div>
                    </div>
                    {isOpen ? (
                      <ChevronUp className="h-4 w-4 shrink-0 text-brand-400" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="h-4 w-4 shrink-0 text-brand-400" aria-hidden="true" />
                    )}
                  </button>

                  {isOpen && (
                    <div className="space-y-4 border-t border-line px-5 py-4 text-xs">
                      {ev.engine === "Gemini" && (
                        <p className="text-[11px] text-brand-500">
                          Saved Gemini API response (not a live Google Search AI Overview).
                        </p>
                      )}
                      <div className="rounded-xl border border-line bg-surface-2/60 p-4 space-y-2">
                        <div className="text-xs font-semibold text-brand-950">What {ev.engine} answered</div>
                        <div className="max-h-72 overflow-y-auto pr-1">
                          {ev.rawResponse ? (
                            <FormattedAnswer text={ev.rawResponse} />
                          ) : (
                            <p className="text-xs text-brand-500">No answer text saved.</p>
                          )}
                        </div>
                      </div>
                      {(ev.ownOutcome.ownCitedUrls.length > 0 || ev.competitors.length > 0) && (
                        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                          {ev.ownOutcome.ownCitedUrls.length > 0 && (
                            <div className="rounded-xl border border-line bg-surface-1 p-3.5">
                              <div className="font-semibold text-brand-900">Your links included by {ev.engine}</div>
                              <ul className="mt-2 space-y-1">
                                {ev.ownOutcome.ownCitedUrls.map((u) => (
                                  <li key={u} className="truncate">
                                    <a href={u} target="_blank" rel="noreferrer" className="text-accent-700 hover:underline">
                                      {u}
                                    </a>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}
                          {ev.competitors.length > 0 && (
                            <div className="rounded-xl border border-line bg-surface-1 p-3.5">
                              <div className="font-semibold text-brand-900">Other brands &amp; websites shown</div>
                              <ul className="mt-2 space-y-1 text-brand-700">
                                {ev.competitors.map((c) => (
                                  <li key={`${c.name}-${c.domain}`}>
                                    <strong className="text-brand-950">{c.name}</strong> ({sourceTypeLabel(c.sourceType)})
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 3: PRODUCTS & AREAS */}
      {activeTab === "coverage" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface-1 p-4">
            <div>
              <h3 className="text-sm font-semibold text-brand-950">
                {testedComboCount} of {coverage.productLocationMatrix.length} product &amp; area pairs checked
              </h3>
              <p className="text-xs text-brand-500">
                Click a checked pair to read its AI answers, or click an unchecked pair to prepare a question for next time.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowAllMatrix((v) => !v)}
              className="rounded-lg border border-line bg-surface-2 px-3 py-1.5 text-xs font-semibold text-brand-900 hover:bg-brand-100"
            >
              {showAllMatrix ? "Show fewer" : `Show all (${coverage.productLocationMatrix.length})`}
            </button>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 rounded-xl border border-line bg-surface-1 p-3">
            <select value={covProduct} onChange={(e) => setCovProduct(e.target.value)} aria-label="Filter product" className="rounded border border-line bg-surface-1 px-2.5 py-1.5 text-xs">
              <option value="ALL">All products ({scanSetup.offerings.length})</option>
              {scanSetup.offerings.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
            <select value={covLocation} onChange={(e) => setCovLocation(e.target.value)} aria-label="Filter area" className="rounded border border-line bg-surface-1 px-2.5 py-1.5 text-xs">
              <option value="ALL">All areas ({scanSetup.serviceAreas.length})</option>
              {scanSetup.serviceAreas.map((l) => <option key={l} value={l}>{l}</option>)}
            </select>
          </div>

          {draftedPromptNotice && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-accent-200 bg-accent-50 px-4 py-3 text-xs text-accent-900">
              <span>
                Idea for next check: <strong>&ldquo;{draftedPromptNotice}&rdquo;</strong>
              </span>
              <button
                type="button"
                onClick={() => setActiveTab("setup")}
                className="rounded bg-brand-950 px-3 py-1 font-semibold text-white"
              >
                Add in Prompts &amp; settings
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
                <div className="space-y-0.5">
                  <div className="text-sm font-semibold text-brand-950">{cell.product}</div>
                  <div className="text-xs text-brand-600">{cell.location}</div>
                </div>
                <div className="mt-3 flex items-center justify-between text-xs">
                  {cell.state === "MEASURED" ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-success-200 bg-success-50 px-2 py-0.5 text-[11px] font-medium text-success-800">
                      <CheckCircle2 className="h-3 w-3" aria-hidden="true" /> Checked ({cell.measuredAnswers} answers)
                    </span>
                  ) : (
                    <span className="rounded-full border border-line bg-surface-2 px-2 py-0.5 text-[11px] font-medium text-brand-700">
                      Not checked yet
                    </span>
                  )}
                  <span className="text-[11px] font-semibold text-accent-700">
                    {cell.state === "MEASURED" ? "Read answers →" : "Ask this →"}
                  </span>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* TAB 4: PROMPTS & SETTINGS */}
      {activeTab === "setup" && (
        <div className="space-y-5">
          <div className="rounded-xl border border-line bg-surface-1 p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
              <div>
                <h3 className="text-sm font-semibold text-brand-950">Check Settings</h3>
                <p className="text-xs text-brand-500">
                  Your products, areas, and AI apps used for checks.
                </p>
              </div>
              <Link
                href={scanSetup.editRoute}
                className="inline-flex items-center gap-1 rounded-lg bg-brand-950 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-800"
              >
                Workspace settings <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>

            <div className="grid grid-cols-1 gap-4 text-xs sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <div className="text-brand-500">AI apps in last check</div>
                <div className="mt-0.5 font-semibold text-brand-950">
                  {results.measuredEngines.length > 0 ? results.measuredEngines.join(", ") : "None yet"}
                </div>
              </div>
              <div>
                <div className="text-brand-500">City targeting</div>
                <div className="mt-0.5 font-semibold text-brand-950">
                  {scanSetup.cityTargetingMissing ? (
                    <span className="inline-flex items-center gap-1 text-warning-800">
                      <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" /> Not set (using {scanSetup.targetCountry})
                    </span>
                  ) : (
                    `${scanSetup.targetCity} (${scanSetup.targetCountry})`
                  )}
                </div>
              </div>
              <div>
                <div className="text-brand-500">Monthly checks &amp; credits</div>
                <div className="mt-0.5 text-brand-900">
                  Checks: {aiCyclesUsed ?? 0} / {aiCyclesLimit ?? 1}
                  {creditsRemaining !== null && creditsRemaining !== undefined
                    ? ` · Credits left: ${creditsRemaining}${creditsLimit ? ` / ${creditsLimit}` : ""}`
                    : ""}
                </div>
              </div>
            </div>
          </div>

          {setupContent}
        </div>
      )}

      {/* SIMPLE DETAIL DRAWER (SIDE PANEL ON DESKTOP / FULL-SCREEN ON MOBILE) */}
      {selectedOpp && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/40"
          role="dialog"
          aria-modal="true"
          aria-labelledby="opp-detail-title"
        >
          <div className="flex h-full w-full max-w-xl flex-col bg-surface-1 shadow-xl">
            <div className="flex items-start justify-between gap-3 border-b border-line p-5">
              <div>
                <div className="text-xs font-medium text-brand-500">
                  {selectedOpp.engine} · {[selectedOpp.productOrService, selectedOpp.location].filter(Boolean).join(" · ") || "General"}
                </div>
                <h2 id="opp-detail-title" className="mt-1 text-base font-bold text-brand-950">
                  &ldquo;{selectedOpp.prompt}&rdquo;
                </h2>
              </div>
              <button
                ref={closeDrawerBtnRef}
                type="button"
                onClick={() => {
                  setSelectedOppId(null);
                  setShowProofDetails(false);
                }}
                aria-label="Close details"
                className="rounded-lg border border-line p-2 text-brand-600 hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-brand-950"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5 text-sm">
              <div className="space-y-1">
                <div className="text-xs font-semibold uppercase tracking-wider text-brand-500">What happened</div>
                <p className="font-medium text-brand-950">
                  {plainOutcome(selectedOpp.observedOutcome).label} in {selectedOpp.engine} ({selectedOpp.scanDate || "latest check"}).
                </p>
                {selectedOpp.namedCompetitors.length > 0 && (
                  <p className="text-xs text-brand-600">
                    Competitors shown instead: {selectedOpp.namedCompetitors.join(", ")}.
                  </p>
                )}
              </div>

              <div className="rounded-xl border border-line bg-surface-2 p-4 space-y-2">
                <div className="text-xs font-semibold uppercase tracking-wider text-brand-500">What to do next</div>
                <p className="text-sm font-medium text-brand-950">{selectedOpp.recommendedAction.summary}</p>
                {selectedOpp.matchingActionPlanItem ? (
                  <Link
                    href={selectedOpp.matchingActionPlanItem.deepLink}
                    className="inline-flex items-center gap-1 rounded-md border border-accent-200 bg-surface-1 px-2.5 py-1 text-xs font-semibold text-accent-800 hover:bg-accent-50"
                  >
                    Open matching task: {selectedOpp.matchingActionPlanItem.title} <ArrowUpRight className="h-3 w-3" />
                  </Link>
                ) : (
                  <p className="text-xs text-brand-500">No matching Action Plan task yet.</p>
                )}
              </div>

              <div className="space-y-1">
                <div className="text-xs font-semibold uppercase tracking-wider text-brand-500">How to check if it worked</div>
                <p className="text-xs text-brand-700">
                  Re-run this exact question on the next check and look for {selectedOpp.engine} to move from{" "}
                  <strong>{plainOutcome(selectedOpp.observedOutcome).label}</strong> to{" "}
                  <strong>AI recommended you</strong>.
                </p>
              </div>

              <div className="border-t border-line pt-4">
                <button
                  type="button"
                  aria-expanded={showProofDetails}
                  onClick={() => setShowProofDetails((v) => !v)}
                  className="flex w-full items-center justify-between text-left text-xs font-semibold text-brand-950 focus-visible:outline-2 focus-visible:outline-brand-950"
                >
                  <span>Full AI answer &amp; website proof</span>
                  {showProofDetails ? <ChevronUp className="h-4 w-4" aria-hidden="true" /> : <ChevronDown className="h-4 w-4" aria-hidden="true" />}
                </button>

                {showProofDetails && selectedOppEvidence && (
                  <div className="mt-3 space-y-3 text-xs">
                    {selectedOppEvidence.rawResponse && (
                      <div className="rounded-xl border border-line bg-surface-2/60 p-4 space-y-2">
                        <div className="font-semibold text-brand-900">Saved {selectedOppEvidence.engine} answer ({selectedOppEvidence.scanDate})</div>
                        <div className="max-h-56 overflow-y-auto pr-1">
                          <FormattedAnswer text={selectedOppEvidence.rawResponse} />
                        </div>
                      </div>
                    )}
                    {selectedOpp.relevantOwnPage && (
                      <div className="text-brand-700">
                        <strong>Your page:</strong>{" "}
                        <a href={selectedOpp.relevantOwnPage.url} target="_blank" rel="noreferrer" className="text-accent-700 hover:underline inline-flex items-center gap-1">
                          {selectedOpp.relevantOwnPage.displayTitle} <ExternalLink className="h-3 w-3" aria-hidden="true" />
                        </a>{" "}
                        ({selectedOpp.relevantOwnPage.crawlStatus === "CRAWLED" ? `checked ${selectedOpp.relevantOwnPage.crawlDate}` : "not yet crawled"})
                      </div>
                    )}
                    {selectedOpp.relevantCompetitorPage && (
                      <div className="text-brand-700">
                        <strong>Competitor link:</strong>{" "}
                        <a href={selectedOpp.relevantCompetitorPage.url} target="_blank" rel="noreferrer" className="text-accent-700 hover:underline">
                          {selectedOpp.relevantCompetitorPage.url}
                        </a>{" "}
                        ({selectedOpp.relevantCompetitorPage.coverageState === "CITED_NOT_CRAWLED" ? "cited, not crawled" : `crawled ${selectedOpp.relevantCompetitorPage.crawlDate}`})
                      </div>
                    )}
                    {selectedOppEvidence.matchedGscQueries.length > 0 && (
                      <div>
                        <strong className="text-brand-900">Related Google searches:</strong>
                        <ul className="mt-1 space-y-0.5 text-brand-700">
                          {selectedOppEvidence.matchedGscQueries.map((g) => (
                            <li key={g.query}>&ldquo;{g.query}&rdquo; — {g.clicks} clicks / {g.impressions} views</li>
                          ))}
                        </ul>
                      </div>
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
