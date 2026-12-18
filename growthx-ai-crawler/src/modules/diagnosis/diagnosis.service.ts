import { Injectable, NotFoundException, BadRequestException, Logger, Optional } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { MultiAiRouterService } from '../ai-search/multi-ai-router/multi-ai-router.service';
import { AiTask } from '../ai-search/multi-ai-router/multi-ai-router.types';
import { extractAndParseJson } from '../ai-engine/utils/json-extractor.util';
import {
  GoogleIntegrationStateService,
  GoogleIntegrationState,
} from '../integrations/google/google-integration-state.service';
import { SearchConsoleInsightsService } from '../integrations/google/search-console-insights.service';
import { AnalyticsReportService, Ga4Range } from '../integrations/google/analytics-report.service';
import { UnifiedReportContextService } from '../report-context/unified-report-context.service';
import { OWN_OR_CLAIM_SCOPE_WHERE, competitorScope } from '../crawler/website-scope';
import {
  DiagnosisAction,
  DiagnosisHistoryTurn,
  DiagnosisResult,
  EvidenceRecord,
  InvestigationAiVisibilityFacts,
  InvestigationAuditFacts,
  InvestigationBundle,
  InvestigationCompetitorFacts,
  InvestigationGa4Facts,
  InvestigationGscFacts,
  ParsedQuestion,
  SourceConnectionState,
  SourceStatus,
} from './diagnosis.types';
import {
  ModelDiagnosisPayload,
  buildDeterministicDiagnosis,
  normalizeDomain,
  normalizeUrlPath,
  parseQuestion,
  validateAnswerAgainstBundle,
} from './diagnosis.logic';

const DIAGNOSIS_JSON_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    directAnswer: { type: 'string' },
    measured: { type: 'array', items: { type: 'string' } },
    likelyExplanations: { type: 'array', items: { type: 'string' } },
    needsVerification: { type: 'array', items: { type: 'string' } },
    actions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          target: { type: 'string' },
          reason: { type: 'string' },
          metricToMonitor: { type: 'string' },
          priority: { type: 'string', enum: ['HIGH', 'MEDIUM', 'LOW'] },
          effort: { type: 'string', enum: ['LOW', 'MEDIUM', 'HIGH'] },
        },
        required: ['title', 'target', 'reason', 'metricToMonitor', 'priority', 'effort'],
      },
    },
  },
  required: ['directAnswer', 'measured', 'likelyExplanations', 'needsVerification', 'actions'],
};

function mapGoogleState(state: GoogleIntegrationState): SourceConnectionState {
  switch (state) {
    case 'DATA_AVAILABLE':
      return 'CONNECTED_WITH_DATA';
    case 'NO_DATA_AVAILABLE':
      return 'CONNECTED_ZERO_RESULTS';
    case 'SYNCING':
    case 'CONNECTED':
      return 'CONNECTED_LOADING';
    case 'STALE':
      return 'STALE_OR_PARTIAL';
    case 'AUTHORIZED':
      return 'NOT_CONFIGURED';
    case 'EXPIRED':
    case 'PERMISSION_DENIED':
    case 'FAILED':
      return 'ERROR';
    case 'NOT_CONNECTED':
    default:
      return 'DISCONNECTED';
  }
}

