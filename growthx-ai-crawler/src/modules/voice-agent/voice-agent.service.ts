import { Injectable, Logger, ForbiddenException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { MultiAiRouterService, AiTask, AiProvider } from '../ai-search/multi-ai-router/multi-ai-router.service';
import { OrgContextService } from '../organizations/org-context.service';
import { VoiceToolsService } from './voice-tools.service';
import { AutopilotService, AutopilotView } from '../autopilot/autopilot.service';
import { interpretConfirmation, listNames, matchAutopilotStart } from './autopilot-intent';
import {
  VoiceChatRequest,
  VoiceAgentResult,
  VoiceIntent,
  VoiceToolName,
  VOICE_TOOLS,
} from './voice-agent.types';

const INTENT_SCHEMA = {
  type: 'object',
  properties: {
    tool: { type: 'string' },
    params: { type: 'object' },
    clarification: { type: 'string' },
    confidence: { type: 'number' },
  },
  required: ['tool', 'params', 'confidence'],
  additionalProperties: false,
} as const;

const ALLOWED_TOOLS = new Set<string>(Object.keys(VOICE_TOOLS));

const NAVIGATE_ROUTES: Record<string, string> = {
  overview: '/dashboard',
  dashboard: '/dashboard',
  home: '/dashboard',
  website: '/website',
  'website audit': '/website',
  'site audit': '/website',
  'seo audit': '/website',
  audit: '/website',
  'technical seo': '/website?tab=technical-seo',
  performance: '/website?tab=performance',
  pages: '/website?tab=pages',
  'content and on-page': '/website?tab=content',
  'geo and ai overviews': '/website?tab=geo',
  issues: '/website?tab=issues',
  'competitor intelligence': '/competitor-intelligence',
  competitors: '/competitor-intelligence',
  competitor: '/competitor-intelligence',
  'ai visibility': '/ai-visibility',
  visibility: '/ai-visibility',
  'google business profile': '/google-business-profile',
  'business profile': '/google-business-profile',
  gbp: '/google-business-profile',
  'local seo': '/google-business-profile',
  'fix engine': '/fix-engine',
  opportunities: '/fix-engine',
  google: '/google',
  'search console': '/google',
  traffic: '/google/traffic',
  keywords: '/google/keywords',
  'search performance': '/google/search-performance',
  analytics: '/google/traffic',
  reports: '/reports',
  report: '/reports',
  'ai agent': '/fix-engine',
  engineer: '/fix-engine',
  integrations: '/integrations',
  settings: '/settings',
};

// Longest first, so "website audit" wins over "website" and "audit".
const NAVIGATE_KEYS = Object.keys(NAVIGATE_ROUTES).sort((a, b) => b.length - a.length);

const NAVIGATE_VERB =
  /\b(open|opening|go to|goto|go back to|take me to|bring me to|navigate to|switch to|jump to|visit|bring up|pull up)\b/;

/** Words that can surround a page request without asking for anything more. */
const FILLER = new Set(
  'can could would will you please pls the a an my our this that page tab section screen and then also after that now me for to on in of it there here again'.split(' '),
);

/**
 * Resolves "open website audit", "can you take me to reports" and the like to
 * a route without asking the model. Without this, "open website audit" was
 * classified as runSeoAudit and the user was asked to confirm an audit.
 *
 * `rest` is whatever else was asked in the same breath ("…and recrawl the
 * website"), or null when the request was only to open the page.
 */
export function matchNavigation(
  text: string,
): { destination: string; route: string; rest: string | null } | null {
  const lower = text.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9\s-]/g, ' ');
  const verb = NAVIGATE_VERB.exec(lower);
  if (!verb) return null;
  const spoken = ` ${lower.replace(/\s+/g, ' ').trim()} `;
  for (const key of NAVIGATE_KEYS) {
    if (spoken.includes(` ${key} `)) {
      const remainder = spoken.replace(` ${key} `, ' ').replace(verb[0], ' ').replace(/\s+/g, ' ').trim();
      const meaningful = remainder.split(' ').some((word) => word && !FILLER.has(word));
      return { destination: key, route: NAVIGATE_ROUTES[key], rest: meaningful ? remainder : null };
    }
  }
  return null;
}

