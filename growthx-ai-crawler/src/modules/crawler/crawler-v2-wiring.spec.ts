import { CrawlerService } from './crawler.service';
import { Logger } from '@nestjs/common';

/**
 * The columns the dashboard reads must actually be written by the crawler that
 * runs in production.
 *
 * This is not a hypothetical. The v2 pipeline was built and tested as its own
 * engine while `CrawlerService` — the service BullMQ actually drives — still
 * wrote none of the new columns. Shipping that combination would have deployed
 * a UI reading `indexability` against rows where it is always the 'UNKNOWN'
 * default: every page in every audit would have read "Unknown", which is worse
 * than the wrong answer it replaced. These tests pin the wiring.
 */
function makeService(overrides: Record<string, any> = {}): { service: CrawlerService; upserts: any[]; issues: any[] } {
  const upserts: any[] = [];
  const issues: any[] = [];

  const prisma: any = {
    page: {
      upsert: jest.fn(async (args: any) => {
        upserts.push(args);
        return { id: 'page1' };
      }),
    },
    crawlJob: { update: jest.fn(async () => ({ pagesCrawled: 1 })) },
    issue: { findFirst: jest.fn(async () => null), create: jest.fn(async (args: any) => issues.push(args.data)) },
    image: { deleteMany: jest.fn(async () => ({})), createMany: jest.fn(async () => ({})) },
    schema: { deleteMany: jest.fn(async () => ({})), createMany: jest.fn(async () => ({})) },
    link: { deleteMany: jest.fn(async () => ({})), createMany: jest.fn(async () => ({})) },
    internalLinkEdge: { deleteMany: jest.fn(async () => ({})), createMany: jest.fn(async () => ({})) },
    internalGraph: { create: jest.fn(async () => ({})) },
    siteSocialLink: { upsert: jest.fn(async () => ({})) },
  };

  prisma.$transaction = jest.fn(async (fn: any) => fn(prisma));

  const empty = {
    title: undefined,
    metaDescription: undefined,
    canonicalUrl: undefined,
    robotsMeta: undefined,
    h1: [],
    h2: [],
    h3: [],
    openGraph: {},
    twitterCards: {},
    jsonLd: [],
    microdataTypes: [],
    rawStructuredDataCount: 0,
  };

  const deps: Record<string, any> = {
    prisma,
    storage: { saveSnapshot: jest.fn(async () => 'snapshot-url') },
    queue: { getRedisClient: () => null, pageFetchQueue: null },
    robots: { isUrlAllowed: jest.fn(async () => true) },
    sitemap: {},
    fetcher: {},
    fetchSvc: {},
    discovery: { isAllowed: jest.fn(() => ({ allowed: true, evidence: 'no rule matched' })) },
    metrics: { pagesCrawledTotal: { inc: jest.fn() } },
    htmlExtractor: { extract: jest.fn(() => ({ ...empty })) },
    imageAnalyzer: { analyzeImages: jest.fn(() => []) },
    linkAnalyzer: {
      analyzeLinks: jest.fn(() => ({ internalLinks: [], externalLinks: [], brokenAnchors: [], nofollowLinks: [], internalCount: 0, externalCount: 0, totalCount: 0 })),
    },
    schemaValidator: { validateSchemas: jest.fn(() => []) },
    contentAnalyzer: { analyzeContent: jest.fn(() => ({ wordCount: 0, readingTimeMin: 0, contentHash: 'h', simHash: '' })) },
    performanceService: { fetchPageSpeedMetrics: jest.fn(async () => undefined) },
    issueEngine: { evaluateAndPersistIssues: jest.fn(async () => []) },
    graphService: {},
    crawlerGateway: { broadcastProgress: jest.fn() },
    inventory: {
      record: jest.fn(async () => ({ added: 0, merged: 0, invalid: 0 })),
      markQueued: jest.fn(async () => undefined),
      markCrawled: jest.fn(async () => undefined),
      markExcluded: jest.fn(async () => undefined),
      metrics: jest.fn(async () => null),
    },
    ...overrides,
  };

  const service = new CrawlerService(
    deps.prisma, deps.storage, deps.queue, deps.robots, deps.sitemap, deps.fetcher,
    deps.fetchSvc, deps.discovery, deps.metrics, deps.htmlExtractor, deps.imageAnalyzer,
    deps.linkAnalyzer, deps.schemaValidator, deps.contentAnalyzer, deps.performanceService,
    deps.issueEngine, deps.graphService, deps.crawlerGateway, deps.inventory,
  );
  return { service, upserts, issues };
}

function outcome(over: Record<string, any> = {}) {
  return {
    url: 'https://example.com/',
    finalUrl: 'https://example.com/',
    statusCode: 200,
    statusChain: [{ url: 'https://example.com/', status: 200 }],
    headers: {},
    contentType: 'text/html',
    rawHtml: '<html><body><div id="root"></div></body></html>',
    html: '<html><body><h1>Real</h1></body></html>',
    jsRequired: false,
    escalationReasons: [],
    blockedSuspected: false,
    totalMs: 12,
    tier: 'static',
    ...over,
  };
}

const payload = { jobId: 'job1', websiteId: 'w1', targetUrl: 'https://example.com/', depth: 0, maxDepth: 3 } as any;

