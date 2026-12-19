import { AiTask } from '../ai-search/multi-ai-router/multi-ai-router.types';
import type { CrawlDiagnosticSummary } from '../crawler/crawl-diagnostics';

export type QuestionCategory =
  | 'exact_metrics'
  | 'audit_issue_lookup'
  | 'ai_metrics_lookup'
  | 'search_visibility'
  | 'conversion'
  | 'competitor'
  | 'ai_visibility'
  | 'website_audit'
  | 'backlinks'
  | 'local_seo'
  | 'action_plan'
  | 'business_opportunity'
  | 'change_investigation'
  | 'general';

export type DiagnosisSource =
  | 'WEBSITE_AUDIT'
  | 'GSC'
  | 'GA4'
  | 'COMPETITOR'
  | 'AI_VISIBILITY'
  | 'BACKLINKS'
  | 'LOCAL_SEO'
  | 'BUSINESS_PROFILE'
  | 'ACTION_PLAN'
  | 'MAPS';

export type MetricScope =
  | 'site'
  | 'page'
  | 'query'
  | 'query+page'
  | 'issue_type'
  | 'issue_occurrence'
  | 'affected_page'
  | 'ai_prompt'
  | 'ai_provider'
  | 'competitor_page'
  | 'scan'
  | 'workspace';

export type EvidenceRecordStatus =
  | 'measured'
  | 'zero_measured'
  | 'unavailable'
  | 'stale'
  | 'partial'
  | 'retrieval_failed';

export interface AnswerConstraints {
  maxActions: number | null;
  noRecommendations: boolean;
  maxUrls: number | null;
  numbersOnly: boolean;
  compareTwoPages: boolean;
  requestedIssueType: string | null;
  asksForAuditDate: boolean;
  asksForDefinitions: boolean;
}

export interface DiagnosisPageContext {
  currentRoute?: string | null;
  activePageUrl?: string | null;
  activeTab?: string | null;
  activeEntity?: string | null;
}

export type RequestedOutcome =
  | 'impression'
  | 'click'
  | 'traffic'
  | 'citation'
  | 'mention'
  | 'recommendation'
  | 'lead'
  | 'sale'
  | 'priority'
  | 'general';

export interface ResolvedQuestionScope {
  businessSite: string | null;
  productOrService: string | null;
  location: string | null;
  queryOrPrompt: string | null;
  searchEngineOrAiModel: string | null;
  dateRangeDays: 7 | 28 | 90;
  requestedOutcome: RequestedOutcome;
  asksGa4VsAiComparison: boolean;
}

export interface ParsedQuestion {
  category: QuestionCategory;
  categories: QuestionCategory[];
  targetDomainMentioned: string | null;
  keywords: string[];
  mentionedPaths: string[];
  rangeDays: 7 | 28 | 90;
  isBroadDiagnosis: boolean;
  constraints: AnswerConstraints;
  rawQuestion: string;
  aiEngineMentioned?: string | null;
  productTerms?: string[];
  locationTerms?: string[];
  scope?: ResolvedQuestionScope;
  pageContext?: DiagnosisPageContext | null;
}

export type SourceConnectionState =
  | 'CONNECTED_WITH_DATA'
  | 'CONNECTED_ZERO_RESULTS'
  | 'CONNECTED_REPORT_EMPTY'
  | 'CONNECTED_LOADING'
  | 'DISCONNECTED'
  | 'ERROR'
  | 'NOT_CONFIGURED'
  | 'NOT_MEASURED'
  | 'STALE_OR_PARTIAL';

export interface SourceStatus {
  source: DiagnosisSource;
  state: SourceConnectionState;
  propertyId?: string | null;
  propertyName?: string | null;
  dateRange?: string | null;
  collectedAt?: string | null;
  note?: string | null;
}

/**
 * Typed evidence contract supplied to the answer generator and validator.
 * Retains short display aliases (`source`, `entity`, `metricLabel`, `value`, `dateRange`, `status`, `reportPath`)
 * alongside the strict provenance fields required by the diagnosis contract.
 */
export interface EvidenceRecord {
  id: string;
  source: DiagnosisSource;
  entity: string;
  url?: string;
  reportPath?: string;
  metricLabel: string;
  value: string;
  dateRange: string;
  collectedAt?: string | null;
  status: 'MEASURED' | 'UNAVAILABLE' | 'STALE';

