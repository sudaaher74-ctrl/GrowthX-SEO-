import { SEVERITY_WEIGHTS, type IssueSeverity } from '../../config/issueRules';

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

  const passed = violations.filter((v) => v.severity === 'ERROR').length === 0;
  return {
    passed,
    status: passed ? 'PASSED' : 'FAILED_VALIDATION',
    violations,
  };
}
