"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { allCrawlRows } from "@/lib/all-crawl-rows";
import Link from "next/link";
import { ArrowRight, ChevronRight, Gauge, Home, Loader2, RefreshCw, Square, X, Zap } from "lucide-react";

import { cn, formatRelativeTime } from "@/lib/utils";
import { api, type CrawlPage } from "@/lib/api-client";
import { crawlPageTotal } from "@/lib/crawl-page-total";
import { useSubscription, DEFAULT_SUBSCRIPTION_LIMITS } from "@/lib/subscription-engine";
import {
  useCrawlHistory,
  useCancelCrawl,
  useIssueCounts,
  useIssueGroups,
  useLatestCrawl,
  usePortfolio,
  useWorkspace,
} from "@/hooks/use-growthx";
import { QueryState } from "@/components/ui/query-state";
import { StatusNote } from "@/components/ui/console";
import { AuditReportTab } from "@/components/website/tabs/audit-report-tab";

import { TechnicalSeoTab } from "@/components/website/tabs/technical-seo-tab";
import { AiReadinessTab } from "@/components/website/tabs/ai-readiness-tab";
import { PerformanceTab } from "@/components/website/tabs/performance-tab";
import { PagesTab } from "@/components/website/tabs/pages-tab";
import { ContentTab } from "@/components/website/tabs/content-tab";
import { IssuesTab } from "@/components/website/tabs/issues-tab";
import { PageXrayDrawer } from "@/components/website/page-xray-drawer";
import { RootCauseSimulator } from "@/components/website/root-cause-simulator";
import { CrawlDiffRibbon } from "@/components/website/crawl-diff-ribbon";

import { computeCrawlSummary } from "@/lib/crawl-summary";
import type { WebsiteTabId as TabId } from "@/components/website/tabs/tab-id";

