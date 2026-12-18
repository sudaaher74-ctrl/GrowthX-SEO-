import {
  DiagnosisAction,
  InvestigationBundle,
  ParsedQuestion,
  QuestionCategory,
} from './diagnosis.types';

const STOP_WORDS = new Set([
  'about', 'across', 'after', 'against', 'also', 'answer', 'appear', 'appearing',
  'area', 'back', 'because', 'been', 'before', 'being', 'between', 'both', 'bring',
  'business', 'check', 'clicks', 'compare', 'compared', 'competitor', 'competitors',
  'console', 'content', 'conversion', 'conversions', 'current', 'currently', 'data',
  'days', 'displayed', 'does', 'dont', 'each', 'events', 'exact', 'fact', 'facts',
  'find', 'first', 'from', 'getting', 'give', 'google', 'growth', 'have', 'help',
  'holding', 'impressions', 'instead', 'into', 'investigate', 'landing', 'last',
  'leads', 'list', 'many', 'metric', 'metrics', 'missing', 'more', 'most', 'need',
  'only', 'page', 'pages', 'performance', 'please', 'purchases', 'question', 'read',
  'recorded', 'relevant', 'report', 'reports', 'search', 'sessions', 'should', 'show',
  'shown', 'site', 'still', 'table', 'tell', 'than', 'that', 'their', 'them', 'then',
  'there', 'these', 'they', 'this', 'traffic', 'unavailable', 'using', 'visibility',
  'visitors', 'visits', 'want', 'website', 'week', 'what', 'when', 'where', 'which',
  'while', 'with', 'workspace', 'your',
]);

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