describe('CrawlerService writes the v2 columns', () => {
  it('records a computed indexability, not the UNKNOWN default', async () => {
    const { service, upserts } = makeService({ fetchSvc: { fetch: jest.fn(async () => outcome()) } });

    await service.processPageFetch(payload);

    expect(upserts).toHaveLength(1);
    expect(upserts[0].create.indexability).toBe('INDEXABLE');
    expect(upserts[0].create.indexabilityReason).toEqual([]);
    expect(upserts[0].update.indexability).toBe('INDEXABLE');
  });

  it('records jsRequired and keeps the rendered HTML only when it differs', async () => {
    const { service, upserts } = makeService({
      fetchSvc: { fetch: jest.fn(async () => outcome({ jsRequired: true, tier: 'rendered', renderedHtml: '<html><body><h1>Rendered</h1></body></html>' })) },
    });

    await service.processPageFetch(payload);

    expect(upserts[0].create.jsRequired).toBe(true);
    expect(upserts[0].create.renderedHtml).toContain('Rendered');
    expect(upserts[0].create.rawHtml).toContain('id="root"');
  });

  it('does not store a second copy of the same bytes when nothing was rendered', async () => {
    const { service, upserts } = makeService({ fetchSvc: { fetch: jest.fn(async () => outcome()) } });

    await service.processPageFetch(payload);

    expect(upserts[0].create.jsRequired).toBe(false);
    expect(upserts[0].create.renderedHtml).toBeNull();
  });

  it('offloads inner-page HTML out of Postgres to gzipped snapshot storage by default, and retains DB HTML if snapshot storage fails', async () => {
    const innerPayload = {
      jobId: 'job1',
      websiteId: 'w1',
      targetUrl: 'https://example.com/blog/guide',
      depth: 1,
      maxDepth: 3,
    } as any;
    const saveSnapshot = jest.fn(async () => 'file:///app/storage/snapshots/job1_inner.html.gz');
    const { service, upserts } = makeService({
      storage: { saveSnapshot },
      fetchSvc: {
        fetch: jest.fn(async () =>
          outcome({
            url: 'https://example.com/blog/guide',
            finalUrl: 'https://example.com/blog/guide',
            jsRequired: true,
            tier: 'rendered',
            renderedHtml: '<html><body><h1>Inner Guide</h1></body></html>',
          }),
        ),
      },
    });

    await service.processPageFetch(innerPayload);

    expect(saveSnapshot).toHaveBeenCalledWith('job1', expect.any(String), expect.any(String), 'html.gz');
    expect(upserts[0].create.htmlSnapshotUrl).toBe('file:///app/storage/snapshots/job1_inner.html.gz');
    expect(upserts[0].create.rawHtml).toBeNull();
    expect(upserts[0].create.renderedHtml).toBeNull();

    // If snapshot storage fails, fall back to storing capped HTML in DB so content is not lost
    const failedSnapshot = jest.fn(async () => 'error://storage-failure/job1.html.gz');
    const fallback = makeService({
      storage: { saveSnapshot: failedSnapshot },
      fetchSvc: {
        fetch: jest.fn(async () =>
          outcome({
            url: 'https://example.com/blog/guide',
            finalUrl: 'https://example.com/blog/guide',
          }),
        ),
      },
    });
    await fallback.service.processPageFetch(innerPayload);
    expect(fallback.upserts[0].create.rawHtml).toContain('id="root"');
  });

  it('offloads homepage HTML too when STORE_HTML_IN_DB=false', async () => {
    const prev = process.env.STORE_HTML_IN_DB;
    process.env.STORE_HTML_IN_DB = 'false';
    try {
      const { service, upserts } = makeService({
        fetchSvc: { fetch: jest.fn(async () => outcome()) },
      });
      await service.processPageFetch(payload);
      expect(upserts[0].create.rawHtml).toBeNull();
      expect(upserts[0].create.renderedHtml).toBeNull();
    } finally {
      if (prev === undefined) delete process.env.STORE_HTML_IN_DB;
      else process.env.STORE_HTML_IN_DB = prev;
    }
  });

  it('persists ETag/Last-Modified and reuses prior page analysis on HTTP 304 Not Modified delta re-crawl (Optimization #2)', async () => {
    const previousIncrementalSetting = process.env.ENABLE_INCREMENTAL_CRAWL;
    process.env.ENABLE_INCREMENTAL_CRAWL = 'true';
    const htmlExtractor = { extract: jest.fn(() => ({ title: undefined, h1: [], h2: [], h3: [], metaDescription: undefined, canonicalUrl: undefined, robotsMeta: undefined, openGraph: {}, twitterCards: {}, jsonLd: [], microdataTypes: [], rawStructuredDataCount: 0 })) };
    const issueEngine = { evaluateAndPersistIssues: jest.fn() };
    const saveSnapshot = jest.fn();
    const fetchMock = jest.fn(async () =>
      outcome({
        statusCode: 304,
        notModified: true,
        etag: '"v42"',
        lastModified: 'Mon, 23 Nov 2026 00:00:00 GMT',
        rawHtml: '',
        html: '',
      }),
    );

    const { service, upserts, issues } = makeService({
      fetchSvc: { fetch: fetchMock },
      htmlExtractor,
      issueEngine,
      storage: { saveSnapshot },
    });

    const prisma = (service as any).prisma;
    prisma.crawlJob.findFirst = jest.fn().mockResolvedValue({ id: 'prev-job-0' });
    prisma.page.findUnique = jest.fn(async ({ where }: any) => {
      if (where.crawlJobId_url?.crawlJobId === 'prev-job-0') {
        return {
          id: 'prev-page-1',
          rawHtml: '<html><nav><a href="/about">About</a></nav></html>',
          renderedHtml: '<html><nav><a href="/about">About</a></nav><main>Rendered evidence</main></html>',
          finalUrl: 'https://example.com/',
          statusCode: 200,
          contentType: 'text/html',
          schemas: [{ schemaType: 'Organization', isValid: true, validationErrors: [], rawJson: '{}' }],
          title: 'Prior Title',
          metaDescription: 'Prior description',
          canonicalUrl: 'https://example.com/',
          robotsMeta: null,
          h1: ['Prior Heading'],
          h2: [],
          h3: [],
          wordCount: 420,
          readingTimeMin: 2,
          contentHash: 'hash-unchanged',
          simHash: 'sim-1',
          pageType: 'HOME',
          jsRequired: false,
          indexability: 'INDEXABLE',
          indexabilityReason: [],
          htmlSnapshotUrl: 'file:///snapshots/prev.html.gz',
          httpEtag: '"v42"',
          httpLastModified: 'Mon, 23 Nov 2026 00:00:00 GMT',
          links: [],
          issues: [
            {
              issueType: 'MISSING_SCHEMA',
              severity: 'MEDIUM',
              affectedUrl: 'https://example.com/',
              description: 'No structured data',
              recommendation: 'Add JSON-LD',
              category: 'STRUCTURED_DATA',
              confidence: 'CONFIRMED',
              dedupKey: 'k1',
              fingerprint: 'fp1',
              projectId: 'p1',
            },
          ],
        };
      }
      return null;
    });

    await service.processPageFetch(payload);

    // Fetch was called with prior conditional validators
    expect(fetchMock).toHaveBeenCalledWith(
      'https://example.com/',
      expect.objectContaining({
        conditional: { etag: '"v42"', lastModified: 'Mon, 23 Nov 2026 00:00:00 GMT' },
      }),
    );
    // Expensive HTML extraction, snapshot write, and issue engine were skipped completely
    expect(htmlExtractor.extract).not.toHaveBeenCalled();
    expect(issueEngine.evaluateAndPersistIssues).not.toHaveBeenCalled();
    expect(saveSnapshot).not.toHaveBeenCalled();

    // Prior verified page metadata and open issues were carried forward seamlessly
    expect(upserts[0].create).toMatchObject({
      title: 'Prior Title',
      wordCount: 420,
      contentHash: 'hash-unchanged',
      httpEtag: '"v42"',
      rawHtml: '<html><nav><a href="/about">About</a></nav></html>',
      renderedHtml: '<html><nav><a href="/about">About</a></nav><main>Rendered evidence</main></html>',
    });
    if (previousIncrementalSetting === undefined) delete process.env.ENABLE_INCREMENTAL_CRAWL;
    else process.env.ENABLE_INCREMENTAL_CRAWL = previousIncrementalSetting;
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ issueType: 'MISSING_SCHEMA', crawlJobId: 'job1', pageId: 'page1' });
  });

  it('records the full status chain and the blocked suspicion', async () => {
    const chain = [
      { url: 'http://example.com/', status: 301, location: 'https://example.com/' },
      { url: 'https://example.com/', status: 200 },
    ];
    const { service, upserts } = makeService({ fetchSvc: { fetch: jest.fn(async () => outcome({ statusChain: chain })) } });

    await service.processPageFetch(payload);

    expect(upserts[0].create.statusChain).toEqual(chain);
    expect(upserts[0].create.blockedSuspected).toBe(false);
  });

  it('reads indexability off the headers, never off the status code', async () => {
    const { service, upserts } = makeService({
      fetchSvc: { fetch: jest.fn(async () => outcome({ headers: { 'x-robots-tag': 'noindex' } })) },
    });

    await service.processPageFetch(payload);

    expect(upserts[0].create.indexability).toBe('NOT_INDEXABLE');
    expect(upserts[0].create.indexabilityReason[0].code).toBe('X_ROBOTS_TAG_NOINDEX');
  });

  it('stores 0 rather than inventing a status when nothing answered', async () => {
    const error = { kind: 'dns', message: 'ENOTFOUND', label: 'Hostname could not be resolved' };
    const { service, upserts } = makeService({
      fetchSvc: { fetch: jest.fn(async () => outcome({ statusCode: undefined, tier: 'failed', html: '', rawHtml: '', error })) },
    });

    await service.processPageFetch(payload);

    // 0 is not a real HTTP status, so no existing reader asking `>= 400`
    // counts our network failure as the customer's defect.
    expect(upserts[0].create.statusCode).toBe(0);
    expect(upserts[0].create.fetchErrorKind).toBe('dns');
    expect(upserts[0].create.indexability).toBe('UNKNOWN');
  });
});

