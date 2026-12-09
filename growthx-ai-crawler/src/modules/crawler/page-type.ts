/**
 * What kind of page this is, from its URL and its own headings.
 *
 * Every gap comparison in the product needs this on both sides: "they have 24
 * service pages you don't" is only answerable once a service page can be told
 * from a blog post. Without it, a competitor's 200 URLs and yours are two
 * numbers that cannot be compared.
 *
 * Rules rather than a model. The signal lives in the URL path on almost every
 * site, the answer must be identical on two runs for a diff to mean anything,
 * and classifying a few hundred pages per crawl through an LLM would cost more
 * than the rest of the crawl put together.
 */
export type PageType =
  | 'HOME'
  | 'SERVICE'
  | 'PRODUCT'
  | 'CATEGORY'
  | 'LOCATION'
  | 'BLOG'
  | 'CASE_STUDY'
  | 'FAQ'
  | 'ABOUT'
  | 'CONTACT'
  | 'LEGAL'
  | 'STATIC'
  | 'LANDING'
  | 'OTHER';

/**
 * Ordered: the first match wins, so the more specific patterns come first.
 */
const PATH_RULES: { type: PageType; keywords: string[] }[] = [
  { type: 'LEGAL', keywords: ['privacy', 'terms', 'cookie', 'cookies', 'disclaimer', 'refund', 'shipping-policy', 'gdpr', 'privacy-policy', 'terms-and-conditions'] },
  { type: 'STATIC', keywords: ['privacy', 'terms', 'cookie', 'cookies', 'disclaimer', 'refund', 'shipping-policy', 'gdpr', 'privacy-policy', 'terms-and-conditions', 'static', 'policy', 'policies'] },
  { type: 'CONTACT', keywords: ['contact', 'contacts', 'get-in-touch', 'enquiry', 'enquire', 'request-a-quote'] },
  { type: 'ABOUT', keywords: ['about', 'our-story', 'who-we-are', 'team', 'leadership', 'careers', 'clients', 'infrastructure', 'certifications'] },
  { type: 'FAQ', keywords: ['faq', 'faqs', 'frequently-asked', 'help', 'support'] },
  { type: 'CASE_STUDY', keywords: ['case-study', 'case-studies', 'portfolio', 'our-work', 'projects', 'success-stories', 'testimonial', 'testimonials'] },
  { type: 'BLOG', keywords: ['blog', 'news', 'article', 'articles', 'insights', 'resources', 'guides', 'press', 'updates', 'tag', 'author'] },
  { type: 'LANDING', keywords: ['lp', 'landing-page', 'promo', 'promotion', 'special-offer'] },
  { type: 'CATEGORY', keywords: ['category', 'categories', 'collection', 'collections', 'catalog', 'catalogue'] },
  { type: 'PRODUCT', keywords: ['product', 'products', 'shop', 'store', 'item', 'items'] },
  { type: 'SERVICE', keywords: ['service', 'services', 'solutions', 'what-we-do', 'capabilities', 'expertise'] },
  { type: 'LOCATION', keywords: ['location', 'locations', 'branch', 'branches', 'store-locator', 'areas-we-serve', 'near-me'] },
];

/**
 * Whether a keyword appears as a whole word inside one of the path's segments.
 *
 * Whole word, not substring. Substring matching looked tempting for the
 * prefixed segments this exists to catch, but it types `/restore-data` as a
 * product page on "store" and `/newsletter` as a blog on "news". A wrong type
 * lands silently in a gap count, so the looser rule costs more than the pages
 * it recovers.
 *
 * Multi-word keywords carry their own hyphens and match the same way, so
 * `what-we-do` is found in `/our-what-we-do` and not in `/what-we-did`.
 */
function segmentHasKeyword(segments: string[], keyword: string): boolean {
  return segments.some((segment) => {
    if (segment === keyword) return true;
    // Boundaries are the separators a URL slug actually uses, so the keyword
    // has to start and end where a word does.
    return new RegExp(`(^|[-_])${keyword}([-_]|$)`).test(segment);
  });
}

