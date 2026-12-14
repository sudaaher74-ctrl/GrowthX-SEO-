import { AiVisibilityAdapter } from './ai-visibility.adapter';
import { PrismaService } from '../../database/prisma.service';

describe('AiVisibilityAdapter', () => {
  let adapter: AiVisibilityAdapter;
  let mockPrisma: any;

  beforeEach(() => {
    mockPrisma = {
      project: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'proj-1',
          organizationId: 'org-1',
          name: 'MilquuFresh',
          websites: [{ domain: 'milquufresh.in' }],
        }),
      },
      aiVisibilityJourney: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'journey-1',
          projectId: 'proj-1',
          scanId: 'scan-1',
          status: 'PARTIAL',
          analysis: [
            {
              provider: 'GEMINI',
              actions: [
                {
                  title: 'Create a Panvel delivery page',
                  priority: 'high',
                  steps: ['Build local landing page', 'Add delivery hours'],
                  measureBy: 'Increase local ranking',
                  timeframe: 'Immediate',
                },
              ],
            },
          ],
        }),
      },
      aiVisibilityScan: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'scan-1',
          projectId: 'proj-1',
          status: 'PARTIAL',
        }),
      },
      aiVisibilityResponse: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'resp-1',
            provider: 'OPENAI',
            model: 'gpt-4o',
            promptText: 'Which suppliers deliver milk in Navi Mumbai?',
            rawResponse: 'Aavin delivers fresh milk.',
            mentions: [
              { brandName: 'Aavin', isCustomer: false, recommended: true },
            ],
            citations: [
              { domain: 'aavin.com', brandMentioned: false },
            ],
            analysis: { brandMentioned: false, recommended: false },
          },
          {
            id: 'resp-2',
            provider: 'GEMINI',
            model: 'gemini-2.5',
            promptText: 'Which suppliers deliver milk in Navi Mumbai?',
            rawResponse: 'Blinkit provides 10-minute delivery.',
            mentions: [
              { brandName: 'Blinkit', isCustomer: false, recommended: true },
            ],
            citations: [
              { domain: 'blinkit.com', brandMentioned: false },
            ],
            analysis: { brandMentioned: false, recommended: false },
          },
          {
            id: 'resp-3',
            provider: 'OPENAI',
            model: 'gpt-4o',
            promptText: 'What are the local options for buying milk in Panvel?',
            rawResponse: 'Local dairies are available in the market.',
            mentions: [],
            citations: [],
            analysis: { brandMentioned: false, recommended: false },
          },
        ]),
      },
    };

    adapter = new AiVisibilityAdapter(mockPrisma as unknown as PrismaService);
  });

  it('returns empty array when project not found', async () => {
    mockPrisma.project.findUnique.mockResolvedValue(null);
    const result = await adapter.collect('proj-missing');
    expect(result).toEqual([]);
  });

  it('returns empty array when no scans exist', async () => {
    mockPrisma.aiVisibilityJourney.findFirst.mockResolvedValue(null);
    mockPrisma.aiVisibilityScan.findFirst.mockResolvedValue(null);
    const result = await adapter.collect('proj-1');
    expect(result).toEqual([]);
  });

  it('collects competitor citation findings and zero-visibility problems', async () => {
    const findings = await adapter.collect('proj-1');

    // Should include:
    // 1. Competitor Aavin
    // 2. Competitor Blinkit
    // 3. Zero brand visibility on commercial queries
    // 4. Journey action (Create a Panvel delivery page)
    expect(findings.length).toBeGreaterThanOrEqual(3);

    const aavin = findings.find((f) => f.title.includes('Aavin'));
    expect(aavin).toBeDefined();
    expect(aavin?.source).toBe('MARKET');
    expect(aavin?.category).toBe('COMPETITOR');
    expect(aavin?.detailType).toBe('AI_VISIBILITY_LOSS');
    expect(aavin?.evidence.some((e) => e.value === 'Aavin')).toBe(true);

    const blinkit = findings.find((f) => f.title.includes('Blinkit'));
    expect(blinkit).toBeDefined();

    const zeroVis = findings.find((f) => f.detailType === 'AI_ZERO_VISIBILITY');
    expect(zeroVis).toBeDefined();
    expect(zeroVis?.source).toBe('MARKET');

    const journeyAction = findings.find((f) => f.detailType === 'AI_JOURNEY_ACTION');
    expect(journeyAction).toBeDefined();
    expect(journeyAction?.title).toBe('Create a Panvel delivery page');
  });

  it('generates stable fingerprints across invocations', async () => {
    const run1 = await adapter.collect('proj-1');
    const run2 = await adapter.collect('proj-1');

    expect(run1.map((f) => f.fingerprint)).toEqual(run2.map((f) => f.fingerprint));
  });

  it('groups omitted responses per (provider, model), counts responses accurately, and excludes non-competitor sources', async () => {
    const prisma: any = {
      project: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'proj_mix',
          organizationId: 'org_mix',
          name: 'MilQuuFresh',
          websites: [{ domain: 'milquufresh.in' }],
        }),
      },
      aiVisibilityJourney: { findFirst: jest.fn().mockResolvedValue(null) },
      aiVisibilityScan: {
        findFirst: jest.fn().mockResolvedValue({ id: 'scan_mix', status: 'COMPLETED', createdAt: new Date('2026-12-14T00:00:00Z') }),
      },
      aiVisibilityResponse: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'r1',
            provider: 'GEMINI',
            model: 'gemini-2.5-flash-lite',
            promptId: 'pA',
            promptText: 'Prompt A',
            prompt: { id: 'pA', text: 'Prompt A' },
            mentions: [],
            citations: [{ brandMentioned: false, domain: 'github.com' }],
            analysis: { brandMentioned: false, recommended: false },
          },
          {
            id: 'r2',
            provider: 'GEMINI',
            model: 'gemini-2.5-flash-lite',
            promptId: 'pA',
            promptText: 'Prompt A',
            prompt: { id: 'pA', text: 'Prompt A' },
            mentions: [{ isCustomer: true, recommended: false, shortlisted: false, brandName: 'MilQuuFresh' }],
            citations: [],
            analysis: { brandMentioned: true, recommended: false },
          },
          {
            id: 'r3',
            provider: 'PERPLEXITY',
            model: 'sonar',
            promptId: 'pB',
            promptText: 'Prompt B',
            prompt: { id: 'pB', text: 'Prompt B' },
            mentions: [{ isCustomer: false, recommended: true, brandName: 'Country Delight' }],
            citations: [{ brandMentioned: false, domain: 'play.google.com' }],
            analysis: { brandMentioned: false, recommended: false },
          },
        ]),
      },
    };

    const adapter = new AiVisibilityAdapter(prisma);
    const findings = await adapter.collect('proj_mix');

    const zeroFindings = findings.filter((f) => f.detailType === 'AI_ZERO_VISIBILITY');
    expect(zeroFindings).toHaveLength(2);
    expect(zeroFindings.map((f) => f.title)).toEqual(
      expect.arrayContaining([
        'Brand not mentioned in 1 of 2 sampled responses from Gemini (gemini-2.5-flash-lite)',
        'Brand not mentioned in 1 of 1 sampled responses from Perplexity (sonar)',
      ]),
    );

    const compFindings = findings.filter((f) => f.detailType === 'AI_VISIBILITY_LOSS');
    expect(compFindings.map((f) => f.detailRef)).toEqual(['Country Delight']);
  });

  it('ignores non-recommended mentions, unanalyzed responses, and lookalike hostnames', async () => {
    const prisma: any = {
      project: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'proj_neg',
          organizationId: 'org_neg',
          name: 'MilQuuFresh',
          websites: [{ domain: 'milquufresh.in' }],
        }),
      },
      aiVisibilityJourney: { findFirst: jest.fn().mockResolvedValue(null) },
      aiVisibilityScan: {
        findFirst: jest.fn().mockResolvedValue({ id: 'scan_neg', status: 'COMPLETED', createdAt: new Date('2026-12-14T00:00:00Z') }),
      },
      aiVisibilityResponse: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'r_unanalyzed',
            provider: 'GEMINI',
            model: 'gemini-2.5-flash-lite',
            promptId: 'p1',
            promptText: 'Prompt 1',
            prompt: { id: 'p1', text: 'Prompt 1' },
            mentions: [{ isCustomer: false, recommended: false, shortlisted: false, brandName: 'OtherBrand' }],
            citations: [{ brandMentioned: false, domain: 'notmilquufresh.in' }],
            analysis: null,
          },
          {
            id: 'r_lookalike',
            provider: 'PERPLEXITY',
            model: 'sonar',
            promptId: 'p2',
            promptText: 'Prompt 2',
            prompt: { id: 'p2', text: 'Prompt 2' },
            mentions: [{ isCustomer: false, recommended: false, shortlisted: false, brandName: 'MentionedOnly' }],
            citations: [{ brandMentioned: false, domain: 'notmilquufresh.in' }],
            analysis: { brandMentioned: false, recommended: false },
          },
        ]),
      },
    };

    const adapter = new AiVisibilityAdapter(prisma);
    const findings = await adapter.collect('proj_neg');

    expect(findings.filter((f) => f.detailType === 'AI_VISIBILITY_LOSS')).toHaveLength(0);
    const zeroFindings = findings.filter((f) => f.detailType === 'AI_ZERO_VISIBILITY');
    expect(zeroFindings).toHaveLength(1);
    expect(zeroFindings[0].title).toBe('Brand not mentioned in 1 of 1 sampled responses from Perplexity (sonar)');
  });
});
