import { templateContentEvidence } from '../crawler/template-content-evidence';
import { Injectable, Logger } from '@nestjs/common';
import * as cheerio from 'cheerio';
import { PrismaService } from '../../database/prisma.service';
import { ExtractedHtmlData } from '../extractor/html-extractor.service';
import { ExtractedImage } from '../analyzer/image-analyzer.service';
import { LinkAnalysisResult } from '../analyzer/link-analyzer.service';
import { ContentMetrics } from '../analyzer/content-analyzer.service';
import { ValidatedSchema } from '../analyzer/schema-validator.service';
import { fingerprintFor, fingerprintScope, issueGroupKey } from './fingerprint.util';
import { detectSoft404 } from './soft-404';
import { normalizeUrl } from '../crawler/url/url-normalizer';
import { isBlockedOutcome } from '../crawler/page-outcome';
import type { IndexabilityReasonCode } from '../crawler/indexability';
import { analyzeCanonicalAndHost, analyzeUrlParameters } from '../crawler/canonical-parameter.util';
import { estimatePixelWidth, TITLE_MAX_PX } from '../../config/issueRules';

export interface DetectedIssueInput {
  issueType: string;
  severity: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
  confidence: 'CONFIRMED' | 'LIKELY' | 'ADVISORY';
  category: 'TECHNICAL' | 'CONTENT' | 'SCHEMA' | 'LINKS' | 'PERFORMANCE';
  affectedUrl: string;
  description: string;
  explanation: string;
  impact: string;
  recommendation: string;
  evidence?: string;
  dedupKey: string;
  aiFixAvailable: boolean;
  /**
   * Stable identity across crawls, assigned centrally in the persist loop
   * rather than at each of the thirty-odd places a check raises a finding.
   *
   * Deriving it in one place is not only less typing: a check added later
   * gets a fingerprint whether or not whoever added it knew to set one. Asking
   * thirty call sites to remember would mean the continuity this column exists
   * for breaks quietly, on exactly the newest check, the first time someone
   * forgets. Always present on issues returned by `evaluateAndPersistIssues`.
   */
  fingerprint?: string;
}

/** A finding that reached the database, which always carries its fingerprint. */
export type PersistedIssue = DetectedIssueInput & { fingerprint: string };

@Injectable()
export class IssueEngineService {
  private readonly logger = new Logger(IssueEngineService.name);
  async reconcileTemplateContent(crawlJobId: string, websiteId: string): Promise<void> {
    const [pages, website] = await Promise.all([
      this.prisma.page.findMany({ where: { crawlJobId }, select: { id:true,url:true,pageType:true,wordCount:true,statusCode:true,indexability:true,blockedSuspected:true,fetchErrorKind:true,contentHash:true } }),
      this.prisma.website.findUnique({ where:{id:websiteId},select:{projectId:true} }),
    ]);
    const hashes = new Map<string, number>();
    for (const page of pages) if (page.contentHash) hashes.set(page.contentHash, (hashes.get(page.contentHash) ?? 0) + 1);
    const evidence = templateContentEvidence(pages.map(page => ({
      url:page.url, template:page.pageType, wordCount:page.wordCount,
      readable:page.statusCode >= 200 && page.statusCode < 300 && !page.blockedSuspected && !page.fetchErrorKind,
      publicContent:!new URL(page.url).search && (!page.contentHash || hashes.get(page.contentHash) === 1) && page.indexability === 'INDEXABLE' && ['SERVICE','PRODUCT','BLOG','LOCATION','CASE_STUDY'].includes(page.pageType),
    })));
    const scope = fingerprintScope(website?.projectId ?? null, websiteId);
    const data = evidence.map(item => ({
      crawlJobId,projectId:website?.projectId ?? null,pageId:pages.find(page=>page.url===item.url)!.id,
      issueType:'THIN_CONTENT',severity:'LOW' as const,confidence:'LIKELY' as const,category:'CONTENT' as const,
      affectedUrl:item.url,description:`Page has ${item.wordCount} words, compared with a median of ${item.medianWords} across ${item.cohortSize} similar pages on this site.`,
      explanation:'The page is lighter than peers of the same page type in this crawl. Word count alone does not establish missing information or ranking impact.',
      impact:'Visitor information needs require editorial review; search impact was not measured.',
      recommendation:'Compare the listed peer pages and add accurate details only where this page leaves visitor questions unanswered.',
      evidence:JSON.stringify(item),dedupKey:`${item.url}::THIN_CONTENT`,status:'OPEN' as const,aiFixAvailable:false,
      fingerprint:fingerprintFor(scope,'THIN_CONTENT',item.url),groupKey:issueGroupKey(scope,'THIN_CONTENT'),
    }));
    await this.prisma.$transaction(async tx => {
      await tx.issue.deleteMany({where:{crawlJobId,issueType:'THIN_CONTENT'}});
      if (data.length) await tx.issue.createMany({data});
    });
  }


  constructor(private readonly prisma: PrismaService) {}

