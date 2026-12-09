import { AuditRulesConfigService } from './audit-rules-config.service';
import { AuditV2ScorerService } from './audit-v2-scorer.service';
import { AuditV2ChecksService } from './audit-v2-checks.service';
import { evaluatePageThresholdsFromConfig } from './page-type-thresholds.util';
import { verifyClaimAgainstCrawl } from './claim-verifier.util';

describe('Audit V2 Phase 2 — Issue-Level Scoring, Caps, Labels, Thresholds, Claim Verifier & New Checks', () => {
  const rulesConfig = new AuditRulesConfigService();
  const scorer = new AuditV2ScorerService(rulesConfig);
  const checks = new AuditV2ChecksService(rulesConfig);

  it('caps one Issue at 12% even if it affects 100% of pages, and caps one category at 35%', () => {
    const oneHugeIssue = scorer.scoreIssues([
      {
        checkId: 'MISSING_H1',
        category: 'CONTENT',
        severity: 'CRITICAL',
        evidenceTier: 'OBSERVED',
        affectedCount: 500,
      },
    ]);
    expect(oneHugeIssue.totalPenalty).toBe(12);
    expect(oneHugeIssue.score).toBe(88);
    expect(oneHugeIssue.issueCapsApplied).toBe(1);

    const categoryFlood = scorer.scoreIssues([
      { checkId: 'C1', category: 'TECHNICAL', severity: 'CRITICAL', evidenceTier: 'OBSERVED', affectedCount: 50 },
      { checkId: 'C2', category: 'TECHNICAL', severity: 'CRITICAL', evidenceTier: 'OBSERVED', affectedCount: 50 },
      { checkId: 'C3', category: 'TECHNICAL', severity: 'CRITICAL', evidenceTier: 'OBSERVED', affectedCount: 50 },
      { checkId: 'C4', category: 'TECHNICAL', severity: 'CRITICAL', evidenceTier: 'OBSERVED', affectedCount: 50 },
    ]);
    expect(categoryFlood.categoryPenalties.TECHNICAL).toBe(35);
    expect(categoryFlood.categoryCapsApplied).toBe(1);
    expect(categoryFlood.score).toBe(65);
  });

  it('never labels a score < 50 as "D · Critical Fixes" when there are 0 Critical Issues', () => {
    const lowScoreNoCriticals = scorer.scoreIssues([
      { checkId: 'T1', category: 'TECHNICAL', severity: 'HIGH', evidenceTier: 'OBSERVED', affectedCount: 10 },
      { checkId: 'T2', category: 'TECHNICAL', severity: 'HIGH', evidenceTier: 'OBSERVED', affectedCount: 10 },
      { checkId: 'T3', category: 'TECHNICAL', severity: 'HIGH', evidenceTier: 'OBSERVED', affectedCount: 10 },
      { checkId: 'L1', category: 'LINKS', severity: 'HIGH', evidenceTier: 'OBSERVED', affectedCount: 10 },
      { checkId: 'L2', category: 'LINKS', severity: 'HIGH', evidenceTier: 'OBSERVED', affectedCount: 10 },
      { checkId: 'L3', category: 'LINKS', severity: 'HIGH', evidenceTier: 'OBSERVED', affectedCount: 10 },
      { checkId: 'C1', category: 'CONTENT', severity: 'HIGH', evidenceTier: 'OBSERVED', affectedCount: 10 },
    ]);
    expect(lowScoreNoCriticals.score).toBeLessThan(50);
    expect(lowScoreNoCriticals.criticalIssues).toBe(0);
    expect(lowScoreNoCriticals.label).toBe('D · Major Improvements Needed');
    expect(lowScoreNoCriticals.label).not.toContain('Critical Fixes');
  });

  it('applies page_type thin-content thresholds strictly from config/audit_rules.yaml', () => {
    const contact = evaluatePageThresholdsFromConfig(rulesConfig, 'https://aivaenterprises.com/contact', 75);
    const article = evaluatePageThresholdsFromConfig(rulesConfig, 'https://aivaenterprises.com/blog/valves', 200);
    expect(contact.pageType).toBe('contact');
    expect(contact.isThinContent).toBe(false);
    expect(article.pageType).toBe('article');
    expect(article.isThinContent).toBe(true);
  });

  it('detects AIVA defects: dead footer # links, cards without anchors, logo-as-H1, personal LinkedIn, orphan click-handler note, and apex<->www 200', () => {
    const html = `
      <html><body>
        <header><h1><a href="/"><img src="/logo.png" alt="Aiva"/></a></h1></header>
        <div class="card" onclick="go('/products/valves')">Industrial Valves</div>
        <footer>
          <a href="#">Privacy Policy</a>
          <a href="javascript:void(0)">Terms</a>
          <a href="https://www.linkedin.com/in/founder-aiva">LinkedIn</a>
        </footer>
      </body></html>
    `;
    const findings = checks.evaluatePageDomChecks({
      url: 'https://aivaenterprises.com/products/valves',
      html,
      incomingAnchorsInRenderedDom: 0,
      hasClickHandlerNavigation: true,
    });

    const ids = findings.map((f) => f.checkId);
    expect(ids).toEqual(
      expect.arrayContaining([
        'DEAD_FOOTER_OR_NAV_LINKS',
        'CARDS_WITHOUT_ANCHORS',
        'LOGO_AS_H1',
        'SOCIAL_PROFILE_TYPE',
        'ORPHAN_PAGE',
      ]),
    );
    const orphan = findings.find((f) => f.checkId === 'ORPHAN_PAGE');
    expect(orphan?.explanation).toMatch(/click handlers/i);

    const apexFinding = checks.evaluateApexWwwRedirect({
      apexUrl: 'https://aivaenterprises.com/',
      wwwUrl: 'https://www.aivaenterprises.com/',
      apexStatusCode: 200,
      wwwStatusCode: 200,
    });
    expect(apexFinding?.checkId).toBe('APEX_WWW_REDIRECT');
    expect(apexFinding?.severity).toBe('HIGH');
  });

  it('rejects banned phrases, missing evidence_refs, and suggestions for links that already exist', () => {
    const existingLinks = new Set(['https://aivaenterprises.com/products/valves']);
    const bad = verifyClaimAgainstCrawl(rulesConfig, {
      text: 'This page is invisible to Google; add a homepage link to it.',
      evidenceTier: 'OBSERVED',
      evidenceRefs: [],
      existingInternalLinks: existingLinks,
      suggestedTargetUrl: 'https://aivaenterprises.com/products/valves',
    });
    expect(bad.valid).toBe(false);
    expect(bad.violations.length).toBeGreaterThanOrEqual(3);
  });
});
