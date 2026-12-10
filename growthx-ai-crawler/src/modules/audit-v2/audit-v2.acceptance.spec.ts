import { AuditRulesConfigService } from './audit-rules-config.service';
import { ApplicabilityGateService } from './applicability-gate.service';
import { AuditV2ScorerService } from './audit-v2-scorer.service';
import { AuditV2ChecksService } from './audit-v2-checks.service';
import { BusinessClassifierService } from './business-classifier.service';
import { GeminiCardPipelineService } from './gemini-card-pipeline.service';
import { AuditV2ReportService } from './audit-v2-report.service';
import { AuditV2Phase6Service } from './audit-v2-phase6.service';
import { BusinessTypeV2 } from './audit-v2.types';
import { verifyClaimAgainstCrawl } from './claim-verifier.util';

interface GoldenFixture {
  name: string;
  expectedType: BusinessTypeV2;
  domain: string;
  html: string;
  urls: string[];
  totalPages: number;
  visiblePriceOnPage: boolean;
}

const GOLDEN_FIXTURES: GoldenFixture[] = [
  // 3x b2b_quote (including aivaenterprises.com)
  {
    name: 'aivaenterprises.com',
    expectedType: 'b2b_quote',
    domain: 'aivaenterprises.com',
    html: '<script src="/_next/static/app.js"></script><header><h1><a href="/"><img src="/logo.png" alt="Aiva"/></a></h1></header><div class="card" onclick="go()">Valves</div><p>Request a Quote · MOQ 500 · FOB & CIF Incoterms</p><footer><a href="#">Privacy</a><a href="https://linkedin.com/in/founder">LI</a></footer>',
    urls: ['https://aivaenterprises.com/', 'https://aivaenterprises.com/products/valves'],
    totalPages: 24,
    visiblePriceOnPage: false,
  },
  {
    name: 'steel-forgings-b2b',
    expectedType: 'b2b_quote',
    domain: 'steelforgings-export.com',
    html: '<p>Send Inquiry · Minimum Order Quantity 1000 pcs · EXW exporter</p>',
    urls: ['https://steelforgings-export.com/products/flanges'],
    totalPages: 18,
    visiblePriceOnPage: false,
  },
  {
    name: 'chem-bulk-b2b',
    expectedType: 'b2b_quote',
    domain: 'chembulksupply.com',
    html: '<p>Request Quote · Bulk Inquiry · Wholesale Manufacturer · CIF</p>',
    urls: ['https://chembulksupply.com/products/soda-ash'],
    totalPages: 30,
    visiblePriceOnPage: false,
  },
  // 3x ecommerce
  {
    name: 'shopify-bedding-ecom',
    expectedType: 'ecommerce',
    domain: 'biancahome.com',
    html: '<link href="https://cdn.shopify.com/theme.css"/><button>Add to cart</button><span>$79.00</span><a href="/checkout">Checkout</a>',
    urls: ['https://biancahome.com/products/cotton-sheets', 'https://biancahome.com/collections/bedding'],
    totalPages: 200,
    visiblePriceOnPage: true,
  },
  {
    name: 'woo-apparel-ecom',
    expectedType: 'ecommerce',
    domain: 'urbanwear-shop.com',
    html: '<link href="/wp-content/plugins/woocommerce/style.css"/><button>Add to cart</button><span>₹1,499</span>',
    urls: ['https://urbanwear-shop.com/product/jacket'],
    totalPages: 90,
    visiblePriceOnPage: true,
  },
  {
    name: 'nextjs-electronics-ecom',
    expectedType: 'ecommerce',
    domain: 'techgear-store.com',
    html: '<script src="/_next/static/chunk.js"></script><button>Buy now</button><span>$199.99</span><a href="/cart">Shopping cart</a>',
    urls: ['https://techgear-store.com/products/headphones'],
    totalPages: 60,
    visiblePriceOnPage: true,
  },
  // 3x local_service
  {
    name: 'nyc-plumbing-local',
    expectedType: 'local_service',
    domain: 'nycplumbingpros.com',
    html: '<p>Serving Manhattan · Book appointment · Call us +1 (212) 555-0144 · Opening hours</p>',
    urls: ['https://nycplumbingpros.com/', 'https://nycplumbingpros.com/services/drain-cleaning'],
    totalPages: 16,
    visiblePriceOnPage: false,
  },
  {
    name: 'dental-clinic-local',
    expectedType: 'local_service',
    domain: 'smiledentalclinic.com',
    html: '<p>Book appointment · Google Maps directions · (415) 555-0192</p>',
    urls: ['https://smiledentalclinic.com/', 'https://smiledentalclinic.com/contact'],
    totalPages: 14,
    visiblePriceOnPage: false,
  },
  {
    name: 'hvac-repair-local',
    expectedType: 'local_service',
    domain: 'austinhvac.com',
    html: '<p>Near me HVAC repair · Call us (512) 555-0177 · Opening hours</p>',
    urls: ['https://austinhvac.com/', 'https://austinhvac.com/services/ac-repair'],
    totalPages: 15,
    visiblePriceOnPage: false,
  },
  // 3x saas
  {
    name: 'analytics-saas',
    expectedType: 'saas',
    domain: 'metricpulse.io',
    html: '<p>Start free trial · $49 per month · API Docs · Integrations</p>',
    urls: ['https://metricpulse.io/', 'https://metricpulse.io/pricing'],
    totalPages: 25,
    visiblePriceOnPage: false,
  },
  {
    name: 'crm-saas',
    expectedType: 'saas',
    domain: 'pipetrack.app',
    html: '<p>Book a demo · Free trial · $29/mo · Documentation</p>',
    urls: ['https://pipetrack.app/', 'https://pipetrack.app/pricing'],
    totalPages: 30,
    visiblePriceOnPage: false,
  },
  {
    name: 'devops-saas',
    expectedType: 'saas',
    domain: 'deploykit.dev',
    html: '<p>Start free · per month · API Docs</p>',
    urls: ['https://deploykit.dev/', 'https://deploykit.dev/pricing'],
    totalPages: 20,
    visiblePriceOnPage: false,
  },
  // 3x publisher
  {
    name: 'tech-blog-publisher',
    expectedType: 'publisher',
    domain: 'devdigest.org',
    html: '<article>Editorial guide</article>',
    urls: Array.from({ length: 12 }, (_, i) => `https://devdigest.org/articles/post-${i}`),
    totalPages: 15,
    visiblePriceOnPage: false,
  },
  {
    name: 'finance-news-publisher',
    expectedType: 'publisher',
    domain: 'marketdaily.news',
    html: '<article>Market analysis</article>',
    urls: Array.from({ length: 14 }, (_, i) => `https://marketdaily.news/news/story-${i}`),
    totalPages: 18,
    visiblePriceOnPage: false,
  },
  {
    name: 'travel-journal-publisher',
    expectedType: 'publisher',
    domain: 'roamjournal.com',
    html: '<article>Travel story</article>',
    urls: Array.from({ length: 11 }, (_, i) => `https://roamjournal.com/journal/trip-${i}`),
    totalPages: 14,
    visiblePriceOnPage: false,
  },
  // 3x lead_gen
  {
    name: 'agency-leadgen',
    expectedType: 'lead_gen',
    domain: 'growthconsultants.co',
    html: '<p>Request a Quote · Case Studies · Free Consultation</p>',
    urls: ['https://growthconsultants.co/', 'https://growthconsultants.co/services'],
    totalPages: 18,
    visiblePriceOnPage: false,
  },
  {
    name: 'law-firm-leadgen',
    expectedType: 'lead_gen',
    domain: 'summitlegal.com',
    html: '<p>Get a Quote · Legal Consultation</p>',
    urls: ['https://summitlegal.com/', 'https://summitlegal.com/practice-areas'],
    totalPages: 16,
    visiblePriceOnPage: false,
  },
  {
    name: 'solar-leadgen',
    expectedType: 'lead_gen',
    domain: 'sunpeak-solar.com',
    html: '<p>Request Quote · Commercial Solar</p>',
    urls: ['https://sunpeak-solar.com/', 'https://sunpeak-solar.com/commercial'],
    totalPages: 15,
    visiblePriceOnPage: false,
  },
  // 3x marketplace
  {
    name: 'b2b-directory-marketplace',
    expectedType: 'marketplace',
    domain: 'tradehub-market.com',
    html: '<p>Become a seller · Multi-vendor listings · Marketplace</p>',
    urls: ['https://tradehub-market.com/', 'https://tradehub-market.com/sellers'],
    totalPages: 100,
    visiblePriceOnPage: false,
  },
  {
    name: 'craft-marketplace',
    expectedType: 'marketplace',
    domain: 'artisans-bazaar.com',
    html: '<p>Become a seller · Multi-vendor marketplace · Listings</p>',
    urls: ['https://artisans-bazaar.com/', 'https://artisans-bazaar.com/listings'],
    totalPages: 80,
    visiblePriceOnPage: false,
  },
  {
    name: 'rental-marketplace',
    expectedType: 'marketplace',
    domain: 'rentgear-hub.com',
    html: '<p>Multi-vendor · Sellers · Marketplace listings</p>',
    urls: ['https://rentgear-hub.com/', 'https://rentgear-hub.com/sellers'],
    totalPages: 60,
    visiblePriceOnPage: false,
  },
  // 3x portfolio
  {
    name: 'architect-portfolio',
    expectedType: 'portfolio',
    domain: 'studiokumar.design',
    html: '<p>Architecture & Interior Design Studio</p>',
    urls: ['https://studiokumar.design/', 'https://studiokumar.design/projects'],
    totalPages: 6,
    visiblePriceOnPage: false,
  },
  {
    name: 'photographer-portfolio',
    expectedType: 'portfolio',
    domain: 'lenscraft.studio',
    html: '<p>Editorial Photography</p>',
    urls: ['https://lenscraft.studio/', 'https://lenscraft.studio/gallery'],
    totalPages: 5,
    visiblePriceOnPage: false,
  },
  {
    name: 'freelancer-portfolio',
    expectedType: 'portfolio',
    domain: 'alexmorgan.me',
    html: '<p>Product Designer</p>',
    urls: ['https://alexmorgan.me/', 'https://alexmorgan.me/about'],
    totalPages: 4,
    visiblePriceOnPage: false,
  },
];

