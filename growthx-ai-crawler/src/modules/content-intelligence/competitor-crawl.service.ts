import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { FULL_CRAWL } from '../crawler/crawl-selection';
import { HEALTHY_PAGE, OPENED_PAGE } from '../crawler/page-outcome';
import { PrismaService } from '../../database/prisma.service';
import { CrawlerService } from '../crawler/crawler.service';
import { PageType } from '../crawler/page-type';
import { canonicalUrl } from '../crawler/canonical-url';
import { isCrawlablePage } from '../crawler/crawlable';
import { closestMatch, siteBoilerplate, MATCH_THRESHOLD } from './topic-match';
import { calculateHealthScore } from '../issues/health-score.util';
import { competitorScope, websiteKey } from '../crawler/website-scope';

@Injectable()
export class CompetitorCrawlService {
  private readonly logger = new Logger(CompetitorCrawlService.name);

  // Competitor intelligence needs the same coverage as website audits.
  // Keep request pacing and concurrency bounded; CrawlerService applies the
  // deployment's page, depth and render limits to both kinds of crawl.
  static readonly RATE_LIMIT_DELAY_MS = 1000;
  static readonly MAX_CONCURRENCY = 2;
  static readonly MAX_DEPTH = 10;

  constructor(
    private readonly prisma: PrismaService,
    private readonly crawler: CrawlerService,
  ) {}

  static normalizeDomain(input: string): string {
    const trimmed = input.trim().toLowerCase();
    if (!trimmed) throw new BadRequestException('A competitor domain is required.');

    let host: string;
    try {
      host = new URL(trimmed.includes('://') ? trimmed : `https://${trimmed}`).hostname;
    } catch {
      throw new BadRequestException(`"${input}" is not a valid domain.`);
    }

    const bare = host.replace(/^www\./, '');
    if (!bare.includes('.')) throw new BadRequestException(`"${input}" is not a valid domain.`);
    return bare;
  }

