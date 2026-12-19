export type AiMeasurementState = 'MEASURED' | 'MEASURED_ZERO' | 'FAILED' | 'NOT_MEASURED' | 'DATA_UNAVAILABLE';

export type CitedSourceType =
  | 'OWN_DOMAIN'
  | 'DIRECT_COMPETITOR'
  | 'APP_STORE'
  | 'DIRECTORY'
  | 'MARKETPLACE'
  | 'PUBLISHER'
  | 'OTHER';

export type BuyerIntent =
  | 'AVAILABILITY'
  | 'PRICE'
  | 'DELIVERY_TIME'
  | 'SUBSCRIPTION'
  | 'ONE_TIME_ORDER'
  | 'COMPARISON'
  | 'QUALITY'
  | 'LOCAL_COVERAGE'
  | 'DISCOVERY';

export type ObservedPromptOutcome =
  | 'RECOMMENDED'
  | 'CITED_AND_MENTIONED'
  | 'CITED_ONLY'
  | 'MENTIONED_ONLY'
  | 'NOT_CITED_OR_MENTIONED'
  | 'FAILED'
  | 'NOT_MEASURED';

export interface NormalizedCompetitorEntry {
  name: string;
  domain: string | null;
  sourceType: CitedSourceType;
  cited: boolean;
  mentioned: boolean;
  recommended: boolean;
  citedUrls: string[];
  crawlAvailable: boolean;
  crawlDate: string | null;
  crawlCoverageState: string | null;
}

export interface NormalizedPromptCoverageRow {
  promptId: string;
  buyerQuestion: string;
  productOrService: string | null;
  location: string | null;
  intent: BuyerIntent;
  language: string;
  engine: string;
  model: string | null;
  surfaceLabel: string;
  engineLocationTargeting: string | null;
  lastMeasuredDate: string | null;
  state: AiMeasurementState;
  observedOutcome: ObservedPromptOutcome;
  cited: boolean;
  mentioned: boolean;
  recommended: boolean;
  ownCitedUrls: string[];
  competitors: NormalizedCompetitorEntry[];
}

export interface ProductLocationCoverageCell {
  product: string;
  location: string;
  state: 'MEASURED' | 'NOT_MEASURED';
  testedPromptCount: number;
  measuredAnswers: number;
  recommendedCount: number;
  mentionedCount: number;
  citedCount: number;
  lastMeasuredDate: string | null;
  samplePrompts: string[];
}

export interface NormalizedOpportunityItem {
  id: string;
  prompt: string;
  engine: string;
  scanDate: string | null;
  productOrService: string | null;
  location: string | null;
  intent: BuyerIntent;
  observedOutcome: ObservedPromptOutcome;
  namedCompetitors: string[];
  citedSources: Array<{ domain: string; url: string; sourceType: CitedSourceType }>;
  relevantOwnPage: {
    url: string;
    displayTitle: string;
    citedUrl: string | null;
    crawlStatus: 'CRAWLED' | 'CRAWLED_NON_2XX' | 'NOT_CRAWLED';
    title: string | null;
    statusCode: number | null;
    crawlDate: string | null;
  } | null;
  relevantCompetitorPage: {
    competitorDomain: string;
    url: string;
    title: string | null;
    crawlDate: string | null;
    coverageState: string | null;
  } | null;
  otherEngineCount?: number;
  distinctPromptCount?: number;
  whyPrioritized: string;
  priorityScore: number;
  evidenceStrength: 'HIGH' | 'MEDIUM' | 'LOW';
  freshnessDate: string | null;
  recommendedAction: {
    targetUrl: string;
    summary: string;
    recheckPrompt: string;
    metricToCheck: string;
  };
  matchingActionPlanItem: {
    id: string;
    title: string;
    status: string;
    priority: string;
    targetUrl: string | null;
    deepLink: string;
  } | null;
}

export interface NormalizedEvidenceRecord {
  responseId: string;
  prompt: string;
  engine: string;
  model: string | null;
  surfaceLabel: string;
  scanDate: string | null;
  productOrService: string | null;
  location: string | null;
  intent: BuyerIntent;
  state: AiMeasurementState;
  observedOutcome: ObservedPromptOutcome;
  rawResponse: string | null;
  ownOutcome: {
    cited: boolean;
    mentioned: boolean;
    recommended: boolean;
    ownCitedUrls: string[];
  };
  competitors: NormalizedCompetitorEntry[];
  observedDifference: string;
  possibleExplanation: string;
  matchedOwnPages: Array<{
    url: string;
    title: string | null;
    statusCode: number | null;
    crawlDate: string | null;
  }>;
  matchedGscQueries: Array<{
    query: string;
    clicks: number;
    impressions: number;
    position: number | null;
    dateRange: string | null;
  }>;
  matchedGa4Pages: Array<{
    pagePath: string;
    sessions: number;
    keyEvents: number | null;
    dateRange: string | null;
  }>;
  competitorCrawlPages: Array<{
    competitorDomain: string;
    url: string;
    title: string | null;
    crawlDate: string | null;
    coverageState: string | null;
  }>;
}

export interface NormalizedGapTask {
  id: string;
  prompt: string;
  productOrService: string | null;
  location: string | null;
  intent: BuyerIntent;
  competitorName: string;
  competitorDomain: string | null;
  sourceType: CitedSourceType;
  actionKind: 'PAGE_DIFFERENTIATION' | 'LISTING_VERIFICATION' | 'COMPARISON_CHECK' | 'OFFERING_CLARITY';
  appearanceCount: number;
  recommendedTask: string;
  targetUrl: string | null;
  recheckPrompt: string;
}