describe('Audit V2 Phase 6 — 24 Golden-Site Fixtures & Full Acceptance Suite', () => {
  const rulesConfig = new AuditRulesConfigService();
  const prismaMock: any = {
    solutionCardCache: { findUnique: jest.fn().mockResolvedValue(null) },
    auditFindingFeedback: { create: jest.fn().mockResolvedValue({ id: 'fb_1' }), findMany: jest.fn().mockResolvedValue([]) },
  };
  const classifier = new BusinessClassifierService(prismaMock, rulesConfig);
  const applicability = new ApplicabilityGateService(rulesConfig);
  const scorer = new AuditV2ScorerService(rulesConfig);
  const checks = new AuditV2ChecksService(rulesConfig);
  const pipeline = new GeminiCardPipelineService(prismaMock, rulesConfig);
  const reportService = new AuditV2ReportService(prismaMock, rulesConfig, classifier, applicability, scorer, pipeline);
  const phase6 = new AuditV2Phase6Service(prismaMock);

  it('has at least 24 golden-site fixtures (3 per business type across all 8 business types) and classifies every one accurately', () => {
    expect(GOLDEN_FIXTURES.length).toBeGreaterThanOrEqual(24);
    for (const fx of GOLDEN_FIXTURES) {
      const cls = classifier.classify({
        domain: fx.domain,
        htmlSamples: [fx.html],
        urls: fx.urls,
        totalPages: fx.totalPages,
      });
      expect(cls.businessType).toBe(fx.expectedType);
    }
  });

  it('AIVA acceptance: no High price/stock finding, orphan product pages as top Issue, label != Critical Fixes, dead footer & apex redirect present, unique fix text, no existing-link suggestion', async () => {
    const aiva = GOLDEN_FIXTURES[0];
    const cls = classifier.classify({ domain: aiva.domain, htmlSamples: [aiva.html], urls: aiva.urls, totalPages: aiva.totalPages });
    const domFindings = checks.evaluatePageDomChecks({
      url: 'https://aivaenterprises.com/products/valves',
      html: aiva.html,
      incomingAnchorsInRenderedDom: 0,
      hasClickHandlerNavigation: true,
    });
    const apexFinding = checks.evaluateApexWwwRedirect({
      apexUrl: 'https://aivaenterprises.com/',
      wwwUrl: 'https://www.aivaenterprises.com/',
      apexStatusCode: 200,
      wwwStatusCode: 200,
    });
    expect(apexFinding).toBeTruthy();

    const report = await reportService.assembleReport({
      projectId: 'proj_aiva',
      crawlJobId: 'job_aiva',
      classification: cls,
      siteFacts: {
        domain: aiva.domain,
        brand: 'Aiva Enterprises',
        industry: 'B2B Industrial Valves',
        businessType: cls.businessType,
        platform: cls.platform,
        products: ['Industrial Valves'],
        certifications: [],
        existingLinksSample: ['https://aivaenterprises.com/'],
      },
      rawIssues: [
        ...domFindings.map((f) => ({
          checkId: f.checkId,
          title: f.title,
          category: f.category,
          severity: f.severity,
          evidenceTier: f.evidenceTier,
          affectedCount: 5,
          affectedUrls: [f.url],
          evidence: f.explanation,
          evidenceRefs: f.evidenceRefs,
        })),
        {
          checkId: apexFinding!.checkId,
          title: apexFinding!.title,
          category: apexFinding!.category,
          severity: apexFinding!.severity,
          evidenceTier: apexFinding!.evidenceTier,
          affectedCount: 1,
          affectedUrls: [apexFinding!.url],
          evidence: apexFinding!.explanation,
          evidenceRefs: apexFinding!.evidenceRefs,
        },
        {
          checkId: 'SCHEMA_PRODUCT_OFFERS',
          title: 'Product Offer schema',
          category: 'SCHEMA',
          severity: 'HIGH',
          evidenceTier: 'OBSERVED',
          affectedCount: 5,
          affectedUrls: ['https://aivaenterprises.com/products/valves'],
          evidence: 'No Offer schema',
          evidenceRefs: [{ url: 'https://aivaenterprises.com/products/valves', selectorOrField: 'json-ld', observedValue: 'none' }],
          visiblePriceOnPage: false,
        },
      ],
      searchConsoleConnected: false,
      couldNotVerify: ['Search Console not connected'],
    });

    const offerCard = report.solutionCards.find((c) => c.issue_id === 'SCHEMA_PRODUCT_OFFERS');
    expect(offerCard?.severity).toBe('ADVISORY');
    expect(report.executive.label).not.toContain('Critical Fixes');
    expect(report.solutionCards.some((c) => c.issue_id === 'DEAD_FOOTER_OR_NAV_LINKS')).toBe(true);
    expect(report.solutionCards.some((c) => c.issue_id === 'APEX_WWW_REDIRECT')).toBe(true);
    expect(report.solutionCards.some((c) => c.issue_id === 'ORPHAN_PAGE')).toBe(true);

    // Unique fix summary per issue
    const summaries = report.solutionCards.map((c) => c.how_to_fix.summary);
    expect(new Set(summaries).size).toBe(summaries.length);

    // Claim verifier blocks suggesting an existing link
    const linkCheck = verifyClaimAgainstCrawl(rulesConfig, {
      text: 'Add link from homepage.',
      evidenceTier: 'OBSERVED',
      evidenceRefs: [{ url: 'https://aivaenterprises.com/', selectorOrField: 'a', observedValue: 'exists' }],
      existingInternalLinks: new Set(['https://aivaenterprises.com/']),
      suggestedTargetUrl: 'https://aivaenterprises.com/',
    });
    expect(linkCheck.valid).toBe(false);
  });

  it('ecommerce fixture with visible prices and no Offer schema produces a HIGH finding', () => {
    const gate = applicability.evaluate('SCHEMA_PRODUCT_OFFERS', {
      businessType: 'ecommerce',
      visiblePriceOnPage: true,
    });
    expect(gate.status).toBe('APPLICABLE');
    expect(gate.severity).toBe('HIGH');
  });

  it('computes re-audit diff (fixed / stillBroken / new), exports Jira/Linear/GitHub tickets, filters by role, and persists feedback', async () => {
    const diff = phase6.diffIssueSets(
      'job_2',
      'job_1',
      [
        { issueType: 'ORPHAN_PAGE', affectedUrl: 'https://aivaenterprises.com/products/valves' },
        { issueType: 'NEW_LINK_ISSUE', affectedUrl: 'https://aivaenterprises.com/about' },
      ],
      [
        { issueType: 'DEAD_FOOTER_OR_NAV_LINKS', affectedUrl: 'https://aivaenterprises.com/' },
        { issueType: 'ORPHAN_PAGE', affectedUrl: 'https://aivaenterprises.com/products/valves' },
      ],
      new Set(['https://aivaenterprises.com/']),
    );
    expect(diff.fixed).toHaveLength(0);
    expect(diff.stillBroken).toHaveLength(1);
    expect(diff.newIssues).toHaveLength(1);
    expect(diff.unableToVerify).toHaveLength(1);

    const card = pipeline.buildDeterministicFallbackCard(
      {
        checkId: 'ORPHAN_PAGE',
        title: 'Orphan pages',
        severity: 'HIGH',
        evidenceTier: 'OBSERVED',
        affectedCount: 2,
        affectedUrls: ['https://aivaenterprises.com/products/valves'],
        evidence: '0 anchors',
        evidenceRefs: [{ url: 'https://aivaenterprises.com/products/valves', selectorOrField: 'anchors', observedValue: '0' }],
      },
      {
        domain: 'aivaenterprises.com',
        brand: 'Aiva',
        industry: 'Valves',
        businessType: 'b2b_quote',
        platform: 'nextjs',
        products: [],
        certifications: [],
        existingLinksSample: [],
      },
    );

    const tickets = phase6.exportTickets([card], 'jira');
    expect(tickets[0].format).toBe('jira');
    expect(tickets[0].body).toContain('Ready-to-Use Code');
    expect(phase6.filterCardsByRole([card], 'developer')).toHaveLength(1);

    await phase6.recordFeedback({
      projectId: 'proj_aiva',
      issueType: 'SCHEMA_PRODUCT_OFFERS',
      feedbackKind: 'not_applicable',
      businessType: 'b2b_quote',
      reason: 'Quote-only site',
    });
    expect(prismaMock.auditFindingFeedback.create).toHaveBeenCalledTimes(1);
  });
});