/** Deterministically recognize explicit own-site audit commands. */
function matchAuditCommand(text: string): VoiceIntent | null {
  const normalized = text.toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').replace(/\s+/g, ' ').trim();
  if (/^(how|what|when|where|why)\b/.test(normalized)) return null;
  if (/\b(don't|do not|never|avoid)\b[\w\s-]{0,32}\b(run|start|do|perform|launch|execute)\b/.test(normalized)) return null;
  const explicitRun = /\b(run|start|do|perform|launch|execute)\b[\w\s-]{0,48}\b(audit|crawl|scan)\b/.test(normalized);
  const directAudit = /\b(audit|crawl|scan)\s+(my|our|the|this)\s+(website|site)\b/.test(normalized);
  if (!explicitRun && !directAudit) return null;
  return { tool: 'runSeoAudit', params: {}, confidence: 1 };
}

@Injectable()
export class VoiceAgentService {
  private readonly logger = new Logger(VoiceAgentService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly router: MultiAiRouterService,
    private readonly orgContext: OrgContextService,
    private readonly tools: VoiceToolsService,
    private readonly autopilot: AutopilotService,
  ) {}

  // ─── Session management ─────────────────────────────────────────────────────

  async createSession(userId: string, orgId: string, projectId?: string): Promise<string> {
    let effectiveOrgId = orgId;
    if (projectId) {
      const project = await this.prisma.project.findUnique({
        where: { id: projectId },
        select: { organizationId: true },
      });
      if (!project) throw new NotFoundException('Project not found');
      await this.orgContext.assertMembership(userId, project.organizationId);
      effectiveOrgId = project.organizationId;
    } else {
      await this.orgContext.assertMembership(userId, orgId);
    }
    const session = await this.prisma.voiceSession.create({
      data: { userId, orgId: effectiveOrgId, projectId: projectId ?? null },
    });
    return session.id;
  }

  async getSession(sessionId: string, userId: string) {
    const session = await this.prisma.voiceSession.findUnique({
      where: { id: sessionId },
      include: { messages: { orderBy: { createdAt: 'asc' }, take: 20 }, toolCalls: { orderBy: { createdAt: 'asc' }, take: 20 } },
    });
    if (!session) throw new NotFoundException('Voice session not found');
    if (session.userId !== userId) throw new ForbiddenException('Access denied');
    return session;
  }

  // ─── Main dispatch ───────────────────────────────────────────────────────────

  async dispatch(req: VoiceChatRequest, userId: string, orgId: string): Promise<VoiceAgentResult> {
    // Enforce session ownership so callers cannot read/inject into another tenant's voice session.
    const session = await this.prisma.voiceSession.findUnique({
      where: { id: req.sessionId },
      select: { id: true, userId: true, orgId: true, projectId: true },
    });
    if (!session) throw new NotFoundException('Voice session not found');
    if (session.userId !== userId) throw new ForbiddenException('Access denied to voice session');

    let effectiveOrgId = session.orgId || orgId;
    // Validate project membership and bind effectiveOrgId to the project's actual org
    if (req.projectId) {
      const project = await this.prisma.project.findUnique({
        where: { id: req.projectId },
        select: { organizationId: true },
      });
      if (!project) throw new NotFoundException('Project not found');
      await this.orgContext.assertMembership(userId, project.organizationId);
      effectiveOrgId = project.organizationId;
    } else {
      await this.orgContext.assertMembership(userId, effectiveOrgId);
    }

    // Persist user message
    await this.persistMessage(req.sessionId, 'user', req.text);

    let result: VoiceAgentResult;

    // Fetch recent history
    const recentMessages = await this.prisma.voiceMessage.findMany({
      where: { sessionId: req.sessionId },
      orderBy: { createdAt: 'desc' },
      take: 5,
    });
    recentMessages.reverse();
    const historyPrompt = recentMessages.map(m => `${m.role === 'user' ? 'User' : 'Nexa'}: ${m.content}`).join('\n');

    const autopilotReply = req.confirmed ? null : await this.autopilotTurn(req, userId, effectiveOrgId);

    // If this is a confirmed continuation, execute directly
    if (autopilotReply) {
      result = autopilotReply;
    } else if (req.confirmed && req.pendingTool && ALLOWED_TOOLS.has(req.pendingTool)) {
      result = await this.executeTool(req.pendingTool, req.pendingParams ?? {}, req.projectId, userId, effectiveOrgId);
    } else {
      const nav = matchNavigation(req.text);
      if (nav) {
        result = await this.handleIntent(
          { tool: 'navigate', params: { destination: nav.destination }, confidence: 1 },
          req.projectId,
          userId,
          effectiveOrgId,
        );
        // "Open website audit and recrawl the website": the page is opened
        // and the rest is run as its own command, on that page.
        if (nav.rest) {
          const followUp =
            matchAuditCommand(nav.rest) ??
            await this.classifyIntent(nav.rest, req.projectId, nav.route, historyPrompt);
          const isRealAction =
            followUp.tool !== 'navigate' &&
            !(followUp.tool === 'getTopRecommendations' && followUp.confidence < 0.5);
          if (isRealAction) {
            const action = await this.handleIntent(followUp, req.projectId, userId, effectiveOrgId);
            result = {
              ...action,
              spokenSummary: `${result.spokenSummary} ${action.spokenSummary}`,
              navigateTo: action.navigateTo ?? nav.route,
            };
          }
        }
      } else {
        const intent =
          matchAuditCommand(req.text) ??
          await this.classifyIntent(req.text, req.projectId, req.context?.path, historyPrompt);
        result = await this.handleIntent(intent, req.projectId, userId, effectiveOrgId);
      }
    }

    // Persist assistant response
    await this.persistMessage(req.sessionId, 'assistant', result.spokenSummary);

    // Log tool call
    if (result.tool && !result.confirmationRequired) {
      await this.prisma.agentToolCall.create({
        data: {
          sessionId: req.sessionId,
          toolName: result.tool,
          input: (req.pendingParams ?? {}) as any,
          output: result.data as any,
          status: result.success ? 'SUCCESS' : 'FAILED',
          errorMsg: result.error ?? null,
        },
      });
    }

    return result;
  }

  // ─── Intent classification ────────────────────────────────────────────────────

  private async classifyIntent(text: string, projectId?: string, currentPath?: string, historyPrompt?: string): Promise<VoiceIntent> {
    const allowedTools = Object.keys(VOICE_TOOLS).join(', ');
    const navRoutes = Object.keys(NAVIGATE_ROUTES).join(', ');

    const prompt = `You are an intent classifier for an AI SEO voice assistant called Nexa.

Recent Conversation History:
${historyPrompt || 'None'}

User just said: "${text}"
User is currently viewing page: ${currentPath || 'unknown'} (use this to resolve ambiguous words like "this", "here", or "these")

Classify this into one of these exact tool names: ${allowedTools}

Navigation keywords map to: ${navRoutes}

For navigation, set tool="navigate" and params={"destination":"<keyword>"}
If the user asks to open, go to, view or show a page or section (e.g. "open website audit", "go to reports"), ALWAYS use navigate — never run a tool. Only use runSeoAudit or crawlWebsite when the user explicitly asks to run, start or do an audit or crawl.
For competitor commands, extract domain from user text and set params={"domain":"<domain>"}
For crawl commands, set params={}
For addCompetitor: params={"domain":"<competitor domain>"}
For removeCompetitor: params={"domain":"<competitor domain>"}
For generateReport: params={}
For generateStrategy: params={}
For findContentGaps: params={}
For getTopRecommendations: params={}
For getAuditSummary: params={}
For generateBlogIdeas: params={"topic":"<topic>"}
For optimizeMetaTags: params={"pageUrl":"<pageUrl or keyword>"}
For scrapeCompetitorData: params={"url":"<competitor url>", "target":"<what to extract (e.g. pricing, products)>"}
For discoverCompetitors: params={}
For hijackTrend: params={}
For autopilot (the user tells you their own website and wants everything done: competitors found, sites read, report written): params={"domain":"<their website>"}
For unknown requests: tool="getTopRecommendations", params={}, confidence=0.3

Respond with JSON only, no explanation.`;

    try {
      const completion = await this.router.generate({
        prompt,
        systemInstruction: 'You classify user voice commands. Reply with valid JSON only.',
        task: AiTask.FAST,
        provider: AiProvider.SARVAM,
        organizationId: undefined,
        jsonSchema: INTENT_SCHEMA as unknown as Record<string, unknown>,
      });

      if (completion.refused || !completion.text.trim()) {
        return this.fallbackIntent(text);
      }

      const parsed = JSON.parse(completion.text) as VoiceIntent;
      if (!ALLOWED_TOOLS.has(parsed.tool)) {
        return this.fallbackIntent(text);
      }
      return { ...parsed, confidence: parsed.confidence ?? 0.5 };
    } catch (err) {
      this.logger.warn(`Intent classification failed: ${err.message}`);
      return this.fallbackIntent(text);
    }
  }

  private fallbackIntent(text: string): VoiceIntent {
    const lower = text.toLowerCase();
    if (lower.includes('crawl') || lower.includes('scan') || lower.includes('audit my website')) {
      return { tool: 'crawlWebsite', params: {}, confidence: 0.8 };
    }
    if (lower.includes('competitor') && lower.includes('add')) {
      return { tool: 'addCompetitor', params: {}, confidence: 0.6, clarification: 'Which competitor domain should I add?' };
    }
    if (lower.includes('content gap') || lower.includes('gap')) {
      return { tool: 'findContentGaps', params: {}, confidence: 0.8 };
    }
    if (lower.includes('opportunit')) {
      return { tool: 'detectOpportunities', params: {}, confidence: 0.8 };
    }
    if (lower.includes('report')) {
      return { tool: 'generateReport', params: {}, confidence: 0.7 };
    }
    if (lower.includes('strateg')) {
      return { tool: 'generateStrategy', params: {}, confidence: 0.7 };
    }
    if (lower.includes('scrape') || lower.includes('fetch data') || lower.includes('get pricing from')) {
      // Very crude fallback extraction
      const urlMatch = lower.match(/(https?:\/\/[^\s]+|[a-z0-9-]+\.[a-z]{2,})/);
      return { 
        tool: 'scrapeCompetitorData', 
        params: { url: urlMatch ? urlMatch[0] : '', target: 'pricing and products' }, 
        confidence: 0.7 
      };
    }
    if (lower.includes('track') || lower.includes('find my competitor') || lower.includes('discover competitor') || lower.includes('who are my competitor')) {
      return { tool: 'discoverCompetitors', params: {}, confidence: 0.8 };
    }
    if (lower.includes('trend') || lower.includes('hijack') || lower.includes('write a post') || lower.includes('social post') || lower.includes('social media')) {
      return { tool: 'hijackTrend', params: {}, confidence: 0.8 };
    }
    return { tool: 'getTopRecommendations', params: {}, confidence: 0.4 };
  }

  // ─── Intent → action ─────────────────────────────────────────────────────────

  private async handleIntent(
    intent: VoiceIntent,
    projectId: string | undefined,
    userId: string,
    orgId: string,
  ): Promise<VoiceAgentResult> {
    if (intent.clarification && intent.confidence < 0.5) {
      return {
        success: true,
        tool: null,
        data: null,
        spokenSummary: intent.clarification,
      };
    }

    const toolDef = VOICE_TOOLS[intent.tool];
    if (!toolDef) {
      return { success: false, tool: null, data: null, spokenSummary: "Sorry, I didn't understand that. Could you rephrase?" };
    }

    // Confirmation guard
    if (toolDef.requiresConfirmation) {
      const confirmMessage = this.buildConfirmationMessage(intent.tool, intent.params);
      return {
        success: true,
        tool: intent.tool,
        data: null,
        spokenSummary: confirmMessage,
        confirmationRequired: { message: confirmMessage, blocking: true },
      };
    }

    return this.executeTool(intent.tool, intent.params, projectId, userId, orgId);
  }

  private buildConfirmationMessage(tool: VoiceToolName, params: Record<string, any>): string {
    switch (tool) {
      case 'crawlWebsite':
        return "I'll start crawling your website. This may take a few minutes. Should I continue?";
      case 'cancelCrawl':
        return 'Should I cancel the current crawl?';
      case 'addCompetitor':
        return params.domain
          ? `Should I add ${params.domain} as a competitor?`
          : 'Which competitor domain should I add?';
      case 'removeCompetitor':
        return params.domain
          ? `Should I remove ${params.domain} from your competitors?`
          : 'Which competitor should I remove?';
      case 'runSeoAudit':
        return 'Should I run a full SEO audit? This may take a few minutes.';
      case 'generateReport':
        return 'Should I generate a full SEO report?';
      case 'generateStrategy':
        return 'Should I generate an AI-powered SEO strategy? This uses your latest audit data.';
      case 'crawlCompetitor':
        return params.domain
          ? `Should I crawl ${params.domain} for competitor analysis?`
          : 'Which competitor site should I crawl?';
      default:
        return 'Should I proceed with this action?';
    }
  }

  // ─── Tool execution ──────────────────────────────────────────────────────────

  private async executeTool(
    tool: VoiceToolName,
    params: Record<string, any>,
    projectId: string | undefined,
    userId: string,
    orgId: string,
  ): Promise<VoiceAgentResult> {
    this.logger.log(`Executing voice tool: ${tool} for project ${projectId}`);

    try {
      switch (tool) {
        case 'crawlWebsite':
          return await this.tools.crawlWebsite(projectId!, userId, orgId);
        case 'getCrawlStatus':
          return await this.tools.getCrawlStatus(projectId!, userId, orgId);
        case 'cancelCrawl':
          return await this.tools.cancelCrawl(params.jobId, userId, orgId);
        case 'addCompetitor':
          return await this.tools.addCompetitor(projectId!, params.domain, userId, orgId);
        case 'listCompetitors':
          return await this.tools.listCompetitors(projectId!, userId, orgId);
        case 'removeCompetitor':
          return await this.tools.removeCompetitor(projectId!, params.domain, userId, orgId);
        case 'compareWebsites':
          return await this.tools.compareWebsites(projectId!, userId, orgId);
        case 'runSeoAudit':
          return await this.tools.runSeoAudit(projectId!, userId, orgId);
        case 'findContentGaps':
          return await this.tools.findContentGaps(projectId!, userId, orgId);
        case 'detectOpportunities':
          return await this.tools.detectOpportunities(projectId!, userId, orgId);
        case 'getTopRecommendations':
          return await this.tools.getTopRecommendations(projectId!, userId, orgId);
        case 'generateReport':
          return await this.tools.generateReport(projectId!, userId, orgId);
        case 'generateStrategy':
          return await this.tools.generateStrategy(projectId!, userId, orgId);
        case 'getAuditSummary':
          return await this.tools.getAuditSummary(projectId!, userId, orgId);
        case 'crawlCompetitor':
          return await this.tools.crawlCompetitor(projectId!, params.domain, userId, orgId);
        case 'generateBlogIdeas':
          return await this.tools.generateBlogIdeas(projectId!, params.topic, userId, orgId);
        case 'optimizeMetaTags':
          return await this.tools.optimizeMetaTags(projectId!, params.pageUrl, userId, orgId);
        case 'scrapeCompetitorData':
          return await this.tools.scrapeCompetitorData(projectId!, userId, orgId, params.url, params.target);
        case 'discoverCompetitors':
          return await this.tools.discoverCompetitors(projectId!, userId, orgId);
        case 'hijackTrend':
          return await this.tools.hijackTrend(projectId!, userId, orgId);
        case 'autopilot':
          return await this.startAutopilot(String(params.domain ?? ''), projectId, userId, orgId);
        case 'navigate': {
          const destination = (params.destination as string)?.toLowerCase() ?? '';
          const route = NAVIGATE_ROUTES[destination] ?? '/dashboard';
          return {
            success: true,
            tool: 'navigate',
            data: { route },
            spokenSummary: `Opening ${destination}.`,
            navigateTo: route,
          };
        }
        default:
          return { success: false, tool: null, data: null, spokenSummary: "I don't know how to do that yet." };
      }
    } catch (err: any) {
      this.logger.error(`Voice tool ${tool} failed: ${err.message}`);
      return {
        success: false,
        tool,
        data: null,
        spokenSummary: `Something went wrong: ${err.message ?? 'Please try again.'}`,
        error: err.message,
      };
    }
  }

  // ─── Autopilot ───────────────────────────────────────────────────────────────

  /**
   * The autopilot's side of a turn: starting it from "my website is …", and
   * answering its question about competitors. Null when the words are for
   * the normal command flow.
   */
  private async autopilotTurn(req: VoiceChatRequest, userId: string, orgId: string): Promise<VoiceAgentResult | null> {
    const start = matchAutopilotStart(req.text);
    if (start) return this.startAutopilot(start.domain, req.projectId, userId, orgId);
    if (!req.projectId) return null;

    const run = await this.autopilot.activeFor(req.projectId);
    if (!run) return null;
    const lower = req.text.toLowerCase();

    if (run.status === 'AWAITING_CONFIRMATION') {
      const suggestions = ((run.suggestions as any[]) ?? []).map((s) => ({ domain: String(s.domain), name: String(s.name ?? s.domain) }));
      const reply = interpretConfirmation(req.text, suggestions);
      if (reply?.action === 'reject') {
        return this.autopilotResult(
          await this.autopilot.get(run.id, userId),
          "No problem. Tell me your competitors' websites, for example: my competitors are one dot in and two dot com.",
        );
      }
      if (reply?.action === 'confirm') {
        try {
          const view = await this.autopilot.confirm(run.id, userId, reply.domains);
          return this.autopilotResult(
            view,
            `Done. I've added ${listNames(view.competitors.map((c) => c.name))} and started reading their websites. ` +
              "This takes a few minutes. I'll write your full report automatically when they're finished, and you can leave this page in the meantime.",
          );
        } catch (err) {
          return this.autopilotResult(await this.autopilot.get(run.id, userId), (err as Error).message);
        }
      }
    }

    if (/\b(status|progress|how('s| is) it going|done yet|ready yet|what('s| is) happening|update)\b/.test(lower)) {
      const view = await this.autopilot.get(run.id, userId);
      return this.autopilotResult(view, describeRun(view));
    }
    return null;
  }

  private async startAutopilot(domain: string, projectId: string | undefined, userId: string, orgId: string): Promise<VoiceAgentResult> {
    if (!domain) {
      return { success: false, tool: 'autopilot', data: null, spokenSummary: "What's your website address? For example: my website is brandkettle dot co dot in." };
    }
    try {
      const view = await this.autopilot.start({ userId, organizationId: orgId, domain, projectId });
      const resumed = view.status !== 'DISCOVERING';
      return this.autopilotResult(
        view,
        resumed
          ? `I'm already working on ${view.domain}. ${describeRun(view)}`
          : `Great. I've set up ${view.domain} and started reading your website. Now I'm looking for your competitors. I'll show you what I find in a few seconds.`,
      );
    } catch (err) {
      return { success: false, tool: 'autopilot', data: null, spokenSummary: (err as Error).message, error: (err as Error).message };
    }
  }

  private autopilotResult(view: AutopilotView, spokenSummary: string): VoiceAgentResult {
    return {
      success: true,
      tool: 'autopilot',
      data: { runId: view.id, projectId: view.projectId },
      spokenSummary,
      uiPayload: { type: 'autopilot', runId: view.id, projectId: view.projectId },
    };
  }

  // ─── Helpers ─────────────────────────────────────────────────────────────────

  private async persistMessage(sessionId: string, role: 'user' | 'assistant', content: string) {
    try {
      await this.prisma.voiceMessage.create({ data: { sessionId, role, content } });
    } catch (err) {
      this.logger.warn(`Failed to persist voice message: ${err.message}`);
    }
  }
}

/** Where a run has got to, in a sentence or two to speak. */
export function describeRun(view: AutopilotView): string {
  switch (view.status) {
    case 'DISCOVERING':
      return "I'm still looking for your competitors.";
    case 'AWAITING_CONFIRMATION':
      return view.suggestions.length
        ? `I found ${listNames(view.suggestions.map((s) => s.name))}. Which two or three do you really compete with? Name them, or say yes to keep the top three.`
        : "I couldn't find your competitors on my own. Tell me their websites and I'll carry on.";
    case 'RUNNING': {
      const pending = view.sites.filter((s) => s.crawl === 'PENDING' || s.crawl === 'RUNNING');
      return view.step === 'REPORT'
        ? "All websites are read. I'm writing your report now."
        : pending.length
          ? `I'm still reading ${listNames(pending.map((s) => (s.role === 'you' ? 'your website' : s.name)))}. Your report comes right after.`
          : "The websites are read. Your report is next.";
    }
    case 'DONE':
      return 'Your competitor report is ready. Open Competitor Intelligence, Full Report to read or download it.';
    case 'FAILED':
      return `That run stopped: ${view.error ?? 'something went wrong'}.`;
    default:
      return 'That run was stopped.';
  }
}