describe('CrawlerService budgets rendering', () => {
  it('restores sitemap and robots metadata from the database after Redis state loss', async () => {
    const previous = process.env.CRAWL_FAIR_SCHEDULING;
    process.env.CRAWL_FAIR_SCHEDULING = 'true';
    try {
      const { service } = makeService({ fetchSvc: { fetch: jest.fn(async () => outcome()) } });
      const snapshot = { sitemapUrls: [payload.targetUrl], robots: { groups: [], sitemaps: [] }, sitemapFindings: [] };
      (service as any).prisma.crawlJob.findUnique = jest.fn(async ({ select }: any) => select?.status
        ? { status: 'RUNNING' } : { qualityDiagnostics: { crawlStateSnapshot: snapshot } });
      await service.processPageFetch(payload);
      expect((service as any).state.jobSitemapUrls.get(payload.jobId).has(payload.targetUrl)).toBe(true);
      expect((service as any).state.jobRobots.get(payload.jobId)).toEqual(snapshot.robots);
    } finally {
      if (previous === undefined) delete process.env.CRAWL_FAIR_SCHEDULING;
      else process.env.CRAWL_FAIR_SCHEDULING = previous;
    }
  });
  it('resumes an interrupted claim only for the same BullMQ task', async () => {
    const fetch = jest.fn(async () => outcome());
    const { service, upserts } = makeService({ fetchSvc: { fetch } });
    (service as any).prisma.crawlFrontier = { findFirst: jest.fn(async () => ({ state: 'PENDING' })) };
    await (service as any).state.markUrlVisited(payload.jobId, payload.targetUrl, undefined, 'interrupted');
    await service.processPageFetch({ ...payload, taskId: 'another-task', resumeAttempt: true });
    expect(fetch).not.toHaveBeenCalled();
    await service.processPageFetch({ ...payload, taskId: 'interrupted', resumeAttempt: true });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(upserts).toHaveLength(1);
  });
  it('allows required renders after 100 pages when full rendering is enabled', async () => {
    const previous = process.env.CRAWL_RENDER_ALL_PAGES;
    process.env.CRAWL_RENDER_ALL_PAGES = 'true';
    try {
      const fetch = jest.fn(async () => outcome({ tier: 'rendered', renderedHtml: '<h1>Complete</h1>' }));
      const { service } = makeService({ fetchSvc: { fetch } });
      (service as any).state.jobRendersUsed.set(payload.jobId, 600);
      await service.processPageFetch(payload);
      expect(fetch).toHaveBeenCalledWith(payload.targetUrl, expect.objectContaining({ renderAllowed: true, forceRender: true }));
    } finally {
      if (previous === undefined) delete process.env.CRAWL_RENDER_ALL_PAGES;
      else process.env.CRAWL_RENDER_ALL_PAGES = previous;
    }
  });

  it('retries unavailable rendering without storing a shell or settling the page', async () => {
    const previous = process.env.CRAWL_RENDER_ALL_PAGES;
    process.env.CRAWL_RENDER_ALL_PAGES = 'true';
    try {
      const { service, upserts } = makeService({ fetchSvc: { fetch: jest.fn(async () => outcome({ renderUnavailable: true })) } });
      const settle = jest.spyOn(service as any, 'settlePageFetchTask');
      await expect(service.processPageFetch(payload)).rejects.toThrow('Required browser rendering');
      expect(upserts).toHaveLength(0);
      expect(settle).not.toHaveBeenCalled();
      expect(await (service as any).state.isUrlClaimed(payload.jobId, payload.targetUrl)).toBe(false);
    } finally {
      if (previous === undefined) delete process.env.CRAWL_RENDER_ALL_PAGES;
      else process.env.CRAWL_RENDER_ALL_PAGES = previous;
    }
  });
  it('allows rendering while the budget holds', async () => {
    const fetch = jest.fn(async (_url: string, _opts?: unknown) => outcome());
    const { service } = makeService({ fetchSvc: { fetch } });

    await service.processPageFetch(payload);

    expect(fetch).toHaveBeenCalledWith('https://example.com/', expect.objectContaining({ renderAllowed: true }));
  });

  it('stops offering the render tier once the budget is spent', async () => {
    const previous = process.env.CRAWL_MAX_RENDERED_PAGES;
    process.env.CRAWL_MAX_RENDERED_PAGES = '1';
    try {
      const fetch = jest.fn(async (_url: string, _opts?: unknown) =>
        outcome({ tier: (await (_opts as any).beforeRender()) ? 'rendered' : 'static', jsRequired: true, renderedHtml: '<html><body><h1>R</h1></body></html>' }),
      );
      const { service } = makeService({ fetchSvc: { fetch } });

      await service.processPageFetch(payload);
      await service.processPageFetch({ ...payload, targetUrl: 'https://example.com/second' });

      expect(fetch.mock.calls[0][1]).toEqual(expect.objectContaining({ renderAllowed: true, beforeRender: expect.any(Function) }));
      // The budget was spent by the first page, so the second is fetched but
      // not rendered - still assessed, and honest about being partial.
      await expect((fetch.mock.calls[1][1] as any).beforeRender()).resolves.toBe(false);
    } finally {
      if (previous === undefined) delete process.env.CRAWL_MAX_RENDERED_PAGES;
      else process.env.CRAWL_MAX_RENDERED_PAGES = previous;
    }
  });

  it('lets a crawl ask for fewer renders than the deployment allows', async () => {
    const fetch = jest.fn(async (_url: string, _opts?: unknown) =>
      outcome({ tier: (await (_opts as any).beforeRender()) ? 'rendered' : 'static', jsRequired: true, renderedHtml: '<html><body><h1>R</h1></body></html>' }),
    );
    const { service } = makeService({ fetchSvc: { fetch } });

    await service.processPageFetch({ ...payload, renderBudget: 1 });
    await service.processPageFetch({ ...payload, renderBudget: 1, targetUrl: 'https://example.com/second' });

    expect(fetch.mock.calls[0][1]).toEqual(expect.objectContaining({ renderAllowed: true, beforeRender: expect.any(Function) }));
    await expect((fetch.mock.calls[1][1] as any).beforeRender()).resolves.toBe(false);
  });

  it('never lets a crawl ask for more renders than the deployment allows', async () => {
    const previous = process.env.CRAWL_MAX_RENDERED_PAGES;
    process.env.CRAWL_MAX_RENDERED_PAGES = '1';
    try {
      const fetch = jest.fn(async (_url: string, _opts?: unknown) =>
        outcome({ tier: (await (_opts as any).beforeRender()) ? 'rendered' : 'static', jsRequired: true, renderedHtml: '<html><body><h1>R</h1></body></html>' }),
      );
      const { service } = makeService({ fetchSvc: { fetch } });

      await service.processPageFetch({ ...payload, renderBudget: 10 });
      await service.processPageFetch({ ...payload, renderBudget: 10, targetUrl: 'https://example.com/second' });

      await expect((fetch.mock.calls[1][1] as any).beforeRender()).resolves.toBe(false);
    } finally {
      if (previous === undefined) delete process.env.CRAWL_MAX_RENDERED_PAGES;
      else process.env.CRAWL_MAX_RENDERED_PAGES = previous;
    }
  });
});

