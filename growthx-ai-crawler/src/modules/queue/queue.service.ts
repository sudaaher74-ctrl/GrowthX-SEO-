import { Injectable, Logger, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { Queue } from 'bullmq';
import IORedis from 'ioredis';
import { randomUUID, createHash } from 'crypto';
import { validateCrawlerSettings } from '../crawler/worker-roles';
import { crawlStateRetentionSeconds } from '../crawler/crawl-state-retention';
import { Optional } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';

export interface PageSpeedPayload {
  jobId: string;
  pageId: string;
  url: string;
  isHomepage: boolean;
}

export const renderQueueJobId = (taskId: string): string =>
  `render-${createHash('sha256').update(taskId).digest('hex')}`;

export interface CrawlJobPayload {
  jobId: string;
  websiteId: string;
  domain: string;
  startUrl: string;
  maxConcurrency: number;
  maxDepth: number;
  rateLimitDelayMs: number;
  useSitemap: boolean;
  /** Ceiling on pages fetched. Undefined means no ceiling. */
  pageLimit?: number;
  /** How long the crawl may keep fetching once it starts. Undefined means no
   *  limit. Pages still waiting when it runs out are skipped, and the crawl
   *  finishes with what it has read. */
  timeBudgetMs?: number;
  /** Resolved once when execution starts; retained by fair dispatch. */
  deadlineAt?: number;
  /** Ceiling on pages opened in the headless browser, below the deployment's
   *  own CRAWL_MAX_RENDERED_PAGES. Undefined means the deployment's ceiling. */
  renderBudget?: number;
}

export interface PageFetchPayload {
  jobId: string;
  websiteId: string;
  domain: string;
  targetUrl: string;
  /** Actual audit landing URL, independent of sitemap discovery depth. */
  startUrl?: string;
  sourceUrl?: string;
  depth: number;
  maxDepth: number;
  rateLimitDelayMs: number;
  /** Ceiling on pages fetched by the whole job. Undefined means no ceiling. */
  pageLimit?: number;
  /** Epoch ms after which the job fetches nothing more. See `timeBudgetMs`. */
  deadlineAt?: number;
  /** See `CrawlJobPayload.renderBudget`. */
  renderBudget?: number;
  /**
   * Identifies this enqueued task, so that settling it can be made idempotent.
   *
   * Assigned once, when the task is added, and carried through every re-run
   * BullMQ performs of it — a retry after a failure, or a second run after the
   * job's lock lapses. See `settlePageFetchTask`.
   */
  taskId?: string;
  resumeAttempt?: boolean;
  /** Explicit count because BullMQ manual delays do not consume attemptsMade. */
  retryCount?: number;
  /** A previously acquired origin slot, carried through a manual queue delay. */
  originReadyAt?: number;
  /**
   * True when handed off from the fast static `page-fetch` lane to the
   * dedicated Chromium `page-render` queue.
   */
  renderLane?: boolean;
}

@Injectable()
export class QueueService implements OnModuleInit, OnModuleDestroy {
  constructor(@Optional() private readonly prisma?: PrismaService) {}
  private readonly logger = new Logger(QueueService.name);
  private redisConnection?: IORedis;
  public crawlJobsQueue?: Queue<CrawlJobPayload>;
  public pageFetchQueue?: Queue<PageFetchPayload>;
  public pageRenderQueue?: Queue<PageFetchPayload>;
  public pageSpeedQueue?: Queue<PageSpeedPayload>;
  public finalizeQueue?: Queue<{ jobId: string }>;

  private markReady!: () => void;

  /**
   * Resolves once this service has finished deciding whether Redis is usable —
   * whether it connected or not.
   *
   * Connecting is asynchronous, but a consumer's `onModuleInit` can run before
   * this one finishes, and QueueModule being `@Global()` means nothing imports
   * it, so no dependency edge orders the two. CrawlerProcessor read
   * `getRedisClient()` in that window, found nothing, and returned without ever
   * starting its BullMQ workers — while the queue finished connecting a moment
   * later and happily accepted jobs. Crawls were then enqueued into Redis with
   * no consumer, and `startCrawlJob`'s synchronous fallback was skipped because
   * by then the queue existed. Jobs sat at PENDING forever, untouched and with
   * no error to show for it.
   *
   * Awaiting this makes the decision deterministic regardless of module order.
   */
  readonly ready: Promise<void> = new Promise<void>((resolve) => {
    this.markReady = resolve;
  });

  async onModuleInit() {
    validateCrawlerSettings();
    const redisUrl = process.env.REDIS_URL;
    const host = process.env.REDIS_HOST || 'localhost';
    const port = process.env.REDIS_PORT ? parseInt(process.env.REDIS_PORT, 10) : 6379;

    try {
      if (redisUrl) {
        const isTls = redisUrl.startsWith('rediss://');
        this.redisConnection = new IORedis(redisUrl, {
          maxRetriesPerRequest: null, // Required by BullMQ
          lazyConnect: true,
          // Certificates are verified. A managed Redis presents a valid one, and
          // skipping the check lets anyone on the path read and alter the queue.
          // REDIS_TLS_INSECURE=true exists only for a self-signed instance.
          tls: isTls ? { rejectUnauthorized: process.env.REDIS_TLS_INSECURE !== 'true' } : undefined,
        });
      } else {
        this.redisConnection = new IORedis({
          host,
          port,
          maxRetriesPerRequest: null,
          lazyConnect: true,
        });
      }

      // ioredis emits 'error' asynchronously. Without a listener, Node treats it
      // as an unhandled EventEmitter error and kills the process — so a brief
      // Redis blip would take the whole API down.
      this.redisConnection.on('error', (err) => {
        this.logger.warn(`Redis connection error: ${err.message}`);
      });

      await this.redisConnection.connect();
      this.logger.log(`Connected to ${redisUrl ? 'Production Redis' : `Redis at ${host}:${port}`} for BullMQ queues.`);

      // Before the queues exist: BullMQ checks the policy as each one connects.
      await this.ensureNoEviction(this.redisConnection);

      this.crawlJobsQueue = new Queue<CrawlJobPayload>('crawl-jobs', { connection: this.redisConnection });
      this.pageFetchQueue = new Queue<PageFetchPayload>('page-fetch', { connection: this.redisConnection });
      this.pageRenderQueue = new Queue<PageFetchPayload>('page-render', { connection: this.redisConnection });
      this.finalizeQueue = new Queue<{ jobId: string }>('crawl-finalize', { connection: this.redisConnection });
      this.pageSpeedQueue = new Queue<PageSpeedPayload>('page-speed', { connection: this.redisConnection });
      await this.pageSpeedQueue.setGlobalConcurrency(Math.max(1, Number(process.env.CRAWL_PSI_CONCURRENCY || 2)));

    } catch (err: any) {
      this.logger.warn(
        `Could not connect to Redis at ${host}:${port}. Crawls will run synchronously. (${err?.message})`,
      );
      // Drop the dead client. Leaving it set would hand a broken connection to
      // getRedisClient(), and CrawlerProcessor would start BullMQ workers on it.
      if (this.redisConnection) {
        this.redisConnection.removeAllListeners();
        this.redisConnection.disconnect();
        this.redisConnection = undefined;
      }
    } finally {
      // Released on both paths. A consumer awaiting this must proceed to its
      // synchronous fallback when Redis is unreachable, not hang the boot.
      this.markReady();
    }
  }

  /**
   * Makes sure Redis will never evict BullMQ's keys.
   *
   * Under an LRU policy (Render's default is allkeys-lru), Redis frees memory
   * by deleting whatever keys were used least recently, and a queued page, a
   * job's lock or a crawl's pending-task counter are all fair game. The crawl
   * then never finishes and nothing records why. `noeviction` makes a full
   * instance reject writes instead, which is loud rather than silent.
   *
   * The real fix is the server's configuration (`maxmemoryPolicy` in
   * render.yaml, `--maxmemory-policy` in docker-compose). This corrects an
   * instance that was created before that setting existed, where the server
   * allows it. Managed Redis often disables CONFIG, and then all this can do is
   * say what to change. Set REDIS_ENFORCE_NOEVICTION=false to only report.
   *
   * Never throws: an eviction policy is not a reason to run without a queue.
   */
  async ensureNoEviction(client: Pick<IORedis, 'config'>): Promise<'ok' | 'corrected' | 'wrong' | 'unknown'> {
    let policy: string | undefined;
    try {
      const reply = (await client.config('GET', 'maxmemory-policy')) as unknown;
      policy = Array.isArray(reply) ? String(reply[1] ?? '') : undefined;
    } catch (err: any) {
      this.logger.warn(
        `Could not read the Redis eviction policy (${err?.message}). BullMQ requires "noeviction"; ` +
          'confirm it in the Redis provider settings (render.yaml: maxmemoryPolicy: noeviction).',
      );
      return 'unknown';
    }

    if (!policy || policy === 'noeviction') return policy ? 'ok' : 'unknown';

    if (process.env.REDIS_ENFORCE_NOEVICTION !== 'false') {
      try {
        await client.config('SET', 'maxmemory-policy', 'noeviction');
        this.logger.log(`Redis eviction policy changed from "${policy}" to "noeviction" so queued crawl work cannot be evicted.`);
        return 'corrected';
      } catch (err: any) {
        this.logger.warn(`Could not change the Redis eviction policy (${err?.message}).`);
      }
    }

    this.logger.warn(
      `Redis eviction policy is "${policy}"; BullMQ needs "noeviction". Under memory pressure Redis may delete ` +
        'queued pages, job locks and crawl counters, and the affected crawls will never finish. Set ' +
        '"maxmemoryPolicy: noeviction" on the Redis service (render.yaml) or "--maxmemory-policy noeviction" on the server.',
    );
    return 'wrong';
  }

  async onModuleDestroy() {
    // Every step is guarded: shutdown must not throw, and quit() on an
    // already-closed connection rejects with "Connection is closed."
    try {
      if (this.crawlJobsQueue) await this.crawlJobsQueue.close();
      if (this.pageFetchQueue) await this.pageFetchQueue.close();
      if (this.pageRenderQueue) await this.pageRenderQueue.close();
      if (this.pageSpeedQueue) await this.pageSpeedQueue.close();
      if (this.finalizeQueue) await this.finalizeQueue.close();
    } catch (err: any) {
      this.logger.warn(`Error closing queues: ${err?.message}`);
    }

    if (!this.redisConnection) return;
    try {
      if (this.redisConnection.status === 'ready') {
        await this.redisConnection.quit();
      } else {
        this.redisConnection.disconnect();
      }
    } catch (err: any) {
      this.logger.warn(`Error closing the Redis connection: ${err?.message}`);
    }
  }

  async addCrawlJob(payload: CrawlJobPayload): Promise<string> {
    if (!this.crawlJobsQueue) {
      this.logger.warn(`Redis queue inactive. Cannot dispatch job ${payload.jobId} asynchronously.`);
      return payload.jobId;
    }
    const job = await this.crawlJobsQueue.add('start-crawl', payload, {
      // Keyed by the crawl's own id, so `hasQueuedWork` can find it directly.
      jobId: payload.jobId,
      removeOnComplete: 1000,
      removeOnFail: 5000,
      attempts: 3,
      backoff: { type: 'exponential', delay: 2000 },
    });
    return job.id || payload.jobId;
  }

  async addPageFetchTask(payload: PageFetchPayload, delayMs: number = 0): Promise<void> {
    if (!this.pageFetchQueue) {
      return;
    }
    const task: PageFetchPayload = { ...payload, taskId: payload.taskId || randomUUID() };
    await this.incrementPendingTasks(task.jobId, 1);
    await this.pageFetchQueue.add('fetch-url', task, {
      delay: delayMs,
      removeOnComplete: true,
      removeOnFail: true,
      attempts: 5,
      backoff: { type: 'exponential', delay: 15000 },
    });
  }

  /**
   * Transfers an already-accounted `page-fetch` task to the dedicated Chromium
   * `page-render` queue without incrementing pending tasks a second time.
   * Returns true if enqueued on `page-render`, false if queue is unavailable.
   */
  async handoffToPageRender(payload: PageFetchPayload): Promise<boolean> {
    if (!this.pageRenderQueue) return false;
    const task: PageFetchPayload = {
      ...payload,
      taskId: payload.taskId || randomUUID(),
      renderLane: true,
      originReadyAt: undefined,
    };
    await this.pageRenderQueue.add('render-url', task, {
      jobId: renderQueueJobId(task.taskId!),
      // Retain identity across replayed static tasks and dispatcher recovery.
      removeOnComplete: { age: 604800, count: 10000 },
      removeOnFail: { age: 604800, count: 10000 },
      attempts: 3,
      backoff: { type: 'exponential', delay: 15000 },
    });
    return true;
  }

  async enqueueFinalization(jobId: string): Promise<void> {
    if (!this.finalizeQueue) throw new Error('Crawl finalization queue unavailable');
    await this.finalizeQueue.add('finalize-crawl', { jobId }, {
      jobId, attempts: 5, backoff: { type: 'exponential', delay: 15000 },
      removeOnComplete: { age: 604800, count: 10000 }, removeOnFail: { age: 604800, count: 10000 },
    });
  }

  /** Atomically select a crawl-wide sample; separate workers share the cap.
   * One slot is reserved for the homepage even if sitemap pages finish first. */
  async enqueuePageSpeed(task: PageSpeedPayload, limit: number): Promise<boolean> {
    if (!this.pageSpeedQueue || !this.redisConnection || limit < 1) return false;
    const member = task.isHomepage ? 'homepage' : task.url;
    const reserved = Number(await this.redisConnection.eval(`
      if redis.call('SISMEMBER', KEYS[1], ARGV[1]) == 1 then return 0 end
      if ARGV[1] ~= 'homepage' then
        local inner = redis.call('SCARD', KEYS[1]) - redis.call('SISMEMBER', KEYS[1], 'homepage')
        if inner >= tonumber(ARGV[2]) - 1 then return 0 end
      end
      redis.call('SADD', KEYS[1], ARGV[1])
      redis.call('EXPIRE', KEYS[1], ARGV[3])
      return 1`, 1, `job:${task.jobId}:psi_sample`, member, limit, crawlStateRetentionSeconds()));
    if (!reserved) return false;
    try {
      await this.pageSpeedQueue.add('measure-page', task, {
        jobId: createHash('sha256').update(`${task.jobId}:${member}`).digest('hex'),
        attempts: 2, backoff: { type: 'exponential', delay: 15000 },
        removeOnComplete: { age: 604800, count: 10000 }, removeOnFail: { age: 604800, count: 10000 },
      });
      return true;
    } catch (error) {
      await this.redisConnection.srem(`job:${task.jobId}:psi_sample`, member);
      throw error;
    }
  }

  /**
   * Atomically pre-increments the pending task counter by the full batch size
   * before enqueueing any individual task.
   *
   * This prevents the race condition where workers consume early tasks and
   * decrement the counter to zero while the seed URL loop is still adding
   * tasks. Under the old approach:
   *   1. Loop: +1 → enqueue URL1
   *   2. Worker: process URL1 → -1  (counter = 0!) → completeJob fires!
   *   3. Loop: +1 → enqueue URL2  ← too late
   *
   * With pre-increment:
   *   1. pre-increment by N (total batch)
   *   2. Loop: enqueue URL1..N without touching counter
   *   3. Workers decrement normally — counter only reaches 0 when all N are done
   */
  async bulkAddPageFetchTasks(payloads: PageFetchPayload[], delayMs: number = 0): Promise<void> {
    if (!this.pageFetchQueue || payloads.length === 0) return;
    // In frontier scheduling mode, inventory rows are the durable waiting
    // list. The dispatcher publishes only a bounded number of those rows.
    if (process.env.CRAWL_FAIR_SCHEDULING === 'true') return;

    // Pre-increment by total before any worker can see even the first task.
    await this.incrementPendingTasks(payloads[0].jobId, payloads.length);

    const jobs = payloads.map((payload) => ({
      name: 'fetch-url',
      data: { ...payload, taskId: payload.taskId || randomUUID() },
      opts: {
        delay: delayMs,
        removeOnComplete: true as const,
        removeOnFail: true as const,
        attempts: 5,
        backoff: { type: 'exponential' as const, delay: 15000 },
      },
    }));

    // BullMQ addBulk is atomic: all jobs land in Redis in one pipeline,
    // so workers see none of them until all are committed.
    await this.pageFetchQueue.addBulk(jobs);
  }

  private readonly inMemoryTaskCounters = new Map<string, number>();
  /** The Redis-free equivalent of the settled-task set; see `settlePageFetchTask`. */
  private readonly inMemorySettledTasks = new Map<string, Set<string>>();

  async incrementPendingTasks(jobId: string, count: number = 1): Promise<number> {
    if (this.redisConnection) {
      const key = `job:${jobId}:pending_tasks`;
      const val = await this.redisConnection.incrby(key, count);
      await this.redisConnection.expire(key, crawlStateRetentionSeconds());
      return val;
    }
    const current = (this.inMemoryTaskCounters.get(jobId) || 0) + count;
    this.inMemoryTaskCounters.set(jobId, current);
    return current;
  }

  async decrementPendingTasks(jobId: string): Promise<number> {
    if (this.redisConnection) {
      const key = `job:${jobId}:pending_tasks`;
      const val = await this.redisConnection.decr(key);
      return Math.max(0, val);
    }
    const current = Math.max(0, (this.inMemoryTaskCounters.get(jobId) || 1) - 1);
    if (current === 0) {
      this.inMemoryTaskCounters.delete(jobId);
    } else {
      this.inMemoryTaskCounters.set(jobId, current);
    }
    return current;
  }

  /**
   * Tasks already accounted for, so that a re-run of one cannot be counted twice.
   *
   * BullMQ runs a task more than once in two ordinary situations: an attempt
   * that throws is retried, and an attempt whose lock lapses — a render waiting
   * for the one permit a small instance allows, say — is declared stalled and
   * run again while the first run is still going. Both re-runs reach the
   * `finally` that decrements the crawl's pending-task counter.
   *
   * That is how a crawl ends early. Every duplicate decrement takes the counter
   * one below the work that is actually outstanding, so it reaches zero with
   * URLs still queued; the crawl is marked COMPLETED, and every remaining task
   * is then dropped by the check that refuses to fetch for a finished crawl.
   * milquufresh.in, whose sitemap lists 29 URLs, reported six pages and a
   * completed crawl.
   */
  private settledTasksKey(jobId: string): string {
    return `job:${jobId}:settled_tasks`;
  }

  /**
   * Records that one enqueued task is finished with, and returns what is left.
   *
   * Idempotent per `taskId`: the first call for a task decrements the counter,
   * every later call for the same task leaves it alone and reports the count
   * unchanged. The membership test and the decrement are one Redis round trip
   * so that two workers running the same stalled task cannot both pass the
   * test before either decrements.
   *
   * A payload with no `taskId` — one enqueued before this existed, still in
   * Redis across a deploy — falls back to a plain decrement, which is the old
   * behaviour rather than a new failure.
   */
  async settlePageFetchTask(jobId: string, taskId?: string): Promise<{ remaining: number; alreadySettled: boolean }> {
    if (!taskId) {
      return { remaining: await this.decrementPendingTasks(jobId), alreadySettled: false };
    }

    if (this.redisConnection) {
      // KEYS[1] settled set, KEYS[2] pending counter, ARGV[1] task id, ARGV[2] ttl.
      const script = `
        if redis.call('SADD', KEYS[1], ARGV[1]) == 1 then
          redis.call('EXPIRE', KEYS[1], ARGV[2])
          return { redis.call('DECR', KEYS[2]), 0 }
        end
        return { tonumber(redis.call('GET', KEYS[2]) or '0'), 1 }
      `;
      try {
        const [remaining, seen] = (await this.redisConnection.eval(
          script,
          2,
          this.settledTasksKey(jobId),
          `job:${jobId}:pending_tasks`,
          taskId,
          String(crawlStateRetentionSeconds()),
        )) as [number, number];
        return { remaining: Math.max(0, Number(remaining)), alreadySettled: seen === 1 };
      } catch (error) {
        // A crawl that cannot reach Redis is already in trouble; finishing it
        // on the old accounting is better than leaving it running forever.
        this.logger.warn(`Could not settle task ${taskId} of job ${jobId} idempotently: ${(error as Error).message}`);
        return { remaining: await this.decrementPendingTasks(jobId), alreadySettled: false };
      }
    }

    let settled = this.inMemorySettledTasks.get(jobId);
    if (!settled) {
      settled = new Set<string>();
      this.inMemorySettledTasks.set(jobId, settled);
    }
    if (settled.has(taskId)) {
      return { remaining: await this.getPendingTasks(jobId), alreadySettled: true };
    }
    settled.add(taskId);
    return { remaining: await this.decrementPendingTasks(jobId), alreadySettled: false };
  }

  /** Drops the per-job accounting a finished crawl no longer needs. */
  async forgetJobTasks(jobId: string): Promise<void> {
    this.inMemorySettledTasks.delete(jobId);
    this.inMemoryTaskCounters.delete(jobId);
    if (this.redisConnection) {
      await this.redisConnection.del(this.settledTasksKey(jobId)).catch(() => undefined);
    }
  }

  async getPendingTasks(jobId: string): Promise<number> {
    if (process.env.CRAWL_FAIR_SCHEDULING === 'true' && this.prisma) {
      return this.prisma.crawlFrontier.count({ where: { crawlJobId: jobId, state: { in: ['PENDING', 'IN_PROGRESS'] } } });
    }
    if (this.redisConnection) {
      const key = `job:${jobId}:pending_tasks`;
      const val = await this.redisConnection.get(key);
      return val ? parseInt(val, 10) : 0;
    }
    return this.inMemoryTaskCounters.get(jobId) || 0;
  }

  /**
   * Whether BullMQ still holds work for this crawl that a worker will pick up.
   *
   * A crawl that has recorded nothing for a while is not necessarily
   * abandoned. After a restart, or when a sleeping instance wakes, its work is
   * still in Redis: the start-crawl job is waiting, or its pages are queued
   * behind another crawl's. Failing it then drops that work, because the
   * workers skip tasks for a crawl that is already finished.
   *
   * True when the start-crawl job is still waiting, active or delayed, or when
   * the crawl has pages outstanding and the page-fetch queue is not empty. The
   * page-fetch queue is shared by every crawl and not indexed by crawl, so the
   * second check cannot prove that this crawl's pages are among those queued.
   * It can only say that they may be, and that the crawl is waiting its turn.
   * False whenever the answer cannot be known (no Redis, or an error), which
   * leaves the stall sweep's own judgement in charge.
   */
  async hasQueuedWork(jobId: string): Promise<boolean> {
    if (!this.crawlJobsQueue || !this.pageFetchQueue) return false;
    try {
      if (process.env.CRAWL_FAIR_SCHEDULING === 'true' && this.prisma && await this.getPendingTasks(jobId) > 0) return true;
      const startJob = await this.crawlJobsQueue.getJob(jobId);
      if (startJob) {
        const state = await startJob.getState();
        if (['waiting', 'active', 'delayed', 'prioritized', 'waiting-children'].includes(state)) return true;
      }

      if ((await this.getPendingTasks(jobId)) <= 0) return false;
      const counts = await this.pageFetchQueue.getJobCounts('waiting', 'active', 'delayed', 'prioritized');
      if (Object.values(counts).some((count) => count > 0)) return true;
      if (this.pageRenderQueue) {
        const renderCounts = await this.pageRenderQueue.getJobCounts('waiting', 'active', 'delayed', 'prioritized');
        return Object.values(renderCounts).some((count) => count > 0);
      }
      return false;
    } catch (err: any) {
      this.logger.warn(`Could not check queued work for job ${jobId}: ${err?.message}`);
      return false;
    }
  }

  getRedisClient(): IORedis | undefined {
    return this.redisConnection;
  }

  /**
   * What the queues are actually doing, for the health endpoint.
   *
   * A crawl that records no page and is closed out by the stall sweep looks
   * identical from the dashboard whether the job was never enqueued, was
   * enqueued into a Redis nothing is consuming, or was picked up and died.
   * Those have different fixes and the only way to tell them apart was the
   * container log. Counts distinguish them: work waiting with nothing active
   * is a worker that is not running; nothing anywhere is a job that was never
   * dispatched.
   *
   * Counts and connection states only — never the URL, which carries the
   * password.
   */
  async queueDiagnostics(): Promise<Record<string, unknown>> {
    const redisConfigured = Boolean(process.env.REDIS_URL || process.env.REDIS_HOST);

    if (!this.redisConnection || !this.crawlJobsQueue || !this.pageFetchQueue) {
      return {
        redis: {
          configured: redisConfigured,
          connected: false,
          // The distinction that matters: configured-but-unreachable means
          // crawls fall back to running in-process, which works but serialises
          // them onto the web dyno.
          mode: redisConfigured ? 'unreachable — crawls run synchronously' : 'not configured — crawls run synchronously',
        },
      };
    }

    const counts = async (queue: Queue) => {
      try {
        return await queue.getJobCounts('waiting', 'active', 'delayed', 'failed', 'completed');
      } catch (err: any) {
        return { error: err?.message ?? 'counts unavailable' };
      }
    };

    const [crawlJobs, pageFetch] = await Promise.all([counts(this.crawlJobsQueue), counts(this.pageFetchQueue)]);

    return {
      redis: { configured: redisConfigured, connected: this.redisConnection.status === 'ready', status: this.redisConnection.status },
      queues: { 'crawl-jobs': crawlJobs, 'page-fetch': pageFetch },
    };
  }
}
