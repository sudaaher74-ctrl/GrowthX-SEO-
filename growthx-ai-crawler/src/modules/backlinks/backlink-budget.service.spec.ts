import { HttpException, HttpStatus } from '@nestjs/common';
import { BacklinkBudgetService } from './backlink-budget.service';

describe('BacklinkBudgetService', () => {
  const makeService = (overrides?: {
    envBudget?: string;
    tier?: string;
    spent?: number;
    rows?: any[];
  }) => {
    const prisma: any = {
      project: {
        findUnique: jest.fn().mockResolvedValue({
          organizationId: 'org_1',
          organization: { subscriptionTier: overrides?.tier ?? 'starter' },
        }),
      },
      backlinkApiUsageLedger: {
        aggregate: jest.fn().mockResolvedValue({
          _sum: { costUsd: overrides?.spent ?? 0 },
        }),
        create: jest.fn().mockResolvedValue({ id: 'log_1' }),
        findMany: jest.fn().mockResolvedValue(overrides?.rows ?? []),
      },
    };
    const config: any = {
      get: jest.fn((key: string) =>
        key === 'BACKLINK_MONTHLY_BUDGET_USD' ? overrides?.envBudget : undefined,
      ),
    };
    return { service: new BacklinkBudgetService(prisma, config), prisma };
  };

  it('allows requests when monthly spend is below the tier cap', async () => {
    const { service } = makeService({ tier: 'starter', spent: 3.5 });
    const res = await service.assertWithinBudget('proj_1', 'syncDomainIntelligence', 'example.com');
    expect(res.monthlyBudgetUsd).toBe(15);
    expect(res.spentUsd).toBe(3.5);
  });

  it('blocks requests with HTTP 402 and logs BUDGET_BLOCKED when monthly budget is exhausted', async () => {
    const { service, prisma } = makeService({ tier: 'founder_free', spent: 5.0 });
    await expect(
      service.assertWithinBudget('proj_1', 'syncDomainIntelligence', 'example.com'),
    ).rejects.toThrow(HttpException);

    try {
      await service.assertWithinBudget('proj_1', 'syncDomainIntelligence', 'example.com');
    } catch (err: any) {
      expect(err.getStatus()).toBe(HttpStatus.PAYMENT_REQUIRED);
      expect(err.getResponse()).toMatchObject({ code: 'BACKLINK_BUDGET_EXCEEDED' });
    }
    expect(prisma.backlinkApiUsageLedger.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'BUDGET_BLOCKED',
          errorCode: 'BACKLINK_BUDGET_EXCEEDED',
        }),
      }),
    );
  });

  it('computes usage summary with cache hit rate and per-endpoint aggregation', async () => {
    const { service } = makeService({
      envBudget: '25',
      rows: [
        { endpoint: 'syncDomainIntelligence', rowsReturned: 150, costUsd: 0.12, cacheHit: false, status: 'SUCCESS' },
        { endpoint: 'syncDomainIntelligence', rowsReturned: 150, costUsd: 0, cacheHit: true, status: 'SUCCESS' },
        { endpoint: 'bulk_ranks', rowsReturned: 50, costUsd: 0.01, cacheHit: false, status: 'SUCCESS' },
      ],
    });
    const summary = await service.getUsageSummary('proj_1');
    expect(summary.monthlyBudgetUsd).toBe(25);
    expect(summary.totalCostUsd).toBe(0.13);
    expect(summary.remainingBudgetUsd).toBe(24.87);
    expect(summary.budgetExceeded).toBe(false);
    expect(summary.totalRequests).toBe(3);
    expect(summary.cacheHits).toBe(1);
    expect(summary.cacheHitRate).toBe(33);
    expect(summary.rowsReturned).toBe(350);
    expect(summary.byEndpoint).toHaveLength(2);
  });
});
