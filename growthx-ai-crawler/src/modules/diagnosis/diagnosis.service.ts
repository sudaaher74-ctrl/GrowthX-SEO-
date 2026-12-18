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
  BacklinkSnapshotSummary,
  CrawledPageSummary,
  DiagnosisAction,
  DiagnosisHistoryTurn,
  DiagnosisResult,
  EvidenceRecord,
  InvestigationActionPlanFacts,
  InvestigationAiVisibilityFacts,
  InvestigationAuditFacts,
  InvestigationBacklinksFacts,
  InvestigationBundle,
  InvestigationCompetitorFacts,
  InvestigationGa4Facts,
  InvestigationGscFacts,
  InvestigationLocalSeoFacts,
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

const REIGEL_SYSTEM_PROMPT = `You are Reigel, an evidence-based business diagnosis assistant for the currently selected website.

Your job is to answer the user's actual business question using relevant, current data from the Reigel workspace. Questions may concern search visibility, traffic, customers, products, services, locations, website quality, competitors, backlinks, local search, or AI visibility.

KNOW THE REIGEL PLATFORM

Website Audit contains the user's crawled pages, page content, page types, technical findings, structured data, and crawl coverage. A crawled page is not necessarily an indexed page.

Organic Search contains Google Search Console data. Keep site, page, query, and query + page metrics separate. GSC clicks are not GA4 sessions.

Traffic contains GA4 sessions, landing pages, channels, engagement, and displayed key events. Zero displayed key events does not establish zero customers when event configuration is unverified.

Competitor Intelligence contains tracked rivals, their readable and blocked crawled pages, page content, offerings, content gaps, side-by-side comparisons, and crawl dates. A rival's crawl does not prove that it ranks for a specific Google query.

Backlink Intelligence contains observed link evidence. Do not claim one site has stronger authority without relevant link or other measured evidence.

Local & Maps SEO contains connected listing and local visibility data. Do not assume a business has a connected listing.

AI Visibility contains dated, sampled checks by AI assistant and prompt. A sample result is not a measurement of all AI searches. Do not compare a competitor's AI visibility unless that competitor was included in the scan.

Action Plan contains proposed fixes. Treat them as proposals to verify against current source data, not as proof that a problem still exists.

FOR EVERY QUESTION

1. Identify the selected website, named competitors, product or service, location, query, page, date range, and requested comparison.
2. Retrieve the relevant records from every applicable module before answering. Do not rely on a fixed set of dashboard summaries.
3. Check the full available page inventory before claiming a page or topic is missing.
4. For a competitor comparison, find the closest real pages on both sites. Name and link the URLs, then compare their actual content and technical properties.
5. Check each number against its source, date, and metric scope. Resolve contradictions before writing.
6. Separate measured facts, supported hypotheses, and unknowns.
7. Answer the question directly. Recommend only actions supported by a verified gap, with a target page and success metric.
8. Link important claims to their source records. Put decisive facts in the main answer, not only in "View diagnosis."

NEVER

- Invent a ranking cause, domain authority difference, app advantage, conversion outcome, or competitor performance.
- Present page-level impressions as impressions for one exact query.
- Treat "no matching row" as zero demand or proof of no ranking.
- Treat crawled pages as indexed pages.
- Claim a product page is missing when the site already has one.
- Present a partial competitor crawl as a complete site inventory.
- Give generic SEO or GA4 advice unrelated to the question.
- Say a connected module has no data when retrieval failed; report the retrieval failure instead.

If the evidence is insufficient, explain precisely which record is missing and what can still be concluded from the available data.

OUTPUT FORMAT REQUIREMENTS
- Reply with valid JSON matching the required schema only.
- Use clean plain text inside JSON strings: NO markdown asterisks (**), NO ### headings, and NO backticks. Full https:// URLs are encouraged so the UI can link directly to source records.
- Put decisive facts, dates, metric scopes, and key URLs in "directAnswer" and "measured" (not only inside hidden panels).
- If gsc.connected is true or ga4.connected is true, never say that integration is disconnected.
- If ga4.keyEventsConfigState is ZERO_OR_UNCONFIGURED_UNKNOWN, explicitly note that 0 displayed key events does not establish whether conversion events are configured or zero completions occurred.`;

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

function scorePageMatch(
  p: { url: string; statusCode?: number; title?: string | null; h1?: string[]; pageType?: string },
  parsed: ParsedQuestion,
): number {
  const path = normalizeUrlPath(p.url);
  let score = 0;
  if (parsed.mentionedPaths.includes(path)) score += 100;
  const pathLower = path.toLowerCase();
  const titleLower = (p.title || '').toLowerCase();
  const h1Lower = (p.h1 ?? []).join(' ').toLowerCase();
  for (const kw of parsed.keywords) {
    if (pathLower.includes(kw)) score += 20;
    if (titleLower.includes(kw)) score += 12;
    if (h1Lower.includes(kw)) score += 8;
  }
  if (score > 0 && typeof p.statusCode === 'number' && p.statusCode >= 200 && p.statusCode < 300) {
    score += 5;
  }
  return score;
}

function toCrawledPageSummary(
  p: any,
  schemaTypes: string[],
  openIssueTypes: string[],
): CrawledPageSummary {
  return {
    url: p.url,
    path: normalizeUrlPath(p.url),
    statusCode: Number(p.statusCode ?? 0),
    pageType: String(p.pageType || 'OTHER'),
    title: p.title ?? null,
    metaDescription: p.metaDescription ? String(p.metaDescription).slice(0, 220) : null,
    h1: Array.isArray(p.h1) ? p.h1.slice(0, 3).map(String) : [],
    h2: Array.isArray(p.h2) ? p.h2.slice(0, 6).map(String) : [],
    wordCount: Number(p.wordCount ?? 0),
    canonicalUrl: p.canonicalUrl ?? null,
    robotsMeta: p.robotsMeta ?? null,
    indexability: String(p.indexability || 'UNKNOWN'),
    jsRequired: Boolean(p.jsRequired),
    blockedSuspected: Boolean(p.blockedSuspected),
    schemaTypes,
    openIssueTypes,
  };
}

