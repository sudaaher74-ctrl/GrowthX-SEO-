import { crawlerRoles, positiveSetting, validateCrawlerSettings } from './worker-roles';
import { retryDelay } from './page-retry';
describe('crawler deployment settings', () => {
  const old = { ...process.env };
  afterEach(() => { process.env = { ...old }; });
  it('defaults to all roles and accepts an explicit subset', () => {
    expect(crawlerRoles('').size).toBe(5);
    expect([...crawlerRoles('fetch, render')]).toEqual(['fetch', 'render']);
    expect(() => crawlerRoles('fetch,typo')).toThrow('CRAWLER_WORKER_ROLES');
  });
  it('rejects invalid concurrency and a stranded dedicated render role', () => {
    process.env.CRAWLER_WORKER_CONCURRENCY = '1.5';
    expect(() => positiveSetting('CRAWLER_WORKER_CONCURRENCY', 4)).toThrow();
    delete process.env.CRAWLER_WORKER_CONCURRENCY;
    process.env.CRAWLER_WORKER_ROLES = 'render';
    process.env.CRAWL_SPLIT_RENDER_QUEUE = 'false';
    expect(() => validateCrawlerSettings()).toThrow('CRAWL_SPLIT_RENDER_QUEUE');
  });
  it('preserves long Retry-After delays while bounding exponential backoff', () => {
    expect(retryDelay(0)).toBe(2000);
    expect(retryDelay(10)).toBe(60000);
    expect(retryDelay(0, 120000)).toBe(120000);
  });
});
