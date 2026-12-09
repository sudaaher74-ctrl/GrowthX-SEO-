import { Injectable, Logger } from '@nestjs/common';
import * as cheerio from 'cheerio';
import * as crypto from 'crypto';
import type { PageIntent } from '../crawler/page-type';

export interface StructuredContentSignals {
  language: string;
  tablesCount: number;
  hasSpecifications: boolean;
  hasMoqOrLeadTime: boolean;
  hasCertifications: boolean;
  hasInquiryCta: boolean;
  hasFaqSection: boolean;
  hasProjectDetails: boolean;
  hasCaseStudyLinks: boolean;
  hasServiceAreas: boolean;
  hasCustomerProof: boolean;
  imageCaptionCount: number;
}

export interface PurposeContentEvaluation {
  pageIntent: PageIntent;
  verdict: 'STRONG' | 'ADEQUATE' | 'OPPORTUNITY' | 'NOT_APPLICABLE';
  presentSignals: string[];
  missingInformation: string[];
  guidanceNote: string;
}

export interface ContentMetrics {
  wordCount: number;
  readingTimeMin: number;
  contentHash: string;
  simHash: string;
  headingStructureErrors: string[];
  imageCount: number;
  internalLinkDensity: number; // Links per 100 words
  externalLinkDensity: number;
  extractionMethod: 'semantic_region' | 'body_cleaned';
  mainContentSelector: string;
  boilerplatePercentage: number;
  rawWordCount?: number;
  structuredSignals?: StructuredContentSignals;
}

@Injectable()
export class ContentAnalyzerService {
  private readonly logger = new Logger(ContentAnalyzerService.name);

  /**
   * Language-aware word tokenization using `Intl.Segmenter` when available so
   * CJK, Thai, Devanagari, Arabic, and Latin scripts are counted accurately
   * without inflating or collapsing word counts.
   */
  segmentWords(text: string, locale = 'en'): string[] {
    const cleaned = (text || '').replace(/\s+/g, ' ').trim();
    if (!cleaned) return [];

    // Use Intl.Segmenter for non-Latin scripts or when whitespace alone under-segments
    const hasNonWhitespaceScript = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af\u0e00-\u0e7f]/.test(cleaned);
    if (hasNonWhitespaceScript && typeof (Intl as any)?.Segmenter === 'function') {
      try {
        const segmenter = new (Intl as any).Segmenter(locale || 'en', { granularity: 'word' });
        const words: string[] = [];
        for (const seg of segmenter.segment(cleaned)) {
          if (seg.isWordLike && seg.segment.trim()) {
            words.push(seg.segment.trim());
          }
        }
        return words;
      } catch {
        // Fall through to whitespace split
      }
    }

