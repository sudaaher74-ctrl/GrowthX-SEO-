const workerInstances: any[] = [];
jest.mock('bullmq', () => ({
  DelayedError: jest.requireActual('bullmq').DelayedError,
  Worker: jest.fn().mockImplementation((name: string, _processor: unknown, opts: any) => {
    const instance = { name, opts, processor: _processor, on: jest.fn(), close: jest.fn().mockResolvedValue(undefined) };
    workerInstances.push(instance);
    return instance;
  }),
}));

import { CrawlerProcessor } from './crawler.processor';

/**
 * The queue connects asynchronously and nothing orders it against this
 * processor — QueueModule is `@Global()`, so no import edge exists. Reading the
 * Redis client before that settles is what left crawls enqueued with no
 * consumer, sitting at PENDING with the row never touched.
 */
describe('CrawlerProcessor — worker startup', () => {
  beforeEach(() => {
    workerInstances.length = 0;
    jest.clearAllMocks();
  });

  /** A queue whose client only appears once `ready` has resolved. */
  function slowQueue(client: unknown) {
    let release!: () => void;
    const ready = new Promise<void>((r) => (release = r));
    let settled = false;
    return {
      ready,
      finish: () => {
        settled = true;
        release();
      },
      getRedisClient: () => (settled ? client : undefined),
    };
  }

  it('starts workers on a connection that only becomes available after ready', async () => {
    const queue = slowQueue({ host: 'redis' });
    const processor = new CrawlerProcessor(queue as any, {} as any);

    processor.onModuleInit();
    // Reading the client at this instant is what the original code did.
    expect(queue.getRedisClient()).toBeUndefined();

    queue.finish();
    await new Promise(process.nextTick);

    expect(workerInstances.map((w) => w.name).sort()).toEqual(['crawl-jobs', 'page-fetch']);
  });

  it('starts no workers when Redis never becomes available, leaving the synchronous fallback to run', async () => {
    const queue = slowQueue(undefined);
    const processor = new CrawlerProcessor(queue as any, {} as any);

    processor.onModuleInit();
    queue.finish();
    await new Promise(process.nextTick);

    expect(workerInstances).toHaveLength(0);
  });

  it('waits rather than deciding early', async () => {
    const queue = slowQueue({ host: 'redis' });
    const processor = new CrawlerProcessor(queue as any, {} as any);

    processor.onModuleInit();
    await Promise.resolve();
    expect(workerInstances).toHaveLength(0);

    queue.finish();
    await new Promise(process.nextTick);
    expect(workerInstances).toHaveLength(2);
  });
  it('returns from onModuleInit even when the queue never initialises', async () => {
    // Nest runs module hooks in sequence. If CrawlerModule goes first, awaiting
    // the queue's readiness here waits on a promise only QueueService's own hook
    // can resolve — and that hook cannot run until this one returns. The boot
    // deadlocks, no port is bound, and the platform reports the container as
    // having exited early. This hook must therefore never block.
    const queue = slowQueue({ host: 'redis' }); // deliberately never finished
    const processor = new CrawlerProcessor(queue as any, {} as any);

    const returned = await Promise.race([
      Promise.resolve(processor.onModuleInit()).then(() => 'returned'),
      new Promise((r) => setTimeout(() => r('DEADLOCKED'), 50)),
    ]);

    expect(returned).toBe('returned');
  });
});

/**
 * Page-fetch workers exist to keep the browser busy, and on a small instance
 * there is one render permit. Workers past that point queue for it, hold a
 * BullMQ lock while waiting, and settle for the unrendered shell when the wait
 * runs out — which is how a client-rendered page is recorded with five words.
 */
