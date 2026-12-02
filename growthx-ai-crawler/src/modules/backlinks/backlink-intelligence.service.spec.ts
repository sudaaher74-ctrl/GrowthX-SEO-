import { Test, TestingModule } from '@nestjs/testing';
import { BacklinkIntelligenceService } from './backlink-intelligence.service';
import { PrismaService } from '../../database/prisma.service';
import { DataForSeoBacklinksService } from './dataforseo-backlinks.service';

describe('BacklinkIntelligenceService', () => {
  let service: BacklinkIntelligenceService;
  let prisma: any;
  let dataforseo: any;

  beforeEach(async () => {
    prisma = {
      project: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'proj_1',
          name: 'MilQuu Fresh',
          websites: [{ id: 'w1', domain: 'milquufresh.in', scope: 'own' }],
        }),
      },
      website: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'w1',
          domain: 'milquufresh.in',
          url: 'https://milquufresh.in',
        }),
        findMany: jest.fn().mockResolvedValue([]),
      },
      crawlJob: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
      competitorDomain: {
        findFirst: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([
          { domain: 'countrydelight.in' },
          { domain: 'akshayakalpa.org' },
        ]),
      },
      backlinkDomainSnapshot: {
        findFirst: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
        create: jest.fn().mockImplementation((args) => Promise.resolve({ id: 'snap_1', ...args.data, checkedAt: new Date() })),
      },
      backlinkSource: {
        findFirst: jest.fn().mockResolvedValue({ id: 'source_1', sourceUrl: 'https://dairyreview.com/post' }),
        findMany: jest.fn().mockResolvedValue([]),
        upsert: jest.fn().mockResolvedValue({ id: 'source_1', sourceUrl: 'https://dairyreview.com/post' }),
      },
      backlink: {
        findMany: jest.fn().mockResolvedValue([]),
        upsert: jest.fn().mockResolvedValue({ id: 'link_1', targetUrl: 'https://milquufresh.in/' }),
      },
      publicBacklinkEdge: {
        findMany: jest.fn().mockResolvedValue([]),
      },
    };

    dataforseo = {
      getDomainSummary: jest.fn().mockResolvedValue({
        target: 'milquufresh.in',
        rank: 380,
        backlinks: 450,
        crawledPages: 45,
        internalLinksCount: 120,
        externalLinksCount: 8,
        brokenBacklinks: 2,
        brokenPages: 0,
        referringDomains: 38,
        referringMainDomains: 35,
        referringIps: 30,
        referringSubnets: 22,
        referringPages: 110,
        dofollow: 390,
        nofollow: 60,
        referringLinksTld: { in: 350, com: 100 },
        referringLinksTypes: { anchor: 420, image: 30 },
        referringLinksAttributes: { dofollow: 390, nofollow: 60 },
        referringLinksPlatformTypes: {},
        spamScore: 4,
        costUsd: 0.02,
      }),
      getReferringDomains: jest.fn().mockResolvedValue({
        items: [
          {
            domain: 'dairyreview.com',
            rank: 410,
            backlinks: 15,
            dofollowBacklinks: 15,
            firstSeen: '2026-03-01T00:00:00Z',
            lostDate: null,
            spamScore: 2,
            brokenBacklinks: 0,
            brokenPages: 0,
          },
        ],
        totalCount: 38,
        costUsd: 0.02,
      }),
      getBacklinks: jest.fn().mockResolvedValue({
        items: [
          {
            urlFrom: 'https://dairyreview.com/post',
            urlTo: 'https://milquufresh.in/',
            domainFrom: 'dairyreview.com',
            tldFrom: 'com',
            anchor: 'Pure A2 Milk',
            textPre: 'Get the best',
            textPost: 'delivered fresh',
            dofollow: true,
            rank: 410,
            pageFromRank: 25,
            domainFromRank: 55,
            spamScore: 2,
            firstSeen: '2026-03-01T00:00:00Z',
            lastSeen: '2026-10-28T00:00:00Z',
            isBroken: false,
            isNew: false,
            isLost: false,
            linkType: 'anchor',
          },
        ],
        totalCount: 450,
        costUsd: 0.02,
      }),
      getAnchors: jest.fn().mockResolvedValue({
        items: [
          {
            anchor: 'Pure A2 Milk',
            backlinks: 85,
            referringDomains: 12,
            referringPages: 40,
            firstSeen: '2026-03-01T00:00:00Z',
            lastSeen: '2026-10-28T00:00:00Z',
            spamScore: 2,
            brokenBacklinks: 0,
          },
        ],
        totalCount: 1,
        costUsd: 0.02,
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        BacklinkIntelligenceService,
        { provide: PrismaService, useValue: prisma },
        { provide: DataForSeoBacklinksService, useValue: dataforseo },
      ],
    }).compile();

    service = module.get<BacklinkIntelligenceService>(BacklinkIntelligenceService);
  });

  describe('getOverview', () => {
    it('returns cached snapshot without calling DataForSEO when snapshot is fresh', async () => {
      prisma.backlinkDomainSnapshot.findFirst.mockResolvedValueOnce({
        id: 'cached_snap',
        domain: 'milquufresh.in',
        targetKind: 'OWN',
        provider: 'dataforseo',
        checkedAt: new Date(Date.now() - 2 * 3600 * 1000), // 2 hours old
        rank: 380,
        backlinks: 450,
        referringDomains: 38,
        referringMainDomains: 35,
        referringIps: 30,
        referringSubnets: 22,
        referringPages: 110,
        dofollow: 390,
        nofollow: 60,
        brokenBacklinks: 2,
        brokenPages: 0,
        spamScore: 4,
        topAnchors: [],
        topReferringDomains: [],
        backlinksList: [],
        rawSummary: { tldDistribution: { in: 350 } },
        costUsd: 0.02,
      });

      const overview = await service.getOverview('proj_1', 'milquufresh.in');
      if (!overview) throw new Error('Expected a cached overview.');
      expect(overview.isCached).toBe(true);
      expect(overview.metrics.backlinks).toBe(450);
      expect(overview.metrics.referringDomains).toBe(38);
      expect(dataforseo.getDomainSummary).not.toHaveBeenCalled();
    });

    it('does not trigger a billable DataForSEO sync when no snapshot exists', async () => {
      await expect(service.getOverview('proj_1', 'milquufresh.in')).resolves.toBeNull();
      expect(dataforseo.getDomainSummary).not.toHaveBeenCalled();
      expect(prisma.backlinkDomainSnapshot.create).not.toHaveBeenCalled();
    });

    it('returns cached snapshot with warning if live DataForSEO sync fails', async () => {
      const cached = {
        id: 'old_snap',
        domain: 'milquufresh.in',
        targetKind: 'OWN',
        provider: 'dataforseo',
        checkedAt: new Date(Date.now() - 30 * 3600 * 1000), // 30 hours old
        rank: 370,
        backlinks: 400,
        referringDomains: 35,
        referringMainDomains: 32,
        referringIps: 28,
        referringSubnets: 20,
        referringPages: 100,
        dofollow: 350,
        nofollow: 50,
        brokenBacklinks: 0,
        brokenPages: 0,
        spamScore: 3,
        topAnchors: [],
        topReferringDomains: [],
        backlinksList: [],
        rawSummary: {},
        costUsd: 0.02,
      };
      prisma.backlinkDomainSnapshot.findFirst.mockResolvedValueOnce(cached);
      dataforseo.getDomainSummary.mockRejectedValueOnce(
        new Error('DataForSEO account verification required.'),
      );

      const overview = await service.getOverview('proj_1', 'milquufresh.in', true);
      if (!overview) throw new Error('Expected the cached overview fallback.');
      expect(overview.isCached).toBe(true);
      expect(overview.warning).toContain('DataForSEO account verification required');
      expect(overview.metrics.backlinks).toBe(400);
    });
  });

  describe('syncDomainIntelligence', () => {
    it('stores provider snapshot separately from direct source verification', async () => {
      await service.syncDomainIntelligence('proj_1', 'milquufresh.in');
      expect(prisma.backlinkDomainSnapshot.create).toHaveBeenCalled();
      expect(prisma.backlinkSource.upsert).not.toHaveBeenCalled();
      expect(prisma.backlink.upsert).not.toHaveBeenCalled();
    });
  });

  describe('Referring Domains, Backlinks, and Anchors', () => {
    it('does not trigger billable DataForSEO calls on cache-miss GET without forceRefresh', async () => {
      const domains = await service.getReferringDomains('proj_1', 'milquufresh.in');
      const links = await service.getBacklinksList('proj_1', 'milquufresh.in');
      const anchors = await service.getAnchors('proj_1', 'milquufresh.in');
      expect(domains.items).toEqual([]);
      expect(links.items).toEqual([]);
      expect(anchors.items).toEqual([]);
      expect(dataforseo.getReferringDomains).not.toHaveBeenCalled();
      expect(dataforseo.getBacklinks).not.toHaveBeenCalled();
      expect(dataforseo.getAnchors).not.toHaveBeenCalled();
    });

    it('returns referring domains list when forceRefresh is true', async () => {
      const res = await service.getReferringDomains('proj_1', 'milquufresh.in', { forceRefresh: true });
      expect(res.items).toHaveLength(1);
      expect(res.items[0].domain).toBe('dairyreview.com');
      expect(res.items[0].rank).toBe(410);
    });

    it('returns detailed backlinks list when forceRefresh is true', async () => {
      const res = await service.getBacklinksList('proj_1', 'milquufresh.in', { forceRefresh: true });
      expect(res.items).toHaveLength(1);
      expect(res.items[0].urlFrom).toBe('https://dairyreview.com/post');
      expect(res.items[0].anchor).toBe('Pure A2 Milk');
      expect(res.items[0].dofollow).toBe(true);
    });

    it('returns anchor text analysis when forceRefresh is true', async () => {
      const res = await service.getAnchors('proj_1', 'milquufresh.in', { forceRefresh: true });
      expect(res.items).toHaveLength(1);
      expect(res.items[0].anchor).toBe('Pure A2 Milk');
      expect(res.items[0].backlinks).toBe(85);
      expect(res.items[0].referringDomains).toBe(12);
    });
  });

  describe('getCompetitorLinkGap', () => {
    it('computes competitor link gap excluding domains that already link to own site and ranks multi-competitor overlaps first', async () => {
      prisma.backlinkDomainSnapshot.findMany.mockResolvedValueOnce([
        {
          domain: 'milquufresh.in',
          targetKind: 'OWN',
          checkedAt: new Date(),
          referringDomains: 1,
          topReferringDomains: [{ domain: 'already-links-to-us.com', rank: 500, backlinks: 3, dofollowBacklinks: 3 }],
          backlinksList: [],
        },
        {
          domain: 'countrydelight.in',
          targetKind: 'COMPETITOR',
          checkedAt: new Date(),
          referringDomains: 3,
          topReferringDomains: [
            { domain: 'already-links-to-us.com', rank: 500, backlinks: 2, dofollowBacklinks: 2 },
            { domain: 'punefoodie.com', rank: 620, backlinks: 4, dofollowBacklinks: 4 },
            { domain: 'indianstartupnews.com', rank: 480, backlinks: 1, dofollowBacklinks: 1 },
          ],
          backlinksList: [
            {
              urlFrom: 'https://punefoodie.com/best-a2-milk-pune',
              urlTo: 'https://countrydelight.in/',
              domainFrom: 'punefoodie.com',
              anchor: 'Best Milk Delivery',
              dofollow: true,
              domainFromRank: 620,
            },
          ],
        },
        {
          domain: 'akshayakalpa.org',
          targetKind: 'COMPETITOR',
          checkedAt: new Date(),
          referringDomains: 1,
          topReferringDomains: [
            { domain: 'punefoodie.com', rank: 620, backlinks: 2, dofollowBacklinks: 2 },
          ],
          backlinksList: [
            {
              urlFrom: 'https://punefoodie.com/best-a2-milk-pune',
              urlTo: 'https://akshayakalpa.org/',
              domainFrom: 'punefoodie.com',
              anchor: 'Organic Milk',
              dofollow: true,
              domainFromRank: 620,
            },
          ],
        },
      ]);

      prisma.backlink.findMany.mockResolvedValueOnce([
        {
          targetKind: 'COMPETITOR',
          targetHost: 'countrydelight.in',
          targetUrl: 'https://countrydelight.in/pune',
          status: 'VERIFIED',
          followState: 'FOLLOWED',
          anchorText: 'Country Delight Pune',
          firstObservedAt: new Date('2026-10-01T00:00:00Z'),
          source: {
            id: 'src_verified_1',
            sourceUrl: 'https://organicliving.in/top-dairy-brands',
            status: 'READ',
            discovery: 'PROJECT_CRAWL',
          },
        },
      ]);

      const gap = await service.getCompetitorLinkGap('proj_1');
      expect(gap.ownDomain).toBe('milquufresh.in');
      expect(gap.totalGapDomains).toBe(3); // punefoodie.com, organicliving.in, indianstartupnews.com
      expect(gap.multiCompetitorOverlapCount).toBe(1); // punefoodie.com links to 2 competitors
      expect(gap.verifiedGapSourcesCount).toBe(1); // organicliving.in is VERIFIED by Reigel

      // punefoodie.com should be #1 because it links to 2 competitors
      expect(gap.items[0].referringDomain).toBe('punefoodie.com');
      expect(gap.items[0].competitorOverlapCount).toBe(2);
      expect(gap.items[0].sampleSourceUrl).toBe('https://punefoodie.com/best-a2-milk-pune');

      // already-links-to-us.com must be excluded
      expect(gap.items.find((i) => i.referringDomain === 'already-links-to-us.com')).toBeUndefined();
    });
  });
});
