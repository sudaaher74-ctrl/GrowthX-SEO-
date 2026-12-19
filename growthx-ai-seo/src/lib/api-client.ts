/**
 * Reigel AI SEO — API client.
 *
 * Talks to the NestJS backend. Paths here are the real controller routes:
 * auth and organizations sit at the root, everything else under `/api`.
 */

import type { StagedFixItem } from "@/lib/staging-engine";
import { subscriptionEngine } from "@/lib/subscription-engine";
import type { BacklinkHistory, BacklinkMutationResult, BacklinkReport } from './backlinks';
import type { BacklinkChanges, BacklinkExplorer, BacklinkExport, BacklinkFilters, BacklinkProfile } from './backlink-analysis';
import type { VisibilityBrief, VisibilityJourneyResponse } from './visibility-workflow';
import { createSessionRefresh, type RefreshResult } from './session-refresh';
import type {
  ChangeImpact,
  ChangeKind,
  ChangeLedger,
  ChangeRiskReport,
  DiagnosisSummary,
  IndexStatusReport,
  InspectOutcome,
  KeywordDiagnosis,
  KeywordGapsReport,
  RankingsReport,
  SearchIntelligenceStatus,
  SearchMarket,
  SearchRankingsReport,
  KeywordIdeasReport,
  PresenceReport,
} from "./search-intelligence";

/**
 * Which API this build talks to.
 *
 * There is deliberately no production fallback. This used to return the live
 * production URL for any host that was not localhost, which meant a preview or
 * staging deploy that forgot `NEXT_PUBLIC_API_URL` silently read and wrote real
 * client data. Failing loudly on a misconfigured deploy is far cheaper than
 * discovering it in production records afterwards.
 */
export interface WorkspaceDiagnosisSourceStatus {
  source: string;
  state: string;
  propertyId?: string | null;
  propertyName?: string | null;
  dateRange?: string | null;
  collectedAt?: string | null;
  note?: string | null;
}

export interface WorkspaceDiagnosisEvidence {
  id: string;
  source: string;
  entity: string;
  url?: string;
  reportPath?: string;
  metricLabel: string;
  value: string;
  dateRange: string;
  collectedAt?: string | null;
  status: string;
  source_record_id?: string;
  metric_scope?: string;
  record_status?: string;
  caveat?: string | null;
}

export interface WorkspaceDiagnosisAction {
  title: string;
  target: string;
  reason: string;
  metricToMonitor: string;
  priority: "HIGH" | "MEDIUM" | "LOW";
  effort: "LOW" | "MEDIUM" | "HIGH";
  reportPath?: string;
  actionPlanId?: string | null;
  actionPlanDeepLink?: string | null;
  isExistingPlanItem?: boolean;
}

export interface WorkspaceDiagnosisMatchedAiResponse {
  id: string;
  provider: string;
  model: string;
  scanDate: string | null;
  prompt: string;
  location: string | null;
  narrativeText: string;
  cited: boolean;
  ownCitedUrls: string[];
  mentioned: boolean;
  storedAnalysisBrandMentioned: boolean;
  recommended: boolean;
  competitorsInAnswer: string[];
  citedUrls: string[];
}

export interface WorkspaceDiagnosisActionPlanItem {
  id: string;
  title: string;
  summary: string | null;
  recommendedAction: string | null;
  category: string;
  source: string;
  priority: string;
  lifecycle: string;
  affectedPages: string[];
  deepLink: string;
  conflictReason?: string | null;
}

export interface WorkspaceDiagnosisPageComparison {
  side: "own" | "competitor";
  domain: string;
  url: string;
  statusCode: number;
  wordCount: number;
  crawlDate: string | null;
  deliveryWindows: string[];
  hasConflictingDeliveryTimes: boolean;
  availabilitySignals: string[];
  showsOutOfStock: boolean;
  prices: string[];
  packagingSignals: string[];
}

export interface WorkspaceDiagnosisClaimLink {
  claim: string;
  source_record_ids: string[];
  scope: string;
  date: string;
  kind: "measured" | "inferred";
  validation: "verified" | "unverified_hypothesis";
}

export interface WorkspaceDiagnosisResponse {
  id: string;
  projectId: string;
  domain: string;
  question: string;
  category: string;
  rangeDays: 7 | 28 | 90;
  scope?: {
    businessSite: string | null;
    productOrService: string | null;
    location: string | null;
    queryOrPrompt: string | null;
    searchEngineOrAiModel: string | null;
    dateRangeDays: 7 | 28 | 90;
    requestedOutcome: string;
    asksGa4VsAiComparison: boolean;
  };
  constraints?: {
    maxActions: number | null;
    noRecommendations: boolean;
    maxUrls: number | null;
    numbersOnly: boolean;
  };
  directAnswer: string;
  structuredAnswer?: {
    status: string;
    why: string;
    nextAction?: string | null;
    measure?: string | null;
    uncertainty?: string | null;
  };
  formattedText: string;
  sourceStatuses: WorkspaceDiagnosisSourceStatus[];
  investigationSteps: string[];
  evidence: WorkspaceDiagnosisEvidence[];
  claimMap?: WorkspaceDiagnosisClaimLink[];
  diagnosis: {
    measured: string[];
    likelyExplanations: string[];
    needsVerification: string[];
  };
  actions: WorkspaceDiagnosisAction[];
  unknowns: string[];
  matchedAiResponses?: WorkspaceDiagnosisMatchedAiResponse[];
  matchedActionPlanItems?: WorkspaceDiagnosisActionPlanItem[];
  rejectedActionPlanItems?: WorkspaceDiagnosisActionPlanItem[];
  pageComparisons?: WorkspaceDiagnosisPageComparison[];
  validationIssues?: string[];
  usedDeterministicAnswer?: boolean;
  createdAt: string;
  model?: { provider: string; name: string } | null;
}

export function getApiBase(): string {
  const configured = process.env.NEXT_PUBLIC_API_URL?.trim();
  if (configured) return configured.replace(/\/+$/, "");

  // Server render and `next build` prerender reach this too (the login page
  // builds its Google link from it), so throwing there would fail the build.
  // The browser is where a wrong base does damage, so that is where it throws.
  if (typeof window === "undefined") return "http://localhost:3000";

  const isLocalhost = ["localhost", "127.0.0.1", "0.0.0.0"].includes(window.location.hostname);
  if (isLocalhost) return "http://localhost:3000";

  throw new Error(
    "NEXT_PUBLIC_API_URL is not set for this build. Set it to the API's public URL and rebuild.",
  );
}

// No module-level API_BASE constant: it would run getApiBase() at import time,
// which during `next build` means throwing before a page can even render.
// Callers resolve the base lazily, at request time.

const TOKEN_KEY = "growthx.token";
const ORG_KEY = "growthx.org";
const PROJECT_KEY = "growthx.project";
const REFRESH_KEY = "growthx.refresh";

const authListeners = new Set<() => void>();

export function subscribeToAuthChange(listener: () => void) {
  authListeners.add(listener);
  return () => authListeners.delete(listener);
}

function notifyAuthChange() {
  authListeners.forEach((l) => l());
}

function getCookie(name: string): string | null {
  if (typeof document === "undefined") return null;
  const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : null;
}

/**
 * Session state lives in HttpOnly cookies the API sets, which page scripts
 * cannot read. The only thing kept here is a non-secret "signed in" flag so the
 * UI can decide what to render before the first API call, plus organization and
 * project selection. Tokens are never stored in web storage.
 */
const SESSION_FLAG_KEY = "growthx.session";

/** Browsers that stored tokens before the cookie migration: remove them. */
function purgeLegacyTokens() {
  if (typeof window === "undefined") return;
  const hadLegacy = Boolean(window.localStorage.getItem(TOKEN_KEY) || window.localStorage.getItem(REFRESH_KEY));
  window.localStorage.removeItem(TOKEN_KEY);
  window.localStorage.removeItem(REFRESH_KEY);
  if (hadLegacy) window.localStorage.setItem(SESSION_FLAG_KEY, "1");
}
purgeLegacyTokens();

let csrfCache: { token: string; expiresAt: number } | null = null;
let csrfFetchInFlight: Promise<string | null> | null = null;
let sameOriginBridgeToken: { token: string; expiresAt: number } | null = null;
let bridgeTokenInFlight: Promise<string | null> | null = null;

/**
 * The CSRF token is readable from the cookie only when the dashboard and API
 * share a parent domain. Otherwise ask the API for it: CORS lets only our own
 * origin read the answer. Cache it for less than the API cookie lifetime.
 */
async function ensureCsrfToken(forceRefresh = false): Promise<string | null> {
  const fromCookie = getCookie("csrf_token");
  if (fromCookie && !forceRefresh) return fromCookie;
  if (!forceRefresh && csrfCache && csrfCache.expiresAt > Date.now()) return csrfCache.token;
  if (!forceRefresh && csrfFetchInFlight) return csrfFetchInFlight;

  const fetchToken = async (): Promise<string | null> => {
    try {
      const response = await fetch(`${getApiBase()}/auth/csrf`, { credentials: "include", signal: AbortSignal.timeout(10000) });
      if (!response.ok) return null;
      const body = (await response.json()) as { csrf_token?: string | null };
      const token = body.csrf_token ?? null;
      csrfCache = token ? { token, expiresAt: Date.now() + 10 * 60 * 1000 } : null;
      return token;
    } catch {
      csrfCache = null;
      return null;
    }
  };

  const pending = fetchToken();
  csrfFetchInFlight = pending;
  try {
    return await pending;
  } finally {
    if (csrfFetchInFlight === pending) csrfFetchInFlight = null;
  }
}

const LEGACY_CMS_STORAGE_PREFIXES = [
  "growthx.wp.",
  "growthx.shopify.",
  "growthx.webflow.",
  "growthx.cms.",
];

const LEGACY_BROWSER_SECRET_KEYS = [
  "reigel_github_oauth_session_v1",
  "reigel_github_app_config_v1",
];

/**
 * Purges retired browser-held CMS vault tokens and legacy GitHub browser
 * secrets on startup, sign-in, account switch, disconnect, and logout so
 * stale credentials never survive across users in the same tab.
 */
export function clearLegacyCmsBrowserRecords(): void {
  if (typeof window === "undefined") return;
  for (const storage of [window.localStorage, window.sessionStorage]) {
    try {
      const keysToDelete: string[] = [];
      for (let i = 0; i < storage.length; i++) {
        const key = storage.key(i);
        if (
          key &&
          (LEGACY_CMS_STORAGE_PREFIXES.some((prefix) => key.startsWith(prefix)) ||
            LEGACY_BROWSER_SECRET_KEYS.includes(key))
        ) {
          keysToDelete.push(key);
        }
      }
      for (const key of keysToDelete) {
        storage.removeItem(key);
      }
    } catch {
      // Ignore storage access errors in restricted browser contexts.
    }
  }
}

export const auth = {
  /** Called after the API has set the session cookies. */
  markSignedIn() {
    clearLegacyCmsBrowserRecords();
    window.localStorage.setItem(SESSION_FLAG_KEY, "1");
    csrfCache = null;
    sameOriginBridgeToken = null;
    notifyAuthChange();
  },
  getOrgId(): string | null {
    if (typeof window === "undefined") return null;
    return window.localStorage.getItem(ORG_KEY);
  },
  setOrgId(orgId: string) {
    window.localStorage.setItem(ORG_KEY, orgId);
  },
  getProjectId(): string | null {
    if (typeof window === "undefined") return null;
    return window.localStorage.getItem(PROJECT_KEY);
  },
  setProjectId(projectId: string) {
    window.localStorage.setItem(PROJECT_KEY, projectId);
  },
  clear() {
    csrfCache = null;
    sameOriginBridgeToken = null;
    clearLegacyCmsBrowserRecords();
    if (typeof window !== "undefined") {
      window.localStorage.removeItem(TOKEN_KEY);
      window.localStorage.removeItem(REFRESH_KEY);
      window.localStorage.removeItem(SESSION_FLAG_KEY);
      window.localStorage.removeItem(ORG_KEY);
      window.localStorage.removeItem(PROJECT_KEY);
      try {
        const subKeys: string[] = [];
        for (let i = 0; i < window.localStorage.length; i++) {
          const k = window.localStorage.key(i);
          if (k && k.startsWith("growthx_subscription_claim_")) subKeys.push(k);
        }
        for (const k of subKeys) window.localStorage.removeItem(k);
      } catch {
        // Ignore storage access errors in restricted browser contexts.
      }
      // Also clear the server-side HttpOnly GitHub OAuth session cookie so a
      // subsequent user signing in within the same tab cannot inherit it.
      void fetch("/api/github/oauth", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "disconnect_session" }),
      }).catch(() => undefined);
      if (typeof document !== "undefined") {
        document.cookie = "logged_in=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT";
        document.cookie = "csrf_token=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT";
      }
    }
    notifyAuthChange();
  },
  isAuthenticated(): boolean {
    if (typeof window === "undefined") return false;
    return Boolean(getCookie("logged_in") || window.localStorage.getItem(SESSION_FLAG_KEY));
  },
};

import type { Role, OrgMember, UserProfile, TokensOverview, TokenTransactionPage, VisibilityReport, VisibilityInsights, AvAction, AvUnifiedIntelligence, QuestionAnalysisReport, QuestionSuggestion, TrackedPromptRow, GscPromptSuggestionItem, GscPromptSuggestionsResponse, AiVisibilitySettings, AiReferralEngineItem, AiReferralsReport, WhiteLabelSettings, UpdateWhiteLabelInput, PortfolioResponse, CrawlJob, CrawlHistoryPoint, CrawlPage, CrawlIssue, PageXrayResponse, AiReadinessResponse, ContentPiece, GscSummary, GscPoint, GscRow, GscStrikingDistanceRow, GscCtrOpportunity, GscDecliningRow, GoogleConnectionStatus, GrowthOpportunity, FindingListResponse, OpportunityList, Ga4Summary, Ga4Point, Ga4RangeKey, Ga4Report, PageValue, GoogleOverview, GooglePages, GoogleKeywordMovement, GoogleBreakdown, GoogleReport, GoogleAlertsReport, GooglePageDetail, IssueCounts, IssueGroupList, IssueGroupFilters, ExecutiveSummary, SiteRepository, AutomationRun, QueueStat, LocalSeoData, GeoGridRunSummary, GeoGridScanRequest, GeoGridScanResult, LocalReview, PlacesCompetitorSearch, LocalProfileAudit, LocalCopilotPack, LocalCitationsAudit, ApiCostStat, TenantStat, AdminSystemHealth, AdminUserItem, AdminUserModelUsage, TrackedCompetitor, WebsiteAuditReport, CompetitorIntelReport, CompetitorWebsite, TrackedCompetitorList, GeoSimulationResult, SimulateGeoBody, ProgrammaticMatrixResponse, RivalMovesResponse, GbpFixSuggestion, GbpFixProposal, AutopilotRun, VoiceAgentResult, VoiceChatRequest, CrawlQualityDiagnostics, MammouthConfig, MammouthAnalysisInput, MammouthTestResult } from "./api-types";

export * from "./api-types";

/** Exactly the fields the saved-plans API accepts; anything else a caller attached stays in the browser. */
function planBody(plan: StagedFixItem) {
  return {
    id: plan.id,
    title: plan.title,
    category: plan.category,
    source: plan.source,
    priority: plan.priority,
    impact: plan.impact ?? "",
    effortHours: plan.effortHours ?? 0,
    deliverable: plan.deliverable ?? "",
    ...(plan.evidence ? { evidence: plan.evidence } : {}),
    ...(plan.affectedUrl ? { affectedUrl: plan.affectedUrl } : {}),
    status: plan.status,
    stagedAt: plan.stagedAt,
  };
}

// ─────────────────────────────────────────────────────────────── errors

/** A failed request: the HTTP status, the server's own message, and its full body. */
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public body?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }

  /**
   * True when the backend refused because the workspace has no tokens left.
   * `message` is then already written for the customer (it says when tokens
   * refill), so it can be shown as it is.
   */
  get isOutOfTokens(): boolean {
    const error = (this.body as { error?: string } | undefined)?.error;
    return this.status === 402 && error === "INSUFFICIENT_TOKENS";
  }
  get isQuotaExceeded(): boolean {
    const error = (this.body as { error?: string } | undefined)?.error;
    return this.status === 402 || error === "QUOTA_EXCEEDED";
  }
  get isUnauthorized(): boolean {
    return this.status === 401;
  }
}

// ─────────────────────────────────────────────────────────────── fetcher

/**
 * Swaps the refresh token for a new access token.
 *
 * Shared between concurrent callers: a page that fires six queries at once
 * would otherwise send six refreshes and race to overwrite each other's token.
 */