/** Heading wording, used only when the path says nothing. */
const HEADING_RULES: { type: PageType; pattern: RegExp }[] = [
  { type: 'CONTACT', pattern: /\b(contact us|get in touch|request a quote)\b/i },
  { type: 'ABOUT', pattern: /\b(about us|our story|who we are)\b/i },
  { type: 'FAQ', pattern: /\b(frequently asked|faqs?)\b/i },
  { type: 'CASE_STUDY', pattern: /\b(case study|our work|portfolio)\b/i },
];

export interface PageTypeInput {
  url: string;
  title?: string | null;
  h1?: string[] | null;
}

export function classifyPageType({ url, title, h1 }: PageTypeInput): PageType {
  let path: string;
  try {
    path = new URL(url).pathname.toLowerCase();
  } catch {
    // A relative or malformed URL still has a usable path.
    path = url.toLowerCase().split('?')[0].split('#')[0];
  }

  // Trailing slash normalised so `/about/` and `/about` cannot classify
  // differently — otherwise the same page changes type between crawls
  // depending on how it was linked, and every diff reports a phantom change.
  const normalised = path.replace(/\/+$/, '') || '/';

  if (normalised === '/' || normalised === '/index.html' || normalised === '/home') return 'HOME';

  const segments = normalised.split('/').filter(Boolean);
  for (const { type, keywords } of PATH_RULES) {
    if (keywords.some((keyword) => segmentHasKeyword(segments, keyword))) return type;
  }

  const headingText = [title ?? '', ...(h1 ?? [])].join(' ');
  for (const { type, pattern } of HEADING_RULES) {
    if (pattern.test(headingText)) return type;
  }

  return 'OTHER';
}

/**
 * Plural, customer-facing names for each kind of page, for counts such as
 * "24 Product pages". Every PageType has one, so no screen falls back to
 * printing an enum.
 */
export const PAGE_TYPE_LABELS: Record<string, string> = {
  HOME: 'Homepage',
  SERVICE: 'Service pages',
  PRODUCT: 'Product pages',
  CATEGORY: 'Category pages',
  LOCATION: 'Location pages',
  BLOG: 'Articles and guides',
  CASE_STUDY: 'Case studies',
  FAQ: 'FAQ pages',
  ABOUT: 'About pages',
  CONTACT: 'Contact pages',
  LEGAL: 'Legal pages',
  STATIC: 'Policy pages',
  LANDING: 'Landing pages',
  OTHER: 'Other pages',
};

/**
 * 31-class enterprise Page Intent classification.
 * Classifies every URL independently so SEO rules, content expectations,
 * and health scoring apply appropriately by page purpose.
 */
export type PageIntent =
  | 'HOMEPAGE'
  | 'PRODUCT_DETAIL'
  | 'PRODUCT_CATEGORY'
  | 'SERVICE_PAGE'
  | 'LOCATION_LANDING'
  | 'PORTFOLIO'
  | 'PROJECT_GALLERY'
  | 'CASE_STUDY'
  | 'BLOG_ARTICLE'
  | 'BLOG_CATEGORY'
  | 'PRICING_PAGE'
  | 'CONTACT_PAGE'
  | 'ABOUT_PAGE'
  | 'BOOKING_PAGE'
  | 'SEARCH_RESULTS'
  | 'FILTER_PAGE'
  | 'PAGINATION'
  | 'CART'
  | 'CHECKOUT'
  | 'LOGIN'
  | 'REGISTER'
  | 'ACCOUNT'
  | 'PRIVATE_DASHBOARD'
  | 'APPLICATION_ROUTE'
  | 'LEGAL_PAGE'
  | 'THANK_YOU_PAGE'
  | 'TRACKING_URL'
  | 'PARAMETERIZED_FORM'
  | 'REDIRECT'
  | 'ERROR_PAGE'
  | 'UNKNOWN';

