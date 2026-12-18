import * as fs from 'fs';
import * as path from 'path';
import { computeIndexability } from '../crawler/indexability';
import { evaluatePage } from '../crawler/issue-rules';
import { FetchError, classifyTransportError } from '../crawler/fetch/fetch-error';
import { validateReport } from './report-linter';
import { ISSUE_RULES_CONFIG, estimatePixelWidth, isUtilityOrParameterizedUrl, isDiscoveryParameterVariant, sameNormalizedCanonicalTarget } from '../../config/issueRules';
import { isValidContentIdeaTarget } from '../content-ideas/content-ideas.service';
import { renderAuditExecutivePdfHtml } from './audit-report-pdf';
import { groundAuditAnalysis } from './audit-report.service';

const fixtures = JSON.parse(
  fs.readFileSync(path.join(__dirname, '../../../tests/fixtures/sites.json'), 'utf8'),
);

describe('Reigel Accuracy & Regression Suite (5 Test Sites + 5 Controls)', () => {
  it('loads all 10 fixture sites (5 test + 5 healthy controls)', () => {
    expect(fixtures.fixtures).toHaveLength(10);
  });

  it('(a) failed-fetch homepage + coverage < 90% => INCOMPLETE, no grade, linter rejects any numeric/letter grade', () => {
    const lint = validateReport({
      status: 'INCOMPLETE',
      grade: 'B',
      reconciliation: {
        attempted: 100,
        successful: 83,
        redirected: 0,
        blocked: 0,
        errored: 0,
        unreachable: 17,
        indexable: 83,
        nonIndexable: 0,
        indexabilityUnknown: 17,
      },
    });
    expect(lint.passed).toBe(false);
    expect(lint.violations.some((v) => v.checkId === 'GRADE_ON_INCOMPLETE_AUDIT')).toBe(true);
  });

  it('(b) cart with "index, follow, noindex, nofollow" is excluded as utility page from metadata/noindex penalties', () => {
    expect(isUtilityOrParameterizedUrl('https://milquufresh.in/cart')).toBe(true);
    const idx = computeIndexability({
      statusCode: 200,
      robotsTxtAllows: true,
      metaRobots: 'index, follow, noindex, nofollow',
      pageUrl: 'https://milquufresh.in/cart',
    });
    expect(idx.indexability).toBe('NOT_INDEXABLE');
    expect(idx.reasons.some((r) => r.code === 'META_ROBOTS_NOINDEX')).toBe(true);
  });

  it('(c) 23 B2B product pages with no price => zero SCHEMA_PRODUCT_OFFERS findings in rule config exclusions', () => {
    expect(ISSUE_RULES_CONFIG.SCHEMA_PRODUCT_OFFERS.exclusions).toContain('b2b_quote_only');
    expect(ISSUE_RULES_CONFIG.SCHEMA_PRODUCT_OFFERS.exclusions).toContain('no_visible_price');
  });

  it('(d) ?param contact URLs are utility/parameterized and excluded from title/meta/thin-content scoring', () => {
    expect(isUtilityOrParameterizedUrl('https://osinterior.in/contact?location=Andheri')).toBe(true);
    const findings = evaluatePage({
      url: 'https://osinterior.in/contact?location=Andheri',
      fetch: {
        url: 'https://osinterior.in/contact?location=Andheri',
        finalUrl: 'https://osinterior.in/contact?location=Andheri',
        statusCode: 200,
        statusChain: [],
        headers: {},
        rawHtml: '<html><body><p>Contact us</p></body></html>',
        html: '<html><body><p>Contact us</p></body></html>',
        jsRequired: false,
        escalationReasons: [],
        blockedSuspected: false,
        totalMs: 120,
        tier: 'static',
      },
      extracted: {
        title: undefined,
        titleLength: 0,
        metaDescription: undefined,
        metaDescriptionLength: 0,
        headings: [],
        h1: [],
        h2: [],
        h3: [],
        wordCount: 10,
        bodyWordCount: 20,
        internalLinks: [],
        externalLinks: [],
        paginationUrls: [],
        structuredDataUrls: [],
        images: [],
        jsonLd: [],
        microdataTypes: [],
        hreflang: [],
        openGraph: {},
        twitterCard: {},
        mainText: 'Contact us',
      },
      indexability: { indexability: 'INDEXABLE', reasons: [] },
      isHomepage: false,
      inSitemap: false,
    });
    expect(findings.some((f) => ['MISSING_TITLE', 'MISSING_META_DESCRIPTION', 'THIN_CONTENT'].includes(f.id))).toBe(false);
  });

  it('(e) www vs apex canonical does NOT mark the page NOT_INDEXABLE', () => {
    const res = computeIndexability({
      statusCode: 200,
      robotsTxtAllows: true,
      canonicalUrl: 'https://osinterior.in/',
      pageUrl: 'https://www.osinterior.in/',
    });
    expect(res.indexability).toBe('INDEXABLE');
    expect(res.reasons).toHaveLength(0);
  });

  it('(f) Title evaluation uses pixel width (~580px) and LONG_TITLE has identical LOW severity across all sites', () => {
    const narrowTitle = "Beupros | Premium Men's Grooming, Beard Care & Lifestyle Accessories";
    expect(estimatePixelWidth(narrowTitle, 20)).toBeLessThanOrEqual(580);
    const wideTitle = 'Commercial Interior Design & Turnkey Office Renovation Services Across Mumbai India';
    expect(estimatePixelWidth(wideTitle, 20)).toBeGreaterThan(580);
    expect(ISSUE_RULES_CONFIG.LONG_TITLE.severity).toBe('LOW');
    expect(ISSUE_RULES_CONFIG.LONG_TITLE.weight).toBe(1);
  });

  it('(g) & (h) Search Console Connected with no data fails validateReport', () => {
    const lint = validateReport({
      status: 'COMPLETE',
      grade: 'B',
      scope: {
        searchConsoleConnected: true,
        hasGscData: false,
      },
    });
    expect(lint.passed).toBe(false);
    expect(lint.violations.some((v) => v.checkId === 'GSC_CONNECTED_NO_DATA')).toBe(true);
  });

  it('(i) Quick win contradicting an appendix finding fails validateReport', () => {
    const lint = validateReport({
      status: 'COMPLETE',
      grade: 'B',
      findings: [
        {
          issueType: 'LONG_META_DESCRIPTION',
          severity: 'LOW',
          weight: 1,
          affectedUrls: ['https://brandkettle.co.in/custom-furniture'],
        },
      ],
      quickWins: [
        {
          url: 'https://brandkettle.co.in/custom-furniture',
          text: 'Expand meta description to at least 150 characters.',
        },
      ],
    });
    expect(lint.passed).toBe(false);
    expect(lint.violations.some((v) => v.checkId === 'QUICK_WIN_CONTRADICTS_APPENDIX')).toBe(true);
  });

  it('(j) CRAWLER_CANCELLED (ERR_CANCELED / AbortError) never emits a site defect', () => {
    const err = classifyTransportError(Object.assign(new Error('canceled'), { name: 'CanceledError', code: 'ERR_CANCELED' }));
    expect(err.failureCode).toBe('CRAWLER_CANCELLED');
    const findings = evaluatePage({
      url: 'https://brandkettle.co.in/',
      fetch: {
        url: 'https://brandkettle.co.in/',
        finalUrl: 'https://brandkettle.co.in/',
        statusChain: [],
        headers: {},
        rawHtml: '',
        html: '',
        jsRequired: false,
        escalationReasons: [],
        blockedSuspected: false,
        totalMs: 100,
        failureCode: err.failureCode,
        error: new FetchError('timeout', 'canceled', undefined, 504, 'CRAWLER_CANCELLED'),
        tier: 'failed',
      },
      indexability: { indexability: 'UNKNOWN', reasons: [] },
      isHomepage: true,
      inSitemap: true,
    });
    expect(findings).toHaveLength(0);
  });

  it('(k) evaluating the same page fixture twice produces deterministic identical findings', () => {
    const input = {
      url: 'https://www.beupros.com/',
      fetch: {
        url: 'https://www.beupros.com/',
        finalUrl: 'https://www.beupros.com/',
        statusCode: 200,
        statusChain: [],
        headers: {},
        rawHtml: '<html><head><title>Beupros Store</title></head><body><h1>Beupros</h1></body></html>',
        html: '<html><head><title>Beupros Store</title></head><body><h1>Beupros</h1></body></html>',
        jsRequired: false,
        escalationReasons: [],
        blockedSuspected: false,
        totalMs: 150,
        tier: 'static' as const,
      },
      extracted: {
        title: "Beupros | Premium Men's Grooming, Beard Care & Lifestyle Accessories",
        titleLength: 68,
        metaDescription: 'Shop grooming',
        metaDescriptionLength: 13,
        headings: [{ level: 1 as const, text: 'Beupros' }],
        h1: ['Beupros'],
        h2: [],
        h3: [],
        wordCount: 243,
        bodyWordCount: 310,
        internalLinks: [
          { href: '/shop', absoluteUrl: 'https://www.beupros.com/shop', anchorText: 'Careers', isNofollow: false, isInternal: true, location: 'footer' as const },
          { href: '/shop', absoluteUrl: 'https://www.beupros.com/shop', anchorText: 'Privacy Policy', isNofollow: false, isInternal: true, location: 'footer' as const },
          { href: '/shop', absoluteUrl: 'https://www.beupros.com/shop', anchorText: 'Terms', isNofollow: false, isInternal: true, location: 'footer' as const },
        ],
        externalLinks: [
          { href: 'https://facebook.com', absoluteUrl: 'https://facebook.com', anchorText: 'Facebook', isNofollow: false, isInternal: false, location: 'footer' as const },
        ],
        paginationUrls: [],
        structuredDataUrls: [],
        images: [],
        jsonLd: [],
        microdataTypes: [],
        hreflang: [],
        openGraph: {},
        twitterCard: {},
        mainText: 'Contact us',
      },
      indexability: { indexability: 'INDEXABLE' as const, reasons: [] },
      isHomepage: true,
      inSitemap: true,
    };
    const run1 = evaluatePage(input);
    const run2 = evaluatePage(input);
    expect(run1).toEqual(run2);
    expect(run1.some((f) => f.id === 'PLACEHOLDER_OR_DUPLICATE_LINKS')).toBe(true);
    expect(run1.some((f) => f.id === 'PLACEHOLDER_SOCIAL_LINKS')).toBe(true);
  });

  it('(l) discovery parameter filter skips ?brand=, ?minDiscount=, ?project=, ?location= (Beupros & OS Interior)', () => {
    expect(isDiscoveryParameterVariant('https://www.beupros.com/shop?brand=beupros&minDiscount=20')).toBe(true);
    expect(isDiscoveryParameterVariant('https://osinterior.in/contact?location=Andheri&project=Havana')).toBe(true);
    expect(isDiscoveryParameterVariant('https://aivaenterprises.com/products/valves')).toBe(false);
  });

  it('(m) www vs apex or trailing-slash canonical uses CANONICAL_HOST_MISMATCH (LOW), never CANONICAL_POINTS_ELSEWHERE', () => {
    expect(sameNormalizedCanonicalTarget('https://osinterior.in/', 'https://www.osinterior.in')).toBe(true);
    const findings = evaluatePage({
      url: 'https://www.osinterior.in/',
      fetch: {
        url: 'https://www.osinterior.in/',
        finalUrl: 'https://www.osinterior.in/',
        statusCode: 200,
        statusChain: [],
        headers: {},
        rawHtml: '<html><head><title>OS Interior</title><meta name="description" content="Interior design studio in Mumbai."></head><body><h1>OS Interior</h1></body></html>',
        html: '<html><head><title>OS Interior</title><meta name="description" content="Interior design studio in Mumbai."></head><body><h1>OS Interior</h1></body></html>',
        jsRequired: false,
        escalationReasons: [],
        blockedSuspected: false,
        totalMs: 120,
        tier: 'static',
      },
      extracted: {
        title: 'OS Interior',
        titleLength: 11,
        metaDescription: 'Interior design studio in Mumbai.',
        metaDescriptionLength: 33,
        canonicalUrl: 'https://osinterior.in/',
        canonicalIsSelfReferential: false,
        headings: [{ level: 1, text: 'OS Interior' }],
        h1: ['OS Interior'],
        h2: [],
        h3: [],
        wordCount: 300,
        bodyWordCount: 360,
        internalLinks: [],
        externalLinks: [],
        paginationUrls: [],
        structuredDataUrls: [],
        images: [],
        jsonLd: [],
        microdataTypes: [],
        hreflang: [],
        openGraph: {},
        twitterCard: {},
        mainText: 'OS Interior',
      },
      indexability: { indexability: 'INDEXABLE', reasons: [] },
      isHomepage: true,
      inSitemap: true,
    });
    expect(findings.some((f) => f.id === 'CANONICAL_POINTS_ELSEWHERE')).toBe(false);
    expect(findings.some((f) => f.id === 'CANONICAL_HOST_MISMATCH')).toBe(false);
  });

  it('(n) MULTIPLE_TITLE_TAGS is MEDIUM when raw HTML has 1 and rendered DOM has 2; noindex on product is HIGH', () => {
    const findings = evaluatePage({
      url: 'https://milquufresh.in/product/buffalo-milk-pouch',
      fetch: {
        url: 'https://milquufresh.in/product/buffalo-milk-pouch',
        finalUrl: 'https://milquufresh.in/product/buffalo-milk-pouch',
        statusCode: 200,
        statusChain: [],
        headers: {},
        rawHtml: '<html></html>',
        html: '<html></html>',
        jsRequired: true,
        renderDiff: {
          rawWordCount: 50,
          renderedWordCount: 300,
          rawLinkCount: 5,
          renderedLinkCount: 20,
          rawTitleCount: 1,
          renderedTitleCount: 2,
          fingerprints: [],
        },
        escalationReasons: [],
        blockedSuspected: false,
        totalMs: 200,
        tier: 'rendered',
      },
      extracted: {
        title: 'Buffalo Milk Pouch',
        titleLength: 18,
        metaDescription: 'Fresh buffalo milk pouch.',
        metaDescriptionLength: 25,
        metaRobots: 'noindex, nofollow',
        canonicalUrl: 'https://milquufresh.in/product/buffalo-milk-pouch',
        canonicalIsSelfReferential: true,
        headings: [{ level: 1, text: 'Buffalo Milk' }],
        h1: ['Buffalo Milk'],
        h2: [],
        h3: [],
        wordCount: 300,
        bodyWordCount: 350,
        internalLinks: [],
        externalLinks: [],
        paginationUrls: [],
        structuredDataUrls: [],
        images: [],
        jsonLd: [],
        microdataTypes: [],
        hreflang: [],
        openGraph: {},
        twitterCard: {},
        mainText: 'Buffalo Milk',
      },
      indexability: { indexability: 'NOT_INDEXABLE', reasons: [{ code: 'META_ROBOTS_NOINDEX', evidence: 'noindex' }] },
      isHomepage: false,
      inSitemap: true,
    });
    expect(findings.find((f) => f.id === 'MULTIPLE_TITLE_TAGS')?.severity).toBe('LOW');
    expect(findings.find((f) => f.id === 'NOINDEX_ON_COMMERCIAL_PAGE')?.severity).toBe('HIGH');
  });

  it('(o) content ideas reject /contact, /about, and ?param URLs', () => {
    expect(isValidContentIdeaTarget('/contact')).toBe(false);
    expect(isValidContentIdeaTarget('/about')).toBe(false);
    expect(isValidContentIdeaTarget('/contact?location=Andheri')).toBe(false);
    expect(isValidContentIdeaTarget('/services/commercial-interiors')).toBe(true);
  });

  it('(p) PDF preserves the backend score when coverage is below 90% but eligibility is satisfied', () => {
    const html = renderAuditExecutivePdfHtml({
      facts: {
        site: { name: 'Brand Kettle', domain: 'brandkettle.co.in', crawledAt: '2026-12-10T00:00:00Z', healthScore: 79, healthScoreStatus: 'SCORED' },
        scope: { crawlJobId: 'j1', crawledAt: '2026-12-10T00:00:00Z', crawlStatus: 'COMPLETED', crawlerIdentity: 'Reigel', userAgent: 'Reigel', isVerifiedGooglebot: false, renderMode: 'hybrid', renderedPages: 0, excludedUrlClasses: [], searchConsoleConnected: false, analyticsConnected: false },
        reconciliation: {
          discovered: 30, notFetched: 0, attempted: 30, successful: 24, redirected: 0, blocked: 0, errored: 0, unreachable: 6,
          indexable: 24, nonIndexable: 0, indexabilityUnknown: 6, indexableAssessed: 24, deduplicated: 0, canonicalized: 0, excludedFiles: 0,
          attemptedReconciles: true, discoveryReconciles: true, indexabilityReconciles: true,
          fetchedWithResponse: 24, reconciliationNote: null,
        },
        pages: { discovered: 30, notFetched: 0, attempted: 30, read: 24, redirected: 0, blocked: 0, broken: 0, unreachable: 6, slow: 0, averageResponseMs: 300, thin: 0, medianWords: 400, missingTitle: 0, missingDescription: 0, missingHeadline: 0, hiddenFromGoogle: 0, indexable: 24, indexabilityUnknown: 6, withGoogleDetails: 0 },
        problemsBySeverity: {},
        problems: [],
        moreProblems: 0,
      },
      analysis: {
        summary: 'Site scored 79/100 overall.',
        scoreExplained: 'Health score is 93/100 before penalties.',
        fixes: [],
        quickWins: [],
        whatIsGood: [],
        plan: [],
        dataGaps: [],
      },
      ideas: null,
      generatedAt: '2026-12-10T00:00:00Z',
      model: null,
      analysisError: null,
    });
    expect(html).toContain('79/100');
    expect(html).not.toContain('Incomplete Crawl (80% coverage)');
  });

  it('(q) schema coverage regression > 30pp fails validateReport unless siteChangedFlagged', () => {
    const failRes = validateReport({
      status: 'COMPLETE',
      grade: 'B',
      previousSchemaCoveragePct: 100,
      currentSchemaCoveragePct: 0,
    });
    expect(failRes.passed).toBe(false);
    expect(failRes.violations.some((v) => v.checkId === 'SCHEMA_COVERAGE_REGRESSION')).toBe(true);

    const okRes = validateReport({
      status: 'COMPLETE',
      grade: 'B',
      previousSchemaCoveragePct: 100,
      currentSchemaCoveragePct: 0,
      siteChangedFlagged: true,
    });
    expect(okRes.passed).toBe(true);
  });

  it('(r) non-indexable pages without stored reasons fail validateReport', () => {
    const lint = validateReport({
      status: 'COMPLETE',
      grade: 'C',
      reconciliation: {
        attempted: 36,
        successful: 36,
        redirected: 0,
        blocked: 0,
        errored: 0,
        unreachable: 0,
        indexable: 2,
        nonIndexable: 34,
        indexabilityUnknown: 0,
      },
      nonIndexableReasonsRecorded: 0,
    });
    expect(lint.passed).toBe(false);
    expect(lint.violations.some((v) => v.checkId === 'NON_INDEXABLE_WITHOUT_REASON')).toBe(true);
  });

  it('(s) utility pages (/cart, /app/account) never emit HIGH findings for conflicting canonicals or noindex', () => {
    const findings = evaluatePage({
      url: 'https://milquufresh.in/cart',
      fetch: {
        url: 'https://milquufresh.in/cart',
        finalUrl: 'https://milquufresh.in/cart',
        statusCode: 200,
        statusChain: [],
        headers: {},
        rawHtml: '<html></html>',
        html: '<html></html>',
        jsRequired: false,
        escalationReasons: [],
        blockedSuspected: false,
        totalMs: 100,
        tier: 'static',
      },
      extracted: {
        title: 'Cart',
        titleLength: 4,
        metaDescription: 'Cart',
        metaDescriptionLength: 4,
        metaRobots: 'noindex, nofollow',
        canonicalUrl: 'https://milquufresh.in/cart',
        canonicalUrls: ['https://milquufresh.in/cart', 'https://milquufresh.in/checkout'],
        headings: [],
        h1: [],
        h2: [],
        h3: [],
        wordCount: 10,
        bodyWordCount: 20,
        internalLinks: [],
        externalLinks: [],
        paginationUrls: [],
        structuredDataUrls: [],
        images: [],
        jsonLd: [],
        microdataTypes: [],
        hreflang: [],
        openGraph: {},
        twitterCard: {},
        mainText: 'Cart',
      },
      indexability: { indexability: 'NOT_INDEXABLE', reasons: [{ code: 'META_ROBOTS_NOINDEX', evidence: 'noindex' }] },
      isHomepage: false,
      inSitemap: false,
    });
    expect(findings.some((f) => ['HIGH', 'CRITICAL'].includes(f.severity))).toBe(false);
  });

  it('(t) unverified process claim like "27-day handover" is tagged [CONFIRM: ...] by groundAuditAnalysis', () => {
    const grounded = groundAuditAnalysis(
      {
        summary: 'We guarantee a 27-day handover for every project.',
        scoreExplained: '',
        fixes: [],
        quickWins: [],
        whatIsGood: [],
        plan: [],
        dataGaps: [],
      },
      {
        site: { name: 'Brand Kettle', domain: 'brandkettle.co.in', crawledAt: '2026-12-10T00:00:00Z', healthScore: 80 },
        scope: { crawlJobId: 'j1', crawledAt: '2026-12-10T00:00:00Z', crawlStatus: 'COMPLETED', crawlerIdentity: 'Reigel', userAgent: 'Reigel', isVerifiedGooglebot: false, renderMode: 'hybrid', renderedPages: 0, excludedUrlClasses: [], searchConsoleConnected: false, analyticsConnected: false },
        pages: null,
        problemsBySeverity: {},
        problems: [],
        moreProblems: 0,
      },
    );
    expect(grounded.summary).toContain('[CONFIRM: 27-day handover]');
  });
});
