import { GUARDS_METADATA } from '@nestjs/common/constants';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AiProvider } from '../ai-search/multi-ai-router/multi-ai-router.service';
import { AuditReportController } from './audit-report.controller';
import { AuditReportService, buildAuditPrompt, groundAuditAnalysis, normaliseAuditAnalysis } from './audit-report.service';
import { ISSUE_COPY } from '../issues/issue-copy';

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
    crawlJob: { findFirst: jest.fn().mockResolvedValue({ id: 'job1', healthScore: 72 }) },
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
  return { service: new AuditReportService(prisma as any, counts as any, groups as any, router as any), prisma, groups };
}

describe('AuditReportService', () => {
  it('preserves mixed member severities rather than escalating all group occurrences', async () => {
    const { service, prisma, groups } = setup({ generate: jest.fn() });
    (prisma as any).issue = { findMany: jest.fn().mockResolvedValue([
      { issueType: 'LONG_TITLE', severity: 'MEDIUM', affectedUrl: 'https://example.test/a' },
      { issueType: 'LONG_TITLE', severity: 'LOW', affectedUrl: 'https://example.test/b' },
    ]) };
    groups.groupsForProject.mockResolvedValue({ groups: [{
      title: 'Long titles', severity: 'MEDIUM', affectedCount: 2,
      summary: 'Measured title lengths', action: 'Review wording',
      sampleUrls: ['https://example.test/a', 'https://example.test/b'], issueType: 'LONG_TITLE',
    }] });
    const facts = await service.gatherFacts('p1');
    expect(facts.problemsBySeverity).toMatchObject({ MEDIUM: 1, LOW: 1 });
    expect(facts.findingOccurrences).toBe(2);
    expect(facts.problems[0].severityCounts).toEqual({ MEDIUM: 1, LOW: 1 });
  });

  it('counts the page facts from the latest crawl', async () => {
    const { service } = setup({ generate: jest.fn() });
    const facts = await service.gatherFacts('p1');
    expect(facts.site).toMatchObject({ domain: 'milquufresh.in', healthScore: null, healthScoreStatus: 'INSUFFICIENT_DATA' });
    expect(facts.pages).toMatchObject({ read: 3, broken: 1, slow: 1, thin: 1, missingTitle: 1, missingHeadline: 1, missingDescription: 1, hiddenFromGoogle: 1, withGoogleDetails: 1 });
    expect(facts.scope?.isVerifiedGooglebot).toBe(false);
    expect(facts.scope?.crawlerIdentity).toMatch(/Reigel Crawler.*NOT verified Googlebot/i);
    expect(facts.problems[0]).toMatchObject({ pages: 12, action: 'Write one or two sentences for each page' });
  });

  it('uses an explicitly selected crawl ID for grouped report findings', async () => {
    const { service, prisma } = setup({ generate: jest.fn() });
    const facts = await service.gatherFacts('p1', 'job1');
    expect(prisma.crawlJob.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: 'job1' }),
    }));
    expect(facts.scope?.crawlJobId).toBe('job1');
  });

  it('prevents mixed crawl runs, reconciles 1218+1=1219 fetch refusals, suppresses score on <25% readable coverage, and preserves full URLs for PDF', async () => {
    const longUrl = 'https://biancahome.com/collections/premium-egyptian-cotton-king-size-bedsheets/products/bianca-signature-400-tc-sateen-bedsheet-set-ivory';
    const prisma: any = {
      project: { findUnique: jest.fn().mockResolvedValue({ name: 'Bianca Home', websites: [{ id: 'w1', domain: 'biancahome.com' }] }) },
      crawlJob: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'job_single_run_abc',
          status: 'COMPLETED',
          healthScore: 57, // legacy stored score MUST be suppressed!
          pagesCrawled: 20,
          pagesDiscovered: 30,
          finishedAt: new Date('2026-12-07T08:00:00Z'),
          createdAt: new Date('2026-12-07T05:00:00Z'),
          qualityDiagnostics: {
            crawlStatus: 'PARTIAL',
            inventory: { urlsDiscovered: 30, filesLinked: 12, duplicates: 3, canonicalized: 1 },
          },
        }),
      },
      page: {
        findMany: jest.fn().mockResolvedValue([
          // Only 2 readable out of 20 attempted (10% < 25%) -> score must be suppressed!
          page({ url: 'https://biancahome.com/', statusCode: 200, indexability: 'INDEXABLE' }),
          page({ url: longUrl, statusCode: 200, metaDescription: '', indexability: 'INDEXABLE' }),
          // 16 blocked with blockedSuspected=true + 1 HTTP 403 with blockedSuspected=false => 17 fetch-refused (never 16 vs 17!)
          ...Array.from({ length: 16 }, (_, i) =>
            page({ url: `https://biancahome.com/products/blocked-${i}`, statusCode: 403, blockedSuspected: true, indexability: 'UNKNOWN' }),
          ),
          page({ url: 'https://biancahome.com/products/blocked-edge', statusCode: 403, blockedSuspected: false, indexability: 'UNKNOWN' }),
          page({ url: 'https://biancahome.com/products/timeout-1', statusCode: 0, fetchErrorKind: 'timeout', indexability: 'UNKNOWN' }),
        ]),
      },
      issue: {
        findMany: jest.fn().mockResolvedValue([
          { issueType: 'FETCH_BLOCKED_SUSPECTED', severity: 'HIGH', confidence: 'LIKELY', affectedUrl: 'https://biancahome.com/products/blocked-0' },
          { issueType: 'MISSING_META_DESCRIPTION', severity: 'MEDIUM', confidence: 'LIKELY', affectedUrl: longUrl },
        ]),
      },
      auditReportSnapshot: { create: jest.fn().mockResolvedValue({ id: 'snap_b' }), findFirst: jest.fn() },
    };
    const counts = { countsForProject: jest.fn().mockResolvedValue({ crawledAt: '2026-12-07T08:00:00Z', healthScore: 57, bySeverity: { CRITICAL: 0, HIGH: 17, MEDIUM: 1, LOW: 0 } }) };
    const groups = {
      groupsForProject: jest.fn().mockResolvedValue({
        groups: [
          {
            title: '17 pages blocked',
            severity: 'HIGH',
            affectedCount: 16, // intentionally stale count to verify reconciliation to 17!
            summary: 'Crawler refused',
            action: 'Check Search Console first',
            sampleUrls: ['https://biancahome.com/products/blocked-0'],
            issueType: 'FETCH_BLOCKED_SUSPECTED',
          },
          {
            title: '1 page missing meta description',
            severity: 'MEDIUM',
            affectedCount: 1,
            summary: 'Missing description',
            action: 'Add meta description',
            sampleUrls: [longUrl],
            issueType: 'MISSING_META_DESCRIPTION',
          },
        ],
      }),
    };
    const svc = new AuditReportService(prisma, counts as any, groups as any, { generate: jest.fn() } as any);
    const facts = await svc.gatherFacts('proj_bianca');

    // Single crawl run bound consistently for both page and issue queries
    expect(prisma.page.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { crawlJobId: 'job_single_run_abc' } }));
    expect(prisma.issue.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { crawlJobId: 'job_single_run_abc', status: 'OPEN' } }));
    expect(facts.scope?.crawlJobId).toBe('job_single_run_abc');
    expect(facts.scope?.searchConsoleConnected).toBe(false);
    expect(facts.scope?.analyticsConnected).toBe(false);

    // Reconciled populations
    expect(facts.reconciliation).toMatchObject({
      discovered: 30,
      attempted: 20,
      notFetched: 10,
      successful: 2,
      blocked: 17,
      errored: 0,
      unreachable: 1,
      attemptedReconciles: true,
      discoveryReconciles: true,
      indexabilityReconciles: true,
    });

    // Legacy 57/100 suppressed to null / INSUFFICIENT_DATA
    expect(facts.site?.healthScore).toBeNull();
    expect(facts.site?.healthScoreStatus).toBe('INSUFFICIENT_DATA');
    expect(facts.health?.status).toBe('INSUFFICIENT_DATA');

    // Blocked problem count reconciled to 17 (NOT 16) and crawlAccessIssuesCount separated from SEO defects
    const blockedProb = facts.problems.find((p) => p.issueType === 'FETCH_BLOCKED_SUSPECTED');
    expect(blockedProb?.pages).toBe(17);
    expect(blockedProb?.epistemicClass).toBe('INFERRED');
    expect(facts.crawlAccessIssuesCount).toBe(1);
    expect(facts.problemsBySeverity.HIGH).toBe(0);
    expect(facts.problemsBySeverity.MEDIUM).toBe(1);

    // Full untruncated URL preserved
    const metaProb = facts.problems.find((p) => p.issueType === 'MISSING_META_DESCRIPTION');
    expect(metaProb?.fullUrls).toContain(longUrl);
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
    expect(report).toMatchObject({ analysis: expect.objectContaining({ summary: expect.stringContaining('crawl job1') }), ideas, ideasError: null });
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
    expect(await failing.generate('p1')).toMatchObject({ analysis: expect.objectContaining({ summary: expect.stringContaining('crawl job1') }), ideas: null, ideasError: expect.stringContaining('could not be written') });
  });
});

