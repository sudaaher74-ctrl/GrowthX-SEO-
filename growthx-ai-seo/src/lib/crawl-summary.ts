/**
 * Shared with the crawler (`growthx-ai-crawler/src/modules/crawler/crawl-summary.ts`).
 *
 * Kept identical to the backend so Website Audit tabs, Dashboard, Reports,
 * and PDF exports always reconcile to the exact same population counts and
 * health score rules.
 */
type Indexability = 'INDEXABLE' | 'NOT_INDEXABLE' | 'UNKNOWN';

export function isBlockedOutcome(
  statusCode: number | null | undefined,
  blockedSuspected: boolean | null | undefined,
): boolean {
  if (blockedSuspected) return true;
  return statusCode === 401 || statusCode === 403 || statusCode === 429;
}

export interface SummaryPage {
  url: string;
  statusCode?: number | null;
  statusChain?: unknown;
  indexability?: string | null;
  blockedSuspected?: boolean | null;
  jsRequired?: boolean | null;
  discoverySource?: string | null;
  fetchFailed?: boolean;
}

export interface SummaryIssue {
  issueType: string;
  severity: string;
  confidence?: string | null;
  affectedUrl?: string | null;
}

export interface CoreWebVitals {
  lcpMs: number | null;
  inpMs: number | null;
  cls: number | null;
  /** "No data" is a real state. A missing metric is never a pass. */
  status: 'Good' | 'Needs Work' | 'Poor' | 'No data';
  pagesMeasured: number;
}

export interface HealthScorePenaltyRow {
  severity: string;
  count: number;
  penalty: number;
  normalizedPoints: number;
}

export interface HealthScoreBreakdown {
  /** Numeric 0–100 score, or null when the score-eligible HTTP-response sample is insufficient. */
  score: number | null;
  status: 'SCORED' | 'INSUFFICIENT_DATA';
  insufficientDataReason: string | null;
  pagesAttempted: number;
  pagesScored: number;
  pagesExcluded: number;
  coverageRatio: number;
  formula: string;
  weights: Record<string, number>;
  confidenceMultipliers: Record<string, number>;
  maxPenaltyPerUrl: number;
  excludedCategories: string[];
  penalties: HealthScorePenaltyRow[];
  totalPenalty: number;
  normalizedPenalty: number;
  note: string;
}

export interface DiscoveredNotCrawledUrl {
  url: string;
  reason: string;
  sources?: string[];
}

export interface CrawlDiscoveryMetrics {
  urlsDiscovered?: number;
  urlsQueued?: number;
  urlsCrawled?: number;
  failed?: number;
  duplicates?: number;
  canonicalized?: number;
  filesLinked?: number;
  bySource?: Record<string, number>;
  discoveryEvents?: Record<string, number>;
  multiSourceUrls?: number;
  renderedPages?: number;
  renderingEnabled?: boolean;
  discoveredNotCrawled?: DiscoveredNotCrawledUrl[];
}

export interface CrawlPopulationReconciliation {
  discovered: number;
  notFetched: number;
  attempted: number;
  fetchedWithResponse: number;
  successful: number;
  redirected: number;
  blocked: number;
  errored: number;
  unreachable: number;
  excludedFiles: number;
  deduplicated: number;
  canonicalized: number;
  indexable: number;
  nonIndexable: number;
  indexabilityUnknown: number;
  indexableAssessed: number;
  attemptedReconciles: boolean;
  discoveryReconciles: boolean;
  indexabilityReconciles: boolean;
  reconciliationNote: string | null;
}

export interface CrawlSummary {
  pagesCrawled: number;
  successful: number;
  redirected: number;
  errored: number;
  blocked: number;
  unreachable: number;
  indexable: number;
  nonIndexable: number;
  indexabilityUnknown: number;
  indexableAssessed: number;
  indexablePercent: number;
  indexableShareOfAttempted: number;
  crawlablePercent: number;
  readableCoveragePercent: number | null;
  jsRequiredPages: number;
  bySource: Record<string, number>;
  coreWebVitals: CoreWebVitals;
  health: HealthScoreBreakdown;
  reconciliation: CrawlPopulationReconciliation;
  urlsDiscovered: number;
  urlsQueued: number;
  urlsCrawled: number;
  notCrawled: number;
  coveragePercent: number | null;
  failed: number;
  duplicates: number;
  canonicalized: number;
  discoveryEvents?: Record<string, number>;
  multiSourceUrls: number;
  renderedPages: number;
  javascriptDomScanned: boolean;
  discoveredNotCrawled: DiscoveredNotCrawledUrl[];
}

