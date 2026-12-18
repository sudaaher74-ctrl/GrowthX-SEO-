import { validateWebsiteAuditReport } from './report-validation';
import type { ReportLintResult } from './report-linter';
import { auditPublicationGate } from '../crawler/audit-publication-gate';
import { extractPage } from '../crawler/page-extract';
import { ServiceUnavailableException, ForbiddenException, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { AiTask, MultiAiRouterService } from '../ai-search/multi-ai-router/multi-ai-router.service';
import { extractAndParseJson } from '../ai-engine/utils/json-extractor.util';
import { wrapUntrustedContent } from '../security/ai-sanitizer.util';
import { OWN_OR_CLAIM_SCOPE_WHERE } from '../crawler/website-scope';
import { IssueCountService } from '../issues/issue-count.service';
import { getRuleDefinition, SEVERITY_WEIGHTS, isUtilityOrParameterizedUrl, type IssueSeverity } from '../../config/issueRules';
import { IssueGroupService } from '../issues/issue-group.service';
import { ContentIdeas, ContentIdeasService } from '../content-ideas/content-ideas.service';
import {
  BusinessContextSummary,
  ReportGrowthPlaybook,
  buildPlaybookSchemaSnippet,
  formatBusinessContextForPrompt,
  normalisePlaybook,
} from '../report-context/report-playbook.types';
import { UnifiedReportContextService } from '../report-context/unified-report-context.service';
import {
  ExecutivePdfWhiteLabel,
  renderHtmlToPdfBuffer,
} from '../report-context/executive-pdf-chrome';
import {
  computeCrawlSummary,
  CrawlPopulationReconciliation,
  HealthScoreBreakdown,
  NON_SEO_CRAWL_OUTCOME_ISSUES,
} from '../crawler/crawl-summary';
import { isBlockedOutcome } from '../crawler/page-outcome';
import { DEFAULT_CHROME_UA } from '../crawler/fetch/browser-pool.service';
import { normalizeUrl } from '../crawler/url/url-normalizer';
import { clusterUrlsByTemplate, TemplateCluster } from '../issues/template-cluster.util';
import { renderAuditExecutivePdfHtml } from './audit-report-pdf';
import { guardExistingContentRecommendation } from '../audit-v2/milquufresh-guards.util';
import { BusinessClassifierService } from '../audit-v2/business-classifier.service';
import { ApplicabilityGateService } from '../audit-v2/applicability-gate.service';
import { GoogleIntegrationStateService } from '../integrations/google/google-integration-state.service';
import { AuditV2Phase6Service, type ReauditDiffResult } from '../audit-v2/audit-v2-phase6.service';
import { normaliseUrl as normalizeFindingUrl } from '../issues/fingerprint.util';

/** Problems sent to the model and listed in the report, most harmful first. */
const GROUPS_KEPT = 25;
const EXAMPLES_KEPT = 3;
const APPENDIX_URLS_PER_PROBLEM = 25;
/** The thresholds the audit's own rules use. */
export const THIN_WORDS = 250;
export const SLOW_MS = 1000;

export type EpistemicClass = 'OBSERVED' | 'INFERRED' | 'RECOMMENDED' | 'ILLUSTRATIVE';

export interface AuditProblem {
  severityCounts?: Record<string, number>;
  /** Plain title with the page count in it, as the audit shows it. */
  title: string;
  severity: string;
  pages: number;
  /** Stored finding rows in this group before unique URL reconciliation. */
    findingOccurrences?: number;
  /** Unique normalized page identities represented by the affected URL list. */
  uniqueAffectedUrls?: number;
  impactScore?: number;
  pagePurpose?: 'UTILITY_ROUTE' | 'PUBLIC_OR_UNKNOWN';
  evidenceConfidence?: string;
  /** What it costs, in plain words. */
  why: string;
  /** What to do, and who does it. */
  action: string;
  exampleUrls: string[];
  /** Full un-truncated affected URLs (up to 25 per problem) for auditable inspection & PDF appendix. */
  fullUrls?: string[];
  issueType: string;
  /** Representative evidence captured by the crawler for this grouped finding. */
  evidence: string | null;
  priorityEvidence?: {
    source: 'Google Search Console';
    propertyId: string;
    metric: 'clicks';
    dateStart: string;
    dateEnd: string;
    totalClicks: number;
    affectedClicks: number;
    affectedPages: number;
    affectedPagesWithData: number;
    projectPagesWithData: number;
    sharePercent: number;
  } | null;
  /** Epistemic classification distinguishing directly measured outcomes from inferred causes. */
  epistemicClass?: 'OBSERVED' | 'INFERRED';
  /** Why this severity was assigned. */
  severityRationale?: string;
  /** Single crawl job ID this finding belongs to. */
  crawlJobId?: string | null;
  crawledAt?: string | null;
  /** CMS / URL template breakdown so teams can fix shared templates instead of individual URLs. */
  templateClusters?: TemplateCluster[];
}

export interface AuditScopeMetadata {
  crawlJobId: string | null;
  crawledAt: string | null;
  latestCrawlJobId?: string | null;
  latestCrawledAt?: string | null;
  runUnavailable?: boolean;
  crawlStatus: string | null;
  /** Explicit crawler identity — always distinguishes Reigel Crawler from verified Googlebot. */
  crawlerIdentity: string;
  userAgent: string;
  isVerifiedGooglebot: false;
  renderMode: string;
  renderedPages: number;
  excludedUrlClasses: string[];
  searchConsoleConnected: boolean;
  analyticsConnected: boolean;
  searchConsoleState?: string;
  analyticsState?: string;
  searchConsoleDataUsed?: boolean;
  analyticsDataUsed?: boolean;
  searchConsolePropertyId?: string | null;
  searchConsoleVerifiedDomainMatch?: boolean | null;
  searchConsoleUsableForReporting?: boolean;
  searchConsoleDataPeriodStart?: string | null;
  searchConsoleDataPeriodEnd?: string | null;
  searchConsoleRowCount?: number;
  searchConsoleNonZeroMetricCount?: number;
  analyticsPropertyId?: string | null;
  analyticsVerifiedDomainMatch?: boolean | null;
  analyticsUsableForReporting?: boolean;
  analyticsDataPeriodStart?: string | null;
  analyticsDataPeriodEnd?: string | null;
  analyticsRowCount?: number;
  analyticsNonZeroMetricCount?: number;
}

export interface AuditFacts {
  site: {
    name: string;
    domain: string;
    crawledAt: string | null;
    crawlJobId?: string | null;
    healthScore: number | null;
    healthScoreStatus?: 'SCORED' | 'INSUFFICIENT_DATA';
  } | null;
  /** Prominent audit scope, crawler identity, and data-source connection status. */
  scope?: AuditScopeMetadata;
  /** Classified business type & CMS platform used to filter out irrelevant recommendations. */
  businessProfile?: {
    businessType: string;
    platform: string;
    confidence: string;
  } | null;
  /** Checks explicitly excluded because they do not apply to this business model. */
  notApplicableChecks?: Array<{ checkId: string; reason: string }>;
  /** Reconciled population accounting from the exact single crawl run. */
  reconciliation?: CrawlPopulationReconciliation | null;
  /** Coverage and exact-check delta against the preceding completed crawl, bound to this report's run. */
  crawlComparison?: ReauditDiffResult | null;
  /** Transparent health score calculation (weights, denominator, exclusions, or suppression reason). */
  health?: HealthScoreBreakdown | null;
  pages: {
    discovered?: number;
    notFetched?: number;
    attempted?: number;
    read: number;
    redirected?: number;
    blocked?: number;
    broken: number;
    unreachable?: number;
    /** Primary parsed indexable pages evaluated for missing title/meta/H1/thin checks. */
    evaluatedForMetadata?: number;
    /** HTTP 200 pages whose HTML could not be parsed cleanly (excluded from missing-tag claims). */
    parseOrRenderIncomplete?: number;
    slow: number;
    averageResponseMs: number | null;
    thin: number;
    medianWords: number | null;
    missingTitle: number;
    missingDescription: number;
    missingHeadline: number;
    hiddenFromGoogle: number;
    indexable?: number;
    indexabilityUnknown?: number;
    withGoogleDetails: number;
  } | null;
  problemsBySeverity: Record<string, number>;
  /** Each count is a distinct rule × URL finding occurrence. */
  findingOccurrencesBySeverity?: Record<string, number>;
  findingOccurrences?: number;
  uniqueAffectedUrls?: number;
  scoredFindingOccurrences?: number;
  /** Crawl-access / transport outcomes (fetch-refused, unreachable, render-unavailable) counted separately from SEO defects. */
  crawlAccessIssuesCount?: number;
  problems: AuditProblem[];
  /** Problems beyond the ones listed. */
  moreProblems: number;
  /** Shared business, offerings, micro-area coverage, catalog, and GBP context. */
  businessContext?: BusinessContextSummary | null;
}

export type Priority = 'high' | 'medium' | 'low';

export interface AuditFix {
  /** Authoritative rule/issueType identifier this fix strictly binds to (never cross-matched by fuzzy text). */
  issueType?: string;
  title: string;
  priority: Priority;
  whatIsWrong: string;
  whyItMatters: string;
  steps: string[];
  /** Who can do it: the owner in their website builder, or a web developer. */
  whoCanFix: 'you' | 'developer';
  effort: 'low' | 'medium' | 'high';
  pages: number;
  epistemicClass?: EpistemicClass;
  prerequisites?: string[];
  affectedUrls?: string[];
  /** Deterministic reason for this action's position, derived from evidence and available first-party reach. */
  priorityReason?: string;
  acceptanceCriteria?: string;
}

export interface AuditAnalysis {
  summary: string;
  summarySource?: 'FACTS_AND_ACTION' | 'AI_SYNTHESIS';
  /** The health score explained in a sentence or two. */
  scoreExplained: string;
  fixes: AuditFix[];
  quickWins: string[];
  whatIsGood: string[];
  plan: Array<{ week: string; actions: string[] }>;
  dataGaps: string[];
  /** 7-layer hyper-local growth playbook: possibilities, methods, copy-paste assets, 90-day roadmap. */
  playbook?: ReportGrowthPlaybook;
}

export interface WebsiteAuditReport {
  validation?: ReportLintResult;
  generatedAt: string;
  /** Immutable crawl identity selected before report generation begins. */
  crawlRunId?: string | null;
  facts: AuditFacts;
  analysis: AuditAnalysis | null;
  model: string | null;
  analysisError: string | null;
  /** Search phrases and blog posts Gemini suggests, written beside the analysis. Absent on older reports. */
  ideas?: ContentIdeas | null;
  /** Why there are no suggestions, when there are none. */
  ideasError?: string | null;
  snapshotId?: string | null;
}

const PRIORITIES: Priority[] = ['high', 'medium', 'low'];
const str = (v: unknown, fallback = ''): string => (typeof v === 'string' && v.trim() ? v.trim() : fallback);
const strList = (v: unknown): string[] => (Array.isArray(v) ? v.map((x) => str(x)).filter(Boolean) : []);
const list = (v: unknown): any[] => (Array.isArray(v) ? v : []);

const NON_PRIMARY_QUERY_PARAMS = new Set([
  'variant', 'sort_by', 'sort', 'order', 'orderby', 'page', 'p', 'q', 's', 'search',
  'currency', 'pr_prod_strat', 'pr_rec_id', 'pr_ref_pid', 'pr_seq', 'fbclid', 'gclid', 'ref',
]);

function isVariantOrFilterUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    if (!u.search) return false;
    for (const key of u.searchParams.keys()) {
      const k = key.toLowerCase();
      if (NON_PRIMARY_QUERY_PARAMS.has(k) || k.startsWith('filter.') || k.startsWith('utm_')) return true;
    }
    return false;
  } catch {
    return false;
  }
}

function isUtilityPath(rawUrl: string): boolean {
  try {
    return /\/(?:app|admin|dashboard|delivery|chatbot|api|login|register|sign-in|signup|account|cart|checkout|wallet)(?:\/|$)/i.test(
      new URL(rawUrl).pathname,
    );
  } catch {
    return false;
  }
}

function acceptanceCriteriaForIssue(issueType: string): string {
  const type = issueType.toUpperCase();
  if (type === 'BROKEN_LINK_4XX') {
    return 'The source page and destination are identified; the original link works in a normal browser, or the source link is changed to a verified destination. Do not mark fixed from a provider-protection endpoint 404 alone.';
  }
  if (type === 'DUPLICATE_TITLE' || type === 'DUPLICATE_META_DESCRIPTION') {
    return 'A complete eligible-page crawl records a unique value for the affected page; if any relevant pages were not evaluated, keep the result unable to verify.';
  }
  if (type === 'MULTIPLE_TITLE_TAGS' || type === 'MULTIPLE_META_DESCRIPTIONS') {
    return 'Rendered HTML contains exactly one intended tag, and the initial-versus-rendered output is recorded for the affected URL.';
  }
  if (type === 'NOINDEX_DETECTED' || type === 'ROBOTS_TXT_BLOCKED' || type === 'INCORRECT_ROBOTS') {
    return 'The owner confirms the URL’s intended public or utility purpose, and the next crawl records the matching page-level directive; unknown intent remains unverified.';
  }
  if (/^SCHEMA_PRODUCT_OFFERS$/.test(type)) {
    return 'Structured data validates and matches the exact visible price, currency, and availability on that same product page; quote-only products do not receive invented Offer values.';
  }
  if (['LONG_TITLE', 'SHORT_TITLE', 'LONG_META_DESCRIPTION', 'SHORT_META_DESCRIPTION'].includes(type)) {
    return 'The owner reviews and approves an accurate, useful page description. Length is an editorial guideline; Google display and click impact are checked separately in Search Console.';
  }
  if (type === 'ORPHAN_PAGE') {
    return 'Each useful public page has a relevant incoming internal link, or the owner confirms it is intentionally a utility/private page.';
  }
  return 'A later readable check of the same rule and normalized URL records evidence that the rule passes; blocked, unfetched, or unevaluated pages remain unable to verify.';
}

