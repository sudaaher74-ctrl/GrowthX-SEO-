import { normalizeUrl } from './url/url-normalizer';
import { registrableDomain, sameRegistrableDomain } from './url/registrable-domain';

export type ParameterRole =
  | 'content_changing'
  | 'form_prefill'
  | 'product_variant'
  | 'sorting'
  | 'filtering'
  | 'pagination'
  | 'attribution_tracking'
  | 'unknown';

export interface ParameterAssessment {
  key: string;
  value: string;
  role: ParameterRole;
  preservesUsefulBehavior: boolean;
  createsDuplicateCrawlRisk: boolean;
  explanation: string;
}

export interface UrlParameterAnalysis {
  url: string;
  hasParameters: boolean;
  parameters: ParameterAssessment[];
  dominantRole: ParameterRole | 'none';
  isFormPrefillUrl: boolean;
  isIntentionalConsolidationCandidate: boolean;
  recommendedHandling: string;
}

export type CanonicalClassification =
  | 'SELF_REFERENCING'
  | 'INTENTIONAL_ALTERNATE'
  | 'INTENTIONAL_FORM_PREFILL_CANONICAL'
  | 'CONFLICTING_MULTIPLE'
  | 'MISSING'
  | 'POINTS_TO_REDIRECT'
  | 'POINTS_TO_ERROR'
  | 'POINTS_TO_UNRELATED'
  | 'CANONICAL_LOOP'
  | 'CROSS_DOMAIN'
  | 'HOST_OR_PROTOCOL_DISAGREEMENT';

export interface CanonicalAnalysis {
  requestedUrl: string;
  finalUrl: string;
  declaredHtmlCanonicals: string[];
  declaredHeaderCanonical: string | null;
  effectiveCanonical: string | null;
  classification: CanonicalClassification;
  hostConsistency: {
    requestedHost: string;
    finalHost: string;
    canonicalHost: string | null;
    wwwMismatch: boolean;
    protocolMismatch: boolean;
    hasHostDisagreement: boolean;
  };
  isExpectedBehavior: boolean;
  explanation: string;
  recommendedAction: string;
}

export interface CrawlTrapVerdict {
  isTrap: boolean;
  reason?: 'calendar_archive_trap' | 'repeating_path_segments' | 'faceted_parameter_explosion' | 'excessive_pagination_depth' | 'excessive_url_length' | 'excessive_path_depth';
  explanation?: string;
}

const TRACKING_KEYS = /^(?:utm_[a-z0-9_]+|gclid|gclsrc|dclid|fbclid|msclkid|mc_cid|mc_eid|igshid|ttclid|twclid|yclid|ref|referrer|_ga|_gl|vero_id|vero_conv|hsa_[a-z0-9_]+|s_kwcid|wickedid|srsltid|pr_prod_strat|pr_rec_id|pr_ref_pid|pr_seq)$/i;
const SORT_KEYS = /^(?:sort|sort_by|sortby|order|orderby|order_by|dir|direction)$/i;
const FILTER_KEYS = /^(?:filter(?:\.[a-z0-9_-]+)?|min_price|max_price|price_min|price_max|price_range|rating|brand|brands|in_stock|availability|discount|attr_[a-z0-9_]+|facet_[a-z0-9_]+|tag|tags|q|s|search|query|keyword)$/i;
const VARIANT_KEYS = /^(?:variant|variant_id|sku|size|color|colour|pack|weight|volume|finish|material|flavor|flavour|option|style|model|currency)$/i;
const PAGINATION_KEYS = /^(?:page|p|pg|paged|offset|cursor|after|before|start|limit|per_page|page_size)$/i;
const FORM_PREFILL_KEYS = /^(?:location|city|area|branch|office|service|services|project|projects|subject|topic|inquiry|enquiry|interest|plan|package|department|type|source_page|from_page|product_name|quote_for)$/i;
const CONTENT_CHANGING_KEYS = /^(?:id|item|product|product_id|category|cat|collection|lang|locale|hl|country|region|article|post|slug|view|tab)$/i;
const FORM_PATH_RE = /\/(?:contact|contact-us|enquire|enquiry|inquire|inquiry|quote|request-a-quote|rfq|book|booking|appointment|consultation|get-in-touch|schedule)(?:\/|$)/i;

/**
 * Classifies query parameters on a URL without stripping meaningful parameters
 * or treating useful form-prefill parameters as broken duplicates.
 */
