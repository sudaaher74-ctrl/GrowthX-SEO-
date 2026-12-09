import { Injectable } from '@nestjs/common';
import { OWN_OR_CLAIM_SCOPE_WHERE } from '../crawler/website-scope';
import { PrismaService } from '../../database/prisma.service';
import { AuditRulesConfigService } from './audit-rules-config.service';
import { ApplicabilityGateService } from './applicability-gate.service';
import { AuditV2ScorerService } from './audit-v2-scorer.service';
import { BusinessClassifierService } from './business-classifier.service';
import {
  GeminiCardPipelineService,
  GroupedIssueInputV2,
  SiteFactsV2,
} from './gemini-card-pipeline.service';
import { ApplicabilityResult, BusinessClassificationResult } from './audit-v2.types';
import { ExecutiveRoadmapV2, SolutionCardV2 } from './prompts-v1.schemas';
import { CrawledPageSummary, guardExistingContentRecommendation, isUtilityRouteV2 } from './milquufresh-guards.util';

export interface ReadyToUseTitleMeta {
  url: string;
  draftTitle: string;
  draftDescription: string;
  draftNotice: 'DRAFT: review before publishing';
}

export interface ReadyToUseInternalLink {
  sourceUrl: string;
  targetUrl: string;
  anchorText: string;
  draftNotice: 'DRAFT: review before publishing';
}

export interface ReadyToUseFaqDraft {
  url: string;
  questions: Array<{ q: string; a: string }>;
  draftNotice: 'DRAFT: review before publishing';
}

export interface AuditV2ReportPayload {
  version: '2.0.0';
  auditV2Enabled: boolean;
  generatedAt: string;
  projectId: string;
  crawlJobId: string | null;
  executive: {
    domain: string;
    brand: string;
    businessType: BusinessClassificationResult;
    score: number;
    label: string;
    criticalIssues: number;
    top3Issues: Array<{ issue_id: string; title: string; severity: string; affected_count: number }>;
    whatIsWorking: string[];
    summary: string;
  };
  roadmap: ExecutiveRoadmapV2['roadmap'];
  solutionCards: SolutionCardV2[];
  readyToUseAssets: {
    draftNotice: 'DRAFT: review before publishing';
    titlesAndMeta: ReadyToUseTitleMeta[];
    jsonLdBlocks: Array<{ label: string; jsonLd: Record<string, any>; draftNotice: 'DRAFT: review before publishing' }>;
    internalLinkTable: ReadyToUseInternalLink[];
    faqDrafts: ReadyToUseFaqDraft[];
  };
  opportunities: {
    illustrative: boolean;
    searchConsoleConnected: boolean;
    note: string;
    keywordIdeas: Array<{ phrase: string; rationale: string; illustrative: boolean }>;
  };
  notApplicable: ApplicabilityResult[];
  couldNotVerify: string[];
}

function clampLength(text: string, min: number, max: number, filler: string): string {
  let out = text.replace(/\s+/g, ' ').trim();
  while (out.length < min) {
    out = `${out} ${filler}`.trim();
  }
  if (out.length > max) {
    out = out.slice(0, max - 1).trimEnd();
  }
  return out;
}

function slugLabel(url: string): string {
  try {
    const path = new URL(url).pathname.replace(/^\/+|\/+$/g, '');
    if (!path) return 'Home';
    const last = path.split('/').pop() || 'Page';
    return last
      .replace(/[-_]+/g, ' ')
      .replace(/\b\w/g, (c) => c.toUpperCase());
  } catch {
    return 'Page';
  }
}