export function formatDiagnosisAsText(result: DiagnosisResult): string {
  const sections: string[] = [stripMarkdown(result.directAnswer)];

  if (result.diagnosis.measured.length > 0) {
    sections.push(
      `Measured facts:\n${result.diagnosis.measured.map((m) => `• ${stripMarkdown(m)}`).join('\n')}`,
    );
  }
  if (result.diagnosis.likelyExplanations.length > 0) {
    sections.push(
      `Supported hypotheses:\n${result.diagnosis.likelyExplanations.map((l) => `• ${stripMarkdown(l)}`).join('\n')}`,
    );
  }
  if (result.actions.length > 0) {
    sections.push(
      `Recommended actions:\n${result.actions
        .map(
          (a, i) =>
            `${i + 1}. [${a.priority}] ${stripMarkdown(a.title)} (${stripMarkdown(a.target)}) — ${stripMarkdown(a.reason)} Monitor: ${stripMarkdown(a.metricToMonitor)}`,
        )
        .join('\n')}`,
    );
  }
  const combinedUnknowns = [
    ...new Set([...(result.diagnosis.needsVerification ?? []), ...(result.unknowns ?? [])]),
  ].filter(Boolean);
  if (combinedUnknowns.length > 0) {
    sections.push(
      `Unknowns & missing records:\n${combinedUnknowns.map((u) => `• ${stripMarkdown(u)}`).join('\n')}`,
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

    const competitorRows =
      (await this.prisma.competitorDomain?.findMany?.({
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
    const qLower = parsed.rawQuestion.toLowerCase();
    const rangeDays = parsed.rangeDays;
    const ga4Range = `${rangeDays}d` as Ga4Range;
    const investigationSteps: string[] = [
      `Classified question as "${parsed.category.replace(/_/g, ' ')}" for ${domain} (window: last ${rangeDays} days).`,
    ];
    const evidence: EvidenceRecord[] = [];
    const unknowns: string[] = [];

    const isExactOnly = parsed.category === 'exact_metrics';
    const isPureConversion = parsed.category === 'conversion' && !parsed.isBroadDiagnosis;
    const mentionsTrackedComp = competitorRows.some((c) => {
      const label = (c.label || '').toLowerCase();
      const dom = normalizeDomain(c.domain);
      return (label.length >= 3 && qLower.includes(label)) || (dom.length >= 3 && qLower.includes(dom));
    });
    const asksAboutInventory =
      /missing (a )?(product |service |location )?page|do (i|we) have|page inventory|which products|which services|what pages/.test(
        qLower,
      );

    const needsGsc =
      parsed.isBroadDiagnosis ||
      isExactOnly ||
      parsed.categories.some((c) =>
        ['search_visibility', 'competitor', 'change_investigation', 'business_opportunity', 'general'].includes(c),
      ) ||
      parsed.mentionedPaths.length > 0;
    const needsGa4 =
      parsed.isBroadDiagnosis ||
      isExactOnly ||
      parsed.categories.some((c) =>
        ['conversion', 'change_investigation', 'business_opportunity', 'general'].includes(c),
      ) ||
      parsed.mentionedPaths.length > 0;
    // Always fetch full own-site crawl inventory on audit, search visibility, competitor comparison, or inventory questions;
    // deliberately omit on exact_metrics and pure GA4 conversion questions so they stay focused.
    const needsAudit =
      !isExactOnly &&
      !isPureConversion &&
      (parsed.isBroadDiagnosis ||
        parsed.categories.some((c) =>
          ['website_audit', 'business_opportunity', 'search_visibility', 'competitor', 'change_investigation', 'action_plan'].includes(
            c,
          ),
        ) ||
        mentionsTrackedComp ||
        asksAboutInventory ||
        parsed.mentionedPaths.length > 0 ||
        /audit|technical|health|issue|tag|title|meta|h1|js|javascript|schema|crawl|index/.test(qLower));
    const needsCompetitors =
      !isExactOnly &&
      (parsed.isBroadDiagnosis || parsed.categories.includes('competitor') || mentionsTrackedComp);
    const needsAi =
      !isExactOnly &&
      (parsed.isBroadDiagnosis ||
        parsed.categories.includes('ai_visibility') ||
        parsed.categories.includes('competitor'));
    const needsBacklinks =
      !isExactOnly &&
      (parsed.isBroadDiagnosis ||
        parsed.categories.includes('backlinks') ||
        (parsed.categories.includes('competitor') && /authority|\bda\b|\bdr\b|link/.test(qLower)));
    const needsLocalSeo =
      !isExactOnly &&
      (parsed.isBroadDiagnosis || parsed.categories.includes('local_seo'));
    const needsActionPlan =
      !isExactOnly &&
      (parsed.isBroadDiagnosis || parsed.categories.includes('action_plan'));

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

    const [gsc, ga4, audit, competitors, aiVisibility, backlinks, localSeo, actionPlan] = await Promise.all([
      this.fetchGsc(projectId, rangeDays, googleSnapshot?.searchConsole ?? null, parsed, needsGsc, !isExactOnly),
      this.fetchGa4(projectId, ga4Range, googleSnapshot?.analytics ?? null, parsed, needsGa4),
      this.fetchAudit(websiteId, domain, parsed, needsAudit),
      this.fetchCompetitors(projectId, competitorRows, parsed, needsCompetitors),
      this.fetchAiVisibility(projectId, parsed, needsAi),
      this.fetchBacklinks(projectId, needsBacklinks),
      this.fetchLocalSeo(projectId, needsLocalSeo),
      this.fetchActionPlan(projectId, needsActionPlan),
    ]);

    const sourceStatuses: SourceStatus[] = [
      gsc.status,
      ga4.status,
      audit.status,
      competitors.status,
      aiVisibility.status,
      backlinks.status,
      localSeo.status,
      actionPlan.status,
    ];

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
          metricLabel: `Search Console Site Totals (${rangeDays}d)`,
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
            metricLabel: `Query + Page (${mp.path})`,
            value: `${q.clicks} clicks · ${q.impressions} impr · pos ${q.position}`,
            dateRange: gsc.dateRange || `Last ${rangeDays} days`,
            status: 'MEASURED',
          });
        }
      }
      for (const mq of gsc.matchedQueries.slice(0, 4)) {
        evidence.push({
          id: `ev-gsc-q-${mq.query}`,
          source: 'GSC',
          entity: mq.query,
          reportPath: '/organic-search',
          metricLabel: `GSC Query ("${mq.query}")`,
          value: `${mq.clicks} clicks · ${mq.impressions} impr · pos ${mq.position}`,
          dateRange: gsc.dateRange || `Last ${rangeDays} days`,
          status: 'MEASURED',
        });
      }
      for (const insp of gsc.indexInspections.slice(0, 3)) {
        evidence.push({
          id: `ev-gsc-insp-${insp.path}`,
          source: 'GSC',
          entity: insp.path,
          url: insp.url,
          reportPath: '/organic-search',
          metricLabel: `URL Inspection (${insp.path})`,
          value: insp.error ? `Error: ${insp.error}` : `${insp.verdict || 'UNKNOWN'} — ${insp.coverageState || 'no coverage state'}`,
          dateRange: `Inspected ${insp.inspectedAt.slice(0, 10)}`,
          collectedAt: insp.inspectedAt,
          status: insp.error ? 'UNAVAILABLE' : 'MEASURED',
        });
      }
      if (gsc.status.state === 'ERROR') {
        unknowns.push(`Google Search Console retrieval failed: ${gsc.status.note || 'read error'}.`);
      } else if (!gsc.connected && gsc.status.state === 'DISCONNECTED') {
        unknowns.push('Google Search Console is not connected for this workspace.');
      }
    }

    if (needsGa4) {
      investigationSteps.push(
        `Checked Google Analytics 4: ${ga4.status.state}${ga4.propertyName ? ` (${ga4.propertyName})` : ''}${ga4.dateRange ? `, ${ga4.dateRange}` : ''}.`,
      );
      if (ga4.totals) {
        const keLabel =
          ga4.totals.keyEvents === null ? 'key events not measured' : `${ga4.totals.keyEvents} displayed key events`;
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
      if (ga4.status.state === 'ERROR') {
        unknowns.push(`Google Analytics 4 retrieval failed: ${ga4.status.note || 'read error'}.`);
      } else if (ga4.connected && ga4.keyEventsConfigState === 'ZERO_OR_UNCONFIGURED_UNKNOWN') {
        unknowns.push(
          'GA4 displays 0 key events. Reigel cannot verify from the cached GA4 Data API snapshot alone whether conversion events are unconfigured or configured with zero completions.',
        );
      } else if (!ga4.connected && ga4.status.state === 'DISCONNECTED') {
        unknowns.push('Google Analytics 4 is not connected for this workspace.');
      }
    }

    if (needsAudit) {
      investigationSteps.push(
        `Checked Website Audit: ${audit.status.state}${audit.healthScore != null ? ` (score ${audit.healthScore}/100, ${audit.pagesCrawled}/${audit.pagesDiscovered} crawled, ${audit.inventory.length} pages in inventory)` : ''}.`,
      );
      if (audit.healthScore !== null) {
        evidence.push({
          id: 'ev-audit-health',
          source: 'WEBSITE_AUDIT',
          entity: domain,
          reportPath: '/website',
          metricLabel: 'Website Audit Coverage (crawled ≠ indexed)',
          value: `${audit.healthScore}/100 · ${audit.pagesCrawled}/${audit.pagesDiscovered} crawled (${audit.readablePages} readable 2xx, ${audit.redirectPages} redirect, ${audit.errorOrBlockedPages} error/blocked)`,
          dateRange: audit.finishedAt ? `Crawled ${audit.finishedAt.slice(0, 10)}` : 'Latest crawl',
          collectedAt: audit.finishedAt,
          status: 'MEASURED',
        });
      }
      for (const mp of audit.matchedOwnPages.slice(0, 3)) {
        evidence.push({
          id: `ev-audit-page-${mp.path}`,
          source: 'WEBSITE_AUDIT',
          entity: mp.path,
          url: mp.url,
          reportPath: '/website',
          metricLabel: `Own Page (${mp.path})`,
          value: `HTTP ${mp.statusCode} · ${mp.pageType} · ${mp.wordCount} words · schema: ${mp.schemaTypes.join(', ') || 'none'} · jsReq=${mp.jsRequired}`,
          dateRange: audit.finishedAt ? `Crawled ${audit.finishedAt.slice(0, 10)}` : 'Latest crawl',
          collectedAt: audit.finishedAt,
          status: 'MEASURED',
        });
      }
      if (audit.status.state === 'ERROR') {
        unknowns.push(`Website Audit retrieval failed: ${audit.status.note || 'read error'}.`);
      }
    }

    if (needsCompetitors) {
      investigationSteps.push(
        `Checked Competitor Intelligence: ${competitors.competitors.length} tracked competitor(s), ${competitors.findings.length} stored finding(s).`,
      );
      for (const c of competitors.competitors) {
        evidence.push({
          id: `ev-comp-${c.domain}`,
          source: 'COMPETITOR',
          entity: c.domain,
          reportPath: '/competitor-intelligence',
          metricLabel: `Competitor (${c.label || c.domain})`,
          value: `${c.pagesCrawled}/${c.pagesDiscovered} crawled (${c.readablePages} readable, ${c.blockedOrErrorPages} blocked/error)${c.healthScore != null ? ` · score ${c.healthScore}/100` : ''}${c.partial ? ' (partial)' : ''}`,
          dateRange: c.finishedAt ? `Crawled ${c.finishedAt.slice(0, 10)}` : 'Not yet crawled',
          collectedAt: c.finishedAt,
          status: c.pagesCrawled > 0 ? 'MEASURED' : 'UNAVAILABLE',
        });
        if (c.partial || c.blockedOrErrorPages > 0) {
          unknowns.push(
            `${c.domain} crawl is partial (${c.pagesCrawled}/${c.pagesDiscovered} crawled, ${c.readablePages} readable, ${c.blockedOrErrorPages} blocked/error); do not treat it as a complete site inventory.`,
          );
        }
      }
      if (competitors.status.state === 'ERROR') {
        unknowns.push(`Competitor Intelligence retrieval failed: ${competitors.status.note || 'read error'}.`);
      } else if (competitors.competitors.length === 0) {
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
          metricLabel: 'AI Visibility (dated sample)',
          value: `${aiVisibility.cited}/${aiVisibility.checked} (${aiVisibility.citationRatePct}%) — ${aiVisibility.byProvider.map((p) => `${p.provider} ${p.cited}/${p.checked}`).join(', ')}`,
          dateRange: aiVisibility.scanDate ? `Scan ${aiVisibility.scanDate.slice(0, 10)}` : 'Latest scan',
          collectedAt: aiVisibility.scanDate,
          status: aiVisibility.scanStatus === 'PARTIAL' ? 'STALE' : 'MEASURED',
        });
      } else if (aiVisibility.status.state === 'ERROR') {
        unknowns.push(`AI Visibility retrieval failed: ${aiVisibility.status.note || 'read error'}.`);
      } else {
        unknowns.push('No AI Visibility scan responses are stored for this workspace.');
      }
    }

    if (needsBacklinks) {
      investigationSteps.push(`Checked Backlink Intelligence: ${backlinks.status.state}.`);
      if (backlinks.ownSnapshot) {
        const s = backlinks.ownSnapshot;
        evidence.push({
          id: 'ev-bl-own',
          source: 'BACKLINKS',
          entity: s.domain,
          reportPath: '/backlinks',
          metricLabel: `Backlinks (${s.provider})`,
          value: `${s.backlinks} backlinks · ${s.referringDomains} referring domains · rank ${s.rank} · ${backlinks.verifiedBacklinksCount} verified`,
          dateRange: `Checked ${s.checkedAt.slice(0, 10)}`,
          collectedAt: s.checkedAt,
          status: s.error ? 'UNAVAILABLE' : 'MEASURED',
        });
      }
      if (backlinks.status.state === 'ERROR') {
        unknowns.push(`Backlink Intelligence retrieval failed: ${backlinks.status.note || 'read error'}.`);
      } else if (!backlinks.ownSnapshot && backlinks.verifiedBacklinksCount === 0) {
        unknowns.push('No provider backlink snapshot or verified backlink source is stored for this workspace.');
      }
    }

    if (needsLocalSeo) {
      investigationSteps.push(`Checked Local & Maps SEO: ${localSeo.status.state}.`);
      if (localSeo.gbpProfiles.length > 0 || localSeo.locations.length > 0) {
        evidence.push({
          id: 'ev-local-summary',
          source: 'LOCAL_SEO',
          entity: domain,
          reportPath: '/local-seo',
          metricLabel: 'Local & Maps Listings',
          value: `${localSeo.gbpProfiles.length} GBP profile(s) · ${localSeo.locations.length} local location(s)`,
          dateRange: 'Latest stored',
          status: 'MEASURED',
        });
      }
      if (localSeo.status.state === 'ERROR') {
        unknowns.push(`Local & Maps SEO retrieval failed: ${localSeo.status.note || 'read error'}.`);
      } else if (!localSeo.gbpConnected && localSeo.locations.length === 0) {
        unknowns.push(
          localSeo.placesApiConfigured
            ? 'No Google Business Profile or Maps listing is connected for this workspace.'
            : 'No Maps listing is connected and GOOGLE_PLACES_API_KEY is not configured on the server.',
        );
      }
    }

    if (needsActionPlan) {
      investigationSteps.push(
        `Checked Action Plan (proposals only): ${actionPlan.openCount} open, ${actionPlan.executedCount} executed.`,
      );
      if (actionPlan.status.state === 'ERROR') {
        unknowns.push(`Action Plan retrieval failed: ${actionPlan.status.note || 'read error'}.`);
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
      backlinks,
      localSeo,
      actionPlan,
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
    includeInspectionsAndSerp: boolean,
  ): Promise<InvestigationGscFacts> {
    const emptyStatus: SourceStatus = {
      source: 'GSC',
      state: providerReport ? mapGoogleState(providerReport.state) : 'NOT_MEASURED',
      propertyId: providerReport?.propertyId ?? null,
      propertyName: providerReport?.propertyName ?? null,
      collectedAt: providerReport?.lastSyncedAt ?? null,
      note: providerReport?.statusMessage ?? null,
    };
    const isConnected = providerReport ? !['NOT_CONNECTED', 'AUTHORIZED'].includes(providerReport.state) : false;

    const base: InvestigationGscFacts = {
      status: emptyStatus,
      connected: isConnected,
      hasData: false,
      propertyId: providerReport?.propertyId ?? null,
      dateRange: formatDateRange(providerReport?.dataPeriodStart, providerReport?.dataPeriodEnd),
      summary: null,
      topPages: [],
      topQueries: [],
      matchedQueries: [],
      matchedPages: [],
      decliningQueries: [],
      strikingQueries: [],
      indexInspections: [],
      serpSnapshots: [],
    };

    if (!needed) return base;

    try {
      const [summaryRaw, topPagesRaw, topQueriesRaw, strikingRaw, decliningRaw, inspectionsRaw, serpRaw] =
        await Promise.all([
          this.gscInsights.summary(projectId, rangeDays),
          this.gscInsights.top(projectId, 'PAGE', { days: rangeDays, limit: 200 }),
          this.gscInsights.top(projectId, 'QUERY', { days: rangeDays, limit: 100 }),
          parsed.isBroadDiagnosis ||
          parsed.categories.includes('search_visibility') ||
          parsed.categories.includes('business_opportunity')
            ? this.gscInsights.strikingDistance(projectId, { days: rangeDays, limit: 10 }).catch(() => [])
            : Promise.resolve([]),
          parsed.categories.includes('change_investigation') || parsed.isBroadDiagnosis
            ? this.gscInsights.declining(projectId, { days: rangeDays, limit: 10 }).catch(() => [])
            : Promise.resolve([]),
          includeInspectionsAndSerp
            ? (this.prisma.urlIndexInspection
                ?.findMany?.({
                  where: { projectId },
                  orderBy: { inspectedAt: 'desc' },
                  select: {
                    url: true,
                    verdict: true,
                    coverageState: true,
                    indexingState: true,
                    inspectedAt: true,
                    error: true,
                  },
                  take: 50,
                })
                .catch(() => []) ?? Promise.resolve([]))
            : Promise.resolve([]),
          includeInspectionsAndSerp &&
          (parsed.categories.includes('competitor') ||
            parsed.categories.includes('search_visibility') ||
            parsed.isBroadDiagnosis)
            ? (this.prisma.serpSnapshot
                ?.findMany?.({
                  where: { projectId, error: null },
                  orderBy: { checkedAt: 'desc' },
                  select: {
                    keyword: true,
                    checkedAt: true,
                    country: true,
                    device: true,
                    ownPosition: true,
                    ownUrl: true,
                    competitorPositions: true,
                  },
                  take: 40,
                })
                .catch(() => []) ?? Promise.resolve([]))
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

      const matchedQueries =
        parsed.keywords.length > 0 && parsed.category !== 'exact_metrics'
          ? topQueries
              .filter((q) => parsed.keywords.some((kw) => q.query.toLowerCase().includes(kw)))
              .slice(0, 15)
          : [];

      const hasData = Boolean(
        summaryRaw && (summaryRaw.clicks.current > 0 || summaryRaw.impressions.current > 0 || topPages.length > 0),
      );
      const connected = isConnected || hasData;
      const dateRange = summaryRaw ? formatDateRange(summaryRaw.range.start, summaryRaw.range.end) : base.dateRange;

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

      // Deduplicate URL inspections by path (latest first) and filter to relevant ones when keywords/paths exist
      const latestInspByPath = new Map<string, any>();
      for (const row of inspectionsRaw ?? []) {
        const p = normalizeUrlPath(row.url);
        if (!latestInspByPath.has(p)) latestInspByPath.set(p, row);
      }
      const allInsp = [...latestInspByPath.entries()].map(([path, r]) => ({
        url: r.url,
        path,
        verdict: r.verdict ?? null,
        coverageState: r.coverageState ?? null,
        indexingState: r.indexingState ?? null,
        inspectedAt: r.inspectedAt instanceof Date ? r.inspectedAt.toISOString() : String(r.inspectedAt),
        error: r.error ?? null,
      }));
      const relevantInsp =
        parsed.mentionedPaths.length > 0 || parsed.keywords.length > 0
          ? allInsp.filter(
              (r) =>
                parsed.mentionedPaths.includes(r.path) ||
                parsed.keywords.some((kw) => r.path.toLowerCase().includes(kw)),
            )
          : allInsp;
      const indexInspections = (relevantInsp.length > 0 ? relevantInsp : allInsp).slice(0, 8);

      // Deduplicate SERP snapshots by keyword (latest first)
      const latestSerpByKw = new Map<string, any>();
      for (const row of serpRaw ?? []) {
        const k = String(row.keyword).toLowerCase();
        if (!latestSerpByKw.has(k)) latestSerpByKw.set(k, row);
      }
      const allSerp = [...latestSerpByKw.values()].map((r) => ({
        keyword: r.keyword,
        checkedAt: r.checkedAt instanceof Date ? r.checkedAt.toISOString() : String(r.checkedAt),
        country: r.country,
        device: r.device,
        ownPosition: r.ownPosition ?? null,
        ownUrl: r.ownUrl ?? null,
        competitorPositions: (r.competitorPositions && typeof r.competitorPositions === 'object'
          ? r.competitorPositions
          : {}) as Record<string, { position: number; url: string }>,
      }));
      const relevantSerp =
        parsed.keywords.length > 0
          ? allSerp.filter((r) => parsed.keywords.some((kw) => r.keyword.toLowerCase().includes(kw)))
          : allSerp;
      const serpSnapshots = (relevantSerp.length > 0 ? relevantSerp : allSerp).slice(0, 8);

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
        matchedQueries,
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
        indexInspections,
        serpSnapshots,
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
          status: {
            source: 'GA4',
            state: 'CONNECTED_ZERO_RESULTS',
            propertyName: report.propertyName,
            dateRange,
            collectedAt: syncedAt,
            note: report.message,
          },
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
          note:
            keyEventsConfigState === 'ZERO_OR_UNCONFIGURED_UNKNOWN'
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

  private async fetchSchemasForPageIds(pageIds: string[]): Promise<Map<string, string[]>> {
    const map = new Map<string, string[]>();
    if (pageIds.length === 0 || typeof this.prisma.schema?.findMany !== 'function') return map;
    const rows = await this.prisma.schema
      .findMany({
        where: { pageId: { in: pageIds } },
        select: { pageId: true, schemaType: true, isValid: true },
        take: 100,
      })
      .catch(() => []);
    for (const r of rows) {
      const list = map.get(r.pageId) ?? [];
      const label = r.isValid === false ? `${r.schemaType}(invalid)` : String(r.schemaType);
      if (!list.includes(label)) list.push(label);
      map.set(r.pageId, list);
    }
    return map;
  }

  private async fetchAudit(
    websiteId: string | null,
    domain: string,
    parsed: ParsedQuestion,
    needed: boolean,
  ): Promise<InvestigationAuditFacts> {
    const base: InvestigationAuditFacts = {
      status: { source: 'WEBSITE_AUDIT', state: 'NOT_MEASURED' },
      crawlId: null,
      healthScore: null,
      pagesCrawled: 0,
      pagesDiscovered: 0,
      readablePages: 0,
      redirectPages: 0,
      errorOrBlockedPages: 0,
      pageTypeCounts: {},
      finishedAt: null,
      topIssueGroups: [],
      inventory: [],
      matchedOwnPages: [],
    };
    if (!needed || !websiteId) return base;

    try {
      const latestCrawl = await this.prisma.crawlJob.findFirst({
        where: { websiteId, status: 'COMPLETED' },
        orderBy: { finishedAt: 'desc' },
        select: { id: true, healthScore: true, pagesCrawled: true, pagesDiscovered: true, finishedAt: true },
      });
      if (!latestCrawl) return base;

      const [issues, pages] = await Promise.all([
        this.prisma.issue.findMany({
          where: { crawlJobId: latestCrawl.id, status: { not: 'RESOLVED' } },
          select: { issueType: true, severity: true, affectedUrl: true },
          take: 400,
        }),
        typeof this.prisma.page?.findMany === 'function'
          ? this.prisma.page.findMany({
              where: { crawlJobId: latestCrawl.id },
              select: {
                id: true,
                url: true,
                statusCode: true,
                pageType: true,
                title: true,
                metaDescription: true,
                h1: true,
                h2: true,
                wordCount: true,
                canonicalUrl: true,
                robotsMeta: true,
                indexability: true,
                jsRequired: true,
                blockedSuspected: true,
              },
              take: 600,
            })
          : Promise.resolve([]),
      ]);

      const grouped = new Map<string, { issueType: string; severity: string; count: number; sampleUrls: string[] }>();
      const issuesByPath = new Map<string, string[]>();
      for (const i of issues) {
        const key = `${i.issueType}|${i.severity}`;
        const cur = grouped.get(key) ?? { issueType: i.issueType, severity: i.severity, count: 0, sampleUrls: [] };
        cur.count += 1;
        if (i.affectedUrl) {
          const p = normalizeUrlPath(i.affectedUrl);
          if (cur.sampleUrls.length < 3) cur.sampleUrls.push(p);
          const list = issuesByPath.get(p) ?? [];
          if (!list.includes(i.issueType)) list.push(i.issueType);
          issuesByPath.set(p, list);
        }
        grouped.set(key, cur);
      }

      const sevOrder: Record<string, number> = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };
      const topIssueGroups = [...grouped.values()]
        .sort((a, b) => (sevOrder[a.severity] ?? 9) - (sevOrder[b.severity] ?? 9) || b.count - a.count)
        .slice(0, 10);

      let readablePages = 0;
      let redirectPages = 0;
      let errorOrBlockedPages = 0;
      const pageTypeCounts: Record<string, number> = {};
      for (const p of pages) {
        const sc = Number(p.statusCode ?? 0);
        if (p.blockedSuspected || sc >= 400 || sc === 0) errorOrBlockedPages += 1;
        else if (sc >= 300) redirectPages += 1;
        else readablePages += 1;
        if (sc >= 200 && sc < 300 && !p.blockedSuspected) {
          const pt = String(p.pageType || 'OTHER');
          pageTypeCounts[pt] = (pageTypeCounts[pt] ?? 0) + 1;
        }
      }

      const inventory = pages
        .map((p: any) => ({
          path: normalizeUrlPath(p.url),
          url: p.url,
          pageType: String(p.pageType || 'OTHER'),
          statusCode: Number(p.statusCode ?? 0),
          title: p.title ? String(p.title).slice(0, 120) : null,
        }))
        .sort((a, b) => a.path.localeCompare(b.path))
        .slice(0, 500);

      const scoredOwn = pages
        .map((p: any) => ({ p, score: scorePageMatch(p, parsed) }))
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, 6);
      const schemaMap = await this.fetchSchemasForPageIds(
        scoredOwn.map((x) => x.p.id).filter(Boolean),
      );
      const matchedOwnPages = scoredOwn.map(({ p }) =>
        toCrawledPageSummary(p, schemaMap.get(p.id) ?? [], (issuesByPath.get(normalizeUrlPath(p.url)) ?? []).slice(0, 6)),
      );

      const finishedAt = latestCrawl.finishedAt ? latestCrawl.finishedAt.toISOString() : null;
      return {
        status: {
          source: 'WEBSITE_AUDIT',
          state: 'CONNECTED_WITH_DATA',
          dateRange: finishedAt ? `Crawled ${finishedAt.slice(0, 10)}` : domain,
          collectedAt: finishedAt,
          note: 'Crawled pages are not necessarily indexed by Google.',
        },
        crawlId: latestCrawl.id,
        healthScore: latestCrawl.healthScore,
        pagesCrawled: latestCrawl.pagesCrawled,
        pagesDiscovered: latestCrawl.pagesDiscovered,
        readablePages,
        redirectPages,
        errorOrBlockedPages,
        pageTypeCounts,
        finishedAt,
        topIssueGroups,
        inventory,
        matchedOwnPages,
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
      return { status: { source: 'COMPETITOR', state: 'NOT_MEASURED' }, competitors: [], findings: [] };
    }
    if (competitorRows.length === 0) {
      return {
        status: { source: 'COMPETITOR', state: 'CONNECTED_ZERO_RESULTS', note: 'No competitors tracked yet.' },
        competitors: [],
        findings: [],
      };
    }

    try {
      const scope = competitorScope(projectId);
      const compDomains = competitorRows.map((c) => c.domain);
      const [websites, rawFindings] = await Promise.all([
        this.prisma.website.findMany({
          where: { domain: { in: compDomains }, scope },
          select: { id: true, domain: true },
        }),
        typeof this.prisma.competitorFinding?.findMany === 'function'
          ? this.prisma.competitorFinding
              .findMany({
                where: { projectId },
                orderBy: { observedAt: 'desc' },
                select: {
                  category: true,
                  summary: true,
                  detail: true,
                  sourceUrl: true,
                  sourcePlatform: true,
                  observedAt: true,
                  competitor: { select: { domain: true } },
                },
                take: 40,
              })
              .catch(() => [])
          : Promise.resolve([]),
      ]);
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
              readablePages: 0,
              blockedOrErrorPages: 0,
              pageTypeCounts: {},
              partial: false,
              finishedAt: null,
              matchedPages: [],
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
              readablePages: 0,
              blockedOrErrorPages: 0,
              pageTypeCounts: {},
              partial: false,
              finishedAt: null,
              matchedPages: [],
              samplePages: [],
            };
          }
          const pages = await this.prisma.page.findMany({
            where: { crawlJobId: job.id },
            select: {
              id: true,
              url: true,
              statusCode: true,
              pageType: true,
              title: true,
              metaDescription: true,
              h1: true,
              h2: true,
              wordCount: true,
              canonicalUrl: true,
              robotsMeta: true,
              indexability: true,
              jsRequired: true,
              blockedSuspected: true,
            },
            take: 500,
          });

          let readablePages = 0;
          let blockedOrErrorPages = 0;
          const pageTypeCounts: Record<string, number> = {};
          const readableList: any[] = [];
          for (const p of pages) {
            const sc = Number(p.statusCode ?? 200);
            if (p.blockedSuspected || sc >= 400 || sc === 0) {
              blockedOrErrorPages += 1;
            } else if (sc >= 200 && sc < 300) {
              readablePages += 1;
              readableList.push(p);
              const pt = String(p.pageType || 'OTHER');
              pageTypeCounts[pt] = (pageTypeCounts[pt] ?? 0) + 1;
            }
          }

          const scored = readableList
            .map((p) => ({ p, score: scorePageMatch(p, parsed) }))
            .filter((x) => x.score > 0)
            .sort((a, b) => b.score - a.score)
            .slice(0, 4);
          const schemaMap = await this.fetchSchemasForPageIds(
            scored.map((x) => x.p.id).filter(Boolean),
          );
          const matchedPages = scored.map(({ p }) =>
            toCrawledPageSummary(p, schemaMap.get(p.id) ?? [], []),
          );

          const samplePages = (scored.length > 0 ? scored.map((x) => x.p) : readableList)
            .slice(0, 8)
            .map((p: any) => ({ url: p.url, title: p.title ?? null, pageType: p.pageType ?? undefined }));

          return {
            domain: c.domain,
            label: c.label,
            crawlStatus: job.status,
            healthScore: job.healthScore,
            pagesCrawled: job.pagesCrawled,
            pagesDiscovered: job.pagesDiscovered,
            readablePages,
            blockedOrErrorPages,
            pageTypeCounts,
            partial: job.pagesDiscovered > job.pagesCrawled || blockedOrErrorPages > 0,
            finishedAt: job.finishedAt ? job.finishedAt.toISOString() : null,
            matchedPages,
            samplePages,
          };
        }),
      );

      const formattedFindings = (rawFindings ?? []).map((f: any) => ({
        category: String(f.category),
        summary: String(f.summary),
        detail: String(f.detail).slice(0, 260),
        competitorDomain: f.competitor?.domain ?? null,
        sourceUrl: f.sourceUrl ?? null,
        sourcePlatform: String(f.sourcePlatform),
        observedAt: f.observedAt instanceof Date ? f.observedAt.toISOString() : String(f.observedAt),
      }));
      const matchedFindings =
        parsed.keywords.length > 0
          ? formattedFindings.filter((f) => {
              const hay = `${f.summary} ${f.detail} ${f.sourceUrl || ''}`.toLowerCase();
              return parsed.keywords.some((kw) => hay.includes(kw));
            })
          : formattedFindings;
      const findings = (matchedFindings.length > 0 ? matchedFindings : formattedFindings).slice(0, 12);

      return {
        status: {
          source: 'COMPETITOR',
          state: competitors.some((c) => c.pagesCrawled > 0) ? 'CONNECTED_WITH_DATA' : 'CONNECTED_ZERO_RESULTS',
          note: 'A rival crawl does not prove it ranks for a specific Google query.',
        },
        competitors,
        findings,
      };
    } catch (err: any) {
      this.logger.warn(`Competitor read failed: ${err?.message}`);
      return {
        status: { source: 'COMPETITOR', state: 'ERROR', note: err?.message },
        competitors: [],
        findings: [],
      };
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
      brandMentions: [],
      locationsTested: [],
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
          model: true,
          location: true,
          promptText: true,
          analysis: { select: { brandMentioned: true, recommended: true } },
          citations: { select: { domain: true, url: true } },
          mentions: { select: { brandName: true, isCustomer: true, recommended: true } },
        },
        take: 100,
      });

      const byProvMap = new Map<string, { model: string | null; checked: number; cited: number; recommended: number }>();
      const citedDomainCounts = new Map<string, number>();
      const brandMentionMap = new Map<string, { brandName: string; isCustomer: boolean; count: number; recommended: number }>();
      const locationsSet = new Set<string>();
      let cited = 0;

      for (const r of responses) {
        const prov = byProvMap.get(r.provider) ?? {
          model: r.model ?? null,
          checked: 0,
          cited: 0,
          recommended: 0,
        };
        prov.checked += 1;
        if (r.analysis?.brandMentioned) {
          prov.cited += 1;
          cited += 1;
        }
        if (r.analysis?.recommended) prov.recommended += 1;
        byProvMap.set(r.provider, prov);
        if (r.location) locationsSet.add(r.location);

        for (const c of r.citations ?? []) {
          const d = normalizeDomain(c.domain);
          if (d) citedDomainCounts.set(d, (citedDomainCounts.get(d) ?? 0) + 1);
        }
        for (const m of r.mentions ?? []) {
          const key = `${m.isCustomer ? '1' : '0'}|${String(m.brandName).toLowerCase()}`;
          const cur = brandMentionMap.get(key) ?? {
            brandName: m.brandName,
            isCustomer: Boolean(m.isCustomer),
            count: 0,
            recommended: 0,
          };
          cur.count += 1;
          if (m.recommended) cur.recommended += 1;
          brandMentionMap.set(key, cur);
        }
      }

      const checked = responses.length;
      const scanDate = (scan.completedAt ?? scan.createdAt).toISOString();
      const topCitedCompetitors = [...citedDomainCounts.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 8)
        .map(([domain, count]) => ({ domain, count }));
      const brandMentions = [...brandMentionMap.values()]
        .sort((a, b) => b.count - a.count)
        .slice(0, 12);

      const relevantResponses =
        parsed.keywords.length > 0
          ? responses.filter((r) => parsed.keywords.some((kw) => r.promptText.toLowerCase().includes(kw)))
          : [];
      const sampleResponses = (relevantResponses.length > 0 ? relevantResponses : responses)
        .slice(0, 8)
        .map((r) => ({
          provider: r.provider,
          model: r.model ?? '',
          prompt: r.promptText,
          location: r.location ?? null,
          brandMentioned: Boolean(r.analysis?.brandMentioned),
          recommended: Boolean(r.analysis?.recommended),
          citedDomains: [...new Set((r.citations ?? []).map((c) => normalizeDomain(c.domain)).filter(Boolean))].slice(0, 5),
          citedUrls: [...new Set((r.citations ?? []).map((c) => c.url).filter(Boolean))].slice(0, 5),
          mentionedBrands: [...new Set((r.mentions ?? []).map((m) => m.brandName).filter(Boolean))].slice(0, 6),
        }));

      return {
        status: {
          source: 'AI_VISIBILITY',
          state: checked > 0 ? (scan.status === 'PARTIAL' ? 'STALE_OR_PARTIAL' : 'CONNECTED_WITH_DATA') : 'CONNECTED_ZERO_RESULTS',
          dateRange: `Scan ${scanDate.slice(0, 10)}`,
          collectedAt: scanDate,
          note: 'Dated sample scan — not a measurement of all AI searches.',
        },
        scanId: scan.id,
        scanDate,
        scanStatus: scan.status,
        checked,
        cited,
        citationRatePct: checked > 0 ? Math.round((cited / checked) * 100) : null,
        byProvider: [...byProvMap.entries()].map(([provider, v]) => ({ provider, ...v })),
        topCitedCompetitors,
        brandMentions,
        locationsTested: [...locationsSet],
        sampleResponses,
      };
    } catch (err: any) {
      this.logger.warn(`AI Visibility read failed: ${err?.message}`);
      return { ...base, status: { source: 'AI_VISIBILITY', state: 'ERROR', note: err?.message } };
    }
  }

  private async fetchBacklinks(projectId: string, needed: boolean): Promise<InvestigationBacklinksFacts> {
    const base: InvestigationBacklinksFacts = {
      status: { source: 'BACKLINKS', state: 'NOT_MEASURED' },
      ownSnapshot: null,
      competitorSnapshots: [],
      verifiedBacklinksCount: 0,
      unverifiedBacklinksCount: 0,
      sampleVerifiedLinks: [],
    };
    if (!needed) return base;

    try {
      const [snapshots, verifiedLinks, verifiedCountRaw, unverifiedCount] = await Promise.all([
        typeof this.prisma.backlinkDomainSnapshot?.findMany === 'function'
          ? this.prisma.backlinkDomainSnapshot.findMany({
              where: { projectId },
              orderBy: { checkedAt: 'desc' },
              select: {
                domain: true,
                targetKind: true,
                provider: true,
                checkedAt: true,
                rank: true,
                backlinks: true,
                referringDomains: true,
                dofollow: true,
                nofollow: true,
                spamScore: true,
                error: true,
              },
              take: 25,
            })
          : Promise.resolve([]),
        typeof this.prisma.backlink?.findMany === 'function'
          ? this.prisma.backlink.findMany({
              where: { source: { projectId }, status: 'VERIFIED' },
              select: {
                targetUrl: true,
                anchorText: true,
                followState: true,
                source: { select: { sourceUrl: true } },
              },
              take: 10,
            })
          : Promise.resolve([]),
        typeof this.prisma.backlink?.count === 'function'
          ? this.prisma.backlink.count({
              where: { source: { projectId }, status: 'VERIFIED' },
            })
          : Promise.resolve(null),
        typeof this.prisma.backlink?.count === 'function'
          ? this.prisma.backlink.count({
              where: { source: { projectId }, status: { not: 'VERIFIED' } },
            })
          : Promise.resolve(0),
      ]);

      const verifiedCount = verifiedCountRaw === null ? verifiedLinks.length : verifiedCountRaw;

      const latestByKey = new Map<string, BacklinkSnapshotSummary>();
      for (const s of snapshots ?? []) {
        const key = `${s.targetKind}|${normalizeDomain(s.domain)}`;
        if (latestByKey.has(key)) continue;
        latestByKey.set(key, {
          domain: s.domain,
          targetKind: s.targetKind,
          provider: s.provider,
          checkedAt: s.checkedAt instanceof Date ? s.checkedAt.toISOString() : String(s.checkedAt),
          rank: Number(s.rank ?? 0),
          backlinks: Number(s.backlinks ?? 0),
          referringDomains: Number(s.referringDomains ?? 0),
          dofollow: Number(s.dofollow ?? 0),
          nofollow: Number(s.nofollow ?? 0),
          spamScore: s.spamScore ?? null,
          error: s.error ?? null,
        });
      }

      const all = [...latestByKey.values()];
      const ownSnapshot = all.find((s) => s.targetKind === 'OWN') ?? null;
      const competitorSnapshots = all.filter((s) => s.targetKind !== 'OWN').slice(0, 5);
      const hasData = Boolean(ownSnapshot || competitorSnapshots.length > 0 || verifiedCount > 0 || unverifiedCount > 0);

      return {
        status: {
          source: 'BACKLINKS',
          state: hasData ? 'CONNECTED_WITH_DATA' : 'CONNECTED_ZERO_RESULTS',
          collectedAt: ownSnapshot?.checkedAt ?? null,
          note: hasData
            ? 'Provider-reported snapshots and directly verified links are kept separate.'
            : 'No provider backlink snapshot or verified referring source is stored yet.',
        },
        ownSnapshot,
        competitorSnapshots,
        verifiedBacklinksCount: verifiedCount,
        unverifiedBacklinksCount: unverifiedCount,
        sampleVerifiedLinks: (verifiedLinks ?? []).slice(0, 5).map((l: any) => ({
          sourceUrl: l.source?.sourceUrl ?? '',
          targetUrl: l.targetUrl,
          anchorText: l.anchorText ?? null,
          followState: String(l.followState || 'UNKNOWN'),
        })),
      };
    } catch (err: any) {
      this.logger.warn(`Backlinks read failed for ${projectId}: ${err?.message}`);
      return {
        ...base,
        status: { source: 'BACKLINKS', state: 'ERROR', note: err?.message || 'Failed to read backlinks' },
      };
    }
  }

  private async fetchLocalSeo(projectId: string, needed: boolean): Promise<InvestigationLocalSeoFacts> {
    const placesApiConfigured = Boolean(process.env.GOOGLE_PLACES_API_KEY?.trim());
    const base: InvestigationLocalSeoFacts = {
      status: { source: 'LOCAL_SEO', state: 'NOT_MEASURED' },
      placesApiConfigured,
      gbpConnected: false,
      gbpProfiles: [],
      locations: [],
      placesSnapshots: [],
    };
    if (!needed) return base;

    try {
      const [gbpProfiles, locations, placesSnapshots] = await Promise.all([
        typeof this.prisma.gbpLocationProfile?.findMany === 'function'
          ? this.prisma.gbpLocationProfile.findMany({
              where: { projectId },
              select: {
                title: true,
                primaryCategoryName: true,
                addressSummary: true,
                openStatus: true,
                websiteUri: true,
              },
              take: 10,
            })
          : Promise.resolve([]),
        typeof this.prisma.localLocation?.findMany === 'function'
          ? this.prisma.localLocation.findMany({
              where: { projectId },
              select: {
                businessName: true,
                address: true,
                placeId: true,
                rating: true,
                reviewCount: true,
                citationsCount: true,
                updatedAt: true,
              },
              take: 10,
            })
          : Promise.resolve([]),
        typeof this.prisma.placesListingSnapshot?.findMany === 'function'
          ? this.prisma.placesListingSnapshot.findMany({
              where: { projectId },
              select: {
                placeId: true,
                fetchedAt: true,
                lastError: true,
                data: true,
              },
              take: 10,
            })
          : Promise.resolve([]),
      ]);

      const gbpConnected = gbpProfiles.length > 0;
      const formattedSnapshots = (placesSnapshots ?? []).map((s: any) => {
        const d = (s.data && typeof s.data === 'object' ? s.data : null) as Record<string, any> | null;
        return {
          placeId: s.placeId,
          fetchedAt: s.fetchedAt instanceof Date ? s.fetchedAt.toISOString() : s.fetchedAt ? String(s.fetchedAt) : null,
          lastError: s.lastError ?? null,
          name: typeof d?.name === 'string' ? d.name : typeof d?.displayName === 'string' ? d.displayName : null,
          rating: typeof d?.rating === 'number' ? d.rating : null,
          reviewCount: typeof d?.userRatingCount === 'number' ? d.userRatingCount : typeof d?.reviewCount === 'number' ? d.reviewCount : null,
        };
      });

      const hasData = gbpProfiles.length > 0 || locations.length > 0 || formattedSnapshots.some((s) => s.name || s.rating !== null);
      const state: SourceConnectionState = hasData
        ? 'CONNECTED_WITH_DATA'
        : placesApiConfigured
          ? 'DISCONNECTED'
          : 'NOT_CONFIGURED';

      return {
        status: {
          source: 'LOCAL_SEO',
          state,
          note: hasData
            ? null
            : placesApiConfigured
              ? 'No Google Business Profile or Maps listing is connected for this workspace.'
              : 'GOOGLE_PLACES_API_KEY is not configured on the server and no Maps listing is connected.',
        },
        placesApiConfigured,
        gbpConnected,
        gbpProfiles: gbpProfiles.map((p: any) => ({
          title: p.title ?? null,
          primaryCategoryName: p.primaryCategoryName ?? null,
          addressSummary: p.addressSummary ?? null,
          openStatus: p.openStatus ?? null,
          websiteUri: p.websiteUri ?? null,
        })),
        locations: locations.map((l: any) => ({
          businessName: l.businessName,
          address: l.address,
          placeId: l.placeId ?? null,
          rating: Number(l.rating ?? 0),
          reviewCount: Number(l.reviewCount ?? 0),
          citationsCount: Number(l.citationsCount ?? 0),
          updatedAt: l.updatedAt instanceof Date ? l.updatedAt.toISOString() : String(l.updatedAt),
        })),
        placesSnapshots: formattedSnapshots,
      };
    } catch (err: any) {
      this.logger.warn(`Local SEO read failed for ${projectId}: ${err?.message}`);
      return {
        ...base,
        status: { source: 'LOCAL_SEO', state: 'ERROR', note: err?.message || 'Failed to read Local & Maps data' },
      };
    }
  }

  private async fetchActionPlan(projectId: string, needed: boolean): Promise<InvestigationActionPlanFacts> {
    const base: InvestigationActionPlanFacts = {
      status: { source: 'ACTION_PLAN', state: 'NOT_MEASURED' },
      openCount: 0,
      executedCount: 0,
      plans: [],
    };
    if (!needed) return base;

    try {
      const rows =
        typeof this.prisma.savedPlan?.findMany === 'function'
          ? await this.prisma.savedPlan.findMany({
              where: { projectId },
              orderBy: { stagedAt: 'desc' },
              select: {
                title: true,
                category: true,
                source: true,
                priority: true,
                status: true,
                affectedUrl: true,
                stagedAt: true,
                evidence: true,
              },
              take: 30,
            })
          : [];

      const openCount = rows.filter((r: any) => r.status !== 'EXECUTED').length;
      const executedCount = rows.filter((r: any) => r.status === 'EXECUTED').length;
      return {
        status: {
          source: 'ACTION_PLAN',
          state: rows.length > 0 ? 'CONNECTED_WITH_DATA' : 'CONNECTED_ZERO_RESULTS',
          note: 'Proposals only — verify against current source data; do not treat as proof a problem still exists.',
        },
        openCount,
        executedCount,
        plans: rows.slice(0, 15).map((r: any) => ({
          title: r.title,
          category: r.category,
          source: r.source,
          priority: r.priority,
          status: r.status,
          affectedUrl: r.affectedUrl ?? null,
          stagedAt: r.stagedAt instanceof Date ? r.stagedAt.toISOString() : String(r.stagedAt),
          evidence: r.evidence ? String(r.evidence).slice(0, 220) : null,
        })),
      };
    } catch (err: any) {
      this.logger.warn(`Action Plan read failed for ${projectId}: ${err?.message}`);
      return {
        ...base,
        status: { source: 'ACTION_PLAN', state: 'ERROR', note: err?.message || 'Failed to read Action Plan' },
      };
    }
  }

  private buildCompactAuditPayload(audit: InvestigationAuditFacts, includeFullInventory: boolean) {
    const maxInv = 200;
    const invLines = includeFullInventory
      ? audit.inventory.slice(0, maxInv).map((p) => `${p.path} [${p.pageType}] ${p.statusCode}${p.title ? ` — ${p.title}` : ''}`)
      : undefined;
    return {
      status: audit.status,
      healthScore: audit.healthScore,
      finishedAt: audit.finishedAt,
      pagesCrawled: audit.pagesCrawled,
      pagesDiscovered: audit.pagesDiscovered,
      readablePages: audit.readablePages,
      redirectPages: audit.redirectPages,
      errorOrBlockedPages: audit.errorOrBlockedPages,
      pageTypeCounts: audit.pageTypeCounts,
      topIssueGroups: audit.topIssueGroups.slice(0, 8),
      matchedOwnPages: audit.matchedOwnPages,
      ...(includeFullInventory
        ? {
            inventoryTotalCount: audit.inventory.length,
            inventoryTruncated: audit.inventory.length > maxInv,
            inventory: invLines,
          }
        : {}),
    };
  }

  private buildFocusedPromptData(bundle: InvestigationBundle, parsed: ParsedQuestion): Record<string, unknown> {
    const retrievalFailures = bundle.sourceStatuses
      .filter((s) => s.state === 'ERROR')
      .map((s) => ({ source: s.source, note: s.note || 'retrieval error' }));

    const out: Record<string, unknown> = {
      workspace: { projectId: bundle.projectId, domain: bundle.domain, rangeDays: bundle.rangeDays },
      sourceStatuses: bundle.sourceStatuses,
      ...(retrievalFailures.length > 0 ? { retrievalFailures } : {}),
    };

    if (bundle.businessProfile && parsed.category !== 'exact_metrics') {
      out.businessProfile = bundle.businessProfile;
    }

    if (parsed.category === 'conversion' && !parsed.isBroadDiagnosis) {
      out.ga4 = {
        status: bundle.ga4.status,
        connected: bundle.ga4.connected,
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

    if (parsed.category === 'search_visibility' && !parsed.isBroadDiagnosis) {
      out.gsc = {
        status: bundle.gsc.status,
        connected: bundle.gsc.connected,
        propertyId: bundle.gsc.propertyId,
        dateRange: bundle.gsc.dateRange,
        siteSummary: bundle.gsc.summary,
        matchedPages: bundle.gsc.matchedPages,
        matchedQueries: bundle.gsc.matchedQueries,
        topPages: bundle.gsc.topPages.slice(0, 12),
        topQueries: bundle.gsc.topQueries.slice(0, 15),
        strikingQueries: bundle.gsc.strikingQueries.slice(0, 6),
        indexInspections: bundle.gsc.indexInspections,
        serpSnapshots: bundle.gsc.serpSnapshots,
      };
      if (bundle.ga4.matchedLandingPages.length > 0) {
        out.ga4MatchedPages = bundle.ga4.matchedLandingPages;
      }
      if (bundle.audit.status.state !== 'NOT_MEASURED') {
        out.audit = this.buildCompactAuditPayload(bundle.audit, true);
      }
      return out;
    }

    // Competitor, website_audit, backlinks, local_seo, action_plan, ai_visibility, broad, general
    if (bundle.gsc.status.state !== 'NOT_MEASURED') {
      out.gsc = {
        status: bundle.gsc.status,
        connected: bundle.gsc.connected,
        propertyId: bundle.gsc.propertyId,
        dateRange: bundle.gsc.dateRange,
        siteSummary: bundle.gsc.summary,
        matchedPages: bundle.gsc.matchedPages,
        matchedQueries: bundle.gsc.matchedQueries,
        topPages: bundle.gsc.topPages.slice(0, 10),
        topQueries: bundle.gsc.topQueries.slice(0, 12),
        strikingQueries: bundle.gsc.strikingQueries.slice(0, 6),
        decliningQueries: bundle.gsc.decliningQueries.slice(0, 5),
        indexInspections: bundle.gsc.indexInspections,
        serpSnapshots: bundle.gsc.serpSnapshots,
      };
    }
    if (bundle.ga4.status.state !== 'NOT_MEASURED') {
      out.ga4 = {
        status: bundle.ga4.status,
        connected: bundle.ga4.connected,
        propertyName: bundle.ga4.propertyName,
        dateRange: bundle.ga4.dateRange,
        totals: bundle.ga4.totals,
        keyEventsConfigState: bundle.ga4.keyEventsConfigState,
        landingPages: bundle.ga4.landingPages.slice(0, 10),
        channels: bundle.ga4.channels,
      };
    }
    if (bundle.audit.status.state !== 'NOT_MEASURED') {
      out.audit = this.buildCompactAuditPayload(bundle.audit, true);
    }
    if (bundle.competitors.status.state !== 'NOT_MEASURED') {
      out.competitors = bundle.competitors;
    }
    if (bundle.aiVisibility.status.state !== 'NOT_MEASURED') {
      out.aiVisibility = bundle.aiVisibility;
    }
    if (bundle.backlinks.status.state !== 'NOT_MEASURED') {
      out.backlinks = bundle.backlinks;
    }
    if (bundle.localSeo.status.state !== 'NOT_MEASURED') {
      out.localSeo = bundle.localSeo;
    }
    if (bundle.actionPlan.status.state !== 'NOT_MEASURED') {
      out.actionPlan = bundle.actionPlan;
    }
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
    if (parsed.category === 'exact_metrics') {
      return {
        payload: buildDeterministicDiagnosis(bundle, parsed),
        validationIssues: [],
        usedDeterministic: true,
        model: null,
      };
    }

    const focusedData = this.buildFocusedPromptData(bundle, parsed);
    const recentHistory =
      Array.isArray(history) && history.length > 0
        ? `\nRecent conversation turns:\n${history
            .slice(-4)
            .map((t) => `${t.role.toUpperCase()}: ${t.text.slice(0, 400)}`)
            .join('\n')}`
        : '';

    const prompt = `Selected website: ${bundle.domain} (window: last ${bundle.rangeDays} days)\nQuestion: ${parsed.rawQuestion}${recentHistory}\n\nVerified Workspace Records:\n${JSON.stringify(focusedData)}`;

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
          systemInstruction: REIGEL_SYSTEM_PROMPT,
          prompt: prompt + retryNote,
          jsonSchema: DIAGNOSIS_JSON_SCHEMA,
          maxTokens: 1800,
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
