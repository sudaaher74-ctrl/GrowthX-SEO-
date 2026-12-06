import { Test, TestingModule } from '@nestjs/testing';
import { HttpException } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { CrawlController } from './crawl.controller';
import { CrawlerService, crawlLimits } from './crawler.service';
import { UrlInventoryService } from './inventory/url-inventory.service';
import { SecurityService } from '../security/security.service';
import { FetcherService } from './fetcher.service';
import { HistoryService } from '../history/history.service';
import { GraphService } from '../graph/graph.service';
import { AiService } from '../ai/ai.service';
import { AutoFixService } from '../ai/auto-fix.service';
import { FixPreviewService } from '../ai/fix-preview.service';
import { VerificationEngineService } from './verification-engine.service';
import { SchedulerService } from '../scheduler/scheduler.service';
import { OrgContextService } from '../organizations/org-context.service';
import { SubscriptionQuotaService } from '../organizations/subscription-quota.service';

const REQ = { user: { userId: 'user_1' }, organizationId: 'org_1' };

/** The shared crawl workers must not be monopolised by one account or one site. */
describe('crawl capacity', () => {
  const previousAllowUnverified = process.env.ALLOW_UNVERIFIED_DOMAINS;
  beforeEach(() => {
    delete process.env.ALLOW_UNVERIFIED_DOMAINS;
  });
  afterAll(() => {
    if (previousAllowUnverified === undefined) delete process.env.ALLOW_UNVERIFIED_DOMAINS;
    else process.env.ALLOW_UNVERIFIED_DOMAINS = previousAllowUnverified;
  });

  describe('starting an audit from the app', () => {
    let controller: CrawlController;
    let prisma: any;
    let crawler: { startCrawlJob: jest.Mock };

    beforeEach(async () => {
      prisma = {
        website: {
          findUnique: jest.fn().mockResolvedValue({
            id: 'w_new',
            domain: 'new.in',
            scope: 'own',
            isVerified: true,
            project: { organizationId: 'org_1' },
          }),
        },
        crawlJob: { findMany: jest.fn().mockResolvedValue([]), findFirst: jest.fn().mockResolvedValue(null) },
      };
      crawler = { startCrawlJob: jest.fn().mockResolvedValue('job_1') };
      const module: TestingModule = await Test.createTestingModule({
        controllers: [CrawlController],
        providers: [
          { provide: PrismaService, useValue: prisma },
          { provide: CrawlerService, useValue: crawler },
          { provide: SecurityService, useValue: {} },
          { provide: HistoryService, useValue: {} },
          { provide: GraphService, useValue: {} },
          { provide: AiService, useValue: {} },
          { provide: AutoFixService, useValue: {} },
          { provide: SchedulerService, useValue: {} },
          { provide: OrgContextService, useValue: { assertMembership: jest.fn().mockResolvedValue(undefined), assertCanWrite: jest.fn().mockResolvedValue(undefined), assertManager: jest.fn().mockResolvedValue(undefined) } },
          { provide: VerificationEngineService, useValue: {} },
          {
            provide: SubscriptionQuotaService,
            useValue: {
              resolveTierForOrganization: jest.fn().mockResolvedValue('founder_free'),
              assertWebsiteQuota: jest.fn().mockResolvedValue(undefined),
              clampCrawlPageLimit: jest.fn().mockImplementation((limit: number) => Math.min(limit ?? 5000, 5000)),
            },
          },
          { provide: FixPreviewService, useValue: {} },
          { provide: UrlInventoryService, useValue: {} },
          { provide: FetcherService, useValue: {} },
        ],
      }).compile();
      controller = module.get(CrawlController);
    });

    it('starts an audit when the account has room', async () => {
      prisma.crawlJob.findMany.mockResolvedValue([{ websiteId: 'w_a' }]);
      await expect(controller.startCrawlJob(REQ, { websiteId: 'w_new' })).resolves.toMatchObject({ jobId: 'job_1' });
    });

    it("refuses a fourth site while three of the account's sites are being audited", async () => {
      prisma.crawlJob.findMany.mockResolvedValue([{ websiteId: 'w_a' }, { websiteId: 'w_b' }, { websiteId: 'w_c' }]);
      const error = await controller.startCrawlJob(REQ, { websiteId: 'w_new' }).catch((e) => e);
      expect(error).toBeInstanceOf(HttpException);
      expect(error.getStatus()).toBe(429);
      expect(crawler.startCrawlJob).not.toHaveBeenCalled();
    });

    it('always lets a site that is already being audited through, since that returns the running crawl', async () => {
      prisma.crawlJob.findMany.mockResolvedValue([{ websiteId: 'w_a' }, { websiteId: 'w_b' }, { websiteId: 'w_new' }]);
      await expect(controller.startCrawlJob(REQ, { websiteId: 'w_new' })).resolves.toMatchObject({ jobId: 'job_1' });
    });

    it("counts only this organization's verified sites and public claims", async () => {
      await controller.startCrawlJob(REQ, { websiteId: 'w_new' });
      expect(prisma.crawlJob.findMany.mock.calls[0][0].where.website).toEqual({ scope: { in: ['own', 'claim:org_1'] }, project: { organizationId: 'org_1' } });
    });

    it('allows manual and repeat public audits within the plan limits', async () => {
      prisma.website.findUnique.mockResolvedValue({
        id: 'w_unverified',
        domain: 'unverified.in',
        scope: 'claim:org_1',
        isVerified: false,
        project: { organizationId: 'org_1' },
      });

      await expect(controller.startCrawlJob(REQ, { websiteId: 'w_unverified', pageLimit: 10000 })).resolves.toMatchObject({ jobId: 'job_1' });
      expect(crawler.startCrawlJob).toHaveBeenCalledWith('w_unverified', expect.objectContaining({ pageLimit: 5000 }));
      await expect(controller.startCrawlJob(REQ, { websiteId: 'w_unverified', pageLimit: 200 })).resolves.toMatchObject({ jobId: 'job_1' });
      expect(crawler.startCrawlJob).toHaveBeenLastCalledWith('w_unverified', expect.objectContaining({ pageLimit: 200 }));
    });

    it('clamps crawl pageLimit using server-owned org tier even when x-subscription-tier header claims agency (Medium #15)', async () => {
      const reqWithForgedHeader = {
        ...REQ,
        headers: { 'x-subscription-tier': 'agency' },
      };
      await controller.startCrawlJob(reqWithForgedHeader, { websiteId: 'w_new', pageLimit: 100000 });
      expect(crawler.startCrawlJob).toHaveBeenCalledWith(
        'w_new',
        expect.objectContaining({ pageLimit: 5000 }),
      );
    });
  });

  describe('CrawlerService.startCrawlJob', () => {
    const previousUnlimited = process.env.CRAWL_UNLIMITED_PAGES;
    beforeEach(() => { delete process.env.CRAWL_UNLIMITED_PAGES; });
    afterEach(() => {
      if (previousUnlimited === undefined) delete process.env.CRAWL_UNLIMITED_PAGES;
      else process.env.CRAWL_UNLIMITED_PAGES = previousUnlimited;
    });
    function fakeService(inFlight: { id: string } | null, websiteOverrides: Record<string, any> = {}) {
      const created: any[] = [];
      const self: any = {
        prisma: {
          $queryRaw: jest.fn().mockResolvedValue([{ used: 0n }]),
          website: {
            findUnique: jest.fn().mockResolvedValue({
              id: 'w1',
              domain: 'shop.in',
              scope: 'own',
              isVerified: true,
              url: 'https://shop.in',
              maxConcurrency: 5,
              maxDepth: 10,
              rateLimitDelayMs: 500,
              ...websiteOverrides,
            }),
          },
          crawlJob: {
            findFirst: jest.fn().mockResolvedValue(inFlight),
            create: jest.fn(async ({ data }: any) => {
              created.push(data);
              return { id: 'job_new', ...data };
            }),
          },
        },
        logger: { log: jest.fn() },
        queue: { addCrawlJob: jest.fn(), crawlJobsQueue: {} },
      };
      self.prisma.$transaction = jest.fn((callback) => callback({
        ...self.prisma,
        $queryRaw: jest.fn(),
        project: { findUnique: jest.fn().mockResolvedValue({ organizationId: 'org_1' }) },
        crawlJob: { ...self.prisma.crawlJob, findMany: jest.fn().mockResolvedValue([]) },
      }));
      return { self, created, start: (opts: any = {}) => (CrawlerService.prototype.startCrawlJob as any).call(self, 'w1', opts) };
    }

    it('rejects a new crawl when the shared monthly allowance is exhausted', async () => {
      const { start, created, self } = fakeService(null, { projectId: 'project_1' });
      self.prisma.$queryRaw.mockResolvedValue([{ used: 10000n }]);
      await expect(start()).rejects.toThrow('10,000-page monthly crawl allowance');
      expect(created).toHaveLength(0);
      expect(self.queue.addCrawlJob).not.toHaveBeenCalled();
    });

    it('uses the public site origin, reuses the initial audit reservation, and allows a repeat', async () => {
      const { start, created, self } = fakeService(null, {
        scope: 'claim:org_1', isVerified: false, projectId: 'project_1', url: 'https://other.example/untrusted',
      });
      await expect(start({ firstAudit: true, pageLimit: 200 })).resolves.toBe('job_new');
      expect(created[0]).toMatchObject({ pageLimit: 200 });
      expect(self.queue.addCrawlJob).toHaveBeenCalledWith(expect.objectContaining({
        startUrl: 'https://shop.in/', useSitemap: true, rateLimitDelayMs: 1000,
      }));
      self.prisma.crawlJob.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'job_new' });
      await expect(start({ firstAudit: true })).resolves.toBe('job_new');
      expect(self.queue.addCrawlJob).toHaveBeenCalledTimes(1);
      await expect(start({ pageLimit: 200 })).resolves.toBe('job_new');
      expect(self.queue.addCrawlJob).toHaveBeenCalledTimes(2);
    });

    it('refuses to queue an unassigned domain claim', async () => {
      const { start, created, self } = fakeService(null, { scope: 'claim:org_1', isVerified: false });
      await expect(start()).rejects.toThrow(/attached to its workspace/i);
      expect(created).toEqual([]);
      expect(self.queue.addCrawlJob).not.toHaveBeenCalled();
    });

    it('permits bounded public competitor audits without domain verification (Medium #18)', async () => {
      const { start, created } = fakeService(null, { scope: 'competitor:proj_1', isVerified: false });
      await expect(start({ pageLimit: 25 })).resolves.toBe('job_new');
      expect(created[0].pageLimit).toBe(25);
    });

    it('hands back the crawl already running for the site instead of starting a second', async () => {
      const { start, created, self } = fakeService({ id: 'job_running' });
      await expect(start()).resolves.toBe('job_running');
      expect(created).toEqual([]);
      expect(self.queue.addCrawlJob).not.toHaveBeenCalled();
    });

    it('caps concurrency, depth and pages at the deployment ceilings', async () => {
      const { start, created } = fakeService(null);
      await start({ maxConcurrency: 500, maxDepth: 1000, pageLimit: 1_000_000 });
      const limits = crawlLimits();
      expect(created[0]).toMatchObject({ concurrency: limits.maxConcurrency, depthLimit: limits.maxDepth, pageLimit: Math.min(10000, limits.maxPageLimit) });
    });

    it('gives every crawl a page ceiling, even when none was asked for', async () => {
      const { start, created } = fakeService(null);
      await start();
      expect(created[0].pageLimit).toBe(crawlLimits().defaultPageLimit);
    });

    it('keeps a smaller page limit a caller asked for', async () => {
      const { start, created } = fakeService(null);
      await start({ pageLimit: 150 });
      expect(created[0].pageLimit).toBe(150);
    });

    it('keeps a page cap even when the old unlimited flag is enabled', async () => {
      process.env.CRAWL_UNLIMITED_PAGES = 'true';
      const { start, created, self } = fakeService(null);
      await start();
      expect(created[0].pageLimit).toBe(crawlLimits().defaultPageLimit);
      expect(self.queue.addCrawlJob.mock.calls[0][0].pageLimit).toBe(crawlLimits().defaultPageLimit);
      expect(created[0].concurrency).toBe(5);
      expect(created[0].depthLimit).toBe(10);
    });

    it('honors an explicit finite page cap even when unlimited pages are enabled', async () => {
      process.env.CRAWL_UNLIMITED_PAGES = 'true';
      const { start, created } = fakeService(null);
      await start({ pageLimit: 150 });
      expect(created[0].pageLimit).toBe(150);
    });

    it('requires an exact true setting to opt in', async () => {
      process.env.CRAWL_UNLIMITED_PAGES = 'false';
      const { start, created } = fakeService(null);
      await start();
      expect(created[0].pageLimit).toBe(crawlLimits().defaultPageLimit);
    });
  });
});
