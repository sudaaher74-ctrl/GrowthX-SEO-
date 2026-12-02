import { evaluateGooglePolicies, GOOGLE_POLICY_VERSION } from './google-policy-engine';
import { scoreBacklink, SCORING_VERSION } from './backlink-scoring-engine';

describe('Backlink Intelligence 2.0 — Google Policy Engine & 3-Axis Scoring', () => {
  describe('Engine 5: evaluateGooglePolicies', () => {
    it('flags unqualified sponsored followed links as DIRECT_VIOLATION_SIGNAL with official doc URL', () => {
      const report = evaluateGooglePolicies({
        brandTerms: ['Acme Dairy', 'acmedairy.com'],
        verifiedLinks: [
          {
            sourceUrl: 'https://blog.example/post',
            referringDomain: 'blog.example',
            targetUrl: 'https://acmedairy.com/a2-milk',
            anchorText: 'best A2 milk',
            surroundingText: 'This is a sponsored post featuring Acme Dairy.',
            followState: 'FOLLOWED',
            rel: [],
            placements: ['CONTENT'],
            linkTypes: ['TEXT'],
            status: 'VERIFIED',
          },
        ],
        sampledAnchors: [],
        highProviderSpamDomains: [],
      });

      expect(report.policyVersion).toBe(GOOGLE_POLICY_VERSION);
      const finding = report.findings.find((f) => f.ruleId === 'LINK_QUALIFICATION_SPONSORED_MISSING');
      expect(finding).toBeDefined();
      expect(finding?.classification).toBe('DIRECT_VIOLATION_SIGNAL');
      expect(finding?.officialDocUrl).toContain('developers.google.com/search/docs/crawling-indexing/qualify-outbound-links');
      expect(finding?.disavowRecommended).toBe(false);
    });

    it('never flags properly qualified rel="sponsored" links', () => {
      const report = evaluateGooglePolicies({
        brandTerms: ['Acme Dairy'],
        verifiedLinks: [
          {
            sourceUrl: 'https://blog.example/post',
            referringDomain: 'blog.example',
            targetUrl: 'https://acmedairy.com/a2-milk',
            anchorText: 'Acme Dairy',
            surroundingText: 'This is a sponsored post.',
            followState: 'QUALIFIED',
            rel: ['sponsored'],
            placements: ['CONTENT'],
            linkTypes: ['TEXT'],
            status: 'VERIFIED',
          },
        ],
        sampledAnchors: [],
        highProviderSpamDomains: [],
      });

      expect(report.findings.find((f) => f.ruleId === 'LINK_QUALIFICATION_SPONSORED_MISSING')).toBeUndefined();
    });

    it('treats third-party spam scores as INFORMATIONAL review guidance and never auto-disavows', () => {
      const report = evaluateGooglePolicies({
        brandTerms: ['Acme Dairy'],
        verifiedLinks: [],
        sampledAnchors: [],
        highProviderSpamDomains: [{ domain: 'scraper.example', spamScore: 78 }],
      });

      const finding = report.findings.find((f) => f.ruleId === 'DISAVOW_CAUTION_NO_MANUAL_ACTION');
      expect(finding).toBeDefined();
      expect(finding?.classification).toBe('INFORMATIONAL');
      expect(finding?.disavowRecommended).toBe(false);
      expect(finding?.requiresHumanReview).toBe(true);
    });

    it('does not flag branded anchors as commercial exact-match concentration', () => {
      const report = evaluateGooglePolicies({
        brandTerms: ['Acme Dairy', 'acmedairy.com'],
        verifiedLinks: [],
        sampledAnchors: [
          { anchor: 'Acme Dairy', backlinks: 40, referringDomains: 15 },
          { anchor: 'click here', backlinks: 10, referringDomains: 5 },
        ],
        highProviderSpamDomains: [],
      });

      expect(report.findings.find((f) => f.ruleId === 'LINK_SPAM_EXCESSIVE_EXACT_ANCHORS')).toBeUndefined();
    });
  });

  describe('Engine 6: scoreBacklink', () => {
    it('returns INSUFFICIENT_EVIDENCE with null qualityScore when unverified and incomplete', () => {
      const score = scoreBacklink({
        sourceUrl: 'https://unknown.example/page',
        referringDomain: 'unknown.example',
        targetUrl: 'https://acmedairy.com/',
        status: 'UNVERIFIED',
        followState: 'UNKNOWN',
        rel: [],
        placements: [],
        anchorText: null,
        lastVerifiedAt: null,
        destinationReady: null,
        businessKeywords: ['dairy', 'milk'],
      });

      expect(score.scoringVersion).toBe(SCORING_VERSION);
      expect(score.qualityScore).toBeNull();
      expect(score.qualityBand).toBe('INSUFFICIENT_EVIDENCE');
      expect(score.confidenceBand).toBe('INSUFFICIENT_EVIDENCE');
      expect(score.policyRiskLevel).toBe('UNKNOWN');
    });

    it('gives high quality and low risk to a verified editorial Business-DNA-aligned link', () => {
      const score = scoreBacklink({
        sourceUrl: 'https://foodguide.example/best-organic-dairy-delivery',
        referringDomain: 'foodguide.example',
        targetUrl: 'https://acmedairy.com/a2-milk',
        status: 'VERIFIED',
        followState: 'FOLLOWED',
        rel: [],
        placements: ['CONTENT'],
        anchorText: 'fresh A2 milk delivery',
        surroundingText: 'Local families trust fresh A2 milk delivery for organic dairy nutrition.',
        lastVerifiedAt: new Date(),
        destinationReady: true,
        businessKeywords: ['dairy', 'milk', 'organic', 'delivery'],
        providerConfirmed: true,
      });

      expect(score.qualityScore).toBeGreaterThanOrEqual(80);
      expect(score.qualityBand).toBe('HIGH');
      expect(score.policyRiskLevel).toBe('LOW');
      expect(score.confidenceBand).toBe('HIGH');
    });

    it('keeps policy risk HIGH on unqualified sponsored link even when editorial signals are strong', () => {
      const score = scoreBacklink({
        sourceUrl: 'https://foodguide.example/organic-dairy',
        referringDomain: 'foodguide.example',
        targetUrl: 'https://acmedairy.com/a2-milk',
        status: 'VERIFIED',
        followState: 'FOLLOWED',
        rel: [],
        placements: ['CONTENT'],
        anchorText: 'organic milk',
        surroundingText: 'Sponsored post: organic milk from Acme Dairy.',
        lastVerifiedAt: new Date(),
        destinationReady: true,
        businessKeywords: ['dairy', 'milk', 'organic'],
      });

      expect(score.policyRiskLevel).toBe('HIGH');
      expect(score.policyRiskScore).toBeGreaterThanOrEqual(60);
    });
  });
});
