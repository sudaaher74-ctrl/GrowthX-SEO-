"use client";

import { useState, useMemo, useRef, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowUp, MessageSquare, Sparkles, X } from "lucide-react";
import { api } from "@/lib/api-client";
import { useWorkspace, useLatestCrawl, useVisibility, useIssueGroups } from "@/hooks/use-growthx";
import { useGscSummary, useGscQueries } from "@/hooks/use-google";
import { cn } from "@/lib/utils";

type TabScope = "all" | "audit" | "search" | "traffic" | "competitors" | "ai";

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
}

const TABS: { id: TabScope; label: string }[] = [
  { id: "all", label: "All Tabs" },
  { id: "audit", label: "Website Audit" },
  { id: "search", label: "Organic Search" },
  { id: "traffic", label: "Traffic" },
  { id: "competitors", label: "Competitors" },
  { id: "ai", label: "AI Visibility" },
];

export function ReigelChatbot() {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [scope, setScope] = useState<TabScope>("all");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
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

  const handleSend = (text?: string) => {
    const query = (text ?? input).trim();
    if (!query) return;
    const userMsg: ChatMessage = { id: `u-${Date.now()}`, role: "user", text: query };
    const botMsg: ChatMessage = { id: `a-${Date.now() + 1}`, role: "assistant", text: buildAnswer(query) };
    setMessages((prev) => [...prev, userMsg, botMsg]);
    if (!text) setInput("");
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

      {/* Dia-style Minimalist Chatbot Modal */}
      {open && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 backdrop-blur-xs p-4 animate-in fade-in duration-150"
          onClick={(e) => {
            if (e.target === e.currentTarget) setOpen(false);
          }}
        >
          <div className="relative flex w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-brand-200 bg-surface-1 shadow-2xl max-h-[82vh]">
            {/* Top Bar */}
            <div className="flex items-center justify-between border-b border-brand-200/70 px-6 py-4">
              <div className="flex items-center gap-2">
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-brand-950 text-white">
                  <Sparkles size={13} />
                </span>
                <span className="text-xs font-bold text-brand-950">Reigel AI</span>
                <span className="rounded-full bg-surface-2 border border-brand-200 px-2 py-0.5 font-mono text-[10px] text-brand-600">
                  {domain}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close chatbot"
                className="rounded-lg p-1.5 text-brand-400 hover:bg-surface-2 hover:text-brand-900 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>

            {/* Conversation Area */}
            <div className="flex-1 overflow-y-auto px-6 py-6 space-y-4">
              {messages.length === 0 ? (
                <div className="py-6 text-center space-y-5">
                  <h2 className="text-2xl font-extrabold tracking-tight text-brand-950 sm:text-3xl">
                    Hi {brandName}, how can I help you?
                  </h2>
                  <p className="text-xs text-brand-500 max-w-md mx-auto">
                    Ask anything about your Website Audit, Organic Search, Traffic, Competitors, or AI Visibility.
                  </p>
                  <div className="flex flex-wrap justify-center gap-2 pt-2">
                    {starters.map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => handleSend(s)}
                        className="rounded-xl border border-brand-200 bg-surface-2/70 px-3 py-1.5 text-xs font-medium text-brand-800 hover:bg-brand-100 transition cursor-pointer"
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                messages.map((m) => (
                  <div
                    key={m.id}
                    className={cn(
                      "rounded-2xl px-4 py-3 text-xs leading-relaxed whitespace-pre-line",
                      m.role === "user"
                        ? "ml-auto max-w-[80%] bg-brand-950 text-white font-medium"
                        : "mr-auto max-w-[90%] border border-brand-200 bg-surface-2/70 text-brand-900",
                    )}
                  >
                    {m.text}
                  </div>
                ))
              )}
              <div ref={endRef} />
            </div>

            {/* Dia-style Input Box + Tab Context Pills */}
            <div className="border-t border-brand-200/70 bg-surface-1 p-4 space-y-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                {TABS.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setScope(t.id)}
                    className={cn(
                      "rounded-full px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer",
                      scope === t.id
                        ? "bg-brand-950 text-white"
                        : "bg-surface-2 text-brand-600 hover:bg-brand-100",
                    )}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleSend();
                }}
                className="flex items-center gap-2 rounded-2xl border border-brand-200 bg-surface-2/60 px-3.5 py-2 focus-within:border-brand-400"
              >
                <input
                  type="text"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder={`Ask about ${brandName}...`}
                  className="flex-1 bg-transparent text-sm text-brand-950 placeholder:text-brand-400 focus:outline-none"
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
