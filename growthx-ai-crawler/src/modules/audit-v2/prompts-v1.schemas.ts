export interface SolutionCardStep {
  n: number;
  action: string;
  owner: 'owner' | 'marketer' | 'developer';
  time: string;
}

export interface SolutionCardV2 {
  issue_id: string;
  /** Real persisted Issue.fingerprint for 1:1 workflow/comment/verify matching. */
  fingerprint?: string;
  title: string;
  severity: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW' | 'ADVISORY';
  evidence_tier: 'OBSERVED' | 'INFERRED' | 'ADVISORY';
  affected_count: number;
  affected_urls_sample: string[];
  what_we_found: string;
  why_it_matters_for_you: string;
  business_impact: string;
  how_to_fix: {
    summary: string;
    steps: SolutionCardStep[];
    by_platform: {
      nextjs: string;
      wordpress: string;
      shopify: string;
      generic: string;
    };
    ready_to_use: {
      type: 'code' | 'copy' | 'table';
      content: string;
    };
  };
  how_to_verify: string[];
  common_mistakes: string[];
  effort: 'low' | 'medium' | 'high';
  impact: 'low' | 'medium' | 'high';
  expected_result: string;
  evidence_refs: Array<{ url: string; selectorOrField: string; observedValue: string }>;
}

export interface VerifierResultV2 {
  pass: boolean;
  violations: Array<{
    card_id: string;
    rule: string;
    quote: string;
    reason: string;
  }>;
}

export interface ExecutiveRoadmapV2 {
  executive_summary: string;
  what_is_working: string[];
  roadmap: {
    this_week: Array<{ issue_id: string; title: string; owner: 'owner' | 'marketer' | 'developer'; hours: number }>;
    this_month: Array<{ issue_id: string; title: string; owner: 'owner' | 'marketer' | 'developer'; hours: number }>;
    next_90_days: Array<{ issue_id: string; title: string; owner: 'owner' | 'marketer' | 'developer'; hours: number }>;
  };
}

/** Gemini responseSchema definition for a single Solution Card. */
export const SOLUTION_CARD_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  required: [
    'issue_id',
    'title',
    'severity',
    'evidence_tier',
    'affected_count',
    'affected_urls_sample',
    'what_we_found',
    'why_it_matters_for_you',
    'business_impact',
    'how_to_fix',
    'how_to_verify',
    'common_mistakes',
    'effort',
    'impact',
    'expected_result',
    'evidence_refs',
  ],
  properties: {
    issue_id: { type: 'STRING' },
    title: { type: 'STRING' },
    severity: { type: 'STRING', enum: ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'ADVISORY'] },
    evidence_tier: { type: 'STRING', enum: ['OBSERVED', 'INFERRED', 'ADVISORY'] },
    affected_count: { type: 'INTEGER' },
    affected_urls_sample: { type: 'ARRAY', items: { type: 'STRING' } },
    what_we_found: { type: 'STRING' },
    why_it_matters_for_you: { type: 'STRING' },
    business_impact: { type: 'STRING' },
    how_to_fix: {
      type: 'OBJECT',
      required: ['summary', 'steps', 'by_platform', 'ready_to_use'],
      properties: {
        summary: { type: 'STRING' },
        steps: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            required: ['n', 'action', 'owner', 'time'],
            properties: {
              n: { type: 'INTEGER' },
              action: { type: 'STRING' },
              owner: { type: 'STRING', enum: ['owner', 'marketer', 'developer'] },
              time: { type: 'STRING' },
            },
          },
        },
        by_platform: {
          type: 'OBJECT',
          required: ['nextjs', 'wordpress', 'shopify', 'generic'],
          properties: {
            nextjs: { type: 'STRING' },
            wordpress: { type: 'STRING' },
            shopify: { type: 'STRING' },
            generic: { type: 'STRING' },
          },
        },
        ready_to_use: {
          type: 'OBJECT',
          required: ['type', 'content'],
          properties: {
            type: { type: 'STRING', enum: ['code', 'copy', 'table'] },
            content: { type: 'STRING' },
          },
        },
      },
    },
    how_to_verify: { type: 'ARRAY', items: { type: 'STRING' } },
    common_mistakes: { type: 'ARRAY', items: { type: 'STRING' } },
    effort: { type: 'STRING', enum: ['low', 'medium', 'high'] },
    impact: { type: 'STRING', enum: ['low', 'medium', 'high'] },
    expected_result: { type: 'STRING' },
    evidence_refs: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        required: ['url', 'selectorOrField', 'observedValue'],
        properties: {
          url: { type: 'STRING' },
          selectorOrField: { type: 'STRING' },
          observedValue: { type: 'STRING' },
        },
      },
    },
  },
} as const;

export const VERIFIER_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  required: ['pass', 'violations'],
  properties: {
    pass: { type: 'BOOLEAN' },
    violations: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        required: ['card_id', 'rule', 'quote', 'reason'],
        properties: {
          card_id: { type: 'STRING' },
          rule: { type: 'STRING' },
          quote: { type: 'STRING' },
          reason: { type: 'STRING' },
        },
      },
    },
  },
} as const;

export const EXECUTIVE_ROADMAP_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  required: ['executive_summary', 'what_is_working', 'roadmap'],
  properties: {
    executive_summary: { type: 'STRING' },
    what_is_working: { type: 'ARRAY', items: { type: 'STRING' } },
    roadmap: {
      type: 'OBJECT',
      required: ['this_week', 'this_month', 'next_90_days'],
      properties: {
        this_week: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            required: ['issue_id', 'title', 'owner', 'hours'],
            properties: {
              issue_id: { type: 'STRING' },
              title: { type: 'STRING' },
              owner: { type: 'STRING', enum: ['owner', 'marketer', 'developer'] },
              hours: { type: 'NUMBER' },
            },
          },
        },
        this_month: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            required: ['issue_id', 'title', 'owner', 'hours'],
            properties: {
              issue_id: { type: 'STRING' },
              title: { type: 'STRING' },
              owner: { type: 'STRING', enum: ['owner', 'marketer', 'developer'] },
              hours: { type: 'NUMBER' },
            },
          },
        },
        next_90_days: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            required: ['issue_id', 'title', 'owner', 'hours'],
            properties: {
              issue_id: { type: 'STRING' },
              title: { type: 'STRING' },
              owner: { type: 'STRING', enum: ['owner', 'marketer', 'developer'] },
              hours: { type: 'NUMBER' },
            },
          },
        },
      },
    },
  },
} as const;
