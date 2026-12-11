import { FetchOutcome } from './fetch/fetch.service';
import { ExtractedPage } from './page-extract';
import { IndexabilityResult } from './indexability';
import { SitemapFinding } from './discovery/discovery.service';
import { DuplicateCluster } from './frontier/duplicate-clusters';
import { registrableDomain } from './url/registrable-domain';
import {
  estimatePixelWidth,
  TITLE_MAX_PX,
  META_DESC_MAX_PX,
  isUtilityOrParameterizedUrl,
  sameNormalizedCanonicalTarget,
} from '../../config/issueRules';

export type Severity = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
export type Confidence = 'CONFIRMED' | 'LIKELY' | 'ADVISORY';

export interface Finding {
  id: string;
  severity: Severity;
  confidence: Confidence;
  category: 'TECHNICAL' | 'CONTENT' | 'SCHEMA' | 'LINKS' | 'PERFORMANCE';
  affectedUrl: string;
  description: string;
  explanation: string;
  impact: string;
  recommendation: string;
  /** The literal value observed, so the user can verify it themselves. */
  evidence: string;
  /** The field the evidence was read from. */
  sourceField: string;
  dedupKey: string;
  aiFixAvailable: boolean;
}

export interface PageRuleInput {
  url: string;
  fetch: FetchOutcome;
  extracted?: ExtractedPage;
  indexability: IndexabilityResult;
  isHomepage: boolean;
  inSitemap: boolean;
  /** URLs sharing this page's content fingerprint, if any. */
  duplicateCluster?: DuplicateCluster;
  templateComparison?: { medianWords: number; cohortSize: number };
}



/**
 * Rules for one page.
 *
 * The cascade rule comes first and is the important one. When a page could not
 * be fetched, or is suspected of being blocked, exactly one finding is emitted
 * and every content rule is suppressed.
 *
 * On dronaarchery.com the old engine produced five findings from one phantom
 * 403 — a missing title, a missing meta description, a missing canonical, a
 * missing H1 and a 4xx — of which four were artefacts of a body that was never
 * received. Telling a customer their homepage has no title, when the truth is
 * that we never read their homepage, is worse than saying nothing.
 */