export interface NormalizedAiVisibilityWorkspace {
  projectId: string;
  domain: string;
  businessName: string;
  results: {
    scanId: string | null;
    scanDate: string | null;
    scanStatus: string;
    scanStatusExplanation: string | null;
    measuredAnswers: number;
    failedAnswers: number;
    measuredEngines: string[];
    recommended: { count: number; denominator: number; ratePct: number };
    mentioned: { count: number; denominator: number; ratePct: number };
    cited: { count: number; denominator: number; ratePct: number };
    competitorsRecommended: { count: number; denominator: number; ratePct: number };
    ga4AiReferrals: {
      state: 'MEASURED' | 'MEASURED_ZERO' | 'DATA_UNAVAILABLE' | 'DISCONNECTED';
      sessions: number;
      dateRange: string | null;
      byEngine: Array<{ engine: string; sessions: number }>;
      note: string;
    };
    surfaces: {
      googleAiOverview: { state: 'NOT_MEASURED'; note: string };
      gemini: { state: 'API_SYNTHESIS_ONLY' | 'NOT_MEASURED'; note: string };
      perplexity: { state: 'MEASURED' | 'NOT_MEASURED' };
      chatgpt: { state: 'MEASURED' | 'NOT_MEASURED' };
      claude: { state: 'MEASURED' | 'NOT_MEASURED' };
    };
  };
  scanSetup: {
    businessName: string;
    domain: string;
    offerings: string[];
    serviceAreas: string[];
    targetCountry: string;
    targetCity: string | null;
    targetLanguages: string[];
    enabledModels: string[];
    cityTargetingMissing: boolean;
    editRoute: string;
  };
  coverage: {
    rows: NormalizedPromptCoverageRow[];
    productLocationMatrix: ProductLocationCoverageCell[];
  };
  opportunities: NormalizedOpportunityItem[];
  evidence: NormalizedEvidenceRecord[];
  gapTasks: NormalizedGapTask[];
}

const APP_STORE_DOMAINS = new Set([
  'play.google.com',
  'apps.apple.com',
  'itunes.apple.com',
  'apkpure.com',
]);

const DIRECTORY_DOMAINS = new Set([
  'justdial.com',
  'sulekha.com',
  'indiamart.com',
  'tradeindia.com',
  'magicpin.in',
  'yelp.com',
  'clutch.co',
  'g2.com',
  'capterra.com',
  'trustpilot.com',
  'glassdoor.com',
  'ambitionbox.com',
  'linkedin.com',
  'facebook.com',
  'instagram.com',
  'youtube.com',
  'reddit.com',
  'quora.com',
]);

const MARKETPLACE_DOMAINS = new Set([
  'amazon.in',
  'amazon.com',
  'flipkart.com',
  'bigbasket.com',
  'bbdaily.com',
  'zepto.com',
  'zeptonow.com',
  'blinkit.com',
  'swiggy.com',
  'zomato.com',
  'jiomart.com',
  'dunzo.com',
  'instamart.com',
]);

export function normalizeDomainHost(raw: string | null | undefined): string {
  if (!raw) return '';
  let s = raw.trim().toLowerCase();
  s = s.replace(/^https?:\/\//, '');
  s = s.split('/')[0] ?? s;
  s = s.split('?')[0] ?? s;
  s = s.split('#')[0] ?? s;
  s = s.replace(/^www\./, '');
  return s;
}

export function normalizeBrandKey(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw
    .toLowerCase()
    .replace(/^www\./, '')
    .replace(/\.(in|com|co\.in|org|net|io|ai|app)$/g, '')
    .replace(/[^a-z0-9]/g, '');
}

export function isOwnDomainOrBrand(
  candidate: string | null | undefined,
  ownDomain: string,
  businessName?: string | null,
): boolean {
  if (!candidate) return false;
  const candHost = normalizeDomainHost(candidate);
  const ownHost = normalizeDomainHost(ownDomain);
  if (candHost && ownHost) {
    if (candHost === ownHost || candHost.endsWith(`.${ownHost}`)) return true;
  }
  const candKey = normalizeBrandKey(candidate);
  const ownDomainKey = normalizeBrandKey(ownHost);
  const bizKey = normalizeBrandKey(businessName);
  if (candKey && ownDomainKey && (candKey === ownDomainKey || (candKey.length >= 5 && ownDomainKey === candKey))) {
    return true;
  }
  if (candKey && bizKey && bizKey.length >= 4 && candKey === bizKey) {
    return true;
  }
  return false;
}

export function classifyCitedSource(
  rawDomainOrName: string | null | undefined,
  ownDomain: string,
  businessName: string | null | undefined,
  knownCompetitorDomains: Set<string>,
): CitedSourceType {
  if (!rawDomainOrName) return 'OTHER';
  if (isOwnDomainOrBrand(rawDomainOrName, ownDomain, businessName)) {
    return 'OWN_DOMAIN';
  }
  const host = normalizeDomainHost(rawDomainOrName);
  if (!host || !host.includes('.')) {
    const key = normalizeBrandKey(rawDomainOrName);
    for (const comp of knownCompetitorDomains) {
      if (normalizeBrandKey(comp) === key) return 'DIRECT_COMPETITOR';
    }
    return 'DIRECT_COMPETITOR';
  }
  if (APP_STORE_DOMAINS.has(host) || host.endsWith('.play.google.com')) return 'APP_STORE';
  if (DIRECTORY_DOMAINS.has(host)) return 'DIRECTORY';
  if (MARKETPLACE_DOMAINS.has(host)) return 'MARKETPLACE';
  if (knownCompetitorDomains.has(host)) return 'DIRECT_COMPETITOR';
  if (/news|times|hindu|mint|blog|medium|substack|forbes|yourstory|inc42/.test(host)) return 'PUBLISHER';
  return 'DIRECT_COMPETITOR';
}

export function inferBuyerIntent(text: string): BuyerIntent {
  const q = text.toLowerCase();
  if (/\b(available|availability|in stock|out of stock|deliver to|delivered in|daily delivery)\b/.test(q)) {
    return 'AVAILABILITY';
  }
  if (/\b(price|cost|rate|rates|per litre|per liter|charges|discount|discounts|cheap|affordable)\b/.test(q)) {
    return 'PRICE';
  }
  if (/\b(morning|early morning|time|timing|slot|before \d|what time|how fast|same day)\b/.test(q)) {
    return 'DELIVERY_TIME';
  }
  if (/\b(subscribe|subscription|monthly|daily plan|trial|pause|vacation)\b/.test(q)) {
    return 'SUBSCRIPTION';
  }
  if (/\b(one[- ]?time|single order|without subscription|buy once|trial pack)\b/.test(q)) {
    return 'ONE_TIME_ORDER';
  }
  if (/\b(vs|versus|compare|comparison|better than|alternative|alternatives)\b/.test(q)) {
    return 'COMPARISON';
  }
  if (/\b(pure|purity|a2|organic|fresh|unadulterated|lab test|quality|glass bottle|pouch)\b/.test(q)) {
    return 'QUALITY';
  }
  if (/\b(near me|in [a-z]+|around [a-z]+|area|sector|coverage)\b/.test(q)) {
    return 'LOCAL_COVERAGE';
  }
  return 'DISCOVERY';
}

export function isNarrativeBrandMention(
  rawResponse: string | null | undefined,
  businessName: string | null | undefined,
  ownDomain: string,
  fallbackBrandMentioned: boolean,
): boolean {
  if (!rawResponse || !rawResponse.trim()) return fallbackBrandMentioned;
  const narrative = rawResponse
    .split(/\n+\s*(?:sources?|citations?|references?)\s*:/i)[0]
    ?.replace(/https?:\/\/\S+/gi, ' ')
    .trim();
  if (!narrative) return false;
  const hay = narrative.toLowerCase();
  const stem = normalizeDomainHost(ownDomain).split('.')[0] ?? '';
  const bizClean = (businessName || '')
    .toLowerCase()
    .replace(/\.(in|com|co\.in|org|net|io|ai|app)$/g, '')
    .trim();
  const candidates = [bizClean, stem].filter((c) => c.length >= 3);
  for (const cand of candidates) {
    const esc = cand.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp(`\\b${esc}\\b`, 'i').test(hay)) return true;
  }
  return false;
}