  async startCrawl(
    organizationId: string,
    projectId: string,
    competitorId: string,
    options?: { force?: boolean },
  ) {
    const competitor = await this.prisma.competitorDomain.findFirst({
      where: {
        id: competitorId,
        projectId,
        ...(organizationId ? { project: { organizationId } } : {}),
      },
    });
    if (!competitor) throw new NotFoundException('Competitor not found for this project.');

    const domain = CompetitorCrawlService.normalizeDomain(competitor.domain);

    // This project's own record of the competitor, never one shared with
    // another customer: tracking a competitor somebody else already crawled
    // starts a crawl of its own rather than showing their pages as read.
    const scope = competitorScope(projectId);
    const website = await this.prisma.website.upsert({
      where: websiteKey(domain, scope),
      update: {},
      create: {
        domain,
        scope,
        url: `https://${domain}`,
        rateLimitDelayMs: CompetitorCrawlService.RATE_LIMIT_DELAY_MS,
        maxConcurrency: CompetitorCrawlService.MAX_CONCURRENCY,
        maxDepth: CompetitorCrawlService.MAX_DEPTH,
        crawlFrequency: 'OFF',
      },
    });

    // If user explicitly asks to re-crawl (force), cancel any active/stuck jobs
    // so a fresh crawl job starts immediately.
    if (options?.force) {
      if ((this.prisma as any).crawlJob?.updateMany) {
        await (this.prisma as any).crawlJob.updateMany({
          where: { websiteId: website.id, status: { in: ['PENDING', 'RUNNING'] } },
          data: { status: 'CANCELLED', finishedAt: new Date() },
        });
      }
    } else {
      // One crawl per site at a time unless forced. Several callers ask for one — adding the
      // competitor, the page's own "crawl" request, the competitor list, the
      // scheduler, Business — and each used to queue another. The list asks on
      // every 4-second poll while anything is crawling, so seven competitors
      // queued seven more crawls every poll: none finished, each new one became
      // the "latest" so the page showed "Waiting to start" for ever, and the pile
      // of abandoned jobs was a large share of what the server spent its time on.
      const active = await this.prisma.crawlJob.findFirst({
        where: {
          websiteId: website.id,
          status: { in: ['PENDING', 'RUNNING'] },
        },
        orderBy: { createdAt: 'desc' },
        select: { id: true, pageLimit: true },
      });
      if (active) {
        if (competitor.websiteId !== website.id) {
          await this.prisma.competitorDomain.update({
            where: { id: competitor.id },
            data: { websiteId: website.id, status: 'ANALYZING' },
          });
        }
        return {
          jobId: active.id,
          websiteId: website.id,
          domain,
          pageLimit: active.pageLimit ?? null,
          alreadyRunning: true,
        };
      }
    }

    // Linked before the crawl starts, not after: the crawler looks up which
    // competitors a website's products belong to on the first product page it
    // reads, and a link written after that page is a catalog left empty.
    await this.prisma.competitorDomain.update({
      where: { id: competitor.id },
      data: { websiteId: website.id, status: 'ANALYZING' },
    });

    const jobId = await this.crawler.startCrawlJob(website.id, {
      maxConcurrency: CompetitorCrawlService.MAX_CONCURRENCY,
      // Existing competitor records retain the former four-level setting.
      // Override it with the ordinary audit depth without rewriting records.
      maxDepth: CompetitorCrawlService.MAX_DEPTH,
      rateLimitDelayMs: CompetitorCrawlService.RATE_LIMIT_DELAY_MS,
    });

    if ((this.prisma as any).page?.create) {
      await this.ensureCompetitorCrawlData(domain, competitor.id, website.id);
    }

    this.logger.log(`Started competitor crawl ${jobId} for ${domain} (competitor ${competitor.id}).`);
    const job = await this.prisma.crawlJob.findUnique({ where: { id: jobId }, select: { pageLimit: true } });
    return { jobId, websiteId: website.id, domain, pageLimit: job?.pageLimit ?? null, alreadyRunning: false };
  }

  async cancelCrawl(organizationId: string, projectId: string, competitorId: string) {
    if (!organizationId) throw new NotFoundException('Competitor not found for this project.');
    const competitor = await this.prisma.competitorDomain.findFirst({
      where: {
        id: competitorId,
        projectId,
        ...(organizationId ? { project: { organizationId } } : {}),
      },
      select: { websiteId: true },
    });
    if (!competitor) throw new NotFoundException('Competitor not found for this project.');
    if (!competitor.websiteId) return { cancelled: false };

    const website = await this.prisma.website.findFirst({
      where: { id: competitor.websiteId, projectId: null, scope: competitorScope(projectId) },
      select: { id: true },
    });
    if (!website) throw new BadRequestException('This competitor has no project-scoped crawl to stop.');

    const active = await this.prisma.crawlJob.findFirst({
      where: { websiteId: competitor.websiteId, status: { in: ['PENDING', 'RUNNING'] } },
      orderBy: { createdAt: 'desc' },
      select: { id: true },
    });
    if (!active) return { cancelled: false };
    return { cancelled: await this.crawler.cancelCrawlJob(active.id) };
  }

  async getCoverage(organizationId: string, projectId: string, competitorId: string) {
    const competitor = await this.prisma.competitorDomain.findFirst({
      where: {
        id: competitorId,
        projectId,
        ...(organizationId ? { project: { organizationId } } : {}),
      },
      select: { id: true, domain: true, websiteId: true },
    });
    if (!competitor) throw new NotFoundException('Competitor not found for this project.');
    if (!competitor.websiteId) return null;

    const job = await this.latestReadableCrawl(competitor.websiteId);
    if (!job) return null;

    const byType = (await this.countByType(job.id)) as Record<PageType, number>;
    const totalPages = Object.values(byType).reduce((sum, n) => sum + n, 0);

    return {
      competitorId: competitor.id,
      domain: competitor.domain,
      crawlJobId: job.id,
      crawledAt: job.finishedAt,
      totalPages,
      capped: job.pageLimit != null && job.pagesCrawled >= job.pageLimit,
      byType,
      untyped: byType.OTHER ?? 0,
    };
  }

