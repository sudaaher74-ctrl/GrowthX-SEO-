import {
  ActionPlanItemSummary,
  AnswerConstraints,
  ClaimEvidenceLink,
  DiagnosisAction,
  DiagnosisHistoryTurn,
  DiagnosisPageContext,
  EvidenceRecord,
  InvestigationBundle,
  MatchedAiPromptResponse,
  PageObservedSignals,
  ParsedQuestion,
  QuestionCategory,
  RequestedOutcome,
  ResolvedQuestionScope,
  StructuredDiagnosisAnswer,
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

export function extractQuestionScope(
  question: string,
  targetDomainMentioned: string | null,
  aiEngineMentioned: string | null,
  rangeDays: 7 | 28 | 90,
  categories: Set<QuestionCategory>,
): { scope: ResolvedQuestionScope; productTerms: string[]; locationTerms: string[] } {
  const q = question.toLowerCase();

  const productTerms: string[] = [];
  if (/\bbuffalo\s+milk\b|\bbuffalo\b/.test(q)) productTerms.push('buffalo milk');
  if (/\ba2\s+gir\s+cow\s+milk\b|\bgir\s+cow\s+milk\b|\bcow\s+milk\b/.test(q)) productTerms.push('cow milk');
  if (/\bpouch(?:es)?\b/.test(q)) productTerms.push('pouch');
  if (/\bghee\b|\bbilona\b/.test(q)) productTerms.push('ghee');
  if (/\bpaneer\b/.test(q)) productTerms.push('paneer');
  if (/\b(?:curd|dahi)\b/.test(q)) productTerms.push('dahi');
  if (/\blassi\b/.test(q)) productTerms.push('lassi');

  const locationTerms: string[] = [];
  const multiWordLocations = [
    'cbd belapur',
    'new panvel',
    'navi mumbai',
    'old panvel',
    'vashi',
    'kharghar',
    'nerul',
    'belapur',
    'panvel',
    'karanjade',
    'kamothe',
    'seawoods',
    'sanpada',
    'mumbai',
    'pune',
    'thane',
    'bangalore',
    'bengaluru',
    'delhi',
    'gurgaon',
    'noida',
    'hyderabad',
    'chennai',
  ];
  for (const loc of multiWordLocations) {
    if (new RegExp(`\\b${loc.replace(/\s+/g, '\\s+')}\\b`, 'i').test(q)) {
      if (loc === 'belapur' && locationTerms.includes('cbd belapur')) continue;
      if (loc === 'panvel' && (locationTerms.includes('new panvel') || locationTerms.includes('old panvel'))) continue;
      locationTerms.push(loc);
    }
  }
  const prepLocMatch = q.match(/\b(?:in|around|near)\s+([a-z][a-z\s]{2,24}?)(?=\s+(?:in|on|for|during|today|currently|in the|when|why|with|and|or|\?|$))/i);
  if (prepLocMatch) {
    const candidate = prepLocMatch[1].trim().toLowerCase();
    if (
      candidate.length >= 3 &&
      !STOP_WORDS.has(candidate) &&
      !/^(google|google traffic|traffic|search|ga4|chatgpt|perplexity|gemini|claude|ai|seo|audit|visibility|recommendation|recommendations|the|current|this|last|morning|daily|evening)$/.test(
        candidate,
      ) &&
      !/\b(traffic|search|visibility|recommendation|recommendations|audit|seo)\b/.test(candidate) &&
      !locationTerms.some((l) => l.includes(candidate) || candidate.includes(l))
    ) {
      locationTerms.push(candidate);
    }
  }

  let requestedOutcome: RequestedOutcome = 'general';
  if (categories.has('business_opportunity') && /\b(priorit|focus|invest)\b/.test(q)) requestedOutcome = 'priority';
  else if (/\b(not recommended|recommended|recommend)\b/.test(q)) requestedOutcome = 'recommendation';
  else if (/\b(citation|citations|cited)\b/.test(q)) requestedOutcome = 'citation';
  else if (/\b(mention|mentions|mentioned)\b/.test(q)) requestedOutcome = 'mention';
  else if (/\b(sale|sales|purchase|purchases|order|orders|customer|customers|buy)\b/.test(q)) requestedOutcome = 'sale';
  else if (/\b(lead|leads|enquir|enquiry|enquiries|signup|signups|conversion|conversions|key event)\b/.test(q))
    requestedOutcome = 'lead';
  else if (/\b(click|clicks|ctr)\b/.test(q)) requestedOutcome = 'click';
  else if (/\b(impression|impressions|appearing|appear)\b/.test(q)) requestedOutcome = 'impression';
  else if (/\b(traffic|visit|visits|visitor|visitors|session|sessions|referral|referrals)\b/.test(q))
    requestedOutcome = 'traffic';
  else if (/\b(priorit|focus|invest|which .* should)\b/.test(q)) requestedOutcome = 'priority';

  const asksGa4VsAiComparison =
    (/\b(referral|referrals|visits?|sessions?|ga4)\b/.test(q) &&
      /\b(ai|chatgpt|perplexity|gemini|claude|answers?|recommendations?|prompts?|scan)\b/.test(q) &&
      (/\b(but|yet|versus|vs|while|zero|0)\b/.test(q) || /\b\d+\s+(?:chatgpt|perplexity|gemini|claude|ai)\s+(?:referral|visits?|sessions?)\b/.test(q)));

  const quotedMatch = question.match(/["“]([^"”]{4,120})["”]/);
  const queryOrPrompt = quotedMatch ? quotedMatch[1].trim() : null;

  return {
    scope: {
      businessSite: targetDomainMentioned,
      productOrService: productTerms[0] ?? null,
      location: locationTerms[0] ?? null,
      queryOrPrompt,
      searchEngineOrAiModel: aiEngineMentioned || (categories.has('search_visibility') ? 'GOOGLE_SEARCH' : null),
      dateRangeDays: rangeDays,
      requestedOutcome,
      asksGa4VsAiComparison,
    },
    productTerms,
    locationTerms,
  };
}

export function parseQuestion(
  question: string,
  defaultRangeDays: 7 | 28 | 90 = 28,
  pageContext?: DiagnosisPageContext | null,
  history?: DiagnosisHistoryTurn[],
): ParsedQuestion {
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

  // Resolve deictic references ("this page", "my page", "this url", short follow-ups) from dashboard pageContext or recent conversation
  const usesDeicticRef =
    /\b(this page|my page|this url|that page|these pages|this screen|this report|here)\b/.test(q) ||
    question.trim().split(/\s+/).length <= 5;
  if (mentionedPathsSet.size === 0 && pageContext?.activePageUrl && usesDeicticRef) {
    mentionedPathsSet.add(normalizeUrlPath(pageContext.activePageUrl));
  }
  if (mentionedPathsSet.size === 0 && Array.isArray(history) && history.length > 0 && usesDeicticRef) {
    const prevText = history
      .slice(-2)
      .map((t) => t.text)
      .join(' ');
    for (const m of prevText.matchAll(/https?:\/\/[^\s,;`'")]+/gi)) {
      const cleaned = m[0].replace(/[.?]+$/, '');
      const path = normalizeUrlPath(cleaned);
      if (path !== '/') mentionedPathsSet.add(path);
      if (mentionedPathsSet.size >= 2) break;
    }
  }

  let aiEngineMentioned: string | null = null;
  if (/\bperplexity\b|\bsonar\b/.test(q)) aiEngineMentioned = 'PERPLEXITY';
  else if (/\bclaude\b|\banthropic\b/.test(q)) aiEngineMentioned = 'ANTHROPIC';
  else if (/\bgemini\b/.test(q)) aiEngineMentioned = 'GEMINI';
  else if (/\bchatgpt\b|\bopenai\b|\bgpt\b/.test(q)) aiEngineMentioned = 'OPENAI';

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
    /contact|lead|leads|enquir|conversion|conversions|key event|key events|bounce|form|call|checkout|order|purchase|purchases|no leads|no customers|without customers|customer|customers|buyer|buyers|sales|converting|visit.*but|landing page.*(visit|no|zero|without)/.test(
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
  if (
    /\bai\b|chatgpt|perplexity|gemini|claude|llm|citation|cited|mention|\bnot\s+recommended\b|\bwhy\s+(?:am\s+i|are\s+we|isn't|is\s+\S+)\s+(?:not\s+)?recommended\b|\brecommend(?:ed|ing)\s+(?:us|me|my|our|another|competitor|instead|for\b)/.test(
      q,
    )
  ) {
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
    /service|focus|invest|priorit|opportunity|opportunities|grow|growth|holding.*back|which page|which\s+(?:[a-z]+\s+){0,3}(?:product|service|location|area|city|page)|wasting traffic|fix first|health|issue|create a new .* page|improve the existing|improve \/|first fix something/.test(
      q,
    )
  ) {
    categories.add('business_opportunity');
  }

  // If the question is a vague follow-up on a specific dashboard route, bias cleanly toward that route's module
  if (categories.size === 0 && pageContext?.currentRoute) {
    const route = pageContext.currentRoute.toLowerCase();
    if (route.includes('/ai-visibility')) categories.add('ai_visibility');
    else if (route.includes('/organic-search')) categories.add('search_visibility');
    else if (route.includes('/traffic') || route.includes('/google')) categories.add('conversion');
    else if (route.includes('/competitor')) categories.add('competitor');
    else if (route.includes('/website')) categories.add('website_audit');
    else if (route.includes('/fix-engine')) categories.add('action_plan');
    else if (route.includes('/backlinks')) categories.add('backlinks');
    else if (route.includes('/local-seo') || route.includes('/google-business-profile')) categories.add('local_seo');
  }

  const explicitBroadPhrase =
    /holding.*back|overall|broad|whole business|across search.*traffic|across all|what should i fix first/.test(q);
  const nonLookupCount = [...categories].filter(
    (c) => !['exact_metrics', 'audit_issue_lookup', 'ai_metrics_lookup'].includes(c),
  ).length;
  const isBroadPrioritization =
    categories.has('business_opportunity') &&
    !categories.has('conversion') &&
    /\b(priorit|focus|invest|which\s+(?:[a-z]+\s+){0,3}(?:product|service|location))/i.test(q);
  const isBroadDiagnosis = explicitBroadPhrase || nonLookupCount >= 3 || isBroadPrioritization;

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
  } else if (categories.has('ai_visibility') && !categories.has('competitor') && !categories.has('search_visibility')) {
    primary = 'ai_visibility';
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

  const { scope, productTerms, locationTerms } = extractQuestionScope(
    question,
    targetDomainMentioned,
    aiEngineMentioned,
    rangeDays,
    categories,
  );

  // Ensure GA4 vs AI visibility reconciliation questions route cleanly to ai_visibility (with GA4 enabled)
  if (scope.asksGa4VsAiComparison) {
    categories.add('ai_visibility');
    categories.add('conversion');
    if (primary !== 'exact_metrics') {
      primary = 'ai_visibility';
    }
  }

  return {
    category: primary,
    categories: categories.size > 0 ? [...categories] : ['general'],
    targetDomainMentioned,
    keywords: [...new Set(keywords)].slice(0, 14),
    mentionedPaths: [...mentionedPathsSet],
    rangeDays,
    isBroadDiagnosis,
    constraints,
    rawQuestion: question,
    aiEngineMentioned,
    productTerms,
    locationTerms,
    scope,
    pageContext: pageContext ?? null,
  };
}

export interface ModelDiagnosisPayload {
  directAnswer: string;
  structured?: StructuredDiagnosisAnswer;
  measured: string[];
  likelyExplanations: string[];
  needsVerification: string[];
  actions: DiagnosisAction[];
}

// --- Pure HTML & AI Visibility & Action Plan helpers ---

function decodeBasicHtmlEntities(s: string): string {
  return s
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#8377;|&#x20b9;/gi, '₹')
    .replace(/&ndash;|&mdash;/gi, '–')
    .replace(/&#\d+;/g, ' ');
}

function normalizeTimeWindowKey(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/:00\b/g, '')
    .replace(/\s*(?:to|–|-)\s*/g, '–')
    .replace(/\bbetween\s+(\d+(?::\d+)?\s*(?:am|pm))\s+and\s+(\d+(?::\d+)?\s*(?:am|pm))/g, '$1–$2')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractPageObservedSignals(
  html: string | null | undefined,
  htmlCrawlDate: string | null,
): PageObservedSignals | null {
  if (!html || !html.trim()) return null;
  const noScripts = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ');

  const ctaSet = new Set<string>();
  for (const m of noScripts.matchAll(/<(?:button|a)\b[^>]*>([\s\S]{1,80}?)<\/(?:button|a)>/gi)) {
    const label = decodeBasicHtmlEntities(m[1].replace(/<[^>]+>/g, ' '))
      .replace(/\s+/g, ' ')
      .trim();
    if (
      label.length >= 3 &&
      label.length <= 40 &&
      /\b(subscribe|order|buy|out of stock|sold out|whatsapp|call|shop|start|book|enquir|contact|sample|cart|trial)\b/i.test(
        label,
      )
    ) {
      ctaSet.add(label);
    }
  }

  const plain = decodeBasicHtmlEntities(noScripts.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
  if (!plain) return null;

  const windowByNorm = new Map<string, string>();
  const windowRe =
    /\b(?:before\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)|between\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)\s+and\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)|\d{1,2}(?::\d{2})?\s*(?:am|pm)\s*(?:to|-|–)\s*\d{1,2}(?::\d{2})?\s*(?:am|pm))\b/gi;
  for (const m of plain.matchAll(windowRe)) {
    const raw = m[0].replace(/\s+/g, ' ').trim();
    const norm = normalizeTimeWindowKey(raw);
    if (!windowByNorm.has(norm)) windowByNorm.set(norm, raw);
  }
  const deliveryWindows = [...windowByNorm.values()].slice(0, 6);

  const availSet = new Set<string>();
  const availRe =
    /\b(?:today'?s\s+batch\s+(?:is\s+)?sold\s+out|batch\s+(?:is\s+)?sold\s+out|sold\s+out|out\s+of\s+stock|temporarily\s+unavailable|currently\s+unavailable|back\s+in\s+stock|join\s+waitlist)\b/gi;
  for (const m of plain.matchAll(availRe)) {
    availSet.add(m[0].replace(/\s+/g, ' ').trim());
  }
  const availabilitySignals = [...availSet].slice(0, 6);
  const showsOutOfStock = availabilitySignals.some((s) =>
    /out\s+of\s+stock|sold\s+out|temporarily\s+unavailable|currently\s+unavailable/i.test(s),
  );

  const priceSet = new Set<string>();
  for (const m of plain.matchAll(/(?:₹|Rs\.?\s*|\$|£|€)\s*\d[\d,]*(?:\.\d{1,2})?(?:\s*(?:per\s+\d*\s*(?:litre|liter|l|ml|kg|g|pack|pouch)|\/\s*(?:litre|l|pack|month))?)?/gi)) {
    priceSet.add(m[0].replace(/\s+/g, ' ').trim());
  }

  const pkgSet = new Set<string>();
  for (const m of plain.matchAll(
    /\b(returnable\s+glass\s+bottles?|sterilized\s+glass\s+bottles?|glass\s+bottles?|pouch\s+packaging|milk\s+pouch|pouch|tetra\s*pack|500\s*ml|1\s*(?:litre|liter|l)\b|daily\s+subscription|one-time\s+order|trial\s+pack|free\s+daily\s+delivery)\b/gi,
  )) {
    pkgSet.add(m[0].replace(/\s+/g, ' ').trim().toLowerCase());
  }

  return {
    deliveryWindows,
    hasConflictingDeliveryTimes: deliveryWindows.length >= 2,
    availabilitySignals,
    showsOutOfStock,
    prices: [...priceSet].slice(0, 6),
    packagingSignals: [...pkgSet].slice(0, 8),
    ctaLabels: [...ctaSet].slice(0, 6),
    areasMentioned: [],
    textExcerpt: plain.slice(0, 650),
    htmlCrawlDate,
  };
}

export function splitAiNarrativeAndSources(rawResponse: string | null | undefined): {
  narrativeText: string;
  sourcesBlock: string;
} {
  const raw = String(rawResponse || '').trim();
  if (!raw) return { narrativeText: '', sourcesBlock: '' };
  const idx = raw.search(/\n\s*(?:Sources|References)\s*:\s*\n/i);
  if (idx === -1) return { narrativeText: raw, sourcesBlock: '' };
  return {
    narrativeText: raw.slice(0, idx).trim(),
    sourcesBlock: raw.slice(idx).trim(),
  };
}

export function isBrandNamedInNarrative(
  narrativeText: string,
  ownDomain: string,
  businessName?: string | null,
): boolean {
  const clean = narrativeText.toLowerCase();
  if (!clean) return false;
  const dom = normalizeDomain(ownDomain);
  const stem = dom.split('.')[0] || '';
  if (dom.length >= 4 && clean.includes(dom)) return true;
  if (stem.length >= 4 && clean.includes(stem)) return true;
  if (businessName && businessName.trim().length >= 3) {
    const bn = businessName.trim().toLowerCase();
    const bnCompact = bn.replace(/[^a-z0-9]/g, '');
    if (clean.includes(bn)) return true;
    if (bnCompact.length >= 4 && clean.replace(/[^a-z0-9]/g, '').includes(bnCompact)) return true;
    // Also check spaced CamelCase variants (e.g. MilQuuFresh -> "milquu fresh")
    const spaced = businessName
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .toLowerCase()
      .trim();
    if (spaced.length >= 4 && clean.includes(spaced)) return true;
  }
  return false;
}

const DIRECTORY_OR_GENERIC_DOMAINS = new Set([
  'justdial.com',
  'tradeindia.com',
  'indiamart.com',
  'easymysearch.com',
  'sulekha.com',
  'yellowpages.in',
  'wikipedia.org',
  'youtube.com',
  'reddit.com',
  'quora.com',
  'facebook.com',
  'instagram.com',
  'linkedin.com',
  'x.com',
  'twitter.com',
  'google.com',
  'github.com',
  'magicpin.in',
  'zomato.com',
  'swiggy.com',
  'amazon.in',
  'flipkart.com',
]);

export function computeExactAiScopeCoverage(
  responses: Array<{ promptText: string; location?: string | null }>,
  parsed: ParsedQuestion,
): {
  status: 'MEASURED' | 'NOT_MEASURED' | 'PARTIAL_SCOPE_ONLY';
  requestedProduct: string | null;
  requestedLocation: string | null;
  exactMatchCount: number;
  relatedOnlyCount: number;
  note: string;
} {
  const reqProduct = parsed.scope?.productOrService ?? parsed.productTerms?.[0] ?? null;
  const reqLocation = parsed.scope?.location ?? parsed.locationTerms?.[0] ?? null;

  if (!reqProduct && !reqLocation) {
    return {
      status: responses.length > 0 ? 'MEASURED' : 'NOT_MEASURED',
      requestedProduct: null,
      requestedLocation: null,
      exactMatchCount: responses.length,
      relatedOnlyCount: 0,
      note:
        responses.length > 0
          ? 'No specific product/location filter requested; scan responses evaluated.'
          : 'No saved AI scan responses.',
    };
  }

  const productMatches = (text: string): boolean => {
    if (!reqProduct) return true;
    const t = text.toLowerCase();
    if (reqProduct === 'buffalo milk') return /\bbuffalo\b/.test(t);
    if (reqProduct === 'cow milk') return /\bcow\b|\bgir\b/.test(t);
    if (reqProduct === 'pouch') return /\bpouch\b/.test(t);
    if (reqProduct === 'ghee') return /\bghee\b|\bbilona\b/.test(t);
    if (reqProduct === 'paneer') return /\bpaneer\b/.test(t);
    if (reqProduct === 'dahi') return /\bdahi\b|\bcurd\b/.test(t);
    if (reqProduct === 'lassi') return /\blassi\b/.test(t);
    return t.includes(reqProduct.toLowerCase());
  };

  const locationMatches = (text: string): boolean => {
    if (!reqLocation) return true;
    const t = text.toLowerCase();
    const loc = reqLocation.toLowerCase();
    if (t.includes(loc)) return true;
    // "cbd belapur" <-> "belapur" is acceptable, but NEVER "cbd belapur" <-> "nerul"!
    if (loc === 'cbd belapur' && /\bbelapur\b/.test(t)) return true;
    if (loc === 'new panvel' && /\bnew\s+panvel\b/.test(t)) return true;
    return false;
  };

  let exactMatchCount = 0;
  let relatedOnlyCount = 0;
  for (const r of responses) {
    const hay = `${r.promptText || ''} ${r.location || ''}`;
    const pOk = productMatches(hay);
    const lOk = locationMatches(hay);
    if (pOk && lOk) exactMatchCount += 1;
    else if (pOk || lOk) relatedOnlyCount += 1;
  }

  if (exactMatchCount > 0) {
    return {
      status: 'MEASURED',
      requestedProduct: reqProduct,
      requestedLocation: reqLocation,
      exactMatchCount,
      relatedOnlyCount,
      note: `Found ${exactMatchCount} saved AI response(s) matching ${[reqProduct, reqLocation].filter(Boolean).join(' + ')}.`,
    };
  }

  if (relatedOnlyCount > 0) {
    return {
      status: 'PARTIAL_SCOPE_ONLY',
      requestedProduct: reqProduct,
      requestedLocation: reqLocation,
      exactMatchCount: 0,
      relatedOnlyCount,
      note: `Not measured: the latest AI scan has 0 prompts testing ${[reqProduct, reqLocation].filter(Boolean).join(' in ')} (${relatedOnlyCount} related response(s) tested a different product or location).`,
    };
  }

  return {
    status: 'NOT_MEASURED',
    requestedProduct: reqProduct,
    requestedLocation: reqLocation,
    exactMatchCount: 0,
    relatedOnlyCount: 0,
    note: `Not measured: 0 saved AI prompts match ${[reqProduct, reqLocation].filter(Boolean).join(' in ')}.`,
  };
}

export function extractCompetitorsFromAiAnswer(
  narrativeText: string,
  mentions: Array<{ brandName: string; isCustomer?: boolean }>,
  citations: Array<{ domain?: string | null; url?: string | null }>,
  ownDomain: string,
): string[] {
  const ownNorm = normalizeDomain(ownDomain);
  const ownStem = ownNorm.split('.')[0] || '';
  const narrativeLower = narrativeText.toLowerCase();
  const narrativeCompact = narrativeLower.replace(/[^a-z0-9]/g, '');
  const result = new Map<string, string>();

  for (const m of mentions ?? []) {
    if (m.isCustomer) continue;
    const name = String(m.brandName || '').trim();
    const key = name.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (key.length >= 3 && key !== ownStem && !result.has(key)) {
      result.set(key, name);
    }
  }

  // Also check cited supplier domains whose brand name is actually mentioned in narrativeText
  for (const c of citations ?? []) {
    const dom = normalizeDomain(c.domain || c.url || '');
    if (!dom || dom === ownNorm || DIRECTORY_OR_GENERIC_DOMAINS.has(dom)) continue;
    const stem = dom.split('.')[0] || '';
    if (stem.length < 4 || stem === ownStem) continue;
    if (narrativeCompact.includes(stem)) {
      if (!result.has(stem)) {
        // Recover readable display casing from narrativeText if present (e.g. "Truly Desi", "Native Milk", "Sai Satvik Dairy")
        const words: string[] = narrativeText.match(/[A-Z][a-zA-Z0-9']+(?:\s+[A-Z][a-zA-Z0-9']+){0,3}/g) ?? [];
        const matchedDisplay = words.find((w) => {
          const compact = w.toLowerCase().replace(/[^a-z0-9]/g, '');
          return compact.length >= 4 && (stem.includes(compact) || compact.includes(stem));
        });
        result.set(stem, matchedDisplay || dom);
      }
    }
  }

  return [...result.values()].slice(0, 8);
}

export function scoreAiPromptMatch(
  promptText: string,
  provider: string,
  location: string | null,
  parsed: ParsedQuestion,
): number {
  const promptLower = `${promptText} ${location || ''}`.toLowerCase();
  const qLower = parsed.rawQuestion.toLowerCase();
  let score = 0;

  // Phrase bonuses for multi-word locations and products (e.g. "new panvel", "buffalo milk", "cow milk", "morning delivery")
  const phrases: string[] = [];
  const words = qLower
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1);
  for (let i = 0; i < words.length - 1; i++) {
    const bigram = `${words[i]} ${words[i + 1]}`;
    if (!STOP_WORDS.has(words[i]) || !STOP_WORDS.has(words[i + 1])) {
      phrases.push(bigram);
    }
  }
  for (const ph of phrases) {
    if (promptLower.includes(ph)) score += 30;
  }

  const promptWords = new Set(promptLower.replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean));
  for (const kw of parsed.keywords) {
    if (promptWords.has(kw)) score += 22;
    else if (promptLower.includes(kw)) score += 10;
  }

  if (parsed.aiEngineMentioned && provider.toUpperCase() === parsed.aiEngineMentioned) {
    score += 20;
  }

  return score;
}

const PRODUCT_AXES: Array<{ axis: string; terms: RegExp }> = [
  { axis: 'buffalo_milk', terms: /\bbuffalo\b/i },
  { axis: 'cow_milk', terms: /\b(?:cow\s+milk|a2\s+gir|gir\s+cow|cow\s+pouch)\b/i },
  { axis: 'pouch', terms: /\bpouch(?:es)?\b/i },
  { axis: 'ghee', terms: /\bghee\b|\bbilona\b/i },
  { axis: 'paneer', terms: /\bpaneer\b/i },
  { axis: 'curd_dahi', terms: /\b(?:curd|dahi)\b/i },
  { axis: 'lassi', terms: /\blassi\b/i },
];

export function detectActionPlanProductConflict(
  question: string,
  itemText: string,
): string | null {
  const q = question.toLowerCase();
  const it = itemText.toLowerCase();

  const qAxes = PRODUCT_AXES.filter((a) => a.terms.test(q)).map((a) => a.axis);
  if (qAxes.length === 0) return null;
  const iAxes = PRODUCT_AXES.filter((a) => a.terms.test(it)).map((a) => a.axis);
  if (iAxes.length === 0) return null;

  // Buffalo milk question vs Cow milk / Pouch-only item
  if (qAxes.includes('buffalo_milk') && !qAxes.includes('cow_milk') && !qAxes.includes('pouch')) {
    if ((iAxes.includes('cow_milk') || iAxes.includes('pouch')) && !iAxes.includes('buffalo_milk')) {
      return 'Targets Cow Milk / Pouch rather than Buffalo Milk';
    }
  }
  // Cow milk / pouch question vs Buffalo-only or Ghee-only item
  if ((qAxes.includes('cow_milk') || qAxes.includes('pouch')) && !qAxes.includes('buffalo_milk')) {
    if (iAxes.includes('buffalo_milk') && !iAxes.includes('cow_milk') && !iAxes.includes('pouch')) {
      return 'Targets Buffalo Milk rather than Cow Milk / Pouch';
    }
  }
  // Single-category dairy product conflict (e.g., ghee vs lassi vs paneer)
  for (const ax of ['ghee', 'paneer', 'curd_dahi', 'lassi']) {
    if (qAxes.includes(ax) && !iAxes.includes(ax) && iAxes.length > 0) {
      return `Targets a different product (${iAxes.join(', ')}) than ${ax}`;
    }
    if (!qAxes.includes(ax) && iAxes.includes(ax) && !qAxes.some((qa) => iAxes.includes(qa))) {
      return `Targets ${ax} rather than the asked product`;
    }
  }
  return null;
}

export function extractUrlsFromText(text: string): string[] {
  const urls = new Set<string>();
  for (const m of text.matchAll(/https?:\/\/[^\s,;)>"']+/gi)) {
    urls.add(m[0].replace(/[.:!?]+$/, ''));
  }
  for (const m of text.matchAll(/(?:^|[\s(`'"])(\/[a-z0-9][a-z0-9/_-]*)/gi)) {
    urls.add(normalizeUrlPath(m[1]));
  }
  return [...urls];
}

export function rankActionPlanItems(
  items: ActionPlanItemSummary[],
  parsed: ParsedQuestion,
  matchedOwnPaths: string[],
  matchedPromptCited?: boolean,
): { matchedItems: ActionPlanItemSummary[]; rejectedNearbyItems: ActionPlanItemSummary[] } {
  const qLower = parsed.rawQuestion.toLowerCase();
  const targetPaths = new Set([...parsed.mentionedPaths, ...matchedOwnPaths.map(normalizeUrlPath)].filter((p) => p !== '/'));
  const matched: ActionPlanItemSummary[] = [];
  const rejected: ActionPlanItemSummary[] = [];

  for (const item of items) {
    const combinedText = `${item.title} ${item.summary || ''} ${item.recommendedAction || ''}`;
    const combinedLower = combinedText.toLowerCase();
    const itemPaths = new Set([
      ...item.affectedPages.map(normalizeUrlPath),
      ...extractUrlsFromText(combinedText).map(normalizeUrlPath),
    ]);

    let score = 0;
    let pathHit = false;
    for (const tp of targetPaths) {
      if (itemPaths.has(tp)) {
        score += 40;
        pathHit = true;
      }
    }

    for (const kw of parsed.keywords) {
      if (kw === 'milk' || kw === 'delivery' || kw === 'fresh') {
        if (combinedLower.includes(kw)) score += 3;
      } else if (combinedLower.includes(kw)) {
        score += 18;
      }
    }

    // Intent-aligned boosts
    if (
      parsed.category === 'search_visibility' &&
      /\b(impressions?|clicks?|ctr|snippets?)\b/.test(qLower) &&
      item.source === 'SEARCH_CONSOLE' &&
      /\b(ctr|snippets?|impressions?|clicks?|striking)\b/.test(combinedLower)
    ) {
      score += 45;
    }
    if (
      parsed.category === 'conversion' &&
      item.source === 'ANALYTICS' &&
      /\b(conversion|key event|ga4)\b/.test(combinedLower)
    ) {
      score += 55;
    }
    if (
      parsed.category === 'conversion' &&
      /\b(conversion|sign-?up|bounce)\b/.test(combinedLower) &&
      item.source !== 'WEBSITE'
    ) {
      score += 20;
    }
    if (parsed.category === 'competitor' && item.source === 'COMPETITOR') {
      score += 25;
    }
    if (parsed.category === 'local_seo' && item.source === 'LOCAL') {
      score += 35;
    }
    if (parsed.category === 'website_audit' && item.source === 'WEBSITE') {
      score += 25;
    }

    // Priority tie-breaker
    if (score > 0 && item.priority === 'HIGH') score += 5;

    // Conflict check 1: Product conflict (e.g., Cow Milk Pouch item on Buffalo Milk question)
    const productConflict = detectActionPlanProductConflict(parsed.rawQuestion, combinedText);
    if (productConflict) {
      if (pathHit || score >= 18) {
        rejected.push({ ...item, matchScore: score, conflictReason: productConflict });
      }
      continue;
    }

    // Conflict check 2: Generic "not cited or mentioned in X of 10 responses" item when this specific prompt WAS cited
    if (
      parsed.category === 'ai_visibility' &&
      matchedPromptCited &&
      /brand not mentioned in \d+ of \d+ sampled responses/i.test(item.title)
    ) {
      rejected.push({
        ...item,
        matchScore: score,
        conflictReason: 'Site-wide non-mention summary item; does not address this specific cited prompt',
      });
      continue;
    }

    // Require meaningful relevance (not merely matching "milk" or "delivery")
    if (score >= 22) {
      matched.push({ ...item, matchScore: score, conflictReason: null });
    }
  }

  matched.sort((a, b) => b.matchScore - a.matchScore);
  rejected.sort((a, b) => b.matchScore - a.matchScore);

  return {
    matchedItems: matched.slice(0, 5),
    rejectedNearbyItems: rejected.slice(0, 3),
  };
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
    add(bundle.actionPlan.resolvedCount);
    add(bundle.actionPlan.stagedCount);
    add(bundle.actionPlan.executedCount);
  }
  for (const mp of bundle.aiVisibility?.matchedPrompts ?? []) {
    add(mp.ownCitedUrls.length);
    add(mp.citedUrls.length);
  }
  for (const ev of bundle.evidence ?? []) {
    if (typeof ev.metric_value === 'number') add(ev.metric_value);
  }
  return nums;
}

/** Checks whether the full crawled inventory (2xx or 304) already contains a page matching a token or phrase like "app", "nerul", or "new panvel". */
export function findLiveInventoryPage(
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

  const slugKw = kw.replace(/\s+/g, '-');
  // 1. Multi-word slug match (e.g. "new panvel" -> /milk-delivery-new-panvel)
  if (slugKw.includes('-')) {
    const slugHit = candidates.find(
      (p) => p.path.toLowerCase().includes(slugKw) || (p.title || '').toLowerCase().includes(kw),
    );
    if (slugHit) return slugHit;
  }

  // 2. Prefer exact path segment match (e.g. /app for "app", /farm-fresh-milk-nerul for "nerul")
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
  const structuredParts = payload.structured
    ? [
        payload.structured.status,
        payload.structured.why,
        payload.structured.nextAction || '',
        payload.structured.measure || '',
        payload.structured.uncertainty || '',
      ]
    : [];
  const rawCombined = [
    payload.directAnswer,
    ...structuredParts,
    ...(payload.measured ?? []),
    ...(payload.likelyExplanations ?? []),
    ...(payload.needsVerification ?? []),
    ...(payload.actions ?? []).map((a) => `${a.title} ${a.target} ${a.reason} ${a.metricToMonitor}`),
  ].join('\n');
  const fullText = rawCombined.toLowerCase();
  const directLower = (payload.structured?.status || payload.directAnswer || '').toLowerCase();

  // 0. Internal configuration names / API keys / raw Prisma model names must never leak
  const leakMatch = rawCombined.match(INTERNAL_LEAK_RE);
  if (leakMatch) {
    issues.push(`Answer leaked internal identifier "${leakMatch[0]}"; remove internal config names and API keys.`);
  }

  // 0b. Enforce user-requested answer shape constraints & conciseness
  const c = parsed.constraints;
  if (c.noRecommendations && ((payload.actions ?? []).length > 0 || Boolean(payload.structured?.nextAction))) {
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
  const mainBodyText = payload.structured
    ? [
        payload.structured.status,
        payload.structured.why,
        c.noRecommendations || c.numbersOnly ? '' : payload.structured.nextAction || '',
        c.noRecommendations || c.numbersOnly ? '' : payload.structured.measure || '',
        payload.structured.uncertainty || '',
      ].join(' ')
    : [
        payload.directAnswer,
        ...(payload.measured ?? []).slice(0, 3),
        ...(payload.actions ?? []).slice(0, 2).map((a) => `${a.title} ${a.reason}`),
        payload.needsVerification?.[0] ?? '',
      ].join(' ');
  const mainBodyWordCount = countWords(mainBodyText);
  const maxMainWords = payload.structured ? 195 : 240;
  if (mainBodyWordCount > maxMainWords) {
    issues.push(`Main answer is too long (${mainBodyWordCount} words); keep it concise (target 80–140 words).`);
  }

  // 0c. Never promise rankings, traffic, impressions, citations, or AI recommendations
  if (
    /\b(will\s+(guarantee|boost|increase|lift|improve|get\s+you|make\s+ai\s+recommend)|guarantees?\s+(rankings?|impressions?|traffic|clicks|citations?|recommendations?))\b/.test(
      fullText,
    )
  ) {
    issues.push('Never promise rankings, impressions, traffic, citations, or AI recommendations; describe expected checks or hypotheses.');
  }

  // 0d. Exact AI prompt outcome fidelity & exact-scope guard (Never bleed Belapur -> Nerul!)
  const exactScope = bundle.aiVisibility?.exactScopeCoverage;
  if (
    parsed.category === 'ai_visibility' &&
    !parsed.scope?.asksGa4VsAiComparison &&
    exactScope &&
    (exactScope.status === 'NOT_MEASURED' || exactScope.status === 'PARTIAL_SCOPE_ONLY')
  ) {
    if (!/\bnot\s+measured\b|\bnot\s+tested\b|\bdid\s+not\s+test\b|\b0\s+prompts?\b/.test(directLower)) {
      issues.push(
        `Exact AI prompt scope (${[exactScope.requestedProduct, exactScope.requestedLocation].filter(Boolean).join(' in ')}) was not measured; opening Status must say "Not measured".`,
      );
    }
    if (
      exactScope.requestedLocation &&
      new RegExp(`\\b(?:cited|mentioned|recommended)\\s+(?:for|in)\\s+${exactScope.requestedLocation}`, 'i').test(
        directLower,
      )
    ) {
      issues.push(
        `Do not claim cited/mentioned/recommended for ${exactScope.requestedLocation} using results from another location.`,
      );
    }
  }

  // 0e. GA4 AI referral visits vs AI Visibility sample reconciliation guard
  if (parsed.scope?.asksGa4VsAiComparison) {
    if (/\b(?:prove|proves|confirms?|means?)\s+(?:zero\s+)?(?:customers|sales|orders|conversions)\b/.test(fullText) && !/cannot\s+infer|unverified|not\s+prove/.test(fullText)) {
      issues.push('Do not infer customers or sales without verified conversion data.');
    }
    if (/\bwhich\s+prompt(?:s)?\s+(?:generated|caused|drove)\b/.test(fullText) && !/cannot\s+(?:tell|infer|map)|does\s+not\s+reveal/.test(fullText)) {
      issues.push('Do not infer which specific AI prompts generated GA4 referral visits.');
    }
  }

  const topMatchedAi = bundle.aiVisibility?.matchedPrompts?.[0];
  if (parsed.category === 'ai_visibility' && topMatchedAi && exactScope?.status === 'MEASURED') {
    if (topMatchedAi.cited && !topMatchedAi.recommended) {
      if (/\b(not\s+cited|zero\s+citations|was\s+not\s+cited|isn't\s+cited|0\s+citations)\b/.test(directLower)) {
        issues.push(
          `Saved ${topMatchedAi.provider} answer DID cite ${topMatchedAi.ownCitedUrls[0] || bundle.domain}; do not say it was not cited.`,
        );
      }
      if (!/\bcit(ed|es|ation)\b/.test(fullText)) {
        issues.push(
          `Saved ${topMatchedAi.provider} answer cited ${topMatchedAi.ownCitedUrls[0] || bundle.domain}; explicitly distinguish CITED vs MENTIONED vs RECOMMENDED.`,
        );
      }
    }
    if (topMatchedAi.cited && topMatchedAi.mentioned && !topMatchedAi.recommended) {
      if (/\b(not\s+mentioned|not\s+named|omitted\s+your\s+brand)\b/.test(directLower)) {
        issues.push(
          `Saved ${topMatchedAi.provider} answer named ${bundle.domain} in the narrative text; distinguish cited and mentioned vs not recommended.`,
        );
      }
    }
    if (!topMatchedAi.recommended && /\b(you\s+are\s+recommended|is\s+explicitly\s+recommended|perplexity\s+recommended\s+you)\b/.test(directLower)) {
      issues.push('Saved AI response did NOT explicitly recommend the business; never substitute CITED or MENTIONED for RECOMMENDED.');
    }
    if (/citation\s+readiness[^.\n]{0,40}\b(proves?|means?|shows?\s+you\s+are\s+recommended)\b/.test(fullText)) {
      issues.push('"Citation readiness" is a heuristic score, not an observed recommendation.');
    }
    // Reject claiming unsupported causes of AI answers as fact
    if (
      /\b(because\s+of\s+(training\s+data|missing\s+schema|lack\s+of\s+schema|low\s+word\s+count|content\s+volume|no\s+google\s+business\s+profile|missing\s+gbp|low\s+authority)|caused\s+by\s+(training\s+data|schema|gbp|word\s+count|authority))\b/.test(
        fullText,
      )
    ) {
      issues.push(
        'Do not claim training data, schema, GBP, content volume, or authority caused the AI answer without supporting evidence.',
      );
    }
  }

  // 0e. Reject cross-product Action Plan leakage in Next action / actions (e.g., recommending Cow Milk Pouch for a Buffalo Milk question)
  const actionTexts = [
    payload.structured?.nextAction || '',
    ...(payload.actions ?? []).map((a) => `${a.title} ${a.target} ${a.reason}`),
  ].filter(Boolean);
  for (const actText of actionTexts) {
    const conflict = detectActionPlanProductConflict(parsed.rawQuestion, actText);
    if (conflict) {
      issues.push(`Recommended action conflicts with the user's product question (${conflict}).`);
      break;
    }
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

  // 0f. Historical crawl vs current stock/availability guard (never present an older crawl as current live stock)
  if (
    /(currently\s+(?:marked|displays?|shows?|listed)\s+(?:as\s+)?(?:out\s+of\s+stock|sold\s+out)|is\s+currently\s+(?:out\s+of\s+stock|sold\s+out)|because\s+the\s+product\s+page\s+is\s+(?:currently\s+)?(?:marked\s+)?(?:out\s+of\s+stock|sold\s+out))/.test(
      fullText,
    )
  ) {
    issues.push(
      'Do not state an older crawl\'s out-of-stock signal as current live stock or a proven cause; mark it as a historical crawl observation requiring live verification.',
    );
  }

  // 0g. Raw URL-only nextAction or generic duplicate-metadata advice on GA4-vs-AI / prioritization questions
  const nextActionTrimmed = (payload.structured?.nextAction ?? '').trim();
  if (nextActionTrimmed.startsWith('/') && !/\s/.test(nextActionTrimmed)) {
    issues.push('Next action must be a concrete sentence explaining what to change, not a bare URL path.');
  }
  if (
    (parsed.scope?.asksGa4VsAiComparison || parsed.category === 'business_opportunity') &&
    /(duplicate\s+(?:title|meta)|double\s+page\s+title|title\/description\s+conflicts)/i.test(fullText)
  ) {
    issues.push(
      'Do not default to generic duplicate title/meta tag advice on GA4-vs-AI reconciliation or product/location prioritization questions.',
    );
  }
  if (
    parsed.scope?.asksGa4VsAiComparison &&
    !/(key\s*event|conversion\s+tracking|unverified)/i.test(fullText)
  ) {
    issues.push('GA4 vs AI comparison must note that GA4 key-event / conversion status is unverified and cannot prove customer sales.');
  }

  // 0h. Cross-competitor / cross-surface scope guard (e.g. Truly Desi + Perplexity must not drift to Country Delight + Google Search)
  const qLowerForScope = parsed.rawQuestion.toLowerCase();
  const knownRivals = (bundle.competitors?.competitors ?? [])
    .map((c) => (c.label || c.domain.split('.')[0]).toLowerCase())
    .filter((n) => n.length >= 4);
  const requestedRivals = knownRivals.filter((r) => qLowerForScope.includes(r));
  if (requestedRivals.length > 0) {
    for (const unrequestedRival of knownRivals) {
      if (requestedRivals.includes(unrequestedRival)) continue;
      if (directLower.includes(unrequestedRival) && !requestedRivals.some((r) => directLower.includes(r))) {
        issues.push(
          `Answer drifted to unrequested competitor "${unrequestedRival}" instead of addressing ${requestedRivals.join(', ')}.`,
        );
      }
    }
  }
  if (
    parsed.scope?.searchEngineOrAiModel &&
    !/google\s+search|google\s+rank|serp/i.test(qLowerForScope) &&
    /google\s+search\s+rankings?\s+(?:instead|rather|cause)/i.test(directLower)
  ) {
    issues.push(
      `Question asked about ${parsed.scope.searchEngineOrAiModel}; do not substitute a Google Search ranking diagnosis.`,
    );
  }

  // 1c. Blocked / 0-readable-page competitor honesty rule: never claim "0 gaps", "You Lead", score, or unmeasured competitor content/ranking reasons
  const zeroReadableRivals = (bundle.competitors?.competitors ?? []).filter(
    (c) => c.readablePages === 0 || c.crawlDiagnostics?.comparisonState === 'UNAVAILABLE',
  );
  for (const rival of zeroReadableRivals) {
    const stem = rival.domain.replace(/^www\./, '').split('.')[0].toLowerCase();
    const labelLower = (rival.label || '').toLowerCase();
    const mentionedInQOrAnswer =
      parsed.rawQuestion.toLowerCase().includes(rival.domain.toLowerCase()) ||
      (stem.length >= 4 && parsed.rawQuestion.toLowerCase().includes(stem)) ||
      (labelLower.length >= 4 && parsed.rawQuestion.toLowerCase().includes(labelLower)) ||
      fullText.includes(rival.domain.toLowerCase()) ||
      (labelLower.length >= 4 && fullText.includes(labelLower));
    if (!mentionedInQOrAnswer) continue;

    if (/\b(you\s+lead|0\s+gaps|no\s+gaps\s+found|health\s+score\s+(of\s+)?\d+\/100)\b/.test(fullText)) {
      issues.push(
        `Competitor ${rival.domain} has 0 readable crawled pages; do not claim "0 gaps", "You Lead", or a competitor health score.`,
      );
    }
    const acknowledgesUnavailable =
      /(comparison\s+is\s+unavailable|direct\s+page\s+comparison.*unavailable|0\s+readable\s+pages|could\s+not\s+be\s+crawled|blocked|not\s+yet\s+crawled|no\s+readable\s+pages)/.test(
        fullText,
      );
    if (!acknowledgesUnavailable) {
      issues.push(
        `Competitor ${rival.domain} has 0 readable crawled pages; the answer must state that direct page comparison is unavailable instead of inventing competitor details.`,
      );
    }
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

  // 14. On pure conversion/landing-page questions, ensure we didn't drop into an audit-only or AI/Maps answer
  if (parsed.category === 'conversion' && bundle.ga4.landingPages.length > 0) {
    const hasAnyLandingPage = bundle.ga4.landingPages
      .slice(0, 5)
      .some((lp) => fullText.includes(lp.page.toLowerCase()));
    if (!hasAnyLandingPage) {
      issues.push('Conversion answer omitted actual GA4 landing pages.');
    }
    if (
      bundle.ga4.keyEventsConfigState === 'ZERO_OR_UNCONFIGURED_UNKNOWN' &&
      !/(configur|unconfigur|cannot\s+(distinguish|verify|establish|confirm|tell|prove)|does\s+not\s+(prove|establish|confirm)|whether|unverified|not\s+prove\s+zero\s+customers)/.test(
        fullText,
      )
    ) {
      issues.push(
        'Conversion answer must explain that 0 displayed key events does not establish whether conversion events are configured or zero customers converted.',
      );
    }
    if (/(multiple\s+title\s+tag|multiple\s+meta\s+description|duplicate\s+meta\s+tag|schema\s+fragmentation|ai\s+citation|google\s+maps)/.test(fullText)) {
      issues.push('Conversion answer switched into unrelated technical SEO, AI, or Maps issues.');
    }
  }

  // 14b. On pure search visibility (impressions/clicks) questions, never drift into AI citations or Google Maps
  if (parsed.category === 'search_visibility' && !parsed.isBroadDiagnosis && !parsed.categories.includes('ai_visibility') && !parsed.categories.includes('local_seo')) {
    if (/\b(ai\s+citation|perplexity|chatgpt|claude|google\s+maps|google\s+business\s+profile|\bgbp\b)\b/.test(fullText)) {
      issues.push('Search visibility impressions/clicks diagnosis drifted into unrelated AI Visibility or Maps topics.');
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

  // 4. Exact AI Visibility prompt diagnosis (Case A, Case B, Case C GA4-vs-AI, and any saved prompt question)
  if (parsed.category === 'ai_visibility') {
    const ai = bundle.aiVisibility;
    if (ai.status.state === 'ERROR') {
      return {
        directAnswer: `AI Visibility retrieval failed (${ai.status.note || 'read error'}), so I cannot inspect saved AI answers right now.`,
        measured: [],
        likelyExplanations: [],
        needsVerification: [],
        actions: [],
      };
    }

    // 4a. Case C: GA4 AI referral visits vs saved AI Visibility sample (e.g. "20 ChatGPT referral visits in GA4 vs 0 recommendations in 40 saved AI answers")
    if (parsed.scope?.asksGa4VsAiComparison) {
      const scanDate = ai.scanDate ? ai.scanDate.slice(0, 10) : 'latest';
      const aiRef = bundle.ga4.aiReferrals;
      const chatgptRow = aiRef?.byEngine.find((e) => e.key === 'chatgpt');
      const ga4Visits = chatgptRow?.sessions ?? aiRef?.totalAiSessions ?? null;
      const ga4RangeText = bundle.ga4.dateRange || ga4Range;
      const ga4Label = bundle.ga4.hasData
        ? ga4Visits != null
          ? `${ga4Visits} ChatGPT/AI referral visits in GA4 (${ga4RangeText}, /traffic)`
          : `${bundle.ga4.totals?.sessions ?? 0} total GA4 sessions (${ga4RangeText}, /traffic)`
        : 'GA4 referral breakdown unavailable';
      const keNote =
        bundle.ga4.keyEventsConfigState === 'ZERO_OR_UNCONFIGURED_UNKNOWN'
          ? 'Key-event tracking is unverified (0 displayed key events), so customer sales cannot be inferred.'
          : bundle.ga4.totals?.keyEvents != null
            ? `GA4 recorded ${bundle.ga4.totals.keyEvents} key events (${ga4RangeText}).`
            : 'Key-event tracking is unverified.';

      const statusLine = `Not conflicting: GA4 AI referral visits measure actual user clicks from AI tools (${ga4Label}), while AI Visibility (${ai.explicitRecommendations}/${ai.measuredResponses} recommendations in ${scanDate} scan, /ai-visibility) measures whether saved test prompts explicitly recommended ${bundle.domain}.`;
      const whyLine = `Users can click a link or brand citation (e.g. ${ai.domainCitedResponses}/${ai.measuredResponses} domain-cited responses in the scan) without the model explicitly recommending the brand; GA4 does not reveal which prompts drove those visits. ${keNote}`;
      const nextActionLine = c.noRecommendations
        ? null
        : 'Verify GA4 purchase/lead key events on AI landing pages in /traffic and compare which landing pages receive AI referrals.';
      const measureLine = c.noRecommendations
        ? null
        : 'Track AI referral sessions and verified key events in /traffic alongside prompt-level recommendations in /ai-visibility.';
      const uncertaintyLine = 'Saved AI Visibility prompts are a dated sample, and GA4 does not map individual visits back to specific AI prompts.';

      measured.push(`${ga4Label} vs ${ai.explicitRecommendations}/${ai.measuredResponses} recommended (${ai.domainCitedResponses} cited, ${ai.brandMentions} mentioned) in ${scanDate} scan.`);
      needsVerification.push(uncertaintyLine);
      if (!c.noRecommendations) {
        actions.push({
          title: 'Verify GA4 key events and inspect AI referral landing pages',
          target: '/traffic',
          reason: 'Separate attributed AI traffic from unverified conversion outcomes and check which pages AI visitors land on.',
          metricToMonitor: 'Verified GA4 key events and AI referral sessions in /traffic (28d)',
          priority: 'HIGH',
          effort: 'LOW',
          reportPath: '/traffic',
        });
      }

      return {
        directAnswer: statusLine,
        structured: {
          status: statusLine,
          why: whyLine,
          nextAction: nextActionLine,
          measure: measureLine,
          uncertainty: uncertaintyLine,
        },
        measured: measured.slice(0, 3),
        likelyExplanations: [],
        needsVerification,
        actions: c.maxActions !== null ? actions.slice(0, c.maxActions) : actions.slice(0, 1),
      };
    }

    const matchedPrompts = ai.matchedPrompts ?? [];
    const exactScope = ai.exactScopeCoverage;
    const scanDate = ai.scanDate ? ai.scanDate.slice(0, 10) : 'latest';

    // 4b. Case A: Exact product + location + prompt was NOT tested in the current AI scan -> MUST say "Not measured."
    if (exactScope && (exactScope.status === 'NOT_MEASURED' || exactScope.status === 'PARTIAL_SCOPE_ONLY')) {
      const scopeLabel = [exactScope.requestedProduct, exactScope.requestedLocation].filter(Boolean).join(' in ');
      const relatedPrompt = matchedPrompts.find((p) => p.cited || p.mentioned) ?? matchedPrompts[0] ?? null;
      const matchedPages = bundle.audit.matchedOwnPages ?? [];
      const reqLocSlug = exactScope.requestedLocation ? exactScope.requestedLocation.toLowerCase().replace(/\s+/g, '-') : null;
      const exactLocationPage =
        (reqLocSlug ? matchedPages.find((p) => p.path.toLowerCase().includes(reqLocSlug)) : null) ??
        matchedPages.find((p) => p.pageType !== 'PRODUCT' && p.path !== '/');
      const exactProductPage = matchedPages.find((p) => p.pageType === 'PRODUCT');

      const oosSignalPage = matchedPages.find((p) => p.observedSignals?.showsOutOfStock);
      const oosDate =
        oosSignalPage?.observedSignals?.htmlCrawlDate ||
        oosSignalPage?.contentCarriedFromDate?.slice(0, 10) ||
        bundle.audit.finishedAt?.slice(0, 10) ||
        null;

      const whyBits: string[] = [];
      whyBits.push(
        `The ${scanDate} AI Visibility scan (${ai.measuredResponses} responses, /ai-visibility) has 0 saved prompts testing "${scopeLabel}".`,
      );
      if (relatedPrompt) {
        const relOutcome = relatedPrompt.recommended
          ? 'recommended'
          : relatedPrompt.cited && relatedPrompt.mentioned
            ? 'cited and mentioned (not recommended)'
            : relatedPrompt.cited
              ? 'cited only'
              : relatedPrompt.mentioned
                ? 'mentioned only'
                : 'not cited or mentioned';
        whyBits.push(
          `Related evidence (separate scope): ${relatedPrompt.provider} was ${relOutcome} for "${relatedPrompt.prompt}".`,
        );
      }
      if (exactLocationPage) {
        whyBits.push(
          `On-site crawl (${bundle.audit.finishedAt?.slice(0, 10) || 'latest'}): ${exactLocationPage.url} exists (HTTP ${exactLocationPage.statusCode}, ${exactLocationPage.wordCount} words).`,
        );
      }
      if (oosSignalPage && oosDate) {
        whyBits.push(
          `Historical crawl (${oosDate}) showed "${oosSignalPage.observedSignals?.availabilitySignals[0] || 'OUT OF STOCK'}" on ${oosSignalPage.url} — verify live stock before treating it as current.`,
        );
      }

      const statusLine = `Not measured: the ${scanDate} AI Visibility scan did not test "${scopeLabel}", so ${bundle.domain}'s AI recommendation status for this exact query is unknown.`;
      const whyLine = whyBits.slice(0, 2).join(' ');
      const fixTarget = exactLocationPage?.url || exactProductPage?.url || '/ai-visibility';
      const nextActionLine = c.noRecommendations
        ? null
        : `Add "${scopeLabel}" as a tracked prompt in /ai-visibility and verify live product availability and delivery timing on ${fixTarget}.`;
      const measureLine = c.noRecommendations
        ? null
        : `Check CITED, MENTIONED, and RECOMMENDED counts for the new ${exactScope.requestedLocation || ''} prompt in /ai-visibility.`;
      const uncertaintyLine = `Results from other locations or products cannot be transferred to ${exactScope.requestedLocation || 'this scope'}, and ${oosDate ? `the ${oosDate} crawl` : 'crawl signals'} may be historical.`;

      measured.push(...whyBits.slice(0, 3));
      needsVerification.push(uncertaintyLine);
      if (!c.noRecommendations) {
        actions.push({
          title: `Add "${scopeLabel}" prompt to AI Visibility and verify live stock on ${exactLocationPage?.path || fixTarget}`,
          target: fixTarget,
          reason: `The ${scanDate} scan did not test ${scopeLabel}; verify live stock/timing and run an exact-scope AI check.`,
          metricToMonitor: `Per-prompt CITED, MENTIONED, and RECOMMENDED status in /ai-visibility`,
          priority: 'HIGH',
          effort: 'LOW',
          reportPath: '/ai-visibility',
        });
      }

      return {
        directAnswer: statusLine,
        structured: {
          status: statusLine,
          why: whyLine,
          nextAction: nextActionLine,
          measure: measureLine,
          uncertainty: uncertaintyLine,
        },
        measured: measured.slice(0, 3),
        likelyExplanations: [],
        needsVerification,
        actions: c.maxActions !== null ? actions.slice(0, c.maxActions) : actions.slice(0, 1),
      };
    }

    // Prefer the highest-scoring response that actually has a citation/mention (e.g. Perplexity), else top matched prompt
    const primaryPrompt =
      matchedPrompts.find((p) => p.cited || p.mentioned) ?? matchedPrompts[0] ?? null;

    if (!primaryPrompt) {
      return {
        directAnswer: `Not measured: no saved AI Visibility prompt matches this exact question in the ${scanDate} scan (${ai.measuredResponses} responses, /ai-visibility).`,
        structured: {
          status: `Not measured: no saved AI Visibility prompt matches this exact topic in the ${scanDate} scan (${ai.measuredResponses} measured responses).`,
          why: `Site-wide scan totals show ${ai.brandMentions}/${ai.measuredResponses} brand mentions, ${ai.domainCitedResponses}/${ai.measuredResponses} domain-cited responses, and ${ai.explicitRecommendations}/${ai.measuredResponses} recommendations (/ai-visibility).`,
          nextAction: c.noRecommendations
            ? null
            : 'Add this exact buyer question to AI Visibility prompts and run a scan before changing pages.',
          measure: c.noRecommendations
            ? null
            : 'Check CITED, MENTIONED, and RECOMMENDED counts for the new prompt in /ai-visibility.',
          uncertainty: 'Without a saved prompt for this query, site totals cannot explain why AI recommends other brands here.',
        },
        measured: [
          `AI Visibility (${scanDate}): ${ai.brandMentions}/${ai.measuredResponses} mentions, ${ai.domainCitedResponses}/${ai.measuredResponses} domain-cited, ${ai.explicitRecommendations}/${ai.measuredResponses} recommended.`,
        ],
        likelyExplanations: [],
        needsVerification: ['No saved AI response matches this exact query yet.'],
        actions: c.noRecommendations
          ? []
          : [
              {
                title: 'Add this buyer prompt to AI Visibility and run a scan',
                target: '/ai-visibility',
                reason: 'Observe exact citations, mentions, and recommendations for this query before changing site copy.',
                metricToMonitor: 'Per-prompt CITED, MENTIONED, and RECOMMENDED status in /ai-visibility',
                priority: 'HIGH',
                effort: 'LOW',
                reportPath: '/ai-visibility',
              },
            ],
      };
    }

    const providerLabel = (p: string) => {
      const up = p.toUpperCase();
      if (up === 'PERPLEXITY') return 'Perplexity';
      if (up === 'ANTHROPIC') return 'Claude';
      if (up === 'GEMINI') return 'Gemini';
      if (up === 'OPENAI') return 'ChatGPT';
      return p;
    };
    const promptScanDate = (primaryPrompt.scanDate || ai.scanDate || '').slice(0, 10) || 'latest';
    const primaryProvider = providerLabel(primaryPrompt.provider);
    const samePromptOthers = matchedPrompts.filter(
      (p) => p.prompt === primaryPrompt.prompt && p.provider !== primaryPrompt.provider,
    );
    const otherZeroProviders = samePromptOthers
      .filter((p) => !p.cited && !p.mentioned && !p.recommended)
      .map((p) => providerLabel(p.provider));

    // Distinct CITED vs MENTIONED vs RECOMMENDED status label
    const statusLabel = primaryPrompt.recommended
      ? 'Cited, mentioned, and recommended'
      : primaryPrompt.cited && primaryPrompt.mentioned
        ? 'Cited and mentioned, but not recommended'
        : primaryPrompt.cited
          ? 'Cited as a source, not mentioned in the narrative, and not recommended'
          : primaryPrompt.mentioned
            ? 'Mentioned in the narrative, not cited as a source, and not recommended'
            : 'Not cited, not mentioned, and not recommended';

    const otherNote =
      otherZeroProviders.length > 0 ? ` (${otherZeroProviders.join(' and ')}: not cited or mentioned).` : '.';
    const statusLine = `${statusLabel} in ${primaryProvider}'s ${promptScanDate} answer for "${primaryPrompt.prompt}"${otherNote}`;

    // Gather concrete observed evidence: rival names in answer + own matched pages + observed HTML signals
    const ownCitedUrl = primaryPrompt.ownCitedUrls[0] || null;
    const matchedPages = bundle.audit.matchedOwnPages ?? [];
    const locationPage = matchedPages.find((p) => p.pageType !== 'PRODUCT' && p.path !== '/' && p.url !== ownCitedUrl)
      ?? matchedPages.find((p) => p.pageType !== 'PRODUCT' && p.path !== '/');
    const productPage = matchedPages.find((p) => p.pageType === 'PRODUCT');
    const citedPageObj = ownCitedUrl ? matchedPages.find((p) => p.url === ownCitedUrl) : null;

    // Collect conflicting delivery windows and out-of-stock signals across matched pages
    const allDeliveryWindows = new Map<string, string>();
    let oosPage: { url: string; crawlDate: string | null; signal: string } | null = null;
    for (const p of matchedPages) {
      const sig = p.observedSignals;
      if (!sig) continue;
      for (const w of sig.deliveryWindows) {
        const key = normalizeTimeWindowKey(w);
        if (!allDeliveryWindows.has(key)) allDeliveryWindows.set(key, w);
      }
      if (!oosPage && sig.showsOutOfStock) {
        oosPage = {
          url: p.url,
          crawlDate: sig.htmlCrawlDate || p.contentCarriedFromDate?.slice(0, 10) || null,
          signal: sig.availabilitySignals[0] || 'OUT OF STOCK',
        };
      }
    }
    const distinctWindows = [...allDeliveryWindows.values()];
    const hasTimingConflict = distinctWindows.length >= 2;

    const rivals = primaryPrompt.competitorsInAnswer.slice(0, 2);
    const whyParts: string[] = [];
    if (ownCitedUrl) {
      const rivalPart =
        rivals.length > 0
          ? `, while naming ${rivals.join(' and ')}`
          : '';
      whyParts.push(`${primaryProvider} cited ${ownCitedUrl}${rivalPart}.`);
    } else if (rivals.length > 0) {
      whyParts.push(`${primaryProvider} named ${rivals.join(' and ')} instead of ${bundle.domain}.`);
    }

    const pageFactParts: string[] = [];
    if (locationPage) {
      pageFactParts.push(`${locationPage.url} already exists`);
    }
    if (
      citedPageObj?.observedSignals?.packagingSignals.some((s) => s.includes('glass')) &&
      /\bpouch\b/i.test(parsed.rawQuestion) &&
      productPage
    ) {
      pageFactParts.push(`${ownCitedUrl} highlights glass bottles instead of linking ${productPage.url}`);
    } else if (productPage && productPage.url !== ownCitedUrl && productPage.url !== locationPage?.url) {
      pageFactParts.push(`${productPage.url} already exists`);
    }
    if (oosPage) {
      pageFactParts.push(
        `${oosPage.url} showed "${oosPage.signal}" (${oosPage.crawlDate || 'latest'} crawl)`,
      );
    }
    if (hasTimingConflict) {
      pageFactParts.push(`delivery times conflict (${distinctWindows.slice(0, 3).join(' vs ')})`);
    }
    if (pageFactParts.length > 0) {
      whyParts.push(`${pageFactParts.slice(0, 3).join('; ')}.`);
    }
    const whyLine = whyParts.join(' ');

    // Prefer an existing matching Action Plan item (never a conflicting cross-product one!)
    const bestPlan = bundle.actionPlan?.matchedItems?.[0] ?? null;
    const rejectedPlan = bundle.actionPlan?.rejectedNearbyItems?.[0] ?? null;

    let nextActionLine: string | null = null;
    let measureLine: string | null = null;

    if (!c.noRecommendations) {
      if (bestPlan) {
        const targetUrl = locationPage?.url || productPage?.url || ownCitedUrl || bundle.domain;
        nextActionLine = `Follow existing Action Plan item "${bestPlan.title}" (${bestPlan.deepLink}) on ${targetUrl}.`;
        measureLine = `Re-crawl ${targetUrl} and re-run this prompt in /ai-visibility to track cited vs mentioned vs recommended.`;
        actions.push({
          title: bestPlan.title,
          target: targetUrl,
          reason: bestPlan.summary || `Existing matching Action Plan item (${bestPlan.source}).`,
          metricToMonitor: `AI Visibility prompt status and page crawl checks for ${targetUrl}`,
          priority: (['HIGH', 'MEDIUM', 'LOW'].includes(bestPlan.priority) ? bestPlan.priority : 'HIGH') as 'HIGH' | 'MEDIUM' | 'LOW',
          effort: 'LOW',
          reportPath: bestPlan.deepLink,
          actionPlanId: bestPlan.id,
          actionPlanDeepLink: bestPlan.deepLink,
          isExistingPlanItem: true,
        });
      } else {
        const noMatchPrefix = rejectedPlan
          ? 'No existing Action Plan item matches this product (the nearby item targets a different product). '
          : 'No matching Action Plan item exists. ';
        const fixTarget = oosPage?.url || locationPage?.url || productPage?.url || ownCitedUrl || bundle.domain;
        let actionSummary: string;
        if (/\bpouch\b/i.test(parsed.rawQuestion) && locationPage && productPage) {
          actionSummary = `Update existing ${locationPage.url} (do not create a new page) to feature ${productPage.url} with live stock, pack sizes, and one consistent morning slot`;
        } else if (oosPage && hasTimingConflict && locationPage) {
          actionSummary = `Verify live availability ("${oosPage.signal}") on ${oosPage.url} and unify one morning delivery window on ${locationPage.url}`;
        } else if (oosPage) {
          actionSummary = `Verify live stock and clarify "${oosPage.signal}" on ${oosPage.url}`;
        } else if (hasTimingConflict) {
          actionSummary = `Unify one accurate morning delivery window on ${locationPage?.url || fixTarget}`;
        } else {
          actionSummary = `Clarify product availability, delivery slot, and area coverage on existing ${fixTarget}`;
        }
        nextActionLine = `${noMatchPrefix}${actionSummary}.`;
        measureLine = `Re-crawl ${fixTarget} to confirm consistent copy, then re-test this prompt in /ai-visibility.`;
        actions.push({
          title: actionSummary,
          target: fixTarget,
          reason: `Hypothesis: clearer live availability and consistent delivery timing on existing pages may help AI engines name and recommend ${bundle.domain}.`,
          metricToMonitor: `Crawled page consistency + ${primaryProvider} CITED/MENTIONED/RECOMMENDED status on re-scan`,
          priority: 'HIGH',
          effort: 'LOW',
          reportPath: '/ai-visibility',
          isExistingPlanItem: false,
        });
      }
    }

    const uncertaintyLine = `Dated ${scanDate} sample (not every live AI search); whether page updates change AI recommendation is a hypothesis.`;
    measured.push(whyLine);
    needsVerification.push(uncertaintyLine);

    return {
      directAnswer: statusLine,
      structured: {
        status: statusLine,
        why: whyLine,
        nextAction: nextActionLine,
        measure: measureLine,
        uncertainty: uncertaintyLine,
      },
      measured: measured.slice(0, 3),
      likelyExplanations: [],
      needsVerification,
      actions: c.maxActions !== null ? actions.slice(0, c.maxActions) : actions.slice(0, 1),
    };
  }

  // 5. Competitor visibility diagnosis (concise, calibrated, never claims unverified SERP ranking or compares blocked 0-page rivals!)
  if (parsed.category === 'competitor') {
    const qLower = parsed.rawQuestion.toLowerCase();
    const matchedRival =
      bundle.competitors.competitors.find((comp) => {
        const stem = comp.domain.replace(/^www\./, '').split('.')[0].toLowerCase();
        const lbl = (comp.label || '').toLowerCase();
        return (
          qLower.includes(comp.domain.toLowerCase()) ||
          (stem.length >= 4 && qLower.includes(stem)) ||
          (lbl.length >= 4 && qLower.includes(lbl))
        );
      }) ?? bundle.competitors.competitors[0];

    if (matchedRival && (matchedRival.readablePages === 0 || matchedRival.crawlDiagnostics?.comparisonState === 'UNAVAILABLE')) {
      const rivalLabel = matchedRival.label || matchedRival.domain;
      const diag = matchedRival.crawlDiagnostics;
      const failureDesc =
        diag?.failureSummary ||
        diag?.comparisonUnavailableReason ||
        (matchedRival.blockedOrErrorPages > 0 ? 'origin blocked or failed crawl requests' : 'site has not produced readable crawled pages yet');
      const crawlDateNote = matchedRival.finishedAt ? ` (${matchedRival.finishedAt.slice(0, 10)})` : '';
      const countsText = diag
        ? `${diag.counts.attempted} attempted, 0 readable, ${diag.counts.blocked} blocked, ${diag.counts.failed} failed${diag.counts.robotsDisallowed ? `, ${diag.counts.robotsDisallowed} disallowed by robots.txt` : ''}`
        : `${matchedRival.pagesCrawled} attempted, 0 readable, ${matchedRival.blockedOrErrorPages} blocked/error`;

      const statusLine = `Direct page comparison with ${rivalLabel} (${matchedRival.domain}) is unavailable because Reigel retrieved 0 readable pages.`;
      const whyLine = `Latest crawl${crawlDateNote} recorded ${countsText}: ${failureDesc}. See Competitor Intelligence (/competitor-intelligence) for technical diagnostics.`;
      measured.push(`${rivalLabel} crawl${crawlDateNote}: ${countsText} — ${failureDesc}.`);

      const uncertaintyLine = `Without readable pages from ${matchedRival.domain}, Reigel cannot measure its content, technical setup, gaps, rankings, traffic, or reasons for winning.`;
      needsVerification.push(uncertaintyLine);

      let nextActionLine: string | null = null;
      let measureLine: string | null = null;
      if (!c.noRecommendations) {
        if (diag?.canRetry) {
          nextActionLine = `Use Retry crawl for ${matchedRival.domain} in Competitor Intelligence (/competitor-intelligence) because this looks like a temporary fetch failure.`;
        } else {
          nextActionLine = `Review ${matchedRival.domain} manually or compare against another accessible competitor in Competitor Intelligence (/competitor-intelligence); this host currently restricts automated crawlers.`;
        }
        measureLine = `Confirm at least 3 readable pages (50%+ coverage) in Competitor Intelligence before comparing scores or content gaps.`;
        actions.push({
          title: diag?.canRetry
            ? `Retry crawl for ${matchedRival.domain}`
            : `Review ${matchedRival.domain} manually or compare accessible competitors`,
          target: matchedRival.domain,
          reason: `0 readable pages were collected (${failureDesc}), so automated comparison is unavailable.`,
          metricToMonitor: `Readable crawled pages for ${matchedRival.domain} in Competitor Intelligence`,
          priority: 'MEDIUM',
          effort: 'LOW',
          reportPath: '/competitor-intelligence',
        });
      }

      return {
        directAnswer: statusLine,
        structured: {
          status: statusLine,
          why: whyLine,
          nextAction: nextActionLine,
          measure: measureLine,
          uncertainty: uncertaintyLine,
        },
        measured: measured.slice(0, 3),
        likelyExplanations: [],
        needsVerification,
        actions: c.maxActions !== null ? actions.slice(0, c.maxActions) : actions.slice(0, 1),
      };
    }
  }

  if (parsed.category === 'competitor' && (bundle.gsc?.serpSnapshots?.length ?? 0) === 0) {
    const qLower = parsed.rawQuestion.toLowerCase();
    const rival =
      bundle.competitors.competitors.find((comp) => {
        const stem = comp.domain.replace(/^www\./, '').split('.')[0].toLowerCase();
        const lbl = (comp.label || '').toLowerCase();
        return (
          qLower.includes(comp.domain.toLowerCase()) ||
          (stem.length >= 4 && qLower.includes(stem)) ||
          (lbl.length >= 4 && qLower.includes(lbl))
        );
      }) ?? bundle.competitors.competitors[0];
    const rivalLabel = rival?.label || rival?.domain || 'the competitor';
    const rivalPage = rival?.matchedPages?.[0];
    const ownCowOrTop = bundle.audit.matchedOwnPages.find((p) => p.pageType === 'PRODUCT') ?? bundle.audit.matchedOwnPages[0];
    const ownApp = findLiveInventoryPage(bundle, 'app');

    const existingOwnBits: string[] = [];
    if (ownCowOrTop) {
      existingOwnBits.push(`${ownCowOrTop.url} (HTTP ${ownCowOrTop.statusCode}${ownCowOrTop.wordCount ? `, ${ownCowOrTop.wordCount} words` : ''})`);
    }
    if (ownApp && ownApp.url !== ownCowOrTop?.url) {
      existingOwnBits.push(`${ownApp.url} (HTTP ${ownApp.statusCode})`);
    }
    const whyParts: string[] = [];
    if (rivalPage) {
      const txt = `Competitor crawl (${rival?.finishedAt?.slice(0, 10) || 'latest'}) shows ${rivalPage.url} (${rivalPage.wordCount} words).`;
      measured.push(txt);
      whyParts.push(txt);
    }
    if (existingOwnBits.length > 0) {
      const txt = `${bundle.domain} already has ${existingOwnBits.join(' and ')}.`;
      measured.push(txt);
      whyParts.push(txt);
    }
    if (bundle.gsc.matchedQueries.length > 0) {
      const mq = bundle.gsc.matchedQueries[0];
      const txt = `GSC query (${gscRange}) "${mq.query}": ${mq.clicks} clicks, ${mq.impressions} impressions, avg pos ${mq.position}.`;
      measured.push(txt);
      whyParts.push(txt);
    } else if (bundle.gsc.matchedPages.length > 0) {
      const mp = bundle.gsc.matchedPages[0];
      const txt = `GSC page-level (${gscRange}) ${mp.url}: ${mp.clicks} clicks, ${mp.impressions} impressions, avg pos ${mp.position}.`;
      measured.push(txt);
      whyParts.push(txt);
    }

    const partialNote = rival?.partial
      ? `${rivalLabel}'s crawl is partial (${rival.readablePages} readable, ${rival.blockedOrErrorPages} blocked/error), and crawled page content alone does not prove Google ranking.`
      : `Crawled page content alone does not prove Google ranking.`;
    needsVerification.push(partialNote);

    const statusLine = `Reigel has not verified the exact Google search result you saw, so I cannot confirm why Google chose ${rivalLabel}.`;
    const whyLine = whyParts.join(' ') || `No dated Google SERP snapshot is stored for ${rivalLabel}.`;
    let nextActionLine: string | null = null;
    let measureLine: string | null = null;

    if (!c.noRecommendations && existingOwnBits.length > 0) {
      const targetUrl = ownApp?.url || ownCowOrTop?.url || bundle.domain;
      nextActionLine = `Compare existing ${targetUrl} against search intent and check exact GSC query + page data (/organic-search) before creating a new page.`;
      measureLine = `Track GSC query + page impressions, clicks, and position for ${targetUrl} over the next ${rangeLabel}.`;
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
      directAnswer: statusLine,
      structured: {
        status: statusLine,
        why: whyLine,
        nextAction: nextActionLine,
        measure: measureLine,
        uncertainty: partialNote,
      },
      measured: measured.slice(0, 3),
      likelyExplanations: [],
      needsVerification,
      actions: c.maxActions !== null ? actions.slice(0, c.maxActions) : actions.slice(0, 1),
    };
  }

  // 6. Conversion / landing-page question (Case D: "Which pages get visits but no customers?")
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
    const bestPlan = bundle.actionPlan?.matchedItems?.[0] ?? null;

    for (const lp of topPages) {
      measured.push(
        `${lp.page}: ${lp.sessions} sessions, ${lp.keyEvents === null ? 'key events not measured' : `${lp.keyEvents} displayed key events`} (${ga4Range}).`,
      );
    }

    const topSummary = topPages.map((lp) => `${lp.page} (${lp.sessions} sessions)`).join(', ');
    const statusLine = bundle.ga4.hasData
      ? `GA4 (${bundle.ga4.propertyName || bundle.ga4.propertyId}, ${ga4Range}) recorded ${totalSessions} sessions across ${zeroKeyPages.length} landing pages with 0 displayed key events — this does not prove zero customers yet.`
      : `GA4 is connected (${bundle.ga4.status.state}), with no landing-page rows in the stored ${rangeLabel} snapshot.`;

    const whyLine = topPages.length > 0
      ? `Top landing pages showing 0 displayed key events in /traffic (${ga4Range}): ${topSummary}. Reigel cannot confirm from the GA4 snapshot whether purchase/lead key events are configured.`
      : `No landing-page rows with sessions are present in the ${ga4Range} GA4 snapshot (/traffic).`;

    const uncertaintyLine =
      bundle.ga4.keyEventsConfigState === 'ZERO_OR_UNCONFIGURED_UNKNOWN'
        ? '0 displayed GA4 key events cannot distinguish unconfigured conversion tracking from zero actual customer conversions.'
        : null;
    if (uncertaintyLine) needsVerification.push(uncertaintyLine);

    let nextActionLine: string | null = null;
    let measureLine: string | null = null;
    if (!c.noRecommendations) {
      if (bestPlan) {
        nextActionLine = `Complete existing Action Plan item "${bestPlan.title}" (${bestPlan.deepLink}) to mark subscription/purchase events as GA4 key events and verify them in DebugView.`;
        measureLine = 'Confirm non-zero test conversions in GA4 DebugView, then compare key events per landing page in /traffic over 14–28 days.';
        actions.push({
          title: bestPlan.title,
          target: `${bundle.domain} GA4 (${bundle.ga4.propertyName || 'connected'})`,
          reason: bestPlan.summary || 'Verify whether 0 displayed key events is a tracking gap or zero completions.',
          metricToMonitor: 'GA4 keyEvents count by landing page in /traffic',
          priority: 'HIGH',
          effort: 'LOW',
          reportPath: bestPlan.deepLink,
          actionPlanId: bestPlan.id,
          actionPlanDeepLink: bestPlan.deepLink,
          isExistingPlanItem: true,
        });
      } else {
        nextActionLine = `Check GA4 Admin > Key events and test a signup/order in DebugView (/traffic) before treating 0 key events as zero customers.`;
        measureLine = 'Verify key events fire per landing page in GA4 DebugView and /traffic.';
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
    }

    return {
      directAnswer: statusLine,
      structured: {
        status: statusLine,
        why: whyLine,
        nextAction: nextActionLine,
        measure: measureLine,
        uncertainty: uncertaintyLine,
      },
      measured: measured.slice(0, 3),
      likelyExplanations: [],
      needsVerification,
      actions: c.maxActions !== null ? actions.slice(0, c.maxActions) : actions.slice(0, 1),
    };
  }

  // 7. Search visibility question (Case C: "Why does my page get impressions but few clicks?", Panvel visibility, etc.)
  if (parsed.category === 'search_visibility' && bundle.gsc.matchedPages.length > 0) {
    const bestPlan = bundle.actionPlan?.matchedItems?.[0] ?? null;
    // If an existing Action Plan item matches a specific GSC matched page, highlight that page cleanly
    const planUrls = bestPlan
      ? [...bestPlan.affectedPages, ...extractUrlsFromText(`${bestPlan.title} ${bestPlan.recommendedAction || ''}`)].map(normalizeUrlPath)
      : [];
    const p =
      (planUrls.length > 0
        ? bundle.gsc.matchedPages.find((mp) => planUrls.includes(mp.path))
        : null) ?? bundle.gsc.matchedPages[0];
    const hasVisibility = p.clicks > 0 || p.impressions > 0;

    measured.push(
      `GSC page-level (${gscRange}): ${p.url} — ${p.clicks} clicks, ${p.impressions} impressions, ${p.ctrPct}% CTR, avg pos ${p.position}.`,
    );
    if (p.queries.length > 0) {
      const topQ = p.queries[0];
      measured.push(`Top recorded query + page: "${topQ.query}" (${topQ.clicks} clicks, ${topQ.impressions} impr, pos ${topQ.position}).`);
    }
    const querySumClicks = p.queries.reduce((s, q) => s + q.clicks, 0);
    const uncertaintyParts: string[] = [];
    if (p.clicks > querySumClicks) {
      uncertaintyParts.push(`GSC anonymized ${p.clicks - querySumClicks} of ${p.clicks} clicks in the page-level query breakdown.`);
    }
    uncertaintyParts.push('Page-level GSC impressions aggregate all queries, not one exact search term.');
    const uncertaintyLine = uncertaintyParts[0];
    needsVerification.push(uncertaintyLine);

    const statusLine = hasVisibility
      ? `${p.url} is appearing in Google Search (${gscRange}, /organic-search): ${p.impressions} impressions, ${p.clicks} clicks (${p.ctrPct}% CTR), average position ${p.position}.`
      : `${p.url} matched in GSC (${gscRange}) with 0 clicks and 0 impressions.`;

    const topQPart =
      p.queries.length > 0
        ? ` Top query + page row: "${p.queries[0].query}" (${p.queries[0].impressions} impressions, ${p.queries[0].clicks} clicks, pos ${p.queries[0].position}).`
        : '';
    const auditPage = bundle.audit.matchedOwnPages.find((op) => op.path === p.path);
    const auditPart = auditPage?.openIssueTypes.includes('MULTIPLE_TITLE_TAGS')
      ? ` Website Audit also flagged conflicting title tags on ${p.path}.`
      : '';
    const whyLine = `Position ${p.position} puts the snippet near the bottom of page 1 or page 2, where fewer searchers click, and snippet copy may not match buyer intent.${topQPart}${auditPart}`;

    let nextActionLine: string | null = null;
    let measureLine: string | null = null;
    if (!c.noRecommendations) {
      if (bestPlan) {
        nextActionLine = `Follow existing Action Plan item "${bestPlan.title}" (${bestPlan.deepLink}) to sharpen the <title> and meta description on ${p.url}.`;
        measureLine = `Check GSC CTR, clicks, and average position for ${p.url} in /organic-search 14–28 days after updating.`;
        actions.push({
          title: bestPlan.title,
          target: p.url,
          reason: bestPlan.summary || `Existing matching CTR plan item for ${p.url} (${p.impressions} impr, ${p.ctrPct}% CTR).`,
          metricToMonitor: `GSC clicks, CTR, and position for ${p.path} (14–28d)`,
          priority: 'HIGH',
          effort: 'LOW',
          reportPath: bestPlan.deepLink,
          actionPlanId: bestPlan.id,
          actionPlanDeepLink: bestPlan.deepLink,
          isExistingPlanItem: true,
        });
      } else {
        nextActionLine = `Rewrite the <title> and meta description on ${p.url} around the buyer benefit and delivery coverage shown in top GSC queries (/organic-search).`;
        measureLine = `Monitor GSC clicks, CTR, and average position for ${p.url} over the next 14–28 days.`;
        actions.push({
          title: `Refine title, meta description, and local proof on ${p.path}`,
          target: p.url,
          reason: `May improve CTR from existing ${p.impressions} page-level impressions (avg pos ${p.position}).`,
          metricToMonitor: `GSC clicks and CTR for ${p.path} (28d)`,
          priority: 'HIGH',
          effort: 'LOW',
          reportPath: '/organic-search',
        });
      }
    }

    return {
      directAnswer: statusLine,
      structured: {
        status: statusLine,
        why: whyLine,
        nextAction: nextActionLine,
        measure: measureLine,
        uncertainty: uncertaintyLine,
      },
      measured: measured.slice(0, 3),
      likelyExplanations: [],
      needsVerification,
      actions: c.maxActions !== null ? actions.slice(0, c.maxActions) : actions.slice(0, 1),
    };
  }

  // 7b. Broad product + location prioritization (Case D: "Which product and location should we prioritize for Google traffic and AI recommendations?")
  if (
    parsed.category === 'business_opportunity' &&
    /\b(priorit|focus|invest|which\s+(?:[a-z]+\s+){0,3}(?:product|service|location|area|city|page))/i.test(
      parsed.rawQuestion,
    )
  ) {
    const candidates: Array<{
      label: string;
      url: string;
      path: string;
      impressions: number;
      clicks: number;
      position: number | null;
      aiCited: boolean;
      aiMentioned: boolean;
      aiRecommended: boolean;
      hasAuditIssues: boolean;
      score: number;
    }> = [];

    const nonRootGscPages = bundle.gsc.topPages.filter((p) => p.path !== '/').slice(0, 8);
    for (const gp of nonRootGscPages) {
      const auditMatch =
        bundle.audit.matchedOwnPages.find((op) => op.path === gp.path) ??
        bundle.audit.inventory.find((ip) => ip.path === gp.path);
      const aiHit = (bundle.aiVisibility.sampleResponses ?? []).some((sr) =>
        (sr.citedUrls ?? []).some((cu) => normalizeUrlPath(cu) === gp.path),
      );
      const aiRec = (bundle.aiVisibility.sampleResponses ?? []).some(
        (sr) => sr.recommended && (sr.citedUrls ?? []).some((cu) => normalizeUrlPath(cu) === gp.path),
      );
      // Rank by demand (impressions), near-page-1 strike potential (pos <= 15), and existing AI citation footing
      const strikeBonus = gp.position > 0 && gp.position <= 15 ? 40 : 0;
      const aiBonus = aiHit && !aiRec ? 25 : 0;
      const score = gp.impressions + gp.clicks * 12 + strikeBonus + aiBonus;
      candidates.push({
        label: auditMatch?.title?.split('|')[0]?.trim() || gp.path,
        url: gp.url,
        path: gp.path,
        impressions: gp.impressions,
        clicks: gp.clicks,
        position: gp.position,
        aiCited: aiHit,
        aiMentioned: aiHit,
        aiRecommended: aiRec,
        hasAuditIssues: false,
        score,
      });
    }

    candidates.sort((a, b) => b.score - a.score);
    const top = candidates[0] ?? null;
    const runnerUp = candidates[1] ?? null;

    if (top) {
      const topSummary = `${top.url} (${top.impressions} GSC impressions, ${top.clicks} clicks, avg pos ${top.position ?? '—'}${top.aiCited ? ', already cited in AI Visibility' : ''})`;
      const runnerSummary = runnerUp
        ? `${runnerUp.url} (${runnerUp.impressions} impressions, ${runnerUp.clicks} clicks, avg pos ${runnerUp.position ?? '—'})`
        : null;

      measured.push(`Top candidate (${gscRange}): ${topSummary}.`);
      if (runnerSummary) measured.push(`Runner-up (${gscRange}): ${runnerSummary}.`);
      if (bundle.aiVisibility.measuredResponses > 0) {
        measured.push(
          `AI Visibility (${bundle.aiVisibility.scanDate?.slice(0, 10) || 'latest'}): ${bundle.aiVisibility.domainCitedResponses}/${bundle.aiVisibility.measuredResponses} cited, ${bundle.aiVisibility.explicitRecommendations}/${bundle.aiVisibility.measuredResponses} recommended.`,
        );
      }

      const whyLine = runnerSummary
        ? `Comparing measured candidates (${gscRange}, /organic-search): ${topSummary} outranks ${runnerSummary} on combined search demand and ranking proximity.`
        : `Comparing stored pages (${gscRange}, /organic-search): ${topSummary} leads available product/location pages.`;
      const uncertaintyLine =
        top.impressions < 100
          ? 'Sample impressions and AI checks are modest, and GA4 conversion tracking is unverified — prioritize by demand plus business margin.'
          : 'GA4 key events are unverified, so conversion value per landing page requires confirmation.';
      needsVerification.push(uncertaintyLine);

      const bestPlan = bundle.actionPlan?.matchedItems?.[0] ?? null;
      const nextActionLine = c.noRecommendations
        ? null
        : bestPlan
          ? `Execute "${bestPlan.title}" (${bestPlan.deepLink}) on ${top.url} and verify live product availability and local proof.`
          : `Improve ${top.url} first (align snippet, live availability, and delivery timing with top GSC queries) before expanding lower-demand pages.`;
      const measureLine = c.noRecommendations
        ? null
        : `Track clicks, impressions, and position for ${top.path} in /organic-search plus prompt recommendation status in /ai-visibility over 28 days.`;

      if (!c.noRecommendations) {
        actions.push({
          title: bestPlan ? bestPlan.title : `Prioritize ${top.path} (${top.impressions} impr, pos ${top.position ?? '—'})`,
          target: top.url,
          reason: `Highest combined GSC demand (${top.impressions} impr, ${top.clicks} clicks) among tracked product/location candidates.`,
          metricToMonitor: `GSC clicks, impressions, and position for ${top.path} (28d)`,
          priority: 'HIGH',
          effort: 'MEDIUM',
          reportPath: bestPlan?.deepLink || '/organic-search',
          ...(bestPlan ? { actionPlanId: bestPlan.id, actionPlanDeepLink: bestPlan.deepLink, isExistingPlanItem: true } : {}),
        });
      }

      return {
        directAnswer: `Prioritize ${top.url} first (${top.impressions} impressions, ${top.clicks} clicks, avg pos ${top.position ?? '—'} in ${gscRange}).`,
        structured: {
          status: `Prioritize ${top.url} first for Google traffic and AI recommendations.`,
          why: whyLine,
          nextAction: nextActionLine,
          measure: measureLine,
          uncertainty: uncertaintyLine,
        },
        measured: measured.slice(0, 3),
        likelyExplanations: [],
        needsVerification,
        actions: c.maxActions !== null ? actions.slice(0, c.maxActions) : actions.slice(0, 1),
      };
    }

    const statusLine = `Insufficient page-level GSC/AI comparison data to rank product and location priorities confidently for ${bundle.domain}.`;
    return {
      directAnswer: statusLine,
      structured: {
        status: statusLine,
        why: 'Stored GSC page breakdowns and AI prompt samples do not have enough distinct product/location rows to compare candidates.',
        nextAction: c.noRecommendations ? null : 'Sync Search Console page data (/organic-search) and run AI Visibility prompts for your top products and areas.',
        measure: c.noRecommendations ? null : 'Compare impressions, clicks, position, and AI recommendation rates per product + location.',
        uncertainty: 'Avoid choosing priorities from sitewide metadata counts alone without page-level demand.',
      },
      measured: [],
      likelyExplanations: [],
      needsVerification: ['Page-level GSC demand or AI prompt coverage is insufficient to rank candidates.'],
      actions: [],
    };
  }

  // 8. General / broad / single-priority fallback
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

  const bestPlan = bundle.actionPlan?.matchedItems?.[0] ?? null;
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
    } else if (bestPlan) {
      actions.push({
        title: bestPlan.title,
        target: bestPlan.affectedPages[0] || bundle.domain,
        reason: bestPlan.summary || `Existing Action Plan item (${bestPlan.source}).`,
        metricToMonitor: 'Track relevant GSC/GA4 metric over next 28 days',
        priority: 'HIGH',
        effort: 'LOW',
        reportPath: bestPlan.deepLink,
        actionPlanId: bestPlan.id,
        actionPlanDeepLink: bestPlan.deepLink,
        isExistingPlanItem: true,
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

  const finalActions = c.maxActions !== null ? actions.slice(0, c.maxActions) : actions.slice(0, 1);
  const directAnswer =
    summaryBits.length > 0
      ? `For ${bundle.domain} (${rangeLabel}): ${summaryBits.join('; ')}.`
      : `Limited live metrics are stored for ${bundle.domain}; inspect connector statuses in View diagnosis.`;

  return {
    directAnswer,
    structured: {
      status: directAnswer,
      why: measured.slice(0, 2).join(' ') || `Inspect View diagnosis for workspace records across ${bundle.domain}.`,
      nextAction:
        !c.noRecommendations && finalActions[0]
          ? `${finalActions[0].title} (${finalActions[0].actionPlanDeepLink || finalActions[0].target}).`
          : null,
      measure: !c.noRecommendations && finalActions[0] ? finalActions[0].metricToMonitor : null,
      uncertainty: needsVerification[0] ?? null,
    },
    measured: measured.slice(0, 3),
    likelyExplanations: [],
    needsVerification: needsVerification.slice(0, 1),
    actions: finalActions,
  };
}
