import { Test, TestingModule } from '@nestjs/testing';
import { IssueEngineService, DetectedIssueInput } from './issue-engine.service';
import { PrismaService } from '../../database/prisma.service';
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
    expect(thinContent).toBeDefined();
    expect(thinContent?.severity).toBe('MEDIUM');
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
});
