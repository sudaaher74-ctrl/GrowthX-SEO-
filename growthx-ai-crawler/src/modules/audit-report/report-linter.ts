import {
  SEVERITY_WEIGHTS,
  estimatePixelWidth,
  TITLE_MAX_PX,
  isUtilityOrParameterizedUrl,
  type IssueSeverity,
} from '../../config/issueRules';

export interface LinterViolation {
  checkId: string;
  severity: 'ERROR' | 'WARNING';
  message: string;
}

export interface ReportLintResult {
  passed: boolean;
  status: 'PASSED' | 'FAILED_VALIDATION';
  violations: LinterViolation[];
}

export interface LintableReport {
  status?: 'COMPLETE' | 'INCOMPLETE' | 'FAILED_VALIDATION';
  grade?: string | null;
  score?: number | null;
  crawlStartedAt?: string | null;
  crawlFinishedAt?: string | null;
  scope?: {
    searchConsoleConnected?: boolean;
    hasGscData?: boolean;
    analyticsConnected?: boolean;
    hasGa4Data?: boolean;
    limitationsMentionNoGsc?: boolean;
  } | null;
  reconciliation?: {
    attempted: number;
    successful: number;
    redirected: number;
    blocked: number;
    errored: number;
    unreachable: number;
    indexable: number;
    nonIndexable: number;
    indexabilityUnknown: number;
  } | null;
  failedUrls?: string[];
  findings?: Array<{
    issueType: string;
    severity: string;
    weight?: number;
    affectedUrls?: string[];
    affectedCount?: number;
  }>;
  headlineUrgentCount?: number;
  quickWins?: Array<{ text: string; url?: string; issueType?: string }>;
  timestamps?: string[];
  previousSchemaCoveragePct?: number | null;
  currentSchemaCoveragePct?: number | null;
  siteChangedFlagged?: boolean;
  nonIndexableReasonsRecorded?: number;
  hasExplicitExclusionNote?: boolean;
  perUrlEvidenceChecks?: Array<{ url: string; displayedValue: string; storedValue: string }>;
  suggestedTitles?: string[];
  contentIdeaTargets?: Array<{ url: string; indexability?: string; statusCode?: number }>;
  medianWords?: number | null;
  pctSubstantialWords?: number | null;
  thinContentCount?: number | null;
  proseSentences?: string[];
  unnamedUnfetchedCount?: number;
  businessCategory?: string | null;
  hasProductOrServiceEvidence?: boolean;
}

