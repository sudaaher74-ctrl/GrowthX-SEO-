import { Injectable } from '@nestjs/common';
import { getSeoRuleDefinition, detectSeoMyths, RuleSourceType } from './seo-rule-registry';
import { PLAYBOOK_LIBRARY } from './playbook-library';
import type { BusinessClassificationResult, DetectedSiteFeatures, PlatformTypeV2 } from './audit-v2.types';

/**
 * Full 21-field enterprise recommendation specification required for every
 * actionable issue. Strictly bound by `ruleId` so unrelated solutions
 * (e.g. Product Offer steps on an ORPHAN_PAGE issue) are structurally impossible.
 */
export interface EnterpriseRecommendation21 {
  ruleId: string;
  issueName: string;
  plainLanguageExplanation: string;
  exactObservedProblem: string;
  affectedUrls: string[];
  evidence: string[];
  expectedBehavior: string;
  relevantGoogleGuidance: {
    sourceType: RuleSourceType;
    documentationUrl: string | null;
    summary: string;
  };
  potentialBusinessImpact: string;
  probableRootCause: string;
  confidence: 'CONFIRMED' | 'LIKELY' | 'NEEDS_VERIFICATION' | 'UNKNOWN';
  priority: 'P0' | 'P1' | 'P2' | 'P3';
  recommendedSolution: string;
  stepByStepImplementation: Array<{ step: number; action: string; owner: 'developer' | 'marketer' | 'owner'; timeEstimate: string }>;
  exampleBeforeAndAfter: { before: string; after: string };
  developerInstructions: string;
  businessOwnerInstructions: string;
  estimatedEffort: 'low' | 'medium' | 'high';
  prerequisites: string[];
  possibleSideEffects: string[];
  howToVerifyFix: string;
  recrawlAcceptanceCriteria: string;
  /** True when deterministic fallback was used because AI output failed validation. */
  usedDeterministicFallback: boolean;
}

export interface BuildRecommendationInput {
  ruleId: string;
  severity: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW' | 'ADVISORY' | 'INFORMATIONAL';
  confidence: 'CONFIRMED' | 'LIKELY' | 'NEEDS_VERIFICATION' | 'UNKNOWN';
  affectedUrls: string[];
  evidence: string[];
  probableRootCause?: string;
  businessProfile?: Partial<BusinessClassificationResult> | null;
  existingFeatures?: Partial<DetectedSiteFeatures> | null;
  /** Optional AI-generated candidate fields to validate before accepting. */
  aiCandidate?: Partial<EnterpriseRecommendation21> | null;
  /** Optional contextual internal link targets when ruleId is ORPHAN_PAGE. */
  internalLinkSuggestions?: Array<{ sourceUrl: string; destinationUrl: string; suggestedAnchorText: string }>;
}

const WORDPRESS_MENTION_RE = /\b(wordpress|yoast|rank\s*math|wp-admin|woocommerce|all in one seo)\b/i;
const OFFER_SCHEMA_MENTION_RE = /\b(offers\.price|priceCurrency|schema\.org\/Offer|Product Offer schema)\b/i;
const ADD_PRODUCTS_NAV_RE = /\b(add|create|build)\s+(a\s+)?("?products"?|products?\s+page|products?\s+menu|products?\s+navigation)\b/i;
const ADD_QUOTE_CTA_RE = /\b(add|create|build)\s+(a\s+)?("?request\s+a?\s*quote"?|quote\s+form|inquiry\s+button)\b/i;

