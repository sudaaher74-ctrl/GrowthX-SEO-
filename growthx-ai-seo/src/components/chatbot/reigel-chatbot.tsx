"use client";

import { useState, useMemo, useRef, useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowRight, ArrowUp, Check, ExternalLink, Loader2, MessageSquare, Sparkles, X } from "lucide-react";
import {
  api,
  ApiError,
  type WorkspaceDiagnosisAction,
  type WorkspaceDiagnosisResponse,
} from "@/lib/api-client";
import { stagingEngine } from "@/lib/staging-engine";
import { useWorkspace, usePeriodDays } from "@/hooks/use-growthx";
import { cn } from "@/lib/utils";

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  isError?: boolean;
  diagnosis?: WorkspaceDiagnosisResponse;
}

const SOURCE_LABELS: Record<string, string> = {
  GSC: "Search Console",
  GA4: "GA4",
  WEBSITE_AUDIT: "Website Audit",
  COMPETITOR: "Competitors",
  AI_VISIBILITY: "AI Visibility",
  BACKLINKS: "Backlinks",
  LOCAL_SEO: "Local & Maps",
  BUSINESS_PROFILE: "Profile",
  ACTION_PLAN: "Action Plan",
  MAPS: "Maps",
};

const STATE_LABELS: Record<string, string> = {
  CONNECTED_WITH_DATA: "Connected",
  CONNECTED_ZERO_RESULTS: "0 rows",
  CONNECTED_REPORT_EMPTY: "Report empty",
  CONNECTED_LOADING: "Syncing",
  DISCONNECTED: "Disconnected",
  ERROR: "Read error",
  NOT_CONFIGURED: "Needs setup",
  NOT_MEASURED: "Not checked",
  STALE_OR_PARTIAL: "Partial / stale",
};

