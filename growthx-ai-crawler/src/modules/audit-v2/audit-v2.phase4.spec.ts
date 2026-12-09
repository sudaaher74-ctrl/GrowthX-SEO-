import { AuditRulesConfigService } from './audit-rules-config.service';
import { GeminiCardPipelineService, GroupedIssueInputV2, SiteFactsV2 } from './gemini-card-pipeline.service';
import { lintSolutionCard } from './solution-card-lint';

describe('Audit V2 Phase 4 — Gemini Card Pipeline, Verifier Retry Loop, Lint & Cache', () => {
  const rulesConfig = new AuditRulesConfigService();

  const issue: GroupedIssueInputV2 = {
    checkId: 'ORPHAN_PAGE',
    title: 'Orphan product pages have 0 incoming anchor links',
    severity: 'HIGH',
    evidenceTier: 'OBSERVED',
    affectedCount: 4,
    affectedUrls: ['https://aivaenterprises.com/products/valves'],
    evidence: 'incoming_anchors_rendered_dom=0',
    evidenceRefs: [
      { url: 'https://aivaenterprises.com/products/valves', selectorOrField: 'incoming_anchors_rendered_dom', observedValue: '0' },
    ],
  };

  const siteFacts: SiteFactsV2 = {
    domain: 'aivaenterprises.com',
    brand: 'Aiva Enterprises',
    industry: 'Industrial Valves Exporter',
    businessType: 'b2b_quote',
    platform: 'nextjs',
    products: ['Industrial Valves', 'Steel Flanges'],
    certifications: ['ISO 9001'],
    existingLinksSample: ['https://aivaenterprises.com/'],
  };

  it('lint catches banned phrases, missing evidence_refs, and duplicate summaries across issues', () => {
    const pipeline = new GeminiCardPipelineService({} as any, rulesConfig);
    const validCard = pipeline.buildDeterministicFallbackCard(issue, siteFacts);
    expect(lintSolutionCard(rulesConfig, validCard).valid).toBe(true);

    const badCard = { ...validCard, what_we_found: 'This page is invisible to Google!', evidence_refs: [] };
    const badLint = lintSolutionCard(rulesConfig, badCard);
    expect(badLint.valid).toBe(false);
    expect(badLint.violations.length).toBeGreaterThanOrEqual(2);

    const dupCard = { ...validCard, issue_id: 'MISSING_H1' };
    expect(lintSolutionCard(rulesConfig, dupCard, [validCard]).valid).toBe(false);
  });

  it('retries with verifier violation feedback on failure and passes when attempt 2 is verified, then caches', async () => {
    const prismaMock: any = {
      solutionCardCache: {
        findUnique: jest.fn().mockResolvedValue(null),
        upsert: jest.fn().mockResolvedValue({}),
      },
    };
    const fallbackCard = new GeminiCardPipelineService(prismaMock, rulesConfig).buildDeterministicFallbackCard(issue, siteFacts);

    const routerMock: any = {
      generate: jest
        .fn()
        // Attempt 1 card -> passes lint, fails verifier
        .mockResolvedValueOnce({ text: JSON.stringify(fallbackCard) })
        // Attempt 1 verifier -> fails with violation
        .mockResolvedValueOnce({
          text: JSON.stringify({
            pass: false,
            violations: [{ card_id: 'ORPHAN_PAGE', rule: 'b', quote: 'add link', reason: 'Link already exists' }],
          }),
        })
        // Attempt 2 card (receives violation feedback)
        .mockResolvedValueOnce({ text: JSON.stringify(fallbackCard) })
        // Attempt 2 verifier -> passes
        .mockResolvedValueOnce({ text: JSON.stringify({ pass: true, violations: [] }) }),
    };

    const pipeline = new GeminiCardPipelineService(prismaMock, rulesConfig, routerMock);
    const res = await pipeline.generateCard(issue, siteFacts);

    expect(res.source).toBe('gemini_verified');
    expect(res.attempts).toBe(2);
    expect(prismaMock.solutionCardCache.upsert).toHaveBeenCalledTimes(1);
    expect(routerMock.generate.mock.calls[2][0].prompt).toContain('Link already exists');
  });

  it('falls back cleanly to deterministic playbook skeleton after 2 failed retries, and serves cache hits without calling Gemini', async () => {
    const basePipeline = new GeminiCardPipelineService({} as any, rulesConfig);
    const cachedCard = basePipeline.buildDeterministicFallbackCard(issue, siteFacts);

    const prismaCacheHit: any = {
      solutionCardCache: { findUnique: jest.fn().mockResolvedValue({ cardJson: cachedCard }) },
    };
    const routerUnused: any = { generate: jest.fn() };
    const hitPipeline = new GeminiCardPipelineService(prismaCacheHit, rulesConfig, routerUnused);
    const hitRes = await hitPipeline.generateCard(issue, siteFacts);

    expect(hitRes.source).toBe('cache');
    expect(routerUnused.generate).not.toHaveBeenCalled();

    const prismaMiss: any = { solutionCardCache: { findUnique: jest.fn().mockResolvedValue(null) } };
    const routerAlwaysBad: any = { generate: jest.fn().mockResolvedValue({ text: 'not json' }) };
    const fallbackPipeline = new GeminiCardPipelineService(prismaMiss, rulesConfig, routerAlwaysBad);
    const fbRes = await fallbackPipeline.generateCard(issue, siteFacts);

    expect(fbRes.source).toBe('playbook_fallback');
    expect(fbRes.attempts).toBe(3);
    expect(fbRes.card.how_to_fix.steps.length).toBeGreaterThanOrEqual(2);
  });
});
