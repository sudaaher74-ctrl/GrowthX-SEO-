/**
 * Response and request shapes for the Reigel API, split out of api-client.ts.
 * api-client re-exports everything here, so imports from it keep working.
 */

import type { CrawlSummary } from "./crawl-summary";

// ──────────────────────────────────────────────────────────────── types

export type Role = "OWNER" | "ADMIN" | "MEMBER" | "VIEWER";

export interface OrgMember {
  id: string;
  role: Role;
  joinedAt: string;
  userId: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
}

export interface UserProfile {
  id: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
  googleId: string | null;
  googlePhotoUrl?: string | null;
  businessDetails?: string | null;
}

/** Tokens spent on one feature since the current month began, net of refunds. */
export interface TokenUsageLine {
  action: string;
  tokens: number;
  /** Tokens the feature needed beyond what the workspace held. */
  shortfall: number;
  count: number;
}

export interface TokenRates {
  /** Tokens charged per piece of text the AI reads / writes. */
  ai: { inputWeight: number; outputWeight: number };
  actions: { action: string; tokensPerUnit: number; unit: string }[];
}

/**
 * A workspace's tokens. `enabled: false` means the deployment has tokens
 * switched off, so there is nothing to show and nothing is limited.
 */
export type TokensOverview =
  | { enabled: false; mode: "off" }
  | {
    enabled: true;
    /** `shadow` counts usage but never blocks anything. */
    mode: "enforce" | "shadow";
    organizationId: string;
    /** Everything spendable now: the monthly allowance left plus bonus tokens. */
    available: number;
    bonus: number;
    allowance: {
      remaining: number;
      /** What this month's allowance was when it was granted: the "of" in "remaining of granted". */
      granted: number;
      /** What the next month will grant; differs from `granted` if the figure was changed mid-month. */
      monthly: number;
      periodStart: string;
      periodEnd: string;
    };
    usage: { since: string; totalTokens: number; lines: TokenUsageLine[] };
    rates: TokenRates;
  };

export type TokenTransactionKind = "ALLOWANCE" | "EXPIRY" | "GRANT" | "ADJUSTMENT" | "SPEND" | "REFUND";

export interface TokenTransaction {
  id: string;
  kind: TokenTransactionKind;
  action: string;
  /** Net change to the balance: negative when tokens were used. */
  tokens: number;
  /** Tokens the work needed beyond what the workspace held. */
  shortfall: number;
  balanceAfter: number;
  projectId: string | null;
  createdAt: string;
  /** For spends and refunds: what was done (model, token counts, grid size...). */
  detail: Record<string, unknown> | null;
}

export interface TokenTransactionPage {
  items: TokenTransaction[];
  nextCursor: string | null;
}

export interface VisibilityReport {
  periodStart: string;
  periodEnd: string;
  summary: {
    checked: number;
    cited: number;
    promptsCount?: number;
    citationSharePct: number;
    averagePosition: number | null;
    previousCitationSharePct: number | null;
    deltaPt: number | null;
    failedChecks: number;
  };
  byAssistant: { assistant: string; model?: string | null; checked: number; cited: number; citationSharePct: number }[];
  shareOfVoice: { domain: string | null; label: string; mentions: number; sharePct: number }[];
  trend: { weekStart: string; checked: number; citationSharePct: number }[];
  measurableAssistants: string[];
  /** Questions that name the brand. Reported apart; never part of citation share. */
  reputation?: { checked: number; cited: number };
  brandPerception?: { positive: number; neutral: number; negative: number; total: number };
  customerJourney?: {
    discovery: { checked: number; cited: number; citationSharePct: number };
    recommendation: { checked: number; cited: number; citationSharePct: number };
  };
  byLanguage?: {
    language: string;
    label: string;
    checked: number;
    cited: number;
    citationSharePct: number;
  }[];
  locationSupport?: {
    targetCountry: string;
    targetCity: string | null;
    engines: {
      assistant: string;
      name: string;
      locationSupported: boolean;
      statusText: string;
    }[];
  };
}

export interface AiReferralEngineItem {
  key: string;
  name: string;
  sessions: number;
  users: number;
  conversions: number;
  conversionRatePct: number | null;
}

export interface AiReferralsReport {
  state: "NOT_CONNECTED" | "NEEDS_SELECTION" | "NEEDS_REAUTH" | "ERROR" | "NEVER_SYNCED" | "EMPTY" | "READY";
  connected: boolean;
  propertyName: string | null;
  message: string | null;
  range: string;
  totalAiSessions: number;
  totalAiUsers: number;
  totalAiConversions: number;
  aiShareOfTotalTrafficPct: number;
  byEngine: AiReferralEngineItem[];
  impactTimeline: {
    hasFixes: boolean;
    fixEvent?: {
      id: string;
      title: string;
      eventType: string;
      shippedAt: string;
      affectedUrl: string | null;
    };
    comparison?: {
      periodDays: number;
      beforeSessions: number;
      afterSessions: number;
      sessionsDeltaPct: number | null;
      beforeConversions: number;
      afterConversions: number;
      conversionsDeltaPct: number | null;
    };
    message: string;
  };
}

export interface AiVisibilitySettings {
  id: string;
  projectId: string;
  enabledModels: string[];
  useOpenRouter: boolean;
  promptsQuota: number;
  scansPerMonth: number;
  targetCountry: string;
  targetCity: string | null;
  targetLanguages: string[];
  updatedAt: string;
}

export interface AvAction {
  id: string;
  title: string;
  category: string;
  priority: number;
  status: string;
  identifiedAt?: string;
  createdAt?: string;
  recommendedAction?: string;
  lifecycle?: string;
}

export interface AvUnifiedIntelligence {
  domain: string;
  brandName: string;
  industry: string;
  city: string | null;
  crawlStatus: {
    lastCrawlAt: string | null;
    status: string;
    openIssuesCount: number;
    healthScore: number | null;
  };
  searchConsole: {
    connected: boolean;
  };
  competitorCount: number;
  activePromptsCount: number;
  visibilityScore: number | null;
  cycleId: string;
  opportunitiesCount: number;
}

export type InsightLevel = "HIGH" | "MEDIUM" | "LOW";

export interface ReportBusinessContext {
  businessName: string;
  domain: string | null;
  industry: string | null;
  businessModel: string | null;
  summary: string | null;
  targetAudience: string | null;
  businessGoal: string | null;
  offerings: string[];
  primaryCity: string | null;
  state: string | null;
  country: string | null;
  serviceAreas: string[];
  coveredAreas: string[];
  missingAreas: string[];
  keyPages: Array<{ path: string; title: string; pageType: string }>;
  catalogHighlights: Array<{ name: string; price: string | null; stock: string | null; url: string }>;
  trustSignals: string[];
  localPresence: {
    rating: number | null;
    reviewCount: number | null;
    address: string | null;
    businessName: string | null;
  } | null;
  crossModuleSnapshot: {
    auditHealthScore: number | null;
    pagesAudited: number;
    openHighIssues: number;
    aiCitationSharePct: number | null;
    rivalCount: number;
  };
}

export interface ReportPossibilityScenario {
  tier: "conservative" | "realistic" | "aggressive";
  timeframe: string;
  headline: string;
  expectedOutcome: string;
  assumptions: string[];
  unlocksBy: string[];
}

export type ReportMethodCategory =
  | "TECHNICAL"
  | "HYPER_LOCAL"
  | "CONTENT"
  | "CONVERSION"
  | "OFF_SITE_AUTHORITY"
  | "AI_CITATIONS"
  | "ANALYTICS";

export interface ReportGrowthMethod {
  category: ReportMethodCategory;
  title: string;
  objective: string;
  whyForThisBusiness: string;
  howToApply: string[];
  owner: "you" | "developer" | "both";
  effort: "low" | "medium" | "high";
  expectedImpact: "high" | "medium" | "low";
  verifyWith: string;
}

export type ReportReadyAssetKind =
  | "TITLE_META"
  | "LANDING_PAGE_BRIEF"
  | "FAQ_BLOCK"
  | "AI_QUOTABLE_SUMMARY"
  | "GBP_POST"
  | "SCHEMA_SNIPPET"
  | "CONVERSION_CTA"
  | "OUTREACH_TEMPLATE";

export interface ReportReadyAsset {
  kind: ReportReadyAssetKind;
  title: string;
  targetUrlOrChannel: string;
  copyText: string;
  usageNote: string;
}

export interface ReportRoadmapMilestone {
  phase: string;
  goal: string;
  ownerTasks: string[];
  developerTasks: string[];
  kpiTarget: string;
}

export interface ReportGrowthPlaybook {
  businessAngle: string;
  possibilities: ReportPossibilityScenario[];
  methods: ReportGrowthMethod[];
  readyToUseAssets: ReportReadyAsset[];
  roadmap90Day: ReportRoadmapMilestone[];
}

/** AI-written analysis of measured citation data. Never generated before a sweep. */
export interface VisibilityInsights {
  projectId: string;
  status: "READY" | "NO_DATA";
  generatedAt: string;
  model: string | null;
  question: string | null;
  basedOn: {
    periodDays: number;
    checks: number;
    cited: number;
    failedChecks: number;
    prompts: number;
    competitors: number;
    crawlIssues: number;
  };
  summary: string | null;
  answer: string | null;
  findings: { title: string; detail: string; evidence: string }[];
  recommendations: {
    title: string;
    category: "CONTENT" | "TECHNICAL" | "AUTHORITY" | "ON_PAGE";
    priority: InsightLevel;
    effort: InsightLevel;
    rationale: string;
    evidence: string;
  }[];
  businessContext?: ReportBusinessContext | null;
  playbook?: ReportGrowthPlaybook;
}

export type QuestionGroup = "BUYER" | "REPUTATION";

export interface PageSignals {
  directAnswer: boolean;
  directAnswerText: string | null;
  faq: boolean;
  faqSource: "SCHEMA" | "HEADINGS" | null;
  schemaTypes: string[];
  termCoverage: number;
  missingTerms: string[];
  wordCount: number;
  htmlAvailable: boolean;
}

/** One tracked question joined to the Website Audit and Competitor Intelligence. */
export interface QuestionAnalysis {
  id: string;
  text: string;
  cluster: string | null;
  group: QuestionGroup;
  outcome: "NOT_MEASURED" | "FAILED" | "CITED" | "NOT_CITED";
  answer: {
    assistant: string;
    model: string | null;
    checkedAt: string;
    cited: boolean;
    position: number | null;
    competitorsCited: string[];
    answerExcerpt: string | null;
  } | null;
  failure: string | null;
  verdict: "CONTENT_GAP" | "PAGE_HAS_ISSUES" | "PAGE_FOUND" | "NOT_APPLICABLE";
  ownPage: {
    url: string;
    title: string | null;
    matchScore: number;
    signals: PageSignals;
    issues: { issueType: string; severity: string; description: string }[];
  } | null;
  rivals: {
    domain: string;
    label: string;
    crawled: boolean;
    page: { url: string; title: string | null; matchScore: number; signals: PageSignals } | null;
  }[];
  comparison: {
    signal: "DIRECT_ANSWER" | "FAQ" | "SCHEMA" | "TERM_COVERAGE";
    label: string;
    you: string;
    rival: string;
    rivalDomain: string;
    rivalAhead: boolean;
  }[];
}

export interface QuestionAnalysisReport {
  projectId: string;
  auditAvailable: boolean;
  auditedPages: number;
  competitorsTracked: number;
  competitorsCrawled: number;
  questions: QuestionAnalysis[];
}

export interface QuestionSuggestion {
  text: string;
  source: "OWN_PAGE" | "RIVAL_PAGE" | "CONTENT_GAP";
  evidenceUrl: string | null;
  evidence: string;
  competitorDomain: string | null;
}

export interface GscPromptSuggestionItem {
  sourceQuery: string;
  suggestedPrompt: string;
  category: string;
  journeyStage: string;
  impressions: number;
  clicks: number;
  avgPosition: number | null;
  isAlreadyTracked: boolean;
}

export interface GscPromptSuggestionsResponse {
  connected: boolean;
  reason?: string;
  message?: string;
  queryCount: number;
  totalImpressions: number;
  totalClicks: number;
  suggestions: GscPromptSuggestionItem[];
  quota: {
    current: number;
    limit: number;
    remaining: number;
  };
}

export interface TrackedPromptRow {
  id: string;
  text: string;
  category?: string;
  group?: QuestionGroup;
  intent: string | null;
  cluster: string | null;
  sourceQuery?: string | null;
  estimatedVolume: number | null;
  isActive: boolean;
  latestChecks: {
    assistant: string;
    checkedAt: string;
    cited: boolean;
    position: number | null;
    citedUrl: string | null;
    competitorsCited: string[];
    error: string | null;
    model: string | null;
    answerExcerpt: string | null;
  }[];
}

export interface PortfolioClient {
  projectId: string;
  name: string;
  domain: string | null;
  initials: string;
  tier: string | null;
  retainerMonthlyMinor: number | null;
  retainerCurrency: string;
  /** Null means unmeasured — never render it as 0%. */
  aiCitationSharePct: number | null;
  aiDeltaPt: number | null;
  health: number | null;
  trackedPrompts: number;
  averagePosition: number | null;
  criticalIssues: number;
  openRegressions?: number;
  activePipelineStatus?: string | null;
  monthlyReport?: {
    month: string;
    isLocked: boolean;
    shareToken: string | null;
    lockedAt: string | null;
  };
  trend: number[];
  lastCrawledAt: string | null;
}

export interface PortfolioResponse {
  clients: PortfolioClient[];
  summary: {
    portfolioAiSharePct: number | null;
    portfolioAiDeltaPt: number | null;
    promptsTracked: number;
    clientsImproving: number;
    clientsDeclining: number;
    clientCount: number;
    openCriticals: number;
    openRegressions?: number;
    lockedReportsCount?: number;
    mrrMinor: number;
    mrrCurrency: string;
    clientsWithoutRetainer: number;
  };
  alerts: {
    projectId: string;
    title: string;
    detail: string;
    tag: 'AI' | 'CRAWL' | 'SETUP' | 'REGRESSION';
    severity: 'critical' | 'warning' | 'info';
  }[];
}

export interface BulkDeliverReportsResponse {
  month: string;
  deliveredCount: number;
  totalClients: number;
  clients: Array<{
    projectId: string;
    name: string;
    domain: string | null;
    shareToken: string | null;
    lockedAt: string | null;
    error?: string;
  }>;
}

export type CrawlFrequencyType = "OFF" | "DAILY" | "WEEKLY" | "BIWEEKLY" | "MONTHLY";

export interface ProjectAutomationSettings {
  projectId: string;
  crawlFrequency: CrawlFrequencyType;
  pipelineMode: "CRAWL_ONLY" | "FULL_PIPELINE";
  maxDepth: number;
  maxConcurrency: number;
  useSitemap: boolean;
  autoStageLowRisk: boolean;
  agentAutonomy: Record<string, unknown>;
  nextScheduledRunAt: string | null;
  lastScheduledRunAt: string | null;
  lastScheduledStatus: string | null;
  updatedAt: string | null;
  recentRuns: Array<{
    id: string;
    kind: "CRAWL" | "PIPELINE";
    status: string;
    startedAt: string;
    finishedAt: string | null;
    summary: string;
  }>;
}

export interface UpdateProjectAutomationSettingsInput {
  crawlFrequency?: CrawlFrequencyType;
  pipelineMode?: "CRAWL_ONLY" | "FULL_PIPELINE";
  maxDepth?: number;
  maxConcurrency?: number;
  useSitemap?: boolean;
  autoStageLowRisk?: boolean;
  agentAutonomy?: Record<string, unknown>;
}

export interface BatchCmsFixItem {
  findingId?: string;
  targetUrl: string;
  field: string;
  beforeValue?: string;
  afterValue: string;
  findingTitle?: string;
  publishMode?: "draft" | "publish";
}

export interface BatchCmsFixResponse {
  platform: "WORDPRESS" | "SHOPIFY" | "WEBFLOW";
  publishMode: "draft" | "publish";
  total: number;
  applied: number;
  failed: number;
  results: Array<{
    findingId?: string;
    targetUrl: string;
    field: string;
    runId?: string;
    status: "APPLIED" | "FAILED";
    message?: string;
    error?: string;
  }>;
}

