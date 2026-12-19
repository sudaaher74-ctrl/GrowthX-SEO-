import { isBlockedOutcome } from '../crawler/page-outcome';
import {
  CrawlDiagnosticSummary,
  DiagnosticPageInput,
  DiagnosticRobotsBlockedInput,
  buildCrawlDiagnosticSummary,
  meetsDomainComparisonThreshold,
} from '../crawler/crawl-diagnostics';

/**
 * What one crawled site looks like, reduced to the handful of numbers a
 * competitor comparison actually turns on.
 *
 * Built from pages the crawler already stores, so nothing here needs a new
 * fetch. Kept as a plain shape with no Prisma types so the comparison logic
 * below can be tested without a database.
 */
export interface SiteProfile {
  domain: string;
  /** Null for a site that has never been crawled — not the same as a site with no pages. */
  crawledAt: Date | null;
  /** Reachable, non-blocked 2xx pages. */
  totalPages: number;
  /** Reachable, non-blocked 2xx pages without a noindex directive. */
  indexablePages: number;
  /** Pages blocked or rate-limited by a WAF/firewall (401/403/429 or blockedSuspected). */
  blockedPages: number;
  /** Pages by `pageType`, which is what makes "they have six city pages" answerable. */
  byType: Record<string, number>;
  pagesMissingMetaDescription: number;
  pagesMissingH1: number;
  pagesNoindex: number;
  pagesWithSchema: number;
  /** Real 4xx/5xx error pages (404, 410, 5xx) — excluding WAF/rate-limit blocks. */
  brokenLinks: number;
  /**
   * The crawl's own health score, 0-100, or null when the crawl did not
   * record one.
   *
   * Every crawl computes this and stores it on the job — competitors' crawls
   * included, since they run through the same crawler. Nothing read it for a
   * competitor, so the one number that most directly answers "how good is
   * their SEO?" was being computed and thrown away on every competitor sweep.
   */
  healthScore: number | null;
  /**
   * Open issues the crawl found, counted by severity.
   *
   * Deduplicated the same way the health score deduplicates them, so the
   * counts and the score describe the same set of problems. An empty record
   * means the crawl found none; it is not the same as a crawl that never ran,
   * which is what `crawledAt: null` says.
   */
  issuesBySeverity: Record<string, number>;
  // Content freshness is deliberately absent. The obvious implementation —
  // the newest blog page's crawledAt — is the date we fetched it, not the date
  // it was published, and the crawler stores no publish date. A field that
  // looks like freshness and is really crawl recency is worse than no field:
  // it would rank a stale site highly for having been crawled this morning.
  /** A sample URL per page type, so a finding can link to what was seen. */
  exampleUrlByType: Record<string, string>;
  /** Total attempted URLs (readable + redirected + blocked + failed). */
  attemptedPages?: number;
  /** Non-blocked failed/errored URLs (4xx/5xx/transport errors). */
  failedPages?: number;
  /** URLs disallowed by robots.txt. */
  robotsDisallowedPages?: number;
  /** Full structured crawl diagnostics, coverage confidence, and exact failure reasons. */
  diagnostics?: CrawlDiagnosticSummary;
}

export const EMPTY_PROFILE: Omit<SiteProfile, 'domain'> = {
  crawledAt: null,
  totalPages: 0,
  indexablePages: 0,
  blockedPages: 0,
  byType: {},
  pagesMissingMetaDescription: 0,
  pagesMissingH1: 0,
  pagesNoindex: 0,
  pagesWithSchema: 0,
  brokenLinks: 0,
  healthScore: null,
  issuesBySeverity: {},
  exampleUrlByType: {},
};

/** A crawled page, in the shape the profile builder needs. */
export interface ProfilePage {
  url: string;
  finalUrl?: string | null;
  statusCode: number;
  blockedSuspected?: boolean;
  fetchErrorKind?: string | null;
  discoverySource?: string | null;
  contentType?: string | null;
  statusChain?: unknown;
  title: string | null;
  metaDescription: string | null;
  robotsMeta: string | null;
  h1: string[];
  wordCount?: number | null;
  jsRequired?: boolean | null;
  pageType: string;
  crawledAt: Date;
  schemaCount: number;
  evidenceJson?: unknown;
}

/**
 * Folds a site's crawled pages into the comparison shape.
 *
 * Only non-blocked 2xx pages count towards coverage: a 404 or a soft-200 WAF
 * challenge page is not a real service page anyone can reach, and counting it
 * would invent coverage or pollute metadata counts. Similarly, WAF/rate-limit
 * responses (401/403/429 or blockedSuspected) are tracked in `blockedPages`
 * rather than miscounted as `brokenLinks`.
 */
