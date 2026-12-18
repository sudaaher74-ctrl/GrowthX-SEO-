import { AiTask } from '../ai-search/multi-ai-router/multi-ai-router.types';

export type QuestionCategory =
  | 'exact_metrics'
  | 'search_visibility'
  | 'conversion'
  | 'competitor'
  | 'ai_visibility'
  | 'business_opportunity'
  | 'change_investigation'
  | 'general';

export type DiagnosisSource =
  | 'WEBSITE_AUDIT'
  | 'GSC'
  | 'GA4'
  | 'COMPETITOR'
  | 'AI_VISIBILITY'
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
  finishedAt: string | null;
  topIssueGroups: Array<{ issueType: string; severity: string; count: number; sampleUrls: string[] }>;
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
    partial: boolean;
    finishedAt: string | null;
    samplePages: Array<{ url: string; title: string | null }>;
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
  byProvider: Array<{ provider: string; checked: number; cited: number }>;
  topCitedCompetitors: Array<{ domain: string; count: number }>;
  sampleResponses: Array<{ provider: string; prompt: string; brandMentioned: boolean; citedDomains: string[] }>;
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
  sourceStatuses: SourceStatus[];
  investigationSteps: string[];
  evidence: EvidenceRecord[];
  unknowns: string[];
}
