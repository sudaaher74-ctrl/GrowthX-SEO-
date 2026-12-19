import { isBlockedOutcome } from './page-outcome';
import { classifyPageType } from './page-type';

/**
 * Exact machine-readable failure/rejection taxonomy for a crawled URL.
 *
 * Replaces vague catch-all labels like "firewall or rate limit" so every UI
 * surface, report, and Ask Reigel answer can state precisely why a URL could
 * not be read and whether retrying is worthwhile.
 */
export type CrawlFailureCategory =
  | 'CLOUDFLARE_CHALLENGE'
  | 'BOT_CHALLENGE'
  | 'HTTP_403_FORBIDDEN'
  | 'HTTP_429_RATE_LIMITED'
  | 'HTTP_5XX'
  | 'HTTP_4XX'
  | 'ROBOTS_DISALLOWED'
  | 'TIMEOUT'
  | 'DNS_ERROR'
  | 'TLS_ERROR'
  | 'CONNECTION_ERROR'
  | 'REDIRECT_ERROR'
  | 'NON_HTML'
  | 'PARSE_ERROR'
  | 'EMPTY_CONTENT'
  | 'SSRF_BLOCKED'
  | 'UNKNOWN_ERROR';

export type CrawlRenderingMode = 'http' | 'browser' | 'none';

export interface UrlCrawlDiagnostic {
  requestedUrl: string;
  finalUrl: string;
  discoverySource: string;
  timestamp: string;
  crawlRunId?: string | null;
  httpStatus: number | null;
  redirectChain: Array<{ url: string; status: number; location?: string }>;
  contentType: string | null;
  userAgent: string;
  renderingMode: CrawlRenderingMode;
  robotsDecision: {
    allowed: boolean | null;
    evidence: string | null;
  };
  errorType: CrawlFailureCategory | null;
  retryCount: number;
  retryReasons: string[];
  readableContentExtracted: boolean;
  contentRejectedReason: string | null;
  technicalDetail: string | null;
  isTemporaryFailure: boolean;
}

export type CrawlCoverageState =
  | 'COMPLETE'
  | 'PARTIAL'
  | 'LIMITED_COVERAGE'
  | 'BLOCKED'
  | 'FAILED'
  | 'NOT_YET_CRAWLED'
  | 'IN_PROGRESS';

export type CrawlCoverageConfidence = 'HIGH' | 'MEDIUM' | 'LOW' | 'NONE';

export type ComparisonReadiness = 'READY' | 'PARTIAL' | 'UNAVAILABLE';

export interface CrawlFailureSample {
  url: string;
  finalUrl: string;
  discoverySource: string;
  httpStatus: number | null;
  redirectChain: Array<{ url: string; status: number; location?: string }>;
  contentType: string | null;
  userAgent: string | null;
  renderingMode: CrawlRenderingMode;
  robotsAllowed: boolean | null;
  robotsEvidence: string | null;
  failureCategory: CrawlFailureCategory;
  retryCount: number;
  retryReasons: string[];
  reason: string;
  technicalDetail: string | null;
  timestamp: string | null;
}

export interface CrawlDiagnosticSummary {
  crawlState: CrawlCoverageState;
  coverageConfidence: CrawlCoverageConfidence;
  comparisonState: ComparisonReadiness;
  comparisonUnavailableReason: string | null;
  counts: {
    discovered: number;
    attempted: number;
    readable: number;
    blocked: number;
    failed: number;
    robotsDisallowed: number;
    redirected: number;
  };
  primaryFailureCategory: CrawlFailureCategory | null;
  failureCounts: Partial<Record<CrawlFailureCategory, number>>;
  failureSummary: string | null;
  canRetry: boolean;
  retryHint: string | null;
  lastSuccessfulCrawlAt: string | null;
  latestAttemptAt: string | null;
  usingHistoricalData: boolean;
  historicalDataNote: string | null;
  unavailableComparisons: string[];
  sampleFailures: CrawlFailureSample[];
}

/** Minimum comparable readable pages required before publishing domain-level conclusions when other URLs failed/blocked. */
export const MIN_READABLE_PAGES_FOR_DOMAIN_COMPARISON = 3;
/** Minimum readable ratio of attempted URLs before publishing domain-level conclusions ("You Lead", scores, gap counts). */
export const MIN_READABLE_RATIO_FOR_DOMAIN_COMPARISON = 0.5;

const TEMPORARY_CATEGORIES = new Set<CrawlFailureCategory>([
  'HTTP_429_RATE_LIMITED',
  'HTTP_5XX',
  'TIMEOUT',
  'CONNECTION_ERROR',
  'DNS_ERROR',
]);

