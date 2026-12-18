import type { WebsiteAuditReport } from './audit-report.service';
import { validateReport } from './report-linter';

/** Adapt persisted facts without allowing AI prose to supply any counts. */
export function validateWebsiteAuditReport(report: WebsiteAuditReport) {
  const facts = report?.facts;
  if (!facts || !Array.isArray(facts.problems) || !facts.problemsBySeverity) {
    return { passed: false, status: 'FAILED_VALIDATION' as const, violations: [{ checkId: 'MISSING_REPORT_FACTS', severity: 'ERROR' as const, message: 'Stored report lacks required deterministic facts.' }] };
  }
  const observed = facts.reconciliation;
  if (facts.health?.status === 'INSUFFICIENT_DATA' &&
      /less than 90% of discovered pages were analysed/i.test(facts.health.insufficientDataReason ?? '') &&
      observed && observed.discovered > 0 && observed.successful / observed.discovered >= 0.9) {
    return { passed: false, status: 'FAILED_VALIDATION' as const, violations: [{
      checkId: 'CONTRADICTORY_COVERAGE_SUPPRESSION', severity: 'ERROR' as const,
      message: `${observed.successful} readable of ${observed.discovered} discovered URLs contradicts the stated below-90% coverage reason.`,
    }] };
  }
  const findings = facts.problems.flatMap(problem => Object.entries(
    problem.severityCounts ?? { [problem.severity]: problem.findingOccurrences ?? problem.pages },
  ).map(([severity, count]) => ({
    issueType: problem.issueType,
    severity,
    affectedCount: count,
    affectedUrls: problem.fullUrls ?? problem.exampleUrls,
  })));
  return validateReport({
    status: facts.health?.status === 'INSUFFICIENT_DATA' ? 'INCOMPLETE' : 'COMPLETE',
    score: facts.site?.healthScore ?? null,
    reconciliation: facts.reconciliation,
    findings,
    headlineUrgentCount: (facts.problemsBySeverity.CRITICAL ?? 0) + (facts.problemsBySeverity.HIGH ?? 0),
    scope: {
      searchConsoleConnected: facts.scope?.searchConsoleConnected,
      analyticsConnected: facts.scope?.analyticsConnected,
      hasGscData: (facts.scope?.searchConsoleRowCount ?? 0) > 0,
      hasGa4Data: (facts.scope?.analyticsRowCount ?? 0) > 0,
    },
    quickWins: report.analysis?.quickWins.map(text => ({ text })),
  });
}
