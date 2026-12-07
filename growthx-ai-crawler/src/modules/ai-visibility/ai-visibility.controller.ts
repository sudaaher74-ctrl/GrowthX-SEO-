import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  Req,
  Res,
  UseGuards,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { Response } from 'express';
import { AiVisibilityService } from './ai-visibility.service';
import { PromptEngineService } from './prompt-engine.service';
import { PrismaService } from '../../database/prisma.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { VisibilityWorkflowService } from './visibility-workflow.service';
import { AiVisibilityInsightsService } from './ai-visibility-insights.service';
import { SubscriptionQuotaService } from '../organizations/subscription-quota.service';
import { OPENED_PAGE, pageOutcome } from '../crawler/page-outcome';
import { PAGE_TYPE_LABELS } from '../crawler/page-type';

@Controller(['api/projects/:projectId/ai-visibility', 'projects/:projectId/ai-visibility'])
@UseGuards(JwtAuthGuard)
export class AiVisibilityController {
  constructor(
    private readonly aiVisibilityService: AiVisibilityService,
    private readonly promptEngineService: PromptEngineService,
    private readonly prisma: PrismaService,
    private readonly workflow: VisibilityWorkflowService,
    private readonly quotaService: SubscriptionQuotaService,
    @Optional() private readonly insightsService?: AiVisibilityInsightsService,
  ) {}

  @Get('journey')
  getJourney(@Param('projectId') projectId: string) {
    return this.workflow.read(projectId);
  }

  @Post('journey')
  async prepareJourney(@Req() _req: any, @Param('projectId') projectId: string) {
    const tier = await this.quotaService.resolveTierForProject(projectId);
    await this.quotaService.assertAiVisibilityQuota(projectId, tier);
    return this.workflow.prepare(projectId);
  }

  @Post('journey/:journeyId/check')
  async checkJourney(@Req() _req: any, @Param('projectId') projectId: string, @Param('journeyId') journeyId: string, @Body('brief') brief?: unknown) {
    const tier = await this.quotaService.resolveTierForProject(projectId);
    await this.quotaService.assertAiVisibilityQuota(projectId, tier);
    return this.workflow.check(projectId, journeyId, brief);
  }

  @Get()
  async getVisibilityReport(
    @Param('projectId') projectId: string,
    @Query('days') days?: string,
  ) {
    const daysNum = days ? parseInt(days, 10) : 28;
    return this.aiVisibilityService.getReport(projectId, daysNum);
  }

  @Get('settings')
  async getSettings(@Param('projectId') projectId: string) {
    let settings = await this.prisma.aiVisibilitySettings.findUnique({
      where: { projectId },
    });

    if (!settings) {
      settings = await this.prisma.aiVisibilitySettings.create({
        data: {
          projectId,
          enabledModels: ['GEMINI', 'OPENAI', 'PERPLEXITY'],
          targetCountry: 'IN',
          targetCity: null,
          targetLanguages: ['en'],
        },
      });
    }

    return settings;
  }

  @Patch('settings')
  async updateSettings(
    @Param('projectId') projectId: string,
    @Body() body: {
      targetCountry?: string;
      targetCity?: string;
      targetLanguages?: string[];
      enabledModels?: string[];
      useOpenRouter?: boolean;
    },
  ) {
    const validLanguages = ['en', 'hi', 'hinglish', 'mr'];
    const sanitizedLanguages = body.targetLanguages
      ? body.targetLanguages.filter((l) => validLanguages.includes(l.toLowerCase()))
      : undefined;

    return this.prisma.aiVisibilitySettings.upsert({
      where: { projectId },
      create: {
        projectId,
        targetCountry: body.targetCountry?.trim() || 'IN',
        targetCity: body.targetCity?.trim() || null,
        targetLanguages: sanitizedLanguages && sanitizedLanguages.length > 0 ? sanitizedLanguages : ['en'],
        enabledModels: body.enabledModels || ['GEMINI', 'OPENAI', 'PERPLEXITY'],
        useOpenRouter: Boolean(body.useOpenRouter),
      },
      update: {
        ...(body.targetCountry !== undefined ? { targetCountry: body.targetCountry.trim() } : {}),
        ...(body.targetCity !== undefined ? { targetCity: body.targetCity ? body.targetCity.trim() : null } : {}),
        ...(sanitizedLanguages ? { targetLanguages: sanitizedLanguages } : {}),
        ...(body.enabledModels ? { enabledModels: body.enabledModels } : {}),
        ...(body.useOpenRouter !== undefined ? { useOpenRouter: body.useOpenRouter } : {}),
      },
    });
  }

  @Post('sweep')
  async runSweep(@Req() _req: any, @Param('projectId') projectId: string) {
    const tier = await this.quotaService.resolveTierForProject(projectId);
    await this.quotaService.assertAiVisibilityQuota(projectId, tier);
    return this.aiVisibilityService.runScanForProject(projectId);
  }