function formatChatText(raw: string): string {
  return raw
    .replace(/^#{1,6}\s*/gm, "")
    .replace(/^\s*[-*]\s+/gm, "• ")
    .replace(/`([^`]+)`/g, "$1")
    .trim();
}

const LINK_OR_ROUTE_SPLIT_RE =
  /(https?:\/\/[^\s)>,;]+|\/(?:fix-engine|ai-visibility|organic-search|traffic|website|competitor-intelligence|backlinks|local-seo)(?:\?[a-zA-Z0-9_=&%.-]+)?)/g;

function renderInlineLinks(text: string, onNavigate: () => void) {
  const parts = text.split(LINK_OR_ROUTE_SPLIT_RE);
  return parts.map((part, i) => {
    if (i % 2 === 1) {
      const cleaned = part.replace(/[.:!?]+$/, "");
      const trailing = part.slice(cleaned.length);
      if (/^https?:\/\//i.test(cleaned)) {
        return (
          <span key={i}>
            <a
              href={cleaned}
              target="_blank"
              rel="noopener noreferrer"
              className="underline decoration-brand-400 underline-offset-2 hover:text-brand-950 break-all"
            >
              {cleaned}
            </a>
            {trailing}
          </span>
        );
      }
      if (cleaned.startsWith("/")) {
        const label = cleaned.startsWith("/fix-engine?tab=improvement&findingId=")
          ? "Open Action Plan item"
          : cleaned;
        return (
          <span key={i}>
            <Link
              href={cleaned}
              onClick={onNavigate}
              className="inline-flex items-center gap-0.5 underline decoration-brand-400 underline-offset-2 font-medium text-brand-900 hover:text-brand-950"
            >
              {label}
            </Link>
            {trailing}
          </span>
        );
      }
    }
    return part.replace(/\*\*/g, "");
  });
}

function renderTextWithLinks(text: string, onNavigate: () => void) {
  const lines = text.split("\n");
  return lines.map((line, idx) => {
    const labelMatch = line.match(/^\*\*(Status|Why|Next action|Measure|Uncertainty):\*\*\s*(.*)$/i);
    return (
      <span key={idx}>
        {labelMatch ? (
          <>
            <strong className="font-semibold text-brand-950">{labelMatch[1]}:</strong>{" "}
            {renderInlineLinks(labelMatch[2], onNavigate)}
          </>
        ) : (
          renderInlineLinks(line, onNavigate)
        )}
        {idx < lines.length - 1 ? "\n" : ""}
      </span>
    );
  });
}

function effortToHours(effort: WorkspaceDiagnosisAction["effort"]): number {
  if (effort === "LOW") return 1;
  if (effort === "HIGH") return 4;
  return 2;
}

function fallbackFormatDiagnosis(diag: WorkspaceDiagnosisResponse): string {
  const sa = diag.structuredAnswer;
  if (sa?.status && !diag.constraints?.numbersOnly) {
    const lines: string[] = [`**Status:** ${sa.status}`];
    if (sa.why) lines.push(`**Why:** ${sa.why}`);
    if (!diag.constraints?.noRecommendations) {
      if (sa.nextAction) lines.push(`**Next action:** ${sa.nextAction}`);
      if (sa.measure) lines.push(`**Measure:** ${sa.measure}`);
    }
    if (sa.uncertainty) lines.push(`**Uncertainty:** ${sa.uncertainty}`);
    return lines.join("\n");
  }
  const direct = diag.directAnswer.trim();
  const directLower = direct.toLowerCase();
  const sections: string[] = [direct];
  const bullets = (diag.diagnosis.measured ?? [])
    .filter((m) => m.trim().length > 0 && !directLower.includes(m.trim().toLowerCase()))
    .slice(0, 3);
  if (bullets.length > 0) {
    sections.push(bullets.map((m) => `• ${m}`).join("\n"));
  }
  if (!diag.constraints?.noRecommendations && !diag.constraints?.numbersOnly && diag.actions.length > 0) {
    const shown = diag.actions.slice(0, diag.constraints?.maxActions ?? 1);
    const a = shown[0];
    sections.push(`**Next action:** ${a.title} (${a.actionPlanDeepLink || a.target})`);
    sections.push(`**Measure:** ${a.metricToMonitor}`);
  }
  if (!diag.constraints?.numbersOnly) {
    const caveat = [...(diag.diagnosis.needsVerification ?? []), ...(diag.unknowns ?? [])].find(
      (u) => u.trim().length > 0 && !directLower.includes(u.trim().toLowerCase()),
    );
    if (caveat) sections.push(`**Uncertainty:** ${caveat}`);
  }
  return sections.join("\n");
}

function extractErrorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    const body = err.body as { message?: string | string[] } | null | undefined;
    if (Array.isArray(body?.message) && body.message.length > 0) {
      return String(body.message[0]);
    }
    if (typeof body?.message === "string" && body.message.trim().length > 0) {
      return body.message.trim();
    }
    if (err.status === 401) {
      return "Your session expired. Please refresh and sign in again to inspect workspace data.";
    }
    if (err.status === 403) {
      return "You do not have permission to inspect this workspace.";
    }
    if (err.message) return err.message;
  }
  if (err instanceof Error && err.message.trim().length > 0) {
    return err.message.trim();
  }
  return "Reigel could not complete the workspace diagnosis right now. Please try again.";
}

export function ReigelChatbot() {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [stagedKeys, setStagedKeys] = useState<Record<string, boolean>>({});
  const endRef = useRef<HTMLDivElement>(null);

  const { projectId, projects } = useWorkspace();
  const periodDays = usePeriodDays();
  const pathname = usePathname();
  const activeRange: 7 | 28 | 90 = periodDays === 7 || periodDays === 90 ? periodDays : 28;

  const project = useMemo(
    () => projects.find((p) => p.id === projectId) ?? projects[0] ?? null,
    [projects, projectId],
  );
  const domain = project?.name || "your business";
  const brandName = domain.replace(/^www\./, "").split(".")[0] || "there";

  // Clear conversation context when switching workspaces so one site's answers
  // and history can never bleed into another site's diagnosis.
  useEffect(() => {
    setMessages([]);
    setStagedKeys({});
  }, [projectId]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, open, loading]);

  const handleStageAction = (msgId: string, action: WorkspaceDiagnosisAction, idx: number, diag: WorkspaceDiagnosisResponse) => {
    if (!projectId) return;
    const key = `${msgId}-${idx}`;
    const evidenceSummary = diag.evidence
      .slice(0, 4)
      .map((e) => `${e.source}: ${e.metricLabel} = ${e.value} (${e.dateRange})`)
      .join(" | ");

    stagingEngine.stage(projectId, {
      title: action.title,
      category: diag.category.replace(/_/g, " "),
      source: "BUSINESS_MARKETING_SIGNAL",
      priority: action.priority,
      impact: action.metricToMonitor,
      effortHours: effortToHours(action.effort),
      deliverable: `${action.reason} Target: ${action.target}. Monitor: ${action.metricToMonitor}.`,
      evidence: evidenceSummary || undefined,
      affectedUrl: action.target.startsWith("/") || action.target.startsWith("http") ? action.target : undefined,
    });
    setStagedKeys((prev) => ({ ...prev, [key]: true }));
  };

  const handleSend = async (text?: string) => {
    const query = (text ?? input).trim();
    if (!query || loading) return;

    const userMsg: ChatMessage = { id: `u-${Date.now()}`, role: "user", text: query };
    const recentHistory = messages
      .filter((m) => !m.isError)
      .slice(-6)
      .map((m) => ({ role: m.role, text: m.text.slice(0, 1200) }));

    setMessages((prev) => [...prev, userMsg]);
    if (!text) setInput("");

    if (!projectId) {
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now() + 1}`,
          role: "assistant",
          isError: true,
          text: "Select a website workspace first so Reigel can read its live Search Console, GA4, audit, competitor, and AI visibility data.",
        },
      ]);
      return;
    }

    setLoading(true);
    try {
      const sp = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null;
      const pageContext = {
        currentRoute: pathname || undefined,
        activePageUrl: sp?.get("url") || sp?.get("page") || undefined,
        activeTab: sp?.get("tab") || undefined,
        activeEntity: sp?.get("query") || sp?.get("findingId") || undefined,
      };
      // Server reads authoritative workspace-scoped connection states and reports directly.
      // Never fall back silently to legacy audit-only chat or client-side approximations.
      const diag = await api.runDiagnosis(projectId, {
        question: query,
        rangeDays: activeRange,
        history: recentHistory.length > 0 ? recentHistory : undefined,
        context: pageContext,
      });

      const bodyText = diag.formattedText?.trim() || fallbackFormatDiagnosis(diag);
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now() + 1}`,
          role: "assistant",
          text: formatChatText(bodyText),
          diagnosis: diag,
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now() + 1}`,
          role: "assistant",
          isError: true,
          text: extractErrorMessage(err),
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const starters = [
    `What is holding ${domain}'s growth back right now?`,
    "Which landing pages have visits but no recorded key events?",
    "Why do I have impressions but few clicks?",
    "How is my AI Visibility performing against competitors?",
  ];

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Open Reigel Chatbot"
        className="fixed bottom-5 right-5 z-40 inline-flex items-center gap-2 rounded-full bg-brand-950 px-4 py-3 text-xs font-bold text-white shadow-lg hover:bg-brand-800 transition cursor-pointer"
      >
        <MessageSquare size={16} />
        <span>Ask Reigel</span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Reigel AI Business Diagnosis Assistant"
          className="fixed inset-0 z-50 flex flex-col bg-surface-1 animate-in fade-in duration-150"
        >
          <div className="flex items-center justify-between border-b border-brand-200/70 px-6 py-4">
            <div className="flex items-center gap-2.5">
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-950 text-white">
                <Sparkles size={14} />
              </span>
              <span className="text-sm font-bold text-brand-950">Reigel AI</span>
              <span className="rounded-full bg-surface-2 border border-brand-200 px-2.5 py-0.5 font-mono text-[11px] text-brand-600">
                {domain}
              </span>
              <span className="hidden sm:inline-flex rounded-full bg-surface-2 border border-brand-200 px-2 py-0.5 font-mono text-[10px] text-brand-500">
                {activeRange}d
              </span>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close chatbot"
              className="inline-flex items-center gap-1.5 rounded-xl border border-brand-200 bg-surface-2 px-3 py-1.5 text-xs font-semibold text-brand-700 hover:bg-brand-100 hover:text-brand-950 cursor-pointer"
            >
              <X size={14} />
              <span>Close</span>
            </button>
          </div>

          <div className="flex-1 overflow-y-auto px-4 py-8">
            <div className="mx-auto w-full max-w-3xl space-y-4">
              {messages.length === 0 ? (
                <div className="py-16 text-center space-y-6">
                  <h2 className="text-3xl font-extrabold tracking-tight text-brand-950 sm:text-5xl">
                    Hi {brandName}, how can I help you?
                  </h2>
                  <p className="text-sm text-brand-500 max-w-lg mx-auto">
                    Ask anything about your search visibility, traffic, conversions, competitors, AI visibility, or website audit.
                  </p>
                  <div className="flex flex-wrap justify-center gap-2.5 pt-2">
                    {starters.map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => handleSend(s)}
                        className="rounded-xl border border-brand-200 bg-surface-2/70 px-3.5 py-2 text-xs font-medium text-brand-800 hover:bg-brand-100 transition cursor-pointer"
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                messages.map((m, idx) => (
                  <div key={m.id} className="space-y-2">
                    <div
                      className={cn(
                        "rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-line",
                        m.role === "user"
                          ? "ml-auto max-w-[80%] bg-brand-950 text-white font-medium"
                          : "mr-auto max-w-[92%] border border-brand-200 bg-surface-2/70 text-brand-900",
                      )}
                    >
                      {m.role === "assistant" ? renderTextWithLinks(m.text, () => setOpen(false)) : m.text}
                    </div>

                    {m.role === "assistant" && m.diagnosis && (
                      <details className="mr-auto max-w-[92%] rounded-xl border border-brand-200 bg-surface-1 px-3.5 py-2.5 text-xs">
                        <summary className="cursor-pointer font-semibold text-brand-700 hover:text-brand-950">
                          View diagnosis ({m.diagnosis.evidence.length} evidence records · {m.diagnosis.rangeDays}d)
                        </summary>
                        <div className="mt-3 space-y-3 border-t border-brand-200/60 pt-3 text-[11.5px] text-brand-700">
                          {m.diagnosis.scope && (
                            <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-brand-200/70 bg-surface-2/40 px-2.5 py-1.5 text-[10.5px]">
                              <span className="font-bold uppercase tracking-wider text-brand-500">Scope:</span>
                              {m.diagnosis.scope.productOrService && (
                                <span className="rounded bg-surface-1 border border-brand-200 px-1.5 py-0.5 font-medium text-brand-900">
                                  Product: {m.diagnosis.scope.productOrService}
                                </span>
                              )}
                              {m.diagnosis.scope.location && (
                                <span className="rounded bg-surface-1 border border-brand-200 px-1.5 py-0.5 font-medium text-brand-900">
                                  Location: {m.diagnosis.scope.location}
                                </span>
                              )}
                              {m.diagnosis.scope.searchEngineOrAiModel && (
                                <span className="rounded bg-surface-1 border border-brand-200 px-1.5 py-0.5 font-medium text-brand-900">
                                  Surface: {m.diagnosis.scope.searchEngineOrAiModel}
                                </span>
                              )}
                              <span className="rounded bg-surface-1 border border-brand-200 px-1.5 py-0.5 font-medium text-brand-900">
                                Outcome: {m.diagnosis.scope.requestedOutcome}
                              </span>
                            </div>
                          )}
                          {m.diagnosis.matchedAiResponses && m.diagnosis.matchedAiResponses.length > 0 && (
                            <div className="space-y-1.5">
                              <div className="text-[10px] font-bold uppercase tracking-wider text-brand-500">
                                Saved AI prompt &amp; captured answer
                              </div>
                              <div className="space-y-2">
                                {m.diagnosis.matchedAiResponses.map((aiResp) => (
                                  <div
                                    key={aiResp.id}
                                    className="rounded-lg border border-brand-200/70 bg-surface-2/50 p-2.5 space-y-1.5"
                                  >
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <span className="font-semibold text-brand-950">
                                        {aiResp.provider} ({aiResp.scanDate?.slice(0, 10) || "latest"}) — &ldquo;{aiResp.prompt}&rdquo;
                                      </span>
                                      <div className="flex flex-wrap gap-1">
                                        <span className="rounded-full border border-brand-200 bg-surface-1 px-2 py-0.5 text-[10px] font-semibold text-brand-800">
                                          {aiResp.cited ? "CITED" : "NOT CITED"}
                                        </span>
                                        <span className="rounded-full border border-brand-200 bg-surface-1 px-2 py-0.5 text-[10px] font-semibold text-brand-800">
                                          {aiResp.mentioned ? "MENTIONED" : "NOT MENTIONED"}
                                        </span>
                                        <span className="rounded-full border border-brand-200 bg-surface-1 px-2 py-0.5 text-[10px] font-semibold text-brand-800">
                                          {aiResp.recommended ? "RECOMMENDED" : "NOT RECOMMENDED"}
                                        </span>
                                      </div>
                                    </div>
                                    {aiResp.ownCitedUrls.length > 0 && (
                                      <div className="text-[11px] text-brand-700 break-all">
                                        Own cited URL: {aiResp.ownCitedUrls.join(", ")}
                                      </div>
                                    )}
                                    {aiResp.competitorsInAnswer.length > 0 && (
                                      <div className="text-[11px] text-brand-600">
                                        Competitors in answer: {aiResp.competitorsInAnswer.join(", ")}
                                      </div>
                                    )}
                                    {aiResp.narrativeText && (
                                      <p className="text-[11px] text-brand-600 leading-relaxed whitespace-pre-line border-t border-brand-200/50 pt-1.5">
                                        {aiResp.narrativeText.slice(0, 600)}
                                        {aiResp.narrativeText.length > 600 ? "…" : ""}
                                      </p>
                                    )}
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}

                          {m.diagnosis.pageComparisons && m.diagnosis.pageComparisons.length > 0 && (
                            <div className="space-y-1.5">
                              <div className="text-[10px] font-bold uppercase tracking-wider text-brand-500">
                                Observed page signals
                              </div>
                              <div className="space-y-1">
                                {m.diagnosis.pageComparisons.map((pc) => (
                                  <div
                                    key={`${pc.side}-${pc.url}`}
                                    className="rounded-lg border border-brand-200/60 bg-surface-2/40 px-2.5 py-1.5 space-y-0.5"
                                  >
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <a
                                        href={pc.url}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="font-semibold text-brand-900 underline decoration-brand-300 underline-offset-2 break-all"
                                      >
                                        [{pc.side === "own" ? "Own" : "Rival"}] {pc.url}
                                      </a>
                                      <span className="font-mono text-[10.5px] text-brand-500">
                                        HTTP {pc.statusCode} · {pc.wordCount}w{pc.crawlDate ? ` · ${pc.crawlDate}` : ""}
                                      </span>
                                    </div>
                                    {(pc.deliveryWindows.length > 0 || pc.availabilitySignals.length > 0 || pc.prices.length > 0) && (
                                      <div className="text-[10.5px] text-brand-600">
                                        {pc.deliveryWindows.length > 0
                                          ? `Delivery timing${pc.hasConflictingDeliveryTimes ? " (conflict)" : ""}: ${pc.deliveryWindows.join(" vs ")}`
                                          : ""}
                                        {pc.availabilitySignals.length > 0
                                          ? `${pc.deliveryWindows.length > 0 ? " · " : ""}Availability: ${pc.availabilitySignals.join(", ")}`
                                          : ""}
                                        {pc.prices.length > 0
                                          ? `${pc.deliveryWindows.length > 0 || pc.availabilitySignals.length > 0 ? " · " : ""}Prices: ${pc.prices.slice(0, 3).join(", ")}`
                                          : ""}
                                      </div>
                                    )}
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}

                          {((m.diagnosis.matchedActionPlanItems && m.diagnosis.matchedActionPlanItems.length > 0) ||
                            (m.diagnosis.rejectedActionPlanItems && m.diagnosis.rejectedActionPlanItems.length > 0)) && (
                            <div className="space-y-1.5">
                              <div className="text-[10px] font-bold uppercase tracking-wider text-brand-500">
                                Action Plan match check
                              </div>
                              <div className="space-y-1">
                                {(m.diagnosis.matchedActionPlanItems ?? []).map((item) => (
                                  <div
                                    key={item.id}
                                    className="flex items-center justify-between gap-2 rounded-lg border border-brand-200/70 bg-surface-2/40 px-2.5 py-1.5"
                                  >
                                    <div className="min-w-0">
                                      <div className="font-semibold text-brand-900 truncate">
                                        [{item.priority}] {item.title}
                                      </div>
                                      <div className="text-[10.5px] text-brand-500">
                                        {item.source} · {item.lifecycle}
                                      </div>
                                    </div>
                                    <Link
                                      href={item.deepLink}
                                      onClick={() => setOpen(false)}
                                      className="inline-flex shrink-0 items-center gap-1 rounded-full border border-brand-200 bg-surface-1 px-2.5 py-1 text-[10.5px] font-semibold text-brand-800 hover:bg-brand-100"
                                    >
                                      <span>Open</span>
                                      <ExternalLink size={10} />
                                    </Link>
                                  </div>
                                ))}
                                {(m.diagnosis.rejectedActionPlanItems ?? []).map((item) => (
                                  <div
                                    key={item.id}
                                    className="rounded-lg border border-brand-200/50 bg-surface-1 px-2.5 py-1.5 text-[10.5px] text-brand-500"
                                  >
                                    Skipped unrelated Action Plan item: &ldquo;{item.title}&rdquo; ({item.conflictReason})
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                          {m.diagnosis.sourceStatuses && m.diagnosis.sourceStatuses.length > 0 && (
                            <div className="space-y-1.5">
                              <div className="text-[10px] font-bold uppercase tracking-wider text-brand-500">
                                Sources checked
                              </div>
                              <div className="flex flex-wrap gap-1.5">
                                {m.diagnosis.sourceStatuses.map((ss) => (
                                  <span
                                    key={ss.source}
                                    title={ss.note ?? ss.state}
                                    className="inline-flex items-center gap-1 rounded-full border border-brand-200 bg-surface-2 px-2.5 py-0.5 text-[11px] font-medium text-brand-800"
                                  >
                                    <span>{SOURCE_LABELS[ss.source] || ss.source}</span>
                                    <span className="text-brand-400">·</span>
                                    <span className="text-brand-600">{STATE_LABELS[ss.state] || ss.state}</span>
                                  </span>
                                ))}
                              </div>
                            </div>
                          )}

                          {m.diagnosis.investigationSteps && m.diagnosis.investigationSteps.length > 0 && (
                            <div className="space-y-1">
                              <div className="text-[10px] font-bold uppercase tracking-wider text-brand-500">
                                Investigation steps
                              </div>
                              <ul className="space-y-0.5 text-brand-600">
                                {m.diagnosis.investigationSteps.map((step, sIdx) => (
                                  <li key={sIdx}>• {step}</li>
                                ))}
                              </ul>
                            </div>
                          )}

                          {m.diagnosis.evidence.length > 0 && (
                            <div className="space-y-1.5">
                              <div className="text-[10px] font-bold uppercase tracking-wider text-brand-500">
                                Supporting evidence
                              </div>
                              <div className="space-y-1">
                                {m.diagnosis.evidence.map((ev) => (
                                  <div
                                    key={ev.id}
                                    className="rounded-lg border border-brand-200/60 bg-surface-2/40 px-2.5 py-1.5 space-y-0.5"
                                  >
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <div className="flex items-center gap-1.5 min-w-0">
                                        <span className="font-semibold text-brand-900 truncate">
                                          {SOURCE_LABELS[ev.source] || ev.source}: {ev.metricLabel}
                                        </span>
                                        {ev.metric_scope && (
                                          <span className="rounded bg-surface-1 border border-brand-200/80 px-1.5 py-0.25 text-[9.5px] font-mono text-brand-500">
                                            {ev.metric_scope}
                                          </span>
                                        )}
                                        {ev.reportPath && (
                                          <Link
                                            href={ev.reportPath}
                                            onClick={() => setOpen(false)}
                                            className="inline-flex shrink-0 items-center text-brand-500 hover:text-brand-950"
                                            title={`Open ${ev.reportPath}`}
                                          >
                                            <ExternalLink size={11} />
                                          </Link>
                                        )}
                                      </div>
                                      <span className="font-mono text-[11px] text-brand-600">
                                        {ev.value} ({ev.dateRange})
                                      </span>
                                    </div>
                                    {ev.caveat && (
                                      <div className="text-[10.5px] text-brand-500">{ev.caveat}</div>
                                    )}
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}

                          {m.diagnosis.unknowns && m.diagnosis.unknowns.length > 0 && (
                            <div className="space-y-1">
                              <div className="text-[10px] font-bold uppercase tracking-wider text-brand-500">
                                Coverage limits &amp; unknowns
                              </div>
                              <ul className="space-y-0.5 text-brand-600">
                                {m.diagnosis.unknowns.map((u, uIdx) => (
                                  <li key={uIdx}>• {u}</li>
                                ))}
                              </ul>
                            </div>
                          )}

                          {m.diagnosis.actions.length > 0 && (
                            <div className="space-y-1.5">
                              <div className="text-[10px] font-bold uppercase tracking-wider text-brand-500">
                                {m.diagnosis.constraints?.maxActions === 1 ? "Single priority" : "Recommended actions"}
                              </div>
                              <div className="space-y-1.5">
                                {m.diagnosis.actions.map((action, aIdx) => {
                                  const key = `${m.id}-${aIdx}`;
                                  const isStaged = Boolean(stagedKeys[key]);
                                  return (
                                    <div
                                      key={key}
                                      className="flex items-start justify-between gap-3 rounded-lg border border-brand-200/60 bg-surface-2/40 px-2.5 py-2"
                                    >
                                      <div className="space-y-0.5 min-w-0">
                                        <div className="font-semibold text-brand-900">
                                          [{action.priority}] {action.title}
                                        </div>
                                        <div className="text-brand-600">
                                          Target: {action.target} · Monitor: {action.metricToMonitor}
                                        </div>
                                      </div>
                                      <button
                                        type="button"
                                        disabled={isStaged}
                                        onClick={() => handleStageAction(m.id, action, aIdx, m.diagnosis!)}
                                        className="inline-flex shrink-0 items-center gap-1 rounded-full border border-brand-200 bg-surface-1 px-2.5 py-1 text-[10.5px] font-semibold text-brand-800 hover:bg-brand-100 disabled:opacity-60 cursor-pointer"
                                      >
                                        {isStaged ? (
                                          <>
                                            <Check size={11} />
                                            <span>Staged</span>
                                          </>
                                        ) : (
                                          <span>Stage</span>
                                        )}
                                      </button>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          )}
                        </div>
                      </details>
                    )}

                    {m.role === "assistant" && !m.isError && idx === messages.length - 1 && !loading && !m.diagnosis?.constraints?.noRecommendations && (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {m.diagnosis && m.diagnosis.actions.length > 0 && (
                          <Link
                            href={
                              m.diagnosis.actions[0]?.actionPlanDeepLink ||
                              m.diagnosis.matchedActionPlanItems?.[0]?.deepLink ||
                              "/fix-engine"
                            }
                            onClick={() => setOpen(false)}
                            className="inline-flex items-center gap-1 rounded-full bg-brand-950 px-3 py-1 text-[11px] font-bold text-white hover:bg-brand-800 transition"
                          >
                            <span>
                              {m.diagnosis.actions[0]?.isExistingPlanItem ? "Open matching Action Plan item" : "Open Action Plan"}
                            </span>
                            <ArrowRight size={11} />
                          </Link>
                        )}
                        {starters.slice(0, 2).map((s) => (
                          <button
                            key={s}
                            type="button"
                            onClick={() => handleSend(s)}
                            className="rounded-full border border-brand-200 bg-surface-2 px-3 py-1 text-[11px] font-medium text-brand-700 hover:bg-brand-100 transition cursor-pointer"
                          >
                            {s}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ))
              )}

              {loading && (
                <div className="mr-auto inline-flex items-center gap-2 rounded-2xl border border-brand-200 bg-surface-2/70 px-4 py-3 text-xs font-medium text-brand-600">
                  <Loader2 size={14} className="animate-spin text-primary-600" />
                  <span>Inspecting live {domain} data ({activeRange}d)…</span>
                </div>
              )}
              <div ref={endRef} />
            </div>
          </div>

          <div className="border-t border-brand-200/70 bg-surface-1 px-4 py-4">
            <div className="mx-auto w-full max-w-3xl">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleSend();
                }}
                className="flex items-center gap-2 rounded-2xl border border-brand-200 bg-surface-2/60 px-4 py-2.5 shadow-sm"
              >
                <input
                  type="text"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder={`Ask about ${brandName}...`}
                  style={{ outline: "none", boxShadow: "none" }}
                  className="flex-1 border-0 bg-transparent text-sm text-brand-950 placeholder:text-brand-400 outline-none focus:outline-none focus-visible:outline-none focus:ring-0"
                />
                <button
                  type="submit"
                  disabled={!input.trim() || loading}
                  aria-label="Send message"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-950 text-white disabled:opacity-40 hover:bg-brand-800 transition cursor-pointer"
                >
                  <ArrowUp size={15} />
                </button>
              </form>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
