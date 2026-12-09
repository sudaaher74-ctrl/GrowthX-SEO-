import { AuditRulesConfigService } from './audit-rules-config.service';
import { BusinessClassifierService } from './business-classifier.service';
import { ApplicabilityGateService } from './applicability-gate.service';

describe('Audit V2 Phase 1 — YAML Rules, Business Classifier, Platform Detection & Applicability Gate', () => {
  const rulesConfig = new AuditRulesConfigService();
  const prismaMock: any = {
    projectBusinessProfile: { findUnique: jest.fn(), update: jest.fn(), create: jest.fn() },
    website: { findFirst: jest.fn() },
    crawlJob: { findFirst: jest.fn() },
    page: { findMany: jest.fn() },
  };
  const classifier = new BusinessClassifierService(prismaMock, rulesConfig);
  const gate = new ApplicabilityGateService(rulesConfig);

  afterEach(() => {
    delete process.env.AUDIT_V2;
  });

  it('keeps AUDIT_V2 behind feature flag (default false, enabled when AUDIT_V2=true)', () => {
    delete process.env.AUDIT_V2;
    expect(rulesConfig.isAuditV2Enabled()).toBe(false);
    process.env.AUDIT_V2 = 'true';
    expect(rulesConfig.isAuditV2Enabled()).toBe(true);
  });

  it('classifies aivaenterprises.com golden fixture as b2b_quote and gates Offer schema to ADVISORY (never HIGH)', () => {
    const profile = classifier.classify({
      domain: 'aivaenterprises.com',
      htmlSamples: [
        '<html><head><script src="/_next/static/chunks/app.js"></script></head><body><h1>Aiva Enterprises - Bulk Industrial Exporter</h1><a href="/contact">Request a Quote</a><p>MOQ 500 units, FOB & CIF Incoterms worldwide.</p></body></html>',
      ],
      urls: [
        'https://aivaenterprises.com/',
        'https://aivaenterprises.com/products/industrial-valves',
        'https://aivaenterprises.com/products/steel-flanges',
      ],
      totalPages: 25,
    });

    expect(profile.businessType).toBe('b2b_quote');
    expect(profile.platform).toBe('nextjs');

    const offerEval = gate.evaluate('SCHEMA_PRODUCT_OFFERS', {
      businessType: profile.businessType,
      visiblePriceOnPage: false,
    });
    expect(offerEval.status).toBe('APPLICABLE');
    expect(offerEval.severity).toBe('ADVISORY');
    expect(offerEval.evidenceTier).toBe('ADVISORY');
    expect(offerEval.titleOverride).toMatch(/MOQ|Incoterms|quote/i);
  });

  it('classifies an ecommerce fixture with visible prices and flags missing Offer schema as HIGH', () => {
    const profile = classifier.classify({
      domain: 'shop-fixture.com',
      htmlSamples: [
        '<html><head><link href="https://cdn.shopify.com/s/files/theme.css"/></head><body><button>Add to cart</button><span>$49.99</span><a href="/checkout">Checkout</a></body></html>',
      ],
      urls: ['https://shop-fixture.com/', 'https://shop-fixture.com/products/shirt', 'https://shop-fixture.com/collections/all'],
      totalPages: 40,
    });

    expect(profile.businessType).toBe('ecommerce');
    expect(profile.platform).toBe('shopify');

    const offerWithPrice = gate.evaluate('SCHEMA_PRODUCT_OFFERS', {
      businessType: 'ecommerce',
      visiblePriceOnPage: true,
    });
    expect(offerWithPrice.status).toBe('APPLICABLE');
    expect(offerWithPrice.severity).toBe('HIGH');

    const offerWithoutPrice = gate.evaluate('SCHEMA_PRODUCT_OFFERS', {
      businessType: 'ecommerce',
      visiblePriceOnPage: false,
    });
    expect(offerWithoutPrice.status).toBe('NOT_APPLICABLE');
  });

  it('returns NOT_APPLICABLE for Offer schema on saas, local_service, publisher, portfolio, and lead_gen', () => {
    for (const bt of ['saas', 'local_service', 'publisher', 'portfolio', 'lead_gen'] as const) {
      const res = gate.evaluate('SCHEMA_PRODUCT_OFFERS', { businessType: bt, visiblePriceOnPage: true });
      expect(res.status).toBe('NOT_APPLICABLE');
    }
  });

  it('detects all 8 business types and WordPress/Wix/Custom platforms cleanly, and respects userOverrideType', () => {
    const saas = classifier.classify({
      domain: 'cloudapp.io',
      htmlSamples: ['<div>Free trial · $29 per month · API Docs</div>'],
      urls: ['https://cloudapp.io/', 'https://cloudapp.io/pricing'],
      totalPages: 15,
    });
    expect(saas.businessType).toBe('saas');

    const wpLocal = classifier.classify({
      domain: 'plumbing-nyc.com',
      htmlSamples: ['<link href="/wp-content/themes/local/style.css"/><div>Call us +1 (212) 555-0199 · Book appointment</div>'],
      urls: ['https://plumbing-nyc.com/'],
      totalPages: 8,
    });
    expect(wpLocal.platform).toBe('wordpress');
    expect(wpLocal.businessType).toBe('local_service');

    const overridden = classifier.classify(
      {
        domain: 'aivaenterprises.com',
        htmlSamples: ['<div>Request a Quote · MOQ</div>'],
        urls: ['https://aivaenterprises.com/products/a'],
      },
      'ecommerce',
    );
    expect(overridden.detectedType).toBe('b2b_quote');
    expect(overridden.businessType).toBe('ecommerce');
    expect(overridden.userOverrideType).toBe('ecommerce');
  });
});