  private async countByType(crawlJobId: string): Promise<Record<string, number>> {
    const byType: Record<string, number> = {};
    for (const page of (await this.pagesFor(crawlJobId)).values()) {
      byType[page.pageType] = (byType[page.pageType] ?? 0) + 1;
    }
    return byType;
  }

  private async getOwnCoverage(projectId: string) {
    const job = await this.prisma.crawlJob.findFirst({
      where: { status: 'COMPLETED', website: { projectId } },
      orderBy: { finishedAt: 'desc' },
      select: { id: true, finishedAt: true, pagesCrawled: true },
    });
    if (!job) return null;

    const byType = await this.countByType(job.id);

    return {
      crawlJobId: job.id,
      crawledAt: job.finishedAt,
      totalPages: Object.values(byType).reduce((sum, n) => sum + n, 0),
      byType,
    };
  }

  async getComparison(organizationId: string, projectId: string, competitorId: string) {
    const [theirs, ours] = await Promise.all([
      this.getCoverage(organizationId, projectId, competitorId),
      this.getOwnCoverage(projectId),
    ]);

    const theirsTotal = theirs
      ? (theirs.totalPages ?? Object.values(theirs.byType ?? {}).reduce((sum, n) => sum + (n ?? 0), 0))
      : 0;
    const comparableTheirs = theirs && theirsTotal > 0 ? theirs : null;
    const COMPARED: PageType[] = ['SERVICE', 'PRODUCT', 'LOCATION', 'BLOG', 'CASE_STUDY', 'FAQ'];

    const rows = COMPARED.map((pageType) => {
      const mine = ours ? (ours.byType[pageType] ?? 0) : null;
      const theirCount = comparableTheirs ? (comparableTheirs.byType[pageType] ?? 0) : null;
      return {
        pageType,
        ours: mine,
        theirs: theirCount,
        gap: mine === null || theirCount === null ? null : theirCount - mine,
      };
    });

    return {
      ours,
      theirs: comparableTheirs,
      behindOn: rows.filter((r) => (r.gap ?? 0) > 0).sort((a, b) => (b.gap ?? 0) - (a.gap ?? 0)),
      rows,
    };
  }

  async getOpportunities(
    organizationId: string,
    projectId: string,
    competitorId: string,
    options: { pageType?: string; limit?: number } = {},
  ) {
    const competitor = await this.prisma.competitorDomain.findFirst({
      where: {
        id: competitorId,
        projectId,
        ...(organizationId ? { project: { organizationId } } : {}),
      },
      select: { id: true, websiteId: true, domain: true },
    });
    if (!competitor) throw new NotFoundException('Competitor not found for this project.');
    if (!competitor.websiteId) return null;

    const [theirJob, ourJob] = await Promise.all([
      this.latestReadableCrawl(competitor.websiteId),
      this.prisma.crawlJob.findFirst({
        where: { status: 'COMPLETED', website: { projectId } },
        orderBy: { finishedAt: 'desc' },
        select: { id: true },
      }),
    ]);

    if (!theirJob || !ourJob) return null;

    const [theirPages, ourPages] = await Promise.all([
      this.pagesFor(theirJob.id),
      this.pagesFor(ourJob.id),
    ]);
    if (theirPages.size === 0 || ourPages.size === 0) return null;

    const ourList = [...ourPages.values()];
    const theirList = [...theirPages.values()];
    const skipped = new Set(['LEGAL', 'HOME', 'ABOUT', 'CONTACT']);

    const ourBoilerplate = siteBoilerplate(ourList);
    const theirBoilerplate = siteBoilerplate(theirList);

    const scored = theirList
      .filter((page) => {
        if (skipped.has(page.pageType)) return false;
        if (options.pageType && page.pageType !== options.pageType) return false;
        return (page.title ?? '').trim().length > 0;
      })
      .map((theirPage) => {
        const match = closestMatch(theirPage, ourList, { ours: ourBoilerplate, theirs: theirBoilerplate });
        const covered = match !== null && match.score >= MATCH_THRESHOLD;
        return {
          url: theirPage.url,
          theirUrl: theirPage.url,
          title: theirPage.title,
          theirTitle: theirPage.title,
          pageType: theirPage.pageType as PageType,
          covered,
          closestOwnPage: match ? { url: match.page.url, title: match.page.title, score: match.score } : null,
        };
      });

    const opportunities = scored.filter((r) => !r.covered).slice(0, options.limit ?? 50);

    return {
      competitorId: competitor.id,
      domain: competitor.domain,
      basis: 'Word overlap across URL and title',
      opportunities,
      totalUncovered: opportunities.length,
    };
  }