  // Strict provenance contract fields
  source_module: DiagnosisSource;
  source_record_id: string;
  workspace_id: string;
  entity_id: string;
  metric_name: string;
  metric_value: number | string | null;
  unit: string;
  metric_scope: MetricScope;
  date_range: string;
  record_status: EvidenceRecordStatus;
  source_link: string;
  caveat?: string | null;
}

export interface ClaimEvidenceLink {
  claim: string;
  source_record_ids: string[];
  scope: string;
  date: string;
  kind: 'measured' | 'inferred';
  validation: 'verified' | 'unverified_hypothesis';
}

export interface DiagnosisAction {
  title: string;
  target: string;
  reason: string;
  metricToMonitor: string;
  priority: 'HIGH' | 'MEDIUM' | 'LOW';
  effort: 'LOW' | 'MEDIUM' | 'HIGH';
  reportPath?: string;
  actionPlanId?: string | null;
  actionPlanDeepLink?: string | null;
  isExistingPlanItem?: boolean;
}

export interface StructuredDiagnosisAnswer {
  status: string;
  why: string;
  nextAction?: string | null;
  measure?: string | null;
  uncertainty?: string | null;
}

export interface PageObservedSignals {
  deliveryWindows: string[];
  hasConflictingDeliveryTimes: boolean;
  availabilitySignals: string[];
  showsOutOfStock: boolean;
  prices: string[];
  packagingSignals: string[];
  ctaLabels: string[];
  areasMentioned: string[];
  textExcerpt: string | null;
  htmlCrawlDate: string | null;
}

export interface MatchedAiPromptResponse {
  id: string;
  provider: string;
  model: string;
  scanDate: string | null;
  prompt: string;
  location: string | null;
  /** Narrative text before any appended "Sources:" URL block. */
  narrativeText: string;
  /** True only if an AiVisibilityCitation links to the workspace's own domain. */
  cited: boolean;
  ownCitedUrls: string[];
  /** True only if the business brand is actually named in narrativeText (never triggered solely by a Sources URL). */
  mentioned: boolean;
  /** Raw stored flag from AiVisibilityResponseAnalysis for conflict disclosure if it differs from narrative check. */
  storedAnalysisBrandMentioned: boolean;
  /** True only if AiVisibilityResponseAnalysis.recommended === true. */
  recommended: boolean;
  shortlisted: boolean;
  finalChoice: boolean;
  competitorsInAnswer: string[];
  citedDomains: string[];
  citedUrls: string[];
  matchScore: number;
}

export interface ActionPlanItemSummary {
  id: string;
  title: string;
  summary: string | null;
  recommendedAction: string | null;
  category: string;
  source: string;
  priority: string;
  lifecycle: string;
  fixClass: string | null;
  affectedPages: string[];
  deepLink: string;
  matchScore: number;
  conflictReason?: string | null;
}

export interface DiagnosisHistoryTurn {
  role: 'user' | 'assistant';
  text: string;
}

export interface DiagnosisResult {
  id: string;
  projectId: string;
  domain: string;
  question: string;
  category: QuestionCategory;
  rangeDays: 7 | 28 | 90;
  scope?: ResolvedQuestionScope;
  constraints: AnswerConstraints;
  directAnswer: string;
  structuredAnswer?: StructuredDiagnosisAnswer;
  sourceStatuses: SourceStatus[];
  investigationSteps: string[];
  evidence: EvidenceRecord[];
  claimMap: ClaimEvidenceLink[];
  diagnosis: {
    measured: string[];
    likelyExplanations: string[];
    needsVerification: string[];
  };
  actions: DiagnosisAction[];
  unknowns: string[];
  matchedAiResponses?: MatchedAiPromptResponse[];
  matchedActionPlanItems?: ActionPlanItemSummary[];
  rejectedActionPlanItems?: ActionPlanItemSummary[];
  pageComparisons?: Array<{
    side: 'own' | 'competitor';
    domain: string;
    url: string;
    statusCode: number;
    wordCount: number;
    crawlDate: string | null;
    deliveryWindows: string[];
    hasConflictingDeliveryTimes: boolean;
    availabilitySignals: string[];
    showsOutOfStock: boolean;
    prices: string[];
    packagingSignals: string[];
  }>;
  validationIssues?: string[];
  usedDeterministicAnswer?: boolean;
  createdAt: string;
  aiTaskUsed: AiTask;
  model?: { provider: string; name: string } | null;
}

