import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../../database/prisma.service';
import { normalizeUrl, TrailingSlashPolicy } from '../url/url-normalizer';
import { canonicalUrl } from '../canonical-url';
import { isCrawlablePage, crawlExclusionReason } from '../crawlable';

/**
 * Why a discovered URL was not fetched.
 *
 * Every URL that leaves the inventory without a crawl result carries one of
 * these. A URL with no reason is a URL that vanished, which is the failure this
 * whole module exists to prevent.
 */
export type ExclusionReason =
  | 'queued'
  | 'crawl_budget_exceeded'
  | 'robots_blocked'
  | 'duplicate'
  | 'canonicalized'
  | 'invalid_url'
  | 'unsupported_content_type'
  | 'out_of_scope'
  | 'crawl_error'
  | 'timeout'
  | 'fetch_failed'
  | 'queue_failed'
  | 'crawl_trap'
  | 'parameter_variant'
  | 'skipped_by_configuration';

export interface InventoryAddition {
  url: string;
  source: string;
  sourceUrl?: string;
  depth?: number;
}

export interface CrawlOutcome {
  httpStatus?: number | null;
  contentType?: string | null;
  indexability?: string | null;
  canonicalUrl?: string | null;
  robotsAllowed?: boolean | null;
  rendered?: boolean;
  redirectTarget?: string | null;
  attempts?: number;
  reason?: string | null;
}

export interface InventoryMetrics {
  /**
   * Unique pages known to this crawl: one per page however many ways the site
   * spells its URL, and never a linked file.
   */
  urlsDiscovered: number;
  urlsQueued: number;
  urlsCrawled: number;
  notCrawled: number;
  failed: number;
  excluded: number;
  /** Extra spellings of a page (www/apex, http/https, trailing slash) folded into it. */
  duplicates: number;
  canonicalized: number;
  redirects: number;
  indexable: number;
  nonIndexable: number;
  renderedPages: number;
  statusBuckets: { ok: number; redirect: number; clientError: number; serverError: number; noResponse: number };
  /** Unique URLs per source. These overlap, so they do not sum to the total. */
  bySource: Record<string, number>;
  /** URLs credited to more than one source: the overlap in `bySource`. */
  multiSourceUrls: number;
  notCrawledReasons: Record<string, number>;
  /**
   * The uncrawled URLs themselves, with the sources that found them and the
   * reason each was not fetched — enough for a reader to check any total on
   * the dashboard against the rows behind it.
   */
  discoveredNotCrawled: Array<{ url: string; reason: string; sources: string[]; depth?: number }>;
  /**
   * Links to files — PDFs, images, documents. Recorded because the site links
   * them, but a file is not a page, so it is neither crawled nor counted as
   * a page that was missed.
   */
  filesLinked: number;
  linkedFiles: Array<{ url: string; sources: string[] }>;
}

/**
 * The crawl's canonical URL inventory.
 *
 * One row per unique normalized URL per crawl, holding every source that found
 * it and whatever became of it. It is deliberately not the queue: a URL enters
 * the inventory the moment it is discovered and stays there whatever happens
 * next, so "discovered" is a count of rows rather than an integer written once
 * at seed time and never revisited.
 *
 * That distinction is the bug this replaces. `CrawlJob.pagesDiscovered` was set
 * to the seed count before the first fetch and never touched again, so URLs
 * found in links while the crawl ran never reached the denominator. Coverage
 * was `crawled / seeds`, which on milquufresh.in meant 32 pages over a 29-URL
 * sitemap, clamped to 32/32, published as 100%.
 */