export interface PageIntentInput {
  url: string;
  statusCode?: number | null;
  title?: string | null;
  h1?: string[] | null;
  schemaTypes?: string[];
  hasProductPrice?: boolean;
  hasAddToCart?: boolean;
  hasQuoteForm?: boolean;
  canonicalUrl?: string | null;
  wordCount?: number | null;
}

export interface PageIntentResult {
  intent: PageIntent;
  isUtilityOrNonCommercial: boolean;
  isExpectedNonIndexable: boolean;
  isPrimarySeoPage: boolean;
  confidence: 'CONFIRMED' | 'LIKELY' | 'NEEDS_VERIFICATION';
  reason: string;
}

const INTENT_TRACKING_PARAM_RE = /^(?:utm_[a-z0-9_]+|gclid|fbclid|msclkid|mc_cid|mc_eid|srsltid|_ga|_gl|ref|referrer)$/i;
const INTENT_FORM_PREFILL_PARAM_RE = /^(?:location|city|area|branch|office|service|services|project|projects|subject|topic|inquiry|enquiry|interest|plan|package|department|quote_for)$/i;
const INTENT_FILTER_PARAM_RE = /^(?:filter(?:\.[a-z0-9_-]+)?|sort|sort_by|order|orderby|min_price|max_price|brand|color|colour|size|category|tag|facet_[a-z0-9_]+)$/i;
const INTENT_PAGE_PARAM_RE = /^(?:page|p|pg|paged|offset|cursor)$/i;
const INTENT_SEARCH_PARAM_RE = /^(?:q|s|search|query|keyword|k)$/i;

/**
 * Utility / expected non-indexable intents that must NOT be penalized as
 * missing commercial SEO signals or treated as indexing errors.
 */
export const EXPECTED_NON_INDEXABLE_INTENTS = new Set<PageIntent>([
  'CART',
  'CHECKOUT',
  'LOGIN',
  'REGISTER',
  'ACCOUNT',
  'PRIVATE_DASHBOARD',
  'APPLICATION_ROUTE',
  'THANK_YOU_PAGE',
  'SEARCH_RESULTS',
  'FILTER_PAGE',
  'TRACKING_URL',
  'PARAMETERIZED_FORM',
  'REDIRECT',
  'ERROR_PAGE',
]);

