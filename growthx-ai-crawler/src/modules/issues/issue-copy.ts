import { FIX_CLASS, FixClass } from './fix-class';

export interface IssueCopy {
  title: string; // {n} replaced with affectedCount
  cost: string; // {traffic} replaced with GSC share, or dropped if null
  action: string;
  fixClass: FixClass;
  technical: string; // shown only in Technical details expander
}

export const ISSUE_COPY: Record<string, IssueCopy> = {
  CONFLICTING_CANONICALS: {
    title: '{n} pages declare more than one preferred address',
    cost: 'Conflicting signals can make it harder for search engines to choose the intended page address.',
    action: 'Ask your web developer to check which address should be preferred and keep one consistent setting for that page.',
    fixClass: 'MANUAL',
    technical: 'Multiple distinct rel=canonical targets were observed on the same page.',
  },
  CANONICAL_POINTS_ELSEWHERE: {
    title: '{n} pages declare another preferred address',
    cost: 'This may be intentional for duplicate pages. It does not by itself show a search problem.',
    action: 'Review the preferred address before making changes. Keep it if the other address is the intended main version.',
    fixClass: 'MANUAL',
    technical: 'The rel=canonical target differs from the current page URL.',
  },
  MISSING_TITLE: {
    title: '{n} pages with no title in the HTML',
    cost: 'These pages received {traffic}. No page title was found in the HTML; search engines may choose text from the page for a result title.',
    action:
      "Give each page its own clear title that says what the page is about, in your website builder's page settings (often called \"SEO title\"). It shows in the browser tab and in Google; the page itself doesn't change. You can do this yourself",
    fixClass: FIX_CLASS.MISSING_TITLE ?? 'AUTO',
    technical: 'Missing or empty <title> tag in HTML document head.',
  },
  LONG_TITLE: {
    title: '{n} page titles are longer than the audit guideline',
    cost: 'These pages received {traffic}. Length is an editorial guideline; this check does not establish that Google shortened a result',
    action:
      "Review whether each title clearly describes its page and puts useful words early. Change it only when the wording can be improved; no fixed character count is required.",
    fixClass: FIX_CLASS.LONG_TITLE ?? 'AUTO',
    technical: 'Estimated title width exceeds the audit review guideline; search appearance has not been measured.',
  },
  SHORT_TITLE: {
    title: '{n} page titles are shorter than the audit guideline',
    cost: 'These pages received {traffic}. Review whether each title clearly describes the page; length alone does not establish a search display problem',
    action:
      "Make each title describe that page's actual service, product or topic, using your business name where helpful. You can do this yourself in the page settings",
    fixClass: FIX_CLASS.SHORT_TITLE ?? 'AUTO',
    technical: 'Title tag is unusually brief (< 10 characters or under 3 words).',
  },
  DUPLICATE_TITLE: {
    title: '{n} pages use identical title text',
    cost: 'These pages use identical title text. Review whether they serve different purposes and need distinct titles; this audit does not show how Google displayed them',
    action:
      "Give every page a title that is different from the others and describes that page only. You can do this yourself in the page settings",
    fixClass: FIX_CLASS.DUPLICATE_TITLE ?? 'AUTO',
    technical: 'Identical title tags found across multiple distinct URLs.',
  },
  MULTIPLE_TITLE_TAGS: {
    title: '{n} pages have more than one title tag in their code',
    cost: 'The rendered page contains more than one title tag. This check does not show how a search engine displayed the page.',
    action:
      'Compare the initial and rendered page source, then remove only the redundant title output so the page has one intended title.',
    fixClass: FIX_CLASS.MULTIPLE_TITLE_TAGS ?? 'APPROVAL',
    technical: 'Multiple <title> elements detected in the rendered HTML document head.',
  },
  MISSING_META_DESCRIPTION: {
    title: '{n} pages with no search description in HTML',
    cost: 'No search description was found in the HTML. Search engines may choose text from the page; this check does not measure displayed snippets or clicks. These pages get {traffic}',
    action:
      "Write one or two accurate sentences describing each page in your website builder's page settings (often called \"SEO description\"). You can do this yourself",
    fixClass: FIX_CLASS.MISSING_META_DESCRIPTION ?? 'AUTO',
    technical: 'Missing meta description tag in document head.',
  },
  SHORT_META_DESCRIPTION: {
    title: '{n} search descriptions are shorter than the audit guideline',
    cost: 'This description is shorter than the audit guideline. Search engines may use page text instead, and we did not measure the displayed result or click impact.',
    action:
      'Expand each description to 120–160 characters stating what the page offers and why visitors should click',
    fixClass: FIX_CLASS.SHORT_META_DESCRIPTION ?? 'AUTO',
    technical: 'Meta description is shorter than 70 characters.',
  },
  LONG_META_DESCRIPTION: {
    title: '{n} search descriptions are longer than the audit guideline',
    cost: 'This description is longer than the audit guideline. Search engines may choose a different snippet; we did not measure how the result appeared.',
    action:
      "Review each description for clarity and concision; prioritize the page's accurate value and strongest verifiable detail. You can edit this in your page settings",
    fixClass: FIX_CLASS.LONG_META_DESCRIPTION ?? 'AUTO',
    technical: 'Meta description exceeds standard search snippet length (> 160 characters).',
  },
  MULTIPLE_META_DESCRIPTIONS: {
    title: '{n} pages output more than one search description',
    cost: 'More than one description tag was observed in the rendered page. This does not establish which value a search engine used or whether it affected clicks.',
    action:
      'Remove the duplicate search description from your base template or conflicting SEO plugin so each page outputs only one',
    fixClass: FIX_CLASS.MULTIPLE_META_DESCRIPTIONS ?? 'APPROVAL',
    technical: 'Multiple <meta name="description"> elements detected in the document head.',
  },
  DUPLICATE_META_DESCRIPTION: {
    title: '{n} pages repeat the exact same search description',
    cost: 'These pages use identical description text. This audit did not measure a click-through-rate effect',
    action:
      'Write a unique 120–160 character description tailored to what each specific page offers',
    fixClass: FIX_CLASS.DUPLICATE_META_DESCRIPTION ?? 'AUTO',
    technical: 'Identical meta description tags found across multiple distinct URLs.',
  },
  MISSING_ALT_TEXT: {
    title: '{n} images are invisible to Google and to blind visitors',
    cost: "Image search sends free traffic you're not collecting, and screen readers skip these entirely — which is also an accessibility risk",
    action:
      "Add a short description of what each image actually shows in the \"alt text\" box when you edit it. Your images look the same. You can do this yourself",
    fixClass: FIX_CLASS.MISSING_ALT_TEXT ?? 'AUTO',
    technical: '<img> tags missing alt attribute or containing empty alt text.',
  },
  MISSING_CANONICAL: {
    title: "{n} pages don't tell Google which version is the real one",
    cost: 'No preferred-page link was observed in the crawled HTML. Check whether your platform intentionally omits it before changing the page',
    action:
      "Ask your web developer to tell Google which address is the main version of each page. Most website builders and SEO plugins have a setting for this",
    fixClass: FIX_CLASS.MISSING_CANONICAL ?? 'AUTO',
    technical: 'Missing rel=canonical link element in head.',
  },
  BROKEN_CANONICAL: {
    title: "{n} pages point Google at a page that doesn't exist",
    cost: 'Google is being told "the real version of this page is over there" — and there is nothing there, so it may drop the page entirely',
    action:
      "Ask your web developer to point each page's main-version setting at an address that works, usually the page itself",
    fixClass: FIX_CLASS.BROKEN_CANONICAL ?? 'AUTO',
    technical: 'rel=canonical target returns 4xx/5xx or cannot be fetched.',
  },
  CANONICAL_CROSS_DOMAIN: {
    title: "{n} pages tell Google the real version is on someone else's website",
    cost: "You are handing your search credit to another domain. If this wasn't deliberate, it is costing you every ranking on those pages",
    action:
      "Check whether these pages should really point to another website. If not, ask your web developer to point them back to your own site",
    fixClass: FIX_CLASS.CANONICAL_CROSS_DOMAIN ?? 'APPROVAL',
    technical: 'rel=canonical href points to a foreign domain.',
  },
  NOT_IN_SITEMAP: {
    title: "{n} pages aren't on the map you give Google",
    cost: 'Google may take weeks to find these pages, or never find them. New pages suffer most',
    action:
      "Add these pages to your sitemap, the list of pages you give Google. Most website builders and SEO plugins update it automatically once the setting is on; otherwise ask your web developer",
    fixClass: FIX_CLASS.NOT_IN_SITEMAP ?? 'AUTO',
    technical: 'URL discovered in site navigation but absent from sitemap.xml.',
  },
  NOINDEX_DETECTED: {
    title: '{n} pages are telling Google not to show them at all',
    cost: 'A page-level noindex signal was observed. Whether that is a problem depends on whether each URL is intended to appear in search.',
    action:
      'Check the purpose of each listed URL and confirm the rendered noindex signal. Keep private or utility pages excluded; change a public page only if it is intended to appear in search.',
    fixClass: FIX_CLASS.NOINDEX_DETECTED ?? 'APPROVAL',
    technical: 'Robots meta tag or X-Robots-Tag header contains noindex directive.',
  },
  NOFOLLOW_META_DETECTED: {
    title: '{n} pages tell Google not to follow any of their links',
    cost: 'A page-level nofollow signal was observed. Its effect on search discovery or rankings was not measured.',
    action:
      'Check whether this page should hide its links from search engines. On public pages, turn off the "do not follow links" setting in your page builder or ask your web developer to allow following links',
    fixClass: FIX_CLASS.NOFOLLOW_META_DETECTED ?? 'APPROVAL',
    technical: 'Page-level robots meta tag contains a nofollow or none directive.',
  },
  INCORRECT_ROBOTS: {
    title: 'A page has conflicting search visibility instructions',
    cost: 'The page sends both an instruction to appear in search and an instruction to stay out. The more restrictive instruction may win.',
    action:
      'Review the conflicting search instructions recorded for this page. Remove the conflict only if this page is intended to appear in search; keep utility pages such as cart and account pages excluded.',
    fixClass: FIX_CLASS.INCORRECT_ROBOTS ?? 'APPROVAL',
    technical: 'The page robots meta tag contains conflicting index and noindex directives.',
  },
  ROBOTS_TXT_BLOCKED: {
    title: '{n} pages are disallowed by robots.txt',
    cost: 'The listed URL matches a robots.txt Disallow rule. This affects that URL; it does not by itself prove the whole website is blocked.',
    action:
      'Check the exact Disallow rule and decide whether the listed URL is meant to be public. Keep private utility routes such as /cart blocked; change a rule only for a public page that should be crawlable.',
    fixClass: FIX_CLASS.ROBOTS_TXT_BLOCKED ?? 'APPROVAL',
    technical: 'The URL matched a Disallow directive in robots.txt.',
  },
  MISSING_H1: {
    title: '{n} pages have no headline',
    cost: 'The main heading tells both visitors and Google what the page is about in one line. Without it, both are guessing. These pages get {traffic}',
    action:
      "Add one clear main headline at the top of each page that says what the page is about. You can do this yourself in your page editor; visitors will see it",
    fixClass: FIX_CLASS.MISSING_H1 ?? 'APPROVAL',
    technical: 'Document body contains zero <h1> elements.',
  },
  MULTIPLE_H1: {
    title: '{n} pages have several competing headlines',
    cost: "When everything is the headline, nothing is. Google can't work out the page's main subject",
    action:
      "Keep one main headline per page and turn the others into smaller sub-headings. You can do this yourself in your page editor",
    fixClass: FIX_CLASS.MULTIPLE_H1 ?? 'APPROVAL',
    technical: 'Document body contains more than one <h1> element.',
  },
  INTENTIONAL_FORM_PREFILL_CANONICAL: {
    title: '{n} contact links prefill the form and point to the main contact page (expected)',
    cost: 'No cost: this is intentional behaviour that keeps helpful form prefilling while consolidating search signals',
    action: 'No change needed. Keep the main contact page as the preferred address and do not redirect away the prefill options',
    fixClass: FIX_CLASS.INTENTIONAL_FORM_PREFILL_CANONICAL ?? 'MANUAL',
    technical: 'Parameterized form URL canonicalizes to the clean base form URL.',
  },
  REPEATED_BRAND_SUFFIX: {
    title: '{n} page titles repeat your brand name twice',
    cost: 'Repeated brand names waste headline space in search results and make Google more likely to rewrite the title',
    action: 'Ask your web developer to fix the shared title template so the brand name is added only once',
    fixClass: FIX_CLASS.REPEATED_BRAND_SUFFIX ?? 'APPROVAL',
    technical: 'Title tag contains the same brand segment more than once.',
  },
  HREFLANG_INVALID: {
    title: '{n} pages have language-targeting tags that are invalid',
    cost: 'Google may ignore invalid language/region annotations, so the wrong version of a page could be shown',
    action: 'Use valid language/region codes with full https addresses in every hreflang tag',
    fixClass: FIX_CLASS.HREFLANG_INVALID ?? 'APPROVAL',
    technical: 'hreflang uses an invalid code or non-absolute URL.',
  },
  BROKEN_LINK_4XX: {
    title: "{n} links on your site lead to pages that don't exist",
    cost: 'The crawler received an HTTP error while checking a linked address. Visitor impact depends on the exact link and whether it works in a normal browser.',
    action:
      "Open each page listed, find the link that leads nowhere, and point it at the right page or remove it. You can do this yourself in your page editor",
    fixClass: FIX_CLASS.BROKEN_LINK_4XX ?? 'APPROVAL',
    technical: 'Internal anchor href points to a destination returning HTTP 4xx.',
  },
  FETCH_BLOCKED_SUSPECTED: {
    title: '{n} pages could not be fetched by our audit tool (cause unconfirmed)',
    cost: 'Our automated audit tool could not read these pages, so their content could not be checked. This does not prove that search engines or human visitors are blocked',
    action:
      'Check these addresses in Google Search Console first to confirm whether Google can reach them before changing any security or rate-limit settings',
    fixClass: FIX_CLASS.FETCH_BLOCKED_SUSPECTED ?? 'MANUAL',
    technical: 'Reigel Crawler (not verified Googlebot) received HTTP 401/403/429 or a challenge response; cause unconfirmed.',
  },
  PARSE_OR_RENDER_INCOMPLETE: {
    title: '{n} pages loaded without readable page structure to check',
    cost: 'The page returned an empty or unreadable response during this check, so missing title, description, or headline alerts were skipped to avoid false alarms',
    action:
      'Open the listed address in a browser and check its live page source before making any template changes',
    fixClass: FIX_CLASS.PARSE_OR_RENDER_INCOMPLETE ?? 'MANUAL',
    technical: 'HTTP 200 response lacked parseable HTML document elements; on-page metadata checks were suppressed.',
  },
  BROKEN_IMAGE: {
    title: "{n} images don't load",
    cost: 'Visitors see a broken icon where a product photo should be. On a product page this kills the sale',
    action:
      "Re-upload each missing image, or remove it if it's no longer needed. You can do this yourself",
    fixClass: FIX_CLASS.BROKEN_IMAGE ?? 'APPROVAL',
    technical: '<img> src returns 4xx/5xx or fails network request.',
  },
  REDIRECT_CHAIN: {
    title: '{n} pages bounce visitors through several addresses before arriving',
    cost: 'Every extra hop slows the page and leaks a little ranking strength. On mobile this is felt',
    action:
      "Ask your web developer to send the first address straight to the final page, instead of hopping through several addresses",
    fixClass: FIX_CLASS.REDIRECT_CHAIN ?? 'APPROVAL',
    technical: 'URL triggers 2 or more sequential HTTP redirects before reaching target.',
  },
  REDIRECT_LOOP: {
    title: '{n} pages send visitors round in circles and never load',
    cost: 'These pages are completely unreachable — for visitors and for Google',
    action:
      "Ask your web developer or hosting provider to fix the redirect rules, which usually live in your hosting settings. These pages currently never load",
    fixClass: FIX_CLASS.REDIRECT_LOOP ?? 'MANUAL',
    technical: 'Circular redirect sequence detected (e.g. A -> B -> A).',
  },
  SERVER_ERROR_5XX: {
    title: '{n} pages are returning an error instead of loading',
    cost: 'Your server is failing on these pages. If Google keeps hitting errors it stops visiting the site as often',
    action:
      "Send the list of failing pages to your web developer or hosting provider. This is a server problem, not something you fix in the page editor",
    fixClass: FIX_CLASS.SERVER_ERROR_5XX ?? 'MANUAL',
    technical: 'Endpoint responds with HTTP 500/502/503/504 status code.',
  },
  MIXED_CONTENT: {
    title: '{n} secure pages are loading insecure content',
    cost: 'Browsers show a "not secure" warning, and some block the content outright. On a checkout page this loses orders',
    action:
      "Ask your web developer to load every image, script and file on these pages from secure (https) addresses",
    fixClass: FIX_CLASS.MIXED_CONTENT ?? 'APPROVAL',
    technical: 'HTTPS page requests subresources (scripts, images, stylesheets) over insecure HTTP.',
  },
  HTTPS_ISSUE: {
    title: "Your site's security certificate has a problem",
    cost: 'Visitors may see a full-page browser warning before they reach you. Almost nobody clicks past that',
    action:
      "Contact your hosting provider to fix your site's security certificate. It's usually a quick fix on their side",
    fixClass: FIX_CLASS.HTTPS_ISSUE ?? 'MANUAL',
    technical: 'TLS certificate invalid, expired, or hostname mismatch.',
  },
  LARGE_HTML: {
    title: '{n} pages are unusually heavy and slow to load',
    cost: 'Slow pages lose visitors before they see anything, and Google uses speed as a ranking signal. Worst on mobile data',
    action:
      "Make these pages lighter: compress large images, remove unused sections and embedded widgets. Your web developer can help with the rest",
    fixClass: FIX_CLASS.LARGE_HTML ?? 'APPROVAL',
    technical: 'HTML payload size exceeds performance threshold (> 2MB).',
  },
  THIN_CONTENT: {
    title: '{n} pages have light body copy compared with peer templates',
    cost: 'Pages with very light copy can miss buyer questions and commercial detail, even though Google has no fixed word-count rule',
    action:
      "Review these pages against stronger pages of the same type and add useful specifics (scope, specs, FAQs, or local proof) where visitors need more detail",
    fixClass: FIX_CLASS.THIN_CONTENT ?? 'MANUAL',
    technical: 'Main body copy is below the template-relative word baseline (advisory).',
  },
  URL_STRUCTURE_ISSUE: {
    title: '{n} page addresses differ from the audit guideline',
    cost: 'This address uses a format that differs from the audit guideline. We did not measure search display or click impact.',
    action:
      'Review whether each address is clear and consistent with the site. Change it only when there is a concrete reason, and preserve the old address with a redirect if you do.',
    fixClass: FIX_CLASS.URL_STRUCTURE_ISSUE ?? 'APPROVAL',
    technical: 'URL contains excessive query parameters, uppercase characters, or non-descriptive numeric tokens.',
  },
  SOFT_404: {
    title: '{n} pages say "page not found" while telling Google they are fine',
    cost: 'Google treats these as missing pages and drops them from search, and visitors who land on them hit a dead end',
    action:
      "If the page is gone for good, ask your web developer to make it return a proper not-found response or send visitors to the closest replacement page. If it should still exist, put its content back",
    fixClass: FIX_CLASS.SOFT_404 ?? 'MANUAL',
    technical: 'HTTP 200 response whose title, main heading or near-empty body reads as a not-found page (soft 404).',
  },
  ORPHAN_PAGE: {
    title: '{n} pages have no links pointing to them from your site',
    cost: 'No incoming internal HTML link was found in the pages checked. A URL can still be discovered through a sitemap or external link; this finding alone does not show that visitors or search engines cannot access it.',
    action:
      'Review whether these pages should be linked from relevant navigation or content. Keep useful links in place; this finding alone does not establish an indexing or ranking problem.',
    fixClass: FIX_CLASS.ORPHAN_PAGE ?? 'APPROVAL',
    technical: 'Page has zero internal incoming links.',
  },
  SCHEMA_PRODUCT_OFFERS: {
    title: '{n} product pages have incomplete Offer data',
    cost: 'This check did not find complete Offer price and availability data. Fixed-price markup is relevant only when those facts are published for the exact product; search display impact was not measured.',
    action:
      'Confirm whether each product is sold at a fixed visible price. For quote-only products, do not invent price or stock values; describe verified product specifications instead.',
    fixClass: FIX_CLASS.SCHEMA_PRODUCT_OFFERS ?? 'AUTO',
    technical: 'Missing Product Offer structured data (price, availability, priceCurrency).',
  },
  SCHEMA_PRODUCT_AGGREGATERATING: {
    title: '{n} product pages are missing star ratings in search',
    cost: 'Search results show plain links without gold review stars, which reduces shopper clicks and trust',
    action:
      "Ask your web developer to show your real review ratings to Google on product pages. Only use genuine reviews",
    fixClass: FIX_CLASS.SCHEMA_PRODUCT_AGGREGATERATING ?? 'AUTO',
    technical: 'Missing Product AggregateRating structured data (ratingValue, reviewCount).',
  },
};