@Injectable()
export class AuditV2ReportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rulesConfig: AuditRulesConfigService,
    private readonly classifier: BusinessClassifierService,
    private readonly applicability: ApplicabilityGateService,
    private readonly scorer: AuditV2ScorerService,
    private readonly pipeline: GeminiCardPipelineService,
  ) {}

  buildReadyToUseAssets(
    issues: GroupedIssueInputV2[],
    siteFacts: SiteFactsV2,
  ): AuditV2ReportPayload['readyToUseAssets'] {
    const draftNotice = 'DRAFT: review before publishing' as const;
    const metaIssueUrls = new Set<string>();
    const orphanUrls: string[] = [];
    const thinUrls: string[] = [];

    for (const iss of issues) {
      if (['MISSING_TITLE', 'MISSING_META_DESCRIPTION', 'DUPLICATE_TITLE', 'DUPLICATE_META_DESCRIPTION'].includes(iss.checkId)) {
        for (const u of iss.affectedUrls) metaIssueUrls.add(u);
      }
      if (iss.checkId === 'ORPHAN_PAGE') {
        for (const u of iss.affectedUrls) orphanUrls.push(u);
      }
      if (iss.checkId === 'THIN_CONTENT') {
        for (const u of iss.affectedUrls) thinUrls.push(u);
      }
    }

    const titlesAndMeta: ReadyToUseTitleMeta[] = Array.from(metaIssueUrls)
      .slice(0, 20)
      .map((url) => {
        const label = slugLabel(url);
        const brand = siteFacts.brand || siteFacts.domain;
        const draftTitle = clampLength(`${label} | ${brand} — ${siteFacts.industry}`, 50, 60, brand);
        const draftDescription = clampLength(
          `Explore ${label} from ${brand}. Verified specifications, quality standards, and direct inquiry support for ${siteFacts.industry} buyers.`,
          120,
          155,
          `Contact ${brand} today.`,
        );
        return { url, draftTitle, draftDescription, draftNotice };
      });

    const orgSchema = {
      '@context': 'https://schema.org',
      '@type': 'Organization',
      name: siteFacts.brand || siteFacts.domain,
      url: `https://${siteFacts.domain}`,
    };

    const jsonLdBlocks: Array<{ label: string; jsonLd: Record<string, any>; draftNotice: 'DRAFT: review before publishing' }> = [
      { label: 'Organization JSON-LD', jsonLd: orgSchema, draftNotice },
    ];
    const hasProductSchemaIssue = issues.some((iss) =>
      ['SCHEMA_PRODUCT_OFFERS', 'MISSING_SCHEMA', 'INVALID_SCHEMA'].includes(iss.checkId.toUpperCase()),
    );
    if (hasProductSchemaIssue || siteFacts.businessType === 'ecommerce' || siteFacts.businessType === 'marketplace') {
      const productSchema: Record<string, any> =
        siteFacts.businessType === 'b2b_quote'
          ? {
              '@context': 'https://schema.org',
              '@type': 'Product',
              name: siteFacts.products[0] || `${siteFacts.brand} Product`,
              description: `B2B specifications and quote inquiries available via ${siteFacts.brand}.`,
            }
          : {
              '@context': 'https://schema.org',
              '@type': 'Product',
              name: siteFacts.products[0] || `${siteFacts.brand} Product`,
              // Never hardcode USD or InStock: require verified on-page currency, price, and availability.
              ...(siteFacts.currency
                ? {
                    offers: {
                      '@type': 'Offer',
                      priceCurrency: siteFacts.currency,
                      price: 'VERIFY_VISIBLE_ON_PAGE_PRICE',
                      availability: 'VERIFY_CURRENT_STOCK_STATUS',
                    },
                  }
                : {}),
            };
      jsonLdBlocks.push({
        label: siteFacts.businessType === 'b2b_quote' ? 'B2B Product JSON-LD (no retail price)' : 'Product JSON-LD (verify visible price & stock before publishing)',
        jsonLd: productSchema,
        draftNotice,
      });
    }

    const hubUrl = siteFacts.existingLinksSample[0] || `https://${siteFacts.domain}/`;
    const internalLinkTable: ReadyToUseInternalLink[] = orphanUrls.slice(0, 15).map((targetUrl) => ({
      sourceUrl: hubUrl,
      targetUrl,
      anchorText: `${slugLabel(targetUrl)} — ${siteFacts.brand}`,
      draftNotice,
    }));

    const faqDrafts: ReadyToUseFaqDraft[] = thinUrls.slice(0, 5).map((url) => ({
      url,
      questions: [
        {
          q: `What specifications are available for ${slugLabel(url)}?`,
          a: `DRAFT: Add verified dimensions, material grades, and compliance details published by ${siteFacts.brand}.`,
        },
        {
          q: `How can buyers request a quote or order ${slugLabel(url)}?`,
          a: `DRAFT: Link directly to your contact or RFQ inquiry page with lead-time expectations.`,
        },
      ],
      draftNotice,
    }));

    return { draftNotice, titlesAndMeta, jsonLdBlocks, internalLinkTable, faqDrafts };
  }

  async assembleReport(input: {
    projectId: string;
    crawlJobId: string | null;
    siteFacts: SiteFactsV2;
    classification: BusinessClassificationResult;
    rawIssues: Array<GroupedIssueInputV2 & { category: 'TECHNICAL' | 'CONTENT' | 'SCHEMA' | 'LINKS' | 'PERFORMANCE'; visiblePriceOnPage?: boolean }>;
    searchConsoleConnected: boolean;
    couldNotVerify: string[];
    crawledPages?: CrawledPageSummary[];
  }): Promise<AuditV2ReportPayload> {
    const applicableIssues: Array<GroupedIssueInputV2 & { category: 'TECHNICAL' | 'CONTENT' | 'SCHEMA' | 'LINKS' | 'PERFORMANCE' }> = [];
    const notApplicable: ApplicabilityResult[] = [];

    for (const raw of input.rawIssues) {
      const gate = this.applicability.evaluate(raw.checkId, {
        businessType: input.classification.businessType,
        visiblePriceOnPage: raw.visiblePriceOnPage,
        originalSeverity: raw.severity,
        originalEvidenceTier: raw.evidenceTier,
      });
      if (gate.status === 'NOT_APPLICABLE') {
        notApplicable.push(gate);
        continue;
      }
      applicableIssues.push({
        ...raw,
        title: gate.titleOverride ?? raw.title,
        severity: gate.severity,
        evidenceTier: gate.evidenceTier,
      });
    }

    const scoreResult = this.scorer.scoreIssues(applicableIssues);
    const { cards, roadmap } = await this.pipeline.generateAllCardsAndRoadmap(
      applicableIssues,
      input.siteFacts,
      { score: scoreResult.score, label: scoreResult.label },
    );

    const readyToUseAssets = this.buildReadyToUseAssets(applicableIssues, input.siteFacts);

    return {
      version: '2.0.0',
      auditV2Enabled: this.rulesConfig.isAuditV2Enabled(),
      generatedAt: new Date().toISOString(),
      projectId: input.projectId,
      crawlJobId: input.crawlJobId,
      executive: {
        domain: input.siteFacts.domain,
        brand: input.siteFacts.brand,
        businessType: input.classification,
        score: scoreResult.score,
        label: scoreResult.label,
        criticalIssues: scoreResult.criticalIssues,
        top3Issues: cards.slice(0, 3).map((c) => ({
          issue_id: c.issue_id,
          title: c.title,
          severity: c.severity,
          affected_count: c.affected_count,
        })),
        whatIsWorking: roadmap.what_is_working,
        summary: roadmap.executive_summary,
      },
      roadmap: roadmap.roadmap,
      solutionCards: cards,
      readyToUseAssets,
      opportunities: {
        illustrative: !input.searchConsoleConnected,
        searchConsoleConnected: input.searchConsoleConnected,
        note: input.searchConsoleConnected
          ? 'Search Console connected — validate opportunities against live impressions and clicks.'
          : 'Illustrative ideas only — Search Console is not connected; search volume and rankings are not measured.',
        keywordIdeas: input.siteFacts.products.slice(0, 5).map((prod) => {
          const phrase = `${prod.toLowerCase()} ${input.classification.businessType === 'b2b_quote' ? 'manufacturer supplier' : 'buy online'}`;
          const check = input.crawledPages?.length
            ? guardExistingContentRecommendation(phrase, input.crawledPages)
            : null;
          return {
            phrase,
            rationale:
              check?.action === 'IMPROVE_EXISTING' && check.matchedUrl
                ? `Existing page already covers this topic (${check.matchedUrl}) — improve that page rather than creating a new one.`
                : `Derived from observed offering "${prod}" on ${input.siteFacts.domain}.`,
            illustrative: !input.searchConsoleConnected,
          };
        }),
      },
      notApplicable,
      couldNotVerify: input.couldNotVerify,
    };
  }

  toCsv(report: AuditV2ReportPayload): string {
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows: string[] = [
      ['issue_id', 'title', 'severity', 'evidence_tier', 'affected_count', 'effort', 'impact', 'how_to_fix_summary', 'sample_urls'].map(esc).join(','),
    ];
    for (const c of report.solutionCards) {
      rows.push(
        [
          c.issue_id,
          c.title,
          c.severity,
          c.evidence_tier,
          c.affected_count,
          c.effort,
          c.impact,
          c.how_to_fix.summary,
          c.affected_urls_sample.join(' | '),
        ]
          .map(esc)
          .join(','),
      );
    }
    return rows.join('\n');
  }

  async generateForProject(projectId: string, organizationId?: string): Promise<AuditV2ReportPayload> {
    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      select: {
        name: true,
        organizationId: true,
        websites: {
          where: OWN_OR_CLAIM_SCOPE_WHERE,
          orderBy: { createdAt: 'asc' },
          select: { id: true, domain: true },
          take: 1,
        },
      },
    });
    const effectiveOrgId = organizationId ?? project?.organizationId;
    const website = project?.websites?.[0];
    const domain = website?.domain ?? project?.name ?? 'website';
    const classification =
      (await this.classifier.getOrDetectForProject(projectId)) ??
      this.classifier.classify({ domain, htmlSamples: [], urls: [] });

    const job = website
      ? await this.prisma.crawlJob.findFirst({
          where: { websiteId: website.id, status: 'COMPLETED', pagesCrawled: { gt: 0 } },
          orderBy: { createdAt: 'desc' },
          select: { id: true },
        })
      : null;

    const [openIssues, crawledPages, gscIntegration, gscCount] = await Promise.all([
      job
        ? this.prisma.issue.findMany({
            where: { crawlJobId: job.id, status: 'OPEN' },
            select: { issueType: true, category: true, severity: true, affectedUrl: true, evidence: true },
            take: 5000,
          })
        : Promise.resolve([]),
      job && typeof this.prisma.page?.findMany === 'function'
        ? this.prisma.page.findMany({
            where: { crawlJobId: job.id, statusCode: 200 },
            select: { url: true, title: true, h1: true },
            take: 500,
          })
        : Promise.resolve([]),
      typeof (this.prisma as any).integration?.findUnique === 'function'
        ? (this.prisma as any).integration
            .findUnique({ where: { projectId_provider: { projectId, provider: 'search_console' } } })
            .catch(() => null)
        : Promise.resolve(null),
      typeof (this.prisma as any).gscDailyMetric?.count === 'function'
        ? (this.prisma as any).gscDailyMetric.count({ where: { projectId } }).catch(() => 0)
        : Promise.resolve(0),
    ]);

    const byType = new Map<
      string,
      {
        category: 'TECHNICAL' | 'CONTENT' | 'SCHEMA' | 'LINKS' | 'PERFORMANCE';
        severity: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW' | 'ADVISORY';
        urls: Set<string>;
        evidence: string;
      }
    >();
    for (const iss of openIssues) {
      if (iss.affectedUrl && isUtilityRouteV2(iss.affectedUrl)) continue;
      const key = iss.issueType.toUpperCase();
      const entry = byType.get(key) ?? {
        category: (iss.category as any) || 'TECHNICAL',
        severity: (iss.severity as any) || 'MEDIUM',
        urls: new Set<string>(),
        evidence: iss.evidence || `${key} detected`,
      };
      if (iss.affectedUrl) entry.urls.add(iss.affectedUrl);
      byType.set(key, entry);
    }

    const rawIssues = Array.from(byType.entries()).map(([checkId, data]) => ({
      checkId,
      title: checkId.replace(/_/g, ' '),
      category: data.category,
      severity: data.severity,
      evidenceTier: 'OBSERVED' as const,
      affectedCount: data.urls.size,
      affectedUrls: Array.from(data.urls),
      evidence: data.evidence,
      evidenceRefs: Array.from(data.urls)
        .slice(0, 3)
        .map((url) => ({ url, selectorOrField: checkId, observedValue: data.evidence })),
    }));

    const gscConnected = Boolean(
      (gscIntegration && gscIntegration.status === 'CONNECTED' && gscIntegration.selectedResourceId) || gscCount > 0,
    );
    const couldNotVerify: string[] = [];
    if (!gscConnected) {
      couldNotVerify.push('Google Search Console is not connected — indexing, impressions, and rankings were not verified.');
    } else if (gscCount === 0) {
      couldNotVerify.push('Google Search Console is connected, but no search performance rows have been retrieved yet.');
    }

    return this.assembleReport({
      projectId,
      crawlJobId: job?.id ?? null,
      siteFacts: {
        organizationId: effectiveOrgId,
        projectId,
        crawlJobId: job?.id ?? null,
        domain,
        brand: project?.name || domain,
        industry: classification.businessType,
        businessType: classification.businessType,
        platform: classification.platform,
        products: [],
        certifications: [],
        existingLinksSample: crawledPages.slice(0, 10).map((p) => p.url),
      },
      classification,
      rawIssues,
      searchConsoleConnected: gscConnected,
      couldNotVerify,
      crawledPages,
    });
  }
}
