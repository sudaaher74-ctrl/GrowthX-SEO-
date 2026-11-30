"use client";
import { useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type Ga4RangeKey } from "@/lib/api-client";
import { usePeriodDays } from "@/hooks/use-growthx";

/**
 * Workspaces that have already had their first GA4 fetch started from this
 * page load. Shared by every component that calls the hook, so the dashboard
 * header and a tab beneath it cannot both start one.
 */
const firstFetchStarted = new Set<string>();
const staleRefreshStarted = new Set<string>();
const GA4_STALE_MS = 12 * 60 * 60 * 1000;

function isStaleIso(lastSyncedAt: string | null | undefined): boolean {
  if (!lastSyncedAt) return true;
  const ts = Date.parse(lastSyncedAt);
  if (!Number.isFinite(ts)) return true;
  const now = Date.now();
  if (now - ts >= GA4_STALE_MS) return true;
  const syncedDay = new Date(ts).toISOString().slice(0, 10);
  const todayUtc = new Date(now).toISOString().slice(0, 10);
  return syncedDay < todayUtc && now - ts >= 4 * 60 * 60 * 1000;
}

/**
 * The GA4 report for the active workspace and the 7d / 28d / 90d window chosen
 * in the top bar.
 *
 * The workspace id is part of every cache key, so switching workspace (or a
 * second person signing in on the same browser) can never be served another
 * workspace's cached figures. The server enforces the same boundary — see
 * JwtAuthGuard's project check — this only keeps the client honest too.
 */
export function useGa4Report(projectId: string | null | undefined) {
  const days = usePeriodDays();
  const range: Ga4RangeKey = `${days}d`;
  const queryClient = useQueryClient();

  const report = useQuery({
    queryKey: ["ga4-report", projectId, range],
    queryFn: () => api.ga4Report(projectId!, range),
    enabled: Boolean(projectId),
    retry: false,
    staleTime: 60_000,
  });

  const sync = useMutation({
    mutationFn: () => api.ga4Sync(projectId!),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["ga4-report", projectId] });
      queryClient.invalidateQueries({ queryKey: ["ga4-dash-series", projectId] });
      queryClient.invalidateQueries({ queryKey: ["executive-summary", projectId] });
      queryClient.invalidateQueries({ queryKey: ["google-connections", projectId] });
    },
  });

  // A workspace that connected GA4 before this report existed has nothing
  // cached. Fetch once for it rather than leaving a screen that says "not
  // fetched" beside a Connected badge. Also silently refresh once per session
  // when the cached snapshot is from a previous day (>12h stale) so charts
  // never get stuck on old dates.
  const { mutate } = sync;
  const state = report.data?.state;
  const lastSyncedAt = report.data?.lastSyncedAt;
  useEffect(() => {
    if (!projectId) return;
    if (state === "NEVER_SYNCED" && !firstFetchStarted.has(projectId)) {
      firstFetchStarted.add(projectId);
      mutate();
      return;
    }
    if (
      (state === "READY" || state === "EMPTY") &&
      isStaleIso(lastSyncedAt) &&
      !staleRefreshStarted.has(projectId)
    ) {
      staleRefreshStarted.add(projectId);
      mutate();
    }
  }, [projectId, state, lastSyncedAt, mutate]);

  return { report, sync, range, days };
}