export function validateReport(report: LintableReport): ReportLintResult {
  const violations: LinterViolation[] = [];

  // 1. Population reconciliation
  const r = report.reconciliation;
  if (r) {
    const idxSum = r.indexable + r.nonIndexable + r.indexabilityUnknown;
    if (idxSum !== r.attempted) {
      violations.push({
        checkId: 'RECONCILIATION_INDEXABILITY',
        severity: 'ERROR',
        message: `indexable (${r.indexable}) + nonIndexable (${r.nonIndexable}) + unknown (${r.indexabilityUnknown}) = ${idxSum} != attempted (${r.attempted}).`,
      });
    }
    const fetchSum = r.successful + r.redirected + r.blocked + r.errored + r.unreachable;
    if (fetchSum !== r.attempted) {
      violations.push({
        checkId: 'RECONCILIATION_FETCH',
        severity: 'ERROR',
        message: `Fetch outcomes (${fetchSum}) != attempted (${r.attempted}).`,
      });
    }
  }

  // 2 & 3. Headline counts & severity-weight parity
  if (Array.isArray(report.findings)) {
    for (const f of report.findings) {
      const sev = (f.severity || '').toUpperCase() as IssueSeverity;
      const expectedWeight = SEVERITY_WEIGHTS[sev];
      if (f.weight != null && expectedWeight != null && f.weight !== expectedWeight) {
        violations.push({
          checkId: 'SEVERITY_WEIGHT_MISMATCH',
          severity: 'ERROR',
          message: `Finding ${f.issueType} has severity ${sev} (expected weight ${expectedWeight}) but weight ${f.weight}.`,
        });
      }
    }
    if (report.headlineUrgentCount != null) {
      const recomputedUrgent = report.findings
        .filter((f) => ['CRITICAL', 'HIGH'].includes((f.severity || '').toUpperCase()))
        .reduce((acc, f) => acc + (f.affectedCount ?? 1), 0);
      if (recomputedUrgent !== report.headlineUrgentCount) {
        violations.push({
          checkId: 'HEADLINE_URGENT_MISMATCH',
          severity: 'ERROR',
          message: `Headline urgent count (${report.headlineUrgentCount}) != recomputed (${recomputedUrgent}).`,
        });
      }
    }
  }

  // 4. Search Console / GA4 state consistency
  if (report.scope) {
    if (report.scope.searchConsoleConnected && report.scope.hasGscData === false) {
      violations.push({
        checkId: 'GSC_CONNECTED_NO_DATA',
        severity: 'ERROR',
        message: 'Search Console marked Connected while report has no GSC metrics/data.',
      });
    }
    if (report.scope.searchConsoleConnected && report.scope.limitationsMentionNoGsc) {
      violations.push({
        checkId: 'GSC_COVER_LIMITATIONS_CONFLICT',
        severity: 'ERROR',
        message: 'Cover shows Search Console Connected while limitations state Search Console is unavailable.',
      });
    }
  }

  // 5 & 10. Quick wins cannot reference failed URLs without "unverified" or contradict appendix findings
  const failedSet = new Set((report.failedUrls ?? []).map((u) => u.toLowerCase()));
  const longMetaUrls = new Set(
    (report.findings ?? [])
      .filter((f) => f.issueType === 'LONG_META_DESCRIPTION')
      .flatMap((f) => f.affectedUrls ?? [])
      .map((u) => u.toLowerCase()),
  );
  for (const qw of report.quickWins ?? []) {
    const urlLower = (qw.url || '').toLowerCase();
    if (urlLower && failedSet.has(urlLower) && !/unverified/i.test(qw.text)) {
      violations.push({
        checkId: 'QUICK_WIN_FAILED_URL',
        severity: 'ERROR',
        message: `Quick win references failed URL (${qw.url}) without "unverified" label.`,
      });
    }
    if (
      urlLower &&
      longMetaUrls.has(urlLower) &&
      /\b(?:expand|lengthen|at least 150)\b.{0,40}\bmeta/i.test(qw.text)
    ) {
      violations.push({
        checkId: 'QUICK_WIN_CONTRADICTS_APPENDIX',
        severity: 'ERROR',
        message: `Quick win tells user to expand meta description on ${qw.url}, which is flagged as LONG_META_DESCRIPTION.`,
      });
    }
  }

  if (report.status === 'INCOMPLETE' && report.score != null) {
    violations.push({ checkId: 'SCORE_ON_INCOMPLETE_AUDIT', severity: 'ERROR', message: 'Incomplete audits must not publish a numeric score.' });
  }

  // 6. No grade when status is INCOMPLETE
  if (report.status === 'INCOMPLETE' && report.grade && !/^incomplete|n\/a$/i.test(report.grade)) {
    violations.push({
      checkId: 'GRADE_ON_INCOMPLETE_AUDIT',
      severity: 'ERROR',
      message: `Incomplete audit must not emit grade "${report.grade}".`,
    });
  }

  // 7. No grade A/B when non-indexable share > 10%
  if (r && r.attempted > 0) {
    const nonIdxShare = r.nonIndexable / r.attempted;
    if (nonIdxShare > 0.1 && report.grade && /^[AB]\+?$/i.test(report.grade)) {
      violations.push({
        checkId: 'HIGH_GRADE_DESPITE_NON_INDEXABLE',
        severity: 'ERROR',
        message: `Grade ${report.grade} issued despite ${(nonIdxShare * 100).toFixed(1)}% non-indexable pages.`,
      });
    }
  }

  // 8. Timestamp bounds
  if (report.crawlStartedAt && report.crawlFinishedAt && Array.isArray(report.timestamps)) {
    const startMs = Date.parse(report.crawlStartedAt);
    const endMs = Date.parse(report.crawlFinishedAt);
    for (const ts of report.timestamps) {
      const ms = Date.parse(ts);
      if (!Number.isNaN(ms) && (ms < startMs || ms > endMs)) {
        violations.push({
          checkId: 'TIMESTAMP_OUT_OF_BOUNDS',
          severity: 'ERROR',
          message: `Timestamp ${ts} falls outside [${report.crawlStartedAt}, ${report.crawlFinishedAt}].`,
        });
      }
    }
  }

  // 10. Schema coverage regression (> 30 percentage point drop vs previous run)
  if (
    report.previousSchemaCoveragePct != null &&
    report.currentSchemaCoveragePct != null &&
    !report.siteChangedFlagged &&
    report.previousSchemaCoveragePct - report.currentSchemaCoveragePct > 30
  ) {
    violations.push({
      checkId: 'SCHEMA_COVERAGE_REGRESSION',
      severity: 'ERROR',
      message: `Schema coverage dropped from ${report.previousSchemaCoveragePct}% to ${report.currentSchemaCoveragePct}% (>30pp regression) without siteChangedFlagged.`,
    });
  }

  // 11. Non-indexable pages must have stored reasons
  if (r && r.nonIndexable > 0 && report.nonIndexableReasonsRecorded === 0) {
    violations.push({
      checkId: 'NON_INDEXABLE_WITHOUT_REASON',
      severity: 'ERROR',
      message: `${r.nonIndexable} pages marked non-indexable with 0 stored reasons.`,
    });
  }

  // 12. Per-URL evidence parity
  for (const ev of report.perUrlEvidenceChecks ?? []) {
    if (ev.displayedValue !== ev.storedValue) {
      violations.push({
        checkId: 'EVIDENCE_URL_MISMATCH',
        severity: 'ERROR',
        message: `Displayed evidence for ${ev.url} ("${ev.displayedValue}") != stored value ("${ev.storedValue}").`,
      });
    }
  }

  // 13. Suggested copy must pass report's own pixel-width rules
  for (const t of report.suggestedTitles ?? []) {
    if (estimatePixelWidth(t, 20) > TITLE_MAX_PX) {
      violations.push({
        checkId: 'SUGGESTED_COPY_FAILS_RULES',
        severity: 'ERROR',
        message: `Suggested title "${t.slice(0, 40)}..." exceeds ${TITLE_MAX_PX}px.`,
      });
    }
  }

  // 14. Content idea targets must be indexable, non-utility, non-param, 200
  for (const ci of report.contentIdeaTargets ?? []) {
    if (
      isUtilityOrParameterizedUrl(ci.url) ||
      (ci.indexability && ci.indexability !== 'INDEXABLE') ||
      (ci.statusCode != null && ci.statusCode !== 200)
    ) {
      violations.push({
        checkId: 'CONTENT_IDEA_INVALID_TARGET',
        severity: 'ERROR',
        message: `Content idea targets invalid URL ${ci.url} (indexability=${ci.indexability}, status=${ci.statusCode}).`,
      });
    }
  }

  // 15. High finding or quick win on a utility page
  for (const f of report.findings ?? []) {
    if (['CRITICAL', 'HIGH'].includes((f.severity || '').toUpperCase())) {
      for (const u of f.affectedUrls ?? []) {
        if (isUtilityOrParameterizedUrl(u)) {
          violations.push({
            checkId: 'UTILITY_PAGE_HIGH_OR_QUICK_WIN',
            severity: 'ERROR',
            message: `High/Critical finding ${f.issueType} targets utility/parameter URL ${u}.`,
          });
        }
      }
    }
  }

  // 16. Broken / lowercase sentence fragments in non-template prose
  for (const s of report.proseSentences ?? []) {
    const trimmed = s.trim();
    if (trimmed && /^[a-z]/.test(trimmed)) {
      violations.push({
        checkId: 'BROKEN_COPY_FRAGMENT',
        severity: 'ERROR',
        message: `Prose sentence starts lowercase: "${trimmed.slice(0, 50)}".`,
      });
    }
  }

  // 17. Unnamed unfetched URLs
  if ((report.unnamedUnfetchedCount ?? 0) > 0) {
    violations.push({
      checkId: 'UNNAMED_UNFETCHED_URLS',
      severity: 'ERROR',
      message: `${report.unnamedUnfetchedCount} discovered-but-not-fetched URLs lack an exclusion reason.`,
    });
  }

  // 18. Generic "Business Services" while product/service evidence exists
  if (report.businessCategory === 'Business Services' && report.hasProductOrServiceEvidence) {
    violations.push({
      checkId: 'GENERIC_BUSINESS_SERVICES',
      severity: 'ERROR',
      message: 'Business category defaulted to "Business Services" despite product/service evidence.',
    });
  }

  const passed = violations.filter((v) => v.severity === 'ERROR').length === 0;
  return {
    passed,
    status: passed ? 'PASSED' : 'FAILED_VALIDATION',
    violations,
  };
}
