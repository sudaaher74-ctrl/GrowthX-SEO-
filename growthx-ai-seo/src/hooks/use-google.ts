"use client";
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api-client";
import { errorMessage } from "@/lib/error-message";
import { usePeriodDays } from "@/hooks/use-growthx";

const ALL_GOOGLE_QUERY_PREFIXES = [
  "executive-summary",
  "google-connections",
  "gsc-dash-series",
  "ga4-dash-series",
  "ga4-report",
  "ga4-realtime",
  "ai-referrals",
  "google-overview",
  "google-pages",
  "google-page",
  "google-gsc-summary",
  "google-gsc-timeseries",
  "google-gsc-queries",
  "google-gsc-pages",
  "google-gsc-declining",
  "google-gsc-striking",
  "google-gsc-ctr",
  "google-keywords",
  "google-alerts",
  "google-breakdown",
  "gsc-summary",
  "ga4-summary",
] as const;

export function invalidateAllGoogleQueries(queryClient: QueryClient, projectId: string | null | undefined) {
  if (!projectId) return Promise.resolve();
  return Promise.all(
    ALL_GOOGLE_QUERY_PREFIXES.map((key) =>
      queryClient.invalidateQueries({ queryKey: [key, projectId] }),
    ),
  ).then(() => undefined);
}

export type GoogleSyncResult = { status: string; rowsWritten?: number; failedGrains?: string[] };

export function requireSuccessfulSync(source: string, result: GoogleSyncResult): GoogleSyncResult {
  if (result.status === "SUCCEEDED") return result;
  const details = result.failedGrains?.length ? ` Failed data types: ${result.failedGrains.join(", ")}.` : "";
  throw new Error(`${source} sync ${result.status.toLowerCase()}.${details}`);
}

/**
 * The Google section's data, for the workspace and the 7d / 28d / 90d window
 * chosen in the top bar. The workspace and window are part of every key, so a
 * different workspace or window is never served the previous one's figures.
 */
export function useGoogleOverview(projectId: string | null | undefined) {
  const days = usePeriodDays();
  return {
    days,
    query: useQuery({
      queryKey: ["google-overview", projectId, days],
      queryFn: () => api.googleOverview(projectId!, days),
      enabled: Boolean(projectId),
      retry: false,
      staleTime: 60_000,
    }),
  };
}

export function useGooglePages(projectId: string | null | undefined, segment?: string) {
  const days = usePeriodDays();
  return {
    days,
    query: useQuery({
      queryKey: ["google-pages", projectId, days, segment ?? null],
      queryFn: () => api.googlePages(projectId!, days, segment),
      enabled: Boolean(projectId),
      retry: false,
      staleTime: 60_000,
    }),
  };
}

export function useGooglePage(projectId: string | null | undefined, url: string | null) {
  const days = usePeriodDays();
  return {
    days,
    query: useQuery({
      queryKey: ["google-page", projectId, days, url],
      queryFn: () => api.googlePage(projectId!, days, url!),
      enabled: Boolean(projectId && url),
      retry: false,
      staleTime: 60_000,
    }),
  };
}

/**
 * Fetches fresh data from each connected source, then reloads what is on screen.
 * A source that is not connected is skipped rather than asked and failed, and a
 * failure is reported by name so one broken source does not read as both.
 */
export function useGoogleRefresh(projectId: string | null | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (sources: { searchConsole: boolean; analytics: boolean }) => {
      const jobs: { name: string; run: () => Promise<GoogleSyncResult> }[] = [];
      if (sources.searchConsole) jobs.push({ name: "Search Console", run: () => api.gscSync(projectId!) });
      if (sources.analytics) jobs.push({ name: "Google Analytics", run: () => api.ga4Sync(projectId!) });
      const results = await Promise.allSettled(jobs.map((j) => j.run()));
      const failures = results.flatMap((r, i) => {
        if (r.status === "rejected") return [`${jobs[i].name}: ${errorMessage(r.reason)}`];
        try {
          requireSuccessfulSync(jobs[i].name, r.value);
          return [];
        } catch (error) {
          return [`${errorMessage(error)}`];
        }
      });
      if (failures.length > 0) throw new Error(failures.join(" "));
      return results.flatMap((r, i) => r.status === "fulfilled" ? [{ name: jobs[i].name, ...r.value }] : []);
    },
    onSettled: () => invalidateAllGoogleQueries(queryClient, projectId),
  });
}

