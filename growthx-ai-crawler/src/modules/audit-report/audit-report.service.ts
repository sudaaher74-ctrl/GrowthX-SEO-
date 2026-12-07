import { Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { AiTask, MultiAiRouterService } from '../ai-search/multi-ai-router/multi-ai-router.service';
import { extractAndParseJson } from '../ai-engine/utils/json-extractor.util';
import { IssueCountService } from '../issues/issue-count.service';
import { IssueGroupService } from '../issues/issue-group.service';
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
import { renderAuditExecutivePdfHtml } from './audit-report-pdf';

/** Problems sent to the model and listed in the report, most harmful first. */
const GROUPS_KEPT = 25;
const EXAMPLES_KEPT = 3;
/** The thresholds the audit's own rules use. */
export const THIN_WORDS = 250;
export const SLOW_MS = 1000;

export interface AuditProblem {
  /** Plain title with the page count in it, as the audit shows it. */
  title: string;
  severity: string;
  pages: number;
  /** What it costs, in plain words. */
  why: string;
  /** What to do, and who does it. */
  action: string;
  exampleUrls: string[];
  issueType: string;
  /** Representative evidence captured by the crawler for this grouped finding. */
  evidence: string | null;
}

export interface AuditFacts {
  site: { name: string; domain: string; crawledAt: string | null; healthScore: number | null } | null;
  pages: {
    attempted?: number;
    read: number;
    blocked?: number;
    broken: number;
    slow: number;
    averageResponseMs: number | null;
    thin: number;
    medianWords: number | null;
    missingTitle: number;
    missingDescription: number;
    missingHeadline: number;
    hiddenFromGoogle: number;
    withGoogleDetails: number;
  } | null;
  problemsBySeverity: Record<string, number>;
  problems: AuditProblem[];
  /** Problems beyond the ones listed. */
  moreProblems: number;
  /** Shared business, offerings, micro-area coverage, catalog, and GBP context. */
  businessContext?: BusinessContextSummary | null;
}

export type Priority = 'high' | 'medium' | 'low';

export interface AuditFix {
  title: string;
  priority: Priority;
  whatIsWrong: string;
  whyItMatters: string;
  steps: string[];
  /** Who can do it: the owner in their website builder, or a web developer. */
  whoCanFix: 'you' | 'developer';
  effort: 'low' | 'medium' | 'high';
  pages: number;
}

export interface AuditAnalysis {
  summary: string;
  /** The health score explained in a sentence or two. */
  scoreExplained: string;
  fixes: AuditFix[];
  quickWins: string[];
  whatIsGood: string[];
  plan: Array<{ week: string; actions: string[] }>;
  dataGaps: string[];
  /** 7-layer hyper-local growth playbook: possibilities, methods, copy-paste assets, 90-day roadmap. */
  playbook?: ReportGrowthPlaybook;
}

export interface WebsiteAuditReport {
  generatedAt: string;
  facts: AuditFacts;
  analysis: AuditAnalysis | null;
  model: string | null;
  analysisError: string | null;
  /** Search phrases and blog posts Gemini suggests, written beside the analysis. Absent on older reports. */
  ideas?: ContentIdeas | null;
  /** Why there are no suggestions, when there are none. */
  ideasError?: string | null;
  snapshotId?: string | null;
}

const PRIORITIES: Priority[] = ['high', 'medium', 'low'];
const str = (v: unknown, fallback = ''): string => (typeof v === 'string' && v.trim() ? v.trim() : fallback);
const strList = (v: unknown): string[] => (Array.isArray(v) ? v.map((x) => str(x)).filter(Boolean) : []);
const list = (v: unknown): any[] => (Array.isArray(v) ? v : []);

export function normaliseAuditAnalysis(raw: unknown): AuditAnalysis {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const fixes = list(r.fixes).map((f): AuditFix => {
    const p = str(f?.priority).toLowerCase();
    const effort = str(f?.effort).toLowerCase();
    const who = str(f?.whoCanFix).toLowerCase();
    return {
      title: str(f?.title, 'Untitled problem'),
      priority: p === 'critical' ? 'high' : (PRIORITIES as string[]).includes(p) ? (p as Priority) : 'medium',
      whatIsWrong: str(f?.whatIsWrong),
      whyItMatters: str(f?.whyItMatters),
      steps: strList(f?.steps),
      whoCanFix: who.includes('dev') ? 'developer' : 'you',
      effort: effort === 'low' || effort === 'high' ? effort : 'medium',
      pages: typeof f?.pages === 'number' && f.pages >= 0 ? Math.round(f.pages) : 0,
    };
  });
  fixes.sort((a, b) => PRIORITIES.indexOf(a.priority) - PRIORITIES.indexOf(b.priority));
  return {
    summary: str(r.summary),
    scoreExplained: str(r.scoreExplained),
    fixes,
    quickWins: strList(r.quickWins),
    whatIsGood: strList(r.whatIsGood),
    plan: list(r.plan).map((w, i) => ({ week: str(w?.week, `Week ${i + 1}`), actions: strList(w?.actions) })),
    dataGaps: strList(r.dataGaps),
    ...(normalisePlaybook(r.playbook) ? { playbook: normalisePlaybook(r.playbook) } : {}),
  };
}

function median(values: number[]): number | null {
  const s = values.filter((v) => v > 0).sort((a, b) => a - b);
  if (!s.length) return null;
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
}

/**
 * The whole Website Audit as one report a business owner can read: every
 * problem the crawl found in plain words, with who can fix it and how, and
 * a 4-week plan, written by Gemini from the measured facts only.
 */
@Injectable()
export class AuditReportService {
  private readonly logger = new Logger(AuditReportService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly counts: IssueCountService,
    private readonly groups: IssueGroupService,
    private readonly router: MultiAiRouterService,
    @Optional() private readonly contentIdeas?: ContentIdeasService,
    @Optional() private readonly reportContext?: UnifiedReportContextService,
  ) {}

  async gatherFacts(projectId: string): Promise<AuditFacts> {
    const [project, counts, groupList, businessContext] = await Promise.all([
      this.prisma.project.findUnique({
        where: { id: projectId },
        select: { name: true, websites: { select: { id: true, domain: true }, take: 1 } },
      }),
      this.counts.countsForProject(projectId),
      this.groups.groupsForProject(projectId, { limit: 200 }),
      this.reportContext ? this.reportContext.buildForProject(projectId) : Promise.resolve(null),
    ]);
    const website = project?.websites[0];

    let pages: AuditFacts['pages'] = null;
    if (website) {
      const job = await this.prisma.crawlJob.findFirst({
        where: { websiteId: website.id, status: 'COMPLETED', pagesCrawled: { gt: 0 } },
        orderBy: [{ finishedAt: 'desc' }, { createdAt: 'desc' }],
        select: { id: true },
      });
      if (job) {
        const rows = await this.prisma.page.findMany({
          where: { crawlJobId: job.id },
          select: {
            statusCode: true,
            responseTimeMs: true,
            wordCount: true,
            title: true,
            metaDescription: true,
            h1: true,
            indexability: true,
            _count: { select: { schemas: true } },
          },
        });
        const ok = rows.filter((p) => p.statusCode >= 200 && p.statusCode < 300);
        const blocked = rows.filter((p) => p.statusCode === 403 || p.statusCode === 429).length;
        const broken = rows.filter((p) => p.statusCode >= 400 && p.statusCode !== 403 && p.statusCode !== 429).length;
        const times = ok.map((p) => p.responseTimeMs).filter((t) => t > 0);
        pages = {
          attempted: rows.length,
          read: ok.length,
          blocked,
          broken,
          slow: ok.filter((p) => p.responseTimeMs > SLOW_MS).length,
          averageResponseMs: times.length ? Math.round(times.reduce((a, b) => a + b, 0) / times.length) : null,
          thin: ok.filter((p) => p.wordCount > 0 && p.wordCount < THIN_WORDS).length,
          medianWords: median(ok.map((p) => p.wordCount)),
          missingTitle: ok.filter((p) => !(p.title ?? '').trim()).length,
          missingDescription: ok.filter((p) => !(p.metaDescription ?? '').trim()).length,
          missingHeadline: ok.filter((p) => !p.h1?.length).length,
          hiddenFromGoogle: ok.filter((p) => /NOINDEX|NOT_INDEXABLE|NON_INDEXABLE|BLOCKED/i.test(p.indexability ?? '')).length,
          withGoogleDetails: ok.filter((p) => p._count.schemas > 0).length,
        };
      }
    }

    const problems: AuditProblem[] = groupList.groups.slice(0, GROUPS_KEPT).map((g) => ({
      title: g.title,
      severity: g.severity,
      pages: g.affectedCount,
      why: g.summary,
      action: g.action,
      exampleUrls: g.sampleUrls.slice(0, EXAMPLES_KEPT),
      issueType: g.issueType,
      evidence: g.evidence ?? null,
    }));

    return {
      site: website
        ? { name: project?.name ?? website.domain, domain: website.domain, crawledAt: counts.crawledAt, healthScore: counts.healthScore }
        : null,
      pages,
      problemsBySeverity: counts.bySeverity as unknown as Record<string, number>,
      problems,
      moreProblems: Math.max(0, groupList.groups.length - problems.length),
      ...(businessContext ? { businessContext } : {}),
    };
  }

  async generate(projectId: string, organizationId?: string): Promise<WebsiteAuditReport> {
    const facts = await this.gatherFacts(projectId);
    const base = { generatedAt: new Date().toISOString(), facts };
    let report: WebsiteAuditReport;

    if (!facts.site?.crawledAt) {
      report = { ...base, analysis: null, model: null, analysisError: "Your website hasn't been read yet. Run the audit first.", ideas: null, ideasError: null };
    } else {
      // Side by side: the suggestions are their own Gemini call, so they add
      // no waiting and neither can cost the other its answer.
      const [analysis, ideas] = await Promise.all([
        this.analyse(facts, projectId, organizationId),
        this.contentIdeas ? this.contentIdeas.forReport(projectId, organizationId) : { ideas: null, ideasError: null },
      ]);
      report = { ...base, ...analysis, ...ideas };
    }
    return { ...report, snapshotId: await this.store(projectId, report) };
  }

  private async analyse(
    facts: AuditFacts,
    projectId: string,
    organizationId?: string,
  ): Promise<Pick<WebsiteAuditReport, 'analysis' | 'model' | 'analysisError'>> {
    try {
      const completion = await this.router.generate({
        prompt: buildAuditPrompt(facts),
        systemInstruction:
          'You are a friendly principal website & SEO strategist explaining an audit to a business owner in plain words. ' +
          'Tailor every fix, copy-paste asset, and roadmap task to their exact business model, offerings, and service areas. ' +
          'Always return all 4 weeks in plan and the complete 7-layer playbook. Use only the facts given. Reply with valid JSON only.',
        task: AiTask.SEO_ANALYSIS,
        allowFallback: true,
        organizationId,
        projectId,
        maxTokens: 10000,
      });
      if (completion.refused || !completion.text.trim()) {
        return { analysis: null, model: completion.model, analysisError: 'Gemini returned no analysis. Try again.' };
      }
      const parsed = groundAuditAnalysis(normaliseAuditAnalysis(extractAndParseJson(completion.text)), facts);
      return {
        analysis: parsed,
        model: completion.model,
        analysisError: null,
      };
    } catch (err) {
      this.logger.warn(`[${projectId}] audit report analysis failed: ${(err as Error).message}`);
      return {
        analysis: null,
        model: null,
        analysisError: `The analysis could not be written: ${(err as Error).message}`.slice(0, 400),
      };
    }
  }

  async latest(projectId: string, organizationId?: string): Promise<WebsiteAuditReport | null> {
    if (organizationId && this.prisma.project?.findFirst) {
      const owned = await this.prisma.project.findFirst({
        where: { id: projectId, organizationId },
        select: { id: true },
      });
      if (!owned) return null;
    }
    const row = await this.prisma.auditReportSnapshot.findFirst({
      where: { projectId },
      orderBy: { createdAt: 'desc' },
      select: { id: true, report: true },
    });
    return row ? { ...(row.report as unknown as WebsiteAuditReport), snapshotId: row.id } : null;
  }

  /** Renders the latest (or freshly generated) Website Audit as a boardroom A4 PDF via Playwright Chromium. */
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

    const report = (await this.latest(projectId, organizationId)) ?? (await this.generate(projectId, organizationId));
    const org = project.organization;
    const whiteLabel: ExecutivePdfWhiteLabel = {
      enabled: Boolean(org?.whiteLabelEnabled && org?.agencyName),
      agencyName: org?.agencyName ?? null,
      logoUrl: org?.logoUrl ?? null,
      brandColor: org?.brandColor ?? null,
      contactLine: org?.contactLine ?? null,
      footerText: org?.footerText ?? null,
    };
    const html = renderAuditExecutivePdfHtml(report, whiteLabel);
    const domain = (report.facts.site?.domain || project.websites[0]?.domain || project.name || 'site')
      .replace(/^https?:\/\//i, '')
      .replace(/[^a-z0-9.-]/gi, '-');
    const brandLabel = whiteLabel.enabled && whiteLabel.agencyName ? `${whiteLabel.agencyName} · Website Audit` : 'Reigel AI SEO · Website Audit';
    const buffer = await renderHtmlToPdfBuffer(html, brandLabel, domain);
    return {
      buffer,
      filename: `website-audit-blueprint-${domain}-${report.generatedAt.slice(0, 10)}.pdf`,
    };
  }

  private async store(projectId: string, report: WebsiteAuditReport): Promise<string | null> {
    try {
      const row = await this.prisma.auditReportSnapshot.create({ data: { projectId, report: report as any }, select: { id: true } });
      return row.id;
    } catch (err) {
      this.logger.warn(`[${projectId}] audit report could not be stored: ${(err as Error).message}`);
      return null;
    }
  }
}

export function buildAuditPrompt(f: AuditFacts): string {
  const p = f.pages;
  const pages = p
    ? [
        `pages read: ${p.read}`,
        `total URLs attempted: ${p.attempted ?? p.read}; healthy pages read: ${p.read}; blocked by WAF/rate-limit (403/429): ${p.blocked ?? 0}; broken pages (404/410/5xx): ${p.broken}`,
        `slow pages (over ${SLOW_MS / 1000} second to respond): ${p.slow}; average response ${p.averageResponseMs ?? 'unknown'} ms`,
        `thin pages (under ${THIN_WORDS} words): ${p.thin}; typical page length ${p.medianWords ?? 'unknown'} words`,
        `pages with no title: ${p.missingTitle}; no search description: ${p.missingDescription}; no main headline: ${p.missingHeadline}`,
        `pages hidden from Google: ${p.hiddenFromGoogle}; pages giving Google extra details: ${p.withGoogleDetails}`,
      ].join('\n')
    : 'Page details not available.';
  const problems = f.problems.length
    ? f.problems
        .map((x, i) => `${i + 1}. [${x.severity}] ${x.title} (${x.pages} pages). Why: ${x.why}. What to do: ${x.action}. Evidence: ${x.evidence || 'not captured'}. e.g. ${x.exampleUrls.join(', ') || 'none'}`)
        .join('\n')
    : 'No open problems.';
  const sev = Object.entries(f.problemsBySeverity)
    .map(([k, v]) => `${k.toLowerCase()} ${v}`)
    .join(', ');

  const bizBlock = formatBusinessContextForPrompt(f.businessContext);

  return `Write a complete, business-grounded website audit & growth report for a business owner who does not know SEO.

WEBSITE
${f.site ? `${f.site.name} (${f.site.domain}); read on ${f.site.crawledAt ?? 'never'}; health score ${f.site.healthScore ?? 'unknown'}/100` : 'Not set up.'}
${bizBlock}

BUSINESS FACT SAFETY
  Catalog prices and stock statuses, when present above, belong only to their named product and URL. Never copy one product's price or stock to another. Never invent an example price or assert a product is in stock. If the exact current value is absent, ask for confirmation and keep it as a placeholder.
  Service areas are only the explicitly configured profile areas and areas explicitly declared as areaServed. Competitor-page neighborhoods and places merely mentioned in page copy are expansion candidates, not places this business is confirmed to serve. Label every such proposal and ask the owner to confirm coverage before publishing local page copy.
  Do not promise delivery speed, reliability, timing, or availability unless an exact business fact above supports it.
PAGES
${pages}

PROBLEMS FOUND (most harmful first; findings by severity: ${sev || 'none'})
${problems}
${f.moreProblems ? `\n...and ${f.moreProblems} smaller problems not listed.` : ''}

Return JSON exactly in this shape:
{
  "summary": "4-6 plain, factual sentences grounded ONLY in measured crawl evidence: state crawl scope (attempted vs read vs WAF-blocked if any), the biggest confirmed technical findings, and what to fix first. Never claim visitors are leaving, bounce rates are high, or Google is penalizing the site unless analytics/Search Console data is present.",
  "scoreExplained": "what the health score means for this business, in 1-2 sentences",
  "fixes": [
    {
      "title": "the problem in plain words",
      "priority": "high|medium|low",
      "whatIsWrong": "what is wrong, with the number of pages and an example address",
      "whyItMatters": "factual technical impact on search crawlability, snippet clarity, or user experience — never claim visitors are leaving, bounce rates are high, or Google is penalizing the site unless analytics/Search Console data confirms it",
      "steps": ["step 1", "step 2", "step 3"],
      "whoCanFix": "you|developer",
      "effort": "low|medium|high",
      "pages": 0
    }
  ],
  "quickWins": ["things they can do today in under an hour tailored to their products & area"],
  "whatIsGood": ["what the website already does well, from the numbers"],
  "plan": [
    { "week": "Week 1 · Critical Blockers & Quick Wins", "actions": ["2-3 specific actions"] },
    { "week": "Week 2 · Speed, Indexing & Core Commercial Pages", "actions": ["2-3 specific actions"] },
    { "week": "Week 3 · Local Landing Pages, Copy Depth & Schema", "actions": ["2-3 specific actions"] },
    { "week": "Week 4 · Verification Crawl & Conversion Polish", "actions": ["2-3 specific actions"] }
  ],
  "dataGaps": ["what this audit could not measure, e.g. Google rankings need Search Console"],
  ${buildPlaybookSchemaSnippet('audit')}
}

Rules:
- One fix per problem listed, most harmful first. Steps must be concrete, 2-5 each, in simple words.
- Distinguish WAF/anti-bot blocks (403/429) from genuine broken pages (404/410/5xx). Never call blocked URLs "broken pages".
- Never claim Google has excluded or penalized pages unless Search Console data is provided; crawl-level non-indexable signals must be described as crawl checks to verify in Search Console.
- Translate every problem into this business's real world (their actual products and verified city/areas ONLY when provided; never invent a location).
- whoCanFix is "you" when it can be done in a website builder's page settings or editor, otherwise "developer".
- Never use jargon like canonical, schema, meta, H1, crawl, indexing, 4xx or 5xx in the main summary/fixes. Say what it means instead.
- Use only the facts above. If something is unknown, say it was not measured.`;
}

/** Enforce factual limits that are easy to violate in polished AI copy. */
export function groundAuditAnalysis(analysis: AuditAnalysis, facts: AuditFacts): AuditAnalysis {
  const pages = facts.pages;
  const soundsLikeSitewideInvisibility = /\bmost of (?:your )?(?:website|site)\b.{0,100}\b(invisible|blocked|hidden|confusing)\b|\b(?:website|site)\b.{0,80}\bmostly invisible\b/i.test(analysis.summary);
  const summary = soundsLikeSitewideInvisibility && pages && pages.read > 0 && pages.hiddenFromGoogle < pages.read / 2
    ? `The latest crawl successfully read ${pages.read} pages. It recorded indexing restriction signals on ${pages.hiddenFromGoogle} pages and structured data on ${pages.withGoogleDetails}. These are separate checks: a crawler reaching a page does not prove Google has indexed it, and structured data does not establish indexation. Review the specific findings below; confirm Google's indexing status in Search Console URL Inspection.`
    : analysis.summary;

  const productOfferProblems = facts.problems.filter((p) => p.issueType === 'SCHEMA_PRODUCT_OFFERS');
  const fixes = analysis.fixes.map((fix) => {
    const relatedProblem = facts.problems.find((p) =>
      fix.title === p.title ||
      `${fix.title} ${fix.whatIsWrong}`.toLowerCase().includes(p.title.toLowerCase()) ||
      (fix.pages === p.pages && /robots|google|index|search|crawl/i.test(`${fix.title} ${fix.whatIsWrong}`) && ['NOINDEX_DETECTED', 'ROBOTS_TXT_BLOCKED', 'INCORRECT_ROBOTS'].includes(p.issueType)),
    );
    const utilityUrl = relatedProblem?.exampleUrls.find((url) =>
      /\/(?:cart|checkout|account|login|sign[-_]?in|admin|private)(?:\/|$)/i.test(url.replace(/^https?:\/\/[^/]+/i, '').split(/[?#]/)[0]),
    );
    if (relatedProblem?.issueType === 'ROBOTS_TXT_BLOCKED' && !relatedProblem.evidence && !utilityUrl) {
      return {
        ...fix,
        whatIsWrong: 'This report did not capture the exact robots.txt directive or matching rule. The claimed block has not been verified.',
        whyItMatters: 'A robots.txt change should be based on the exact URL and directive so it does not expose private routes or affect unrelated pages.',
        steps: [
          'Inspect the current robots.txt file and record the exact Disallow rule and URL it matches.',
          'Confirm the affected URL is a public page intended for crawling before changing any rule.',
          'Re-crawl that URL after an intentional change; check Google indexing separately in Search Console.',
        ],
      };
    }
    if (relatedProblem && utilityUrl && ['NOINDEX_DETECTED', 'ROBOTS_TXT_BLOCKED', 'INCORRECT_ROBOTS'].includes(relatedProblem.issueType)) {
      return {
        ...fix,
        whatIsWrong: `The evidence is limited to the utility URL ${utilityUrl}. Cart, checkout, and account pages are normally excluded from search; this does not show that Googlebot is blocked site-wide. ${relatedProblem.evidence ? `Crawl evidence: ${relatedProblem.evidence}` : 'No site-wide blocking evidence was captured.'}`,
        whyItMatters: 'Keep transactional and private utility URLs out of search while checking public pages separately.',
        steps: [
          `Keep ${utilityUrl} excluded from search as a utility page.`,
          'Do not change site-wide robots.txt or other public-page indexing settings based on this utility URL finding.',
          'If a separate public URL is affected, review its exact page-level directive or matching robots.txt rule and confirm the intended indexing behavior first.',
        ],
      };
    }
    const problem = productOfferProblems.find((p) =>
      fix.title === p.title || (fix.pages === p.pages && /product|price|stock|offer/i.test(`${fix.title} ${fix.whatIsWrong}`)),
    );
    if (!problem) return fix;
    return {
      ...fix,
      steps: [
        'For each affected product page, add Offer structured data only after checking the exact current price shown on that page.',
        'Set availability to the product’s confirmed current stock status; do not assume “In Stock.” If price or stock is unknown, ask the business owner to confirm it before adding the field.',
        'Keep the structured data consistent with the visible product page, then validate it with Google Rich Results Test.',
      ],
    };
  });
  const knownCatalog = facts.businessContext?.catalogHighlights ?? [];
  const expansionAreas = facts.businessContext?.missingAreas ?? [];
  const scrubUnsupportedPrices = (value: unknown): unknown => {
    if (typeof value === 'string') {
      const groundedText = value
        .replace(/(?:₹|\bINR\s*)\s*[\d,]+(?:\.\d{1,2})?/gi, (price) => {
          const normalizedPrice = price.replace(/\s+/g, '').toLocaleLowerCase();
          const supportedForNamedProduct = knownCatalog.some((item) =>
            item.name && item.price && value.toLocaleLowerCase().includes(item.name.toLocaleLowerCase()) &&
            item.price.replace(/\s+/g, '').toLocaleLowerCase() === normalizedPrice,
          );
          return supportedForNamedProduct ? price : '[CONFIRM: exact current price]';
        })
        .replace(/(?:set|enter|mark|use)\s+(?:the\s+)?(?:stock(?:\s+status)?|availability)\s+(?:to|as)\s+["']?in stock["']?/gi, 'confirm current stock status before setting availability');
      const supportedInStockClaim = knownCatalog.some((item) =>
        item.name && item.stock && /in stock/i.test(item.stock) && groundedText.toLocaleLowerCase().includes(item.name.toLocaleLowerCase()),
      );
      const withGroundedStock = supportedInStockClaim
        ? groundedText
        : groundedText.replace(/\bin stock\b/gi, '[CONFIRM current stock status]');
      return expansionAreas.reduce((text, area) => {
        if (!area.trim()) return text;
        const escaped = area.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const matcher = new RegExp(`\\b${escaped}\\b`, 'i');
        return matcher.test(text) && !/proposed expansion only/i.test(text)
          ? `PROPOSED EXPANSION ONLY — confirm service coverage with the owner before creating or publishing local content. ${text}`
          : text;
      }, withGroundedStock);
    }
    if (Array.isArray(value)) return value.map(scrubUnsupportedPrices);
    if (value && typeof value === 'object') {
      return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, scrubUnsupportedPrices(child)]));
    }
    return value;
  };
  const grounded = scrubUnsupportedPrices({ ...analysis, summary, fixes }) as AuditAnalysis;
  return grounded;
}
