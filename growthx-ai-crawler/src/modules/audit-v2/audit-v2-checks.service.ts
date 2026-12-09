import { Injectable } from '@nestjs/common';
import * as cheerio from 'cheerio';
import { AuditRulesConfigService } from './audit-rules-config.service';
import { AuditSeverityV2, EvidenceTier } from './audit-v2.types';
import { EvidenceRef } from './claim-verifier.util';

export interface AuditV2Finding {
  checkId: string;
  category: 'TECHNICAL' | 'CONTENT' | 'SCHEMA' | 'LINKS' | 'PERFORMANCE';
  severity: AuditSeverityV2;
  evidenceTier: EvidenceTier;
  url: string;
  title: string;
  explanation: string;
  evidenceRefs: EvidenceRef[];
}

export interface RenderedPageCheckInput {
  url: string;
  html: string;
  incomingAnchorsInRenderedDom: number;
  hasClickHandlerNavigation?: boolean;
}

export interface ApexWwwProbeInput {
  apexUrl: string;
  wwwUrl: string;
  apexStatusCode: number;
  wwwStatusCode: number;
  apexLocation?: string | null;
  wwwLocation?: string | null;
}

@Injectable()
export class AuditV2ChecksService {
  constructor(private readonly rulesConfig: AuditRulesConfigService) {}

