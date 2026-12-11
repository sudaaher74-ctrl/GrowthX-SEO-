export type IssueSeverity = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW' | 'ADVISORY' | 'INFORMATIONAL';
export type IssueConfidence = 'CONFIRMED' | 'LIKELY' | 'ADVISORY' | 'NEEDS_VERIFICATION' | 'UNKNOWN';

export interface IssueRuleDefinition {
  id: string;
  severity: IssueSeverity;
  weight: number;
  confidence: IssueConfidence;
  appliesTo: string[];
  exclusions: string[];
  title: string;
  justification?: string;
  severityRationale: string;
  fixSteps: string[];
}

export const SEVERITY_WEIGHTS: Record<IssueSeverity, number> = {
  CRITICAL: 20,
  HIGH: 8,
  MEDIUM: 3,
  LOW: 1,
  ADVISORY: 0,
  INFORMATIONAL: 0,
};

/**
 * Approximate Google SERP title/snippet pixel width using proportional character widths
 * (narrow chars like i/l/t ~4.5px, wide chars like W/M ~13px, uppercase ~11px, default ~9px).
 */
export function estimatePixelWidth(text: string, fontSizePx: 20 | 14 = 20): number {
  const scale = fontSizePx / 20;
  let px = 0;
  for (const ch of text) {
    if ('ijlI1.,!|:\'"` '.includes(ch)) px += 4.8 * scale;
    else if ('ftkr()[]{}'.includes(ch)) px += 6.2 * scale;
    else if ('mwMW@#%&'.includes(ch)) px += 13.5 * scale;
    else if (ch >= 'A' && ch <= 'Z') px += 11.0 * scale;
    else px += 9.2 * scale;
  }
  return Math.round(px);
}

export const TITLE_MAX_PX = 580;
export const META_DESC_MAX_PX = 920;

export const UTILITY_PATH_RE =
  /\/(?:cart|checkout|account|login|register|sign-in|signup|app|admin|dashboard|search|wallet|wishlist|thank-you)(?:\/|$)/i;

export const SKIPPED_DISCOVERY_PARAM_RE =
  /^(?:brand|category|sort|sort_by|service|location|project|minDiscount|variant|filter.*|utm_.*|gclid|fbclid|msclkid)$/i;

export function isDiscoveryParameterVariant(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    for (const key of parsed.searchParams.keys()) {
      if (SKIPPED_DISCOVERY_PARAM_RE.test(key)) return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function sameNormalizedCanonicalTarget(a: string, b: string): boolean {
  try {
    const ua = new URL(a);
    const ub = new URL(b);
    const hostA = ua.hostname.toLowerCase().replace(/^www\./, '');
    const hostB = ub.hostname.toLowerCase().replace(/^www\./, '');
    const pathA = (ua.pathname.replace(/\/+$/, '') || '/');
    const pathB = (ub.pathname.replace(/\/+$/, '') || '/');
    return hostA === hostB && pathA === pathB && ua.search === ub.search;
  } catch {
    return false;
  }
}

export function isUtilityOrParameterizedUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (UTILITY_PATH_RE.test(parsed.pathname)) return true;
    if (parsed.search && parsed.search.length > 1) return true;
    return false;
  } catch {
    return UTILITY_PATH_RE.test(rawUrl);
  }
}

