import { validateWebsiteAuditReport } from './report-validation';
const report = (overrides: Record<string, unknown> = {}): any => ({
  facts: { site: { healthScore: null }, health: { status: 'INSUFFICIENT_DATA' }, problems: [], problemsBySeverity: {}, ...overrides }, analysis: null,
});
describe('production report adapter', () => {
  it('rejects AIVA-style 35/35 readable coverage paired with a below-90% suppression reason', () => {
    expect(validateWebsiteAuditReport(report({
      health: { status: 'INSUFFICIENT_DATA', insufficientDataReason: 'Less than 90% of discovered pages were analysed' },
      reconciliation: { discovered: 35, successful: 35 },
    })).violations).toEqual(expect.arrayContaining([expect.objectContaining({ checkId: 'CONTRADICTORY_COVERAGE_SUPPRESSION' })]));
  });
  it('rejects missing deterministic facts', () => {
    expect(validateWebsiteAuditReport({} as any)).toMatchObject({status:'FAILED_VALIDATION',passed:false});
  });
  it('rejects a numeric score in an incomplete report', () => {
    expect(validateWebsiteAuditReport(report({site:{healthScore:81}})).violations).toEqual(expect.arrayContaining([expect.objectContaining({checkId:'SCORE_ON_INCOMPLETE_AUDIT'})]));
  });
  it('counts each member severity for urgent headline validation', () => {
    expect(validateWebsiteAuditReport(report({ problems:[{issueType:'MISSING_TITLE',severity:'HIGH',severityCounts:{HIGH:1,LOW:1},pages:2,exampleUrls:[]}], problemsBySeverity:{HIGH:1,LOW:1} })).passed).toBe(true);
  });
  it('rejects an urgent headline inconsistent with its findings', () => {
    expect(validateWebsiteAuditReport(report({problemsBySeverity:{HIGH:3}})).passed).toBe(false);
  });
});
