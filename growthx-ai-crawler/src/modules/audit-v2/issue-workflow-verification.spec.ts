import { IssueWorkflowService } from './issue-workflow.service';

function setup(item: Record<string, unknown> | null) {
  const upsert = jest.fn(async ({ create }: any) => create);
  const prisma: any = { issueWorkflow: { upsert } };
  const engine: any = {
    runVerification: jest.fn(async () => ({
      verifiedAt: '2026-12-10T10:00:00.000Z',
      certificateId: 'cert-1',
      auditMethod: 'live HTTP check',
      items: item ? [item] : [],
    })),
  };
  return { service: new IssueWorkflowService(prisma, engine), upsert, engine };
}

const input = {
  organizationId: 'org-1',
  projectId: 'project-1',
  issueFingerprint: 'fp-1',
  issueType: 'MISSING_TITLE',
  affectedUrl: 'https://example.com/products/milk/',
  beforeEvidence: { crawlRunId: 'crawl-before', finding: 'Title absent' },
};

describe('IssueWorkflowService targeted fix verification', () => {
  it('does not claim a fix when the second crawl used incompatible settings', () => {
    const { service } = setup(null);
    const result = service.compareHistoricalCrawls({
      baselineCrawl: { id: 'before', depthLimit: 3, pagesCrawled: 1, pagesDiscovered: 1,
        issues: [{ fingerprint: 'fp', issueType: 'MISSING_TITLE', affectedUrl: 'https://example.com/a', severity: 'HIGH' }] },
      currentCrawl: { id: 'after', depthLimit: 1, pagesCrawled: 1, pagesDiscovered: 1,
        crawledUrls: ['https://example.com/a'], issues: [],
        evaluatedChecks: [{ issueType: 'MISSING_TITLE', affectedUrl: 'https://example.com/a' }] },
    });
    expect(result.resolved).toHaveLength(0);
    expect(result.unableToVerify).toHaveLength(1);
  });
  it('marks a fix verified only for the exact normalized URL and stores before/after provenance', async () => {
    const { service, upsert, engine } = setup({
      issueType: 'MISSING_TITLE',
      url: 'https://www.example.com/products/milk',
      status: 'VERIFIED',
      httpStatus: 200,
      proofSummary: 'A descriptive title was found.',
    });

    const result = await service.verifyFixViaTargetedRecrawl(input);

    expect(engine.runVerification).toHaveBeenCalledWith('org-1', 'project-1', { urls: [input.affectedUrl] });
    expect(result.status).toBe('FIXED_AND_VERIFIED');
    expect(upsert.mock.calls[0][0].create).toMatchObject({
      beforeEvidenceJson: input.beforeEvidence,
      afterEvidenceJson: expect.objectContaining({
        certificateId: 'cert-1',
        evidence: expect.objectContaining({ proofSummary: 'A descriptive title was found.' }),
      }),
      lastVerifiedAt: new Date('2026-12-10T10:00:00.000Z'),
    });
  });

  it('keeps missing or unfetched targets unable to verify', async () => {
    const missing = setup(null);
    expect((await missing.service.verifyFixViaTargetedRecrawl(input)).status).toBe('UNABLE_TO_VERIFY');

    const fetchFailure = setup({ issueType: 'MISSING_TITLE', url: input.affectedUrl, status: 'FAILED', httpStatus: 0 });
    expect((await fetchFailure.service.verifyFixViaTargetedRecrawl(input)).status).toBe('UNABLE_TO_VERIFY');
  });

  it('marks a readable page regressed only when the target check still fails', async () => {
    const { service } = setup({ issueType: 'MISSING_TITLE', url: input.affectedUrl, status: 'FAILED', httpStatus: 200, proofSummary: 'Title remains absent.' });
    expect((await service.verifyFixViaTargetedRecrawl(input)).status).toBe('REGRESSED');
  });
});
