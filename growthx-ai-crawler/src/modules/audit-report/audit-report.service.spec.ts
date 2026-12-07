import { GUARDS_METADATA } from '@nestjs/common/constants';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AiProvider } from '../ai-search/multi-ai-router/multi-ai-router.service';
import { AuditReportController } from './audit-report.controller';
import { AuditReportService, buildAuditPrompt, groundAuditAnalysis, normaliseAuditAnalysis } from './audit-report.service';

const page = (over: Record<string, unknown> = {}) => ({
  statusCode: 200,
  responseTimeMs: 400,
  wordCount: 600,
  title: 'Cow milk',
  metaDescription: 'Fresh milk',
  h1: ['Cow milk'],
  indexability: 'INDEXABLE',
  _count: { schemas: 0 },
  ...over,
});

function setup(router: { generate: jest.Mock }, crawledAt: string | null = '2026-09-24T00:00:00Z') {
  const prisma = {
    project: { findUnique: jest.fn().mockResolvedValue({ name: 'MilQuu Fresh', websites: [{ id: 'w1', domain: 'milquufresh.in' }] }) },
    crawlJob: { findFirst: jest.fn().mockResolvedValue({ id: 'job1' }) },
    page: {
      findMany: jest.fn().mockResolvedValue([
        page(),
        page({ statusCode: 404 }),
        page({ responseTimeMs: 2400, wordCount: 120, title: '', h1: [], _count: { schemas: 2 } }),
        page({ metaDescription: null, indexability: 'NOINDEX' }),
      ]),
    },
    auditReportSnapshot: { create: jest.fn().mockResolvedValue({ id: 'snap1' }), findFirst: jest.fn() },
  };
  const counts = { countsForProject: jest.fn().mockResolvedValue({ crawledAt, healthScore: 72, bySeverity: { CRITICAL: 1, HIGH: 3, MEDIUM: 0, LOW: 2 } }) };
  const groups = {
    groupsForProject: jest.fn().mockResolvedValue({
      groups: [
        {
          title: '12 pages let Google write their own description — usually badly',
          severity: 'HIGH',
          affectedCount: 12,
          summary: 'The grey text under your link is your sales pitch',
          action: 'Write one or two sentences for each page',
          sampleUrls: ['https://milquufresh.in/a', 'https://milquufresh.in/b'],
          issueType: 'MISSING_META_DESCRIPTION',
        },
      ],
    }),
  };
  return { service: new AuditReportService(prisma as any, counts as any, groups as any, router as any), prisma };
}

describe('AuditReportService', () => {
  it('counts the page facts from the latest crawl', async () => {
    const { service } = setup({ generate: jest.fn() });
    const facts = await service.gatherFacts('p1');
    expect(facts.site).toMatchObject({ domain: 'milquufresh.in', healthScore: 72 });
    expect(facts.pages).toMatchObject({ read: 3, broken: 1, slow: 1, thin: 1, missingTitle: 1, missingHeadline: 1, missingDescription: 1, hiddenFromGoogle: 1, withGoogleDetails: 1 });
    expect(facts.problems[0]).toMatchObject({ pages: 12, action: 'Write one or two sentences for each page' });
  });

  it('asks Gemini only, in plain words, and stores the report', async () => {
    const router = {
      generate: jest.fn().mockResolvedValue({
        model: 'gemini-3.1-flash-lite',
        refused: false,
        text: '```json\n{"summary":"Mostly healthy.","fixes":[{"title":"b","priority":"low"},{"title":"a","priority":"critical","whoCanFix":"web developer","steps":["x"]}]}\n```',
      }),
    };
    const { service, prisma } = setup(router);
    const report = await service.generate('p1', 'o1');
    expect(router.generate).toHaveBeenCalledWith(expect.objectContaining({ maxTokens: 10000, allowFallback: true }));
    expect(report.analysis?.fixes.map((f) => [f.title, f.priority, f.whoCanFix])).toEqual([
      ['a', 'high', 'developer'],
      ['b', 'low', 'you'],
    ]);
    expect(report.snapshotId).toBe('snap1');
    expect(prisma.auditReportSnapshot.create).toHaveBeenCalled();
  });

  it('keeps the facts when Gemini fails, and says so when the site was never read', async () => {
    const failing = { generate: jest.fn().mockRejectedValue(new Error('GEMINI_API_KEY is not set')) };
    const r1 = await setup(failing).service.generate('p1');
    expect(r1.analysis).toBeNull();
    expect(r1.analysisError).toContain('GEMINI_API_KEY is not set');
    expect(r1.facts.problems).toHaveLength(1);

    const never = { generate: jest.fn() };
    const r2 = await setup(never, null).service.generate('p1');
    expect(never.generate).not.toHaveBeenCalled();
    expect(r2.analysisError).toContain("hasn't been read yet");
  });
});

