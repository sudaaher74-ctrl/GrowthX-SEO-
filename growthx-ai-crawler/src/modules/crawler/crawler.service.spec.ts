// These pipeline tests isolate monthly admission; its transaction and retry
// behavior is covered in project-monthly-budget.spec.ts and staging PostgreSQL.
jest.mock('./project-monthly-budget', () => ({
  ...jest.requireActual('./project-monthly-budget'),
  chargeProjectPage: jest.fn(async () => true),
}));
import { CrawlerService } from './crawler.service';

/**
 * Covers the parts of the crawler that decide *what gets fetched*: URL
 * normalisation, visit deduplication and depth limits.
 *
 * These are where crawl bugs actually cost money — a normalisation slip makes
 * the crawler fetch the same page many times and burn the customer's page
 * quota, and a dedup slip can loop indefinitely on a site with circular links.
 * The full analysis pipeline needs the whole Nest graph, so it is exercised
 * through its own services' specs rather than here.
 */
function makeService(overrides: Partial<Record<string, any>> = {}): CrawlerService {
  const deps = {
    prisma: {},
    storage: {},
    queue: { getRedisClient: () => null, pageFetchQueue: null },
    robots: {},
    sitemap: {},
    fetcher: {},
    fetchSvc: {},
    discovery: {},
    metrics: {},
    htmlExtractor: {},
    imageAnalyzer: {},
    linkAnalyzer: {},
    schemaValidator: {},
    contentAnalyzer: {},
    performanceService: {},
    issueEngine: {},
    graphService: {},
    crawlerGateway: {},
    inventory: {
      record: jest.fn(async () => ({ added: 0, merged: 0, invalid: 0 })),
      markQueued: jest.fn(async () => undefined),
      markCrawled: jest.fn(async () => undefined),
      markExcluded: jest.fn(async () => undefined),
      metrics: jest.fn(async () => null),
    },
    entitlements: {},
    ...overrides,
  };

  return new CrawlerService(
    deps.prisma as any,
    deps.storage as any,
    deps.queue as any,
    deps.robots as any,
    deps.sitemap as any,
    deps.fetcher as any,
    deps.fetchSvc as any,
    deps.discovery as any,
    deps.metrics as any,
    deps.htmlExtractor as any,
    deps.imageAnalyzer as any,
    deps.linkAnalyzer as any,
    deps.schemaValidator as any,
    deps.contentAnalyzer as any,
    deps.performanceService as any,
    deps.issueEngine as any,
    deps.graphService as any,
    deps.crawlerGateway as any,
    deps.inventory as any,
  );
}

