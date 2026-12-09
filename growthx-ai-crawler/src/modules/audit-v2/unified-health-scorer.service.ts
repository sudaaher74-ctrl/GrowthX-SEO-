import { Injectable, Optional } from '@nestjs/common';
import { RootCauseGrouperService, RawFindingForGrouping, RootCauseGroup } from './root-cause-grouper.service';
import { EXPECTED_NON_INDEXABLE_INTENTS, PageIntent } from '../crawler/page-type';
import { getSeoRuleDefinition } from './seo-rule-registry';

export const UNIFIED_SCORING_VERSION = '3.0.0';

export const UNIFIED_SEVERITY_WEIGHTS: Record<string, number> = {
  CRITICAL: 20,
  HIGH: 8,
  MEDIUM: 3,
  LOW: 1,
  ADVISORY: 0,
  INFORMATIONAL: 0,
};

export const PAGE_PENALTY_CAP = 20;

export interface ScorablePageInput {
  url: string;
  statusCode?: number | null;
  pageIntent?: PageIntent | string | null;
  indexability?: string | null;
  blockedSuspected?: boolean | null;
  fetchFailed?: boolean | null;
  renderUnavailable?: boolean | null;
  isIntentionalCanonicalVariant?: boolean | null;
  isUtilityRoute?: boolean | null;
  responseTimeMs?: number | null;
}

export interface ScorableFindingInput extends RawFindingForGrouping {
  isIntentional?: boolean;
  isExcluded?: boolean;
  exclusionReason?: string;
}

export interface ScoreExclusionRecord {
  kind: 'PAGE' | 'FINDING';
  target: string;
  reason: string;
}

export interface RulePenaltyContribution {
  ruleId: string;
  rootCauseId: string;
  severity: string;
  affectedEligiblePages: number;
  rawPenaltyUnits: number;
  appliedPenaltyUnits: number;
  scoreImpactPoints: number;
}

export interface DomainSubscores {
  technicalSeoHealth: number | null;
  crawlCoverage: number | null;
  indexabilityReadiness: number | null;
  onPageOptimization: number | null;
  structuredDataReadiness: number | null;
  contentOpportunities: number | null;
  performance: number | null;
  businessConversionReadiness: number | null;
}

export interface UnifiedHealthScoreResult {
  scoringVersion: string;
  status: 'SCORED' | 'INSUFFICIENT_DATA';
  /** Reigel internal technical health score (0-100), rounded ONCE, or null when withheld. */
  overallScore: number | null;
  gradeLabel: string;
  withheldReason: string | null;
  disclaimer: string;
  formula: string;
  weights: Record<string, number>;
  maxPenaltyPerPage: number;
  eligiblePagesCount: number;
  excludedPagesCount: number;
  totalAttemptedPages: number;
  crawlCoverageRatio: number;
  totalRawPenaltyUnits: number;
  totalCappedPenaltyUnits: number;
  maxPossiblePenaltyUnits: number;
  confirmedCriticalBlockerCount: number;
  /** True when grade was capped below "Excellent" because confirmed CRITICAL blockers exist. */
  criticalBlockerCapApplied: boolean;
  subscores: DomainSubscores;
  rootCauseGroups: RootCauseGroup[];
  penaltyByRule: RulePenaltyContribution[];
  exclusions: ScoreExclusionRecord[];
  counts: {
    scoredCritical: number;
    scoredHigh: number;
    scoredMedium: number;
    scoredLow: number;
    totalScoredFindings: number;
    advisoryFindings: number;
    informationalFindings: number;
    excludedFindings: number;
    unverifiedFindings: number;
  };
}

/**
 * Single authoritative Reigel Health Scoring Engine (v3.0.0).
 *
 * All dashboards, PDFs, CSV exports, summaries, and API responses read from this
 * exact calculation via the finalized AuditSnapshot.
 *
 * Formula:
 *   For each eligible primary page:
 *     1. Group confirmed/likely technical findings by independent root cause.
 *     2. Apply the highest confirmed penalty per root cause on that page.
 *     3. Cap total penalties on that page at 20.
 *   Health Score = Math.round(100 * (1 - Total Capped Penalties / (Eligible Pages * 20)))
 *   (Rounded ONCE at the end; withheld if crawl coverage is insufficient.)
 */