describe('AuditReportService keyword and blog ideas', () => {
  const ideas = { keywords: [{ phrase: 'a2 milk delivery', why: 'x', usePage: null }], blogIdeas: [], model: 'gemini-3.1-flash-lite' };

  it('adds the suggestions beside the analysis, and stores them with the report', async () => {
    const router = { generate: jest.fn().mockResolvedValue({ text: JSON.stringify({ summary: 'ok', fixes: [] }), refused: false, model: 'gemini-3.1-flash-lite' }) };
    const { prisma } = setup(router);
    const contentIdeas = { forReport: jest.fn().mockResolvedValue({ ideas, ideasError: null }) };
    const service = new AuditReportService(prisma as any, { countsForProject: jest.fn().mockResolvedValue({ crawledAt: '2026-09-24T00:00:00Z', healthScore: 72, bySeverity: {} }) } as any, { groupsForProject: jest.fn().mockResolvedValue({ groups: [] }) } as any, router as any, contentIdeas as any);

    const report = await service.generate('p1', 'org1');

    expect(contentIdeas.forReport).toHaveBeenCalledWith('p1', 'org1');
    expect(report).toMatchObject({ analysis: expect.objectContaining({ summary: 'ok' }), ideas, ideasError: null });
    expect(prisma.auditReportSnapshot.create.mock.calls[0][0].data.report.ideas).toEqual(ideas);
  });

  it('keeps the suggestions when the analysis fails, and the analysis when the suggestions fail', async () => {
    const router = { generate: jest.fn().mockRejectedValue(new Error('timeout')) };
    const { prisma } = setup(router);
    const counts = { countsForProject: jest.fn().mockResolvedValue({ crawledAt: '2026-09-24T00:00:00Z', healthScore: 72, bySeverity: {} }) };
    const groups = { groupsForProject: jest.fn().mockResolvedValue({ groups: [] }) };
    const ok = new AuditReportService(prisma as any, counts as any, groups as any, router as any, { forReport: jest.fn().mockResolvedValue({ ideas, ideasError: null }) } as any);
    expect(await ok.generate('p1')).toMatchObject({ analysis: null, ideas });

    const router2 = { generate: jest.fn().mockResolvedValue({ text: JSON.stringify({ summary: 'ok' }), refused: false, model: 'gemini-3.1-flash-lite' }) };
    const failing = new AuditReportService(prisma as any, counts as any, groups as any, router2 as any, {
      forReport: jest.fn().mockResolvedValue({ ideas: null, ideasError: 'Keyword and blog ideas could not be written: x' }),
    } as any);
    expect(await failing.generate('p1')).toMatchObject({ analysis: expect.objectContaining({ summary: 'ok' }), ideas: null, ideasError: expect.stringContaining('could not be written') });
  });
});

describe('buildAuditPrompt', () => {
  it('carries the numbers and bans jargon in the answer', async () => {
    const { service } = setup({ generate: jest.fn() });
    const prompt = buildAuditPrompt(await service.gatherFacts('p1'));
    expect(prompt).toContain('health score 72/100');
    expect(prompt).toContain('broken pages (404/410/5xx): 1');
    expect(prompt).toContain('blocked by WAF/rate-limit (403/429): 0');
    expect(prompt).toContain('(12 pages)');
    expect(prompt).toContain('Never use jargon');
  });
});

describe('normaliseAuditAnalysis', () => {
  it('never throws on odd model output', () => {
    expect(normaliseAuditAnalysis('nope')).toEqual({ summary: '', scoreExplained: '', fixes: [], quickWins: [], whatIsGood: [], plan: [], dataGaps: [] });
    expect(normaliseAuditAnalysis({ fixes: [{ pages: -3 }] }).fixes[0]).toMatchObject({ title: 'Untitled problem', pages: 0, whoCanFix: 'you', priority: 'medium' });
  });
});

