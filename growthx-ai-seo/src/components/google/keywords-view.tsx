"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { buildCsvRows } from "@/lib/report-csv";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowUpDown,
  ArrowUpRight,
  BarChart2,
  CheckCircle2,
  Download,
  FileText,
  Hash,
  MousePointerClick,
  Search,
  Target,
  TrendingUp,
  TrendingDown,
  Zap,
} from "lucide-react";
import { Panel } from "@/components/ui/console";
import { NoDataState } from "@/components/ui/truthful-state";
import { Caveat, Chip, EmptyNote, Gate, SearchRowsTable, detectSearchIntent, type SearchIntent } from "@/components/google/view-kit";
import { Table, Td, Th, Tr } from "@/components/ui/console";
import { KeywordIdeasView } from "@/components/google/keyword-ideas-view";
import { OrganicSearchCharts } from "@/components/google/organic-search-charts";
import { useGoogleKeywords, useGoogleRefresh, useGscCtrOpportunities, useGscDeclining, useGscQueries, useGscStriking, useGscSummary } from "@/hooks/use-google";
import { useWorkspace } from "@/hooks/use-growthx";
import { api, visibilityJourneyApi } from "@/lib/api-client";
import { count, pathOf, percent, position } from "@/lib/google-format";
import { stagingEngine } from "@/lib/staging-engine";
import { cn } from "@/lib/utils";

type Tab = "ideas" | "top" | "new" | "rising" | "page2" | "ctr" | "declining" | "cannibalization";
const TABS: { id: Tab; label: string; about: string }[] = [
  { id: "ideas", label: "Keyword ideas", about: "Searches your customers are likely to make, written from your site. Track the ones that matter." },
  { id: "top", label: "Top keywords", about: "Your queries with the most clicks in the period." },
  { id: "new", label: "New", about: "Queries that brought impressions this period and had none in the period before." },
  { id: "rising", label: "Rising", about: "Queries that gained clicks or moved up the page against the previous period." },
  { id: "page2", label: "Striking-distance queries (pos 4–20)", about: "Queries ranking in positions 4–20, where a small lift can win clicks." },
  { id: "ctr", label: "Low CTR", about: "Queries that get fewer clicks than a page at that position normally would." },
  { id: "declining", label: "Declining", about: "Queries whose position got worse against the previous period." },
  { id: "cannibalization", label: "Cannibalization", about: "Queries where two or more of your pages split the impressions." },
];