@Injectable()
export class UnifiedHealthScorerService {
  private readonly grouper: RootCauseGrouperService;

  constructor(@Optional() rootCauseGrouper?: RootCauseGrouperService) {
    this.grouper = rootCauseGrouper ?? new RootCauseGrouperService();
  }

  calculate(input: {
    pages: ScorablePageInput[];
    findings: ScorableFindingInput[];
    discoveredUrlsCount?: number;
    performance?: Array<{ lcpMs?: number | null; inpMs?: number | null; cls?: number | null }>;
    businessConversionSignals?: {
      hasPrimaryCta?: boolean;
      hasContactPathway?: boolean;
      hasTrustSignals?: boolean;
    };
  }): UnifiedHealthScoreResult {
    const pages = input.pages || [];
    const findings = input.findings || [];
    const exclusions: ScoreExclusionRecord[] = [];

    const eligiblePageUrls = new Set<string>();
    let excludedPagesCount = 0;

    for (const p of pages) {
      const exclusionReason = this.pageExclusionReason(p);
      if (exclusionReason) {
        excludedPagesCount++;
        exclusions.push({ kind: 'PAGE', target: p.url, reason: exclusionReason });
      } else {
        eligiblePageUrls.add(p.url);
      }
    }

    const totalAttemptedPages = pages.length;
    const discoveredCount = Math.max(input.discoveredUrlsCount ?? totalAttemptedPages, totalAttemptedPages);
    const crawlCoverageRatio = discoveredCount > 0 ? totalAttemptedPages / discoveredCount : 0;

    // Separate scorable technical findings from advisory, informational, unverified, and excluded findings
    const scorableFindings: ScorableFindingInput[] = [];
    let advisoryFindings = 0;
    let informationalFindings = 0;
    let excludedFindings = 0;
    let unverifiedFindings = 0;

    for (const f of findings) {
      const ruleDef = getSeoRuleDefinition(f.issueType);
      if (f.isIntentional || f.isExcluded) {
        excludedFindings++;
        exclusions.push({
          kind: 'FINDING',
          target: `${f.issueType}@${f.affectedUrl}`,
          reason: f.exclusionReason || 'marked_intentional_or_excluded',
        });
        continue;
      }
      if (f.severity === 'INFORMATIONAL' || ruleDef?.source_type === 'INFORMATIONAL_OBSERVATION') {
        informationalFindings++;
        continue;
      }
      if (
        f.severity === 'ADVISORY' ||
        f.confidence === 'ADVISORY' ||
        ruleDef?.source_type === 'BUSINESS_OPTIMIZATION_OPPORTUNITY' ||
        ruleDef?.scoring_eligibility === false
      ) {
        advisoryFindings++;
        continue;
      }
      if (f.confidence === 'UNKNOWN' || f.confidence === 'NEEDS_VERIFICATION') {
        unverifiedFindings++;
        exclusions.push({
          kind: 'FINDING',
          target: `${f.issueType}@${f.affectedUrl}`,
          reason: `unverified_confidence:${f.confidence}`,
        });
        continue;
      }
      if (
        f.issueType === 'FETCH_BLOCKED_SUSPECTED' ||
        f.issueType === 'PARSE_OR_RENDER_INCOMPLETE' ||
        f.issueType === 'RENDER_FAILED_OR_BLOCKED' ||
        f.issueType === 'INTENTIONAL_FORM_PREFILL_CANONICAL'
      ) {
        excludedFindings++;
        exclusions.push({
          kind: 'FINDING',
          target: `${f.issueType}@${f.affectedUrl}`,
          reason: 'crawler_limitation_or_expected_behavior',
        });
        continue;
      }
      // Exclude findings targeting excluded utility/non-indexable pages (except confirmed 5xx/redirect loops on live routes)
      if (!eligiblePageUrls.has(f.affectedUrl) && !['SERVER_ERROR_5XX', 'REDIRECT_LOOP'].includes(f.issueType)) {
        excludedFindings++;
        exclusions.push({
          kind: 'FINDING',
          target: `${f.issueType}@${f.affectedUrl}`,
          reason: 'target_page_excluded_from_technical_scoring',
        });
        continue;
      }
      scorableFindings.push(f);
    }

    // Group scorable findings by root cause so one underlying issue cannot double-penalize a page
    const rootCauseGroups = this.grouper.groupFindings(scorableFindings);

    // Map each finding to its assigned rootCauseId
    const findingRootCauseMap = new Map<RawFindingForGrouping, RootCauseGroup>();
    for (const g of rootCauseGroups) {
      for (const child of g.findings) {
        findingRootCauseMap.set(child, g);
      }
    }

    // Per eligible page: take highest penalty per independent root cause, then cap page total at 20
    const pageRootPenalties = new Map<string, Map<string, { penalty: number; ruleId: string; severity: string }>>();
    let confirmedCriticalBlockerCount = 0;

    for (const f of scorableFindings) {
      if (f.severity === 'CRITICAL' && f.confidence === 'CONFIRMED') {
        confirmedCriticalBlockerCount++;
      }
      const group = findingRootCauseMap.get(f);
      const rcId = group?.rootCauseId ?? `RC_${f.issueType}`;
      const baseWeight = UNIFIED_SEVERITY_WEIGHTS[f.severity] ?? 0;
      // Only confirmed/likely findings enter here; confirmed = 100%, likely = 80%
      const confidenceFactor = f.confidence === 'CONFIRMED' ? 1.0 : 0.8;
      const weight = baseWeight * confidenceFactor;

      const byRc = pageRootPenalties.get(f.affectedUrl) ?? new Map();
      const prev = byRc.get(rcId);
      if (!prev || weight > prev.penalty) {
        byRc.set(rcId, { penalty: weight, ruleId: f.issueType, severity: f.severity });
      }
      pageRootPenalties.set(f.affectedUrl, byRc);
    }

    let totalRawPenaltyUnits = 0;
    let totalCappedPenaltyUnits = 0;
    const ruleTotals = new Map<
      string,
      { ruleId: string; rootCauseId: string; severity: string; pages: Set<string>; raw: number; applied: number }
    >();

    for (const [pageUrl, rcMap] of pageRootPenalties.entries()) {
      const entries = Array.from(rcMap.entries());
      const pageRaw = entries.reduce((sum, [, v]) => sum + v.penalty, 0);
      const pageCapped = Math.min(PAGE_PENALTY_CAP, pageRaw);
      const scale = pageRaw > 0 ? pageCapped / pageRaw : 1;

      totalRawPenaltyUnits += pageRaw;
      totalCappedPenaltyUnits += pageCapped;

      for (const [rcId, meta] of entries) {
        const key = `${rcId}::${meta.ruleId}`;
        const existing = ruleTotals.get(key) ?? {
          ruleId: meta.ruleId,
          rootCauseId: rcId,
          severity: meta.severity,
          pages: new Set<string>(),
          raw: 0,
          applied: 0,
        };
        existing.pages.add(pageUrl);
        existing.raw += meta.penalty;
        existing.applied += meta.penalty * scale;
        ruleTotals.set(key, existing);
      }
    }

    const eligiblePagesCount = eligiblePageUrls.size;
    const maxPossiblePenaltyUnits = eligiblePagesCount * PAGE_PENALTY_CAP;

    // Withhold score if crawl coverage is insufficient (0 eligible pages or <10% of >=10 discovered pages)
    let status: 'SCORED' | 'INSUFFICIENT_DATA' = 'SCORED';
    let withheldReason: string | null = null;
    if (eligiblePagesCount === 0) {
      status = 'INSUFFICIENT_DATA';
      withheldReason = 'No eligible primary public pages were cleanly fetched and rendered to calculate a reliable technical health score.';
    } else if (discoveredCount >= 10 && crawlCoverageRatio < 0.1) {
      status = 'INSUFFICIENT_DATA';
      withheldReason = `Crawl coverage (${Math.round(crawlCoverageRatio * 100)}%, ${totalAttemptedPages} of ${discoveredCount} discovered URLs) is below the 10% minimum required for a representative site score.`;
    }

    // Round ONCE!
    const overallScore =
      status === 'SCORED' && maxPossiblePenaltyUnits > 0
        ? Math.max(0, Math.min(100, Math.round(100 * (1 - totalCappedPenaltyUnits / maxPossiblePenaltyUnits))))
        : null;

    // Never give a misleading "Excellent" label when confirmed CRITICAL blockers exist!
    let criticalBlockerCapApplied = false;
    let gradeLabel = 'Insufficient Data';
    if (overallScore !== null) {
      if (overallScore >= 90) {
        if (confirmedCriticalBlockerCount > 0) {
          criticalBlockerCapApplied = true;
          gradeLabel = 'Good (Critical Blockers Present)';
        } else {
          gradeLabel = 'Excellent';
        }
      } else if (overallScore >= 75) {
        gradeLabel = confirmedCriticalBlockerCount > 0 ? 'Needs Attention (Critical Blockers)' : 'Healthy';
      } else if (overallScore >= 55) {
        gradeLabel = 'Needs Improvement';
      } else {
        gradeLabel = 'Critical Attention Required';
      }
    }

    const penaltyByRule: RulePenaltyContribution[] = Array.from(ruleTotals.values())
      .map((r) => ({
        ruleId: r.ruleId,
        rootCauseId: r.rootCauseId,
        severity: r.severity,
        affectedEligiblePages: r.pages.size,
        rawPenaltyUnits: Number(r.raw.toFixed(2)),
        appliedPenaltyUnits: Number(r.applied.toFixed(2)),
        scoreImpactPoints:
          maxPossiblePenaltyUnits > 0 ? Number(((r.applied / maxPossiblePenaltyUnits) * 100).toFixed(2)) : 0,
      }))
      .sort((a, b) => b.appliedPenaltyUnits - a.appliedPenaltyUnits);

    // 8 separated domain subscores
    const subscores = this.computeDomainSubscores({
      overallScore,
      eligiblePagesCount,
      crawlCoverageRatio,
      discoveredCount,
      pages,
      scorableFindings,
      advisoryFindings,
      performance: input.performance,
      businessConversionSignals: input.businessConversionSignals,
    });

    const scoredCritical = scorableFindings.filter((f) => f.severity === 'CRITICAL').length;
    const scoredHigh = scorableFindings.filter((f) => f.severity === 'HIGH').length;
    const scoredMedium = scorableFindings.filter((f) => f.severity === 'MEDIUM').length;
    const scoredLow = scorableFindings.filter((f) => f.severity === 'LOW').length;

    return {
      scoringVersion: UNIFIED_SCORING_VERSION,
      status,
      overallScore,
      gradeLabel,
      withheldReason,
      disclaimer:
        'Reigel Technical Health Score is an internal diagnostic index measuring observable technical SEO hygiene within crawl scope — it is NOT an official Google ranking score.',
      formula: '100 × (1 - Total Capped Penalties / (Eligible Pages × 20)), rounded once',
      weights: { ...UNIFIED_SEVERITY_WEIGHTS },
      maxPenaltyPerPage: PAGE_PENALTY_CAP,
      eligiblePagesCount,
      excludedPagesCount,
      totalAttemptedPages,
      crawlCoverageRatio: Number(crawlCoverageRatio.toFixed(4)),
      totalRawPenaltyUnits: Number(totalRawPenaltyUnits.toFixed(2)),
      totalCappedPenaltyUnits: Number(totalCappedPenaltyUnits.toFixed(2)),
      maxPossiblePenaltyUnits,
      confirmedCriticalBlockerCount,
      criticalBlockerCapApplied,
      subscores,
      rootCauseGroups,
      penaltyByRule,
      exclusions,
      counts: {
        scoredCritical,
        scoredHigh,
        scoredMedium,
        scoredLow,
        totalScoredFindings: scoredCritical + scoredHigh + scoredMedium + scoredLow,
        advisoryFindings,
        informationalFindings,
        excludedFindings,
        unverifiedFindings,
      },
    };
  }

