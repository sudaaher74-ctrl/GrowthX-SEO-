import { workerRoleEnabled } from './worker-roles';
describe('worker roles', () => {
  it('preserves the existing all-queues worker when no role restriction is set', () => {
    expect(workerRoleEnabled('crawl', {})).toBe(true);
    expect(workerRoleEnabled('visibility', {})).toBe(true);
  });
  it('keeps a crawl-only host out of paid AI, backlink and GitHub queues', () => {
    const env = { WORKER_MODE: 'true', WORKER_ROLES: 'crawl' };
    expect(workerRoleEnabled('crawl', env)).toBe(true);
    for (const role of ['visibility', 'backlinks', 'engineer']) expect(workerRoleEnabled(role, env)).toBe(false);
  });
  it('always honors a disabled worker or API process', () => {
    expect(workerRoleEnabled('crawl', { WORKER_ROLES: 'crawl', DISABLE_WORKERS: 'true' })).toBe(false);
    expect(workerRoleEnabled('crawl', { WORKER_ROLES: 'all', WORKER_MODE: 'false' })).toBe(false);
  });
});
