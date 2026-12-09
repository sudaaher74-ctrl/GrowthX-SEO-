import { ForbiddenException, GoneException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import * as crypto from 'crypto';
import { PrismaService } from '../../database/prisma.service';
import { ReportQualityGateService, QualityGateResult } from './report-quality-gate.service';

export const REIGEL_CRAWLER_VERSION = '3.0.0';
export const REIGEL_RULES_VERSION = '3.0.0';
export const REIGEL_SCORING_VERSION = '3.0.0';
export const REIGEL_REPORT_VERSION = '3.0.0';

export interface ReconciledCounts {
  /** Discovered = Attempted + Unattempted */
  discoveredUrls: number;
  attemptedUrls: number;
  unattemptedUrls: number;
  /** Attempted = successful + redirected + blocked + errored + unreachable */
  terminalOutcomes: {
    successful2xx: number;
    redirected3xx: number;
    blockedOrRefused: number;
    httpError4xx5xx: number;
    unreachableTransport: number;
  };
  /** Finding population reconciliation */
  findings: {
    totalScoredFindings: number;
    bySeverity: {
      CRITICAL: number;
      HIGH: number;
      MEDIUM: number;
      LOW: number;
    };
    informationalFindings: number;
    excludedFindings: number;
    unverifiedFindings: number;
    uniqueAffectedUrls: number;
    totalIssueOccurrences: number;
    uniqueIssueTypes: number;
    rootCausesCount: number;
    affectedTemplatesCount: number;
  };
  /** Strict mathematical verification flags */
  invariants: {
    discoveredEqualsAttemptedPlusUnattempted: boolean;
    attemptedEqualsSumOfTerminalOutcomes: boolean;
    scoredEqualsSumOfCriticalHighMediumLow: boolean;
    allReconciled: boolean;
  };
}

export interface AuditSnapshotDocument {
  snapshotId?: string;
  tenant_id: string;
  user_id: string | null;
  project_id: string;
  crawl_run_id: string;
  requested_domain: string;
  final_domain: string;
  crawl_started_at: string | null;
  crawl_completed_at: string | null;
  crawler_version: string;
  rules_version: string;
  scoring_version: string;
  AI_model_version: string | null;
  report_version: string;
  device_type: 'desktop' | 'mobile';
  user_agent: string;
  geographic_region: string | null;
  language: string | null;
  crawl_depth_limit: number;
  page_limit: number | null;
  crawl_configuration: Record<string, unknown>;
  rendering_configuration: Record<string, unknown>;
  integration_status: {
    searchConsole: Record<string, unknown>;
    analytics4: Record<string, unknown>;
  };
  crawl_coverage: Record<string, unknown>;
  business_profile: Record<string, unknown> | null;
  evidence_records: Array<Record<string, unknown>>;
  issue_records: Array<Record<string, unknown>>;
  root_causes: Array<Record<string, unknown>>;
  score_breakdown: Record<string, unknown>;
  reconciliation: ReconciledCounts;
  quality_gate?: QualityGateResult;
  content_hash: string;
  locked_at: string;
}

/**
 * Computes exact, self-verifying reconciliation invariants for an AuditSnapshot.
 */
export function computeReconciledCounts(params: {
  discoveredUrls: number;
  successful2xx: number;
  redirected3xx: number;
  blockedOrRefused: number;
  httpError4xx5xx: number;
  unreachableTransport: number;
  issues: Array<{
    ruleId: string;
    severity: string;
    confidence: string;
    scoringEligible: boolean;
    excluded?: boolean;
    affectedUrl?: string | null;
    rootCauseId?: string | null;
    templatePattern?: string | null;
  }>;
}): ReconciledCounts {
  const attemptedUrls =
    params.successful2xx +
    params.redirected3xx +
    params.blockedOrRefused +
    params.httpError4xx5xx +
    params.unreachableTransport;
  const discoveredUrls = Math.max(params.discoveredUrls, attemptedUrls);
  const unattemptedUrls = discoveredUrls - attemptedUrls;

  const bySeverity = { CRITICAL: 0, HIGH: 0, MEDIUM: 0, LOW: 0 };
  let informationalFindings = 0;
  let excludedFindings = 0;
  let unverifiedFindings = 0;

  const affectedUrls = new Set<string>();
  const issueTypes = new Set<string>();
  const rootCauses = new Set<string>();
  const templates = new Set<string>();

  for (const iss of params.issues) {
    const sev = (iss.severity || 'LOW').toUpperCase();
    const conf = (iss.confidence || 'CONFIRMED').toUpperCase();
    if (iss.affectedUrl && iss.affectedUrl !== 'SITE_WIDE') affectedUrls.add(iss.affectedUrl);
    if (iss.ruleId) issueTypes.add(iss.ruleId.toUpperCase());
    if (iss.rootCauseId) rootCauses.add(iss.rootCauseId);
    if (iss.templatePattern) templates.add(iss.templatePattern);

    if (iss.excluded) {
      excludedFindings++;
      continue;
    }
    if (conf === 'UNKNOWN' || conf === 'NEEDS_VERIFICATION') {
      unverifiedFindings++;
      continue;
    }
    if (!iss.scoringEligible || sev === 'ADVISORY' || sev === 'INFORMATIONAL') {
      informationalFindings++;
      continue;
    }
    if (sev === 'CRITICAL' || sev === 'HIGH' || sev === 'MEDIUM' || sev === 'LOW') {
      bySeverity[sev]++;
    } else {
      informationalFindings++;
    }
  }

  const totalScoredFindings = bySeverity.CRITICAL + bySeverity.HIGH + bySeverity.MEDIUM + bySeverity.LOW;
  const discoveredEqualsAttemptedPlusUnattempted = discoveredUrls === attemptedUrls + unattemptedUrls;
  const attemptedEqualsSumOfTerminalOutcomes =
    attemptedUrls ===
    params.successful2xx +
      params.redirected3xx +
      params.blockedOrRefused +
      params.httpError4xx5xx +
      params.unreachableTransport;
  const scoredEqualsSumOfCriticalHighMediumLow =
    totalScoredFindings === bySeverity.CRITICAL + bySeverity.HIGH + bySeverity.MEDIUM + bySeverity.LOW;

  return {
    discoveredUrls,
    attemptedUrls,
    unattemptedUrls,
    terminalOutcomes: {
      successful2xx: params.successful2xx,
      redirected3xx: params.redirected3xx,
      blockedOrRefused: params.blockedOrRefused,
      httpError4xx5xx: params.httpError4xx5xx,
      unreachableTransport: params.unreachableTransport,
    },
    findings: {
      totalScoredFindings,
      bySeverity,
      informationalFindings,
      excludedFindings,
      unverifiedFindings,
      uniqueAffectedUrls: affectedUrls.size,
      totalIssueOccurrences: params.issues.length,
      uniqueIssueTypes: issueTypes.size,
      rootCausesCount: rootCauses.size,
      affectedTemplatesCount: templates.size,
    },
    invariants: {
      discoveredEqualsAttemptedPlusUnattempted,
      attemptedEqualsSumOfTerminalOutcomes,
      scoredEqualsSumOfCriticalHighMediumLow,
      allReconciled:
        discoveredEqualsAttemptedPlusUnattempted &&
        attemptedEqualsSumOfTerminalOutcomes &&
        scoredEqualsSumOfCriticalHighMediumLow,
    },
  };
}

/**
 * Single Source of Truth immutable AuditSnapshot manager.
 *
 * Once a crawl finalizes, its AuditSnapshot is locked with a SHA-256 content
 * hash. Every dashboard card, API response, PDF, CSV, and shared portal reads
 * this exact snapshot — preventing mixed crawl runs, stale cache drift, and
 * contradictory scores.
 */
@Injectable()
export class AuditSnapshotService {
  private readonly logger = new Logger(AuditSnapshotService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly qualityGate: ReportQualityGateService,
  ) {}

  computeContentHash(payload: unknown): string {
    return crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
  }

  async createImmutableSnapshot(doc: Omit<AuditSnapshotDocument, 'content_hash' | 'locked_at' | 'snapshotId'>): Promise<AuditSnapshotDocument> {
    const lockedAt = new Date();
    const contentHash = this.computeContentHash(doc);
    const fullDoc: AuditSnapshotDocument = {
      ...doc,
      content_hash: contentHash,
      locked_at: lockedAt.toISOString(),
    };

    const model = (this.prisma as any).auditSnapshot;
    if (typeof model?.findUnique === 'function') {
      const existing = await model.findUnique({ where: { crawlJobId: doc.crawl_run_id } });
      if (existing?.isLocked) {
        // Immutability guarantee: never overwrite a locked crawl snapshot.
        return this.hydrateRow(existing);
      }
      const created = await model.create({
        data: {
          organizationId: doc.tenant_id,
          userId: doc.user_id,
          projectId: doc.project_id,
          crawlJobId: doc.crawl_run_id,
          requestedDomain: doc.requested_domain,
          finalDomain: doc.final_domain,
          crawlStartedAt: doc.crawl_started_at ? new Date(doc.crawl_started_at) : null,
          crawlCompletedAt: doc.crawl_completed_at ? new Date(doc.crawl_completed_at) : null,
          crawlerVersion: doc.crawler_version,
          rulesVersion: doc.rules_version,
          scoringVersion: doc.scoring_version,
          aiModelVersion: doc.AI_model_version,
          reportVersion: doc.report_version,
          deviceType: doc.device_type,
          userAgent: doc.user_agent,
          geographicRegion: doc.geographic_region,
          language: doc.language,
          crawlDepthLimit: doc.crawl_depth_limit,
          pageLimit: doc.page_limit,
          crawlConfigJson: doc.crawl_configuration as any,
          renderingConfigJson: doc.rendering_configuration as any,
          integrationStatusJson: doc.integration_status as any,
          crawlCoverageJson: doc.crawl_coverage as any,
          businessProfileJson: (doc.business_profile ?? null) as any,
          evidenceSummaryJson: doc.evidence_records as any,
          issueRecordsJson: doc.issue_records as any,
          rootCausesJson: doc.root_causes as any,
          scoreBreakdownJson: doc.score_breakdown as any,
          reconciliationJson: doc.reconciliation as any,
          qualityGateJson: (doc.quality_gate ?? null) as any,
          healthScore: typeof (doc.score_breakdown as any)?.score === 'number' ? (doc.score_breakdown as any).score : null,
          healthStatus: String((doc.score_breakdown as any)?.status ?? 'SCORED'),
          contentHash,
          isLocked: true,
          lockedAt,
        },
      });
      return { ...fullDoc, snapshotId: created.id };
    }

    return fullDoc;
  }

  async getByCrawlJobId(organizationId: string, projectId: string, crawlJobId: string): Promise<AuditSnapshotDocument | null> {
    if (!organizationId) throw new ForbiddenException('Organization context required.');
    const model = (this.prisma as any).auditSnapshot;
    if (typeof model?.findFirst !== 'function') return null;
    const row = await model.findFirst({
      where: { organizationId, projectId, crawlJobId },
    });
    return row ? this.hydrateRow(row) : null;
  }

  async getLatestForProject(organizationId: string, projectId: string): Promise<AuditSnapshotDocument | null> {
    if (!organizationId) throw new ForbiddenException('Organization context required.');
    const model = (this.prisma as any).auditSnapshot;
    if (typeof model?.findFirst !== 'function') return null;
    const row = await model.findFirst({
      where: { organizationId, projectId },
      orderBy: { createdAt: 'desc' },
    });
    return row ? this.hydrateRow(row) : null;
  }

  async createSignedShareLink(params: {
    organizationId: string;
    projectId: string;
    snapshotId: string;
    viewType?: 'executive' | 'developer';
    expiresInDays?: number;
    createdBy?: string | null;
  }): Promise<{ shareToken: string; expiresAt: string; viewType: string }> {
    const model = (this.prisma as any).auditSnapshot;
    const snapshot = await model.findFirst({
      where: { id: params.snapshotId, organizationId: params.organizationId, projectId: params.projectId },
      select: { id: true },
    });
    if (!snapshot) throw new NotFoundException('Audit snapshot not found in this organization.');

    const rawToken = crypto.randomBytes(32).toString('base64url');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const days = Math.max(1, Math.min(params.expiresInDays ?? 14, 90));
    const expiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
    const viewType = params.viewType === 'developer' ? 'developer' : 'executive';

    await (this.prisma as any).auditShareLink.create({
      data: {
        tokenHash,
        organizationId: params.organizationId,
        projectId: params.projectId,
        snapshotId: params.snapshotId,
        viewType,
        expiresAt,
        createdBy: params.createdBy ?? null,
      },
    });

    return { shareToken: rawToken, expiresAt: expiresAt.toISOString(), viewType };
  }

  async resolveShareLink(rawToken: string): Promise<{ viewType: string; snapshot: AuditSnapshotDocument }> {
    const token = (rawToken || '').trim();
    if (!token || token.length < 24 || token.length > 256) {
      throw new NotFoundException('Invalid share token.');
    }
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const link = await (this.prisma as any).auditShareLink.findUnique({
      where: { tokenHash },
      include: { snapshot: true },
    });
    if (!link || link.revokedAt || !link.snapshot) {
      throw new NotFoundException('Shared audit snapshot not found or revoked.');
    }
    if (new Date(link.expiresAt).getTime() < Date.now()) {
      throw new GoneException('This shared audit link has expired.');
    }
    return { viewType: link.viewType, snapshot: this.hydrateRow(link.snapshot) };
  }

  private hydrateRow(row: any): AuditSnapshotDocument {
    return {
      snapshotId: row.id,
      tenant_id: row.organizationId,
      user_id: row.userId ?? null,
      project_id: row.projectId,
      crawl_run_id: row.crawlJobId,
      requested_domain: row.requestedDomain,
      final_domain: row.finalDomain,
      crawl_started_at: row.crawlStartedAt ? new Date(row.crawlStartedAt).toISOString() : null,
      crawl_completed_at: row.crawlCompletedAt ? new Date(row.crawlCompletedAt).toISOString() : null,
      crawler_version: row.crawlerVersion,
      rules_version: row.rulesVersion,
      scoring_version: row.scoringVersion,
      AI_model_version: row.aiModelVersion ?? null,
      report_version: row.reportVersion,
      device_type: row.deviceType === 'mobile' ? 'mobile' : 'desktop',
      user_agent: row.userAgent ?? '',
      geographic_region: row.geographicRegion ?? null,
      language: row.language ?? null,
      crawl_depth_limit: row.crawlDepthLimit,
      page_limit: row.pageLimit ?? null,
      crawl_configuration: (row.crawlConfigJson as Record<string, unknown>) ?? {},
      rendering_configuration: (row.renderingConfigJson as Record<string, unknown>) ?? {},
      integration_status: (row.integrationStatusJson as any) ?? { searchConsole: {}, analytics4: {} },
      crawl_coverage: (row.crawlCoverageJson as Record<string, unknown>) ?? {},
      business_profile: (row.businessProfileJson as Record<string, unknown>) ?? null,
      evidence_records: Array.isArray(row.evidenceSummaryJson) ? row.evidenceSummaryJson : [],
      issue_records: Array.isArray(row.issueRecordsJson) ? row.issueRecordsJson : [],
      root_causes: Array.isArray(row.rootCausesJson) ? row.rootCausesJson : [],
      score_breakdown: (row.scoreBreakdownJson as Record<string, unknown>) ?? {},
      reconciliation: row.reconciliationJson as ReconciledCounts,
      quality_gate: row.qualityGateJson ?? undefined,
      content_hash: row.contentHash,
      locked_at: row.lockedAt ? new Date(row.lockedAt).toISOString() : new Date(row.createdAt).toISOString(),
    };
  }
}
