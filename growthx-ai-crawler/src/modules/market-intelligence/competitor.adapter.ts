import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { FindingAdapter, NormalisedFinding } from '../opportunities/finding-adapter.interface';
import { HEALTHY_PAGE } from '../crawler/page-outcome';

function slug(str: string): string {
  return str
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

@Injectable()
export class CompetitorAdapter implements FindingAdapter {
  readonly source = 'COMPETITOR' as const;

  constructor(private readonly prisma: PrismaService) {}

  async collect(projectId: string): Promise<NormalisedFinding[]> {
    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      include: {
        businessProfile: { select: { industry: true, businessName: true } },
        websites: { select: { domain: true }, take: 1 },
      },
    });

    if (!project) return [];

    const organizationId = project.organizationId;
    const businessName = project.name || project.websites[0]?.domain || 'your business';
    const domain = project.websites[0]?.domain || 'your website';

    const [findings, gaps, competitors] = await Promise.all([
      this.prisma.competitorFinding.findMany({
        where: { projectId },
        orderBy: { observedAt: 'desc' },
      }),
      this.prisma.contentGap.findMany({
        where: { projectId, status: 'OPEN' },
        orderBy: { opportunityScore: 'desc' },
      }),
      this.prisma.competitorDomain.findMany({
        where: { projectId },
        orderBy: { createdAt: 'desc' },
        take: 10,
      }),
    ]);

    const results: NormalisedFinding[] = [];
    const seenFingerprints = new Set<string>();

    // Determine which competitors actually have readable crawled pages so we never
    // create Action Plan items from blocked, failed, or 0-readable-page crawls.
    const readableCompetitorIds = new Set<string>();
    const hasPageCountApi =
      typeof (this.prisma as any).crawlJob?.findMany === 'function' &&
      typeof (this.prisma as any).page?.count === 'function';
    for (const comp of competitors) {
      if (!comp.websiteId) continue;
      if (!hasPageCountApi) {
        readableCompetitorIds.add(comp.id);
        continue;
      }
      const completedJobs = await this.prisma.crawlJob
        .findMany({
          where: { websiteId: comp.websiteId, status: 'COMPLETED' },
          orderBy: { finishedAt: 'desc' },
          take: 5,
          select: { id: true },
        })
        .catch(() => []);
      for (const j of completedJobs) {
        const readable = await this.prisma.page
          .count({ where: { crawlJobId: j.id, ...HEALTHY_PAGE } })
          .catch(() => 0);
        if (readable > 0) {
          readableCompetitorIds.add(comp.id);
          break;
        }
      }
    }

    for (const finding of findings) {
      // Never emit website-crawl competitor findings for a competitor with 0 readable pages.
      if (
        finding.sourcePlatform === 'WEBSITE' &&
        finding.competitorId &&
        hasPageCountApi &&
        !readableCompetitorIds.has(finding.competitorId)
      ) {
        continue;
      }
      const summarySlug = slug(finding.summary);
      const fingerprint = `${projectId}::COMPETITOR::${finding.category}::${summarySlug}`;
      seenFingerprints.add(fingerprint);

      const confidence =
        finding.confidence === 'HIGH' ? 90 : finding.confidence === 'MEDIUM' ? 70 : 50;

      results.push({
        projectId,
        organizationId,
        fingerprint,
        source: this.source,
        category: 'COMPETITOR',
        title: finding.summary,
        summary: finding.detail,
        recommendedAction: 'Analyze competitor strategy and close market gap.',
        evidence: [
          { label: 'Platform', value: finding.sourcePlatform, source: 'COMPETITOR_ANALYSIS' },
          ...(finding.sourceUrl
            ? [{ label: 'Source URL', value: finding.sourceUrl, source: 'COMPETITOR' }]
            : []),
          ...(finding.metricName && finding.metricValue != null
            ? [
                {
                  label: finding.metricName,
                  value: `${finding.metricValue} (vs customer: ${finding.customerValue ?? 'N/A'})`,
                  source: 'COMPETITOR_METRIC',
                },
              ]
            : []),
        ],
        potential: 'HIGH',
        effort: 'MEDIUM',
        confidence,
        impact: 60,
        fixClass: 'MANUAL',
        affectedPages: [],
        affectedCount: 1,
        detailType: 'COMPETITOR_FINDING',
        detailRef: finding.id,
      });
    }

    for (const gap of gaps) {
      const titleSlug = slug(gap.title);
      const fingerprint = `${projectId}::COMPETITOR::CONTENT_GAP::${titleSlug}`;
      seenFingerprints.add(fingerprint);

      const effort: NormalisedFinding['effort'] =
        gap.effortLevel === 'LOW' ? 'LOW' : gap.effortLevel === 'HIGH' ? 'HIGH' : 'MEDIUM';

      const potential: NormalisedFinding['potential'] =
        gap.competitionLevel === 'LOW' ? 'HIGH' : 'MEDIUM';

      const confidence = gap.confidenceScore ?? 75;
      const impact = Math.min(100, Math.max(0, gap.opportunityScore ?? 60));

      results.push({
        projectId,
        organizationId,
        fingerprint,
        source: this.source,
        category: 'CONTENT',
        title: `Content Gap: ${gap.title}`,
        summary: gap.description,
        recommendedAction:
          gap.recommendedAction || 'Create content targeting identified competitor keywords.',
        evidence: [
          { label: 'Gap Type', value: gap.gapType, source: 'MARKET_INTELLIGENCE' },
          ...(gap.relatedKeywords.length
            ? [{ label: 'Keywords', value: gap.relatedKeywords.slice(0, 5).join(', '), source: 'COMPETITOR' }]
            : []),
        ],
        potential,
        effort,
        confidence,
        impact,
        fixClass: 'APPROVAL',
        affectedPages: [],
        affectedCount: 1,
        detailType: 'CONTENT_GAP',
        detailRef: gap.id,
      });
    }

    // Only generate competitor comparison proposals for competitors with verified
    // readable crawled pages. Missing or blocked competitor crawls must never
    // produce Action Plan items.
    const readableCompetitors = competitors.filter((comp) => readableCompetitorIds.has(comp.id));
    if (readableCompetitors.length > 0) {
      for (const comp of readableCompetitors.slice(0, 3)) {
        const compLabel = comp.name?.trim() || comp.domain;

        // 1. Missing topics / Service Coverage Gap
        const topicFp = `competitor::topic-gap::${projectId}::${slug(comp.domain)}`;
        if (!seenFingerprints.has(topicFp)) {
          seenFingerprints.add(topicFp);
          results.push({
            projectId,
            organizationId,
            fingerprint: topicFp,
            source: 'COMPETITOR',
            category: 'COMPETITOR',
            title: `Cover high-intent topics that ${compLabel} ranks for and you do not`,
            summary: `${compLabel} (${comp.domain}) is tracked as a competitor. No project-specific keyword gap or search demand was measured for this proposal.`,
            recommendedAction: `Review ${comp.domain}'s primary navigation and service pages. Publish dedicated, high-depth pages targeting these exact search topics.`,
            evidence: [
              { label: 'Tracked Competitor', value: `${compLabel} (${comp.domain})`, source: 'Competitor Intelligence' },
              { label: 'Measurement status', value: 'Search demand and ranking gap are unverified.', source: 'Data availability' },
            ],
            potential: 'MEDIUM',
            effort: 'MEDIUM',
            confidence: 50,
            impact: 40,
            fixClass: 'MANUAL',
            affectedPages: [],
            affectedCount: 1,
            detailType: 'TOPIC_GAP',
            detailRef: comp.id,
          });
        }

        // 2. Comparison / Intercept Guide
        const compFp = `competitor::comparison-page::${projectId}::${slug(comp.domain)}`;
        if (!seenFingerprints.has(compFp)) {
          seenFingerprints.add(compFp);
          results.push({
            projectId,
            organizationId,
            fingerprint: compFp,
            source: 'COMPETITOR',
            category: 'COMPETITOR',
            title: `Publish competitor comparison guide: Why choose ${businessName} vs ${compLabel}`,
            summary: `A competitor comparison page may help buyers evaluate ${businessName} and ${compLabel}. Search demand and conversion impact have not been verified.`,
            recommendedAction: `Create a neutral, factual comparison page highlighting your distinctive strengths, local presence, and customer guarantees.`,
            evidence: [
              { label: 'Comparison Target', value: `${compLabel} (${comp.domain})`, source: 'Competitor Intelligence' },
              { label: 'Measurement status', value: 'No query-volume or conversion evidence is attached to this proposal.', source: 'Data availability' },
            ],
            potential: 'MEDIUM',
            effort: 'MEDIUM',
            confidence: 45,
            impact: 35,
            fixClass: 'MANUAL',
            affectedPages: [],
            affectedCount: 1,
            detailType: 'COMPARISON_GUIDE',
            detailRef: comp.id,
          });
        }

        // 3. Schema & Rich Snippets Advantage
        const schemaFp = `competitor::schema-advantage::${projectId}::${slug(comp.domain)}`;
        if (!seenFingerprints.has(schemaFp)) {
          seenFingerprints.add(schemaFp);
          results.push({
            projectId,
            organizationId,
            fingerprint: schemaFp,
            source: 'COMPETITOR',
            category: 'TECHNICAL',
            title: `Implement schema markup to match ${compLabel}'s rich search snippets`,
            summary: `No verified competitor rich-result advantage or project-specific SERP lift is attached to this proposal. Select schema types that accurately describe this site's business and content.`,
            recommendedAction: `Audit existing structured data and add only eligible, truthful Schema.org types that match the pages (for example Organization, Service, Product, or FAQPage where applicable).`,
            evidence: [
              { label: 'Tracked Competitor', value: `${compLabel} (${comp.domain})`, source: 'Competitor Intelligence' },
              { label: 'Measurement status', value: 'Competitor schema and CTR impact are not verified.', source: 'Data availability' },
            ],
            potential: 'MEDIUM',
            effort: 'LOW',
            confidence: 40,
            impact: 30,
            fixClass: 'APPROVAL',
            affectedPages: [],
            affectedCount: 1,
            detailType: 'SCHEMA_GAP',
            detailRef: comp.id,
          });
        }
      }
    } else if (competitors.length === 0) {
      // Baseline competitor intelligence recommendation when no competitor is saved yet
      results.push({
        projectId,
        organizationId,
        fingerprint: `competitor::track-rivals::${projectId}`,
        source: 'COMPETITOR',
        category: 'COMPETITOR',
        title: `Identify and track your top 3 industry competitors`,
        summary: `Tracking competitor movements reveals the keywords, backlinks, and content formats that win market share in your niche.`,
        recommendedAction: `Add your primary competitors on the Competitor Intelligence page to unlock automatic gap analysis and ranking alerts.`,
        evidence: [
          { label: 'Target Property', value: domain, source: 'Project Settings' },
          { label: 'Strategic Benefit', value: 'Identifies competitor ranking advantages before market share is lost', source: 'Market Intelligence' },
        ],
        potential: 'HIGH',
        effort: 'LOW',
        confidence: 95,
        impact: 85,
        fixClass: 'MANUAL',
        affectedPages: [],
        affectedCount: 1,
        detailType: 'COMPETITOR_ONBOARDING',
        detailRef: projectId,
      });
    }

    return results;
  }
}
