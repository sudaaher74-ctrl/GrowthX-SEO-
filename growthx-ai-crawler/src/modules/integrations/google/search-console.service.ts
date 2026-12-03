import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { google } from './google-apis';
import { PrismaService } from '../../../database/prisma.service';
import { GoogleOAuthService } from './google-oauth.service';
import { googleApiClientError } from './google-api-error';

/**
 * Reads Google Search Console into the Reigel data layer.
 *
 * A connector, not an engine. Nothing here decides what anything means — it
 * fetches what Google reports, normalises it, and stores it so Keyword
 * Intelligence, Business Intelligence, Monitoring and the Executive Dashboard
 * can read one local table instead of each calling Google separately.
 *
 * Three properties of the API shape everything below, and getting any of them
 * wrong produces numbers that quietly disagree with what the customer sees in
 * Search Console itself:
 *
 *  - Data lags by two to three days, and recent days are restated as they
 *    finalise. So recent days are deliberately re-fetched rather than assumed
 *    settled, and the freshest date we hold is reported rather than "today".
 *  - History is capped at 16 months. A request for more is not an error to
 *    swallow; the customer is told what was actually available.
 *  - Rare queries are withheld for privacy, so the query rows never sum to the
 *    property totals. Both grains are stored, and totals come from the totals
 *    row rather than by summing queries.
 */
@Injectable()
export class SearchConsoleService {
  private readonly logger = new Logger(SearchConsoleService.name);