export function analyzeUrlParameters(rawUrl: string): UrlParameterAnalysis {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return {
      url: rawUrl,
      hasParameters: false,
      parameters: [],
      dominantRole: 'none',
      isFormPrefillUrl: false,
      isIntentionalConsolidationCandidate: false,
      recommendedHandling: 'Invalid URL syntax.',
    };
  }

  const entries = Array.from(parsed.searchParams.entries());
  if (entries.length === 0) {
    return {
      url: rawUrl,
      hasParameters: false,
      parameters: [],
      dominantRole: 'none',
      isFormPrefillUrl: false,
      isIntentionalConsolidationCandidate: false,
      recommendedHandling: 'Clean parameter-free URL.',
    };
  }

  const isContactOrFormPath = FORM_PATH_RE.test(parsed.pathname);
  const parameters: ParameterAssessment[] = entries.map(([key, value]) => {
    if (TRACKING_KEYS.test(key)) {
      return {
        key,
        value,
        role: 'attribution_tracking',
        preservesUsefulBehavior: true,
        createsDuplicateCrawlRisk: true,
        explanation: `Attribution/tracking parameter "${key}" does not alter main page content.`,
      };
    }
    if (isContactOrFormPath && (FORM_PREFILL_KEYS.test(key) || CONTENT_CHANGING_KEYS.test(key))) {
      return {
        key,
        value,
        role: 'form_prefill',
        preservesUsefulBehavior: true,
        createsDuplicateCrawlRisk: true,
        explanation: `Form-prefill parameter "${key}=${value}" pre-populates inquiry context on ${parsed.pathname}. Preserve UX; consolidate indexing via canonical to ${parsed.pathname}.`,
      };
    }
    if (FORM_PREFILL_KEYS.test(key) && isContactOrFormPath) {
      return {
        key,
        value,
        role: 'form_prefill',
        preservesUsefulBehavior: true,
        createsDuplicateCrawlRisk: true,
        explanation: `Form-prefill parameter "${key}" pre-populates form fields.`,
      };
    }
    if (SORT_KEYS.test(key)) {
      return {
        key,
        value,
        role: 'sorting',
        preservesUsefulBehavior: true,
        createsDuplicateCrawlRisk: true,
        explanation: `Sorting parameter "${key}" reorders existing items without creating unique topic intent.`,
      };
    }
    if (FILTER_KEYS.test(key)) {
      return {
        key,
        value,
        role: 'filtering',
        preservesUsefulBehavior: true,
        createsDuplicateCrawlRisk: true,
        explanation: `Filtering/search parameter "${key}" subsets results and can create crawl-budget permutations.`,
      };
    }
    if (VARIANT_KEYS.test(key)) {
      return {
        key,
        value,
        role: 'product_variant',
        preservesUsefulBehavior: true,
        createsDuplicateCrawlRisk: true,
        explanation: `Product variant selector "${key}=${value}" selects a specific variant/SKU.`,
      };
    }
    if (PAGINATION_KEYS.test(key)) {
      return {
        key,
        value,
        role: 'pagination',
        preservesUsefulBehavior: true,
        createsDuplicateCrawlRisk: false,
        explanation: `Pagination parameter "${key}=${value}" navigates sequential listing pages.`,
      };
    }
    if (CONTENT_CHANGING_KEYS.test(key)) {
      return {
        key,
        value,
        role: 'content_changing',
        preservesUsefulBehavior: true,
        createsDuplicateCrawlRisk: false,
        explanation: `Content-selecting parameter "${key}=${value}" may render distinct primary content.`,
      };
    }
    if (FORM_PREFILL_KEYS.test(key)) {
      return {
        key,
        value,
        role: 'form_prefill',
        preservesUsefulBehavior: true,
        createsDuplicateCrawlRisk: true,
        explanation: `Context parameter "${key}=${value}" may prefill form or regional view.`,
      };
    }
    return {
      key,
      value,
      role: 'unknown',
      preservesUsefulBehavior: true,
      createsDuplicateCrawlRisk: false,
      explanation: `Unclassified query parameter "${key}"; verify content equivalence before consolidating.`,
    };
  });

  const priorityOrder: ParameterRole[] = [
    'form_prefill',
    'content_changing',
    'product_variant',
    'pagination',
    'filtering',
    'sorting',
    'attribution_tracking',
    'unknown',
  ];
  const dominantRole =
    priorityOrder.find((role) => parameters.some((p) => p.role === role)) ?? 'unknown';
  const isFormPrefillUrl = isContactOrFormPath && parameters.every((p) => p.role === 'form_prefill' || p.role === 'attribution_tracking');
  const isIntentionalConsolidationCandidate =
    isFormPrefillUrl ||
    parameters.every((p) =>
      ['form_prefill', 'sorting', 'filtering', 'product_variant', 'attribution_tracking'].includes(p.role),
    );

  const recommendedHandling = isFormPrefillUrl
    ? `Keep ${parsed.pathname}?${parsed.searchParams.toString()} working without redirecting away (so form prefill UX stays intact), ensure <link rel="canonical" href="${parsed.origin}${parsed.pathname}"> is set, and avoid listing parameterized contact URLs in XML sitemaps.`
    : dominantRole === 'sorting' || dominantRole === 'filtering' || dominantRole === 'attribution_tracking'
      ? `Consolidate with a canonical pointing to the base clean URL (${parsed.origin}${parsed.pathname}) and keep parameterized variants out of XML sitemaps.`
      : dominantRole === 'product_variant'
        ? 'Use a canonical to the primary product URL unless variants target distinct search queries with unique content and schema.'
        : 'Keep parameter intact until content equivalence with the base URL is verified.';

  return {
    url: rawUrl,
    hasParameters: true,
    parameters,
    dominantRole,
    isFormPrefillUrl,
    isIntentionalConsolidationCandidate,
    recommendedHandling,
  };
}

