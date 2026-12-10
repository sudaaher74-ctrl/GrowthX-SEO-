import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { normaliseUrl } from '../issues/fingerprint.util';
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
  comparison?: {
    baseline: { crawledAt: string | null; discovered: number; attempted: number; readable: number; healthScore: number | null };
    current: { crawledAt: string | null; discovered: number; attempted: number; readable: number; healthScore: number | null };
    comparableUrls: number;
    newlyDiscoveredUrls: number;
    newlyReadableUrls: number;
    previouslyReadableNowMissingOrUnfetched: number;
    fetchOrRedirectStatusChanged: Array<{ previousUrl: string; currentUrl: string | null; previousFinalUrl: string | null; currentFinalUrl: string | null; previousStatus: number | null; currentStatus: number | null }>;
    crawlSettingsChanged: boolean;
    warnings: string[];
  };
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
      select: { id: true, depthLimit: true, pageLimit: true, pagesCrawled: true, pagesDiscovered: true, healthScore: true, finishedAt: true, createdAt: true },
    });
    const current = jobs[0]?.id ?? null;
    const previous = jobs[1]?.id ?? null;

    if (!current) {
      return { currentCrawlId: null, previousCrawlId: null, fixed: [], stillBroken: [], newIssues: [] };
    }

    const [currIssues, prevIssues, currPages, prevPages] = await Promise.all([
      this.prisma.issue.findMany({
        where: { crawlJobId: current, status: 'OPEN' },
        select: { issueType: true, affectedUrl: true, evidence: true },
      }),
      previous
        ? this.prisma.issue.findMany({
            where: { crawlJobId: previous, status: 'OPEN' },
            select: { issueType: true, affectedUrl: true, evidence: true },
          })
        : Promise.resolve([]),
      typeof this.prisma.page?.findMany === 'function'
        ? this.prisma.page.findMany({
            where: { crawlJobId: current },
            select: { url: true, finalUrl: true, statusCode: true, blockedSuspected: true, fetchErrorKind: true, statusChain: true },
          })
        : Promise.resolve([]),
      previous && typeof this.prisma.page?.findMany === 'function'
        ? this.prisma.page.findMany({ where: { crawlJobId: previous }, select: { url: true, finalUrl: true, statusCode: true, blockedSuspected: true, fetchErrorKind: true, statusChain: true } })
        : Promise.resolve([]),
    ]);

    const readable = (p: any) => p && !p.blockedSuspected && !p.fetchErrorKind && p.statusCode >= 200 && p.statusCode < 300;
    const baselineByUrl = new Map((prevPages as any[]).map((p) => [normaliseUrl(p.url), p]));
    const currentByUrl = new Map((currPages as any[]).map((p) => [normaliseUrl(p.url), p]));
    const verifiedCrawledUrls = new Set((currPages as any[]).filter(readable).map((p) => normaliseUrl(p.url)));
    const comparison = previous ? this.buildCoverageComparison(jobs[1], jobs[0], baselineByUrl, currentByUrl) : undefined;
    return {
      ...this.diffIssueSets(current, previous, currIssues, prevIssues, verifiedCrawledUrls),
      ...(comparison ? { comparison } : {}),
    };
  }

  diffIssueSets(
    currentCrawlId: string | null,
    previousCrawlId: string | null,
    currIssues: Array<{ issueType: string; affectedUrl: string }>,
    prevIssues: Array<{ issueType: string; affectedUrl: string }>,
    verifiedCrawledUrls?: Set<string>,
  ): ReauditDiffResult {
    const readableUrls = verifiedCrawledUrls ? new Set([...verifiedCrawledUrls].map(normaliseUrl)) : undefined;
    const keyOf = (i: { issueType: string; affectedUrl: string }) => `${i.issueType.toUpperCase()}::${i.affectedUrl === 'SITE_WIDE' ? 'SITE_WIDE' : normaliseUrl(i.affectedUrl)}`;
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
        readableUrls &&
        item.affectedUrl &&
        item.affectedUrl !== 'SITE_WIDE' &&
        !readableUrls.has(normaliseUrl(item.affectedUrl))
      ) {
        // Never mark an issue fixed simply because the URL was skipped or blocked in the latest crawl.
        unableToVerify.push({
          ...item,
          reason: 'URL was not successfully crawled in the latest run; fix could not be verified.',
        });
      } else if (readableUrls && (item.affectedUrl === 'SITE_WIDE' || readableUrls.has(normaliseUrl(item.affectedUrl)))) {
        fixed.push(item);
      } else {
        unableToVerify.push({ ...item, reason: 'New-run URL evaluation evidence is unavailable; the previous finding cannot be called fixed.' });
      }
    }
    for (const [k, item] of currMap) {
      if (!prevMap.has(k)) newIssues.push(item);
    }

    return { currentCrawlId, previousCrawlId, fixed, stillBroken, newIssues, unableToVerify };
  }

  private buildCoverageComparison(
    baseline: any,
    current: any,
    baselineByUrl: Map<string, any>,
    currentByUrl: Map<string, any>,
  ): NonNullable<ReauditDiffResult['comparison']> {
    const isReadable = (p: any) => p && !p.blockedSuspected && !p.fetchErrorKind && p.statusCode >= 200 && p.statusCode < 300;
    const changed: NonNullable<ReauditDiffResult['comparison']>['fetchOrRedirectStatusChanged'] = [];
    let newlyReadableUrls = 0;
    let previouslyReadableNowMissingOrUnfetched = 0;
    let comparableUrls = 0;
    for (const [identity, before] of baselineByUrl) {
      const after = currentByUrl.get(identity);
      if (after) comparableUrls++;
      if (after && (before.statusCode !== after.statusCode || normaliseUrl(before.finalUrl || '') !== normaliseUrl(after.finalUrl || ''))) {
        changed.push({ previousUrl: before.url, currentUrl: after.url, previousFinalUrl: before.finalUrl || null, currentFinalUrl: after.finalUrl || null, previousStatus: before.statusCode ?? null, currentStatus: after.statusCode ?? null });
      }
      if (!isReadable(before)) continue;
      if (!isReadable(after)) previouslyReadableNowMissingOrUnfetched++;
      if (after && isReadable(after) && !isReadable(before)) newlyReadableUrls++;
    }
    for (const [identity, after] of currentByUrl) {
      if (!baselineByUrl.has(identity) && isReadable(after)) newlyReadableUrls++;
    }
    const warnings: string[] = [];
    if (baseline.depthLimit !== current.depthLimit) warnings.push(`Crawl depth changed (${baseline.depthLimit} → ${current.depthLimit}).`);
    if (baseline.pageLimit !== current.pageLimit) warnings.push(`Page limit changed (${baseline.pageLimit ?? 'unlimited'} → ${current.pageLimit ?? 'unlimited'}).`);
    if (!baselineByUrl.size || !currentByUrl.size) warnings.push('Stored page details are incomplete; URL-level comparison is limited.');
    return {
      baseline: { crawledAt: baseline.finishedAt?.toISOString?.() ?? baseline.createdAt?.toISOString?.() ?? null, discovered: baseline.pagesDiscovered ?? baselineByUrl.size, attempted: baseline.pagesCrawled ?? baselineByUrl.size, readable: [...baselineByUrl.values()].filter(isReadable).length, healthScore: baseline.healthScore ?? null },
      current: { crawledAt: current.finishedAt?.toISOString?.() ?? current.createdAt?.toISOString?.() ?? null, discovered: current.pagesDiscovered ?? currentByUrl.size, attempted: current.pagesCrawled ?? currentByUrl.size, readable: [...currentByUrl.values()].filter(isReadable).length, healthScore: current.healthScore ?? null },
      comparableUrls,
      newlyDiscoveredUrls: [...currentByUrl.keys()].filter((identity) => !baselineByUrl.has(identity)).length,
      newlyReadableUrls,
      previouslyReadableNowMissingOrUnfetched,
      fetchOrRedirectStatusChanged: changed,
      crawlSettingsChanged: baseline.depthLimit !== current.depthLimit || baseline.pageLimit !== current.pageLimit,
      warnings,
    };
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