export const HEALTH_SEVERITY_WEIGHTS: Readonly<Record<string, number>> = {
  CRITICAL: 20,
  HIGH: 8,
  MEDIUM: 3,
  LOW: 1,
};

export const HEALTH_CONFIDENCE_MULTIPLIERS: Readonly<Record<string, number>> = {
  CONFIRMED: 1,
  LIKELY: 0.8,
  ADVISORY: 0.5,
};

export const HEALTH_MAX_PENALTY_PER_URL = 20;
export const MIN_SCORABLE_COVERAGE_RATIO = 0.25;
export const MIN_ATTEMPTED_FOR_COVERAGE_GATE = 10;

export const NON_SEO_CRAWL_OUTCOME_ISSUES = new Set([
  'FETCH_BLOCKED_SUSPECTED',
  'FETCH_FAILED',
  'RENDER_UNAVAILABLE',
]);

export function computeCrawlSummary(params: {
  pages: SummaryPage[];
  issues: SummaryIssue[];
  performance?: Array<{ lcpMs?: number | null; inpMs?: number | null; clsScore?: number | null }>;
  discoveryMetrics?: CrawlDiscoveryMetrics;
}): CrawlSummary {
  const { pages, issues } = params;

  const isUnreachable = (p: SummaryPage) =>
    p.fetchFailed === true || typeof p.statusCode !== 'number' || p.statusCode < 200;
  const isBlocked = (p: SummaryPage) =>
    !isUnreachable(p) && isBlockedOutcome(p.statusCode, p.blockedSuspected);
  const isErrored = (p: SummaryPage) =>
    !isUnreachable(p) && !isBlocked(p) && typeof p.statusCode === 'number' && p.statusCode >= 400;
  const isRedirected = (p: SummaryPage) =>
    !isUnreachable(p) && !isBlocked(p) && !isErrored(p) && typeof p.statusCode === 'number' && p.statusCode >= 300 && p.statusCode < 400;
  const isSuccessful = (p: SummaryPage) =>
    !isUnreachable(p) && !isBlocked(p) && !isErrored(p) && !isRedirected(p) && typeof p.statusCode === 'number' && p.statusCode >= 200 && p.statusCode < 300;

  let successful = 0;
  let redirected = 0;
  let blocked = 0;
  let errored = 0;
  let unreachable = 0;

  for (const p of pages) {
    if (isUnreachable(p)) unreachable++;
    else if (isBlocked(p)) blocked++;
    else if (isErrored(p)) errored++;
    else if (isRedirected(p)) redirected++;
    else if (isSuccessful(p)) successful++;
    else unreachable++;
  }

  const isUnassessed = (p: SummaryPage) => isUnreachable(p) || isBlocked(p);
  let indexable = 0;
  let nonIndexable = 0;
  let indexabilityUnknown = 0;
  for (const p of pages) {
    if (isUnassessed(p)) {
      indexabilityUnknown++;
    } else if ((p.indexability as Indexability) === 'INDEXABLE') {
      indexable++;
    } else if ((p.indexability as Indexability) === 'NOT_INDEXABLE') {
      nonIndexable++;
    } else {
      indexabilityUnknown++;
    }
  }
  const indexableAssessed = indexable + nonIndexable;

  const bySource: Record<string, number> = {};
  if (params.discoveryMetrics?.bySource) {
    Object.assign(bySource, params.discoveryMetrics.bySource);
  } else {
    for (const page of pages) {
      const source = page.discoverySource || 'unknown';
      bySource[source] = (bySource[source] || 0) + 1;
    }
  }

  const scorablePages = pages.filter((p) => !isUnreachable(p) && !isBlocked(p));
  const excludedUrls = new Set(pages.filter((p) => isUnreachable(p) || isBlocked(p)).map((p) => p.url));
  const scorableIssues = issues.filter(
    (i) =>
      !NON_SEO_CRAWL_OUTCOME_ISSUES.has((i.issueType || '').toUpperCase()) &&
      (!i.affectedUrl || !excludedUrls.has(i.affectedUrl)),
  );

  const attempted = pages.length;
  const urlsCrawled = params.discoveryMetrics?.urlsCrawled ?? attempted;

  const reportedDiscovered = params.discoveryMetrics?.urlsDiscovered;
  const urlsDiscovered =
    reportedDiscovered === undefined || reportedDiscovered === null
      ? Math.max(attempted, urlsCrawled)
      : Math.max(reportedDiscovered, urlsCrawled);

  const urlsQueued = params.discoveryMetrics?.urlsQueued ?? urlsDiscovered;
  const failed = params.discoveryMetrics?.failed ?? (errored + unreachable);
  const duplicates = params.discoveryMetrics?.duplicates ?? 0;
  const canonicalized = params.discoveryMetrics?.canonicalized ?? 0;
  const excludedFiles = params.discoveryMetrics?.filesLinked ?? 0;
  const discoveredNotCrawled = params.discoveryMetrics?.discoveredNotCrawled ?? [];

  const notCrawled = Math.max(0, urlsDiscovered - urlsCrawled);
  const coveragePercent = urlsDiscovered > 0 ? Math.round((urlsCrawled / urlsDiscovered) * 100) : null;
  const responsePages = successful + redirected;
  const readableCoveragePercent = urlsDiscovered > 0 ? Math.round((successful / urlsDiscovered) * 100) : null;

  const renderedPages = params.discoveryMetrics?.renderedPages ?? pages.filter((p) => p.jsRequired === true).length;
  const javascriptDomScanned = params.discoveryMetrics?.renderingEnabled ?? renderedPages > 0;

  const fetchedWithResponse = successful + redirected + blocked + errored;
  const attemptedReconciles = successful + redirected + blocked + errored + unreachable === attempted;
  const discoveryReconciles = urlsCrawled + notCrawled === urlsDiscovered;
  const indexabilityReconciles = indexable + nonIndexable + indexabilityUnknown === attempted;

  const noteParts: string[] = [];
  if (urlsCrawled !== attempted) {
    noteParts.push(
      `Crawl inventory recorded ${urlsCrawled.toLocaleString()} crawled URLs while ${attempted.toLocaleString()} page rows are loaded in this view.`,
    );
  }
  if (notCrawled > 0) {
    noteParts.push(
      `${notCrawled.toLocaleString()} discovered URLs were not fetched (remaining frontier, crawl cap, or exclusions).`,
    );
  }
  if (blocked > 0 || unreachable > 0) {
    noteParts.push(
      `${(blocked + unreachable).toLocaleString()} attempted URLs (${blocked.toLocaleString()} fetch-refused, ${unreachable.toLocaleString()} unreachable) could not be read and are excluded from page-quality scoring.`,
    );
  }
  if (excludedFiles > 0) {
    noteParts.push(`${excludedFiles.toLocaleString()} linked non-HTML files were excluded before crawling.`);
  }

  const reconciliation: CrawlPopulationReconciliation = {
    discovered: urlsDiscovered,
    notFetched: notCrawled,
    attempted,
    fetchedWithResponse,
    successful,
    redirected,
    blocked,
    errored,
    unreachable,
    excludedFiles,
    deduplicated: duplicates,
    canonicalized,
    indexable,
    nonIndexable,
    indexabilityUnknown,
    indexableAssessed,
    attemptedReconciles,
    discoveryReconciles,
    indexabilityReconciles,
    reconciliationNote: noteParts.length > 0 ? noteParts.join(' ') : null,
  };

  return {
    pagesCrawled: attempted,
    successful,
    redirected,
    errored,
    blocked,
    unreachable,
    indexable,
    nonIndexable,
    indexabilityUnknown,
    indexableAssessed,
    indexablePercent: indexableAssessed > 0 ? Math.round((indexable / indexableAssessed) * 100) : 0,
    indexableShareOfAttempted: attempted > 0 ? Math.round((indexable / attempted) * 100) : 0,
    crawlablePercent: attempted > 0 ? Math.round((responsePages / attempted) * 100) : 0,
    readableCoveragePercent,
    jsRequiredPages: pages.filter((p) => p.jsRequired === true).length,
    bySource,
    coreWebVitals: summariseCoreWebVitals(params.performance || []),
    health: computeHealth(scorableIssues, scorablePages.length, attempted - scorablePages.length),
    reconciliation,
    urlsDiscovered,
    urlsQueued,
    urlsCrawled,
    notCrawled,
    coveragePercent,
    failed,
    duplicates,
    canonicalized,
    discoveryEvents: params.discoveryMetrics?.discoveryEvents,
    multiSourceUrls: params.discoveryMetrics?.multiSourceUrls ?? 0,
    renderedPages,
    javascriptDomScanned,
    discoveredNotCrawled,
  };
}

