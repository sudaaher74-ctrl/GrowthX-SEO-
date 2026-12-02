import { HttpException, HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../database/prisma.service';

export interface BacklinkUsageSummary {
  monthStart: string;
  totalCostUsd: number;
  monthlyBudgetUsd: number;
  remainingBudgetUsd: number;
  budgetExceeded: boolean;
  totalRequests: number;
  cacheHits: number;
  cacheHitRate: number;
  rowsReturned: number;
  byEndpoint: Array<{
    endpoint: string;
    requests: number;
    cacheHits: number;
    rowsReturned: number;
    costUsd: number;
  }>;
}

const DEFAULT_TIER_BUDGET_USD: Record<string, number> = {
  founder_free: 5,
  starter: 15,
  growth: 50,
  agency: 150,
};

@Injectable()
export class BacklinkBudgetService {
  private readonly logger = new Logger(BacklinkBudgetService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  private currentMonthStart(): Date {
    const now = new Date();
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0));
  }

  async resolveMonthlyBudgetUsd(projectId: string): Promise<{
    budgetUsd: number;
    organizationId: string | null;
  }> {
    const envOverride = Number(this.config.get<string>('BACKLINK_MONTHLY_BUDGET_USD'));
    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: {
        organizationId: true,
        organization: { select: { subscriptionTier: true } },
      },
    });
    const organizationId = project?.organizationId ?? null;
    if (Number.isFinite(envOverride) && envOverride > 0) {
      return { budgetUsd: envOverride, organizationId };
    }
    const tier = (project?.organization?.subscriptionTier || 'starter').toLowerCase();
    return {
      budgetUsd: DEFAULT_TIER_BUDGET_USD[tier] ?? DEFAULT_TIER_BUDGET_USD.starter,
      organizationId,
    };
  }

  async assertWithinBudget(projectId: string, endpoint: string, target: string): Promise<{
    organizationId: string | null;
    monthlyBudgetUsd: number;
    spentUsd: number;
  }> {
    const { budgetUsd, organizationId } = await this.resolveMonthlyBudgetUsd(projectId);
    const monthStart = this.currentMonthStart();
    const agg = await this.prisma.backlinkApiUsageLedger.aggregate({
      where: {
        projectId,
        createdAt: { gte: monthStart },
        status: 'SUCCESS',
      },
      _sum: { costUsd: true },
    });
    const spentUsd = Number((agg._sum.costUsd ?? 0).toFixed(6));

    if (spentUsd >= budgetUsd) {
      await this.recordUsage({
        projectId,
        organizationId,
        endpoint,
        target,
        rowsReturned: 0,
        costUsd: 0,
        cacheHit: false,
        status: 'BUDGET_BLOCKED',
        errorCode: 'BACKLINK_BUDGET_EXCEEDED',
      });
      throw new HttpException(
        {
          code: 'BACKLINK_BUDGET_EXCEEDED',
          message: `Monthly backlink API budget ($${budgetUsd.toFixed(2)}) reached for this project ($${spentUsd.toFixed(4)} spent). Cached and live-verified data remain available.`,
          spentUsd,
          monthlyBudgetUsd: budgetUsd,
        },
        HttpStatus.PAYMENT_REQUIRED,
      );
    }

    return { organizationId, monthlyBudgetUsd: budgetUsd, spentUsd };
  }

  async recordUsage(entry: {
    projectId: string;
    organizationId?: string | null;
    provider?: string;
    endpoint: string;
    target: string;
    rowsReturned?: number;
    costUsd?: number | null;
    cacheHit?: boolean;
    status?: 'SUCCESS' | 'FAILED' | 'BUDGET_BLOCKED';
    errorCode?: string | null;
    durationMs?: number | null;
  }): Promise<void> {
    try {
      await this.prisma.backlinkApiUsageLedger.create({
        data: {
          projectId: entry.projectId,
          organizationId: entry.organizationId ?? null,
          provider: entry.provider ?? 'dataforseo',
          endpoint: entry.endpoint,
          target: entry.target,
          rowsReturned: entry.rowsReturned ?? 0,
          costUsd: typeof entry.costUsd === 'number' && Number.isFinite(entry.costUsd) ? entry.costUsd : 0,
          cacheHit: Boolean(entry.cacheHit),
          status: entry.status ?? 'SUCCESS',
          errorCode: entry.errorCode ?? null,
          durationMs: entry.durationMs ?? null,
        },
      });
    } catch (err: any) {
      this.logger.warn(`Failed to record backlink API usage ledger entry: ${err?.message || err}`);
    }
  }

  async getUsageSummary(projectId: string): Promise<BacklinkUsageSummary> {
    const monthStart = this.currentMonthStart();
    const [{ budgetUsd }, rows] = await Promise.all([
      this.resolveMonthlyBudgetUsd(projectId),
      this.prisma.backlinkApiUsageLedger.findMany({
        where: { projectId, createdAt: { gte: monthStart } },
        select: {
          endpoint: true,
          rowsReturned: true,
          costUsd: true,
          cacheHit: true,
          status: true,
        },
      }),
    ]);

    let totalCostUsd = 0;
    let totalRequests = 0;
    let cacheHits = 0;
    let rowsReturned = 0;
    const byEndpointMap = new Map<
      string,
      { endpoint: string; requests: number; cacheHits: number; rowsReturned: number; costUsd: number }
    >();

    for (const row of rows) {
      totalRequests += 1;
      if (row.cacheHit) cacheHits += 1;
      rowsReturned += row.rowsReturned;
      if (row.status === 'SUCCESS') totalCostUsd += row.costUsd;

      const cur = byEndpointMap.get(row.endpoint) ?? {
        endpoint: row.endpoint,
        requests: 0,
        cacheHits: 0,
        rowsReturned: 0,
        costUsd: 0,
      };
      cur.requests += 1;
      if (row.cacheHit) cur.cacheHits += 1;
      cur.rowsReturned += row.rowsReturned;
      if (row.status === 'SUCCESS') cur.costUsd += row.costUsd;
      byEndpointMap.set(row.endpoint, cur);
    }

    const roundedCost = Number(totalCostUsd.toFixed(4));
    const remainingBudgetUsd = Number(Math.max(0, budgetUsd - roundedCost).toFixed(4));

    return {
      monthStart: monthStart.toISOString(),
      totalCostUsd: roundedCost,
      monthlyBudgetUsd: budgetUsd,
      remainingBudgetUsd,
      budgetExceeded: roundedCost >= budgetUsd,
      totalRequests,
      cacheHits,
      cacheHitRate: totalRequests > 0 ? Math.round((cacheHits / totalRequests) * 100) : 0,
      rowsReturned,
      byEndpoint: [...byEndpointMap.values()]
        .map((e) => ({ ...e, costUsd: Number(e.costUsd.toFixed(4)) }))
        .sort((a, b) => b.costUsd - a.costUsd || b.requests - a.requests),
    };
  }
}
