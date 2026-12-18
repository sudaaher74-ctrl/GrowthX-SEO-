import { Test, TestingModule } from '@nestjs/testing';
import { IssueEngineService, DetectedIssueInput } from './issue-engine.service';
import { PrismaService } from '../../database/prisma.service';
import { HtmlExtractorService } from '../extractor/html-extractor.service';
import * as cheerio from 'cheerio';
import type { IndexabilityReasonCode } from '../crawler/indexability';

describe('IssueEngineService', () => {
  let service: IssueEngineService;

  const mockPrisma = {
    issue: {
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({ id: 'issue_1' }),
    },
    page: {
      findFirst: jest.fn().mockResolvedValue(null),
    },
    crawlJob: {
      update: jest.fn().mockResolvedValue({}),
    },
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    mockPrisma.issue.findFirst.mockResolvedValue(null);
    mockPrisma.page.findFirst.mockResolvedValue(null);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        IssueEngineService,
        { provide: PrismaService, useValue: mockPrisma },
      ],
    }).compile();

    service = module.get<IssueEngineService>(IssueEngineService);
  });

  it('treats a wide title as editorial advice without a fixed character target', async () => {
    const title = 'Commercial interior design and tailored office fit out services for growing teams in India';
    const html = `<html><head><title>${title}</title><meta name="description" content="Interior services"></head><body><h1>Interiors</h1></body></html>`;
    const issues = await service.evaluateAndPersistIssues(
      'job', 'project', 'site', 'page', 'https://example.com/services', 200, [], html, cheerio.load(html),
      { title, metaDescription: 'Interior services', canonicalUrl: 'https://example.com/services', h1: ['Interiors'], h2: [], h3: [], robotsMeta: '' } as any,
      [], { internalCount: 1, externalCount: 0, brokenAnchors: [], nofollowLinks: [] } as any,
      { wordCount: 400, headingStructureErrors: [] } as any, [], false, true, 'SERVICE',
    );
    const finding = issues.find(issue => issue.issueType === 'LONG_TITLE');
    expect(finding).toMatchObject({ severity: 'LOW', confidence: 'ADVISORY' });
    expect(finding?.recommendation).not.toMatch(/under \d+ characters/i);
    expect(finding?.impact).toContain('not measured');
  });

  it.each([
    ['/catalog', '', [], true],
    ['/app', '', [], true],
    ['/catalog', 'noindex, follow', [], false],
    ['/shop', '', ['X_ROBOTS_TAG_NOINDEX'], false],
  ] as Array<[string, string, IndexabilityReasonCode[], boolean]>)('checks missing canonical for %s with robots %s and reasons %j', async (path, robotsMeta, reasons, expected) => {
    const html = '<html><head><title>Catalog</title></head><body></body></html>';
    const issues = await service.evaluateAndPersistIssues(
      'job', 'project', 'site', 'page', `https://example.com${path}`, 200, [], html, cheerio.load(html),
      { title: 'Catalog', h1: [], h2: [], h3: [], robotsMeta } as any, [],
      { internalCount: 1, externalCount: 0, brokenAnchors: [], nofollowLinks: [] } as any,
      { wordCount: 300, headingStructureErrors: [] } as any, [], false, true, 'OTHER', undefined, reasons,
    );
    expect(issues.some((issue) => issue.issueType === 'MISSING_CANONICAL')).toBe(expected);
  });

  it('detects missing title, thin content, and sets proper severity', async () => {
    const htmlData: any = {
      title: '', // Missing title
      metaDescription: 'A valid description.',
      canonicalUrl: 'https://growthx.ai/test-page',
      h1: ['Main Heading'],
      h2: [],
      h3: [],
      robotsMeta: '',
    };
    const images: any[] = [];
    const links: any = { internalCount: 2, externalCount: 1, brokenAnchors: [], nofollowLinks: [] };
    const content: any = { wordCount: 80, readingTimeMin: 0.4, duplicateScore: 0, headingStructureErrors: [], extractionMethod: 'semantic_region', mainContentSelector: 'main', boilerplatePercentage: 10 };
    const schemas: any[] = [];

    const issues: DetectedIssueInput[] = await service.evaluateAndPersistIssues(
      'job_123',
      'proj_1',
      'site_1',
      'page_456',
      'https://growthx.ai/test-page',
      200,
      ['https://growthx.ai/test-page'],
      '<html></html>',
      cheerio.load('<html></html>'),
      htmlData,
      images,
      links,
      content,
      schemas,
      true,
      true,
      'BLOG'
    );

    const missingTitle = issues.find((i) => i.issueType === 'MISSING_TITLE');
    expect(missingTitle).toBeDefined();
    expect(missingTitle?.severity).toBe('HIGH');
    expect(missingTitle?.confidence).toBe('CONFIRMED');

    const thinContent = issues.find((i) => i.issueType === 'THIN_CONTENT');
    // A single short page has no same-site cohort evidence yet.
    expect(thinContent).toBeUndefined();
  });

  it('marks multiple H1s as LOW advisory rather than high or critical', async () => {
    const htmlData: any = {
      title: 'Valid Page Title Here',
      metaDescription: 'Valid description for page.',
      canonicalUrl: 'https://growthx.ai/page',
      h1: ['First Heading', 'Second Heading'],
      h2: [],
      h3: [],
      robotsMeta: '',
    };
    const content: any = { wordCount: 400, readingTimeMin: 2, duplicateScore: 0, headingStructureErrors: [] };

    const issues = await service.evaluateAndPersistIssues(
      'job_123',
      'proj_1',
      'site_1',
      'page_456',
      'https://growthx.ai/page',
      200,
      ['https://growthx.ai/page'],
      '<html></html>',
      cheerio.load('<html></html>'),
      htmlData,
      [],
      { internalCount: 2, externalCount: 0 } as any,
      content,
      [],
      true,
      true,
      'BLOG'
    );

    const multH1 = issues.find((i) => i.issueType === 'MULTIPLE_H1');
    expect(multH1).toBeDefined();
    expect(multH1?.severity).toBe('LOW');
    expect(multH1?.confidence).toBe('ADVISORY');
    expect(multH1?.evidence).toContain('First Heading');
  });

  it('does NOT flag a contact page with 40 words as thin content', async () => {
    const htmlData: any = {
      title: 'Contact Us - Aiva',
      metaDescription: 'Get in touch with Aiva today.',
      canonicalUrl: 'https://aivaenterprises.com/contact',
      h1: ['Contact Us'],
      h2: [],
      h3: [],
      robotsMeta: '',
    };
    const content: any = { wordCount: 45, readingTimeMin: 0.2, duplicateScore: 0, headingStructureErrors: [] };

    const issues = await service.evaluateAndPersistIssues(
      'job_123',
      'proj_1',
      'site_1',
      'page_456',
      'https://aivaenterprises.com/contact',
      200,
      ['https://aivaenterprises.com/contact'],
      '<html></html>',
      cheerio.load('<html></html>'),
      htmlData,
      [],
      { internalCount: 1, externalCount: 0 } as any,
      content,
      [],
      true,
      true,
      'CONTACT'
    );

    const thin = issues.find((i) => i.issueType === 'THIN_CONTENT');
    expect(thin).toBeUndefined();
  });

  it('deduplicates issues so the same issue is not persisted twice', async () => {
    mockPrisma.issue.findFirst.mockResolvedValueOnce({ id: 'already_existing' });

    const htmlData: any = {
      title: '',
      metaDescription: '',
      canonicalUrl: '',
      h1: [],
      h2: [],
      h3: [],
      robotsMeta: '',
    };
    const content: any = { wordCount: 400, readingTimeMin: 2, duplicateScore: 0, headingStructureErrors: [] };

    await service.evaluateAndPersistIssues(
      'job_123',
      'proj_1',
      'site_1',
      'page_456',
      'https://growthx.ai/p',
      200,
      ['https://growthx.ai/p'],
      '<html></html>',
      cheerio.load('<html></html>'),
      htmlData,
      [],
      { internalCount: 0, externalCount: 0 } as any,
      content,
      [],
      true,
      true,
      'BLOG'
    );

    // The mock returned an existing row for the first check, so create was not called for that duplicate
    expect(mockPrisma.issue.create).not.toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ dedupKey: 'https://growthx.ai/p::MISSING_TITLE' }),
    }));
  });

  it('distinguishes a clean noindex directive from conflicting index + noindex directives', async () => {
    const baseData: any = {
      title: 'Valid Page Title For Testing',
      metaDescription: 'Valid meta description for testing.',
      canonicalUrl: 'https://example.com/cart',
      h1: ['Shopping Cart'],
      h2: [],
      h3: [],
    };
    const content: any = { wordCount: 400, readingTimeMin: 2, duplicateScore: 0, headingStructureErrors: [] };

    const cleanNoindex = await service.evaluateAndPersistIssues(
      'job_1', 'proj_1', 'site_1', 'page_1', 'https://example.com/cart', 200,
      ['https://example.com/cart'], '<html></html>', cheerio.load('<html></html>'),
      { ...baseData, robotsMeta: 'noindex, follow' },
      [], { internalCount: 1, externalCount: 0 } as any, content, [], true, true, 'OTHER',
    );
    expect(cleanNoindex.some((i) => i.issueType === 'NOINDEX_DETECTED')).toBe(true);
    expect(cleanNoindex.some((i) => i.issueType === 'INCORRECT_ROBOTS')).toBe(false);

    const conflicting = await service.evaluateAndPersistIssues(
      'job_2', 'proj_1', 'site_1', 'page_2', 'https://example.com/cart', 200,
      ['https://example.com/cart'], '<html></html>', cheerio.load('<html></html>'),
      { ...baseData, robotsMeta: 'index, follow, noindex' },
      [], { internalCount: 1, externalCount: 0 } as any, content, [], true, true, 'OTHER',
    );
    expect(conflicting.some((i) => i.issueType === 'NOINDEX_DETECTED')).toBe(true);
    expect(conflicting.some((i) => i.issueType === 'INCORRECT_ROBOTS')).toBe(true);
  });

  it('detects multiple title tags, multiple meta descriptions, short meta description, duplicate meta description, and nofollow meta', async () => {
    mockPrisma.page.findFirst.mockImplementation(async ({ where }: any) => {
      if (where?.metaDescription) return { url: 'https://example.com/other-page' };
      return null;
    });

    const htmlData: any = {
      title: 'Fallback Title For Page Testing',
      titles: ['Fallback Title For Page Testing', 'Hydrated Title For Page'],
      metaDescription: 'Too short description.',
      metaDescriptions: ['Too short description.', 'Second description injected later.'],
      canonicalUrl: 'https://example.com/page',
      h1: ['Main Heading'],
      h2: [],
      h3: [],
      robotsMeta: 'index, nofollow',
    };
    const content: any = { wordCount: 400, readingTimeMin: 2, duplicateScore: 0, headingStructureErrors: [] };

    const issues = await service.evaluateAndPersistIssues(
      'job_multi', 'proj_1', 'site_1', 'page_multi', 'https://example.com/page', 200,
      ['https://example.com/page'], '<html></html>', cheerio.load('<html></html>'),
      htmlData, [], { internalCount: 2, externalCount: 0 } as any, content, [], true, true, 'BLOG',
    );

    const types = issues.map((i) => i.issueType);
    expect(types).toEqual(
      expect.arrayContaining([
        'MULTIPLE_TITLE_TAGS',
        'MULTIPLE_META_DESCRIPTIONS',
        'SHORT_META_DESCRIPTION',
        'DUPLICATE_META_DESCRIPTION',
        'NOFOLLOW_META_DETECTED',
      ]),
    );
    expect(issues.find((i) => i.issueType === 'MULTIPLE_TITLE_TAGS')?.severity).toBe('HIGH');
    expect(issues.find((i) => i.issueType === 'MULTIPLE_META_DESCRIPTIONS')?.severity).toBe('HIGH');
    expect(issues.find((i) => i.issueType === 'SHORT_META_DESCRIPTION')?.severity).toBe('LOW');
    expect(issues.find((i) => i.issueType === 'DUPLICATE_META_DESCRIPTION')?.severity).toBe('MEDIUM');
    expect(issues.find((i) => i.issueType === 'NOFOLLOW_META_DETECTED')?.severity).toBe('MEDIUM');
  });

  it('suppresses phantom missing tag issues on non-200 responses (e.g. 404)', async () => {
    const htmlData: any = {
      title: '',
      metaDescription: '',
      h1: [],
      h2: [],
      h3: [],
      canonicalUrl: undefined,
    };
    const content: any = { wordCount: 0, readingTimeMin: 0, headingStructureErrors: [] };

    const issues = await service.evaluateAndPersistIssues(
      'job_404', 'proj_1', 'site_1', 'page_404', 'https://example.com/missing', 404,
      ['https://example.com/missing'], '<html>404 Not Found</html>', cheerio.load('<html>404 Not Found</html>'),
      htmlData, [], { internalCount: 0, externalCount: 0 } as any, content, [], false, true, 'OTHER',
    );

    const types = issues.map((i) => i.issueType);
    expect(types).toContain('BROKEN_LINK_4XX');
    expect(types).not.toContain('MISSING_TITLE');
    expect(types).not.toContain('MISSING_META_DESCRIPTION');
    expect(types).not.toContain('MISSING_H1');
  });

  it('treats Cloudflare email-protection crawler 404s as browser verification, not redirect instructions', async () => {
    const htmlData: any = { title: '', metaDescription: '', h1: [], h2: [], h3: [] };
    const content: any = { wordCount: 0, readingTimeMin: 0, headingStructureErrors: [] };
    const issues = await service.evaluateAndPersistIssues(
      'job_email_404', 'proj_1', 'site_1', 'page_email_404',
      'https://reigel.in/cdn-cgi/l/email-protection', 404,
      ['https://reigel.in/cdn-cgi/l/email-protection'], '<html>404</html>', cheerio.load('<html>404</html>'),
      htmlData, [], { internalCount: 0, externalCount: 0 } as any, content, [], false, true, 'OTHER',
    );
    const issue = issues.find((i) => i.issueType === 'BROKEN_LINK_4XX');
    expect(issue).toMatchObject({ severity: 'LOW', confidence: 'ADVISORY' });
    expect(issue?.recommendation).toMatch(/test the original email link in a normal browser/i);
    expect(issue?.recommendation).toMatch(/do not add a redirect/i);
    expect(issue?.impact).toMatch(/unknown/i);
  });

  it('downgrades NOINDEX_DETECTED to LOW advisory on utility paths like /cart or /app/cart', async () => {
    const htmlData: any = {
      title: 'Cart - My Store',
      metaDescription: 'Your shopping cart contents',
      h1: ['Shopping Cart'],
      h2: [],
      h3: [],
      robotsMeta: 'noindex, nofollow',
    };
    const content: any = { wordCount: 150, readingTimeMin: 1, headingStructureErrors: [] };

    const issues = await service.evaluateAndPersistIssues(
      'job_cart', 'proj_1', 'site_1', 'page_cart', 'https://example.com/app/cart', 200,
      ['https://example.com/app/cart'], '<html>Cart</html>', cheerio.load('<html>Cart</html>'),
      htmlData, [], { internalCount: 2, externalCount: 0 } as any, content, [], false, true, 'OTHER',
    );

    const noindexIssue = issues.find((i) => i.issueType === 'NOINDEX_DETECTED');
    expect(noindexIssue).toBeDefined();
    expect(noindexIssue?.severity).toBe('LOW');
    expect(noindexIssue?.confidence).toBe('ADVISORY');
    expect(noindexIssue?.aiFixAvailable).toBe(false);
  });

  it.each([401, 403, 429])(
    'raises FETCH_BLOCKED_SUSPECTED (not BROKEN_LINK_4XX) for firewall/rate-limit HTTP %s',
    async (statusCode) => {
      const htmlData: any = { title: 'Access Denied', metaDescription: '', h1: [], h2: [], h3: [] };
      const content: any = { wordCount: 5, readingTimeMin: 0, headingStructureErrors: [] };

      const issues = await service.evaluateAndPersistIssues(
        'job_waf', 'proj_1', 'site_1', 'page_waf', 'https://example.com/product/a', statusCode,
        ['https://example.com/product/a'], '<html>Access Denied</html>', cheerio.load('<html>Access Denied</html>'),
        htmlData, [], { internalCount: 0, externalCount: 0 } as any, content, [], false, true, 'PRODUCT',
      );

      const types = issues.map((i) => i.issueType);
      expect(types).toContain('FETCH_BLOCKED_SUSPECTED');
      expect(types).not.toContain('BROKEN_LINK_4XX');
      expect(types).not.toContain('MISSING_TITLE');
    },
  );

  it('recognizes Shopify logo-image H1s and ARIA role=heading level 1 without raising false MISSING_H1', async () => {
    const extractor = new HtmlExtractorService();
    const shopifyHtml =
      '<!doctype html><html><head><title>Bianca Home Premium Bedsheets Store</title>' +
      '<meta name="description" content="Explore luxury 400 TC cotton bedsheets, quilts, and home furnishings delivered across India.">' +
      '<link rel="canonical" href="https://biancahome.com/"></head>' +
      '<body><header><h1><a href="/"><img src="/logo.png" alt="Bianca Home" /></a></h1></header><main><p>Welcome to Bianca Home.</p></main></body></html>';
    const $ = cheerio.load(shopifyHtml);
    const extracted = extractor.extract($, 'https://biancahome.com/');

    expect(extracted.h1).toEqual(['Bianca Home']);
    expect(extracted.htmlParsedOk).toBe(true);

    const issues = await service.evaluateAndPersistIssues(
      'job_shopify', 'proj_1', 'site_1', 'page_home', 'https://biancahome.com/', 200,
      ['https://biancahome.com/'], shopifyHtml, $, extracted, [],
      { internalCount: 10, externalCount: 2, brokenAnchors: [], nofollowLinks: [] } as any,
      { wordCount: 400, readingTimeMin: 2, duplicateScore: 0, headingStructureErrors: [] } as any,
      [], true, true, 'HOME',
    );
    expect(issues.some((i) => i.issueType === 'MISSING_H1')).toBe(false);

    // Also verify ARIA role="heading" aria-level="1"
    const ariaHtml = '<html><head><title>Collection</title></head><body><div role="heading" aria-level="1">Cotton Bedsheets</div></body></html>';
    const ariaExtracted = extractor.extract(cheerio.load(ariaHtml), 'https://biancahome.com/collections/bedsheets');
    expect(ariaExtracted.h1).toEqual(['Cotton Bedsheets']);
  });

  it('labels empty/unparseable HTTP 200 responses as PARSE_OR_RENDER_INCOMPLETE instead of claiming missing title, description, or H1', async () => {
    const htmlData: any = { title: '', metaDescription: '', h1: [], h2: [], h3: [], htmlParsedOk: false, parseFailureReason: 'Empty body' };
    const content: any = { wordCount: 0, readingTimeMin: 0, headingStructureErrors: [] };

    const issues = await service.evaluateAndPersistIssues(
      'job_empty', 'proj_1', 'site_1', 'page_empty', 'https://biancahome.com/blank', 200,
      ['https://biancahome.com/blank'], '', cheerio.load(''), htmlData, [],
      { internalCount: 0, externalCount: 0 } as any, content, [], false, true, 'OTHER',
    );

    const types = issues.map((i) => i.issueType);
    expect(types).toContain('PARSE_OR_RENDER_INCOMPLETE');
    expect(types).not.toContain('MISSING_TITLE');
    expect(types).not.toContain('MISSING_META_DESCRIPTION');
    expect(types).not.toContain('MISSING_H1');
  });

  it('skips missing title/description/H1/thin alerts on Shopify variant/filter URLs and canonicalized-elsewhere URLs', async () => {
    const html = '<html><head><link rel="canonical" href="https://biancahome.com/products/cotton-set"></head><body><main>Variant</main></body></html>';
    const htmlData: any = {
      title: '',
      metaDescription: '',
      canonicalUrl: 'https://biancahome.com/products/cotton-set',
      canonicalUrls: ['https://biancahome.com/products/cotton-set'],
      h1: [],
      h2: [],
      h3: [],
      htmlParsedOk: true,
    };
    const content: any = { wordCount: 12, readingTimeMin: 0.1, headingStructureErrors: [] };

    const variantIssues = await service.evaluateAndPersistIssues(
      'job_var', 'proj_1', 'site_1', 'page_var', 'https://biancahome.com/products/cotton-set?variant=445566&sort_by=price-ascending', 200,
      [], html, cheerio.load(html), htmlData, [], { internalCount: 1, externalCount: 0 } as any, content, [], false, true, 'PRODUCT',
    );
    const variantTypes = variantIssues.map((i) => i.issueType);
    expect(variantTypes).not.toContain('MISSING_TITLE');
    expect(variantTypes).not.toContain('MISSING_META_DESCRIPTION');
    expect(variantTypes).not.toContain('MISSING_H1');
    expect(variantTypes).not.toContain('THIN_CONTENT');

    const canonicalizedIssues = await service.evaluateAndPersistIssues(
      'job_can', 'proj_1', 'site_1', 'page_can', 'https://biancahome.com/collections/bedsheets/products/cotton-set', 200,
      [], html, cheerio.load(html), htmlData, [], { internalCount: 1, externalCount: 0 } as any, content, [], false, true, 'PRODUCT',
    );
    const canonTypes = canonicalizedIssues.map((i) => i.issueType);
    expect(canonTypes).not.toContain('MISSING_TITLE');
    expect(canonTypes).not.toContain('MISSING_META_DESCRIPTION');
    expect(canonTypes).not.toContain('MISSING_H1');
    expect(canonTypes).not.toContain('THIN_CONTENT');
    expect(canonTypes).toContain('CANONICAL_POINTS_ELSEWHERE');
  });
});