export function evaluatePage(input: PageRuleInput): Finding[] {
  const { url, fetch: outcome, extracted, indexability, isHomepage } = input;

  if (outcome.error) {
    if (outcome.failureCode === 'CRAWLER_CANCELLED' || outcome.error.failureCode === 'CRAWLER_CANCELLED') {
      return [];
    }
    return [
      {
        id: 'FETCH_FAILED',
        severity: isHomepage ? 'CRITICAL' : 'HIGH',
        confidence: 'CONFIRMED',
        category: 'TECHNICAL',
        affectedUrl: url,
        description: `Could not fetch page: ${outcome.error.label}.`,
        explanation:
          'No response was obtained from the origin, so nothing about this page could be assessed. ' +
          'This is a report of what happened on our side, not a statement about the page itself.',
        impact: 'A page we cannot reach is a page search engines may not be able to reach either. Until it can be fetched, no other finding about it would be trustworthy.',
        recommendation: `Check that ${url} resolves and responds from outside your own network. Failure kind: ${outcome.error.kind}.`,
        evidence: `${outcome.error.kind}: ${outcome.error.message}`,
        sourceField: 'fetch.error',
        dedupKey: `${url}::FETCH_FAILED`,
        aiFixAvailable: false,
      },
    ];
  }

  if (outcome.blockedSuspected) {
    return [
      {
        id: 'FETCH_BLOCKED_SUSPECTED',
        severity: 'HIGH',
        confidence: 'LIKELY',
        category: 'TECHNICAL',
        affectedUrl: url,
        description: `Reigel's crawler received HTTP ${outcome.statusCode ?? 'refused'} and could not fetch this URL (cause unconfirmed).`,
        explanation:
          'Observed: automated requests from Reigel Crawler (not verified Googlebot) were refused or challenged, so the page content could not be assessed. ' +
          'Inferred (unconfirmed): possible causes include rate limiting, CDN/WAF bot filtering, or origin access rules.',
        impact:
          'This shows Reigel Crawler could not fetch the URL; it does not confirm that verified Googlebot or visitors are blocked. Content checks for this URL are incomplete.',
        recommendation:
          'Verify this URL in Google Search Console (URL Inspection / Crawl Stats) before changing firewall or bot settings.',
        evidence: `${outcome.blockedEvidence || `HTTP ${outcome.statusCode ?? 'refused'}`} | URL: ${url} | Crawler: Reigel Crawler (not verified Googlebot)`,
        sourceField: 'fetch.blockedSuspected',
        dedupKey: `${url}::FETCH_BLOCKED_SUSPECTED`,
        aiFixAvailable: false,
      },
    ];
  }

  const findings: Finding[] = [];
  const status = outcome.statusCode ?? 0;

  if (status >= 500) {
    findings.push({
      id: 'SERVER_ERROR_5XX',
      severity: 'CRITICAL',
      confidence: 'CONFIRMED',
      category: 'TECHNICAL',
      affectedUrl: url,
      description: `Page returned HTTP ${status}.`,
      explanation: 'A server error means the page could not be produced at all.',
      impact: 'Search engines drop consistently failing URLs from their index.',
      recommendation: 'Investigate the server error and re-crawl once the page responds.',
      evidence: `HTTP ${status} from ${outcome.finalUrl}`,
      sourceField: 'fetch.statusCode',
      dedupKey: `${url}::SERVER_ERROR_5XX`,
      aiFixAvailable: false,
    });
    // A page that errored has no content to assess.
    return findings;
  }

  if (status >= 400) {
    findings.push({
      id: 'BROKEN_PAGE_4XX',
      severity: isHomepage ? 'CRITICAL' : 'HIGH',
      confidence: 'CONFIRMED',
      category: 'TECHNICAL',
      affectedUrl: url,
      description: `Page returned HTTP ${status}.`,
      explanation: 'The origin reports that this URL does not exist or cannot be served.',
      impact: 'Any link pointing here wastes the crawl budget and the link equity it carries.',
      recommendation: 'Restore the page or redirect the URL to its replacement.',
      evidence: `HTTP ${status} from ${outcome.finalUrl}`,
      sourceField: 'fetch.statusCode',
      dedupKey: `${url}::BROKEN_PAGE_4XX`,
      aiFixAvailable: false,
    });
    return findings;
  }

  // Redirect chains: recorded as hops, so this can distinguish a loop from a
  // tidy apex-to-www hop rather than counting both as errors.
  const redirectHops = outcome.statusChain.filter((hop) => hop.status >= 300 && hop.status < 400);
  if (redirectHops.length >= 3) {
    findings.push({
      id: 'REDIRECT_CHAIN',
      severity: 'MEDIUM',
      confidence: 'CONFIRMED',
      category: 'TECHNICAL',
      affectedUrl: url,
      description: `This URL redirects ${redirectHops.length} times before resolving.`,
      explanation: 'Each hop costs a round trip and loses a little link equity.',
      impact: 'Slower first paint for visitors and a larger crawl budget spent per page.',
      recommendation: `Point ${url} straight at ${outcome.finalUrl}.`,
      evidence: outcome.statusChain.map((hop) => `${hop.status} ${hop.url}${hop.location ? ` -> ${hop.location}` : ''}`).join(' | '),
      sourceField: 'fetch.statusChain',
      dedupKey: `${url}::REDIRECT_CHAIN`,
      aiFixAvailable: false,
    });
  }

  if (!extracted) return findings;

  // The finding this rebuild exists to surface.
  if (outcome.jsRequired && outcome.renderDiff) {
    const diff = outcome.renderDiff;
    const coreElementsInInitialHtml =
      Boolean(diff.rawTitle && diff.rawTitle.trim()) &&
      diff.rawWordCount >= 40 &&
      diff.rawLinkCount >= 3;
    findings.push({
      id: 'JS_RENDER_REQUIRED',
      severity: 'LOW',
      confidence: 'ADVISORY',
      category: 'TECHNICAL',
      affectedUrl: url,
      description: coreElementsInInitialHtml
        ? 'Initial HTML already includes core tags and links; JavaScript adds additional content after rendering.'
        : 'Content was available after JavaScript rendering on this crawl.',
      explanation: coreElementsInInitialHtml
        ? 'The initial HTML already contains a title, copy, and navigation links, while JavaScript adds further content. Rendering succeeded; this alone does not establish an indexing failure.'
        : 'The rendered response contains content absent from the initial HTML. Rendering succeeded; this alone does not establish an indexing failure.',
      impact: 'Consumers that do not execute JavaScript may receive less content. GPTBot, PerplexityBot and ClaudeBot behavior and ranking impact were not measured.',
      recommendation: coreElementsInInitialHtml
        ? 'Core SEO tags and navigation are already present in initial HTML. Only pre-render additional dynamic sections if you want non-JavaScript crawlers to read them without executing JS.'
        : 'Server-render or pre-render this route so the title, meta description, copy and navigation are present in the initial HTML response.',
      evidence:
        `Initial HTML: ${diff.rawWordCount} words, ${diff.rawLinkCount} links, title "${diff.rawTitle ?? '(none)'}". ` +
        `Rendered HTML: ${diff.renderedWordCount} words, ${diff.renderedLinkCount} links, title "${diff.renderedTitle ?? '(none)'}". ` +
        (diff.fingerprints.length ? `Build fingerprints: ${diff.fingerprints.join(', ')}.` : ''),
      sourceField: 'fetch.renderDiff',
      dedupKey: `${url}::JS_RENDER_REQUIRED`,
      aiFixAvailable: false,
    });
  }

  if (outcome.renderUnavailable && outcome.escalationReasons.length > 0) {
    findings.push({
      id: 'RENDER_UNAVAILABLE',
      severity: 'MEDIUM',
      confidence: 'CONFIRMED',
      category: 'TECHNICAL',
      affectedUrl: url,
      description: 'This page needs JavaScript to be read, and we could not render it on this crawl.',
      explanation: 'The static response is an empty shell and the render tier was unavailable or out of budget, so the findings below are incomplete.',
      impact: 'Content findings for this page should not be trusted until it has been rendered.',
      recommendation: 'Re-run the audit with the render budget raised for this site.',
      evidence: `Escalation reasons: ${outcome.escalationReasons.join(', ')}`,
      sourceField: 'fetch.renderUnavailable',
      dedupKey: `${url}::RENDER_UNAVAILABLE`,
      aiFixAvailable: false,
    });
    // Anything below would be measured against a shell.
    return findings;
  }

  const utilityOrParam = isUtilityOrParameterizedUrl(url);

  if (!utilityOrParam) {
    if (!extracted.title) {
      findings.push(content('MISSING_TITLE', isHomepage ? 'CRITICAL' : 'HIGH', 'CONFIRMED', url, {
        description: 'Page has no <title> tag.',
        explanation: 'The title is the clickable headline in search results and one of the strongest on-page signals.',
        impact: 'Search engines synthesise a title from page text, which is rarely what you would have chosen.',
        recommendation: 'Add a unique title describing this page.',
        evidence: 'No <title> element in the document head.',
        sourceField: 'extracted.title',
      }));
    } else {
      const titlePx = estimatePixelWidth(extracted.title, 20);
      if (titlePx > TITLE_MAX_PX) {
        findings.push(content('LONG_TITLE', 'LOW', 'LIKELY', url, {
          description: `Title is ~${titlePx}px wide (${extracted.titleLength} chars), beyond ~${TITLE_MAX_PX}px SERP display width.`,
          explanation: `Google truncates titles in search results based on pixel width (~${TITLE_MAX_PX}px), not a fixed character count.`,
          impact: 'A long title may be truncated in results if key words appear near the end.',
          recommendation: `Keep the most important keywords within the first ~${TITLE_MAX_PX}px.`,
          evidence: `"${extracted.title}" (~${titlePx}px, ${extracted.titleLength} characters)`,
          sourceField: 'extracted.title',
        }));
      }
    }

    if (
      outcome.renderDiff?.rawTitle &&
      outcome.renderDiff?.renderedTitle &&
      outcome.renderDiff.rawTitle.trim() !== outcome.renderDiff.renderedTitle.trim()
    ) {
      findings.push(content('RAW_RENDERED_HEAD_DIFFER', 'MEDIUM', 'CONFIRMED', url, {
        description: `Raw and rendered <title> differ: raw="${outcome.renderDiff.rawTitle}" vs rendered="${outcome.renderDiff.renderedTitle}".`,
        explanation: 'Search engines may index either the raw HTML or rendered DOM value when they disagree.',
        impact: 'Inconsistent title signals across static and JavaScript rendering.',
        recommendation: 'Align server-rendered <title> with client-side hydration.',
        evidence: `raw="${outcome.renderDiff.rawTitle}" | rendered="${outcome.renderDiff.renderedTitle}"`,
        sourceField: 'renderDiff.renderedTitle',
      }));
    }

    if (
      outcome.renderDiff?.renderedTitleCount &&
      outcome.renderDiff.renderedTitleCount > 1
    ) {
      const rawCount = outcome.renderDiff.rawTitleCount ?? 1;
      const jsOnlyDup = rawCount <= 1;
      findings.push(content('MULTIPLE_TITLE_TAGS', jsOnlyDup ? 'LOW' : 'HIGH', 'CONFIRMED', url, {
        description: jsOnlyDup
          ? `Identical repeated <title> tag (${outcome.renderDiff.renderedTitleCount}) appears after JavaScript rendering; search impact not measured.`
          : `Multiple <title> tags (${rawCount}) found in raw HTML.`,
        explanation: jsOnlyDup
          ? 'Client hydration appended a duplicate <title> element after initial HTML.'
          : 'Multiple <title> elements in <head> can cause search engines to pick an unintended title.',
        impact: jsOnlyDup ? 'Minor DOM hygiene issue; search impact not measured.' : 'Unpredictable SERP titles.',
        recommendation: 'Ensure only a single <title> element is rendered across SSR and client hydration.',
        evidence: `rawTitleCount=${rawCount}, renderedTitleCount=${outcome.renderDiff.renderedTitleCount}`,
        sourceField: 'renderDiff.renderedTitleCount',
      }));
    }

    if (!extracted.metaDescription) {
      findings.push(content('MISSING_META_DESCRIPTION', 'MEDIUM', 'LIKELY', url, {
        description: 'Page has no meta description.',
        explanation: 'The meta description is the snippet shown under the title in search results.',
        impact: 'Search engines extract arbitrary copy instead, which is rarely conversion-focused.',
        recommendation: 'Add a concise description summarizing the page.',
        evidence: 'No <meta name="description"> in the document head.',
        sourceField: 'extracted.metaDescription',
      }));
    } else {
      const descPx = estimatePixelWidth(extracted.metaDescription, 14);
      if (descPx > META_DESC_MAX_PX) {
        findings.push(content('LONG_META_DESCRIPTION', 'LOW', 'ADVISORY', url, {
          description: `Meta description is ~${descPx}px wide (${extracted.metaDescriptionLength} chars), beyond ~${META_DESC_MAX_PX}px.`,
          explanation: `Descriptions wider than ~${META_DESC_MAX_PX}px are commonly truncated in search snippets.`,
          impact: 'The end of your sentence may be replaced with an ellipsis.',
          recommendation: `Front-load key information within ~${META_DESC_MAX_PX}px.`,
          evidence: `"${extracted.metaDescription}" (~${descPx}px, ${extracted.metaDescriptionLength} characters)`,
          sourceField: 'extracted.metaDescription',
        }));
      }
    }

    if (
      outcome.renderDiff?.renderedDescCount &&
      outcome.renderDiff.renderedDescCount > 1
    ) {
      const rawDescCount = outcome.renderDiff.rawDescCount ?? 1;
      const jsOnlyDup = rawDescCount <= 1;
      findings.push(content('MULTIPLE_META_DESCRIPTIONS', jsOnlyDup ? 'MEDIUM' : 'HIGH', 'CONFIRMED', url, {
        description: jsOnlyDup
          ? `Multiple meta descriptions (${outcome.renderDiff.renderedDescCount}) detected — duplicate appears after JavaScript rendering.`
          : `Multiple meta descriptions (${rawDescCount}) found in raw HTML.`,
        explanation: 'Multiple <meta name="description"> tags create ambiguous snippet hints.',
        impact: 'Search engines may choose an unintended snippet.',
        recommendation: 'Keep exactly one <meta name="description"> in <head>.',
        evidence: `rawDescCount=${rawDescCount}, renderedDescCount=${outcome.renderDiff.renderedDescCount}`,
        sourceField: 'renderDiff.renderedDescCount',
      }));
    }
  }

  const conflictingCanonicals = (extracted.canonicalUrls?.length || 0) > 1;
  const utilityPage = /\/(?:app|admin|dashboard|delivery|chatbot|api|login|register|sign-in|signup|account|cart|checkout|wallet)(?:\/|$)/i.test(new URL(url).pathname);
  const hasNoindexMeta = /(?:^|[,;\s])(?:noindex|none)(?:$|[,;\s])/i.test(extracted.metaRobots || '');
  if (hasNoindexMeta && !utilityPage && !utilityOrParam && (input.inSitemap || isHomepage || /\/(?:product|products|service|services|category|collection|shop|blog)\b/i.test(url))) {
    findings.push(content('NOINDEX_ON_COMMERCIAL_PAGE', 'HIGH', 'CONFIRMED', url, {
      description: 'Commercial, nav-linked, or sitemap URL is marked noindex.',
      explanation: 'A public commercial or sitemap URL carries a noindex directive, preventing search engines from indexing it.',
      impact: 'Search engines exclude this page from search results.',
      recommendation: 'Remove the noindex directive if this page should rank, or remove it from the sitemap if intentionally excluded.',
      evidence: `metaRobots="${extracted.metaRobots}" | inSitemap=${input.inSitemap}`,
      sourceField: 'extracted.metaRobots',
    }));
  }

  const searchContent = !utilityPage && !utilityOrParam && !hasNoindexMeta;
  if (conflictingCanonicals && !utilityPage && !utilityOrParam) {
    findings.push(content('CONFLICTING_CANONICALS', 'HIGH', 'CONFIRMED', url, {
      description: 'Page declares conflicting canonical URLs.',
      explanation: 'The page declares more than one preferred URL.',
      impact: 'Search engines may ignore conflicting hints; the indexed URL was not measured.',
      recommendation: 'Review the intended preferred URL and remove conflicting canonical tags.',
      evidence: extracted.canonicalUrls!.join(' | '), sourceField: 'extracted.canonicalUrls',
    }));
  } else if (!extracted.canonicalUrl) {
    const nonPublicOrExcluded = utilityPage || hasNoindexMeta;
    findings.push(content('NO_CANONICAL', nonPublicOrExcluded ? 'LOW' : 'MEDIUM', nonPublicOrExcluded ? 'ADVISORY' : 'LIKELY', url, {
      description: nonPublicOrExcluded
        ? 'Private, utility, or noindex route declares no canonical URL.'
        : 'Page declares no canonical URL.',
      explanation: nonPublicOrExcluded
        ? 'Private app, checkout, or noindex routes are intentionally outside the public SEO sitemap.'
        : 'Without a canonical, every URL that serves this page - with a tracking parameter, with and without a trailing slash, on www and without - ' +
          'is a separate candidate for indexing, and the search engine picks one for you.',
      impact: nonPublicOrExcluded
        ? 'Minimal SEO impact while this route stays excluded from public search.'
        : 'Ranking signals split across duplicate URLs instead of accumulating on one.',
      recommendation: nonPublicOrExcluded
        ? 'No urgent action needed if this route is intentionally private or excluded from search.'
        : `Add <link rel="canonical" href="${url}"> to this page.`,
      evidence: 'No <link rel="canonical"> in the document head.',
      sourceField: 'extracted.canonicalUrl',
    }));
  } else if (extracted.canonicalIsSelfReferential === false && !sameNormalizedCanonicalTarget(extracted.canonicalUrl, url)) {
      const crossDomain = registrableDomain(extracted.canonicalUrl) !== registrableDomain(url);
      findings.push(content('CANONICAL_POINTS_ELSEWHERE', crossDomain ? 'CRITICAL' : 'MEDIUM', 'CONFIRMED', url, {
        description: crossDomain ? 'Canonical points to a different domain.' : 'Canonical points to a different URL.',
        explanation: 'A canonical tells search engines to index the target instead of this page.',
        impact: crossDomain
          ? 'Search engines may consolidate this page with the declared external target.'
          : 'Search engines may consolidate this page with the declared target. The indexed URL was not measured.',
        recommendation: crossDomain ? 'Point the canonical at this page unless handing the ranking away is deliberate.' : 'Confirm the canonical target is the page you want indexed.',
        evidence: `<link rel="canonical" href="${extracted.canonicalUrl}"> on ${url}`,
        sourceField: 'extracted.canonicalUrl',
      }));
  }

  if (!utilityPage && !utilityOrParam && extracted.h1.length === 0) {
    findings.push(content('MISSING_H1', 'HIGH', 'CONFIRMED', url, {
      description: 'Page has no H1 heading.',
      explanation: 'The H1 states what the page is about, for readers and for search engines.',
      impact: 'Topical relevance is harder to establish and screen-reader navigation is degraded.',
      recommendation: 'Add a single descriptive H1.',
      evidence: `Headings found: ${extracted.headings.length === 0 ? 'none' : extracted.headings.map((h) => `h${h.level}`).join(', ')}`,
      sourceField: 'extracted.headings',
    }));
  } else if (extracted.h1.length > 1) {
    findings.push(content('MULTIPLE_H1', 'LOW', 'ADVISORY', url, {
      description: `Page has ${extracted.h1.length} H1 headings.`,
      explanation: 'HTML5 permits several, but one primary heading states the topic most clearly.',
      impact: 'Diluted topical focus; minor, and not always worth changing.',
      recommendation: 'Keep one H1 and demote the rest to H2.',
      evidence: extracted.h1.map((t) => `"${t}"`).join(', '),
      sourceField: 'extracted.h1',
    }));
  }

  // Suppressed for a page in a duplicate cluster: the defect there is
  // duplication, reported once for the cluster, not thinness on each copy.
  if (searchContent && input.templateComparison && input.templateComparison.cohortSize >= 3 && extracted.wordCount < input.templateComparison.medianWords / 2 && !input.duplicateCluster) {
    findings.push(content('THIN_CONTENT', 'LOW', 'LIKELY', url, {
      description: `Page has ${extracted.wordCount} words of main content (compared with a median of ${input.templateComparison!.medianWords} across ${input.templateComparison!.cohortSize} similar pages on this site).`,
      explanation: 'Google has no minimum word-count requirement, but pages with very light body copy relative to comparable templates may miss key buyer details.',
      impact: 'Visitors may leave if product specs, scope, pricing context, or answers are missing.',
      recommendation: 'Review against top-performing pages of the same template and add missing buyer-relevant details where needed.',
      evidence: `${extracted.wordCount} words in main content, ${extracted.bodyWordCount} including navigation, header and footer.`,
      sourceField: 'extracted.wordCount',
    }));
  }

  const missingAlt = extracted.images.filter((img) => img.alt === undefined || img.alt.trim() === '');
  if (missingAlt.length > 0) {
    findings.push(content('MISSING_ALT_TEXT', 'MEDIUM', 'CONFIRMED', url, {
      description: `${missingAlt.length} of ${extracted.images.length} images have no alt text.`,
      explanation: 'Alt text describes an image to screen readers and to image search.',
      impact: 'Lost image-search traffic and an accessibility failure.',
      recommendation: 'Add descriptive alt text to each image that carries meaning.',
      evidence: missingAlt.slice(0, 5).map((img) => img.src).join(', '),
      sourceField: 'extracted.images',
    }));
  }

  if (indexability.indexability === 'NOT_INDEXABLE') {
    for (const reason of indexability.reasons) {
      if (reason.code === 'META_ROBOTS_NOINDEX' || reason.code === 'X_ROBOTS_TAG_NOINDEX') {
        const intentionalLikely = utilityPage || !input.inSitemap || extracted.canonicalIsSelfReferential === false;
        findings.push(content('NOINDEX_DETECTED', isHomepage ? 'CRITICAL' : intentionalLikely ? 'LOW' : 'MEDIUM', isHomepage ? 'CONFIRMED' : 'ADVISORY', url, {
          description: utilityPage
            ? 'Private/utility route is marked noindex (expected).'
            : 'Page is marked noindex — verify whether this exclusion is intentional.',
          explanation: 'A noindex directive tells search engines to keep this URL out of results. This is often deliberate for near-duplicate variants, drafts, or private routes.',
          impact: utilityPage
            ? 'Keeps private/app routes out of public search results.'
            : 'This URL will not appear in Google search while noindex is present.',
          recommendation: utilityPage
            ? 'No action needed — private/utility routes should stay excluded from search.'
            : 'Keep noindex if this URL is intentionally excluded (e.g. near-duplicate variant or draft). Remove noindex only if you want Google to index this page.',
          evidence: reason.evidence,
          sourceField: reason.code === 'META_ROBOTS_NOINDEX' ? 'extracted.metaRobots' : 'fetch.headers.x-robots-tag',
        }));
      }
      if (reason.code === 'ROBOTS_TXT_DISALLOW') {
        findings.push(content('ROBOTS_TXT_BLOCKED', utilityPage ? 'LOW' : 'HIGH', utilityPage ? 'ADVISORY' : 'CONFIRMED', url, {
          description: utilityPage
            ? `robots.txt restricts private/utility path ${new URL(url).pathname} (normal).`
            : `robots.txt disallows public URL ${url}.`,
          explanation: utilityPage
            ? 'Restricting admin, API, delivery, chatbot, or private app paths in robots.txt is standard practice.'
            : 'A disallowed public URL is not fetched by compliant crawlers.',
          impact: utilityPage
            ? 'No harm to public SEO pages.'
            : 'This public URL cannot be assessed, and search engines following the same rule will not read it.',
          recommendation: utilityPage
            ? 'No action needed if this path is intentionally private.'
            : `Relax the robots.txt Disallow rule affecting ${url} if this public page should be crawlable.`,
          evidence: `${url} — ${reason.evidence}`,
          sourceField: 'robots.txt',
        }));
      }
    }
  }

  if (!input.inSitemap && status === 200 && !isHomepage && searchContent && !conflictingCanonicals && extracted.canonicalIsSelfReferential !== false) {
    findings.push(content('NOT_IN_SITEMAP', 'LOW', 'ADVISORY', url, {
      description: 'Page is not listed in the sitemap.',
      explanation: 'A sitemap is how a site tells search engines which URLs it considers worth indexing.',
      impact: 'Slower discovery, particularly for pages with few internal links.',
      recommendation: 'Add this URL to your sitemap, or remove it if it is not meant to be indexed.',
      evidence: `${url} was not present in any sitemap discovered for this site.`,
      sourceField: 'discovery.sitemap',
    }));
  }

  // ── DEEP WEBSITE FORENSICS (High-signal checks most SEO tools miss) ──

  // 1. Slow Server Response (TTFB)
  if (outcome.ttfbMs != null && outcome.ttfbMs >= 1000) {
    const ttfbRounded = Math.round(outcome.ttfbMs);
    findings.push({
      id: 'SLOW_SERVER_TTFB',
      severity: ttfbRounded >= 1800 ? 'HIGH' : 'MEDIUM',
      confidence: 'CONFIRMED',
      category: 'PERFORMANCE',
      affectedUrl: url,
      description: `Server took ${(ttfbRounded / 1000).toFixed(2)}s before sending the first byte of this page.`,
      explanation: 'Before a visitor sees anything on screen, your web server must answer the request. Anything over 0.8s delays the entire page load.',
      impact: 'Slow server responses directly hurt mobile conversions, Core Web Vitals (LCP), and how many pages Google crawls per visit.',
      recommendation: 'Enable full-page caching or a CDN (like Cloudflare), optimize slow database queries, and keep server response time under 600ms.',
      evidence: `TTFB measured at ${ttfbRounded}ms on ${outcome.finalUrl}`,
      sourceField: 'fetch.ttfbMs',
      dedupKey: `${url}::SLOW_SERVER_TTFB`,
      aiFixAvailable: false,
    });
  }

  // 2. Temporary 302/307 Redirect Used Instead of Permanent 301/308
  const tempRedirects = outcome.statusChain.filter((hop) => hop.status === 302 || hop.status === 307);
  if (tempRedirects.length > 0) {
    findings.push({
      id: 'TEMPORARY_REDIRECT_302',
      severity: 'MEDIUM',
      confidence: 'CONFIRMED',
      category: 'TECHNICAL',
      affectedUrl: url,
      description: `URL uses a temporary HTTP ${tempRedirects[0].status} redirect instead of a permanent 301 redirect.`,
      explanation: 'Temporary redirects tell Google the move is short-term, so search engines hesitate to pass full ranking strength to the new URL.',
      impact: 'Backlink authority and ranking signals can stay split between the old and new URLs.',
      recommendation: `Change the ${tempRedirects[0].status} redirect to a permanent 301 redirect pointing directly to ${outcome.finalUrl}.`,
      evidence: tempRedirects.map((h) => `${h.status} ${h.url}${h.location ? ` -> ${h.location}` : ''}`).join(' | '),
      sourceField: 'fetch.statusChain',
      dedupKey: `${url}::TEMPORARY_REDIRECT_302`,
      aiFixAvailable: false,
    });
  }

  // 3. Images Missing Width & Height (Direct Mobile Layout Shift / CLS Cause)
  const unsizedImages = extracted.images.filter((img) => !img.width || !img.height);
  if (unsizedImages.length >= 2) {
    findings.push({
      id: 'IMAGE_CLS_DIMENSIONS_MISSING',
      severity: 'MEDIUM',
      confidence: 'CONFIRMED',
      category: 'PERFORMANCE',
      affectedUrl: url,
      description: `${unsizedImages.length} of ${extracted.images.length} images have no fixed width and height in HTML.`,
      explanation: 'When images load without reserved width and height dimensions, text and buttons jump down the screen while visitors try to read or tap.',
      impact: 'Causes poor Cumulative Layout Shift (CLS) scores on mobile, hurting both Google rankings and user trust.',
      recommendation: 'Add explicit width and height attributes (or CSS aspect-ratio) to every content image so the browser reserves space before loading.',
      evidence: unsizedImages.slice(0, 5).map((img) => img.src).join(', '),
      sourceField: 'extracted.images',
      dedupKey: `${url}::IMAGE_CLS_DIMENSIONS_MISSING`,
      aiFixAvailable: true,
    });
  }

  // 4. Internal Nofollow Leak (Site Blocking Its Own Ranking Power)
  const nofollowInternals = extracted.internalLinks.filter((l) => l.isNofollow);
  if (nofollowInternals.length > 0) {
    findings.push({
      id: 'INTERNAL_NOFOLLOW_LEAK',
      severity: 'MEDIUM',
      confidence: 'CONFIRMED',
      category: 'LINKS',
      affectedUrl: url,
      description: `${nofollowInternals.length} internal link${nofollowInternals.length === 1 ? '' : 's'} on this page carry rel="nofollow".`,
      explanation: 'Adding nofollow to links pointing to your own pages tells Google not to trust or pass authority to them.',
      impact: 'Silently starves your own product, service, or guide pages of internal ranking strength.',
      recommendation: 'Remove rel="nofollow" from internal links unless intentionally blocking login or utility routes.',
      evidence: nofollowInternals.slice(0, 5).map((l) => l.absoluteUrl).join(', '),
      sourceField: 'extracted.internalLinks',
      dedupKey: `${url}::INTERNAL_NOFOLLOW_LEAK`,
      aiFixAvailable: false,
    });
  }

  // 4b. Placeholder / Duplicate-Target Footer or Navigation Links (e.g., Privacy/Terms/Careers all pointing to /shop)
  const navFooterByTarget = new Map<string, Set<string>>();
  for (const link of extracted.internalLinks) {
    if (link.location !== 'footer' && link.location !== 'navigation') continue;
    const anchor = link.anchorText.replace(/\s+/g, ' ').trim();
    if (!anchor || anchor.length < 2) continue;
    try {
      const targetPath = new URL(link.absoluteUrl).pathname;
      if (targetPath === '/' || targetPath === '') continue;
      const set = navFooterByTarget.get(link.absoluteUrl) ?? new Set<string>();
      set.add(anchor.toLowerCase());
      navFooterByTarget.set(link.absoluteUrl, set);
    } catch {
      continue;
    }
  }
  const duplicateTargets = [...navFooterByTarget.entries()].filter(([, labels]) => labels.size >= 3);
  if (duplicateTargets.length > 0) {
    const [sampleTarget, sampleLabels] = duplicateTargets[0];
    findings.push({
      id: 'PLACEHOLDER_OR_DUPLICATE_LINKS',
      severity: 'MEDIUM',
      confidence: 'CONFIRMED',
      category: 'LINKS',
      affectedUrl: url,
      description: `${sampleLabels.size} distinct navigation/footer labels (${[...sampleLabels].slice(0, 5).join(', ')}) all point to the same URL (${sampleTarget}).`,
      explanation: 'Multiple distinct site links (such as Legal, Help, or Careers) pointing to one generic page indicate unfinished placeholder links.',
      impact: 'Visitors looking for policies, support, or key pages hit the wrong destination, hurting trust and site architecture clarity.',
      recommendation: 'Update each navigation/footer link to point to its dedicated destination page or remove unfinished links.',
      evidence: `${sampleLabels.size} labels → ${sampleTarget}`,
      sourceField: 'extracted.internalLinks',
      dedupKey: `${url}::PLACEHOLDER_OR_DUPLICATE_LINKS`,
      aiFixAvailable: false,
    });
  }

  // 4c. Bare Social Root Links (e.g., https://facebook.com or https://instagram.com/ with no profile path)
  const bareSocialRoots = extracted.externalLinks.filter((l) => {
    try {
      const parsed = new URL(l.absoluteUrl);
      const host = parsed.hostname.replace(/^www\./i, '').toLowerCase();
      const isSocial = ['facebook.com', 'instagram.com', 'twitter.com', 'x.com', 'linkedin.com', 'youtube.com'].includes(host);
      return isSocial && (parsed.pathname === '' || parsed.pathname === '/');
    } catch {
      return false;
    }
  });
  if (bareSocialRoots.length > 0) {
    findings.push({
      id: 'PLACEHOLDER_SOCIAL_LINKS',
      severity: 'LOW',
      confidence: 'CONFIRMED',
      category: 'LINKS',
      affectedUrl: url,
      description: `${bareSocialRoots.length} social link${bareSocialRoots.length === 1 ? '' : 's'} point to a generic social homepage instead of your brand profile.`,
      explanation: 'Social icons linking to bare domains (e.g. facebook.com or instagram.com) instead of your company handle are placeholder links.',
      impact: 'Visitors cannot reach your actual social profiles, and organization entity signals are weakened.',
      recommendation: 'Replace bare social domain links with your verified company profile URLs or remove unused social icons.',
      evidence: bareSocialRoots.slice(0, 5).map((l) => l.absoluteUrl).join(', '),
      sourceField: 'extracted.externalLinks',
      dedupKey: `${url}::PLACEHOLDER_SOCIAL_LINKS`,
      aiFixAvailable: false,
    });
  }

  // 5. Heavy Navigation / Boilerplate Drowning Out Main Content
  if (
    searchContent &&
    extracted.bodyWordCount >= 400 &&
    extracted.wordCount > 0 &&
    extracted.wordCount / extracted.bodyWordCount < 0.2
  ) {
    const signalPct = Math.round((extracted.wordCount / extracted.bodyWordCount) * 100);
    findings.push({
      id: 'LOW_CONTENT_SIGNAL_RATIO',
      severity: 'MEDIUM',
      confidence: 'LIKELY',
      category: 'CONTENT',
      affectedUrl: url,
      description: `Only ${signalPct}% of text on this page is unique main content (${extracted.wordCount} of ${extracted.bodyWordCount} words).`,
      explanation: 'More than 80% of the words search engines read here come from repeated header menus, sidebars, or footers rather than unique page copy.',
      impact: 'Search engines and AI assistants struggle to tell what makes this page unique compared to every other page on your site.',
      recommendation: 'Add clear, unique answers, product details, or customer FAQs inside the main page body and trim repetitive footer/menu text.',
      evidence: `${extracted.wordCount} main words vs ${extracted.bodyWordCount} total body words (${signalPct}% signal)`,
      sourceField: 'extracted.wordCount',
      dedupKey: `${url}::LOW_CONTENT_SIGNAL_RATIO`,
      aiFixAvailable: false,
    });
  }

  // 6. Broken Heading Hierarchy / Wall of Text Without Subheadings
  const hasLevelSkip = extracted.headings.some((h, idx) => idx > 0 && h.level - extracted.headings[idx - 1].level >= 2);
  const longWithoutH2 = searchContent && extracted.wordCount >= 600 && extracted.h2.length === 0;
  if (hasLevelSkip || longWithoutH2) {
    findings.push({
      id: 'BROKEN_HEADING_HIERARCHY',
      severity: 'LOW',
      confidence: 'CONFIRMED',
      category: 'CONTENT',
      affectedUrl: url,
      description: longWithoutH2
        ? `Page has ${extracted.wordCount} words with no H2 section headings.`
        : 'Heading levels skip sizes (for example, jumping from H1 directly to H4).',
      explanation: 'Clear H1 → H2 → H3 headings act like a table of contents for human readers, screen readers, and AI answer engines.',
      impact: 'Visitors scan less easily and AI engines are less likely to extract clean answers from unstructured walls of text.',
      recommendation: longWithoutH2
        ? 'Break the main content into scannable sections using descriptive H2 headings every 150–250 words.'
        : 'Keep headings in sequential order (H1 → H2 → H3) without skipping levels.',
      evidence: extracted.headings.length
        ? extracted.headings.slice(0, 10).map((h) => `H${h.level}`).join(' -> ')
        : `${extracted.wordCount} words, 0 H2 headings`,
      sourceField: 'extracted.headings',
      dedupKey: `${url}::BROKEN_HEADING_HIERARCHY`,
      aiFixAvailable: false,
    });
  }

  // 7. Uncompressed Heavy HTML Payload
  const rawHtmlBytes = Buffer.byteLength(outcome.rawHtml || '', 'utf8');
  const contentEncoding = (outcome.headers['content-encoding'] || '').toLowerCase();
  const isCompressed = /gzip|br|deflate|zstd/.test(contentEncoding);
  if (rawHtmlBytes > 150_000 && !isCompressed) {
    const kb = Math.round(rawHtmlBytes / 1024);
    findings.push({
      id: 'UNCOMPRESSED_HTML_PAYLOAD',
      severity: 'MEDIUM',
      confidence: 'CONFIRMED',
      category: 'PERFORMANCE',
      affectedUrl: url,
      description: `Uncompressed HTML response is ${kb} KB with no Gzip or Brotli compression header.`,
      explanation: 'Sending large raw HTML over mobile networks without compression makes browsers wait much longer before rendering the page.',
      impact: 'Increases mobile load time and hurts Core Web Vitals on slower cellular connections.',
      recommendation: 'Enable Brotli or Gzip compression on your web server or CDN (Cloudflare / Vercel / Nginx).',
      evidence: `HTML size ${kb} KB, content-encoding: ${contentEncoding || 'none'}`,
      sourceField: 'fetch.headers.content-encoding',
      dedupKey: `${url}::UNCOMPRESSED_HTML_PAYLOAD`,
      aiFixAvailable: false,
    });
  }

  // 8. Missing Core Security Headers on Homepage (Measured from Live HTTP Headers)
  const headerKeys = Object.keys(outcome.headers || {});
  if (isHomepage && headerKeys.length >= 2 && url.startsWith('https://')) {
    const hasHsts = Boolean(outcome.headers['strict-transport-security']);
    const hasNoSniff = Boolean(outcome.headers['x-content-type-options']);
    if (!hasHsts && !hasNoSniff) {
      findings.push({
        id: 'MISSING_SECURITY_HEADERS',
        severity: 'LOW',
        confidence: 'CONFIRMED',
        category: 'TECHNICAL',
        affectedUrl: url,
        description: 'Homepage is missing standard browser security headers (HSTS and X-Content-Type-Options).',
        explanation: 'Modern browsers rely on these headers to enforce encrypted HTTPS connections and block content-type spoofing.',
        impact: 'Lower baseline security hygiene compared to modern production websites.',
        recommendation: 'Add Strict-Transport-Security and X-Content-Type-Options: nosniff headers in your hosting or CDN rules.',
        evidence: `Missing strict-transport-security & x-content-type-options (checked ${headerKeys.length} response headers)`,
        sourceField: 'fetch.headers',
        dedupKey: `${url}::MISSING_SECURITY_HEADERS`,
        aiFixAvailable: false,
      });
    }
  }

  return findings;
}