const ACCESS_BLOCKED_CATEGORIES = new Set<CrawlFailureCategory>([
  'CLOUDFLARE_CHALLENGE',
  'BOT_CHALLENGE',
  'HTTP_403_FORBIDDEN',
  'HTTP_429_RATE_LIMITED',
]);

export function isTemporaryFailureCategory(category: CrawlFailureCategory | null | undefined): boolean {
  return Boolean(category && TEMPORARY_CATEGORIES.has(category));
}

export function isAccessBlockedCategory(category: CrawlFailureCategory | null | undefined): boolean {
  return Boolean(category && ACCESS_BLOCKED_CATEGORIES.has(category));
}

export function failureCategoryLabel(category: CrawlFailureCategory): string {
  switch (category) {
    case 'CLOUDFLARE_CHALLENGE':
      return 'Blocked by Cloudflare bot challenge (HTTP 403)';
    case 'BOT_CHALLENGE':
      return 'Blocked by anti-bot challenge page';
    case 'HTTP_403_FORBIDDEN':
      return 'Access denied by origin (HTTP 403)';
    case 'HTTP_429_RATE_LIMITED':
      return 'Rate limited by origin (HTTP 429)';
    case 'HTTP_5XX':
      return 'Origin server error (HTTP 5xx)';
    case 'HTTP_4XX':
      return 'Client HTTP error (4xx)';
    case 'ROBOTS_DISALLOWED':
      return 'Disallowed by robots.txt';
    case 'TIMEOUT':
      return 'Request timed out';
    case 'DNS_ERROR':
      return 'DNS lookup failed';
    case 'TLS_ERROR':
      return 'TLS/SSL handshake failed';
    case 'CONNECTION_ERROR':
      return 'Connection failed or reset';
    case 'REDIRECT_ERROR':
      return 'Redirect loop or excessive redirects';
    case 'NON_HTML':
      return 'Non-HTML content type';
    case 'PARSE_ERROR':
      return 'HTML parsing failed';
    case 'EMPTY_CONTENT':
      return 'No readable page content extracted';
    case 'SSRF_BLOCKED':
      return 'Blocked internal or reserved address';
    case 'UNKNOWN_ERROR':
    default:
      return 'Crawl failed';
  }
}

export function failureCategoryShortBadge(category: CrawlFailureCategory): string {
  switch (category) {
    case 'CLOUDFLARE_CHALLENGE':
      return 'Cloudflare challenge (403)';
    case 'BOT_CHALLENGE':
      return 'Bot challenge';
    case 'HTTP_403_FORBIDDEN':
      return 'HTTP 403 Forbidden';
    case 'HTTP_429_RATE_LIMITED':
      return 'HTTP 429 Rate limited';
    case 'HTTP_5XX':
      return 'HTTP 5xx Server error';
    case 'HTTP_4XX':
      return 'HTTP 4xx Error';
    case 'ROBOTS_DISALLOWED':
      return 'robots.txt disallowed';
    case 'TIMEOUT':
      return 'Timeout';
    case 'DNS_ERROR':
      return 'DNS error';
    case 'TLS_ERROR':
      return 'TLS error';
    case 'CONNECTION_ERROR':
      return 'Connection error';
    case 'REDIRECT_ERROR':
      return 'Redirect error';
    case 'NON_HTML':
      return 'Non-HTML';
    case 'PARSE_ERROR':
      return 'Parse error';
    case 'EMPTY_CONTENT':
      return 'Empty content';
    case 'SSRF_BLOCKED':
      return 'Reserved address';
    case 'UNKNOWN_ERROR':
    default:
      return 'Crawl error';
  }
}

export interface ChallengeDetectionResult {
  isChallengeOrBlock: boolean;
  category: CrawlFailureCategory | null;
  reason: string | null;
  technicalDetail: string | null;
}

/**
 * Classifies HTTP status, headers, and HTML body for Cloudflare challenges,
 * generic anti-bot/CAPTCHA interstitials, HTTP 403/401 refusals, and HTTP 429
 * rate limiting. Never attempts to solve or bypass any gate.
 */