function epistemicClassForIssue(issueType: string): 'OBSERVED' | 'INFERRED' {
  const upper = (issueType || '').toUpperCase();
  if (upper === 'FETCH_BLOCKED_SUSPECTED' || upper === 'SOFT_404' || upper === 'THIN_CONTENT') {
    return 'INFERRED';
  }
  return 'OBSERVED';
}

function severityRationaleFor(severity: string, issueType: string): string {
  const upper = (issueType || '').toUpperCase();
  if (upper === 'FETCH_BLOCKED_SUSPECTED') {
    return 'Marked important because incomplete crawler access limits audit coverage — NOT because Googlebot access failure is confirmed.';
  }
  if (upper === 'FETCH_FAILED') {
    return 'Marked important because no HTTP response was received from the origin during this crawl run.';
  }
  if (upper === 'PARSE_OR_RENDER_INCOMPLETE') {
    return 'Advisory diagnostic: HTTP 200 lacked parseable HTML, so missing-metadata alerts were skipped.';
  }
  const sevUpper = (severity || 'LOW').toUpperCase() as IssueSeverity;
  const def = getRuleDefinition(upper);
  const weight = SEVERITY_WEIGHTS[sevUpper] ?? def?.weight ?? 1;
  switch (sevUpper) {
    case 'CRITICAL':
      return `Critical: directly prevents page loading or core search-engine access on tested URLs (weight ${weight}).`;
    case 'HIGH':
      return `High: materially degrades search snippet, crawlability, or canonical clarity on tested URLs (weight ${weight}).`;
    case 'MEDIUM':
      return `Medium: noticeable on-page or technical optimization gap across tested URLs (weight ${weight}).`;
    case 'ADVISORY':
    case 'INFORMATIONAL':
      return `${sevUpper === 'ADVISORY' ? 'Advisory' : 'Informational'}: guidance or expected observation (weight ${weight}).`;
    default:
      return `Low: hygiene or secondary best-practice opportunity (weight ${weight}).`;
  }
}

export function normaliseAuditAnalysis(raw: unknown): AuditAnalysis {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const fixes = list(r.fixes).map((f): AuditFix => {
    const p = str(f?.priority).toLowerCase();
    const effort = str(f?.effort).toLowerCase();
    const who = str(f?.whoCanFix).toLowerCase();
    const prereqs = strList(f?.prerequisites);
    const issueType = str(f?.issueType).toUpperCase() || undefined;
    return {
      ...(issueType ? { issueType } : {}),
      title: str(f?.title, 'Untitled problem'),
      priority: p === 'critical' ? 'high' : (PRIORITIES as string[]).includes(p) ? (p as Priority) : 'medium',
      whatIsWrong: str(f?.whatIsWrong),
      whyItMatters: str(f?.whyItMatters),
      steps: strList(f?.steps),
      whoCanFix: who.includes('dev') ? 'developer' : 'you',
      effort: effort === 'low' || effort === 'high' ? effort : 'medium',
      pages: typeof f?.pages === 'number' && f.pages >= 0 ? Math.round(f.pages) : 0,
      epistemicClass: 'RECOMMENDED',
      ...(prereqs.length > 0 ? { prerequisites: prereqs } : {}),
    };
  });
  fixes.sort((a, b) => PRIORITIES.indexOf(a.priority) - PRIORITIES.indexOf(b.priority));
  return {
    summary: str(r.summary),
    scoreExplained: str(r.scoreExplained),
    fixes,
    quickWins: strList(r.quickWins),
    whatIsGood: strList(r.whatIsGood),
    plan: list(r.plan).map((w, i) => ({ week: str(w?.week, `Week ${i + 1}`), actions: strList(w?.actions) })),
    dataGaps: strList(r.dataGaps),
    ...(normalisePlaybook(r.playbook) ? { playbook: normalisePlaybook(r.playbook) } : {}),
  };
}

function median(values: number[]): number | null {
  const s = values.filter((v) => v > 0).sort((a, b) => a - b);
  if (!s.length) return null;
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
}

/**
 * The whole Website Audit as one auditable report: every metric reconciled to
 * a single crawl run, with explicit scope, crawler identity, score math (or
 * insufficient-data suppression), epistemic labeling, and full affected URLs.
 */
@Injectable()
export class AuditReportService {
  private readonly logger = new Logger(AuditReportService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly counts: IssueCountService,
    private readonly groups: IssueGroupService,
    private readonly router: MultiAiRouterService,
    @Optional() private readonly contentIdeas?: ContentIdeasService,
    @Optional() private readonly reportContext?: UnifiedReportContextService,
    @Optional() private readonly businessClassifier?: BusinessClassifierService,
    @Optional() private readonly applicabilityGate?: ApplicabilityGateService,
    @Optional() private readonly googleState?: GoogleIntegrationStateService,
    @Optional() private readonly auditDiff?: AuditV2Phase6Service,
  ) { }

