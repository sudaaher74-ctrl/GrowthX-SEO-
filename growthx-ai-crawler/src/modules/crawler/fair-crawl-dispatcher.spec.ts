import { FairCrawlDispatcher } from './fair-crawl-dispatcher';
import { renderQueueJobId } from '../queue/queue.service';

function setup(numberOfSites = 1) {
  const jobs = Array.from({ length: numberOfSites }, (_, i) => ({
    id: `j${i}`, websiteId: `w${i}`, concurrency: 4, startedAt: new Date(1000),
    website: { scope: 'own', project: { organizationId: `org${i}` } },
    qualityDiagnostics: { dispatchReady: true, crawlConfig: {
      domain: `business${i}.example`, maxDepth: 8, rateLimitDelayMs: 5000, pageLimit: 1500,
      timeBudgetMs: 3600000, deadlineAt: 4000000,
    } },
  }));
  const prisma = {
    crawlJob: { findMany: jest.fn(async () => jobs) },
    crawlFrontier: {
      groupBy: jest.fn(async () => [] as any[]),
      findMany: jest.fn(async () => [] as any[]),
      updateMany: jest.fn(async () => ({ count: 1 })),
    },
  };
  const redis = { set: jest.fn(async () => 'OK'), eval: jest.fn(async () => 1),
    incr: jest.fn(async () => 0), expire: jest.fn(async () => 1) };
  const queue = {
    getRedisClient: () => redis,
    getPendingTasks: jest.fn(async () => 1500),
    pageFetchQueue: { getJobCounts: jest.fn(async () => ({})), getJob: jest.fn(), addBulk: jest.fn(async (_batch: any[]) => []) },
    pageRenderQueue: { getJobCounts: jest.fn(async () => ({})), getJob: jest.fn() },
  };
  let next = 0;
  const frontier = { claimNext: jest.fn(async (id: string, count: number) => Array.from({ length: count }, () => ({ id: `${id}-${next++}`,
    url: `https://${id}.example/page`, sourceUrl: null, depth: 0 }))) };
  const crawler = { failPageFetchTask: jest.fn(async () => {}), completeJob: jest.fn(async () => {}) };
  return { dispatcher: new FairCrawlDispatcher(prisma as any, queue as any, frontier as any, crawler as any),
    prisma, redis, queue, frontier, crawler };
}

describe('fair dispatch preserves coverage and cross-tenant capacity', () => {
  const env = { ...process.env };
  afterEach(() => { process.env = { ...env }; });

  it('gives all 20 businesses a turn using a single aggregate count query', async () => {
    process.env.CRAWL_DISPATCH_WINDOW = '80';
    process.env.CRAWL_TENANT_PAGE_SLOTS = '4';
    const x = setup(20);
    await x.dispatcher.pump();
    expect(x.queue.pageFetchQueue.addBulk).toHaveBeenCalledTimes(20);
    const tasks = x.queue.pageFetchQueue.addBulk.mock.calls.flatMap(([batch]) => batch.map(item => item.data));
    expect(tasks).toHaveLength(80);
    const counts = new Map<string, number>();
    for (const task of tasks) counts.set(task.jobId, (counts.get(task.jobId) ?? 0) + 1);
    expect(counts.size).toBe(20);
    expect([...counts.values()]).toEqual(Array(20).fill(4));
    expect(x.prisma.crawlFrontier.groupBy).toHaveBeenCalledTimes(1);
    const task = tasks[0];
    expect(task).toEqual(expect.objectContaining({ deadlineAt: 4000000, rateLimitDelayMs: 5000, pageLimit: 1500 }));
  });

  it.each(['waiting', 'active', 'delayed', 'completed'])('does not recover a stale claim owned by a %s render', async state => {
    const x = setup();
    x.prisma.crawlFrontier.groupBy.mockResolvedValue([{ crawlJobId: 'j0', _count: { _all: 4 } }]);
    x.prisma.crawlFrontier.findMany.mockResolvedValue([{ id: 'row' }]);
    x.queue.pageRenderQueue.getJob.mockResolvedValue({ getState: async () => state });
    await x.dispatcher.pump();
    expect(x.queue.pageRenderQueue.getJob).toHaveBeenCalledWith(renderQueueJobId('frontier-row'));
    expect(x.prisma.crawlFrontier.updateMany).not.toHaveBeenCalled();
    expect(x.frontier.claimNext).not.toHaveBeenCalled();
  });

  it('settles exhausted browser work rather than fetching it again', async () => {
    const x = setup();
    x.prisma.crawlFrontier.findMany.mockResolvedValue([{ id: 'row' }]);
    x.queue.pageRenderQueue.getJob.mockResolvedValue({ getState: async () => 'failed', data: { taskId: 't' }, failedReason: 'render failed' });
    await x.dispatcher.pump();
    expect(x.crawler.failPageFetchTask).toHaveBeenCalledWith({ taskId: 't' }, 'render failed');
    expect(x.prisma.crawlFrontier.updateMany).not.toHaveBeenCalled();
  });

  it('counts render work against the shared dispatch window', async () => {
    const x = setup();
    process.env.CRAWL_DISPATCH_WINDOW = '4';
    x.queue.pageRenderQueue.getJobCounts.mockResolvedValue({ active: 4 } as any);
    await x.dispatcher.pump();
    expect(x.frontier.claimNext).not.toHaveBeenCalled();
  });

  it('stops publishing when it loses the dispatch lease', async () => {
    const x = setup();
    x.redis.eval.mockResolvedValue(0);
    await x.dispatcher.pump();
    expect(x.frontier.claimNext).not.toHaveBeenCalled();
    expect(x.queue.pageFetchQueue.addBulk).not.toHaveBeenCalled();
  });
});
