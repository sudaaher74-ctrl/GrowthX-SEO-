import { BadRequestException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { VerificationEngineService } from '../crawler/verification-engine.service';
import { normaliseUrl } from '../issues/fingerprint.util';

export type IssueWorkflowStatus =
  | 'OPEN'
  | 'IN_PROGRESS'
  | 'NEEDS_VERIFICATION'
  | 'INTENTIONALLY_ACCEPTED'
  | 'FIXED_AND_VERIFIED'
  | 'REGRESSED'
  | 'UNABLE_TO_VERIFY';

export const VALID_WORKFLOW_STATUSES: readonly IssueWorkflowStatus[] = [
  'OPEN',
  'IN_PROGRESS',
  'NEEDS_VERIFICATION',
  'INTENTIONALLY_ACCEPTED',
  'FIXED_AND_VERIFIED',
  'REGRESSED',
  'UNABLE_TO_VERIFY',
];

export interface HistoricalCrawlComparison {
  compatible: boolean;
  compatibilityWarnings: string[];
  baselineCrawlId: string;
  currentCrawlId: string;
  coverageChange: {
    baselineCrawled: number;
    currentCrawled: number;
    baselineDiscovered: number;
    currentDiscovered: number;
  };
  scoringVersionChanged: boolean;
  newlyDiscovered: Array<{ fingerprint: string; issueType: string; affectedUrl: string; severity: string }>;
  resolved: Array<{ fingerprint: string; issueType: string; affectedUrl: string; severity: string }>;
  persistent: Array<{ fingerprint: string; issueType: string; affectedUrl: string; severity: string }>;
  regressed: Array<{ fingerprint: string; issueType: string; affectedUrl: string; severity: string }>;
  unableToVerify: Array<{ fingerprint: string; issueType: string; affectedUrl: string; reason: string }>;
}

/**
 * Customer Fix-Verification, Issue Lifecycle & Historical Diff Service.
 *
 * Supports all 7 workflow states, assignment, threaded comments, intentional-behavior
 * acceptance, dispute tracking, targeted recrawl verification, before/after evidence
 * comparison, and compatible-settings historical crawl comparisons that NEVER mark
 * issues resolved simply because a URL was skipped.
 */
@Injectable()
export class IssueWorkflowService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly verificationEngine?: VerificationEngineService,
  ) {}

  async listWorkflows(organizationId: string, projectId: string) {
    return (this.prisma as any).issueWorkflow.findMany({
      where: { organizationId, projectId },
      include: { comments: { orderBy: { createdAt: 'asc' } } },
      orderBy: { updatedAt: 'desc' },
    });
  }

  async upsertWorkflowStatus(input: {
    organizationId: string;
    projectId: string;
    issueFingerprint: string;
    issueType: string;
    affectedUrl?: string | null;
    status: IssueWorkflowStatus;
    assigneeUserId?: string | null;
    intentionalReason?: string | null;
    disputeReason?: string | null;
    beforeEvidenceJson?: unknown;
    afterEvidenceJson?: unknown;
    verifiedAt?: Date | string;
    actorUserId?: string | null;
  }) {
    if (!VALID_WORKFLOW_STATUSES.includes(input.status)) {
      throw new BadRequestException(`Invalid workflow status "${input.status}".`);
    }

    const isIntentional = input.status === 'INTENTIONALLY_ACCEPTED';
    const isDisputed = Boolean(input.disputeReason && input.disputeReason.trim().length > 0);
    const verifiedAt = input.status === 'FIXED_AND_VERIFIED'
      ? input.verifiedAt ? new Date(input.verifiedAt) : new Date()
      : undefined;

    const workflow = await (this.prisma as any).issueWorkflow.upsert({
      where: {
        projectId_issueFingerprint: {
          projectId: input.projectId,
          issueFingerprint: input.issueFingerprint,
        },
      },
      update: {
        status: input.status,
        ...(input.assigneeUserId !== undefined ? { assigneeUserId: input.assigneeUserId } : {}),
        ...(isIntentional ? { isIntentional: true, intentionalReason: input.intentionalReason ?? null } : {}),
        ...(input.status === 'OPEN' || input.status === 'REGRESSED' ? { isIntentional: false } : {}),
        ...(isDisputed ? { isDisputed: true, disputeReason: input.disputeReason } : {}),
        ...(input.beforeEvidenceJson !== undefined ? { beforeEvidenceJson: input.beforeEvidenceJson } : {}),
        ...(input.afterEvidenceJson !== undefined ? { afterEvidenceJson: input.afterEvidenceJson } : {}),
        ...(verifiedAt ? { lastVerifiedAt: verifiedAt } : {}),
        ...(input.afterEvidenceJson !== undefined ? { lastVerificationJson: input.afterEvidenceJson } : {}),
      },
      create: {
        organizationId: input.organizationId,
        projectId: input.projectId,
        issueFingerprint: input.issueFingerprint,
        issueType: input.issueType,
        affectedUrl: input.affectedUrl ?? null,
        status: input.status,
        assigneeUserId: input.assigneeUserId ?? null,
        isIntentional,
        intentionalReason: input.intentionalReason ?? null,
        isDisputed,
        disputeReason: input.disputeReason ?? null,
        beforeEvidenceJson: input.beforeEvidenceJson ?? null,
        afterEvidenceJson: input.afterEvidenceJson ?? null,
        lastVerificationJson: input.afterEvidenceJson ?? null,
        lastVerifiedAt: verifiedAt ?? null,
      },
      include: { comments: { orderBy: { createdAt: 'asc' } } },
    });

    // Record status transition comment when reason is supplied
    const note = input.intentionalReason || input.disputeReason;
    if (note && (this.prisma as any).issueComment?.create) {
      await (this.prisma as any).issueComment
        .create({
          data: {
            workflowId: workflow.id,
            organizationId: input.organizationId,
            authorUserId: input.actorUserId ?? null,
            body: `[${input.status}] ${note}`,
          },
        })
        .catch(() => {});
    }

    return workflow;
  }

  async addComment(input: {
    organizationId: string;
    projectId: string;
    issueFingerprint: string;
    issueType?: string;
    affectedUrl?: string | null;
    authorUserId?: string | null;
    body: string;
  }) {
    const trimmed = String(input.body || '').trim();
    if (!trimmed) throw new BadRequestException('Comment body is required.');

    let workflow = await (this.prisma as any).issueWorkflow.findUnique({
      where: {
        projectId_issueFingerprint: {
          projectId: input.projectId,
          issueFingerprint: input.issueFingerprint,
        },
      },
    });

    if (!workflow) {
      workflow = await (this.prisma as any).issueWorkflow.create({
        data: {
          organizationId: input.organizationId,
          projectId: input.projectId,
          issueFingerprint: input.issueFingerprint,
          issueType: input.issueType || 'GENERAL',
          affectedUrl: input.affectedUrl ?? null,
          status: 'OPEN',
        },
      });
    } else if (workflow.organizationId !== input.organizationId) {
      throw new NotFoundException('Issue workflow not found in this organization.');
    }

    return (this.prisma as any).issueComment.create({
      data: {
        workflowId: workflow.id,
        organizationId: input.organizationId,
        authorUserId: input.authorUserId ?? null,
        body: trimmed.slice(0, 4000),
      },
    });
  }

  /**
   * Triggers a targeted live recrawl verification for a specific issue and updates
   * its workflow state (`FIXED_AND_VERIFIED`, `REGRESSED`, `NEEDS_VERIFICATION`,
   * or `UNABLE_TO_VERIFY`) along with captured before/after evidence.
   */
  async verifyFixViaTargetedRecrawl(input: {
    organizationId: string;
    projectId: string;
    issueFingerprint: string;
    issueType: string;
    affectedUrl: string;
    beforeEvidence?: unknown;
  }) {
    if (!this.verificationEngine) {
      return this.upsertWorkflowStatus({
        organizationId: input.organizationId,
        projectId: input.projectId,
        issueFingerprint: input.issueFingerprint,
        issueType: input.issueType,
        affectedUrl: input.affectedUrl,
        status: 'UNABLE_TO_VERIFY',
        beforeEvidenceJson: input.beforeEvidence,
        afterEvidenceJson: { note: 'Targeted verification engine unavailable in current runtime.' },
      });
    }

    const result = await this.verificationEngine.runVerification(
      input.organizationId,
      input.projectId,
      { urls: input.affectedUrl ? [input.affectedUrl] : undefined },
    );
    const matching = (result?.items || []).find(
      (c) =>
        String(c.issueType || '').toUpperCase() === input.issueType.toUpperCase() &&
        (!input.affectedUrl || normaliseUrl(String(c.url || '')) === normaliseUrl(input.affectedUrl)),
    );

    const failedToObserveTarget = Boolean(matching && (matching.httpStatus === 0 || matching.httpStatus >= 400));
    const nextStatus: IssueWorkflowStatus = !matching || failedToObserveTarget
      ? 'UNABLE_TO_VERIFY'
      : matching.status === 'VERIFIED'
        ? 'FIXED_AND_VERIFIED'
        : matching.status === 'FAILED'
          ? 'REGRESSED'
          : 'NEEDS_VERIFICATION';

    return this.upsertWorkflowStatus({
      organizationId: input.organizationId,
      projectId: input.projectId,
      issueFingerprint: input.issueFingerprint,
      issueType: input.issueType,
      affectedUrl: input.affectedUrl,
      status: nextStatus,
      beforeEvidenceJson: input.beforeEvidence,
      afterEvidenceJson: {
        verifiedAt: result?.verifiedAt ?? new Date().toISOString(),
        certificateId: result?.certificateId ?? null,
        verificationMethod: result?.auditMethod ?? 'targeted live HTTP re-fetch',
        evidence: matching ?? null,
        note: !matching
          ? 'Target URL was not included in targeted verification response.'
          : failedToObserveTarget
            ? 'Target could not be evaluated because the live fetch did not return a usable page.'
            : 'Targeted check result captured.',
      },
      ...(nextStatus === 'FIXED_AND_VERIFIED' && result?.verifiedAt ? { verifiedAt: result.verifiedAt } : {}),
    });
  }

  /**
   * Compares two historical completed crawls with compatibility checks.
   * Never marks an issue resolved if its URL was skipped or failed to crawl in the latest run.
   */
  compareHistoricalCrawls(input: {
    baselineCrawl: {
      id: string;
      depthLimit?: number | null;
      pageLimit?: number | null;
      scoringVersion?: string | null;
      pagesCrawled: number;
      pagesDiscovered: number;
      issues: Array<{ fingerprint: string; issueType: string; affectedUrl: string; severity: string; status?: string }>;
    };
    currentCrawl: {
      id: string;
      depthLimit?: number | null;
      pageLimit?: number | null;
      scoringVersion?: string | null;
      pagesCrawled: number;
      pagesDiscovered: number;
      crawledUrls: string[];
      /** Checks with explicit passing evidence from the current run, keyed by issue type and URL. */
      evaluatedChecks?: Array<{ issueType: string; affectedUrl: string }>;
      issues: Array<{ fingerprint: string; issueType: string; affectedUrl: string; severity: string; status?: string }>;
    };
  }): HistoricalCrawlComparison {
    const warnings: string[] = [];
    if (input.baselineCrawl.depthLimit !== input.currentCrawl.depthLimit) {
      warnings.push(
        `Crawl depth limit changed (${input.baselineCrawl.depthLimit ?? 'default'} -> ${input.currentCrawl.depthLimit ?? 'default'}).`,
      );
    }
    if (input.baselineCrawl.pageLimit !== input.currentCrawl.pageLimit) {
      warnings.push(
        `Crawl page limit changed (${input.baselineCrawl.pageLimit ?? 'unlimited'} -> ${input.currentCrawl.pageLimit ?? 'unlimited'}).`,
      );
    }
    const scoringVersionChanged =
      Boolean(input.baselineCrawl.scoringVersion && input.currentCrawl.scoringVersion) &&
      input.baselineCrawl.scoringVersion !== input.currentCrawl.scoringVersion;
    if (scoringVersionChanged) {
      warnings.push(
        `Scoring methodology changed (${input.baselineCrawl.scoringVersion} -> ${input.currentCrawl.scoringVersion}); compare scores with caution.`,
      );
    }

    const currentCrawledSet = new Set(input.currentCrawl.crawledUrls.map(normaliseUrl));
    const evaluatedChecks = new Set(
      (input.currentCrawl.evaluatedChecks ?? []).map(
        (check) => `${check.issueType.toUpperCase()}::${normaliseUrl(check.affectedUrl)}`,
      ),
    );
    const baselineByFp = new Map(input.baselineCrawl.issues.map((i) => [i.fingerprint, i]));
    const currentByFp = new Map(input.currentCrawl.issues.map((i) => [i.fingerprint, i]));

    const newlyDiscovered: HistoricalCrawlComparison['newlyDiscovered'] = [];
    const persistent: HistoricalCrawlComparison['persistent'] = [];
    const regressed: HistoricalCrawlComparison['regressed'] = [];
    const resolved: HistoricalCrawlComparison['resolved'] = [];
    const unableToVerify: HistoricalCrawlComparison['unableToVerify'] = [];

    for (const [fp, cur] of currentByFp.entries()) {
      const prev = baselineByFp.get(fp);
      if (!prev) {
        newlyDiscovered.push({
          fingerprint: fp,
          issueType: cur.issueType,
          affectedUrl: cur.affectedUrl,
          severity: cur.severity,
        });
      } else if (prev.status === 'RESOLVED' || prev.status === 'FIXED_AND_VERIFIED') {
        regressed.push({
          fingerprint: fp,
          issueType: cur.issueType,
          affectedUrl: cur.affectedUrl,
          severity: cur.severity,
        });
      } else {
        persistent.push({
          fingerprint: fp,
          issueType: cur.issueType,
          affectedUrl: cur.affectedUrl,
          severity: cur.severity,
        });
      }
    }

    for (const [fp, prev] of baselineByFp.entries()) {
      if (currentByFp.has(fp)) continue;
      if (prev.status === 'RESOLVED' || prev.status === 'FIXED_AND_VERIFIED') continue;
      const isUrlPresent = !prev.affectedUrl || !/^https?:\/\//i.test(prev.affectedUrl) || currentCrawledSet.has(normaliseUrl(prev.affectedUrl));
      const checkPassed = Boolean(
        prev.affectedUrl &&
        evaluatedChecks.has(`${prev.issueType.toUpperCase()}::${normaliseUrl(prev.affectedUrl)}`),
      );
      if (warnings.length === 0 && isUrlPresent && checkPassed) {
        resolved.push({
          fingerprint: fp,
          issueType: prev.issueType,
          affectedUrl: prev.affectedUrl,
          severity: prev.severity,
        });
      } else {
        unableToVerify.push({
          fingerprint: fp,
          issueType: prev.issueType,
          affectedUrl: prev.affectedUrl,
          reason: warnings.length > 0
            ? 'Crawl settings or scoring version changed; compare this rule only after a compatible evaluation.'
            : isUrlPresent
            ? 'The URL was crawled, but the latest run has no passing evidence for this exact check — cannot claim issue is resolved.'
            : 'Affected URL was not crawled in the latest run — cannot claim issue is resolved.',
        });
      }
    }

    return {
      compatible: warnings.length === 0,
      compatibilityWarnings: warnings,
      baselineCrawlId: input.baselineCrawl.id,
      currentCrawlId: input.currentCrawl.id,
      coverageChange: {
        baselineCrawled: input.baselineCrawl.pagesCrawled,
        currentCrawled: input.currentCrawl.pagesCrawled,
        baselineDiscovered: input.baselineCrawl.pagesDiscovered,
        currentDiscovered: input.currentCrawl.pagesDiscovered,
      },
      scoringVersionChanged,
      newlyDiscovered,
      resolved,
      persistent,
      regressed,
      unableToVerify,
    };
  }
}
