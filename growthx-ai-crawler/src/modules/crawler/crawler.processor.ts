import { Injectable, Logger, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { Worker, Job, DelayedError } from 'bullmq';
import { QueueService, CrawlJobPayload, PageFetchPayload, PageSpeedPayload } from '../queue/queue.service';
import { CrawlerService } from './crawler.service';
import { crawlerRoles, validateCrawlerSettings } from './worker-roles';
import { PageRetry } from './page-retry';

@Injectable()
export class CrawlerProcessor implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(CrawlerProcessor.name);
  private crawlJobWorker?: Worker<CrawlJobPayload>;
  private pageFetchWorker?: Worker<PageFetchPayload>;
  private pageRenderWorker?: Worker<PageFetchPayload>;
  private finalizeWorker?: Worker<{ jobId: string }>;
  private pageSpeedWorker?: Worker<PageSpeedPayload>;
  /** Resolves once the workers have been started, or decided against. */
  private startup?: Promise<void>;

  constructor(
    private readonly queue: QueueService,
    private readonly crawlerService: CrawlerService
  ) {}

  get workerStatus(): Record<string, unknown> {
    return {
      crawlJobs: Boolean(this.crawlJobWorker?.isRunning()),
      pageFetch: Boolean(this.pageFetchWorker?.isRunning()),
      pageRender: Boolean(this.pageRenderWorker?.isRunning()),
      finalize: Boolean(this.finalizeWorker?.isRunning()),
      roles: [...crawlerRoles()],
      pageSpeed: Boolean(this.pageSpeedWorker?.isRunning()),
      splitRenderQueue: process.env.CRAWL_SPLIT_RENDER_QUEUE === 'true',
      disabledByEnv: process.env.WORKER_MODE === 'false' || process.env.DISABLE_WORKERS === 'true',
    };
  }

  /**
   * Starts the workers once the queue has settled, without blocking the boot.
   *
   * Reading the Redis client synchronously here was the original bug: the queue
   * connects asynchronously and nothing orders these two hooks, since
   * QueueModule is `@Global()` and carries no import edge, so the processor
   * could find no client, start no workers, and leave crawls enqueued with
   * nothing consuming them.
   *
   * Awaiting `queue.ready` inside this hook fixed that and introduced something
   * worse. Nest initialises modules in sequence: if CrawlerModule goes first,
   * this hook waits on a promise that only QueueService's own hook can resolve,
   * and that hook cannot run until this one returns. The boot deadlocks, no
   * port is ever bound, and the platform reports the container as having exited
   * early with nothing in the log to explain it.
   *
   * Registering a continuation instead settles it: this hook returns
   * immediately whatever the module order, and the workers start when the queue
   * is genuinely ready. The promise is retained so shutdown can wait for it
   * rather than closing workers that have not been created yet.
   */
  onModuleInit(): void {
    validateCrawlerSettings();
    this.startup = this.queue.ready.then(() => this.startWorkers());
  }

  private startWorkers(): void {
    if (process.env.WORKER_MODE === 'false' || process.env.DISABLE_WORKERS === 'true') {
      this.logger.log('Workers explicitly disabled in this process.');
      return;
    }

    const redisConnection = this.queue.getRedisClient();
    if (!redisConnection) {
      this.logger.warn('Redis connection unavailable. BullMQ workers will not start; operating in synchronous fallback mode.');
      return;
    }

    const roles = crawlerRoles();

    // Sized against the render capacity, not against the CPU.
    //
    // Every page of a client-rendered site needs the browser, and a small
    // instance has room for one render at a time. Ten workers against one
    // permit do not crawl faster: nine of them queue, each holding a BullMQ
    // lock while doing nothing, and each eventually gives up on rendering and
    // records the SPA's empty shell as the page. That is both halves of what
    // milquufresh.in's audit showed — a lock lapsing into a duplicate run,
    // and a homepage recorded with five words.
    //
    // Twice the render capacity keeps the permit busy while leaving the wait
    // for it short. An explicit setting still wins, for a deployment whose
    // sites are mostly static or whose browser capacity is larger.
    const renderSlots = Math.max(1, Number(process.env.MAX_RENDER_CONCURRENCY || process.env.MAX_PLAYWRIGHT_CONCURRENCY || 3));
    const splitRenderQueue = process.env.CRAWL_SPLIT_RENDER_QUEUE === 'true';
    const maxPageFetchConcurrency = process.env.CRAWLER_WORKER_CONCURRENCY
      ? parseInt(process.env.CRAWLER_WORKER_CONCURRENCY, 10)
      : splitRenderQueue
        ? Math.max(8, renderSlots * 4)
        : Math.max(2, renderSlots * 2);
    const maxCrawlJobConcurrency = process.env.CRAWLER_JOB_CONCURRENCY ? parseInt(process.env.CRAWLER_JOB_CONCURRENCY, 10) : 5;

    // Worker for orchestrating crawl jobs
    if (roles.has('orchestrate')) {
    this.crawlJobWorker = new Worker<CrawlJobPayload>(
      'crawl-jobs',
      async (job: Job<CrawlJobPayload>) => {
        this.logger.log(`Processing BullMQ crawl-jobs item: Job ${job.data.jobId}`);
        await this.crawlerService.processCrawlJob(job.data);
      },
      { connection: redisConnection, concurrency: maxCrawlJobConcurrency }
    );

    this.crawlJobWorker.on('failed', (job, err) => {
      this.logger.error(`Crawl job worker failed for job ${job?.id}`, err);
    });

    }

    // Worker for fetching individual pages horizontally
    if (roles.has('fetch')) {
    this.pageFetchWorker = new Worker<PageFetchPayload>(
      'page-fetch',
      async (job, token) => this.processPage(job, token),
      {
        connection: redisConnection,
        concurrency: maxPageFetchConcurrency,
        // BullMQ's default lock is 30 seconds, and a page of a client-rendered
        // site takes longer than that: navigation, network idle, the settle,
        // and possibly a wait for the one render slot a small instance allows.
        // The lock is renewed on a timer, so a busy event loop -- parsing HTML,
        // scoring issues -- can miss a renewal even while the job is healthy.
        // Either way BullMQ declares the job stalled and runs it a second time,
        // and since the crawl's pending-task counter is decremented in a
        // `finally`, the second run decrements it again. The counter reaches
        // zero with most of the site still queued, the crawl is marked
        // complete, and a 29-page site reports as 5 pages.
        //
        // Sized above the render ceiling plus the wait for a slot, so only a
        // genuinely dead worker trips it.
        lockDuration: Number(process.env.PAGE_FETCH_LOCK_MS ?? 180_000),
      }
    );

    this.pageFetchWorker.on('failed', (job, err) => {
      this.logger.error(`Page fetch worker failed for url ${job?.data?.targetUrl}`, err);
    });

    }

    if (splitRenderQueue && roles.has('render')) {
      // Dedicated Chromium render lane sized strictly to MAX_RENDER_CONCURRENCY so
      // static HTTP workers never block waiting behind slow JS-heavy SPA pages.
      this.pageRenderWorker = new Worker<PageFetchPayload>(
        'page-render',
        async (job, token) => this.processPage(job, token, true),
        {
          connection: redisConnection,
          concurrency: renderSlots,
          lockDuration: Number(process.env.PAGE_FETCH_LOCK_MS ?? 180_000),
        },
      );

      this.pageRenderWorker.on('failed', (job, err) => {
        this.logger.error(`Page render worker failed for url ${job?.data?.targetUrl}`, err);
      });
    }

    if (this.queue.pageSpeedQueue && roles.has('pagespeed')) {
      this.pageSpeedWorker = new Worker<PageSpeedPayload>('page-speed',
        async job => this.crawlerService.processPageSpeedTask(job.data), {
          connection: redisConnection,
          concurrency: Math.max(1, Number(process.env.CRAWL_PSI_CONCURRENCY || 2)),
          limiter: { max: 2, duration: 1000 },
        });
      this.pageSpeedWorker.on('failed', (job, error) => {
        this.logger.warn(`PageSpeed sample ${job?.id} failed: ${error.message}`);
      });
    }

    if (this.queue.finalizeQueue && roles.has('finalize')) {
      this.finalizeWorker = new Worker<{ jobId: string }>('crawl-finalize', async job => {
        await this.crawlerService.finalizeCrawlJob(job.data.jobId);
      }, { connection: redisConnection, concurrency: Math.max(1, Number(process.env.CRAWL_FINALIZE_CONCURRENCY || 1)),
        lockDuration: 180000 });
      this.finalizeWorker.on('failed', (job, error) => {
        this.logger.error(`Crawl finalization ${job?.data.jobId} failed: ${error.message}`);
        if (job && job.attemptsMade >= (job.opts.attempts ?? 5)) {
          void this.crawlerService.recordFinalizationFailure(job.data.jobId)
            .catch(failure => this.logger.error(`Could not record failed finalization: ${failure.message}`));
        }
      });
    }

    this.logger.log(
      `BullMQ crawler workers started: Job [${maxCrawlJobConcurrency}], Page Fetch [${maxPageFetchConcurrency}]` +
        (splitRenderQueue ? `, Page Render [${renderSlots}].` : '.'),
    );
  }

  private async processPage(job: Job<PageFetchPayload>, token?: string, renderLane = false): Promise<void> {
    const attempt = (job.data.retryCount ?? 0) + job.attemptsMade;
    const maxAttempts = Math.max(1, Number(process.env.CRAWL_PAGE_MAX_ATTEMPTS || 5));
    try {
      await this.crawlerService.processPageFetch({ ...job.data, renderLane: renderLane || job.data.renderLane,
        resumeAttempt: attempt > 0 || Number((job as any).attemptsStarted || 0) > 1 },
        { queued: true, attempt, maxAttempts });
    } catch (error) {
      if (error instanceof PageRetry && (!error.consumeAttempt || attempt + 1 < maxAttempts)) {
        await job.updateData({ ...job.data, retryCount: (job.data.retryCount ?? 0) + Number(error.consumeAttempt), originReadyAt: error.originReadyAt });
        await job.moveToDelayed(Date.now() + error.delayMs, token);
        throw new DelayedError();
      }
      if (attempt + 1 >= Math.min(maxAttempts, job.opts.attempts ?? maxAttempts)) {
        await this.crawlerService.failPageFetchTask(job.data, (error as Error).message);
        // Stop BullMQ from retrying an already-settled page under a different budget.
        job.discard();
      }
      throw error;
    }
  }

  async onModuleDestroy() {
    // Startup is no longer finished by the time this hook can run, so a
    // shutdown arriving mid-boot would otherwise close nothing and leave the
    // workers running against a closing connection.
    await this.startup?.catch(() => undefined);
    if (this.crawlJobWorker) await this.crawlJobWorker.close();
    if (this.pageFetchWorker) await this.pageFetchWorker.close();
    if (this.pageRenderWorker) await this.pageRenderWorker.close();
    if (this.pageSpeedWorker) await this.pageSpeedWorker.close();
    if (this.finalizeWorker) await this.finalizeWorker.close();
  }
}
