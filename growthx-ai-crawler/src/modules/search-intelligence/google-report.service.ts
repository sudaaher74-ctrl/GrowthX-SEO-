import { Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { AiTask, MultiAiRouterService } from '../ai-search/multi-ai-router/multi-ai-router.service';
import { extractAndParseJson } from '../ai-engine/utils/json-extractor.util';
import { AnalyticsReportService, Ga4Range } from '../integrations/google/analytics-report.service';
import { SearchConsoleInsightsService } from '../integrations/google/search-console-insights.service';
import { FindingSyncService } from '../opportunities/finding-sync.service';
import { GoogleAlertsService } from './google-alerts.service';
import { GoogleKeywordsService } from './google-keywords.service';
import { GoogleOverviewService, GoogleWindow } from './google-overview.service';
import { IndexStatusService } from './index-status.service';
import { UnifiedReportContextService } from '../report-context/unified-report-context.service';
import { renderTrafficExecutivePdfHtml, TrafficPdfWhiteLabel } from './google-report-pdf';
import {
  BusinessTrafficContext,
  GoogleReport,
  GoogleReportFacts,
  KpiFact,
  LocationTrafficGap,
  RowFact,
  TrafficQualityDiagnostics,
  buildPrompt,
  cleanHeadingText,
  computeTrafficDiagnostics,
  enrichAnalysisWithBusinessGaps,
  isUtilityOrGenericOffering,
  isUtilityPath,
  matchExactCity,
  normaliseAnalysis,
  queryMatchesLocation,
  stripLocationFromOffering,
} from './google-report';

const TOP = 20;

function slugify(input: string): string {
  return input.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

function titleCaseCity(raw: string): string {
  return raw
    .trim()
    .replace(/\s+/g, ' ')
    .split(' ')
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1).toLowerCase() : ''))
    .join(' ');
}

/** One read that may fail without costing the report the others; the failure is named, not hidden. */
async function attempt<T>(what: string, notMeasured: string[], run: () => Promise<T>): Promise<T | null> {
  try {
    return await run();
  } catch (err) {
    notMeasured.push(`${what} could not be read: ${(err as Error).message}`.slice(0, 200));
    return null;
  }
}

function change(delta: { kind: 'pct' | 'pts' | 'places'; value: number } | null): string | null {
  if (!delta) return null;
  const v = Math.round(delta.value * 10) / 10;
  const sign = v >= 0 ? '+' : '−';
  return `${sign}${Math.abs(v)}${delta.kind === 'pct' ? '%' : delta.kind === 'pts' ? ' points' : ' places'}`;
}

/**
 * The Google improvement report: everything stored from Search Console and
 * Google Analytics 4, read by Sarvam, and turned into where the site stands
 * and what to do first.
 *
 * The model is given measured figures only and told to use nothing else. The
 * facts are returned with the analysis, so the report is still complete when
 * the model could not be reached, and nothing is asked of the model when
 * neither source has any data.
 */
@Injectable()
export class GoogleReportService {
  private readonly logger = new Logger(GoogleReportService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly google: GoogleOverviewService,
    private readonly gsc: SearchConsoleInsightsService,
    private readonly reports: AnalyticsReportService,
    private readonly keywords: GoogleKeywordsService,
    private readonly alerts: GoogleAlertsService,
    private readonly indexStatus: IndexStatusService,
    private readonly router: MultiAiRouterService,
    @Optional() private readonly findingSync?: FindingSyncService,
    @Optional() private readonly reportContext?: UnifiedReportContextService,
  ) {}