  async gatherFacts(projectId: string, requestedCrawlJobId?: string): Promise<AuditFacts> {
    // Choose the run before requesting findings. This prevents a crawl that
    // completes during report generation from mixing its issues into the
    // report's earlier page population.
    const boundCrawlJobId = requestedCrawlJobId ?? (await this.latestCompletedCrawl(projectId))?.id ?? undefined;
    const [project, counts, groupList, businessContext, integrationSnapshot] = await Promise.all([
      this.prisma.project.findUnique({
        where: { id: projectId },
        select: {
          name: true,
          websites: { where: OWN_OR_CLAIM_SCOPE_WHERE, orderBy: { createdAt: 'asc' }, select: { id: true, domain: true }, take: 1 },
        },
      }),
      this.counts.countsForProject(projectId),
      this.groups.groupsForProject(projectId, { limit: 200, ...(boundCrawlJobId ? { crawlJobId: boundCrawlJobId } : {}) }, 28, true),
      this.reportContext ? this.reportContext.buildForProject(projectId) : Promise.resolve(null),
      this.googleState?.getProjectSnapshot(projectId).catch(() => null) ?? Promise.resolve(null),
    ]);
    const website = project?.websites[0];

    let pages: AuditFacts['pages'] = null;
    let reconciliation: CrawlPopulationReconciliation | null = null;
    let health: HealthScoreBreakdown | null = null;
    let crawlJobId: string | null = null;
    let crawledAt: string | null = counts.crawledAt;
    let crawlStatus: string | null = null;
    let crawlAccessIssuesCount = 0;
    let problemsBySeverity: Record<string, number> = boundCrawlJobId
      ? { CRITICAL: 0, HIGH: 0, MEDIUM: 0, LOW: 0 }
      : { ...(counts.bySeverity as unknown as Record<string, number>) };
    let urlsByIssueType = new Map<string, string[]>();
    const severityCountsByType = new Map<string, Record<string, number>>();
    let qd: Record<string, any> | null = null;
    let renderedPages = 0;
    let javascriptDomScanned = false;
    let selectedHealthScore: number | null = null;

    if (website) {
      // Bind ALL page rows, issue rows, summary math, and scope strictly to ONE crawl run
      // (ordered consistently with IssueCountService by createdAt desc) so runs are never mixed.
      const job = boundCrawlJobId
        ? await this.prisma.crawlJob.findFirst({
          where: { id: boundCrawlJobId, websiteId: website.id, status: 'COMPLETED', pagesCrawled: { gt: 0 } },
          select: { id: true, status: true, healthScore: true, pagesCrawled: true, pagesDiscovered: true, finishedAt: true, createdAt: true, qualityDiagnostics: true },
        })
        : await this.prisma.crawlJob.findFirst({
        where: { websiteId: website.id, status: 'COMPLETED', pagesCrawled: { gt: 0 } },
        orderBy: [{ createdAt: 'desc' }, { finishedAt: 'desc' }],
        select: {
          id: true,
          status: true,
          healthScore: true,
          pagesCrawled: true,
          pagesDiscovered: true,
          finishedAt: true,
          createdAt: true,
          qualityDiagnostics: true,
        },
      });
      if (job) {
        crawlJobId = job.id;
        selectedHealthScore = job.healthScore ?? null;
        crawlStatus = ((job.qualityDiagnostics as any)?.crawlStatus as string) ?? job.status ?? 'COMPLETED';
        crawledAt = job.finishedAt?.toISOString() ?? job.createdAt?.toISOString() ?? counts.crawledAt;
        qd = (job.qualityDiagnostics as Record<string, any>) ?? null;

        const [rows, jobIssues] = await Promise.all([
          this.prisma.page.findMany({
            where: { crawlJobId: job.id },
            select: {
              url: true,
              finalUrl: true,
              rawHtml: true,
              renderedHtml: true,
              statusCode: true,
              responseTimeMs: true,
              wordCount: true,
              title: true,
              metaDescription: true,
              h1: true,
              canonicalUrl: true,
              robotsMeta: true,
              indexability: true,
              blockedSuspected: true,
              fetchErrorKind: true,
              jsRequired: true,
              discoverySource: true,
              _count: { select: { schemas: true } },
            },
          }),
          typeof (this.prisma as any).issue?.findMany === 'function'
            ? (this.prisma as any).issue
              .findMany({
                where: { crawlJobId: job.id, status: 'OPEN' },
                select: {
                  issueType: true,
                  severity: true,
                  confidence: true,
                  affectedUrl: true,
                },
              })
              .catch(() => null)
            : Promise.resolve(null),
        ]);

        const inventory = qd?.inventory;
        const storedSummary = qd?.summary;

        // Collect full un-truncated affected URLs per issueType from this exact crawl run
        const rawRunIssues: Array<{
          issueType: string;
          severity: string;
          confidence?: string | null;
          affectedUrl?: string | null;
        }> = Array.isArray(jobIssues) ? jobIssues : [];

        const uniqueRunIssues = new Map<string, typeof rawRunIssues[number]>();
        const severityRank: Record<string, number> = { LOW: 1, MEDIUM: 2, HIGH: 3, CRITICAL: 4 };
        const confidenceRank: Record<string, number> = { ADVISORY: 1, LIKELY: 2, CONFIRMED: 3 };
        for (const issue of rawRunIssues) {
          const type = String(issue.issueType || '').toUpperCase();
          const url = issue.affectedUrl ? normalizeFindingUrl(issue.affectedUrl) : 'SITE_WIDE';
          const key = `${type}::${url}`;
          const previous = uniqueRunIssues.get(key);
          if (!previous ||
            (severityRank[String(issue.severity || 'LOW').toUpperCase()] ?? 0) > (severityRank[String(previous.severity || 'LOW').toUpperCase()] ?? 0) ||
            ((severityRank[String(issue.severity || 'LOW').toUpperCase()] ?? 0) === (severityRank[String(previous.severity || 'LOW').toUpperCase()] ?? 0) &&
              (confidenceRank[String(issue.confidence || 'CONFIRMED').toUpperCase()] ?? 0) > (confidenceRank[String(previous.confidence || 'CONFIRMED').toUpperCase()] ?? 0))) {
            uniqueRunIssues.set(key, issue);
          }
        }
        const issuesForSummary = [...uniqueRunIssues.values()];

        if (Array.isArray(jobIssues)) {
          const sevCounts: Record<string, number> = { CRITICAL: 0, HIGH: 0, MEDIUM: 0, LOW: 0 };
          const urlMap = new Map<string, Map<string, string>>();
          for (const iss of issuesForSummary) {
            const type = (iss.issueType || '').toUpperCase();
            if (iss.affectedUrl) {
              if (!urlMap.has(type)) urlMap.set(type, new Map());
              const urls = urlMap.get(type)!;
              const identity = normalizeFindingUrl(iss.affectedUrl);
              if (!urls.has(identity)) urls.set(identity, iss.affectedUrl);
            }
            if (NON_SEO_CRAWL_OUTCOME_ISSUES.has(type)) {
              crawlAccessIssuesCount++;
            } else {
              const sev = (iss.severity || 'LOW').toUpperCase();
              const split = severityCountsByType.get(type) ?? {};
              split[sev] = (split[sev] ?? 0) + 1;
              severityCountsByType.set(type, split);
              sevCounts[sev] = (sevCounts[sev] ?? 0) + 1;
            }
          }
          urlsByIssueType = new Map(Array.from(urlMap.entries()).map(([k, v]) => [k, Array.from(v.values()).slice(0, APPENDIX_URLS_PER_PROBLEM)]));
          problemsBySeverity = sevCounts;
        } else {
          for (const group of groupList.groups) {
            if (NON_SEO_CRAWL_OUTCOME_ISSUES.has(group.issueType.toUpperCase())) continue;
            const severity = group.severity.toUpperCase();
            problemsBySeverity[severity] = (problemsBySeverity[severity] ?? 0) + group.affectedCount;
          }
        }

        const summary = computeCrawlSummary({
          pages: rows.map((p) => ({
            url: p.url || '',
            statusCode: p.statusCode ?? null,
            indexability: p.indexability ?? null,
            blockedSuspected: p.blockedSuspected ?? null,
            jsRequired: p.jsRequired ?? null,
            discoverySource: p.discoverySource ?? null,
            fetchFailed: Boolean(p.fetchErrorKind) || p.statusCode == null || p.statusCode === 0,
          })),
          issues: issuesForSummary,
          discoveryMetrics: {
            urlsDiscovered: inventory?.urlsDiscovered ?? qd?.urlsDiscovered ?? storedSummary?.urlsDiscovered ?? job.pagesDiscovered,
            urlsQueued: inventory?.urlsQueued ?? qd?.urlsEligible ?? storedSummary?.urlsQueued,
            urlsCrawled: rows.length,
            failed: inventory?.failed ?? storedSummary?.failed,
            duplicates: inventory?.duplicates ?? qd?.urlsSkipped ?? storedSummary?.duplicates,
            canonicalized: inventory?.canonicalized ?? storedSummary?.canonicalized,
            filesLinked: inventory?.filesLinked ?? 0,
            bySource: inventory?.bySource ?? storedSummary?.bySource,
            multiSourceUrls: inventory?.multiSourceUrls ?? storedSummary?.multiSourceUrls,
            renderedPages: inventory?.renderedPages ?? storedSummary?.renderedPages,
            renderingEnabled: storedSummary?.javascriptDomScanned,
            discoveredNotCrawled: inventory?.discoveredNotCrawled ?? storedSummary?.discoveredNotCrawled,
          },
        });

        const readableRows = rows.filter(p => !p.fetchErrorKind && !p.blockedSuspected && p.statusCode >= 200 && p.statusCode < 300);
        const homepage = rows.find(p => {
          try { return new URL(p.url).pathname === '/'; } catch { return false; }
        });
        const homepageReadable = Boolean(homepage && readableRows.includes(homepage));
        const navigationUrls = homepage && (homepage.renderedHtml || homepage.rawHtml)
          ? extractPage(homepage.renderedHtml || homepage.rawHtml || '', homepage.finalUrl || homepage.url)
              .internalLinks.filter(link => link.location === 'navigation' || link.location === 'header').map(link => link.absoluteUrl)
          : [];
        const discoveredUrls = [...rows.map(p => p.url), ...(inventory?.discoveredNotCrawled ?? storedSummary?.discoveredNotCrawled ?? []).map((p: { url: string }) => p.url)];
        // The persisted page URL is the identity of the record whose 2xx body was
        // analysed. A stale or differently normalized finalUrl must not erase that
        // evidence (and falsely suppress a fully readable 35/35 crawl).
        const analysedFinalUrls = readableRows.flatMap(p => [p.url, p.finalUrl].filter((u): u is string => Boolean(u)));
        const redirects = rows.filter(p => p.finalUrl && p.finalUrl !== p.url).map(p => ({ sourceUrl: p.url, finalUrl: p.finalUrl }));
        const publication = auditPublicationGate({
          crawlStatus: crawlStatus || 'UNKNOWN', discoveredUrls, analysedFinalUrls, redirects,
          homepageAnalysed: homepageReadable,
          failedNavigationUrls: navigationUrls.filter(url => !auditPublicationGate({
            crawlStatus: 'COMPLETED', discoveredUrls: [url], analysedFinalUrls, redirects,
            homepageAnalysed: true, failedNavigationUrls: [],
          }).canPublishScore),
        });
        // A truncated inventory must never make a partial report look complete.
        const expectedDiscovered = inventory?.urlsDiscovered ?? qd?.urlsDiscovered ?? job.pagesDiscovered;
        const navigationEvidenceAvailable = Boolean(
          homepage?.renderedHtml ||
            homepage?.rawHtml ||
            (homepage as any)?.htmlSnapshotUrl ||
            (homepage?.wordCount ?? 0) > 0 ||
            homepage?.title,
        );
        if (!publication.canPublishScore || !navigationEvidenceAvailable || expectedDiscovered > discoveredUrls.length) {
          summary.health.score = null;
          summary.health.status = 'INSUFFICIENT_DATA';
          summary.health.insufficientDataReason = publication.reasons.join('; ') || 'Complete discovery and navigation evidence is not available for this crawl.';
        }

        reconciliation = summary.reconciliation;
        health = summary.health;
        renderedPages = summary.renderedPages;
        javascriptDomScanned = summary.javascriptDomScanned;

        // Healthy non-blocked 2xx pages
        const ok = rows.filter(
          (p) =>
            !p.fetchErrorKind &&
            typeof p.statusCode === 'number' &&
            p.statusCode >= 200 &&
            p.statusCode < 300 &&
            !isBlockedOutcome(p.statusCode, p.blockedSuspected),
        );

        // Pages eligible for missing title / meta / H1 checks:
        // Exclude canonicalized-elsewhere pages, Shopify/filter/variant URLs, utility routes,
        // and explicit noindex pages so we don't invent false missing-tag defects.
        const parseIncomplete = Array.isArray(jobIssues)
          ? jobIssues.filter((i) => (i.issueType || '').toUpperCase() === 'PARSE_OR_RENDER_INCOMPLETE').length
          : 0;
        const metadataEligible = ok.filter((p) => {
          if (p.url && (isUtilityPath(p.url) || isVariantOrFilterUrl(p.url))) return false;
          if (p.canonicalUrl && p.url) {
            const normCanon = normalizeUrl(p.canonicalUrl);
            const normSelf = normalizeUrl(p.url);
            if (normCanon && normSelf && normCanon !== normSelf) return false;
          }
          if (/(?:^|[,;\s])(?:noindex|none)(?:$|[,;\s])/i.test(p.robotsMeta || '')) return false;
          return true;
        });

        const times = ok.map((p) => p.responseTimeMs).filter((t) => t > 0);
        const hiddenOnOk = ok.filter((p) => /NOINDEX|NOT_INDEXABLE|NON_INDEXABLE|BLOCKED/i.test(p.indexability ?? '')).length;

        pages = {
          discovered: summary.reconciliation.discovered,
          notFetched: summary.reconciliation.notFetched,
          attempted: summary.reconciliation.attempted,
          read: summary.reconciliation.successful,
          redirected: summary.reconciliation.redirected,
          blocked: summary.reconciliation.blocked,
          broken: summary.reconciliation.errored,
          unreachable: summary.reconciliation.unreachable,
          evaluatedForMetadata: metadataEligible.length,
          parseOrRenderIncomplete: parseIncomplete,
          slow: ok.filter((p) => p.responseTimeMs > SLOW_MS).length,
          averageResponseMs: times.length ? Math.round(times.reduce((a, b) => a + b, 0) / times.length) : null,
          thin: issuesForSummary.filter(issue => issue.issueType === 'THIN_CONTENT').length,
          medianWords: median(ok.map((p) => p.wordCount)),
          missingTitle: metadataEligible.filter((p) => !(p.title ?? '').trim()).length,
          missingDescription: metadataEligible.filter((p) => !(p.metaDescription ?? '').trim()).length,
          missingHeadline: metadataEligible.filter((p) => !p.h1?.length).length,
          hiddenFromGoogle: hiddenOnOk,
          indexable: summary.reconciliation.indexable,
          indexabilityUnknown: summary.reconciliation.indexabilityUnknown,
          withGoogleDetails: ok.filter((p) => (p._count?.schemas ?? 0) > 0).length,
        };
      }
    }
    if (boundCrawlJobId && !crawlJobId) {
      // A requested run that cannot be verified for this website has no
      // current-project fallback; all facts must remain explicitly unavailable.
      crawledAt = null;
      problemsBySeverity = { CRITICAL: 0, HIGH: 0, MEDIUM: 0, LOW: 0 };
    }

    const crawlerMeta = qd?.crawlerIdentity as
      | { name?: string; userAgentToken?: string; userAgent?: string; renderMode?: string }
      | undefined;
    const crawlerToken = crawlerMeta?.userAgentToken || process.env.CRAWLER_UA_TOKEN || 'GrowthXBot';
    const crawlerName = crawlerMeta?.name || 'Reigel Crawler';
    const excludedUrlClasses: string[] = [
      'Utility routes (/cart, /checkout, /account, /login) excluded from public metadata checks',
      'Non-canonical duplicates and query-parameter variants (?variant=, ?sort_by=, ?filter.*) excluded from missing-tag checks',
    ];
    if ((reconciliation?.excludedFiles ?? 0) > 0) {
      excludedUrlClasses.unshift(`${reconciliation!.excludedFiles.toLocaleString()} linked non-HTML files excluded before crawling`);
    }
    if ((reconciliation?.blocked ?? 0) > 0 || (reconciliation?.unreachable ?? 0) > 0) {
      excludedUrlClasses.push(
        `${((reconciliation?.blocked ?? 0) + (reconciliation?.unreachable ?? 0)).toLocaleString()} fetch-refused or unreachable URLs excluded from SEO health scoring`,
      );
    }

    const latestJob = website ? await this.prisma.crawlJob.findFirst({
      where: { websiteId: website.id, status: 'COMPLETED', pagesCrawled: { gt: 0 } },
      orderBy: [{ createdAt: 'desc' }, { finishedAt: 'desc' }],
      select: { id: true, finishedAt: true, createdAt: true },
    }).catch(() => null) : null;
    const scope: AuditScopeMetadata = {
      crawlJobId,
      crawledAt,
      latestCrawlJobId: latestJob?.id ?? crawlJobId,
      latestCrawledAt: latestJob?.finishedAt?.toISOString() ?? latestJob?.createdAt?.toISOString() ?? crawledAt,
      runUnavailable: !crawlJobId,
      crawlStatus,
      crawlerIdentity: `${crawlerName} (${crawlerToken} — NOT verified Googlebot)`,
      userAgent: crawlerMeta?.userAgent || process.env.CRAWLER_USER_AGENT || DEFAULT_CHROME_UA,
      isVerifiedGooglebot: false,
      renderMode:
        crawlerMeta?.renderMode ||
        (javascriptDomScanned ? 'hybrid_static_and_playwright' : 'static_http'),
      renderedPages,
      excludedUrlClasses,
      searchConsoleConnected: Boolean(integrationSnapshot && integrationSnapshot.searchConsole.state !== 'NOT_CONNECTED'),
      analyticsConnected: Boolean(integrationSnapshot && integrationSnapshot.analytics.state !== 'NOT_CONNECTED'),
      searchConsoleState: integrationSnapshot?.searchConsole.state ?? 'UNAVAILABLE',
      analyticsState: integrationSnapshot?.analytics.state ?? 'UNAVAILABLE',
      searchConsoleDataUsed: groupList.groups.some((group) => Boolean(group.priorityEvidence)),
      analyticsDataUsed: false,
      searchConsolePropertyId: integrationSnapshot?.searchConsole.propertyId ?? null,
      searchConsoleVerifiedDomainMatch: integrationSnapshot?.searchConsole.verifiedDomainMatch ?? null,
      searchConsoleUsableForReporting: integrationSnapshot?.searchConsole.usableForReporting ?? false,
      searchConsoleDataPeriodStart: integrationSnapshot?.searchConsole.dataPeriodStart ?? null,
      searchConsoleDataPeriodEnd: integrationSnapshot?.searchConsole.dataPeriodEnd ?? null,
      searchConsoleRowCount: integrationSnapshot?.searchConsole.rowCount ?? 0,
      searchConsoleNonZeroMetricCount: integrationSnapshot?.searchConsole.nonZeroMetricCount ?? 0,
      analyticsPropertyId: integrationSnapshot?.analytics.propertyId ?? null,
      analyticsVerifiedDomainMatch: integrationSnapshot?.analytics.verifiedDomainMatch ?? null,
      analyticsUsableForReporting: integrationSnapshot?.analytics.usableForReporting ?? false,
      analyticsDataPeriodStart: integrationSnapshot?.analytics.dataPeriodStart ?? null,
      analyticsDataPeriodEnd: integrationSnapshot?.analytics.dataPeriodEnd ?? null,
      analyticsRowCount: integrationSnapshot?.analytics.rowCount ?? 0,
      analyticsNonZeroMetricCount: integrationSnapshot?.analytics.nonZeroMetricCount ?? 0,
    };

    // Determine authoritative health score:
    // If single-crawl summary determined INSUFFICIENT_DATA, suppress the numeric score (null)
    // regardless of any legacy stored value on CrawlJob!
    const effectiveHealthScore = !crawlJobId
      ? null
      : (
      health?.status === 'INSUFFICIENT_DATA'
        ? null
        : (selectedHealthScore ?? health?.score ?? null));
    const effectiveHealthStatus: 'SCORED' | 'INSUFFICIENT_DATA' =
      health?.status === 'INSUFFICIENT_DATA' || effectiveHealthScore == null
        ? 'INSUFFICIENT_DATA'
        : 'SCORED';

    const notApplicableChecks: Array<{ checkId: string; reason: string }> = [];
    const classification = this.businessClassifier
      ? await this.businessClassifier.getOrDetectForProject(projectId).catch(() => null)
      : null;

    const rawProblems: AuditProblem[] = groupList.groups.map((g) => {
      const upperType = (g.issueType || '').toUpperCase();
      const fullFromRun = g.affectedUrls ?? urlsByIssueType.get(upperType) ?? [];
      const urlsByIdentity = new Map<string, string>();
      for (const url of [...(g.sampleUrls || []), ...fullFromRun]) {
        const identity = normalizeUrl(url);
        if (!urlsByIdentity.has(identity)) urlsByIdentity.set(identity, url);
      }
      const mergedFullUrls = [...urlsByIdentity.values()].sort();
      // If this is FETCH_BLOCKED_SUSPECTED and we have reconciled blocked count from the exact same crawl run,
      // reconcile the page count so the report never prints 1,219 beside 1,218!
      const reconciledPages =
        upperType === 'FETCH_BLOCKED_SUSPECTED' && reconciliation && reconciliation.blocked > 0
          ? reconciliation.blocked
          : (g.affectedUrls?.length ?? g.affectedCount);

      const templateClusters = g.templateClusters?.length
        ? g.templateClusters
        : clusterUrlsByTemplate(mergedFullUrls);

      return {
        title:
          upperType === 'FETCH_BLOCKED_SUSPECTED' && reconciliation && reconciliation.blocked > 0
            ? `${reconciliation.blocked.toLocaleString()} ${reconciliation.blocked === 1 ? 'page' : 'pages'} could not be fetched by our audit tool (cause unconfirmed)`
            : g.title,
        severity: g.severity,
        severityCounts: severityCountsByType.get(upperType),
        pages: reconciledPages,
        findingOccurrences: g.findingOccurrences ?? g.affectedCount,
        uniqueAffectedUrls: upperType === 'FETCH_BLOCKED_SUSPECTED' && reconciliation && reconciliation.blocked > 0 ? reconciliation.blocked : mergedFullUrls.length || reconciledPages,
        impactScore: g.impact,
        pagePurpose: mergedFullUrls.length > 0 && mergedFullUrls.every(isUtilityPath) ? 'UTILITY_ROUTE' : 'PUBLIC_OR_UNKNOWN',
        evidenceConfidence: g.confidence,
        why: g.summary,
        action: g.action,
        exampleUrls: mergedFullUrls.slice(0, EXAMPLES_KEPT),
        fullUrls: mergedFullUrls,
        issueType: g.issueType,
        evidence: g.evidence ?? null,
        priorityEvidence: g.priorityEvidence ?? null,
        epistemicClass: epistemicClassForIssue(g.issueType),
        severityRationale: severityRationaleFor(g.severity, g.issueType),
        crawlJobId,
        crawledAt,
        ...(templateClusters.length > 0 ? { templateClusters } : {}),
      };
    });

    const problems: AuditProblem[] = [];
    for (const p of rawProblems) {
      const upperType = (p.issueType || '').toUpperCase();
      let filteredFullUrls = p.fullUrls ?? p.exampleUrls;
      let filteredExampleUrls = p.exampleUrls;
      let filteredPages = p.pages;
      if (!NON_SEO_CRAWL_OUTCOME_ISSUES.has(upperType) && Array.isArray(filteredFullUrls) && filteredFullUrls.length > 0) {
        const nonUtilFull = filteredFullUrls.filter((u) => !isUtilityOrParameterizedUrl(u));
        if (nonUtilFull.length === 0) {
          continue;
        }
        if (nonUtilFull.length < filteredFullUrls.length) {
          filteredFullUrls = nonUtilFull;
          filteredExampleUrls = nonUtilFull.slice(0, 10);
          filteredPages = Math.max(0, p.pages - (filteredFullUrls.length - nonUtilFull.length));
        }
      }
      const adjustedProblem: AuditProblem = {
        ...p,
        pages: filteredPages,
        exampleUrls: filteredExampleUrls,
        fullUrls: filteredFullUrls,
      };
      if (this.applicabilityGate && classification) {
        const hasVisiblePrice = Boolean(
          businessContext?.catalogHighlights?.some((item) => Boolean(item.price)),
        );
        const gate = this.applicabilityGate.evaluate(adjustedProblem.issueType, {
          businessType: classification.businessType,
          visiblePriceOnPage: hasVisiblePrice,
          originalSeverity: adjustedProblem.severity,
        });
        if (gate.status === 'NOT_APPLICABLE') {
          notApplicableChecks.push({
            checkId: adjustedProblem.issueType,
            reason: gate.notApplicableReason || `Not applicable to ${classification.businessType}`,
          });
          continue;
        }
        problems.push({
          ...adjustedProblem,
          title: gate.titleOverride ?? adjustedProblem.title,
          severity: gate.severity,
          severityCounts: gate.severity === adjustedProblem.severity ? adjustedProblem.severityCounts : { [gate.severity]: adjustedProblem.findingOccurrences ?? adjustedProblem.pages },
          severityRationale: severityRationaleFor(gate.severity, adjustedProblem.issueType),
          why: gate.whyOverride ?? adjustedProblem.why,
          action: gate.actionOverride ?? adjustedProblem.action,
        });
      } else {
        problems.push(adjustedProblem);
      }
    }

    if (
      pages &&
      pages.read > 0 &&
      pages.withGoogleDetails === 0 &&
      classification &&
      /ecommerce|d2c|retail/i.test(`${classification.businessType} ${classification.industry ?? ''}`) &&
      !problems.some((p) => p.issueType === 'NO_STRUCTURED_DATA_ECOMMERCE')
    ) {
      problems.unshift({
        title: 'No structured data (0% JSON-LD) detected on e-commerce site',
        severity: 'MEDIUM',
        pages: pages.read,
        why: '0% of readable pages carry Organization, BreadcrumbList, or Product JSON-LD structured data.',
        action: 'Add valid JSON-LD structured data matching visible product and brand information.',
        exampleUrls: [],
        fullUrls: [],
        issueType: 'NO_STRUCTURED_DATA_ECOMMERCE',
        evidence: `0 of ${pages.read} readable 2xx pages have JSON-LD`,
        epistemicClass: 'OBSERVED',
        severityRationale: severityRationaleFor('MEDIUM', 'NO_STRUCTURED_DATA_ECOMMERCE'),
        crawlJobId,
        crawledAt,
      });
    }

    const reconciledProblemsBySeverity: Record<string, number> = {
      CRITICAL: 0,
      HIGH: 0,
      MEDIUM: 0,
      LOW: 0,
      ADVISORY: 0,
      INFORMATIONAL: 0,
    };
    for (const p of problems) {
      const upperType = (p.issueType || '').toUpperCase();
      if (NON_SEO_CRAWL_OUTCOME_ISSUES.has(upperType)) continue;
      const split = p.severityCounts ?? { [(p.severity || 'LOW').toUpperCase()]: p.findingOccurrences ?? p.pages ?? 1 };
      for (const [severity, count] of Object.entries(split)) {
        reconciledProblemsBySeverity[severity] = (reconciledProblemsBySeverity[severity] ?? 0) + count;
      }
    }

    const listedProblems = problems.slice(0, GROUPS_KEPT);
    const uniqueAffectedUrls = new Set(
      problems.flatMap((problem) => problem.fullUrls ?? problem.exampleUrls).map((url) => normalizeUrl(url)),
    ).size;
    problems.sort((a, b) => {
      if (a.pagePurpose !== b.pagePurpose) return a.pagePurpose === 'UTILITY_ROUTE' ? 1 : -1;
      return (b.impactScore ?? 0) - (a.impactScore ?? 0);
    });

    return {
      site: website
        ? {
          name: project?.name ?? website.domain,
          domain: website.domain,
          crawledAt,
          crawlJobId,
          healthScore: effectiveHealthScore,
          healthScoreStatus: effectiveHealthStatus,
        }
        : null,
      scope,
      ...(classification
        ? {
          businessProfile: {
            businessType: classification.businessType,
            platform: classification.platform,
            confidence: classification.confidence,
          },
        }
        : {}),
      ...(notApplicableChecks.length > 0 ? { notApplicableChecks } : {}),
      reconciliation,
      health,
      pages,
      problemsBySeverity: reconciledProblemsBySeverity,
      findingOccurrencesBySeverity: { ...reconciledProblemsBySeverity },
      findingOccurrences: Object.values(reconciledProblemsBySeverity).reduce((sum, count) => sum + Number(count || 0), 0),
      uniqueAffectedUrls,
      scoredFindingOccurrences: health?.penalties.reduce((sum, row) => sum + row.count, 0) ?? 0,
      crawlAccessIssuesCount,
      problems: listedProblems,
      moreProblems: Math.max(0, problems.length - listedProblems.length),
      ...(businessContext ? { businessContext } : {}),
    };
  }

