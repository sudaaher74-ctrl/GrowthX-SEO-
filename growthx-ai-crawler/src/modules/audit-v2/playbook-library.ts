import { BusinessTypeV2, PlatformTypeV2 } from './audit-v2.types';
import { SolutionCardStep } from '../../../prompts/v1/schemas';

export interface PlaybookSkeleton {
  checkId: string;
  summary: string;
  whyItMatters: string;
  steps: SolutionCardStep[];
  byPlatform: {
    nextjs: string;
    wordpress: string;
    shopify: string;
    generic: string;
  };
  readyToUse: {
    type: 'code' | 'copy' | 'table';
    content: string;
  };
  howToVerify: string[];
  commonMistakes: string[];
  effort: 'low' | 'medium' | 'high';
  impact: 'low' | 'medium' | 'high';
}

function pb(
  checkId: string,
  summary: string,
  whyItMatters: string,
  steps: SolutionCardStep[],
  byPlatform: PlaybookSkeleton['byPlatform'],
  readyToUse: PlaybookSkeleton['readyToUse'],
  howToVerify: string[],
  commonMistakes: string[],
  effort: PlaybookSkeleton['effort'],
  impact: PlaybookSkeleton['impact'],
): PlaybookSkeleton {
  return { checkId, summary, whyItMatters, steps, byPlatform, readyToUse, howToVerify, commonMistakes, effort, impact };
}

