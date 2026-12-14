export type GuidePlatform =
  | "wordpress"
  | "shopify"
  | "webflow"
  | "wix"
  | "developer";

export const GUIDE_PLATFORMS: { id: GuidePlatform; label: string }[] = [
  { id: "wordpress", label: "WordPress" },
  { id: "shopify", label: "Shopify" },
  { id: "webflow", label: "Webflow" },
  { id: "wix", label: "Wix / Squarespace" },
  { id: "developer", label: "Developer / Code" },
];

export type FixDifficulty = "no_code" | "cms_or_dev" | "developer";

export interface IssueFixGuide {
  /** Plain-English explanation of what is actually wrong */
  whatIsWrong: string;
  /** Why this matters to customers, clicks, and revenue */
  whyItMatters: string;
  /** Plain-English who-can-do-this classification */
  difficulty: FixDifficulty;
  difficultyLabel: string;
  estimatedTime: string;
  /** Tailored step-by-step instructions for every common platform */
  platformSteps: Record<GuidePlatform, string[]>;
  /** Optional ready-to-copy snippet or example */
  exampleLabel?: string;
  exampleCode?: string;
  /** Plain-English checklist to confirm the fix worked */
  verifySteps: string[];
  /** Ready-to-send handoff message for WhatsApp, Slack, or Email */
  developerHandoff: string;
}

export interface IssueGuideInput {
  title: string;
  issueType?: string | null;
  summary?: string | null;
  recommendedAction?: string | null;
  evidence?: string | null;
  domain?: string | null;
  affectedPages?: string[];
  fixClass?: string | null;
  source?: string | null;
}