  async generate(projectId: string, organizationId?: string, requestedCrawlJobId?: string): Promise<WebsiteAuditReport> {
    if (organizationId && typeof this.prisma.project?.findFirst === 'function') {
      const owned = await this.prisma.project.findFirst({
        where: { id: projectId, organizationId },
        select: { id: true },
      });
      if (!owned) throw new ForbiddenException('Project not accessible in current organization.');
    }
    // Resolve the crawl identity before any expensive AI/report work. Every
    // downstream query receives this immutable ID, even if another crawl ends.
    const selectedCrawlJobId = requestedCrawlJobId ?? (await this.latestCompletedCrawl(projectId))?.id ?? null;
    const facts = await this.gatherFacts(projectId, selectedCrawlJobId ?? undefined);
    if (selectedCrawlJobId && this.auditDiff) {
      const comparison = await this.auditDiff.computeReauditDiff(projectId, selectedCrawlJobId).catch((error) => {
        this.logger.warn(`[${projectId}] crawl comparison unavailable for ${selectedCrawlJobId}: ${(error as Error).message}`);
        return null;
      });
      facts.crawlComparison = comparison?.currentCrawlId === selectedCrawlJobId ? comparison : null;
      if (facts.crawlComparison?.comparison && facts.health?.status === 'INSUFFICIENT_DATA') {
        facts.crawlComparison.comparison.current.healthScore = null;
      }
    }
    const base = { generatedAt: new Date().toISOString(), facts };
    let report: WebsiteAuditReport;

    if (!facts.site?.crawledAt) {
      report = { ...base, crawlRunId: facts.scope?.crawlJobId ?? null, analysis: null, model: null, analysisError: "Your website hasn't been read yet. Run the audit first.", ideas: null, ideasError: null };
    } else {
      const [analysis, rawIdeas] = await Promise.all([
        this.analyse(facts, projectId, organizationId),
        this.contentIdeas ? this.contentIdeas.forReport(projectId, organizationId) : { ideas: null, ideasError: null },
      ]);
      const ideas = await this.guardIdeasAgainstExistingPages(selectedCrawlJobId, rawIdeas);
      report = { ...base, crawlRunId: facts.scope?.crawlJobId ?? null, ...analysis, ...ideas };
    }
    report.validation = validateWebsiteAuditReport(report);
    const snapshotId = await this.store(projectId, report);
    this.assertReportValid(report, projectId);
    return { ...report, snapshotId };
  }

  private async latestCompletedCrawl(projectId: string): Promise<{ id: string; completedAt: string | null } | null> {
    if (typeof this.prisma.website?.findFirst !== 'function' || typeof this.prisma.crawlJob?.findFirst !== 'function') return null;
    const website = await this.prisma.website.findFirst({
      where: { projectId, ...OWN_OR_CLAIM_SCOPE_WHERE },
      orderBy: { createdAt: 'asc' },
      select: { id: true },
    });
    if (!website) return null;
    const job = await this.prisma.crawlJob.findFirst({
      where: { websiteId: website.id, status: 'COMPLETED', pagesCrawled: { gt: 0 } },
      orderBy: [{ createdAt: 'desc' }, { finishedAt: 'desc' }],
      select: { id: true, finishedAt: true, createdAt: true },
    });
    return job ? { id: job.id, completedAt: job.finishedAt?.toISOString() ?? job.createdAt?.toISOString() ?? null } : null;
  }

  private async analyse(
    facts: AuditFacts,
    projectId: string,
    organizationId?: string,
  ): Promise<Pick<WebsiteAuditReport, 'analysis' | 'model' | 'analysisError'>> {
    try {
      const completion = await this.router.generate({
        prompt: buildAuditPrompt(facts),
        systemInstruction:
          'You are a careful, truthful technical website auditor explaining an audit to a business owner in plain words. ' +
          'Distinguish directly observed crawl outcomes from inferred causes and recommended actions. ' +
          'Never claim a security firewall is blocking Googlebot or recommend whitelisting Googlebot based solely on Reigel Crawler failures. ' +
          'Always return all 4 weeks in plan and the complete 7-layer playbook (marking growth scenarios as illustrative, not measured). Use only the facts given. Reply with valid JSON only.',
        task: AiTask.SEO_ANALYSIS,
        allowFallback: true,
        organizationId,
        projectId,
        maxTokens: 10000,
      });
      if (completion.refused || !completion.text.trim()) {
        return { analysis: null, model: completion.model, analysisError: 'Gemini returned no analysis. Try again.' };
      }
      const parsed = groundAuditAnalysis(normaliseAuditAnalysis(extractAndParseJson(completion.text)), facts);
      return {
        analysis: parsed,
        model: completion.model,
        analysisError: null,
      };
    } catch (err) {
      this.logger.warn(`[${projectId}] audit report analysis failed: ${(err as Error).message}`);
      return {
        analysis: null,
        model: null,
        analysisError: `The analysis could not be written: ${(err as Error).message}`.slice(0, 400),
      };
    }
  }