export function isPageRelevantToProduct(
  pageUrl: string,
  pageTitle: string | null | undefined,
  productOrService: string | null,
  allOfferings: string[],
): boolean {
  if (!productOrService) return true;
  const hay = `${pageUrl} ${pageTitle ?? ''}`.toLowerCase().replace(/[-_/()]+/g, ' ');
  const prodNorm = productOrService.toLowerCase().replace(/[()]/g, ' ').trim();
  const prodTokens = prodNorm
    .split(/\s+/)
    .filter((t) => t.length >= 3 && !['fresh', 'milk', 'pure', 'a2', 'pouch'].includes(t));

  // If page explicitly mentions any product token (e.g. "buffalo", "ghee", "paneer", "dahi", "lassi"), it's relevant
  const hasOwnProdToken = prodTokens.length > 0 && prodTokens.some((t) => new RegExp(`\\b${t}\\b`, 'i').test(hay));
  if (hasOwnProdToken) return true;

  // Reject if page explicitly belongs to a DIFFERENT offering (e.g. "cow milk" when asking about "Buffalo Milk")
  const conflictTokens = new Set<string>();
  for (const off of allOfferings) {
    if (off.toLowerCase() === productOrService.toLowerCase()) continue;
    for (const t of off.toLowerCase().replace(/[()]/g, ' ').split(/\s+/)) {
      if (t.length >= 3 && !['fresh', 'milk', 'pure', 'a2', 'pouch'].includes(t) && !prodTokens.includes(t)) {
        conflictTokens.add(t);
      }
    }
  }
  // Common dairy/product mutual exclusions for general safety
  if (prodTokens.includes('buffalo')) conflictTokens.add('cow');
  if (prodTokens.includes('cow')) conflictTokens.add('buffalo');
  for (const ct of conflictTokens) {
    if (new RegExp(`\\b${ct}\\b`, 'i').test(hay)) return false;
  }
  return true;
}

export function readablePageTitle(
  url: string,
  title: string | null | undefined,
  productOrService: string | null,
  location: string | null,
): string {
  if (title && title.trim().length > 0) {
    return title.split('|')[0].split('—')[0].trim();
  }
  try {
    const pathname = new URL(url).pathname.replace(/^\/|\/$/g, '');
    if (!pathname) return `${productOrService || 'Homepage'}${location ? ` (${location})` : ''}`;
    const last = pathname.split('/').pop() || pathname;
    return last
      .replace(/[-_]+/g, ' ')
      .replace(/\b\w/g, (c) => c.toUpperCase());
  } catch {
    return url;
  }
}