export interface CrawledPageSummary {
  url: string;
  path: string;
  statusCode: number;
  pageType: string;
  title: string | null;
  metaDescription: string | null;
  h1: string[];
  h2: string[];
  wordCount: number;
  canonicalUrl: string | null;
  robotsMeta: string | null;
  indexability: string;
  jsRequired: boolean;
  blockedSuspected: boolean;
  schemaTypes: string[];
  openIssueTypes: string[];
  /** When statusCode === 304 (Not Modified), title/headings/wordCount may be hydrated from the latest prior HTTP 200 crawl. */
  isNotModified304?: boolean;
  contentCarriedFromCrawlId?: string | null;
  contentCarriedFromDate?: string | null;
  /** Concrete page signals extracted from stored HTML (delivery times, stock badges, prices, packaging, CTAs). */
  observedSignals?: PageObservedSignals | null;
}

export interface AuditIssueGroup {
  issueType: string;
  displayTitle: string;
  occurrenceCount: number;
  uniqueAffectedPageCount: number;
  highestSeverity: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
  /** Plain-language label matching Website Audit UI (`Urgent`, `Important`, `Moderate`, `Minor`). */
  priorityLabel: string;
  /** Exact stored counts by raw `Issue.severity` in the audit crawl; never derived from page counts. */
  severityBreakdown: Record<string, number>;
  affectedUrls: string[];
  sampleUrls: string[];
  sampleIssues: Array<{ id: string; url: string; severity: string }>;
}

export interface InvestigationGscFacts {
  status: SourceStatus;
  connected: boolean;
  hasData: boolean;
  propertyId: string | null;
  dateRange: string | null;
  summary: {
    clicks: number;
    impressions: number;
    ctrPct: number;
    position: number;
    priorClicks: number | null;
    priorImpressions: number | null;
  } | null;
  topPages: Array<{ url: string; path: string; clicks: number; impressions: number; ctrPct: number; position: number }>;
  topQueries: Array<{ query: string; clicks: number; impressions: number; ctrPct: number; position: number }>;
  matchedQueries: Array<{ query: string; clicks: number; impressions: number; ctrPct: number; position: number }>;
  matchedPages: Array<{
    url: string;
    path: string;
    clicks: number;
    impressions: number;
    ctrPct: number;
    position: number;
    queries: Array<{ query: string; clicks: number; impressions: number; ctrPct: number; position: number }>;
  }>;
  decliningQueries: Array<{ query: string; clicksBefore: number; clicksAfter: number; positionBefore: number; positionAfter: number }>;
  strikingQueries: Array<{ query: string; clicks: number; impressions: number; position: number }>;
  indexInspections: Array<{
    id?: string;
    url: string;
    path: string;
    verdict: string | null;
    coverageState: string | null;
    indexingState: string | null;
    inspectedAt: string;
    error: string | null;
  }>;
  serpSnapshots: Array<{
    id?: string;
    keyword: string;
    checkedAt: string;
    country: string;
    device: string;
    ownPosition: number | null;
    ownUrl: string | null;
    competitorPositions: Record<string, { position: number; url: string }>;
  }>;
}

export interface InvestigationGa4Facts {
  status: SourceStatus;
  connected: boolean;
  hasData: boolean;
  propertyId: string | null;
  propertyName: string | null;
  dateRange: string | null;
  syncedAt: string | null;
  totals: {
    sessions: number;
    activeUsers: number;
    engagementRatePct: number;
    views: number;
    keyEvents: number | null;
  } | null;
  keyEventsConfigState: 'REPORTED_NONZERO' | 'ZERO_OR_UNCONFIGURED_UNKNOWN' | 'UNSUPPORTED_OR_NOT_MEASURED';
  landingPages: Array<{ page: string; sessions: number; engagementRatePct: number; keyEvents: number | null }>;
  matchedLandingPages: Array<{ page: string; sessions: number; engagementRatePct: number; keyEvents: number | null }>;
  channels: Array<{ channel: string; sessions: number; users: number; keyEvents: number | null }>;
  aiReferrals?: {
    totalAiSessions: number;
    totalAiUsers: number;
    totalAiConversions: number;
    aiShareOfTotalTrafficPct: number;
    byEngine: Array<{
      key: string;
      name: string;
      sessions: number;
      users: number;
      conversions: number;
      conversionRatePct: number | null;
    }>;
  } | null;
}

