import {
  AnswerConstraints,
  ClaimEvidenceLink,
  DiagnosisAction,
  EvidenceRecord,
  InvestigationBundle,
  ParsedQuestion,
  QuestionCategory,
} from './diagnosis.types';

/** Plain-language severity labels aligned with `growthx-ai-seo/src/lib/plain-language.ts`. */
export const SEVERITY_PLAIN_LABELS: Record<string, string> = {
  CRITICAL: 'Urgent',
  HIGH: 'Important',
  MEDIUM: 'Moderate',
  LOW: 'Minor',
};

export const SEVERITY_RANK: Record<string, number> = {
  CRITICAL: 0,
  HIGH: 1,
  MEDIUM: 2,
  LOW: 3,
};

/** Plain-language titles for common audit issue types aligned with `plain-language.ts`. */
export const ISSUE_PLAIN_TITLES: Record<string, string> = {
  MULTIPLE_TITLE_TAGS: 'Conflicting Double Page Titles',
  DUPLICATE_TITLE: 'Duplicate Page Titles',
  MISSING_TITLE: 'Missing Google Search Title',
  SHORT_TITLE: 'Search Headline Too Short',
  LONG_TITLE: 'Review Search Title Width',
  MULTIPLE_META_DESCRIPTIONS: 'Conflicting Double Descriptions',
  DUPLICATE_META_DESCRIPTION: 'Duplicate Search Descriptions',
  MISSING_META_DESCRIPTION: 'Missing Search Preview Description',
  MISSING_H1: 'Missing Main Page Headline (H1)',
  MULTIPLE_H1: 'Multiple Competing Main Headlines',
  MISSING_CANONICAL: 'Duplicate URL Risk (No Preferred Link)',
  NO_CANONICAL: 'Duplicate URL Risk (No Preferred Link)',
  CONFLICTING_CANONICALS: 'Conflicting Preferred URL Tags',
  JS_RENDER_REQUIRED: 'Content changes after JavaScript runs',
  NOINDEX_DETECTED: 'Page Hidden From Google (Noindex)',
  SCHEMA_PRODUCT_OFFERS: 'Incomplete Product Offer Schema',
  THIN_CONTENT: 'Too Little Helpful Content',
  DUPLICATE_CONTENT: 'Identical Content Across Multiple URLs',
  BROKEN_PAGE_4XX: 'Broken Page (404 Not Found)',
  SERVER_ERROR_5XX: 'Server Error (Page Crashed)',
};

export function plainIssueTitle(issueType: string): string {
  return (
    ISSUE_PLAIN_TITLES[issueType] ??
    issueType
      .toLowerCase()
      .split('_')
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ')
  );
}

const STOP_WORDS = new Set([
  'about', 'across', 'after', 'against', 'also', 'answer', 'appear', 'appearing',
  'area', 'back', 'because', 'been', 'before', 'being', 'between', 'both', 'bring',
  'business', 'check', 'clicks', 'compare', 'compared', 'comparison', 'competitor',
  'competitors', 'console', 'content', 'conversion', 'conversions', 'create',
  'current', 'currently', 'data', 'date', 'days', 'difference', 'displayed',
  'distinguish', 'does', 'dont', 'each', 'else', 'events', 'exact', 'existing',
  'explain', 'fact', 'facts', 'find', 'findings', 'first', 'from', 'getting',
  'give', 'google', 'growth', 'have', 'help', 'holding', 'impressions', 'improve',
  'individual', 'instead', 'into', 'investigate', 'landing', 'last', 'latest',
  'leads', 'list', 'many', 'metric', 'metrics', 'missing', 'more', 'most', 'name',
  'need', 'new', 'only', 'page', 'pages', 'performance', 'please', 'priority',
  'product', 'products', 'purchases', 'question', 'rank', 'ranking', 'rankings',
  'read', 'recommendations', 'recorded', 'relevant', 'report', 'reports', 'right',
  'rival', 'rivals', 'search', 'searches', 'service', 'services', 'sessions',
  'should', 'show', 'shown', 'site', 'something', 'still', 'table', 'tell', 'than',
  'that', 'their', 'them', 'then', 'there', 'these', 'they', 'this', 'three',
  'traffic', 'unavailable', 'urls', 'using', 'versus', 'visibility', 'visitors',
  'visits', 'want', 'website', 'week', 'what', 'when', 'where', 'which', 'while',
  'with', 'workspace', 'your',
]);

const WORD_NUMBERS: Record<string, number> = {
  one: 1,
  single: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
};

function parseSmallCount(token: string | undefined): number | null {
  if (!token) return null;
  const t = token.toLowerCase().trim();
  if (/^\d+$/.test(t)) {
    const n = Number(t);
    return n >= 1 && n <= 20 ? n : null;
  }
  return WORD_NUMBERS[t] ?? null;
}

