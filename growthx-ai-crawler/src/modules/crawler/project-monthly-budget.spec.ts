import { chargeProjectPage } from './project-monthly-budget';

function fixture(used = 0, existing = false, scope = 'own', projectId: string | null = 'project-1') {
  const tx = {
    $queryRaw: jest.fn(async (sql: TemplateStringsArray) => {
      const query = sql.join('?');
      if (query.includes('pg_advisory')) return [];
      if (query.includes('SELECT 1 AS present')) return existing ? [{ present: 1 }] : [];
      return [{ used: BigInt(used) }];
    }),
    $executeRaw: jest.fn(async () => 1),
  };
  const prisma: any = {
    crawlJob: { findUnique: jest.fn(async () => ({ website: { projectId, scope } })) },
    $transaction: jest.fn(async (run) => run(tx)),
  };
  return { prisma, tx };
}

describe('project monthly crawl budget', () => {
  it('admits the last credit while locking the shared project/month', async () => {
    const { prisma, tx } = fixture(9999);
    expect(await chargeProjectPage(prisma, 'job-1', 'https://example.com/')).toBe(true);
    expect(tx.$queryRaw.mock.calls[0][0].join('')).toContain('pg_advisory_xact_lock');
    expect(tx.$executeRaw).toHaveBeenCalledTimes(1);
  });
  it('refuses admission at 10,000 without writing another charge', async () => {
    const { prisma, tx } = fixture(10000);
    expect(await chargeProjectPage(prisma, 'job-1', 'https://example.com/')).toBe(false);
    expect(tx.$executeRaw).not.toHaveBeenCalled();
  });
  it('lets an interrupted task retry without charging twice, even at the cap', async () => {
    const { prisma, tx } = fixture(10000, true);
    expect(await chargeProjectPage(prisma, 'job-1', 'https://example.com/')).toBe(true);
    expect(tx.$executeRaw).not.toHaveBeenCalled();
  });
  it('charges competitor pages to the project in their scope', async () => {
    const { prisma, tx } = fixture(0, false, 'competitor:owner-project', null);
    expect(await chargeProjectPage(prisma, 'job-1', 'https://example.com/')).toBe(true);
    expect(tx.$executeRaw.mock.calls[0]).toContain('owner-project');
  });
  it('uses a UTC calendar month and separates it from the job identity', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-12-31T23:59:59Z'));
    try {
      const { prisma, tx } = fixture();
      await chargeProjectPage(prisma, 'job-month', 'https://example.com/');
      expect(tx.$queryRaw.mock.calls[0]).toContain('crawl-month:project-1:2026-12-01T00:00:00.000Z');
      jest.setSystemTime(new Date('2027-01-01T00:00:01Z'));
      await chargeProjectPage(prisma, 'job-next', 'https://example.com/');
      expect(tx.$queryRaw.mock.calls[3]).toContain('crawl-month:project-1:2027-01-01T00:00:00.000Z');
    } finally { jest.useRealTimers(); }
  });
  it('fails closed if no project owns the website', async () => {
    const { prisma, tx } = fixture(0, false, 'legacy:site', null);
    expect(await chargeProjectPage(prisma, 'job-1', 'https://example.com/')).toBe(false);
    expect(tx.$executeRaw).not.toHaveBeenCalled();
  });
});
