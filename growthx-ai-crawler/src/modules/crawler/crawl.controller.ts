import { Controller, Post, Get, Body, Param, Query, Req, UseGuards, BadRequestException, ForbiddenException, UnauthorizedException, NotFoundException, HttpException, HttpStatus, Logger, Optional } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiQuery, ApiParam, ApiBody, ApiBearerAuth } from '@nestjs/swagger';
import { JobStatus, } from '@prisma/client';
import { Throttle } from '@nestjs/throttler';
import { PrismaService } from '../../database/prisma.service';
import { CrawlerService } from './crawler.service';
import { FetcherService } from './fetcher.service';
import { SecurityService } from '../security/security.service';
import { HistoryService } from '../history/history.service';
import { GraphService } from '../graph/graph.service';
import { AiService } from '../ai/ai.service';
import { AutoFixService } from '../ai/auto-fix.service';
import { FixPreviewService } from '../ai/fix-preview.service';
import { SchedulerService } from '../scheduler/scheduler.service';
import { HealthScoreCalculator } from '../issues/health-score.util';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { OrgContextService } from '../organizations/org-context.service';
import { SubscriptionQuotaService } from '../organizations/subscription-quota.service';
import { VerificationEngineService } from './verification-engine.service';
import { UrlInventoryService } from './inventory/url-inventory.service';
import { DiscoveryService } from './discovery/discovery.service';
import { assertPublicUrl, safePublicFetch } from '../security/ssrf';
import { crawlToShow, USABLE_CRAWL } from './crawl-selection';
import { OWN_SCOPE, claimScope, websiteKey } from './website-scope';
import {
  extractHtmlSnapshotSummary,
  generateLlmsTxt,
  isLegalOrUtilityPage,
  parseAiBotsFromRobotsTxt,
} from './audit-xray.util';

/** What a route needs: view, change data (not a viewer), or manage (owner/admin). */
type Access = 'read' | 'write' | 'manage';

/**
 * Explicit public fields for serialized Website rows on crawl status endpoints.
 * Secrets (`webhookSecret`, `authCredentials`, `verificationToken`) are never
 * selected or returned to readers/viewers.
 */
const PUBLIC_WEBSITE_SELECT = {
  id: true,
  domain: true,
  scope: true,
  url: true,
  isVerified: true,
  verifiedAt: true,
  rateLimitDelayMs: true,
  maxConcurrency: true,
  maxDepth: true,
  crawlFrequency: true,
  projectId: true,
  createdAt: true,
  updatedAt: true,
  project: { select: { organizationId: true } },
} as const;

function stripWebsiteSecrets<T extends { website?: Record<string, any> | null } | null | undefined>(
  job: T,
): T {
  if (!job || !job.website || typeof job.website !== 'object') return job;
  const {
    webhookSecret: _webhookSecret,
    authCredentials: _authCredentials,
    verificationToken: _verificationToken,
    ...safeWebsite
  } = job.website;
  return { ...job, website: safeWebsite };
}

@ApiTags('Crawlers & Audits')
@ApiBearerAuth()
@Controller('api')
export class CrawlController {
  private readonly logger = new Logger(CrawlController.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly crawlerService: CrawlerService,
    private readonly securityService: SecurityService,
    private readonly historyService: HistoryService,
    private readonly graphService: GraphService,
    private readonly aiService: AiService,
    private readonly autoFixService: AutoFixService,
    private readonly fixPreviewService: FixPreviewService,
    private readonly schedulerService: SchedulerService,
    private readonly orgContext: OrgContextService,
    private readonly quotaService: SubscriptionQuotaService,
    private readonly verificationEngine: VerificationEngineService,
    private readonly urlInventory: UrlInventoryService,
    private readonly fetcherService: FetcherService,
    @Optional() private readonly discoveryService?: DiscoveryService,
  ) {}

  /**
   * Confirms the caller may act on a website, and returns it.
   *
   * These routes identify a resource by id or domain rather than by
   * organization, so `JwtAuthGuard` alone only proved the caller is *someone*.
   * Every one of them was readable by any logged-in user — and
   * `latest-crawl` takes a plain domain, so no id had to be guessed.
   */
  private async assertAccess(req: any, organizationId: string, level: Access) {
    if (level === 'manage') return this.orgContext.assertManager(req.user?.userId, organizationId);
    if (level === 'write') return this.orgContext.assertCanWrite(req.user?.userId, organizationId);
    return this.orgContext.assertMembership(req.user?.userId, organizationId);
  }

  private async websiteForCaller(req: any, where: { id: string } | { domain: string }, level: Access = 'read') {
    const select = {
      id: true,
      domain: true,
      scope: true,
      isVerified: true,
      verificationToken: true,
      projectId: true,
      project: { select: { organizationId: true } },
    };

    // By domain, prefer the verified/own record if it belongs to this caller's
    // organization; otherwise fall back to this organization's own unverified
    // claim record (`claim:<orgId>`). Competitor rows are never matched here.
    let website = await this.prisma.website.findUnique({
      where: 'id' in where ? { id: where.id } : websiteKey(where.domain, OWN_SCOPE),
      select,
    });

    if (!('id' in where) && req?.organizationId) {
      const ownBelongsToCallerOrg = website?.project?.organizationId === req.organizationId;
      if (!ownBelongsToCallerOrg) {
        const claim = await this.prisma.website.findUnique({
          where: websiteKey(where.domain, claimScope(req.organizationId)),
          select,
        });
        if (claim) {
          website = claim;
        }
      }
    }

    if (!website) throw new NotFoundException('Website not found');

    const organizationId = website.project?.organizationId;
    if (!organizationId) {
      throw new ForbiddenException(
        'This website is not attached to any organization, so access to it cannot be authorized.',
      );
    }

    // Resolving the owner proves who the record belongs to, not that the
    // caller is one of them. Both halves are the check.
    await this.assertAccess(req, organizationId, level);
    return website;
  }