  @Get('unified')
  async getUnifiedIntelligence(@Param('projectId') projectId: string) {
    return this.aiVisibilityService.getUnifiedIntelligence(projectId);
  }

  @Get('citations')
  async getCitations(@Param('projectId') projectId: string) {
    return this.aiVisibilityService.getCitationsIntelligence(projectId);
  }

  @Get('root-cause')
  async getRootCause(@Param('projectId') projectId: string) {
    return this.aiVisibilityService.getRootCauseAnalysis(projectId);
  }

  @Get('actions')
  async getActions(@Param('projectId') projectId: string) {
    return this.aiVisibilityService.getAiActions(projectId);
  }

  @Get('insights')
  async getInsights(@Param('projectId') projectId: string) {
    if (!this.insightsService) throw new ServiceUnavailableException('AI Visibility insights service unavailable.');
    return this.insightsService.getInsights(projectId);
  }

  @Post('insights')
  async generateInsights(
    @Param('projectId') projectId: string,
    @Body('question') question?: string,
    @Body('forceRefresh') forceRefresh?: boolean,
  ) {
    if (!this.insightsService) throw new ServiceUnavailableException('AI Visibility insights service unavailable.');
    return this.insightsService.getInsights(projectId, {
      question,
      forceRefresh: Boolean(forceRefresh) || Boolean(question?.trim()),
    });
  }

  @Post('insights/pdf')
  async exportInsightsPdf(
    @Param('projectId') projectId: string,
    @Req() req: any,
    @Res() res: Response,
  ) {
    if (!this.insightsService) throw new ServiceUnavailableException('AI Visibility insights service unavailable.');
    const { buffer, filename } = await this.insightsService.exportPdf(projectId, req?.organizationId);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Length', String(buffer.length));
    res.send(buffer);
  }

  @Get('prompts')
  async listPrompts(@Param('projectId') projectId: string) {
    const prompts = await this.prisma.aiVisibilityPrompt.findMany({
      where: { projectId },
      orderBy: { createdAt: 'desc' },
    });

    const latestScan = await this.prisma.aiVisibilityScan.findFirst({
      where: { projectId, status: 'COMPLETED' },
      orderBy: { createdAt: 'desc' },
    });

    const responses = latestScan
      ? await this.prisma.aiVisibilityResponse.findMany({
          where: { scanRun: { scanId: latestScan.id } },
          include: { analysis: true, mentions: true, scanRun: true },
        })
      : [];

    const responsesByPrompt = new Map<string, typeof responses>();
    for (const r of responses) {
      if (!responsesByPrompt.has(r.promptId)) {
        responsesByPrompt.set(r.promptId, []);
      }
      responsesByPrompt.get(r.promptId)!.push(r);
    }

    return prompts.map((p) => {
      const promptResponses = responsesByPrompt.get(p.id) || [];
      const latestChecks = promptResponses.map((r) => {
        const competitors = r.mentions
          .filter((m) => !m.isCustomer)
          .map((m) => m.brandName);

        return {
          assistant: r.scanRun?.provider || r.provider,
          checkedAt: r.createdAt.toISOString(),
          cited: Boolean(r.analysis?.brandMentioned),
          position: r.analysis?.brandPosition || null,
          citedUrl: null,
          competitorsCited: competitors,
          error: r.errorMessage,
          model: r.model,
          answerExcerpt: r.rawResponse ? r.rawResponse.slice(0, 160) : null,
        };
      });

      return {
        id: p.id,
        text: p.text,
        category: p.category,
        cluster: p.category,
        intent: p.journeyStage || null,
        sourceQuery: p.sourceQuery || null,
        estimatedVolume: null,
        isActive: p.isActive,
        latestChecks,
      };
    });
  }

  @Get('suggested-prompts-from-gsc')
  async getSuggestedPromptsFromGsc(
    @Req() _req: any,
    @Param('projectId') projectId: string,
  ) {
    const tier = await this.quotaService.resolveTierForProject(projectId);
    return this.promptEngineService.suggestPromptsFromGsc(projectId, tier);
  }

  @Post('prompts/from-suggestions')
  async addPromptsFromSuggestions(
    @Req() _req: any,
    @Param('projectId') projectId: string,
    @Body('prompts') prompts: Array<{
      text: string;
      category?: string;
      journeyStage?: string;
      sourceQuery?: string;
    }>,
  ) {
    const tier = await this.quotaService.resolveTierForProject(projectId);
    return this.promptEngineService.addPromptsFromSuggestions(projectId, prompts, tier);
  }

  @Get('questions')
  async getQuestions(@Param('projectId') projectId: string) {
    return this.aiVisibilityService.getQuestionAnalysis(projectId);
  }

