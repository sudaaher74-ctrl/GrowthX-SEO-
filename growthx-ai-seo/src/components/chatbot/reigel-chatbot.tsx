"use client";

import { useState, useMemo, useRef, useEffect } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, ArrowUp, Loader2, MessageSquare, Sparkles, X } from "lucide-react";
import { api } from "@/lib/api-client";
import { useWorkspace, useLatestCrawl, useVisibility, useIssueGroups } from "@/hooks/use-growthx";
import { useGscSummary, useGscQueries } from "@/hooks/use-google";
import { useGa4Report } from "@/hooks/use-ga4-report";
import { cn } from "@/lib/utils";

type TabScope = "all" | "audit" | "search" | "traffic" | "competitors" | "ai";

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  diagnosis?: {
    evidence: Array<{ id: string; source: string; entity: string; metricLabel: string; value: string; dateRange: string; status: string }>;
    diagnosis: { measured: string[]; likelyExplanations: string[]; needsVerification: string[] };
    actions: Array<{ title: string; target: string; reason: string; metricToMonitor: string; priority: string; effort: string }>;
    unknowns: string[];
  };
}

const TABS: { id: TabScope; label: string }[] = [
  { id: "all", label: "All Tabs" },
  { id: "audit", label: "Website Audit" },
  { id: "search", label: "Organic Search" },
  { id: "traffic", label: "Traffic" },
  { id: "competitors", label: "Competitors" },
  { id: "ai", label: "AI Visibility" },
];

