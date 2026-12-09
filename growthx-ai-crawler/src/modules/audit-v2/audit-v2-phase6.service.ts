import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { SolutionCardV2 } from './prompts-v1.schemas';

export type AuditRoleView = 'owner' | 'marketer' | 'developer';
export type TicketFormat = 'jira' | 'linear' | 'github';

export interface ReauditDiffResult {
  currentCrawlId: string | null;
  previousCrawlId: string | null;
  fixed: Array<{ issueType: string; affectedUrl: string }>;
  stillBroken: Array<{ issueType: string; affectedUrl: string }>;
  newIssues: Array<{ issueType: string; affectedUrl: string }>;
  /** Issues whose URL was skipped/blocked/not crawled in the latest run — NEVER falsely counted as fixed. */
  unableToVerify?: Array<{ issueType: string; affectedUrl: string; reason: string }>;
}

export interface ExportedTicket {
  format: TicketFormat;
  issue_id: string;
  title: string;
  priority: string;
  labels: string[];
  body: string;
}

@Injectable()
export class AuditV2Phase6Service {
  constructor(private readonly prisma: PrismaService) {}

  async computeReauditDiff(projectId: string): Promise<ReauditDiffResult> {
    const website = await this.prisma.website.findFirst({
      where: { projectId },
      orderBy: { createdAt: 'asc' },
      select: { id: true },
    });
    if (!website) {
      return { currentCrawlId: null, previousCrawlId: null, fixed: [], stillBroken: [], newIssues: [] };
    }

    const jobs = await this.prisma.crawlJob.findMany({
      where: { websiteId: website.id, status: 'COMPLETED' },
      orderBy: { createdAt: 'desc' },
      take: 2,
      select: { id: true },
    });
    const current = jobs[0]?.id ?? null;
    const previous = jobs[1]?.id ?? null;

    if (!current) {
      return { currentCrawlId: null, previousCrawlId: null, fixed: [], stillBroken: [], newIssues: [] };
    }

    const [currIssues, prevIssues, currPages] = await Promise.all([
      this.prisma.issue.findMany({
        where: { crawlJobId: current, status: 'OPEN' },
        select: { issueType: true, affectedUrl: true },
      }),
      previous
        ? this.prisma.issue.findMany({
            where: { crawlJobId: previous, status: 'OPEN' },
            select: { issueType: true, affectedUrl: true },
          })
        : Promise.resolve([]),
      typeof this.prisma.page?.findMany === 'function'
        ? this.prisma.page.findMany({
            where: { crawlJobId: current, statusCode: { gte: 200, lt: 400 }, blockedSuspected: false },
            select: { url: true },
          })
        : Promise.resolve(null),
    ]);

    const verifiedCrawledUrls = Array.isArray(currPages) ? new Set(currPages.map((p) => p.url)) : undefined;
    return this.diffIssueSets(current, previous, currIssues, prevIssues, verifiedCrawledUrls);
  }

  diffIssueSets(
    currentCrawlId: string | null,
    previousCrawlId: string | null,
    currIssues: Array<{ issueType: string; affectedUrl: string }>,
    prevIssues: Array<{ issueType: string; affectedUrl: string }>,
    verifiedCrawledUrls?: Set<string>,
  ): ReauditDiffResult {
    const keyOf = (i: { issueType: string; affectedUrl: string }) => `${i.issueType}::${i.affectedUrl}`;
    const currMap = new Map(currIssues.map((i) => [keyOf(i), i]));
    const prevMap = new Map(prevIssues.map((i) => [keyOf(i), i]));

    const fixed: ReauditDiffResult['fixed'] = [];
    const stillBroken: ReauditDiffResult['stillBroken'] = [];
    const newIssues: ReauditDiffResult['newIssues'] = [];
    const unableToVerify: NonNullable<ReauditDiffResult['unableToVerify']> = [];

    for (const [k, item] of prevMap) {
      if (currMap.has(k)) {
        stillBroken.push(item);
      } else if (
        verifiedCrawledUrls &&
        verifiedCrawledUrls.size > 0 &&
        item.affectedUrl &&
        item.affectedUrl !== 'SITE_WIDE' &&
        !verifiedCrawledUrls.has(item.affectedUrl)
      ) {
        // Never mark an issue fixed simply because the URL was skipped or blocked in the latest crawl.
        unableToVerify.push({
          ...item,
          reason: 'URL was not successfully crawled in the latest run; fix could not be verified.',
        });
      } else {
        fixed.push(item);
      }
    }
    for (const [k, item] of currMap) {
      if (!prevMap.has(k)) newIssues.push(item);
    }

    return { currentCrawlId, previousCrawlId, fixed, stillBroken, newIssues, unableToVerify };
  }

  filterCardsByRole(cards: SolutionCardV2[], role?: AuditRoleView): SolutionCardV2[] {
    if (!role) return cards;
    return cards.filter((c) => c.how_to_fix.steps.some((s) => s.owner === role));
  }

  exportTickets(cards: SolutionCardV2[], format: TicketFormat = 'github'): ExportedTicket[] {
    return cards.map((card) => {
      const stepsText = card.how_to_fix.steps
        .map((s) => `${s.n}. [${s.owner} · ${s.time}] ${s.action}`)
        .join('\n');
      const codeBlock = card.how_to_fix.ready_to_use?.content
        ? `\n\n### Ready-to-Use Code / Asset\n\`\`\`\n${card.how_to_fix.ready_to_use.content}\n\`\`\``
        : '';
      const verifyBlock = `\n\n### How to Verify\n${card.how_to_verify.map((v) => `- ${v}`).join('\n')}`;
      const urlsBlock = `\n\n### Affected Sample URLs (${card.affected_count} total)\n${card.affected_urls_sample.map((u) => `- ${u}`).join('\n')}`;

      const body = `**Severity:** ${card.severity} (${card.evidence_tier})\n\n### What We Found\n${card.what_we_found}\n\n### How to Fix\n${card.how_to_fix.summary}\n${stepsText}${codeBlock}${verifyBlock}${urlsBlock}`;

      return {
        format,
        issue_id: card.issue_id,
        title: `[SEO Audit] ${card.title} (${card.affected_count} URLs)`,
        priority: card.severity,
        labels: ['seo-audit', card.severity.toLowerCase(), card.issue_id.toLowerCase()],
        body,
      };
    });
  }

  async recordFeedback(input: {
    organizationId?: string | null;
    projectId: string;
    crawlJobId?: string | null;
    issueType: string;
    affectedUrl?: string | null;
    feedbackKind: 'not_applicable' | 'wrong_finding';
    businessType?: string | null;
    platform?: string | null;
    reason?: string | null;
    createdBy?: string | null;
  }) {
    return this.prisma.auditFindingFeedback.create({
      data: {
        organizationId: input.organizationId ?? null,
        projectId: input.projectId,
        crawlJobId: input.crawlJobId ?? null,
        issueType: input.issueType,
        affectedUrl: input.affectedUrl ?? null,
        feedbackKind: input.feedbackKind,
        businessType: input.businessType ?? null,
        platform: input.platform ?? null,
        reason: input.reason ?? null,
        createdBy: input.createdBy ?? null,
      },
    });
  }

  async listFeedback(projectId: string) {
    return this.prisma.auditFindingFeedback.findMany({
      where: { projectId },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }
}
