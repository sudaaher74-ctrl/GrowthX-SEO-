import { BadRequestException } from '@nestjs/common';
import { BacklinkAdvancedService } from './backlink-advanced.service';

describe('BacklinkAdvancedService (Engines 10, 15, 16 & Cost Dashboard)', () => {
  const makeService = () => {
    const prisma: any = {
      backlink: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'bl_1',
            targetKind: 'OWN',
            targetHost: 'acmedairy.com',
            targetUrl: 'https://acmedairy.com/a2-milk',
            status: 'VERIFIED',
            source: { sourceUrl: 'https://foodblog.example/dairy-review' },
          },
        ]),
      },
      aiVisibilityCitation: {
        findMany: jest.fn().mockResolvedValue([
          { domain: 'nutritiondaily.example', url: 'https://nutritiondaily.example/a2', title: 'A2 Milk Guide' },
        ]),
      },
      backlinkDecisionFeedback: {
        findMany: jest.fn().mockResolvedValue([]),
        upsert: jest.fn().mockResolvedValue({ decisionId: 'nba:1', status: 'ACCEPTED' }),
      },
      backlinkAutopilotSettings: {
        findUnique: jest.fn().mockResolvedValue(null),
        upsert: jest.fn().mockResolvedValue({}),
      },
    };
    const v2: any = {
      getBusinessDna: jest.fn().mockResolvedValue({
        projectId: 'proj_1',
        domain: 'acmedairy.com',
        businessName: 'Acme Dairy',
        industry: 'Dairy',
        geographicMarket: 'Mumbai, India',
        competitors: ['rival.example'],
      }),
      getPageLevelAuthority: jest.fn().mockResolvedValue({
        pages: [
          {
            url: 'https://acmedairy.com/old-page',
            statusCode: 404,
            indexability: 'NOT_INDEXABLE',
            verifiedBacklinks: 4,
            referringDomains: 3,
            classification: 'BROKEN_LINK_MAGNET',
            recommendedAction: 'Restore or 301 redirect via Fix Engine.',
          },
        ],
      }),
      getPolicyAndScores: jest.fn().mockResolvedValue({ policyFindings: [] }),
      getSmartOpportunities: jest.fn().mockResolvedValue({ opportunities: [] }),
    };
    const execution: any = {
      listExecutionGraph: jest.fn().mockResolvedValue({ items: [] }),
    };
    const budget: any = {
      getUsageSummary: jest.fn().mockResolvedValue({
        monthStart: '2026-12-01T00:00:00.000Z',
        totalCostUsd: 0.42,
        monthlyBudgetUsd: 15,
        remainingBudgetUsd: 14.58,
        budgetExceeded: false,
        totalRequests: 5,
        cacheHits: 2,
        cacheHitRate: 40,
        rowsReturned: 300,
        byEndpoint: [],
      }),
    };
    const dataforseo: any = {
      isConfigured: jest.fn().mockReturnValue(true),
      getAccountBalance: jest.fn().mockResolvedValue({ balanceUsd: 48.5, totalDepositedUsd: 50, totalSpentUsd: 1.5 }),
    };

    return {
      service: new BacklinkAdvancedService(prisma, v2, execution, budget, dataforseo),
      prisma,
    };
  };

  it('builds Relationship Graph distinguishing verified relationships from inferred AI opportunities', async () => {
    const { service } = makeService();
    const graph = await service.getRelationshipGraph('proj_1');
    expect(graph.summary.verifiedEdges).toBe(2); // COMPETES_WITH + VERIFIED_BACKLINK
    expect(graph.summary.inferredEdges).toBe(1); // AI_CITES_CATEGORY
    expect(graph.nodes.some((n) => n.type === 'AI_CITED_PUBLICATION' && !n.verified)).toBe(true);
  });

  it('prioritizes broken link magnets in Next Best Actions and validates feedback status', async () => {
    const { service } = makeService();
    const nba = await service.getNextBestActions('proj_1');
    expect(nba.decisions.length).toBeGreaterThan(0);
    expect(nba.decisions[0].id).toContain('nba:broken:');
    expect(nba.decisions[0].requiresApproval).toBe(true);

    await expect(service.recordDecisionFeedback('proj_1', 'nba:1', 'INVALID')).rejects.toThrow(BadRequestException);
    const saved = await service.recordDecisionFeedback('proj_1', 'nba:1', 'ACCEPTED', 'Looks good', 'user_1');
    expect(saved.status).toBe('ACCEPTED');
  });

  it('enforces hard human-approval invariants in Autopilot settings and returns Cost Dashboard', async () => {
    const { service } = makeService();
    const autopilot = await service.getAutopilotSettings('proj_1');
    expect(autopilot.requireHumanApprovalForOutreach).toBe(true);
    expect(autopilot.requireHumanApprovalForCodeChanges).toBe(true);

    const cost = await service.getCostDashboard('proj_1');
    expect(cost.providerBalance?.balanceUsd).toBe(48.5);
    expect(cost.usage.totalCostUsd).toBe(0.42);
  });
});
