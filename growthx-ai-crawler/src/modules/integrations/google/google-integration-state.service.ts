import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../database/prisma.service';
import { registrableDomain } from '../../crawler/url/registrable-domain';

/**
 * 10 independent, non-contradictory integration states for GSC and GA4.
 */
export type GoogleIntegrationState =
  | 'NOT_CONNECTED'
  | 'CONNECTED'
  | 'AUTHORIZED'
  | 'SYNCING'
  | 'DATA_AVAILABLE'
  | 'NO_DATA_AVAILABLE'
  | 'PERMISSION_DENIED'
  | 'EXPIRED'
  | 'FAILED'
  | 'STALE';

export interface ProviderIntegrationReport {
  provider: 'search_console' | 'analytics';
  state: GoogleIntegrationState;
  propertyId: string | null;
  propertyName: string | null;
  verifiedDomainMatch: boolean | null;
  expectedDomain: string | null;
  lastSyncedAt: string | null;
  dataPeriodStart: string | null;
  dataPeriodEnd: string | null;
  rowCount: number;
  nonZeroMetricCount: number;
  statusMessage: string;
  /** True only when DATA_AVAILABLE and domain matches project. */
  usableForReporting: boolean;
}

export interface ProjectGoogleIntegrationSnapshot {
  projectId: string;
  expectedDomain: string | null;
  searchConsole: ProviderIntegrationReport;
  analytics: ProviderIntegrationReport;
  /** Explicit honesty statement for reports & AI prompts. */
  reportingConstraints: string[];
}

const STALE_THRESHOLD_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Verifies whether a selected GSC property (`sc-domain:example.com`,
 * `https://www.example.com/`) or GA4 property name corresponds to the project's
 * expected website domain.
 */
