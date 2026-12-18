import { BadRequestException } from '@nestjs/common';
import { DiagnosisService, formatDiagnosisAsText } from './diagnosis.service';
import { parseQuestion, validateAnswerAgainstBundle } from './diagnosis.logic';
import { InvestigationBundle } from './diagnosis.types';

function makeSnapshot(overrides?: {
  gscState?: string;
  ga4State?: string;
  gscProp?: string | null;
  ga4Prop?: string | null;
  ga4Name?: string | null;
}) {
  return {
    projectId: 'proj-1',
    expectedDomain: 'milquufresh.in',
    searchConsole: {
      provider: 'search_console' as const,
      state: (overrides?.gscState ?? 'DATA_AVAILABLE') as any,
      propertyId: overrides?.gscProp === undefined ? 'sc-domain:milquufresh.in' : overrides.gscProp,
      propertyName: null,
      verifiedDomainMatch: true,
      expectedDomain: 'milquufresh.in',
      lastSyncedAt: '2026-12-18T07:08:44.000Z',
      dataPeriodStart: '2026-11-20',
      dataPeriodEnd: '2026-12-17',
      rowCount: 150,
      nonZeroMetricCount: 100,
      statusMessage: 'Connected',
      usableForReporting: (overrides?.gscState ?? 'DATA_AVAILABLE') === 'DATA_AVAILABLE',
    },
    analytics: {
      provider: 'analytics' as const,
      state: (overrides?.ga4State ?? 'DATA_AVAILABLE') as any,
      propertyId: overrides?.ga4Prop === undefined ? 'properties/552477392' : overrides.ga4Prop,
      propertyName: overrides?.ga4Name === undefined ? 'milquufresh' : overrides.ga4Name,
      verifiedDomainMatch: null,
      expectedDomain: 'milquufresh.in',
      lastSyncedAt: '2026-12-18T07:08:50.000Z',
      dataPeriodStart: '2026-11-20',
      dataPeriodEnd: '2026-12-17',
      rowCount: 25,
      nonZeroMetricCount: 25,
      statusMessage: 'Connected',
      usableForReporting: (overrides?.ga4State ?? 'DATA_AVAILABLE') === 'DATA_AVAILABLE',
    },
    reportingConstraints: [],
  };
}

function makeReadyGa4Report(keyEvents: number | null = 0) {
  return {
    state: 'READY' as const,
    propertyName: 'milquufresh',
    lastSyncedAt: '2026-12-18T07:08:46.000Z',
    data: {
      startDate: '2026-11-20',
      endDate: '2026-12-17',
      totals: {
        sessions: 250,
        activeUsers: 158,
        engagementRate: 0.928,
        views: 2851,
        keyEvents,
      },
      landingPages: [
        { page: '/', sessions: 67, engagementRate: 0.91, keyEvents },
        { page: '/refund-policy', sessions: 33, engagementRate: 0.95, keyEvents },
        { page: '/product/pure-buffalo-milk', sessions: 10, engagementRate: 0.89, keyEvents },
        { page: '/milk-delivery-panvel', sessions: 8, engagementRate: 0.88, keyEvents },
        { page: '/subscribe', sessions: 8, engagementRate: 0.92, keyEvents },
      ],
      channels: [
        { channel: 'Direct', sessions: 104, users: 70, keyEvents },
        { channel: 'Organic Search', sessions: 94, users: 60, keyEvents },
      ],
    },
  };
}