function formatDateRange(start: Date | string | null | undefined, end: Date | string | null | undefined): string | null {
  if (!start || !end) return null;
  const s = typeof start === 'string' ? start.slice(0, 10) : start.toISOString().slice(0, 10);
  const e = typeof end === 'string' ? end.slice(0, 10) : end.toISOString().slice(0, 10);
  return `${s} to ${e}`;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function stripMarkdown(s: string): string {
  return String(s || '')
    .replace(/\*\*/g, '')
    .replace(/^#{1,6}\s*/gm, '')
    .replace(/`([^`]+)`/g, '$1')
    .trim();
}

export function formatDiagnosisAsText(result: DiagnosisResult): string {
  const sections: string[] = [stripMarkdown(result.directAnswer)];

  if (result.diagnosis.measured.length > 0) {
    sections.push(
      `What the data shows:\n${result.diagnosis.measured.map((m) => `• ${stripMarkdown(m)}`).join('\n')}`,
    );
  }
  if (result.diagnosis.likelyExplanations.length > 0) {
    sections.push(
      `Most likely explanations:\n${result.diagnosis.likelyExplanations.map((l) => `• ${stripMarkdown(l)}`).join('\n')}`,
    );
  }
  if (result.actions.length > 0) {
    sections.push(
      `Top prioritized actions:\n${result.actions
        .map((a, i) => `${i + 1}. [${a.priority}] ${stripMarkdown(a.title)} (${stripMarkdown(a.target)}) — ${stripMarkdown(a.reason)} Monitor: ${stripMarkdown(a.metricToMonitor)}`)
        .join('\n')}`,
    );
  }
  const combinedUnknowns = [...new Set([...(result.diagnosis.needsVerification ?? []), ...(result.unknowns ?? [])])].filter(Boolean);
  if (combinedUnknowns.length > 0) {
    sections.push(
      `Important missing evidence:\n${combinedUnknowns.map((u) => `• ${stripMarkdown(u)}`).join('\n')}`,
    );
  }

  return sections.join('\n\n');
}

@Injectable()
export class DiagnosisService {
  private readonly logger = new Logger(DiagnosisService.name);
  private readonly history = new Map<string, DiagnosisResult[]>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly aiRouter: MultiAiRouterService,
    private readonly googleState: GoogleIntegrationStateService,
    private readonly gscInsights: SearchConsoleInsightsService,
    private readonly ga4Reports: AnalyticsReportService,
    @Optional() private readonly reportContext?: UnifiedReportContextService,
  ) {}

  parseQuestion(question: string, defaultRangeDays: 7 | 28 | 90 = 28): ParsedQuestion {
    return parseQuestion(question, defaultRangeDays);
  }

  async investigate(
    projectId: string,
    question: string,
    options?: {
      rangeDays?: 7 | 28 | 90;
      history?: DiagnosisHistoryTurn[];
    },
  ): Promise<DiagnosisResult> {
    const project = await this.prisma.project.findUnique({ where: { id: projectId } });
    if (!project) throw new NotFoundException('Project not found');

    const ownWebsite = await this.prisma.website?.findFirst?.({
      where: { projectId, ...OWN_OR_CLAIM_SCOPE_WHERE },
      orderBy: { createdAt: 'asc' },
      select: { id: true, domain: true },
    });
    const canonicalDomain = ownWebsite?.domain || project.name;
    const projectDomainNorm = normalizeDomain(canonicalDomain);
    const defaultRange: 7 | 28 | 90 = options?.rangeDays === 7 || options?.rangeDays === 90 ? options.rangeDays : 28;
    const parsed = this.parseQuestion(question, defaultRange);

    // Check tracked competitors so asking about a tracked competitor's domain is allowed (as competitor comparison),
    // while asking about an unrelated workspace/domain is strictly blocked from reading this workspace's private data.
    const competitorRows = (await this.prisma.competitorDomain?.findMany?.({
      where: { projectId },
      select: { id: true, domain: true, label: true },
      take: 20,
    })) ?? [];
    const trackedCompDomains = new Set(competitorRows.map((c: any) => normalizeDomain(c.domain)));

    if (
      parsed.targetDomainMentioned &&
      parsed.targetDomainMentioned !== projectDomainNorm &&
      !trackedCompDomains.has(parsed.targetDomainMentioned)
    ) {
      throw new BadRequestException(
        `The domain "${parsed.targetDomainMentioned}" does not match the active workspace (${canonicalDomain}). Please select or add ${parsed.targetDomainMentioned} before asking for its private analytics or audit data.`,
      );
    }

    // Build authoritative server-side bundle directly from DB/services (never trusting client-supplied counters)
    const bundle = await this.gatherBundle(
      projectId,
      project.organizationId,
      canonicalDomain,
      ownWebsite?.id ?? null,
      competitorRows,
      parsed,
    );

    const modelPayload = await this.synthesizeAndValidate(bundle, parsed, options?.history);

    const result: DiagnosisResult = {
      id: `diag-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      projectId,
      domain: canonicalDomain,
      question,
      category: parsed.category,
      rangeDays: parsed.rangeDays,
      directAnswer: stripMarkdown(modelPayload.payload.directAnswer),
      sourceStatuses: bundle.sourceStatuses,
      investigationSteps: bundle.investigationSteps,
      evidence: bundle.evidence,
      diagnosis: {
        measured: modelPayload.payload.measured.map(stripMarkdown).filter(Boolean),
        likelyExplanations: modelPayload.payload.likelyExplanations.map(stripMarkdown).filter(Boolean),
        needsVerification: modelPayload.payload.needsVerification.map(stripMarkdown).filter(Boolean),
      },
      actions: this.normalizeActions(modelPayload.payload.actions),
      unknowns: bundle.unknowns,
      validationIssues: modelPayload.validationIssues.length > 0 ? modelPayload.validationIssues : undefined,
      usedDeterministicAnswer: modelPayload.usedDeterministic,
      createdAt: new Date().toISOString(),
      aiTaskUsed: AiTask.SEO_ANALYSIS,
      model: modelPayload.model,
    };

    const existing = this.history.get(projectId) ?? [];
    this.history.set(projectId, [result, ...existing].slice(0, 20));
    return result;
  }

  getHistory(projectId: string): DiagnosisResult[] {
    return this.history.get(projectId) ?? [];
  }

  private normalizeActions(raw: DiagnosisAction[] | undefined): DiagnosisAction[] {
    if (!Array.isArray(raw)) return [];
    const allowedPrio = new Set(['HIGH', 'MEDIUM', 'LOW']);
    return raw
      .filter((a) => a && typeof a.title === 'string' && a.title.trim().length > 0)
      .slice(0, 6)
      .map((a) => ({
        title: stripMarkdown(a.title),
        target: stripMarkdown(a.target || 'Workspace'),
        reason: stripMarkdown(a.reason || 'Based on measured workspace data.'),
        metricToMonitor: stripMarkdown(a.metricToMonitor || 'Relevant KPI over next 28 days'),
        priority: (allowedPrio.has(a.priority) ? a.priority : 'MEDIUM') as 'HIGH' | 'MEDIUM' | 'LOW',
        effort: (allowedPrio.has(a.effort) ? a.effort : 'MEDIUM') as 'LOW' | 'MEDIUM' | 'HIGH',
        reportPath: a.reportPath,
      }));
  }

  private async gatherBundle(
    projectId: string,
    organizationId: string,
    domain: string,
    websiteId: string | null,
    competitorRows: Array<{ id: string; domain: string; label: string | null }>,
    parsed: ParsedQuestion,
  ): Promise<InvestigationBundle> {
    const rangeDays = parsed.rangeDays;
    const ga4Range = `${rangeDays}d` as Ga4Range;
    const investigationSteps: string[] = [
      `Classified question as "${parsed.category.replace(/_/g, ' ')}" for ${domain} (window: last ${rangeDays} days).`,
    ];
    const evidence: EvidenceRecord[] = [];
    const unknowns: string[] = [];

    const needsGsc =
      parsed.isBroadDiagnosis ||
      parsed.categories.some((c) => ['exact_metrics', 'search_visibility', 'change_investigation', 'business_opportunity', 'general'].includes(c)) ||
      parsed.mentionedPaths.length > 0;
    const needsGa4 =
      parsed.isBroadDiagnosis ||
      parsed.categories.some((c) => ['exact_metrics', 'conversion', 'change_investigation', 'business_opportunity', 'general'].includes(c)) ||
      parsed.mentionedPaths.length > 0;
    const needsAudit =
      parsed.isBroadDiagnosis ||
      parsed.categories.some((c) => ['business_opportunity', 'search_visibility', 'change_investigation'].includes(c)) ||
      /audit|technical|health|issue|tag|title|meta|h1|js|javascript|schema|crawl/.test(parsed.rawQuestion.toLowerCase());
    const needsCompetitors =
      parsed.isBroadDiagnosis ||
      parsed.categories.includes('competitor') ||
      competitorRows.some((c) => parsed.rawQuestion.toLowerCase().includes((c.label || c.domain).toLowerCase()));
    const needsAi =
      parsed.isBroadDiagnosis ||
      parsed.categories.includes('ai_visibility') ||
      parsed.categories.includes('competitor');

    // Authoritative Google connection status + business profile in parallel
    const [googleSnapshot, businessCtx] = await Promise.all([
      this.googleState.getProjectSnapshot(projectId).catch((err) => {
        this.logger.warn(`GoogleIntegrationStateService failed for ${projectId}: ${err?.message}`);
        return null;
      }),
      this.reportContext?.buildForProject(projectId).catch(() => null) ?? Promise.resolve(null),
    ]);

    const businessProfile = businessCtx
      ? {
          businessName: businessCtx.businessName,
          industry: businessCtx.industry,
          offerings: businessCtx.offerings ?? [],
          serviceAreas: businessCtx.serviceAreas ?? [],
          coveredAreas: businessCtx.coveredAreas ?? [],
          businessGoal: businessCtx.businessGoal,
          source: 'business_profile',
        }
      : null;

    // Fetch required sources in parallel (errors are captured as ERROR state, never collapsed into DISCONNECTED)
    const [gsc, ga4, audit, competitors, aiVisibility] = await Promise.all([
      this.fetchGsc(projectId, rangeDays, googleSnapshot?.searchConsole ?? null, parsed, needsGsc),
      this.fetchGa4(projectId, ga4Range, googleSnapshot?.analytics ?? null, parsed, needsGa4),
      this.fetchAudit(websiteId, domain, needsAudit),
      this.fetchCompetitors(projectId, competitorRows, parsed, needsCompetitors),
      this.fetchAiVisibility(projectId, parsed, needsAi),
    ]);

    const sourceStatuses: SourceStatus[] = [gsc.status, ga4.status, audit.status, competitors.status, aiVisibility.status];

    // Record investigation steps and evidence entries
    if (needsGsc) {
      investigationSteps.push(
        `Checked Google Search Console: ${gsc.status.state}${gsc.propertyId ? ` (${gsc.propertyId})` : ''}${gsc.dateRange ? `, ${gsc.dateRange}` : ''}.`,
      );
      if (gsc.summary) {
        evidence.push({
          id: 'ev-gsc-summary',
          source: 'GSC',
          entity: gsc.propertyId || domain,
          reportPath: '/organic-search',
          metricLabel: `Search Console Totals (${rangeDays}d)`,
          value: `${gsc.summary.clicks.toLocaleString('en-US')} clicks · ${gsc.summary.impressions.toLocaleString('en-US')} impressions · ${gsc.summary.ctrPct}% CTR · pos ${gsc.summary.position}`,
          dateRange: gsc.dateRange || `Last ${rangeDays} days`,
          collectedAt: gsc.status.collectedAt,
          status: 'MEASURED',
        });
      }
      for (const mp of gsc.matchedPages) {
        investigationSteps.push(
          `Matched GSC page ${mp.path}: ${mp.clicks} clicks, ${mp.impressions} impressions, avg pos ${mp.position}.`,
        );
        evidence.push({
          id: `ev-gsc-page-${mp.path}`,
          source: 'GSC',
          entity: mp.path,
          url: mp.url,
          reportPath: '/organic-search',
          metricLabel: `GSC Page (${mp.path})`,
          value: `${mp.clicks} clicks · ${mp.impressions} impressions · ${mp.ctrPct}% CTR · pos ${mp.position}`,
          dateRange: gsc.dateRange || `Last ${rangeDays} days`,
          collectedAt: gsc.status.collectedAt,
          status: 'MEASURED',
        });
        for (const q of mp.queries.slice(0, 5)) {
          evidence.push({
            id: `ev-gsc-pq-${mp.path}-${q.query}`,
            source: 'GSC',
            entity: `${mp.path} ← "${q.query}"`,
            reportPath: '/organic-search',
            metricLabel: `Query for ${mp.path}`,
            value: `${q.clicks} clicks · ${q.impressions} impr · pos ${q.position}`,
            dateRange: gsc.dateRange || `Last ${rangeDays} days`,
            status: 'MEASURED',
          });
        }
      }
      if (!gsc.connected && gsc.status.state === 'DISCONNECTED') {
        unknowns.push('Google Search Console is not connected for this workspace.');
      } else if (gsc.status.state === 'ERROR') {
        unknowns.push(`Google Search Console read error: ${gsc.status.note || 'check connection'}.`);
      }
    }

    if (needsGa4) {
      investigationSteps.push(
        `Checked Google Analytics 4: ${ga4.status.state}${ga4.propertyName ? ` (${ga4.propertyName})` : ''}${ga4.dateRange ? `, ${ga4.dateRange}` : ''}.`,
      );
      if (ga4.totals) {
        const keLabel = ga4.totals.keyEvents === null ? 'key events not measured' : `${ga4.totals.keyEvents} displayed key events`;
        evidence.push({
          id: 'ev-ga4-totals',
          source: 'GA4',
          entity: ga4.propertyName || domain,
          reportPath: '/traffic',
          metricLabel: `GA4 Totals (${rangeDays}d)`,
          value: `${ga4.totals.sessions.toLocaleString('en-US')} sessions · ${ga4.totals.activeUsers.toLocaleString('en-US')} users · ${ga4.totals.engagementRatePct}% eng · ${keLabel}`,
          dateRange: ga4.dateRange || `Last ${rangeDays} days`,
          collectedAt: ga4.syncedAt,
          status: 'MEASURED',
        });
      }
      const lpToInclude =
        parsed.category === 'exact_metrics' && ga4.matchedLandingPages.length > 0
          ? ga4.matchedLandingPages
          : parsed.category === 'conversion'
            ? ga4.landingPages.slice(0, 12)
            : ga4.matchedLandingPages.length > 0
              ? ga4.matchedLandingPages.slice(0, 5)
              : ga4.landingPages.slice(0, 5);
      for (const lp of lpToInclude) {
        const keLabel = lp.keyEvents === null ? 'key events not measured' : `${lp.keyEvents} displayed key events`;
        evidence.push({
          id: `ev-ga4-lp-${lp.page}`,
          source: 'GA4',
          entity: lp.page,
          reportPath: '/traffic',
          metricLabel: `GA4 Landing Page (${lp.page})`,
          value: `${lp.sessions} sessions · ${keLabel} · ${lp.engagementRatePct}% eng`,
          dateRange: ga4.dateRange || `Last ${rangeDays} days`,
          collectedAt: ga4.syncedAt,
          status: 'MEASURED',
        });
      }
      if (ga4.connected && ga4.keyEventsConfigState === 'ZERO_OR_UNCONFIGURED_UNKNOWN') {
        unknowns.push('GA4 displays 0 key events. Reigel cannot verify from the cached GA4 Data API snapshot alone whether conversion events are unconfigured or configured with zero completions.');
      } else if (!ga4.connected && ga4.status.state === 'DISCONNECTED') {
        unknowns.push('Google Analytics 4 is not connected for this workspace.');
      }
    }

    if (needsAudit) {
      investigationSteps.push(
        `Checked Website Audit: ${audit.status.state}${audit.healthScore != null ? ` (score ${audit.healthScore}/100, ${audit.pagesCrawled}/${audit.pagesDiscovered} pages)` : ''}.`,
      );
      if (audit.healthScore !== null) {
        evidence.push({
          id: 'ev-audit-health',
          source: 'WEBSITE_AUDIT',
          entity: domain,
          reportPath: '/website',
          metricLabel: 'Website Audit Health Score',
          value: `${audit.healthScore}/100 (${audit.pagesCrawled}/${audit.pagesDiscovered} pages crawled)`,
          dateRange: audit.finishedAt ? `Crawled ${audit.finishedAt.slice(0, 10)}` : 'Latest crawl',
          collectedAt: audit.finishedAt,
          status: 'MEASURED',
        });
      }
    }

    if (needsCompetitors) {
      investigationSteps.push(
        `Checked Competitor Intelligence: ${competitors.competitors.length} tracked competitor(s).`,
      );
      for (const c of competitors.competitors) {
        evidence.push({
          id: `ev-comp-${c.domain}`,
          source: 'COMPETITOR',
          entity: c.domain,
          reportPath: '/competitor-intelligence',
          metricLabel: `Competitor (${c.label || c.domain})`,
          value: `${c.pagesCrawled}/${c.pagesDiscovered} pages crawled${c.healthScore != null ? ` · score ${c.healthScore}/100` : ''}${c.partial ? ' (partial)' : ''}`,
          dateRange: c.finishedAt ? `Crawled ${c.finishedAt.slice(0, 10)}` : 'Not yet crawled',
          collectedAt: c.finishedAt,
          status: c.pagesCrawled > 0 ? 'MEASURED' : 'UNAVAILABLE',
        });
      }
      if (competitors.competitors.length === 0) {
        unknowns.push('No competitors are currently tracked in Competitor Intelligence.');
      }
    }

    if (needsAi) {
      investigationSteps.push(
        `Checked AI Visibility: ${aiVisibility.checked} valid sampled checks (${aiVisibility.cited} mentions).`,
      );
      if (aiVisibility.checked > 0) {
        evidence.push({
          id: 'ev-ai-vis',
          source: 'AI_VISIBILITY',
          entity: domain,
          reportPath: '/ai-visibility',
          metricLabel: 'AI Visibility (sampled)',
          value: `${aiVisibility.cited}/${aiVisibility.checked} (${aiVisibility.citationRatePct}%) — ${aiVisibility.byProvider.map((p) => `${p.provider} ${p.cited}/${p.checked}`).join(', ')}`,
          dateRange: aiVisibility.scanDate ? `Scan ${aiVisibility.scanDate.slice(0, 10)}` : 'Latest scan',
          collectedAt: aiVisibility.scanDate,
          status: aiVisibility.scanStatus === 'PARTIAL' ? 'STALE' : 'MEASURED',
        });
      } else {
        unknowns.push('No AI Visibility scan responses are stored for this workspace.');
      }
    }

    return {
      projectId,
      organizationId,
      domain,
      rangeDays,
      businessProfile,
      gsc,
      ga4,
      audit,
      competitors,
      aiVisibility,
      sourceStatuses,
      investigationSteps,
      evidence,
      unknowns: [...new Set(unknowns)],
    };
  }

  private async fetchGsc(
    projectId: string,
    rangeDays: number,
    providerReport: any | null,
    parsed: ParsedQuestion,
    needed: boolean,
  ): Promise<InvestigationGscFacts> {
    const emptyStatus: SourceStatus = {
      source: 'GSC',
      state: providerReport ? mapGoogleState(providerReport.state) : 'NOT_MEASURED',
      propertyId: providerReport?.propertyId ?? null,
      propertyName: providerReport?.propertyName ?? null,
      collectedAt: providerReport?.lastSyncedAt ?? null,
      note: providerReport?.statusMessage ?? null,
    };
    const isConnected = providerReport
      ? !['NOT_CONNECTED', 'AUTHORIZED'].includes(providerReport.state)
      : false;

    const base: InvestigationGscFacts = {
      status: emptyStatus,
      connected: isConnected,
      hasData: false,
      propertyId: providerReport?.propertyId ?? null,
      dateRange: formatDateRange(providerReport?.dataPeriodStart, providerReport?.dataPeriodEnd),
      summary: null,
      topPages: [],
      topQueries: [],
      matchedPages: [],
      decliningQueries: [],
      strikingQueries: [],
    };

    if (!needed) return base;

    try {
      const [summaryRaw, topPagesRaw, topQueriesRaw, strikingRaw, decliningRaw] = await Promise.all([
        this.gscInsights.summary(projectId, rangeDays),
        this.gscInsights.top(projectId, 'PAGE', { days: rangeDays, limit: 100 }),
        this.gscInsights.top(projectId, 'QUERY', { days: rangeDays, limit: 50 }),
        parsed.isBroadDiagnosis || parsed.categories.includes('search_visibility') || parsed.categories.includes('business_opportunity')
          ? this.gscInsights.strikingDistance(projectId, { days: rangeDays, limit: 10 }).catch(() => [])
          : Promise.resolve([]),
        parsed.categories.includes('change_investigation') || parsed.isBroadDiagnosis
          ? this.gscInsights.declining(projectId, { days: rangeDays, limit: 10 }).catch(() => [])
          : Promise.resolve([]),
      ]);

      const topPages = (topPagesRaw ?? []).map((p: any) => ({
        url: p.key,
        path: normalizeUrlPath(p.key),
        clicks: Number(p.clicks ?? 0),
        impressions: Number(p.impressions ?? 0),
        ctrPct: round1(Number(p.ctr ?? 0) * 100),
        position: round1(Number(p.position ?? 0)),
      }));

      const topQueries = (topQueriesRaw ?? []).map((q: any) => ({
        query: q.key,
        clicks: Number(q.clicks ?? 0),
        impressions: Number(q.impressions ?? 0),
        ctrPct: round1(Number(q.ctr ?? 0) * 100),
        position: round1(Number(q.position ?? 0)),
      }));

      const hasData = Boolean(summaryRaw && (summaryRaw.clicks.current > 0 || summaryRaw.impressions.current > 0 || topPages.length > 0));
      const connected = isConnected || hasData;
      const dateRange = summaryRaw ? formatDateRange(summaryRaw.range.start, summaryRaw.range.end) : base.dateRange;

      // Match pages explicitly mentioned by path or keyword (e.g. "panvel")
      const matchedPageMap = new Map<string, (typeof topPages)[number]>();
      for (const reqPath of parsed.mentionedPaths) {
        for (const p of topPages) {
          if (p.path === reqPath) matchedPageMap.set(p.path, p);
        }
      }
      if (parsed.keywords.length > 0 && parsed.category !== 'exact_metrics') {
        for (const p of topPages) {
          if (p.path === '/') continue;
          const haystack = `${p.path} ${p.url}`.toLowerCase();
          if (parsed.keywords.some((kw) => haystack.includes(kw))) {
            matchedPageMap.set(p.path, p);
          }
        }
      }

      const matchedPagesList = [...matchedPageMap.values()]
        .sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions)
        .slice(0, 5);

      const matchedPages = await Promise.all(
        matchedPagesList.map(async (mp) => {
          const qs = await this.gscInsights
            .queriesForPage(projectId, mp.url, { days: rangeDays, limit: 10 })
            .catch(() => []);
          return {
            ...mp,
            queries: (qs ?? []).map((q: any) => ({
              query: q.query,
              clicks: Number(q.clicks ?? 0),
              impressions: Number(q.impressions ?? 0),
              ctrPct: round1(Number(q.ctr ?? 0) * 100),
              position: round1(Number(q.position ?? 0)),
            })),
          };
        }),
      );

      let state: SourceConnectionState = emptyStatus.state;
      if (hasData) {
        state = providerReport?.state === 'STALE' ? 'STALE_OR_PARTIAL' : 'CONNECTED_WITH_DATA';
      } else if (connected && (state === 'DISCONNECTED' || state === 'CONNECTED_WITH_DATA')) {
        state = 'CONNECTED_ZERO_RESULTS';
      }

      return {
        status: {
          source: 'GSC',
          state,
          propertyId: providerReport?.propertyId ?? null,
          propertyName: providerReport?.propertyName ?? null,
          dateRange,
          collectedAt: providerReport?.lastSyncedAt ?? null,
          note: providerReport?.statusMessage ?? null,
        },
        connected,
        hasData,
        propertyId: providerReport?.propertyId ?? null,
        dateRange,
        summary: summaryRaw
          ? {
              clicks: summaryRaw.clicks.current,
              impressions: summaryRaw.impressions.current,
              ctrPct: round1(summaryRaw.ctr.current * 100),
              position: round1(summaryRaw.position.current),
              priorClicks: summaryRaw.clicks.previous,
              priorImpressions: summaryRaw.impressions.previous,
            }
          : null,
        topPages: topPages.slice(0, 20),
        topQueries: topQueries.slice(0, 20),
        matchedPages,
        strikingQueries: (strikingRaw ?? []).slice(0, 8).map((s: any) => ({
          query: s.key ?? s.query,
          clicks: Number(s.clicks ?? 0),
          impressions: Number(s.impressions ?? 0),
          position: round1(Number(s.position ?? 0)),
        })),
        decliningQueries: (decliningRaw ?? []).slice(0, 8).map((d: any) => ({
          query: d.key ?? d.query,
          clicksBefore: Number(d.previousClicks ?? d.clicksBefore ?? 0),
          clicksAfter: Number(d.currentClicks ?? d.clicksAfter ?? 0),
          positionBefore: round1(Number(d.previousPosition ?? d.positionBefore ?? 0)),
          positionAfter: round1(Number(d.currentPosition ?? d.positionAfter ?? 0)),
        })),
      };
    } catch (err: any) {
      this.logger.warn(`GSC read failed for ${projectId}: ${err?.message}`);
      return {
        ...base,
        status: {
          ...emptyStatus,
          state: 'ERROR',
          note: err?.message || 'Failed to read Search Console metrics',
        },
      };
    }
  }

  private async fetchGa4(
    projectId: string,
    range: Ga4Range,
    providerReport: any | null,
    parsed: ParsedQuestion,
    needed: boolean,
  ): Promise<InvestigationGa4Facts> {
    const emptyStatus: SourceStatus = {
      source: 'GA4',
      state: providerReport ? mapGoogleState(providerReport.state) : 'NOT_MEASURED',
      propertyId: providerReport?.propertyId ?? null,
      propertyName: providerReport?.propertyName ?? null,
      collectedAt: providerReport?.lastSyncedAt ?? null,
      note: providerReport?.statusMessage ?? null,
    };

    const base: InvestigationGa4Facts = {
      status: emptyStatus,
      connected: providerReport ? !['NOT_CONNECTED', 'AUTHORIZED'].includes(providerReport.state) : false,
      hasData: false,
      propertyId: providerReport?.propertyId ?? null,
      propertyName: providerReport?.propertyName ?? null,
      dateRange: null,
      syncedAt: providerReport?.lastSyncedAt ?? null,
      totals: null,
      keyEventsConfigState: 'UNSUPPORTED_OR_NOT_MEASURED',
      landingPages: [],
      matchedLandingPages: [],
      channels: [],
    };

    if (!needed) return base;

    try {
      const report = await this.ga4Reports.read(projectId, range);
      const data = report.data;
      const dateRange = data ? formatDateRange(data.startDate, data.endDate) : null;
      const syncedAt = report.lastSyncedAt ?? providerReport?.lastSyncedAt ?? null;

      if (report.state === 'NOT_CONNECTED') {
        return {
          ...base,
          connected: false,
          status: { source: 'GA4', state: 'DISCONNECTED', note: report.message },
        };
      }
      if (report.state === 'NEEDS_SELECTION') {
        return {
          ...base,
          connected: false,
          status: { source: 'GA4', state: 'NOT_CONFIGURED', note: report.message },
        };
      }
      if (report.state === 'NEEDS_REAUTH' || report.state === 'ERROR') {
        return {
          ...base,
          connected: true,
          status: { source: 'GA4', state: 'ERROR', propertyName: report.propertyName, note: report.message },
        };
      }
      if (report.state === 'NEVER_SYNCED') {
        return {
          ...base,
          connected: true,
          propertyName: report.propertyName,
          status: { source: 'GA4', state: 'CONNECTED_LOADING', propertyName: report.propertyName, note: report.message },
        };
      }
      if (report.state === 'EMPTY' || !data) {
        return {
          ...base,
          connected: true,
          propertyName: report.propertyName,
          dateRange,
          syncedAt,
          status: { source: 'GA4', state: 'CONNECTED_ZERO_RESULTS', propertyName: report.propertyName, dateRange, collectedAt: syncedAt, note: report.message },
        };
      }

      const totalsKe = data.totals?.keyEvents ?? null;
      const keyEventsConfigState: InvestigationGa4Facts['keyEventsConfigState'] =
        totalsKe === null
          ? 'UNSUPPORTED_OR_NOT_MEASURED'
          : totalsKe > 0
            ? 'REPORTED_NONZERO'
            : 'ZERO_OR_UNCONFIGURED_UNKNOWN';

      const landingPages = (data.landingPages ?? []).map((lp) => ({
        page: lp.page,
        sessions: Number(lp.sessions ?? 0),
        engagementRatePct: round1(Number(lp.engagementRate ?? 0) * 100),
        keyEvents: lp.keyEvents === null || lp.keyEvents === undefined ? null : Number(lp.keyEvents),
      }));

      const matchedMap = new Map<string, (typeof landingPages)[number]>();
      for (const reqPath of parsed.mentionedPaths) {
        for (const lp of landingPages) {
          if (normalizeUrlPath(lp.page) === reqPath) matchedMap.set(lp.page, lp);
        }
      }
      if (parsed.keywords.length > 0 && parsed.category !== 'exact_metrics') {
        for (const lp of landingPages) {
          if (lp.page === '/') continue;
          const lower = lp.page.toLowerCase();
          if (parsed.keywords.some((kw) => lower.includes(kw))) {
            matchedMap.set(lp.page, lp);
          }
        }
      }

      return {
        status: {
          source: 'GA4',
          state: 'CONNECTED_WITH_DATA',
          propertyId: providerReport?.propertyId ?? null,
          propertyName: report.propertyName ?? providerReport?.propertyName ?? null,
          dateRange,
          collectedAt: syncedAt,
          note: keyEventsConfigState === 'ZERO_OR_UNCONFIGURED_UNKNOWN'
            ? 'Connected with sessions; 0 displayed key events (cannot distinguish unconfigured vs zero completions).'
            : null,
        },
        connected: true,
        hasData: (data.totals?.sessions ?? 0) > 0 || landingPages.length > 0,
        propertyId: providerReport?.propertyId ?? null,
        propertyName: report.propertyName ?? providerReport?.propertyName ?? null,
        dateRange,
        syncedAt,
        totals: {
          sessions: Number(data.totals?.sessions ?? 0),
          activeUsers: Number(data.totals?.activeUsers ?? 0),
          engagementRatePct: round1(Number(data.totals?.engagementRate ?? 0) * 100),
          views: Number(data.totals?.views ?? 0),
          keyEvents: totalsKe,
        },
        keyEventsConfigState,
        landingPages: landingPages.slice(0, 25),
        matchedLandingPages: [...matchedMap.values()],
        channels: (data.channels ?? []).slice(0, 10).map((c) => ({
          channel: c.channel,
          sessions: Number(c.sessions ?? 0),
          users: Number(c.users ?? 0),
          keyEvents: c.keyEvents === null || c.keyEvents === undefined ? null : Number(c.keyEvents),
        })),
      };
    } catch (err: any) {
      this.logger.warn(`GA4 read failed for ${projectId}: ${err?.message}`);
      return {
        ...base,
        status: { ...emptyStatus, state: 'ERROR', note: err?.message || 'Failed to read GA4 report' },
      };
    }
  }

  private async fetchAudit(
    websiteId: string | null,
    domain: string,
    needed: boolean,
  ): Promise<InvestigationAuditFacts> {
    const base: InvestigationAuditFacts = {
      status: { source: 'WEBSITE_AUDIT', state: 'NOT_MEASURED' },
      crawlId: null,
      healthScore: null,
      pagesCrawled: 0,
      pagesDiscovered: 0,
      finishedAt: null,
      topIssueGroups: [],
    };
    if (!needed || !websiteId) return base;

    try {
      const latestCrawl = await this.prisma.crawlJob.findFirst({
        where: { websiteId, status: 'COMPLETED' },
        orderBy: { finishedAt: 'desc' },
        select: { id: true, healthScore: true, pagesCrawled: true, pagesDiscovered: true, finishedAt: true },
      });
      if (!latestCrawl) return base;

      const issues = await this.prisma.issue.findMany({
        where: { crawlJobId: latestCrawl.id, status: { not: 'RESOLVED' } },
        select: { issueType: true, severity: true, affectedUrl: true },
        take: 300,
      });

      const grouped = new Map<string, { issueType: string; severity: string; count: number; sampleUrls: string[] }>();
      for (const i of issues) {
        const key = `${i.issueType}|${i.severity}`;
        const cur = grouped.get(key) ?? { issueType: i.issueType, severity: i.severity, count: 0, sampleUrls: [] };
        cur.count += 1;
        if (cur.sampleUrls.length < 3 && i.affectedUrl) {
          cur.sampleUrls.push(normalizeUrlPath(i.affectedUrl));
        }
        grouped.set(key, cur);
      }

      const sevOrder: Record<string, number> = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };
      const topIssueGroups = [...grouped.values()]
        .sort((a, b) => (sevOrder[a.severity] ?? 9) - (sevOrder[b.severity] ?? 9) || b.count - a.count)
        .slice(0, 8);

      const finishedAt = latestCrawl.finishedAt ? latestCrawl.finishedAt.toISOString() : null;
      return {
        status: {
          source: 'WEBSITE_AUDIT',
          state: 'CONNECTED_WITH_DATA',
          dateRange: finishedAt ? `Crawled ${finishedAt.slice(0, 10)}` : domain,
          collectedAt: finishedAt,
        },
        crawlId: latestCrawl.id,
        healthScore: latestCrawl.healthScore,
        pagesCrawled: latestCrawl.pagesCrawled,
        pagesDiscovered: latestCrawl.pagesDiscovered,
        finishedAt,
        topIssueGroups,
      };
    } catch (err: any) {
      this.logger.warn(`Audit read failed: ${err?.message}`);
      return { ...base, status: { source: 'WEBSITE_AUDIT', state: 'ERROR', note: err?.message } };
    }
  }

  private async fetchCompetitors(
    projectId: string,
    competitorRows: Array<{ id: string; domain: string; label: string | null }>,
    parsed: ParsedQuestion,
    needed: boolean,
  ): Promise<InvestigationCompetitorFacts> {
    if (!needed) {
      return { status: { source: 'COMPETITOR', state: 'NOT_MEASURED' }, competitors: [] };
    }
    if (competitorRows.length === 0) {
      return { status: { source: 'COMPETITOR', state: 'CONNECTED_ZERO_RESULTS', note: 'No competitors tracked yet.' }, competitors: [] };
    }

    try {
      const scope = competitorScope(projectId);
      const compDomains = competitorRows.map((c) => c.domain);
      const websites = await this.prisma.website.findMany({
        where: { domain: { in: compDomains }, scope },
        select: { id: true, domain: true },
      });
      const siteByDomain = new Map(websites.map((w) => [w.domain, w.id]));

      const competitors = await Promise.all(
        competitorRows.slice(0, 5).map(async (c) => {
          const wid = siteByDomain.get(c.domain);
          if (!wid) {
            return {
              domain: c.domain,
              label: c.label,
              crawlStatus: 'NOT_CRAWLED',
              healthScore: null,
              pagesCrawled: 0,
              pagesDiscovered: 0,
              partial: false,
              finishedAt: null,
              samplePages: [],
            };
          }
          const job = await this.prisma.crawlJob.findFirst({
            where: { websiteId: wid, status: 'COMPLETED' },
            orderBy: { finishedAt: 'desc' },
            select: { id: true, status: true, healthScore: true, pagesCrawled: true, pagesDiscovered: true, finishedAt: true },
          });
          if (!job) {
            return {
              domain: c.domain,
              label: c.label,
              crawlStatus: 'NOT_CRAWLED',
              healthScore: null,
              pagesCrawled: 0,
              pagesDiscovered: 0,
              partial: false,
              finishedAt: null,
              samplePages: [],
            };
          }
          const pages = await this.prisma.page.findMany({
            where: { crawlJobId: job.id, statusCode: { gte: 200, lt: 300 } },
            select: { url: true, title: true },
            take: 120,
          });
          const matched = parsed.keywords.length > 0
            ? pages.filter((p) => {
                const text = `${p.url} ${p.title || ''}`.toLowerCase();
                return parsed.keywords.some((kw) => text.includes(kw));
              })
            : [];
          const samplePages = (matched.length > 0 ? matched : pages).slice(0, 6);
          return {
            domain: c.domain,
            label: c.label,
            crawlStatus: job.status,
            healthScore: job.healthScore,
            pagesCrawled: job.pagesCrawled,
            pagesDiscovered: job.pagesDiscovered,
            partial: job.pagesDiscovered > job.pagesCrawled,
            finishedAt: job.finishedAt ? job.finishedAt.toISOString() : null,
            samplePages,
          };
        }),
      );

      return {
        status: {
          source: 'COMPETITOR',
          state: competitors.some((c) => c.pagesCrawled > 0) ? 'CONNECTED_WITH_DATA' : 'CONNECTED_ZERO_RESULTS',
        },
        competitors,
      };
    } catch (err: any) {
      this.logger.warn(`Competitor read failed: ${err?.message}`);
      return { status: { source: 'COMPETITOR', state: 'ERROR', note: err?.message }, competitors: [] };
    }
  }

  private async fetchAiVisibility(
    projectId: string,
    parsed: ParsedQuestion,
    needed: boolean,
  ): Promise<InvestigationAiVisibilityFacts> {
    const base: InvestigationAiVisibilityFacts = {
      status: { source: 'AI_VISIBILITY', state: 'NOT_MEASURED' },
      scanId: null,
      scanDate: null,
      scanStatus: null,
      checked: 0,
      cited: 0,
      citationRatePct: null,
      byProvider: [],
      topCitedCompetitors: [],
      sampleResponses: [],
    };
    if (!needed) return base;

    try {
      const scan = await this.prisma.aiVisibilityScan.findFirst({
        where: { projectId },
        orderBy: { createdAt: 'desc' },
        select: { id: true, status: true, completedAt: true, createdAt: true },
      });
      if (!scan) return base;

      const responses = await this.prisma.aiVisibilityResponse.findMany({
        where: { scanRun: { scanId: scan.id }, errorMessage: null, rawResponse: { not: null } },
        select: {
          provider: true,
          promptText: true,
          analysis: { select: { brandMentioned: true } },
          citations: { select: { domain: true } },
        },
        take: 100,
      });

      const byProvMap = new Map<string, { checked: number; cited: number }>();
      const citedDomainCounts = new Map<string, number>();
      let cited = 0;

      for (const r of responses) {
        const prov = byProvMap.get(r.provider) ?? { checked: 0, cited: 0 };
        prov.checked += 1;
        if (r.analysis?.brandMentioned) {
          prov.cited += 1;
          cited += 1;
        }
        byProvMap.set(r.provider, prov);
        for (const c of r.citations ?? []) {
          const d = normalizeDomain(c.domain);
          if (d) citedDomainCounts.set(d, (citedDomainCounts.get(d) ?? 0) + 1);
        }
      }

      const checked = responses.length;
      const scanDate = (scan.completedAt ?? scan.createdAt).toISOString();
      const topCitedCompetitors = [...citedDomainCounts.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([domain, count]) => ({ domain, count }));

      const relevantResponses = parsed.keywords.length > 0
        ? responses.filter((r) => parsed.keywords.some((kw) => r.promptText.toLowerCase().includes(kw)))
        : [];
      const sampleResponses = (relevantResponses.length > 0 ? relevantResponses : responses).slice(0, 6).map((r) => ({
        provider: r.provider,
        prompt: r.promptText,
        brandMentioned: Boolean(r.analysis?.brandMentioned),
        citedDomains: [...new Set((r.citations ?? []).map((c) => normalizeDomain(c.domain)).filter(Boolean))].slice(0, 5),
      }));

      return {
        status: {
          source: 'AI_VISIBILITY',
          state: checked > 0 ? (scan.status === 'PARTIAL' ? 'STALE_OR_PARTIAL' : 'CONNECTED_WITH_DATA') : 'CONNECTED_ZERO_RESULTS',
          dateRange: `Scan ${scanDate.slice(0, 10)}`,
          collectedAt: scanDate,
        },
        scanId: scan.id,
        scanDate,
        scanStatus: scan.status,
        checked,
        cited,
        citationRatePct: checked > 0 ? Math.round((cited / checked) * 100) : null,
        byProvider: [...byProvMap.entries()].map(([provider, v]) => ({ provider, ...v })),
        topCitedCompetitors,
        sampleResponses,
      };
    } catch (err: any) {
      this.logger.warn(`AI Visibility read failed: ${err?.message}`);
      return { ...base, status: { source: 'AI_VISIBILITY', state: 'ERROR', note: err?.message } };
    }
  }

  private buildFocusedPromptData(bundle: InvestigationBundle, parsed: ParsedQuestion): Record<string, unknown> {
    const out: Record<string, unknown> = {
      workspace: { projectId: bundle.projectId, domain: bundle.domain, rangeDays: bundle.rangeDays },
      sourceStatuses: bundle.sourceStatuses,
    };

    if (bundle.businessProfile && parsed.category !== 'exact_metrics') {
      out.businessProfile = bundle.businessProfile;
    }

    if (parsed.category === 'exact_metrics') {
      out.gsc = {
        connected: bundle.gsc.connected,
        state: bundle.gsc.status.state,
        propertyId: bundle.gsc.propertyId,
        dateRange: bundle.gsc.dateRange,
        summary: bundle.gsc.summary,
        matchedPages: bundle.gsc.matchedPages,
      };
      out.ga4 = {
        connected: bundle.ga4.connected,
        state: bundle.ga4.status.state,
        propertyName: bundle.ga4.propertyName,
        dateRange: bundle.ga4.dateRange,
        totals: bundle.ga4.totals,
        keyEventsConfigState: bundle.ga4.keyEventsConfigState,
        matchedLandingPages: bundle.ga4.matchedLandingPages,
        requestedPathsMissingFromTopList: parsed.mentionedPaths.filter(
          (p) => !bundle.ga4.matchedLandingPages.some((lp) => normalizeUrlPath(lp.page) === p),
        ),
      };
      return out;
    }

    if (parsed.category === 'conversion') {
      out.ga4 = {
        connected: bundle.ga4.connected,
        state: bundle.ga4.status.state,
        propertyName: bundle.ga4.propertyName,
        dateRange: bundle.ga4.dateRange,
        totals: bundle.ga4.totals,
        keyEventsConfigState: bundle.ga4.keyEventsConfigState,
        landingPages: bundle.ga4.landingPages.slice(0, 15),
        channels: bundle.ga4.channels,
      };
      // Deliberately omit generic technical SEO audit issues on pure conversion questions
      return out;
    }

    if (parsed.category === 'search_visibility') {
      out.gsc = {
        connected: bundle.gsc.connected,
        propertyId: bundle.gsc.propertyId,
        dateRange: bundle.gsc.dateRange,
        summary: bundle.gsc.summary,
        matchedPages: bundle.gsc.matchedPages,
        topPages: bundle.gsc.topPages.slice(0, 10),
        topQueries: bundle.gsc.topQueries.slice(0, 12),
        strikingQueries: bundle.gsc.strikingQueries.slice(0, 6),
      };
      if (bundle.ga4.matchedLandingPages.length > 0) {
        out.ga4MatchedPages = bundle.ga4.matchedLandingPages;
      }
      if (bundle.audit.healthScore !== null && parsed.mentionedPaths.length > 0) {
        out.audit = {
          healthScore: bundle.audit.healthScore,
          topIssueGroups: bundle.audit.topIssueGroups.slice(0, 5),
        };
      }
      return out;
    }

    // Broad, competitor, ai_visibility, change_investigation, general
    out.gsc = {
      connected: bundle.gsc.connected,
      state: bundle.gsc.status.state,
      propertyId: bundle.gsc.propertyId,
      dateRange: bundle.gsc.dateRange,
      summary: bundle.gsc.summary,
      topPages: bundle.gsc.topPages.slice(0, 8),
      topQueries: bundle.gsc.topQueries.slice(0, 10),
      strikingQueries: bundle.gsc.strikingQueries.slice(0, 6),
      decliningQueries: bundle.gsc.decliningQueries.slice(0, 5),
    };
    out.ga4 = {
      connected: bundle.ga4.connected,
      state: bundle.ga4.status.state,
      propertyName: bundle.ga4.propertyName,
      dateRange: bundle.ga4.dateRange,
      totals: bundle.ga4.totals,
      keyEventsConfigState: bundle.ga4.keyEventsConfigState,
      landingPages: bundle.ga4.landingPages.slice(0, 8),
      channels: bundle.ga4.channels,
    };
    if (bundle.audit.healthScore !== null) out.audit = bundle.audit;
    if (bundle.competitors.competitors.length > 0) out.competitors = bundle.competitors.competitors;
    if (bundle.aiVisibility.checked > 0) out.aiVisibility = bundle.aiVisibility;
    return out;
  }

  private async synthesizeAndValidate(
    bundle: InvestigationBundle,
    parsed: ParsedQuestion,
    history?: DiagnosisHistoryTurn[],
  ): Promise<{
    payload: ModelDiagnosisPayload;
    validationIssues: string[];
    usedDeterministic: boolean;
    model: { provider: string; name: string } | null;
  }> {
    // For strict exact-metrics lookup questions, return deterministic verified output directly
    // so numbers and connection statuses can never be hallucinated or reworded inaccurately.
    if (parsed.category === 'exact_metrics') {
      return {
        payload: buildDeterministicDiagnosis(bundle, parsed),
        validationIssues: [],
        usedDeterministic: true,
        model: null,
      };
    }

    const focusedData = this.buildFocusedPromptData(bundle, parsed);
    const recentHistory = Array.isArray(history) && history.length > 0
      ? `\nRecent conversation turns:\n${history.slice(-4).map((t) => `${t.role.toUpperCase()}: ${t.text.slice(0, 400)}`).join('\n')}`
      : '';

    const systemInstruction = [
      'You are Reigel, an evidence-based Business Diagnosis Assistant.',
      'Answer ONLY using the verified structured data supplied below. Never invent numbers, URLs, rankings, or competitor facts.',
      'Strict honesty rules:',
      '- Never say Google Search Console is disconnected or unavailable if gsc.connected is true or summary/pages are present.',
      '- Never say GA4 or traffic is disconnected or unavailable if ga4.connected is true or sessions are present.',
      '- If ga4.keyEventsConfigState is ZERO_OR_UNCONFIGURED_UNKNOWN, explicitly state that 0 displayed key events does NOT by itself prove whether conversion events are unconfigured or zero completions occurred.',
      '- Never call a page invisible or not appearing on Google if GSC records clicks or impressions for it.',
      '- Do NOT blame technical SEO audit findings (like duplicate tags or JS rendering) as the proven cause of traffic, ranking, or conversion issues without direct page-level evidence.',
      '- On conversion/landing-page questions, analyze GA4 landing pages and key events — do NOT switch to an unrelated technical SEO diagnosis.',
      '- Keep Google Search, GA4 traffic, Maps, and AI Visibility distinct. Treat AI Visibility as a small sampled scan, not universal across all users.',
      '- Do NOT treat a city name in a query or URL as the Google searcher location; it is targeting evidence.',
      '- Label explanations clearly as "Measured", "Likely explanation", or "Needs verification".',
      '- Use clean plain text with NO markdown asterisks (**), NO ### headings, and NO backticks.',
      '- Reply with valid JSON matching the required schema only.',
    ].join('\n');

    const prompt = `Question: ${parsed.rawQuestion}${recentHistory}\n\nVerified Workspace Data:\n${JSON.stringify(focusedData)}`;

    let lastIssues: string[] = [];
    let lastModel: { provider: string; name: string } | null = null;

    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const retryNote =
          attempt === 1 && lastIssues.length > 0
            ? `\n\nYour previous draft violated these factual rules — fix every one strictly:\n${lastIssues.map((i) => `- ${i}`).join('\n')}`
            : '';

        const completion = await this.aiRouter.generate({
          task: AiTask.SEO_ANALYSIS,
          organizationId: bundle.organizationId,
          projectId: bundle.projectId,
          systemInstruction,
          prompt: prompt + retryNote,
          jsonSchema: DIAGNOSIS_JSON_SCHEMA,
          maxTokens: 1400,
        });

        lastModel = { provider: completion.provider, name: completion.model };
        const raw = extractAndParseJson<Record<string, any>>(completion.text);
        const candidate: ModelDiagnosisPayload = {
          directAnswer: String(raw?.directAnswer || '').trim(),
          measured: Array.isArray(raw?.measured) ? raw.measured.map(String) : [],
          likelyExplanations: Array.isArray(raw?.likelyExplanations) ? raw.likelyExplanations.map(String) : [],
          needsVerification: Array.isArray(raw?.needsVerification) ? raw.needsVerification.map(String) : [],
          actions: Array.isArray(raw?.actions) ? raw.actions : [],
        };

        if (!candidate.directAnswer) {
          lastIssues = ['Model returned an empty directAnswer.'];
          continue;
        }

        const issues = validateAnswerAgainstBundle(candidate, bundle, parsed);
        if (issues.length === 0) {
          return { payload: candidate, validationIssues: [], usedDeterministic: false, model: lastModel };
        }
        lastIssues = issues;
        this.logger.warn(`Diagnosis validation failed (attempt ${attempt + 1}): ${issues.join(' | ')}`);
      } catch (err: any) {
        lastIssues = [err?.message || 'AI synthesis error'];
        this.logger.warn(`Diagnosis synthesis error (attempt ${attempt + 1}): ${err?.message}`);
      }
    }

    return {
      payload: buildDeterministicDiagnosis(bundle, parsed),
      validationIssues: lastIssues,
      usedDeterministic: true,
      model: lastModel,
    };
  }
}