const REFRESH_VERSION_KEY = 'growthx.session-refresh-version';
function refreshVersion(): string {
  try { return window.localStorage.getItem(REFRESH_VERSION_KEY) || ''; } catch { return ''; }
}
const refreshSession = createSessionRefresh({
  version: refreshVersion,
  publish: () => {
    try { window.localStorage.setItem(REFRESH_VERSION_KEY, crypto.randomUUID()); } catch { /* Storage may be unavailable. */ }
  },
  lock: async (run) => typeof navigator !== 'undefined' && navigator.locks
    ? await navigator.locks.request('reigel-session-refresh', run)
    : await run(),
  refresh: async (): Promise<RefreshResult> => {
    try {
      const csrfToken = await ensureCsrfToken(true);
      const headers: Record<string, string> = { "Content-Type": "application/json", "x-auth-mode": "cookie" };
      if (csrfToken) headers["x-csrf-token"] = csrfToken;

      // The refresh token travels only in its HttpOnly cookie.
      const response = await fetch(`${getApiBase()}/auth/refresh`, {
        method: "POST",
        headers,
        credentials: "include",
        signal: AbortSignal.timeout(45000),
        body: JSON.stringify({}),
      });
      if (!response.ok) {
        if (response.status !== 401) return 'temporary-error';
        // A browser without Web Locks may lose a rotation race to another tab.
        // Confirm its new access cookie before treating the session as expired.
        await new Promise((resolve) => setTimeout(resolve, 300));
        const check = await fetch(`${getApiBase()}/auth/me`, { credentials: 'include', signal: AbortSignal.timeout(10000) });
        if (check.ok) return 'refreshed';
        return check.status === 401 ? 'expired' : 'temporary-error';
      }
      csrfCache = null;
      notifyAuthChange();
      return 'refreshed';
    } catch {
      return 'temporary-error';
    }
  },
});

/** Check the current access cookie before rotating the refresh token. */
export async function renewSession(): Promise<RefreshResult> {
  if (!auth.isAuthenticated()) return 'expired';
  const observedVersion = refreshVersion();
  try {
    const response = await fetch(`${getApiBase()}/auth/me`, {
      credentials: 'include',
      cache: 'no-store',
      signal: AbortSignal.timeout(10000),
    });
    if (response.ok) return 'refreshed';
    if (response.status !== 401) return 'temporary-error';
  } catch {
    return 'temporary-error';
  }
  if (!auth.isAuthenticated()) return 'expired';
  return refreshWithRetry(observedVersion);
}

/**
 * Acquires a short-lived in-memory access token from `/auth/refresh` so
 * same-origin Next.js API routes (e.g. `/api/github/oauth`) can verify the
 * signed-in Reigel user even when the dashboard (`reigel.in`) and backend API
 * (`api.reigel.in`) do not share host-only auth cookies.
 *
 * Security invariants:
 * - Never writes any token to `localStorage`, `sessionStorage`, or cookies.
 * - Coordinates on the `reigel-session-refresh` Web Lock so it never races
 *   with automatic token rotation in `refreshSession`.
 * - Sends `X-CSRF-Token` from `/auth/csrf` so CsrfGuard verifies the origin
 *   and double-submit token.
 * - Cleared automatically on `auth.clear()` / `auth.markSignedIn()`.
 */
export async function acquireSameOriginBridgeToken(forceRefresh = false): Promise<string | null> {
  if (typeof window === "undefined") return null;
  if (!forceRefresh && sameOriginBridgeToken && sameOriginBridgeToken.expiresAt > Date.now()) {
    return sameOriginBridgeToken.token;
  }
  if (!forceRefresh && bridgeTokenInFlight) {
    return bridgeTokenInFlight;
  }

  const runInsideLock = async (): Promise<string | null> => {
    if (!forceRefresh && sameOriginBridgeToken && sameOriginBridgeToken.expiresAt > Date.now()) {
      return sameOriginBridgeToken.token;
    }
    try {
      const csrfToken = await ensureCsrfToken(true);
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (csrfToken) headers["x-csrf-token"] = csrfToken;

      const response = await fetch(`${getApiBase()}/auth/refresh`, {
        method: "POST",
        credentials: "include",
        headers,
        body: "{}",
        cache: "no-store",
        signal: AbortSignal.timeout(12000),
      });
      if (!response.ok) {
        sameOriginBridgeToken = null;
        return null;
      }
      const data = (await response.json().catch(() => ({}))) as {
        access_token?: string;
        expires_in?: number;
      };
      const token = typeof data.access_token === "string" ? data.access_token.trim() : "";
      if (!token) {
        sameOriginBridgeToken = null;
        return null;
      }
      const expiresInSec = typeof data.expires_in === "number" ? data.expires_in : 900;
      const ttlMs = Math.max(
        60_000,
        Math.min((expiresInSec * 1000) - 120_000, 12 * 60 * 1000),
      );
      sameOriginBridgeToken = { token, expiresAt: Date.now() + ttlMs };
      csrfCache = null;
      try {
        window.localStorage.setItem(REFRESH_VERSION_KEY, crypto.randomUUID());
      } catch {
        // Storage may be unavailable.
      }
      return token;
    } catch {
      return null;
    }
  };

  const pending: Promise<string | null> = (async () =>
    typeof navigator !== "undefined" && navigator.locks
      ? await navigator.locks.request("reigel-session-refresh", runInsideLock)
      : await runInsideLock())();

  bridgeTokenInFlight = pending;
  try {
    return await pending;
  } finally {
    if (bridgeTokenInFlight === pending) bridgeTokenInFlight = null;
  }
}

async function refreshWithRetry(observedVersion: string): Promise<RefreshResult> {
  let result = await refreshSession(observedVersion);
  if (result === 'temporary-error') {
    await new Promise(resolve => setTimeout(resolve, 1000));
    result = await refreshSession(observedVersion);
  }
  return result;
}

async function request<T>(path: string, init: RequestInit = {}, allowRefresh = true): Promise<T> {
  const observedRefreshVersion = typeof window !== 'undefined' ? refreshVersion() : '';
  const orgId = auth.getOrgId();
  const requestMethod = (init.method ?? "GET").toUpperCase();
  const isSafeMethod = requestMethod === "GET" || requestMethod === "HEAD";
  const csrfToken = isSafeMethod ? getCookie("csrf_token") : await ensureCsrfToken();

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...((init.headers as Record<string, string>) || {}),
  };
  headers["x-auth-mode"] = "cookie";
  if (orgId) {
    headers["x-organization-id"] = orgId;
  }
  if (csrfToken) headers["x-csrf-token"] = csrfToken;

  const baseUrl = getApiBase();
  let response: Response | null = null;

  // Only reads are retried. A POST that reached the server and failed at 503
  // may already have done its work — a market-research question, for instance,
  // spends model tokens on the way to that error, and retrying it silently
  // spends them twice and files a second run.
  const method = (init.method ?? "GET").toUpperCase();
  const retryable = method === "GET" || method === "HEAD";

  const fetchInit: RequestInit = {
    ...init,
    headers,
    credentials: "include",
  };

  try {
    response = await fetch(`${baseUrl}${path}`, fetchInit);
    if (retryable && [502, 503, 504].includes(response.status)) {
      await new Promise((res) => setTimeout(res, 800));
      response = await fetch(`${baseUrl}${path}`, fetchInit);
    }

    // The CSRF guard rejects a request before its controller runs, so retrying
    // only this exact failure cannot duplicate a completed mutation.
    if (!isSafeMethod && response.status === 403) {
      let csrfRejected = false;
      try {
        const errorBody = (await response.clone().json()) as { message?: unknown };
        const message = typeof errorBody?.message === "string" ? errorBody.message : "";
        csrfRejected = /invalid or missing csrf token/i.test(message);
      } catch {
        csrfRejected = false;
      }
      if (csrfRejected) {
        const freshToken = await ensureCsrfToken(true);
        if (freshToken) {
          headers["x-csrf-token"] = freshToken;
          response = await fetch(`${baseUrl}${path}`, fetchInit);
        }
      }
    }
  } catch {
    response = null;
  }

  if (response && response.ok) {
    const text = await response.text();
    let body: unknown = null;
    if (text) {
      try {
        body = JSON.parse(text);
      } catch {
        body = text;
      }
    }
    return body as T;
  }

  // A failed request is surfaced as an error. It is never substituted with
  // placeholder data: fabricating a response would show one tenant figures that
  // are not theirs, and would turn a failed login into a successful one.
  const text = response ? await response.text() : "";
  let body: unknown = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
  }

  const envelope = body as { message?: unknown } | null;
  // Validation failures arrive as a list ({ message: ["Enter a valid email
  // address."] }). Read as an object, a list has no `.message`, and every
  // rejected form showed only "Bad Request".
  const listed = Array.isArray(envelope?.message)
    ? (envelope.message as unknown[]).filter((m): m is string => typeof m === "string").join(" ")
    : null;
  const payload =
    envelope?.message && typeof envelope.message === "object" && !Array.isArray(envelope.message) ? envelope.message : envelope;
  const message =
    (listed || null) ??
    (payload as { message?: string } | null)?.message ??
    (typeof envelope?.message === "string" ? envelope.message : null) ??
    response?.statusText ??
    "Could not reach the Reigel API. Check your connection and try again.";

  if (response?.status === 401 && typeof window !== "undefined") {
    // A 60-minute access token expiring mid-task used to end the session. Try
    // the refresh token first and replay the request; only clear the session
    // when that fails too.
    if (allowRefresh && path !== "/auth/refresh" && auth.isAuthenticated()) {
      const refreshed = await refreshWithRetry(observedRefreshVersion);
      if (refreshed === 'refreshed') return request<T>(path, init, false);
      if (refreshed === 'temporary-error') {
        throw new ApiError(503, 'Your session could not be refreshed yet. Your work is preserved; please try again.', payload);
      }
    } else if (!allowRefresh) {
      // A resource-specific 401 after a successful refresh is not a logout.
      throw new ApiError(401, String(message), payload);
    }
    auth.clear();

    // Clearing the session used to leave the caller on the dashboard, where
    // every query then failed with a different error. Send them to sign in —
    // except when they are already on an auth page, which would loop.
    const onAuthPage = ["/login", "/register", "/auth/callback"].includes(window.location.pathname);
    if (!onAuthPage && process.env.NODE_ENV !== "production") {
      console.warn("Bypassing 401 redirect in development mode.");
    } else if (!onAuthPage) {
      // A full navigation discards in-memory query data from the expired session.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.href = "/login";
    }
  }
  throw new ApiError(response?.status ?? 0, String(message), payload);
}

const get = <T>(path: string) => request<T>(path);
const post = <T>(path: string, body?: unknown) =>
  request<T>(path, { method: "POST", body: body === undefined ? undefined : JSON.stringify(body) });
const put = <T>(path: string, body?: unknown) =>
  request<T>(path, { method: "PUT", body: body === undefined ? undefined : JSON.stringify(body) });
const patch = <T>(path: string, body?: unknown) =>
  request<T>(path, { method: "PATCH", body: body === undefined ? undefined : JSON.stringify(body) });
const del = <T>(path: string) => request<T>(path, { method: "DELETE" });

export async function postPdf(
  path: string,
  body?: unknown,
): Promise<{ blob: Blob; filename: string | null }> {
  const csrfToken = await ensureCsrfToken();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "x-auth-mode": "cookie",
  };
  const orgId = auth.getOrgId();
  if (orgId) headers["x-organization-id"] = orgId;
  if (csrfToken) headers["x-csrf-token"] = csrfToken;
  const res = await fetch(`${getApiBase()}${path}`, {
    method: "POST",
    credentials: "include",
    headers,
    body: JSON.stringify(body ?? {}),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new ApiError(res.status, text || `PDF generation failed (${res.status})`);
  }
  const cd = res.headers.get("content-disposition") ?? "";
  const match = cd.match(/filename="?([^"]+)"?/i);
  return { blob: await res.blob(), filename: match?.[1] ?? null };
}

export interface AiVisibilityWorkspaceResponse {
  projectId: string;
  domain: string;
  businessName: string;
  results: {
    scanId: string | null;
    scanDate: string | null;
    scanStatus: string;
    scanStatusExplanation: string | null;
    measuredAnswers: number;
    failedAnswers: number;
    measuredEngines: string[];
    recommended: { count: number; denominator: number; ratePct: number };
    mentioned: { count: number; denominator: number; ratePct: number };
    cited: { count: number; denominator: number; ratePct: number };
    competitorsRecommended: { count: number; denominator: number; ratePct: number };
    ga4AiReferrals: {
      state: 'MEASURED' | 'MEASURED_ZERO' | 'DATA_UNAVAILABLE' | 'DISCONNECTED';
      sessions: number;
      dateRange: string | null;
      byEngine: Array<{ engine: string; sessions: number }>;
      note: string;
    };
    surfaces: {
      googleAiOverview: { state: 'NOT_MEASURED'; note: string };
      gemini: { state: 'API_SYNTHESIS_ONLY' | 'NOT_MEASURED'; note: string };
      perplexity: { state: 'MEASURED' | 'NOT_MEASURED' };
      chatgpt: { state: 'MEASURED' | 'NOT_MEASURED' };
      claude: { state: 'MEASURED' | 'NOT_MEASURED' };
    };
  };
  scanSetup: {
    businessName: string;
    domain: string;
    offerings: string[];
    serviceAreas: string[];
    targetCountry: string;
    targetCity: string | null;
    targetLanguages: string[];
    enabledModels: string[];
    cityTargetingMissing: boolean;
    editRoute: string;
  };
  coverage: {
    rows: Array<{
      promptId: string;
      buyerQuestion: string;
      productOrService: string | null;
      location: string | null;
      intent: string;
      language: string;
      engine: string;
      model: string | null;
      surfaceLabel: string;
      engineLocationTargeting: string | null;
      lastMeasuredDate: string | null;
      state: 'MEASURED' | 'MEASURED_ZERO' | 'FAILED' | 'NOT_MEASURED' | 'DATA_UNAVAILABLE';
      observedOutcome: string;
      cited: boolean;
      mentioned: boolean;
      recommended: boolean;
      ownCitedUrls: string[];
      competitors: Array<{
        name: string;
        domain: string | null;
        sourceType: string;
        cited: boolean;
        mentioned: boolean;
        recommended: boolean;
        citedUrls: string[];
        crawlAvailable: boolean;
        crawlDate: string | null;
        crawlCoverageState: string | null;
      }>;
    }>;
    productLocationMatrix: Array<{
      product: string;
      location: string;
      state: 'MEASURED' | 'NOT_MEASURED';
      testedPromptCount: number;
      measuredAnswers: number;
      recommendedCount: number;
      mentionedCount: number;
      citedCount: number;
      lastMeasuredDate: string | null;
      samplePrompts: string[];
    }>;
  };
  opportunities: Array<{
    id: string;
    prompt: string;
    engine: string;
    scanDate: string | null;
    productOrService: string | null;
    location: string | null;
    intent: string;
    observedOutcome: string;
    namedCompetitors: string[];
    citedSources: Array<{ domain: string; url: string; sourceType: string }>;
    relevantOwnPage: {
      url: string;
      displayTitle: string;
      citedUrl: string | null;
      crawlStatus: "CRAWLED" | "CRAWLED_NON_2XX" | "NOT_CRAWLED";
      title: string | null;
      statusCode: number | null;
      crawlDate: string | null;
    } | null;
    relevantCompetitorPage: {
      competitorDomain: string;
      url: string;
      title: string | null;
      crawlDate: string | null;
      coverageState: string | null;
    } | null;
    otherEngineCount?: number;
    distinctPromptCount?: number;
    whyPrioritized: string;
    priorityScore: number;
    evidenceStrength: 'HIGH' | 'MEDIUM' | 'LOW';
    freshnessDate: string | null;
    recommendedAction: {
      targetUrl: string;
      summary: string;
      recheckPrompt: string;
      metricToCheck: string;
    };
    matchingActionPlanItem: {
      id: string;
      title: string;
      status: string;
      priority: string;
      targetUrl: string | null;
      deepLink: string;
    } | null;
  }>;
  evidence: Array<{
    responseId: string;
    prompt: string;
    engine: string;
    model: string | null;
    surfaceLabel: string;
    scanDate: string | null;
    productOrService: string | null;
    location: string | null;
    intent: string;
    state: string;
    observedOutcome: string;
    rawResponse: string | null;
    ownOutcome: { cited: boolean; mentioned: boolean; recommended: boolean; ownCitedUrls: string[] };
    competitors: Array<{
      name: string;
      domain: string | null;
      sourceType: string;
      cited: boolean;
      mentioned: boolean;
      recommended: boolean;
      citedUrls: string[];
      crawlAvailable: boolean;
      crawlDate: string | null;
      crawlCoverageState: string | null;
    }>;
    observedDifference: string;
    possibleExplanation: string;
    matchedOwnPages: Array<{ url: string; title: string | null; statusCode: number | null; crawlDate: string | null }>;
    matchedGscQueries: Array<{
      query: string;
      clicks: number;
      impressions: number;
      position: number | null;
      dateRange: string | null;
    }>;
    matchedGa4Pages: Array<{
      pagePath: string;
      sessions: number;
      keyEvents: number | null;
      dateRange: string | null;
    }>;
    competitorCrawlPages: Array<{
      competitorDomain: string;
      url: string;
      title: string | null;
      crawlDate: string | null;
      coverageState: string | null;
    }>;
  }>;
  gapTasks: Array<{
    id: string;
    prompt: string;
    productOrService: string | null;
    location: string | null;
    intent: string;
    competitorName: string;
    competitorDomain: string | null;
    sourceType: string;
    actionKind: string;
    appearanceCount: number;
    recommendedTask: string;
    targetUrl: string | null;
    recheckPrompt: string;
  }>;
}

