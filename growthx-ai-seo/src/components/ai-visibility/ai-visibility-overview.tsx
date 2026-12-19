"use client";

import { useMemo, useState } from "react";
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
} from "lucide-react";
import type { AiVisibilityWorkspaceResponse } from "@/lib/api-client";

interface AiVisibilityOverviewProps {
  workspace: AiVisibilityWorkspaceResponse;
  creditsRemaining?: number | null;
  creditsLimit?: number | null;
  aiCyclesUsed?: number;
  aiCyclesLimit?: number;
  onJumpToPrompts?: () => void;
}

function outcomeBadge(outcome: string) {
  switch (outcome) {
    case "RECOMMENDED":
      return { label: "Recommended", cls: "bg-success-50 text-success-800 border-success-200" };
    case "CITED_AND_MENTIONED":
      return { label: "Cited & Mentioned (Not Recommended)", cls: "bg-warning-50 text-warning-800 border-warning-200" };
    case "CITED_ONLY":
      return { label: "Cited Only (Not Recommended)", cls: "bg-accent-50 text-accent-800 border-accent-200" };
    case "MENTIONED_ONLY":
      return { label: "Mentioned Only (Not Cited)", cls: "bg-accent-50 text-accent-800 border-accent-200" };
    case "FAILED":
      return { label: "Check Failed", cls: "bg-error-50 text-error-800 border-error-200" };
    case "NOT_MEASURED":
      return { label: "Not measured", cls: "bg-surface-2 text-brand-700 border-line" };
    default:
      return { label: "Not Cited or Mentioned", cls: "bg-surface-2 text-brand-700 border-line" };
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
      return "Cited Source";
  }
}