describe('CrawlerService', () => {
  describe('URL normalisation', () => {
    let normalize: (url: string) => string;

    beforeEach(() => {
      const service = makeService();
      normalize = (url: string) => (service as any).state.normalizeUrl(url);
    });

    it('adds a scheme to a bare domain', () => {
      expect(normalize('example.com')).toBe('https://example.com/');
    });

    it('keeps an explicit http scheme rather than forcing https', () => {
      expect(normalize('http://example.com/page')).toBe('http://example.com/page');
    });

    // A fragment is the same document. Treating #pricing as a separate URL
    // would refetch the page once per anchor on the site.
    it('strips the fragment', () => {
      expect(normalize('https://example.com/page#pricing')).toBe('https://example.com/page');
    });

    it('drops a trailing slash so /page and /page/ are one URL', () => {
      expect(normalize('https://example.com/page/')).toBe('https://example.com/page');
    });

    it('keeps the root slash', () => {
      expect(normalize('https://example.com/')).toBe('https://example.com/');
    });

    // Query strings usually do identify a different page (?page=2), so they
    // must survive normalisation.
    it('preserves the query string', () => {
      expect(normalize('https://example.com/list?page=2')).toBe('https://example.com/list?page=2');
    });

    it('trims surrounding whitespace', () => {
      expect(normalize('  https://example.com/page  ')).toBe('https://example.com/page');
    });

    it('normalises the variants of one page to the same string', () => {
      const variants = [
        'https://example.com/page',
        'https://example.com/page/',
        'https://example.com/page#top',
        '  https://example.com/page/  ',
      ];

      expect(new Set(variants.map(normalize)).size).toBe(1);
    });
  });

  describe('visit deduplication', () => {
    // The service handles duplicate URLs (from nav links, pagination, etc) so
    // a page is fetched once per crawl, not every time a link points to it.

    it('reports a URL as unvisited the first time and visited after', async () => {
      const service = makeService();
      const mark = (url: string) => (service as any).state.markUrlVisited('job1', url);

      expect((await mark('https://example.com/a')).alreadyVisited).toBe(false);
      expect((await mark('https://example.com/a')).alreadyVisited).toBe(true);
      expect((await mark('https://example.com/a')).alreadyVisited).toBe(true);
    });

    it('tracks each URL separately', async () => {
      const service = makeService();
      const mark = (url: string) => (service as any).state.markUrlVisited('job1', url);

      expect((await mark('https://example.com/a')).alreadyVisited).toBe(false);
      expect((await mark('https://example.com/b')).alreadyVisited).toBe(false);
      expect((await mark('https://example.com/a')).alreadyVisited).toBe(true);
    });

    it('keeps separate visited sets per job', async () => {
      const service = makeService();
      const mark = (job: string, url: string) => (service as any).state.markUrlVisited(job, url);

      expect((await mark('job1', 'https://example.com/a')).alreadyVisited).toBe(false);
      expect((await mark('job2', 'https://example.com/a')).alreadyVisited).toBe(false);
      expect((await mark('job1', 'https://example.com/a')).alreadyVisited).toBe(true);
    });

    describe('with Redis', () => {
      it('uses the shared set so parallel workers do not refetch', async () => {
        const sadd = jest.fn().mockResolvedValue(1); // 1 = added, was not there
        const expire = jest.fn();
        const service = makeService({
          queue: { getRedisClient: () => ({ scard: jest.fn(), sadd, expire }), pageFetchQueue: null },
        });

        const visited = await (service as any).state.markUrlVisited('job1', 'https://example.com/a');

        expect(visited.alreadyVisited).toBe(false);
        // The member is the canonical key, not the URL as linked, so the same
        // page reached via www. or http:// claims the same slot in the set.
        expect(sadd).toHaveBeenCalledWith('job:job1:visited', 'example.com/a');
        expect(expire).toHaveBeenCalledWith('job:job1:visited', 604800); // 7-day recovery window
      });

      it('treats a URL another worker already claimed as visited', async () => {
        const sadd = jest.fn().mockResolvedValue(0); // 0 = already in set
        const expire = jest.fn();
        const service = makeService({
          queue: { getRedisClient: () => ({ scard: jest.fn(), sadd, expire }), pageFetchQueue: null },
        });

        const visited = await (service as any).state.markUrlVisited('job1', 'https://example.com/a');

        expect(visited.alreadyVisited).toBe(true);
        expect(expire).not.toHaveBeenCalled();
      });
    });
  });

  describe('link enqueueing', () => {
    function serviceWithQueue() {
      const inventory = {
        record: jest.fn(async () => ({ added: 0, merged: 0, invalid: 0 })),
        markQueued: jest.fn(async () => undefined),
        markExcluded: jest.fn(async () => undefined),
      };
      const service = makeService({
        prisma: { link: { create: jest.fn(() => Promise.resolve()) } },
        queue: { getRedisClient: () => null, pageFetchQueue: null },
        inventory,
      });
      (service as any).state.bumpJobStat = jest.fn(async () => undefined);
      (service as any).localJobQueues.set('job1', []);
      return { service: service as any, inventory };
    }

    const payload = {
      jobId: 'job1',
      websiteId: 'w1',
      domain: 'aivaenterprises.com',
      targetUrl: 'https://www.aivaenterprises.com/about',
      depth: 0,
      maxDepth: 5,
      rateLimitDelayMs: 0,
    };

    it('does not enqueue another spelling of a page this crawl already claimed', async () => {
      const { service, inventory } = serviceWithQueue();
      // The sitemap's www spelling was fetched; the page links the bare domain.
      await service.state.markUrlVisited('job1', 'https://www.aivaenterprises.com/products');

      await service.discoverInternalLinksAndEnqueue(
        payload,
        [{ targetUrl: 'https://aivaenterprises.com/products' }, { targetUrl: 'https://aivaenterprises.com/contact' }],
        'page1',
      );

      const queued = service.localJobQueues.get('job1').map((t: any) => t.targetUrl);
      expect(queued).toEqual(['https://aivaenterprises.com/contact']);
      expect(inventory.markExcluded).toHaveBeenCalledWith('job1', 'https://aivaenterprises.com/products', 'duplicate');
    });

    it('enqueues a page linked twice on one page only once', async () => {
      const { service } = serviceWithQueue();

      await service.discoverInternalLinksAndEnqueue(
        payload,
        [{ targetUrl: 'https://aivaenterprises.com/contact' }, { targetUrl: 'https://www.aivaenterprises.com/contact/' }],
        'page1',
      );

      expect(service.localJobQueues.get('job1')).toHaveLength(1);
    });
  });

  describe('depth and robots limits', () => {
    function serviceForPageFetch(overrides: Partial<Record<string, any>> = {}) {
      // Page fetches go through FetchService now; `fetchPage` keeps its name
      // here because what these tests assert is whether a fetch happened at
      // all, which is unchanged.
      const fetchPage = jest.fn();
      const service = makeService({
        robots: { isUrlAllowed: jest.fn().mockResolvedValue(true) },
        fetchSvc: { fetch: fetchPage },
        discovery: { isAllowed: jest.fn().mockReturnValue({ allowed: true, evidence: 'no rule matched' }) },
        ...overrides,
      });
      return { service, fetchPage };
    }

    it('does not fetch beyond the requested depth', async () => {
      const { service, fetchPage } = serviceForPageFetch();

      await service.processPageFetch({
        jobId: 'job1',
        websiteId: 'w1',
        targetUrl: 'https://example.com/deep',
        depth: 4,
        maxDepth: 3,
      } as any);

      expect(fetchPage).not.toHaveBeenCalled();
    });

    it('fetches a page at the depth limit', async () => {
      const { service, fetchPage } = serviceForPageFetch();
      // This test covers fetching at the boundary; analysis has its own suite.
      jest.spyOn(service as any, 'analysePage').mockImplementation(() => {
        throw new Error('analysis boundary reached');
      });
      fetchPage.mockResolvedValue({
        url: 'https://example.com/edge',
        finalUrl: 'https://example.com/edge',
        statusCode: 200,
        statusChain: [{ url: 'https://example.com/edge', status: 200 }],
        headers: {},
        contentType: 'text/html',
        rawHtml: '',
        html: '',
        jsRequired: false,
        escalationReasons: [],
        blockedSuspected: false,
        totalMs: 5,
        tier: 'static',
      });

      await expect(service.processPageFetch({
        jobId: 'job1',
        websiteId: 'w1',
        targetUrl: 'https://example.com/edge',
        depth: 3,
        maxDepth: 3,
      } as any)).rejects.toThrow('analysis boundary reached');

      expect(fetchPage).toHaveBeenCalled();
    });

    // Ignoring robots.txt would get the customer's crawler blocked, and is the
    // kind of thing an agency gets held responsible for.
    it('does not fetch a URL robots.txt disallows', async () => {
      const { service, fetchPage } = serviceForPageFetch({
        robots: { isUrlAllowed: jest.fn().mockResolvedValue(false) },
      });

      await service.processPageFetch({
        jobId: 'job1',
        websiteId: 'w1',
        targetUrl: 'https://example.com/private',
        depth: 0,
        maxDepth: 3,
      } as any);

      expect(fetchPage).not.toHaveBeenCalled();
    });

    it('does not fetch a URL already visited in this job', async () => {
      const { service, fetchPage } = serviceForPageFetch();
      await (service as any).state.markUrlVisited('job1', 'https://example.com/seen');

      await service.processPageFetch({
        jobId: 'job1',
        websiteId: 'w1',
        targetUrl: 'https://example.com/seen',
        depth: 0,
        maxDepth: 3,
      } as any);

      expect(fetchPage).not.toHaveBeenCalled();
    });

    it('checks robots before spending a fetch', async () => {
      const isUrlAllowed = jest.fn().mockResolvedValue(false);
      const { service, fetchPage } = serviceForPageFetch({ robots: { isUrlAllowed } });

      await service.processPageFetch({
        jobId: 'job1',
        websiteId: 'w1',
        targetUrl: 'https://example.com/x',
        depth: 0,
        maxDepth: 3,
      } as any);

      expect(isUrlAllowed).toHaveBeenCalled();
      expect(fetchPage).not.toHaveBeenCalled();
    });
  });

  describe('social profiles found while crawling', () => {
    const linksTo = (...urls: string[]) => urls.map((targetUrl) => ({ targetUrl }));

    function serviceWithSocialStore() {
      const upsert = jest.fn().mockResolvedValue({});
      const service = makeService({ prisma: { siteSocialLink: { upsert } } });
      return { service, upsert };
    }

    it('stores each profile the page links to, against the site being crawled', async () => {
      const { service, upsert } = serviceWithSocialStore();

      await (service as any).recorder.recordSocialLinks(
        'job1',
        linksTo('https://www.instagram.com/clientco/', 'https://www.youtube.com/@clientco'),
      );

      expect(upsert).toHaveBeenCalledTimes(2);
      const [instagram] = upsert.mock.calls[0];
      // Counted against the job, so the figure stays comparable to that
      // crawl's page total instead of accumulating over a site's whole history.
      expect(instagram.where.crawlJobId_platform_handle).toEqual({
        crawlJobId: 'job1',
        platform: 'INSTAGRAM',
        handle: '@clientco',
      });
      // The count is per page, and every page that carries the footer adds one.
      expect(instagram.update.pageCount).toEqual({ increment: 1 });
      expect(instagram.create.pageCount).toBe(1);
    });

    it('writes nothing for a page whose outbound links are not social', async () => {
      const { service, upsert } = serviceWithSocialStore();

      await (service as any).recorder.recordSocialLinks('job1', linksTo('https://partner.com/', 'https://news.site/a'));

      expect(upsert).not.toHaveBeenCalled();
    });

    it('does not fail the page when a profile cannot be stored', async () => {
      const upsert = jest.fn().mockRejectedValue(new Error('unique violation'));
      const service = makeService({ prisma: { siteSocialLink: { upsert } } });

      await expect(
        (service as any).recorder.recordSocialLinks('job1', linksTo('https://www.instagram.com/clientco/')),
      ).resolves.toBeUndefined();
    });
  });

  describe('announcing a finished crawl', () => {
    it('tells each registered listener which job finished and what it crawled', async () => {
      const service = makeService();
      const listener = jest.fn().mockResolvedValue(undefined);

      service.onCrawlCompleted(listener);
      await (service as any).announceCompletion('job1', 'w1');

      expect(listener).toHaveBeenCalledWith('job1', 'w1');
    });

    // The crawl is finished and stored by this point; follow-on work failing
    // must not un-finish it, nor stop the next listener.
    it('carries on past a listener that throws', async () => {
      const service = makeService();
      const second = jest.fn().mockResolvedValue(undefined);

      service.onCrawlCompleted(() => Promise.reject(new Error('discovery is down')));
      service.onCrawlCompleted(second);

      await expect((service as any).announceCompletion('job1', 'w1')).resolves.toBeUndefined();
      expect(second).toHaveBeenCalled();
    });
  });
});
