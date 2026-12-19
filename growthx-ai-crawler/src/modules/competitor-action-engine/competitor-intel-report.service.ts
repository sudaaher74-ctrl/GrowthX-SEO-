import { forwardRef, Inject, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { FindingSyncService } from '../opportunities/finding-sync.service';
import { AiTask, MultiAiRouterService } from '../ai-search/multi-ai-router/multi-ai-router.service';
import { extractAndParseJson } from '../ai-engine/utils/json-extractor.util';
import { brandTerms, questionGroup } from '../ai-visibility/questions/question-group';
import { normalizeDomain } from '../ai-visibility/citation/citation-detector';
import { HEALTHY_PAGE } from '../crawler/page-outcome';
import {
  ComparisonReadiness,
  CrawlDiagnosticSummary,
  meetsDomainComparisonThreshold,
} from '../crawler/crawl-diagnostics';
import { CompetitorSeoReportService, SideBySide } from './competitor-seo-report.service';
import { AdvantagePage, CompetitorComparisonScope, LONG_PAGE_WORDS, OfferingScopeContext, RivalAdvantages, computeAdvantages, dedupePages } from './rival-advantages';
import { ContentIdeas, ContentIdeasService } from '../content-ideas/content-ideas.service';
import {
  BusinessContextSummary,
  ReportGrowthPlaybook,
  buildPlaybookSchemaSnippet,
  formatBusinessContextForPrompt,
  normalisePlaybook,
} from '../report-context/report-playbook.types';
import { UnifiedReportContextService } from '../report-context/unified-report-context.service';
import {
  ExecutivePdfWhiteLabel,
  renderHtmlToPdfBuffer,
} from '../report-context/executive-pdf-chrome';
import { renderCompetitorExecutivePdfHtml } from './competitor-intel-report-pdf';

/** Rivals read into one report; the rest are named as not included. */
export const MAX_RIVALS = 7;

/**
 * Comparison rows that measure what a site has. The report's other rows count
 * problems, and a rival's problems are not something the customer can act on.
 */
const STRENGTH_ROWS = new Set([
  'Indexable pages',
  'Service pages',
  'Location pages',
  'Articles and guides',
  'Pages with structured data',
]);

export interface ReportYou {
  name: string;
  domain: string;
  crawledAt: string | null;
  pagesCrawled: number | null;
  blockedPages?: number;
  crawlDiagnostics?: CrawlDiagnosticSummary | null;
}

export interface ReportRival {
  name: string;
  domain: string;
  crawledAt: string | null;
  pagesCrawled: number | null;
  blockedPages?: number;
  comparisonState?: ComparisonReadiness;
  crawlDiagnostics?: CrawlDiagnosticSummary | null;
  /** Buyer questions to AI assistants whose answer named this rival. Null when none were asked. */
  aiMentions: number | null;
  googleRating: number | null;
  googleReviews: number | null;
  /** Their counts against yours, on things a site has. */
  comparison: SideBySide[];
  /** Null when either site has no completed crawl to compare. */
  advantages: RivalAdvantages | null;
  /** Product/pricing highlights detected on this rival's site, when crawled. */
  catalogHighlights?: Array<{ name: string; price: string | null }>;
  /** Offer, delivery, or trust positioning claims detected on this rival's site. */
  marketingSignals?: string[];
  notes: string[];
}

export interface ReportFacts {
  you: ReportYou | null;
  /** Buyer questions asked to AI assistants, and how many named you. */
  aiAnswers: { asked: number; namedYou: number };
  rivals: ReportRival[];
  notIncluded: string[];
  /** Shared business, offerings, micro-area coverage, catalog, and GBP context. */
  businessContext?: BusinessContextSummary | null;
  /** 'in_scope' = compare only on your active offerings; 'all' = include full rival catalog. */
  comparisonScope?: CompetitorComparisonScope;
}

export type Priority = 'high' | 'medium' | 'low';

/** Something rivals have that you do not, and how to close it. */
export interface ReportGap {
  title: string;
  priority: Priority;
  /** The rivals that have it. */
  rivals: string[];
  evidence: string;
  whyItHelpsThemRank: string;
  howToBeatIt: string[];
  effort: 'low' | 'medium' | 'high';
}

export interface ReportAnalysis {
  executiveSummary: string;
  whyTheyRank: Array<{ competitor: string; threat: Priority; reasons: Array<{ factor: string; evidence: string }> }>;
  gaps: ReportGap[];
  whereYouLead: string[];
  plan: Array<{ week: string; actions: string[] }>;
  dataGaps: string[];
  /** 7-layer hyper-local growth playbook: possibilities, counter-attack methods, copy-paste assets, 90-day roadmap. */
  playbook?: ReportGrowthPlaybook;
}

export interface CompetitorIntelReport {
  generatedAt: string;
  facts: ReportFacts;
  analysis: ReportAnalysis | null;
  /** The model that wrote the analysis, as the router reports it. */
  model: string | null;
  /** Why there is no analysis, when there is none. The facts are still usable. */
  analysisError: string | null;
  /** Search phrases and blog posts Gemini suggests, from your pages and the rivals' topics. Absent on older reports. */
  ideas?: ContentIdeas | null;
  /** Why there are no suggestions, when there are none. */
  ideasError?: string | null;
  /** The stored copy of this report, when it could be saved. */
  snapshotId?: string | null;
}

const PRIORITIES: Priority[] = ['high', 'medium', 'low'];
const str = (v: unknown, fallback = ''): string => (typeof v === 'string' && v.trim() ? v.trim() : fallback);
const strList = (v: unknown): string[] => (Array.isArray(v) ? v.map((x) => str(x)).filter(Boolean) : []);
const priority = (v: unknown): Priority => {
  const p = str(v).toLowerCase();
  if (p === 'critical') return 'high';
  return (PRIORITIES as string[]).includes(p) ? (p as Priority) : 'medium';
};
const list = (v: unknown): any[] => (Array.isArray(v) ? v : []);

/**
 * Coerces whatever the model returned into the report's shape. A missing
 * field becomes empty rather than failing the whole report, and a priority
 * outside the known ones is read as medium.
 */
export function normaliseAnalysis(raw: unknown): ReportAnalysis {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const gaps = list(r.gaps).map((g): ReportGap => {
    const effort = str(g?.effort).toLowerCase();
    return {
      title: str(g?.title, 'Untitled gap'),
      priority: priority(g?.priority),
      rivals: strList(g?.rivals),
      evidence: str(g?.evidence),
      whyItHelpsThemRank: str(g?.whyItHelpsThemRank),
      howToBeatIt: strList(g?.howToBeatIt),
      effort: effort === 'low' || effort === 'high' ? effort : 'medium',
    };
  });
  gaps.sort((a, b) => PRIORITIES.indexOf(a.priority) - PRIORITIES.indexOf(b.priority));

  return {
    executiveSummary: str(r.executiveSummary),
    whyTheyRank: list(r.whyTheyRank)
      .map((c) => ({
        competitor: str(c?.competitor),
        threat: priority(c?.threat),
        reasons: list(c?.reasons)
          .map((x) => ({ factor: str(x?.factor), evidence: str(x?.evidence) }))
          .filter((x) => x.factor),
      }))
      .filter((c) => c.competitor),
    gaps,
    whereYouLead: strList(r.whereYouLead),
    plan: list(r.plan).map((w, i) => ({ week: str(w?.week, `Week ${i + 1}`), actions: strList(w?.actions) })),
    dataGaps: strList(r.dataGaps),
    ...(normalisePlaybook(r.playbook) ? { playbook: normalisePlaybook(r.playbook) } : {}),
  };
}

/**
 * The full competitor report: why each rival is likely to rank where you do
 * not, what their sites have that yours lacks, and a plan to close it,
 * written by Gemini Flash Lite.
 *
 * Built from every part of Competitor Intelligence that measures a rival's
 * strengths: the topic gaps, page coverage, structured data, content depth,
 * AI answers and Google reviews. A rival's own site problems are left out on
 * purpose; the customer cannot fix them, and they say nothing about why that
 * rival is winning. The model is given the measured facts and told to use
 * nothing else, and the facts are returned alongside it so the report is
 * downloadable even when the analysis could not be made.
 */
@Injectable()
export class CompetitorIntelReportService {
  private readonly logger = new Logger(CompetitorIntelReportService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly seoReport: CompetitorSeoReportService,
    private readonly router: MultiAiRouterService,
    @Optional() private readonly contentIdeas?: ContentIdeasService,
    @Optional() @Inject(forwardRef(() => FindingSyncService)) private readonly findingSync?: FindingSyncService,
    @Optional() private readonly reportContext?: UnifiedReportContextService,
  ) {}

  async gatherFacts(
    projectId: string,
    scope: CompetitorComparisonScope = 'in_scope',
  ): Promise<ReportFacts> {
    const [project, competitors, businessContext, rivalCatalogRows, rivalSignalRows] = await Promise.all([
      this.prisma.project.findUnique({
        where: { id: projectId },
        select: { name: true, websites: { select: { id: true, domain: true }, take: 1 } },
      }),
      this.prisma.competitorDomain.findMany({
        where: { projectId },
        select: { id: true, domain: true, websiteId: true, localRating: true, localReviewCount: true },
        orderBy: { createdAt: 'asc' },
      }),
      this.reportContext ? this.reportContext.buildForProject(projectId) : Promise.resolve(null),
      this.prisma.catalogProduct?.findMany
        ? this.prisma.catalogProduct
            .findMany({
              where: { projectId, competitorId: { not: null } },
              orderBy: { completenessScore: 'desc' },
              take: 40,
              select: { competitorId: true, name: true, priceMinorUnits: true, currency: true },
            })
            .catch(() => [] as Array<{ competitorId: string | null; name: string | null; priceMinorUnits: number | null; currency: string | null }>)
        : Promise.resolve([] as Array<{ competitorId: string | null; name: string | null; priceMinorUnits: number | null; currency: string | null }>),
      this.prisma.marketingSignal?.findMany
        ? this.prisma.marketingSignal
            .findMany({
              where: { projectId, competitorId: { not: null } },
              take: 40,
              select: { competitorId: true, text: true },
            })
            .catch(() => [] as Array<{ competitorId: string | null; text: string }>)
        : Promise.resolve([] as Array<{ competitorId: string | null; text: string }>),
    ]);

    let you: ReportYou | null = null;
    let yourPages: AdvantagePage[] | null = null;
    const website = project?.websites[0];
    if (website) {
      const job = await this.latestCrawl(website.id);
      const [fetchedYourPages, yourBlocked] = job
        ? await Promise.all([this.pagesOf(job.id), this.blockedCountOf(job.id)])
        : [null, 0];
      yourPages = fetchedYourPages;
      you = {
        name: project?.name ?? website.domain,
        domain: website.domain,
        crawledAt: job?.finishedAt?.toISOString() ?? null,
        pagesCrawled: yourPages ? yourPages.length : (job?.pagesCrawled ?? null),
        ...(yourBlocked > 0 ? { blockedPages: yourBlocked } : {}),
      };
    }

    const mentions = await this.aiMentions(projectId, project?.name, website ? [website.domain] : []);

    const offeringScope: OfferingScopeContext | undefined = businessContext?.offerings?.length
      ? {
          offerings: businessContext.offerings,
          serviceAreas: [
            ...(businessContext.serviceAreas ?? []),
            ...(businessContext.coveredAreas ?? []),
            ...(businessContext.missingAreas ?? []),
          ],
          mode: scope,
        }
      : undefined;

    const rivals: ReportRival[] = [];
    for (const c of competitors.slice(0, MAX_RIVALS)) {
      const r = await this.seoReport.report(projectId, c.id);
      const theirJob = c.websiteId ? await this.latestReadableCrawl(c.websiteId) : null;
      const [theirPages, theirBlocked] = theirJob
        ? await Promise.all([this.pagesOf(theirJob.id), this.blockedCountOf(theirJob.id)])
        : [null, 0];
      const diag = r.crawl.diagnostics ?? null;
      const theirReadableCount = theirPages ? theirPages.length : 0;
      const compState: ComparisonReadiness =
        theirReadableCount === 0
          ? 'UNAVAILABLE'
          : diag
            ? diag.comparisonState
            : (r.comparisonState ?? 'READY');
      const canComputeAdvantages = Boolean(
        yourPages &&
          yourPages.length > 0 &&
          theirPages &&
          theirPages.length > 0 &&
          compState !== 'UNAVAILABLE' &&
          (!diag || meetsDomainComparisonThreshold(diag)),
      );
      const hasReviews = (c.localReviewCount ?? 0) > 0;
      const catalogHighlights = rivalCatalogRows
        .filter((row) => row.competitorId === c.id && Boolean(row.name?.trim()))
        .slice(0, 6)
        .map((row) => {
          const major = row.priceMinorUnits != null && row.priceMinorUnits > 0 ? row.priceMinorUnits / 100 : null;
          const code = (row.currency || 'INR').toUpperCase();
          const sym = code === 'INR' ? '₹' : code === 'USD' ? '$' : `${code} `;
          return {
            name: row.name!.trim(),
            price: major != null ? `${sym}${Number.isInteger(major) ? major : major.toFixed(2)}` : null,
          };
        });
      const marketingSignals = [
        ...new Set(
          rivalSignalRows
            .filter((row) => row.competitorId === c.id && Boolean(row.text?.trim()))
            .map((row) => row.text.trim()),
        ),
      ].slice(0, 5);
      rivals.push({
        name: r.competitor.name,
        domain: r.competitor.domain,
        crawledAt: r.crawl.crawledAt,
        pagesCrawled: theirPages ? theirPages.length : r.crawl.pagesCrawled,
        ...(theirBlocked > 0 ? { blockedPages: theirBlocked } : {}),
        comparisonState: compState,
        ...(diag ? { crawlDiagnostics: diag } : {}),
        aiMentions: mentions.asked ? (mentions.byDomain.get(normalizeDomain(c.domain)) ?? 0) : null,
        googleRating: hasReviews ? (c.localRating ?? null) : null,
        googleReviews: hasReviews ? c.localReviewCount : null,
        comparison: r.comparison.filter((row) => STRENGTH_ROWS.has(row.label)),
        advantages: canComputeAdvantages ? computeAdvantages(yourPages!, theirPages!, offeringScope) : null,
        ...(catalogHighlights.length ? { catalogHighlights } : {}),
        ...(marketingSignals.length ? { marketingSignals } : {}),
        notes: r.notes,
      });
    }

    return {
      you,
      aiAnswers: { asked: mentions.asked, namedYou: mentions.namedYou },
      rivals,
      notIncluded: competitors.slice(MAX_RIVALS).map((c) => c.domain),
      ...(businessContext ? { businessContext } : {}),
      comparisonScope: scope,
    };
  }

  private latestCrawl(websiteId: string) {
    return this.prisma.crawlJob.findFirst({
      where: { websiteId, status: 'COMPLETED' },
      orderBy: { finishedAt: 'desc' },
      select: { id: true, finishedAt: true, pagesCrawled: true },
    });
  }

  /**
   * Preserves the most recent completed crawl with readable pages when a newer
   * refresh crawl got 0 readable pages (e.g., temporary block/timeout).
   */
  private async latestReadableCrawl(websiteId: string) {
    if (typeof (this.prisma.crawlJob as any)?.findMany !== 'function') {
      return this.latestCrawl(websiteId);
    }
    const jobs = await this.prisma.crawlJob.findMany({
      where: { websiteId, status: 'COMPLETED' },
      orderBy: { finishedAt: 'desc' },
      take: 5,
      select: { id: true, finishedAt: true, pagesCrawled: true },
    });
    if (jobs.length === 0) return null;
    if (typeof (this.prisma as any).page?.count !== 'function') return jobs[0];
    for (const job of jobs) {
      const readable = await this.prisma.page.count({ where: { crawlJobId: job.id, ...HEALTHY_PAGE } });
      if (readable > 0) return job;
    }
    return jobs[0];
  }

  private async blockedCountOf(crawlJobId: string): Promise<number> {
    if (typeof (this.prisma as any).page?.count !== 'function') return 0;
    return this.prisma.page.count({
      where: {
        crawlJobId,
        OR: [{ blockedSuspected: true }, { statusCode: { in: [401, 403, 429] } }],
      },
    });
  }

  private async pagesOf(crawlJobId: string): Promise<AdvantagePage[]> {
    const pages = await this.prisma.page.findMany({
      where: { crawlJobId, ...HEALTHY_PAGE },
      select: {
        url: true,
        title: true,
        pageType: true,
        wordCount: true,
        h2: true,
        h3: true,
        schemas: { select: { schemaType: true } },
      },
    });
    return dedupePages(
      pages.map(({ schemas, ...p }) => ({ ...p, schemaTypes: schemas.map((s) => String(s.schemaType)) })),
    );
  }

  /**
   * How often AI assistants named each site when asked buyer questions, from
   * the latest answer of each assistant to each tracked question — the same
   * count the AI Answers tab shows.
   */
  private async aiMentions(projectId: string, projectName: string | null | undefined, domains: string[]) {
    const brand = brandTerms(projectName ?? '', domains.map(normalizeDomain));
    const prompts = await this.prisma.trackedPrompt.findMany({
      where: { projectId, isActive: true },
      select: {
        text: true,
        checks: {
          where: { error: null },
          orderBy: { checkedAt: 'desc' },
          take: 40,
          select: { assistant: true, cited: true, competitorsCited: true },
        },
      },
    });
    const byDomain = new Map<string, number>();
    let asked = 0;
    let namedYou = 0;
    for (const prompt of prompts) {
      if (questionGroup(prompt.text, brand) !== 'BUYER') continue;
      const seen = new Set<string>();
      for (const check of prompt.checks) {
        if (seen.has(check.assistant)) continue;
        seen.add(check.assistant);
        asked += 1;
        if (check.cited) namedYou += 1;
        for (const d of new Set(check.competitorsCited.map(normalizeDomain))) byDomain.set(d, (byDomain.get(d) ?? 0) + 1);
      }
    }
    return { asked, namedYou, byDomain };
  }

  async generate(
    projectId: string,
    organizationId?: string,
    scope: CompetitorComparisonScope = 'in_scope',
  ): Promise<CompetitorIntelReport> {
    const report = await this.write(projectId, organizationId, scope);
    return { ...report, snapshotId: await this.store(projectId, report) };
  }

  /** The most recently generated report for a project, or null when none was ever made. */
  async latest(projectId: string): Promise<CompetitorIntelReport | null> {
    const row = await this.prisma.competitorReportSnapshot.findFirst({
      where: { projectId },
      orderBy: { createdAt: 'desc' },
      select: { id: true, report: true },
    });
    return row ? { ...(row.report as unknown as CompetitorIntelReport), snapshotId: row.id } : null;
  }

  /** Kept so the report can be read again; a failed save never loses the report itself. */
  private async store(projectId: string, report: CompetitorIntelReport): Promise<string | null> {
    try {
      const row = await this.prisma.competitorReportSnapshot.create({
        data: { projectId, report: report as any },
        select: { id: true },
      });
      if (this.findingSync) {
        await this.findingSync.syncProject(projectId, { sources: ['COMPETITOR'] }).catch((err) => {
          this.logger.warn(`[${projectId}] Post-report competitor finding sync failed: ${(err as Error).message}`);
        });
      }
      return row.id;
    } catch (err) {
      this.logger.warn(`[${projectId}] competitor report could not be stored: ${(err as Error).message}`);
      return null;
    }
  }

  private async write(
    projectId: string,
    organizationId?: string,
    scope: CompetitorComparisonScope = 'in_scope',
  ): Promise<CompetitorIntelReport> {
    const facts = await this.gatherFacts(projectId, scope);
    // Side by side, as their own Gemini call: the suggestions draw on what the
    // rivals cover that you do not, and neither call can cost the other.
    const [report, ideas] = await Promise.all([
      this.analyse(facts, projectId, organizationId),
      this.contentIdeas
        ? this.contentIdeas.forReport(projectId, organizationId, ideasContext(facts))
        : { ideas: null, ideasError: null },
    ]);
    return { ...report, ...ideas };
  }

  private async analyse(facts: ReportFacts, projectId: string, organizationId?: string): Promise<CompetitorIntelReport> {
    const base = { generatedAt: new Date().toISOString(), facts };

    try {
      const completion = await this.router.generate({
        prompt: buildPrompt(facts),
        systemInstruction:
          'You are a principal SEO & competitive growth strategist writing for a business owner or agency. Explain why their competitors rank ' +
          'and build a concrete, hyper-local counter-attack plan tailored to this exact business and market. ' +
          'Always return all 4 weeks in plan and the complete 7-layer playbook. Use only the facts given. ' +
          'Never invent rankings, traffic, revenue or numbers not in the facts. Reply with valid JSON only.',
        task: AiTask.COMPETITOR_ANALYSIS,
        allowFallback: true,
        organizationId,
        projectId,
        maxTokens: 10000,
      });
      if (completion.refused || !completion.text.trim()) {
        return { ...base, analysis: null, model: completion.model, analysisError: 'Gemini returned no analysis. Try again.' };
      }
      const parsed = normaliseAnalysis(extractAndParseJson(completion.text));
      return {
        ...base,
        analysis: parsed,
        model: completion.model,
        analysisError: null,
      };
    } catch (err) {
      this.logger.warn(`[${projectId}] competitor report analysis failed: ${(err as Error).message}`);
      return {
        ...base,
        analysis: null,
        model: null,
        analysisError: `The analysis could not be written: ${(err as Error).message}`.slice(0, 400),
      };
    }
  }

  /** Renders the latest (or freshly generated) Competitor Intelligence report as a boardroom A4 PDF. */
  async exportPdf(
    projectId: string,
    organizationId?: string,
  ): Promise<{ buffer: Buffer; filename: string }> {
    const project = await this.prisma.project.findFirst({
      where: organizationId ? { id: projectId, organizationId } : { id: projectId },
      select: {
        name: true,
        websites: { select: { domain: true }, take: 1 },
        organization: {
          select: {
            whiteLabelEnabled: true,
            agencyName: true,
            logoUrl: true,
            brandColor: true,
            contactLine: true,
            footerText: true,
          },
        },
      },
    });
    if (!project) throw new NotFoundException('Project not found.');

    const report = (await this.latest(projectId)) ?? (await this.generate(projectId, organizationId));
    const org = project.organization;
    const whiteLabel: ExecutivePdfWhiteLabel = {
      enabled: Boolean(org?.whiteLabelEnabled && org?.agencyName),
      agencyName: org?.agencyName ?? null,
      logoUrl: org?.logoUrl ?? null,
      brandColor: org?.brandColor ?? null,
      contactLine: org?.contactLine ?? null,
      footerText: org?.footerText ?? null,
    };
    const html = renderCompetitorExecutivePdfHtml(report, whiteLabel);
    const domain = (report.facts.you?.domain || project.websites[0]?.domain || project.name || 'site')
      .replace(/^https?:\/\//i, '')
      .replace(/[^a-z0-9.-]/gi, '-');
    const brandLabel = whiteLabel.enabled && whiteLabel.agencyName ? `${whiteLabel.agencyName} · Competitor Blueprint` : 'Reigel AI SEO · Competitor Blueprint';
    const buffer = await renderHtmlToPdfBuffer(html, brandLabel, domain);
    return {
      buffer,
      filename: `competitor-blueprint-${domain}-${report.generatedAt.slice(0, 10)}.pdf`,
    };
  }
}

/** The rivals' topics you have no page for, and the questions they answer, for the suggestions. */
export function ideasContext(facts: ReportFacts) {
  return {
    rivalTopics: facts.rivals.flatMap((r) => (r.advantages?.missingTopics ?? []).map((t) => ({ title: t.title, rival: r.name }))),
    rivalQuestions: [...new Set(facts.rivals.flatMap((r) => r.advantages?.questions.theirs ?? []))],
  };
}

function advantagesBlock(a: RivalAdvantages): string {
  const topics = a.missingTopics.length
    ? a.missingTopics.map((t) => `    - "${t.title}" (${t.pageType.toLowerCase()}, ${t.wordCount} words) ${t.url}`).join('\n')
    : '    - none found';
  const types = a.pageTypes.length
    ? a.pageTypes.map((t) => `${t.label}: them ${t.them}, you ${t.you}`).join('; ')
    : 'you match or beat them on every kind of page';
  const schema = a.schema.length
    ? a.schema.map((s) => `${s.type}: them ${s.them} page(s), you ${s.you} (e.g. ${s.exampleUrl})`).join('; ')
    : 'nothing they use that you do not';
  const d = a.depth;
  const questions = a.questions.theirs.length ? a.questions.theirs.map((q) => `"${q}"`).join(', ') : 'none';
  return (
    `  topics they cover that you have no page for: ${a.missingTopicsTotal} (biggest first)\n${topics}\n` +
    `  topics you cover that they do not: ${a.yourUniqueTopicsTotal}\n` +
    `  kinds of page they have more of: ${types}\n` +
    `  structured data they use more than you: ${schema}\n` +
    `  content depth: median words per page them ${d.theirMedianWords ?? 'unknown'}, you ${d.yourMedianWords ?? 'unknown'}; ` +
    `pages of ${LONG_PAGE_WORDS}+ words them ${d.theirLongPages}, you ${d.yourLongPages}\n` +
    `  questions answered in headings: them ${a.questions.theirCount}, you ${a.questions.yourCount}; theirs include ${questions}`
  );
}

function rivalBlock(r: ReportRival, facts: ReportFacts): string {
  const cmp = r.comparison.map((c) => `${c.label}: them ${c.them ?? 'unknown'}, you ${c.you ?? 'unknown'}`).join('; ');
  const ai =
    r.aiMentions == null
      ? 'not measured (no buyer questions tracked)'
      : `named in ${r.aiMentions} of ${facts.aiAnswers.asked} AI answers (you: ${facts.aiAnswers.namedYou})`;
  const reviews = r.googleReviews == null ? 'not measured' : `${r.googleRating ?? '?'} stars from ${r.googleReviews} reviews`;
  const catalogLine = r.catalogHighlights?.length
    ? `\n  detected products/prices: ${r.catalogHighlights.map((c) => `${c.name}${c.price ? ` (${c.price})` : ''}`).join('; ')}`
    : '';
  const signalLine = r.marketingSignals?.length
    ? `\n  offer & trust positioning claims: ${r.marketingSignals.join('; ')}`
    : '';
  const unavailableLine =
    r.comparisonState === 'UNAVAILABLE'
      ? `  page-level comparison: UNAVAILABLE (${r.crawlDiagnostics?.failureSummary || '0 readable pages retrieved'}) — do NOT report gaps, scores, or "You Lead" for this competitor`
      : r.advantages
        ? advantagesBlock(r.advantages)
        : '  page-level comparison: not possible until both sites have enough readable crawled pages';
  return (
    `${r.name} (${r.domain})\n` +
    `  crawled: ${r.crawledAt ?? 'never'}; healthy pages: ${r.pagesCrawled ?? 'unknown'}${r.blockedPages ? `; blocked: ${r.blockedPages} URL(s)` : ''}${r.crawlDiagnostics?.failureSummary ? `; failure: ${r.crawlDiagnostics.failureSummary}` : ''}\n` +
    `  side by side: ${cmp || 'not measured'}\n` +
    `  AI assistants: ${ai}\n  Google reviews: ${reviews}` +
    catalogLine +
    signalLine +
    `\n` +
    unavailableLine +
    (r.notes.length ? `\n  notes: ${r.notes.join(' ')}` : '')
  );
}

export function buildPrompt(facts: ReportFacts): string {
  const you = facts.you
    ? `${facts.you.name} (${facts.you.domain}); crawled: ${facts.you.crawledAt ?? 'never'}; healthy pages: ${facts.you.pagesCrawled ?? 'unknown'}${facts.you.blockedPages ? `; WAF/rate-limit blocked: ${facts.you.blockedPages} URL(s)` : ''}`
    : 'Not crawled yet.';
  const rivals = facts.rivals.map((r) => rivalBlock(r, facts)).join('\n\n');
  const bizBlock = formatBusinessContextForPrompt(facts.businessContext);

  return `Write a complete competitor intelligence & local counter-attack report on why these rivals rank and how this specific business can beat both national and local rivals.

MY SITE
${you}
${bizBlock}
RIVALS
${rivals || 'No rivals tracked.'}
${facts.notIncluded.length ? `\nNot included in this report: ${facts.notIncluded.join(', ')}` : ''}

Return JSON exactly in this shape:
{
  "executiveSummary": "4-6 sentences tailored to this business & location: who is ahead of me, the main reasons they rank, and the single sharpest local + content wedge to beat them",
  "whyTheyRank": [
    { "competitor": "name", "threat": "high|medium|low", "reasons": [ { "factor": "what they have", "evidence": "the exact numbers and URLs from the facts" } ] }
  ],
  "gaps": [
    {
      "title": "what they have that I do not, e.g. a page topic, a kind of page, structured data, depth, offers, reviews, AI presence",
      "priority": "high|medium|low",
      "rivals": ["names of the rivals that have it"],
      "evidence": "the exact numbers and example URLs from the facts",
      "whyItHelpsThemRank": "how this wins them searches or AI answers, in plain words",
      "howToBeatIt": ["step 1", "step 2", "step 3"],
      "effort": "low|medium|high"
    }
  ],
  "whereYouLead": ["what my site has that they do not, with numbers"],
  "plan": [
    { "week": "Week 1 · Quick Counter-Attacks & Schema Parity", "actions": ["2-3 specific actions"] },
    { "week": "Week 2 · High-Priority Missing Commercial Pages", "actions": ["2-3 specific actions"] },
    { "week": "Week 3 · Local Area Takeover & Comparison Content", "actions": ["2-3 specific actions"] },
    { "week": "Week 4 · Review Velocity, AI Citations & Re-Audit", "actions": ["2-3 specific actions"] }
  ],
  "dataGaps": ["what could not be measured and what would measure it"],
  ${buildPlaybookSchemaSnippet('competitor')}
}

Rules:
- Focus on their strengths and my gaps. Do not list their technical SEO problems or mine.
- OFFERING SCOPE RULE (CRITICAL): When my site lists specific core products/offerings (e.g. 5–6 products) and a rival sells 100+ products, compare ONLY on the products/services I actually sell and related local/educational pages. NEVER tell me to launch pages for unrelated products I do not sell!
- One whyTheyRank entry per rival that has been crawled, 2-5 reasons each, strongest first.
- Group the gaps across rivals: a topic or page type several rivals share is one gap naming all of them. Highest priority first.
- Name the specific missing topics and URLs to build pages for. Give 3-5 concrete steps per gap to match and then beat them.
- The plan is 4 weeks, highest impact first.
- These facts come from crawling the sites, not from search rankings. Say that actual rankings need Search Console or rank tracking, and list it in dataGaps.
- CRAWL-BLOCKING RULE: When my site or a rival shows WAF/rate-limit blocked URLs, note this explicitly in dataGaps and never claim that pages on my site do not exist solely because the crawler was blocked.
- Use only the facts above. If something is "unknown", "never" or "not measured", say it is not measured instead of guessing.`;
}
