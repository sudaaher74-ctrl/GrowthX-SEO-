import { PortfolioService } from './portfolio.service';

describe('PortfolioService', () => {
  it('uses IssueCountService as single source for healthScore, criticalIssues, and lastCrawledAt and excludes competitor scope', async () => {
    const crawledAt = '2026-12-01T10:00:00.000Z';
    const prisma: any = {
      organization: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'org-1',
          projects: [
            {
              id: 'proj-1',
              name: 'Brand Kettle',
              tier: 'growth',
              retainerMonthlyMinor: null,
              retainerCurrency: 'INR',
              websites: [{ id: 'web-claim', domain: 'brandkettle.co.in' }],
            },
          ],
        }),
      },
      monthlyReportSnapshot: { findMany: jest.fn().mockResolvedValue([]) },
      autopilotRun: { findMany: jest.fn().mockResolvedValue([]) },
      crawlJob: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'crawl-1',
          finishedAt: new Date('2026-12-01T09:00:00.000Z'),
          pagesCrawled: 25,
          healthScore: 40, // deliberately stale vs canonical IssueCountService
        }),
      },
      trackedPrompt: { count: jest.fn().mockResolvedValue(5) },
      fixRegressionRecord: { count: jest.fn().mockResolvedValue(0) },
      fixImpactLedgerEvent: { count: jest.fn().mockResolvedValue(0) },
      issue: { findMany: jest.fn().mockResolvedValue([]) },
    };

    const visibility: any = {
      getReport: jest.fn().mockResolvedValue({
        summary: { checked: 5, citationSharePct: 22, deltaPt: 4, averagePosition: 2.1 },
        trend: [{ citationSharePct: 18 }, { citationSharePct: 22 }],
      }),
    };

    const issueCounts: any = {
      countsForProject: jest.fn().mockResolvedValue({
        openFindings: 12,
        openGroups: 4,
        bySeverity: { CRITICAL: 2, HIGH: 4, MEDIUM: 4, LOW: 2 },
        autoFixable: 3,
        resolvedThisPeriod: 1,
        regressedThisPeriod: 0,
        pagesCrawled: 25,
        healthScore: 76,
        crawledAt,
      }),
    };

    const service = new PortfolioService(prisma, visibility, issueCounts);
    const portfolio = await service.getPortfolio('org-1', 28);

    expect(prisma.organization.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        include: expect.objectContaining({
          projects: expect.objectContaining({
            include: {
              websites: {
                where: { OR: [{ scope: 'own' }, { scope: { startsWith: 'claim:' } }] },
                orderBy: { createdAt: 'asc' },
                select: { id: true, domain: true },
              },
            },
          }),
        }),
      }),
    );

    expect(prisma.crawlJob.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { websiteId: { in: ['web-claim'] }, status: 'COMPLETED', pagesCrawled: { gt: 0 } },
      }),
    );

    expect(portfolio.clients[0]).toMatchObject({
      projectId: 'proj-1',
      domain: 'brandkettle.co.in',
      health: 76,
      criticalIssues: 2,
      lastCrawledAt: crawledAt,
      aiCitationSharePct: 22,
    });
  });
});
