import { CrawlEngine, DEFAULT_CRAWL_LIMITS } from './crawl-engine';
import { FetchService } from './fetch/fetch.service';
import { BrowserPoolService } from './fetch/browser-pool.service';
import { DiscoveryService } from './discovery/discovery.service';
import { startFixtureServer, FixtureServer, SPA_SHELL_HTML } from './testing/fixture-server';
import { SPA_CLIENT_BUNDLE, staticPage } from './testing/spa-bundle';
import {
  buildCrawlDiagnosticSummary,
  meetsDomainComparisonThreshold,
} from './crawl-diagnostics';
import { buildSiteProfile } from '../competitor-action-engine/site-profile';
import { SiteProfileLoader } from '../competitor-action-engine/site-profile.loader';
import {
  CompetitorSeoReportService,
  compare as compareProfiles,
} from '../competitor-action-engine/competitor-seo-report.service';
import { buildComparisonRows } from '../competitor-action-engine/website-comparison.service';
import { CompetitorIntelReportService } from '../competitor-action-engine/competitor-intel-report.service';
import { CompetitorAdapter } from '../market-intelligence/competitor.adapter';
import { AiVisibilityController } from '../ai-visibility/ai-visibility.controller';
import {
  buildDeterministicDiagnosis,
  parseQuestion,
  validateAnswerAgainstBundle,
} from '../diagnosis/diagnosis.logic';
import type { InvestigationBundle } from '../diagnosis/diagnosis.types';

