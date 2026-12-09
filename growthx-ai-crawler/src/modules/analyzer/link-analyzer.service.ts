import { Injectable, Logger } from '@nestjs/common';
import * as cheerio from 'cheerio';
import { isInternalTargetUrl } from '../crawler/url/url-normalizer';

export type LinkPlacement =
  | 'navigation'
  | 'header'
  | 'footer'
  | 'breadcrumb'
  | 'sidebar'
  | 'card'
  | 'contextual';

export interface ExtractedLink {
  targetUrl: string;
  linkType: 'INTERNAL' | 'EXTERNAL';
  anchorText?: string;
  isNofollow: boolean;
  isBrokenAnchor: boolean;
  rawHref: string;
  /** Semantic DOM placement for graph weight & contextual linking intelligence. */
  linkPlacement: LinkPlacement;
  /** Compact DOM selector context (e.g. nav, header, footer, main, aside). */
  domLocation: string;
  isDeadHref?: boolean;
}

export interface JsOnlyNavigationControl {
  label: string;
  domLocation: string;
  attributeHint: string;
}

export interface LinkAnalysisResult {
  internalLinks: ExtractedLink[];
  externalLinks: ExtractedLink[];
  brokenAnchors: ExtractedLink[];
  nofollowLinks: ExtractedLink[];
  deadLinks: ExtractedLink[];
  jsOnlyControls: JsOnlyNavigationControl[];
  /** Distinct navigation anchor labels observed in header/nav (used to prevent recommending menus that already exist). */
  navigationLabels: string[];
  internalCount: number;
  externalCount: number;
  totalCount: number;
}

function classifyLinkPlacement($: cheerio.CheerioAPI, el: any): { linkPlacement: LinkPlacement; domLocation: string } {
  const $el = $(el);
  if (
    $el.closest('nav[aria-label*="breadcrumb" i], [class*="breadcrumb" i], [itemtype*="BreadcrumbList" i]').length > 0
  ) {
    return { linkPlacement: 'breadcrumb', domLocation: 'breadcrumb' };
  }
  if ($el.closest('footer, [role="contentinfo"], .footer, #footer').length > 0) {
    return { linkPlacement: 'footer', domLocation: 'footer' };
  }
  if ($el.closest('nav, [role="navigation"], .nav, .navbar, .menu').length > 0) {
    return { linkPlacement: 'navigation', domLocation: 'nav' };
  }
  if ($el.closest('header, [role="banner"], .header, #header').length > 0) {
    return { linkPlacement: 'header', domLocation: 'header' };
  }
  if ($el.closest('aside, [role="complementary"], .sidebar, #sidebar').length > 0) {
    return { linkPlacement: 'sidebar', domLocation: 'aside' };
  }
  if ($el.closest('[class*="card" i], [class*="product-item" i], [class*="grid-item" i]').length > 0) {
    return { linkPlacement: 'card', domLocation: 'card' };
  }
  const inMain = $el.closest('main, article, [role="main"]').length > 0;
  return { linkPlacement: 'contextual', domLocation: inMain ? 'main' : 'body' };
}

@Injectable()
export class LinkAnalyzerService {
  private readonly logger = new Logger(LinkAnalyzerService.name);

