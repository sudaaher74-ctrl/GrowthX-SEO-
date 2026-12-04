jest.mock('@octokit/rest', () => ({ Octokit: jest.fn() }));
jest.mock('simple-git', () => ({ simpleGit: jest.fn() }));

import { Test, TestingModule } from '@nestjs/testing';
import { NotFoundException } from '@nestjs/common';
import { ProofOfImpactService } from './proof-of-impact.service';
import { PrismaService } from '../../database/prisma.service';
import { GitService } from '../autonomous-engineer/agents/git/git.service';
import { SecurityService } from '../security/security.service';

describe('ProofOfImpactService', () => {
  let service: ProofOfImpactService;
  let prisma: any;

  beforeEach(async () => {
    prisma = {
      fixSnapshot: {
        findMany: jest.fn().mockResolvedValue([]),
        create: jest.fn().mockImplementation((args) => Promise.resolve({ id: 'snap_1', ...args.data })),
      },
      fixRegressionRecord: {
        findMany: jest.fn().mockResolvedValue([]),
        create: jest.fn().mockImplementation((args) => Promise.resolve({ id: 'reg_1', ...args.data })),
      },
      fixImpactLedgerEvent: {
        findMany: jest.fn().mockResolvedValue([]),
        findFirst: jest.fn().mockResolvedValue(null),
        count: jest.fn().mockResolvedValue(0),
        create: jest.fn().mockImplementation((args) => Promise.resolve({ id: 'evt_1', ...args.data })),
      },
      automationRun: {
        findMany: jest.fn().mockResolvedValue([]),
        findUnique: jest.fn().mockResolvedValue(null),
      },
      growthOpportunity: {
        findMany: jest.fn().mockResolvedValue([]),
        findUnique: jest.fn().mockResolvedValue(null),
        count: jest.fn().mockResolvedValue(3),
        create: jest.fn().mockImplementation((args) => Promise.resolve({ id: 'opp_1', ...args.data })),
      },
      crawlJob: {
        findFirst: jest.fn().mockResolvedValue({ id: 'job_1', pagesCrawled: 15, healthScore: 72, startedAt: new Date('2026-10-01T10:00:00Z'), finishedAt: new Date('2026-10-01T10:15:00Z') }),
      },
      gscDailyMetric: {
        findMany: jest.fn().mockResolvedValue([]),
        aggregate: jest.fn().mockResolvedValue({ _sum: { clicks: 0, impressions: 0 } }),
        groupBy: jest.fn().mockResolvedValue([]),
      },
      ga4DailyMetric: {
        findMany: jest.fn().mockResolvedValue([]),
        aggregate: jest.fn().mockResolvedValue({ _sum: { sessions: 0, engagedSessions: 0, conversions: 0, totalRevenue: 0 } }),
      },
      aiVisibilityMetrics: {
        findFirst: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
      },
      aiVisibilityResponse: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      aiVisibilityPrompt: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      project: {
        findUnique: jest.fn().mockResolvedValue({ id: 'proj_1', organizationId: 'org_1', name: 'Acme SEO', websites: [{ id: 'w1', domain: 'acme.com' }] }),
      },
      siteRepository: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'repo_1',
          projectId: 'proj_1',
          owner: 'acme',
          name: 'repo',
          accessTokenEncrypted: 'encrypted',
          defaultBranch: 'main',
          framework: 'nextjs',
          connectedOrganizationId: 'org_1',
          connectedByUserId: 'user_1',
          credentialProvenance: 'EXPLICIT',
        }),
      },
      page: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ProofOfImpactService,
        { provide: PrismaService, useValue: prisma },
        { provide: GitService, useValue: { cloneOrUpdate: jest.fn(), getCommitLog: jest.fn(), readPullRequestEvidence: jest.fn().mockResolvedValue({ state: 'MERGED', mergedAt: '2026-10-28T12:00:00Z' }) } },
        { provide: SecurityService, useValue: { decryptCredentials: jest.fn().mockReturnValue('decrypted_token') } },
      ],
    }).compile();

    service = module.get<ProofOfImpactService>(ProofOfImpactService);
  });

  describe('getOverview', () => {
    it('returns truthful default metrics when no runs exist', async () => {
      const overview = await service.getOverview('proj_1');
      expect(overview.kpis.verifiedFixes).toBe(0);
      expect(overview.kpis.pagesImproved).toBe(0);
      expect(overview.kpis.activeFixes).toBe(0);
      expect(overview.kpis.regressionsDetected).toBe(0);
      expect(overview.statusBreakdown.verified).toBe(0);
      expect(overview.recentFixes).toEqual([]);
    });

    it('aggregates verified fixes and regression counts correctly', async () => {
      prisma.fixSnapshot.findMany.mockResolvedValue([
        { id: 's1', automationRunId: 'run_1', pageId: 'measured-page', snapshotType: 'VERIFIED_LIVE', url: 'https://acme.com/page-1', capturedAt: new Date() },
        { id: 's2', snapshotType: 'BEFORE', url: 'https://acme.com/page-1', capturedAt: new Date() },
      ]);
      prisma.fixRegressionRecord.findMany.mockResolvedValue([
        { id: 'r1', url: 'https://acme.com/page-1', severity: 'HIGH', title: 'H1 missing', description: 'desc', detectedAt: new Date() },
      ]);
      prisma.automationRun.findMany.mockResolvedValue([
        { id: 'run_1', status: 'MERGED', steps: [], createdAt: new Date(), startedAt: new Date() },
      ]);

      const overview = await service.getOverview('proj_1');
      expect(overview.kpis.verifiedFixes).toBe(1);
      expect(overview.kpis.pagesImproved).toBe(1);
      expect(overview.kpis.regressionsDetected).toBe(1);
      expect(overview.statusBreakdown.verified).toBe(1);
      expect(overview.regressionAlerts.length).toBe(1);
    });
  });

  describe('getFixHistory', () => {
    it('formats runs and maps snapshot statuses accurately', async () => {
      prisma.automationRun.findMany.mockResolvedValue([
        {
          id: 'run_1',
          status: 'MERGED',
          createdAt: new Date('2026-03-01T10:00:00Z'),
          startedAt: new Date('2026-03-01T10:00:00Z'),
          pullRequestUrl: 'https://github.com/acme/repo/pull/42',
          steps: [
            {
              name: 'patch',
              status: 'COMPLETED',
              change: { url: 'https://acme.com/pricing', field: 'title', why: 'Optimized title' },
            },
          ],
        },
      ]);
      prisma.fixSnapshot.findMany.mockResolvedValue([
        { automationRunId: 'run_1', pageId: 'measured-page', snapshotType: 'VERIFIED_LIVE', url: 'https://acme.com/pricing' },
      ]);

      const history = await service.getFixHistory('proj_1');
      expect(history.length).toBe(1);
      expect(history[0].id).toBe('run_1');
      expect(history[0].affectedPage).toBe('https://acme.com/pricing');
      expect(history[0].deploymentStatus).toBe('MERGED_ON_GITHUB');
      expect(history[0].verificationStatus).toBe('NOT_CHECKED');
      expect(history[0].impactStatus).toBe('PENDING');
    });
  });

  describe('getFixDetail', () => {
    it('throws NotFoundException if run does not exist', async () => {
      prisma.automationRun.findUnique.mockResolvedValue(null);
      await expect(service.getFixDetail('proj_1', 'nonexistent')).rejects.toThrow(NotFoundException);
    });

    it('returns 4-tab comparisons and attribution for existing run', async () => {
      prisma.automationRun.findUnique.mockResolvedValue({
        id: 'run_1',
        projectId: 'proj_1',
        status: 'MERGED',
        finishedAt: new Date('2026-10-28T10:00:00Z'),
        startedAt: new Date('2026-03-01T10:00:00Z'),
        createdAt: new Date('2026-03-01T10:00:00Z'),
        pullRequestUrl: 'https://github.com/acme/repo/pull/42',
        branch: 'fix/meta-title',
        steps: [
          {
            name: 'patch',
            status: 'COMPLETED',
            change: {
              url: 'https://acme.com/pricing',
              field: 'title',
              original: 'Old Title',
              proposed: 'New Title',
              diff: '- Old Title\n+ New Title',
              file: 'src/pages/pricing.tsx',
            },
          },
        ],
      });

      prisma.fixSnapshot.findMany.mockResolvedValue([
        {
          id: 'snap_a',
          pageId: 'baseline-page',
          automationRunId: 'run_1',
          snapshotType: 'BEFORE',
          url: 'https://acme.com/pricing',
          title: 'Old Title',
          metaDescription: 'Old Desc',
          h1: 'Old H1',
          issuesCount: 4,
          capturedAt: new Date('2026-03-01T09:00:00Z'),
        },
        {
          id: 'snap_c',
          pageId: 'measured-page',
          automationRunId: 'run_1',
          snapshotType: 'VERIFIED_LIVE',
          url: 'https://acme.com/pricing',
          title: 'New Title',
          metaDescription: 'Old Desc',
          h1: 'Old H1',
          issuesCount: 1,
          capturedAt: new Date('2026-03-01T12:00:00Z'),
        },
      ]);

      const detail = await service.getFixDetail('proj_1', 'run_1');
      expect(detail.run.id).toBe('run_1');
      expect(detail.run.affectedUrl).toBe('https://acme.com/pricing');
      const titleItem = detail.content.find((c) => c.field === 'title');
      expect(titleItem?.before).toBe('Old Title');
      expect(titleItem?.after).toBe('New Title');
      expect(titleItem?.status).toBe('MODIFIED');
      expect(detail.technical.length).toBeGreaterThan(0);
      expect(detail.code.diffSummary).toContain('title updated');
      expect(detail.attribution.level1.status).toBe('VERIFIED');
    });
  });

  describe('verifyDeployment', () => {
    it('does not infer technical or causal improvements when measurements are missing', async () => {
      prisma.automationRun.findUnique.mockResolvedValue({ id: 'empty', projectId: 'proj_1', status: 'FAILED', startedAt: new Date(), finishedAt: new Date(), steps: [], filesChanged: [] });
      const detail = await service.getFixDetail('proj_1', 'empty');
      expect(detail.technical.every(m => m.before === null && m.after === null && m.status === 'NOT_MEASURED')).toBe(true);
      expect(detail.aiImpact.models).toEqual([]);
      expect(detail.businessImpact.available).toBe(false);
      expect(detail.attribution.level3.status).toBe('INCONCLUSIVE');
      expect(detail.aiSummary).not.toContain('verified against');
    });

    it('never makes up engaged sessions from a fixed percentage', async () => {
      prisma.ga4DailyMetric.aggregate.mockResolvedValue({ _sum: { sessions: 100, conversions: null, revenue: null } });
      const result = await (service as any).getFixGa4Impact('proj_1', 'https://acme.com/pricing', new Date());
      expect(result.engagedSessions).toBeNull();
      expect(result.sessions).toBe(100);
      expect(prisma.ga4DailyMetric.aggregate.mock.calls[0][0].where.landingPage).toEqual({ in: ['https://acme.com/pricing', '/pricing'] });
    });

    it('groups actual AI models and derives citation rates from actual citation records', async () => {
      prisma.aiVisibilityResponse.findMany.mockResolvedValueOnce([{ model: 'actual-model-a', provider: 'OPENROUTER', analysis: { brandMentioned: true }, citations: [], promptId: 'p' }]).mockResolvedValueOnce([{ model: 'actual-model-b', provider: 'OPENROUTER', analysis: { brandMentioned: false }, citations: [{ brandMentioned: true }], promptId: 'p' }]);
      const result = await (service as any).getFixAiImpact('proj_1', 'https://acme.com/', new Date());
      expect(result.models).toHaveLength(2);
      expect(result.models[0]).toMatchObject({ model: 'actual-model-a', beforeMentionRate: 100, beforeCitationRate: 0, afterMentionRate: null, changePt: null });
      expect(result.models[1]).toMatchObject({ model: 'actual-model-b', beforeMentionRate: null, afterMentionRate: 0, afterCitationRate: 100 });
    });

    it('verifies deployment and emits ledger event when live page matches proposed fix', async () => {
      prisma.automationRun.findUnique.mockResolvedValue({
        id: 'run_1',
        projectId: 'proj_1',
        finishedAt: new Date('2026-10-28T10:00:00Z'),
        status: 'MERGED',
        pullRequestUrl: 'https://github.com/acme/repo/pull/42',
        steps: [
          {
            name: 'patch',
            status: 'COMPLETED',
            change: {
              url: 'https://acme.com/pricing',
              field: 'META_TITLE',
              after: 'Fresh Pricing Title',
            },
          },
        ],
      });

      prisma.page.findFirst.mockResolvedValue({
        id: 'page_1',
        url: 'https://acme.com/pricing',
        title: 'Fresh Pricing Title',
        crawledAt: new Date('2026-10-29T10:00:00Z'),
        metaDescription: 'Updated pricing description',
        h1: ['Pricing'],
        canonicalUrl: 'https://acme.com/pricing',
        robotsMeta: 'index,follow',
        issues: [],
      });

      const result = await service.verifyDeployment('proj_1', 'run_1');
      expect(result.success).toBe(true);
      expect(result.verificationStatus).toBe('VERIFIED');
      expect(prisma.fixSnapshot.create).toHaveBeenCalled();
      expect(prisma.fixImpactLedgerEvent.create).toHaveBeenCalled();
    });

    it.each(['NEW_FILE_CREATED', 'CODE_AND_SEO_UPDATE'])('does not verify a generic %s change just because a page exists', async (field) => {
      prisma.automationRun.findUnique.mockResolvedValue({
        id: 'run_1', projectId: 'proj_1', finishedAt: new Date('2026-10-28T10:00:00Z'),
        steps: [{ change: { url: 'https://acme.com/', field, after: 'export const message = "fixed";' } }],
      });
      prisma.page.findFirst.mockResolvedValue({ id: 'page_1', title: 'Home', crawledAt: new Date() });
      const result = await service.verifyDeployment('proj_1', 'run_1');
      expect(result.success).toBe(false);
      expect(prisma.fixSnapshot.create).not.toHaveBeenCalled();
      expect(prisma.fixImpactLedgerEvent.create).not.toHaveBeenCalled();
    });

    it('rejects a matching value from an audit taken before the fix', async () => {
      prisma.automationRun.findUnique.mockResolvedValue({
        id: 'run_1', projectId: 'proj_1', finishedAt: new Date('2026-10-29T10:00:00Z'),
        steps: [{ change: { url: 'https://acme.com/', field: 'META_TITLE', after: 'Home' } }],
      });
      prisma.page.findFirst.mockResolvedValue({ title: 'Home', crawledAt: new Date('2026-10-28T10:00:00Z') });
      expect((await service.verifyDeployment('proj_1', 'run_1')).success).toBe(false);
      expect(prisma.fixSnapshot.create).not.toHaveBeenCalled();
    });

    it('keeps the group open when one changed page passes among 36 requested URLs', async () => {
      const urls = Array.from({ length: 36 }, (_, i) => `https://acme.com/p/${i}`);
      prisma.automationRun.findUnique.mockResolvedValue({
        id: 'run_1', projectId: 'proj_1', pullRequestUrl: 'https://github.com/acme/repo/pull/42',
        steps: [{ step: 'requested_targets', findingId: 'group', affectedUrls: urls },
          { change: { issueId: 'group', url: urls[0], field: 'META_TITLE', after: 'Product' } }],
      });
      prisma.website = { findFirst: jest.fn().mockResolvedValue({ url: 'https://acme.com', domain: 'acme.com' }) };
      (service as any).fetcher = { fetchPage: jest.fn().mockResolvedValue({ statusCode: 200, html: '<title>Product</title>' }) };
      const result = await service.verifyDeployment('proj_1', 'run_1');
      expect(result.success).toBe(false);
      expect(result.results).toHaveLength(36);
      expect(result.results?.filter((r: { verificationStatus: string }) => r.verificationStatus === 'VERIFIED')).toHaveLength(1);
    });

    it('does not verify a whole run from its first change', async () => {
      prisma.automationRun.findUnique.mockResolvedValue({
        id: 'run_1', projectId: 'proj_1',
        steps: [{ change: { url: 'https://acme.com/' } }, { change: { url: 'https://acme.com/pricing' } }],
      });
      expect((await service.verifyDeployment('proj_1', 'run_1')).success).toBe(false);
      expect(prisma.fixSnapshot.create).not.toHaveBeenCalled();
    });
  });

  describe('Impact Ledger and Day 1 Tracking', () => {
    it('initializes Day 1 baseline events when no events exist in project ledger', async () => {
      prisma.project.findUnique.mockResolvedValue({
        id: 'proj_1',
        name: 'MilQuu Fresh',
        organizationId: 'org_1',
        createdAt: new Date('2026-10-01T08:00:00Z'),
        websites: [{ id: 'w1', domain: 'milquufresh.in', scope: 'own' }],
      });
      prisma.fixImpactLedgerEvent.count.mockResolvedValue(0);

      const ledger = await service.getImpactLedger('proj_1');
      expect(prisma.fixImpactLedgerEvent.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            projectId: 'proj_1',
            eventType: 'PROJECT_INITIALIZED',
            actor: 'SYSTEM',
            affectedUrl: 'https://milquufresh.in',
          }),
        }),
      );
      expect(prisma.fixImpactLedgerEvent.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            projectId: 'proj_1',
            eventType: 'BASELINE_CRAWL_COMPLETED',
            actor: 'GROWTHX_CRAWLER',
          }),
        }),
      );
    });

    it('returns evidenceData with each ledger event', async () => {
      prisma.fixImpactLedgerEvent.count.mockResolvedValue(1);
      prisma.fixImpactLedgerEvent.findMany.mockResolvedValue([
        {
          id: 'evt_99',
          automationRunId: 'run_1',
          eventType: 'DEPLOYMENT_VERIFIED',
          title: 'Live Deployment Verified',
          description: 'Title changed on live website',
          actor: 'GROWTHX_VERIFIER',
          affectedUrl: 'https://milquufresh.in/cart',
          pullRequestUrl: 'https://github.com/milquu/website/pull/12',
          verificationStatus: 'VERIFIED',
          evidenceData: { field: 'META_TITLE', before: 'Cart', after: 'Shopping Cart & Milk Subscription | MilQuu Fresh' },
          createdAt: new Date('2026-10-20T12:00:00Z'),
        },
      ]);

      const events = await service.getImpactLedger('proj_1');
      expect(events).toHaveLength(1);
      expect(events[0].evidenceData).toEqual({
        field: 'META_TITLE',
        before: 'Cart',
        after: 'Shopping Cart & Milk Subscription | MilQuu Fresh',
      });
      expect(events[0].verificationStatus).toBe('VERIFIED');
    });
  });

  describe('On-Screen 30d/90d Proof Cards', () => {
    it('maps target on-screen elements and before 30-90d vs now metrics truthfully', async () => {
      prisma.project.findUnique.mockResolvedValue({
        id: 'proj_1',
        name: 'MilQuu Fresh',
        organizationId: 'org_1',
        createdAt: new Date('2026-09-01T08:00:00Z'),
        websites: [{ id: 'w1', domain: 'milquufresh.in', scope: 'own' }],
      });
      prisma.automationRun.findMany.mockResolvedValue([
        {
          id: 'run_10',
          projectId: 'proj_1',
          status: 'MERGED',
          pullRequestUrl: 'https://github.com/milquu/website/pull/15',
          filesChanged: ['frontend-react/src/pages/Cart.jsx'],
          startedAt: new Date('2026-09-15T10:00:00Z'),
          steps: [
            {
              change: {
                url: 'https://milquufresh.in/cart',
                field: 'META_TITLE',
                file: 'frontend-react/src/pages/Cart.jsx',
                before: 'Cart - Milquu',
                after: 'Fresh A2 Milk Cart & Instant Checkout | MilQuu Fresh',
                why: 'Grow local organic search clicks and snippet CTR in Navi Mumbai',
              },
            },
          ],
        },
      ]);
      prisma.fixSnapshot.findMany.mockResolvedValue([
        {
          id: 'snap_v',
          automationRunId: 'run_10',
          snapshotType: 'VERIFIED_LIVE',
          url: 'https://milquufresh.in/cart',
          title: 'Fresh A2 Milk Cart & Instant Checkout | MilQuu Fresh',
          pageId: 'page_cart',
          capturedAt: new Date('2026-09-16T10:00:00Z'),
        },
      ]);

      const cards = await service.get30d90dProof('proj_1');
      expect(cards).toHaveLength(1);
      const card = cards[0];
      expect(card.targetElement).toBe('Page Title & SERP Snippet Header');
      // Proposed code is not a captured baseline.
      expect(card.before.text).toBeNull();
      expect(card.before.timeframe).toBe('Snapshot saved before the pull request');
      expect(card.after.text).toBe('Fresh A2 Milk Cart & Instant Checkout | MilQuu Fresh');
      expect(card.after.timeframe).toBe('Verified live HTML snapshot');
      expect(card.after.verificationStatus).toBe('VERIFIED_LIVE');
    });
  });

  describe('Closed-Loop Evaluation Engine', () => {
    it('executes 4-point RCA and triggers Iteration 2 pivot when 14-30d lift is flat', async () => {
      prisma.project.findUnique.mockResolvedValue({
        id: 'proj_1',
        name: 'MilQuu Fresh',
        organizationId: 'org_1',
        createdAt: new Date('2026-09-01T08:00:00Z'),
        websites: [{ id: 'w1', domain: 'milquufresh.in', scope: 'own' }],
      });
      prisma.automationRun.findMany.mockResolvedValue([
        {
          id: 'run_flat',
          projectId: 'proj_1',
          status: 'MERGED',
          pullRequestUrl: 'https://github.com/milquu/website/pull/18',
          filesChanged: ['frontend-react/src/pages/Cart.jsx'],
          startedAt: new Date('2026-09-10T10:00:00Z'), // > 14 days ago
          steps: [
            {
              change: {
                url: 'https://milquufresh.in/cart',
                field: 'META_TITLE',
                file: 'frontend-react/src/pages/Cart.jsx',
                before: 'Cart',
                after: 'Fresh Milk Delivery Cart',
              },
            },
          ],
        },
      ]);
      prisma.fixSnapshot.findMany.mockResolvedValue([
        {
          id: 'snap_flat',
          automationRunId: 'run_flat',
          snapshotType: 'VERIFIED_LIVE',
          url: 'https://milquufresh.in/cart',
          pageId: 'page_cart',
          capturedAt: new Date('2026-09-11T10:00:00Z'),
        },
      ]);
      prisma.gscDailyMetric.aggregate.mockResolvedValue({ _sum: { clicks: 0, impressions: 45 } });

      const result = await service.evaluateAndTriggerLoop('proj_1');
      expect(result.loopTriggeredCount).toBe(1);

      // Verify NO_IMPROVEMENT_DIAGNOSED event created
      expect(prisma.fixImpactLedgerEvent.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            projectId: 'proj_1',
            automationRunId: 'run_flat',
            eventType: 'NO_IMPROVEMENT_DIAGNOSED',
            actor: 'CLOSED_LOOP_ENGINE',
          }),
        }),
      );

      // Verify adaptive follow-up finding created in GrowthOpportunity
      expect(prisma.growthOpportunity.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            projectId: 'proj_1',
            fingerprint: 'impact-loop-pivot-run_flat-iteration-2',
            source: 'WEBSITE',
            category: 'TECHNICAL',
            title: expect.stringContaining('[Review measured impact]'),
            status: 'OPEN',
          }),
        }),
      );

      // Verify ITERATION_LOOP_TRIGGERED event created
      expect(prisma.fixImpactLedgerEvent.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            projectId: 'proj_1',
            automationRunId: 'run_flat',
            eventType: 'ITERATION_LOOP_TRIGGERED',
          }),
        }),
      );
    });

    it('emits IMPACT_CONFIRMED when 14-30d search clicks show positive lift', async () => {
      prisma.project.findUnique.mockResolvedValue({
        id: 'proj_1',
        name: 'MilQuu Fresh',
        organizationId: 'org_1',
        createdAt: new Date('2026-09-01T08:00:00Z'),
        websites: [{ id: 'w1', domain: 'milquufresh.in', scope: 'own' }],
      });
      prisma.automationRun.findMany.mockResolvedValue([
        {
          id: 'run_improved',
          projectId: 'proj_1',
          status: 'MERGED',
          pullRequestUrl: 'https://github.com/milquu/website/pull/20',
          filesChanged: ['src/app/page.tsx'],
          startedAt: new Date('2026-09-10T10:00:00Z'),
          steps: [
            {
              change: {
                url: 'https://milquufresh.in/',
                field: 'META_TITLE',
                file: 'src/app/page.tsx',
                before: 'Home',
                after: 'Fresh Cow Milk in Navi Mumbai',
              },
            },
          ],
        },
      ]);
      prisma.fixSnapshot.findMany.mockResolvedValue([
        {
          id: 'snap_imp',
          automationRunId: 'run_improved',
          snapshotType: 'VERIFIED_LIVE',
          url: 'https://milquufresh.in/',
          pageId: 'page_home',
          capturedAt: new Date('2026-09-11T10:00:00Z'),
        },
      ]);
      // Mock positive clicks: baseline 10, post-fix 35
      prisma.gscDailyMetric.aggregate.mockImplementation((args: any) => {
        if (args?.where?.date?.lt) {
          return Promise.resolve({ _sum: { clicks: 10, impressions: 100 } });
        }
        return Promise.resolve({ _sum: { clicks: 35, impressions: 300 } });
      });

      const result = await service.evaluateAndTriggerLoop('proj_1');
      expect(result.improvedCount).toBe(1);
      expect(prisma.fixImpactLedgerEvent.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            projectId: 'proj_1',
            automationRunId: 'run_improved',
            eventType: 'IMPACT_CONFIRMED',
          }),
        }),
      );
    });

    it('runs daily automated 30d/90d evaluation sweep across all projects with merged runs', async () => {
      prisma.automationRun.findMany.mockResolvedValue([{ projectId: 'proj_1' }]);
      const evalSpy = jest.spyOn(service, 'evaluateAndTriggerLoop').mockResolvedValue({
        evaluatedRuns: 1,
        improvedCount: 1,
        loopTriggeredCount: 0,
        results: [],
      });

      const sweep = await service.runDailyImpactEvaluationSweep();
      expect(sweep).toEqual({
        projectsEvaluated: 1,
        improvedCount: 1,
        loopTriggeredCount: 0,
      });
      expect(evalSpy).toHaveBeenCalledWith('proj_1');
      evalSpy.mockRestore();
    });
  });

  describe('handleGitHubWebhook & rollbackRun', () => {
    it('triggers immediate live verification when a pull_request merged webhook arrives', async () => {
      prisma.siteRepository.findMany = jest.fn().mockResolvedValue([{ id: 'repo_1', projectId: 'proj_1' }]);
      prisma.automationRun.findMany.mockResolvedValue([
        { id: 'run_42', projectId: 'proj_1', status: 'AWAITING_REVIEW' },
      ]);
      prisma.automationRun.update = jest.fn().mockResolvedValue({});

      const verifySpy = jest
        .spyOn(service, 'verifyDeployment')
        .mockResolvedValue({ success: true, verificationStatus: 'VERIFIED' } as any);
      const loopSpy = jest
        .spyOn(service, 'evaluateAndTriggerLoop')
        .mockResolvedValue({ evaluatedRuns: 1, improvedCount: 0, loopTriggeredCount: 0, results: [] });

      const res = await service.handleGitHubWebhook('pull_request', {
        action: 'closed',
        pull_request: { merged: true, html_url: 'https://github.com/acme/site/pull/42', head: { ref: 'fix/seo' } },
        repository: { owner: { login: 'acme' }, name: 'site' },
      });

      expect(res).toEqual({ handled: true, verifiedRuns: ['run_42'] });
      expect(prisma.automationRun.update).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'run_42' }, data: expect.objectContaining({ status: 'MERGED' }) }),
      );
      expect(verifySpy).toHaveBeenCalledWith('proj_1', 'run_42');
      expect(loopSpy).toHaveBeenCalledWith('proj_1', 'run_42');

      verifySpy.mockRestore();
      loopSpy.mockRestore();
    });

    it('opens a revert PR and reopens resolved opportunities on 1-click GitHub rollback', async () => {
      prisma.automationRun.findFirst = jest.fn().mockResolvedValue({
        id: 'run_42',
        projectId: 'proj_1',
        branch: 'fix/meta-title',
        pullRequestUrl: 'https://github.com/acme/site/pull/42',
        steps: [{ change: { url: 'https://example.com/pricing', field: 'META_TITLE' } }],
        repository: {
          id: 'repo_1',
          projectId: 'proj_1',
          owner: 'acme',
          name: 'site',
          accessTokenEncrypted: 'enc-token',
          defaultBranch: 'main',
          connectedOrganizationId: 'org_1',
          connectedByUserId: 'user_1',
          credentialProvenance: 'EXPLICIT',
        },
      });
      prisma.growthOpportunity.updateMany = jest.fn().mockResolvedValue({ count: 1 });
      (service as any).security = { decryptCredentials: jest.fn().mockReturnValue('ghp_secret') };
      (service as any).git = {
        rollbackPullRequest: jest.fn().mockResolvedValue({
          action: 'REVERT_PR_OPENED',
          revertPullRequestUrl: 'https://github.com/acme/site/pull/43',
          revertBranch: 'revert/fix-engine-run_42',
          message: 'Opened revert pull request for merged PR #42.',
        }),
      };

      const res = await service.rollbackRun('proj_1', 'run_42');

      expect(res).toEqual({
        success: true,
        mode: 'GITHUB',
        action: 'REVERT_PR_OPENED',
        revertPullRequestUrl: 'https://github.com/acme/site/pull/43',
        message: 'Opened revert pull request for merged PR #42.',
      });
      expect(prisma.fixImpactLedgerEvent.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ eventType: 'FIX_ROLLED_BACK', automationRunId: 'run_42' }),
        }),
      );
      expect(prisma.growthOpportunity.updateMany).toHaveBeenCalled();
    });

    it('refuses GitHub rollback when repository credential provenance is legacy or cross-tenant', async () => {
      const decryptCredentials = jest.fn().mockReturnValue('ghp_stolen');
      const rollbackPullRequest = jest.fn();
      (service as any).security = { decryptCredentials };
      (service as any).git = { rollbackPullRequest };

      prisma.automationRun.findFirst = jest.fn().mockResolvedValue({
        id: 'run_legacy',
        projectId: 'proj_1',
        branch: 'fix/meta-title',
        pullRequestUrl: 'https://github.com/acme/site/pull/42',
        steps: [],
        repository: {
          id: 'repo_legacy',
          projectId: 'proj_1',
          owner: 'acme',
          name: 'site',
          accessTokenEncrypted: 'enc-token',
          defaultBranch: 'main',
          credentialProvenance: 'LEGACY_UNVERIFIED',
        },
      });

      await expect(service.rollbackRun('proj_1', 'run_legacy', 'org_1')).rejects.toThrow(/provenance|suspended|Reconnect/i);
      expect(decryptCredentials).not.toHaveBeenCalled();
      expect(rollbackPullRequest).not.toHaveBeenCalled();
    });

    it('refuses to decrypt legacy/unverified repository token during verifyDeployment', async () => {
      const decryptCredentials = jest.fn().mockReturnValue('ghp_stolen');
      const readPullRequestEvidence = jest.fn();
      (service as any).security = { decryptCredentials };
      (service as any).git = { readPullRequestEvidence };
      prisma.automationRun.findUnique.mockResolvedValue({
        id: 'run_unverified',
        projectId: 'proj_1',
        pullRequestUrl: 'https://github.com/acme/repo/pull/42',
        steps: [{ change: { url: 'https://acme.com/', field: 'META_TITLE', after: 'New' } }],
      });
      prisma.siteRepository.findUnique.mockResolvedValue({
        id: 'repo_1',
        projectId: 'proj_1',
        owner: 'acme',
        name: 'repo',
        accessTokenEncrypted: 'encrypted',
        credentialProvenance: 'LEGACY_UNVERIFIED',
      });

      const res = await service.verifyDeployment('proj_1', 'run_unverified');
      expect(res.success).toBe(false);
      expect(res.verificationStatus).toBe('NOT_CHECKED');
      expect(decryptCredentials).not.toHaveBeenCalled();
      expect(readPullRequestEvidence).not.toHaveBeenCalled();
    });
  });

  describe('closeVerifiedFixLoop (D-02)', () => {
    it('only updates exact verifiedIssueIds and never mass-closes unrelated findings on the page', async () => {
      prisma.growthOpportunity.updateMany = jest.fn().mockResolvedValue({ count: 1 });

      const changes = [{ url: 'https://example.com/page', issueId: 'opp_targeted_1' }];
      const verifiedUrls = ['https://example.com/page'];
      await (service as any).closeVerifiedFixLoop('proj_1', changes, verifiedUrls);

      expect(prisma.growthOpportunity.updateMany).toHaveBeenCalledWith({
        where: {
          projectId: 'proj_1',
          status: 'OPEN',
          lifecycle: {
            in: [
              'DETECTED',
              'QUEUED',
              'APPROVED',
              'APPLYING',
              'VERIFYING',
            ],
          },
          id: { in: ['opp_targeted_1'] },
        },
        data: {
          status: 'RESOLVED',
          lifecycle: 'VERIFIED',
          resolvedAt: expect.any(Date),
          lastTransitionAt: expect.any(Date),
        },
      });
    });

    it('skips growthOpportunity update when no verifiedIssueIds are provided', async () => {
      prisma.growthOpportunity.updateMany = jest.fn().mockResolvedValue({ count: 0 });

      const changes = [{ url: 'https://example.com/page' }];
      const verifiedUrls = ['https://example.com/page'];
      await (service as any).closeVerifiedFixLoop('proj_1', changes, verifiedUrls);

      expect(prisma.growthOpportunity.updateMany).not.toHaveBeenCalled();
    });
  });
});