describe('CrawlerService is polite to the site it reads', () => {
  it('waits the crawl\'s delay for that site before each fetch', async () => {
    const order: string[] = [];
    const fetch = jest.fn(async () => {
      order.push('fetch');
      return outcome();
    });
    const { service } = makeService({ fetchSvc: { fetch } });
    const wait = jest.fn(async () => {
      order.push('wait');
    });
    (service as any).pacer = { wait };

    await service.processPageFetch({ ...payload, domain: 'fortuneexicom.com', rateLimitDelayMs: 1000 });

    expect(wait).toHaveBeenCalledWith('fortuneexicom.com', 1000);
    expect(order).toEqual(['wait', 'fetch']);
  });
});

describe('CrawlerService honours a crawl time budget', () => {
  function withStats(service: CrawlerService) {
    (service as any).state.jobStats.set('job1', {
      urlsDiscovered: 0,
      urlsSkipped: 0,
      robotsBlocked: 0,
      internalLinksFound: 0,
      crawlStatus: 'COMPLETED',
    });
    return (service as any).state.jobStats.get('job1');
  }

  it('fetches as normal before the deadline', async () => {
    const fetch = jest.fn(async () => outcome());
    const { service, upserts } = makeService({ fetchSvc: { fetch } });
    const stats = withStats(service);

    await service.processPageFetch({ ...payload, deadlineAt: Date.now() + 60_000 });

    expect(fetch).toHaveBeenCalled();
    expect(upserts).toHaveLength(1);
    expect(stats.crawlStatus).toBe('COMPLETED');
  });

  it('skips the fetch once the deadline has passed, and says the crawl was capped', async () => {
    const fetch = jest.fn(async () => outcome());
    const markExcluded = jest.fn(async () => undefined);
    const { service, upserts } = makeService({
      fetchSvc: { fetch },
      inventory: {
        record: jest.fn(async () => ({ added: 0, merged: 0, invalid: 0 })),
        markQueued: jest.fn(async () => undefined),
        markCrawled: jest.fn(async () => undefined),
        markExcluded,
        metrics: jest.fn(async () => null),
      },
    });
    const stats = withStats(service);

    await service.processPageFetch({ ...payload, deadlineAt: Date.now() - 1 });

    expect(fetch).not.toHaveBeenCalled();
    expect(upserts).toHaveLength(0);
    expect(markExcluded).toHaveBeenCalledWith('job1', 'https://example.com/', 'crawl_budget_exceeded');
    expect(stats.crawlStatus).toBe('LIMIT_REACHED');
    expect(stats.urlsSkipped).toBe(1);
  });

  it('does not count a skipped URL as a page read, so it does not use up the page limit', async () => {
    const fetch = jest.fn(async () => outcome());
    const { service } = makeService({ fetchSvc: { fetch } });
    withStats(service);

    await service.processPageFetch({ ...payload, deadlineAt: Date.now() - 1 });

    expect((service as any).state.localVisited.get('job1')?.size ?? 0).toBe(0);
  });

  it('still records a duplicate as a duplicate after the deadline', async () => {
    const fetch = jest.fn(async () => outcome());
    const markExcluded = jest.fn(async () => undefined);
    const { service } = makeService({
      fetchSvc: { fetch },
      inventory: {
        record: jest.fn(async () => ({ added: 0, merged: 0, invalid: 0 })),
        markQueued: jest.fn(async () => undefined),
        markCrawled: jest.fn(async () => undefined),
        markExcluded,
        metrics: jest.fn(async () => null),
      },
    });
    const stats = withStats(service);

    await service.processPageFetch(payload);
    await service.processPageFetch({ ...payload, deadlineAt: Date.now() - 1 });

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(markExcluded).toHaveBeenLastCalledWith('job1', 'https://example.com/', 'duplicate');
    expect(stats.crawlStatus).toBe('COMPLETED');
  });

  it('hands the deadline and render budget on to the pages it finds', async () => {
    const bulkAddPageFetchTasks = jest.fn(async () => undefined);
    const { service } = makeService({
      queue: { getRedisClient: () => null, pageFetchQueue: {}, bulkAddPageFetchTasks },
    });
    const deadlineAt = Date.now() + 60_000;

    await (service as any).discoverInternalLinksAndEnqueue(
      { ...payload, domain: 'example.com', rateLimitDelayMs: 0, deadlineAt, renderBudget: 5 },
      [{ targetUrl: 'https://example.com/about' }],
      'page1',
    );

    expect(bulkAddPageFetchTasks).toHaveBeenCalledTimes(1);
    const [children] = bulkAddPageFetchTasks.mock.calls[0] as unknown as [any[]];
    expect(children).toHaveLength(1);
    expect(children[0].deadlineAt).toBe(deadlineAt);
    expect(children[0].renderBudget).toBe(5);
  });
});

