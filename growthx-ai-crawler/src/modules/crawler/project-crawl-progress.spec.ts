import { ForbiddenException } from '@nestjs/common';
import { CrawlController } from './crawl.controller';

function fixture() {
  const controller: any = Object.create(CrawlController.prototype);
  controller.prisma = {
    project: { findUnique: jest.fn(async () => ({ organizationId: 'org-owner' })) },
    $queryRaw: jest.fn(async () => [{ used: 42n }]),
    crawlJob: { findMany: jest.fn(async () => [{ id: 'job', website: { domain: 'example.test' } }]),
      findFirst: jest.fn(async () => ({ id: 'job' })) },
    crawlFrontier: { groupBy: jest.fn(async () => [
      { state: 'DONE', _count: { _all: 5 } }, { state: 'PENDING', _count: { _all: 2 } },
      { state: 'FAILED', _count: { _all: 1 } }, { state: 'SKIPPED', _count: { _all: 3 } },
    ]) },
  };
  controller.orgContext = { assertMembership: jest.fn(), assertCanWrite: jest.fn() };
  controller.crawlerService = { cancelCrawlJob: jest.fn(async () => true) };
  return controller;
}

describe('project crawl progress and cancellation', () => {
  const req = { user: { userId: 'owner' } };
  it('reports reconciled counts and the shared project/month budget', async () => {
    const c = fixture();
    const result = await c.projectCrawlProgress(req, 'project');
    expect(result.monthlyBudget).toMatchObject({ used: 42, remaining: 9958, limit: 10000 });
    expect(result.active[0].progress).toEqual({ discovered: 11, completed: 5, remaining: 2, failed: 1, excluded: 3 });
    expect(c.prisma.crawlJob.findMany.mock.calls[0][0].where.website.OR).toEqual([{ projectId: 'project' }, { scope: 'competitor:project' }]);
  });
  it('checks membership before reading any crawl or budget', async () => {
    const c = fixture(); c.orgContext.assertMembership.mockRejectedValue(new ForbiddenException());
    await expect(c.projectCrawlProgress(req, 'other-project')).rejects.toThrow(ForbiddenException);
    expect(c.prisma.$queryRaw).not.toHaveBeenCalled();
  });
  it('requires write access and refuses a crawl outside the project', async () => {
    const c = fixture(); c.prisma.crawlJob.findFirst.mockResolvedValue(null);
    await expect(c.cancelProjectCrawl(req, 'project', 'foreign-job')).rejects.toThrow('Crawl job not found');
    expect(c.orgContext.assertCanWrite).toHaveBeenCalledWith('owner', 'org-owner');
    expect(c.crawlerService.cancelCrawlJob).not.toHaveBeenCalled();
  });
});
