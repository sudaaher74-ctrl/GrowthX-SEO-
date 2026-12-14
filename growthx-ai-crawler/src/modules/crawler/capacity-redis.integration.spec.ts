import { spawn, ChildProcess } from 'child_process';
import { mkdtempSync, existsSync, rmSync } from 'fs';
import IORedis from 'ioredis';
import { Queue, Worker } from 'bullmq';
import { CrawlerProcessor } from './crawler.processor';
import { PageRetry } from './page-retry';
import { CrawlJobState } from './crawl-job-state';
import { HostPacer } from './host-pacer';
import { QueueService, renderQueueJobId } from '../queue/queue.service';

// An isolated, disposable Redis over a Unix socket; never uses application .env.
const integration = process.env.RUN_CRAWLER_REDIS_TESTS === '1' ? describe : describe.skip;
integration('crawler limits shared by real Redis clients', () => {
  let dir: string;
  let server: ChildProcess;
  let a: IORedis;
  let b: IORedis;
  beforeAll(async () => {
    dir = mkdtempSync('/tmp/reigel-crawl-');
    const socket = `${dir}/redis.sock`;
    server = spawn('redis-server', ['--port', '0', '--unixsocket', socket,
      '--save', '', '--appendonly', 'no', '--dir', dir], { stdio: 'ignore' });
    for (let n = 0; !existsSync(socket) && n < 200; n++) await new Promise(r => setTimeout(r, 10));
    if (!existsSync(socket)) throw new Error('Test redis-server did not start');
    a = new IORedis(socket);
    b = new IORedis(socket);
    await Promise.all([a.ping(), b.ping()]);
  });
  beforeEach(async () => { await a.flushdb(); });
  afterAll(async () => {
    await Promise.all([a?.quit(), b?.quit()]);
    if (server && server.exitCode === null) {
      const exited = new Promise<void>(resolve => server.once('exit', () => resolve()));
      server.kill('SIGTERM');
      await exited;
    }
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  it('spaces reservations across processes and www spellings', async () => {
    const waits: number[] = [];
    const sleep = async (ms: number) => { waits.push(ms); };
    const one = new HostPacer(Date.now, sleep, () => a);
    const two = new HostPacer(Date.now, sleep, () => b);
    await one.wait('example.com', 1000);
    await two.wait('www.example.com', 1000);
    expect(waits).toHaveLength(1);
    expect(waits[0]).toBeGreaterThan(800);
    expect(waits[0]).toBeLessThanOrEqual(1000);
  });

  it('shares a long Retry-After with another process without truncating it', async () => {
    const waits: number[] = [];
    const one = new HostPacer(Date.now, async () => {}, () => a);
    const two = new HostPacer(Date.now, async ms => { waits.push(ms); }, () => b);
    await one.recordBlock('example.com', 120000);
    const delay = await two.reserve('example.com', 500);
    expect(delay).toBeGreaterThan(119000);
  });

  it('reserves one global six-page sample, including the late homepage', async () => {
    const add = jest.fn(async (..._args: any[]) => ({}));
    const queues = [a, b].map(redis => {
      const service = new QueueService();
      (service as any).redisConnection = redis;
      service.pageSpeedQueue = { add } as any;
      return service;
    });
    await Promise.all(Array.from({ length: 100 }, (_, n) => queues[n % 2].enqueuePageSpeed({
      jobId: 'crawl', pageId: `p${n}`, url: `https://example.com/p${n}`, isHomepage: false,
    }, 6)));
    expect(add).toHaveBeenCalledTimes(5);
    await queues[1].enqueuePageSpeed({ jobId: 'crawl', pageId: 'home', url: 'https://example.com/', isHomepage: true }, 6);
    expect(add).toHaveBeenCalledTimes(6);
    await queues[0].enqueuePageSpeed({ jobId: 'crawl', pageId: 'home', url: 'https://example.com/', isHomepage: true }, 6);
    expect(add).toHaveBeenCalledTimes(6);
  });

  it('releases a PageSpeed reservation when queue publication fails', async () => {
    const service = new QueueService();
    (service as any).redisConnection = a;
    const add = jest.fn().mockRejectedValueOnce(new Error('queue unavailable')).mockResolvedValue({});
    service.pageSpeedQueue = { add } as any;
    const task = { jobId: 'crawl', pageId: 'home', url: 'https://example.com/', isHomepage: true };
    await expect(service.enqueuePageSpeed(task, 6)).rejects.toThrow('queue unavailable');
    await expect(service.enqueuePageSpeed(task, 6)).resolves.toBe(true);
  });

  it('uses stable rendering identity on static-task replay', async () => {
    const service = new QueueService();
    const add = jest.fn(async (..._args: any[]) => ({}));
    service.pageRenderQueue = { add } as any;
    const task = { jobId: 'crawl', websiteId: 'site', domain: 'example.com', targetUrl: 'https://example.com/',
      depth: 0, maxDepth: 2, rateLimitDelayMs: 500, taskId: 'frontier-123' };
    await service.handoffToPageRender(task);
    await service.handoffToPageRender(task);
    expect(add.mock.calls[0][2]).toEqual(expect.objectContaining({ jobId: renderQueueJobId(task.taskId) }));
    expect(add.mock.calls[1][2]).toEqual(add.mock.calls[0][2]);
  });
  it('atomically caps unique renders across workers while allowing replay', async () => {
    const states = [a, b].map(redis => new CrawlJobState({ getRedisClient: () => redis } as any));
    const accepted = await Promise.all(Array.from({ length: 80 }, (_, n) =>
      states[n % 2].reserveRender('crawl', `https://example.com/${n}`, 10)));
    expect(accepted.filter(Boolean)).toHaveLength(10);
    const first = accepted.findIndex(Boolean);
    expect(await states[1].reserveRender('crawl', `https://example.com/${first}`, 10)).toBe(true);
    expect(await states[0].reserveRender('crawl', 'https://example.com/new', 10)).toBe(false);
  });

  it('releases a real BullMQ page slot during origin pacing and resumes the same task', async () => {
    const connection = { path: a.options.path, maxRetriesPerRequest: null };
    const queue = new Queue('test-page-delay', { connection });
    const service = { processPageFetch: jest.fn()
      .mockRejectedValueOnce(new PageRetry(50, 'origin pacing', false, Date.now() + 50))
      .mockResolvedValue(undefined), failPageFetchTask: jest.fn() };
    const processor = new CrawlerProcessor({} as any, service as any);
    const worker = new Worker('test-page-delay', (job, token) => (processor as any).processPage(job, token), { connection });
    let timer: NodeJS.Timeout | undefined;
    try {
      const done = new Promise<void>((resolve, reject) => {
        timer = setTimeout(() => reject(new Error('Delayed task did not resume')), 8000);
        worker.once('completed', () => resolve());
        worker.once('failed', (_job, error) => reject(error));
        worker.once('error', reject);
      });
      const job = await queue.add('fetch', { jobId: 'crawl' }, { jobId: 'same-task', attempts: 5 });
      await done;
      expect(await job.getState()).toBe('completed');
      expect(service.processPageFetch).toHaveBeenCalledTimes(2);
      expect(service.processPageFetch.mock.calls[1][1]).toMatchObject({ attempt: 0 });
      expect(service.failPageFetchTask).not.toHaveBeenCalled();
      expect((await queue.getJob('same-task'))?.data.retryCount).toBe(0);
    } finally {
      if (timer) clearTimeout(timer);
      await worker.close(); await queue.close();
    }
  });

});
