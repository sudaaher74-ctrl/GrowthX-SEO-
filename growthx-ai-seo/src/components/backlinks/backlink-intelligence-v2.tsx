"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, ShieldCheck, Sparkles, Layers, GitBranch, FileText, TrendingUp, Compass, Network, SlidersHorizontal } from "lucide-react";
import { ActionButton, Kpi, Panel, Pill, StatusNote, Table, Td, Th, Tr } from "@/components/ui/console";
import { QueryState } from "@/components/ui/query-state";
import { api } from "@/lib/api-client";
import { cn } from "@/lib/utils";

type V2SubTab =
  | "action-center"
  | "opportunities"
  | "execution-graph"
  | "page-authority"
  | "policy-scores"
  | "content-assets"
  | "relationship-graph"
  | "proof-of-impact"
  | "autopilot-costs";

const oppTypeLabel: Record<string, string> = {
  BROKEN_DESTINATION_RECOVERY: "Broken Target Recovery",
  LOST_LINK_RECOVERY: "Lost Link Recovery",
  AI_CITED_PUBLICATION: "AI-Cited Publication",
  COMPETITOR_GAP: "Competitor Gap",
  GSC_OBSERVED_REFERRER: "GSC Referrer",
};

const pageClassTone = (cls: string): "bad" | "warn" | "good" | "info" | "default" => {
  if (cls === "BROKEN_LINK_MAGNET") return "bad";
  if (cls === "HIGH_PRIORITY_UNDERLINKED") return "warn";
  if (cls === "STRONG_AUTHORITY_HUB") return "good";
  return "info";
};

const pageClassLabel: Record<string, string> = {
  BROKEN_LINK_MAGNET: "Broken Link Magnet",
  HIGH_PRIORITY_UNDERLINKED: "High-Priority Underlinked",
  STRONG_AUTHORITY_HUB: "Strong Authority Hub",
  GROWTH_CANDIDATE: "Growth Candidate",
};

const riskTone = (level: string): "bad" | "warn" | "good" | "default" => {
  if (level === "CRITICAL" || level === "HIGH") return "bad";
  if (level === "MEDIUM") return "warn";
  if (level === "LOW") return "good";
  return "default";
};

