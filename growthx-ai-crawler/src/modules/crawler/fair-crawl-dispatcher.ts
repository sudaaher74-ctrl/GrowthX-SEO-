import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { QueueService, CrawlJobPayload, PageFetchPayload, renderQueueJobId } from '../queue/queue.service';
import { FrontierService } from './frontier/frontier.service';
import { CrawlerService } from './crawler.service';

import { crawlerRoles } from './worker-roles';
import { prioritizeSites } from './crawl-priority';

/** Reuses the existing Postgres frontier; BullMQ holds only a bounded window.
 * Organization turns include all its own and competitor sites together. */
@Injectable()
export class FairCrawlDispatcher implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(FairCrawlDispatcher.name);
  private timer?: NodeJS.Timeout;
  private busy = false;
  constructor(private readonly prisma: PrismaService, private readonly queue: QueueService,
    private readonly frontier: FrontierService, private readonly crawler: CrawlerService) {}

  onModuleInit(): void {
    if (process.env.CRAWL_FAIR_SCHEDULING !== 'true' || process.env.WORKER_MODE === 'false' || !crawlerRoles().has('orchestrate')) return;
    void this.queue.ready.then(() => {
      this.timer = setInterval(() => { void this.pump(); }, 500);
      this.timer.unref?.();
      void this.pump();
    });
  }
  onModuleDestroy(): void { if (this.timer) clearInterval(this.timer); }

  async pump(): Promise<void> {
    const redis = this.queue.getRedisClient();
    const pageQueue = this.queue.pageFetchQueue;
    if (this.busy || !redis || !pageQueue) return;
    this.busy = true;
    const token = `${process.pid}-${Date.now()}-${Math.random()}`;
    const lock = 'crawl:fair:dispatch-lock';
    let acquired = false;
    let renewal: NodeJS.Timeout | undefined;
    let leaseLost = false;
    const renewLease = async (): Promise<boolean> => {
      if (leaseLost) return false;
      const renewed = await redis.eval("if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('PEXPIRE', KEYS[1], 30000) end return 0", 1, lock, token);
      if (Number(renewed) !== 1) leaseLost = true;
      return !leaseLost;
    };
    try {
      acquired = await redis.set(lock, token, 'PX', 30000, 'NX') === 'OK';
      if (!acquired) return;
      renewal = setInterval(() => {
        void renewLease().catch(() => { leaseLost = true; });
      }, 10000);
      renewal.unref?.();
      const counts = await pageQueue.getJobCounts('waiting', 'active', 'delayed', 'prioritized');
      const renderCounts = await this.queue.pageRenderQueue?.getJobCounts('waiting', 'active', 'delayed', 'prioritized') ?? {};
      const window = Math.max(1, Math.min(100, Number(process.env.CRAWL_DISPATCH_WINDOW || 12)));
      const activeRows = await this.prisma.crawlFrontier.groupBy({
        by: ['crawlJobId'], where: { state: 'IN_PROGRESS', crawlJob: { status: 'RUNNING' } }, _count: { _all: true },
      });
      const activeByJob = new Map(activeRows.map(row => [row.crawlJobId, row._count._all]));
      const queueUsed = [...Object.values(counts), ...Object.values(renderCounts)].reduce((n, c) => n + c, 0);
      const frontierUsed = activeRows.reduce((n, row) => n + row._count._all, 0);
      let free = Math.max(0, window - Math.max(queueUsed, frontierUsed));
      const jobs = await this.prisma.crawlJob.findMany({
        where: { status: 'RUNNING' }, orderBy: { createdAt: 'asc' },
        include: { website: { include: { project: { select: { organizationId: true } } } } },
      });
      const groups = new Map<string, typeof jobs>();
      for (const job of jobs) {
        const diagnostics = job.qualityDiagnostics as any;
        if (!diagnostics?.dispatchReady || !diagnostics.crawlConfig) continue;
        let owner = job.website.project?.organizationId;
        if (!owner && job.website.scope.startsWith('competitor:')) {
          const project = await this.prisma.project.findUnique({ where: { id: job.website.scope.slice(11) }, select: { organizationId: true } });
          owner = project?.organizationId;
        }
        const key = owner ?? job.websiteId;
        const group = groups.get(key) ?? []; group.push(job); groups.set(key, group);
        // Recover a reservation made before Queue.add, without duplicating a
        // job still waiting or running in BullMQ.
        const stale = await this.prisma.crawlFrontier.findMany({
          where: { crawlJobId: job.id, state: 'IN_PROGRESS', claimedAt: { lt: new Date(Date.now() - 60000) } }, take: window,
        });
        for (const row of stale) {
          if (!(await renewLease())) return;
          const taskId = `frontier-${row.id}`;
          const renderJob = await this.queue.pageRenderQueue?.getJob(renderQueueJobId(taskId));
          if (renderJob) {
            const renderState = await renderJob.getState();
            if (renderState === 'failed') {
              await this.crawler.failPageFetchTask(renderJob.data, renderJob.failedReason || 'Render task failed');
            }
            // A queued/active render owns this claim. A completed render with
            // unsettled frontier evidence needs investigation, never a second fetch.
            continue;
          }
          const queued = await pageQueue.getJob(taskId);
          const state = queued ? await queued.getState() : 'missing';
          if (state === 'missing' || state === 'completed') {
            await this.prisma.crawlFrontier.updateMany({ where: { id: row.id, state: 'IN_PROGRESS' }, data: { state: 'PENDING', claimedAt: null } });
            if (queued) await queued.remove();
          } else if (state === 'failed') {
            await this.crawler.failPageFetchTask(queued!.data, queued!.failedReason || 'Queue task failed');
          }
        }
      }
      const entries = [...groups.entries()];
      const turn = Number(await redis.incr('crawl:fair:turn'));
      await redis.expire('crawl:fair:turn', 86400);
      const perTenant = Math.max(1, Math.min(window, Number(process.env.CRAWL_TENANT_PAGE_SLOTS || 4)));
      for (let offset = 0; offset < entries.length; offset++) {
        const [, tenantJobs] = entries[(turn + offset) % entries.length];
        if (!(await renewLease())) return;
        const perSite = new Map(tenantJobs.map(job => [job.id, activeByJob.get(job.id) ?? 0]));
        const active = [...perSite.values()].reduce((total, count) => total + count, 0);
        let slots = Math.min(free, Math.max(0, perTenant - active));
        const orderedJobs = prioritizeSites(tenantJobs, turn);
        const hasCompetitors = tenantJobs.some(job => job.website.scope !== 'own');
        let ownActive = tenantJobs.filter(job => job.website.scope === 'own').reduce((total, job) => total + (perSite.get(job.id) ?? 0), 0);
        const planned = new Map<string, number>();
        for (let pass = 0; pass < perTenant && slots > 0; pass++) {
          for (const job of orderedJobs) {
            if (slots <= 0) break;
            if (hasCompetitors && perTenant > 1 && job.website.scope === 'own' && ownActive >= perTenant - 1) continue;
            if ((perSite.get(job.id) ?? 0) >= job.concurrency) continue;
            planned.set(job.id, (planned.get(job.id) ?? 0) + 1);
            perSite.set(job.id, (perSite.get(job.id) ?? 0) + 1);
            if (job.website.scope === 'own') ownActive++;
            slots--;
          }
        }
        for (const job of orderedJobs) {
          const count = Math.min(free, planned.get(job.id) ?? 0);
          if (!count || !(await renewLease())) continue;
          const config = (job.qualityDiagnostics as any).crawlConfig as CrawlJobPayload;
          const rows = await this.frontier.claimNext(job.id, count);
          if (!rows.length) continue;
          // addBulk preserves task identity and publishes one bounded batch.
          await pageQueue.addBulk(rows.map(row => {
            const task: PageFetchPayload = {
              jobId: job.id, websiteId: job.websiteId, domain: config.domain, targetUrl: row.url, startUrl: config.startUrl,
              sourceUrl: row.sourceUrl ?? undefined, depth: row.depth, maxDepth: config.maxDepth,
              rateLimitDelayMs: config.rateLimitDelayMs, pageLimit: config.pageLimit, renderBudget: config.renderBudget,
              taskId: `frontier-${row.id}`, deadlineAt: config.deadlineAt ??
                (config.timeBudgetMs && job.startedAt ? job.startedAt.getTime() + config.timeBudgetMs : undefined),
            };
            return { name: 'fetch-url', data: task, opts: { jobId: task.taskId, attempts: 5,
              backoff: { type: 'exponential', delay: 15000 },
              removeOnComplete: { age: 604800, count: 10000 }, removeOnFail: { age: 604800, count: 10000 } } };
          }));
          free -= rows.length;
        }
        for (const job of tenantJobs) {
          if (await this.queue.getPendingTasks(job.id) === 0) await this.crawler.completeJob(job.id);
        }
      }
    } catch (error) {
      this.logger.error(`Fair dispatch failed; database frontier retained for retry: ${(error as Error).message}`);
    } finally {
      if (renewal) clearInterval(renewal);
      if (acquired) await redis.eval("if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end return 0", 1, lock, token).catch(() => undefined);
      this.busy = false;
    }
  }
}
