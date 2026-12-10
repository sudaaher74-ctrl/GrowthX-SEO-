import { AuditV2Phase6Service } from './audit-v2-phase6.service';

describe('Audit V2 coverage-aware crawl comparison', () => {
  it('verifies duplicate titles only when the crawl can compare the complete eligible page population', async () => {
    const run = (id: string, createdAt: string, pagesCrawled: number, pagesDiscovered: number) => ({
      id,
      depthLimit: 5,
      pageLimit: 50,
      pagesCrawled,
      pagesDiscovered,
      healthScore: 80,
      finishedAt: new Date(createdAt),
      createdAt: new Date(createdAt),
    });
    const currentPages = [
      { url: 'https://example.com/page-a', finalUrl: 'https://example.com/page-a', statusCode: 200, blockedSuspected: false, fetchErrorKind: null, title: 'Unique title A', metaDescription: 'Unique description A', h1: ['A'], indexability: 'INDEXABLE', robotsMeta: null, canonicalUrl: 'https://example.com/page-a', pageIntent: 'SERVICE' },
      { url: 'https://example.com/page-b', finalUrl: 'https://example.com/page-b', statusCode: 200, blockedSuspected: false, fetchErrorKind: null, title: 'Unique title B', metaDescription: 'Unique description B', h1: ['B'], indexability: 'INDEXABLE', robotsMeta: null, canonicalUrl: 'https://example.com/page-b', pageIntent: 'SERVICE' },
    ];
    const prisma: any = {
      website: { findFirst: jest.fn().mockResolvedValue({ id: 'website-1' }) },
      crawlJob: { findFirst: jest.fn(async ({ where }: any) =>
        where.id === 'run-current' ? run('run-current', '2026-12-10T00:00:00Z', 2, 2) : run('run-previous', '2026-12-09T00:00:00Z', 2, 2),
      ) },
      issue: { findMany: jest.fn(async ({ where }: any) => where.crawlJobId === 'run-previous'
        ? [{ issueType: 'DUPLICATE_TITLE', affectedUrl: 'https://example.com/page-a', evidence: 'shared title' }]
        : [],
      ) },
      page: { findMany: jest.fn(async ({ where }: any) => where.crawlJobId === 'run-current' ? currentPages : []) },
    };

    const complete = await new AuditV2Phase6Service(prisma).computeReauditDiff('project-1', 'run-current');
    expect(complete.currentCrawlId).toBe('run-current');
    expect(complete.previousCrawlId).toBe('run-previous');
    expect(complete.fixed).toEqual([{ issueType: 'DUPLICATE_TITLE', affectedUrl: 'https://example.com/page-a', evidence: 'shared title' }]);

    prisma.crawlJob.findFirst.mockImplementation(async ({ where }: any) =>
      where.id === 'run-current' ? run('run-current', '2026-12-10T00:00:00Z', 2, 3) : run('run-previous', '2026-12-09T00:00:00Z', 2, 2),
    );
    const partial = await new AuditV2Phase6Service(prisma).computeReauditDiff('project-1', 'run-current');
    expect(partial.fixed).toHaveLength(0);
    expect(partial.unableToVerify?.[0].reason).toMatch(/lacks passing evidence/i);
  });

  it('only marks a disappeared finding fixed when the same check has passing evidence', () => {
    const service = new AuditV2Phase6Service({} as any);
    const previous = [{ issueType: 'MISSING_TITLE', affectedUrl: 'https://example.com/page' }];
    const currentRead = new Set(['https://example.com/page']);
    const withoutTitleEvidence = service.diffIssueSets('run-b', 'run-a', [], previous, currentRead);
    expect(withoutTitleEvidence.fixed).toHaveLength(0);
    expect(withoutTitleEvidence.unableToVerify?.[0].reason).toMatch(/lacks passing evidence for this exact check/i);

    const withTitleEvidence = service.diffIssueSets(
      'run-b',
      'run-a',
      [],
      previous,
      currentRead,
      new Map([['https://example.com/page', new Set(['MISSING_TITLE'])]]),
    );
    expect(withTitleEvidence.fixed).toHaveLength(1);
    expect(withTitleEvidence.unableToVerify).toHaveLength(0);
  });

  it('normalizes equivalent URLs and never calls disappeared findings fixed without readable evidence', () => {
    const service = new AuditV2Phase6Service({} as any);
    const result = service.diffIssueSets(
      'run-b',
      'run-a',
      [{ issueType: 'MISSING_TITLE', affectedUrl: 'https://www.example.com/page/' }],
      [
        { issueType: 'MISSING_TITLE', affectedUrl: 'http://example.com/page' },
        { issueType: 'MISSING_META_DESCRIPTION', affectedUrl: 'https://example.com/skipped' },
      ],
    );
    expect(result.stillBroken).toHaveLength(1);
    expect(result.fixed).toHaveLength(0);
    expect(result.unableToVerify).toHaveLength(1);
  });

  it('shows a score increase beside reduced readable coverage and marks unfetched issues unverifiable', async () => {
    const pagesA = [
      ...Array.from({ length: 32 }, (_, i) => ({ url: `https://aivaenterprises.com/p-${i}`, finalUrl: `https://aivaenterprises.com/p-${i}`, statusCode: 200, blockedSuspected: false, fetchErrorKind: null, statusChain: [] })),
      ...Array.from({ length: 3 }, (_, i) => ({ url: `https://aivaenterprises.com/r-${i}`, finalUrl: `https://aivaenterprises.com/final-${i}`, statusCode: 301, blockedSuspected: false, fetchErrorKind: null, statusChain: [{ status: 301 }] })),
    ];
    const pagesB = [
      ...Array.from({ length: 12 }, (_, i) => ({ url: `https://aivaenterprises.com/p-${i}`, finalUrl: `https://aivaenterprises.com/p-${i}`, statusCode: 200, blockedSuspected: false, fetchErrorKind: null, statusChain: [] })),
      ...Array.from({ length: 23 }, (_, i) => ({ url: `https://aivaenterprises.com/r-${i}`, finalUrl: `https://aivaenterprises.com/new-final-${i}`, statusCode: 301, blockedSuspected: false, fetchErrorKind: null, statusChain: [{ status: 301 }] })),
    ];
    const prisma: any = {
      website: { findFirst: jest.fn().mockResolvedValue({ id: 'website-aiva' }) },
      crawlJob: { findMany: jest.fn().mockResolvedValue([
        { id: 'run-b', depthLimit: 5, pageLimit: 50, pagesCrawled: 35, pagesDiscovered: 43, healthScore: 93, finishedAt: new Date('2026-12-10T00:00:00Z'), createdAt: new Date('2026-12-09T23:00:00Z') },
        { id: 'run-a', depthLimit: 5, pageLimit: 50, pagesCrawled: 35, pagesDiscovered: 43, healthScore: 57, finishedAt: new Date('2026-12-03T00:00:00Z'), createdAt: new Date('2026-12-02T23:00:00Z') },
      ]) },
      issue: { findMany: jest.fn(async ({ where }: any) => where.crawlJobId === 'run-a'
        ? [
            { issueType: 'MISSING_TITLE', affectedUrl: 'https://aivaenterprises.com/p-0', evidence: 'title absent' },
            { issueType: 'MISSING_TITLE', affectedUrl: 'https://aivaenterprises.com/p-20', evidence: 'title absent' },
          ]
        : [{ issueType: 'MISSING_TITLE', affectedUrl: 'http://www.aivaenterprises.com/p-0/', evidence: 'title absent' }]) },
      page: { findMany: jest.fn(async ({ where }: any) => where.crawlJobId === 'run-a' ? pagesA : pagesB) },
    };
    const result = await new AuditV2Phase6Service(prisma).computeReauditDiff('project-aiva');
    expect(result.stillBroken).toHaveLength(1);
    expect(result.fixed).toHaveLength(0);
    expect(result.unableToVerify).toHaveLength(1);
    expect(result.comparison).toMatchObject({
      baseline: { discovered: 43, attempted: 35, readable: 32, healthScore: 57 },
      current: { discovered: 43, attempted: 35, readable: 12, healthScore: 93 },
      comparableUrls: 15,
      previouslyReadableNowMissingOrUnfetched: 20,
    });
    expect(result.comparison?.fetchOrRedirectStatusChanged.length).toBeGreaterThan(0);
  });
});