export interface InvestigationAuditFacts {
  status: SourceStatus;
  crawlId: string | null;
  healthScore: number | null;
  pagesCrawled: number;
  pagesDiscovered: number;
  readablePages: number;
  notModifiedPages: number;
  redirectPages: number;
  errorOrBlockedPages: number;
  totalOpenIssueOccurrences: number;
  totalOpenIssueTypes: number;
  pageTypeCounts: Record<string, number>;
  finishedAt: string | null;
  /** Issues grouped by `issueType` (matching Website Audit UI), keeping occurrences, unique pages, and stored row severities separate. */
  issueGroups: AuditIssueGroup[];
  /** Specific issue group matched when the user asks about a named audit finding (e.g. duplicate title tags). */
  matchedIssueGroup: AuditIssueGroup | null;
  /** Legacy alias kept compact for summary compatibility. */
  topIssueGroups: Array<{ issueType: string; severity: string; count: number; sampleUrls: string[] }>;
  /** Full available crawled page inventory (path, type, status, title) so Reigel never falsely calls an existing page missing. */
  inventory: Array<{
    path: string;
    url: string;
    pageType: string;
    statusCode: number;
    title: string | null;
    isNotModified304?: boolean;
  }>;
  /** Closest real own-site pages matching paths or keywords, with full technical & content properties. */
  matchedOwnPages: CrawledPageSummary[];
}

export interface InvestigationCompetitorFacts {
  status: SourceStatus;
  competitors: Array<{
    domain: string;
    label: string | null;
    crawlId: string | null;
    crawlStatus: string | null;
    healthScore: number | null;
    pagesCrawled: number;
    pagesDiscovered: number;
    readablePages: number;
    blockedOrErrorPages: number;
    pageTypeCounts: Record<string, number>;
    partial: boolean;
    finishedAt: string | null;
    crawlDiagnostics?: CrawlDiagnosticSummary | null;
    matchedPages: CrawledPageSummary[];
    samplePages: Array<{ url: string; title: string | null; pageType?: string; wordCount?: number }>;
  }>;
  findings: Array<{
    id?: string;
    category: string;
    summary: string;
    detail: string;
    competitorDomain: string | null;
    sourceUrl: string | null;
    sourcePlatform: string;
    observedAt: string;
  }>;
}

export interface AiProviderBreakdown {
  provider: string;
  model: string | null;
  measuredResponses: number;
  /** Responses where `AiVisibilityResponseAnalysis.brandMentioned === true`. */
  brandMentions: number;
  /** Responses containing >=1 `AiVisibilityCitation` linking to the workspace domain (or `citation.brandMentioned === true`). */
  domainCitedResponses: number;
  /** Total own-domain citation links across those responses. */
  totalOwnCitationLinks: number;
  /** Responses where `AiVisibilityResponseAnalysis.recommended === true`. */
  explicitRecommendations: number;
  shortlisted: number;
  finalChoice: number;
}

export interface InvestigationAiVisibilityFacts {
  status: SourceStatus;
  scanId: string | null;
  scanDate: string | null;
  scanStatus: string | null;
  measuredResponses: number;
  brandMentions: number;
  brandMentionRatePct: number | null;
  domainCitedResponses: number;
  domainCitationRatePct: number | null;
  totalOwnCitationLinks: number;
  citedOwnUrls: Array<{ url: string; count: number; provider: string }>;
  explicitRecommendations: number;
  recommendationRatePct: number | null;
  shortlisted: number;
  finalChoice: number;
  visibilityScore: number | null;
  citationReadinessNote?: string;
  byProvider: AiProviderBreakdown[];
  providersNotMeasured: string[];
  topCitedDomains: Array<{ domain: string; totalLinks: number; citedResponses: number; sampleUrls: string[] }>;
  brandMentionsByEntity: Array<{ brandName: string; isCustomer: boolean; mentions: number; recommended: number }>;
  locationsTested: string[];
  /** Exact-scope check for (productOrService + location + prompt) in the latest AI scan. */
  exactScopeCoverage?: {
    status: 'MEASURED' | 'NOT_MEASURED' | 'PARTIAL_SCOPE_ONLY';
    requestedProduct: string | null;
    requestedLocation: string | null;
    exactMatchCount: number;
    relatedOnlyCount: number;
    note: string;
  };
  /** Closest saved prompts & captured answers ranked by question overlap (with full narrative & CITED/MENTIONED/RECOMMENDED split). */
  matchedPrompts?: MatchedAiPromptResponse[];
  sampleResponses: Array<{
    id?: string;
    provider: string;
    model: string;
    prompt: string;
    location: string | null;
    brandMentioned: boolean;
    domainCited: boolean;
    recommended: boolean;
    citedDomains: string[];
    citedUrls: string[];
    mentionedBrands: string[];
  }>;
}