export function BacklinkIntelligenceV2({ projectId }: { projectId: string }) {
  const [subTab, setSubTab] = useState<V2SubTab>("action-center");
  const [actionNotice, setActionNotice] = useState<string>("");
  const queryClient = useQueryClient();

  const nextBestActions = useQuery({
    queryKey: ["backlinks-v2-nba", projectId],
    queryFn: () => api.backlinks.v2NextBestActions(projectId),
    enabled: subTab === "action-center",
  });

  const relationshipGraph = useQuery({
    queryKey: ["backlinks-v2-relationship-graph", projectId],
    queryFn: () => api.backlinks.v2RelationshipGraph(projectId),
    enabled: subTab === "relationship-graph",
  });

  const autopilot = useQuery({
    queryKey: ["backlinks-v2-autopilot", projectId],
    queryFn: () => api.backlinks.v2Autopilot(projectId),
    enabled: subTab === "autopilot-costs",
  });

  const costDashboard = useQuery({
    queryKey: ["backlinks-v2-cost-dashboard", projectId],
    queryFn: () => api.backlinks.v2CostDashboard(projectId),
    enabled: subTab === "autopilot-costs",
  });

  const feedbackMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      api.backlinks.v2RecordDecisionFeedback(projectId, id, { status }),
    onSuccess: async () => {
      setActionNotice("Decision feedback saved.");
      await queryClient.invalidateQueries({ queryKey: ["backlinks-v2-nba", projectId] });
    },
  });

  const autopilotMutation = useMutation({
    mutationFn: (patchBody: any) => api.backlinks.v2UpdateAutopilot(projectId, patchBody),
    onSuccess: async () => {
      setActionNotice("Autopilot settings updated.");
      await queryClient.invalidateQueries({ queryKey: ["backlinks-v2-autopilot", projectId] });
    },
  });

  const opportunities = useQuery({
    queryKey: ["backlinks-v2-opportunities", projectId],
    queryFn: () => api.backlinks.v2Opportunities(projectId),
    enabled: subTab === "opportunities",
  });

  const executionGraph = useQuery({
    queryKey: ["backlinks-v2-execution-graph", projectId],
    queryFn: () => api.backlinks.v2ExecutionGraph(projectId),
    enabled: subTab === "execution-graph",
  });

  const pageAuthority = useQuery({
    queryKey: ["backlinks-v2-page-authority", projectId],
    queryFn: () => api.backlinks.v2PageAuthority(projectId),
    enabled: subTab === "page-authority",
  });

  const policyScores = useQuery({
    queryKey: ["backlinks-v2-policy-scores", projectId],
    queryFn: () => api.backlinks.v2PolicyAndScores(projectId),
    enabled: subTab === "policy-scores",
  });

  const contentOpps = useQuery({
    queryKey: ["backlinks-v2-content-opportunities", projectId],
    queryFn: () => api.backlinks.v2ContentOpportunities(projectId),
    enabled: subTab === "content-assets",
  });

  const proofOfImpact = useQuery({
    queryKey: ["backlinks-v2-proof-of-impact", projectId],
    queryFn: () => api.backlinks.v2ProofOfImpact(projectId),
    enabled: subTab === "proof-of-impact",
  });

  const trackMutation = useMutation({
    mutationFn: (opp: any) =>
      api.backlinks.v2TrackOpportunity(projectId, {
        fingerprint: opp.id,
        sourceDomain: opp.sourceDomain,
        sourcePage: opp.sourcePage,
        targetPage: opp.recommendedTargetPage,
        opportunityType: opp.opportunityType,
        fitScore: opp.fitScore,
        policyRisk: opp.policyRisk,
        confidence: opp.confidence,
        effort: opp.effort,
        businessRelevance: opp.businessRelevanceReason,
        evidence: opp.discoveryEvidence,
        recommendedAction: opp.recommendedNextAction,
      }),
    onSuccess: async () => {
      setActionNotice("Opportunity tracked in the 17-state Execution Graph with pre-outreach readiness check.");
      await queryClient.invalidateQueries({ queryKey: ["backlinks-v2-execution-graph", projectId] });
      setSubTab("execution-graph");
    },
  });

  const transitionMutation = useMutation({
    mutationFn: ({ id, toState }: { id: string; toState: string }) =>
      api.backlinks.v2TransitionOpportunity(projectId, id, { toState }),
    onSuccess: async () => {
      setActionNotice("Lifecycle state updated and recorded in audit trail.");
      await queryClient.invalidateQueries({ queryKey: ["backlinks-v2-execution-graph", projectId] });
      await queryClient.invalidateQueries({ queryKey: ["backlinks-v2-proof-of-impact", projectId] });
    },
  });

  const fixTaskMutation = useMutation({
    mutationFn: (id: string) => api.backlinks.v2CreateFixTask(projectId, id),
    onSuccess: async () => {
      setActionNotice("Created linked Fix Engine remediation task for destination page repair.");
      await queryClient.invalidateQueries({ queryKey: ["backlinks-v2-execution-graph", projectId] });
    },
  });

  const subTabs: Array<{ id: V2SubTab; label: string; icon: typeof Sparkles }> = [
    { id: "action-center", label: "Action Center", icon: Compass },
    { id: "opportunities", label: "Smart Opportunities", icon: Sparkles },
    { id: "execution-graph", label: "Execution Graph", icon: GitBranch },
    { id: "page-authority", label: "Page Authority", icon: Layers },
    { id: "policy-scores", label: "Google Policy & Scores", icon: ShieldCheck },
    { id: "content-assets", label: "Content Assets", icon: FileText },
    { id: "relationship-graph", label: "Relationship Graph", icon: Network },
    { id: "proof-of-impact", label: "Proof of Impact", icon: TrendingUp },
    { id: "autopilot-costs", label: "Autopilot & Costs", icon: SlidersHorizontal },
  ];

  return (
    <div className="space-y-4">
      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-2">
        {subTabs.map((t) => {
          const Icon = t.icon;
          const active = subTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer",
                active
                  ? "border-primary-600 bg-primary-600 text-white"
                  : "border-brand-200 bg-surface-1 text-brand-700 hover:bg-surface-2",
              )}
            >
              <Icon size={13} />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* ── SUB-TAB 1: BUSINESS DNA + SMART OPPORTUNITIES ── */}
      {subTab === "opportunities" && (
        <div className="space-y-4">
          {opportunities.data?.businessDna && (
            <Panel
              title={`Business DNA: ${opportunities.data.businessDna.businessName}`}
              subtitle="Opportunities are ranked by business relevance, evidence confidence, and Google policy safety — never domain rank alone."
              actions={
                <Pill tone={opportunities.data.businessDna.operatorConfirmed ? "good" : "warn"}>
                  {opportunities.data.businessDna.operatorConfirmed ? "Operator confirmed" : "Auto-inferred"}
                </Pill>
              }
              padded
            >
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 text-xs">
                <div>
                  <span className="text-brand-500">Industry</span>
                  <div className="mt-0.5 font-semibold text-brand-950">
                    {opportunities.data.businessDna.industry || "Not specified"}
                  </div>
                </div>
                <div>
                  <span className="text-brand-500">Geographic Market</span>
                  <div className="mt-0.5 font-semibold text-brand-950">
                    {opportunities.data.businessDna.geographicMarket || "Global / unspecified"}
                  </div>
                </div>
                <div>
                  <span className="text-brand-500">Core Offerings</span>
                  <div className="mt-0.5 font-semibold text-brand-950">
                    {opportunities.data.businessDna.offerings?.length
                      ? opportunities.data.businessDna.offerings.slice(0, 4).join(", ")
                      : "Not configured"}
                  </div>
                </div>
                <div>
                  <span className="text-brand-500">Tracked Competitors</span>
                  <div className="mt-0.5 font-semibold text-brand-950">
                    {opportunities.data.businessDna.competitors?.length || 0} domains
                  </div>
                </div>
              </div>
            </Panel>
          )}

          <Panel
            title="Intelligent Multi-Source Backlink Opportunities"
            subtitle="Synthesizes broken destinations, lost links, AI-cited publications, competitor gaps, and Google Search Console referring URLs."
          >
            <QueryState
              isLoading={opportunities.isLoading}
              error={opportunities.error}
              isEmpty={!opportunities.data?.opportunities?.length}
              emptyTitle="No qualified backlink opportunities yet"
              emptyBody="Run Backlink Discovery, Website Audit, or AI Visibility scans to populate evidence-backed opportunities."
            >
              <Table minWidth={1000}>
                <thead>
                  <tr>
                    <Th>Source / Type</Th>
                    <Th>Why It Fits Your Business</Th>
                    <Th align="right">Fit / Conf.</Th>
                    <Th>Policy / Effort</Th>
                    <Th>Recommended Next Action</Th>
                  </tr>
                </thead>
                <tbody>
                  {(opportunities.data?.opportunities || []).map((opp: any) => (
                    <Tr key={opp.id}>
                      <Td className="max-w-xs">
                        <div className="font-mono text-xs font-semibold text-brand-950">{opp.sourceDomain}</div>
                        <div className="mt-1">
                          <Pill tone="info">{oppTypeLabel[opp.opportunityType] || opp.opportunityType}</Pill>
                        </div>
                        {opp.sourcePage && (
                          <p className="mt-1 truncate font-mono text-[11px] text-brand-500" title={opp.sourcePage}>
                            {opp.sourcePage}
                          </p>
                        )}
                      </Td>
                      <Td className="max-w-sm text-xs text-brand-700">
                        <p className="font-medium text-brand-900">{opp.businessRelevanceReason}</p>
                        {opp.discoveryEvidence?.[0] && (
                          <p className="mt-1 text-[11px] text-brand-500">{opp.discoveryEvidence[0]}</p>
                        )}
                      </Td>
                      <Td align="right" className="font-mono text-xs">
                        <div className="font-bold text-brand-950">{opp.fitScore}/100</div>
                        <div className="text-[11px] text-brand-500">{opp.confidence}% conf.</div>
                      </Td>
                      <Td>
                        <div className="flex flex-col gap-1">
                          <Pill tone={riskTone(opp.policyRisk)}>{opp.policyRisk} risk</Pill>
                          <span className="text-[11px] text-brand-500">{opp.effort} effort</span>
                        </div>
                      </Td>
                      <Td className="max-w-xs text-xs text-brand-700">
                        <p>{opp.recommendedNextAction}</p>
                        <p className="mt-1 text-[11px] text-brand-400">Verify: {opp.verificationMethod}</p>
                        <div className="mt-2">
                          <ActionButton
                            variant="secondary"
                            disabled={trackMutation.isPending}
                            onClick={() => trackMutation.mutate(opp)}
                          >
                            Track in Graph
                          </ActionButton>
                        </div>
                      </Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            </QueryState>
          </Panel>
        </div>
      )}

      {/* ── SUB-TAB 2: PAGE-LEVEL AUTHORITY ── */}
      {subTab === "page-authority" && (
        <div className="space-y-4">
          {pageAuthority.data?.summary && (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Kpi domain="search"
                label="Broken Link Magnets"
                value={String(pageAuthority.data.summary.brokenLinkMagnets)}
                sub="Live backlinks hitting 4xx/5xx or non-indexable URLs"
              />
              <Kpi domain="search"
                label="High-Priority Underlinked"
                value={String(pageAuthority.data.summary.highPriorityUnderlinked)}
                sub="Commercial or high-impression pages with <3 domains"
              />
              <Kpi domain="search"
                label="Strong Authority Hubs"
                value={String(pageAuthority.data.summary.strongAuthorityHubs)}
                sub="Healthy pages with 3+ referring domains"
              />
              <Kpi domain="search"
                label="Evaluated Pages"
                value={String(pageAuthority.data.summary.totalEvaluatedPages)}
                sub="Joined with 28d GSC, GA4 & latest crawl"
              />
            </div>
          )}

          <Panel
            title="Page-Level Authority & Action Plan"
            subtitle="Combines verified backlinks, referring domains, internal links, 28-day GSC performance, GA4 sessions/conversions, and crawl indexability."
          >
            <QueryState
              isLoading={pageAuthority.isLoading}
              error={pageAuthority.error}
              isEmpty={!pageAuthority.data?.pages?.length}
              emptyTitle="No crawled pages or verified target URLs yet"
              emptyBody="Run a Website Audit crawl and verify backlink sources to analyze page-level authority."
            >
              <Table minWidth={1100}>
                <thead>
                  <tr>
                    <Th>Page URL / Type</Th>
                    <Th>Classification</Th>
                    <Th align="right">Backlinks / Domains</Th>
                    <Th align="right">Internal Links</Th>
                    <Th align="right">GSC (28d)</Th>
                    <Th align="right">GA4 (28d)</Th>
                    <Th>Action Plan</Th>
                  </tr>
                </thead>
                <tbody>
                  {(pageAuthority.data?.pages || []).map((p: any) => (
                    <Tr key={p.url}>
                      <Td className="max-w-xs">
                        <div className="truncate font-mono text-xs font-semibold text-brand-950" title={p.url}>
                          {p.url}
                        </div>
                        <div className="mt-0.5 text-[11px] text-brand-500">
                          {p.pageType || "PAGE"} · HTTP {p.statusCode ?? "—"} · {p.indexability || "UNKNOWN"}
                        </div>
                      </Td>
                      <Td>
                        <Pill tone={pageClassTone(p.classification)}>
                          {pageClassLabel[p.classification] || p.classification}
                        </Pill>
                      </Td>
                      <Td align="right" className="font-mono text-xs">
                        <div className="font-bold text-brand-950">{p.verifiedBacklinks}</div>
                        <div className="text-[11px] text-brand-500">{p.referringDomains} domains</div>
                      </Td>
                      <Td align="right" className="font-mono text-xs text-brand-700">
                        {p.internalInboundLinks}
                      </Td>
                      <Td align="right" className="font-mono text-xs">
                        {p.gscImpressions28d !== null ? (
                          <>
                            <div className="text-brand-950">{p.gscClicks28d} clicks</div>
                            <div className="text-[11px] text-brand-500">{p.gscImpressions28d} impr.</div>
                          </>
                        ) : (
                          <span className="text-brand-400">—</span>
                        )}
                      </Td>
                      <Td align="right" className="font-mono text-xs">
                        {p.ga4Sessions28d !== null ? (
                          <>
                            <div className="text-brand-950">{p.ga4Sessions28d} sess.</div>
                            <div className="text-[11px] text-brand-500">
                              {p.ga4Conversions28d !== null ? `${p.ga4Conversions28d} conv.` : "no conv."}
                            </div>
                          </>
                        ) : (
                          <span className="text-brand-400">—</span>
                        )}
                      </Td>
                      <Td className="max-w-xs text-xs text-brand-700">{p.recommendedAction}</Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            </QueryState>
          </Panel>
        </div>
      )}

      {/* ── SUB-TAB 3: GOOGLE POLICY & 3-AXIS SCORES ── */}
      {subTab === "policy-scores" && (
        <div className="space-y-4">
          {policyScores.data?.scoreDistribution && (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Kpi domain="search"
                label="High Quality Links"
                value={String(policyScores.data.scoreDistribution.highQuality)}
                sub={`Avg quality: ${policyScores.data.scoreDistribution.avgQualityScore ?? "—"}`}
              />
              <Kpi domain="search"
                label="Elevated Policy Risk"
                value={String(policyScores.data.scoreDistribution.elevatedPolicyRisk)}
                sub="High or Critical policy signals"
              />
              <Kpi domain="search"
                label="Insufficient Evidence"
                value={String(policyScores.data.scoreDistribution.insufficientEvidence)}
                sub="Unverified links excluded from quality score"
              />
              <Kpi domain="search"
                label="Avg Confidence"
                value={
                  policyScores.data.scoreDistribution.avgConfidenceScore !== null
                    ? `${policyScores.data.scoreDistribution.avgConfidenceScore}%`
                    : "—"
                }
                sub={`Policy v${policyScores.data.policyVersion}`}
              />
            </div>
          )}

          <Panel
            title="Google Search Central Policy Findings"
            subtitle="Separates direct policy signals from heuristic warnings. Never auto-disavows or claims a Google manual action without Search Console evidence."
            actions={
              policyScores.data?.policyVersion ? (
                <Pill tone="info">Policy {policyScores.data.policyVersion}</Pill>
              ) : null
            }
            padded
          >
            <QueryState
              isLoading={policyScores.isLoading}
              error={policyScores.error}
              isEmpty={!policyScores.data?.policyFindings?.length}
              emptyTitle="No policy risk signals detected"
              emptyBody="No unqualified sponsored placements, manipulative template patterns, or concentrated commercial anchor warnings were found in your verified backlinks."
            >
              <div className="space-y-3">
                {(policyScores.data?.policyFindings || []).map((f: any) => (
                  <div
                    key={f.id}
                    className="rounded-xl border border-brand-200/80 bg-surface-1 p-4 text-xs space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Pill tone={riskTone(f.riskSeverity)}>{f.riskSeverity} RISK</Pill>
                        <Pill tone="default">{f.classification}</Pill>
                        <span className="font-semibold text-brand-950">{f.title}</span>
                      </div>
                      <a
                        href={f.officialDocUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-primary-700 hover:underline font-medium"
                      >
                        <span>Official Google Policy</span>
                        <ExternalLink size={11} />
                      </a>
                    </div>
                    <p className="text-brand-700">{f.reasoning}</p>
                    <div className="rounded-lg bg-surface-2/70 p-2.5 text-brand-700">
                      <strong className="text-brand-900">Evidence:</strong>{" "}
                      {(f.observableEvidence || []).join(" · ")}
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-brand-600">
                      <span>
                        <strong>Recommended Action:</strong> {f.recommendedAction}
                      </span>
                      <span className="font-mono">
                        Confidence: {f.confidence}% · {f.requiresHumanReview ? "Human review required" : "Automated"}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </QueryState>
          </Panel>
        </div>
      )}

      {/* ── SUB-TAB 4: EXECUTION GRAPH (17-STATE LIFECYCLE) ── */}
      {subTab === "execution-graph" && (
        <div className="space-y-4">
          {actionNotice ? <StatusNote>{actionNotice}</StatusNote> : null}
          {transitionMutation.error ? (
            <StatusNote tone="bad">
              {transitionMutation.error instanceof Error ? transitionMutation.error.message : "Transition failed"}
            </StatusNote>
          ) : null}
          <Panel
            title="Opportunity-to-Outcome Execution Graph (17-State Lifecycle)"
            subtitle="Every opportunity maintains validated state transitions, mandatory human approval gates, pre-outreach readiness checks, and an immutable audit log."
            padded
          >
            <QueryState
              isLoading={executionGraph.isLoading}
              error={executionGraph.error}
              isEmpty={!executionGraph.data?.items?.length}
              emptyTitle="No opportunities tracked in the Execution Graph yet"
              emptyBody="Go to Smart Opportunities and click Track in Graph on any candidate to start its auditable lifecycle."
            >
              <div className="space-y-3">
                {(executionGraph.data?.items || []).map((item: any) => (
                  <div
                    key={item.id}
                    className="rounded-xl border border-brand-200/80 bg-surface-1 p-4 text-xs space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Pill tone={item.state === "BACKLINK_VERIFIED" || item.state === "IMPACT_MEASURED" ? "good" : item.state === "BLOCKED_BY_POLICY" || item.state === "NEEDS_PAGE_IMPROVEMENT" ? "bad" : "info"}>
                          {item.state}
                        </Pill>
                        <span className="font-mono font-semibold text-brand-950">{item.sourceDomain}</span>
                        <Pill tone="default">{oppTypeLabel[item.opportunityType] || item.opportunityType}</Pill>
                        <Pill tone={riskTone(item.policyRisk)}>{item.policyRisk} risk</Pill>
                      </div>
                      <span className="font-mono text-[11px] text-brand-500">
                        Fit {item.fitScore}/100 · Readiness: {item.readinessState}
                      </span>
                    </div>
                    <p className="text-brand-700">{item.businessRelevance}</p>
                    {item.readinessReason && (
                      <p className="text-[11px] text-brand-600">
                        <strong>Readiness Gate:</strong> {item.readinessReason}
                      </p>
                    )}
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {(item.allowedNextStates || []).slice(0, 4).map((nextState: string) => (
                        <ActionButton
                          key={nextState}
                          variant={nextState === "APPROVED" || nextState === "BACKLINK_VERIFIED" ? "primary" : "secondary"}
                          disabled={transitionMutation.isPending}
                          onClick={() => transitionMutation.mutate({ id: item.id, toState: nextState })}
                        >
                          → {nextState.replace(/_/g, " ")}
                        </ActionButton>
                      ))}
                      {(item.state === "NEEDS_PAGE_IMPROVEMENT" || item.readinessState === "NEEDS_FIX") && !item.fixOpportunityId && (
                        <ActionButton
                          variant="primary"
                          disabled={fixTaskMutation.isPending}
                          onClick={() => fixTaskMutation.mutate(item.id)}
                        >
                          Create Fix Engine Task
                        </ActionButton>
                      )}
                      {item.fixOpportunityId && <Pill tone="good">Linked to Fix Engine</Pill>}
                    </div>
                    {item.events?.length > 0 && (
                      <details className="pt-1 text-[11px] text-brand-500">
                        <summary className="cursor-pointer font-medium text-brand-700">
                          Audit trail ({item.events.length} events)
                        </summary>
                        <ul className="mt-1.5 space-y-1 border-l-2 border-brand-200 pl-3">
                          {item.events.map((ev: any) => (
                            <li key={ev.id}>
                              <span className="font-mono text-brand-800">{ev.fromState ? `${ev.fromState} → ` : ""}{ev.toState}</span>{" "}
                              ({ev.actorType}) — {ev.reason}
                            </li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </div>
                ))}
              </div>
            </QueryState>
          </Panel>
        </div>
      )}

      {/* ── SUB-TAB 5: LINK-WORTHY CONTENT ASSETS (ENGINE 9) ── */}
      {subTab === "content-assets" && (
        <Panel
          title="Link-Worthy Content Intelligence"
          subtitle="Evidence-grounded editorial assets tailored to your Business DNA. Never fabricates research, statistics, or testimonials."
          padded
        >
          <QueryState
            isLoading={contentOpps.isLoading}
            error={contentOpps.error}
            isEmpty={!contentOpps.data?.proposals?.length}
            emptyTitle="No content proposals generated yet"
            emptyBody="Confirm your Business DNA profile and run a crawl to generate link-worthy content briefs."
          >
            <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
              {(contentOpps.data?.proposals || []).map((p: any) => (
                <div key={p.id} className="rounded-xl border border-brand-200/80 bg-surface-1 p-4 text-xs space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <Pill tone="info">{String(p.assetType).replace(/_/g, " ")}</Pill>
                    <span className="font-mono text-[11px] text-brand-500">{p.estimatedEffort} effort</span>
                  </div>
                  <h4 className="font-semibold text-sm text-brand-950">{p.topic}</h4>
                  <p className="text-brand-700">{p.businessRelevance}</p>
                  <div className="rounded-lg bg-surface-2/60 p-2.5 space-y-1">
                    <div className="font-semibold text-brand-900">Proposed Outline</div>
                    <ul className="list-disc pl-4 text-brand-600 space-y-0.5">
                      {(p.outline || []).map((step: string, idx: number) => (
                        <li key={idx}>{step}</li>
                      ))}
                    </ul>
                  </div>
                  <p className="text-[11px] text-brand-500">
                    <strong>Distribution:</strong> {p.distributionStrategy}
                  </p>
                </div>
              ))}
            </div>
          </QueryState>
        </Panel>
      )}

      {/* ── SUB-TAB 6: PROOF OF IMPACT (ENGINE 14) ── */}
      {subTab === "proof-of-impact" && (
        <div className="space-y-4">
          {proofOfImpact.data?.summary && (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Kpi domain="search"
                label="Verified Active Links"
                value={String(proofOfImpact.data.summary.verifiedActiveBacklinks)}
                sub={`${proofOfImpact.data.summary.referringDomains} referring domains`}
              />
              <Kpi domain="search"
                label="Recovered Backlinks"
                value={String(proofOfImpact.data.summary.recoveredBacklinks)}
                sub="Confirmed live after recovery"
              />
              <Kpi domain="search"
                label="GA4 Referral Sessions (28d)"
                value={
                  proofOfImpact.data.directReferralAttribution.available
                    ? String(proofOfImpact.data.directReferralAttribution.totalReferralSessions)
                    : "—"
                }
                sub={
                  proofOfImpact.data.directReferralAttribution.totalReferralKeyEvents !== null
                    ? `${proofOfImpact.data.directReferralAttribution.totalReferralKeyEvents} key events`
                    : "Direct referral attribution"
                }
              />
              <Kpi domain="search"
                label="GSC Organic Clicks (28d)"
                value={
                  proofOfImpact.data.observedOrganicCorrelation.gscClicks28d !== null
                    ? String(proofOfImpact.data.observedOrganicCorrelation.gscClicks28d)
                    : "—"
                }
                sub="Observed correlation only"
              />
            </div>
          )}

          <Panel
            title="Direct Referral Attribution (GA4, Last 28 Days)"
            subtitle={proofOfImpact.data?.directReferralAttribution?.note || "Direct referral traffic separated from organic search correlation."}
          >
            <QueryState
              isLoading={proofOfImpact.isLoading}
              error={proofOfImpact.error}
              isEmpty={!proofOfImpact.data?.directReferralAttribution?.topReferrers?.length}
              emptyTitle="No GA4 referral traffic recorded yet"
              emptyBody="Connect Google Analytics 4 and sync the 28-day snapshot to attribute direct referral sessions and key events."
            >
              <Table>
                <thead>
                  <tr>
                    <Th>Referring Source</Th>
                    <Th align="right">Sessions</Th>
                    <Th align="right">Users</Th>
                    <Th align="right">Key Events</Th>
                    <Th>Backlink Match</Th>
                  </tr>
                </thead>
                <tbody>
                  {(proofOfImpact.data?.directReferralAttribution?.topReferrers || []).map((r: any) => (
                    <Tr key={`${r.source}-${r.medium}`}>
                      <Td className="font-mono text-xs font-semibold text-brand-950">{r.source}</Td>
                      <Td align="right" className="font-mono text-xs">{r.sessions}</Td>
                      <Td align="right" className="font-mono text-xs">{r.users}</Td>
                      <Td align="right" className="font-mono text-xs">{r.keyEvents ?? "—"}</Td>
                      <Td>
                        <Pill tone={r.matchedKnownBacklink ? "good" : "default"}>
                          {r.matchedKnownBacklink ? "Verified backlink" : "Referral only"}
                        </Pill>
                      </Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            </QueryState>
          </Panel>

          {proofOfImpact.data?.observedOrganicCorrelation && (
            <StatusNote>
              <strong>Organic Search Context:</strong> {proofOfImpact.data.observedOrganicCorrelation.note}
            </StatusNote>
          )}
        </div>
      )}

      {/* ── SUB-TAB 7: ACTION CENTER (ENGINE 16 — NEXT BEST ACTION) ── */}
      {subTab === "action-center" && (
        <div className="space-y-4">
          {actionNotice ? <StatusNote>{actionNotice}</StatusNote> : null}
          <Panel
            title="AI Backlink Decision & Next Best Action"
            subtitle="Plain-English, evidence-backed decisions connecting Page Authority, Google Policy, Execution Graph, and Smart Opportunities."
            padded
          >
            <QueryState
              isLoading={nextBestActions.isLoading}
              error={nextBestActions.error}
              isEmpty={!nextBestActions.data?.decisions?.length}
              emptyTitle="No immediate backlink decisions queued"
              emptyBody="Run Backlink Discovery, Website Audit, or AI Visibility scans to generate prioritized next-best-action decisions."
            >
              <div className="space-y-3">
                {(nextBestActions.data?.decisions || []).map((d: any) => (
                  <div key={d.id} className="rounded-xl border border-brand-200/80 bg-surface-1 p-4 text-xs space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Pill tone={riskTone(d.policyRisk)}>{d.policyRisk} risk</Pill>
                        <Pill tone={d.feedbackStatus === "COMPLETED" ? "good" : d.feedbackStatus === "REJECTED" ? "bad" : "info"}>
                          {d.feedbackStatus}
                        </Pill>
                        <span className="font-semibold text-brand-950">{d.title}</span>
                      </div>
                      <span className="font-mono text-[11px] text-brand-500">
                        Priority {d.priority} · {d.confidence}% conf. · {d.effort} effort
                      </span>
                    </div>
                    <p className="text-brand-700"><strong>What happened:</strong> {d.whatHappened}</p>
                    <p className="text-brand-700"><strong>Why it matters:</strong> {d.whyItMatters}</p>
                    <p className="text-brand-800"><strong>Recommended action:</strong> {d.recommendedAction}</p>
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <span className="text-[11px] text-brand-500">Verify: {d.verificationCriteria}</span>
                      <div className="flex flex-wrap gap-1.5">
                        <ActionButton
                          variant="primary"
                          disabled={feedbackMutation.isPending}
                          onClick={() => feedbackMutation.mutate({ id: d.id, status: "ACCEPTED" })}
                        >
                          Accept
                        </ActionButton>
                        <ActionButton
                          variant="secondary"
                          disabled={feedbackMutation.isPending}
                          onClick={() => feedbackMutation.mutate({ id: d.id, status: "COMPLETED" })}
                        >
                          Mark Done
                        </ActionButton>
                        <ActionButton
                          variant="secondary"
                          disabled={feedbackMutation.isPending}
                          onClick={() => feedbackMutation.mutate({ id: d.id, status: "REJECTED" })}
                        >
                          Reject
                        </ActionButton>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </QueryState>
          </Panel>
        </div>
      )}

      {/* ── SUB-TAB 8: BUSINESS RELATIONSHIP GRAPH (ENGINE 10) ── */}
      {subTab === "relationship-graph" && (
        <div className="space-y-4">
          {relationshipGraph.data?.summary && (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Kpi domain="search" label="Total Entities" value={String(relationshipGraph.data.summary.totalNodes)} sub="Business, competitors, referrers & AI publications" />
              <Kpi domain="search" label="Total Relationships" value={String(relationshipGraph.data.summary.totalEdges)} sub="Evidence-backed edges" />
              <Kpi domain="search" label="Verified Edges" value={String(relationshipGraph.data.summary.verifiedEdges)} sub="Confirmed live links & competitors" />
              <Kpi domain="search" label="Inferred Opportunities" value={String(relationshipGraph.data.summary.inferredEdges)} sub="AI-cited publications & gaps" />
            </div>
          )}

          <Panel
            title="Business Relationship Graph"
            subtitle="PostgreSQL-backed relationship layer strictly distinguishing verified links from inferred opportunities."
          >
            <QueryState
              isLoading={relationshipGraph.isLoading}
              error={relationshipGraph.error}
              isEmpty={!relationshipGraph.data?.edges?.length}
              emptyTitle="No entity relationships mapped yet"
              emptyBody="Add competitors, verify backlink sources, or run AI Visibility scans to populate the relationship graph."
            >
              <Table>
                <thead>
                  <tr>
                    <Th>Source Entity</Th>
                    <Th>Relationship</Th>
                    <Th>Target Entity</Th>
                    <Th>Verification</Th>
                    <Th>Supporting Evidence</Th>
                  </tr>
                </thead>
                <tbody>
                  {(relationshipGraph.data?.edges || []).slice(0, 60).map((e: any) => {
                    const src = (relationshipGraph.data?.nodes || []).find((n: any) => n.id === e.sourceId);
                    const dst = (relationshipGraph.data?.nodes || []).find((n: any) => n.id === e.targetId);
                    return (
                      <Tr key={e.id}>
                        <Td className="font-mono text-xs font-semibold text-brand-950">{src?.label || e.sourceId}</Td>
                        <Td><Pill tone="info">{String(e.relation).replace(/_/g, " ")}</Pill></Td>
                        <Td className="font-mono text-xs text-brand-800">{dst?.label || e.targetId}</Td>
                        <Td><Pill tone={e.verified ? "good" : "warn"}>{e.verified ? "VERIFIED" : "INFERRED"}</Pill></Td>
                        <Td className="max-w-sm text-xs text-brand-600">{e.evidence}</Td>
                      </Tr>
                    );
                  })}
                </tbody>
              </Table>
            </QueryState>
          </Panel>
        </div>
      )}

      {/* ── SUB-TAB 9: GROWTH AUTOPILOT & INTERNAL COST DASHBOARD (ENGINE 15 + SECTION 25) ── */}
      {subTab === "autopilot-costs" && (
        <div className="space-y-4">
          {actionNotice ? <StatusNote>{actionNotice}</StatusNote> : null}
          {costDashboard.data?.usage && (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Kpi domain="search"
                label="Monthly API Spend"
                value={`$${costDashboard.data.usage.totalCostUsd.toFixed(2)}`}
                sub={`Budget cap: $${costDashboard.data.usage.monthlyBudgetUsd.toFixed(2)}`}
              />
              <Kpi domain="search"
                label="Cache Hit Rate"
                value={`${costDashboard.data.usage.cacheHitRate}%`}
                sub={`${costDashboard.data.usage.cacheHits} of ${costDashboard.data.usage.totalRequests} requests`}
              />
              <Kpi domain="search"
                label="API Rows Consumed"
                value={String(costDashboard.data.usage.rowsReturned)}
                sub="Current calendar month (UTC)"
              />
              <Kpi domain="search"
                label="Provider Balance"
                value={
                  costDashboard.data.providerBalance?.balanceUsd != null
                    ? `$${costDashboard.data.providerBalance.balanceUsd.toFixed(2)}`
                    : "—"
                }
                sub={costDashboard.data.providerConfigured ? "DataForSEO connected" : "Provider not configured"}
              />
            </div>
          )}

          <Panel
            title="Backlink Growth Autopilot Settings"
            subtitle="Configure recurring verification and discovery cadences. External outreach and website code changes always require explicit human approval."
            padded
          >
            <QueryState isLoading={autopilot.isLoading} error={autopilot.error} isEmpty={!autopilot.data}>
              {autopilot.data && (
                <div className="space-y-3 text-xs">
                  <div className="grid gap-3 sm:grid-cols-2">
                    {[
                      { key: "dailyVerificationEnabled", label: "Daily: Priority backlink & destination health checks" },
                      { key: "weeklyCompetitorRefreshEnabled", label: "Weekly: Competitor link-gap & opportunity discovery" },
                      { key: "tenDayRecommendationRefreshEnabled", label: "Every 10 days: AI recommendation & priority refresh" },
                      { key: "monthlyImpactReportEnabled", label: "Monthly: Impact report & API cost review" },
                    ].map((row) => (
                      <label
                        key={row.key}
                        className="flex items-center justify-between gap-3 rounded-xl border border-brand-200/80 bg-surface-1 p-3 cursor-pointer"
                      >
                        <span className="font-medium text-brand-900">{row.label}</span>
                        <input
                          type="checkbox"
                          checked={Boolean(autopilot.data[row.key])}
                          disabled={autopilotMutation.isPending}
                          onChange={(e) => autopilotMutation.mutate({ [row.key]: e.target.checked })}
                          className="h-4 w-4 accent-primary-600"
                        />
                      </label>
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-2 pt-1">
                    <Pill tone="good">Human approval enforced for all outreach</Pill>
                    <Pill tone="good">Human approval enforced for all Fix Engine PRs</Pill>
                    <Pill tone="info">Max daily verifications: {autopilot.data.maxDailyVerifications}</Pill>
                  </div>
                </div>
              )}
            </QueryState>
          </Panel>

          <Panel title="API Usage by Endpoint (Current Month)" subtitle="Per-endpoint DataForSEO spend, rows returned, and cache hits.">
            <QueryState
              isLoading={costDashboard.isLoading}
              error={costDashboard.error}
              isEmpty={!costDashboard.data?.usage?.byEndpoint?.length}
              emptyTitle="No paid backlink API calls recorded this month"
              emptyBody="When DataForSEO syncs run, every request and its exact cost are logged here."
            >
              <Table>
                <thead>
                  <tr>
                    <Th>Endpoint</Th>
                    <Th align="right">Requests</Th>
                    <Th align="right">Cache Hits</Th>
                    <Th align="right">Rows</Th>
                    <Th align="right">Cost (USD)</Th>
                  </tr>
                </thead>
                <tbody>
                  {(costDashboard.data?.usage?.byEndpoint || []).map((row: any) => (
                    <Tr key={row.endpoint}>
                      <Td className="font-mono text-xs font-semibold text-brand-950">{row.endpoint}</Td>
                      <Td align="right" className="font-mono text-xs">{row.requests}</Td>
                      <Td align="right" className="font-mono text-xs">{row.cacheHits}</Td>
                      <Td align="right" className="font-mono text-xs">{row.rowsReturned}</Td>
                      <Td align="right" className="font-mono text-xs">${row.costUsd.toFixed(4)}</Td>
                    </Tr>
                  ))}
                </tbody>
              </Table>
            </QueryState>
          </Panel>
        </div>
      )}
    </div>
  );
}