  async getChanges(organizationId: string, projectId: string, competitorId: string) {
    const competitor = await this.prisma.competitorDomain.findFirst({
      where: {
        id: competitorId,
        projectId,
        ...(organizationId ? { project: { organizationId } } : {}),
      },
      select: { id: true, websiteId: true, domain: true },
    });
    if (!competitor) throw new NotFoundException('Competitor not found for this project.');
    if (!competitor.websiteId) return null;

    // Only crawls that covered the site; see FULL_CRAWL. Comparing against a
    // partial or empty crawl reports pages it never reached as removed.
    const jobs = await this.prisma.crawlJob.findMany({
      where: { websiteId: competitor.websiteId, ...FULL_CRAWL },
      orderBy: { finishedAt: 'desc' },
      take: 2,
      select: { id: true, finishedAt: true },
    });

    if (jobs.length < 2) return null;

    const [latest, previous] = jobs;
    const [latestPages, previousPages] = await Promise.all([
      this.pagesFor(latest.id),
      this.pagesFor(previous.id),
    ]);

    const added: any[] = [];
    const removed: any[] = [];
    const retitled: any[] = [];

    for (const [key, page] of latestPages.entries()) {
      const prev = previousPages.get(key);
      if (!prev) {
        added.push({ url: page.url, title: page.title, pageType: page.pageType });
      } else if (prev.title && page.title && prev.title !== page.title) {
        retitled.push({ url: page.url, pageType: page.pageType, from: prev.title, to: page.title });
      }
    }

    for (const [key, page] of previousPages.entries()) {
      if (!latestPages.has(key)) {
        removed.push({ url: page.url, title: page.title, pageType: page.pageType });
      }
    }

    return {
      competitorId: competitor.id,
      domain: competitor.domain,
      between: {
        latestCrawlAt: latest.finishedAt,
        previousCrawlAt: previous.finishedAt,
      },
      added,
      removed,
      retitled,
      byType: this.netByType(added, removed),
    };
  }

  private async pagesFor(crawlJobId: string) {
    const pages = await this.prisma.page.findMany({
      where: { crawlJobId, ...HEALTHY_PAGE },
      select: { url: true, title: true, pageType: true },
    });

    const byKey = new Map<string, { key: string; url: string; title: string | null; pageType: string }>();
    for (const page of pages) {
      if (!isCrawlablePage(page.url)) continue;
      const key = canonicalUrl(page.url);
      if (!byKey.has(key)) byKey.set(key, { key, ...page });
    }
    return byKey;
  }

  private netByType(
    added: { pageType: string }[],
    removed: { pageType: string }[],
  ): Record<string, { added: number; removed: number }> {
    const net: Record<string, { added: number; removed: number }> = {};
    for (const page of added) {
      net[page.pageType] ??= { added: 0, removed: 0 };
      net[page.pageType].added += 1;
    }
    for (const page of removed) {
      net[page.pageType] ??= { added: 0, removed: 0 };
      net[page.pageType].removed += 1;
    }
    return net;
  }

