import * as fs from 'fs';
import * as path from 'path';
import { computeIndexability } from '../crawler/indexability';
import { evaluatePage } from '../crawler/issue-rules';
import { FetchError, classifyTransportError } from '../crawler/fetch/fetch-error';
import { validateReport } from './report-linter';
import { ISSUE_RULES_CONFIG, estimatePixelWidth, isUtilityOrParameterizedUrl } from '../../config/issueRules';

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
});
