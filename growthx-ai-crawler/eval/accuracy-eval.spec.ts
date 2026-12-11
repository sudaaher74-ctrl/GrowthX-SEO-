import { evaluatePage } from '../src/modules/crawler/issue-rules';
import { computeIndexability } from '../src/modules/crawler/indexability';

interface EvalCase {
  name: string;
  platform: string;
  businessType: string;
  input: Parameters<typeof evaluatePage>[0];
  expectedIssues: string[];
  knownNonIssues: string[];
}

const EVAL_CASES: EvalCase[] = [
  {
    name: 'Shopify E-Commerce (clean product page)',
    platform: 'Shopify',
    businessType: 'e-commerce',
    input: {
      url: 'https://shop-example.com/products/beard-oil',
      fetch: { url: 'https://shop-example.com/products/beard-oil', finalUrl: 'https://shop-example.com/products/beard-oil', statusCode: 200, statusChain: [], headers: {}, rawHtml: '<html></html>', html: '<html></html>', jsRequired: false, escalationReasons: [], blockedSuspected: false, totalMs: 120, tier: 'static' },
      extracted: { title: 'Organic Beard Oil | Shop Example', titleLength: 31, metaDescription: 'Cold-pressed organic beard oil for daily grooming.', metaDescriptionLength: 50, canonicalUrl: 'https://shop-example.com/products/beard-oil', canonicalIsSelfReferential: true, headings: [{ level: 1, text: 'Organic Beard Oil' }], h1: ['Organic Beard Oil'], h2: [], h3: [], wordCount: 320, bodyWordCount: 410, internalLinks: [], externalLinks: [], paginationUrls: [], structuredDataUrls: [], images: [], jsonLd: [{ '@type': 'Product' }], microdataTypes: [], hreflang: [], openGraph: {}, twitterCard: {}, mainText: 'Organic Beard Oil' },
      indexability: computeIndexability({ statusCode: 200, robotsTxtAllows: true, canonicalUrl: 'https://shop-example.com/products/beard-oil', pageUrl: 'https://shop-example.com/products/beard-oil' }),
      isHomepage: false,
      inSitemap: true,
    },
    expectedIssues: [],
    knownNonIssues: ['MISSING_TITLE', 'LONG_TITLE', 'THIN_CONTENT', 'CANONICAL_POINTS_ELSEWHERE'],
  },
  {
    name: 'B2B Manufacturing (no public price, quote-only)',
    platform: 'WordPress',
    businessType: 'B2B',
    input: {
      url: 'https://b2b-valves.com/products/industrial-gate-valve',
      fetch: { url: 'https://b2b-valves.com/products/industrial-gate-valve', finalUrl: 'https://b2b-valves.com/products/industrial-gate-valve', statusCode: 200, statusChain: [], headers: {}, rawHtml: '<html></html>', html: '<html></html>', jsRequired: false, escalationReasons: [], blockedSuspected: false, totalMs: 140, tier: 'static' },
      extracted: { title: 'Industrial Gate Valve | B2B Valves', titleLength: 34, metaDescription: 'API 600 industrial gate valves for oil and gas.', metaDescriptionLength: 47, canonicalUrl: 'https://b2b-valves.com/products/industrial-gate-valve', canonicalIsSelfReferential: true, headings: [{ level: 1, text: 'Industrial Gate Valve' }], h1: ['Industrial Gate Valve'], h2: [], h3: [], wordCount: 280, bodyWordCount: 350, internalLinks: [], externalLinks: [], paginationUrls: [], structuredDataUrls: [], images: [], jsonLd: [], microdataTypes: [], hreflang: [], openGraph: {}, twitterCard: {}, mainText: 'Industrial Gate Valve' },
      indexability: computeIndexability({ statusCode: 200, robotsTxtAllows: true, canonicalUrl: 'https://b2b-valves.com/products/industrial-gate-valve', pageUrl: 'https://b2b-valves.com/products/industrial-gate-valve' }),
      isHomepage: false,
      inSitemap: true,
    },
    expectedIssues: [],
    knownNonIssues: ['SCHEMA_PRODUCT_OFFERS', 'THIN_CONTENT'],
  },
  {
    name: 'Local Service (www vs apex canonical)',
    platform: 'Custom',
    businessType: 'local_service',
    input: {
      url: 'https://www.local-interiors.in/',
      fetch: { url: 'https://www.local-interiors.in/', finalUrl: 'https://www.local-interiors.in/', statusCode: 200, statusChain: [], headers: {}, rawHtml: '<html></html>', html: '<html></html>', jsRequired: false, escalationReasons: [], blockedSuspected: false, totalMs: 100, tier: 'static' },
      extracted: { title: 'Local Interiors | Commercial Design', titleLength: 35, metaDescription: 'Commercial interior design services.', metaDescriptionLength: 36, canonicalUrl: 'https://local-interiors.in/', canonicalIsSelfReferential: false, headings: [{ level: 1, text: 'Local Interiors' }], h1: ['Local Interiors'], h2: [], h3: [], wordCount: 400, bodyWordCount: 480, internalLinks: [], externalLinks: [], paginationUrls: [], structuredDataUrls: [], images: [], jsonLd: [], microdataTypes: [], hreflang: [], openGraph: {}, twitterCard: {}, mainText: 'Local Interiors' },
      indexability: computeIndexability({ statusCode: 200, robotsTxtAllows: true, canonicalUrl: 'https://local-interiors.in/', pageUrl: 'https://www.local-interiors.in/' }),
      isHomepage: true,
      inSitemap: true,
    },
    expectedIssues: [],
    knownNonIssues: ['CANONICAL_POINTS_ELSEWHERE', 'CANONICAL_HOST_MISMATCH'],
  },
  {
    name: 'Next.js SPA (identical JS-only repeated title + raw/rendered diff)',
    platform: 'Next.js SPA',
    businessType: 'SaaS',
    input: {
      url: 'https://saas-app.io/features',
      fetch: { url: 'https://saas-app.io/features', finalUrl: 'https://saas-app.io/features', statusCode: 200, statusChain: [], headers: {}, rawHtml: '<html></html>', html: '<html></html>', jsRequired: true, renderDiff: { rawWordCount: 120, renderedWordCount: 420, rawLinkCount: 8, renderedLinkCount: 24, rawTitle: 'Features', renderedTitle: 'Features | SaaS App', rawTitleCount: 1, renderedTitleCount: 2, fingerprints: [] }, escalationReasons: [], blockedSuspected: false, totalMs: 180, tier: 'rendered' },
      extracted: { title: 'Features | SaaS App', titleLength: 19, metaDescription: 'Platform features overview.', metaDescriptionLength: 27, canonicalUrl: 'https://saas-app.io/features', canonicalIsSelfReferential: true, headings: [{ level: 1, text: 'Features' }], h1: ['Features'], h2: [], h3: [], wordCount: 420, bodyWordCount: 500, internalLinks: [], externalLinks: [], paginationUrls: [], structuredDataUrls: [], images: [], jsonLd: [], microdataTypes: [], hreflang: [], openGraph: {}, twitterCard: {}, mainText: 'Features' },
      indexability: computeIndexability({ statusCode: 200, robotsTxtAllows: true, canonicalUrl: 'https://saas-app.io/features', pageUrl: 'https://saas-app.io/features' }),
      isHomepage: false,
      inSitemap: true,
    },
    expectedIssues: ['RAW_RENDERED_HEAD_DIFFER', 'MULTIPLE_TITLE_TAGS'],
    knownNonIssues: ['MISSING_TITLE', 'MISSING_H1'],
  },
  {
    name: 'Content Site (WordPress blog post missing H1)',
    platform: 'WordPress',
    businessType: 'publisher',
    input: {
      url: 'https://blog-site.com/2026/seo-guide',
      fetch: { url: 'https://blog-site.com/2026/seo-guide', finalUrl: 'https://blog-site.com/2026/seo-guide', statusCode: 200, statusChain: [], headers: {}, rawHtml: '<html></html>', html: '<html></html>', jsRequired: false, escalationReasons: [], blockedSuspected: false, totalMs: 110, tier: 'static' },
      extracted: { title: 'Complete SEO Guide 2026', titleLength: 23, metaDescription: 'Step-by-step SEO guide for 2026.', metaDescriptionLength: 32, canonicalUrl: 'https://blog-site.com/2026/seo-guide', canonicalIsSelfReferential: true, headings: [], h1: [], h2: [], h3: [], wordCount: 950, bodyWordCount: 1100, internalLinks: [], externalLinks: [], paginationUrls: [], structuredDataUrls: [], images: [], jsonLd: [], microdataTypes: [], hreflang: [], openGraph: {}, twitterCard: {}, mainText: 'SEO guide' },
      indexability: computeIndexability({ statusCode: 200, robotsTxtAllows: true, canonicalUrl: 'https://blog-site.com/2026/seo-guide', pageUrl: 'https://blog-site.com/2026/seo-guide' }),
      isHomepage: false,
      inSitemap: true,
    },
    expectedIssues: ['MISSING_H1'],
    knownNonIssues: ['THIN_CONTENT', 'MISSING_TITLE'],
  },
];

describe('Multi-Platform Accuracy Evaluation (/eval)', () => {
  it('achieves >= 95% precision and 0 false High findings across all platforms', () => {
    let tp = 0;
    let fp = 0;
    let fn = 0;
    let falseHigh = 0;

    for (const c of EVAL_CASES) {
      const findings = evaluatePage(c.input);
      const ids = new Set(findings.map((f) => f.id));
      for (const exp of c.expectedIssues) {
        if (ids.has(exp)) tp++;
        else fn++;
      }
      for (const non of c.knownNonIssues) {
        if (ids.has(non)) {
          fp++;
          const f = findings.find((x) => x.id === non);
          if (f && ['HIGH', 'CRITICAL'].includes(f.severity)) falseHigh++;
        }
      }
    }

    const precision = tp + fp === 0 ? 1 : tp / (tp + fp);
    const recall = tp + fn === 0 ? 1 : tp / (tp + fn);
    expect(precision).toBeGreaterThanOrEqual(0.95);
    expect(recall).toBeGreaterThanOrEqual(0.95);
    expect(falseHigh).toBe(0);
  });
});