/**
 * Parses an HTTP `Link` response header for `rel="canonical"`.
 * Example: `Link: <https://example.com/page>; rel="canonical"`
 */
export function extractHttpHeaderCanonical(headers?: Record<string, string | undefined>, baseUrl?: string): string | null {
  if (!headers) return null;
  const raw = headers['link'] || headers['Link'];
  if (!raw) return null;
  const parts = raw.split(',');
  for (const part of parts) {
    const match = /<([^>]+)>/.exec(part);
    if (!match) continue;
    if (/;\s*rel\s*=\s*(?:"[^"]*\bcanonical\b[^"]*"|canonical\b)/i.test(part)) {
      try {
        return baseUrl ? new URL(match[1].trim(), baseUrl).toString() : match[1].trim();
      } catch {
        return match[1].trim();
      }
    }
  }
  return null;
}

/**
 * Independently verifies requested URL, redirect chain, final URL, HTTP Link
 * canonical, HTML canonical(s), host/protocol consistency, and target status.
 */
export function analyzeCanonicalAndHost(input: {
  requestedUrl: string;
  finalUrl: string;
  htmlCanonicals: string[];
  headerCanonical?: string | null;
  /** Optional known crawl status map: normalizedUrl -> { statusCode, canonicalTarget } */
  knownTargets?: Map<string, { statusCode?: number; canonicalTarget?: string | null }>;
}): CanonicalAnalysis {
  const reqParsed = safeParseUrl(input.requestedUrl);
  const finalParsed = safeParseUrl(input.finalUrl);
  const requestedHost = reqParsed?.hostname.toLowerCase() ?? '';
  const finalHost = finalParsed?.hostname.toLowerCase() ?? '';

  const normalizedHtml = Array.from(
    new Set(
      (input.htmlCanonicals || [])
        .map((c) => resolveAndNormalize(c, input.finalUrl))
        .filter((c): c is string => Boolean(c)),
    ),
  );
  const normalizedHeader = input.headerCanonical ? resolveAndNormalize(input.headerCanonical, input.finalUrl) : null;
  const allDistinct = Array.from(
    new Set([...normalizedHtml, ...(normalizedHeader ? [normalizedHeader] : [])]),
  );

  const effectiveCanonical = normalizedHeader ?? (normalizedHtml.length > 0 ? normalizedHtml[normalizedHtml.length - 1] : null);
  const canonParsed = effectiveCanonical ? safeParseUrl(effectiveCanonical) : null;
  const canonicalHost = canonParsed?.hostname.toLowerCase() ?? null;

  const bareFinalHost = finalHost.replace(/^www\./, '');
  const bareCanonHost = canonicalHost ? canonicalHost.replace(/^www\./, '') : null;
  const wwwMismatch = Boolean(canonicalHost && bareCanonHost === bareFinalHost && canonicalHost !== finalHost);
  const protocolMismatch = Boolean(
    canonParsed && finalParsed && bareCanonHost === bareFinalHost && canonParsed.protocol !== finalParsed.protocol,
  );
  const hasHostDisagreement = wwwMismatch || protocolMismatch;

  const hostConsistency = {
    requestedHost,
    finalHost,
    canonicalHost,
    wwwMismatch,
    protocolMismatch,
    hasHostDisagreement,
  };

  if (allDistinct.length === 0) {
    return {
      requestedUrl: input.requestedUrl,
      finalUrl: input.finalUrl,
      declaredHtmlCanonicals: normalizedHtml,
      declaredHeaderCanonical: normalizedHeader,
      effectiveCanonical: null,
      classification: 'MISSING',
      hostConsistency,
      isExpectedBehavior: false,
      explanation: 'Neither an HTML <link rel="canonical"> tag nor an HTTP Link canonical header was found.',
      recommendedAction: `Add a self-referencing <link rel="canonical" href="${input.finalUrl}"> tag on primary indexable pages.`,
    };
  }

  if (allDistinct.length > 1) {
    return {
      requestedUrl: input.requestedUrl,
      finalUrl: input.finalUrl,
      declaredHtmlCanonicals: normalizedHtml,
      declaredHeaderCanonical: normalizedHeader,
      effectiveCanonical,
      classification: 'CONFLICTING_MULTIPLE',
      hostConsistency,
      isExpectedBehavior: false,
      explanation: `Page declares ${allDistinct.length} conflicting canonical URLs (${allDistinct.join(' vs ')}). Search engines may ignore conflicting canonical hints.`,
      recommendedAction: 'Output exactly one authoritative canonical URL per page and align HTML and HTTP Link headers.',
    };
  }

  const normFinal = normalizeUrl(input.finalUrl);
  const normCanon = normalizeUrl(effectiveCanonical!);

  // Cross-domain canonical check
  if (!sameRegistrableDomain(effectiveCanonical!, input.finalUrl)) {
    return {
      requestedUrl: input.requestedUrl,
      finalUrl: input.finalUrl,
      declaredHtmlCanonicals: normalizedHtml,
      declaredHeaderCanonical: normalizedHeader,
      effectiveCanonical,
      classification: 'CROSS_DOMAIN',
      hostConsistency,
      isExpectedBehavior: false,
      explanation: `Canonical points to a different domain (${registrableDomain(effectiveCanonical!)}) than the served URL (${registrableDomain(input.finalUrl)}). Note: a canonical is a strong hint, not a confirmed Google index exclusion.`,
      recommendedAction: 'Confirm whether cross-domain syndication is intentional; otherwise point the canonical to your own domain.',
    };
  }

  // Host (www vs non-www) or protocol (http vs https) disagreement on the same path
  if (hasHostDisagreement && canonParsed && finalParsed && stripSlash(canonParsed.pathname) === stripSlash(finalParsed.pathname)) {
    return {
      requestedUrl: input.requestedUrl,
      finalUrl: input.finalUrl,
      declaredHtmlCanonicals: normalizedHtml,
      declaredHeaderCanonical: normalizedHeader,
      effectiveCanonical,
      classification: 'HOST_OR_PROTOCOL_DISAGREEMENT',
      hostConsistency,
      isExpectedBehavior: false,
      explanation: `Served URL (${input.finalUrl}) disagrees with its declared canonical (${effectiveCanonical}) on ${wwwMismatch ? 'www vs non-www host' : 'HTTP vs HTTPS protocol'}.`,
      recommendedAction: 'Standardize 301 host/HTTPS redirects and template canonical tags to emit the exact same preferred host and HTTPS scheme.',
    };
  }

  // Exact self-referencing canonical
  if (normFinal && normCanon && normFinal === normCanon) {
    return {
      requestedUrl: input.requestedUrl,
      finalUrl: input.finalUrl,
      declaredHtmlCanonicals: normalizedHtml,
      declaredHeaderCanonical: normalizedHeader,
      effectiveCanonical,
      classification: 'SELF_REFERENCING',
      hostConsistency,
      isExpectedBehavior: true,
      explanation: 'Page declares a valid self-referencing canonical URL matching the final served URL.',
      recommendedAction: 'No change needed.',
    };
  }

  // Check target outcome in known crawl map (redirect, error, or loop)
  if (input.knownTargets && normCanon) {
    const targetInfo = input.knownTargets.get(normCanon);
    if (targetInfo?.statusCode && targetInfo.statusCode >= 400) {
      return {
        requestedUrl: input.requestedUrl,
        finalUrl: input.finalUrl,
        declaredHtmlCanonicals: normalizedHtml,
        declaredHeaderCanonical: normalizedHeader,
        effectiveCanonical,
        classification: 'POINTS_TO_ERROR',
        hostConsistency,
        isExpectedBehavior: false,
        explanation: `Canonical target (${effectiveCanonical}) returned HTTP ${targetInfo.statusCode}.`,
        recommendedAction: 'Update the canonical tag to point to a live HTTP 200 URL.',
      };
    }
    if (targetInfo?.statusCode && targetInfo.statusCode >= 300 && targetInfo.statusCode < 400) {
      return {
        requestedUrl: input.requestedUrl,
        finalUrl: input.finalUrl,
        declaredHtmlCanonicals: normalizedHtml,
        declaredHeaderCanonical: normalizedHeader,
        effectiveCanonical,
        classification: 'POINTS_TO_REDIRECT',
        hostConsistency,
        isExpectedBehavior: false,
        explanation: `Canonical target (${effectiveCanonical}) redirects (HTTP ${targetInfo.statusCode}).`,
        recommendedAction: 'Point the canonical directly to the final HTTP 200 destination URL.',
      };
    }
    if (targetInfo?.canonicalTarget && normalizeUrl(targetInfo.canonicalTarget) === normFinal) {
      return {
        requestedUrl: input.requestedUrl,
        finalUrl: input.finalUrl,
        declaredHtmlCanonicals: normalizedHtml,
        declaredHeaderCanonical: normalizedHeader,
        effectiveCanonical,
        classification: 'CANONICAL_LOOP',
        hostConsistency,
        isExpectedBehavior: false,
        explanation: `Canonical loop detected: ${input.finalUrl} <-> ${effectiveCanonical}.`,
        recommendedAction: 'Break the canonical loop so one authoritative URL self-canonicalizes.',
      };
    }
  }

  // Parameterized URL canonicalizing cleanly to its base path (e.g., /contact?location=Mumbai -> /contact)
  const paramAnalysis = analyzeUrlParameters(input.finalUrl);
  if (
    paramAnalysis.hasParameters &&
    canonParsed &&
    finalParsed &&
    stripSlash(canonParsed.pathname) === stripSlash(finalParsed.pathname) &&
    !canonParsed.search
  ) {
    if (paramAnalysis.isFormPrefillUrl) {
      return {
        requestedUrl: input.requestedUrl,
        finalUrl: input.finalUrl,
        declaredHtmlCanonicals: normalizedHtml,
        declaredHeaderCanonical: normalizedHeader,
        effectiveCanonical,
        classification: 'INTENTIONAL_FORM_PREFILL_CANONICAL',
        hostConsistency,
        isExpectedBehavior: true,
        explanation: `Parameterized form-prefill URL (${input.finalUrl}) intentionally consolidates to base form page ${effectiveCanonical}. Useful form behavior is preserved without creating duplicate search targets.`,
        recommendedAction: 'No redirect needed — preserve form-prefill query parameters and keep this canonical consolidation.',
      };
    }
    if (paramAnalysis.isIntentionalConsolidationCandidate) {
      return {
        requestedUrl: input.requestedUrl,
        finalUrl: input.finalUrl,
        declaredHtmlCanonicals: normalizedHtml,
        declaredHeaderCanonical: normalizedHeader,
        effectiveCanonical,
        classification: 'INTENTIONAL_ALTERNATE',
        hostConsistency,
        isExpectedBehavior: true,
        explanation: `Parameterized URL (${paramAnalysis.dominantRole}) declares its base URL (${effectiveCanonical}) as canonical. This is standard consolidation behavior.`,
        recommendedAction: 'Keep this canonical consolidation and omit parameterized variants from XML sitemaps.',
      };
    }
  }

  return {
    requestedUrl: input.requestedUrl,
    finalUrl: input.finalUrl,
    declaredHtmlCanonicals: normalizedHtml,
    declaredHeaderCanonical: normalizedHeader,
    effectiveCanonical,
    classification: 'INTENTIONAL_ALTERNATE',
    hostConsistency,
    isExpectedBehavior: false,
    explanation: `Page declares another URL (${effectiveCanonical}) as its canonical hint. Confirm this consolidation is intentional; a canonical tag alone does not guarantee Google excluded this URL.`,
    recommendedAction: 'Verify in Google Search Console URL Inspection whether Google selected the intended canonical URL.',
  };
}

