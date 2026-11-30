import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../../../database/prisma.service';
import { scheduledJobsEnabled } from '../../scheduler/scheduler.module';
import { SearchConsoleService } from './search-console.service';
import { AnalyticsService } from './analytics.service';

/**
 * Keeps connected Google sources — Search Console and Analytics —
 * up to date on a daily basis, off the request path.
 *
 * Runs at 04:00 UTC daily AND runs a lightweight hourly + startup staleness
 * catch-up so deployments that were rebooting, deploying, or asleep during
 * the 04:00 UTC window still sync automatically every day instead of getting
 * stuck on old chart dates.
 */
@Injectable()
export class GoogleSyncScheduler implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(GoogleSyncScheduler.name);

  /** Connections older than this are eligible for catch-up sync. */
  static readonly STALE_SYNC_AGE_MS = 18 * 60 * 60 * 1000;
  /** Minimum gap before retrying a connection whose nextSyncAt has passed. */
  static readonly RECENT_SYNC_GUARD_MS = 6 * 60 * 60 * 1000;
  /** Per-connection cooldown after a transient error during catch-up runs. */
  static readonly FAILURE_COOLDOWN_MS = 2 * 60 * 60 * 1000;
  /** Delay before running the startup catch-up so boot traffic settles first. */
  private static readonly STARTUP_CATCHUP_DELAY_MS = 45_000;

  /**
   * Guards against a run starting while the previous one is still going.
   * A slow sync that outlives its interval would otherwise stack up, and two
   * runs writing the same window is wasted quota at best.
   */
  private running = false;
  private startupTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly failedAt = new Map<string, number>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly searchConsole: SearchConsoleService,
    private readonly analytics: AnalyticsService,
  ) {}

  onApplicationBootstrap(): void {
    if (!scheduledJobsEnabled() || process.env.NODE_ENV === 'test') return;
    this.startupTimer = setTimeout(() => {
      this.startupTimer = null;
      void this.syncStaleSources().catch((err: any) => {
        this.logger.warn(`Startup Google catch-up sync failed: ${err?.message ?? err}`);
      });
    }, GoogleSyncScheduler.STARTUP_CATCHUP_DELAY_MS);
    this.startupTimer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.startupTimer) {
      clearTimeout(this.startupTimer);
      this.startupTimer = null;
    }
  }

  /**
   * Early morning UTC, after Google has published the previous day for most
   * time zones and while traffic on this deployment is lowest.
   */
  @Cron('0 4 * * *')
  async syncConnectedSources(now: Date = new Date()) {
    if (this.running) {
      this.logger.warn('Google sync skipped: the previous run has not finished.');
      return;
    }
    this.running = true;

    try {
      const connections = await this.prisma.integration.findMany({
        where: {
          provider: { in: ['search_console', 'analytics'] },
          // Only connections that can actually be read. NEEDS_REAUTH and
          // NEEDS_SELECTION are states a person has to resolve; retrying them
          // on a timer burns quota and buries the real failures in the log.
          //
          // ERROR is excluded for the same reason.
          status: 'CONNECTED',
          selectedResourceId: { not: null },
        },
        select: { projectId: true, provider: true },
      });

      await this.runConnections(connections, now, 'scheduled daily');
    } finally {
      this.running = false;
    }
  }

  /**
   * Hourly catch-up for missed daily syncs (e.g. host rebooted or offline at
   * 04:00 UTC). Only touches connections that have never synced, are older than
   * 18 hours, or missed their `nextSyncAt` window.
   */
  @Cron('20 * * * *')
  async syncStaleSources(now: Date = new Date()) {
    if (this.running) {
      this.logger.debug('Google stale catch-up skipped: a sync run is already in progress.');
      return;
    }
    this.running = true;

    try {
      const staleBefore = new Date(now.getTime() - GoogleSyncScheduler.STALE_SYNC_AGE_MS);
      const recentGuard = new Date(now.getTime() - GoogleSyncScheduler.RECENT_SYNC_GUARD_MS);

      const connections = await this.prisma.integration.findMany({
        where: {
          provider: { in: ['search_console', 'analytics'] },
          status: 'CONNECTED',
          selectedResourceId: { not: null },
          OR: [
            { lastSyncedAt: null },
            { lastSyncedAt: { lt: staleBefore } },
            {
              AND: [
                { nextSyncAt: { lte: now } },
                { lastSyncedAt: { lt: recentGuard } },
              ],
            },
          ],
        },
        select: { projectId: true, provider: true },
      });

      const eligible = connections.filter(({ projectId, provider }) => {
        const key = `${projectId}:${provider}`;
        const lastFail = this.failedAt.get(key);
        return !lastFail || now.getTime() - lastFail >= GoogleSyncScheduler.FAILURE_COOLDOWN_MS;
      });

      await this.runConnections(eligible, now, 'catch-up');
    } finally {
      this.running = false;
    }
  }

  private async runConnections(
    connections: { projectId: string; provider: string }[],
    now: Date,
    reason: string,
  ): Promise<void> {
    if (connections.length === 0) return;
    this.logger.log(`Syncing ${connections.length} Google connection(s) (${reason}).`);

    // Sequential. Google's quota is per application as well as per property,
    // and running every customer's sync at once is the reliable way to
    // exhaust it and fail all of them instead of some.
    for (const { projectId, provider } of connections) {
      const key = `${projectId}:${provider}`;
      try {
        const summary =
          provider === 'analytics'
            ? describe(await this.analytics.sync(projectId))
            : describe(await this.searchConsole.sync(projectId));
        this.failedAt.delete(key);
        await this.prisma.integration.update({
          where: { projectId_provider: { projectId, provider } },
          data: { nextSyncAt: nextRun(now) },
        });
        this.logger.log(`[${provider} ${projectId}] ${summary}`);
      } catch (error: any) {
        this.failedAt.set(key, now.getTime());
        // One customer's failure, or one provider's, must not stop the rest.
        // The connector has already recorded why against that project, and
        // marked the connection as needing reauthorization if that is why.
        this.logger.error(`[${provider} ${projectId}] sync failed: ${error.message}`);
      }
    }
  }
}

function describe(result: { status: string; rowsWritten: number }): string {
  return `${result.status}, ${result.rowsWritten} rows.`;
}

/** Next occurrence of the daily 04:00 UTC schedule, for showing the customer when data refreshes. */
function nextRun(now: Date = new Date()): Date {
  const next = new Date(now);
  next.setUTCHours(4, 0, 0, 0);
  if (next.getTime() <= now.getTime()) {
    next.setUTCDate(next.getUTCDate() + 1);
  }
  return next;
}
