"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { Activity, ArrowRight, CheckCircle2, Sparkles, Zap } from "lucide-react";
import type { CrawlIssue, CrawlJob, CrawlPage, CrawlQualityDiagnostics } from "@/lib/api-client";
import { computeCrawlSummary, isBlockedOutcome, NON_SEO_CRAWL_OUTCOME_ISSUES } from "@/lib/crawl-summary";
import type { WebsiteTabId } from "@/components/website/tabs/tab-id";
import { useWorkspace } from "@/hooks/use-growthx";
import { stagingEngine } from "@/lib/staging-engine";
import { cn } from "@/lib/utils";
import {
  TechnicalHealthPillars,
  TechnicalAuditInsights,
} from "../technical/index";
import { CrawlerVsGooglebotCard } from "../technical/crawler-vs-googlebot-card";
import { CrawlDiagnosticsPanel } from "@/components/competitor/crawl-diagnostics-panel";

interface TechnicalSeoTabProps {
  crawl: CrawlJob | null;
  issues: CrawlIssue[];
  pages: CrawlPage[];
  totalPages?: number;
  qualityDiagnostics?: CrawlQualityDiagnostics | null;
  historyRuns?: { pagesCrawled: number; issuesFound: number }[];
  onSwitchTab: (tab: WebsiteTabId) => void;
  onOpenLogs?: () => void;
  onOpenRecommendations?: () => void;
}