  /**
   * Analyzes all hyperlinks in HTML for internal/external classification (apex/www &
   * protocol aware), DOM placement, nofollow, broken same-page anchors, dead hrefs,
   * navigation labels, and JS-only clickable cards/controls lacking `<a href>`.
   */
  analyzeLinks($: cheerio.CheerioAPI, pageUrl: string): LinkAnalysisResult {
    let parsedPage: URL | null = null;
    try {
      parsedPage = new URL(pageUrl);
    } catch {
      parsedPage = null;
    }

    const validAnchorIds = new Set<string>();
    $('[id], [name]').each((_, el) => {
      const id = $(el).attr('id') || $(el).attr('name');
      if (id) validAnchorIds.add(id.trim());
    });

    const internalLinks: ExtractedLink[] = [];
    const externalLinks: ExtractedLink[] = [];
    const brokenAnchors: ExtractedLink[] = [];
    const nofollowLinks: ExtractedLink[] = [];
    const deadLinks: ExtractedLink[] = [];
    const navLabelSet = new Set<string>();

    $('a').each((_, el) => {
      const rawHref = ($(el).attr('href') ?? '').trim();
      const anchorText =
        $(el).text().replace(/\s+/g, ' ').trim() ||
        ($(el).attr('aria-label') || $(el).attr('title') || '').replace(/\s+/g, ' ').trim() ||
        undefined;
      const { linkPlacement, domLocation } = classifyLinkPlacement($, el);

      if ((linkPlacement === 'navigation' || linkPlacement === 'header') && anchorText) {
        navLabelSet.add(anchorText);
      }

      if (!rawHref || rawHref === '#' || /^javascript:/i.test(rawHref)) {
        if (linkPlacement === 'navigation' || linkPlacement === 'footer' || linkPlacement === 'header') {
          deadLinks.push({
            targetUrl: pageUrl,
            linkType: 'INTERNAL',
            anchorText,
            isNofollow: false,
            isBrokenAnchor: false,
            rawHref: rawHref || '(empty)',
            linkPlacement,
            domLocation,
            isDeadHref: true,
          });
        }
        return;
      }

      if (/^(?:mailto:|tel:|sms:|data:)/i.test(rawHref)) {
        return;
      }

      // Same-page fragment anchor (e.g., #section-1)
      if (rawHref.startsWith('#')) {
        const targetId = rawHref.substring(1);
        const isBrokenAnchor = targetId.length > 0 && !validAnchorIds.has(targetId);
        if (isBrokenAnchor) {
          brokenAnchors.push({
            targetUrl: pageUrl + rawHref,
            linkType: 'INTERNAL',
            anchorText,
            isNofollow: false,
            isBrokenAnchor: true,
            rawHref,
            linkPlacement,
            domLocation,
          });
        }
        return;
      }

      try {
        const resolved = new URL(rawHref, pageUrl);
        if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') return;

        // Apex/www and protocol-consistent internal link check so links between
        // https://example.com and https://www.example.com are never dropped as external!
        const isInternal = parsedPage ? isInternalTargetUrl(resolved.toString(), pageUrl) : false;
        const rel = ($(el).attr('rel') || '').toLowerCase();
        const isNofollow = /\b(?:nofollow|ugc|sponsored)\b/.test(rel);

        let isBrokenAnchor = false;
        if (isInternal && resolved.hash && parsedPage && resolved.pathname === parsedPage.pathname) {
          const targetId = resolved.hash.substring(1);
          if (targetId.length > 0 && !validAnchorIds.has(targetId)) {
            isBrokenAnchor = true;
          }
        }

        const cleanTarget = new URL(resolved.toString());
        cleanTarget.hash = '';

        const linkObj: ExtractedLink = {
          targetUrl: cleanTarget.toString(),
          linkType: isInternal ? 'INTERNAL' : 'EXTERNAL',
          anchorText,
          isNofollow,
          isBrokenAnchor,
          rawHref,
          linkPlacement,
          domLocation,
        };

        if (isInternal) internalLinks.push(linkObj);
        else externalLinks.push(linkObj);

        if (isNofollow) nofollowLinks.push(linkObj);
        if (isBrokenAnchor) brokenAnchors.push(linkObj);
      } catch {
        // Ignore malformed URIs
      }
    });

    // Detect JS-only clickable cards / navigation controls that lack crawlable <a href>
    const jsOnlyControls: JsOnlyNavigationControl[] = [];
    const seenControlLabels = new Set<string>();
    $('[onclick], [role="link"], [data-href], [data-url], [class*="product-card" i], [class*="card" i]').each((_, el) => {
      const tag = ((el as any).tagName || '').toLowerCase();
      if (tag === 'a') return;
      if ($(el).find('a[href]').length > 0 || $(el).closest('a[href]').length > 0) return;

      const hasInteractiveHint = Boolean(
        $(el).attr('onclick') ||
          $(el).attr('data-href') ||
          $(el).attr('data-url') ||
          $(el).attr('role') === 'link' ||
          (/cursor-pointer|clickable/i.test($(el).attr('class') || '') && $(el).find('h2, h3, h4, img').length > 0),
      );
      if (!hasInteractiveHint) return;

      const label = $(el).text().replace(/\s+/g, ' ').trim().slice(0, 80);
      if (!label || seenControlLabels.has(label)) return;
      seenControlLabels.add(label);
      const { domLocation } = classifyLinkPlacement($, el);
      const hint = $(el).attr('onclick')
        ? 'onclick'
        : $(el).attr('data-href')
          ? 'data-href'
          : $(el).attr('role') === 'link'
            ? 'role="link"'
            : 'clickable-card-without-anchor';
      jsOnlyControls.push({ label, domLocation, attributeHint: hint });
    });

    return {
      internalLinks,
      externalLinks,
      brokenAnchors,
      nofollowLinks,
      deadLinks,
      jsOnlyControls: jsOnlyControls.slice(0, 50),
      navigationLabels: Array.from(navLabelSet),
      internalCount: internalLinks.length,
      externalCount: externalLinks.length,
      totalCount: internalLinks.length + externalLinks.length,
    };
  }
}