export function detectChallengeOrAccessBlock(input: {
  statusCode?: number | null;
  headers?: Record<string, string>;
  body?: string | null;
  title?: string | null;
  failedResources?: Array<{ url?: string; errorText?: string }>;
}): ChallengeDetectionResult {
  const status = typeof input.statusCode === 'number' ? input.statusCode : null;
  const headers = input.headers || {};
  const body = input.body || '';
  const bodyHead = body.slice(0, 12_000);
  const titleMatch = input.title || /<title[^>]*>([^<]*)<\/title>/i.exec(bodyHead)?.[1]?.trim() || '';
  const server = (headers['server'] || '').toLowerCase();
  const cfMitigated = (headers['cf-mitigated'] || '').toLowerCase();
  const retryAfter = headers['retry-after'] || '';
  const failedUrls = (input.failedResources || []).map((r) => r.url || '').join(' ');

  const hasCloudflareChallenge =
    cfMitigated.includes('challenge') ||
    /challenges\.cloudflare\.com\/cdn-cgi\/challenge-platform/i.test(bodyHead) ||
    /challenges\.cloudflare\.com\/cdn-cgi\/challenge-platform/i.test(failedUrls) ||
    /\b_cf_chl_opt\b|\bcf-challenge\b|cdn-cgi\/challenge-platform/i.test(bodyHead) ||
    (/^just a moment\.{0,3}$/i.test(titleMatch) &&
      (status === 403 || server.includes('cloudflare') || /cloudflare|cf-ray|turnstile/i.test(bodyHead + failedUrls))) ||
    /attention required!\s*\|\s*cloudflare/i.test(titleMatch);

  const hasGenericBotChallenge =
    !hasCloudflareChallenge &&
    ((/verify you are human|checking your browser before accessing|please complete the security check|are you a robot|human verification|enable javascript and cookies to continue/i.test(
      `${titleMatch} ${bodyHead}`,
    ) &&
      (status === 403 || status === 429 || status === 503 || body.length < 30_000)) ||
      /captcha-delivery\.com|geo\.captcha-delivery\.com|perimeterx|px-captcha|datadome|incapsula|_incapsula_resource|akamai.*access denied/i.test(
        `${bodyHead} ${failedUrls} ${headers['x-datadome'] || ''} ${headers['x-px'] || ''}`,
      ));

  const detailParts: string[] = [];
  if (status != null) detailParts.push(`HTTP ${status}`);
  if (headers['server']) detailParts.push(`server=${headers['server']}`);
  if (headers['cf-mitigated']) detailParts.push(`cf-mitigated=${headers['cf-mitigated']}`);
  if (retryAfter) detailParts.push(`retry-after=${retryAfter}`);
  if (titleMatch && (hasCloudflareChallenge || hasGenericBotChallenge || status === 403 || status === 429)) {
    detailParts.push(`title="${titleMatch.slice(0, 80)}"`);
  }
  const technicalDetail = detailParts.length > 0 ? detailParts.join(', ') : null;

  if (status === 429) {
    return {
      isChallengeOrBlock: true,
      category: 'HTTP_429_RATE_LIMITED',
      reason: retryAfter
        ? `Rate limited by origin (HTTP 429, Retry-After: ${retryAfter})`
        : 'Rate limited by origin (HTTP 429)',
      technicalDetail,
    };
  }

  if (hasCloudflareChallenge) {
    return {
      isChallengeOrBlock: true,
      category: 'CLOUDFLARE_CHALLENGE',
      reason: status
        ? `Blocked by Cloudflare bot challenge (HTTP ${status})`
        : 'Blocked by Cloudflare bot challenge',
      technicalDetail,
    };
  }

  if (hasGenericBotChallenge) {
    return {
      isChallengeOrBlock: true,
      category: 'BOT_CHALLENGE',
      reason: status
        ? `Blocked by anti-bot challenge page (HTTP ${status})`
        : 'Blocked by anti-bot challenge page',
      technicalDetail,
    };
  }

  if (status === 403 || status === 401) {
    return {
      isChallengeOrBlock: true,
      category: 'HTTP_403_FORBIDDEN',
      reason:
        status === 401
          ? 'Authentication required by origin (HTTP 401)'
          : 'Access denied by origin (HTTP 403 Forbidden)',
      technicalDetail,
    };
  }

  return { isChallengeOrBlock: false, category: null, reason: null, technicalDetail: null };
}

/** Maps transport FetchErrorKind / FetchFailureCode to CrawlFailureCategory. */
export function classifyTransportFailureCategory(
  fetchErrorKind?: string | null,
  failureCode?: string | null,
  statusCode?: number | null,
): CrawlFailureCategory {
  const code = (failureCode || '').toUpperCase();
  const kind = (fetchErrorKind || '').toLowerCase();

  if (code === 'DNS_ERROR' || kind === 'dns') return 'DNS_ERROR';
  if (code === 'TLS_ERROR' || kind === 'tls') return 'TLS_ERROR';
  if (code === 'CONNECT_TIMEOUT' || code === 'READ_TIMEOUT' || code === 'CRAWLER_CANCELLED' || kind === 'timeout') {
    return 'TIMEOUT';
  }
  if (kind === 'ssrf') return 'SSRF_BLOCKED';
  if (kind === 'proxy' || code === 'CONNECTION_RESET') return 'CONNECTION_ERROR';
  if (kind === 'http' && (statusCode === 310 || statusCode === 508)) return 'REDIRECT_ERROR';
  if (statusCode != null && statusCode >= 500) return 'HTTP_5XX';
  if (statusCode === 429) return 'HTTP_429_RATE_LIMITED';
  if (statusCode === 403 || statusCode === 401) return 'HTTP_403_FORBIDDEN';
  if (statusCode != null && statusCode >= 400) return 'HTTP_4XX';
  return 'UNKNOWN_ERROR';
}