    return cleaned.split(' ').filter((w) => w.length > 0);
  }

  /**
   * Extracts clean text from a Cheerio selection while inserting spaces at
   * block-element boundaries so adjacent tags (`<h1>Title</h1><p>Body</p>`)
   * never glue words together (`TitleBody`).
   */
  private extractSpacedText($: cheerio.CheerioAPI, root: cheerio.Cheerio<any>): string {
    const clone = root.clone();
    clone.find('br, p, div, li, h1, h2, h3, h4, h5, h6, td, th, section, article, figcaption').after(' ');
    return clone.text().replace(/\s+/g, ' ').trim();
  }

  /**
   * Evaluates textual content quality, word count, reading time, heading hierarchy,
   * boilerplate ratio, structured content signals, and hash fingerprints.
   */
  analyzeContent(
    html: string,
    h1: string[],
    h2: string[],
    h3: string[],
    imageCount: number,
    internalLinkCount: number,
    externalLinkCount: number,
  ): ContentMetrics {
    const $ = cheerio.load(html || '');
    const pageLang = ($('html').attr('lang') || 'en').trim() || 'en';

    // 1. Remove executable/non-textual tags BEFORE measuring raw visible body text
    // so inline JS bundles and CSS never inflate rawWordCount or boilerplate %.
    $('script, style, noscript, template, svg, canvas, iframe, audio, video').remove();

    const rawBodyText = this.extractSpacedText($, $('body'));
    const rawWords = this.segmentWords(rawBodyText, pageLang);
    const rawWordCount = rawWords.length;

    // 2. Capture page-wide signals before removing boilerplate chrome (e.g., inquiry CTA / case-study links)
    const fullLower = rawBodyText.toLowerCase();
    const hasCaseStudyLinks =
      $('a[href*="case-stud" i], a[href*="project" i], a[href*="portfolio" i]').length > 0;
    const hasInquiryCta =
      /\b(request a? ?quote|get a? ?quote|enquire|inquire|contact us|book consultation|talk to|rfq)\b/i.test(fullLower) ||
      $('form').length > 0;

    // 3. Strip structural boilerplate: nav, header, footer, cookie notices, loading screens,
    // hidden elements, modals, and repeated UI overlays
    $('nav, header, .nav, .navbar, .menu, .header, [role="navigation"]').remove();
    $('footer, .footer, [role="contentinfo"]').remove();
    $('aside, [role="complementary"]').remove();
    $('.cookie, #cookie, [class*="cookie" i], [id*="cookie" i], [class*="consent" i], [id*="consent" i]').remove();
    $('[class*="skeleton" i], [class*="spinner" i], [class*="preloader" i], [class*="loading-screen" i], [aria-busy="true"]').remove();
    $('[hidden], [aria-hidden="true"], [style*="display:none"], [style*="display: none"], [style*="visibility:hidden"], [style*="visibility: hidden"]').remove();
    $('.modal, .dialog, .popup, [role="dialog"], [role="alertdialog"]').remove();

    // 4. Extract from dedicated semantic content containers
    const contentSelectors = [
      'main',
      'article',
      '[role="main"]',
      '#content',
      '#main-content',
      '.content',
      '.main-content',
      '.post-content',
      '.page-content',
    ];

    let cleanText = '';
    let extractionMethod: 'semantic_region' | 'body_cleaned' = 'body_cleaned';
    let mainContentSelector = 'body';
    let mainEl: cheerio.Cheerio<any> = $('body');

    for (const selector of contentSelectors) {
      const el = $(selector);
      if (el.length > 0) {
        const text = this.extractSpacedText($, el);
        const words = this.segmentWords(text, pageLang);
        if (words.length >= 10) {
          cleanText = text;
          extractionMethod = 'semantic_region';
          mainContentSelector = selector;
          mainEl = el;
          break;
        }
      }
    }

    if (!cleanText) {
      cleanText = this.extractSpacedText($, $('body'));
      extractionMethod = 'body_cleaned';
      mainContentSelector = 'body';
      mainEl = $('body');
    }

    const words = this.segmentWords(cleanText, pageLang);
    const wordCount = words.length;
    const readingTimeMin = parseFloat((wordCount / 200).toFixed(2));

    const boilerplatePercentage =
      rawWordCount > 0
        ? Math.max(0, Math.min(100, Math.round(((rawWordCount - wordCount) / rawWordCount) * 100)))
        : 0;

    const contentHash = crypto.createHash('md5').update(cleanText.toLowerCase()).digest('hex');
    const simHash = this.computeSimHash(words);

    // Structured content signals inside main content
    const mainLower = cleanText.toLowerCase();
    const tablesCount = mainEl.find('table').length;
    const imageCaptionCount = mainEl.find('figcaption, [class*="caption" i]').length;
    const structuredSignals: StructuredContentSignals = {
      language: pageLang,
      tablesCount,
      hasSpecifications:
        tablesCount > 0 ||
        /\b(specifications?|technical data|dimensions|weight|packaging|shelf life|brix|ph value|grade|capacity|material|composition)\b/i.test(mainLower),
      hasMoqOrLeadTime:
        /\b(moq|minimum order|lead time|delivery time|dispatch|container|fob|cif|incoterms|bulk packaging|drum|carton)\b/i.test(mainLower),
      hasCertifications:
        /\b(iso\s*\d+|haccp|fssai|fda|halal|kosher|brc|gmp|ce certified|certified|certification|rera|leed)\b/i.test(mainLower),
      hasInquiryCta,
      hasFaqSection:
        /\b(frequently asked|faq|faqs)\b/i.test(mainLower) || mainEl.find('details > summary').length >= 2,
      hasProjectDetails:
        /\b(location|area|sq\.?\s*ft|sqft|scope|client|completed|challenge|outcome|deliverables|turnkey|fit-out)\b/i.test(mainLower),
      hasCaseStudyLinks,
      hasServiceAreas:
        /\b(serving|service areas?|locations?|across|cities|mumbai|delhi|bengaluru|pune|hyderabad|chennai|nationwide|worldwide)\b/i.test(mainLower),
      hasCustomerProof:
        /\b(testimonial|review|client|trusted by|case stud|rated|award|years? of experience|\d+\+?\s*(?:clients|projects|customers))\b/i.test(mainLower),
      imageCaptionCount,
    };

    // Heading structure evaluation (informational / accessibility hierarchy — never a ranking penalty claim)
    const headingStructureErrors: string[] = [];
    if (h1.length === 0) {
      headingStructureErrors.push('Missing H1 heading on page');
    } else if (h1.length > 1) {
      headingStructureErrors.push(`Multiple H1 headings detected (${h1.length} instances)`);
    }

    let lastLevel = 0;
    $('h1, h2, h3, h4, h5, h6').each((_, el) => {
      const tagName = (el as any).tagName?.toLowerCase();
      if (!tagName) return;
      const level = parseInt(tagName.substring(1), 10);
      if (!isNaN(level)) {
        if (lastLevel > 0 && level - lastLevel > 1) {
          headingStructureErrors.push(`Improper heading hierarchy jump from H${lastLevel} directly to H${level}`);
        }
        lastLevel = level;
      }
    });

    const internalLinkDensity = wordCount > 0 ? parseFloat(((internalLinkCount / wordCount) * 100).toFixed(2)) : 0;
    const externalLinkDensity = wordCount > 0 ? parseFloat(((externalLinkCount / wordCount) * 100).toFixed(2)) : 0;

    return {
      wordCount,
      readingTimeMin,
      contentHash,
      simHash,
      headingStructureErrors: Array.from(new Set(headingStructureErrors)),
      imageCount,
      internalLinkDensity,
      externalLinkDensity,
      extractionMethod,
      mainContentSelector,
      boilerplatePercentage,
      rawWordCount,
      structuredSignals,
    };
  }

  /**
   * Evaluates content completeness based on the page's actual purpose rather than
   * generic word-count thresholds (never claims word count alone prevents ranking).
   */
  evaluateContentQualityByPurpose(
    pageIntent: PageIntent,
    metrics: ContentMetrics,
    options?: { isB2B?: boolean },
  ): PurposeContentEvaluation {
    const s = metrics.structuredSignals;
    const present: string[] = [];
    const missing: string[] = [];

    // Utility, gallery-only, legal, redirect, and error pages are NOT evaluated as editorial articles
    if (
      [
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
        'PAGINATION',
        'TRACKING_URL',
        'PARAMETERIZED_FORM',
        'REDIRECT',
        'ERROR_PAGE',
        'LEGAL_PAGE',
      ].includes(pageIntent)
    ) {
      return {
        pageIntent,
        verdict: 'NOT_APPLICABLE',
        presentSignals: [],
        missingInformation: [],
        guidanceNote: `Editorial content depth checks do not apply to ${pageIntent} routes.`,
      };
    }

    if (pageIntent === 'PORTFOLIO' || pageIntent === 'PROJECT_GALLERY' || pageIntent === 'CASE_STUDY') {
      if (metrics.imageCount > 0) present.push(`${metrics.imageCount} project photos`);
      else missing.push('Project photographs illustrating the completed work');
      if (s?.hasProjectDetails) present.push('Project scope/location/outcome details');
      else missing.push('Project metadata (location, project type, scope of work, challenges, and outcome)');
      if (s?.hasCaseStudyLinks) present.push('Links to detailed case studies / related work');
      else missing.push('Links to detailed case studies or related service pages');

      return {
        pageIntent,
        verdict: missing.length === 0 ? 'STRONG' : missing.length === 1 ? 'ADEQUATE' : 'OPPORTUNITY',
        presentSignals: present,
        missingInformation: missing,
        guidanceNote:
          'Portfolio and project pages are evaluated on visual proof, scope, location, outcomes, and internal links to related services/case studies — not article word count.',
      };
    }

    if (pageIntent === 'PRODUCT_DETAIL' && options?.isB2B) {
      if (metrics.wordCount >= 60) present.push('Product overview description');
      else missing.push('Clear product overview explaining industrial use cases');
      if (s?.hasSpecifications) present.push('Technical specifications / packaging / shelf life');
      else missing.push('Technical specifications, packaging format, and shelf life');
      if (s?.hasMoqOrLeadTime) present.push('MOQ / lead time / bulk trade terms');
      else missing.push('MOQ, lead time, or bulk packaging terms where applicable');
      if (s?.hasCertifications) present.push('Quality certifications');
      else missing.push('Relevant quality/compliance certifications (e.g., ISO, HACCP, FSSAI) if held');
      if (s?.hasInquiryCta) present.push('Buyer inquiry / Request Quote pathway');
      else missing.push('Direct inquiry or Request Quote call-to-action');

      return {
        pageIntent,
        verdict: missing.length <= 1 ? 'STRONG' : missing.length === 2 ? 'ADEQUATE' : 'OPPORTUNITY',
        presentSignals: present,
        missingInformation: missing,
        guidanceNote:
          'B2B product pages should answer procurement questions (specs, packaging, certifications, MOQ/lead time, inquiry flow) rather than adding filler copy.',
      };
    }

    if (pageIntent === 'SERVICE_PAGE' || pageIntent === 'LOCATION_LANDING') {
      if (metrics.wordCount >= 80) present.push('Service description');
      else missing.push('Specific explanation of what the service covers and deliverables');
      if (s?.hasServiceAreas) present.push('Service coverage areas');
      else missing.push('Actual cities or regions where the service is delivered');
      if (s?.hasInquiryCta) present.push('Clear contact / consultation pathway');
      else missing.push('Clear inquiry, booking, or contact pathway');
      if (s?.hasCustomerProof || s?.hasCaseStudyLinks) present.push('Relevant projects or customer proof');
      else missing.push('Relevant completed projects, testimonials, or client proof');

      return {
        pageIntent,
        verdict: missing.length <= 1 ? 'STRONG' : missing.length === 2 ? 'ADEQUATE' : 'OPPORTUNITY',
        presentSignals: present,
        missingInformation: missing,
        guidanceNote:
          'Service pages are assessed on service clarity, coverage areas, proof of work, and conversion pathway rather than arbitrary word counts.',
      };
    }

    if (pageIntent === 'BLOG_ARTICLE') {
      if (metrics.wordCount >= 250) present.push('Substantive editorial body');
      else missing.push('Original answers, examples, or data addressing the reader’s question (note: Google has no fixed minimum word count requirement)');
      if (s?.hasFaqSection || (s?.tablesCount ?? 0) > 0) present.push('Structured reference aids (tables/FAQs)');
      return {
        pageIntent,
        verdict: missing.length === 0 ? 'STRONG' : 'OPPORTUNITY',
        presentSignals: present,
        missingInformation: missing,
        guidanceNote:
          'Editorial pages should satisfy reader intent with original, helpful information; never pad articles with repetitive filler words.',
      };
    }

    return {
      pageIntent,
      verdict: metrics.wordCount >= 40 ? 'ADEQUATE' : 'OPPORTUNITY',
      presentSignals: metrics.wordCount >= 40 ? ['Visible main content extracted'] : [],
      missingInformation: metrics.wordCount < 40 ? ['Clear primary page summary explaining page purpose to visitors'] : [],
      guidanceNote: 'Assessed on purpose-fit clarity rather than fixed word-count minimums.',
    };
  }

  /**
   * Computes a 64-bit SimHash representation of word tokens for near-duplicate identification.
   */
  computeSimHash(words: string[]): string {
    if (!words || words.length === 0) return '0000000000000000';

    const v = new Array<number>(64).fill(0);

    for (const word of words) {
      const hash = crypto.createHash('md5').update(word.toLowerCase()).digest('hex').substring(0, 16);
      const bigIntHash = BigInt('0x' + hash);

      for (let i = 0; i < 64; i++) {
        const bit = (bigIntHash >> BigInt(i)) & BigInt(1);
        if (bit === BigInt(1)) {
          v[i] += 1;
        } else {
          v[i] -= 1;
        }
      }
    }

    let fingerprint = BigInt(0);
    for (let i = 0; i < 64; i++) {
      if (v[i] > 0) {
        fingerprint |= BigInt(1) << BigInt(i);
      }
    }

    return fingerprint.toString(16).padStart(16, '0');
  }
}
