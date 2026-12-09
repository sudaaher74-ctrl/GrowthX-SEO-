import { AuditRulesConfigService } from './audit-rules-config.service';
import { ApplicabilityGateService } from './applicability-gate.service';
import { AuditV2ScorerService } from './audit-v2-scorer.service';
import { BusinessClassifierService } from './business-classifier.service';
import { GeminiCardPipelineService } from './gemini-card-pipeline.service';
import { AuditV2ReportService } from './audit-v2-report.service';
import {
  classifyDuplicateTagIssue,
  evaluateIntentionalNoindex,
  evaluateUtilityRoutesAdvisory,
  filterRealQuickWins,
  groupClientSideJsRootCause,
  guardExistingContentRecommendation,
  guardSensitiveSectorClaims,
  lintReportConsistency,
} from './milquufresh-guards.util';

describe('Audit V2 — milquufresh.in Golden Fixture & 11 Additional Guards', () => {
  const rulesConfig = new AuditRulesConfigService();
  const prismaMock: any = {
    solutionCardCache: { findUnique: jest.fn().mockResolvedValue(null) },
  };
  const classifier = new BusinessClassifierService(prismaMock, rulesConfig);
  const applicability = new ApplicabilityGateService(rulesConfig);
  const scorer = new AuditV2ScorerService(rulesConfig);
  const pipeline = new GeminiCardPipelineService(prismaMock, rulesConfig);
  const reportService = new AuditV2ReportService(prismaMock, rulesConfig, classifier, applicability, scorer, pipeline);

  it('milquufresh.in fixture: ecommerce Offer High, identical duplicate tags Medium grouped, no duplicate area/blog creation, glass-bottle noindex High confirm intent, zero placeholders, food claim guard', async () => {
    const cls = classifier.classify({
      domain: 'milquufresh.in',
      htmlSamples: [
        '<script src="/_next/static/app.js"></script><button>Add to cart</button><span>₹110</span><a href="/checkout">Checkout</a><p>Fresh A2 Cow Milk delivery in Pune & Wakad</p>',
      ],
      urls: [
        'https://milquufresh.in/',
        'https://milquufresh.in/products/a2-cow-milk',
        'https://milquufresh.in/delivery-areas/pune',
        'https://milquufresh.in/blog/a2-milk-benefits',
        'https://milquufresh.in/glass-bottle-packaging',
        'https://milquufresh.in/cart',
      ],
      totalPages: 25,
    });
    expect(cls.businessType).toBe('ecommerce');

    // 1. Offer schema High when visible price exists
    const offerGate = applicability.evaluate('SCHEMA_PRODUCT_OFFERS', {
      businessType: 'ecommerce',
      visiblePriceOnPage: true,
    });
    expect(offerGate.severity).toBe('HIGH');

    // 2. Identical duplicate tags -> MEDIUM + "client-side head injection" grouped into ONE issue
    const dupMeta = classifyDuplicateTagIssue(['Milquu Fresh Milk', 'Milquu Fresh Milk']);
    expect(dupMeta.severity).toBe('MEDIUM');
    expect(dupMeta.groupedIntoOne).toBe(true);
    expect(dupMeta.rootCause).toBe('client-side head injection');

    // 3. Existing-content guard prevents "create area pages" & existing blog topics
    const existingPages = [
      { url: 'https://milquufresh.in/delivery-areas/pune', title: 'Milk Delivery Areas in Pune', h1: ['Pune Delivery Areas'] },
      { url: 'https://milquufresh.in/blog/a2-milk-benefits', title: 'A2 Milk Benefits', h1: ['A2 Milk Benefits'] },
    ];
    const areaCheck = guardExistingContentRecommendation('Pune delivery areas', existingPages);
    expect(areaCheck.action).toBe('IMPROVE_EXISTING');
    expect(areaCheck.matchedUrl).toBe('https://milquufresh.in/delivery-areas/pune');

    const blogCheck = guardExistingContentRecommendation('A2 milk benefits', existingPages);
    expect(blogCheck.action).toBe('IMPROVE_EXISTING');

    // 4. Utility routes excluded from scoring, single advisory emitted
    const utilAdv = evaluateUtilityRoutesAdvisory(['https://milquufresh.in/cart', 'https://milquufresh.in/checkout']);
    expect(utilAdv?.severity).toBe('ADVISORY');
    expect(utilAdv?.affectedCount).toBe(2);

    // 5. glass-bottle noindex linked from nav -> HIGH "confirm intent"
    const glassNoindex = evaluateIntentionalNoindex({
      url: 'https://milquufresh.in/glass-bottle-packaging',
      isNoindexed: true,
      linkedFromHomeOrNav: true,
      matchesRecommendedKeyword: true,
    });
    expect(glassNoindex?.severity).toBe('HIGH');
    expect(glassNoindex?.title).toMatch(/confirm intent/i);

    // 6. Food sector claim guard
    const claimCheck = guardSensitiveSectorClaims({
      sector: 'food',
      copyText: 'Our FSSAI certified milk cures immunity issues.',
      verifiedSiteClaims: ['Fresh A2 Cow Milk'],
    });
    expect(claimCheck.needsOwnerReview).toBe(true);
    expect(claimCheck.text).toContain('[needs owner review]');

    // 7. Assemble report and pass consistency + placeholder + quick-win + JS-root-cause checks
    const report = await reportService.assembleReport({
      projectId: 'proj_milquu',
      crawlJobId: 'job_milquu',
      classification: cls,
      siteFacts: {
        domain: 'milquufresh.in',
        brand: 'Milquu Fresh',
        industry: 'Fresh Dairy Delivery',
        businessType: cls.businessType,
        platform: cls.platform,
        products: ['A2 Cow Milk'],
        certifications: [],
        existingLinksSample: ['https://milquufresh.in/'],
      },
      rawIssues: [
        {
          checkId: 'SCHEMA_PRODUCT_OFFERS',
          title: 'Offer schema missing',
          category: 'SCHEMA',
          severity: 'HIGH',
          evidenceTier: 'OBSERVED',
          affectedCount: 4,
          affectedUrls: ['https://milquufresh.in/products/a2-cow-milk'],
          evidence: '₹110 visible without Offer schema',
          evidenceRefs: [{ url: 'https://milquufresh.in/products/a2-cow-milk', selectorOrField: 'json-ld', observedValue: 'none' }],
          visiblePriceOnPage: true,
        },
        {
          checkId: 'DUPLICATE_META_DESCRIPTION',
          title: 'Duplicate meta description',
          category: 'CONTENT',
          severity: 'MEDIUM',
          evidenceTier: 'OBSERVED',
          affectedCount: 10,
          affectedUrls: ['https://milquufresh.in/'],
          evidence: 'client-side head injection',
          evidenceRefs: [{ url: 'https://milquufresh.in/', selectorOrField: 'meta[name=description]', observedValue: 'identical' }],
        },
      ],
      searchConsoleConnected: true,
      couldNotVerify: [],
    });

    const lint = lintReportConsistency(report);
    expect(lint.valid).toBe(true);

    const jsRoot = groupClientSideJsRootCause(report.solutionCards, true);
    expect(jsRoot.rootCauseIssue?.issue_id).toBe('CLIENT_SIDE_JS_RENDERING');
    expect(jsRoot.linkedCheckIds).toContain('DUPLICATE_META_DESCRIPTION');

    const quickWins = filterRealQuickWins(report.solutionCards);
    expect(quickWins.every((q) => q.effort === 'low' && q.impact !== 'low')).toBe(true);
  });
});