export function AiVisibilityOverview({
  workspace,
  creditsRemaining,
  creditsLimit,
  aiCyclesUsed,
  aiCyclesLimit,
  onJumpToPrompts,
}: AiVisibilityOverviewProps) {
  const [productFilter, setProductFilter] = useState("ALL");
  const [locationFilter, setLocationFilter] = useState("ALL");
  const [engineFilter, setEngineFilter] = useState("ALL");
  const [competitorFilter, setCompetitorFilter] = useState("ALL");
  const [outcomeFilter, setOutcomeFilter] = useState("ALL");
  const [promptSearch, setPromptSearch] = useState("");
  const [expandedEvidenceId, setExpandedEvidenceId] = useState<string | null>(
    workspace.evidence[0]?.responseId ?? null,
  );

  const { results, scanSetup, coverage, opportunities, evidence, gapTasks } = workspace;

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

  const filteredEvidence = useMemo(() => {
    const q = promptSearch.trim().toLowerCase();
    return evidence.filter((ev) => {
      if (productFilter !== "ALL" && ev.productOrService !== productFilter) return false;
      if (locationFilter !== "ALL" && ev.location !== locationFilter) return false;
      if (engineFilter !== "ALL" && ev.engine !== engineFilter) return false;
      if (outcomeFilter !== "ALL" && ev.observedOutcome !== outcomeFilter) return false;
      if (
        competitorFilter !== "ALL" &&
        !ev.competitors.some((c) => c.name === competitorFilter)
      ) {
        return false;
      }
      if (q && !ev.prompt.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [evidence, productFilter, locationFilter, engineFilter, competitorFilter, outcomeFilter, promptSearch]);

  const creditsExhausted = creditsRemaining !== null && creditsRemaining !== undefined && creditsRemaining <= 0;

  return (
    <div className="space-y-8">
      {/* 1. RESULTS */}
      <section aria-labelledby="ai-vis-results-heading" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-brand-500">
              1 · Results
            </p>
            <h2 id="ai-vis-results-heading" className="text-lg font-semibold text-brand-900">
              Measured AI Visibility Outcomes
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-brand-600">
            <span className="rounded-full border border-line bg-surface-1 px-2.5 py-1">
              Scan date: <strong className="text-brand-900">{results.scanDate || "Not yet scanned"}</strong>
            </span>
            <span className="rounded-full border border-line bg-surface-1 px-2.5 py-1">
              Status: <strong className="text-brand-900">{results.scanStatus}</strong>
            </span>
            {results.failedAnswers > 0 && (
              <span className="rounded-full border border-error-200 bg-error-50 px-2.5 py-1 text-error-800">
                {results.failedAnswers} failed check{results.failedAnswers === 1 ? "" : "s"} excluded from denominator
              </span>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="rounded-xl border border-line bg-surface-1 p-4">
            <div className="text-xs font-medium text-brand-500">Recommended</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-2xl font-bold text-brand-900">
                {results.recommended.count} / {results.recommended.denominator}
              </span>
              <span className="text-xs text-brand-500">({results.recommended.ratePct}%)</span>
            </div>
            <p className="mt-1 text-[11px] text-brand-500">Explicitly recommended in saved answers</p>
          </div>

          <div className="rounded-xl border border-line bg-surface-1 p-4">
            <div className="text-xs font-medium text-brand-500">Mentioned</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-2xl font-bold text-brand-900">
                {results.mentioned.count} / {results.mentioned.denominator}
              </span>
              <span className="text-xs text-brand-500">({results.mentioned.ratePct}%)</span>
            </div>
            <p className="mt-1 text-[11px] text-brand-500">Brand named in answer narrative</p>
          </div>

          <div className="rounded-xl border border-line bg-surface-1 p-4">
            <div className="text-xs font-medium text-brand-500">Cited</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-2xl font-bold text-brand-900">
                {results.cited.count} / {results.cited.denominator}
              </span>
              <span className="text-xs text-brand-500">({results.cited.ratePct}%)</span>
            </div>
            <p className="mt-1 text-[11px] text-brand-500">{workspace.domain} URL cited as source</p>
          </div>

          <div className="rounded-xl border border-line bg-surface-1 p-4">
            <div className="text-xs font-medium text-brand-500">Competitors Recommended</div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="text-2xl font-bold text-brand-900">
                {results.competitorsRecommended.count} / {results.competitorsRecommended.denominator}
              </span>
              <span className="text-xs text-brand-500">({results.competitorsRecommended.ratePct}%)</span>
            </div>
            <p className="mt-1 text-[11px] text-brand-500">Observed in saved answers only (not crawls)</p>
          </div>

          <div className="rounded-xl border border-accent-200 bg-accent-50/40 p-4">
            <div className="flex items-center justify-between text-xs font-medium text-accent-900">
              <span>GA4 AI Referral Sessions</span>
              <span className="rounded bg-surface-1 px-1.5 py-0.5 text-[10px] font-semibold text-accent-700 border border-accent-200">
                Separate Metric
              </span>
            </div>
            <div className="mt-1 text-2xl font-bold text-brand-900">
              {results.ga4AiReferrals.state === "DISCONNECTED"
                ? "Disconnected"
                : results.ga4AiReferrals.state === "DATA_UNAVAILABLE"
                  ? "Unavailable"
                  : results.ga4AiReferrals.sessions}
            </div>
            <p className="mt-1 text-[11px] text-brand-600">
              {results.ga4AiReferrals.dateRange || "Last 28 days"} · Clicks from AI tools (not sales/leads)
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-line bg-surface-2 px-4 py-3 text-xs text-brand-700">
          <div className="flex items-start gap-2">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-brand-500" />
            <div>
              <span className="font-semibold text-brand-900">GA4 traffic vs. saved AI answers: </span>
              {results.ga4AiReferrals.note}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <span className="rounded border border-line bg-surface-1 px-2 py-0.5">
              Google AI Overviews: <strong>Not measured</strong>
            </span>
            <span className="rounded border border-line bg-surface-1 px-2 py-0.5">
              Gemini: <strong>{results.surfaces.gemini.state === "API_SYNTHESIS_ONLY" ? "API synthesis (not Google AIO)" : "Not measured"}</strong>
            </span>
          </div>
        </div>
      </section>

      {/* 2. COVERAGE & SCAN SETUP */}
      <section aria-labelledby="ai-vis-coverage-heading" className="space-y-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-brand-500">
            2 · Coverage &amp; Scan Setup
          </p>
          <h2 id="ai-vis-coverage-heading" className="text-lg font-semibold text-brand-900">
            What Was Tested vs. Not Measured
          </h2>
        </div>

        {/* Visible Scan Setup Summary */}
        <div className="rounded-xl border border-line bg-surface-1 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
            <div>
              <h3 className="text-sm font-semibold text-brand-900">Scan Setup Summary</h3>
              <p className="text-xs text-brand-500">
                Active targeting and engines used for AI Visibility checks.
              </p>
            </div>
            <div className="flex items-center gap-2">
              {onJumpToPrompts && (
                <button
                  type="button"
                  onClick={onJumpToPrompts}
                  className="rounded-lg border border-line bg-surface-1 px-3 py-1.5 text-xs font-medium text-brand-700 hover:bg-surface-2"
                >
                  Review Prompts
                </button>
              )}
              <Link
                href={scanSetup.editRoute}
                className="inline-flex items-center gap-1 rounded-lg border border-line bg-brand-950 px-3 py-1.5 text-xs font-medium text-white hover:bg-brand-800"
              >
                Manage Settings <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </div>

          <div className="mt-3 grid grid-cols-1 gap-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <div className="text-brand-500">Engine City Targeting</div>
              <div className="mt-0.5 font-medium text-brand-900">
                {scanSetup.cityTargetingMissing ? (
                  <span className="inline-flex items-center gap-1 text-warning-700">
                    <AlertTriangle className="h-3.5 w-3.5" /> Blank (uses country: {scanSetup.targetCountry})
                  </span>
                ) : (
                  `${scanSetup.targetCity} (${scanSetup.targetCountry})`
                )}
              </div>
            </div>
            <div>
              <div className="text-brand-500">Offerings ({scanSetup.offerings.length})</div>
              <div className="mt-0.5 font-medium text-brand-900">
                {scanSetup.offerings.length > 0 ? scanSetup.offerings.join(", ") : "None configured"}
              </div>
            </div>
            <div>
              <div className="text-brand-500">Service Areas ({scanSetup.serviceAreas.length})</div>
              <div className="mt-0.5 font-medium text-brand-900">
                {scanSetup.serviceAreas.length > 0 ? scanSetup.serviceAreas.join(", ") : "None configured"}
              </div>
            </div>
            <div>
              <div className="text-brand-500">Engines &amp; Languages</div>
              <div className="mt-0.5 font-medium text-brand-900">
                {scanSetup.enabledModels.join(", ")} · {scanSetup.targetLanguages.join(", ")}
              </div>
            </div>
          </div>
        </div>

        {/* Product x Location Matrix */}
        {coverage.productLocationMatrix.length > 0 && (
          <div className="rounded-xl border border-line bg-surface-1 p-4">
            <h3 className="text-sm font-semibold text-brand-900">Product × Service Area Coverage</h3>
            <p className="mb-3 text-xs text-brand-500">
              Untested combinations show <strong className="text-brand-700">Not measured</strong> — results from another city (e.g. CBD Belapur) are never transferred.
            </p>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[600px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-line text-brand-500">
                    <th className="py-2 pr-3 font-medium">Product / Service</th>
                    <th className="py-2 px-3 font-medium">Service Area</th>
                    <th className="py-2 px-3 font-medium">Status</th>
                    <th className="py-2 px-3 font-medium">Measured Answers</th>
                    <th className="py-2 px-3 font-medium">Rec / Ment / Cited</th>
                    <th className="py-2 pl-3 font-medium">Last Measured</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-brand-100">
                  {coverage.productLocationMatrix.map((cell) => (
                    <tr key={`${cell.product}-${cell.location}`}>
                      <td className="py-2.5 pr-3 font-medium text-brand-900">{cell.product}</td>
                      <td className="py-2.5 px-3 text-brand-700">{cell.location}</td>
                      <td className="py-2.5 px-3">
                        {cell.state === "MEASURED" ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-success-200 bg-success-50 px-2 py-0.5 text-[11px] font-medium text-success-800">
                            <CheckCircle2 className="h-3 w-3" /> Measured ({cell.testedPromptCount} prompt{cell.testedPromptCount === 1 ? "" : "s"})
                          </span>
                        ) : (
                          <span className="inline-flex rounded-full border border-line bg-surface-2 px-2 py-0.5 text-[11px] font-medium text-brand-700">
                            Not measured
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-brand-700">{cell.measuredAnswers}</td>
                      <td className="py-2.5 px-3 font-mono text-[11px] text-brand-700">
                        {cell.state === "MEASURED"
                          ? `${cell.recommendedCount} / ${cell.mentionedCount} / ${cell.citedCount}`
                          : "—"}
                      </td>
                      <td className="py-2.5 pl-3 text-brand-500">{cell.lastMeasuredDate || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      {/* 3. OPPORTUNITIES */}
      <section aria-labelledby="ai-vis-opps-heading" className="space-y-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-brand-500">
            3 · Opportunities
          </p>
          <h2 id="ai-vis-opps-heading" className="text-lg font-semibold text-brand-900">
            Ranked Product, Location &amp; Question Gaps
          </h2>
        </div>

        {opportunities.length === 0 ? (
          <div className="rounded-xl border border-line bg-surface-1 p-6 text-sm text-brand-600">
            No unrecommended measured gaps found in the latest scan.
          </div>
        ) : (
          <div className="space-y-3">
            {opportunities.slice(0, 8).map((opp, idx) => {
              const badge = outcomeBadge(opp.observedOutcome);
              return (
                <div key={opp.id} className="rounded-xl border border-line bg-surface-1 p-4 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-mono font-semibold text-brand-500">#{idx + 1}</span>
                        <span className="rounded bg-surface-2 px-2 py-0.5 font-medium text-brand-800">
                          {opp.engine}
                        </span>
                        <span className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${badge.cls}`}>
                          {badge.label}
                        </span>
                        {opp.productOrService && (
                          <span className="rounded border border-line px-2 py-0.5 text-[11px] text-brand-700">
                            {opp.productOrService}
                          </span>
                        )}
                        {opp.location && (
                          <span className="rounded border border-line px-2 py-0.5 text-[11px] text-brand-700">
                            {opp.location}
                          </span>
                        )}
                      </div>
                      <h3 className="text-sm font-semibold text-brand-900">{opp.prompt}</h3>
                    </div>
                    <div className="text-right text-[11px] text-brand-500">
                      <div>Evidence: <strong className="text-brand-800">{opp.evidenceStrength}</strong></div>
                      <div>Measured: {opp.freshnessDate || "—"}</div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 text-xs md:grid-cols-3">
                    <div>
                      <div className="text-brand-500">Named Competitors / Sources</div>
                      <div className="mt-0.5 text-brand-800">
                        {opp.namedCompetitors.length > 0
                          ? opp.namedCompetitors.join(", ")
                          : opp.citedSources.length > 0
                            ? opp.citedSources.map((s) => `${s.domain} (${sourceTypeLabel(s.sourceType)})`).join(", ")
                            : "None named"}
                      </div>
                    </div>
                    <div>
                      <div className="text-brand-500">Relevant {workspace.domain} Page</div>
                      <div className="mt-0.5 truncate text-brand-800">
                        {opp.relevantOwnPage ? (
                          <a
                            href={opp.relevantOwnPage.url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-accent-700 hover:underline"
                          >
                            {opp.relevantOwnPage.url} <ExternalLink className="h-3 w-3" />
                          </a>
                        ) : (
                          "No matching crawled page"
                        )}
                      </div>
                    </div>
                    <div>
                      <div className="text-brand-500">Relevant Competitor Page</div>
                      <div className="mt-0.5 truncate text-brand-800">
                        {opp.relevantCompetitorPage ? (
                          <a
                            href={opp.relevantCompetitorPage.url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-brand-700 hover:underline"
                          >
                            {opp.relevantCompetitorPage.url} ({opp.relevantCompetitorPage.crawlDate || "crawled"})
                          </a>
                        ) : (
                          "Not crawled"
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface-2 px-3 py-2 text-xs">
                    <div className="text-brand-700">
                      <strong className="text-brand-900">Action: </strong>
                      {opp.recommendedAction.summary}{" "}
                      <span className="text-brand-500">
                        (Recheck: {opp.recommendedAction.metricToCheck})
                      </span>
                    </div>
                    {opp.matchingActionPlanItem ? (
                      <Link
                        href={opp.matchingActionPlanItem.deepLink}
                        className="inline-flex shrink-0 items-center gap-1 rounded-md border border-accent-200 bg-surface-1 px-2.5 py-1 font-medium text-accent-700 hover:bg-accent-50"
                      >
                        Action Plan: {opp.matchingActionPlanItem.title} <ArrowUpRight className="h-3 w-3" />
                      </Link>
                    ) : (
                      <span className="shrink-0 rounded-md border border-line bg-surface-1 px-2.5 py-1 text-[11px] text-brand-500">
                        No matching plan yet
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 4. EVIDENCE */}
      <section aria-labelledby="ai-vis-evidence-heading" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-brand-500">
              4 · Evidence
            </p>
            <h2 id="ai-vis-evidence-heading" className="text-lg font-semibold text-brand-900">
              Saved Answers, Citations &amp; Supporting Records
            </h2>
          </div>
          <div className="text-xs text-brand-500">
            Showing {filteredEvidence.length} of {evidence.length} saved checks
          </div>
        </div>

        {/* Filters */}
        <div className="grid grid-cols-2 gap-2 rounded-xl border border-line bg-surface-1 p-3 sm:grid-cols-3 lg:grid-cols-6">
          <div className="flex items-center gap-1.5 col-span-2 sm:col-span-1">
            <Filter className="h-3.5 w-3.5 text-brand-400" />
            <input
              type="text"
              value={promptSearch}
              onChange={(e) => setPromptSearch(e.target.value)}
              placeholder="Filter prompt..."
              className="w-full rounded border border-line px-2 py-1 text-xs"
            />
          </div>
          <select
            value={productFilter}
            onChange={(e) => setProductFilter(e.target.value)}
            className="rounded border border-line px-2 py-1 text-xs"
            aria-label="Filter by product"
          >
            <option value="ALL">All products</option>
            {filterOptions.products.map((p) => (
              <option key={p} value={p}>{p}</option>
            ))}
          </select>
          <select
            value={locationFilter}
            onChange={(e) => setLocationFilter(e.target.value)}
            className="rounded border border-line px-2 py-1 text-xs"
            aria-label="Filter by location"
          >
            <option value="ALL">All locations</option>
            {filterOptions.locations.map((l) => (
              <option key={l} value={l}>{l}</option>
            ))}
          </select>
          <select
            value={engineFilter}
            onChange={(e) => setEngineFilter(e.target.value)}
            className="rounded border border-line px-2 py-1 text-xs"
            aria-label="Filter by engine"
          >
            <option value="ALL">All engines</option>
            {filterOptions.engines.map((eng) => (
              <option key={eng} value={eng}>{eng}</option>
            ))}
          </select>
          <select
            value={competitorFilter}
            onChange={(e) => setCompetitorFilter(e.target.value)}
            className="rounded border border-line px-2 py-1 text-xs"
            aria-label="Filter by competitor"
          >
            <option value="ALL">All competitors</option>
            {filterOptions.competitors.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
          <select
            value={outcomeFilter}
            onChange={(e) => setOutcomeFilter(e.target.value)}
            className="rounded border border-line px-2 py-1 text-xs"
            aria-label="Filter by outcome"
          >
            <option value="ALL">All outcomes</option>
            <option value="RECOMMENDED">Recommended</option>
            <option value="CITED_AND_MENTIONED">Cited &amp; Mentioned</option>
            <option value="CITED_ONLY">Cited Only</option>
            <option value="MENTIONED_ONLY">Mentioned Only</option>
            <option value="NOT_CITED_OR_MENTIONED">Not Cited or Mentioned</option>
            <option value="FAILED">Failed</option>
          </select>
        </div>

        <div className="space-y-2">
          {filteredEvidence.slice(0, 20).map((ev) => {
            const isOpen = expandedEvidenceId === ev.responseId;
            const badge = outcomeBadge(ev.observedOutcome);
            return (
              <div key={ev.responseId} className="rounded-xl border border-line bg-surface-1">
                <button
                  type="button"
                  onClick={() => setExpandedEvidenceId(isOpen ? null : ev.responseId)}
                  className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-semibold text-brand-900">{ev.engine}</span>
                      <span className="text-brand-400">·</span>
                      <span className="text-brand-500">{ev.surfaceLabel}</span>
                      <span className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${badge.cls}`}>
                        {badge.label}
                      </span>
                      {ev.scanDate && <span className="text-brand-400">{ev.scanDate}</span>}
                    </div>
                    <div className="truncate text-sm font-medium text-brand-900">{ev.prompt}</div>
                  </div>
                  {isOpen ? (
                    <ChevronUp className="h-4 w-4 shrink-0 text-brand-400" />
                  ) : (
                    <ChevronDown className="h-4 w-4 shrink-0 text-brand-400" />
                  )}
                </button>

                {isOpen && (
                  <div className="space-y-3 border-t border-line px-4 py-3 text-xs">
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                      <div className="rounded-lg border border-line bg-surface-2 p-3">
                        <div className="font-semibold text-brand-900">Observed Difference (Measured)</div>
                        <p className="mt-1 text-brand-700">{ev.observedDifference}</p>
                      </div>
                      <div className="rounded-lg border border-warning-200 bg-warning-50/50 p-3">
                        <div className="font-semibold text-warning-900">Possible Explanation (Hypothesis)</div>
                        <p className="mt-1 text-warning-900/90">{ev.possibleExplanation}</p>
                      </div>
                    </div>

                    {ev.rawResponse && (
                      <div className="rounded-lg border border-line bg-surface-1 p-3">
                        <div className="mb-1 font-semibold text-brand-900">Saved Answer Excerpt</div>
                        <p className="whitespace-pre-wrap text-brand-700 max-h-48 overflow-y-auto">
                          {ev.rawResponse}
                        </p>
                      </div>
                    )}

                    <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                      <div>
                        <div className="font-semibold text-brand-800">Competitors &amp; Cited Sources</div>
                        <ul className="mt-1 space-y-1 text-brand-600">
                          {ev.competitors.length === 0 ? (
                            <li>None observed in this answer</li>
                          ) : (
                            ev.competitors.map((c) => (
                              <li key={`${c.name}-${c.domain}`}>
                                <strong className="text-brand-800">{c.name}</strong> ({sourceTypeLabel(c.sourceType)}) —{" "}
                                {[
                                  c.recommended ? "Recommended" : null,
                                  c.cited ? "Cited" : null,
                                  c.mentioned ? "Mentioned" : null,
                                ]
                                  .filter(Boolean)
                                  .join(", ")}
                              </li>
                            ))
                          )}
                        </ul>
                      </div>
                      <div>
                        <div className="font-semibold text-brand-800">Matched Website &amp; GSC</div>
                        <ul className="mt-1 space-y-1 text-brand-600">
                          {ev.matchedOwnPages.map((p) => (
                            <li key={p.url} className="truncate">
                              Page: {p.url} ({p.crawlDate || "crawled"})
                            </li>
                          ))}
                          {ev.matchedGscQueries.map((g) => (
                            <li key={g.query}>
                              GSC &ldquo;{g.query}&rdquo;: {g.clicks} clicks / {g.impressions} impr
                            </li>
                          ))}
                          {ev.matchedOwnPages.length === 0 && ev.matchedGscQueries.length === 0 && (
                            <li>No matching own page or GSC query recorded</li>
                          )}
                        </ul>
                      </div>
                      <div>
                        <div className="font-semibold text-brand-800">GA4 &amp; Competitor Crawls</div>
                        <ul className="mt-1 space-y-1 text-brand-600">
                          {ev.matchedGa4Pages.map((lp) => (
                            <li key={lp.pagePath}>
                              GA4 {lp.pagePath}: {lp.sessions} sessions ({lp.keyEvents ?? 0} key events)
                            </li>
                          ))}
                          {ev.competitorCrawlPages.map((cp) => (
                            <li key={cp.url} className="truncate">
                              Rival: {cp.url} ({cp.crawlDate || "crawled"} · {cp.coverageState})
                            </li>
                          ))}
                          {ev.matchedGa4Pages.length === 0 && ev.competitorCrawlPages.length === 0 && (
                            <li>No matching GA4 landing page or rival crawl</li>
                          )}
                        </ul>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* 5. ACTION & VERIFICATION (DEDUPLICATED GAP TASKS + CREDITS) */}
      <section aria-labelledby="ai-vis-action-heading" className="space-y-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-brand-500">
            5 · Action &amp; Verification
          </p>
          <h2 id="ai-vis-action-heading" className="text-lg font-semibold text-brand-900">
            Deduplicated Source Tasks &amp; Scan Controls
          </h2>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <div className="lg:col-span-2 rounded-xl border border-line bg-surface-1 p-4">
            <h3 className="text-sm font-semibold text-brand-900">
              Source-Classified Gap Tasks ({gapTasks.length})
            </h3>
            <p className="mb-3 text-xs text-brand-500">
              Own domain ({workspace.domain}) is excluded, duplicates are merged, and app stores/directories receive listing checks rather than comparison-page tasks.
            </p>
            {gapTasks.length === 0 ? (
              <p className="text-xs text-brand-600">No external competitor or source gaps recorded yet.</p>
            ) : (
              <div className="space-y-2">
                {gapTasks.slice(0, 8).map((task) => (
                  <div key={task.id} className="rounded-lg border border-line bg-surface-2 p-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="font-semibold text-brand-900">
                        {task.competitorName}{" "}
                        <span className="ml-1 rounded border border-line bg-surface-1 px-1.5 py-0.5 text-[10px] font-medium text-brand-600">
                          {sourceTypeLabel(task.sourceType)}
                        </span>
                      </div>
                      <span className="text-brand-500">Seen {task.appearanceCount}×</span>
                    </div>
                    <p className="mt-1 text-brand-700">{task.recommendedTask}</p>
                    <p className="mt-1 text-[11px] text-brand-500">Recheck prompt: {task.recheckPrompt}</p>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-line bg-surface-1 p-4 space-y-3 text-xs">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-brand-700" />
              <h3 className="text-sm font-semibold text-brand-900">Controls &amp; Credits</h3>
            </div>
            <div className="space-y-1.5 text-brand-600">
              {aiCyclesLimit !== undefined && (
                <div>
                  Monthly scan cycles: <strong className="text-brand-900">{aiCyclesUsed ?? 0} / {aiCyclesLimit}</strong>
                </div>
              )}
              {creditsRemaining !== null && creditsRemaining !== undefined && (
                <div>
                  Workspace credits: <strong className={creditsExhausted ? "text-error-700" : "text-brand-900"}>
                    {creditsRemaining}{creditsLimit ? ` / ${creditsLimit}` : ""} remaining
                  </strong>
                </div>
              )}
            </div>
            <div className="rounded-lg border border-line bg-surface-2 p-2.5 space-y-1">
              <div className="font-semibold text-brand-800">Available now (0 credits)</div>
              <ul className="list-disc pl-4 text-brand-600 space-y-0.5">
                <li>Inspect all saved AI answers, citations &amp; coverage</li>
                <li>Edit tracked prompts &amp; targeting for the next scan</li>
                <li>Review Action Plan matches &amp; export reports</li>
              </ul>
            </div>
            <div className="rounded-lg border border-line bg-surface-2 p-2.5 space-y-1">
              <div className="font-semibold text-brand-800">Requires credits</div>
              <ul className="list-disc pl-4 text-brand-600 space-y-0.5">
                <li>Run live AI visibility scan across active engines (1 cycle)</li>
                <li>Generate AI prompt suggestions from GSC</li>
              </ul>
              {creditsExhausted && (
                <p className="pt-1 font-medium text-error-700">
                  Credits exhausted — saved analysis remains accessible until your monthly refill or plan upgrade.
                </p>
              )}
            </div>
            <Link
              href="/settings?tab=subscription"
              className="inline-flex w-full items-center justify-center rounded-lg border border-line bg-brand-950 px-3 py-2 font-medium text-white hover:bg-brand-800"
            >
              Manage Plan &amp; Credits
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