export function buildSiteProfile(
  domain: string,
  pages: ProfilePage[],
  crawl?: {
    healthScore: number | null;
    issuesBySeverity: Record<string, number>;
    jobStatus?: string | null;
    jobErrorMessage?: string | null;
    pagesDiscovered?: number | null;
    robotsBlockedUrls?: DiagnosticRobotsBlockedInput[];
    lastSuccessfulCrawlAt?: Date | string | null;
    latestAttemptAt?: Date | string | null;
    usingHistoricalData?: boolean;
    latestRefreshFailure?: {
      at: string | null;
      category: CrawlDiagnosticSummary['primaryFailureCategory'];
      summary: string | null;
    } | null;
  },
): SiteProfile {
  const reachable = pages.filter(
    (page) => page.statusCode >= 200 && page.statusCode < 300 && !isBlockedOutcome(page.statusCode, page.blockedSuspected),
  );
  const blockedPages = pages.filter((page) => isBlockedOutcome(page.statusCode, page.blockedSuspected)).length;
  const brokenLinks = pages.filter(
    (page) => page.statusCode >= 400 && !isBlockedOutcome(page.statusCode, page.blockedSuspected),
  ).length;

  const byType: Record<string, number> = {};
  const exampleUrlByType: Record<string, string> = {};
  let pagesMissingMetaDescription = 0;
  let pagesMissingH1 = 0;
  let pagesNoindex = 0;
  let pagesWithSchema = 0;
  let crawledAt: Date | null = null;

  for (const page of reachable) {
    byType[page.pageType] = (byType[page.pageType] ?? 0) + 1;
    if (!exampleUrlByType[page.pageType]) exampleUrlByType[page.pageType] = page.url;

    if (!page.metaDescription?.trim()) pagesMissingMetaDescription++;
    if (!page.h1?.length) pagesMissingH1++;
    if (/noindex/i.test(page.robotsMeta ?? '')) pagesNoindex++;
    if (page.schemaCount > 0) pagesWithSchema++;

    if (!crawledAt || page.crawledAt > crawledAt) crawledAt = page.crawledAt;
  }

  const diagnosticPages: DiagnosticPageInput[] = pages.map((p) => ({
    url: p.url,
    finalUrl: p.finalUrl ?? p.url,
    statusCode: p.statusCode,
    blockedSuspected: p.blockedSuspected,
    fetchErrorKind: p.fetchErrorKind ?? null,
    discoverySource: p.discoverySource ?? null,
    contentType: p.contentType ?? null,
    statusChain: p.statusChain,
    title: p.title,
    wordCount: p.wordCount ?? null,
    jsRequired: p.jsRequired ?? null,
    evidenceJson: p.evidenceJson,
    crawledAt: p.crawledAt,
  }));

  const diagnostics = buildCrawlDiagnosticSummary({
    domain,
    jobStatus: crawl?.jobStatus ?? (pages.length > 0 ? 'COMPLETED' : null),
    jobErrorMessage: crawl?.jobErrorMessage ?? null,
    pagesDiscovered: crawl?.pagesDiscovered ?? pages.length,
    pages: diagnosticPages,
    robotsBlockedUrls: crawl?.robotsBlockedUrls,
    lastSuccessfulCrawlAt: crawl?.lastSuccessfulCrawlAt ?? crawledAt,
    latestAttemptAt: crawl?.latestAttemptAt ?? crawledAt,
    usingHistoricalData: crawl?.usingHistoricalData,
    latestRefreshFailure: crawl?.latestRefreshFailure ?? null,
  });

  // Never expose a numeric site health score when 0 readable pages exist or
  // coverage falls below the domain-comparison threshold.
  const eligibleScore =
    reachable.length > 0 && meetsDomainComparisonThreshold(diagnostics) ? (crawl?.healthScore ?? null) : null;

  return {
    domain,
    crawledAt,
    totalPages: reachable.length,
    indexablePages: Math.max(0, reachable.length - pagesNoindex),
    blockedPages: diagnostics.counts.blocked,
    attemptedPages: diagnostics.counts.attempted,
    failedPages: diagnostics.counts.failed,
    robotsDisallowedPages: diagnostics.counts.robotsDisallowed,
    byType,
    pagesMissingMetaDescription,
    pagesMissingH1,
    pagesNoindex,
    pagesWithSchema,
    brokenLinks,
    healthScore: eligibleScore,
    issuesBySeverity: reachable.length > 0 ? (crawl?.issuesBySeverity ?? {}) : {},
    exampleUrlByType,
    diagnostics,
  };
}

/** How many issues of a severity a crawl found, treating absent as zero. */
export function issuesOf(profile: SiteProfile, severity: string): number {
  return profile.issuesBySeverity[severity] ?? 0;
}

/** How many pages of a kind a site has, treating absent as zero. */
export function countOf(profile: SiteProfile, pageType: string): number {
  return profile.byType[pageType] ?? 0;
}

/** Reachable, non-blocked 2xx pages that do not carry a noindex directive. */
export function indexableOf(profile: SiteProfile): number {
  return Math.max(0, profile.totalPages - profile.pagesNoindex);
}