describe('CrawlerService suppresses the issue cascade', () => {
  it('raises one finding for an unreachable page and runs no content rules', async () => {
    const evaluateAndPersistIssues = jest.fn(async () => []);
    const error = { kind: 'dns', message: 'ENOTFOUND', label: 'Hostname could not be resolved' };
    const { service, issues } = makeService({
      fetchSvc: { fetch: jest.fn(async () => outcome({ statusCode: undefined, tier: 'failed', html: '', rawHtml: '', error })) },
      issueEngine: { evaluateAndPersistIssues },
    });

    await service.processPageFetch(payload);

    expect(evaluateAndPersistIssues).not.toHaveBeenCalled();
    expect(issues).toHaveLength(1);
    expect(issues[0].issueType).toBe('FETCH_FAILED');
    expect(issues[0].evidence).toContain('dns');
    expect(issues[0].explanation).toContain('nothing about this page could be assessed');
    expect(issues[0].explanation).toContain('not verified Googlebot');
  });

  it('raises one finding for a suspected block and runs no content rules', async () => {
    const evaluateAndPersistIssues = jest.fn(async () => []);
    const { service, issues } = makeService({
      fetchSvc: {
        fetch: jest.fn(async () => outcome({ statusCode: 403, blockedSuspected: true, blockedEvidence: 'HTTP 403, server=cloudfront' })),
      },
      issueEngine: { evaluateAndPersistIssues },
    });

    await service.processPageFetch(payload);

    expect(evaluateAndPersistIssues).not.toHaveBeenCalled();
    expect(issues).toHaveLength(1);
    expect(issues[0].issueType).toBe('FETCH_BLOCKED_SUSPECTED');
    expect(issues[0].evidence).toContain('cloudfront');
  });

  it('still runs the content rules for a page it could read', async () => {
    const evaluateAndPersistIssues = jest.fn(async () => []);
    const { service } = makeService({
      fetchSvc: { fetch: jest.fn(async () => outcome()) },
      issueEngine: { evaluateAndPersistIssues },
    });

    await service.processPageFetch(payload);

    expect(evaluateAndPersistIssues).toHaveBeenCalled();
  });
});