function WebsiteAuditClient() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const queryDomain = searchParams.get("domain");
  const tabParam = searchParams.get("tab");

  const { orgId, projectId, projects } = useWorkspace();
  const portfolio = usePortfolio(orgId);
  const { subscription, plan, canUseFixEngine } = useSubscription(orgId);
  const crawlCap = subscription ? subscription.limits.crawlPages : DEFAULT_SUBSCRIPTION_LIMITS.crawlPages;

  const clients = portfolio.data?.clients ?? [];
  const activeProject = projects.find((p) => p.id === projectId);
  const client = queryDomain
    ? (clients.find((c) => c.domain === queryDomain) ?? null)
    : (clients.find((c) => c.projectId === projectId) ?? null);
  const auditProjectId = queryDomain ? (client?.projectId ?? projectId) : projectId;
  const auditDomain = queryDomain ?? activeProject?.name ?? client?.domain ?? null;

  const crawl = useLatestCrawl(auditDomain);
  const crawlInProgress = crawl.data?.status === "PENDING" || crawl.data?.status === "RUNNING";
  const cancelCrawl = useCancelCrawl(auditDomain);
  const issues = useQuery({queryKey:["audit-all-issues",crawl.data?.id],queryFn:()=>allCrawlRows((page)=>api.getCrawlIssues(crawl.data!.id,{page,limit:200})),enabled:!!crawl.data?.id,refetchInterval:crawlInProgress?4000:false});
  const pages = useQuery({queryKey:["audit-all-pages",crawl.data?.id],queryFn:()=>allCrawlRows((page)=>api.getCrawlPages(crawl.data!.id,{page,limit:200})),enabled:!!crawl.data?.id,refetchInterval:crawlInProgress?4000:false});
  const history = useCrawlHistory(auditDomain, 12);
  // Counts come from the one endpoint every screen shares. The lists below are
  // fetched a page at a time — 100 rows — so their length is a page size, not a
  // count. Reading it as one is how this screen said 100 issues while the
  // dashboard, reading the real total, said 156.
  const issueCounts = useIssueCounts(auditProjectId);
  const counts = issueCounts.data ?? null;
  // True affected-page counts per problem, for the printed report.
  const issueGroups = useIssueGroups(auditProjectId);

  const VALID_TABS: TabId[] = [
    "ai-readiness",
    "performance",
    "pages",
    "content",
    "issues",
    "report",
  ];

  const activeTab: TabId = tabParam && (VALID_TABS as string[]).includes(tabParam)
    ? (tabParam as TabId)
    : "pages";

  useEffect(() => {
    if (tabParam === "overview" || tabParam === "technical-seo") {
      const params = new URLSearchParams(searchParams.toString());
      params.set("tab", "pages");
      router.replace(`${pathname}?${params.toString()}`, { scroll: false });
    }
  }, [tabParam, pathname, router, searchParams]);
  const [crawling, setCrawling] = useState(false);
  const [crawlActionError, setCrawlActionError] = useState<string | null>(null);
  const [showLogsModal, setShowLogsModal] = useState(false);
  const [xrayPage, setXrayPage] = useState<CrawlPage | null>(null);

  function selectTab(tab: TabId) {
    const params = new URLSearchParams(searchParams.toString());
    params.set("tab", tab);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  }

  const allIssues = issues.data?.data ?? [];
  const allPages = pages.data?.data ?? [];
  const totalPages = crawlPageTotal(crawl.data?.pagesCrawled, pages.data?.meta.total, allPages.length);
  const qualityDiagnostics = crawl.data?.qualityDiagnostics ?? issues.data?.meta?.qualityDiagnostics ?? null;
  const historyRuns = history.data ?? [];

  const effectiveHealthScore = useMemo(() => {
    if (allPages.length === 0) return crawl.data?.healthScore ?? null;
    const summary = computeCrawlSummary({
      pages: allPages.map((p) => ({
        url: p.url,
        statusCode: p.statusCode,
        indexability: p.indexability ?? null,
        canonicalUrl: p.canonicalUrl ?? null,
        blockedSuspected: p.blockedSuspected ?? null,
        jsRequired: p.jsRequired ?? null,
      })),
      issues: allIssues.map((i) => ({
        issueType: i.issueType,
        severity: i.severity,
        confidence: i.confidence ?? null,
        affectedUrl: i.affectedUrl,
      })),
    });
    return summary.health.status === "INSUFFICIENT_DATA" ? null : summary.health.score;
  }, [allPages, allIssues, crawl.data?.healthScore]);

  // Duration computation
  const crawlDuration = useMemo(() => {
    if (qualityDiagnostics?.durationSeconds != null) {
      const s = qualityDiagnostics.durationSeconds;
      return s >= 60 ? `${Math.round(s / 60)} minutes` : `${s} seconds`;
    }
    if (crawl.data?.startedAt && crawl.data?.finishedAt) {
      const ms = new Date(crawl.data.finishedAt).getTime() - new Date(crawl.data.startedAt).getTime();
      const mins = Math.round(ms / 60000);
      return mins >= 1 ? `${mins} minutes` : `${Math.max(1, Math.round(ms / 1000))} seconds`;
    }
    return null;
  }, [crawl.data, qualityDiagnostics]);

  // Sync refetch when completed
  const { refetch: refetchHistory } = history;
  const { refetch: refetchIssues } = issues;
  const { refetch: refetchPages } = pages;
  const { refetch: refetchPortfolio } = portfolio;

  useEffect(() => {
    if (crawl.data?.status === "COMPLETED") {
      refetchHistory();
      refetchIssues();
      refetchPages();
      refetchPortfolio();
    }
  }, [crawl.data?.status, refetchHistory, refetchIssues, refetchPages, refetchPortfolio]);

  async function handleReCrawl() {
    if (!auditDomain || crawling || crawlInProgress) return;
    setCrawlActionError(null);
    setCrawling(true);
    try {
      await api.startCrawl({
        domain: auditDomain,
        maxDepth: 20,
        maxConcurrency: 10,
        useSitemap: true,
      });
      await crawl.refetch();
      await history.refetch();
    } catch (error) {
      setCrawlActionError(
        error instanceof Error ? error.message : "The website check could not start. Please try again.",
      );
    } finally {
      setCrawling(false);
    }
  }

  async function handleStopCrawl() {
    if (!crawl.data?.id || cancelCrawl.isPending) return;
    setCrawlActionError(null);
    try {
      await cancelCrawl.mutateAsync(crawl.data.id);
      await crawl.refetch();
    } catch (error) {
      setCrawlActionError(error instanceof Error ? error.message : "The website check could not be stopped. Please try again.");
    }
  }

  // Client display name (e.g. Aiva Enterprises)
  const clientName = client?.name || client?.domain || "Website";

  // Tab configurations matching designs
  const tabs: {
    id: TabId;
    label: string;
    badge?: string | number;
    badgeTone?: "danger" | "info" | "default";
  }[] = [
    { id: "ai-readiness", label: "AI & Link Equity", badge: "New", badgeTone: "info" },
    { id: "performance", label: "Speed" },
    {
      id: "pages",
      label: "Pages",
      badge: totalPages > 0 ? totalPages : undefined,
      badgeTone: "info",
    },
    { id: "content", label: "Content" },
    { id: "issues", label: "Problems to fix" },
    { id: "report", label: "Full Report" },
  ];

  // Dynamic Header Titles and Subtitles based on Active Tab
  const headerContent = {
    "technical-seo": {
      title: "Technical Health",
      subtitle: "Crawl health, indexability, and SEO checks.",
    },
    "ai-readiness": {
      title: "AI Search & Link Architecture",
      subtitle: "AI crawler access, link equity, and llms.txt.",
    },
    performance: {
      title: "Speed & Vitals",
      subtitle: "Core Web Vitals and page speed.",
    },
    pages: {
      title: "Pages",
      subtitle: "Discovered URLs, crawl status, and indexability.",
    },
    content: {
      title: "Content & Meta",
      subtitle: "Titles, descriptions, headings, and page structure.",
    },
    issues: {
      title: "Problems to Fix",
      subtitle: "Clear explanations and steps to fix each issue.",
    },
    report: {
      title: "Audit Report",
      subtitle: "Key findings and health metrics for this website.",
    },
  }[activeTab];

  return (
    <div className="space-y-5 pb-10">
      {/* Top Header & Breadcrumb */}
      <div className="space-y-2">
        {/* Breadcrumb row */}
        <div className="flex items-center gap-1.5 text-xs text-brand-400">
          <Home size={13} className="text-brand-400" />
          <span className="font-medium text-brand-300">{clientName}</span>
          <ChevronRight size={12} className="text-brand-400" />
          <span>Website Audit</span>
          <ChevronRight size={12} className="text-brand-400" />
          <span className="font-semibold text-brand-950">
            {tabs.find((t) => t.id === activeTab)?.label ?? activeTab.replace(/-/g, " ")}
          </span>
        </div>

        {/* Main Title & Action Buttons Row */}
        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4 pt-1">
          <div className="space-y-1 min-w-0">
            <h1 className="text-2xl font-bold tracking-tight text-brand-950">
              {headerContent.title}
            </h1>
            <p className="max-w-2xl text-[13px] text-brand-500">
              {headerContent.subtitle}
            </p>
            {crawl.data?.finishedAt && (
              <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[11.5px] text-brand-500">
                <span className="inline-flex items-center gap-1.5 font-medium text-brand-700">
                  <span className="inline-block h-1.5 w-1.5 rounded-full bg-success-500" />
                  Audited {formatRelativeTime(crawl.data.finishedAt)}
                </span>
                <span className="text-brand-300">·</span>
                <span className="font-mono text-brand-700" title={`Crawl Run ID: ${crawl.data.id}`}>
                  Run {crawl.data.id.slice(0, 8)}
                </span>
                <span className="text-brand-300">·</span>
                <span className="font-mono text-brand-700">{totalPages.toLocaleString()} URLs attempted</span>
                <span className="text-brand-300">·</span>
                <span className="text-brand-600" title="Executed by Reigel Crawler — not verified Googlebot">
                  {qualityDiagnostics?.crawlerIdentity?.name || "Reigel Crawler"} (not verified Googlebot)
                </span>
                {counts && (
                  <>
                    <span className="text-brand-300">·</span>
                    <span className="font-mono text-brand-700">
                      {counts.openGroups} {counts.openGroups === 1 ? "issue type" : "issue types"}
                    </span>
                  </>
                )}
              </div>
            )}
          </div>

          {/* Action buttons toolbar */}
          <div className="flex flex-wrap items-center gap-2 shrink-0 lg:pt-1">
            {crawlInProgress ? (
              <button
                type="button"
                onClick={handleStopCrawl}
                disabled={cancelCrawl.isPending}
                aria-label="Stop crawling this website"
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-error-200 bg-error-50 px-3.5 py-1.5 text-xs font-bold text-error-700 hover:bg-error-100 disabled:opacity-50 transition-colors cursor-pointer"
              >
                {cancelCrawl.isPending ? <Loader2 size={13} className="animate-spin" /> : <Square size={12} fill="currentColor" />}
                <span>{cancelCrawl.isPending ? "Stopping…" : "Stop crawl"}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleReCrawl}
                disabled={crawling || !auditDomain}
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-signal-400 px-3.5 py-1.5 text-xs font-bold text-signal-ink shadow-sm hover:bg-signal-500 active:scale-95 disabled:opacity-50 transition-all cursor-pointer"
              >
                <RefreshCw size={13} className={cn(crawling && "animate-spin")} />
                <span>{crawling ? "Starting…" : crawl.data ? "Re-audit website" : "Start first audit"}</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* ── LIVE CRAWL PROGRESS BANNER ── */}
      {crawlInProgress && crawl.data && (() => {
        const crawled = crawl.data.pagesCrawled ?? 0;
        const discovered = crawl.data.pagesDiscovered ?? 0;
        const limit = crawl.data.pageLimit ?? null;
        const issuesSoFar = crawl.data.issuesFound ?? 0;
        const target =
          discovered > 0 ? (limit && limit > 0 ? Math.min(discovered, limit) : discovered) : limit ?? 0;
        const pct = target > 0 ? Math.min(100, Math.round((crawled / target) * 100)) : 0;
        return (
          <div className="rounded-2xl border border-primary-200/80 bg-primary-50/50 p-4 shadow-2xs space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <Loader2 size={14} className="animate-spin text-primary-600 shrink-0" />
                <span className="font-bold text-brand-950 truncate">
                  {auditDomain}
                </span>
                <span className="rounded-full border border-primary-200 bg-surface-1 px-2 py-0.5 font-mono text-[10px] font-bold text-primary-700">
                  {crawl.data.status === "PENDING" ? "QUEUED" : "RUNNING"}
                </span>
                {crawl.data.startedAt && (
                  <span className="text-[11px] text-brand-500">
                    Started {formatRelativeTime(crawl.data.startedAt)}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-3 font-mono text-[12px] tabular-nums">
                <span className="font-bold text-brand-950">
                  {crawled.toLocaleString()}
                  {discovered > 0 ? ` / ${discovered.toLocaleString()}` : ""} pages
                </span>
                {limit != null && discovered > limit && (
                  <span className="text-[11px] text-brand-500">cap {limit.toLocaleString()}</span>
                )}
                <span className="text-brand-600">{issuesSoFar.toLocaleString()} issues</span>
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
      })()}

      {/* ── CRAWL CAPACITY LIMIT BANNER ── */}
      {totalPages >= Math.floor(crawlCap * 0.8) && (
        <div className="rounded-2xl border border-brand-200/80 bg-surface-1 p-4 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 animate-in fade-in">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-signal-400 text-signal-ink font-bold">
              <Gauge size={16} />
            </div>
            <div>
              <p className="text-xs font-bold text-brand-950">
                {totalPages >= crawlCap
                  ? `Crawl capacity limit reached (${totalPages.toLocaleString()} / ${crawlCap.toLocaleString()} URLs on ${plan?.name || "Active Tier"})`
                  : `Approaching crawl capacity limit (${totalPages.toLocaleString()} of ${crawlCap.toLocaleString()} URLs crawled)`}
              </p>
              <p className="text-[11px] text-brand-500">
                {crawlCap <= 5000
                  ? "Upgrade to Growth to audit up to 25,000 URLs per cycle with deeper technical SEO checks."
                  : "Upgrade to Agency to audit up to 100,000 URLs per cycle across all client websites."}
              </p>
            </div>
          </div>
          <Link
            href="/settings?tab=subscription"
            className="inline-flex items-center gap-1.5 rounded-xl bg-signal-400 px-3.5 py-1.5 text-xs font-bold text-signal-ink hover:bg-signal-500 transition shadow-2xs shrink-0"
          >
            <span>Upgrade Crawl Limit</span>
            <ArrowRight size={12} />
          </Link>
        </div>
      )}

      {/* Navigation Sub-tabs Bar */}
      <div
        role="tablist"
        aria-label="Website audit tabs"
        className="inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-full bg-brand-50 border border-brand-200/60 p-1 text-[11.5px] font-semibold [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {tabs.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => selectTab(tab.id)}
              className={cn(
                "inline-flex items-center gap-1.5 shrink-0 rounded-full px-3 py-1.5 text-[11.5px] font-semibold transition-colors",
                isActive
                  ? "bg-signal-400 text-signal-ink font-bold shadow-xs"
                  : "text-brand-400 hover:text-brand-950",
              )}
            >
              <span>{tab.label}</span>
              {tab.badge !== undefined && (
                <span
                  className={cn(
                    "rounded-full px-1.5 py-0.2 text-[10px] font-bold leading-tight",
                    isActive
                      ? "bg-signal-ink text-signal-400"
                      : "bg-brand-200 text-brand-400",
                  )}
                >
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* A re-audit that failed: the API returns the last good audit and says so. */}
      {crawlActionError ? (
        <div role="alert">
          <StatusNote tone="bad">Could not update the website check: {crawlActionError}</StatusNote>
        </div>
      ) : null}
      {crawl.data?.latestAttempt && (
        <div
          role="status"
          className="mb-4 rounded-lg border border-warning-200 bg-warning-50 px-4 py-3 text-[13px] text-warning-700"
        >
          The latest audit
          {crawl.data.latestAttempt.startedAt ? ` (started ${formatRelativeTime(crawl.data.latestAttempt.startedAt)})` : ""} did
          not finish
          {crawl.data.latestAttempt.errorMessage ? `: ${crawl.data.latestAttempt.errorMessage}` : "."} Showing the previous
          audit
          {crawl.data.finishedAt ? ` from ${formatRelativeTime(crawl.data.finishedAt)}` : ""}.
        </div>
      )}

      {/* Main Tab View Router with Real Query State */}
      <QueryState
        isLoading={
          portfolio.isLoading ||
          (Boolean(client?.domain) &&
            (crawl.isLoading || pages.isLoading || issues.isLoading || issueCounts.isLoading))
        }
        error={portfolio.error || crawl.error || pages.error || issues.error || issueCounts.error}
        isEmpty={!client?.domain}
        emptyTitle={queryDomain ? "Website not found in this workspace" : "No website registered"}
        emptyBody={queryDomain ? "Choose a website from your workspace to view its audit." : "This workspace has no website attached yet. Add one from the dashboard and we will read it and build your audit."}
        emptyAction={
          <Link
            href="/dashboard"
            className="inline-flex items-center gap-1.5 rounded-lg bg-signal-400 px-3.5 py-2 text-xs font-bold text-signal-ink shadow-xs hover:bg-signal-500 transition-colors"
          >
            Go to Dashboard to Add Website
          </Link>
        }
      >
        {qualityDiagnostics?.crawlStatus && qualityDiagnostics.crawlStatus !== "COMPLETED" && (
          <StatusNote tone="warn">This is a partial website audit. The findings cover the URLs successfully audited, not every page on the website.</StatusNote>
        )}
        {crawl.data?.status === "COMPLETED" && (
          <CrawlDiffRibbon
            historyRuns={historyRuns}
            onJumpToIssues={() => selectTab("issues")}
          />
        )}
        {/* Render Tab Content based on activeTab */}
        {activeTab === "technical-seo" && (
          <TechnicalSeoTab
            totalPages={totalPages}
            crawl={crawl.data ?? null}
            issues={allIssues}
            pages={allPages}
            qualityDiagnostics={qualityDiagnostics}
            historyRuns={historyRuns}
            onSwitchTab={selectTab}
            onOpenLogs={() => setShowLogsModal(true)}
            onOpenRecommendations={() => selectTab("issues")}
          />
        )}

        {activeTab === "ai-readiness" && (
          <AiReadinessTab
            jobId={crawl.data?.id ?? null}
            domain={auditDomain}
            pages={allPages}
            onInspectPage={(page) => setXrayPage(page)}
          />
        )}

        {activeTab === "performance" && (
          <PerformanceTab
            crawl={crawl.data ?? null}
            pages={allPages}
            historyRuns={historyRuns}
          />
        )}

        {activeTab === "pages" && (
          <PagesTab
            totalPages={totalPages}
            crawl={crawl.data ?? null}
            pages={allPages}
            issues={allIssues}
            historyRuns={historyRuns}
            onOpenPageDetails={(page) => setXrayPage(page)}
          />
        )}

        {activeTab === "content" && (
          <ContentTab
            pages={allPages}
            issues={allIssues}
          />
        )}

        {activeTab === "report" && <AuditReportTab projectId={auditProjectId || ""} />}

        {activeTab === "issues" && (
          <div className="space-y-5">
            <RootCauseSimulator
              issues={allIssues}
              currentHealthScore={effectiveHealthScore}
              totalPages={totalPages}
            />
            <IssuesTab
              issues={allIssues}
              onInspectUrl={(url) => {
                const match = allPages.find((p) => p.url === url);
                if (match) setXrayPage(match);
              }}
            />
          </div>
        )}
      </QueryState>

      {/* Slide-Over Page X-Ray Inspector */}
      <PageXrayDrawer
        jobId={crawl.data?.id ?? null}
        page={xrayPage}
        allIssues={allIssues}
        onClose={() => setXrayPage(null)}
      />

      {/* Crawl Logs Modal */}
      {showLogsModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in duration-150">
          <div className="w-full max-w-xl rounded-2xl border border-brand-200/80 bg-surface-1 p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-brand-200/60 pb-3">
              <div>
                <h3 className="text-sm font-bold text-brand-950">Crawl Telemetry</h3>
                <p className="text-[11px] text-brand-500">Live metrics and duration from the latest crawl.</p>
              </div>
              <button
                type="button"
                onClick={() => setShowLogsModal(false)}
                className="text-brand-400 hover:text-brand-950 rounded-lg p-1 transition"
              >
                <X size={16} />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="rounded-xl border border-brand-200/60 bg-surface-2 p-3">
                <span className="text-brand-400 uppercase text-[10px] font-bold">Crawl Status</span>
                <p className="font-mono font-bold text-brand-950 mt-0.5">
                  {crawl.data?.status || "—"}
                </p>
              </div>
              <div className="rounded-xl border border-brand-200/60 bg-surface-2 p-3">
                <span className="text-brand-400 uppercase text-[10px] font-bold">Duration</span>
                <p className="font-mono font-bold text-brand-950 mt-0.5">
                  {crawlDuration || "—"}
                </p>
              </div>
              <div className="rounded-xl border border-brand-200/60 bg-surface-2 p-3">
                <span className="text-brand-400 uppercase text-[10px] font-bold">Discovered URLs</span>
                <p className="font-mono font-bold text-brand-950 mt-0.5">
                  {qualityDiagnostics?.urlsDiscovered ?? allPages.length}
                </p>
              </div>
              <div className="rounded-xl border border-brand-200/60 bg-surface-2 p-3">
                <span className="text-brand-400 uppercase text-[10px] font-bold">Coverage</span>
                <p className="font-mono font-bold text-brand-950 mt-0.5">
                  {qualityDiagnostics?.crawlCoveragePercent != null
                    ? `${qualityDiagnostics.crawlCoveragePercent}%`
                    : "—"}
                </p>
              </div>
            </div>

            <div className="pt-2 text-right">
              <button
                type="button"
                onClick={() => setShowLogsModal(false)}
                className="rounded-xl bg-signal-400 px-4 py-1.5 text-xs font-bold text-signal-ink hover:bg-signal-500 transition shadow-2xs"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function WebsitePage() {
  return (
    <Suspense
      fallback={
        <div className="flex h-48 items-center justify-center text-xs text-brand-400">
          <Loader2 className="mr-2 h-4 w-4 animate-spin text-signal-400" />
          <span>Loading Website Audit…</span>
        </div>
      }
    >
      <WebsiteAuditClient />
    </Suspense>
  );
}