export function parseQuestion(question: string, defaultRangeDays: 7 | 28 | 90 = 28): ParsedQuestion {
  const q = question.toLowerCase();

  // Detect explicit domains (ignore paths like /foo.html)
  const domainMatches = [...q.matchAll(/\b([a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9-]+)*\.(?:co\.in|com|in|org|net|io|ai|dev|app|uk|us|ca|au))\b/gi)];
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
  if (/impression|click|ctr|rank|ranking|position|snippet|keyword|query|queries|gsc|search console|appearing on google|not on google|indexed|invisible|visibility on google/.test(q)) {
    categories.add('search_visibility');
  }
  if (/contact|lead|leads|enquir|conversion|conversions|key event|key events|bounce|form|call|checkout|order|purchase|purchases|no leads|visit.*but|landing page.*(visit|no|zero|without)/.test(q)) {
    categories.add('conversion');
  }
  if (/competitor|competitors|rival|rivals|beating|ahead|outrank|country delight|appear instead of us|getting chosen/.test(q)) {
    categories.add('competitor');
  }
  if (/\bai\b|chatgpt|perplexity|gemini|claude|llm|recommend|citation|cited|mention/.test(q)) {
    categories.add('ai_visibility');
  }
  if (/drop|dropped|fell|decline|declining|changed|this month|last month|worse|lost traffic/.test(q)) {
    categories.add('change_investigation');
  }
  if (/service|focus|invest|opportunity|opportunities|grow|growth|holding.*back|which page|wasting traffic|fix first|audit|technical|health|issue/.test(q)) {
    categories.add('business_opportunity');
  }

  const explicitBroadPhrase =
    /holding.*back|overall|broad|whole business|across search.*traffic|across all|what should i fix first/.test(q);
  const nonMetricCategoryCount = [...categories].filter((c) => c !== 'exact_metrics').length;
  const isBroadDiagnosis = explicitBroadPhrase || nonMetricCategoryCount >= 3;

  let primary: QuestionCategory = 'general';
  if (categories.has('exact_metrics') && !explicitBroadPhrase) {
    primary = 'exact_metrics';
  } else if (isBroadDiagnosis) {
    primary = 'business_opportunity';
  } else if (categories.has('conversion') && !categories.has('search_visibility')) {
    primary = 'conversion';
  } else if (categories.has('search_visibility')) {
    primary = 'search_visibility';
  } else if (categories.has('competitor')) {
    primary = 'competitor';
  } else if (categories.has('ai_visibility')) {
    primary = 'ai_visibility';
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
    keywords: [...new Set(keywords)].slice(0, 10),
    mentionedPaths: [...mentionedPathsSet],
    rangeDays,
    isBroadDiagnosis,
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

export function validateAnswerAgainstBundle(
  payload: ModelDiagnosisPayload,
  bundle: InvestigationBundle,
  parsed: ParsedQuestion,
): string[] {
  const issues: string[] = [];
  const fullText = [
    payload.directAnswer,
    ...(payload.measured ?? []),
    ...(payload.likelyExplanations ?? []),
    ...(payload.needsVerification ?? []),
  ]
    .join('\n')
    .toLowerCase();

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

  // 3. Must never call a page invisible/not appearing if GSC records clicks or impressions for it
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

  // 4. Must not claim conversion tracking is definitely not configured based only on 0 displayed key events
  if (bundle.ga4.keyEventsConfigState === 'ZERO_OR_UNCONFIGURED_UNKNOWN') {
    if (
      /(conversion\s+tracking\s+is\s+not\s+configured|key\s+events\s+are\s+not\s+configured|no\s+key\s+events\s+are\s+configured)/.test(
        fullText,
      ) &&
      !/(cannot|unable|does\s+not\s+prove|either|unknown|or\s+zero|or\s+none|not\s+yet\s+distinguish|whether)/.test(
        fullText,
      )
    ) {
      issues.push('Model stated conversion tracking is unconfigured without noting that 0 cannot distinguish unconfigured from zero events.');
    }
  }

  // 5. Must not assert exact_metrics numbers incorrectly when asked for exact metrics
  if (parsed.category === 'exact_metrics' && bundle.gsc.summary) {
    const clicksStr = String(bundle.gsc.summary.clicks);
    const imprPlain = String(bundle.gsc.summary.impressions);
    const imprComma = bundle.gsc.summary.impressions.toLocaleString('en-US');
    if (/\bclick/.test(parsed.rawQuestion.toLowerCase()) && !fullText.includes(clicksStr)) {
      issues.push(`Direct answer omitted measured GSC clicks (${clicksStr}).`);
    }
    if (
      /\bimpression/.test(parsed.rawQuestion.toLowerCase()) &&
      !fullText.includes(imprPlain) &&
      !fullText.includes(imprComma)
    ) {
      issues.push(`Direct answer omitted measured GSC impressions (${imprComma}).`);
    }
    for (const lp of bundle.ga4.matchedLandingPages) {
      if (!fullText.includes(String(lp.sessions))) {
        issues.push(`Direct answer omitted measured GA4 sessions for ${lp.page} (${lp.sessions}).`);
      }
    }
  }

  // 6. On pure conversion/landing-page questions, ensure we didn't drop into an audit-only answer
  if (parsed.category === 'conversion' && bundle.ga4.landingPages.length > 0) {
    const hasAnyLandingPage = bundle.ga4.landingPages
      .slice(0, 5)
      .some((lp) => fullText.includes(lp.page.toLowerCase()));
    if (!hasAnyLandingPage) {
      issues.push('Conversion answer omitted actual GA4 landing pages.');
    }
    if (
      bundle.ga4.keyEventsConfigState === 'ZERO_OR_UNCONFIGURED_UNKNOWN' &&
      !/(configur|unconfigur|cannot\s+(distinguish|verify|establish|confirm|tell)|does\s+not\s+(prove|establish|confirm)|whether)/.test(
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

  // 7. Reject wrong-format old prompt leakage
  if (/###\s*📊|###\s*🔎|limited to technical seo audit findings/.test(fullText)) {
    issues.push('Model returned legacy audit-only boilerplate.');
  }

  return issues;
}

export function buildDeterministicDiagnosis(
  bundle: InvestigationBundle,
  parsed: ParsedQuestion,
): ModelDiagnosisPayload {
  const rangeLabel = `last ${bundle.rangeDays} days`;
  const gscRange = bundle.gsc.dateRange || rangeLabel;
  const ga4Range = bundle.ga4.dateRange || rangeLabel;
  const measured: string[] = [];
  const likelyExplanations: string[] = [];
  const needsVerification: string[] = [];
  const actions: DiagnosisAction[] = [];

  // Exact metrics report (e.g., Question 1)
  if (parsed.category === 'exact_metrics') {
    const parts: string[] = [];
    if (bundle.gsc.connected) {
      if (bundle.gsc.summary) {
        parts.push(
          `Google Search Console is connected (${bundle.gsc.propertyId || 'selected property'}) and recorded ${bundle.gsc.summary.clicks.toLocaleString('en-US')} clicks and ${bundle.gsc.summary.impressions.toLocaleString('en-US')} impressions (${gscRange}).`,
        );
        measured.push(
          `Search Console (${gscRange}): ${bundle.gsc.summary.clicks.toLocaleString('en-US')} clicks, ${bundle.gsc.summary.impressions.toLocaleString('en-US')} impressions, ${bundle.gsc.summary.ctrPct}% CTR, avg position ${bundle.gsc.summary.position}.`,
        );
      } else {
        parts.push(`Google Search Console is connected (${bundle.gsc.status.state}), but no summary rows were recorded for ${rangeLabel}.`);
      }
    } else {
      parts.push('Google Search Console is not connected for this workspace.');
    }

    if (bundle.ga4.connected) {
      const propLabel = bundle.ga4.propertyName || bundle.ga4.propertyId || 'selected property';
      if (bundle.ga4.hasData) {
        const requestedPaths = parsed.mentionedPaths;
        if (requestedPaths.length > 0) {
          const pageSummaries = requestedPaths.map((reqPath) => {
            const match = bundle.ga4.landingPages.find((lp) => normalizeUrlPath(lp.page) === reqPath);
            if (!match) {
              needsVerification.push(`GA4 landing page ${reqPath} was not found in the stored top ${bundle.ga4.landingPages.length} landing pages for ${ga4Range}.`);
              return `${reqPath}: not present in the stored top landing pages`;
            }
            const keText = match.keyEvents === null ? 'not measured' : `${match.keyEvents} displayed key events`;
            measured.push(`GA4 landing page ${match.page} (${ga4Range}): ${match.sessions} sessions, ${keText} (${match.engagementRatePct}% engagement rate).`);
            return `${match.page}: ${match.sessions} sessions, ${keText}`;
          });
          parts.push(`Google Analytics 4 is connected (${propLabel}, ${ga4Range}): ${pageSummaries.join('; ')}.`);
        } else if (bundle.ga4.totals) {
          const keText = bundle.ga4.totals.keyEvents === null ? 'not measured' : `${bundle.ga4.totals.keyEvents} displayed key events`;
          parts.push(`Google Analytics 4 is connected (${propLabel}, ${ga4Range}) with ${bundle.ga4.totals.sessions.toLocaleString('en-US')} total sessions and ${keText}.`);
          measured.push(`GA4 totals (${ga4Range}): ${bundle.ga4.totals.sessions} sessions, ${bundle.ga4.totals.activeUsers} active users, ${keText}.`);
        }
        if (bundle.ga4.keyEventsConfigState === 'ZERO_OR_UNCONFIGURED_UNKNOWN') {
          needsVerification.push('GA4 reports 0 displayed key events; the current snapshot does not verify whether lead/purchase key events are unconfigured or configured with zero completions.');
        }
      } else {
        parts.push(`Google Analytics 4 is connected (${propLabel}, ${bundle.ga4.status.state}), with no session data in the stored ${rangeLabel} snapshot.`);
      }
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

  // Conversion / landing-page question (e.g., Question 2)
  if (parsed.category === 'conversion') {
    if (!bundle.ga4.connected) {
      return {
        directAnswer: `Google Analytics 4 is ${bundle.ga4.status.state === 'DISCONNECTED' ? 'not connected' : bundle.ga4.status.state.toLowerCase()} for ${bundle.domain}, so landing-page sessions and key events cannot be inspected yet.`,
        measured: [],
        likelyExplanations: [],
        needsVerification: ['Connect GA4 and sync a report snapshot to see landing-page sessions and key events.'],
        actions: [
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
    const topPages = zeroKeyPages.slice(0, 10);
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
        'Likely explanation (needs verification): Either lead/purchase/WhatsApp events are not marked as GA4 key events yet, or events are configured and zero visitors completed them during this window. The GA4 Data API snapshot returns 0 in both cases.',
      );
      needsVerification.push(
        'Open GA4 Admin → Events / Key events and DebugView to confirm whether form submissions, purchases, subscriptions, or WhatsApp clicks are firing and marked as key events.',
      );
    } else if (bundle.ga4.keyEventsConfigState === 'UNSUPPORTED_OR_NOT_MEASURED') {
      needsVerification.push('The keyEvents metric was not reported as supported during the last GA4 sync; verify GA4 property key-event setup.');
    }

    actions.push({
      title: 'Verify GA4 key-event tracking in Admin and DebugView',
      target: `${bundle.domain} GA4 property (${bundle.ga4.propertyName || 'connected'})`,
      reason: 'Before changing landing-page copy or checkout flows, confirm whether 0 displayed key events means tracking is missing or zero conversions occurred.',
      metricToMonitor: 'GA4 keyEvents count for purchase, subscribe, form_submit, and WhatsApp clicks',
      priority: 'HIGH',
      effort: 'LOW',
      reportPath: '/traffic',
    });
    if (topPages.length > 0) {
      actions.push({
        title: `Review conversion path and CTAs on top landing pages (${topPages.slice(0, 3).map((p) => p.page).join(', ')})`,
        target: topPages.slice(0, 3).map((p) => p.page).join(', '),
        reason: 'These pages already receive the highest GA4 session volume and will give the fastest read once key events are verified.',
        metricToMonitor: 'Key events per session on top landing pages (next 28 days)',
        priority: 'MEDIUM',
        effort: 'MEDIUM',
        reportPath: '/traffic',
      });
    }

    const ledBy = topPages.length > 0
      ? ` — led by ${topPages.slice(0, 3).map((p) => `${p.page} (${p.sessions} sessions)`).join(', ')}`
      : '';
    return {
      directAnswer:
        bundle.ga4.hasData
          ? `Google Analytics 4 is connected (${bundle.ga4.propertyName || bundle.ga4.propertyId}, ${ga4Range}) with ${totalSessions} total sessions. ${zeroKeyPages.length} stored landing pages recorded visits with 0 displayed key events${ledBy}.${bundle.ga4.keyEventsConfigState === 'ZERO_OR_UNCONFIGURED_UNKNOWN' ? ' These numbers alone do not establish whether conversion events are configured in GA4 or whether zero key events occurred, so conversion rate cannot be calculated yet.' : ''}`
          : `Google Analytics 4 is connected (${bundle.ga4.propertyName || bundle.ga4.propertyId}, ${bundle.ga4.status.state}), but no landing-page session rows are present in the stored ${rangeLabel} snapshot.`,
      measured,
      likelyExplanations,
      needsVerification,
      actions,
    };
  }

  // Search visibility question (e.g., Question 3 — Panvel page)
  if (parsed.category === 'search_visibility' && bundle.gsc.matchedPages.length > 0) {
    const p = bundle.gsc.matchedPages[0];
    const hasVisibility = p.clicks > 0 || p.impressions > 0;
    measured.push(
      `Search Console (${gscRange}): ${p.path} recorded ${p.clicks} clicks, ${p.impressions} impressions, ${p.ctrPct}% CTR, average position ${p.position}.`,
    );
    for (const extra of bundle.gsc.matchedPages.slice(1, 3)) {
      measured.push(
        `Search Console (${gscRange}): ${extra.path} recorded ${extra.clicks} clicks, ${extra.impressions} impressions, ${extra.ctrPct}% CTR, average position ${extra.position}.`,
      );
    }
    if (p.queries.length > 0) {
      for (const q of p.queries.slice(0, 5)) {
        measured.push(
          `Query driving ${p.path}: "${q.query}" — ${q.clicks} clicks, ${q.impressions} impressions, avg position ${q.position}.`,
        );
      }
      const querySumClicks = p.queries.reduce((s, q) => s + q.clicks, 0);
      if (p.clicks > querySumClicks) {
        needsVerification.push(
          `Search Console anonymized/omitted ${p.clicks - querySumClicks} of ${p.clicks} clicks from the page-level query breakdown (standard GSC privacy thresholding).`,
        );
      }
    } else {
      needsVerification.push(`No non-anonymized QUERY_PAGE rows were returned by Search Console for ${p.path} in ${gscRange}.`);
    }

    const ga4Match = bundle.ga4.landingPages.find((lp) => normalizeUrlPath(lp.page) === p.path);
    if (ga4Match) {
      measured.push(`GA4 (${ga4Range}): ${ga4Match.page} had ${ga4Match.sessions} sessions (${ga4Match.engagementRatePct}% engagement rate).`);
    }

    likelyExplanations.push(
      p.position <= 10
        ? `Likely explanation: ${p.path} already averages position ${p.position} (page 1), so if you do not see it when searching manually, results may vary by personalization, exact wording, or searcher location — or impressions may still be concentrated outside top 3.`
        : `Likely explanation: ${p.path} averages position ${p.position}, which sits below page 1 and limits click-through volume.`,
    );
    if (p.ctrPct < 5 && p.impressions >= 50) {
      likelyExplanations.push(
        `Likely explanation: With ${p.impressions} impressions and ${p.clicks} clicks (${p.ctrPct}% CTR), improving title/meta relevance for the page's core query could lift clicks from existing impressions.`,
      );
    }

    actions.push({
      title: `Strengthen title, meta description, and local proof on ${p.path}`,
      target: p.path,
      reason: `${p.path} already earns ${p.impressions} impressions (${p.clicks} clicks, avg position ${p.position}); sharper snippet copy and locality-specific details can capture more clicks.`,
      metricToMonitor: `GSC clicks, CTR, and average position for ${p.path} (next 28 days)`,
      priority: 'HIGH',
      effort: 'LOW',
      reportPath: '/organic-search',
    });

    return {
      directAnswer: hasVisibility
        ? `${p.path} IS appearing on Google — it is not invisible. In Google Search Console (${gscRange}), it recorded ${p.clicks} clicks and ${p.impressions} impressions (${p.ctrPct}% CTR, average position ${p.position}).`
        : `${p.path} was matched in Search Console (${gscRange}) with 0 recorded clicks and 0 impressions.`,
      measured,
      likelyExplanations,
      needsVerification,
      actions,
    };
  }

  // General / broad diagnosis fallback
  const summaryBits: string[] = [];
  if (bundle.gsc.connected && bundle.gsc.summary) {
    summaryBits.push(`Search Console recorded ${bundle.gsc.summary.clicks} clicks and ${bundle.gsc.summary.impressions.toLocaleString('en-US')} impressions (${gscRange})`);
    measured.push(`GSC (${gscRange}): ${bundle.gsc.summary.clicks} clicks, ${bundle.gsc.summary.impressions.toLocaleString('en-US')} impressions, ${bundle.gsc.summary.ctrPct}% CTR, avg position ${bundle.gsc.summary.position}.`);
  } else {
    needsVerification.push(`Search Console status: ${bundle.gsc.status.state}.`);
  }
  if (bundle.ga4.connected && bundle.ga4.totals) {
    const keText = bundle.ga4.totals.keyEvents === null ? 'key events not measured' : `${bundle.ga4.totals.keyEvents} displayed key events`;
    summaryBits.push(`GA4 recorded ${bundle.ga4.totals.sessions} sessions (${keText}, ${ga4Range})`);
    measured.push(`GA4 (${ga4Range}): ${bundle.ga4.totals.sessions} sessions, ${bundle.ga4.totals.activeUsers} users, ${keText}.`);
    if (bundle.ga4.keyEventsConfigState === 'ZERO_OR_UNCONFIGURED_UNKNOWN') {
      needsVerification.push('GA4 shows 0 displayed key events; verify whether conversion events are configured or zero conversions occurred.');
    }
  } else {
    needsVerification.push(`GA4 status: ${bundle.ga4.status.state}.`);
  }
  if (bundle.audit.healthScore !== null) {
    measured.push(`Website Audit (latest crawl ${bundle.audit.finishedAt?.slice(0, 10) || 'date unknown'}): ${bundle.audit.healthScore}/100 health score across ${bundle.audit.pagesCrawled}/${bundle.audit.pagesDiscovered} pages.`);
  }
  if (bundle.aiVisibility.checked > 0) {
    measured.push(`AI Visibility (sampled scan ${bundle.aiVisibility.scanDate?.slice(0, 10) || 'unknown'}): ${bundle.aiVisibility.cited}/${bundle.aiVisibility.checked} checks (${bundle.aiVisibility.citationRatePct}%) across ${bundle.aiVisibility.byProvider.map((p) => `${p.provider} ${p.cited}/${p.checked}`).join(', ')}.`);
  } else {
    needsVerification.push('No completed AI Visibility scan is available yet.');
  }
  if (bundle.competitors.competitors.length > 0) {
    measured.push(`Tracked competitors: ${bundle.competitors.competitors.map((c) => `${c.domain} (${c.pagesCrawled}/${c.pagesDiscovered} pages crawled${c.healthScore != null ? `, score ${c.healthScore}` : ''})`).join(', ')}.`);
  } else {
    needsVerification.push('No competitors are tracked yet.');
  }

  if (bundle.gsc.strikingQueries.length > 0) {
    const sq = bundle.gsc.strikingQueries[0];
    likelyExplanations.push(`Likely explanation (medium confidence): High-impression queries such as "${sq.query}" (${sq.impressions} impressions, avg position ${sq.position}) are sitting just off the top spots, limiting organic clicks.`);
    actions.push({
      title: `Optimize landing page and title for "${sq.query}"`,
      target: bundle.domain,
      reason: `"${sq.query}" has ${sq.impressions} impressions at avg position ${sq.position} with ${sq.clicks} clicks.`,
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

  return {
    directAnswer: summaryBits.length > 0
      ? `For ${bundle.domain} (${rangeLabel}): ${summaryBits.join('; ')}.`
      : `Limited live metrics are currently stored for ${bundle.domain}; check connector statuses below.`,
    measured,
    likelyExplanations,
    needsVerification: [...needsVerification, ...bundle.unknowns].slice(0, 6),
    actions: actions.slice(0, 5),
  };
}
