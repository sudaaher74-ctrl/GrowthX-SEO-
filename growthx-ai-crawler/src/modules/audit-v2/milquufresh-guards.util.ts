import { AuditV2ReportPayload } from './audit-v2-report.service';
import { SolutionCardV2 } from '../../../prompts/v1/schemas';

export interface CrawledPageSummary {
  url: string;
  title?: string | null;
  h1?: string[] | null;
}

const UTILITY_ROUTE_RE = /\/(cart|checkout|login|register|account|app)(\/|$)/i;
const PLACEHOLDER_RE = /(\[CONFIRM|\{\{|\bTODO\b|REPLACE_WITH_)/i;
const SENSITIVE_CLAIM_RE =
  /\b(fssai|iso\s*\d+|fda|usda|organic|certified|clinically|cures|prevents|immunity|nutrition|vitamin|100%\s*pure|a2\s*certified)\b/i;

/** 1. Existing-content guard: never recommend "create" if matching page already exists. */
export function guardExistingContentRecommendation(
  topicOrTitle: string,
  existingPages: CrawledPageSummary[],
): { action: 'CREATE' | 'IMPROVE_EXISTING'; matchedUrl: string | null; recommendation: string } {
  const tokens = topicOrTitle
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 2);

  for (const page of existingPages) {
    const hay = `${page.url} ${page.title ?? ''} ${(page.h1 ?? []).join(' ')}`.toLowerCase();
    const hits = tokens.filter((t) => hay.includes(t));
    if (tokens.length > 0 && hits.length >= Math.min(2, tokens.length)) {
      return {
        action: 'IMPROVE_EXISTING',
        matchedUrl: page.url,
        recommendation: `Improve existing page (${page.url}) instead of creating a duplicate page for "${topicOrTitle}".`,
      };
    }
  }
  return {
    action: 'CREATE',
    matchedUrl: null,
    recommendation: `Create dedicated page for "${topicOrTitle}".`,
  };
}

/** 2. Duplicate tags: identical text => MEDIUM + "client-side head injection" grouped into ONE issue; different => HIGH. */
export function classifyDuplicateTagIssue(values: string[]) {
  const unique = new Set(values.map((v) => v.trim().toLowerCase()).filter(Boolean));
  if (unique.size <= 1) {
    return {
      severity: 'MEDIUM' as const,
      groupedIntoOne: true,
      rootCause: 'client-side head injection',
    };
  }
  return {
    severity: 'HIGH' as const,
    groupedIntoOne: true,
    rootCause: 'template metadata collision',
  };
}

/** 3. Utility routes: one canonical rule everywhere; exclude from scoring, emit at most 1 advisory. */
export function isUtilityRouteV2(url: string): boolean {
  try {
    return UTILITY_ROUTE_RE.test(new URL(url).pathname);
  } catch {
    return UTILITY_ROUTE_RE.test(url);
  }
}

export function evaluateUtilityRoutesAdvisory(urls: string[]) {
  const utilityUrls = urls.filter(isUtilityRouteV2);
  if (utilityUrls.length === 0) return null;
  return {
    checkId: 'UTILITY_ROUTES_NOINDEX',
    severity: 'ADVISORY' as const,
    evidenceTier: 'ADVISORY' as const,
    affectedCount: utilityUrls.length,
    affectedUrls: utilityUrls.slice(0, 5),
    message: 'Ensure utility routes (cart, checkout, login, register, account, app/*) have noindex and are out of sitemap.',
  };
}

/** 4. Intentional-noindex check: linked from home/nav or matches recommended keyword => HIGH "confirm intent". */
export function evaluateIntentionalNoindex(input: {
  url: string;
  isNoindexed: boolean;
  linkedFromHomeOrNav: boolean;
  matchesRecommendedKeyword: boolean;
}) {
  if (!input.isNoindexed) return null;
  if (input.linkedFromHomeOrNav || input.matchesRecommendedKeyword) {
    return {
      checkId: 'INTENTIONAL_NOINDEX_CONFIRM',
      severity: 'HIGH' as const,
      evidenceTier: 'OBSERVED' as const,
      url: input.url,
      title: `Confirm intent: noindexed page (${input.url}) is linked from navigation/home or matches target keywords`,
    };
  }
  return {
    checkId: 'INTENTIONAL_NOINDEX_CONFIRM',
    severity: 'LOW' as const,
    evidenceTier: 'OBSERVED' as const,
    url: input.url,
    title: `Noindexed page (${input.url})`,
  };
}

/** 5 & 6. Consistency lint: connected-data text, score/label/count parity, and evidence URL match. */
export function lintReportConsistency(report: AuditV2ReportPayload): { valid: boolean; violations: string[] } {
  const violations: string[] = [];
  const raw = JSON.stringify(report);

  // 7. Placeholder guard
  if (PLACEHOLDER_RE.test(raw)) {
    violations.push('Report contains forbidden template/placeholder token ([CONFIRM, {{, TODO, or REPLACE_WITH_).');
  }

  // 5. Connected data consistency
  if (report.opportunities.searchConsoleConnected && /search console is not (connected|integrated)/i.test(raw)) {
    violations.push('Report prints "Search Console is not connected/integrated" despite searchConsoleConnected=true.');
  }

  // 6. Score & top-3 consistency
  for (const top of report.executive.top3Issues) {
    const match = report.solutionCards.find((c) => c.issue_id === top.issue_id);
    if (!match) {
      violations.push(`Top issue ${top.issue_id} missing from solutionCards.`);
    } else if (match.affected_count !== top.affected_count) {
      violations.push(`Count mismatch for ${top.issue_id}: executive=${top.affected_count} vs card=${match.affected_count}.`);
    }
  }

  for (const card of report.solutionCards) {
    if (!card.evidence_refs || card.evidence_refs.length === 0) {
      violations.push(`Card ${card.issue_id} is missing evidence_refs.`);
    }
  }

  return { valid: violations.length === 0, violations };
}

/** 8. Claim guard for food, health, finance, legal sectors. */
export function guardSensitiveSectorClaims(input: {
  sector: 'food' | 'health' | 'finance' | 'legal' | 'general';
  copyText: string;
  verifiedSiteClaims: string[];
}): { text: string; needsOwnerReview: boolean; unverifiedClaims: string[] } {
  if (input.sector === 'general') {
    return { text: input.copyText, needsOwnerReview: false, unverifiedClaims: [] };
  }
  const matches = Array.from(input.copyText.matchAll(new RegExp(SENSITIVE_CLAIM_RE, 'gi'))).map((m) => m[0]);
  const siteLower = input.verifiedSiteClaims.join(' ').toLowerCase();
  const unverified = matches.filter((claim) => !siteLower.includes(claim.toLowerCase()));
  if (unverified.length === 0) {
    return { text: input.copyText, needsOwnerReview: false, unverifiedClaims: [] };
  }
  return {
    text: `[needs owner review] ${input.copyText}`,
    needsOwnerReview: true,
    unverifiedClaims: Array.from(new Set(unverified)),
  };
}

/** 9. Rendering root cause: when JS rendering is required site-wide, create ONE top issue and link dependent findings. */
export function groupClientSideJsRootCause(
  cards: SolutionCardV2[],
  jsRequiredSiteWide: boolean,
): {
  rootCauseIssue: SolutionCardV2 | null;
  linkedCheckIds: string[];
} {
  if (!jsRequiredSiteWide) return { rootCauseIssue: null, linkedCheckIds: [] };
  const dependentSet = new Set(['MISSING_H1', 'DUPLICATE_TITLE', 'DUPLICATE_META_DESCRIPTION', 'THIN_CONTENT']);
  const linkedCheckIds = cards.filter((c) => dependentSet.has(c.issue_id)).map((c) => c.issue_id);
  const rootCauseIssue: SolutionCardV2 = {
    issue_id: 'CLIENT_SIDE_JS_RENDERING',
    title: 'Content and meta tags depend on client-side JS',
    severity: 'HIGH',
    evidence_tier: 'OBSERVED',
    affected_count: Math.max(1, ...cards.map((c) => c.affected_count)),
    affected_urls_sample: cards[0]?.affected_urls_sample ?? [],
    what_we_found: `Primary headings and meta tags depend on client-side JavaScript execution; ${linkedCheckIds.length} dependent finding(s) are linked to this root cause.`,
    why_it_matters_for_you: 'Server-rendered HTML ensures crawlers and AI systems read titles, descriptions, and headings immediately.',
    business_impact: 'Resolving SSR/head injection fixes multiple downstream metadata findings together.',
    how_to_fix: {
      summary: 'Move <title>, <meta name="description">, and primary <h1> rendering to server-side HTML (SSR/SSG).',
      steps: [
        { n: 1, action: 'Audit which routes render empty <head>/<h1> before JS hydration.', owner: 'developer', time: '20m' },
        { n: 2, action: 'Render metadata and primary content in server HTML.', owner: 'developer', time: '45m' },
      ],
      by_platform: {
        nextjs: 'Use App Router generateMetadata() and Server Components.',
        wordpress: 'Ensure theme outputs tags in wp_head without client JS injection.',
        shopify: 'Render metadata and main headings directly in Liquid templates.',
        generic: 'Enable SSR or pre-rendering for primary pages.',
      },
      ready_to_use: { type: 'copy', content: `Linked findings: ${linkedCheckIds.join(', ') || 'None'}` },
    },
    how_to_verify: ['Run curl -s <url> and verify <title>, <meta description>, and <h1> appear in initial HTML.'],
    common_mistakes: ['Only testing in a hydrated browser tab instead of inspecting initial HTML.'],
    effort: 'medium',
    impact: 'high',
    expected_result: 'Resolves client-side metadata and heading gaps across all linked pages.',
    evidence_refs: cards[0]?.evidence_refs ?? [{ url: '/', selectorOrField: 'jsRequired', observedValue: 'true' }],
  };
  return { rootCauseIssue, linkedCheckIds };
}

/** 10. Quick wins guard: effort < 1h (low), affected >= 1, impact > low, not already done. */
export function filterRealQuickWins(
  cards: SolutionCardV2[],
  completedCheckIds: Set<string> = new Set(),
): SolutionCardV2[] {
  return cards.filter(
    (c) =>
      c.effort === 'low' &&
      c.affected_count >= 1 &&
      c.impact !== 'low' &&
      !completedCheckIds.has(c.issue_id),
  );
}
