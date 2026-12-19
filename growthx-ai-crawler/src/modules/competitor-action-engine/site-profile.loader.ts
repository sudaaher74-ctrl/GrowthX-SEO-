import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { SiteProfile, ProfilePage, buildSiteProfile } from './site-profile';
import { HEALTHY_PAGE } from '../crawler/page-outcome';
import {
  CrawlDiagnosticSummary,
  DiagnosticRobotsBlockedInput,
  buildCrawlDiagnosticSummary,
} from '../crawler/crawl-diagnostics';

/**
 * Loads a SiteProfile from the database, preserving the last verified readable
 * crawl when a newer refresh crawl fails or yields 0 readable pages.
 *
 * When a newer refresh fails after an older verified crawl, the older verified
 * pages are kept with their original timestamp AND `usingHistoricalData: true`
 * plus the latest refresh failure diagnostics so the UI never pretends the old
 * data was freshly crawled and never wipes out previously verified evidence.
 */
@Injectable()
export class SiteProfileLoader {
  constructor(private readonly prisma: PrismaService) {}

  async forProject(projectId: string): Promise<SiteProfile | null> {
    const website = await this.prisma.website.findFirst({
      where: { projectId },
      select: { id: true, domain: true },
    });
    if (!website) return null;
    return this.forWebsite(website.id, website.domain);
  }

  async forWebsite(websiteId: string, domain: string): Promise<SiteProfile | null> {
    const recentJobs =
      typeof (this.prisma.crawlJob as any)?.findMany === 'function'
        ? await this.prisma.crawlJob.findMany({
            where: { websiteId, status: { in: ['COMPLETED', 'FAILED', 'CANCELLED'] } },
            orderBy: [{ finishedAt: 'desc' }, { createdAt: 'desc' }],
            take: 6,
            select: {
              id: true,
              status: true,
              healthScore: true,
              pagesCrawled: true,
              pagesDiscovered: true,
              finishedAt: true,
              createdAt: true,
              errorMessage: true,
            },
          })
        : await this.prisma.crawlJob
            .findFirst({
              where: { websiteId, status: 'COMPLETED', pagesCrawled: { gt: 0 } },
              orderBy: { finishedAt: 'desc' },
              select: {
                id: true,
                status: true,
                healthScore: true,
                pagesCrawled: true,
                pagesDiscovered: true,
                finishedAt: true,
                createdAt: true,
                errorMessage: true,
              },
            })
            .then((j) => (j ? [j] : []));

    if (!recentJobs.length) return null;

    const latestJob = recentJobs[0];
    let selectedJob = latestJob;
    let usingHistoricalData = false;
    let latestRefreshFailure: {
      at: string | null;
      category: CrawlDiagnosticSummary['primaryFailureCategory'];
      summary: string | null;
    } | null = null;

    // Check if the newest finished job actually produced readable pages; if not,
    // search prior completed jobs for the last verified readable crawl and keep it
    // labeled as historical data alongside the latest refresh failure diagnostic.
    const latestReadableCount =
      latestJob.status === 'COMPLETED' && typeof (this.prisma.page as any)?.count === 'function'
        ? await this.prisma.page.count({ where: { crawlJobId: latestJob.id, ...HEALTHY_PAGE } })
        : latestJob.status === 'COMPLETED'
          ? latestJob.pagesCrawled
          : 0;

    if (latestReadableCount === 0 && recentJobs.length > 1) {
      for (const candidate of recentJobs.slice(1)) {
        if (candidate.status !== 'COMPLETED') continue;
        const readableCount =
          typeof (this.prisma.page as any)?.count === 'function'
            ? await this.prisma.page.count({ where: { crawlJobId: candidate.id, ...HEALTHY_PAGE } })
            : candidate.pagesCrawled;
        if (readableCount > 0) {
          selectedJob = candidate;
          usingHistoricalData = true;
          const [latestPages, latestRobots] = await Promise.all([
            this.loadPagesForJob(latestJob.id),
            this.loadRobotsBlockedForJob(latestJob.id),
          ]);
          const latestDiag = buildCrawlDiagnosticSummary({
            domain,
            jobStatus: latestJob.status,
            jobErrorMessage: latestJob.errorMessage,
            pagesDiscovered: latestJob.pagesDiscovered,
            pages: latestPages,
            robotsBlockedUrls: latestRobots,
            latestAttemptAt: latestJob.finishedAt ?? latestJob.createdAt,
          });
          latestRefreshFailure = {
            at: (latestJob.finishedAt ?? latestJob.createdAt)?.toISOString() ?? null,
            category: latestDiag.primaryFailureCategory,
            summary: latestDiag.failureSummary || latestJob.errorMessage || 'Refresh crawl returned 0 readable pages',
          };
          break;
        }
      }
    }

    const [pages, issueRows, robotsBlockedUrls] = await Promise.all([
      this.loadPagesForJob(selectedJob.id),
      this.prisma.issue
        ? this.prisma.issue.findMany({
            where: { crawlJobId: selectedJob.id, status: 'OPEN' },
            select: { severity: true, issueType: true, affectedUrl: true, dedupKey: true },
          })
        : Promise.resolve([]),
      this.loadRobotsBlockedForJob(selectedJob.id),
    ]);

    const seen = new Set<string>();
    const issuesBySeverity: Record<string, number> = {};
    for (const issue of issueRows) {
      const key = issue.dedupKey || `${issue.affectedUrl}::${issue.issueType}`;
      if (seen.has(key)) continue;
      seen.add(key);
      issuesBySeverity[issue.severity] = (issuesBySeverity[issue.severity] ?? 0) + 1;
    }

    return buildSiteProfile(domain, pages, {
      healthScore: selectedJob.healthScore,
      issuesBySeverity,
      jobStatus: selectedJob.status,
      jobErrorMessage: selectedJob.errorMessage,
      pagesDiscovered: selectedJob.pagesDiscovered,
      robotsBlockedUrls,
      lastSuccessfulCrawlAt:
        selectedJob.status === 'COMPLETED' && (usingHistoricalData || latestReadableCount > 0)
          ? selectedJob.finishedAt ?? selectedJob.createdAt
          : null,
      latestAttemptAt: latestJob.finishedAt ?? latestJob.createdAt,
      usingHistoricalData,
      latestRefreshFailure,
    });
  }

