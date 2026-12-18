"use client";

import { useMemo } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Compass,
  Globe,
  MapPin,
  Sparkles,
  Target,
  TrendingDown,
} from "lucide-react";
import { api } from "@/lib/api-client";
import { useLatestCrawl, useWorkspace } from "@/hooks/use-growthx";
import { cn } from "@/lib/utils";

export default function BusinessAnalysisPage() {
  const { projectId, projects } = useWorkspace();
  const project = useMemo(
    () => projects.find((p) => p.id === projectId) ?? projects[0] ?? null,
    [projects, projectId],
  );
  const crawl = useLatestCrawl(project?.name ?? null);
  const pagesQuery = useQuery({
    queryKey: ["business-analysis-crawl-pages", crawl.data?.id],
    queryFn: () => api.getCrawlPages(crawl.data!.id, { limit: 200 }),
    enabled: Boolean(crawl.data?.id),
    retry: false,
  });

  const gscPagesQuery = useQuery({
    queryKey: ["business-analysis-gsc-pages", projectId],
    queryFn: () => api.gscPages(projectId!, 28, 100),
    enabled: Boolean(projectId),
    retry: false,
  });

  const gscQueriesQuery = useQuery({
    queryKey: ["business-analysis-gsc-queries", projectId],
    queryFn: () => api.gscQueries(projectId!, 28, 100),
    enabled: Boolean(projectId),
    retry: false,
  });

  const profileQuery = useQuery({
    queryKey: ["business-analysis-profile", projectId],
    queryFn: () => api.getBusinessProfile(projectId!),
    enabled: Boolean(projectId),
    retry: false,
  });

  const offerings = profileQuery.data?.offerings ?? [];
  const serviceAreas = profileQuery.data?.serviceAreas ?? [];
  const crawledPages = pagesQuery.data?.data ?? [];
  const gscPages = gscPagesQuery.data ?? [];
  const gscQueries = gscQueriesQuery.data ?? [];

  // Map GSC impressions & clicks by normalized pathname
  const gscByPath = useMemo(() => {
    const map = new Map<string, { clicks: number; impressions: number; position: number | null }>();
    for (const row of gscPages) {
      const path = (row.key.replace(/^https?:\/\/[^/]+/, "") || "/").toLowerCase().replace(/\/$/, "") || "/";
      const prev = map.get(path);
      map.set(path, {
        clicks: (prev?.clicks ?? 0) + (row.clicks ?? 0),
        impressions: (prev?.impressions ?? 0) + (row.impressions ?? 0),
        position: row.position ?? prev?.position ?? null,
      });
    }
    return map;
  }, [gscPages]);

  // Target city coverage: check if any GSC query or page mentions each target area
  const areaCoverage = useMemo(() => {
    return serviceAreas.map((area) => {
      const needle = area.toLowerCase();
      const matchingPages = crawledPages.filter(
        (p) => p.url.toLowerCase().includes(needle.replace(/\s+/g, "-")) || (p.title ?? "").toLowerCase().includes(needle),
      );
      const matchingQueries = gscQueries.filter((q) => q.key.toLowerCase().includes(needle));
      const impressions = matchingQueries.reduce((acc, q) => acc + (q.impressions ?? 0), 0);
      const clicks = matchingQueries.reduce((acc, q) => acc + (q.clicks ?? 0), 0);
      return {
        area,
        pagesCount: matchingPages.length,
        impressions,
        clicks,
        status: impressions > 0 ? "ACTIVE" : matchingPages.length > 0 ? "ZERO_IMPRESSIONS" : "MISSING_PAGE",
      };
    });
  }, [serviceAreas, crawledPages, gscQueries]);

  // Zero-impression crawled pages (crawled 200 OK pages that have 0 or <5 impressions in GSC)
  const zeroImpressionPages = useMemo(() => {
    return crawledPages
      .filter((p) => typeof p.statusCode === "number" && p.statusCode < 300)
      .map((p) => {
        const path = (p.url.replace(/^https?:\/\/[^/]+/, "") || "/").toLowerCase().replace(/\/$/, "") || "/";
        const gsc = gscByPath.get(path);
        const wordCount = p.wordCount ?? 0;
        const reasons: string[] = [];
        if (wordCount > 0 && wordCount < 350) reasons.push(`Thin content (${wordCount} words)`);
        if (!p.metaDescription) reasons.push("Missing meta description");
        if (!p.h1) reasons.push("Missing H1 heading");
        if (reasons.length === 0) reasons.push("Needs local proof, internal links & city-specific copy");
        return {
          url: p.url,
          path,
          title: p.title || path,
          wordCount,
          impressions: gsc?.impressions ?? 0,
          clicks: gsc?.clicks ?? 0,
          reasons,
        };
      })
      .filter((p) => p.impressions < 5)
      .slice(0, 15);
  }, [crawledPages, gscByPath]);

  const blindSpotsCount = areaCoverage.filter((a) => a.status !== "ACTIVE").length;

  return (
    <div className="space-y-6 pb-16">
      {/* Header */}
      <header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-extrabold tracking-tight text-brand-950">
              Advanced Business Analysis
            </h1>
            <span className="rounded-full bg-signal-400 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-signal-ink">
              Pro Add-On
            </span>
          </div>
          <p className="mt-1 text-xs text-brand-500">
            Compares where {project?.name || "your business"} wants customers vs. where Google actually shows your pages.
          </p>
        </div>
        <Link
          href="/fix-engine"
          className="inline-flex items-center gap-1.5 rounded-xl bg-brand-950 px-4 py-2 text-xs font-bold text-white hover:bg-brand-800 transition"
        >
          <span>Open Action Plan</span>
          <ArrowRight size={13} />
        </Link>
      </header>

      {/* Top 3 KPI Summary */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-brand-200 bg-surface-1 p-5 shadow-2xs">
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-brand-400">
            <span>Target Locations</span>
            <MapPin size={14} className="text-primary-600" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-brand-950">{serviceAreas.length}</p>
          <p className="mt-1 text-xs text-brand-500">
            {blindSpotsCount} {blindSpotsCount === 1 ? "location has" : "locations have"} 0 Google impressions
          </p>
        </div>

        <div className="rounded-2xl border border-brand-200 bg-surface-1 p-5 shadow-2xs">
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-brand-400">
            <span>Zero-Impression Pages</span>
            <TrendingDown size={14} className="text-warning-600" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-brand-950">{zeroImpressionPages.length}</p>
          <p className="mt-1 text-xs text-brand-500">Live 200 OK pages Google is currently ignoring</p>
        </div>

        <div className="rounded-2xl border border-brand-200 bg-surface-1 p-5 shadow-2xs">
          <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-brand-400">
            <span>Core Offerings Tracked</span>
            <Target size={14} className="text-success-600" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-brand-950">{offerings.length}</p>
          <p className="mt-1 text-xs text-brand-500">Mapped against Search Console &amp; crawl data</p>
        </div>
      </div>

      {/* 1. Target Market vs. Google Reality */}
      <section className="rounded-2xl border border-brand-200 bg-surface-1 p-5 shadow-2xs space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-bold text-brand-950">Target Locations vs. Google Reality</h2>
            <p className="text-xs text-brand-500">
              Cities you target in your Business Profile compared against real Search Console impressions.
            </p>
          </div>
          <Globe size={16} className="text-brand-400" />
        </div>

        {areaCoverage.length === 0 ? (
          <p className="text-xs text-brand-500 py-4">
            No target service areas configured yet. Add your target cities in Settings to run location gap analysis.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {areaCoverage.map((item) => (
              <div
                key={item.area}
                className="flex items-center justify-between rounded-xl border border-brand-200/80 bg-surface-2/60 p-3 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-bold text-brand-950 truncate">{item.area}</p>
                  <p className="mt-0.5 text-[11px] text-brand-500">
                    {item.pagesCount} {item.pagesCount === 1 ? "page" : "pages"} · {item.impressions.toLocaleString()} impr · {item.clicks} clicks
                  </p>
                </div>
                <span
                  className={cn(
                    "shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase",
                    item.status === "ACTIVE"
                      ? "bg-success-50 text-success-700 border border-success-200"
                      : item.status === "ZERO_IMPRESSIONS"
                        ? "bg-warning-50 text-warning-700 border border-warning-200"
                        : "bg-error-50 text-error-700 border border-error-200",
                  )}
                >
                  {item.status === "ACTIVE" ? (
                    <span className="inline-flex items-center gap-1"><CheckCircle2 size={10} /> Active</span>
                  ) : item.status === "ZERO_IMPRESSIONS" ? (
                    "0 Impr"
                  ) : (
                    "No Page"
                  )}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 2. Zero-Impression Page Diagnosis */}
      <section className="rounded-2xl border border-brand-200 bg-surface-1 p-5 shadow-2xs space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-bold text-brand-950">Why Pages Are Getting Zero Impressions</h2>
            <p className="text-xs text-brand-500">
              Crawled pages with fewer than 5 Google impressions in the last 28 days, with content &amp; relevance diagnosis.
            </p>
          </div>
          <Compass size={16} className="text-brand-400" />
        </div>

        {zeroImpressionPages.length === 0 ? (
          <p className="text-xs text-brand-500 py-4">
            Run a Website Audit and connect Google Search Console to diagnose zero-impression pages.
          </p>
        ) : (
          <div className="divide-y divide-brand-100 rounded-xl border border-brand-200/80 overflow-hidden">
            {zeroImpressionPages.map((page) => (
              <div key={page.url} className="flex flex-col gap-2 bg-surface-1 p-3.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <a
                    href={page.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-mono text-xs font-semibold text-brand-950 hover:underline truncate block"
                  >
                    {page.path}
                  </a>
                  <p className="mt-0.5 text-[11px] text-brand-500 truncate">{page.title}</p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  {page.reasons.map((r) => (
                    <span
                      key={r}
                      className="inline-flex items-center gap-1 rounded-md bg-warning-50 border border-warning-200 px-2 py-0.5 text-[10.5px] font-medium text-warning-800"
                    >
                      <AlertTriangle size={10} />
                      {r}
                    </span>
                  ))}
                  <span className="rounded-md bg-surface-2 border border-brand-200 px-2 py-0.5 font-mono text-[10.5px] text-brand-600">
                    {page.impressions} impr
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 3. Competitor Local Benchmark CTA */}
      <section className="rounded-2xl border border-brand-200 bg-surface-1 p-5 shadow-2xs flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-signal-400 text-signal-ink">
            <Sparkles size={16} />
          </span>
          <div>
            <h3 className="text-sm font-bold text-brand-950">Compare Against Local Competitors</h3>
            <p className="text-xs text-brand-500">
              See which competitors are winning impressions in your target cities and what content they have on their pages.
            </p>
          </div>
        </div>
        <Link
          href="/competitor-intelligence"
          className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-brand-200 bg-surface-2 px-4 py-2 text-xs font-bold text-brand-900 hover:bg-brand-100 transition"
        >
          <span>Open Competitor Intelligence</span>
          <ArrowRight size={13} />
        </Link>
      </section>
    </div>
  );
}
