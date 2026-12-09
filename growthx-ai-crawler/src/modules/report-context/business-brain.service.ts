import { Injectable, Logger, OnModuleInit, Optional } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { AiTask, MultiAiRouterService } from '../ai-search/multi-ai-router/multi-ai-router.service';
import { extractAndParseJson } from '../ai-engine/utils/json-extractor.util';
import { CrawlerService } from '../crawler/crawler.service';
import { OWN_OR_CLAIM_SCOPE_WHERE } from '../crawler/website-scope';
import { extractLocationsFromPages } from './unified-report-context.service';
import { isUtilityOrGenericOffering, isUtilityPath } from '../search-intelligence/google-report';

export interface BusinessProfileRecord {
  projectId: string;
  domain: string;
  businessName: string;
  industry: string;
  summary: string;
  offerings: string[];
  businessModel: string;
  city: string;
  state: string;
  country: string;
  serviceAreas: string[];
  targetAudience: string;
  businessGoal: string;
  seedKeywords: string[];
  confidence: 'high' | 'medium' | 'low';
  confirmedByUser: boolean;
  signals: string[];
  source: string;
  detectedAt: string;
}

export interface UpdateBusinessProfileInput {
  businessName?: string;
  industry?: string;
  summary?: string;
  offerings?: string[];
  businessModel?: string;
  city?: string;
  state?: string;
  country?: string;
  serviceAreas?: string[];
  targetAudience?: string;
  businessGoal?: string;
  seedKeywords?: string[];
}

function cleanStr(v: unknown, max = 300): string {
  return typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '';
}

function cleanStringList(v: unknown, max = 12): string[] {
  if (!Array.isArray(v)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of v) {
    const s = cleanStr(item, 80);
    if (!s) continue;
    const key = s.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(s);
    if (out.length >= max) break;
  }
  return out;
}

const BOGUS_LOCATION_RE = /^(?:a|an|the|your|our|my|this|that|these|those|any|all|every|some|each|new|best|top|free|online|home|shop|store|bag|box|set|pack|kit)\b/i;

function inferHeuristicIndustry(text: string): string {
  const s = text.toLowerCase();
  if (/\b(a2|cow milk|buffalo milk|dairy|paneer|ghee|milk delivery)\b/.test(s)) return 'Dairy Retail & Delivery';
  if (/\b(interior design|office interior|turnkey interior|commercial interior|architectural)\b/.test(s)) return 'Commercial Interior Design';
  if (/\b(food processing|agro|spices|exporter|manufacturer|b2b|bulk|wholesale|moq)\b/.test(s)) return 'B2B Manufacturing & Export';
  if (/\b(packaging|branding|creative agency|marketing agency|design studio)\b/.test(s)) return 'Branding & Design Agency';
  if (/\b(shop|add to cart|ecommerce|e-commerce|apparels|clothing|fashion|accessories)\b/.test(s)) return 'E-Commerce Retail';
  return 'General Commercial Website';
}

function cleanFallbackOfferings(list: string[], brandName: string): string[] {
  const normBrand = brandName.toLowerCase().replace(/[^a-z0-9]/g, '');
  return list.filter((item) => {
    const norm = item.toLowerCase().replace(/[^a-z0-9]/g, '');
    return norm.length >= 3 && norm !== normBrand;
  });
}

function isPlausibleLocation(val: string): boolean {
  const trimmed = val.trim();
  if (trimmed.length < 3) return false;
  if (BOGUS_LOCATION_RE.test(trimmed)) return false;
  if (/\b(?:bag|box|towel|sheet|pillow|mattress|curtain|product|order|cart|checkout)\b/i.test(trimmed)) return false;
  return true;
}

function extractServiceAreasFromSignals(signals: string[] | null | undefined, primaryCity?: string | null): string[] {
  const seen = new Map<string, string>();
  const add = (val: string | null | undefined) => {
    const clean = cleanStr(val, 50);
    if (!clean || !isPlausibleLocation(clean)) return;
    const key = clean.toLowerCase();
    if (!seen.has(key)) seen.set(key, clean);
  };
  add(primaryCity);
  for (const sig of signals ?? []) {
    if (typeof sig === 'string' && sig.startsWith('targetCities:')) {
      sig
        .slice('targetCities:'.length)
        .split(',')
        .forEach((c) => add(c));
    }
  }
  return [...seen.values()];
}