@Injectable()
export class RecommendationBuilderService {
  /**
   * Builds a strictly validated 21-field recommendation bound to `input.ruleId`.
   * Rejects any AI candidate that:
   * - mentions WordPress plugins on non-WordPress sites
   * - mixes Product Offer schema instructions into an internal linking / orphan issue
   * - recommends adding a Products menu or Request Quote CTA that already exists
   * - contains prohibited SEO myths or unfilled placeholders
   */
  build(input: BuildRecommendationInput): EnterpriseRecommendation21 {
    const ruleId = String(input.ruleId || '').trim().toUpperCase();
    const ruleDef = getSeoRuleDefinition(ruleId);
    const playbook = PLAYBOOK_LIBRARY[ruleId];
    const platform = (input.businessProfile?.platform ?? 'custom') as PlatformTypeV2;
    const isWordPressConfirmed =
      platform === 'wordpress' &&
      (input.businessProfile?.confidence === 'high' || input.businessProfile?.confidence === 'medium');
    const features = input.existingFeatures || input.businessProfile?.existingFeatures || {};

    const deterministic = this.buildDeterministic({
      ...input,
      ruleId,
      ruleDef,
      playbook,
      platform,
      isWordPressConfirmed,
      features,
    });

    if (!input.aiCandidate) {
      return deterministic;
    }

    const merged: EnterpriseRecommendation21 = {
      ...deterministic,
      plainLanguageExplanation: input.aiCandidate.plainLanguageExplanation || deterministic.plainLanguageExplanation,
      recommendedSolution: input.aiCandidate.recommendedSolution || deterministic.recommendedSolution,
      developerInstructions: input.aiCandidate.developerInstructions || deterministic.developerInstructions,
      businessOwnerInstructions: input.aiCandidate.businessOwnerInstructions || deterministic.businessOwnerInstructions,
      exampleBeforeAndAfter: input.aiCandidate.exampleBeforeAndAfter || deterministic.exampleBeforeAndAfter,
      stepByStepImplementation:
        Array.isArray(input.aiCandidate.stepByStepImplementation) && input.aiCandidate.stepByStepImplementation.length > 0
          ? input.aiCandidate.stepByStepImplementation
          : deterministic.stepByStepImplementation,
      usedDeterministicFallback: false,
    };

    const validationError = this.validateCandidate(merged, {
      ruleId,
      isWordPressConfirmed,
      features,
      isB2BQuote: input.businessProfile?.businessType === 'b2b_quote' || Boolean(input.businessProfile?.quoteBasedPricing),
    });

    if (validationError) {
      return { ...deterministic, usedDeterministicFallback: true };
    }

    return merged;
  }