  async gatherFacts(projectId: string, days: GoogleWindow = 28, customCities?: string[]): Promise<GoogleReportFacts> {
    const notMeasured: string[] = [];
    const [overview, project] = await Promise.all([
      this.google.overview(projectId, days),
      this.prisma.project.findUnique({
        where: { id: projectId },
        select: {
          name: true,
          businessProfile: true,
          websites: { select: { id: true, domain: true }, take: 1 },
        },
      }),
    ]);
    const sc = overview.sources.searchConsole;
    const ga = overview.sources.analytics;
    const searchOn = sc.connected && sc.hasData;

    const asRows = (rows: Array<{ key: string; clicks: number; impressions: number; ctr: number; position: number }>, extra?: (r: any) => string): RowFact[] =>
      rows.map((r) => ({ key: r.key, clicks: r.clicks, impressions: r.impressions, ctr: r.ctr, position: r.position, extra: extra?.(r) }));

    const [queries, pages, striking, ctr, declining, kw, alerts, index, ga4, business, aiVisibility, businessContext] = await Promise.all([
      searchOn ? attempt('Top queries', notMeasured, () => this.gsc.top(projectId, 'QUERY', { days, limit: TOP })) : null,
      searchOn ? attempt('Top pages', notMeasured, () => this.gsc.top(projectId, 'PAGE', { days, limit: TOP })) : null,
      searchOn ? attempt('Queries near page one', notMeasured, () => this.gsc.strikingDistance(projectId, { days, limit: 15 })) : null,
      searchOn ? attempt('Click-through opportunities', notMeasured, () => this.gsc.ctrOpportunities(projectId, { days, limit: 10 })) : null,
      searchOn ? attempt('Declining queries', notMeasured, () => this.gsc.declining(projectId, { days, limit: 10 })) : null,
      searchOn ? attempt('New and rising keywords', notMeasured, () => this.keywords.keywords(projectId, days)) : null,
      searchOn || ga.hasData ? attempt('Alerts', notMeasured, () => this.alerts.alerts(projectId, days)) : null,
      sc.connected ? attempt('Index status', notMeasured, () => this.indexStatus.report(projectId)) : null,
      ga.connected ? attempt('Analytics report', notMeasured, () => this.reports.read(projectId, `${days}d` as Ga4Range)) : null,
      this.gatherBusinessFromAudit(projectId, project, customCities),
      this.gatherAiVisibilitySummary(projectId),
      this.reportContext ? this.reportContext.buildForProject(projectId) : Promise.resolve(null),
    ]);

    if (!sc.connected) notMeasured.push('Search Console is not connected, so nothing about search visibility is measured.');
    else if (!sc.hasData) notMeasured.push('Search Console is connected but nothing has been fetched from it yet.');
    if (!ga.connected) notMeasured.push('Google Analytics 4 is not connected, so nothing about visitors is measured.');
    else if (!ga.hasData) notMeasured.push('Google Analytics 4 is connected but has recorded no sessions for this period.');
    if (searchOn && declining?.length === 0 && !overview.kpis.some((k) => k.source === 'GSC' && k.delta)) {
      notMeasured.push('No earlier Search Console period is stored, so losses and gains cannot be compared yet.');
    }

    const kpis: KpiFact[] = overview.kpis.map((k) => ({
      label: k.label,
      source: k.source,
      format: k.format,
      value: k.value,
      previous: k.previous,
      change: change(k.delta),
      note: k.note,
    }));

    const data = ga4 && ga4.data && !ga4.data.empty ? ga4.data : null;
    const total = data ? data.channels.reduce((s, c) => s + c.sessions, 0) || data.totals.sessions : 0;
    const traffic = data
      ? {
          sessions: data.totals.sessions,
          users: data.totals.activeUsers,
          engagementRate: data.totals.engagementRate,
          keyEvents: data.totals.keyEvents,
          channels: [...data.channels]
            .sort((a, b) => b.sessions - a.sessions)
            .slice(0, 8)
            .map((c) => ({
              channel: c.channel,
              sessions: c.sessions,
              share: total > 0 ? c.sessions / total : 0,
              engagementRate: c.engagementRate ?? null,
              keyEvents: c.keyEvents ?? null,
            })),
          landingPages: [...data.landingPages].sort((a, b) => b.sessions - a.sessions).slice(0, TOP),
          sources: [...(data.sources ?? [])]
            .sort((a, b) => b.sessions - a.sessions)
            .slice(0, 15)
            .map((x) => ({ ...x, share: total > 0 ? x.sessions / total : 0 })),
          countries: [...data.countries].sort((a, b) => b.sessions - a.sessions).slice(0, 8).map((c) => ({ country: c.country, sessions: c.sessions })),
          cities: [...(data.cities ?? [])].sort((a, b) => b.sessions - a.sessions).slice(0, 15).map((c) => ({ city: c.city, country: c.country, sessions: c.sessions })),
        }
      : null;

    const alertList = alerts?.comparable ? alerts.alerts.slice(0, 8).map((a: any) => `${a.title}. ${a.detail}`) : [];
    const topQueriesList = asRows(queries ?? []);
    const strikingDistanceList = asRows(striking ?? []);
    const ctrOpportunitiesList = asRows(
      ctr ?? [],
      (r) => `expected CTR about ${(r.expectedCtr * 100).toFixed(1)}% here, roughly ${r.estimatedMissedClicks} clicks missed`,
    );
    const decliningQueriesList = (declining ?? []).map((q) => ({
      query: q.query,
      previousPosition: q.previousPosition,
      currentPosition: q.currentPosition,
      previousClicks: q.previousClicks,
      currentClicks: q.currentClicks,
    }));
    const indexSummary =
      index && index.connected && index.totals.asked > 0
        ? {
            asked: index.totals.asked,
            indexed: index.totals.indexed,
            notIndexed: index.totals.notIndexed,
            indexableButNotIndexed: index.indexableButNotIndexed.length,
            canonicalOverridden: index.canonicalOverridden.length,
            topReasons: index.groups
              .filter((g) => g.verdict !== 'PASS')
              .slice(0, 4)
              .map((g) => ({ state: g.coverageState, count: g.count })),
          }
        : null;

    const locationGaps = this.computeLocationGaps(days, business, traffic, topQueriesList, kpis);
    const site = project?.websites[0]?.domain ?? null;
    const diagnostics = computeTrafficDiagnostics(
      {
        site,
        days,
        traffic,
        business,
        locationGaps,
        topQueries: topQueriesList,
        strikingDistance: strikingDistanceList,
        ctrOpportunities: ctrOpportunitiesList,
        decliningQueries: decliningQueriesList,
        index: indexSummary,
      },
      aiVisibility,
    );

    return {
      days,
      site,
      searchConsole: { connected: sc.connected, hasData: sc.hasData, lastSyncedAt: sc.lastSyncedAt, propertyName: sc.propertyName },
      analytics: { connected: ga.connected, hasData: ga.hasData, lastSyncedAt: ga.lastSyncedAt, propertyName: ga.propertyName },
      kpis,
      topQueries: topQueriesList,
      topPages: asRows(pages ?? []),
      strikingDistance: strikingDistanceList,
      ctrOpportunities: ctrOpportunitiesList,
      decliningQueries: decliningQueriesList,
      newQueries: (kw?.new ?? []).slice(0, 8).map((q) => q.query),
      cannibalization: (kw?.cannibalization ?? []).slice(0, 5).map((c) => `"${c.query}" is answered by ${c.pages.map((p) => p.page).join(' and ')}`),
      index: indexSummary,
      alerts: alertList,
      traffic,
      business,
      ...(businessContext ? { businessContext } : {}),
      locationGaps,
      diagnostics,
      notMeasured,
    };
  }