  /**
   * Executes 30+ automated Technical SEO checks for a crawled page, applies rigorous
   * severity/confidence grading, deduplicates findings, and persists unique issues to PostgreSQL.
   */
  async evaluateAndPersistIssues(
    crawlJobId: string,
    projectId: string | null,
    websiteId: string,
    pageId: string,
    pageUrl: string,
    statusCode: number,
    redirectChain: string[],
    html: string,
    $: cheerio.CheerioAPI,
    htmlData: ExtractedHtmlData,
    images: ExtractedImage[],
    links: LinkAnalysisResult,
    content: ContentMetrics,
    schemas: ValidatedSchema[],
    inSitemap: boolean,
    robotsTxtExists: boolean,
    pageType: string = 'OTHER',
    renderContext?: { rawHtml?: string; isRendered?: boolean },
    indexabilityReasons: readonly IndexabilityReasonCode[] = [],
  ): Promise<PersistedIssue[]> {
    const issues: DetectedIssueInput[] = [];
    const isHomePage = this.isRootUrl(pageUrl);
    const utilityPage = /\/(?:app|admin|dashboard|delivery|chatbot|api|login|register|sign-in|signup|account|cart|checkout|wallet)(?:\/|$)/i.test(new URL(pageUrl).pathname);
    const explicitNoindex = indexabilityReasons.includes('META_ROBOTS_NOINDEX') ||
      indexabilityReasons.includes('X_ROBOTS_TAG_NOINDEX') ||
      /(?:^|[,;\s])(?:noindex|none)(?:$|[,;\s])/i.test(htmlData.robotsMeta || '');
    const searchContent = !utilityPage && !explicitNoindex;
    const is2xx = statusCode >= 200 && statusCode < 300;

    // Measure initial HTML tag counts separately when JavaScript rendering was used
    let initialTitleCount: number | null = null;
    let initialDescCount: number | null = null;
    if (renderContext?.isRendered && renderContext.rawHtml) {
      try {
        const $raw = cheerio.load(renderContext.rawHtml);
        initialTitleCount = $raw('title').length;
        initialDescCount = $raw('meta[name="description" i]').length;
      } catch {
        // Ignore raw HTML parse errors; fall back to current DOM counts
      }
    }
    const canonicalTargets = [...new Set((htmlData.canonicalUrls || [htmlData.canonicalUrl]).filter(Boolean).map(url => normalizeUrl(url!)).filter(Boolean))];
    const isCanonicalizedElsewhere =
      canonicalTargets.length === 1 && canonicalTargets[0] !== normalizeUrl(pageUrl);
    const isVariantOrFilterUrl = this.isParameterizedVariantOrFilterUrl(pageUrl);
    const htmlParsedOk =
      htmlData.htmlParsedOk !== false &&
      Boolean(html && html.trim().length > 0 && /<(?:!doctype|html|head|body|title|meta|h1|div|main|section|article|p)\b/i.test(html));
    // Only assert missing title/description/H1/duplicate metadata on successfully
    // fetched, parsed, primary indexable URLs (never on canonicalized duplicates,
    // Shopify ?variant=/filter/sort URLs, noindex/utility routes, or unparsed bodies).
    const eligibleForMetadataChecks =
      is2xx && htmlParsedOk && searchContent && !isCanonicalizedElsewhere && !isVariantOrFilterUrl;

    if (is2xx && !htmlParsedOk) {
      issues.push({
        issueType: 'PARSE_OR_RENDER_INCOMPLETE',
        severity: 'LOW',
        confidence: 'ADVISORY',
        category: 'TECHNICAL',
        affectedUrl: pageUrl,
        description: 'Page returned HTTP 200, but its HTML body could not be parsed cleanly — metadata checks were skipped.',
        explanation:
          'Observed: HTTP 200 response lacked parseable HTML structure (empty body, non-HTML payload, or incomplete render). Title, meta description, and H1 checks were suppressed to prevent false missing-tag reports.',
        impact: 'On-page metadata could not be verified for this URL on this crawl.',
        recommendation: 'Inspect the live response headers and HTML body for this URL before treating any tag as missing.',
        evidence: htmlData.parseFailureReason || `HTTP ${statusCode} with ${Buffer.byteLength(html || '', 'utf8')} bytes and no parseable HTML elements.`,
        dedupKey: `${pageUrl}::PARSE_OR_RENDER_INCOMPLETE`,
        aiFixAvailable: false,
      });
    }

    const paramAnalysis = analyzeUrlParameters(pageUrl);
    const canonicalAnalysis = analyzeCanonicalAndHost({
      requestedUrl: pageUrl,
      finalUrl: pageUrl,
      htmlCanonicals: htmlData.canonicalUrls || (htmlData.canonicalUrl ? [htmlData.canonicalUrl] : []),
      headerCanonical: (htmlData as any).headerCanonical ?? null,
    });

    if (is2xx && htmlParsedOk) {
    if (canonicalTargets.length > 1) issues.push({
      issueType: 'CONFLICTING_CANONICALS', severity: 'HIGH', confidence: 'CONFIRMED', category: 'TECHNICAL', affectedUrl: pageUrl,
      description: 'Page declares conflicting canonical URLs.',
      explanation: 'The page declares more than one preferred URL. Search engines may ignore these conflicting hints.',
      impact: 'The intended preferred URL is unclear; this does not establish which URL Google indexed.',
      recommendation: 'Choose the intended canonical URL and remove conflicting tags from the shared template or page.',
      evidence: canonicalTargets.join(' | '), dedupKey: `${pageUrl}::CONFLICTING_CANONICALS`, aiFixAvailable: false,
    });
    else if (canonicalAnalysis.classification === 'INTENTIONAL_FORM_PREFILL_CANONICAL') {
      // Intentional form-prefill canonical consolidation (e.g. /contact?location=Mumbai -> /contact):
      // Preserve useful form behavior and never treat as an error or recommend destructive redirects.
      issues.push({
        issueType: 'INTENTIONAL_FORM_PREFILL_CANONICAL',
        severity: 'LOW',
        confidence: 'ADVISORY',
        category: 'TECHNICAL',
        affectedUrl: pageUrl,
        description: 'Parameterized inquiry/contact URL intentionally canonicalizes to its base form page.',
        explanation: canonicalAnalysis.explanation,
        impact: 'Expected consolidation behavior — preserves prefilled user form UX while avoiding duplicate indexing.',
        recommendation: canonicalAnalysis.recommendedAction,
        evidence: `${pageUrl} -> ${canonicalAnalysis.effectiveCanonical} (params: ${paramAnalysis.parameters.map((p) => `${p.key}=${p.value}`).join('&')})`,
        dedupKey: `${pageUrl}::INTENTIONAL_FORM_PREFILL_CANONICAL`,
        aiFixAvailable: false,
      });
    } else if (canonicalTargets.length === 1 && canonicalTargets[0] !== normalizeUrl(pageUrl)) issues.push({
      issueType: 'CANONICAL_POINTS_ELSEWHERE', severity: 'LOW', confidence: 'ADVISORY', category: 'TECHNICAL', affectedUrl: pageUrl,
      description: 'Page declares another URL as its preferred version.',
      explanation: 'This can be intentional for duplicate pages. A unique page should be reviewed. Declaring an alternate canonical does not by itself prove Google excluded this page.',
      impact: 'Search engines may consolidate this page with the declared target.',
      recommendation: 'Check whether the target is intentional before changing the canonical.',
      evidence: `${pageUrl} -> ${canonicalTargets[0]}`, dedupKey: `${pageUrl}::CANONICAL_POINTS_ELSEWHERE`, aiFixAvailable: false,
    });

    // 1. Missing & Multiple Title checks (explicitly distinguish initial HTML vs rendered HTML, and identical vs conflicting duplicates)
    if (htmlData.titles && htmlData.titles.length > 1) {
      const renderedCount = htmlData.titles.length;
      const distinctTitles = new Set(htmlData.titles.map((t) => t.trim().toLowerCase()).filter(Boolean));
      const hasConflictingValues = distinctTitles.size > 1;
      const scopeDescription =
        initialTitleCount !== null
          ? initialTitleCount <= 1
            ? `Initial HTML has ${initialTitleCount} <title> tag; rendered HTML has ${renderedCount} <title> tags (${hasConflictingValues ? 'conflicting' : 'identical'} duplicate injected by client-side JavaScript).`
            : `Initial HTML has ${initialTitleCount} <title> tags; rendered HTML has ${renderedCount} <title> tags (${hasConflictingValues ? 'conflicting' : 'identical'} values).`
          : `Initial HTML contains ${renderedCount} <title> tags in the document head (${hasConflictingValues ? 'conflicting' : 'identical'} values).`;
      const scopeEvidence =
        initialTitleCount !== null
          ? `Initial HTML: ${initialTitleCount} <title> | Rendered HTML: ${renderedCount} <title> | Distinct values: ${distinctTitles.size} (${htmlData.titles.slice(0, 3).map((t) => `"${t}"`).join(' | ')})`
          : `Initial HTML: ${renderedCount} <title> tags (${distinctTitles.size} distinct): ${htmlData.titles.slice(0, 3).map((t) => `"${t}"`).join(' | ')}`;
      issues.push({
        issueType: 'MULTIPLE_TITLE_TAGS',
        severity: hasConflictingValues ? 'HIGH' : 'MEDIUM',
        confidence: 'CONFIRMED',
        category: 'TECHNICAL',
        affectedUrl: pageUrl,
        description: scopeDescription,
        explanation:
          'HTML allows only one <title> element per document. Duplicate title tags commonly occur when a CMS plugin or client-side head manager (such as React Helmet) appends a second title without removing the base template title.',
        impact: hasConflictingValues
          ? 'Conflicting titles across initial and rendered HTML can cause search engines to display an unintended fallback title.'
          : 'Duplicate identical <title> tags reflect redundant head-injection markup that should be cleaned up in the shared layout.',
        recommendation: 'Update the shared layout or head manager so only one authoritative <title> tag is rendered per page.',
        evidence: scopeEvidence,
        dedupKey: `${pageUrl}::MULTIPLE_TITLE_TAGS`,
        aiFixAvailable: false,
      });
    }

    // 1b. Repeated Brand Suffix in Title (e.g. "Services | Brand Name | Brand Name" — Case C)
    if (eligibleForMetadataChecks && htmlData.title && htmlData.title.trim() !== '') {
      const repeatedSuffix = this.detectRepeatedBrandSuffix(htmlData.title.trim());
      if (repeatedSuffix) {
        issues.push({
          issueType: 'REPEATED_BRAND_SUFFIX',
          severity: 'MEDIUM',
          confidence: 'CONFIRMED',
          category: 'CONTENT',
          affectedUrl: pageUrl,
          description: `Title tag repeats brand/suffix segment "${repeatedSuffix}" multiple times.`,
          explanation:
            'Repeated brand suffixes typically originate from a shared layout or SEO plugin appending the site name to titles that already contain it.',
          impact: 'Wastes visible snippet headline space and increases the likelihood of Google rewriting the search title link.',
          recommendation:
            'Fix the shared title template so the brand suffix is appended once instead of both in page metadata and the layout wrapper.',
          evidence: `Title: "${htmlData.title.trim()}" | Repeated segment: "${repeatedSuffix}"`,
          dedupKey: `${pageUrl}::REPEATED_BRAND_SUFFIX`,
          aiFixAvailable: true,
        });
      }
    }

    if (eligibleForMetadataChecks && (!htmlData.title || htmlData.title.trim() === '')) {
      issues.push({
        issueType: 'MISSING_TITLE',
        severity: isHomePage ? 'CRITICAL' : 'HIGH',
        confidence: 'CONFIRMED',
        category: 'TECHNICAL',
        affectedUrl: pageUrl,
        description: 'Page does not have an HTML <title> tag.',
        explanation: 'The title tag is one of the most critical on-page ranking signals and provides the clickable headline in search results.',
        impact: 'Search engines cannot identify the topic of this page and will synthesize an arbitrary title, hurting organic CTR.',
        recommendation: 'Add a unique, descriptive <title> that accurately reflects this page.',
        evidence: 'HTML head contains no <title> element (verified on parsed HTTP 200 primary URL).',
        dedupKey: `${pageUrl}::MISSING_TITLE`,
        aiFixAvailable: true,
      });
    } else if (eligibleForMetadataChecks && htmlData.title && htmlData.title.trim() !== '') {
      const titleLen = htmlData.title.trim().length;
      const titleWidth = estimatePixelWidth(htmlData.title.trim(), 20);
      // 2. Long Title
      if (titleWidth > TITLE_MAX_PX) {
        issues.push({
          issueType: 'LONG_TITLE',
          severity: 'LOW',
          confidence: 'ADVISORY',
          category: 'CONTENT',
          affectedUrl: pageUrl,
          description: `Title measures approximately ${titleWidth}px (${titleLen} characters), above the audit's ${TITLE_MAX_PX}px review guideline.`,
          explanation: 'Search result titles vary by device and query. This width is an editorial review signal, not proof of truncation.',
          impact: 'Important words near the end may be less visible in some search results; actual appearance was not measured.',
          recommendation: 'Review the title for clarity and put its most useful words early. Keep its length if it communicates the page well.',
          evidence: `Title: "${htmlData.title.trim()}" (estimated ${titleWidth}px; ${titleLen} characters)`,
          dedupKey: `${pageUrl}::LONG_TITLE`,
          aiFixAvailable: true,
        });
      }
      // 3. Short Title
      else if (titleLen < 30) {
        issues.push({
          issueType: 'SHORT_TITLE',
          severity: 'LOW',
          confidence: 'ADVISORY',
          category: 'CONTENT',
          affectedUrl: pageUrl,
          description: `Title tag is very short (${titleLen} characters).`,
          explanation: 'Short titles under 30 characters miss opportunities to target descriptive primary and secondary search queries.',
          impact: 'Suboptimal keyword relevance and missed organic traffic potential.',
          recommendation: 'Expand title to 30-60 characters with relevant brand or modifier keywords.',
          evidence: `Title: "${htmlData.title.trim()}" (${titleLen} characters)`,
          dedupKey: `${pageUrl}::SHORT_TITLE`,
          aiFixAvailable: true,
        });
      }
    }

    // 4. Meta Description checks (Multiple, Missing, Long, Short — distinguish initial vs rendered HTML & identical vs conflicting)
    if (htmlData.metaDescriptions && htmlData.metaDescriptions.length > 1) {
      const renderedDescCount = htmlData.metaDescriptions.length;
      const distinctDescs = new Set(htmlData.metaDescriptions.map((d) => d.trim().toLowerCase()).filter(Boolean));
      const hasConflictingDescs = distinctDescs.size > 1;
      const descScopeDescription =
        initialDescCount !== null
          ? initialDescCount <= 1
            ? `Initial HTML has ${initialDescCount} meta description; rendered HTML has ${renderedDescCount} meta description tags (${hasConflictingDescs ? 'conflicting' : 'identical'} duplicates added after JavaScript rendering).`
            : `Initial HTML has ${initialDescCount} meta descriptions; rendered HTML has ${renderedDescCount} meta description tags (${hasConflictingDescs ? 'conflicting' : 'identical'} values).`
          : `Initial HTML contains ${renderedDescCount} meta description tags (${hasConflictingDescs ? 'conflicting' : 'identical'} values).`;
      const descScopeEvidence =
        initialDescCount !== null
          ? `Initial HTML: ${initialDescCount} description(s) | Rendered HTML: ${renderedDescCount} descriptions | Distinct values: ${distinctDescs.size} (${htmlData.metaDescriptions.slice(0, 3).map((d) => `"${d.slice(0, 80)}"`).join(' | ')})`
          : `Initial HTML: ${renderedDescCount} description tags (${distinctDescs.size} distinct): ${htmlData.metaDescriptions.slice(0, 3).map((d) => `"${d.slice(0, 80)}"`).join(' | ')}`;
      issues.push({
        issueType: 'MULTIPLE_META_DESCRIPTIONS',
        severity: hasConflictingDescs ? 'HIGH' : 'MEDIUM',
        confidence: 'CONFIRMED',
        category: 'CONTENT',
        affectedUrl: pageUrl,
        description: descScopeDescription,
        explanation:
          'Multiple <meta name="description"> tags usually occur when a theme, SEO plugin, or SPA hydration layer adds a new tag without replacing the fallback tag.',
        impact: hasConflictingDescs
          ? 'Search engines may display an outdated fallback snippet or ignore conflicting descriptions.'
          : 'Redundant identical description tags indicate duplicate head rendering in the shared template.',
        recommendation: 'Deduplicate template and head-manager tags so every page outputs exactly one <meta name="description"> tag.',
        evidence: descScopeEvidence,
        dedupKey: `${pageUrl}::MULTIPLE_META_DESCRIPTIONS`,
        aiFixAvailable: false,
      });
    }

    if (eligibleForMetadataChecks && (!htmlData.metaDescription || htmlData.metaDescription.trim() === '')) {
      issues.push({
        issueType: 'MISSING_META_DESCRIPTION',
        severity: 'MEDIUM',
        confidence: 'LIKELY',
        category: 'CONTENT',
        affectedUrl: pageUrl,
        description: 'Page is missing a meta description tag.',
        explanation: 'A compelling meta description gives searchers a clear preview of page content in search results.',
        impact: 'Search engines will automatically extract arbitrary copy from the page body, which may not be conversion-focused.',
        recommendation: 'Add a concise meta description between 120 and 160 characters with targeted keywords and a clear call to action.',
        evidence: 'No <meta name="description"> tag found in parsed HTTP 200 document head.',
        dedupKey: `${pageUrl}::MISSING_META_DESCRIPTION`,
        aiFixAvailable: true,
      });
    } else if (eligibleForMetadataChecks && htmlData.metaDescription && htmlData.metaDescription.trim() !== '') {
      const descLen = htmlData.metaDescription.trim().length;
      if (descLen > 165) {
        issues.push({
          issueType: 'LONG_META_DESCRIPTION',
          severity: 'LOW',
          confidence: 'ADVISORY',
          category: 'CONTENT',
          affectedUrl: pageUrl,
          description: `Meta description is long (${descLen} characters, guideline is 120-160).`,
          explanation: 'Descriptions exceeding ~160 characters will be truncated in search results.',
          impact: 'Key messaging or calls to action may be cut off in snippets.',
          recommendation: 'Keep meta descriptions between 120 and 160 characters.',
          evidence: `Length: ${descLen} characters. Text: "${htmlData.metaDescription.trim()}"`,
          dedupKey: `${pageUrl}::LONG_META_DESCRIPTION`,
          aiFixAvailable: true,
        });
      } else if (descLen < 70) {
        issues.push({
          issueType: 'SHORT_META_DESCRIPTION',
          severity: 'LOW',
          confidence: 'ADVISORY',
          category: 'CONTENT',
          affectedUrl: pageUrl,
          description: `Meta description is short (${descLen} characters, guideline is 120-160).`,
          explanation: 'Very brief meta descriptions under 70 characters under-utilize search snippet space and are frequently rewritten by Google.',
          impact: 'Lower search snippet persuasiveness and missed organic click-through opportunities.',
          recommendation: 'Expand the meta description to 120-160 characters summarizing the page value and primary offering.',
          evidence: `Length: ${descLen} characters. Text: "${htmlData.metaDescription.trim()}"`,
          dedupKey: `${pageUrl}::SHORT_META_DESCRIPTION`,
          aiFixAvailable: true,
        });
      }
    }

    // 5. Canonical checks. Utility routes without noindex still get an advisory.
    if (!htmlData.canonicalUrl && is2xx && !explicitNoindex) {
      const nonPublicOrExcluded = utilityPage;
      issues.push({
        issueType: 'MISSING_CANONICAL',
        severity: nonPublicOrExcluded ? 'LOW' : 'HIGH',
        confidence: nonPublicOrExcluded ? 'ADVISORY' : 'CONFIRMED',
        category: 'TECHNICAL',
        affectedUrl: pageUrl,
        description: nonPublicOrExcluded
          ? 'Private, utility, or noindex route has no canonical tag (outside public SEO sitemap).'
          : 'Page does not specify a self-referencing or preferred canonical URL.',
        explanation: nonPublicOrExcluded
          ? 'Private app, login, checkout, or noindex routes are typically excluded from search, so a missing canonical is low priority.'
          : 'Canonical tags instruct search engines which URL version is authoritative when duplicate or parameterised URLs exist.',
        impact: nonPublicOrExcluded
          ? 'Minimal SEO impact as long as this route stays outside public search results.'
          : 'Without a canonical, tracking parameters, sorting filters, or HTTP/HTTPS variations can create duplicate content issues.',
        recommendation: nonPublicOrExcluded
          ? 'No urgent action needed if this route is intentionally private or non-indexed.'
          : 'Add a self-referencing <link rel="canonical" href="..." /> tag in the <head>.',
        evidence: 'No <link rel="canonical"> tag detected.',
        dedupKey: `${pageUrl}::MISSING_CANONICAL`,
        aiFixAvailable: !nonPublicOrExcluded,
      });
    } else if (htmlData.canonicalUrl) {
      const canonical = htmlData.canonicalUrl.trim();
      // Broken protocol
      if (canonical.startsWith('http://') && pageUrl.startsWith('https://')) {
        issues.push({
          issueType: 'BROKEN_CANONICAL',
          severity: 'HIGH',
          confidence: 'CONFIRMED',
          category: 'TECHNICAL',
          affectedUrl: pageUrl,
          description: `Canonical URL specifies insecure HTTP protocol (${canonical}) on an HTTPS page.`,
          explanation: 'A canonical pointing to HTTP causes indexation conflicts on secure sites.',
          impact: 'Search engines may downgrade the page or index the insecure version.',
          recommendation: 'Update canonical URL to use secure https:// protocol.',
          evidence: `Page: ${pageUrl} -> Canonical: ${canonical}`,
          dedupKey: `${pageUrl}::BROKEN_CANONICAL`,
          aiFixAvailable: true,
        });
      }

      // Canonical points to external unrelated domain
      try {
        const pageHost = new URL(pageUrl).hostname.replace(/^www\./, '');
        const canonicalHost = new URL(canonical).hostname.replace(/^www\./, '');
        if (pageHost !== canonicalHost) {
          issues.push({
            issueType: 'CANONICAL_CROSS_DOMAIN',
            severity: 'CRITICAL',
            confidence: 'CONFIRMED',
            category: 'TECHNICAL',
            affectedUrl: pageUrl,
            description: `Canonical points to an external domain (${canonicalHost}).`,
            explanation: 'Cross-domain canonicals transfer ranking signals and instruct search engines not to index this domain.',
            impact: 'This page may be completely dropped from search results in favor of the external destination.',
            recommendation: 'Verify whether this cross-domain canonical is intentional, or replace with a self-referencing canonical.',
            evidence: `Page host: ${pageHost} | Canonical host: ${canonicalHost}`,
            dedupKey: `${pageUrl}::CANONICAL_CROSS_DOMAIN`,
            aiFixAvailable: false,
          });
        }
      } catch {}
    }

    // 6. Heading 1 (H1) checks (primary parsed indexable pages only)
    if (eligibleForMetadataChecks && (!htmlData.h1 || htmlData.h1.length === 0)) {
      issues.push({
        issueType: 'MISSING_H1',
        severity: 'MEDIUM',
        confidence: 'LIKELY',
        category: 'CONTENT',
        affectedUrl: pageUrl,
        description: 'Page does not contain any H1 heading element.',
        explanation: 'An H1 heading introduces the primary subject of the page for human readers and search crawlers.',
        impact: 'Weakened topical relevance signals for primary keywords.',
        recommendation: 'Add a single H1 heading prominently at the top of the main content region.',
        evidence: '0 <h1> or role="heading" aria-level="1" elements found in parsed HTTP 200 DOM.',
        dedupKey: `${pageUrl}::MISSING_H1`,
        aiFixAvailable: true,
      });
    } else if (eligibleForMetadataChecks && htmlData.h1 && htmlData.h1.length > 1) {
      // HTML5 allows multiple H1s; classify as LOW or MEDIUM advisory
      issues.push({
        issueType: 'MULTIPLE_H1',
        severity: htmlData.h1.length > 3 ? 'MEDIUM' : 'LOW',
        confidence: 'ADVISORY',
        category: 'CONTENT',
        affectedUrl: pageUrl,
        description: `Page contains ${htmlData.h1.length} H1 headings. HTML5 allows this, but SEO best practice prefers a single primary H1.`,
        explanation: 'Multiple H1s can dilute the primary topical focus if used as generic section dividers.',
        impact: 'Minor dilution of heading hierarchy structure.',
        recommendation: 'Maintain a single primary H1 for the page title, and demote secondary section headings to H2 or H3.',
        evidence: JSON.stringify(htmlData.h1),
        dedupKey: `${pageUrl}::MULTIPLE_H1`,
        aiFixAvailable: true,
      });
    }
    } // end is2xx on-page content checks

    // 7. Soft 404: answered 200, but the page is a "not found" page. Google
    // drops these as errors, and nothing in the status code says so.
    const soft404 = detectSoft404({
      statusCode,
      title: htmlData.title,
      h1: htmlData.h1,
      wordCount: content.wordCount,
      bodyText: $('body').text(),
    });
    if (soft404) {
      issues.push({
        issueType: 'SOFT_404',
        severity: isHomePage ? 'CRITICAL' : 'HIGH',
        confidence: 'LIKELY',
        category: 'TECHNICAL',
        affectedUrl: pageUrl,
        description: 'Page answers 200 OK but shows a "page not found" message.',
        explanation:
          'The server says this page exists, while the page itself says it does not. Google calls this a soft 404 and ' +
          'treats it as an error, so it will not rank, and it wastes crawl budget that real pages need.',
        impact: 'The URL is dropped from search results, and any links pointing here lead visitors to a dead end.',
        recommendation:
          'If the page is gone, return a real 404 or 410, or redirect it to its closest replacement. If it should exist, restore its content.',
        evidence: soft404.signals.join(' | '),
        dedupKey: `${pageUrl}::SOFT_404`,
        aiFixAvailable: false,
      });
    }

    // THIN_CONTENT is evaluated after crawl completion using same-site template cohorts.


    // 9. Large Decoded HTML (> 150 KB) — measured separately from transfer size and loading speed (Case C)
    const htmlSizeKb = Buffer.byteLength(html || '', 'utf8') / 1024;
    if (htmlSizeKb > 150) {
      issues.push({
        issueType: 'LARGE_HTML',
        severity: htmlSizeKb > 300 ? 'MEDIUM' : 'LOW',
        confidence: 'CONFIRMED',
        category: 'PERFORMANCE',
        affectedUrl: pageUrl,
        description: `Decoded HTML document size is ${htmlSizeKb.toFixed(1)} KB (exceeds 150 KB Reigel document-weight heuristic; does not by itself prove slow page loading).`,
        explanation:
          'Large decoded HTML documents increase mobile DOM parsing work and memory usage, though compressed HTTP transfer size (gzip/brotli) and actual Core Web Vitals (LCP/TTFB) must be evaluated separately.',
        impact: 'Higher DOM parse work on low-powered devices; verify real load speed with TTFB and Core Web Vitals.',
        recommendation: 'Trim redundant inline SVG/JSON state payloads and keep document markup lean; validate real loading speed via Core Web Vitals.',
        evidence: `Decoded HTML size: ${htmlSizeKb.toFixed(1)} KB (measured separately from server TTFB and compressed wire transfer size)`,
        dedupKey: `${pageUrl}::LARGE_HTML`,
        aiFixAvailable: false,
      });
    }

    // 9b. Hreflang syntax validation
    if (Array.isArray((htmlData as any).hreflangs) && (htmlData as any).hreflangs.length > 0) {
      const invalidHreflangs = (htmlData as any).hreflangs.filter((hl: { lang: string; href: string }) => {
        const validCode = hl.lang === 'x-default' || /^[a-z]{2,3}(?:-[a-z]{4})?(?:-[a-z]{2}|\d{3})?$/i.test(hl.lang);
        const validAbsUrl = /^https?:\/\//i.test(hl.href);
        return !validCode || !validAbsUrl;
      });
      if (invalidHreflangs.length > 0) {
        issues.push({
          issueType: 'HREFLANG_INVALID',
          severity: 'MEDIUM',
          confidence: 'CONFIRMED',
          category: 'TECHNICAL',
          affectedUrl: pageUrl,
          description: `${invalidHreflangs.length} hreflang annotation(s) use an invalid language/region code or non-absolute URL.`,
          explanation: 'Google ignores hreflang annotations that do not follow BCP-47 language/region syntax or omit absolute HTTPS URLs.',
          impact: 'Localized pages may not serve to the intended language or regional audience.',
          recommendation: 'Use valid ISO 639-1 / ISO 3166-1 hreflang values (or x-default) with absolute canonical URLs.',
          evidence: invalidHreflangs.slice(0, 3).map((h: any) => `${h.lang} -> ${h.href}`).join(' | '),
          dedupKey: `${pageUrl}::HREFLANG_INVALID`,
          aiFixAvailable: false,
        });
      }
    }

    // 10. Missing Image Alt Text
    const missingAltImages = images.filter((i) => i.isMissingAlt);
    if (missingAltImages.length > 0) {
      issues.push({
        issueType: 'MISSING_ALT_TEXT',
        severity: 'MEDIUM',
        confidence: 'CONFIRMED',
        category: 'CONTENT',
        affectedUrl: pageUrl,
        description: `${missingAltImages.length} image(s) lack descriptive alt text attributes.`,
        explanation: 'Alt text is required for web accessibility (screen readers) and helps search engines understand image contents.',
        impact: 'Missed opportunities for Google Images rankings and potential ADA accessibility compliance issues.',
        recommendation: 'Add concise, descriptive alt attributes to informative images.',
        evidence: `${missingAltImages.length} image(s) missing alt text. Samples: ${missingAltImages.slice(0, 3).map((img) => img.imageUrl).join(', ')}`,
        dedupKey: `${pageUrl}::MISSING_ALT_TEXT`,
        aiFixAvailable: true,
      });
    }

    // 11. Broken Images (4xx/5xx)
    const brokenImages = images.filter((i) => i.isBroken);
    if (brokenImages.length > 0) {
      issues.push({
        issueType: 'BROKEN_IMAGE',
        severity: 'HIGH',
        confidence: 'CONFIRMED',
        category: 'TECHNICAL',
        affectedUrl: pageUrl,
        description: `${brokenImages.length} image(s) returned 4xx or 5xx HTTP errors.`,
        explanation: 'Broken image references cause visible layout glitches and broken user experiences.',
        impact: 'Harms user trust and wastes client bandwidth.',
        recommendation: 'Fix image source URLs or replace missing files on the media server.',
        evidence: brokenImages.slice(0, 3).map((img) => img.imageUrl).join(', '),
        dedupKey: `${pageUrl}::BROKEN_IMAGE`,
        aiFixAvailable: false,
      });
    }

    // 12. Status Code Errors
    if (statusCode >= 500) {
      issues.push({
        issueType: 'SERVER_ERROR_5XX',
        severity: 'CRITICAL',
        confidence: 'CONFIRMED',
        category: 'TECHNICAL',
        affectedUrl: pageUrl,
        description: `Page returned HTTP status code ${statusCode} (Server Error).`,
        explanation: '5xx status codes indicate backend failure, application crash, or gateway timeouts.',
        impact: 'Search engines will de-index the page if 5xx errors persist, and users cannot access content.',
        recommendation: 'Inspect web server and application logs to resolve internal server error.',
        evidence: `HTTP Status Code: ${statusCode}`,
        dedupKey: `${pageUrl}::SERVER_ERROR_5XX`,
        aiFixAvailable: false,
      });
    } else if (isBlockedOutcome(statusCode, false)) {
      issues.push({
        issueType: 'FETCH_BLOCKED_SUSPECTED',
        severity: 'HIGH',
        confidence: 'LIKELY',
        category: 'TECHNICAL',
        affectedUrl: pageUrl,
        description: `Reigel's crawler received HTTP ${statusCode} and could not fetch this URL (cause unconfirmed).`,
        explanation:
          'Observed: Reigel Crawler (not verified Googlebot) received an HTTP refusal/rate-limit response, so page content could not be inspected. ' +
          'Inferred (unconfirmed): possible causes include rate limiting, CDN/WAF bot rules, or origin access restrictions.',
        impact:
          'This does not prove the page is broken or blocked for real visitors or verified Googlebot, but on-page SEO checks for this URL are incomplete.',
        recommendation:
          'Check this URL in Google Search Console (URL Inspection and Crawl Stats) before changing any firewall or bot settings.',
        evidence: `HTTP Status Code: ${statusCode} | URL: ${pageUrl} | Crawler: Reigel Crawler (not verified Googlebot)`,
        dedupKey: `${pageUrl}::FETCH_BLOCKED_SUSPECTED`,
        aiFixAvailable: false,
      });
    } else if (statusCode >= 400) {
      const providerEmailProtectionUrl = /\/cdn-cgi\/l\/email-protection(?:\/|$)/i.test(
        new URL(pageUrl).pathname,
      );
      issues.push({
        issueType: 'BROKEN_LINK_4XX',
        severity: providerEmailProtectionUrl ? 'LOW' : isHomePage ? 'CRITICAL' : 'HIGH',
        confidence: providerEmailProtectionUrl ? 'ADVISORY' : 'CONFIRMED',
        category: 'TECHNICAL',
        affectedUrl: pageUrl,
        description: providerEmailProtectionUrl
          ? `The crawler received HTTP ${statusCode} for a provider-generated email-protection URL; browser behavior is unverified.`
          : `Page returned HTTP status code ${statusCode} (Client Error).`,
        explanation: providerEmailProtectionUrl
          ? 'This Cloudflare email-protection endpoint may behave differently for visitors than for an automated crawler. The referring page and visitor impact were not established.'
          : '4xx errors occur when a page has been deleted, moved without a redirect, or linked with an incorrect URL.',
        impact: providerEmailProtectionUrl
          ? 'Unknown until the original email link is checked in a normal browser.'
          : 'Dead ends for visitors and wasted search engine crawl budget.',
        recommendation: providerEmailProtectionUrl
          ? 'Test the original email link in a normal browser. Leave it unchanged if it works; if it fails, update the referring source link to a verified destination. Do not add a redirect based only on this crawler response.'
          : 'Restore missing content or establish a 301 permanent redirect to a relevant live page.',
        evidence: providerEmailProtectionUrl
          ? `Crawler HTTP Status Code: ${statusCode} | Provider-generated Cloudflare email-protection URL | Referring page: not recorded`
          : `HTTP Status Code: ${statusCode}`,
        dedupKey: `${pageUrl}::BROKEN_LINK_4XX`,
        aiFixAvailable: false,
      });
    }

    // 13. Redirect Chains and Loops
    if (redirectChain.length > 2) {
      const isLoop = new Set(redirectChain).size < redirectChain.length;
      if (isLoop) {
        issues.push({
          issueType: 'REDIRECT_LOOP',
          severity: 'CRITICAL',
          confidence: 'CONFIRMED',
          category: 'TECHNICAL',
          affectedUrl: pageUrl,
          description: `Infinite redirect loop detected: ${redirectChain.join(' -> ')}`,
          explanation: 'Browsers and search crawlers abort navigation when encountering cyclical redirects.',
          impact: 'Page is completely inaccessible to users and crawlers.',
          recommendation: 'Fix server redirect rules to point directly to the destination URL.',
          evidence: `Redirect sequence: ${redirectChain.join(' -> ')}`,
          dedupKey: `${pageUrl}::REDIRECT_LOOP`,
          aiFixAvailable: false,
        });
      } else {
        issues.push({
          issueType: 'REDIRECT_CHAIN',
          severity: redirectChain.length > 4 ? 'HIGH' : 'MEDIUM',
          confidence: 'CONFIRMED',
          category: 'TECHNICAL',
          affectedUrl: pageUrl,
          description: `Page involves a redirect chain of ${redirectChain.length - 1} hops.`,
          explanation: 'Each redirect hop adds latency, degrades Core Web Vitals, and risks loss of link equity.',
          impact: 'Slower page loads and inefficient crawl budget usage.',
          recommendation: 'Update internal links to target the final destination URL directly.',
          evidence: `Hops: ${redirectChain.join(' -> ')}`,
          dedupKey: `${pageUrl}::REDIRECT_CHAIN`,
          aiFixAvailable: true,
        });
      }
    }

    // 14. Robots Meta Directives
    if (htmlData.robotsMeta) {
      const tokens = new Set(
        htmlData.robotsMeta
          .toLowerCase()
          .split(/[,;\s]+/)
          .map((t) => t.trim())
          .filter(Boolean),
      );
      const hasNoindex = tokens.has('noindex') || tokens.has('none');
      const hasIndex = tokens.has('index');
      const hasNofollow = tokens.has('nofollow') || tokens.has('none');

      if (hasNoindex && is2xx) {
        const intentionalLikely = utilityPage || !inSitemap || (canonicalTargets.length === 1 && canonicalTargets[0] !== normalizeUrl(pageUrl));
        issues.push({
          issueType: 'NOINDEX_DETECTED',
          severity: isHomePage ? 'CRITICAL' : intentionalLikely ? 'LOW' : 'MEDIUM',
          confidence: isHomePage ? 'CONFIRMED' : 'ADVISORY',
          category: 'TECHNICAL',
          affectedUrl: pageUrl,
          description: utilityPage
            ? 'Private/utility route contains robots meta directive "noindex" (expected for app/account/checkout paths).'
            : intentionalLikely
              ? 'Page is marked "noindex" and is outside the sitemap (likely an intentional variant, draft, or non-public page).'
              : 'Page contains robots meta directive "noindex" — confirm whether this exclusion is intentional.',
          explanation: 'The noindex directive tells search engines not to show this URL in search results. This is often deliberate for near-duplicate variants, drafts, or private routes.',
          impact: utilityPage
            ? 'Prevents internal utility/app pages from competing with public catalog pages.'
            : 'Google will keep this URL out of search results while noindex is present.',
          recommendation: utilityPage
            ? 'No action required — private and app routes should stay excluded from public search.'
            : 'Keep noindex if this page is intentionally excluded (e.g. near-duplicate variant or draft awaiting confirmation). Remove noindex only if you want Google to index this exact URL.',
          evidence: `robots meta: "${htmlData.robotsMeta}"${inSitemap ? ' (URL is listed in sitemap)' : ' (URL is not in sitemap)'}`,
          dedupKey: `${pageUrl}::NOINDEX_DETECTED`,
          aiFixAvailable: false,
        });
      }

      if (hasNofollow && is2xx) {
        issues.push({
          issueType: 'NOFOLLOW_META_DETECTED',
          severity: isHomePage ? 'HIGH' : utilityPage ? 'LOW' : 'MEDIUM',
          confidence: utilityPage ? 'ADVISORY' : 'CONFIRMED',
          category: 'TECHNICAL',
          affectedUrl: pageUrl,
          description: `Page contains robots meta directive "nofollow".`,
          explanation: 'A page-level nofollow directive instructs search crawlers not to follow or pass link equity through any links on this page.',
          impact: 'Internal links from this page cannot transfer PageRank or help search engines discover linked pages.',
          recommendation: 'Remove the page-level nofollow directive unless you intentionally want crawlers to ignore all outgoing links on this page.',
          evidence: `robots meta: "${htmlData.robotsMeta}"`,
          dedupKey: `${pageUrl}::NOFOLLOW_META_DETECTED`,
          aiFixAvailable: true,
        });
      }

      if (hasIndex && hasNoindex) {
        issues.push({
          issueType: 'INCORRECT_ROBOTS',
          severity: 'HIGH',
          confidence: 'CONFIRMED',
          category: 'TECHNICAL',
          affectedUrl: pageUrl,
          description: `Conflicting robots meta directives detected: "${htmlData.robotsMeta}".`,
          explanation: 'When both index and noindex are present, search engines default to the most restrictive directive (noindex).',
          impact: 'Unintended de-indexing of public pages.',
          recommendation: 'Clean up robots meta tag to state unambiguous instructions (e.g., "index, follow").',
          evidence: `robots meta: "${htmlData.robotsMeta}"`,
          dedupKey: `${pageUrl}::INCORRECT_ROBOTS`,
          aiFixAvailable: true,
        });
      }
    }

    // 15. HTTPS & Mixed Content
    if (pageUrl.startsWith('http://')) {
      issues.push({
        issueType: 'HTTPS_ISSUE',
        severity: 'CRITICAL',
        confidence: 'CONFIRMED',
        category: 'TECHNICAL',
        affectedUrl: pageUrl,
        description: 'Page is served over unencrypted HTTP protocol.',
        explanation: 'HTTPS is a confirmed Google ranking factor and essential for web security and user privacy.',
        impact: 'Browsers display "Not Secure" warning badges, reducing conversions and organic rankings.',
        recommendation: 'Install SSL/TLS certificate and configure a site-wide 301 redirect to HTTPS.',
        evidence: `URL protocol: http://`,
        dedupKey: `${pageUrl}::HTTPS_ISSUE`,
        aiFixAvailable: false,
      });
    } else if (pageUrl.startsWith('https://')) {
      let mixedCount = 0;
      $('img[src^="http://"], script[src^="http://"], link[rel="stylesheet"][href^="http://"]').each(() => {
        mixedCount++;
      });
      if (mixedCount > 0) {
        issues.push({
          issueType: 'MIXED_CONTENT',
          severity: 'HIGH',
          confidence: 'CONFIRMED',
          category: 'TECHNICAL',
          affectedUrl: pageUrl,
          description: `HTTPS page loads ${mixedCount} insecure HTTP resource(s).`,
          explanation: 'Modern browsers block active mixed content (scripts/styles) and warn users about passive mixed content.',
          impact: 'Asset loading blocks and visual security warnings.',
          recommendation: 'Update resource URLs to use relative paths or https://.',
          evidence: `${mixedCount} HTTP asset(s) on HTTPS page.`,
          dedupKey: `${pageUrl}::MIXED_CONTENT`,
          aiFixAvailable: true,
        });
      }
    }

    // 16. URL Hygiene
    if (pageUrl.length > 120 || /[A-Z]/.test(pageUrl) || pageUrl.includes('_')) {
      issues.push({
        issueType: 'URL_STRUCTURE_ISSUE',
        severity: 'LOW',
        confidence: 'ADVISORY',
        category: 'TECHNICAL',
        affectedUrl: pageUrl,
        description: 'URL contains uppercase letters, underscores, or excessive length.',
        explanation: 'Google recommends using lowercase letters and hyphens rather than underscores in URL paths.',
        impact: 'Potential duplicate URL indexing if server is case-sensitive.',
        recommendation: 'Use lowercase URLs with hyphens as word delimiters.',
        evidence: `URL: ${pageUrl}`,
        dedupKey: `${pageUrl}::URL_STRUCTURE_ISSUE`,
        aiFixAvailable: false,
      });
    }

    // 17. XML Sitemap check
    if (!inSitemap && statusCode === 200 && !isHomePage && searchContent && (canonicalTargets.length === 0 || (canonicalTargets.length === 1 && canonicalTargets[0] === normalizeUrl(pageUrl)))) {
      issues.push({
        issueType: 'NOT_IN_SITEMAP',
        severity: 'LOW',
        confidence: 'ADVISORY',
        category: 'TECHNICAL',
        affectedUrl: pageUrl,
        description: 'Page is discoverable via internal links but missing from sitemap.xml.',
        explanation: 'XML sitemaps provide an authoritative inventory for search engines to schedule crawls.',
        impact: 'May take longer for new content or updates on this page to be indexed.',
        recommendation: 'Add this canonical URL to sitemap.xml.',
        evidence: 'URL not found in discovered XML sitemap.',
        dedupKey: `${pageUrl}::NOT_IN_SITEMAP`,
        aiFixAvailable: true,
      });
    }

    // 18. Structured Data / Schema Checks
    for (const schema of schemas) {
      if (schema.findings && schema.findings.length > 0) {
        for (const finding of schema.findings) {
          // Ratings are optional and cannot be invented to satisfy an audit.
          if (!finding.isRequired && ['aggregateRating', 'review'].includes(finding.property)) continue;
          issues.push({
            issueType: `SCHEMA_${schema.schemaType}_${finding.property.toUpperCase().replace(/[^A-Z0-9]/g, '_')}`,
            severity: finding.severity,
            confidence: finding.confidence,
            category: 'SCHEMA',
            affectedUrl: pageUrl,
            description: finding.message,
            explanation: finding.isRequired ? `A required property for the checked ${schema.schemaType} feature is missing or invalid.` : `An optional ${schema.schemaType} enhancement is available.`,
            impact: finding.isRequired
              ? 'May affect eligibility for the checked rich result feature.'
              : 'May limit enhanced rich snippet features in search results.',
            recommendation: finding.recommendation,
            evidence: `Schema: ${schema.schemaType} | Property: ${finding.property}`,
            dedupKey: `${pageUrl}::SCHEMA_${schema.schemaType}::${finding.property}`,
            aiFixAvailable: true,
          });
        }
      } else if (!schema.isValid) {
        issues.push({
          issueType: `SCHEMA_ERROR_${schema.schemaType}`,
          severity: 'HIGH',
          confidence: 'CONFIRMED',
          category: 'SCHEMA',
          affectedUrl: pageUrl,
          description: `Structured data validation error in ${schema.schemaType}: ${schema.errors.join('; ')}`,
          explanation: 'Invalid JSON-LD schema syntax or structure.',
          impact: 'Search engines ignore invalid structured data blocks.',
          recommendation: `Correct JSON-LD properties for ${schema.schemaType}.`,
          evidence: schema.errors.join('; '),
          dedupKey: `${pageUrl}::SCHEMA_ERROR_${schema.schemaType}`,
          aiFixAvailable: true,
        });
      }
    }

    const isDistinctIndexableCandidate = (otherUrl?: string | null): boolean => {
      if (!otherUrl) return false;
      try {
        const cur = new URL(pageUrl);
        const oth = new URL(otherUrl);
        // Never treat query-parameter variants of the same pathname (e.g. ?category=milk vs ?category=by-products
        // or ?plan=starter vs ?plan=agency) as duplicate SEO pages.
        if (cur.pathname.replace(/\/+$/, '') === oth.pathname.replace(/\/+$/, '')) return false;
        // Never compare against private/utility/auth routes.
        if (/\/(?:app|admin|dashboard|delivery|chatbot|api|login|register|sign-in|signup|account|cart|checkout|wallet)(?:\/|$)/i.test(oth.pathname)) {
          return false;
        }
        return true;
      } catch {
        return true;
      }
    };

    // 19. Duplicate Title check across crawl job (primary indexable public pages with distinct pathnames only)
    if (eligibleForMetadataChecks && htmlData.title) {
      const dupTitle = await this.prisma.page.findFirst({
        where: { crawlJobId, title: htmlData.title, statusCode: 200, blockedSuspected: false, NOT: { id: pageId } },
      });
      if (dupTitle && isDistinctIndexableCandidate(dupTitle.url)) {
        issues.push({
          issueType: 'DUPLICATE_TITLE',
          severity: 'HIGH',
          confidence: 'CONFIRMED',
          category: 'CONTENT',
          affectedUrl: pageUrl,
          description: `Title tag is identical to another page on this website (${dupTitle.url}).`,
          explanation: 'Unique title tags differentiate pages for search algorithms and prevent internal keyword cannibalization.',
          impact: 'Search engines struggle to decide which URL to rank, diluting search impressions.',
          recommendation: 'Rewrite title tag to uniquely reflect the distinct topic of this specific page.',
          evidence: `Duplicate title: "${htmlData.title}" shared with ${dupTitle.url}`,
          dedupKey: `${pageUrl}::DUPLICATE_TITLE`,
          aiFixAvailable: true,
        });
      }
    }

    // 20. Duplicate Meta Description check across crawl job (primary indexable public pages with distinct pathnames only)
    if (eligibleForMetadataChecks && htmlData.metaDescription) {
      const dupDesc = await this.prisma.page.findFirst({
        where: { crawlJobId, metaDescription: htmlData.metaDescription, statusCode: 200, blockedSuspected: false, NOT: { id: pageId } },
      });
      if (dupDesc && isDistinctIndexableCandidate(dupDesc.url)) {
        issues.push({
          issueType: 'DUPLICATE_META_DESCRIPTION',
          severity: 'MEDIUM',
          confidence: 'CONFIRMED',
          category: 'CONTENT',
          affectedUrl: pageUrl,
          description: `Meta description is identical to another page on this website (${dupDesc.url}).`,
          explanation: 'Unique meta descriptions help search engines and users distinguish between pages on your site in search results.',
          impact: 'Generic repeated snippets reduce click-through rates and make pages look redundant in SERPs.',
          recommendation: 'Write a unique 120-160 character meta description tailored specifically to this page.',
          evidence: `Duplicate description: "${htmlData.metaDescription.slice(0, 100)}" shared with ${dupDesc.url}`,
          dedupKey: `${pageUrl}::DUPLICATE_META_DESCRIPTION`,
          aiFixAvailable: true,
        });
      }
    }

    // Persist unique issues using stable deduplication keys
    const persistedIssues: PersistedIssue[] = [];
    const seenInBatch = new Set<string>();

    // The scope a fingerprint is unique within: the project normally, the
    // website for a competitor crawl, which has no project by design.
    const scope = fingerprintScope(projectId, websiteId);

    for (const issue of issues) {
      if (seenInBatch.has(issue.dedupKey)) continue;
      seenInBatch.add(issue.dedupKey);

      const fingerprint = fingerprintFor(scope, issue.issueType, issue.affectedUrl);
      const groupKey = issueGroupKey(scope, issue.issueType);

      try {
        const existing = await this.prisma.issue.findFirst({
          where: { crawlJobId, dedupKey: issue.dedupKey },
        });

        if (!existing) {
          await this.prisma.issue.create({
            data: {
              crawlJobId,
              projectId,
              fingerprint,
              groupKey,
              pageId,
              issueType: issue.issueType,
              severity: issue.severity,
              confidence: issue.confidence,
              category: issue.category,
              affectedUrl: issue.affectedUrl,
              description: issue.description,
              explanation: issue.explanation,
              impact: issue.impact,
              recommendation: issue.recommendation,
              evidence: issue.evidence,
              dedupKey: issue.dedupKey,
              status: 'OPEN',
              aiFixAvailable: issue.aiFixAvailable,
              // firstDetectedAt and lastSeenAt default to now(). Reconciliation
              // at the end of the crawl carries the real first-seen date
              // forward from the previous crawl for a fingerprint we have seen
              // before; doing it here would cost a lookup per finding.
            },
          });

          await this.prisma.crawlJob.update({
            where: { id: crawlJobId },
            data: { issuesFound: { increment: 1 } },
          });

          persistedIssues.push({ ...issue, fingerprint });
        }
      } catch (err) {
        this.logger.error(`Failed to persist issue ${issue.issueType} for ${pageUrl}`, err);
      }
    }

    return persistedIssues;
  }

