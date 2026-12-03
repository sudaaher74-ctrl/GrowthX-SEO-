import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { google } from './google-apis';
import { PrismaService } from '../../../database/prisma.service';
import { GoogleOAuthService } from './google-oauth.service';
import { googleApiClientError } from './google-api-error';
import { AnalyticsReportService } from './analytics-report.service';

/**
 * Reads Google Analytics 4 into the Reigel data layer.
 *
 * GA4 is what turns a search finding into a business one: Search Console says
 * a page gets 8,000 clicks, GA4 says whether any of them did anything. Both
 * key on the landing page, which is what lets the two be joined.
 *
 * The dominating fact about this API is that properties are configured wildly
 * differently. Most have users and sessions; many have no key events marked as
 * conversions; most have no revenue at all. Every method below therefore has
 * to distinguish "measured as zero" from "not measured", and store null for
 * the second — reporting a working business as having zero conversions is
 * worse than saying nothing, because it looks like a finding.
 */
@Injectable()
export class AnalyticsService {
  private readonly logger = new Logger(AnalyticsService.name);

  /** GA4 caps a report at 100,000 rows; this is a per-page size well under it. */
  private static readonly PAGE_SIZE = 10000;
  /**
   * GA4 processes most data within hours. Syncing through yesterday (1 day back)
   * provides the freshest completed daily figures matching AnalyticsReportService.
   */
  private static readonly PROCESSING_LAG_DAYS = 1;
  /** GA4 finalises attribution/engagement over ~48–72 hours; re-read 3 days on incremental syncs. */
  private static readonly RESTATEMENT_WINDOW_DAYS = 3;
  /** Coalesces concurrent GA4 sync requests per project so overlapping triggers never race. */
  private readonly inFlight = new Map<string, Promise<any>>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly oauth: GoogleOAuthService,
    private readonly report: AnalyticsReportService,
  ) {}

  /**
   * GA4 properties this account can read.
   *
   * Account summaries rather than the property list: they arrive already
   * grouped by account with display names, which is what a customer with
   * several properties needs to tell "Website" from "Website (staging)".
   */
  async listProperties(projectId: string) {
    const auth = await this.oauth.clientFor(projectId, 'analytics');
    const admin = google.analyticsadmin({ version: 'v1beta', auth });

    try {
      const { data } = await admin.accountSummaries.list({ pageSize: 200 });
      return (data.accountSummaries ?? []).flatMap((account) =>
        (account.propertySummaries ?? []).map((property) => ({
          // "properties/123456789" — the form the Data API expects, kept whole
          // so nothing has to reassemble it later.
          propertyId: property.property!,
          displayName: property.displayName ?? property.property!,
          accountName: account.displayName ?? '',
        })),
      );
    } catch (error) {
      await this.handleApiError(projectId, error);
      throw googleApiClientError('Google Analytics Admin API', error);
    }
  }

  /**
   * Fetches and stores GA4 data for a window.
   *
   * Incremental, like the Search Console sync, and for the same reason: a full
   * re-pull of a year on every run is quota spent on data that has not moved.
   */
  async sync(projectId: string, options: { days?: number; full?: boolean } = {}) {
    const flightKey = `${projectId}:${options.full ? 'full' : (options.days ?? 'default')}`;
    const existingFlight = this.inFlight.get(flightKey);
    if (existingFlight) return existingFlight;

    const promise = this.runSync(projectId, options).finally(() => {
      this.inFlight.delete(flightKey);
    });
    this.inFlight.set(flightKey, promise);
    return promise;
  }

  private async runSync(projectId: string, options: { days?: number; full?: boolean } = {}) {
    const integration = await this.prisma.integration.findUnique({
      where: { projectId_provider: { projectId, provider: 'analytics' } },
      select: { selectedResourceId: true },
    });
    if (!integration?.selectedResourceId) {
      throw new NotFoundException('No Google Analytics property has been selected for this project.');
    }
    const propertyId = integration.selectedResourceId;

    const job = await this.prisma.dataSyncJob.create({
      data: { projectId, provider: 'analytics', status: 'RUNNING' },
    });

    let reportError: Error | null = null;
    try {
      // Refresh the authoritative 7d / 28d / 90d snapshots first so we anchor
      // Ga4DailyMetric to the exact same property-timezone yesterday date.
      let propertyEndDate: string | undefined;
      try {
        const refreshed = await this.report.refresh(projectId);
        propertyEndDate = refreshed?.endDate;
      } catch (error: any) {
        reportError = error;
      }

      const { start, end } = await this.windowFor(projectId, propertyId, options, propertyEndDate);
      await this.prisma.dataSyncJob.update({ where: { id: job.id }, data: { rangeStart: start, rangeEnd: end } });

      const auth = await this.oauth.clientFor(projectId, 'analytics');
      const api = google.analyticsdata({ version: 'v1beta', auth });

      const available = await this.availableMetrics(api, propertyId);

      const grains: { grain: string; dimensions: string[] }[] = [
        { grain: 'TOTAL', dimensions: ['date'] },
        { grain: 'LANDING_PAGE', dimensions: ['date', 'landingPagePlusQueryString'] },
        { grain: 'CHANNEL', dimensions: ['date', 'sessionDefaultChannelGroup'] },
      ];

      let rowsWritten = 0;
      const failures: string[] = [];

      for (const { grain, dimensions } of grains) {
        try {
          rowsWritten += await this.fetchGrain(api, {
            projectId,
            propertyId,
            grain,
            dimensions,
            start,
            end,
            available,
          });
        } catch (error: any) {
          this.logger.warn(`[GA4 ${projectId}] ${grain} failed: ${error.message}`);
          failures.push(grain);
          await this.handleApiError(projectId, error);
        }
      }

      const grainStatus = failures.length === 0 ? 'SUCCEEDED' : failures.length === grains.length ? 'FAILED' : 'PARTIAL';
      const status = reportError && grainStatus === 'SUCCEEDED' ? 'PARTIAL' : grainStatus;
      const problems = [
        failures.length ? `Could not fetch: ${failures.join(', ')}.` : null,
        reportError ? reportError.message : null,
      ].filter(Boolean);
      await this.prisma.dataSyncJob.update({
        where: { id: job.id },
        data: {
          status,
          rowsWritten,
          finishedAt: new Date(),
          errorMessage: problems.length ? problems.join(' ').slice(0, 500) : null,
        },
      });
      if (reportError) throw reportError;

      if (status !== 'FAILED') {
        await this.oauth.clearError?.(projectId, 'analytics');
        await this.prisma.integration.update({
          where: { projectId_provider: { projectId, provider: 'analytics' } },
          data: { lastSyncedAt: new Date() },
        });
      }

      return { status, rowsWritten, start, end, failedGrains: failures, metricsAvailable: available };
    } catch (error: any) {
      if (error !== reportError) {
        await this.prisma.dataSyncJob.update({
          where: { id: job.id },
          data: { status: 'FAILED', finishedAt: new Date(), errorMessage: error.message?.slice(0, 500) },
        });
      }
      throw error;
    }
  }

  /**
   * Which optional metrics this property reports.
   *
   * Probed with a one-day request rather than assumed. GA4 rejects an entire
   * report if it names a metric the property does not have, so asking for
   * conversions on a property with no key events would lose users and sessions
   * along with it. Probing separately means a property with nothing configured
   * still gets the metrics it does have.
   */
  private async availableMetrics(api: any, propertyId: string): Promise<{ conversions: boolean; revenue: boolean }> {
    const probe = async (metric: string) => {
      try {
        await api.properties.runReport({
          property: propertyId,
          requestBody: {
            dateRanges: [{ startDate: '7daysAgo', endDate: 'yesterday' }],
            metrics: [{ name: metric }],
            limit: 1,
          },
        });
        return true;
      } catch {
        return false;
      }
    };

    const [conversions, revenue] = await Promise.all([probe('keyEvents'), probe('totalRevenue')]);
    if (!conversions) {
      this.logger.log(`[GA4] property ${propertyId} reports no key events; conversions will be stored as unknown.`);
    }
    return { conversions, revenue };
  }

  private async windowFor(
    projectId: string,
    propertyId: string,
    options: { days?: number; full?: boolean },
    propertyEndDate?: string,
  ): Promise<{ start: Date; end: Date }> {
    let end: Date;
    if (propertyEndDate && /^\d{4}-\d{2}-\d{2}$/.test(propertyEndDate)) {
      end = new Date(`${propertyEndDate}T00:00:00.000Z`);
    } else {
      end = new Date();
      end.setUTCDate(end.getUTCDate() - AnalyticsService.PROCESSING_LAG_DAYS);
      end.setUTCHours(0, 0, 0, 0);
    }

    const requested = options.days ?? 90;
    const fullStart = new Date(end);
    fullStart.setUTCDate(fullStart.getUTCDate() - (requested - 1));

    if (!options.full) {
      const [newest, oldest] = await Promise.all([
        this.prisma.ga4DailyMetric.findFirst({
          where: { projectId, propertyId, grain: 'TOTAL' },
          orderBy: { date: 'desc' },
          select: { date: true },
        }),
        this.prisma.ga4DailyMetric.findFirst({
          where: { projectId, propertyId, grain: 'TOTAL' },
          orderBy: { date: 'asc' },
          select: { date: true },
        }),
      ]);
      const backfillCutoff = new Date(fullStart);
      backfillCutoff.setUTCDate(backfillCutoff.getUTCDate() + 5);
      if (newest && oldest && oldest.date <= backfillCutoff) {
        const start = new Date(newest.date);
        start.setUTCDate(start.getUTCDate() - AnalyticsService.RESTATEMENT_WINDOW_DAYS);
        if (start < end) return { start, end };
      }
    }

    return { start: fullStart, end };
  }

  private async fetchGrain(
    api: any,
    input: {
      projectId: string;
      propertyId: string;
      grain: string;
      dimensions: string[];
      start: Date;
      end: Date;
      available: { conversions: boolean; revenue: boolean };
    },
  ): Promise<number> {
    const { projectId, propertyId, grain, dimensions, start, end, available } = input;

    const metrics = [
      { name: 'activeUsers' },
      { name: 'sessions' },
      { name: 'engagementRate' },
      ...(available.conversions ? [{ name: 'keyEvents' }] : []),
      ...(available.revenue ? [{ name: 'totalRevenue' }] : []),
    ];

    let offset = 0;
    const allRecords: any[] = [];

    for (;;) {
      const { data } = await api.properties.runReport({
        property: propertyId,
        requestBody: {
          dateRanges: [{ startDate: iso(start), endDate: iso(end) }],
          dimensions: dimensions.map((name) => ({ name })),
          metrics,
          limit: AnalyticsService.PAGE_SIZE,
          offset,
        },
      });

      const rows = data.rows ?? [];
      if (rows.length === 0) break;

      const metricIndex = new Map<string, number>(
        (data.metricHeaders ?? []).map((header: any, index: number) => [header.name, index]),
      );
      const dimensionIndex = new Map<string, number>(
        (data.dimensionHeaders ?? []).map((header: any, index: number) => [header.name, index]),
      );

      allRecords.push(...this.mapRows(projectId, propertyId, grain, rows, metricIndex, dimensionIndex, available));

      if (rows.length < AnalyticsService.PAGE_SIZE) break;
      offset += rows.length;
    }

    // Zero-fill 0-session days in TOTAL so Ga4DailyMetric's 7d/28d/90d window
    // always ends on the exact same property-timezone yesterday as Ga4ReportSnapshot.
    if (grain === 'TOTAL') {
      const presentDates = new Set(allRecords.map((r) => iso(r.date)));
      for (let cursor = new Date(start); cursor <= end; cursor.setUTCDate(cursor.getUTCDate() + 1)) {
        const key = iso(cursor);
        if (!presentDates.has(key)) {
          allRecords.push({
            projectId,
            propertyId,
            date: new Date(`${key}T00:00:00.000Z`),
            grain: 'TOTAL',
            landingPage: '',
            channel: '',
            country: '',
            device: '',
            users: 0,
            sessions: 0,
            engagementRate: 0,
            conversions: available.conversions ? 0 : null,
            revenue: available.revenue ? 0 : null,
          });
        }
      }
    }

    const CHUNK = 1000;
    const ops: any[] = [];
    if (grain === 'TOTAL') {
      ops.push(this.prisma.ga4DailyMetric.deleteMany({ where: { projectId, propertyId: { not: propertyId } } }));
    }
    ops.push(
      this.prisma.ga4DailyMetric.deleteMany({
        where: { projectId, propertyId, grain, date: { gte: start, lte: end } },
      }),
    );
    for (let i = 0; i < allRecords.length; i += CHUNK) {
      ops.push(this.prisma.ga4DailyMetric.createMany({ data: allRecords.slice(i, i + CHUNK), skipDuplicates: true }));
    }
    if (typeof this.prisma.$transaction === 'function') {
      await this.prisma.$transaction(ops);
    } else {
      await Promise.all(ops);
    }

    return allRecords.length;
  }

  private mapRows(
    projectId: string,
    propertyId: string,
    grain: string,
    rows: any[],
    metricIndex: Map<string, number>,
    dimensionIndex: Map<string, number>,
    available: { conversions: boolean; revenue: boolean },
  ) {
    const dimension = (row: any, name: string) => {
      const index = dimensionIndex.get(name);
      return index === undefined ? '' : (row.dimensionValues?.[index]?.value ?? '');
    };
    const metric = (row: any, name: string) => {
      const index = metricIndex.get(name);
      return index === undefined ? null : Number(row.metricValues?.[index]?.value ?? 0);
    };

    return rows.map((row) => {
      const raw = dimension(row, 'date'); // GA4 returns YYYYMMDD
      return {
        projectId,
        propertyId,
        date: new Date(`${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6, 8)}T00:00:00.000Z`),
        grain,
        landingPage: dimension(row, 'landingPagePlusQueryString'),
        channel: dimension(row, 'sessionDefaultChannelGroup'),
        country: dimension(row, 'country'),
        device: dimension(row, 'deviceCategory'),
        users: metric(row, 'activeUsers') ?? 0,
        sessions: metric(row, 'sessions') ?? 0,
        engagementRate: metric(row, 'engagementRate') ?? 0,
        conversions: available.conversions ? (metric(row, 'keyEvents') ?? 0) : null,
        revenue: available.revenue ? (metric(row, 'totalRevenue') ?? 0) : null,
      };
    });
  }

  /** Same distinction as the Search Console connector — see the note there. */
  private async handleApiError(projectId: string, error: any) {
    const status = error?.response?.status ?? error?.code;
    if (status !== 401 && status !== 403) return;

    const message: string = error?.response?.data?.error?.message ?? error?.message ?? '';
    const reasonCode: string = error?.response?.data?.error?.errors?.[0]?.reason ?? error?.response?.data?.error?.status ?? '';
    if (/rateLimitExceeded|userRateLimitExceeded|quotaExceeded|RESOURCE_EXHAUSTED/i.test(`${message} ${reasonCode}`)) {
      this.logger.warn(`[GA4 ${projectId}] Temporary Google quota/rate limit encountered; preserving connection.`);
      return;
    }
    if (/has not been used in project|is disabled|SERVICE_DISABLED|accessNotConfigured/i.test(message)) {
      this.logger.error(
        `[GA4 ${projectId}] The Analytics Data or Admin API is not enabled on this deployment's Google Cloud ` +
          'project. This is a configuration problem, not an expired authorization.',
      );
      return;
    }

    await this.oauth.markNeedsReauth(projectId, 'analytics', `Google returned ${status} for Analytics.`);
  }
}

function iso(date: Date): string {
  return date.toISOString().slice(0, 10);
}
