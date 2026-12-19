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
  buildCrawlDiagnosticSummary,
  type CrawlDiagnosticSummary,
  type DiagnosticPageInput,
  meetsDomainComparisonThreshold,
} from '../crawler/crawl-diagnostics';
import {
  ActionPlanItemSummary,
  AiProviderBreakdown,
  AnswerConstraints,
  AuditIssueGroup,
  BacklinkSnapshotSummary,
  CrawledPageSummary,
  DiagnosisAction,
  DiagnosisHistoryTurn,
  DiagnosisPageContext,
  DiagnosisResult,
  DiagnosisSource,
  EvidenceRecord,
  EvidenceRecordStatus,
  InvestigationActionPlanFacts,
  InvestigationAiVisibilityFacts,
  InvestigationAuditFacts,
  InvestigationBacklinksFacts,
  InvestigationBundle,
  InvestigationCompetitorFacts,
  InvestigationGa4Facts,
  InvestigationGscFacts,
  InvestigationLocalSeoFacts,
  MatchedAiPromptResponse,
  MetricScope,
  PageObservedSignals,
  ParsedQuestion,
  SourceConnectionState,
  SourceStatus,
  StructuredDiagnosisAnswer,
} from './diagnosis.types';
import {
  ModelDiagnosisPayload,
  SEVERITY_PLAIN_LABELS,
  SEVERITY_RANK,
  buildClaimEvidenceMap,
  buildDeterministicDiagnosis,
  computeExactAiScopeCoverage,
  extractCompetitorsFromAiAnswer,
  extractPageObservedSignals,
  extractUrlsFromText,
  isBrandNamedInNarrative,
  normalizeDomain,
  normalizeUrlPath,
  parseQuestion,
  plainIssueTitle,
  rankActionPlanItems,
  sanitizeCustomerText,
  scoreAiPromptMatch,
  splitAiNarrativeAndSources,
  validateAnswerAgainstBundle,
} from './diagnosis.logic';

const REIGEL_SYSTEM_PROMPT = `You are Reigel, an evidence-based business diagnosis assistant for the currently selected website.

Your job is to answer the user's actual business question concisely, directly, and consistently using the closest relevant records from the Reigel workspace.

WHAT EACH SOURCE PROVES
- AI Visibility: saved prompt + captured narrative answer + cited URLs + scan date. Keep CITED (own URL in cited sources), MENTIONED (brand named in the narrative answer body), and RECOMMENDED (explicitly recommended as an option) strictly separate. Never substitute one for another. "Citation readiness" is a heuristic score, not an observed recommendation. A sampled AI answer does not represent every live AI search.
- Website Audit: crawled pages, observed page copy (delivery windows, stock/out-of-stock badges, prices, packaging, CTAs), technical findings, and crawl date. Crawled does NOT prove indexed. HTTP 304 (Not Modified) means unchanged since a prior crawl — not an empty page.
- Organic Search (GSC): site, page, query, and query + page metrics (keep them separate). "No matching GSC query data" is NOT "zero impressions." Page-level impressions are NOT impressions for one exact query. Zero clicks do NOT mean "not ranking."
- Traffic (GA4): sessions, landing pages, channels, engagement, and displayed key events. Zero displayed GA4 key events does NOT prove zero customers when event configuration is unverified. GA4 city data does NOT prove zero visits to a neighbourhood.
- Competitor Intelligence: tracked rivals and crawled pages. A rival crawl does NOT prove a Google ranking. Only a stored SERP snapshot verifies a Google ranking.
- Action Plan: existing open GrowthOpportunity items (with deep links like /fix-engine?tab=improvement&findingId=...). Prefer an existing item ONLY when it matches the exact product, location, and problem. Never use a Cow Milk Pouch Action Plan item as the main fix for a Buffalo Milk question. If no item matches, say so and propose one specific new fix on the existing URL.

RESPONSE FORMAT & LENGTH (STRICT — TARGET 80–140 WORDS)
Populate the structured fields so the main chat answer renders cleanly:
- "status" (also copy into "directAnswer"): 1–2 concise sentences stating what is actually happening (with source + date, and explicit CITED / MENTIONED / RECOMMENDED split on AI questions, or unverified-SERP / unverified-conversion-tracking status when relevant).
- "why": 1–2 concise sentences with the strongest observed evidence and a direct URL/link. Compare concrete facts (e.g., rivals named in the saved answer, existing pages, conflicting delivery windows, OUT OF STOCK text, GSC CTR/position, GA4 landing pages). Label causal explanations as hypotheses.
- "nextAction": ONE specific, prioritized fix (null/empty when noRecommendations or numbersOnly). Deep-link the matching Action Plan item (/fix-engine?tab=improvement&findingId=...) when one fits; otherwise state no Action Plan item matches and specify what to change on the existing URL.
- "measure": ONE short sentence on what to check after the fix (null/empty when noRecommendations or numbersOnly). Never promise rankings, traffic, impressions, citations, or AI recommendations.
- "uncertainty": ONE short sentence ONLY when it materially changes the conclusion (e.g., dated AI sample, unverified GA4 key-event config, partial rival crawl, anonymized GSC clicks).
- Also populate "measured" (1–3 short bullets), "likelyExplanations" (0–1), "needsVerification" (0–1), and "actions" (0–1 action matching nextAction, or 0 when noRecommendations) for the View diagnosis panel.

NEVER
- Suggest creating a new page when a matching page already exists in the site inventory (improve the existing page instead).
- Claim training data, content volume/word count, schema, Google Business Profile, or domain authority caused an AI answer or ranking without supporting evidence.
- Switch a GSC impressions/clicks question into AI visibility or Maps, or switch a GA4 visits/customers question into technical SEO.
- Invent numbers, severity splits, competitor rankings, or leak internal env var / database table names.
- Use markdown (** or ### or backticks) inside JSON string values; use plain text with full https:// URLs or /fix-engine?... paths.

Reply with valid JSON matching the required schema only.`;