export function summariseCoreWebVitals(rows: Array<{ lcpMs?: number | null; inpMs?: number | null; clsScore?: number | null }>): CoreWebVitals {
  const measured = rows.filter((r) => r.lcpMs != null || r.inpMs != null || r.clsScore != null);
  const average = (pick: (r: (typeof rows)[number]) => number | null | undefined): number | null => {
    const values = measured.map(pick).filter((v): v is number => typeof v === 'number');
    return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
  };

  const lcpMs = average((r) => r.lcpMs);
  const inpMs = average((r) => r.inpMs);
  const cls = average((r) => r.clsScore);

  if (lcpMs === null && inpMs === null && cls === null) {
    return { lcpMs: null, inpMs: null, cls: null, status: 'No data', pagesMeasured: 0 };
  }

  const poor = (lcpMs != null && lcpMs > 4000) || (inpMs != null && inpMs > 500) || (cls != null && cls > 0.25);
  const needsWork = (lcpMs != null && lcpMs > 2500) || (inpMs != null && inpMs > 200) || (cls != null && cls > 0.1);

  return {
    lcpMs,
    inpMs,
    cls,
    status: poor ? 'Poor' : needsWork ? 'Needs Work' : 'Good',
    pagesMeasured: measured.length,
  };
}

export function computeHealth(issues: SummaryIssue[], pagesScored: number, pagesExcluded: number): HealthScoreBreakdown {
  const pagesAttempted = pagesScored + pagesExcluded;
  const coverageRatio = pagesAttempted > 0 ? pagesScored / pagesAttempted : 0;
  const denominatorPages = Math.max(1, pagesScored);
  const maxPossiblePenalty = denominatorPages * HEALTH_MAX_PENALTY_PER_URL;

  const excludedCategories = [
    'Fetch-refused URLs (HTTP 401/403/429 or challenge responses)',
    'Unreachable URLs (DNS/network timeouts with no HTTP response)',
    'Crawler transport/render diagnostics (FETCH_BLOCKED_SUSPECTED, FETCH_FAILED, RENDER_UNAVAILABLE)',
  ];
  const formula = 'Score = 100 - ((sum of per-URL capped penalties) / (pagesScored × 20)) × 100';

  const seen = new Set<string>();
  const perUrl = new Map<string, number>();
  const bySeverity = new Map<string, { count: number; penalty: number }>();

  for (const issue of issues) {
    if (NON_SEO_CRAWL_OUTCOME_ISSUES.has((issue.issueType || '').toUpperCase())) continue;
    const key = `${issue.affectedUrl || ''}::${issue.issueType}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const sev = (issue.severity || 'LOW').toUpperCase();
    const weight = HEALTH_SEVERITY_WEIGHTS[sev] ?? 1;
    const multiplier = HEALTH_CONFIDENCE_MULTIPLIERS[(issue.confidence || 'CONFIRMED').toUpperCase()] ?? 1;
    const penalty = weight * multiplier;

    const urlKey = issue.affectedUrl || '(site)';
    const spent = perUrl.get(urlKey) || 0;
    const allowed = Math.max(0, Math.min(penalty, HEALTH_MAX_PENALTY_PER_URL - spent));
    perUrl.set(urlKey, spent + allowed);

    const bucket = bySeverity.get(sev) || { count: 0, penalty: 0 };
    bucket.count += 1;
    bucket.penalty += allowed;
    bySeverity.set(sev, bucket);
  }

  const totalPenalty = [...perUrl.values()].reduce((a, b) => a + b, 0);
  const normalised = maxPossiblePenalty > 0 ? (totalPenalty / maxPossiblePenalty) * 100 : 0;
  const penalties: HealthScorePenaltyRow[] = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'].map((severity) => {
    const raw = bySeverity.get(severity) || { count: 0, penalty: 0 };
    const normPts = maxPossiblePenalty > 0 ? (raw.penalty / maxPossiblePenalty) * 100 : 0;
    return {
      severity,
      count: raw.count,
      penalty: Math.round(raw.penalty * 10) / 10,
      normalizedPoints: Math.round(normPts * 10) / 10,
    };
  });

  const insufficientByEmpty = pagesScored <= 0;
  const insufficientByLowCoverage =
    pagesAttempted >= MIN_ATTEMPTED_FOR_COVERAGE_GATE && coverageRatio < MIN_SCORABLE_COVERAGE_RATIO;

  if (insufficientByEmpty || insufficientByLowCoverage) {
    const pct = Math.round(coverageRatio * 100);
    const insufficientDataReason =
      pagesAttempted === 0
        ? 'No pages have been crawled yet, so no health score can be calculated.'
        : insufficientByEmpty
          ? `0 of ${pagesAttempted.toLocaleString()} attempted URLs returned a readable response (${pagesExcluded.toLocaleString()} refused or unreachable). Numeric score suppressed until pages can be fetched.`
          : `Only ${pagesScored.toLocaleString()} of ${pagesAttempted.toLocaleString()} attempted URLs (${pct}%) were readable (${pagesExcluded.toLocaleString()} refused or unreachable — below the ${Math.round(MIN_SCORABLE_COVERAGE_RATIO * 100)}% minimum sample). Numeric score suppressed to avoid an unrepresentative rating.`;

    return {
      score: null,
      status: 'INSUFFICIENT_DATA',
      insufficientDataReason,
      pagesAttempted,
      pagesScored,
      pagesExcluded,
      coverageRatio: Math.round(coverageRatio * 1000) / 1000,
      formula,
      weights: { ...HEALTH_SEVERITY_WEIGHTS },
      confidenceMultipliers: { ...HEALTH_CONFIDENCE_MULTIPLIERS },
      maxPenaltyPerUrl: HEALTH_MAX_PENALTY_PER_URL,
      excludedCategories,
      penalties,
      totalPenalty: Math.round(totalPenalty * 10) / 10,
      normalizedPenalty: Math.round(normalised * 10) / 10,
      note: insufficientDataReason,
    };
  }

  const score = Math.max(0, Math.min(100, Math.round(100 - normalised)));

  return {
    score,
    status: 'SCORED',
    insufficientDataReason: null,
    pagesAttempted,
    pagesScored,
    pagesExcluded,
    coverageRatio: Math.round(coverageRatio * 1000) / 1000,
    formula,
    weights: { ...HEALTH_SEVERITY_WEIGHTS },
    confidenceMultipliers: { ...HEALTH_CONFIDENCE_MULTIPLIERS },
    maxPenaltyPerUrl: HEALTH_MAX_PENALTY_PER_URL,
    excludedCategories,
    penalties,
    totalPenalty: Math.round(totalPenalty * 10) / 10,
    normalizedPenalty: Math.round(normalised * 10) / 10,
    note:
      pagesExcluded > 0
        ? `${pagesExcluded.toLocaleString()} URL(s) we could not fetch were excluded from the score, so crawl-access failures are not counted as SEO defects.`
        : `All ${pagesScored.toLocaleString()} fetched pages were scored.`,
  };
}