describe('CrawlerProcessor — how many page fetches run at once', () => {
  const OLD = { ...process.env };

  function startedWith(env: Record<string, string | undefined>): any {
    workerInstances.length = 0;
    for (const [key, value] of Object.entries(env)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    const queue = { ready: Promise.resolve(), getRedisClient: () => ({ host: 'redis' }) };
    const processor = new CrawlerProcessor(queue as any, {} as any);
    processor.onModuleInit();
    return queue.ready.then(() => workerInstances.find((w) => w.name === 'page-fetch'));
  }

  beforeEach(() => {
    delete process.env.CRAWLER_WORKER_CONCURRENCY;
    delete process.env.MAX_RENDER_CONCURRENCY;
    delete process.env.MAX_PLAYWRIGHT_CONCURRENCY;
    delete process.env.WORKER_MODE;
    delete process.env.DISABLE_WORKERS;
  });
  afterEach(() => {
    process.env = { ...OLD };
  });

  it('keeps the queue close to the render capacity on a one-permit instance', async () => {
    const worker = await startedWith({ MAX_RENDER_CONCURRENCY: '1' });

    expect(worker.opts.concurrency).toBe(2);
  });

  it('scales with a larger browser budget', async () => {
    const worker = await startedWith({ MAX_RENDER_CONCURRENCY: '4' });

    expect(worker.opts.concurrency).toBe(8);
  });

  it('still does what it is told', async () => {
    const worker = await startedWith({ MAX_RENDER_CONCURRENCY: '1', CRAWLER_WORKER_CONCURRENCY: '10' });

    expect(worker.opts.concurrency).toBe(10);
  });

  it('starts a dedicated page-render worker and scales static page-fetch concurrency when CRAWL_SPLIT_RENDER_QUEUE=true', async () => {
    const fetchWorker = await startedWith({
      MAX_RENDER_CONCURRENCY: '2',
      CRAWL_SPLIT_RENDER_QUEUE: 'true',
    });
    const renderWorker = workerInstances.find((w) => w.name === 'page-render');

    expect(workerInstances.map((w) => w.name).sort()).toEqual(['crawl-jobs', 'page-fetch', 'page-render']);
    expect(fetchWorker.opts.concurrency).toBe(8);
    expect(renderWorker.opts.concurrency).toBe(2);
  });
});


describe('CrawlerProcessor delayed page retries', () => {
  const old = { ...process.env };
  afterEach(() => { process.env = { ...old }; });
  it('delays origin pacing without consuming the attempt budget or settling the page', async () => {
    const { PageRetry } = await import('./page-retry');
    const service = { processPageFetch: jest.fn().mockRejectedValue(new PageRetry(2000, 'pacing', false, 1234)), failPageFetchTask: jest.fn() };
    const processor = new CrawlerProcessor({} as any, service as any);
    const job = { data: { jobId: 'crawl' }, attemptsMade: 0, opts: { attempts: 5 }, updateData: jest.fn(), moveToDelayed: jest.fn(), discard: jest.fn() };
    await expect((processor as any).processPage(job, 'owner')).rejects.toThrow('bullmq:movedToDelayed');
    expect(job.updateData).toHaveBeenCalledWith({ jobId: 'crawl', retryCount: 0, originReadyAt: 1234 });
    expect(job.moveToDelayed).toHaveBeenCalledWith(expect.any(Number), 'owner');
    expect(service.failPageFetchTask).not.toHaveBeenCalled();
  });
  it('settles an exhausted page once and disables automatic retry', async () => {
    process.env.CRAWL_PAGE_MAX_ATTEMPTS = '5';
    const service = { processPageFetch: jest.fn().mockRejectedValue(new Error('fetch failed')), failPageFetchTask: jest.fn() };
    const processor = new CrawlerProcessor({} as any, service as any);
    const job = { data: { jobId: 'crawl', retryCount: 4 }, attemptsMade: 0, opts: { attempts: 5 }, discard: jest.fn() };
    await expect((processor as any).processPage(job, 'owner')).rejects.toThrow('fetch failed');
    expect(service.failPageFetchTask).toHaveBeenCalledTimes(1);
    expect(job.discard).toHaveBeenCalledTimes(1);
  });
  it('starts only the configured crawler role', async () => {
    workerInstances.length = 0;
    process.env.CRAWLER_WORKER_ROLES = 'finalize';
    const queue = { ready: Promise.resolve(), getRedisClient: () => ({}), finalizeQueue: {} };
    const processor = new CrawlerProcessor(queue as any, {} as any);
    processor.onModuleInit(); await queue.ready;
    expect(workerInstances.map(worker => worker.name)).toEqual(['crawl-finalize']);
  });
});