  async generate(
    projectId: string,
    organizationId?: string,
    days: GoogleWindow = 28,
    customCities?: string[],
  ): Promise<GoogleReport> {
    const report = await this.write(projectId, organizationId, days, customCities);
    const snapshotId = await this.store(projectId, report);
    let forwardedToFixEngine = (report.analysis?.priorities.length ?? 0) + (report.facts.locationGaps?.filter((g) => g.status !== 'ACTIVE').length ?? 0);
    if (this.findingSync) {
      try {
        const synced = await this.findingSync.syncProject(projectId);
        forwardedToFixEngine = Math.max(forwardedToFixEngine, synced.created + synced.updated);
      } catch (err) {
        this.logger.warn(`[${projectId}] Traffic report sync to Fix Engine failed: ${(err as Error).message}`);
      }
    }
    return { ...report, snapshotId, forwardedToFixEngine };
  }

  /** The most recently generated report for a project, or null when none was ever made. */
  async latest(projectId: string): Promise<GoogleReport | null> {
    const row = await this.prisma.googleReportSnapshot.findFirst({
      where: { projectId },
      orderBy: { createdAt: 'desc' },
      select: { id: true, report: true },
    });
    return row ? { ...(row.report as unknown as GoogleReport), snapshotId: row.id } : null;
  }