  evaluatePageDomChecks(input: RenderedPageCheckInput): AuditV2Finding[] {
    const findings: AuditV2Finding[] = [];
    const $ = cheerio.load(input.html || '');

    // 1. Dead / empty / javascript: links in nav or footer
    const deadLinks: Array<{ text: string; href: string; zone: string }> = [];
    $('nav a, footer a').each((_, el) => {
      const href = ($(el).attr('href') ?? '').trim();
      const text = $(el).text().replace(/\s+/g, ' ').trim() || '(no text)';
      const lowerHref = href.toLowerCase();
      if (!href || href === '#' || lowerHref.startsWith('javascript:')) {
        const zone = $(el).closest('footer').length ? 'footer' : 'nav';
        deadLinks.push({ text, href: href || '(empty)', zone });
      }
    });
    if (deadLinks.length > 0) {
      const rule = this.rulesConfig.getCheckConfig('DEAD_FOOTER_OR_NAV_LINKS');
      findings.push({
        checkId: 'DEAD_FOOTER_OR_NAV_LINKS',
        category: 'LINKS',
        severity: rule?.default_severity ?? 'HIGH',
        evidenceTier: rule?.default_evidence_tier ?? 'OBSERVED',
        url: input.url,
        title: `${deadLinks.length} dead or placeholder link(s) in navigation/footer`,
        explanation: `Observed non-navigable href values (${deadLinks.map((d) => `${d.zone} "${d.text}" -> ${d.href}`).slice(0, 4).join('; ')}).`,
        evidenceRefs: deadLinks.slice(0, 5).map((d) => ({
          url: input.url,
          selectorOrField: `${d.zone} a`,
          observedValue: `text="${d.text}" href="${d.href}"`,
        })),
      });
    }

    // 2. Cards without <a> anchors (click handlers or static cards)
    const anchorlessCards: string[] = [];
    $('[onclick], [role="link"], .card, [data-href]').each((_, el) => {
      const tag = (el as any).tagName?.toLowerCase();
      if (tag === 'a') return;
      const hasDescendantAnchor = $(el).find('a[href]').length > 0;
      const hasInteractiveAttr = Boolean($(el).attr('onclick') || $(el).attr('data-href') || $(el).attr('role') === 'link');
      if (!hasDescendantAnchor && hasInteractiveAttr) {
        const label = $(el).text().replace(/\s+/g, ' ').trim().slice(0, 60) || 'card';
        anchorlessCards.push(label);
      }
    });
    if (anchorlessCards.length > 0) {
      const rule = this.rulesConfig.getCheckConfig('CARDS_WITHOUT_ANCHORS');
      findings.push({
        checkId: 'CARDS_WITHOUT_ANCHORS',
        category: 'LINKS',
        severity: rule?.default_severity ?? 'MEDIUM',
        evidenceTier: rule?.default_evidence_tier ?? 'INFERRED',
        url: input.url,
        title: `${anchorlessCards.length} clickable card(s) without <a href> links`,
        explanation: `Cards use click handlers or role="link" instead of standard <a href> elements, which may prevent crawlers from discovering target pages.`,
        evidenceRefs: anchorlessCards.slice(0, 5).map((label) => ({
          url: input.url,
          selectorOrField: 'card_without_anchor',
          observedValue: label,
        })),
      });
    }

    // 3. Logo / wordmark used as <h1>
    const h1Count = $('h1').length;
    const logoH1s = $('h1').filter((_, el) => {
      const $el = $(el);
      const hasImgOnly = $el.find('img, svg').length > 0 && $el.text().replace(/\s+/g, '').length === 0;
      const isBrandLogoClass = /logo|brand|wordmark/i.test($el.attr('class') || '');
      const insideHeaderLinkHome = $el.closest('header').length > 0 && $el.find('a[href="/"]').length > 0;
      return hasImgOnly || isBrandLogoClass || insideHeaderLinkHome;
    });
    if (logoH1s.length > 0 && logoH1s.length === h1Count) {
      const rule = this.rulesConfig.getCheckConfig('LOGO_AS_H1');
      findings.push({
        checkId: 'LOGO_AS_H1',
        category: 'CONTENT',
        severity: rule?.default_severity ?? 'LOW',
        evidenceTier: rule?.default_evidence_tier ?? 'OBSERVED',
        url: input.url,
        title: 'Site logo or wordmark is used as the only <h1> heading',
        explanation: 'The primary <h1> wraps the header logo instead of the page headline.',
        evidenceRefs: [{ url: input.url, selectorOrField: 'h1', observedValue: logoH1s.first().html()?.slice(0, 120) ?? 'logo-h1' }],
      });
    }

    // 4. Personal vs. company social profile links
    const personalSocial: string[] = [];
    $('a[href*="linkedin.com/in/"]').each((_, el) => {
      const href = $(el).attr('href');
      if (href) personalSocial.push(href);
    });
    if (personalSocial.length > 0) {
      const rule = this.rulesConfig.getCheckConfig('SOCIAL_PROFILE_TYPE');
      findings.push({
        checkId: 'SOCIAL_PROFILE_TYPE',
        category: 'LINKS',
        severity: rule?.default_severity ?? 'ADVISORY',
        evidenceTier: rule?.default_evidence_tier ?? 'ADVISORY',
        url: input.url,
        title: 'Personal LinkedIn profile linked instead of company page',
        explanation: `Consider linking a company LinkedIn page (/company/...) alongside or instead of a personal profile (${personalSocial[0]}).`,
        evidenceRefs: personalSocial.slice(0, 3).map((href) => ({
          url: input.url,
          selectorOrField: 'a[href*="linkedin.com/in/"]',
          observedValue: href,
        })),
      });
    }

    // 5. Rendered-DOM orphan check
    if (input.incomingAnchorsInRenderedDom === 0) {
      const rule = this.rulesConfig.getCheckConfig('ORPHAN_PAGE');
      findings.push({
        checkId: 'ORPHAN_PAGE',
        category: 'LINKS',
        severity: rule?.default_severity ?? 'HIGH',
        evidenceTier: rule?.default_evidence_tier ?? 'OBSERVED',
        url: input.url,
        title: 'Page has 0 incoming internal anchor links in the rendered DOM',
        explanation: input.hasClickHandlerNavigation
          ? 'No <a href> links point to this URL in the rendered DOM; this may be caused by cards/buttons using JavaScript click handlers instead of <a> anchors.'
          : 'No <a href> links point to this URL in the rendered DOM.',
        evidenceRefs: [{ url: input.url, selectorOrField: 'incoming_anchors_rendered_dom', observedValue: '0' }],
      });
    }

    return findings;
  }

  evaluateApexWwwRedirect(probe: ApexWwwProbeInput): AuditV2Finding | null {
    const both200 =
      probe.apexStatusCode === 200 &&
      probe.wwwStatusCode === 200 &&
      !probe.apexLocation &&
      !probe.wwwLocation;
    if (!both200) return null;

    const rule = this.rulesConfig.getCheckConfig('APEX_WWW_REDIRECT');
    return {
      checkId: 'APEX_WWW_REDIRECT',
      category: 'TECHNICAL',
      severity: rule?.default_severity ?? 'HIGH',
      evidenceTier: rule?.default_evidence_tier ?? 'OBSERVED',
      url: probe.apexUrl,
      title: 'Both apex and www hostnames return 200 OK without a 301 redirect',
      explanation: `${probe.apexUrl} and ${probe.wwwUrl} both serve HTTP 200 without redirecting one canonical host to the other.`,
      evidenceRefs: [
        { url: probe.apexUrl, selectorOrField: 'http_status', observedValue: `200 (no redirect to ${probe.wwwUrl})` },
        { url: probe.wwwUrl, selectorOrField: 'http_status', observedValue: '200' },
      ],
    };
  }
}
