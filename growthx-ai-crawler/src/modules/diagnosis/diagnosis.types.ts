import { AiTask } from '../ai-search/multi-ai-router/multi-ai-router.types';

export type QuestionCategory =
  | 'exact_metrics'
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

export interface ParsedQuestion {
  category: QuestionCategory;
  categories: QuestionCategory[];
  targetDomainMentioned: string | null;
  keywords: string[];
  mentionedPaths: string[];
  rangeDays: 7 | 28 | 90;
  isBroadDiagnosis: boolean;
  rawQuestion: string;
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
}

export interface DiagnosisAction {
  title: string;
  target: string;
  reason: string;
  metricToMonitor: string;
  priority: 'HIGH' | 'MEDIUM' | 'LOW';
  effort: 'LOW' | 'MEDIUM' | 'HIGH';
  reportPath?: string;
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
  directAnswer: string;
  sourceStatuses: SourceStatus[];
  investigationSteps: string[];
  evidence: EvidenceRecord[];
  diagnosis: {
    measured: string[];
    likelyExplanations: string[];
    needsVerification: string[];
  };
  actions: DiagnosisAction[];
  unknowns: string[];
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
    url: string;
    path: string;
    verdict: string | null;
    coverageState: string | null;
    indexingState: string | null;
    inspectedAt: string;
    error: string | null;
  }>;
  serpSnapshots: Array<{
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
}

export interface InvestigationAuditFacts {
  status: SourceStatus;
  crawlId: string | null;
  healthScore: number | null;
  pagesCrawled: number;
  pagesDiscovered: number;
  readablePages: number;
  redirectPages: number;
  errorOrBlockedPages: number;
  pageTypeCounts: Record<string, number>;
  finishedAt: string | null;
  topIssueGroups: Array<{ issueType: string; severity: string; count: number; sampleUrls: string[] }>;
  /** Full available crawled page inventory (path, type, status, title) so Reigel never falsely calls an existing page missing. */
  inventory: Array<{ path: string; url: string; pageType: string; statusCode: number; title: string | null }>;
  /** Closest real own-site pages matching paths or keywords, with full technical & content properties. */
  matchedOwnPages: CrawledPageSummary[];
}

export interface InvestigationCompetitorFacts {
  status: SourceStatus;
  competitors: Array<{
    domain: string;
    label: string | null;
    crawlStatus: string | null;
    healthScore: number | null;
    pagesCrawled: number;
    pagesDiscovered: number;
    readablePages: number;
    blockedOrErrorPages: number;
    pageTypeCounts: Record<string, number>;
    partial: boolean;
    finishedAt: string | null;
    matchedPages: CrawledPageSummary[];
    samplePages: Array<{ url: string; title: string | null; pageType?: string }>;
  }>;
  findings: Array<{
    category: string;
    summary: string;
    detail: string;
    competitorDomain: string | null;
    sourceUrl: string | null;
    sourcePlatform: string;
    observedAt: string;
  }>;
}

export interface InvestigationAiVisibilityFacts {
  status: SourceStatus;
  scanId: string | null;
  scanDate: string | null;
  scanStatus: string | null;
  checked: number;
  cited: number;
  citationRatePct: number | null;
  byProvider: Array<{ provider: string; model: string | null; checked: number; cited: number; recommended: number }>;
  topCitedCompetitors: Array<{ domain: string; count: number }>;
  brandMentions: Array<{ brandName: string; isCustomer: boolean; count: number; recommended: number }>;
  locationsTested: string[];
  sampleResponses: Array<{
    provider: string;
    model: string;
    prompt: string;
    location: string | null;
    brandMentioned: boolean;
    recommended: boolean;
    citedDomains: string[];
    citedUrls: string[];
    mentionedBrands: string[];
  }>;
}

export interface BacklinkSnapshotSummary {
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
  placesApiConfigured: boolean;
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
  openCount: number;
  executedCount: number;
  plans: Array<{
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
