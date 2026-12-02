/**
 * Engine 5 — Versioned, Evidence-Based Google Backlink Policy Engine
 *
 * Authoritative sources:
 * - https://developers.google.com/search/docs/essentials/spam-policies
 * - https://developers.google.com/search/docs/crawling-indexing/qualify-outbound-links
 * - https://support.google.com/webmasters/answer/2648487
 * - https://support.google.com/webmasters/answer/9044175
 *
 * Strictly separates observable policy signals from heuristic warnings,
 * never claims a Google manual action without Search Console evidence,
 * and never auto-disavows links.
 */

export const GOOGLE_POLICY_VERSION = '2026-12-01.1';

export type PolicyClassification =
  | 'DIRECT_VIOLATION_SIGNAL'
  | 'HEURISTIC_WARNING'
  | 'INFORMATIONAL';

export type PolicyRiskSeverity = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export type PolicyImpactDistinction =
  | 'POTENTIAL_RISK'
  | 'ALGORITHMIC_NEUTRALIZATION'
  | 'CONFIRMED_MANUAL_ACTION';

export interface GooglePolicyRuleDefinition {
  ruleId: string;
  title: string;
  category:
    | 'LINK_SPAM'
    | 'PAID_LINKS'
    | 'LINK_QUALIFICATION'
    | 'TEMPLATE_FOOTER_LINKS'
    | 'ANCHOR_MANIPULATION'
    | 'HIDDEN_LINKS'
    | 'DISAVOW_GUIDANCE';
  officialDocUrl: string;
  policyVersion: string;
}

export interface PolicyFinding {
  id: string;
  ruleId: string;
  title: string;
  category: GooglePolicyRuleDefinition['category'];
  classification: PolicyClassification;
  impactDistinction: PolicyImpactDistinction;
  officialDocUrl: string;
  policyVersion: string;
  observableEvidence: string[];
  reasoning: string;
  riskSeverity: PolicyRiskSeverity;
  confidence: number; // 0-100
  potentialConsequences: string;
  recommendedAction: string;
  requiresHumanReview: boolean;
  disavowRecommended: boolean;
  affectedCount: number;
  sampleUrls: string[];
}

export const GOOGLE_POLICY_RULES: Record<string, GooglePolicyRuleDefinition> = {
  LINK_QUALIFICATION_SPONSORED_MISSING: {
    ruleId: 'LINK_QUALIFICATION_SPONSORED_MISSING',
    title: 'Sponsored or paid placement indicators without rel="sponsored" or rel="nofollow"',
    category: 'PAID_LINKS',
    officialDocUrl: 'https://developers.google.com/search/docs/crawling-indexing/qualify-outbound-links',
    policyVersion: GOOGLE_POLICY_VERSION,
  },
  LINK_SPAM_EXCESSIVE_EXACT_ANCHORS: {
    ruleId: 'LINK_SPAM_EXCESSIVE_EXACT_ANCHORS',
    title: 'Concentrated commercial anchor text pattern (heuristic review signal)',
    category: 'ANCHOR_MANIPULATION',
    officialDocUrl: 'https://developers.google.com/search/docs/essentials/spam-policies#link-spam',
    policyVersion: GOOGLE_POLICY_VERSION,
  },
  LINK_SPAM_SITEWIDE_TEMPLATE_FOOTER: {
    ruleId: 'LINK_SPAM_SITEWIDE_TEMPLATE_FOOTER',
    title: 'Repeated followed footer/navigation template links across referring pages',
    category: 'TEMPLATE_FOOTER_LINKS',
    officialDocUrl: 'https://developers.google.com/search/docs/essentials/spam-policies#link-spam',
    policyVersion: GOOGLE_POLICY_VERSION,
  },
  LINK_SPAM_HIDDEN_OR_OBFUSCATED: {
    ruleId: 'LINK_SPAM_HIDDEN_OR_OBFUSCATED',
    title: 'Empty or non-visible followed anchor links detected',
    category: 'HIDDEN_LINKS',
    officialDocUrl: 'https://developers.google.com/search/docs/essentials/spam-policies#hidden-text-and-links',
    policyVersion: GOOGLE_POLICY_VERSION,
  },
  DISAVOW_CAUTION_NO_MANUAL_ACTION: {
    ruleId: 'DISAVOW_CAUTION_NO_MANUAL_ACTION',
    title: 'Third-party spam score indicators require human review before any disavow',
    category: 'DISAVOW_GUIDANCE',
    officialDocUrl: 'https://support.google.com/webmasters/answer/2648487',
    policyVersion: GOOGLE_POLICY_VERSION,
  },
};

export interface PolicyEvaluationLinkInput {
  sourceUrl: string;
  referringDomain: string;
  targetUrl: string;
  anchorText: string | null;
  surroundingText?: string | null;
  followState: string; // FOLLOWED | QUALIFIED | MIXED | UNKNOWN
  rel: string[];
  placements: string[];
  linkTypes: string[];
  status: string;
}

