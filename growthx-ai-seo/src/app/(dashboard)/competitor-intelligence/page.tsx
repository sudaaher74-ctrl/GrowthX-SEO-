"use client";

import { Suspense, useState, useEffect, useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { usePathname, useSearchParams } from "next/navigation";
import Link from "next/link";
import {
  Plus,
  CheckCircle2,
  Crown,
  Swords,
  Layers,
  Loader2,
  Radar,
  Trash2,
  X,
  Home,
  FileText,
  RotateCw,
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  Zap,
} from "lucide-react";
import { useWorkspace, usePortfolio } from "@/hooks/use-growthx";
import { useSubscription, DEFAULT_SUBSCRIPTION_LIMITS } from "@/lib/subscription-engine";
import { api, type TrackedCompetitor } from "@/lib/api-client";
import { ActionButton, Panel, StatusNote, relativeTime } from "@/components/ui/console";
import { BattlegroundTab } from "@/components/competitor/battleground-tab";
import { CompetitorReportTab } from "@/components/competitor/competitor-report-tab";
import { GapsTab } from "@/components/competitor/gaps-tab";
import { RivalRadarTab } from "@/components/competitor/rival-radar-tab";
import { CompetitorSuggestions } from "@/components/competitor/competitor-suggestions";

const TABS = [
  { id: "battleground", label: "Battleground", icon: Swords },
  { id: "gaps", label: "Gaps", icon: Layers },
  { id: "radar", label: "Rival Radar", icon: Radar },
  { id: "report", label: "Full Report", icon: FileText },
];

// Old links (and the previous tab names) still land somewhere sensible.
const LEGACY_TAB_MAP: Record<string, string> = {
  overview: "battleground",
  // Local standing lives on Google Business Profile.
  local: "battleground",
  identify: "battleground",
  competitors: "battleground",
  benchmarks: "battleground",
  website: "battleground",
  reports: "battleground",
  programmatic: "gaps",
  keywords: "gaps",
  content: "gaps",
  intercept: "battleground",
  opportunities: "battleground",
  "counter-moves": "battleground",
  technical: "radar",
  // AI Visibility is switched off for now, and its tab with it.
  "ai-visibility": "battleground",
  "ai-answers": "battleground",
};

/** A crawl job the server has queued or is running. JobStatus is PENDING | RUNNING | COMPLETED | FAILED | CANCELLED. */
function isReading(c: TrackedCompetitor): boolean {
  return c.crawlStatus === "RUNNING" || c.crawlStatus === "PENDING";
}

function competitorLabel(c: TrackedCompetitor): string {
  return c.name?.trim() || c.domain?.trim() || c.label?.trim() || "Competitor";
}

function CrawlStatusStrip({
  competitors,
  onRemove,
  onRecrawl,
}: {
  competitors: TrackedCompetitor[];
  onRemove: (competitor: TrackedCompetitor) => void;
  onRecrawl?: (competitor: TrackedCompetitor) => void;
}) {
  // These used to test for IN_PROGRESS, QUEUED and DONE, which no crawl job is
  // ever in, so the strip never appeared and nothing said a competitor was
  // being read. The Battleground's "Websites we read" panel has the detail.
  const crawling = competitors.filter(isReading);
  const unavailable = competitors.filter(
    (c) =>
      !isReading(c) &&
      (c.crawlStatus === "FAILED" ||
        c.comparisonState === "UNAVAILABLE" ||
        c.crawlDiagnostics?.comparisonState === "UNAVAILABLE" ||
        (c.crawlStatus === "COMPLETED" && (c.pagesCrawled ?? 0) === 0)),
  );
  const unavailableIds = new Set(unavailable.map((c) => c.id));
  const done = competitors.filter((c) => !isReading(c) && c.crawlStatus === "COMPLETED" && !unavailableIds.has(c.id));

  if (crawling.length === 0 && unavailable.length === 0) return null;

  return (
    <div
      className="rounded-xl border bg-surface-1 p-4 shadow-card"
      style={{ borderColor: "var(--border-color)" }}
    >
      <div className="mb-3 flex items-center gap-2">
        {crawling.length > 0 ? (
          <>
            <span className="relative flex h-2.5 w-2.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-signal-400 opacity-75" />
              <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-signal-400" />
            </span>
            <Radar size={14} className="text-signal-400" />
            <span className="text-[12px] font-semibold text-brand-950">
              Reading {crawling.length} competitor website{crawling.length > 1 ? "s" : ""}. This usually takes a few minutes.
            </span>
            <Loader2 size={13} className="ml-auto animate-spin text-signal-400" />
          </>
        ) : (
          <>
            <AlertTriangle size={14} className="text-warning-600" />
            <span className="text-[12px] font-semibold text-brand-950">
              {unavailable.length} competitor website{unavailable.length > 1 ? "s" : ""} returned 0 readable pages — comparison unavailable.
            </span>
          </>
        )}
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {crawling.map((c) => {
          const label = competitorLabel(c);
          const crawled = c.activeCrawl?.pagesCrawled ?? 0;
          const discovered = c.activeCrawl?.pagesDiscovered ?? c.pagesDiscovered ?? 0;
          const limit = c.activeCrawl?.pageLimit ?? null;
          const issues = c.activeCrawl?.issuesFound ?? 0;
          const target =
            discovered > 0 ? (limit && limit > 0 ? Math.min(discovered, limit) : discovered) : limit ?? 0;
          const pct = target > 0 ? Math.min(100, Math.round((crawled / target) * 100)) : 0;
          return (
            <div
              key={c.id}
              className="rounded-xl border bg-surface-2 px-3 py-2.5 space-y-1.5"
              style={{ borderColor: "var(--border-color)" }}
            >
              <div className="flex items-center gap-2.5">
                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-brand-100 text-[10px] font-bold text-brand-950">
                  {label.charAt(0).toUpperCase()}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <p className="truncate text-[11.5px] font-semibold text-brand-950">{label}</p>
                    <span className="rounded-full bg-primary-50 border border-primary-200/70 px-1.5 py-0.2 font-mono text-[9px] font-bold text-primary-700">
                      {c.crawlStatus === "PENDING" ? "QUEUED" : "RUNNING"}
                    </span>
                    {c.activeCrawl?.startedAt && (
                      <span className="text-[10px] text-brand-400">
                        {relativeTime(c.activeCrawl.startedAt)}
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 font-mono text-[10.5px] tabular-nums text-brand-600">
                    <span className="font-bold text-brand-950">
                      {discovered > 0
                        ? `${crawled.toLocaleString()} / ${discovered.toLocaleString()} pages`
                        : crawled > 0
                          ? `${crawled.toLocaleString()} pages crawled`
                          : c.crawlStatus === "PENDING"
                            ? "Waiting to start…"
                            : "Discovering pages…"}
                    </span>
                    {limit != null && discovered > limit && (
                      <span className="text-[10px] text-brand-400">cap {limit.toLocaleString()}</span>
                    )}
                    {issues > 0 && <span className="text-brand-500">{issues.toLocaleString()} issues</span>}
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <Loader2 size={11} className="animate-spin text-signal-400" />
                  <RemoveCompetitorButton competitor={c} onRemove={onRemove} />
                </div>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-brand-200/70">
                <div
                  className="h-full rounded-full bg-signal-400 transition-all duration-500"
                  style={{ width: `${Math.max(pct, crawled > 0 ? 4 : 2)}%` }}
                />
              </div>
            </div>
          );
        })}

        {done.map((c) => {
          const label = competitorLabel(c);
          const discovered = c.pagesDiscovered ?? c.crawlDiagnostics?.counts.discovered ?? null;
          return (
            <div key={c.id} className="flex items-center gap-2.5 rounded-xl border border-success-200/50 bg-success-50/50 px-3 py-2">
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-success-100 text-success-600">
                <CheckCircle2 size={14} />
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[11.5px] font-semibold text-brand-950">{label}</p>
                <p className="text-[10.5px] text-success-700 font-mono tabular-nums">
                  {c.pagesCrawled
                    ? `${c.pagesCrawled.toLocaleString()}${discovered && discovered > c.pagesCrawled ? ` / ${discovered.toLocaleString()}` : ""} readable pages`
                    : "Crawl completed"}
                  {c.crawlDiagnostics?.usingHistoricalData ? " (older verified crawl)" : ""}
                </p>
              </div>
              <div className="flex items-center gap-1">
                {onRecrawl && (
                  <button
                    type="button"
                    onClick={() => onRecrawl(c)}
                    aria-label={`Re-crawl ${label}`}
                    title={`Re-crawl ${label}'s website`}
                    className="rounded-md p-1 text-brand-400 hover:bg-brand-100 hover:text-brand-950 transition-colors"
                  >
                    <RotateCw size={12} />
                  </button>
                )}
                <RemoveCompetitorButton competitor={c} onRemove={onRemove} />
              </div>
            </div>
          );
        })}

        {unavailable.map((c) => {
          const label = competitorLabel(c);
          const diag = c.crawlDiagnostics;
          const failureText =
            diag?.failureSummary ||
            c.crawlError ||
            diag?.comparisonUnavailableReason ||
            "0 readable pages; comparison unavailable";
          const canRetry = Boolean(diag?.canRetry || c.crawlStatus === "FAILED");
          return (
            <div key={c.id} className="flex items-center gap-2.5 rounded-xl border border-error-200/50 bg-error-50/50 px-3 py-2">
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-error-100 text-error-600">
                <AlertTriangle size={14} />
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[11.5px] font-semibold text-brand-950">{label}</p>
                <p className="text-[10.5px] text-error-700 truncate" title={failureText}>
                  0 readable pages · {failureText}
                </p>
              </div>
              <div className="flex items-center gap-1">
                {onRecrawl && (
                  <button
                    type="button"
                    onClick={() => onRecrawl(c)}
                    className="inline-flex items-center gap-1 rounded-md bg-surface-1 border border-error-200 px-2 py-1 text-[10.5px] font-semibold text-error-700 hover:bg-error-50 shadow-2xs transition-colors cursor-pointer"
                  >
                    <RotateCw size={10} />
                    <span>{canRetry ? "Retry crawl" : "Re-check"}</span>
                  </button>
                )}
                <RemoveCompetitorButton competitor={c} onRemove={onRemove} />
              </div>
            </div>
          );
        })}
      </div>

      <p className="mt-2.5 text-[10.5px] text-brand-400">
        We re-check every competitor automatically. You can also re-crawl any competitor on demand.
      </p>
    </div>
  );
}

function RemoveCompetitorButton({
  competitor,
  onRemove,
}: {
  competitor: TrackedCompetitor;
  onRemove: (competitor: TrackedCompetitor) => void;
}) {
  const name = competitorLabel(competitor);
  return (
    <button
      type="button"
      onClick={() => onRemove(competitor)}
      aria-label={`Remove ${name}`}
      title={`Stop tracking ${name}`}
      className="rounded-md p-1 text-brand-400 hover:bg-error-50 hover:text-error-600"
    >
      <Trash2 size={12} />
    </button>
  );
}

const DEFAULT_TAB = "battleground";

function CompetitorEmptyState({ onAdd }: { onAdd: () => void }) {
  return (
    <Panel padded>
      <div className="mx-auto max-w-md space-y-3 py-10 text-center">
        <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-brand-100 text-brand-500">
          <Swords size={20} />
        </div>
        <h2 className="text-[15px] font-semibold text-brand-950">Add a competitor to compare</h2>
        <p className="text-[12.5px] leading-relaxed text-brand-500">
          There are no competitors in this workspace yet. Gaps, Rival Radar and the full report appear after you add one and its website has been read.
        </p>
        <ActionButton variant="primary" icon={<Plus size={13} />} onClick={onAdd}>Add competitor</ActionButton>
      </div>
    </Panel>
  );
}

export default function CompetitorIntelligencePage() {
  return (
    <Suspense fallback={<div className="p-8 text-sm text-brand-400">Loading Competitor Intelligence...</div>}>
      <CompetitorIntelligenceClient />
    </Suspense>
  );
}

function CompetitorIntelligenceClient() {
  const { orgId, projectId, projects } = useWorkspace();
  const qc = useQueryClient();
  const portfolio = usePortfolio(orgId);
  const activeProject = projects.find((p) => p.id === projectId);
  const clientRow = portfolio.data?.clients.find((c) => c.projectId === projectId) ?? null;
  const customerDomain = activeProject?.name ?? clientRow?.domain ?? "";

  const searchParams = useSearchParams();
  const pathname = usePathname();

  const rawTab = searchParams.get("tab") || DEFAULT_TAB;
  const resolvedTab = LEGACY_TAB_MAP[rawTab] || rawTab;
  const initialTab = TABS.some((t) => t.id === resolvedTab) ? resolvedTab : DEFAULT_TAB;

  const [activeTab, setActiveTabState] = useState<string>(initialTab);
  const lastTabRef = useRef(activeTab);

  // Sync state when URL changes externally
  useEffect(() => {
    const raw = searchParams.get("tab");
    if (raw) {
      const mapped = LEGACY_TAB_MAP[raw] || raw;
      if (TABS.some((t) => t.id === mapped) && mapped !== lastTabRef.current) {
        lastTabRef.current = mapped;
        setActiveTabState(mapped);
      }
    }
  }, [searchParams]);

  const setActiveTab = (id: string) => {
    lastTabRef.current = id;
    setActiveTabState(id);
    try {
      const params = new URLSearchParams(window.location.search);
      params.set("tab", id);
      const targetUrl = `${pathname}?${params.toString()}`;
      // Not router.replace: its transition does not commit on this page and
      // Next then writes the old URL back. replaceState updates useSearchParams.
      window.history.replaceState(null, "", targetUrl);
    } catch {
      // ignore
    }
  };

  // Add Competitor modal
  const [showAddModal, setShowAddModal] = useState(false);
  const [competitorDomain, setCompetitorDomain] = useState("");
  const [competitorName, setCompetitorName] = useState("");
  const [formError, setFormError] = useState("");

  const competitorsQuery = useQuery({
    queryKey: ["competitors", projectId],
    queryFn: () => api.listCompetitors(projectId!),
    enabled: !!projectId,
    refetchInterval: (query) => {
      const list = query.state.data ?? [];
      return list.some(isReading) ? 4000 : false;
    },
  });

  const competitorsList = competitorsQuery.data ?? [];
  const { subscription, plan, canUseFixEngine } = useSubscription(orgId);
  const competitorsCap = subscription ? subscription.limits.competitors : DEFAULT_SUBSCRIPTION_LIMITS.competitors;
  const isAtCompetitorsLimit = competitorsList.length >= competitorsCap;
  const queryClient = useQueryClient();
  const [recheckingCached, setRecheckingCached] = useState(false);
  const handleRecheckVsCachedRivals = async () => {
    if (!projectId || recheckingCached) return;
    setRecheckingCached(true);
    try {
      await api.generateCompetitorIntelReport(projectId);
      await queryClient.invalidateQueries({ queryKey: ["competitor"] });
      await queryClient.invalidateQueries({ queryKey: ["competitors"] });
      await queryClient.invalidateQueries({ queryKey: ["website-comparison"] });
      await queryClient.invalidateQueries({ queryKey: ["rival-advantages"] });
      await queryClient.invalidateQueries({ queryKey: ["monthly-competitors"] });
      await queryClient.invalidateQueries({ queryKey: ["monthly-report-snapshot"] });
    } finally {
      setRecheckingCached(false);
    }
  };
  const crawlRevision = competitorsList.map((c) => `${c.id}:${c.crawlStatus}:${c.lastAnalyzedAt}`).join("|");
  useEffect(() => {
    if (!projectId) return;
    // Refresh dependent tabs when a crawl finishes, even if they were opened
    // earlier and still have a cached empty response.
    for (const key of ["competitor-websites", "competitor-pages", "rival-advantages", "rival-moves", "competitor-programmatic-matrix", "competitor-report-latest"]) {
      void qc.invalidateQueries({ queryKey: [key, projectId] });
    }
  }, [qc, projectId, crawlRevision]);

  const crawlCompetitorMutation = useMutation({
    mutationFn: (competitorId: string) => api.crawlCompetitorSite(projectId!, competitorId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["competitors", projectId] });
      qc.invalidateQueries({ queryKey: ["tracked-competitors", projectId] });
      qc.invalidateQueries({ queryKey: ["competitor-websites", projectId] });
      qc.invalidateQueries({ queryKey: ["competitor-pages", projectId] });
      qc.invalidateQueries({ queryKey: ["rival-moves", projectId] });
      qc.invalidateQueries({ queryKey: ["monthly-competitors", projectId] });
      qc.invalidateQueries({ queryKey: ["backlink-link-gap", projectId] });
      qc.invalidateQueries({ queryKey: ["backlinks", projectId] });
      qc.invalidateQueries({ queryKey: ["findings", projectId] });
    },
  });

  const handleRecrawlCompetitor = (competitorId: string, _domain?: string) => {
    crawlCompetitorMutation.mutate(competitorId);
  };

  const addCompetitorMutation = useMutation({
    mutationFn: (data: { domain: string; name?: string }) =>
      api.addCompetitor(projectId!, data.domain, data.name),
    onSuccess: (newComp) => {
      setShowAddModal(false);
      setCompetitorDomain("");
      setCompetitorName("");
      qc.invalidateQueries({ queryKey: ["competitors", projectId] });
      qc.invalidateQueries({ queryKey: ["tracked-competitors", projectId] });
      qc.invalidateQueries({ queryKey: ["competitor-websites", projectId] });
      qc.invalidateQueries({ queryKey: ["monthly-competitors", projectId] });
      qc.invalidateQueries({ queryKey: ["backlink-link-gap", projectId] });
      if (newComp?.id) {
        crawlCompetitorMutation.mutate(newComp.id);
      }
    },
    onError: (err: Error) => {
      setFormError(err.message || "Failed to add competitor.");
    },
  });

  const [competitorToDelete, setCompetitorToDelete] = useState<{ id: string; name: string } | null>(null);
  const [deleteError, setDeleteError] = useState("");

  const removeCompetitorMutation = useMutation({
    mutationFn: (competitorId: string) => api.removeCompetitor(projectId!, competitorId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["competitors", projectId] });
      qc.invalidateQueries({ queryKey: ["tracked-competitors", projectId] });
      qc.invalidateQueries({ queryKey: ["competitor-websites", projectId] });
      qc.invalidateQueries({ queryKey: ["monthly-competitors", projectId] });
      qc.invalidateQueries({ queryKey: ["backlink-link-gap", projectId] });
      setCompetitorToDelete(null);
    },
    onError: (err: Error) => {
      setDeleteError(err.message || "Couldn't remove this competitor. Please try again.");
    },
  });

  const openAddModal = () => {
    setFormError("");
    setShowAddModal(true);
  };

  const askToRemove = (c: TrackedCompetitor) => {
    setDeleteError("");
    setCompetitorToDelete({ id: c.id, name: competitorLabel(c) });
  };

  const handleAddSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError("");
    let domain = competitorDomain.trim().toLowerCase();
    try {
      domain = domain.startsWith("http") ? new URL(domain).hostname : domain;
    } catch {
      // raw
    }
    domain = domain.replace(/^www\./, "");
    if (!domain.includes(".")) {
      setFormError("Please enter a valid website domain.");
      return;
    }
    addCompetitorMutation.mutate({ domain, name: competitorName.trim() });
  };

  const currentTabObj = TABS.find((t) => t.id === activeTab) ?? TABS[0];

  return (
    <div className="space-y-6 pb-12">
      <div className="space-y-4">
        {/* Clean Header */}
        <header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-bold leading-tight tracking-tight text-brand-950">
                Competitor Intelligence
              </h1>
              {competitorsList.some(isReading) ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-signal-400/40 bg-signal-400/10 px-2.5 py-0.5 text-[11px] font-semibold text-brand-950">
                  <span className="h-1.5 w-1.5 rounded-full bg-signal-400 animate-pulse" />
                  Reading sites…
                </span>
              ) : competitorsList.length > 0 ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-success-200/60 bg-success-50/60 px-2.5 py-0.5 text-[11px] font-semibold text-success-700">
                  <span className="h-1.5 w-1.5 rounded-full bg-success-500" />
                  {competitorsList.length} monitored
                </span>
              ) : null}
            </div>
            <p className="mt-1 text-[13px] text-brand-500">
              Compare your site against tracked rivals and close content gaps.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {competitorsList.length > 0 && (
              <button
                type="button"
                onClick={handleRecheckVsCachedRivals}
                disabled={recheckingCached}
                className="inline-flex items-center gap-1.5 rounded-xl border border-brand-200 bg-surface-1 px-3 py-2 text-xs font-semibold text-brand-800 hover:bg-surface-2 transition cursor-pointer disabled:opacity-50"
                title="Re-compare your latest site audit against cached competitor data without re-crawling rivals"
              >
                <span>{recheckingCached ? "Refreshing..." : "Re-check vs Cached Rivals"}</span>
              </button>
            )}
            {isAtCompetitorsLimit ? (
              <Link
                href="/settings?tab=subscription"
                className="inline-flex items-center gap-1.5 rounded-xl border border-signal-400/50 bg-signal-400/15 px-3.5 py-2 text-xs font-bold text-brand-950 hover:bg-signal-400/25 transition"
              >
                <Crown size={12} className="text-signal-500" />
                <span>{competitorsList.length}/{competitorsCap} Rivals</span>
                <ArrowRight size={11} />
              </Link>
            ) : (
              <button
                type="button"
                onClick={openAddModal}
                className="inline-flex items-center gap-1.5 rounded-xl bg-signal-400 px-3.5 py-2 text-xs font-bold text-signal-ink shadow-xs hover:bg-signal-500 transition cursor-pointer"
              >
                <Plus size={13} />
                <span>Add competitor</span>
              </button>
            )}
          </div>
        </header>

        <div className="sr-only">
          <Link href="/dashboard">
            <Home className="h-3.5 w-3.5" />
            <span>Dashboard</span>
          </Link>
          <span>{currentTabObj.label}</span>
        </div>

        <div
          role="tablist"
          aria-label="Competitor intelligence tabs"
          className="inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-full bg-brand-50 border border-brand-200/60 p-1 text-[11.5px] font-semibold [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {TABS.map((tab) => {
            const isActive = activeTab === tab.id;
            const Icon = tab.icon;
            const countLabel =
              tab.id === "battleground"
                ? competitorsList.length > 0 ? competitorsList.length : undefined
                : undefined;

            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-1.5 shrink-0 rounded-full px-3 py-1.5 text-[11.5px] font-semibold transition-colors ${
                  isActive
                    ? "bg-signal-400 text-signal-ink font-bold shadow-xs"
                    : "text-brand-400 hover:text-brand-950"
                }`}
              >
                <span>{tab.label}</span>
                {countLabel != null && (
                  <span
                    className={`ml-0.5 rounded-full px-1.5 py-0.2 font-mono text-[9.5px] ${
                      isActive ? "bg-signal-ink/15 text-signal-ink font-bold" : "bg-brand-200/60 text-brand-600"
                    }`}
                  >
                    {countLabel}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* ── COMPETITOR CAPACITY LIMIT BANNER ── */}
      {isAtCompetitorsLimit && (
        <div className="rounded-2xl border border-brand-200/80 bg-surface-1 p-4 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 animate-in fade-in">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-signal-400 text-signal-ink font-bold">
              <Swords size={16} />
            </div>
            <div>
              <p className="text-xs font-bold text-brand-950">
                Competitor limit reached ({competitorsList.length}/{competitorsCap} tracked)
              </p>
              <p className="text-[11px] text-brand-500">
                Upgrade plan to track additional competitors across your markets.
              </p>
            </div>
          </div>
          <Link
            href="/settings?tab=subscription"
            className="inline-flex items-center gap-1.5 rounded-xl bg-signal-400 px-3.5 py-1.5 text-xs font-bold text-signal-ink hover:bg-signal-500 transition shadow-2xs shrink-0"
          >
            <span>Upgrade Plan</span>
            <ArrowRight size={12} />
          </Link>
        </div>
      )}

      {projectId && clientRow && competitorsQuery.isSuccess && competitorsList.length === 0 && <CompetitorSuggestions key={projectId} projectId={projectId} auditedAt={clientRow.lastCrawledAt} tracked={competitorsList} />}

      <CrawlStatusStrip
        competitors={competitorsList}
        onRemove={askToRemove}
        onRecrawl={(c) => handleRecrawlCompetitor(c.id, c.domain)}
      />

      {competitorsQuery.error && (
        <StatusNote tone="bad">Could not load competitors. Retry this page before relying on comparison results.</StatusNote>
      )}

      {activeTab === "battleground" && (
        <BattlegroundTab
          key={projectId}
          projectId={projectId || ""}
          domain={customerDomain}
          brand={clientRow?.name || customerDomain}
          competitors={competitorsList}
          onAddCompetitor={openAddModal}
          onRemoveCompetitor={askToRemove}
          onRecrawlCompetitor={handleRecrawlCompetitor}
          onOpenCounterMoves={() => {}}
        />
      )}

      {activeTab === "gaps" && (
        competitorsQuery.isLoading
          ? <div className="p-8 text-center text-sm text-brand-400">Loading competitors…</div>
          : competitorsList.length === 0
            ? <CompetitorEmptyState onAdd={openAddModal} />
            : <GapsTab
                projectId={projectId || ""}
                domain={customerDomain}
                competitors={competitorsList}
                onOpenCounterMoves={() => {}}
              />
      )}

      {activeTab === "radar" && (
        competitorsQuery.isLoading
          ? <div className="p-8 text-center text-sm text-brand-400">Loading competitors…</div>
          : competitorsList.length === 0
            ? <CompetitorEmptyState onAdd={openAddModal} />
            : <RivalRadarTab
                projectId={projectId || ""}
                domain={customerDomain}
                competitors={competitorsList}
                onRecrawlCompetitor={handleRecrawlCompetitor}
                onOpenCounterMoves={() => {}}
              />
      )}

      {activeTab === "report" && (
        competitorsQuery.isLoading
          ? <div className="p-8 text-center text-sm text-brand-400">Loading competitors…</div>
          : competitorsList.length === 0
            ? <CompetitorEmptyState onAdd={openAddModal} />
            : <CompetitorReportTab projectId={projectId || ""} rivalCount={competitorsList.length} />
      )}

      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div
            className="w-full max-w-md rounded-2xl border bg-surface-1 p-6 shadow-2xl space-y-4"
            style={{ borderColor: "var(--border-color)" }}
          >
            <div
              className="flex items-center justify-between pb-3 border-b"
              style={{ borderColor: "var(--border-color)" }}
            >
              <div className="flex items-center gap-2.5">
                <div className="h-9 w-9 rounded-xl bg-brand-100 flex items-center justify-center text-brand-950 font-bold">
                  <Plus className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-brand-950">Add Competitor</h3>
                  <p className="text-[11px] text-brand-400">Track competitor keywords, schema, and content gaps.</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="text-brand-400 hover:text-brand-950 p-1 rounded-lg"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {competitorsList.length > 0 && (
              <button
                type="button"
                onClick={handleRecheckVsCachedRivals}
                disabled={recheckingCached}
                className="inline-flex items-center gap-1.5 rounded-xl border border-brand-200 bg-surface-1 px-3 py-2 text-xs font-semibold text-brand-800 hover:bg-surface-2 transition cursor-pointer disabled:opacity-50"
                title="Re-compare your latest site audit against cached competitor data without re-crawling rivals"
              >
                <span>{recheckingCached ? "Refreshing..." : "Re-check vs Cached Rivals"}</span>
              </button>
            )}
            {isAtCompetitorsLimit ? (
              <div className="space-y-4 py-2">
                <div className="rounded-xl border border-brand-200/80 bg-surface-2 p-4 text-center space-y-2">
                  <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl bg-signal-400 text-signal-ink font-bold">
                    <Crown size={20} />
                  </div>
                  <h4 className="text-sm font-bold text-brand-950">Competitor Limit Reached</h4>
                  <p className="text-xs text-brand-500 max-w-xs mx-auto">
                    Your {plan?.name || "current"} plan limit ({competitorsCap}) has been reached. Upgrade to track additional competitors.
                  </p>
                </div>
                <div className="flex items-center justify-end gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowAddModal(false)}
                    className="px-4 py-2 rounded-xl border bg-surface-2 text-brand-400 text-xs font-semibold hover:bg-brand-100 hover:text-brand-950"
                    style={{ borderColor: "var(--border-color)" }}
                  >
                    Close
                  </button>
                  <Link
                    href="/settings?tab=subscription"
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-signal-400 text-signal-ink text-xs font-bold hover:bg-signal-500 transition shadow-2xs"
                  >
                    <span>Upgrade Plan</span>
                    <ArrowRight size={12} />
                  </Link>
                </div>
              </div>
            ) : (
              <form onSubmit={handleAddSubmit} className="space-y-4">
                <div>
                  <label className="block text-xs font-bold text-brand-950 mb-1">
                    Competitor Domain *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. competitor.com"
                    value={competitorDomain}
                    onChange={(e) => setCompetitorDomain(e.target.value)}
                    className="w-full px-3.5 py-2 text-xs rounded-xl border bg-surface-2 text-brand-950 focus:outline-none focus:ring-2 focus:ring-signal-400/20 focus:border-signal-400"
                    style={{ borderColor: "var(--border-color)" }}
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-brand-950 mb-1">
                    Brand / Company Name (Optional)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Acme Corp"
                    value={competitorName}
                    onChange={(e) => setCompetitorName(e.target.value)}
                    className="w-full px-3.5 py-2 text-xs rounded-xl border bg-surface-2 text-brand-950 focus:outline-none focus:ring-2 focus:ring-signal-400/20 focus:border-signal-400"
                    style={{ borderColor: "var(--border-color)" }}
                  />
                </div>

                {formError && (
                  <div className="p-3 rounded-xl bg-error-50 border border-error-200 text-error-700 text-xs font-medium">
                    {formError}
                  </div>
                )}

                <div className="flex items-center justify-end gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowAddModal(false)}
                    className="px-4 py-2 rounded-xl border bg-surface-2 text-brand-400 text-xs font-semibold hover:bg-brand-100 hover:text-brand-950"
                    style={{ borderColor: "var(--border-color)" }}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={addCompetitorMutation.isPending}
                    className="px-5 py-2 rounded-xl bg-signal-400 hover:bg-signal-500 text-signal-ink text-xs font-bold transition shadow-xs disabled:opacity-60"
                  >
                    {addCompetitorMutation.isPending ? "Starting Crawl..." : "Add & Start Crawl"}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {competitorToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div
            className="w-full max-w-sm rounded-2xl border bg-surface-1 p-6 shadow-2xl space-y-4"
            style={{ borderColor: "var(--border-color)" }}
          >
            <h3 className="text-base font-bold text-brand-950">Remove Competitor?</h3>
            <p className="text-xs text-brand-400">
              Stop tracking <strong className="text-brand-950">{competitorToDelete.name}</strong>? They&apos;ll be removed from every tab
              here. You can add them again later.
            </p>
            {deleteError && <StatusNote tone="bad">{deleteError}</StatusNote>}
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCompetitorToDelete(null)}
                className="px-4 py-2 rounded-xl border bg-surface-2 text-brand-400 text-xs font-semibold hover:bg-brand-100 hover:text-brand-950"
                style={{ borderColor: "var(--border-color)" }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => removeCompetitorMutation.mutate(competitorToDelete.id)}
                disabled={removeCompetitorMutation.isPending}
                className="px-4 py-2 rounded-xl bg-error-600 hover:bg-error-700 text-white text-xs font-bold transition shadow-sm disabled:opacity-60"
              >
                {removeCompetitorMutation.isPending ? "Removing..." : "Remove"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