function withServiceAreasSignal(signals: string[], areas: string[]): string[] {
  const filtered = signals.filter((s) => !s.startsWith('targetCities:'));
  const cleanAreas = cleanStringList(areas, 12);
  if (cleanAreas.length > 0) {
    filtered.push(`targetCities:${cleanAreas.join(',')}`);
  }
  return filtered;
}

function pathOf(rawUrl: string): string {
  try {
    return new URL(rawUrl).pathname || '/';
  } catch {
    return rawUrl.startsWith('/') ? rawUrl : `/${rawUrl}`;
  }
}

/**
 * Single Source of Truth ("Business Brain") extracted automatically from the
 * full Website Audit crawl (Playwright-rendered pages, CatalogProduct SKUs,
 * MarketingSignals, JSON-LD schemas, and LocalLocation listings).
 *
 * Feeds Traffic, Website Audit, Competitor Intelligence (Offering-Scoped),
 * AI Visibility, Local & Maps SEO, and Fix Engine with one honest, editable
 * understanding of WHAT the user sells, WHERE they serve, and HOW they work.
 */
@Injectable()
export class BusinessBrainService implements OnModuleInit {
  private readonly logger = new Logger(BusinessBrainService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly router?: MultiAiRouterService,
    @Optional() private readonly crawler?: CrawlerService,
  ) {}

  onModuleInit(): void {
    this.crawler?.onCrawlCompleted(async (_jobId, websiteId) => {
      try {
        const website = await this.prisma.website?.findUnique({
          where: { id: websiteId },
          select: { projectId: true, scope: true, project: { select: { organizationId: true } } },
        });
        if (!website || !website.projectId || website.scope !== 'own') return;
        await this.extractFromLatestCrawl(website.projectId, {
          organizationId: website.project?.organizationId,
          force: false,
        });
      } catch (err) {
        this.logger.warn(`Post-crawl Business Brain sync failed for website ${websiteId}: ${(err as Error).message}`);
      }
    });
  }

  /** Reads the project's Business Brain, auto-extracting from the latest crawl if missing. */
  async getForProject(projectId: string, organizationId?: string): Promise<BusinessProfileRecord | null> {
    const existing = await this.prisma.projectBusinessProfile?.findUnique({
      where: { projectId },
    });
    if (existing) return this.toRecord(existing);
    return this.extractFromLatestCrawl(projectId, { organizationId, force: false });
  }

  /**
   * Lets a business owner confirm or correct What they sell, Where they serve,
   * and How they operate in plain English. Confirmed edits are preserved across
   * future website audits unless the user explicitly clicks "Re-read from website".
   */
  async updateForProject(projectId: string, patch: UpdateBusinessProfileInput): Promise<BusinessProfileRecord> {
    const [existing, project] = await Promise.all([
      this.prisma.projectBusinessProfile?.findUnique({ where: { projectId } }),
      this.prisma.project.findUnique({
        where: { id: projectId },
        select: { name: true, websites: { where: OWN_OR_CLAIM_SCOPE_WHERE, orderBy: { createdAt: 'asc' }, select: { domain: true }, take: 1 } },
      }),
    ]);

    const domain = existing?.domain || project?.websites[0]?.domain || 'website';
    const nextOfferings =
      patch.offerings !== undefined ? cleanStringList(patch.offerings, 15) : existing?.offerings ?? [];
    const nextAreas =
      patch.serviceAreas !== undefined
        ? cleanStringList(patch.serviceAreas, 12)
        : extractServiceAreasFromSignals(existing?.signals, patch.city ?? existing?.city);
    const nextCity = cleanStr(patch.city, 60) || nextAreas[0] || existing?.city || '';

    const baseSignals = (existing?.signals ?? []).filter((s) => s !== 'Confirmed by operator');
    const nextSignals = withServiceAreasSignal([...baseSignals, 'Confirmed by operator'], nextAreas);

    const data = {
      domain,
      businessName: cleanStr(patch.businessName, 120) || existing?.businessName || project?.name || domain,
      industry: cleanStr(patch.industry, 160) || existing?.industry || 'Business Services',
      summary: patch.summary !== undefined ? cleanStr(patch.summary, 400) : existing?.summary || '',
      offerings: nextOfferings,
      businessModel: patch.businessModel !== undefined ? cleanStr(patch.businessModel, 80) : existing?.businessModel || '',
      city: nextCity || null,
      state: patch.state !== undefined ? cleanStr(patch.state, 60) || null : existing?.state ?? null,
      country: patch.country !== undefined ? cleanStr(patch.country, 60) || null : existing?.country ?? null,
      targetAudience:
        patch.targetAudience !== undefined ? cleanStr(patch.targetAudience, 240) || null : existing?.targetAudience ?? null,
      businessGoal:
        patch.businessGoal !== undefined ? cleanStr(patch.businessGoal, 160) || null : existing?.businessGoal ?? null,
      seedKeywords:
        patch.seedKeywords !== undefined ? cleanStringList(patch.seedKeywords, 10) : existing?.seedKeywords ?? [],
      confidence: 'high',
      signals: nextSignals,
      source: 'operator',
      detectedAt: new Date(),
    };

    const saved = await this.prisma.projectBusinessProfile.upsert({
      where: { projectId },
      update: data,
      create: { projectId, ...data },
    });
    return this.toRecord(saved);
  }

