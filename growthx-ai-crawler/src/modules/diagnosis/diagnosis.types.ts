import { AiTask } from '../ai-search/multi-ai-router/multi-ai-router.types';

export type QuestionCategory =
  | 'search_visibility'
  | 'conversion'
  | 'competitor'
  | 'ai_visibility'
  | 'business_opportunity'
  | 'change_investigation'
  | 'general';

export interface ParsedQuestion {
  category: QuestionCategory;
  targetDomainMentioned: string | null;
  keywords: string[];
  rawQuestion: string;
}

export type SourceConnectionState =
  | 'CONNECTED_WITH_DATA'
  | 'CONNECTED_ZERO_RESULTS'
  | 'CONNECTED_LOADING'
  | 'DISCONNECTED'
  | 'ERROR'
  | 'NOT_MEASURED'
  | 'STALE_OR_PARTIAL';

export interface SourceStatus {
  source: 'WEBSITE_AUDIT' | 'GSC' | 'GA4' | 'COMPETITOR' | 'AI_VISIBILITY' | 'MAPS';
  state: SourceConnectionState;
  dateRange?: string;
  collectedAt?: string;
  note?: string;
}

export interface EvidenceRecord {
  id: string;
  source: 'WEBSITE_AUDIT' | 'GSC' | 'GA4' | 'COMPETITOR' | 'AI_VISIBILITY' | 'BUSINESS_PROFILE' | 'ACTION_PLAN';
  entity: string;
  url?: string;
  metricLabel: string;
  value: string;
  dateRange: string;
  status: 'MEASURED' | 'UNAVAILABLE' | 'STALE';
}

export interface DiagnosisAction {
  title: string;
  target: string;
  reason: string;
  metricToMonitor: string;
  priority: 'HIGH' | 'MEDIUM' | 'LOW';
  effort: 'LOW' | 'MEDIUM' | 'HIGH';
}

export interface DiagnosisResult {
  id: string;
  projectId: string;
  domain: string;
  question: string;
  category: QuestionCategory;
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
  createdAt: string;
  aiTaskUsed: AiTask;
}