export function TechnicalSeoTab({
  crawl,
  issues,
  pages,
  totalPages = crawl?.pagesCrawled ?? pages.length,
  qualityDiagnostics,
  historyRuns = [],
  onSwitchTab,
  onOpenLogs,
  onOpenRecommendations,
}: TechnicalSeoTabProps) {
  // Filter states
  const { projectId } = useWorkspace();
  const [selectedCategory, setSelectedCategory] = useState("ALL");

  const [stagedTasks, setStagedTasks] = useState<Set<string>>(() => {
    if (!projectId) return new Set();
    const existing = stagingEngine.getStaged(projectId);
    return new Set(existing.map((item) => item.title));
  });

  // Status code breakdown
  const count2xx = useMemo(() => pages.filter((p) => p.statusCode && p.statusCode >= 200 && p.statusCode < 300).length, [pages]);
  const count3xx = useMemo(() => pages.filter((p) => p.statusCode && p.statusCode >= 300 && p.statusCode < 400).length, [pages]);
  const count4xx = useMemo(() => pages.filter((p) => p.statusCode && p.statusCode >= 400 && p.statusCode < 500).length, [pages]);
  const count5xx = useMemo(() => pages.filter((p) => p.statusCode && p.statusCode >= 500 && p.statusCode < 600).length, [pages]);
  const countErrors = count4xx + count5xx;
  const pct2xx = pages.length > 0 ? Math.round((count2xx / pages.length) * 100) : 100;
  const pct3xx = pages.length > 0 ? Math.round((count3xx / pages.length) * 100) : 0;

  const handleStageBroken4xx5xx = () => {
    if (!projectId) return;
    const errorPages = pages.filter((p) => p.statusCode && p.statusCode >= 400);
    const title = "Consolidate Broken 4xx/5xx URLs via Automated 301 Redirects";
    stagingEngine.stage(projectId, {
      title,
      category: "Crawl Diagnostics",
      source: "TECHNICAL_AUDIT",
      priority: "CRITICAL",
      impact: `${errorPages.length} pages returning 4xx/5xx errors found during crawl. Setting up 301 redirects restores link equity and prevents lost search traffic.`,
      effortHours: 2,
      deliverable: [
        "1. Map each 4xx/5xx URL to its closest active parent or equivalent semantic destination.",
        "2. Add 301 permanent redirects in next.config.ts / middleware.",
        "3. Update all internal links pointing to dead URLs.",
        "4. Validate HTTP response codes via live server check.",
      ].join("\n"),
      evidence: `${errorPages.length} broken URLs detected during crawl`,
      affectedUrl: errorPages[0]?.url,
    });
    setStagedTasks((prev) => new Set(prev).add(title));
  };

  const handleStageRedirectChains = () => {
    if (!projectId) return;
    const redirectPages = pages.filter((p) => p.statusCode && p.statusCode >= 300 && p.statusCode < 400);
    const title = "Resolve 3xx Redirect Chains & Trailing Slash Normalization";
    stagingEngine.stage(projectId, {
      title,
      category: "Crawl Diagnostics",
      source: "TECHNICAL_AUDIT",
      priority: "HIGH",
      impact: `${redirectPages.length} redirected pages waste crawl budget and add latency to page load times.`,
      effortHours: 1.5,
      deliverable: [
        "1. Update all internal anchors to point directly to final destination URLs.",
        "2. Normalize trailing slashes consistently across routing configuration.",
        "3. Collapse multi-hop 301/302 chains into a single direct permanent redirect.",
      ].join("\n"),
      evidence: `${redirectPages.length} redirect occurrences in crawl telemetry`,
      affectedUrl: redirectPages[0]?.url,
    });
    setStagedTasks((prev) => new Set(prev).add(title));
  };

  const handleStageCanonicalPlaybook = () => {
    if (!projectId) return;
    const title = "Standardize Canonical Tags & Enforce Primary Indexing URLs";
    stagingEngine.stage(projectId, {
      title,
      category: "Indexing & Canonicals",
      source: "TECHNICAL_AUDIT",
      priority: "HIGH",
      impact: "Ensure all pages declare self-referential or authoritative canonical tags to avoid index splitting and duplicate content penalties.",
      effortHours: 1.5,
      deliverable: [
        "1. Verify <link rel=\"canonical\"> tag matches the clean HTTPS production domain.",
        "2. Strip tracking query parameters (utm_*, ref, gclid) from canonical declarations.",
        "3. Verify XML sitemap only lists self-canonicalized URLs.",
      ].join("\n"),
      evidence: `${canonicalIssues.length} canonical discrepancies identified`,
    });
    setStagedTasks((prev) => new Set(prev).add(title));
  };

  // Reconciled single-crawl summary (identical formula to Pages tab, Audit Report, and PDF).
  const inventory = (qualityDiagnostics as { inventory?: { urlsDiscovered?: number; urlsQueued?: number; failed?: number; duplicates?: number; canonicalized?: number; filesLinked?: number; bySource?: Record<string, number>; multiSourceUrls?: number; renderedPages?: number } } | null | undefined)?.inventory;
  const storedSummary = qualityDiagnostics?.summary;

  const computedSummary = useMemo(
    () =>
      computeCrawlSummary({
        pages: pages.map((p) => ({
          url: p.url,
          statusCode: p.statusCode ?? null,
          indexability: p.indexability ?? null,
          blockedSuspected: p.blockedSuspected ?? null,
          jsRequired: p.jsRequired ?? null,
          discoverySource: p.discoverySource ?? null,
          fetchFailed: p.statusCode == null || p.statusCode === 0,
        })),
        issues: issues.map((i) => ({
          issueType: i.issueType,
          severity: i.severity,
          confidence: (i as { confidence?: string }).confidence ?? null,
          affectedUrl: i.affectedUrl ?? null,
        })),
        performance: pages.map((p) => ({
          lcpMs: p.performance?.lcpMs ?? null,
          inpMs: p.performance?.inpMs ?? null,
          clsScore: p.performance?.clsScore ?? null,
        })),
        discoveryMetrics: {
          urlsDiscovered: inventory?.urlsDiscovered ?? qualityDiagnostics?.urlsDiscovered ?? storedSummary?.urlsDiscovered,
          urlsQueued: inventory?.urlsQueued ?? qualityDiagnostics?.urlsEligible ?? storedSummary?.urlsQueued,
          urlsCrawled: totalPages,
          failed: inventory?.failed ?? storedSummary?.failed,
          duplicates: inventory?.duplicates ?? qualityDiagnostics?.urlsSkipped ?? storedSummary?.duplicates,
          canonicalized: inventory?.canonicalized ?? storedSummary?.canonicalized,
          filesLinked: inventory?.filesLinked,
          bySource: inventory?.bySource ?? storedSummary?.bySource,
          multiSourceUrls: inventory?.multiSourceUrls ?? storedSummary?.multiSourceUrls,
          renderedPages: inventory?.renderedPages ?? storedSummary?.renderedPages,
          renderingEnabled: storedSummary?.javascriptDomScanned,
        },
      }),
    [pages, issues, inventory, qualityDiagnostics, storedSummary, totalPages],
  );

  const incompleteReason = crawl?.status !== "COMPLETED"
    ? "Incomplete audit: wait for the crawl to finish before reviewing a health score."
    : computedSummary.urlsDiscovered === 0 || computedSummary.successful / computedSummary.urlsDiscovered < 0.9
      ? "Incomplete audit: fewer than 90% of discovered pages were readable. Re-run the audit to verify missing pages."
      : null;
  const summary = incompleteReason
    ? { ...computedSummary, health: { ...computedSummary.health, score: null, status: "INSUFFICIENT_DATA" as const, insufficientDataReason: incompleteReason } }
    : computedSummary;
  const healthScore = summary.health.status === "INSUFFICIENT_DATA" ? null : summary.health.score;

  // Delta vs last crawl
  // Page-count growth is not a change in crawler accessibility.
  const crawlabilityDelta = null;

  const canonicalIssues = issues.filter(
    (i) =>
      (i.issueType || "").toUpperCase().includes("CANONICAL") ||
      (i.category || "").toUpperCase().includes("CANONICAL")
  );

  const avgLcpMs = summary.coreWebVitals.lcpMs;

  // HTTPS & Security (protocol & mixed-content checks only; TLS cert and security headers are not crawled)
  const hasHttpIssue =
    issues.some((i) => (i.issueType || "").toUpperCase() === "HTTPS_ISSUE") ||
    pages.some((p) => p.url.startsWith("http://"));
  const isHttps = pages.length > 0 && pages.every((p) => p.url.startsWith("https://")) && !hasHttpIssue;
  const hasSslIssue = issues.some(
    (i) => (i.issueType || "").toUpperCase().includes("SSL") || (i.issueType || "").toUpperCase().includes("CERT")
  );
  const hasMixedContent = issues.some((i) => (i.issueType || "").toUpperCase().includes("MIXED"));
  const hasMalware = issues.some((i) => i.severity === "CRITICAL" && i.category === "SECURITY");
  const securityGood = pages.length > 0 && isHttps && !hasSslIssue && !hasMixedContent && !hasMalware;

  // Issue Distribution Donut Data — separate SEO/on-page defects from crawler fetch outcomes
  // so 1,219 fetch-refusal diagnostics do not inflate "High SEO issues".
  const seoIssues = useMemo(
    () => issues.filter((i) => !NON_SEO_CRAWL_OUTCOME_ISSUES.has((i.issueType || "").toUpperCase())),
    [issues],
  );
  const severityCounts = useMemo(() => {
    return {
      CRITICAL: seoIssues.filter((i) => i.severity === "CRITICAL").length,
      HIGH: seoIssues.filter((i) => i.severity === "HIGH").length,
      MEDIUM: seoIssues.filter((i) => i.severity === "MEDIUM").length,
      LOW: seoIssues.filter((i) => i.severity === "LOW").length,
    };
  }, [seoIssues]);

  const donutData = useMemo(() => {
    return [
      { label: "Critical", value: severityCounts.CRITICAL, color: "var(--color-error-500)" },
      { label: "High", value: severityCounts.HIGH, color: "var(--color-warning-500)" },
      { label: "Medium", value: severityCounts.MEDIUM, color: "var(--color-accent-500)" },
      { label: "Low", value: severityCounts.LOW, color: "var(--color-brand-400)" },
    ];
  }, [severityCounts]);

  // Categories Breakdown (scoped to seoIssues so percentages reconcile strictly to 100%)
  const categoryCounts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const issue of seoIssues) {
      const cat = issue.category ? issue.category.replace(/_/g, " ") : "Other";
      map[cat] = (map[cat] || 0) + 1;
    }
    return Object.entries(map).sort((a, b) => b[1] - a[1]);
  }, [seoIssues]);

  // Crawl Status duration & latency
  const durationText = useMemo(() => {
    if (qualityDiagnostics?.durationSeconds != null) {
      const s = qualityDiagnostics.durationSeconds;
      return s >= 60 ? `${Math.round(s / 60)} minutes` : `${s} seconds`;
    }
    if (crawl?.startedAt && crawl?.finishedAt) {
      const ms = new Date(crawl.finishedAt).getTime() - new Date(crawl.startedAt).getTime();
      const mins = Math.round(ms / 60000);
      return mins >= 1 ? `${mins} minutes` : `${Math.max(1, Math.round(ms / 1000))} seconds`;
    }
    return "—";
  }, [crawl, qualityDiagnostics]);

  const avgLatency = useMemo(() => {
    const healthyTimed = pages.filter((p) => !p.blockedSuspected && p.statusCode >= 200 && p.statusCode < 300 && (p.responseTimeMs ?? 0) > 0);
    if (healthyTimed.length > 0) {
      return `${Math.round(
        healthyTimed.reduce((acc, p) => acc + (p.responseTimeMs || 0), 0) / healthyTimed.length
      ).toLocaleString()} ms`;
    }
    if (qualityDiagnostics?.avgResponseTimeMs != null) {
      return `${qualityDiagnostics.avgResponseTimeMs.toLocaleString()} ms`;
    }
    return "—";
  }, [pages, qualityDiagnostics]);

  // Top Opportunities
  const topOpportunities = useMemo(() => {
    const opps: { id: string; title: string; count?: number }[] = [];
    const highIndexing = issues.filter(
      (i) => (i.severity === "HIGH" || i.severity === "CRITICAL") && (i.category || "").includes("INDEX")
    ).length;
    if (highIndexing > 0) {
      opps.push({
        id: "idx",
        title: `Fix ${highIndexing} high-priority indexing issues`,
        count: highIndexing,
      });
    }

    if (avgLcpMs != null && avgLcpMs > 2500) {
      opps.push({
        id: "cwv",
        title: `Improve Core Web Vitals (LCP is ${(avgLcpMs / 1000).toFixed(1)}s, target < 2.5s)`,
      });
    }

    const schemaCount = issues.filter((i) => (i.issueType || "").toUpperCase().includes("SCHEMA")).length;
    if (schemaCount > 0) {
      opps.push({
        id: "schema",
        title: `Add missing structured data (${schemaCount} occurrences)`,
        count: schemaCount,
      });
    }

    // Use exact reconciled summary.blocked count so Top Opportunities, Crawler Access, Pages, and PDF never disagree.
    if (summary.blocked > 0) {
      opps.push({
        id: "waf",
        title: `Our crawler could not fetch ${summary.blocked.toLocaleString()} URL${summary.blocked === 1 ? "" : "s"} (cause unconfirmed — check Search Console before changing firewall settings)`,
        count: summary.blocked,
      });
    }

    if (summary.errored > 0) {
      opps.push({
        id: "links",
        title: `Fix confirmed broken pages (${summary.errored.toLocaleString()} URL${summary.errored === 1 ? "" : "s"} returning 404/410/5xx errors)`,
        count: summary.errored,
      });
    }

    const duplicateMeta = seoIssues.filter((i) => (i.issueType || "").toUpperCase().includes("META")).length;
    if (duplicateMeta > 0) {
      opps.push({
        id: "meta",
        title: `Resolve duplicate and missing meta descriptions (${duplicateMeta.toLocaleString()} occurrences on readable pages)`,
        count: duplicateMeta,
      });
    }

    const thinCount = new Set(seoIssues.filter(issue => issue.issueType === "THIN_CONTENT").map(issue => issue.affectedUrl)).size;
    if (thinCount > 0) {
      opps.push({
        id: "thin",
        title: `Review light copy (${thinCount.toLocaleString()} pages compared with similar pages on this site)`,
        count: thinCount,
      });
    }

    return opps.slice(0, 5);
  }, [issues, seoIssues, avgLcpMs, pages, summary.blocked, summary.errored]);

  const siteCrawlDiagnostics = qualityDiagnostics?.crawlDiagnostics ?? null;
  const showSiteCrawlDiagnostics = Boolean(
    siteCrawlDiagnostics &&
      (siteCrawlDiagnostics.crawlState !== "COMPLETE" ||
        siteCrawlDiagnostics.counts.blocked > 0 ||
        siteCrawlDiagnostics.counts.failed > 0 ||
        siteCrawlDiagnostics.counts.robotsDisallowed > 0 ||
        siteCrawlDiagnostics.sampleFailures.length > 0),
  );

  return (
    <div className="space-y-4">
      {showSiteCrawlDiagnostics && siteCrawlDiagnostics && (
        <CrawlDiagnosticsPanel
          domain={crawl?.website?.domain || "this website"}
          diagnostics={siteCrawlDiagnostics}
          compact
        />
      )}
      {/* 1. 4-Stage Diagnostic Pipeline */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {/* Stage 1: Crawled */}
        <button
          type="button"
          onClick={() => onSwitchTab("pages")}
          className="text-left rounded-2xl border border-brand-200/80 bg-surface-1 p-4 shadow-2xs hover:border-brand-300 transition cursor-pointer flex flex-col justify-between gap-2"
        >
          <div className="flex items-center justify-between">
            <span className="text-[10.5px] font-bold uppercase tracking-wider text-brand-500">1 · Crawled</span>
            <span className="rounded-full bg-success-50 border border-success-200/70 px-2 py-0.5 text-[10px] font-bold text-success-700">
              {totalPages > 0 ? `${Math.round((count2xx / totalPages) * 100)}% OK` : "—"}
            </span>
          </div>
          <div>
            <div className="text-2xl font-bold font-mono text-brand-950">
              {totalPages.toLocaleString()}
              <span className="text-sm font-normal text-brand-400">
                {qualityDiagnostics?.urlsDiscovered ? ` / ${qualityDiagnostics.urlsDiscovered.toLocaleString()}` : " pages"}
              </span>
            </div>
            <p className="mt-0.5 text-[11px] text-brand-500">
              {summary.errored} errors · {summary.blocked} fetch-refused
            </p>
          </div>
        </button>

        {/* Stage 2: Indexable */}
        <button
          type="button"
          onClick={() => onSwitchTab("pages")}
          className="text-left rounded-2xl border border-brand-200/80 bg-surface-1 p-4 shadow-2xs hover:border-brand-300 transition cursor-pointer flex flex-col justify-between gap-2"
        >
          <div className="flex items-center justify-between">
            <span className="text-[10.5px] font-bold uppercase tracking-wider text-brand-500">2 · Indexable</span>
            <span className="rounded-full bg-surface-2 border border-brand-200 px-2 py-0.5 text-[10px] font-bold text-brand-700">
              {totalPages > 0 ? `${Math.round((summary.indexable / totalPages) * 100)}%` : "—"}
            </span>
          </div>
          <div>
            <div className="text-2xl font-bold font-mono text-brand-950">
              {summary.indexable.toLocaleString()}
              <span className="text-sm font-normal text-brand-400"> / {totalPages.toLocaleString()}</span>
            </div>
            <p className="mt-0.5 text-[11px] text-brand-500">
              {summary.nonIndexable} non-indexable · {canonicalIssues.length} canonicals
            </p>
          </div>
        </button>

        {/* Stage 3: Speed & Safety */}
        <button
          type="button"
          onClick={() => onSwitchTab("performance")}
          className="text-left rounded-2xl border border-brand-200/80 bg-surface-1 p-4 shadow-2xs hover:border-brand-300 transition cursor-pointer flex flex-col justify-between gap-2"
        >
          <div className="flex items-center justify-between">
            <span className="text-[10.5px] font-bold uppercase tracking-wider text-brand-500">3 · Speed &amp; Safety</span>
            <span className={cn(
              "rounded-full border px-2 py-0.5 text-[10px] font-bold",
              securityGood
                ? "bg-success-50 border-success-200/70 text-success-700"
                : "bg-warning-50 border-warning-200/70 text-warning-700",
            )}>
              {securityGood ? "HTTPS Secure" : "Check SSL"}
            </span>
          </div>
          <div>
            <div className="text-2xl font-bold font-mono text-brand-950">
              {avgLcpMs != null ? `${(avgLcpMs / 1000).toFixed(1)}s` : avgLatency}
            </div>
            <p className="mt-0.5 text-[11px] text-brand-500">
              {avgLcpMs != null ? "Avg LCP · Click for Core Web Vitals" : "Avg server latency · Speed details →"}
            </p>
          </div>
        </button>

        {/* Stage 4: Site Health Score */}
        <button
          type="button"
          onClick={() => onSwitchTab("issues")}
          className="text-left rounded-2xl border border-brand-200/80 bg-surface-1 p-4 shadow-2xs hover:border-brand-300 transition cursor-pointer flex flex-col justify-between gap-2"
        >
          <div className="flex items-center justify-between">
            <span className="text-[10.5px] font-bold uppercase tracking-wider text-brand-500">4 · Site Health</span>
            <span className={cn(
              "rounded-full border px-2 py-0.5 text-[10px] font-bold",
              (healthScore ?? 0) >= 90
                ? "bg-success-50 border-success-200/70 text-success-700"
                : (healthScore ?? 0) >= 70
                  ? "bg-warning-50 border-warning-200/70 text-warning-700"
                  : "bg-error-50 border-error-200/70 text-error-700",
            )}>
              {(healthScore ?? 0) >= 90 ? "Healthy" : (healthScore ?? 0) >= 70 ? "Needs review" : "Critical"}
            </span>
          </div>
          <div>
            <div className="text-2xl font-bold font-mono text-brand-950">
              {healthScore ?? "—"}
              <span className="text-sm font-normal text-brand-400"> / 100</span>
            </div>
            <p className="mt-0.5 text-[11px] text-brand-500">
              {severityCounts.CRITICAL} critical · {severityCounts.HIGH} high · {severityCounts.MEDIUM} med
            </p>
          </div>
        </button>
      </div>

      {/* 2. 2-Column Action & Telemetry Split */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Left: Unified Issues & Categories */}
        <div className="rounded-2xl border border-brand-200/80 bg-surface-1 p-4 shadow-2xs flex flex-col justify-between gap-4">
          <div>
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-bold text-brand-950">Issues &amp; Categories</h3>
              <span className="text-[11px] font-mono text-brand-500">{seoIssues.length} total</span>
            </div>

            {/* Full-width Severity Bars (no truncation) */}
            <div className="space-y-2">
              {donutData.map((d) => {
                const pct = seoIssues.length > 0 ? Math.round((d.value / seoIssues.length) * 100) : 0;
                return (
                  <div key={d.label} className="flex items-center gap-3 text-xs">
                    <div className="flex items-center gap-2 w-24 shrink-0">
                      <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ backgroundColor: d.color }} />
                      <span className="font-medium text-brand-900">{d.label}</span>
                    </div>
                    <div className="flex-1 h-2 rounded-full bg-surface-2 overflow-hidden">
                      <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: d.color }} />
                    </div>
                    <span className="w-20 text-right font-mono text-[11px] font-semibold text-brand-700 tabular-nums">
                      {d.value} ({pct}%)
                    </span>
                  </div>
                );
              })}
            </div>

            {/* Category Filter Pills */}
            {categoryCounts.length > 0 && (
              <div className="mt-4 pt-3 border-t border-brand-200/60">
                <p className="text-[10.5px] font-bold uppercase tracking-wider text-brand-400 mb-2">
                  By Category (click to filter)
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {categoryCounts.map(([cat, count]) => {
                    const active = selectedCategory.toLowerCase() === cat.toLowerCase();
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setSelectedCategory(cat === selectedCategory ? "ALL" : cat)}
                        className={cn(
                          "rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer",
                          active
                            ? "bg-signal-400 text-signal-ink border-signal-400"
                            : "bg-surface-2 text-brand-800 border-brand-200/70 hover:bg-brand-100",
                        )}
                      >
                        {cat} <span className="font-mono opacity-75">({count})</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right: Top Opportunities + HTTP Status + Crawl Summary */}
        <div className="rounded-2xl border border-brand-200/80 bg-surface-1 p-4 shadow-2xs flex flex-col justify-between gap-4">
          <div>
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-bold text-brand-950">Top Opportunities</h3>
              <span className="text-[11px] font-mono text-brand-500">
                {topOpportunities.length} {topOpportunities.length === 1 ? "action item" : "action items"}
              </span>
            </div>

            {topOpportunities.length === 0 ? (
              <p className="text-xs text-brand-400 py-3">No critical opportunities detected.</p>
            ) : (
              <div className="space-y-2">
                {topOpportunities.slice(0, 3).map((opp, i) => (
                  <div
                    key={opp.title}
                    className="flex items-center justify-between gap-2 rounded-xl border border-brand-200/70 bg-surface-2 px-3 py-2 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-brand-950 text-[10px] font-bold text-white">
                        {i + 1}
                      </span>
                      <span className="font-medium text-brand-900 truncate">{opp.title}</span>
                    </div>
                    <button
                      type="button"
                      onClick={onOpenRecommendations}
                      className="shrink-0 text-[11px] font-bold text-brand-700 hover:text-brand-950 cursor-pointer"
                    >
                      View →
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Compact Segmented HTTP Status Bar */}
            <div className="mt-4 pt-3 border-t border-brand-200/60">
              <div className="flex items-center justify-between text-[11px] mb-1.5">
                <span className="font-bold text-brand-900">HTTP Status ({totalPages.toLocaleString()} URLs)</span>
                <span className="font-mono text-brand-500">Avg latency: {avgLatency}</span>
              </div>
              <div className="flex h-2 w-full overflow-hidden rounded-full bg-surface-2">
                {totalPages > 0 && (
                  <>
                    <div className="bg-success-500" style={{ width: `${(count2xx / totalPages) * 100}%` }} />
                    <div className="bg-accent-500" style={{ width: `${(count3xx / totalPages) * 100}%` }} />
                    <div className="bg-warning-500" style={{ width: `${(count4xx / totalPages) * 100}%` }} />
                    <div className="bg-error-500" style={{ width: `${(count5xx / totalPages) * 100}%` }} />
                  </>
                )}
              </div>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-brand-600">
                <span><strong className="text-success-700 font-mono">{count2xx}</strong> 2xx OK</span>
                <span><strong className="text-brand-800 font-mono">{count3xx}</strong> 3xx Redirects</span>
                <span><strong className="text-warning-700 font-mono">{count4xx}</strong> 4xx Client</span>
                <span><strong className="text-error-700 font-mono">{count5xx}</strong> 5xx Server</span>
              </div>
            </div>
          </div>

          <div className="pt-2 border-t border-brand-200/60 flex flex-wrap items-center justify-between gap-2 text-[11px] text-brand-500">
            <span>Duration: <strong className="text-brand-800 font-mono">{durationText}</strong></span>
            <div className="flex items-center gap-2">
              {canonicalIssues.length > 0 && !stagedTasks.has("Standardize Canonical Tags & Enforce Primary Indexing URLs") && (
                <button
                  type="button"
                  onClick={handleStageCanonicalPlaybook}
                  className="inline-flex items-center gap-1 rounded-lg border border-brand-200 bg-surface-2 hover:bg-brand-100 px-2.5 py-1 font-bold text-brand-900 cursor-pointer"
                >
                  <Zap size={11} className="text-signal-400" />
                  <span>Stage Canonical Fix ({canonicalIssues.length})</span>
                </button>
              )}
              <button
                type="button"
                onClick={onOpenLogs}
                className="inline-flex items-center gap-1 rounded-lg border border-brand-200 bg-surface-2 hover:bg-brand-100 px-2.5 py-1 font-bold text-brand-900 cursor-pointer"
              >
                <span>Crawl Logs</span>
                <ArrowRight size={11} />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Side-by-Side Reigel Crawler vs Real Googlebot (GSC URL Inspection) */}
      <CrawlerVsGooglebotCard projectId={projectId} blockedCount={summary.blocked} />

      {/* Single-Source-of-Truth CTA to Problems to fix tab */}
      {issues.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-brand-200/80 bg-surface-1 px-4 py-3 shadow-2xs">
          <p className="text-xs text-brand-600">
            Found <strong className="font-mono text-brand-950">{issues.length.toLocaleString()}</strong> issues across{" "}
            <strong className="font-mono text-brand-950">{pages.length.toLocaleString()}</strong> crawled pages. Filter, simulate impact, and fix them in one place.
          </p>
          <button
            type="button"
            onClick={() => onSwitchTab("issues")}
            className="inline-flex items-center gap-1.5 rounded-xl bg-signal-400 px-3.5 py-1.5 text-xs font-bold text-signal-ink shadow-xs hover:bg-signal-500 transition cursor-pointer"
          >
            <span>Open Problems to fix</span>
            <ArrowRight size={13} />
          </button>
        </div>
      )}
    </div>
  );
}