function formatChatText(raw: string): string {
  return raw
    .replace(/\*\*/g, "")
    .replace(/^#{1,6}\s*/gm, "")
    .replace(/^\s*[-*]\s+/gm, "• ")
    .replace(/`([^`]+)`/g, "$1")
    .trim();
}

export function ReigelChatbot() {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [scope, setScope] = useState<TabScope>("all");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  const { projectId, projects } = useWorkspace();
  const project = useMemo(
    () => projects.find((p) => p.id === projectId) ?? projects[0] ?? null,
    [projects, projectId],
  );
  const domain = project?.name || "your business";
  const brandName = domain.replace(/^www\./, "").split(".")[0] || "there";

  const crawl = useLatestCrawl(project?.name ?? null);
  const issues = useIssueGroups(crawl.data?.id ?? null);
  const gscSummary = useGscSummary(projectId);
  const gscQueries = useGscQueries(projectId);
  const visibility = useVisibility(projectId);
  const competitors = useQuery({
    queryKey: ["chatbot-competitors", projectId],
    queryFn: () => api.listCompetitors(projectId!),
    enabled: open && Boolean(projectId),
    retry: false,
  });

  const profileQuery = useQuery({
    queryKey: ["chatbot-profile", projectId],
    queryFn: () => api.getBusinessProfile(projectId!),
    enabled: open && Boolean(projectId),
    retry: false,
  });

  const googleConnectionsQuery = useQuery({
    queryKey: ["google-connections", projectId],
    queryFn: () => api.googleConnections(projectId!),
    enabled: open && Boolean(projectId),
    retry: false,
  });

  const gscPagesQuery = useQuery({
    queryKey: ["chatbot-gsc-pages", projectId],
    queryFn: () => api.gscPages(projectId!, 28, 50),
    enabled: open && Boolean(projectId),
    retry: false,
  });

  const ga4OverviewQuery = useGa4Report(projectId);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, open]);

  const buildAnswer = (question: string): string => {
    const q = question.toLowerCase();
    const health = crawl.data?.healthScore ?? null;
    const issueGroups = issues.data?.groups ?? [];
    const issueCount = issueGroups.length;
    const clicks = gscSummary.query.data?.clicks?.current ?? null;
    const impressions = gscSummary.query.data?.impressions?.current ?? null;
    const cited = visibility.data?.summary?.cited ?? 0;
    const checked = visibility.data?.summary?.checked ?? 0;
    const aiPct = checked > 0 ? Math.round((cited / checked) * 100) : null;
    const compNames = (competitors.data ?? []).map((c) => c.domain).filter(Boolean);
    const areas = profileQuery.data?.serviceAreas ?? [];
    const topQuery = gscQueries.query.data?.[0];

    const parts: string[] = [];

    if (scope === "audit" || q.includes("audit") || q.includes("health") || q.includes("fix") || q.includes("issue")) {
      parts.push(
        health != null
          ? `**Website Audit:** ${domain} has a **${health}/100** health score with **${issueCount} open issue groups**.`
          : `**Website Audit:** Run a Website Audit to measure ${domain}'s technical health.`,
      );
      if (issueGroups.length > 0) {
        const top = issueGroups.slice(0, 3).map((i) => `• ${i.title} (${i.affectedCount ?? 0} pages)`);
        parts.push(`Top priorities:\n${top.join("\n")}`);
      }
    }

    if (scope === "search" || q.includes("click") || q.includes("impression") || q.includes("keyword") || q.includes("search") || q.includes("rank")) {
      parts.push(
        clicks != null && impressions != null
          ? `**Organic Search (28d):** **${clicks.toLocaleString()} clicks** and **${impressions.toLocaleString()} impressions**.${topQuery ? ` Top query: "${topQuery.key}" (${topQuery.clicks} clicks, pos ${topQuery.position?.toFixed(1) ?? "—"}).` : ""}`
          : "**Organic Search:** Connect Google Search Console to see live clicks and impressions.",
      );
    }

    if (scope === "ai" || q.includes("ai") || q.includes("chatgpt") || q.includes("perplexity") || q.includes("gemini") || q.includes("cit")) {
      parts.push(
        aiPct != null
          ? `**AI Visibility:** **${aiPct}% citation rate** (${cited}/${checked} checks across AI assistants).`
          : "**AI Visibility:** Run an AI Visibility scan to measure how often AI assistants recommend your business.",
      );
    }

    if (scope === "competitors" || q.includes("competitor") || q.includes("rival")) {
      parts.push(
        compNames.length > 0
          ? `**Competitors:** Tracking **${compNames.join(", ")}**. Check Competitor Intelligence for content and location gaps.`
          : "**Competitors:** No competitors tracked yet. Add 1–3 rivals in Competitor Intelligence to benchmark gaps.",
      );
    }

    if (q.includes("location") || q.includes("area") || q.includes("city") || areas.length > 0) {
      if (areas.length > 0) {
        parts.push(`**Target Areas:** ${areas.slice(0, 6).join(", ")}.`);
      }
    }

    if (parts.length === 0) {
      parts.push(
        `Here is your live snapshot for **${domain}**:\n` +
          `• **Site Health:** ${health != null ? `${health}/100` : "Not audited"} (${issueCount} issue groups)\n` +
          `• **Google Search (28d):** ${clicks != null ? `${clicks} clicks · ${impressions ?? 0} impressions` : "Not connected"}\n` +
          `• **AI Visibility:** ${aiPct != null ? `${aiPct}% (${cited}/${checked} cited)` : "Not scanned"}\n` +
          `• **Competitors:** ${compNames.length > 0 ? compNames.join(", ") : "None added"}`,
      );
    }

    return parts.join("\n\n");
  };

  const handleSend = async (text?: string) => {
    const query = (text ?? input).trim();
    if (!query || loading) return;
    const userMsg: ChatMessage = { id: `u-${Date.now()}`, role: "user", text: query };
    setMessages((prev) => [...prev, userMsg]);
    if (!text) setInput("");

    if (!projectId) {
      setMessages((prev) => [
        ...prev,
        { id: `a-${Date.now() + 1}`, role: "assistant", text: buildAnswer(query).replace(/\*\*/g, "") },
      ]);
      return;
    }

    setLoading(true);
    try {
      const topQueriesList = (gscQueries.query.data ?? []).slice(0, 10).map((q) => ({
        query: q.key,
        clicks: q.clicks,
        impressions: q.impressions,
        position: q.position,
      }));
      const totalClicksFromQueries = topQueriesList.reduce((acc, q) => acc + (q.clicks ?? 0), 0);
      const totalImprFromQueries = topQueriesList.reduce((acc, q) => acc + (q.impressions ?? 0), 0);
      const clicksVal = gscSummary.query.data?.clicks?.current ?? (topQueriesList.length > 0 ? totalClicksFromQueries : null);
      const imprVal = gscSummary.query.data?.impressions?.current ?? (topQueriesList.length > 0 ? totalImprFromQueries : null);

      const gscProvider = googleConnectionsQuery.data?.providers?.find((p) => p.id === "search_console");
      const ga4Provider = googleConnectionsQuery.data?.providers?.find((p) => p.id === "analytics");
      const ga4Data = ga4OverviewQuery.report.data?.state === "READY" ? ga4OverviewQuery.report.data.data : null;
      const ga4SessionsVal = ga4Data?.totals?.sessions ?? null;
      const ga4KeyEventsVal = ga4Data?.totals?.keyEvents ?? null;
      const ga4LandingPages = (ga4Data?.landingPages ?? []).slice(0, 20).map((lp) => ({
        page: lp.page,
        sessions: lp.sessions,
        keyEvents: lp.keyEvents ?? 0,
      }));

      const context = {
        healthScore: crawl.data?.healthScore ?? null,
        topIssues: (issues.data?.groups ?? []).slice(0, 8).map((g) => ({
          title: g.title,
          severity: g.severity,
          affectedCount: g.affectedCount,
        })),
        gscConnected: Boolean(gscProvider?.status === "CONNECTED" || clicksVal != null || topQueriesList.length > 0),
        gscProperty: gscProvider?.selectedResourceId ?? null,
        gscSummary: {
          clicks: clicksVal,
          impressions: imprVal,
        },
        topQueries: topQueriesList,
        gscPages: (gscPagesQuery.data ?? []).slice(0, 25),
        ga4Connected: Boolean(ga4Provider?.status === "CONNECTED" || ga4SessionsVal != null),
        ga4Property: ga4Provider?.selectedResourceName ?? ga4Provider?.selectedResourceId ?? null,
        ga4Summary: {
          sessions: ga4SessionsVal,
          keyEvents: ga4KeyEventsVal,
        },
        ga4LandingPages,
        aiVisibility: {
          cited: visibility.data?.summary?.cited ?? 0,
          checked: visibility.data?.summary?.checked ?? 0,
        },
        competitors: (competitors.data ?? []).map((c) => c.domain),
        serviceAreas: profileQuery.data?.serviceAreas ?? [],
        offerings: profileQuery.data?.offerings ?? [],
      };
      try {
        const diag = await api.runDiagnosis(projectId, { question: query, context });
        const formatted = [
          diag.directAnswer,
          diag.diagnosis.measured.length ? `Measured Evidence:\n${diag.diagnosis.measured.map((m) => `• ${m}`).join("\n")}` : "",
          diag.diagnosis.likelyExplanations.length ? `Likely Explanations:\n${diag.diagnosis.likelyExplanations.map((l) => `• ${l}`).join("\n")}` : "",
          diag.actions.length ? `Recommended Actions:\n${diag.actions.map((a, i) => `${i + 1}. ${a.title} (${a.target}) — Monitor: ${a.metricToMonitor}`).join("\n")}` : "",
          diag.unknowns.length ? `Still Unknown:\n${diag.unknowns.map((u) => `• ${u}`).join("\n")}` : "",
        ]
          .filter(Boolean)
          .join("\n\n");
        setMessages((prev) => [
          ...prev,
          { id: `a-${Date.now() + 1}`, role: "assistant", text: formatChatText(formatted), diagnosis: diag },
        ]);
      } catch {
        const res = await api.chatWithProject(projectId, { question: query, scope, context });
        setMessages((prev) => [
          ...prev,
          { id: `a-${Date.now() + 1}`, role: "assistant", text: formatChatText(res.answer) },
        ]);
      }
    } catch {
      setMessages((prev) => [
        ...prev,
        { id: `a-${Date.now() + 1}`, role: "assistant", text: formatChatText(buildAnswer(query)) },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const starters = [
    `What should ${brandName} fix first this week?`,
    "How are my Google clicks and impressions?",
    "How is my AI Visibility citation rate?",
    "Which competitors am I tracking?",
  ];

  return (
    <>
      {/* Floating Chatbot Launcher (replaces Voice button) */}
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Open Reigel Chatbot"
        className="fixed bottom-5 right-5 z-40 inline-flex items-center gap-2 rounded-full bg-brand-950 px-4 py-3 text-xs font-bold text-white shadow-lg hover:bg-brand-800 transition cursor-pointer"
      >
        <MessageSquare size={16} />
        <span>Ask Reigel</span>
      </button>

      {/* Dia-style Full-Screen Chatbot UI */}
      {open && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex flex-col bg-surface-1 animate-in fade-in duration-150"
        >
          {/* Top Bar */}
          <div className="flex items-center justify-between border-b border-brand-200/70 px-6 py-4">
            <div className="flex items-center gap-2.5">
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-950 text-white">
                <Sparkles size={14} />
              </span>
              <span className="text-sm font-bold text-brand-950">Reigel AI</span>
              <span className="rounded-full bg-surface-2 border border-brand-200 px-2.5 py-0.5 font-mono text-[11px] text-brand-600">
                {domain}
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

          {/* Centered Full-Screen Conversation Area */}
          <div className="flex-1 overflow-y-auto px-4 py-8">
            <div className="mx-auto w-full max-w-3xl space-y-4">
              {messages.length === 0 ? (
                <div className="py-16 text-center space-y-6">
                  <h2 className="text-3xl font-extrabold tracking-tight text-brand-950 sm:text-5xl">
                    Hi {brandName}, how can I help you?
                  </h2>
                  <p className="text-sm text-brand-500 max-w-lg mx-auto">
                    Ask anything about your Website Audit, Organic Search, Traffic, Competitors, or AI Visibility.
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
                          : "mr-auto max-w-[90%] border border-brand-200 bg-surface-2/70 text-brand-900",
                      )}
                    >
                      {m.text}
                    </div>
                    {m.role === "assistant" && m.diagnosis && (
                      <details className="rounded-xl border border-brand-200 bg-surface-1 px-3.5 py-2 text-xs">
                        <summary className="cursor-pointer font-semibold text-brand-700 hover:text-brand-950">
                          View diagnosis ({m.diagnosis.evidence.length} evidence records)
                        </summary>
                        <div className="mt-2.5 space-y-2 border-t border-brand-200/60 pt-2.5 text-[11.5px] text-brand-700">
                          {m.diagnosis.evidence.map((ev) => (
                            <div key={ev.id} className="flex items-center justify-between gap-2">
                              <span className="font-medium text-brand-900">[{ev.source}] {ev.metricLabel}</span>
                              <span className="font-mono text-brand-600">{ev.value} ({ev.dateRange})</span>
                            </div>
                          ))}
                        </div>
                      </details>
                    )}
                    {m.role === "assistant" && idx === messages.length - 1 && !loading && (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <Link
                          href="/fix-engine"
                          onClick={() => setOpen(false)}
                          className="inline-flex items-center gap-1 rounded-full bg-brand-950 px-3 py-1 text-[11px] font-bold text-white hover:bg-brand-800 transition"
                        >
                          <span>Stage in Action Plan</span>
                          <ArrowRight size={11} />
                        </Link>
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
                  <span>Analyzing {domain} workspace data…</span>
                </div>
              )}
              <div ref={endRef} />
            </div>
          </div>

          {/* Dia-style Bottom Input Box */}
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
                  disabled={!input.trim()}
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