  /**
   * Renders the latest (or freshly generated) Traffic & Area Growth Blueprint
   * as a pixel-perfect A4 PDF via headless Chromium with clean running page numbers
   * and zero browser print chrome (`about:blank` / system dates).
   */
  async exportPdf(
    projectId: string,
    organizationId?: string,
    days: GoogleWindow = 28,
    customCities?: string[],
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
    if (!project) {
      throw new NotFoundException('Project not found.');
    }

    let report = await this.latest(projectId);
    if (!report) {
      report = await this.generate(projectId, organizationId, days, customCities);
    } else if (report.analysis) {
      // Upgrade older stored snapshots seamlessly on export so 4-week plan, area blueprints & thesis are always present
      report = {
        ...report,
        analysis: enrichAnalysisWithBusinessGaps(report.analysis, report.facts),
      };
    }

    const org = project.organization;
    const whiteLabel: TrafficPdfWhiteLabel = {
      enabled: Boolean(org?.whiteLabelEnabled && org?.agencyName),
      agencyName: org?.agencyName ?? null,
      logoUrl: org?.logoUrl ?? null,
      brandColor: org?.brandColor ?? null,
      contactLine: org?.contactLine ?? null,
      footerText: org?.footerText ?? null,
    };

    const html = renderTrafficExecutivePdfHtml(report, whiteLabel);
    const domain = (report.facts.site || project.websites[0]?.domain || project.name || 'site')
      .replace(/^https?:\/\//i, '')
      .replace(/[^a-z0-9.-]/gi, '-');
    const dateSlug = report.generatedAt.slice(0, 10);
    const brandLabel = whiteLabel.enabled && whiteLabel.agencyName ? whiteLabel.agencyName : 'Reigel AI SEO';
    const safeFooterBrand = brandLabel.replace(/[<>&"]/g, '');
    const safeFooterDomain = domain.replace(/[<>&"]/g, '');

    const { chromium } = await import('playwright');
    const browser = await chromium.launch({
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox'],
    });
    try {
      const page = await browser.newPage();
      await page.setContent(html, { waitUntil: 'load' });
      const pdfBytes = await page.pdf({
        format: 'A4',
        printBackground: true,
        displayHeaderFooter: true,
        headerTemplate: '<div></div>',
        footerTemplate: `<div style="width:100%;font-size:8.5px;font-family:-apple-system,Segoe UI,Roboto,sans-serif;color:#64748b;padding:0 14mm;display:flex;justify-content:space-between;align-items:center;"><span>${safeFooterBrand} · Growth Blueprint (${safeFooterDomain})</span><span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span></div>`,
        margin: { top: '12mm', bottom: '16mm', left: '10mm', right: '10mm' },
      });
      return {
        buffer: Buffer.from(pdfBytes),
        filename: `growth-blueprint-${domain}-${dateSlug}.pdf`,
      };
    } finally {
      await browser.close().catch(() => undefined);
    }
  }

  /** Kept so the report can be read again; a failed save never loses the report itself. */
  private async store(projectId: string, report: GoogleReport): Promise<string | null> {
    try {
      const row = await this.prisma.googleReportSnapshot.create({ data: { projectId, report: report as any }, select: { id: true } });
      return row.id;
    } catch (err) {
      this.logger.warn(`[${projectId}] Google report could not be stored: ${(err as Error).message}`);
      return null;
    }
  }

  private async write(
    projectId: string,
    organizationId: string | undefined,
    days: GoogleWindow,
    customCities?: string[],
  ): Promise<GoogleReport> {
    const facts = await this.gatherFacts(projectId, days, customCities);
    const base = { generatedAt: new Date().toISOString(), facts };

    const noGoogleData =
      (!facts.searchConsole.connected || !facts.searchConsole.hasData) &&
      (!facts.analytics.connected || !facts.analytics.hasData);
    const hasBusinessContext = Boolean(facts.business && (facts.business.pagesAudited > 0 || facts.business.businessName || facts.business.targetCities.length > 0));

    if (noGoogleData && !hasBusinessContext) {
      return {
        ...base,
        analysis: enrichAnalysisWithBusinessGaps(null, facts),
        model: 'GrowthX Business & Traffic Planner',
        analysisError: null,
      };
    }

    try {
      const completion = await this.router.generate({
        prompt: buildPrompt(facts),
        systemInstruction:
          'You are a principal SEO, digital analytics, and hyper-local growth strategist writing an executive boardroom growth blueprint for a business owner or agency. ' +
          'Read their Website Audit business context, Traffic Quality Diagnostics, Google Search Console, and Google Analytics 4 figures. ' +
          'Tailor the entire strategy to their exact business model (e.g. SaaS, Agency, Hyper-Local D2C, Ecommerce, Clinic), clean away any marketing hero slogans into real commercial offerings, ' +
          'and use your deep geographic knowledge of real commercial hubs and residential micro-localities to build concrete Area Growth Blueprints (with exact buyer keywords and landing page specs). ' +
          'Call out datacenter/bot traffic noise, 0 key events, dark Direct attribution, striking-distance queries, CTR gaps, and target cities with 0/low clicks. ' +
          'Always return ALL 4 weeks in plan and the complete 7-layer playbook (3 possibilities, 4-5 methods, 4-5 copy-paste assets, 30/60/90-day roadmap). ' +
          'Never copy-paste identical strategies across channels, never use marketing taglines as keywords, and never duplicate city names. ' +
          'Ground every metric strictly in the facts given — never invent rankings, traffic, or revenue numbers. Reply with valid JSON only.',
        task: AiTask.SEO_ANALYSIS,
        allowFallback: true,
        organizationId,
        projectId,
        maxTokens: 10000,
      });
      if (completion.refused || !completion.text.trim()) {
        return {
          ...base,
          analysis: enrichAnalysisWithBusinessGaps(null, facts),
          model: 'Reigel Traffic Intelligence (Deterministic)',
          analysisError: null,
        };
      }
      const parsed = normaliseAnalysis(extractAndParseJson(completion.text));
      const hasUsefulAiContent =
        Boolean(parsed.executiveSummary) &&
        parsed.priorities.length > 0 &&
        Boolean(parsed.marketingStrategy && parsed.marketingStrategy.channels.length > 0);
      return {
        ...base,
        analysis: enrichAnalysisWithBusinessGaps(hasUsefulAiContent ? parsed : null, facts),
        model: hasUsefulAiContent ? completion.model : 'Reigel Traffic Intelligence (Deterministic)',
        analysisError: null,
      };
    } catch (err) {
      this.logger.warn(`[${projectId}] Google report AI analysis fallback used: ${(err as Error).message}`);
      return {
        ...base,
        analysis: enrichAnalysisWithBusinessGaps(null, facts),
        model: 'Reigel Traffic Intelligence (Deterministic)',
        analysisError: null,
      };
    }
  }

  /**
   * Reads the user's business profile and Website Audit crawl pages to understand
   * what the business sells, its core service pages, and which cities/locations it serves.
   */
  private async gatherBusinessFromAudit(
    projectId: string,
    project: {
      name: string;
      businessProfile: any;
      websites: Array<{ id: string; domain: string }>;
    } | null,
    customCities?: string[],
  ): Promise<BusinessTrafficContext | null> {
    if (!project) return null;
    const website = project.websites[0];
    const profile = project.businessProfile;

    let pagesAudited = 0;
    let crawledAt: string | null = null;
    let healthScore: number | null = null;
    const auditedPages: Array<{ path: string; title: string }> = [];
    const detectedCities = new Set<string>();
    const detectedOfferings = new Set<string>();
    let fallbackSummary: string | null = null;

    const addCity = (c: string | null | undefined) => {
      if (!c) return;
      const cleaned = titleCaseCity(c.replace(/[^a-zA-Z\s-]/g, ''));
      if (cleaned.length >= 3 && cleaned.length <= 40) {
        detectedCities.add(cleaned);
      }
    };

    if (Array.isArray(customCities)) {
      for (const c of customCities) addCity(c);
    }

    // A business/profile city is a postal or operating address, not proof of a
    // delivery/service area. Keep it as primaryCity below, but do not target it
    // unless the owner configured targetCities or the site declares areaServed.
    if (Array.isArray(profile?.signals)) {
      for (const sig of profile.signals as string[]) {
        if (typeof sig === 'string' && sig.startsWith('targetCities:')) {
          sig
            .slice('targetCities:'.length)
            .split(',')
            .forEach((c) => addCity(c));
        }
      }
    }
    const brandName = profile?.businessName || project.name || website?.domain || null;
    const seenOfferings = new Set<string>();
    const addOffering = (raw: string | null | undefined) => {
      if (!raw) return;
      const cleaned = cleanHeadingText(raw, brandName);
      if (isUtilityOrGenericOffering(cleaned, brandName)) return;
      const key = cleaned.toLowerCase();
      if (seenOfferings.has(key)) return;
      seenOfferings.add(key);
      detectedOfferings.add(cleaned);
    };

    if (Array.isArray(profile?.offerings)) {
      for (const o of profile.offerings) {
        if (typeof o === 'string') addOffering(o);
      }
    }

    // Persist custom target cities onto ProjectBusinessProfile if provided by the user
    if (Array.isArray(customCities) && customCities.length > 0 && website) {
      const normalizedCustom = customCities.map((c) => titleCaseCity(c)).filter(Boolean);
      if (normalizedCustom.length > 0) {
        try {
          const existingSignals = Array.isArray(profile?.signals)
            ? (profile.signals as string[]).filter((s) => !s.startsWith('targetCities:'))
            : [];
          const nextSignals = [...existingSignals, `targetCities:${normalizedCustom.join(',')}`];
          await this.prisma.projectBusinessProfile.upsert({
            where: { projectId },
            update: {
              city: normalizedCustom[0],
              signals: nextSignals,
            },
            create: {
              projectId,
              domain: website.domain,
              businessName: profile?.businessName || project.name || website.domain,
              industry: profile?.industry || 'Business Services',
              city: normalizedCustom[0],
              signals: nextSignals,
            },
          });
        } catch (err) {
          this.logger.debug(`Could not persist custom target cities for ${projectId}: ${(err as Error).message}`);
        }
      }
    }

    if (website) {
      try {
        const crawlJob = await this.prisma.crawlJob.findFirst({
          where: { websiteId: website.id, status: 'COMPLETED' },
          orderBy: { finishedAt: 'desc' },
          select: { id: true, finishedAt: true, healthScore: true, pagesCrawled: true },
        });
        if (crawlJob) {
          crawledAt = crawlJob.finishedAt ? crawlJob.finishedAt.toISOString() : null;
          healthScore = crawlJob.healthScore ?? null;
          const crawledPages = await this.prisma.page.findMany({
            where: { crawlJobId: crawlJob.id, statusCode: { gte: 200, lt: 300 } },
            take: 60,
            orderBy: { url: 'asc' },
            select: {
              url: true,
              title: true,
              h1: true,
              h2: true,
              metaDescription: true,
              pageType: true,
              schemas: { select: { schemaType: true, rawJson: true } },
            },
          });
          pagesAudited = crawlJob.pagesCrawled || crawledPages.length;

          const commercialPages: Array<{ path: string; title: string }> = [];
          const secondaryPages: Array<{ path: string; title: string }> = [];

          // Process homepage & commercial pages before utility/about/app routes
          const orderedPages = [...crawledPages].sort((a, b) => {
            const pathA = (() => { try { return new URL(a.url).pathname || '/'; } catch { return a.url; } })();
            const pathB = (() => { try { return new URL(b.url).pathname || '/'; } catch { return b.url; } })();
            const score = (p: string) => (p === '/' ? 0 : isUtilityPath(p) ? 2 : 1);
            return score(pathA) - score(pathB) || pathA.localeCompare(pathB);
          });

          for (const p of orderedPages) {
            let path = p.url;
            try {
              path = new URL(p.url).pathname || '/';
            } catch {
              // keep raw path
            }
            const title = cleanHeadingText(p.title ?? '', brandName);
            const utility = isUtilityPath(path) || ['LEGAL', 'CONTACT', 'STATIC'].includes(p.pageType);
            if (title) {
              if (!utility && commercialPages.length < 15) {
                commercialPages.push({ path, title });
              } else if (secondaryPages.length < 10) {
                secondaryPages.push({ path, title });
              }
            }
            if (path === '/' && p.metaDescription && !fallbackSummary) {
              fallbackSummary = p.metaDescription.trim();
            }
            if (!utility && title && detectedOfferings.size < 6 && (p.pageType === 'PRODUCT' || p.pageType === 'SERVICE' || path !== '/')) {
              const rawHeading = p.h1?.[0] || title.split('|')[0].split('–')[0].split('-')[0] || '';
              addOffering(rawHeading);
            }
            for (const s of p.schemas ?? []) {
              const raw = s.rawJson as Record<string, any> | null;
              if (!raw || typeof raw !== 'object') continue;
              // A postal address identifies the business location, not all areas it serves.
              const area = raw.areaServed;
              if (typeof area === 'string') addCity(area);
              else if (Array.isArray(area)) {
                for (const a of area) {
                  if (typeof a === 'string') addCity(a);
                  else if (a && typeof a.name === 'string') addCity(a.name);
                }
              } else if (area && typeof area.name === 'string') {
                addCity(area.name);
              }
            }
          }

          auditedPages.push(...commercialPages.slice(0, 15));
          if (auditedPages.length < 6) {
            auditedPages.push(...secondaryPages.slice(0, 6 - auditedPages.length));
          }

          // Names merely mentioned in copy, headings, or URLs are not proof of service coverage.
        }
      } catch (err) {
        this.logger.debug(`Website Audit page read skipped in GoogleReportService: ${(err as Error).message}`);
      }
    }

    const targetCities = Array.from(detectedCities).slice(0, 8);
    // Deduplicate offerings after stripping redundant embedded target city suffixes
    const cleanOfferings: string[] = [];
    const seenCleanOffering = new Set<string>();
    for (const raw of detectedOfferings) {
      const stripped = stripLocationFromOffering(raw, targetCities);
      if (isUtilityOrGenericOffering(stripped, brandName)) continue;
      const key = stripped.toLowerCase();
      if (seenCleanOffering.has(key)) continue;
      seenCleanOffering.add(key);
      cleanOfferings.push(stripped);
    }
    if (cleanOfferings.length === 0 && Array.isArray(profile?.seedKeywords)) {
      for (const kw of profile.seedKeywords as string[]) {
        if (typeof kw !== 'string') continue;
        const stripped = stripLocationFromOffering(kw, targetCities);
        if (!isUtilityOrGenericOffering(stripped, brandName) && !seenCleanOffering.has(stripped.toLowerCase())) {
          seenCleanOffering.add(stripped.toLowerCase());
          cleanOfferings.push(stripped);
          if (cleanOfferings.length >= 4) break;
        }
      }
    }
    if (cleanOfferings.length === 0 && profile?.industry) {
      const cleanIndustry = stripLocationFromOffering(profile.industry, targetCities);
      if (cleanIndustry) cleanOfferings.push(cleanIndustry);
    }

    return {
      businessName: brandName,
      industry: profile?.industry || null,
      summary: profile?.summary || fallbackSummary || null,
      businessModel: profile?.businessModel || null,
      targetAudience: profile?.targetAudience || null,
      businessGoal: profile?.businessGoal || null,
      offerings: cleanOfferings.slice(0, 6),
      targetCities,
      primaryCity: targetCities[0] || profile?.city || null,
      state: profile?.state || null,
      country: profile?.country || null,
      seedKeywords: Array.isArray(profile?.seedKeywords) ? profile.seedKeywords : [],
      pagesAudited,
      crawledAt,
      healthScore,
      auditedPages,
    };
  }

  /** Reads the latest completed AI Visibility scan summary for cross-channel context, if available. */
  private async gatherAiVisibilitySummary(
    projectId: string,
  ): Promise<TrafficQualityDiagnostics['aiVisibility']> {
    try {
      const scan = await this.prisma.aiVisibilityScan.findFirst({
        where: { projectId, status: 'COMPLETED' },
        orderBy: { completedAt: 'desc' },
        select: {
          completedAt: true,
          runs: {
            select: {
              responses: {
                where: { status: 'SUCCESS' },
                select: {
                  analysis: {
                    select: { brandMentioned: true, recommended: true },
                  },
                },
              },
            },
          },
        },
      });
      if (!scan) return null;
      const responses = scan.runs.flatMap((r) => r.responses);
      if (responses.length === 0) return null;
      const brandMentions = responses.filter((r) => r.analysis?.brandMentioned).length;
      const recommendations = responses.filter((r) => r.analysis?.recommended).length;
      return {
        answersMeasured: responses.length,
        brandMentions,
        recommendations,
        mentionRate: brandMentions / responses.length,
        measuredAt: scan.completedAt ? scan.completedAt.toISOString() : null,
      };
    } catch (err) {
      this.logger.debug(`AI Visibility summary skipped in GoogleReportService: ${(err as Error).message}`);
      return null;
    }
  }

  /**
   * Compares the cities/markets where the user's business operates (from Website Audit & Business Profile)
   * against actual GA4 visitor sessions and Google Search Console clicks, highlighting areas with 0 clicks
   * or low traffic and creating a concrete plan to improve traffic quality and local acquisition.
   */
  private computeLocationGaps(
    days: number,
    business: BusinessTrafficContext | null,
    traffic: GoogleReportFacts['traffic'],
    topQueries: RowFact[],
    kpis: KpiFact[],
  ): LocationTrafficGap[] {
    const offerings = business?.offerings?.length
      ? business.offerings.slice(0, 3)
      : business?.industry
        ? [business.industry]
        : ['core products and services'];
    const brand = business?.businessName || 'your business';

    const locations: Array<{ name: string; source: LocationTrafficGap['source'] }> = [];
    const seen = new Set<string>();
    const pushLoc = (name: string | null | undefined, source: LocationTrafficGap['source']) => {
      if (!name || !name.trim()) return;
      const key = name.trim().toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      locations.push({ name: name.trim(), source });
    };

    for (const c of business?.targetCities ?? []) {
      pushLoc(c, c === business?.primaryCity ? 'business_profile' : 'website_audit');
    }
    if (locations.length === 0 && business?.state) {
      pushLoc(business.state, 'business_profile');
    }
    if (locations.length === 0 && business?.country) {
      pushLoc(business.country, 'business_profile');
    }
    if (locations.length === 0 && traffic?.countries?.length) {
      pushLoc(traffic.countries[0].country, 'target_market');
    }
    if (locations.length === 0) {
      pushLoc('Primary Local Market', 'target_market');
    }

    const allLocationNames = locations.map((l) => l.name);
    const cleanedOfferings = offerings
      .map((o) => stripLocationFromOffering(o, allLocationNames))
      .filter(Boolean);
    const primaryOffering = cleanedOfferings[0] || 'core products and services';
    const cleanOfferingText = cleanedOfferings.slice(0, 2).join(' & ') || primaryOffering;

    const totalSearchClicks = kpis.find((k) => k.label.toLowerCase().includes('click'))?.value ?? 0;
    const totalImpressions = kpis.find((k) => k.label.toLowerCase().includes('impression'))?.value ?? 0;

    return locations.map(({ name: location, source }): LocationTrafficGap => {
      const locLower = location.toLowerCase();
      // Exact normalized city match (with curated synonyms) so "Mumbai" and "Navi Mumbai" never double-count each other.
      const citySessions = (traffic?.cities ?? [])
        .filter((c) => matchExactCity(c.city, location))
        .reduce((sum, c) => sum + (c.sessions || 0), 0);
      const countrySessions = (traffic?.countries ?? [])
        .filter((c) => c.country.toLowerCase() === locLower)
        .reduce((sum, c) => sum + (c.sessions || 0), 0);
      const sessions = citySessions || countrySessions;

      // Word-boundary matching where longer target cities ("Navi Mumbai") claim matches before shorter substrings ("Mumbai").
      const matchingQueries = topQueries.filter((q) => queryMatchesLocation(q.key, location, allLocationNames));
      const queryClicks = matchingQueries.reduce((sum, q) => sum + (q.clicks || 0), 0);
      const queryImpressions = matchingQueries.reduce((sum, q) => sum + (q.impressions || 0), 0);

      // If this is the sole/primary market and no city-specific queries matched, reflect overall search totals
      const searchClicks = matchingQueries.length > 0 ? queryClicks : locations.length === 1 ? (totalSearchClicks ?? 0) : 0;
      const searchImpressions = matchingQueries.length > 0 ? queryImpressions : locations.length === 1 ? (totalImpressions ?? 0) : 0;

      const matchingPages = (business?.auditedPages ?? [])
        .filter(
          (p) =>
            !isUtilityPath(p.path) &&
            (queryMatchesLocation(p.path.replace(/[-/_]/g, ' '), location, allLocationNames) ||
              queryMatchesLocation(p.title, location, allLocationNames)),
        )
        .map((p) => p.path);

      const status: LocationTrafficGap['status'] =
        searchClicks === 0 && sessions === 0
          ? 'NO_CLICKS'
          : searchClicks === 0 || sessions < 5
            ? 'LOW_TRAFFIC'
            : 'ACTIVE';

      const targetUrl = matchingPages[0] || `/locations/${slugify(location)}`;
      const localizedPhrase = `${primaryOffering} in ${location}`;

      const finding = source === 'target_market'
        ? `${brand} recorded ${sessions} GA4 session${sessions === 1 ? '' : 's'} and ${searchClicks} search click${searchClicks === 1 ? '' : 's'} from ${location} in the last ${days} days. This is an observed visitor market, not a confirmed service area; confirm coverage before targeting it.`
        : status === 'NO_CLICKS'
          ? `Website Audit shows ${brand} serves ${location} (${cleanOfferingText}); matching Search Console queries for "${location}" recorded 0 clicks (or no matching query data was available), and GA4 city data recorded no sessions for "${location}" in the last ${days} days (separate from site-wide totals).`
          : status === 'LOW_TRAFFIC'
            ? `${brand} serves ${location} (${cleanOfferingText}), recording ${sessions} GA4 session${sessions === 1 ? '' : 's'} and ${searchClicks} search click${searchClicks === 1 ? '' : 's'}${searchImpressions > 0 ? ` (${searchImpressions} impressions)` : ''} in the last ${days} days.`
            : `${location} is actively converting local search demand (${sessions} GA4 sessions, ${searchClicks} search clicks in ${days} days).`;

      const plan = source === 'target_market'
        ? `Expansion candidate: confirm with the owner whether ${brand} can serve ${location} before creating a landing page, delivery claim, or areaServed schema.`
        : status === 'NO_CLICKS'
          ? `Launch dedicated local search capture for ${location}: build ${targetUrl} targeting "${localizedPhrase}", add LocalBusiness areaServed schema, and publish local delivery/service proof.`
          : status === 'LOW_TRAFFIC'
            ? searchImpressions > 0
              ? `You already have ${searchImpressions} impressions for ${location} with ${searchClicks} clicks — upgrade the page title, meta description, and local proof on ${matchingPages[0] || '/'} to convert visibility into clicks.`
              : `Build dedicated local search relevance for ${location} on ${matchingPages[0] || targetUrl} so GA4 visitors are backed by compounding Google Search clicks.`
            : `Scale high-converting local traffic from ${location} by expanding commercial sub-topic coverage and tracking GA4 key events on ${matchingPages[0] || '/'}.`;

      const recommendedSteps = source === 'target_market'
        ? [
            `Confirm with the business owner whether ${location} is currently served or is an intended expansion area.`,
            `Do not publish a local landing page, delivery promise, or areaServed schema for ${location} until coverage is confirmed.`,
            `If approved, create a page using only confirmed products, neighborhoods, delivery terms, and contact details.`,
          ]
        : [
        matchingPages[0]
          ? `Optimize ${matchingPages[0]} with "${localizedPhrase}" in the <title>, H1 headline, and opening paragraph, plus neighborhood/service coverage proof.`
          : `Create a dedicated local landing page at ${targetUrl} focused on "${localizedPhrase}" with clear delivery/service areas and buyer proof.`,
        `Deploy LocalBusiness & Service JSON-LD schema explicitly declaring areaServed: "${location}" and link to it from your homepage and footer.`,
        `Target commercial local queries ("best ${localizedPhrase}", "${primaryOffering} near ${location}") in titles & meta descriptions, then submit the URL in Search Console.`,
          ];

      return {
        location,
        source,
        sessions,
        searchClicks,
        searchImpressions,
        status,
        finding,
        plan,
        recommendedSteps,
        relevantOfferings: cleanedOfferings.length ? cleanedOfferings : [primaryOffering],
        matchingPages,
      };
    });
  }
}
