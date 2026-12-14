import { ForbiddenException, HttpException, HttpStatus, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { claimScope, isClaimScope, isCompetitorScope, isOwnOrClaimScope, OWN_SCOPE } from './website-scope';
import { StorageService } from '../../storage/storage.service';
import * as cheerio from 'cheerio';
import { QueueService, CrawlJobPayload, PageFetchPayload } from '../queue/queue.service';
import { RobotsService } from '../robots/robots.service';
import { SitemapService } from '../sitemap/sitemap.service';
import { FetcherService } from './fetcher.service';
import { classifyPageIntent, classifyPageType } from './page-type';
import { detectProductSignals } from './product-detector';
import { isCrawlablePage, isHtmlResponse, crawlExclusionReason } from './crawlable';
import { isDiscoveryParameterVariant } from '../../config/issueRules';
import { blockedHostname } from '../security/ssrf';
import { MetricsService } from '../observability/metrics.service';
import { HtmlExtractorService } from '../extractor/html-extractor.service';
import { ImageAnalyzerService } from '../analyzer/image-analyzer.service';
import { LinkAnalyzerService } from '../analyzer/link-analyzer.service';
import { SchemaValidatorService } from '../analyzer/schema-validator.service';
import { ContentAnalyzerService } from '../analyzer/content-analyzer.service';
import { PerformanceService } from '../performance/performance.service';
import { IssueEngineService } from '../issues/issue-engine.service';
import { GraphService } from '../graph/graph.service';
import { CrawlerGateway } from '../socket/crawler.gateway';
import { FetchService, FetchOutcome, REIGEL_CRAWLER_UA } from './fetch/fetch.service';
import { HostPacer } from './host-pacer';
import { createHash } from 'crypto';
import { PageRetry, PageAttempt, retryDelay } from './page-retry';
import { isHomepageUrl } from './page-policy';
import { DiscoveryService, SitemapFinding } from './discovery/discovery.service';
import { ParsedRobots } from './discovery/robots-txt';
import { computeIndexability } from './indexability';
import { computeCrawlSummary } from './crawl-summary';
import { isBlockedOutcome } from './page-outcome';
import { UrlInventoryService } from './inventory/url-inventory.service';
import { extractUrlsFromJsonLd } from './page-extract';
import { isInternalTargetUrl } from './url/url-normalizer';
import { findAll, issueKey, responseStats } from './crawl-completion';
import { CrawlJobState } from './crawl-job-state';
import { CrawlFindingsRecorder } from './crawl-findings-recorder';
import { crawlStateRetentionSeconds } from './crawl-state-retention';
import { analyzeCanonicalAndHost, analyzeUrlParameters, detectCrawlTrap, extractHttpHeaderCanonical } from './canonical-parameter.util';

/**
 * Ceiling on the HTML kept per page, per column.
 *
 * rawHtml and renderedHtml exist so the two can be compared, and the
 * comparison only needs the head and the top of the body. Storing both in
 * full for a 500-page crawl runs to hundreds of megabytes against a database
 * whose whole allowance is a gigabyte, so both are capped.
 */
const MAX_STORED_HTML_BYTES = Number(process.env.MAX_STORED_HTML_BYTES || 128 * 1024);

function capHtml(html: string | undefined): string | undefined {
  if (!html) return undefined;
  return html.length <= MAX_STORED_HTML_BYTES ? html : `${html.slice(0, MAX_STORED_HTML_BYTES)}\n<!-- truncated by the crawler -->`;
}

/** Notified after a crawl job has finished and its results are stored. */
export type CrawlCompletionHandler = (jobId: string, websiteId: string) => Promise<void>;

@Injectable()
export class CrawlerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(CrawlerService.name);
  private readonly completionHandlers: CrawlCompletionHandler[] = [];
  /** What the crawl remembers between pages; see CrawlJobState. */
  private readonly state: CrawlJobState;
  /** Writes the issues, catalog products and social profiles a crawl finds. */
  private readonly recorder: CrawlFindingsRecorder;

  /**
   * How long a job may go without recording a page before it is treated as
   * abandoned. Comfortably longer than a slow page fetch plus its retries, so a
   * crawl that is merely slow is never cut short.
   */
  private static readonly STALL_TIMEOUT_MS = 5 * 60 * 1000;
  private static readonly STALL_SWEEP_INTERVAL_MS = 2 * 60 * 1000;
  /**
   * How long a crawl BullMQ still holds work for may go without progress
   * before it is closed anyway. Its work is only waiting its turn, so this is
   * a backstop for work that is queued but never runs, not a performance limit.
   */
  private static readonly QUEUED_MAX_IDLE_MS = Number(process.env.CRAWL_QUEUED_MAX_IDLE_MS ?? 6 * 60 * 60 * 1000);
  private stallSweep?: NodeJS.Timeout;
  private startupSweep?: NodeJS.Timeout;

  /**
   * Crawl-job statuses, briefly cached, so abandoned work can be dropped
   * without a database round trip per queued URL.
   *
   * `page-fetch` is one queue shared by every crawl, and a job outlives the
   * crawl that enqueued it: a crawl that is cancelled, fails, or is closed out
   * by the stall sweep leaves its remaining URLs in the queue, and nothing
   * removed them. Production accumulated 18,000 such URLs across 38 finished
   * crawls. Because rendering is capped at one page at a time on a small
   * instance, the queue drains at roughly two pages a minute, so that backlog
   * represents days of work — and a newly requested crawl sits behind all of
   * it, records nothing within the stall timeout, and is marked FAILED. The
   * symptom is a crawler that appears broken while it is in fact busy doing
   * work nobody is waiting for.
   *
   * A short TTL is the point: long enough that draining a large backlog costs
   * a handful of queries rather than thousands, short enough that a crawl
   * cancelled mid-flight stops within seconds.
   */
  private readonly jobStatusCache = new Map<string, { status: string; readAt: number }>();
  private readonly activeMetricJobs = new Set<string>();
  /** Spaces requests to one website by its politeness delay. See HostPacer. */
  private readonly pacer = new HostPacer(Date.now, undefined, () => this.queue.getRedisClient?.());
  /** Tracks per-crawl auto-PSI trigger counts so sitemaps do not blast PSI on every seed URL. */
  private readonly psiTriggeredPerJob = new Map<string, Set<string>>();
  /** Caches whether a website's business profile is quote-based B2B for schema validation. */
  private readonly websiteB2bCache = new Map<string, { isB2B: boolean; cachedAt: number }>();
  private static readonly JOB_STATUS_TTL_MS = 10 * 1000;
  private static readonly MAX_AUTO_PSI_PER_JOB = Number(process.env.CRAWL_MAX_AUTO_PSI_PAGES || 6);


  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly queue: QueueService,
    private readonly robots: RobotsService,
    private readonly sitemap: SitemapService,
    private readonly fetcher: FetcherService,
    private readonly fetchSvc: FetchService,
    private readonly discovery: DiscoveryService,
    private readonly metrics: MetricsService,
    private readonly htmlExtractor: HtmlExtractorService,
    private readonly imageAnalyzer: ImageAnalyzerService,
    private readonly linkAnalyzer: LinkAnalyzerService,
    private readonly schemaValidator: SchemaValidatorService,
    private readonly contentAnalyzer: ContentAnalyzerService,
    private readonly performanceService: PerformanceService,
    private readonly issueEngine: IssueEngineService,
    private readonly graphService: GraphService,
    private readonly crawlerGateway: CrawlerGateway,
    private readonly inventory: UrlInventoryService,
  ) {
    this.state = new CrawlJobState(queue);
    this.recorder = new CrawlFindingsRecorder(prisma, this.state);
  }

  /**
   * Initiates a new crawl job for a verified website
   */
  onModuleInit(): void {
    // The first sweep waits out a full stall window after boot.
    //
    // It used to run the moment the process started. But a job's `updatedAt`
    // stops moving whenever no process is running, so after a deploy, a crash,
    // or a free instance waking from sleep, every queued crawl looked idle for
    // however long the process had been down. Every one of them was marked
    // FAILED at boot ("Abandoned before any page was crawled"), and then the
    // workers, which were resuming exactly that work from Redis, dropped it
    // because the crawl was already finished.
    //
    // Only idleness while a process was alive to make progress counts. A crawl
    // that was really lost is still closed, one stall window later.
    const graceMs = Number(process.env.CRAWL_STARTUP_GRACE_MS ?? CrawlerService.STALL_TIMEOUT_MS);
    this.startupSweep = setTimeout(() => {
      void this.renewActiveState();
      void this.finalizeStalledJobs();
      this.stallSweep = setInterval(() => {
        void this.renewActiveState();
        void this.finalizeStalledJobs();
      }, CrawlerService.STALL_SWEEP_INTERVAL_MS);
      // Do not hold the process open on this timer alone.
      this.stallSweep.unref?.();
    }, graceMs);
    this.startupSweep.unref?.();
  }

  onModuleDestroy(): void {
    if (this.startupSweep) clearTimeout(this.startupSweep);
    if (this.stallSweep) clearInterval(this.stallSweep);
  }

  private async renewActiveState(): Promise<void> {
    const redis = this.queue.getRedisClient?.();
    if (!redis) return;
    try {
      const jobs = await this.prisma.crawlJob.findMany({
        where: { status: { in: ['PENDING', 'RUNNING'] } }, select: { id: true },
      });
      const pipeline = redis.pipeline();
      for (const job of jobs) {
        for (const suffix of ['visited', 'claims', 'pending_tasks', 'settled_tasks', 'crawl_state', 'renders_used', 'render_reservations', 'stats']) {
          pipeline.expire(`job:${job.id}:${suffix}`, crawlStateRetentionSeconds());
        }
      }
      await pipeline.exec();
    } catch (error) {
      this.logger.warn(`Active crawl-state renewal failed: ${(error as Error).message}`);
    }
  }

  /**
   * Closes out crawls that stopped making progress and will never close
   * themselves.
   *
   * A job finishes when its pending-task counter reaches zero, decremented as
   * each page is processed. Nothing decrements it for work that is never
   * processed — a container restart mid-crawl, a page-fetch job dropped from
   * the queue — so the counter stays above zero, `completeJob` is never
   * reached, and the job sits at RUNNING permanently. The UI reads the most
   * recent COMPLETED crawl, so one lost page keeps a whole crawl invisible and
   * the site reads "crawl never" while its pages sit in the database.
   *
   * Anything that has recorded no page for STALL_TIMEOUT_MS is therefore
   * finalised on the evidence already stored: COMPLETED when it crawled
   * something, since those pages and issues are real and worth showing, and
   * FAILED when it never got started. The count on the job stays exactly what
   * was crawled, so a partial crawl is never reported as more than it was.
   *
   * Only jobs idle beyond the timeout are touched, so a second instance's live
   * crawl is never finalised out from under it. A job BullMQ still holds work
   * for is left alone too (up to QUEUED_MAX_IDLE_MS), since that work will run.
   */
  private async finalizeStalledJobs(): Promise<void> {
    const idleSince = new Date(Date.now() - CrawlerService.STALL_TIMEOUT_MS);

    try {
      const stalled = await this.prisma.crawlJob.findMany({
        where: { status: { in: ['RUNNING', 'PENDING'] }, updatedAt: { lt: idleSince } },
        select: { id: true, pagesCrawled: true, pagesDiscovered: true, status: true, updatedAt: true },
      });
      if (stalled.length === 0) return;

      const abandoned: typeof stalled = [];
      for (const job of stalled) {
        // Quiet is not the same as abandoned: a crawl whose work is still in
        // the queue is waiting its turn, and failing it would drop that work.
        // Past the backstop it is closed regardless, so a crawl can never be
        // left RUNNING forever by a queue that never reaches it.
        const idleMs = Date.now() - new Date(job.updatedAt ?? 0).getTime();
        if (idleMs < CrawlerService.QUEUED_MAX_IDLE_MS && (await this.queue.hasQueuedWork(job.id))) {
          this.logger.log(`[JOB ${job.id}] No progress recently, but its work is still queued; leaving it to run.`);
          continue;
        }
        abandoned.push(job);
      }
      if (abandoned.length === 0) return;

      this.logger.warn(
        `Found ${abandoned.length} crawl job(s) with no progress since ${idleSince.toISOString()} and no queued work; finalising them.`,
      );

      for (const job of abandoned) {
        try {
          if (job.pagesCrawled > 0) {
            // completeJob runs the graph analysis and flips the status, so the
            // crawl surfaces with exactly the pages it managed to record.
            await this.completeJob(job.id);

            // Those pages are real and worth showing, but the crawl did not
            // finish and must not read as though it had. A run that recorded
            // 7 of 29 discovered URLs was reported COMPLETED with 7 pages, and
            // every figure drawn from it -- health score, issue counts, page
            // totals -- described a quarter of the site while presenting
            // itself as the whole of it. The one status left is COMPLETED, so
            // the shortfall is carried in the reason instead of being lost.
            if (job.pagesDiscovered > job.pagesCrawled) {
              await this.prisma.crawlJob
                .update({
                  where: { id: job.id },
                  data: {
                    errorMessage:
                      `Stopped early: ${job.pagesCrawled} of ${job.pagesDiscovered} discovered pages were crawled ` +
                      `before the crawl stopped making progress for ` +
                      `${Math.round(CrawlerService.STALL_TIMEOUT_MS / 60000)} minutes. ` +
                      `The findings below cover only the pages that were read. Running the audit again is safe.`,
                  },
                })
                .catch(() => {});
            }
          } else {
            // A status with no reason is what makes this failure unreadable:
            // the UI shows "FAILED", the operator has no idea whether the site
            // was unreachable, the worker died or the job was never picked up,
            // and the only way to find out is the container log. Recording
            // what is actually known — that the job was accepted, recorded no
            // page, and then stopped reporting — at least names the shape of
            // the failure and the usual cause.
            await this.prisma.crawlJob.update({
              where: { id: job.id },
              data: {
                status: 'FAILED',
                finishedAt: new Date(),
                errorMessage:
                  `The crawl stopped responding before it recorded a single page, and was closed after ` +
                  `${Math.round(CrawlerService.STALL_TIMEOUT_MS / 60000)} minutes without progress. ` +
                  `This usually means the worker process was restarted or ran out of memory mid-crawl. ` +
                  `Running the audit again is safe.`,
              },
            });
            this.logger.warn(`[JOB ${job.id}] Abandoned before any page was crawled; marked FAILED.`);
          }
        } catch (error) {
          this.logger.error(`[JOB ${job.id}] Could not finalise stalled crawl job`, error);
        }
      }
    } catch (error) {
      // A sweep failure must never disturb crawling itself.
      this.logger.error('Stalled crawl job sweep failed', error);
    }
  }

  /** A PENDING or RUNNING crawl touched within this window counts as in flight. */
  static readonly IN_FLIGHT_WINDOW_MS = 3 * 60 * 60 * 1000;

  async startCrawlJob(
    websiteId: string,
    options: {
      maxConcurrency?: number;
      maxDepth?: number;
      useSitemap?: boolean;
      /** Ceiling on pages fetched. Omitted means no ceiling. */
      pageLimit?: number;
      /** Slowest of this and the site's own setting wins, so a caller can be
       *  politer than the site's configuration but never ruder. */
      rateLimitDelayMs?: number;
      /** How long the crawl may keep fetching. Omitted means no limit. */
      timeBudgetMs?: number;
      /** Ceiling on headless-browser renders, below the deployment's own. */
      renderBudget?: number;
      firstAudit?: boolean;
    } = {}
  ): Promise<string> {
    const website = await this.prisma.website.findUnique({ where: { id: websiteId } });
    if (!website) {
      throw new NotFoundException(`Website with ID ${websiteId} not found`);
    }

    const allowUnverifiedDev =
      process.env.NODE_ENV !== 'production' && process.env.ALLOW_UNVERIFIED_DOMAINS === 'true';
    const publicAudit = Boolean(!website.isVerified && website.projectId && isOwnOrClaimScope(website.scope));
    if (publicAudit && (!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(website.domain) || blockedHostname(website.domain))) {
      throw new ForbiddenException('Website Audit requires a public website domain.');
    }
    if (!isCompetitorScope(website.scope) && !website.isVerified && !allowUnverifiedDev && !publicAudit) {
      throw new ForbiddenException('This website must be attached to its workspace before it can be audited.');
    }

    // One crawl of a site at a time. Pressing "Run audit" again while one is
    // running used to start a second, then a third, each fetching the same
    // pages and each taking worker slots every other customer shares. The
    // running one is returned instead; a crawl silent for hours is left to the
    // stall sweep rather than blocking new ones forever.
    const inFlight = await this.prisma.crawlJob.findFirst({
      where: {
        websiteId: website.id,
        status: { in: ['PENDING', 'RUNNING'] },
        updatedAt: { gte: new Date(Date.now() - CrawlerService.IN_FLIGHT_WINDOW_MS) },
      },
      orderBy: { createdAt: 'desc' },
      select: { id: true },
    });
    if (inFlight) {
      this.logger.log(`Crawl ${inFlight.id} is already running for ${website.domain}; returning it instead of starting another.`);
      return inFlight.id;
    }

    const limits = crawlLimits();
    const data = {
      websiteId: website.id,
      status: 'PENDING' as const,
      concurrency: clamp(options.maxConcurrency || website.maxConcurrency || 5, 1, limits.maxConcurrency),
      depthLimit: clamp(options.maxDepth || website.maxDepth || 10, 1, limits.maxDepth),
      pageLimit: !publicAudit && limits.unlimitedPages && options.pageLimit === undefined
        ? null
        : clamp(options.pageLimit ?? limits.defaultPageLimit, 1, limits.maxPageLimit),
      startedAt: new Date(),
    };
    // Serialize initial audit requests for this site. Keep queue I/O
    // outside the transaction so a worker can load the committed job immediately.
    const reservation = options.firstAudit || publicAudit
      ? await this.prisma.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${'audit:site:' + websiteId}, 0))`;
          const existing = await tx.crawlJob.findFirst({
            where: { websiteId, ...(options.firstAudit ? {} : { status: { in: ['PENDING', 'RUNNING'] }, updatedAt: { gte: new Date(Date.now() - CrawlerService.IN_FLIGHT_WINDOW_MS) } }) },
            select: { id: true },
          });
          if (existing) return { existing };
          if (publicAudit) {
            const project = await tx.project.findUnique({ where: { id: website.projectId! }, select: { organizationId: true } });
            if (!project || (isClaimScope(website.scope) && claimScope(project.organizationId) !== website.scope)) {
              throw new ForbiddenException('The website claim must belong to its project’s workspace.');
            }
            await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${'audit:organization:' + project.organizationId}, 0))`;
            const active = await tx.crawlJob.findMany({
              where: {
                status: { in: ['PENDING', 'RUNNING'] },
                updatedAt: { gte: new Date(Date.now() - CrawlerService.IN_FLIGHT_WINDOW_MS) },
                website: { scope: { in: [OWN_SCOPE, claimScope(project.organizationId)] }, project: { organizationId: project.organizationId } },
              },
              select: { websiteId: true },
            });
            const limit = Number(process.env.CRAWL_MAX_ACTIVE_PER_ORG) > 0 ? Number(process.env.CRAWL_MAX_ACTIVE_PER_ORG) : 3;
            if (new Set(active.map((row) => row.websiteId)).size >= limit) {
              throw new HttpException('Your workspace has reached its simultaneous audit limit. Try after an active audit finishes.', HttpStatus.TOO_MANY_REQUESTS);
            }
          }
          return { job: await tx.crawlJob.create({ data }) };
        })
      : { job: await this.prisma.crawlJob.create({ data }) };
    if (reservation.existing) return reservation.existing.id;
    const job = reservation.job!;

    let startUrl = publicAudit ? `https://${website.domain}/` : website.url.trim();
    if (!startUrl.startsWith('http://') && !startUrl.startsWith('https://')) {
      startUrl = `https://${startUrl}`;
    }

    const payload: CrawlJobPayload = {
      jobId: job.id,
      websiteId: website.id,
      domain: website.domain,
      startUrl,
      maxConcurrency: job.concurrency,
      maxDepth: job.depthLimit,
      rateLimitDelayMs: Math.max(website.rateLimitDelayMs || 500, options.rateLimitDelayMs ?? 0, publicAudit ? 1000 : 0),
      useSitemap: options.useSitemap !== false,
      pageLimit: job.pageLimit ?? undefined,
      timeBudgetMs: options.timeBudgetMs,
      renderBudget: options.renderBudget,
    };

    this.logger.log(`Created crawl job ${job.id} for ${website.domain}. Dispatching to queue...`);
    try {
      await this.queue.addCrawlJob(payload);
    } catch (error) {
      await this.prisma.crawlJob.updateMany({
        where: { id: job.id, status: 'PENDING' },
        data: { status: 'FAILED', finishedAt: new Date(), errorMessage: 'The audit could not be queued.' },
      });
      throw error;
    }

    if (!this.queue.crawlJobsQueue) {
      this.logger.log(`Redis queue inactive. Executing job ${job.id} locally in memory...`);
      setTimeout(() => this.processCrawlJob(payload), 100);
    }

    return job.id;
  }

  /** Stop an active crawl and make every worker treat its remaining work as stale. */
  async cancelCrawlJob(jobId: string): Promise<boolean> {
    const now = new Date();
    const { count } = await this.prisma.crawlJob.updateMany({
      where: { id: jobId, status: { in: ['PENDING', 'RUNNING'] } },
      data: { status: 'CANCELLED', finishedAt: now, errorMessage: 'Stopped by user.' },
    });
    if (count === 0) return false;

    this.jobStatusCache.set(jobId, { status: 'CANCELLED', readAt: Date.now() });
    const localQueue = this.localJobQueues.get(jobId);
    if (localQueue) localQueue.length = 0;
    this.releaseActiveCrawlMetric(jobId);
    return true;
  }

  private releaseActiveCrawlMetric(jobId: string): void {
    if (this.activeMetricJobs.delete(jobId)) this.metrics.activeCrawlJobs.dec();
  }

  // Local fallback queue mechanism
  private readonly localJobQueues = new Map<string, PageFetchPayload[]>();
  private readonly localJobActiveWorkers = new Map<string, number>();

  /**
   * Main job processor: discovers seed URLs (Homepage + Sitemaps) and enqueues page fetch tasks
   */
  async processCrawlJob(payload: CrawlJobPayload): Promise<void> {
    this.logger.log(`[JOB ${payload.jobId}] Starting crawl for domain: ${payload.domain}`);
    // The clock starts when the crawl does, not when it was queued, so a crawl
    // that waited its turn behind another still gets its whole budget.
    const deadlineAt = payload.timeBudgetMs ? Date.now() + payload.timeBudgetMs : undefined;
    const claimed = await this.prisma.crawlJob.updateMany({
      where: { id: payload.jobId, status: { in: ['PENDING', 'RUNNING'] } },
      data: {
        status: 'RUNNING',
        startedAt: new Date(),
      ...(process.env.CRAWL_FAIR_SCHEDULING === 'true' ? { qualityDiagnostics: {
        crawlConfig: JSON.parse(JSON.stringify(payload)), dispatchReady: false,
      } } : {}),
      },
    });
    if (claimed.count === 0) return;
    this.jobStatusCache.set(payload.jobId, { status: 'RUNNING', readAt: Date.now() });
    this.metrics.activeCrawlJobs.inc();
    this.activeMetricJobs.add(payload.jobId);
    const current = await this.prisma.crawlJob.findUnique({ where: { id: payload.jobId }, select: { status: true } });
    if (current?.status !== 'RUNNING') {
      this.jobStatusCache.set(payload.jobId, { status: current?.status ?? 'GONE', readAt: Date.now() });
      this.releaseActiveCrawlMetric(payload.jobId);
      return;
    }

    // Initialize per-job stats tracking
    this.state.jobStats.set(payload.jobId, {
      urlsDiscovered: 0,
      urlsSkipped: 0,
      robotsBlocked: 0,
      internalLinksFound: 0,
      crawlStatus: 'COMPLETED',
    });

    const seedUrls = new Set<string>();
    const sitemapSet = new Set<string>();
    const discoveredUrls: Array<{ url: string; normalizedUrl: string; source: string; foundIn?: string }> = [];
    seedUrls.add(this.state.normalizeUrl(payload.startUrl));
    discoveredUrls.push({
      url: payload.startUrl,
      normalizedUrl: this.state.normalizeUrl(payload.startUrl),
      source: 'seed',
    });

    const robotsRules = await this.robots.fetchRobotsRules(payload.domain).catch(() => ({ crawlDelayMs: undefined }));
    if (!(await this.crawlStillWants(payload.jobId))) return;
    let delayMs = Math.max(robotsRules?.crawlDelayMs || 0, payload.rateLimitDelayMs || 500);

    // Seeding runs through DiscoveryService, which unions robots.txt, declared
    // sitemaps, the conventional sitemap paths and nested index files, and —
    // the part that matters here — reports a sitemap whose URLs are on another
    // domain instead of quietly enqueueing them. The previous path added five
    // URLs on a domain that does not resolve, watched all five fail, and
    // reported that a sitemap had been found.
    let discoveredRobots: ParsedRobots | undefined;
    let sitemapFindings: SitemapFinding[] = [];
    try {
      const discovered = await this.discovery.discoverSeeds(payload.startUrl, { useSitemap: payload.useSitemap });
      if (!(await this.crawlStillWants(payload.jobId))) return;
      discoveredRobots = discovered.robots;
      sitemapFindings = discovered.findings;
      if (discovered.crawlDelayMs && discovered.crawlDelayMs > delayMs) {
        delayMs = discovered.crawlDelayMs;
      }

      for (const found of discovered.urls) {
        // Recorded for every source, `seed` included: the start URL is a
        // discovered URL like any other, and leaving it out of the inventory is
        // how a denominator starts disagreeing with the rows beneath it.
        discoveredUrls.push(found);
        if (found.source === 'seed') continue;
        seedUrls.add(found.normalizedUrl);
        if (found.source === 'sitemap') sitemapSet.add(found.normalizedUrl);
      }

      this.logger.log(
        `[JOB ${payload.jobId}] Discovery: ${discovered.sitemapsFetched.length} sitemap(s), ` +
          `${sitemapSet.size} usable URL(s), ${discovered.foreignSitemapUrls.length} on a foreign domain, ` +
          `${discovered.findings.length} sitemap finding(s).`,
      );
      for (const finding of discovered.findings) {
        // An HTML page where a sitemap was expected describes the site (no
        // sitemap there, or a bot wall), not a fault in the crawler.
        const line = `[JOB ${payload.jobId}] Sitemap ${finding.kind}: ${finding.evidence}`;
        if (finding.servedHtml) this.logger.log(line);
        else this.logger.warn(line);
      }
    } catch (err) {
      // Discovery failing must not stop the crawl: the start URL is still a
      // seed, and a site with a broken sitemap is exactly the site worth
      // crawling from its homepage.
      this.logger.warn(`[JOB ${payload.jobId}] Seed discovery failed; continuing from the start URL alone.`, err);
    }

    // Shared rather than remembered: the pages of this crawl are fetched by
    // workers that do not share this process's memory, and by this process
    // again after a restart.
    await this.state.saveCrawlState(payload.jobId, { sitemapUrls: sitemapSet, robots: discoveredRobots, sitemapFindings });

    // The URL inventory, written before anything is fetched.
    //
    // `discoveredUrls` below is not the seed set: it is every URL any source
    // named, each with the sources that named it, so a URL in both the sitemap
    // and the homepage's navigation is one row with two sources. The count of
    // rows is what "discovered" means from here on, and it keeps growing as
    // links are found — which is the whole of the bug this replaces. The old
    // path wrote the seed count into `pagesDiscovered` once, here, and never
    // touched it again, so a URL found in a link was crawled without ever
    // having been discovered and coverage could not come out as anything but
    // 100%.
    await this.inventory
      .record(
        payload.jobId,
        discoveredUrls.map((d) => ({ url: d.url, source: d.source, sourceUrl: d.foundIn })),
      )
      .catch((err) => {
        this.logger.warn(`[JOB ${payload.jobId}] Could not write the seed inventory: ${(err as Error).message}`);
        if (process.env.CRAWL_FAIR_SCHEDULING === 'true') throw err;
        return { added: 0, merged: 0, invalid: 0 };
      });

    // Update urlsDiscovered stat with seed count
    const stats = this.state.jobStats.get(payload.jobId);
    if (stats) stats.urlsDiscovered = seedUrls.size;

    // Recorded before any fetch, so the denominator survives whatever happens
    // to the crawl afterwards. "7 pages" and "7 of 29 pages" are different
    // reports, and only the second one lets a reader tell a small site from a
    // truncated crawl.
    await this.prisma.crawlJob
      .update({ where: { id: payload.jobId }, data: { pagesDiscovered: seedUrls.size } })
      .catch(() => {});

    if (!(await this.crawlStillWants(payload.jobId))) return;

    this.logger.log(`[JOB ${payload.jobId}] Total seed URLs to crawl: ${seedUrls.size} (${sitemapSet.size} from sitemaps, 1 homepage)`);


    // If Redis is active, dispatch to BullMQ
    if (this.queue.pageFetchQueue) {
      this.logger.log(`[JOB ${payload.jobId}] Bulk-enqueueing ${seedUrls.size} seed URLs to Redis (atomic pre-increment)...`);

      // Build all payloads first, THEN pre-increment + bulk-enqueue atomically.
      // The old approach incremented +1 per URL inside the loop, so a worker
      // could finish URL #1 and decrement the counter to 0 while URLs #2..N
      // were still being added — triggering completeJob() prematurely and
      // leaving the remainder of the sitemap uncrawled.
      const seedPayloads: import('../queue/queue.service').PageFetchPayload[] = [];
      for (const targetUrl of seedUrls) {
        seedPayloads.push({
          jobId: payload.jobId,
          websiteId: payload.websiteId,
          domain: payload.domain,
          targetUrl,
          startUrl: payload.startUrl,
          depth: 0,
          maxDepth: payload.maxDepth,
          rateLimitDelayMs: delayMs,
          pageLimit: payload.pageLimit,
          deadlineAt,
          renderBudget: payload.renderBudget,
        });
      }
      try {
        await this.queue.bulkAddPageFetchTasks(seedPayloads, 0);
        await this.inventory.markQueued(payload.jobId, [...seedUrls]);
        if (process.env.CRAWL_FAIR_SCHEDULING === 'true') {
          await this.prisma.crawlJob.update({ where: { id: payload.jobId }, data: {
            qualityDiagnostics: {
              crawlConfig: JSON.parse(JSON.stringify({ ...payload, rateLimitDelayMs: delayMs, deadlineAt })), dispatchReady: true,
              crawlStateSnapshot: JSON.parse(JSON.stringify({ sitemapUrls: [...sitemapSet], robots: discoveredRobots, sitemapFindings })),
            },
          } });
        }
      } catch (err) {
        // A URL that never reached the queue is not a URL that disappeared.
        // It stays in the inventory, marked with why, so the reconciliation
        // still balances and the gap is visible rather than inferred.
        this.logger.error(`[JOB ${payload.jobId}] Seed enqueue failed; marking ${seedUrls.size} URL(s) queue_failed.`, err);
        for (const seed of seedUrls) {
          await this.inventory.markExcluded(payload.jobId, seed, 'queue_failed');
        }
        throw err;
      }
    } 
    // Fallback: Concurrent In-Memory Queue
    else {
      this.logger.log(`[JOB ${payload.jobId}] Redis inactive. Launching Local Concurrent Engine for ${seedUrls.size} seed URLs...`);
      
      const queue: PageFetchPayload[] = [];
      this.localJobQueues.set(payload.jobId, queue);
      
      for (const targetUrl of seedUrls) {
        queue.push({
          jobId: payload.jobId,
          websiteId: payload.websiteId,
          domain: payload.domain,
          targetUrl,
          startUrl: payload.startUrl,
          depth: 0,
          maxDepth: payload.maxDepth,
          rateLimitDelayMs: delayMs,
          pageLimit: payload.pageLimit,
          deadlineAt,
          renderBudget: payload.renderBudget,
        });
      }
      await this.inventory.markQueued(payload.jobId, [...seedUrls]);

      // Each in-flight worker holds a page's HTML — raw and rendered — plus its
      // extraction, so concurrency is a memory multiplier, not just a speed
      // dial. Ten of them on a 512MB instance already running Chromium is what
      // the OOM killer was reacting to. The ceiling is the deployment's, not a
      // constant.
      const maxConcurrency = Math.max(
        1,
        Math.min(
          payload.maxConcurrency || Number(process.env.DEFAULT_CRAWL_CONCURRENCY || 3),
          Number(process.env.MAX_CRAWL_CONCURRENCY || 3),
        ),
      );
      this.localJobActiveWorkers.set(payload.jobId, 0);

      const worker = async () => {
        while (true) {
          const currentQueue = this.localJobQueues.get(payload.jobId) || [];
          
          if (currentQueue.length === 0) {
            const active = this.localJobActiveWorkers.get(payload.jobId) || 0;
            if (active === 0) break; // All done
            await new Promise(r => setTimeout(r, 200)); // Wait for other workers to potentially push links
            continue;
          }

          const task = currentQueue.shift();
          if (!task) continue;

          this.localJobActiveWorkers.set(payload.jobId, (this.localJobActiveWorkers.get(payload.jobId) || 0) + 1);
          try {
            await this.processPageFetch(task);
          } catch (err) {
            this.logger.error(`[JOB ${payload.jobId}] Unhandled error processing ${task.targetUrl}`, err);
          } finally {
            this.localJobActiveWorkers.set(payload.jobId, Math.max(0, (this.localJobActiveWorkers.get(payload.jobId) || 1) - 1));
          }
        }
      };

      const workers = Array.from({ length: maxConcurrency }).map(() => worker());
      await Promise.all(workers);
      
      this.localJobQueues.delete(payload.jobId);
      this.localJobActiveWorkers.delete(payload.jobId);
      await this.completeJob(payload.jobId);
    }
  }

  /**
   * Processes an individual page fetch task, executing the full SEO extraction & issue engine pipeline
   */
  /**
   * Whether this crawl still wants its queued URLs fetched.
   *
   * Anything past PENDING/RUNNING is finished, and fetching a page for it
   * would write a row onto a crawl the dashboard already reports as closed.
   */
  private async crawlStillWants(jobId: string): Promise<boolean> {
    const cached = this.jobStatusCache.get(jobId);
    if (cached && Date.now() - cached.readAt < CrawlerService.JOB_STATUS_TTL_MS) {
      const active = cached.status === 'RUNNING' || cached.status === 'PENDING';
      if (!active) this.releaseActiveCrawlMetric(jobId);
      return active;
    }

    let status: string;
    try {
      const job = await this.prisma.crawlJob.findUnique({ where: { id: jobId }, select: { status: true } });
      // A job row that no longer exists is not one to keep fetching for.
      status = job?.status ?? 'GONE';
    } catch {
      // A failed lookup must not drop real work: assume the crawl is live and
      // let the fetch proceed. Draining is an optimisation; crawling is not.
      return true;
    }

    this.jobStatusCache.set(jobId, { status, readAt: Date.now() });
    if (this.jobStatusCache.size > 500) {
      for (const [key, value] of this.jobStatusCache) {
        if (Date.now() - value.readAt >= CrawlerService.JOB_STATUS_TTL_MS) this.jobStatusCache.delete(key);
      }
    }

    const active = status === 'RUNNING' || status === 'PENDING';
    if (!active) this.releaseActiveCrawlMetric(jobId);
    return active;
  }

  /** Cached prior COMPLETED crawlJobId per active jobId for incremental 304 delta re-crawls. */
  private readonly previousCompletedCrawlCache = new Map<string, string | null>();

  private async loadPriorPageForDelta(jobId: string, websiteId: string, normUrl: string): Promise<any | null> {
    if (process.env.ENABLE_INCREMENTAL_CRAWL === 'false') return null;
    if (!this.prisma.crawlJob?.findFirst || !this.prisma.page?.findUnique) return null;

    let prevJobId = this.previousCompletedCrawlCache.get(jobId);
    if (prevJobId === undefined) {
      try {
        const prevJob = await this.prisma.crawlJob.findFirst({
          where: { websiteId, status: 'COMPLETED', id: { not: jobId } },
          orderBy: { finishedAt: 'desc' },
          select: { id: true },
        });
        prevJobId = prevJob?.id ?? null;
      } catch {
        prevJobId = null;
      }
      if (this.previousCompletedCrawlCache.size > 500) {
        this.previousCompletedCrawlCache.clear();
      }
      this.previousCompletedCrawlCache.set(jobId, prevJobId);
    }
    if (!prevJobId) return null;

    try {
      const prevPage = await this.prisma.page.findUnique({
        where: { crawlJobId_url: { crawlJobId: prevJobId, url: normUrl } },
        select: {
          id: true,
          finalUrl: true,
          statusCode: true,
          contentType: true,
          title: true,
          metaDescription: true,
          canonicalUrl: true,
          robotsMeta: true,
          h1: true,
          h2: true,
          h3: true,
          wordCount: true,
          readingTimeMin: true,
          contentHash: true,
          simHash: true,
          pageType: true,
          jsRequired: true,
          indexability: true,
          indexabilityReason: true,
          htmlSnapshotUrl: true,
          rawHtml: true,
          renderedHtml: true,
          httpEtag: true,
          httpLastModified: true,
          schemas: {
            select: {
              schemaType: true,
              isValid: true,
              validationErrors: true,
              rawJson: true,
            },
          },
          links: {
            where: { linkType: 'INTERNAL' },
            select: { targetUrl: true, anchorText: true, isNofollow: true },
          },
          issues: {
            select: {
              issueType: true,
              severity: true,
              affectedUrl: true,
              description: true,
              recommendation: true,
              category: true,
              confidence: true,
              dedupKey: true,
              fingerprint: true,
              projectId: true,
            },
          },
        },
      });
      if (!prevPage || prevPage.statusCode !== 200) return null;
      // A client-rendered SPA's static HTML shell keeps the same ETag/Last-Modified
      // even when its JS bundle or backend API changes products, routes, or DOM.
      // Never short-circuit JS-required pages via 304 so re-crawls always inspect live DOM.
      if (prevPage.jsRequired) return null;
      if (!Array.isArray(prevPage.schemas) || prevPage.schemas.length === 0) return null;
      if (!prevPage.httpEtag && !prevPage.httpLastModified) return null;
      return prevPage;
    } catch {
      return null;
    }
  }

  private async carryForwardUnchangedPage(
    payload: PageFetchPayload,
    normUrl: string,
    priorPage: any,
    outcome: FetchOutcome,
    sitemapSetForJob: Set<string>,
    robotsDecision: { allowed?: boolean; evidence?: string } | undefined,
  ): Promise<void> {
    const finalUrl = priorPage.finalUrl || normUrl;
    const recomputedIndexability = computeIndexability({
      statusCode: priorPage.statusCode || 200,
      robotsTxtAllows: robotsDecision?.allowed,
      robotsTxtEvidence: robotsDecision?.evidence,
      metaRobots: priorPage.robotsMeta ?? undefined,
      canonicalUrl: priorPage.canonicalUrl ?? undefined,
      pageUrl: finalUrl,
      fetchFailed: false,
      blockedSuspected: false,
    });

    const pageData = {
      pageType: priorPage.pageType || 'OTHER',
      finalUrl,
      statusCode: priorPage.statusCode || 200,
      responseTimeMs: outcome.totalMs,
      contentType: priorPage.contentType || 'text/html',
      htmlSnapshotUrl: priorPage.htmlSnapshotUrl ?? undefined,
      rawHtml: priorPage.rawHtml ?? null,
      renderedHtml: priorPage.renderedHtml ?? null,
      jsRequired: Boolean(priorPage.jsRequired),
      discoverySource: sitemapSetForJob.has(normUrl) ? 'sitemap' : payload.sourceUrl ? 'link' : 'seed',
      statusChain: outcome.statusChain as unknown as object,
      blockedSuspected: false,
      indexability: recomputedIndexability.indexability,
      indexabilityReason: recomputedIndexability.reasons as unknown as object,
      fetchErrorKind: null,
      title: priorPage.title ?? null,
      metaDescription: priorPage.metaDescription ?? null,
      canonicalUrl: priorPage.canonicalUrl ?? null,
      robotsMeta: priorPage.robotsMeta ?? null,
      h1: priorPage.h1 ?? [],
      h2: priorPage.h2 ?? [],
      h3: priorPage.h3 ?? [],
      wordCount: priorPage.wordCount ?? 0,
      readingTimeMin: priorPage.readingTimeMin ?? 0,
      contentHash: priorPage.contentHash ?? null,
      simHash: priorPage.simHash ?? undefined,
      httpEtag: outcome.etag ?? priorPage.httpEtag ?? null,
      httpLastModified: outcome.lastModified ?? priorPage.httpLastModified ?? null,
    };

    const alreadyStored = this.prisma.page.findUnique
      ? await this.prisma.page.findUnique({
          where: { crawlJobId_url: { crawlJobId: payload.jobId, url: normUrl } },
          select: { id: true },
        })
      : null;

    const page = await this.prisma.page.upsert({
      where: { crawlJobId_url: { crawlJobId: payload.jobId, url: normUrl } },
      update: pageData,
      create: { crawlJobId: payload.jobId, url: normUrl, ...pageData },
    });

    const updatedJob = await this.prisma.crawlJob.update({
      where: { id: payload.jobId },
      data: { pagesCrawled: { increment: alreadyStored ? 0 : 1 } },
    });
    this.crawlerGateway.broadcastProgress(payload.jobId, {
      pagesCrawled: updatedJob.pagesCrawled,
      currentUrl: normUrl,
    });
    this.metrics.pagesCrawledTotal.inc({ jobId: payload.jobId, status: '304' });

    if (Array.isArray(priorPage.schemas) && priorPage.schemas.length > 0 && this.prisma.schema?.create) {
      for (const s of priorPage.schemas) {
        await this.prisma.schema
          .create({
            data: {
              pageId: page.id,
              schemaType: s.schemaType,
              isValid: Boolean(s.isValid),
              validationErrors: Array.isArray(s.validationErrors) ? s.validationErrors : [],
              rawJson: s.rawJson ?? null,
            },
          })
          .catch(() => {});
      }
    }

    if (payload.sourceUrl) {
      await this.prisma.internalGraph
        .create({
          data: {
            crawlJobId: payload.jobId,
            sourceUrl: this.state.normalizeUrl(payload.sourceUrl),
            targetUrl: normUrl,
            crawlDepth: payload.depth,
          },
        })
        .catch(() => {});
    }

    if (Array.isArray(priorPage.issues) && priorPage.issues.length > 0 && this.prisma.issue?.create) {
      for (const priorIssue of priorPage.issues) {
        await this.prisma.issue
          .create({
            data: {
              crawlJobId: payload.jobId,
              pageId: page.id,
              projectId: priorIssue.projectId ?? null,
              issueType: priorIssue.issueType,
              severity: priorIssue.severity,
              affectedUrl: priorIssue.affectedUrl,
              description: priorIssue.description,
              recommendation: priorIssue.recommendation,
              category: priorIssue.category ?? null,
              confidence: priorIssue.confidence || 'LIKELY',
              dedupKey: priorIssue.dedupKey ?? null,
              fingerprint: priorIssue.fingerprint ?? null,
              status: 'OPEN',
            },
          })
          .catch(() => {});
      }
    }

    const priorInternalLinks: Array<{ targetUrl: string; anchorText: string; isNoFollow: boolean }> =
      Array.isArray(priorPage.links)
        ? priorPage.links.map((l: any) => ({
            targetUrl: l.targetUrl,
            anchorText: l.anchorText || '',
            isNoFollow: Boolean(l.isNofollow),
          }))
        : [];
    if (priorInternalLinks.length > 0) {
      await this.discoverInternalLinksAndEnqueue(payload, priorInternalLinks, page.id, new Set());
    }

    await this.inventory.markCrawled(payload.jobId, normUrl, {
      httpStatus: priorPage.statusCode || 200,
      contentType: priorPage.contentType || 'text/html',
      indexability: priorPage.indexability || 'INDEXABLE',
      canonicalUrl: priorPage.canonicalUrl ?? undefined,
      robotsAllowed: robotsDecision?.allowed ?? true,
      rendered: Boolean(priorPage.jsRequired),
      redirectTarget: priorPage.finalUrl && priorPage.finalUrl !== normUrl ? priorPage.finalUrl : null,
    });
  }

  async processPageFetch(payload: PageFetchPayload, attempt?: PageAttempt): Promise<void> {
    let settled = true;
    try {
      // Before any fetch, render or write: this queue is shared by every
      // crawl, and work for a crawl that has already finished is work that
      // starves the one the customer is waiting on.
      if (!(await this.crawlStillWants(payload.jobId))) return;

      const normUrl = this.state.normalizeUrl(payload.targetUrl);
      const exclusion = crawlExclusionReason(normUrl);
      if (exclusion) {
        await this.inventory.markExcluded(payload.jobId, normUrl, exclusion);
        return;
      }

      if (
        (payload.resumeAttempt || payload.renderLane) &&
        ((await this.state.claimedByTask(payload.jobId, normUrl, payload.taskId)) ||
          (payload.renderLane && !payload.taskId && (await this.state.isUrlClaimed(payload.jobId, normUrl))))
      ) {
        const recorded = this.prisma.crawlFrontier?.findFirst
          ? await this.prisma.crawlFrontier.findFirst({
              where: { crawlJobId: payload.jobId, normalizedUrl: normUrl },
              select: { state: true },
            })
          : null;
        if (recorded?.state === 'DONE') return;
        await this.state.releaseUrlClaim(payload.jobId, normUrl);
      }

      if (!(await this.admitUrl(payload, normUrl))) return;

      // Read once per page from wherever the crawl's state actually lives, so
      // a page fetched by another worker — or by this one after a restart —
      // knows the same sitemap and the same robots.txt as the first page did.
      let crawlState = await this.state.loadCrawlState(payload.jobId);
      if (process.env.CRAWL_FAIR_SCHEDULING === 'true' && !this.state.jobSitemapUrls.has(payload.jobId)) {
        const checkpoint = await this.prisma.crawlJob.findUnique({ where: { id: payload.jobId }, select: { qualityDiagnostics: true } });
        const snapshot = (checkpoint?.qualityDiagnostics as any)?.crawlStateSnapshot;
        if (snapshot) {
          await this.state.saveCrawlState(payload.jobId, { sitemapUrls: new Set(snapshot.sitemapUrls), robots: snapshot.robots, sitemapFindings: snapshot.sitemapFindings ?? [] });
          crawlState = await this.state.loadCrawlState(payload.jobId);
        }
      }

      this.logger.log(`[JOB ${payload.jobId}] [Depth ${payload.depth}] Fetching & Analyzing: ${normUrl}`);
      // The two-tier fetch. Beyond rendering client-side pages, the contract
      // that matters is that `statusCode` is only ever a number the origin
      // actually sent: a DNS, TLS, timeout or proxy failure arrives as a typed
      // error and is recorded as such, instead of being written down as the
      // site refusing us.
      // The politeness delay the crawl was started with, which nothing used to
      // wait on. Keyed by the website's domain rather than the URL's host, so
      // the www and bare spellings of one site share one queue.
      const hostKey = payload.domain || new URL(normUrl).host;
      if (attempt?.queued) {
        const wait = payload.originReadyAt
          ? Math.max(0, payload.originReadyAt - Date.now(), await this.pacer.remainingBackoff(hostKey))
          : await this.pacer.reserve(hostKey, payload.rateLimitDelayMs);
        if (wait > 0) {
          if (payload.deadlineAt && Date.now() + wait >= payload.deadlineAt) {
            await this.state.setJobCrawlStatus(payload.jobId, 'LIMIT_REACHED');
            await this.inventory.markExcluded(payload.jobId, normUrl, 'crawl_budget_exceeded');
            return;
          }
          throw new PageRetry(wait, 'Waiting for origin pacing', false, Date.now() + wait);
        }
      } else await this.pacer.wait(hostKey, payload.rateLimitDelayMs);
      const priorPage = process.env.CRAWL_RENDER_ALL_PAGES === 'true'
        ? null : await this.loadPriorPageForDelta(payload.jobId, payload.websiteId, normUrl);
      const conditional = priorPage
        ? { etag: priorPage.httpEtag, lastModified: priorPage.httpLastModified }
        : undefined;
      const splitRenderActive =
        process.env.CRAWL_SPLIT_RENDER_QUEUE === 'true' &&
        Boolean(this.queue.pageRenderQueue) &&
        typeof this.queue.handoffToPageRender === 'function' &&
        !payload.renderLane;
      // Avoid launching Playwright repeatedly once a host is actively answering with WAF 403/429 challenges.
      const renderAllowed = splitRenderActive
        ? false
        : !(typeof this.pacer.isUnderBackoff === 'function' && this.pacer.isUnderBackoff(hostKey));
      const fetchStarted = Date.now();
      const beforeRender = () => this.state.reserveRender(payload.jobId, normUrl, this.renderBudgetFor(payload));
      const fetchOptions = { beforeRender, ...(attempt?.queued ? { maxRetries: 0 } : {}),
        ...(payload.deadlineAt ? { deadlineAt: payload.deadlineAt } : {}) };
      const outcome = await this.fetchSvc.fetch(
        normUrl,
        conditional
          ? { renderAllowed, conditional, ...fetchOptions, ...((payload.renderLane || process.env.CRAWL_RENDER_ALL_PAGES === 'true') ? { forceRender: true } : {}) }
          : { renderAllowed, ...fetchOptions, ...((payload.renderLane || process.env.CRAWL_RENDER_ALL_PAGES === 'true') ? { forceRender: true } : {}) },
      );

      this.metrics.crawlStageDurationSeconds?.observe({ stage: 'fetch' }, (Date.now() - fetchStarted) / 1000);

      const transient = ['timeout', 'dns', 'proxy', 'unknown'].includes(outcome.error?.kind ?? '') ||
        [429, 500, 502, 503, 504].includes(outcome.statusCode ?? 0) ||
        (outcome.renderUnavailable && !outcome.renderBudgetExhausted && !splitRenderActive);
      if (attempt?.queued && transient && attempt.attempt + 1 < attempt.maxAttempts) {
        const wait = retryDelay(attempt.attempt, outcome.retryAfterMs);
        if (!payload.deadlineAt || Date.now() + wait < payload.deadlineAt) {
          if (outcome.statusCode === 429 || outcome.retryAfterMs) await this.pacer.recordBlock(hostKey, outcome.retryAfterMs);
          throw new PageRetry(wait, outcome.error?.message || 'Transient origin or browser failure');
        }
      }
      if (outcome.renderUnavailable && !splitRenderActive) await this.state.setJobCrawlStatus(payload.jobId, 'PARTIAL');

      // Split queue handoff: fast static worker detected an SPA/JS page and
      // hands it off to the dedicated Chromium `page-render` queue immediately
      // without holding a static slot or double-decrementing pending tasks.
      if (splitRenderActive && outcome.needsRender) {
        const handedOff = await this.queue.handoffToPageRender({ ...payload, targetUrl: normUrl });
        if (handedOff) {
          settled = false;
          this.logger.debug(`[JOB ${payload.jobId}] Handed off ${normUrl} to dedicated page-render queue.`);
          return;
        }
      }

      // Incremental delta hit (HTTP 304 Not Modified): reuse prior crawl's verified
      // analysis, issues, and internal links without downloading HTML or rendering.
      // Bypass reuse if the prior crawl recorded broken extraction (UNKNOWN indexability, null title, or < 30 words shell).
      if (
        outcome.notModified &&
        priorPage &&
        priorPage.indexability !== 'UNKNOWN' &&
        priorPage.title !== null &&
        (priorPage.wordCount ?? 0) >= 30
      ) {
        if (!(await this.crawlStillWants(payload.jobId))) return;
        const robotsDecision = this.discovery.isAllowed(crawlState.robots, normUrl);
        this.logger.debug(`[JOB ${payload.jobId}] 304 Not Modified delta hit for ${normUrl}; reusing prior analysis.`);
        await this.carryForwardUnchangedPage(
          payload,
          normUrl,
          priorPage,
          outcome,
          crawlState.sitemapUrls,
          robotsDecision,
        );
        return;
      }
      if (process.env.CRAWL_RENDER_ALL_PAGES === 'true' &&
          (['timeout', 'dns', 'proxy'].includes(outcome.error?.kind ?? '') || [429, 503].includes(outcome.statusCode ?? 0))) {
        throw new Error(outcome.error?.message ?? `Origin temporarily unavailable (HTTP ${outcome.statusCode}); retry this page.`);
      }
      if (outcome.renderUnavailable && process.env.CRAWL_RENDER_ALL_PAGES === 'true') {
        throw new Error('Required browser rendering is temporarily unavailable; retry this page.');
      }
      if (outcome.tier === 'rendered') {
        await this.state.noteRenderUsed(payload.jobId);
      }
      const fetchRes = this.toLegacyFetchResult(outcome);
      const sitemapSetForJob = crawlState.sitemapUrls;

      // A stop request may arrive while the current page is being fetched.
      // Let that request finish, then discard its result before writing it.
      if (!(await this.crawlStillWants(payload.jobId))) return;

      // A file is not a page. The extension filter at enqueue time catches
      // most of these before the request is even made; this catches the ones
      // with no extension to judge by — a CMS serving a PDF from
      // /downloads/latest, say.
      //
      // Storing them was not a cosmetic problem. On the first competitor
      // crawled, 76 of 92 stored "pages" were images and PDFs, so every count
      // was six times too large and the site's own name fell below the
      // frequency threshold that marks a word as boilerplate — which silently
      // broke topic matching and produced a recommendation to write a page
      // about a JPEG filename.
      if (!isHtmlResponse(fetchRes.contentType)) {
        // A plain return is correct here: the pending-task accounting that
        // finishes the job lives in the finally block below, so returning
        // early still decrements and still completes the crawl.
        this.logger.debug(`[JOB ${payload.jobId}] Skipping ${normUrl}: ${fetchRes.contentType} is not a page.`);
        await this.inventory.markExcluded(payload.jobId, normUrl, 'unsupported_content_type', {
          httpStatus: fetchRes.statusCode,
        });
        return;
      }

      let snapshotUrl: string | undefined;
      let rawSnapshotUrl: string | undefined;
      if (fetchRes.html) {
        snapshotUrl = await this.storage.saveSnapshot(
          payload.jobId,
          createHash('sha256').update(normUrl).digest('hex'),
          fetchRes.html,
          'html.gz',
        );
        // Keep the original response as well as the rendered DOM. Moving
        // HTML out of PostgreSQL must not remove raw-vs-rendered evidence.
        if (outcome.rawHtml && outcome.rawHtml !== fetchRes.html) {
          rawSnapshotUrl = await this.storage.saveSnapshot(payload.jobId,
            createHash('sha256').update(normUrl).digest('hex'), outcome.rawHtml, 'raw.html.gz');
        }
      }

      try {
        // 1. Run the analysis pipeline (only a 200 HTML response has a body to read)
        const analysisStarted = Date.now();
        const isB2BWebsite = await this.resolveWebsiteIsB2B(payload.websiteId);
        const { $, htmlData, images, links, schemas, content } = this.analysePage(
          fetchRes,
          normUrl,
          outcome.headers,
          { isB2B: isB2BWebsite },
        );

        this.metrics.crawlStageDurationSeconds?.observe({ stage: 'extract' }, (Date.now() - analysisStarted) / 1000);
        const persistenceStarted = Date.now();

        // 2. Upsert Page with full metrics
        // Derived once and written on both paths: a re-crawl that changed a
        // page's URL shape or headings should re-type it, not keep the old
        // answer.
        const pageType = classifyPageType({ url: normUrl, title: htmlData.title, h1: htmlData.h1 });
        const pageIntentResult = classifyPageIntent({
          url: normUrl,
          statusCode: fetchRes.statusCode,
          title: htmlData.title,
          h1: htmlData.h1,
          schemaTypes: schemas.map((s: any) => String(s.schemaType || '')),
          hasProductPrice: Boolean(outcome.visibleContent?.visiblePrices?.length),
          hasAddToCart: Boolean(outcome.visibleContent?.ctaButtons?.some((b) => /\b(add to cart|buy now|checkout)\b/i.test(b))),
          hasQuoteForm: Boolean(outcome.visibleContent?.ctaButtons?.some((b) => /\b(quote|enquir|inquir|rfq)\b/i.test(b))),
          canonicalUrl: htmlData.canonicalUrl,
          wordCount: content.wordCount,
        });

        const paramAnalysis = analyzeUrlParameters(normUrl);
        const headerCanonical = extractHttpHeaderCanonical(outcome.headers || {});
        const canonicalAnalysis = analyzeCanonicalAndHost({
          requestedUrl: normUrl,
          finalUrl: outcome.finalUrl || fetchRes.finalUrl || normUrl,
          htmlCanonicals: htmlData.canonicalUrls || (htmlData.canonicalUrl ? [htmlData.canonicalUrl] : []),
          headerCanonical,
        });

        // Business module's product detector. Reuses the JSON-LD this same
        // pass already parsed above (htmlData.jsonLd) — never a second fetch,
        // never a second crawl. Only worth running once there is a body to
        // read; a non-200 or non-HTML response has none.
        const productSignal =
          fetchRes.statusCode === 200 && fetchRes.html
            ? detectProductSignals({
                url: normUrl,
                jsonLd: htmlData.jsonLd,
                bodyText: $('body').text(),
                pageTypeIsProduct: pageType === 'PRODUCT',
              })
            : null;

        // Indexability is computed from robots.txt, meta robots, the
        // X-Robots-Tag header and the canonical — never from the status code.
        // There was previously no such field at all, and the UI derived it
        // from `statusCode >= 400`, which is how a page carrying none of those
        // directives came to be labelled "Noindex".
        const robotsDecision = this.discovery.isAllowed(crawlState.robots, normUrl);
        const isFetchRefused = !outcome.error && isBlockedOutcome(outcome.statusCode, outcome.blockedSuspected);
        if (isFetchRefused) {
          await this.pacer.recordBlock?.(hostKey, outcome.retryAfterMs);
        } else if (outcome.statusCode && outcome.statusCode >= 200 && outcome.statusCode < 300) {
          await this.pacer.recordSuccess?.(hostKey);
        }
        const indexability = computeIndexability({
          statusCode: outcome.statusCode,
          robotsTxtAllows: robotsDecision?.allowed,
          robotsTxtEvidence: robotsDecision?.evidence,
          metaRobots: htmlData.robotsMeta,
          xRobotsTag: outcome.headers['x-robots-tag'],
          canonicalUrl: htmlData.canonicalUrl || headerCanonical || undefined,
          canonicalUrls: htmlData.canonicalUrls,
          renderUnavailable: outcome.renderUnavailable,
          pageUrl: outcome.finalUrl,
          fetchFailed: Boolean(outcome.error),
          blockedSuspected: isFetchRefused,
        });

        // Offload large page HTML out of PostgreSQL into gzipped snapshot storage
        // to cut database & pg_dump size by ~75-85%.
        const htmlDbPolicy = (process.env.STORE_HTML_IN_DB || 'homepage').trim().toLowerCase();
        const snapshotPersisted = Boolean(snapshotUrl && !snapshotUrl.startsWith('error://')) &&
          (!rawSnapshotUrl || !rawSnapshotUrl.startsWith('error://'));
        const isHomepage = isHomepageUrl(normUrl, payload.startUrl);
        const persistHtmlInDb =
          !snapshotPersisted ||
          htmlDbPolicy === 'true' ||
          (htmlDbPolicy !== 'false' && isHomepage);

        const evidencePayload = {
          rawHtmlSnapshotUrl: rawSnapshotUrl ?? snapshotUrl ?? null,
          renderedHtmlSnapshotUrl: outcome.tier === 'rendered' ? snapshotUrl ?? null : null,
          pageIntent: pageIntentResult,
          parameterAnalysis: paramAnalysis,
          canonicalAnalysis,
          transferBytes: outcome.transferBytes ?? null,
          decodedHtmlBytes: outcome.decodedHtmlBytes ?? (fetchRes.html ? Buffer.byteLength(fetchRes.html, 'utf8') : null),
          jsDependencyClass: outcome.jsDependencyClass ?? (outcome.jsRequired ? 'CORE_CONTENT_DEPENDENT' : 'NONE'),
          renderDiff: outcome.renderDiff ?? null,
          earlyDom: outcome.earlyDom ?? null,
          settledDom: outcome.settledDom ?? null,
          visibleContent: outcome.visibleContent ?? null,
          failedResources: outcome.failedResources?.slice(0, 30) ?? [],
          loadingH1s: htmlData.loadingH1s ?? [],
          hreflangs: htmlData.hreflangs ?? [],
          navigationLabels: links.navigationLabels ?? [],
          jsOnlyControls: (links.jsOnlyControls ?? []).slice(0, 30),
        };

        const v2Columns = {
          rawHtml: persistHtmlInDb ? capHtml(outcome.rawHtml) : null,
          // Only kept when it differs from the raw body: otherwise it is a
          // second copy of the same bytes on every page of every crawl.
          renderedHtml: persistHtmlInDb && outcome.jsRequired ? capHtml(outcome.renderedHtml) : null,
          jsRequired: outcome.jsRequired,
          discoverySource: sitemapSetForJob.has(normUrl) ? 'sitemap' : payload.sourceUrl ? 'link' : 'seed',
          statusChain: outcome.statusChain as unknown as object,
          blockedSuspected: isFetchRefused,
          indexability: indexability.indexability,
          indexabilityReason: indexability.reasons as unknown as object,
          fetchErrorKind: outcome.error?.kind ?? null,
          transferBytes: outcome.transferBytes ?? null,
          decodedHtmlBytes: outcome.decodedHtmlBytes ?? (fetchRes.html ? Buffer.byteLength(fetchRes.html, 'utf8') : null),
          jsDependencyClass: outcome.jsDependencyClass ?? (outcome.jsRequired ? 'CORE_CONTENT_DEPENDENT' : 'NONE'),
          pageIntent: pageIntentResult.intent,
          evidenceJson: evidencePayload as unknown as object,
        };

        const pageData = {
          pageType,
          finalUrl: fetchRes.finalUrl,
          statusCode: fetchRes.statusCode,
          responseTimeMs: fetchRes.responseTimeMs,
          contentType: fetchRes.contentType,
          htmlSnapshotUrl: snapshotUrl,
          ...v2Columns,
          title: outcome.renderUnavailable ? null : htmlData.title,
          metaDescription: outcome.renderUnavailable ? null : htmlData.metaDescription,
          canonicalUrl: outcome.renderUnavailable ? null : htmlData.canonicalUrl,
          robotsMeta: htmlData.robotsMeta,
          h1: outcome.renderUnavailable ? [] : htmlData.h1,
          h2: outcome.renderUnavailable ? [] : htmlData.h2,
          h3: outcome.renderUnavailable ? [] : htmlData.h3,
          wordCount: outcome.renderUnavailable ? 0 : content.wordCount,
          readingTimeMin: outcome.renderUnavailable ? 0 : content.readingTimeMin,
          contentHash: outcome.renderUnavailable ? null : content.contentHash,
          simHash: content.simHash || undefined,
          httpEtag: outcome.etag ?? null,
          httpLastModified: outcome.lastModified ?? null,
        };
        const alreadyStored = this.prisma.page.findUnique ? await this.prisma.page.findUnique({
          where: { crawlJobId_url: { crawlJobId: payload.jobId, url: normUrl } }, select: { id: true },
        }) : null;
        const page = await this.prisma.page.upsert({
          where: { crawlJobId_url: { crawlJobId: payload.jobId, url: normUrl } },
          update: pageData,
          create: { crawlJobId: payload.jobId, url: normUrl, ...pageData },
        });

        if (productSignal?.isProductPage) {
          await this.recorder.recordCatalogProduct(payload.websiteId, page.id, normUrl, productSignal);
        }

        // The inventory's copy of the outcome. A 301 and a 404 are both crawl
        // results recorded against the URL that produced them; neither removes
        // the URL, and a canonical pointing elsewhere does not replace it.
        const storedOutcome = {
          httpStatus: fetchRes.statusCode,
          contentType: fetchRes.contentType,
          indexability: indexability.indexability,
          canonicalUrl: htmlData.canonicalUrl,
          robotsAllowed: robotsDecision?.allowed ?? true,
          rendered: outcome.tier === 'rendered',
          redirectTarget: fetchRes.finalUrl !== normUrl ? fetchRes.finalUrl : null,
        };

        const updatedJob = await this.prisma.crawlJob.update({
          where: { id: payload.jobId },
          data: { pagesCrawled: { increment: alreadyStored ? 0 : 1 } },
        });
        this.crawlerGateway.broadcastProgress(payload.jobId, { pagesCrawled: updatedJob.pagesCrawled, currentUrl: normUrl });
        this.metrics.pagesCrawledTotal.inc({ jobId: payload.jobId, status: String(fetchRes.statusCode) });

        if (payload.sourceUrl) {
          await this.prisma.internalGraph.create({
            data: {
              crawlJobId: payload.jobId,
              sourceUrl: this.state.normalizeUrl(payload.sourceUrl),
              targetUrl: normUrl,
              crawlDepth: payload.depth,
            },
          }).catch(() => {});
        }

        // Replace derived children atomically. Retrying a partially saved
        // page must not duplicate images or structured-data records.
        const validSchemaTypes = new Set(['ORGANIZATION', 'LOCAL_BUSINESS', 'PRODUCT', 'ARTICLE',
          'BREADCRUMB', 'FAQ', 'REVIEW', 'VIDEO', 'RECIPE', 'EVENT']);
        await this.prisma.$transaction(async tx => {
          await tx.image.deleteMany({ where: { pageId: page.id } });
          await tx.schema.deleteMany({ where: { pageId: page.id } });
          for (let offset = 0; offset < images.length; offset += 200) {
            await tx.image.createMany({ data: images.slice(offset, offset + 200).map(img => ({
              pageId: page.id, imageUrl: img.imageUrl, altText: img.altText,
              isLazy: img.isLazy, isBroken: img.isBroken, isLarge: img.isLarge,
            })) });
          }
          for (let offset = 0; offset < schemas.length; offset += 100) {
            await tx.schema.createMany({ data: schemas.slice(offset, offset + 100).map(s => {
              const rawType = String(s.schemaType || '').toUpperCase();
              return { pageId: page.id, schemaType: (validSchemaTypes.has(rawType) ? rawType : 'OTHER') as any,
                isValid: Boolean(s.isValid), validationErrors: Array.isArray(s.errors) ? s.errors : [],
                rawJson: s.rawJson ? (typeof s.rawJson === 'string' ? s.rawJson : JSON.stringify(s.rawJson)).slice(0, 50000) : null };
            }) });
          }
        });

        // 4. Run Issue Engine.
        //
        // Suppressed entirely when the fetch produced no response, or when the
        // origin answered with a challenge a browser would not get. One bad
        // outcome used to spawn six findings — a missing title, a missing meta
        // description, a missing canonical, a missing H1 — every one of them
        // measured against a body we never received. The single finding that
        // says so is raised by the site-level pass in completeJob.
        const inSitemap = sitemapSetForJob.has(normUrl);

        if (outcome.error || isFetchRefused) {
          await this.recorder.persistFetchFailureIssue(payload.jobId, payload.websiteId, page.id, normUrl, {
            ...outcome,
            blockedSuspected: isFetchRefused,
          });
        } else {
          if (!outcome.renderUnavailable) await this.issueEngine.evaluateAndPersistIssues(
            payload.jobId,
            await this.recorder.resolveProjectId(payload.websiteId),
            payload.websiteId,
            page.id,
            normUrl,
            fetchRes.statusCode,
            fetchRes.redirectChain || [],
            fetchRes.html || '',
            $,
            htmlData,
            images,
            links,
            content,
            schemas,
            inSitemap,
            true,
            pageType,
            { rawHtml: outcome.rawHtml, isRendered: outcome.tier === 'rendered' },
            indexability.reasons.map((reason) => reason.code),
          );

          // The legacy engine knows nothing about rendering, so the highest-value
          // finding on a client-rendered site has to be raised here. Without
          // this, a site that is blank to every AI answer engine passes its audit
          // with nothing said about it.
          await this.recorder.persistRenderFindings(payload.jobId, payload.websiteId, page.id, normUrl, outcome);
        }

        // PageSpeed is sampled independently of discovery depth. A sitemap
        // seeds every URL at depth zero; that does not make it a homepage.
        if (fetchRes.statusCode === 200 && (isHomepage || payload.depth === 0)) {
          const scheduled = this.psiTriggeredPerJob.get(payload.jobId) ?? new Set<string>();
          const limit = CrawlerService.MAX_AUTO_PSI_PER_JOB;
          const sampleKey = isHomepage ? 'homepage' : normUrl;
          const innerCount = scheduled.size - Number(scheduled.has('homepage'));
          // Reserve one of the sample's slots for the real homepage.
          if (limit > 0 && !scheduled.has(sampleKey) && (isHomepage || innerCount < limit - 1)) {
            scheduled.add(sampleKey);
            this.psiTriggeredPerJob.set(payload.jobId, scheduled);
            if (this.queue.pageSpeedQueue) {
              void this.queue.enqueuePageSpeed({ jobId: payload.jobId, pageId: page.id, url: normUrl, isHomepage }, limit)
                .catch(error => this.logger.warn(`Could not queue PageSpeed sample: ${error.message}`));
            } else {
              this.performanceService.fetchPageSpeedMetrics(page.id, normUrl).catch(() => {});
            }
          }
        }

        // 5b. Persist structured UrlEvidence record (non-blocking if table not yet migrated in mocks)
        if ((this.prisma as any).urlEvidence?.upsert) {
          const projectIdForEvidence = await this.recorder.resolveProjectId(payload.websiteId).catch(() => null);
          await (this.prisma as any).urlEvidence
            .upsert({
              where: { crawlJobId_normalizedUrl: { crawlJobId: payload.jobId, normalizedUrl: normUrl } },
              update: {
                pageId: page.id,
                transferBytes: v2Columns.transferBytes,
                decodedHtmlBytes: v2Columns.decodedHtmlBytes,
                earlyDomJson: outcome.earlyDom ?? null,
                settledDomJson: outcome.settledDom ?? null,
                visibleContentJson: outcome.visibleContent ?? null,
                rawVsRenderedDiffJson: outcome.renderDiff ?? null,
                failedResourcesJson: outcome.failedResources?.slice(0, 30) ?? null,
                canonicalAnalysisJson: canonicalAnalysis,
                parameterAnalysisJson: paramAnalysis,
              },
              create: {
                crawlJobId: payload.jobId,
                projectId: projectIdForEvidence ?? payload.websiteId,
                pageId: page.id,
                normalizedUrl: normUrl,
                transferBytes: v2Columns.transferBytes,
                decodedHtmlBytes: v2Columns.decodedHtmlBytes,
                earlyDomJson: outcome.earlyDom ?? null,
                settledDomJson: outcome.settledDom ?? null,
                visibleContentJson: outcome.visibleContent ?? null,
                rawVsRenderedDiffJson: outcome.renderDiff ?? null,
                failedResourcesJson: outcome.failedResources?.slice(0, 30) ?? null,
                canonicalAnalysisJson: canonicalAnalysis,
                parameterAnalysisJson: paramAnalysis,
              },
            })
            .catch(() => {});
        }

        // 6. Record the social profiles this page links out to
        if (fetchRes.statusCode === 200) {
          await this.recorder.recordSocialLinks(payload.jobId, links.externalLinks);
        }

        await this.prisma.link.deleteMany({ where: { sourcePageId: page.id } });
        await this.prisma.internalLinkEdge.deleteMany({ where: { sourcePageId: page.id } });

        // 7. Enqueue internal links for BFS crawling
        if (fetchRes.statusCode === 200 && fetchRes.html) {
          const allInternalTargets = this.collectInternalTargets(links, htmlData, $, normUrl);

          // Which of these links exist only after JavaScript ran.
          //
          // The render tier already fetches both bodies, but every link it
          // found was attributed to `link` regardless, so the "JavaScript DOM"
          // row on the dashboard could only ever be 0 — including on a site
          // like milquufresh.in, whose served HTML is a 2KB Vite shell with no
          // anchors at all and whose entire navigation is JS-only. Reporting 0
          // there is not a small inaccuracy: it says the crawler checked and
          // found nothing, when in fact everything it found came from exactly
          // that source.
          const jsOnlyTargets = this.linksOnlyInRenderedDom(outcome, normUrl);
          await this.discoverInternalLinksAndEnqueue(payload, allInternalTargets, page.id, jsOnlyTargets);

          // On the root homepage of an SPA, also inspect Next.js manifests / verified
          // client router bundles once per crawl so unlinked public routes enter discovery.
          if (
            isHomepage &&
            outcome.escalationReasons?.includes('SPA_FINGERPRINT') &&
            typeof this.discovery.discoverBundleRoutes === 'function'
          ) {
            try {
              const bundleRoutes = await this.discovery.discoverBundleRoutes(
                new URL(normUrl).origin,
                outcome.rawHtml || fetchRes.html || '',
                crawlState.robots,
              );
              if (bundleRoutes.length > 0) {
                const bundleTargets = bundleRoutes.map((r) => ({
                  targetUrl: r.normalizedUrl,
                  anchorText: 'bundle',
                  isNofollow: false,
                }));
                await this.discoverInternalLinksAndEnqueue(payload, bundleTargets, page.id, new Set());
              }
            } catch (bundleErr) {
              this.logger.debug(`[JOB ${payload.jobId}] Bundle route discovery skipped: ${(bundleErr as Error).message}`);
            }
          }
        }
        await this.inventory.markCrawled(payload.jobId, normUrl, storedOutcome);
        this.metrics.crawlStageDurationSeconds?.observe({ stage: 'persist_analyse_discover' }, (Date.now() - persistenceStarted) / 1000);
      } catch (dbErr: any) {
        this.logger.error(`[JOB ${payload.jobId}] Error saving page or issues for ${normUrl}`, dbErr);
        throw dbErr;
      }
    } catch (err) {
      settled = false;
      // A URL is claimed before it is fetched, so that two workers cannot crawl
      // it at once. The claim outlives the attempt that made it, so an attempt
      // that dies before recording anything takes the page with it: BullMQ
      // retries the task, the retry finds the URL already claimed and returns
      // without fetching, and the page is simply absent from a crawl that
      // reports itself complete. Handing the claim back lets the retry do the
      // work it was scheduled for.
      await this.state.releaseUrlClaim(payload.jobId, this.state.normalizeUrl(payload.targetUrl));
      throw err;
    } finally {
      if (settled) await this.settlePageFetchTask(payload);
    }
  }

  /** PageSpeed runs independently of the crawl page slots. */
  async processPageSpeedTask(task: { pageId: string; url: string }): Promise<void> {
    await this.performanceService.fetchPageSpeedMetrics(task.pageId, task.url);
  }

  /** Called only when BullMQ has exhausted all attempts for this page. */
  async failPageFetchTask(payload: PageFetchPayload, message: string): Promise<void> {
    await this.prisma.crawlFrontier.updateMany({
      where: { crawlJobId: payload.jobId, normalizedUrl: this.state.normalizeUrl(payload.targetUrl), state: { not: 'DONE' } },
      data: { state: 'FAILED', reason: 'fetch_failed' },
    });
    await this.state.setJobCrawlStatus(payload.jobId, 'PARTIAL');
    this.logger.warn(`[JOB ${payload.jobId}] Page exhausted its retries: ${message}`);
    await this.settlePageFetchTask(payload);
  }

  /**
   * Decides whether a queued URL is fetched at all: not out of time, not seen
   * before, inside the page ceiling and depth, and allowed by robots.txt.
   * False means it was skipped, and the URL is left in the inventory carrying
   * the reason.
   */
  private async admitUrl(payload: PageFetchPayload, normUrl: string): Promise<boolean> {
    // Every early return below leaves the URL in the inventory carrying the
    // reason it was not fetched. Returning without one is what made a
    // "discovered" URL disappear from the accounts entirely, so that the only
    // self-consistent coverage the dashboard could print was 100%.
    //
    // Out of time is the same as out of pages: the crawl is capped, not
    // done, and what is still queued drains without a fetch so the crawl
    // finishes with what it has read. Checked before the URL is claimed, so
    // a URL skipped here is not counted as a page read.
    if (payload.deadlineAt && Date.now() > payload.deadlineAt) {
      await this.state.bumpJobStat(payload.jobId, 'urlsSkipped');
      if (await this.state.isUrlClaimed(payload.jobId, normUrl)) {
        await this.inventory.markExcluded(payload.jobId, normUrl, 'duplicate');
        return false;
      }
      await this.state.setJobCrawlStatus(payload.jobId, 'LIMIT_REACHED');
      await this.inventory.markExcluded(payload.jobId, normUrl, 'crawl_budget_exceeded');
      return false;
    }
    const { alreadyVisited, limitReached } = await this.state.markUrlVisited(payload.jobId, normUrl, payload.pageLimit, payload.taskId);
    if (alreadyVisited) {
      await this.state.bumpJobStat(payload.jobId, 'urlsSkipped');
      await this.inventory.markExcluded(payload.jobId, normUrl, 'duplicate');
      return false;
    }
    if (limitReached) {
      // Mark the job status as LIMIT_REACHED so the UI shows it correctly
      await this.state.bumpJobStat(payload.jobId, 'urlsSkipped');
      await this.state.setJobCrawlStatus(payload.jobId, 'LIMIT_REACHED');
      await this.inventory.markExcluded(payload.jobId, normUrl, 'crawl_budget_exceeded');
      return false;
    }

    if (payload.depth > payload.maxDepth) {
      await this.state.bumpJobStat(payload.jobId, 'urlsSkipped');
      await this.inventory.markExcluded(payload.jobId, normUrl, 'skipped_by_configuration');
      return false;
    }

    // Crawl trap protection before spending budget or fetching
    const trap = detectCrawlTrap(normUrl);
    if (trap.isTrap) {
      await this.state.bumpJobStat(payload.jobId, 'urlsSkipped');
      await this.inventory.markExcluded(payload.jobId, normUrl, 'crawl_trap');
      return false;
    }

    // Prefer DiscoveryService's unified parsed robots.txt rules when loaded for
    // this job; fall back to legacy RobotsService for unit tests/uninitialized state.
    const crawlState = await this.state.loadCrawlState(payload.jobId).catch(() => ({ robots: undefined }));
    const unifiedRobots = crawlState?.robots ? this.discovery.isAllowed(crawlState.robots, normUrl) : undefined;
    const allowed = unifiedRobots ? unifiedRobots.allowed : await this.robots.isUrlAllowed(normUrl);
    if (!allowed) {
      await this.state.bumpJobStat(payload.jobId, 'urlsSkipped');
      await this.state.bumpJobStat(payload.jobId, 'robotsBlocked');
      // Excluded, never removed: a URL robots.txt forbids is still a URL the
      // site published, and hiding it makes the sitemap and the crawl
      // disagree with no way to see why.
      await this.inventory.markExcluded(payload.jobId, normUrl, 'robots_blocked', { robotsAllowed: false });
      return false;
    }

    return true;
  }

  /** A crawl may ask for fewer renders than the deployment allows, never more. */
  private renderBudgetFor(payload: PageFetchPayload): number {
    if (process.env.CRAWL_RENDER_ALL_PAGES === 'true' && payload.renderBudget === undefined) {
      // Total work is unlimited; simultaneous browser work is still bounded
      // by BrowserPoolService and the worker's page-fetch concurrency.
      return Number.MAX_SAFE_INTEGER;
    }
    const deploymentBudget = Number(process.env.CRAWL_MAX_RENDERED_PAGES || 100);
    return payload.renderBudget !== undefined ? Math.min(payload.renderBudget, deploymentBudget) : deploymentBudget;
  }

  /** Resolves whether a website's saved business profile indicates quote-based B2B behavior. */
  private async resolveWebsiteIsB2B(websiteId: string): Promise<boolean> {
    const cached = this.websiteB2bCache.get(websiteId);
    if (cached && Date.now() - cached.cachedAt < 5 * 60_000) return cached.isB2B;
    try {
      const website = await this.prisma.website?.findUnique?.({
        where: { id: websiteId },
        select: { projectId: true },
      });
      if (!website?.projectId || !this.prisma.projectBusinessProfile?.findUnique) {
        this.websiteB2bCache.set(websiteId, { isB2B: false, cachedAt: Date.now() });
        return false;
      }
      const profile = await this.prisma.projectBusinessProfile.findUnique({
        where: { projectId: website.projectId },
        select: { businessTypeV2: true, userOverrideType: true, businessModel: true, detectedFeaturesJson: true },
      });
      const features = profile?.detectedFeaturesJson as Record<string, unknown> | null;
      const isB2B = Boolean(
        features?.quoteBasedPricing === true ||
          ['b2b_quote', 'b2b_ecommerce', 'manufacturer', 'exporter', 'importer', 'wholesaler', 'distributor'].includes(
            String(profile?.userOverrideType || profile?.businessTypeV2 || profile?.businessModel || '').toLowerCase(),
          ),
      );
      this.websiteB2bCache.set(websiteId, { isB2B, cachedAt: Date.now() });
      return isB2B;
    } catch {
      return false;
    }
  }

  /** Runs every analyser over a fetched page. A response with no HTML body yields empty results. */
  private analysePage(
    fetchRes: ReturnType<CrawlerService['toLegacyFetchResult']>,
    normUrl: string,
    headers?: Record<string, string>,
    schemaContext?: { isB2B?: boolean },
  ) {
    let $ = cheerio.load('');
    let htmlData = this.htmlExtractor.extract($, normUrl, headers);
    let images = [] as any[];
    let links: any = { internalLinks: [], externalLinks: [], brokenAnchors: [], nofollowLinks: [], internalCount: 0, externalCount: 0, totalCount: 0, navigationLabels: [], jsOnlyControls: [] };
    let schemas = [] as any[];
    let content: any = { wordCount: 0, readingTimeMin: 0, contentHash: '', simHash: '', headingStructureErrors: [], imageCount: 0, internalLinkDensity: 0, externalLinkDensity: 0 };

    if (fetchRes.statusCode === 200 && fetchRes.html && (fetchRes.contentType?.includes('html') || !fetchRes.contentType)) {
      $ = cheerio.load(fetchRes.html);
      htmlData = this.htmlExtractor.extract($, normUrl, headers);
      images = this.imageAnalyzer.analyzeImages($, normUrl);
      links = this.linkAnalyzer.analyzeLinks($, normUrl);
      schemas = this.schemaValidator.validateSchemas(htmlData.jsonLd, {
        isB2B: Boolean(schemaContext?.isB2B),
        microdataEntities: (htmlData as any).microdataEntities,
        rdfaEntities: (htmlData as any).rdfaEntities,
        malformedJsonLd: (htmlData as any).malformedJsonLd,
        pageUrl: normUrl,
      } as any);
      content = this.contentAnalyzer.analyzeContent(fetchRes.html, htmlData.h1, htmlData.h2, htmlData.h3, images.length, links.internalCount, links.externalCount);
    }

    return { $, htmlData, images, links, schemas, content };
  }

  /**
   * Every internal URL a page points at: its anchors, plus the ones only its
   * structured data, canonical, hreflang, and pagination links name.
   */
  private collectInternalTargets(links: any, htmlData: any, $: cheerio.CheerioAPI, normUrl: string) {
    const allInternalTargets = [...links.internalLinks];
    const existingTargets = new Set(allInternalTargets.map((l: any) => l.targetUrl));

    // JSON-LD structured data URLs
    if (htmlData.jsonLd && htmlData.jsonLd.length > 0) {
      const jsonUrls = extractUrlsFromJsonLd(htmlData.jsonLd, normUrl);
      for (const jUrl of jsonUrls) {
        if (!existingTargets.has(jUrl)) {
          existingTargets.add(jUrl);
          allInternalTargets.push({ targetUrl: jUrl, anchorText: 'structured_data', isSyntheticDiscovery: true });
        }
      }
    }

    // Canonical target
    if (htmlData.canonicalUrl && isInternalTargetUrl(htmlData.canonicalUrl, normUrl)) {
      if (!existingTargets.has(htmlData.canonicalUrl)) {
        existingTargets.add(htmlData.canonicalUrl);
        allInternalTargets.push({ targetUrl: htmlData.canonicalUrl, anchorText: 'canonical', isSyntheticDiscovery: true });
      }
    }

    // Hreflang alternate internal targets
    if (Array.isArray(htmlData.hreflangs)) {
      for (const hl of htmlData.hreflangs) {
        if (hl?.href && isInternalTargetUrl(hl.href, normUrl) && !existingTargets.has(hl.href)) {
          existingTargets.add(hl.href);
          allInternalTargets.push({ targetUrl: hl.href, anchorText: 'hreflang', isSyntheticDiscovery: true });
        }
      }
    }

    // Pagination links: link[rel="next"], link[rel="prev"]
    $('link[rel="next" i], link[rel="prev" i]').each((_, el) => {
      const href = $(el).attr('href');
      if (href) {
        try {
          const abs = new URL(href, normUrl).toString();
          if (isInternalTargetUrl(abs, normUrl) && !existingTargets.has(abs)) {
            existingTargets.add(abs);
            allInternalTargets.push({ targetUrl: abs, anchorText: 'pagination', isSyntheticDiscovery: true });
          }
        } catch {}
      }
    });

    return allInternalTargets;
  }

  /**
   * Counts this task off the crawl, and finishes the crawl when it was the last.
   * Runs in `finally`, so a page that was skipped or failed still counts.
   */
  private async settlePageFetchTask(payload: PageFetchPayload): Promise<void> {
    if (this.queue.pageFetchQueue) {
      if (process.env.CRAWL_FAIR_SCHEDULING === 'true') {
        if (await this.queue.getPendingTasks(payload.jobId) === 0) await this.completeJob(payload.jobId);
        return;
      }
      // Settled by task identity, not by arrival: BullMQ runs a task again
      // after a retry or a lapsed lock, and counting those re-runs as
      // separate work is what drove the counter to zero with most of the
      // site still queued. `alreadySettled` means this run is a duplicate of
      // one already accounted for, so the crawl is not finished by it.
      const { remaining, alreadySettled } = await this.queue.settlePageFetchTask(payload.jobId, payload.taskId);
      if (!alreadySettled && remaining <= 0) {
        const job = await this.prisma.crawlJob.findUnique({ where: { id: payload.jobId } });
        if (job && job.status === 'RUNNING') {
          await this.completeJob(payload.jobId);
        }
      }
    }
  }

  /**
   * Maps a v2 fetch outcome onto the shape the existing analysis pipeline
   * expects.
   *
   * An adapter rather than a rewrite of every analyser: the extractors, the
   * link and image analysers and the issue engine all read `{ html, statusCode,
   * contentType, ... }`, and they are correct — the defect was never in them,
   * it was in what they were being fed. `html` is the rendered DOM whenever the
   * render tier ran, which is the whole point.
   *
   * `statusCode` is 0 when no origin answered. That is not a real HTTP status,
   * so every existing reader asking `=== 200` or `>= 400` simply does not match
   * it, rather than counting our network failure as the customer's defect.
   */
  private toLegacyFetchResult(outcome: FetchOutcome) {
    return {
      url: outcome.url,
      finalUrl: outcome.finalUrl,
      statusCode: outcome.statusCode ?? 0,
      // How fast the origin answered, not how long we took.
      //
      // `totalMs` is our own wall clock for the whole fetch: the static
      // request, the render, and the time the render spent queued behind
      // another one on the single permit a small instance allows. Stored as
      // the page's response time, a contended crawl makes the customer's site
      // look slow — the 2026-09-16 milquufresh crawl recorded 224,897ms
      // "average latency", which was our queue, and the Performance tab then
      // multiplied it into an LCP of 359.8 seconds. TTFB is the figure that
      // means what the column says.
      responseTimeMs: outcome.ttfbMs ?? outcome.totalMs,
      contentType: outcome.contentType,
      html: outcome.html,
      redirectChain: outcome.statusChain.map((hop) => hop.url),
      engine: outcome.tier === 'rendered' ? ('playwright' as const) : ('cheerio' as const),
      errorMessage: outcome.error?.message,
    };
  }

  /**
   * Enqueues discovered internal links for BFS crawling
   */
  /**
   * The internal links that appear in the rendered DOM and not in the bytes the
   * origin served.
   *
   * Returned as a set of normalized URLs so the inventory can credit them to
   * `javascript_dom`. An empty set when the page was never rendered, which is
   * the honest answer: no render means no evidence either way, not zero.
   */
  private linksOnlyInRenderedDom(outcome: { rawHtml?: string; renderedHtml?: string; tier?: string }, pageUrl: string): Set<string> {
    const jsOnly = new Set<string>();
    if (outcome.tier !== 'rendered' || !outcome.renderedHtml) return jsOnly;

    try {
      const rawLinks = new Set(
        this.discovery.extractLinks(outcome.rawHtml || '', pageUrl).map((l) => l.normalizedUrl),
      );
      for (const link of this.discovery.extractLinks(outcome.renderedHtml, pageUrl)) {
        if (!rawLinks.has(link.normalizedUrl)) jsOnly.add(link.normalizedUrl);
      }
    } catch {
      // Extraction is best-effort; a parse failure must not lose the links
      // themselves, which are enqueued by the caller either way.
    }
    return jsOnly;
  }

  private async discoverInternalLinksAndEnqueue(
    payload: PageFetchPayload,
    internalLinks: any[],
    sourcePageId: string,
    jsOnlyTargets: Set<string> = new Set(),
  ): Promise<void> {
    // Collect all eligible BFS links first, then bulk-enqueue them atomically.
    // Enqueueing one-by-one while workers are running creates the same race as
    // the seed URL loop: a worker that finishes between two enqueue calls can
    // drop the pending counter to 0 and trigger completeJob prematurely.
    const newPayloads: PageFetchPayload[] = [];
    // Links to a page this crawl already has, under another spelling or the
    // same one. Not enqueued: the fetch would only discover the claim and drop
    // the task. On aivaenterprises.com, whose sitemap says www and whose links
    // do not, that was a second task for every page on the site.
    const alreadyClaimed: string[] = [];
    const batchKeys = new Set<string>();

    const SYNTHETIC_ANCHORS = new Set(['bundle', 'structured_data', 'canonical', 'pagination', 'hreflang']);
    const edgeRows: Prisma.InternalLinkEdgeCreateManyInput[] = [];
    const linkRows: Prisma.LinkCreateManyInput[] = [];

    const claimedTargets = await this.state.claimedUrls(payload.jobId, [...new Set(internalLinks.map(link => this.state.normalizeUrl(link.targetUrl)))]);
    for (const link of internalLinks) {
      const targetClean = this.state.normalizeUrl(link.targetUrl);
      const isSynthetic = Boolean(link.isSyntheticDiscovery) || SYNTHETIC_ANCHORS.has(String(link.anchorText || '').toLowerCase());

      // Only persist real HTML <a href> hyperlinks to `Link` and `InternalLinkEdge`
      // so synthetic discovery references (sitemap/canonical/JSON-LD/bundle/hreflang)
      // never masquerade as real incoming HTML internal links during orphan detection.
      if (!isSynthetic) {
        linkRows.push({ sourcePageId, targetUrl: targetClean, linkType: 'INTERNAL',
          anchorText: link.anchorText || undefined, isNofollow: link.isNofollow || false });

        edgeRows.push({
          crawlJobId: payload.jobId,
          sourcePageId,
          sourceUrl: this.state.normalizeUrl(payload.targetUrl),
          targetUrl: targetClean,
          finalDestination: targetClean,
          originalHref: link.originalHref || link.targetUrl,
          resolvedUrl: targetClean,
          anchorText: link.anchorText || null,
          domLocation: link.domLocation || 'body',
          linkPlacement: link.linkPlacement || 'contextual',
          sourceStage: jsOnlyTargets.has(targetClean) ? 'RENDERED' : 'RAW',
          isNofollow: Boolean(link.isNofollow),
          isJsOnlyControl: false,
        });
      }

      // The link is still recorded above — it exists on the page and the graph
      // should know about it — but a file is not fetched.
      if (!isCrawlablePage(targetClean)) continue;

      if (isDiscoveryParameterVariant(targetClean)) {
        await this.inventory.markExcluded(payload.jobId, targetClean, 'parameter_variant').catch(() => {});
        continue;
      }

      const trap = detectCrawlTrap(targetClean);
      if (trap.isTrap) {
        await this.inventory.markExcluded(payload.jobId, targetClean, 'crawl_trap').catch(() => {});
        continue;
      }

      const key = this.state.visitKey(targetClean);
      if (batchKeys.has(key)) continue;
      batchKeys.add(key);
      if (claimedTargets.has(targetClean)) {
        alreadyClaimed.push(targetClean);
        continue;
      }

      if (payload.depth + 1 <= payload.maxDepth) {
        newPayloads.push({
          jobId: payload.jobId,
          websiteId: payload.websiteId,
          domain: payload.domain,
          targetUrl: targetClean,
          startUrl: payload.startUrl,
          sourceUrl: payload.targetUrl,
          depth: payload.depth + 1,
          maxDepth: payload.maxDepth,
          rateLimitDelayMs: payload.rateLimitDelayMs,
          pageLimit: payload.pageLimit,
          deadlineAt: payload.deadlineAt,
          renderBudget: payload.renderBudget,
        });
      }
    }

    // Await the graph evidence before a page is marked settled. Preserve
    // every anchor occurrence; the inventory deduplicates fetch targets only.
    if (linkRows.length > 0) {
      for (let offset = 0; offset < linkRows.length; offset += 200) {
        await this.prisma.link.createMany({ data: linkRows.slice(offset, offset + 200) });
      }
    }
    if (edgeRows.length > 0 && this.prisma.internalLinkEdge?.createMany) {
      for (let offset = 0; offset < edgeRows.length; offset += 200) {
        await this.prisma.internalLinkEdge.createMany({ data: edgeRows.slice(offset, offset + 200), skipDuplicates: true });
      }
    }

    if (internalLinks.length > 0) {
      // `internalLinksFound` counts link *events* — every anchor on every page.
      // It is not a URL count and must never be presented as one: a nav menu
      // repeated across 32 pages is 32 events over a handful of URLs. The
      // inventory below is where the unique URLs go.
      await this.state.bumpJobStat(payload.jobId, 'internalLinksFound', internalLinks.length);
      const sourceIsHomepage = (() => {
        try {
          const p = new URL(payload.targetUrl).pathname;
          return p === '' || p === '/';
        } catch {
          return false;
        }
      })();
      const inventoryAdditions: Array<{ url: string; source: string; sourceUrl: string; depth: number }> = [];
      for (const link of internalLinks) {
        const normalized = this.state.normalizeUrl(link.targetUrl);
        if (link.anchorText === 'canonical') {
          inventoryAdditions.push({ url: normalized, source: 'canonical', sourceUrl: payload.targetUrl, depth: payload.depth + 1 });
          continue;
        }
        if (link.anchorText === 'bundle') {
          inventoryAdditions.push({ url: normalized, source: 'bundle', sourceUrl: payload.targetUrl, depth: payload.depth + 1 });
          continue;
        }
        const isJsOnly = jsOnlyTargets.has(normalized);
        inventoryAdditions.push({
          url: normalized,
          source: isJsOnly ? 'javascript_dom' : sourceIsHomepage ? 'homepage' : 'internal_link',
          sourceUrl: payload.targetUrl,
          depth: payload.depth + 1,
        });
        // A JS-rendered link on the homepage was discovered via BOTH the homepage and JavaScript DOM.
        if (isJsOnly && sourceIsHomepage) {
          inventoryAdditions.push({
            url: normalized,
            source: 'homepage',
            sourceUrl: payload.targetUrl,
            depth: payload.depth + 1,
          });
        }
      }
      await this.inventory
        .record(payload.jobId, inventoryAdditions)
        .catch((error) => { if (process.env.CRAWL_FAIR_SCHEDULING === 'true') throw error; });
    }

    // Recorded after the inventory rows exist, so each spelling reads as the
    // page it is rather than as a URL still waiting in the queue.
    for (const claimedUrl of alreadyClaimed) {
      await this.inventory.markExcluded(payload.jobId, claimedUrl, 'duplicate').catch(() => undefined);
    }

    if (newPayloads.length === 0) return;

    if (this.queue.pageFetchQueue) {
      // Bulk-enqueue: pre-increments by newPayloads.length atomically,
      // then commits all jobs to Redis in one pipeline.
      try {
        await this.queue.bulkAddPageFetchTasks(newPayloads, 0);
        await this.inventory.markQueued(payload.jobId, newPayloads.map((task) => task.targetUrl));
      } catch (err) {
        this.logger.error(`[JOB ${payload.jobId}] Link enqueue failed; marking ${newPayloads.length} URL(s) queue_failed.`, err);
        for (const task of newPayloads) {
          await this.inventory.markExcluded(payload.jobId, task.targetUrl, 'queue_failed');
        }
      }
    } else {
      const localQueue = this.localJobQueues.get(payload.jobId);
      if (localQueue) {
        localQueue.push(...newPayloads);
        await this.inventory.markQueued(payload.jobId, newPayloads.map((task) => task.targetUrl));
      }
    }
  }

  async completeJob(jobId: string): Promise<void> {
    if (this.queue.finalizeQueue) return this.queue.enqueueFinalization(jobId);
    await this.finalizeCrawlJob(jobId);
  }

  async recordFinalizationFailure(jobId: string): Promise<void> {
    await this.prisma.crawlJob.updateMany({ where: { id: jobId, status: 'RUNNING' }, data: {
      status: 'FAILED', finishedAt: new Date(),
      errorMessage: 'Page fetching finished but required crawl finalization failed after retries. Stored pages are preserved; retry finalization after checking worker logs.',
    } });
  }

  async finalizeCrawlJob(jobId: string): Promise<void> {
    const redis = this.queue?.getRedisClient?.();
    const token = `${process.pid}-${Date.now()}-${Math.random()}`;
    const key = `job:${jobId}:completing`;
    if (redis && await redis.set(key, token, 'PX', 180000, 'NX') !== 'OK') throw new Error('Crawl finalization is already owned by another worker');
    let lost = false;
    const guard = async () => {
      if (lost || (redis && await redis.eval("if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('PEXPIRE', KEYS[1], 180000) end return 0", 1, key, token) !== 1)) {
        lost = true; throw new Error('Lost crawl finalization lease; retry without publishing stale completion');
      }
    };
    const renewal = redis ? setInterval(() => { void guard().catch(() => { lost = true; }); }, 30000) : undefined;
    renewal?.unref?.();
    try {
      await CrawlerService.prototype.completeJobUnlocked.call(this, jobId, guard);
    } finally {
      if (renewal) clearInterval(renewal);
      if (redis) await redis.eval("if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end return 0", 1, key, token);
    }
  }

  private async completeJobUnlocked(jobId: string, guard: () => Promise<void> = async () => {}): Promise<void> {
    await guard();
    const job = await this.prisma.crawlJob.findUnique({ where: { id: jobId } });
    // A cancelled crawl stays cancelled. The in-memory worker pool calls this
    // when its workers drain, and a crawl cancelled mid-flight (its competitor
    // removed) would otherwise be analysed and re-labelled COMPLETED.
    if (!job || job.status === 'COMPLETED' || job.status === 'CANCELLED') return;

    this.logger.log(`[JOB ${jobId}] Crawl job finished. Running final Graph Link Equity & Orphan analysis...`);
    try {
      await this.graphService.generateGraphReport(jobId);
    } catch (graphErr) {
      this.logger.error(`[JOB ${jobId}] Graph analysis error; finalization will retry`, graphErr);
      throw graphErr;
    }

    // Site-level findings MUST run BEFORE querying issues and computing the
    // finalized crawl summary & health score, otherwise site-level findings
    // (sitemap errors, domain blocks, etc.) are omitted from totalFindings,
    // uniqueIssuesCount, and the persisted healthScore.
    await guard();
    await this.recorder.persistSiteFindings(jobId, job.websiteId);
    await this.issueEngine.reconcileTemplateContent(jobId, job.websiteId);

    // 1. Retrieve crawled pages, issues, and performance records to calculate
    // the single authoritative health score and diagnostics.
    const pages = await findAll((paging) =>
      this.prisma.page.findMany({
        where: { crawlJobId: jobId },
        select: {
          id: true,
          url: true,
          statusCode: true,
          responseTimeMs: true,
          indexability: true,
          blockedSuspected: true,
          jsRequired: true,
          discoverySource: true,
        },
        ...paging,
      }),
    );

    const issues = await findAll((paging) =>
      this.prisma.issue.findMany({
        where: { crawlJobId: jobId },
        select: {
          id: true,
          issueType: true,
          severity: true,
          confidence: true,
          affectedUrl: true,
          dedupKey: true,
          page: { select: { url: true } },
        },
        ...paging,
      }),
    );

    const performanceRows = this.prisma.performance?.findMany
      ? (
          await this.prisma.performance
            .findMany({
              where: { page: { crawlJobId: jobId } },
              select: { lcpMs: true, inpMs: true, clsScore: true },
            })
            .catch(() => [])
        ).map((row) => ({ lcpMs: row.lcpMs, inpMs: row.inpMs, cls: row.clsScore }))
      : [];

    // Continuity across crawls. Runs after site findings so everything this
    // crawl has to say is on the table before it is compared with last time's;
    // reconciling first would read a site-level finding raised moments later
    // as absent, and resolve something that is still true.
    try {
      const projectId = await this.recorder.resolveProjectId(job.websiteId);
      await this.issueEngine.reconcileAgainstPreviousCrawl(projectId, jobId);
    } catch (reconcileErr) {
      // A crawl that cannot be reconciled is still a crawl worth finishing.
      // The next one reconciles against this one and recovers the history.
      this.logger.error(`[JOB ${jobId}] Issue reconciliation failed`, reconcileErr);
    }

    const totalPages = pages.length;
    const totalFindings = issues.length;

    // Deduplicate issues by dedupKey or (pageUrl + issueType)
    const uniqueIssueMap = new Map<string, (typeof issues)[0]>();
    for (const issue of issues) {
      const key = issueKey(issue);
      if (!uniqueIssueMap.has(key)) uniqueIssueMap.set(key, issue);
    }
    const uniqueIssuesCount = uniqueIssueMap.size;

    // 2. Authoritative health score.
    //
    // Computed by the same function the dashboard calls, so the gauge and the
    // breakdown printed beside it cannot disagree. The previous scorer lived
    // only on this side and counted every page equally, including the ones we
    // never managed to fetch — which is how a site whose homepage we failed to
    const { sitemapUrls: sitemapSet } = await this.state.loadCrawlState(jobId);
    const stats = this.state.jobStats.get(jobId);
    const sharedStats = await this.state.readJobStats(jobId);
    // Read off the inventory rows, not off a counter.
    //
    // `job.pagesDiscovered` is written once, at seed time, so it cannot include
    // a URL found in a link while the crawl ran. Using it as the denominator
    // meant discovered could never exceed crawled, and the coverage card could
    // only ever print 100%. The inventory has one row per unique URL whatever
    // became of it, so the figure below is the number of URLs this crawl knows
    // about, and it reconciles with the table the UI renders beneath it.
    const inventoryMetrics = await this.inventory.metrics(jobId).catch((err) => {
      this.logger.warn(`[JOB ${jobId}] Inventory metrics unavailable: ${(err as Error).message}`);
      return null;
    });

    const urlsSkipped = sharedStats.urlsSkipped;
    const robotsBlocked = sharedStats.robotsBlocked;
    const internalLinksFound = sharedStats.internalLinksFound;

    // The fallback is the old seed count, which is a floor rather than a
    // pretence: without the inventory we genuinely do not know how many URLs
    // were found, and the crawled total is the least it can be.
    const urlsDiscovered = inventoryMetrics
      ? Math.max(inventoryMetrics.urlsDiscovered, totalPages)
      : Math.max(job.pagesDiscovered || stats?.urlsDiscovered || 0, totalPages);

    // `internalLinksFound` is an event count and stays one. The URL count per
    // source comes from the inventory, where one URL found five times is one.
    const discoveryEvents = { internal_link: internalLinksFound };

    const crawlSummary = computeCrawlSummary({
      pages: pages.map((p) => ({
        url: p.url,
        statusCode: p.statusCode,
        indexability: p.indexability,
        blockedSuspected: p.blockedSuspected,
        jsRequired: p.jsRequired,
        discoverySource: p.discoverySource,
      })),
      issues: Array.from(uniqueIssueMap.values()).map((i) => ({
        issueType: i.issueType,
        severity: i.severity,
        confidence: (i as any).confidence || 'CONFIRMED',
        affectedUrl: i.page?.url || i.affectedUrl,
      })),
      performance: performanceRows,
      discoveryMetrics: {
        urlsDiscovered,
        urlsQueued: inventoryMetrics?.urlsQueued ?? urlsDiscovered,
        urlsCrawled: totalPages,
        failed: inventoryMetrics?.failed ?? pages.filter((p) => p.statusCode == null || p.statusCode >= 400).length,
        duplicates: inventoryMetrics?.duplicates ?? urlsSkipped,
        canonicalized: inventoryMetrics?.canonicalized,
        filesLinked: inventoryMetrics?.filesLinked,
        bySource: inventoryMetrics?.bySource,
        discoveryEvents,
        multiSourceUrls: inventoryMetrics?.multiSourceUrls,
        renderedPages: inventoryMetrics?.renderedPages,
        // Whether the render tier ran at all, which the UI needs in order to
        // say "Not scanned" instead of printing a zero it cannot stand behind.
        renderingEnabled: (await this.state.rendersUsed(jobId)) > 0 || (inventoryMetrics?.renderedPages ?? 0) > 0,
        discoveredNotCrawled: inventoryMetrics?.discoveredNotCrawled,
      },
    });
    const scoreResult = crawlSummary.health;
    const healthScore = scoreResult.score;
    const rendersUsedCount = await this.state.rendersUsed(jobId);
    const crawlerIdentity = {
      name: 'Reigel Crawler',
      userAgentToken: process.env.CRAWLER_UA_TOKEN || 'GrowthXBot',
      userAgent: process.env.CRAWLER_USER_AGENT || REIGEL_CRAWLER_UA,
      isVerifiedGooglebot: false,
      renderMode: rendersUsedCount > 0 || (inventoryMetrics?.renderedPages ?? 0) > 0
        ? 'hybrid_static_and_playwright'
        : 'static_http',
      renderedPages: inventoryMetrics?.renderedPages ?? rendersUsedCount,
    };

    // 3. Check previous completed crawl job to count resolved issues
    let resolvedIssuesCount = 0;
    try {
      const previousJob = await this.prisma.crawlJob.findFirst({
        where: {
          websiteId: job.websiteId,
          status: 'COMPLETED',
          id: { not: jobId },
        },
        orderBy: { finishedAt: 'desc' },
        select: { id: true },
      });

      if (previousJob) {
        const prevIssues = await findAll((paging) =>
          this.prisma.issue.findMany({
            where: { crawlJobId: previousJob.id },
            select: { id: true, dedupKey: true, issueType: true, affectedUrl: true, page: { select: { url: true } } },
            ...paging,
          }),
        );

        const currentKeys = new Set(uniqueIssueMap.keys());
        // Only count a prior issue as genuinely resolved when its URL was
        // actually re-crawled cleanly (non-blocked 2xx/3xx) in this run.
        // Never mark an issue resolved simply because its URL was skipped.
        const cleanlyCrawledUrls = new Set(
          pages
            .filter((p) => !p.blockedSuspected && typeof p.statusCode === 'number' && p.statusCode >= 200 && p.statusCode < 400)
            .map((p) => this.state.normalizeUrl(p.url)),
        );
        const countedPrevKeys = new Set<string>();
        for (const prev of prevIssues) {
          const prevKey = issueKey(prev);
          if (countedPrevKeys.has(prevKey)) continue;
          countedPrevKeys.add(prevKey);
          if (currentKeys.has(prevKey)) continue;
          const rawUrl = prev.page?.url || prev.affectedUrl;
          // Site-level issues without a page URL are verifiable when the crawl read >=1 clean page;
          // page-level issues require the specific affected URL to have been re-crawled cleanly.
          if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) {
            if (cleanlyCrawledUrls.size > 0) resolvedIssuesCount++;
          } else if (cleanlyCrawledUrls.has(this.state.normalizeUrl(rawUrl))) {
            resolvedIssuesCount++;
          }
        }
      }
    } catch (diffErr) {
      this.logger.warn(`[JOB ${jobId}] Failed to calculate resolved issues against previous job`, diffErr);
    }

    // 4. Calculate quality diagnostics
    const { statusCodes: statusCodeDist, avgResponseTimeMs } = responseStats(pages);

    const startedAt = job.startedAt || new Date();
    const finishedAt = new Date();
    const durationSeconds = Math.max(0, Math.round((finishedAt.getTime() - startedAt.getTime()) / 1000));

    // Determine final crawl status:
    // COMPLETED    — queue fully exhausted, no ceiling hit
    // LIMIT_REACHED — page ceiling or time budget was hit (explicitly configured cap)
    // PARTIAL      — stall sweep or error finalized a crawl before queue exhaustion
    const crawlStatus: 'COMPLETED' | 'LIMIT_REACHED' | 'PARTIAL' = sharedStats.crawlStatus;

    const urlsCrawled = totalPages;
    const urlsEligible = Math.max(urlsDiscovered - urlsSkipped, urlsCrawled);
    // Null, not 100, when there is nothing to divide by. Defaulting an
    // unmeasurable coverage to "complete" is how a truncated crawl reported
    // itself as whole.
    const crawlCoveragePercent =
      urlsDiscovered > 0 ? Math.round((urlsCrawled / urlsDiscovered) * 100) : null;

    const qualityDiagnostics = {
      durationSeconds,
      startedAt: startedAt.toISOString(),
      finishedAt: finishedAt.toISOString(),
      pagesCrawled: urlsCrawled,
      statusCodes: statusCodeDist,
      avgResponseTimeMs,
      sitemapFound: sitemapSet.size > 0,
      sitemapUrlsCount: sitemapSet.size,
      // Richer crawl summary
      urlsDiscovered,
      urlsEligible,
      urlsCrawled,
      urlsSkipped,
      robotsBlocked,
      internalLinksFound,
      crawlCoveragePercent,
      crawlStatus,
      /**
       * The crawl's books, as rows rather than as counters. `urlsCrawled` plus
       * `notCrawled` equals `urlsDiscovered` by construction, and every URL in
       * `notCrawledReasons` carries the reason it was not fetched.
       */
      inventory: inventoryMetrics,
      internalLinkEvents: internalLinksFound,
      totalFindings,
      uniqueIssuesCount,
      resolvedIssuesCount,
      scoreBreakdown: scoreResult,
      /** Explicit identity of the crawler that ran this audit (not verified Googlebot). */
      crawlerIdentity,
      /** The one computed view of this crawl. Every surface reads from here. */
      summary: crawlSummary,
    };

    await guard();
    const _finished = await this.prisma.crawlJob.update({
      where: { id: jobId },
      data: {
        status: 'COMPLETED',
        finishedAt,
        healthScore,
        pagesCrawled: totalPages,
        // Corrected to what the crawl actually found. Left at the seed count it
        // was written with at startup, this understates discovery by every URL
        // reached through a link.
        pagesDiscovered: urlsDiscovered,
        issuesFound: totalFindings,
        uniqueIssuesCount,
        resolvedIssuesCount,
        qualityDiagnostics: qualityDiagnostics as any,
      },
      include: { website: { select: { project: { select: { organizationId: true } } } } },
    });

    this.logger.log(
      `[JOB ${jobId}] ${crawlStatus} — Health Score ${healthScore != null ? `${healthScore}/100` : 'Insufficient data'}, ${totalFindings} findings (${uniqueIssuesCount} unique, ${resolvedIssuesCount} resolved), ${urlsCrawled}/${urlsDiscovered} URLs in ${durationSeconds}s (coverage ${crawlCoveragePercent}%).`,
    );

    this.crawlerGateway.broadcastProgress(jobId, {
      status: crawlStatus,
      pagesCrawled: totalPages,
      healthScore,
      uniqueIssuesCount,
      resolvedIssuesCount,
      urlsDiscovered,
      crawlCoveragePercent,
    });

    this.releaseActiveCrawlMetric(jobId);
    this.psiTriggeredPerJob.delete(jobId);
    this.state.dropLocal(jobId);
    await this.state.forgetCrawlState(jobId);

    await this.announceCompletion(jobId, job.websiteId);
  }

  /**
   * Tells whoever is listening that a crawl finished, and what it crawled.
   *
   * A finished crawl is the start of the rest of the customer's onboarding —
   * the business behind the site is read from it, competitors are identified
   * from that, and their crawls follow — but none of that work can be reached
   * from here by an import. The chain runs
   * pipeline -> market research -> competitor crawl -> this service, so
   * injecting the pipeline would close the loop and Nest would refuse to
   * build the graph.
   *
   * Listeners register themselves instead, which keeps every dependency in
   * this module pointing one way: the crawler still knows nothing about who
   * consumes a crawl, and a deployment with no listener behaves exactly as
   * this service did before.
   */
  private async announceCompletion(jobId: string, websiteId: string): Promise<void> {
    for (const handler of this.completionHandlers) {
      try {
        await handler(jobId, websiteId);
      } catch (err) {
        // The crawl is finished and stored. Whatever a listener wanted to do
        // with it is follow-on work, and failing it must not un-finish a job.
        this.logger.error(`[JOB ${jobId}] Crawl completion handler failed`, err);
      }
    }
  }

  /**
   * Registers work to run once a crawl has completed and been stored.
   *
   * Called by the listener during its own module init, so ordering does not
   * matter: a crawl cannot complete before the application has started.
   */
  onCrawlCompleted(handler: CrawlCompletionHandler): void {
    this.completionHandlers.push(handler);
  }

}

/**
 * Deployment-wide crawl ceilings. A caller can ask for less, never more: the
 * workers are shared by every customer, and one crawl at concurrency 500 or
 * depth 1,000 degrades all of them.
 */
export function crawlLimits() {
  const num = (name: string, fallback: number) => {
    const value = Number(process.env[name]);
    return Number.isFinite(value) && value > 0 ? value : fallback;
  };
  return {
    maxConcurrency: num('CRAWL_MAX_CONCURRENCY', 10),
    maxDepth: num('CRAWL_MAX_DEPTH', 25),
    defaultPageLimit: num('CRAWL_DEFAULT_PAGE_LIMIT', 2000),
    maxPageLimit: num('CRAWL_MAX_PAGE_LIMIT', 100_000),
    unlimitedPages: process.env.CRAWL_UNLIMITED_PAGES === 'true',
  };
}

function clamp(value: number, min: number, max: number): number {
  const n = Math.floor(Number(value));
  if (!Number.isFinite(n)) return min;
  return Math.min(Math.max(n, min), max);
}