  validateCandidate(
    rec: EnterpriseRecommendation21,
    ctx: {
      ruleId: string;
      isWordPressConfirmed: boolean;
      features: Partial<DetectedSiteFeatures>;
      isB2BQuote: boolean;
    },
  ): string | null {
    const fullText = [
      rec.issueName,
      rec.plainLanguageExplanation,
      rec.recommendedSolution,
      rec.developerInstructions,
      rec.businessOwnerInstructions,
      rec.exampleBeforeAndAfter?.after,
      ...rec.stepByStepImplementation.map((s) => s.action),
    ].join('\n');

    // 1. Placeholders check
    if (/\{\{[^}]+\}\}|\[INSERT |\[YOUR_|TBD|TODO|LOREM IPSUM/i.test(fullText)) {
      return 'Contains unfilled placeholder text';
    }
    // 2. Platform strictness: never recommend WordPress plugins unless WordPress confirmed
    if (!ctx.isWordPressConfirmed && WORDPRESS_MENTION_RE.test(fullText)) {
      return 'Recommends WordPress tooling on a non-WordPress website';
    }
    // 3. Cross-rule contamination: never put Offer schema instructions in linking/orphan fixes
    if (['ORPHAN_PAGE', 'CARDS_WITHOUT_ANCHORS', 'DEAD_FOOTER_OR_NAV_LINKS'].includes(ctx.ruleId) && OFFER_SCHEMA_MENTION_RE.test(fullText)) {
      return 'Cross-rule contamination: Offer schema instructions inside internal-linking recommendation';
    }
    // 4. Never recommend features already observed on the website
    if (ctx.features.hasProductsNav && ADD_PRODUCTS_NAV_RE.test(fullText)) {
      return 'Recommends adding a Products menu that already exists on the site';
    }
    if (ctx.features.hasRequestQuote && ADD_QUOTE_CTA_RE.test(fullText)) {
      return 'Recommends adding Request Quote functionality that already exists on the site';
    }
    // 5. Never invent retail Offer price on quote-only B2B sites
    if (ctx.isB2BQuote && ctx.ruleId === 'SCHEMA_PRODUCT_OFFERS' && /\b(add a retail price|hardcode \$0|invent a price)\b/i.test(fullText)) {
      return 'Invented retail pricing advice on quote-based B2B website';
    }
    // 6. Prohibited Google SEO myths
    if (detectSeoMyths(fullText).length > 0) {
      return 'Contains prohibited Google SEO myth';
    }
    return null;
  }

  private buildDeterministic(ctx: BuildRecommendationInput & {
    ruleDef: ReturnType<typeof getSeoRuleDefinition>;
    playbook: (typeof PLAYBOOK_LIBRARY)[string] | undefined;
    platform: PlatformTypeV2;
    isWordPressConfirmed: boolean;
    features: Partial<DetectedSiteFeatures>;
  }): EnterpriseRecommendation21 {
    const { ruleId, ruleDef, playbook, platform, isWordPressConfirmed, features } = ctx;
    const priority: EnterpriseRecommendation21['priority'] =
      ctx.severity === 'CRITICAL'
        ? 'P0'
        : ctx.severity === 'HIGH'
          ? 'P1'
          : ctx.severity === 'MEDIUM'
            ? 'P2'
            : 'P3';

    const platformKey: 'nextjs' | 'wordpress' | 'shopify' | 'generic' =
      platform === 'nextjs'
        ? 'nextjs'
        : platform === 'shopify'
          ? 'shopify'
          : isWordPressConfirmed
            ? 'wordpress'
            : 'generic';

    const sampleUrl = ctx.affectedUrls[0] || 'affected page';
    const firstSuggestion = ctx.internalLinkSuggestions?.[0];

    let devInstructions =
      playbook?.byPlatform?.[platformKey] ||
      ruleDef?.recommendation_template ||
      `Inspect the rendered DOM and HTTP response for ${sampleUrl} and fix the underlying template rule causing ${ruleId}.`;

    // Ensure non-WordPress platforms never receive WordPress strings even from generic fallbacks
    if (!isWordPressConfirmed && WORDPRESS_MENTION_RE.test(devInstructions)) {
      devInstructions = `Update your site template or layout component to resolve ${ruleDef?.rule_name || ruleId}.`;
    }

    let recommendedSolution =
      ruleId === 'ORPHAN_PAGE' && firstSuggestion
        ? `Add a contextual <a href="${firstSuggestion.destinationUrl}">${firstSuggestion.suggestedAnchorText}</a> link from existing page ${firstSuggestion.sourceUrl} (preserving existing navigation${features.hasProductsNav ? ', including your existing Products menu' : ''}).`
        : playbook?.summary || ruleDef?.recommendation_template || `Resolve ${ruleId} on affected URLs.`;

    if (ruleId === 'REPEATED_BRAND_SUFFIX') {
      recommendedSolution =
        'Fix the shared layout or SEO title template so the brand name is appended once rather than duplicated across every page.';
      devInstructions =
        'Check your root layout title template (e.g., Next.js `title.template` or CMS SEO title pattern) and remove the redundant brand suffix from individual page titles or the wrapper.';
    } else if (ruleId === 'INTENTIONAL_FORM_PREFILL_CANONICAL') {
      recommendedSolution =
        'Keep the query-parameter form prefill behavior and its canonical tag pointing to the clean base contact page; do not strip parameters via 301 redirect.';
      devInstructions =
        'Ensure parameterized contact URLs remain omitted from sitemap.xml while retaining <link rel="canonical" href="https://.../contact">.';
    }

    const beforeAfter = this.buildBeforeAfter(ruleId, sampleUrl, ctx.evidence[0], firstSuggestion);

    const steps: EnterpriseRecommendation21['stepByStepImplementation'] = playbook?.steps?.length
      ? playbook.steps.map((s) => ({
          step: s.n,
          action: s.action,
          owner: s.owner,
          timeEstimate: s.time,
        }))
      : [
          {
            step: 1,
            action: `Verify observed evidence on ${sampleUrl} using the Reigel Raw-vs-Rendered Evidence Viewer.`,
            owner: 'developer',
            timeEstimate: '10m',
          },
          {
            step: 2,
            action: recommendedSolution,
            owner: 'developer',
            timeEstimate: '25m',
          },
          {
            step: 3,
            action: ruleDef?.verification_logic || 'Run a targeted Reigel recrawl on the affected URLs to confirm resolution.',
            owner: 'owner',
            timeEstimate: '5m',
          },
        ];

    return {
      ruleId,
      issueName: ruleDef?.rule_name || ruleId.replace(/_/g, ' '),
      plainLanguageExplanation:
        playbook?.whyItMatters ||
        ruleDef?.detection_logic ||
        `Observed technical SEO finding (${ruleId}) verified from crawl evidence.`,
      exactObservedProblem:
        ctx.evidence[0] || `Rule ${ruleId} triggered on ${ctx.affectedUrls.length} URL(s).`,
      affectedUrls: ctx.affectedUrls,
      evidence: ctx.evidence.length > 0 ? ctx.evidence : [`Verified on ${ctx.affectedUrls.length} URL(s).`],
      expectedBehavior:
        ruleDef?.verification_logic || `Affected URLs should satisfy ${ruleId} cleanly on both raw and rendered inspection.`,
      relevantGoogleGuidance: {
        sourceType: ruleDef?.source_type || 'REIGEL_INTERNAL_HEURISTIC',
        documentationUrl: ruleDef?.google_documentation_url || null,
        summary:
          ruleDef?.source_type === 'GOOGLE_TECHNICAL_REQUIREMENT'
            ? 'Official Google Search technical requirement.'
            : ruleDef?.source_type === 'GOOGLE_SEARCH_FEATURE_ELIGIBILITY'
              ? 'Google Search rich-result feature eligibility requirement (does not guarantee display).'
              : ruleDef?.source_type === 'GOOGLE_DOCUMENTED_BEST_PRACTICE'
                ? 'Google Search Central documented best practice.'
                : ruleDef?.source_type === 'BUSINESS_OPTIMIZATION_OPPORTUNITY'
                  ? 'Business-specific optimization opportunity.'
                  : ruleDef?.source_type === 'INFORMATIONAL_OBSERVATION'
                    ? 'Informational observation — no penalty applied.'
                    : 'Reigel internal prioritization heuristic (not a strict Google requirement).',
      },
      potentialBusinessImpact:
        ruleDef?.business_impact || 'Addressing this finding improves crawl clarity, user experience, and search eligibility.',
      probableRootCause:
        ctx.probableRootCause ||
        (ctx.affectedUrls.length >= 3
          ? 'Likely shared template, head manager, or routing configuration affecting multiple URLs.'
          : 'Page-level markup or server response configuration on the affected URL.'),
      confidence: ctx.confidence,
      priority,
      recommendedSolution,
      stepByStepImplementation: steps,
      exampleBeforeAndAfter: beforeAfter,
      developerInstructions: devInstructions,
      businessOwnerInstructions:
        ruleId === 'SCHEMA_PRODUCT_OFFERS' && ctx.businessProfile?.businessType === 'b2b_quote'
          ? 'Confirm that products are quote-based (no public checkout price). Do not invent retail prices; focus on clear specs, MOQ, certifications, and inquiry pathways.'
          : `Confirm business intent for the ${ctx.affectedUrls.length} affected URL(s) and sign off before deploying template or canonical changes.`,
      estimatedEffort: playbook?.effort || (ctx.affectedUrls.length > 10 ? 'medium' : 'low'),
      prerequisites: ruleDef?.prerequisites?.length ? ruleDef.prerequisites : ['Confirm page intent and review captured crawl evidence.'],
      possibleSideEffects:
        ruleDef?.contraindications?.length
          ? ruleDef.contraindications
          : ['Verify changes on a staging or single representative URL before rolling out site-wide.'],
      howToVerifyFix:
        playbook?.howToVerify?.[0] ||
        ruleDef?.verification_logic ||
        'Run a targeted recrawl in Reigel and inspect the updated evidence record.',
      recrawlAcceptanceCriteria:
        ruleDef?.verification_logic ||
        `Targeted recrawl confirms ${ruleId} no longer reproduces on any of the ${ctx.affectedUrls.length} verified URL(s).`,
      usedDeterministicFallback: true,
    };
  }

  private buildBeforeAfter(
    ruleId: string,
    sampleUrl: string,
    sampleEvidence: string | undefined,
    linkSuggestion?: { sourceUrl: string; destinationUrl: string; suggestedAnchorText: string },
  ): { before: string; after: string } {
    switch (ruleId) {
      case 'REPEATED_BRAND_SUFFIX':
        return {
          before: sampleEvidence || '<title>Commercial Office Design | Brand Name | Brand Name</title>',
          after: '<title>Commercial Office Design | Brand Name</title>',
        };
      case 'MULTIPLE_TITLE_TAGS':
        return {
          before: '<head><title>Default Site Title</title><title>Page Title</title></head>',
          after: '<head><title>Page Title</title></head>',
        };
      case 'ORPHAN_PAGE':
        return {
          before: `<!-- 0 incoming HTML <a href> links to ${sampleUrl} -->`,
          after: linkSuggestion
            ? `<!-- On ${linkSuggestion.sourceUrl} -->\n<a href="${linkSuggestion.destinationUrl}">${linkSuggestion.suggestedAnchorText}</a>`
            : `<a href="${sampleUrl}">Relevant descriptive anchor text</a>`,
        };
      case 'CARDS_WITHOUT_ANCHORS':
        return {
          before: `<div class="product-card" onClick={() => navigate('${sampleUrl}')}><h3>Product</h3></div>`,
          after: `<a class="product-card" href="${sampleUrl}"><h3>Product</h3></a>`,
        };
      case 'INTENTIONAL_FORM_PREFILL_CANONICAL':
        return {
          before: `<!-- Parameterized form URL ${sampleUrl} canonicalized to clean contact URL -->`,
          after: '<link rel="canonical" href="https://example.com/contact" /> <!-- Preserve form prefill query params -->',
        };
      default:
        return {
          before: sampleEvidence || `Current observed state on ${sampleUrl}`,
          after: `Updated compliant implementation on ${sampleUrl}`,
        };
    }
  }
}