  private async loadPagesForJob(crawlJobId: string): Promise<ProfilePage[]> {
    const pages = await this.prisma.page.findMany({
      where: { crawlJobId },
      select: {
        url: true,
        finalUrl: true,
        statusCode: true,
        blockedSuspected: true,
        fetchErrorKind: true,
        discoverySource: true,
        contentType: true,
        statusChain: true,
        title: true,
        metaDescription: true,
        robotsMeta: true,
        h1: true,
        wordCount: true,
        jsRequired: true,
        pageType: true,
        crawledAt: true,
        evidenceJson: true,
        _count: { select: { schemas: true } },
      },
    });
    return pages.map(({ _count, ...page }) => ({
      ...page,
      schemaCount: _count?.schemas ?? 0,
    }));
  }

  private async loadRobotsBlockedForJob(crawlJobId: string): Promise<DiagnosticRobotsBlockedInput[]> {
    if (typeof (this.prisma as any).crawlFrontier?.findMany !== 'function') return [];
    const rows = await (this.prisma as any).crawlFrontier
      .findMany({
        where: { crawlJobId, OR: [{ reason: 'robots_blocked' }, { robotsAllowed: false }] },
        select: { url: true, discoverySource: true, reason: true, updatedAt: true },
        take: 50,
      })
      .catch(() => []);
    return rows.map((r: any) => ({
      url: r.url,
      discoverySource: r.discoverySource,
      reason: r.reason,
      evidence: 'Disallowed by robots.txt',
      timestamp: r.updatedAt,
    }));
  }
}