export interface PolicyEvaluationAnchorInput {
  anchor: string;
  backlinks: number;
  referringDomains: number;
}

export interface PolicyEvaluationInput {
  brandTerms: string[];
  verifiedLinks: PolicyEvaluationLinkInput[];
  sampledAnchors: PolicyEvaluationAnchorInput[];
  highProviderSpamDomains: Array<{ domain: string; spamScore: number }>;
}

const SPONSORED_HINT_RE = /\b(sponsored\s+post|paid\s+partnership|advertorial|paid\s+placement|promoted\s+content)\b/i;
const GENERIC_ANCHOR_RE = /^(click here|read more|learn more|website|visit|here|source|link|more|home|homepage|https?:\/\/)/i;

export function evaluateGooglePolicies(input: PolicyEvaluationInput): {
  policyVersion: string;
  evaluatedAt: string;
  findings: PolicyFinding[];
  rulesCatalog: GooglePolicyRuleDefinition[];
} {
  const findings: PolicyFinding[] = [];
  const brandNeedles = input.brandTerms
    .map((t) => t.trim().toLowerCase())
    .filter((t) => t.length >= 3);

  // 1. Paid / sponsored disclosure text on followed link without rel=sponsored or rel=nofollow
  const unqualifiedSponsored = input.verifiedLinks.filter((l) => {
    if (l.status !== 'VERIFIED') return false;
    if (l.followState !== 'FOLLOWED') return false;
    const rels = new Set((l.rel || []).map((r) => r.toLowerCase()));
    if (rels.has('sponsored') || rels.has('nofollow')) return false;
    const text = `${l.anchorText || ''} ${l.surroundingText || ''}`;
    return SPONSORED_HINT_RE.test(text);
  });

  if (unqualifiedSponsored.length > 0) {
    const rule = GOOGLE_POLICY_RULES.LINK_QUALIFICATION_SPONSORED_MISSING;
    findings.push({
      id: `policy:${rule.ruleId}`,
      ruleId: rule.ruleId,
      title: rule.title,
      category: rule.category,
      classification: 'DIRECT_VIOLATION_SIGNAL',
      impactDistinction: 'POTENTIAL_RISK',
      officialDocUrl: rule.officialDocUrl,
      policyVersion: rule.policyVersion,
      observableEvidence: [
        `${unqualifiedSponsored.length} verified followed link(s) contain explicit sponsored/advertorial disclosure text without rel="sponsored" or rel="nofollow".`,
      ],
      reasoning:
        'Google Search Central requires links that are part of advertisements, sponsorships, or paid placements to be qualified with rel="sponsored" or rel="nofollow" so they do not pass PageRank.',
      riskSeverity: unqualifiedSponsored.length >= 3 ? 'HIGH' : 'MEDIUM',
      confidence: 82,
      potentialConsequences:
        'Unqualified paid placements may be neutralized by Google link-spam systems or, if widespread, contribute to a manual action.',
      recommendedAction:
        'Verify with the publisher whether the placement is paid or sponsored; if so, request rel="sponsored" or rel="nofollow".',
      requiresHumanReview: true,
      disavowRecommended: false,
      affectedCount: unqualifiedSponsored.length,
      sampleUrls: unqualifiedSponsored.slice(0, 5).map((l) => l.sourceUrl),
    });
  }

  // 2. Repeated followed footer/navigation template links
  const templateFollowed = input.verifiedLinks.filter(
    (l) =>
      l.status === 'VERIFIED' &&
      l.followState === 'FOLLOWED' &&
      (l.placements.includes('FOOTER') || l.placements.includes('NAVIGATION')) &&
      !l.placements.includes('CONTENT'),
  );
  const templateDomains = new Set(templateFollowed.map((l) => l.referringDomain));
  if (templateFollowed.length >= 5 && templateDomains.size >= 2) {
    const rule = GOOGLE_POLICY_RULES.LINK_SPAM_SITEWIDE_TEMPLATE_FOOTER;
    findings.push({
      id: `policy:${rule.ruleId}`,
      ruleId: rule.ruleId,
      title: rule.title,
      category: rule.category,
      classification: 'HEURISTIC_WARNING',
      impactDistinction: 'ALGORITHMIC_NEUTRALIZATION',
      officialDocUrl: rule.officialDocUrl,
      policyVersion: rule.policyVersion,
      observableEvidence: [
        `${templateFollowed.length} verified followed links across ${templateDomains.size} referring domains appear exclusively in footer or navigation templates.`,
      ],
      reasoning:
        'Widely distributed template or footer links are often ignored algorithmically and can signal unnatural link patterns if paired with commercial anchor text.',
      riskSeverity: templateFollowed.length >= 20 ? 'MEDIUM' : 'LOW',
      confidence: 70,
      potentialConsequences:
        'Typically neutralized algorithmically; only becomes a policy concern if created as part of a manipulative template or widget scheme.',
      recommendedAction:
        'Inspect whether these footer/navigation links are legitimate partner credits or manipulative widget/theme links. If commercial or manipulative, qualify with rel="nofollow".',
      requiresHumanReview: true,
      disavowRecommended: false,
      affectedCount: templateFollowed.length,
      sampleUrls: templateFollowed.slice(0, 5).map((l) => l.sourceUrl),
    });
  }

  // 3. Concentrated non-branded exact-match anchor pattern (heuristic only — never claims a penalty)
  const totalAnchorLinks = input.sampledAnchors.reduce((acc, a) => acc + Math.max(0, a.backlinks), 0);
  if (totalAnchorLinks >= 20) {
    const concentrated = input.sampledAnchors.filter((a) => {
      const clean = (a.anchor || '').trim().toLowerCase();
      if (!clean || clean === '<empty / image>' || GENERIC_ANCHOR_RE.test(clean)) return false;
      if (brandNeedles.some((b) => clean.includes(b))) return false;
      const share = a.backlinks / totalAnchorLinks;
      return share > 0.25 && a.referringDomains >= 3;
    });

    if (concentrated.length > 0) {
      const rule = GOOGLE_POLICY_RULES.LINK_SPAM_EXCESSIVE_EXACT_ANCHORS;
      findings.push({
        id: `policy:${rule.ruleId}`,
        ruleId: rule.ruleId,
        title: rule.title,
        category: rule.category,
        classification: 'HEURISTIC_WARNING',
        impactDistinction: 'POTENTIAL_RISK',
        officialDocUrl: rule.officialDocUrl,
        policyVersion: rule.policyVersion,
        observableEvidence: concentrated.slice(0, 5).map(
          (a) =>
            `"${a.anchor}": ${Math.round((a.backlinks / totalAnchorLinks) * 100)}% of sampled links (${a.backlinks} links across ${a.referringDomains} domains).`,
        ),
        reasoning:
          'A high share of identical non-branded commercial anchors across multiple referring domains can indicate unnatural link acquisition, though legitimate brand/product slogans can also cause concentration.',
        riskSeverity: 'MEDIUM',
        confidence: 65,
        potentialConsequences:
          'This is a heuristic review signal, not proof of a Google penalty. If links were artificially built with exact-match anchors, Google may discount them.',
        recommendedAction:
          'Review the referring pages behind these anchors to confirm whether they are natural editorial citations. Prioritize natural branded and descriptive anchors in future PR/outreach.',
        requiresHumanReview: true,
        disavowRecommended: false,
        affectedCount: concentrated.length,
        sampleUrls: [],
      });
    }
  }

  // 4. Third-party spam score caution (explicitly never auto-classifies as toxic or recommends auto-disavow)
  if (input.highProviderSpamDomains.length > 0) {
    const rule = GOOGLE_POLICY_RULES.DISAVOW_CAUTION_NO_MANUAL_ACTION;
    findings.push({
      id: `policy:${rule.ruleId}`,
      ruleId: rule.ruleId,
      title: rule.title,
      category: rule.category,
      classification: 'INFORMATIONAL',
      impactDistinction: 'ALGORITHMIC_NEUTRALIZATION',
      officialDocUrl: rule.officialDocUrl,
      policyVersion: rule.policyVersion,
      observableEvidence: [
        `${input.highProviderSpamDomains.length} referring domain(s) carry a third-party provider spam score above 30 (e.g. ${input.highProviderSpamDomains
          .slice(0, 3)
          .map((d) => `${d.domain} (${d.spamScore}%)`)
          .join(', ')}).`,
      ],
      reasoning:
        'A third-party spam score is not a Google metric and is not independent proof of a spam policy violation. Google states that most sites do not need to disavow links unless there is a confirmed manual action or a large number of unnatural links they participated in creating.',
      riskSeverity: 'LOW',
      confidence: 55,
      potentialConsequences:
        'Google generally ignores low-quality scraper or spam links automatically without harming your rankings. Unnecessary disavow files can accidentally remove legitimate link equity.',
      recommendedAction:
        'Check Google Search Console Manual Actions first. Do not disavow links solely based on third-party spam scores; review individual referring pages if you suspect paid or manipulative link schemes.',
      requiresHumanReview: true,
      disavowRecommended: false,
      affectedCount: input.highProviderSpamDomains.length,
      sampleUrls: input.highProviderSpamDomains.slice(0, 5).map((d) => `https://${d.domain}`),
    });
  }

  return {
    policyVersion: GOOGLE_POLICY_VERSION,
    evaluatedAt: new Date().toISOString(),
    findings,
    rulesCatalog: Object.values(GOOGLE_POLICY_RULES),
  };
}
