import { BadRequestException } from '@nestjs/common';
import { DiagnosisService, formatDiagnosisAsText } from './diagnosis.service';
import {
  detectActionPlanProductConflict,
  extractCompetitorsFromAiAnswer,
  extractPageObservedSignals,
  isBrandNamedInNarrative,
  parseQuestion,
  splitAiNarrativeAndSources,
  validateAnswerAgainstBundle,
} from './diagnosis.logic';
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
      growthOpportunity: {
        findMany: jest.fn().mockResolvedValue([]),
        count: jest.fn().mockResolvedValue(0),
      },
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
      aiVisibilityMetrics: {
        findFirst: jest.fn().mockResolvedValue({ visibilityScore: 1.33 }),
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
    expect(res.directAnswer).toMatch(/GA4.*recorded 250 (total )?sessions/i);
    expect(formatDiagnosisAsText(res)).toContain('67 sessions');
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
    expect(call.systemInstruction).toContain('WHAT EACH SOURCE PROVES');
    expect(call.systemInstruction).toContain('RESPONSE FORMAT & LENGTH');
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
      // Must NOT leak internal env var name to customer-facing text
      expect(localRes.unknowns.some((u) => u.includes('GOOGLE_PLACES_API_KEY'))).toBe(false);
      expect(localRes.unknowns.some((u) => /Google Maps listing integration is not configured/i.test(u))).toBe(true);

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

  describe('Five required regression tests + typed evidence & guardrails', () => {
    it('R1: duplicate title tags count, occurrences vs pages, single-vs-multi severity, 3 URLs, audit date, NO recommendations', async () => {
      // Exact mirror of 16 MULTIPLE_TITLE_TAGS (8 HIGH + 8 MEDIUM across 16 distinct pages)
      const titleIssues = Array.from({ length: 16 }, (_, i) => ({
        id: `iss-${i + 1}`,
        issueType: 'MULTIPLE_TITLE_TAGS',
        severity: i < 8 ? 'HIGH' : 'MEDIUM',
        affectedUrl: `https://milquufresh.in/page-${String(i + 1).padStart(2, '0')}`,
      }));
      prisma.issue.findMany.mockResolvedValueOnce(titleIssues);

      const res = await service.investigate(
        'proj-1',
        'In the latest Website Audit, how many pages have more than one title tag? Distinguish affected pages from individual findings. Name three URLs and the audit date. Do not give recommendations.',
      );
      expect(res.category).toBe('audit_issue_lookup');
      expect(res.usedDeterministicAnswer).toBe(true);
      expect(aiRouter.generate).not.toHaveBeenCalled();
      expect(res.constraints.noRecommendations).toBe(true);
      expect(res.constraints.maxUrls).toBe(3);
      expect(res.actions).toEqual([]);
      expect(res.claimMap.length).toBeGreaterThan(0);

      const text = formatDiagnosisAsText(res);
      expect(text).toContain('16 unique pages');
      expect(text).toContain('16 individual open findings');
      expect(text).toContain('2026-12-15');
      expect(text).toContain('Important');
      expect(text).toContain('8 Important (HIGH) and 8 Moderate (MEDIUM)');
      expect(text).not.toMatch(/Recommended actions/i);
      const urlMatches = text.match(/https:\/\/milquufresh\.in\/page-\d{2}/g) ?? [];
      expect(urlMatches.length).toBe(3);

      // Single-severity case: must NOT emit a HIGH/MEDIUM split when all rows are HIGH
      prisma.issue.findMany.mockResolvedValueOnce(
        titleIssues.map((t) => ({ ...t, severity: 'HIGH' })),
      );
      const singleSev = await service.investigate(
        'proj-1',
        'In the latest Website Audit, how many pages have more than one title tag? Name three URLs and the audit date. Do not give recommendations.',
      );
      const singleText = formatDiagnosisAsText(singleSev);
      expect(singleText).toContain('Stored severity: Important (HIGH)');
      expect(singleText).not.toContain('MEDIUM');
    });

    it('R2: cow milk priority question hydrates 304 pages, enforces EXACTLY ONE priority, and attaches GSC provenance', async () => {
      prisma.page.findMany.mockImplementation(async ({ where }: any) => {
        if (where?.statusCode === 200 && where?.crawlJobId?.not === 'crawl-1') {
          return [
            {
              url: 'https://milquufresh.in/product/farm-fresh-cow-milk',
              crawlJobId: 'crawl-prev-200',
              title: 'A2 Gir Cow Milk Delivery | MilQuuFresh',
              metaDescription: 'A2 Gir cow milk',
              h1: ['A2 Gir Cow Milk'],
              h2: [],
              wordCount: 379,
              crawlJob: { finishedAt: new Date('2026-12-15T10:39:05.000Z') },
            },
            {
              url: 'https://milquufresh.in/product/cow-milk-pouch',
              crawlJobId: 'crawl-prev-200',
              title: 'Fresh Cow Milk Delivery | MilQuuFresh',
              metaDescription: 'Fresh cow milk pouch',
              h1: ['Fresh Cow Milk (Pouch)'],
              h2: [],
              wordCount: 298,
              crawlJob: { finishedAt: new Date('2026-12-15T10:39:05.000Z') },
            },
          ];
        }
        if (where?.crawlJobId === 'crawl-comp-1') {
          return [
            {
              id: 'cd-cow',
              url: 'https://countrydelight.in/products/milk-coconut-water/cow-milk',
              statusCode: 200,
              pageType: 'PRODUCT',
              title: 'Cow Milk Online – Country Delight',
              h1: ['Cow Milk'],
              h2: [],
              wordCount: 3767,
              indexability: 'INDEXABLE',
              jsRequired: false,
              blockedSuspected: false,
            },
          ];
        }
        return [
          {
            id: 'op-cow-1',
            url: 'https://milquufresh.in/product/farm-fresh-cow-milk',
            statusCode: 304,
            pageType: 'PRODUCT',
            title: null,
            h1: [],
            h2: [],
            wordCount: 0,
            indexability: 'UNKNOWN',
            jsRequired: false,
            blockedSuspected: false,
          },
          {
            id: 'op-cow-2',
            url: 'https://milquufresh.in/product/cow-milk-pouch',
            statusCode: 304,
            pageType: 'PRODUCT',
            title: null,
            h1: [],
            h2: [],
            wordCount: 0,
            indexability: 'UNKNOWN',
            jsRequired: false,
            blockedSuspected: false,
          },
        ];
      });
      gscInsights.top.mockImplementation(async (_pid: string, grain: string) => {
        if (grain === 'PAGE') {
          return [
            { key: 'https://milquufresh.in/product/farm-fresh-cow-milk', clicks: 4, impressions: 152, ctr: 0.0263, position: 13.7 },
            { key: 'https://milquufresh.in/product/cow-milk-pouch', clicks: 0, impressions: 31, ctr: 0, position: 21.0 },
          ];
        }
        return [{ key: 'cow milk', clicks: 0, impressions: 24, ctr: 0, position: 41.0 }];
      });

      // Attempt 1 returns 3 actions -> validator must reject; Attempt 2 returns 1 action -> passes
      aiRouter.generate
        .mockResolvedValueOnce({
          provider: 'GEMINI',
          model: 'gemini-3.1-flash-lite',
          text: JSON.stringify({
            directAnswer: 'Improve the existing cow milk page.',
            measured: ['https://milquufresh.in/product/farm-fresh-cow-milk has 4 clicks and 152 impressions (GSC page-level, 2026-11-20 to 2026-12-17).'],
            likelyExplanations: [],
            needsVerification: [],
            actions: [
              { title: 'A1', target: '/product/farm-fresh-cow-milk', reason: 'r1', metricToMonitor: 'm1', priority: 'HIGH', effort: 'LOW' },
              { title: 'A2', target: '/product/cow-milk-pouch', reason: 'r2', metricToMonitor: 'm2', priority: 'MEDIUM', effort: 'LOW' },
              { title: 'A3', target: '/', reason: 'r3', metricToMonitor: 'm3', priority: 'LOW', effort: 'LOW' },
            ],
          }),
        })
        .mockResolvedValueOnce({
          provider: 'GEMINI',
          model: 'gemini-3.1-flash-lite',
          text: JSON.stringify({
            directAnswer:
              'Do not create a new cow milk product page; two already exist (https://milquufresh.in/product/farm-fresh-cow-milk and https://milquufresh.in/product/cow-milk-pouch). Prioritize improving https://milquufresh.in/product/farm-fresh-cow-milk.',
            measured: [
              'GSC page-level (2026-11-20 to 2026-12-17): https://milquufresh.in/product/farm-fresh-cow-milk — 4 clicks, 152 impressions, avg pos 13.7.',
              'GSC page-level (2026-11-20 to 2026-12-17): https://milquufresh.in/product/cow-milk-pouch — 0 clicks, 31 impressions, avg pos 21.0.',
            ],
            likelyExplanations: ['HTTP 304 Not Modified in latest crawl; content carried from 2026-12-15 prior HTTP 200 crawl (379 words).'],
            needsVerification: ['0 displayed GA4 key events; confirm conversion tracking configuration.'],
            actions: [
              {
                title: 'Improve the existing A2 Gir Cow Milk page copy and offer clarity',
                target: 'https://milquufresh.in/product/farm-fresh-cow-milk',
                reason: 'Already earns 4 clicks and 152 page-level impressions (pos 13.7) in 2026-11-20 to 2026-12-17.',
                metricToMonitor: 'GSC clicks, CTR, and position for /product/farm-fresh-cow-milk',
                priority: 'HIGH',
                effort: 'MEDIUM',
              },
            ],
          }),
        });

      const res = await service.investigate(
        'proj-1',
        'Should we create a new cow milk product page, improve the existing page, or first fix something else? Give one priority.',
      );
      expect(res.constraints.maxActions).toBe(1);
      expect(aiRouter.generate).toHaveBeenCalledTimes(2);
      expect(res.actions).toHaveLength(1);
      expect(res.evidence.some((e) => e.source_record_id.includes('farm-fresh-cow-milk') && e.metric_scope === 'page')).toBe(true);

      // Verify 304 hydration reached prompt and was NOT counted as redirect
      const prompt = aiRouter.generate.mock.calls[0][0].prompt as string;
      expect(prompt).toContain('notModifiedPages304');
      expect(prompt).toContain('A2 Gir Cow Milk Delivery');
      expect(prompt).toContain('379');
      expect(prompt).toContain('https://countrydelight.in/products/milk-coconut-water/cow-milk');

      const text = formatDiagnosisAsText(res);
      expect(text).toContain('**Next action:**');
      expect(text).not.toContain('Recommended actions:');
    });

    it('R3: AI Visibility metric definitions distinguish mentions, own-domain citations, and explicit recommendations', async () => {
      prisma.aiVisibilityResponse.findMany.mockResolvedValueOnce([
        {
          id: 'r1',
          provider: 'PERPLEXITY',
          model: 'perplexity/sonar',
          location: 'India',
          promptText: 'Best milk delivery Navi Mumbai',
          analysis: { brandMentioned: true, recommended: false, shortlisted: false, finalChoice: false },
          citations: [
            { domain: 'milquufresh.in', url: 'https://milquufresh.in/product/pure-buffalo-milk', brandMentioned: true },
          ],
          mentions: [{ brandName: 'milquufresh.in', isCustomer: true, recommended: false }],
        },
        {
          id: 'r2',
          provider: 'PERPLEXITY',
          model: 'perplexity/sonar',
          location: 'India',
          promptText: 'Fresh cow milk Panvel',
          // Mentioned WITHOUT a direct citation link!
          analysis: { brandMentioned: true, recommended: false, shortlisted: false, finalChoice: false },
          citations: [{ domain: 'countrydelight.in', url: 'https://countrydelight.in/', brandMentioned: false }],
          mentions: [
            { brandName: 'milquufresh.in', isCustomer: true, recommended: false },
            { brandName: 'Country Delight', isCustomer: false, recommended: false },
          ],
        },
        {
          id: 'r3',
          provider: 'GEMINI',
          model: 'gemini-3.1-flash-lite',
          location: 'India',
          promptText: 'Best milk delivery Navi Mumbai',
          analysis: { brandMentioned: false, recommended: false, shortlisted: false, finalChoice: false },
          citations: [],
          mentions: [],
        },
      ]);

      const res = await service.investigate(
        'proj-1',
        'Explain the difference between our AI brand mentions, citations, and recommendations, with the provider breakdown.',
      );
      expect(res.category).toBe('ai_metrics_lookup');
      expect(res.usedDeterministicAnswer).toBe(true);
      expect(aiRouter.generate).not.toHaveBeenCalled();

      const text = formatDiagnosisAsText(res);
      expect(text).toContain('2/3 brand mentions');
      expect(text).toContain('1/3 domain-cited responses');
      expect(text).toContain('0/3 explicit recommendations');
      expect(text).toContain('PERPLEXITY (perplexity/sonar)');
      expect(text).toContain('GEMINI (gemini-3.1-flash-lite)');
      expect(text).toContain('ChatGPT (OpenAI)');
      expect(text).toContain('https://milquufresh.in/product/pure-buffalo-milk');
      expect(text).not.toMatch(/backlink|domain authority|schema/i);
    });

    it('R4: Country Delight cow milk delivery app question retrieves rival dossier and blocks app/DA/invented-number claims', () => {
      const bundle = {
        gsc: {
          connected: true,
          hasData: true,
          summary: { clicks: 62, impressions: 3111, ctrPct: 2, position: 12.6, priorClicks: 15, priorImpressions: 781 },
          topPages: [],
          topQueries: [],
          matchedQueries: [],
          matchedPages: [],
          strikingQueries: [],
          serpSnapshots: [],
          status: { source: 'GSC', state: 'CONNECTED_WITH_DATA' },
        },
        ga4: {
          connected: true,
          hasData: true,
          totals: { sessions: 250, activeUsers: 158, engagementRatePct: 92.8, views: 2851, keyEvents: 0 },
          keyEventsConfigState: 'ZERO_OR_UNCONFIGURED_UNKNOWN',
          landingPages: [],
          matchedLandingPages: [],
          channels: [],
          status: { source: 'GA4', state: 'CONNECTED_WITH_DATA' },
        },
        audit: {
          issueGroups: [
            { issueType: 'MULTIPLE_TITLE_TAGS', displayTitle: 'Conflicting Double Page Titles', occurrenceCount: 16, uniqueAffectedPageCount: 16, highestSeverity: 'HIGH', priorityLabel: 'Important', severityBreakdown: { HIGH: 8, MEDIUM: 8 }, affectedUrls: [], sampleUrls: [], sampleIssues: [] },
          ],
          matchedOwnPages: [],
        },
        competitors: { competitors: [] },
        aiVisibility: { measuredResponses: 0, domainCitedResponses: 0, byProvider: [], brandMentionsByEntity: [], topCitedDomains: [], citedOwnUrls: [] },
        backlinks: { ownSnapshot: null, competitorSnapshots: [], verifiedBacklinksCount: 0, unverifiedBacklinksCount: 0 },
        sourceStatuses: [],
        evidence: [],
      } as unknown as InvestigationBundle;

      const parsed = parseQuestion('Why does Country Delight appear for cow milk delivery app searches while we do not?');
      expect(parsed.category).toBe('competitor');

      const bad = validateAnswerAgainstBundle(
        {
          directAnswer:
            'Country Delight ranks higher because of its mobile app and stronger domain authority. Set GOOGLE_PLACES_API_KEY. We saw 987 impressions and 12 HIGH title errors.',
          measured: [],
          likelyExplanations: [],
          needsVerification: [],
          actions: [],
        },
        bundle,
        parsed,
      );
      expect(bad.some((i) => i.includes('GOOGLE_PLACES_API_KEY'))).toBe(true);
      expect(bad.some((i) => i.includes('app presence'))).toBe(true);
      expect(bad.some((i) => i.includes('domain authority'))).toBe(true);
      expect(bad.some((i) => i.includes('987 impressions'))).toBe(true);
      expect(bad.some((i) => i.includes('12 HIGH'))).toBe(true);
    });

    it('R5: broad growth question loads all 8 modules with typed evidence contract and no internal leaks', async () => {
      const prevKey = process.env.GOOGLE_PLACES_API_KEY;
      delete process.env.GOOGLE_PLACES_API_KEY;
      try {
        aiRouter.generate.mockResolvedValueOnce({
          provider: 'GEMINI',
          model: 'gemini-3.1-flash-lite',
          text: JSON.stringify({
            directAnswer:
              'Across 2026-11-20 to 2026-12-17, milquufresh.in recorded 62 GSC clicks and 3,111 impressions, and 250 GA4 sessions with 0 displayed key events (configuration unverified).',
            measured: ['GSC: 62 clicks, 3,111 impressions', 'GA4: 250 sessions, 0 displayed key events'],
            likelyExplanations: ['Unverified conversion tracking prevents measuring which pages convert.'],
            needsVerification: ['No backlink snapshot is stored; authority cannot be compared.'],
            actions: [
              {
                title: 'Verify GA4 key-event tracking',
                target: 'milquufresh GA4 property',
                reason: '0 displayed key events cannot distinguish tracking gaps from zero conversions.',
                metricToMonitor: 'GA4 keyEvents',
                priority: 'HIGH',
                effort: 'LOW',
              },
            ],
          }),
        });

        const res = await service.investigate('proj-1', "What is holding milquufresh.in's growth back right now?");
        expect(res.sourceStatuses).toHaveLength(8);
        expect(res.claimMap.length).toBeGreaterThan(0);
        for (const ev of res.evidence) {
          expect(ev.source_module).toBeTruthy();
          expect(ev.source_record_id).toBeTruthy();
          expect(ev.workspace_id).toBe('proj-1');
          expect(ev.metric_scope).toBeTruthy();
          expect(ev.record_status).toBeTruthy();
          expect(ev.source_link).toBeTruthy();
        }
        const text = formatDiagnosisAsText(res);
        expect(text).not.toMatch(/GOOGLE_PLACES_API_KEY|GscDailyMetric|Ga4ReportSnapshot/);
      } finally {
        if (prevKey !== undefined) process.env.GOOGLE_PLACES_API_KEY = prevKey;
      }
    });

    it('S1: Country Delight cow milk delivery app blocks unverified SERP claims, missing /app contradictions, and duplicate new-page advice', async () => {
      prisma.page.findMany.mockImplementation(async ({ where }: any) => {
        if (where?.crawlJobId === 'crawl-comp-1') {
          return [
            {
              id: 'cd-cow',
              url: 'https://countrydelight.in/products/milk-coconut-water/cow-milk',
              statusCode: 200,
              pageType: 'PRODUCT',
              title: 'Cow Milk Online – Country Delight',
              h1: ['Cow Milk'],
              h2: [],
              wordCount: 3767,
              indexability: 'INDEXABLE',
              jsRequired: false,
              blockedSuspected: false,
            },
            {
              id: 'cd-blk',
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
            id: 'op-app',
            url: 'https://milquufresh.in/app',
            statusCode: 200,
            pageType: 'OTHER',
            title: 'Daily Milk & Dairy Delivery | MilQuuFresh',
            h1: [],
            h2: [],
            wordCount: 18,
            indexability: 'INDEXABLE',
            jsRequired: true,
            blockedSuspected: false,
          },
          {
            id: 'op-cow',
            url: 'https://milquufresh.in/product/farm-fresh-cow-milk',
            statusCode: 200,
            pageType: 'PRODUCT',
            title: 'A2 Gir Cow Milk Delivery | MilQuuFresh',
            h1: ['A2 Gir Cow Milk'],
            h2: [],
            wordCount: 379,
            indexability: 'INDEXABLE',
            jsRequired: false,
            blockedSuspected: false,
          },
        ];
      });

      // Both LLM drafts are contradictory: claim Country Delight ranks + say /app is missing + recommend creating a new app page
      aiRouter.generate.mockResolvedValue({
        provider: 'GEMINI',
        model: 'gemini-3.1-flash-lite',
        text: JSON.stringify({
          directAnswer:
            'Google ranks Country Delight for cow milk delivery app searches because it has stronger content. MilQuuFresh lacks an app landing page.',
          measured: ['See https://milquufresh.in/app'],
          likelyExplanations: [],
          needsVerification: [],
          actions: [
            {
              title: 'Create a new app landing page',
              target: 'https://milquufresh.in/app',
              reason: 'Capture app searches',
              metricToMonitor: 'GSC clicks',
              priority: 'HIGH',
              effort: 'MEDIUM',
            },
          ],
        }),
      });

      const res = await service.investigate(
        'proj-1',
        'Why does Country Delight show for cow milk delivery app searches while we do not?',
      );
      expect(aiRouter.generate).toHaveBeenCalledTimes(2);
      expect(res.usedDeterministicAnswer).toBe(true);
      expect(res.validationIssues?.some((i) => i.includes('has not verified'))).toBe(true);
      expect(res.validationIssues?.some((i) => i.includes('/app'))).toBe(true);

      const text = formatDiagnosisAsText(res);
      expect(text).toMatch(/has not verified the exact Google search result/i);
      expect(text).toContain('https://milquufresh.in/app');
      expect(text).toContain('https://countrydelight.in/products/milk-coconut-water/cow-milk');
      expect(text).not.toMatch(/Measured facts:|Supported hypotheses:|Recommended actions:|Unknowns & missing records:/);
      expect(text.split(/\s+/).length).toBeLessThan(180);
    });

    it('S2: Should we create a new app page or improve /app? Give one priority — enforces 1 priority and recognizes /app', async () => {
      prisma.page.findMany.mockResolvedValue([
        {
          id: 'op-app',
          url: 'https://milquufresh.in/app',
          statusCode: 200,
          pageType: 'OTHER',
          title: 'Daily Milk & Dairy Delivery | MilQuuFresh',
          h1: [],
          h2: [],
          wordCount: 18,
          indexability: 'INDEXABLE',
          jsRequired: true,
          blockedSuspected: false,
        },
      ]);
      prisma.issue.findMany.mockResolvedValue([
        { id: 'i1', issueType: 'DUPLICATE_CONTENT', severity: 'MEDIUM', affectedUrl: 'https://milquufresh.in/app' },
        { id: 'i2', issueType: 'JS_RENDER_REQUIRED', severity: 'LOW', affectedUrl: 'https://milquufresh.in/app' },
        { id: 'i3', issueType: 'MISSING_CANONICAL', severity: 'LOW', affectedUrl: 'https://milquufresh.in/app' },
      ]);
      aiRouter.generate.mockResolvedValueOnce({
        provider: 'GEMINI',
        model: 'gemini-3.1-flash-lite',
        text: JSON.stringify({
          directAnswer:
            'Evaluate and improve https://milquufresh.in/app first rather than creating a duplicate page. The crawl shows /app already returns HTTP 200 with 18 words and open canonical, JS, and duplicate-content findings.',
          measured: [
            'Audit (2026-12-15): https://milquufresh.in/app has 18 words, no H1, and open DUPLICATE_CONTENT, JS_RENDER_REQUIRED, and MISSING_CANONICAL findings.',
          ],
          likelyExplanations: [],
          needsVerification: ['Confirm whether /app is meant to be public search content or an authenticated customer portal.'],
          actions: [
            {
              title: 'Decide if /app is public or private, then strengthen its indexable copy and canonical',
              target: 'https://milquufresh.in/app',
              reason: 'Resolves thin 18-word SPA shell and canonical/duplicate findings without duplicating an existing URL.',
              metricToMonitor: 'GSC impressions and clicks for /app (28d)',
              priority: 'HIGH',
              effort: 'MEDIUM',
            },
          ],
        }),
      });

      const res = await service.investigate(
        'proj-1',
        'Should we create a new app page or improve /app? Give one priority.',
      );
      expect(res.constraints.maxActions).toBe(1);
      expect(res.actions).toHaveLength(1);
      const text = formatDiagnosisAsText(res);
      expect(text).toContain('**Next action:**');
      expect(text).not.toMatch(/Measured facts:|Supported hypotheses:|Recommended actions:/);
      expect(text.split(/\s+/).length).toBeLessThan(170);
    });

    it('S3 & S4: concise factual lookups for multiple title tags (No recommendations) and AI provider report (No actions)', async () => {
      const titleIssues = Array.from({ length: 16 }, (_, i) => ({
        id: `iss-${i + 1}`,
        issueType: 'MULTIPLE_TITLE_TAGS',
        severity: i < 8 ? 'HIGH' : 'MEDIUM',
        affectedUrl: `https://milquufresh.in/p-${i + 1}`,
      }));
      prisma.issue.findMany.mockResolvedValueOnce(titleIssues);

      const s3 = await service.investigate('proj-1', 'How many pages have multiple title tags? No recommendations.');
      expect(s3.category).toBe('audit_issue_lookup');
      expect(s3.constraints.noRecommendations).toBe(true);
      expect(s3.actions).toEqual([]);
      const s3Text = formatDiagnosisAsText(s3);
      expect(s3Text).toContain('16 unique pages');
      expect(s3Text).toContain('16 individual open findings');
      expect(s3Text).not.toMatch(/Recommended actions:|Priority:|Measured facts:/);
      expect(s3Text.split(/\s+/).length).toBeLessThan(70);

      const s4 = await service.investigate(
        'proj-1',
        'Report AI mentions, citations, and recommendations by provider. No actions.',
      );
      expect(s4.category).toBe('ai_metrics_lookup');
      expect(s4.constraints.noRecommendations).toBe(true);
      expect(s4.actions).toEqual([]);
      const s4Text = formatDiagnosisAsText(s4);
      expect(s4Text).toContain('PERPLEXITY');
      expect(s4Text).toContain('GEMINI');
      expect(s4Text).not.toMatch(/Recommended actions:|Priority:|Measured facts:/);
      expect(s4Text.split(/\s+/).length).toBeLessThan(120);
    });
  });

  describe('Evidence-based diagnosis tests A–D, Action Plan parity, and HTML/AI signal extraction', () => {
    const NERUL_HTML = `<html><body><h1>Premium Fresh Milk Delivery in Nerul</h1>
      <div>Free Daily Delivery Before 8:00 AM</div>
      <p>Set up fresh milk delivery in Nerul — A2 Cow Milk or Buffalo Milk.</p>
      <p>Q. What time is milk delivered? We deliver fresh milk every morning between 6:00 AM and 9:00 AM.</p>
      <footer>MilQuuFresh delivers across Navi Mumbai every morning before 7:00 AM.</footer></body></html>`;
    const BUFFALO_HTML = `<html><body><div>OUT OF STOCK</div><h1>Buffalo Milk</h1>
      <p>Thick, full-cream buffalo milk in returnable glass bottles. ₹75 per 1 Litre, 500 ml ₹38.</p>
      <button>Out of Stock</button>
      <footer>Delivered every morning before 7:00 AM.</footer></body></html>`;
    const NEW_PANVEL_HTML = `<html><body><h1>Premium Fresh Milk Delivery in New Panvel</h1>
      <div>Free Daily Delivery Before 8:00 AM</div>
      <p>Popular Dairy Deliveries in New Panvel: A2 Gir Cow Milk, Buffalo Milk, Bilona A2 Cow Ghee.</p>
      <p>We deliver every morning between 6:00 AM and 9:00 AM.</p>
      <footer>Every morning before 7:00 AM.</footer></body></html>`;
    const POUCH_HTML = `<html><body><div>OUT OF STOCK</div><h1>Fresh Cow Milk (Pouch)</h1>
      <p>Everyday fresh cow milk in a convenient pouch. 500 ml ₹32, 1 Litre ₹64. Delivers in New Panvel.</p>
      <button>Out of Stock</button></body></html>`;
    const NAVI_MUMBAI_HTML = `<html><body><h1>Milk Delivery in Navi Mumbai</h1>
      <p>Pure Gir cow milk and buffalo milk delivered in returnable glass bottles before 7:00 AM across Navi Mumbai including New Panvel and Nerul.</p></body></html>`;

    const PERPLEXITY_NERUL_RAW = `Yes—buffalo milk is available in Nerul, and several listings indicate morning delivery options. Truly Desi offers a buffalo milk trial pack in Nerul with delivery before 7 am daily, and Native Milk delivers buffalo milk every morning between 6 am and 8:30 am.[2][6]

Sources:
- https://www.trulydesi.in/pages/milk-delivery-in-nerul
- https://milquufresh.in/product/pure-buffalo-milk
- https://nativemilk.co.in/products/buffalo-milk`;

    const PERPLEXITY_NEW_PANVEL_RAW = `Yes — home delivery appears available in New Panvel for fresh cow milk pouches. Sai Satvik Dairy lists New Panvel within the areas it is serving, and MilQuuFresh also says it delivers in New Panvel.[1][3]
If you specifically want a pouch product, Zepto shows multiple fresh cow milk pouch options such as Amul Cow Fresh Milk | Pouch and Mother Dairy Cow Fresh Milk (Pouch).[2][10]

Sources:
- https://www.saisatvikdairy.com/
- https://www.zepto.com/pn/amul-cow-milk-pouch/pvid/8de1592a
- https://milquufresh.in/milk-delivery-navi-mumbai`;

    it('Case A: Nerul morning buffalo milk distinguishes CITED vs MENTIONED vs RECOMMENDED, flags timing/OOS, and rejects cow-milk-pouch Action Plan item', async () => {
      prisma.aiVisibilityResponse.findMany.mockResolvedValueOnce([
        {
          id: 'resp-perp-q3',
          provider: 'PERPLEXITY',
          model: 'perplexity/sonar',
          location: null,
          promptText: 'Is Buffalo Milk available for morning delivery in Nerul?',
          rawResponse: PERPLEXITY_NERUL_RAW,
          // Live DB bug reproduced: analysis.brandMentioned was true solely because Sources URL matched!
          analysis: { brandMentioned: true, recommended: false, shortlisted: false, finalChoice: false },
          citations: [
            { domain: 'trulydesi.in', url: 'https://www.trulydesi.in/pages/milk-delivery-in-nerul', brandMentioned: false },
            { domain: 'milquufresh.in', url: 'https://milquufresh.in/product/pure-buffalo-milk', brandMentioned: true },
            { domain: 'nativemilk.co.in', url: 'https://nativemilk.co.in/products/buffalo-milk', brandMentioned: false },
          ],
          mentions: [{ brandName: 'milquufresh.in', isCustomer: true, recommended: false }],
        },
        {
          id: 'resp-claude-q3',
          provider: 'ANTHROPIC',
          model: 'anthropic/claude-haiku-4.5',
          location: null,
          promptText: 'Is Buffalo Milk available for morning delivery in Nerul?',
          rawResponse: 'Try BigBasket, Blinkit, or Milkbasket for morning milk delivery in Nerul.',
          analysis: { brandMentioned: false, recommended: false, shortlisted: false, finalChoice: false },
          citations: [],
          mentions: [{ brandName: 'BigBasket', isCustomer: false, recommended: false }],
        },
      ]);

      prisma.page.findMany.mockImplementation(async ({ where }: any) => {
        if (where?.id?.in) {
          return [{ id: 'p-nerul', url: 'https://milquufresh.in/farm-fresh-milk-nerul', rawHtml: NERUL_HTML, renderedHtml: NERUL_HTML }];
        }
        if (where?.OR) {
          return [
            {
              url: 'https://milquufresh.in/product/pure-buffalo-milk',
              rawHtml: BUFFALO_HTML,
              renderedHtml: BUFFALO_HTML,
              crawlJob: { finishedAt: new Date('2026-12-08T09:30:00.000Z') },
            },
          ];
        }
        if (where?.crawlJobId?.not) {
          return [
            {
              url: 'https://milquufresh.in/product/pure-buffalo-milk',
              crawlJobId: 'crawl-prev',
              title: 'Fresh Buffalo Milk Delivery | MilQuuFresh',
              metaDescription: null,
              h1: ['Buffalo Milk'],
              h2: [],
              wordCount: 210,
              crawlJob: { finishedAt: new Date('2026-12-08T09:30:00.000Z') },
            },
          ];
        }
        return [
          {
            id: 'p-nerul',
            url: 'https://milquufresh.in/farm-fresh-milk-nerul',
            statusCode: 200,
            pageType: 'OTHER',
            title: 'Fresh Milk Delivery in Nerul | MilQuuFresh',
            h1: ['Premium Fresh Milk Delivery in Nerul'],
            h2: [],
            wordCount: 396,
            indexability: 'INDEXABLE',
            jsRequired: false,
            blockedSuspected: false,
          },
          {
            id: 'p-buffalo',
            url: 'https://milquufresh.in/product/pure-buffalo-milk',
            statusCode: 304,
            pageType: 'PRODUCT',
            title: 'Fresh Buffalo Milk Delivery | MilQuuFresh',
            h1: ['Buffalo Milk'],
            h2: [],
            wordCount: 0,
            indexability: 'INDEXABLE',
            jsRequired: false,
            blockedSuspected: false,
          },
        ];
      });

      // Live Action Plan item for Nerul that actually targets Fresh Cow Milk (Pouch) — MUST be rejected for buffalo milk!
      prisma.growthOpportunity.findMany.mockResolvedValueOnce([
        {
          id: 'ac1d2df7-5a60-4e2b-bdf0-89462bd6cbde',
          title: 'Capture missing traffic in Nerul for milquufresh.in (0 clicks recorded)',
          summary: 'Website Audit shows milquufresh.in serves Nerul (Fresh Cow Milk (Pouch) & Bilona A2 Cow Ghee).',
          recommendedAction: '1. Optimize /farm-fresh-milk-nerul with "Fresh Cow Milk (Pouch) in Nerul" in the title and H1.',
          category: 'SEO',
          source: 'SEARCH_CONSOLE',
          potential: 'HIGH',
          lifecycle: 'QUEUED',
          fixClass: 'APPROVAL',
          affectedPages: ['/farm-fresh-milk-nerul'],
        },
        {
          id: '91619522-f2d7-49d1-af6c-97044b5f8fb3',
          title: 'Brand not mentioned in 6 of 10 sampled responses from Perplexity (sonar)',
          summary: 'Site-wide non-mention count.',
          recommendedAction: 'Create content targeting prompts.',
          category: 'CONTENT',
          source: 'MARKET',
          potential: 'HIGH',
          lifecycle: 'QUEUED',
          fixClass: 'MANUAL',
          affectedPages: [],
        },
      ]);

      // Simulate an LLM draft that wrongly recycles the Cow Milk Pouch Nerul Action Plan item — validator MUST reject it!
      aiRouter.generate.mockResolvedValue({
        provider: 'GEMINI',
        model: 'gemini-3.1-flash-lite',
        text: JSON.stringify({
          status: 'Not cited or recommended because of training data.',
          why: 'Perplexity missed your site.',
          nextAction: 'Optimize /farm-fresh-milk-nerul for Fresh Cow Milk (Pouch) in Nerul.',
          measure: 'Will boost rankings and make AI recommend you.',
          uncertainty: '',
          directAnswer: 'Not cited or recommended because of training data.',
          measured: [],
          likelyExplanations: [],
          needsVerification: [],
          actions: [
            {
              title: 'Optimize /farm-fresh-milk-nerul with Fresh Cow Milk (Pouch) in Nerul',
              target: 'https://milquufresh.in/farm-fresh-milk-nerul',
              reason: 'From Action Plan',
              metricToMonitor: 'Rankings',
              priority: 'HIGH',
              effort: 'LOW',
            },
          ],
        }),
      });

      const res = await service.investigate(
        'proj-1',
        'Why am I not recommended for morning buffalo milk delivery in Nerul?',
      );
      expect(res.category).toBe('ai_visibility');
      expect(res.usedDeterministicAnswer).toBe(true);
      expect(res.matchedAiResponses?.[0]).toMatchObject({
        provider: 'PERPLEXITY',
        cited: true,
        mentioned: false,
        recommended: false,
      });
      expect(res.matchedAiResponses?.[0].competitorsInAnswer).toEqual(
        expect.arrayContaining(['Truly Desi', 'Native Milk']),
      );
      // Cow milk pouch Action Plan item MUST be rejected, NOT matched!
      expect(res.matchedActionPlanItems ?? []).toHaveLength(0);
      expect(res.rejectedActionPlanItems?.some((i) => i.id === 'ac1d2df7-5a60-4e2b-bdf0-89462bd6cbde')).toBe(true);

      const text = formatDiagnosisAsText(res);
      expect(text).toContain('**Status:**');
      expect(text).toContain('**Why:**');
      expect(text).toContain('**Next action:**');
      expect(text).toContain('**Measure:**');
      expect(text).toContain('**Uncertainty:**');
      expect(text).toMatch(/cited as a source.*not mentioned.*not recommended/i);
      expect(text).toContain('https://milquufresh.in/product/pure-buffalo-milk');
      expect(text).toContain('https://milquufresh.in/farm-fresh-milk-nerul');
      expect(text).toMatch(/OUT OF STOCK/i);
      expect(text).toMatch(/Before 8:00 AM.*6:00 AM|before 7:00 AM/i);
      expect(text).not.toMatch(/Fresh Cow Milk \(Pouch\)/i);
      expect(text.split(/\s+/).length).toBeLessThan(185);
    });

    it('Case B: New Panvel cow milk pouch distinguishes CITED + MENTIONED vs NOT RECOMMENDED and does not suggest creating an existing page', async () => {
      prisma.aiVisibilityResponse.findMany.mockResolvedValueOnce([
        {
          id: 'resp-perp-q4',
          provider: 'PERPLEXITY',
          model: 'perplexity/sonar',
          location: null,
          promptText: 'Can I get Fresh Cow Milk (Pouch) delivered to my home in New Panvel?',
          rawResponse: PERPLEXITY_NEW_PANVEL_RAW,
          analysis: { brandMentioned: true, recommended: false, shortlisted: false, finalChoice: false },
          citations: [
            { domain: 'saisatvikdairy.com', url: 'https://www.saisatvikdairy.com/', brandMentioned: false },
            { domain: 'zepto.com', url: 'https://www.zepto.com/pn/amul-cow-milk-pouch/pvid/8de1592a', brandMentioned: false },
            { domain: 'milquufresh.in', url: 'https://milquufresh.in/milk-delivery-navi-mumbai', brandMentioned: true },
          ],
          mentions: [
            { brandName: 'milquufresh.in', isCustomer: true, recommended: false },
            { brandName: 'Zepto', isCustomer: false, recommended: false },
          ],
        },
      ]);

      prisma.page.findMany.mockImplementation(async ({ where }: any) => {
        if (where?.OR) {
          return [
            {
              url: 'https://milquufresh.in/milk-delivery-new-panvel',
              rawHtml: NEW_PANVEL_HTML,
              renderedHtml: NEW_PANVEL_HTML,
              crawlJob: { finishedAt: new Date('2026-12-08T09:30:00.000Z') },
            },
            {
              url: 'https://milquufresh.in/product/cow-milk-pouch',
              rawHtml: POUCH_HTML,
              renderedHtml: POUCH_HTML,
              crawlJob: { finishedAt: new Date('2026-12-08T09:30:00.000Z') },
            },
            {
              url: 'https://milquufresh.in/milk-delivery-navi-mumbai',
              rawHtml: NAVI_MUMBAI_HTML,
              renderedHtml: NAVI_MUMBAI_HTML,
              crawlJob: { finishedAt: new Date('2026-12-08T09:30:00.000Z') },
            },
          ];
        }
        if (where?.id?.in) return [];
        if (where?.crawlJobId?.not) return [];
        return [
          {
            id: 'p-np',
            url: 'https://milquufresh.in/milk-delivery-new-panvel',
            statusCode: 304,
            pageType: 'OTHER',
            title: 'Fresh Milk Delivery in New Panvel | MilQuuFresh',
            h1: ['Fresh Milk Delivery in New Panvel'],
            h2: [],
            wordCount: 353,
            indexability: 'INDEXABLE',
            jsRequired: false,
            blockedSuspected: false,
          },
          {
            id: 'p-pouch',
            url: 'https://milquufresh.in/product/cow-milk-pouch',
            statusCode: 304,
            pageType: 'PRODUCT',
            title: 'Fresh Cow Milk Delivery | MilQuuFresh',
            h1: ['Fresh Cow Milk (Pouch)'],
            h2: [],
            wordCount: 173,
            indexability: 'INDEXABLE',
            jsRequired: false,
            blockedSuspected: false,
          },
          {
            id: 'p-nm',
            url: 'https://milquufresh.in/milk-delivery-navi-mumbai',
            statusCode: 304,
            pageType: 'OTHER',
            title: 'Fresh Cow Milk & A2 Ghee Delivery in Navi Mumbai | MilQuuFresh',
            h1: ['Milk Delivery in Navi Mumbai'],
            h2: [],
            wordCount: 212,
            indexability: 'INDEXABLE',
            jsRequired: false,
            blockedSuspected: false,
          },
        ];
      });

      // LLM tries to recommend creating a new New Panvel page — validator MUST reject it!
      aiRouter.generate.mockResolvedValue({
        provider: 'GEMINI',
        model: 'gemini-3.1-flash-lite',
        text: JSON.stringify({
          status: 'You are not mentioned in New Panvel.',
          why: 'You lack a New Panvel page.',
          nextAction: 'Create a new New Panvel page.',
          measure: 'Check AI visibility.',
          directAnswer: 'You are not mentioned in New Panvel.',
          measured: [],
          likelyExplanations: [],
          needsVerification: [],
          actions: [
            {
              title: 'Create a new New Panvel page',
              target: '/milk-delivery-new-panvel',
              reason: 'Missing New Panvel landing page',
              metricToMonitor: 'AI mentions',
              priority: 'HIGH',
              effort: 'MEDIUM',
            },
          ],
        }),
      });

      const res = await service.investigate(
        'proj-1',
        'Why am I not recommended for fresh cow milk pouch delivery in New Panvel?',
      );
      expect(res.category).toBe('ai_visibility');
      expect(res.usedDeterministicAnswer).toBe(true);
      expect(res.matchedAiResponses?.[0]).toMatchObject({
        provider: 'PERPLEXITY',
        cited: true,
        mentioned: true,
        recommended: false,
      });
      const text = formatDiagnosisAsText(res);
      expect(text).toMatch(/cited and mentioned, but not recommended/i);
      expect(text).toContain('https://milquufresh.in/milk-delivery-navi-mumbai');
      expect(text).toContain('https://milquufresh.in/milk-delivery-new-panvel');
      expect(text).toContain('Zepto');
      expect(text).not.toMatch(/create a new .*new panvel page/i);
    });

    it('Case C: Impressions with few clicks uses GSC page/query + existing CTR Action Plan item and never switches to AI/Maps', async () => {
      gscInsights.top
        .mockResolvedValueOnce([
          { key: 'https://milquufresh.in/milk-delivery-navi-mumbai', clicks: 7, impressions: 456, ctr: 0.015, position: 8.4 },
          { key: 'https://milquufresh.in/subscribe', clicks: 12, impressions: 795, ctr: 0.015, position: 10.4 },
        ])
        .mockResolvedValueOnce([
          { key: 'milk subscription', clicks: 5, impressions: 200, ctr: 0.025, position: 11.2 },
        ]);
      gscInsights.queriesForPage.mockResolvedValue([
        { query: 'milk delivery navi mumbai', clicks: 2, impressions: 110, ctr: 0.018, position: 8.1 },
      ]);
      prisma.growthOpportunity.findMany.mockResolvedValueOnce([
        {
          id: '115bd105-0098-4851-86d4-de2916abe67c',
          title: 'Upgrade search snippet CTR on https://milquufresh.in/milk-delivery-navi-mumbai (417 impressions at 1.4% CTR)',
          summary: 'Improving the title hook and meta description can lift clicks from existing impressions.',
          recommendedAction: 'Rewrite <title> and meta description on https://milquufresh.in/milk-delivery-navi-mumbai.',
          category: 'SEO',
          source: 'SEARCH_CONSOLE',
          potential: 'HIGH',
          lifecycle: 'QUEUED',
          fixClass: 'APPROVAL',
          affectedPages: [],
        },
      ]);

      // Even if LLM drifts into AI/Maps, validator rejects and deterministic uses GSC + existing Action Plan item!
      aiRouter.generate.mockResolvedValue({
        provider: 'GEMINI',
        model: 'gemini-3.1-flash-lite',
        text: JSON.stringify({
          status: 'Your Perplexity AI citation and Google Business Profile are missing.',
          why: 'Google Maps is disconnected.',
          nextAction: 'Connect GBP.',
          measure: 'Check Maps.',
          directAnswer: 'Your Perplexity AI citation and Google Business Profile are missing.',
          measured: [],
          likelyExplanations: [],
          needsVerification: [],
          actions: [],
        }),
      });

      const res = await service.investigate('proj-1', 'Why does my page get impressions but few clicks?');
      expect(res.category).toBe('search_visibility');
      expect(res.sourceStatuses.find((s) => s.source === 'AI_VISIBILITY')?.state).toBe('NOT_MEASURED');
      expect(res.sourceStatuses.find((s) => s.source === 'LOCAL_SEO')?.state).toBe('NOT_MEASURED');
      expect(res.matchedActionPlanItems?.[0]?.id).toBe('115bd105-0098-4851-86d4-de2916abe67c');
      expect(res.actions[0]?.actionPlanDeepLink).toBe(
        '/fix-engine?tab=improvement&findingId=115bd105-0098-4851-86d4-de2916abe67c',
      );
      const text = formatDiagnosisAsText(res);
      expect(text).toContain('https://milquufresh.in/milk-delivery-navi-mumbai');
      expect(text).toContain('/fix-engine?tab=improvement&findingId=115bd105-0098-4851-86d4-de2916abe67c');
      expect(text).not.toMatch(/Perplexity|Google Maps|GBP/i);
    });

    it('Case D: Visits with no customers uses GA4 landing pages, checks conversion tracking config, and deep-links existing Action Plan item', async () => {
      prisma.growthOpportunity.findMany.mockResolvedValueOnce([
        {
          id: '7ed93051-dc0d-4c73-914f-56de36451092',
          title: 'Implement GA4 Conversion Tracking',
          summary: 'Unlocks visibility into which channels and pages actually drive subscriptions.',
          recommendedAction: "1. Define 'Subscription Start' as a key event\n2. Test in DebugView",
          category: 'SEO',
          source: 'ANALYTICS',
          potential: 'HIGH',
          lifecycle: 'QUEUED',
          fixClass: 'MANUAL',
          affectedPages: [],
        },
      ]);

      aiRouter.generate.mockResolvedValueOnce({
        provider: 'GEMINI',
        model: 'gemini-3.1-flash-lite',
        text: JSON.stringify({
          status: 'GA4 recorded 250 sessions across 5 landing pages with 0 displayed key events (2026-11-20 to 2026-12-17) — this does not prove zero customers yet.',
          why: 'Top pages showing 0 displayed key events in /traffic are / (67 sessions), /refund-policy (33 sessions), and /product/pure-buffalo-milk (10 sessions), while key-event configuration is unverified.',
          nextAction: 'Complete existing Action Plan item "Implement GA4 Conversion Tracking" (/fix-engine?tab=improvement&findingId=7ed93051-dc0d-4c73-914f-56de36451092).',
          measure: 'Confirm test events fire in GA4 DebugView and appear by landing page in /traffic.',
          uncertainty: '0 displayed key events cannot distinguish unconfigured tracking from zero actual customer conversions.',
          directAnswer: 'GA4 recorded 250 sessions across 5 landing pages with 0 displayed key events — this does not prove zero customers yet.',
          measured: ['/ (67 sessions, 0 displayed key events)', '/refund-policy (33 sessions, 0 displayed key events)'],
          likelyExplanations: [],
          needsVerification: ['0 displayed key events cannot distinguish unconfigured tracking from zero actual customer conversions.'],
          actions: [
            {
              title: 'Implement GA4 Conversion Tracking',
              target: 'milquufresh GA4',
              reason: 'Verify conversion events before concluding zero customers.',
              metricToMonitor: 'GA4 keyEvents by landing page',
              priority: 'HIGH',
              effort: 'LOW',
              actionPlanId: '7ed93051-dc0d-4c73-914f-56de36451092',
              actionPlanDeepLink: '/fix-engine?tab=improvement&findingId=7ed93051-dc0d-4c73-914f-56de36451092',
              isExistingPlanItem: true,
            },
          ],
        }),
      });

      const res = await service.investigate('proj-1', 'Which pages get visits but no customers?');
      expect(res.category).toBe('conversion');
      expect(res.sourceStatuses.find((s) => s.source === 'WEBSITE_AUDIT')?.state).toBe('NOT_MEASURED');
      expect(res.sourceStatuses.find((s) => s.source === 'AI_VISIBILITY')?.state).toBe('NOT_MEASURED');
      expect(res.matchedActionPlanItems?.[0]?.id).toBe('7ed93051-dc0d-4c73-914f-56de36451092');
      const text = formatDiagnosisAsText(res);
      expect(text).toContain('**Status:**');
      expect(text).toContain('67 sessions');
      expect(text).toMatch(/does not prove zero customers|unconfigured/i);
      expect(text).toContain('/fix-engine?tab=improvement&findingId=7ed93051-dc0d-4c73-914f-56de36451092');
    });

    it('T5: resolves dashboard pageContext URL on deictic questions and reports GrowthOpportunity Action Plan count parity', async () => {
      const parsed = parseQuestion('Why does this page get impressions but few clicks?', 28, {
        currentRoute: '/organic-search',
        activePageUrl: 'https://milquufresh.in/milk-delivery-navi-mumbai',
      });
      expect(parsed.category).toBe('search_visibility');
      expect(parsed.mentionedPaths).toContain('/milk-delivery-navi-mumbai');

      prisma.growthOpportunity.findMany.mockResolvedValueOnce(
        Array.from({ length: 33 }, (_, i) => ({
          id: `opp-${i + 1}`,
          title: `Opportunity ${i + 1}`,
          summary: 'Summary',
          recommendedAction: 'Action',
          category: 'SEO',
          source: 'WEBSITE',
          potential: 'MEDIUM',
          lifecycle: 'QUEUED',
          fixClass: 'MANUAL',
          affectedPages: [],
        })),
      );
      prisma.savedPlan.findMany.mockResolvedValueOnce([]);

      const res = await service.investigate('proj-1', 'Which pages get visits but no customers?');
      const apStep = res.investigationSteps.find((s) => s.includes('Action Plan'));
      expect(apStep).toContain('33 open GrowthOpportunity item(s)');
      expect(res.sourceStatuses.find((s) => s.source === 'ACTION_PLAN')?.state).toBe('CONNECTED_WITH_DATA');
    });

    it('T6: pure extractors detect conflicting delivery windows, OUT OF STOCK, narrative-only brand mentions, rivals, and product conflicts', () => {
      const nerulSig = extractPageObservedSignals(NERUL_HTML, '2026-12-15');
      expect(nerulSig?.hasConflictingDeliveryTimes).toBe(true);
      expect(nerulSig?.deliveryWindows.length).toBeGreaterThanOrEqual(2);

      const buffaloSig = extractPageObservedSignals(BUFFALO_HTML, '2026-12-08');
      expect(buffaloSig?.showsOutOfStock).toBe(true);
      expect(buffaloSig?.prices.some((p) => p.includes('75'))).toBe(true);

      const { narrativeText } = splitAiNarrativeAndSources(PERPLEXITY_NERUL_RAW);
      expect(narrativeText).not.toContain('milquufresh.in/product/pure-buffalo-milk');
      expect(isBrandNamedInNarrative(narrativeText, 'milquufresh.in', 'MilQuuFresh')).toBe(false);

      const rivals = extractCompetitorsFromAiAnswer(
        narrativeText,
        [{ brandName: 'milquufresh.in', isCustomer: true }],
        [
          { domain: 'trulydesi.in', url: 'https://www.trulydesi.in/pages/milk-delivery-in-nerul' },
          { domain: 'nativemilk.co.in', url: 'https://nativemilk.co.in/products/buffalo-milk' },
        ],
        'milquufresh.in',
      );
      expect(rivals).toEqual(expect.arrayContaining(['Truly Desi', 'Native Milk']));

      expect(
        detectActionPlanProductConflict(
          'Why am I not recommended for morning buffalo milk delivery in Nerul?',
          'Optimize /farm-fresh-milk-nerul with Fresh Cow Milk (Pouch) in Nerul',
        ),
      ).toMatch(/Cow Milk \/ Pouch/);
    });
  });

  describe('MilQuuFresh cases A–D + non-MilQuuFresh business generality', () => {
    it('Case A: Nerul buffalo milk scan not tested -> says Not measured, separates Belapur, marks 15 Dec OOS crawl as historical', async () => {
      prisma.aiVisibilityScan.findFirst.mockResolvedValue({
        id: 'scan-1',
        status: 'PARTIAL',
        completedAt: new Date('2026-12-19T07:02:22Z'),
        createdAt: new Date('2026-12-19T07:02:22Z'),
      });
      prisma.aiVisibilityResponse.findMany.mockResolvedValue([
        {
          id: 'resp-belapur',
          provider: 'PERPLEXITY',
          model: 'sonar',
          location: null,
          promptText: 'Is Buffalo Milk available for daily delivery in CBD Belapur?',
          rawResponse: 'Yes — buffalo milk is available in CBD Belapur. Truly Desi lists Belapur and MilQuuFresh states it delivers in CBD Belapur.',
          analysis: { brandMentioned: true, recommended: false, shortlisted: false, finalChoice: false },
          citations: [{ domain: 'milquufresh.in', url: 'https://milquufresh.in/product/pure-buffalo-milk', brandMentioned: true }],
          mentions: [{ brandName: 'milquufresh.in', isCustomer: true, recommended: false }],
        },
      ]);
      aiRouter.generate.mockRejectedValue(new Error('force deterministic'));

      const res = await service.investigate(
        'proj-1',
        'Why is MilQuuFresh not recommended for morning buffalo milk delivery in Nerul in the current AI scan?',
      );
      expect(res.scope?.productOrService).toBe('buffalo milk');
      expect(res.scope?.location).toBe('nerul');
      expect(res.structuredAnswer?.status).toMatch(/not measured/i);
      expect(res.structuredAnswer?.status).not.toMatch(/cited.*nerul|recommended.*nerul/i);
      expect(res.structuredAnswer?.uncertainty).toMatch(/historical|cannot be transferred/i);
    });

    it('Case B: CBD Belapur buffalo milk -> reports cited and mentioned, not recommended, and marks competitor cause as hypothesis', async () => {
      prisma.aiVisibilityScan.findFirst.mockResolvedValue({
        id: 'scan-1',
        status: 'PARTIAL',
        completedAt: new Date('2026-12-19T07:02:22Z'),
        createdAt: new Date('2026-12-19T07:02:22Z'),
      });
      prisma.aiVisibilityResponse.findMany.mockResolvedValue([
        {
          id: 'resp-belapur',
          provider: 'PERPLEXITY',
          model: 'sonar',
          location: null,
          promptText: 'Is Buffalo Milk available for daily delivery in CBD Belapur?',
          rawResponse: 'Truly Desi explicitly lists Belapur with assured delivery before 7 am daily. MilQuuFresh also states it delivers in CBD Belapur.',
          analysis: { brandMentioned: true, recommended: false, shortlisted: false, finalChoice: false },
          citations: [
            { domain: 'milquufresh.in', url: 'https://milquufresh.in/product/pure-buffalo-milk', brandMentioned: true },
            { domain: 'trulydesi.in', url: 'https://www.trulydesi.in/pages/milk-delivery-in-belapur', brandMentioned: false },
          ],
          mentions: [
            { brandName: 'milquufresh.in', isCustomer: true, recommended: false },
            { brandName: 'Truly Desi', isCustomer: false, recommended: false },
          ],
        },
      ]);
      aiRouter.generate.mockRejectedValue(new Error('force deterministic'));

      const res = await service.investigate(
        'proj-1',
        'Why is MilQuuFresh not recommended for buffalo milk delivery in CBD Belapur?',
      );
      expect(res.structuredAnswer?.status).toMatch(/cited and mentioned, but not recommended/i);
      expect(res.structuredAnswer?.why).toMatch(/Truly Desi/i);
      expect(res.actions[0]?.reason).toMatch(/hypothesis/i);
    });

    it('Case C: GA4 ChatGPT referral visits vs 0 AI scan recommendations -> separates attributed visits from prompt sample, never infers sales', async () => {
      ga4Reports.getAiReferrals = jest.fn().mockResolvedValue({
        state: 'READY',
        connected: true,
        totalAiSessions: 20,
        totalAiUsers: 18,
        totalAiConversions: 0,
        aiShareOfTotalTrafficPct: 8.0,
        byEngine: [{ key: 'chatgpt', name: 'ChatGPT', sessions: 20, users: 18, conversions: 0, conversionRatePct: null }],
      });
      prisma.aiVisibilityScan.findFirst.mockResolvedValue({
        id: 'scan-1',
        status: 'PARTIAL',
        completedAt: new Date('2026-12-19T07:02:22Z'),
        createdAt: new Date('2026-12-19T07:02:22Z'),
      });
      prisma.aiVisibilityResponse.findMany.mockResolvedValue(
        Array.from({ length: 4 }, (_, i) => ({
          id: `r-${i}`,
          provider: 'PERPLEXITY',
          model: 'sonar',
          location: null,
          promptText: `Prompt ${i}`,
          rawResponse: 'Answer text',
          analysis: { brandMentioned: false, recommended: false, shortlisted: false, finalChoice: false },
          citations: [],
          mentions: [],
        })),
      );
      aiRouter.generate.mockRejectedValue(new Error('force deterministic'));

      const res = await service.investigate(
        'proj-1',
        'Why did MilQuuFresh receive 20 ChatGPT referral visits in GA4 but zero recommendations in 40 saved AI answers?',
      );
      expect(res.scope?.asksGa4VsAiComparison).toBe(true);
      expect(res.structuredAnswer?.status).toMatch(/not conflicting/i);
      expect(res.structuredAnswer?.status).toContain('20 ChatGPT/AI referral visits');
      expect(res.structuredAnswer?.why).toMatch(/unverified/i);
      expect(res.structuredAnswer?.why).not.toMatch(/zero customers|proves 0 sales/i);
    });

    it('Case D: broad prioritization compares actual GSC product/location candidates instead of generic metadata advice', async () => {
      gscInsights.top.mockImplementation(async (_pid: string, grain: string) => {
        if (grain === 'PAGE') {
          return [
            { key: 'https://milquufresh.in/', clicks: 30, impressions: 1200, ctr: 0.025, position: 10.2 },
            { key: 'https://milquufresh.in/fresh-cow-milk-belapur', clicks: 9, impressions: 420, ctr: 0.021, position: 8.4 },
            { key: 'https://milquufresh.in/farm-fresh-milk-nerul', clicks: 2, impressions: 110, ctr: 0.018, position: 16.5 },
          ];
        }
        return [
          { key: 'cow milk belapur', clicks: 5, impressions: 220, ctr: 0.023, position: 8.1 },
        ];
      });
      aiRouter.generate.mockRejectedValue(new Error('force deterministic'));

      const res = await service.investigate(
        'proj-1',
        'Which MilQuuFresh product and location should we prioritize for Google traffic and AI recommendations?',
      );
      expect(res.structuredAnswer?.status).toContain('/fresh-cow-milk-belapur');
      expect(res.structuredAnswer?.why).toContain('420 GSC impressions');
      expect(res.structuredAnswer?.why).toContain('/farm-fresh-milk-nerul');
    });

    it('Non-MilQuuFresh workspace: resolves B2B SaaS scope and returns Not measured when exact prompt is absent', async () => {
      prisma.project.findUnique.mockResolvedValue({ id: 'proj-saas', organizationId: 'org-2', name: 'acme-cloud.io' });
      prisma.website.findFirst.mockResolvedValue({ id: 'w-saas', domain: 'acme-cloud.io' });
      prisma.aiVisibilityScan.findFirst.mockResolvedValue({
        id: 'scan-saas',
        status: 'COMPLETED',
        completedAt: new Date('2026-12-19T00:00:00Z'),
        createdAt: new Date('2026-12-19T00:00:00Z'),
      });
      prisma.aiVisibilityResponse.findMany.mockResolvedValue([
        {
          id: 'r-london',
          provider: 'PERPLEXITY',
          model: 'sonar',
          location: 'London',
          promptText: 'Best cloud compliance software in London',
          rawResponse: 'Top compliance platforms in London include Vanta and Drata.',
          analysis: { brandMentioned: false, recommended: false, shortlisted: false, finalChoice: false },
          citations: [],
          mentions: [],
        },
      ]);
      aiRouter.generate.mockRejectedValue(new Error('force deterministic'));

      const res = await service.investigate(
        'proj-saas',
        'Why is acme-cloud.io not recommended for SOC2 automation in Austin in the current AI scan?',
      );
      expect(res.domain).toBe('acme-cloud.io');
      expect(res.scope?.location).toBe('austin');
      expect(res.structuredAnswer?.status).toMatch(/not measured/i);
      expect(res.structuredAnswer?.status).not.toMatch(/london|milquufresh/i);
    });
  });
});
