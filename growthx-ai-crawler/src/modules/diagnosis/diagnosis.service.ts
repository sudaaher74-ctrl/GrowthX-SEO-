import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { MultiAiRouterService } from '../ai-search/multi-ai-router/multi-ai-router.service';
import { AiTask } from '../ai-search/multi-ai-router/multi-ai-router.types';
import {
  DiagnosisResult,
  EvidenceRecord,
  ParsedQuestion,
  QuestionCategory,
  SourceStatus,
} from './diagnosis.types';

@Injectable()
export class DiagnosisService {
  private readonly history = new Map<string, DiagnosisResult[]>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly aiRouter: MultiAiRouterService,
  ) {}

  parseQuestion(question: string): ParsedQuestion {
    const q = question.toLowerCase();
    const domainMatch = q.match(/\b([a-z0-9-]+\.(?:com|in|co\.in|org|net|io|ai))\b/i);
    let category: QuestionCategory = 'general';

    if (/impression|click|ctr|rank|position|snippet|keyword|query|gsc|search console/.test(q)) {
      category = 'search_visibility';
    } else if (/contact|lead|enquir|conversion|bounce|form|call|checkout|order|visit.*but/.test(q)) {
      category = 'conversion';
    } else if (/competitor|rival|beating|ahead|outrank/.test(q)) {
      category = 'competitor';
    } else if (/ai|chatgpt|perplexity|gemini|claude|recommend|citation|mention/.test(q)) {
      category = 'ai_visibility';
    } else if (/drop|fell|decline|changed|this month|last month|worse/.test(q)) {
      category = 'change_investigation';
    } else if (/service|focus|invest|opportunity|grow|which page/.test(q)) {
      category = 'business_opportunity';
    }

    const keywords = q
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 3);

    return {
      category,
      targetDomainMentioned: domainMatch ? domainMatch[1].toLowerCase() : null,
      keywords: [...new Set(keywords)].slice(0, 8),
      rawQuestion: question,
    };
  }

  async investigate(
    projectId: string,
    question: string,
    clientContext?: Record<string, unknown>,
  ): Promise<DiagnosisResult> {
    const project = await this.prisma.project.findUnique({ where: { id: projectId } });
    if (!project) throw new NotFoundException('Project not found');

    const parsed = this.parseQuestion(question);
    const projectDomain = project.name.toLowerCase().replace(/^www\./, '');

    // Acceptance rule: never answer a question about another domain using this workspace's private data
    if (
      parsed.targetDomainMentioned &&
      parsed.targetDomainMentioned !== projectDomain &&
      !parsed.targetDomainMentioned.includes(projectDomain) &&
      parsed.category !== 'competitor'
    ) {
      throw new BadRequestException(
        `The domain "${parsed.targetDomainMentioned}" does not match the active workspace (${project.name}). Switch to that project or ask about ${project.name}.`,
      );
    }

    const evidence: EvidenceRecord[] = [];
    const unknowns: string[] = [];
    const sourceStatuses: SourceStatus[] = [];
    const investigationSteps: string[] = [];

    const ctx = (clientContext ?? {}) as Record<string, any>;
    const healthScore = typeof ctx.healthScore === 'number' ? ctx.healthScore : null;
    const gscConnected = Boolean(ctx.gscConnected || ctx.gscSummary?.clicks != null || (Array.isArray(ctx.topQueries) && ctx.topQueries.length > 0));
    const clicks = typeof ctx.gscSummary?.clicks === 'number' ? ctx.gscSummary.clicks : null;
    const impressions = typeof ctx.gscSummary?.impressions === 'number' ? ctx.gscSummary.impressions : null;
    const ga4Sessions = typeof ctx.ga4Summary?.sessions === 'number' ? ctx.ga4Summary.sessions : null;
    const ga4KeyEvents = typeof ctx.ga4Summary?.keyEvents === 'number' ? ctx.ga4Summary.keyEvents : null;
    const ga4Connected = Boolean(ctx.ga4Connected || ga4Sessions !== null);

    investigationSteps.push(`1. Classified question as "${parsed.category.replace(/_/g, ' ')}" for ${project.name}.`);

    if (healthScore !== null) {
      sourceStatuses.push({ source: 'WEBSITE_AUDIT', state: 'CONNECTED_WITH_DATA', dateRange: 'Latest completed crawl' });
      evidence.push({
        id: 'ev-audit-score',
        source: 'WEBSITE_AUDIT',
        entity: project.name,
        metricLabel: 'Site Health Score',
        value: `${healthScore}/100`,
        dateRange: 'Latest completed crawl',
        status: 'MEASURED',
      });
    } else {
      sourceStatuses.push({ source: 'WEBSITE_AUDIT', state: 'NOT_MEASURED' });
      unknowns.push('No completed Website Audit score is available yet.');
    }

    if (gscConnected && clicks !== null) {
      sourceStatuses.push({ source: 'GSC', state: 'CONNECTED_WITH_DATA', dateRange: 'Last 28 days' });
      evidence.push({
        id: 'ev-gsc-summary',
        source: 'GSC',
        entity: project.name,
        metricLabel: 'Google Search (28d)',
        value: `${clicks} clicks · ${impressions ?? 'unknown'} impressions`,
        dateRange: 'Last 28 days',
        status: 'MEASURED',
      });
    } else if (gscConnected) {
      sourceStatuses.push({ source: 'GSC', state: 'CONNECTED_ZERO_RESULTS', dateRange: 'Last 28 days' });
      unknowns.push('Google Search Console is connected, but no clicks/impressions were returned for this period.');
    } else {
      sourceStatuses.push({ source: 'GSC', state: 'DISCONNECTED' });
      unknowns.push('Google Search Console is not connected.');
    }

    if (ga4Connected && ga4Sessions !== null) {
      sourceStatuses.push({ source: 'GA4', state: 'CONNECTED_WITH_DATA', dateRange: 'Last 28 days' });
      evidence.push({
        id: 'ev-ga4-sessions',
        source: 'GA4',
        entity: project.name,
        metricLabel: 'GA4 Website Visits (28d)',
        value: `${ga4Sessions} sessions${ga4KeyEvents === null ? ' (key events not configured)' : ` · ${ga4KeyEvents} key events`}`,
        dateRange: 'Last 28 days',
        status: 'MEASURED',
      });
      if (ga4KeyEvents === null || ga4KeyEvents === 0) {
        unknowns.push('GA4 conversion key events (leads/purchases) are not configured or zero; conversion rate cannot be calculated.');
      }
      if (Array.isArray(ctx.ga4LandingPages) && ctx.ga4LandingPages.length > 0) {
        for (const lp of ctx.ga4LandingPages.slice(0, 10)) {
          evidence.push({
            id: `ev-ga4-lp-${String(lp.page)}`,
            source: 'GA4',
            entity: String(lp.page),
            url: String(lp.page),
            metricLabel: `Landing Page (${lp.page})`,
            value: `${lp.sessions ?? 0} sessions · ${lp.keyEvents ?? 0} displayed key events`,
            dateRange: 'Last 28 days',
            status: 'MEASURED',
          });
        }
      }
    } else {
      sourceStatuses.push({ source: 'GA4', state: 'DISCONNECTED' });
      if (parsed.category === 'conversion') {
        unknowns.push('Google Analytics 4 traffic data is not connected.');
      }
    }

    // Check specific page or query mentioned in question (e.g., Panvel page)
    if (Array.isArray(ctx.gscPages)) {
      const matchedPage = ctx.gscPages.find((p: any) =>
        parsed.keywords.some((kw) => String(p.key || '').toLowerCase().includes(kw)),
      );
      if (matchedPage) {
        investigationSteps.push(`2. Matched GSC page record: ${matchedPage.key} (${matchedPage.clicks ?? 0} clicks, ${matchedPage.impressions ?? 0} impressions).`);
        evidence.push({
          id: 'ev-gsc-page-match',
          source: 'GSC',
          entity: String(matchedPage.key),
          url: String(matchedPage.key),
          metricLabel: 'Page Search Performance',
          value: `${matchedPage.clicks ?? 0} clicks · ${matchedPage.impressions ?? 0} impr · pos ${matchedPage.position ?? '—'}`,
          dateRange: 'Last 28 days',
          status: 'MEASURED',
        });
      }
    }

    if (Array.isArray(ctx.topQueries) && ctx.topQueries.length > 0) {
      const q0 = ctx.topQueries[0];
      evidence.push({
        id: 'ev-gsc-top-query',
        source: 'GSC',
        entity: String(q0.query || 'Top query'),
        metricLabel: 'Top Query Performance',
        value: `${q0.clicks ?? 0} clicks · ${q0.impressions ?? 0} impr · pos ${q0.position ?? '—'}`,
        dateRange: 'Last 28 days',
        status: 'MEASURED',
      });
    }

    if (Array.isArray(ctx.competitors) && ctx.competitors.length > 0) {
      evidence.push({
        id: 'ev-competitors',
        source: 'COMPETITOR',
        entity: ctx.competitors.join(', '),
        metricLabel: 'Tracked Competitors',
        value: `${ctx.competitors.length} domain(s)`,
        dateRange: 'Current workspace',
        status: 'MEASURED',
      });
    }

    if (ctx.aiVisibility && typeof ctx.aiVisibility.checked === 'number' && ctx.aiVisibility.checked > 0) {
      const pct = Math.round(((ctx.aiVisibility.cited ?? 0) / ctx.aiVisibility.checked) * 100);
      evidence.push({
        id: 'ev-ai-visibility',
        source: 'AI_VISIBILITY',
        entity: project.name,
        metricLabel: 'AI Citation Rate (sampled)',
        value: `${pct}% (${ctx.aiVisibility.cited ?? 0}/${ctx.aiVisibility.checked} checks)`,
        dateRange: 'Latest AI Visibility scan',
        status: 'MEASURED',
      });
    }

    const systemInstruction = [
      'You are Reigel, an evidence-based Business Diagnosis Assistant.',
      'Strict rules:',
      '- Never claim GSC is disconnected if gscConnected is true or clicks/impressions are present.',
      '- Never call a page invisible if it has recorded clicks or impressions.',
      '- Separate Measured facts, Likely explanations (hypotheses), and Needs verification.',
      '- Never invent competitor pages, rankings, or traffic.',
      '- Do not use markdown asterisks (**) or ### headings. Use clean plain text.',
      'Return valid JSON matching: { "directAnswer": string, "measured": string[], "likelyExplanations": string[], "needsVerification": string[], "actions": [{ "title": string, "target": string, "reason": string, "metricToMonitor": string, "priority": "HIGH"|"MEDIUM"|"LOW", "effort": "LOW"|"MEDIUM"|"HIGH" }] }',
    ].join('\n');

    const prompt = `Workspace: ${project.name}\nCategory: ${parsed.category}\nQuestion: ${question}\nVerified Evidence:\n${JSON.stringify(evidence)}\nAdditional Context:\n${JSON.stringify(ctx)}`;

    let directAnswer = 'Investigation complete based on your current workspace evidence.';
    let measured: string[] = evidence.map((e) => `${e.metricLabel}: ${e.value} (${e.dateRange})`);
    let likelyExplanations: string[] = [];
    let needsVerification: string[] = [...unknowns];
    let actions = [
      {
        title: 'Review top priority issues in Action Plan',
        target: project.name,
        reason: 'Address measured technical and content gaps tied to your business goals.',
        metricToMonitor: 'Site Health Score & 28d Google Clicks',
        priority: 'HIGH' as const,
        effort: 'MEDIUM' as const,
      },
    ];

    try {
      const completion = await this.aiRouter.generate({
        task: AiTask.SEO_ANALYSIS,
        organizationId: project.organizationId,
        systemInstruction,
        prompt,
        maxTokens: 1000,
      });
      const parsedJson = JSON.parse(completion.text.replace(/```json|```/g, '').trim());
      if (parsedJson.directAnswer) directAnswer = String(parsedJson.directAnswer);
      if (Array.isArray(parsedJson.measured)) measured = parsedJson.measured.map(String);
      if (Array.isArray(parsedJson.likelyExplanations)) likelyExplanations = parsedJson.likelyExplanations.map(String);
      if (Array.isArray(parsedJson.needsVerification)) needsVerification = parsedJson.needsVerification.map(String);
      if (Array.isArray(parsedJson.actions) && parsedJson.actions.length > 0) actions = parsedJson.actions;

      // Answer validation: block contradictory "disconnected" claims when live data is present
      const lowerAns = directAnswer.toLowerCase();
      if (
        (gscConnected && /search console.*(not connected|disconnected|unavailable)/.test(lowerAns)) ||
        (ga4Connected && /(ga4|analytics|traffic).*(not connected|disconnected|unavailable)/.test(lowerAns))
      ) {
        directAnswer = `Measured data for ${project.name} (last 28 days): ${evidence
          .slice(0, 4)
          .map((e) => `${e.metricLabel}: ${e.value}`)
          .join(' | ')}.`;
        measured = evidence.map((e) => `${e.metricLabel}: ${e.value} (${e.dateRange})`);
      }
    } catch {
      // Fallback to deterministic evidence-based summary if AI JSON parsing fails
      directAnswer = `Based on ${evidence.length} measured evidence record(s) for ${project.name}, here is what we found for your ${parsed.category.replace(/_/g, ' ')} question.`;
    }

    const result: DiagnosisResult = {
      id: `diag-${Date.now()}`,
      projectId,
      domain: project.name,
      question,
      category: parsed.category,
      directAnswer,
      sourceStatuses,
      investigationSteps,
      evidence,
      diagnosis: {
        measured,
        likelyExplanations,
        needsVerification,
      },
      actions,
      unknowns,
      createdAt: new Date().toISOString(),
      aiTaskUsed: AiTask.SEO_ANALYSIS,
    };

    const existing = this.history.get(projectId) ?? [];
    this.history.set(projectId, [result, ...existing].slice(0, 20));
    return result;
  }

  getHistory(projectId: string): DiagnosisResult[] {
    return this.history.get(projectId) ?? [];
  }
}