export const PLAYBOOK_LIBRARY: Record<string, PlaybookSkeleton> = {
  SCHEMA_PRODUCT_OFFERS: pb(
    'SCHEMA_PRODUCT_OFFERS',
    'Align Product structured data with your actual pricing model (Offer schema only when fixed prices exist).',
    'Search engines require Offer price/currency/availability to match visible page pricing; quote-only B2B sites should publish specs/MOQ instead.',
    [
      { n: 1, action: 'Confirm whether product pages show fixed public checkout prices or require a quote.', owner: 'owner', time: '5m' },
      { n: 2, action: 'Add JSON-LD Offer (price, priceCurrency, availability) matching visible prices, or Product specs/MOQ for quote-only catalogs.', owner: 'developer', time: '30m' },
    ],
    {
      nextjs: 'Render a <script type="application/ld+json"> block in your app/products/[slug]/page.tsx server component.',
      wordpress: 'Configure WooCommerce / Yoast Product schema or omit Offer pricing for quote-only catalogs.',
      shopify: 'Edit sections/main-product.liquid or product JSON-LD snippet to output product.selected_or_first_available_variant.price.',
      generic: 'Embed valid schema.org/Product JSON-LD in the HTML <head> matching visible page data.',
    },
    { type: 'code', content: '{"@context":"https://schema.org","@type":"Product","name":"Product Name"}' },
    ['Test 2 affected URLs in Google Rich Results Test after deploying.'],
    ['Never hardcode fake $0 or placeholder prices on quote-only B2B pages.'],
    'low',
    'high',
  ),

  ORPHAN_PAGE: pb(
    'ORPHAN_PAGE',
    'Add real <a href> internal links from category, collection, or navigation pages to orphaned URLs.',
    'Pages with 0 incoming HTML anchor links in the rendered DOM are harder for crawlers and users to discover.',
    [
      { n: 1, action: 'Check whether cards or buttons use JavaScript onClick handlers instead of <a href> anchors.', owner: 'developer', time: '15m' },
      { n: 2, action: 'Add descriptive <a href> links from parent category/hub pages to every orphaned URL.', owner: 'marketer', time: '30m' },
    ],
    {
      nextjs: 'Replace router.push() card divs with <Link href="/products/..."> components.',
      wordpress: 'Ensure archive/category templates wrap product and post cards in <a href="<?php the_permalink(); ?>">.',
      shopify: 'Verify card-product.liquid uses an <a href="{{ card_product.url }}"> anchor around the product title.',
      generic: 'Wrap clickable cards and listing items in standard HTML <a href="..."> elements.',
    },
    { type: 'table', content: 'Source Page | Target Orphan URL | Anchor Text' },
    ['Re-crawl and confirm incoming_anchors_rendered_dom >= 1 for each URL.'],
    ['Do not rely solely on XML sitemaps or JS click handlers without <a href> links.'],
    'medium',
    'high',
  ),

  DEAD_FOOTER_OR_NAV_LINKS: pb(
    'DEAD_FOOTER_OR_NAV_LINKS',
    'Replace placeholder href="#", empty href, and javascript: links in navigation and footer with real destination URLs.',
    'Dead navigation and footer links break user journeys (such as Privacy Policy or Terms) and waste crawl paths.',
    [
      { n: 1, action: 'Audit every nav and footer link flagged with href="#" or javascript:void(0).', owner: 'owner', time: '10m' },
      { n: 2, action: 'Point each link to its live canonical page (e.g., /privacy-policy, /terms) or remove unused placeholders.', owner: 'developer', time: '20m' },
    ],
    {
      nextjs: 'Update your shared <Header /> and <Footer /> components to use <Link href="/privacy-policy">.',
      wordpress: 'Update Appearance → Menus and replace "#" custom links with published page URLs.',
      shopify: 'Edit Online Store → Navigation and replace "#" menu items with real Pages/Policies.',
      generic: 'Update global header/footer templates so every <a> has a valid relative or HTTPS href.',
    },
    { type: 'copy', content: 'Replace <a href="#">Privacy Policy</a> with <a href="/privacy-policy">Privacy Policy</a>.' },
    ['Click every footer/nav link in a browser and verify HTTP 200.'],
    ['Leaving "#" placeholders live after launching a theme template.'],
    'low',
    'high',
  ),

  APEX_WWW_REDIRECT: pb(
    'APEX_WWW_REDIRECT',
    'Configure a permanent 301/308 redirect from the non-canonical hostname (apex <-> www) to one primary host.',
    'Serving HTTP 200 on both apex and www splits link equity and creates duplicate URLs.',
    [
      { n: 1, action: 'Choose one canonical hostname (either https://domain.com or https://www.domain.com).', owner: 'owner', time: '5m' },
      { n: 2, action: 'Add a permanent 301/308 edge redirect at DNS/CDN (Cloudflare/Vercel/Nginx) to the primary host.', owner: 'developer', time: '15m' },
    ],
    {
      nextjs: 'Set primary domain and 308 redirect in Vercel Project Settings → Domains (or next.config.ts redirects).',
      wordpress: 'Set WordPress/Site Address in Settings → General and enforce 301 redirect in .htaccess or Cloudflare.',
      shopify: 'Set Primary Domain in Settings → Domains and enable "Redirect all traffic to this domain".',
      generic: 'Add a server/CDN 301 redirect rule from non-canonical host to canonical host.',
    },
    { type: 'code', content: 'curl -I https://example.com  # Expect HTTP/2 301 -> https://www.example.com/' },
    ['Run curl -I on both apex and www and confirm one returns 301/308 to the other.'],
    ['Using a 302 temporary redirect instead of 301/308.'],
    'low',
    'high',
  ),

  CARDS_WITHOUT_ANCHORS: pb(
    'CARDS_WITHOUT_ANCHORS',
    'Convert JavaScript-clickable product or service cards into semantic <a href> links.',
    'Crawlers follow <a href> attributes reliably; div[onclick] cards can leave detail pages undiscovered.',
    [
      { n: 1, action: 'Locate card components using onClick, data-href, or role="link" without a child <a>.', owner: 'developer', time: '15m' },
      { n: 2, action: 'Wrap the card title or container in a real <a href="..."> element.', owner: 'developer', time: '25m' },
    ],
    {
      nextjs: 'Use Next.js <Link href={item.url}> instead of <div onClick={() => router.push(item.url)}>.',
      wordpress: 'Update the card loop template partial to output <a href="<?php the_permalink(); ?>">.',
      shopify: 'Ensure collection grid cards render <a href="{{ product.url }}">.',
      generic: 'Replace div click handlers with native <a href="..."> anchors.',
    },
    { type: 'code', content: '<Link href="/products/item" className="card"><h3>Item</h3></Link>' },
    ['Inspect rendered DOM and confirm document.querySelectorAll("a[href]") includes every card target.'],
    ['Keeping onclick on outer div without an inner <a href>.'],
    'medium',
    'medium',
  ),

  LOGO_AS_H1: pb(
    'LOGO_AS_H1',
    'Change the header logo wrapper from <h1> to <a>/<span> and place a descriptive <h1> in the main page body.',
    'Using the header logo as the only <h1> repeats identical branding across every page instead of describing page topic.',
    [
      { n: 1, action: 'Change the site header logo tag from <h1> to <span> or <a href="/">.', owner: 'developer', time: '10m' },
      { n: 2, action: 'Render a unique, descriptive <h1> inside <main> on each page template.', owner: 'marketer', time: '20m' },
    ],
    {
      nextjs: 'Update Header.tsx logo to <span> and set <h1> in each page.tsx.',
      wordpress: 'Disable "H1 on site title" in theme customizer or header.php.',
      shopify: 'Edit sections/header.liquid to use <span> for header__heading-link.',
      generic: 'Use <span> in <header> and reserve <h1> for main page headline.',
    },
    { type: 'code', content: '<header><a href="/"><span>Brand Name</span></a></header><main><h1>Page Topic</h1></main>' },
    ['Inspect page DOM to verify <h1> matches the page topic, not the navbar logo.'],
    ['Leaving two <h1> tags or hiding the main <h1> with display:none.'],
    'low',
    'low',
  ),

  SOCIAL_PROFILE_TYPE: pb(
    'SOCIAL_PROFILE_TYPE',
    'Link your official company social profile (e.g., linkedin.com/company/...) instead of a personal profile.',
    'Company pages reinforce brand entity signals and prevent personal account changes from breaking site links.',
    [
      { n: 1, action: 'Verify your official company page URL on LinkedIn/social channels.', owner: 'marketer', time: '10m' },
      { n: 2, action: 'Update footer social links and Organization sameAs JSON-LD to the company URL.', owner: 'developer', time: '10m' },
    ],
    {
      nextjs: 'Update footer social links array and Organization JSON-LD sameAs.',
      wordpress: 'Update Theme Options / Social Links widget and Yoast Organization social profiles.',
      shopify: 'Update Theme Settings → Social media links.',
      generic: 'Replace personal profile URLs in footer and Organization schema.',
    },
    { type: 'copy', content: 'Use https://www.linkedin.com/company/your-brand/ in footer & Organization sameAs.' },
    ['Confirm footer social link opens the company page.'],
    ['Linking an employee personal profile in sitewide footer.'],
    'low',
    'low',
  ),

  THIN_CONTENT: pb(
    'THIN_CONTENT',
    'Expand primary pages that fall below their page-type minimum word threshold with useful buyer information.',
    'Very short pages often lack the specifications, answers, and context needed to satisfy searchers.',
    [
      { n: 1, action: 'Review flagged pages against their page-type word threshold (home/category/product/article).', owner: 'marketer', time: '20m' },
      { n: 2, action: 'Add real product specs, applications, FAQs, and comparison details without fluff.', owner: 'marketer', time: '60m' },
    ],
    {
      nextjs: 'Expand markdown/CMS body fields rendered in your page component.',
      wordpress: 'Edit the page/post content in the block editor and add structured FAQ/spec sections.',
      shopify: 'Add detailed product descriptions, specs metafields, and collection intro copy.',
      generic: 'Add substantive, original copy directly in HTML (avoid hidden tabs).',
    },
    { type: 'copy', content: 'Include: 1) Who it is for, 2) Key specifications, 3) Common applications, 4) 2–3 FAQs.' },
    ['Re-crawl flagged URLs and verify word count meets page_type threshold.'],
    ['Stuffing repetitive keywords instead of helpful details.'],
    'medium',
    'medium',
  ),

  MISSING_TITLE: pb(
    'MISSING_TITLE',
    'Add a unique, descriptive <title> tag (within configured length bounds) to every primary indexable URL.',
    'The title tag is the primary headline shown in search results and browser tabs.',
    [
      { n: 1, action: 'Write unique titles including primary topic + brand name.', owner: 'marketer', time: '20m' },
      { n: 2, action: 'Ensure page templates output <title> in <head>.', owner: 'developer', time: '15m' },
    ],
    {
      nextjs: 'Export generateMetadata() returning { title } in each route page.tsx.',
      wordpress: 'Set SEO Title in Yoast/RankMath or enable title-tag theme support.',
      shopify: 'Fill Search engine listing → Page title in Shopify Admin and verify theme.liquid renders {{ page_title }}.',
      generic: 'Add a unique <title>...</title> inside <head>.',
    },
    { type: 'copy', content: 'Primary Topic / Product Name | Brand Name (50–60 chars)' },
    ['View page source and confirm non-empty <title> in <head>.'],
    ['Using identical fallback titles across multiple routes.'],
    'low',
    'high',
  ),

  MISSING_META_DESCRIPTION: pb(
    'MISSING_META_DESCRIPTION',
    'Write unique meta descriptions (120–155 chars) summarizing page value for primary indexable URLs.',
    'Clear meta descriptions improve search snippet clarity and click relevance.',
    [
      { n: 1, action: 'Draft concise descriptions tailored to each page’s unique offering.', owner: 'marketer', time: '30m' },
      { n: 2, action: 'Render <meta name="description" content="..."> in <head>.', owner: 'developer', time: '15m' },
    ],
    {
      nextjs: 'Return description in generateMetadata() for dynamic and static routes.',
      wordpress: 'Set Meta Description in Yoast/RankMath.',
      shopify: 'Fill Search engine listing → Meta description on products, collections, and pages.',
      generic: 'Output <meta name="description" content="..."> inside <head>.',
    },
    { type: 'copy', content: 'Concise 120–155 character summary with primary value proposition.' },
    ['Inspect <meta name="description"> in rendered HTML.'],
    ['Duplicating the homepage description on product/collection templates.'],
    'low',
    'medium',
  ),

  MISSING_H1: pb(
    'MISSING_H1',
    'Add a single, visible <h1> heading matching the main topic of each flagged page.',
    'The H1 heading communicates the primary subject of the page to readers and crawlers.',
    [
      { n: 1, action: 'Confirm the template renders an explicit <h1> (not just styled <div>/<h2>).', owner: 'developer', time: '15m' },
      { n: 2, action: 'Write a clear, natural headline for each affected page.', owner: 'marketer', time: '15m' },
    ],
    {
      nextjs: 'Render <h1>{title}</h1> in the main content area of the page component.',
      wordpress: 'Ensure the theme outputs <h1 class="entry-title"><?php the_title(); ?></h1>.',
      shopify: 'Verify product/collection/page sections use <h1> for the main heading.',
      generic: 'Place one visible <h1> element inside <main>.',
    },
    { type: 'code', content: '<main><h1>Primary Page Heading</h1></main>' },
    ['Check rendered DOM for a visible <h1> inside <main>.'],
    ['Using CSS-styled <p> or <div> instead of <h1>.'],
    'low',
    'high',
  ),

  DUPLICATE_TITLE: pb(
    'DUPLICATE_TITLE',
    'Make <title> tags unique across distinct indexable pages by including page-specific attributes.',
    'Duplicate titles make distinct pages look identical in search results.',
    [
      { n: 1, action: 'Identify shared template patterns causing identical titles.', owner: 'marketer', time: '15m' },
      { n: 2, action: 'Include dynamic page/category/pagination identifiers in title templates.', owner: 'developer', time: '20m' },
    ],
    {
      nextjs: 'Compute unique title strings in generateMetadata({ params, searchParams }).',
      wordpress: 'Use Yoast/RankMath title variables (%%title%% %%page%% %%sep%% %%sitename%%).',
      shopify: 'Update theme.liquid <title> logic to append current_tags and current_page.',
      generic: 'Parameterize <title> templates per route/entity.',
    },
    { type: 'copy', content: '{Category Name} — Page {N} | {Brand}' },
    ['Re-crawl and verify duplicate title group count drops to 0.'],
    ['Ignoring paginated ?page=2 or filtered URLs without canonicals.'],
    'low',
    'medium',
  ),

  DUPLICATE_META_DESCRIPTION: pb(
    'DUPLICATE_META_DESCRIPTION',
    'Differentiate meta descriptions across pages sharing the same boilerplate text.',
    'Unique descriptions distinguish each page in search results.',
    [
      { n: 1, action: 'Replace global fallback meta description with dynamic or page-specific summaries.', owner: 'marketer', time: '30m' },
      { n: 2, action: 'Update template fallback logic to pull excerpt/category specifics.', owner: 'developer', time: '20m' },
    ],
    {
      nextjs: 'Generate page-specific descriptions in generateMetadata().',
      wordpress: 'Use dynamic excerpt/taxonomy description templates in Yoast/RankMath.',
      shopify: 'Remove hardcoded sitewide fallback in theme.liquid and populate per-resource descriptions.',
      generic: 'Bind <meta name="description"> to each page’s unique summary.',
    },
    { type: 'copy', content: 'Explore {Page/Category} from {Brand}: {unique differentiator}.' },
    ['Verify distinct <meta name="description"> across flagged URLs.'],
    ['Leaving default theme meta description untouched.'],
    'low',
    'low',
  ),

  BROKEN_INTERNAL_LINK: pb(
    'BROKEN_INTERNAL_LINK',
    'Fix or remove internal links pointing to HTTP 404/410 URLs.',
    'Broken internal links create dead ends for visitors and waste crawl budget.',
    [
      { n: 1, action: 'Export source pages linking to each 404 target URL.', owner: 'developer', time: '10m' },
      { n: 2, action: 'Update links to the live replacement URL or set up a 301 redirect if moved.', owner: 'developer', time: '20m' },
    ],
    {
      nextjs: 'Update <Link href> references and add permanent redirects in next.config.ts if URLs moved.',
      wordpress: 'Update post/menu links and add 301 redirects via Redirection plugin.',
      shopify: 'Update navigation/content links and add URL Redirects in Online Store → Navigation.',
      generic: 'Update broken <a href> attributes on source pages.',
    },
    { type: 'table', content: 'Source URL | Broken Target (404) | Replacement URL' },
    ['Re-crawl source pages and verify 0 internal 404 targets.'],
    ['Redirecting all 404s to the homepage instead of the closest matching page.'],
    'low',
    'high',
  ),

  REDIRECT_CHAIN: pb(
    'REDIRECT_CHAIN',
    'Update internal links and redirect rules so URLs resolve in a single hop (no 301 -> 301 chains).',
    'Multi-hop redirect chains add latency and weaken link signals.',
    [
      { n: 1, action: 'Trace each chain from initial URL to final 200 destination.', owner: 'developer', time: '10m' },
      { n: 2, action: 'Point internal links directly to the final URL and collapse intermediate redirects.', owner: 'developer', time: '20m' },
    ],
    {
      nextjs: 'Point <Link> directly to final canonical route and consolidate next.config.ts redirects.',
      wordpress: 'Flatten chained rules in .htaccess / Redirection plugin.',
      shopify: 'Update internal links to final /collections/ or /products/ URL.',
      generic: 'Replace intermediate redirect hops with direct 1-hop 301s.',
    },
    { type: 'code', content: 'Hop 1 (/old-a) -> Final (/new-b) directly (remove /mid-a)' },
    ['Verify curl -IL shows at most 1 redirect hop before HTTP 200.'],
    ['Creating redirect loops between trailing slash and www rules.'],
    'medium',
    'medium',
  ),

  MISSING_CANONICAL: pb(
    'MISSING_CANONICAL',
    'Add a self-referencing <link rel="canonical" href="..."> tag to every indexable page.',
    'Explicit canonical tags tell search engines which URL version is authoritative.',
    [
      { n: 1, action: 'Confirm the preferred URL format (protocol, www, trailing slash).', owner: 'owner', time: '5m' },
      { n: 2, action: 'Output <link rel="canonical"> in <head> using the clean URL without tracking params.', owner: 'developer', time: '15m' },
    ],
    {
      nextjs: 'Set alternates: { canonical: "/path" } in generateMetadata().',
      wordpress: 'Ensure Yoast/RankMath canonical output is enabled in wp_head.',
      shopify: 'Verify theme.liquid includes <link rel="canonical" href="{{ canonical_url }}">.',
      generic: 'Render absolute clean URL in <link rel="canonical">.',
    },
    { type: 'code', content: '<link rel="canonical" href="https://example.com/page" />' },
    ['Inspect <head> for a single absolute rel="canonical" URL.'],
    ['Including utm_ or filter query parameters inside the canonical URL.'],
    'low',
    'medium',
  ),

  CANONICAL_MISMATCH: pb(
    'CANONICAL_MISMATCH',
    'Audit pages whose rel="canonical" points elsewhere and align internal links/sitemaps with the true primary URL.',
    'Conflicting canonicals and internal links send mixed signals about which URL should be indexed.',
    [
      { n: 1, action: 'Check whether the target canonical URL is intentional (e.g., variant) or a template bug.', owner: 'developer', time: '15m' },
      { n: 2, action: 'Fix mistaken canonicals or remove non-canonical URLs from sitemaps and main nav.', owner: 'developer', time: '20m' },
    ],
    {
      nextjs: 'Fix metadataBase and alternates.canonical per dynamic route.',
      wordpress: 'Clear incorrect custom canonical overrides in Yoast/RankMath.',
      shopify: 'Link to {{ product.url }} without ?variant= in collection grids.',
      generic: 'Ensure canonical URLs match sitemap and primary internal link URLs.',
    },
    { type: 'table', content: 'Crawled URL | Declared Canonical | Action' },
    ['Verify canonical URL matches the intended primary page.'],
    ['Pointing paginated ?page=2+ pages canonically back to page 1.'],
    'medium',
    'medium',
  ),

  SLOW_PAGE_RESPONSE: pb(
    'SLOW_PAGE_RESPONSE',
    'Reduce server TTFB and page response time below 1,000 ms via caching and query optimization.',
    'Slow server responses degrade user experience and limit how efficiently crawlers can fetch your site.',
    [
      { n: 1, action: 'Measure TTFB on the slowest flagged URLs to isolate origin vs asset bottlenecks.', owner: 'developer', time: '15m' },
      { n: 2, action: 'Enable page/CDN caching, compress responses (Brotli/gzip), and optimize heavy DB queries.', owner: 'developer', time: '60m' },
    ],
    {
      nextjs: 'Use ISR/Static caching (revalidate), edge CDN caching, and next/image optimization.',
      wordpress: 'Enable full-page caching (WP Rocket/Cloudflare APO) and audit slow plugins.',
      shopify: 'Defer heavy third-party app scripts and optimize oversized hero images.',
      generic: 'Add Cache-Control headers, CDN edge caching, and compress HTML/CSS/JS.',
    },
    { type: 'code', content: 'Cache-Control: public, s-maxage=3600, stale-while-revalidate=86400' },
    ['Re-test response time and confirm TTFB < 1,000 ms.'],
    ['Disabling CDN caching on public catalog pages.'],
    'high',
    'high',
  ),

  MISSING_STRUCTURED_DATA: pb(
    'MISSING_STRUCTURED_DATA',
    'Add relevant schema.org JSON-LD (Organization, LocalBusiness, Product, or Article) matching visible page content.',
    'Clean structured data helps search engines and AI systems understand your entity and offerings accurately.',
    [
      { n: 1, action: 'Select the schema type matching your business profile and page type.', owner: 'marketer', time: '10m' },
      { n: 2, action: 'Add valid JSON-LD populated from real on-page data.', owner: 'developer', time: '30m' },
    ],
    {
      nextjs: 'Render JSON-LD <script type="application/ld+json"> inside server page components.',
      wordpress: 'Configure Yoast/RankMath Schema settings for Organization and content types.',
      shopify: 'Include Organization JSON-LD on homepage and Product JSON-LD on product templates.',
      generic: 'Embed schema.org JSON-LD matching visible page entities.',
    },
    { type: 'code', content: '{"@context":"https://schema.org","@type":"Organization","name":"Brand","url":"https://example.com"}' },
    ['Validate rendered URL in Schema Markup Validator / Rich Results Test.'],
    ['Adding schema claims not visible on the page.'],
    'medium',
    'medium',
  ),

  IMAGE_MISSING_ALT: pb(
    'IMAGE_MISSING_ALT',
    'Add concise, descriptive alt attributes to meaningful product and content images.',
    'Alt text improves accessibility for screen readers and helps search engines understand visual assets.',
    [
      { n: 1, action: 'Identify meaningful content/product images missing alt attributes (leave decorative icons alt="").', owner: 'marketer', time: '20m' },
      { n: 2, action: 'Populate descriptive alt text in CMS media library or template attributes.', owner: 'developer', time: '20m' },
    ],
    {
      nextjs: 'Pass descriptive alt={item.title} to <Image /> components.',
      wordpress: 'Fill Alt Text in Media Library and ensure templates use get_post_meta(_wp_attachment_image_alt).',
      shopify: 'Edit product media alt text in Shopify Admin and verify img_tag outputs image.alt.',
      generic: 'Add descriptive alt="..." attributes to content <img> tags.',
    },
    { type: 'copy', content: 'alt="Stainless steel 316 industrial gate valve — side view"' },
    ['Inspect DOM for <img> elements without alt attributes.'],
    ['Stuffing keywords into image alt text.'],
    'low',
    'low',
  ),
};

