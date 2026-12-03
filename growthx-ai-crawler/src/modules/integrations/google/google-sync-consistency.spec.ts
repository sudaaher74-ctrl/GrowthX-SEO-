import { SearchConsoleService } from './search-console.service';
import { AnalyticsService } from './analytics.service';

const gscQuery = jest.fn();
const gaRunReport = jest.fn();
jest.mock('./google-apis', () => ({
  google: {
    searchconsole: () => ({ searchanalytics: { query: (args: any) => gscQuery(args) } }),
    analyticsdata: () => ({ properties: { runReport: (args: any) => gaRunReport(args) } }),
  },
}));

describe('Google Sync Consistency & Single-Flight Atomicity', () => {
  beforeEach(() => {
    gscQuery.mockReset();
    gaRunReport.mockReset();
  });

  it('coalesces concurrent Search Console syncs, fetches before deleting, and zero-fills TOTAL days', async () => {
    const events: string[] = [];
    const createdTotalDates: string[] = [];

    gscQuery.mockImplementation(async ({ requestBody }: any) => {
      events.push(`api:${requestBody.dimensions.join('+')}`);
      await new Promise((r) => setTimeout(r, 15));
      if (requestBody.dimensions.length === 1 && requestBody.dimensions[0] === 'date') {
        return {
          data: {
            rows: [{ keys: [requestBody.startDate], clicks: 2, impressions: 18, ctr: 2 / 18, position: 6.5 }],
          },
        };
      }
      return { data: { rows: [] } };
    });

    const prisma: any = {
      integration: {
        findUnique: jest.fn().mockResolvedValue({ selectedResourceId: 'sc-domain:acme.in', status: 'CONNECTED' }),
        update: jest.fn().mockResolvedValue({}),
      },
      dataSyncJob: {
        create: jest.fn().mockResolvedValue({ id: 'job_1' }),
        update: jest.fn().mockResolvedValue({}),
      },
      gscDailyMetric: {
        findFirst: jest.fn().mockResolvedValue(null),
        deleteMany: jest.fn(() => {
          events.push('db:deleteMany');
          return Promise.resolve({ count: 0 });
        }),
        createMany: jest.fn(({ data }: any) => {
          events.push('db:createMany');
          for (const row of data) {
            if (row.grain === 'TOTAL') createdTotalDates.push(row.date.toISOString().slice(0, 10));
          }
          return Promise.resolve({ count: data.length });
        }),
      },
      $transaction: jest.fn(async (ops: Promise<any>[]) => {
        events.push('db:tx');
        return Promise.all(ops);
      }),
    };

    const oauth: any = {
      clientFor: jest.fn().mockResolvedValue({}),
      clearError: jest.fn().mockResolvedValue(undefined),
      markNeedsReauth: jest.fn().mockResolvedValue(undefined),
    };

    const service = new SearchConsoleService(prisma, oauth);
    const [res1, res2, res3] = await Promise.all([
      service.sync('proj_1', { days: 7 }),
      service.sync('proj_1', { days: 7 }),
      service.sync('proj_1', { days: 7 }),
    ]);

    expect(res1).toEqual(res2);
    expect(res2).toEqual(res3);
    // Only 6 grain calls total across all 3 concurrent sync invocations
    expect(gscQuery).toHaveBeenCalledTimes(6);
    // API fetch MUST happen BEFORE deleteMany so readers never see an empty table mid-fetch
    expect(events.indexOf('api:date')).toBeLessThan(events.indexOf('db:deleteMany'));
    // Continuous zero-filled TOTAL rows (start .. settledEnd = 6 days for days=7 with 2-day lag)
    expect(createdTotalDates.length).toBeGreaterThanOrEqual(5);
  });

  it('aligns AnalyticsService window endDate with AnalyticsReportService property timezone and coalesces concurrent syncs', async () => {
    gaRunReport.mockImplementation(async ({ requestBody }: any) => {
      if (requestBody.limit === 1) return { data: { rows: [] } };
      return {
        data: {
          dimensionHeaders: (requestBody.dimensions ?? []).map((d: any) => ({ name: d.name })),
          metricHeaders: [{ name: 'activeUsers' }, { name: 'sessions' }, { name: 'engagementRate' }],
          rows:
            requestBody.dimensions?.length === 1 && requestBody.dimensions[0].name === 'date'
              ? [
                  {
                    dimensionValues: [{ value: '20261202' }],
                    metricValues: [{ value: '14' }, { value: '19' }, { value: '0.85' }],
                  },
                ]
              : [],
        },
      };
    });

    const writtenTotalDates: string[] = [];
    const prisma: any = {
      integration: {
        findUnique: jest.fn().mockResolvedValue({ selectedResourceId: 'properties/99' }),
        update: jest.fn().mockResolvedValue({}),
      },
      dataSyncJob: {
        create: jest.fn().mockResolvedValue({ id: 'ga_job_1' }),
        update: jest.fn().mockResolvedValue({}),
      },
      ga4DailyMetric: {
        findFirst: jest.fn().mockResolvedValue(null),
        deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
        createMany: jest.fn(async ({ data }: any) => {
          for (const r of data) {
            if (r.grain === 'TOTAL') writtenTotalDates.push(r.date.toISOString().slice(0, 10));
          }
          return { count: data.length };
        }),
      },
      $transaction: jest.fn(async (ops: Promise<any>[]) => Promise.all(ops)),
    };

    const oauth: any = {
      clientFor: jest.fn().mockResolvedValue({}),
      clearError: jest.fn().mockResolvedValue(undefined),
      markNeedsReauth: jest.fn().mockResolvedValue(undefined),
    };
    const report: any = {
      refresh: jest.fn().mockResolvedValue({
        syncedAt: '2026-12-03T06:00:00.000Z',
        property: 'properties/99',
        endDate: '2026-12-02',
      }),
    };

    const service = new AnalyticsService(prisma, oauth, report);
    const [a, b] = await Promise.all([
      service.sync('proj_1', { days: 28 }),
      service.sync('proj_1', { days: 28 }),
    ]);

    expect(a).toEqual(b);
    expect(report.refresh).toHaveBeenCalledTimes(1);
    // Exact 28-day window ending on property-timezone yesterday (2026-12-02)
    expect(writtenTotalDates.sort()[0]).toBe('2026-11-05');
    expect(writtenTotalDates.sort().at(-1)).toBe('2026-12-02');
    expect(writtenTotalDates).toHaveLength(28);
  });
});