describe('DiagnosisService', () => {
  let service: DiagnosisService;
  let prisma: any;
  let aiRouter: any;
  let googleState: any;
  let gscInsights: any;
  let ga4Reports: any;
  let reportContext: any;

  beforeEach(() => {
    prisma = {
      project: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'proj-1',
          name: 'milquufresh.in',
          organizationId: 'org-1',
        }),
      },
      website: {
        findFirst: jest.fn().mockResolvedValue({ id: 'web-1', domain: 'milquufresh.in' }),
        findMany: jest.fn().mockResolvedValue([{ id: 'web-comp-1', domain: 'countrydelight.in' }]),
      },
      competitorDomain: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'comp-1', domain: 'countrydelight.in', label: 'Country Delight' },
        ]),
      },
      crawlJob: {
        findFirst: jest.fn().mockImplementation(async ({ where }: any) => {
          if (where.websiteId === 'web-comp-1') {
            return {
              id: 'crawl-comp-1',
              status: 'COMPLETED',
              healthScore: 79,
              pagesCrawled: 225,
              pagesDiscovered: 229,
              finishedAt: new Date('2026-12-18T04:22:16.000Z'),
            };
          }
          return {
            id: 'crawl-1',
            status: 'COMPLETED',
            healthScore: 77,
            pagesCrawled: 39,
            pagesDiscovered: 41,
            finishedAt: new Date('2026-12-15T16:50:50.000Z'),
          };
        }),
      },
      issue: {
        findMany: jest.fn().mockResolvedValue([
          { issueType: 'MULTIPLE_TITLE_TAGS', severity: 'HIGH', affectedUrl: 'https://milquufresh.in/blog' },
          { issueType: 'MULTIPLE_META_DESCRIPTION', severity: 'HIGH', affectedUrl: 'https://milquufresh.in/about-us' },
        ]),
      },
      page: {
        findMany: jest.fn().mockImplementation(async ({ where }: any) => {
          if (where?.crawlJobId === 'crawl-comp-1') {
            return [
              {
                id: 'cp-1',
                url: 'https://countrydelight.in/milk-delivery-mumbai',
                statusCode: 200,
                pageType: 'LOCATION',
                title: 'Fresh Milk Delivery Mumbai',
                h1: ['Fresh Milk Delivery'],
                h2: ['Why Country Delight'],
                wordCount: 640,
                indexability: 'INDEXABLE',
                jsRequired: false,
                blockedSuspected: false,
              },
              {
                id: 'cp-2',
                url: 'https://countrydelight.in/buffalo-milk',
                statusCode: 200,
                pageType: 'PRODUCT',
                title: 'Pure Buffalo Milk Online',
                h1: ['Buffalo Milk'],
                h2: [],
                wordCount: 420,
                indexability: 'INDEXABLE',
                jsRequired: false,
                blockedSuspected: false,
              },
              {
                id: 'cp-3',
                url: 'https://countrydelight.in/blocked',
                statusCode: 403,
                pageType: 'OTHER',
                title: null,
                h1: [],
                h2: [],
                wordCount: 0,
                indexability: 'UNKNOWN',
                jsRequired: false,
                blockedSuspected: true,
              },
            ];
          }
          return [
            {
              id: 'op-1',
              url: 'https://milquufresh.in/product/pure-buffalo-milk',
              statusCode: 200,
              pageType: 'PRODUCT',
              title: 'Pure Buffalo Milk — MilQuuFresh',
              h1: ['Pure Buffalo Milk'],
              h2: ['Nutrition'],
              wordCount: 310,
              indexability: 'INDEXABLE',
              jsRequired: true,
              blockedSuspected: false,
            },
            {
              id: 'op-2',
              url: 'https://milquufresh.in/milk-delivery-panvel',
              statusCode: 200,
              pageType: 'LOCATION',
              title: 'Fresh Milk Delivery in Panvel',
              h1: ['Milk Delivery Panvel'],
              h2: [],
              wordCount: 280,
              indexability: 'INDEXABLE',
              jsRequired: false,
              blockedSuspected: false,
            },
          ];
        }),
      },
      schema: {
        findMany: jest.fn().mockResolvedValue([
          { pageId: 'op-1', schemaType: 'PRODUCT', isValid: false },
          { pageId: 'cp-2', schemaType: 'PRODUCT', isValid: true },
        ]),
      },
      urlIndexInspection: {
        findMany: jest.fn().mockResolvedValue([
          {
            url: 'https://milquufresh.in/milk-delivery-panvel',
            verdict: 'PASS',
            coverageState: 'Submitted and indexed',
            indexingState: 'INDEXING_ALLOWED',
            inspectedAt: new Date('2026-12-16T10:00:00.000Z'),
            error: null,
          },
        ]),
      },
      serpSnapshot: { findMany: jest.fn().mockResolvedValue([]) },
      competitorFinding: {
        findMany: jest.fn().mockResolvedValue([
          {
            category: 'CONTENT_GAP',
            summary: 'Rival has detailed buffalo milk comparison FAQ',
            detail: 'Country Delight publishes FAQ schema on buffalo milk page.',
            sourceUrl: 'https://countrydelight.in/buffalo-milk',
            sourcePlatform: 'WEBSITE',
            observedAt: new Date('2026-12-18T04:22:16.000Z'),
            competitor: { domain: 'countrydelight.in' },
          },
        ]),
      },
      backlinkDomainSnapshot: { findMany: jest.fn().mockResolvedValue([]) },
      backlink: {
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
      },
      gbpLocationProfile: { findMany: jest.fn().mockResolvedValue([]) },
      localLocation: { findMany: jest.fn().mockResolvedValue([]) },
      placesListingSnapshot: { findMany: jest.fn().mockResolvedValue([]) },
      savedPlan: {
        findMany: jest.fn().mockResolvedValue([
          {
            title: 'Fix Product schema on buffalo milk page',
            category: 'technical',
            source: 'TECHNICAL_AUDIT',
            priority: 'HIGH',
            status: 'STAGED',
            affectedUrl: '/product/pure-buffalo-milk',
            stagedAt: new Date('2026-12-15T17:00:00.000Z'),
            evidence: 'Incomplete Offer schema',
          },
        ]),
      },
      aiVisibilityScan: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'scan-1',
          status: 'PARTIAL',
          completedAt: new Date('2026-12-11T11:18:58.000Z'),
          createdAt: new Date('2026-12-11T11:00:00.000Z'),
        }),
      },
      aiVisibilityResponse: {
        findMany: jest.fn().mockResolvedValue([
          {
            provider: 'PERPLEXITY',
            promptText: 'Best milk delivery in Navi Mumbai',
            analysis: { brandMentioned: true },
            citations: [{ domain: 'milquufresh.in' }, { domain: 'countrydelight.in' }],
          },
          {
            provider: 'GEMINI',
            promptText: 'Best milk delivery in Navi Mumbai',
            analysis: { brandMentioned: false },
            citations: [{ domain: 'countrydelight.in' }],
          },
        ]),
      },
    };

    googleState = {
      getProjectSnapshot: jest.fn().mockResolvedValue(makeSnapshot()),
    };

    gscInsights = {
      summary: jest.fn().mockResolvedValue({
        range: { start: '2026-11-20', end: '2026-12-17' },
        clicks: { current: 62, previous: 15 },
        impressions: { current: 3111, previous: 781 },
        ctr: { current: 0.0199, previous: 0.0192 },
        position: { current: 12.6, previous: 21.2 },
      }),
      top: jest.fn().mockImplementation(async (_pid: string, grain: string) => {
        if (grain === 'PAGE') {
          return [
            { key: 'https://milquufresh.in/', clicks: 10, impressions: 132, ctr: 0.0757, position: 3.8 },
            { key: 'https://milquufresh.in/milk-delivery-panvel', clicks: 7, impressions: 166, ctr: 0.0421, position: 5.5 },
            { key: 'https://milquufresh.in/milk-delivery-new-panvel', clicks: 1, impressions: 11, ctr: 0.0909, position: 9.0 },
          ];
        }
        return [
          { key: 'milk subscription', clicks: 4, impressions: 193, ctr: 0.0207, position: 11.3 },
          { key: 'milk delivery', clicks: 1, impressions: 181, ctr: 0.0055, position: 7.8 },
        ];
      }),
      strikingDistance: jest.fn().mockResolvedValue([
        { key: 'milk subscription', clicks: 4, impressions: 193, position: 11.3 },
      ]),
      declining: jest.fn().mockResolvedValue([]),
      queriesForPage: jest.fn().mockImplementation(async (_pid: string, url: string) => {
        if (url.includes('/milk-delivery-panvel')) {
          return [
            { query: 'old panvel', clicks: 1, impressions: 1, ctr: 1.0, position: 4.0 },
            { query: 'milk delivery app', clicks: 0, impressions: 1, ctr: 0, position: 2.0 },
          ];
        }
        return [];
      }),
    };

    ga4Reports = {
      read: jest.fn().mockResolvedValue(makeReadyGa4Report(0)),
    };

    reportContext = {
      buildForProject: jest.fn().mockResolvedValue({
        businessName: 'MilQuuFresh',
        industry: 'Dairy delivery',
        offerings: ['Fresh Cow Milk', 'Buffalo Milk'],
        serviceAreas: ['Navi Mumbai', 'Panvel'],
        coveredAreas: ['Panvel'],
        businessGoal: 'Daily milk subscriptions',
      }),
    };

    aiRouter = {
      generate: jest.fn().mockResolvedValue({
        provider: 'GEMINI',
        model: 'gemini-2.5-flash',
        text: JSON.stringify({
          directAnswer: 'Default valid answer.',
          measured: ['Measured item'],
          likelyExplanations: ['Likely explanation: test'],
          needsVerification: [],
          actions: [
            {
              title: 'Verify GA4 key events',
              target: 'milquufresh GA4 property',
              reason: 'Zero displayed key events',
              metricToMonitor: 'keyEvents',
              priority: 'HIGH',
              effort: 'LOW',
            },
          ],
        }),
      }),
    };

    service = new DiagnosisService(prisma, aiRouter, googleState, gscInsights, ga4Reports, reportContext);
  });

  it('Q1: reports exact GSC and GA4 metrics deterministically and recognizes both integrations connected', async () => {
    const q =
      'For milquufresh.in in the last 28 days, report Search Console clicks and impressions, and GA4 sessions and displayed key events for `/` and `/milk-delivery-panvel`.';
    const res = await service.investigate('proj-1', q, { rangeDays: 28 });

    expect(res.category).toBe('exact_metrics');
    expect(res.usedDeterministicAnswer).toBe(true);
    expect(aiRouter.generate).not.toHaveBeenCalled();

    const text = formatDiagnosisAsText(res);
    expect(text).toContain('62 clicks');
    expect(text).toContain('3,111 impressions');
    expect(text).toContain('/: 67 sessions, 0 displayed key events');
    expect(text).toContain('/milk-delivery-panvel: 8 sessions, 0 displayed key events');
    expect(text).toMatch(/Google Search Console is connected/i);
    expect(text).toMatch(/Google Analytics 4 is connected/i);
    expect(text).toMatch(/unconfigured or configured with zero completions/i);
  });

  it('Q1 variant without backticks also classifies as exact_metrics and extracts both paths', () => {
    const parsed = parseQuestion(
      'Read the current milquufresh.in workspace data: how many Search Console clicks and impressions, how many GA4 sessions on / and /milk-delivery-panvel, and how many key events are shown?',
      28,
    );
    expect(parsed.category).toBe('exact_metrics');
    expect(parsed.mentionedPaths).toContain('/');
    expect(parsed.mentionedPaths).toContain('/milk-delivery-panvel');
  });

  it('Q2: routes landing-page conversion questions to GA4 without injecting technical audit issues', async () => {
    aiRouter.generate.mockResolvedValue({
      provider: 'GEMINI',
      model: 'gemini-2.5-flash',
      text: JSON.stringify({
        directAnswer:
          'GA4 is connected (milquufresh, 2026-11-20 to 2026-12-17) with 250 total sessions. Several landing pages bring visits with 0 displayed key events, led by / (67 sessions), /refund-policy (33 sessions), and /milk-delivery-panvel (8 sessions). These numbers alone do not establish whether conversion events are configured or whether zero key events occurred.',
        measured: ['/: 67 sessions, 0 displayed key events', '/milk-delivery-panvel: 8 sessions, 0 displayed key events'],
        likelyExplanations: ['Needs verification: either key events are not configured in GA4 Admin or zero occurred.'],
        needsVerification: ['Check GA4 Admin key events and DebugView.'],
        actions: [
          {
            title: 'Verify GA4 key-event setup',
            target: 'milquufresh GA4 property',
            reason: '0 displayed key events cannot distinguish tracking gaps from zero conversions.',
            metricToMonitor: 'GA4 keyEvents',
            priority: 'HIGH',
            effort: 'LOW',
          },
        ],
      }),
    });

    const res = await service.investigate('proj-1', 'Which landing pages have visits but no recorded key events?');
    expect(res.category).toBe('conversion');
    expect(res.usedDeterministicAnswer).toBe(false);

    // Ensure technical audit was NOT sent in the LLM prompt
    const promptSent = aiRouter.generate.mock.calls[0][0].prompt as string;
    expect(promptSent).toContain('/milk-delivery-panvel');
    expect(promptSent).not.toContain('MULTIPLE_TITLE_TAGS');
    expect(prisma.issue.findMany).not.toHaveBeenCalled();

    const text = formatDiagnosisAsText(res);
    expect(text).toContain('67 sessions');
    expect(text).toMatch(/do not establish whether conversion events are configured/i);
  });

  it('Q3: acknowledges existing GSC visibility for /milk-delivery-panvel and attaches query breakdown', async () => {
    aiRouter.generate.mockResolvedValue({
      provider: 'GEMINI',
      model: 'gemini-2.5-flash',
      text: JSON.stringify({
        directAnswer:
          '/milk-delivery-panvel is appearing on Google and is not invisible: Search Console recorded 7 clicks and 166 impressions (avg position 5.5) from 2026-11-20 to 2026-12-17.',
        measured: ['/milk-delivery-panvel: 7 clicks, 166 impressions, pos 5.5', 'Query "old panvel": 1 click, 1 impression'],
        likelyExplanations: ['Likely explanation: at position 5.5, clicks depend on snippet relevance and local variation.'],
        needsVerification: ['Search Console anonymized 6 of 7 clicks in the query breakdown.'],
        actions: [
          {
            title: 'Refine title and meta description for Panvel delivery',
            target: '/milk-delivery-panvel',
            reason: 'Improve CTR from existing 166 impressions.',
            metricToMonitor: 'GSC CTR and clicks on /milk-delivery-panvel',
            priority: 'HIGH',
            effort: 'LOW',
          },
        ],
      }),
    });

    const res = await service.investigate('proj-1', 'Why is my Panvel page not appearing on Google?');
    expect(res.category).toBe('search_visibility');
    expect(res.evidence.some((e) => e.id === 'ev-gsc-page-/milk-delivery-panvel' && e.value.includes('7 clicks'))).toBe(true);
    expect(res.evidence.some((e) => e.entity.includes('old panvel'))).toBe(true);
    expect(gscInsights.queriesForPage).toHaveBeenCalledWith(
      'proj-1',
      'https://milquufresh.in/milk-delivery-panvel',
      expect.objectContaining({ days: 28 }),
    );
  });

  it('Q4: allows tracked competitor domain and records partial crawl flag', async () => {
    aiRouter.generate.mockResolvedValue({
      provider: 'GEMINI',
      model: 'gemini-2.5-flash',
      text: JSON.stringify({
        directAnswer: 'Country Delight (countrydelight.in) is tracked with 225/229 pages crawled (partial).',
        measured: ['countrydelight.in: 225/229 pages crawled, score 79/100'],
        likelyExplanations: ['Needs verification: competitor search rankings are not directly measured in GSC.'],
        needsVerification: ['4 of 229 discovered rival pages were not crawled.'],
        actions: [],
      }),
    });

    const res = await service.investigate('proj-1', 'Why does Country Delight appear instead of us for milk delivery?');
    expect(res.category).toBe('competitor');
    expect(res.evidence.some((e) => e.source === 'COMPETITOR' && e.value.includes('partial'))).toBe(true);
  });

  it('Q5: blocks unrelated domain questions before reading private GSC/GA4/audit data', async () => {
    await expect(
      service.investigate('proj-1', 'Why is brandkettle.co.in getting no impressions?'),
    ).rejects.toThrow(BadRequestException);

    expect(googleState.getProjectSnapshot).not.toHaveBeenCalled();
    expect(gscInsights.summary).not.toHaveBeenCalled();
    expect(ga4Reports.read).not.toHaveBeenCalled();
    expect(prisma.crawlJob.findFirst).not.toHaveBeenCalled();
  });

  it('Q6: represents disconnected, zero-results, loading, not-configured, error, and stale states separately', async () => {
    // Disconnected
    googleState.getProjectSnapshot.mockResolvedValueOnce(
      makeSnapshot({ gscState: 'NOT_CONNECTED', ga4State: 'NOT_CONNECTED', gscProp: null, ga4Prop: null, ga4Name: null }),
    );
    gscInsights.summary.mockResolvedValueOnce(null);
    gscInsights.top.mockResolvedValueOnce([]).mockResolvedValueOnce([]);
    ga4Reports.read.mockResolvedValueOnce({ state: 'NOT_CONNECTED', message: 'Not connected' });

    const disc = await service.investigate('proj-1', 'What is holding milquufresh.in growth back?');
    expect(disc.sourceStatuses.find((s) => s.source === 'GSC')?.state).toBe('DISCONNECTED');
    expect(disc.sourceStatuses.find((s) => s.source === 'GA4')?.state).toBe('DISCONNECTED');

    // Loading / never synced
    googleState.getProjectSnapshot.mockResolvedValueOnce(makeSnapshot({ gscState: 'SYNCING', ga4State: 'CONNECTED' }));
    gscInsights.summary.mockResolvedValueOnce(null);
    gscInsights.top.mockResolvedValueOnce([]).mockResolvedValueOnce([]);
    ga4Reports.read.mockResolvedValueOnce({ state: 'NEVER_SYNCED', propertyName: 'milquufresh', message: 'Sync pending' });

    const loading = await service.investigate('proj-1', 'Report Search Console clicks and GA4 sessions');
    expect(loading.sourceStatuses.find((s) => s.source === 'GSC')?.state).toBe('CONNECTED_LOADING');
    expect(loading.sourceStatuses.find((s) => s.source === 'GA4')?.state).toBe('CONNECTED_LOADING');

    // Not configured (property not selected)
    googleState.getProjectSnapshot.mockResolvedValueOnce(makeSnapshot({ gscState: 'AUTHORIZED', ga4State: 'AUTHORIZED' }));
    gscInsights.summary.mockResolvedValueOnce(null);
    gscInsights.top.mockResolvedValueOnce([]).mockResolvedValueOnce([]);
    ga4Reports.read.mockResolvedValueOnce({ state: 'NEEDS_SELECTION', message: 'Pick a property' });

    const unconf = await service.investigate('proj-1', 'Report Search Console clicks and GA4 sessions');
    expect(unconf.sourceStatuses.find((s) => s.source === 'GSC')?.state).toBe('NOT_CONFIGURED');
    expect(unconf.sourceStatuses.find((s) => s.source === 'GA4')?.state).toBe('NOT_CONFIGURED');

    // Connected with zero results
    googleState.getProjectSnapshot.mockResolvedValueOnce(makeSnapshot({ gscState: 'DATA_AVAILABLE', ga4State: 'NO_DATA_AVAILABLE' }));
    gscInsights.summary.mockResolvedValueOnce({
      range: { start: '2026-12-11', end: '2026-12-17' },
      clicks: { current: 0, previous: 0 },
      impressions: { current: 0, previous: 0 },
      ctr: { current: 0, previous: 0 },
      position: { current: 0, previous: 0 },
    });
    gscInsights.top.mockResolvedValueOnce([]).mockResolvedValueOnce([]);
    ga4Reports.read.mockResolvedValueOnce({ state: 'EMPTY', propertyName: 'milquufresh', message: 'No rows' });

    const zero = await service.investigate('proj-1', 'Report Search Console clicks and GA4 sessions for last 7 days');
    expect(zero.sourceStatuses.find((s) => s.source === 'GSC')?.state).toBe('CONNECTED_ZERO_RESULTS');
    expect(zero.sourceStatuses.find((s) => s.source === 'GA4')?.state).toBe('CONNECTED_ZERO_RESULTS');

    // Read error — must NEVER collapse into DISCONNECTED
    googleState.getProjectSnapshot.mockResolvedValueOnce(makeSnapshot({ gscState: 'DATA_AVAILABLE', ga4State: 'DATA_AVAILABLE' }));
    gscInsights.summary.mockRejectedValueOnce(new Error('DB timeout'));
    ga4Reports.read.mockRejectedValueOnce(new Error('GA4 timeout'));

    const errored = await service.investigate('proj-1', 'Report Search Console clicks and GA4 sessions');
    expect(errored.sourceStatuses.find((s) => s.source === 'GSC')?.state).toBe('ERROR');
    expect(errored.sourceStatuses.find((s) => s.source === 'GA4')?.state).toBe('ERROR');
  });

  it('Q7: retries and falls back to deterministic answer when LLM contradicts retrieved facts', async () => {
    // Both attempts return false disconnected + legacy audit-only boilerplate
    aiRouter.generate.mockResolvedValue({
      provider: 'GEMINI',
      model: 'gemini-2.5-flash',
      text: JSON.stringify({
        directAnswer:
          'Google Analytics 4 is not connected and traffic data is unavailable. The site has multiple title tag errors.',
        measured: ['Multiple title tags found'],
        likelyExplanations: [],
        needsVerification: [],
        actions: [],
      }),
    });

    const res = await service.investigate('proj-1', 'Which landing pages have visits but no recorded key events?');
    expect(aiRouter.generate).toHaveBeenCalledTimes(2);
    expect(res.usedDeterministicAnswer).toBe(true);
    expect(res.validationIssues?.length).toBeGreaterThan(0);
    expect(res.directAnswer).toMatch(/Google Analytics 4 is connected/i);
    expect(res.directAnswer).toContain('67 sessions');
  });

  it('Q7b: validator flags invisible-page claims and unhedged unconfigured conversion claims', () => {
    const bundle = {
      gsc: {
        connected: true,
        hasData: true,
        summary: { clicks: 62, impressions: 3111, ctrPct: 2, position: 12.6, priorClicks: 15, priorImpressions: 781 },
        matchedPages: [{ path: '/milk-delivery-panvel', url: 'https://milquufresh.in/milk-delivery-panvel', clicks: 7, impressions: 166, ctrPct: 4.2, position: 5.5, queries: [] }],
      },
      ga4: {
        connected: true,
        hasData: true,
        keyEventsConfigState: 'ZERO_OR_UNCONFIGURED_UNKNOWN',
        landingPages: [{ page: '/', sessions: 67, engagementRatePct: 91, keyEvents: 0 }],
        matchedLandingPages: [],
      },
    } as unknown as InvestigationBundle;

    const visIssues = validateAnswerAgainstBundle(
      { directAnswer: 'The Panvel page is completely invisible on Google.', measured: [], likelyExplanations: [], needsVerification: [], actions: [] },
      bundle,
      parseQuestion('Why is my Panvel page not appearing on Google?'),
    );
    expect(visIssues.some((i) => i.includes('invisible'))).toBe(true);

    const convIssues = validateAnswerAgainstBundle(
      { directAnswer: '/ had 67 sessions. Conversion tracking is not configured on this site.', measured: [], likelyExplanations: [], needsVerification: [], actions: [] },
      bundle,
      parseQuestion('Which landing pages have visits but no recorded key events?'),
    );
    expect(convIssues.some((i) => i.includes('unconfigured'))).toBe(true);
  });

  it('Q8: parses time ranges and forwards recent conversation history', async () => {
    expect(parseQuestion('How many clicks in the last 7 days?').rangeDays).toBe(7);
    expect(parseQuestion('What changed over the last 90 days?').rangeDays).toBe(90);
    expect(parseQuestion('Why are clicks low?', 90).rangeDays).toBe(90);

    await service.investigate('proj-1', 'What should we improve first?', {
      rangeDays: 28,
      history: [
        { role: 'user', text: 'Which landing pages have visits but no key events?' },
        { role: 'assistant', text: 'GA4 shows 67 sessions on / with 0 displayed key events.' },
      ],
    });
    const promptSent = aiRouter.generate.mock.calls[0][0].prompt as string;
    expect(promptSent).toContain('Recent conversation turns');
    expect(promptSent).toContain('67 sessions on /');
  });

  it('Q9: sends full own-site inventory and closest real rival pages on competitor comparisons', async () => {
    aiRouter.generate.mockResolvedValue({
      provider: 'GEMINI',
      model: 'gemini-2.5-flash',
      text: JSON.stringify({
        directAnswer:
          'Comparing https://milquufresh.in/product/pure-buffalo-milk with https://countrydelight.in/buffalo-milk (partial rival crawl: 2 readable, 1 blocked).',
        measured: ['Own: 310 words, PRODUCT(invalid) schema', 'Rival: 420 words, PRODUCT schema'],
        likelyExplanations: ['Rival crawl does not prove it ranks for a specific Google query.'],
        needsVerification: ['No SERP snapshot stored for buffalo milk.'],
        actions: [],
      }),
    });

    await service.investigate('proj-1', 'Compare our buffalo milk page vs Country Delight');
    const call = aiRouter.generate.mock.calls[0][0];
    expect(call.systemInstruction).toContain('KNOW THE REIGEL PLATFORM');
    expect(call.systemInstruction).toContain('FOR EVERY QUESTION');
    expect(call.systemInstruction).toContain('NEVER');
    expect(call.prompt).toContain('/product/pure-buffalo-milk');
    expect(call.prompt).toContain('https://countrydelight.in/buffalo-milk');
    expect(call.prompt).toContain('PRODUCT(invalid)');
    expect(call.prompt).toContain('blockedOrErrorPages');
    expect(call.prompt).toContain('inventoryTotalCount');
  });

  it('Q10: flags claiming an existing 2xx product page is missing, claiming DA without backlinks, and equating crawled with indexed', () => {
    const bundle = {
      gsc: { connected: true, hasData: true, matchedPages: [], status: { source: 'GSC', state: 'CONNECTED_WITH_DATA' } },
      ga4: {
        connected: true,
        hasData: true,
        keyEventsConfigState: 'REPORTED_NONZERO',
        landingPages: [],
        matchedLandingPages: [],
        status: { source: 'GA4', state: 'CONNECTED_WITH_DATA' },
      },
      audit: {
        matchedOwnPages: [
          {
            url: 'https://milquufresh.in/product/pure-buffalo-milk',
            path: '/product/pure-buffalo-milk',
            statusCode: 200,
            title: 'Pure Buffalo Milk',
          },
        ],
      },
      backlinks: { ownSnapshot: null, competitorSnapshots: [], verifiedBacklinksCount: 0 },
      sourceStatuses: [{ source: 'GSC', state: 'ERROR', note: 'timeout' }],
    } as unknown as InvestigationBundle;

    const missingPageIssues = validateAnswerAgainstBundle(
      {
        directAnswer: 'You do not have a buffalo milk product page yet.',
        measured: [],
        likelyExplanations: [],
        needsVerification: [],
        actions: [],
      },
      bundle,
      parseQuestion('Do we have a buffalo milk page?'),
    );
    expect(missingPageIssues.some((i) => i.includes('pure-buffalo-milk'))).toBe(true);

    const daIssues = validateAnswerAgainstBundle(
      {
        directAnswer: 'Country Delight ranks higher because it has stronger domain authority.',
        measured: [],
        likelyExplanations: [],
        needsVerification: [],
        actions: [],
      },
      bundle,
      parseQuestion('Why is Country Delight ahead?'),
    );
    expect(daIssues.some((i) => i.includes('domain authority'))).toBe(true);

    const indexedIssues = validateAnswerAgainstBundle(
      {
        directAnswer: 'All 39 crawled pages are indexed on Google.',
        measured: [],
        likelyExplanations: [],
        needsVerification: [],
        actions: [],
      },
      bundle,
      parseQuestion('Are our pages indexed?'),
    );
    expect(indexedIssues.some((i) => i.includes('crawled pages with indexed'))).toBe(true);

    const errorAsEmptyIssues = validateAnswerAgainstBundle(
      {
        directAnswer: 'Google Search Console has no data for this period.',
        measured: [],
        likelyExplanations: [],
        needsVerification: [],
        actions: [],
      },
      bundle,
      parseQuestion('How are clicks?'),
    );
    expect(errorAsEmptyIssues.some((i) => i.includes('retrieval ERROR'))).toBe(true);
  });

  it('Q11: retrieves Backlinks, Local & Maps SEO, and Action Plan (as proposals) when asked', async () => {
    const prevKey = process.env.GOOGLE_PLACES_API_KEY;
    delete process.env.GOOGLE_PLACES_API_KEY;
    try {
      const localRes = await service.investigate('proj-1', 'How is our Google Maps listing performing?');
      expect(localRes.category).toBe('local_seo');
      expect(localRes.sourceStatuses.find((s) => s.source === 'LOCAL_SEO')?.state).toBe('NOT_CONFIGURED');
      expect(localRes.unknowns.some((u) => u.includes('GOOGLE_PLACES_API_KEY'))).toBe(true);

      const blRes = await service.investigate('proj-1', 'How many backlinks do we have?');
      expect(blRes.category).toBe('backlinks');
      expect(blRes.sourceStatuses.find((s) => s.source === 'BACKLINKS')?.state).toBe('CONNECTED_ZERO_RESULTS');

      const apRes = await service.investigate('proj-1', 'What is in our action plan?');
      expect(apRes.category).toBe('action_plan');
      expect(apRes.sourceStatuses.find((s) => s.source === 'ACTION_PLAN')?.state).toBe('CONNECTED_WITH_DATA');
      expect(apRes.sourceStatuses.find((s) => s.source === 'ACTION_PLAN')?.note).toMatch(/proposals only/i);
    } finally {
      if (prevKey !== undefined) process.env.GOOGLE_PLACES_API_KEY = prevKey;
    }
  });
});