function cleanOrigin(domain?: string | null): string {
  const host = (domain || "yourwebsite.com")
    .replace(/^https?:\/\//i, "")
    .replace(/\/+$/, "");
  return `https://${host}`;
}

function buildHandoffText(
  title: string,
  whatIsWrong: string,
  whyItMatters: string,
  devSteps: string[],
  affectedPages: string[],
  recommendedAction?: string | null,
  evidence?: string | null,
  exampleCode?: string,
): string {
  const lines: string[] = [
    `Hi! Could you please help fix this issue on our website?`,
    ``,
    `Issue: ${title}`,
    `What's wrong: ${whatIsWrong}`,
    `Why it matters: ${whyItMatters}`,
  ];

  if (affectedPages.length > 0) {
    lines.push(``, `Affected pages (${affectedPages.length}):`);
    for (const url of affectedPages) {
      lines.push(`- ${url}`);
    }
  }

  if (recommendedAction?.trim()) {
    lines.push(``, `Specific recommendation:`, recommendedAction.trim());
  }

  if (evidence?.trim()) {
    lines.push(``, `Crawl evidence:`, evidence.trim());
  }

  lines.push(``, `Steps to fix:`);
  devSteps.forEach((step, idx) => {
    lines.push(`${idx + 1}. ${step}`);
  });

  if (exampleCode) {
    lines.push(``, `Reference example:`, exampleCode);
  }

  lines.push(``, `Once updated, please let me know so I can verify it live.`);
  return lines.join("\n");
}

/**
 * Translates any SEO audit finding, search opportunity, or technical defect
 * into a complete, jargon-free explanation and platform-by-platform solution
 * so non-technical website owners never feel stuck or confused.
 */
export function getIssueFixGuide(input: IssueGuideInput): IssueFixGuide {
  const origin = cleanOrigin(input.domain);
  const pages = (input.affectedPages ?? []).filter(Boolean);
  const firstUrl = pages[0] || `${origin}/`;
  // Match strictly on finding type & title FIRST so unrelated words in summaries
  // (like "CTR" or "description") never hijack Schema, Search Console, or GA4 guides.
  const primaryKey = `${input.issueType ?? ""} ${input.title}`.toUpperCase();
  const key = `${input.issueType ?? ""} ${input.title} ${input.summary ?? ""} ${input.source ?? ""}`.toUpperCase();

  const finalize = (spec: {
    whatIsWrong: string;
    whyItMatters: string;
    difficulty: FixDifficulty;
    estimatedTime: string;
    platformSteps: Record<GuidePlatform, string[]>;
    exampleLabel?: string;
    exampleCode?: string;
    verifySteps: string[];
  }): IssueFixGuide => {
    const difficultyLabel =
      spec.difficulty === "no_code"
        ? "No coding needed"
        : spec.difficulty === "cms_or_dev"
          ? "Easy in CMS or with developer"
          : "Best sent to developer";

    return {
      ...spec,
      difficultyLabel,
      developerHandoff: buildHandoffText(
        input.title,
        spec.whatIsWrong,
        spec.whyItMatters,
        spec.platformSteps.developer,
        pages,
        input.recommendedAction,
        input.evidence,
        spec.exampleCode,
      ),
    };
  };

  if (input.issueType === "JS_RENDER_REQUIRED") {
    const additional = /initial HTML already includes core tags and links/i.test(input.summary ?? "");
    const core = /core page content was available only after JavaScript/i.test(input.summary ?? "");
    const compare = `Compare the initial HTML with the rendered main content at ${firstUrl}. Identify which headings, text and links appear only after scripts run.`;
    const action = additional
      ? "If the added section is optional, record that decision. If visitors need it without JavaScript, include it in the initial page template."
      : core
        ? "Render the missing essential content in the initial page template."
        : "Confirm whether the difference affects essential content before changing the template.";
    const steps = [compare, action];
    return finalize({
      whatIsWrong: input.summary?.trim() || "The crawl observed a difference after JavaScript rendering.",
      whyItMatters: "Readers that do not run scripts receive the initial HTML. The crawl does not measure search indexing.",
      difficulty: "developer",
      estimatedTime: "Depends on the template",
      platformSteps: { wordpress: steps, shopify: steps, webflow: steps, wix: steps, developer: steps },
      verifySteps: ["Fetch the same URL with and without JavaScript and compare the identified section, title and navigation again."],
    });
  }

  // ── 0. Exact rule_id matches FIRST (prevents generic keyword hijacking across all 6+ specialized rules) ──
  const exactRuleId = (input.issueType ?? "").trim().toUpperCase();

  if (exactRuleId === "REPEATED_BRAND_SUFFIX") {
    return finalize({
      whatIsWrong:
        "This page's <title> tag repeats the brand name suffix more than once (usually because both the page title and the global layout template append it).",
      whyItMatters:
        "Repeated brand suffixes waste search snippet headline space and increase the likelihood of Google rewriting your title link.",
      difficulty: "cms_or_dev",
      estimatedTime: "10–15 mins",
      platformSteps: {
        wordpress: [
          "Open your SEO plugin Title Separator / Template settings and verify the brand suffix is appended only once.",
          "Edit affected page titles that manually include the brand name at the end.",
        ],
        shopify: [
          "Inspect layout/theme.liquid around <title> and ensure shop.name is not duplicated when page_title already includes it.",
        ],
        webflow: [
          "Check Page Settings → SEO Title Tag and remove the redundant repeated brand suffix.",
        ],
        wix: [
          "Open SEO Tools → SEO Settings and verify the site name pattern is not doubled on individual page titles.",
        ],
        developer: [
          "Inspect your root layout title template (e.g., Next.js metadata title.template) so the brand suffix is appended once and never duplicated.",
        ],
      },
      exampleLabel: "Clean single brand suffix",
      exampleCode: `<title>Commercial Office Interior Design | Brand Name</title>`,
      verifySteps: [
        `Re-crawl ${firstUrl} and confirm the <title> contains the brand suffix at most once.`,
      ],
    });
  }

  if (exactRuleId === "INTENTIONAL_FORM_PREFILL_CANONICAL") {
    return finalize({
      whatIsWrong:
        "This parameterized contact or inquiry URL intentionally prefills form fields and consolidates search signals to the clean base contact page via its canonical tag.",
      whyItMatters:
        "This is expected UX behavior — no destructive redirect is needed, and stripping parameters would break helpful form prefilling.",
      difficulty: "no_code",
      estimatedTime: "5 mins",
      platformSteps: {
        wordpress: ["Keep the canonical tag pointing to the clean base contact URL and omit parameterized form URLs from sitemap.xml."],
        shopify: ["Keep canonical pointing to the base contact page; do not redirect away helpful prefill parameters."],
        webflow: ["Verify the canonical tag points to the base contact URL and keep the form prefill parameters working."],
        wix: ["No destructive redirect needed; keep canonical pointing to the base contact page."],
        developer: [
          "Preserve the query parameter form prefill behavior and retain <link rel=\"canonical\"> pointing to the clean base contact URL.",
          "Ensure parameterized contact URLs are omitted from XML sitemaps.",
        ],
      },
      verifySteps: [
        "Confirm prefilled inquiry links still load with preselected options and declare the clean base URL as canonical.",
      ],
    });
  }

  if (exactRuleId === "SLOW_SERVER_TTFB") {
    return finalize({
      whatIsWrong:
        "Your web server takes over 1 second just to start answering requests before the browser can begin drawing the page.",
      whyItMatters:
        "Slow server response times delay every page load and hurt Core Web Vitals (LCP).",
      difficulty: "developer",
      estimatedTime: "20–30 mins",
      platformSteps: {
        wordpress: [
          "Enable page caching and connect your domain to a CDN to cache HTML and static assets closer to visitors.",
          "Audit slow database queries or heavy plugins running on every request.",
        ],
        shopify: [
          "Remove unused storefront apps adding Liquid rendering overhead and audit heavy collection loops.",
        ],
        webflow: ["Reduce nested CMS Collection Lists on this page and republish to Webflow's edge CDN."],
        wix: ["Enable page caching in Site Speed Dashboard and remove heavy third-party widgets above the fold."],
        developer: [
          `Measure TTFB on ${firstUrl} and add CDN/edge caching (Cache-Control / s-maxage or ISR/static rendering).`,
          "Profile slow backend queries or uncached API calls blocking initial HTML response.",
        ],
      },
      verifySteps: [`Re-check ${firstUrl} and confirm server response time improves cleanly.`],
    });
  }

  if (exactRuleId === "IMAGE_CLS_DIMENSIONS_MISSING") {
    return finalize({
      whatIsWrong:
        "Multiple images on this page do not declare explicit width and height attributes, so the browser cannot reserve layout space before they load.",
      whyItMatters:
        "Content jumps down the screen as images load on mobile, degrading Cumulative Layout Shift (CLS).",
      difficulty: "cms_or_dev",
      estimatedTime: "10–15 mins",
      platformSteps: {
        wordpress: ["Enable explicit image dimensions in your theme or caching plugin and verify width/height attributes on <img> tags."],
        shopify: ["Use Shopify's image_tag filter or pass explicit width and height attributes in Liquid templates."],
        webflow: ["Set explicit Width and Height or Aspect Ratio on each image in Designer and Publish."],
        wix: ["Set fixed container aspect ratios on image galleries and strips, then Publish."],
        developer: [
          "Add explicit width and height HTML attributes (or CSS aspect-ratio) to every <img> element.",
          "In Next.js, use next/image with explicit dimensions or a fixed aspect-ratio wrapper.",
        ],
      },
      exampleLabel: "Clean image markup preventing layout shifts",
      exampleCode: `<img src="/hero.webp" alt="Product hero photograph" width="800" height="600" />`,
      verifySteps: ["Reload on a throttled connection and verify zero layout jump while images load."],
    });
  }

  if (exactRuleId === "INTERNAL_NOFOLLOW_LEAK") {
    return finalize({
      whatIsWrong: "One or more internal links pointing to pages on your own website carry rel=\"nofollow\".",
      whyItMatters: "Nofollow prevents internal links from passing normal crawl discovery and link equity across your own site.",
      difficulty: "cms_or_dev",
      estimatedTime: "5–10 mins",
      platformSteps: {
        wordpress: ["Edit the affected page or menu item and remove rel=\"nofollow\" from internal links."],
        shopify: ["Remove rel=\"nofollow\" from internal navigation or template links in theme Liquid files."],
        webflow: ["Delete the rel=\"nofollow\" custom attribute from the internal link element and Publish."],
        wix: ["Disable the nofollow toggle on the flagged internal link."],
        developer: ["Remove rel=\"nofollow\" from internal <a> anchors targeting indexable routes on your own domain."],
      },
      verifySteps: ["Inspect the updated internal link in browser DevTools and confirm rel=\"nofollow\" is gone."],
    });
  }

  if (exactRuleId === "TEMPORARY_REDIRECT_302") {
    return finalize({
      whatIsWrong: "This URL uses a temporary (HTTP 302/307) redirect instead of a permanent (HTTP 301/308) redirect.",
      whyItMatters: "Permanent moves should use 301/308 so search engines consolidate signals onto the destination URL.",
      difficulty: "cms_or_dev",
      estimatedTime: "5–10 mins",
      platformSteps: {
        wordpress: ["Change the redirect rule from 302 to 301 Permanent in your redirect manager or .htaccess."],
        shopify: ["Save the redirect in Online Store → Navigation → URL Redirects (permanent 301)."],
        webflow: ["Update the rule under Site Settings → Publishing → 301 Redirects and Publish."],
        wix: ["Save a permanent 301 redirect in Marketing & SEO → URL Redirect Manager."],
        developer: ["Update server/CDN/router redirect rules to return HTTP 301 or 308 permanently."],
      },
      verifySteps: ["Verify curl -I returns HTTP 301/308 directly to the final destination."],
    });
  }

  if (exactRuleId === "BROKEN_HEADING_HIERARCHY" || exactRuleId === "LOW_CONTENT_SIGNAL_RATIO") {
    const isSignal = exactRuleId === "LOW_CONTENT_SIGNAL_RATIO";
    return finalize({
      whatIsWrong: isSignal
        ? "A large portion of this page's HTML consists of repeated boilerplate chrome compared to unique main content."
        : "Heading tags skip levels (for example jumping from H1 directly to H4), weakening document outline clarity.",
      whyItMatters: isSignal
        ? "Clear unique main copy helps visitors and crawlers understand what makes this specific page useful."
        : "Sequential H1 → H2 → H3 headings improve accessibility for screen readers and page structure clarity.",
      difficulty: "cms_or_dev",
      estimatedTime: "15–20 mins",
      platformSteps: {
        wordpress: [isSignal ? "Add concise, page-specific information inside the main body region." : "Update skipped heading blocks so sections follow H1 → H2 → H3 order."],
        shopify: [isSignal ? "Add product/collection-specific details in the main template section." : "Adjust section heading tags in theme templates to follow sequential order."],
        webflow: [isSignal ? "Expand unique page copy inside <main> and trim redundant repeated blocks." : "Update heading levels in Designer to preserve H1 → H2 → H3 hierarchy."],
        wix: [isSignal ? "Add page-specific details to the main content section." : "Ensure section titles use H2 and subsections use H3 sequentially."],
        developer: [
          isSignal
            ? "Keep navigation/footer inside <header>/<nav>/<footer> and enrich unique content inside <main>."
            : "Update template heading tags so levels progress sequentially without skipping from H1 to H4.",
        ],
      },
      verifySteps: ["Re-crawl the page and confirm heading hierarchy and main content extraction are clean."],
    });
  }

  // ── 0b. High-specificity guides matched on primaryKey (type + title) ──

  if (
    primaryKey.includes("SEARCH CONSOLE") ||
    primaryKey.includes("GSC") ||
    (primaryKey.includes("CONNECT") && primaryKey.includes("INTEGRATION"))
  ) {
    return finalize({
      whatIsWrong:
        input.summary?.trim() ||
        "Google Search Console is either not connected yet or has not synced recent click data for this website.",
      whyItMatters:
        "Search Console is the only source of exact Google search clicks, impressions, keyword rankings, and indexing alerts for your site.",
      difficulty: "no_code",
      estimatedTime: "2–3 mins",
      platformSteps: {
        wordpress: [
          "Open Settings → Integrations in Reigel.",
          "Click Connect Google and sign in with the Google account that owns your Search Console property.",
          "Pick your website property (e.g. sc-domain:yourdomain.com) and click Save.",
        ],
        shopify: [
          "Open Settings → Integrations in Reigel.",
          "Click Connect Google and select your verified Search Console property for your store.",
          "Return to Organic Search and click Refresh to load 28-day search clicks.",
        ],
        webflow: [
          "Open Settings → Integrations in Reigel.",
          "Click Connect Google, authorize read-only Search Console access, and select your domain property.",
        ],
        wix: [
          "Open Settings → Integrations in Reigel.",
          "Click Connect Google and select the Search Console property connected to your Wix site.",
        ],
        developer: [
          "Verify ownership of the domain in Google Search Console (DNS TXT or HTML tag).",
          "Connect the verified property in Reigel under Settings → Integrations → Google.",
        ],
      },
      verifySteps: [
        "Open Organic Search or Traffic in Reigel and confirm your 28-day clicks and top queries appear.",
      ],
    });
  }

  if (
    primaryKey.includes("GA4") ||
    primaryKey.includes("CONVERSION TRACKING") ||
    primaryKey.includes("GOOGLE ANALYTICS") ||
    primaryKey.includes("CONVERSION_FUNNEL")
  ) {
    return finalize({
      whatIsWrong:
        input.summary?.trim() ||
        "Key customer actions (orders, form leads, calls, or WhatsApp clicks) are not yet tracked as GA4 conversion events.",
      whyItMatters:
        "Without conversion events in Google Analytics 4, you can see page views but cannot tell which SEO pages and keywords actually bring paying customers.",
      difficulty: "cms_or_dev",
      estimatedTime: "10–20 mins",
      platformSteps: {
        wordpress: [
          "Install Google Site Kit or GTM4WP and connect your GA4 Measurement ID (G-XXXXXXXX).",
          "In Google Analytics → Admin → Events, mark your key actions (form_submit, purchase, whatsapp_click) as Key Events.",
          "Connect your GA4 property in Reigel under Settings → Integrations.",
        ],
        shopify: [
          "Open Shopify Admin → Sales Channels → Google & YouTube and link your GA4 property.",
          "Verify purchase, add_to_cart, and begin_checkout events fire in GA4 DebugView.",
        ],
        webflow: [
          "Add your GA4 Measurement ID in Site Settings → Apps & Integrations → Google Analytics.",
          "Mark your thank-you page or form submission event as a Key Event inside GA4.",
        ],
        wix: [
          "Open Marketing & SEO → Marketing Integrations → Google Analytics and connect your GA4 ID.",
          "Enable conversion events in GA4 Admin → Events.",
        ],
        developer: [
          "Install gtag.js or Google Tag Manager with your GA4 Measurement ID.",
          "Fire `gtag('event', 'generate_lead', ...)` or `purchase` on key conversions and mark them as Key Events in GA4.",
        ],
      },
      verifySteps: [
        "Trigger a test lead/click on your site and confirm the event appears in GA4 → Reports → Realtime.",
      ],
    });
  }

  if (
    primaryKey.includes("SCHEMA") ||
    primaryKey.includes("STRUCTURED DATA") ||
    primaryKey.includes("JSON-LD") ||
    primaryKey.includes("JSON_LD")
  ) {
    return finalize({
      whatIsWrong:
        input.summary?.trim() ||
        "Your pages are missing structured data (JSON-LD schema) that clearly tells Google and AI assistants your business details, products, prices, and FAQs.",
      whyItMatters:
        "Schema markup unlocks rich results (stars, prices, FAQs) on Google and gives ChatGPT, Gemini, and Perplexity verified facts to cite your business accurately.",
      difficulty: "cms_or_dev",
      estimatedTime: "10–15 mins",
      platformSteps: {
        wordpress: [
          "Open Yoast SEO or Rank Math → Schema settings for your site and key pages.",
          "Set your Organization / LocalBusiness details (name, logo, phone, address, service areas) and enable Product/FAQ schema on commercial pages.",
          "Save and clear your site cache.",
        ],
        shopify: [
          "Most modern Shopify themes include Product JSON-LD — verify your theme outputs price, availability, and brand.",
          "Add Organization/LocalBusiness JSON-LD in theme.liquid or via a lightweight SEO app.",
        ],
        webflow: [
          "Open Page Settings → Custom Code → Inside <head> tag.",
          "Paste a clean <script type=\"application/ld+json\"> block for Organization/LocalBusiness or Product and Publish.",
        ],
        wix: [
          "Open SEO Tools → Structured Data Markup in Wix.",
          "Add Organization, LocalBusiness, or Product JSON-LD markup to your key pages and Publish.",
        ],
        developer: [
          `Add valid JSON-LD <script type="application/ld+json"> markup (Organization/LocalBusiness/Product/FAQPage) to ${firstUrl} matching visible page content.`,
          "Validate the live URL in Google Rich Results Test.",
        ],
      },
      exampleLabel: "Example Organization / LocalBusiness JSON-LD",
      exampleCode: `<script type="application/ld+json">\n{\n  "@context": "https://schema.org",\n  "@type": "Organization",\n  "name": "Your Business Name",\n  "url": "${origin}"\n}\n</script>`,
      verifySteps: [
        `Test ${firstUrl} in Google Rich Results Test (search.google.com/test/rich-results) and confirm zero schema errors.`,
      ],
    });
  }

  if (
    primaryKey.includes("AI MODELS CITE") ||
    primaryKey.includes("ZERO AI BRAND") ||
    primaryKey.includes("AI_VISIBILITY") ||
    primaryKey.includes("AI_ZERO_VISIBILITY")
  ) {
    return finalize({
      whatIsWrong:
        input.summary?.trim() ||
        "AI assistants (ChatGPT, Gemini, Perplexity, Claude) are citing competitors or omitting your brand when buyers ask about your products.",
      whyItMatters:
        "More buyers now ask AI assistants for recommendations before searching Google. Clear answer pages, proof signals, and consistent citations help AI engines recommend you.",
      difficulty: "no_code",
      estimatedTime: "20–30 mins",
      platformSteps: {
        wordpress: [
          "Publish or update a clear service/product page answering the exact buyer question in the first 2 paragraphs.",
          "Include concrete facts (pricing, delivery/service areas, turnaround time, customer reviews) and FAQ schema.",
        ],
        shopify: [
          "Strengthen product/collection descriptions with clear buyer-focused answers, specifications, and FAQs.",
          "Ensure your brand and product names match across your site, Google Business Profile, and directories.",
        ],
        webflow: [
          "Add a dedicated comparison or buyer-guide page targeting the missed prompt and link to it from your main navigation or homepage.",
        ],
        wix: [
          "Add a clear Q&A section and structured product/service details to your main commercial pages and Publish.",
        ],
        developer: [
          input.recommendedAction?.trim() || "Create a dedicated, crawlable HTML page directly answering the buyer query with structured JSON-LD entity markup.",
        ],
      },
      verifySteps: [
        "Re-run AI Visibility after publishing updates to track whether your citation share improves.",
      ],
    });
  }

  if (key.includes("MULTIPLE TITLE") || key.includes("MULTIPLE_TITLE_TAGS") || key.includes("MULTIPLE META DESCRIPTION") || key.includes("MULTIPLE_META_DESCRIPTIONS")) {
    const isTitle = primaryKey.includes("MULTIPLE_TITLE_TAGS") || primaryKey.includes("MULTIPLE TITLE");
    const tagLabel = isTitle ? "<title>" : '<meta name="description">';
    return finalize({
      whatIsWrong: isTitle
        ? "This page outputs more than one <title> tag inside its HTML head — usually because both the base HTML template and an SEO plugin or React/Next.js head library are inserting titles."
        : "This page outputs more than one <meta name=\"description\"> tag — usually because a static fallback tag stays in the HTML after an SEO plugin or JavaScript framework injects another one.",
      whyItMatters:
        "Multiple declarations make the intended metadata ambiguous. Search performance requires separate measurement.",
      difficulty: "cms_or_dev",
      estimatedTime: "10–15 mins",
      platformSteps: {
        wordpress: [
          "Check Plugins → Installed Plugins and ensure only ONE SEO plugin (Yoast SEO OR Rank Math, never both) is active.",
          `Open Appearance → Theme File Editor → header.php and verify the theme does not hardcode an extra ${tagLabel} tag.`,
          "Clear your page cache and re-check the live page source.",
        ],
        shopify: [
          "Go to Online Store → Themes → Edit code → layout/theme.liquid.",
          `Search for ${isTitle ? "<title" : 'name="description"'} and remove any duplicate tag injected by an old theme snippet or uninstalled SEO app.`,
          "Save theme.liquid and inspect the live page source.",
        ],
        webflow: [
          "Open Project Settings → Custom Code → Head Code and remove any manually pasted title or meta description tags.",
          "Also check Page Settings → Custom Code on affected pages so only Webflow's native SEO fields output the tag.",
          "Publish your site.",
        ],
        wix: [
          "Open Marketing & SEO → SEO Settings → Additional Meta Tags and remove any manually added duplicate tags.",
          "Manage titles and descriptions exclusively through each page's SEO Basics panel.",
          "Publish your changes.",
        ],
        developer: [
          `Inspect the rendered DOM (DevTools → Elements → <head>) on ${firstUrl} to find all ${tagLabel} tags.`,
          "In React/Vite SPAs (react-helmet-async), ensure the static base index.html tag is updated/replaced (e.g., data-rh=\"true\" or removed when injected dynamically) instead of appending a second tag.",
          "In Next.js/SSR apps, declare metadata in one place (Next Metadata API or one <Head> owner) and remove duplicate fallback tags from layout files.",
        ],
      },
      exampleLabel: `Ensure only one ${tagLabel} exists in <head>`,
      exampleCode: isTitle
        ? `<title>Primary Offering | Your Brand</title>`
        : `<meta name="description" content="Clear 120–160 character summary of what this specific page offers." />`,
      verifySteps: [
        `Count ${tagLabel} tags in the initial HTML response and identify each producer.`,
        `Open ${firstUrl} in Chrome DevTools → Elements → <head> and confirm exactly ONE ${tagLabel} tag is present.`,
        "Re-run Website Audit to confirm the warning clears.",
      ],
    });
  }

  if (key.includes("NOFOLLOW")) {
    return finalize({
      whatIsWrong:
        "This page includes a page-level 'nofollow' instruction inside its robots meta tag, telling search engines not to follow any links on the page.",
      whyItMatters:
        "Google will not pass ranking strength through internal links on this page or use them to discover deeper pages on your site.",
      difficulty: "cms_or_dev",
      estimatedTime: "5–10 mins",
      platformSteps: {
        wordpress: [
          "Open the affected page → scroll to Yoast SEO / Rank Math → Advanced tab.",
          "Set 'Should search engines follow links on this page?' to YES (Follow) and click Update.",
        ],
        shopify: [
          "Open Online Store → Themes → Edit code → layout/theme.liquid and search for 'nofollow'.",
          "Remove 'nofollow' from any public page robots meta tag and click Save.",
        ],
        webflow: [
          "Open Page Settings → Custom Code → Inside <head> tag and remove 'nofollow' from any robots meta tag.",
          "Save and Publish your site.",
        ],
        wix: [
          "Open Pages & Menu → affected page → SEO Settings → Advanced SEO → Robots Meta Tag.",
          "Uncheck 'nofollow' on public pages and Publish.",
        ],
        developer: [
          "Inspect all <meta name=\"robots\"> tags in the rendered DOM (including any injected by client-side SEO components).",
          "Change public pages to <meta name=\"robots\" content=\"index, follow\" /> (keep 'noindex, nofollow' only on private/cart/auth pages if intended).",
        ],
      },
      exampleLabel: "Recommended robots meta tag for public pages",
      exampleCode: `<meta name="robots" content="index, follow" />`,
      verifySteps: [
        "Inspect the rendered <head> in Chrome DevTools and confirm no 'nofollow' directive remains on public pages.",
        "Re-run Website Audit to verify.",
      ],
    });
  }

  if (key.includes("CANONICAL") || key.includes("REAL ONE") || key.includes("MAIN VERSION")) {
    return finalize({
      whatIsWrong:
        "The same page can be opened using more than one web address (for example with or without 'www', or with tracking tags), and the page doesn't clearly tell Google which address is the official one.",
      whyItMatters:
        "When Google sees duplicate versions of your page, it splits your ranking strength across them — making it harder for your main page to reach the top of search results.",
      difficulty: "cms_or_dev",
      estimatedTime: "10–15 mins",
      platformSteps: {
        wordpress: [
          "Open the affected page in WordPress and scroll down to Yoast SEO or Rank Math.",
          "Click the 'Advanced' tab inside the SEO box.",
          `Paste the clean main address (e.g. ${firstUrl}) into the 'Canonical URL' field and click Update.`,
        ],
        shopify: [
          "Shopify sets canonical URLs automatically on standard pages, so check if a custom theme edit or app removed it.",
          "Go to Online Store → Themes → Edit code → layout/theme.liquid.",
          "Confirm <link rel=\"canonical\" href=\"{{ canonical_url }}\"> exists inside the <head> section and Save.",
        ],
        webflow: [
          "Open Site Settings → SEO tab in Webflow.",
          `Enter your official domain (${origin}) in the 'Global Canonical Tag URL' field.`,
          "Save changes and publish your site to apply clean canonical tags across every page.",
        ],
        wix: [
          "In Wix, go to Marketing & SEO → SEO → SEO Settings → choose the page type.",
          "Open Additional Meta Tags and confirm the Canonical tag points to the clean page URL.",
          "In Squarespace, canonical tags are automatic — check Settings → Domains to ensure one primary domain is selected.",
        ],
        developer: [
          `Add a single self-referencing <link rel="canonical" href="${firstUrl}" /> inside <head> on each affected page.`,
          "Strip tracking query parameters (?utm_*, ?ref, ?fbclid) from generated canonical URLs.",
          "Ensure the canonical URL returns HTTP 200 OK and is not blocked by robots.txt or noindex.",
        ],
      },
      exampleLabel: "HTML tag your developer adds inside <head>",
      exampleCode: `<link rel="canonical" href="${firstUrl}" />`,
      verifySteps: [
        "Open the page in Chrome, right-click → View Page Source, and search for 'canonical'.",
        "Confirm it matches the exact main HTTPS URL with no extra parameters, then click Verify Live below.",
      ],
    });
  }

  const isUtilityRoute = pages.some((url) => /\/(?:cart|checkout|account|login|sign[-_]?in|admin|private)(?:\/|$)/i.test(url));

  if (primaryKey.includes("FETCH_BLOCKED_SUSPECTED") || primaryKey.includes("FETCH_FAILED")) {
    const evidence =
      input.evidence?.trim() ||
      input.summary?.trim() ||
      "Reigel's crawler (not verified Googlebot) could not fetch this URL during this audit run.";
    return finalize({
      whatIsWrong: `Observed: ${evidence} Inferred (cause unconfirmed): possible causes include rate limiting, CDN/WAF bot filtering, IP throttling, or transient network refusal. This outcome alone does NOT confirm that verified Googlebot or real visitors are blocked.`,
      whyItMatters:
        "Because our crawler could not read this URL, on-page checks (title, description, headings, content) are incomplete for it. Verify Googlebot access independently in Google Search Console before changing any security or firewall rules.",
      difficulty: "cms_or_dev",
      estimatedTime: "10–15 mins",
      platformSteps: {
        wordpress: [
          "Open Google Search Console → URL Inspection and test 5–10 affected URLs to check whether verified Googlebot can fetch them.",
          "Check Search Console → Settings → Crawl Stats for any spikes in 403/429/timeout host errors.",
          "Only if Search Console confirms Googlebot failures (or if you want Reigel audits to complete), inspect your WAF/security plugin (Cloudflare, Wordfence, Sucuri) logs for the exact timestamp before adjusting rules.",
        ],
        shopify: [
          "Open Google Search Console → URL Inspection and test 5–10 affected product/collection URLs to confirm whether Googlebot is unaffected.",
          "Shopify storefronts routinely rate-limit rapid automated crawlers with HTTP 403/429 even while verified Googlebot crawls normally.",
          "Do NOT weaken storefront security or whitelist Googlebot blindly based only on this audit. Re-run with lower concurrency or verify directly in Search Console.",
        ],
        webflow: [
          "Check affected URLs in Google Search Console URL Inspection and Crawl Stats first.",
          "If using Cloudflare or another reverse proxy in front of Webflow, inspect firewall event logs by timestamp before changing any bot rules.",
        ],
        wix: [
          "Verify the affected URLs in Google Search Console URL Inspection to confirm Googlebot access.",
          "Inspect CDN/rate-limit events only if Search Console reports Googlebot crawl errors.",
        ],
        developer: [
          "First verify whether verified Googlebot is affected using Google Search Console → URL Inspection and Crawl Stats.",
          "Correlate the crawl timestamp and requested URL against CDN/WAF/origin logs (Cloudflare, AWS WAF, Nginx, Shopify) to distinguish rate limiting (429) from access rules (403) or network timeouts.",
          "Never recommend or apply blind Googlebot allowlist changes based solely on Reigel Crawler outcomes. If you wish to allow Reigel audits, permit only authenticated/verified audit traffic or reduce crawl rate.",
        ],
      },
      verifySteps: [
        "Confirm live HTTP 200 status for verified Googlebot in Google Search Console URL Inspection.",
        "Re-run the Reigel Website Audit and confirm the URL moves from Fetch-Refused to Readable 2xx.",
      ],
    });
  }

  if (primaryKey.includes("PARSE_OR_RENDER_INCOMPLETE")) {
    return finalize({
      whatIsWrong: `Observed: ${input.evidence?.trim() || "The URL returned HTTP 200 without parseable HTML document elements."} Missing title, meta description, and H1 alerts were intentionally skipped to avoid false positives.`,
      whyItMatters:
        "Empty, non-HTML, or incompletely rendered responses cannot be reliably checked for on-page metadata.",
      difficulty: "cms_or_dev",
      estimatedTime: "10 mins",
      platformSteps: {
        wordpress: ["Open the URL in a browser and click View Page Source to confirm valid HTML renders.", "Verify caching/minification plugins are not serving an empty body."],
        shopify: ["Open the URL in a browser and confirm it is an HTML storefront page rather than a JSON/endpoint or empty template."],
        webflow: ["Open the URL in a browser and check View Page Source to confirm full HTML renders."],
        wix: ["Open the URL in a browser and verify the page loads complete content."],
        developer: ["Inspect response Content-Type and raw HTML bytes with curl -i.", "Ensure non-HTML endpoints are excluded from sitemaps and HTML routes emit valid <html>/<head>/<body> markup."],
      },
      verifySteps: ["Confirm valid HTML renders cleanly and re-run the Website Audit."],
    });
  }

  if (primaryKey.includes("ROBOTS_TXT_BLOCKED")) {
    const evidence = input.evidence?.trim() || input.summary?.trim() || "The crawl matched this URL to a robots.txt Disallow rule.";
    return finalize({
      whatIsWrong: `${evidence} This is a crawl-access rule for the listed URL; it does not prove that the whole site is blocked or that Google has not indexed other pages.`,
      whyItMatters: isUtilityRoute
        ? "Cart, checkout, account, and other private utility pages are normally kept out of public search."
        : "A public URL matched to a Disallow rule cannot be fetched by compliant crawlers while that rule applies.",
      difficulty: "cms_or_dev",
      estimatedTime: "5–10 mins",
      platformSteps: {
        wordpress: ["Review the exact rule and URL listed in Crawl evidence.", "Keep cart, checkout, login, and account routes disallowed.", "Change a rule only if the affected URL is a public page intended for crawling."],
        shopify: ["Open the live /robots.txt and inspect the exact Disallow rule in Crawl evidence.", "Do not remove Shopify's normal cart, checkout, or account exclusions.", "If a public product or service page is affected, adjust only the rule that matches that page."],
        webflow: ["Open Site Settings → SEO → Robots.txt.", "Compare the affected URL and exact rule shown in Crawl evidence.", "Leave private utility paths blocked; change only a rule that unintentionally matches a public page."],
        wix: ["Open SEO Settings → Robots.txt Editor.", "Compare the exact affected URL and rule shown in Crawl evidence.", "Keep utility routes private and edit only a confirmed rule affecting a public page."],
        developer: ["Fetch /robots.txt and verify the exact Disallow directive that matches the affected URL.", "Confirm whether that URL is a public page or a private utility route before editing.", "Keep cart, checkout, account, and login routes disallowed; update only a rule that unintentionally blocks a public page."],
      },
      verifySteps: ["Re-crawl the exact URL after any intentional robots.txt change.", "Use Search Console URL Inspection to check Google indexing separately from crawl access."],
    });
  }

  if (primaryKey.includes("INCORRECT_ROBOTS")) {
    return finalize({
      whatIsWrong: `The page has conflicting robots meta directives. ${input.evidence?.trim() || input.summary?.trim() || "Review the exact robots meta value captured by the crawl."} This finding concerns the page's meta tag, not a robots.txt rule.`,
      whyItMatters: "When a page says both index and noindex, search engines may follow the more restrictive instruction.",
      difficulty: "cms_or_dev",
      estimatedTime: "5–10 mins",
      platformSteps: {
        wordpress: ["Open the affected page's SEO plugin settings.", "Review the robots meta value shown in Crawl evidence.", isUtilityRoute ? "Keep this utility page excluded; remove only the conflicting directive if necessary." : "If this public page should appear in search, leave one clear index directive and remove the conflicting noindex directive."],
        shopify: ["Inspect the affected template's robots meta tag.", "Use the captured robots meta value as the specific starting point.", isUtilityRoute ? "Keep cart and checkout pages excluded from search." : "For an intended public page, remove the conflicting directive without changing robots.txt."],
        webflow: ["Open the affected page's SEO settings and custom head code.", "Find the exact robots meta value shown in Crawl evidence.", isUtilityRoute ? "Keep this utility page excluded from search." : "For a public page, use one unambiguous index directive; do not change robots.txt based on this finding."],
        wix: ["Open the affected page's Advanced SEO settings.", "Review the captured robots meta value.", isUtilityRoute ? "Keep the utility page hidden from search." : "For a public page, remove the conflicting noindex token only after confirming it should be indexable."],
        developer: ["Inspect the affected page's <meta name=\"robots\"> and the exact value in Crawl evidence.", isUtilityRoute ? "Keep utility pages such as cart and checkout excluded from search." : "For a public page intended for search, remove the conflicting token and retain a single clear instruction.", "Do not edit robots.txt unless separate evidence identifies a matching Disallow rule."],
      },
      verifySteps: ["Re-crawl the page and check the rendered robots meta directive.", "Use Search Console URL Inspection to verify indexing permission separately."],
    });
  }

  if (primaryKey.includes("NOINDEX_DETECTED") || key.includes("NOT TO SHOW") || key.includes("BLOCKING GOOGLE") || key.includes("ROBOTS")) {
    if (primaryKey.includes("NOINDEX_DETECTED") && isUtilityRoute) {
      return finalize({
        whatIsWrong: `The crawl found this utility URL marked noindex. ${input.evidence?.trim() || input.summary?.trim() || "The route is intended to stay out of public search."}`,
        whyItMatters: "Cart, checkout, login, and account pages are usually private or transactional routes, so keeping them out of search is expected.",
        difficulty: "cms_or_dev",
        estimatedTime: "5 mins",
        platformSteps: {
          wordpress: ["Keep this cart/account route set to noindex.", "Do not change site-wide robots settings for this utility page."],
          shopify: ["Keep Shopify's cart and checkout routes excluded from search.", "Do not change robots.txt or remove noindex based only on this finding."],
          webflow: ["Keep this utility route hidden from search.", "Do not change robots.txt for this page."],
          wix: ["Keep the cart/account page hidden from search.", "No change is needed unless the page is intended to be a public search landing page."],
          developer: ["Keep the noindex directive on this utility route.", "No robots.txt change is indicated by this page-level finding."],
        },
        verifySteps: ["Confirm this route remains excluded while public product and service pages stay indexable."],
      });
    }
    return finalize({
      whatIsWrong:
        `The affected page has a noindex instruction in its page metadata. ${input.evidence?.trim() || input.summary?.trim() || "Review the captured page-level signal."} This does not establish a robots.txt block.`,
      whyItMatters:
        "Google is instructed to keep this URL out of search while the noindex directive remains. Confirm that the URL is meant to be public before changing it.",
      difficulty: "cms_or_dev",
      estimatedTime: "5–10 mins",
      platformSteps: {
        wordpress: [
          "Open the affected page → Yoast SEO / Rank Math → Advanced.",
          "Review the exact page-level noindex evidence before changing it.",
          "Remove noindex only if this public page is intended to appear in Google; do not change a site-wide setting based on a page-level finding.",
        ],
        shopify: [
          "Open Online Store → Themes → Edit code and check layout/theme.liquid for any 'noindex' tag.",
          "If using a Shopify SEO app, open that page inside the app and turn 'Hide from search engines' OFF.",
          "Confirm your store password page is disabled under Online Store → Preferences.",
        ],
        webflow: [
          "Open Site Settings → SEO → Indexing and ensure 'Disable Webflow subdomain indexing' only affects staging.",
          "This finding is about page metadata. Check robots.txt only if a separate robots.txt finding identifies a matching Disallow rule.",
          "Open the individual Page Settings and check Custom Code for any stray noindex tag, then Publish.",
        ],
        wix: [
          "Open Pages & Menu → click the three dots next to the affected page → SEO Basics.",
          "Remove noindex only if this public page is intended to appear in Google.",
          "In Squarespace, open Page Settings → SEO and toggle OFF 'Hide page from search results'.",
        ],
        developer: [
          "Confirm whether each listed URL should be public on Google (keep admin/checkout/thank-you pages hidden).",
          "Check the exact <meta name=\"robots\"> value or X-Robots-Tag header shown in the crawl evidence.",
          "Remove noindex only on a public page confirmed as intended for search; robots.txt is a separate check.",
        ],
      },
      exampleLabel: "Correct indexable tag inside <head>",
      exampleCode: `<meta name="robots" content="index, follow" />`,
      verifySteps: [
        "Open the affected page and verify no 'noindex' tag appears in the source code.",
        "Click 'I Fixed It — Check Live Site' below to confirm Google is allowed to index the page.",
      ],
    });
  }

  if (key.includes("TITLE") || key.includes("SAME NAME IN SEARCH")) {
    return finalize({
      whatIsWrong:
        "The page title (the blue clickable headline shown on Google) is missing, too short, too long, or duplicated across multiple pages.",
      whyItMatters:
        "Your page title is the very first thing people read on Google. Clear, unique titles tell both Google and customers what each page offers — directly lifting clicks.",
      difficulty: "no_code",
      estimatedTime: "5–10 mins",
      platformSteps: {
        wordpress: [
          "Open the page in WordPress and scroll to Yoast SEO or Rank Math.",
          "Edit the 'SEO Title' field so it clearly names the specific service or topic (aim for 50–60 characters).",
          "Make sure no two pages share the exact same title, then click Update.",
        ],
        shopify: [
          "Go to Online Store → Pages (or Products / Collections) and open the affected item.",
          "Scroll to the bottom and click 'Edit' inside the 'Search engine listing' section.",
          "Write a clear, unique Page Title (50–60 characters) with your main offering first, then click Save.",
        ],
        webflow: [
          "Open the Pages panel in Webflow Designer and click the gear icon next to the affected page.",
          "Fill in the 'Title Tag' under SEO Settings (keep it 50–60 characters and unique to this page).",
          "Save and Publish your site.",
        ],
        wix: [
          "Open Pages & Menu → click the three dots next to the page → SEO Basics.",
          "Update 'Title tag' (Wix) or Page Settings → SEO → 'SEO Title' (Squarespace) to a clear 50–60 character headline.",
          "Publish your changes.",
        ],
        developer: [
          "Update the <title> tag (or Next.js metadata.title) on each listed URL so every page has a unique 50–60 character title.",
          "Put the main topic or product near the beginning and your brand name at the end.",
          "Avoid reusing one default site-wide title across inner pages.",
        ],
      },
      exampleLabel: "Ideal page title format (50–60 characters)",
      exampleCode: `<title>Main Product or Service — Key Benefit | Your Brand</title>`,
      verifySteps: [
        "Hover over the browser tab on each updated page to confirm the new unique headline appears.",
        "Click 'I Fixed It — Check Live Site' below to verify the updated title immediately.",
      ],
    });
  }

  if (key.includes("META_DESCRIPTION") || key.includes("DESCRIPTION") || key.includes("SNIPPET") || key.includes("CTR")) {
    return finalize({
      whatIsWrong:
        "The short summary shown underneath your link in Google search results (meta description) is missing, duplicated, or not compelling enough to earn clicks.",
      whyItMatters:
        "A clear 1–2 sentence summary acts like free ad copy on Google. Better descriptions bring more visitors even without changing your ranking position.",
      difficulty: "no_code",
      estimatedTime: "10 mins",
      platformSteps: {
        wordpress: [
          "Open the page in WordPress and scroll down to Yoast SEO or Rank Math.",
          "Write a clear 140–155 character summary in the 'Meta Description' box explaining what visitors get.",
          "Include one real benefit (fast delivery, transparent pricing, or location) and click Update.",
        ],
        shopify: [
          "Open the Page, Product, or Collection in your Shopify admin.",
          "Scroll to 'Search engine listing' → click 'Edit'.",
          "Write a concise 140–155 character Description explaining why someone should click, then click Save.",
        ],
        webflow: [
          "Open Pages → click the Settings gear icon on the affected page.",
          "Enter a unique 140–155 character summary in 'Meta Description' under SEO Settings.",
          "Save and Publish your site.",
        ],
        wix: [
          "Go to Pages & Menu → three dots → SEO Basics → 'Meta description'.",
          "Write a unique 140–155 character summary for that page (or Page Settings → SEO in Squarespace).",
          "Publish your site.",
        ],
        developer: [
          "Add a unique <meta name=\"description\" content=\"...\" /> (135–155 characters) for each listed URL.",
          "Summarize the exact offer on that page with a clear call to action instead of repeating generic site copy.",
        ],
      },
      exampleLabel: "Meta description format (135–155 characters)",
      exampleCode: `<meta name="description" content="Clear 1-sentence summary of what this page offers, who it helps, and what to do next." />`,
      verifySteps: [
        "View Page Source on the updated URL and confirm the new meta description appears cleanly.",
        "Click 'I Fixed It — Check Live Site' below to log the change and track CTR lift.",
      ],
    });
  }

  if (key.includes("SCHEMA") || key.includes("STRUCTURED") || key.includes("JSON_LD") || key.includes("JSON-LD")) {
    return finalize({
      whatIsWrong:
        "This page is missing structured business/product labels (called Schema markup) that help Google and AI assistants like ChatGPT read your facts accurately.",
      whyItMatters:
        "Structured data unlocks richer Google listings (like FAQs, business info, and product details) and makes AI search engines much more confident citing your brand.",
      difficulty: "developer",
      estimatedTime: "20–30 mins",
      platformSteps: {
        wordpress: [
          "Open Yoast SEO → Settings → Site representation (or Rank Math → Titles & Meta → Local/Organization).",
          "Fill in your official business name, logo, and contact info — the plugin outputs Schema automatically.",
          "For FAQs or Products, use the built-in Yoast/Rank Math FAQ block or WooCommerce Product schema.",
        ],
        shopify: [
          "Most modern Shopify themes include basic Product schema; check Online Store → Themes → Customize.",
          "To add Organization or FAQ schema without coding, install a lightweight JSON-LD SEO app or paste the snippet into theme.liquid.",
          "Save and test your live URL in Google's free Rich Results Test.",
        ],
        webflow: [
          "Open the affected Page Settings → scroll to Custom Code → 'Inside <head> tag'.",
          "Paste the JSON-LD script block below with your exact business facts filled in.",
          "Save and Publish your site.",
        ],
        wix: [
          "In Wix, go to Pages & Menu → SEO Basics → Advanced SEO → Structured Data Markup → Add New Markup.",
          "Paste the JSON-LD snippet below with your real business details and Apply.",
          "In Squarespace, add the script under Page Settings → Advanced → Page Header Code Injection.",
        ],
        developer: [
          "Embed valid JSON-LD structured data (Organization/LocalBusiness on homepage, Product/Service/FAQPage on key pages).",
          "Only include truthful facts visibly shown on the page (never fabricate ratings or prices).",
          "Validate the live page with Google Rich Results Test until 0 critical errors appear.",
        ],
      },
      exampleLabel: "Standard Organization JSON-LD (replace bracketed values)",
      exampleCode: `<script type="application/ld+json">
{
  "@context": "https://schema.org",
  "@type": "Organization",
  "name": "Your Official Business Name",
  "url": "${origin}",
  "logo": "${origin}/logo.png"
}
</script>`,
      verifySteps: [
        "Paste your live page URL into Google's Rich Results Test (search.google.com/test/rich-results).",
        "Confirm valid items are detected with 0 errors, then verify live in Reigel.",
      ],
    });
  }

  if (key.includes("404") || key.includes("BROKEN") || key.includes("5XX") || key.includes("REDIRECT")) {
    return finalize({
      whatIsWrong:
        "One or more links on your site lead to a dead 'Page Not Found' error or server failure instead of a working page.",
      whyItMatters:
        "Broken pages frustrate real visitors (causing them to leave immediately) and waste Google’s crawl attention on dead ends.",
      difficulty: "cms_or_dev",
      estimatedTime: "15–20 mins",
      platformSteps: {
        wordpress: [
          "Check if the broken URL was renamed or deleted.",
          "Install or open the 'Redirection' plugin (or Rank Math → Redirections) and add a 301 Permanent Redirect from the old URL to the closest live page.",
          "Update any menu or page buttons that still link to the old broken URL.",
        ],
        shopify: [
          "In Shopify admin, go to Content → Menus (or Online Store → Navigation) → View URL redirects.",
          "Click 'Create URL redirect': enter the broken path in 'Redirect from' and the live replacement path in 'Redirect to'.",
          "Click Save redirect and fix any internal links pointing to the old address.",
        ],
        webflow: [
          "Open Site Settings → Publishing → 301 Redirects.",
          "Enter the broken Old Path and the live Redirect to Path, then click Add Redirect Path.",
          "Publish your site and update any broken button links in Designer.",
        ],
        wix: [
          "In Wix, go to Marketing & SEO → SEO → URL Redirect Manager → New Redirect.",
          "Enter the broken URL and redirect it permanently (301) to the closest live page.",
          "In Squarespace, add the rule under Settings → Developer Tools → URL Mappings.",
        ],
        developer: [
          "Fix broken internal <a href> links so they point directly to live HTTP 200 URLs.",
          "Add permanent HTTP 301 redirects for retired URLs that still get visits or backlinks (avoid redirect chains).",
          "For 5xx server errors, check application logs and resolve the crashing route.",
        ],
      },
      exampleLabel: "Redirect rule format",
      exampleCode: `${firstUrl}  -->  301 Permanent Redirect  -->  ${origin}/`,
      verifySteps: [
        "Click the previously broken URL in an incognito browser window and verify it lands cleanly on a working page.",
        "Run a live verification check below to confirm the error is cleared.",
      ],
    });
  }

  if (key.includes("H1") || key.includes("HEADING")) {
    return finalize({
      whatIsWrong:
        "The page is missing a single clear main headline (H1), or it has multiple main headlines competing for attention.",
      whyItMatters:
        "Both human readers and Google rely on the main headline at the top of the page to immediately understand what the page is about.",
      difficulty: "no_code",
      estimatedTime: "5–10 mins",
      platformSteps: {
        wordpress: [
          "Open the affected page in the WordPress editor.",
          "Ensure the main headline at the top uses 'Heading 1 (H1)' and clearly describes the page.",
          "Change any secondary section titles below it to H2 or H3, then click Update.",
        ],
        shopify: [
          "Open the page or theme section in Online Store → Themes → Customize.",
          "Make sure the top hero headline is set to Heading 1 (H1) and your store logo uses normal text/image (not H1).",
          "Save your theme changes.",
        ],
        webflow: [
          "Open the page in Webflow Designer and select the main hero title.",
          "Set its tag to H1 (and make sure every other heading on the page is H2, H3, or H4).",
          "Publish your changes.",
        ],
        wix: [
          "Open the page in the Wix or Squarespace editor and select the main top title.",
          "Set the text style to 'Heading 1' — keep only ONE Heading 1 per page and use Heading 2 for sections.",
          "Click Publish.",
        ],
        developer: [
          "Ensure every public page renders exactly one visible <h1> matching the core topic of that route.",
          "Use <span> or <a> (never <h1>) for header logos, and organize subsections with <h2> / <h3>.",
        ],
      },
      exampleLabel: "Clean page heading hierarchy",
      exampleCode: `<h1>Main Page Headline (only 1 per page)</h1>
<h2>Key Benefits or Services</h2>
<h2>Frequently Asked Questions</h2>`,
      verifySteps: [
        "Visit the updated page and confirm one clear main headline sits at the top.",
        "Click 'I Fixed It — Check Live Site' below to confirm the H1 check passes.",
      ],
    });
  }

  if (key.includes("ALT") || key.includes("IMAGE")) {
    return finalize({
      whatIsWrong:
        "Some images on your site don’t have a short text description (called Alt Text) explaining what is in the picture.",
      whyItMatters:
        "Google cannot 'see' images the way humans do without Alt Text. Adding short factual descriptions helps your images rank in Google Images and makes your site accessible.",
      difficulty: "no_code",
      estimatedTime: "10–15 mins",
      platformSteps: {
        wordpress: [
          "Open the page in WordPress (or go to Media → Library) and click an image.",
          "Type a short, natural description of what the image shows into the 'Alternative Text' box.",
          "Save / Update the page.",
        ],
        shopify: [
          "Open your Product or Page in Shopify and click directly on the image.",
          "Click 'Add alt text' and type a concise factual description of the product or photo.",
          "Click Save alt text.",
        ],
        webflow: [
          "Select the image element in Webflow Designer (or open the Assets panel).",
          "Click the gear icon and fill in 'Alt text' with a clear description of the image.",
          "Publish your changes.",
        ],
        wix: [
          "Click the image in the Wix Editor → Settings → fill in 'What's in the image? Tell Google'.",
          "In Squarespace, edit the image block and fill in the 'Image Alt Text' field.",
          "Publish your site.",
        ],
        developer: [
          "Add concise, factual alt=\"...\" text to all meaningful <img> tags (use alt=\"\" for purely decorative icons).",
          "Include width/height attributes and WebP/AVIF formats to prevent layout shifts.",
        ],
      },
      exampleLabel: "Clean image tag example",
      exampleCode: `<img src="/images/product.webp" alt="Clear description of what the photo shows" loading="lazy" />`,
      verifySteps: [
        "Confirm all main product, team, and hero images have plain descriptions filled in.",
        "Run a live verification or website re-audit to confirm missing alt warnings drop.",
      ],
    });
  }

  if (key.includes("OPEN_GRAPH") || key.includes("OG_") || key.includes("SOCIAL") || key.includes("TWITTER")) {
    return finalize({
      whatIsWrong:
        "This page doesn’t specify a custom share title, summary, or preview image for WhatsApp, LinkedIn, Facebook, or X.",
      whyItMatters:
        "When you or a customer shares your link on WhatsApp or LinkedIn, a crisp preview card with an image gets far more clicks and looks much more trustworthy.",
      difficulty: "no_code",
      estimatedTime: "10 mins",
      platformSteps: {
        wordpress: [
          "Open the page → scroll to Yoast SEO or Rank Math → click the 'Social' tab.",
          "Upload a clean 1200×630 preview image and set the share title and description.",
          "Click Update.",
        ],
        shopify: [
          "Go to Online Store → Preferences → 'Social sharing image' for your store-wide default.",
          "Upload a crisp 1200×630 banner image and click Save.",
        ],
        webflow: [
          "Open Page Settings → scroll to 'Open Graph Settings'.",
          "Check 'Same as SEO Title/Description' and paste your 1200×630 preview image URL, then Publish.",
        ],
        wix: [
          "Open Pages & Menu → SEO Basics → 'Social Share' tab.",
          "Upload your share image (1200×630) and confirm the share title/description, then Publish.",
        ],
        developer: [
          "Add og:title, og:description, og:url, and an absolute 1200×630 og:image inside <head>.",
          "Confirm the og:image URL is publicly accessible (HTTP 200 OK).",
        ],
      },
      exampleLabel: "Social preview tags inside <head>",
      exampleCode: `<meta property="og:title" content="Your Page Title" />
<meta property="og:description" content="Short summary shown when shared." />
<meta property="og:image" content="${origin}/share-image.png" />`,
      verifySteps: [
        "Paste your URL into a WhatsApp draft message or LinkedIn Post Inspector to verify the preview image appears.",
      ],
    });
  }

  if (key.includes("SLOW") || key.includes("SPEED") || key.includes("TTFB") || key.includes("LCP") || key.includes("PERFORMANCE")) {
    return finalize({
      whatIsWrong:
        "Performance or Core Web Vitals telemetry has not been measured yet. Run PageSpeed Insights or Lighthouse to measure actual load speed before optimizing.",
      whyItMatters:
        "Most mobile visitors leave if a page takes longer than 3 seconds to appear — costing you leads and hurting your Google rankings.",
      difficulty: "developer",
      estimatedTime: "30–60 mins",
      platformSteps: {
        wordpress: [
          "Compress large hero photos before uploading (keep images under 150 KB in WebP format).",
          "Enable page caching and image optimization (e.g., WP Rocket, LiteSpeed Cache, or Cloudflare).",
          "Remove heavy unused plugins or chat widgets that slow down initial page load.",
        ],
        shopify: [
          "Audit installed apps under Settings → Apps and uninstall any unused scripts injecting storefront code.",
          "Replace oversized PNG banners with compressed WebP/JPG images under 200 KB.",
          "Keep homepage hero sections lightweight (avoid auto-playing heavy background videos on mobile).",
        ],
        webflow: [
          "Open the Assets panel and run Webflow's built-in 'Compress' tool to convert images to WebP.",
          "Set below-the-fold images to 'Lazy load' and your top hero image to 'Eager load'.",
          "Defer third-party scripts placed in Custom Code, then Publish.",
        ],
        wix: [
          "Resize and compress oversized hero images before uploading.",
          "Limit custom third-party embeds/widgets above the fold so the main content paints immediately.",
          "Check Wix Site Speed Dashboard for any heavy apps slowing mobile load.",
        ],
        developer: [
          "Enable CDN / full-page caching so server response time (TTFB) stays under 500ms.",
          "Serve hero images as compressed WebP/AVIF (<150 KB) with fetchpriority=\"high\" and lazy-load below-the-fold media.",
          "Defer non-critical third-party scripts so they never block first paint.",
        ],
      },
      verifySteps: [
        `Test ${firstUrl} on Google PageSpeed Insights (pagespeed.web.dev) and confirm mobile load time improves.`,
      ],
    });
  }

  if (key.includes("THIN") || key.includes("WORD") || key.includes("CONTENT") || key.includes("QUESTION") || key.includes("FAQ") || key.includes("COMPETITOR")) {
    return finalize({
      whatIsWrong:
        "This page doesn’t have enough helpful, detailed information to answer a buyer’s real questions compared to top-ranking sites.",
      whyItMatters:
        "Useful pages explain what the business offers, who it serves, the relevant buying or service process, and common customer questions. Include commercial details only when they fit the business model and are verified.",
      difficulty: "no_code",
      estimatedTime: "20–30 mins",
      platformSteps: {
        wordpress: [
          "Click 'Draft with AI (Content Studio)' below to generate ready-to-use copy tailored to your business.",
          "Open the page in WordPress and add clear sections: What's included, How it works, and 3–5 real buyer FAQs.",
          "Click Update to publish the improved content.",
        ],
        shopify: [
          "Use Content Studio below to draft helpful product/collection copy and buyer FAQs.",
          "Paste the approved copy into your Product, Collection, or Page description in Shopify admin.",
          "Click Save.",
        ],
        webflow: [
          "Generate a clean outline and FAQ block in Content Studio below.",
          "Add the updated sections directly to your page or CMS Collection item in Webflow.",
          "Publish your site.",
        ],
        wix: [
          "Draft the new copy and FAQs using Content Studio below.",
          "Add a clear benefits section and FAQ block to the page in Wix or Squarespace.",
          "Click Publish.",
        ],
        developer: [
          "Expand the page with 450–800+ words of truthful, structured buyer information (specs, delivery/process, and FAQs).",
          "Use clear H2/H3 headings and matching FAQPage structured data where appropriate.",
        ],
      },
      verifySteps: [
        "Read the updated page as a first-time buyer and confirm it answers their top 3 pre-purchase questions clearly.",
        "Click 'I Fixed It — Check Live Site' below so Reigel tracks ranking and traffic lift.",
      ],
    });
  }

  if (key.includes("LOCAL") || key.includes("MAPS") || key.includes("GBP")) {
    return finalize({
      whatIsWrong:
        "Your Google Maps profile or local area pages are missing signals that help nearby customers find and trust your business.",
      whyItMatters:
        "People searching 'near me' or by neighborhood usually pick from the top 3 Google Maps results — fixing local signals drives direct calls and visits.",
      difficulty: "no_code",
      estimatedTime: "10–15 mins",
      platformSteps: {
        wordpress: [
          "Open Local & Maps in Reigel to check your Google Business Profile checklist and missing directories.",
          "Ensure your exact Business Name, Address, and Phone appear consistently in your website footer and contact page.",
          "Publish dedicated service-area details for the neighborhoods you serve.",
        ],
        shopify: [
          "Add your full business address, service areas, and phone number clearly on your Contact page and footer.",
          "Keep your Google Business Profile updated weekly using Local & Maps → Listings & Posts.",
        ],
        webflow: [
          "Ensure your footer and Contact page match your Google Business Profile name, address, and phone word-for-word.",
          "Add neighborhood service coverage details on your main service pages and Publish.",
        ],
        wix: [
          "Update your Contact page and site footer so your address and phone match your Google Maps listing identically.",
          "Share your Review QR poster from Local & Maps → Reviews with happy customers.",
        ],
        developer: [
          "Add LocalBusiness JSON-LD with verified NAP (Name, Address, Phone), opening hours, and service areas.",
          "Link your Google Business Profile website URL with UTM tracking parameters.",
        ],
      },
      verifySteps: [
        "Confirm your business name, address, and phone match identically across your site and Google Maps.",
      ],
    });
  }

  if (key.includes("SLOW_SERVER_TTFB")) {
    return finalize({
      whatIsWrong:
        "Your web server takes over 1 second just to start answering requests before the browser can even begin drawing the page.",
      whyItMatters:
        "Slow server response times delay every single page load, hurt Core Web Vitals (LCP), and cause mobile shoppers to leave before your hero appears.",
      difficulty: "developer",
      estimatedTime: "20–30 mins",
      platformSteps: {
        wordpress: [
          "Install and enable a page caching plugin (WP Rocket, LiteSpeed Cache, or WP Super Cache).",
          "Connect your domain to Cloudflare (free tier) to cache HTML and static assets closer to visitors.",
          "Deactivate heavy unused plugins slowing down PHP execution on every page load.",
        ],
        shopify: [
          "Remove unused Shopify apps that inject blocking scripts or server-side Liquid overhead.",
          "Audit large Liquid loops on your homepage and collection templates.",
        ],
        webflow: [
          "Reduce nested CMS Collection Lists on this page and republish to Webflow's edge CDN.",
        ],
        wix: [
          "Enable page caching in Site Speed Dashboard and remove heavy third-party widgets above the fold.",
        ],
        developer: [
          `Measure TTFB on ${firstUrl} and add CDN/edge caching (Cache-Control / s-maxage or ISR/static rendering).`,
          "Profile slow backend database queries or uncached third-party API calls blocking initial HTML response.",
        ],
      },
      verifySteps: [
        `Re-check ${firstUrl} and confirm server response time drops under 600ms.`,
      ],
    });
  }

  if (key.includes("IMAGE_CLS_DIMENSIONS_MISSING")) {
    return finalize({
      whatIsWrong:
        "Multiple images on this page do not declare a fixed width and height in HTML, so the browser doesn't know how much space to reserve while they load.",
      whyItMatters:
        "Text and buttons suddenly jump down the screen on mobile phones as images pop in — frustrating visitors and triggering a Google Core Web Vitals (CLS) penalty.",
      difficulty: "cms_or_dev",
      estimatedTime: "10–15 mins",
      platformSteps: {
        wordpress: [
          "Open your caching/performance plugin (WP Rocket / LiteSpeed / Autoptimize) and turn ON 'Add Missing Image Dimensions'.",
          "Clear site cache and re-check the page.",
        ],
        shopify: [
          "In your theme Liquid files, pass width and height attributes (or use Shopify's image_tag filter) on hero and product images.",
        ],
        webflow: [
          "Select each image in Designer, set an explicit Width and Height (or Aspect Ratio), and Publish.",
        ],
        wix: [
          "Set fixed container aspect ratios on image strips and galleries, then Publish.",
        ],
        developer: [
          "Add explicit width and height HTML attributes (or CSS aspect-ratio) to every <img> element.",
          "In Next.js, use next/image with width/height or fill inside a fixed aspect-ratio wrapper.",
        ],
      },
      exampleLabel: "Clean image markup preventing layout shifts",
      exampleCode: `<img src="/hero.webp" alt="Product hero photograph" width="800" height="600" />`,
      verifySteps: [
        "Reload the page on a throttled mobile connection and verify no text or buttons jump while images load.",
      ],
    });
  }

  if (key.includes("INTERNAL_NOFOLLOW_LEAK")) {
    return finalize({
      whatIsWrong:
        "One or more links pointing to pages on your own website are marked with rel=\"nofollow\".",
      whyItMatters:
        "Nofollow tells Google not to pass ranking authority through that link — accidentally starving your own product, service, or guide pages.",
      difficulty: "cms_or_dev",
      estimatedTime: "5–10 mins",
      platformSteps: {
        wordpress: [
          "Edit the affected page, click the flagged internal link, and uncheck 'Mark link as nofollow'.",
          "Check your SEO plugin or theme menu settings to make sure internal links are not automatically tagged nofollow.",
        ],
        shopify: [
          "Open Online Store → Themes → Edit code and remove rel=\"nofollow\" from internal navigation or section links.",
        ],
        webflow: [
          "Select the internal link element in Designer, check Custom Attributes, and delete rel=\"nofollow\", then Publish.",
        ],
        wix: [
          "Open the link settings on the flagged button/text and turn off the 'nofollow' toggle.",
        ],
        developer: [
          "Remove rel=\"nofollow\" from all internal <a> links pointing to indexable routes on your own domain.",
        ],
      },
      verifySteps: [
        "Inspect the updated internal link in browser DevTools and confirm rel=\"nofollow\" is removed.",
      ],
    });
  }

  if (key.includes("TEMPORARY_REDIRECT_302")) {
    return finalize({
      whatIsWrong:
        "This URL uses a temporary (HTTP 302 or 307) redirect instead of a permanent (HTTP 301) redirect.",
      whyItMatters:
        "Temporary redirects tell Google the move isn't final, so backlink strength and rankings stay split instead of transferring cleanly to the destination URL.",
      difficulty: "cms_or_dev",
      estimatedTime: "5–10 mins",
      platformSteps: {
        wordpress: [
          "Open your Redirection / Rank Math / Yoast Redirect Manager and change the redirect type from 302 to 301 (Permanent).",
        ],
        shopify: [
          "Use Shopify Online Store → Navigation → URL Redirects (Shopify creates permanent 301 redirects automatically).",
        ],
        webflow: [
          "Update the redirect under Site Settings → Publishing → 301 Redirects and Publish.",
        ],
        wix: [
          "Open Marketing & SEO → SEO → URL Redirect Manager and save a permanent 301 redirect.",
        ],
        developer: [
          "Update your server/router redirect rule (next.config.ts permanent: true, Nginx return 301, or Cloudflare 301 rule).",
        ],
      },
      verifySteps: [
        "Confirm the URL responds with HTTP 301 directly to the final destination.",
      ],
    });
  }

  if (key.includes("LOW_CONTENT_SIGNAL_RATIO") || key.includes("BROKEN_HEADING_HIERARCHY")) {
    const isSignal = key.includes("LOW_CONTENT_SIGNAL_RATIO");
    return finalize({
      whatIsWrong: isSignal
        ? "More than 80% of the text on this page is repeated navigation, sidebar, or footer boilerplate rather than unique main content."
        : "This page either skips heading levels (like jumping from H1 to H4) or has a long wall of text with zero H2 subheadings.",
      whyItMatters: isSignal
        ? "When menus and footers drown out unique page copy, Google and AI assistants struggle to see why this page deserves to rank."
        : "Clear H1 → H2 → H3 headings help human visitors scan quickly and let Google & AI answer engines extract clean answers directly from your page.",
      difficulty: "no_code",
      estimatedTime: "10–15 mins",
      platformSteps: {
        wordpress: [
          isSignal
            ? "Add 2–3 focused paragraphs answering customer questions (pricing, benefits, FAQs) inside the main content area."
            : "Break the main copy into clear sections using Heading 2 (H2) subheadings every 150–250 words without skipping heading levels.",
          "Click Update to save.",
        ],
        shopify: [
          isSignal
            ? "Expand the main description or add an FAQ block on this page/collection so unique text outweighs footer/menu links."
            : "Format section titles inside the page editor as Heading 2 (H2) and sub-points as Heading 3 (H3).",
        ],
        webflow: [
          isSignal
            ? "Add dedicated main body copy and FAQ answers inside the <main> section, then Publish."
            : "Check the Navigator panel and ensure headings follow H1 → H2 → H3 order without skipping levels.",
        ],
        wix: [
          isSignal
            ? "Add concise, helpful unique copy and FAQs to the main body of this page and Publish."
            : "Use Heading 2 styles for section titles so visitors and search engines can scan the page easily.",
        ],
        developer: [
          isSignal
            ? "Ensure primary page content sits inside a semantic <main> landmark and expand unique copy relative to repeated header/footer chrome."
            : "Maintain sequential heading levels (<h1> → <h2> → <h3>) and add descriptive <h2> section titles for long content.",
        ],
      },
      verifySteps: [
        "Skim the live page: every section should have a clear heading and helpful, unique copy above the footer.",
      ],
    });
  }

  if (key.includes("UNCOMPRESSED_HTML_PAYLOAD") || key.includes("MISSING_SECURITY_HEADERS")) {
    const isCompress = key.includes("UNCOMPRESSED_HTML_PAYLOAD");
    return finalize({
      whatIsWrong: isCompress
        ? "Your server is sending a heavy raw HTML file (>150 KB) without Gzip or Brotli compression enabled."
        : "Your homepage HTTP response is missing standard browser security headers (HSTS and X-Content-Type-Options).",
      whyItMatters: isCompress
        ? "Uncompressed HTML takes 3–5× longer to download over mobile networks, slowing down page load and hurting Core Web Vitals."
        : "Security headers protect visitors from downgrade and MIME-sniffing attacks and are standard hygiene for trustworthy modern websites.",
      difficulty: "developer",
      estimatedTime: "10 mins",
      platformSteps: {
        wordpress: [
          isCompress
            ? "Enable Gzip/Brotli compression in your hosting control panel or Cloudflare (Speed → Optimization)."
            : "Enable 'Always Use HTTPS' and 'HSTS' in Cloudflare SSL/TLS → Edge Certificates.",
        ],
        shopify: [
          "Shopify manages compression and core HTTPS headers automatically — verify your custom proxy/CDN is not stripping headers.",
        ],
        webflow: [
          "Enable SSL + HSTS under Webflow Site Settings → Publishing → Advanced Publishing Options and Republish.",
        ],
        wix: [
          "Verify your custom domain routes directly through Wix HTTPS servers without an unconfigured third-party proxy.",
        ],
        developer: [
          isCompress
            ? "Enable Brotli (`br`) and `gzip` compression in Nginx, Cloudflare, Vercel, or your Node/Express server."
            : "Add `Strict-Transport-Security: max-age=31536000; includeSubDomains` and `X-Content-Type-Options: nosniff` to response headers.",
        ],
      },
      verifySteps: [
        isCompress
          ? "Check the Network tab in Chrome DevTools and verify `content-encoding: br` or `gzip` on the document request."
          : "Inspect response headers on your homepage and confirm HSTS and X-Content-Type-Options are present.",
      ],
    });
  }

  const review = [`Review the recorded evidence for ${firstUrl} and reproduce the finding before choosing a change.`];
  return finalize({
    whatIsWrong: input.summary?.trim() || input.title,
    whyItMatters: "The impact of this finding needs review.",
    difficulty: "developer",
    estimatedTime: "Pending review",
    platformSteps: { wordpress: review, shopify: review, webflow: review, wix: review, developer: review },
    verifySteps: ["Record the original observation and repeat the same check on each affected URL."],
  });
}