export function doesGooglePropertyMatchDomain(
  provider: 'search_console' | 'analytics',
  propertyId: string | null | undefined,
  propertyName: string | null | undefined,
  expectedDomain: string | null | undefined,
): boolean | null {
  if (!expectedDomain) return null;
  const expectedReg = registrableDomain(expectedDomain.replace(/^https?:\/\//i, '').replace(/\/.*$/, ''));
  if (!expectedReg) return null;

  if (provider === 'search_console') {
    const raw = (propertyId || propertyName || '').trim();
    if (!raw) return null;
    if (raw.toLowerCase().startsWith('sc-domain:')) {
      const propDomain = raw.slice('sc-domain:'.length).trim();
      return registrableDomain(propDomain) === expectedReg;
    }
    try {
      const host = new URL(raw).hostname;
      return registrableDomain(host) === expectedReg;
    } catch {
      return registrableDomain(raw) === expectedReg;
    }
  }

  // GA4 property IDs are numeric (`properties/123456`); check propertyName when it contains a domain
  const name = (propertyName || '').toLowerCase();
  const domainMatch = name.match(/(?:[a-z0-9-]+\.)+[a-z]{2,}/);
  if (domainMatch) {
    return registrableDomain(domainMatch[0]) === expectedReg;
  }
  return null;
}

@Injectable()
export class GoogleIntegrationStateService {
  constructor(private readonly prisma: PrismaService) {}

  async getProjectSnapshot(projectId: string): Promise<ProjectGoogleIntegrationSnapshot> {
    const [website, integrations, activeSyncs] = await Promise.all([
      this.prisma.website?.findFirst?.({
        where: { projectId },
        orderBy: { createdAt: 'asc' },
        select: { domain: true },
      }) ?? Promise.resolve(null),
      this.prisma.integration?.findMany?.({
        where: { projectId, provider: { in: ['search_console', 'analytics'] } },
      }) ?? Promise.resolve([]),
      this.prisma.dataSyncJob?.findMany?.({
        where: { projectId, provider: { in: ['search_console', 'analytics'] }, status: 'RUNNING' },
        select: { provider: true },
      }) ?? Promise.resolve([]),
    ]);

    const expectedDomain = website?.domain ?? null;
    const byProvider = new Map<string, any>((integrations || []).map((i: any) => [i.provider, i]));
    const syncingSet = new Set((activeSyncs || []).map((s: any) => s.provider));

    const searchConsole = await this.evaluateProvider(
      projectId,
      'search_console',
      byProvider.get('search_console'),
      syncingSet.has('search_console'),
      expectedDomain,
    );
    const analytics = await this.evaluateProvider(
      projectId,
      'analytics',
      byProvider.get('analytics'),
      syncingSet.has('analytics'),
      expectedDomain,
    );

    const reportingConstraints: string[] = [];
    if (searchConsole.state === 'NOT_CONNECTED') {
      reportingConstraints.push(
        'Google Search Console is NOT connected — never claim the website is invisible or unindexed on Google.',
      );
    } else if (searchConsole.state === 'NO_DATA_AVAILABLE') {
      reportingConstraints.push(
        'Google Search Console is connected, but no verified performance rows were returned for this period — distinguish missing data from disconnected status and never invent metrics.',
      );
    }
    if (searchConsole.verifiedDomainMatch === false) {
      reportingConstraints.push(
        `Connected Search Console property (${searchConsole.propertyId}) does not match project domain (${expectedDomain}) — withhold search metrics until property is corrected.`,
      );
    }
    if (analytics.state === 'DATA_AVAILABLE' && searchConsole.state !== 'DATA_AVAILABLE') {
      reportingConstraints.push(
        'GA4 analytics data reflects site traffic only and must NEVER be used as proof of Google Search indexing.',
      );
    }

    return {
      projectId,
      expectedDomain,
      searchConsole,
      analytics,
      reportingConstraints,
    };
  }

  private async evaluateProvider(
    projectId: string,
    provider: 'search_console' | 'analytics',
    row: any | undefined,
    isSyncing: boolean,
    expectedDomain: string | null,
  ): Promise<ProviderIntegrationReport> {
    if (!row) {
      return {
        provider,
        state: 'NOT_CONNECTED',
        propertyId: null,
        propertyName: null,
        verifiedDomainMatch: null,
        expectedDomain,
        lastSyncedAt: null,
        dataPeriodStart: null,
        dataPeriodEnd: null,
        rowCount: 0,
        nonZeroMetricCount: 0,
        statusMessage: `${provider === 'search_console' ? 'Google Search Console' : 'Google Analytics 4'} is not connected.`,
        usableForReporting: false,
      };
    }

    const domainMatch =
      typeof row.verifiedDomainMatch === 'boolean'
        ? row.verifiedDomainMatch
        : doesGooglePropertyMatchDomain(provider, row.selectedResourceId, row.selectedResourceName, expectedDomain);

    const rawStatus = String(row.status || '').toUpperCase();
    const rawMsg = String(row.statusMessage || '');
    const lastSyncedAt = row.lastSyncedAt ? new Date(row.lastSyncedAt) : null;

    if (rawStatus === 'NEEDS_REAUTH' || /expired|revoked|invalid_grant/i.test(rawMsg)) {
      return {
        provider,
        state: 'EXPIRED',
        propertyId: row.selectedResourceId ?? null,
        propertyName: row.selectedResourceName ?? null,
        verifiedDomainMatch: domainMatch,
        expectedDomain,
        lastSyncedAt: lastSyncedAt?.toISOString() ?? null,
        dataPeriodStart: null,
        dataPeriodEnd: null,
        rowCount: 0,
        nonZeroMetricCount: 0,
        statusMessage: row.statusMessage || 'OAuth authorization expired or revoked. Reconnect required.',
        usableForReporting: false,
      };
    }

    if (rawStatus === 'ERROR' && /permission|forbidden|403|insufficient|unverified/i.test(rawMsg)) {
      return {
        provider,
        state: 'PERMISSION_DENIED',
        propertyId: row.selectedResourceId ?? null,
        propertyName: row.selectedResourceName ?? null,
        verifiedDomainMatch: domainMatch,
        expectedDomain,
        lastSyncedAt: lastSyncedAt?.toISOString() ?? null,
        dataPeriodStart: null,
        dataPeriodEnd: null,
        rowCount: 0,
        nonZeroMetricCount: 0,
        statusMessage: row.statusMessage || 'Google API returned permission denied for this property.',
        usableForReporting: false,
      };
    }

    if (rawStatus === 'ERROR') {
      return {
        provider,
        state: 'FAILED',
        propertyId: row.selectedResourceId ?? null,
        propertyName: row.selectedResourceName ?? null,
        verifiedDomainMatch: domainMatch,
        expectedDomain,
        lastSyncedAt: lastSyncedAt?.toISOString() ?? null,
        dataPeriodStart: null,
        dataPeriodEnd: null,
        rowCount: 0,
        nonZeroMetricCount: 0,
        statusMessage: row.statusMessage || 'Latest data synchronization failed.',
        usableForReporting: false,
      };
    }

    if (!row.selectedResourceId || rawStatus === 'NEEDS_SELECTION') {
      return {
        provider,
        state: 'AUTHORIZED',
        propertyId: null,
        propertyName: null,
        verifiedDomainMatch: null,
        expectedDomain,
        lastSyncedAt: null,
        dataPeriodStart: null,
        dataPeriodEnd: null,
        rowCount: 0,
        nonZeroMetricCount: 0,
        statusMessage: 'Google account authorized, awaiting property selection.',
        usableForReporting: false,
      };
    }

    if (isSyncing) {
      return {
        provider,
        state: 'SYNCING',
        propertyId: row.selectedResourceId,
        propertyName: row.selectedResourceName ?? null,
        verifiedDomainMatch: domainMatch,
        expectedDomain,
        lastSyncedAt: lastSyncedAt?.toISOString() ?? null,
        dataPeriodStart: null,
        dataPeriodEnd: null,
        rowCount: 0,
        nonZeroMetricCount: 0,
        statusMessage: 'Synchronization currently in progress.',
        usableForReporting: false,
      };
    }

    // Query actual stored metrics (distinguishing zero-filled rows from real data!)
    const metricsInfo = await this.inspectStoredMetrics(projectId, provider, row.selectedResourceId);

    if (!lastSyncedAt && metricsInfo.rowCount === 0) {
      return {
        provider,
        state: 'CONNECTED',
        propertyId: row.selectedResourceId,
        propertyName: row.selectedResourceName ?? null,
        verifiedDomainMatch: domainMatch,
        expectedDomain,
        lastSyncedAt: null,
        dataPeriodStart: null,
        dataPeriodEnd: null,
        rowCount: 0,
        nonZeroMetricCount: 0,
        statusMessage: 'Property connected; initial sync has not completed yet.',
        usableForReporting: false,
      };
    }

    if (metricsInfo.rowCount === 0 || metricsInfo.nonZeroMetricCount === 0) {
      return {
        provider,
        state: 'NO_DATA_AVAILABLE',
        propertyId: row.selectedResourceId,
        propertyName: row.selectedResourceName ?? null,
        verifiedDomainMatch: domainMatch,
        expectedDomain,
        lastSyncedAt: lastSyncedAt?.toISOString() ?? null,
        dataPeriodStart: metricsInfo.start,
        dataPeriodEnd: metricsInfo.end,
        rowCount: metricsInfo.rowCount,
        nonZeroMetricCount: 0,
        statusMessage:
          'Connected and synced, but no non-zero metrics were returned by Google for the selected property and date range.',
        usableForReporting: false,
      };
    }

    const isStale = lastSyncedAt ? Date.now() - lastSyncedAt.getTime() > STALE_THRESHOLD_MS : false;
    const state: GoogleIntegrationState = isStale ? 'STALE' : 'DATA_AVAILABLE';

    return {
      provider,
      state,
      propertyId: row.selectedResourceId,
      propertyName: row.selectedResourceName ?? null,
      verifiedDomainMatch: domainMatch,
      expectedDomain,
      lastSyncedAt: lastSyncedAt?.toISOString() ?? null,
      dataPeriodStart: metricsInfo.start,
      dataPeriodEnd: metricsInfo.end,
      rowCount: metricsInfo.rowCount,
      nonZeroMetricCount: metricsInfo.nonZeroMetricCount,
      statusMessage:
        domainMatch === false
          ? `Connected property (${row.selectedResourceId}) does not match project domain (${expectedDomain}).`
          : isStale
            ? `Data available from ${metricsInfo.start} to ${metricsInfo.end}, but last sync is older than 7 days.`
            : `Verified data available from ${metricsInfo.start} to ${metricsInfo.end}.`,
      usableForReporting: state === 'DATA_AVAILABLE' && domainMatch !== false,
    };
  }

  private async inspectStoredMetrics(
    projectId: string,
    provider: 'search_console' | 'analytics',
    propertyId: string,
  ): Promise<{ rowCount: number; nonZeroMetricCount: number; start: string | null; end: string | null }> {
    try {
      if (provider === 'search_console' && this.prisma.gscDailyMetric?.findMany) {
        const rows = await this.prisma.gscDailyMetric.findMany({
          where: { projectId, propertyId },
          select: { date: true, clicks: true, impressions: true },
          orderBy: { date: 'asc' },
          take: 5000,
        });
        const nonZero = rows.filter((r: any) => Number(r.clicks || 0) > 0 || Number(r.impressions || 0) > 0).length;
        return {
          rowCount: rows.length,
          nonZeroMetricCount: nonZero,
          start: rows[0]?.date ? new Date(rows[0].date).toISOString().slice(0, 10) : null,
          end: rows[rows.length - 1]?.date ? new Date(rows[rows.length - 1].date).toISOString().slice(0, 10) : null,
        };
      }
      if (provider === 'analytics' && this.prisma.ga4DailyMetric?.findMany) {
        const rows = await this.prisma.ga4DailyMetric.findMany({
          where: { projectId, propertyId },
          select: { date: true, sessions: true, users: true },
          orderBy: { date: 'asc' },
          take: 5000,
        });
        const nonZero = rows.filter(
          (r: any) => Number(r.sessions || 0) > 0 || Number(r.users || 0) > 0,
        ).length;
        return {
          rowCount: rows.length,
          nonZeroMetricCount: nonZero,
          start: rows[0]?.date ? new Date(rows[0].date).toISOString().slice(0, 10) : null,
          end: rows[rows.length - 1]?.date ? new Date(rows[rows.length - 1].date).toISOString().slice(0, 10) : null,
        };
      }
    } catch {
      // Return empty metrics on read failure rather than fabricating data
    }
    return { rowCount: 0, nonZeroMetricCount: 0, start: null, end: null };
  }
}