export type ContentStudioKind =
  | "ARTICLE"
  | "BRIEF"
  | "GBP_POST"
  | "FAQ"
  | "REVIEW_REPLY"
  | "LANDING_PAGE_OUTLINE"
  | "SCHEMA_MARKUP";

export interface ContentStudioPiece {
  id: string;
  projectId: string;
  kind: ContentStudioKind;
  status: "PLANNED" | "DRAFTED" | "COMMITTED" | "PUBLISHED" | "REJECTED";
  title: string;
  slug: string;
  targetQuery: string | null;
  rationale: string | null;
  metaDescription: string | null;
  body: string | null;
  generatedByModel: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateContentStudioDraftInput {
  kind: ContentStudioKind;
  topic?: string;
  targetQuery?: string;
  pageUrl?: string;
  location?: string;
  reviewText?: string;
  reviewRating?: number;
  reviewAuthor?: string;
}

export interface PublishContentDraftResponse {
  piece: ContentStudioPiece;
  publishResult: {
    published: boolean;
    platform: "WORDPRESS" | "SHOPIFY" | "WEBFLOW";
    externalId: string;
    externalUrl: string | null;
    status: string;
    message: string;
  };
}

export interface WebhookEventsMatrix {
  healthDrop: boolean;
  regressionDetected: boolean;
  crawlCompleted: boolean;
  fixRolledBack: boolean;
  monthlyReportLocked: boolean;
}

export interface WebhookDeliveryLogRecord {
  id: string;
  channel: string;
  event: string;
  targetHost: string;
  status: string;
  statusCode: number | null;
  latencyMs: number;
  summary: string;
  error: string | null;
  payload: Record<string, unknown>;
  createdAt: string;
}

export interface WebhookConfigResponse {
  projectId: string;
  enabled: boolean;
  slackUrl: string;
  discordUrl: string;
  restUrl: string;
  hasSecretToken: boolean;
  events: WebhookEventsMatrix;
  updatedAt: string | null;
  logs: WebhookDeliveryLogRecord[];
}

export interface UpdateWebhookConfigInput {
  enabled?: boolean;
  slackUrl?: string | null;
  discordUrl?: string | null;
  restUrl?: string | null;
  secretToken?: string | null;
  events?: Partial<WebhookEventsMatrix>;
}

export type BacklinkOutreachKind = "LOST_LINK_RECOVERY" | "COMPETITOR_GAP";
export type BacklinkOutreachStatus =
  | "IDENTIFIED"
  | "DRAFTED"
  | "CONTACTED"
  | "RECOVERED"
  | "DISMISSED";

export interface BacklinkOutreachItem {
  id: string;
  projectId: string;
  kind: BacklinkOutreachKind;
  sourceUrl: string;
  sourceDomain: string;
  targetUrl: string | null;
  contactEmail: string | null;
  status: BacklinkOutreachStatus;
  subject: string | null;
  emailDraft: string | null;
  notes: string | null;
  lastContactedAt: string | null;
  recoveredAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BacklinkOutreachCandidate {
  kind: BacklinkOutreachKind;
  sourceUrl: string;
  sourceDomain: string;
  targetUrl: string | null;
  reason: string;
}

export interface BacklinkOutreachWorkspace {
  summary: {
    totalTracked: number;
    identified: number;
    drafted: number;
    contacted: number;
    recovered: number;
    lostCandidates: number;
    gapCandidates: number;
  };
  items: BacklinkOutreachItem[];
  candidates: BacklinkOutreachCandidate[];
}

export interface CrawlJob {
  id: string;
  status: string;
  pagesCrawled: number;
  pagesDiscovered?: number;
  pageLimit?: number | null;
  issuesFound: number;
  healthScore?: number | null;
  uniqueIssuesCount?: number;
  resolvedIssuesCount?: number;
  qualityDiagnostics?: CrawlQualityDiagnostics | null;
  startedAt: string | null;
  finishedAt: string | null;
  website?: { domain: string; url: string };
  /**
   * Set when the newest attempt failed and this (older, successful) crawl is
   * returned instead, so the screen can say the re-audit did not finish.
   */
  latestAttempt?: {
    id: string;
    status: string;
    errorMessage: string | null;
    startedAt: string | null;
    finishedAt: string | null;
  } | null;
  /** While this crawl is PENDING/RUNNING: the last completed crawl's figures, to show meanwhile. */
  lastCompleted?: {
    id: string;
    pagesCrawled: number;
    pagesDiscovered?: number;
    pageLimit?: number | null;
    issuesFound: number;
    healthScore: number | null;
    finishedAt: string | null;
  } | null;
}

/** One completed crawl, for trend lines. Only finished runs are returned. */
export interface CrawlHistoryPoint {
  id: string;
  pagesCrawled: number;
  pagesDiscovered?: number;
  attempted?: number | null;
  /** Successfully fetched HTTP 2xx pages. Null means this legacy crawl did not save outcomes. */
  readable?: number | null;
  redirected?: number | null;
  errored?: number | null;
  blocked?: number | null;
  unreachable?: number | null;
  healthPagesScored?: number | null;
  healthCoverageRatio?: number | null;
  issuesFound: number;
  uniqueIssuesCount?: number;
  startedAt: string | null;
  finishedAt: string | null;
  performance?: { pagesMeasured: number; lcpMs: number | null; inpMs: number | null; clsScore: number | null; performanceScore: number | null };
}

export interface CrawlPage {
  id: string;
  url: string;
  statusCode: number;
  title: string | null;
  wordCount: number;
  readingTimeMin: number;
  crawledAt: string;
  // The pages endpoint does a `findMany` with no `select`, so every Page
  // column comes back. These were missing here, which is what pushed the
  // split-crawl inspector onto `any`.
  h1: string[];
  h2: string[];
  pageType: string;
  metaDescription: string | null;
  canonicalUrl: string | null;
  responseTimeMs: number;
  performance?: CrawlPerformance | null;
  /// Computed by the crawler from robots.txt, meta robots, X-Robots-Tag and
  /// the canonical - never from the status code. UNKNOWN is a real answer and
  /// must render grey, not red.
  indexability?: "INDEXABLE" | "NOT_INDEXABLE" | "UNKNOWN" | null;
  indexabilityReason?: Array<{ code: string; evidence: string }> | null;
  /// True when this page's content exists only after JavaScript runs.
  jsRequired?: boolean | null;
  /// sitemap | link | bundle | seed | robots
  discoverySource?: string | null;
  /// The origin answered with a challenge a browser would not get. Distinct
  /// from an error: it is a suspicion carrying evidence, not a recorded status.
  blockedSuspected?: boolean | null;
  /// Every redirect hop, not just the endpoints.
  statusChain?: Array<{ url: string; status: number; location?: string }> | null;
}

export interface CrawlPerformance {
  id: string;
  performanceScore: number | null;
  lcpMs: number | null;
  inpMs: number | null;
  clsScore: number | null;
}

export interface HtmlSnapshotSummary {
  title: string | null;
  titleCount: number;
  metaDescription: string | null;
  metaDescriptionCount: number;
  h1: string[];
  canonicalUrl: string | null;
  wordCount: number;
  internalLinksCount: number;
}

export interface PageXrayResponse {
  page: CrawlPage & {
    finalUrl?: string | null;
    contentType?: string | null;
    robotsMeta?: string | null;
    schemas?: Array<{
      id: string;
      schemaType: string;
      isValid: boolean;
      validationErrors: string[];
      rawJson: string | null;
    }>;
    issues?: Array<{
      id: string;
      issueType: string;
      severity: string;
      category: string;
      description: string;
      recommendation: string | null;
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
      status: string;
    }>;
  };
  rawSummary: HtmlSnapshotSummary | null;
  renderedSummary: HtmlSnapshotSummary | null;
  hasRawSnapshot: boolean;
  hasRenderedSnapshot: boolean;
  clickDepth: number | null;
  linkEquityScore: number | null;
  incomingLinksCount: number;
  outgoingLinksCount: number;
  incomingLinks: Array<{ fromUrl: string; fromTitle: string | null; anchorText: string | null }>;
  outgoingLinks: Array<{ targetUrl: string; anchorText: string | null; isNofollow: boolean }>;
}

export interface AiReadinessResponse {
  domain: string;
  robotsTxtFound: boolean;
  aiBots: Array<{
    bot: string;
    vendor: string;
    purpose: string;
    status: "ALLOWED" | "BLOCKED" | "UNSPECIFIED";
    matchedRule: string | null;
  }>;
  llmsTxt: {
    exists: boolean;
    status: number;
    preview: string | null;
    generatedTemplate: string;
  };
  jsBlindness: {
    totalIndexable: number;
    jsDependentCount: number;
    blindnessPct: number;
  };
  schemaCoverage: Array<{
    type: string;
    pageCount: number;
    validCount: number;
    invalidCount: number;
  }>;
  architecture: {
    depthBuckets: {
      depth0: number;
      depth1: number;
      depth2: number;
      depth3: number;
      depth4Plus: number;
      unreached: number;
    };
    topAuthorityPages: Array<{
      url: string;
      title: string | null;
      pageType: string;
      depth: number | null;
      equity: number;
      isMoney: boolean;
    }>;
    starvedMoneyPages: Array<{
      url: string;
      title: string | null;
      pageType: string;
      depth: number | null;
      equity: number;
      isMoney: boolean;
    }>;
  };
}

export interface CrawlIssue {
  id: string;
  issueType: string;
  severity: "CRITICAL" | "HIGH" | "MEDIUM" | "LOW";
  affectedUrl: string;
  description: string;
  recommendation: string;
  status: string;
  aiFixAvailable: boolean;
  confidence?: "CONFIRMED" | "LIKELY" | "ADVISORY";
  impact?: string | null;
  explanation?: string | null;
  evidence?: string | null;
  dedupKey?: string | null;
  category?: string | null;
  page?: { url: string; pageType?: string; statusCode?: number } | null;
}

export interface ContentPiece {
  id: string;
  title: string;
  slug: string;
  format: string | null;
  targetQuery: string | null;
  rationale: string | null;
  status: "PLANNED" | "DRAFTED" | "COMMITTED" | "PUBLISHED" | "REJECTED";
  filePath: string | null;
  generatedByModel: string | null;
  metaDescription: string | null;
  body?: string | null;
  createdAt: string;
}

/** A metric with its change against the period before, or null when there is none. */
export interface GscMetric {
  current: number;
  previous: number | null;
  /** Null when the earlier period predates the synced data — never a made-up zero. */
  change: number | null;
  changePct: number | null;
  /** Set on average position, where a smaller number is an improvement. */
  lowerIsBetter?: boolean;
}

export interface GscSummary {
  range: { start: string; end: string };
  comparisonRange: { start: string; end: string } | null;
  clicks: GscMetric;
  impressions: GscMetric;
  ctr: GscMetric;
  position: GscMetric;
  daysWithData: number;
}

export interface GscPoint {
  date: string;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
}

export interface GscRow {
  key: string;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
}

export interface GscStrikingDistanceRow extends GscRow {
  /** The thresholds this row was selected by, so the judgement is visible. */
  criteria: { minPosition: number; maxPosition: number; minImpressions: number; days: number };
}

export interface GscCtrOpportunity extends GscRow {
  expectedCtr: number;
  shortfall: number;
  estimatedMissedClicks: number;
}

export interface GscDecliningRow {
  query: string;
  previousPosition: number;
  currentPosition: number;
  positionChange: number;
  previousClicks: number;
  currentClicks: number;
  impressions: number;
}

export interface GoogleProviderStatus {
  id: "search_console" | "analytics" | "business_profile";
  label: string;
  /** Google gates this API behind its own approval; a Connect button would 403. */
  requiresGoogleApproval: boolean;
  selectionLabel: string;
  status: "NOT_CONNECTED" | "NEEDS_SELECTION" | "CONNECTED" | "NEEDS_REAUTH" | "ERROR" | "DISCONNECTED";
  statusMessage: string | null;
  selectedResourceId: string | null;
  selectedResourceName: string | null;
  googleAccountEmail: string | null;
  lastSyncedAt: string | null;
  nextSyncAt: string | null;
  dataState: "NOT_CONNECTED" | "CONNECTED" | "AUTHORIZED" | "SYNCING" | "DATA_AVAILABLE" | "NO_DATA_AVAILABLE" | "PERMISSION_DENIED" | "EXPIRED" | "FAILED" | "STALE" | null;
  dataStatusMessage: string | null;
  verifiedDomainMatch: boolean | null;
  dataPeriodStart: string | null;
  dataPeriodEnd: string | null;
}

export interface GoogleConnectionStatus {
  /** Whether this deployment has Google credentials at all. */
  configuration: { configured: boolean };
  providers: GoogleProviderStatus[];
}

/** One thing the evidence for an opportunity rests on. */
export interface OpportunityEvidence {
  label: string;
  value: string;
  /** Which system said so. Never blank — a claim with no source is a guess. */
  source: string;
}

interface ExternalExecutionRoute {
  label: string;
  href: string;
  badge: string;
  reason: string;
}

export interface FindingExecutionMode {
  canGitHubPr: boolean;
  canCms: boolean;
  externalRoute: ExternalExecutionRoute | null;
}

export interface GrowthOpportunity {
  execution?: FindingExecutionMode;
  id: string;
  projectId?: string;
  fingerprint?: string;
  source: "SEARCH_CONSOLE" | "COMPETITOR" | "WEBSITE" | "ANALYTICS" | "LOCAL" | "MARKET" | "BACKLINKS";
  category: "SEO" | "CONTENT" | "LOCAL" | "TECHNICAL" | "MARKETING" | "BUSINESS" | "COMPETITOR";
  title: string;
  summary: string;
  evidence: OpportunityEvidence[];
  recommendedAction: string;
  /** A band, never a currency figure — see the detection service. */
  potential: "HIGH" | "MEDIUM" | "LOW";
  effort: "HIGH" | "MEDIUM" | "LOW";
  confidence: number;
  priority: number;
  affectedPages: string[];
  createdAt?: string | null;
  updatedAt?: string | null;
  status: "OPEN" | "ACTIONED" | "DISMISSED" | "RESOLVED";
  lifecycle?:
  | "DETECTED"
  | "QUEUED"
  | "SNOOZED"
  | "DISMISSED"
  | "APPROVED"
  | "APPLYING"
  | "VERIFYING"
  | "VERIFIED"
  | "MEASURED"
  | "FAILED"
  | "RESOLVED";
  snoozeUntil?: string | null;
  dismissReason?: string | null;
  lastTransitionAt?: string;
  transitions?: Array<{ from: string; to: string; at: string; actor: { type: string; id?: string }; reason?: string | null }>;
  fixClass?: "AUTO" | "APPROVAL" | "MANUAL";
  impact?: number;
  detailType?: string | null;
  detailRef?: string | null;
  affectedCount?: number;
  resolvedAt?: string | null;
  detectedAt: string;
  lastSeenAt: string;
}

export interface FindingListResponse {
  items: GrowthOpportunity[];
  nextCursor: string | null;
  counts: {
    bySource: Record<string, number>;
    byFixClass: Record<string, number>;
    total: number;
  };
}

export interface OpportunityList {
  total: number;
  byCategory: Record<string, number>;
  opportunities: GrowthOpportunity[];
}

export interface Ga4Metric {
  current: number;
  previous: number | null;
  change: number | null;
  changePct: number | null;
}

export interface Ga4Summary {
  range: { start: string; end: string };
  comparisonRange: { start: string; end: string } | null;
  users: Ga4Metric;
  sessions: Ga4Metric;
  engagementRate: Ga4Metric;
  /** Null when the property has no key events configured — never a zero. */
  conversions: Ga4Metric | null;
  revenue: Ga4Metric | null;
  conversionTrackingConfigured: boolean;
  revenueTrackingConfigured: boolean;
  daysWithData: number;
}

export interface Ga4Point {
  date: string;
  users: number;
  sessions: number;
  engagementRate: number;
  conversions: number | null;
  revenue: number | null;
}

export type Ga4RangeKey = "7d" | "28d" | "90d";

export interface Ga4ReportTotals {
  sessions: number;
  activeUsers: number;
  newUsers: number;
  engagedSessions: number;
  /** 0-1. */
  engagementRate: number;
  /** Seconds per active user. */
  averageEngagementTimeSec: number;
  views: number;
  /** Null when the property has no key events reporting — never zero. */
  keyEvents: number | null;
}

export interface Ga4ReportData {
  startDate: string;
  endDate: string;
  empty: boolean;
  totals: Ga4ReportTotals;
  daily: { date: string; sessions: number; users: number; newUsers?: number; returningUsers?: number }[];
  landingPages: { page: string; sessions: number; engagementRate: number; keyEvents: number | null }[];
  /** Engagement and key events are absent from snapshots stored before they were fetched per channel; the next refresh adds them. */
  channels: { channel: string; sessions: number; users: number; organic: boolean; engagementRate?: number; keyEvents?: number | null }[];
  organicSearchSessions: number;
  countries: { country: string; sessions: number; users: number }[];
  /** Where visits came from, by source and medium. Absent until the first refresh after sources were added. */
  sources?: { source: string; medium: string; channel: string; sessions: number; users: number; engagementRate: number; keyEvents: number | null }[];
  /** Absent until the first refresh after cities were added. */
  cities?: { city: string; country: string; sessions: number; users: number }[];
}

/** One GA4 window for the workspace, or the reason there is none. */
export interface Ga4Report {
  state: "NOT_CONNECTED" | "NEEDS_SELECTION" | "NEEDS_REAUTH" | "ERROR" | "NEVER_SYNCED" | "EMPTY" | "READY";
  message: string | null;
  range: Ga4RangeKey;
  propertyName: string | null;
  googleAccountEmail: string | null;
  lastSyncedAt: string | null;
  /** A refresh that failed after the data shown was fetched. */
  lastError: string | null;
  data: Ga4ReportData | null;
}

/** A page with its search performance and its business outcome side by side. */
export interface PageValueRow {
  page: string;
  clicks: number;
  impressions: number;
  position: number;
  /** Null when the page has no GA4 landing-page row — it ranked but was never landed on. */
  sessions: number | null;
  conversions: number | null;
  revenue: number | null;
  conversionRate: number | null;
}

export interface PageValue {
  rows: PageValueRow[];
  hasSearchData: boolean;
  hasAnalyticsData: boolean;
}

// ── Google section ─────────────────────────────────────────────────────────

export type GoogleSource = "GSC" | "GA4" | "Reigel";

export interface GoogleSourceStatus {
  connected: boolean;
  /** NOT_CONNECTED | NEEDS_SELECTION | NEEDS_REAUTH | ERROR | NEVER_SYNCED | EMPTY | READY */
  state: string;
  message: string | null;
  lastSyncedAt: string | null;
  hasData: boolean;
  propertyName: string | null;
  accountEmail: string | null;
}

export interface GoogleKpi {
  key: string;
  label: string;
  source: "GSC" | "GA4";
  format: "count" | "percent" | "position" | "currency";
  /** Null when not measured; `note` says why. */
  value: number | null;
  previous: number | null;
  delta: { kind: "pct" | "pts" | "places"; value: number } | null;
  lowerIsBetter: boolean;
  /** Real daily values, or null where none are stored. */
  sparkline: number[] | null;
  note: string | null;
}

export interface GoogleFunnelStage {
  key: "impressions" | "clicks" | "sessions" | "engaged" | "keyEvents" | "revenue";
  label: string;
  source: GoogleSource;
  value: number | null;
  rate: number | null;
  rateLabel: string | null;
  note: string | null;
}

export interface GoogleEvidence {
  label: string;
  value: string;
  source: GoogleSource;
}

export interface GoogleHeadline {
  id: string;
  tone: "good" | "bad" | "warn" | "neutral";
  text: string;
  evidence: GoogleEvidence[];
  links: { label: string; view: string; segment?: string }[];
  confidence: "HIGH" | "MEDIUM" | "LOW";
  source: GoogleSource | "GSC+GA4";
}

export interface GoogleOverview {
  days: 7 | 28 | 90;
  sources: {
    searchConsole: GoogleSourceStatus;
    analytics: GoogleSourceStatus & { needsRefresh: boolean };
    crawler: { lastCrawledAt: string | null };
  };
  windows: {
    search: { start: string; end: string; comparison: { start: string; end: string } | null } | null;
    analytics: { start: string; end: string; comparison: { start: string; end: string } | null } | null;
  };
  kpis: GoogleKpi[];
  series: {
    search: { date: string; clicks: number; impressions: number; ctr: number; position: number }[];
    organic: { date: string; sessions: number; users: number; keyEvents: number | null; revenue: number | null }[];
  };
  funnel: GoogleFunnelStage[];
  headlines: GoogleHeadline[];
}

export type GooglePageSegment =
  | "top-traffic"
  | "top-impressions"
  | "top-converting"
  | "declining"
  | "growing"
  | "high-impressions-low-ctr"
  | "high-traffic-low-conversion"
  | "low-traffic-high-conversion"
  | "ranking-opportunity"
  | "technical-risk";

export interface GooglePageRow {
  key: string;
  url: string;
  gsc: {
    clicks: number;
    impressions: number;
    ctr: number;
    position: number;
    previousClicks: number | null;
    previousImpressions: number | null;
    clicksChangePct: number | null;
  } | null;
  ga: {
    users: number;
    sessions: number;
    engagementRate: number;
    averageEngagementTimeSec: number;
    keyEvents: number | null;
    revenue: number | null;
  } | null;
  technicalRisk: string | null;
  segments: GooglePageSegment[];
  trend: number[];
}

export interface GooglePages {
  days: 7 | 28 | 90;
  windows: {
    search: { start: string; end: string; comparison: { start: string; end: string } | null };
    analytics: { start: string; end: string } | null;
  } | null;
  sources: {
    searchConsole: { hasData: boolean };
    analytics: { state: string; message: string | null; hasOrganic: boolean; needsRefresh: boolean; conversionsMeasured: boolean };
  };
  criteria: Partial<Record<GooglePageSegment, string>>;
  segmentCounts: Record<GooglePageSegment, number>;
  total: number;
  rows: GooglePageRow[];
}

export interface GoogleKeywordMovement {
  days: 7 | 28 | 90;
  range: { start: string; end: string };
  comparisonRange: { start: string; end: string } | null;
  /** Null when no earlier period is stored, so nothing can be called new or rising. */
  new: { query: string; clicks: number; impressions: number; position: number }[] | null;
  rising:
  | {
    query: string;
    clicks: number;
    previousClicks: number;
    clicksChange: number;
    clicksChangePct: number | null;
    position: number;
    previousPosition: number;
    movement: number;
  }[]
  | null;
  /** Null when the query-by-page data has not been fetched. */
  cannibalization:
  | {
    query: string;
    impressions: number;
    clicks: number;
    pages: { page: string; clicks: number; impressions: number; position: number; share: number }[];
  }[]
  | null;
  rules: {
    minImpressions: number;
    risingMinExtraClicks: number;
    risingMinPct: number;
    risingMinPlaces: number;
    cannibalMinQueryImpressions: number;
    cannibalMinPageShare: number;
  };
}

export interface GoogleBreakdown {
  days: 7 | 28 | 90;
  dimension: "country" | "device";
  range: { start: string; end: string } | null;
  /** Null when nothing is stored yet; one refresh fetches it. */
  rows: GscRow[] | null;
}

/** Mirrors the backend's GoogleReport: the executive traffic & business improvement report on Search Console and Analytics 4. */
export type GoogleReportLevel = "high" | "medium" | "low";
export interface GoogleReportPriority {
  rank: number;
  title: string;
  platform: "GSC" | "GA4" | "BOTH";
  priority: GoogleReportLevel;
  effort: GoogleReportLevel;
  impact: GoogleReportLevel;
  evidence: string;
  whyItMatters: string;
  steps: string[];
  measureBy: string;
}
export interface GoogleReportRow {
  key: string;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
  extra?: string;
}
export interface BusinessTrafficContext {
  businessName: string | null;
  industry: string | null;
  summary: string | null;
  businessModel: string | null;
  targetAudience: string | null;
  businessGoal: string | null;
  offerings: string[];
  targetCities: string[];
  primaryCity: string | null;
  state: string | null;
  country: string | null;
  seedKeywords: string[];
  pagesAudited: number;
  crawledAt: string | null;
  healthScore: number | null;
  auditedPages: { path: string; title: string }[];
}
export interface LocationTrafficGap {
  location: string;
  source: "website_audit" | "business_profile" | "target_market";
  sessions: number;
  searchClicks: number;
  searchImpressions: number;
  status: "NO_CLICKS" | "LOW_TRAFFIC" | "ACTIVE";
  finding: string;
  plan: string;
  recommendedSteps: string[];
  relevantOfferings: string[];
  matchingPages: string[];
}
export interface TrafficQualityDiagnostics {
  botAndNoise: {
    suspectedBotSessions: number;
    notSetCitySessions: number;
    noiseShare: number;
    estimatedHumanSessions: number;
    suspectedBotCities: { city: string; country: string; sessions: number; reason: string }[];
    diagnosis: string;
  };
  conversionTracking: {
    status: "MISSING" | "ZERO_RECORDED" | "ACTIVE";
    keyEvents: number | null;
    conversionRate: number | null;
    recommendedEvents: string[];
    diagnosis: string;
  };
  attributionHealth: {
    status: "DARK_TRAFFIC_HIGH" | "UNASSIGNED_SPIKE" | "HEALTHY";
    directShare: number;
    unassignedShare: number;
    diagnosis: string;
    utmTemplates: { label: string; channel: string; url: string }[];
  };
  searchOpportunity: {
    strikingDistanceCount: number;
    ctrOpportunityCount: number;
    decliningCount: number;
    estimatedMissedClicks: number;
    indexedPages: number | null;
    notIndexedPages: number | null;
    indexableButNotIndexed: number | null;
    topWinQuery: { query: string; clicks: number; impressions: number; position: number; ctr: number } | null;
  };
  targetMarketFit: {
    targetCitySessions: number;
    nonTargetHumanSessions: number;
    targetMarketShare: number;
    topUntappedCities: { city: string; country: string; sessions: number }[];
  };
  aiVisibility: {
    answersMeasured: number;
    brandMentions: number;
    recommendations: number;
    mentionRate: number;
    measuredAt: string | null;
  } | null;
}
export interface GoogleReportFacts {
  days: number;
  site: string | null;
  searchConsole: { connected: boolean; hasData: boolean; lastSyncedAt: string | null; propertyName: string | null };
  analytics: { connected: boolean; hasData: boolean; lastSyncedAt: string | null; propertyName: string | null };
  kpis: { label: string; source: "GSC" | "GA4"; format: string; value: number | null; previous: number | null; change: string | null; note: string | null }[];
  topQueries: GoogleReportRow[];
  topPages: GoogleReportRow[];
  strikingDistance: GoogleReportRow[];
  ctrOpportunities: GoogleReportRow[];
  decliningQueries?: { query: string; previousPosition: number; currentPosition: number; previousClicks: number; currentClicks: number }[];
  newQueries?: string[];
  cannibalization?: string[];
  index?: {
    asked: number;
    indexed: number;
    notIndexed: number;
    indexableButNotIndexed: number;
    canonicalOverridden: number;
    topReasons: { state: string; count: number }[];
  } | null;
  alerts?: string[];
  traffic?: {
    sessions: number;
    users: number;
    engagementRate: number;
    keyEvents: number | null;
    channels: { channel: string; sessions: number; share: number; engagementRate: number | null; keyEvents: number | null }[];
    landingPages: { page: string; sessions: number; engagementRate: number; keyEvents: number | null }[];
    sources: { source: string; medium: string; channel: string; sessions: number; share: number; engagementRate: number; keyEvents: number | null }[];
    countries: { country: string; sessions: number }[];
    cities: { city: string; country: string; sessions: number }[];
  } | null;
  business?: BusinessTrafficContext | null;
  businessContext?: ReportBusinessContext | null;
  locationGaps?: LocationTrafficGap[];
  diagnostics?: TrafficQualityDiagnostics | null;
  notMeasured: string[];
}
export interface BusinessGrowthThesis {
  businessType: string;
  cleanOfferings: string[];
  idealCustomerProfile: string;
  northStarMetric: string;
  unfairAdvantage: string;
  revenueLevers: { lever: string; mechanism: string; timeframe: string }[];
}
export type AreaBlueprintTier = "DEFEND" | "CAPTURE" | "EXPAND";
export interface AreaGrowthBlueprint {
  area: string;
  tier: AreaBlueprintTier;
  businessFit: string;
  currentSignal: string;
  microLocalities: string[];
  targetKeywords: string[];
  landingPageBlueprint: {
    urlSlug: string;
    titleTag: string;
    metaDescription: string;
    h1: string;
    mustIncludeProof: string[];
  };
  acquisitionChannels: string[];
  firstActionThisWeek: string;
}
export interface GoogleReport {
  generatedAt: string;
  facts: GoogleReportFacts;
  analysis: {
    executiveSummary: string;
    businessStrategy?: BusinessGrowthThesis;
    areaGrowthBlueprints?: AreaGrowthBlueprint[];
    whereWeAre: {
      searchConsole: { verdict: string; points: string[] };
      analytics: { verdict: string; points: string[] };
    };
    priorities: GoogleReportPriority[];
    quickWins: string[];
    /** Absent on reports written before the marketing strategy was added. */
    marketingStrategy?: {
      summary: string;
      whereTrafficComesFrom: string[];
      channels: { channel: string; verdict: "grow" | "fix" | "start" | "maintain"; share: string; whatWeSee: string; strategy: string; actions: string[] }[];
      audience: string[];
    };
    plan: { week: string; actions: string[] }[];
    dataGaps: string[];
    playbook?: ReportGrowthPlaybook;
  } | null;
  model: string | null;
  analysisError: string | null;
  snapshotId?: string | null;
  forwardedToFixEngine?: number;
}

export interface GoogleAlertsReport {
  days: 7 | 28 | 90;
  comparable: boolean;
  alerts: {
    id: string;
    direction: "BAD" | "GOOD";
    severity: "HIGH" | "MEDIUM";
    title: string;
    detail: string;
    source: GoogleSource;
    view: string;
    segment?: string;
  }[];
  rules: { alertPct: number; minPrevious: number; ctrPoints: number; positionPlaces: number; pageDropPct: number; pageDropMinClicks: number };
}

export interface GoogleDiagnosisFinding {
  id: string;
  tone: "good" | "bad" | "warn" | "neutral";
  text: string;
  evidence: GoogleEvidence[];
  action: string;
  source: GoogleSource | "GSC+GA4";
  confidence: "HIGH" | "MEDIUM" | "LOW";
}

export interface GooglePageDetail {
  days: 7 | 28 | 90;
  key: string;
  url: string;
  found: boolean;
  gsc: NonNullable<GooglePageRow["gsc"]> | null;
  ga: {
    users: number;
    sessions: number;
    engagedSessions: number;
    views: number;
    engagementRate: number;
    averageEngagementTimeSec: number;
    keyEvents: number | null;
    revenue: number | null;
  } | null;
  queries: { query: string; clicks: number; impressions: number; ctr: number; position: number }[];
  history: { date: string; clicks: number; impressions: number; ctr: number; position: number }[];
  funnel: GoogleFunnelStage[];
  index: {
    verdict: string | null;
    coverageState: string | null;
    lastCrawlTime: string | null;
    googleCanonical: string | null;
    inspectedAt: string;
    error: string | null;
    meaning: string | null;
    action: string | null;
  } | null;
  crawl: {
    url: string;
    crawledAt: string;
    statusCode: number;
    responseTimeMs: number;
    title: string | null;
    metaDescription: string | null;
    canonicalUrl: string | null;
    h1Count: number;
    wordCount: number;
    indexability: string;
    jsRequired: boolean;
    schemas: { type: string; valid: boolean }[];
    performance: { performanceScore: number | null; lcpMs: number | null; clsScore: number | null; inpMs: number | null } | null;
    internalLinksIn: number;
    internalLinksOut: number;
    openIssues: { severity: string; issueType: string; description: string }[];
  } | null;
  diagnosis: GoogleDiagnosisFinding[];
  windows: { analytics: { start: string; end: string } | null };
}

/**
 * One measurement, or an honest reason there is none.
 *
 * A union rather than `number | null` on purpose: "not connected", "connected
 * but never synced" and "connected, synced, and not being measured" need three
 * different things said to the customer, and a nullable number can only say
 * one.
 */
export type Measure =
  | { state: "MEASURED"; value: number; changePct: number | null; source: string }
  | { state: "NOT_CONNECTED"; connect: string; reason: string }
  | { state: "NO_DATA"; reason: string };

export interface SiteHealth {
  state: "MEASURED";
  pagesCrawled: number;
  criticalIssues: number;
  totalIssues: number;
  // These three are returned by executive-summary.service.ts but were missing
  // here, which is why the reports page reached for them through `as any`.
  uniqueIssuesCount?: number;
  resolvedIssuesCount?: number;
  healthScore?: number | null;
  crawledAt: string | null;
  source: string;
}

/**
 * The website audit's findings, counted once.
 *
 * Every screen showing how many things are wrong reads this. The dashboard,
 * the audit and the Fix Engine each used to count for themselves, which is how
 * one crawl came to read as 100, 156 and 100 at once.
 */
export type IssueSeverity = "CRITICAL" | "HIGH" | "MEDIUM" | "LOW";
export type FixClass = "AUTO" | "APPROVAL" | "MANUAL";

export interface IssueCounts {
  /** Distinct findings still open. The headline number. */
  openFindings: number;
  /** Distinct problems with at least one open finding. The queue's length. */
  openGroups: number;
  /** Sums to openFindings, always. */
  bySeverity: Record<IssueSeverity, number>;
  /** Drives "Fix all safe (n)". */
  autoFixable: number;
  resolvedThisPeriod: number;
  regressedThisPeriod: number;
  pagesCrawled: number;
  /** URLs blocked by firewall, anti-bot challenge, or rate limit on the latest crawl. */
  blockedPages?: number;
  /** Null when no crawl has produced one — not zero. */
  healthScore: number | null;
  crawledAt: string | null;
}

export interface IssueGroup {
  fixTargets?: Array<{ id: string; url: string }>;
  groupKey: string;
  issueType: string;
  category: string | null;
  severity: IssueSeverity;
  confidence: "CONFIRMED" | "LIKELY" | "ADVISORY";
  affectedCount: number;
  findingOccurrences: number;
  sampleUrls: string[];
  aiFixAvailable: boolean;
  fixClass: FixClass;
  impact: number;
  reachAvailable: boolean;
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
  firstDetectedAt: string;
  regressionCount: number;
  title: string;
  summary: string;
  action: string;
  evidence: string | null;
  templateClusters?: import("./template-cluster").TemplateCluster[];
  fixLoop?: {
    findingId: string | null;
    lifecycle: string;
    prUrl?: string | null;
    prNumber?: number | null;
    verifiedAt?: string | null;
  } | null;
}

export interface IssueGroupList {
  groups: IssueGroup[];
  uniqueAffectedPages?: number;
  /** False means the order is not traffic-weighted, and the UI must say so. */
  reachAvailable: boolean;
}

export interface IssueGroupFilters {
  severity?: IssueSeverity;
  limit?: number;
}

export interface ExecutiveSummary {
  range: { days: number };
  connections: { searchConsole: boolean; analytics: boolean; businessProfile: boolean };
  headline: { searchClicks: Measure; impressions: Measure; sessions: Measure; conversions: Measure };
  siteHealth: SiteHealth | { state: "NO_DATA"; reason: string };
  openOpportunities: { total: number; highPotential: number };
}

export interface SiteRepository {
  id: string;
  projectId: string;
  owner: string;
  name: string;
  defaultBranch: string;
  framework: string;
  contentDir: string | null;
  autoMerge: boolean;
  tokenConfigured: boolean;
  reconnectRequired?: boolean;
  updatedAt: string;
}

export interface FixChangeReport {
  id: string;
  status: string;
  reviewState: 'OPEN' | 'MERGED' | 'CLOSED' | 'UNKNOWN';
  mergedAt: string | null;
  evidenceError: string | null;
  startedAt: string;
  pullRequestUrl: string | null;
  filesChanged: string[];
  error: string | null;
  skipped: string[];
  changes: {
    issueId: string; url: string; field: string; before: string | null; after: string;
    why: string; file: string; measuredAt: string | null;
    source?: string; dynamic?: boolean; expression?: string | null; beforeSource?: string;
    sourceModule?: string; findingTitle?: string;
    liveValue: string | null; checkedAt: string | null;
    verification: 'MATCHED' | 'DIFFERENT' | 'NOT_CHECKED' | 'UNSUPPORTED';
  }[];
}

export interface AutomationRun {
  id: string;
  kind: "FIXES" | "CONTENT";
  status: "PENDING" | "RUNNING" | "AWAITING_REVIEW" | "MERGED" | "FAILED";
  steps: {
    at: string;
    step: string;
    detail?: string;
    ok: boolean;
    findingId?: string;
    outcome?: string;
    nextStep?: string;
    change?: {
      issueId: string;
      url: string;
      field: string;
      before: string | null;
      after: string;
      why: string;
      file: string;
      measuredAt: string | null;
      sourceModule?: string;
      findingTitle?: string;
    };
  }[];
  error: string | null;
  branch: string | null;
  pullRequestUrl: string | null;
  filesChanged: string[];
  startedAt: string;
  finishedAt: string | null;
}

export interface QueueStat {
  name: string;
  active: number;
  waiting: number;
  delayed?: number;
  completed: number;
  failed: number;
  paused?: boolean;
  avgTime: string;
  status: string;
}

export interface LocalRanking {
  id: string;
  keyword: string;
  position: number;
  previousPos: number | null;
  searchVolume: number;
}

export interface LocalSeoData {
  id: string;
  projectId: string;
  businessName: string;
  address: string;
  placeId?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  rating: number;
  reviewCount: number;
  citationsCount: number;
  updatedAt: string;
  rankings?: LocalRanking[];
}
export interface GridNode {
  id: string;
  row: number;
  col: number;
  lat: number;
  lng: number;
  distanceKm: number;
  direction: string;
  /** Null when the business did not appear in the results here at all. */
  rank: number | null;
  businessFound: boolean;
  /** How many results the source actually returned at this coordinate. */
  resultCount: number;
  topCompetitors: {
    name: string;
    rank: number;
    rating?: number;
    reviewsCount?: number;
    distanceKm?: number;
    isClient: boolean;
  }[];
}

export interface GeoGridRunSummary {
  id: string;
  keyword: string;
  gridSize: number;
  radiusKm: number;
  averageRank: number | null;
  foundCount: number;
  top3Count: number;
  top10Count: number;
  pointCount: number;
  source: string;
  ranAt: string;
}

export interface GeoGridScanRequest {
  keyword: string;
  businessName?: string;
  lat?: number;
  lng?: number;
  locationQuery?: string;
  address?: string;
  gridSize?: 3 | 5 | 7 | 9;
  radiusKm?: number;
}

export interface GeoGridScanResult {
  keyword: string;
  businessName: string;
  centerCoordinates: { lat: number; lng: number };
  gridSize: number;
  radiusKm: number;
  scannedAt: string;
  /** Identifier of the stored run, so it can be compared with earlier ones. */
  runId: string;
  /** Where the ranks came from, e.g. "GOOGLE_PLACES". */
  source: string;
  metrics: {
    /** Mean of the ranks actually observed. Null when found nowhere. */
    averageGridRank: number | null;
    top3DominancePercentage: number;
    top1Count: number;
    top3Count: number;
    top10Count: number;
    unrankedCount: number;
    foundCount: number;
  };
  nodes: GridNode[];
  aiGeoActionPlan: {
    diagnosis: string;
    keyVulnerabilities: string[];
    actionItems: {
      action: string;
      impact: 'HIGH' | 'MEDIUM' | 'LOW';
      targetZone: string;
      description: string;
    }[];
  };
  model?: string;
}

export interface LocalReview {
  id: string;
  projectId: string;
  authorName: string;
  authorPhotoUrl?: string | null;
  rating: number;
  text?: string | null;
  time: string;
  relativeTime: string;
  aiDraftedReply?: string | null;
  replyStatus: string;
  createdAt: string;
  updatedAt: string;
}

// ── Google Business Profile (the real, synced connector)
//
// Every read below carries two envelopes, and the tabs are built around them.
// They exist because four very different situations all produce zero rows —
// not connected, connected but never synced, synced and this merchant really
// has none, and synced but Google refuses this Cloud project that source — and
// a screen that cannot tell them apart will pick one and be wrong.

/** Where the whole connection stands, as every Business Profile read reports it. */
export type GbpConnectionState =
  | "NOT_CONNECTED"
  | "NEEDS_SELECTION"
  | "NEEDS_REAUTH"
  | "ERROR"
  | "NEVER_SYNCED"
  | "SYNCED";

/** What happened last time one particular source was read. */
export type GbpSourceState = "OK" | "UNAVAILABLE" | "NEVER_ATTEMPTED";

export interface GbpConnection {
  state: GbpConnectionState;
  status: string;
  /** Safe to show: never a token, never a raw Google payload. */
  statusMessage: string | null;
  selectedResourceId: string | null;
  selectedResourceName: string | null;
  lastSyncedAt: string | null;
  /** Business Profile sits behind a Google application review, granted per Cloud project. */
  requiresGoogleApproval: boolean;
  /** False when the deployment itself is missing Google credentials — an operator problem. */
  configured: boolean;
}

export interface GbpSource {
  /** profile | performance | reviews | media | posts */
  name: string;
  state: GbpSourceState;
  message: string | null;
  /** 403 means "not approved for this Cloud project" rather than "broken". */
  httpStatus: number | null;
  lastSuccessAt: string | null;
  /** Null when the source never succeeded — distinct from 0, which means it looked and found none. */
  lastCount: number | null;
}

/**
 * Where a tab's data came from. `places` is the public Google Maps listing
 * (Places API), served while Business Profile has not delivered this source —
 * usually because Google has not approved the Cloud project yet.
 */
export type GbpDataSource = "business_profile" | "places";

/** The public-listing state, reported when a tab could not be filled from it. */
export interface GbpPlacesMeta {
  /** NO_PLACE: no Maps listing is attached. NOT_CONFIGURED: no Places key on the deployment. */
  state: "READY" | "NO_PLACE" | "FAILED" | "NOT_CONFIGURED";
  placeId: string | null;
  fetchedAt: string | null;
  /** Why the last Places read failed, naming the fix. */
  error: string | null;
  /** The Business Profile location's name, to prefill a Maps search. */
  suggestedQuery: string | null;
  googleMapsUri: string | null;
}

/** The two envelopes every Business Profile read carries. */
export interface GbpEnvelope {
  connection: GbpConnection;
  source: GbpSource;
  /** Absent on endpoints that never fall back, which are Business Profile only. */
  dataSource?: GbpDataSource;
  places?: GbpPlacesMeta;
}

export interface GbpLocationOption {
  /** Google's resource name, e.g. "locations/123". Passed straight back as `resourceId`. */
  id: string;
  accountId: string;
  title: string | null;
  address: string | null;
  primaryCategory: string | null;
  /** Google's own hasVoiceOfMerchant. Null means Google did not say. */
  verified: boolean | null;
}

export interface GbpLocationList {
  locations: GbpLocationOption[];
  /** Why an empty picker is empty: no Business Profile at all, or one with no location in it. */
  diagnostics: { accountsReturnedByGoogle: number; googleAccountHasAnyLocation: boolean };
}

export interface GbpSyncResult {
  syncedAt: string;
  counts: {
    reviews: number;
    photos: number;
    posts: number;
    services: number;
    metricDays: number;
  };
  /** PLACES_ONLY: Business Profile refused, but the public Maps listing was refreshed. */
  status: "SUCCEEDED" | "PARTIAL" | "FAILED" | "PLACES_ONLY" | string;
  /** Sources Google would not give up, by name. */
  failedSources: string[];
  /** Why Business Profile itself could not be read, when status is PLACES_ONLY. */
  businessProfileError?: string | null;
  places?: { state: GbpPlacesMeta["state"]; fetchedAt: string | null; error: string | null };
}

export interface GbpProfile {
  locationName: string;
  businessName: string | null;
  address: string | null;
  phone: string | null;
  website: string | null;
  description: string | null;
  primaryCategory: string | null;
  additionalCategories: { categoryId?: string | null; displayName?: string | null }[];
  hours: unknown;
  serviceArea: unknown;
  openStatus: string | null;
  latitude: number | null;
  longitude: number | null;
  placeId: string | null;
  mapsUri: string | null;
  newReviewUri: string | null;
  /** Null means Google did not say — render that as unknown, not as unverified. */
  verified: boolean | null;
  hasPendingEdits: boolean | null;
  syncedAt: string | null;
  /** Public listing only: the Maps rating and total review count. */
  rating?: number | null;
  reviewCount?: number | null;
  /** Public listing only: opening hours as Google words them, one line per day. */
  hoursText?: string[] | null;
  /** Public listing only: Google's own summary of the place — not the merchant's description. */
  editorialSummary?: string | null;
}

/**
 * Not a score. Every entry is a field Google can return, marked present when
 * Google actually returned a value for it. There is no weighting and no target,
 * so it is rendered as "5 of 9 fields present" and never as a percentage.
 */
export interface GbpCompleteness {
  present: number;
  total: number;
  fields: { field: string; present: boolean }[];
}

export interface GbpOverview extends GbpEnvelope {
  profile: GbpProfile | null;
  completeness: GbpCompleteness | null;
}

/** A metric Google never reported is null, never 0. */
export interface GbpMetricTotals {
  desktopMapsImpressions: number | null;
  desktopSearchImpressions: number | null;
  mobileMapsImpressions: number | null;
  mobileSearchImpressions: number | null;
  conversations: number | null;
  directionRequests: number | null;
  callClicks: number | null;
  websiteClicks: number | null;
  bookings: number | null;
  /** The four impression series summed; null unless at least one was reported. */
  impressions: number | null;
}

export interface GbpMetrics extends GbpEnvelope {
  range: { from: string; to: string; days: number };
  /** Null — not zeroes — when no synced day falls in the window. */
  totals: GbpMetricTotals | null;
  daily: (GbpMetricTotals & { date: string })[];
  /** How many days in the window Google actually reported. */
  coveredDays: number;
}

export interface GbpReview {
  id: string;
  googleReviewId: string | null;
  authorName: string;
  authorPhotoUrl: string | null;
  /** Null when Google would not state a star rating for this review. */
  rating: number | null;
  text: string | null;
  createTime: string | null;
  updateTime: string | null;
  googleReply: string | null;
  googleReplyUpdatedAt: string | null;
  aiDraftedReply: string | null;
  /** UNKNOWN for public-listing reviews: Places does not return the owner's replies. */
  replyStatus: string;
  /** Public listing only. */
  relativePublishTime?: string | null;
  googleMapsUri?: string | null;
  authorUri?: string | null;
}

export interface GbpReviews extends GbpEnvelope {
  reviews: GbpReview[];
  /** Averaged only over the reviews Google gave a rating for; null when none were. */
  summary: {
    total: number;
    rated: number;
    averageRating: number | null;
    /** Public listing only: how many reviews Google returned — at most its five most relevant. */
    shown?: number;
  };
}

export interface GbpPhoto {
  id: string;
  mediaName: string | null;
  format: string | null;
  category: string | null;
  url: string | null;
  thumbnailUrl: string | null;
  description: string | null;
  width: number | null;
  height: number | null;
  viewCount: number | null;
  attribution: unknown;
  /** Public listing only: a link to the photographer, which Places asks to be shown. */
  attributionUri?: string | null;
  createTime: string | null;
}

export interface GbpPhotos extends GbpEnvelope {
  photos: GbpPhoto[];
}

export interface GbpPost {
  id: string;
  postName: string | null;
  summary: string | null;
  state: string | null;
  topicType: string | null;
  searchUrl: string | null;
  callToAction: { type: string | null; url: string | null } | null;
  event: { title: string | null; start: string | null; end: string | null } | null;
  mediaUrls: string[];
  createTime: string | null;
  updateTime: string | null;
}

export interface GbpPosts extends GbpEnvelope {
  posts: GbpPost[];
}

export interface GbpService {
  id: string;
  kind: string | null;
  displayName: string | null;
  description: string | null;
  serviceTypeId: string | null;
  categoryId: string | null;
  /** Null unless the merchant set one. Reported exactly as Google holds it. */
  price: { currency: string | null; units: string | null; nanos: number | null } | null;
}

export interface GbpServices extends GbpEnvelope {
  services: GbpService[];
}

export interface PlacesCompetitor {
  rank: number;
  placeId: string;
  name: string;
  address: string | null;
  rating: number | null;
  reviewCount: number | null;
  category: string | null;
  website: string | null;
  googleMapsUri: string | null;
  distanceKm: number | null;
  isYou: boolean;
}

export interface PlacesCompetitorSearch {
  keyword: string;
  radiusKm: number;
  center: { lat: number; lng: number };
  searchedAt: string;
  /** Null when your listing did not appear in the results at all. */
  yourRank: number | null;
  results: PlacesCompetitor[];
}

export interface PlacesListingReview {
  name: string;
  authorName: string;
  authorPhotoUrl: string | null;
  authorUri: string | null;
  rating: number | null;
  text: string | null;
  publishTime: string | null;
  relativePublishTime: string | null;
  googleMapsUri: string | null;
}

export interface PlacesListingPhoto {
  name: string;
  widthPx: number | null;
  heightPx: number | null;
  url: string | null;
  attribution: string | null;
  attributionUri: string | null;
}

export interface PlacesListingDetail {
  placeId: string;
  name: string | null;
  address: string | null;
  shortAddress: string | null;
  latitude: number | null;
  longitude: number | null;
  rating: number | null;
  userRatingCount: number | null;
  primaryType: string | null;
  primaryTypeDisplayName: string | null;
  types: { type: string; displayName: string }[];
  phone: string | null;
  internationalPhone: string | null;
  website: string | null;
  googleMapsUri: string | null;
  businessStatus: string | null;
  editorialSummary: string | null;
  hours: { weekdayDescriptions: string[]; periods: unknown[] } | null;
  reviews: PlacesListingReview[];
  photos: PlacesListingPhoto[];
}

export interface LocalProfileAuditCheck {
  id: string;
  label: string;
  status: "PASS" | "WARN" | "FAIL";
  value: string;
  recommendation: string;
  impact: "HIGH" | "MEDIUM" | "LOW";
}

export interface LocalProfileAudit {
  state: "NOT_CONFIGURED" | "NO_PLACE" | "FAILED" | "READY";
  placeId: string | null;
  fetchedAt: string | null;
  error: string | null;
  suggestedQuery: string | null;
  listing: PlacesListingDetail | null;
  links: {
    reviewUrl: string | null;
    mapsUrl: string | null;
    manageProfileUrl: string;
    utmWebsiteUrl: string | null;
  };
  audit: {
    score: number;
    passedCount: number;
    totalChecks: number;
    checks: LocalProfileAuditCheck[];
  } | null;
  businessContext: ReportBusinessContext | null;
}

export interface LocalCopilotPack {
  status: "READY" | "ERROR";
  generatedAt: string;
  model: string | null;
  error: string | null;
  businessDescription: string;
  categorySuggestions: string[];
  weeklyPosts: {
    title: string;
    postType: "UPDATE" | "OFFER";
    body: string;
    ctaLabel: string;
    ctaUrl: string;
    photoTip: string;
  }[];
  qnaPairs: { question: string; answer: string }[];
  reviewReplies: {
    reviewName: string;
    authorName: string;
    rating: number | null;
    originalText: string | null;
    suggestedReply: string;
  }[];
  whatsappReviewRequest: string;
  manageProfileUrl: string;
  reviewUrl: string | null;
}

export interface LocalDirectoryEntry {
  id: string;
  name: string;
  domain: string;
  category: "MAPS_ENGINE" | "LOCAL_DIRECTORY" | "SOCIAL_ENTITY" | "INDUSTRY_NICHE";
  priority: "HIGH" | "MEDIUM";
  status: "CONNECTED" | "DETECTED_IN_BACKLINKS" | "NOT_DETECTED";
  detectedUrl: string | null;
  submitUrl: string;
  whyItMatters: string;
}

export interface LocalCitationsAudit {
  market: "IN" | "US" | "UK" | "AE" | "GLOBAL";
  canonicalNap: {
    businessName: string;
    address: string | null;
    phone: string | null;
    website: string | null;
    utmWebsite: string | null;
    formattedBlock: string;
  };
  summary: {
    totalDirectories: number;
    coveredCount: number;
    missingCount: number;
    highPriorityMissing: number;
    backlinkSourcesScanned: number;
  };
  directories: LocalDirectoryEntry[];
}

export interface GbpCategories extends GbpEnvelope {
  primary: { categoryId: string | null; displayName: string | null } | null;
  additional: { categoryId: string | null; displayName: string | null }[];
}

export interface ApiCostStat {
  service: string;
  tokens: string;
  totalTokens?: number;
  cost: number;
  calls?: number;
  errors?: number;
  avgLatencyMs?: number | null;
  limit?: number;
  color?: string;
}

export type AdminSubscriptionTier = 'founder_free' | 'starter' | 'growth' | 'agency';

export interface TenantStat {
  id: string;
  name: string;
  slug?: string | null;
  owner: string | null;
  /** Null until the organization first uses a metered feature: its wallet is opened then. */
  tokens: { available: number; monthly: number } | null;
  sites: number;
  projectCount?: number;
  memberCount?: number;
  subscriptionTier?: AdminSubscriptionTier;
  aiMonthlyBudgetUsd?: number | null;
  whiteLabelEnabled?: boolean;
  mtdAiSpendUsd?: number;
  mtdAiCalls?: number;
  createdAt?: string | null;
  health?: number;
  quota?: number;
  status: string;
}

export interface AdminTenantDetail {
  id: string;
  name: string;
  slug: string;
  subscriptionTier: AdminSubscriptionTier;
  aiMonthlyBudgetUsd: number | null;
  whiteLabelEnabled: boolean;
  createdAt: string;
  mtdAiSpendUsd: number;
  mtdAiTokens: number;
  mtdAiCalls: number;
  mtdAiErrors: number;
  members: Array<{
    id: string;
    email: string;
    name: string;
    role: string;
    emailVerified: boolean;
    isPlatformAdmin: boolean;
    isLoggedIn: boolean;
    activeSessionsCount: number;
    joinedAt: string;
  }>;
  projects: Array<{
    id: string;
    name: string;
    createdAt: string;
    websites: Array<{
      id: string;
      domain: string;
      isVerified: boolean;
      crawlFrequency: string;
      latestCrawl: {
        id: string;
        status: string;
        pagesCrawled: number;
        issuesFound: number;
        healthScore: number | null;
        finishedAt: string | null;
        createdAt: string;
      } | null;
    }>;
  }>;
  recentAuditLogs: Array<{
    id: string;
    action: string;
    resource: string | null;
    details: unknown;
    actorEmail: string | null;
    createdAt: string;
  }>;
}

export interface UpdateAdminTenantInput {
  subscriptionTier?: AdminSubscriptionTier;
  aiMonthlyBudgetUsd?: number | null;
  whiteLabelEnabled?: boolean;
}

export interface AdminTenantTokensOverview {
  allowance: {
    remaining: number;
    monthly: number;
    override: number | null;
    periodStart: string;
    periodEnd: string;
  };
  bonus: number;
  available: number;
  items: Array<{
    id: string;
    kind: string;
    action: string;
    delta: number;
    shortfall: number;
    balanceAfter: number;
    createdAt: string;
    detail?: Record<string, unknown> | null;
  }>;
  nextCursor: string | null;
}

export interface AdminSystemHealth {
  status: 'HEALTHY' | 'DEGRADED';
  database: {
    status: string;
    latencyMs: number;
  };
  redis: {
    status: string;
    queuesActive: boolean;
    connectedQueues?: number;
    pausedQueues?: number;
    totalQueues?: number;
  };
  crawlerCluster: {
    status: string;
    activeWorkers: number;
    runningCrawls?: number;
    waitingJobs?: number;
    failedJobs?: number;
    headlessEngine: string;
  };
  aiRouter: {
    status: string;
    configuredProviders?: string[];
    primaryModel: string;
    fallbackProvider: string;
    calls24h?: number;
    errors24h?: number;
    errorRatePct?: number;
    avgLatencyMs?: number | null;
  };
  timestamp: string;
}

export interface AdminAccessCheck {
  authorized: boolean;
  userId: string | null;
  email: string | null;
}

export interface AdminOpsAlert {
  id: string;
  severity: 'critical' | 'warn' | 'info';
  category: 'crawl' | 'ai' | 'budget' | 'webhook' | 'sync';
  title: string;
  detail: string;
  timestamp: string | null;
}

export interface AdminOpsSummary {
  crawls24h: {
    completed: number;
    failed: number;
    running: number;
    pending: number;
  };
  aiMtd: {
    spendUsd: number;
    calls: number;
    tokens: number;
    avgLatencyMs: number | null;
    errors24h: number;
  };
  tierBreakdown: Record<string, number>;
  webhookFailures24h: number;
  syncFailures24h: number;
  alerts: AdminOpsAlert[];
}

export interface AdminUserItem {
  id: string;
  email: string;
  name: string;
  role: string;
  organizationName: string;
  organizationId: string | null;
  membershipsCount?: number;
  createdAt: string;
  emailVerified?: boolean;
  isPlatformAdmin?: boolean;
  platformAdminRevoked?: boolean;
  authProvider?: 'google' | 'password' | 'both';
  status: string;
  isLoggedIn?: boolean;
  activeSessionsCount?: number;
  lastLoginAt?: string | null;
  modelsUsed?: string[];
  aiCallsCount?: number;
  lastAiUsedAt?: string | null;
}

export interface AdminUserModelUsage {
  userId: string;
  userName: string;
  userEmail: string;
  organizationName: string;
  provider: string;
  model: string;
  calls: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  cost: number;
  lastUsedAt: string;
}

export interface AdminFailedJob {
  id: string;
  queue: string;
  name: string;
  domain: string | null;
  targetUrl: string | null;
  crawlJobId: string | null;
  failedReason: string;
  attemptsMade: number;
  timestamp: string | null;
}

export interface AdminCrawlRun {
  id: string;
  websiteId?: string;
  domain: string;
  scope: string;
  projectName: string | null;
  organizationName: string | null;
  status: string;
  pagesCrawled: number;
  pagesDiscovered: number;
  issuesFound: number;
  healthScore: number | null;
  errorMessage: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
  durationSec: number | null;
}

export interface AdminSystemRuntime {
  host?: {
    cpuCount: number;
    loadAvg1m: number;
    totalMemMb: number;
    usedMemMb: number;
    memUsedPct: number;
    diskTotalGb: number | null;
    diskUsedGb: number | null;
    diskUsedPct: number | null;
  };
  process: {
    nodeVersion: string;
    platform: string;
    pid: number;
    uptimeSec: number;
    rssMb: number;
    heapUsedMb: number;
    heapTotalMb: number;
    externalMb: number;
    cpuUserMs: number;
    cpuSystemMs: number;
  };
  database: {
    sizePretty: string | null;
    activeConnections: number | null;
    tableCounts: {
      organizations: number;
      users: number;
      projects: number;
      websites: number;
      crawlJobs: number;
      pages: number;
      issues: number;
      aiUsageRecords: number;
      tokenTransactions: number;
      auditLogs: number;
    };
  };
  redis: {
    connected: boolean;
    status: string;
    usedMemoryHuman: string | null;
    connectedClients: number | null;
    uptimeSec: number | null;
    opsPerSec: number | null;
    hitRatePct: number | null;
    maxmemoryPolicy: string | null;
  };
  workers: {
    crawlJobs?: boolean;
    pageFetch?: boolean;
    pageRender?: boolean;
    splitRenderQueue?: boolean;
    disabledByEnv?: boolean;
  };
  envFlags: Array<{ key: string; value: string }>;
  timestamp: string;
}

export interface AdminWebsiteItem {
  id: string;
  domain: string;
  url: string;
  scope: string;
  isVerified: boolean;
  verifiedAt: string | null;
  crawlFrequency: 'OFF' | 'DAILY' | 'WEEKLY' | 'MONTHLY';
  maxConcurrency: number;
  maxDepth: number;
  rateLimitDelayMs: number;
  projectId: string | null;
  projectName: string | null;
  organizationId: string | null;
  organizationName: string | null;
  subscriptionTier: string | null;
  totalCrawls: number;
  latestCrawl: {
    id: string;
    status: string;
    pagesCrawled: number;
    pagesDiscovered: number;
    issuesFound: number;
    healthScore: number | null;
    errorMessage: string | null;
    startedAt: string | null;
    finishedAt: string | null;
    createdAt: string;
  } | null;
  updatedAt: string;
}

export interface AdminCrawlDetail {
  id: string;
  websiteId: string;
  domain: string;
  url: string;
  scope: string;
  projectName: string | null;
  organizationName: string | null;
  status: string;
  pagesCrawled: number;
  pagesDiscovered: number;
  issuesFound: number;
  uniqueIssuesCount: number;
  healthScore: number | null;
  concurrency: number;
  depthLimit: number;
  pageLimit: number | null;
  errorMessage: string | null;
  qualityDiagnostics: Record<string, unknown> | null;
  redisPendingTasks: number;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
  frontierByStatus: Record<string, number>;
  issuesBySeverity: Record<string, number>;
  pagesByStatusCode: Array<{ statusCode: number; count: number }>;
  sampleIssues: Array<{
    id: string;
    severity: string;
    category: string;
    issueType: string;
    title: string;
    url: string | null;
  }>;
  problemPages: Array<{
    id: string;
    url: string;
    statusCode: number;
    loadTimeMs: number | null;
    wordCount: number | null;
  }>;
}

export interface AdminQueueJobDetail {
  id: string;
  queue: string;
  state: string;
  name: string;
  domain: string | null;
  targetUrl: string | null;
  crawlJobId: string | null;
  attemptsMade: number;
  failedReason: string | null;
  stacktrace: string[];
  timestamp: string | null;
  processedOn: string | null;
  finishedOn: string | null;
  data: Record<string, unknown>;
}

export interface AdminAiRouterConfig {
  available: boolean;
  providers: Array<{
    provider: string;
    keyConfigured: boolean;
    allowlisted: boolean;
    runtimeDisabled: boolean;
    active: boolean;
    defaultModel: string;
    overrideModel: string | null;
    effectiveModel: string;
  }>;
  taskMatrix: Array<{
    task: string;
    profile: string;
    chain: string[];
  }>;
  allowlist: string[] | null;
  fastRouteTiers: string[];
  serverSideFallbackEnabled: boolean;
  caches: {
    responseCacheEntries: number;
    responseCacheMaxEntries: number;
    responseCacheTtlMs: number;
    orgTierCacheEntries: number;
  };
}

export interface AdminAiProbeResult {
  ok: boolean;
  provider: string | null;
  model: string | null;
  latencyMs: number;
  refused: boolean;
  text: string;
  usage: {
    inputTokens: number;
    outputTokens: number;
    estimatedCostUsd: number | null;
  } | null;
  error: string | null;
}

export interface AdminPipelinesResponse {
  autopilotRuns: Array<{
    id: string;
    domain: string;
    status: string;
    step: string;
    error: string | null;
    startedAt: string;
    finishedAt: string | null;
  }>;
  visibilityScans: Array<{
    id: string;
    cycleId: string;
    projectName: string | null;
    organizationName: string | null;
    status: string;
    providerRuns: number;
    error: string | null;
    startedAt: string;
    finishedAt: string | null;
  }>;
  backlinkRuns: Array<{
    id: string;
    projectName: string | null;
    organizationName: string | null;
    status: string;
    stage: string;
    candidates: number;
    added: number;
    verified: number;
    error: string | null;
    startedAt: string;
    finishedAt: string | null;
  }>;
  automationRuns: Array<{
    id: string;
    kind: string;
    status: string;
    repository: string | null;
    branch: string | null;
    pullRequestUrl: string | null;
    filesCount: number;
    error: string | null;
    startedAt: string;
    finishedAt: string | null;
  }>;
  researchRuns: Array<{
    id: string;
    status: string;
    tokens: number;
    error: string | null;
    startedAt: string;
    finishedAt: string | null;
  }>;
}

export interface AdminDataSyncRun {
  id: string;
  projectId: string;
  projectName: string | null;
  organizationName: string | null;
  provider: string;
  status: string;
  rowsWritten: number;
  errorMessage: string | null;
  startedAt: string;
  finishedAt: string | null;
}

export interface AdminRecentCrawlsResponse {
  crawls: AdminCrawlRun[];
  syncJobs: AdminDataSyncRun[];
}

export interface AdminAiAnalytics {
  windowDays: number;
  dailyTrend: Array<{
    date: string;
    calls: number;
    errors: number;
    tokens: number;
    costUsd: number;
  }>;
  byTask: Array<{
    taskType: string;
    calls: number;
    errors: number;
    errorRatePct: number;
    avgLatencyMs: number;
    tokens: number;
    costUsd: number;
  }>;
  byOrganization: Array<{
    organizationId: string;
    organizationName: string;
    calls: number;
    errors: number;
    tokens: number;
    costUsd: number;
    budgetUsd: number | null;
    lastUsedAt: string;
  }>;
  recentErrors: Array<{
    id: string;
    createdAt: string;
    provider: string;
    model: string;
    taskType: string;
    status: string;
    latencyMs: number;
    error: string | null;
    organizationName: string;
  }>;
}

export interface AdminAuditLogItem {
  id: string;
  action: string;
  resource: string | null;
  details: Record<string, unknown> | null;
  organizationId: string;
  organizationName: string;
  actorId: string | null;
  actorEmail: string | null;
  actorName: string | null;
  createdAt: string;
}

export interface AdminWebhooksResponse {
  incoming: Array<{
    id: string;
    provider: string;
    eventId: string;
    eventType: string;
    processedAt: string | null;
    error: string | null;
    createdAt: string;
  }>;
  deliveries: Array<{
    id: string;
    channel: string;
    event: string;
    targetHost: string;
    status: string;
    statusCode: number | null;
    latencyMs: number;
    summary: string;
    error: string | null;
    projectName: string | null;
    organizationName: string | null;
    createdAt: string;
  }>;
}

// ─────────────────────────────────────────────────── market research


/**
 * A competitor as `listCompetitors` returns it.
 *
 * This was declared twice in this file, so TypeScript merged the two silently
 * and the real shape was visible in neither: the first declaration listed four
 * fields, and a reader who found it first had no way to know the type actually
 * carried eighteen. Consolidated here, `createdAt` included — it comes back
 * with the rest of the CompetitorDomain row.
 */
export interface ActiveCrawlProgress {
  jobId: string;
  status: string;
  pagesCrawled: number;
  pagesDiscovered: number;
  pageLimit: number | null;
  issuesFound: number;
  startedAt: string | null;
}

export interface TrackedCompetitor {
  id: string;
  domain: string;
  name: string | null;
  createdAt: string;
  label: string | null;
  industry: string | null;
  city: string | null;
  mapsName: string | null;
  youtubeUrl: string | null;
  instagramHandle: string | null;
  status: string;
  lastAnalyzedAt: string | null;
  healthScore?: number | null;
  pagesCrawled?: number;
  pagesDiscovered?: number | null;
  issuesFound?: number | null;
  activeCrawl?: ActiveCrawlProgress | null;
  lastSuccessfulCrawlAt?: string | null;
  comparisonState?: ComparisonReadiness;
  crawlDiagnostics?: CrawlDiagnosticSummary | null;
  /** The newest crawl attempt's status, which may be newer than the crawl the figures came from. */
  crawlStatus?: string;
  /** Why the newest attempt read nothing, when it did not. Null otherwise. */
  crawlError?: string | null;
  rating?: number | null;
  reviewCount?: number | null;
  aiCitationSharePct?: number | null;
  /** Named in this many of the latest AI answers. Null until anything has been asked. */
  aiMentions?: { named: number; answers: number } | null;
  socialAccounts?: Array<{ platform: string; handle: string; lastSyncedAt: string | null }>;
}

/** Mirrors ContentIdeas in growthx-ai-crawler content-ideas.service.ts. Suggestions, not measurements. */
/** Google's numbers for one search the site appeared in (Search Console). Mirrors search-demand.ts. */
export interface MeasuredSearch {
  query: string;
  impressions: number;
  clicks: number;
  position: number;
  page: string | null;
}

/** What a suggested phrase carries when it is one of the site's real searches. */
export interface MeasuredNumbers {
  impressions: number;
  clicks: number;
  position: number;
  days: number;
  page: string | null;
}

export type SearchDataStatus = "NOT_CONNECTED" | "NO_DATA_YET" | "NEEDS_ATTENTION" | "OK";

export interface ContentIdeas {
  /** `measured` is Google's numbers when the phrase is one of the site's real searches; absent or null means a suggestion only. */
  keywords: Array<{ phrase: string; why: string; usePage: string | null; measured?: MeasuredNumbers | null }>;
  blogIdeas: Array<{ title: string; covers: string; keyword: string }>;
  model: string | null;
  /** Absent on reports written before real search numbers were added. */
  search?: {
    status: SearchDataStatus;
    days: number;
    range: { start: string; end: string } | null;
    almostWinning: Array<MeasuredSearch & { pagePath: string | null }>;
  };
}

/** Mirrors WebsiteAuditReport in growthx-ai-crawler audit-report.service.ts. */
export type EpistemicClass = "OBSERVED" | "INFERRED" | "RECOMMENDED" | "ILLUSTRATIVE";

export interface AuditScopeMetadata {
  crawlJobId: string | null;
  crawledAt: string | null;
  latestCrawlJobId?: string | null;
  latestCrawledAt?: string | null;
  runUnavailable?: boolean;
  crawlStatus: string | null;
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

export interface AuditCrawlComparison {
  currentCrawlId: string | null;
  previousCrawlId: string | null;
  fixed: Array<{ issueType: string; affectedUrl: string }>;
  stillBroken: Array<{ issueType: string; affectedUrl: string }>;
  newIssues: Array<{ issueType: string; affectedUrl: string }>;
  unableToVerify?: Array<{ issueType: string; affectedUrl: string; reason: string }>;
  comparison?: {
    baseline: { crawledAt: string | null; discovered: number; attempted: number; readable: number; healthScore: number | null };
    current: { crawledAt: string | null; discovered: number; attempted: number; readable: number; healthScore: number | null };
    comparableUrls: number;
    newlyDiscoveredUrls: number;
    newlyReadableUrls: number;
    previouslyReadableNowMissingOrUnfetched: number;
    fetchOrRedirectStatusChanged: Array<{ previousUrl: string; currentUrl: string | null; previousFinalUrl: string | null; currentFinalUrl: string | null; previousStatus: number | null; currentStatus: number | null }>;
    crawlSettingsChanged: boolean;
    warnings: string[];
  };
}

export interface PreflightCrawlCount {
  domain: string;
  origin: string;
  estimatedPages: number;
  sitemapCount: number;
  homeLinkCount: number;
  sitemapFound: boolean;
  sampleUrls: string[];
  freePageLimit: number;
  exceedsFreeLimit: boolean;
  planTier: string;
  planCrawlLimit: number;
  timedOut: boolean;
}

export interface CrawlerVsGooglebotRow {
  url: string;
  reigelCrawler: {
    statusCode: number | null;
    blocked: boolean;
    indexability: string | null;
    canonicalUrl: string | null;
  };
  googlebot: {
    inspectedAt: string;
    verdict: string | null;
    coverageState: string | null;
    pageFetchState: string | null;
    robotsTxtState: string | null;
    crawledAs: string | null;
    lastCrawlTime: string | null;
    googleCanonical: string | null;
    userCanonical: string | null;
    inspectionLink: string | null;
    error: string | null;
    meaning: string;
    action: string | null;
  } | null;
  canonicalMatch: boolean | null;
  comparisonVerdict:
  | "GOOGLE_INDEXED_REIGEL_BLOCKED"
  | "BOTH_BLOCKED"
  | "REIGEL_BLOCKED_UNVERIFIED"
  | "CANONICAL_MISMATCH"
  | "ALIGNED"
  | "UNINSPECTED";
}

export interface CrawlerVsGooglebotReport {
  connected: boolean;
  propertyId: string | null;
  quota: { usedToday: number; perDay: number } | null;
  summary: {
    blockedByReigel: number;
    blockedInspected: number;
    googleIndexedAmongBlocked: number;
    googleBlockedAmongBlocked: number;
    canonicalMismatchCount: number;
  };
  rows: CrawlerVsGooglebotRow[];
}

export interface WebsiteAuditReport {
  generatedAt: string;
  crawlRunId?: string | null;
  facts: {
    site: {
      name: string;
      domain: string;
      crawledAt: string | null;
      crawlJobId?: string | null;
      healthScore: number | null;
      healthScoreStatus?: "SCORED" | "INSUFFICIENT_DATA";
    } | null;
    scope?: AuditScopeMetadata;
    reconciliation?: import("./crawl-summary").CrawlPopulationReconciliation | null;
    health?: import("./crawl-summary").HealthScoreBreakdown | null;
    crawlComparison?: AuditCrawlComparison | null;
    pages: {
      discovered?: number;
      notFetched?: number;
      attempted?: number;
      read: number;
      redirected?: number;
      blocked?: number;
      broken: number;
      unreachable?: number;
      evaluatedForMetadata?: number;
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
    findingOccurrencesBySeverity?: Record<string, number>;
    findingOccurrences?: number;
    uniqueAffectedUrls?: number;
    scoredFindingOccurrences?: number;
    crawlAccessIssuesCount?: number;
    problems: Array<{
      severityCounts?: Record<string, number>;
      title: string;
      severity: string;
      pages: number;
      findingOccurrences?: number;
      uniqueAffectedUrls?: number;
      impactScore?: number;
      pagePurpose?: "UTILITY_ROUTE" | "PUBLIC_OR_UNKNOWN";
      evidenceConfidence?: string;
      why: string;
      action: string;
      exampleUrls: string[];
      fullUrls?: string[];
      issueType: string;
      evidence?: string | null;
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
      epistemicClass?: "OBSERVED" | "INFERRED";
      severityRationale?: string;
      crawlJobId?: string | null;
      crawledAt?: string | null;
      templateClusters?: import("./template-cluster").TemplateCluster[];
    }>;
    moreProblems: number;
    businessContext?: ReportBusinessContext | null;
  };
  analysis: {
    summary: string;
    summarySource?: "FACTS_AND_ACTION" | "AI_SYNTHESIS";
    scoreExplained: string;
    fixes: Array<{
      title: string;
      priority: "high" | "medium" | "low";
      whatIsWrong: string;
      whyItMatters: string;
      steps: string[];
      whoCanFix: "you" | "developer";
      effort: "low" | "medium" | "high";
      pages: number;
      epistemicClass?: EpistemicClass;
      prerequisites?: string[];
      affectedUrls?: string[];
      priorityReason?: string;
      acceptanceCriteria?: string;
    }>;
    quickWins: string[];
    whatIsGood: string[];
    plan: Array<{ week: string; actions: string[] }>;
    dataGaps: string[];
    playbook?: ReportGrowthPlaybook;
  } | null;
  model: string | null;
  analysisError: string | null;
  /** Absent on reports written before suggestions existed. */
  ideas?: ContentIdeas | null;
  ideasError?: string | null;
  snapshotId?: string | null;
}

/** Mirrors the backend's CompetitorIntelReport. */
export type IntelPriority = "high" | "medium" | "low";

/** What a rival's site has that yours does not, counted from both crawls. */
export type CompetitorComparisonScope = "in_scope" | "all";

export interface BusinessProfileRecord {
  projectId: string;
  domain: string;
  businessName: string;
  industry: string;
  summary: string;
  offerings: string[];
  businessModel: string;
  city: string;
  state: string;
  country: string;
  serviceAreas: string[];
  targetAudience: string;
  businessGoal: string;
  seedKeywords: string[];
  confidence: "high" | "medium" | "low";
  confirmedByUser: boolean;
  signals: string[];
  source: string;
  detectedAt: string;
}

export interface UpdateBusinessProfileInput {
  businessName?: string;
  industry?: string;
  summary?: string;
  offerings?: string[];
  businessModel?: string;
  city?: string;
  state?: string;
  country?: string;
  serviceAreas?: string[];
  targetAudience?: string;
  businessGoal?: string;
  seedKeywords?: string[];
}

export interface IntelRivalAdvantages {
  missingTopics: Array<{ title: string; url: string; pageType: string; wordCount: number }>;
  missingTopicsTotal: number;
  outOfScopeTopics?: Array<{ title: string; url: string; pageType: string; wordCount: number }>;
  outOfScopeTotal?: number;
  scopeSummary?: {
    mode: CompetitorComparisonScope;
    activeOfferings: string[];
    inScopeCount: number;
    outOfScopeFilteredCount: number;
  };
  yourUniqueTopicsTotal: number;
  pageTypes: Array<{ pageType: string; label: string; you: number; them: number }>;
  schema: Array<{ type: string; you: number; them: number; exampleUrl: string }>;
  depth: { yourMedianWords: number | null; theirMedianWords: number | null; yourLongPages: number; theirLongPages: number };
  questions: { theirs: string[]; theirCount: number; yourCount: number };
}

export type CrawlFailureCategory =
  | "CLOUDFLARE_CHALLENGE"
  | "BOT_CHALLENGE"
  | "HTTP_403_FORBIDDEN"
  | "HTTP_429_RATE_LIMITED"
  | "HTTP_5XX"
  | "HTTP_4XX"
  | "ROBOTS_DISALLOWED"
  | "TIMEOUT"
  | "DNS_ERROR"
  | "TLS_ERROR"
  | "CONNECTION_ERROR"
  | "REDIRECT_ERROR"
  | "NON_HTML"
  | "PARSE_ERROR"
  | "EMPTY_CONTENT"
  | "SSRF_BLOCKED"
  | "UNKNOWN_ERROR";

export type CrawlCoverageState =
  | "COMPLETE"
  | "PARTIAL"
  | "LIMITED_COVERAGE"
  | "BLOCKED"
  | "FAILED"
  | "NOT_YET_CRAWLED"
  | "IN_PROGRESS";

export type CrawlCoverageConfidence = "HIGH" | "MEDIUM" | "LOW" | "NONE";

export type ComparisonReadiness = "READY" | "PARTIAL" | "UNAVAILABLE";

export interface CrawlFailureSample {
  url: string;
  finalUrl: string;
  discoverySource: string;
  httpStatus: number | null;
  redirectChain: Array<{ url: string; status: number; location?: string }>;
  contentType: string | null;
  userAgent: string | null;
  renderingMode: "http" | "browser" | "none";
  robotsAllowed: boolean | null;
  robotsEvidence: string | null;
  failureCategory: CrawlFailureCategory;
  retryCount: number;
  retryReasons: string[];
  reason: string;
  technicalDetail: string | null;
  timestamp: string | null;
}

export interface CrawlDiagnosticSummary {
  crawlState: CrawlCoverageState;
  coverageConfidence: CrawlCoverageConfidence;
  comparisonState: ComparisonReadiness;
  comparisonUnavailableReason: string | null;
  counts: {
    discovered: number;
    attempted: number;
    readable: number;
    blocked: number;
    failed: number;
    robotsDisallowed: number;
    redirected: number;
  };
  primaryFailureCategory: CrawlFailureCategory | null;
  failureCounts: Partial<Record<CrawlFailureCategory, number>>;
  failureSummary: string | null;
  canRetry: boolean;
  retryHint: string | null;
  lastSuccessfulCrawlAt: string | null;
  latestAttemptAt: string | null;
  usingHistoricalData: boolean;
  historicalDataNote: string | null;
  unavailableComparisons: string[];
  sampleFailures: CrawlFailureSample[];
}

export interface IntelReportRival {
  name: string;
  domain: string;
  crawledAt: string | null;
  pagesCrawled: number | null;
  blockedPages?: number;
  comparisonState?: ComparisonReadiness;
  crawlDiagnostics?: CrawlDiagnosticSummary | null;
  aiMentions: number | null;
  googleRating: number | null;
  googleReviews: number | null;
  comparison: Array<{ label: string; them: number | null; you: number | null; leader: "them" | "you" | "level" | "unknown" }>;
  advantages: IntelRivalAdvantages | null;
  catalogHighlights?: Array<{ name: string; price: string | null }>;
  marketingSignals?: string[];
  notes: string[];
}

export interface IntelReportGap {
  title: string;
  priority: IntelPriority;
  rivals: string[];
  evidence: string;
  whyItHelpsThemRank: string;
  howToBeatIt: string[];
  effort: "low" | "medium" | "high";
}

export interface CompetitorIntelReport {
  generatedAt: string;
  facts: {
    you: {
      name: string;
      domain: string;
      crawledAt: string | null;
      pagesCrawled: number | null;
      blockedPages?: number;
      crawlDiagnostics?: CrawlDiagnosticSummary | null;
    } | null;
    aiAnswers: { asked: number; namedYou: number };
    rivals: IntelReportRival[];
    notIncluded: string[];
    businessContext?: ReportBusinessContext | null;
  };
  analysis: {
    executiveSummary: string;
    whyTheyRank: Array<{ competitor: string; threat: IntelPriority; reasons: Array<{ factor: string; evidence: string }> }>;
    gaps: IntelReportGap[];
    whereYouLead: string[];
    plan: Array<{ week: string; actions: string[] }>;
    dataGaps: string[];
    playbook?: ReportGrowthPlaybook;
  } | null;
  model: string | null;
  analysisError: string | null;
  /** Absent on reports written before suggestions existed. */
  ideas?: ContentIdeas | null;
  ideasError?: string | null;
}

/** Mirrors WebsiteOverview in growthx-ai-crawler ai-visibility/website-overview.ts. */
export type SiteReadStatus = "READING" | "QUEUED" | "READ" | "FAILED" | "WAITING";

export interface CompetitorWebsite {
  role: "you" | "competitor";
  competitorId: string | null;
  domain: string;
  name: string;
  status: SiteReadStatus;
  /**
   * Pages that opened in the crawl the figures come from — exactly what
   * `pageTypes` adds up to. Null when that crawl's page details are no longer kept.
   */
  pagesRead: number | null;
  /** Total URLs discovered on the crawl the figures come from (or the active crawl). */
  pagesDiscovered?: number | null;
  /** Configured crawl page ceiling, if any. */
  pageLimit?: number | null;
  /** Pages that crawl asked for and did not get, and why. Null when not known. */
  notOpened: { refused: number; errored: number; noAnswer: number } | null;
  /** Pages the running crawl has opened so far; null when nothing is running. */
  pagesSoFar: number | null;
  /** Pages the running crawl has asked for and not got so far. */
  notOpenedSoFar: number | null;
  /** Total pages processed so far on the running crawl (matches Admin crawl table). */
  pagesCrawledSoFar?: number | null;
  /** Total URLs discovered so far on the running crawl (matches Admin crawl table). */
  pagesDiscoveredSoFar?: number | null;
  /** Issues detected so far on the running crawl. */
  issuesFoundSoFar?: number | null;
  readingStartedAt: string | null;
  lastReadAt: string | null;
  /** Why the newest attempt read nothing, when it did not. */
  error: string | null;
  healthScore: number | null;
  comparisonState?: ComparisonReadiness;
  crawlDiagnostics?: CrawlDiagnosticSummary | null;
  /** Null when there is no Google listing to read it from — not a zero rating. */
  rating: number | null;
  reviewCount: number | null;
  /** Kinds of working pages, most first. */
  pageTypes: Array<{ type: string; label: string; count: number }>;
}

export interface TrackedCompetitorList {
  competitors: TrackedCompetitor[];
  slotsUsed: number;
  slotsTotal: number;
}

export type GeoEngine = "PERPLEXITY" | "CHATGPT" | "GEMINI" | "CLAUDE" | "SARVAM";

export interface GeoEngineResult {
  engine: GeoEngine;
  /** The model that actually answered; null when the engine was not asked. */
  model: string | null;
  /** Why there is no answer. When set, every measurement is empty. */
  error: string | null;
  cited: boolean;
  position: number | null;
  citedUrl: string | null;
  competitorsCited: string[];
  answerExcerpt: string | null;
  latencyMs: number;
}

export interface GeoDisplacementPatch {
  id: string;
  targetTitle: string;
  targetUrl: string;
  reasoning: string;
  displacementContent: string;
  faqSchema: string;
  category: string;
  priority: "CRITICAL" | "HIGH" | "MEDIUM";
  draftedBy: string;
}

export interface GeoSimulationResult {
  query: string;
  domain: string;
  brandName: string;
  enginesAnswered: number;
  overallCitationRate: number | null;
  overallShareOfVoice: number | null;
  engines: GeoEngineResult[];
  displacementPatch: GeoDisplacementPatch | null;
}

export interface SimulateGeoBody {
  query: string;
  engines?: GeoEngine[];
  location?: string;
}

/** Mirrors ProgrammaticCluster in growthx-ai-crawler programmatic-decompiler.service.ts. */
export interface ProgrammaticVariable {
  name: string;
  /** Real slugs taken from the competitor's own URLs. */
  exampleValues: string[];
  description: string;
}

export interface ProgrammaticCluster {
  id: string;
  patternName: string;
  category: "INTEGRATIONS" | "COMPARISONS" | "TEMPLATES" | "GLOSSARY" | "LOCATIONS" | "TOOLS" | "CATEGORY_HUBS";
  urlPattern: string;
  competitorDomain: string;
  pageCount: number;
  commercialIntent: "HIGH" | "MEDIUM" | "TRANSACTIONAL";
  variables: ProgrammaticVariable[];
  sampleUrls: string[];
  counterStrategy: {
    recommendedUrlPattern: string;
    targetH1Formula: string;
    recommendedSchemaType: string;
    contentDepthBenchmark: string;
    differentiatorAngle: string;
    /** A scaffold with [bracketed] gaps for the customer to fill. */
    sampleDeliverableTemplate: string;
  };
}

export interface ProgrammaticScoreboard {
  totalProgrammaticClusters: number;
  totalCompetitorPagesIndexed: number;
  topPatternCategory: string;
  readyToCounterCount: number;
}

export interface ProgrammaticMatrixResponse {
  scoreboard: ProgrammaticScoreboard;
  clusters: ProgrammaticCluster[];
}

/** Mirrors RivalMove in growthx-ai-crawler rival-moves.ts. */
export interface RivalMove {
  id: string;
  kind: "NEW_PAGE" | "EXPANDED" | "RETITLED" | "SCHEMA_ADDED" | "PAGE_GONE" | "AI_NAMED";
  rival: string;
  rivalDomain: string;
  url: string | null;
  title: string | null;
  at: string;
  source: "daily-check" | "crawl" | "ai-answers";
  from?: string | null;
  to?: string | null;
  added?: string[];
  words?: { from: number; to: number };
  count?: number;
  questions?: string[];
  comparedWith?: string | null;
}

export interface RivalMovesResponse {
  moves: RivalMove[];
  windowDays: number;
  watching: Array<{
    name: string;
    domain: string;
    lastCheckedAt: string | null;
    lastCrawlAt?: string | null;
    pagesRead?: number | null;
    lastChangeAt?: string | null;
  }>;
}

// ── Content Velocity Engine interfaces ──────────────────────────────────────

// ──────────────────────────────────────────────────────────────── the API



// ── SEO tools ─────────────────────────────────────────────────────────────
//
// Each of these mirrors the JSON schema its backend service pins the model to
// (META_JSON_SCHEMA, IMAGE_OPTIMIZER_SCHEMA and friends in
// `src/modules/seo-tools/`). Those schemas set `additionalProperties: false`
// and list every required key, so these shapes are the contract rather than a
// guess at it. `model` is attached by the service after parsing.

// ── Google Business Profile fixes ─────────────────────────────────────────
//
// Two different shapes on purpose: `analyzeGbp` hands back what the model
// proposed, before it is persisted; `getGbpProposals` reads the stored
// GbpFixProposal rows, which carry an id and a review status on top.

export interface GbpFixSuggestion {
  /** The profile field being changed, e.g. "description" or "services". */
  field: string;
  currentValue?: string;
  proposedValue: string;
  rationale: string;
}

export interface GbpFixProposal extends GbpFixSuggestion {
  id: string;
  projectId: string;
  currentValue: string;
  status: "PENDING" | "APPROVED" | "REJECTED" | "PUSHED";
  createdAt: string;
  updatedAt: string;
}

// ── Voice agent (Aiva) ──────────────────────────────────

/**
 * The structured panel data a voice tool can return alongside its spoken
 * summary. Each variant mirrors exactly what `voice-tools.service.ts` emits on
 * the backend; the panel switches on `type` to decide what to draw.
 */
export type AivaUiPayload =
  | {
    type: "crawl_status";
    domain: string;
    status: string;
    pagesCrawled: number;
    issuesFound: number;
    errorMessage?: string | null;
  }
  | { type: "competitor_list"; competitors: Array<{ domain: string; label?: string | null }> }
  | {
    type: "audit_summary";
    domain: string;
    pagesCrawled: number;
    totalIssues: number;
    criticalCount: number;
    highCount: number;
  }
  | {
    type: "gap_insights";
    // Shape fixed by the JSON schema seo-competitors.service.ts asks the
    // model for: a prose paragraph plus exactly three content ideas.
    insights: string;
    recommendedContent: Array<{ title: string; type: string; targetKeyword: string }>;
    missingKeywords: string[];
  }
  | {
    // `contentPillars` and `campaignIdeas` are Json columns, so only the
    // fields the panel reads are claimed here.
    type: "seo_strategy";
    pillars: Array<{ name: string; description: string }>;
    campaigns: Array<{ name: string; rationale: string }>;
  }
  | { type: "blog_ideas"; topic: string; items: string[] }
  | { type: "meta_tags"; targetUrl: string; title: string; description: string }
  | { type: "competitor_scrape_result"; url: string; target: string; extractedData: string }
  | { type: "social_draft"; trend: string; platform: string; postText: string }
  | { type: "autopilot"; runId: string; projectId: string };

export interface MonthlyReportWhiteLabel {
  enabled: boolean;
  agencyName: string;
  logoUrl: string | null;
  brandColor: string;
  contactLine: string | null;
  footerText: string | null;
}

export interface MonthlyReportPayload {
  domain: string;
  month: string;
  monthLabel: string;
  generatedAt: string;
  whiteLabel: MonthlyReportWhiteLabel;
  businessProfile?: {
    businessName?: string | null;
    industry?: string | null;
    summary?: string | null;
    offerings: string[];
    serviceAreas: string[];
  } | null;
  executiveSummary?: {
    wins: string[];
    workCompleted: string[];
    nextMonthFocus: string[];
  };
  kpis?: {
    clicks?: number | null;
    clicksDiff?: number | null;
    impressions?: number | null;
    ctrPct?: string | null;
    sessions?: number | null;
    humanSessions?: number | null;
    botSessionsFiltered?: number | null;
    botHubsDetected?: number | null;
    sessionsDiff?: number | null;
    peakUsers?: number | null;
    healthScore?: number | null;
    pagesCrawled?: number | null;
    verifiedFixes?: number;
    rollbacks?: number;
    regressions?: number;
    aiCitationSharePct?: number | null;
    referringDomains?: number | null;
    verifiedBacklinks?: number | null;
  };
  dailyTrend?: Array<{ date: string; clicks: number | null; sessions: number | null }>;
  topKeywords?: Array<{ query: string; clicks: number; impressions: number; position: number; ctr?: number }>;
  decliningKeywords?: Array<{ query: string; clicks: number; position: number; previousPosition?: number | null }>;
  aiVisibility?: {
    citationSharePct: number | null;
    averagePosition: number | null;
    byAssistant: Array<{ assistant: string; cited: number; checked: number; citationSharePct: number }>;
  } | null;
  backlinks?: {
    totalVerified: number;
    referringDomains: number;
    newCount: number;
    lostCount: number;
    topSources: Array<{ domain: string; url: string; status: string }>;
  } | null;
  competitors?: {
    summary: string | null;
    rivals: Array<{ label: string; pages: number; crawledAt: string | null }>;
  } | null;
  fixes?: Array<{
    title: string;
    url: string;
    field: string;
    status: string;
    verifiedAt?: string | null;
    pullRequestUrl?: string | null;
  }>;
  accountabilityEvents?: Array<{
    eventType: string;
    title: string;
    affectedUrl?: string | null;
    createdAt: string;
  }>;
  nextMonthPriorities?: Array<{
    title: string;
    source: string;
    potential: string;
    effort: string;
    roiNote?: string | null;
  }>;
}

export interface MonthlyReportSnapshotRecord {
  id: string;
  projectId: string;
  month: string;
  isLocked: boolean;
  lockedAt: string | null;
  agencyNotes: string;
  shareToken: string | null;
  shareExpiresAt: string | null;
  payload: MonthlyReportPayload;
  updatedAt: string;
}

export interface PublicSharedReportResponse {
  month: string;
  monthLabel: string;
  lockedAt: string;
  agencyNotes: string;
  payload: MonthlyReportPayload;
}

export interface PipelineStage {
  id: "WEBSITE" | "COMPETITORS" | "AI_VISIBILITY" | "BACKLINKS" | "FIX_ENGINE";
  label: string;
  status: "PENDING" | "RUNNING" | "WAITING" | "DONE" | "FAILED";
  detail: string;
  href: string;
}

/** Mirrors AutopilotView in growthx-ai-crawler autopilot.service.ts. */
export interface ManualVerificationCheck {
  name: string;
  passed: boolean;
  observed: string;
}

export interface ManualVerificationResult {
  findingId: string;
  verified: boolean;
  url: string;
  httpStatus: number | null;
  checkedAt: string;
  checks: ManualVerificationCheck[];
  observed: {
    title: string | null;
    metaDescription: string | null;
    h1: string | null;
    canonicalUrl: string | null;
    robotsDirectives: string | null;
    jsonLdCount: number;
    jsonLdTypes: string[];
  } | null;
  summary: string;
  ledgerEventId: string | null;
  lifecycle: string;
}

export interface AutopilotRun {
  id: string;
  projectId: string;
  domain: string;
  status: "DISCOVERING" | "AWAITING_CONFIRMATION" | "RUNNING" | "DONE" | "FAILED" | "CANCELLED";
  step: "SETUP" | "FIND_COMPETITORS" | "CONFIRM" | "CRAWL_SITES" | "REPORT" | "DONE";
  /** `foundBy` is the model that suggested it, e.g. "sarvam-105b". */
  suggestions: Array<{ domain: string; name: string; reason: string; tracked?: boolean; foundBy?: string | null }>;
  competitors: Array<{ domain: string; name: string; competitorId: string }>;
  sites: Array<{ domain: string; name: string; role: "you" | "competitor"; crawl: string; pagesCrawled: number }>;
  stages?: PipelineStage[];
  log: Array<{ at: string; message: string }>;
  error: string | null;
  reportReady: boolean;
  startedAt: string;
  finishedAt: string | null;
}

export interface VoiceConfirmationRequired {
  message: string;
  /** True when the tool must not run until the user confirms. */
  blocking: boolean;
}

/** Mirrors the backend's VoiceAgentResult. */
export interface VoiceAgentResult {
  success: boolean;
  tool: string | null;
  data: unknown;
  /** Short sentence(s) for speech. Always present, even on failure. */
  spokenSummary: string;
  navigateTo?: string;
  confirmationRequired?: VoiceConfirmationRequired;
  /** Technical detail, deliberately not spoken. */
  error?: string;
  uiPayload?: AivaUiPayload;
}

/**
 * Mirrors the backend's VoiceChatRequest, with two fields widened to what this
 * client can actually supply: the session is null until `createSession`
 * resolves, and a project is only set once one is selected. The backend
 * declares both required and only validates `text`, so a command fired before
 * the session lands still reaches it — worth closing, but not by silently
 * changing what the voice agent does mid-command.
 */
export interface VoiceChatRequest {
  text: string;
  sessionId: string | null;
  projectId?: string;
  confirmed?: boolean;
  pendingTool?: string;
  pendingParams?: Record<string, unknown>;
  context?: { path?: string };
}

/**
 * Crawl quality telemetry, built in `crawler.service.ts` when a job finishes
 * and stored as a Json column. Every field is optional on purpose: jobs that
 * never completed carry none of it, and rows written before a key existed
 * still come back without it.
 */
export interface CrawlQualityDiagnostics {
  durationSeconds?: number;
  startedAt?: string;
  finishedAt?: string;
  pagesCrawled?: number;
  /** Status code bucket ("2xx", "4xx", …) to count. */
  statusCodes?: Record<string, number>;
  avgResponseTimeMs?: number;
  sitemapFound?: boolean;
  sitemapUrlsCount?: number;
  urlsDiscovered?: number;
  urlsEligible?: number;
  urlsSkipped?: number;
  robotsBlocked?: number;
  internalLinksFound?: number;
  crawlCoveragePercent?: number;
  crawlStatus?: "COMPLETED" | "LIMIT_REACHED" | "PARTIAL";
  totalFindings?: number;
  uniqueIssuesCount?: number;
  resolvedIssuesCount?: number;
  scoreBreakdown?: {
    baseScore?: number;
    score?: number | null;
    status?: "SCORED" | "INSUFFICIENT_DATA";
    totalPenalty: number;
    penaltiesCount?: number;
    normalizedPenaltyPerUrl?: number;
    pagesCrawled?: number;
    pagesScored?: number;
    pagesExcluded?: number;
  };
  crawlerIdentity?: {
    name?: string;
    userAgentToken?: string;
    userAgent?: string;
    isVerifiedGooglebot?: boolean;
    renderMode?: string;
    renderedPages?: number;
  };
  /** Per-URL diagnostic summary produced by `buildCrawlDiagnosticSummary`. */
  crawlDiagnostics?: CrawlDiagnosticSummary | null;
  /**
   * The crawl's one computed view, as `computeCrawlSummary` produced it.
   *
   * Typed rather than `any` because this is the object every metric on the
   * Pages and Technical SEO tabs is read from — the coverage denominator, the
   * per-source URL counts, the not-crawled reasons. `Partial` because a crawl
   * recorded before a field existed simply does not carry it, and a reader
   * must handle that rather than assume a zero.
   */
  summary?: Partial<CrawlSummary>;
}

export interface MammouthModelInfo {
  id: string;
  displayName: string;
  description: string;
  capabilities: string[];
  maxOutputTokens: number;
}

export interface MammouthConfig {
  provider: string;
  isConfigured: boolean;
  connected: boolean;
  maskedKey: string;
  defaultModel: string;
  availableModels: MammouthModelInfo[];
  features: {
    websiteAudit: boolean;
    competitorIntelligence: boolean;
    keywordStrategy: boolean;
    aevAnalysis: boolean;
    seoRecommendations: boolean;
  };
}

/** Request body for the Mammouth analysis endpoints, which take free-form JSON. */
export type MammouthAnalysisInput = Record<string, unknown>;

export interface MammouthTestResult {
  connected: boolean;
  provider: string;
  model: string;
  latencyMs: number;
  maskedKey: string;
  message: string;
}

// ─────────────────────────────────────────────────────────────── Business
//
// Products Intelligence: the catalog the crawler's product detector builds
// as part of the crawl job Website Audit already runs. Price and stock are
// three states, never two — a row with FOUND carries a real value, one with
// NOT_PUBLISHED is a known absence (common on B2B/wholesale sites), and
// NOT_YET_CRAWLED means this catalog has no completed crawl at all yet.
// Never render any of the three as a blank cell.

// ── Fix Engine 2.0: Proof of Impact ──────────────────────────────

export interface FixEngineKpis {
  verifiedFixes: number;
  pagesImproved: number;
  activeFixes: number;
  regressionsDetected: number;
  organicSearchChangePct: number | null;
  organicClicksDelta: number;
  aiVisibilityChangePt: number | null;
  aiVisibilityScore: number | null;
}

export interface FixStatusBreakdown {
  verified: number;
  awaitingApproval: number;
  inProgress: number;
  failed: number;
  regressions: number;
}

export interface FixPerformanceTrendPoint {
  date: string;
  clicks: number;
  impressions: number;
  milestones: string[];
}

export interface FixHistoryItem {
  id: string;
  runId: string;
  title: string;
  affectedPage: string;
  category: string;
  priority: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
  pullRequestUrl: string | null;
  branch: string | null;
  deploymentStatus: 'NOT_DEPLOYED' | 'PR_CREATED' | 'DEPLOYED' | 'FAILED';
  verificationStatus: 'NOT_CHECKED' | 'AWAITING_APPROVAL' | 'VERIFYING' | 'VERIFIED' | 'FAILED' | 'REGRESSION';
  impactStatus: 'PENDING' | 'OBSERVED' | 'ESTIMATED' | 'INCONCLUSIVE';
  date: string;
  filesChanged: string[];
}

export interface FixEngineOpportunity {
  id: string;
  title: string;
  category: string;
  priority: number;
  potentialImpact: string;
  status: string;
}

export interface FixEngineRegressionAlert {
  id: string;
  url: string;
  severity: string;
  title: string;
  description: string;
  detectedAt: string;
}

export interface FixEngineOverviewData {
  kpis: FixEngineKpis;
  statusBreakdown: FixStatusBreakdown;
  performanceTrend: FixPerformanceTrendPoint[];
  recentFixes: FixHistoryItem[];
  opportunities: FixEngineOpportunity[];
  regressionAlerts: FixEngineRegressionAlert[];
}

export interface VisualComparisonData {
  available: boolean;
  before: { screenshotUrl: string | null; capturedAt: string | null };
  after: { screenshotUrl: string | null; capturedAt: string | null };
  pageUrl: string;
  message?: string;
}

export interface ContentDiffItem {
  field: string;
  label: string;
  before: string | null;
  after: string | null;
  status: 'UNCHANGED' | 'MODIFIED' | 'NOT_MEASURED';
}

export interface TechnicalMetricComparison {
  metric: string;
  before: string | number | null;
  after: string | number | null;
  status: 'IMPROVED' | 'REGRESSED' | 'UNCHANGED' | 'NOT_MEASURED';
}

export interface CodeComparisonData {
  pullRequestUrl: string | null;
  filesChanged: string[];
  branch: string | null;
  commitSha: string | null;
  status: string;
  diffSummary: string;
}

export interface SeoImpactWindow {
  window: string;
  days: number;
  clicks: number | null;
  impressions: number | null;
  ctr: number | null;
  position: number | null;
  status: 'OBSERVED' | 'PENDING';
}

export interface FixDetailData {
  run: {
    id: string;
    status: string;
    startedAt: string;
    finishedAt: string | null;
    pullRequestUrl: string | null;
    affectedUrl: string;
  };
  visual: VisualComparisonData;
  content: ContentDiffItem[];
  technical: TechnicalMetricComparison[];
  code: CodeComparisonData;
  seoImpact: {
    baseline: { clicks: number; impressions: number; ctr: number; position: number | null; days: number };
    windows: SeoImpactWindow[];
    affectedUrl: string;
    note: string;
  };
  aiImpact: {
    available: boolean;
    models: { model: string; beforeScore: number | null; afterScore: number | null; delta: number | null }[];
    prompts: { promptText: string; pageUrl: string; citedBefore: boolean | null; citedAfter: boolean | null }[];
    note: string;
  };
  businessImpact: {
    available: boolean;
    message?: string;
    sessions: number;
    engagedSessions: number;
    conversions: number;
    revenue: number | null;
    note: string;
  };
  attribution: {
    level1: { label: string; status: string; detail: string };
    level2: { label: string; status: string; detail: string };
    level3: { label: string; status: string; detail: string };
  };
  ledger: {
    id: string;
    eventType: string;
    title: string;
    description: string;
    actor: string;
    createdAt: string;
  }[];
  regressions: {
    id: string;
    severity: string;
    issueCode: string;
    title: string;
    description: string;
    detectedAt: string;
  }[];
  aiSummary: string;
}

export interface FixLedgerEntry {
  id: string;
  automationRunId: string | null;
  eventType: string;
  title: string;
  description: string;
  actor: string;
  affectedUrl: string | null;
  pullRequestUrl: string | null;
  verificationStatus: string | null;
  evidenceData?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
  createdAt: string;
}

export interface ProofOfImpactCard {
  runId: string;
  attemptRunIds?: string[];
  title: string;
  url: string;
  file: string;
  field: string;
  targetElement: string;
  before: {
    text: string | null;
    timeframe: string;
    clicks: number | null;
    impressions: number | null;
    ctr: number | null;
    aiVisibility: string | null;
  };
  after: {
    text: string | null;
    timeframe: string;
    clicks: number | null;
    clicksDeltaPct: number | null;
    impressions: number | null;
    impressionsDeltaPct: number | null;
    aiVisibility: string | null;
    verificationStatus: string;
    verifiedAt: string | null;
    pullRequestUrl: string | null;
  };
  liftStatus: 'IMPROVED' | 'FLAT' | 'MONITORING';
  metrics30d?: {
    beforeClicks: number | null;
    afterClicks: number | null;
    clicksDeltaPct: number | null;
    status: string;
  };
  metrics90d?: {
    beforeClicks: number | null;
    afterClicks: number | null;
    clicksDeltaPct: number | null;
    status: string;
  };
  loopStatus?: {
    iteration: number;
    rca?: string[];
    pivotOpportunityId?: string;
    pivotTitle?: string;
    pivotAction?: string;
    canLaunchIteration2?: boolean;
  };
}

export interface FixImpactReportData {
  reportId: string;
  generatedAt: string;
  project: { id: string; name: string };
  scope: string;
  summary: {
    totalFixes: number;
    verifiedFixes: number;
    openRegressions: number;
    organicClicksDelta: number;
  };
  fixes: Array<{
    id: string;
    url: string;
    title: string;
    prUrl: string | null;
    verified: boolean;
    status: string;
  }>;
  evidenceLimitations: string[];
}

export interface WhiteLabelSettings {
  whiteLabelEnabled: boolean;
  agencyName: string | null;
  logoUrl: string | null;
  brandColor: string | null;
  contactLine: string | null;
  footerText: string | null;
}

export interface UpdateWhiteLabelInput {
  whiteLabelEnabled?: boolean;
  agencyName?: string | null;
  logoUrl?: string | null;
  brandColor?: string | null;
  contactLine?: string | null;
  footerText?: string | null;
}

export type AdminCostWindow = "24h" | "7d" | "mtd" | "30d" | "all";

export type AdminProfitabilityStatus =
  | "PROFITABLE"
  | "WATCH"
  | "LOSS_MAKING"
  | "FREE_HIGH_BURN"
  | "IDLE";

export interface AdminCostRates {
  usdToInr: number;
  staticPageCostUsd: number;
  renderedPageCostUsd: number;
  geoGridPointCostUsd: number;
  serpFallbackCostUsd: number;
  keywordGapFallbackCostUsd: number;
  backlinkRunCostUsd: number;
  freeHighBurnThresholdUsd: number;
  tierMrrUsd: {
    founder_free: number;
    starter: number;
    growth: number;
    agency: number;
  };
  updatedAt: string;
}

export interface UpdateAdminCostRatesPayload {
  usdToInr?: number;
  staticPageCostUsd?: number;
  renderedPageCostUsd?: number;
  geoGridPointCostUsd?: number;
  serpFallbackCostUsd?: number;
  keywordGapFallbackCostUsd?: number;
  backlinkRunCostUsd?: number;
  freeHighBurnThresholdUsd?: number;
  starterMrrUsd?: number;
  growthMrrUsd?: number;
  agencyMrrUsd?: number;
}

export interface AdminCostBuckets {
  aiRouterUsd: number;
  aiVisibilityUsd: number;
  crawlerComputeUsd: number;
  geoGridUsd: number;
  externalApisUsd: number;
  totalUsd: number;
  totalInr: number;
}

export interface AdminUserIntelligenceRow {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  authProvider: string;
  isPlatformAdmin: boolean;
  platformAdminRevoked: boolean;
  isOnline: boolean;
  activeSessionsCount: number;
  lastActiveAt: string;
  createdAt: string;
  primaryOrgId: string | null;
  primaryOrgName: string;
  primaryRole: string;
  subscriptionTier: AdminSubscriptionTier | string;
  aiMonthlyBudgetUsd: number | null;
  workspacesCount: number;
  isSharedWorkspace: boolean;
  projectsCount: number;
  websitesCount: number;
  tokens: {
    spent: number;
    directUserSpent: number;
    available: number;
    monthlyAllowance: number;
    bonus: number;
    shortfall: number;
    utilizationPct: number;
  };
  crawls: {
    total: number;
    failed: number;
    pagesCrawled: number;
    pagesRendered: number;
    pagesStatic: number;
  };
  ai: {
    calls: number;
    errors: number;
    tokens: number;
    unpricedCalls: number;
    topModels: Array<{ model: string; calls: number }>;
  };
  apis: {
    geoGridPoints: number;
    externalApiCalls: number;
  };
  cost: AdminCostBuckets;
  projectedMonthlyUsd: number;
  projectedMonthlyInr: number;
  mrrUsd: number;
  netMarginUsd: number;
  marginPct: number | null;
  profitabilityStatus: AdminProfitabilityStatus;
}

export interface AdminUsersIntelligenceResponse {
  window: AdminCostWindow;
  since: string | null;
  rates: AdminCostRates;
  summary: {
    totalUsers: number;
    activeUsers: number;
    freeHighBurnUsers: number;
    lossMakingUsers: number;
    totalCostUsd: number;
    totalCostInr: number;
    totalMrrUsd: number;
    netMarginUsd: number;
    avgCostPerUserUsd: number;
    totalTokensSpent: number;
    totalCrawls: number;
    totalPagesCrawled: number;
    totalRenderedPages: number;
    totalAiCalls: number;
    totalAiTokens: number;
    buckets: AdminCostBuckets;
  };
  users: AdminUserIntelligenceRow[];
}

export interface AdminUser360Response {
  window: AdminCostWindow;
  since: string | null;
  rates: AdminCostRates;
  user: {
    id: string;
    name: string;
    email: string;
    emailVerified: boolean;
    authProvider: string;
    isPlatformAdmin: boolean;
    createdAt: string;
    activeSessions: Array<{ id: string; createdAt: string; expiresAt: string }>;
  };
  workspaces: Array<{
    id: string;
    name: string;
    slug: string;
    role: string;
    subscriptionTier: AdminSubscriptionTier | string;
    aiMonthlyBudgetUsd: number | null;
    whiteLabelEnabled: boolean;
    memberCount: number;
    wallet: {
      available: number;
      allowanceRemaining: number;
      periodGranted: number;
      monthlyAllowance: number;
      customMonthlyAllowance: number | null;
      bonus: number;
      periodEnd: string | null;
    };
  }>;
  websites: Array<{
    id: string;
    domain: string;
    url: string;
    isVerified: boolean;
    crawlFrequency: string;
    maxConcurrency: number;
    maxDepth: number;
  }>;
  cost: AdminCostBuckets & {
    projectedMonthlyUsd: number;
    projectedMonthlyInr: number;
    mrrUsd: number;
    netMarginUsd: number;
    marginPct: number | null;
    profitabilityStatus: AdminProfitabilityStatus;
    unpricedAiCalls: number;
  };
  dailyTrend: Array<{
    date: string;
    aiUsd: number;
    crawlUsd: number;
    apisUsd: number;
    totalUsd: number;
    totalInr: number;
  }>;
  models: Array<{
    provider: string;
    model: string;
    calls: number;
    errors: number;
    inputTokens: number;
    outputTokens: number;
    avgLatencyMs: number;
    costUsd: number;
    costInr: number;
  }>;
  tasks: Array<{
    taskType: string;
    calls: number;
    tokens: number;
    costUsd: number;
    costInr: number;
  }>;
  usageSummary: {
    crawlsCount: number;
    pagesCrawled: number;
    pagesRendered: number;
    aiVisibilityScans: number;
    geoGridRuns: number;
    geoGridPoints: number;
    serpChecks: number;
    keywordGapChecks: number;
    backlinkRuns: number;
    fixInterventions: number;
    auditReports: number;
    voiceSessions: number;
  };
  recentCrawls: Array<{
    id: string;
    websiteId: string;
    domain: string;
    scope: string;
    status: string;
    pagesCrawled: number;
    pagesDiscovered: number;
    pagesRendered: number;
    issuesFound: number;
    costUsd: number;
    costInr: number;
    errorMessage: string | null;
    createdAt: string;
    finishedAt: string | null;
  }>;
  recentTokenTransactions: Array<{
    id: string;
    organizationId: string;
    kind: string;
    action: string;
    tokens: number;
    shortfall: number;
    balanceAfter: number;
    userId: string | null;
    detail: unknown;
    createdAt: string;
  }>;
  recentAuditEvents: Array<{
    id: string;
    action: string;
    resource: string | null;
    createdAt: string;
  }>;
}