/**
 * Detects infinite crawl traps before enqueuing URLs into the crawl frontier.
 */
export function detectCrawlTrap(rawUrl: string, options: { maxPaginationPage?: number; maxPathSegments?: number } = {}): CrawlTrapVerdict {
  const maxPage = options.maxPaginationPage ?? 100;
  const maxSegments = options.maxPathSegments ?? 12;

  if (rawUrl.length > 2048) {
    return { isTrap: true, reason: 'excessive_url_length', explanation: `URL length (${rawUrl.length}) exceeds 2048 characters.` };
  }

  const parsed = safeParseUrl(rawUrl);
  if (!parsed) return { isTrap: false };

  const segments = parsed.pathname.split('/').filter(Boolean);
  if (segments.length > maxSegments) {
    return { isTrap: true, reason: 'excessive_path_depth', explanation: `Path depth (${segments.length} segments) exceeds cap (${maxSegments}).` };
  }

  // Repeating path segments trap: e.g. /shop/milk/shop/milk or /a/b/a/b/a/b
  const segCounts = new Map<string, number>();
  for (const s of segments) {
    const low = s.toLowerCase();
    const count = (segCounts.get(low) ?? 0) + 1;
    segCounts.set(low, count);
    if (count >= 3) {
      return {
        isTrap: true,
        reason: 'repeating_path_segments',
        explanation: `Path segment "${s}" repeats ${count} times, indicating a relative-link / rewrite loop.`,
      };
    }
  }

  // Calendar / infinite future-past date archive trap
  const dateMatch = /\/(19\d{2}|20\d{2}|21\d{2})\/(\d{1,2})(?:\/(\d{1,2}))?/.exec(parsed.pathname);
  if (dateMatch) {
    const year = Number(dateMatch[1]);
    const currentYear = new Date().getFullYear();
    if (year < 1995 || year > currentYear + 2) {
      return {
        isTrap: true,
        reason: 'calendar_archive_trap',
        explanation: `Calendar archive URL references implausible year ${year}.`,
      };
    }
  }

  // Excessive pagination trap (?page=150 or /page/150)
  const pathPageMatch = /\/page\/(\d+)(?:\/|$)/i.exec(parsed.pathname);
  if (pathPageMatch && Number(pathPageMatch[1]) > maxPage) {
    return {
      isTrap: true,
      reason: 'excessive_pagination_depth',
      explanation: `Pagination path depth (${pathPageMatch[1]}) exceeds crawl safety cap (${maxPage}).`,
    };
  }
  const queryPage = parsed.searchParams.get('page') ?? parsed.searchParams.get('paged');
  if (queryPage && /^\d+$/.test(queryPage) && Number(queryPage) > maxPage) {
    return {
      isTrap: true,
      reason: 'excessive_pagination_depth',
      explanation: `Pagination query parameter page=${queryPage} exceeds cap (${maxPage}).`,
    };
  }

  // Faceted/filter combinatorial parameter explosion
  let facetParamCount = 0;
  const paramKeys = new Map<string, number>();
  parsed.searchParams.forEach((_, k) => {
    const low = k.toLowerCase();
    paramKeys.set(low, (paramKeys.get(low) ?? 0) + 1);
    if (FILTER_KEYS.test(low) || SORT_KEYS.test(low)) facetParamCount++;
  });
  if (facetParamCount >= 5 || Array.from(paramKeys.values()).some((c) => c >= 4)) {
    return {
      isTrap: true,
      reason: 'faceted_parameter_explosion',
      explanation: `URL combines ${facetParamCount} filter/sort query parameters, indicating a faceted crawl trap.`,
    };
  }

  return { isTrap: false };
}

function safeParseUrl(raw: string): URL | null {
  try {
    return new URL(raw);
  } catch {
    return null;
  }
}

function resolveAndNormalize(href: string, base: string): string | null {
  try {
    const resolved = new URL(href.trim(), base).toString();
    return normalizeUrl(resolved) || resolved;
  } catch {
    return null;
  }
}

function stripSlash(p: string): string {
  return p.length > 1 ? p.replace(/\/+$/, '') : p;
}
