import { Injectable, Logger } from '@nestjs/common';
import * as cheerio from 'cheerio';
import { extractHttpHeaderCanonical } from '../crawler/canonical-parameter.util';
import { isLoadingPlaceholderText } from '../crawler/fetch/render-readiness';

export interface HreflangEntry {
  hreflang: string;
  href: string;
  resolvedHref: string;
}

export interface MalformedJsonLdBlock {
  rawSnippet: string;
  error: string;
}

export interface ExtractedMicrodataEntity {
  itemType: string;
  properties: Record<string, string[]>;
}

export interface ExtractedRdfaEntity {
  vocab?: string;
  typeOf: string;
  properties: Record<string, string[]>;
}

export interface ExtractedHtmlData {
  title?: string;
  /** Every `<title>` element found in the document, in DOM order (used to detect duplicate tags). */
  titles?: string[];
  metaDescription?: string;
  /** Every `<meta name="description">` element found in the document, in DOM order. */
  metaDescriptions?: string[];
  canonicalUrl?: string;
  canonicalUrls?: string[];
  /** Canonical extracted from HTTP `Link: <...>; rel="canonical"` header if present. */
  httpHeaderCanonical?: string | null;
  robotsMeta?: string;
  /** Real content H1 headings (excluding temporary loading-animation placeholder H1s). */
  h1: string[];
  /** Temporary loading-screen H1s (e.g. "Loading...") classified separately from real H1s. */
  loadingH1s?: string[];
  h2: string[];
  h3: string[];
  h4?: string[];
  h5?: string[];
  h6?: string[];
  openGraph: Record<string, string>;
  twitterCards: Record<string, string>;
  jsonLd: any[];
  /** Malformed JSON-LD blocks preserved for validation rather than silently dropped. */
  malformedJsonLd?: MalformedJsonLdBlock[];
  microdataTypes: string[];
  microdataEntities?: ExtractedMicrodataEntity[];
  rdfaEntities?: ExtractedRdfaEntity[];
  hreflangs?: HreflangEntry[];
  language?: string;
  charset?: string;
  viewport?: string;
  metaKeywords?: string;
  rawStructuredDataCount: number;
  /** True when valid HTML markup was present and parsed; false for empty/non-HTML responses. */
  htmlParsedOk?: boolean;
  /** Reason metadata extraction was skipped or incomplete when htmlParsedOk is false. */
  parseFailureReason?: string;
}

function safeResolveUrl(baseUrl: string, href: string): string {
  try {
    return new URL(href, baseUrl).toString();
  } catch {
    return href;
  }
}

@Injectable()
export class HtmlExtractorService {
  private readonly logger = new Logger(HtmlExtractorService.name);