const DIAGNOSIS_JSON_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    status: { type: 'string' },
    why: { type: 'string' },
    nextAction: { type: 'string' },
    measure: { type: 'string' },
    uncertainty: { type: 'string' },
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
          actionPlanId: { type: 'string' },
          actionPlanDeepLink: { type: 'string' },
          isExistingPlanItem: { type: 'boolean' },
        },
        required: ['title', 'target', 'reason', 'metricToMonitor', 'priority', 'effort'],
      },
    },
  },
  required: ['status', 'why', 'directAnswer', 'measured', 'likelyExplanations', 'needsVerification', 'actions'],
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
  return sanitizeCustomerText(
    String(s || '')
      .replace(/\*\*/g, '')
      .replace(/^#{1,6}\s*/gm, '')
      .replace(/`([^`]+)`/g, '$1')
      .trim(),
  );
}

function makeEvidence(input: {
  id: string;
  source_module: DiagnosisSource;
  source_record_id: string;
  workspace_id: string;
  entity_id: string;
  url?: string;
  metric_name: string;
  metric_value: number | string | null;
  unit: string;
  metric_scope: MetricScope;
  date_range: string;
  collected_at?: string | null;
  record_status: EvidenceRecordStatus;
  source_link: string;
  caveat?: string | null;
  displayLabel?: string;
  displayValue?: string;
}): EvidenceRecord {
  const legacyStatus: EvidenceRecord['status'] =
    input.record_status === 'measured' || input.record_status === 'zero_measured'
      ? 'MEASURED'
      : input.record_status === 'stale' || input.record_status === 'partial'
        ? 'STALE'
        : 'UNAVAILABLE';
  const displayValue =
    input.displayValue ??
    (input.metric_value === null ? 'unavailable' : `${input.metric_value}${input.unit ? ` ${input.unit}` : ''}`);
  return {
    id: input.id,
    source: input.source_module,
    entity: input.entity_id,
    url: input.url,
    reportPath: input.source_link.startsWith('/') ? input.source_link : undefined,
    metricLabel: input.displayLabel ?? input.metric_name,
    value: displayValue,
    dateRange: input.date_range,
    collectedAt: input.collected_at ?? null,
    status: legacyStatus,
    source_module: input.source_module,
    source_record_id: input.source_record_id,
    workspace_id: input.workspace_id,
    entity_id: input.entity_id,
    metric_name: input.metric_name,
    metric_value: input.metric_value,
    unit: input.unit,
    metric_scope: input.metric_scope,
    date_range: input.date_range,
    record_status: input.record_status,
    source_link: input.source_link,
    caveat: input.caveat ?? null,
  };
}

function scorePageMatch(
  p: { url: string; statusCode?: number; title?: string | null; h1?: string[]; pageType?: string; wordCount?: number },
  parsed: ParsedQuestion,
): number {
  const path = normalizeUrlPath(p.url);
  let score = 0;
  if (parsed.mentionedPaths.includes(path)) score += 100;
  const pathLower = path.toLowerCase();
  const segments = pathLower.split('/').filter(Boolean);
  const titleLower = (p.title || '').toLowerCase();
  const h1Lower = (p.h1 ?? []).join(' ').toLowerCase();
  for (const kw of parsed.keywords) {
    if (segments.includes(kw)) score += 35;
    else if (pathLower.includes(kw)) score += 20;
    if (titleLower.includes(kw)) score += 12;
    if (h1Lower.includes(kw)) score += 8;
  }
  if (score > 0) {
    const sc = Number(p.statusCode ?? 0);
    if ((sc >= 200 && sc < 300) || sc === 304) score += 5;
    if (p.title && Number(p.wordCount ?? 0) > 0) score += 6;
    if (p.pageType === 'PRODUCT') score += 3;
    // Prefer shallower canonical landing pages (e.g. /app over /app/account)
    score -= Math.min(4, Math.max(0, segments.length - 1));
  }
  return score;
}

function toCrawledPageSummary(
  p: any,
  schemaTypes: string[],
  openIssueTypes: string[],
  hydrated?: {
    title?: string | null;
    metaDescription?: string | null;
    h1?: string[];
    h2?: string[];
    wordCount?: number;
    crawlId?: string;
    finishedAt?: string | null;
  },
  observedSignals?: PageObservedSignals | null,
): CrawledPageSummary {
  const sc = Number(p.statusCode ?? 0);
  const is304 = sc === 304;
  return {
    url: p.url,
    path: normalizeUrlPath(p.url),
    statusCode: sc,
    pageType: String(p.pageType || 'OTHER'),
    title: p.title || hydrated?.title || null,
    metaDescription: (p.metaDescription || hydrated?.metaDescription)
      ? String(p.metaDescription || hydrated?.metaDescription).slice(0, 220)
      : null,
    h1: Array.isArray(p.h1) && p.h1.length > 0 ? p.h1.slice(0, 3).map(String) : (hydrated?.h1 ?? []).slice(0, 3).map(String),
    h2: Array.isArray(p.h2) && p.h2.length > 0 ? p.h2.slice(0, 6).map(String) : (hydrated?.h2 ?? []).slice(0, 6).map(String),
    wordCount: Number(p.wordCount || hydrated?.wordCount || 0),
    canonicalUrl: p.canonicalUrl ?? null,
    robotsMeta: p.robotsMeta ?? null,
    indexability: String(p.indexability || 'UNKNOWN'),
    jsRequired: Boolean(p.jsRequired),
    blockedSuspected: Boolean(p.blockedSuspected),
    schemaTypes,
    openIssueTypes,
    ...(is304
      ? {
          isNotModified304: true,
          contentCarriedFromCrawlId: hydrated?.crawlId ?? null,
          contentCarriedFromDate: hydrated?.finishedAt ?? null,
        }
      : {}),
    ...(observedSignals ? { observedSignals } : {}),
  };
}

export function formatDiagnosisAsText(result: DiagnosisResult): string {
  const c = result.constraints;
  const isPureLookup =
    result.category === 'exact_metrics' ||
    result.category === 'audit_issue_lookup' ||
    result.category === 'ai_metrics_lookup';

  // Crisp 5-part structured format (80–140 words) for standard business diagnoses
  if (!isPureLookup && result.structuredAnswer && result.structuredAnswer.status) {
    const sa = result.structuredAnswer;
    const lines: string[] = [`**Status:** ${stripMarkdown(sa.status)}`];
    if (sa.why && sa.why.trim().length > 0) {
      lines.push(`**Why:** ${stripMarkdown(sa.why)}`);
    }
    if (!c?.noRecommendations && !c?.numbersOnly) {
      const nextAct =
        sa.nextAction?.trim() ||
        (result.actions[0]
          ? `${result.actions[0].title} (${result.actions[0].actionPlanDeepLink || result.actions[0].target})`
          : '');
      if (nextAct) {
        lines.push(`**Next action:** ${stripMarkdown(nextAct)}`);
      }
      const measureText = sa.measure?.trim() || result.actions[0]?.metricToMonitor || '';
      if (measureText) {
        lines.push(`**Measure:** ${stripMarkdown(measureText)}`);
      }
    }
    if (!c?.numbersOnly) {
      const unc = sa.uncertainty?.trim() || result.diagnosis.needsVerification?.[0]?.trim() || '';
      if (unc && !sa.status.toLowerCase().includes(unc.toLowerCase())) {
        lines.push(`**Uncertainty:** ${stripMarkdown(unc)}`);
      }
    }
    return lines.join('\n');
  }

  // Pure factual lookups (exact metrics, audit counts, provider breakdowns) stay ultra-short without boilerplate
  const direct = stripMarkdown(result.directAnswer);
  const directLower = direct.toLowerCase();
  const sections: string[] = [direct];

  const maxBullets = result.category === 'ai_metrics_lookup' ? 5 : 3;
  const bullets = (result.diagnosis.measured ?? [])
    .map(stripMarkdown)
    .filter((m) => m.length > 0 && !directLower.includes(m.toLowerCase()))
    .slice(0, maxBullets);
  if (bullets.length > 0) {
    sections.push(bullets.map((m) => `• ${m}`).join('\n'));
  }

  if (!c?.noRecommendations && !c?.numbersOnly && result.actions.length > 0) {
    const maxAct = c?.maxActions !== null && c?.maxActions !== undefined ? c.maxActions : 1;
    const shownActions = result.actions.slice(0, maxAct);
    if (shownActions.length === 1) {
      const a = shownActions[0];
      const prefix = c?.maxActions === 1 ? 'Priority:' : 'Next step:';
      sections.push(
        `${prefix} ${stripMarkdown(a.title)} (${stripMarkdown(a.actionPlanDeepLink || a.target)}) — ${stripMarkdown(a.reason)} Monitor: ${stripMarkdown(a.metricToMonitor)}`,
      );
    } else if (shownActions.length > 1) {
      sections.push(
        shownActions
          .map(
            (a, i) =>
              `${i + 1}. ${stripMarkdown(a.title)} (${stripMarkdown(a.actionPlanDeepLink || a.target)}) — ${stripMarkdown(a.reason)} Monitor: ${stripMarkdown(a.metricToMonitor)}`,
          )
          .join('\n'),
      );
    }
  }

  if (!c?.numbersOnly) {
    const caveatPool = [...(result.diagnosis.needsVerification ?? []), ...(result.unknowns ?? [])]
      .map(stripMarkdown)
      .filter((u) => u.length > 0 && !directLower.includes(u.toLowerCase()));
    if (caveatPool.length > 0) {
      sections.push(caveatPool[0]);
    }
  }

  return sections.join('\n\n');
}

const KNOWN_AI_PROVIDERS: Array<{ key: string; label: string }> = [
  { key: 'OPENAI', label: 'ChatGPT (OpenAI)' },
  { key: 'GEMINI', label: 'Gemini' },
  { key: 'ANTHROPIC', label: 'Claude (Anthropic)' },
  { key: 'PERPLEXITY', label: 'Perplexity' },
];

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

  parseQuestion(
    question: string,
    defaultRangeDays: 7 | 28 | 90 = 28,
    pageContext?: DiagnosisPageContext | null,
    history?: DiagnosisHistoryTurn[],
  ): ParsedQuestion {
    return parseQuestion(question, defaultRangeDays, pageContext, history);
  }

  async investigate(
    projectId: string,
    question: string,
    options?: {
      rangeDays?: 7 | 28 | 90;
      history?: DiagnosisHistoryTurn[];
      pageContext?: DiagnosisPageContext | null;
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
    const parsed = this.parseQuestion(question, defaultRange, options?.pageContext ?? null, options?.history);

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

    const bundle = await this.gatherBundle(
      projectId,
      project.organizationId,
      canonicalDomain,
      ownWebsite?.id ?? null,
      competitorRows,
      parsed,
    );

    const modelPayload = await this.synthesizeAndValidate(bundle, parsed, options?.history);
    const rawStructured = modelPayload.payload.structured;
    const cleanedStructured: StructuredDiagnosisAnswer | undefined = rawStructured?.status
      ? {
          status: stripMarkdown(rawStructured.status),
          why: stripMarkdown(rawStructured.why || ''),
          nextAction:
            parsed.constraints.noRecommendations || parsed.constraints.numbersOnly
              ? null
              : rawStructured.nextAction
                ? stripMarkdown(rawStructured.nextAction)
                : null,
          measure:
            parsed.constraints.noRecommendations || parsed.constraints.numbersOnly
              ? null
              : rawStructured.measure
                ? stripMarkdown(rawStructured.measure)
                : null,
          uncertainty:
            parsed.constraints.numbersOnly
              ? null
              : rawStructured.uncertainty
                ? stripMarkdown(rawStructured.uncertainty)
                : null,
        }
      : undefined;

    const cleanedPayload: ModelDiagnosisPayload = {
      directAnswer: stripMarkdown(cleanedStructured?.status || modelPayload.payload.directAnswer),
      structured: cleanedStructured,
      measured: modelPayload.payload.measured.map(stripMarkdown).filter(Boolean),
      likelyExplanations: modelPayload.payload.likelyExplanations.map(stripMarkdown).filter(Boolean),
      needsVerification: modelPayload.payload.needsVerification.map(stripMarkdown).filter(Boolean),
      actions: this.normalizeActions(modelPayload.payload.actions, parsed.constraints),
    };
    const claimMap = buildClaimEvidenceMap(cleanedPayload, bundle);

    const pageComparisons: NonNullable<DiagnosisResult['pageComparisons']> = [
      ...(bundle.audit.matchedOwnPages ?? []).slice(0, 4).map((p) => ({
        side: 'own' as const,
        domain: canonicalDomain,
        url: p.url,
        statusCode: p.statusCode,
        wordCount: p.wordCount,
        crawlDate: p.observedSignals?.htmlCrawlDate || p.contentCarriedFromDate?.slice(0, 10) || bundle.audit.finishedAt?.slice(0, 10) || null,
        deliveryWindows: p.observedSignals?.deliveryWindows ?? [],
        hasConflictingDeliveryTimes: Boolean(p.observedSignals?.hasConflictingDeliveryTimes),
        availabilitySignals: p.observedSignals?.availabilitySignals ?? [],
        showsOutOfStock: Boolean(p.observedSignals?.showsOutOfStock),
        prices: p.observedSignals?.prices ?? [],
        packagingSignals: p.observedSignals?.packagingSignals ?? [],
      })),
      ...(bundle.competitors.competitors ?? []).flatMap((comp) =>
        (comp.matchedPages ?? []).slice(0, 2).map((p) => ({
          side: 'competitor' as const,
          domain: comp.domain,
          url: p.url,
          statusCode: p.statusCode,
          wordCount: p.wordCount,
          crawlDate: p.observedSignals?.htmlCrawlDate || comp.finishedAt?.slice(0, 10) || null,
          deliveryWindows: p.observedSignals?.deliveryWindows ?? [],
          hasConflictingDeliveryTimes: Boolean(p.observedSignals?.hasConflictingDeliveryTimes),
          availabilitySignals: p.observedSignals?.availabilitySignals ?? [],
          showsOutOfStock: Boolean(p.observedSignals?.showsOutOfStock),
          prices: p.observedSignals?.prices ?? [],
          packagingSignals: p.observedSignals?.packagingSignals ?? [],
        })),
      ),
    ];

    const result: DiagnosisResult = {
      id: `diag-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      projectId,
      domain: canonicalDomain,
      question,
      category: parsed.category,
      rangeDays: parsed.rangeDays,
      scope: parsed.scope,
      constraints: parsed.constraints,
      directAnswer: cleanedPayload.directAnswer,
      structuredAnswer: cleanedStructured,
      sourceStatuses: bundle.sourceStatuses,
      investigationSteps: bundle.investigationSteps,
      evidence: bundle.evidence,
      claimMap,
      diagnosis: {
        measured: cleanedPayload.measured,
        likelyExplanations: cleanedPayload.likelyExplanations,
        needsVerification: cleanedPayload.needsVerification,
      },
      actions: cleanedPayload.actions,
      unknowns: bundle.unknowns.map(sanitizeCustomerText),
      matchedAiResponses: (bundle.aiVisibility.matchedPrompts ?? []).slice(0, 4),
      matchedActionPlanItems: (bundle.actionPlan.matchedItems ?? []).slice(0, 4),
      rejectedActionPlanItems: (bundle.actionPlan.rejectedNearbyItems ?? []).slice(0, 2),
      pageComparisons: pageComparisons.length > 0 ? pageComparisons : undefined,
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

  private normalizeActions(raw: DiagnosisAction[] | undefined, constraints: AnswerConstraints): DiagnosisAction[] {
    if (constraints.noRecommendations || constraints.numbersOnly) return [];
    if (!Array.isArray(raw)) return [];
    const limit = constraints.maxActions !== null ? Math.max(0, constraints.maxActions) : 2;
    if (limit === 0) return [];
    const allowedPrio = new Set(['HIGH', 'MEDIUM', 'LOW']);
    return raw
      .filter((a) => a && typeof a.title === 'string' && a.title.trim().length > 0)
      .slice(0, limit)
      .map((a) => ({
        title: stripMarkdown(a.title),
        target: stripMarkdown(a.target || 'Workspace'),
        reason: stripMarkdown(a.reason || 'Based on measured workspace data.'),
        metricToMonitor: stripMarkdown(a.metricToMonitor || 'Relevant KPI over next 28 days'),
        priority: (allowedPrio.has(a.priority) ? a.priority : 'MEDIUM') as 'HIGH' | 'MEDIUM' | 'LOW',
        effort: (allowedPrio.has(a.effort) ? a.effort : 'MEDIUM') as 'LOW' | 'MEDIUM' | 'HIGH',
        reportPath: a.actionPlanDeepLink || a.reportPath,
        ...(a.actionPlanId ? { actionPlanId: a.actionPlanId } : {}),
        ...(a.actionPlanDeepLink ? { actionPlanDeepLink: a.actionPlanDeepLink } : {}),
        ...(typeof a.isExistingPlanItem === 'boolean' ? { isExistingPlanItem: a.isExistingPlanItem } : {}),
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
    const qCompact = qLower.replace(/[\s-]+/g, '');
    const rangeDays = parsed.rangeDays;
    const ga4Range = `${rangeDays}d` as Ga4Range;
    const investigationSteps: string[] = [
      `Classified question as "${parsed.category.replace(/_/g, ' ')}" for ${domain} (window: last ${rangeDays} days).`,
    ];
    if (parsed.pageContext?.currentRoute) {
      investigationSteps.push(
        `Resolved dashboard context: route ${parsed.pageContext.currentRoute}${parsed.pageContext.activePageUrl ? `, active URL ${parsed.pageContext.activePageUrl}` : ''}.`,
      );
    }
    const evidence: EvidenceRecord[] = [];
    const unknowns: string[] = [];

    const isExactOnly = parsed.category === 'exact_metrics';
    const isAuditIssueOnly = parsed.category === 'audit_issue_lookup';
    const isAiMetricsOnly = parsed.category === 'ai_metrics_lookup';
    const isFocusedLookup = isExactOnly || isAuditIssueOnly || isAiMetricsOnly;
    const isPureConversion = parsed.category === 'conversion' && !parsed.isBroadDiagnosis && !parsed.scope?.asksGa4VsAiComparison;

    const mentionsTrackedComp = competitorRows.some((c) => {
      const label = (c.label || '').toLowerCase();
      const labelCompact = label.replace(/[\s-]+/g, '');
      const dom = normalizeDomain(c.domain);
      const domStem = dom.split('.')[0] || '';
      return (
        (label.length >= 3 && qLower.includes(label)) ||
        (labelCompact.length >= 4 && qCompact.includes(labelCompact)) ||
        (dom.length >= 3 && qLower.includes(dom)) ||
        (domStem.length >= 4 && qCompact.includes(domStem))
      );
    });
    const asksAboutInventory =
      /missing (a )?(product |service |location )?page|do (i|we) have|create a new .* page|improve the existing|page inventory|which products|which services|what pages/.test(
        qLower,
      );

    const needsGsc =
      !isAuditIssueOnly &&
      !isAiMetricsOnly &&
      (parsed.isBroadDiagnosis ||
        isExactOnly ||
        asksAboutInventory ||
        parsed.categories.some((c) =>
          ['search_visibility', 'competitor', 'ai_visibility', 'change_investigation', 'business_opportunity', 'general'].includes(c),
        ) ||
        parsed.mentionedPaths.length > 0);
    const needsGa4 =
      !isAuditIssueOnly &&
      !isAiMetricsOnly &&
      (parsed.isBroadDiagnosis ||
        isExactOnly ||
        asksAboutInventory ||
        Boolean(parsed.scope?.asksGa4VsAiComparison) ||
        parsed.categories.some((c) =>
          ['conversion', 'change_investigation', 'business_opportunity', 'general'].includes(c),
        ) ||
        parsed.mentionedPaths.length > 0);
    const needsAudit =
      isAuditIssueOnly ||
      (!isExactOnly &&
        !isAiMetricsOnly &&
        !isPureConversion &&
        (parsed.isBroadDiagnosis ||
          parsed.categories.some((c) =>
            [
              'website_audit',
              'ai_visibility',
              'business_opportunity',
              'search_visibility',
              'competitor',
              'change_investigation',
              'action_plan',
            ].includes(c),
          ) ||
          mentionsTrackedComp ||
          asksAboutInventory ||
          parsed.mentionedPaths.length > 0 ||
          /audit|technical|health|issue|tag|title|meta|h1|js|javascript|schema|crawl|index/.test(qLower)));
    const needsCompetitors =
      !isFocusedLookup &&
      (parsed.isBroadDiagnosis ||
        parsed.categories.includes('competitor') ||
        parsed.categories.includes('ai_visibility') ||
        mentionsTrackedComp ||
        asksAboutInventory);
    const needsAi =
      isAiMetricsOnly ||
      (!isExactOnly &&
        !isAuditIssueOnly &&
        !isPureConversion &&
        (parsed.isBroadDiagnosis ||
          parsed.categories.includes('ai_visibility') ||
          parsed.categories.includes('competitor')));
    const needsBacklinks =
      !isFocusedLookup &&
      (parsed.isBroadDiagnosis ||
        parsed.categories.includes('backlinks') ||
        (parsed.categories.includes('competitor') && /authority|\bda\b|\bdr\b|link/.test(qLower)));
    const needsLocalSeo =
      !isFocusedLookup && (parsed.isBroadDiagnosis || parsed.categories.includes('local_seo'));
    // Always retrieve live Action Plan items (GrowthOpportunity + SavedPlan) for actionable diagnoses
    const needsActionPlan =
      !isFocusedLookup &&
      !parsed.constraints.noRecommendations &&
      !parsed.constraints.numbersOnly;

    const [googleSnapshot, businessCtx] = await Promise.all([
      needsGsc || needsGa4
        ? this.googleState.getProjectSnapshot(projectId).catch((err) => {
            this.logger.warn(`GoogleIntegrationStateService failed for ${projectId}: ${err?.message}`);
            return null;
          })
        : Promise.resolve(null),
      !isFocusedLookup
        ? (this.reportContext?.buildForProject(projectId).catch(() => null) ?? Promise.resolve(null))
        : Promise.resolve(null),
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

    // Phase 1: Retrieve search, analytics, AI visibility, competitors, backlinks, and local SEO
    const [gsc, ga4, competitors, aiVisibility, backlinks, localSeo] = await Promise.all([
      this.fetchGsc(projectId, rangeDays, googleSnapshot?.searchConsole ?? null, parsed, needsGsc, !isExactOnly),
      this.fetchGa4(projectId, ga4Range, googleSnapshot?.analytics ?? null, parsed, needsGa4),
      this.fetchCompetitors(projectId, competitorRows, parsed, needsCompetitors),
      this.fetchAiVisibility(projectId, domain, businessProfile?.businessName ?? null, parsed, needsAi),
      this.fetchBacklinks(projectId, needsBacklinks),
      this.fetchLocalSeo(projectId, needsLocalSeo),
    ]);

    // Phase 2: Feed exact AI-cited own URLs and matched GSC page URLs into Website Audit (HTML signal hydration)
    // and Action Plan (GrowthOpportunity relevance & product-conflict ranking).
    const aiCitedOwnUrls = (aiVisibility.matchedPrompts ?? []).flatMap((mp) => mp.ownCitedUrls);
    const gscMatchedUrls = (gsc.matchedPages ?? []).map((mp) => mp.url);
    const extraTargetUrls = [...new Set([...aiCitedOwnUrls, ...gscMatchedUrls])].slice(0, 8);
    const topMatchedAiCited = Boolean((aiVisibility.matchedPrompts ?? []).some((mp) => mp.cited));

    const audit = await this.fetchAudit(websiteId, domain, parsed, needsAudit, extraTargetUrls);
    const allMatchedOwnPaths = [
      ...new Set([
        ...parsed.mentionedPaths,
        ...extraTargetUrls.map(normalizeUrlPath),
        ...(audit.matchedOwnPages ?? []).map((p) => p.path),
      ]),
    ];
    const actionPlan = await this.fetchActionPlan(
      projectId,
      parsed,
      needsActionPlan,
      allMatchedOwnPaths,
      topMatchedAiCited,
    );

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

    // --- Typed evidence emission ---
    if (needsGsc) {
      investigationSteps.push(
        `Checked Google Search Console: ${gsc.status.state}${gsc.propertyId ? ` (${gsc.propertyId})` : ''}${gsc.dateRange ? `, ${gsc.dateRange}` : ''}.`,
      );
      const gscDate = gsc.dateRange || `Last ${rangeDays} days`;
      if (gsc.summary) {
        evidence.push(
          makeEvidence({
            id: 'ev-gsc-summary',
            source_module: 'GSC',
            source_record_id: `gsc:total:${gsc.propertyId || domain}:${gscDate}`,
            workspace_id: projectId,
            entity_id: gsc.propertyId || domain,
            metric_name: 'search_console_site_totals',
            metric_value: gsc.summary.clicks,
            unit: 'clicks',
            metric_scope: 'site',
            date_range: gscDate,
            collected_at: gsc.status.collectedAt,
            record_status: gsc.summary.clicks === 0 && gsc.summary.impressions === 0 ? 'zero_measured' : 'measured',
            source_link: '/organic-search',
            displayLabel: `GSC Site Totals (${rangeDays}d)`,
            displayValue: `${gsc.summary.clicks.toLocaleString('en-US')} clicks · ${gsc.summary.impressions.toLocaleString('en-US')} impressions · ${gsc.summary.ctrPct}% CTR · pos ${gsc.summary.position}`,
            caveat: 'Site-level GSC totals; clicks are not GA4 sessions.',
          }),
        );
      }
      for (const mp of gsc.matchedPages) {
        investigationSteps.push(
          `Matched GSC page ${mp.path}: ${mp.clicks} clicks, ${mp.impressions} impressions, avg pos ${mp.position} (${gscDate}).`,
        );
        evidence.push(
          makeEvidence({
            id: `ev-gsc-page-${mp.path}`,
            source_module: 'GSC',
            source_record_id: `gsc:page:${gsc.propertyId || domain}:${mp.url}:${gscDate}`,
            workspace_id: projectId,
            entity_id: mp.url,
            url: mp.url,
            metric_name: 'gsc_page_impressions_and_clicks',
            metric_value: mp.impressions,
            unit: 'impressions',
            metric_scope: 'page',
            date_range: gscDate,
            collected_at: gsc.status.collectedAt,
            record_status: mp.clicks === 0 && mp.impressions === 0 ? 'zero_measured' : 'measured',
            source_link: '/organic-search',
            displayLabel: `GSC Page (${mp.path})`,
            displayValue: `${mp.clicks} clicks · ${mp.impressions} impressions · ${mp.ctrPct}% CTR · pos ${mp.position}`,
            caveat: 'Page-level aggregate across all queries (including anonymized queries); not impressions for one exact query.',
          }),
        );
        for (const q of mp.queries.slice(0, 5)) {
          evidence.push(
            makeEvidence({
              id: `ev-gsc-pq-${mp.path}-${q.query}`,
              source_module: 'GSC',
              source_record_id: `gsc:query_page:${mp.url}:${q.query}:${gscDate}`,
              workspace_id: projectId,
              entity_id: `${mp.path} ← "${q.query}"`,
              url: mp.url,
              metric_name: 'gsc_query_page_impressions_and_clicks',
              metric_value: q.impressions,
              unit: 'impressions',
              metric_scope: 'query+page',
              date_range: gscDate,
              collected_at: gsc.status.collectedAt,
              record_status: 'measured',
              source_link: '/organic-search',
              displayLabel: `Query + Page (${mp.path})`,
              displayValue: `${q.clicks} clicks · ${q.impressions} impr · pos ${q.position}`,
            }),
          );
        }
      }
      for (const mq of gsc.matchedQueries.slice(0, 4)) {
        evidence.push(
          makeEvidence({
            id: `ev-gsc-q-${mq.query}`,
            source_module: 'GSC',
            source_record_id: `gsc:query:${mq.query}:${gscDate}`,
            workspace_id: projectId,
            entity_id: mq.query,
            metric_name: 'gsc_query_impressions_and_clicks',
            metric_value: mq.impressions,
            unit: 'impressions',
            metric_scope: 'query',
            date_range: gscDate,
            record_status: 'measured',
            source_link: '/organic-search',
            displayLabel: `GSC Query ("${mq.query}")`,
            displayValue: `${mq.clicks} clicks · ${mq.impressions} impr · pos ${mq.position}`,
          }),
        );
      }
      for (const insp of gsc.indexInspections.slice(0, 3)) {
        evidence.push(
          makeEvidence({
            id: `ev-gsc-insp-${insp.path}`,
            source_module: 'GSC',
            source_record_id: insp.id || `gsc:inspect:${insp.url}:${insp.inspectedAt.slice(0, 10)}`,
            workspace_id: projectId,
            entity_id: insp.url,
            url: insp.url,
            metric_name: 'url_index_inspection',
            metric_value: insp.error ? 'error' : insp.verdict || 'UNKNOWN',
            unit: '',
            metric_scope: 'page',
            date_range: `Inspected ${insp.inspectedAt.slice(0, 10)}`,
            collected_at: insp.inspectedAt,
            record_status: insp.error ? 'retrieval_failed' : 'measured',
            source_link: '/organic-search',
            displayLabel: `URL Inspection (${insp.path})`,
            displayValue: insp.error ? `Error: ${insp.error}` : `${insp.verdict || 'UNKNOWN'} — ${insp.coverageState || 'no coverage state'}`,
          }),
        );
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
      const ga4Date = ga4.dateRange || `Last ${rangeDays} days`;
      if (ga4.totals) {
        const keLabel =
          ga4.totals.keyEvents === null ? 'key events not measured' : `${ga4.totals.keyEvents} displayed key events`;
        evidence.push(
          makeEvidence({
            id: 'ev-ga4-totals',
            source_module: 'GA4',
            source_record_id: `ga4:totals:${ga4.propertyId || domain}:${ga4Date}`,
            workspace_id: projectId,
            entity_id: ga4.propertyName || domain,
            metric_name: 'ga4_sessions',
            metric_value: ga4.totals.sessions,
            unit: 'sessions',
            metric_scope: 'site',
            date_range: ga4Date,
            collected_at: ga4.syncedAt,
            record_status: ga4.totals.sessions === 0 ? 'zero_measured' : 'measured',
            source_link: '/traffic',
            displayLabel: `GA4 Totals (${rangeDays}d)`,
            displayValue: `${ga4.totals.sessions.toLocaleString('en-US')} sessions · ${ga4.totals.activeUsers.toLocaleString('en-US')} users · ${ga4.totals.engagementRatePct}% eng · ${keLabel}`,
            caveat:
              ga4.keyEventsConfigState === 'ZERO_OR_UNCONFIGURED_UNKNOWN'
                ? '0 displayed key events does not prove whether conversion events are unconfigured or zero occurred.'
                : null,
          }),
        );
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
        evidence.push(
          makeEvidence({
            id: `ev-ga4-lp-${lp.page}`,
            source_module: 'GA4',
            source_record_id: `ga4:landing_page:${lp.page}:${ga4Date}`,
            workspace_id: projectId,
            entity_id: lp.page,
            metric_name: 'ga4_landing_page_sessions',
            metric_value: lp.sessions,
            unit: 'sessions',
            metric_scope: 'page',
            date_range: ga4Date,
            collected_at: ga4.syncedAt,
            record_status: lp.sessions === 0 ? 'zero_measured' : 'measured',
            source_link: '/traffic',
            displayLabel: `GA4 Landing Page (${lp.page})`,
            displayValue: `${lp.sessions} sessions · ${keLabel} · ${lp.engagementRatePct}% eng`,
          }),
        );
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
        `Checked Website Audit: ${audit.status.state}${audit.healthScore != null ? ` (score ${audit.healthScore}/100, ${audit.pagesCrawled}/${audit.pagesDiscovered} crawled, ${audit.readablePages} HTTP 200, ${audit.notModifiedPages} HTTP 304)` : ''}.`,
      );
      const crawlDate = audit.finishedAt ? `Crawled ${audit.finishedAt.slice(0, 10)}` : 'Latest crawl';
      if (audit.crawlId) {
        evidence.push(
          makeEvidence({
            id: 'ev-audit-health',
            source_module: 'WEBSITE_AUDIT',
            source_record_id: `crawl:${audit.crawlId}`,
            workspace_id: projectId,
            entity_id: domain,
            metric_name: 'audit_health_and_coverage',
            metric_value: audit.healthScore,
            unit: 'score',
            metric_scope: 'site',
            date_range: crawlDate,
            collected_at: audit.finishedAt,
            record_status: 'measured',
            source_link: '/website',
            displayLabel: 'Website Audit Coverage',
            displayValue: `${audit.healthScore ?? '—'}/100 · ${audit.pagesCrawled}/${audit.pagesDiscovered} crawled (${audit.readablePages} HTTP 200, ${audit.notModifiedPages} HTTP 304, ${audit.redirectPages} redirect, ${audit.errorOrBlockedPages} error/blocked)`,
            caveat: 'Crawled pages are not necessarily indexed by Google. HTTP 304 means Not Modified since a prior crawl, not a redirect.',
          }),
        );
      }
      if (audit.matchedIssueGroup) {
        const g = audit.matchedIssueGroup;
        evidence.push(
          makeEvidence({
            id: `ev-audit-issue-${g.issueType}`,
            source_module: 'WEBSITE_AUDIT',
            source_record_id: `issue_group:${audit.crawlId}:${g.issueType}`,
            workspace_id: projectId,
            entity_id: g.displayTitle,
            metric_name: 'issue_affected_pages_and_occurrences',
            metric_value: g.uniqueAffectedPageCount,
            unit: 'pages',
            metric_scope: 'issue_type',
            date_range: crawlDate,
            collected_at: audit.finishedAt,
            record_status: g.occurrenceCount === 0 ? 'zero_measured' : 'measured',
            source_link: '/website',
            displayLabel: `${g.displayTitle} (${g.priorityLabel})`,
            displayValue: `${g.uniqueAffectedPageCount} unique pages · ${g.occurrenceCount} occurrences · breakdown: ${Object.entries(g.severityBreakdown).map(([k, v]) => `${v} ${k}`).join(', ')}`,
            caveat: `UI group badge shows highest severity (${g.priorityLabel}). Sample issue IDs: ${g.sampleIssues.slice(0, 4).map((s) => `${s.id.slice(0, 8)} (${s.severity})`).join(', ')}.`,
          }),
        );
      }
      for (const mp of audit.matchedOwnPages.slice(0, 4)) {
        evidence.push(
          makeEvidence({
            id: `ev-audit-page-${mp.path}`,
            source_module: 'WEBSITE_AUDIT',
            source_record_id: `page:${audit.crawlId}:${mp.url}`,
            workspace_id: projectId,
            entity_id: mp.url,
            url: mp.url,
            metric_name: 'crawled_page_summary',
            metric_value: mp.wordCount,
            unit: 'words',
            metric_scope: 'page',
            date_range: crawlDate,
            collected_at: audit.finishedAt,
            record_status: mp.isNotModified304 && !mp.contentCarriedFromCrawlId ? 'partial' : 'measured',
            source_link: '/website',
            displayLabel: `Own Page (${mp.path})`,
            displayValue: `HTTP ${mp.statusCode}${mp.isNotModified304 ? ' Not Modified' : ''} · ${mp.pageType} · ${mp.wordCount} words · schema: ${mp.schemaTypes.join(', ') || 'none'}`,
            caveat: mp.contentCarriedFromDate
              ? `Latest crawl returned HTTP 304 Not Modified; title/word count carried from prior HTTP 200 crawl on ${mp.contentCarriedFromDate.slice(0, 10)}.`
              : mp.isNotModified304
                ? 'Latest crawl returned HTTP 304 Not Modified; body was not re-downloaded.'
                : null,
          }),
        );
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
        const compDate = c.finishedAt ? `Crawled ${c.finishedAt.slice(0, 10)}` : 'Not yet crawled';
        const diag = c.crawlDiagnostics ?? null;
        const isUnavailable = c.readablePages === 0 || diag?.comparisonState === 'UNAVAILABLE';
        const displayValue = isUnavailable
          ? `0 readable pages (${diag?.counts.attempted ?? c.pagesCrawled} attempted, ${diag?.counts.blocked ?? c.blockedOrErrorPages} blocked, ${diag?.counts.failed ?? 0} failed${diag?.counts.robotsDisallowed ? `, ${diag.counts.robotsDisallowed} robots.txt` : ''}) — ${diag?.failureSummary || diag?.comparisonUnavailableReason || 'comparison unavailable'}`
          : `${c.pagesCrawled}/${c.pagesDiscovered} crawled (${c.readablePages} readable, ${c.blockedOrErrorPages} blocked/error)${c.healthScore != null ? ` · score ${c.healthScore}/100` : ''}${c.partial ? ' (partial)' : ''}${diag?.usingHistoricalData ? ' (older verified crawl)' : ''}`;
        evidence.push(
          makeEvidence({
            id: `ev-comp-${c.domain}`,
            source_module: 'COMPETITOR',
            source_record_id: c.crawlId ? `comp_crawl:${c.crawlId}` : `comp:${c.domain}`,
            workspace_id: projectId,
            entity_id: c.domain,
            metric_name: 'competitor_crawl_coverage',
            metric_value: c.readablePages,
            unit: 'readable pages',
            metric_scope: 'site',
            date_range: compDate,
            collected_at: c.finishedAt,
            record_status: isUnavailable ? 'unavailable' : c.partial ? 'partial' : 'measured',
            source_link: '/competitor-intelligence',
            displayLabel: `Competitor (${c.label || c.domain})`,
            displayValue,
            caveat: isUnavailable
              ? `Direct page comparison with ${c.domain} is unavailable until readable pages are retrieved.`
              : 'A competitor crawl does not prove it ranks for a specific Google query.',
          }),
        );
        for (const mp of c.matchedPages.slice(0, 3)) {
          evidence.push(
            makeEvidence({
              id: `ev-comp-page-${c.domain}-${mp.path}`,
              source_module: 'COMPETITOR',
              source_record_id: `comp_page:${c.crawlId || c.domain}:${mp.url}`,
              workspace_id: projectId,
              entity_id: mp.url,
              url: mp.url,
              metric_name: 'competitor_page_summary',
              metric_value: mp.wordCount,
              unit: 'words',
              metric_scope: 'competitor_page',
              date_range: compDate,
              collected_at: c.finishedAt,
              record_status: 'measured',
              source_link: '/competitor-intelligence',
              displayLabel: `Rival Page (${c.domain}${mp.path})`,
              displayValue: `HTTP ${mp.statusCode} · ${mp.wordCount} words · schema: ${mp.schemaTypes.join(', ') || 'none'}`,
            }),
          );
        }
        if (isUnavailable) {
          unknowns.push(
            `Direct page comparison with ${c.domain} is unavailable (0 readable pages: ${diag?.failureSummary || diag?.comparisonUnavailableReason || 'no readable pages crawled'}).`,
          );
        } else if (diag?.usingHistoricalData && diag.historicalDataNote) {
          unknowns.push(diag.historicalDataNote);
        } else if (c.partial || c.blockedOrErrorPages > 0) {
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
        `Checked AI Visibility: ${aiVisibility.measuredResponses} measured responses (${aiVisibility.brandMentions} mentions, ${aiVisibility.domainCitedResponses} domain-cited, ${aiVisibility.explicitRecommendations} recommended).`,
      );
      if (aiVisibility.scanId && aiVisibility.measuredResponses > 0) {
        const scanDate = aiVisibility.scanDate ? `Scan ${aiVisibility.scanDate.slice(0, 10)}` : 'Latest scan';
        evidence.push(
          makeEvidence({
            id: 'ev-ai-vis',
            source_module: 'AI_VISIBILITY',
            source_record_id: `ai_scan:${aiVisibility.scanId}`,
            workspace_id: projectId,
            entity_id: domain,
            metric_name: 'ai_visibility_scan_summary',
            metric_value: aiVisibility.brandMentions,
            unit: 'mentions',
            metric_scope: 'scan',
            date_range: scanDate,
            collected_at: aiVisibility.scanDate,
            record_status: aiVisibility.scanStatus === 'PARTIAL' ? 'partial' : 'measured',
            source_link: '/ai-visibility',
            displayLabel: 'AI Visibility Scan (sample)',
            displayValue: `${aiVisibility.brandMentions}/${aiVisibility.measuredResponses} brand mentions · ${aiVisibility.domainCitedResponses}/${aiVisibility.measuredResponses} domain-cited (${aiVisibility.totalOwnCitationLinks} links) · ${aiVisibility.explicitRecommendations}/${aiVisibility.measuredResponses} recommended`,
            caveat: 'Dated sample scan — not overall AI market visibility.',
          }),
        );
        for (const mp of (aiVisibility.matchedPrompts ?? []).slice(0, 3)) {
          const outcomeTag = mp.recommended
            ? 'CITED + MENTIONED + RECOMMENDED'
            : mp.cited && mp.mentioned
              ? 'CITED + MENTIONED (not recommended)'
              : mp.cited
                ? 'CITED only (not mentioned in narrative, not recommended)'
                : mp.mentioned
                  ? 'MENTIONED only (not cited, not recommended)'
                  : 'NOT CITED / NOT MENTIONED / NOT RECOMMENDED';
          evidence.push(
            makeEvidence({
              id: `ev-ai-prompt-${mp.id}`,
              source_module: 'AI_VISIBILITY',
              source_record_id: `ai_response:${mp.id}`,
              workspace_id: projectId,
              entity_id: `${mp.provider}: "${mp.prompt}"`,
              url: mp.ownCitedUrls[0],
              metric_name: 'ai_saved_prompt_outcome',
              metric_value: outcomeTag,
              unit: '',
              metric_scope: 'ai_prompt',
              date_range: scanDate,
              collected_at: mp.scanDate || aiVisibility.scanDate,
              record_status: mp.cited || mp.mentioned ? 'measured' : 'zero_measured',
              source_link: '/ai-visibility',
              displayLabel: `Saved AI Answer (${mp.provider})`,
              displayValue: `${outcomeTag}${mp.competitorsInAnswer.length > 0 ? ` · rivals: ${mp.competitorsInAnswer.slice(0, 3).join(', ')}` : ''}`,
              caveat:
                mp.storedAnalysisBrandMentioned !== mp.mentioned
                  ? 'Stored mention flag included the Sources URL; the answer narrative itself did not name the brand.'
                  : 'Dated prompt sample; does not represent every live AI search.',
            }),
          );
        }
        for (const p of aiVisibility.byProvider) {
          evidence.push(
            makeEvidence({
              id: `ev-ai-prov-${p.provider}`,
              source_module: 'AI_VISIBILITY',
              source_record_id: `ai_provider:${aiVisibility.scanId}:${p.provider}`,
              workspace_id: projectId,
              entity_id: `${p.provider}${p.model ? ` (${p.model})` : ''}`,
              metric_name: 'ai_provider_breakdown',
              metric_value: p.brandMentions,
              unit: 'mentions',
              metric_scope: 'ai_provider',
              date_range: scanDate,
              collected_at: aiVisibility.scanDate,
              record_status: p.brandMentions === 0 && p.domainCitedResponses === 0 ? 'zero_measured' : 'measured',
              source_link: '/ai-visibility',
              displayLabel: `AI Provider (${p.provider})`,
              displayValue: `${p.brandMentions}/${p.measuredResponses} mentions · ${p.domainCitedResponses}/${p.measuredResponses} domain-cited (${p.totalOwnCitationLinks} links) · ${p.explicitRecommendations}/${p.measuredResponses} recommended`,
            }),
          );
        }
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
        evidence.push(
          makeEvidence({
            id: 'ev-bl-own',
            source_module: 'BACKLINKS',
            source_record_id: s.id || `backlink_snapshot:${s.domain}:${s.checkedAt.slice(0, 10)}`,
            workspace_id: projectId,
            entity_id: s.domain,
            metric_name: 'backlink_profile_summary',
            metric_value: s.referringDomains,
            unit: 'referring domains',
            metric_scope: 'site',
            date_range: `Checked ${s.checkedAt.slice(0, 10)}`,
            collected_at: s.checkedAt,
            record_status: s.error ? 'retrieval_failed' : 'measured',
            source_link: '/backlinks',
            displayLabel: `Backlinks (${s.provider})`,
            displayValue: `${s.backlinks} backlinks · ${s.referringDomains} referring domains · rank ${s.rank} · ${backlinks.verifiedBacklinksCount} verified`,
          }),
        );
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
        evidence.push(
          makeEvidence({
            id: 'ev-local-summary',
            source_module: 'LOCAL_SEO',
            source_record_id: `local_seo:${projectId}`,
            workspace_id: projectId,
            entity_id: domain,
            metric_name: 'local_listings_count',
            metric_value: localSeo.gbpProfiles.length + localSeo.locations.length,
            unit: 'listings',
            metric_scope: 'workspace',
            date_range: 'Latest stored',
            record_status: 'measured',
            source_link: '/local-seo',
            displayLabel: 'Local & Maps Listings',
            displayValue: `${localSeo.gbpProfiles.length} GBP profile(s) · ${localSeo.locations.length} local location(s)`,
          }),
        );
      }
      if (localSeo.status.state === 'ERROR') {
        unknowns.push(`Local & Maps SEO retrieval failed: ${localSeo.status.note || 'read error'}.`);
      } else if (!localSeo.gbpConnected && localSeo.locations.length === 0) {
        unknowns.push(
          localSeo.listingIntegrationConfigured
            ? 'No Google Business Profile or Maps listing is connected for this workspace.'
            : 'Google Maps listing integration is not configured or connected for this workspace.',
        );
      }
    }

    if (needsActionPlan) {
      const matchedItems = actionPlan.matchedItems ?? [];
      investigationSteps.push(
        `Checked Action Plan: ${actionPlan.openCount} open GrowthOpportunity item(s), ${actionPlan.stagedCount ?? 0} staged task(s), ${matchedItems.length} relevant match(es) for this question.`,
      );
      for (const item of matchedItems.slice(0, 3)) {
        evidence.push(
          makeEvidence({
            id: `ev-ap-${item.id}`,
            source_module: 'ACTION_PLAN',
            source_record_id: `growth_opportunity:${item.id}`,
            workspace_id: projectId,
            entity_id: item.title,
            url: item.affectedPages[0],
            metric_name: 'action_plan_matching_item',
            metric_value: item.priority,
            unit: '',
            metric_scope: 'workspace',
            date_range: `${item.lifecycle} · ${item.source}`,
            record_status: 'measured',
            source_link: item.deepLink,
            displayLabel: `Action Plan (${item.priority} · ${item.source})`,
            displayValue: item.title,
            caveat: 'Existing Action Plan proposal; verify current metrics before applying.',
          }),
        );
      }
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
                    id: true,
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
                    id: true,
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

      // If user asked a general "why does my page get impressions but few clicks?" question without naming a URL,
      // select the highest-impression low-CTR pages so query+page and matching Action Plan evidence are retrieved.
      if (
        matchedPageMap.size === 0 &&
        parsed.category === 'search_visibility' &&
        /\b(impressions?|clicks?|ctr|snippets?)\b/i.test(parsed.rawQuestion)
      ) {
        const lowCtrCandidates = [...topPages]
          .filter((p) => p.impressions >= 20)
          .sort((a, b) => {
            const aLow = a.ctrPct < 3 ? 1 : 0;
            const bLow = b.ctrPct < 3 ? 1 : 0;
            return bLow - aLow || b.impressions - a.impressions;
          })
          .slice(0, 3);
        for (const p of lowCtrCandidates) {
          matchedPageMap.set(p.path, p);
        }
      }

      const matchedPagesList = [...matchedPageMap.values()]
        .sort((a, b) => b.impressions - a.impressions || b.clicks - a.clicks)
        .slice(0, 6);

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

      const latestInspByPath = new Map<string, any>();
      for (const row of inspectionsRaw ?? []) {
        const p = normalizeUrlPath(row.url);
        if (!latestInspByPath.has(p)) latestInspByPath.set(p, row);
      }
      const allInsp = [...latestInspByPath.entries()].map(([path, r]) => ({
        id: r.id,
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

      const latestSerpByKw = new Map<string, any>();
      for (const row of serpRaw ?? []) {
        const k = String(row.keyword).toLowerCase();
        if (!latestSerpByKw.has(k)) latestSerpByKw.set(k, row);
      }
      const allSerp = [...latestSerpByKw.values()].map((r) => ({
        id: r.id,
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
      const [report, aiReferrals] = await Promise.all([
        this.ga4Reports.read(projectId, range),
        parsed.scope?.asksGa4VsAiComparison && typeof this.ga4Reports.getAiReferrals === 'function'
          ? this.ga4Reports.getAiReferrals(projectId, range).catch(() => null)
          : Promise.resolve(null),
      ]);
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
        aiReferrals: aiReferrals
          ? {
              totalAiSessions: Number(aiReferrals.totalAiSessions ?? 0),
              totalAiUsers: Number(aiReferrals.totalAiUsers ?? 0),
              totalAiConversions: Number(aiReferrals.totalAiConversions ?? 0),
              aiShareOfTotalTrafficPct: Number(aiReferrals.aiShareOfTotalTrafficPct ?? 0),
              byEngine: (aiReferrals.byEngine ?? []).map((e: any) => ({
                key: String(e.key),
                name: String(e.name),
                sessions: Number(e.sessions ?? 0),
                users: Number(e.users ?? 0),
                conversions: Number(e.conversions ?? 0),
                conversionRatePct: e.conversionRatePct ?? null,
              })),
            }
          : null,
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

  /**
   * For URLs that returned HTTP 304 (Not Modified) in the latest crawl, hydrate
   * title/headings/wordCount from the most recent prior HTTP 200 crawl row with content.
   */
  private async hydrateNotModifiedPages(
    websiteId: string,
    latestCrawlId: string,
    urls304: string[],
  ): Promise<
    Map<
      string,
      {
        title: string | null;
        metaDescription: string | null;
        h1: string[];
        h2: string[];
        wordCount: number;
        crawlId: string;
        finishedAt: string | null;
      }
    >
  > {
    const map = new Map();
    if (urls304.length === 0 || typeof this.prisma.page?.findMany !== 'function') return map;
    const rows = await this.prisma.page
      .findMany({
        where: {
          url: { in: urls304.slice(0, 100) },
          statusCode: 200,
          crawlJobId: { not: latestCrawlId },
          crawlJob: { websiteId, status: 'COMPLETED' },
        },
        orderBy: { crawlJob: { finishedAt: 'desc' } },
        select: {
          url: true,
          crawlJobId: true,
          title: true,
          metaDescription: true,
          h1: true,
          h2: true,
          wordCount: true,
          crawlJob: { select: { finishedAt: true } },
        },
        take: 300,
      })
      .catch(() => []);

    for (const r of rows) {
      const existing = map.get(r.url);
      // Prefer the newest row that actually has wordCount > 0 (or fill missing title/wordCount)
      if (!existing) {
        map.set(r.url, {
          title: r.title ?? null,
          metaDescription: r.metaDescription ?? null,
          h1: Array.isArray(r.h1) ? r.h1 : [],
          h2: Array.isArray(r.h2) ? r.h2 : [],
          wordCount: Number(r.wordCount ?? 0),
          crawlId: r.crawlJobId,
          finishedAt: r.crawlJob?.finishedAt instanceof Date ? r.crawlJob.finishedAt.toISOString() : null,
        });
      } else if (existing.wordCount === 0 && Number(r.wordCount ?? 0) > 0) {
        map.set(r.url, {
          ...existing,
          wordCount: Number(r.wordCount),
          title: existing.title || r.title || null,
          metaDescription: existing.metaDescription || r.metaDescription || null,
          crawlId: r.crawlJobId,
          finishedAt: r.crawlJob?.finishedAt instanceof Date ? r.crawlJob.finishedAt.toISOString() : existing.finishedAt,
        });
      }
    }
    return map;
  }

  /**
   * Fetches stored rendered/raw HTML for the small set of matched pages (<=8) and extracts
   * concrete observed page facts (delivery windows, stock/out-of-stock badges, prices, packaging, CTAs).
   * When a page returned HTTP 304 (or has null HTML) in the latest crawl, hydrates HTML from the
   * most recent completed HTTP 200 crawl that stored non-null HTML, tagging the exact crawl date.
   */
  private async fetchPageHtmlSignals(
    websiteId: string,
    latestCrawlDate: string | null,
    matchedRows: Array<{ id: string; url: string; statusCode: number }>,
  ): Promise<Map<string, PageObservedSignals>> {
    const map = new Map<string, PageObservedSignals>();
    if (matchedRows.length === 0 || typeof this.prisma.page?.findMany !== 'function') return map;

    const latestIds = matchedRows.map((r) => r.id).filter(Boolean);
    const latestHtmlRows =
      latestIds.length > 0
        ? await this.prisma.page
            .findMany({
              where: { id: { in: latestIds } },
              select: { id: true, url: true, rawHtml: true, renderedHtml: true },
            })
            .catch(() => [])
        : [];

    const missingHtmlUrls: string[] = [];
    for (const r of matchedRows) {
      const hit = latestHtmlRows.find((h: any) => h.id === r.id);
      const html = hit?.renderedHtml || hit?.rawHtml || null;
      if (html) {
        const sig = extractPageObservedSignals(html, latestCrawlDate ? latestCrawlDate.slice(0, 10) : null);
        if (sig) map.set(r.url, sig);
      } else {
        missingHtmlUrls.push(r.url);
      }
    }

    if (missingHtmlUrls.length > 0) {
      const priorHtmlRows = await this.prisma.page
        .findMany({
          where: {
            url: { in: missingHtmlUrls },
            statusCode: 200,
            OR: [{ renderedHtml: { not: null } }, { rawHtml: { not: null } }],
            crawlJob: { websiteId, status: 'COMPLETED' },
          },
          orderBy: { crawlJob: { finishedAt: 'desc' } },
          select: {
            url: true,
            rawHtml: true,
            renderedHtml: true,
            crawlJob: { select: { finishedAt: true } },
          },
          take: 40,
        })
        .catch(() => []);

      for (const r of priorHtmlRows) {
        if (map.has(r.url)) continue;
        const html = r.renderedHtml || r.rawHtml || null;
        if (!html) continue;
        const dt =
          r.crawlJob?.finishedAt instanceof Date ? r.crawlJob.finishedAt.toISOString().slice(0, 10) : null;
        const sig = extractPageObservedSignals(html, dt);
        if (sig) map.set(r.url, sig);
      }
    }

    return map;
  }

  private async fetchAudit(
    websiteId: string | null,
    domain: string,
    parsed: ParsedQuestion,
    needed: boolean,
    extraTargetUrls: string[] = [],
  ): Promise<InvestigationAuditFacts> {
    const base: InvestigationAuditFacts = {
      status: { source: 'WEBSITE_AUDIT', state: 'NOT_MEASURED' },
      crawlId: null,
      healthScore: null,
      pagesCrawled: 0,
      pagesDiscovered: 0,
      readablePages: 0,
      notModifiedPages: 0,
      redirectPages: 0,
      errorOrBlockedPages: 0,
      totalOpenIssueOccurrences: 0,
      totalOpenIssueTypes: 0,
      pageTypeCounts: {},
      finishedAt: null,
      issueGroups: [],
      matchedIssueGroup: null,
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
          select: { id: true, issueType: true, severity: true, affectedUrl: true },
          take: 1000,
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

      // Group issues by issueType (matching Website Audit UI), tracking occurrences, unique affected URLs, and stored row severities separately.
      const byType = new Map<
        string,
        {
          occurrenceCount: number;
          urlSet: Set<string>;
          severityBreakdown: Record<string, number>;
          highestSeverity: string;
          sampleIssues: Array<{ id: string; url: string; severity: string }>;
          seenSampleSevs: Set<string>;
        }
      >();
      const issuesByPath = new Map<string, string[]>();

      for (const i of issues) {
        const type = String(i.issueType);
        const sev = String(i.severity || 'LOW').toUpperCase();
        const url = i.affectedUrl ? String(i.affectedUrl) : '';
        const cur = byType.get(type) ?? {
          occurrenceCount: 0,
          urlSet: new Set<string>(),
          severityBreakdown: {},
          highestSeverity: sev,
          sampleIssues: [],
          seenSampleSevs: new Set<string>(),
        };
        cur.occurrenceCount += 1;
        cur.severityBreakdown[sev] = (cur.severityBreakdown[sev] ?? 0) + 1;
        if ((SEVERITY_RANK[sev] ?? 9) < (SEVERITY_RANK[cur.highestSeverity] ?? 9)) {
          cur.highestSeverity = sev;
        }
        if (url) {
          cur.urlSet.add(url);
          const p = normalizeUrlPath(url);
          const list = issuesByPath.get(p) ?? [];
          if (!list.includes(type)) list.push(type);
          issuesByPath.set(p, list);
        }
        if (cur.sampleIssues.length < 10 && (!cur.seenSampleSevs.has(sev) || cur.sampleIssues.length < 6)) {
          cur.sampleIssues.push({ id: String(i.id || ''), url, severity: sev });
          cur.seenSampleSevs.add(sev);
        }
        byType.set(type, cur);
      }

      const issueGroups: AuditIssueGroup[] = [...byType.entries()]
        .map(([issueType, g]) => {
          const affectedUrls = [...g.urlSet].sort((a, b) => a.localeCompare(b));
          const highest = (['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'].includes(g.highestSeverity)
            ? g.highestSeverity
            : 'LOW') as AuditIssueGroup['highestSeverity'];
          return {
            issueType,
            displayTitle: plainIssueTitle(issueType),
            occurrenceCount: g.occurrenceCount,
            uniqueAffectedPageCount: affectedUrls.length,
            highestSeverity: highest,
            priorityLabel: SEVERITY_PLAIN_LABELS[highest] || highest,
            severityBreakdown: g.severityBreakdown,
            affectedUrls: affectedUrls.slice(0, 50),
            sampleUrls: affectedUrls.slice(0, 5).map(normalizeUrlPath),
            sampleIssues: g.sampleIssues,
          };
        })
        .sort(
          (a, b) =>
            (SEVERITY_RANK[a.highestSeverity] ?? 9) - (SEVERITY_RANK[b.highestSeverity] ?? 9) ||
            b.occurrenceCount - a.occurrenceCount,
        );

      const reqType = parsed.constraints.requestedIssueType;
      const matchedIssueGroup = reqType ? issueGroups.find((g) => g.issueType === reqType) ?? null : null;
      const topIssueGroups = issueGroups.slice(0, 10).map((g) => ({
        issueType: g.issueType,
        severity: g.highestSeverity,
        count: g.occurrenceCount,
        sampleUrls: g.sampleUrls,
      }));

      let readablePages = 0;
      let notModifiedPages = 0;
      let redirectPages = 0;
      let errorOrBlockedPages = 0;
      const pageTypeCounts: Record<string, number> = {};
      const urls304: string[] = [];

      for (const p of pages) {
        const sc = Number(p.statusCode ?? 0);
        if (p.blockedSuspected || sc >= 400 || sc === 0) errorOrBlockedPages += 1;
        else if (sc === 304) {
          notModifiedPages += 1;
          urls304.push(p.url);
        } else if (sc >= 300) redirectPages += 1;
        else readablePages += 1;
        if (((sc >= 200 && sc < 300) || sc === 304) && !p.blockedSuspected) {
          const pt = String(p.pageType || 'OTHER');
          pageTypeCounts[pt] = (pageTypeCounts[pt] ?? 0) + 1;
        }
      }

      const hydrated304Map =
        parsed.category === 'audit_issue_lookup'
          ? new Map()
          : await this.hydrateNotModifiedPages(websiteId, latestCrawl.id, urls304);

      const enrichedPages = pages.map((p: any) => {
        const hyd = p.statusCode === 304 ? hydrated304Map.get(p.url) : undefined;
        return { raw: p, hyd, mergedTitle: p.title || hyd?.title || null, mergedWordCount: Number(p.wordCount || hyd?.wordCount || 0) };
      });

      const inventory = enrichedPages
        .map(({ raw: p, mergedTitle }) => ({
          path: normalizeUrlPath(p.url),
          url: p.url,
          pageType: String(p.pageType || 'OTHER'),
          statusCode: Number(p.statusCode ?? 0),
          title: mergedTitle ? String(mergedTitle).slice(0, 120) : null,
          ...(Number(p.statusCode) === 304 ? { isNotModified304: true } : {}),
        }))
        .sort((a, b) => a.path.localeCompare(b.path))
        .slice(0, 500);

      const extraTargetPaths = new Set(extraTargetUrls.map(normalizeUrlPath).filter((p) => p !== '/'));
      const scoredOwn = enrichedPages
        .map((ep) => {
          const epPath = normalizeUrlPath(ep.raw.url);
          const baseScore = scorePageMatch(
            {
              url: ep.raw.url,
              statusCode: ep.raw.statusCode,
              title: ep.mergedTitle,
              h1: ep.raw.h1?.length ? ep.raw.h1 : ep.hyd?.h1,
              pageType: ep.raw.pageType,
              wordCount: ep.mergedWordCount,
            },
            parsed,
          );
          // Boost any own URL explicitly cited by the matched AI answer or selected by GSC
          const boost = extraTargetPaths.has(epPath) ? 85 : 0;
          return { ep, score: baseScore + boost };
        })
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, 8);

      const finishedAt = latestCrawl.finishedAt ? latestCrawl.finishedAt.toISOString() : null;
      const [schemaMap, htmlSignalsMap] = await Promise.all([
        this.fetchSchemasForPageIds(scoredOwn.map((x) => x.ep.raw.id).filter(Boolean)),
        parsed.category === 'audit_issue_lookup'
          ? Promise.resolve(new Map<string, PageObservedSignals>())
          : this.fetchPageHtmlSignals(
              websiteId,
              finishedAt,
              scoredOwn.map((x) => ({
                id: x.ep.raw.id,
                url: x.ep.raw.url,
                statusCode: Number(x.ep.raw.statusCode ?? 0),
              })),
            ),
      ]);
      const matchedOwnPages = scoredOwn.map(({ ep }) =>
        toCrawledPageSummary(
          ep.raw,
          schemaMap.get(ep.raw.id) ?? [],
          (issuesByPath.get(normalizeUrlPath(ep.raw.url)) ?? []).slice(0, 8),
          ep.hyd,
          htmlSignalsMap.get(ep.raw.url) ?? null,
        ),
      );

      return {
        status: {
          source: 'WEBSITE_AUDIT',
          state: 'CONNECTED_WITH_DATA',
          dateRange: finishedAt ? `Crawled ${finishedAt.slice(0, 10)}` : domain,
          collectedAt: finishedAt,
          note: 'Crawled pages are not necessarily indexed by Google. HTTP 304 is Not Modified (unchanged since prior crawl).',
        },
        crawlId: latestCrawl.id,
        healthScore: latestCrawl.healthScore,
        pagesCrawled: latestCrawl.pagesCrawled,
        pagesDiscovered: latestCrawl.pagesDiscovered,
        readablePages,
        notModifiedPages,
        redirectPages,
        errorOrBlockedPages,
        totalOpenIssueOccurrences: issues.length,
        totalOpenIssueTypes: issueGroups.length,
        pageTypeCounts,
        finishedAt,
        issueGroups,
        matchedIssueGroup,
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
                  id: true,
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
            const emptyDiag = buildCrawlDiagnosticSummary({
              domain: c.domain,
              jobStatus: null,
              pages: [],
            });
            return {
              domain: c.domain,
              label: c.label,
              crawlId: null,
              crawlStatus: 'NOT_CRAWLED',
              healthScore: null,
              pagesCrawled: 0,
              pagesDiscovered: 0,
              readablePages: 0,
              blockedOrErrorPages: 0,
              pageTypeCounts: {},
              partial: false,
              finishedAt: null,
              crawlDiagnostics: emptyDiag,
              matchedPages: [],
              samplePages: [],
            };
          }

          const jobs: Array<{
            id: string;
            status: string;
            healthScore: number | null;
            pagesCrawled: number;
            pagesDiscovered: number;
            errorMessage?: string | null;
            finishedAt: Date | null;
            createdAt?: Date | null;
          }> =
            typeof this.prisma.crawlJob?.findMany === 'function'
              ? await this.prisma.crawlJob.findMany({
                  where: { websiteId: wid, status: { in: ['COMPLETED', 'FAILED'] } },
                  orderBy: { createdAt: 'desc' },
                  take: 5,
                  select: {
                    id: true,
                    status: true,
                    healthScore: true,
                    pagesCrawled: true,
                    pagesDiscovered: true,
                    errorMessage: true,
                    finishedAt: true,
                    createdAt: true,
                  },
                })
              : await this.prisma.crawlJob
                  .findFirst({
                    where: { websiteId: wid, status: 'COMPLETED' },
                    orderBy: { finishedAt: 'desc' },
                    select: {
                      id: true,
                      status: true,
                      healthScore: true,
                      pagesCrawled: true,
                      pagesDiscovered: true,
                      finishedAt: true,
                    },
                  })
                  .then((j) => (j ? [j] : []));

          if (!jobs.length) {
            const emptyDiag = buildCrawlDiagnosticSummary({
              domain: c.domain,
              jobStatus: null,
              pages: [],
            });
            return {
              domain: c.domain,
              label: c.label,
              crawlId: null,
              crawlStatus: 'NOT_CRAWLED',
              healthScore: null,
              pagesCrawled: 0,
              pagesDiscovered: 0,
              readablePages: 0,
              blockedOrErrorPages: 0,
              pageTypeCounts: {},
              partial: false,
              finishedAt: null,
              crawlDiagnostics: emptyDiag,
              matchedPages: [],
              samplePages: [],
            };
          }

          const loadPagesForJob = async (crawlJobId: string) =>
            this.prisma.page.findMany({
              where: { crawlJobId },
              select: {
                id: true,
                url: true,
                finalUrl: true,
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
                fetchErrorKind: true,
                discoverySource: true,
                contentType: true,
                statusChain: true,
                evidenceJson: true,
                crawledAt: true,
              },
              take: 500,
            });

          const loadRobotsForJob = async (crawlJobId: string) =>
            typeof this.prisma.crawlFrontier?.findMany === 'function'
              ? this.prisma.crawlFrontier
                  .findMany({
                    where: { crawlJobId, OR: [{ reason: 'robots_blocked' }, { robotsAllowed: false }] },
                    select: { url: true, discoverySource: true, reason: true, updatedAt: true },
                    take: 100,
                  })
                  .then((rows) =>
                    rows.map((r) => ({
                      url: r.url,
                      discoverySource: r.discoverySource ?? 'seed',
                      reason: r.reason ?? 'robots_blocked',
                      evidence: r.reason ?? 'Disallowed by robots.txt',
                      timestamp: r.updatedAt,
                    })),
                  )
                  .catch(() => [])
              : [];

          let selectedJob = jobs[0];
          let pages: any[] = [];
          let robotsBlocked: Awaited<ReturnType<typeof loadRobotsForJob>> = [];
          let usingHistoricalData = false;
          let latestRefreshFailure: {
            at: string | null;
            category: CrawlDiagnosticSummary['primaryFailureCategory'];
            summary: string | null;
          } | null = null;

          for (let i = 0; i < jobs.length; i++) {
            const candidate = jobs[i];
            const [candPages, candRobots] = await Promise.all([
              loadPagesForJob(candidate.id),
              loadRobotsForJob(candidate.id),
            ]);
            const candReadable = candPages.filter((p) => {
              const sc = Number(p.statusCode ?? 0);
              return !p.blockedSuspected && ((sc >= 200 && sc < 300) || sc === 304);
            }).length;

            if (candidate.status === 'COMPLETED' && candReadable > 0) {
              selectedJob = candidate;
              pages = candPages;
              robotsBlocked = candRobots;
              usingHistoricalData = i > 0;
              break;
            }
            if (i === 0) {
              selectedJob = candidate;
              pages = candPages;
              robotsBlocked = candRobots;
              const failDiag = buildCrawlDiagnosticSummary({
                domain: c.domain,
                jobStatus: candidate.status,
                jobErrorMessage: candidate.errorMessage ?? null,
                pagesDiscovered: candidate.pagesDiscovered,
                pages: candPages as unknown as DiagnosticPageInput[],
                robotsBlockedUrls: candRobots,
                latestAttemptAt: candidate.finishedAt ?? candidate.createdAt ?? null,
              });
              latestRefreshFailure = {
                at: (candidate.finishedAt ?? candidate.createdAt)?.toISOString() ?? null,
                category: failDiag.primaryFailureCategory,
                summary: failDiag.failureSummary || candidate.errorMessage || 'Refresh returned 0 readable pages',
              };
            }
          }

          const job = selectedJob;
          let readablePages = 0;
          let blockedOrErrorPages = 0;
          const pageTypeCounts: Record<string, number> = {};
          const readableList: any[] = [];
          for (const p of pages) {
            const sc = Number(p.statusCode ?? 0);
            if (p.blockedSuspected || sc >= 400 || sc === 0) {
              blockedOrErrorPages += 1;
            } else if ((sc >= 200 && sc < 300) || sc === 304) {
              readablePages += 1;
              readableList.push(p);
              const pt = String(p.pageType || 'OTHER');
              pageTypeCounts[pt] = (pageTypeCounts[pt] ?? 0) + 1;
            }
          }

          const crawlDiagnostics = buildCrawlDiagnosticSummary({
            domain: c.domain,
            jobStatus: job.status,
            jobErrorMessage: job.errorMessage ?? null,
            pagesDiscovered: job.pagesDiscovered,
            pages: pages as unknown as DiagnosticPageInput[],
            robotsBlockedUrls: robotsBlocked,
            lastSuccessfulCrawlAt: readablePages > 0 ? job.finishedAt : null,
            latestAttemptAt: jobs[0]?.finishedAt ?? jobs[0]?.createdAt ?? job.finishedAt,
            usingHistoricalData,
            latestRefreshFailure: usingHistoricalData ? latestRefreshFailure : null,
          });

          const scored = readableList
            .map((p) => ({ p, score: scorePageMatch(p, parsed) }))
            .filter((x) => x.score > 0)
            .sort((a, b) => b.score - a.score)
            .slice(0, 5);
          const compDateStr = job.finishedAt ? job.finishedAt.toISOString() : null;
          const [schemaMap, compHtmlSignals] = await Promise.all([
            this.fetchSchemasForPageIds(scored.map((x) => x.p.id).filter(Boolean)),
            this.fetchPageHtmlSignals(
              wid,
              compDateStr,
              scored.slice(0, 3).map((x) => ({
                id: x.p.id,
                url: x.p.url,
                statusCode: Number(x.p.statusCode ?? 200),
              })),
            ),
          ]);
          const matchedPages = scored.map(({ p }) =>
            toCrawledPageSummary(p, schemaMap.get(p.id) ?? [], [], undefined, compHtmlSignals.get(p.url) ?? null),
          );

          const samplePages = (scored.length > 0 ? scored.map((x) => x.p) : readableList)
            .slice(0, 8)
            .map((p: any) => ({
              url: p.url,
              title: p.title ?? null,
              pageType: p.pageType ?? undefined,
              wordCount: Number(p.wordCount ?? 0),
            }));

          const canScore = readablePages > 0 && meetsDomainComparisonThreshold(crawlDiagnostics);

          return {
            domain: c.domain,
            label: c.label,
            crawlId: job.id,
            crawlStatus: job.status,
            healthScore: canScore ? job.healthScore : null,
            pagesCrawled: job.pagesCrawled,
            pagesDiscovered: job.pagesDiscovered,
            readablePages,
            blockedOrErrorPages,
            pageTypeCounts,
            partial:
              crawlDiagnostics.crawlState === 'PARTIAL' ||
              crawlDiagnostics.crawlState === 'LIMITED_COVERAGE' ||
              job.pagesDiscovered > job.pagesCrawled ||
              blockedOrErrorPages > 0,
            finishedAt: job.finishedAt ? job.finishedAt.toISOString() : null,
            crawlDiagnostics,
            matchedPages,
            samplePages,
          };
        }),
      );

      const formattedFindings = (rawFindings ?? []).map((f: any) => ({
        id: f.id,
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
          state: competitors.some((c) => c.readablePages > 0) ? 'CONNECTED_WITH_DATA' : 'CONNECTED_ZERO_RESULTS',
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
    ownDomain: string,
    businessName: string | null,
    parsed: ParsedQuestion,
    needed: boolean,
  ): Promise<InvestigationAiVisibilityFacts> {
    const base: InvestigationAiVisibilityFacts = {
      status: { source: 'AI_VISIBILITY', state: 'NOT_MEASURED' },
      scanId: null,
      scanDate: null,
      scanStatus: null,
      measuredResponses: 0,
      brandMentions: 0,
      brandMentionRatePct: null,
      domainCitedResponses: 0,
      domainCitationRatePct: null,
      totalOwnCitationLinks: 0,
      citedOwnUrls: [],
      explicitRecommendations: 0,
      recommendationRatePct: null,
      shortlisted: 0,
      finalChoice: 0,
      visibilityScore: null,
      citationReadinessNote:
        'Citation readiness / visibility score is a heuristic score, not an observed AI recommendation.',
      byProvider: [],
      providersNotMeasured: [],
      topCitedDomains: [],
      brandMentionsByEntity: [],
      locationsTested: [],
      matchedPrompts: [],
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

      const [responses, metricsRow] = await Promise.all([
        this.prisma.aiVisibilityResponse.findMany({
          where: { scanRun: { scanId: scan.id }, errorMessage: null, rawResponse: { not: null } },
          select: {
            id: true,
            provider: true,
            model: true,
            location: true,
            promptText: true,
            rawResponse: true,
            analysis: { select: { brandMentioned: true, recommended: true, shortlisted: true, finalChoice: true } },
            citations: { select: { domain: true, url: true, brandMentioned: true } },
            mentions: { select: { brandName: true, isCustomer: true, recommended: true } },
          },
          take: 150,
        }),
        typeof this.prisma.aiVisibilityMetrics?.findFirst === 'function'
          ? this.prisma.aiVisibilityMetrics
              .findFirst({
                where: { scanId: scan.id },
                select: { visibilityScore: true },
              })
              .catch(() => null)
          : Promise.resolve(null),
      ]);

      const ownNorm = normalizeDomain(ownDomain);
      const byProvMap = new Map<string, AiProviderBreakdown>();
      const domainStats = new Map<string, { totalLinks: number; citedRespIds: Set<string>; sampleUrls: Set<string> }>();
      const ownUrlCounts = new Map<string, { url: string; count: number; provider: string }>();
      const brandMentionMap = new Map<string, { brandName: string; isCustomer: boolean; mentions: number; recommended: number }>();
      const locationsSet = new Set<string>();

      let brandMentions = 0;
      let domainCitedResponses = 0;
      let totalOwnCitationLinks = 0;
      let explicitRecommendations = 0;
      let shortlisted = 0;
      let finalChoice = 0;

      for (const r of responses) {
        const prov = byProvMap.get(r.provider) ?? {
          provider: r.provider,
          model: r.model ?? null,
          measuredResponses: 0,
          brandMentions: 0,
          domainCitedResponses: 0,
          totalOwnCitationLinks: 0,
          explicitRecommendations: 0,
          shortlisted: 0,
          finalChoice: 0,
        };
        prov.measuredResponses += 1;

        const isMentioned = Boolean(r.analysis?.brandMentioned);
        const isRecommended = Boolean(r.analysis?.recommended);
        const isShortlisted = Boolean(r.analysis?.shortlisted);
        const isFinal = Boolean(r.analysis?.finalChoice);

        if (isMentioned) {
          prov.brandMentions += 1;
          brandMentions += 1;
        }
        if (isRecommended) {
          prov.explicitRecommendations += 1;
          explicitRecommendations += 1;
        }
        if (isShortlisted) {
          prov.shortlisted += 1;
          shortlisted += 1;
        }
        if (isFinal) {
          prov.finalChoice += 1;
          finalChoice += 1;
        }

        let responseHasOwnCitation = false;
        for (const c of r.citations ?? []) {
          const d = normalizeDomain(c.domain);
          if (d) {
            const ds = domainStats.get(d) ?? { totalLinks: 0, citedRespIds: new Set(), sampleUrls: new Set() };
            ds.totalLinks += 1;
            if (r.id) ds.citedRespIds.add(r.id);
            if (c.url && ds.sampleUrls.size < 4) ds.sampleUrls.add(c.url);
            domainStats.set(d, ds);
          }
          const isOwnCit = (d && ownNorm && d === ownNorm) || Boolean((c as any).brandMentioned);
          if (isOwnCit) {
            responseHasOwnCitation = true;
            prov.totalOwnCitationLinks += 1;
            totalOwnCitationLinks += 1;
            if (c.url) {
              const key = `${r.provider}|${c.url}`;
              const prev = ownUrlCounts.get(key) ?? { url: c.url, count: 0, provider: r.provider };
              prev.count += 1;
              ownUrlCounts.set(key, prev);
            }
          }
        }
        if (responseHasOwnCitation) {
          prov.domainCitedResponses += 1;
          domainCitedResponses += 1;
        }

        byProvMap.set(r.provider, prov);
        if (r.location) locationsSet.add(r.location);

        for (const m of r.mentions ?? []) {
          const key = `${m.isCustomer ? '1' : '0'}|${String(m.brandName).toLowerCase()}`;
          const cur = brandMentionMap.get(key) ?? {
            brandName: m.brandName,
            isCustomer: Boolean(m.isCustomer),
            mentions: 0,
            recommended: 0,
          };
          cur.mentions += 1;
          if (m.recommended) cur.recommended += 1;
          brandMentionMap.set(key, cur);
        }
      }

      const measuredResponses = responses.length;
      const scanDate = (scan.completedAt ?? scan.createdAt).toISOString();
      const byProvider = [...byProvMap.values()].sort((a, b) => a.provider.localeCompare(b.provider));
      const measuredProvKeys = new Set(byProvider.map((p) => p.provider.toUpperCase()));
      const providersNotMeasured = KNOWN_AI_PROVIDERS.filter((kp) => !measuredProvKeys.has(kp.key)).map((kp) => kp.label);

      const topCitedDomains = [...domainStats.entries()]
        .map(([domain, ds]) => ({
          domain,
          totalLinks: ds.totalLinks,
          citedResponses: ds.citedRespIds.size || ds.totalLinks,
          sampleUrls: [...ds.sampleUrls],
        }))
        .sort((a, b) => b.totalLinks - a.totalLinks)
        .slice(0, 10);

      const brandMentionsByEntity = [...brandMentionMap.values()]
        .sort((a, b) => b.mentions - a.mentions)
        .slice(0, 15);

      // Compute exact-scope coverage for (product + location + prompt) BEFORE selecting related prompts
      const exactScopeCoverage = computeExactAiScopeCoverage(responses, parsed);

      // Rank saved prompts by multi-keyword & phrase overlap to retrieve the EXACT captured answer first!
      const scoredResponses = responses
        .map((r) => ({
          r,
          score: scoreAiPromptMatch(r.promptText, r.provider, r.location ?? null, parsed),
        }))
        .filter((x) => x.score >= 22)
        .sort((a, b) => b.score - a.score);

      const topPromptText = scoredResponses[0]?.r.promptText ?? null;
      const matchedSet = topPromptText
        ? [
            // All provider responses for the #1 matched prompt first, prioritizing cited/mentioned
            ...responses
              .filter((r) => r.promptText === topPromptText)
              .map((r) => ({
                r,
                score: scoreAiPromptMatch(r.promptText, r.provider, r.location ?? null, parsed) + 100,
              })),
            // Plus up to 2 runner-up responses from other highly relevant prompts
            ...scoredResponses.filter((x) => x.r.promptText !== topPromptText).slice(0, 2),
          ]
        : [];

      const matchedPrompts: MatchedAiPromptResponse[] = matchedSet
        .map(({ r, score }) => {
          const { narrativeText } = splitAiNarrativeAndSources((r as any).rawResponse);
          const ownCitedUrls = [
            ...new Set(
              (r.citations ?? [])
                .filter((c) => (ownNorm && normalizeDomain(c.domain) === ownNorm) || Boolean((c as any).brandMentioned))
                .map((c) => c.url)
                .filter(Boolean),
            ),
          ];
          const cited = ownCitedUrls.length > 0;
          const storedMention = Boolean(r.analysis?.brandMentioned);
          // True narrative mention: brand is actually named in narrativeText (NOT just in trailing Sources: URLs).
          // When rawResponse is absent in legacy test mocks, fall back cleanly to storedMention.
          const mentioned = narrativeText
            ? isBrandNamedInNarrative(narrativeText, ownDomain, businessName)
            : storedMention;
          const recommended = Boolean(r.analysis?.recommended);
          const competitorsInAnswer = extractCompetitorsFromAiAnswer(
            narrativeText,
            r.mentions ?? [],
            r.citations ?? [],
            ownDomain,
          );
          return {
            id: r.id,
            provider: r.provider,
            model: r.model ?? '',
            scanDate,
            prompt: r.promptText,
            location: r.location ?? null,
            narrativeText: narrativeText.slice(0, 1800),
            cited,
            ownCitedUrls,
            mentioned,
            storedAnalysisBrandMentioned: storedMention,
            recommended,
            shortlisted: Boolean(r.analysis?.shortlisted),
            finalChoice: Boolean(r.analysis?.finalChoice),
            competitorsInAnswer,
            citedDomains: [...new Set((r.citations ?? []).map((c) => normalizeDomain(c.domain)).filter(Boolean))].slice(0, 8),
            citedUrls: [...new Set((r.citations ?? []).map((c) => c.url).filter(Boolean))].slice(0, 12),
            matchScore: score,
          };
        })
        .sort(
          (a, b) =>
            Number(b.cited || b.mentioned) - Number(a.cited || a.mentioned) ||
            b.matchScore - a.matchScore,
        )
        .slice(0, 5);

      const sampleSource =
        matchedPrompts.length > 0
          ? matchedSet.map((x) => x.r)
          : responses;
      const sampleResponses = sampleSource
        .slice(0, 8)
        .map((r) => ({
          id: r.id,
          provider: r.provider,
          model: r.model ?? '',
          prompt: r.promptText,
          location: r.location ?? null,
          brandMentioned: Boolean(r.analysis?.brandMentioned),
          domainCited: (r.citations ?? []).some(
            (c) => (ownNorm && normalizeDomain(c.domain) === ownNorm) || Boolean((c as any).brandMentioned),
          ),
          recommended: Boolean(r.analysis?.recommended),
          citedDomains: [...new Set((r.citations ?? []).map((c) => normalizeDomain(c.domain)).filter(Boolean))].slice(0, 5),
          citedUrls: [...new Set((r.citations ?? []).map((c) => c.url).filter(Boolean))].slice(0, 5),
          mentionedBrands: [...new Set((r.mentions ?? []).map((m) => m.brandName).filter(Boolean))].slice(0, 6),
        }));

      const pct = (num: number) => (measuredResponses > 0 ? Math.round((num / measuredResponses) * 100) : null);

      return {
        status: {
          source: 'AI_VISIBILITY',
          state:
            measuredResponses > 0
              ? scan.status === 'PARTIAL'
                ? 'STALE_OR_PARTIAL'
                : 'CONNECTED_WITH_DATA'
              : 'CONNECTED_ZERO_RESULTS',
          dateRange: `Scan ${scanDate.slice(0, 10)}`,
          collectedAt: scanDate,
          note: 'Dated sample scan — not a measurement of all AI searches. CITED, MENTIONED, and RECOMMENDED are distinct outcomes.',
        },
        scanId: scan.id,
        scanDate,
        scanStatus: scan.status,
        measuredResponses,
        brandMentions,
        brandMentionRatePct: pct(brandMentions),
        domainCitedResponses,
        domainCitationRatePct: pct(domainCitedResponses),
        totalOwnCitationLinks,
        citedOwnUrls: [...ownUrlCounts.values()].sort((a, b) => b.count - a.count),
        explicitRecommendations,
        recommendationRatePct: pct(explicitRecommendations),
        shortlisted,
        finalChoice,
        visibilityScore: metricsRow?.visibilityScore ?? null,
        citationReadinessNote:
          'Citation readiness / visibility score is a heuristic score, not an observed AI recommendation.',
        byProvider,
        providersNotMeasured,
        topCitedDomains,
        brandMentionsByEntity,
        locationsTested: [...locationsSet],
        exactScopeCoverage,
        matchedPrompts,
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
                id: true,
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
          id: s.id,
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
    const listingIntegrationConfigured = Boolean(process.env.GOOGLE_PLACES_API_KEY?.trim());
    const base: InvestigationLocalSeoFacts = {
      status: { source: 'LOCAL_SEO', state: 'NOT_MEASURED' },
      listingIntegrationConfigured,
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
          lastError: s.lastError ? sanitizeCustomerText(s.lastError) : null,
          name: typeof d?.name === 'string' ? d.name : typeof d?.displayName === 'string' ? d.displayName : null,
          rating: typeof d?.rating === 'number' ? d.rating : null,
          reviewCount:
            typeof d?.userRatingCount === 'number'
              ? d.userRatingCount
              : typeof d?.reviewCount === 'number'
                ? d.reviewCount
                : null,
        };
      });

      const hasData =
        gbpProfiles.length > 0 || locations.length > 0 || formattedSnapshots.some((s) => s.name || s.rating !== null);
      const state: SourceConnectionState = hasData
        ? 'CONNECTED_WITH_DATA'
        : listingIntegrationConfigured
          ? 'DISCONNECTED'
          : 'NOT_CONFIGURED';

      return {
        status: {
          source: 'LOCAL_SEO',
          state,
          note: hasData
            ? null
            : listingIntegrationConfigured
              ? 'No Google Business Profile or Maps listing is connected for this workspace.'
              : 'Google Maps listing integration is not configured or connected for this workspace.',
        },
        listingIntegrationConfigured,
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

  private async fetchActionPlan(
    projectId: string,
    parsed: ParsedQuestion,
    needed: boolean,
    matchedOwnPaths: string[] = [],
    matchedPromptCited = false,
  ): Promise<InvestigationActionPlanFacts> {
    const base: InvestigationActionPlanFacts = {
      status: { source: 'ACTION_PLAN', state: 'NOT_MEASURED' },
      openCount: 0,
      resolvedCount: 0,
      stagedCount: 0,
      executedCount: 0,
      matchedItems: [],
      rejectedNearbyItems: [],
      items: [],
      plans: [],
    };
    if (!needed) return base;

    try {
      // Read BOTH GrowthOpportunity (the actual Action Plan shown on /fix-engine) AND SavedPlan (staged Fix Engine tasks)
      const [openOpps, resolvedCount, savedRows] = await Promise.all([
        typeof this.prisma.growthOpportunity?.findMany === 'function'
          ? this.prisma.growthOpportunity
              .findMany({
                where: {
                  projectId,
                  lifecycle: { notIn: ['DISMISSED', 'RESOLVED', 'VERIFIED', 'MEASURED'] },
                },
                select: {
                  id: true,
                  title: true,
                  summary: true,
                  recommendedAction: true,
                  category: true,
                  source: true,
                  potential: true,
                  lifecycle: true,
                  fixClass: true,
                  affectedPages: true,
                },
                take: 150,
              })
              .catch(() => [])
          : Promise.resolve([]),
        typeof this.prisma.growthOpportunity?.count === 'function'
          ? this.prisma.growthOpportunity
              .count({
                where: {
                  projectId,
                  lifecycle: { in: ['RESOLVED', 'VERIFIED', 'MEASURED'] },
                },
              })
              .catch(() => 0)
          : Promise.resolve(0),
        typeof this.prisma.savedPlan?.findMany === 'function'
          ? this.prisma.savedPlan
              .findMany({
                where: { projectId },
                orderBy: { stagedAt: 'desc' },
                select: {
                  id: true,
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
              .catch(() => [])
          : Promise.resolve([]),
      ]);

      const formattedItems: ActionPlanItemSummary[] = (openOpps ?? []).map((o: any) => ({
        id: String(o.id),
        title: String(o.title || ''),
        summary: o.summary ? String(o.summary).slice(0, 260) : null,
        recommendedAction: o.recommendedAction ? String(o.recommendedAction).slice(0, 360) : null,
        category: String(o.category || 'SEO'),
        source: String(o.source || 'WEBSITE'),
        priority: String(o.potential || 'MEDIUM'),
        lifecycle: String(o.lifecycle || 'DETECTED'),
        fixClass: o.fixClass ? String(o.fixClass) : null,
        affectedPages: Array.isArray(o.affectedPages) ? o.affectedPages.map(String) : [],
        deepLink: `/fix-engine?tab=improvement&findingId=${encodeURIComponent(String(o.id))}`,
        matchScore: 0,
      }));

      const { matchedItems, rejectedNearbyItems } = rankActionPlanItems(
        formattedItems,
        parsed,
        matchedOwnPaths,
        matchedPromptCited,
      );

      const stagedCount = (savedRows ?? []).filter((r: any) => r.status !== 'EXECUTED').length;
      const executedCount = (savedRows ?? []).filter((r: any) => r.status === 'EXECUTED').length;
      const openCount = formattedItems.length > 0 ? formattedItems.length : stagedCount;
      const hasAny = openCount > 0 || executedCount > 0 || Number(resolvedCount) > 0;

      return {
        status: {
          source: 'ACTION_PLAN',
          state: hasAny ? 'CONNECTED_WITH_DATA' : 'CONNECTED_ZERO_RESULTS',
          note: `${formattedItems.length} open Action Plan items (${stagedCount} staged tasks); proposals only — verify against current source data and never apply a cross-product item to an unrelated question.`,
        },
        openCount,
        resolvedCount: Number(resolvedCount ?? 0),
        stagedCount,
        executedCount,
        matchedItems,
        rejectedNearbyItems,
        items: formattedItems.slice(0, 25),
        plans: (savedRows ?? []).slice(0, 15).map((r: any) => ({
          id: r.id,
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
      ? audit.inventory
          .slice(0, maxInv)
          .map(
            (p) =>
              `${p.path} [${p.pageType}] HTTP ${p.statusCode}${p.isNotModified304 ? ' NotModified' : ''}${p.title ? ` — ${p.title}` : ''}`,
          )
      : undefined;
    return {
      status: audit.status,
      crawlId: audit.crawlId,
      healthScore: audit.healthScore,
      finishedAt: audit.finishedAt,
      pagesCrawled: audit.pagesCrawled,
      pagesDiscovered: audit.pagesDiscovered,
      readablePages2xx: audit.readablePages,
      notModifiedPages304: audit.notModifiedPages,
      redirectPages3xx: audit.redirectPages,
      errorOrBlockedPages: audit.errorOrBlockedPages,
      totalOpenIssueOccurrences: audit.totalOpenIssueOccurrences,
      totalOpenIssueTypes: audit.totalOpenIssueTypes,
      pageTypeCounts: audit.pageTypeCounts,
      issueGroups: audit.issueGroups.slice(0, 12).map((g) => ({
        issueType: g.issueType,
        displayTitle: g.displayTitle,
        occurrenceCount: g.occurrenceCount,
        uniqueAffectedPageCount: g.uniqueAffectedPageCount,
        priorityLabel: g.priorityLabel,
        highestSeverity: g.highestSeverity,
        severityBreakdown: g.severityBreakdown,
        sampleUrls: g.affectedUrls.slice(0, 5),
      })),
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
      requestedConstraints: parsed.constraints,
      sourceStatuses: bundle.sourceStatuses,
      ...(retrievalFailures.length > 0 ? { retrievalFailures } : {}),
    };

    if (bundle.businessProfile) {
      out.businessProfile = bundle.businessProfile;
    }

    const compactActionPlan =
      bundle.actionPlan.status.state !== 'NOT_MEASURED'
        ? {
            openCount: bundle.actionPlan.openCount,
            stagedCount: bundle.actionPlan.stagedCount ?? 0,
            hasMatchingItem: (bundle.actionPlan.matchedItems?.length ?? 0) > 0,
            matchedItems: bundle.actionPlan.matchedItems ?? [],
            rejectedNearbyItems: bundle.actionPlan.rejectedNearbyItems ?? [],
          }
        : undefined;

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
      if (compactActionPlan) out.actionPlan = compactActionPlan;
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
      if (compactActionPlan) out.actionPlan = compactActionPlan;
      return out;
    }

    if (parsed.category === 'ai_visibility' && !parsed.isBroadDiagnosis) {
      // Closest exact saved AI prompt & captured narrative FIRST, before site-wide totals!
      out.aiVisibility = {
        status: bundle.aiVisibility.status,
        scanDate: bundle.aiVisibility.scanDate,
        scanStatus: bundle.aiVisibility.scanStatus,
        exactScopeCoverage: bundle.aiVisibility.exactScopeCoverage,
        citationReadinessNote: bundle.aiVisibility.citationReadinessNote,
        matchedPrompts: bundle.aiVisibility.matchedPrompts ?? [],
        siteWideTotals: {
          measuredResponses: bundle.aiVisibility.measuredResponses,
          brandMentions: bundle.aiVisibility.brandMentions,
          domainCitedResponses: bundle.aiVisibility.domainCitedResponses,
          explicitRecommendations: bundle.aiVisibility.explicitRecommendations,
          providersNotMeasured: bundle.aiVisibility.providersNotMeasured,
        },
      };
      if (parsed.scope?.asksGa4VsAiComparison && bundle.ga4.status.state !== 'NOT_MEASURED') {
        out.ga4 = {
          status: bundle.ga4.status,
          connected: bundle.ga4.connected,
          propertyName: bundle.ga4.propertyName,
          dateRange: bundle.ga4.dateRange,
          totals: bundle.ga4.totals,
          keyEventsConfigState: bundle.ga4.keyEventsConfigState,
          aiReferrals: bundle.ga4.aiReferrals ?? null,
        };
      }
      if (bundle.audit.status.state !== 'NOT_MEASURED') {
        out.audit = this.buildCompactAuditPayload(bundle.audit, true);
      }
      if (bundle.gsc.matchedPages.length > 0 || bundle.gsc.matchedQueries.length > 0) {
        out.gsc = {
          dateRange: bundle.gsc.dateRange,
          matchedPages: bundle.gsc.matchedPages,
          matchedQueries: bundle.gsc.matchedQueries,
        };
      }
      if (bundle.competitors.competitors.length > 0) {
        out.competitors = {
          status: bundle.competitors.status,
          competitors: bundle.competitors.competitors.map((c) => ({
            domain: c.domain,
            label: c.label,
            readablePages: c.readablePages,
            blockedOrErrorPages: c.blockedOrErrorPages,
            partial: c.partial,
            finishedAt: c.finishedAt,
            crawlDiagnostics: c.crawlDiagnostics
              ? {
                  crawlState: c.crawlDiagnostics.crawlState,
                  comparisonState: c.crawlDiagnostics.comparisonState,
                  comparisonUnavailableReason: c.crawlDiagnostics.comparisonUnavailableReason,
                  primaryFailureCategory: c.crawlDiagnostics.primaryFailureCategory,
                  failureSummary: c.crawlDiagnostics.failureSummary,
                  canRetry: c.crawlDiagnostics.canRetry,
                  usingHistoricalData: c.crawlDiagnostics.usingHistoricalData,
                  historicalDataNote: c.crawlDiagnostics.historicalDataNote,
                  lastSuccessfulCrawlAt: c.crawlDiagnostics.lastSuccessfulCrawlAt,
                }
              : null,
            matchedPages: c.matchedPages,
          })),
        };
      }
      if (compactActionPlan) out.actionPlan = compactActionPlan;
      return out;
    }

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
        hasDatedSerpObservation: bundle.gsc.serpSnapshots.length > 0,
        serpObservationNote:
          bundle.gsc.serpSnapshots.length > 0
            ? `${bundle.gsc.serpSnapshots.length} dated SERP snapshot(s) stored.`
            : 'No dated Google SERP observation is stored; competitor rankings for specific queries are NOT verified.',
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
        matchedLandingPages: bundle.ga4.matchedLandingPages,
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
    if (compactActionPlan) {
      out.actionPlan = compactActionPlan;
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
    if (
      parsed.category === 'exact_metrics' ||
      parsed.category === 'audit_issue_lookup' ||
      parsed.category === 'ai_metrics_lookup'
    ) {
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
            ? `\n\nYour previous draft violated these factual/format rules — fix every one strictly:\n${lastIssues.map((i) => `- ${i}`).join('\n')}`
            : '';

        const completion = await this.aiRouter.generate({
          task: AiTask.SEO_ANALYSIS,
          organizationId: bundle.organizationId,
          projectId: bundle.projectId,
          systemInstruction: REIGEL_SYSTEM_PROMPT,
          prompt: prompt + retryNote,
          jsonSchema: DIAGNOSIS_JSON_SCHEMA,
          maxTokens: 950,
        });

        lastModel = { provider: completion.provider, name: completion.model };
        const raw = extractAndParseJson<Record<string, any>>(completion.text);
        const statusStr = String(raw?.status || raw?.directAnswer || '').trim();
        const whyStr = String(raw?.why || '').trim();
        const nextActionStr = raw?.nextAction ? String(raw.nextAction).trim() : null;
        const measureStr = raw?.measure ? String(raw.measure).trim() : null;
        const uncertaintyStr = raw?.uncertainty ? String(raw.uncertainty).trim() : null;
        const structured: StructuredDiagnosisAnswer | undefined = statusStr
          ? {
              status: statusStr,
              why: whyStr,
              nextAction: nextActionStr,
              measure: measureStr,
              uncertainty: uncertaintyStr,
            }
          : undefined;
        const candidate: ModelDiagnosisPayload = {
          directAnswer: statusStr,
          structured,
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