export interface DiagnosticPageInput {
  url: string;
  finalUrl?: string | null;
  statusCode?: number | null;
  blockedSuspected?: boolean | null;
  fetchErrorKind?: string | null;
  discoverySource?: string | null;
  contentType?: string | null;
  statusChain?: unknown;
  title?: string | null;
  wordCount?: number | null;
  jsRequired?: boolean | null;
  renderedHtml?: string | null;
  pageType?: string | null;
  evidenceJson?: unknown;
  crawledAt?: Date | string | null;
}

export interface DiagnosticRobotsBlockedInput {
  url: string;
  discoverySource?: string | null;
  reason?: string | null;
  evidence?: string | null;
  timestamp?: Date | string | null;
}

/**
 * Infers exact per-URL failure category even for older stored Page rows created
 * before `evidenceJson.crawlDiagnostics` existed (e.g. Screaming Frog's stored
 * Cloudflare Turnstile 403 rows!).
 */
export function inferPageFailureDiagnostic(page: DiagnosticPageInput): {
  outcome: 'readable' | 'redirected' | 'blocked' | 'failed' | 'robots_disallowed';
  failureCategory: CrawlFailureCategory | null;
  sample: CrawlFailureSample | null;
} {
  const ev = (page.evidenceJson && typeof page.evidenceJson === 'object' ? page.evidenceJson : null) as Record<string, any> | null;
  const stored = (ev?.crawlDiagnostics && typeof ev.crawlDiagnostics === 'object' ? ev.crawlDiagnostics : null) as
    | Partial<UrlCrawlDiagnostic>
    | null;

  const statusCode = typeof page.statusCode === 'number' ? page.statusCode : null;
  const chain = Array.isArray(page.statusChain) ? (page.statusChain as Array<{ url: string; status: number; location?: string }>) : [];
  const ts =
    stored?.timestamp ||
    (page.crawledAt instanceof Date ? page.crawledAt.toISOString() : typeof page.crawledAt === 'string' ? page.crawledAt : null);

  if (stored?.errorType === 'ROBOTS_DISALLOWED') {
    const reason = stored.contentRejectedReason || failureCategoryLabel('ROBOTS_DISALLOWED');
    return {
      outcome: 'robots_disallowed',
      failureCategory: 'ROBOTS_DISALLOWED',
      sample: {
        url: page.url,
        finalUrl: stored.finalUrl || page.finalUrl || page.url,
        discoverySource: stored.discoverySource || page.discoverySource || 'seed',
        httpStatus: null,
        redirectChain: chain,
        contentType: null,
        userAgent: stored.userAgent ?? null,
        renderingMode: 'none',
        robotsAllowed: false,
        robotsEvidence: stored.robotsDecision?.evidence ?? null,
        failureCategory: 'ROBOTS_DISALLOWED',
        retryCount: stored.retryCount ?? 0,
        retryReasons: Array.isArray(stored.retryReasons) ? stored.retryReasons : [],
        reason,
        technicalDetail: stored.technicalDetail ?? stored.robotsDecision?.evidence ?? null,
        timestamp: ts,
      },
    };
  }

  // Readable 2xx (or 304 Not Modified) non-blocked page
  const isBlocked = isBlockedOutcome(statusCode, page.blockedSuspected) || Boolean(stored?.errorType && isAccessBlockedCategory(stored.errorType));
  if (!isBlocked && statusCode != null && ((statusCode >= 200 && statusCode < 300) || statusCode === 304)) {
    if (stored?.readableContentExtracted === false && stored.errorType) {
      const cat = stored.errorType;
      return {
        outcome: isAccessBlockedCategory(cat) ? 'blocked' : 'failed',
        failureCategory: cat,
        sample: {
          url: page.url,
          finalUrl: stored.finalUrl || page.finalUrl || page.url,
          discoverySource: stored.discoverySource || page.discoverySource || 'seed',
          httpStatus: statusCode,
          redirectChain: chain,
          contentType: stored.contentType ?? page.contentType ?? null,
          userAgent: stored.userAgent ?? null,
          renderingMode: stored.renderingMode ?? (page.renderedHtml ? 'browser' : 'http'),
          robotsAllowed: stored.robotsDecision?.allowed ?? true,
          robotsEvidence: stored.robotsDecision?.evidence ?? null,
          failureCategory: cat,
          retryCount: stored.retryCount ?? 0,
          retryReasons: Array.isArray(stored.retryReasons) ? stored.retryReasons : [],
          reason: stored.contentRejectedReason || failureCategoryLabel(cat),
          technicalDetail: stored.technicalDetail ?? null,
          timestamp: ts,
        },
      };
    }
    return { outcome: 'readable', failureCategory: null, sample: null };
  }

  // Non-blocked 3xx redirect
  if (!isBlocked && statusCode != null && statusCode >= 300 && statusCode < 400) {
    return { outcome: 'redirected', failureCategory: null, sample: null };
  }

  // Blocked or failed: use stored crawlDiagnostics if present, else infer from legacy evidenceJson/statusCode
  let category: CrawlFailureCategory;
  let reason: string;
  let technicalDetail: string | null = stored?.technicalDetail ?? null;

  if (stored?.errorType) {
    category = stored.errorType;
    reason = stored.contentRejectedReason || failureCategoryLabel(category);
  } else {
    const failedRes = Array.isArray(ev?.failedResources) ? ev!.failedResources : [];
    const earlyTitle = typeof ev?.earlyDom?.title === 'string' ? ev.earlyDom.title : page.title;
    const challenge = detectChallengeOrAccessBlock({
      statusCode,
      title: earlyTitle,
      failedResources: failedRes,
    });
    if (challenge.isChallengeOrBlock && challenge.category) {
      category = challenge.category;
      reason = challenge.reason || failureCategoryLabel(category);
      if (!technicalDetail) {
        const cfRes = failedRes.find((r: any) => /challenges\.cloudflare\.com/i.test(String(r?.url || '')));
        technicalDetail = [
          challenge.technicalDetail,
          cfRes?.url ? `challenge=${String(cfRes.url).slice(0, 120)}` : null,
        ]
          .filter(Boolean)
          .join('; ') || null;
      }
    } else if (statusCode == null || statusCode === 0) {
      category = classifyTransportFailureCategory(page.fetchErrorKind, null, statusCode);
      reason = failureCategoryLabel(category);
      technicalDetail = page.fetchErrorKind ? `fetchErrorKind=${page.fetchErrorKind}` : null;
    } else if (statusCode >= 500) {
      category = 'HTTP_5XX';
      reason = `Origin returned HTTP ${statusCode}`;
      technicalDetail = `HTTP ${statusCode}`;
    } else if (statusCode >= 400) {
      category = 'HTTP_4XX';
      reason = `Origin returned HTTP ${statusCode}`;
      technicalDetail = `HTTP ${statusCode}`;
    } else if (page.blockedSuspected) {
      category = 'BOT_CHALLENGE';
      reason = `Blocked by anti-bot challenge or access restriction (HTTP ${statusCode})`;
      technicalDetail = `HTTP ${statusCode}; blockedSuspected=true`;
    } else {
      category = 'UNKNOWN_ERROR';
      reason = failureCategoryLabel('UNKNOWN_ERROR');
    }
  }

  const outcome = isAccessBlockedCategory(category) ? 'blocked' : 'failed';
  return {
    outcome,
    failureCategory: category,
    sample: {
      url: page.url,
      finalUrl: stored?.finalUrl || page.finalUrl || page.url,
      discoverySource: stored?.discoverySource || page.discoverySource || 'seed',
      httpStatus: statusCode && statusCode > 0 ? statusCode : null,
      redirectChain: chain,
      contentType: stored?.contentType ?? page.contentType ?? null,
      userAgent: stored?.userAgent ?? null,
      renderingMode: stored?.renderingMode ?? (page.renderedHtml ? 'browser' : statusCode ? 'http' : 'none'),
      robotsAllowed: stored?.robotsDecision?.allowed ?? true,
      robotsEvidence: stored?.robotsDecision?.evidence ?? null,
      failureCategory: category,
      retryCount: stored?.retryCount ?? 0,
      retryReasons: Array.isArray(stored?.retryReasons) ? stored.retryReasons : [],
      reason,
      technicalDetail,
      timestamp: ts,
    },
  };
}