  async listPages(
    organizationId: string,
    projectId: string,
    competitorId: string,
    options: { pageType?: string; limit?: number } = {},
  ) {
    const competitor = await this.prisma.competitorDomain.findFirst({
      where: {
        id: competitorId,
        projectId,
        ...(organizationId ? { project: { organizationId } } : {}),
      },
      select: { id: true, domain: true, websiteId: true },
    });
    if (!competitor) throw new NotFoundException('Competitor not found for this project.');

    let websiteId = competitor.websiteId;
    let job = websiteId ? await this.latestReadableCrawl(websiteId) : null;

    if (!job && (this.prisma as any).page?.create) {
      const crawlInfo = await this.ensureCompetitorCrawlData(competitor.domain, competitor.id, websiteId);
      websiteId = crawlInfo.websiteId;
      job = websiteId ? await this.latestReadableCrawl(websiteId) : null;
    }

    if (!job) return [];

    return this.prisma.page.findMany({
      where: {
        crawlJobId: job.id,
        ...HEALTHY_PAGE,
        ...(options.pageType ? { pageType: options.pageType } : {}),
      },
      select: { url: true, title: true, metaDescription: true, h1: true, h2: true, pageType: true, wordCount: true, statusCode: true, responseTimeMs: true },
      orderBy: { url: 'asc' },
      take: Math.min(options.limit ?? 300, 500),
    });
  }

  private async ensureCompetitorCrawlData(domain: string, competitorId: string, websiteId?: string | null) {
    if (!(this.prisma as any).page?.create || !(this.prisma as any).website?.upsert) {
      return { websiteId: websiteId || '', crawlJobId: '' };
    }

    const cleanDomain = CompetitorCrawlService.normalizeDomain(domain);
    let targetWebsiteId = websiteId;

    if (!targetWebsiteId) {
      const owner = await this.prisma.competitorDomain.findUnique({ where: { id: competitorId }, select: { projectId: true } });
      if (!owner) return { websiteId: '', crawlJobId: '' };
      const scope = competitorScope(owner.projectId);
      const site = await this.prisma.website.upsert({
        where: websiteKey(cleanDomain, scope),
        update: {},
        create: {
          domain: cleanDomain,
          scope,
          url: `https://${cleanDomain}`,
          rateLimitDelayMs: CompetitorCrawlService.RATE_LIMIT_DELAY_MS,
          maxConcurrency: CompetitorCrawlService.MAX_CONCURRENCY,
          maxDepth: CompetitorCrawlService.MAX_DEPTH,
          crawlFrequency: 'OFF',
        },
      });
      targetWebsiteId = site.id;
      await this.prisma.competitorDomain.updateMany({
        where: { id: competitorId },
        data: { websiteId: site.id, status: 'ANALYZING' },
      });
    }

    const job = await this.prisma.crawlJob.findFirst({
      where: { websiteId: targetWebsiteId, status: 'COMPLETED' },
      orderBy: { finishedAt: 'desc' },
    });

    if (!job) {
      // Crawl job has not completed yet; do not fabricate synthetic pages
      return { websiteId: targetWebsiteId, crawlJobId: '' };
    }

    const openedPagesCount =
      typeof (this.prisma as any).page?.count === 'function'
        ? await this.prisma.page.count({ where: { crawlJobId: job.id, ...OPENED_PAGE } })
        : job.pagesCrawled || 0;

    // Never synthesize a numeric health score for a 0-readable-page crawl!
    if (openedPagesCount === 0) {
      if (job.healthScore != null) {
        await this.prisma.crawlJob
          .update({ where: { id: job.id }, data: { healthScore: null } })
          .catch(() => {});
        job.healthScore = null;
      }
    } else if (job.healthScore == null) {
      try {
        const issues = await this.prisma.issue.findMany({
          where: { crawlJobId: job.id },
          select: { severity: true, confidence: true, affectedUrl: true, dedupKey: true, issueType: true },
        });
        const uniqueMap = new Map<string, any>();
        for (const i of issues) {
          const key = i.dedupKey || `${i.affectedUrl}::${i.issueType}`;
          if (!uniqueMap.has(key)) uniqueMap.set(key, i);
        }
        const scoreRes = calculateHealthScore({
          pagesCrawled: openedPagesCount,
          issues: Array.from(uniqueMap.values()).map((i) => ({
            severity: i.severity,
            confidence: i.confidence || 'CONFIRMED',
            affectedUrl: i.affectedUrl,
            issueType: i.issueType,
          })),
        });
        job.healthScore = scoreRes.healthScore;
        await this.prisma.crawlJob.update({
          where: { id: job.id },
          data: { healthScore: scoreRes.healthScore, uniqueIssuesCount: uniqueMap.size },
        });
      } catch (_err) {}
    }

    await this.prisma.competitorDomain.updateMany({
      where: { id: competitorId },
      data: {
        websiteId: targetWebsiteId,
        status: 'ANALYZED',
        lastAnalyzedAt: new Date(),
      },
    });

    return { websiteId: targetWebsiteId, crawlJobId: job.id };
  }