describe('buildAuditPrompt', () => {
  it('carries the numbers and bans jargon in the answer', async () => {
    const { service } = setup({ generate: jest.fn() });
    const prompt = buildAuditPrompt(await service.gatherFacts('p1'));
    // This fixture lacks complete, valid URL evidence: the legacy score must be withheld.
    expect(prompt).toContain('health score SUPPRESSED');
    expect(prompt).not.toContain('health score 72/100');
    expect(prompt).toContain('confirmed HTTP error pages (404/410/5xx): 1');
    expect(prompt).toContain('fetch-refused / blocked outcome (401/403/429, cause unconfirmed): 0');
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

  it('turns Cloudflare email-protection 404s into a normal-browser verification task', () => {
    const result = groundAuditAnalysis(
      {
        summary: 'One address returned a 404.',
        scoreExplained: '',
        fixes: [{
          title: 'Fix broken links',
          priority: 'high',
          whatIsWrong: 'The email-protection address is broken.',
          whyItMatters: 'Visitors may hit a dead end.',
          steps: ['Redirect the address to a live page.'],
          whoCanFix: 'developer',
          effort: 'low',
          pages: 1,
          issueType: 'BROKEN_LINK_4XX',
        }],
        quickWins: [],
        whatIsGood: ['3 URLs were discovered but could not be fetched.'],
        plan: [],
        dataGaps: [],
      },
      {
        site: { name: 'Reigel', domain: 'reigel.in', crawledAt: '2026-12-10T12:00:00Z', healthScore: 91 },
        scope: {
          crawlJobId: 'reigel-run',
          crawledAt: '2026-12-10T12:00:00Z',
          crawlStatus: 'COMPLETED',
          crawlerIdentity: 'Reigel Crawler',
          userAgent: 'GrowthXBot',
          isVerifiedGooglebot: false,
          renderMode: 'hybrid',
          renderedPages: 11,
          excludedUrlClasses: [],
          searchConsoleConnected: false,
          analyticsConnected: false,
        },
        pages: { read: 12, attempted: 13, broken: 1, slow: 0, averageResponseMs: 155, thin: 0, medianWords: 178, missingTitle: 0, missingDescription: 0, missingHeadline: 0, hiddenFromGoogle: 7, withGoogleDetails: 1 },
        reconciliation: {
          discovered: 16, notFetched: 3, attempted: 13, fetchedWithResponse: 13,
          successful: 12, redirected: 0, blocked: 0, errored: 1, unreachable: 0,
          excludedFiles: 0, deduplicated: 0, canonicalized: 0, indexable: 0,
          nonIndexable: 0, indexabilityUnknown: 13, indexableAssessed: 0,
          attemptedReconciles: true, discoveryReconciles: true,
          indexabilityReconciles: true, reconciliationNote: null,
        },
        problemsBySeverity: { HIGH: 1 },
        problems: [{
          title: '1 link on your site leads to pages that do not exist',
          severity: 'HIGH',
          pages: 1,
          why: '',
          action: 'Replace or redirect this address',
          exampleUrls: ['https://reigel.in/cdn-cgi/l/email-protection'],
          fullUrls: ['https://reigel.in/cdn-cgi/l/email-protection'],
          issueType: 'BROKEN_LINK_4XX',
          evidence: 'HTTP Status Code: 404',
        }],
        moreProblems: 0,
      } as any,
    );
    expect(result.fixes[0]).toMatchObject({
      title: 'Check the email link in a normal browser before changing it',
      priority: 'medium',
      issueType: 'BROKEN_LINK_4XX',
    });
    expect(result.fixes[0].steps[0]).toMatch(/normal browser/i);
    expect(result.fixes[0].steps.join(' ')).toMatch(/If the link works, leave it unchanged/i);
    expect(result.fixes[0].steps.join(' ')).toMatch(/do not redirect the provider-generated address/i);
    expect(result.fixes[0].whatIsWrong).toMatch(/referring page was not recorded/i);
    expect(result.summary).toMatch(/first action is verification, not a redirect/i);
    expect(result.whatIsGood?.join(' ')).toContain('readable HTTP 2xx responses from 12 pages');
    expect(result.whatIsGood?.join(' ')).not.toMatch(/3 URLs|not fetched/i);
  });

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
    expect(productFix.steps.join(' ')).toContain('confirmed current stock status');
    expect(productFix.steps.join(' ')).not.toContain('[CONFIRM');
    expect(JSON.stringify(result)).not.toContain('₹90');
    expect(JSON.stringify(result)).toContain('PROPOSED EXPANSION ONLY');
    expect(JSON.stringify(result)).toContain('confirm service coverage with the owner');
  });

  it('replaces contradictory model totals with the selected crawl’s severity, coverage, and score facts', () => {
    const result = groundAuditAnalysis(
      {
        summary: 'The crawler identified 258 urgent or high-priority issues.',
        scoreExplained: 'The score is 20/100 based on 12 pages.',
        fixes: [], quickWins: [],
        whatIsGood: [
          'We did not have access to Google Analytics data to measure visitor behavior.',
          'Google Search Console data (no clicks/impressions measured).',
          'We could not measure actual visitor behavior or specific search rankings as Google Analytics and Search Console data were not analyzed for this report.',
          'We could not measure actual visitor behavior or specific search rankings as Google Analytics and Search Console data were not analyzed for this report; traffic and conversions were not measured here.',
        ],
        plan: [], dataGaps: [],
      },
      {
        site: { name: 'MilQuuFresh', domain: 'milquufresh.in', crawledAt: '2026-12-10T10:00:00.000Z', crawlJobId: '0acea482-run', healthScore: 51, healthScoreStatus: 'SCORED' },
        scope: {
          crawlJobId: '0acea482-run', crawledAt: '2026-12-10T10:00:00.000Z', crawlStatus: 'COMPLETED',
          crawlerIdentity: 'Reigel Crawler', userAgent: 'GrowthXBot', isVerifiedGooglebot: false,
          renderMode: 'static_http', renderedPages: 0, excludedUrlClasses: [],
          searchConsoleConnected: true, analyticsConnected: true,
          searchConsoleState: 'DATA_AVAILABLE', analyticsState: 'DATA_AVAILABLE',
          searchConsoleDataUsed: true, analyticsDataUsed: false,
        },
        reconciliation: {
          discovered: 43, notFetched: 2, attempted: 41, fetchedWithResponse: 41, successful: 41,
          redirected: 0, blocked: 0, errored: 0, unreachable: 0, excludedFiles: 0,
          deduplicated: 0, canonicalized: 2, indexable: 36, nonIndexable: 5, indexabilityUnknown: 0,
          indexableAssessed: 41, attemptedReconciles: true, discoveryReconciles: true,
          indexabilityReconciles: true, reconciliationNote: null,
        },
        health: {
          score: 51, status: 'SCORED', insufficientDataReason: null, pagesAttempted: 41, pagesScored: 41,
          pagesExcluded: 0, coverageRatio: 1, formula: 'Score = 100 - ((sum of per-URL capped penalties) / (pagesScored × 20)) × 100',
          weights: { CRITICAL: 20, HIGH: 8, MEDIUM: 3, LOW: 1 },
          confidenceMultipliers: { CONFIRMED: 1, LIKELY: 0.8, ADVISORY: 0.5 }, maxPenaltyPerUrl: 20,
          excludedCategories: [], penalties: [], totalPenalty: 402, normalizedPenalty: 49, note: 'scored',
        },
        pages: { discovered: 43, notFetched: 2, attempted: 41, read: 41, redirected: 0, blocked: 0, broken: 0, unreachable: 0, slow: 0, averageResponseMs: 200, thin: 0, medianWords: 500, missingTitle: 0, missingDescription: 0, missingHeadline: 0, hiddenFromGoogle: 0, withGoogleDetails: 0 },
        problemsBySeverity: { CRITICAL: 0, HIGH: 79, MEDIUM: 40, LOW: 10 },
        problems: [{ title: 'Duplicate title tags', severity: 'HIGH', pages: 36, why: 'Duplicate tags observed', action: 'Compare initial and rendered titles, then remove only the redundant output.', exampleUrls: ['https://milquufresh.in/'], issueType: 'MULTIPLE_TITLE_TAGS', evidence: 'Initial HTML: one; rendered HTML: two identical title values.' }],
        moreProblems: 13,
      } as any,
    );

    expect(result.summary).toContain('79 high');
    expect(result.summary).toContain('43 URLs: 41 attempted, 41 read');
    expect(result.summary).toContain('Search Console was DATA_AVAILABLE and its organic clicks informed priority');
    expect(result.summary).not.toContain('258');
    expect(result.scoreExplained).toContain('41 URLs with a score-eligible HTTP response');
    expect(result.scoreExplained).toMatch(/readable 2xx coverage/i);
    expect(result.scoreExplained).not.toContain('20/100');
    expect(result.dataGaps.join(' ')).not.toMatch(/Google Analytics 4 is not connected/i);
    expect(result.dataGaps.join(' ')).toMatch(/Google Analytics 4 is connected, but its data was not used/i);
    expect(result.summary).toContain('Search Console was DATA_AVAILABLE and its organic clicks informed priority');
    expect(result.summary).toMatch(/Google Analytics 4 is connected, but its data was not used in this audit report/);
    expect(result.whatIsGood?.join(' ')).not.toMatch(/not connected|not used|not analyzed|could not measure|not fetched/i);
    expect(result.dataGaps.join(' ')).toMatch(/Google Analytics 4 is connected, but its data was not used/i);
  });

  it('replaces lack-of-access and connect-again prose when Google integrations are already connected', () => {
    const result = groundAuditAnalysis(
      {
        summary: 'A summary.',
        scoreExplained: '',
        fixes: [],
        quickWins: [],
        whatIsGood: [],
        plan: [{ week: 'Week 4', actions: ['Connect Google Search Console to monitor how your pages appear in search results.'] }],
        dataGaps: ['We do not have access to your Google Search Console or Google Analytics data, so we cannot measure actual visitor traffic or current search rankings.'],
      },
      {
        site: null,
        scope: {
          crawlJobId: 'connected-run',
          crawledAt: '2026-12-10T12:00:00Z',
          crawlStatus: 'COMPLETED',
          crawlerIdentity: 'Reigel Crawler',
          userAgent: 'GrowthXBot',
          isVerifiedGooglebot: false,
          renderMode: 'hybrid',
          renderedPages: 1,
          excludedUrlClasses: [],
          searchConsoleConnected: true,
          analyticsConnected: true,
          searchConsoleState: 'DATA_AVAILABLE',
          analyticsState: 'DATA_AVAILABLE',
          searchConsoleDataUsed: false,
          analyticsDataUsed: false,
        },
        pages: null,
        problemsBySeverity: {},
        problems: [],
        moreProblems: 0,
      } as any,
    );

    const narrative = JSON.stringify(result);
    expect(narrative).toMatch(/Search Console was DATA_AVAILABLE but its data was not used/i);
    expect(narrative).toMatch(/Google Analytics 4 is connected, but its data was not used/i);
    expect(narrative).not.toMatch(/do not have access|connect Google Search Console/i);
  });

  it('describes identical repeated head tags without claiming conflicting values or measured search impact', () => {
    const result = groundAuditAnalysis(
      {
        summary: 'A summary.',
        scoreExplained: '',
        fixes: [{
          title: 'Remove duplicate page titles',
          priority: 'high',
          whatIsWrong: 'Different titles confuse search engines.',
          whyItMatters: 'Google may show outdated titles.',
          steps: ['Remove the conflicting title.'],
          whoCanFix: 'developer',
          effort: 'low',
          pages: 1,
          issueType: 'MULTIPLE_TITLE_TAGS',
        }],
        quickWins: [], whatIsGood: [], plan: [], dataGaps: [],
      },
      {
        site: null,
        pages: null,
        problemsBySeverity: { MEDIUM: 1 },
        problems: [{
          title: 'Multiple title tags', severity: 'MEDIUM', pages: 1, why: '', action: '',
          exampleUrls: ['https://example.com/'], fullUrls: ['https://example.com/'],
          issueType: 'MULTIPLE_TITLE_TAGS', evidence: 'Initial HTML: 1 <title> | Rendered HTML: 2 <title> | Distinct values: 1 ("Example | Brand" | "Example | Brand")',
        }],
        moreProblems: 0,
      } as any,
    );

    expect(result.fixes[0].whatIsWrong).toMatch(/one distinct value.*repeated tags are identical/i);
    expect(result.fixes[0].whyItMatters).toMatch(/effect on search display or rankings was not measured/i);
    expect(result.fixes[0].whatIsWrong).not.toMatch(/different titles|confuse search engines/i);
  });

  it('keeps quote-led businesses from receiving fixed-price Offer instructions and unsupported orphan claims', () => {
    const result = groundAuditAnalysis(
      {
        summary: 'A summary.', scoreExplained: '',
        fixes: [{
          title: 'Add B2B details', priority: 'low', whatIsWrong: 'Offer details are missing.',
          whyItMatters: 'Add pricing for rich results.', steps: ['Add Offer price and stock.'],
          whoCanFix: 'developer', effort: 'low', pages: 1, issueType: 'SCHEMA_PRODUCT_OFFERS',
        }],
        quickWins: [], whatIsGood: [], plan: [], dataGaps: [],
      },
      {
        site: null, businessProfile: { businessType: 'B2B Food Processing and Export', platform: 'web', confidence: 'high' },
        pages: null, problemsBySeverity: { LOW: 1 },
        problems: [{ title: 'B2B quote specifications', severity: 'LOW', pages: 1, why: '', action: '',
          exampleUrls: ['https://example.com/product'], fullUrls: ['https://example.com/product'],
          issueType: 'SCHEMA_PRODUCT_OFFERS', evidence: 'Offer price and availability not found' }],
        moreProblems: 0,
      } as any,
    );

    expect(result.fixes[0].title).toMatch(/confirm whether fixed-price/i);
    expect(result.fixes[0].steps.join(' ')).toMatch(/quote-only.*keep fixed-price Offer markup out/i);
    expect(result.fixes[0].steps.join(' ')).not.toMatch(/add Offer structured data/i);
    expect(ISSUE_COPY.ORPHAN_PAGE.cost).toMatch(/sitemap|discovered/i);
    expect(ISSUE_COPY.ORPHAN_PAGE.cost).not.toMatch(/cannot find|unranked/i);
    expect(ISSUE_COPY.MULTIPLE_META_DESCRIPTIONS.cost).not.toMatch(/confuse Google|outdated template/i);
    expect(ISSUE_COPY.LONG_META_DESCRIPTION.cost).not.toMatch(/ends in|cut off/i);
    expect(ISSUE_COPY.LONG_META_DESCRIPTION.title).not.toMatch(/cut off/i);
    expect(ISSUE_COPY.SHORT_META_DESCRIPTION.title).not.toMatch(/sell the click/i);
  });

  it('uses observational copy for URL hygiene, noindex, and crawler 4xx findings', () => {
    expect(ISSUE_COPY.URL_STRUCTURE_ISSUE.cost).toMatch(/did not measure.*click impact/i);
    expect(ISSUE_COPY.NOINDEX_DETECTED.cost).toMatch(/depends on whether each URL is intended/i);
    expect(ISSUE_COPY.BROKEN_LINK_4XX.cost).toMatch(/visitor impact depends on the exact link/i);
    expect(ISSUE_COPY.URL_STRUCTURE_ISSUE.cost).not.toMatch(/get fewer clicks/i);
    expect(ISSUE_COPY.BROKEN_LINK_4XX.cost).not.toMatch(/Google reads broken links/i);
  });

  it('strips Googlebot-whitelist and confirmed-firewall claims when Search Console is not connected, and overrides scoreExplained when score is suppressed', () => {
    const result = groundAuditAnalysis(
      {
        summary: 'Your security firewall is blocking Google from crawling 1,219 pages. Whitelist Googlebot immediately.',
        scoreExplained: 'Your site scored 57/100.',
        fixes: [
          {
            title: 'Whitelist Googlebot in your security firewall',
            priority: 'high',
            whatIsWrong: 'Your firewall is blocking Google on 1,219 pages.',
            whyItMatters: 'Googlebot is blocked from your store.',
            steps: ['Whitelist Googlebot in Cloudflare WAF rules immediately.'],
            whoCanFix: 'developer',
            effort: 'low',
            pages: 1219,
          },
        ],
        quickWins: [],
        whatIsGood: [],
        plan: [],
        dataGaps: [],
      },
      {
        site: { name: 'Bianca Home', domain: 'biancahome.com', crawledAt: '2026-12-07T08:00:00Z', healthScore: null, healthScoreStatus: 'INSUFFICIENT_DATA' },
        scope: {
          crawlJobId: 'job_1',
          crawledAt: '2026-12-07T08:00:00Z',
          crawlStatus: 'PARTIAL',
          crawlerIdentity: 'Reigel Crawler (GrowthXBot — NOT verified Googlebot)',
          userAgent: 'Chrome',
          isVerifiedGooglebot: false,
          renderMode: 'static_http',
          renderedPages: 0,
          excludedUrlClasses: [],
          searchConsoleConnected: false,
          analyticsConnected: false,
        },
        health: {
          score: null,
          status: 'INSUFFICIENT_DATA',
          insufficientDataReason: 'Only 172 of 1,401 attempted URLs (12%) were readable. Numeric score suppressed.',
          pagesAttempted: 1401,
          pagesScored: 172,
          pagesExcluded: 1229,
          coverageRatio: 0.123,
          formula: 'Score = 100 - ...',
          weights: { CRITICAL: 20, HIGH: 8, MEDIUM: 3, LOW: 1 },
          confidenceMultipliers: { CONFIRMED: 1, LIKELY: 0.8, ADVISORY: 0.5 },
          maxPenaltyPerUrl: 20,
          excludedCategories: [],
          penalties: [],
          totalPenalty: 0,
          normalizedPenalty: 0,
          note: 'Suppressed',
        },
        pages: { read: 172, attempted: 1401, blocked: 1219, broken: 0, slow: 0, averageResponseMs: 393, thin: 32, medianWords: 400, missingTitle: 0, missingDescription: 115, missingHeadline: 0, hiddenFromGoogle: 23, withGoogleDetails: 150 },
        problemsBySeverity: { CRITICAL: 0, HIGH: 5, MEDIUM: 474, LOW: 0 },
        problems: [
          {
            title: '1,219 pages could not be fetched by our audit tool (cause unconfirmed)',
            severity: 'HIGH',
            pages: 1219,
            why: 'Incomplete audit coverage',
            action: 'Verify in Search Console first',
            exampleUrls: ['https://biancahome.com/products/bedsheet-1'],
            fullUrls: ['https://biancahome.com/products/bedsheet-1'],
            issueType: 'FETCH_BLOCKED_SUSPECTED',
            evidence: 'HTTP 403',
            epistemicClass: 'INFERRED',
          },
        ],
        moreProblems: 0,
      },
    );

    expect(result.summary).not.toMatch(/whitelist googlebot/i);
    expect(result.summary).toMatch(/Search Console/i);
    expect(result.scoreExplained).toContain('Numeric score suppressed');
    expect(result.fixes[0].title).not.toMatch(/whitelist googlebot/i);
    expect(result.fixes[0].prerequisites?.[0]).toMatch(/Search Console/i);
    expect(result.fixes[0].steps.join(' ')).not.toMatch(/whitelist googlebot/i);
    expect(result.dataGaps.join(' ')).toMatch(/Search Console is not connected/i);
    expect(result.dataGaps.join(' ')).toMatch(/Analytics 4 is not connected/i);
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

  it('preserves legacy report facts and marks unknown crawl provenance for regeneration', async () => {
    const legacySnapshot: any = {
      generatedAt: '2026-12-07T08:00:00.000Z',
      model: 'gemini-3.1-flash-lite',
      analysisError: null,
      facts: {
        site: { name: 'Bianca Home', domain: 'biancahome.com', crawledAt: '2026-12-07T06:00:00.000Z', healthScore: 57 },
        pages: { read: 172, broken: 1, slow: 0, averageResponseMs: 393, thin: 32, medianWords: 200, missingTitle: 0, missingDescription: 115, missingHeadline: 10, hiddenFromGoogle: 23, withGoogleDetails: 100 },
        problemsBySeverity: { CRITICAL: 0, HIGH: 1234, MEDIUM: 474, LOW: 223 },
        problems: [],
        moreProblems: 0,
      },
      analysis: {
        summary: 'Your security firewall is blocking Google. Site score is 57/100.',
        scoreExplained: '57/100 because 1,218 pages were blocked.',
        fixes: [
          {
            title: 'Whitelist Googlebot in WAF',
            priority: 'high',
            whatIsWrong: 'Security firewall is blocking Googlebot.',
            whyItMatters: 'Google cannot crawl your site.',
            steps: ['Whitelist Googlebot in Cloudflare immediately.'],
            whoCanFix: 'developer',
            effort: 'low',
            pages: 1218,
          },
        ],
        quickWins: [],
        whatIsGood: [],
        plan: [],
        dataGaps: [],
      },
    };

    const router = { generate: jest.fn() };
    const { service, prisma } = setup(router);
    prisma.auditReportSnapshot.findFirst.mockResolvedValue({ id: 'snap_legacy', report: legacySnapshot });

    const upgraded = await service.latest('p1');
    expect(router.generate).not.toHaveBeenCalled();
    expect(upgraded?.facts.site?.healthScore).toBe(57);
    expect(upgraded?.facts.scope?.runUnavailable).toBe(true);
    expect(upgraded?.crawlRunId).toBeNull();
    expect(upgraded?.analysis?.summary).toMatch(/firewall is blocking Google/i);
  });
});