@Injectable()
export class UrlInventoryService {
  private readonly logger = new Logger(UrlInventoryService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Records discovered URLs, merging sources for ones already known.
   *
   * Returns the number of rows created, so a caller can tell a genuinely new
   * URL from one it has seen before without a second query. A URL that is
   * already present is never rewritten to a new source; the source is appended,
   * because a URL in both the sitemap and a nav menu was found by both.
   */
  async record(
    crawlJobId: string,
    additions: InventoryAddition[],
    options: { trailingSlash?: TrailingSlashPolicy } = {},
  ): Promise<{ added: number; merged: number; invalid: number }> {
    const result = { added: 0, merged: 0, invalid: 0 };

    // The first sighting of a URL in the batch is the one recorded; any later
    // sighting only credits its source, as a conflicting insert used to.
    const first = new Map<string, InventoryAddition>();
    const bySource = new Map<string, Set<string>>();
    let valid = 0;
    for (const addition of additions) {
      const normalized = normalizeUrl(addition.url, { trailingSlash: options.trailingSlash });
      if (!normalized) {
        // Not silently dropped: an unparseable href is recorded against the
        // page that carried it so the audit can show why it was never fetched.
        result.invalid++;
        continue;
      }
      valid++;
      if (!first.has(normalized)) first.set(normalized, addition);
      const urls = bySource.get(addition.source) ?? new Set<string>();
      urls.add(normalized);
      bySource.set(addition.source, urls);
    }
    if (first.size === 0) return result;

    // One insert for the batch, skipping URLs already known. It used to be one
    // insert per URL, failing on the unique constraint for every duplicate —
    // nearly all of them, since every page links to the same navigation — and
    // each failure was a round trip plus a multi-line `prisma:error` in the
    // log, enough to starve the health check on a small instance.
    try {
      const { count } = await this.prisma.crawlFrontier.createMany({
        data: [...first.entries()].map(([normalized, addition]) => ({
          crawlJobId,
          normalizedUrl: normalized,
          url: addition.url,
          depth: addition.depth ?? 0,
          discoverySource: addition.source,
          sources: [addition.source],
          sourceUrl: addition.sourceUrl,
          state: crawlExclusionReason(addition.url) ? 'SKIPPED' : 'PENDING',
          reason: crawlExclusionReason(addition.url) ?? 'queued',
        })),
        skipDuplicates: true,
      });
      result.added = count;
      result.merged = valid - count;
    } catch (err) {
      this.logger.warn(`Could not record ${first.size} URLs: ${(err as Error).message}`);
      if (process.env.CRAWL_FAIR_SCHEDULING === 'true') throw err;
      return result;
    }

    // Credit each source on the URLs that already existed. The guard makes it
    // a no-op for rows just created (they carry their source already) and
    // idempotent under concurrent workers, without a read-then-write race.
    for (const [source, urls] of bySource) {
      await this.prisma
        .$executeRaw`UPDATE "CrawlFrontier"
           SET "sources" = array_append("sources", ${source}),
               "updatedAt" = NOW()
           WHERE "crawlJobId" = ${crawlJobId}
             AND "normalizedUrl" = ANY(${[...urls]})
             AND NOT (${source} = ANY("sources"))`
        .catch(() => 0);
    }

    return result;
  }

  /** Marks URLs as handed to the queue, so a URL stuck before the queue is visible. */
  async markQueued(crawlJobId: string, normalizedUrls: string[]): Promise<void> {
    if (normalizedUrls.length === 0) return;
    await this.prisma.crawlFrontier
      .updateMany({
        where: { crawlJobId, normalizedUrl: { in: normalizedUrls }, state: { in: ['PENDING', 'IN_PROGRESS'] } },
        data: { queuedAt: new Date(), reason: 'queued' },
      })
      .catch(() => undefined);
  }

  /**
   * Records what a fetch produced.
   *
   * A redirect and a 404 are both crawl results, not absences: the URL stays in
   * the inventory under its own spelling with its status attached, and a
   * canonical pointing elsewhere never removes the URL that declared it.
   */
  async markCrawled(crawlJobId: string, normalizedUrl: string, outcome: CrawlOutcome): Promise<void> {
    await this.prisma.crawlFrontier
      .updateMany({
        where: { crawlJobId, normalizedUrl },
        data: {
          state: 'DONE',
          crawledAt: new Date(),
          httpStatus: outcome.httpStatus ?? null,
          contentType: outcome.contentType ?? null,
          indexability: outcome.indexability ?? null,
          canonicalUrl: outcome.canonicalUrl ?? null,
          robotsAllowed: outcome.robotsAllowed ?? null,
          rendered: outcome.rendered ?? false,
          redirectTarget: outcome.redirectTarget ?? null,
          attempts: outcome.attempts ?? 1,
          reason: outcome.reason ?? null,
        },
      })
      .catch(() => undefined);
  }

  /**
   * Marks a URL excluded, always with a reason.
   *
   * Never downgrades a URL that has already been fetched. The queue delivers a
   * task more than once — a retry, a lapsed lock, or the same URL discovered
   * again through a second source — and the crawler answers the repeat with
   * `duplicate`. Applied blindly that rewrote the row of a page that had been
   * crawled, status code and all, into "discovered, not crawled: duplicate".
   * A crawl of milquufresh.in ended with 31 pages on disk and only 25 URLs the
   * inventory would admit to having crawled, which is the same species of
   * silent miscount this module exists to prevent.
   *
   * `crawledAt: null` is the guard rather than the state, because it is the
   * fact that settles it: a URL with a crawl result is crawled, whatever a
   * later duplicate task says about it.
   */
  async markExcluded(crawlJobId: string, normalizedUrl: string, reason: ExclusionReason, detail?: Partial<CrawlOutcome>): Promise<void> {
    await this.prisma.crawlFrontier
      .updateMany({
        where: { crawlJobId, normalizedUrl, crawledAt: null },
        data: {
          state: reason === 'crawl_error' || reason === 'timeout' || reason === 'fetch_failed' ? 'FAILED' : 'SKIPPED',
          reason,
          robotsAllowed: detail?.robotsAllowed ?? undefined,
          httpStatus: detail?.httpStatus ?? undefined,
          canonicalUrl: detail?.canonicalUrl ?? undefined,
        },
      })
      .catch(() => undefined);
  }

  /**
   * The crawl's reconciliation figures, read off the inventory rows themselves.
   *
   * Nothing here is derived from a counter kept elsewhere, which is the point:
   * the numbers on the dashboard and the rows in the URL table are the same
   * data, so they cannot disagree.
   */
  async metrics(crawlJobId: string): Promise<InventoryMetrics> {
    const rows = await this.prisma.crawlFrontier.findMany({
      where: { crawlJobId },
      select: {
        normalizedUrl: true,
        url: true,
        state: true,
        reason: true,
        sources: true,
        discoverySource: true,
        httpStatus: true,
        indexability: true,
        canonicalUrl: true,
        redirectTarget: true,
        rendered: true,
        queuedAt: true,
        crawledAt: true,
      },
    });

    return summariseInventory(rows);
  }
}

export interface InventoryRow {
  normalizedUrl: string;
  url: string;
  state: string;
  reason: string | null;
  sources: string[];
  discoverySource: string;
  httpStatus: number | null;
  indexability: string | null;
  canonicalUrl: string | null;
  redirectTarget: string | null;
  rendered: boolean;
  queuedAt: Date | null;
  crawledAt: Date | null;
}

/**
 * Turns inventory rows into the figures the dashboard shows.
 *
 * Pure, so the reconciliation it produces can be tested without a database and
 * asserted to balance: crawled + notCrawled == discovered, always.
 *
 * Counted per page, not per spelling. The inventory keeps one row per
 * normalized URL, and a site routinely spells one page several ways: the
 * sitemap of aivaenterprises.com lists www.aivaenterprises.com/about while
 * every link on the site points at aivaenterprises.com/about. The crawler
 * already fetches such a page once (its visit key drops the www), so counting
 * rows reported 72 "discovered" URLs and 37 "not crawled" for a 35-page site
 * whose 35 pages had all been crawled — the other spelling of each page, and
 * a brochure PDF, left sitting as "queued". Rows are grouped by the same page
 * identity the crawler deduplicates with, and linked files are reported apart.
 */
export function summariseInventory(rows: InventoryRow[]): InventoryMetrics {
  const bySource: Record<string, number> = {};
  const notCrawledReasons: Record<string, number> = {};
  const discoveredNotCrawled: Array<{ url: string; reason: string; sources: string[] }> = [];
  const linkedFiles: Array<{ url: string; sources: string[] }> = [];

  let urlsDiscovered = 0;
  let urlsQueued = 0;
  let urlsCrawled = 0;
  let failed = 0;
  let excluded = 0;
  let duplicates = 0;
  let canonicalized = 0;
  let redirects = 0;
  let indexable = 0;
  let nonIndexable = 0;
  let renderedPages = 0;
  let multiSourceUrls = 0;
  let filesLinked = 0;

  const statusBuckets = { ok: 0, redirect: 0, clientError: 0, serverError: 0, noResponse: 0 };

  // Grouped in first-seen order, so lists read in the order URLs were found.
  const groups = new Map<string, InventoryRow[]>();
  for (const row of rows) {
    const key = canonicalUrl(row.normalizedUrl);
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }

  const wasCrawled = (row: InventoryRow) => row.state === 'DONE' || row.crawledAt !== null;

  for (const group of groups.values()) {
    // A row written before `sources` existed still has its original source.
    const unique = [...new Set(group.flatMap((row) => (row.sources.length > 0 ? row.sources : [row.discoverySource])))];
    const crawled = group.find(wasCrawled);

    // A file the site links to. Never fetched on purpose (see crawlable.ts),
    // or fetched and found not to be HTML; either way not a page.
    const isFile =
      !crawled &&
      group.every((row) => !isCrawlablePage(row.normalizedUrl) || row.reason === 'unsupported_content_type');
    if (isFile) {
      filesLinked++;
      if (linkedFiles.length < 500) linkedFiles.push({ url: group[0].url, sources: unique });
      continue;
    }

    urlsDiscovered++;
    duplicates += group.length - 1;
    for (const source of unique) bySource[source] = (bySource[source] || 0) + 1;
    if (unique.length > 1) multiSourceUrls++;
    if (group.some((row) => row.queuedAt)) urlsQueued++;

    if (crawled) {
      urlsCrawled++;
      if (group.some((row) => row.rendered)) renderedPages++;
      const status = crawled.httpStatus;
      if (status === null || status === undefined || status === 0) statusBuckets.noResponse++;
      else if (status >= 500) statusBuckets.serverError++;
      else if (status >= 400) statusBuckets.clientError++;
      else if (status >= 300) {
        statusBuckets.redirect++;
        redirects++;
      } else statusBuckets.ok++;

      if (crawled.indexability === 'INDEXABLE') indexable++;
      else if (crawled.indexability === 'NOT_INDEXABLE') nonIndexable++;

      // A canonical that points to another page is recorded against the URL
      // that declared it. The URL itself is never removed. One that points at
      // another spelling of the same page is not a canonicalization.
      // Pages with UNKNOWN indexability (e.g. conflicting canonicals or unrendered)
      // are excluded from confirmed canonicalization.
      if (
        crawled.canonicalUrl &&
        crawled.indexability !== 'UNKNOWN' &&
        canonicalUrl(crawled.canonicalUrl) !== canonicalUrl(crawled.normalizedUrl)
      ) {
        canonicalized++;
      }
      continue;
    }

    // Everything below is a page discovered and not crawled, and every one of
    // them carries a reason. The most specific one any spelling carries wins:
    // "robots_blocked" on one spelling explains the page better than
    // "queued" on another. `queued` is the honest answer for a page the
    // crawl simply never got to.
    const explained =
      group.find((row) => row.reason && row.reason !== 'queued' && row.reason !== 'duplicate') ??
      group.find((row) => row.reason === 'duplicate') ??
      group[0];
    const reason = explained.reason || 'queued';
    notCrawledReasons[reason] = (notCrawledReasons[reason] || 0) + 1;
    if (discoveredNotCrawled.length < 500) discoveredNotCrawled.push({ url: explained.url, reason, sources: unique });

    if (explained.state === 'FAILED') failed++;
    else if (explained.state === 'SKIPPED') excluded++;
    if (reason === 'canonicalized') canonicalized++;
  }

  return {
    urlsDiscovered,
    urlsQueued,
    urlsCrawled,
    notCrawled: urlsDiscovered - urlsCrawled,
    failed,
    excluded,
    duplicates,
    canonicalized,
    redirects,
    indexable,
    nonIndexable,
    renderedPages,
    statusBuckets,
    bySource,
    multiSourceUrls,
    notCrawledReasons,
    discoveredNotCrawled,
    filesLinked,
    linkedFiles,
  };
}