export function normalizeUrlPath(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '/';
  if (trimmed === '(not set)') return trimmed;
  let path = trimmed;
  try {
    if (/^https?:\/\//i.test(trimmed)) {
      path = new URL(trimmed).pathname || '/';
    }
  } catch {
    path = trimmed.replace(/^https?:\/\/[^/]+/i, '') || '/';
  }
  path = path.split(/[?#]/)[0] || '/';
  if (!path.startsWith('/')) path = `/${path}`;
  const normalized = path.length > 1 ? path.replace(/\/+$/, '') : path;
  return normalized.toLowerCase();
}

export function normalizeDomain(raw: string | null | undefined): string {
  if (!raw) return '';
  return String(raw)
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^sc-domain:/, '')
    .replace(/^www\./, '')
    .replace(/\/.*$/, '');
}

function detectRequestedIssueType(q: string): string | null {
  if (/more than one title|multiple title|double page title|double title|conflicting.*title/.test(q)) {
    return 'MULTIPLE_TITLE_TAGS';
  }
  if (/duplicate page title|duplicate title|identical title/.test(q)) {
    return 'DUPLICATE_TITLE';
  }
  if (/missing.*title/.test(q)) {
    return 'MISSING_TITLE';
  }
  if (/more than one (meta )?description|multiple (meta )?description|double (search )?description|conflicting.*description/.test(q)) {
    return 'MULTIPLE_META_DESCRIPTIONS';
  }
  if (/missing.*meta description/.test(q)) {
    return 'MISSING_META_DESCRIPTION';
  }
  if (/missing.*h1/.test(q)) {
    return 'MISSING_H1';
  }
  if (/missing.*canonical|no canonical/.test(q)) {
    return 'MISSING_CANONICAL';
  }
  if (/noindex/.test(q)) {
    return 'NOINDEX_DETECTED';
  }
  if (/javascript[- ]dependent|js[- ]render|js[- ]required|changes after javascript/.test(q)) {
    return 'JS_RENDER_REQUIRED';
  }
  if (/thin content/.test(q)) {
    return 'THIN_CONTENT';
  }
  if (/product offer|offer schema/.test(q)) {
    return 'SCHEMA_PRODUCT_OFFERS';
  }
  return null;
}

export function extractConstraints(question: string): AnswerConstraints {
  const q = question.toLowerCase();

  const numbersOnly = /\b(numbers only|only numbers|just the numbers)\b/.test(q);
  const noRecommendations =
    numbersOnly ||
    /\b(do not|don't|dont|no|without)\s+(give|include|add|list|show|provide)?\s*(any\s+)?(recommendations?|action\s+list|actions|fixes|next\s+steps|suggestions?)\b/.test(
      q,
    );

  let maxActions: number | null = null;
  if (noRecommendations) {
    maxActions = 0;
  } else {
    const actionMatch =
      q.match(
        /\b(?:give|pick|choose|return|list|show|recommend|only|just|top)\s+(?:me\s+|us\s+)?(one|single|two|three|four|five|six|\d+)\s+(?:top\s+|main\s+|single\s+)?(priorit(?:y|ies)|action(?:s)?|recommendation(?:s)?|fix(?:es)?|thing|step(?:s)?)\b/,
      ) ??
      q.match(/\b(one|single)\s+(?:clear\s+|main\s+)?priorit(?:y|ies)\b/);
    if (actionMatch) {
      maxActions = parseSmallCount(actionMatch[1]);
    }
  }

  let maxUrls: number | null = null;
  const urlMatch = q.match(
    /\b(?:name|list|give|show|share|include|provide)\s+(?:me\s+|us\s+)?(one|two|three|four|five|six|\d+)\s+(?:real\s+|example\s+|sample\s+|affected\s+)?(?:urls?|links?|pages?)\b/,
  );
  if (urlMatch) {
    maxUrls = parseSmallCount(urlMatch[1]);
  }

  const compareTwoPages =
    /\bcompare\s+these\s+two\s+pages\b|\bside[- ]by[- ]side\b|\bcompare\b.*\bvs\.?\b|\bcompare\b.*\bversus\b/.test(q);
  const requestedIssueType = detectRequestedIssueType(q);
  const asksForAuditDate = /\b(audit date|crawl date|when was .* (audited|crawled))\b/.test(q);
  const asksForDefinitions =
    /\b(difference between|explain the difference|define|definitions?)\b/.test(q) &&
    /\b(mention|mentions|citation|citations|cited|recommendation|recommendations)\b/.test(q);

  return {
    maxActions,
    noRecommendations,
    maxUrls,
    numbersOnly,
    compareTwoPages,
    requestedIssueType,
    asksForAuditDate,
    asksForDefinitions,
  };
}

export function parseQuestion(question: string, defaultRangeDays: 7 | 28 | 90 = 28): ParsedQuestion {
  const q = question.toLowerCase();
  const constraints = extractConstraints(question);

  // Detect explicit domains (ignore paths like /foo.html)
  const domainMatches = [
    ...q.matchAll(
      /\b([a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9-]+)*\.(?:co\.in|com|in|org|net|io|ai|dev|app|uk|us|ca|au))\b/gi,
    ),
  ];
  const targetDomainMentioned = domainMatches.length > 0 ? normalizeDomain(domainMatches[0][1]) : null;

  // Detect explicit URL paths like `/`, `/milk-delivery-panvel`, `https://site.com/foo`
  const mentionedPathsSet = new Set<string>();
  const backtickPaths = [...question.matchAll(/`(\/[^`\s]*)`/g)];
  for (const m of backtickPaths) {
    mentionedPathsSet.add(normalizeUrlPath(m[1]));
  }
  const fullUrls = [...question.matchAll(/https?:\/\/[^\s,;`'")]*/gi)];
  for (const m of fullUrls) {
    const cleaned = m[0].replace(/[.?]+$/, '');
    mentionedPathsSet.add(normalizeUrlPath(cleaned));
  }
  const barePaths = [...question.matchAll(/(?:^|[\s(`'"])(\/[a-z0-9][a-z0-9/_-]*)/gi)];
  for (const m of barePaths) {
    mentionedPathsSet.add(normalizeUrlPath(m[1]));
  }
  if (/(?:^|[\s(`'"])\/(?=[\s,.;:?`'")-]|$)/.test(question) || /\bhomepage\b|\bhome page\b/.test(q)) {
    mentionedPathsSet.add('/');
  }

  // Detect requested time range
  let rangeDays: 7 | 28 | 90 = defaultRangeDays;
  if (/\b(7|seven)\s*(d|day|days)\b|\blast week\b|\bpast week\b/.test(q)) {
    rangeDays = 7;
  } else if (/\b(90|ninety)\s*(d|day|days)\b|\b3\s*months?\b|\blast quarter\b/.test(q)) {
    rangeDays = 90;
  } else if (/\b(28|30)\s*(d|day|days)\b|\blast month\b|\bpast month\b/.test(q)) {
    rangeDays = 28;
  }

  const categories = new Set<QuestionCategory>();
  if (
    /\b(how many|report\s+(the\s+)?(search console|gsc|ga4)|exact|only these facts|what are (my|the) (exact )?(clicks|impressions|sessions|key events))\b/.test(
      q,
    ) &&
    /\b(clicks|impressions|sessions|key events)\b/.test(q)
  ) {
    categories.add('exact_metrics');
  }
  if (
    constraints.requestedIssueType &&
    /\b(how many|count|affected pages|occurrences|findings|audit|severity|name .* urls?)\b/.test(q)
  ) {
    categories.add('audit_issue_lookup');
  }
  if (constraints.asksForDefinitions && /\bai\b/.test(q)) {
    categories.add('ai_metrics_lookup');
  }
  if (
    /impression|click|ctr|rank|ranking|position|snippet|keyword|query|queries|gsc|search console|appearing on google|not on google|indexed|index status|invisible|visibility on google|serp|appear for /.test(
      q,
    )
  ) {
    categories.add('search_visibility');
  }
  if (
    /contact|lead|leads|enquir|conversion|conversions|key event|key events|bounce|form|call|checkout|order|purchase|purchases|no leads|visit.*but|landing page.*(visit|no|zero|without)/.test(
      q,
    )
  ) {
    categories.add('conversion');
  }
  if (
    /competitor|competitors|rival|rivals|beating|ahead|outrank|country\s*-?\s*delight|appear instead of us|getting chosen|\bvs\.?\b|\bversus\b|compare.*(page|site|us|against)|side[- ]by[- ]side/.test(
      q,
    )
  ) {
    categories.add('competitor');
  }
  if (/\bai\b|chatgpt|perplexity|gemini|claude|llm|citation|cited|mention/.test(q)) {
    categories.add('ai_visibility');
  }
  if (
    /backlink|backlinks|referring domain|domain authority|domain rank|\bda\b|\bdr\b|inbound link|link profile|link gap|outreach|disavow|off-page|offpage/.test(
      q,
    )
  ) {
    categories.add('backlinks');
  }
  if (
    /google maps|maps listing|local seo|local pack|\bgbp\b|google business profile|business profile|near me|google review|reviews|star rating|director(y|ies)|geo grid|rank map/.test(
      q,
    )
  ) {
    categories.add('local_seo');
  }
  if (/action plan|staged fix|staged plan|saved plan|fix engine|proposed fix|backlog|roadmap/.test(q)) {
    categories.add('action_plan');
  }
  if (
    /website audit|crawl|crawled|indexab|noindex|canonical|schema|structured data|duplicate title|duplicate meta|multiple title|more than one title|double page title|h1|word count|broken link|404|redirect|js-dependent|javascript|technical (issue|seo|audit|health)|page inventory|missing (a )?(product |service |location )?page|do (i|we) have a .*page/.test(
      q,
    )
  ) {
    categories.add('website_audit');
  }
  if (/drop|dropped|fell|decline|declining|changed|this month|last month|worse|lost traffic/.test(q)) {
    categories.add('change_investigation');
  }
  if (
    /service|focus|invest|opportunity|opportunities|grow|growth|holding.*back|which page|wasting traffic|fix first|health|issue|create a new .* page|improve the existing|first fix something/.test(
      q,
    )
  ) {
    categories.add('business_opportunity');
  }

  const explicitBroadPhrase =
    /holding.*back|overall|broad|whole business|across search.*traffic|across all|what should i fix first/.test(q);
  const nonLookupCount = [...categories].filter(
    (c) => !['exact_metrics', 'audit_issue_lookup', 'ai_metrics_lookup'].includes(c),
  ).length;
  const isBroadDiagnosis = explicitBroadPhrase || nonLookupCount >= 3;

  let primary: QuestionCategory = 'general';
  if (categories.has('exact_metrics') && !explicitBroadPhrase) {
    primary = 'exact_metrics';
  } else if (categories.has('audit_issue_lookup') && !explicitBroadPhrase) {
    primary = 'audit_issue_lookup';
  } else if (categories.has('ai_metrics_lookup') && !explicitBroadPhrase) {
    primary = 'ai_metrics_lookup';
  } else if (isBroadDiagnosis) {
    primary = 'business_opportunity';
  } else if (categories.has('backlinks') && !categories.has('competitor')) {
    primary = 'backlinks';
  } else if (categories.has('local_seo')) {
    primary = 'local_seo';
  } else if (categories.has('action_plan')) {
    primary = 'action_plan';
  } else if (categories.has('competitor')) {
    primary = 'competitor';
  } else if (categories.has('conversion') && !categories.has('search_visibility')) {
    primary = 'conversion';
  } else if (categories.has('search_visibility')) {
    primary = 'search_visibility';
  } else if (categories.has('ai_visibility')) {
    primary = 'ai_visibility';
  } else if (categories.has('website_audit')) {
    primary = 'website_audit';
  } else if (categories.has('change_investigation')) {
    primary = 'change_investigation';
  } else if (categories.has('business_opportunity')) {
    primary = 'business_opportunity';
  }

  const keywords = q
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/[\s-]+/)
    .filter((w) => w.length > 2 && !STOP_WORDS.has(w) && !/^\d+$/.test(w));

  return {
    category: primary,
    categories: categories.size > 0 ? [...categories] : ['general'],
    targetDomainMentioned,
    keywords: [...new Set(keywords)].slice(0, 12),
    mentionedPaths: [...mentionedPathsSet],
    rangeDays,
    isBroadDiagnosis,
    constraints,
    rawQuestion: question,
  };
}

export interface ModelDiagnosisPayload {
  directAnswer: string;
  measured: string[];
  likelyExplanations: string[];
  needsVerification: string[];
  actions: DiagnosisAction[];
}

const SOURCE_TEXT_PATTERNS: Record<string, RegExp> = {
  GSC: /(google\s+search\s+console|search\s+console|\bgsc\b)/i,
  GA4: /(google\s+analytics(?:\s*4)?|\bga4\b)/i,
  WEBSITE_AUDIT: /(website\s+audit|\bcrawl\b|\baudit\b)/i,
  COMPETITOR: /(competitor\s+intelligence|\bcompetitors?\b)/i,
  AI_VISIBILITY: /(ai\s+visibility)/i,
  BACKLINKS: /(backlink\s+intelligence|\bbacklinks?\b)/i,
  LOCAL_SEO: /(local\s*&?\s*maps|google\s+business\s+profile|google\s+maps|\bgbp\b)/i,
  ACTION_PLAN: /(action\s+plan)/i,
};

/** Env var names, API key identifiers, and internal Prisma model names must never appear in customer-facing text. */
const INTERNAL_LEAK_RE =
  /\b([A-Z]{2,}_(?:API_KEY|SECRET|TOKEN|PASSWORD|KEY)|DATABASE_URL|DIRECT_URL|REDIS_URL|GOOGLE_PLACES_API_KEY|PAGESPEED_API_KEY|TAVILY_API_KEY|GEMINI_API_KEY|OPENAI_API_KEY|ANTHROPIC_API_KEY|SARVAM_API_KEY|OPENROUTER_API_KEY|ENCRYPTION_KEY|JWT_SECRET|INTEGRATION_TOKEN_KEY|GscDailyMetric|Ga4ReportSnapshot|AiVisibilityResponseAnalysis|AiVisibilityBrandMention|AiVisibilityCitation|BacklinkDomainSnapshot|PlacesListingSnapshot|GbpLocationProfile|UrlIndexInspection|CrawlJob)\b/;

export function sanitizeCustomerText(raw: string): string {
  return String(raw || '')
    .replace(/\bGOOGLE_PLACES_API_KEY\b/g, 'Google Maps API configuration')
    .replace(/\b[A-Z]{2,}_(?:API_KEY|SECRET|TOKEN|PASSWORD)\b/g, 'server integration configuration')
    .replace(/\b(DATABASE_URL|DIRECT_URL|REDIS_URL|ENCRYPTION_KEY|JWT_SECRET|INTEGRATION_TOKEN_KEY)\b/g, 'internal configuration');
}

function collectAllowedNumbers(bundle: InvestigationBundle): Set<string> {
  const nums = new Set<string>(['0', '1', '2', '3', '7', '10', '20', '28', '30', '90', '100', '200', '304', '403', '404', '500']);
  const add = (n: number | null | undefined) => {
    if (typeof n !== 'number' || !Number.isFinite(n)) return;
    nums.add(String(n));
    nums.add(String(Math.round(n)));
    nums.add(String(Math.round(n * 10) / 10));
    nums.add(n.toLocaleString('en-US'));
    nums.add(Math.round(n).toLocaleString('en-US'));
  };

  if (bundle.gsc?.summary) {
    add(bundle.gsc.summary.clicks);
    add(bundle.gsc.summary.impressions);
    add(bundle.gsc.summary.ctrPct);
    add(bundle.gsc.summary.position);
    add(bundle.gsc.summary.priorClicks);
    add(bundle.gsc.summary.priorImpressions);
  }
  for (const p of [...(bundle.gsc?.topPages ?? []), ...(bundle.gsc?.matchedPages ?? [])]) {
    add(p.clicks);
    add(p.impressions);
    add(p.ctrPct);
    add(p.position);
    if ('queries' in p && Array.isArray(p.queries)) {
      const qClickSum = p.queries.reduce((s, q) => s + q.clicks, 0);
      add(qClickSum);
      add(Math.max(0, p.clicks - qClickSum));
      const qImprSum = p.queries.reduce((s, q) => s + q.impressions, 0);
      add(qImprSum);
      add(Math.max(0, p.impressions - qImprSum));
      for (const q of p.queries) {
        add(q.clicks);
        add(q.impressions);
        add(q.ctrPct);
        add(q.position);
      }
    }
  }
  for (const q of [...(bundle.gsc?.topQueries ?? []), ...(bundle.gsc?.matchedQueries ?? []), ...(bundle.gsc?.strikingQueries ?? [])]) {
    add(q.clicks);
    add(q.impressions);
    add(q.position);
  }
  for (const s of bundle.gsc?.serpSnapshots ?? []) {
    add(s.ownPosition);
    for (const v of Object.values(s.competitorPositions ?? {})) add(v?.position);
  }
  if (bundle.ga4?.totals) {
    add(bundle.ga4.totals.sessions);
    add(bundle.ga4.totals.activeUsers);
    add(bundle.ga4.totals.engagementRatePct);
    add(bundle.ga4.totals.views);
    add(bundle.ga4.totals.keyEvents);
  }
  const ga4Lps = bundle.ga4?.landingPages ?? [];
  for (const lp of ga4Lps) {
    add(lp.sessions);
    add(lp.engagementRatePct);
    add(lp.keyEvents);
  }
  add(ga4Lps.filter((l) => l.sessions > 0 && (l.keyEvents === 0 || l.keyEvents === null)).length);
  for (const c of bundle.ga4?.channels ?? []) {
    add(c.sessions);
    add(c.users);
    add(c.keyEvents);
  }
  if (bundle.audit) {
    add(bundle.audit.healthScore);
    add(bundle.audit.pagesCrawled);
    add(bundle.audit.pagesDiscovered);
    add(bundle.audit.readablePages);
    add(bundle.audit.notModifiedPages);
    add(bundle.audit.redirectPages);
    add(bundle.audit.errorOrBlockedPages);
    add(bundle.audit.totalOpenIssueOccurrences);
    add(bundle.audit.totalOpenIssueTypes);
    add(bundle.audit.inventory?.length);
    for (const v of Object.values(bundle.audit.pageTypeCounts ?? {})) add(v);
    for (const g of bundle.audit.issueGroups ?? []) {
      add(g.occurrenceCount);
      add(g.uniqueAffectedPageCount);
      for (const v of Object.values(g.severityBreakdown ?? {})) add(v);
    }
    for (const p of bundle.audit.matchedOwnPages ?? []) {
      add(p.wordCount);
      add(p.statusCode);
    }
  }
  for (const c of bundle.competitors?.competitors ?? []) {
    add(c.healthScore);
    add(c.pagesCrawled);
    add(c.pagesDiscovered);
    add(Math.max(0, c.pagesDiscovered - c.pagesCrawled));
    add(c.readablePages);
    add(c.blockedOrErrorPages);
    for (const v of Object.values(c.pageTypeCounts ?? {})) add(v);
    for (const p of c.matchedPages ?? []) {
      add(p.wordCount);
      add(p.statusCode);
    }
  }
  if (bundle.aiVisibility) {
    const ai = bundle.aiVisibility;
    add(ai.measuredResponses);
    add(ai.brandMentions);
    add(ai.brandMentionRatePct);
    add(ai.domainCitedResponses);
    add(ai.domainCitationRatePct);
    add(ai.totalOwnCitationLinks);
    add(ai.explicitRecommendations);
    add(ai.recommendationRatePct);
    add(ai.shortlisted);
    add(ai.finalChoice);
    add(ai.visibilityScore);
    for (const p of ai.byProvider ?? []) {
      add(p.measuredResponses);
      add(p.brandMentions);
      add(p.domainCitedResponses);
      add(p.totalOwnCitationLinks);
      add(p.explicitRecommendations);
    }
    for (const b of ai.brandMentionsByEntity ?? []) {
      add(b.mentions);
      add(b.recommended);
    }
    for (const d of ai.topCitedDomains ?? []) {
      add(d.totalLinks);
      add(d.citedResponses);
    }
    for (const u of ai.citedOwnUrls ?? []) add(u.count);
  }
  if (bundle.backlinks) {
    const bl = bundle.backlinks;
    add(bl.verifiedBacklinksCount);
    add(bl.unverifiedBacklinksCount);
    for (const s of [bl.ownSnapshot, ...bl.competitorSnapshots].filter(Boolean)) {
      add(s!.rank);
      add(s!.backlinks);
      add(s!.referringDomains);
      add(s!.dofollow);
      add(s!.nofollow);
      add(s!.spamScore);
    }
  }
  if (bundle.actionPlan) {
    add(bundle.actionPlan.openCount);
    add(bundle.actionPlan.executedCount);
  }
  for (const ev of bundle.evidence ?? []) {
    if (typeof ev.metric_value === 'number') add(ev.metric_value);
  }
  return nums;
}

export function validateAnswerAgainstBundle(
  payload: ModelDiagnosisPayload,
  bundle: InvestigationBundle,
  parsed: ParsedQuestion,
): string[] {
  const issues: string[] = [];
  const rawCombined = [
    payload.directAnswer,
    ...(payload.measured ?? []),
    ...(payload.likelyExplanations ?? []),
    ...(payload.needsVerification ?? []),
    ...(payload.actions ?? []).map((a) => `${a.title} ${a.target} ${a.reason} ${a.metricToMonitor}`),
  ].join('\n');
  const fullText = rawCombined.toLowerCase();

  // 0. Internal configuration names / API keys / raw Prisma model names must never leak
  const leakMatch = rawCombined.match(INTERNAL_LEAK_RE);
  if (leakMatch) {
    issues.push(`Answer leaked internal identifier "${leakMatch[0]}"; remove internal config names and API keys.`);
  }

  // 0b. Enforce user-requested answer shape constraints
  const c = parsed.constraints;
  if (c.noRecommendations && (payload.actions ?? []).length > 0) {
    issues.push('User asked for no recommendations, but the draft included recommended actions.');
  }
  if (c.noRecommendations && /\b(recommended actions|top priority|you should fix|next step:)\b/.test(payload.directAnswer.toLowerCase())) {
    issues.push('User asked for no recommendations, but directAnswer gave recommendations.');
  }
  if (!c.noRecommendations && c.maxActions !== null && (payload.actions ?? []).length > c.maxActions) {
    issues.push(`User asked for at most ${c.maxActions} action(s), but the draft returned ${payload.actions.length}.`);
  }

  // 1. Must never claim GSC is disconnected/missing when connected
  if (bundle.gsc.connected) {
    if (
      /(google\s+search\s+console|search\s+console|\bgsc\b)[^.\n]{0,60}(not\s+connected|disconnected|missing\s+integration|lack\s+integration|no\s+integration|not\s+integrated|unconnected)/.test(
        fullText,
      ) ||
      /(lack|missing|no)\s+(an?\s+)?(integration\s+with\s+)?(google\s+search\s+console|search\s+console|\bgsc\b)/.test(
        fullText,
      )
    ) {
      issues.push('Model falsely claimed Google Search Console is not connected.');
    }
    if (
      bundle.gsc.hasData &&
      /(search\s+console|\bgsc\b|clicks\s+and\s+impressions|search\s+console\s+clicks)[^.\n]{0,40}\b(unavailable|cannot\s+retrieve|preventing\s+the\s+retrieval)\b/.test(
        fullText,
      )
    ) {
      issues.push('Model falsely claimed Search Console data is unavailable when metrics are present.');
    }
  }

  // 2. Must never claim GA4 or traffic is disconnected/unavailable when connected with data
  if (bundle.ga4.connected) {
    if (
      /(google\s+analytics(?:\s*4)?|\bga4\b)[^.\n]{0,60}(not\s+connected|disconnected|missing\s+integration|lack\s+integration|no\s+integration|not\s+integrated|unconnected)/.test(
        fullText,
      ) ||
      /(lack|missing|no)\s+(an?\s+)?(integration\s+with\s+)?(google\s+analytics(?:\s*4)?|\bga4\b)/.test(fullText)
    ) {
      issues.push('Model falsely claimed Google Analytics 4 is not connected.');
    }
    if (
      bundle.ga4.hasData &&
      /(ga4\s+sessions|ga4\s+traffic|traffic\s+data|landing[- ]page\s+sessions|analytics\s+data)[^.\n]{0,40}\b(unavailable|not\s+available|missing)\b/.test(
        fullText,
      )
    ) {
      issues.push('Model falsely claimed GA4 traffic data is unavailable when sessions are present.');
    }
  }

  // 3. Must report retrieval failures as errors, never as "no data" or "not connected"
  for (const st of bundle.sourceStatuses ?? []) {
    if (st.state !== 'ERROR') continue;
    const pat = SOURCE_TEXT_PATTERNS[st.source];
    if (!pat || !pat.test(fullText)) continue;
    const mentionsFailure =
      /(error|failed|failure|timeout|could\s+not\s+(read|load|fetch|retrieve)|unable\s+to\s+(read|load|fetch|retrieve)|retrieval\s+fail)/i.test(
        fullText,
      );
    const saysEmptyOrDisconnected = new RegExp(
      `${pat.source}[^.\\n]{0,50}(has\\s+no\\s+data|recorded\\s+zero|not\\s+connected|disconnected)`,
      'i',
    ).test(fullText);
    if (saysEmptyOrDisconnected && !mentionsFailure) {
      issues.push(
        `Module ${st.source} returned a retrieval ERROR; report the failure instead of saying no data or disconnected.`,
      );
    }
  }

  // 4. Must never invent a severity split absent from the audit issue group
  const severitySplitMatches = [
    ...rawCombined.matchAll(/\b(\d+)\s+(CRITICAL|HIGH|MEDIUM|LOW|Urgent|Important|Moderate|Minor)\b(?!\s+(?:priority|priorities|effort|impact))/gi),
  ];
  if (severitySplitMatches.length > 0 && (bundle.audit?.issueGroups?.length ?? 0) > 0) {
    const allowedSeverityPairs = new Set<string>();
    for (const g of bundle.audit.issueGroups) {
      allowedSeverityPairs.add(`${g.occurrenceCount}:${g.highestSeverity}`);
      allowedSeverityPairs.add(`${g.occurrenceCount}:${g.priorityLabel.toUpperCase()}`);
      for (const [sev, cnt] of Object.entries(g.severityBreakdown ?? {})) {
        allowedSeverityPairs.add(`${cnt}:${sev.toUpperCase()}`);
        const lbl = SEVERITY_PLAIN_LABELS[sev.toUpperCase()];
        if (lbl) allowedSeverityPairs.add(`${cnt}:${lbl.toUpperCase()}`);
      }
    }
    for (const m of severitySplitMatches) {
      const cnt = Number(m[1]);
      if (cnt === 0) continue;
      const key = `${cnt}:${m[2].toUpperCase()}`;
      if (!allowedSeverityPairs.has(key)) {
        issues.push(`Severity count "${m[0]}" does not match any stored audit issue breakdown.`);
      }
    }
  }

  // 5. Must never call a page invisible/not appearing if GSC records clicks or impressions for it
  const visibleMatchedPages = bundle.gsc.matchedPages.filter((p) => p.clicks > 0 || p.impressions > 0);
  if (visibleMatchedPages.length > 0) {
    if (
      /(is\s+completely\s+invisible|is\s+invisible\s+on\s+google|has\s+no\s+google\s+visibility|has\s+zero\s+visibility|is\s+not\s+appearing\s+on\s+google\s+at\s+all|does\s+not\s+appear\s+on\s+google)/.test(
        payload.directAnswer.toLowerCase(),
      )
    ) {
      issues.push('Model called a page with recorded GSC clicks/impressions invisible.');
    }
    const topVisible = visibleMatchedPages[0];
    if (
      parsed.category === 'search_visibility' &&
      !fullText.includes(String(topVisible.clicks)) &&
      !fullText.includes(String(topVisible.impressions))
    ) {
      issues.push(
        `Search visibility answer omitted recorded GSC metrics for ${topVisible.path} (${topVisible.clicks} clicks, ${topVisible.impressions} impressions).`,
      );
    }
  }

  // 6. Must not claim conversion tracking is definitely not configured based only on 0 displayed key events
  if (bundle.ga4.keyEventsConfigState === 'ZERO_OR_UNCONFIGURED_UNKNOWN') {
    if (
      /(conversion\s+tracking\s+is\s+not\s+configured|key\s+events\s+are\s+not\s+configured|no\s+key\s+events\s+are\s+configured)/.test(
        fullText,
      ) &&
      !/(cannot|unable|does\s+not\s+prove|does\s+not\s+establish|either|unknown|or\s+zero|or\s+none|not\s+yet\s+distinguish|whether|unverified)/.test(
        fullText,
      )
    ) {
      issues.push(
        'Model stated conversion tracking is unconfigured without noting that 0 cannot distinguish unconfigured from zero events.',
      );
    }
  }

  // 7. Must not assert domain authority / backlink superiority without measured backlink evidence
  const bl = bundle.backlinks;
  const hasAnyBacklinkData = Boolean(
    bl && (bl.ownSnapshot || bl.competitorSnapshots.length > 0 || bl.verifiedBacklinksCount > 0),
  );
  if (!hasAnyBacklinkData) {
    const claimsAuthority =
      /(stronger\s+domain\s+authority|higher\s+domain\s+authority|weaker\s+domain\s+authority|low\s+domain\s+authority|higher\s+da\b|more\s+backlinks|stronger\s+backlink\s+profile|greater\s+domain\s+authority|lacks?\s+backlinks?|lack\s+of\s+authority)/.test(
        fullText,
      );
    const hedgesMissing =
      /(no\s+backlink|not\s+measured|cannot\s+(confirm|verify|measure)\s+(domain\s+)?authority|without\s+(measured\s+)?(backlink|link)\s+(data|evidence))/.test(
        fullText,
      );
    if (claimsAuthority && !hedgesMissing) {
      issues.push('Model claimed a domain authority or backlink difference without measured backlink evidence.');
    }
  }

  // 8. Must not assert competitor app presence / advantage or content depth as a proven ranking cause
  if (
    /(ranks?\s+higher\s+because\s+(it\s+has\s+a\s+)?(mobile\s+)?app|because\s+of\s+(its|their)\s+(mobile\s+)?app|app\s+advantage\s+causes|more\s+words\s+(will|causes?)\s+.*rank)/.test(
      fullText,
    )
  ) {
    issues.push('Model asserted app presence or word count as a proven ranking cause without supporting measurement.');
  }

  // 8b. Must not claim direct URL/domain citations when domainCitedResponses is 0
  if (
    bundle.aiVisibility &&
    bundle.aiVisibility.measuredResponses > 0 &&
    bundle.aiVisibility.domainCitedResponses === 0 &&
    /\b([1-9]\d*)\s+(direct\s+)?(url|domain|link)\s+citations?\b/i.test(fullText)
  ) {
    issues.push('Model claimed direct domain/URL citations when the scan recorded 0 own-domain citations.');
  }

  // 9. Must not treat crawled pages as confirmed indexed pages
  if (
    /(confirmed\s+indexed\s+because|indexed\s+because\s+it\s+was\s+crawled|all\s+\d+\s+crawled\s+pages\s+are\s+indexed)/.test(
      fullText,
    )
  ) {
    issues.push('Model equated crawled pages with indexed pages.');
  }

  // 10. Must not claim an existing 2xx or 304 product/topic page is missing
  const ownLive = (bundle.audit?.matchedOwnPages ?? []).filter(
    (p) => (p.statusCode >= 200 && p.statusCode < 300) || p.statusCode === 304,
  );
  if (ownLive.length > 0 && parsed.keywords.length > 0) {
    for (const kw of parsed.keywords) {
      if (kw.length < 3) continue;
      const matchingOwn = ownLive.find(
        (p) => p.path.toLowerCase().includes(kw) || (p.title || '').toLowerCase().includes(kw),
      );
      if (!matchingOwn) continue;
      const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const claimsMissing = new RegExp(
        `(do\\s+not\\s+have|don't\\s+have|lack|lacks|missing|there\\s+is\\s+no|you\\s+have\\s+no)\\s+(a\\s+|an\\s+|any\\s+)?([a-z0-9-]+\\s+){0,2}${escaped}\\s+(milk\\s+)?(product\\s+|service\\s+|landing\\s+|delivery\\s+)?page`,
        'i',
      ).test(fullText);
      if (claimsMissing) {
        issues.push(
          `Model claimed a "${kw}" page is missing, but own-site crawl already contains ${matchingOwn.url} (HTTP ${matchingOwn.statusCode}).`,
        );
      }
    }
  }

  // 11. Check significant numeric metric claims against bundle numbers (prevents fabricated metrics)
  if (parsed.category !== 'exact_metrics' && parsed.category !== 'audit_issue_lookup' && parsed.category !== 'ai_metrics_lookup') {
    const allowedNums = collectAllowedNumbers(bundle);
    const metricNumRe =
      /\b(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s+(clicks?|impressions?|sessions?|referring\s+domains?|backlinks?|occurrences?)\b/gi;
    let m: RegExpExecArray | null;
    while ((m = metricNumRe.exec(rawCombined)) !== null) {
      const token = m[1].replace(/,/g, '');
      const numVal = Number(token);
      if (!Number.isFinite(numVal)) continue;
      // Ignore tiny counts 0..3 or years
      if (numVal <= 3 || (numVal >= 2020 && numVal <= 2035)) continue;
      if (!allowedNums.has(token) && !allowedNums.has(m[1]) && !allowedNums.has(String(Math.round(numVal)))) {
        issues.push(`Unverified metric "${m[0]}" does not match any retrieved workspace source record.`);
      }
    }
  }

  // 12. On pure conversion/landing-page questions, ensure we didn't drop into an audit-only answer
  if (parsed.category === 'conversion' && bundle.ga4.landingPages.length > 0) {
    const hasAnyLandingPage = bundle.ga4.landingPages
      .slice(0, 5)
      .some((lp) => fullText.includes(lp.page.toLowerCase()));
    if (!hasAnyLandingPage) {
      issues.push('Conversion answer omitted actual GA4 landing pages.');
    }
    if (
      bundle.ga4.keyEventsConfigState === 'ZERO_OR_UNCONFIGURED_UNKNOWN' &&
      !/(configur|unconfigur|cannot\s+(distinguish|verify|establish|confirm|tell)|does\s+not\s+(prove|establish|confirm)|whether|unverified)/.test(
        fullText,
      )
    ) {
      issues.push(
        'Conversion answer must explain that 0 displayed key events does not establish whether conversion events are configured or zero events occurred.',
      );
    }
    if (/(multiple\s+title\s+tag|multiple\s+meta\s+description|duplicate\s+meta\s+tag|schema\s+fragmentation)/.test(fullText)) {
      issues.push('Conversion answer switched into unrelated technical SEO audit issues.');
    }
  }

  // 13. Reject wrong-format old prompt leakage
  if (/###\s*📊|###\s*🔎|limited to technical seo audit findings/.test(fullText)) {
    issues.push('Model returned legacy audit-only boilerplate.');
  }

  return [...new Set(issues)];
}

export function buildClaimEvidenceMap(
  payload: ModelDiagnosisPayload,
  bundle: InvestigationBundle,
): ClaimEvidenceLink[] {
  const map: ClaimEvidenceLink[] = [];
  const evidence = bundle.evidence ?? [];
  const defaultDate = bundle.gsc.dateRange || bundle.ga4.dateRange || `last ${bundle.rangeDays} days`;

  const matchEvidenceIds = (text: string): { ids: string[]; scope: string; date: string } => {
    const lower = text.toLowerCase();
    const matched: EvidenceRecord[] = [];
    for (const ev of evidence) {
      const entityHit = ev.entity_id.length >= 3 && lower.includes(ev.entity_id.toLowerCase());
      const pathHit = ev.url && lower.includes(normalizeUrlPath(ev.url).toLowerCase()) && normalizeUrlPath(ev.url) !== '/';
      const valHit =
        typeof ev.metric_value === 'number' &&
        ev.metric_value > 3 &&
        (lower.includes(String(ev.metric_value)) || lower.includes(ev.metric_value.toLocaleString('en-US')));
      if (entityHit || pathHit || valHit) {
        matched.push(ev);
      }
    }
    const top = matched.slice(0, 5);
    return {
      ids: top.map((e) => e.source_record_id),
      scope: top[0]?.metric_scope ?? 'workspace',
      date: top[0]?.date_range ?? defaultDate,
    };
  };

  if (payload.directAnswer) {
    const m = matchEvidenceIds(payload.directAnswer);
    map.push({
      claim: payload.directAnswer.slice(0, 260),
      source_record_ids: m.ids,
      scope: m.scope,
      date: m.date,
      kind: m.ids.length > 0 ? 'measured' : 'inferred',
      validation: m.ids.length > 0 ? 'verified' : 'unverified_hypothesis',
    });
  }
  for (const line of (payload.measured ?? []).slice(0, 12)) {
    const m = matchEvidenceIds(line);
    map.push({
      claim: line.slice(0, 260),
      source_record_ids: m.ids,
      scope: m.scope,
      date: m.date,
      kind: 'measured',
      validation: m.ids.length > 0 ? 'verified' : 'unverified_hypothesis',
    });
  }
  for (const line of (payload.likelyExplanations ?? []).slice(0, 6)) {
    const m = matchEvidenceIds(line);
    map.push({
      claim: line.slice(0, 260),
      source_record_ids: m.ids,
      scope: m.scope,
      date: m.date,
      kind: 'inferred',
      validation: 'unverified_hypothesis',
    });
  }
  return map;
}

export function buildDeterministicDiagnosis(
  bundle: InvestigationBundle,
  parsed: ParsedQuestion,
): ModelDiagnosisPayload {
  const rangeLabel = `last ${bundle.rangeDays} days`;
  const gscRange = bundle.gsc.dateRange || rangeLabel;
  const ga4Range = bundle.ga4.dateRange || rangeLabel;
  const c = parsed.constraints;
  const measured: string[] = [];
  const likelyExplanations: string[] = [];
  const needsVerification: string[] = [];
  const actions: DiagnosisAction[] = [];

  // 1. Audit issue lookup (e.g. Regression Test 1 — duplicate title tags)
  if (parsed.category === 'audit_issue_lookup') {
    if (bundle.audit.status.state === 'ERROR') {
      return {
        directAnswer: `Website Audit retrieval failed (${bundle.audit.status.note || 'read error'}) for ${bundle.domain}. This is a retrieval failure, not proof that the issue is absent.`,
        measured: [],
        likelyExplanations: [],
        needsVerification: [`Website Audit retrieval failure: ${bundle.audit.status.note || 'unknown error'}.`],
        actions: [],
      };
    }
    const auditDate = bundle.audit.finishedAt ? bundle.audit.finishedAt.slice(0, 10) : 'unknown date';
    const reqType = c.requestedIssueType;
    const group =
      bundle.audit.matchedIssueGroup ??
      (reqType ? bundle.audit.issueGroups.find((g) => g.issueType === reqType) ?? null : null);

    if (!bundle.audit.crawlId) {
      return {
        directAnswer: `No completed Website Audit crawl is stored for ${bundle.domain} yet, so issue counts cannot be reported.`,
        measured: [],
        likelyExplanations: [],
        needsVerification: ['Run a Website Audit crawl first.'],
        actions: [],
      };
    }
    if (!group) {
      const label = reqType ? plainIssueTitle(reqType) : 'that issue type';
      return {
        directAnswer: `In the latest completed Website Audit (${auditDate}), there are 0 open occurrences of "${label}" across 0 affected pages (${bundle.audit.pagesCrawled} pages crawled).`,
        measured: [`Audit date: ${auditDate} (${bundle.audit.pagesCrawled}/${bundle.audit.pagesDiscovered} pages crawled).`],
        likelyExplanations: [],
        needsVerification: [],
        actions: [],
      };
    }

    const sevEntries = Object.entries(group.severityBreakdown ?? {}).filter(([, cnt]) => cnt > 0);
    const hasMultiSeverity = sevEntries.length > 1;
    const sevBreakdownText = sevEntries
      .sort((a, b) => (SEVERITY_RANK[a[0]] ?? 9) - (SEVERITY_RANK[b[0]] ?? 9))
      .map(([sev, cnt]) => `${cnt} ${SEVERITY_PLAIN_LABELS[sev] || sev} (${sev})`)
      .join(' and ');

    const urlLimit = c.maxUrls ?? 3;
    const listedUrls = group.affectedUrls.slice(0, urlLimit);

    const severitySentence = hasMultiSeverity
      ? `Website Audit groups this issue under priority ${group.priorityLabel} (highest severity: ${group.highestSeverity}); the ${group.occurrenceCount} underlying stored issue rows record ${sevBreakdownText}.`
      : `Stored severity: ${group.priorityLabel} (${group.highestSeverity}).`;

    measured.push(
      `Issue type: ${group.displayTitle} (${group.issueType}) — 1 issue type in the ${auditDate} audit (source: Website Audit, /website).`,
    );
    measured.push(`Unique affected pages: ${group.uniqueAffectedPageCount}.`);
    measured.push(`Individual open findings (occurrences): ${group.occurrenceCount}.`);
    measured.push(severitySentence);
    if (listedUrls.length > 0) {
      measured.push(`Example affected URLs (${listedUrls.length} of ${group.uniqueAffectedPageCount}): ${listedUrls.join(', ')}`);
    }
    if (hasMultiSeverity) {
      needsVerification.push(
        `Note on UI vs. stored rows: the grouped Website Audit view displays only the highest priority badge (${group.priorityLabel}), while individual per-page issue records carry ${sevBreakdownText}.`,
      );
    }

    return {
      directAnswer: `In the latest Website Audit completed on ${auditDate}, "${group.displayTitle}" affects ${group.uniqueAffectedPageCount} unique pages with ${group.occurrenceCount} individual open findings (occurrences). ${severitySentence}`,
      measured,
      likelyExplanations: [],
      needsVerification,
      actions: [],
    };
  }

  // 2. AI Visibility metric definitions & breakdown (e.g. Regression Test 3)
  if (parsed.category === 'ai_metrics_lookup') {
    const ai = bundle.aiVisibility;
    if (ai.status.state === 'ERROR') {
      return {
        directAnswer: `AI Visibility retrieval failed (${ai.status.note || 'read error'}) for ${bundle.domain}. This is a retrieval failure, not zero visibility.`,
        measured: [],
        likelyExplanations: [],
        needsVerification: [`AI Visibility retrieval failure: ${ai.status.note || 'unknown error'}.`],
        actions: [],
      };
    }
    if (!ai.scanId || ai.measuredResponses === 0) {
      return {
        directAnswer: `No measured AI Visibility scan responses are stored for ${bundle.domain} yet, so mention, citation, and recommendation counts cannot be reported.`,
        measured: [],
        likelyExplanations: [],
        needsVerification: ['Run an AI Visibility scan to record provider-level responses.'],
        actions: [],
      };
    }

    const scanDate = ai.scanDate ? ai.scanDate.slice(0, 10) : 'unknown date';
    const provSummary = ai.byProvider
      .map(
        (p) =>
          `${p.provider}${p.model ? ` (${p.model})` : ''}: ${p.brandMentions}/${p.measuredResponses} brand mentions, ${p.domainCitedResponses}/${p.measuredResponses} responses citing ${bundle.domain} (${p.totalOwnCitationLinks} citation link(s)), ${p.explicitRecommendations}/${p.measuredResponses} explicit recommendations`,
      )
      .join('; ');

    measured.push(
      `Definitions (matching stored scan fields): (1) Brand mention = the AI answer names your brand (brandMentioned = true); (2) Domain citation = the saved AI response contains at least one linked source URL pointing to ${bundle.domain}; (3) Explicit recommendation = the answer explicitly recommends your brand (recommended = true).`,
    );
    measured.push(
      `Scan totals (${scanDate}, status ${ai.scanStatus || 'COMPLETED'}, ${ai.measuredResponses} measured prompt responses): ${ai.brandMentions}/${ai.measuredResponses} brand mentions (${ai.brandMentionRatePct}%), ${ai.domainCitedResponses}/${ai.measuredResponses} domain-cited responses (${ai.domainCitationRatePct}%, ${ai.totalOwnCitationLinks} total own-domain citation link(s)), ${ai.explicitRecommendations}/${ai.measuredResponses} explicit recommendations (${ai.recommendationRatePct}%), ${ai.shortlisted}/${ai.measuredResponses} shortlisted, ${ai.finalChoice}/${ai.measuredResponses} final choice.`,
    );
    for (const p of ai.byProvider) {
      measured.push(
        `${p.provider}${p.model ? ` (${p.model})` : ''}: ${p.measuredResponses} measured responses — ${p.brandMentions} brand mention(s), ${p.domainCitedResponses} domain-cited response(s) (${p.totalOwnCitationLinks} link(s)), ${p.explicitRecommendations} explicit recommendation(s).`,
      );
    }
    if (ai.citedOwnUrls.length > 0) {
      measured.push(
        `Cited ${bundle.domain} URLs: ${ai.citedOwnUrls.map((u) => `${u.url} (${u.count}x, ${u.provider})`).join(', ')}.`,
      );
    }
    if (ai.providersNotMeasured.length > 0) {
      needsVerification.push(`Providers not measured in this scan: ${ai.providersNotMeasured.join(', ')}.`);
    }
    needsVerification.push(
      `Sample limit: this reflects ${ai.measuredResponses} sampled responses from ${scanDate}${ai.locationsTested.length ? ` (locations: ${ai.locationsTested.join(', ')})` : ''}, not overall AI market visibility. Stored scan records do not establish why a specific model chose not to explicitly recommend ${bundle.domain}; do not attribute it to backlinks, domain authority, or schema without supporting tests.`,
    );
    if (ai.brandMentionsByEntity.length > 0) {
      const topRivals = ai.brandMentionsByEntity
        .filter((b) => !b.isCustomer)
        .slice(0, 6)
        .map((b) => `${b.brandName}: ${b.mentions} mention(s), ${b.recommended} rec`);
      if (topRivals.length > 0) {
        measured.push(`Other brands observed in this same scan: ${topRivals.join('; ')}.`);
      }
    }

    return {
      directAnswer: `In the ${scanDate} AI Visibility scan (${ai.measuredResponses} measured responses; source: AI Visibility, /ai-visibility), ${bundle.domain} had ${ai.brandMentions}/${ai.measuredResponses} brand mentions, ${ai.domainCitedResponses}/${ai.measuredResponses} responses with a direct ${bundle.domain} citation link (${ai.totalOwnCitationLinks} total links), and ${ai.explicitRecommendations}/${ai.measuredResponses} explicit recommendations. Provider breakdown: ${provSummary}.`,
      measured,
      likelyExplanations: [],
      needsVerification,
      actions: [],
    };
  }

  // 3. Exact metrics report (e.g., Question 1)
  if (parsed.category === 'exact_metrics') {
    const parts: string[] = [];
    if (bundle.gsc.status.state === 'ERROR') {
      parts.push(
        `Google Search Console retrieval failed (${bundle.gsc.status.note || 'read error'}) — this is a retrieval error, not proof of zero clicks or disconnection.`,
      );
      needsVerification.push(`Search Console retrieval error: ${bundle.gsc.status.note || 'check sync/connection'}.`);
    } else if (bundle.gsc.connected) {
      if (bundle.gsc.summary) {
        parts.push(
          `Google Search Console is connected (${bundle.gsc.propertyId || 'selected property'}) and recorded ${bundle.gsc.summary.clicks.toLocaleString('en-US')} clicks and ${bundle.gsc.summary.impressions.toLocaleString('en-US')} impressions (${gscRange}).`,
        );
        measured.push(
          `Search Console site total (${gscRange}, ${bundle.gsc.propertyId || 'connected property'}): ${bundle.gsc.summary.clicks.toLocaleString('en-US')} clicks, ${bundle.gsc.summary.impressions.toLocaleString('en-US')} impressions, ${bundle.gsc.summary.ctrPct}% CTR, avg position ${bundle.gsc.summary.position}.`,
        );
      } else {
        parts.push(
          `Google Search Console is connected (${bundle.gsc.status.state}), with no summary rows stored for ${rangeLabel}.`,
        );
      }
    } else if (bundle.gsc.status.state === 'NOT_CONFIGURED') {
      parts.push('Google Search Console is authorized, but no Search Console property is selected yet.');
    } else {
      parts.push('Google Search Console is not connected for this workspace.');
    }

    if (bundle.ga4.status.state === 'ERROR') {
      parts.push(
        `Google Analytics 4 retrieval failed (${bundle.ga4.status.note || 'read error'}) — this is a retrieval error, not proof of zero sessions or disconnection.`,
      );
      needsVerification.push(`GA4 retrieval error: ${bundle.ga4.status.note || 'check sync/connection'}.`);
    } else if (bundle.ga4.connected) {
      const propLabel = bundle.ga4.propertyName || bundle.ga4.propertyId || 'selected property';
      if (bundle.ga4.hasData) {
        const requestedPaths = parsed.mentionedPaths;
        if (requestedPaths.length > 0) {
          const pageSummaries = requestedPaths.map((reqPath) => {
            const match = bundle.ga4.landingPages.find((lp) => normalizeUrlPath(lp.page) === reqPath);
            if (!match) {
              needsVerification.push(
                `GA4 landing page ${reqPath} was not found in the stored top ${bundle.ga4.landingPages.length} landing pages for ${ga4Range} (no matching row does not prove zero sessions).`,
              );
              return `${reqPath}: not present in the stored top landing pages`;
            }
            const keText = match.keyEvents === null ? 'not measured' : `${match.keyEvents} displayed key events`;
            measured.push(
              `GA4 landing page ${match.page} (${ga4Range}): ${match.sessions} sessions, ${keText} (${match.engagementRatePct}% engagement rate).`,
            );
            return `${match.page}: ${match.sessions} sessions, ${keText}`;
          });
          parts.push(`Google Analytics 4 is connected (${propLabel}, ${ga4Range}): ${pageSummaries.join('; ')}.`);
        } else if (bundle.ga4.totals) {
          const keText =
            bundle.ga4.totals.keyEvents === null ? 'not measured' : `${bundle.ga4.totals.keyEvents} displayed key events`;
          parts.push(
            `Google Analytics 4 is connected (${propLabel}, ${ga4Range}) with ${bundle.ga4.totals.sessions.toLocaleString('en-US')} total sessions and ${keText}.`,
          );
          measured.push(
            `GA4 totals (${ga4Range}): ${bundle.ga4.totals.sessions} sessions, ${bundle.ga4.totals.activeUsers} active users, ${keText}.`,
          );
        }
        if (bundle.ga4.keyEventsConfigState === 'ZERO_OR_UNCONFIGURED_UNKNOWN') {
          needsVerification.push(
            'GA4 reports 0 displayed key events; the current snapshot does not verify whether lead/purchase key events are unconfigured or configured with zero completions.',
          );
        }
      } else {
        parts.push(
          `Google Analytics 4 is connected (${propLabel}, ${bundle.ga4.status.state}), with no session data in the stored ${rangeLabel} snapshot.`,
        );
      }
    } else if (bundle.ga4.status.state === 'NOT_CONFIGURED') {
      parts.push('Google Analytics 4 is authorized, but no GA4 property is selected yet.');
    } else {
      parts.push('Google Analytics 4 is not connected for this workspace.');
    }

    return {
      directAnswer: parts.join(' '),
      measured,
      likelyExplanations,
      needsVerification,
      actions,
    };
  }

  // 4. Conversion / landing-page question (e.g., Question 2)
  if (parsed.category === 'conversion') {
    if (bundle.ga4.status.state === 'ERROR') {
      return {
        directAnswer: `Google Analytics 4 retrieval failed (${bundle.ga4.status.note || 'read error'}) for ${bundle.domain}, so landing-page sessions and key events could not be read. This is a retrieval failure, not proof that GA4 is disconnected or has zero data.`,
        measured: [],
        likelyExplanations: [],
        needsVerification: [`GA4 retrieval failure: ${bundle.ga4.status.note || 'unknown error'}.`],
        actions: [],
      };
    }
    if (!bundle.ga4.connected) {
      return {
        directAnswer: `Google Analytics 4 is ${bundle.ga4.status.state === 'DISCONNECTED' ? 'not connected' : bundle.ga4.status.state.toLowerCase()} for ${bundle.domain}, so landing-page sessions and key events cannot be inspected yet.`,
        measured: [],
        likelyExplanations: [],
        needsVerification: ['Connect GA4 and sync a report snapshot to see landing-page sessions and key events.'],
        actions: c.noRecommendations
          ? []
          : [
              {
                title: 'Connect Google Analytics 4',
                target: `${bundle.domain} → Settings → Integrations`,
                reason: 'Landing-page traffic and conversion analysis requires GA4 session and key-event data.',
                metricToMonitor: 'GA4 sessions and key events by landing page',
                priority: 'HIGH',
                effort: 'LOW',
                reportPath: '/integrations',
              },
            ],
      };
    }

    const zeroKeyPages = bundle.ga4.landingPages.filter(
      (lp) => lp.sessions > 0 && (lp.keyEvents === 0 || lp.keyEvents === null),
    );
    const topPages = zeroKeyPages.slice(0, c.maxUrls ?? 10);
    const totalSessions = bundle.ga4.totals?.sessions ?? 0;

    if (bundle.ga4.totals) {
      measured.push(
        `GA4 totals (${ga4Range}, property ${bundle.ga4.propertyName || bundle.ga4.propertyId}): ${totalSessions} sessions, ${bundle.ga4.totals.activeUsers} active users, ${bundle.ga4.totals.engagementRatePct}% engagement rate, ${bundle.ga4.totals.keyEvents === null ? 'key events not measured' : `${bundle.ga4.totals.keyEvents} displayed key events`}.`,
      );
    }
    for (const lp of topPages) {
      measured.push(
        `${lp.page}: ${lp.sessions} sessions, ${lp.keyEvents === null ? 'key events not measured' : `${lp.keyEvents} displayed key events`}, ${lp.engagementRatePct}% engagement rate (${ga4Range}).`,
      );
    }

    if (bundle.ga4.keyEventsConfigState === 'ZERO_OR_UNCONFIGURED_UNKNOWN') {
      likelyExplanations.push(
        'Either lead/purchase/WhatsApp events are not marked as GA4 key events yet, or events are configured and zero visitors completed them during this window. The GA4 Data API snapshot returns 0 in both cases.',
      );
      needsVerification.push(
        'Open GA4 Admin → Events / Key events and DebugView to confirm whether form submissions, purchases, subscriptions, or WhatsApp clicks are firing and marked as key events.',
      );
    } else if (bundle.ga4.keyEventsConfigState === 'UNSUPPORTED_OR_NOT_MEASURED') {
      needsVerification.push(
        'The keyEvents metric was not reported as supported during the last GA4 sync; verify GA4 property key-event setup.',
      );
    }

    if (!c.noRecommendations) {
      actions.push({
        title: 'Verify GA4 key-event tracking in Admin and DebugView',
        target: `${bundle.domain} GA4 property (${bundle.ga4.propertyName || 'connected'})`,
        reason: 'Confirm whether 0 displayed key events means tracking is unconfigured or zero conversions occurred.',
        metricToMonitor: 'GA4 keyEvents count for purchase, subscribe, form_submit, and WhatsApp clicks',
        priority: 'HIGH',
        effort: 'LOW',
        reportPath: '/traffic',
      });
      if (topPages.length > 0 && (c.maxActions === null || c.maxActions > 1)) {
        actions.push({
          title: `Review conversion path and CTAs on top landing pages (${topPages.slice(0, 3).map((p) => p.page).join(', ')})`,
          target: topPages.slice(0, 3).map((p) => p.page).join(', '),
          reason: 'These pages receive the highest GA4 session volume and give the fastest read once key events are verified.',
          metricToMonitor: 'Key events per session on top landing pages (next 28 days)',
          priority: 'MEDIUM',
          effort: 'MEDIUM',
          reportPath: '/traffic',
        });
      }
    }

    const ledBy =
      topPages.length > 0
        ? ` — led by ${topPages.slice(0, 3).map((p) => `${p.page} (${p.sessions} sessions)`).join(', ')}`
        : '';
    return {
      directAnswer: bundle.ga4.hasData
        ? `Google Analytics 4 is connected (${bundle.ga4.propertyName || bundle.ga4.propertyId}, ${ga4Range}) with ${totalSessions} total sessions. ${zeroKeyPages.length} stored landing pages recorded visits with 0 displayed key events${ledBy}.${bundle.ga4.keyEventsConfigState === 'ZERO_OR_UNCONFIGURED_UNKNOWN' ? ' These numbers alone do not establish whether conversion events are configured in GA4 or whether zero key events occurred, so conversion rate cannot be calculated yet.' : ''}`
        : `Google Analytics 4 is connected (${bundle.ga4.propertyName || bundle.ga4.propertyId}, ${bundle.ga4.status.state}), with no landing-page session rows in the stored ${rangeLabel} snapshot.`,
      measured,
      likelyExplanations,
      needsVerification,
      actions: c.maxActions !== null ? actions.slice(0, c.maxActions) : actions,
    };
  }

  // 5. Search visibility question (e.g., Question 3 — Panvel page)
  if (parsed.category === 'search_visibility' && bundle.gsc.matchedPages.length > 0) {
    const p = bundle.gsc.matchedPages[0];
    const hasVisibility = p.clicks > 0 || p.impressions > 0;
    measured.push(
      `Search Console page-level record (${bundle.gsc.propertyId || bundle.domain}, ${gscRange}): ${p.url} recorded ${p.clicks} clicks, ${p.impressions} impressions, ${p.ctrPct}% CTR, average position ${p.position}.`,
    );
    for (const extra of bundle.gsc.matchedPages.slice(1, c.maxUrls ?? 3)) {
      measured.push(
        `Search Console page-level record (${gscRange}): ${extra.url} recorded ${extra.clicks} clicks, ${extra.impressions} impressions, ${extra.ctrPct}% CTR, average position ${extra.position}.`,
      );
    }
    if (p.queries.length > 0) {
      for (const q of p.queries.slice(0, 5)) {
        measured.push(
          `Query + page (${p.path}, ${gscRange}): "${q.query}" — ${q.clicks} clicks, ${q.impressions} impressions, avg position ${q.position}.`,
        );
      }
      const querySumClicks = p.queries.reduce((s, q) => s + q.clicks, 0);
      if (p.clicks > querySumClicks) {
        needsVerification.push(
          `Search Console anonymized/omitted ${p.clicks - querySumClicks} of ${p.clicks} clicks from the page-level query breakdown (standard GSC privacy thresholding).`,
        );
      }
    } else {
      needsVerification.push(
        `No non-anonymized query + page rows were returned by Search Console for ${p.path} in ${gscRange}; page-level impressions should not be treated as impressions for one exact query.`,
      );
    }

    const ga4Match = bundle.ga4.landingPages.find((lp) => normalizeUrlPath(lp.page) === p.path);
    if (ga4Match) {
      measured.push(
        `GA4 (${ga4Range}, separate from GSC clicks): ${ga4Match.page} had ${ga4Match.sessions} sessions (${ga4Match.engagementRatePct}% engagement rate).`,
      );
    }

    likelyExplanations.push(
      p.position <= 10
        ? `${p.path} averages position ${p.position} (page 1), so if you do not see it when searching manually, results may vary by exact query wording, personalization, or searcher location, or impressions may sit outside top 3.`
        : `${p.path} averages position ${p.position}, which sits below page 1 and limits click-through volume.`,
    );
    if (p.ctrPct < 5 && p.impressions >= 50) {
      likelyExplanations.push(
        `With ${p.impressions} page-level impressions and ${p.clicks} clicks (${p.ctrPct}% CTR), sharper title and meta description copy aligned with the page's core intent may lift CTR (expected benefit, not guaranteed).`,
      );
    }

    if (!c.noRecommendations) {
      actions.push({
        title: `Strengthen title, meta description, and local proof on ${p.path}`,
        target: p.url,
        reason: `${p.path} already earns ${p.impressions} page-level impressions (${p.clicks} clicks, avg position ${p.position}); clearer snippet copy and local proof may capture more clicks.`,
        metricToMonitor: `GSC clicks, CTR, and average position for ${p.path} (next 28 days)`,
        priority: 'HIGH',
        effort: 'LOW',
        reportPath: '/organic-search',
      });
    }

    return {
      directAnswer: hasVisibility
        ? `${p.url} IS appearing on Google — it is not invisible. In Google Search Console (${gscRange}, page-level record), it recorded ${p.clicks} clicks and ${p.impressions} impressions (${p.ctrPct}% CTR, average position ${p.position}).`
        : `${p.url} was matched in Search Console (${gscRange}) with 0 recorded clicks and 0 impressions.`,
      measured,
      likelyExplanations,
      needsVerification,
      actions: c.maxActions !== null ? actions.slice(0, c.maxActions) : actions,
    };
  }

  // 6. General / broad / decision fallback
  const summaryBits: string[] = [];
  if (bundle.gsc.status.state === 'ERROR') {
    needsVerification.push(`Search Console retrieval failed: ${bundle.gsc.status.note || 'unknown error'}.`);
  } else if (bundle.gsc.connected && bundle.gsc.summary) {
    summaryBits.push(
      `Search Console recorded ${bundle.gsc.summary.clicks} clicks and ${bundle.gsc.summary.impressions.toLocaleString('en-US')} impressions (${gscRange})`,
    );
    measured.push(
      `GSC site total (${gscRange}): ${bundle.gsc.summary.clicks} clicks, ${bundle.gsc.summary.impressions.toLocaleString('en-US')} impressions, ${bundle.gsc.summary.ctrPct}% CTR, avg position ${bundle.gsc.summary.position}.`,
    );
  }
  for (const mp of bundle.gsc.matchedPages.slice(0, 3)) {
    measured.push(
      `GSC page-level (${gscRange}): ${mp.url} — ${mp.clicks} clicks, ${mp.impressions} impressions, avg position ${mp.position}.`,
    );
  }
  if (bundle.ga4.status.state === 'ERROR') {
    needsVerification.push(`GA4 retrieval failed: ${bundle.ga4.status.note || 'unknown error'}.`);
  } else if (bundle.ga4.connected && bundle.ga4.totals) {
    const keText =
      bundle.ga4.totals.keyEvents === null ? 'key events not measured' : `${bundle.ga4.totals.keyEvents} displayed key events`;
    summaryBits.push(`GA4 recorded ${bundle.ga4.totals.sessions} sessions (${keText}, ${ga4Range})`);
    measured.push(`GA4 (${ga4Range}): ${bundle.ga4.totals.sessions} sessions, ${bundle.ga4.totals.activeUsers} users, ${keText}.`);
    if (bundle.ga4.keyEventsConfigState === 'ZERO_OR_UNCONFIGURED_UNKNOWN') {
      needsVerification.push('GA4 shows 0 displayed key events; verify whether conversion events are configured or zero conversions occurred.');
    }
  }
  if (bundle.audit.healthScore !== null) {
    measured.push(
      `Website Audit (${bundle.audit.finishedAt?.slice(0, 10) || 'date unknown'}, crawled != indexed): ${bundle.audit.healthScore}/100 across ${bundle.audit.pagesCrawled}/${bundle.audit.pagesDiscovered} crawled pages (${bundle.audit.readablePages} HTTP 200, ${bundle.audit.notModifiedPages} HTTP 304 Not Modified, ${bundle.audit.redirectPages} redirects, ${bundle.audit.errorOrBlockedPages} error/blocked).`,
    );
  }
  for (const op of bundle.audit.matchedOwnPages.slice(0, 3)) {
    measured.push(
      `Own page ${op.url} (HTTP ${op.statusCode}${op.isNotModified304 ? ' Not Modified' : ''}, ${op.pageType}): title "${op.title || 'not captured'}", ${op.wordCount} words${op.contentCarriedFromDate ? ` (content carried from ${op.contentCarriedFromDate.slice(0, 10)} HTTP 200 crawl)` : ''}.`,
    );
  }
  if (bundle.aiVisibility.measuredResponses > 0) {
    const ai = bundle.aiVisibility;
    measured.push(
      `AI Visibility (sample scan ${ai.scanDate?.slice(0, 10) || 'unknown'}): ${ai.brandMentions}/${ai.measuredResponses} brand mentions, ${ai.domainCitedResponses}/${ai.measuredResponses} domain-cited responses, ${ai.explicitRecommendations}/${ai.measuredResponses} explicit recommendations.`,
    );
  }
  if (bundle.competitors.competitors.length > 0) {
    measured.push(
      `Tracked competitors: ${bundle.competitors.competitors.map((comp) => `${comp.domain} (${comp.pagesCrawled}/${comp.pagesDiscovered} crawled, ${comp.readablePages} readable, ${comp.blockedOrErrorPages} blocked/error${comp.partial ? ', partial crawl' : ''})`).join(', ')}.`,
    );
  }

  if (!c.noRecommendations) {
    if (bundle.gsc.matchedPages.length > 0) {
      const mp = bundle.gsc.matchedPages[0];
      actions.push({
        title: `Improve the existing ${mp.path} page rather than creating a duplicate`,
        target: mp.url,
        reason: `${mp.url} already exists and recorded ${mp.clicks} clicks and ${mp.impressions} page-level impressions (avg position ${mp.position}) in ${gscRange}.`,
        metricToMonitor: `GSC clicks, CTR, and average position for ${mp.path} (next 28 days)`,
        priority: 'HIGH',
        effort: 'MEDIUM',
        reportPath: '/organic-search',
      });
    } else if (bundle.gsc.strikingQueries.length > 0) {
      const sq = bundle.gsc.strikingQueries[0];
      actions.push({
        title: `Optimize landing page and title for "${sq.query}"`,
        target: bundle.domain,
        reason: `"${sq.query}" has ${sq.impressions} query-level impressions at avg position ${sq.position} with ${sq.clicks} clicks.`,
        metricToMonitor: `GSC clicks and position for "${sq.query}" (next 28 days)`,
        priority: 'HIGH',
        effort: 'MEDIUM',
        reportPath: '/organic-search',
      });
    }
    if (bundle.ga4.keyEventsConfigState === 'ZERO_OR_UNCONFIGURED_UNKNOWN') {
      actions.push({
        title: 'Confirm GA4 key-event conversion tracking',
        target: `${bundle.domain} GA4 property`,
        reason: '0 displayed key events prevents measuring which channels or pages convert visits into customers.',
        metricToMonitor: 'GA4 keyEvents count by landing page',
        priority: 'HIGH',
        effort: 'LOW',
        reportPath: '/traffic',
      });
    }
  }

  const finalActions = c.maxActions !== null ? actions.slice(0, c.maxActions) : actions.slice(0, 5);
  return {
    directAnswer:
      summaryBits.length > 0
        ? `For ${bundle.domain} (${rangeLabel}): ${summaryBits.join('; ')}.`
        : `Limited live metrics are currently stored for ${bundle.domain}; check connector statuses below.`,
    measured,
    likelyExplanations,
    needsVerification: [...new Set([...needsVerification, ...bundle.unknowns])].slice(0, 8),
    actions: finalActions,
  };
}