/** Findings about the site as a whole rather than one page. */
export function evaluateSite(params: {
  siteUrl: string;
  sitemapFindings: SitemapFinding[];
  duplicateClusters: DuplicateCluster[];
  deadSitemapUrls: Array<{ url: string; status?: number; reason: string }>;
}): Finding[] {
  const findings: Finding[] = [];

  for (const finding of params.sitemapFindings) {
    if (finding.kind !== 'WRONG_DOMAIN') continue;
    findings.push({
      id: 'SITEMAP_WRONG_DOMAIN',
      severity: 'CRITICAL',
      confidence: 'CONFIRMED',
      category: 'TECHNICAL',
      affectedUrl: finding.sitemapUrl,
      description: `Sitemap points at ${finding.foreignDomain}, not ${registrableDomain(params.siteUrl)}.`,
      explanation:
        'A sitemap is a list of the URLs on this site that should be indexed. This one lists URLs on a different domain, ' +
        'so it tells search engines nothing about this site at all.',
      impact:
        'Every URL in this sitemap is wasted. Search engines discover nothing from it, and any page not reachable by internal links ' +
        'may never be found. This is usually a copy-paste or a rename that was never finished.',
      recommendation: `Regenerate the sitemap with URLs on ${registrableDomain(params.siteUrl)}, and update the Sitemap directive in robots.txt to match.`,
      evidence: finding.evidence,
      sourceField: 'sitemap.loc',
      dedupKey: `${finding.sitemapUrl}::SITEMAP_WRONG_DOMAIN`,
      aiFixAvailable: false,
    });
  }

  if (params.deadSitemapUrls.length > 0) {
    findings.push({
      id: 'SITEMAP_DEAD_URLS',
      severity: 'HIGH',
      confidence: 'CONFIRMED',
      category: 'TECHNICAL',
      affectedUrl: params.siteUrl,
      description: `${params.deadSitemapUrls.length} URL(s) in the sitemap do not resolve or return an error.`,
      explanation: 'A sitemap is a statement that these URLs exist and are worth indexing.',
      impact: 'Dead sitemap entries waste crawl budget and reduce a search engine\'s trust in the whole file.',
      recommendation: 'Remove or fix the dead URLs and regenerate the sitemap.',
      evidence: params.deadSitemapUrls.slice(0, 10).map((u) => `${u.url} - ${u.reason}`).join(' | '),
      sourceField: 'sitemap.loc',
      dedupKey: `${params.siteUrl}::SITEMAP_DEAD_URLS`,
      aiFixAvailable: false,
    });
  }

  for (const cluster of params.duplicateClusters) {
    findings.push({
      id: 'DUPLICATE_CONTENT',
      severity: 'MEDIUM',
      confidence: 'CONFIRMED',
      category: 'CONTENT',
      affectedUrl: cluster.urls[0],
      description: `${cluster.urls.length} URLs serve identical content.`,
      explanation: 'Search engines must pick one of these to index and will discard the rest.',
      impact: 'Ranking signals split across copies instead of accumulating on one canonical URL.',
      recommendation: `Point every copy at one canonical URL, or serve a redirect. Suggested canonical: ${cluster.urls[0]}`,
      evidence: cluster.urls.join(', '),
      sourceField: 'page.contentHash',
      dedupKey: `${cluster.contentHash}::DUPLICATE_CONTENT`,
      aiFixAvailable: false,
    });
  }

  return findings;
}

function content(
  id: string,
  severity: Severity,
  confidence: Confidence,
  url: string,
  rest: Omit<Finding, 'id' | 'severity' | 'confidence' | 'category' | 'affectedUrl' | 'dedupKey' | 'aiFixAvailable'>,
): Finding {
  return {
    id,
    severity,
    confidence,
    category: id.includes('TITLE') || id.includes('META') || id.includes('CONTENT') ? 'CONTENT' : 'TECHNICAL',
    affectedUrl: url,
    dedupKey: `${url}::${id}`,
    aiFixAvailable: ['MISSING_TITLE', 'LONG_TITLE', 'MISSING_META_DESCRIPTION', 'LONG_META_DESCRIPTION', 'MISSING_H1', 'MISSING_ALT_TEXT', 'NO_CANONICAL'].includes(id),
    ...rest,
  };
}