export const ISSUE_RULES_CONFIG: Record<string, IssueRuleDefinition> = {
  FETCH_FAILED: {
    id: 'FETCH_FAILED',
    severity: 'HIGH',
    weight: 8,
    confidence: 'CONFIRMED',
    appliesTo: ['all'],
    exclusions: ['single_attempt_only', 'crawler_cancelled'],
    title: 'Page could not be fetched across repeated attempts',
    severityRationale: 'High (weight 8): confirmed unreachable across multiple attempts.',
    fixSteps: ['Verify origin availability and DNS/TLS health from an external check.', 'Re-run the crawl after confirming uptime.'],
  },
  NOINDEX_ON_COMMERCIAL_PAGE: {
    id: 'NOINDEX_ON_COMMERCIAL_PAGE',
    severity: 'HIGH',
    weight: 8,
    confidence: 'CONFIRMED',
    appliesTo: ['product', 'category', 'service', 'homepage', 'sitemap', 'nav_linked'],
    exclusions: ['utility_page'],
    title: 'Important commercial or nav-linked page is marked noindex',
    severityRationale: 'High (weight 8): commercial/nav-linked page instructs search engines not to index it.',
    fixSteps: ['Remove noindex from <meta name="robots"> or X-Robots-Tag if this page should rank.', 'Verify in Google Search Console URL Inspection.'],
  },
  MISSING_TITLE: {
    id: 'MISSING_TITLE',
    severity: 'HIGH',
    weight: 8,
    confidence: 'CONFIRMED',
    appliesTo: ['primary_indexable'],
    exclusions: ['utility_page', 'noindex', 'canonicalized_away'],
    title: 'Page is missing a <title> tag',
    severityRationale: 'High (weight 8): primary indexable page has no <title> element.',
    fixSteps: ['Add a unique, descriptive <title> element in the document <head>.'],
  },
  LONG_TITLE: {
    id: 'LONG_TITLE',
    severity: 'LOW',
    weight: 1,
    confidence: 'LIKELY',
    appliesTo: ['primary_indexable'],
    exclusions: ['utility_page', 'noindex', 'canonicalized_away'],
    title: 'Title exceeds ~580px SERP display width',
    severityRationale: 'Low (weight 1): title may truncate in Google results past ~580px.',
    fixSteps: ['Place primary keywords within the first ~580px of the title.'],
  },
  MISSING_META_DESCRIPTION: {
    id: 'MISSING_META_DESCRIPTION',
    severity: 'MEDIUM',
    weight: 3,
    confidence: 'LIKELY',
    appliesTo: ['primary_indexable'],
    exclusions: ['utility_page', 'noindex', 'canonicalized_away'],
    title: 'Page is missing a meta description',
    severityRationale: 'Medium (weight 3): primary page lacks a meta description snippet hint.',
    fixSteps: ['Write a concise summary (~700–920px / 120–155 chars) reflecting the page content.'],
  },
  LONG_META_DESCRIPTION: {
    id: 'LONG_META_DESCRIPTION',
    severity: 'LOW',
    weight: 1,
    confidence: 'ADVISORY',
    appliesTo: ['primary_indexable'],
    exclusions: ['utility_page', 'noindex', 'canonicalized_away'],
    title: 'Meta description exceeds ~920px SERP display width',
    severityRationale: 'Low (weight 1): description may truncate in search snippets past ~920px.',
    fixSteps: ['Front-load key information within ~920px.'],
  },
  MULTIPLE_TITLE_TAGS: {
    id: 'MULTIPLE_TITLE_TAGS',
    severity: 'HIGH',
    weight: 8,
    confidence: 'CONFIRMED',
    appliesTo: ['primary_indexable'],
    exclusions: ['utility_page'],
    title: 'Multiple <title> elements detected',
    severityRationale: 'High (weight 8) in raw HTML; Medium (weight 3) when second tag appears only after JS rendering.',
    fixSteps: ['Ensure only one <title> element is rendered in <head> across SSR and client hydration.'],
  },
  MULTIPLE_META_DESCRIPTIONS: {
    id: 'MULTIPLE_META_DESCRIPTIONS',
    severity: 'HIGH',
    weight: 8,
    confidence: 'CONFIRMED',
    appliesTo: ['primary_indexable'],
    exclusions: ['utility_page'],
    title: 'Multiple meta description tags detected',
    severityRationale: 'High (weight 8) in raw HTML; Medium (weight 3) when duplicate appears only after JS rendering.',
    fixSteps: ['Deduplicate <meta name="description"> tags in your layout/head manager.'],
  },
  THIN_CONTENT: {
    id: 'THIN_CONTENT',
    severity: 'LOW',
    weight: 1,
    confidence: 'LIKELY',
    appliesTo: ['product', 'service', 'blog'],
    exclusions: ['utility_page', 'noindex', 'duplicate_cluster', 'gallery'],
    title: 'Body copy is below template median',
    severityRationale: 'Low (weight 1): page copy is notably lighter than comparable pages on the same template.',
    fixSteps: ['Compare against stronger pages of the same template and add missing buyer details.'],
  },
  CANONICAL_POINTS_ELSEWHERE: {
    id: 'CANONICAL_POINTS_ELSEWHERE',
    severity: 'MEDIUM',
    weight: 3,
    confidence: 'CONFIRMED',
    appliesTo: ['primary_indexable'],
    exclusions: ['utility_page', 'normalized_self_equivalent'],
    title: 'Canonical points to a different content URL',
    severityRationale: 'Medium (weight 3): commercial/content page canonicalizes to another distinct URL.',
    fixSteps: ['Verify whether consolidation is intentional; otherwise set a self-referencing canonical.'],
  },
  CANONICAL_HOST_MISMATCH: {
    id: 'CANONICAL_HOST_MISMATCH',
    severity: 'LOW',
    weight: 1,
    confidence: 'CONFIRMED',
    appliesTo: ['all'],
    exclusions: [],
    title: 'Canonical host form (www vs apex) differs from crawled host',
    severityRationale: 'Low (weight 1): informational host-form mismatch; does not make the page non-indexable.',
    fixSteps: ['Ensure internal links, sitemaps, and redirects consistently use your preferred host (www or apex).'],
  },
  SCHEMA_PRODUCT_OFFERS: {
    id: 'SCHEMA_PRODUCT_OFFERS',
    severity: 'MEDIUM',
    weight: 3,
    confidence: 'CONFIRMED',
    appliesTo: ['product_with_visible_price'],
    exclusions: ['b2b_quote_only', 'no_visible_price'],
    title: 'Product with visible price lacks Offer structured data',
    severityRationale: 'Medium (weight 3): page displays a retail price without matching Product Offer JSON-LD.',
    fixSteps: ['Add Offer structured data matching the exact price and availability shown on the page.'],
  },
  NO_STRUCTURED_DATA_ECOMMERCE: {
    id: 'NO_STRUCTURED_DATA_ECOMMERCE',
    severity: 'MEDIUM',
    weight: 3,
    confidence: 'CONFIRMED',
    appliesTo: ['ecommerce'],
    exclusions: [],
    title: 'E-commerce site has 0% JSON-LD structured data coverage',
    severityRationale: 'Medium (weight 3): no Product, Organization, or BreadcrumbList JSON-LD detected.',
    fixSteps: ['Add valid Organization, BreadcrumbList, and Product JSON-LD matching visible page content.'],
  },
  PLACEHOLDER_OR_DUPLICATE_LINKS: {
    id: 'PLACEHOLDER_OR_DUPLICATE_LINKS',
    severity: 'MEDIUM',
    weight: 3,
    confidence: 'CONFIRMED',
    appliesTo: ['all'],
    exclusions: [],
    title: 'Multiple distinct footer/nav labels link to the same placeholder URL',
    severityRationale: 'Medium (weight 3): distinct navigation/footer items share one unrelated destination.',
    fixSteps: ['Point each policy, support, and company link to its real page or remove unfinished links.'],
  },
  PLACEHOLDER_SOCIAL_LINKS: {
    id: 'PLACEHOLDER_SOCIAL_LINKS',
    severity: 'LOW',
    weight: 1,
    confidence: 'CONFIRMED',
    appliesTo: ['all'],
    exclusions: [],
    title: 'Social links point to bare social media homepages',
    severityRationale: 'Low (weight 1): social icons lack brand profile paths.',
    fixSteps: ['Update social links to your verified company profile URLs.'],
  },
  ORPHAN_PAGE: {
    id: 'ORPHAN_PAGE',
    severity: 'MEDIUM',
    weight: 3,
    confidence: 'CONFIRMED',
    appliesTo: ['primary_indexable'],
    exclusions: ['utility_page', 'incomplete_crawl', 'failed_hub_page'],
    title: 'Indexable page has zero incoming internal HTML links',
    severityRationale: 'Medium (weight 3): no other crawled page links to this URL.',
    fixSteps: ['Add contextual <a href> links from relevant category or hub pages.'],
  },
  RAW_RENDERED_HEAD_DIFFER: {
    id: 'RAW_RENDERED_HEAD_DIFFER',
    severity: 'MEDIUM',
    weight: 3,
    confidence: 'CONFIRMED',
    appliesTo: ['primary_indexable'],
    exclusions: ['utility_page'],
    title: 'Raw and rendered head differ',
    justification: 'Conflicting raw HTML vs JS-rendered head metadata creates indexing ambiguity.',
    severityRationale: 'Medium (weight 3): raw HTML and rendered DOM declare different title/meta/canonical/robots values.',
    fixSteps: ['Align server-rendered <head> metadata with client-side hydration values.'],
  },
  JS_RENDER_REQUIRED: {
    id: 'JS_RENDER_REQUIRED',
    severity: 'INFORMATIONAL',
    weight: 0,
    confidence: 'CONFIRMED',
    appliesTo: ['all'],
    exclusions: [],
    title: 'Page requires JavaScript rendering for full DOM',
    severityRationale: 'Informational (weight 0): JS rendering is normal unless raw HTML has < 50 words and 0 links.',
    fixSteps: ['Ensure SSR/pre-rendering delivers critical metadata and links reliably.'],
  },
};

export function getRuleDefinition(id: string): IssueRuleDefinition | undefined {
  return ISSUE_RULES_CONFIG[id.toUpperCase()];
}

export function getRuleWeight(id: string, fallbackSeverity?: string): number {
  const def = getRuleDefinition(id);
  if (def) return def.weight;
  const sev = (fallbackSeverity || 'LOW').toUpperCase() as IssueSeverity;
  return SEVERITY_WEIGHTS[sev] ?? 1;
}