describe('Crawler & Competitor Intelligence end-to-end diagnostics (9 required scenarios)', () => {
  let pool: BrowserPoolService;
  let server: FixtureServer | undefined;

  const makeEngine = (limits = {}, fetchOverrides?: Partial<FetchService>) => {
    pool = new BrowserPoolService();
    const fetchSvc = new FetchService(pool);
    if (fetchOverrides) Object.assign(fetchSvc, fetchOverrides);
    return {
      pool,
      fetchSvc,
      engine: new CrawlEngine(fetchSvc, new DiscoveryService(), {
        ...DEFAULT_CRAWL_LIMITS,
        maxPages: 25,
        ...limits,
      }),
    };
  };

  afterEach(async () => {
    await server?.close();
    server = undefined;
    await pool?.onModuleDestroy();
  });

  // ---------------------------------------------------------------------------
  // 1. Normal public HTML site
  // ---------------------------------------------------------------------------
  it('1. crawls a normal public HTML site with transparent identity, link prioritization, and COMPLETE diagnostics', async () => {
    const { engine } = makeEngine({ maxPages: 10 });
    const routes: Record<string, any> = {};
    server = await startFixtureServer(routes);

    Object.assign(routes, {
      '/robots.txt': {
        headers: { 'content-type': 'text/plain' },
        body: 'User-agent: *\nAllow: /\n',
      },
      '/': {
        body: staticPage({
          title: 'Fresh Dairy Co — Daily Farm Milk Delivery',
          links: ['/privacy-policy', '/products/a2-cow-milk', '/services/daily-delivery', '/locations/mumbai'],
        }),
      },
      '/products/a2-cow-milk': {
        body: staticPage({ title: 'Pure A2 Cow Milk in Glass Bottles', links: ['/'] }),
      },
      '/services/daily-delivery': {
        body: staticPage({ title: 'Morning Milk Subscription Service', links: ['/'] }),
      },
      '/locations/mumbai': {
        body: staticPage({ title: 'Fresh Milk Delivery in Mumbai', links: ['/'] }),
      },
      '/privacy-policy': {
        body: staticPage({ title: 'Privacy Policy', links: ['/'] }),
      },
    });

    const report = await engine.crawl(server.url('/'));

    expect(report.pages).toHaveLength(5);
    expect(report.renderedPages).toBe(0);
    expect(report.diagnostics.crawlState).toBe('COMPLETE');
    expect(report.diagnostics.coverageConfidence).toBe('HIGH');
    expect(report.diagnostics.comparisonState).toBe('READY');
    expect(report.diagnostics.counts.readable).toBe(5);
    expect(report.diagnostics.counts.blocked).toBe(0);
    expect(report.diagnostics.counts.failed).toBe(0);
    expect(report.diagnostics.primaryFailureCategory).toBeNull();
    expect(report.pages.every((p) => p.diagnostic?.renderingMode === 'http')).toBe(true);
    expect(report.pages.every((p) => p.diagnostic?.readableContentExtracted === true)).toBe(true);

    // Transparent crawler identity: never spoof Googlebot
    const pageRequests = server.requests.filter((r) => r.path !== '/robots.txt' && r.path !== '/sitemap.xml');
    expect(pageRequests.every((r) => (r.userAgent || '').includes('ReigelBot'))).toBe(true);
    expect(pageRequests.some((r) => /googlebot/i.test(r.userAgent || ''))).toBe(false);
  });

  // ---------------------------------------------------------------------------
  // 2. Site with an XML sitemap
  // ---------------------------------------------------------------------------
  it('2. discovers public pages via XML sitemap, deduplicates canonicals, and records discoverySource=sitemap', async () => {
    const { engine } = makeEngine({ maxPages: 15 });
    const routes: Record<string, any> = {};
    server = await startFixtureServer(routes);
    const origin = server.origin;

    Object.assign(routes, {
      '/robots.txt': {
        headers: { 'content-type': 'text/plain' },
        body: `User-agent: *\nAllow: /\nSitemap: ${origin}/sitemap.xml\n`,
      },
      '/sitemap.xml': {
        headers: { 'content-type': 'application/xml' },
        body: `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>${origin}/</loc></url>
  <url><loc>${origin}/?utm_source=newsletter</loc></url>
  <url><loc>${origin}/services/seo-audit</loc></url>
  <url><loc>${origin}/case-studies/dairy-growth</loc></url>
</urlset>`,
      },
      '/': {
        body: staticPage({ title: 'Agency Home Page', links: [] }),
      },
      '/services/seo-audit': {
        body: staticPage({ title: 'Technical SEO Audit Service', links: [] }),
      },
      '/case-studies/dairy-growth': {
        body: staticPage({ title: 'Case Study: Organic Growth for Dairy', links: [] }),
      },
    });

    const report = await engine.crawl(server.url('/'));
    const paths = report.pages.map((p) => new URL(p.url).pathname).sort();

    expect(paths).toEqual(['/', '/case-studies/dairy-growth', '/services/seo-audit']);
    const sitemapPage = report.pages.find((p) => new URL(p.url).pathname === '/services/seo-audit')!;
    expect(sitemapPage.discoverySource).toBe('sitemap');
    expect(sitemapPage.diagnostic?.discoverySource).toBe('sitemap');
    expect(report.diagnostics.crawlState).toBe('COMPLETE');
    expect(report.diagnostics.counts.readable).toBe(3);
  });

  // ---------------------------------------------------------------------------
  // 3. JavaScript-rendered site
  // ---------------------------------------------------------------------------
  it('3. renders a JavaScript SPA only when needed, records renderingMode=browser, and never counts it as blocked', async () => {
    const { engine } = makeEngine({ maxPages: 5 });
    const routes: Record<string, any> = {};
    server = await startFixtureServer(routes);

    Object.assign(routes, {
      '/robots.txt': { headers: { 'content-type': 'text/plain' }, body: 'User-agent: *\nAllow: /\n' },
      '/': { body: SPA_SHELL_HTML },
      '/about': { body: SPA_SHELL_HTML },
      '/archery-programs': { body: SPA_SHELL_HTML },
      '/gallery': { body: SPA_SHELL_HTML },
      '/contact': { body: SPA_SHELL_HTML },
      '/assets/index-DrDh8OKf.js': { headers: { 'content-type': 'application/javascript' }, body: SPA_CLIENT_BUNDLE },
      '/assets/index-CUehCp4Q.css': { headers: { 'content-type': 'text/css' }, body: 'body{margin:0}' },
    });

    const report = await engine.crawl(server.url('/'));
    const home = report.pages.find((p) => new URL(p.url).pathname === '/')!;

    expect(home.statusCode).toBe(200);
    expect(home.blockedSuspected).toBe(false);
    expect(home.jsRequired).toBe(true);
    expect(home.diagnostic?.renderingMode).toBe('browser');
    expect(home.diagnostic?.readableContentExtracted).toBe(true);
    expect(home.extracted?.wordCount).toBeGreaterThan(400);
    expect(report.diagnostics.counts.blocked).toBe(0);
    expect(report.diagnostics.crawlState).toBe('COMPLETE');
  });

  // ---------------------------------------------------------------------------
  // 4. 429 response followed by a successful retry (honoring Retry-After)
  // ---------------------------------------------------------------------------
  it('4. retries HTTP 429 with Retry-After and succeeds with retry diagnostics recorded', async () => {
    const { engine } = makeEngine({ maxPages: 5 });
    const routes: Record<string, any> = {};
    server = await startFixtureServer(routes);

    let rateLimitHits = 0;
    Object.assign(routes, {
      '/robots.txt': { headers: { 'content-type': 'text/plain' }, body: 'User-agent: *\nAllow: /\n' },
      '/': {
        body: staticPage({ title: 'Home Page Linking to Rate Limited Route', links: ['/rate-limited'] }),
      },
      '/rate-limited': {
        handler: (_req: any, res: any) => {
          rateLimitHits += 1;
          if (rateLimitHits === 1) {
            res.writeHead(429, { 'content-type': 'text/html', 'retry-after': '0' });
            res.end('<html><body>Too Many Requests</body></html>');
            return;
          }
          res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
          res.end(staticPage({ title: 'Recovered After Rate Limit', links: ['/'] }));
        },
      },
    });

    const report = await engine.crawl(server.url('/'));
    const recovered = report.pages.find((p) => new URL(p.url).pathname === '/rate-limited')!;

    expect(rateLimitHits).toBe(2);
    expect(recovered.statusCode).toBe(200);
    expect(recovered.blockedSuspected).toBe(false);
    expect(recovered.diagnostic?.readableContentExtracted).toBe(true);
    expect(recovered.diagnostic?.retryCount).toBeGreaterThanOrEqual(1);
    expect(recovered.diagnostic?.retryReasons.some((r) => r.includes('429'))).toBe(true);
    expect(report.diagnostics.crawlState).toBe('COMPLETE');
    expect(report.diagnostics.counts.readable).toBe(2);
  });

  // ---------------------------------------------------------------------------
  // 5. Persistent 403 response (Cloudflare challenge + plain 403)
  // ---------------------------------------------------------------------------
  it('5. stops immediately on persistent 403 / Cloudflare challenge without retrying or launching Playwright', async () => {
    const { pool: p, engine } = makeEngine({ maxPages: 5 });
    const withPageSpy = jest.spyOn(p, 'withPage');

    const routes: Record<string, any> = {};
    server = await startFixtureServer(routes);

    const cloudflareHtml = `<!doctype html><html><head><title>Just a moment...</title><meta name="robots" content="noindex,nofollow"></head><body><div id="cf-wrapper">Enable JavaScript and cookies to continue</div><script src="https://challenges.cloudflare.com/cdn-cgi/challenge-platform/h/b/turnstile/v0/api.js"></script></body></html>`;

    Object.assign(routes, {
      '/robots.txt': { status: 403, headers: { server: 'cloudflare', 'cf-mitigated': 'challenge' }, body: cloudflareHtml },
      '/': {
        status: 403,
        headers: { 'content-type': 'text/html; charset=UTF-8', server: 'cloudflare', 'cf-mitigated': 'challenge' },
        body: cloudflareHtml,
      },
    });

    const report = await engine.crawl(server.url('/'));
    const homeHits = server.requests.filter((r) => r.path === '/');

    // Never retry persistent 403 / challenge and never launch Playwright on it
    expect(homeHits).toHaveLength(1);
    expect(withPageSpy).not.toHaveBeenCalled();

    const home = report.pages[0];
    expect(home.statusCode).toBe(403);
    expect(home.blockedSuspected).toBe(true);
    expect(home.jsRequired).toBe(false);
    expect(home.diagnostic?.errorType).toBe('CLOUDFLARE_CHALLENGE');
    expect(home.diagnostic?.retryCount).toBe(0);
    expect(home.diagnostic?.renderingMode).toBe('none');
    expect(home.diagnostic?.readableContentExtracted).toBe(false);

    expect(report.diagnostics.crawlState).toBe('BLOCKED');
    expect(report.diagnostics.comparisonState).toBe('UNAVAILABLE');
    expect(report.diagnostics.primaryFailureCategory).toBe('CLOUDFLARE_CHALLENGE');
    expect(report.diagnostics.canRetry).toBe(false);
    expect(report.diagnostics.counts.readable).toBe(0);
    expect(report.diagnostics.counts.blocked).toBe(1);

    // Also verify plain HTTP 403 Forbidden (non-Cloudflare) classifies distinctly
    await server.close();
    const plainRoutes: Record<string, any> = {
      '/robots.txt': { headers: { 'content-type': 'text/plain' }, body: 'User-agent: *\nAllow: /\n' },
      '/': { status: 403, headers: { 'content-type': 'text/html' }, body: '<html><body>Access Denied</body></html>' },
    };
    server = await startFixtureServer(plainRoutes);
    const plainReport = await engine.crawl(server.url('/'));
    expect(server.requests.filter((r) => r.path === '/')).toHaveLength(1);
    expect(plainReport.diagnostics.primaryFailureCategory).toBe('HTTP_403_FORBIDDEN');
    expect(plainReport.diagnostics.crawlState).toBe('BLOCKED');
    expect(plainReport.diagnostics.canRetry).toBe(false);

    // Also verify legacy stored Screaming Frog DB row shape classifies accurately retroactively
    const legacySfDiag = buildCrawlDiagnosticSummary({
      domain: 'screamingfrog.co.uk',
      jobStatus: 'COMPLETED',
      pagesDiscovered: 1,
      pages: [
        {
          url: 'https://screamingfrog.co.uk/',
          statusCode: 403,
          blockedSuspected: true,
          statusChain: [{ url: 'https://screamingfrog.co.uk/', status: 403 }],
          evidenceJson: {
            earlyDom: { title: 'Just a moment...', robotsMeta: 'noindex,nofollow' },
            failedResources: [
              {
                url: 'https://challenges.cloudflare.com/cdn-cgi/challenge-platform/h/b/turnstile/f/ov2/av0/rch/foo',
                errorText: 'net::ERR_ABORTED',
              },
            ],
          },
          crawledAt: new Date('2026-12-19T07:17:14Z'),
        },
      ],
    });
    expect(legacySfDiag.primaryFailureCategory).toBe('CLOUDFLARE_CHALLENGE');
    expect(legacySfDiag.crawlState).toBe('BLOCKED');
    expect(legacySfDiag.comparisonState).toBe('UNAVAILABLE');
    expect(legacySfDiag.counts.readable).toBe(0);
    expect(legacySfDiag.counts.blocked).toBe(1);
    expect(legacySfDiag.canRetry).toBe(false);
  });

  // ---------------------------------------------------------------------------
  // 6. robots.txt disallow
  // ---------------------------------------------------------------------------
  it('6. enforces robots.txt before fetching and records ROBOTS_DISALLOWED without ever requesting disallowed URLs', async () => {
    const { engine } = makeEngine({ maxPages: 10 });
    const routes: Record<string, any> = {};
    server = await startFixtureServer(routes);

    Object.assign(routes, {
      '/robots.txt': {
        headers: { 'content-type': 'text/plain' },
        body: 'User-agent: *\nDisallow: /private/\nAllow: /\n',
      },
      '/': {
        body: staticPage({
          title: 'Public Home Page',
          links: ['/public-guide', '/private/internal-pricing'],
        }),
      },
      '/public-guide': {
        body: staticPage({ title: 'Public Guide Page', links: ['/'] }),
      },
      '/private/internal-pricing': {
        body: staticPage({ title: 'Should Never Be Fetched', links: [] }),
      },
    });

    const report = await engine.crawl(server.url('/'));

    // Strictly verify the crawler NEVER sent an HTTP request to /private/internal-pricing
    expect(server.requests.some((r) => r.path === '/private/internal-pricing')).toBe(false);

    const blockedRow = report.pages.find((p) => new URL(p.url).pathname === '/private/internal-pricing')!;
    expect(blockedRow).toBeDefined();
    expect(blockedRow.diagnostic?.errorType).toBe('ROBOTS_DISALLOWED');
    expect(blockedRow.diagnostic?.robotsDecision.allowed).toBe(false);
    expect(blockedRow.indexability.indexability).toBe('NOT_INDEXABLE');
    expect(blockedRow.indexability.reasons.map((r) => r.code)).toContain('ROBOTS_TXT_DISALLOW');

    expect(report.diagnostics.counts.readable).toBe(2);
    expect(report.diagnostics.counts.robotsDisallowed).toBe(1);
    expect(report.diagnostics.failureCounts.ROBOTS_DISALLOWED).toBe(1);
  });

  // ---------------------------------------------------------------------------
  // 7. Partial crawl with some readable and some blocked pages
  // ---------------------------------------------------------------------------
  it('7. reports partial crawl with separate readable/blocked counts, suppresses domain-level You Lead below threshold, and preserves verified pages', async () => {
    const { engine } = makeEngine({ maxPages: 10 });
    const routes: Record<string, any> = {};
    server = await startFixtureServer(routes);

    Object.assign(routes, {
      '/robots.txt': { headers: { 'content-type': 'text/plain' }, body: 'User-agent: *\nAllow: /\n' },
      '/': {
        body: staticPage({
          title: 'Mixed Rival Home',
          links: ['/products/milk', '/gated-1', '/gated-2', '/gated-3', '/gated-4'],
        }),
      },
      '/products/milk': {
        body: staticPage({ title: 'Rival Fresh Milk Page', links: ['/'] }),
      },
      '/gated-1': { status: 403, body: '<html><body>Forbidden</body></html>' },
      '/gated-2': { status: 403, body: '<html><body>Forbidden</body></html>' },
      '/gated-3': { status: 403, body: '<html><body>Forbidden</body></html>' },
      '/gated-4': { status: 403, body: '<html><body>Forbidden</body></html>' },
    });

    const report = await engine.crawl(server.url('/'));

    expect(report.diagnostics.counts.readable).toBe(2);
    expect(report.diagnostics.counts.blocked).toBeGreaterThanOrEqual(3);
    expect(report.diagnostics.crawlState).toBe('LIMITED_COVERAGE');
    expect(report.diagnostics.comparisonState).toBe('PARTIAL');
    expect(meetsDomainComparisonThreshold(report.diagnostics)).toBe(false);

    // SiteProfile built from this partial crawl must suppress healthScore while retaining the 2 verified readable pages
    const crawledAt = new Date('2026-12-19T00:00:00Z');
    const partialProfile = buildSiteProfile(
      'mixed-rival.example',
      [
        { url: 'https://mixed-rival.example/', statusCode: 200, blockedSuspected: false, title: 'Home', wordCount: 400, pageType: 'HOME', metaDescription: 'Home desc', h1: ['Home'], robotsMeta: null, crawledAt, schemaCount: 0 },
        { url: 'https://mixed-rival.example/products/milk', statusCode: 200, blockedSuspected: false, title: 'Milk', wordCount: 550, pageType: 'PRODUCT', metaDescription: 'Milk desc', h1: ['Milk'], robotsMeta: null, crawledAt, schemaCount: 0 },
        { url: 'https://mixed-rival.example/gated-1', statusCode: 403, blockedSuspected: true, title: null, wordCount: 0, pageType: 'OTHER', metaDescription: null, h1: [], robotsMeta: null, crawledAt, schemaCount: 0 },
        { url: 'https://mixed-rival.example/gated-2', statusCode: 403, blockedSuspected: true, title: null, wordCount: 0, pageType: 'OTHER', metaDescription: null, h1: [], robotsMeta: null, crawledAt, schemaCount: 0 },
        { url: 'https://mixed-rival.example/gated-3', statusCode: 403, blockedSuspected: true, title: null, wordCount: 0, pageType: 'OTHER', metaDescription: null, h1: [], robotsMeta: null, crawledAt, schemaCount: 0 },
        { url: 'https://mixed-rival.example/gated-4', statusCode: 403, blockedSuspected: true, title: null, wordCount: 0, pageType: 'OTHER', metaDescription: null, h1: [], robotsMeta: null, crawledAt, schemaCount: 0 },
      ],
      { healthScore: 74, issuesBySeverity: {}, jobStatus: 'COMPLETED' },
    );
    expect(partialProfile.totalPages).toBe(2);
    expect(partialProfile.blockedPages).toBe(4);
    expect(partialProfile.healthScore).toBeNull();
    expect(partialProfile.diagnostics?.comparisonState).toBe('PARTIAL');

    const ownProfile = buildSiteProfile(
      'milquufresh.in',
      Array.from({ length: 10 }, (_, i) => ({
        url: `https://milquufresh.in/page-${i}`,
        statusCode: 200,
        blockedSuspected: false,
        title: `Page ${i}`,
        metaDescription: 'A complete description for testing page completeness.',
        h1: [`Heading ${i}`],
        wordCount: 500,
        pageType: i < 5 ? 'PRODUCT' : 'BLOG',
        robotsMeta: null,
        crawledAt,
        schemaCount: 1,
      })),
      { healthScore: 77, issuesBySeverity: {}, jobStatus: 'COMPLETED' },
    );

    const rows = compareProfiles(partialProfile, ownProfile);
    // Domain-level "you"/"them" leader badges MUST be suppressed on limited coverage
    expect(rows.every((r) => r.leader === 'unknown')).toBe(true);
  });

  // ---------------------------------------------------------------------------
  // 8. Crawl with zero readable pages — full downstream honesty gate
  // ---------------------------------------------------------------------------
  it('8. zero-readable-page crawl NEVER produces competitor scores, 0 gaps, You Lead, Action Plan items, or confident chatbot claims', async () => {
    const sfPage = {
      id: 'p-sf-1',
      url: 'https://screamingfrog.co.uk/',
      finalUrl: 'https://screamingfrog.co.uk/',
      statusCode: 403,
      blockedSuspected: true,
      fetchErrorKind: null,
      discoverySource: 'seed',
      contentType: 'text/html; charset=UTF-8',
      statusChain: [{ url: 'https://screamingfrog.co.uk/', status: 403 }],
      title: 'Just a moment...',
      metaDescription: null,
      h1: [],
      h2: [],
      wordCount: 0,
      jsRequired: false,
      pageType: 'OTHER',
      robotsMeta: 'noindex,nofollow',
      canonicalUrl: null,
      internalLinksCount: 0,
      externalLinksCount: 0,
      imagesMissingAlt: 0,
      loadTimeMs: 560,
      schemas: [],
      evidenceJson: {
        earlyDom: { title: 'Just a moment...', robotsMeta: 'noindex,nofollow' },
        failedResources: [
          { url: 'https://challenges.cloudflare.com/cdn-cgi/challenge-platform/h/b/turnstile/v0/api.js', errorText: 'net::ERR_ABORTED' },
        ],
      },
      crawledAt: new Date('2026-12-19T07:17:14Z'),
    };

    const ownCrawledAt = new Date('2026-12-19T00:00:00Z');
    const ownProfile = buildSiteProfile(
      'milquufresh.in',
      Array.from({ length: 10 }, (_, i) => ({
        url: `https://milquufresh.in/page-${i}`,
        statusCode: 200,
        blockedSuspected: false,
        title: `MilQuuFresh Page ${i}`,
        metaDescription: 'Fresh farm milk delivered daily in Navi Mumbai.',
        h1: [`Page ${i}`],
        wordCount: 450,
        pageType: 'PRODUCT',
        robotsMeta: null,
        crawledAt: ownCrawledAt,
        schemaCount: 1,
      })),
      { healthScore: 77, issuesBySeverity: {}, jobStatus: 'COMPLETED' },
    );

    // 8a. SiteProfileLoader suppresses stale DB healthScore: 68
    const loaderPrisma: any = {
      crawlJob: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'job-sf',
            status: 'COMPLETED',
            healthScore: 68, // legacy stale DB score!
            pagesCrawled: 1,
            pagesDiscovered: 1,
            errorMessage: null,
            finishedAt: new Date('2026-12-19T07:17:14Z'),
            createdAt: new Date('2026-12-19T07:17:00Z'),
          },
        ]),
      },
      page: {
        count: jest.fn().mockResolvedValue(0),
        findMany: jest.fn().mockResolvedValue([sfPage]),
      },
      crawlIssue: { groupBy: jest.fn().mockResolvedValue([]) },
      crawlFrontier: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const loader = new SiteProfileLoader(loaderPrisma);
    const sfProfile = await loader.forWebsite('w-sf', 'screamingfrog.co.uk');

    expect(sfProfile).not.toBeNull();
    expect(sfProfile!.totalPages).toBe(0);
    expect(sfProfile!.blockedPages).toBe(1);
    expect(sfProfile!.healthScore).toBeNull();
    expect(sfProfile!.diagnostics?.crawlState).toBe('BLOCKED');
    expect(sfProfile!.diagnostics?.comparisonState).toBe('UNAVAILABLE');
    expect(sfProfile!.diagnostics?.primaryFailureCategory).toBe('CLOUDFLARE_CHALLENGE');

    // 8b. CompetitorSeoReportService: NEVER "You Lead", NEVER score
    const comparisonRows = compareProfiles(sfProfile!, ownProfile);
    expect(comparisonRows.every((r) => r.them === null && r.leader === 'unknown')).toBe(true);
    expect(comparisonRows.some((r) => r.leader === 'you')).toBe(false);

    // 8c. WebsiteComparisonService: "Comparison unavailable", NEVER "This is not a gap"
    const wcRows = buildComparisonRows(ownProfile, [
      { id: 'c-sf', name: 'Screaming Frog', profile: sfProfile },
    ]);
    expect(wcRows.every((r) => /comparison unavailable/i.test(r.verdict))).toBe(true);
    expect(wcRows.some((r) => /not a gap/i.test(r.verdict))).toBe(false);

    // 8d. CompetitorIntelReportService: advantages MUST be null (never 0 gaps)
    const intelPrisma: any = {
      project: {
        findUnique: jest.fn().mockResolvedValue({
          name: 'MilQuuFresh',
          websites: [{ id: 'w-own', domain: 'milquufresh.in' }],
        }),
      },
      competitorDomain: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'c-sf',
            domain: 'screamingfrog.co.uk',
            name: 'Screaming Frog',
            label: null,
            websiteId: 'w-sf',
            localRating: null,
            localReviewCount: null,
          },
        ]),
      },
      competitorProduct: { findMany: jest.fn().mockResolvedValue([]) },
      competitorSignal: { findMany: jest.fn().mockResolvedValue([]) },
      trackedPrompt: { findMany: jest.fn().mockResolvedValue([]) },
      aiVisibilityResponse: { findMany: jest.fn().mockResolvedValue([]) },
      crawlJob: {
        findMany: jest.fn().mockImplementation(async ({ where }: any) =>
          where.websiteId === 'w-own'
            ? [{ id: 'job-own', status: 'COMPLETED', pagesCrawled: 10, finishedAt: new Date('2026-12-19T00:00:00Z'), createdAt: new Date('2026-12-19T00:00:00Z') }]
            : [{ id: 'job-sf', status: 'COMPLETED', pagesCrawled: 1, finishedAt: new Date('2026-12-19T07:17:14Z'), createdAt: new Date('2026-12-19T07:17:00Z') }],
        ),
        findFirst: jest.fn().mockImplementation(async ({ where }: any) =>
          where.websiteId === 'w-own'
            ? { id: 'job-own', finishedAt: new Date('2026-12-19T00:00:00Z'), pagesCrawled: 10 }
            : { id: 'job-sf', finishedAt: new Date('2026-12-19T07:17:14Z'), pagesCrawled: 1 },
        ),
      },
      page: {
        count: jest.fn().mockImplementation(async ({ where }: any) => (where.crawlJobId === 'job-own' ? 10 : 0)),
        findMany: jest.fn().mockImplementation(async ({ where }: any) =>
          where.crawlJobId === 'job-own'
            ? [{ url: 'https://milquufresh.in/', title: 'MilQuuFresh', h1: ['Fresh Milk'], h2: [], wordCount: 500, pageType: 'HOME', schemas: [] }]
            : [],
        ),
      },
    };
    const stubSeoReport = {
      report: jest.fn().mockResolvedValue({
        competitor: { id: 'c-sf', name: 'Screaming Frog', domain: 'screamingfrog.co.uk', status: 'ACTIVE', lastAnalyzedAt: null },
        crawl: {
          crawledAt: '2026-12-19T07:17:14.000Z',
          pagesCrawled: 0,
          healthScore: null,
          verdict: '0 readable pages — comparison unavailable',
          diagnostics: sfProfile!.diagnostics,
        },
        comparisonState: 'UNAVAILABLE',
        coverage: [],
        issues: [],
        issuesBySeverity: {},
        comparison: comparisonRows,
        notes: [],
      }),
    } as any;
    const intelSvc = new CompetitorIntelReportService(intelPrisma, stubSeoReport, {} as any);
    const facts = await intelSvc.gatherFacts('proj-1');
    const sfFact = facts.rivals.find((r) => r.domain === 'screamingfrog.co.uk')!;
    expect(sfFact.comparisonState).toBe('UNAVAILABLE');
    expect(sfFact.advantages).toBeNull();
    expect(sfFact.comparison.every((c) => c.leader === 'unknown' && c.them === null)).toBe(true);

    // 8e. CompetitorAdapter: ZERO Action Plan items generated from blocked competitor
    const adapterPrisma: any = {
      project: {
        findUnique: jest.fn().mockResolvedValue({
          organizationId: 'org-1',
          name: 'MilQuuFresh',
          businessProfile: { industry: 'Dairy', businessName: 'MilQuuFresh' },
          websites: [{ domain: 'milquufresh.in' }],
        }),
      },
      competitorDomain: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'c-sf', domain: 'screamingfrog.co.uk', name: 'Screaming Frog', websiteId: 'w-sf' },
        ]),
      },
      competitorFinding: { findMany: jest.fn().mockResolvedValue([]) },
      contentGap: { findMany: jest.fn().mockResolvedValue([]) },
      crawlJob: { findMany: jest.fn().mockResolvedValue([{ id: 'job-sf' }]) },
      page: { count: jest.fn().mockResolvedValue(0) },
    };
    const adapter = new CompetitorAdapter(adapterPrisma);
    const actionItems = await adapter.collect('proj-1');
    expect(actionItems).toHaveLength(0);

    // 8f. AiVisibilityController.listCompetitorWebsites: healthScore null, exact Cloudflare failure
    const avPrisma: any = {
      project: { findUnique: jest.fn().mockResolvedValue({ name: 'MilQuuFresh' }) },
      website: { findFirst: jest.fn().mockResolvedValue(null) },
      competitorDomain: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'c-sf',
            domain: 'screamingfrog.co.uk',
            name: 'Screaming Frog',
            label: null,
            localRating: null,
            localReviewCount: null,
            website: {
              id: 'w-sf',
              domain: 'screamingfrog.co.uk',
              crawlJobs: [
                {
                  id: 'job-sf',
                  status: 'COMPLETED',
                  healthScore: 68,
                  pagesCrawled: 1,
                  pagesDiscovered: 1,
                  errorMessage: null,
                  startedAt: new Date('2026-12-19T07:17:00Z'),
                  finishedAt: new Date('2026-12-19T07:17:14Z'),
                  createdAt: new Date('2026-12-19T07:17:00Z'),
                  _count: { pages: 1 },
                },
              ],
            },
          },
        ]),
      },
      page: { findMany: jest.fn().mockResolvedValue([sfPage]) },
      crawlFrontier: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const avCtrl = new AiVisibilityController({} as any, {} as any, avPrisma, {} as any, {} as any);
    const { sites } = await avCtrl.listCompetitorWebsites('proj-1');
    expect(sites[0].healthScore).toBeNull();
    expect(sites[0].pagesRead).toBe(0);
    expect(sites[0].comparisonState).toBe('UNAVAILABLE');
    expect(sites[0].crawlDiagnostics?.primaryFailureCategory).toBe('CLOUDFLARE_CHALLENGE');

    // 8g. Ask Reigel diagnosis & validator: honest unavailable response, rejects hallucinated claims
    const parsed = parseQuestion('Why is Screaming Frog beating us on SEO?', 28, null, []);
    const bundle = {
      projectId: 'proj-1',
      organizationId: 'org-1',
      domain: 'milquufresh.in',
      businessName: 'MilQuuFresh',
      rangeDays: 28,
      selectedWebsiteMismatch: null,
      businessProfile: null,
      sources: [],
      gsc: {
        status: { source: 'GSC', state: 'CONNECTED_WITH_DATA' },
        connected: true,
        hasData: true,
        propertyId: 'sc-domain:milquufresh.in',
        dateRange: '2026-11-21 to 2026-12-18',
        syncedAt: '2026-12-19T07:00:00Z',
        summary: { clicks: 62, impressions: 3111, ctrPct: 2.0, position: 12.6, priorClicks: null, priorImpressions: null },
        topQueries: [],
        topPages: [],
        matchedQueries: [],
        matchedPages: [],
        queryPageRows: [],
        decliningQueries: [],
        strikingQueries: [],
        indexInspections: [],
        serpSnapshots: [],
      },
      ga4: {
        status: { source: 'GA4', state: 'NOT_MEASURED' },
        connected: false,
        hasData: false,
        propertyId: null,
        propertyName: null,
        dateRange: null,
        syncedAt: null,
        totals: null,
        keyEventsConfigState: 'UNSUPPORTED_OR_NOT_MEASURED',
        landingPages: [],
        matchedLandingPages: [],
        channels: [],
      },
      audit: {
        status: { source: 'WEBSITE_AUDIT', state: 'CONNECTED_WITH_DATA' },
        crawlId: 'job-own',
        healthScore: 77,
        pagesCrawled: 10,
        pagesDiscovered: 10,
        readablePages: 10,
        notModifiedPages: 0,
        redirectPages: 0,
        errorOrBlockedPages: 0,
        totalOpenIssueOccurrences: 0,
        totalOpenIssueTypes: 0,
        pageTypeCounts: { PRODUCT: 10 },
        finishedAt: '2026-12-19T00:00:00Z',
        issueGroups: [],
        matchedIssueGroup: null,
        topIssueGroups: [],
        inventory: [],
        matchedOwnPages: [],
      },
      competitors: {
        status: { source: 'COMPETITOR', state: 'CONNECTED_ZERO_RESULTS' },
        competitors: [
          {
            domain: 'screamingfrog.co.uk',
            label: 'Screaming Frog',
            crawlId: 'job-sf',
            crawlStatus: 'COMPLETED',
            healthScore: null,
            pagesCrawled: 1,
            pagesDiscovered: 1,
            readablePages: 0,
            blockedOrErrorPages: 1,
            pageTypeCounts: {},
            partial: true,
            finishedAt: '2026-12-19T07:17:14Z',
            crawlDiagnostics: sfProfile!.diagnostics,
            matchedPages: [],
            samplePages: [],
          },
        ],
        findings: [],
      },
      aiVisibility: {
        status: { source: 'AI_VISIBILITY', state: 'NOT_MEASURED' },
        scanId: null,
        scanDate: null,
        scanStatus: null,
        measuredResponses: 0,
        brandMentions: 0,
        brandMentionRatePct: null,
        domainCitedResponses: 0,
        domainCitationRatePct: null,
        totalOwnCitationLinks: 0,
        citedOwnUrls: [],
        explicitRecommendations: 0,
        recommendationRatePct: null,
        shortlisted: 0,
        finalChoice: 0,
        visibilityScore: null,
        byProvider: [],
        providersNotMeasured: [],
        topCitedDomains: [],
        brandMentionsByEntity: [],
        locationsTested: [],
        sampleResponses: [],
      },
      backlinks: {
        status: { source: 'BACKLINKS', state: 'NOT_MEASURED' },
        ownSnapshot: null,
        competitorSnapshots: [],
        verifiedBacklinksCount: 0,
      },
      localSeo: {
        status: { source: 'LOCAL_SEO', state: 'NOT_MEASURED' },
        gbpConnected: false,
        listingName: null,
        rating: null,
        reviewCount: null,
        primaryCategory: null,
        mapsConfigured: false,
      },
      actionPlan: {
        status: { source: 'ACTION_PLAN', state: 'NOT_MEASURED' },
        openCount: 0,
        verifiedCount: 0,
        matchedItems: [],
        topOpenItems: [],
      },
      investigationSteps: [],
      evidence: [],
      unknowns: [],
    } as unknown as InvestigationBundle;

    const answer = buildDeterministicDiagnosis(bundle, parsed);
    expect(answer).not.toBeNull();
    expect(answer.directAnswer).toMatch(/direct page comparison with screaming frog.*unavailable.*0 readable pages/i);
    expect(answer.structured?.why).toMatch(/cloudflare/i);
    expect(answer.directAnswer).not.toMatch(/you lead|0 gaps|68\/100/i);

    const badDraftIssues = validateAnswerAgainstBundle(
      {
        directAnswer: 'You Lead against Screaming Frog with 0 gaps and a competitor health score of 68/100.',
        measured: [],
        likelyExplanations: [],
        needsVerification: [],
        actions: [],
      },
      bundle,
      parsed,
    );
    expect(badDraftIssues.some((msg) => /0 readable crawled pages/i.test(msg))).toBe(true);
  });

  // ---------------------------------------------------------------------------
  // 9. Old successful crawl followed by a failed/blocked refresh
  // ---------------------------------------------------------------------------
  it('9. preserves previously verified crawl data with original timestamp when a newer refresh fails or gets 0 readable pages', async () => {
    const oldSuccessDate = new Date('2026-12-10T10:00:00Z');
    const newFailedDate = new Date('2026-12-19T12:00:00Z');

    const olderReadablePages = Array.from({ length: 5 }, (_, i) => ({
      id: `p-old-${i}`,
      url: `https://rival.example/page-${i}`,
      finalUrl: `https://rival.example/page-${i}`,
      statusCode: 200,
      blockedSuspected: false,
      fetchErrorKind: null,
      discoverySource: i === 0 ? 'seed' : 'internal_link',
      contentType: 'text/html',
      statusChain: [{ url: `https://rival.example/page-${i}`, status: 200 }],
      title: `Verified Rival Page ${i}`,
      metaDescription: 'Verified page content.',
      h1: [`Heading ${i}`],
      h2: [],
      wordCount: 500,
      jsRequired: false,
      pageType: 'PRODUCT',
      robotsMeta: null,
      canonicalUrl: null,
      internalLinksCount: 3,
      externalLinksCount: 0,
      imagesMissingAlt: 0,
      loadTimeMs: 120,
      schemas: [],
      evidenceJson: null,
      crawledAt: oldSuccessDate,
    }));

    const newerRateLimitedPages = [
      {
        id: 'p-new-0',
        url: 'https://rival.example/',
        finalUrl: 'https://rival.example/',
        statusCode: 429,
        blockedSuspected: true,
        fetchErrorKind: null,
        discoverySource: 'seed',
        contentType: 'text/html',
        statusChain: [{ url: 'https://rival.example/', status: 429 }],
        title: 'Too Many Requests',
        wordCount: 0,
        jsRequired: false,
        pageType: 'OTHER',
        evidenceJson: null,
        crawledAt: newFailedDate,
      },
    ];

    const jobs = [
      {
        id: 'job-new-429',
        status: 'COMPLETED',
        healthScore: null,
        pagesCrawled: 1,
        pagesDiscovered: 1,
        errorMessage: null,
        startedAt: newFailedDate,
        finishedAt: newFailedDate,
        createdAt: newFailedDate,
        _count: { pages: 1 },
      },
      {
        id: 'job-old-good',
        status: 'COMPLETED',
        healthScore: 81,
        pagesCrawled: 5,
        pagesDiscovered: 5,
        errorMessage: null,
        startedAt: oldSuccessDate,
        finishedAt: oldSuccessDate,
        createdAt: oldSuccessDate,
        _count: { pages: 5 },
      },
    ];

    const prismaMock: any = {
      project: { findUnique: jest.fn().mockResolvedValue({ name: 'MilQuuFresh' }) },
      website: { findFirst: jest.fn().mockResolvedValue({ id: 'w-rival', domain: 'rival.example', crawlJobs: jobs }) },
      competitorDomain: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'c-rival',
            domain: 'rival.example',
            name: 'Rival Co',
            label: null,
            localRating: null,
            localReviewCount: null,
            website: { id: 'w-rival', domain: 'rival.example', crawlJobs: jobs },
          },
        ]),
      },
      crawlJob: { findMany: jest.fn().mockResolvedValue(jobs) },
      crawlIssue: { groupBy: jest.fn().mockResolvedValue([]) },
      page: {
        count: jest.fn().mockImplementation(async ({ where }: any) => (where.crawlJobId === 'job-old-good' ? 5 : 0)),
        findMany: jest.fn().mockImplementation(async ({ where }: any) =>
          where.crawlJobId === 'job-old-good' ? olderReadablePages : newerRateLimitedPages,
        ),
      },
      crawlFrontier: { findMany: jest.fn().mockResolvedValue([]) },
    };

    // 9a. SiteProfileLoader preserves older verified crawl + labels it as older data
    const loader = new SiteProfileLoader(prismaMock);
    const profile = await loader.forWebsite('w-rival', 'rival.example');
    expect(profile).not.toBeNull();
    expect(profile!.totalPages).toBe(5);
    expect(profile!.diagnostics?.usingHistoricalData).toBe(true);
    expect(profile!.diagnostics?.lastSuccessfulCrawlAt).toBe(oldSuccessDate.toISOString());
    expect(profile!.diagnostics?.historicalDataNote).toMatch(/2026-12-10/);
    expect(profile!.diagnostics?.historicalDataNote).toMatch(/429|rate limit/i);

    // 9b. AiVisibilityController preserves older verified crawl + exposes retryable refresh failure
    const avCtrl = new AiVisibilityController({} as any, {} as any, prismaMock, {} as any, {} as any);
    const { sites } = await avCtrl.listCompetitorWebsites('proj-1');
    const rivalSite = sites.find((s) => s.role === 'competitor')!;
    expect(rivalSite.pagesRead).toBe(5);
    expect(rivalSite.lastReadAt).toBe(oldSuccessDate.toISOString());
    expect(rivalSite.crawlDiagnostics?.usingHistoricalData).toBe(true);
    expect(rivalSite.crawlDiagnostics?.lastSuccessfulCrawlAt).toBe(oldSuccessDate.toISOString());
    expect(rivalSite.crawlDiagnostics?.historicalDataNote).toMatch(/2026-12-10/);
  });

  // ---------------------------------------------------------------------------
  // 10. Live active crawl telemetry exposed to Competitor Intelligence dashboard
  // ---------------------------------------------------------------------------
  it('10. exposes live activeCrawl progress (pagesCrawled, pagesDiscovered, pageLimit, issuesFound, startedAt) while crawling', async () => {
    const startedAt = new Date('2026-12-19T08:00:00Z');
    const runningJob = {
      id: 'job-cookieyes',
      status: 'RUNNING',
      healthScore: null,
      pagesCrawled: 101,
      pagesDiscovered: 1816,
      pageLimit: 300,
      issuesFound: 307,
      errorMessage: null,
      startedAt,
      finishedAt: null,
      createdAt: startedAt,
      _count: { pages: 101 },
    };
    const prismaMock: any = {
      project: { findUnique: jest.fn().mockResolvedValue({ name: 'Reigel' }) },
      website: { findFirst: jest.fn().mockResolvedValue(null) },
      competitorDomain: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'c-cy',
            domain: 'cookieyes.com',
            name: 'CookieYes',
            label: null,
            localRating: null,
            localReviewCount: null,
            website: { id: 'w-cy', domain: 'cookieyes.com', crawlJobs: [runningJob] },
          },
        ]),
      },
      page: {
        findMany: jest.fn().mockResolvedValue([]),
        groupBy: jest.fn().mockResolvedValue([
          { statusCode: 200, blockedSuspected: false, _count: { _all: 98 } },
          { statusCode: 403, blockedSuspected: true, _count: { _all: 3 } },
        ]),
      },
      crawlFrontier: { findMany: jest.fn().mockResolvedValue([]) },
    };

    const ctrl = new AiVisibilityController({} as any, {} as any, prismaMock, {} as any, {} as any);
    const list = await ctrl.listCompetitors('proj-1');
    expect(list[0].activeCrawl).toEqual({
      jobId: 'job-cookieyes',
      status: 'RUNNING',
      pagesCrawled: 101,
      pagesDiscovered: 1816,
      pageLimit: 300,
      issuesFound: 307,
      startedAt: startedAt.toISOString(),
    });

    const { sites } = await ctrl.listCompetitorWebsites('proj-1');
    expect(sites[0].status).toBe('READING');
    expect(sites[0].pagesCrawledSoFar).toBe(101);
    expect(sites[0].pagesDiscoveredSoFar).toBe(1816);
    expect(sites[0].pageLimit).toBe(300);
    expect(sites[0].issuesFoundSoFar).toBe(307);
    expect(sites[0].pagesSoFar).toBe(98);
    expect(sites[0].notOpenedSoFar).toBe(3);
  });
});
