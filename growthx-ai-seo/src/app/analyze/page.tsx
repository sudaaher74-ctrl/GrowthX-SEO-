"use client";

import { Suspense, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  FileText,
  Folder,
  Globe,
  Home,
  Layers,
  Loader2,
  Lock,
  Moon,
  Plus,
  Radar,
  Search,
  ShieldCheck,
  Sparkles,
  Sun,
  X,
  Zap,
} from "lucide-react";
import { api, auth, subscribeToAuthChange, type AutopilotRun } from "@/lib/api-client";
import type { CrawlPage, PreflightCrawlCount } from "@/lib/api-types";
import { setActiveProject, useWorkspace } from "@/hooks/use-growthx";
import { useTheme } from "@/hooks/use-theme";
import { cn } from "@/lib/utils";
import { cleanDomainInput } from "@/lib/domain-utils";

function getPathname(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    return parsed.pathname || "/";
  } catch {
    if (!rawUrl) return "/";
    return rawUrl.startsWith("/") ? rawUrl : `/${rawUrl}`;
  }
}

function formatShortChildLabel(path: string, parentSectionPath?: string): string {
  if (parentSectionPath && path.startsWith(`${parentSectionPath}/`)) {
    const sub = path.slice(parentSectionPath.length);
    return sub || path;
  }
  return path;
}

interface TreeNodeData {
  path: string;
  shortLabel: string;
  title?: string | null;
  metaDescription?: string | null;
  h1?: string[];
  wordCount?: number;
  statusCode?: number | null;
  indexability?: string | null;
  responseTimeMs?: number;
}

/**
 * Builds the tree strictly from real discovered pages (up to 4 top sections + up to 12 child pages in multi-row grid).
 */
function buildRealTree(pages: CrawlPage[]): {
  rootHome: TreeNodeData;
  sections: TreeNodeData[];
  children: TreeNodeData[];
} {
  const homePage = pages.find((p) => getPathname(p.url) === "/");
  const rootHome: TreeNodeData = {
    path: "/",
    shortLabel: "/ (Home)",
    title: homePage?.title ?? null,
    metaDescription: homePage?.metaDescription ?? null,
    h1: homePage?.h1,
    wordCount: homePage?.wordCount,
    statusCode: homePage?.statusCode,
    indexability: homePage?.indexability,
    responseTimeMs: homePage?.responseTimeMs,
  };

  const sectionMap = new Map<string, TreeNodeData>();
  const deepPages: TreeNodeData[] = [];

  for (const page of pages) {
    const pathname = getPathname(page.url).replace(/\/+$/, "") || "/";
    if (pathname === "/") continue;

    const segments = pathname.split("/").filter(Boolean);
    const topPath = `/${segments[0]}`;

    if (!sectionMap.has(topPath)) {
      sectionMap.set(topPath, {
        path: topPath,
        shortLabel: topPath,
        title: page.title,
        metaDescription: page.metaDescription,
        h1: page.h1,
        wordCount: page.wordCount,
        statusCode: page.statusCode,
        indexability: page.indexability,
        responseTimeMs: page.responseTimeMs,
      });
    }

    if (segments.length >= 2) {
      if (!deepPages.some((d) => d.path === pathname)) {
        deepPages.push({
          path: pathname,
          shortLabel: `/${segments.slice(1).join("/")}`,
          title: page.title,
          metaDescription: page.metaDescription,
          h1: page.h1,
          wordCount: page.wordCount,
          statusCode: page.statusCode,
          indexability: page.indexability,
          responseTimeMs: page.responseTimeMs,
        });
      }
    }
  }

  const sections = Array.from(sectionMap.values()).slice(0, 4);
  const primarySectionPath = sections[0]?.path;

  // Also include any additional top-level pages beyond the first 4 sections so all discovered pages appear
  for (const extra of pages) {
    if (deepPages.length >= 12) break;
    const pathname = getPathname(extra.url).replace(/\/+$/, "") || "/";
    if (
      pathname !== "/" &&
      !sections.some((s) => s.path === pathname) &&
      !deepPages.some((d) => d.path === pathname)
    ) {
      deepPages.push({
        path: pathname,
        shortLabel: formatShortChildLabel(pathname, primarySectionPath),
        title: extra.title,
        metaDescription: extra.metaDescription,
        h1: extra.h1,
        wordCount: extra.wordCount,
        statusCode: extra.statusCode,
        indexability: extra.indexability,
        responseTimeMs: extra.responseTimeMs,
      });
    }
  }

  return {
    rootHome,
    sections,
    children: deepPages.slice(0, 12),
  };
}

/**
 * Generates a smooth SVG rounded orthogonal elbow path from (x1, 0) to (x2, height).
 */
function buildElbowPath(x1: number, x2: number, height = 44): string {
  const dx = x2 - x1;
  if (Math.abs(dx) < 2) {
    return `M ${x1} 0 L ${x2} ${height}`;
  }
  const dir = dx > 0 ? 1 : -1;
  const r = Math.min(12, Math.abs(dx) / 2);
  const midY = Math.round(height * 0.48);
  return `M ${x1} 0 L ${x1} ${midY - r} Q ${x1} ${midY} ${x1 + dir * r} ${midY} L ${x2 - dir * r} ${midY} Q ${x2} ${midY} ${x2} ${midY + r} L ${x2} ${height}`;
}

function AnalyzeOnboardingInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const { orgId, setOrgId, projects } = useWorkspace();
  const { isDark, toggleTheme } = useTheme();

  const signedIn = useSyncExternalStore(
    subscribeToAuthChange,
    () => auth.isAuthenticated(),
    () => null,
  );

  const urlParam = (searchParams.get("url") || "").trim();
  const autoCountParam = searchParams.get("autoCount") === "1";

  const [domainInput, setDomainInput] = useState<string>(() => {
    if (urlParam) return cleanDomainInput(urlParam);
    if (typeof window !== "undefined") {
      try {
        const saved = localStorage.getItem("growthx_pending_domain");
        if (saved) return cleanDomainInput(saved);
      } catch { }
    }
    return "";
  });

  const [phase, setPhase] = useState<"input" | "crawling">("input");
  const [activeDomain, setActiveDomain] = useState<string>("");
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [initialRun, setInitialRun] = useState<AutopilotRun | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [countingPages, setCountingPages] = useState(false);
  const [autoCountTriggered, setAutoCountTriggered] = useState(false);
  const [preflight, setPreflight] = useState<PreflightCrawlCount | null>(null);
  const [error, setError] = useState<string | null>(null);

  /**
   * Step-by-step progressive reveal counter:
   * 0 = ONLY [ 🌐 domain.com ] is shown on screen
   * 1 = [ 🏠 / (Home) ] appears
   * 2..N = Every discovered section & child page appears one by one!
   */
  const [revealStep, setRevealStep] = useState<number>(0);
  const [elapsedSec, setElapsedSec] = useState<number>(0);
  const [profileWaitTimedOut, setProfileWaitTimedOut] = useState(false);
  const [editingBusiness, setEditingBusiness] = useState(false);
  const [editOfferings, setEditOfferings] = useState<string[]>([]);
  const [newOfferingInput, setNewOfferingInput] = useState("");
  const [editAreasText, setEditAreasText] = useState("");
  const [editSummaryText, setEditSummaryText] = useState("");

  useEffect(() => {
    if (urlParam) {
      setDomainInput(cleanDomainInput(urlParam));
    }
    // Clear the one-time pending domain handoff once /analyze has hydrated it,
    // so navigating to /dashboard never loops back here unexpectedly.
    try {
      localStorage.removeItem("growthx_pending_domain");
    } catch { }
  }, [urlParam]);

  useEffect(() => {
    if (signedIn === false) {
      const target = domainInput ? `/login?url=${encodeURIComponent(domainInput)}` : "/login";
      router.replace(target);
    }
  }, [signedIn, domainInput, router]);

  // Poll live crawl status once crawling starts
  const crawlQuery = useQuery({
    queryKey: ["onboarding-crawl", activeDomain],
    queryFn: () => api.getLatestCrawl(activeDomain),
    enabled: phase === "crawling" && Boolean(activeDomain),
    refetchInterval: (query) => {
      const status = query.state.data?.status;
      if (status === "COMPLETED" || status === "FAILED" || status === "CANCELLED") {
        return false;
      }
      return 1500;
    },
  });

  const crawlData = crawlQuery.data;
  const crawlId = crawlData?.id ?? null;
  const crawlStatus = crawlData?.status ?? "PENDING";
  const isCompleted = crawlStatus === "COMPLETED";
  const isFailed = crawlStatus === "FAILED" || crawlStatus === "CANCELLED";

  // Poll live discovered pages from the active crawl job
  const pagesQuery = useQuery({
    queryKey: ["onboarding-crawl-pages", crawlId],
    queryFn: () => api.getCrawlPages(crawlId!, { page: 1, limit: 40 }),
    enabled: phase === "crawling" && Boolean(crawlId),
    refetchInterval: isCompleted || isFailed ? false : 1500,
  });

  // Poll live detected issues count from the active crawl job
  const issuesQuery = useQuery({
    queryKey: ["onboarding-crawl-issues", crawlId],
    queryFn: () => api.getCrawlIssues(crawlId!, { page: 1, limit: 6 }),
    enabled: phase === "crawling" && Boolean(crawlId),
    refetchInterval: isCompleted || isFailed ? false : 2000,
  });

  const autopilotQuery = useQuery({
    queryKey: ["onboarding-autopilot", activeProjectId],
    queryFn: () => api.autopilot.latest(activeProjectId!),
    enabled: phase === "crawling" && Boolean(activeProjectId),
    initialData: initialRun,
    refetchInterval: isCompleted || isFailed ? false : 2500,
  });

  const autopilotData = autopilotQuery.data ?? initialRun;

  const crawledPages = pagesQuery.data?.data ?? [];
  const totalPagesRecorded = Math.max(
    crawlData?.pagesCrawled ?? 0,
    pagesQuery.data?.meta?.total ?? 0,
    crawledPages.length,
  );
  const crawledIssues = issuesQuery.data?.data ?? [];
  const totalIssuesRecorded = Math.max(
    crawlData?.issuesFound ?? 0,
    issuesQuery.data?.meta?.totalFindings ?? 0,
    issuesQuery.data?.meta?.total ?? 0,
    crawledIssues.length,
  );

  const { rootHome, sections, children } = useMemo(
    () => buildRealTree(crawledPages),
    [crawledPages],
  );

  // Total available nodes based on real data discovered so far:
  // Node 1 is / (Home), then each discovered section, then each discovered child page (up to 12)
  const maxAvailableStep = 1 + sections.length + children.length;

  // Step-by-step timer: starts at 0 (only domain pill), then reveals 1 node at a time
  useEffect(() => {
    if (phase !== "crawling" || isFailed) return;
    const timer = setInterval(() => {
      setElapsedSec((s) => s + 1);
      setRevealStep((prev) => {
        if (isCompleted && prev >= maxAvailableStep) return maxAvailableStep + 1;
        if (prev < 1) return 1;
        if (prev < maxAvailableStep) return prev + 1;
        return prev;
      });
    }, 850);
    return () => clearInterval(timer);
  }, [phase, isCompleted, isFailed, maxAvailableStep]);

  const finishAndOpen = (target: "/website" | "/dashboard") => {
    try {
      localStorage.removeItem("growthx_pending_domain");
    } catch { }
    queryClient.invalidateQueries({ queryKey: ["projects"] });
    queryClient.invalidateQueries({ queryKey: ["portfolio"] });
    queryClient.invalidateQueries({ queryKey: ["latest-crawl"] });
    queryClient.invalidateQueries({ queryKey: ["issue-counts"] });
    queryClient.invalidateQueries({ queryKey: ["issue-groups"] });
    if (activeProjectId) {
      queryClient.invalidateQueries({ queryKey: ["business-profile", activeProjectId] });
    }
    router.replace(target);
  };

  // Poll Business Brain extraction once crawl completes so founders can confirm
  // their products & service areas on Day 1 before diving into reports.
  const businessProfileQuery = useQuery({
    queryKey: ["business-profile", activeProjectId],
    queryFn: () => api.getBusinessProfile(activeProjectId!),
    enabled: phase === "crawling" && isCompleted && Boolean(activeProjectId),
    retry: false,
    refetchInterval: (query) => {
      if (profileWaitTimedOut) return false;
      const data = query.state.data;
      const hasContent = Boolean(
        data &&
        ((data.offerings?.length ?? 0) > 0 ||
          (data.serviceAreas?.length ?? 0) > 0 ||
          Boolean(data.city)),
      );
      if (hasContent || data?.confirmedByUser) return false;
      return 2000;
    },
  });

  useEffect(() => {
    if (phase !== "crawling" || !isCompleted || revealStep < maxAvailableStep) return;
    const timer = setTimeout(() => setProfileWaitTimedOut(true), 6000);
    return () => clearTimeout(timer);
  }, [phase, isCompleted, revealStep, maxAvailableStep]);

  const businessProfile = businessProfileQuery.data ?? null;

  const detectedOfferings = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of businessProfile?.offerings ?? []) {
      const clean = item?.trim();
      if (!clean) continue;
      const key = clean.toLowerCase();
      if (!map.has(key)) map.set(key, clean);
    }
    return [...map.values()].slice(0, 12);
  }, [businessProfile?.offerings]);

  const detectedAreas = useMemo(() => {
    const map = new Map<string, string>();
    const sources = [
      ...(businessProfile?.serviceAreas ?? []),
      ...(businessProfile?.city ? [businessProfile.city] : []),
    ];
    for (const item of sources) {
      const clean = item?.trim();
      if (!clean) continue;
      const key = clean.toLowerCase();
      if (!map.has(key)) map.set(key, clean);
    }
    return [...map.values()].slice(0, 12);
  }, [businessProfile]);

  const hasDetectedBusiness = detectedOfferings.length > 0 || detectedAreas.length > 0;
  const needsBusinessConfirm = Boolean(
    isCompleted &&
    revealStep >= maxAvailableStep &&
    activeProjectId &&
    businessProfile &&
    !businessProfile.confirmedByUser &&
    hasDetectedBusiness,
  );
  const waitingForBusinessProfile = Boolean(
    isCompleted &&
    revealStep >= maxAvailableStep &&
    activeProjectId &&
    !profileWaitTimedOut &&
    !businessProfile?.confirmedByUser &&
    !hasDetectedBusiness,
  );

  const confirmBusinessMutation = useMutation({
    mutationFn: (payload: {
      offerings: string[];
      serviceAreas: string[];
      city?: string;
      summary?: string;
    }) => api.updateBusinessProfile(activeProjectId!, payload),
    onSuccess: () => {
      finishAndOpen("/website");
    },
  });

  const openBusinessEditor = () => {
    setEditOfferings(detectedOfferings);
    setEditAreasText(detectedAreas.join(", "));
    setEditSummaryText(businessProfile?.summary ?? "");
    setNewOfferingInput("");
    setEditingBusiness(true);
  };

  const addEditOffering = () => {
    const clean = newOfferingInput.trim();
    if (!clean) return;
    if (!editOfferings.some((o) => o.toLowerCase() === clean.toLowerCase())) {
      setEditOfferings((prev) => [...prev, clean]);
    }
    setNewOfferingInput("");
  };

  const handleConfirmBusinessAsIs = () => {
    if (!activeProjectId) {
      finishAndOpen("/website");
      return;
    }
    confirmBusinessMutation.mutate({
      offerings: detectedOfferings,
      serviceAreas: detectedAreas,
      city: detectedAreas[0] || undefined,
      summary: businessProfile?.summary || undefined,
    });
  };

  const handleSaveBusinessEdits = () => {
    if (!activeProjectId) {
      finishAndOpen("/website");
      return;
    }
    const areas = Array.from(
      new Map(
        editAreasText
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
          .map((s) => [s.toLowerCase(), s]),
      ).values(),
    );
    confirmBusinessMutation.mutate({
      offerings: editOfferings,
      serviceAreas: areas,
      city: areas[0] || undefined,
      summary: editSummaryText.trim() || undefined,
    });
  };

  // Automatically redirect to Website Audit (/website) after crawl finishes AND all nodes have revealed,
  // pausing cleanly if we are confirming the founder's Day-1 products & service areas.
  useEffect(() => {
    if (phase !== "crawling" || !isCompleted) return;
    if (revealStep < maxAvailableStep) return;
    if (needsBusinessConfirm || waitingForBusinessProfile) return;
    const timer = setTimeout(() => {
      queryClient.invalidateQueries({ queryKey: ["projects"] });
      queryClient.invalidateQueries({ queryKey: ["portfolio"] });
      queryClient.invalidateQueries({ queryKey: ["latest-crawl"] });
      queryClient.invalidateQueries({ queryKey: ["issue-counts"] });
      queryClient.invalidateQueries({ queryKey: ["issue-groups"] });
      router.replace("/website");
    }, 1800);
    return () => clearTimeout(timer);
  }, [
    phase,
    isCompleted,
    revealStep,
    maxAvailableStep,
    needsBusinessConfirm,
    waitingForBusinessProfile,
    queryClient,
    router,
  ]);

  async function launchAudit(cleaned: string, pageLimit?: number) {
    setError(null);
    setSubmitting(true);

    try {
      let resolvedOrgId = orgId || auth.getOrgId();
      if (!resolvedOrgId) {
        const orgs = await api.listOrganizations();
        if (orgs?.[0]?.id) {
          resolvedOrgId = orgs[0].id;
          setOrgId(resolvedOrgId);
        }
      }

      const run = await api.autopilot.start(cleaned, null, pageLimit ? { pageLimit } : undefined);

      try {
        localStorage.removeItem("growthx_pending_domain");
      } catch { }

      if (resolvedOrgId) {
        queryClient.setQueryData<{ id: string; name: string }[]>(
          ["projects", resolvedOrgId],
          (current = []) =>
            current.some((project) => project.id === run.projectId)
              ? current
              : [...current, { id: run.projectId, name: run.domain }],
        );
      }

      setActiveProject(run.projectId);
      setActiveProjectId(run.projectId);
      setInitialRun(run);
      queryClient.setQueryData(["autopilot", run.projectId], run);
      queryClient.invalidateQueries({ queryKey: ["projects"] });
      queryClient.invalidateQueries({ queryKey: ["portfolio"] });

      setRevealStep(0);
      setElapsedSec(0);
      setProfileWaitTimedOut(false);
      setEditingBusiness(false);
      setPreflight(null);
      setActiveDomain(run.domain || cleaned);
      setPhase("crawling");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start the website audit. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  async function runPageCount(rawDomain: string) {
    const cleaned = cleanDomainInput(rawDomain);
    if (!cleaned || !cleaned.includes(".")) {
      setError("Please enter a valid website domain, e.g. yourwebsite.com");
      return;
    }

    setError(null);
    setPreflight(null);
    setCountingPages(true);

    try {
      const countRes = await api.preflightCrawlCount(cleaned);
      setCountingPages(false);
      setPreflight(countRes);
      return;
    } catch {
      setCountingPages(false);
      await launchAudit(cleaned, 500);
    }
  }

  useEffect(() => {
    if (
      signedIn === true &&
      autoCountParam &&
      !autoCountTriggered &&
      phase === "input" &&
      domainInput &&
      domainInput.includes(".")
    ) {
      setAutoCountTriggered(true);
      void runPageCount(domainInput);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signedIn, autoCountParam, autoCountTriggered, phase, domainInput]);

  async function handleStartAudit(e: React.FormEvent) {
    e.preventDefault();
    await runPageCount(domainInput);
  }

  if (signedIn !== true) return null;

  // ===========================================================================
  // SCREEN 1: ONBOARDING LAUNCH SCREEN — MATCHES REIGEL DASHBOARD & LANDING THEME
  // ===========================================================================
  if (phase === "input") {
    return (
      <div
        className={cn(
          "relative flex min-h-screen lg:h-screen w-full flex-col justify-between overflow-x-hidden lg:overflow-hidden select-none transition-colors duration-200",
          isDark ? "dash-dark dark" : "dash-light"
        )}
        style={{ background: "var(--color-canvas)" }}
      >
        {/* Subtle Ambient Glow matching Landing Hero & Dashboard */}
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          <div
            className="absolute left-1/2 top-1/3 h-[520px] w-[820px] -translate-x-1/2 -translate-y-1/2 rounded-full opacity-20 blur-3xl"
            style={{
              background:
                "radial-gradient(circle, rgba(212, 255, 0, 0.12) 0%, transparent 70%)",
            }}
          />
          <svg
            className="absolute inset-0 h-full w-full opacity-[0.05]"
            xmlns="http://www.w3.org/2000/svg"
          >
            <defs>
              <pattern
                id="onboard-subgrid"
                width="28"
                height="28"
                patternUnits="userSpaceOnUse"
              >
                <path
                  d="M 28 0 L 0 0 0 28"
                  fill="none"
                  stroke="var(--color-brand-300)"
                  strokeWidth="0.5"
                />
              </pattern>
              <pattern
                id="onboard-grid"
                width="140"
                height="140"
                patternUnits="userSpaceOnUse"
              >
                <rect width="140" height="140" fill="url(#onboard-subgrid)" />
                <path
                  d="M 140 0 L 0 0 0 140"
                  fill="none"
                  stroke="var(--color-brand-400)"
                  strokeWidth="1"
                />
              </pattern>
            </defs>
            <rect width="100%" height="100%" fill="url(#onboard-grid)" />
          </svg>
        </div>

        {/* Top Header */}
        <header
          className="relative z-20 flex h-16 shrink-0 items-center justify-between border-b bg-surface-1/90 px-6 backdrop-blur-md sm:px-10"
          style={{ borderColor: "var(--border-color)" }}
        >
          <div className="flex items-center gap-3">
            <Link href="/dashboard" className="flex items-center gap-2.5">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-signal-400 font-mono text-xs font-black text-signal-ink shadow-xs">
                R
              </span>
              <span className="text-lg font-extrabold tracking-tight text-brand-950">
                Reigel
              </span>
              <span className="hidden sm:inline rounded border border-brand-200 bg-surface-2 px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-wider text-brand-500">
                AI SEO
              </span>
            </Link>
            <span className="hidden sm:inline text-brand-300">/</span>
            <span className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-brand-200 bg-surface-2 px-3 py-1 text-xs font-semibold text-brand-700">
              <span className="h-2 w-2 rounded-full bg-signal-400" />
              Step 1 · Add Your Website
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            <span className="hidden md:inline-flex items-center gap-1.5 rounded-full border border-brand-200 bg-surface-2 px-3 py-1 font-mono text-[11px] font-semibold text-brand-500">
              <Lock size={11} className="text-brand-400" />
              Safe Read-Only Crawler
            </span>
            {projects.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => finishAndOpen("/dashboard")}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-brand-200 bg-surface-1 px-3.5 py-2 text-xs font-semibold text-brand-700 transition hover:border-brand-300 hover:text-brand-950 cursor-pointer"
                >
                  <span>Skip to Dashboard</span>
                </button>
                <button
                  type="button"
                  onClick={() => finishAndOpen("/website")}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-brand-200 bg-surface-2 px-3.5 py-2 text-xs font-bold text-brand-800 transition hover:border-brand-300 hover:text-brand-950 cursor-pointer"
                >
                  <span>Website Audit</span>
                  <ArrowRight size={13} />
                </button>
              </>
            )}
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={isDark ? "Switch to day mode" : "Switch to night mode"}
              title={isDark ? "Switch to day mode" : "Switch to night mode"}
              className="flex h-8 w-8 items-center justify-center rounded-xl border border-brand-200 bg-surface-2 text-brand-600 transition hover:bg-surface-3 hover:text-brand-950 cursor-pointer"
            >
              {isDark ? <Sun size={14} /> : <Moon size={14} />}
            </button>
          </div>
        </header>

        {/* Headline + 2-Column Gauge & Input Layout */}
        <main className="relative z-10 mx-auto flex w-full max-w-5xl flex-1 flex-col items-center justify-center px-4 py-8 sm:px-6">
          <div className="text-center max-w-2xl mb-8">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-brand-200 bg-surface-1 px-3 py-1 font-mono text-[11px] font-semibold uppercase tracking-wider text-primary-600">
              Website Audit &amp; Page Counter
            </span>
            <h1 className="mt-3 text-3xl font-extrabold tracking-[-0.03em] text-brand-950 sm:text-4xl sm:leading-[1.1]">
              Check your website size &amp;{" "}
              <span className="text-primary-600">start your free audit.</span>
            </h1>
            <p className="mt-2.5 text-sm leading-relaxed text-brand-500">
              We count your pages first without running a heavy crawl. Websites with up to{" "}
              <strong className="font-semibold text-brand-900">500 pages</strong> qualify for a{" "}
              <strong className="font-semibold text-brand-900">100% free full audit</strong>.
            </p>
          </div>

          <div className="grid w-full grid-cols-1 items-center gap-6 lg:grid-cols-12 lg:gap-8">
            {/* Left: Sleek Semi-Circular Gauge UI */}
            <div className="lg:col-span-5">
              <div className="rounded-3xl border border-brand-200/80 bg-surface-1 p-6 shadow-md flex flex-col items-center text-center">
                <div className="relative w-56 h-32 flex items-end justify-center overflow-hidden">
                  <svg viewBox="0 0 220 120" className="w-full h-full">
                    <defs>
                      <linearGradient id="analyzeGaugeGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                        <stop offset="0%" stopColor="var(--color-primary-600)" stopOpacity="0.25" />
                        <stop offset="70%" stopColor="var(--color-primary-600)" stopOpacity="0.95" />
                        <stop offset="100%" stopColor="var(--color-primary-600)" stopOpacity="0.15" />
                      </linearGradient>
                    </defs>
                    {/* Background arc */}
                    <path
                      d="M 20 110 A 90 90 0 0 1 200 110"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="18"
                      strokeLinecap="round"
                      className="text-brand-200/60"
                    />
                    {/* Active glowing arc */}
                    <path
                      d="M 20 110 A 90 90 0 0 1 168 42"
                      fill="none"
                      stroke="url(#analyzeGaugeGrad)"
                      strokeWidth="18"
                      strokeLinecap="round"
                      className={cn("transition-all duration-500", countingPages && "animate-pulse")}
                    />
                    {/* Outer-rim indicator tick (never crosses the 500 text) */}
                    <line
                      x1={countingPages ? "148" : "158"}
                      y1={countingPages ? "54" : "58"}
                      x2={countingPages ? "160" : "172"}
                      y2={countingPages ? "38" : "42"}
                      stroke="currentColor"
                      strokeWidth="3.5"
                      strokeLinecap="round"
                      className="text-brand-900 transition-all duration-500"
                    />
                  </svg>
                  <div className="absolute bottom-0 flex flex-col items-center">
                    <span className="font-mono text-3xl font-extrabold tracking-tight text-brand-950">
                      {countingPages ? "..." : "500"}
                    </span>
                  </div>
                </div>

                <p className="mt-3 text-sm font-bold text-brand-950">
                  {countingPages ? "Counting website pages..." : "Free Audit Allowance"}
                </p>
                <p className="mt-1 text-xs text-brand-500">
                  {countingPages
                    ? `Scanning ${domainInput.trim() || "your site"}`
                    : "Sites up to 500 pages audit 100% free"}
                </p>
              </div>
            </div>

            {/* Right: Clean Website Input & Count Pages Button */}
            <div className="lg:col-span-7">
              <div className="w-full rounded-2xl border border-brand-200 bg-surface-1 p-5 shadow-md sm:p-6">
                <h2 className="text-lg font-extrabold tracking-tight text-brand-950 sm:text-xl">
                  Enter your website
                </h2>
                <p className="mt-1 mb-4 text-xs text-brand-500">
                  Instant sitemap &amp; page count — no full crawl until you confirm.
                </p>
                <form onSubmit={handleStartAudit} noValidate>
                  {error && (
                    <div
                      id="onboarding-domain-error"
                      role="alert"
                      className="mb-3.5 flex items-center gap-2 rounded-xl border border-error-500/40 bg-error-50 px-4 py-2.5 text-xs font-semibold text-error-700"
                    >
                      <AlertTriangle size={14} className="shrink-0" />
                      <span>{error}</span>
                    </div>
                  )}

                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                    <div
                      className={cn(
                        "flex flex-1 items-center gap-3 rounded-2xl border bg-surface-2 px-4 py-3.5 transition-all focus-within:ring-2 focus-within:ring-signal-400/60",
                        error ? "border-error-500" : "border-brand-300 focus-within:border-brand-400",
                      )}
                    >
                      <label htmlFor="onboarding-domain" className="sr-only">
                        Website domain
                      </label>
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-surface-1 text-signal-400">
                        <Globe size={17} />
                      </span>
                      <span className="select-none font-mono text-sm font-bold text-brand-400">
                        https://
                      </span>
                      <input
                        id="onboarding-domain"
                        name="domain"
                        type="text"
                        inputMode="url"
                        autoCapitalize="none"
                        autoCorrect="off"
                        spellCheck={false}
                        enterKeyHint="go"
                        required
                        autoFocus
                        aria-invalid={error ? "true" : "false"}
                        aria-describedby={error ? "onboarding-domain-error" : undefined}
                        value={domainInput}
                        onChange={(e) => {
                          setDomainInput(e.target.value);
                          if (error) setError(null);
                        }}
                        placeholder="yourwebsite.com"
                        className="w-full min-w-0 border-0 bg-transparent font-mono text-base font-bold text-brand-950 placeholder:text-brand-400 outline-none focus:outline-none focus:ring-0"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={submitting || countingPages}
                      className="inline-flex min-h-[52px] shrink-0 items-center justify-center gap-2 rounded-xl bg-signal-400 hover:bg-signal-500 active:scale-[0.98] px-6 py-3.5 text-sm font-extrabold text-signal-ink shadow-xs transition-all disabled:opacity-60 cursor-pointer"
                    >
                      {countingPages ? (
                        <>
                          <Loader2 size={16} className="animate-spin text-signal-ink" />
                          <span>Counting Pages…</span>
                        </>
                      ) : submitting ? (
                        <>
                          <Loader2 size={16} className="animate-spin text-signal-ink" />
                          <span>Starting Audit…</span>
                        </>
                      ) : (
                        <>
                          <span>Count pages</span>
                          <ArrowRight size={16} />
                        </>
                      )}
                    </button>
                  </div>

                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-brand-200/80 pt-3.5 text-xs text-brand-500">
                    <span className="inline-flex items-center gap-1.5">
                      <CheckCircle2 size={13} className="text-success-500" />
                      500 pages free on 1st audit
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <Zap size={13} className="text-primary-600" />
                      Counts your sitemap &amp; pages first
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <ShieldCheck size={13} className="text-success-500" />
                      Read-only &amp; safe for your site
                    </span>
                  </div>
                </form>
              </div>
            </div>
          </div>
        </main>

        {/* Page Count Result Modal Popup */}
        {preflight && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="preflight-modal-title"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in duration-200"
          >
            <div className="w-full max-w-lg rounded-2xl border border-brand-200 bg-surface-1 p-6 shadow-xl space-y-5 animate-in fade-in zoom-in-95 duration-200">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <span
                    className={cn(
                      "mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl shadow-2xs",
                      preflight.exceedsFreeLimit
                        ? "bg-warning-50 text-warning-700 border border-warning-200"
                        : "bg-success-50 text-success-700 border border-success-200",
                    )}
                  >
                    {preflight.exceedsFreeLimit ? <AlertTriangle size={20} /> : <CheckCircle2 size={20} />}
                  </span>
                  <div>
                    <p
                      className={cn(
                        "text-[11px] font-bold uppercase tracking-wider",
                        preflight.exceedsFreeLimit ? "text-warning-700" : "text-success-700",
                      )}
                    >
                      {preflight.exceedsFreeLimit ? "Upgrade Required" : "Eligible for Free Audit"} · {preflight.domain}
                    </p>
                    <h2 id="preflight-modal-title" className="mt-1 text-lg font-extrabold text-brand-950">
                      {preflight.exceedsFreeLimit
                        ? `Your website has ${preflight.estimatedPages.toLocaleString()} pages`
                        : `Good news! ${preflight.estimatedPages.toLocaleString()} pages found`}
                    </h2>
                    <p className="mt-1 text-xs leading-relaxed text-brand-600">
                      {preflight.exceedsFreeLimit
                        ? `Free audits cover up to ${preflight.freePageLimit.toLocaleString()} pages. Upgrade your plan to audit all ${preflight.estimatedPages.toLocaleString()} pages.`
                        : `Your site is within our ${preflight.freePageLimit.toLocaleString()}-page free limit. Start your full website audit now!`}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setPreflight(null)}
                  aria-label="Close"
                  className="rounded-lg p-1.5 text-brand-400 hover:bg-surface-2 hover:text-brand-800 cursor-pointer"
                >
                  ✕
                </button>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div className="rounded-xl border border-brand-200/80 bg-surface-2 p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-brand-500">Pages Found</p>
                  <p className="mt-0.5 font-mono text-lg font-extrabold text-brand-950">
                    {preflight.estimatedPages.toLocaleString()}
                  </p>
                </div>
                <div className="rounded-xl border border-brand-200/80 bg-surface-2 p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-brand-500">Free Limit</p>
                  <p className="mt-0.5 font-mono text-lg font-extrabold text-success-700">
                    {preflight.freePageLimit.toLocaleString()}
                  </p>
                </div>
                <div className="rounded-xl border border-brand-200/80 bg-surface-2 p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-brand-500">Sitemap</p>
                  <p className="mt-0.5 font-mono text-lg font-extrabold text-brand-950">
                    {preflight.sitemapCount.toLocaleString()}
                  </p>
                </div>
              </div>

              <div className="flex flex-col gap-2.5 pt-1 sm:flex-row sm:items-center sm:justify-between">
                {preflight.exceedsFreeLimit ? (
                  <Link
                    href="/pricing"
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-signal-400 hover:bg-signal-500 px-5 py-2.5 text-sm font-extrabold text-signal-ink shadow-xs transition"
                  >
                    <span>Upgrade Plan to Audit All {preflight.estimatedPages.toLocaleString()} Pages</span>
                    <ArrowRight size={15} />
                  </Link>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      const d = preflight.domain;
                      const limit = preflight.freePageLimit;
                      setPreflight(null);
                      void launchAudit(d, limit);
                    }}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-signal-400 hover:bg-signal-500 px-5 py-2.5 text-sm font-extrabold text-signal-ink shadow-xs transition cursor-pointer"
                  >
                    <span>Start Free Website Audit</span>
                    <ArrowRight size={15} />
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setPreflight(null)}
                  className="text-xs font-semibold text-brand-500 hover:text-brand-900 cursor-pointer"
                >
                  Check another website
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Page Count Result Modal Popup */}
        {preflight && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="preflight-modal-title"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in duration-200"
          >
            <div className="w-full max-w-lg rounded-2xl border border-brand-200 bg-surface-1 p-6 shadow-xl space-y-5 animate-in fade-in zoom-in-95 duration-200">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <span
                    className={cn(
                      "mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl shadow-2xs",
                      preflight.exceedsFreeLimit
                        ? "bg-warning-50 text-warning-700 border border-warning-200"
                        : "bg-success-50 text-success-700 border border-success-200",
                    )}
                  >
                    {preflight.exceedsFreeLimit ? <AlertTriangle size={20} /> : <CheckCircle2 size={20} />}
                  </span>
                  <div>
                    <p
                      className={cn(
                        "text-[11px] font-bold uppercase tracking-wider",
                        preflight.exceedsFreeLimit ? "text-warning-700" : "text-success-700",
                      )}
                    >
                      {preflight.exceedsFreeLimit ? "Upgrade Required" : "Eligible for Free Audit"} · {preflight.domain}
                    </p>
                    <h2 id="preflight-modal-title" className="mt-1 text-lg font-extrabold text-brand-950">
                      {preflight.exceedsFreeLimit
                        ? `Your website has ${preflight.estimatedPages.toLocaleString()} pages`
                        : `Good news! ${preflight.estimatedPages.toLocaleString()} pages found`}
                    </h2>
                    <p className="mt-1 text-xs leading-relaxed text-brand-600">
                      {preflight.exceedsFreeLimit
                        ? `Free audits cover up to ${preflight.freePageLimit.toLocaleString()} pages. Upgrade your plan to audit all ${preflight.estimatedPages.toLocaleString()} pages.`
                        : `Your site is within our ${preflight.freePageLimit.toLocaleString()}-page free limit. Start your full website audit now!`}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setPreflight(null)}
                  aria-label="Close"
                  className="rounded-lg p-1.5 text-brand-400 hover:bg-surface-2 hover:text-brand-800 cursor-pointer"
                >
                  ✕
                </button>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div className="rounded-xl border border-brand-200/80 bg-surface-2 p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-brand-500">Pages Found</p>
                  <p className="mt-0.5 font-mono text-lg font-extrabold text-brand-950">
                    {preflight.estimatedPages.toLocaleString()}
                  </p>
                </div>
                <div className="rounded-xl border border-brand-200/80 bg-surface-2 p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-brand-500">Free Limit</p>
                  <p className="mt-0.5 font-mono text-lg font-extrabold text-success-700">
                    {preflight.freePageLimit.toLocaleString()}
                  </p>
                </div>
                <div className="rounded-xl border border-brand-200/80 bg-surface-2 p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-brand-500">Sitemap</p>
                  <p className="mt-0.5 font-mono text-lg font-extrabold text-brand-950">
                    {preflight.sitemapCount.toLocaleString()}
                  </p>
                </div>
              </div>

              <div className="flex flex-col gap-2.5 pt-1 sm:flex-row sm:items-center sm:justify-between">
                {preflight.exceedsFreeLimit ? (
                  <Link
                    href="/pricing"
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-signal-400 hover:bg-signal-500 px-5 py-2.5 text-sm font-extrabold text-signal-ink shadow-xs transition"
                  >
                    <span>Upgrade Plan to Audit All {preflight.estimatedPages.toLocaleString()} Pages</span>
                    <ArrowRight size={15} />
                  </Link>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      const d = preflight.domain;
                      const limit = preflight.freePageLimit;
                      setPreflight(null);
                      void launchAudit(d, limit);
                    }}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-signal-400 hover:bg-signal-500 px-5 py-2.5 text-sm font-extrabold text-signal-ink shadow-xs transition cursor-pointer"
                  >
                    <span>Start Free Website Audit</span>
                    <ArrowRight size={15} />
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setPreflight(null)}
                  className="text-xs font-semibold text-brand-500 hover:text-brand-900 cursor-pointer"
                >
                  Check another website
                </button>
              </div>
            </div>
          </div>
        )}

            <footer className="relative z-10 pb-4 text-center font-mono text-[11px] text-brand-400">
              Reigel Autonomous SEO &amp; AI Search Engine
            </footer>
          </div>
        );
  }

        // ===========================================================================
        // SCREEN 2: CRAWLING PHASE — PURE BLACK THEME, MULTI-ROW STEP-BY-STEP TREE
        // ===========================================================================
        const displayDomain = activeDomain || cleanDomainInput(domainInput);

  // Step 0: Only [ 🌐 domain ] is visible
  // Step 1: [ 🏠 / (Home) ] appears
  // Step 2..(1 + sections.length): sections appear one by one
  // Step (2 + sections.length)..(1 + sections.length + children.length): ALL child pages appear one by one!
  const showHome = revealStep >= 1;
  const homeDone = revealStep > 1 || isCompleted;

        const visibleSectionsCount = Math.max(
        0,
        Math.min(sections.length, revealStep - 1),
        );
        const visibleSections = sections.slice(0, visibleSectionsCount);

        const childStartStep = 1 + sections.length + 1;
        const visibleChildrenCount = Math.max(
        0,
        Math.min(children.length, revealStep - (1 + sections.length)),
        );
        const visibleChildren = children.slice(0, visibleChildrenCount);

        // Chunk visibleChildren into rows of 3 so we can display up to 12 sub-pages cleanly!
        const childRows: TreeNodeData[][] = [];
        for (let i = 0; i < visibleChildren.length; i += 3) {
          childRows.push(visibleChildren.slice(i, i + 3));
  }

        // List of all revealed nodes in order for the Active Scanner & Finished Files list
        const revealedNodes: {node: TreeNodeData; done: boolean }[] = [];
        if (showHome) {
          revealedNodes.push({ node: rootHome, done: homeDone });
  }
  visibleSections.forEach((sec, idx) => {
    const stepForThisSection = 2 + idx;
    const isDone = revealStep > stepForThisSection || isCompleted;
        revealedNodes.push({node: sec, done: isDone });
  });
  visibleChildren.forEach((child, idx) => {
    const stepForThisChild = childStartStep + idx;
    const isDone = revealStep > stepForThisChild || isCompleted;
        revealedNodes.push({node: child, done: isDone });
  });

        const currentScanningNode =
    revealedNodes.find((item) => !item.done)?.node ||
        revealedNodes[revealedNodes.length - 1]?.node ||
        rootHome;

        const finishedNodesList = revealedNodes
    .filter((item) => item.done)
    .map((item) => item.node);

        // Average response speed from real crawled pages
        const avgSpeedMs =
    crawledPages.length > 0
        ? Math.round(
          crawledPages.reduce((acc, p) => acc + (p.responseTimeMs || 0), 0) /
        crawledPages.length,
        )
        : null;

        const filesFinishedCount = Math.max(
        finishedNodesList.length,
        isCompleted ? totalPagesRecorded : 0,
        );

        const progressPct = isCompleted
        ? 100
        : Math.min(
        95,
        Math.max(
        6,
        Math.round(
        (revealStep / Math.max(4, maxAvailableStep + 1)) * 90,
        ),
        ),
        );

        // Runtime tasks that activate step by step
        const runtimeEngines = [
        {
          name: "Root DNS, SSL & Home (/) Handshake",
        detail: homeDone
        ? "Home (/) verified"
        : showHome
        ? "Scanning / (Home)…"
        : `Connecting to ${displayDomain}…`,
        status: homeDone ? "done" : "scanning",
    },
        ...(showHome
        ? [
        {
          name: "Sitemap & Internal Folder Spider",
        detail:
              visibleSections.length > 0
        ? `${Math.max(revealedNodes.length, totalPagesRecorded)} routes discovered`
        : "Discovering top-level links from /…",
        status:
              visibleChildren.length > 0 || isCompleted ? "done" : "scanning",
          },
        ]
        : []),
    ...(visibleSections.length > 0
        ? [
        {
          name: "Deep File DOM & Metadata Parser",
        detail: `Inspecting ${currentScanningNode.path}`,
        status: isCompleted ? "done" : "scanning",
          },
        ]
        : []),
    ...(visibleSections.length > 1 || totalIssuesRecorded > 0
        ? [
        {
          name: "SEO & Page Speed Rule Engine",
        detail:
              totalIssuesRecorded > 0
        ? `${totalIssuesRecorded} checks flagged`
        : "Checking titles, headings & speed…",
        status: isCompleted ? "done" : "scanning",
          },
        ]
        : []),
        ];

  const formatElapsed = (sec: number) => {
    const mins = Math.floor(sec / 60);
        const rem = sec % 60;
        return `${String(mins).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
  };

        const secTotalCols = Math.max(1, visibleSections.length);
        const firstSectionX = ((0 + 0.5) / secTotalCols) * 800;

        return (
        <div
          className={cn(
            "relative min-h-screen lg:h-screen w-full overflow-x-hidden lg:overflow-hidden flex flex-col justify-between select-none transition-colors duration-200",
            isDark ? "dash-dark dark" : "dash-light"
          )}
          style={{ background: "var(--color-canvas)" }}
        >
          {/* ── AMBIENT GLOW & TECHNICAL GRID (MATCHES DASHBOARD THEME) ── */}
          <div className="pointer-events-none absolute inset-0 overflow-hidden">
            <div
              className="absolute left-1/2 top-1/2 h-[500px] w-[740px] -translate-x-1/2 -translate-y-1/2 rounded-full opacity-15 blur-3xl"
              style={{
                background:
                  "radial-gradient(circle, rgba(212, 255, 0, 0.10) 0%, transparent 70%)",
              }}
            />
            <svg
              className="absolute inset-0 h-full w-full opacity-[0.08]"
              xmlns="http://www.w3.org/2000/svg"
            >
              <defs>
                <pattern
                  id="tree-subgrid"
                  width="28"
                  height="28"
                  patternUnits="userSpaceOnUse"
                >
                  <path
                    d="M 28 0 L 0 0 0 28"
                    fill="none"
                    stroke="var(--color-brand-300)"
                    strokeWidth="0.5"
                  />
                </pattern>
                <pattern
                  id="tree-grid"
                  width="140"
                  height="140"
                  patternUnits="userSpaceOnUse"
                >
                  <rect width="140" height="140" fill="url(#tree-subgrid)" />
                  <path
                    d="M 140 0 L 0 0 0 140"
                    fill="none"
                    stroke="var(--color-brand-400)"
                    strokeWidth="1"
                  />
                </pattern>
              </defs>
              <rect width="100%" height="100%" fill="url(#tree-grid)" />
            </svg>
          </div>

          {/* ── TOP RUNTIME TELEMETRY HEADER ── */}
          <header
            className="relative z-20 flex h-14 shrink-0 items-center justify-between border-b bg-surface-1/90 px-4 sm:px-6 backdrop-blur-md"
            style={{ borderColor: "var(--border-color)" }}
          >
            <div className="flex items-center gap-3">
              <Link href="/dashboard" className="flex items-center gap-2.5">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-signal-400 font-mono text-xs font-black text-signal-ink">
                  R
                </span>
                <span className="text-sm font-extrabold tracking-tight text-brand-950">
                  Reigel
                </span>
              </Link>
              <span className="text-brand-300">/</span>
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold",
                  isFailed
                    ? "border-error-500/40 bg-error-50 text-error-700"
                    : "border-brand-200 bg-surface-2 text-brand-700",
                )}
              >
                {isFailed ? (
                  <AlertTriangle size={12} className="text-error-500" />
                ) : (
                  <Radar
                    size={12}
                    className={cn(
                      "text-signal-400",
                      !isCompleted && "animate-spin",
                    )}
                  />
                )}
                {isFailed
                  ? "Crawl Stopped"
                  : isCompleted
                    ? "Crawl Complete"
                    : showHome
                      ? `Scanning: ${currentScanningNode.path}`
                      : `Connecting: ${displayDomain}`}
              </span>
            </div>

            {/* Center Live Runtime Counters */}
            <div className="hidden xl:flex items-center gap-3 text-xs">
              <div className="flex items-center gap-1.5 rounded-lg border border-brand-200 bg-surface-2 px-3 py-1">
                <CheckCircle2 size={12} className="text-success-500" />
                <span className="text-brand-500">Pages Mapped:</span>
                <strong className="font-mono text-brand-950">
                  {filesFinishedCount}
                </strong>
              </div>
              <div className="flex items-center gap-1.5 rounded-lg border border-brand-200 bg-surface-2 px-3 py-1">
                <Zap size={12} className="text-signal-400" />
                <span className="text-brand-500">Avg Speed:</span>
                <strong className="font-mono text-brand-950">
                  {avgSpeedMs ? `${avgSpeedMs}ms` : "—"}
                </strong>
              </div>
              <div className="flex items-center gap-1.5 rounded-lg border border-brand-200 bg-surface-2 px-3 py-1">
                <Clock size={12} className="text-brand-400" />
                <span className="font-mono text-brand-950">
                  {formatElapsed(elapsedSec)}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                disabled={!isCompleted}
                onClick={() => isCompleted && router.push("/website")}
                title={isCompleted ? "Open Website Audit" : "Please wait until the audit finishes"}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-1.5 text-xs font-bold transition",
                  isCompleted
                    ? "border-brand-200 bg-surface-2 text-brand-800 hover:border-brand-300 hover:text-brand-950 cursor-pointer"
                    : "border-brand-200/60 bg-surface-2/50 text-brand-400 cursor-not-allowed",
                )}
              >
                <span>{isCompleted ? "Website Audit" : "Audit in progress…"}</span>
                {isCompleted && <ArrowRight size={13} />}
              </button>
              <button
                type="button"
                onClick={toggleTheme}
                aria-label={isDark ? "Switch to day mode" : "Switch to night mode"}
                title={isDark ? "Switch to day mode" : "Switch to night mode"}
                className="flex h-8 w-8 items-center justify-center rounded-xl border border-brand-200 bg-surface-2 text-brand-600 transition hover:bg-surface-3 hover:text-brand-950 cursor-pointer"
              >
                {isDark ? <Sun size={14} /> : <Moon size={14} />}
              </button>
            </div>
          </header>

          {/* ── MAIN WORKSPACE: LEFT INSPECTOR + CENTER MULTI-ROW TREE + RIGHT PAGES LOG ── */}
          <main className="relative z-10 mx-auto flex w-full max-w-[1440px] flex-1 flex-col justify-center px-4 pt-3 pb-24 sm:px-6">
            {isFailed && (
              <div
                role="alert"
                className="mb-4 flex flex-col gap-3 rounded-2xl border border-error-500/40 bg-error-50 px-5 py-4 text-error-700 shadow-card sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex items-start gap-3">
                  <AlertTriangle size={18} className="mt-0.5 shrink-0 text-error-600" />
                  <div>
                    <p className="text-sm font-extrabold text-error-700">
                      The live crawl for {displayDomain} could not finish.
                    </p>
                    <p className="mt-0.5 text-xs text-error-600">
                      {crawlData?.latestAttempt?.errorMessage ||
                        "Check that the domain is publicly reachable over HTTPS and does not block automated crawlers, then try again."}
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setPhase("input");
                      setActiveDomain("");
                      setRevealStep(0);
                      setElapsedSec(0);
                      setError(null);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-full bg-signal-400 px-4 py-2 text-xs font-extrabold text-signal-ink hover:bg-signal-500 transition-colors cursor-pointer"
                  >
                    <span>Edit URL &amp; Retry</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => finishAndOpen("/dashboard")}
                    className="inline-flex items-center gap-1.5 rounded-full border border-brand-300 bg-surface-1 px-4 py-2 text-xs font-bold text-brand-900 hover:bg-surface-2 transition-colors cursor-pointer"
                  >
                    <span>Continue to Dashboard</span>
                    <ArrowRight size={13} />
                  </button>
                </div>
              </div>
            )}

            {needsBusinessConfirm && (
              <div className="mb-5 rounded-2xl border border-signal-400/50 bg-surface-1/95 p-5 shadow-card backdrop-blur-md">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-brand-200 bg-surface-2 px-2.5 py-0.5 text-[10.5px] font-bold uppercase tracking-wider text-brand-700">
                      <Sparkles size={11} className="text-signal-400" />
                      Quick Check · Confirm Your Business
                    </span>
                    <h2 className="text-base font-extrabold tracking-tight text-brand-950">
                      Make sure every report matches what you actually sell
                    </h2>
                    <p className="text-xs leading-relaxed text-brand-600">
                      <span>From </span>
                      <strong className="font-semibold text-brand-950">{displayDomain}</strong>
                      <span>, we see you </span>
                      {detectedOfferings.length > 0 ? (
                        <>
                          <span>sell </span>
                          <strong className="font-semibold text-brand-950">
                            {detectedOfferings.slice(0, 4).join(", ")}
                            {detectedOfferings.length > 4 ? ` +${detectedOfferings.length - 4} more` : ""}
                          </strong>
                        </>
                      ) : (
                        <span>serve customers</span>
                      )}
                      {detectedAreas.length > 0 ? (
                        <>
                          <span> in </span>
                          <strong className="font-semibold text-brand-950">
                            {detectedAreas.slice(0, 4).join(", ")}
                            {detectedAreas.length > 4 ? ` +${detectedAreas.length - 4} more` : ""}
                          </strong>
                        </>
                      ) : null}
                      <span>
                        . Confirm this once so your audit, keyword gaps, Google Maps scans, and AI visibility stay focused on your real business.
                      </span>
                    </p>
                  </div>

                  {!editingBusiness && (
                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={handleConfirmBusinessAsIs}
                        disabled={confirmBusinessMutation.isPending}
                        className="inline-flex items-center gap-1.5 rounded-full bg-signal-400 px-4 py-2 text-xs font-extrabold text-signal-ink transition hover:bg-signal-500 disabled:opacity-50 cursor-pointer"
                      >
                        {confirmBusinessMutation.isPending ? (
                          <Loader2 size={13} className="animate-spin" />
                        ) : (
                          <Check size={13} strokeWidth={3} />
                        )}
                        <span>Looks right — Open Audit</span>
                        <ArrowRight size={13} />
                      </button>
                      <button
                        type="button"
                        onClick={openBusinessEditor}
                        disabled={confirmBusinessMutation.isPending}
                        className="rounded-full border border-brand-200 bg-surface-2 px-3.5 py-2 text-xs font-bold text-brand-800 transition hover:bg-brand-100 hover:text-brand-950 cursor-pointer"
                      >
                        Edit products &amp; areas
                      </button>
                      <button
                        type="button"
                        onClick={() => finishAndOpen("/website")}
                        disabled={confirmBusinessMutation.isPending}
                        className="px-2 py-2 text-xs font-semibold text-brand-500 transition hover:text-brand-900 cursor-pointer"
                      >
                        Skip for now →
                      </button>
                    </div>
                  )}
                </div>

                {!editingBusiness ? (
                  <div className="mt-3.5 flex flex-wrap items-center gap-1.5 border-t border-brand-200/70 pt-3">
                    {detectedOfferings.slice(0, 8).map((item) => (
                      <span
                        key={item}
                        className="rounded-full border border-brand-200 bg-surface-2 px-2.5 py-0.5 text-[11px] font-semibold text-brand-800"
                      >
                        {item}
                      </span>
                    ))}
                    {detectedAreas.slice(0, 6).map((area) => (
                      <span
                        key={area}
                        className="rounded-full border border-brand-200/80 bg-surface-1 px-2.5 py-0.5 text-[11px] font-medium text-brand-600"
                      >
                        {area}
                      </span>
                    ))}
                  </div>
                ) : (
                  <div className="mt-4 space-y-3 border-t border-brand-200/70 pt-4">
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                      <div>
                        <label className="block text-[11px] font-bold uppercase tracking-wider text-brand-500">
                          Products &amp; services you sell
                        </label>
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {editOfferings.map((item) => (
                            <span
                              key={item}
                              className="inline-flex items-center gap-1 rounded-full border border-brand-200 bg-surface-2 px-2.5 py-0.5 text-[11.5px] font-semibold text-brand-900"
                            >
                              {item}
                              <button
                                type="button"
                                onClick={() => setEditOfferings((prev) => prev.filter((x) => x !== item))}
                                aria-label={`Remove ${item}`}
                                className="text-brand-400 hover:text-brand-900 cursor-pointer"
                              >
                                <X size={11} />
                              </button>
                            </span>
                          ))}
                        </div>
                        <div className="mt-2 flex items-center gap-1.5">
                          <input
                            type="text"
                            value={newOfferingInput}
                            onChange={(e) => setNewOfferingInput(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                addEditOffering();
                              }
                            }}
                            placeholder="Add a product or service (e.g. Organic Coffee Beans)"
                            className="flex-1 rounded-xl border border-brand-200 bg-surface-2 px-3 py-1.5 text-xs text-brand-950 placeholder:text-brand-400 focus:border-signal-400 focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={addEditOffering}
                            className="inline-flex items-center gap-1 rounded-xl border border-brand-200 bg-surface-2 px-3 py-1.5 text-xs font-bold text-brand-800 hover:bg-brand-100 cursor-pointer"
                          >
                            <Plus size={12} />
                            Add
                          </button>
                        </div>
                      </div>

                      <div className="space-y-2.5">
                        <div>
                          <label className="block text-[11px] font-bold uppercase tracking-wider text-brand-500">
                            Cities or areas you serve (comma-separated)
                          </label>
                          <input
                            type="text"
                            value={editAreasText}
                            onChange={(e) => setEditAreasText(e.target.value)}
                            placeholder="e.g. Austin, Round Rock, Cedar Park"
                            className="mt-1.5 w-full rounded-xl border border-brand-200 bg-surface-2 px-3 py-1.5 text-xs text-brand-950 placeholder:text-brand-400 focus:border-signal-400 focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold uppercase tracking-wider text-brand-500">
                            One-line business summary (optional)
                          </label>
                          <input
                            type="text"
                            value={editSummaryText}
                            onChange={(e) => setEditSummaryText(e.target.value)}
                            placeholder="Short plain-English summary of your business"
                            className="mt-1.5 w-full rounded-xl border border-brand-200 bg-surface-2 px-3 py-1.5 text-xs text-brand-950 placeholder:text-brand-400 focus:border-signal-400 focus:outline-none"
                          />
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => finishAndOpen("/website")}
                        className="text-xs font-semibold text-brand-500 hover:text-brand-900 cursor-pointer"
                      >
                        Skip for now →
                      </button>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingBusiness(false)}
                          disabled={confirmBusinessMutation.isPending}
                          className="rounded-full border border-brand-200 bg-surface-2 px-3.5 py-1.5 text-xs font-bold text-brand-700 hover:text-brand-950 cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={handleSaveBusinessEdits}
                          disabled={confirmBusinessMutation.isPending}
                          className="inline-flex items-center gap-1.5 rounded-full bg-signal-400 px-4 py-1.5 text-xs font-extrabold text-signal-ink hover:bg-signal-500 disabled:opacity-50 cursor-pointer"
                        >
                          {confirmBusinessMutation.isPending ? (
                            <Loader2 size={12} className="animate-spin" />
                          ) : (
                            <Check size={12} strokeWidth={3} />
                          )}
                          <span>Save &amp; Open Audit</span>
                          <ArrowRight size={12} />
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {confirmBusinessMutation.isError && (
                  <p className="mt-2 text-xs font-medium text-error-600">
                    {confirmBusinessMutation.error instanceof Error
                      ? confirmBusinessMutation.error.message
                      : "Could not save right now — you can still open your audit and update it anytime in Settings."}
                  </p>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 items-center gap-5 lg:grid-cols-12">
              {/* =================================================================
              LEFT COLUMN (3 COLS): ACTIVE FILE INSPECTOR & RUNTIME TASKS
             ================================================================= */}
              <div className="lg:col-span-3 flex flex-col gap-3.5">
                {/* Card 1: Currently Scanning File Inspector */}
                <div className="rounded-2xl border border-brand-200 bg-surface-1/95 p-4 shadow-card backdrop-blur-md">
                  <div className="flex items-center justify-between border-b border-brand-200 pb-2.5">
                    <span className="flex items-center gap-1.5 text-xs font-bold text-brand-950">
                      <Activity size={13} className="text-signal-400" />
                      Active File Scanner
                    </span>
                    <span
                      className={cn(
                        "rounded-md border px-2 py-0.5 font-mono text-[10px] font-bold",
                        isFailed
                          ? "border-error-500/40 bg-error-50 text-error-600"
                          : "border-brand-200 bg-surface-2 text-signal-400",
                      )}
                    >
                      {isFailed ? "STOPPED" : isCompleted ? "DONE" : "LIVE"}
                    </span>
                  </div>

                  <div className="mt-3 rounded-xl border border-brand-200 bg-surface-2/70 p-3">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-brand-400">
                      Currently Crawling File
                    </p>
                    <div className="mt-1 flex items-center justify-between gap-2">
                      <span className="truncate font-mono text-xs font-extrabold text-brand-950">
                        {showHome
                          ? currentScanningNode.path === "/"
                            ? "/ (Home)"
                            : currentScanningNode.path
                          : `https://${displayDomain}`}
                      </span>
                      {!isCompleted && !isFailed && (
                        <Loader2 size={13} className="shrink-0 animate-spin text-signal-400" />
                      )}
                    </div>
                    <p className="mt-1.5 truncate text-xs font-medium text-brand-600">
                      {showHome
                        ? currentScanningNode.title ||
                        `Reading HTML & internal links on ${currentScanningNode.path}…`
                        : `Establishing connection to ${displayDomain}…`}
                    </p>
                  </div>

                  {/* Live File Telemetry Metrics */}
                  <div className="mt-2.5 grid grid-cols-3 gap-2 text-xs">
                    <div className="rounded-xl border border-brand-200 bg-surface-2/40 p-2.5">
                      <p className="text-[10px] text-brand-400">Status</p>
                      <p className="mt-0.5 font-mono font-bold text-success-500">
                        {showHome
                          ? currentScanningNode.statusCode
                            ? `${currentScanningNode.statusCode} OK`
                            : "Verified"
                          : "…"}
                      </p>
                    </div>
                    <div className="rounded-xl border border-brand-200 bg-surface-2/40 p-2.5">
                      <p className="text-[10px] text-brand-400">Speed</p>
                      <p className="mt-0.5 font-mono font-bold text-brand-950">
                        {currentScanningNode.responseTimeMs
                          ? `${currentScanningNode.responseTimeMs}ms`
                          : avgSpeedMs
                            ? `${avgSpeedMs}ms`
                            : "…"}
                      </p>
                    </div>
                    <div className="rounded-xl border border-brand-200 bg-surface-2/40 p-2.5">
                      <p className="text-[10px] text-brand-400">Words</p>
                      <p className="mt-0.5 font-mono font-bold text-brand-950">
                        {currentScanningNode.wordCount ?? "—"}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Card 2: Step-by-Step Runtime Crawler Tasks */}
                <div className="rounded-2xl border border-brand-200 bg-surface-1/95 p-4 shadow-card backdrop-blur-md">
                  <div className="flex items-center justify-between border-b border-brand-200 pb-2.5">
                    <span className="flex items-center gap-1.5 text-xs font-bold text-brand-950">
                      <Layers size={13} className="text-signal-400" />
                      Runtime Crawler Tasks
                    </span>
                    <span className="text-[10px] font-semibold text-brand-400">
                      Step-by-step
                    </span>
                  </div>

                  <div className="mt-3 space-y-2">
                    {runtimeEngines.map((eng) => (
                      <div
                        key={eng.name}
                        className={cn(
                          "flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs transition-all",
                          eng.status === "done"
                            ? "border-brand-200 bg-surface-2/60 text-brand-950"
                            : "border-brand-400/60 bg-surface-2 text-brand-950",
                        )}
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          {eng.status === "done" ? (
                            <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-success-50 text-success-600">
                              <Check size={10} strokeWidth={3.5} />
                            </span>
                          ) : (
                            <Loader2 size={13} className="shrink-0 animate-spin text-signal-400" />
                          )}
                          <div className="min-w-0">
                            <p className="truncate text-[11px] font-bold text-brand-900">
                              {eng.name}
                            </p>
                            <p className="truncate text-[10px] text-brand-500">
                              {eng.detail}
                            </p>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* =================================================================
              CENTER COLUMN (6 COLS): MULTI-ROW PROGRESSIVE WEBSITE TREE
             ================================================================= */}
              <div className="lg:col-span-6 flex flex-col items-center justify-center min-h-[420px]">
                <div className="w-full">
                  {/* LEVEL 0: TOP DOMAIN PILL (Starts from your website only!) */}
                  <div className="flex flex-col items-center">
                    <div className="relative flex items-center gap-3 rounded-full border border-brand-300 bg-surface-1 px-6 py-2.5 shadow-card transition-all duration-300">
                      <Globe size={17} className="shrink-0 text-signal-400" />
                      <span className="font-sans text-base font-extrabold tracking-tight text-brand-950 sm:text-lg">
                        {displayDomain}
                      </span>
                      <span className="rounded-full border border-brand-200 bg-surface-2 px-2 py-0.5 font-mono text-[10px] font-bold text-success-500">
                        LIVE
                      </span>

                      {showHome && (
                        <span className="absolute -bottom-1.5 left-1/2 h-2 w-2 -translate-x-1/2 rounded-full bg-signal-400" />
                      )}
                    </div>

                    {/* Vertical Connector to Home (/) — Appears at step 1 */}
                    {showHome && (
                      <div className="h-7 w-0.5 bg-brand-300 transition-all duration-500" />
                    )}
                  </div>

                  {/* LEVEL 1: HOME NODE (/ (Home)) — Appears at step 1 */}
                  {showHome && (
                    <div className="flex flex-col items-center">
                      <div
                        className={cn(
                          "relative flex min-w-[165px] items-center justify-center gap-2 rounded-2xl border px-5 py-2 shadow-card transition-all duration-300",
                          homeDone
                            ? "border-brand-200 bg-surface-1 text-brand-950"
                            : "border-brand-400 bg-surface-1 text-brand-950",
                        )}
                      >
                        <span className="absolute -top-1 left-1/2 h-2 w-2 -translate-x-1/2 rounded-full bg-signal-400" />

                        {homeDone ? (
                          <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-success-50 text-success-600">
                            <Check size={10} strokeWidth={3.5} />
                          </span>
                        ) : (
                          <Loader2 size={14} className="shrink-0 animate-spin text-signal-400" />
                        )}

                        <Home size={14} className="shrink-0 text-signal-400" />
                        <span className="font-mono text-xs font-extrabold text-brand-950 sm:text-sm">
                          / (Home)
                        </span>

                        <span className="rounded bg-surface-2 px-1.5 py-0.5 font-mono text-[9.5px] font-bold text-brand-500">
                          {homeDone
                            ? rootHome.responseTimeMs
                              ? `${rootHome.responseTimeMs}ms`
                              : "Done"
                            : "Scanning…"}
                        </span>
                      </div>
                    </div>
                  )}

                  {/* LEVEL 2: DISCOVERED SECTION FOLDERS — Appear one by one! */}
                  {visibleSections.length > 0 && (
                    <>
                      <div className="w-full">
                        <svg
                          viewBox="0 0 800 44"
                          className="h-9 w-full overflow-visible sm:h-10"
                          fill="none"
                          xmlns="http://www.w3.org/2000/svg"
                        >
                          {visibleSections.map((sec, idx) => {
                            const targetX = ((idx + 0.5) / secTotalCols) * 800;
                            const pathD = buildElbowPath(400, targetX, 44);
                            const stepForThis = 2 + idx;
                            const isCurrent = revealStep === stepForThis && !isCompleted;
                            return (
                              <g key={sec.path}>
                                <path
                                  d={pathD}
                                  stroke={
                                    isCurrent
                                      ? "var(--color-signal-400)"
                                      : "var(--color-brand-300)"
                                  }
                                  strokeWidth={isCurrent ? "2.2" : "1.6"}
                                  strokeLinecap="round"
                                />
                                <circle
                                  cx={targetX}
                                  cy={44}
                                  r="3"
                                  fill={
                                    isCurrent
                                      ? "var(--color-signal-400)"
                                      : "var(--color-brand-400)"
                                  }
                                />
                              </g>
                            );
                          })}
                        </svg>
                      </div>

                      <div
                        className="grid gap-0"
                        style={{
                          gridTemplateColumns: `repeat(${secTotalCols}, minmax(0, 1fr))`,
                        }}
                      >
                        {visibleSections.map((sec, idx) => {
                          const stepForThis = 2 + idx;
                          const isDone = revealStep > stepForThis || isCompleted;
                          return (
                            <div key={sec.path} className="px-1.5">
                              <div
                                className={cn(
                                  "relative flex flex-col items-center justify-center rounded-2xl border px-3 py-2 shadow-card transition-all duration-300",
                                  isDone
                                    ? "border-brand-200 bg-surface-1 text-brand-950"
                                    : "border-brand-400 bg-surface-1 text-brand-950",
                                )}
                              >
                                <div className="flex w-full items-center justify-center gap-1.5">
                                  {isDone ? (
                                    <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-success-50 text-success-600">
                                      <Check size={10} strokeWidth={3.5} />
                                    </span>
                                  ) : (
                                    <Loader2
                                      size={13}
                                      className="shrink-0 animate-spin text-signal-400"
                                    />
                                  )}
                                  <Folder size={13} className="shrink-0 text-signal-400" />
                                  <span className="truncate font-mono text-[11px] font-bold text-brand-950 sm:text-xs">
                                    {sec.path}
                                  </span>
                                </div>

                                <span className="mt-0.5 font-mono text-[9.5px] font-semibold text-brand-500">
                                  {isDone
                                    ? sec.responseTimeMs
                                      ? `${sec.responseTimeMs}ms`
                                      : "Done"
                                    : "Scanning…"}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </>
                  )}

                  {/* LEVEL 3+: MULTI-ROW DISCOVERED CHILD FILES — Expands across rows as more files arrive! */}
                  {childRows.map((rowNodes, rowIdx) => {
                    const rowCols = Math.max(1, rowNodes.length);
                    return (
                      <div key={rowIdx} className="w-full">
                        <div className="w-full">
                          <svg
                            viewBox="0 0 800 38"
                            className="h-8 w-full overflow-visible sm:h-9"
                            fill="none"
                            xmlns="http://www.w3.org/2000/svg"
                          >
                            {rowIdx === 0 ? (
                              <>
                                <circle
                                  cx={firstSectionX}
                                  cy="0"
                                  r="3"
                                  fill="var(--color-brand-400)"
                                />
                                {rowNodes.map((child, colIdx) => {
                                  const targetX = ((colIdx + 0.5) / rowCols) * 800;
                                  const pathD = buildElbowPath(firstSectionX, targetX, 38);
                                  const globalChildIdx = rowIdx * 3 + colIdx;
                                  const stepForThis = childStartStep + globalChildIdx;
                                  const isCurrent =
                                    revealStep === stepForThis && !isCompleted;
                                  return (
                                    <g key={child.path}>
                                      <path
                                        d={pathD}
                                        stroke={
                                          isCurrent
                                            ? "var(--color-signal-400)"
                                            : "var(--color-brand-300)"
                                        }
                                        strokeWidth={isCurrent ? "2.2" : "1.5"}
                                        strokeLinecap="round"
                                      />
                                      <circle
                                        cx={targetX}
                                        cy={38}
                                        r="2.8"
                                        fill={
                                          isCurrent
                                            ? "var(--color-signal-400)"
                                            : "var(--color-brand-400)"
                                        }
                                      />
                                    </g>
                                  );
                                })}
                              </>
                            ) : (
                              // Subsequent child rows connect vertically from the row above
                              rowNodes.map((child, colIdx) => {
                                const parentX = ((colIdx + 0.5) / 3) * 800;
                                const targetX = ((colIdx + 0.5) / rowCols) * 800;
                                const pathD = buildElbowPath(parentX, targetX, 38);
                                const globalChildIdx = rowIdx * 3 + colIdx;
                                const stepForThis = childStartStep + globalChildIdx;
                                const isCurrent =
                                  revealStep === stepForThis && !isCompleted;
                                return (
                                  <g key={child.path}>
                                    <path
                                      d={pathD}
                                      stroke={
                                        isCurrent
                                          ? "var(--color-signal-400)"
                                          : "var(--color-brand-300)"
                                      }
                                      strokeWidth={isCurrent ? "2.2" : "1.5"}
                                      strokeLinecap="round"
                                    />
                                    <circle
                                      cx={targetX}
                                      cy={38}
                                      r="2.8"
                                      fill={
                                        isCurrent
                                          ? "var(--color-signal-400)"
                                          : "var(--color-brand-400)"
                                      }
                                    />
                                  </g>
                                );
                              })
                            )}
                          </svg>
                        </div>

                        <div
                          className="grid gap-0"
                          style={{
                            gridTemplateColumns: `repeat(${rowCols}, minmax(0, 1fr))`,
                          }}
                        >
                          {rowNodes.map((child, colIdx) => {
                            const globalChildIdx = rowIdx * 3 + colIdx;
                            const stepForThis = childStartStep + globalChildIdx;
                            const isDone = revealStep > stepForThis || isCompleted;
                            return (
                              <div key={child.path} className="px-1.5">
                                <div
                                  className={cn(
                                    "flex flex-col items-center justify-center rounded-2xl border px-2.5 py-2 shadow-card transition-all duration-300",
                                    isDone
                                      ? "border-brand-200 bg-surface-1 text-brand-950"
                                      : "border-brand-400 bg-surface-1 text-brand-950",
                                  )}
                                >
                                  <div className="flex w-full items-center justify-center gap-1.5">
                                    {isDone ? (
                                      <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full bg-success-50 text-success-600">
                                        <Check size={9} strokeWidth={3.5} />
                                      </span>
                                    ) : (
                                      <Loader2
                                        size={12}
                                        className="shrink-0 animate-spin text-signal-400"
                                      />
                                    )}
                                    <FileText size={12} className="shrink-0 text-brand-400" />
                                    <span
                                      title={child.path}
                                      className="truncate font-mono text-[10.5px] font-bold text-brand-950 sm:text-[11px]"
                                    >
                                      {child.shortLabel}
                                    </span>
                                  </div>

                                  <span className="mt-0.5 font-mono text-[9px] font-semibold text-brand-500">
                                    {isDone
                                      ? child.responseTimeMs
                                        ? `${child.responseTimeMs}ms`
                                        : "Done"
                                      : "Scanning…"}
                                  </span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* =================================================================
              RIGHT COLUMN (3 COLS): FULL STEP-BY-STEP FINISHED FILES LOG
             ================================================================= */}
              <div className="lg:col-span-3 flex flex-col">
                <div className="rounded-2xl border border-brand-200 bg-surface-1/95 p-4 shadow-card backdrop-blur-md">
                  <div className="flex items-center justify-between border-b border-brand-200 pb-2.5">
                    <span className="flex items-center gap-1.5 text-xs font-bold text-brand-950">
                      <ShieldCheck size={13} className="text-success-500" />
                      Crawled Website Files
                    </span>
                    <span className="rounded-md border border-brand-200 bg-surface-2 px-2 py-0.5 font-mono text-[10px] font-bold text-success-500">
                      {filesFinishedCount} done
                    </span>
                  </div>

                  {revealedNodes.length > 0 ? (
                    <div className="mt-3 max-h-[340px] space-y-1.5 overflow-y-auto pr-1">
                      {revealedNodes.map(({ node, done }) => (
                        <div
                          key={node.path}
                          className={cn(
                            "flex items-center justify-between gap-2 rounded-xl border px-2.5 py-2 font-mono text-[11px] transition-all",
                            done
                              ? "border-brand-200 bg-surface-2/60 text-brand-950"
                              : "border-brand-400 bg-surface-2 text-brand-950",
                          )}
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            {done ? (
                              <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-success-50 text-success-600">
                                <Check size={10} strokeWidth={3.5} />
                              </span>
                            ) : (
                              <Loader2
                                size={12}
                                className="shrink-0 animate-spin text-signal-400"
                              />
                            )}
                            <span className="truncate font-semibold">
                              {node.path === "/" ? "/ (Home)" : node.path}
                            </span>
                          </div>
                          <span
                            className={cn(
                              "shrink-0 text-[10px] font-bold",
                              done ? "text-brand-500" : "text-signal-400",
                            )}
                          >
                            {done
                              ? node.responseTimeMs
                                ? `${node.responseTimeMs}ms`
                                : "Done"
                              : "Scanning"}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="mt-3 flex items-center gap-2 rounded-xl border border-brand-200 bg-surface-2/40 p-3 text-xs text-brand-500">
                      {isFailed ? (
                        <>
                          <AlertTriangle size={13} className="shrink-0 text-error-500" />
                          <span>Crawl stopped before pages were mapped.</span>
                        </>
                      ) : (
                        <>
                          <Loader2 size={13} className="shrink-0 animate-spin text-signal-400" />
                          <span>Starting from {displayDomain}…</span>
                        </>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </main>

          {/* ── BOTTOM CRAWLER PROGRESS BAR ── */}
          <div className="fixed inset-x-0 bottom-0 z-30 border-t border-brand-200/80 bg-surface-1/95 px-4 py-3.5 shadow-2xl backdrop-blur-xl sm:px-6">
            <div className="mx-auto max-w-2xl">
              <div className="flex flex-col items-center">
                <div className="flex w-full flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {isFailed ? (
                      <AlertTriangle size={17} className="text-error-500" />
                    ) : isCompleted ? (
                      <Check size={17} className="text-success-500" strokeWidth={3} />
                    ) : (
                      <Loader2 size={16} className="animate-spin text-signal-400" />
                    )}
                    <p className="text-sm font-extrabold tracking-tight text-brand-950 sm:text-base">
                      {isFailed
                        ? "Crawl could not complete — retry or continue to Dashboard"
                        : needsBusinessConfirm
                          ? "Audit Complete — Confirm your products & areas above"
                          : waitingForBusinessProfile
                            ? "Audit Complete — Reading your products & service areas..."
                            : isCompleted
                              ? "Audit Complete — Opening Website Audit..."
                              : showHome
                                ? `Crawling Website... (${currentScanningNode.path === "/" ? "/ Home" : currentScanningNode.path})`
                                : `Connecting to ${displayDomain}...`}
                    </p>
                  </div>

                  {isCompleted ? (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => finishAndOpen("/dashboard")}
                        className="rounded-full border border-brand-200 bg-surface-2 px-3 py-1 text-xs font-bold text-brand-800 hover:text-brand-950 transition-colors cursor-pointer"
                      >
                        Dashboard
                      </button>
                      <button
                        type="button"
                        onClick={() => finishAndOpen("/website")}
                        className="inline-flex items-center gap-1 rounded-full bg-signal-400 px-3.5 py-1 text-xs font-extrabold text-signal-ink hover:bg-signal-500 transition-colors cursor-pointer"
                      >
                        <span>Open Audit</span>
                        <ArrowRight size={12} />
                      </button>
                    </div>
                  ) : (
                    <span className="font-mono text-xs font-bold text-brand-500">
                      {filesFinishedCount} files finished
                    </span>
                  )}
                </div>

                <div className="mt-2 flex w-full items-center gap-3.5">
                  <div className="h-3 flex-1 overflow-hidden rounded-full border border-brand-200 bg-surface-2 p-0.5">
                    <div
                      className={cn(
                        "h-full rounded-full transition-all duration-500",
                        isFailed ? "bg-error-500" : "bg-signal-400",
                      )}
                      style={{ width: `${isFailed ? Math.max(progressPct, 12) : progressPct}%` }}
                    />
                  </div>
                  <span className="w-11 shrink-0 text-right font-mono text-sm font-extrabold text-brand-950">
                    {isFailed ? "—" : `${progressPct}%`}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
        );
}

        export default function AnalyzePage() {
  return (
        <Suspense
          fallback={
            <div
              className="flex min-h-screen items-center justify-center transition-colors duration-200"
              style={{ background: "var(--color-canvas)" }}
            >
              <Loader2 size={24} className="animate-spin text-signal-400" />
            </div>
          }
        >
          <AnalyzeOnboardingInner />
        </Suspense>
        );
}
