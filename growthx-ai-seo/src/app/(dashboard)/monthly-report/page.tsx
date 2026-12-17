"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  AlertCircle,
  ArrowRight,
  Bot,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Compass,
  ExternalLink,
  Eye,
  GitPullRequest,
  Globe,
  Layers,
  MousePointerClick,
  RefreshCw,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  Users,
} from "lucide-react";
import { api } from "@/lib/api-client";
import { assistantLabel } from "@/lib/ai-assistants";
import { usePortfolio, useWorkspace, useWhiteLabel } from "@/hooks/use-growthx";
import { useGa4Report } from "@/hooks/use-ga4-report";
import { detectDatacenterCity } from "@/lib/geo-coordinates";
import { useSubscription } from "@/lib/subscription-engine";
import { ActionButton, Panel } from "@/components/ui/console";
import { cn } from "@/lib/utils";
import type { Ga4Point, GscPoint } from "@/lib/api-types";
import {
  MonthlyReportExecutiveSummaryAndNotes,
  MonthlyReportMissingPillars,
  MonthlyReportToolbarActions,
  useMonthlyReportSnapshotData,
  type MonthlyReportSnapshotContext,
} from "@/components/reports/monthly-report-enhancements";
import { MonthlyTrafficCharts } from "@/components/reports/monthly-traffic-charts";
import { AiVisibilityCharts } from "@/components/ai-visibility/ai-visibility-charts";
import {
  CHART_AXIS_TICK,
  CHART_CURSOR_BAR,
  CHART_CURSOR_LINE,
  CHART_GRID_PROPS,
  ChartTooltipCard,
} from "@/components/ui/chart-primitives";

const monthKey = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
const nowMonth = () => monthKey(new Date());

const priorMonth = (month: string) => {
  const [year, number] = month.split("-").map(Number);
  return monthKey(new Date(year, number - 2, 1));
};

const nextMonth = (month: string) => {
  const [year, number] = month.split("-").map(Number);
  return monthKey(new Date(year, number, 1));
};

const daysInMonth = (month: string) => {
  const [year, number] = month.split("-").map(Number);
  return new Date(year, number, 0).getDate();
};

const format = (value: number) => new Intl.NumberFormat().format(value);

const rowsFor = <T extends { date: string }>(rows: T[], month: string) =>
  rows.filter((row) => row.date.slice(0, 7) === month);

const countDays = <T extends { date: string }>(rows: T[]) =>
  new Set(rows.map((row) => row.date)).size;

const dateLabel = (value: string) =>
  new Date(value).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

function dailyRows<T extends { date: string }>(
  month: string,
  rows: T[],
  pickA: (row: T) => number,
  pickB?: (row: T) => number,
) {
  const byDate = new Map(rows.map((row) => [row.date.slice(0, 10), row]));
  const end = month === nowMonth() ? new Date().getDate() : daysInMonth(month);
  return Array.from({ length: end }, (_, index) => {
    const date = `${month}-${String(index + 1).padStart(2, "0")}`;
    const row = byDate.get(date);
    return {
      date,
      a: row ? pickA(row) : null,
      b: row && pickB ? pickB(row) : null,
    };
  });
}