  @Get('questions/suggestions')
  async getQuestionSuggestions(@Param('projectId') projectId: string) {
    return this.aiVisibilityService.getQuestionSuggestions(projectId);
  }

  @Post('prompts')
  async addPrompts(
    @Req() _req: any,
    @Param('projectId') projectId: string,
    @Body('prompts') prompts: { text: string; cluster?: string; category?: string; sourceQuery?: string }[],
  ) {
    if (!Array.isArray(prompts)) return { added: 0 };
    const tier = await this.quotaService.resolveTierForProject(projectId);
    await this.quotaService.assertPromptQuota(projectId, tier, prompts.length);
    for (const p of prompts) {
      await this.prisma.aiVisibilityPrompt.create({
        data: {
          projectId,
          text: p.text,
          category: p.category || p.cluster || 'Custom',
          sourceQuery: p.sourceQuery?.trim() || null,
        },
      });
    }
    return { added: prompts.length };
  }

  @Post('prompts/generate')
  async generatePrompts(
    @Param('projectId') projectId: string,
    @Body('overwrite') overwrite?: boolean,
  ) {
    return this.promptEngineService.generatePromptsForProject(projectId, Boolean(overwrite));
  }

  @Patch('prompts/:promptId')
  async updatePrompt(
    @Param('projectId') projectId: string,
    @Param('promptId') promptId: string,
    @Body() body: { isActive?: boolean; text?: string; category?: string },
  ) {
    const existing = await this.prisma.aiVisibilityPrompt.findFirst({
      where: { id: promptId, projectId },
    });
    if (!existing) throw new NotFoundException(`Prompt ${promptId} not found`);

    return this.prisma.aiVisibilityPrompt.update({
      where: { id: promptId },
      data: {
        ...(typeof body.isActive === 'boolean' ? { isActive: body.isActive } : {}),
        ...(body.text ? { text: body.text } : {}),
        ...(body.category ? { category: body.category } : {}),
      },
    });
  }

  @Delete('prompts/:promptId')
  async deletePrompt(
    @Param('projectId') projectId: string,
    @Param('promptId') promptId: string,
  ) {
    const existing = await this.prisma.aiVisibilityPrompt.findFirst({
      where: { id: promptId, projectId },
    });
    if (!existing) throw new NotFoundException(`Prompt ${promptId} not found`);

    await this.prisma.aiVisibilityPrompt.delete({
      where: { id: promptId },
    });

    return { success: true };
  }

  @Get('competitors')
  async listCompetitors(@Param('projectId') projectId: string) {
    const competitors = await this.prisma.competitorDomain.findMany({
      where: { projectId },
      orderBy: { createdAt: 'asc' },
      include: {
        website: {
          select: {
            crawlJobs: {
              orderBy: { createdAt: 'desc' },
              take: 5,
              select: {
                id: true,
                status: true,
                healthScore: true,
                pagesCrawled: true,
                errorMessage: true,
                finishedAt: true,
              },
            },
          },
        },
      },
    });

    return Promise.all(
      competitors.map(async ({ website, ...comp }) => {
        const jobs = website?.crawlJobs ?? [];
        const latest = jobs[0] ?? null;
        const completed =
          jobs.find((job) => job.status === 'COMPLETED' && job.pagesCrawled > 0) ??
          jobs.find((job) => job.status === 'COMPLETED') ??
          null;
        const openedCount = completed
          ? await this.prisma.page.count({ where: { crawlJobId: completed.id, ...OPENED_PAGE } })
          : undefined;

        return {
          ...comp,
          crawlStatus: latest?.status,
          crawlError: latest?.status === 'FAILED' ? latest.errorMessage ?? 'Crawl failed' : null,
          healthScore: completed?.healthScore ?? null,
          pagesCrawled: openedCount,
          rating: comp.localRating ?? null,
          reviewCount: comp.localReviewCount ?? null,
        };
      }),
    );
  }

