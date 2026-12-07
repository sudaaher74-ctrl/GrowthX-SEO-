import { AiVisibilityController } from './ai-visibility.controller';

describe('AiVisibilityController competitor endpoints', () => {
  it('counts only opened pages in pagesRead and pageTypes and populates notOpened counts', async () => {
    const prisma: any = {
      project: { findUnique: jest.fn().mockResolvedValue({ name: 'Bianca Home' }) },
      website: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'w-you',
          domain: 'biancahome.com',
          crawlJobs: [
            {
              id: 'job-you',
              status: 'COMPLETED',
              pagesCrawled: 2406,
              pagesDiscovered: 2409,
              healthScore: 41,
              finishedAt: new Date('2026-12-07T00:00:00Z'),
              startedAt: new Date('2026-12-06T23:00:00Z'),
              errorMessage: null,
              _count: { pages: 2406 },
            },
          ],
        }),
      },
      competitorDomain: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'c1',
            domain: 'rival.com',
            name: 'Rival Co',
            label: null,
            localRating: 4.5,
            localReviewCount: 120,
            website: {
              id: 'w-r1',
              domain: 'rival.com',
              crawlJobs: [
                {
                  id: 'job-r1',
                  status: 'COMPLETED',
                  pagesCrawled: 50,
                  pagesDiscovered: 50,
                  healthScore: 88,
                  finishedAt: new Date('2026-12-07T00:00:00Z'),
                  startedAt: new Date('2026-12-06T23:55:00Z'),
                  errorMessage: null,
                  _count: { pages: 50 },
                },
              ],
            },
          },
        ]),
      },
      page: {
        groupBy: jest
          .fn()
          .mockResolvedValueOnce([
            { statusCode: 200, blockedSuspected: false, pageType: 'PRODUCT', _count: { _all: 300 } },
            { statusCode: 200, blockedSuspected: false, pageType: 'BLOG', _count: { _all: 65 } },
            { statusCode: 403, blockedSuspected: true, pageType: 'OTHER', _count: { _all: 2028 } },
            { statusCode: 404, blockedSuspected: false, pageType: 'OTHER', _count: { _all: 13 } },
          ])
          .mockResolvedValueOnce([
            { statusCode: 200, blockedSuspected: false, pageType: 'PRODUCT', _count: { _all: 40 } },
            { statusCode: 200, blockedSuspected: true, pageType: 'OTHER', _count: { _all: 10 } },
          ]),
      },
    };

    const controller = new AiVisibilityController({} as any, {} as any, prisma, {} as any, {} as any);
    const { sites } = await controller.listCompetitorWebsites('p1');

    expect(sites).toHaveLength(2);
    expect(sites[0]).toMatchObject({
      role: 'you',
      pagesRead: 365,
      notOpened: { refused: 2028, errored: 13, noAnswer: 0 },
      pageTypes: [
        { type: 'PRODUCT', count: 300 },
        { type: 'BLOG', count: 65 },
      ],
    });
    expect(sites[1]).toMatchObject({
      role: 'competitor',
      pagesRead: 40,
      notOpened: { refused: 10, errored: 0, noAnswer: 0 },
      pageTypes: [{ type: 'PRODUCT', count: 40 }],
    });
  });

  it('enriches listCompetitors with crawlStatus, healthy opened pagesCrawled, healthScore and crawlError', async () => {
    const prisma: any = {
      competitorDomain: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'c1',
            projectId: 'p1',
            domain: 'rival.com',
            name: 'Rival',
            label: null,
            status: 'ANALYZING',
            localRating: 4.2,
            localReviewCount: 80,
            website: {
              crawlJobs: [
                { id: 'job-running', status: 'RUNNING', healthScore: null, pagesCrawled: 12, errorMessage: null, finishedAt: null },
                { id: 'job-done', status: 'COMPLETED', healthScore: 82, pagesCrawled: 200, errorMessage: null, finishedAt: new Date() },
              ],
            },
          },
        ]),
      },
      page: { count: jest.fn().mockResolvedValue(48) },
    };

    const controller = new AiVisibilityController({} as any, {} as any, prisma, {} as any, {} as any);
    const rows = await controller.listCompetitors('p1');

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: 'c1',
      crawlStatus: 'RUNNING',
      healthScore: 82,
      pagesCrawled: 48,
      crawlError: null,
      rating: 4.2,
      reviewCount: 80,
    });
    expect(prisma.page.count).toHaveBeenCalledWith({
      where: { crawlJobId: 'job-done', statusCode: { gte: 200, lt: 400 }, blockedSuspected: false },
    });
  });
});