  /**
   * Parses raw or rendered HTML and extracts technical SEO metadata, H1–H6 headings
   * (separating temporary loading-screen H1s), canonicals (HTML + HTTP Link header),
   * hreflang annotations, OpenGraph/Twitter tags, JSON-LD (including malformed blocks),
   * Microdata properties, and RDFa entities.
   */
  extract(
    $: cheerio.CheerioAPI,
    pageUrl: string,
    responseHeaders?: Record<string, string | undefined>,
  ): ExtractedHtmlData {
    // 1. Language & Charset
    const language = $('html').attr('lang')?.trim() || $('html').attr('xml:lang')?.trim();
    const charset =
      $('meta[charset]').attr('charset') ||
      $('meta[http-equiv="Content-Type" i]').attr('content')?.match(/charset=([^\s;]+)/i)?.[1];

    // 2. Title & Meta (never mask a missing <title> with og:title)
    const titles = $('title')
      .map((_, el) => $(el).text().replace(/\s+/g, ' ').trim())
      .get()
      .filter(Boolean);
    const title = titles.length > 0 ? titles[titles.length - 1] : undefined;

    const metaDescriptions = $('meta[name="description" i]')
      .map((_, el) => ($(el).attr('content') ?? '').trim())
      .get()
      .filter(Boolean);
    const metaDescription = metaDescriptions.length > 0 ? metaDescriptions[metaDescriptions.length - 1] : undefined;
    const metaKeywords = $('meta[name="keywords" i]').attr('content')?.trim();
    const viewport = $('meta[name="viewport" i]').attr('content')?.trim();

    // Combine all <meta name="robots"> and <meta name="googlebot"> directives in document order
    const robotsDirectives: string[] = [];
    const seenDirectives = new Set<string>();
    $('meta[name="robots" i], meta[name="googlebot" i]').each((_, el) => {
      const content = $(el).attr('content')?.trim();
      if (!content) return;
      for (const part of content.split(/[,;\s]+/)) {
        const cleaned = part.trim();
        if (!cleaned) continue;
        const key = cleaned.toLowerCase();
        if (!seenDirectives.has(key)) {
          seenDirectives.add(key);
          robotsDirectives.push(cleaned);
        }
      }
    });
    const robotsMeta = robotsDirectives.length > 0 ? robotsDirectives.join(', ') : undefined;

    // 3. Canonicals (HTML + HTTP Link header)
    const allCanonicalHrefs = $('link[rel="canonical" i]')
      .map((_, el) => $(el).attr('href')?.trim())
      .get()
      .filter(Boolean);
    const httpHeaderCanonical = extractHttpHeaderCanonical(responseHeaders, pageUrl);
    const canonicalUrls = [
      ...new Set([
        ...allCanonicalHrefs.map((href) => safeResolveUrl(pageUrl, href)),
        ...(httpHeaderCanonical ? [httpHeaderCanonical] : []),
      ]),
    ];
    const canonicalUrl = canonicalUrls.length > 0 ? canonicalUrls[canonicalUrls.length - 1] : undefined;

    // 4. Hreflang alternates
    const hreflangs: HreflangEntry[] = [];
    $('link[rel="alternate" i][hreflang]').each((_, el) => {
      const hreflang = ($(el).attr('hreflang') || '').trim();
      const href = ($(el).attr('href') || '').trim();
      if (hreflang && href) {
        hreflangs.push({
          hreflang,
          href,
          resolvedHref: safeResolveUrl(pageUrl, href),
        });
      }
    });

    // 5. Headings (H1–H6), separating temporary loading-animation H1s from real headings
    const extractHeadingLabel = (el: any): string => {
      const $el = $(el);
      const text = $el.text().replace(/\s+/g, ' ').trim();
      if (text) return text;
      const aria = ($el.attr('aria-label') || $el.attr('title') || '').replace(/\s+/g, ' ').trim();
      if (aria) return aria;
      const imgAlt = $el
        .find('img[alt], svg[aria-label]')
        .map((_, child) => ($(child).attr('alt') || $(child).attr('aria-label') || '').replace(/\s+/g, ' ').trim())
        .get()
        .find(Boolean);
      return imgAlt || '';
    };

    const isInsideLoadingContainer = (el: any): boolean => {
      const $el = $(el);
      return (
        $el.closest('[aria-busy="true"], [data-loading="true"], .loader, .preloader, .loading, .loading-screen, .spinner, .skeleton').length > 0
      );
    };

    const rawNativeH1Els = $('h1').toArray();
    const realH1: string[] = [];
    const loadingH1s: string[] = [];
    for (const el of rawNativeH1Els) {
      const label = extractHeadingLabel(el);
      if (!label) continue;
      if (isLoadingPlaceholderText(label) || isInsideLoadingContainer(el)) {
        loadingH1s.push(label);
      } else {
        realH1.push(label);
      }
    }

    const ariaH1 =
      realH1.length === 0
        ? $('[role="heading"][aria-level="1"]')
            .map((_, el) => extractHeadingLabel(el))
            .get()
            .filter((t) => Boolean(t) && !isLoadingPlaceholderText(t))
        : [];
    const h1 = realH1.length > 0 ? realH1 : ariaH1;
    const h2 = $('h2').map((_, el) => extractHeadingLabel(el)).get().filter(Boolean);
    const h3 = $('h3').map((_, el) => extractHeadingLabel(el)).get().filter(Boolean);
    const h4 = $('h4').map((_, el) => extractHeadingLabel(el)).get().filter(Boolean);
    const h5 = $('h5').map((_, el) => extractHeadingLabel(el)).get().filter(Boolean);
    const h6 = $('h6').map((_, el) => extractHeadingLabel(el)).get().filter(Boolean);

    // 6. OpenGraph & Twitter Cards
    const openGraph: Record<string, string> = {};
    $('meta[property^="og:" i]').each((_, el) => {
      const prop = $(el).attr('property')?.toLowerCase();
      const content = $(el).attr('content')?.trim();
      if (prop && content) openGraph[prop] = content;
    });

    const twitterCards: Record<string, string> = {};
    $('meta[name^="twitter:" i]').each((_, el) => {
      const name = $(el).attr('name')?.toLowerCase();
      const content = $(el).attr('content')?.trim();
      if (name && content) twitterCards[name] = content;
    });

    // 7. Structured Data — JSON-LD (preserve malformed blocks for validation)
    const jsonLd: any[] = [];
    const malformedJsonLd: MalformedJsonLdBlock[] = [];
    $('script[type="application/ld+json" i]').each((_, el) => {
      const raw = ($(el).html() || '').trim();
      if (!raw) return;
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          jsonLd.push(...parsed);
        } else {
          jsonLd.push(parsed);
        }
      } catch (err) {
        malformedJsonLd.push({
          rawSnippet: raw.slice(0, 300),
          error: (err as Error).message,
        });
        // Also pass raw malformed string so SchemaValidatorService flags INVALID_JSON_LD
        jsonLd.push(raw);
      }
    });

    // 8. Structured Data — Microdata (extract both itemtype AND itemprop properties)
    const microdataTypes: string[] = [];
    const microdataEntities: ExtractedMicrodataEntity[] = [];
    $('[itemscope][itemtype]').each((_, scopeEl) => {
      const itemType = $(scopeEl).attr('itemtype')?.trim();
      if (!itemType) return;
      microdataTypes.push(itemType);
      const properties: Record<string, string[]> = {};
      $(scopeEl)
        .find('[itemprop]')
        .each((__, propEl) => {
          // Only attach properties owned directly by this itemscope (not nested child itemscopes)
          const closestScope = $(propEl).parent().closest('[itemscope]')[0];
          if (closestScope && closestScope !== scopeEl) return;
          const propNames = ($(propEl).attr('itemprop') || '')
            .split(/\s+/)
            .map((s) => s.trim())
            .filter(Boolean);
          const val = (
            $(propEl).attr('content') ||
            $(propEl).attr('href') ||
            $(propEl).attr('src') ||
            $(propEl).attr('datetime') ||
            $(propEl).text() ||
            ''
          )
            .replace(/\s+/g, ' ')
            .trim();
          if (!val) return;
          for (const name of propNames) {
            if (!properties[name]) properties[name] = [];
            properties[name].push(val);
          }
        });
      microdataEntities.push({ itemType, properties });
    });

    // 9. Structured Data — RDFa (`typeof` + `property`)
    const rdfaEntities: ExtractedRdfaEntity[] = [];
    $('[typeof]').each((_, el) => {
      const typeOf = ($(el).attr('typeof') || '').trim();
      if (!typeOf) return;
      const vocab = ($(el).attr('vocab') || $(el).closest('[vocab]').attr('vocab') || '').trim() || undefined;
      const properties: Record<string, string[]> = {};
      $(el)
        .find('[property]')
        .each((__, propEl) => {
          const closestType = $(propEl).parent().closest('[typeof]')[0];
          if (closestType && closestType !== el) return;
          const propName = ($(propEl).attr('property') || '').trim();
          const val = (
            $(propEl).attr('content') ||
            $(propEl).attr('href') ||
            $(propEl).attr('src') ||
            $(propEl).attr('resource') ||
            $(propEl).text() ||
            ''
          )
            .replace(/\s+/g, ' ')
            .trim();
          if (!propName || !val) return;
          if (!properties[propName]) properties[propName] = [];
          properties[propName].push(val);
        });
      rdfaEntities.push({ vocab, typeOf, properties });
    });

    const rootHtml = $.html() || '';
    const htmlParsedOk =
      rootHtml.trim().length > 0 &&
      ($('head, body, title, meta, h1, main, article, section, div, p, a').length > 0 || /<html\b/i.test(rootHtml));

    const rootHtml = $.html() || '';
    const htmlParsedOk =
      rootHtml.trim().length > 0 &&
      ($('head, body, title, meta, h1, main, article, section, div, p, a').length > 0 || /<html\b/i.test(rootHtml));

    return {
      title,
      titles,
      metaDescription,
      metaDescriptions,
      canonicalUrl,
      canonicalUrls,
      httpHeaderCanonical,
      robotsMeta,
      h1,
      loadingH1s,
      h2,
      h3,
      h4,
      h5,
      h6,
      openGraph,
      twitterCards,
      jsonLd,
      malformedJsonLd,
      microdataTypes,
      microdataEntities,
      rdfaEntities,
      hreflangs,
      language,
      charset,
      viewport,
      metaKeywords,
      rawStructuredDataCount: jsonLd.length + microdataTypes.length + rdfaEntities.length,
      htmlParsedOk,
      parseFailureReason: htmlParsedOk ? undefined : 'Response body contained no parseable HTML document structure.',
    };
  }
}
