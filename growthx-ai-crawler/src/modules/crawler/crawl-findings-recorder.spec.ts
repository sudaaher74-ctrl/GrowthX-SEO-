import { CrawlFindingsRecorder } from './crawl-findings-recorder';

describe('CrawlFindingsRecorder.persistSiteFindings', () => {
  it('excludes WAF-blocked (403/429/blockedSuspected) pages from DUPLICATE_CONTENT_CLUSTER and SITEMAP_DEAD_URL while flagging real 200 duplicates and real 404 sitemap URLs', async () => {
    const createdIssues: any[] = [];
    const prisma: any = {
      website: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'site_1',
          url: 'https://biancahome.com',
          domain: 'biancahome.com',
          projectId: 'proj_1',
        }),
      },
      page: {
        findMany: jest.fn().mockResolvedValue([
          // Identical WAF 403 challenge pages in sitemap — must NOT become duplicate cluster or dead sitemap URLs
          { url: 'https://biancahome.com/products/a', statusCode: 403, blockedSuspected: true, contentHash: 'waf-hash', fetchErrorKind: null },
          { url: 'https://biancahome.com/products/b', statusCode: 403, blockedSuspected: true, contentHash: 'waf-hash', fetchErrorKind: null },
          { url: 'https://biancahome.com/products/c', statusCode: 429, blockedSuspected: false, contentHash: 'waf-hash', fetchErrorKind: null },
          // Soft-200 challenge pages — must NOT become duplicate cluster
          { url: 'https://biancahome.com/products/d', statusCode: 200, blockedSuspected: true, contentHash: 'soft-waf', fetchErrorKind: null },
          { url: 'https://biancahome.com/products/e', statusCode: 200, blockedSuspected: true, contentHash: 'soft-waf', fetchErrorKind: null },
          // Genuine duplicate 200 pages — MUST trigger DUPLICATE_CONTENT_CLUSTER
          { url: 'https://biancahome.com/bedsheets', statusCode: 200, blockedSuspected: false, contentHash: 'real-dup', fetchErrorKind: null },
          { url: 'https://biancahome.com/bedsheets?sort=price', statusCode: 200, blockedSuspected: false, contentHash: 'real-dup', fetchErrorKind: null },
          // Genuine 404 sitemap URL — MUST trigger SITEMAP_DEAD_URL
          { url: 'https://biancahome.com/removed-collection', statusCode: 404, blockedSuspected: false, contentHash: 'not-found', fetchErrorKind: null },
        ]),
      },
      issue: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn(async ({ data }: any) => {
          createdIssues.push(data);
          return { id: `iss_${createdIssues.length}` };
        }),
      },
      crawlJob: {
        update: jest.fn().mockResolvedValue({}),
      },
    };

    const state: any = {
      loadCrawlState: jest.fn().mockResolvedValue({
        sitemapUrls: new Set([
          'https://biancahome.com/products/a',
          'https://biancahome.com/products/b',
          'https://biancahome.com/products/c',
          'https://biancahome.com/removed-collection',
        ]),
        sitemapFindings: [],
      }),
    };

    const recorder = new CrawlFindingsRecorder(prisma, state);
    await recorder.persistSiteFindings('job_1', 'site_1');

    const dupFindings = createdIssues.filter((i) => i.issueType === 'DUPLICATE_CONTENT');
    expect(dupFindings).toHaveLength(1);
    expect(dupFindings[0].evidence).toContain('/bedsheets');
    expect(dupFindings[0].evidence).not.toContain('/products/a');
    expect(dupFindings[0].evidence).not.toContain('/products/d');

    const deadSitemapFindings = createdIssues.filter((i) => i.issueType === 'SITEMAP_DEAD_URLS');
    expect(deadSitemapFindings).toHaveLength(1);
    expect(deadSitemapFindings[0].evidence).toContain('/removed-collection');
    expect(deadSitemapFindings[0].evidence).not.toContain('/products/a');
    expect(deadSitemapFindings[0].evidence).not.toContain('/products/b');
    expect(deadSitemapFindings[0].evidence).not.toContain('/products/c');
  });
});