/** Reigel Intelligence for the workspace and the window chosen in the top bar. */
export function useGrowthIntelligence(projectId: string | null | undefined) {
  const days = usePeriodDays();
  return {
    days,
    query: useQuery({
      queryKey: ["growth-intelligence", projectId, days],
      queryFn: () => api.growthIntelligence(projectId!, days),
      enabled: Boolean(projectId),
      retry: false,
      staleTime: 60_000,
    }),
  };
}

/**
 * A stored read for the Google views, keyed by workspace and window so a
 * different workspace or range is never served the previous one's figures.
 */
function useWindowQuery<T>(name: string, projectId: string | null | undefined, fn: (projectId: string, days: number) => Promise<T>, extra: unknown[] = []) {
  const days = usePeriodDays();
  return {
    days,
    query: useQuery({
      queryKey: [`google-${name}`, projectId, days, ...extra],
      queryFn: () => fn(projectId!, days),
      enabled: Boolean(projectId),
      retry: false,
      staleTime: 60_000,
    }),
  };
}

export const useGscSummary = (p: string | null | undefined) => useWindowQuery("gsc-summary", p, api.gscSummary);
export const useGscTimeseries = (p: string | null | undefined) => useWindowQuery("gsc-timeseries", p, api.gscTimeseries);
export const useGscQueries = (p: string | null | undefined, limit = 200) =>
  useWindowQuery("gsc-queries", p, (id, d) => api.gscQueries(id, d, limit), [limit]);
export const useGscPages = (p: string | null | undefined, limit = 200) =>
  useWindowQuery("gsc-pages", p, (id, d) => api.gscPages(id, d, limit), [limit]);
export const useGoogleKeywords = (p: string | null | undefined) => useWindowQuery("keywords", p, api.googleKeywords);
export const useGoogleAlerts = (p: string | null | undefined) => useWindowQuery("alerts", p, api.googleAlerts);
export const useGoogleBreakdown = (p: string | null | undefined, dimension: "country" | "device") =>
  useWindowQuery("breakdown", p, (id, d) => api.googleBreakdown(id, d, dimension), [dimension]);
export const useGscDeclining = (p: string | null | undefined) => useWindowQuery("gsc-declining", p, api.gscDeclining);
export const useGscStriking = (p: string | null | undefined) => useWindowQuery("gsc-striking", p, api.gscStrikingDistance);
export const useGscCtrOpportunities = (p: string | null | undefined) => useWindowQuery("gsc-ctr", p, api.gscCtrOpportunities);

export function useIndexStatus(projectId: string | null | undefined) {
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ["google-index-status", projectId],
    queryFn: () => api.searchIntelligence.indexStatus(projectId!),
    enabled: Boolean(projectId),
    retry: false,
    staleTime: 60_000,
  });
  const inspect = useMutation({
    mutationFn: () => api.searchIntelligence.inspect(projectId!, {}),
    onSettled: () => client.invalidateQueries({ queryKey: ["google-index-status", projectId] }),
  });
  return { query, inspect };
}

export function useGrowthOpportunities(projectId: string | null | undefined) {
  return useQuery({
    queryKey: ["google-opportunities", projectId],
    queryFn: () => api.opportunities(projectId!, { status: "OPEN" }),
    enabled: Boolean(projectId),
    retry: false,
    staleTime: 60_000,
  });
}

export function useChangeLedger(projectId: string | null | undefined) {
  return useQuery({
    queryKey: ["google-change-ledger", projectId],
    queryFn: () => api.searchIntelligence.changes(projectId!),
    enabled: Boolean(projectId),
    retry: false,
    staleTime: 60_000,
  });
}

/** Writes keyword ideas for the workspace's business. A button press, not an automatic read, because it calls an AI model. */
export function useKeywordIdeas(projectId: string | null | undefined) {
  return useMutation({
    mutationFn: (options: { city?: string; force?: boolean }) => api.searchIntelligence.keywordIdeas(projectId!, options),
  });
}

/** Whether the site shows up in Google for the chosen phrases, checked with Gemini's Google Search grounding. */
export function usePresenceCheck(projectId: string | null | undefined) {
  return useMutation({
    mutationFn: (body: { keywords: string[]; city?: string }) => api.searchIntelligence.presenceCheck(projectId!, body),
  });
}

/** Adds suggested keywords to the tracked list. */
export function useTrackSuggested(projectId: string | null | undefined) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (keywords: string[]) => api.searchIntelligence.track(projectId!, keywords, "SUGGESTED"),
    onSettled: () => client.invalidateQueries({ queryKey: ["rankings", projectId] }),
  });
}