  /** Google's hard cap per request. */
  private static readonly ROW_LIMIT = 25000;
  /** Google's history limit. Requests beyond it return nothing, not an error. */
  static readonly MAX_HISTORY_DAYS = 16 * 30;
  /**
   * Search Console finalises data over roughly three days. Re-fetching that
   * window on every sync is what keeps stored numbers matching the Search
   * Console UI as Google restates them.
   */
  static readonly RESTATEMENT_WINDOW_DAYS = 4;
  /** Coalesces concurrent sync calls for the same project so overlapping UI triggers never race. */
  private readonly inFlight = new Map<string, Promise<{ status: string; rowsWritten: number; start: Date; end: Date; failedGrains: string[] }>>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly oauth: GoogleOAuthService,
  ) {}

  private async api(projectId: string) {
    const auth = await this.oauth.clientFor(projectId, 'search_console');
    return google.searchconsole({ version: 'v1', auth });
  }

  /**
   * The properties this Google account can read.
   *
   * Shown so the customer picks one explicitly. A site can be verified several
   * ways — https://example.com, https://www.example.com and
   * sc-domain:example.com are three different properties with different data —
   * and guessing which one they meant would silently report a fraction of
   * their traffic.
   */
  async listProperties(projectId: string) {
    const api = await this.api(projectId);
    try {
      const { data } = await api.sites.list();
      const all = data.siteEntry ?? [];

      const usable = all
        // Permission granted but never accepted. Offering one leads to an
        // empty dashboard with nothing to explain it.
        .filter((site) => site.permissionLevel !== 'siteUnverifiedUser')
        .map((site) => ({
          propertyId: site.siteUrl!,
          // A domain property covers every subdomain and protocol, which is
          // usually what someone wants; worth marking so the choice is informed.
          kind: site.siteUrl?.startsWith('sc-domain:') ? 'DOMAIN' : 'URL_PREFIX',
          permissionLevel: site.permissionLevel,
        }));

      // Returned even when the list is usable, because an empty result has
      // several very different causes and the customer cannot tell them apart
      // from the outside. "Google returned nothing" means the site is not
      // verified on this account; "Google returned three, all unverified"
      // means an invitation was never accepted. Same empty picker, opposite
      // fixes, and guessing wrong costs someone an afternoon.
      return {
        properties: usable,
        diagnostics: {
          returnedByGoogle: all.length,
          excludedAsUnverified: all.length - usable.length,
          googleAccountHasAnyProperty: all.length > 0,
        },
      };
    } catch (error) {
      await this.handleApiError(projectId, error);
      throw googleApiClientError('Google Search Console API', error);
    }
  }

  /**
   * Fetches and stores Search Console data for a window.
   *
   * Incremental by default: only days not already held, plus the restatement
   * window. A full re-fetch of 16 months on every run would burn quota for
   * data that has not changed.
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
      where: { projectId_provider: { projectId, provider: 'search_console' } },
      select: { selectedResourceId: true, status: true },
    });
    if (!integration?.selectedResourceId) {
      throw new NotFoundException('No Search Console property has been selected for this project.');
    }
    const propertyId = integration.selectedResourceId;

    const job = await this.prisma.dataSyncJob.create({
      data: { projectId, provider: 'search_console', status: 'RUNNING' },
    });

    try {
      const { start, end } = await this.windowFor(projectId, propertyId, options);
      await this.prisma.dataSyncJob.update({
        where: { id: job.id },
        data: { rangeStart: start, rangeEnd: end },
      });

      const api = await this.api(projectId);
      let rowsWritten = 0;
      const failures: string[] = [];

      const grains: { grain: string; dimensions: string[] }[] = [
        { grain: 'TOTAL', dimensions: ['date'] },
        { grain: 'QUERY', dimensions: ['date', 'query'] },
        { grain: 'PAGE', dimensions: ['date', 'page'] },
        { grain: 'QUERY_PAGE', dimensions: ['date', 'query', 'page'] },
        { grain: 'COUNTRY', dimensions: ['date', 'country'] },
        { grain: 'DEVICE', dimensions: ['date', 'device'] },
      ];

      for (const { grain, dimensions } of grains) {
        try {
          rowsWritten += await this.fetchGrain(api, { projectId, propertyId, grain, dimensions, start, end });
        } catch (error: any) {
          this.logger.warn(`[GSC ${projectId}] ${grain} failed: ${error.message}`);
          failures.push(grain);
          await this.handleApiError(projectId, error);
        }
      }

      const status = failures.length === 0 ? 'SUCCEEDED' : failures.length === grains.length ? 'FAILED' : 'PARTIAL';
      await this.prisma.dataSyncJob.update({
        where: { id: job.id },
        data: {
          status,
          rowsWritten,
          finishedAt: new Date(),
          errorMessage: failures.length ? `Could not fetch: ${failures.join(', ')}.` : null,
        },
      });

      if (status !== 'FAILED') {
        await this.oauth.clearError?.(projectId, 'search_console');
        await this.prisma.integration.update({
          where: { projectId_provider: { projectId, provider: 'search_console' } },
          data: { lastSyncedAt: new Date() },
        });
      }

      return { status, rowsWritten, start, end, failedGrains: failures };
    } catch (error: any) {
      await this.prisma.dataSyncJob.update({
        where: { id: job.id },
        data: { status: 'FAILED', finishedAt: new Date(), errorMessage: error.message?.slice(0, 500) },
      });
      throw error;
    }
  }

  private async windowFor(
    projectId: string,
    propertyId: string,
    options: { days?: number; full?: boolean },
  ): Promise<{ start: Date; end: Date }> {
    const ptDateStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(new Date());
    const end = new Date(`${ptDateStr}T00:00:00.000Z`);

    const requested = Math.min(options.days ?? 90, SearchConsoleService.MAX_HISTORY_DAYS);
    const fullStart = new Date(end);
    fullStart.setUTCDate(fullStart.getUTCDate() - requested);

    if (!options.full) {
      const [newest, oldest] = await Promise.all([
        this.prisma.gscDailyMetric.findFirst({
          where: { projectId, propertyId, grain: 'TOTAL' },
          orderBy: { date: 'desc' },
          select: { date: true },
        }),
        this.prisma.gscDailyMetric.findFirst({
          where: { projectId, propertyId, grain: 'TOTAL' },
          orderBy: { date: 'asc' },
          select: { date: true },
        }),
      ]);
      const backfillCutoff = new Date(fullStart);
      backfillCutoff.setUTCDate(backfillCutoff.getUTCDate() + 5);
      // Only perform a narrow incremental pull when 90-day history is already present;
      // if an earlier sync truncated history to 28 days, backfill the full window once.
      if (newest && oldest && oldest.date <= backfillCutoff) {
        const start = new Date(newest.date);
        start.setUTCDate(start.getUTCDate() - SearchConsoleService.RESTATEMENT_WINDOW_DAYS);
        if (start < end) return { start, end };
      }
    }

    return { start: fullStart, end };
  }

  private async fetchGrain(
    api: any,
    input: { projectId: string; propertyId: string; grain: string; dimensions: string[]; start: Date; end: Date },
  ): Promise<number> {
    const { projectId, propertyId, grain, dimensions, start, end } = input;

    let startRow = 0;
    const allRows: any[] = [];

    for (;;) {
      const { data } = await api.searchanalytics.query({
        siteUrl: propertyId,
        requestBody: {
          startDate: iso(start),
          endDate: iso(end),
          dimensions,
          rowLimit: SearchConsoleService.ROW_LIMIT,
          startRow,
          dataState: 'all',
        },
      });

      const rows = data.rows ?? [];
      if (rows.length === 0) break;

      allRows.push(...rows);
      if (rows.length < SearchConsoleService.ROW_LIMIT) break;
      startRow += rows.length;
      await new Promise((res) => setTimeout(res, 250));
    }

    const records = this.mapRows(projectId, propertyId, grain, dimensions, allRows);

    // Search Console omits dates with 0 impressions. Zero-filling TOTAL up to the
    // settled GSC boundary (PT today - 2 days, or the latest returned fresh day)
    // ensures 28d/90d charts never stay frozen on months-old dates when recent
    // days had 0 impressions.
    if (grain === 'TOTAL') {
      const settledEnd = new Date(end);
      settledEnd.setUTCDate(settledEnd.getUTCDate() - 2);
      let fillThrough = settledEnd < start ? start : settledEnd;
      for (const rec of records) {
        if (rec.date > fillThrough && rec.date <= end) fillThrough = rec.date;
      }
      const presentDates = new Set(records.map((r) => iso(r.date)));
      for (let cursor = new Date(start); cursor <= fillThrough; cursor.setUTCDate(cursor.getUTCDate() + 1)) {
        const key = iso(cursor);
        if (!presentDates.has(key)) {
          records.push({
            projectId,
            propertyId,
            date: new Date(`${key}T00:00:00.000Z`),
            grain: 'TOTAL',
            query: '',
            page: '',
            country: '',
            device: '',
            clicks: 0,
            impressions: 0,
            ctr: 0,
            position: 0,
          });
        }
      }
    }

    await this.replaceGrainAtomically(projectId, propertyId, grain, start, end, records);
    return records.length;
  }

  private mapRows(
    projectId: string,
    propertyId: string,
    grain: string,
    dimensions: string[],
    rows: any[],
  ) {
    return rows.map((row) => {
      const keys: Record<string, string> = {};
      dimensions.forEach((dimension, index) => {
        keys[dimension] = row.keys?.[index] ?? '';
      });
      return {
        projectId,
        propertyId,
        date: new Date(`${keys.date}T00:00:00.000Z`),
        grain,
        query: keys.query ?? '',
        page: keys.page ?? '',
        country: keys.country ?? '',
        device: keys.device ?? '',
        clicks: Math.round(row.clicks ?? 0),
        impressions: Math.round(row.impressions ?? 0),
        ctr: row.ctr ?? 0,
        position: row.position ?? 0,
      };
    });
  }

  private async replaceGrainAtomically(
    projectId: string,
    propertyId: string,
    grain: string,
    start: Date,
    end: Date,
    records: any[],
  ) {
    const CHUNK = 1000;
    const ops: any[] = [];
    if (grain === 'TOTAL') {
      ops.push(this.prisma.gscDailyMetric.deleteMany({ where: { projectId, propertyId: { not: propertyId } } }));
    }
    ops.push(
      this.prisma.gscDailyMetric.deleteMany({
        where: { projectId, propertyId, grain, date: { gte: start, lte: end } },
      }),
    );
    for (let i = 0; i < records.length; i += CHUNK) {
      ops.push(
        this.prisma.gscDailyMetric.createMany({
          data: records.slice(i, i + CHUNK),
          skipDuplicates: true,
        }),
      );
    }
    if (typeof this.prisma.$transaction === 'function') {
      await this.prisma.$transaction(ops);
    } else {
      await Promise.all(ops);
    }
  }

  /**
   * Turns a Google error into a connection state the customer can act on.
   *
   * A 401 or 403 on a token means the grant is gone — that is a reconnect, not
   * a retry, and saying so is the difference between a customer fixing it and
   * watching an integration silently stop.
   */
  /**
   * Turns a Google error into a connection state the customer can act on.
   *
   * Not every 403 is a revoked grant, and treating them alike is how someone
   * ends up reconnecting forever. Google returns 403 both when a token is no
   * longer valid and when the Search Console API is simply not enabled on the
   * Cloud project — the second is the operator's job and no amount of
   * reconnecting will fix it, so marking it NEEDS_REAUTH sends the customer
   * round a loop that cannot terminate. The two are told apart by the message,
   * which names the API and the word "disabled" in the second case.
   */
  private async handleApiError(projectId: string, error: any) {
    const status = error?.response?.status ?? error?.code;
    if (status !== 401 && status !== 403) return;

    const message: string = error?.response?.data?.error?.message ?? error?.message ?? '';
    const reasonCode: string = error?.response?.data?.error?.errors?.[0]?.reason ?? error?.response?.data?.error?.status ?? '';
    if (/rateLimitExceeded|userRateLimitExceeded|quotaExceeded|RESOURCE_EXHAUSTED/i.test(`${message} ${reasonCode}`)) {
      this.logger.warn(`[GSC ${projectId}] Temporary Google quota/rate limit encountered; preserving connection.`);
      return;
    }
    if (/has not been used in project|is disabled|SERVICE_DISABLED|accessNotConfigured/i.test(message)) {
      this.logger.error(
        `[GSC ${projectId}] The Search Console API is not enabled on this deployment's Google Cloud project. ` +
          'This is a configuration problem, not an expired authorization.',
      );
      return;
    }

    await this.oauth.markNeedsReauth(projectId, 'search_console', `Google returned ${status} for Search Console.`);
  }
}

function iso(date: Date): string {
  return date.toISOString().slice(0, 10);
}
