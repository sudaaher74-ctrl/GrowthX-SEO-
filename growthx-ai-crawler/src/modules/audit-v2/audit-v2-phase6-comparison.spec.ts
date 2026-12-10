import { AuditV2Phase6Service } from './audit-v2-phase6.service';

describe('Audit V2 coverage-aware crawl comparison', () => {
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