describe('template content reconciliation', () => {
  it('replaces only the selected crawl findings and stores cohort evidence', async () => {
    const tx = { issue:{deleteMany:jest.fn().mockResolvedValue({count:2}),createMany:jest.fn().mockResolvedValue({count:1})} };
    const prisma = {
      page:{findMany:jest.fn().mockResolvedValue([40,400,500].map((wordCount,i)=>({id:`page-${i}`,url:`https://example.test/${i}`,pageType:'SERVICE',wordCount,statusCode:200,indexability:'INDEXABLE',blockedSuspected:false,fetchErrorKind:null})))},
      website:{findUnique:jest.fn().mockResolvedValue({projectId:'project-a'})},
      $transaction:jest.fn(async callback=>callback(tx)),
    };
    await new IssueEngineService(prisma as any).reconcileTemplateContent('crawl-a','website-a');
    expect(prisma.page.findMany).toHaveBeenCalledWith(expect.objectContaining({where:{crawlJobId:'crawl-a'}}));
    expect(tx.issue.deleteMany).toHaveBeenCalledWith({where:{crawlJobId:'crawl-a',issueType:'THIN_CONTENT'}});
    const data=tx.issue.createMany.mock.calls[0][0].data;
    expect(data).toHaveLength(1);
    expect(data[0]).toMatchObject({crawlJobId:'crawl-a',projectId:'project-a',pageId:'page-0',severity:'LOW',confidence:'LIKELY'});
    expect(JSON.parse(data[0].evidence)).toMatchObject({medianWords:400,wordCount:40,cohortSize:3});
  });
});