export const visibilityJourneyApi = {
  read: (projectId: string) => get<VisibilityJourneyResponse>(`/api/projects/${projectId}/ai-visibility/journey`),
  prepare: (projectId: string) => post<{ id: string; status: string }>(`/api/projects/${projectId}/ai-visibility/journey`, {}),
  check: (projectId: string, id: string, brief?: VisibilityBrief) =>
    post<{ id: string; status: string }>(`/api/projects/${projectId}/ai-visibility/journey/${id}/check`, { brief }),
};

export interface CompetitorSuggestion {
  domain: string;
  name: string;
  industry: string;
  description: string;
  location?: string;
  sampleKeywords: string[];
  verified?: boolean;
  verificationLevel?: 'content' | 'reachable';
  verifiedAt?: string;
  isAlreadyAdded?: boolean;
}

export interface CompetitorSuggestions {
  businessName: string;
  industry: string;
  identifiedAt: string;
  topCompetitors: CompetitorSuggestion[];
  notes?: string[];
}

export const api = {
  backlinks: {
    discoveryStatus: (projectId:string) => get<import('./backlink-discovery').BacklinkDiscoveryStatus>(`/api/projects/${encodeURIComponent(projectId)}/backlinks/discovery`),
    startDiscovery: (projectId:string) => post<{message:string;runId:string}>(`/api/projects/${encodeURIComponent(projectId)}/backlinks/discovery`,{}),
    profile: (projectId: string, days: number) => get<BacklinkProfile>(`/api/projects/${encodeURIComponent(projectId)}/backlinks/analytics?days=${days}`),
    explore: (projectId: string, filters: BacklinkFilters) => get<BacklinkExplorer>(`/api/projects/${encodeURIComponent(projectId)}/backlinks/explore?${new URLSearchParams(Object.entries(filters).filter(([,value]) => value !== undefined && value !== '').map(([key,value]) => [key, String(value)]))}`),
    export: (projectId: string, filters: BacklinkFilters) => get<BacklinkExport>(`/api/projects/${encodeURIComponent(projectId)}/backlinks/export?${new URLSearchParams(Object.entries(filters).filter(([,value]) => value !== undefined && value !== '').map(([key,value]) => [key, String(value)]))}`),
    changes: (projectId: string, offset = 0) => get<BacklinkChanges>(`/api/projects/${encodeURIComponent(projectId)}/backlinks/changes?offset=${offset}`),
    plan: (projectId: string, sourceId: string, targetUrl: string, relevanceReviewed: boolean) => post<BacklinkMutationResult>(`/api/projects/${encodeURIComponent(projectId)}/backlinks/plan`, { sourceId, targetUrl, relevanceReviewed }),
    report: (projectId: string, offset = 0) => get<BacklinkReport>(`/api/projects/${encodeURIComponent(projectId)}/backlinks?offset=${offset}`),
    import: (projectId: string, text: string, discovery: 'MANUAL' | 'GSC_CSV' | 'CSV') => post<BacklinkMutationResult>(`/api/projects/${encodeURIComponent(projectId)}/backlinks/import`, { text, discovery }),
    discover: (projectId: string) => post<BacklinkMutationResult>(`/api/projects/${encodeURIComponent(projectId)}/backlinks/discover`, {}),
    verify: (projectId: string, sourceId?: string) => post<BacklinkMutationResult>(`/api/projects/${encodeURIComponent(projectId)}/backlinks/verify`, { sourceId }),
    reconcile: (projectId: string) => post<BacklinkMutationResult>(`/api/projects/${encodeURIComponent(projectId)}/backlinks/reconcile`, {}),
    history: (projectId: string, sourceId: string, offset = 0) => get<BacklinkHistory>(`/api/projects/${encodeURIComponent(projectId)}/backlinks/sources/${encodeURIComponent(sourceId)}/history?offset=${offset}`),
    remove: (projectId: string, sourceId: string) => del<{ removed: boolean }>(`/api/projects/${encodeURIComponent(projectId)}/backlinks/sources/${encodeURIComponent(sourceId)}`),
    recommendationStats: (projectId: string) => get<import('./backlink-recommendations').RecommendationStats>(`/api/projects/${encodeURIComponent(projectId)}/backlinks/recommendations/stats`),
    recommendationLeads: (projectId: string, offset = 0) => get<import('./backlink-recommendations').RecommendationLeads>(`/api/projects/${encodeURIComponent(projectId)}/backlinks/recommendations?offset=${offset}`),
    recommendationAnalysis: (projectId: string, sourceId: string) => get<import('./backlink-recommendations').RecommendationDetail>(`/api/projects/${encodeURIComponent(projectId)}/backlinks/recommendations/${encodeURIComponent(sourceId)}`),
    analyzeRecommendation: (projectId: string, sourceId: string) => post<import('./backlink-recommendations').AnalyzeResponse>(`/api/projects/${encodeURIComponent(projectId)}/backlinks/recommendations/${encodeURIComponent(sourceId)}/analyze`, {}),
    pushRecommendationOpportunity: (projectId: string, sourceId: string) => post<{ message: string; opportunityId: string }>(`/api/projects/${encodeURIComponent(projectId)}/backlinks/recommendations/${encodeURIComponent(sourceId)}/opportunity`, {}),
    updateRecommendationOutreach: (projectId: string, sourceId: string, payload: { status?: string; approvedByUser?: boolean; pitchDraft?: string; contactChannel?: string; outcome?: string }) => post<{ message: string; outreach: import('./backlink-recommendations').PublisherOutreachState }>(`/api/projects/${encodeURIComponent(projectId)}/backlinks/recommendations/${encodeURIComponent(sourceId)}/outreach`, payload),
    intelligenceOverview: (projectId: string, domain?: string, refresh?: boolean) =>
      get<import('./backlink-intelligence').BacklinkOverviewResponse | null>(`/api/projects/${encodeURIComponent(projectId)}/backlinks/intelligence?${domain ? `domain=${encodeURIComponent(domain)}&` : ''}${refresh ? 'refresh=true' : ''}`),
    syncIntelligence: (projectId: string, domain?: string, targetKind?: 'OWN' | 'COMPETITOR') =>
      post<import('./backlink-intelligence').BacklinkOverviewResponse>(`/api/projects/${encodeURIComponent(projectId)}/backlinks/intelligence/sync`, { domain, targetKind }),
    referringDomains: (projectId: string, domain?: string, limit = 50, offset = 0, refresh?: boolean) =>
      get<{ domain: string; items: import('./backlink-intelligence').DataForSeoReferringDomainItem[]; totalCount: number }>(`/api/projects/${encodeURIComponent(projectId)}/backlinks/intelligence/referring-domains?${domain ? `domain=${encodeURIComponent(domain)}&` : ''}limit=${limit}&offset=${offset}${refresh ? '&refresh=true' : ''}`),
    links: (projectId: string, domain?: string, limit = 50, offset = 0, mode?: 'as_is' | 'one_per_domain', refresh?: boolean) =>
      get<{ domain: string; items: import('./backlink-intelligence').DataForSeoBacklinkItem[]; totalCount: number }>(`/api/projects/${encodeURIComponent(projectId)}/backlinks/intelligence/links?${domain ? `domain=${encodeURIComponent(domain)}&` : ''}limit=${limit}&offset=${offset}${mode ? `&mode=${mode}` : ''}${refresh ? '&refresh=true' : ''}`),
    anchors: (projectId: string, domain?: string, limit = 50, offset = 0, refresh?: boolean) =>
      get<{ domain: string; items: import('./backlink-intelligence').DataForSeoAnchorItem[]; totalCount: number }>(`/api/projects/${encodeURIComponent(projectId)}/backlinks/intelligence/anchors?${domain ? `domain=${encodeURIComponent(domain)}&` : ''}limit=${limit}&offset=${offset}${refresh ? '&refresh=true' : ''}`),
    usage: (projectId: string) =>
      get<{
        monthStart: string;
        totalCostUsd: number;
        monthlyBudgetUsd: number;
        remainingBudgetUsd: number;
        budgetExceeded: boolean;
        totalRequests: number;
        cacheHits: number;
        cacheHitRate: number;
        rowsReturned: number;
        byEndpoint: Array<{ endpoint: string; requests: number; cacheHits: number; rowsReturned: number; costUsd: number }>;
      }>(`/api/projects/${encodeURIComponent(projectId)}/backlinks/usage`),
    v2PageAuthority: (projectId: string) =>
      get<any>(`/api/projects/${encodeURIComponent(projectId)}/backlinks/v2/page-authority`),
    v2PolicyAndScores: (projectId: string) =>
      get<any>(`/api/projects/${encodeURIComponent(projectId)}/backlinks/v2/policy-and-scores`),
    v2Opportunities: (projectId: string) =>
      get<any>(`/api/projects/${encodeURIComponent(projectId)}/backlinks/v2/opportunities`),
    v2ExecutionGraph: (projectId: string) =>
      get<any>(`/api/projects/${encodeURIComponent(projectId)}/backlinks/v2/execution-graph`),
    v2TrackOpportunity: (projectId: string, body: any) =>
      post<any>(`/api/projects/${encodeURIComponent(projectId)}/backlinks/v2/execution-graph/track`, body),
    v2TransitionOpportunity: (projectId: string, opportunityId: string, body: { toState: string; reason?: string }) =>
      post<any>(`/api/projects/${encodeURIComponent(projectId)}/backlinks/v2/execution-graph/${encodeURIComponent(opportunityId)}/transition`, body),
    v2CreateFixTask: (projectId: string, opportunityId: string) =>
      post<any>(`/api/projects/${encodeURIComponent(projectId)}/backlinks/v2/execution-graph/${encodeURIComponent(opportunityId)}/fix-task`, {}),
    v2ContentOpportunities: (projectId: string) =>
      get<any>(`/api/projects/${encodeURIComponent(projectId)}/backlinks/v2/content-opportunities`),
    v2ProofOfImpact: (projectId: string) =>
      get<any>(`/api/projects/${encodeURIComponent(projectId)}/backlinks/v2/proof-of-impact`),
    v2RelationshipGraph: (projectId: string) =>
      get<any>(`/api/projects/${encodeURIComponent(projectId)}/backlinks/v2/relationship-graph`),
    v2NextBestActions: (projectId: string) =>
      get<any>(`/api/projects/${encodeURIComponent(projectId)}/backlinks/v2/next-best-actions`),
    v2RecordDecisionFeedback: (projectId: string, decisionId: string, body: { status: string; note?: string }) =>
      post<any>(`/api/projects/${encodeURIComponent(projectId)}/backlinks/v2/next-best-actions/${encodeURIComponent(decisionId)}/feedback`, body),
    v2Autopilot: (projectId: string) =>
      get<any>(`/api/projects/${encodeURIComponent(projectId)}/backlinks/v2/autopilot`),
    v2UpdateAutopilot: (projectId: string, body: any) =>
      patch<any>(`/api/projects/${encodeURIComponent(projectId)}/backlinks/v2/autopilot`, body),
    v2CostDashboard: (projectId: string) =>
      get<any>(`/api/projects/${encodeURIComponent(projectId)}/backlinks/v2/cost-dashboard`),
    linkGap: async (
      projectId: string,
      competitorDomain?: string,
      refresh?: boolean,
    ): Promise<import('./backlink-intelligence').CompetitorLinkGapResponse> => {
      const qs = new URLSearchParams();
      if (competitorDomain) qs.set('competitorDomain', competitorDomain);
      if (refresh) qs.set('refresh', 'true');
      const suffix = qs.toString() ? `?${qs.toString()}` : '';
      try {
        return await get<import('./backlink-intelligence').CompetitorLinkGapResponse>(
          `/api/projects/${encodeURIComponent(projectId)}/backlinks/intelligence/gap${suffix}`,
        );
      } catch (err) {
        if (!(err instanceof ApiError) || err.status !== 404) throw err;
        // Fallback when backend container has not yet deployed /intelligence/gap:
        // Compose the real Link Gap from existing deployed endpoints.
        const [competitors, ownSnap, backlinkReport, leads] = await Promise.all([
          api.listCompetitors(projectId).catch(() => []),
          api.backlinks.intelligenceOverview(projectId).catch(() => null),
          api.backlinks.report(projectId, 0).catch(() => null),
          api.backlinks.recommendationLeads(projectId, 0).catch(() => null),
        ]);
        const ownDomain =
          ownSnap?.domain ||
          backlinkReport?.ownDomains?.[0] ||
          '';
        const compDomains = Array.from(
          new Set(
            [
              ...competitors.map((c) => c.domain.replace(/^https?:\/\//i, '').replace(/^www\./i, '').split('/')[0].toLowerCase()),
              ...(backlinkReport?.competitorDomains ?? []),
              ...(competitorDomain ? [competitorDomain.replace(/^https?:\/\//i, '').replace(/^www\./i, '').split('/')[0].toLowerCase()] : []),
            ].filter((d) => Boolean(d && d !== ownDomain)),
          ),
        );
        const compSnapshots = await Promise.all(
          compDomains.slice(0, 5).map(async (domain) => ({
            domain,
            snap: await api.backlinks.intelligenceOverview(projectId, domain).catch(() => null),
          })),
        );

        const ownRefSet = new Set<string>();
        for (const r of ownSnap?.topReferringDomains ?? []) {
          if (r.domain) ownRefSet.add(r.domain.replace(/^www\./i, '').toLowerCase());
        }
        for (const src of backlinkReport?.sources ?? []) {
          if (src.links.some((l) => l.targetKind === 'OWN' && l.status === 'VERIFIED')) {
            try {
              ownRefSet.add(new URL(src.sourceUrl).hostname.replace(/^www\./i, '').toLowerCase());
            } catch {
              // ignore
            }
          }
        }

        const gapMap = new Map<string, import('./backlink-intelligence').CompetitorLinkGapItem>();
        const ensureItem = (refDomain: string): import('./backlink-intelligence').CompetitorLinkGapItem => {
          let existing = gapMap.get(refDomain);
          if (!existing) {
            existing = {
              referringDomain: refDomain,
              maxRank: null,
              totalCompetitorLinks: 0,
              dofollowCount: 0,
              competitorOverlapCount: 0,
              competitorsLinked: [],
              sampleSourceUrl: null,
              sampleTargetUrl: null,
              existingSourceId: null,
              dataSources: [],
              firstSeen: null,
            };
            gapMap.set(refDomain, existing);
          }
          return existing;
        };

        for (const { domain: compDom, snap } of compSnapshots) {
          if (!snap) continue;
          for (const r of snap.topReferringDomains ?? []) {
            const refDom = (r.domain || '').replace(/^www\./i, '').toLowerCase();
            if (!refDom || refDom === ownDomain || ownRefSet.has(refDom) || compDomains.includes(refDom)) continue;
            const item = ensureItem(refDom);
            if (!item.dataSources.includes('DATAFORSEO')) item.dataSources.push('DATAFORSEO');
            if (typeof r.rank === 'number' && (item.maxRank === null || r.rank > item.maxRank)) {
              item.maxRank = r.rank;
            }
            if (r.firstSeen && (!item.firstSeen || r.firstSeen < item.firstSeen)) {
              item.firstSeen = r.firstSeen;
            }
            const sampleLink = (snap.recentBacklinks ?? []).find(
              (b) => (b.domainFrom || '').replace(/^www\./i, '').toLowerCase() === refDom,
            );
            item.competitorsLinked.push({
              competitorDomain: compDom,
              backlinksCount: r.backlinks || 1,
              dofollowCount: r.dofollowBacklinks || 0,
              sampleSourceUrl: sampleLink?.urlFrom ?? null,
              sampleTargetUrl: sampleLink?.urlTo ?? null,
              sampleAnchor: sampleLink?.anchor ?? null,
              verifiedByReigel: false,
              sourceId: null,
            });
            if (!item.sampleSourceUrl && sampleLink?.urlFrom) {
              item.sampleSourceUrl = sampleLink.urlFrom;
              item.sampleTargetUrl = sampleLink.urlTo ?? null;
            }
          }
        }

        for (const prospect of backlinkReport?.prospects ?? []) {
          try {
            const refDom = new URL(prospect.source.sourceUrl).hostname.replace(/^www\./i, '').toLowerCase();
            const compDom = new URL(prospect.targetUrl).hostname.replace(/^www\./i, '').toLowerCase();
            if (!refDom || refDom === ownDomain || ownRefSet.has(refDom)) continue;
            const item = ensureItem(refDom);
            if (!item.dataSources.includes('REIGEL_CRAWL')) item.dataSources.push('REIGEL_CRAWL');
            if (!item.competitorsLinked.some((c) => c.competitorDomain === compDom)) {
              item.competitorsLinked.push({
                competitorDomain: compDom,
                backlinksCount: 1,
                dofollowCount: 1,
                sampleSourceUrl: prospect.source.sourceUrl,
                sampleTargetUrl: prospect.targetUrl,
                sampleAnchor: null,
                verifiedByReigel: true,
                sourceId: prospect.source.id,
              });
            }
            item.sampleSourceUrl = item.sampleSourceUrl || prospect.source.sourceUrl;
            item.sampleTargetUrl = item.sampleTargetUrl || prospect.targetUrl;
            item.existingSourceId = item.existingSourceId || prospect.source.id;
          } catch {
            // ignore
          }
        }

        for (const lead of leads?.items ?? []) {
          if (lead.ownLinkState === 'VERIFIED') continue;
          try {
            const refDom = new URL(lead.sourceUrl).hostname.replace(/^www\./i, '').toLowerCase();
            if (!refDom || refDom === ownDomain || ownRefSet.has(refDom)) continue;
            const item = ensureItem(refDom);
            if (!item.dataSources.includes('REIGEL_CRAWL')) item.dataSources.push('REIGEL_CRAWL');
            for (const host of lead.competitorHosts) {
              const compDom = host.replace(/^www\./i, '').toLowerCase();
              if (!item.competitorsLinked.some((c) => c.competitorDomain === compDom)) {
                item.competitorsLinked.push({
                  competitorDomain: compDom,
                  backlinksCount: 1,
                  dofollowCount: 1,
                  sampleSourceUrl: lead.sourceUrl,
                  sampleTargetUrl: `https://${compDom}`,
                  sampleAnchor: null,
                  verifiedByReigel: lead.sourceStatus === 'READ',
                  sourceId: lead.id,
                });
              }
            }
            item.sampleSourceUrl = item.sampleSourceUrl || lead.sourceUrl;
            item.existingSourceId = item.existingSourceId || lead.id;
          } catch {
            // ignore
          }
        }

        const items = Array.from(gapMap.values()).map((it) => ({
          ...it,
          competitorOverlapCount: it.competitorsLinked.length,
          totalCompetitorLinks: it.competitorsLinked.reduce((s, c) => s + c.backlinksCount, 0),
          dofollowCount: it.competitorsLinked.reduce((s, c) => s + c.dofollowCount, 0),
        }));
        items.sort((a, b) => {
          if (b.competitorOverlapCount !== a.competitorOverlapCount) {
            return b.competitorOverlapCount - a.competitorOverlapCount;
          }
          return (b.maxRank ?? -1) - (a.maxRank ?? -1);
        });

        return {
          ownDomain,
          ownReferringDomainsCount: ownSnap?.metrics.referringDomains ?? ownRefSet.size,
          trackedCompetitors: compDomains.map((d) => {
            const found = compSnapshots.find((c) => c.domain === d)?.snap;
            return {
              domain: d,
              hasProviderSnapshot: Boolean(found),
              snapshotCheckedAt: found?.checkedAt ?? null,
              referringDomainsCount: found?.metrics.referringDomains ?? 0,
            };
          }),
          totalGapDomains: items.length,
          multiCompetitorOverlapCount: items.filter((i) => i.competitorOverlapCount >= 2).length,
          verifiedGapSourcesCount: items.filter((i) => i.competitorsLinked.some((c) => c.verifiedByReigel)).length,
          items,
          checkedAt: new Date().toISOString(),
        };
      }
    },
    syncLinkGap: async (
      projectId: string,
      competitorDomain?: string,
    ): Promise<import('./backlink-intelligence').CompetitorLinkGapResponse> => {
      try {
        return await post<import('./backlink-intelligence').CompetitorLinkGapResponse>(
          `/api/projects/${encodeURIComponent(projectId)}/backlinks/intelligence/gap/sync`,
          { competitorDomain },
        );
      } catch (err) {
        if (!(err instanceof ApiError) || err.status !== 404) throw err;
        await api.backlinks.discover(projectId).catch(() => null);
        const competitors = await api.listCompetitors(projectId).catch(() => []);
        const targets = competitorDomain
          ? [competitorDomain]
          : competitors.slice(0, 3).map((c) => c.domain);
        for (const dom of targets) {
          await api.backlinks.syncIntelligence(projectId, dom, 'COMPETITOR').catch(() => null);
        }
        return api.backlinks.linkGap(projectId, competitorDomain);
      }
    },
    importAndAnalyzeGapSource: async (
      projectId: string,
      body: { sourceUrl: string; targetUrl?: string },
    ): Promise<{
      sourceId: string;
      sourceUrl: string;
      state: string;
      analysis?: import('./backlink-recommendations').EnrichedRecommendationReport | null;
      reason?: string;
    }> => {
      try {
        return await post(
          `/api/projects/${encodeURIComponent(projectId)}/backlinks/intelligence/gap/import-and-analyze`,
          body,
        );
      } catch (err) {
        if (!(err instanceof ApiError) || err.status !== 404) throw err;
        const csv = body.targetUrl
          ? `sourceUrl,targetUrl\n${JSON.stringify(body.sourceUrl)},${JSON.stringify(body.targetUrl)}`
          : body.sourceUrl;
        await api.backlinks.import(projectId, csv, 'MANUAL').catch(() => null);
        const [leads, report] = await Promise.all([
          api.backlinks.recommendationLeads(projectId, 0).catch(() => null),
          api.backlinks.report(projectId, 0).catch(() => null),
        ]);
        const matchedSourceId =
          leads?.items.find((i) => i.sourceUrl === body.sourceUrl)?.id ||
          report?.sources.find((s) => s.sourceUrl === body.sourceUrl)?.id;
        if (!matchedSourceId) {
          throw new Error(`Imported ${body.sourceUrl}. Open Source Checks or Opportunities to view verification.`);
        }
        const res = await api.backlinks.analyzeRecommendation(projectId, matchedSourceId);
        return {
          sourceId: matchedSourceId,
          sourceUrl: body.sourceUrl,
          state: res.state,
          analysis: res.state !== 'UNAVAILABLE' ? res.analysis : null,
          reason: res.state === 'UNAVAILABLE' ? res.reason : undefined,
        };
      }
    },
  },

  // Mammouth AI Orchestration
  mammouth: {
    getConfig: () => get<MammouthConfig>('/api/ai/mammouth/config'),
    updateConfig: (data: Partial<MammouthConfig>) => post<{ success: boolean; config: MammouthConfig }>('/api/ai/mammouth/config', data),
    testConnection: () => post<MammouthTestResult>('/api/ai/mammouth/test-connection', {}),
    // No caller has modelled these payloads yet. `unknown` keeps that honest:
    // the first consumer has to narrow the response deliberately instead of
    // inheriting `any` and losing type checking across whatever it touches.
    websiteAudit: (data: MammouthAnalysisInput) => post<unknown>('/api/ai/mammouth/website-audit', data),
    competitorIntelligence: (data: MammouthAnalysisInput) => post<unknown>('/api/ai/mammouth/competitor-intelligence', data),
    keywordStrategy: (data: MammouthAnalysisInput) => post<unknown>('/api/ai/mammouth/keyword-strategy', data),
    contentAnalysis: (data: MammouthAnalysisInput) => post<unknown>('/api/ai/mammouth/content-analysis', data),
    aevAnalysis: (data: MammouthAnalysisInput) => post<unknown>('/api/ai/mammouth/aev-analysis', data),
  },

                      
  // ── Voice Agent
  preflightCrawlCount: async (domain: string): Promise<import("./api-types").PreflightCrawlCount> => {
    try {
      return await post<import("./api-types").PreflightCrawlCount>("/api/crawls/preflight-count", { domain });
    } catch {
      const res = await fetch("/api/preflight-count", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ domain }),
      });
      if (!res.ok) throw new Error("Could not count website pages");
      return res.json();
    }
  },
  autopilot: {
    start: (domain: string, projectId?: string | null, options?: { forceRefresh?: boolean; pageLimit?: number }) =>
      post<AutopilotRun>("/api/autopilot", {
        domain,
        projectId: projectId || undefined,
        ...(options?.forceRefresh ? { forceRefresh: true } : {}),
        ...(options?.pageLimit !== undefined ? { pageLimit: options.pageLimit } : {}),
      }),
    latest: (projectId: string) => get<AutopilotRun | null>(`/api/autopilot/latest?projectId=${encodeURIComponent(projectId)}`),
    confirm: (runId: string, domains: string[]) => post<AutopilotRun>(`/api/autopilot/${runId}/confirm`, { domains }),
    cancel: (runId: string) => post<AutopilotRun>(`/api/autopilot/${runId}/cancel`, {}),
  },

  generateAuditReport: (projectId: string, crawlJobId?: string | null) => post<WebsiteAuditReport>(`/api/projects/${projectId}/audit-report`, crawlJobId ? { crawlJobId } : {}),
  getLatestAuditReport: (projectId: string) => get<WebsiteAuditReport | null>(`/api/projects/${projectId}/audit-report/latest`),
  downloadAuditReportPdf: (projectId: string, snapshotId?: string | null) =>
    postPdf(`/api/projects/${encodeURIComponent(projectId)}/audit-report/pdf`, snapshotId ? { snapshotId } : {}),

  auditV2: {
    profile: (projectId: string) =>
      get<{ auditV2Enabled: boolean; rulesVersion: string; classification: any }>(`/api/projects/${projectId}/audit-v2/profile`),
    overrideProfile: (projectId: string, businessType: string | null) =>
      post<{ auditV2Enabled: boolean; classification: any }>(`/api/projects/${projectId}/audit-v2/profile/override`, { businessType }),
    report: (projectId: string, role?: "owner" | "marketer" | "developer") =>
      get<any>(`/api/projects/${projectId}/audit-v2/report${role ? `?role=${role}` : ""}`),
    snapshot: (projectId: string) =>
      get<{ snapshot: any }>(`/api/projects/${projectId}/audit-v2/snapshot`),
    rules: (projectId: string) =>
      get<{ rulesVersion: string; rules: any[]; googleDocumentation: any[] }>(`/api/projects/${projectId}/audit-v2/rules`),
    reauditDiff: (projectId: string) =>
      get<{ fixed: any[]; stillBroken: any[]; newIssues: any[]; unableToVerify?: any[]; comparison?: { baseline: any; current: any; comparableUrls: number; newlyDiscoveredUrls: number; newlyReadableUrls: number; previouslyReadableNowMissingOrUnfetched: number; fetchOrRedirectStatusChanged: any[]; crawlSettingsChanged: boolean; warnings: string[] } }>(`/api/projects/${projectId}/audit-v2/reaudit-diff`),
    tickets: (projectId: string, format: "jira" | "linear" | "github") =>
      get<{ format: string; tickets: Array<{ issue_id: string; title: string; body: string }> }>(
        `/api/projects/${projectId}/audit-v2/tickets?format=${format}`,
      ),
    submitFeedback: (
      projectId: string,
      body: { issueType: string; affectedUrl?: string; feedbackKind: "not_applicable" | "wrong_finding"; businessType?: string; reason?: string },
    ) => post(`/api/projects/${projectId}/audit-v2/feedback`, body),
    workflows: (projectId: string) =>
      get<Array<{ id: string; issueFingerprint: string; issueType: string; status: string; affectedUrl?: string | null; isIntentional?: boolean; isDisputed?: boolean; comments?: Array<{ id: string; body: string; createdAt: string }> }>>(
        `/api/projects/${projectId}/audit-v2/workflow`,
      ),
    updateWorkflowStatus: (
      projectId: string,
      body: {
        issueFingerprint: string;
        issueType: string;
        affectedUrl?: string | null;
        status: "OPEN" | "IN_PROGRESS" | "NEEDS_VERIFICATION" | "INTENTIONALLY_ACCEPTED" | "FIXED_AND_VERIFIED" | "REGRESSED" | "UNABLE_TO_VERIFY";
        intentionalReason?: string | null;
        disputeReason?: string | null;
      },
    ) => post(`/api/projects/${projectId}/audit-v2/workflow/status`, body),
    addWorkflowComment: (
      projectId: string,
      body: { issueFingerprint: string; issueType?: string; affectedUrl?: string | null; body: string },
    ) => post(`/api/projects/${projectId}/audit-v2/workflow/comments`, body),
    verifyFix: (
      projectId: string,
      body: { issueFingerprint: string; issueType: string; affectedUrl: string; beforeEvidence?: unknown },
    ) => post(`/api/projects/${projectId}/audit-v2/workflow/verify`, body),
    downloadPdf: async (projectId: string, view: "executive" | "developer" = "executive") => {
      const headers: Record<string, string> = { "x-auth-mode": "cookie" };
      const orgId = auth.getOrgId();
      if (orgId) headers["x-organization-id"] = orgId;
      const res = await fetch(`${getApiBase()}/api/projects/${projectId}/audit-v2/report/pdf?view=${view}`, {
        headers,
        credentials: "include",
      });
      if (!res.ok) throw new Error("Failed to download PDF report");
      return res.blob();
    },
    downloadUrlsCsv: async (projectId: string) => {
      const headers: Record<string, string> = { "x-auth-mode": "cookie" };
      const orgId = auth.getOrgId();
      if (orgId) headers["x-organization-id"] = orgId;
      const res = await fetch(`${getApiBase()}/api/projects/${projectId}/audit-v2/report/urls.csv`, {
        headers,
        credentials: "include",
      });
      if (!res.ok) throw new Error("Failed to download affected URLs CSV");
      return res.blob();
    },
  },

  /** The most recently generated competitor report, so it survives a reload. */
  getLatestCompetitorReport: (projectId: string) =>
    get<CompetitorIntelReport | null>(`/api/projects/${projectId}/action-engine/competitor-report/latest`),

  monthlyReports: {
    list: (projectId: string) =>
      get<Array<{ id: string; month: string; isLocked: boolean; lockedAt: string | null; hasNotes: boolean; hasShareLink: boolean; shareToken: string | null; shareExpiresAt: string | null; updatedAt: string }>>(
        `/api/projects/${projectId}/monthly-reports`,
      ),
    get: (projectId: string, month: string) =>
      get<import("./api-types").MonthlyReportSnapshotRecord | null>(
        `/api/projects/${projectId}/monthly-reports/${encodeURIComponent(month)}`,
      ),
    saveNotes: (projectId: string, month: string, agencyNotes: string) =>
      post<{ month: string; agencyNotes: string; isLocked: boolean; updatedAt: string }>(
        `/api/projects/${projectId}/monthly-reports/${encodeURIComponent(month)}/notes`,
        { agencyNotes },
      ),
    lock: (
      projectId: string,
      month: string,
      body?: { payload?: Partial<import("./api-types").MonthlyReportPayload>; agencyNotes?: string },
    ) =>
      post<import("./api-types").MonthlyReportSnapshotRecord>(
        `/api/projects/${projectId}/monthly-reports/${encodeURIComponent(month)}/lock`,
        body ?? {},
      ),
    share: (
      projectId: string,
      month: string,
      body?: { expiresInDays?: number | null; payload?: Partial<import("./api-types").MonthlyReportPayload>; agencyNotes?: string },
    ) =>
      post<{ month: string; shareToken: string; shareExpiresAt: string | null; isLocked: boolean }>(
        `/api/projects/${projectId}/monthly-reports/${encodeURIComponent(month)}/share`,
        body ?? {},
      ),
    revokeShare: (projectId: string, month: string) =>
      del<{ revoked: boolean; month: string }>(
        `/api/projects/${projectId}/monthly-reports/${encodeURIComponent(month)}/share`,
      ),
    downloadPdf: async (
      projectId: string,
      month: string,
      body?: { payload?: Partial<import("./api-types").MonthlyReportPayload>; agencyNotes?: string },
    ): Promise<Blob> => {
      const { blob } = await postPdf(
        `/api/projects/${encodeURIComponent(projectId)}/monthly-reports/${encodeURIComponent(month)}/pdf`,
        body ?? {},
      );
      return blob;
    },
    getPublicShared: async (token: string): Promise<import("./api-types").PublicSharedReportResponse> => {
      const res = await fetch(`${getApiBase()}/api/public/reports/${encodeURIComponent(token)}`, {
        method: "GET",
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({ message: "Shared report not found." }));
        throw new ApiError(res.status, data?.message || `Unable to load report (${res.status})`);
      }
      return res.json();
    },
  },

  voice: {
    createSession: async (projectId?: string) =>
      post<{ sessionId: string; createdAt: string }>('/api/voice/session', { projectId }),
    chat: async (payload: VoiceChatRequest) => post<VoiceAgentResult>('/api/voice/chat', payload),
  },

  // ── Auth
  async login(email: string, password: string) {
    const result = await post<{ success: boolean; expires_in?: number }>("/auth/login", { email, password });
    auth.markSignedIn();
    return result;
  },
  async register(data: { email: string; password: string; firstName?: string; lastName?: string }) {
    const result = await post<{ success: boolean; expires_in?: number }>("/auth/register", data);
    auth.markSignedIn();
    return result;
  },
  /** Trades the one-time code from the Google sign-in redirect for the session tokens. */
  async exchangeLoginCode(code: string) {
    const result = await post<{ success: boolean; expires_in?: number }>("/auth/exchange", { code });
    auth.markSignedIn();
    return result;
  },
  async completeGoogleRecovery(recoveryToken: string, password?: string) {
    const result = password === undefined
      ? await post<{ success: boolean; expires_in?: number }>("/auth/google/reclaim-account", { recoveryToken })
      : await post<{ success: boolean; expires_in?: number }>("/auth/google/link-with-password", { recoveryToken, password });
    auth.markSignedIn();
    return result;
  },
  getMe: () => get<UserProfile>('/auth/me'),
  logout: async () => {
    try {
      await post<{ success: boolean }>("/auth/logout").catch(() => {});
    } catch {
      // Ignore network errors on logout
    } finally {
      auth.clear();
    }
  },
  deleteAccount: async () => {
    try {
      return await del<{ success: boolean }>("/auth/account");
    } finally {
      auth.clear();
    }
  },


  // ── Local SEO
  searchLocalBusiness: (projectId: string, query: string) =>
    post<{ placeId: string; name: string; address: string; rating: number; userRatingsTotal: number; latitude?: number; longitude?: number }[]>(`/api/projects/${projectId}/local-seo/search`, { query }),
  connectLocalBusiness: (projectId: string, data: { businessName: string; address: string; rating: number; reviewCount: number; placeId?: string; latitude?: number; longitude?: number }) =>
    post<LocalSeoData>(`/api/projects/${projectId}/local-seo/connect`, data),
  getLocalSeo: (projectId: string) => get<LocalSeoData>(`/api/projects/${projectId}/local-seo`),
  analyzeGbp: (projectId: string) => post<GbpFixSuggestion[]>(`/api/projects/${projectId}/local-seo/gbp/analyze`, {}),
  getGbpProposals: (projectId: string) => get<GbpFixProposal[]>(`/api/projects/${projectId}/local-seo/gbp/proposals`),
  approveGbpFix: (projectId: string, proposalId: string) => post<{ success: boolean }>(`/api/projects/${projectId}/local-seo/gbp/fix/${proposalId}/approve`, {}),
  rejectGbpFix: (projectId: string, proposalId: string) => post<{ success: boolean }>(`/api/projects/${projectId}/local-seo/gbp/fix/${proposalId}/reject`, {}),
  runGeoGridScan: (projectId: string, body: GeoGridScanRequest) =>
    post<GeoGridScanResult>(`/api/projects/${projectId}/local-seo/geo-grid/run`, body),
  getGeoGridHistory: (projectId: string, keyword?: string) =>
    get<GeoGridRunSummary[]>(
      `/api/projects/${projectId}/local-seo/geo-grid/history${keyword ? `?keyword=${encodeURIComponent(keyword)}` : ''}`,
    ),
        draftReviewReply: (projectId: string, reviewId: string, tone?: string) => post<LocalReview>(`/api/projects/${projectId}/local-seo/reviews/${reviewId}/draft`, { tone }),
  publishReviewReply: (projectId: string, reviewId: string, replyText: string) => post<LocalReview>(`/api/projects/${projectId}/local-seo/reviews/${reviewId}/publish`, { replyText }),

    /**
   * Returns the URL to send the browser to. Not a redirect, because the caller
   * is an authenticated fetch rather than a navigation.
   */
  authorizeGoogleProvider: (projectId: string, provider: string, returnTo?: string) =>
    post<{ authorizationUrl: string }>(
      `/api/projects/${projectId}/integrations/google/${provider}/authorize${
        returnTo ? `?returnTo=${encodeURIComponent(returnTo)}` : ""
      }`,
      {},
    ),
  /** Commits the location the customer picked. `resourceId` is Google's resource name. */
  selectGoogleResource: (projectId: string, provider: string, resourceId: string, resourceName: string) =>
    post<{ id: string; status: string; selectedResourceId: string | null; selectedResourceName: string | null }>(
      `/api/projects/${projectId}/integrations/google/${provider}/select?resourceId=${encodeURIComponent(
        resourceId,
      )}&resourceName=${encodeURIComponent(resourceName)}`,
      {},
    ),
  disconnectGoogleProvider: (projectId: string, provider: string) =>
    del<{ disconnected: boolean; revoked: boolean }>(
      `/api/projects/${projectId}/integrations/google/${provider}`,
    ),


  /** Who Google Maps shows for a search, around this project's listing. Public Places data. */
  getPlacesCompetitors: (projectId: string, keyword: string, radiusKm?: number) =>
    post<PlacesCompetitorSearch>(`/api/projects/${projectId}/local-seo/places/competitors`, {
      keyword,
      radiusKm,
    }),
  getLocalProfileAudit: (projectId: string) =>
    get<LocalProfileAudit>(`/api/projects/${projectId}/local-seo/profile`),
  refreshLocalProfileAudit: (projectId: string) =>
    post<LocalProfileAudit>(`/api/projects/${projectId}/local-seo/profile/refresh`, {}),
  getLocalCitationsAudit: (projectId: string) =>
    get<LocalCitationsAudit>(`/api/projects/${projectId}/local-seo/citations`),
  generateLocalCopilotPack: (projectId: string, forceRefresh = false) =>
    post<LocalCopilotPack>(`/api/projects/${projectId}/local-seo/copilot`, { forceRefresh }),
  getGeoGridRun: (projectId: string, runId: string) =>
    get<GeoGridScanResult>(`/api/projects/${projectId}/local-seo/geo-grid/run/${encodeURIComponent(runId)}`),


                  
          
    
  // ── Competitor SEO detail
  /** Spends Sarvam tokens, so only on request. The facts come back even if the analysis fails. */
  /** The measured half of the competitor report: what each rival has that you do not. No model call. */
  getBusinessProfile: (projectId: string) =>
    get<import("./api-types").BusinessProfileRecord | null>(`/api/projects/${projectId}/business-profile`),
  updateBusinessProfile: (projectId: string, body: import("./api-types").UpdateBusinessProfileInput) =>
    patch<import("./api-types").BusinessProfileRecord>(`/api/projects/${projectId}/business-profile`, body),
  refreshBusinessProfile: (projectId: string) =>
    post<import("./api-types").BusinessProfileRecord | null>(`/api/projects/${projectId}/business-profile/refresh`, {}),

  getRivalAdvantages: (projectId: string, scope: import("./api-types").CompetitorComparisonScope = "in_scope") =>
    get<CompetitorIntelReport["facts"]>(`/api/projects/${projectId}/action-engine/rival-advantages?scope=${scope}`),

  generateCompetitorIntelReport: (projectId: string, scope: import("./api-types").CompetitorComparisonScope = "in_scope") =>
    post<CompetitorIntelReport>(`/api/projects/${projectId}/action-engine/competitor-report?scope=${scope}`, {}),
  downloadCompetitorReportPdf: (projectId: string) =>
    postPdf(`/api/projects/${encodeURIComponent(projectId)}/action-engine/competitor-report/pdf`, {}),
    // ── Organizations & projects
  listOrganizations: () =>
    get<{ id: string; name: string; slug: string; subscriptionTier?: string | null; planClaimLocked?: boolean }[]>("/organizations"),
  claimFreeSubscription: (orgId: string, tier: "founder_free" | "starter") =>
    post<{ organizationId: string; subscriptionTier: string; planClaimLocked: boolean }>(
      `/organizations/${encodeURIComponent(orgId)}/subscription/claim`,
      { tier },
    ),
  createOrganization: (name: string, slug: string) => post<{ id: string; name: string; slug: string }>("/organizations", { name, slug }),
  listProjects: (orgId: string) => get<{ id: string; name: string }[]>(`/projects/org/${orgId}`),
  listMembers: (orgId: string) => get<OrgMember[]>(`/organizations/${orgId}/members`),
  addMember: (orgId: string, email: string, role: Role = "MEMBER") =>
    post<OrgMember>(`/organizations/${orgId}/members`, { email, role }),
  updateMemberRole: (orgId: string, memberId: string, role: Role) =>
    request<OrgMember>(`/organizations/${orgId}/members/${memberId}`, { method: "PATCH", body: JSON.stringify({ role }) }),
  removeMember: (orgId: string, memberId: string) =>
    request<{ success: boolean }>(`/organizations/${orgId}/members/${memberId}`, { method: "DELETE" }),
  getWhiteLabel: (orgId: string) => get<WhiteLabelSettings>(`/organizations/${orgId}/white-label`),
  updateWhiteLabel: (orgId: string, data: UpdateWhiteLabelInput) =>
    request<WhiteLabelSettings>(`/organizations/${orgId}/white-label`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),
  createProject: (name: string, organizationId: string) =>
    post<{ id: string; name: string }>("/projects", { name, organizationId }),
  deleteProject: (projectId: string) => del<{ success: boolean }>(`/projects/${projectId}`),

  // ── Agency portfolio
  getPortfolio: (orgId: string, days = 28) =>
    get<PortfolioResponse>(`/api/organizations/${orgId}/portfolio?days=${days}`),
  bulkDeliverPortfolioReports: (orgId: string, body?: { month?: string; expiresInDays?: number }) =>
    post<import("./api-types").BulkDeliverReportsResponse>(
      `/api/organizations/${orgId}/portfolio/bulk-deliver`,
      body ?? {},
    ),
  
  // ── Tokens
  /** Operators only: gives (positive) or takes back (negative) bonus tokens. */
  adjustTokens: (orgId: string, amount: number, note?: string) =>
    post<unknown>(`/api/admin/organizations/${orgId}/tokens/adjust`, { amount, note }),
  getAdminOrgTokens: (orgId: string, limit = 50) =>
    get<import("./api-types").AdminTenantTokensOverview>(
      `/api/admin/organizations/${orgId}/tokens?limit=${limit}`,
    ),
  setAdminOrgTokenAllowance: (orgId: string, monthlyAllowance: number | null) =>
    put<unknown>(`/api/admin/organizations/${orgId}/tokens/allowance`, { monthlyAllowance }),
  getTokens: (orgId: string) => get<TokensOverview>(`/api/organizations/${orgId}/tokens`),
  getTokenTransactions: (orgId: string, options: { cursor?: string; limit?: number } = {}) => {
    const query = new URLSearchParams();
    if (options.limit) query.set("limit", String(options.limit));
    if (options.cursor) query.set("cursor", options.cursor);
    const suffix = query.toString();
    return get<TokenTransactionPage>(`/api/organizations/${orgId}/tokens/transactions${suffix ? `?${suffix}` : ""}`);
  },

  // ── Websites & crawls
  registerWebsite: (url: string, domain: string, projectId?: string) =>
    post<{ id: string; domain: string; verificationToken: string; instructions: string }>("/api/websites", {
      url,
      domain,
      projectId,
    }),
  verifyWebsite: (websiteId: string) =>
    post<{ success: boolean; isVerified: boolean; message: string }>(`/api/websites/${encodeURIComponent(websiteId)}/verify`, {}),
    startCrawl: (params: { websiteId?: string; domain?: string; maxDepth?: number; maxConcurrency?: number; useSitemap?: boolean }) =>
    post<{ success: boolean; jobId: string }>("/api/crawls/start", params),
    cancelCrawl: (jobId: string) => post<{ success: boolean; cancelled: boolean }>(`/api/crawls/${jobId}/cancel`, {}),
    getLatestCrawl: (domain: string) => get<CrawlJob | null>(`/api/websites/${domain}/latest-crawl`),
  getCrawlHistory: (domain: string, limit?: number) =>
    get<CrawlHistoryPoint[]>(
      `/api/websites/${domain}/crawl-history${limit ? `?limit=${limit}` : ""}`,
    ),
  getCrawlIssues: (
    jobId: string,
    params?: {
      severity?: string;
      category?: string;
      confidence?: string;
      search?: string;
      page?: number;
      limit?: number;
    },
  ) => {
    const query = new URLSearchParams();
    if (params?.severity) query.set("severity", params.severity);
    if (params?.category) query.set("category", params.category);
    if (params?.confidence) query.set("confidence", params.confidence);
    if (params?.search) query.set("search", params.search);
    if (params?.page) query.set("page", String(params.page));
    if (params?.limit) query.set("limit", String(params.limit));
    const suffix = query.toString() ? `?${query}` : "";
    return get<{
      data: CrawlIssue[];
      meta: {
        total: number;
        page: number;
        limit: number;
        totalPages: number;
        totalFindings: number;
        uniqueOpenIssues: number;
        resolvedIssues: number;
        healthScore?: number | null;
        countsBySeverity: Record<string, number>;
        countsByCategory: Record<string, number>;
        countsByConfidence: Record<string, number>;
        qualityDiagnostics?: CrawlQualityDiagnostics | null;
      };
    }>(`/api/crawls/${jobId}/issues${suffix}`);
  },
  getCrawlPages: (jobId: string, params?: { page?: number; limit?: number }) => {
    const query = new URLSearchParams();
    if (params?.page) query.set("page", String(params.page));
    if (params?.limit) query.set("limit", String(params.limit));
    const suffix = query.toString() ? `?${query}` : "";
    return get<{ data: CrawlPage[]; meta: { total: number; page: number; totalPages: number } }>(
      `/api/crawls/${jobId}/pages${suffix}`,
    );
  },
  getPageXray: (jobId: string, pageId: string) =>
    get<PageXrayResponse>(`/api/crawl/${jobId}/pages/${pageId}/xray`),
  getCrawlAiReadiness: (jobId: string) =>
    get<AiReadinessResponse>(`/api/crawl/${jobId}/ai-readiness`),
  
        
  // ── AI visibility
  getAiVisibilityWorkspace: (projectId: string) =>
    get<AiVisibilityWorkspaceResponse>(`/api/projects/${projectId}/ai-visibility/workspace`),
  getVisibility: (projectId: string, days = 28) =>
    get<VisibilityReport>(`/api/projects/${projectId}/ai-visibility?days=${days}`),
  getAiVisibilitySettings: (projectId: string) =>
    get<AiVisibilitySettings>(`/api/projects/${projectId}/ai-visibility/settings`),
  updateAiVisibilitySettings: (
    projectId: string,
    settings: {
      targetCountry?: string;
      targetCity?: string | null;
      targetLanguages?: string[];
      enabledModels?: string[];
      useOpenRouter?: boolean;
    },
  ) =>
    patch<AiVisibilitySettings>(`/api/projects/${projectId}/ai-visibility/settings`, settings),
  listTrackedPrompts: (projectId: string) =>
    get<TrackedPromptRow[]>(`/api/projects/${projectId}/ai-visibility/prompts`),
  getSuggestedPromptsFromGsc: (projectId: string) =>
    get<GscPromptSuggestionsResponse>(`/api/projects/${projectId}/ai-visibility/suggested-prompts-from-gsc`),
  addPromptsFromSuggestions: (
    projectId: string,
    prompts: { text: string; category?: string; journeyStage?: string; sourceQuery?: string }[],
  ) =>
    post<{ added: number; prompts: TrackedPromptRow[] }>(`/api/projects/${projectId}/ai-visibility/prompts/from-suggestions`, { prompts }),
  addTrackedPrompts: (projectId: string, prompts: { text: string; cluster?: string; sourceQuery?: string }[]) =>
    post(`/api/projects/${projectId}/ai-visibility/prompts`, { prompts }),
  getQuestionAnalysis: (projectId: string) =>
    get<QuestionAnalysisReport>(`/api/projects/${projectId}/ai-visibility/questions`),
  getQuestionSuggestions: (projectId: string) =>
    get<{
      suggestions: QuestionSuggestion[];
      basedOn: { ownPages: number; rivalPages: number; contentGaps: number };
    }>(`/api/projects/${projectId}/ai-visibility/questions/suggestions`),
  getVisibilityInsights: (projectId: string, question?: string) =>
    question
      ? post<VisibilityInsights>(`/api/projects/${projectId}/ai-visibility/insights`, { question })
      : get<VisibilityInsights>(`/api/projects/${projectId}/ai-visibility/insights`),
  downloadAiVisibilityPdf: (projectId: string) =>
    postPdf(`/api/projects/${encodeURIComponent(projectId)}/ai-visibility/insights/pdf`, {}),
  getAiVisibilityUnified: (projectId: string) =>
    get<AvUnifiedIntelligence>(`/api/projects/${projectId}/ai-visibility/unified`),
  getAiVisibilityCitations: (projectId: string) =>
    get<{ totalCitations: number; citationsByDomain: { domain: string; count: number; ownCited: boolean }[] }>(
      `/api/projects/${projectId}/ai-visibility/citations`,
    ),
  getAiVisibilityRootCause: (projectId: string) =>
    get<{ rivalsWinning: { brand: string; wins: number }[]; missedPrompts: { prompt: string; category: string; winner: string }[] }>(
      `/api/projects/${projectId}/ai-visibility/root-cause`,
    ),
  getAiVisibilityActions: (projectId: string) =>
    get<AvAction[]>(`/api/projects/${projectId}/ai-visibility/actions`),
  generateAiVisibilityPrompts: (projectId: string, overwrite = false) =>
    post<{ count: number }>(`/api/projects/${projectId}/ai-visibility/prompts/generate`, { overwrite }),
  updateTrackedPrompt: (
    projectId: string,
    promptId: string,
    updates: { isActive?: boolean; text?: string; category?: string },
  ) => patch(`/api/projects/${projectId}/ai-visibility/prompts/${promptId}`, updates),
  deleteTrackedPrompt: (projectId: string, promptId: string) =>
    del(`/api/projects/${projectId}/ai-visibility/prompts/${promptId}`),
  /**
   * Returns the stored CompetitorDomain row, not the enriched shape
   * `listCompetitors` builds — the scores and crawl state on that one are
   * derived later, so only the record's own columns are typed here.
   */
  addCompetitor: (projectId: string, domain: string, label?: string) =>
    post<Pick<TrackedCompetitor, "id" | "domain" | "label" | "name">>(
      `/api/projects/${projectId}/ai-visibility/competitors`,
      { domain, label },
    ),
    /**
   * Crawls or re-crawls the competitor's public website so their page coverage can be
   * compared with yours. Returns once the crawl is queued, not once it is
   * done — a few hundred pages at one request per second takes minutes.
   */
  crawlCompetitorSite: async (projectId: string, competitorId: string, options?: { force?: boolean }) => {
    // Starting a crawl is idempotent by default. Cancellation is reserved for
    // an explicit user-requested re-crawl.
    const payload = options ?? { force: false };
    try {
      return await post<{ jobId: string; websiteId: string; domain: string; pageLimit: number; alreadyRunning?: boolean }>(
        `/api/projects/${projectId}/content-intelligence/competitors/${competitorId}/crawl`,
        payload,
      );
    } catch (error) {
      // Fall back only when this deployment does not expose the primary route.
      // A timeout or server error may mean the first POST already queued work;
      // retrying a forced request could cancel that crawl and start another.
      if (!(error instanceof ApiError) || ![404, 405].includes(error.status)) throw error;
      return await post<{ jobId: string; websiteId: string; domain: string; pageLimit: number; alreadyRunning?: boolean }>(
        `/api/projects/${projectId}/ai-visibility/competitors/${competitorId}/crawl`,
        payload,
      );
    }
  },
  cancelCompetitorSite: (projectId: string, competitorId: string) =>
    post<{ cancelled: boolean }>(
      `/api/projects/${projectId}/content-intelligence/competitors/${competitorId}/cancel-crawl`,
      {},
    ),
  
  
  
  
  
  listCompetitorPages: (projectId: string, competitorId: string, pageType?: string) =>
    get<Array<{ url: string; title: string | null; metaDescription: string | null; h1: string[]; h2?: string[]; pageType: string; wordCount: number; statusCode: number; responseTimeMs: number }>>(
      `/api/projects/${projectId}/content-intelligence/competitors/${competitorId}/pages${pageType ? `?pageType=${encodeURIComponent(pageType)}` : ""}`,
    ),

  // ── Reigel Intelligence ──────────────────────────────────────────────────
  growthIntelligence: (projectId: string, days: number) =>
    get<GrowthIntelligenceReport>(`/api/projects/${projectId}/intelligence?days=${days}`),

        
  // ── Google connections ───────────────────────────────────────────────────
  googleConnections: (projectId: string) =>
    get<GoogleConnectionStatus>(`/api/projects/${projectId}/integrations/google`),
  googleAuthorizeUrl: (projectId: string, provider: string, returnTo?: string) =>
    post<{ authorizationUrl: string }>(
      `/api/projects/${projectId}/integrations/google/${provider}/authorize${returnTo ? `?returnTo=${encodeURIComponent(returnTo)}` : ""}`,
      {},
    ),
  googleSelectResource: (projectId: string, provider: string, resourceId: string, resourceName: string) =>
    post(
      `/api/projects/${projectId}/integrations/google/${provider}/select?resourceId=${encodeURIComponent(resourceId)}&resourceName=${encodeURIComponent(resourceName)}`,
      {},
    ),
  googleDisconnect: (projectId: string, provider: string) =>
    request<{ disconnected: boolean; revoked?: boolean }>(
      `/api/projects/${projectId}/integrations/google/${provider}`,
      { method: "DELETE" },
    ),

  // ── Search Console ───────────────────────────────────────────────────────
  // ── Competitor-to-Action Engine ────────────────────────────────────────────
  //
  // Every response here is either real stored evidence or an explicit
  // needs-data state. Nothing is estimated client-side.

  
  
  
  
  
  
  actionEngineCompetitors: (projectId: string) =>
    get<TrackedCompetitorList>(`/api/projects/${projectId}/action-engine/competitors`),

  
  
  
  
  
  
  
  
  
  
  simulateGeo: (projectId: string, body: SimulateGeoBody) =>
    post<GeoSimulationResult>(`/api/projects/${projectId}/ai-visibility/simulate`, body),

  
  
  getProgrammaticMatrix: (projectId: string, competitorId?: string) =>
    get<ProgrammaticMatrixResponse>(
      `/api/projects/${projectId}/action-engine/programmatic-matrix${competitorId ? `?competitorId=${encodeURIComponent(competitorId)}` : ""}`,
    ),

  getRivalMoves: (projectId: string) =>
    get<RivalMovesResponse>(`/api/projects/${projectId}/action-engine/rival-moves`),

  

  gscProperties: (projectId: string) =>
    get<{
      properties: { propertyId: string; kind: "DOMAIN" | "URL_PREFIX"; permissionLevel?: string }[];
      /** Why the list is empty, when it is — the causes need opposite fixes. */
      diagnostics: { returnedByGoogle: number; excludedAsUnverified: number; googleAccountHasAnyProperty: boolean };
    }>(`/api/projects/${projectId}/search-console/properties`),
  gscSync: (projectId: string, days?: number) =>
    post<{ status: string; rowsWritten: number; failedGrains: string[] }>(
      `/api/projects/${projectId}/search-console/sync${days ? `?days=${days}` : ""}`,
      {},
    ),
    gscSummary: (projectId: string, days: number) =>
    get<GscSummary | null>(`/api/projects/${projectId}/search-console/summary?days=${days}`),
  gscTimeseries: (projectId: string, days: number) =>
    get<GscPoint[]>(`/api/projects/${projectId}/search-console/timeseries?days=${days}`),
  chatWithProject: (projectId: string, body: { question: string }) =>
    post<{ answer: string }>(`/api/projects/${projectId}/chat`, body),
  runDiagnosis: (
    projectId: string,
    body: {
      question: string;
      rangeDays?: 7 | 28 | 90;
      history?: Array<{ role: "user" | "assistant"; text: string }>;
      context?: {
        currentRoute?: string;
        activePageUrl?: string;
        activeTab?: string;
        activeEntity?: string;
      };
    },
  ) =>
    post<WorkspaceDiagnosisResponse>(`/api/projects/${projectId}/diagnosis`, body),
  gscQueries: (projectId: string, days: number, limit = 50) =>
    get<GscRow[]>(`/api/projects/${projectId}/search-console/queries?days=${days}&limit=${limit}`),
  gscPages: (projectId: string, days: number, limit = 50) =>
    get<GscRow[]>(`/api/projects/${projectId}/search-console/pages?days=${days}&limit=${limit}`),
      /** Plans saved from every "Save as a plan" button, kept on the server. See staging-engine.ts. */
  savedPlans: {
    list: (projectId: string) => get<StagedFixItem[]>(`/api/projects/${projectId}/saved-plans`),
    save: (projectId: string, plan: StagedFixItem) => post<StagedFixItem>(`/api/projects/${projectId}/saved-plans`, planBody(plan)),
    remove: (projectId: string, id: string) =>
      del<{ removed: boolean }>(`/api/projects/${projectId}/saved-plans/${encodeURIComponent(id)}`),
  },
  /**
   * What Google itself shows and records: index status, live results and
   * rankings, competitor keywords, and search results around a change.
   */
  searchIntelligence: {
    status: (projectId: string) => get<SearchIntelligenceStatus>(`/api/projects/${projectId}/search-intelligence/status`),
    setMarket: (projectId: string, body: { country?: string | null; language?: string }) =>
      put<SearchMarket>(`/api/projects/${projectId}/search-intelligence/market`, body),
    indexStatus: (projectId: string) => get<IndexStatusReport>(`/api/projects/${projectId}/search-intelligence/index-status`),
    crawlerVsGooglebot: (projectId: string) =>
      get<import("./api-types").CrawlerVsGooglebotReport>(`/api/projects/${projectId}/search-intelligence/crawler-vs-googlebot`),
    inspect: (projectId: string, body: { urls?: string[]; limit?: number; includeBlocked?: boolean } = {}) =>
      post<InspectOutcome>(`/api/projects/${projectId}/search-intelligence/index-status/inspect`, body),
    diagnose: (projectId: string, body: { keyword: string; pageUrl?: string }) =>
      post<KeywordDiagnosis>(`/api/projects/${projectId}/search-intelligence/diagnose`, body),
    diagnoses: (projectId: string) => get<DiagnosisSummary[]>(`/api/projects/${projectId}/search-intelligence/diagnoses`),
    diagnosis: (projectId: string, id: string) =>
      get<KeywordDiagnosis>(`/api/projects/${projectId}/search-intelligence/diagnoses/${encodeURIComponent(id)}`),
    searchRankings: (projectId: string, days: number) =>
      get<SearchRankingsReport>(`/api/projects/${projectId}/search-intelligence/search-rankings?days=${days}`),
    rankings: (projectId: string) => get<RankingsReport>(`/api/projects/${projectId}/search-intelligence/rankings`),
    keywordIdeas: (projectId: string, options: { city?: string; force?: boolean } = {}) => {
      const qs = new URLSearchParams({
        ...(options.city ? { city: options.city } : {}),
        ...(options.force ? { force: "true" } : {}),
      });
      return get<KeywordIdeasReport>(`/api/projects/${projectId}/search-intelligence/keyword-ideas${qs.size ? `?${qs.toString()}` : ""}`);
    },
    presenceCheck: (projectId: string, body: { keywords: string[]; city?: string }) =>
      post<PresenceReport>(`/api/projects/${projectId}/search-intelligence/presence-check`, body),
    track: (projectId: string, keywords: string[], source: "USER" | "COMPETITOR_GAP" | "SUGGESTED" = "USER") =>
      post<{ added: number; skipped: number }>(`/api/projects/${projectId}/search-intelligence/rankings/keywords`, { keywords, source }),
    untrack: (projectId: string, id: string) =>
      del<{ removed: boolean }>(`/api/projects/${projectId}/search-intelligence/rankings/keywords/${encodeURIComponent(id)}`),
    checkRankings: (projectId: string) =>
      post<{ checked: number; failed: string[] }>(`/api/projects/${projectId}/search-intelligence/rankings/check`, {}),
    keywordGaps: (projectId: string, scope: "in_scope" | "all" = "in_scope") =>
      get<KeywordGapsReport>(`/api/projects/${projectId}/search-intelligence/keyword-gaps?scope=${scope}`),
    refreshKeywordGaps: (projectId: string, body: { competitorDomain?: string; force?: boolean } = {}) =>
      post<KeywordGapsReport>(`/api/projects/${projectId}/search-intelligence/keyword-gaps/refresh`, body),
    changes: (projectId: string) => get<ChangeLedger>(`/api/projects/${projectId}/search-intelligence/changes`),
    changeImpact: (projectId: string, url: string, changedAt: string, days?: number) => {
      const qs = new URLSearchParams({ url, changedAt, ...(days ? { days: String(days) } : {}) });
      return get<ChangeImpact>(`/api/projects/${projectId}/search-intelligence/change-impact?${qs.toString()}`);
    },
    changeRisk: (projectId: string, body: { url: string; change: ChangeKind; target?: string }) =>
      post<ChangeRiskReport>(`/api/projects/${projectId}/search-intelligence/change-risk`, body),
  },
    gscStrikingDistance: (projectId: string, days: number) =>
    get<GscStrikingDistanceRow[]>(`/api/projects/${projectId}/search-console/striking-distance?days=${days}`),
  gscCtrOpportunities: (projectId: string, days: number) =>
    get<GscCtrOpportunity[]>(`/api/projects/${projectId}/search-console/ctr-opportunities?days=${days}`),
  gscDeclining: (projectId: string, days: number) =>
    get<GscDecliningRow[]>(`/api/projects/${projectId}/search-console/declining?days=${days}`),

  // ── Growth opportunities ─────────────────────────────────────────────────
  opportunities: (projectId: string, filters: { category?: string; status?: string } = {}) => {
    const params = new URLSearchParams();
    if (filters.category) params.set("category", filters.category);
    if (filters.status) params.set("status", filters.status);
    const qs = params.toString();
    return get<OpportunityList>(`/api/projects/${projectId}/opportunities${qs ? `?${qs}` : ""}`);
  },
  detectOpportunities: (projectId: string) =>
    post<{ detected: number; failedDetectors: string[] }>(`/api/projects/${projectId}/opportunities/detect`, {}),
  
  // ── Analytics (GA4) ──────────────────────────────────────────────────────
  ga4Properties: (projectId: string) =>
    get<{ propertyId: string; displayName: string; accountName: string }[]>(
      `/api/projects/${projectId}/analytics/properties`,
    ),
  ga4Sync: (projectId: string, days?: number) =>
    post<{ status: string; rowsWritten: number }>(
      `/api/projects/${projectId}/analytics/sync${days ? `?days=${days}` : ""}`,
      {},
    ),
  /** Cached exact GA4 report for one workspace and window. */
  ga4Report: (projectId: string, range: Ga4RangeKey) =>
    get<Ga4Report>(`/api/projects/${projectId}/analytics/report?range=${range}`),
  aiReferrals: (projectId: string, range: Ga4RangeKey = "28d") =>
    get<AiReferralsReport>(`/api/projects/${projectId}/analytics/ai-referrals?range=${range}`),
  ga4Realtime: (projectId: string) =>
    get<{
      state: "READY" | "NOT_CONNECTED" | "NEEDS_SELECTION" | "NEEDS_REAUTH";
      message: string | null;
      propertyName: string | null;
      data: { activeUsers: number; countries: { country: string; activeUsers: number }[]; windowMinutes: 30; fetchedAt: string } | null;
    }>(`/api/projects/${projectId}/analytics/realtime`),
  ga4Summary: (projectId: string, days: number) =>
    get<Ga4Summary | null>(`/api/projects/${projectId}/analytics/summary?days=${days}`),
  ga4Timeseries: (projectId: string, days: number) =>
    get<Ga4Point[]>(`/api/projects/${projectId}/analytics/timeseries?days=${days}`),
  /** Organic clicks joined to sessions and conversions, per page. */
  // ── Google section ───────────────────────────────────────────────────────
  googleOverview: (projectId: string, days: number) =>
    get<GoogleOverview>(`/api/projects/${projectId}/google/overview?days=${days}`),
  googlePages: (projectId: string, days: number, segment?: string) =>
    get<GooglePages>(
      `/api/projects/${projectId}/google/pages?days=${days}${segment ? `&segment=${encodeURIComponent(segment)}` : ""}`,
    ),
  googleKeywords: (projectId: string, days: number) =>
    get<GoogleKeywordMovement | null>(`/api/projects/${projectId}/google/keywords?days=${days}`),
  googleBreakdown: (projectId: string, days: number, dimension: "country" | "device") =>
    get<GoogleBreakdown>(`/api/projects/${projectId}/google/breakdown?days=${days}&dimension=${dimension}`),
  googleAlerts: (projectId: string, days: number) =>
    get<GoogleAlertsReport>(`/api/projects/${projectId}/google/alerts?days=${days}`),
  generateGoogleReport: (projectId: string, days: number, targetCities?: string[]) =>
    post<GoogleReport>(`/api/projects/${projectId}/google/report?days=${days}`, targetCities?.length ? { targetCities } : {}),
  getLatestGoogleReport: (projectId: string) => get<GoogleReport | null>(`/api/projects/${projectId}/google/report/latest`),
  downloadGoogleReportPdf: (
    projectId: string,
    days: number,
    targetCities?: string[],
  ): Promise<{ blob: Blob; filename: string | null }> =>
    postPdf(
      `/api/projects/${encodeURIComponent(projectId)}/google/report/pdf?days=${days}`,
      targetCities?.length ? { targetCities } : {},
    ),
  googlePage: (projectId: string, days: number, url: string) =>
    get<GooglePageDetail>(`/api/projects/${projectId}/google/page?days=${days}&url=${encodeURIComponent(url)}`),
  ga4PageValue: (projectId: string, days: number) =>
    get<PageValue>(`/api/projects/${projectId}/analytics/page-value?days=${days}`),

  executiveSummary: (projectId: string, days = 28) =>
    get<ExecutiveSummary>(`/api/projects/${projectId}/opportunities/executive-summary?days=${days}`),

  issueCounts: (projectId: string, days = 28) =>
    get<IssueCounts>(`/api/projects/${projectId}/issues/counts?days=${days}`),

  issueGroups: (projectId: string, filters: IssueGroupFilters = {}, days = 28) => {
    const qs = new URLSearchParams({ status: "OPEN", days: String(days) });
    if (filters.severity) qs.set("severity", filters.severity);
    if (filters.limit) qs.set("limit", String(filters.limit));
    return get<IssueGroupList>(`/api/projects/${projectId}/issues/groups?${qs}`);
  },

  findings: (
    projectId: string,
    filters: {
      status?: string;
      lifecycle?: string;
      source?: string;
      fixClass?: string;
      category?: string;
      limit?: number;
      cursor?: string;
    } = {},
  ) => {
    const qs = new URLSearchParams();
    if (filters.status) qs.set("status", filters.status);
    if (filters.lifecycle) qs.set("lifecycle", filters.lifecycle);
    if (filters.source) qs.set("source", filters.source);
    if (filters.fixClass) qs.set("fixClass", filters.fixClass);
    if (filters.category) qs.set("category", filters.category);
    if (filters.limit) qs.set("limit", String(filters.limit));
    if (filters.cursor) qs.set("cursor", filters.cursor);
    return get<FindingListResponse>(`/api/projects/${projectId}/findings?${qs}`);
  },

  syncFindings: (projectId: string) =>
    post<{ created: number; updated: number; resolved: number; warnings?: string[] }>(
      `/api/projects/${projectId}/findings/sync`,
      {},
    ),

  
  transitionFinding: (
    projectId: string,
    id: string,
    body: { to: string; reason?: string; snoozeUntil?: string },
  ) =>
    post<GrowthOpportunity>(
      `/api/projects/${projectId}/findings/${id}/transition`,
      body,
    ),

  verifyManualFinding: (
    projectId: string,
    id: string,
    body: { url?: string; note?: string },
  ) =>
    post<import("./api-types").ManualVerificationResult>(
      `/api/projects/${projectId}/findings/${id}/verify-manual`,
      body,
    ),

  
  /** Tracked competitors, whether or not any prompt has cited them yet. */
  discoverCompetitors: (projectId: string) =>
    post<CompetitorSuggestions>(`/api/projects/${projectId}/market-research/auto-identify-competitors`, {}),
  addSelectedCompetitors: (projectId: string, competitors: CompetitorSuggestion[]) =>
    post<{ success: boolean; count: number }>(`/api/projects/${projectId}/market-research/add-selected-competitors`, {
      competitors: competitors.map(({ domain, name, industry, description, location }) => ({ domain, name, industry, description, location })),
    }),
  listCompetitors: (projectId: string) =>
    get<TrackedCompetitor[]>(`/api/projects/${projectId}/ai-visibility/competitors`),
  /** Your website and each competitor's: read status, pages, kinds of pages, health and rating. */
  competitorWebsites: (projectId: string) =>
    get<{ sites: CompetitorWebsite[] }>(`/api/projects/${projectId}/ai-visibility/competitors/websites`),
  removeCompetitor: async (projectId: string, competitorId: string) => {
    try {
      return await request<{ removed: number }>(`/api/projects/${projectId}/ai-visibility/competitors/${competitorId}`, {
        method: "DELETE",
      });
    } catch {
      return await request<{ removed: string }>(`/api/projects/${projectId}/action-engine/competitors/${competitorId}`, {
        method: "DELETE",
      });
    }
  },
  runVisibilitySweep: (projectId: string) =>
    post<{ checksRun: number; checksFailed: number; citations: number; skippedAssistants: string[] }>(
      `/api/projects/${projectId}/ai-visibility/sweep`,
      {},
    ),
  
        
    
  
  
  
  
  
  // ── Autonomous engineer: repository + content pipeline
  getRepository: (projectId: string) => get<SiteRepository | null>(`/api/projects/${projectId}/automation/repository`),
  connectRepository: (
    projectId: string,
    body: { owner: string; name: string; accessToken: string; defaultBranch?: string; framework?: string; contentDir?: string; autoMerge?: boolean },
  ) => post<SiteRepository>(`/api/projects/${projectId}/automation/repository`, body),
  disconnectRepository: (projectId: string) =>
    del<{ disconnected: boolean }>(`/api/projects/${projectId}/automation/repository`).catch(() =>
      post<{ disconnected: boolean }>(`/api/projects/${projectId}/automation/repository/disconnect`, {}),
    ),
  createContentPiece: (
    projectId: string,
    body: { title: string; targetQuery?: string; format?: string; rationale?: string },
  ) => post<ContentPiece>(`/api/projects/${projectId}/automation/content/custom`, body),
  draftContent: (projectId: string, pieceId: string) =>
    post<ContentPiece>(`/api/projects/${projectId}/automation/content/${pieceId}/draft`, {}),
  runFixes: (projectId: string, issueIds?: string[]) =>
    post<AutomationRun>(`/api/projects/${projectId}/automation/runs/fixes`, issueIds ? { issueIds } : {}),
  /** Starts the engineer on a plain-words instruction. Returns at once with the run (RUNNING); poll the runs. */
  runEngineer: (projectId: string, instruction: string, savedTaskIds?: string[]) =>
    post<AutomationRun>(`/api/projects/${projectId}/automation/runs/engineer`, { instruction, savedTaskIds }),
  /** Starts a run using findings loaded by the backend within this project. */
  runPlanFixes: async (
    projectId: string,
    body?: { findingIds?: string[]; sourceModule?: string },
  ) => {
    return post<AutomationRun>(`/api/projects/${projectId}/automation/runs/plan-fixes`, body ?? {});
  },
  listAutomationRuns: async (projectId: string) => {
    const runs = await get<AutomationRun[]>(`/api/projects/${projectId}/automation/runs`);
    if (typeof window === "undefined") return runs;
    try {
      const raw = window.localStorage.getItem(`growthx.dismissedRuns.${projectId}`);
      const dismissedIds: string[] = raw ? JSON.parse(raw) : [];
      if (dismissedIds.length === 0) return runs;
      const set = new Set(dismissedIds);
      return runs.filter((r) => !set.has(r.id));
    } catch {
      return runs;
    }
  },
  dismissAutomationRun: async (projectId: string, runId: string) => {
    if (typeof window !== "undefined") {
      try {
        const key = `growthx.dismissedRuns.${projectId}`;
        const existing: string[] = JSON.parse(window.localStorage.getItem(key) || "[]");
        if (!existing.includes(runId)) {
          window.localStorage.setItem(key, JSON.stringify([...existing, runId]));
        }
      } catch {
        // ignore storage errors
      }
    }
    return post<{ dismissed: boolean; runId: string }>(
      `/api/projects/${projectId}/automation/runs/${runId}/dismiss`,
      {},
    ).catch(() => ({ dismissed: true, runId }));
  },
  dismissFailedAutomationRuns: async (projectId: string, runIds: string[]) => {
    if (typeof window !== "undefined") {
      try {
        const key = `growthx.dismissedRuns.${projectId}`;
        const existing: string[] = JSON.parse(window.localStorage.getItem(key) || "[]");
        const merged = Array.from(new Set([...existing, ...runIds]));
        window.localStorage.setItem(key, JSON.stringify(merged));
      } catch {
        // ignore storage errors
      }
    }
    return post<{ dismissedCount: number }>(
      `/api/projects/${projectId}/automation/runs/dismiss-failed`,
      {},
    ).catch(() => ({ dismissedCount: runIds.length }));
  },
  listFixChanges: (projectId: string) => get<import('./api-types').FixChangeReport[]>(`/api/projects/${projectId}/automation/changes`),

  // ── Fix Engine 2.0: Proof of Impact
  getProofOfImpactOverview: (projectId: string) =>
    get<import('./api-types').FixEngineOverviewData>(`/api/projects/${projectId}/automation/impact/overview`),
  getFixImpactHistory: (projectId: string) =>
    get<import('./api-types').FixHistoryItem[]>(`/api/projects/${projectId}/automation/impact/history`),
  getFixImpactDetail: (projectId: string, runId: string) =>
    get<import('./api-types').FixDetailData>(`/api/projects/${projectId}/automation/impact/fixes/${runId}`),
  verifyFixDeployment: (projectId: string, runId: string) =>
    post<{
      success: boolean;
      verificationStatus: "VERIFIED" | "PENDING_DEPLOYMENT" | "UNSUPPORTED" | "NOT_CHECKED";
      liveValue?: string | null;
      verifiedAt?: string;
      mergedAt?: string;
      results?: Array<{ url: string; field: string; verificationStatus: string; liveValue: string | null; message: string }>;
      message?: string;
    }>(
      `/api/projects/${projectId}/automation/impact/fixes/${runId}/verify`,
      {},
    ),
  rollbackAutomationRun: (projectId: string, runId: string) =>
    post<{
      success: boolean;
      mode: "GITHUB" | "CMS";
      action: string;
      revertPullRequestUrl?: string;
      message: string;
    }>(`/api/projects/${projectId}/automation/runs/${runId}/rollback`, {}),
  getFixImpactLedger: async (projectId: string) =>
    get<import('./api-types').FixLedgerEntry[]>(
      `/api/projects/${projectId}/automation/impact/ledger`,
    ).catch(() => [] as import('./api-types').FixLedgerEntry[]),
  getFixProofCards: async (projectId: string) =>
    get<import('./api-types').ProofOfImpactCard[]>(
      `/api/projects/${projectId}/automation/impact/proof-cards`,
    ).catch(() => [] as import('./api-types').ProofOfImpactCard[]),
  triggerImpactLoop: async (projectId: string, runId?: string) => {
    try {
      return await post<{ evaluatedRuns: number; improvedCount: number; loopTriggeredCount: number; results: unknown[] }>(
        `/api/projects/${projectId}/automation/impact/loop/trigger`,
        { runId },
      );
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        const [cards] = await Promise.all([
          api.getFixProofCards(projectId).catch(() => []),
          api.syncFindings(projectId).catch(() => null),
        ]);
        const targetCards = runId ? cards.filter((c) => c.runId === runId) : cards;
        const improvedCount = targetCards.filter((c) => c.liftStatus === 'IMPROVED').length;
        return {
          evaluatedRuns: targetCards.length,
          improvedCount,
          loopTriggeredCount: 0,
          results: targetCards,
        };
      }
      throw err;
    }
  },
  getFixImpactAnalytics: (projectId: string) =>
    get<Record<string, unknown>>(`/api/projects/${projectId}/automation/impact/analytics`),
  getFixImpactReport: (projectId: string, runId?: string) =>
    get<import('./api-types').FixImpactReportData>(
      `/api/projects/${projectId}/automation/impact/report${runId ? `?runId=${encodeURIComponent(runId)}` : ''}`,
    ),

  // ── WordPress & Non-GitHub CMS Publishing (server-side authenticated API only)
  getWordPressConnection: async (projectId: string) => {
    clearLegacyCmsBrowserRecords();
    return get<{
      connected: boolean;
      siteUrl: string | null;
      username: string | null;
      displayName?: string | null;
      seoPlugin: string | null;
      status: string;
      statusMessage: string | null;
      lastSyncedAt: string | null;
    }>(`/api/projects/${projectId}/automation/wordpress`);
  },
  connectWordPress: async (
    projectId: string,
    body: {
      siteUrl: string;
      username: string;
      appPassword: string;
      seoPlugin?: 'yoast' | 'rankmath' | 'aioseo' | 'core';
    },
  ) => {
    clearLegacyCmsBrowserRecords();
    return post<{
      connected: boolean;
      siteUrl: string;
      username: string;
      displayName: string;
      seoPlugin: string;
      status: string;
      lastSyncedAt: string;
    }>(`/api/projects/${projectId}/automation/wordpress/connect`, body);
  },
  disconnectWordPress: async (projectId: string) => {
    clearLegacyCmsBrowserRecords();
    return post<{ disconnected: boolean }>(`/api/projects/${projectId}/automation/wordpress/disconnect`, {});
  },
  stageWordPressFix: async (
    projectId: string,
    body: {
      findingId?: string;
      targetUrl: string;
      field: string;
      beforeValue?: string;
      afterValue: string;
      findingTitle?: string;
      publishMode?: 'draft' | 'publish';
    },
  ) => {
    return post<{
      success: boolean;
      runId: string;
      wpPostId: number;
      wpAdminEditUrl: string;
      publishMode: string;
      status: string;
      liveModified?: boolean;
    }>(`/api/projects/${projectId}/automation/wordpress/apply`, body);
  },
  publishStagedWordPressFix: async (projectId: string, runId: string) => {
    return post<{
      success: boolean;
      runId: string;
      wpPostId: number;
      wpAdminEditUrl: string;
      publishMode: string;
      status: string;
      liveModified: boolean;
    }>(`/api/projects/${projectId}/automation/wordpress/runs/${runId}/publish`, {});
  },
  getShopifyConnection: async (projectId: string) => {
    clearLegacyCmsBrowserRecords();
    return get<{
      connected: boolean;
      shopDomain: string | null;
      shopName: string | null;
      status: string;
      lastSyncedAt: string | null;
    }>(`/api/projects/${projectId}/automation/shopify`);
  },
  connectShopify: async (
    projectId: string,
    body: { shopDomain: string; accessToken: string },
  ) => {
    clearLegacyCmsBrowserRecords();
    return post<{
      connected: boolean;
      shopDomain: string;
      shopName: string;
      status: string;
      lastSyncedAt: string;
    }>(`/api/projects/${projectId}/automation/shopify/connect`, body);
  },
  disconnectShopify: async (projectId: string) => {
    clearLegacyCmsBrowserRecords();
    return post<{ disconnected: boolean }>(`/api/projects/${projectId}/automation/shopify/disconnect`, {});
  },
  stageShopifyFix: async (
    projectId: string,
    body: {
      findingId?: string;
      targetUrl: string;
      field: string;
      beforeValue?: string;
      afterValue: string;
      findingTitle?: string;
      publishMode?: "draft" | "publish";
    },
  ) => {
    return post<{
      success: boolean;
      runId: string;
      shopifyResourceId: number;
      adminEditUrl: string;
      publishMode?: "draft" | "publish";
      liveModified?: boolean;
      status: string;
    }>(`/api/projects/${projectId}/automation/shopify/apply`, body);
  },
  publishStagedShopifyFix: async (projectId: string, runId: string) => {
    return post<{
      success: boolean;
      runId: string;
      shopifyResourceId: number;
      adminEditUrl: string;
      publishMode?: "draft" | "publish";
      liveModified?: boolean;
      status: string;
    }>(`/api/projects/${projectId}/automation/shopify/runs/${runId}/publish`, {});
  },
  getWebflowConnection: async (projectId: string) => {
    clearLegacyCmsBrowserRecords();
    return get<{
      connected: boolean;
      siteId: string | null;
      siteName: string | null;
      siteUrl: string | null;
      status: string;
      lastSyncedAt: string | null;
    }>(`/api/projects/${projectId}/automation/webflow`);
  },
  connectWebflow: async (
    projectId: string,
    body: { siteId: string; apiToken: string; siteUrl?: string },
  ) => {
    clearLegacyCmsBrowserRecords();
    return post<{
      connected: boolean;
      siteId: string;
      siteName: string;
      siteUrl: string;
      status: string;
      lastSyncedAt: string;
    }>(`/api/projects/${projectId}/automation/webflow/connect`, body);
  },
  disconnectWebflow: async (projectId: string) => {
    clearLegacyCmsBrowserRecords();
    return post<{ disconnected: boolean }>(`/api/projects/${projectId}/automation/webflow/disconnect`, {});
  },
  stageWebflowFix: async (
    projectId: string,
    body: {
      findingId?: string;
      targetUrl: string;
      field: string;
      beforeValue?: string;
      afterValue: string;
      findingTitle?: string;
      publishMode?: "draft" | "publish";
    },
  ) => {
    return post<{
      success: boolean;
      runId: string;
      webflowPageId: string;
      adminEditUrl: string;
      publishMode?: "draft" | "publish";
      liveModified?: boolean;
      status: string;
    }>(`/api/projects/${projectId}/automation/webflow/apply`, body);
  },
  publishStagedWebflowFix: async (projectId: string, runId: string) => {
    return post<{
      success: boolean;
      runId: string;
      webflowPageId: string;
      adminEditUrl: string;
      publishMode?: "draft" | "publish";
      liveModified?: boolean;
      status: string;
    }>(`/api/projects/${projectId}/automation/webflow/runs/${runId}/publish`, {});
  },
  verifyManualCmsFix: async (
    projectId: string,
    body: {
      findingId?: string;
      targetUrl: string;
      field: string;
      beforeValue?: string;
      expectedAfterValue: string;
      findingTitle?: string;
      platform?: string;
    },
  ) => {
    return post<{
      verified: boolean;
      runId: string;
      targetUrl: string;
      detectedLiveValue: string;
      message: string;
    }>(`/api/projects/${projectId}/automation/cms/verify-manual`, body);
  },

  // ── Admin
  checkAdminAccess: () => get<import("./api-types").AdminAccessCheck>("/api/admin/access"),
  getAdminSystemHealth: () => get<AdminSystemHealth>("/api/admin/system-health"),
  getAdminSystemRuntime: () => get<import("./api-types").AdminSystemRuntime>("/api/admin/system-runtime"),
  getAdminStats: () =>
    get<{ tenants: number; users: number; projects: number; loggedInUsers: number; activeSessions: number }>(
      "/api/admin/stats",
    ),
  getAdminOpsSummary: () => get<import("./api-types").AdminOpsSummary>("/api/admin/ops-summary"),

  // Crawler Engine & Websites
  getAdminWebsites: (limit = 100) =>
    get<import("./api-types").AdminWebsiteItem[]>(`/api/admin/websites?limit=${limit}`),
  updateAdminWebsite: (
    websiteId: string,
    body: {
      isVerified?: boolean;
      crawlFrequency?: "OFF" | "DAILY" | "WEEKLY" | "MONTHLY";
      maxConcurrency?: number;
      maxDepth?: number;
      rateLimitDelayMs?: number;
    },
  ) => patch<unknown>(`/api/admin/websites/${websiteId}`, body),
  triggerAdminWebsiteCrawl: (
    websiteId: string,
    body?: {
      maxConcurrency?: number;
      maxDepth?: number;
      pageLimit?: number;
      rateLimitDelayMs?: number;
      renderBudget?: number;
      useSitemap?: boolean;
      forceVerify?: boolean;
    },
  ) =>
    post<{ success: boolean; jobId: string; websiteId: string; domain: string }>(
      `/api/admin/websites/${websiteId}/crawl`,
      body ?? {},
    ),
  getAdminCrawls: (limit = 40) =>
    get<import("./api-types").AdminRecentCrawlsResponse>(`/api/admin/crawls?limit=${limit}`),
  getAdminCrawlDetail: (jobId: string) =>
    get<import("./api-types").AdminCrawlDetail>(`/api/admin/crawls/${jobId}`),
  cancelAdminCrawl: (jobId: string) =>
    post<{ success: boolean; jobId: string; cancelled: boolean }>(`/api/admin/crawls/${jobId}/cancel`, {}),
  forceFailAdminCrawl: (jobId: string, reason?: string) =>
    post<{ success: boolean }>(`/api/admin/crawls/${jobId}/force-fail`, reason ? { reason } : {}),

  // BullMQ Queue Runtime
  getAdminQueues: () => get<QueueStat[]>("/api/admin/queues"),
  getAdminFailedJobs: (limit = 40) =>
    get<import("./api-types").AdminFailedJob[]>(`/api/admin/queues/failed?limit=${limit}`),
  getAdminQueueJobs: (queue: string, state = "failed", limit = 30) =>
    get<import("./api-types").AdminQueueJobDetail[]>(
      `/api/admin/queues/jobs?queue=${encodeURIComponent(queue)}&state=${encodeURIComponent(state)}&limit=${limit}`,
    ),
  removeAdminQueueJob: (queue: string, jobId: string) =>
    del<{ success: boolean }>(`/api/admin/queues/${encodeURIComponent(queue)}/jobs/${encodeURIComponent(jobId)}`),
  pauseAdminQueues: (queue?: string) =>
    post<{ success: boolean; status: string; queues?: string[] }>("/api/admin/queues/pause", queue ? { queue } : {}),
  resumeAdminQueues: (queue?: string) =>
    post<{ success: boolean; status: string; queues?: string[] }>("/api/admin/queues/resume", queue ? { queue } : {}),
  retryAdminFailedJobs: (opts?: { queue?: string; jobId?: string }) =>
    post<{ success: boolean; retriedCount: number }>("/api/admin/queues/retry", opts ?? {}),
  cleanAdminFailedJobs: (queue?: string) =>
    post<{ success: boolean; cleanedCount: number }>("/api/admin/queues/clean-failed", queue ? { queue } : {}),
  drainAdminQueue: (queue: string, delayed = false) =>
    post<{ success: boolean; queue: string }>("/api/admin/queues/drain", { queue, delayed }),

  // AI Router Live Control & FinOps
  getAdminAiRouterConfig: () => get<import("./api-types").AdminAiRouterConfig>("/api/admin/ai-router/config"),
  updateAdminAiRouterConfig: (body: {
    provider?: string;
    enabled?: boolean;
    modelOverride?: string | null;
    serverSideFallbackEnabled?: boolean;
  }) => patch<import("./api-types").AdminAiRouterConfig>("/api/admin/ai-router/config", body),
  clearAdminAiRouterCaches: () =>
    post<{ success: boolean; clearedResponses: number; clearedOrgTiers: number }>(
      "/api/admin/ai-router/cache/clear",
      {},
    ),
  probeAdminAiRouter: (body: {
    prompt: string;
    systemInstruction?: string;
    task?: string;
    provider?: string;
    model?: string;
    maxTokens?: number;
    allowFallback?: boolean;
  }) => post<import("./api-types").AdminAiProbeResult>("/api/admin/ai-router/probe", body),
  getAdminCosts: () => get<ApiCostStat[]>("/api/admin/costs"),
  getAdminAiAnalytics: (days = 14) =>
    get<import("./api-types").AdminAiAnalytics>(`/api/admin/ai-analytics?days=${days}`),
  getAdminUserModels: () => get<AdminUserModelUsage[]>("/api/admin/user-models"),

  // Tenants, Users & Governance
  getAdminTenants: () => get<TenantStat[]>("/api/admin/tenants"),
  getAdminTenantDetail: (orgId: string) =>
    get<import("./api-types").AdminTenantDetail>(`/api/admin/tenants/${orgId}`),
  updateAdminTenant: (orgId: string, body: import("./api-types").UpdateAdminTenantInput) =>
    patch<unknown>(`/api/admin/tenants/${orgId}`, body),
  getAdminUsers: () => get<AdminUserItem[]>("/api/admin/users"),
  getAdminUsersIntelligence: (window: import("./api-types").AdminCostWindow = "30d") =>
    get<import("./api-types").AdminUsersIntelligenceResponse>(
      `/api/admin/users/intelligence?window=${encodeURIComponent(window)}`,
    ),
  getAdminUser360: (userId: string, window: import("./api-types").AdminCostWindow = "30d") =>
    get<import("./api-types").AdminUser360Response>(
      `/api/admin/users/${encodeURIComponent(userId)}/360?window=${encodeURIComponent(window)}`,
    ),
  getAdminCostRates: () => get<import("./api-types").AdminCostRates>("/api/admin/cost-rates"),
  updateAdminCostRates: (body: import("./api-types").UpdateAdminCostRatesPayload) =>
    patch<import("./api-types").AdminCostRates>("/api/admin/cost-rates", body),
  verifyAdminUserEmail: (userId: string) =>
    post<{ success: boolean; userId: string; emailVerifiedAt: string }>(
      `/api/admin/users/${userId}/verify-email`,
      {},
    ),
  revokeAdminUserSessions: (userId: string) =>
    post<{ success: boolean; userId: string; revokedSessions: number; invalidatedAt: string }>(
      `/api/admin/users/${userId}/revoke-sessions`,
      {},
    ),
  getAdminPipelines: (limit = 25) =>
    get<import("./api-types").AdminPipelinesResponse>(`/api/admin/pipelines?limit=${limit}`),
  getAdminAuditLogs: (limit = 100) =>
    get<import("./api-types").AdminAuditLogItem[]>(`/api/admin/audit-logs?limit=${limit}`),
  getAdminWebhooks: (limit = 40) =>
    get<import("./api-types").AdminWebhooksResponse>(`/api/admin/webhooks?limit=${limit}`),

  // ── Persisted Automation Settings & Scheduler ──────────────────────────
  automationSettings: {
    get: (projectId: string) =>
      get<import("./api-types").ProjectAutomationSettings>(
        `/api/projects/${projectId}/automation-settings`,
      ),
    update: (projectId: string, body: import("./api-types").UpdateProjectAutomationSettingsInput) =>
      patch<import("./api-types").ProjectAutomationSettings>(
        `/api/projects/${projectId}/automation-settings`,
        body,
      ),
    runNow: (projectId: string) =>
      post<{ mode: "CRAWL_ONLY" | "FULL_PIPELINE"; runId: string; message: string }>(
        `/api/projects/${projectId}/automation-settings/run-now`,
        {},
      ),
  },

  // ── Batch CMS Apply (WordPress / Shopify / Webflow) ────────────────────
  getAllCmsConnections: (projectId: string) =>
    get<{
      wordpress: { connected: boolean; siteUrl?: string | null; status?: string };
      shopify: { connected: boolean; shopDomain?: string | null; shopName?: string | null; status?: string };
      webflow: { connected: boolean; siteId?: string | null; siteName?: string | null; status?: string };
    }>(`/api/projects/${projectId}/automation/cms/connections`),
  batchApplyCmsFixes: (
    projectId: string,
    body: {
      platform: "WORDPRESS" | "SHOPIFY" | "WEBFLOW";
      publishMode?: "draft" | "publish";
      items: import("./api-types").BatchCmsFixItem[];
    },
  ) =>
    post<import("./api-types").BatchCmsFixResponse>(
      `/api/projects/${projectId}/automation/cms/batch-apply`,
      body,
    ),

  // ── Grounded SEO Content Studio ────────────────────────────────────────
  contentStudio: {
    list: (projectId: string) =>
      get<import("./api-types").ContentStudioPiece[]>(
        `/api/projects/${projectId}/content-agent/drafts`,
      ),
    generate: (projectId: string, body: import("./api-types").CreateContentStudioDraftInput) =>
      post<import("./api-types").ContentStudioPiece>(
        `/api/projects/${projectId}/content-agent/drafts`,
        body,
      ),
    update: (
      projectId: string,
      pieceId: string,
      body: { title?: string; metaDescription?: string | null; body?: string },
    ) =>
      patch<import("./api-types").ContentStudioPiece>(
        `/api/projects/${projectId}/content-agent/drafts/${encodeURIComponent(pieceId)}`,
        body,
      ),
    review: (projectId: string, pieceId: string, decision: "APPROVE" | "REJECT") =>
      post<import("./api-types").ContentStudioPiece>(
        `/api/projects/${projectId}/content-agent/drafts/${encodeURIComponent(pieceId)}/review`,
        { decision },
      ),
    publishCms: (
      projectId: string,
      pieceId: string,
      body: { platform: "WORDPRESS" | "SHOPIFY" | "WEBFLOW"; publishMode?: "draft" | "publish" },
    ) =>
      post<import("./api-types").PublishContentDraftResponse>(
        `/api/projects/${projectId}/content-agent/drafts/${encodeURIComponent(pieceId)}/publish-cms`,
        body,
      ),
    publishGitHub: (projectId: string, pieceIds: string[]) =>
      post<AutomationRun>(`/api/projects/${projectId}/automation/runs/content`, { pieceIds }),
  },

  // ── Real Persisted Webhooks & Delivery Logs ────────────────────────────
  webhooks: {
    get: (projectId: string) =>
      get<import("./api-types").WebhookConfigResponse>(`/api/projects/${projectId}/webhooks`),
    save: (projectId: string, body: import("./api-types").UpdateWebhookConfigInput) =>
      patch<import("./api-types").WebhookConfigResponse>(
        `/api/projects/${projectId}/webhooks`,
        body,
      ),
    test: (projectId: string, channel: "SLACK" | "DISCORD" | "REST") =>
      post<import("./api-types").WebhookDeliveryLogRecord>(
        `/api/projects/${projectId}/webhooks/test`,
        { channel },
      ),
    clearLogs: (projectId: string) =>
      del<{ cleared: number }>(`/api/projects/${projectId}/webhooks/logs`),
  },

  // ── Lost-Link Recovery & Backlink Outreach Tracker ─────────────────────
  backlinkOutreach: {
    list: (projectId: string) =>
      get<import("./api-types").BacklinkOutreachWorkspace>(
        `/api/projects/${projectId}/backlinks/outreach`,
      ),
    draft: (
      projectId: string,
      body: {
        kind: import("./api-types").BacklinkOutreachKind;
        sourceUrl: string;
        targetUrl?: string | null;
        contactEmail?: string | null;
        notes?: string | null;
      },
    ) =>
      post<import("./api-types").BacklinkOutreachItem>(
        `/api/projects/${projectId}/backlinks/outreach/draft`,
        body,
      ),
    update: (
      projectId: string,
      itemId: string,
      body: {
        status?: import("./api-types").BacklinkOutreachStatus;
        contactEmail?: string | null;
        subject?: string | null;
        emailDraft?: string | null;
        notes?: string | null;
        targetUrl?: string | null;
      },
    ) =>
      patch<import("./api-types").BacklinkOutreachItem>(
        `/api/projects/${projectId}/backlinks/outreach/${encodeURIComponent(itemId)}`,
        body,
      ),
    delete: (projectId: string, itemId: string) =>
      del<{ deleted: boolean }>(
        `/api/projects/${projectId}/backlinks/outreach/${encodeURIComponent(itemId)}`,
      ),
  },

  // ── Content Intelligence & Creative Engine ──────────────────────────────

  
    
        
    
  
    
      
        
  
  
  
  
  
  
  
  
  
  
        
        };

// ── Content Intelligence types ────────────────────────────────────────────

// ── Reigel Intelligence ───────────────────────────────────────────────────

type IntelligenceSource = "CRAWL" | "GSC" | "GA4" | "GBP" | "COMPETITORS" | "AI_VISIBILITY";

interface IntelligenceEvidence {
  id: string;
  source: IntelligenceSource;
  text: string;
  data?: Record<string, string | number | boolean | null>;
}

export interface IntelligenceFinding {
  id: string;
  type: string;
  category: "PROBLEM" | "OPPORTUNITY" | "RISK";
  severity: "CRITICAL" | "HIGH" | "MEDIUM" | "LOW";
  url: string | null;
  what: string;
  why: string;
  evidenceIds: string[];
  action: string;
  expectedImpact: string | null;
  measurement: string[];
  potentialClicks: number | null;
  fixIssueId?: string | null;
}

interface IntelligencePage {
  url: string;
  path: string;
  headline: string;
  evidence: IntelligenceEvidence[];
  findings: IntelligenceFinding[];
  conclusion: string | null;
  confidence: "HIGH" | "MEDIUM" | "LOW";
  corroboratingSources: IntelligenceSource[];
  priority: { potentialClicks: number; reason: string };
  notMeasured: { source: IntelligenceSource; reason: string }[];
}

interface GrowthIntelligenceReport {
  question: string;
  windowDays: number;
  generatedAt: string;
  sources: Record<IntelligenceSource, { connected: boolean; note: string | null }>;
  answer: { summary: string; confidenceNote: string };
  counts: { problems: number; opportunities: number; risks: number };
  estimatedExtraClicks: number;
  risks: IntelligenceFinding[];
  problems: IntelligenceFinding[];
  opportunities: IntelligenceFinding[];
  pages: IntelligencePage[];
  evidence: Record<string, IntelligenceEvidence>;
  notMeasured: { source: IntelligenceSource; reason: string | null }[];
  methodology: { thresholds: Record<string, unknown>; notes: string[] };
}
