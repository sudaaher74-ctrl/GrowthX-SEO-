export type CrawlerRole = 'orchestrate' | 'fetch' | 'render' | 'finalize' | 'pagespeed';
const all: CrawlerRole[] = ['orchestrate', 'fetch', 'render', 'finalize', 'pagespeed'];

export function crawlerRoles(value = process.env.CRAWLER_WORKER_ROLES): Set<CrawlerRole> {
  if (!value || value.trim() === 'all') return new Set(all);
  const requested = value.split(',').map(role => role.trim()).filter(Boolean);
  if (!requested.length || requested.some(role => !all.includes(role as CrawlerRole))) {
    throw new Error(`CRAWLER_WORKER_ROLES must be all or a comma-separated subset of ${all.join(',')}`);
  }
  return new Set(requested as CrawlerRole[]);
}

export function positiveSetting(name: string, fallback: number, max = 1000): number {
  const value = process.env[name];
  if (value === undefined || value === '') return fallback;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > max) throw new Error(`${name} must be an integer between 1 and ${max}`);
  return parsed;
}
export function validateCrawlerSettings(): void {
  crawlerRoles();
  for (const [name, fallback, max] of [
    ['CRAWLER_JOB_CONCURRENCY', 5, 100], ['CRAWLER_WORKER_CONCURRENCY', 8, 1000],
    ['MAX_RENDER_CONCURRENCY', 3, 100], ['MAX_PLAYWRIGHT_CONCURRENCY', 3, 100],
    ['CRAWL_FINALIZE_CONCURRENCY', 1, 8], ['CRAWL_PSI_CONCURRENCY', 2, 10], ['CRAWL_PAGE_MAX_ATTEMPTS', 5, 10],
  ] as const) positiveSetting(name, fallback, max);
  if (process.env.CRAWLER_WORKER_ROLES && process.env.CRAWLER_WORKER_ROLES !== 'all' &&
      crawlerRoles().has('render') && process.env.CRAWL_SPLIT_RENDER_QUEUE !== 'true') {
    throw new Error('Dedicated render roles require CRAWL_SPLIT_RENDER_QUEUE=true');
  }
}