export function classifyPageIntent(input: PageIntentInput): PageIntentResult {
  const status = input.statusCode ?? null;
  if (status != null && status >= 300 && status < 400) {
    return {
      intent: 'REDIRECT',
      isUtilityOrNonCommercial: true,
      isExpectedNonIndexable: true,
      isPrimarySeoPage: false,
      confidence: 'CONFIRMED',
      reason: `HTTP ${status} redirect response`,
    };
  }
  if (status != null && status >= 400) {
    return {
      intent: 'ERROR_PAGE',
      isUtilityOrNonCommercial: true,
      isExpectedNonIndexable: true,
      isPrimarySeoPage: false,
      confidence: 'CONFIRMED',
      reason: `HTTP ${status} error status`,
    };
  }

  let pathname = '/';
  let searchParams: Array<[string, string]> = [];
  try {
    const parsed = new URL(input.url);
    pathname = parsed.pathname.toLowerCase().replace(/\/+$/, '') || '/';
    searchParams = Array.from(parsed.searchParams.entries());
  } catch {
    const [rawPath, rawQuery] = input.url.toLowerCase().split('?');
    pathname = (rawPath || '/').split('#')[0].replace(/\/+$/, '') || '/';
    if (rawQuery) {
      searchParams = Array.from(new URLSearchParams(rawQuery.split('#')[0]).entries());
    }
  }

  const segments = pathname.split('/').filter(Boolean);
  const headingText = [input.title ?? '', ...(input.h1 ?? [])].join(' ');
  const schemaSet = new Set((input.schemaTypes || []).map((s) => s.toLowerCase()));

  const finish = (
    intent: PageIntent,
    confidence: PageIntentResult['confidence'],
    reason: string,
  ): PageIntentResult => {
    const isExpectedNonIndexable = EXPECTED_NON_INDEXABLE_INTENTS.has(intent);
    const isUtilityOrNonCommercial =
      isExpectedNonIndexable || intent === 'LEGAL_PAGE' || intent === 'PAGINATION';
    return {
      intent,
      isUtilityOrNonCommercial,
      isExpectedNonIndexable,
      isPrimarySeoPage: !isUtilityOrNonCommercial && intent !== 'UNKNOWN',
      confidence,
      reason,
    };
  };

  // 1. Utility & authenticated application routes first
  if (segments[0] === 'app' || segments[0] === 'api' || segments[0] === 'internal' || segments[0] === 'oauth' || segments[0] === 'sso') {
    return finish('APPLICATION_ROUTE', 'CONFIRMED', 'Internal web application or API route');
  }
  if (segmentHasKeyword(segments, 'cart') || segmentHasKeyword(segments, 'basket') || segmentHasKeyword(segments, 'bag')) {
    return finish('CART', 'CONFIRMED', 'Shopping cart route');
  }
  if (segmentHasKeyword(segments, 'checkout') || segmentHasKeyword(segments, 'payment') || segmentHasKeyword(segments, 'pay')) {
    return finish('CHECKOUT', 'CONFIRMED', 'Checkout route');
  }
  if (segmentHasKeyword(segments, 'login') || segmentHasKeyword(segments, 'signin') || segmentHasKeyword(segments, 'sign-in') || segmentHasKeyword(segments, 'log-in') || segmentHasKeyword(segments, 'auth')) {
    return finish('LOGIN', 'CONFIRMED', 'Authentication login route');
  }
  if (segmentHasKeyword(segments, 'register') || segmentHasKeyword(segments, 'signup') || segmentHasKeyword(segments, 'sign-up') || segmentHasKeyword(segments, 'create-account')) {
    return finish('REGISTER', 'CONFIRMED', 'User registration route');
  }
  if (segmentHasKeyword(segments, 'account') || segmentHasKeyword(segments, 'my-account') || segmentHasKeyword(segments, 'profile') || segmentHasKeyword(segments, 'orders') || segmentHasKeyword(segments, 'wishlist') || segmentHasKeyword(segments, 'subscriptions')) {
    return finish('ACCOUNT', 'CONFIRMED', 'Customer account route');
  }
  if (segmentHasKeyword(segments, 'dashboard') || segmentHasKeyword(segments, 'admin') || segmentHasKeyword(segments, 'wp-admin') || segmentHasKeyword(segments, 'portal') || segmentHasKeyword(segments, 'console')) {
    return finish('PRIVATE_DASHBOARD', 'CONFIRMED', 'Private dashboard or admin route');
  }
  if (segments[0] === 'app' || segments[0] === 'api' || segments[0] === 'internal' || segments[0] === 'oauth' || segments[0] === 'sso') {
    return finish('APPLICATION_ROUTE', 'CONFIRMED', 'Internal web application or API route');
  }
  if (segmentHasKeyword(segments, 'thank-you') || segmentHasKeyword(segments, 'thankyou') || segmentHasKeyword(segments, 'order-confirmation') || segmentHasKeyword(segments, 'order-received') || segmentHasKeyword(segments, 'confirmation')) {
    return finish('THANK_YOU_PAGE', 'CONFIRMED', 'Post-conversion confirmation route');
  }

  // 2. Query-parameter driven intents
  if (searchParams.length > 0) {
    const keys = searchParams.map(([k]) => k);
    if (keys.every((k) => INTENT_TRACKING_PARAM_RE.test(k))) {
      return finish('TRACKING_URL', 'CONFIRMED', 'Only marketing attribution/tracking query parameters present');
    }
    const isFormPath = segments.some((s) => /^(?:contact|contact-us|enquire|enquiry|inquire|inquiry|quote|request-a-quote|rfq|consultation|get-in-touch|book|booking)$/i.test(s));
    if (isFormPath && keys.some((k) => INTENT_FORM_PREFILL_PARAM_RE.test(k))) {
      return finish('PARAMETERIZED_FORM', 'CONFIRMED', 'Contact/inquiry form URL with prefill query parameters');
    }
    if (segmentHasKeyword(segments, 'search') || keys.some((k) => INTENT_SEARCH_PARAM_RE.test(k))) {
      return finish('SEARCH_RESULTS', 'CONFIRMED', 'Internal site search results URL');
    }
    if (keys.some((k) => INTENT_FILTER_PARAM_RE.test(k))) {
      return finish('FILTER_PAGE', 'CONFIRMED', 'Faceted filter or sort parameterized URL');
    }
    if (keys.some((k) => INTENT_PAGE_PARAM_RE.test(k))) {
      return finish('PAGINATION', 'CONFIRMED', 'Paginated listing URL');
    }
  }
  if (segmentHasKeyword(segments, 'search')) {
    return finish('SEARCH_RESULTS', 'CONFIRMED', 'Site search route');
  }
  if (segments.some((s) => /^page$/i.test(s)) && segments.some((s) => /^\d+$/.test(s))) {
    return finish('PAGINATION', 'CONFIRMED', 'Path-based pagination route (/page/N)');
  }

  // 3. Homepage
  if (pathname === '/' || pathname === '/index.html' || pathname === '/home') {
    return finish('HOMEPAGE', 'CONFIRMED', 'Root homepage URL');
  }

  // 4. Legal & policy
  if (
    ['privacy', 'terms', 'cookie', 'cookies', 'disclaimer', 'refund', 'return-policy', 'shipping-policy', 'gdpr', 'privacy-policy', 'terms-and-conditions', 'terms-of-service', 'legal', 'cancellation-policy'].some((k) =>
      segmentHasKeyword(segments, k),
    )
  ) {
    return finish('LEGAL_PAGE', 'CONFIRMED', 'Legal or policy document path');
  }

  // 5. Booking / Pricing / Contact / About
  if (['book', 'booking', 'appointment', 'appointments', 'reserve', 'reservation', 'schedule', 'demo', 'book-a-demo'].some((k) => segmentHasKeyword(segments, k))) {
    return finish('BOOKING_PAGE', 'CONFIRMED', 'Booking or appointment path');
  }
  if (['pricing', 'plans', 'packages', 'rates', 'tariff'].some((k) => segmentHasKeyword(segments, k))) {
    return finish('PRICING_PAGE', 'CONFIRMED', 'Pricing or plans path');
  }
  if (['contact', 'contacts', 'contact-us', 'get-in-touch', 'enquiry', 'enquire', 'request-a-quote', 'rfq'].some((k) => segmentHasKeyword(segments, k))) {
    return finish('CONTACT_PAGE', 'CONFIRMED', 'Contact or inquiry path');
  }
  if (['about', 'about-us', 'our-story', 'who-we-are', 'company', 'team', 'our-team', 'leadership', 'careers', 'clients', 'our-clients', 'infrastructure', 'certifications', 'quality'].some((k) => segmentHasKeyword(segments, k))) {
    return finish('ABOUT_PAGE', 'CONFIRMED', 'Company or about path');
  }

  // 6. Portfolio / Project Gallery / Case Study
  if (['case-study', 'case-studies', 'success-stories'].some((k) => segmentHasKeyword(segments, k))) {
    return finish('CASE_STUDY', 'CONFIRMED', 'Case study path');
  }
  if (['gallery', 'photo-gallery', 'project-gallery', 'lookbook', 'showcase'].some((k) => segmentHasKeyword(segments, k))) {
    return finish('PROJECT_GALLERY', 'CONFIRMED', 'Visual project gallery path');
  }
  if (['portfolio', 'our-work', 'work', 'works', 'projects', 'project', 'completed-projects'].some((k) => segmentHasKeyword(segments, k))) {
    return finish('PORTFOLIO', 'CONFIRMED', 'Portfolio or project showcase path');
  }

  // 7. Product Detail vs Product Category (check PDP before collection when Shopify `/collections/<c>/products/<p>`)
  const productIdx = segments.findIndex((s) => /^(?:product|products|our-products|item|items|p|sku)$/i.test(s));
  const categoryIdx = segments.findIndex((s) => /^(?:category|categories|collection|collections|catalog|catalogue|shop|store|department|range)$/i.test(s));

  if (productIdx >= 0 && productIdx < segments.length - 1) {
    return finish('PRODUCT_DETAIL', 'CONFIRMED', 'Individual product detail path');
  }
  if (categoryIdx >= 0) {
    return finish('PRODUCT_CATEGORY', 'CONFIRMED', 'Product category or collection listing path');
  }
  if (productIdx >= 0 && productIdx === segments.length - 1) {
    return finish('PRODUCT_CATEGORY', 'CONFIRMED', 'Root products listing page');
  }

  // 8. Blog Category vs Blog Article
  const blogIdx = segments.findIndex((s) => /^(?:blog|blogs|news|article|articles|insights|resources|guides|journal|press|updates)$/i.test(s));
  if (blogIdx >= 0) {
    const isBlogTax =
      blogIdx === segments.length - 1 ||
      segments.some((s) => /^(?:category|tag|tags|topic|topics|author|archive)$/i.test(s));
    return isBlogTax
      ? finish('BLOG_CATEGORY', 'CONFIRMED', 'Blog index, category, tag, or author archive')
      : finish('BLOG_ARTICLE', 'CONFIRMED', 'Individual blog article or editorial guide');
  }

  // 9. Service & Location landing pages
  if (['service', 'services', 'our-services', 'solutions', 'capabilities', 'expertise', 'what-we-do', 'treatments', 'specialties'].some((k) => segmentHasKeyword(segments, k))) {
    return finish('SERVICE_PAGE', 'CONFIRMED', 'Service offering path');
  }
  if (['location', 'locations', 'branch', 'branches', 'store-locator', 'areas-we-serve', 'cities', 'near-me'].some((k) => segmentHasKeyword(segments, k))) {
    return finish('LOCATION_LANDING', 'CONFIRMED', 'Geographic location landing page');
  }

  // 10. Structured data & page-signal fallback
  if (schemaSet.has('product') || schemaSet.has('productgroup') || (input.hasProductPrice && input.hasAddToCart)) {
    return finish('PRODUCT_DETAIL', 'LIKELY', 'Product schema or transactional buy controls detected');
  }
  if (schemaSet.has('blogposting') || schemaSet.has('newsarticle') || schemaSet.has('article')) {
    return finish('BLOG_ARTICLE', 'LIKELY', 'Article/BlogPosting schema detected');
  }
  if (schemaSet.has('service')) {
    return finish('SERVICE_PAGE', 'LIKELY', 'Service schema detected');
  }
  if (/\b(contact us|get in touch|request a quote)\b/i.test(headingText)) {
    return finish('CONTACT_PAGE', 'LIKELY', 'Contact heading matched');
  }
  if (/\b(about us|our story|who we are)\b/i.test(headingText)) {
    return finish('ABOUT_PAGE', 'LIKELY', 'About heading matched');
  }
  if (/\b(case study)\b/i.test(headingText)) {
    return finish('CASE_STUDY', 'LIKELY', 'Case study heading matched');
  }
  if (/\b(portfolio|our work|project gallery)\b/i.test(headingText)) {
    return finish('PORTFOLIO', 'LIKELY', 'Portfolio heading matched');
  }
  if (/\b(pricing|plans & pricing)\b/i.test(headingText)) {
    return finish('PRICING_PAGE', 'LIKELY', 'Pricing heading matched');
  }

  return finish('UNKNOWN', 'NEEDS_VERIFICATION', 'No deterministic URL, schema, or heading intent matched');
}
