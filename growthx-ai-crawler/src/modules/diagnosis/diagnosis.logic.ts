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
  'product', 'products', 'provider', 'providers', 'purchases', 'question', 'rank',
  'ranking', 'rankings', 'read', 'recommendations', 'recorded', 'relevant',
  'report', 'reports', 'right', 'rival', 'rivals', 'search', 'searches', 'service',
  'services', 'sessions', 'should', 'show', 'shown', 'site', 'something', 'still',
  'table', 'tell', 'than', 'that', 'their', 'them', 'then', 'there', 'these',
  'they', 'this', 'three', 'traffic', 'unavailable', 'urls', 'using', 'versus',
  'visibility', 'visitors', 'visits', 'want', 'website', 'week', 'what', 'when',
  'where', 'which', 'while', 'with', 'workspace', 'your',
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
  if (
    /more than one (meta )?description|multiple (meta )?description|double (search )?description|conflicting.*description/.test(
      q,
    )
  ) {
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
    /\b(do not|don't|dont|no|without)\s+(give|include|add|list|show|provide)?\s*(any\s+)?(recommendations?|action\s+list|actions?|fixes|next\s+steps|suggestions?|advice)\b/.test(
      q,
    );

  let maxActions: number | null = null;
  if (noRecommendations) {
    maxActions = 0;
  } else {
    const actionMatch =
      q.match(
        /\b(?:give|pick|choose|return|list|show|recommend|only|just|top)\s+(?:me\s+|us\s+)?(one|single|two|three|four|five|six|\d+)\s+(?:top\s+|main\s+|single\s+)?(priorit(?:y|ies)|action(?:s)?|recommendation(?:s)?|fix(?:es)?|thing|step(?:s)?)\b/,
      ) ?? q.match(/\b(one|single)\s+(?:clear\s+|main\s+)?priorit(?:y|ies)\b/);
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
    (/\b(difference between|explain the difference|define|definitions?)\b/.test(q) &&
      /\b(mention|mentions|citation|citations|cited|recommendation|recommendations)\b/.test(q)) ||
    (/\b(report|show|list|give|break ?down)\b/.test(q) &&
      /\bai\b/.test(q) &&
      /\b(mentions?|citations?|recommendations?)\b/.test(q) &&
      /\b(provider|providers|engine|engines|model|models|assistant|assistants)\b/.test(q));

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

  // Detect explicit URL paths like `/`, `/app`, `/milk-delivery-panvel`, `https://site.com/foo`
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
    /impression|click|ctr|rank|ranking|position|snippet|keyword|query|queries|gsc|search console|appearing on google|not on google|indexed|index status|invisible|visibility on google|serp|appear for |show for /.test(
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
    /service|focus|invest|opportunity|opportunities|grow|growth|holding.*back|which page|wasting traffic|fix first|health|issue|create a new .* page|improve the existing|improve \/|first fix something/.test(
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
    .replace(/\bGOOGLE_PLACES_API_KEY\b/g, 'Google Maps integration')
    .replace(/\b[A-Z]{2,}_(?:API_KEY|SECRET|TOKEN|PASSWORD)\b/g, 'integration configuration')
    .replace(/\b(DATABASE_URL|DIRECT_URL|REDIS_URL|ENCRYPTION_KEY|JWT_SECRET|INTEGRATION_TOKEN_KEY)\b/g, 'internal configuration');
}

function countSentences(text: string): number {
  const cleaned = text.replace(/https?:\/\/\S+/g, 'URL').replace(/\b(?:e\.g|i\.e|vs|pos|avg)\./gi, 'abbr');
  return cleaned
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0).length;
}

function countWords(text: string): number {
  return text
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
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
  for (const q of [
    ...(bundle.gsc?.topQueries ?? []),
    ...(bundle.gsc?.matchedQueries ?? []),
    ...(bundle.gsc?.strikingQueries ?? []),
  ]) {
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

/** Checks whether the full crawled inventory (2xx or 304) already contains a page matching a token like "app" or "cow". */
function findLiveInventoryPage(
  bundle: InvestigationBundle,
  token: string,
): { url: string; path: string; statusCode: number; title: string | null } | null {
  const kw = token.toLowerCase().trim();
  if (kw.length < 3) return null;
  const inv = bundle.audit?.inventory ?? [];
  const matched = bundle.audit?.matchedOwnPages ?? [];
  const candidates = [
    ...matched.map((p) => ({ url: p.url, path: p.path, statusCode: p.statusCode, title: p.title })),
    ...inv.map((p) => ({ url: p.url, path: p.path, statusCode: p.statusCode, title: p.title })),
  ].filter((p) => (p.statusCode >= 200 && p.statusCode < 300) || p.statusCode === 304);

  // Prefer exact path segment match (e.g. /app for "app") before substring match
  const exactSeg = candidates.find((p) =>
    p.path
      .toLowerCase()
      .split('/')
      .filter(Boolean)
      .some((seg) => seg === kw || seg.split('-').includes(kw)),
  );
  if (exactSeg) return exactSeg;

  return (
    candidates.find((p) => p.path.toLowerCase().includes(kw) || (p.title || '').toLowerCase().includes(kw)) ?? null
  );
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
  const directLower = (payload.directAnswer || '').toLowerCase();

  // 0. Internal configuration names / API keys / raw Prisma model names must never leak
  const leakMatch = rawCombined.match(INTERNAL_LEAK_RE);
  if (leakMatch) {
    issues.push(`Answer leaked internal identifier "${leakMatch[0]}"; remove internal config names and API keys.`);
  }

  // 0b. Enforce user-requested answer shape constraints & conciseness
  const c = parsed.constraints;
  if (c.noRecommendations && (payload.actions ?? []).length > 0) {
    issues.push('User asked for no recommendations, but the draft included recommended actions.');
  }
  if (
    c.noRecommendations &&
    /\b(recommended actions|top priority|you should fix|next step:|i recommend)\b/.test(directLower)
  ) {
    issues.push('User asked for no recommendations, but directAnswer gave recommendations.');
  }
  if (!c.noRecommendations && c.maxActions !== null && (payload.actions ?? []).length > c.maxActions) {
    issues.push(`User asked for at most ${c.maxActions} action(s), but the draft returned ${payload.actions.length}.`);
  }
  if (!c.noRecommendations && c.maxActions === null && (payload.actions ?? []).length > 2) {
    issues.push('Main diagnosis should include at most 1–2 prioritized actions.');
  }
  if (countSentences(payload.directAnswer || '') > 3) {
    issues.push('Direct answer must be at most 2 sentences.');
  }
  const mainBodyWordCount = countWords(
    [
      payload.directAnswer,
      ...(payload.measured ?? []).slice(0, 3),
      ...(payload.actions ?? []).slice(0, 2).map((a) => `${a.title} ${a.reason}`),
      payload.needsVerification?.[0] ?? '',
    ].join(' '),
  );
  if (mainBodyWordCount > 240) {
    issues.push(`Main answer is too long (${mainBodyWordCount} words); keep it concise (target 100–150 words).`);
  }

  // 1. Competitor ranking claims without a dated SERP observation
  const asksWhyRivalShows =
    (parsed.category === 'competitor' || parsed.categories.includes('competitor')) &&
    /\b(why|show|shows|appear|appears|rank|ranks|ranking|instead of|chosen)\b/.test(parsed.rawQuestion.toLowerCase());
  const hasDatedSerp = (bundle.gsc?.serpSnapshots?.length ?? 0) > 0;
  if (asksWhyRivalShows && !hasDatedSerp) {
    const acknowledgesUnverifiedSerp =
      /(not\s+verified|has\s+not\s+verified|have\s+not\s+verified|haven't\s+verified|cannot\s+verify|cannot\s+confirm|can't\s+confirm|cannot\s+say\s+why|no\s+dated\s+(google\s+)?serp|no\s+verified\s+(google\s+)?(search\s+)?result|without\s+a\s+dated\s+serp|unverified\s+search\s+result)/.test(
        directLower,
      );
    if (!acknowledgesUnverifiedSerp) {
      issues.push(
        'Opening directAnswer must state that Reigel has not verified the exact Google search result (no dated SERP observation is stored).',
      );
    }
    const claimsRivalRanks =
      /(google\s+(ranks|chose|chooses|shows|prefers|prioritizes)\s+[^.\n]{0,80}\bbecause\b|ranks\s+(higher\s+)?for\s+(this|that|the|cow\s+milk)|is\s+ranking\s+for\s+(this|that|the|cow\s+milk)|outranks?\s+you\s+because|is\s+why\s+(google\s+ranks|they\s+rank|country\s+delight\s+ranks))/.test(
        fullText,
      );
    if (claimsRivalRanks) {
      issues.push('Draft asserted a competitor Google ranking or ranking cause as fact without a dated SERP observation.');
    }
  }

  // 1b. Calibrated causal language: never state ranking causes as established fact
  if (
    /(google\s+(ranks|prioritizes)\s+them\s+because|this\s+is\s+why\s+google\s+ranks|this\s+causes\s+them\s+to\s+outrank|this\s+is\s+causing\s+you\s+not\s+to\s+rank|zero\s+clicks\s+means?\s+(you\s+are\s+)?not\s+ranking|0\s+clicks\s+means?\s+(you\s+are\s+)?not\s+ranking)/.test(
      fullText,
    )
  ) {
    issues.push('Use calibrated language ("may contribute", "the crawl shows"); do not state ranking causes as established fact or equate zero clicks with not ranking.');
  }

  // 2. Must never claim GSC is disconnected/missing when connected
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

  // 3. Must never claim GA4 or traffic is disconnected/unavailable when connected with data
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

  // 4. Must report retrieval failures as errors, never as "no data" or "not connected"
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

  // 5. Must never invent a severity split absent from the audit issue group
  const severitySplitMatches = [
    ...rawCombined.matchAll(
      /\b(\d+)\s+(CRITICAL|HIGH|MEDIUM|LOW|Urgent|Important|Moderate|Minor)\b(?!\s+(?:priority|priorities|effort|impact))/gi,
    ),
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

  // 6. Must never call a page invisible/not appearing if GSC records clicks or impressions for it
  const visibleMatchedPages = bundle.gsc.matchedPages.filter((p) => p.clicks > 0 || p.impressions > 0);
  if (visibleMatchedPages.length > 0) {
    if (
      /(is\s+completely\s+invisible|is\s+invisible\s+on\s+google|has\s+no\s+google\s+visibility|has\s+zero\s+visibility|is\s+not\s+appearing\s+on\s+google\s+at\s+all|does\s+not\s+appear\s+on\s+google)/.test(
        directLower,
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

  // 7. Must not claim conversion tracking is definitely not configured based only on 0 displayed key events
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

  // 8. Must not assert domain authority / backlink superiority without measured backlink evidence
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

  // 9. Must not assert competitor app presence / advantage or content depth as a proven ranking cause
  if (
    /(ranks?\s+higher\s+because\s+(it\s+has\s+a\s+)?(mobile\s+)?app|because\s+of\s+(its|their)\s+(mobile\s+)?app|app\s+advantage\s+causes|more\s+words\s+(will|causes?)\s+.*rank)/.test(
      fullText,
    )
  ) {
    issues.push('Model asserted app presence or word count as a proven ranking cause without supporting measurement.');
  }

  // 10. Must not claim direct URL/domain citations when domainCitedResponses is 0
  if (
    bundle.aiVisibility &&
    bundle.aiVisibility.measuredResponses > 0 &&
    bundle.aiVisibility.domainCitedResponses === 0 &&
    /\b([1-9]\d*)\s+(direct\s+)?(url|domain|link)\s+citations?\b/i.test(fullText)
  ) {
    issues.push('Model claimed direct domain/URL citations when the scan recorded 0 own-domain citations.');
  }

  // 11. Must not treat crawled pages as confirmed indexed pages
  if (
    /(confirmed\s+indexed\s+because|indexed\s+because\s+it\s+was\s+crawled|all\s+\d+\s+crawled\s+pages\s+are\s+indexed)/.test(
      fullText,
    )
  ) {
    issues.push('Model equated crawled pages with indexed pages.');
  }

  // 12. Full-inventory missing-page & duplicate-new-page contradiction checks (checks ALL crawled pages, incl. /app and 304 pages!)
  const missingPageMatches = [
    ...rawCombined.matchAll(
      /\b(?:do\s+not\s+have|don't\s+have|does\s+not\s+have|doesn't\s+have|lack|lacks|missing|there\s+is\s+no|you\s+have\s+no|without)\s+(?:a\s+|an\s+|any\s+|dedicated\s+)?([a-z0-9/-]+(?:\s+[a-z0-9/-]+){0,2})\s+(?:landing\s+|product\s+|service\s+|delivery\s+)?page\b/gi,
    ),
  ];
  for (const m of missingPageMatches) {
    const phraseTokens = m[1]
      .toLowerCase()
      .split(/[\s/-]+/)
      .filter((t) => t.length >= 3 && !['dedicated', 'new', 'separate', 'standalone', 'public', 'seo', 'milk', 'delivery', 'landing', 'product', 'service'].includes(t));
    for (const tok of phraseTokens) {
      const existing = findLiveInventoryPage(bundle, tok);
      if (existing) {
        issues.push(
          `Answer claimed "${m[0]}" is missing, but the site inventory already contains ${existing.url} (HTTP ${existing.statusCode}).`,
        );
        break;
      }
    }
  }

  // 12b. Reject recommending creating a new page that duplicates an existing page without explaining why the existing page cannot serve the intent
  for (const act of payload.actions ?? []) {
    const actText = `${act.title} ${act.reason}`.toLowerCase();
    const createMatch = actText.match(
      /\b(?:create|build|launch|add)\s+(?:a\s+|an\s+)?(?:new\s+|dedicated\s+|standalone\s+)?([a-z0-9/-]+(?:\s+[a-z0-9/-]+){0,2})\s+(?:landing\s+|product\s+|service\s+)?page\b/,
    );
    if (!createMatch) continue;
    const tokens = createMatch[1]
      .split(/[\s/-]+/)
      .filter((t) => t.length >= 3 && !['new', 'dedicated', 'standalone', 'seo', 'milk', 'delivery', 'landing', 'product', 'service'].includes(t));
    for (const tok of tokens) {
      const existing = findLiveInventoryPage(bundle, tok);
      if (!existing) continue;
      const explainsWhyExistingCannotServe =
        /(cannot\s+serve|can't\s+serve|private|login[- ]gated|auth[- ]gated|spa\s+shell|only\s+if\s+.*cannot|after\s+evaluating|before\s+creating|instead\s+of\s+reusing)/.test(
          `${actText} ${fullText}`,
        );
      if (!explainsWhyExistingCannotServe) {
        issues.push(
          `Recommended creating a new "${tok}" page even though ${existing.url} already exists; evaluate whether ${existing.path} can be improved or explain why it cannot serve the intent.`,
        );
        break;
      }
    }
  }

  // 13. Check significant numeric metric claims against bundle numbers
  if (
    parsed.category !== 'exact_metrics' &&
    parsed.category !== 'audit_issue_lookup' &&
    parsed.category !== 'ai_metrics_lookup'
  ) {
    const allowedNums = collectAllowedNumbers(bundle);
    const metricNumRe =
      /\b(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s+(clicks?|impressions?|sessions?|referring\s+domains?|backlinks?|occurrences?)\b/gi;
    let m: RegExpExecArray | null;
    while ((m = metricNumRe.exec(rawCombined)) !== null) {
      const token = m[1].replace(/,/g, '');
      const numVal = Number(token);
      if (!Number.isFinite(numVal)) continue;
      if (numVal <= 3 || (numVal >= 2020 && numVal <= 2035)) continue;
      if (!allowedNums.has(token) && !allowedNums.has(m[1]) && !allowedNums.has(String(Math.round(numVal)))) {
        issues.push(`Unverified metric "${m[0]}" does not match any retrieved workspace source record.`);
      }
    }
  }

  // 14. On pure conversion/landing-page questions, ensure we didn't drop into an audit-only answer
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

  // 15. Reject wrong-format old prompt leakage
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

  // 1. Audit issue lookup (short, exact, no actions when noRecommendations)
  if (parsed.category === 'audit_issue_lookup') {
    if (bundle.audit.status.state === 'ERROR') {
      return {
        directAnswer: `Website Audit retrieval failed (${bundle.audit.status.note || 'read error'}), so I cannot report this issue count right now.`,
        measured: [],
        likelyExplanations: [],
        needsVerification: [],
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
        directAnswer: `No completed Website Audit crawl is stored for ${bundle.domain} yet.`,
        measured: [],
        likelyExplanations: [],
        needsVerification: [],
        actions: [],
      };
    }
    if (!group) {
      const label = reqType ? plainIssueTitle(reqType) : 'that issue type';
      return {
        directAnswer: `In the ${auditDate} Website Audit (${bundle.audit.pagesCrawled} pages crawled), "${label}" has 0 open findings across 0 pages.`,
        measured: [],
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

    const severitySentence = hasMultiSeverity
      ? `Website Audit displays priority ${group.priorityLabel} (${group.highestSeverity}); stored per-page records show ${sevBreakdownText}.`
      : `Stored severity: ${group.priorityLabel} (${group.highestSeverity}).`;

    if (c.maxUrls !== null) {
      const listedUrls = group.affectedUrls.slice(0, c.maxUrls);
      if (listedUrls.length > 0) {
        measured.push(`Example affected URLs (${listedUrls.length} of ${group.uniqueAffectedPageCount}): ${listedUrls.join(', ')}`);
      }
    }

    return {
      directAnswer: `In the ${auditDate} Website Audit (/website), "${group.displayTitle}" affects ${group.uniqueAffectedPageCount} unique pages with ${group.occurrenceCount} individual open findings. ${severitySentence}`,
      measured,
      likelyExplanations: [],
      needsVerification: [],
      actions: [],
    };
  }

  // 2. AI Visibility provider breakdown & metric definitions (concise, zero actions when noRecommendations)
  if (parsed.category === 'ai_metrics_lookup') {
    const ai = bundle.aiVisibility;
    if (ai.status.state === 'ERROR') {
      return {
        directAnswer: `AI Visibility retrieval failed (${ai.status.note || 'read error'}), so I cannot report scan metrics right now.`,
        measured: [],
        likelyExplanations: [],
        needsVerification: [],
        actions: [],
      };
    }
    if (!ai.scanId || ai.measuredResponses === 0) {
      return {
        directAnswer: `No measured AI Visibility scan responses are stored for ${bundle.domain} yet.`,
        measured: [],
        likelyExplanations: [],
        needsVerification: [],
        actions: [],
      };
    }

    const scanDate = ai.scanDate ? ai.scanDate.slice(0, 10) : 'unknown date';
    const wantsDefinitions = /\b(difference between|explain the difference|define|definitions?)\b/.test(
      parsed.rawQuestion.toLowerCase(),
    );

    if (wantsDefinitions) {
      measured.push(
        `Definitions: Brand mention = answer names ${bundle.domain}; Domain citation = response links a ${bundle.domain} URL; Explicit recommendation = answer explicitly recommends ${bundle.domain}.`,
      );
    }
    for (const p of ai.byProvider) {
      measured.push(
        `${p.provider}${p.model ? ` (${p.model})` : ''}: ${p.brandMentions}/${p.measuredResponses} mentions, ${p.domainCitedResponses}/${p.measuredResponses} domain-cited (${p.totalOwnCitationLinks} link(s)), ${p.explicitRecommendations}/${p.measuredResponses} recommendations.`,
      );
    }
    if (ai.citedOwnUrls.length > 0 && measured.length < 4) {
      measured.push(`Cited URLs: ${ai.citedOwnUrls.map((u) => u.url).slice(0, 3).join(', ')}.`);
    }

    const notRun = ai.providersNotMeasured.length > 0 ? `${ai.providersNotMeasured.join(', ')} not measured. ` : '';
    needsVerification.push(
      `${notRun}Dated sample of ${ai.measuredResponses} responses (${scanDate}), not overall AI visibility.`,
    );

    return {
      directAnswer: `In the ${scanDate} AI Visibility scan (${ai.measuredResponses} responses, /ai-visibility), ${bundle.domain} recorded ${ai.brandMentions}/${ai.measuredResponses} brand mentions, ${ai.domainCitedResponses}/${ai.measuredResponses} domain-cited responses (${ai.totalOwnCitationLinks} links), and ${ai.explicitRecommendations}/${ai.measuredResponses} explicit recommendations.`,
      measured,
      likelyExplanations: [],
      needsVerification,
      actions: [],
    };
  }

  // 3. Exact metrics report
  if (parsed.category === 'exact_metrics') {
    const parts: string[] = [];
    if (bundle.gsc.status.state === 'ERROR') {
      parts.push(`Google Search Console retrieval failed (${bundle.gsc.status.note || 'read error'}).`);
    } else if (bundle.gsc.connected && bundle.gsc.summary) {
      parts.push(
        `Google Search Console is connected (${bundle.gsc.propertyId || bundle.domain}, ${gscRange}): ${bundle.gsc.summary.clicks.toLocaleString('en-US')} clicks and ${bundle.gsc.summary.impressions.toLocaleString('en-US')} impressions.`,
      );
    } else {
      parts.push(`Google Search Console status: ${bundle.gsc.status.state}.`);
    }

    if (bundle.ga4.status.state === 'ERROR') {
      parts.push(`Google Analytics 4 retrieval failed (${bundle.ga4.status.note || 'read error'}).`);
    } else if (bundle.ga4.connected && bundle.ga4.hasData) {
      const propLabel = bundle.ga4.propertyName || bundle.ga4.propertyId || 'connected property';
      if (parsed.mentionedPaths.length > 0) {
        const pageSummaries = parsed.mentionedPaths.map((reqPath) => {
          const match = bundle.ga4.landingPages.find((lp) => normalizeUrlPath(lp.page) === reqPath);
          if (!match) return `${reqPath}: not in stored top landing pages`;
          const keText = match.keyEvents === null ? 'not measured' : `${match.keyEvents} displayed key events`;
          return `${match.page}: ${match.sessions} sessions, ${keText}`;
        });
        parts.push(`Google Analytics 4 is connected (${propLabel}, ${ga4Range}): ${pageSummaries.join('; ')}.`);
      } else if (bundle.ga4.totals) {
        const keText =
          bundle.ga4.totals.keyEvents === null ? 'not measured' : `${bundle.ga4.totals.keyEvents} displayed key events`;
        parts.push(`Google Analytics 4 is connected (${propLabel}, ${ga4Range}): ${bundle.ga4.totals.sessions} sessions, ${keText}.`);
      }
      if (bundle.ga4.keyEventsConfigState === 'ZERO_OR_UNCONFIGURED_UNKNOWN') {
        needsVerification.push(
          'GA4 displays 0 key events; this does not verify whether conversion events are unconfigured or configured with zero completions.',
        );
      }
    } else {
      parts.push(`Google Analytics 4 status: ${bundle.ga4.status.state}.`);
    }

    return {
      directAnswer: parts.join(' '),
      measured,
      likelyExplanations: [],
      needsVerification,
      actions: [],
    };
  }

  // 4. Competitor visibility diagnosis (concise, calibrated, never claims unverified SERP ranking!)
  if (parsed.category === 'competitor' && (bundle.gsc?.serpSnapshots?.length ?? 0) === 0) {
    const rival = bundle.competitors.competitors[0];
    const rivalLabel = rival?.label || rival?.domain || 'the competitor';
    const rivalPage = rival?.matchedPages?.[0];
    const ownCowOrTop = bundle.audit.matchedOwnPages.find((p) => p.pageType === 'PRODUCT') ?? bundle.audit.matchedOwnPages[0];
    const ownApp = findLiveInventoryPage(bundle, 'app');

    if (rivalPage) {
      measured.push(
        `Competitor crawl (${rival?.finishedAt?.slice(0, 10) || 'latest'}): ${rivalPage.url} (${rivalPage.wordCount} words, HTTP ${rivalPage.statusCode}).`,
      );
    }
    const existingOwnBits: string[] = [];
    if (ownCowOrTop) {
      existingOwnBits.push(`${ownCowOrTop.url} (HTTP ${ownCowOrTop.statusCode}${ownCowOrTop.wordCount ? `, ${ownCowOrTop.wordCount} words` : ''})`);
    }
    if (ownApp && ownApp.url !== ownCowOrTop?.url) {
      existingOwnBits.push(`${ownApp.url} (HTTP ${ownApp.statusCode})`);
    }
    if (existingOwnBits.length > 0) {
      measured.push(`Existing ${bundle.domain} pages: ${existingOwnBits.join(' and ')}.`);
    }
    if (bundle.gsc.matchedQueries.length > 0) {
      const mq = bundle.gsc.matchedQueries[0];
      measured.push(
        `GSC query (${gscRange}): "${mq.query}" recorded ${mq.clicks} clicks, ${mq.impressions} impressions, avg pos ${mq.position} (zero clicks does not mean not ranking).`,
      );
    } else if (bundle.gsc.matchedPages.length > 0) {
      const mp = bundle.gsc.matchedPages[0];
      measured.push(
        `GSC page-level (${gscRange}): ${mp.url} recorded ${mp.clicks} clicks, ${mp.impressions} impressions, avg pos ${mp.position} (aggregate across queries, not one exact query).`,
      );
    }

    const partialNote = rival?.partial
      ? `${rivalLabel}'s crawl is partial (${rival.readablePages} readable, ${rival.blockedOrErrorPages} blocked/error), and crawled page content alone does not prove Google ranking.`
      : `Crawled page content alone does not prove Google ranking.`;
    needsVerification.push(partialNote);

    if (!c.noRecommendations && existingOwnBits.length > 0) {
      const targetUrl = ownApp?.url || ownCowOrTop?.url || bundle.domain;
      actions.push({
        title: `Compare existing ${ownApp ? '/app' : ownCowOrTop?.path || 'pages'} against the search intent before creating a new page`,
        target: targetUrl,
        reason: `Verify exact GSC query + page performance and whether ${targetUrl} can serve the intent.`,
        metricToMonitor: `GSC query + page impressions, clicks, and position (${rangeLabel})`,
        priority: 'HIGH',
        effort: 'LOW',
        reportPath: '/organic-search',
      });
    }

    return {
      directAnswer: `Reigel has not verified the exact Google search result you saw, so I cannot confirm why Google chose ${rivalLabel}. The crawl shows ${rivalPage ? `${rivalPage.url}` : `${rivalLabel} is tracked`}, and ${bundle.domain} already has ${existingOwnBits.length > 0 ? existingOwnBits.map((s) => s.split(' ')[0]).join(' and ') : 'existing pages'} to evaluate before creating a new page.`,
      measured: measured.slice(0, 3),
      likelyExplanations: [],
      needsVerification,
      actions: c.maxActions !== null ? actions.slice(0, c.maxActions) : actions.slice(0, 1),
    };
  }

  // 5. Conversion / landing-page question
  if (parsed.category === 'conversion') {
    if (bundle.ga4.status.state === 'ERROR') {
      return {
        directAnswer: `GA4 retrieval failed (${bundle.ga4.status.note || 'read error'}), so landing-page sessions and key events could not be read.`,
        measured: [],
        likelyExplanations: [],
        needsVerification: [],
        actions: [],
      };
    }
    if (!bundle.ga4.connected) {
      return {
        directAnswer: `GA4 is ${bundle.ga4.status.state === 'DISCONNECTED' ? 'not connected' : bundle.ga4.status.state.toLowerCase()} for ${bundle.domain}, so landing-page sessions cannot be inspected yet.`,
        measured: [],
        likelyExplanations: [],
        needsVerification: [],
        actions: [],
      };
    }

    const zeroKeyPages = bundle.ga4.landingPages.filter(
      (lp) => lp.sessions > 0 && (lp.keyEvents === 0 || lp.keyEvents === null),
    );
    const topPages = zeroKeyPages.slice(0, c.maxUrls ?? 3);
    const totalSessions = bundle.ga4.totals?.sessions ?? 0;

    for (const lp of topPages) {
      measured.push(
        `${lp.page}: ${lp.sessions} sessions, ${lp.keyEvents === null ? 'key events not measured' : `${lp.keyEvents} displayed key events`} (${ga4Range}).`,
      );
    }
    if (bundle.ga4.keyEventsConfigState === 'ZERO_OR_UNCONFIGURED_UNKNOWN') {
      needsVerification.push(
        '0 displayed key events does not establish whether conversion events are unconfigured or zero conversions occurred.',
      );
    }
    if (!c.noRecommendations) {
      actions.push({
        title: 'Verify GA4 key-event tracking in Admin and DebugView',
        target: `${bundle.domain} GA4 (${bundle.ga4.propertyName || 'connected'})`,
        reason: 'Confirm whether 0 displayed key events is a tracking gap or zero completions.',
        metricToMonitor: 'GA4 keyEvents count by landing page',
        priority: 'HIGH',
        effort: 'LOW',
        reportPath: '/traffic',
      });
    }

    return {
      directAnswer: bundle.ga4.hasData
        ? `GA4 (${bundle.ga4.propertyName || bundle.ga4.propertyId}, ${ga4Range}) recorded ${totalSessions} total sessions across ${zeroKeyPages.length} landing pages with 0 displayed key events. Conversion rate cannot be calculated until key-event configuration is verified.`
        : `GA4 is connected (${bundle.ga4.status.state}), with no landing-page rows in the stored ${rangeLabel} snapshot.`,
      measured: measured.slice(0, 3),
      likelyExplanations: [],
      needsVerification,
      actions: c.maxActions !== null ? actions.slice(0, c.maxActions) : actions.slice(0, 1),
    };
  }

  // 6. Search visibility question
  if (parsed.category === 'search_visibility' && bundle.gsc.matchedPages.length > 0) {
    const p = bundle.gsc.matchedPages[0];
    const hasVisibility = p.clicks > 0 || p.impressions > 0;
    measured.push(
      `GSC page-level (${gscRange}): ${p.url} — ${p.clicks} clicks, ${p.impressions} impressions, ${p.ctrPct}% CTR, avg pos ${p.position}.`,
    );
    if (p.queries.length > 0) {
      const topQ = p.queries[0];
      measured.push(`Top recorded query + page: "${topQ.query}" (${topQ.clicks} clicks, ${topQ.impressions} impr, pos ${topQ.position}).`);
    }
    const querySumClicks = p.queries.reduce((s, q) => s + q.clicks, 0);
    if (p.clicks > querySumClicks) {
      needsVerification.push(`GSC anonymized ${p.clicks - querySumClicks} of ${p.clicks} clicks in the page-level query breakdown.`);
    }
    if (!c.noRecommendations) {
      actions.push({
        title: `Refine title, meta description, and local proof on ${p.path}`,
        target: p.url,
        reason: `May lift CTR from existing ${p.impressions} page-level impressions (avg pos ${p.position}).`,
        metricToMonitor: `GSC clicks and CTR for ${p.path} (28d)`,
        priority: 'HIGH',
        effort: 'LOW',
        reportPath: '/organic-search',
      });
    }

    return {
      directAnswer: hasVisibility
        ? `${p.url} is appearing in Google Search — GSC (${gscRange}) recorded ${p.clicks} clicks and ${p.impressions} page-level impressions (avg pos ${p.position}).`
        : `${p.url} matched in GSC (${gscRange}) with 0 clicks and 0 impressions.`,
      measured: measured.slice(0, 3),
      likelyExplanations: [],
      needsVerification,
      actions: c.maxActions !== null ? actions.slice(0, c.maxActions) : actions.slice(0, 1),
    };
  }

  // 7. General / broad / single-priority fallback
  const summaryBits: string[] = [];
  if (bundle.gsc.connected && bundle.gsc.summary) {
    summaryBits.push(`GSC recorded ${bundle.gsc.summary.clicks} clicks and ${bundle.gsc.summary.impressions.toLocaleString('en-US')} impressions (${gscRange})`);
  }
  if (bundle.ga4.connected && bundle.ga4.totals) {
    const keText = bundle.ga4.totals.keyEvents === null ? 'key events not measured' : `${bundle.ga4.totals.keyEvents} displayed key events`;
    summaryBits.push(`GA4 recorded ${bundle.ga4.totals.sessions} sessions (${keText}, ${ga4Range})`);
  }

  for (const op of bundle.audit.matchedOwnPages.slice(0, 2)) {
    measured.push(
      `Audit (${bundle.audit.finishedAt?.slice(0, 10) || 'latest'}): ${op.url} (HTTP ${op.statusCode}${op.isNotModified304 ? ' Not Modified' : ''}, ${op.wordCount} words${op.openIssueTypes.length ? `, issues: ${op.openIssueTypes.slice(0, 3).join(', ')}` : ''}).`,
    );
  }
  for (const mp of bundle.gsc.matchedPages.slice(0, 1)) {
    measured.push(`GSC page-level (${gscRange}): ${mp.url} — ${mp.clicks} clicks, ${mp.impressions} impressions, avg pos ${mp.position}.`);
  }
  if (measured.length < 3 && bundle.audit.healthScore !== null) {
    measured.push(`Website Audit (${bundle.audit.finishedAt?.slice(0, 10) || 'latest'}): ${bundle.audit.healthScore}/100 across ${bundle.audit.pagesCrawled}/${bundle.audit.pagesDiscovered} crawled pages.`);
  }

  if (bundle.ga4.keyEventsConfigState === 'ZERO_OR_UNCONFIGURED_UNKNOWN') {
    needsVerification.push('GA4 displays 0 key events; conversion tracking configuration is unverified.');
  } else if (bundle.unknowns.length > 0) {
    needsVerification.push(bundle.unknowns[0]);
  }

  if (!c.noRecommendations) {
    const primaryOwn = bundle.audit.matchedOwnPages[0];
    if (primaryOwn) {
      actions.push({
        title: `Evaluate and improve existing ${primaryOwn.path} before creating a new page`,
        target: primaryOwn.url,
        reason: `${primaryOwn.url} already exists (${primaryOwn.wordCount} words${primaryOwn.openIssueTypes.length ? `; open issues: ${primaryOwn.openIssueTypes.slice(0, 2).join(', ')}` : ''}).`,
        metricToMonitor: `GSC clicks, impressions, and GA4 engagement on ${primaryOwn.path} (28d)`,
        priority: 'HIGH',
        effort: 'MEDIUM',
        reportPath: '/website',
      });
    } else if (bundle.ga4.keyEventsConfigState === 'ZERO_OR_UNCONFIGURED_UNKNOWN') {
      actions.push({
        title: 'Verify GA4 key-event conversion tracking',
        target: `${bundle.domain} GA4 property`,
        reason: '0 displayed key events prevents measuring which pages convert visits.',
        metricToMonitor: 'GA4 keyEvents by landing page',
        priority: 'HIGH',
        effort: 'LOW',
        reportPath: '/traffic',
      });
    }
  }

  const finalActions = c.maxActions !== null ? actions.slice(0, c.maxActions) : actions.slice(0, 2);
  return {
    directAnswer:
      summaryBits.length > 0
        ? `For ${bundle.domain} (${rangeLabel}): ${summaryBits.join('; ')}.`
        : `Limited live metrics are stored for ${bundle.domain}; inspect connector statuses in View diagnosis.`,
    measured: measured.slice(0, 3),
    likelyExplanations: [],
    needsVerification: needsVerification.slice(0, 1),
    actions: finalActions,
  };
}