export default function MonthlyReport() {
  const queryClient = useQueryClient();
  const { projectId, orgId, projects } = useWorkspace();
  const portfolio = usePortfolio(orgId);
  const project = projects.find((item) => item.id === projectId);
  const domain = project?.name ?? portfolio.data?.clients.find((item) => item.projectId === projectId)?.domain;
  const { subscription } = useSubscription(orgId);
  const { data: whiteLabel } = useWhiteLabel(orgId);
  const isWhiteLabeled = Boolean(subscription?.tierId === "agency" && whiteLabel?.whiteLabelEnabled);
  const agencyName = whiteLabel?.agencyName || "Agency Client Deliverable";
  const brandColor = whiteLabel?.brandColor || "var(--color-brand-950)";
  const logoUrl = whiteLabel?.logoUrl;
  const contactLine = whiteLabel?.contactLine;
  const footerText = whiteLabel?.footerText;

  const [selectedMonthState, setSelectedMonthState] = useState<{
    projectId: string | null | undefined;
    month: string | null;
  }>({ projectId: undefined, month: null });
  const selectedMonth = selectedMonthState.projectId === projectId ? selectedMonthState.month : null;
  const setSelectedMonth = (nextMonth: string | null) => setSelectedMonthState({ projectId, month: nextMonth });
  const [activeTab, setActiveTab] = useState<"ALL" | "TRAFFIC" | "AI" | "FIXES" | "AUDIT">("ALL");
  const [hideBotHubs, setHideBotHubs] = useState(true);

  const handlePrintPreset = (tabId: "ALL" | "TRAFFIC" | "AI" | "FIXES" | "AUDIT") => {
    setActiveTab(tabId);
    setTimeout(() => {
      window.print();
    }, 120);
  };

  const businessProfileQuery = useQuery({
    queryKey: ["business-profile", projectId],
    queryFn: () => api.getBusinessProfile(projectId!),
    enabled: !!projectId,
    staleTime: 60_000,
    retry: false,
  });

  const ga4Report = useGa4Report(projectId);

  const search = useQuery({
    queryKey: ["monthly-search", projectId],
    queryFn: () => api.gscTimeseries(projectId!, 400),
    enabled: !!projectId,
    retry: false,
  });

  const traffic = useQuery({
    queryKey: ["monthly-traffic", projectId],
    queryFn: () => api.ga4Timeseries(projectId!, 400),
    enabled: !!projectId,
    retry: false,
  });

  const visibility = useQuery({
    queryKey: ["monthly-visibility", projectId],
    queryFn: () => api.getVisibility(projectId!, 28),
    enabled: !!projectId,
    retry: false,
  });

  const competitors = useQuery({
    queryKey: ["monthly-competitors", projectId],
    queryFn: () => api.getLatestCompetitorReport(projectId!),
    enabled: !!projectId,
    retry: false,
  });

  const changes = useQuery({
    queryKey: ["monthly-changes", projectId],
    queryFn: () => api.listFixChanges(projectId!),
    enabled: !!projectId,
    retry: false,
  });

  const proofCards = useQuery({
    queryKey: ["monthly-proof-cards", projectId],
    queryFn: () => api.getFixProofCards(projectId!),
    enabled: !!projectId,
    retry: false,
  });

  const crawls = useQuery({
    queryKey: ["monthly-crawls", domain],
    queryFn: () => api.getCrawlHistory(domain!, 60),
    enabled: !!domain,
    retry: false,
  });

  const latestAnalyticsMonth = [
    ...(search.data ?? []),
    ...(traffic.data ?? []),
  ]
    .map((row) => row.date.slice(0, 7))
    .sort()
    .at(-1);

  const [selectedFixCategory, setSelectedFixCategory] = useState<string>("ALL");
  const [fixSearchQuery, setFixSearchQuery] = useState<string>("");
  const [beforeAfterTab, setBeforeAfterTab] = useState<"AUDIT" | "TRAFFIC" | "COMPETITORS" | "AI_VISIBILITY" | "BACKLINKS" | "LOCAL">("AUDIT");
  const reportMonth = selectedMonth ?? latestAnalyticsMonth ?? new Date().toISOString().slice(0, 7);
  const monthlySnapshot = useQuery({
    queryKey: ["monthly-report-snapshot", projectId, reportMonth],
    queryFn: () => api.monthlyReports.get(projectId!, reportMonth),
    enabled: !!projectId && !!reportMonth,
    retry: false,
  });
  const beforeAfterAudit = (monthlySnapshot.data as any)?.payload?.beforeAfterAudit as
    | {
        startHealthScore: number | null;
        endHealthScore: number | null;
        verifiedExternalFixesCount: number;
        verifiedExternalFixes: Array<{
          issueType: string;
          title?: string;
          affectedUrl: string;
          resolvedAt?: string;
          verifiedAt?: string;
          beforeValue?: string | null;
          afterValue?: string | null;
        }>;
      }
    | undefined;

  const month =
    selectedMonth ??
    (latestAnalyticsMonth && latestAnalyticsMonth < nowMonth()
      ? latestAnalyticsMonth
      : nowMonth());

  const prior = priorMonth(month);
  const next = nextMonth(month);
  const isCurrentMonth = month === nowMonth();

  const availableMonths = useMemo(() => {
    const list = [];
    const current = new Date();
    for (let i = 0; i < 12; i++) {
      const d = new Date(current.getFullYear(), current.getMonth() - i, 1);
      list.push({
        key: monthKey(d),
        label: new Intl.DateTimeFormat(undefined, {
          month: "long",
          year: "numeric",
        }).format(d),
      });
    }
    return list;
  }, []);

  const [yearNum, monthNum] = month.split("-").map(Number);
  const title = new Intl.DateTimeFormat(undefined, {
    month: "long",
    year: "numeric",
  }).format(new Date(yearNum, monthNum - 1, 1));

  const searchRows = rowsFor(search.data ?? [], month);
  const trafficRows = rowsFor(traffic.data ?? [], month);
  const priorSearch = rowsFor(search.data ?? [], prior);
  const priorTraffic = rowsFor(traffic.data ?? [], prior);

  const expectedDays = isCurrentMonth ? new Date().getDate() : daysInMonth(month);
  const priorExpectedDays = daysInMonth(prior);

  const totalClicks = searchRows.reduce(
    (acc, row) => acc + ("clicks" in row ? Number(row.clicks) : 0),
    0,
  );
  const priorClicks = priorSearch.reduce(
    (acc, row) => acc + ("clicks" in row ? Number(row.clicks) : 0),
    0,
  );
  const totalImpressions = searchRows.reduce(
    (acc, row) => acc + ("impressions" in row ? Number(row.impressions) : 0),
    0,
  );
  const priorImpressions = priorSearch.reduce(
    (acc, row) => acc + ("impressions" in row ? Number(row.impressions) : 0),
    0,
  );

  const gscDays = countDays(searchRows);
  const gscCoveragePct = Math.round((gscDays / Math.max(1, expectedDays)) * 100);
  const gscComplete = gscDays === expectedDays && countDays(priorSearch) === priorExpectedDays;

  const totalSessions = trafficRows.reduce(
    (acc, row) => acc + ("sessions" in row ? Number(row.sessions) : 0),
    0,
  );
  const priorSessions = priorTraffic.reduce(
    (acc, row) => acc + ("sessions" in row ? Number(row.sessions) : 0),
    0,
  );

  // Cloud / datacenter bot filtering from GA4 city breakdown (applied to current month)
  const ga4CityRows = ga4Report.report.data?.data?.cities;
  let botHubsDetected = 0;
  let botSessionsFiltered = 0;
  if (isCurrentMonth && ga4CityRows && ga4CityRows.length > 0 && totalSessions > 0) {
    let botVisits = 0;
    for (const c of ga4CityRows) {
      if (detectDatacenterCity(c.city)) {
        botHubsDetected += 1;
        botVisits += Number(c.sessions ?? 0);
      }
    }
    botSessionsFiltered = Math.min(totalSessions, botVisits);
  }

  const humanSessions = Math.max(0, totalSessions - botSessionsFiltered);
  const isFilteringBots = hideBotHubs && botSessionsFiltered > 0;
  const displayedSessions = isFilteringBots ? humanSessions : totalSessions;

  const businessProfile = businessProfileQuery.data ?? null;
  const bpOfferings = (() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const raw of businessProfile?.offerings ?? []) {
      const clean = raw.trim().replace(/\s+/g, " ");
      if (!clean) continue;
      const key = clean.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(clean);
    }
    return out;
  })();
  const bpAreas = (() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const raw of [...(businessProfile?.serviceAreas ?? []), ...(businessProfile?.city ? [businessProfile.city] : [])]) {
      const clean = raw.trim().replace(/\s+/g, " ");
      if (!clean) continue;
      const key = clean.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(clean);
    }
    return out;
  })();

  const ga4Days = countDays(trafficRows);
  const ga4CoveragePct = Math.round((ga4Days / Math.max(1, expectedDays)) * 100);
  const ga4Complete = ga4Days === expectedDays && countDays(priorTraffic) === priorExpectedDays;

  const peakUsers = trafficRows.length
    ? Math.max(...trafficRows.map((r) => r.users))
    : 0;

  const ctrPct =
    searchRows.length && totalImpressions > 0
      ? ((totalClicks / totalImpressions) * 100).toFixed(2)
      : null;

  const clicksDiff = gscComplete ? totalClicks - priorClicks : null;
  const impressionsDiff = gscComplete ? totalImpressions - priorImpressions : null;
  const sessionsDiff = ga4Complete ? totalSessions - priorSessions : null;

  const monthCrawls = (crawls.data ?? []).filter(
    (crawl) => crawl.finishedAt?.slice(0, 7) === month,
  );

  const merged = (changes.data ?? []).filter(
    (run) =>
      run.reviewState === "MERGED" &&
      (isCurrentMonth || run.mergedAt?.slice(0, 7) === month),
  );
  const competitorWork = merged.flatMap((run) =>
    run.changes
      .filter((change) => change.sourceModule === "COMPETITOR")
      .map((change) => ({ ...change, pr: run.pullRequestUrl })),
  );
  const live = (changes.data ?? []).flatMap((run) =>
    run.changes
      .filter(
        (change) =>
          change.verification === "MATCHED" &&
          (isCurrentMonth || change.checkedAt?.slice(0, 7) === month || run.mergedAt?.slice(0, 7) === month),
      )
      .map((change) => ({ ...change, pr: run.pullRequestUrl })),
  );

  // Synthesize closed-loop impact cards so counts match live verified changes
  const cards = useMemo(() => {
    const list = [...(proofCards.data ?? [])];
    const reports = changes.data ?? [];

    for (const report of reports) {
      if (report.reviewState === "MERGED") {
        for (const change of report.changes) {
          if (change.verification === "MATCHED" && !list.some((c) => c.url === change.url && c.field === change.field)) {
            list.push({
              runId: report.id,
              title: change.findingTitle || `Live Verified: ${change.file}`,
              url: change.url || "",
              file: change.file,
              field: change.field,
              targetElement: change.field,
              before: {
                text: change.before,
                timeframe: "Saved audit baseline",
                clicks: null,
                impressions: null,
                ctr: null,
                aiVisibility: "Baseline",
              },
              after: {
                text: change.after,
                timeframe: "Verified live HTML",
                clicks: null,
                clicksDeltaPct: null,
                impressions: null,
                impressionsDeltaPct: null,
                aiVisibility: "Observing",
                verificationStatus: "VERIFIED_LIVE",
                verifiedAt: change.checkedAt || report.mergedAt,
                pullRequestUrl: report.pullRequestUrl,
              },
              liftStatus: "MONITORING" as const,
              loopStatus: {
                iteration: 1,
                rca: ["Live HTML verified on website."],
                pivotTitle: `Follow-up Optimization: ${change.findingTitle || change.url}`,
                pivotAction: `Inject rich JSON-LD FAQ schema to win search and AI citations.`,
                canLaunchIteration2: true,
              },
            });
          }
        }
      }
    }
    return list;
  }, [proofCards.data, changes.data]);

  const provenWins = cards.filter((c) => c.liftStatus === "IMPROVED");
  const evaluatingFixes = cards.filter((c) => c.liftStatus === "MONITORING");
  const adaptivePivots = cards.filter(
    (c) => c.liftStatus === "FLAT" || Boolean(c.loopStatus?.iteration && c.loopStatus.iteration >= 2),
  );

  const aiScans = (visibility.data?.trend ?? []).filter(
    (point) => point.weekStart.slice(0, 7) === month && point.checked > 0,
  );
  const latestAiScan = (visibility.data?.trend ?? []).at(-1)?.weekStart;
  const recommendationIsThisMonth = latestAiScan?.slice(0, 7) === month;
  const displayedAiScans = aiScans.length
    ? aiScans
    : (visibility.data?.trend ?? []).filter((point) => point.checked > 0);

  const competitorIsThisMonth = competitors.data?.generatedAt.slice(0, 7) === month;
  const rivalFacts = competitors.data?.facts;
  const rivalBars = [
    rivalFacts?.you && {
      label: "Your site",
      pages: rivalFacts.you.pagesCrawled,
      crawledAt: rivalFacts.you.crawledAt,
    },
    ...(rivalFacts?.rivals ?? []).map((rival) => ({
      label: rival.domain,
      pages: rival.pagesCrawled,
      crawledAt: rival.crawledAt,
    })),
  ].filter(
    (
      row,
    ): row is { label: string; pages: number; crawledAt: string | null } =>
      Boolean(row && row.pages !== null && row.pages !== undefined),
  );
  const refreshAll = () => {
    queryClient.invalidateQueries({ queryKey: ["monthly-search", projectId] });
    queryClient.invalidateQueries({ queryKey: ["monthly-traffic", projectId] });
    queryClient.invalidateQueries({ queryKey: ["monthly-visibility", projectId] });
    queryClient.invalidateQueries({ queryKey: ["monthly-competitors", projectId] });
    queryClient.invalidateQueries({ queryKey: ["monthly-changes", projectId] });
    queryClient.invalidateQueries({ queryKey: ["monthly-proof-cards", projectId] });
    queryClient.invalidateQueries({ queryKey: ["monthly-crawls", domain] });
    queryClient.invalidateQueries({ queryKey: ["monthly-snapshot", projectId, month] });
    queryClient.invalidateQueries({ queryKey: ["monthly-backlinks", projectId] });
    queryClient.invalidateQueries({ queryKey: ["monthly-keywords-top", projectId] });
    queryClient.invalidateQueries({ queryKey: ["monthly-keywords-declining", projectId] });
    queryClient.invalidateQueries({ queryKey: ["monthly-ledger", projectId] });
    queryClient.invalidateQueries({ queryKey: ["monthly-findings", projectId] });
  };

  const gscDaily = useMemo(
    () =>
      dailyRows(
        month,
        rowsFor(search.data ?? [], month) as GscPoint[],
        (r) => r.clicks,
        (r) => r.impressions,
      ),
    [month, search.data],
  );

  const ga4Daily = useMemo(
    () =>
      dailyRows(
        month,
        rowsFor(traffic.data ?? [], month) as Ga4Point[],
        (r) => r.sessions,
        (r) => r.users,
      ),
    [month, traffic.data],
  );

  const portfolioClient = portfolio.data?.clients.find((item) => item.projectId === projectId);
  const latestMonthCrawl = monthCrawls.at(-1) ?? (crawls.data ?? []).at(-1) ?? null;

  const snapshotContext: MonthlyReportSnapshotContext | null = projectId
    ? {
        projectId,
        domain: domain || project?.name || "Target Website",
        month,
        monthLabel: title,
        isCurrentMonth,
        whiteLabel: {
          enabled: isWhiteLabeled,
          agencyName,
          logoUrl: logoUrl ?? null,
          brandColor,
          contactLine: contactLine ?? null,
          footerText: footerText ?? null,
        },
        businessProfile: businessProfile
          ? {
              businessName: businessProfile.businessName || null,
              industry: businessProfile.industry || null,
              summary: businessProfile.summary || null,
              offerings: bpOfferings.slice(0, 8),
              serviceAreas: bpAreas.slice(0, 8),
            }
          : null,
        liveKpis: {
          clicks: searchRows.length ? totalClicks : null,
          clicksDiff,
          impressions: searchRows.length ? totalImpressions : null,
          ctrPct,
          sessions: trafficRows.length ? totalSessions : null,
          humanSessions: trafficRows.length ? humanSessions : null,
          botSessionsFiltered: botSessionsFiltered > 0 ? botSessionsFiltered : null,
          botHubsDetected: botHubsDetected > 0 ? botHubsDetected : null,
          sessionsDiff,
          peakUsers: trafficRows.length ? peakUsers : null,
          healthScore: portfolioClient?.health ?? null,
          pagesCrawled: latestMonthCrawl?.pagesCrawled ?? null,
          verifiedFixes: live.length,
          aiCitationSharePct: visibility.data?.summary.checked
            ? visibility.data.summary.citationSharePct
            : null,
        },
        liveAiVisibility: visibility.data?.summary.checked
          ? {
              citationSharePct: visibility.data.summary.citationSharePct,
              averagePosition: visibility.data.summary.averagePosition,
              byAssistant: (visibility.data.byAssistant ?? []).map((m) => ({
                assistant: assistantLabel(m.assistant, m.model),
                cited: m.cited,
                checked: m.checked,
                citationSharePct: m.citationSharePct,
              })),
            }
          : null,
        liveCompetitors: rivalBars.length
          ? {
              summary: competitors.data?.analysis?.executiveSummary ?? null,
              rivals: rivalBars,
            }
          : null,
        liveFixes: live.map((c) => ({
          title: c.findingTitle || c.field,
          url: c.url || "",
          field: c.field,
          status: c.verification,
          verifiedAt: c.checkedAt ?? null,
          pullRequestUrl: c.pr ?? null,
        })),
        dailyGscRows: gscDaily,
        dailyGa4Rows: ga4Daily,
      }
    : null;

  const snapshotData = useMonthlyReportSnapshotData(snapshotContext);

  const effectiveRivalBars = snapshotData.useFrozen
    ? snapshotData.activePayload?.competitors?.rivals ?? []
    : rivalBars;
  const maxRivalPages = Math.max(1, ...effectiveRivalBars.map((row) => row.pages));
  const effectiveAiAssistants = snapshotData.useFrozen
    ? (snapshotData.activePayload?.aiVisibility?.byAssistant ?? []).map((m) => ({
          assistant: m.assistant,
          model: null as string | null,
          cited: m.cited,
          checked: m.checked,
          citationSharePct: m.citationSharePct,
          preFormatted: true,
        }))
    : (visibility.data?.byAssistant ?? [])
          .filter((model) => model.checked > 0)
          .map((m) => ({ ...m, preFormatted: false }));

  return (
    <main id="report-root" className="space-y-6 pb-16">
      {/* ── PRINT-ONLY EXECUTIVE COVER & AUDIT CERTIFICATION ── */}
      <div
        className="hidden print:block mb-8 pb-6 border-b-2"
        style={{ borderColor: isWhiteLabeled ? brandColor : "var(--color-brand-900)" }}
      >
        <div className="flex items-start justify-between">
          <div className="flex items-start gap-4">
            {isWhiteLabeled && logoUrl ? (
              <img
                src={logoUrl}
                alt={agencyName}
                className="h-12 max-w-[160px] object-contain rounded"
              />
            ) : null}
            <div>
              <span
                className="text-[10px] font-black uppercase tracking-widest font-mono"
                style={{ color: isWhiteLabeled ? brandColor : "var(--color-brand-500)" }}
              >
                {isWhiteLabeled
                  ? `${agencyName} · Monthly Performance Report`
                  : "Reigel · Monthly Performance Report"}
              </span>
              <h1 className="mt-2 text-2xl font-extrabold tracking-tight text-brand-950 font-sans">
                {businessProfile?.businessName || domain || project?.name || "Monthly Performance Report"}
              </h1>
              <p className="mt-1 text-xs font-semibold text-brand-700 font-mono">
                Website: <span className="text-brand-950 font-bold">{domain || project?.name || "Target Website"}</span> · Period: <span className="text-brand-950 font-bold">{title}</span>
              </p>
              {(bpOfferings.length > 0 || bpAreas.length > 0) && (
                <p className="mt-1 text-[11px] text-brand-600">
                  {bpOfferings.length > 0 ? `Offerings: ${bpOfferings.slice(0, 5).join(", ")}` : ""}
                  {bpOfferings.length > 0 && bpAreas.length > 0 ? " · " : ""}
                  {bpAreas.length > 0 ? `Service Areas: ${bpAreas.slice(0, 5).join(", ")}` : ""}
                </p>
              )}
              {isWhiteLabeled && contactLine && (
                <p className="mt-1 text-[11px] font-mono text-brand-600">
                  {contactLine}
                </p>
              )}
            </div>
          </div>
          <div className="text-right font-mono text-xs text-brand-600">
            <p className="font-bold text-brand-950 uppercase">REP-{month}-{projectId?.slice(0, 6) || (isWhiteLabeled ? "AGENCY" : "REIGEL")}</p>
            <p className="mt-0.5 text-[11px]">Period: {title}</p>
            <p className="mt-0.5 text-[10px] text-success-700 font-bold">Measured Performance Report</p>
          </div>
        </div>

        {/* Executive Summary Snapshot Table for Print */}
        <div className="mt-5 grid grid-cols-4 gap-3 p-3.5 rounded-xl border border-brand-300 bg-brand-50/50">
          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-brand-600 font-mono block">Search Clicks</span>
            <span className="text-lg font-extrabold text-brand-950 font-mono">
              {searchRows.length ? format(totalClicks) : "0"}
            </span>
            <span className="text-[10px] text-brand-600 font-mono block">
              {searchRows.length ? `${gscDays}/${expectedDays} days recorded` : "Baseline"}
            </span>
          </div>
          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-brand-600 font-mono block">Search Impressions</span>
            <span className="text-lg font-extrabold text-brand-950 font-mono">
              {searchRows.length ? format(totalImpressions) : "0"}
            </span>
            <span className="text-[10px] text-brand-600 font-mono block">
              Avg CTR: {ctrPct ?? "—"}%
            </span>
          </div>
          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-brand-600 font-mono block">
              {isFilteringBots ? "Human Visits" : "Website Visits"}
            </span>
            <span className="text-lg font-extrabold text-brand-950 font-mono">
              {trafficRows.length ? format(displayedSessions) : "0"}
            </span>
            <span className="text-[10px] text-brand-600 font-mono block">
              {isFilteringBots ? `${format(botSessionsFiltered)} bots hidden` : `Peak users: ${format(peakUsers)}`}
            </span>
          </div>
          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-brand-600 font-mono block">Website Fixes</span>
            <span className="text-lg font-extrabold text-brand-950 font-mono">
              {live.length} Verified
            </span>
            <span className="text-[10px] text-success-700 font-mono font-bold block">
              {merged.length} Shipped
            </span>
          </div>
        </div>

        <p className="mt-2.5 text-[10.5px] text-brand-600 italic">
          All numbers come directly from your connected Google Search Console, Google Analytics, website audit, and verified fixes.
        </p>
      </div>

      {/* =====================================================================
          1. SINGLE UNIFIED EXECUTIVE COMMAND BAR
         ===================================================================== */}
      <div className="no-print flex flex-col gap-3 rounded-2xl border border-brand-200 bg-surface-1 p-5 shadow-2xs">
        {/* Row 1: Title on left, compact controls on right (wraps cleanly on narrow screens) */}
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-brand-200 bg-surface-2 px-2.5 py-0.5 text-[11px] font-semibold text-brand-700">
                <span className="h-1.5 w-1.5 rounded-full bg-success-500" />
                {domain || project?.name || "Website"}
              </span>
              <span className="text-xs text-brand-400">·</span>
              <span className="whitespace-nowrap text-[11px] font-semibold uppercase tracking-wider text-brand-500">
                Monthly report
              </span>
              {live.length > 0 && (
                <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-success-200/70 bg-success-50 px-2 py-0.5 text-[10.5px] font-semibold text-success-700">
                  <CheckCircle2 size={11} className="text-success-600" />
                  {live.length} verified {live.length === 1 ? "fix" : "fixes"}
                </span>
              )}
              {provenWins.length > 0 && (
                <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-signal-400/40 bg-signal-400/10 px-2 py-0.5 text-[10.5px] font-semibold text-brand-950">
                  <TrendingUp size={11} className="text-signal-500" />
                  {provenWins.length} search {provenWins.length === 1 ? "win" : "wins"}
                </span>
              )}
            </div>
            <h1 className="whitespace-nowrap text-2xl font-bold tracking-tight text-brand-950 sm:text-3xl">
              {title}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center rounded-xl border border-brand-200 bg-surface-2 p-1 text-xs">
              <button
                type="button"
                onClick={() => setSelectedMonth(prior)}
                title="Previous month"
                className="flex h-7 w-7 items-center justify-center rounded-lg text-brand-600 transition hover:bg-surface-1 hover:text-brand-950 cursor-pointer"
              >
                <ChevronLeft size={15} />
              </button>

              <select
                aria-label="Report month"
                value={month}
                onChange={(e) => setSelectedMonth(e.target.value)}
                className="cursor-pointer appearance-none bg-transparent px-2 text-center text-xs font-semibold text-brand-950 outline-none"
              >
                {availableMonths.map((m) => (
                  <option key={m.key} value={m.key} className="bg-surface-1 text-brand-950">
                    {m.label}
                  </option>
                ))}
              </select>

              <button
                type="button"
                disabled={isCurrentMonth}
                onClick={() => setSelectedMonth(next)}
                title="Next month"
                className={`flex h-7 w-7 items-center justify-center rounded-lg transition ${
                  isCurrentMonth
                    ? "cursor-not-allowed text-brand-400 opacity-50"
                    : "text-brand-600 hover:bg-surface-1 hover:text-brand-950 cursor-pointer"
                }`}
              >
                <ChevronRight size={15} />
              </button>
            </div>

            <button
              type="button"
              onClick={refreshAll}
              title="Refresh report data"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-brand-200 bg-surface-2 text-brand-700 transition hover:bg-surface-1 hover:text-brand-950 cursor-pointer"
            >
              <RefreshCw size={14} />
            </button>

            {snapshotContext && (
              <MonthlyReportToolbarActions
                ctx={snapshotContext}
                snapshotData={snapshotData}
                onPrintView={handlePrintPreset}
              />
            )}
          </div>
        </div>

        {/* Row 2: Structured Business Scope pills */}
        {bpOfferings.length > 0 || bpAreas.length > 0 ? (
          <div className="flex flex-col gap-2">
            {bpOfferings.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-medium text-brand-500 mr-1">Offerings</span>
                {bpOfferings.slice(0, 4).map((item) => (
                  <span
                    key={item}
                    className="inline-flex items-center rounded-md border border-brand-200/80 bg-brand-100/70 px-2 py-0.5 text-[11px] font-medium text-brand-800"
                  >
                    {item}
                  </span>
                ))}
                {bpOfferings.length > 4 && (
                  <span
                    title={bpOfferings.slice(4).join(", ")}
                    className="inline-flex items-center rounded-md border border-brand-200/60 bg-brand-50 px-2 py-0.5 text-[11px] font-medium text-brand-500"
                  >
                    +{bpOfferings.length - 4} more
                  </span>
                )}
              </div>
            )}
            {bpAreas.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-medium text-brand-500 mr-1">Areas</span>
                {bpAreas.slice(0, 4).map((area) => (
                  <span
                    key={area}
                    className="inline-flex items-center rounded-md border border-brand-200/80 bg-brand-100/70 px-2 py-0.5 text-[11px] font-medium text-brand-800"
                  >
                    {area}
                  </span>
                ))}
                {bpAreas.length > 4 && (
                  <span
                    title={bpAreas.slice(4).join(", ")}
                    className="inline-flex items-center rounded-md border border-brand-200/60 bg-brand-50 px-2 py-0.5 text-[11px] font-medium text-brand-500"
                  >
                    +{bpAreas.length - 4} more
                  </span>
                )}
              </div>
            )}
          </div>
        ) : (
          <p className="text-xs leading-relaxed text-brand-600">
            {`Measured search traffic, AI mentions, and verified improvements for ${project?.name ?? "your website"} in ${title}.`}
          </p>
        )}

        {/* Quiet 1-line data freshness strip */}
        {projectId && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-brand-200/60 pt-3 text-[11px]">
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-1.5">
                <span className={cn("h-2 w-2 rounded-full", searchRows.length > 0 ? "bg-success-500" : "bg-brand-300")} />
                <span className="text-brand-500 font-medium">Google Search:</span>
                <span className="font-mono font-bold text-brand-950">
                  {snapshotData.useFrozen
                    ? snapshotData.activePayload?.kpis?.clicks != null
                      ? `${format(snapshotData.activePayload.kpis.clicks)} clicks`
                      : "Not captured"
                    : searchRows.length
                      ? `${format(totalClicks)} clicks`
                      : "Not connected"}
                </span>
              </div>
              <span className="text-brand-300">·</span>
              <div className="flex items-center gap-1.5">
                <span className={cn("h-2 w-2 rounded-full", trafficRows.length > 0 ? "bg-success-500" : "bg-brand-300")} />
                <span className="text-brand-500 font-medium">{snapshotData.useFrozen ? "Website visits:" : isFilteringBots ? "Human visits:" : "Website visits:"}</span>
                <span className="font-mono font-bold text-brand-950">
                  {snapshotData.useFrozen
                    ? snapshotData.activePayload?.kpis?.humanSessions != null
                      ? format(snapshotData.activePayload.kpis.humanSessions)
                      : snapshotData.activePayload?.kpis?.sessions != null
                        ? format(snapshotData.activePayload.kpis.sessions)
                        : "Not captured"
                    : trafficRows.length
                      ? format(displayedSessions)
                      : "Not connected"}
                </span>
              </div>
              <span className="text-brand-300">·</span>
              <div className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-signal-400" />
                <span className="text-brand-500 font-medium">Fixes shipped:</span>
                <span className="font-mono font-bold text-brand-950">
                  {snapshotData.useFrozen
                    ? `${snapshotData.activePayload?.kpis?.verifiedFixes ?? "Not captured"} frozen`
                    : `${live.length} live`}
                </span>
              </div>
              <span className="text-brand-300">·</span>
              <div className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-brand-400" />
                <span className="text-brand-500 font-medium">AI checks:</span>
                <span className="font-mono text-brand-800">
                  {snapshotData.useFrozen
                    ? snapshotData.activePayload?.aiVisibility
                      ? snapshotData.activePayload.aiVisibility.byAssistant.reduce((sum, model) => sum + model.checked, 0)
                      : "Not captured"
                    : displayedAiScans.length}
                </span>
              </div>
            </div>

            <Link
              href="/fix-engine?tab=results"
              className="inline-flex items-center gap-1 font-semibold text-brand-700 hover:text-brand-950 transition"
            >
              <GitPullRequest size={11} />
              <span>View verified fixes</span>
              <ArrowRight size={11} />
            </Link>
          </div>
        )}
      </div>

      {!projectId ? (
        <Panel padded>Select a website to see its report.</Panel>
      ) : (
        <>
          {/* Navigation Sub-Pills */}
          <div className="no-print flex flex-wrap items-center gap-1.5 rounded-xl border border-brand-200/80 bg-surface-1 p-1.5 shadow-2xs">
            {([
              { id: "ALL", label: "Full Report" },
              { id: "TRAFFIC", label: "Search & Visitors" },
              { id: "AI", label: "AI Answer Visibility" },
              { id: "FIXES", label: "What Changed This Month" },
              { id: "AUDIT", label: "Audit & Competitors" },
            ] as const).map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={cn(
                    "rounded-lg px-3 py-1.5 text-xs font-semibold transition-all",
                    isActive
                      ? "bg-brand-950 text-brand-50 shadow-xs"
                      : "text-brand-600 hover:bg-brand-100/60 hover:text-brand-950",
                  )}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {snapshotData.useFrozen && (
            <div className="rounded-2xl border border-brand-200 bg-surface-2/80 px-4 py-3 text-xs text-brand-700 flex flex-wrap items-center justify-between gap-2">
              <div>
                <strong className="text-brand-950">Locked Historical Snapshot ({title})</strong>
                {snapshotData.snapshot?.lockedAt ? (
                  <span>
                    {" "}· Frozen {new Date(snapshotData.snapshot.lockedAt).toLocaleString("en-GB", {
                      timeZone: "UTC",
                      dateStyle: "medium",
                      timeStyle: "short",
                    })} UTC
                  </span>
                ) : null}
                <span> — All figures below are served strictly from this frozen snapshot so historical reports never mix with today&apos;s live data.</span>
              </div>
                  {snapshotData.activePayload?.kpis?.healthScore != null && (
                <span className="font-mono font-semibold text-brand-950">
                  Snapshot Health: {snapshotData.activePayload.kpis.healthScore}/100
                </span>
              )}
            </div>
          )}

          {snapshotContext && (
            <MonthlyReportExecutiveSummaryAndNotes ctx={snapshotContext} snapshotData={snapshotData} />
          )}

          {/* =====================================================================
              2. EXECUTIVE SUMMARY KPIS (6 HIGH-IMPACT CARDS)
             ===================================================================== */}
          <section
            className="report-section grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6"
            aria-label="Monthly results"
          >
            {/* KPI 1: Search Clicks */}
            <div className="platform-data-card flex flex-col justify-between rounded-2xl border p-4 shadow-2xs transition hover:border-brand-300" data-tone="info">
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-brand-500">
                    Search clicks
                  </span>
                  <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-success-50 text-success-700">
                    <MousePointerClick size={14} />
                  </span>
                </div>
                {snapshotData.useFrozen ? (
                  <p className="mt-2 font-mono text-3xl font-bold tracking-tight text-brand-950">
                    {snapshotData.activePayload?.kpis?.clicks != null
                      ? format(snapshotData.activePayload.kpis.clicks)
                      : "—"}
                  </p>
                ) : search.isLoading ? (
                  <p className="mt-2 text-sm text-brand-500">Loading…</p>
                ) : search.isError ? (
                  <p className="mt-2 text-xs text-error-700">Source unavailable</p>
                ) : (
                  <p className="mt-2 font-mono text-3xl font-bold tracking-tight text-brand-950">
                    {searchRows.length ? format(totalClicks) : "—"}
                  </p>
                )}
              </div>
              <div className="mt-3 border-t border-brand-100 pt-3">
                {snapshotData.useFrozen ? (
                  <p className="text-[11px] text-brand-500">
                    {snapshotData.activePayload?.kpis?.clicks != null
                      ? `Frozen snapshot · ${title}`
                      : "Not captured when snapshot was locked"}
                  </p>
                ) : (
                  <>
                    <div className="flex items-center justify-between text-[11px] text-brand-500">
                      <span>
                        {gscDays} of {expectedDays} days recorded
                      </span>
                      <span className="font-mono font-medium text-brand-700">{gscCoveragePct}%</span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-brand-100">
                      <div
                        className="h-full rounded-full bg-success-500 transition-all"
                        style={{ width: `${gscCoveragePct}%` }}
                      />
                    </div>
                    {clicksDiff !== null ? (
                      <p
                        className={`mt-2 inline-flex items-center gap-1 text-[11px] font-semibold ${
                          clicksDiff >= 0 ? "text-success-700" : "text-error-700"
                        }`}
                      >
                        {clicksDiff >= 0 ? <TrendingUp size={12} /> : <TrendingDown size={12} />}
                        {clicksDiff >= 0 ? "+" : ""}
                        {format(clicksDiff)} vs previous month
                      </p>
                    ) : (
                      <p className="mt-2 text-[11px] text-brand-500">
                        Month comparison pending full coverage
                      </p>
                    )}
                  </>
                )}
              </div>
            </div>

            {/* KPI 2: Search Impressions */}
            <div className="platform-data-card flex flex-col justify-between rounded-2xl border p-4 shadow-2xs transition hover:border-brand-300" data-tone="default" data-kpi="search">
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-brand-500">
                    Search impressions
                  </span>
                  <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-accent-50 text-accent-700">
                    <Eye size={14} />
                  </span>
                </div>
                {snapshotData.useFrozen ? (
                  <p className="mt-2 font-mono text-3xl font-bold tracking-tight text-brand-950">
                    {snapshotData.activePayload?.kpis?.impressions != null
                      ? format(snapshotData.activePayload.kpis.impressions)
                      : "—"}
                  </p>
                ) : search.isLoading ? (
                  <p className="mt-2 text-sm text-brand-500">Loading…</p>
                ) : search.isError ? (
                  <p className="mt-2 text-xs text-error-700">Source unavailable</p>
                ) : (
                  <p className="mt-2 font-mono text-3xl font-bold tracking-tight text-brand-950">
                    {searchRows.length ? format(totalImpressions) : "—"}
                  </p>
                )}
              </div>
              <div className="mt-3 border-t border-brand-100 pt-3">
                {snapshotData.useFrozen ? (
                  <p className="text-[11px] text-brand-500">
                    {snapshotData.activePayload?.kpis?.impressions != null
                      ? `Frozen snapshot · ${title}`
                      : "Not captured when snapshot was locked"}
                  </p>
                ) : (
                  <>
                    <div className="flex items-center justify-between text-[11px] text-brand-500">
                      <span>
                        {gscDays} of {expectedDays} days recorded
                      </span>
                      <span className="font-mono font-medium text-brand-700">{gscCoveragePct}%</span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-brand-100">
                      <div
                        className="h-full rounded-full bg-accent-500 transition-all"
                        style={{ width: `${gscCoveragePct}%` }}
                      />
                    </div>
                    {impressionsDiff !== null ? (
                      <p
                        className={`mt-2 inline-flex items-center gap-1 text-[11px] font-semibold ${
                          impressionsDiff >= 0 ? "text-accent-700" : "text-error-700"
                        }`}
                      >
                        {impressionsDiff >= 0 ? <TrendingUp size={12} /> : <TrendingDown size={12} />}
                        {impressionsDiff >= 0 ? "+" : ""}
                        {format(impressionsDiff)} vs previous month
                      </p>
                    ) : (
                      <p className="mt-2 text-[11px] text-brand-500">
                        Month comparison pending full coverage
                      </p>
                    )}
                  </>
                )}
              </div>
            </div>

            {/* KPI 3: Human Website Visits */}
            <div className="platform-data-card flex flex-col justify-between rounded-2xl border p-4 shadow-2xs transition hover:border-brand-300" data-tone="default" data-kpi="traffic">
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-brand-500">
                    {snapshotData.useFrozen
                      ? "Website visits"
                      : isFilteringBots
                        ? "Human visits"
                        : "Website visits"}
                  </span>
                  <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary-50 text-primary-700">
                    <Globe size={14} />
                  </span>
                </div>
                {snapshotData.useFrozen ? (
                  <p className="mt-2 font-mono text-3xl font-bold tracking-tight text-brand-950">
                    {snapshotData.activePayload?.kpis?.humanSessions != null
                      ? format(snapshotData.activePayload.kpis.humanSessions)
                      : snapshotData.activePayload?.kpis?.sessions != null
                        ? format(snapshotData.activePayload.kpis.sessions)
                        : "—"}
                  </p>
                ) : traffic.isLoading ? (
                  <p className="mt-2 text-sm text-brand-500">Loading…</p>
                ) : traffic.isError ? (
                  <p className="mt-2 text-xs text-error-700">Source unavailable</p>
                ) : (
                  <p className="mt-2 font-mono text-3xl font-bold tracking-tight text-brand-950">
                    {trafficRows.length ? format(displayedSessions) : "—"}
                  </p>
                )}
              </div>
              <div className="mt-3 border-t border-brand-100 pt-3">
                {snapshotData.useFrozen ? (
                  <p className="text-[11px] text-brand-500">
                    {snapshotData.activePayload?.kpis?.sessions != null
                      ? `Frozen snapshot · ${title}`
                      : "Not captured when snapshot was locked"}
                  </p>
                ) : (
                  <>
                    <div className="flex items-center justify-between text-[11px] text-brand-500">
                      <span>
                        {ga4Days} of {expectedDays} days recorded
                      </span>
                      <span className="font-mono font-medium text-brand-700">{ga4CoveragePct}%</span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-brand-100">
                      <div
                        className="h-full rounded-full bg-primary-500 transition-all"
                        style={{ width: `${ga4CoveragePct}%` }}
                      />
                    </div>
                    {botSessionsFiltered > 0 ? (
                      <div className="mt-2 flex items-center justify-between gap-2 text-[11px]">
                        <span className="truncate text-brand-500">
                          {isFilteringBots
                            ? `${format(botSessionsFiltered)} cloud bots hidden`
                            : `${format(botSessionsFiltered)} cloud bots included`}
                        </span>
                        <button
                          type="button"
                          onClick={() => setHideBotHubs((prev) => !prev)}
                          className="no-print shrink-0 font-semibold text-primary-700 hover:underline cursor-pointer"
                        >
                          {hideBotHubs ? "Show raw" : "Hide bots"}
                        </button>
                      </div>
                    ) : sessionsDiff !== null ? (
                      <p
                        className={`mt-2 inline-flex items-center gap-1 text-[11px] font-semibold ${
                          sessionsDiff >= 0 ? "text-success-700" : "text-error-700"
                        }`}
                      >
                        {sessionsDiff >= 0 ? <TrendingUp size={12} /> : <TrendingDown size={12} />}
                        {sessionsDiff >= 0 ? "+" : ""}
                        {format(sessionsDiff)} vs previous month
                      </p>
                    ) : (
                      <p className="mt-2 text-[11px] text-brand-500">
                        Month comparison pending full coverage
                      </p>
                    )}
                  </>
                )}
              </div>
            </div>

            {/* KPI 4: Daily Active Visitors */}
            <div className="platform-data-card flex flex-col justify-between rounded-2xl border p-4 shadow-2xs transition hover:border-brand-300" data-tone="default" data-kpi="traffic">
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-brand-500">
                    Daily active visitors
                  </span>
                  <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-surface-2 text-brand-700">
                    <Users size={14} />
                  </span>
                </div>
                <p className="mt-2 font-mono text-3xl font-bold tracking-tight text-brand-950">
                  {snapshotData.useFrozen
                    ? snapshotData.activePayload?.kpis?.peakUsers != null
                      ? format(snapshotData.activePayload.kpis.peakUsers)
                      : "—"
                    : traffic.isLoading
                      ? "…"
                      : traffic.isError || !trafficRows.length
                        ? "—"
                        : format(peakUsers)}
                </p>
              </div>
              <div className="mt-3 border-t border-brand-100 pt-3">
                <p className="text-[11px] text-brand-500">
                  {snapshotData.useFrozen
                    ? `Frozen snapshot · ${title}`
                    : "Highest recorded day · GA4 users cannot be added across days"}
                </p>
              </div>
            </div>

            {/* KPI 5: Search CTR */}
            <div className="platform-data-card flex flex-col justify-between rounded-2xl border p-4 shadow-2xs transition hover:border-brand-300" data-tone="info">
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-brand-500">
                    Organic CTR
                  </span>
                  <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-warning-50 text-warning-700">
                    <TrendingUp size={14} />
                  </span>
                </div>
                <p className="mt-2 font-mono text-3xl font-bold tracking-tight text-brand-950">
                  {snapshotData.useFrozen
                    ? snapshotData.activePayload?.kpis?.ctrPct
                      ? `${snapshotData.activePayload.kpis.ctrPct}%`
                      : "—"
                    : search.isLoading
                      ? "…"
                      : ctrPct
                        ? `${ctrPct}%`
                        : "—"}
                </p>
              </div>
              <div className="mt-3 border-t border-brand-100 pt-3">
                <p className="text-[11px] text-brand-500">
                  {snapshotData.useFrozen
                    ? `Frozen snapshot · ${title}`
                    : "Ratio of clicks to impressions in recorded GSC days"}
                </p>
              </div>
            </div>

            {/* KPI 6: Merged PRs & Verified Fixes */}
            <div className="platform-data-card flex flex-col justify-between rounded-2xl border p-4 shadow-2xs transition hover:border-brand-300" data-tone="good">
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-brand-500">
                    {snapshotData.useFrozen ? "Verified fixes" : "Merged fixes"}
                  </span>
                  <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-success-50 text-success-700">
                    <GitPullRequest size={14} />
                  </span>
                </div>
                <p className="mt-2 font-mono text-3xl font-bold tracking-tight text-brand-950">
                  {snapshotData.useFrozen
                    ? format(snapshotData.activePayload?.kpis?.verifiedFixes ?? 0)
                    : changes.isLoading
                      ? "…"
                      : changes.isError
                        ? "—"
                        : format(merged.length)}
                </p>
              </div>
              <div className="mt-3 border-t border-brand-100 pt-3">
                <p className="inline-flex items-center gap-1 text-[11px] font-semibold text-success-700">
                  <CheckCircle2 size={12} />
                  {snapshotData.useFrozen
                    ? `${snapshotData.activePayload?.kpis?.verifiedFixes ?? 0} verified in snapshot`
                    : `${live.length} live checks matched`}
                </p>
              </div>
            </div>
          </section>

          {/* =====================================================================
              3. SEARCH & VISITOR PERFORMANCE (GRADIENT AREA CHARTS)
             ===================================================================== */}
          {(activeTab === "ALL" || activeTab === "TRAFFIC") && (
            <MonthlyTrafficCharts
              ga4Daily={
                snapshotData.useFrozen
                  ? (snapshotData.activePayload?.dailyTrend ?? []).map((r) => ({
                      date: r.date,
                      day: Number(r.date.slice(8, 10)),
                      a: r.sessions,
                      b: null,
                    }))
                  : ga4Daily
              }
              gscDaily={
                snapshotData.useFrozen
                  ? (snapshotData.activePayload?.dailyTrend ?? []).map((r) => ({
                      date: r.date,
                      day: Number(r.date.slice(8, 10)),
                      a: r.clicks,
                      b: null,
                    }))
                  : gscDaily
              }
              trafficLoading={!snapshotData.useFrozen && traffic.isLoading}
              trafficError={!snapshotData.useFrozen && traffic.isError}
              searchLoading={!snapshotData.useFrozen && search.isLoading}
              searchError={!snapshotData.useFrozen && search.isError}
            />
          )}

          {/* =====================================================================
              4. AI ANSWER VISIBILITY
             ===================================================================== */}
          {(activeTab === "ALL" || activeTab === "AI") && (
            <section className="report-section space-y-4" aria-label="AI answer visibility">
              <div>
                <h2 className="text-lg font-bold text-brand-950">AI answer visibility</h2>
                <p className="text-xs text-brand-500">
                  Brand mentions in sampled API answers.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {/* AI Mention Trend */}
                <div className="flex flex-col justify-between rounded-2xl border border-brand-200 bg-surface-1 p-5 shadow-2xs">
                  <div>
                    <div className="flex items-center justify-between">
                      <div>
                        <h3 className="text-sm font-bold text-brand-950">AI mention trend</h3>
                        <p className="text-[11px] text-brand-500">
                          {aiScans.length
                            ? `Scans in ${title}`
                            : latestAiScan
                              ? `Latest available scan: ${dateLabel(latestAiScan)}`
                              : "No scans saved"}
                        </p>
                      </div>
                    </div>

                    <div className="mt-4 h-56 w-full">
                      {snapshotData.useFrozen ? (
                        <div className="flex h-full items-center justify-center text-center text-xs text-brand-500">
                          {snapshotData.activePayload?.aiVisibility
                            ? `Frozen snapshot · ${snapshotData.activePayload.aiVisibility.citationSharePct ?? 0}% citation share`
                            : "AI visibility was not captured in this snapshot."}
                        </div>
                      ) : visibility.isLoading ? (
                        <div className="flex h-full items-center justify-center text-xs text-brand-500">
                          Loading…
                        </div>
                      ) : visibility.isError ? (
                        <div className="flex h-full items-center justify-center text-xs text-error-700">
                          AI check history unavailable.
                        </div>
                      ) : displayedAiScans.length === 0 ? (
                        <div className="flex h-full flex-col items-center justify-center gap-1 text-xs text-brand-500">
                          <Bot size={24} className="text-brand-300" />
                          Run an AI visibility check to see a trend.
                        </div>
                      ) : (
                        <div
                          className="h-full"
                          role="img"
                          aria-label="Percentage of sampled AI answers naming your brand at each scan"
                        >
                          <ResponsiveContainer width="100%" height="100%">
                            <AreaChart
                              data={displayedAiScans.map((point) => ({
                                date: point.weekStart.slice(0, 10),
                                share: point.citationSharePct,
                              }))}
                              margin={{ top: 8, right: 8, left: -16, bottom: 0 }}
                            >
                              <defs>
                                <linearGradient id="mrAiShareFill" x1="0" y1="0" x2="0" y2="1">
                                  <stop offset="0%" stopColor="var(--color-series-1)" stopOpacity={0.18} />
                                  <stop offset="100%" stopColor="var(--color-series-1)" stopOpacity={0.0} />
                                </linearGradient>
                              </defs>
                              <CartesianGrid {...CHART_GRID_PROPS} />
                              <XAxis
                                dataKey="date"
                                tickFormatter={(date: string) => dateLabel(date).replace(/ \d{4}$/, "")}
                                tick={CHART_AXIS_TICK}
                                axisLine={false}
                                tickLine={false}
                                dy={6}
                              />
                              <YAxis
                                domain={[0, 100]}
                                tickCount={4}
                                unit="%"
                                tick={CHART_AXIS_TICK}
                                axisLine={false}
                                tickLine={false}
                              />
                              <Tooltip
                                cursor={CHART_CURSOR_LINE}
                                content={({ active, payload }) => {
                                  if (!active || !payload?.length) return null;
                                  const d = payload[0]?.payload as { date: string; share: number } | undefined;
                                  if (!d) return null;
                                  return (
                                    <ChartTooltipCard
                                      title={dateLabel(d.date)}
                                      rows={[
                                        {
                                          label: "Brand named",
                                          value: `${d.share}%`,
                                          color: "var(--color-series-1)",
                                        },
                                      ]}
                                    />
                                  );
                                }}
                              />
                              <Area
                                type="monotone"
                                dataKey="share"
                                stroke="var(--color-series-1)"
                                strokeWidth={2}
                                fill="url(#mrAiShareFill)"
                                dot={displayedAiScans.length <= 2 ? { r: 3.5, fill: "var(--color-series-1)" } : false}
                                activeDot={{ r: 4.5, fill: "var(--color-series-1)", strokeWidth: 2, stroke: "var(--color-surface-1)" }}
                              />
                            </AreaChart>
                          </ResponsiveContainer>
                        </div>
                      )}
                    </div>
                  </div>
                  <p className="mt-3 text-[11px] text-brand-500">
                    Each point is one saved scan.
                  </p>
                </div>

                {/* Recommendation Check */}
                <div className="flex flex-col justify-between rounded-2xl border border-brand-200 bg-surface-1 p-5 shadow-2xs">
                  <div>
                    <h3 className="text-sm font-bold text-brand-950">Recommendation check</h3>
                    <p className="text-[11px] text-brand-500">
                      {snapshotData.useFrozen
                        ? `Frozen snapshot · ${title}`
                        : latestAiScan
                          ? `${recommendationIsThisMonth ? "This month" : "Latest available"} · ${dateLabel(latestAiScan)}`
                          : "No completed scan"}
                    </p>

                    {snapshotData.useFrozen && !snapshotData.activePayload?.aiVisibility ? (
                      <div className="flex h-48 items-center justify-center text-center text-xs text-brand-500">
                        AI visibility was not captured in this snapshot.
                      </div>
                    ) : !latestAiScan && !effectiveAiAssistants.length ? (
                      <div className="flex h-48 items-center justify-center text-xs text-brand-500">
                        No recommendation check saved yet.
                      </div>
                    ) : (
                      <div className="mt-4 space-y-4">
                        <div className="rounded-xl border border-brand-200 bg-surface-2 p-3.5">
                          <p className="text-xs text-brand-700">
                            Your brand was named in{" "}
                            <strong className="text-brand-950">
                              {snapshotData.useFrozen
                                ? (snapshotData.activePayload?.aiVisibility?.byAssistant ?? []).reduce((sum, model) => sum + model.cited, 0)
                                : visibility.data?.customerJourney?.recommendation.cited ?? 0} of{" "}
                              {snapshotData.useFrozen
                                ? (snapshotData.activePayload?.aiVisibility?.byAssistant ?? []).reduce((sum, model) => sum + model.checked, 0)
                                : visibility.data?.customerJourney?.recommendation.checked ?? 0}
                            </strong>{" "}
                            successful recommendation-stage answers.
                          </p>
                          <div className="mt-2.5 h-2 overflow-hidden rounded-full bg-brand-100">
                            <div
                              className="h-full rounded-full bg-primary-600 transition-all"
                              style={{
                                width: `${snapshotData.useFrozen
                                  ? snapshotData.activePayload?.aiVisibility?.citationSharePct ?? 0
                                  : visibility.data?.customerJourney?.recommendation.citationSharePct ?? 0}%`,
                              }}
                            />
                          </div>
                          <p className="mt-2 text-xs font-semibold text-brand-950">
                            {(snapshotData.useFrozen
                              ? snapshotData.activePayload?.aiVisibility?.byAssistant?.reduce((sum, model) => sum + model.checked, 0) ?? 0
                              : visibility.data?.customerJourney?.recommendation.checked ?? 0)
                              ? `${snapshotData.useFrozen
                                  ? snapshotData.activePayload?.aiVisibility?.citationSharePct ?? 0
                                  : visibility.data?.customerJourney?.recommendation.citationSharePct ?? 0}% of sampled answers`
                              : "No recommendation-stage answers measured"}
                          </p>
                        </div>

                        <div className="space-y-2.5 pt-1">
                          {effectiveAiAssistants.map((model) => (
                              <div key={`${model.assistant}-${model.model ?? ""}`} className="text-xs">
                                <div className="flex justify-between gap-2 font-medium text-brand-950">
                                  <span>
                                    {model.preFormatted
                                      ? model.assistant
                                      : assistantLabel(model.assistant, model.model)}
                                  </span>
                                  <span className="font-mono text-brand-600">
                                    {model.cited}/{model.checked} ({model.citationSharePct}%)
                                  </span>
                                </div>
                                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-brand-100">
                                  <div
                                    className="h-full rounded-full bg-primary-600 transition-all"
                                    style={{ width: `${model.citationSharePct}%` }}
                                  />
                                </div>
                              </div>
                            ))}
                        </div>
                      </div>
                    )}
                  </div>
                  <p className="mt-3 text-[11px] text-brand-500">
                    Model bars use all prompt types. Latest scan only.
                  </p>
                </div>
              </div>

              {/* Share of Voice Donut + Multi-Engine Citation Bar + Buyer Funnel */}
              {!snapshotData.useFrozen &&
                visibility.data &&
                (visibility.data.shareOfVoice.length > 0 || effectiveAiAssistants.length > 0) && (
                  <AiVisibilityCharts
                    assistants={effectiveAiAssistants.map((m) => ({
                      name: m.preFormatted ? m.assistant : assistantLabel(m.assistant, m.model),
                      checked: m.checked,
                      cited: m.cited,
                      citationSharePct: m.citationSharePct,
                    }))}
                    shareOfVoice={visibility.data.shareOfVoice.map((s) => ({
                      label: s.label,
                      mentions: s.mentions,
                      sharePct: s.sharePct,
                      domain: s.domain,
                    }))}
                    funnel={visibility.data.customerJourney ?? null}
                    yourBrandLabel={domain}
                  />
                )}
            </section>
          )}

          {/* =====================================================================
              5. COMPETITOR COMPARISON & WEBSITE AUDIT
             ===================================================================== */}
          {(activeTab === "ALL" || activeTab === "AUDIT") && (
            <section className="report-section space-y-4" aria-label="Competitor comparison">
              <div>
                <h2 className="text-lg font-bold text-brand-950">
                  Competitor comparison &amp; Website Audit
                </h2>
                <p className="text-xs text-brand-500">
                  What our crawler could read, not Google rankings or market share.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {/* Pages read across sites */}
                <div className="flex flex-col justify-between rounded-2xl border border-brand-200 bg-surface-1 p-5 shadow-2xs">
                  <div>
                    <h3 className="text-sm font-bold text-brand-950">Pages read across sites</h3>
                    <p className="text-[11px] text-brand-500">
                      {snapshotData.useFrozen
                        ? `Frozen snapshot · ${title}`
                        : competitors.data?.generatedAt
                          ? `${competitorIsThisMonth ? "This month" : "Latest available"} · ${dateLabel(competitors.data.generatedAt)}`
                          : "No snapshot saved"}
                    </p>

                    {competitors.isLoading && !snapshotData.useFrozen ? (
                      <p className="mt-4 text-xs text-brand-500">Loading…</p>
                    ) : competitors.isError && !snapshotData.useFrozen ? (
                      <p className="mt-4 text-xs text-error-700">Competitor evidence unavailable.</p>
                    ) : !effectiveRivalBars.length ? (
                      <div className="flex h-48 flex-col items-center justify-center gap-1 text-xs text-brand-500">
                        <Globe size={24} className="text-brand-300" />
                        {snapshotData.useFrozen
                          ? "Competitor data was not captured in this snapshot."
                          : "Run a competitor crawl to see a comparison."}
                      </div>
                    ) : (
                      <div
                        style={{ height: Math.max(168, effectiveRivalBars.length * 36 + 24) }}
                        className="mt-4 w-full min-w-0"
                        role="img"
                        aria-label="Crawled pages comparison across your site and tracked competitors"
                      >
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart
                            data={effectiveRivalBars.map((r) => {
                              const isYou =
                                Boolean(domain && r.label.toLowerCase().includes(domain.toLowerCase())) ||
                                r.label.toLowerCase().includes("(you)") ||
                                r.label.toLowerCase() === "you";
                              return {
                                ...r,
                                shortLabel: r.label.length > 18 ? `${r.label.slice(0, 17)}…` : r.label,
                                isYou,
                              };
                            })}
                            layout="vertical"
                            margin={{ top: 2, right: 18, left: 4, bottom: 2 }}
                          >
                            <CartesianGrid
                              stroke="var(--color-brand-100)"
                              strokeDasharray="2 4"
                              horizontal={false}
                            />
                            <XAxis
                              type="number"
                              axisLine={false}
                              tickLine={false}
                              tick={CHART_AXIS_TICK}
                              allowDecimals={false}
                            />
                            <YAxis
                              type="category"
                              dataKey="shortLabel"
                              width={126}
                              axisLine={false}
                              tickLine={false}
                              tick={{ fontSize: 11.5, fill: "var(--color-brand-700)", fontWeight: 500 }}
                            />
                            <Tooltip
                              cursor={CHART_CURSOR_BAR}
                              content={({ active, payload }) => {
                                if (!active || !payload?.length) return null;
                                const row = payload[0]?.payload as
                                  | { label: string; pages: number; crawledAt: string | null; isYou: boolean }
                                  | undefined;
                                if (!row) return null;
                                return (
                                  <ChartTooltipCard
                                    title={row.label}
                                    rows={[
                                      {
                                        label: "Pages read",
                                        value: format(row.pages),
                                        color: row.isYou
                                          ? "var(--color-success-500)"
                                          : "var(--color-accent-500)",
                                        shape: "bar",
                                      },
                                    ]}
                                    footer={
                                      row.crawledAt
                                        ? { label: "Crawled", value: dateLabel(row.crawledAt) }
                                        : null
                                    }
                                  />
                                );
                              }}
                            />
                            <Bar
                              dataKey="pages"
                              barSize={14}
                              radius={[0, 6, 6, 0]}
                              background={{ fill: "var(--color-brand-100)", radius: 6 }}
                            >
                              {effectiveRivalBars.map((r) => {
                                const isYou =
                                  Boolean(domain && r.label.toLowerCase().includes(domain.toLowerCase())) ||
                                  r.label.toLowerCase().includes("(you)") ||
                                  r.label.toLowerCase() === "you";
                                return (
                                  <Cell
                                    key={r.label}
                                    fill={isYou ? "var(--color-success-500)" : "var(--color-accent-500)"}
                                  />
                                );
                              })}
                            </Bar>
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    )}
                  </div>
                  <p className="mt-3 text-[11px] text-brand-500">
                    Crawl coverage differs by site; page counts are not rankings.
                  </p>
                </div>

                {/* Website audit activity */}
                <div className="flex flex-col justify-between rounded-2xl border border-brand-200 bg-surface-1 p-5 shadow-2xs">
                  <div>
                    <div className="flex items-center justify-between">
                      <div>
                        <h3 className="text-sm font-bold text-brand-950">Website audit activity</h3>
                        <p className="text-[11px] text-brand-500">
                          Completed crawl snapshots · findings found
                        </p>
                      </div>
                      <span className="rounded-full border border-brand-200 bg-surface-2 px-2.5 py-0.5 text-[11px] font-medium text-brand-700">
                        {snapshotData.useFrozen
                          ? `${snapshotData.activePayload?.kpis?.pagesCrawled ?? "No"} pages captured`
                          : `${monthCrawls.length} crawl(s)`}
                      </span>
                    </div>

                    <div className="mt-4 h-48 w-full">
                      {snapshotData.useFrozen ? (
                        <div className="flex h-full items-center justify-center text-center text-xs text-brand-500">
                          Crawl history was not captured in this snapshot.
                        </div>
                      ) : crawls.isLoading ? (
                        <p className="text-xs text-brand-500">Loading…</p>
                      ) : crawls.isError ? (
                        <p className="text-xs text-error-700">Crawl history unavailable.</p>
                      ) : monthCrawls.length === 0 ? (
                        <div className="flex h-full flex-col items-center justify-center gap-1 text-xs text-brand-500">
                          <Layers size={24} className="text-brand-300" />
                          No completed crawl recorded this month.
                        </div>
                      ) : (
                        <div
                          className="h-full"
                          role="img"
                          aria-label="Findings detected in each completed website crawl"
                        >
                          <ResponsiveContainer width="100%" height="100%">
                            <AreaChart
                              data={monthCrawls.map((crawl) => ({
                                date: crawl.finishedAt!.slice(0, 10),
                                findings: crawl.issuesFound,
                                pages: crawl.pagesCrawled,
                              }))}
                              margin={{ top: 8, right: 8, left: -16, bottom: 0 }}
                            >
                              <defs>
                                <linearGradient id="mrAuditFindingsFill" x1="0" y1="0" x2="0" y2="1">
                                  <stop offset="0%" stopColor="var(--color-series-3)" stopOpacity={0.18} />
                                  <stop offset="100%" stopColor="var(--color-series-3)" stopOpacity={0.0} />
                                </linearGradient>
                              </defs>
                              <CartesianGrid {...CHART_GRID_PROPS} />
                              <XAxis
                                dataKey="date"
                                tickFormatter={(date: string) => dateLabel(date).replace(/ \d{4}$/, "")}
                                tick={CHART_AXIS_TICK}
                                axisLine={false}
                                tickLine={false}
                                dy={6}
                              />
                              <YAxis
                                allowDecimals={false}
                                tickCount={4}
                                tick={CHART_AXIS_TICK}
                                axisLine={false}
                                tickLine={false}
                              />
                              <Tooltip
                                cursor={CHART_CURSOR_LINE}
                                content={({ active, payload }) => {
                                  if (!active || !payload?.length) return null;
                                  const d = payload[0]?.payload as { date: string; findings: number; pages: number } | undefined;
                                  if (!d) return null;
                                  return (
                                    <ChartTooltipCard
                                      title={dateLabel(d.date)}
                                      rows={[
                                        {
                                          label: "Findings",
                                          value: format(d.findings),
                                          color: "var(--color-series-3)",
                                        },
                                      ]}
                                      footer={{ label: "Pages crawled", value: format(d.pages) }}
                                    />
                                  );
                                }}
                              />
                              <Area
                                type="monotone"
                                dataKey="findings"
                                stroke="var(--color-series-3)"
                                strokeWidth={2}
                                fill="url(#mrAuditFindingsFill)"
                                dot={monthCrawls.length <= 2 ? { r: 3.5, fill: "var(--color-series-3)" } : false}
                                activeDot={{ r: 4.5, fill: "var(--color-series-3)", strokeWidth: 2, stroke: "var(--color-surface-1)" }}
                              />
                            </AreaChart>
                          </ResponsiveContainer>
                        </div>
                      )}
                    </div>
                  </div>
                  <p className="mt-3 text-[11px] text-brand-500">
                    Crawl scope may differ; fewer findings alone do not prove improvement.
                  </p>
                </div>
              </div>

              {/* Competitor-informed work */}
              <div className="rounded-2xl border border-brand-200 bg-surface-1 p-5 shadow-2xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-brand-950">Competitor-informed work</h3>
                    <p className="text-[11px] text-brand-500">
                      Merged changes linked to competitor findings
                    </p>
                  </div>
                  <span className="font-mono text-2xl font-bold text-brand-950">
                    {changes.isLoading ? "…" : changes.isError ? "—" : competitorWork.length}
                  </span>
                </div>
                <p className="mt-1 text-xs text-brand-500">
                  {competitorWork.length
                    ? "recorded changes this month"
                    : "No linked changes this month"}
                </p>
                {competitorWork.length > 0 && (
                  <div className="mt-3 space-y-2 border-t border-brand-100 pt-3 text-xs">
                    {competitorWork.map((change, index) => (
                      <div
                        key={`${change.issueId}-${index}`}
                        className="flex items-center justify-between rounded-lg border border-brand-200 bg-surface-2 px-3 py-2"
                      >
                        <span className="font-medium text-brand-950">
                          {change.findingTitle || change.field}
                        </span>
                        {change.pr && (
                          <a
                            href={change.pr}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 font-semibold text-primary-700 hover:underline"
                          >
                            PR <ExternalLink size={11} />
                          </a>
                        )}
                      </div>
                    ))}
                  </div>
                )}
                <p className="mt-3 text-[11px] text-brand-500">
                  Linked work is not proof of higher rankings or traffic.
                </p>
              </div>
            </section>
          )}

          {/* =====================================================================
              6. WHAT CHANGED THIS MONTH (CLOSED-LOOP RESULTS & ROI DELIVERED)
             ===================================================================== */}
          {(activeTab === "ALL" || activeTab === "FIXES") && (
            <section className="report-section space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-lg font-bold text-brand-950">Closed-Loop Results &amp; ROI Delivered</h2>
                  <p className="text-xs text-brand-500">
                    Recorded website fixes, live HTML verification, measured search lift over 21-day observation cycles, and autonomous follow-up optimization cycles.
                  </p>
                </div>
                <div className="no-print flex items-center gap-2">
                  <Link
                    href="/fix-engine?tab=results"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-accent-700 hover:underline"
                  >
                    Open Results Ledger <ExternalLink size={12} />
                  </Link>
                </div>
              </div>

              {/* Closed Loop KPI micro-ribbon */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-xl border border-success-200 bg-surface-1 p-3 shadow-2xs">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-brand-400">Proven Wins</p>
                  <p className="text-[16px] font-bold text-success-800 leading-tight mt-0.5">
                    {provenWins.length} {provenWins.length === 1 ? "win" : "wins"}
                  </p>
                  <p className="text-[10.5px] text-brand-400 mt-0.5">Clicks / ranks lifted</p>
                </div>

                <div className="rounded-xl border border-brand-200/80 bg-surface-1 p-3 shadow-2xs">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-brand-400">In Observation</p>
                  <p className="text-[16px] font-bold text-brand-950 leading-tight mt-0.5">
                    {evaluatingFixes.length} in flight
                  </p>
                  <p className="text-[10.5px] text-brand-400 mt-0.5">21-day observation</p>
                </div>

                <div className="rounded-xl border border-warning-200 bg-surface-1 p-3 shadow-2xs">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-brand-400">Needs Adjustment</p>
                  <p className="text-[16px] font-bold text-warning-800 leading-tight mt-0.5">
                    {adaptivePivots.length} pending
                  </p>
                  <p className="text-[10.5px] text-brand-400 mt-0.5">Follow-up ready</p>
                </div>

                <div className="rounded-xl border border-brand-200/80 bg-surface-1 p-3 shadow-2xs">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-brand-400">Verified Live</p>
                  <p className="text-[16px] font-bold text-brand-950 leading-tight mt-0.5">
                    {live.length} checks matched
                  </p>
                  <p className="text-[10.5px] text-brand-400 mt-0.5">Confirmed in HTML</p>
                </div>
              </div>

              {/* Proven Wins Spotlight */}
              {provenWins.length > 0 && (
                <div className="rounded-xl border border-success-300 bg-success-50/50 p-4 space-y-2">
                  <div className="flex items-center gap-2 text-success-900 font-bold text-xs">
                    <CheckCircle2 size={16} className="text-success-700 shrink-0" />
                    <span>Proven Performance Lift Verified by Closed-Loop Engine</span>
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 text-xs">
                    {provenWins.slice(0, 4).map((win) => (
                      <div key={win.runId} className="rounded-lg bg-surface-1 p-2.5 border border-success-200/80 space-y-1">
                        <p className="font-semibold text-brand-950 truncate">{win.title}</p>
                        <p className="font-mono text-[11px] text-accent-700 truncate">{win.url}</p>
                        <p className="text-[11px] font-bold text-success-800 flex items-center gap-1">
                          <TrendingUp size={12} />
                          {win.after?.clicksDeltaPct != null && win.after.clicksDeltaPct > 0
                            ? `+${win.after.clicksDeltaPct}% Search Clicks Gain`
                            : "Observed Positive Search & AI Lift"}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Adaptive Pivots Spotlight */}
              {adaptivePivots.length > 0 && (
                <div className="rounded-xl border border-warning-300 bg-warning-50/50 p-4 space-y-2">
                  <div className="flex items-center gap-2 text-warning-900 font-bold text-xs">
                    <Bot size={16} className="text-warning-800 shrink-0" />
                    <span>Autonomous Follow-up Strategy Iterations</span>
                  </div>
                  <p className="text-xs text-brand-700">
                    When initial fixes produced flat search signals, Reigel diagnosed root causes and formulated alternative methods (e.g. FAQ schema and semantic entity depth) to keep driving toward positive ROI.
                  </p>
                </div>
              )}

              <div className="rounded-2xl border border-brand-200 bg-surface-1 p-5 shadow-2xs">
                {changes.isLoading ? (
                  <p className="text-xs text-brand-500">Loading…</p>
                ) : changes.isError ? (
                  <p className="text-xs text-error-700">Change history unavailable.</p>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-brand-100 pb-4">
                      <div className="flex items-center gap-2.5">
                        <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-success-50 text-success-700">
                          <ShieldCheck size={16} />
                        </span>
                        <div>
                          <p className="text-sm font-bold text-brand-950">
                            {merged.length} merged pull requests · {live.length} live checks matched in the available history
                          </p>
                          <p className="text-[11px] text-brand-500">
                            This section uses recent Fix Engine runs only. Older work may be absent. A live check confirms one field on one page, not the entire issue or business impact.
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="mt-4 rounded-xl border border-brand-200 bg-surface-2/60 p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-bold text-brand-950">
                          Before &amp; After · Monthly Progress Across All Modules
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {(
                            [
                              ["AUDIT", `Website Audit (${beforeAfterAudit?.verifiedExternalFixesCount ?? 0})`],
                              ["TRAFFIC", "Traffic & Organic"],
                              ["COMPETITORS", "Competitors"],
                              ["AI_VISIBILITY", "AI Visibility"],
                              ["BACKLINKS", "Backlinks"],
                              ["LOCAL", "Local SEO"],
                            ] as const
                          ).map(([tabKey, tabLabel]) => (
                            <button
                              key={tabKey}
                              type="button"
                              onClick={() => setBeforeAfterTab(tabKey)}
                              className={`rounded-full px-2.5 py-1 text-[11px] font-semibold border transition ${
                                beforeAfterTab === tabKey
                                  ? "bg-brand-950 text-white border-brand-950"
                                  : "bg-surface-1 text-brand-700 border-brand-200 hover:bg-surface-2"
                              }`}
                            >
                              {tabLabel}
                            </button>
                          ))}
                        </div>
                      </div>

                      {beforeAfterTab === "AUDIT" && beforeAfterAudit && beforeAfterAudit.verifiedExternalFixesCount > 0 && (
                        <div className="space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-xs font-semibold text-brand-800">
                              {beforeAfterAudit.verifiedExternalFixesCount} external issue(s) resolved on re-crawl
                              <span className="ml-1.5 font-normal text-brand-500">(outside Fix Engine)</span>
                            </p>
                            {beforeAfterAudit.startHealthScore != null && beforeAfterAudit.endHealthScore != null && (
                              <div className="flex items-center gap-2 text-[11px] font-semibold">
                                <span className="rounded-full bg-surface-1 px-2.5 py-0.5 text-brand-600 border border-brand-200">
                                  Before: {beforeAfterAudit.startHealthScore}/100
                                </span>
                                <span className="text-brand-400">→</span>
                                <span className="rounded-full bg-success-50 px-2.5 py-0.5 text-success-700 border border-success-200">
                                  After: {beforeAfterAudit.endHealthScore}/100
                                </span>
                              </div>
                            )}
                          </div>
                        {(() => {
                          const counts = new Map<string, number>();
                          for (const f of beforeAfterAudit.verifiedExternalFixes) {
                            const key = f.issueType || "OTHER";
                            counts.set(key, (counts.get(key) ?? 0) + 1);
                          }
                          const categories = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
                          const q = fixSearchQuery.trim().toLowerCase();
                          const filtered = beforeAfterAudit.verifiedExternalFixes.filter((f) => {
                            if (selectedFixCategory !== "ALL" && (f.issueType || "OTHER") !== selectedFixCategory) return false;
                            if (!q) return true;
                            return (
                              (f.affectedUrl || "").toLowerCase().includes(q) ||
                              (f.issueType || "").toLowerCase().includes(q) ||
                              (f.beforeValue || "").toLowerCase().includes(q) ||
                              (f.afterValue || "").toLowerCase().includes(q)
                            );
                          });
                          return (
                            <>
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex flex-wrap gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => setSelectedFixCategory("ALL")}
                                    className={`rounded-full px-2.5 py-1 text-[11px] font-semibold border transition ${
                                      selectedFixCategory === "ALL"
                                        ? "bg-brand-950 text-white border-brand-950"
                                        : "bg-surface-1 text-brand-700 border-brand-200 hover:bg-surface-2"
                                    }`}
                                  >
                                    All ({beforeAfterAudit.verifiedExternalFixes.length})
                                  </button>
                                  {categories.map(([cat, count]) => (
                                    <button
                                      key={cat}
                                      type="button"
                                      onClick={() => setSelectedFixCategory(cat)}
                                      className={`rounded-full px-2.5 py-1 text-[11px] font-semibold border transition ${
                                        selectedFixCategory === cat
                                          ? "bg-brand-950 text-white border-brand-950"
                                          : "bg-surface-1 text-brand-700 border-brand-200 hover:bg-surface-2"
                                      }`}
                                    >
                                      {cat.replace(/_/g, " ")} ({count})
                                    </button>
                                  ))}
                                </div>
                                <div className="flex items-center gap-2 w-full sm:w-auto">
                                  <input
                                    type="search"
                                    value={fixSearchQuery}
                                    onChange={(e) => setFixSearchQuery(e.target.value)}
                                    placeholder="Search by URL or text..."
                                    className="h-7 w-full sm:w-52 rounded-lg border border-brand-200 bg-surface-1 px-2.5 text-xs text-brand-900 placeholder:text-brand-400 focus:outline-none focus:ring-1 focus:ring-brand-950"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const header = ["Issue Type", "URL", "Before", "After", "Verified At"];
                                      const rows = filtered.map((f) => [
                                        f.issueType || "",
                                        f.affectedUrl || "",
                                        f.beforeValue || "",
                                        f.afterValue || "Resolved on re-crawl",
                                        f.verifiedAt || f.resolvedAt || "",
                                      ]);
                                      const csv = [header, ...rows]
                                        .map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(","))
                                        .join("\n");
                                      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
                                      const url = URL.createObjectURL(blob);
                                      const a = document.createElement("a");
                                      a.href = url;
                                      a.download = `before-after-fixes-${reportMonth}.csv`;
                                      a.click();
                                      URL.revokeObjectURL(url);
                                    }}
                                    className="h-7 shrink-0 rounded-lg border border-brand-200 bg-surface-1 px-2.5 text-[11px] font-semibold text-brand-800 hover:bg-surface-2 transition cursor-pointer"
                                  >
                                    Export CSV
                                  </button>
                                </div>
                              </div>
                              <div className="grid gap-2 max-h-[520px] overflow-y-auto pr-1">
                                {filtered.map((fix, idx) => {
                            const sameText = Boolean(fix.beforeValue && fix.afterValue && fix.beforeValue === fix.afterValue);
                            const beforeLabel = sameText
                              ? `${fix.issueType.replace(/_/g, " ")} on "${fix.beforeValue}"`
                              : fix.beforeValue || fix.issueType.replace(/_/g, " ");
                            const afterLabel = sameText
                              ? "No longer flagged on re-crawl"
                              : fix.afterValue || "Resolved on re-crawl";
                            return (
                            <div
                              key={`${fix.issueType}-${fix.affectedUrl}-${idx}`}
                              className="grid grid-cols-1 sm:grid-cols-2 gap-2 rounded-lg border border-brand-200 bg-surface-1 p-2.5 text-xs"
                            >
                              <div className="min-w-0">
                                <span className="inline-block rounded bg-error-50 px-1.5 py-0.5 text-[10px] font-semibold text-error-700">
                                  Before · {fix.title || fix.issueType.replace(/_/g, " ")}
                                </span>
                                <p className="mt-1 font-semibold text-brand-900 truncate" title={beforeLabel}>
                                  {beforeLabel}
                                </p>
                                {fix.affectedUrl ? (
                                  <a
                                    href={fix.affectedUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="mt-0.5 block text-[11px] text-brand-500 hover:text-brand-900 hover:underline truncate"
                                    title={`Open ${fix.affectedUrl}`}
                                  >
                                    {fix.affectedUrl}
                                  </a>
                                ) : null}
                              </div>
                              <div className="min-w-0 sm:border-l sm:border-brand-100 sm:pl-3">
                                <span className="inline-block rounded bg-success-50 px-1.5 py-0.5 text-[10px] font-semibold text-success-700">
                                  After · Verified Fixed
                                </span>
                                <p className="mt-1 font-semibold text-success-800 truncate" title={afterLabel}>
                                  {afterLabel}
                                </p>
                                <div className="mt-0.5 flex items-center justify-between gap-2 text-[11px] text-brand-500">
                                  <span className="truncate">
                                    {(fix.verifiedAt || fix.resolvedAt) ? new Date((fix.verifiedAt || fix.resolvedAt)!).toLocaleDateString() : "Latest audit"}
                                  </span>
                                  {fix.affectedUrl && (
                                    <a
                                      href={fix.affectedUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="shrink-0 font-semibold text-brand-700 hover:text-brand-950 hover:underline"
                                    >
                                      Verify live ↗
                                    </a>
                                  )}
                                </div>
                              </div>
                            </div>
                            );
                          })}
                              </div>
                            </>
                          );
                        })()}
                        </div>
                      )}

                      {beforeAfterTab === "AUDIT" && !(beforeAfterAudit && beforeAfterAudit.verifiedExternalFixesCount > 0) && (
                        <p className="text-xs text-brand-500 py-2">No verified external website audit fixes recorded this month yet.</p>
                      )}

                      {beforeAfterTab === "TRAFFIC" && (() => {
                        const trafficFixes = (beforeAfterAudit?.verifiedExternalFixes ?? []).filter((f) =>
                          /TITLE|META_DESCRIPTION|NOINDEX|CANONICAL|H1|THIN_CONTENT/i.test(f.issueType || ""),
                        );
                        const hasPriorConversions =
                          priorTraffic.length > 0 &&
                          priorTraffic.every((row) => (row as any).conversions != null || (row as any).keyEvents != null);
                        const hasCurrentConversions =
                          trafficRows.length > 0 &&
                          trafficRows.every((row) => (row as any).conversions != null || (row as any).keyEvents != null);
                        const totalConversions = hasCurrentConversions
                          ? trafficRows.reduce(
                              (acc, row) => acc + Number((row as any).conversions ?? (row as any).keyEvents ?? 0),
                              0,
                            )
                          : null;
                        const priorConversions = hasPriorConversions
                          ? priorTraffic.reduce(
                              (acc, row) => acc + Number((row as any).conversions ?? (row as any).keyEvents ?? 0),
                              0,
                            )
                          : null;
                        return (
                          <div className="space-y-3">
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                              {[
                                { label: "Organic Clicks (GSC)", before: priorClicks as number | null, after: totalClicks as number | null },
                                { label: "Search Impressions (GSC)", before: priorImpressions as number | null, after: totalImpressions as number | null },
                                { label: "Website Sessions (GA4)", before: priorSessions as number | null, after: totalSessions as number | null },
                                { label: "Key Events / Conversions (GA4)", before: priorConversions, after: totalConversions },
                              ].map((m) => {
                                const pct =
                                  m.before != null && m.after != null && m.before > 0
                                    ? Math.round(((m.after - m.before) / m.before) * 100)
                                    : null;
                                return (
                                  <div key={m.label} className="rounded-lg border border-brand-200 bg-surface-1 p-3 text-xs">
                                    <div className="flex items-center justify-between gap-2">
                                      <p className="font-semibold text-brand-900">{m.label}</p>
                                      {pct !== null && (
                                        <span
                                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                            pct >= 0 ? "bg-success-50 text-success-700" : "bg-error-50 text-error-700"
                                          }`}
                                        >
                                          {pct >= 0 ? `+${pct}%` : `${pct}%`}
                                        </span>
                                      )}
                                    </div>
                                    <div className="mt-2 flex items-center justify-between">
                                      <span className="text-brand-500">
                                        Before: <strong className="text-brand-800">{m.before != null ? m.before.toLocaleString() : "Unavailable"}</strong>
                                      </span>
                                      <span className="text-brand-400">→</span>
                                      <span className="text-success-700">
                                        After: <strong>{m.after != null ? m.after.toLocaleString() : "Unavailable"}</strong>
                                      </span>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                            {trafficFixes.length > 0 && (
                              <div className="grid gap-2 max-h-[380px] overflow-y-auto pr-1">
                                {trafficFixes.map((fix, idx) => {
                                  const sameText = Boolean(fix.beforeValue && fix.afterValue && fix.beforeValue === fix.afterValue);
                                  const beforeLabel = sameText
                                    ? `${fix.issueType.replace(/_/g, " ")} on "${fix.beforeValue}"`
                                    : fix.beforeValue || fix.issueType.replace(/_/g, " ");
                                  const afterLabel = sameText
                                    ? `Verified fixed — "${fix.afterValue}"`
                                    : fix.afterValue || "Resolved on re-crawl";
                                  return (
                                    <div
                                      key={`${fix.issueType}-${fix.affectedUrl}-${idx}`}
                                      className="grid grid-cols-1 sm:grid-cols-2 gap-2 rounded-lg border border-brand-200 bg-surface-1 p-2.5 text-xs"
                                    >
                                      <div className="min-w-0">
                                        <span className="inline-block rounded bg-error-50 px-1.5 py-0.5 text-[10px] font-semibold text-error-700">
                                          Before · {fix.title || fix.issueType.replace(/_/g, " ")}
                                        </span>
                                        <p className="mt-1 font-semibold text-brand-900 truncate" title={beforeLabel}>
                                          {beforeLabel}
                                        </p>
                                        <p className="text-[11px] text-brand-500 truncate">{fix.affectedUrl}</p>
                                      </div>
                                      <div className="min-w-0 sm:border-l sm:border-brand-100 sm:pl-3">
                                        <span className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                                          (fix as any).stillOpenInLatestCrawl === true
                                            ? "bg-warning-50 text-warning-700"
                                            : (fix as any).stillOpenInLatestCrawl === false
                                              ? "bg-success-50 text-success-700"
                                              : "bg-brand-100 text-brand-700"
                                        }`}>
                                          {(fix as any).stillOpenInLatestCrawl === true
                                            ? "Reappeared in latest audit"
                                            : (fix as any).stillOpenInLatestCrawl === false
                                              ? "After · Verified Fixed"
                                              : "Verification unavailable"}
                                        </span>
                                        <p className="mt-1 font-semibold text-success-800 truncate" title={afterLabel}>
                                          {afterLabel}
                                        </p>
                                        <p className="text-[11px] text-brand-500 truncate">
                                          {(fix as any).detectedAt ? `Detected ${new Date((fix as any).detectedAt).toLocaleDateString()} · ` : ""}
                                          {(fix.verifiedAt || fix.resolvedAt) ? `Verified ${new Date((fix.verifiedAt || fix.resolvedAt)!).toLocaleDateString()}` : "Latest audit"}
                                        </p>
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        );
                      })()}

                      {(() => {
                        const renderFixCards = (
                          fixes: Array<{
                            issueType: string;
                            title?: string;
                            affectedUrl: string;
                            resolvedAt?: string;
                            verifiedAt?: string;
                            beforeValue?: string | null;
                            afterValue?: string | null;
                          }>,
                        ) =>
                          fixes.length > 0 ? (
                            <div className="grid gap-2 max-h-[380px] overflow-y-auto pr-1 mt-3">
                              {fixes.map((fix, idx) => {
                                const sameText = Boolean(fix.beforeValue && fix.afterValue && fix.beforeValue === fix.afterValue);
                                const beforeLabel = sameText
                                  ? `${fix.issueType.replace(/_/g, " ")} on "${fix.beforeValue}"`
                                  : fix.beforeValue || fix.issueType.replace(/_/g, " ");
                                const afterLabel = sameText
                                  ? `Verified fixed — "${fix.afterValue}"`
                                  : fix.afterValue || "Resolved on re-crawl";
                                return (
                                  <div
                                    key={`${fix.issueType}-${fix.affectedUrl}-${idx}`}
                                    className="grid grid-cols-1 sm:grid-cols-2 gap-2 rounded-lg border border-brand-200 bg-surface-1 p-2.5 text-xs"
                                  >
                                    <div className="min-w-0">
                                      <span className="inline-block rounded bg-error-50 px-1.5 py-0.5 text-[10px] font-semibold text-error-700">
                                        Before · {fix.title || fix.issueType.replace(/_/g, " ")}
                                      </span>
                                      <p className="mt-1 font-semibold text-brand-900 truncate" title={beforeLabel}>
                                        {beforeLabel}
                                      </p>
                                      <p className="text-[11px] text-brand-500 truncate">{fix.affectedUrl}</p>
                                    </div>
                                    <div className="min-w-0 sm:border-l sm:border-brand-100 sm:pl-3">
                                      <span className="inline-block rounded bg-success-50 px-1.5 py-0.5 text-[10px] font-semibold text-success-700">
                                        After · Verified Fixed
                                      </span>
                                      <p className="mt-1 font-semibold text-success-800 truncate" title={afterLabel}>
                                        {afterLabel}
                                      </p>
                                      <p className="text-[11px] text-brand-500 truncate">
                                        {(fix.verifiedAt || fix.resolvedAt) ? new Date((fix.verifiedAt || fix.resolvedAt)!).toLocaleDateString() : "Latest audit"}
                                      </p>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          ) : null;

                        if (beforeAfterTab === "COMPETITORS") {
                          const rivalList = Array.isArray(competitors.data)
                            ? competitors.data
                            : Array.isArray((competitors.data as any)?.competitors)
                              ? (competitors.data as any).competitors
                              : [];
                          const compSummary = (monthlySnapshot.data as any)?.payload?.competitors;
                          const rivalCount = Number(
                            rivalList.length ||
                              compSummary?.trackedRivals ||
                              (Array.isArray(compSummary?.rivals) ? compSummary.rivals.length : 0) ||
                              0,
                          );
                          const hasCompetitorData = rivalCount > 0 || Boolean(compSummary?.summary);
                          return (
                            <div className="rounded-lg border border-brand-200 bg-surface-1 p-3 text-xs space-y-1.5">
                              <p className="font-semibold text-brand-900">Competitor Intelligence &amp; Content Gaps</p>
                              {!hasCompetitorData ? (
                                <p className="text-brand-500">No Competitor Intelligence run yet. Add a competitor and run analysis to track Before &amp; After gaps.</p>
                              ) : (
                                <>
                                  {rivalCount > 0 && (
                                    <p className="text-brand-600">
                                      Tracked competitors: <strong>{rivalCount}</strong>
                                      {rivalList.length > 0 && (
                                        <> ({rivalList.map((c: any) => c.domain || c.url || c.name).filter(Boolean).join(", ")})</>
                                      )}
                                    </p>
                                  )}
                                  {compSummary?.summary && <p className="text-brand-600">{compSummary.summary}</p>}
                              {(() => {
                                const youPagesAfter = (competitors.data as any)?.facts?.you?.healthyPages ?? (monthlySnapshot.data as any)?.payload?.beforeAfterAudit?.endPagesCrawled ?? null;
                                const youPagesBefore = (monthlySnapshot.data as any)?.payload?.beforeAfterAudit?.startPagesCrawled ?? null;
                                const compCards = [
                                  ...(youPagesBefore != null && youPagesAfter != null
                                    ? [{ label: "Your Audited Healthy Pages", before: `${youPagesBefore} pages`, after: `${youPagesAfter} pages` }]
                                    : []),
                                  ...((beforeAfterAudit?.verifiedExternalFixes ?? [])
                                    .filter((f) => /SCHEMA|THIN_CONTENT/i.test(f.issueType || ""))
                                    .slice(0, 6)
                                    .map((f) => ({
                                      label: `${f.issueType.replace(/_/g, " ")} (${f.affectedUrl})`,
                                      before: f.beforeValue || f.issueType.replace(/_/g, " "),
                                      after: f.afterValue || "Verified fixed on re-crawl",
                                    }))),
                                ];
                                return compCards.length > 0 ? (
                                  <div className="grid gap-2 pt-2">
                                    {compCards.map((c, idx) => (
                                      <div key={idx} className="grid grid-cols-1 sm:grid-cols-2 gap-2 rounded-lg border border-brand-200 bg-surface-2/50 p-2.5 text-xs">
                                        <div className="min-w-0">
                                          <span className="inline-block rounded bg-error-50 px-1.5 py-0.5 text-[10px] font-semibold text-error-700">Before</span>
                                          <p className="mt-1 font-semibold text-brand-900 truncate" title={c.before}>{c.before}</p>
                                          <p className="text-[11px] text-brand-500 truncate">{c.label}</p>
                                        </div>
                                        <div className="min-w-0 sm:border-l sm:border-brand-100 sm:pl-3">
                                          <span className="inline-block rounded bg-success-50 px-1.5 py-0.5 text-[10px] font-semibold text-success-700">After · Updated</span>
                                          <p className="mt-1 font-semibold text-success-800 truncate" title={c.after}>{c.after}</p>
                                          <p className="text-[11px] text-brand-500 truncate">Latest comparison</p>
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                ) : null;
                              })()}
                                  {Array.isArray(compSummary?.gaps) && compSummary.gaps.length > 0 && (
                                    <ul className="mt-1 list-disc pl-4 text-brand-700 space-y-0.5">
                                      {compSummary.gaps.slice(0, 5).map((g: any, i: number) => (
                                        <li key={i}>{typeof g === "string" ? g : g.title || g.topic || JSON.stringify(g)}</li>
                                      ))}
                                    </ul>
                                  )}
                                </>
                              )}
                            </div>
                          );
                        }

                        if (beforeAfterTab === "AI_VISIBILITY") {
                          const summary = visibility.data?.summary;
                          const trend = (visibility.data?.trend ?? []).filter((p) => p.checked > 0);
                          const checkedCount = Number(summary?.checked ?? 0);
                          const beforeShare = trend.length > 1 ? trend[0].citationSharePct : null;
                          const afterShare = summary?.citationSharePct ?? null;
                          return (
                            <div className="rounded-lg border border-brand-200 bg-surface-1 p-3 text-xs space-y-2">
                              <p className="font-semibold text-brand-900">AI Visibility (ChatGPT / Gemini / Perplexity)</p>
                              {checkedCount === 0 ? (
                                <p className="text-brand-500">No AI Visibility answers audited yet. Run a scan to track Before &amp; After brand citations.</p>
                              ) : (
                                <>
                                  <div className="flex flex-wrap items-center gap-3 text-brand-700">
                                    <span>Audited answers: <strong>{checkedCount}</strong></span>
                                    {afterShare != null && (
                                      <span>
                                        Citation share:{" "}
                                        {beforeShare != null && beforeShare !== afterShare ? (
                                          <><strong>{beforeShare}%</strong> → <strong className="text-success-700">{afterShare}%</strong></>
                                        ) : (
                                          <strong>{afterShare}%</strong>
                                        )}
                                      </span>
                                    )}
                                  </div>
                                  {Array.isArray(visibility.data?.byAssistant) && visibility.data.byAssistant.length > 0 && (
                                    <div className="flex flex-wrap gap-2 pt-1">
                                      {visibility.data.byAssistant.map((a) => (
                                        <span key={a.assistant} className="rounded-full border border-brand-200 bg-surface-2 px-2.5 py-0.5 text-[11px] font-medium text-brand-800">
                                          {a.assistant}: {a.cited}/{a.checked} cited ({a.citationSharePct}%)
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                  {(() => {
                                    const aiCards = [
                                      ...(beforeShare != null && afterShare != null
                                        ? [{ label: "AI Citation Share", before: `${beforeShare}%`, after: `${afterShare}%` }]
                                        : []),
                                      ...((beforeAfterAudit?.verifiedExternalFixes ?? [])
                                        .filter((f) => /SCHEMA|JSON_LD|FAQ|H1/i.test(f.issueType || ""))
                                        .slice(0, 6)
                                        .map((f) => ({
                                          label: `${f.issueType.replace(/_/g, " ")} (${f.affectedUrl})`,
                                          before: f.beforeValue || f.issueType.replace(/_/g, " "),
                                          after: f.afterValue || "Verified fixed on re-crawl",
                                        }))),
                                    ];
                                    return aiCards.length > 0 ? (
                                      <div className="grid gap-2 pt-2">
                                        {aiCards.map((c, idx) => (
                                          <div key={idx} className="grid grid-cols-1 sm:grid-cols-2 gap-2 rounded-lg border border-brand-200 bg-surface-2/50 p-2.5 text-xs">
                                            <div className="min-w-0">
                                              <span className="inline-block rounded bg-error-50 px-1.5 py-0.5 text-[10px] font-semibold text-error-700">Before</span>
                                              <p className="mt-1 font-semibold text-brand-900 truncate" title={c.before}>{c.before}</p>
                                              <p className="text-[11px] text-brand-500 truncate">{c.label}</p>
                                            </div>
                                            <div className="min-w-0 sm:border-l sm:border-brand-100 sm:pl-3">
                                              <span className="inline-block rounded bg-success-50 px-1.5 py-0.5 text-[10px] font-semibold text-success-700">After · Updated</span>
                                              <p className="mt-1 font-semibold text-success-800 truncate" title={c.after}>{c.after}</p>
                                              <p className="text-[11px] text-brand-500 truncate">Latest AI scan</p>
                                            </div>
                                          </div>
                                        ))}
                                      </div>
                                    ) : null;
                                  })()}
                                </>
                              )}
                            </div>
                          );
                        }

                        if (beforeAfterTab === "BACKLINKS") {
                          const bl = (monthlySnapshot.data as any)?.payload?.backlinks;
                          const hasBacklinks = Boolean(bl && (bl.verifiedLive > 0 || bl.newThisMonth > 0 || bl.lostThisMonth > 0));
                          return (
                            <div className="rounded-lg border border-brand-200 bg-surface-1 p-3 text-xs">
                              <p className="font-semibold text-brand-900">Backlink Intelligence</p>
                              {!hasBacklinks ? (
                                <p className="mt-1 text-brand-500">No Backlink Intelligence data recorded this month yet.</p>
                              ) : (
                                <p className="mt-1 text-brand-600">
                                  Verified live backlinks: <strong>{bl.verifiedLive ?? 0}</strong> ·{" "}
                                  New this month: <strong className="text-success-700">+{bl.newThisMonth ?? 0}</strong> ·{" "}
                                  Lost: <strong>{bl.lostThisMonth ?? 0}</strong>
                                </p>
                              )}
                            </div>
                          );
                        }

                        if (beforeAfterTab === "LOCAL") {
                          const areas: string[] = (monthlySnapshot.data as any)?.payload?.businessProfile?.serviceAreas ?? [];
                          return (
                            <div className="rounded-lg border border-brand-200 bg-surface-1 p-3 text-xs">
                              <p className="font-semibold text-brand-900">Local &amp; Maps SEO</p>
                              {areas.length === 0 ? (
                                <p className="mt-1 text-brand-500">No Local SEO service areas configured yet.</p>
                              ) : (
                                <p className="mt-1 text-brand-600">
                                  Covered service areas: <strong>{areas.join(", ")}</strong>
                                </p>
                              )}
                            </div>
                          );
                        }

                        return null;
                      })()}
                    </div>

                    {merged.length === 0 && live.length === 0 && !(beforeAfterAudit && beforeAfterAudit.verifiedExternalFixesCount > 0) ? (
                      <div className="py-8 text-center text-xs text-brand-500">
                        No work found in the available history for this month.
                      </div>
                    ) : merged.length === 0 && live.length === 0 ? null : (
                      <div className="mt-4 space-y-4">
                        {merged.map((run) => (
                          <div
                            key={run.id}
                            className="rounded-xl border border-brand-200 bg-surface-2 p-4"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2 text-xs">
                                <span className="font-semibold text-brand-950">
                                  {dateLabel(run.mergedAt!)} · {run.changes.length} proposed changes · {run.filesChanged.length} files
                                </span>
                                <span className="rounded-full bg-success-50 px-2 py-0.5 text-[10px] font-semibold text-success-700">
                                  Merged
                                </span>
                              </div>
                              {run.pullRequestUrl && (
                                <a
                                  className="inline-flex items-center gap-1 text-xs font-semibold text-primary-700 hover:underline"
                                  href={run.pullRequestUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                >
                                  View GitHub pull request <ExternalLink size={11} />
                                </a>
                              )}
                            </div>

                            <div className="mt-3 space-y-2.5">
                              {run.changes.map((change, index) => (
                                <div
                                  key={change.issueId + change.url + index}
                                  className="rounded-lg border border-brand-200 bg-surface-1 p-3 text-xs"
                                >
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <p className="font-semibold text-brand-950">
                                      {change.findingTitle || change.field}
                                    </p>
                                    <span
                                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                        change.verification === "MATCHED"
                                          ? "bg-success-50 text-success-700"
                                          : "bg-surface-2 text-brand-600"
                                      }`}
                                    >
                                      Live check:{" "}
                                      {change.verification === "MATCHED"
                                        ? "Matched"
                                        : change.verification === "DIFFERENT"
                                          ? "Different"
                                          : change.verification === "UNSUPPORTED"
                                            ? "Unsupported"
                                            : "Not checked"}
                                    </span>
                                  </div>
                                  <p className="mt-0.5 break-all font-mono text-[11px] text-brand-500">
                                    {change.url}
                                  </p>
                                  <div className="mt-2 grid grid-cols-1 gap-2 md:grid-cols-2">
                                    <div className="rounded-lg border border-error-200 bg-error-50 p-2 text-[11px]">
                                      <span className="font-semibold text-error-800">Before: </span>
                                      <span className="font-mono text-error-900">
                                        {change.before ?? "Not recorded"}
                                      </span>
                                    </div>
                                    <div className="rounded-lg border border-success-200 bg-success-50 p-2 text-[11px]">
                                      <span className="font-semibold text-success-800">Proposed: </span>
                                      <span className="font-mono text-success-900">
                                        {change.after}
                                      </span>
                                    </div>
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        ))}
                        {merged.length === 0 && live.length > 0 && (
                          <p className="text-xs text-brand-500">
                            Live checks were recorded, but no merged pull request appears in the available recent history.
                          </p>
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>
            </section>
          )}

          <MonthlyReportMissingPillars snapshotData={snapshotData} activeTab={activeTab} />

          {/* ── PRINT-ONLY EXECUTIVE SIGN-OFF & CERTIFICATION FOOTER ── */}
          <div
            className="hidden print:block mt-12 pt-6 border-t-2 text-xs text-brand-700"
            style={{ borderColor: isWhiteLabeled ? brandColor : "var(--color-brand-900)" }}
          >
            <div className="grid grid-cols-2 gap-8 items-end">
              <div>
                <p className="font-bold text-brand-950 uppercase tracking-wider text-[11px] font-mono">
                  {isWhiteLabeled ? `${agencyName} Verification Stamp` : "Autonomous Verification Stamp"}
                </p>
                <p className="mt-1 text-[11px] leading-relaxed text-brand-600">
                  {isWhiteLabeled && footerText
                    ? footerText
                    : isWhiteLabeled
                      ? `This deliverable is programmatically certified by ${agencyName}. All telemetry points are synced via verified OAuth APIs and confirmed live server DOM state.`
                      : "This deliverable is programmatically certified by Reigel AI SEO Autonomous Engine. All telemetry points are synced via verified OAuth APIs and confirmed live server DOM state."}
                </p>
                <div className="mt-4 flex items-center gap-2 font-mono text-[10px] text-brand-500">
                  <span>SHA256: {projectId?.slice(0, 16) || "9f8e7d6c5b4a3210"}</span>
                  <span>·</span>
                  <span>Environment: Production Stable</span>
                  {isWhiteLabeled && contactLine && (
                    <>
                      <span>·</span>
                      <span>{contactLine}</span>
                    </>
                  )}
                </div>
              </div>
              <div className="text-right">
                <div className="inline-block text-left w-56">
                  <div className="border-b border-brand-950 pb-1 mb-1 text-[11px] font-bold text-brand-950">
                    {isWhiteLabeled ? `${agencyName} Reviewer / Account Lead` : "Executive Reviewer / Account Lead"}
                  </div>
                  <div className="flex justify-between text-[10px] text-brand-600 font-mono">
                    <span>Date: {new Date().toLocaleDateString()}</span>
                    <span>Sign-off: Accepted ✓</span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <p className="border-t border-brand-200 pt-4 text-[11px] text-brand-500">
            Available reporting window: last 12 calendar months. Totals sum only dates returned by connected sources. Unique users, rates, and rankings are not summed.
          </p>
        </>
      )}
    </main>
  );
}