/**
 * Computes the canonical crawl state, coverage confidence, comparison readiness,
 * exact failure breakdown, and retry guidance for a website or competitor crawl.
 */
export function buildCrawlDiagnosticSummary(input: {
  domain: string;
  jobStatus?: string | null;
  jobErrorMessage?: string | null;
  pagesDiscovered?: number | null;
  pages: DiagnosticPageInput[];
  robotsBlockedUrls?: DiagnosticRobotsBlockedInput[];
  lastSuccessfulCrawlAt?: Date | string | null;
  latestAttemptAt?: Date | string | null;
  usingHistoricalData?: boolean;
  latestRefreshFailure?: {
    at: string | null;
    category: CrawlFailureCategory | null;
    summary: string | null;
  } | null;
}): CrawlDiagnosticSummary {
  const statusUpper = (input.jobStatus || '').toUpperCase();
  const lastSuccessIso =
    input.lastSuccessfulCrawlAt instanceof Date
      ? input.lastSuccessfulCrawlAt.toISOString()
      : input.lastSuccessfulCrawlAt ?? null;
  const latestAttemptIso =
    input.latestAttemptAt instanceof Date
      ? input.latestAttemptAt.toISOString()
      : input.latestAttemptAt ?? null;

  if (statusUpper === 'RUNNING' || statusUpper === 'PENDING') {
    return {
      crawlState: 'IN_PROGRESS',
      coverageConfidence: 'NONE',
      comparisonState: 'UNAVAILABLE',
      comparisonUnavailableReason: `Crawl for ${input.domain} is currently in progress.`,
      counts: {
        discovered: Math.max(0, input.pagesDiscovered ?? 0),
        attempted: input.pages.length,
        readable: 0,
        blocked: 0,
        failed: 0,
        robotsDisallowed: input.robotsBlockedUrls?.length ?? 0,
        redirected: 0,
      },
      primaryFailureCategory: null,
      failureCounts: {},
      failureSummary: null,
      canRetry: false,
      retryHint: null,
      lastSuccessfulCrawlAt: lastSuccessIso,
      latestAttemptAt: latestAttemptIso,
      usingHistoricalData: Boolean(input.usingHistoricalData),
      historicalDataNote: null,
      unavailableComparisons: ['Site health score', 'Content & topic gaps', 'Page architecture', 'Schema comparison'],
      sampleFailures: [],
    };
  }

  const failureCounts: Partial<Record<CrawlFailureCategory, number>> = {};
  const sampleFailures: CrawlFailureSample[] = [];
  let readable = 0;
  let redirected = 0;
  let blocked = 0;
  let failed = 0;
  let robotsDisallowed = 0;

  for (const page of input.pages) {
    const classified = inferPageFailureDiagnostic(page);
    if (classified.outcome === 'readable') readable++;
    else if (classified.outcome === 'redirected') redirected++;
    else if (classified.outcome === 'blocked') blocked++;
    else if (classified.outcome === 'robots_disallowed') robotsDisallowed++;
    else failed++;

    if (classified.failureCategory) {
      failureCounts[classified.failureCategory] = (failureCounts[classified.failureCategory] ?? 0) + 1;
    }
    if (classified.sample && sampleFailures.length < 10) {
      sampleFailures.push(classified.sample);
    }
  }

  for (const rb of input.robotsBlockedUrls || []) {
    // Avoid double counting if the URL was also stored as a Page row with ROBOTS_DISALLOWED
    if (sampleFailures.some((s) => s.url === rb.url && s.failureCategory === 'ROBOTS_DISALLOWED')) continue;
    robotsDisallowed++;
    failureCounts.ROBOTS_DISALLOWED = (failureCounts.ROBOTS_DISALLOWED ?? 0) + 1;
    if (sampleFailures.length < 10) {
      const ts =
        rb.timestamp instanceof Date ? rb.timestamp.toISOString() : typeof rb.timestamp === 'string' ? rb.timestamp : latestAttemptIso;
      sampleFailures.push({
        url: rb.url,
        finalUrl: rb.url,
        discoverySource: rb.discoverySource || 'seed',
        httpStatus: null,
        redirectChain: [],
        contentType: null,
        userAgent: null,
        renderingMode: 'none',
        robotsAllowed: false,
        robotsEvidence: rb.evidence || rb.reason || 'Disallowed by robots.txt',
        failureCategory: 'ROBOTS_DISALLOWED',
        retryCount: 0,
        retryReasons: [],
        reason: rb.evidence ? `Disallowed by robots.txt (${rb.evidence})` : 'Disallowed by robots.txt',
        technicalDetail: rb.evidence || rb.reason || null,
        timestamp: ts,
      });
    }
  }

  const attempted = input.pages.length + (input.robotsBlockedUrls?.length ?? 0);
  const discovered = Math.max(attempted, input.pagesDiscovered ?? 0);
  const unreadable = blocked + failed + robotsDisallowed;

  // Primary failure category = most frequent failure category observed
  const sortedCategories = Object.entries(failureCounts)
    .filter(([, count]) => (count ?? 0) > 0)
    .sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0)) as Array<[CrawlFailureCategory, number]>;
  let primaryFailureCategory: CrawlFailureCategory | null = sortedCategories[0]?.[0] ?? null;

  // If the crawl job itself failed with 0 page rows, classify from jobErrorMessage
  if (!primaryFailureCategory && statusUpper === 'FAILED' && attempted === 0) {
    const errLower = (input.jobErrorMessage || '').toLowerCase();
    if (/timeout|timed out|stalled|stopped responding/.test(errLower)) primaryFailureCategory = 'TIMEOUT';
    else if (/dns|enotfound/.test(errLower)) primaryFailureCategory = 'DNS_ERROR';
    else if (/tls|ssl|cert/.test(errLower)) primaryFailureCategory = 'TLS_ERROR';
    else primaryFailureCategory = 'UNKNOWN_ERROR';
    failureCounts[primaryFailureCategory] = 1;
  }

  const failureSummary = primaryFailureCategory
    ? sampleFailures.find((s) => s.failureCategory === primaryFailureCategory)?.reason ||
      failureCategoryLabel(primaryFailureCategory)
    : statusUpper === 'FAILED' && input.jobErrorMessage
      ? input.jobErrorMessage
      : null;

  let crawlState: CrawlCoverageState;
  let coverageConfidence: CrawlCoverageConfidence;
  let comparisonState: ComparisonReadiness;
  let comparisonUnavailableReason: string | null = null;

  if (attempted === 0 && !statusUpper) {
    crawlState = 'NOT_YET_CRAWLED';
    coverageConfidence = 'NONE';
    comparisonState = 'UNAVAILABLE';
    comparisonUnavailableReason = `${input.domain} has not been crawled yet.`;
  } else if (readable === 0) {
    if (blocked > 0 || robotsDisallowed > 0) {
      crawlState = 'BLOCKED';
    } else if (attempted > 0 || statusUpper === 'FAILED' || statusUpper === 'CANCELLED') {
      crawlState = 'FAILED';
    } else {
      crawlState = 'NOT_YET_CRAWLED';
    }
    coverageConfidence = 'NONE';
    comparisonState = 'UNAVAILABLE';
    comparisonUnavailableReason = failureSummary
      ? `0 readable pages retrieved from ${input.domain}: ${failureSummary}. Comparison is unavailable.`
      : `0 readable pages retrieved from ${input.domain}; comparison is unavailable.`;
  } else {
    const readableShare = attempted > 0 ? readable / attempted : 0;
    const isCompleteSmallSite = unreadable === 0 && discovered <= Math.max(attempted, readable);
    const meetsDomainThreshold =
      isCompleteSmallSite ||
      (readable >= MIN_READABLE_PAGES_FOR_DOMAIN_COMPARISON && readableShare >= MIN_READABLE_RATIO_FOR_DOMAIN_COMPARISON);

    if (unreadable === 0 && discovered <= attempted) {
      crawlState = 'COMPLETE';
      coverageConfidence = 'HIGH';
      comparisonState = 'READY';
    } else if (!meetsDomainThreshold) {
      crawlState = 'LIMITED_COVERAGE';
      coverageConfidence = 'LOW';
      comparisonState = 'PARTIAL';
      comparisonUnavailableReason = `Limited coverage for ${input.domain}: only ${readable} of ${attempted} attempted URLs were readable (${blocked} blocked, ${failed} failed${robotsDisallowed > 0 ? `, ${robotsDisallowed} disallowed by robots.txt` : ''}). Domain-level scores and "You Lead" verdicts are suppressed; verified page observations remain available.`;
    } else {
      crawlState = 'PARTIAL';
      coverageConfidence = readableShare >= 0.8 ? 'MEDIUM' : 'LOW';
      comparisonState = 'PARTIAL';
      comparisonUnavailableReason = `Partial crawl for ${input.domain}: ${readable} readable, ${blocked} blocked, ${failed} failed${robotsDisallowed > 0 ? `, ${robotsDisallowed} disallowed by robots.txt` : ''}. Comparisons reflect only readable pages.`;
    }
  }

  const refreshCat = input.latestRefreshFailure?.category ?? null;
  const effectiveFailureForRetry = input.usingHistoricalData && refreshCat ? refreshCat : primaryFailureCategory;
  const canRetry = Boolean(
    isTemporaryFailureCategory(effectiveFailureForRetry) ||
      (statusUpper === 'FAILED' && (!effectiveFailureForRetry || isTemporaryFailureCategory(effectiveFailureForRetry))) ||
      (crawlState === 'PARTIAL' && !isAccessBlockedCategory(primaryFailureCategory)),
  );

  let retryHint: string | null = null;
  if (effectiveFailureForRetry) {
    if (isTemporaryFailureCategory(effectiveFailureForRetry)) {
      retryHint = 'Temporary crawl failure — retrying later with backoff may succeed.';
    } else if (effectiveFailureForRetry === 'ROBOTS_DISALLOWED') {
      retryHint = 'Site robots.txt disallows crawling these paths; Reigel respects robots.txt rules.';
    } else if (isAccessBlockedCategory(effectiveFailureForRetry)) {
      retryHint =
        'Origin returned a persistent access denial or bot challenge. Reigel does not bypass access controls or solve CAPTCHAs.';
    }
  }

  let historicalDataNote: string | null = null;
  if (input.usingHistoricalData && lastSuccessIso) {
    const oldDate = lastSuccessIso.slice(0, 10);
    const refreshReason = input.latestRefreshFailure?.summary || 'the latest refresh could not read pages';
    historicalDataNote = `Showing older verified crawl data from ${oldDate} (${readable} readable page${readable === 1 ? '' : 's'}). Latest refresh${input.latestRefreshFailure?.at ? ` (${input.latestRefreshFailure.at.slice(0, 10)})` : ''} failed: ${refreshReason}.`;
  }

  const unavailableComparisons: string[] = [];
  if (comparisonState === 'UNAVAILABLE') {
    unavailableComparisons.push(
      'Site health score',
      'Gap count & topic comparison',
      'Side-by-side scorecard & leader verdicts',
      'Content depth & schema comparison',
    );
  } else if (crawlState === 'LIMITED_COVERAGE') {
    unavailableComparisons.push(
      'Domain-level health score comparison',
      'Domain-level "You Lead" verdicts',
      'Complete site-wide gap counts',
    );
  }

  return {
    crawlState,
    coverageConfidence,
    comparisonState,
    comparisonUnavailableReason,
    counts: {
      discovered,
      attempted,
      readable,
      blocked,
      failed,
      robotsDisallowed,
      redirected,
    },
    primaryFailureCategory,
    failureCounts,
    failureSummary,
    canRetry,
    retryHint,
    lastSuccessfulCrawlAt: lastSuccessIso,
    latestAttemptAt: latestAttemptIso,
    usingHistoricalData: Boolean(input.usingHistoricalData),
    historicalDataNote,
    unavailableComparisons,
    sampleFailures,
  };
}