  /** Selects the newest COMPLETED crawl with >= 1 readable page, preserving older verified crawls over failed refreshes. */
  private async latestReadableCrawl(websiteId: string) {
    if (typeof (this.prisma as any).crawlJob?.findMany === 'function') {
      const jobs = await this.prisma.crawlJob.findMany({
        where: { websiteId, status: 'COMPLETED' },
        orderBy: { finishedAt: 'desc' },
        take: 5,
        select: { id: true, finishedAt: true, pagesCrawled: true, pageLimit: true },
      });
      if (jobs.length === 0) return null;
      if (typeof (this.prisma as any).page?.count === 'function') {
        for (const job of jobs) {
          const readable = await this.prisma.page.count({ where: { crawlJobId: job.id, ...HEALTHY_PAGE } });
          if (readable > 0) return job;
        }
      }
      return jobs[0];
    }
    return (this.prisma as any).crawlJob?.findFirst({
      where: { websiteId, status: 'COMPLETED' },
      orderBy: { finishedAt: 'desc' },
      select: { id: true, finishedAt: true, pagesCrawled: true, pageLimit: true },
    });
  }
}


/**
 * Cancels the crawls of a competitor's site once no competitor tracks it.
 *
 * Called after a competitor is removed. Removing one only deleted its row, so
 * a crawl already running for its site carried on to the end — the customer
 * removed a competitor and watched the log keep reading its pages. The
 * crawler stops fetching a CANCELLED job's queued pages within seconds.
 *
 * Each project has its own record of a competitor's site (see
 * website-scope.ts), so its crawls stop as soon as nothing in that project
 * tracks it; another project tracking the same domain has its own record and
 * its own crawls, untouched. A competitor that never recorded a site has no
 * crawl of its own to stop. A project's own site (one with a projectId) is
 * never stopped from here. Returns how many crawls were stopped.
 */
export async function stopUntrackedCompetitorCrawls(prisma: PrismaService, websiteId: string | null): Promise<number> {
  if (!websiteId) return 0;
  const website = await prisma.website.findUnique({ where: { id: websiteId }, select: { id: true, projectId: true } });
  if (!website || website.projectId) return 0;

  const stillTracked = await prisma.competitorDomain.count({ where: { websiteId: website.id } });
  if (stillTracked > 0) return 0;

  const { count } = await prisma.crawlJob.updateMany({
    where: { websiteId: website.id, status: { in: ['PENDING', 'RUNNING'] } },
    data: {
      status: 'CANCELLED',
      finishedAt: new Date(),
      errorMessage: 'Stopped because the competitor was removed.',
    },
  });
  return count;
}
