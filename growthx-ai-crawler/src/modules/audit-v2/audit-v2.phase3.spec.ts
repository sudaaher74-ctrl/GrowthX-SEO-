import { PLAYBOOK_LIBRARY, getPlaybookForCheck } from './playbook-library';
import {
  EXECUTIVE_ROADMAP_RESPONSE_SCHEMA,
  SOLUTION_CARD_RESPONSE_SCHEMA,
  VERIFIER_RESPONSE_SCHEMA,
} from '../../../prompts/v1/schemas';

describe('Audit V2 Phase 3 — 20-Check Playbook Library & Gemini responseSchema Definitions', () => {
  it('provides deterministic playbooks for all top 20 SEO checks', () => {
    const keys = Object.keys(PLAYBOOK_LIBRARY);
    expect(keys.length).toBeGreaterThanOrEqual(20);
    for (const key of keys) {
      const pb = PLAYBOOK_LIBRARY[key];
      expect(pb.steps.length).toBeGreaterThanOrEqual(2);
      expect(pb.byPlatform.nextjs).toBeTruthy();
      expect(pb.byPlatform.wordpress).toBeTruthy();
      expect(pb.byPlatform.shopify).toBeTruthy();
      expect(pb.byPlatform.generic).toBeTruthy();
      expect(pb.howToVerify.length).toBeGreaterThanOrEqual(1);
      expect(pb.commonMistakes.length).toBeGreaterThanOrEqual(1);
    }
  });

  it('has unique fix summaries and steps across every checkId (ORPHAN_PAGE never duplicates SCHEMA_PRODUCT_OFFERS)', () => {
    const summaries = new Set<string>();
    const firstSteps = new Set<string>();
    for (const [checkId, pb] of Object.entries(PLAYBOOK_LIBRARY)) {
      expect(summaries.has(pb.summary)).toBe(false);
      summaries.add(pb.summary);
      expect(firstSteps.has(pb.steps[0].action)).toBe(false);
      firstSteps.add(pb.steps[0].action);
      expect(pb.checkId).toBe(checkId);
    }
    expect(PLAYBOOK_LIBRARY.ORPHAN_PAGE.summary).not.toBe(PLAYBOOK_LIBRARY.SCHEMA_PRODUCT_OFFERS.summary);
  });

  it('adapts SCHEMA_PRODUCT_OFFERS playbook for b2b_quote vs ecommerce', () => {
    const b2b = getPlaybookForCheck('SCHEMA_PRODUCT_OFFERS', 'b2b_quote', 'nextjs');
    const ecom = getPlaybookForCheck('SCHEMA_PRODUCT_OFFERS', 'ecommerce', 'shopify');
    expect(b2b?.summary).toMatch(/MOQ|Incoterms|omit fixed/i);
    expect(ecom?.summary).toMatch(/Offer schema/i);
  });

  it('defines valid Gemini responseSchema contracts for Solution Cards, Verifier, and Executive Roadmap', () => {
    expect(SOLUTION_CARD_RESPONSE_SCHEMA.required).toEqual(
      expect.arrayContaining(['issue_id', 'how_to_fix', 'evidence_refs', 'how_to_verify', 'common_mistakes']),
    );
    expect(VERIFIER_RESPONSE_SCHEMA.required).toEqual(['pass', 'violations']);
    expect(EXECUTIVE_ROADMAP_RESPONSE_SCHEMA.required).toEqual(['executive_summary', 'what_is_working', 'roadmap']);
  });
});