/** The queries that bring people from Google, and the ones worth working on. */
export function KeywordsView() {
  const { projectId } = useWorkspace();
  const router = useRouter();
  const searchParams = useSearchParams();
  const tabParam = searchParams.get("tab") as Tab | null;
  const tab: Tab = tabParam && TABS.some((t) => t.id === tabParam) ? tabParam : "ideas";

  function handleTabChange(nextTab: Tab) {
    const params = new URLSearchParams(searchParams.toString());
    params.set("tab", nextTab);
    router.replace(`?${params.toString()}`, { scroll: false });
  }

  const [search, setSearch] = useState("");
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [positionRange, setPositionRange] = useState<"ALL" | "PAGE_1" | "PAGE_2" | "PAGE_3_PLUS">("ALL");
  const [intentFilter, setIntentFilter] = useState<"ALL" | SearchIntent>("ALL");
  const [sortBy, setSortBy] = useState<"clicks" | "impressions" | "position" | "ctr">("clicks");
  const top = useGscQueries(projectId, 100);
  const totals = useGscSummary(projectId);
  const striking = useGscStriking(projectId);
  const ctr = useGscCtrOpportunities(projectId);
  const declining = useGscDeclining(projectId);
  const movement = useGoogleKeywords(projectId);
  const googleConnections = useQuery({
    queryKey: ["google-connections", projectId],
    queryFn: () => api.googleConnections(projectId!),
    enabled: Boolean(projectId),
    retry: false,
  });
  const searchConsole = googleConnections.data?.providers.find((provider) => provider.id === "search_console");
  const searchConsoleConnected = searchConsole?.status === "CONNECTED" && Boolean(searchConsole.selectedResourceId);
  const googleRefresh = useGoogleRefresh(projectId);
  const aiJourney = useQuery({
    queryKey: ["keywords-ai-journey", projectId],
    queryFn: () => visibilityJourneyApi.read(projectId!),
    enabled: Boolean(projectId),
    retry: false,
  });
  const gscPagesQuery = useQuery({
    queryKey: ["gsc-pages-trending", projectId],
    queryFn: () => api.gscPages(projectId!, 28, 50),
    enabled: Boolean(projectId),
    retry: false,
  });
  const trendingUpPages = useMemo(() => {
    const rows = gscPagesQuery.data ?? [];
    return [...rows]
      .filter((r) => (r.clicks ?? 0) > 0)
      .sort((a, b) => {
        const clicksDiff = (typeof b.clicks === "number" ? b.clicks : -1) - (typeof a.clicks === "number" ? a.clicks : -1);
        if (clicksDiff !== 0) return clicksDiff;
        const posA = typeof a.position === "number" ? a.position : Number.POSITIVE_INFINITY;
        const posB = typeof b.position === "number" ? b.position : Number.POSITIVE_INFINITY;
        return posA - posB;
      })
      .slice(0, 5);
  }, [gscPagesQuery.data]);
  const trendingDownPages = useMemo(() => {
    const rows = gscPagesQuery.data ?? [];
    return [...rows]
      .filter((r) => (r.impressions ?? 0) > 0)
      .sort((a, b) => (a.clicks ?? 0) - (b.clicks ?? 0) || (b.impressions ?? 0) - (a.impressions ?? 0))
      .slice(0, 5);
  }, [gscPagesQuery.data]);
  const current = TABS.find((t) => t.id === tab)!;

  // Match Search Console keywords against real measured AI Visibility answers (never guessed)
  const aiAnswers = useMemo(
    () => (aiJourney.data?.answers ?? []).filter((a) => !a.errorMessage && Boolean(a.rawResponse)),
    [aiJourney.data],
  );

  const aiBadgeForQuery = (query: string): "CITED" | "GAP" | null => {
    if (!aiAnswers.length) return null;
    const tokens = query
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 4);
    if (!tokens.length) return null;
    const matched = aiAnswers.filter((a) => {
      const p = a.promptText.toLowerCase();
      return tokens.some((t) => p.includes(t));
    });
    if (!matched.length) return null;
    const cited = matched.some((a) => a.analysis?.brandMentioned || a.analysis?.recommended);
    return cited ? "CITED" : "GAP";
  };

  const contentStudioHref = (query: string, topicPrefix: string) =>
    `/fix-engine?tab=content&query=${encodeURIComponent(query)}&topic=${encodeURIComponent(`${topicPrefix}: ${query}`)}&kind=ARTICLE`;

  const allQueries = useMemo(() => top.query.data ?? [], [top.query.data]);
  const totalKeywords = allQueries.length;
  // Query rows can omit privacy-filtered searches and this table is capped at
  // 100 rows. Property totals and average position must come from Google's
  // TOTAL grain, not a sum over the visible-query subset.
  const totalClicks = totals.query.data?.clicks.current;
  const totalImpressions = totals.query.data?.impressions.current;
  const avgPosition = totals.query.data?.impressions.current
    ? totals.query.data.position.current.toFixed(1)
    : "—";

  const page1Count = useMemo(() => allQueries.filter((r) => r.position <= 10).length, [allQueries]);
  const page2Count = useMemo(() => allQueries.filter((r) => r.position > 10 && r.position <= 20).length, [allQueries]);
  const page3Count = useMemo(() => allQueries.filter((r) => r.position > 20).length, [allQueries]);

  const strikingQueries = useMemo(() => allQueries.filter((r) => r.position > 10 && r.position <= 20), [allQueries]);
  const strikingImpressions = useMemo(() => strikingQueries.reduce((acc, r) => acc + (r.impressions || 0), 0), [strikingQueries]);

  const totalMissedClicks = useMemo(
    () => (ctr.query.data ?? []).reduce((acc, r) => acc + (r.estimatedMissedClicks || 0), 0),
    [ctr.query.data],
  );
  const page1Share = totalKeywords > 0 ? Math.round((page1Count / totalKeywords) * 100) : 0;
  const page2Share = totalKeywords > 0 ? Math.round((page2Count / totalKeywords) * 100) : 0;
  const page3Share = totalKeywords > 0 ? Math.max(0, 100 - page1Share - page2Share) : 0;

  const [stagedKeywords, setStagedKeywords] = useState<Set<string>>(() => {
    const staged = stagingEngine.getStaged(projectId);
    const set = new Set<string>();
    staged.forEach((s) => set.add(s.title));
    return set;
  });

  const calculateBreakout = (pos: number) => {
    if (pos <= 10) return { score: 100, label: "Page 1 Leader", tone: "bg-success-50 text-success-700 border-success-200/80" };
    if (pos <= 13) return { score: Math.round(96 - (pos - 10) * 4), label: `${Math.round(96 - (pos - 10) * 4)}% Breakout`, tone: "bg-warning-50 text-warning-800 border-warning-300" };
    if (pos <= 16) return { score: Math.round(82 - (pos - 13) * 5), label: `${Math.round(82 - (pos - 13) * 5)}% Breakout`, tone: "bg-warning-50 text-warning-800 border-warning-300" };
    if (pos <= 20) return { score: Math.round(65 - (pos - 16) * 5), label: `${Math.round(65 - (pos - 16) * 5)}% Striking`, tone: "bg-surface-2 text-brand-700 border-brand-200" };
    return { score: Math.max(10, Math.round(40 - (pos - 20) * 0.5)), label: `${Math.max(10, Math.round(40 - (pos - 20) * 0.5))}% Page 3+`, tone: "bg-surface-2 text-brand-400 border-brand-200" };
  };

  const handleStageKeyword = (
    query: string,
    pos?: number,
    type: "PAGE_2_STRIKING" | "LOW_CTR" | "DECLINING" = "PAGE_2_STRIKING",
  ) => {
    const title =
      type === "DECLINING"
        ? `Defend declining query "${query}" (now #${pos?.toFixed(1) || "N"})`
        : type === "PAGE_2_STRIKING"
          ? `Push query "${query}" from #${pos?.toFixed(1) || "15"} to Page 1`
          : `Optimize title & meta for query "${query}" (below expected CTR)`;

    stagingEngine.stage(projectId, {
      title,
      category: "Organic Search",
      source: "COMPETITOR_KEYWORD",
      priority: "HIGH",
      impact:
        type === "DECLINING"
          ? `Query lost ranking ground (now #${pos?.toFixed(1) || "N"}). Refreshing on-page depth, title, and internal links protects organic clicks.`
          : type === "PAGE_2_STRIKING"
            ? `Ranked #${pos?.toFixed(1) || "15"}. Moving to Page 1 captures significantly higher organic traffic.`
            : `CTR is significantly below average for rank #${pos?.toFixed(1) || "N"}. Refreshing title tag and description will capture missed clicks.`,
      effortHours: 1.5,
      deliverable: `1. Audit page targeting "${query}".\n2. Integrate secondary semantic variations in H2s.\n3. Strengthen title tag click-through hook.\n4. Re-index page via Search Console.`,
      evidence: `Search Console telemetry: rank #${pos?.toFixed(1) || "N"}`,
    });

    setStagedKeywords((prev) => new Set(prev).add(query));
  };

  const handleStageAllStriking = () => {
    const list = striking.query.data ?? [];
    for (const item of list.slice(0, 10)) {
      stagingEngine.stage(projectId, {
        title: `Push query "${item.key}" from #${item.position?.toFixed(1) || "15"} to Page 1`,
        category: "Organic Search",
        source: "COMPETITOR_KEYWORD",
        priority: "HIGH",
        impact: `Ranked #${item.position?.toFixed(1) || "15"}. Moving to Page 1 captures significantly higher organic traffic.`,
        effortHours: 1.5,
        deliverable: `1. Audit page targeting "${item.key}".\n2. Integrate secondary semantic variations in H2s.\n3. Strengthen title tag click-through hook.\n4. Re-index page via Search Console.`,
        evidence: `Search Console telemetry: rank #${item.position?.toFixed(1) || "15"} with ${item.impressions?.toLocaleString() || 0} impressions`,
      });
    }
    setStagedKeywords((prev) => {
      const next = new Set(prev);
      list.slice(0, 10).forEach((item) => next.add(item.key));
      return next;
    });
  };

  const transactionalCount = useMemo(() => allQueries.filter((r) => detectSearchIntent(r.key) === "transactional").length, [allQueries]);
  const commercialCount = useMemo(() => allQueries.filter((r) => detectSearchIntent(r.key) === "commercial").length, [allQueries]);
  const informationalCount = useMemo(() => allQueries.filter((r) => detectSearchIntent(r.key) === "informational").length, [allQueries]);

  const qLower = search.toLowerCase().trim();

  // Sort helper
  function sortRows<T extends { clicks?: number; impressions?: number; position?: number; ctr?: number }>(
    list: T[],
    criteria: "clicks" | "impressions" | "position" | "ctr",
  ): T[] {
    const copy = [...list];
    if (criteria === "clicks") {
      copy.sort((a, b) => (b.clicks || 0) - (a.clicks || 0));
    } else if (criteria === "impressions") {
      copy.sort((a, b) => (b.impressions || 0) - (a.impressions || 0));
    } else if (criteria === "position") {
      copy.sort((a, b) => (a.position || 0) - (b.position || 0));
    } else if (criteria === "ctr") {
      copy.sort((a, b) => (b.ctr || 0) - (a.ctr || 0));
    }
    return copy;
  }

  const filteredTopRows = useMemo(() => {
    let list = [...allQueries];
    if (qLower) {
      list = list.filter((r) => r.key.toLowerCase().includes(qLower));
    }
    if (positionRange === "PAGE_1") {
      list = list.filter((r) => r.position <= 10);
    } else if (positionRange === "PAGE_2") {
      list = list.filter((r) => r.position > 10 && r.position <= 20);
    } else if (positionRange === "PAGE_3_PLUS") {
      list = list.filter((r) => r.position > 20);
    }
    if (intentFilter !== "ALL") {
      list = list.filter((r) => detectSearchIntent(r.key) === intentFilter);
    }
    return sortRows(list, sortBy);
  }, [allQueries, qLower, positionRange, intentFilter, sortBy]);

  const filteredPage2Rows = useMemo(() => {
    let list = striking.query.data ?? [];
    if (qLower) {
      list = list.filter((r) => r.key.toLowerCase().includes(qLower));
    }
    return sortRows(list, sortBy);
  }, [striking.query.data, qLower, sortBy]);

  const filteredCtrRows = useMemo(() => {
    let list = ctr.query.data ?? [];
    if (qLower) {
      list = list.filter((r) => r.key.toLowerCase().includes(qLower));
    }
    return sortRows(list, sortBy);
  }, [ctr.query.data, qLower, sortBy]);

  const filteredDecliningRows = useMemo(() => {
    let list = (declining.query.data ?? []).map((r) => ({
      key: r.query,
      query: r.query,
      clicks: r.currentClicks,
      impressions: r.impressions,
      ctr: r.impressions > 0 ? r.currentClicks / r.impressions : 0,
      position: r.currentPosition,
      previousPosition: r.previousPosition,
    }));
    if (qLower) {
      list = list.filter((r) => r.key.toLowerCase().includes(qLower));
    }
    return sortRows(list, sortBy);
  }, [declining.query.data, qLower, sortBy]);

  const filteredNewRows = useMemo(() => {
    let list = (movement.query.data?.new ?? []).map((r) => ({
      key: r.query,
      query: r.query,
      clicks: r.clicks,
      impressions: r.impressions,
      ctr: r.impressions > 0 ? r.clicks / r.impressions : 0,
      position: r.position,
    }));
    if (qLower) {
      list = list.filter((r) => r.key.toLowerCase().includes(qLower));
    }
    return sortRows(list, sortBy);
  }, [movement.query.data?.new, qLower, sortBy]);

  const filteredRisingRows = useMemo(() => {
    let list = movement.query.data?.rising ?? [];
    if (qLower) {
      list = list.filter((r) => r.query.toLowerCase().includes(qLower));
    }
    return list;
  }, [movement.query.data?.rising, qLower]);

  const filteredCannibalRows = useMemo(() => {
    let list = movement.query.data?.cannibalization ?? [];
    if (qLower) {
      list = list.filter(
        (c) =>
          c.query.toLowerCase().includes(qLower) ||
          c.pages.some((p) => p.page.toLowerCase().includes(qLower)),
      );
    }
    return list;
  }, [movement.query.data?.cannibalization, qLower]);

  const tabBadges: Partial<Record<Tab, number>> = {
    top: totalKeywords,
    new: movement.query.data?.new?.length,
    rising: movement.query.data?.rising?.length,
    page2: striking.query.data?.length,
    ctr: ctr.query.data?.length,
    declining: declining.query.data?.length,
    cannibalization: movement.query.data?.cannibalization?.length,
  };

  function handleExportCsv() {
    let rowsToExport: { key: string; clicks?: number; impressions?: number; ctr?: number; position?: number }[] = [];
    if (tab === "top") rowsToExport = filteredTopRows;
    else if (tab === "page2") rowsToExport = filteredPage2Rows;
    else if (tab === "ctr") rowsToExport = filteredCtrRows;
    else if (tab === "declining") rowsToExport = filteredDecliningRows;
    else if (tab === "new") rowsToExport = filteredNewRows;
    else if (tab === "rising") {
      rowsToExport = filteredRisingRows.map((r) => ({
        key: r.query,
        clicks: r.clicks,
        impressions: r.clicks ? r.clicks : 0,
        ctr: 0,
        position: r.position,
      }));
    }

    if (!rowsToExport.length) return;

    const headers = ["Query", "Intent", "Clicks", "Impressions", "CTR", "Position"];
    const csvContent = buildCsvRows(
      headers,
      rowsToExport.map((r) => [
        r.key || "",
        detectSearchIntent(r.key || ""),
        r.clicks ?? 0,
        r.impressions ?? 0,
        `${((r.ctr ?? 0) * 100).toFixed(2)}%`,
        Number((r.position ?? 0).toFixed(1)),
      ]),
      "\n",
    );

    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.setAttribute("download", `keywords-${tab}-${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  const empty = (
    <NoDataState
      compact
      title="No keywords for this period"
      missing="Search Console has no queries stored for this workspace and range."
      whyItMatters="Keywords come only from Search Console."
      actionRequired="Try a longer range, or use Refresh data above."
    />
  );

  const emptySearch = (
    <div className="p-8 text-center space-y-2">
      <p className="text-xs font-bold text-brand-950">No queries matching &quot;{search}&quot;</p>
      <p className="text-xs text-brand-500">Try adjusting your search terms or clear the filter.</p>
      <button
        type="button"
        onClick={() => setSearch("")}
        className="mt-1 rounded-lg border border-brand-200 bg-surface-2 px-3 py-1.5 text-xs font-semibold text-brand-700 hover:bg-surface-3 transition cursor-pointer"
      >
        Clear Search Filter
      </button>
    </div>
  );

  const risingCount = movement.query.data?.rising?.length ?? 0;
  const decliningCount = declining.query.data?.length ?? 0;
  const newCount = movement.query.data?.new?.length ?? 0;
  const strikingCount = striking.query.data?.length ?? strikingQueries.length;

  const syncSearchConsole = () => {
    if (!projectId || !searchConsoleConnected || googleRefresh.isPending) return;
    setSyncMessage(null);
    googleRefresh.mutate(
      { searchConsole: true, analytics: false },
      {
        onSuccess: (outcomes) => {
          const synced = outcomes.find((outcome) => outcome.name === "Search Console");
          setSyncMessage(
            synced?.rowsWritten
              ? `Search Console updated ${synced.rowsWritten.toLocaleString()} rows. This is the latest data Google has made available; recent traffic can take a few days to appear.`
              : "Search Console sync completed. No new rows were returned, so your saved traffic data remains available. Google may take a few days to publish recent data.",
          );
        },
        onError: (error) => setSyncMessage(`Search Console sync failed: ${error instanceof Error ? error.message : "Please try again."}`),
      },
    );
  };

  return (
    <div className="space-y-5">
      {/* ── EXECUTIVE SEARCH PERFORMANCE BAROMETER ── */}
      <div className="rounded-2xl border border-brand-200/80 bg-surface-1 p-4 shadow-2xs">
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-[14.5px] font-bold text-brand-950">
                    Search Performance
                  </h2>
                  <span className="rounded-full bg-brand-100 border border-brand-200/80 px-2.5 py-0.5 text-[10.5px] font-mono font-semibold text-brand-700">
                    {totalKeywords} tracked queries
                  </span>
                  {totalMissedClicks > 0 && (
                    <span className="rounded-full bg-warning-500/15 border border-warning-500/30 px-2.5 py-0.5 text-[10.5px] font-mono font-bold text-warning-800">
                      +{count(totalMissedClicks)} missed clicks
                    </span>
                  )}
                  {stagedKeywords.size > 0 && (
                    <span className="rounded-full bg-success-500/15 border border-success-500/30 px-2.5 py-0.5 text-[10.5px] font-mono font-bold text-success-700">
                      {stagedKeywords.size} saved to Action Plan
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-[11.5px] text-brand-400">
                  Latest available Google Search Console data. Recent search figures can take a few days to appear.
                </p>
                <p className="mt-1 text-[11px] text-brand-500" aria-live="polite">
                  {searchConsole?.dataState === "NO_DATA_AVAILABLE"
                    ? `${searchConsole.dataStatusMessage || "Connected property has no stored Search Console metrics."}${searchConsole.verifiedDomainMatch === false ? " Verify the selected property domain." : ""}`
                    : searchConsole?.dataState === "DATA_AVAILABLE" && searchConsole.dataPeriodStart && searchConsole.dataPeriodEnd
                      ? `Data available ${searchConsole.dataPeriodStart} to ${searchConsole.dataPeriodEnd}${searchConsole.lastSyncedAt ? ` · synced ${new Date(searchConsole.lastSyncedAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}` : ""}`
                      : searchConsole?.lastSyncedAt
                    ? `Last synced ${new Date(searchConsole.lastSyncedAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}`
                    : searchConsoleConnected ? "Not synced yet" : "Connect Search Console to load your search traffic."}
                  {syncMessage ? ` · ${syncMessage}` : ""}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {searchConsoleConnected ? (
                <button
                  type="button"
                  onClick={syncSearchConsole}
                  disabled={googleRefresh.isPending}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-brand-200/80 bg-surface-1 px-3 py-1.5 text-[11.5px] font-semibold text-brand-800 hover:bg-brand-50 disabled:cursor-not-allowed disabled:opacity-60 transition-colors shadow-2xs"
                >
                  <span>{googleRefresh.isPending ? "Syncing…" : "Sync Search Console"}</span>
                </button>
              ) : (
                <Link
                  href="/settings?tab=integrations"
                  className="inline-flex items-center rounded-lg border border-brand-200/80 bg-surface-1 px-3 py-1.5 text-[11.5px] font-semibold text-brand-800 hover:bg-brand-50 transition-colors shadow-2xs"
                >
                  {searchConsole?.status === "NEEDS_REAUTH" ? "Reconnect Search Console" : "Connect Search Console"}
                </Link>
              )}
              <Link
                href="/reports/google"
                className="inline-flex items-center gap-1.5 rounded-lg border border-brand-200/80 bg-surface-1 px-3 py-1.5 text-[11.5px] font-semibold text-brand-800 hover:bg-brand-50 transition-colors shadow-2xs"
              >
                <span>Full Report</span>
                <ArrowUpRight size={12} />
              </Link>
              <Link
                href="/fix-engine"
                className="inline-flex items-center gap-1.5 rounded-lg bg-signal-400 px-3.5 py-1.5 text-[11.5px] font-bold text-signal-ink shadow-xs transition-all hover:bg-signal-500 active:scale-[0.98]"
              >
                <Zap size={12} className="text-signal-ink" />
                <span>Action Plan</span>
                <ArrowUpRight size={12} />
              </Link>
              <Link
                href="/competitor-intelligence?tab=gaps"
                className="inline-flex items-center gap-1.5 rounded-lg border border-brand-200/80 bg-surface-1 px-3 py-1.5 text-[11.5px] font-semibold text-brand-800 hover:bg-brand-50 hover:text-brand-950 transition-colors shadow-2xs"
              >
                <span>Competitor Gaps</span>
                <ArrowUpRight size={12} />
              </Link>
            </div>
          </div>

          {/* SERP Rank Velocity & Fluctuation Beacons */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => handleTabChange("rising")}
              className="flex items-center justify-between rounded-xl border border-success-200/60 bg-success-50/40 p-2.5 text-left transition hover:bg-success-50/80 cursor-pointer"
            >
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-success-700 font-mono block">Rising Movers</span>
                <span className="text-base font-extrabold text-brand-950 font-mono">+{risingCount}</span>
                <span className="text-[10px] text-success-700 block font-mono">Gaining Rank</span>
              </div>
              <span className="h-2.5 w-2.5 rounded-full bg-success-500 shadow-2xs shrink-0" />
            </button>

            <button
              type="button"
              onClick={() => handleTabChange("declining")}
              className="flex items-center justify-between rounded-xl border border-warning-200/60 bg-warning-50/40 p-2.5 text-left transition hover:bg-warning-50/80 cursor-pointer"
            >
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-warning-800 font-mono block">At-Risk Dropping</span>
                <span className="text-base font-extrabold text-brand-950 font-mono">-{decliningCount}</span>
                <span className="text-[10px] text-warning-800 block font-mono">Needs Defense</span>
              </div>
              <span className="h-2.5 w-2.5 rounded-full bg-warning-500 shadow-2xs shrink-0" />
            </button>

            <button
              type="button"
              onClick={() => handleTabChange("new")}
              className="flex items-center justify-between rounded-xl border border-brand-200/80 bg-surface-2 p-2.5 text-left transition hover:bg-surface-3 cursor-pointer"
            >
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-brand-600 font-mono block">New Entrants</span>
                <span className="text-base font-extrabold text-brand-950 font-mono">+{newCount}</span>
                <span className="text-[10px] text-brand-500 block font-mono">Fresh Impressions</span>
              </div>
              <span className="h-2.5 w-2.5 rounded-full bg-signal-400 shadow-2xs shrink-0" />
            </button>

            <button
              type="button"
              onClick={() => handleTabChange("page2")}
              className="flex items-center justify-between rounded-xl border border-brand-200/80 bg-surface-2 p-2.5 text-left transition hover:bg-surface-3 cursor-pointer"
            >
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-brand-600 font-mono block">Striking Breakouts</span>
                <span className="text-base font-extrabold text-brand-950 font-mono">{strikingCount}</span>
                <span className="text-[10px] text-brand-500 block font-mono">Page 2 Cusp</span>
              </div>
              <span className="h-2.5 w-2.5 rounded-full bg-signal-400 shadow-2xs shrink-0" />
            </button>
          </div>


          {/* Intent Volume Cluster Radar Bar */}
          {totalKeywords > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-brand-200/60 pt-2.5 text-xs">
              <span className="font-semibold text-brand-700 text-[11px]">
                Search Intent Clusters:
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    handleTabChange("top");
                    setIntentFilter(intentFilter === "transactional" ? "ALL" : "transactional");
                  }}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-mono transition cursor-pointer",
                    intentFilter === "transactional"
                      ? "border-signal-400 bg-signal-400 text-signal-ink font-bold shadow-2xs"
                      : "border-brand-200 bg-surface-2 text-brand-700 hover:text-brand-950 hover:bg-surface-3"
                  )}
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-signal-ink" />
                  <span>Transactional: {transactionalCount} ({totalKeywords > 0 ? Math.round((transactionalCount / totalKeywords) * 100) : 0}%)</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    handleTabChange("top");
                    setIntentFilter(intentFilter === "commercial" ? "ALL" : "commercial");
                  }}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-mono transition cursor-pointer",
                    intentFilter === "commercial"
                      ? "border-signal-400 bg-signal-400 text-signal-ink font-bold shadow-2xs"
                      : "border-brand-200 bg-surface-2 text-brand-700 hover:text-brand-950 hover:bg-surface-3"
                  )}
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-brand-400" />
                  <span>Commercial: {commercialCount} ({totalKeywords > 0 ? Math.round((commercialCount / totalKeywords) * 100) : 0}%)</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    handleTabChange("top");
                    setIntentFilter(intentFilter === "informational" ? "ALL" : "informational");
                  }}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-mono transition cursor-pointer",
                    intentFilter === "informational"
                      ? "border-signal-400 bg-signal-400 text-signal-ink font-bold shadow-2xs"
                      : "border-brand-200 bg-surface-2 text-brand-700 hover:text-brand-950 hover:bg-surface-3"
                  )}
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-brand-300" />
                  <span>Informational: {informationalCount} ({totalKeywords > 0 ? Math.round((informationalCount / totalKeywords) * 100) : 0}%)</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ── VISUAL SERP RANK DISTRIBUTION & OPPORTUNITY CHARTS ── */}
      <OrganicSearchCharts
        allQueries={allQueries}
        strikingQueries={striking.query.data ?? strikingQueries}
        ctrOpportunities={ctr.query.data ?? []}
        onSelectTab={(nextTab) => handleTabChange(nextTab)}
      />

      {/* ── TOP 5 PAGES: TRENDING UP VS NEEDS ATTENTION ── */}
      {gscPagesQuery.data && gscPagesQuery.data.length > 0 && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="rounded-2xl border border-brand-200 bg-surface-1 p-5 shadow-2xs">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <TrendingUp size={15} className="text-success-600" />
                <h3 className="text-sm font-bold text-brand-950">Top 5 Pages · Trending Up</h3>
              </div>
              <span className="text-[11px] font-mono text-brand-400">Highest clicks · 28d</span>
            </div>
            <div className="space-y-2">
              {trendingUpPages.map((p, i) => (
                <div
                  key={p.key}
                  className="flex items-center justify-between gap-3 rounded-xl border border-brand-200/70 bg-surface-2/60 px-3 py-2 text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-mono text-[10px] font-bold text-brand-400 w-4">{i + 1}.</span>
                    <span className="truncate font-medium text-brand-900" title={p.key}>
                      {p.key.replace(/^https?:\/\/[^/]+/, "") || "/"}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 shrink-0 font-mono text-[11px]">
                    <span className="font-bold text-success-700">{count(p.clicks)} clicks</span>
                    <span className="text-brand-500">pos {p.position != null ? p.position.toFixed(1) : "—"}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-brand-200 bg-surface-1 p-5 shadow-2xs">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <TrendingDown size={15} className="text-warning-600" />
                <h3 className="text-sm font-bold text-brand-950">Top 5 Pages · Trending Down / Low Clicks</h3>
              </div>
              <span className="text-[11px] font-mono text-brand-400">High impressions, low clicks</span>
            </div>
            <div className="space-y-2">
              {trendingDownPages.map((p, i) => (
                <div
                  key={p.key}
                  className="flex items-center justify-between gap-3 rounded-xl border border-brand-200/70 bg-surface-2/60 px-3 py-2 text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-mono text-[10px] font-bold text-brand-400 w-4">{i + 1}.</span>
                    <span className="truncate font-medium text-brand-900" title={p.key}>
                      {p.key.replace(/^https?:\/\/[^/]+/, "") || "/"}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 shrink-0 font-mono text-[11px]">
                    <span className="font-bold text-warning-700">{count(p.clicks)} clicks</span>
                    <span className="text-brand-500">{count(p.impressions)} impr</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ── TOP KPI SUMMARY GRID ── */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-2xl border border-brand-200 bg-surface-1 p-4 shadow-2xs flex items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-signal-400 text-signal-ink font-bold">
            <Hash size={18} />
          </span>
          <div>
            <p className="text-[11px] font-semibold text-brand-400">Queries Shown (up to 100)</p>
            <p className="font-mono text-xl font-bold text-brand-950">{totalKeywords}</p>
          </div>
        </div>

        <div className="rounded-2xl border border-brand-200 bg-surface-1 p-4 shadow-2xs flex items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-surface-2 text-brand-700 border border-brand-200 font-bold">
            <MousePointerClick size={18} />
          </span>
          <div>
            <p className="text-[11px] font-semibold text-brand-400">Total Organic Clicks</p>
            <p className="font-mono text-xl font-bold text-brand-950">{totalClicks == null ? "—" : count(totalClicks)}</p>
          </div>
        </div>

        <div className="rounded-2xl border border-brand-200 bg-surface-1 p-4 shadow-2xs flex items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-surface-2 text-brand-700 border border-brand-200 font-bold">
            <BarChart2 size={18} />
          </span>
          <div>
            <p className="text-[11px] font-semibold text-brand-400">Total Impressions</p>
            <p className="font-mono text-xl font-bold text-brand-950">{totalImpressions == null ? "—" : count(totalImpressions)}</p>
          </div>
        </div>

        <div className="rounded-2xl border border-brand-200 bg-surface-1 p-4 shadow-2xs flex items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-signal-400/20 text-brand-950 border border-brand-200 font-bold">
            <TrendingUp size={18} />
          </span>
          <div>
            <p className="text-[11px] font-semibold text-brand-400">Average Position</p>
            <p className="font-mono text-xl font-bold text-brand-950">#{avgPosition}</p>
          </div>
        </div>
      </div>

      {/* ── FILTER TABS & SEARCH BAR ── */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Keyword lists">
          {TABS.map((t) => {
            const badgeCount = tabBadges[t.id];
            return (
              <Chip key={t.id} active={tab === t.id} onClick={() => handleTabChange(t.id)}>
                <span>{t.label}</span>
                {badgeCount !== undefined && badgeCount > 0 && (
                  <span
                    className={cn(
                      "ml-1.5 rounded-full px-1.5 py-0.2 font-mono text-[10px]",
                      tab === t.id
                        ? "bg-signal-ink/20 text-signal-ink font-bold"
                        : "bg-surface-3 text-brand-600 font-semibold",
                    )}
                  >
                    {badgeCount}
                  </span>
                )}
              </Chip>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[220px]">
            <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-brand-400 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search across keywords…"
              className="w-full rounded-xl border border-brand-200 bg-surface-2 py-1.5 pl-8 pr-7 text-xs text-brand-950 placeholder:text-brand-400 focus:outline-none focus:border-brand-400"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-brand-400 hover:text-brand-950 cursor-pointer"
                title="Clear search"
              >
                ✕
              </button>
            )}
          </div>

          {tab !== "ideas" && (
            <button
              type="button"
              onClick={handleExportCsv}
              title="Download CSV export"
              className="inline-flex items-center gap-1.5 rounded-xl border border-brand-200 bg-surface-2 px-3 py-1.5 text-xs font-semibold text-brand-700 transition hover:bg-surface-3 hover:text-brand-950 cursor-pointer"
            >
              <Download size={13} className="text-brand-500" />
              <span>Export CSV</span>
            </button>
          )}
        </div>
      </div>

      {/* ── SORT & POSITION SUB-BAR ── */}
      {(tab === "top" || tab === "page2" || tab === "ctr" || tab === "declining" || tab === "new") && (
        <div className="flex flex-col gap-2.5 rounded-2xl border border-brand-200 bg-surface-1 px-4 py-2.5 text-xs shadow-2xs">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {tab === "top" ? (
                <>
                  <span className="mr-1 text-[11px] font-semibold text-brand-400">Position:</span>
                  {([
                    { id: "ALL", label: `All (${totalKeywords})` },
                    { id: "PAGE_1", label: `Page 1: #1–#10 (${page1Count})` },
                    { id: "PAGE_2", label: `Striking: #11–#20 (${page2Count})` },
                    { id: "PAGE_3_PLUS", label: `Page 3+: #21+ (${page3Count})` },
                  ] as const).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setPositionRange(p.id)}
                      className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer ${
                        positionRange === p.id
                          ? "bg-signal-400 text-signal-ink font-bold shadow-xs"
                          : "border border-brand-200 bg-surface-2 text-brand-700 hover:text-brand-950 hover:bg-surface-3"
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </>
              ) : (
                <span className="text-xs text-brand-500 font-medium">
                  {tab === "page2" && "Queries ranking on page 2 (#11–#20) with high striking distance potential"}
                  {tab === "ctr" && "Queries getting fewer clicks than expected for their position"}
                  {tab === "declining" && "Queries that dropped in position compared to the previous period"}
                  {tab === "new" && "Queries that gained impressions this period and had none previously"}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <span className="text-[11px] font-semibold text-brand-400">Sort by:</span>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as "clicks" | "impressions" | "position" | "ctr")}
                className="rounded-lg border border-brand-200 bg-surface-2 px-2.5 py-1 text-xs font-semibold text-brand-800 outline-none focus:border-brand-400 cursor-pointer"
              >
                <option value="clicks">Clicks (Highest first)</option>
                <option value="impressions">Impressions (Highest first)</option>
                <option value="position">Position (Best rank first)</option>
                <option value="ctr">CTR (Highest first)</option>
              </select>
            </div>
          </div>

          {tab === "top" && (
            <div className="flex flex-wrap items-center gap-1.5 border-t border-brand-200/60 pt-2">
              <span className="mr-1 text-[11px] font-semibold text-brand-400">Search Intent:</span>
              {([
                { id: "ALL", label: `All Intents (${totalKeywords})` },
                { id: "transactional", label: `Transactional (${transactionalCount})` },
                { id: "commercial", label: `Commercial (${commercialCount})` },
                { id: "informational", label: `Informational (${informationalCount})` },
              ] as const).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setIntentFilter(item.id)}
                  className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold transition cursor-pointer ${
                    intentFilter === item.id
                      ? "bg-signal-400 text-signal-ink font-bold shadow-xs"
                      : "border border-brand-200 bg-surface-2 text-brand-700 hover:text-brand-950 hover:bg-surface-3"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ── STRIKING DISTANCE OPPORTUNITY DOCK ── */}
      {tab === "top" && strikingQueries.length > 0 && positionRange !== "PAGE_2" && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-warning-500/30 bg-warning-500/5 p-4 shadow-2xs">
          <div className="flex items-start sm:items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-warning-500/15 text-warning-700">
              <Target size={18} aria-hidden="true" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-brand-950">
                  {strikingQueries.length} High-ROI Striking Distance Queries
                </span>
                <span className="rounded-md border border-warning-500/30 bg-warning-500/20 px-1.5 py-0.2 font-mono text-[10px] font-bold text-warning-800">
                  Positions #11–#20
                </span>
              </div>
              <p className="mt-0.5 text-[11.5px] text-brand-600">
                These queries are sitting on Page 2 and already generated {count(strikingImpressions)} search impressions. Minor on-page title and schema optimizations can push them to Page 1 for high organic click lift.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPositionRange("PAGE_2")}
              className="inline-flex items-center gap-1.5 rounded-xl border border-warning-500/40 bg-surface-1 px-3 py-1.5 text-xs font-semibold text-warning-800 hover:bg-warning-500/10 transition shadow-2xs cursor-pointer shrink-0"
            >
              <span>Filter Striking Queries</span>
              <ArrowUpDown size={12} />
            </button>
            <button
              type="button"
              onClick={handleStageAllStriking}
              className="inline-flex items-center gap-1.5 rounded-xl bg-signal-400 px-3 py-1.5 text-xs font-bold text-signal-ink shadow-xs transition hover:bg-signal-500 active:scale-[0.98] cursor-pointer shrink-0"
            >
              <span>Add Top Striking to Action Plan</span>
            </button>
          </div>
        </div>
      )}

      <Panel title={current.label} subtitle={current.about}>
        {tab === "ideas" && <KeywordIdeasView />}
        {tab === "top" && (
          <Gate query={top.query} what="keywords">
            {() =>
              filteredTopRows.length === 0 ? (
                search.trim() ? emptySearch : empty
              ) : (
                <SearchRowsTable
                  rows={filteredTopRows}
                  label="Query"
                  extra={[
                    {
                      header: "Breakout Potential",
                      cell: (row) => {
                        const b = calculateBreakout(row.position);
                        return (
                          <div className="flex items-center gap-1.5 font-mono">
                            <span className={cn("rounded-md border px-2 py-0.5 text-[10px] font-bold", b.tone)}>
                              {b.label}
                            </span>
                          </div>
                        );
                      },
                    },
                    {
                      header: "Action",
                      cell: (row) => {
                        const isStaged = stagedKeywords.has(row.key);
                        const aiState = aiBadgeForQuery(row.key);
                        return (
                          <div className="flex flex-wrap items-center gap-2">
                            {aiState && (
                              <span
                                title={aiState === "CITED" ? "Brand cited in related AI Visibility answer" : "Related AI Visibility prompt did not cite your brand"}
                                className={cn(
                                  "inline-flex items-center gap-1 rounded-sm border px-1.5 py-0.5 font-sans text-[10px] font-semibold",
                                  aiState === "CITED"
                                    ? "border-success-200 bg-success-50 text-success-700"
                                    : "border-warning-200 bg-warning-50 text-warning-800",
                                )}
                              >
                                {aiState === "CITED" ? "AI Cited" : "AI Gap"}
                              </span>
                            )}
                            {isStaged ? (
                              <span className="inline-flex items-center gap-1 rounded-sm border border-success-200 bg-success-50 px-2 py-0.5 text-[10px] font-semibold text-success-700">
                                <CheckCircle2 size={10} className="text-success-600" />
                                <span>Staged</span>
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleStageKeyword(row.key, row.position, row.position <= 20 ? "PAGE_2_STRIKING" : "LOW_CTR")}
                                className="inline-flex items-center gap-1 rounded-sm border border-brand-200 bg-surface-2 px-2 py-1 text-[10.5px] font-semibold text-brand-800 hover:bg-surface-3 hover:text-brand-950 transition cursor-pointer"
                              >
                                <span>Stage Fix</span>
                              </button>
                            )}
                            <Link
                              href={contentStudioHref(row.key, "SEO Optimization Guide")}
                              className="inline-flex items-center gap-1 rounded-sm border border-brand-200 bg-surface-1 px-2 py-1 text-[10.5px] font-medium text-accent-700 hover:bg-surface-2 transition"
                            >
                              <FileText size={10} />
                              <span>Draft</span>
                            </Link>
                          </div>
                        );
                      },
                    },
                  ]}
                />
              )
            }
          </Gate>
        )}
        {(tab === "new" || tab === "rising" || tab === "cannibalization") && (
          <Gate query={movement.query} what="keyword movement">
            {(m) => {
              if (m === null) return empty;
              const rules = m.rules;
              if (tab === "new" || tab === "rising") {
                const list = tab === "new" ? m.new : m.rising;
                if (list === null)
                  return (
                    <EmptyNote>
                      There is no earlier period stored to compare with, so nothing can be called {tab}. It appears once a second period of Search Console history exists.
                    </EmptyNote>
                  );
                if (list.length === 0) return <EmptyNote>No query qualifies in this period.</EmptyNote>;
                return tab === "new" ? (
                  filteredNewRows.length === 0 ? (
                    emptySearch
                  ) : (
                    <>
                      <SearchRowsTable rows={filteredNewRows} label="Query" />
                      <Caveat>New means at least {count(rules.minImpressions)} impressions this period and none in the previous one.</Caveat>
                    </>
                  )
                ) : (
                  filteredRisingRows.length === 0 ? (
                    emptySearch
                  ) : (
                    <>
                      <Table minWidth={720}>
                        <thead>
                          <tr>
                            <Th>Query</Th>
                            <Th align="right">Clicks before</Th>
                            <Th align="right">Clicks now</Th>
                            <Th align="right">Change</Th>
                            <Th align="right">Position before</Th>
                            <Th align="right">Position now</Th>
                          </tr>
                        </thead>
                        <tbody>
                          {filteredRisingRows.map((r) => (
                            <Tr key={r.query}>
                              <Td>
                                <span className="block max-w-[320px] truncate text-[12px] text-brand-950 font-medium" title={r.query}>
                                  {r.query}
                                </span>
                              </Td>
                              <Td align="right">{count(r.previousClicks)}</Td>
                              <Td align="right">{count(r.clicks)}</Td>
                              <Td align="right">
                                <span className="font-mono text-[11px] text-success-600 font-bold">
                                  +{count(r.clicksChange)}
                                  {r.clicksChangePct !== null ? ` (${Math.round(r.clicksChangePct)}%)` : ""}
                                </span>
                              </Td>
                              <Td align="right">{position(r.previousPosition)}</Td>
                              <Td align="right">{position(r.position)}</Td>
                            </Tr>
                          ))}
                        </tbody>
                      </Table>
                      <Caveat>
                        Rising means {rules.risingMinExtraClicks}+ more clicks and {rules.risingMinPct}%+ growth, or a gain of {rules.risingMinPlaces}+ places, on queries with at least {count(rules.minImpressions)} impressions.
                      </Caveat>
                    </>
                  )
                );
              }
              if (m.cannibalization === null)
                return <EmptyNote>The query-by-page data has not been fetched yet. Use Refresh data above.</EmptyNote>;
              if (m.cannibalization.length === 0)
                return <EmptyNote>No query is split across competing pages.</EmptyNote>;
              return (
                filteredCannibalRows.length === 0 ? (
                  emptySearch
                ) : (
                  <>
                    <ul className="divide-y divide-brand-200/80">
                      {filteredCannibalRows.slice(0, 30).map((c) => (
                        <li key={c.query} className="px-4 py-3 hover:bg-surface-2/40 transition-colors">
                          <div className="flex flex-wrap items-baseline justify-between gap-2">
                            <span className="text-[13px] font-semibold text-brand-950">{c.query}</span>
                            <span className="text-[11px] text-brand-500 font-mono">
                              {count(c.impressions)} impressions · {count(c.clicks)} clicks
                            </span>
                          </div>
                          <ul className="mt-2 space-y-1.5">
                            {c.pages.map((p) => (
                              <li key={p.page} className="flex items-center gap-3 text-[11.5px]">
                                <span className="w-12 shrink-0 font-mono font-bold text-signal-ink bg-signal-400/20 px-1.5 py-0.5 rounded text-[10.5px]">
                                  {percent(p.share, 0)}
                                </span>
                                <span className="min-w-0 flex-1 truncate font-mono text-brand-900" title={p.page}>
                                  {pathOf(p.page)}
                                </span>
                                <span className="shrink-0 text-brand-500 font-mono">
                                  pos {position(p.position)} · {count(p.clicks)} clicks
                                </span>
                              </li>
                            ))}
                          </ul>
                        </li>
                      ))}
                    </ul>
                    <Caveat>
                      A query is listed when it has {count(rules.cannibalMinQueryImpressions)}+ impressions and two or more pages each hold {percent(rules.cannibalMinPageShare, 0)}+ of them. Splitting is not always a problem; check whether the pages serve the same intent.
                    </Caveat>
                  </>
                )
              );
            }}
          </Gate>
        )}
        {tab === "page2" && (
          <Gate query={striking.query} what="page-2 opportunities">
            {(rows) =>
              rows.length === 0 ? (
                <EmptyNote>No queries are currently in striking distance.</EmptyNote>
              ) : filteredPage2Rows.length === 0 ? (
                emptySearch
              ) : (
                <>
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11.5px] text-brand-500">
                      {filteredPage2Rows.length} striking distance queries with Page 1 lift potential
                    </span>
                    <button
                      type="button"
                      onClick={handleStageAllStriking}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-signal-400 px-3 py-1.5 text-xs font-bold text-signal-ink shadow-xs transition hover:bg-signal-500 active:scale-[0.98] cursor-pointer"
                    >
                      <Zap size={11} className="text-signal-ink" />
                      <span>Add All to Action Plan</span>
                    </button>
                  </div>
                  <SearchRowsTable
                    rows={filteredPage2Rows}
                    label="Query"
                    extra={[
                      {
                        header: "Breakout Probability",
                        cell: (r) => {
                          const b = calculateBreakout(r.position);
                          return (
                            <div className="flex items-center gap-1.5 font-mono">
                              <span className={cn("rounded-md border px-2 py-0.5 text-[10px] font-bold", b.tone)}>
                                {b.label}
                              </span>
                            </div>
                          );
                        },
                      },
                      {
                        header: "Action",
                        cell: (r) => (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleStageKeyword(r.key, r.position, "PAGE_2_STRIKING")}
                              className="inline-flex items-center gap-1 rounded-lg border border-brand-200/80 bg-surface-1 px-2.5 py-1 text-[10.5px] font-bold text-brand-800 hover:bg-brand-50 hover:text-brand-950 transition-colors shadow-2xs cursor-pointer active:scale-[0.98]"
                            >
                              <span>{stagedKeywords.has(r.key) ? "Staged ✓" : "Stage Fix"}</span>
                            </button>
                            <Link
                              href={contentStudioHref(r.key, "Page-1 Breakout Guide")}
                              className="inline-flex items-center gap-1 rounded-lg border border-brand-200 bg-surface-1 px-2 py-1 text-[10.5px] font-semibold text-accent-700 hover:bg-surface-2 transition"
                            >
                              <FileText size={10} />
                              <span>Draft Content</span>
                            </Link>
                          </div>
                        ),
                      },
                    ]}
                  />
                  <Caveat>
                    Selected by position {rows[0].criteria.minPosition}–{rows[0].criteria.maxPosition} with at least {count(rows[0].criteria.minImpressions)} impressions in the last {rows[0].criteria.days} days.
                  </Caveat>
                </>
              )
            }
          </Gate>
        )}
        {tab === "ctr" && (
          <Gate query={ctr.query} what="low CTR queries">
            {(rows) =>
              rows.length === 0 ? (
                <EmptyNote>{allQueries.length ? "No queries met the low CTR report criteria." : "Insufficient query data to assess CTR."}</EmptyNote>
              ) : filteredCtrRows.length === 0 ? (
                emptySearch
              ) : (
                <>
                  <SearchRowsTable
                    rows={filteredCtrRows}
                    label="Query"
                    extra={[
                      { header: "Expected CTR", cell: (r) => percent((r as (typeof rows)[number]).expectedCtr) },
                      { header: "Missed clicks", cell: (r) => count((r as (typeof rows)[number]).estimatedMissedClicks) },
                      {
                        header: "Action",
                        cell: (r) => (
                          <button
                            type="button"
                            onClick={() => handleStageKeyword(r.key, r.position, "LOW_CTR")}
                            className="inline-flex items-center gap-1 rounded-lg border border-brand-200/80 bg-surface-1 px-2.5 py-1 text-[10.5px] font-bold text-brand-800 hover:bg-brand-50 hover:text-brand-950 transition-colors shadow-2xs cursor-pointer active:scale-[0.98]"
                          >
                            <span>{stagedKeywords.has(r.key) ? "Staged ✓" : "Stage Fix"}</span>
                          </button>
                        ),
                      },
                    ]}
                  />
                  <Caveat>Missed clicks are an estimate from typical CTR by position, not a measured figure.</Caveat>
                </>
              )
            }
          </Gate>
        )}
        {tab === "declining" && (
          <Gate query={declining.query} what="declining keywords">
            {(rows) =>
              rows.length === 0 ? (
                <EmptyNote>No query lost ground against the previous period, or there is not enough stored history to compare.</EmptyNote>
              ) : filteredDecliningRows.length === 0 ? (
                emptySearch
              ) : (
                <SearchRowsTable
                  rows={filteredDecliningRows}
                  label="Query"
                  extra={[
                    {
                      header: "Position before",
                      cell: (r) => position((r as { previousPosition?: number | null }).previousPosition ?? null),
                    },
                    {
                      header: "Action",
                      cell: (r) => (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleStageKeyword(r.key, r.position, "DECLINING")}
                            className="inline-flex items-center gap-1 rounded-lg border border-brand-200/80 bg-surface-1 px-2.5 py-1 text-[10.5px] font-bold text-brand-800 hover:bg-brand-50 hover:text-brand-950 transition-colors shadow-2xs cursor-pointer active:scale-[0.98]"
                          >
                            <span>{stagedKeywords.has(r.key) ? "Staged ✓" : "Stage Defense"}</span>
                          </button>
                          <Link
                            href={contentStudioHref(r.key, "Ranking Defense Refresh")}
                            className="inline-flex items-center gap-1 rounded-lg border border-brand-200 bg-surface-1 px-2 py-1 text-[10.5px] font-semibold text-accent-700 hover:bg-surface-2 transition"
                          >
                            <FileText size={10} />
                            <span>Draft Content</span>
                          </Link>
                        </div>
                      ),
                    },
                  ]}
                />
              )
            }
          </Gate>
        )}
      </Panel>
    </div>
  );
}