describe('CrawlerService split static/render queue handoff', () => {
  const prevSplit = process.env.CRAWL_SPLIT_RENDER_QUEUE;
  afterEach(() => {
    if (prevSplit === undefined) delete process.env.CRAWL_SPLIT_RENDER_QUEUE;
    else process.env.CRAWL_SPLIT_RENDER_QUEUE = prevSplit;
  });

  it('hands off JS-heavy pages from page-fetch to page-render without settling or saving an empty shell, then renders on renderLane', async () => {
    process.env.CRAWL_SPLIT_RENDER_QUEUE = 'true';
    const handedOff: any[] = [];
    const settlePageFetchTask = jest.fn(async () => ({ remaining: 1, alreadySettled: false }));
    const handoffToPageRender = jest.fn(async (p: any) => {
      handedOff.push(p);
      return true;
    });
    const fetch = jest
      .fn()
      // Pass 1 (static page-fetch worker): returns SPA shell with needsRender=true
      .mockResolvedValueOnce(
        outcome({
          url: 'https://example.com/app',
          finalUrl: 'https://example.com/app',
          rawHtml: '<html><body><div id="root"></div></body></html>',
          html: '<html><body><div id="root"></div></body></html>',
          tier: 'static',
          jsRequired: false,
          needsRender: true,
        }),
      )
      // Pass 2 (dedicated page-render worker): renders full content
      .mockResolvedValueOnce(
        outcome({
          url: 'https://example.com/app',
          finalUrl: 'https://example.com/app',
          rawHtml: '<html><body><div id="root"></div></body></html>',
          renderedHtml: '<html><body><main><h1>Rendered SPA</h1></main></body></html>',
          html: '<html><body><main><h1>Rendered SPA</h1></main></body></html>',
          tier: 'rendered',
          jsRequired: true,
          needsRender: false,
        }),
      );

    const { service, upserts } = makeService({
      fetchSvc: { fetch },
      queue: {
        getRedisClient: () => null,
        pageFetchQueue: {},
        pageRenderQueue: {},
        handoffToPageRender,
        settlePageFetchTask,
      },
    });

    const spaPayload = { ...payload, targetUrl: 'https://example.com/app', taskId: 'task-spa-1' };
    await service.processPageFetch(spaPayload);

    // Static lane must fetch with renderAllowed=false, hand off to page-render,
    // NOT settle the pending task, and NOT persist the unrendered empty shell.
    expect(fetch).toHaveBeenNthCalledWith(1, 'https://example.com/app', expect.objectContaining({ renderAllowed: false }));
    expect(handoffToPageRender).toHaveBeenCalledTimes(1);
    expect(settlePageFetchTask).not.toHaveBeenCalled();
    expect(upserts).toHaveLength(0);

    // Dedicated render lane picks up the handed-off task and renders + saves + settles it.
    await service.processPageFetch({ ...handedOff[0], renderLane: true });
    expect(fetch).toHaveBeenNthCalledWith(2, 'https://example.com/app', expect.objectContaining({ renderAllowed: true, forceRender: true }));
    expect(upserts).toHaveLength(1);
    expect(upserts[0].create.jsRequired).toBe(true);
    expect(settlePageFetchTask).toHaveBeenCalledTimes(1);
  });

  it('bypasses HTTP 304 delta carry-forward for jsRequired SPA pages so dynamic API/JS updates are never stale', async () => {
    const fetchMock = jest.fn(async () =>
      outcome({
        url: 'https://example.com/products',
        finalUrl: 'https://example.com/products',
        tier: 'rendered',
        jsRequired: true,
        renderedHtml: '<html><body><h1>Fresh Products</h1></body></html>',
        html: '<html><body><h1>Fresh Products</h1></body></html>',
      }),
    );

    const { service } = makeService({ fetchSvc: { fetch: fetchMock } });
    const prisma = (service as any).prisma;
    prisma.crawlJob.findFirst = jest.fn().mockResolvedValue({ id: 'prev-job-spa' });
    prisma.page.findUnique = jest.fn(async ({ where }: any) => {
      if (where.crawlJobId_url?.crawlJobId === 'prev-job-spa') {
        return {
          id: 'prev-spa-page',
          statusCode: 200,
          jsRequired: true,
          httpEtag: '"static-shell-etag"',
          httpLastModified: 'Mon, 23 Nov 2026 00:00:00 GMT',
          links: [],
          issues: [],
        };
      }
      return null;
    });

    await service.processPageFetch({ ...payload, targetUrl: 'https://example.com/products' });

    // Must NOT pass conditional validators for a prior jsRequired page
    expect(fetchMock).toHaveBeenCalledWith('https://example.com/products', expect.objectContaining({ renderAllowed: true }));
  });

  it('attributes homepage, javascript_dom, canonical, and bundle sources accurately without fake link edges for bundle routes', async () => {
    const recordedBatches: any[] = [];
    const linkCreates: any[] = [];
    const discoverBundleRoutes = jest.fn(async () => [
      { url: 'https://example.com/hidden-offer', normalizedUrl: 'https://example.com/hidden-offer', source: 'bundle' as const },
    ]);

    const { service } = makeService({
      fetchSvc: {
        fetch: jest.fn(async () =>
          outcome({
            tier: 'rendered',
            jsRequired: true,
            escalationReasons: ['SPA_FINGERPRINT'],
            rawHtml: '<html><body><a href="/static-nav">Nav</a><script type="module" src="/assets/index-abc123.js"></script></body></html>',
            renderedHtml: '<html><body><a href="/static-nav">Nav</a><a href="/js-nav">JS Nav</a></body></html>',
            html: '<html><body><a href="/static-nav">Nav</a><a href="/js-nav">JS Nav</a></body></html>',
          }),
        ),
      },
      discovery: {
        isAllowed: jest.fn(() => ({ allowed: true, evidence: 'ok' })),
        extractLinks: jest.fn((html: string) => {
          const out: any[] = [];
          if (html.includes('/static-nav')) out.push({ normalizedUrl: 'https://example.com/static-nav' });
          if (html.includes('/js-nav')) out.push({ normalizedUrl: 'https://example.com/js-nav' });
          return out;
        }),
        discoverBundleRoutes,
      },
      htmlExtractor: {
        extract: jest.fn(() => ({
          title: 'Home',
          canonicalUrl: 'https://example.com/preferred',
          h1: ['Home'],
          h2: [],
          h3: [],
          openGraph: {},
          twitterCards: {},
          jsonLd: [],
          microdataTypes: [],
          rawStructuredDataCount: 0,
        })),
      },
      linkAnalyzer: {
        analyzeLinks: jest.fn(() => ({
          internalLinks: [
            { targetUrl: 'https://example.com/static-nav', anchorText: 'Nav', isNofollow: false },
            { targetUrl: 'https://example.com/js-nav', anchorText: 'JS Nav', isNofollow: false },
          ],
          externalLinks: [],
          brokenAnchors: [],
          nofollowLinks: [],
          internalCount: 2,
          externalCount: 0,
          totalCount: 2,
        })),
      },
      inventory: {
        record: jest.fn(async (_jobId: string, additions: any[]) => {
          recordedBatches.push(...additions);
          return { added: additions.length, merged: 0, invalid: 0 };
        }),
        markQueued: jest.fn(async () => undefined),
        markCrawled: jest.fn(async () => undefined),
        markExcluded: jest.fn(async () => undefined),
        metrics: jest.fn(async () => null),
      },
    });
    (service as any).prisma.link.createMany = jest.fn(async (args: any) => {
      linkCreates.push(...args.data);
      return {};
    });

    await service.processPageFetch(payload);

    expect(discoverBundleRoutes).toHaveBeenCalledTimes(1);
    expect(recordedBatches).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ url: 'https://example.com/static-nav', source: 'homepage' }),
        expect.objectContaining({ url: 'https://example.com/js-nav', source: 'javascript_dom' }),
        expect.objectContaining({ url: 'https://example.com/js-nav', source: 'homepage' }),
        expect.objectContaining({ url: 'https://example.com/preferred', source: 'canonical' }),
        expect.objectContaining({ url: 'https://example.com/hidden-offer', source: 'bundle' }),
      ]),
    );
    // Bundle route must NOT create a synthetic Link edge so orphan detection remains intact
    expect(linkCreates.some((l) => l.targetUrl === 'https://example.com/hidden-offer')).toBe(false);
  });

  it('persists validated structured data into prisma.schema table (D-06)', async () => {
    const schemaCreates: any[] = [];
    const base = makeService();
    (base.service as any).prisma.schema = {
      deleteMany: jest.fn(async () => ({})),
      createMany: jest.fn(async (args: any) => {
        schemaCreates.push(...args.data);
        return {};
      }),
    };
    (base.service as any).schemaValidator = {
      validateSchemas: jest.fn(() => [
        {
          schemaType: 'PRODUCT',
          isValid: true,
          errors: [],
          findings: [],
          rawJson: JSON.stringify({ '@context': 'https://schema.org', '@type': 'Product', name: 'Milk' }),
        },
      ]),
    };
    (base.service as any).fetchSvc = {
      fetch: jest.fn(async () => outcome({
        statusCode: 200,
        html: '<!doctype html><html><head><title>Product</title></head><body>Product</body></html>',
      })),
    };

    await base.service.processPageFetch(payload);

    expect(schemaCreates.length).toBeGreaterThan(0);
    expect(schemaCreates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          pageId: 'page1',
          schemaType: 'PRODUCT',
          isValid: true,
        }),
      ]),
    );
  });
});


