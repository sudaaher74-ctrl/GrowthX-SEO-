import { Injectable, Logger, Optional } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { PrismaService } from '../../../database/prisma.service';
import { GoogleIntegrationStateService } from '../../integrations/google/google-integration-state.service';
import { SearchConsoleInsightsService } from '../../integrations/google/search-console-insights.service';
import { AnalyticsReportService } from '../../integrations/google/analytics-report.service';
import { OWN_OR_CLAIM_SCOPE_WHERE } from '../../crawler/website-scope';

@Injectable()
export class InvestigationToolsService {
  private readonly logger = new Logger(InvestigationToolsService.name);

  constructor(
    private prisma: PrismaService,
    @Optional() private readonly googleState?: GoogleIntegrationStateService,
    @Optional() private readonly gscInsights?: SearchConsoleInsightsService,
    @Optional() private readonly ga4Reports?: AnalyticsReportService,
    @Optional() private readonly moduleRef?: ModuleRef,
  ) {}

  private resolveOptional<T>(injected: T | undefined, token: new (...args: any[]) => T): T | undefined {
    if (injected) return injected;
    if (!this.moduleRef) return undefined;
    try {
      return this.moduleRef.get(token, { strict: false });
    } catch {
      return undefined;
    }
  }

  /**
   * Tool: Queries the SEO Knowledge Graph (open issues from the latest completed crawl).
   */
  async queryKnowledgeGraph(projectId: string): Promise<string> {
    this.logger.log(`Tool Executing: queryKnowledgeGraph for ${projectId}`);

    let crawlJobId: string | undefined;
    const latestCrawl = await this.prisma.crawlJob?.findFirst?.({
      where: {
        status: 'COMPLETED',
        website: { projectId, ...OWN_OR_CLAIM_SCOPE_WHERE },
      },
      orderBy: { finishedAt: 'desc' },
      select: { id: true },
    });
    if (latestCrawl?.id) {
      crawlJobId = latestCrawl.id;
    }

    const issues = await this.prisma.issue.findMany({
      where: {
        ...(crawlJobId ? { crawlJobId } : { crawlJob: { website: { projectId, ...OWN_OR_CLAIM_SCOPE_WHERE } } }),
        status: { not: 'RESOLVED' },
      },
      take: 10,
    });

    if (issues.length === 0) {
      return JSON.stringify({ status: 'healthy', issues_found: 0 });
    }

    return JSON.stringify(
      issues.map((i) => ({
        url: i.affectedUrl,
        type: i.issueType,
        severity: i.severity,
        recommendation: i.recommendation,
      })),
    );
  }

  /**
   * Tool: Authoritative Google Search Console and GA4 metrics (last 28 days).
   *
   * Reads the same workspace-scoped state and cached report services used by
   * Settings, Dashboard, Organic Search, and Traffic. Never returns a hardcoded
   * "not connected" claim when integrations are connected or when a read fails.
   */
  async getTrafficMetrics(projectId: string): Promise<string> {
    const googleState = this.resolveOptional(this.googleState, GoogleIntegrationStateService);
    const gscInsights = this.resolveOptional(this.gscInsights, SearchConsoleInsightsService);
    const ga4Reports = this.resolveOptional(this.ga4Reports, AnalyticsReportService);

    if (!googleState && !gscInsights && !ga4Reports) {
      return JSON.stringify({
        available: false,
        state: 'NOT_MEASURED',
        reason: 'Google Search Console and GA4 reporting services are unavailable in this context.',
      });
    }

    try {
      let hadError = false;
      const [snapshot, gscSummary, ga4Report] = await Promise.all([
        googleState?.getProjectSnapshot(projectId).catch((err) => {
          hadError = true;
          this.logger.warn(`googleState failed in getTrafficMetrics: ${err?.message}`);
          return null;
        }) ?? Promise.resolve(null),
        gscInsights?.summary(projectId, 28).catch((err) => {
          hadError = true;
          this.logger.warn(`gscInsights.summary failed in getTrafficMetrics: ${err?.message}`);
          return null;
        }) ?? Promise.resolve(null),
        ga4Reports?.read(projectId, '28d').catch((err) => {
          hadError = true;
          this.logger.warn(`ga4Reports.read failed in getTrafficMetrics: ${err?.message}`);
          return null;
        }) ?? Promise.resolve(null),
      ]);

      if (!snapshot && !gscSummary && !ga4Report && hadError) {
        return JSON.stringify({
          available: false,
          state: 'ERROR',
          reason: 'Unable to read Google Search Console or GA4 status because the lookup failed.',
        });
      }

      const gscState = snapshot?.searchConsole?.state ?? (gscSummary ? 'DATA_AVAILABLE' : 'NOT_CONNECTED');
      const ga4State = snapshot?.analytics?.state ?? (ga4Report?.state === 'READY' ? 'DATA_AVAILABLE' : 'NOT_CONNECTED');

      const gscConnected = !['NOT_CONNECTED', 'AUTHORIZED'].includes(gscState);
      const ga4Connected = !['NOT_CONNECTED', 'AUTHORIZED'].includes(ga4State);

      if (!gscConnected && !ga4Connected) {
        return JSON.stringify({
          available: false,
          state: 'DISCONNECTED',
          reason: 'Neither Google Search Console nor Google Analytics 4 is connected for this project.',
          searchConsole: { connected: false, state: gscState },
          analytics: { connected: false, state: ga4State },
        });
      }

      const ga4Data = ga4Report?.state === 'READY' ? ga4Report.data : null;
      return JSON.stringify({
        available: Boolean(gscSummary || ga4Data),
        searchConsole: {
          connected: gscConnected,
          state: gscState,
          propertyId: snapshot?.searchConsole?.propertyId ?? null,
          summary28d: gscSummary
            ? {
                clicks: gscSummary.clicks.current,
                impressions: gscSummary.impressions.current,
                ctr: gscSummary.ctr.current,
                position: gscSummary.position.current,
                startDate: gscSummary.range.start,
                endDate: gscSummary.range.end,
              }
            : null,
        },
        analytics: {
          connected: ga4Connected,
          state: ga4Report?.state ?? ga4State,
          propertyName: ga4Report?.propertyName ?? snapshot?.analytics?.propertyName ?? null,
          totals28d: ga4Data?.totals ?? null,
          keyEventsNote:
            ga4Data?.totals?.keyEvents === 0
              ? '0 displayed key events does not prove whether conversion events are unconfigured or zero completions occurred.'
              : null,
          landingPages: (ga4Data?.landingPages ?? []).slice(0, 15).map((lp) => ({
            page: lp.page,
            sessions: lp.sessions,
            keyEvents: lp.keyEvents ?? null,
          })),
        },
      });
    } catch (err: any) {
      this.logger.warn(`getTrafficMetrics failed for ${projectId}: ${err?.message}`);
      return JSON.stringify({
        available: false,
        state: 'ERROR',
        reason: `Unable to read Google Search Console or GA4 metrics: ${err?.message || 'unknown error'}.`,
      });
    }
  }

  /** Tool: competitor intelligence. Same contract as above. */
  async getCompetitorData(projectId: string): Promise<string> {
    const competitors = await this.prisma.competitorDomain.findMany({
      where: { projectId },
      select: { domain: true, label: true },
    });

    if (competitors.length === 0) {
      return JSON.stringify({
        available: false,
        reason: 'No competitors are being tracked for this project yet.',
      });
    }

    return JSON.stringify({ available: true, competitors });
  }
}
