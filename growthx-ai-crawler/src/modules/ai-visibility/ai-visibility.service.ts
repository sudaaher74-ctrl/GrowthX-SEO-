import {
  BadRequestException,
  Injectable,
  Logger,
  Optional,
  Inject,
  forwardRef,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { AiProviderAbstractionService } from './ai-provider-abstraction.service';
import { AiProvider } from '../ai-search/multi-ai-router/multi-ai-router.service';
import { ResponseAnalyzerService } from './response-analyzer.service';
import { MetricsEngineService } from './metrics-engine.service';
import { questionAnalysis, questionSuggestions } from './question-analysis';
import { PromptEngineService } from './prompt-engine.service';
import { FindingSyncService } from '../opportunities/finding-sync.service';
import {
  buildNormalizedAiVisibilityWorkspace,
  NormalizedAiVisibilityWorkspace,
} from './ai-visibility-workspace.logic';

export interface MonitoredModelConfig {
  key: string;
  label: string;
  provider: AiProvider;
  model: string;
}

@Injectable()
export class AiVisibilityService {
  private readonly logger = new Logger(AiVisibilityService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly providerAbstraction: AiProviderAbstractionService,
    private readonly analyzer: ResponseAnalyzerService,
    private readonly metrics: MetricsEngineService,
    private readonly promptEngine: PromptEngineService,
    @Optional()
    @Inject(forwardRef(() => FindingSyncService))
    private readonly findingSync?: FindingSyncService,
  ) {}

  getQuestionAnalysis(projectId: string) {
    return questionAnalysis(this.prisma, projectId);
  }

  getQuestionSuggestions(projectId: string) {
    return questionSuggestions(this.prisma, projectId);
  }

  /**
   * The 5 production-monitored AI model families.
   * Configurable via env variables with verified fallbacks.
   */
  getMonitoredModels(): MonitoredModelConfig[] {
    return [
      {
        key: 'gemini',
        label: 'Gemini',
        provider: AiProvider.GEMINI,
        model: process.env.AI_VISIBILITY_MODEL_GEMINI || 'gemini-2.5-flash-lite',
      },
      {
        key: 'gpt',
        label: 'GPT',
        provider: AiProvider.OPENROUTER,
        model: process.env.AI_VISIBILITY_MODEL_GPT || 'openai/gpt-4.1-mini',
      },
      {
        key: 'claude',
        label: 'Claude',
        provider: AiProvider.OPENROUTER,
        model: process.env.AI_VISIBILITY_MODEL_CLAUDE || 'anthropic/claude-sonnet-4.6',
      },
      {
        key: 'perplexity',
        label: 'Perplexity',
        provider: AiProvider.PERPLEXITY,
        model: process.env.AI_VISIBILITY_MODEL_PERPLEXITY || 'sonar',
      },
      {
        key: 'grok',
        label: 'Grok',
        provider: AiProvider.OPENROUTER,
        model: process.env.AI_VISIBILITY_MODEL_GROK || 'x-ai/grok-4.3',
      },
    ];
  }

  /**
   * Calculates the 3-cycle cycleId:
   * Cycle 1: 1st - 10th
   * Cycle 2: 11th - 20th
   * Cycle 3: 21st - end of month
   */
  getCycleId(date = new Date()): string {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const day = date.getDate();
    const cycleNum = day <= 10 ? 1 : day <= 20 ? 2 : 3;
    return `${y}-${m}-cycle-${cycleNum}`;
  }

  async runScanForProject(projectId: string) {
    this.logger.log(`Starting AI Visibility scan for project ${projectId}`);

    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      include: {
        websites: { where: { OR: [{ scope: 'own' }, { scope: { startsWith: 'claim:' } }] } },
        competitors: true,
      },
    });

    if (!project) {
      throw new NotFoundException(`Project ${projectId} not found`);
    }

    // 1. Fetch active prompts or auto-generate if none exist
    let prompts = await this.prisma.aiVisibilityPrompt.findMany({
      where: { projectId, isActive: true },
    });

    if (prompts.length === 0) {
      this.logger.log(`No active prompts found for project ${projectId}. Generating 20 neutral prompts.`);
      await this.promptEngine.generatePromptsForProject(projectId, false);
      prompts = await this.prisma.aiVisibilityPrompt.findMany({
        where: { projectId, isActive: true },
      });
    }

    if (prompts.length === 0) {
      this.logger.warn(`Still no prompts found for project ${projectId} after generation.`);
      throw new BadRequestException('Add at least one buyer question in the Questions tab before running AI Visibility.');
    }

    // 2. Fetch configured models / settings
    const settings = await this.prisma.aiVisibilitySettings.findUnique({
      where: { projectId },
    });

    const allModels = this.getMonitoredModels();
    let targetModels = allModels;

    if (settings?.enabledModels && settings.enabledModels.length > 0) {
      const enabledSet = new Set(settings.enabledModels.map((m) => m.toLowerCase()));
      const filtered = allModels.filter(
        (m) =>
          enabledSet.has(m.key.toLowerCase()) ||
          enabledSet.has(m.label.toLowerCase()) ||
          enabledSet.has(m.provider.toLowerCase()),
      );
      if (filtered.length > 0) {
        targetModels = filtered;
      }
    }

    const configured = this.providerAbstraction.configuredProviders();
    const enabledModels = targetModels.filter((m) => configured.includes(m.provider));
    const requestedProviders = (settings?.enabledModels || [])
      .map((p) => p.toUpperCase())
      .filter((p): p is AiProvider => Object.values(AiProvider).includes(p as AiProvider));
    const modelSkipped = targetModels.map((m) => m.provider).filter((p) => !configured.includes(p));
    const providerSkipped = requestedProviders.filter((p) => !configured.includes(p));
    const skippedAssistants = [...new Set([...modelSkipped, ...providerSkipped])];

    if (enabledModels.length === 0) {
      throw new ServiceUnavailableException("No selected AI assistant is configured. Enable Gemini or update this project's AI visibility settings.");
    }

    const cycleId = this.getCycleId();

    const targetCountry = settings?.targetCountry || 'IN';
    const targetCity = settings?.targetCity || null;
    const targetLanguages = (settings?.targetLanguages && settings.targetLanguages.length > 0)
      ? settings.targetLanguages
      : ['en'];

    const isLocationSupportedForProvider = (provider: string) => {
      const p = provider.toUpperCase();
      return p.includes('GEMINI') || p.includes('GOOGLE') || p.includes('PERPLEXITY');
    };

    // Pre-generate language variants for prompts if multilingual is requested
    const promptVariantsMap = new Map<string, Array<{ language: string; text: string }>>();
    if (targetLanguages.length > 1) {
      for (const prompt of prompts) {
        const variants = await this.promptEngine.generateLanguageVariants(
          prompt.text,
          targetLanguages,
          targetCity || undefined,
          projectId,
        );
        promptVariantsMap.set(prompt.id, variants);
      }
    }

    // 3. Create a scan record
    const scan = await this.prisma.aiVisibilityScan.create({
      data: {
        projectId,
        cycleId,
        status: 'RUNNING',
      },
    });

    let totalCost = 0;
    let completedCount = 0;

    try {
      // 4. Execute prompts against the monitored models
      for (const config of enabledModels) {
        const scanRun = await this.prisma.aiVisibilityScanRun.create({
          data: {
            scanId: scan.id,
            provider: config.provider,
            model: config.model,
            status: 'RUNNING',
          },
        });

        const isLocSupported = isLocationSupportedForProvider(config.provider);
        const locationStr = isLocSupported
          ? targetCity ? `${targetCity}, ${targetCountry}` : targetCountry
          : null;

        for (const prompt of prompts) {
          const variants = promptVariantsMap.get(prompt.id) || [{ language: 'en', text: prompt.text }];

          for (const variant of variants) {
            this.logger.debug(`Running prompt ${prompt.id} (${variant.language}) on ${config.label} (${config.model})`);

            const result = await this.providerAbstraction.runPrompt(
              variant.text,
              config.provider,
              project.organizationId,
              projectId,
              config.model,
            );

            await this.prisma.aiVisibilityResponse.create({
              data: {
                scanRunId: scanRun.id,
                promptId: prompt.id,
                provider: config.provider,
                model: result.model || config.model,
                promptText: variant.text,
                promptVersion: 1,
                language: variant.language,
                location: locationStr,
                locationSupported: isLocSupported,
                rawResponse: result.text,
                latencyMs: result.latencyMs,
                inputTokens: result.inputTokens,
                outputTokens: result.outputTokens,
                totalTokens: (result.inputTokens || 0) + (result.outputTokens || 0),
                estimatedCost: result.costUsd || 0,
                errorMessage: result.error || null,
              },
            });

            if (result.costUsd) {
              totalCost += result.costUsd;
            }
            if (!result.error && result.text) {
              completedCount++;
            }
          }
        }

        await this.prisma.aiVisibilityScanRun.update({
          where: { id: scanRun.id },
          data: { status: 'COMPLETED' },
        });
      }

      // 5. Transition scan to analyzing
      await this.prisma.aiVisibilityScan.update({
        where: { id: scan.id },
        data: { status: 'ANALYZING' },
      });

      // 6. Analyze Responses with ResponseAnalyzerService
      await this.analyzer.analyzePendingResponses(scan.id);

      // 7. Calculate Metrics with MetricsEngineService
      await this.metrics.calculateScanMetrics(scan.id, projectId);

      // 8. Reconcile AI Visibility findings into GrowthOpportunity via FindingSyncService
      if (this.findingSync) {
        try {
          const syncResult = await this.findingSync.syncProject(projectId, { sources: ['MARKET'] });
          this.logger.log(
            `Opportunities synced for project ${projectId}: ${syncResult.created} created, ${syncResult.updated} updated`,
          );
        } catch (syncErr: any) {
          this.logger.error(`FindingSync failed for project ${projectId}: ${syncErr.message}`);
        }
      }

      // 9. Mark scan completed
      await this.prisma.aiVisibilityScan.update({
        where: { id: scan.id },
        data: {
          status: 'COMPLETED',
          completedAt: new Date(),
        },
      });

      this.logger.log(`Scan ${scan.id} completed. Total cost: $${totalCost.toFixed(4)}. Responses: ${completedCount}`);

      const responses = await this.prisma.aiVisibilityResponse.findMany({
        where: { scanRun: { scanId: scan.id } },
        include: { analysis: true },
      });

      return {
        checksRun: responses.filter((r) => !r.errorMessage && r.analysis).length,
        checksFailed: responses.filter((r) => r.errorMessage || !r.analysis).length,
        citations: responses.filter((r) => !r.errorMessage && r.analysis?.brandMentioned).length,
        skippedAssistants,
      };
    } catch (e: any) {
      this.logger.error(`Scan ${scan.id} failed`, e.stack);
      await this.prisma.aiVisibilityScan.update({
        where: { id: scan.id },
        data: {
          status: 'FAILED',
          errorMessage: e.message,
        },
      });
      if (e instanceof BadRequestException || e instanceof ServiceUnavailableException || e instanceof NotFoundException) {
        throw e;
      }
      throw new ServiceUnavailableException('AI Visibility could not finish. Please try again or check the AI provider configuration.');
    }
  }

  async getReport(projectId: string, days: number) {
    const periodStart = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
    const periodEnd = new Date().toISOString();

    const latestMetrics = await this.prisma.aiVisibilityMetrics.findFirst({
      where: { projectId },
      orderBy: { createdAt: 'desc' },
      include: { scan: { include: { runs: true } } },
    });

    if (!latestMetrics) {
      return {
        periodStart,
        periodEnd,
        summary: {
          checked: 0,
          cited: 0,
          citationSharePct: 0,
          deltaPt: null,
          previousCitationSharePct: null,
          averagePosition: null,
          failedChecks: 0,
        },
        byAssistant: [] as any[],
        byLanguage: [
          { language: 'en', label: 'English', checked: 0, cited: 0, citationSharePct: 0 },
        ],
        locationSupport: {
          targetCountry: 'IN',
          targetCity: null,
          engines: [
            { assistant: 'GEMINI', name: 'Google Gemini', locationSupported: true, statusText: 'Targeted to India' },
            { assistant: 'PERPLEXITY', name: 'Perplexity', locationSupported: true, statusText: 'Targeted to India' },
            { assistant: 'OPENAI', name: 'ChatGPT', locationSupported: false, statusText: 'Not measured (city location context not supported by engine)' },
            { assistant: 'ANTHROPIC', name: 'Claude', locationSupported: false, statusText: 'Not measured (city location context not supported by engine)' },
          ],
        },
        shareOfVoice: [] as any[],
        trend: [] as any[],
        measurableAssistants: this.providerAbstraction.configuredProviders(),
        brandPerception: { positive: 0, neutral: 0, negative: 0, total: 0 },
        customerJourney: {
          discovery: { checked: 0, cited: 0, citationSharePct: 0 },
          recommendation: { checked: 0, cited: 0, citationSharePct: 0 },
        },
      };
    }

    const responses = await this.prisma.aiVisibilityResponse.findMany({
      where: { scanRun: { scanId: latestMetrics.scanId } },
      include: { prompt: true, analysis: true, scanRun: true },
    });

    let positive = 0;
    let neutral = 0;
    let negative = 0;
    let total = 0;
    let discChecked = 0;
    let discCited = 0;
    let recChecked = 0;
    let recCited = 0;
    let failedChecks = 0;
    let validChecked = 0;
    let validCited = 0;
    const distinctPrompts = new Set<string>();

    for (const r of responses) {
      if (r.errorMessage || !r.rawResponse) {
        failedChecks++;
        continue;
      }

      validChecked++;
      distinctPrompts.add(r.promptId || r.promptText || r.id);
      if (r.analysis?.brandMentioned) {
        validCited++;
      }

      if (r.analysis) {
        if (r.analysis.sentiment === 'POSITIVE') positive++;
        else if (r.analysis.sentiment === 'NEGATIVE') negative++;
        else neutral++;
        total++;
      }

      const p = r.prompt;
      if (p) {
        const isMentioned = r.analysis?.brandMentioned || false;
        const cat = (p.category || '').toUpperCase();
        const stage = p.journeyStage;
        if (stage === 'DISCOVERY' || cat.includes('DISCOVERY') || cat.includes('GENERAL') || cat.includes('PRODUCT')) {
          discChecked++;
          if (isMentioned) discCited++;
        } else if (stage === 'RECOMMENDATION' || cat.includes('RECOMMENDATION') || cat.includes('TRUST') || cat.includes('DECISION')) {
          recChecked++;
          if (isMentioned) recCited++;
        }
      }
    }

    const brandPerception = { positive, neutral, negative, total };
    const customerJourney = {
      discovery: {
        checked: discChecked,
        cited: discCited,
        citationSharePct: discChecked > 0 ? Math.round((discCited / discChecked) * 100) : 0,
      },
      recommendation: {
        checked: recChecked,
        cited: recCited,
        citationSharePct: recChecked > 0 ? Math.round((recCited / recChecked) * 100) : 0,
      },
    };

    // Calculate real byAssistant breakdown from responses per scan run
    const byAssistant = latestMetrics.scan.runs.map((r: any) => {
      const runResponses = responses.filter((resp) => resp.scanRunId === r.id);
      const valid = runResponses.filter((resp) => !resp.errorMessage && resp.rawResponse);
      const checked = valid.length;
      const cited = valid.filter((resp) => resp.analysis?.brandMentioned).length;
      const citationSharePct = checked > 0 ? Math.round((cited / checked) * 100) : 0;

      return {
        assistant: r.provider,
        model: r.model || valid[0]?.model || runResponses[0]?.model || null,
        checked,
        cited,
        citationSharePct,
      };
    });

    const measurableAssistants = [
      ...new Set([
        ...this.providerAbstraction.configuredProviders(),
        ...latestMetrics.scan.runs.map((r: any) => r.provider),
      ]),
    ];

    // Read historical scans for real trend and deltaPt
    const historicalMetrics = await this.prisma.aiVisibilityMetrics.findMany({
      where: { projectId },
      orderBy: { createdAt: 'desc' },
      take: 8,
    });

    let deltaPt: number | null = null;
    let previousCitationSharePct: number | null = null;

    if (historicalMetrics.length >= 2) {
      previousCitationSharePct = Math.round(historicalMetrics[1].visibilityScore);
      deltaPt = Math.round(latestMetrics.visibilityScore - historicalMetrics[1].visibilityScore);
    }

    const trend = [...historicalMetrics].reverse().map((m) => {
      const funnel = (m.funnelMetrics as any) || {};
      return {
        weekStart: m.createdAt.toISOString(),
        checked: funnel.totalAnalyzed ?? 0,
        citationSharePct: Math.round(m.visibilityScore),
      };
    });

    // Ensure shareOfVoice matches { domain: string | null; label: string; mentions: number; sharePct: number }[]
    const shareOfVoiceRaw = Array.isArray(latestMetrics.shareOfVoice) ? latestMetrics.shareOfVoice : [];
    const shareOfVoice = shareOfVoiceRaw.map((s: any) => ({
      domain: s.domain ?? null,
      label: s.label || (s.domain ? s.domain : 'Your Brand'),
      sharePct: Math.round(s.sharePct || 0),
      mentions: s.mentions || 0,
    }));

    const settings = await this.prisma.aiVisibilitySettings.findUnique({
      where: { projectId },
    });

    // Calculate real visibility split by language (English, Hindi, Hinglish, Marathi)
    const languageLabels: Record<string, string> = {
      en: 'English',
      hi: 'Hindi (हिंदी)',
      hinglish: 'Hinglish',
      mr: 'Marathi (मराठी)',
    };

    const byLanguageMap = new Map<string, { language: string; label: string; checked: number; cited: number; citationSharePct: number }>();
    for (const resp of responses) {
      if (resp.errorMessage || !resp.rawResponse) continue;
      const lang = resp.language || 'en';
      if (!byLanguageMap.has(lang)) {
        byLanguageMap.set(lang, {
          language: lang,
          label: languageLabels[lang] || lang.toUpperCase(),
          checked: 0,
          cited: 0,
          citationSharePct: 0,
        });
      }
      const entry = byLanguageMap.get(lang)!;
      entry.checked++;
      if (resp.analysis?.brandMentioned) {
        entry.cited++;
      }
    }

    const byLanguage = Array.from(byLanguageMap.values()).map((item) => ({
      ...item,
      citationSharePct: item.checked > 0 ? Math.round((item.cited / item.checked) * 100) : 0,
    }));

    const targetCity = settings?.targetCity || null;
    const targetCountry = settings?.targetCountry || 'IN';

    const locationSupport = {
      targetCountry,
      targetCity,
      engines: [
        {
          assistant: 'GEMINI',
          name: 'Google Gemini',
          locationSupported: true,
          statusText: targetCity ? `Targeted to ${targetCity}, India via Google Grounding` : 'Targeted to India',
        },
        {
          assistant: 'PERPLEXITY',
          name: 'Perplexity',
          locationSupported: true,
          statusText: targetCity ? `Targeted to ${targetCity}, India via web retrieval` : 'Targeted to India',
        },
        {
          assistant: 'OPENAI',
          name: 'ChatGPT',
          locationSupported: false,
          statusText: 'Not measured (city location context not supported by engine)',
        },
        {
          assistant: 'ANTHROPIC',
          name: 'Claude',
          locationSupported: false,
          statusText: 'Not measured (city location context not supported by engine)',
        },
      ],
    };

    return {
      periodStart,
      periodEnd,
      summary: {
        checked: validChecked,
        cited: validCited,
        promptsCount: distinctPrompts.size,
        citationSharePct: Math.round(latestMetrics.visibilityScore),
        deltaPt,
        previousCitationSharePct,
        averagePosition: latestMetrics.averagePosition ? Number(latestMetrics.averagePosition.toFixed(1)) : null,
        failedChecks,
      },
      byAssistant,
      byLanguage,
      locationSupport,
      shareOfVoice,
      trend,
      measurableAssistants,
      brandPerception,
      customerJourney,
    };
  }

  async getUnifiedIntelligence(projectId: string) {
    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      include: {
        businessProfile: true,
        websites: { where: { OR: [{ scope: 'own' }, { scope: { startsWith: 'claim:' } }] } },
        competitors: true,
      },
    });

    if (!project) throw new NotFoundException(`Project ${projectId} not found`);

    // Latest audit crawl
    const latestCrawl = await this.prisma.crawlJob.findFirst({
      where: { website: { projectId } },
      orderBy: { createdAt: 'desc' },
    });

    // Count issues from audit
    const openIssuesCount = await this.prisma.issue.count({
      where: { projectId, status: 'OPEN' },
    });

    // Search Console integration state
    const integration = await this.prisma.integrationConfig.findUnique({
      where: { projectId },
    });

    // Active prompts count
    const activePromptsCount = await this.prisma.aiVisibilityPrompt.count({
      where: { projectId, isActive: true },
    });

    // Latest scan metrics
    const latestMetrics = await this.prisma.aiVisibilityMetrics.findFirst({
      where: { projectId },
      orderBy: { createdAt: 'desc' },
    });

    // Opportunities count
    const opportunitiesCount = await this.prisma.growthOpportunity.count({
      where: { projectId, status: 'OPEN' },
    });

    return {
      domain: project.websites[0]?.domain || project.name,
      brandName: project.businessProfile?.businessName || project.name,
      industry: project.businessProfile?.industry || 'Business Services',
      city: project.businessProfile?.city || null,
      crawlStatus: {
        lastCrawlAt: latestCrawl?.finishedAt?.toISOString() || null,
        status: latestCrawl?.status || 'IDLE',
        openIssuesCount,
        healthScore: latestCrawl?.healthScore ?? null,
      },
      searchConsole: {
        connected: Boolean(integration?.gscConnected),
      },
      competitorCount: project.competitors.length,
      activePromptsCount,
      visibilityScore: latestMetrics ? Math.round(latestMetrics.visibilityScore) : null,
      cycleId: this.getCycleId(),
      opportunitiesCount,
    };
  }

  async getCitationsIntelligence(projectId: string) {
    const latestScan = await this.prisma.aiVisibilityScan.findFirst({
      where: { projectId, status: 'COMPLETED' },
      orderBy: { createdAt: 'desc' },
    });

    if (!latestScan) {
      return { totalCitations: 0, citationsByDomain: [] };
    }

    const citations = await this.prisma.aiVisibilityCitation.findMany({
      where: { response: { scanRun: { scanId: latestScan.id } } },
      include: { response: { include: { mentions: true } } },
    });

    const domainMap = new Map<string, { domain: string; count: number; ownCited: boolean }>();
    for (const c of citations) {
      const d = c.domain.toLowerCase();
      const existing = domainMap.get(d) || { domain: d, count: 0, ownCited: false };
      existing.count++;
      if (c.brandMentioned) existing.ownCited = true;
      domainMap.set(d, existing);
    }

    const sortedDomains = Array.from(domainMap.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 20);

    return {
      totalCitations: citations.length,
      citationsByDomain: sortedDomains,
    };
  }

  async getRootCauseAnalysis(projectId: string) {
    const latestScan = await this.prisma.aiVisibilityScan.findFirst({
      where: { projectId, status: 'COMPLETED' },
      orderBy: { createdAt: 'desc' },
    });

    if (!latestScan) {
      return { rivalsWinning: [], missedPrompts: [] };
    }

    const responses = await this.prisma.aiVisibilityResponse.findMany({
      where: { scanRun: { scanId: latestScan.id } },
      include: { prompt: true, mentions: true, analysis: true },
    });

    const rivalWinCounts = new Map<string, number>();
    const missedPrompts: Array<{ prompt: string; category: string; winner: string }> = [];

    for (const r of responses) {
      const customerMentioned = r.mentions.some((m) => m.isCustomer && (m.recommended || m.shortlisted));
      const competitorMentioned = r.mentions.find((m) => !m.isCustomer && (m.recommended || m.shortlisted));

      if (!customerMentioned && competitorMentioned) {
        const rival = competitorMentioned.brandName;
        rivalWinCounts.set(rival, (rivalWinCounts.get(rival) || 0) + 1);
        if (missedPrompts.length < 15) {
          missedPrompts.push({
            prompt: r.prompt?.text || r.promptText,
            category: r.prompt?.category || 'General',
            winner: rival,
          });
        }
      }
    }

    const rivalsWinning = Array.from(rivalWinCounts.entries())
      .map(([brand, wins]) => ({ brand, wins }))
      .sort((a, b) => b.wins - a.wins);

    return {
      rivalsWinning,
      missedPrompts,
    };
  }

  async getAiActions(projectId: string) {
    const opportunities = await this.prisma.growthOpportunity.findMany({
      where: {
        projectId,
        OR: [
          { source: 'MARKET' },
          { category: 'COMPETITOR' },
        ],
      },
      orderBy: { priority: 'desc' },
      take: 20,
    });

    return opportunities;
  }

  async getNormalizedWorkspace(projectId: string): Promise<NormalizedAiVisibilityWorkspace> {
    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      include: {
        websites: { where: { scope: 'own' }, take: 1 },
        competitors: true,
        aiVisibilitySettings: true,
      },
    });
    if (!project) {
      throw new NotFoundException(`Project ${projectId} not found`);
    }

    const ownWebsite = project.websites[0] ?? null;
    const domain = ownWebsite?.domain || project.name;
    const latestJourney = await this.prisma.aiVisibilityJourney.findFirst({
      where: { projectId },
      orderBy: { createdAt: 'desc' },
    });
    const journeyCtx = (latestJourney?.context as Record<string, any> | null) ?? {};
    const journeyBrief = (latestJourney?.brief as Record<string, any> | null) ?? {};

    const businessName =
      (typeof journeyBrief.businessName === 'string' && journeyBrief.businessName.trim()) ||
      (typeof journeyCtx.businessName === 'string' && journeyCtx.businessName.trim()) ||
      project.name ||
      domain;
    const offerings: string[] = Array.isArray(journeyBrief.offerings)
      ? journeyBrief.offerings
      : Array.isArray(journeyCtx.offerings)
        ? journeyCtx.offerings
        : [];
    const serviceAreas: string[] = Array.isArray(journeyBrief.locations)
      ? journeyBrief.locations
      : Array.isArray(journeyCtx.locations)
        ? journeyCtx.locations
        : [];

    const [latestScan, prompts, ownCrawlJob, gscRows, ga4Conn, ga4ChannelRows, ga4LandingRows, actionPlanItems] =
      await Promise.all([
        this.prisma.aiVisibilityScan.findFirst({
          where: { projectId, status: { in: ['COMPLETED', 'PARTIAL', 'RUNNING'] } },
          orderBy: { createdAt: 'desc' },
          include: {
            runs: {
              include: {
                responses: {
                  include: {
                    analysis: true,
                    citations: true,
                    mentions: true,
                  },
                },
              },
            },
          },
        }),
        this.prisma.aiVisibilityPrompt.findMany({
          where: { projectId, isActive: true },
          orderBy: { createdAt: 'asc' },
          select: { id: true, text: true, category: true, language: true },
        }),
        ownWebsite
          ? this.prisma.crawlJob.findFirst({
              where: { websiteId: ownWebsite.id, status: 'COMPLETED' },
              orderBy: { createdAt: 'desc' },
              include: {
                pages: {
                  take: 150,
                  select: { url: true, title: true, statusCode: true },
                },
              },
            })
          : Promise.resolve(null),
        this.prisma.gscDailyMetric.groupBy({
          by: ['query'],
          where: {
            projectId,
            grain: 'QUERY',
            date: { gte: new Date(Date.now() - 28 * 86_400_000) },
            query: { not: null },
          },
          _sum: { impressions: true, clicks: true },
          _avg: { position: true },
          orderBy: { _sum: { impressions: 'desc' } },
          take: 40,
        }),
        this.prisma.ga4DailyMetric.findFirst({
          where: { projectId },
          select: { propertyId: true },
        }),
        this.prisma.ga4DailyMetric.groupBy({
          by: ['channel'],
          where: {
            projectId,
            grain: 'CHANNEL',
            date: { gte: new Date(Date.now() - 28 * 86_400_000) },
            channel: { not: null },
          },
          _sum: { sessions: true },
        }),
        this.prisma.ga4DailyMetric.groupBy({
          by: ['landingPage'],
          where: {
            projectId,
            grain: 'LANDING_PAGE',
            date: { gte: new Date(Date.now() - 28 * 86_400_000) },
            landingPage: { not: null },
          },
          _sum: { sessions: true, conversions: true },
          orderBy: { _sum: { sessions: 'desc' } },
          take: 40,
        }),
        this.prisma.growthOpportunity.findMany({
          where: { projectId, status: { not: 'DISMISSED' } },
          orderBy: { priority: 'desc' },
          take: 60,
          select: {
            id: true,
            title: true,
            status: true,
            priority: true,
            evidence: true,
          },
        }),
      ]);

    const responses = (latestScan?.runs ?? []).flatMap((run) =>
      run.responses.map((r) => ({
        id: r.id,
        promptId: r.promptId,
        promptText: r.promptText,
        provider: r.provider,
        model: r.model,
        status: r.status,
        language: r.language,
        location: r.location,
        locationSupported: r.locationSupported,
        rawResponse: r.rawResponse,
        createdAt: r.createdAt.toISOString(),
        analysis: r.analysis
          ? {
              brandMentioned: r.analysis.brandMentioned,
              recommended: r.analysis.recommended,
              shortlisted: r.analysis.shortlisted,
              finalChoice: r.analysis.finalChoice,
            }
          : null,
        citations: r.citations.map((c) => ({
          url: c.url,
          domain: c.domain,
          title: c.title,
          brandMentioned: c.brandMentioned,
        })),
        mentions: r.mentions.map((m) => ({
          brandName: m.brandName,
          isCustomer: m.isCustomer,
          recommended: m.recommended,
          shortlisted: m.shortlisted,
          finalChoice: m.finalChoice,
        })),
      })),
    );

    const competitorWebsites = await Promise.all(
      project.competitors.map(async (c) => {
        const compSite = await this.prisma.website.findFirst({
          where: { domain: c.domain },
          select: { id: true },
        });
        const compCrawl = compSite
          ? await this.prisma.crawlJob.findFirst({
              where: { websiteId: compSite.id, status: 'COMPLETED' },
              orderBy: { createdAt: 'desc' },
              include: {
                pages: {
                  where: { statusCode: { lt: 400 } },
                  take: 80,
                  select: { url: true, title: true },
                },
              },
            })
          : null;
        return {
          domain: c.domain,
          label: c.label,
          crawlDate: compCrawl?.finishedAt?.toISOString().slice(0, 10) ?? null,
          coverageState: compCrawl ? (compCrawl.pages.length > 0 ? 'READABLE' : 'ZERO_READABLE') : 'NOT_CRAWLED',
          pages: compCrawl?.pages ?? [],
        };
      }),
    );

    const aiByEngineMap = new Map<string, number>();
    let totalAiSessions = 0;
    for (const row of ga4ChannelRows) {
      const sm = (row.channel || '').toLowerCase();
      const s = row._sum.sessions ?? 0;
      if (s <= 0) continue;
      let eng: string | null = null;
      if (/chatgpt|openai/.test(sm)) eng = 'ChatGPT';
      else if (/perplexity/.test(sm)) eng = 'Perplexity';
      else if (/gemini|bard/.test(sm)) eng = 'Gemini';
      else if (/claude|anthropic/.test(sm)) eng = 'Claude';
      else if (/copilot/.test(sm)) eng = 'Copilot';
      if (eng) {
        totalAiSessions += s;
        aiByEngineMap.set(eng, (aiByEngineMap.get(eng) ?? 0) + s);
      }
    }

    const ga4DateRange = `${new Date(Date.now() - 28 * 86_400_000).toISOString().slice(0, 10)} to ${new Date().toISOString().slice(0, 10)}`;

    return buildNormalizedAiVisibilityWorkspace({
      projectId,
      domain,
      businessName,
      offerings,
      serviceAreas,
      settings: {
        targetCountry: project.aiVisibilitySettings?.targetCountry || 'IN',
        targetCity: project.aiVisibilitySettings?.targetCity || null,
        targetLanguages: project.aiVisibilitySettings?.targetLanguages || ['en'],
        enabledModels: project.aiVisibilitySettings?.enabledModels || ['GEMINI', 'OPENAI', 'PERPLEXITY'],
      },
      scan: latestScan
        ? {
            id: latestScan.id,
            status: latestScan.status,
            scanDate: (latestScan.completedAt ?? latestScan.createdAt).toISOString().slice(0, 10),
          }
        : null,
      prompts,
      responses,
      knownCompetitors: competitorWebsites,
      ownPages: (ownCrawlJob?.pages ?? []).map((p) => ({
        url: p.url,
        title: p.title,
        statusCode: p.statusCode,
        crawlDate: ownCrawlJob?.finishedAt?.toISOString().slice(0, 10) ?? null,
      })),
      gscQueries: gscRows
        .filter((g) => g.query)
        .map((g) => ({
          query: g.query!,
          clicks: g._sum.clicks ?? 0,
          impressions: g._sum.impressions ?? 0,
          position: g._avg.position ? Number(g._avg.position.toFixed(1)) : null,
          dateRange: ga4DateRange,
        })),
      ga4: {
        state: !ga4Conn?.propertyId
          ? 'DISCONNECTED'
          : totalAiSessions > 0
            ? 'MEASURED'
            : ga4LandingRows.length > 0
              ? 'MEASURED_ZERO'
              : 'DATA_UNAVAILABLE',
        aiSessions: totalAiSessions,
        dateRange: ga4DateRange,
        byEngine: Array.from(aiByEngineMap.entries()).map(([engine, sessions]) => ({ engine, sessions })),
        landingPages: ga4LandingRows
          .filter((lp) => lp.landingPage)
          .map((lp) => ({
            pagePath: lp.landingPage!,
            sessions: lp._sum.sessions ?? 0,
            keyEvents: lp._sum.conversions ?? null,
            dateRange: ga4DateRange,
          })),
      },
      actionPlanItems: actionPlanItems.map((ap) => {
        const evObj = (ap.evidence as Record<string, any> | null) ?? {};
        const targetUrl =
          typeof evObj.url === 'string'
            ? evObj.url
            : typeof evObj.targetUrl === 'string'
              ? evObj.targetUrl
              : null;
        return {
          id: ap.id,
          title: ap.title,
          status: ap.status,
          priority: String(ap.priority),
          targetUrl,
          description: typeof evObj.summary === 'string' ? evObj.summary : null,
        };
      }),
    });
  }
}