describe('Crawler capacity regressions', () => {
  let restore: () => void;
  beforeEach(() => {
    const log = jest.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    restore = () => { log.mockRestore(); warn.mockRestore(); };
  });
  afterEach(() => restore());
  it('processes 1,500 sitemap pages without treating them as homepages or blasting PageSpeed', async () => {
    const measure = jest.fn(async () => ({}));
    const { service, upserts } = makeService({
      fetchSvc: { fetch: jest.fn(async (url: string) => outcome({ url, finalUrl: url })) },
      performanceService: { fetchPageSpeedMetrics: measure },
    });
    // Include the homepage last: its reserved sample slot must survive.
    for (let start = 0; start < 1500; start += 20) {
      await Promise.all(Array.from({ length: 20 }, (_, n) => service.processPageFetch({
        ...payload, targetUrl: `https://example.com/catalog/item-${start + n}`, depth: 0,
      })));
    }
    await service.processPageFetch(payload);
    expect(upserts).toHaveLength(1501);
    expect(upserts.slice(0, 1500).every(row => row.create.rawHtml === null)).toBe(true);
    expect(upserts[1500].create.rawHtml).toContain('root');
    expect(measure).toHaveBeenCalledTimes(6);
    expect(measure).toHaveBeenCalledWith('page1', 'https://example.com/');
  });

  it('propagates graph-write failures instead of finishing a page without its links', async () => {
    const { service } = makeService({
      fetchSvc: { fetch: jest.fn(async () => outcome()) },
      linkAnalyzer: { analyzeLinks: jest.fn(() => ({ internalLinks: [
        { targetUrl: 'https://example.com/contact', anchorText: 'Contact' },
      ], externalLinks: [] })) },
    });
    (service as any).prisma.link.createMany.mockRejectedValue(new Error('database unavailable'));
    await expect(service.processPageFetch(payload)).rejects.toThrow('database unavailable');
    expect((service as any).inventory.markCrawled).not.toHaveBeenCalled();
  });
  it('replaces extracted images and schemas when a page retries after a graph-write failure', async () => {
    let images: any[] = [];
    let schemas: any[] = [];
    const { service } = makeService({
      fetchSvc: { fetch: jest.fn(async () => outcome()) },
      imageAnalyzer: { analyzeImages: jest.fn(() => [
        { imageUrl: 'https://example.com/logo.png', altText: 'Business logo', isLazy: false },
      ]) },
      schemaValidator: { validateSchemas: jest.fn(() => [
        { schemaType: 'ORGANIZATION', isValid: true, errors: [], rawJson: '{}' },
      ]) },
      linkAnalyzer: { analyzeLinks: jest.fn(() => ({ internalLinks: [
        { targetUrl: 'https://example.com/contact', anchorText: 'Contact' },
      ], externalLinks: [] })) },
    });
    const prisma = (service as any).prisma;
    prisma.image.deleteMany.mockImplementation(async () => { images = []; });
    prisma.image.createMany.mockImplementation(async ({ data }: any) => { images.push(...data); });
    prisma.schema.deleteMany.mockImplementation(async () => { schemas = []; });
    prisma.schema.createMany.mockImplementation(async ({ data }: any) => { schemas.push(...data); });
    prisma.link.createMany.mockRejectedValueOnce(new Error('temporary database error'));
    await expect(service.processPageFetch(payload)).rejects.toThrow('temporary database error');
    await service.processPageFetch({ ...payload, resumeAttempt: true });
    expect(images).toHaveLength(1);
    expect(schemas).toHaveLength(1);
    expect(prisma.$transaction).toHaveBeenCalledTimes(2);
    expect((service as any).inventory.markCrawled).toHaveBeenCalledTimes(1);
  });

  it('retains separate raw and rendered snapshots when inner-page HTML leaves PostgreSQL', async () => {
    const saveSnapshot = jest.fn(async (_job: string, _id: string, _body: string, extension: string) => `file:///snapshots/page.${extension}`);
    const { service, upserts } = makeService({
      storage: { saveSnapshot },
      fetchSvc: { fetch: jest.fn(async () => outcome({
        tier: 'rendered', jsRequired: true,
        rawHtml: '<html><body>Raw response</body></html>',
        renderedHtml: '<html><body>Rendered content</body></html>',
        html: '<html><body>Rendered content</body></html>',
      })) },
    });
    await service.processPageFetch({ ...payload, targetUrl: 'https://example.com/catalog/product', depth: 0 });
    expect(saveSnapshot).toHaveBeenCalledTimes(2);
    expect(upserts[0].create.rawHtml).toBeNull();
    expect(upserts[0].create.renderedHtml).toBeNull();
    expect(upserts[0].create.evidenceJson).toEqual(expect.objectContaining({
      rawHtmlSnapshotUrl: 'file:///snapshots/page.raw.html.gz',
      renderedHtmlSnapshotUrl: 'file:///snapshots/page.html.gz',
    }));
  });

});