  /**
   * Builds a complete, honest Business Brain directly from the latest completed
   * Website Audit crawl (Playwright-rendered pages + CatalogProduct + MarketingSignals
   * + JSON-LD schemas + LocalLocation).
   */
  async extractFromLatestCrawl(
    projectId: string,
    options?: { organizationId?: string; force?: boolean },
  ): Promise<BusinessProfileRecord | null> {
    const project = await this.prisma.project?.findUnique({
      where: { id: projectId },
      select: {
        name: true,
        organizationId: true,
        businessProfile: true,
        websites: { where: OWN_OR_CLAIM_SCOPE_WHERE, orderBy: { createdAt: 'asc' }, select: { id: true, domain: true }, take: 1 },
      },
    });
    if (!project) return null;

    const existing = project.businessProfile;
    const isOperatorConfirmed = Boolean(
      existing && (existing.source === 'operator' || existing.signals?.includes('Confirmed by operator')),
    );
    if (isOperatorConfirmed && !options?.force) {
      return this.toRecord(existing);
    }

    const website = project.websites[0];
    if (!website) return existing ? this.toRecord(existing) : null;

    const latestJob = await this.prisma.crawlJob?.findFirst({
      where: { websiteId: website.id, status: 'COMPLETED', pagesCrawled: { gt: 0 } },
      orderBy: [{ finishedAt: 'desc' }, { createdAt: 'desc' }],
      select: { id: true, pagesCrawled: true },
    });
    if (!latestJob) return existing ? this.toRecord(existing) : null;

    const [pages, catalogRows, signalRows, localLoc] = await Promise.all([
      this.prisma.page.findMany({
        where: { crawlJobId: latestJob.id, statusCode: { gte: 200, lt: 300 } },
        take: 60,
        orderBy: { url: 'asc' },
        select: {
          url: true,
          title: true,
          h1: true,
          h2: true,
          metaDescription: true,
          pageType: true,
          wordCount: true,
          schemas: { select: { schemaType: true, rawJson: true } },
        },
      }),
      this.prisma.catalogProduct?.findMany
        ? this.prisma.catalogProduct
            .findMany({
              where: { projectId, competitorId: null },
              orderBy: { completenessScore: 'desc' },
              take: 20,
              select: { name: true, priceMinorUnits: true, currency: true, url: true },
            })
            .catch(() => [] as Array<{ name: string | null; priceMinorUnits: number | null; currency: string | null; url: string }>)
        : Promise.resolve([]),
      this.prisma.marketingSignal?.findMany
        ? this.prisma.marketingSignal
            .findMany({
              where: { projectId, competitorId: null },
              take: 15,
              select: { kind: true, text: true },
            })
            .catch(() => [] as Array<{ kind: string; text: string }>)
        : Promise.resolve([]),
      this.prisma.localLocation?.findFirst
        ? this.prisma.localLocation
            .findFirst({
              where: { projectId },
              orderBy: { updatedAt: 'desc' },
              select: { businessName: true, address: true },
            })
            .catch(() => null)
        : Promise.resolve(null),
    ]);

    if (pages.length === 0) return existing ? this.toRecord(existing) : null;

    // Prioritize homepage, product/service/pricing/location pages over utility routes
    const commercialPages = pages
      .map((p) => ({ ...p, path: pathOf(p.url) }))
      .filter((p) => !isUtilityPath(p.path))
      .sort((a, b) => {
        const rank = (p: { path: string; pageType: unknown }) =>
          p.path === '/' ? 0 : ['PRODUCT', 'SERVICE', 'LOCATION', 'PRICING'].includes(String(p.pageType)) ? 1 : 2;
        return rank(a) - rank(b) || a.path.localeCompare(b.path);
      })
      .slice(0, 30);

    const schemaCities = new Set<string>();
    let schemaCity = '';
    let schemaState = '';
    let schemaCountry = '';
    let schemaName = '';
    let schemaDesc = '';

    for (const p of commercialPages) {
      for (const s of p.schemas ?? []) {
        const raw = s.rawJson as Record<string, any> | null;
        if (!raw || typeof raw !== 'object') continue;
        if (!schemaName && typeof raw.name === 'string') schemaName = raw.name.trim();
        if (!schemaDesc && typeof raw.description === 'string') schemaDesc = raw.description.trim();
        if (raw.address && typeof raw.address === 'object') {
          schemaCity ||= cleanStr(raw.address.addressLocality, 60);
          schemaState ||= cleanStr(raw.address.addressRegion, 60);
          schemaCountry ||= cleanStr(raw.address.addressCountry, 60);
        }
        const area = raw.areaServed;
        if (typeof area === 'string') schemaCities.add(area.trim());
        else if (Array.isArray(area)) {
          for (const item of area) {
            if (typeof item === 'string') schemaCities.add(item.trim());
            else if (item && typeof item.name === 'string') schemaCities.add(item.name.trim());
          }
        }
      }
    }

    const pageAreas = extractLocationsFromPages(
      commercialPages.map((p) => ({ path: p.path, title: p.title || p.h1?.[0] || '', pageType: String(p.pageType) })),
    );
    const catalogNames = cleanStringList(
      catalogRows.map((c) => c.name).filter((n): n is string => Boolean(n && !isUtilityOrGenericOffering(n))),
      15,
    );

    // Deterministic baseline (always clean, never includes hero slogans)
    const fallbackOfferings = [...catalogNames];
    if (fallbackOfferings.length < 4) {
      for (const p of commercialPages) {
        if (String(p.pageType) === 'PRODUCT' || String(p.pageType) === 'SERVICE') {
          const cand = cleanStr((p.h1?.[0] || p.title || '').split(/[|–—-]/)[0], 64);
          if (cand && !isUtilityOrGenericOffering(cand, project.name) && !fallbackOfferings.some((x) => x.toLowerCase() === cand.toLowerCase())) {
            fallbackOfferings.push(cand);
          }
        }
      }
    }

    const homePage = commercialPages.find((p) => p.path === '/') ?? commercialPages[0];
    const fallbackAreas = cleanStringList([schemaCity, ...schemaCities, ...pageAreas], 10);

    const brandForFilter = schemaName || project.name || website.domain;
    const cleanedFallbackOfferings = cleanFallbackOfferings(fallbackOfferings, brandForFilter);
    const heuristicIndustry = inferHeuristicIndustry(
      [
        project.name,
        schemaDesc,
        homePage?.title,
        homePage?.metaDescription,
        ...(homePage?.h1 ?? []),
        ...catalogNames,
      ]
        .filter(Boolean)
        .join(' '),
    );
    const effectiveExistingIndustry =
      existing?.industry && existing.industry !== 'Business Services' ? existing.industry : '';

    let extracted: {
      businessName: string;
      industry: string;
      summary: string;
      offerings: string[];
      businessModel: string;
      city: string;
      state: string;
      country: string;
      serviceAreas: string[];
      targetAudience: string;
      seedKeywords: string[];
      confidence: 'high' | 'medium' | 'low';
      source: 'ai' | 'heuristic';
    } = {
      businessName: brandForFilter,
      industry: effectiveExistingIndustry || heuristicIndustry,
      summary: schemaDesc || cleanStr(homePage?.metaDescription, 320) || '',
      offerings: cleanedFallbackOfferings.slice(0, 10),
      businessModel: existing?.businessModel || '',
      city: schemaCity || fallbackAreas[0] || existing?.city || '',
      state: schemaState || existing?.state || '',
      country: schemaCountry || existing?.country || '',
      serviceAreas: fallbackAreas,
      targetAudience: existing?.targetAudience || '',
      seedKeywords: existing?.seedKeywords ?? [],
      confidence: fallbackOfferings.length > 0 ? 'medium' : 'low',
      source: 'heuristic',
    };

    // Deep LLM synthesis over the full audited site evidence
    if (this.router) {
      try {
        const evidenceLines = [
          `Website domain: ${website.domain}`,
          `Project name: ${project.name}`,
          schemaName ? `Schema name: ${schemaName}` : '',
          schemaDesc ? `Schema description: ${schemaDesc}` : '',
          localLoc?.address ? `Google Maps address: ${localLoc.address}` : '',
          catalogNames.length ? `Catalog products detected (${catalogNames.length}): ${catalogNames.join(', ')}` : '',
          signalRows.length
            ? `Website claims / offers / delivery signals: ${signalRows.slice(0, 10).map((s) => `${s.kind}: ${s.text}`).join('; ')}`
            : '',
          fallbackAreas.length ? `Locations detected on pages/schema: ${fallbackAreas.join(', ')}` : '',
          'Audited pages (URL | Type | Title | H1 | Meta Description):',
          ...commercialPages.slice(0, 22).map((p) => {
            const h1 = (p.h1 ?? []).slice(0, 2).join(' / ');
            const h2 = (p.h2 ?? []).slice(0, 3).join(' / ');
            return `- ${p.path} [${String(p.pageType)}] | Title: ${cleanStr(p.title, 100)} | H1: ${cleanStr(h1, 100)}${h2 ? ` | H2: ${cleanStr(h2, 120)}` : ''}${p.metaDescription ? ` | Meta: ${cleanStr(p.metaDescription, 140)}` : ''}`;
          }),
        ]
          .filter(Boolean)
          .join('\n');

        const prompt = `Read the full Website Audit crawl data below and extract a 100% honest, accurate Business Profile describing WHAT this business sells, WHERE it operates, HOW it delivers/converts, and WHO buys from it.

${evidenceLines}

Return ONLY valid JSON in this exact shape:
{
  "businessName": "Exact brand name",
  "industry": "Specific business category in plain English (e.g. 'B2B AI SEO Software Platform' — NOT 'SEO Agency' if they sell a software tool! Or 'Fresh A2 Cow Milk & Dairy Delivery')",
  "businessModel": "One of: B2B SaaS | D2C Subscription | E-Commerce | Local Service | Agency | Clinic / Healthcare | Real Estate | B2B Manufacturing / Export | Education",
  "summary": "2 clear, plain-English sentences explaining WHAT they sell, WHERE they operate, and HOW they deliver or convert customers.",
  "offerings": ["ONLY the real commercial products or services actually sold on this website (e.g. 'A2 Cow Milk', 'Gir Cow Ghee', 'Website SEO Audits'). NEVER include marketing slogans, sentences, taglines, or legal/privacy/security pages!"],
  "city": "Primary city explicitly stated on the website (empty string if not stated)",
  "state": "State/region explicitly stated (empty string if not stated)",
  "country": "Country explicitly stated (empty string if not stated)",
  "serviceAreas": ["All cities or neighborhoods explicitly served on the site"],
  "targetAudience": "Describe the buyer using evidence from this business",
  "seedKeywords": ["5-8 exact phrases buyers type into Google to buy these specific offerings in these areas"],
  "confidence": "high | medium | low"
}

CRITICAL HONESTY RULES:
- Extract ONLY products/services explicitly present on the website. If the site sells 5 products, list ONLY those 5 — never invent extra products!
- NEVER copy hero taglines or sentences (e.g. 'Find what is costing you customers') into offerings.
- If a city/location is NOT explicitly mentioned on the website, leave city and serviceAreas empty — do not guess.`;

        const completion = await this.router.generate({
          prompt,
          systemInstruction:
            'You are a precise business analyst reading a full Website Audit crawl. Extract strictly grounded, honest facts about what the business sells, where it operates, and how it works. Reply with valid JSON only.',
          task: AiTask.ENTITY_ANALYSIS,
          allowFallback: true,
          organizationId: options?.organizationId || project.organizationId,
          projectId,
          maxTokens: 1600,
        });

        if (!completion.refused && completion.text.trim()) {
          const parsed = extractAndParseJson(completion.text) as Record<string, any>;
          const aiOfferings = cleanStringList(parsed?.offerings, 15).filter(
            (o) => !isUtilityOrGenericOffering(o, parsed?.businessName || project.name),
          );
          const aiAreas = cleanStringList(
            [parsed?.city, ...(Array.isArray(parsed?.serviceAreas) ? parsed.serviceAreas : []), ...fallbackAreas],
            12,
          );
          const aiIndustry = cleanStr(parsed?.industry, 160);
          if (aiIndustry || aiOfferings.length > 0) {
            extracted = {
              businessName: cleanStr(parsed?.businessName, 120) || extracted.businessName,
              industry: aiIndustry || extracted.industry,
              summary: cleanStr(parsed?.summary, 400) || extracted.summary,
              offerings: aiOfferings.length > 0 ? aiOfferings : extracted.offerings,
              businessModel: cleanStr(parsed?.businessModel, 80) || extracted.businessModel,
              city: cleanStr(parsed?.city, 60) || aiAreas[0] || extracted.city,
              state: cleanStr(parsed?.state, 60) || extracted.state,
              country: cleanStr(parsed?.country, 60) || extracted.country,
              serviceAreas: aiAreas,
              targetAudience: cleanStr(parsed?.targetAudience, 240) || extracted.targetAudience,
              seedKeywords: cleanStringList(parsed?.seedKeywords, 10),
              confidence: (['high', 'medium', 'low'] as const).includes(parsed?.confidence)
                ? parsed.confidence
                : 'high',
              source: 'ai',
            };
          }
        }
      } catch (err) {
        this.logger.warn(`[${projectId}] LLM Business Brain extraction fell back to crawl heuristics: ${(err as Error).message}`);
      }
    }

    const signals = withServiceAreasSignal(
      [
        `Read from ${latestJob.pagesCrawled || pages.length} audited pages`,
        ...(catalogNames.length > 0 ? [`${catalogNames.length} catalog products detected`] : []),
        ...(signalRows.length > 0 ? [`${signalRows.length} site offer/trust signals read`] : []),
      ],
      extracted.serviceAreas,
    );

    const data = {
      domain: website.domain,
      businessName: extracted.businessName,
      industry: extracted.industry,
      summary: extracted.summary,
      offerings: extracted.offerings,
      businessModel: extracted.businessModel,
      city: extracted.city || null,
      state: extracted.state || null,
      country: extracted.country || null,
      targetAudience: extracted.targetAudience || existing?.targetAudience || null,
      businessGoal: existing?.businessGoal || null,
      seedKeywords: extracted.seedKeywords.length > 0 ? extracted.seedKeywords : existing?.seedKeywords ?? [],
      confidence: extracted.confidence,
      signals,
      source: extracted.source,
      detectedAt: new Date(),
    };

    const saved = await this.prisma.projectBusinessProfile.upsert({
      where: { projectId },
      update: data,
      create: { projectId, ...data },
    });
    return this.toRecord(saved);
  }

  private toRecord(row: any): BusinessProfileRecord {
    const signals: string[] = Array.isArray(row.signals) ? row.signals : [];
    const serviceAreas = extractServiceAreasFromSignals(signals, row.city);
    return {
      projectId: row.projectId,
      domain: row.domain || '',
      businessName: row.businessName || '',
      industry: row.industry || '',
      summary: row.summary || '',
      offerings: Array.isArray(row.offerings) ? row.offerings : [],
      businessModel: row.businessModel || '',
      city: row.city || '',
      state: row.state || '',
      country: row.country || '',
      serviceAreas,
      targetAudience: row.targetAudience || '',
      businessGoal: row.businessGoal || '',
      seedKeywords: Array.isArray(row.seedKeywords) ? row.seedKeywords : [],
      confidence: (['high', 'medium', 'low'] as const).includes(row.confidence) ? row.confidence : 'medium',
      confirmedByUser: row.source === 'operator' || signals.includes('Confirmed by operator'),
      signals: signals.filter((s) => !s.startsWith('targetCities:')),
      source: row.source || 'heuristic',
      detectedAt: row.detectedAt ? new Date(row.detectedAt).toISOString() : new Date().toISOString(),
    };
  }
}