  /**
   * Website coverage for the Battleground panel. This path is called by the
   * frontend directly; returning real crawl data here avoids a 404 and keeps
   * unmeasured or WAF-refused pages distinct from healthy opened pages.
   */
  @Get('competitors/websites')
  async listCompetitorWebsites(@Param('projectId') projectId: string) {
    const [project, ownWebsite, competitors] = await Promise.all([
      this.prisma.project.findUnique({
        where: { id: projectId },
        select: { name: true },
      }),
      this.prisma.website.findFirst({
        where: { projectId },
        select: { id: true, domain: true, crawlJobs: {
          orderBy: { createdAt: 'desc' },
          take: 5,
          include: { _count: { select: { pages: true } } },
        } },
      }),
      this.prisma.competitorDomain.findMany({
        where: { projectId },
        orderBy: { createdAt: 'asc' },
        take: 20,
        select: { id: true, domain: true, name: true, label: true, localRating: true, localReviewCount: true,
          website: { select: { id: true, domain: true, crawlJobs: {
            orderBy: { createdAt: 'desc' },
            take: 5,
            include: { _count: { select: { pages: true } } },
          } } },
        },
      }),
    ]);

    const toSite = async (
      role: 'you' | 'competitor',
      competitorId: string | null,
      domain: string,
      name: string,
      website: NonNullable<typeof ownWebsite> | NonNullable<(typeof competitors)[number]['website']> | null,
      rating: number | null = null,
      reviewCount: number | null = null,
    ) => {
      const jobs = website?.crawlJobs ?? [];
      const latest = jobs[0] ?? null;
      const completed =
        jobs.find((job) => job.status === 'COMPLETED' && (job._count.pages > 0 || job.pagesCrawled > 0)) ??
        jobs.find((job) => job.status === 'COMPLETED') ??
        null;
      const active = latest?.status === 'RUNNING' || latest?.status === 'PENDING';

      let pagesRead: number | null = null;
      let notOpened: { refused: number; errored: number; noAnswer: number } | null = null;
      const pageTypeCounts = new Map<string, number>();

      if (completed && completed._count.pages > 0) {
        const grouped = await this.prisma.page.groupBy({
          by: ['statusCode', 'blockedSuspected', 'pageType'],
          where: { crawlJobId: completed.id },
          _count: { _all: true },
        });

        let opened = 0;
        let refused = 0;
        let errored = 0;
        let noAnswer = 0;

        for (const row of grouped) {
          const count = row._count._all;
          const outcome = pageOutcome(row.statusCode, row.blockedSuspected);
          if (outcome === 'opened') {
            opened += count;
            pageTypeCounts.set(row.pageType, (pageTypeCounts.get(row.pageType) ?? 0) + count);
          } else if (outcome === 'refused') {
            refused += count;
          } else if (outcome === 'errored') {
            errored += count;
          } else {
            noAnswer += count;
          }
        }

        pagesRead = opened;
        notOpened = { refused, errored, noAnswer };
      }

      let pagesSoFar: number | null = null;
      let notOpenedSoFar: number | null = null;
      if (active && latest) {
        const activeGrouped = await this.prisma.page.groupBy({
          by: ['statusCode', 'blockedSuspected'],
          where: { crawlJobId: latest.id },
          _count: { _all: true },
        });
        let openedActive = 0;
        let blockedOrFailedActive = 0;
        for (const row of activeGrouped) {
          const count = row._count._all;
          if (pageOutcome(row.statusCode, row.blockedSuspected) === 'opened') {
            openedActive += count;
          } else {
            blockedOrFailedActive += count;
          }
        }
        pagesSoFar = openedActive;
        notOpenedSoFar = blockedOrFailedActive;
      }

      return {
        role,
        competitorId,
        domain: website?.domain ?? domain,
        name,
        status: active
          ? latest.status === 'RUNNING' ? 'READING' : 'QUEUED'
          : latest?.status === 'FAILED' && !completed ? 'FAILED'
          : completed ? 'READ'
          : 'WAITING',
        pagesRead,
        notOpened,
        pagesSoFar,
        notOpenedSoFar,
        readingStartedAt: active ? latest.startedAt?.toISOString() ?? null : null,
        lastReadAt: completed?.finishedAt?.toISOString() ?? null,
        error: latest?.status === 'FAILED' ? latest.errorMessage : null,
        healthScore: completed?.healthScore ?? null,
        rating,
        reviewCount,
        pageTypes: [...pageTypeCounts.entries()]
          .map(([type, count]) => ({
            type,
            label:
              PAGE_TYPE_LABELS[type] ??
              type.replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase()),
            count,
          }))
          .sort((a, b) => b.count - a.count),
      };
    };

    const sites = [];
    if (ownWebsite) {
      sites.push(await toSite('you', null, ownWebsite.domain, project?.name ?? ownWebsite.domain, ownWebsite));
    }
    for (const competitor of competitors) {
      sites.push(await toSite(
        'competitor',
        competitor.id,
        competitor.website?.domain ?? competitor.domain,
        competitor.name || competitor.label || competitor.domain,
        competitor.website,
        competitor.localRating,
        competitor.localReviewCount,
      ));
    }
    return { sites };
  }

  @Post('competitors')
  async addCompetitor(
    @Param('projectId') projectId: string,
    @Body('domain') domain: string,
    @Body('label') label?: string,
  ) {
    const tier = await this.quotaService.resolveTierForProject(projectId);
    await this.quotaService.assertCompetitorQuota(projectId, tier);
    const competitor = await this.prisma.competitorDomain.create({
      data: {
        projectId,
        domain,
        label: label || domain,
      },
    });
    return competitor;
  }
}