describe('groundAuditAnalysis', () => {
  const analysis = {
    summary: 'Most of your website is invisible or confusing to Google.',
    scoreExplained: '',
    fixes: [
      {
        title: 'Unblock Your Website from Google',
        priority: 'high' as const,
        whatIsWrong: 'Google cannot read /cart; update robots.txt to unblock the route.',
        whyItMatters: '',
        steps: ['Remove the Disallow rule from robots.txt.'],
        whoCanFix: 'developer' as const,
        effort: 'medium' as const,
        pages: 1,
      },
      {
        title: '8 product pages are missing price and stock details in search',
        priority: 'high' as const,
        whatIsWrong: 'Add ₹90 and set the stock status to In Stock for A2 milk.',
        whyItMatters: '',
        steps: ['Enter ₹90 and set availability to In Stock.'],
        whoCanFix: 'developer' as const,
        effort: 'medium' as const,
        pages: 8,
      },
    ],
    quickWins: ['Create a Juhu page with reliable morning delivery.'],
    whatIsGood: [],
    plan: [],
    dataGaps: [],
  };

  it('uses crawl counts instead of a broad invisibility claim, and replaces unsupported price and stock claims', () => {
    const result = groundAuditAnalysis(analysis, {
      site: null,
      pages: { read: 43, broken: 0, slow: 0, averageResponseMs: 300, thin: 0, medianWords: 400, missingTitle: 0, missingDescription: 0, missingHeadline: 0, hiddenFromGoogle: 7, withGoogleDetails: 36 },
      problemsBySeverity: {},
      problems: [
        { title: '1 utility page excluded from search', severity: 'LOW', pages: 1, why: '', action: '', exampleUrls: ['https://milquufresh.in/cart'], issueType: 'NOINDEX_DETECTED', evidence: 'meta robots: noindex' },
        { title: '8 product pages are missing price and stock details in search', severity: 'HIGH', pages: 8, why: '', action: '', exampleUrls: [], issueType: 'SCHEMA_PRODUCT_OFFERS', evidence: null },
      ],
      moreProblems: 0,
      businessContext: { missingAreas: ['Juhu'], catalogHighlights: [] } as any,
    });

    const utilityFix = result.fixes.find((fix) => fix.title === 'Unblock Your Website from Google')!;
    const productFix = result.fixes.find((fix) => fix.title.startsWith('8 product pages'))!;
    expect(result.summary).toContain('successfully read 43 pages');
    expect(result.summary).toContain('7 pages');
    expect(utilityFix.steps.join(' ')).toContain('Keep https://milquufresh.in/cart excluded');
    expect(utilityFix.steps.join(' ')).not.toContain('Remove the Disallow rule');
    expect(productFix.steps.join(' ')).toContain('[CONFIRM current stock status]');
    expect(JSON.stringify(result)).not.toContain('₹90');
    expect(JSON.stringify(result)).toContain('PROPOSED EXPANSION ONLY');
    expect(JSON.stringify(result)).toContain('confirm service coverage with the owner');
  });
});

describe('AuditReportController & AuditReportService tenant scoping (D-05)', () => {
  it('protects AuditReportController with JwtAuthGuard (project membership scope) and enforces org ownership in latest()', async () => {
    const guards = Reflect.getMetadata(GUARDS_METADATA, AuditReportController) || [];
    expect(guards).toContain(JwtAuthGuard);

    const { service, prisma } = setup({ generate: jest.fn() });
    (prisma.project as any).findFirst = jest.fn().mockResolvedValue(null);
    prisma.auditReportSnapshot.findFirst.mockResolvedValue({ id: 'snap_secret', report: { generatedAt: '2026-01-01' } });
    const controller = new AuditReportController(service);

    const denied = await controller.latest('proj_other', { organizationId: 'org_caller' });
    expect(denied).toBeNull();
    expect((prisma.project as any).findFirst).toHaveBeenCalledWith({
      where: { id: 'proj_other', organizationId: 'org_caller' },
      select: { id: true },
    });
    expect(prisma.auditReportSnapshot.findFirst).not.toHaveBeenCalled();

    (prisma.project as any).findFirst.mockResolvedValue({ id: 'proj_own' });
    const allowed = await controller.latest('proj_own', { organizationId: 'org_caller' });
    expect(allowed).toMatchObject({ snapshotId: 'snap_secret' });
  });
});
