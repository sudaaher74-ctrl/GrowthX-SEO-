import { AuditRulesConfigService } from './audit-rules-config.service';
import { ApplicabilityGateService } from './applicability-gate.service';
import { AuditV2ScorerService } from './audit-v2-scorer.service';
import { BusinessClassifierService } from './business-classifier.service';
import { GeminiCardPipelineService } from './gemini-card-pipeline.service';
import { AuditV2ReportService } from './audit-v2-report.service';
import { renderAuditV2PdfHtml } from './audit-v2-report-pdf';

describe('Audit V2 Phase 5 — V2 Report Structure, Ready-to-Use Assets, PDF & CSV Exports', () => {
  const rulesConfig = new AuditRulesConfigService();
  const prismaMock: any = {
    solutionCardCache: { findUnique: jest.fn().mockResolvedValue(null) },
  };
  const classifier = new BusinessClassifierService(prismaMock, rulesConfig);
  const applicability = new ApplicabilityGateService(rulesConfig);
  const scorer = new AuditV2ScorerService(rulesConfig);
  const pipeline = new GeminiCardPipelineService(prismaMock, rulesConfig);
  const reportService = new AuditV2ReportService(prismaMock, rulesConfig, classifier, applicability, scorer, pipeline);

  it('assembles a complete AIVA V2 report with Ready-to-Use DRAFT assets, Not Applicable section, PDF HTML, and CSV', async () => {
    const classification = classifier.classify({
      domain: 'aivaenterprises.com',
      htmlSamples: ['<script src="/_next/static/app.js"></script><p>Request a Quote · MOQ 500 · FOB</p>'],
      urls: ['https://aivaenterprises.com/', 'https://aivaenterprises.com/products/valves'],
      totalPages: 20,
    });

    const report = await reportService.assembleReport({
      projectId: 'proj_aiva',
      crawlJobId: 'job_aiva_1',
      classification,
      siteFacts: {
        domain: 'aivaenterprises.com',
        brand: 'Aiva Enterprises',
        industry: 'Industrial Valves',
        businessType: classification.businessType,
        platform: classification.platform,
        products: ['Industrial Valves'],
        certifications: ['ISO 9001'],
        existingLinksSample: ['https://aivaenterprises.com/'],
      },
      rawIssues: [
        {
          checkId: 'ORPHAN_PAGE',
          title: 'Orphan product pages have 0 incoming anchor links',
          category: 'LINKS',
          severity: 'HIGH',
          evidenceTier: 'OBSERVED',
          affectedCount: 5,
          affectedUrls: ['https://aivaenterprises.com/products/valves'],
          evidence: 'incoming_anchors_rendered_dom=0',
          evidenceRefs: [{ url: 'https://aivaenterprises.com/products/valves', selectorOrField: 'anchors', observedValue: '0' }],
        },
        {
          checkId: 'MISSING_META_DESCRIPTION',
          title: 'Missing meta description',
          category: 'CONTENT',
          severity: 'MEDIUM',
          evidenceTier: 'OBSERVED',
          affectedCount: 2,
          affectedUrls: ['https://aivaenterprises.com/products/valves'],
          evidence: 'metaDescription=null',
          evidenceRefs: [{ url: 'https://aivaenterprises.com/products/valves', selectorOrField: 'meta[name=description]', observedValue: 'missing' }],
        },
        {
          checkId: 'SCHEMA_PRODUCT_OFFERS',
          title: 'Offer schema',
          category: 'SCHEMA',
          severity: 'HIGH',
          evidenceTier: 'OBSERVED',
          affectedCount: 5,
          affectedUrls: ['https://aivaenterprises.com/products/valves'],
          evidence: 'no Offer schema',
          evidenceRefs: [{ url: 'https://aivaenterprises.com/products/valves', selectorOrField: 'json-ld', observedValue: 'no Offer' }],
          visiblePriceOnPage: false,
        },
      ],
      searchConsoleConnected: false,
      couldNotVerify: ['Search Console not connected'],
    });

    expect(report.executive.businessType.businessType).toBe('b2b_quote');
    expect(report.executive.label).not.toContain('Critical Fixes');
    expect(report.readyToUseAssets.draftNotice).toBe('DRAFT: review before publishing');
    expect(report.readyToUseAssets.titlesAndMeta[0].draftTitle.length).toBeGreaterThanOrEqual(50);
    expect(report.readyToUseAssets.titlesAndMeta[0].draftTitle.length).toBeLessThanOrEqual(60);
    expect(report.readyToUseAssets.titlesAndMeta[0].draftDescription.length).toBeGreaterThanOrEqual(120);
    expect(report.readyToUseAssets.titlesAndMeta[0].draftDescription.length).toBeLessThanOrEqual(155);
    expect(report.readyToUseAssets.internalLinkTable[0].targetUrl).toBe('https://aivaenterprises.com/products/valves');
    expect(report.opportunities.illustrative).toBe(true);

    const pdfHtml = renderAuditV2PdfHtml(report);
    expect(pdfHtml).toContain('1. Executive Summary');
    expect(pdfHtml).toContain('2. Priority Roadmap');
    expect(pdfHtml).toContain('4. Ready-to-Use Assets');
    expect(pdfHtml).toContain('DRAFT: review before publishing');
    expect(pdfHtml).toContain('6. Not Applicable &amp; What We Could Not Verify');

    const csv = reportService.toCsv(report);
    expect(csv).toContain('ORPHAN_PAGE');
    expect(csv).toContain('SCHEMA_PRODUCT_OFFERS');
  });
});