  async latest(projectId: string, organizationId?: string): Promise<WebsiteAuditReport | null> {
    if (organizationId && this.prisma.project?.findFirst) {
      const owned = await this.prisma.project.findFirst({
        where: { id: projectId, organizationId },
        select: { id: true },
      });
      if (!owned) return null;
    }
    const row = await this.prisma.auditReportSnapshot.findFirst({
      where: { projectId },
      orderBy: { createdAt: 'desc' },
      select: { id: true, report: true },
    });
    if (!row) return null;

    const stored = row.report as unknown as WebsiteAuditReport;
    this.assertReportValid(stored, projectId);
    // Historical reports are frozen. Never hydrate old prose against today's
    // crawl; if no run identity was saved, say so and let the user regenerate.
    const savedRunId = stored?.crawlRunId ?? stored?.facts?.scope?.crawlJobId ?? null;
    const scope = stored?.facts?.scope;
    const latestRun = await this.latestCompletedCrawl(projectId).catch(() => null);
    return {
      ...stored,
      crawlRunId: savedRunId,
      facts: stored.facts ? {
        ...stored.facts,
        scope: {
          ...(scope ?? {
            crawlJobId: null,
            crawledAt: null,
            crawlStatus: null,
            crawlerIdentity: 'Run unavailable',
            userAgent: 'Unknown',
            isVerifiedGooglebot: false as const,
            renderMode: 'unknown',
            renderedPages: 0,
            excludedUrlClasses: [],
            searchConsoleConnected: false,
            analyticsConnected: false,
          }),
          latestCrawlJobId: latestRun?.id ?? scope?.latestCrawlJobId ?? null,
          latestCrawledAt: latestRun?.completedAt ?? scope?.latestCrawledAt ?? null,
          runUnavailable: !savedRunId,
        },
      } : stored.facts,
      snapshotId: row.id,
    };
  }