  /**
   * Compares this crawl's fingerprints against the previous crawl's and closes
   * what is gone.
   *
   * Called once per crawl, after every page has been evaluated. This is the
   * step that turns a pile of per-crawl rows into a history: without it a
   * finding that was fixed simply stops appearing, which is indistinguishable
   * from a finding on a page the crawl failed to reach.
   *
   * The previous crawl is the last COMPLETED job for the same website before
   * this one. Comparing against an in-flight or failed crawl would read its
   * missing pages as fixes and mark half the site resolved.
   */
  async reconcileAgainstPreviousCrawl(
    projectId: string | null,
    currentCrawlJobId: string,
  ): Promise<{ resolved: number; regressed: number; carried: number }> {
    const current = await this.prisma.crawlJob.findUnique({
      where: { id: currentCrawlJobId },
      select: { id: true, websiteId: true, createdAt: true },
    });
    if (!current) return { resolved: 0, regressed: 0, carried: 0 };

    const previous = await this.prisma.crawlJob.findFirst({
      where: {
        websiteId: current.websiteId,
        status: 'COMPLETED',
        id: { not: currentCrawlJobId },
        createdAt: { lt: current.createdAt },
      },
      orderBy: { createdAt: 'desc' },
      select: { id: true },
    });

    // Nothing to compare against. A first crawl has no history to carry and
    // nothing it could have resolved.
    if (!previous) return { resolved: 0, regressed: 0, carried: 0 };

    // Scoped to the project as well as the crawl. A fingerprint already embeds
    // its scope, so rows from a different project could not collide anyway —
    // but a website that moved between projects would otherwise have its old
    // findings compared against its new ones, and the mismatch read as the
    // whole site being fixed at once.
    //
    // `fingerprint: { not: null }` excludes rows written before the backfill.
    // Treating them as one group would make every one of them look like the
    // same absent finding and mass-resolve live work.
    const [currentRows, previousRows] = await Promise.all([
      this.prisma.issue.findMany({
        where: { crawlJobId: currentCrawlJobId, projectId, fingerprint: { not: null } },
        select: { id: true, fingerprint: true },
      }),
      this.prisma.issue.findMany({
        where: { crawlJobId: previous.id, projectId, fingerprint: { not: null } },
        select: {
          fingerprint: true,
          affectedUrl: true,
          status: true,
          firstDetectedAt: true,
          regressionCount: true,
        },
      }),
    ]);

    // Determine which URLs were actually crawled cleanly in the current crawl so
    // an issue on a skipped/blocked URL is NEVER falsely marked RESOLVED!
    const currentCleanPages = this.prisma.page?.findMany
      ? await this.prisma.page
          .findMany({
            where: { crawlJobId: currentCrawlJobId, blockedSuspected: false, statusCode: { gte: 200, lt: 400 } },
            select: { url: true },
          })
          .catch(() => null)
      : null;
    const cleanlyCrawledUrlSet = Array.isArray(currentCleanPages)
      ? new Set(currentCleanPages.map((p: any) => normalizeUrl(p.url) || p.url))
      : null;

    // One entry per fingerprint. A fingerprint appears at most once per crawl
    // by construction, but a dedupKey collision in older data could break that
    // assumption, and the earliest first-seen date is the correct one to keep.
    const previousByFingerprint = new Map<
      string,
      { status: string; firstDetectedAt: Date; regressionCount: number; affectedUrl?: string | null }
    >();
    for (const row of previousRows) {
      const fp = row.fingerprint as string;
      const seen = previousByFingerprint.get(fp);
      if (!seen || row.firstDetectedAt < seen.firstDetectedAt) {
        previousByFingerprint.set(fp, {
          status: row.status as string,
          firstDetectedAt: row.firstDetectedAt,
          regressionCount: row.regressionCount,
          affectedUrl: (row as any).affectedUrl ?? null,
        });
      }
    }

    const currentFingerprints = new Set(
      currentRows.map((r) => r.fingerprint as string),
    );

    const now = new Date();
    let resolved = 0;
    let regressed = 0;
    let carried = 0;

    // Present in both crawls: carry the real first-seen date forward and note
    // that we saw it again. A finding that was resolved and is back is a
    // regression, which the client report must be able to tell from a new one.
    //
    // Grouped rather than updated row by row. The values written come from the
    // previous crawl, so findings first seen in the same crawl share them —
    // which collapses what would be one query per finding into a handful. On a
    // 10,000-page site the difference is thousands of round trips at the end
    // of every crawl against about as many as there have been crawls.
    const carryGroups = new Map<
      string,
      { ids: string[]; firstDetectedAt: Date; regressionCount: number; isRegression: boolean }
    >();

    for (const row of currentRows) {
      const fp = row.fingerprint as string;
      const before = previousByFingerprint.get(fp);
      if (!before) continue;

      const isRegression = before.status === 'RESOLVED';
      const regressionCount = before.regressionCount + (isRegression ? 1 : 0);
      const key = `${before.firstDetectedAt.toISOString()}::${regressionCount}::${isRegression}`;

      const group = carryGroups.get(key);
      if (group) {
        group.ids.push(row.id);
      } else {
        carryGroups.set(key, {
          ids: [row.id],
          firstDetectedAt: before.firstDetectedAt,
          regressionCount,
          isRegression,
        });
      }

      if (isRegression) regressed++;
      else carried++;
    }

    for (const group of carryGroups.values()) {
      await this.prisma.issue.updateMany({
        where: { id: { in: group.ids } },
        data: {
          firstDetectedAt: group.firstDetectedAt,
          lastSeenAt: now,
          regressionCount: group.regressionCount,
          ...(group.isRegression ? { status: 'OPEN', resolvedAt: null } : {}),
        },
      });
    }

    // In the previous crawl and not in this one: only mark RESOLVED when the
    // affected URL was actually re-crawled cleanly in the current run (never
    // mark an issue resolved simply because its URL was skipped or blocked).
    const goneFingerprints = [...previousByFingerprint.entries()]
      .filter(([fp, meta]) => {
        if (currentFingerprints.has(fp)) return false;
        if (!cleanlyCrawledUrlSet || cleanlyCrawledUrlSet.size === 0) return true;
        if (!meta.affectedUrl || !/^https?:\/\//i.test(meta.affectedUrl)) return true;
        const norm = normalizeUrl(meta.affectedUrl) || meta.affectedUrl;
        return cleanlyCrawledUrlSet.has(norm);
      })
      .map(([fp]) => fp);

    if (goneFingerprints.length > 0) {
      const res = await this.prisma.issue.updateMany({
        where: {
          crawlJobId: previous.id,
          projectId,
          fingerprint: { in: goneFingerprints },
          // Only OPEN findings resolve. IGNORED is a decision somebody made
          // about this finding, and overwriting it would erase that they chose
          // to leave it — a different thing from us confirming it is gone.
          status: 'OPEN',
        },
        data: { status: 'RESOLVED', resolvedAt: now },
      });
      resolved = res.count;
    }

    this.logger.log(
      `[JOB ${currentCrawlJobId}] Reconciled against ${previous.id}: ` +
        `${carried} carried, ${regressed} regressed, ${resolved} resolved.`,
    );

    return { resolved, regressed, carried };
  }

  /**
   * Detects repeated trailing brand/suffix segments in a `<title>` tag, such as
   * `"Office Interior Design | OS Interior | OS Interior"` or `"Home - Brand - Brand"`.
   */
  detectRepeatedBrandSuffix(title: string): string | null {
    const segments = title
      .split(/\s*(?:\||–|—|·|::|\s-\s)\s*/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 2);
    if (segments.length < 2) return null;

    // Check consecutive duplicate segments (most common layout + page-title doubling)
    for (let i = 1; i < segments.length; i++) {
      if (segments[i].toLowerCase() === segments[i - 1].toLowerCase()) {
        return segments[i];
      }
    }
    // Check if the final brand suffix also appears earlier in the segments
    const last = segments[segments.length - 1];
    if (segments.slice(0, -1).some((s) => s.toLowerCase() === last.toLowerCase())) {
      return last;
    }
    return null;
  }

  private isRootUrl(rawUrl: string): boolean {
    try {
      const parsed = new URL(rawUrl);
      return parsed.pathname === '/' || parsed.pathname === '';
    } catch {
      return false;
    }
  }

  /**
   * Identifies Shopify / e-commerce filter, sort, pagination, variant, and tracking
   * query URLs so missing-metadata and duplicate checks do not fire falsely on
   * non-primary parameter variants.
   */
  private isParameterizedVariantOrFilterUrl(rawUrl: string): boolean {
    try {
      const parsed = new URL(rawUrl);
      if (!parsed.search) return false;
      const nonPrimaryParams = new Set([
        'variant',
        'sort_by',
        'sort',
        'order',
        'orderby',
        'page',
        'p',
        'q',
        's',
        'search',
        'currency',
        'pr_prod_strat',
        'pr_rec_id',
        'pr_ref_pid',
        'pr_seq',
        'utm_source',
        'utm_medium',
        'utm_campaign',
        'utm_term',
        'utm_content',
        'fbclid',
        'gclid',
        'ref',
      ]);
      for (const key of parsed.searchParams.keys()) {
        const lower = key.toLowerCase();
        if (nonPrimaryParams.has(lower) || lower.startsWith('filter.') || lower.startsWith('utm_')) {
          return true;
        }
      }
      return false;
    } catch {
      return false;
    }
  }

  private getThinContentThreshold(pageType: string, pageUrl: string): number {
    const urlLower = pageUrl.toLowerCase();

    // Contact pages are naturally short
    if (pageType === 'CONTACT' || urlLower.includes('/contact') || urlLower.includes('/get-in-touch')) {
      return 30; // Do not classify contact pages with minimal copy as thin content
    }

    // Product detail pages
    if (pageType === 'PRODUCT' || urlLower.includes('/product/')) {
      return 100;
    }

    // Category / index pages
    if (pageType === 'CATEGORY' || urlLower.includes('/category/') || urlLower.includes('/collections/')) {
      return 150;
    }

    // Legal / Privacy / Terms
    if (pageType === 'LEGAL' || urlLower.includes('/privacy') || urlLower.includes('/terms')) {
      return 200;
    }

    // General informational / blog pages
    return 250;
  }
}