  /**
   * How many of one organization's own sites may be crawling at once. The
   * workers are shared by every customer; one account starting audits of
   * twenty sites together would queue everyone else behind them. A site that
   * is already crawling is always allowed through, because the crawler hands
   * back that same crawl rather than starting another.
   */
  private async assertCrawlCapacity(websiteId: string, organizationId: string) {
    const limit = Number(process.env.CRAWL_MAX_ACTIVE_PER_ORG) > 0 ? Number(process.env.CRAWL_MAX_ACTIVE_PER_ORG) : 3;
    const active = await this.prisma.crawlJob.findMany({
      where: {
        status: { in: ['PENDING', 'RUNNING'] },
        updatedAt: { gte: new Date(Date.now() - CrawlerService.IN_FLIGHT_WINDOW_MS) },
        website: { scope: { in: [OWN_SCOPE, claimScope(organizationId)] }, project: { organizationId } },
      },
      select: { websiteId: true },
    });
    const sites = new Set(active.map((j) => j.websiteId));
    if (sites.has(websiteId) || sites.size < limit) return;
    throw new HttpException(
      `${sites.size} of your websites are being audited right now, the most at once. Start this one when one of them finishes.`,
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }

  /** Same, for a crawl job traced back through its website's project. */
  private async crawlJobForCaller(req: any, jobId: string, level: Access = 'read') {
    const job = await this.prisma.crawlJob.findUnique({
      where: { id: jobId },
      include: { website: { select: PUBLIC_WEBSITE_SELECT } },
    });
    if (!job) throw new NotFoundException('Crawl job not found');

    const organizationId = job.website.project?.organizationId;
    if (!organizationId) {
      throw new ForbiddenException(
        'This crawl job is not attached to any organization, so access to it cannot be authorized.',
      );
    }

    await this.assertAccess(req, organizationId, level);
    return stripWebsiteSecrets(job);
  }

  /**
   * Same, for an issue traced back through its crawl job. The issue routes
   * below loaded the issue by id alone, so any signed-in user could run a paid
   * analysis on, preview the repository behind, or approve a fix for another
   * customer's issue.
   */
  private async issueForCaller(req: any, issueId: string, level: Access = 'read'): Promise<{ organizationId: string; crawlJobId: string }> {
    const issue = await this.prisma.issue.findUnique({ where: { id: issueId }, select: { crawlJobId: true } });
    if (!issue) throw new NotFoundException('Issue not found');
    const job = await this.crawlJobForCaller(req, issue.crawlJobId, level);
    return {
      organizationId: (job.website as any)?.project?.organizationId ?? req.organizationId,
      crawlJobId: issue.crawlJobId,
    };
  }

  @Post('websites')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Register a new customer website for SEO auditing' })
  @ApiBody({ schema: { type: 'object', properties: { url: { type: 'string', example: 'https://growthx.ai' }, domain: { type: 'string', example: 'growthx.ai' }, projectId: { type: 'string' } } } })
  async registerWebsiteRoute(@Req() req: any, @Body() body: { url: string; domain: string; projectId?: string }) {
    const domain = normalizeWebsiteDomain(body.domain || body.url);
    if (!domain) throw new BadRequestException('URL or domain is required.');

    // Resolve the destination organization FIRST so write-role and plan-quota
    // checks run against the exact workspace that will own the website, not the
    // caller's default workspace.
    let targetOrganizationId: string = req.organizationId;
    if (body.projectId) {
      const project = await this.prisma.project.findUnique({
        where: { id: body.projectId },
        select: { organizationId: true },
      });
      if (!project) throw new NotFoundException('Project not found');
      targetOrganizationId = project.organizationId;
    }

    await this.orgContext.assertCanWrite(req.user?.userId, targetOrganizationId);

    const tier = await this.quotaService.resolveTierForOrganization(targetOrganizationId);
    await this.quotaService.assertWebsiteQuota(targetOrganizationId, tier, domain);

    const existingOwn = await this.prisma.website.findUnique({
      where: websiteKey(domain, OWN_SCOPE),
      select: { id: true, isVerified: true, project: { select: { organizationId: true } } },
    });

    const ownOwner = existingOwn?.project?.organizationId;
    // Reuse this org's existing OWN_SCOPE row (verified or legacy unverified);
    // for all new registrations, create an org-scoped temporary claim
    // (`claim:<organizationId>`) until domain ownership is proven via verify().
    const scope =
      existingOwn && ownOwner === targetOrganizationId
        ? OWN_SCOPE
        : claimScope(targetOrganizationId);

    const registered = await this.registerWebsite({ ...body, domain }, targetOrganizationId, scope);
    if (body.projectId) {
      await this.startInitialPublicAudit(registered.id, this.quotaService.clampCrawlPageLimit(undefined, tier));
    }
    return registered;
  }

  private async startInitialPublicAudit(websiteId: string, pageLimit: number) {
    try {
      return await this.crawlerService.startCrawlJob(websiteId, { firstAudit: true, pageLimit });
    } catch (error) {
      if (!(error instanceof HttpException) || error.getStatus() !== HttpStatus.TOO_MANY_REQUESTS) {
        this.logger.warn(`Initial public audit could not be queued for website ${websiteId}`);
      }
      return null;
    }
  }

  /** Shared helper for registering an org-scoped website claim or updating an owned website. */
  private async registerWebsite(
    body: { url: string; domain: string; projectId?: string },
    organizationId: string,
    scope: string = claimScope(organizationId),
  ) {
    if (!body.url && !body.domain) {
      throw new BadRequestException('URL or domain is required.');
    }
    const domain = normalizeWebsiteDomain(body.domain || body.url);
    let formattedUrl = (body.url || body.domain).trim();
    if (!formattedUrl.startsWith('http://') && !formattedUrl.startsWith('https://')) {
      formattedUrl = `https://${formattedUrl}`;
    }

    // Keep the token already issued for THIS organization's record: rotating it
    // on re-register would invalidate a DNS record the customer already published.
    const current = await this.prisma.website.findUnique({
      where: websiteKey(domain, scope),
      select: { verificationToken: true, project: { select: { organizationId: true } } },
    });
    const sameOrgCurrent = current && (!current.project?.organizationId || current.project.organizationId === organizationId);
    const token = (sameOrgCurrent ? current?.verificationToken : null) ?? this.securityService.generateVerificationToken(domain);

    let website;
    try {
      website = await this.prisma.website.upsert({
        where: {
          ...websiteKey(domain, scope),
          ...(organizationId ? { OR: [{ projectId: null }, { project: { organizationId } }] } : {}),
        },
        update: { url: formattedUrl, verificationToken: token, ...(body.projectId ? { projectId: body.projectId } : {}) },
        create: { url: formattedUrl, domain, scope, verificationToken: token, isVerified: false, projectId: body.projectId },
      });
    } catch (err: any) {
      if (err?.code === 'P2002') {
        throw new ForbiddenException(`${domain} is already registered to another organization.`);
      }
      throw err;
    }
    return {
      id: website.id,
      domain: website.domain,
      url: website.url,
      scope: website.scope,
      isVerified: website.isVerified,
      verificationToken: token,
      instructions: `Add a DNS TXT record for _growthx-challenge.${website.domain} with value: ${token}`,
    };
  }

  @Post('websites/:id/verify')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Verify customer ownership of a domain via DNS TXT record' })
  @ApiParam({ name: 'id', description: 'Website ID' })
  async verifyDomain(@Req() req: any, @Param('id') id: string) {
    const website = await this.websiteForCaller(req, { id }, 'write');
    const organizationId = website.project!.organizationId;

    const isVerified = await this.securityService.verifyDomainOwnership(website.domain, website.verificationToken || 'verified');

    // Auto-verify is an explicit opt-in, never an inference from NODE_ENV.
    const autoVerify = process.env.ALLOW_UNVERIFIED_DOMAINS === 'true';
    if (isVerified || autoVerify) {
      const promote = async (tx: any) => {
        if (website.scope !== OWN_SCOPE) {
          const existingOwn = await tx.website.findUnique({
            where: websiteKey(website.domain, OWN_SCOPE),
            select: { id: true, isVerified: true, project: { select: { organizationId: true } } },
          });
          if (existingOwn && existingOwn.id !== website.id) {
            if (
              existingOwn.isVerified &&
              existingOwn.project?.organizationId &&
              existingOwn.project.organizationId !== organizationId
            ) {
              throw new ForbiddenException(
                `${website.domain} is already verified by another organization.`,
              );
            }
            // Demote legacy unverified squat or duplicate unverified record so
            // the verified owner atomically takes exclusive OWN_SCOPE ownership.
            await tx.website.update({
              where: { id: existingOwn.id },
              data: { scope: `legacy-unverified:${existingOwn.id}` },
            });
          }
        }
        return tx.website.update({
          where: { id },
          data: { scope: OWN_SCOPE, isVerified: true, verifiedAt: new Date() },
        });
      };

      const updated = this.prisma.$transaction
        ? await this.prisma.$transaction((tx: any) => promote(tx))
        : await promote(this.prisma);

      return { success: true, isVerified: updated.isVerified, message: `Domain ${updated.domain} verified successfully.` };
    }
    return { success: false, isVerified: false, message: 'DNS TXT verification record not found yet. Please allow DNS propagation.' };
  }

  @Post('crawls/start')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Initiate a public crawl for a website attached to the caller’s workspace' })
  @ApiBody({ schema: { type: 'object', properties: { websiteId: { type: 'string' }, domain: { type: 'string' }, maxConcurrency: { type: 'number', example: 10 }, maxDepth: { type: 'number', example: 10 }, useSitemap: { type: 'boolean', example: true } } } })
  async startCrawlJob(@Req() req: any, @Body() body: { websiteId?: string; domain?: string; maxConcurrency?: number; maxDepth?: number; useSitemap?: boolean; pageLimit?: number }) {
    if (!body.websiteId && !body.domain) throw new BadRequestException('websiteId or domain is required');

    const website = body.websiteId
      ? await this.websiteForCaller(req, { id: body.websiteId }, 'write')
      : await this.websiteForCaller(req, { domain: body.domain as string }, 'write');

    await this.assertCrawlCapacity(website.id, website.project!.organizationId);
    const tier = await this.quotaService.resolveTierForOrganization(website.project!.organizationId);
    const pageLimit = this.quotaService.clampCrawlPageLimit(body.pageLimit, tier);
    const { maxConcurrency, maxDepth, useSitemap } = body;
    const jobId = await this.crawlerService.startCrawlJob(website.id, { maxConcurrency, maxDepth, useSitemap, pageLimit });
    return { success: true, jobId, message: 'Crawl job initiated and dispatched to BullMQ distributed workers.' };
  }

  @Post('crawls/preflight-count')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Count discoverable pages (sitemap + homepage) before starting a crawl' })
  async preflightCount(@Req() req: any, @Body() body: { domain?: string }) {
    const raw = (body?.domain ?? '').trim().toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/^www\./, '')
      .replace(/[/?#].*$/, '');
    if (!raw || !raw.includes('.')) {
      throw new BadRequestException('Please enter a valid website domain, e.g. yourwebsite.com');
    }

    const origin = `https://${raw}`;
    assertPublicUrl(origin);

    const freePageLimit = 500;
    let planTier = 'founder_free';
    let planCrawlLimit = freePageLimit;
    try {
      const orgId = req?.organizationId;
      if (orgId) {
        const tier = await this.quotaService.resolveTierForOrganization(orgId);
        planTier = tier;
        planCrawlLimit = this.quotaService.clampCrawlPageLimit(undefined, tier);
      }
    } catch {
      // Fallback to default free tier limits
    }

    let estimatedPages = 1;
    let sitemapCount = 0;
    let homeLinkCount = 0;
    let sampleUrls: string[] = [origin];
    let timedOut = false;

    if (this.discoveryService) {
      const timeoutPromise = new Promise<'TIMEOUT'>((resolve) =>
        setTimeout(() => resolve('TIMEOUT'), 12_000),
      );
      try {
        const result = await Promise.race([
          this.discoveryService.discoverSeeds(origin, { useSitemap: true, maxIndexDepth: 2 }),
          timeoutPromise,
        ]);
        if (result === 'TIMEOUT') {
          timedOut = true;
        } else {
          sitemapCount = result.urls.filter((u) => u.source === 'sitemap').length;
          homeLinkCount = result.urls.filter((u) => u.source === 'homepage').length;
          estimatedPages = Math.max(1, result.urls.length);
          sampleUrls = result.urls.slice(0, 6).map((u) => u.url);
        }
      } catch (err) {
        this.logger.warn(`Preflight page count failed for ${raw}: ${(err as Error).message}`);
      }
    }

    return {
      domain: raw,
      origin,
      estimatedPages,
      sitemapCount,
      homeLinkCount,
      sitemapFound: sitemapCount > 0,
      sampleUrls,
      freePageLimit,
      exceedsFreeLimit: estimatedPages > freePageLimit,
      planTier,
      planCrawlLimit,
      timedOut,
    };
  }

  @Get('crawls/:id')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Retrieve progress, status, and summary metrics for a crawl job' })
  @ApiParam({ name: 'id', description: 'Crawl Job ID' })
  async getCrawlJob(@Req() req: any, @Param('id') id: string) {
    return this.crawlJobForCaller(req, id);
  }

  @Post('crawls/:id/cancel')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Stop an active crawl job' })
  async cancelCrawlJob(@Req() req: any, @Param('id') id: string) {
    await this.crawlJobForCaller(req, id, 'write');
    const cancelled = await this.crawlerService.cancelCrawlJob(id);
    return { success: true, cancelled };
  }

  @Get('websites/:domain/latest-crawl')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Retrieve the most recent crawl job for a domain' })
  @ApiParam({ name: 'domain', description: 'Website Domain' })
  async getLatestCrawlJob(@Req() req: any, @Param('domain') domain: string) {
    const website = await this.websiteForCaller(req, { domain });

    // The newest crawl, unless it finished without reading anything: then the
    // last crawl that did, with the failed attempt described alongside it. A
    // failed re-audit used to replace a good audit on every screen with an
    // empty one. A crawl in progress is still returned (screens poll it for
    // progress), carrying the last completed crawl's figures to show meanwhile.
    // By the record just authorized, not by domain, which other customers'
    // competitor records share.
    const recent = await this.prisma.crawlJob.findMany({
      where: { websiteId: website.id },
      orderBy: { createdAt: 'desc' },
      take: 6,
      include: { website: { select: PUBLIC_WEBSITE_SELECT } },
    });
    let { shown, failedAttempt, lastUsable } = crawlToShow(recent);
    if (!lastUsable && recent.length === 6) {
      // Six failures in a row: look further back for the last good one.
      lastUsable = await this.prisma.crawlJob.findFirst({
        where: { websiteId: website.id, ...USABLE_CRAWL },
        orderBy: { createdAt: 'desc' },
        include: { website: { select: PUBLIC_WEBSITE_SELECT } },
      });
      if (lastUsable && shown && shown.status !== 'PENDING' && shown.status !== 'RUNNING') {
        failedAttempt = shown;
        shown = lastUsable;
      }
    }
    const latest = stripWebsiteSecrets(shown);

    // Respect suppressed INSUFFICIENT_DATA scores: never backfill a fake numeric score
    // when qualityDiagnostics explicitly recorded health.status === 'INSUFFICIENT_DATA'.
    const latestDiagnostics = latest?.qualityDiagnostics as Record<string, any> | null | undefined;
    const isSuppressedScore =
      latestDiagnostics?.scoreBreakdown?.status === 'INSUFFICIENT_DATA' ||
      latestDiagnostics?.summary?.health?.status === 'INSUFFICIENT_DATA';
    if (latest && latest.status === 'COMPLETED' && latest.healthScore === null && !isSuppressedScore) {
      try {
        const uniqueKeys = new Set<string>();
        const calculator = new HealthScoreCalculator(latest.pagesCrawled);
        let cursorId: string | null = null;
        let hasMore = true;
        const batchSize = 10000;

        while (hasMore) {
          const queryOptions: any = {
            where: { crawlJobId: latest.id },
            select: { id: true, severity: true, confidence: true, affectedUrl: true, dedupKey: true, issueType: true },
            take: batchSize,
            orderBy: { id: 'asc' },
          };
          if (cursorId) {
            queryOptions.skip = 1;
            queryOptions.cursor = { id: cursorId };
          }
          const issuesBatch: any[] = await this.prisma.issue.findMany(queryOptions);

          for (const i of issuesBatch) {
            const key = i.dedupKey || `${i.affectedUrl}::${i.issueType}`;
            if (!uniqueKeys.has(key)) {
              uniqueKeys.add(key);
              calculator.addIssue({
                severity: i.severity,
                confidence: i.confidence || 'CONFIRMED',
                affectedUrl: i.affectedUrl,
                issueType: i.issueType,
              });
            }
          }

          if (issuesBatch.length < batchSize) {
            hasMore = false;
          } else {
            cursorId = issuesBatch[issuesBatch.length - 1].id;
          }
        }

        const scoreRes = calculator.getScore();
        latest.healthScore = scoreRes.healthScore;
        latest.uniqueIssuesCount = uniqueKeys.size;
        await this.prisma.crawlJob
          .update({
            where: { id: latest.id },
            data: { healthScore: scoreRes.healthScore, uniqueIssuesCount: uniqueKeys.size },
          })
          .catch(() => {});
      } catch (_err) {}
    }

    // The URL reconciliation stored with a finished crawl is a snapshot of how
    // it was counted then. Counting changed — one page per page rather than one
    // per spelling, files apart — so it is re-read from the crawl's own URL
    // rows, which do not change once the crawl is done. Otherwise a crawl run
    // before the change would keep reporting "72 discovered, 37 not crawled"
    // for a 35-page site it had crawled in full, until someone re-ran it.
    const diagnostics = latest?.qualityDiagnostics as Record<string, unknown> | null | undefined;
    if (latest && latest.status === 'COMPLETED' && diagnostics && typeof diagnostics === 'object' && diagnostics.inventory) {
      try {
        const inventory = await this.urlInventory.metrics(latest.id);
        if (inventory.urlsDiscovered > 0) {
          latest.qualityDiagnostics = { ...diagnostics, inventory } as any;
        }
      } catch {
        // The stored snapshot is still a valid answer.
      }
    }

    if (!latest) return null;
    return {
      ...latest,
      // The newest attempt, when it failed and an older crawl is shown instead.
      latestAttempt: failedAttempt
        ? {
            id: failedAttempt.id,
            status: failedAttempt.status,
            errorMessage: failedAttempt.errorMessage,
            startedAt: failedAttempt.startedAt,
            finishedAt: failedAttempt.finishedAt,
          }
        : null,
      // The last completed crawl's figures, while a newer crawl is under way.
      lastCompleted:
        (latest.status === 'PENDING' || latest.status === 'RUNNING') && lastUsable
          ? {
              id: lastUsable.id,
              pagesCrawled: lastUsable.pagesCrawled,
              pagesDiscovered: lastUsable.pagesDiscovered,
              pageLimit: lastUsable.pageLimit,
              issuesFound: lastUsable.issuesFound,
              healthScore: lastUsable.healthScore,
              finishedAt: lastUsable.finishedAt,
            }
          : null,
    };
  }

  @Get('websites/:domain/crawl-history')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Completed crawls for a domain, oldest first, for trend lines' })
  @ApiParam({ name: 'domain', description: 'Website Domain' })
  async getCrawlHistory(
    @Req() req: any,
    @Param('domain') domain: string,
    @Query('limit') limit?: string,
  ) {
    const website = await this.websiteForCaller(req, { domain });

    // Only finished crawls: a running or failed job has no meaningful page or
    // issue count, and plotting its zeros would draw a cliff that never
    // happened. Ascending so the caller can render it left to right without
    // reversing, and capped so a long-lived site cannot return thousands.
    const take = Math.min(Math.max(parseInt(limit ?? '12', 10) || 12, 2), 60);

    const runs = await this.prisma.crawlJob.findMany({
      where: { websiteId: website.id, status: JobStatus.COMPLETED, finishedAt: { not: null } },
      orderBy: { finishedAt: 'desc' },
      take,
      select: { id: true, pagesCrawled: true, pagesDiscovered: true, issuesFound: true, uniqueIssuesCount: true, healthScore: true, qualityDiagnostics: true, startedAt: true, finishedAt: true },
    });

    return runs.reverse().map((run) => {
      const diagnostics = run.qualityDiagnostics as Record<string, any> | null;
      const summary = diagnostics?.summary;
      const reconciliation = summary?.reconciliation;
      const health = summary?.health ?? diagnostics?.scoreBreakdown;
      return {
        id: run.id,
        pagesCrawled: run.pagesCrawled,
        pagesDiscovered: run.pagesDiscovered,
        issuesFound: run.issuesFound,
        uniqueIssuesCount: run.uniqueIssuesCount,
        healthScore: run.healthScore,
        startedAt: run.startedAt,
        finishedAt: run.finishedAt,
        // Old runs may predate the stored summary. Unknown stays null instead of
        // being inferred from attempts or reported as zero.
        attempted: reconciliation?.attempted ?? run.pagesCrawled,
        readable: reconciliation?.successful ?? null,
        redirected: reconciliation?.redirected ?? null,
        errored: reconciliation?.errored ?? null,
        blocked: reconciliation?.blocked ?? null,
        unreachable: reconciliation?.unreachable ?? null,
        healthPagesScored: health?.pagesScored ?? null,
        healthCoverageRatio: health?.coverageRatio ?? null,
      };
    });
  }

  @Get('crawls/:id/issues')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Get paginated list of Technical SEO issues detected during crawl' })
  @ApiParam({ name: 'id', description: 'Crawl Job ID' })
  @ApiQuery({ name: 'severity', required: false, enum: ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'ALL'] })
  @ApiQuery({ name: 'category', required: false, type: 'string' })
  @ApiQuery({ name: 'confidence', required: false, enum: ['CONFIRMED', 'LIKELY', 'ADVISORY', 'ALL'] })
  @ApiQuery({ name: 'search', required: false, type: 'string' })
  @ApiQuery({ name: 'page', required: false, type: 'number', example: 1 })
  @ApiQuery({ name: 'limit', required: false, type: 'number', example: 50 })
  async getCrawlIssues(
    @Req() req: any,
    @Param('id') id: string,
    @Query('severity') severity?: string,
    @Query('category') category?: string,
    @Query('confidence') confidence?: string,
    @Query('search') search?: string,
    @Query('page') page = '1',
    @Query('limit') limit = '50',
  ) {
    const job = await this.crawlJobForCaller(req, id);
    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.max(1, Math.min(200, parseInt(limit, 10) || 50));
    const skip = (pageNum - 1) * limitNum;

    const where: any = { crawlJobId: id };
    if (severity && severity.toUpperCase() !== 'ALL') where.severity = severity.toUpperCase();
    if (category && category.toUpperCase() !== 'ALL') where.category = category.toUpperCase();
    if (confidence && confidence.toUpperCase() !== 'ALL') where.confidence = confidence.toUpperCase();
    if (search && search.trim()) {
      const q = search.trim();
      where.OR = [
        { affectedUrl: { contains: q, mode: 'insensitive' } },
        { issueType: { contains: q, mode: 'insensitive' } },
        { description: { contains: q, mode: 'insensitive' } },
        { explanation: { contains: q, mode: 'insensitive' } },
      ];
    }

    const [issues, total, severityGroups, categoryGroups, confidenceGroups] = await Promise.all([
      this.prisma.issue.findMany({
        where,
        skip,
        take: limitNum,
        orderBy: [{ severity: 'asc' }, { createdAt: 'desc' }],
        include: {
          page: { select: { url: true, pageType: true, statusCode: true } },
        },
      }),
      this.prisma.issue.count({ where }),
      this.prisma.issue.groupBy({
        by: ['severity'],
        where: { crawlJobId: id },
        _count: { id: true },
      }),
      this.prisma.issue.groupBy({
        by: ['category'],
        where: { crawlJobId: id },
        _count: { id: true },
      }),
      this.prisma.issue.groupBy({
        by: ['confidence'],
        where: { crawlJobId: id },
        _count: { id: true },
      }),
    ]);

    const countsBySeverity: Record<string, number> = { CRITICAL: 0, HIGH: 0, MEDIUM: 0, LOW: 0 };
    for (const g of severityGroups) {
      if (g.severity) countsBySeverity[g.severity] = g._count.id;
    }

    const countsByCategory: Record<string, number> = {};
    for (const g of categoryGroups) {
      if (g.category) countsByCategory[g.category] = g._count.id;
    }

    const countsByConfidence: Record<string, number> = { CONFIRMED: 0, LIKELY: 0, ADVISORY: 0 };
    for (const g of confidenceGroups) {
      if (g.confidence) countsByConfidence[g.confidence] = g._count.id;
    }

    const totalFindings = job.issuesFound || Object.values(countsBySeverity).reduce((a, b) => a + b, 0);

    return {
      data: issues,
      meta: {
        total,
        page: pageNum,
        limit: limitNum,
        totalPages: Math.ceil(total / limitNum),
        totalFindings,
        uniqueOpenIssues: job.uniqueIssuesCount || totalFindings,
        resolvedIssues: job.resolvedIssuesCount || 0,
        healthScore: job.healthScore ?? null,
        countsBySeverity,
        countsByCategory,
        countsByConfidence,
        qualityDiagnostics: job.qualityDiagnostics ?? null,
      },
    };
  }

  @Get('crawls/:id/pages')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Get paginated list of Pages crawled and their performance metrics' })
  @ApiParam({ name: 'id', description: 'Crawl Job ID' })
  @ApiQuery({ name: 'page', required: false, type: 'number', example: 1 })
  @ApiQuery({ name: 'limit', required: false, type: 'number', example: 50 })
  async getCrawlPages(
    @Req() req: any,
    @Param('id') id: string,
    @Query('page') page = '1',
    @Query('limit') limit = '50'
  ) {
    await this.crawlJobForCaller(req, id);
    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.max(1, Math.min(200, parseInt(limit, 10) || 50));
    const skip = (pageNum - 1) * limitNum;

    const where: any = { crawlJobId: id };

    const [pages, total] = await Promise.all([
      this.prisma.page.findMany({ 
        where, 
        skip, 
        take: limitNum, 
        orderBy: { crawledAt: 'desc' },
        include: { performance: true }
      }),
      this.prisma.page.count({ where }),
    ]);

    return { data: pages, meta: { total, page: pageNum, limit: limitNum, totalPages: Math.ceil(total / limitNum) } };
  }

  /**
   * Every URL this crawl knows about, and what became of each one.
   *
   * The dashboard's totals are sums over these rows, so a reader who does not
   * believe a number can page through the URLs behind it. That is the point of
   * the endpoint: the old surface could report "32 of 32, 100%" with no way to
   * ask which 32, and a coverage figure nobody can audit is a claim rather than
   * a measurement.
   */
  @Get('crawls/:id/urls')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'The crawl URL inventory: every discovered URL, its sources and its outcome' })
  @ApiParam({ name: 'id', description: 'Crawl Job ID' })
  @ApiQuery({ name: 'page', required: false, type: 'number', example: 1 })
  @ApiQuery({ name: 'limit', required: false, type: 'number', example: 50 })
  @ApiQuery({ name: 'state', required: false, description: 'PENDING | IN_PROGRESS | DONE | SKIPPED | FAILED' })
  @ApiQuery({ name: 'source', required: false, description: 'sitemap | internal_link | javascript_dom | seed | ...' })
  @ApiQuery({ name: 'reason', required: false, description: 'Exclusion reason, e.g. robots_blocked' })
  async getCrawlUrls(
    @Req() req: any,
    @Param('id') id: string,
    @Query('page') page = '1',
    @Query('limit') limit = '50',
    @Query('state') state?: string,
    @Query('source') source?: string,
    @Query('reason') reason?: string,
  ) {
    await this.crawlJobForCaller(req, id);
    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.max(1, Math.min(200, parseInt(limit, 10) || 50));

    const where: any = { crawlJobId: id };
    if (state) where.state = state.toUpperCase();
    if (source) where.sources = { has: source };
    if (reason) where.reason = reason;

    const [rows, total] = await Promise.all([
      this.prisma.crawlFrontier.findMany({
        where,
        skip: (pageNum - 1) * limitNum,
        take: limitNum,
        orderBy: [{ discoveredAt: 'asc' }],
        select: {
          url: true,
          normalizedUrl: true,
          state: true,
          reason: true,
          sources: true,
          discoverySource: true,
          sourceUrl: true,
          httpStatus: true,
          contentType: true,
          indexability: true,
          canonicalUrl: true,
          redirectTarget: true,
          robotsAllowed: true,
          rendered: true,
          depth: true,
          attempts: true,
          discoveredAt: true,
          queuedAt: true,
          crawledAt: true,
        },
      }),
      this.prisma.crawlFrontier.count({ where }),
    ]);

    return {
      data: rows.map((row) => ({
        ...row,
        // A row written before `sources` existed still knows the one source it
        // was created with.
        sources: row.sources.length > 0 ? row.sources : [row.discoverySource],
        crawlStatus: row.state === 'DONE' ? 'crawled' : row.state === 'FAILED' ? 'failed' : row.state === 'SKIPPED' ? 'excluded' : 'not_crawled',
        // Stored on `reason`; named for what it means to a reader.
        exclusionReason: row.state === 'DONE' ? null : row.reason || 'queued',
      })),
      meta: { total, page: pageNum, limit: limitNum, totalPages: Math.ceil(total / limitNum) },
    };
  }

  @Get('crawls/:id/urls/reconciliation')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Crawl reconciliation: discovered, crawled and not-crawled with reasons, which must balance' })
  @ApiParam({ name: 'id', description: 'Crawl Job ID' })
  async getCrawlReconciliation(@Req() req: any, @Param('id') id: string) {
    await this.crawlJobForCaller(req, id);
    const metrics = await this.urlInventory.metrics(id);
    return {
      ...metrics,
      // Stated rather than assumed, so a caller can assert it.
      balances: metrics.urlsCrawled + metrics.notCrawled === metrics.urlsDiscovered,
      coveragePercent: metrics.urlsDiscovered > 0 ? Math.round((metrics.urlsCrawled / metrics.urlsDiscovered) * 1000) / 10 : null,
    };
  }

  @Get('crawls/:id/graph')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Retrieve directed internal link graph, crawl depth, and orphan page report' })
  @ApiParam({ name: 'id', description: 'Crawl Job ID' })
  async getGraphReport(@Req() req: any, @Param('id') id: string) {
    await this.crawlJobForCaller(req, id);
    return this.graphService.generateGraphReport(id, { persistIssues: false });
  }

  @Get('crawls/:id/diff')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Compare this crawl job against a previous audit report to see new vs resolved issues' })
  @ApiParam({ name: 'id', description: 'Current Crawl Job ID' })
  @ApiQuery({ name: 'compareWith', required: true, description: 'Previous Crawl Job ID' })
  async getCrawlDiff(@Req() req: any, @Param('id') id: string, @Query('compareWith') compareWith: string) {
    if (!compareWith) throw new BadRequestException('compareWith parameter is required');
    // Both sides, or the diff becomes a read of someone else's audit through
    // the query string.
    await this.crawlJobForCaller(req, id);
    await this.crawlJobForCaller(req, compareWith);
    return this.historyService.compareCrawlJobs(id, compareWith);
  }

  @Post('issues/:id/analyze')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Trigger AI explanation (Why it matters, SEO/Business impact, Priority)' })
  @ApiParam({ name: 'id', description: 'Issue ID' })
  async analyzeIssue(@Req() req: any, @Param('id') id: string) {
    const { organizationId } = await this.issueForCaller(req, id, 'write');
    const result = await this.aiService.analyzeIssue(id, organizationId);
    // Charged only once the analysis actually came back.
    return result;
  }

  @Post('issues/:id/autofix')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Generate code snippet / text patch for an automated fix (Pro plan)' })
  @ApiParam({ name: 'id', description: 'Issue ID' })
  async generateAutoFix(@Req() req: any, @Param('id') id: string) {
    const { organizationId } = await this.issueForCaller(req, id, 'write');
    const result = await this.autoFixService.generateFixPatch(id, organizationId);
    return result;
  }

  /**
   * Everything the fix modal shows: the page's real current state, the patch
   * written from its own content, the file to edit, and which surface the fix
   * changes. Separate from `autofix` because it also reads the repository and
   * the page's stored schemas, which the patch generator has no view of.
   */
  @Post('issues/:id/fix-preview')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Real before/after, file location and evidence type for an issue fix' })
  @ApiParam({ name: 'id', description: 'Issue ID' })
  async fixPreview(@Req() req: any, @Param('id') id: string) {
    const { organizationId } = await this.issueForCaller(req, id, 'write');
    return this.fixPreviewService.buildPreview(id, organizationId);
  }

  @Post('issues/:id/approve')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Approve an AI patch and ship it to the customer repo (Pro plan)' })
  @ApiParam({ name: 'id', description: 'Issue ID' })
  @ApiBody({ schema: { type: 'object', properties: { userId: { type: 'string', example: 'user_123' } } } })
  async approveFix(@Req() req: any, @Param('id') id: string) {
    // Ships a change to the customer's repository: owners and admins only.
    await this.issueForCaller(req, id, 'manage');
    // The approver is whoever is signed in — never a user id from the body,
    // which let a caller record the approval under someone else's name.
    return this.autoFixService.approveAndExecuteFix(id, req.user.userId);
  }

  @Throttle({ sustained: { limit: 30, ttl: 60_000 } })
  @Post('webhooks/crawl-trigger')
  @ApiOperation({ summary: 'Webhook endpoint to trigger automated crawl upon CI/CD deployment or sitemap change' })
  @ApiBody({ schema: { type: 'object', properties: { domain: { type: 'string', example: 'growthx.ai' }, secret: { type: 'string' } } } })
  async triggerWebhook(@Body() body: { domain: string; secret?: string }) {
    if (!body.domain) throw new BadRequestException('domain parameter is required');
    const result = await this.schedulerService.handleWebhookTrigger(body.domain, body.secret);
    // One answer for every refusal — unknown site, unverified, no secret, wrong
    // secret — so an unauthenticated caller learns nothing about which domains
    // are registered, and a CI job sees a real failure status, not a 200.
    if (!result.success) throw new UnauthorizedException('Invalid webhook credentials.');
    return result;
  }

  @Post('projects/:projectId/verification/run')
  // Had no guard at all, and the membership check below swallowed its own
  // failure: anyone could run or read verification for any project.
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Run live re-crawl verification pipeline and generate signed certificate' })
  @ApiParam({ name: 'projectId', description: 'Project ID' })
  async runVerification(
    @Req() req: any,
    @Param('projectId') projectId: string,
    @Body() body: { issueIds?: string[]; urls?: string[]; sprintWeek?: number },
  ) {
    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: { organizationId: true },
    });
    if (!project) throw new NotFoundException('Project not found');

    const orgId = project.organizationId;
    await this.orgContext.assertCanWrite(req.user?.userId, orgId);

    return this.verificationEngine.runVerification(orgId, projectId, body);
  }

  @Get('projects/:projectId/verification/latest')
  // Had no guard at all, and the membership check below swallowed its own
  // failure: anyone could run or read verification for any project.
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Get latest verification certificate for project' })
  @ApiParam({ name: 'projectId', description: 'Project ID' })
  async getLatestVerification(@Req() req: any, @Param('projectId') projectId: string) {
    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: { organizationId: true },
    });
    if (!project) throw new NotFoundException('Project not found');

    const orgId = project.organizationId;
    await this.orgContext.assertMembership(req.user?.userId, orgId);

    return this.verificationEngine.getLatestCertificate(orgId, projectId);
  }

  @Get('crawl/:jobId/pages/:pageId/xray')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Page X-Ray: Raw vs JS-Rendered HTML diff, schemas, and internal link equity' })
  async getPageXray(
    @Req() req: any,
    @Param('jobId') jobId: string,
    @Param('pageId') pageId: string,
  ) {
    await this.crawlJobForCaller(req, jobId, 'read');

    const page = await this.prisma.page.findFirst({
      where: { id: pageId, crawlJobId: jobId },
      select: {
        id: true,
        url: true,
        finalUrl: true,
        statusCode: true,
        responseTimeMs: true,
        contentType: true,
        title: true,
        metaDescription: true,
        canonicalUrl: true,
        robotsMeta: true,
        h1: true,
        h2: true,
        pageType: true,
        wordCount: true,
        jsRequired: true,
        discoverySource: true,
        blockedSuspected: true,
        indexability: true,
        indexabilityReason: true,
        statusChain: true,
        rawHtml: true,
        renderedHtml: true,
        schemas: {
          select: { id: true, schemaType: true, isValid: true, validationErrors: true, rawJson: true },
        },
        issues: {
          select: {
            id: true,
            issueType: true,
            severity: true,
            category: true,
            description: true,
            recommendation: true,
            evidence: true,
            status: true,
          },
        },
      },
    });
    if (!page) throw new NotFoundException('Page not found in this crawl');

    const [incomingLinks, outgoingLinks, graphNode] = await Promise.all([
      this.prisma.link.findMany({
        where: { targetUrl: page.url, linkType: 'INTERNAL', sourcePage: { crawlJobId: jobId } },
        select: { anchorText: true, sourcePage: { select: { url: true, title: true } } },
        take: 25,
      }).catch(() => []),
      this.prisma.link.findMany({
        where: { sourcePageId: page.id, linkType: 'INTERNAL' },
        select: { targetUrl: true, anchorText: true, isNofollow: true },
        take: 25,
      }).catch(() => []),
      this.prisma.internalGraph.findFirst({
        where: { crawlJobId: jobId, targetUrl: page.url },
        select: { crawlDepth: true, linkEquityScore: true },
      }).catch(() => null),
    ]);

    const rawSummary = extractHtmlSnapshotSummary(page.rawHtml, page.url);
    const renderedSummary = extractHtmlSnapshotSummary(page.renderedHtml, page.url);
    const { rawHtml: _raw, renderedHtml: _rendered, ...safePage } = page;

    return {
      page: safePage,
      rawSummary,
      renderedSummary,
      hasRawSnapshot: Boolean(page.rawHtml),
      hasRenderedSnapshot: Boolean(page.renderedHtml),
      clickDepth: graphNode?.crawlDepth ?? null,
      linkEquityScore: graphNode?.linkEquityScore ?? null,
      incomingLinksCount: incomingLinks.length,
      outgoingLinksCount: outgoingLinks.length,
      incomingLinks: incomingLinks.map((l) => ({
        fromUrl: l.sourcePage.url,
        fromTitle: l.sourcePage.title,
        anchorText: l.anchorText,
      })),
      outgoingLinks,
    };
  }

  @Get('crawl/:jobId/ai-readiness')
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'AI Search & LLM Crawler Readiness + Click-Depth Link Equity Summary' })
  async getAiReadiness(@Req() req: any, @Param('jobId') jobId: string) {
    const job = await this.crawlJobForCaller(req, jobId, 'read');
    const domain = job.website.domain;
    const origin = `https://${domain}`;

    const [pages, schemaRows, graphRows, robotsResult, llmsResult] = await Promise.all([
      this.prisma.page.findMany({
        where: { crawlJobId: jobId },
        select: {
          id: true,
          url: true,
          title: true,
          metaDescription: true,
          pageType: true,
          statusCode: true,
          wordCount: true,
          jsRequired: true,
          indexability: true,
        },
      }),
      this.prisma.schema.findMany({
        where: { page: { crawlJobId: jobId } },
        select: { schemaType: true, isValid: true, pageId: true },
      }).catch(() => []),
      this.prisma.internalGraph.findMany({
        where: { crawlJobId: jobId },
        select: { targetUrl: true, crawlDepth: true, linkEquityScore: true },
      }).catch(() => []),
      safePublicFetch(`${origin}/robots.txt`, {
        headers: { 'User-Agent': 'ReigelBot/1.0 (+https://reigel.in/bot)' },
        timeoutMs: 5000,
        maxBytes: 256 * 1024,
      })
        .then(async (r) => ({ status: r.status, text: r.ok ? await r.text() : null }))
        .catch(() => ({ status: 0, text: null })),
      safePublicFetch(`${origin}/llms.txt`, {
        headers: { 'User-Agent': 'ReigelBot/1.0 (+https://reigel.in/bot)' },
        timeoutMs: 5000,
        maxBytes: 256 * 1024,
      })
        .then(async (r) => ({
          exists: r.ok,
          status: r.status,
          preview: r.ok ? (await r.text()).slice(0, 1200) : null,
        }))
        .catch(() => ({ exists: false, status: 0, preview: null })),
    ]);

    const aiBots = parseAiBotsFromRobotsTxt(robotsResult.text);
    const indexablePages = pages.filter((p) => p.statusCode === 200 && p.indexability !== 'NOT_INDEXABLE');
    const jsDependentPages = indexablePages.filter((p) => p.jsRequired);
    const jsBlindnessPct =
      indexablePages.length > 0 ? Math.round((jsDependentPages.length / indexablePages.length) * 100) : 0;

    // Schema coverage by type
    const schemaByTypeMap = new Map<string, { type: string; pages: Set<string>; validCount: number; invalidCount: number }>();
    for (const s of schemaRows) {
      const entry = schemaByTypeMap.get(s.schemaType) ?? {
        type: s.schemaType,
        pages: new Set<string>(),
        validCount: 0,
        invalidCount: 0,
      };
      entry.pages.add(s.pageId);
      if (s.isValid) entry.validCount++;
      else entry.invalidCount++;
      schemaByTypeMap.set(s.schemaType, entry);
    }
    const schemaCoverage = Array.from(schemaByTypeMap.values())
      .map((e) => ({
        type: e.type,
        pageCount: e.pages.size,
        validCount: e.validCount,
        invalidCount: e.invalidCount,
      }))
      .sort((a, b) => b.pageCount - a.pageCount);

    // Click-depth funnel & top/starved authority pages
    const bestGraphByUrl = new Map<string, { depth: number; equity: number }>();
    for (const g of graphRows) {
      const prev = bestGraphByUrl.get(g.targetUrl);
      const depth = g.crawlDepth ?? 4;
      const equity = g.linkEquityScore ?? 1.0;
      if (!prev || depth < prev.depth) {
        bestGraphByUrl.set(g.targetUrl, { depth, equity });
      }
    }

    const depthBuckets = { depth0: 0, depth1: 0, depth2: 0, depth3: 0, depth4Plus: 0, unreached: 0 };
    const moneyTypes = new Set(['HOME', 'PRODUCT', 'SERVICE', 'PRICING', 'LOCATION', 'CATEGORY']);
    const equityPages: Array<{ url: string; title: string | null; pageType: string; depth: number | null; equity: number; isMoney: boolean }> = [];

    for (const p of indexablePages) {
      let isRoot = false;
      try {
        const pathname = new URL(p.url).pathname;
        isRoot = pathname === '/' || pathname === '';
      } catch {
        isRoot = false;
      }
      const g = bestGraphByUrl.get(p.url);
      const depth = isRoot ? 0 : g ? g.depth : null;
      if (depth === 0) depthBuckets.depth0++;
      else if (depth === 1) depthBuckets.depth1++;
      else if (depth === 2) depthBuckets.depth2++;
      else if (depth === 3) depthBuckets.depth3++;
      else if (depth != null && depth >= 4) depthBuckets.depth4Plus++;
      else depthBuckets.unreached++;

      equityPages.push({
        url: p.url,
        title: p.title,
        pageType: p.pageType || 'OTHER',
        depth,
        equity: g?.equity ?? (isRoot ? 1.5 : 0.15),
        isMoney: moneyTypes.has((p.pageType || '').toUpperCase()),
      });
    }

    const nonUtilityEquityPages = equityPages.filter((p) => !isLegalOrUtilityPage(p.url, p.pageType));
    const authorityPool = nonUtilityEquityPages.length > 0 ? nonUtilityEquityPages : equityPages;
    const topAuthorityPages = [...authorityPool].sort((a, b) => b.equity - a.equity).slice(0, 8);
    const starvedMoneyPages = nonUtilityEquityPages
      .filter((p) => p.isMoney && (p.depth === null || p.depth >= 3 || p.equity < 0.6))
      .sort((a, b) => a.equity - b.equity)
      .slice(0, 8);

    return {
      domain,
      robotsTxtFound: robotsResult.status === 200,
      aiBots,
      llmsTxt: {
        exists: llmsResult.exists,
        status: llmsResult.status,
        preview: llmsResult.preview,
        generatedTemplate: generateLlmsTxt(domain, pages),
      },
      jsBlindness: {
        totalIndexable: indexablePages.length,
        jsDependentCount: jsDependentPages.length,
        blindnessPct: jsBlindnessPct,
      },
      schemaCoverage,
      architecture: {
        depthBuckets,
        topAuthorityPages,
        starvedMoneyPages,
      },
    };
  }

  /**
   * Renders a public URL using headless Playwright Chromium (with SSRF guard)
   * and returns the fully hydrated DOM HTML so the Visual Before/After Preview
   * can display and live-patch client-side React/Vite/Next.js SPAs at 100% fidelity.
   */
  @Get('crawl/render-snapshot')
  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @ApiOperation({ summary: 'Render a public webpage via Playwright for Visual Before/After Preview' })
  @ApiQuery({ name: 'url', required: true, type: String })
  async getRenderedVisualSnapshot(@Req() req: any, @Query('url') rawUrl: string) {
    const trimmed = (rawUrl || '').trim();
    if (!trimmed || !/^https?:\/\//i.test(trimmed)) {
      throw new BadRequestException('A valid http(s) URL is required.');
    }
    assertPublicUrl(trimmed);
    if (req?.organizationId && req?.user?.userId) {
      await this.orgContext.assertCanWrite(req.user.userId, req.organizationId);
    }

    const result = await this.fetcherService.fetchPage(trimmed, true);
    if (!result.html || result.statusCode >= 400) {
      throw new HttpException(
        result.errorMessage || `Could not render URL (HTTP ${result.statusCode || 502}).`,
        HttpStatus.BAD_GATEWAY,
      );
    }

    return {
      url: result.finalUrl || trimmed,
      engine: result.engine,
      statusCode: result.statusCode,
      html: result.html.slice(0, 1_500_000),
    };
  }
}

/** The form a website's domain is stored and looked up under. */
function normalizeWebsiteDomain(input?: string): string {
  return (input ?? '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/[/?#].*$/, '');
}