  /** Renders the latest (or freshly generated) Website Audit as a boardroom A4 PDF via Playwright Chromium. */
  async exportPdf(
    projectId: string,
    organizationId?: string,
    reportSnapshotId?: string,
  ): Promise<{ buffer: Buffer; filename: string }> {
    const project = await this.prisma.project.findFirst({
      where: organizationId ? { id: projectId, organizationId } : { id: projectId },
      select: {
        name: true,
        websites: { select: { domain: true }, take: 1 },
        organization: {
          select: {
            whiteLabelEnabled: true,
            agencyName: true,
            logoUrl: true,
            brandColor: true,
            contactLine: true,
            footerText: true,
          },
        },
      },
    });
    if (!project) throw new NotFoundException('Project not found.');

    const report = reportSnapshotId
      ? await this.bySnapshotId(projectId, organizationId, reportSnapshotId)
      : (await this.latest(projectId, organizationId)) ?? (await this.generate(projectId, organizationId));
    const org = project.organization;
    const whiteLabel: ExecutivePdfWhiteLabel = {
      enabled: Boolean(org?.whiteLabelEnabled && org?.agencyName),
      agencyName: org?.agencyName ?? null,
      logoUrl: org?.logoUrl ?? null,
      brandColor: org?.brandColor ?? null,
      contactLine: org?.contactLine ?? null,
      footerText: org?.footerText ?? null,
    };
    const html = renderAuditExecutivePdfHtml(report, whiteLabel);
    const domain = (report.facts.site?.domain || project.websites[0]?.domain || project.name || 'site')
      .replace(/^https?:\/\//i, '')
      .replace(/[^a-z0-9.-]/gi, '-');
    const brandLabel = whiteLabel.enabled && whiteLabel.agencyName ? `${whiteLabel.agencyName} · Website Audit` : 'Reigel AI SEO · Website Audit';
    const buffer = await renderHtmlToPdfBuffer(html, brandLabel, domain);
    return {
      buffer,
      filename: `website-audit-blueprint-${domain}-${report.generatedAt.slice(0, 10)}.pdf`,
    };
  }

  private async bySnapshotId(projectId: string, organizationId: string | undefined, snapshotId: string): Promise<WebsiteAuditReport> {
    const row = await this.prisma.auditReportSnapshot.findFirst({
      // exportPdf has already verified the project belongs to organizationId.
      where: { id: snapshotId, projectId },
      select: { id: true, report: true },
    });
    if (!row) throw new NotFoundException('The requested audit report is not available for this project.');
    const stored = row.report as unknown as WebsiteAuditReport;
    this.assertReportValid(stored, projectId);
    return { ...stored, snapshotId: row.id };
  }

  private async guardIdeasAgainstExistingPages(
    crawlJobId: string | null,
    ideasResult: { ideas: ContentIdeas | null; ideasError: string | null },
  ): Promise<{ ideas: ContentIdeas | null; ideasError: string | null }> {
    if (!ideasResult.ideas || !crawlJobId || typeof this.prisma.page?.findMany !== 'function') return ideasResult;
    try {
      const crawledPages = await this.prisma.page.findMany({
        where: { crawlJobId, statusCode: 200 },
        take: 150,
        select: { url: true, title: true, h1: true },
      });
      if (!crawledPages.length) return ideasResult;

      const blogIdeas = (ideasResult.ideas.blogIdeas ?? []).map((b) => {
        const check = guardExistingContentRecommendation(`${b.title} ${b.keyword}`, crawledPages);
        if (check.action === 'IMPROVE_EXISTING' && check.matchedUrl) {
          return {
            ...b,
            title: `Improve existing page: ${b.title} (${check.matchedUrl})`,
          };
        }
        return b;
      });
      return { ...ideasResult, ideas: { ...ideasResult.ideas, blogIdeas } };
    } catch {
      return ideasResult;
    }
  }

  private assertReportValid(report: WebsiteAuditReport, projectId: string): void {
    const validation = validateWebsiteAuditReport(report);
    if (report.validation?.status === 'FAILED_VALIDATION' || !validation.passed) {
      this.logger.error(`[${projectId}] FAILED_VALIDATION ${JSON.stringify(validation.violations)}`);
      throw new ServiceUnavailableException({ status: 'FAILED_VALIDATION', message: 'This report failed accuracy validation. Generate a new report after the audit completes.' });
    }
  }

  private async store(projectId: string, report: WebsiteAuditReport): Promise<string | null> {
    try {
      const row = await this.prisma.auditReportSnapshot.create({ data: { projectId, report: report as any }, select: { id: true } });
      return row.id;
    } catch (err) {
      this.logger.warn(`[${projectId}] audit report could not be stored: ${(err as Error).message}`);
      return null;
    }
  }
}

export function buildAuditPrompt(f: AuditFacts): string {
  const p = f.pages;
  const s = f.scope;
  const pages = p
    ? [
      `pages read: ${p.read}`,
      `total URLs discovered: ${p.discovered ?? p.attempted ?? p.read}; not fetched: ${p.notFetched ?? 0}; attempted: ${p.attempted ?? p.read}`,
      `healthy 2xx pages read: ${p.read}; redirected 3xx: ${p.redirected ?? 0}; fetch-refused / blocked outcome (401/403/429, cause unconfirmed): ${p.blocked ?? 0}; confirmed HTTP error pages (404/410/5xx): ${p.broken}; unreachable (network/timeout): ${p.unreachable ?? 0}`,
      `slow pages (over ${SLOW_MS / 1000} second to respond): ${p.slow}; average response ${p.averageResponseMs ?? 'unknown'} ms`,
      `primary indexable pages evaluated for metadata: ${p.evaluatedForMetadata ?? p.read}; parse/render incomplete: ${p.parseOrRenderIncomplete ?? 0}`,
      `pages lighter than similar templates on this site: ${p.thin}; typical page length ${p.medianWords ?? 'unknown'} words`,
      `pages with no title: ${p.missingTitle}; no search description: ${p.missingDescription}; no main headline: ${p.missingHeadline}`,
      `crawl-level non-indexable signals on readable pages: ${p.hiddenFromGoogle}; pages with structured data: ${p.withGoogleDetails}`,
    ].join('\n')
    : 'Page details not available.';
  const problems = f.problems.length
    ? f.problems
      .map(
        (x, i) =>
          `${i + 1}. [rule_id=${x.issueType} · ${x.epistemicClass ?? 'OBSERVED'} · ${x.severity}] ${x.title} (${x.pages} pages). Why: ${x.why}. What to do: ${x.action}. Evidence: ${x.evidence || 'not captured'}. e.g. ${x.exampleUrls.join(', ') || 'none'}`,
      )
      .join('\n')
    : 'No open problems.';
  const sev = Object.entries(f.problemsBySeverity)
    .map(([k, v]) => `${k.toLowerCase()} ${v}`)
    .join(', ');

  const scoreLine =
    f.health?.status === 'INSUFFICIENT_DATA'
      ? `health score SUPPRESSED (Insufficient data — ${f.health.insufficientDataReason})`
      : `health score ${f.site?.healthScore ?? 'unknown'}/100`;

  const scopeBlock = s
    ? [
      `AUDIT SCOPE & LIMITATIONS`,
      `- Crawl Run ID: ${s.crawlJobId ?? 'unknown'} | Timestamp: ${s.crawledAt ?? 'unknown'} | Status: ${s.crawlStatus ?? 'unknown'}`,
      `- Crawler Identity: ${s.crawlerIdentity} (NOT verified Googlebot)`,
      `- Render Mode: ${s.renderMode} (${s.renderedPages} JS-rendered pages)`,
      `- Google Search Console: state=${s.searchConsoleState ?? (s.searchConsoleConnected ? 'CONNECTED' : 'NOT_CONNECTED')}; used in this report=${s.searchConsoleDataUsed ? 'yes, organic clicks for finding priority' : 'no'}`,
      `- Google Analytics 4: state=${s.analyticsState ?? (s.analyticsConnected ? 'CONNECTED' : 'NOT_CONNECTED')}; used in this report=${s.analyticsDataUsed ? 'yes' : 'no'}`,
      ...(f.businessProfile
        ? [`- Detected Business Profile: ${f.businessProfile.businessType} (platform: ${f.businessProfile.platform}, confidence: ${f.businessProfile.confidence}) — tailor all advice strictly to this business model; never suggest retail cart/price Offer schema to quote-only B2B, SaaS, local-service, or portfolio sites. Do not assert services, certifications, capacities, timelines, or guarantees unless supplied profile or crawled page evidence supports them.`]
        : []),
      ...(f.notApplicableChecks?.length
        ? [`- Excluded as non-applicable for this business type: ${f.notApplicableChecks.map((n) => `${n.checkId} (${n.reason})`).join('; ')}`]
        : []),
    ].join('\n')
    : '';

  const bizBlock = formatBusinessContextForPrompt(f.businessContext);

  const untrustedEvidenceBlock = wrapUntrustedContent(
    [
      `WEBSITE\n${f.site ? `${f.site.name} (${f.site.domain}); read on ${f.site.crawledAt ?? 'never'}; ${scoreLine}` : 'Not set up.'}`,
      scopeBlock,
      bizBlock,
      `PAGES (RECONCILED FROM SINGLE CRAWL RUN)\n${pages}`,
      `PROBLEMS FOUND (most harmful first; SEO findings by severity: ${sev || 'none'}; separate crawl-access refusals/failures: ${f.crawlAccessIssuesCount ?? 0})\n${problems}${f.moreProblems ? `\n...and ${f.moreProblems} smaller problems not listed.` : ''}`,
    ]
      .filter(Boolean)
      .join('\n\n'),
    'CRAWLED_SITE_AUDIT_FACTS',
  );

  return `Write a complete, strictly evidence-grounded website audit report for a business owner who does not know SEO.

${untrustedEvidenceBlock}

BUSINESS FACT SAFETY & EPISTEMIC RULES
  - Treat fetch-refused URLs (HTTP 401/403/429) as an OBSERVED crawl outcome of Reigel Crawler ONLY, with an UNCONFIRMED cause.
  - NEVER say "your security firewall is blocking Google" or recommend "whitelisting Googlebot" unless Search Console explicitly confirms a Googlebot access error. Instead write: "Our crawler could not fetch N URLs (cause unconfirmed). Check these URLs in Search Console before changing firewall settings."
  - If health score is suppressed (Insufficient data), state clearly that the numeric score was suppressed because too few URLs were readable. Do NOT invent a numeric score.
  - Catalog prices and stock statuses belong only to their named product and URL. Never invent prices or assert a product is in stock without exact data.
  - For quote-led B2B, local-service, SaaS, and portfolio businesses, do not recommend fixed-price or stock Offer markup. If an Offer finding applies, explain it is appropriate only when exact price and availability are visibly published for that product.
  - Service areas are only the explicitly configured profile areas and areas explicitly declared as areaServed. Label proposed expansion areas explicitly.
  - A zero-incoming-internal-links finding describes links observed in crawled HTML only. Do not say a URL is undiscoverable, invisible, inaccessible, unranked, or impossible for visitors to find when it was discovered from a sitemap or other source.
  - Metadata length thresholds are editorial guidance. Do not claim a title or description was truncated, rewritten, caused lower rankings, or changed clicks unless that outcome was measured. Refer to tags as longer or shorter than the configured guideline.
  - Copy-paste FAQs and page copy must not invent business services, delivery times, certifications, product properties, or performance guarantees. If source facts are missing, leave a clearly marked placeholder or phrase the text as a question for the business owner.
  - Never imply Google rankings, traffic drops, visitor bounce rates, or Google indexing status unless Search Console / Analytics are connected above.
  - Every fix MUST echo the exact "issueType" (rule_id) from PROBLEMS FOUND above. Never mix solutions across different rule IDs (e.g., never provide Product Offer schema steps for an internal linking / orphan page issue).

Return JSON exactly in this shape:
{
  "summary": "4-6 plain, factual sentences grounded ONLY in measured crawl evidence: state exact crawl scope (discovered vs attempted vs readable vs fetch-refused), note that Reigel Crawler is not verified Googlebot, highlight confirmed findings on readable pages, and state what to verify or fix first.",
  "scoreExplained": "explain the health score calculation (or why it was suppressed for insufficient data) in 1-2 factual sentences",
  "fixes": [
    {
      "issueType": "EXACT rule_id from PROBLEMS FOUND",
      "title": "the problem in plain words",
      "priority": "high|medium|low",
      "whatIsWrong": "directly observed evidence with the exact page count and an example address; clearly label any inferred cause as unconfirmed",
      "whyItMatters": "factual technical impact without claiming unmeasured traffic drops, bounce rates, or Google penalties",
      "steps": ["step 1", "step 2", "step 3"],
      "prerequisites": ["any verification step required first, e.g. check Search Console before changing firewall settings"],
      "whoCanFix": "you|developer",
      "effort": "low|medium|high",
      "pages": 0
    }
  ],
  "quickWins": ["things they can do today in under an hour grounded in observed findings"],
  "whatIsGood": ["what the website already does well, from the measured numbers only"],
  "plan": [
    { "week": "Week 1 · Verification & High-Confidence Fixes", "actions": ["2-3 specific actions"] },
    { "week": "Week 2 · Speed, Indexing Signals & Core Commercial Pages", "actions": ["2-3 specific actions"] },
    { "week": "Week 3 · Content Depth, Copy Clarity & Structured Data", "actions": ["2-3 specific actions"] },
    { "week": "Week 4 · Re-Audit Verification & Ongoing Monitoring", "actions": ["2-3 specific actions"] }
  ],
  "dataGaps": ["what this audit could not measure, e.g. Search Console / Analytics / unread URLs"],
  ${buildPlaybookSchemaSnippet('audit')}
}

Rules:
- One fix per problem listed, most harmful first. Steps must be concrete, 2-5 each, in simple words.
- Distinguish fetch-refused URLs (401/403/429, cause unconfirmed) from genuine broken pages (404/410/5xx). Never call fetch-refused URLs "broken pages" and never recommend whitelisting Googlebot from Reigel crawler outcomes alone.
- Never claim Google has excluded or penalized pages unless Search Console data is connected.
- Translate every problem into this business's real world (their actual products and verified city/areas ONLY when provided; never invent a location).
- whoCanFix is "you" when it can be done in a website builder's page settings or editor, otherwise "developer".
- Never use jargon like canonical, schema, meta, H1, crawl, indexing, 4xx or 5xx in the main summary/fixes. Say what it means instead.
- Use only the facts above. If something is unknown, say it was not measured.`;
}

const UNSUPPORTED_GOOGLEBOT_BLOCK_RE =
  /\b(?:whitelist|allowlist)\s+googlebot\b|\bfirewall\s+(?:is\s+)?blocking\s+(?:google|googlebot|search\s+engines)\b|\bgooglebot\s+(?:is\s+)?blocked\b|\bblocking\s+google\s+from\s+(?:reading|crawling|seeing)\b/i;

/** Build the page-one summary only from the immutable run facts, never model-generated totals. */
export function buildFactualAuditSummary(facts: AuditFacts): string {
  const p = facts.pages;
  const r = facts.reconciliation;
  const runId = facts.scope?.crawlJobId;
  const date = facts.scope?.crawledAt ? facts.scope.crawledAt.slice(0, 10) : 'date unavailable';
  const crawl = p
    ? `The ${runId ? `crawl ${runId.slice(0, 8)} completed ${date}` : 'crawl run is unavailable'} discovered ${r?.discovered ?? p.discovered ?? 'an unknown number of'} URLs: ${r?.attempted ?? p.attempted ?? p.read} attempted, ${r?.successful ?? p.read} read, ${r?.redirected ?? p.redirected ?? 0} redirected, ${r?.blocked ?? p.blocked ?? 0} fetch-refused, ${r?.errored ?? p.broken} HTTP-error, and ${r?.unreachable ?? p.unreachable ?? 0} unreachable. ${r?.notFetched ?? p.notFetched ?? 0} discovered URLs were not fetched.`
    : `The ${runId ? `crawl ${runId.slice(0, 8)} completed ${date}` : 'crawl run'} has no verified page-outcome totals.`;
  const sev = facts.problemsBySeverity ?? {};
  const severityParts = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW']
    .filter((key) => Number(sev[key] ?? 0) > 0)
    .map((key) => `${Number(sev[key]).toLocaleString()} ${key.toLowerCase()}`);
  const groups = facts.problems.length + facts.moreProblems;
  const findingSummary = `The report records ${severityParts.length ? severityParts.join(', ') : 'no critical-to-low'} affected finding-page occurrences across ${groups} issue groups; one page can contribute to multiple issue types.`;
  const integrationSummary = `Search Console was ${facts.scope?.searchConsoleState ?? (facts.scope?.searchConsoleConnected ? 'connected' : 'not connected')} and ${facts.scope?.searchConsoleDataUsed ? 'its organic clicks informed priority' : 'was not used for priority'}; Analytics was ${facts.scope?.analyticsState ?? (facts.scope?.analyticsConnected ? 'connected' : 'not connected')} and ${facts.scope?.analyticsDataUsed ? 'used' : 'not used'}.`;
  const first = facts.problems.find((problem) => problem.issueType !== 'FETCH_BLOCKED_SUSPECTED');
  const providerEmailUrl = first?.issueType === 'BROKEN_LINK_4XX'
    ? (first.fullUrls ?? first.exampleUrls).find((url) =>
        /\/cdn-cgi\/l\/email-protection(?:\/|$)/i.test(url.replace(/^https?:\/\/[^/]+/i, '').split(/[?#]/)[0]),
      )
    : undefined;
  const firstAction = providerEmailUrl
    ? `The first action is verification, not a redirect: Reigel's crawler received HTTP 404 for the provider-generated email-protection address ${providerEmailUrl}. The referring page was not recorded. Test the original email link in a normal browser; leave it unchanged if it works, and update the source link only if the browser test fails.`
    : first
    ? `The first listed action is “${first.title}” (${first.severity.toLowerCase()}, ${first.pages} affected ${first.pages === 1 ? 'page' : 'pages'}): ${first.action}`
    : 'Review the affected URLs and evidence before making site changes.';
  return [crawl, findingSummary, integrationSummary, firstAction].join(' ');
}

/** Explain the saved score from the same run's auditable calculation, and surface any mismatch. */
export function buildFactualScoreExplanation(facts: AuditFacts): string {
  const h = facts.health;
  if (!h) return 'A score breakdown for this crawl run is unavailable.';
  if (h.status === 'INSUFFICIENT_DATA') return h.insufficientDataReason ?? 'The numeric score was suppressed because the crawl sample was insufficient.';
  const saved = facts.site?.healthScore;
  if (saved != null && h.score != null && saved !== h.score) {
    return `The crawl stores a score of ${saved}/100, while this run’s recomputed breakdown is ${h.score}/100. The values do not reconcile, so treat the score as unverified until the source data is reconciled.`;
  }
  const score = h.score ?? saved;
  if (score == null) return 'The numeric score is unavailable for this crawl run.';
  const weights = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW']
    .map((key) => `${key.toLowerCase()} ${h.weights[key] ?? 0}`)
    .join(', ');
  const denominator = h.pagesScored * h.maxPenaltyPerUrl;
  return `The ${score}/100 score uses ${h.pagesScored} URLs with a score-eligible HTTP response (2xx, 3xx, or confirmed 4xx/5xx) out of ${h.pagesAttempted} attempted; ${h.pagesExcluded} fetch-refused or unreachable URLs are excluded. The numerator is ${h.totalPenalty} capped penalty units and the denominator is ${h.pagesScored} × ${h.maxPenaltyPerUrl} = ${denominator}. ${h.formula}. Weights are ${weights}; penalties are capped at ${h.maxPenaltyPerUrl} per URL before normalization. Readable 2xx coverage and discovered-but-unfetched URLs are reported separately.`;
}

/** Positive report bullets are derived from measured crawl facts, never model optimism. */
export function buildFactualWhatIsGood(facts: AuditFacts): string[] {
  const pages = facts.pages;
  const items: string[] = [];
  if (pages?.read != null && pages.read > 0) {
    items.push(`The crawler received readable HTTP 2xx responses from ${pages.read.toLocaleString()} pages.`);
  }
  if (pages?.read && pages.averageResponseMs != null && pages.averageResponseMs >= 0 && pages.averageResponseMs < 1000) {
    items.push(`Average response time was ${Math.round(pages.averageResponseMs).toLocaleString()} ms across readable pages.`);
  }
  if (pages?.withGoogleDetails != null && pages.withGoogleDetails > 0) {
    items.push(`Structured data was detected on ${pages.withGoogleDetails.toLocaleString()} pages.`);
  }
  if (facts.problemsBySeverity?.CRITICAL === 0) {
    items.push('The report recorded no critical-severity findings.');
  }
  if (!items.length) {
    items.push('No positive website-quality claim could be verified from the measurements available in this report.');
  }
  return items;
}

/** Enforce factual & epistemic guardrails that AI narratives frequently violate. */
export function groundAuditAnalysis(analysis: AuditAnalysis, facts: AuditFacts): AuditAnalysis {
  const pages = facts.pages;
  const blockedCount = pages?.blocked ?? 0;
  const gscConnected = Boolean(facts.scope?.searchConsoleConnected);
  const ga4Connected = Boolean(facts.scope?.analyticsConnected);

  const sanitizeGooglebotBlockClaim = (text: string): string => {
    if (!text) return text;
    if (UNSUPPORTED_GOOGLEBOT_BLOCK_RE.test(text) && !gscConnected) {
      const countPhrase = blockedCount > 0 ? `${blockedCount.toLocaleString()} URLs` : 'some URLs';
      return (
        `Our crawler (not verified Googlebot) could not fetch ${countPhrase}; the cause is unconfirmed. ` +
        `Check these URLs in Google Search Console (URL Inspection and Crawl Stats) before changing any firewall or bot settings.`
      );
    }
    return text;
  };

  const sanitizeConnectedIntegrationClaims = (text: string): string => {
    const scope = facts.scope;
    if (!scope) return text;
    const gscDisclosure = scope.searchConsoleDataUsed
      ? `Search Console was ${scope.searchConsoleState ?? 'connected'} and its organic clicks informed priority`
      : `Search Console was ${scope.searchConsoleState ?? 'connected'} but its data was not used in this audit report`;
    const analyticsDisclosure = scope.analyticsDataUsed
      ? `Google Analytics 4 was ${scope.analyticsState ?? 'connected'} and its data was used in this audit report`
      : 'Google Analytics 4 is connected, but its data was not used in this audit report; traffic and conversions were not measured here';
    const combinedDisclosure = `${gscDisclosure}; ${analyticsDisclosure}.`;
    const contradiction = /not connected|not integrated|no access|do not have access|don't have access|did not have access|unavailable|not measured|not analyzed|not used|no visitor behavior|no clicks|no impressions/i;
    // Also recognize semicolon-linked clauses: generated report bullets often
    // join their GSC and GA4 claims with a semicolon instead of a sentence stop.
    const sentences = text.split(/(?<=[.!?])\s+/);
    return sentences.map((sentence) => {
      const mentionsSearchConsole = /search console/i.test(sentence);
      const mentionsAnalytics = /(?:google\s+analytics|\bga4\b|\banalytics\b)/i.test(sentence);
      if (scope.searchConsoleConnected && scope.analyticsConnected && mentionsSearchConsole && mentionsAnalytics && contradiction.test(sentence)) {
        return combinedDisclosure;
      }
      // A GA4 disclosure can be factually correct while a joined GSC clause is
      // stale (for example, “visitor behavior or rankings … both not analyzed”).
      // Replace that whole combined sentence whenever either integration says
      // the opposite of the generated claim.
      if (
        scope.searchConsoleConnected &&
        scope.analyticsConnected &&
        mentionsSearchConsole &&
        mentionsAnalytics &&
        contradiction.test(sentence)
      ) {
        return combinedDisclosure;
      }
      if (
        scope.analyticsConnected &&
        !scope.analyticsDataUsed &&
        mentionsAnalytics &&
        contradiction.test(sentence)
      ) {
        return 'Google Analytics 4 is connected, but its data was not used in this audit report; traffic and conversions were not measured here.';
      }
      if (
        scope.searchConsoleConnected &&
        mentionsSearchConsole &&
        contradiction.test(sentence)
      ) {
        return scope.searchConsoleDataUsed
          ? 'Search Console clicks informed finding priority; this report does not verify Google-selected indexing or Googlebot access.'
          : 'Search Console is connected, but its data was not used in this audit report.';
      }
      return sentence;
    }).join(' ');
  };

  const soundsLikeSitewideInvisibility =
    /\bmost of (?:your )?(?:website|site)\b.{0,100}\b(invisible|blocked|hidden|confusing)\b|\b(?:website|site)\b.{0,80}\bmostly invisible\b/i.test(
      analysis.summary,
    );
  let summary =
    facts.scope?.crawlJobId && !facts.scope.runUnavailable && facts.pages && facts.reconciliation
      ? buildFactualAuditSummary(facts)
      : soundsLikeSitewideInvisibility && pages && pages.read > 0 && pages.hiddenFromGoogle < pages.read / 2
      ? `The latest crawl successfully read ${pages.read} pages${blockedCount > 0 ? ` (${blockedCount.toLocaleString()} additional URLs could not be fetched by our crawler; cause unconfirmed)` : ''}. It recorded indexing restriction signals on ${pages.hiddenFromGoogle} pages and structured data on ${pages.withGoogleDetails}. These are separate checks: a crawler reaching or failing to reach a page does not prove Google's indexing status. Confirm Googlebot access and indexing in Google Search Console URL Inspection.`
      : analysis.summary;
  summary = sanitizeGooglebotBlockClaim(summary);

  const scoreExplained = facts.scope?.crawlJobId && !facts.scope.runUnavailable && facts.pages && facts.reconciliation && facts.health
    ? buildFactualScoreExplanation(facts)
    : facts.health?.status === 'INSUFFICIENT_DATA' && facts.health.insufficientDataReason
      ? facts.health.insufficientDataReason
      : sanitizeGooglebotBlockClaim(analysis.scoreExplained);
  const whatIsGood = facts.scope?.crawlJobId && !facts.scope.runUnavailable
    ? buildFactualWhatIsGood(facts)
    : analysis.whatIsGood;

  const productOfferProblems = facts.problems.filter((p) => p.issueType === 'SCHEMA_PRODUCT_OFFERS');
  const quoteLedBusiness = Boolean(
    facts.businessProfile &&
      !/ecommerce|d2c|retail|online store/i.test(
        `${facts.businessProfile.businessType} ${facts.businessProfile.platform}`,
      ),
  );
  const blockedProblem = facts.problems.find((p) => p.issueType === 'FETCH_BLOCKED_SUSPECTED');

  const fixes = analysis.fixes.map((fix): AuditFix => {
    // 1. Guard any fix about crawler blocks / firewall / Googlebot whitelisting
    const isBlockedFix =
      UNSUPPORTED_GOOGLEBOT_BLOCK_RE.test(`${fix.title} ${fix.whatIsWrong} ${fix.whyItMatters} ${fix.steps.join(' ')}`) ||
      (blockedProblem &&
        (fix.title === blockedProblem.title ||
          /firewall|waf|rate.?limit|403|429|could not be fetched/i.test(`${fix.title} ${fix.whatIsWrong}`)));

    if (isBlockedFix && !gscConnected) {
      const n = blockedProblem?.pages ?? (blockedCount || fix.pages);
      return {
        ...fix,
        title: `Verify ${n.toLocaleString()} URLs our crawler could not fetch (cause unconfirmed)`,
        pages: n,
        epistemicClass: 'RECOMMENDED',
        whatIsWrong: `Observed: Reigel's crawler (not verified Googlebot) could not fetch ${n.toLocaleString()} URLs during this run (HTTP 401/403/429 or challenge response). Inferred (unconfirmed): possible causes include rate limiting, CDN/WAF bot filtering, or origin throttling.`,
        whyItMatters:
          'Incomplete crawl coverage prevents our audit tool from checking content and metadata on those URLs. This outcome does NOT prove verified Googlebot or visitors are blocked.',
        prerequisites: [
          'Inspect a sample of affected URLs in Google Search Console (URL Inspection and Crawl Stats) before changing any firewall or bot rules.',
        ],
        steps: [
          'Open Google Search Console → Crawl Stats and URL Inspection and test 5–10 affected URLs to check whether verified Googlebot can fetch them.',
          'Only if Search Console confirms Googlebot access errors, review your CDN, Shopify, or origin security logs for the exact timestamp and status codes.',
          'If Googlebot is unaffected and you simply want complete Reigel audits, reduce audit speed or selectively permit Reigel Crawler for scheduled checks, then re-run the audit.',
        ],
        affectedUrls: blockedProblem?.fullUrls ?? blockedProblem?.exampleUrls,
      };
    }

    // Strict rule-ID binding first; only fall back to exact title equality so
    // an internal-linking/orphan fix on product pages can NEVER be hijacked by SCHEMA_PRODUCT_OFFERS.
    const relatedProblem =
      (fix.issueType
        ? facts.problems.find((p) => p.issueType.toUpperCase() === fix.issueType!.toUpperCase())
        : undefined) ??
      facts.problems.find((p) => fix.title.trim().toLowerCase() === p.title.trim().toLowerCase()) ??
      facts.problems.find(
        (p) =>
          fix.pages === p.pages &&
          /robots|noindex|crawl\s*block/i.test(`${fix.title} ${fix.whatIsWrong}`) &&
          ['NOINDEX_DETECTED', 'ROBOTS_TXT_BLOCKED', 'INCORRECT_ROBOTS'].includes(p.issueType),
      );
    const duplicateTagType = relatedProblem?.issueType.toUpperCase();
    if (relatedProblem && ['MULTIPLE_TITLE_TAGS', 'MULTIPLE_META_DESCRIPTIONS'].includes(duplicateTagType ?? '')) {
      const tagName = duplicateTagType === 'MULTIPLE_TITLE_TAGS' ? 'title' : 'meta description';
      const count = relatedProblem.evidence?.match(/Distinct values:\s*(\d+)/i)?.[1];
      const distinctCount = count == null ? null : Number(count);
      const duplicateValues = distinctCount === 1;
      const distinctValuesUnknown = distinctCount == null;
      return {
        ...fix,
        issueType: relatedProblem.issueType,
        epistemicClass: 'RECOMMENDED',
        whatIsWrong: `Observed: ${relatedProblem.pages.toLocaleString()} pages output multiple ${tagName} tags in the rendered page. ${duplicateValues ? 'The recorded sample contains one distinct value, so the repeated tags are identical.' : distinctValuesUnknown ? 'The recorded evidence does not establish whether the repeated values differ.' : `The recorded sample contains ${distinctCount} distinct values.`} This check does not show what a search engine displayed.`,
        whyItMatters: duplicateValues
          ? `Repeated identical ${tagName} tags add duplicate page-head output; their effect on search display or rankings was not measured.`
          : distinctValuesUnknown
            ? `Review the rendered ${tagName} values before changing the page; their effect on search display or rankings was not measured.`
            : `Different ${tagName} values can leave the intended page summary unclear; this crawl does not show which value a search engine displayed.`,
        prerequisites: ['Compare the initial HTML and rendered page head for a representative affected URL.'],
        steps: [
          `Compare the initial and rendered ${tagName} tags on each affected page.`,
          `Remove a repeated ${tagName} only when the page output confirms it is accidental; preserve one intended value.`,
          `Re-crawl the affected URLs and confirm the rendered page contains one intended ${tagName}.`,
        ],
        affectedUrls: relatedProblem.fullUrls ?? relatedProblem.exampleUrls,
      };
    }
    const utilityUrl = relatedProblem?.exampleUrls.find((url) =>
      /\/(?:cart|checkout|account|login|sign[-_]?in|admin|private)(?:\/|$)/i.test(
        url.replace(/^https?:\/\/[^/]+/i, '').split(/[?#]/)[0],
      ),
    );
    const providerEmailUrl = relatedProblem?.issueType === 'BROKEN_LINK_4XX'
      ? (relatedProblem.fullUrls ?? relatedProblem.exampleUrls).find((url) =>
          /\/cdn-cgi\/l\/email-protection(?:\/|$)/i.test(url.replace(/^https?:\/\/[^/]+/i, '').split(/[?#]/)[0]),
        )
      : undefined;
    if (relatedProblem && providerEmailUrl) {
      return {
        ...fix,
        title: 'Check the email link in a normal browser before changing it',
        priority: 'medium',
        issueType: relatedProblem.issueType,
        epistemicClass: 'RECOMMENDED',
        whatIsWrong: 'Observed: Reigel’s crawler received HTTP 404 for the provider-generated email-protection address ' + providerEmailUrl + '. The referring page was not recorded, and this result alone does not establish whether a visitor’s browser can open the email link.',
        whyItMatters: 'The email link may still work after the website decodes it in the browser. Its visitor impact is unknown until the original link is tested.',
        prerequisites: ['Locate the page that contains this email link; the crawl did not record its referring page.'],
        steps: [
          'Open the page containing the email link in a normal browser and click it.',
          'Confirm that the visitor’s email app opens with the correct recipient and that no error page appears.',
          'If the link works, leave it unchanged. If it fails, update the source link to the verified contact address; do not redirect the provider-generated address.',
          'Repeat the browser check after publishing any change.',
        ],
        affectedUrls: relatedProblem.fullUrls ?? relatedProblem.exampleUrls,
      };
    }
    if (relatedProblem?.issueType === 'ORPHAN_PAGE') {
      return {
        ...fix,
        issueType: relatedProblem.issueType,
        epistemicClass: 'RECOMMENDED',
        whatIsWrong: `Observed: ${relatedProblem.pages.toLocaleString()} URLs had no incoming internal HTML link in the pages checked. This run discovered URLs through its crawl sources; this finding alone does not establish that people or search engines cannot access them.`,
        whyItMatters: 'Review whether each page should be linked from relevant navigation or content. Search visibility and visitor impact were not measured by this link check.',
        steps: [
          'Review the listed pages and confirm which ones are useful to visitors.',
          'Add relevant internal links to useful public pages where they fit the site structure.',
          'Keep utility or private pages out of navigation when that is intentional; re-crawl after changes.',
        ],
        affectedUrls: relatedProblem.fullUrls ?? relatedProblem.exampleUrls,
      };
    }
    if (relatedProblem && ['LONG_TITLE', 'SHORT_TITLE', 'LONG_META_DESCRIPTION', 'SHORT_META_DESCRIPTION'].includes(relatedProblem.issueType)) {
      const field = relatedProblem.issueType.includes('TITLE') ? 'title' : 'search description';
      const length = relatedProblem.issueType.startsWith('LONG') ? 'longer' : 'shorter';
      return {
        ...fix,
        issueType: relatedProblem.issueType,
        epistemicClass: 'RECOMMENDED',
        whatIsWrong: `Observed: ${relatedProblem.pages.toLocaleString()} ${field === 'title' ? 'pages have titles' : 'pages have search descriptions'} ${length} than the audit guideline. This crawl did not measure how a search engine displayed them or any click impact.`,
        whyItMatters: 'Review each page for clarity and accuracy. Length by itself does not establish a search display or ranking problem.',
        steps: [`Review the ${field} on each listed page for clear, accurate wording.`, 'Change it only when a more useful version can be written from verified page facts.', 'Check the rendered page after publishing; use Search Console to assess search display and clicks.'],
        affectedUrls: relatedProblem.fullUrls ?? relatedProblem.exampleUrls,
      };
    }
    if (relatedProblem?.issueType === 'ROBOTS_TXT_BLOCKED' && !relatedProblem.evidence && !utilityUrl) {
      return {
        ...fix,
        issueType: relatedProblem.issueType,
        epistemicClass: 'RECOMMENDED',
        whatIsWrong: 'This report did not capture the exact robots.txt directive or matching rule. The claimed block has not been verified.',
        whyItMatters: 'A robots.txt change should be based on the exact URL and directive so it does not expose private routes or affect unrelated pages.',
        steps: [
          'Inspect the current robots.txt file and record the exact Disallow rule and URL it matches.',
          'Confirm the affected URL is a public page intended for crawling before changing any rule.',
          'Re-crawl that URL after an intentional change; check Google indexing separately in Search Console.',
        ],
      };
    }
    if (relatedProblem && utilityUrl && ['NOINDEX_DETECTED', 'ROBOTS_TXT_BLOCKED', 'INCORRECT_ROBOTS'].includes(relatedProblem.issueType)) {
      return {
        ...fix,
        issueType: relatedProblem.issueType,
        epistemicClass: 'RECOMMENDED',
        whatIsWrong: `The evidence is limited to the utility URL ${utilityUrl}. Cart, checkout, and account pages are normally excluded from search; this does not show that Googlebot is blocked site-wide. ${relatedProblem.evidence ? `Crawl evidence: ${relatedProblem.evidence}` : 'No site-wide blocking evidence was captured.'}`,
        whyItMatters: 'Keep transactional and private utility URLs out of search while checking public pages separately.',
        steps: [
          `Keep ${utilityUrl} excluded from search as a utility page.`,
          'Do not change site-wide robots.txt or other public-page indexing settings based on this utility URL finding.',
          'If a separate public URL is affected, review its exact page-level directive or matching robots.txt rule and confirm the intended indexing behavior first.',
        ],
      };
    }
    // Only apply Product Offer guidance when this fix is strictly bound to SCHEMA_PRODUCT_OFFERS
    // (never match internal-linking, orphan, thin-content, or other product-page issues!).
    const isExplicitOfferFix =
      relatedProblem?.issueType === 'SCHEMA_PRODUCT_OFFERS' ||
      fix.issueType === 'SCHEMA_PRODUCT_OFFERS' ||
      (!relatedProblem &&
        productOfferProblems.length > 0 &&
        !/\b(orphan|internal link|link graph|anchor|navigation|thin content|meta description|title tag|h1|canonical)\b/i.test(
          `${fix.title} ${fix.whatIsWrong}`,
        ) &&
        productOfferProblems.some(
          (p) => fix.title === p.title || (fix.pages === p.pages && /\b(schema|structured data|json-ld|offer|rich snippet)\b/i.test(`${fix.title} ${fix.whatIsWrong}`)),
        ));
    const problem = isExplicitOfferFix ? productOfferProblems[0] : undefined;
    if (problem) {
      if (quoteLedBusiness) {
        return {
          ...fix,
          title: 'Confirm whether fixed-price product markup applies to this quote-led business',
          priority: 'low',
          issueType: 'SCHEMA_PRODUCT_OFFERS',
          epistemicClass: 'RECOMMENDED',
          whatIsWrong: `Observed: the audit did not find complete price and availability Offer data on ${problem.pages.toLocaleString()} product pages. The business profile is ${facts.businessProfile!.businessType}; this check does not establish that the products are sold at fixed online prices.`,
          whyItMatters: 'Do not add prices or stock status that are not published for the exact product. Whether Offer markup is suitable or changes search presentation was not measured.',
          prerequisites: ['Confirm whether each affected product has a fixed price and availability shown on its own page.'],
          steps: [
            'If products are quote-only, keep fixed-price Offer markup out and publish accurate specifications, MOQ, lead time, and certifications only when confirmed.',
            'If a product has a fixed visible price and known availability, confirm those exact values with the business owner before considering Offer markup.',
            'Validate any published structured data against the visible content on that same product URL.',
          ],
          affectedUrls: problem.fullUrls ?? problem.exampleUrls,
        };
      }
      return {
        ...fix,
        issueType: 'SCHEMA_PRODUCT_OFFERS',
        epistemicClass: 'RECOMMENDED',
        steps: [
          'For each affected product page, add Offer structured data only after checking the exact current price shown on that page.',
          'Set availability to the product’s confirmed current stock status; do not assume “In Stock.” If price or stock is unknown, ask the business owner to confirm it before adding the field.',
          'Keep the structured data consistent with the visible product page, then validate it with Google Rich Results Test.',
        ],
        affectedUrls: problem.fullUrls ?? problem.exampleUrls,
      };
    }
    if (relatedProblem && ['ADVISORY', 'INFORMATIONAL'].includes((relatedProblem.severity || '').toUpperCase())) {
      return {
        ...fix,
        priority: 'low',
        issueType: relatedProblem.issueType,
        epistemicClass: 'RECOMMENDED',
        whatIsWrong: sanitizeGooglebotBlockClaim(fix.whatIsWrong),
        whyItMatters: sanitizeGooglebotBlockClaim(fix.whyItMatters),
        steps: fix.steps.map(sanitizeGooglebotBlockClaim),
        affectedUrls: relatedProblem.fullUrls ?? relatedProblem.exampleUrls,
      };
    }
    return {
      ...fix,
      ...(relatedProblem ? { issueType: relatedProblem.issueType } : {}),
      epistemicClass: 'RECOMMENDED',
      whatIsWrong: sanitizeGooglebotBlockClaim(fix.whatIsWrong),
      whyItMatters: sanitizeGooglebotBlockClaim(fix.whyItMatters),
      steps: fix.steps.map(sanitizeGooglebotBlockClaim),
      ...(relatedProblem ? { affectedUrls: relatedProblem.fullUrls ?? relatedProblem.exampleUrls } : {}),
    };
  });

    const groundedFixes = fixes.map((fix) => {
    const problem = fix.issueType
      ? facts.problems.find((candidate) => candidate.issueType.toUpperCase() === fix.issueType!.toUpperCase())
      : undefined;
    const priorityReason = !problem
      ? 'This recommendation could not be matched to a measured finding, so its business impact and position are unverified.'
      : problem.pagePurpose === 'UTILITY_ROUTE'
        ? 'This finding affects a likely utility route. Confirm that the route is intended for public search before changing it.'
        : problem.priorityEvidence
          ? `Affected pages received ${problem.priorityEvidence.affectedClicks.toLocaleString()} of ${problem.priorityEvidence.totalClicks.toLocaleString()} project organic clicks in Search Console (${problem.priorityEvidence.dateStart} to ${problem.priorityEvidence.dateEnd}); data was available for ${problem.priorityEvidence.affectedPagesWithData} of ${problem.priorityEvidence.affectedPages} affected pages. This is measured exposure, not a forecast of fix impact.`
          : `Priority uses ${problem.severity.toLowerCase()} severity and ${problem.evidenceConfidence?.toLowerCase() ?? 'available'} evidence confidence with the rule's fix class. No matching Search Console click data was used for these pages, so traffic impact is unknown.`;
    return {
      ...fix,
      ...(problem ? { pages: problem.pages, affectedUrls: problem.fullUrls ?? problem.exampleUrls } : {}),
      priorityReason,
      acceptanceCriteria: problem
        ? acceptanceCriteriaForIssue(problem.issueType)
        : 'Do not mark this recommendation complete until it is matched to a measured rule and passes on a readable, rechecked URL.',
    };
  });
  const problemOrder = new Map(facts.problems.map((problem, index) => [problem.issueType.toUpperCase(), index]));
  groundedFixes.sort((a, b) => {
    const aIndex = problemOrder.get((a.issueType ?? '').toUpperCase()) ?? Number.MAX_SAFE_INTEGER;
    const bIndex = problemOrder.get((b.issueType ?? '').toUpperCase()) ?? Number.MAX_SAFE_INTEGER;
    return aIndex - bIndex || PRIORITIES.indexOf(a.priority) - PRIORITIES.indexOf(b.priority);
  });

  // Ensure explicit data-gap disclosures when GSC/GA4 are not connected, and strip false "not connected" claims when connected
  let dataGaps = [...analysis.dataGaps];
  if (facts.scope && gscConnected) {
    dataGaps = dataGaps.filter((d) => !/search console is not (connected|integrated)/i.test(d));
  }
  if (facts.scope && ga4Connected) {
    dataGaps = dataGaps.filter((d) => !/google analytics(?:\s*4|\s*\(ga4\))?.{0,80}not (?:connected|integrated)|analytics.{0,80}not connected/i.test(d));
  }
  if (facts.scope && !gscConnected && !dataGaps.some((d) => /search console/i.test(d))) {
    dataGaps.unshift(
      'Google Search Console is not connected — verified Googlebot crawl stats, actual Google indexing status, search impressions, and rankings were not measured.',
    );
  }
  if (facts.scope && gscConnected && !facts.scope.searchConsoleDataUsed && !dataGaps.some((d) => /search console/i.test(d))) {
    dataGaps.unshift('Search Console is connected, but its data was not used in this audit report; Google clicks and impressions did not inform these priorities.');
  }
  if (facts.scope && !ga4Connected && !dataGaps.some((d) => /analytics/i.test(d))) {
    dataGaps.push(
      'Google Analytics 4 is not connected — organic traffic, bounce rates, and conversions were not measured.',
    );
  }
  if (facts.scope && ga4Connected && !facts.scope.analyticsDataUsed && !dataGaps.some((d) => /analytics/i.test(d))) {
    dataGaps.push(
      'Google Analytics 4 is connected, but its data was not used in this audit report; traffic and conversions were not measured here.',
    );
  }

  const knownCatalog = facts.businessContext?.catalogHighlights ?? [];
  const expansionAreas = facts.businessContext?.missingAreas ?? [];
  const scrubUnsupportedPrices = (value: unknown): unknown => {
    if (typeof value === 'string') {
      let safeGooglebot = sanitizeConnectedIntegrationClaims(sanitizeGooglebotBlockClaim(value));
      // Apply editorial safeguards to every narrative field, including quick
      // wins and weekly plans, not only the main fix cards.
      if (/\b(?:title|description)\b/i.test(safeGooglebot) &&
          /(?:under|between|to|for|of)\s+\d+(?:\s*[-–]\s*\d+)?\s*characters/i.test(safeGooglebot)) {
        safeGooglebot = 'Review the page title or description for clarity and accuracy. Change wording only when useful; no fixed character count is required.';
      }
      const scope = facts.scope;
      if (scope?.searchConsoleConnected && /\bconnect\s+(?:your\s+)?(?:google\s+)?search console\b/i.test(safeGooglebot)) {
        safeGooglebot = safeGooglebot.replace(
          /\bconnect\s+(?:your\s+)?(?:google\s+)?search console\b/gi,
          scope.searchConsoleDataUsed
            ? 'review the Search Console data already used in this report'
            : 'include the already available Search Console data in a future report to inform action priorities',
        );
      }
      if (scope?.analyticsConnected && /\bconnect\s+(?:your\s+)?(?:google\s+)?analytics(?:\s*4|\s*\(ga4\))?\b/i.test(safeGooglebot)) {
        safeGooglebot = safeGooglebot.replace(
          /\bconnect\s+(?:your\s+)?(?:google\s+)?analytics(?:\s*4|\s*\(ga4\))?\b/gi,
          scope.analyticsDataUsed
            ? 'review the Analytics data already used in this report'
            : 'use the already connected Analytics data in a future audit priority review',
        );
      }
      const groundedText = safeGooglebot
        .replace(/(?:₹|\$|€|£|\b(?:INR|USD|EUR|GBP)\s*)\s*[\d,]+(?:\.\d{1,2})?/gi, (price) => {
          const normalizedPrice = price.replace(/\s+/g, '').toLocaleLowerCase();
          const supportedForNamedProduct = knownCatalog.some(
            (item) =>
              item.name &&
              item.price &&
              value.toLocaleLowerCase().includes(item.name.toLocaleLowerCase()) &&
              item.price.replace(/\s+/g, '').toLocaleLowerCase() === normalizedPrice,
          );
          return supportedForNamedProduct ? price : 'confirm exact current price from catalog';
        })
        .replace(
          /(?:set|enter|mark|use)\s+(?:the\s+)?(?:stock(?:\s+status)?|availability)\s+(?:to|as)\s+["']?in stock["']?/gi,
          'confirm current stock status before setting availability',
        );
      const supportedInStockClaim = knownCatalog.some(
        (item) =>
          item.name &&
          item.stock &&
          /in stock/i.test(item.stock) &&
          groundedText.toLocaleLowerCase().includes(item.name.toLocaleLowerCase()),
      );
      const withGroundedStock = supportedInStockClaim
        ? groundedText
        : groundedText.replace(/\bin stock\b/gi, 'confirm current availability');
      const withGroundedClaims = withGroundedStock
        .replace(
          /\b(?:cut|reduce|save|increase|boost|improve)\s+(?:[a-z]+\s+){0,3}by\s+(?:up\s+to\s+)?\d+%/gi,
          (claim) => `[CONFIRM: ${claim}]`,
        )
        .replace(
          /\b\d+[- ]day\s+(?:handover|delivery|turnaround|launch|setup|guarantee)\b/gi,
          (claim) => `[CONFIRM: ${claim}]`,
        )
        .replace(/\b(award[- ]winning|farm[- ]fresh\b[^.]{0,50}?\bdirectly to your doorstep)\b/gi, (claim) => `[CONFIRM: ${claim}]`);
      return expansionAreas.reduce((text, area) => {
        if (!area.trim()) return text;
        const escaped = area.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const matcher = new RegExp(`\\b${escaped}\\b`, 'i');
        return matcher.test(text) && !/proposed expansion only/i.test(text)
          ? `PROPOSED EXPANSION ONLY — confirm service coverage with the owner before creating or publishing local content. ${text}`
          : text;
      }, withGroundedClaims);
    }
    if (Array.isArray(value)) return value.map(scrubUnsupportedPrices);
    if (value && typeof value === 'object') {
      return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, scrubUnsupportedPrices(child)]));
    }
    return value;
  };

  const providerEmailUrl = facts.problems.find((p) => p.issueType === 'BROKEN_LINK_4XX')
    ? (facts.problems.find((p) => p.issueType === 'BROKEN_LINK_4XX')!.fullUrls ?? []).find((url) =>
        /\/cdn-cgi\/l\/email-protection(?:\/|$)/i.test(url.replace(/^https?:\/\/[^/]+/i, '').split(/[?#]/)[0]),
      )
    : undefined;
  const supportedIssueTypes = new Set(facts.problems.map((problem) => problem.issueType.toUpperCase()));
  const quickWins = analysis.quickWins
    .map((win) =>
      providerEmailUrl && /(?:remove|update|fix).{0,60}(?:broken|email|link)|(?:broken|email) link.{0,60}(?:remove|update|fix)/i.test(win)
        ? `Test the provider-generated email link ${providerEmailUrl} in a normal browser before changing it; the crawler's 404 does not confirm what visitors see.`
        : win,
    )
    .filter((win) => {
      const claims = /(?:missing|duplicate|broken|slow|thin|noindex|canonical|schema|structured data|title|description|heading|h1|orphan)/i.test(win);
      return !claims || [...supportedIssueTypes].some((type) => new RegExp(type.split('_').join('|'), 'i').test(win));
    });

  return scrubUnsupportedPrices({
    ...analysis,
    summary,
    summarySource: facts.scope?.crawlJobId && !facts.scope.runUnavailable && facts.pages && facts.reconciliation
      ? 'FACTS_AND_ACTION'
      : 'AI_SYNTHESIS',
    scoreExplained,
    fixes: groundedFixes,
    quickWins,
    whatIsGood,
    dataGaps,
    // Audit-specific generated scenarios, copy-paste claims and arbitrary KPIs
    // have no per-sentence evidence contract yet. Withhold until verified.
    playbook: undefined,
  }) as AuditAnalysis;
}