  private pageExclusionReason(p: ScorablePageInput): string | null {
    if (p.fetchFailed) return 'crawler_transport_failure';
    if (p.blockedSuspected) return 'crawler_fetch_refused_unconfirmed';
    if (p.renderUnavailable) return 'render_unavailable';
    if (p.isUtilityRoute) return 'utility_route_excluded';
    if (p.isIntentionalCanonicalVariant) return 'intentional_canonical_variant';
    if (p.pageIntent && EXPECTED_NON_INDEXABLE_INTENTS.has(p.pageIntent as PageIntent)) {
      return `expected_non_indexable_intent:${p.pageIntent}`;
    }
    if (p.statusCode != null && p.statusCode >= 300 && p.statusCode < 400) {
      return 'redirect_status_not_primary_page';
    }
    return null;
  }

  private computeDomainSubscores(ctx: {
    overallScore: number | null;
    eligiblePagesCount: number;
    crawlCoverageRatio: number;
    discoveredCount: number;
    pages: ScorablePageInput[];
    scorableFindings: ScorableFindingInput[];
    advisoryFindings: number;
    performance?: Array<{ lcpMs?: number | null; inpMs?: number | null; cls?: number | null }>;
    businessConversionSignals?: {
      hasPrimaryCta?: boolean;
      hasContactPathway?: boolean;
      hasTrustSignals?: boolean;
    };
  }): DomainSubscores {
    const scoreSubset = (categories: string[]): number | null => {
      if (ctx.eligiblePagesCount === 0 || ctx.overallScore === null) return null;
      const relevant = ctx.scorableFindings.filter((f) => {
        const def = getSeoRuleDefinition(f.issueType);
        return categories.includes(def?.category || f.category || '');
      });
      const perPage = new Map<string, number>();
      for (const f of relevant) {
        const w = (UNIFIED_SEVERITY_WEIGHTS[f.severity] ?? 0) * (f.confidence === 'CONFIRMED' ? 1 : 0.8);
        perPage.set(f.affectedUrl, Math.min(PAGE_PENALTY_CAP, (perPage.get(f.affectedUrl) ?? 0) + w));
      }
      const total = Array.from(perPage.values()).reduce((s, v) => s + v, 0);
      return Math.max(0, Math.min(100, Math.round(100 * (1 - total / (ctx.eligiblePagesCount * PAGE_PENALTY_CAP)))));
    };

    const crawlCoverage =
      ctx.discoveredCount > 0 ? Math.max(0, Math.min(100, Math.round(ctx.crawlCoverageRatio * 100))) : null;

    // Performance subscore ONLY from measured Core Web Vitals (never fabricated from HTML size alone)
    let performanceScore: number | null = null;
    const measuredPerf = (ctx.performance || []).filter(
      (p) => p.lcpMs != null || p.inpMs != null || p.cls != null,
    );
    if (measuredPerf.length > 0) {
      let perfSum = 0;
      for (const p of measuredPerf) {
        let s = 100;
        if (p.lcpMs != null) s -= p.lcpMs > 4000 ? 45 : p.lcpMs > 2500 ? 20 : 0;
        if (p.inpMs != null) s -= p.inpMs > 500 ? 30 : p.inpMs > 200 ? 15 : 0;
        if (p.cls != null) s -= p.cls > 0.25 ? 25 : p.cls > 0.1 ? 10 : 0;
        perfSum += Math.max(0, s);
      }
      performanceScore = Math.round(perfSum / measuredPerf.length);
    }

    let businessConversionReadiness: number | null = null;
    if (ctx.businessConversionSignals) {
      const checks = [
        ctx.businessConversionSignals.hasPrimaryCta,
        ctx.businessConversionSignals.hasContactPathway,
        ctx.businessConversionSignals.hasTrustSignals,
      ].filter((v) => typeof v === 'boolean');
      if (checks.length > 0) {
        const passed = checks.filter(Boolean).length;
        businessConversionReadiness = Math.round((passed / checks.length) * 100);
      }
    }

    return {
      technicalSeoHealth: ctx.overallScore,
      crawlCoverage,
      indexabilityReadiness: scoreSubset(['INDEXABILITY', 'CRAWLABILITY']),
      onPageOptimization: scoreSubset(['ON_PAGE', 'INTERNATIONAL', 'INTERNAL_LINKING']),
      structuredDataReadiness: scoreSubset(['STRUCTURED_DATA', 'SCHEMA']),
      contentOpportunities:
        ctx.eligiblePagesCount > 0
          ? Math.max(0, Math.min(100, Math.round(100 - (ctx.advisoryFindings / Math.max(1, ctx.eligiblePagesCount)) * 15)))
          : null,
      performance: performanceScore,
      businessConversionReadiness,
    };
  }
}