export interface BacklinkSnapshotSummary {
  id?: string;
  domain: string;
  targetKind: string;
  provider: string;
  checkedAt: string;
  rank: number;
  backlinks: number;
  referringDomains: number;
  dofollow: number;
  nofollow: number;
  spamScore: number | null;
  error: string | null;
}

export interface InvestigationBacklinksFacts {
  status: SourceStatus;
  ownSnapshot: BacklinkSnapshotSummary | null;
  competitorSnapshots: BacklinkSnapshotSummary[];
  verifiedBacklinksCount: number;
  unverifiedBacklinksCount: number;
  sampleVerifiedLinks: Array<{
    sourceUrl: string;
    targetUrl: string;
    anchorText: string | null;
    followState: string;
  }>;
}

export interface InvestigationLocalSeoFacts {
  status: SourceStatus;
  listingIntegrationConfigured: boolean;
  gbpConnected: boolean;
  gbpProfiles: Array<{
    title: string | null;
    primaryCategoryName: string | null;
    addressSummary: string | null;
    openStatus: string | null;
    websiteUri: string | null;
  }>;
  locations: Array<{
    businessName: string;
    address: string;
    placeId: string | null;
    rating: number;
    reviewCount: number;
    citationsCount: number;
    updatedAt: string;
  }>;
  placesSnapshots: Array<{
    placeId: string;
    fetchedAt: string | null;
    lastError: string | null;
    name: string | null;
    rating: number | null;
    reviewCount: number | null;
  }>;
}

export interface InvestigationActionPlanFacts {
  status: SourceStatus;
  /** Active open items from GrowthOpportunity (the exact Action Plan list shown on /fix-engine). */
  openCount: number;
  resolvedCount?: number;
  /** Staged/executed tasks from SavedPlan (GitHub Fix Engine queue). */
  stagedCount?: number;
  executedCount: number;
  /** Open Action Plan items ranked by relevance to this question (excluding cross-product conflicts). */
  matchedItems?: ActionPlanItemSummary[];
  /** Nearby items (same page/location) intentionally excluded due to product/intent mismatch. */
  rejectedNearbyItems?: ActionPlanItemSummary[];
  /** Compact catalog of open GrowthOpportunity items (up to 40). */
  items?: ActionPlanItemSummary[];
  plans: Array<{
    id?: string;
    title: string;
    category: string;
    source: string;
    priority: string;
    status: string;
    affectedUrl: string | null;
    stagedAt: string;
    evidence: string | null;
  }>;
}

export interface InvestigationBundle {
  projectId: string;
  organizationId: string;
  domain: string;
  rangeDays: 7 | 28 | 90;
  businessProfile: {
    businessName: string;
    industry: string | null;
    offerings: string[];
    serviceAreas: string[];
    coveredAreas: string[];
    businessGoal: string | null;
    source: string | null;
  } | null;
  gsc: InvestigationGscFacts;
  ga4: InvestigationGa4Facts;
  audit: InvestigationAuditFacts;
  competitors: InvestigationCompetitorFacts;
  aiVisibility: InvestigationAiVisibilityFacts;
  backlinks: InvestigationBacklinksFacts;
  localSeo: InvestigationLocalSeoFacts;
  actionPlan: InvestigationActionPlanFacts;
  sourceStatuses: SourceStatus[];
  investigationSteps: string[];
  evidence: EvidenceRecord[];
  unknowns: string[];
}