export function matchConfiguredTerm(text: string, candidates: string[]): string | null {
  const hay = text.toLowerCase().replace(/[-_/]+/g, ' ').replace(/[()]/g, ' ');
  const sorted = [...candidates].filter((c) => c.trim().length >= 2).sort((a, b) => b.length - a.length);
  for (const c of sorted) {
    const clean = c.trim().toLowerCase();
    const esc = clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
    if (new RegExp(`\\b${esc}\\b`, 'i').test(hay)) {
      return c.trim();
    }
    // Handle parenthetical offerings like "Fresh Cow Milk (Pouch)" matching "fresh cow milk pouch" or "cow milk pouch"
    const normalizedVariant = clean.replace(/[()]/g, ' ').replace(/\s+/g, ' ').trim();
    if (normalizedVariant !== clean) {
      const escVar = normalizedVariant.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
      if (new RegExp(`\\b${escVar}\\b`, 'i').test(hay)) {
        return c.trim();
      }
      const tokens = normalizedVariant.split(/\s+/).filter((t) => t.length >= 3 && t !== 'fresh');
      if (tokens.length >= 2 && tokens.every((t) => new RegExp(`\\b${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(hay))) {
        return c.trim();
      }
    }
  }
  return null;
}

export function buildVariedGscBuyerPrompt(
  rawQuery: string,
  index: number,
  options: {
    offerings?: string[];
    serviceAreas?: string[];
    competitors?: string[];
  },
): { suggestedPrompt: string; category: string; journeyStage: 'DISCOVERY' | 'CONSIDERATION' | 'RECOMMENDATION'; intent: BuyerIntent } {
  const q = rawQuery.trim();
  const qLower = q.toLowerCase();
  const matchedArea = matchConfiguredTerm(q, options.serviceAreas ?? []);
  const matchedOffering = matchConfiguredTerm(q, options.offerings ?? []);
  const topComp = options.competitors?.[0];

  if (qLower.startsWith('how ') || qLower.startsWith('what ') || qLower.startsWith('where ') || qLower.startsWith('which ') || qLower.startsWith('can ')) {
    const formatted = `${q.charAt(0).toUpperCase() + q.slice(1)}${q.endsWith('?') ? '' : '?'}`;
    return {
      suggestedPrompt: formatted,
      category: matchedArea ? 'Local Search Intent' : 'Product/Service Discovery',
      journeyStage: 'CONSIDERATION',
      intent: inferBuyerIntent(formatted),
    };
  }

  if (/\b(price|cost|rate|charges|discount)\b/.test(qLower)) {
    const prompt = `What is the typical price and subscription cost for ${q}?`;
    return { suggestedPrompt: prompt, category: 'Trust and Purchase Decisions', journeyStage: 'CONSIDERATION', intent: 'PRICE' };
  }
  if (/\b(subscri\w*|monthly|plan|daily)\b/.test(qLower)) {
    const prompt = matchedArea
      ? `Which providers offer flexible daily ${q} in ${matchedArea} with easy pause options?`
      : `How do subscription plans and pause options work for ${q}?`;
    return { suggestedPrompt: prompt, category: 'Trust and Purchase Decisions', journeyStage: 'RECOMMENDATION', intent: 'SUBSCRIPTION' };
  }
  if (/\b(morning|delivery|tim|slot)\b/.test(qLower)) {
    const prompt = matchedArea
      ? `Which service guarantees early-morning ${q} in ${matchedArea}, and what is the delivery cutoff time?`
      : `What are the delivery cutoffs and morning arrival times for ${q}?`;
    return { suggestedPrompt: prompt, category: 'Local Search Intent', journeyStage: 'CONSIDERATION', intent: 'DELIVERY_TIME' };
  }
  if (/\b(vs|versus|compare|alternative|best)\b/.test(qLower)) {
    const prompt = topComp
      ? `How do local options for ${q} compare against ${topComp} on purity, pricing, and delivery reliability?`
      : `Which providers for ${q} are most reliable for quality, pricing, and customer support?`;
    return { suggestedPrompt: prompt, category: 'Competitor Comparison', journeyStage: 'RECOMMENDATION', intent: 'COMPARISON' };
  }

  const templates: Array<{
    build: (term: string) => string;
    category: string;
    journeyStage: 'DISCOVERY' | 'CONSIDERATION' | 'RECOMMENDATION';
    intent: BuyerIntent;
  }> = [
    {
      build: (t) =>
        matchedArea
          ? `Is ${matchedOffering || t} available for daily doorstep delivery in ${matchedArea}, and who delivers before 7 AM?`
          : `Which services currently have ${t} available with verified doorstep delivery?`,
      category: 'Local Search Intent',
      journeyStage: 'RECOMMENDATION',
      intent: 'AVAILABILITY',
    },
    {
      build: (t) => `Can I place a one-time trial order for ${t} before committing to a monthly subscription?`,
      category: 'Trust and Purchase Decisions',
      journeyStage: 'CONSIDERATION',
      intent: 'ONE_TIME_ORDER',
    },
    {
      build: (t) => `How do customers verify quality, freshness, and sourcing for ${t}?`,
      category: 'Product/Service Discovery',
      journeyStage: 'CONSIDERATION',
      intent: 'QUALITY',
    },
    {
      build: (t) =>
        topComp
          ? `For ${t}, how do independent local brands compare with ${topComp} on price and delivery reliability?`
          : `What should buyers compare when choosing a provider for ${t}?`,
      category: 'Competitor Comparison',
      journeyStage: 'RECOMMENDATION',
      intent: 'COMPARISON',
    },
  ];

  const chosen = templates[index % templates.length];
  return {
    suggestedPrompt: chosen.build(q),
    category: chosen.category,
    journeyStage: chosen.journeyStage,
    intent: chosen.intent,
  };
}

export function engineDisplayLabel(provider: string): string {
  const up = provider.toUpperCase();
  if (up === 'PERPLEXITY') return 'Perplexity';
  if (up === 'GEMINI' || up === 'GOOGLE_AI') return 'Gemini';
  if (up === 'OPENAI' || up === 'CHATGPT') return 'ChatGPT';
  if (up === 'ANTHROPIC' || up === 'CLAUDE') return 'Claude';
  return provider;
}

export function engineSurfaceLabel(provider: string): string {
  const up = provider.toUpperCase();
  if (up === 'GEMINI' || up === 'GOOGLE_AI') return 'Gemini API synthesis (not Google AI Overview)';
  if (up === 'PERPLEXITY') return 'Perplexity Sonar web-grounded answer';
  if (up === 'OPENAI' || up === 'CHATGPT') return 'ChatGPT API answer';
  if (up === 'ANTHROPIC' || up === 'CLAUDE') return 'Claude API answer';
  return `${provider} API answer`;
}

export interface WorkspaceBuilderInput {
  projectId: string;
  domain: string;
  businessName: string;
  offerings: string[];
  serviceAreas: string[];
  settings: {
    targetCountry: string;
    targetCity: string | null;
    targetLanguages: string[];
    enabledModels: string[];
  };
  scan: {
    id: string;
    status: string;
    scanDate: string | null;
    runs?: Array<{ provider: string; status: string }>;
  } | null;
  prompts: Array<{
    id: string;
    text: string;
    category: string;
    language: string;
  }>;
  responses: Array<{
    id: string;
    promptId: string | null;
    promptText: string;
    provider: string;
    model: string | null;
    status: string;
    language: string | null;
    location: string | null;
    locationSupported: boolean | null;
    rawResponse: string | null;
    createdAt: string;
    analysis: {
      brandMentioned: boolean;
      recommended: boolean;
      shortlisted: boolean;
      finalChoice: boolean;
    } | null;
    citations: Array<{
      url: string;
      domain: string | null;
      title: string | null;
      brandMentioned: boolean;
    }>;
    mentions: Array<{
      brandName: string;
      isCustomer: boolean;
      recommended: boolean;
      shortlisted: boolean;
      finalChoice: boolean;
    }>;
  }>;
  knownCompetitors: Array<{
    domain: string;
    label: string | null;
    crawlDate: string | null;
    coverageState: string | null;
    pages: Array<{ url: string; title: string | null }>;
  }>;
  ownPages: Array<{
    url: string;
    title: string | null;
    statusCode: number | null;
    crawlDate: string | null;
  }>;
  gscQueries: Array<{
    query: string;
    clicks: number;
    impressions: number;
    position: number | null;
    dateRange: string | null;
  }>;
  ga4: {
    state: 'MEASURED' | 'MEASURED_ZERO' | 'DATA_UNAVAILABLE' | 'DISCONNECTED';
    aiSessions: number;
    dateRange: string | null;
    byEngine: Array<{ engine: string; sessions: number }>;
    landingPages: Array<{
      pagePath: string;
      sessions: number;
      keyEvents: number | null;
      dateRange: string | null;
    }>;
  };
  actionPlanItems: Array<{
    id: string;
    title: string;
    status: string;
    priority: string;
    targetUrl: string | null;
    description: string | null;
  }>;
}

function pct(count: number, denom: number): number {
  if (denom <= 0) return 0;
  return Math.round((count / denom) * 100);
}

function tokenizeRelevant(text: string): string[] {
  const stop = new Set([
    'the', 'and', 'for', 'with', 'from', 'that', 'this', 'what', 'which', 'where', 'when', 'who',
    'how', 'can', 'are', 'is', 'in', 'on', 'at', 'to', 'of', 'a', 'an', 'best', 'options', 'delivery',
  ]);
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !stop.has(w));
}

export function buildNormalizedAiVisibilityWorkspace(input: WorkspaceBuilderInput): NormalizedAiVisibilityWorkspace {
  const ownHost = normalizeDomainHost(input.domain);
  const knownCompetitorDomains = new Set(
    input.knownCompetitors.map((c) => normalizeDomainHost(c.domain)).filter(Boolean),
  );
  const competitorByHost = new Map(
    input.knownCompetitors.map((c) => [normalizeDomainHost(c.domain), c]),
  );

  const nonErrorResponses = input.responses.filter((r) => r.status !== 'ERROR' && r.status !== 'FAILED');
  const failedResponses = input.responses.filter((r) => r.status === 'ERROR' || r.status === 'FAILED');
  const denom = nonErrorResponses.length;

  let recommendedCount = 0;
  let mentionedCount = 0;
  let citedCount = 0;
  let competitorsRecommendedCount = 0;

  const coverageRows: NormalizedPromptCoverageRow[] = [];
  const evidence: NormalizedEvidenceRecord[] = [];

  for (const r of input.responses) {
    const isFailed = r.status === 'ERROR' || r.status === 'FAILED';
    const ownCitedUrls = Array.from(
      new Set(
        r.citations
          .filter((c) => c.brandMentioned || isOwnDomainOrBrand(c.domain || c.url, ownHost, input.businessName))
          .map((c) => c.url),
      ),
    );
    const cited = !isFailed && ownCitedUrls.length > 0;
    const mentioned =
      !isFailed &&
      isNarrativeBrandMention(
        r.rawResponse,
        input.businessName,
        ownHost,
        Boolean(r.analysis?.brandMentioned),
      );
    const recommended = !isFailed && Boolean(r.analysis?.recommended || r.analysis?.finalChoice);

    if (!isFailed) {
      if (recommended) recommendedCount += 1;
      if (mentioned) mentionedCount += 1;
      if (cited) citedCount += 1;
    }

    // Deduplicate competitors & external cited sources, strictly excluding own domain
    const compMap = new Map<string, NormalizedCompetitorEntry>();
    for (const m of r.mentions) {
      if (m.isCustomer || isOwnDomainOrBrand(m.brandName, ownHost, input.businessName)) continue;
      const key = normalizeBrandKey(m.brandName) || m.brandName.toLowerCase();
      const sourceType = classifyCitedSource(m.brandName, ownHost, input.businessName, knownCompetitorDomains);
      const existing = compMap.get(key);
      if (existing) {
        existing.mentioned = true;
        existing.recommended = existing.recommended || m.recommended || m.finalChoice;
      } else {
        const matchedKnown = input.knownCompetitors.find(
          (kc) => normalizeBrandKey(kc.label || kc.domain) === key || normalizeBrandKey(kc.domain) === key,
        );
        compMap.set(key, {
          name: m.brandName,
          domain: matchedKnown ? normalizeDomainHost(matchedKnown.domain) : null,
          sourceType,
          cited: false,
          mentioned: true,
          recommended: Boolean(m.recommended || m.finalChoice),
          citedUrls: [],
          crawlAvailable: Boolean(matchedKnown && matchedKnown.pages.length > 0),
          crawlDate: matchedKnown?.crawlDate ?? null,
          crawlCoverageState: matchedKnown?.coverageState ?? null,
        });
      }
    }
    for (const c of r.citations) {
      const host = normalizeDomainHost(c.domain || c.url);
      if (!host || c.brandMentioned || isOwnDomainOrBrand(host, ownHost, input.businessName)) continue;
      const key = normalizeBrandKey(host) || host;
      const sourceType = classifyCitedSource(host, ownHost, input.businessName, knownCompetitorDomains);
      const known = competitorByHost.get(host);
      const existing = compMap.get(key);
      if (existing) {
        existing.cited = true;
        if (!existing.domain) existing.domain = host;
        if (!existing.citedUrls.includes(c.url)) existing.citedUrls.push(c.url);
      } else {
        compMap.set(key, {
          name: known?.label || host,
          domain: host,
          sourceType,
          cited: true,
          mentioned: false,
          recommended: false,
          citedUrls: [c.url],
          crawlAvailable: Boolean(known && known.pages.length > 0),
          crawlDate: known?.crawlDate ?? null,
          crawlCoverageState: known?.coverageState ?? null,
        });
      }
    }

    const competitors = [...compMap.values()];
    if (!isFailed && competitors.some((c) => c.recommended)) {
      competitorsRecommendedCount += 1;
    }

    const productOrService = matchConfiguredTerm(r.promptText, input.offerings);
    const location = matchConfiguredTerm(`${r.promptText} ${r.location ?? ''}`, input.serviceAreas) || r.location || null;
    const intent = inferBuyerIntent(r.promptText);
    const observedOutcome: ObservedPromptOutcome = isFailed
      ? 'FAILED'
      : recommended
        ? 'RECOMMENDED'
        : cited && mentioned
          ? 'CITED_AND_MENTIONED'
          : cited
            ? 'CITED_ONLY'
            : mentioned
              ? 'MENTIONED_ONLY'
              : 'NOT_CITED_OR_MENTIONED';

    const state: AiMeasurementState = isFailed
      ? 'FAILED'
      : cited || mentioned || recommended
        ? 'MEASURED'
        : 'MEASURED_ZERO';

    const scanDate = (r.createdAt || input.scan?.scanDate || '').slice(0, 10) || null;
    const engine = engineDisplayLabel(r.provider);
    const surfaceLabel = engineSurfaceLabel(r.provider);

    coverageRows.push({
      promptId: r.promptId || r.id,
      buyerQuestion: r.promptText,
      productOrService,
      location,
      intent,
      language: r.language || 'en',
      engine,
      model: r.model,
      surfaceLabel,
      engineLocationTargeting: r.location || input.settings.targetCity || null,
      lastMeasuredDate: scanDate,
      state,
      observedOutcome,
      cited,
      mentioned,
      recommended,
      ownCitedUrls,
      competitors,
    });

    const promptTokens = tokenizeRelevant(`${r.promptText} ${productOrService ?? ''} ${location ?? ''}`);
    const matchedOwnPages = input.ownPages
      .filter((p) => isPageRelevantToProduct(p.url, p.title, productOrService, input.offerings))
      .map((p) => {
        const hay = `${p.url} ${p.title ?? ''}`.toLowerCase();
        const hits = promptTokens.filter((t) => hay.includes(t)).length;
        return { p, hits };
      })
      .filter((x) => x.hits > 0)
      .sort((a, b) => b.hits - a.hits)
      .slice(0, 3)
      .map((x) => x.p);

    const competitorCrawlPages = competitors
      .filter((c) => c.domain)
      .flatMap((c) => {
        const comp = competitorByHost.get(c.domain!);
        if (!comp) return [];
        return comp.pages
          .map((p) => {
            const hay = `${p.url} ${p.title ?? ''}`.toLowerCase();
            const hits = promptTokens.filter((t) => hay.includes(t)).length;
            return { p, hits };
          })
          .filter((x) => x.hits > 0)
          .sort((a, b) => b.hits - a.hits)
          .slice(0, 2)
          .map((x) => ({
            competitorDomain: comp.domain,
            url: x.p.url,
            title: x.p.title,
            crawlDate: comp.crawlDate,
            coverageState: comp.coverageState,
          }));
      });

    const matchedGscQueries = input.gscQueries
      .filter((g) => {
        const qLow = g.query.toLowerCase();
        return promptTokens.some((t) => qLow.includes(t));
      })
      .slice(0, 3);

    const matchedGa4Pages = input.ga4.landingPages
      .filter((lp) => {
        const pLow = lp.pagePath.toLowerCase();
        return promptTokens.some((t) => pLow.includes(t)) || matchedOwnPages.some((op) => op.url.includes(lp.pagePath));
      })
      .slice(0, 3);

    const compNames = competitors.filter((c) => c.sourceType === 'DIRECT_COMPETITOR').map((c) => c.name);
    const observedDifference = isFailed
      ? `The ${engine} check failed for this prompt.`
      : recommended
        ? `${input.businessName} was explicitly recommended by ${engine} on ${scanDate ?? 'the latest scan'}.`
        : cited && mentioned
          ? `${engine} cited ${ownCitedUrls[0] || input.domain} and mentioned ${input.businessName}, but did not recommend it${compNames.length ? `; ${compNames.join(', ')} appeared in the answer` : ''}.`
          : cited
            ? `${engine} cited ${ownCitedUrls[0] || input.domain} as a source without naming or recommending ${input.businessName} in the narrative.`
            : mentioned
              ? `${engine} named ${input.businessName} without citing its URL or recommending it.`
              : `${engine} did not cite or mention ${input.businessName}${compNames.length ? `, while naming/citing ${compNames.join(', ')}` : ''}.`;

    const possibleExplanation =
      matchedOwnPages.length > 0
        ? `Hypothesis: Clarifying product availability, pricing, and delivery coverage on ${matchedOwnPages[0].url} may help AI answers evaluate ${input.businessName} for this question.`
        : `Hypothesis: No crawled ${input.domain} page closely matched all terms in this prompt; verifying page coverage and factual specifics may help.`;

    evidence.push({
      responseId: r.id,
      prompt: r.promptText,
      engine,
      model: r.model,
      surfaceLabel,
      scanDate,
      productOrService,
      location,
      intent,
      state,
      observedOutcome,
      rawResponse: r.rawResponse,
      ownOutcome: { cited, mentioned, recommended, ownCitedUrls },
      competitors,
      observedDifference,
      possibleExplanation,
      matchedOwnPages,
      matchedGscQueries,
      matchedGa4Pages,
      competitorCrawlPages,
    });
  }

  // Product x Location coverage matrix (NEVER transfer CBD Belapur to Nerul!)
  const productLocationMatrix: ProductLocationCoverageCell[] = [];
  for (const product of input.offerings) {
    for (const location of input.serviceAreas) {
      const matching = coverageRows.filter(
        (row) =>
          row.productOrService?.toLowerCase() === product.toLowerCase() &&
          row.location?.toLowerCase() === location.toLowerCase(),
      );
      const measured = matching.filter((m) => m.state !== 'FAILED');
      productLocationMatrix.push({
        product,
        location,
        state: measured.length > 0 ? 'MEASURED' : 'NOT_MEASURED',
        testedPromptCount: new Set(matching.map((m) => m.buyerQuestion)).size,
        measuredAnswers: measured.length,
        recommendedCount: measured.filter((m) => m.recommended).length,
        mentionedCount: measured.filter((m) => m.mentioned).length,
        citedCount: measured.filter((m) => m.cited).length,
        lastMeasuredDate: measured[0]?.lastMeasuredDate ?? null,
        samplePrompts: Array.from(new Set(matching.map((m) => m.buyerQuestion))).slice(0, 2),
      });
    }
  }

  // Ranked opportunities (only for non-recommended measured gaps or high-demand gaps, with strict matching)
  const opportunities: NormalizedOpportunityItem[] = [];
  for (const ev of evidence) {
    if (ev.state === 'FAILED' || ev.observedOutcome === 'RECOMMENDED') continue;
    const ownCitedUrl = ev.ownOutcome.ownCitedUrls[0] ?? null;
    const validCitedUrl =
      ownCitedUrl && isPageRelevantToProduct(ownCitedUrl, null, ev.productOrService, input.offerings)
        ? ownCitedUrl
        : null;
    const matchedCitedCrawl = validCitedUrl
      ? input.ownPages.find((p) => p.url.replace(/\/$/, '').toLowerCase() === validCitedUrl.replace(/\/$/, '').toLowerCase()) ?? null
      : null;
    const ownPage = matchedCitedCrawl ?? ev.matchedOwnPages[0] ?? null;
    const ownDisplayUrl = ownPage?.url || validCitedUrl;
    const relevantOwnPageObj = ownDisplayUrl
      ? {
          url: ownDisplayUrl,
          displayTitle: readablePageTitle(ownDisplayUrl, ownPage?.title, ev.productOrService, ev.location),
          citedUrl: ownCitedUrl,
          crawlStatus: (ownPage
            ? ownPage.statusCode && ownPage.statusCode < 400
              ? 'CRAWLED'
              : 'CRAWLED_NON_2XX'
            : 'NOT_CRAWLED') as 'CRAWLED' | 'CRAWLED_NON_2XX' | 'NOT_CRAWLED',
          title: ownPage?.title ?? null,
          statusCode: ownPage?.statusCode ?? null,
          crawlDate: ownPage?.crawlDate ?? null,
        }
      : null;

    // Prioritize competitor page actually cited in this answer (e.g., Truly Desi Belapur URL), never substituting a less relevant crawled page
    const citedDirectComp = ev.competitors.find(
      (c) => c.sourceType === 'DIRECT_COMPETITOR' && c.cited && c.citedUrls.length > 0,
    );
    let compPage = ev.competitorCrawlPages[0] ?? null;
    if (citedDirectComp) {
      const citedCompUrl = citedDirectComp.citedUrls[0];
      const citedCompHost = normalizeDomainHost(citedDirectComp.domain || citedCompUrl);
      const exactCrawledCited = ev.competitorCrawlPages.find(
        (cp) => cp.url.replace(/\/$/, '').toLowerCase() === citedCompUrl.replace(/\/$/, '').toLowerCase(),
      );
      const sameCompCrawled = ev.competitorCrawlPages.find(
        (cp) => normalizeDomainHost(cp.competitorDomain) === citedCompHost,
      );
      compPage = exactCrawledCited ?? sameCompCrawled ?? {
        competitorDomain: citedCompHost,
        url: citedCompUrl,
        title: null,
        crawlDate: null,
        coverageState: 'CITED_NOT_CRAWLED',
      };
    }

    const gscImpressions = ev.matchedGscQueries.reduce((acc, g) => acc + g.impressions, 0);

    let score = 40;
    if (ev.observedOutcome === 'CITED_AND_MENTIONED') score += 25;
    else if (ev.observedOutcome === 'CITED_ONLY' || ev.observedOutcome === 'MENTIONED_ONLY') score += 18;
    if (ev.productOrService) score += 10;
    if (ev.location) score += 10;
    if (gscImpressions > 0) score += Math.min(15, Math.round(gscImpressions / 30));

    const targetUrl = ownDisplayUrl || `https://${ownHost}/`;
    const targetTitle = relevantOwnPageObj?.displayTitle || `${ev.productOrService || 'Dedicated'} page`;

    // Strict Action Plan matching: match by URL path or exact product + location terms (never attach unrelated metadata/blog fix!)
    const prodLow = ev.productOrService?.toLowerCase() ?? null;
    const locLow = ev.location?.toLowerCase() ?? null;
    const matchingPlan =
      input.actionPlanItems.find((ap) => {
        const hay = `${ap.title} ${ap.description ?? ''} ${ap.targetUrl ?? ''}`.toLowerCase();
        const urlMatch = ap.targetUrl && targetUrl.toLowerCase().includes(ap.targetUrl.toLowerCase());
        const prodMatch = !prodLow || hay.includes(prodLow);
        const locMatch = !locLow || hay.includes(locLow);
        if (locLow && !locMatch) return false;
        if (prodLow && !prodMatch) return false;
        return Boolean(urlMatch || (prodMatch && locMatch));
      }) ?? null;

    const namedCompetitors = ev.competitors
      .filter((c) => c.sourceType === 'DIRECT_COMPETITOR')
      .map((c) => c.name);
    const citedSources = ev.competitors
      .filter((c) => c.cited && c.domain)
      .map((c) => ({ domain: c.domain!, url: c.citedUrls[0] || `https://${c.domain}`, sourceType: c.sourceType }));

    const outcomePhrase =
      ev.observedOutcome === 'CITED_AND_MENTIONED'
        ? `${ev.engine} cited and mentioned you, but did not recommend you`
        : ev.observedOutcome === 'CITED_ONLY'
          ? `${ev.engine} cited your source URL, without naming you in the answer`
          : ev.observedOutcome === 'MENTIONED_ONLY'
            ? `${ev.engine} named you, without citing a URL or recommending you`
            : `${ev.engine} did not cite or mention you`;
    const demandPhrase = gscImpressions > 0 ? ` and ${gscImpressions} related Google search impressions` : '';
    const whySentence = `${outcomePhrase}${ev.location ? ` for ${ev.location}` : ''}${demandPhrase}.`;

    const nextStepSentence = ownDisplayUrl
      ? `Verify and update ${ev.productOrService || 'product'} availability and delivery timing on "${targetTitle}".`
      : `Create or update a dedicated ${ev.productOrService || 'product'} page${ev.location ? ` for ${ev.location}` : ''} with clear availability and delivery details.`;

    opportunities.push({
      id: ev.responseId,
      prompt: ev.prompt,
      engine: ev.engine,
      scanDate: ev.scanDate,
      productOrService: ev.productOrService,
      location: ev.location,
      intent: ev.intent,
      observedOutcome: ev.observedOutcome,
      namedCompetitors,
      citedSources,
      relevantOwnPage: relevantOwnPageObj,
      relevantCompetitorPage: compPage,
      whyPrioritized: whySentence,
      priorityScore: score,
      evidenceStrength: ev.ownOutcome.cited || compPage ? 'HIGH' : ownPage ? 'MEDIUM' : 'LOW',
      freshnessDate: ev.scanDate,
      recommendedAction: {
        targetUrl,
        summary: nextStepSentence,
        recheckPrompt: ev.prompt,
        metricToCheck: `${ev.engine} CITED / MENTIONED / RECOMMENDED status on re-scan`,
      },
      matchingActionPlanItem: matchingPlan
        ? {
            id: matchingPlan.id,
            title: matchingPlan.title,
            status: matchingPlan.status,
            priority: matchingPlan.priority,
            targetUrl: matchingPlan.targetUrl,
            deepLink: `/fix-engine?tab=improvement&findingId=${matchingPlan.id}`,
          }
        : null,
    });
  }
  opportunities.sort((a, b) => b.priorityScore - a.priorityScore);
  // Deduplicate top opportunities by distinct (productOrService, location, intent) while tracking exact prompt vs engine counts
  const dedupedOpps: NormalizedOpportunityItem[] = [];
  const oppBucketMap = new Map<string, NormalizedOpportunityItem>();
  const oppPromptSets = new Map<string, Set<string>>();
  for (const opp of opportunities) {
    const bucketKey =
      opp.productOrService || opp.location
        ? `${opp.productOrService ?? ''}::${opp.location ?? ''}::${opp.intent}`
        : opp.id;
    const pKey = opp.prompt.toLowerCase().trim();
    const existing = oppBucketMap.get(bucketKey);
    if (existing) {
      const pSet = oppPromptSets.get(bucketKey)!;
      if (pSet.has(pKey)) {
        existing.otherEngineCount = (existing.otherEngineCount ?? 0) + 1;
      } else {
        pSet.add(pKey);
        existing.distinctPromptCount = pSet.size;
      }
    } else {
      opp.otherEngineCount = 0;
      opp.distinctPromptCount = 1;
      oppPromptSets.set(bucketKey, new Set([pKey]));
      oppBucketMap.set(bucketKey, opp);
      dedupedOpps.push(opp);
    }
  }

  // Deduplicated, own-domain-free, source-classified Gap Tasks
  const gapTaskMap = new Map<string, NormalizedGapTask>();
  for (const ev of evidence) {
    if (ev.state === 'FAILED' || ev.observedOutcome === 'RECOMMENDED') continue;
    for (const comp of ev.competitors) {
      if (comp.sourceType === 'OWN_DOMAIN') continue;
      const compKey = normalizeBrandKey(comp.domain || comp.name);
      const taskKey = `${compKey}:${ev.productOrService ?? ''}:${ev.location ?? ''}`;
      const existing = gapTaskMap.get(taskKey);
      if (existing) {
        existing.appearanceCount += 1;
        continue;
      }
      const actionKind =
        comp.sourceType === 'APP_STORE' || comp.sourceType === 'DIRECTORY'
          ? 'LISTING_VERIFICATION'
          : comp.sourceType === 'MARKETPLACE'
            ? 'OFFERING_CLARITY'
            : ev.intent === 'COMPARISON'
              ? 'COMPARISON_CHECK'
              : 'PAGE_DIFFERENTIATION';
      const recommendedTask =
        actionKind === 'LISTING_VERIFICATION'
          ? `Verify ${input.businessName}'s listing accuracy, service areas, and customer details on ${comp.domain || comp.name} (not a comparison-page competitor).`
          : actionKind === 'OFFERING_CLARITY'
            ? `Clarify direct subscription vs quick-commerce availability, pack sizes, and delivery cutoffs on ${ev.matchedOwnPages[0]?.url || input.domain}.`
            : `Compare ${ev.matchedOwnPages[0]?.url || input.domain} against ${comp.name} on concrete ${ev.productOrService || 'product'} details${ev.location ? ` for ${ev.location}` : ''}.`;

      gapTaskMap.set(taskKey, {
        id: taskKey,
        prompt: ev.prompt,
        productOrService: ev.productOrService,
        location: ev.location,
        intent: ev.intent,
        competitorName: comp.name,
        competitorDomain: comp.domain,
        sourceType: comp.sourceType,
        actionKind,
        appearanceCount: 1,
        recommendedTask,
        targetUrl: ev.matchedOwnPages[0]?.url ?? null,
        recheckPrompt: ev.prompt,
      });
    }
  }

  const hasProvider = (p: string) => nonErrorResponses.some((r) => r.provider.toUpperCase() === p);

  const measuredEngines = Array.from(new Set(nonErrorResponses.map((r) => engineDisplayLabel(r.provider))));
  const scanRuns = input.scan?.runs ?? [];
  const failedRuns = scanRuns.filter((sr) => sr.status === 'FAILED' || sr.status === 'ERROR').length;
  const expectedEngines = Math.max(scanRuns.length, input.settings.enabledModels.length);
  let scanStatusStr = input.scan?.status ?? 'NOT_MEASURED';
  let scanStatusExplanation: string | null = null;

  if (!input.scan || (denom === 0 && failedResponses.length === 0)) {
    scanStatusStr = 'NOT_MEASURED';
    scanStatusExplanation = 'No completed AI Visibility scan recorded yet.';
  } else if (failedResponses.length > 0 || failedRuns > 0) {
    scanStatusStr = 'PARTIAL';
    scanStatusExplanation = `${denom} of ${denom + failedResponses.length} checks completed (${failedResponses.length} failed).`;
  } else if (scanRuns.length > 0 && scanRuns.length < expectedEngines) {
    scanStatusStr = 'PARTIAL';
    scanStatusExplanation = `${scanRuns.length} of ${expectedEngines} configured engines completed.`;
  } else {
    scanStatusStr = 'COMPLETE';
    scanStatusExplanation = null;
  }

  return {
    projectId: input.projectId,
    domain: ownHost,
    businessName: input.businessName,
    results: {
      scanId: input.scan?.id ?? null,
      scanDate: input.scan?.scanDate ?? null,
      scanStatus: scanStatusStr,
      scanStatusExplanation,
      measuredAnswers: denom,
      failedAnswers: failedResponses.length,
      measuredEngines,
      recommended: { count: recommendedCount, denominator: denom, ratePct: pct(recommendedCount, denom) },
      mentioned: { count: mentionedCount, denominator: denom, ratePct: pct(mentionedCount, denom) },
      cited: { count: citedCount, denominator: denom, ratePct: pct(citedCount, denom) },
      competitorsRecommended: {
        count: competitorsRecommendedCount,
        denominator: denom,
        ratePct: pct(competitorsRecommendedCount, denom),
      },
      ga4AiReferrals: {
        state: input.ga4.state,
        sessions: input.ga4.aiSessions,
        dateRange: input.ga4.dateRange,
        byEngine: input.ga4.byEngine,
        note: 'GA4 AI referral sessions measure actual user clicks from AI tools to your website; saved AI Visibility answers measure sampled test prompts.',
      },
      surfaces: {
        googleAiOverview: {
          state: 'NOT_MEASURED',
          note: 'Google AI Overviews are not captured by this pipeline; Gemini results come from the Gemini API.',
        },
        gemini: {
          state: hasProvider('GEMINI') ? 'API_SYNTHESIS_ONLY' : 'NOT_MEASURED',
          note: 'Saved Gemini API response — do not label as a live Google AI Overview.',
        },
        perplexity: { state: hasProvider('PERPLEXITY') ? 'MEASURED' : 'NOT_MEASURED' },
        chatgpt: { state: hasProvider('OPENAI') ? 'MEASURED' : 'NOT_MEASURED' },
        claude: { state: hasProvider('ANTHROPIC') ? 'MEASURED' : 'NOT_MEASURED' },
      },
    },
    scanSetup: {
      businessName: input.businessName,
      domain: ownHost,
      offerings: input.offerings,
      serviceAreas: input.serviceAreas,
      targetCountry: input.settings.targetCountry,
      targetCity: input.settings.targetCity,
      targetLanguages: input.settings.targetLanguages,
      enabledModels: input.settings.enabledModels,
      cityTargetingMissing: !input.settings.targetCity || input.settings.targetCity.trim().length === 0,
      editRoute: '/settings?tab=integrations',
    },
    coverage: {
      rows: coverageRows,
      productLocationMatrix,
    },
    opportunities: dedupedOpps,
    evidence,
    gapTasks: [...gapTaskMap.values()]
      .sort((a, b) => b.appearanceCount - a.appearanceCount)
      .slice(0, 15),
  };
}