/**
 * Pluralisation substitutions when n === 1.
 * Ensures "{n} pages have..." becomes "1 page has...", etc.
 */
const SINGULAR_REPLACEMENTS: Array<[RegExp, string]> = [
  [/\{n\}\s+pages\s+have\b/gi, '1 page has'],
  [/\{n\}\s+product\s+pages\s+are\b/gi, '1 product page is'],
  [/\{n\}\s+page\s+titles\s+get\b/gi, '1 page title gets'],
  [/\{n\}\s+page\s+titles\s+are\b/gi, '1 page title is'],
  [/\{n\}\s+pages\s+share\b/gi, '1 page shares'],
  [/\{n\}\s+pages\s+let\b/gi, '1 page lets'],
  [/\{n\}\s+search\s+descriptions\s+get\b/gi, '1 search description gets'],
  [/\{n\}\s+images\s+are\b/gi, '1 image is'],
  [/\{n\}\s+pages\s+don't\b/gi, "1 page doesn't"],
  [/\{n\}\s+pages\s+point\b/gi, '1 page points'],
  [/\{n\}\s+pages\s+tell\b/gi, '1 page tells'],
  [/\{n\}\s+pages\s+aren't\b/gi, "1 page isn't"],
  [/\{n\}\s+pages\s+are\b/gi, '1 page is'],
  [/\{n\}\s+links\s+on\s+your\s+site\s+lead\b/gi, '1 link on your site leads'],
  [/\{n\}\s+images\s+don't\b/gi, "1 image doesn't"],
  [/\{n\}\s+pages\s+bounce\b/gi, '1 page bounces'],
  [/\{n\}\s+pages\s+send\b/gi, '1 page sends'],
  [/\{n\}\s+pages\s+could\s+not\s+be\s+fetched\b/gi, '1 page could not be fetched'],
  [/\{n\}\s+pages\s+loaded\b/gi, '1 page loaded'],
  [/\{n\}\s+pages\s+blocked\b/gi, '1 page blocked'],
  [/\{n\}\s+secure\s+pages\s+are\b/gi, '1 secure page is'],
  [/\{n\}\s+page\s+addresses\s+are\b/gi, '1 page address is'],
];

export function renderCopy(
  issueType: string,
  ctx: { n: number; traffic?: number | null },
): { title: string; cost: string; action: string } {
  const copy = ISSUE_COPY[issueType];
  const n = Math.max(0, ctx.n);

  if (!copy) {
    const fallbackTitle =
      n === 1
        ? `1 page has an issue (${issueType.toLowerCase().replace(/_/g, ' ')})`
        : `${n} pages have an issue (${issueType.toLowerCase().replace(/_/g, ' ')})`;
    return {
      title: fallbackTitle,
      cost: 'Search traffic impact is not measured for these specific URLs yet (no matching clicks in the last 28 days, or Search Console is not connected).',
      action: 'Send the list of affected pages to your web developer so they can look at it.',
    };
  }

  // 1. Title formatting
  let title = copy.title;
  if (n === 1) {
    let matched = false;
    for (const [re, replacement] of SINGULAR_REPLACEMENTS) {
      if (re.test(title)) {
        title = title.replace(re, replacement);
        matched = true;
        break;
      }
    }
    if (!matched) {
      title = title.replace(/\{n\}\s+pages\b/gi, '1 page').replace(/\{n\}/g, '1');
    }
  } else {
    title = title.replace(/\{n\}/g, String(n));
  }

  // 2. Cost formatting — round measured percentages cleanly (never raw floats like 24.277456647398843%)
  let cost = copy.cost;
  if (ctx.traffic !== null && ctx.traffic !== undefined && !Number.isNaN(ctx.traffic)) {
    const rounded = Math.round(ctx.traffic * 10) / 10;
    const formattedPct = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
    cost = cost.replace(/\{traffic\}/g, `${formattedPct}% of the project's organic Search Console clicks (last 28 days)`);
  } else {
    // When ctx.traffic is null, drop the sentence containing {traffic}; never print "null%"
    // Split sentences by period followed by space or end of string
    const sentences = cost.split(/(?<=\.)\s+/);
    const retained = sentences.filter((s) => !s.includes('{traffic}'));
    if (retained.length > 0) {
      cost = retained.join(' ').trim();
    } else {
      cost = 'Search Console click exposure is unknown for these specific URLs in the last 28 days, or no usable data is connected.';
    }
    // Clean any trailing punctuation oddities if a sentence ended without period
    cost = cost.replace(/\s*\{traffic\}[^.]*(\.|$)/g, '').trim();
    if (!cost) {
      cost = 'Search Console click exposure is unknown for these specific URLs in the last 28 days, or no usable data is connected.';
    }
  }

  // 3. Action formatting
  const action = copy.action;

  return { title, cost, action };
}