export function getPlaybookForCheck(
  checkId: string,
  businessType: BusinessTypeV2,
  _platform: PlatformTypeV2,
): PlaybookSkeleton | null {
  const key = checkId.toUpperCase();
  const base = PLAYBOOK_LIBRARY[key];
  if (!base) return null;

  if (key === 'SCHEMA_PRODUCT_OFFERS' && businessType === 'b2b_quote') {
    return {
      ...base,
      summary: 'Publish structured B2B product specifications, MOQ, Incoterms, and certifications (omit fixed e-commerce Offer pricing).',
      whyItMatters:
        'Quote-only B2B buyers and AI search look for MOQ, material grades, lead times, and Incoterms rather than retail cart pricing.',
      steps: [
        { n: 1, action: 'Confirm product pages do not publish fixed online retail prices.', owner: 'owner', time: '5m' },
        { n: 2, action: 'Add visible MOQ, Incoterms (FOB/CIF/EXW), and certification details + Product JSON-LD without fake Offer prices.', owner: 'developer', time: '30m' },
      ],
      readyToUse: {
        type: 'copy',
        content: 'MOQ: [from catalog] | Incoterms: FOB / CIF | Certifications: [verified on site] | Inquiry CTA: Request a Quote',
      },
    };
  }

  return base;
}