/**
 * True only when a crawl has enough comparable readable pages to support
 * domain-level metrics (health score, gap counts, "You Lead" labels, scorecard).
 */
export function meetsDomainComparisonThreshold(summary: CrawlDiagnosticSummary | null | undefined): boolean {
  if (!summary) return false;
  if (summary.counts.readable <= 0) return false;
  if (summary.crawlState === 'COMPLETE') return true;
  if (summary.crawlState === 'PARTIAL') {
    const ratio = summary.counts.attempted > 0 ? summary.counts.readable / summary.counts.attempted : 0;
    return (
      summary.counts.readable >= MIN_READABLE_PAGES_FOR_DOMAIN_COMPARISON &&
      ratio >= MIN_READABLE_RATIO_FOR_DOMAIN_COMPARISON
    );
  }
  return false;
}

/**
 * Relevance priority score for public page discovery (higher = crawled sooner).
 * Prioritizes homepage, services, products, locations, categories, case studies,
 * FAQs, and guides over low-value legal/archive/tag/pagination URLs.
 */
export function discoveryPriorityScore(url: string, depth: number, source: string): number {
  let score = Math.max(0, 100 - depth * 15);
  try {
    const parsed = new URL(url);
    const path = parsed.pathname.toLowerCase();
    if (path === '/' || path === '') return 200;

    const pageType = classifyPageType({ url, title: null, h1: [] });
    if (pageType === 'SERVICE' || pageType === 'PRODUCT') score += 45;
    else if (pageType === 'LOCATION' || pageType === 'CASE_STUDY') score += 40;
    else if (pageType === 'FAQ' || pageType === 'BLOG') score += 30;
    else if (pageType === 'ABOUT' || pageType === 'CONTACT') score += 15;
    else if (pageType === 'LEGAL') score -= 45;

    if (/\/(category|categories|collections|solutions|pricing|plans|features|industries)\b/.test(path)) {
      score += 35;
    }
    if (/\/(tag|tags|author|page\/\d+|archive|wp-json|feed|cart|checkout|login|register|account)\b/.test(path)) {
      score -= 50;
    }
    if (parsed.search && parsed.search.length > 1) {
      score -= 25;
    }
    if (source === 'homepage' || source === 'navigation') score += 15;
    else if (source === 'sitemap') score += 10;
  } catch {
    return score;
  }
  return score;
}
