import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { isBlockedOutcome } from '../crawler/page-outcome';
import { bareDomain } from '../search-intelligence/own-site';
import { referringDomain } from './backlink-analytics.helpers';
import { evaluateGooglePolicies, PolicyFinding, GooglePolicyRuleDefinition } from './google-policy-engine';
import { scoreBacklink, BacklinkScoreBreakdown, SCORING_VERSION } from './backlink-scoring-engine';

export interface BusinessDnaContext {
  projectId: string;
  domain: string;
  businessName: string;
  industry: string | null;
  summary: string | null;
  offerings: string[];
  businessModel: string | null;
  geographicMarket: string | null;
  targetAudience: string | null;
  businessGoal: string | null;
  seedKeywords: string[];
  competitors: string[];
  operatorConfirmed: boolean;
  source: string;
  keywordsForMatching: string[];
}

export interface PageAuthorityItem {
  url: string;
  title: string | null;
  pageType: string | null;
  statusCode: number | null;
  indexability: string | null;
  wordCount: number | null;
  verifiedBacklinks: number;
  referringDomains: number;
  followedLinks: number;
  internalInboundLinks: number;
  gscClicks28d: number | null;
  gscImpressions28d: number | null;
  gscAvgPosition28d: number | null;
  ga4Sessions28d: number | null;
  ga4Conversions28d: number | null;
  classification:
    | 'BROKEN_LINK_MAGNET'
    | 'HIGH_PRIORITY_UNDERLINKED'
    | 'STRONG_AUTHORITY_HUB'
    | 'GROWTH_CANDIDATE';
  priorityScore: number;
  recommendedAction: string;
}

export interface SmartBacklinkOpportunity {
  id: string;
  sourceDomain: string;
  sourcePage: string | null;
  opportunityType:
    | 'BROKEN_DESTINATION_RECOVERY'
    | 'LOST_LINK_RECOVERY'
    | 'COMPETITOR_GAP'
    | 'AI_CITED_PUBLICATION'
    | 'GSC_OBSERVED_REFERRER';
  discoveryEvidence: string[];
  businessRelevanceReason: string;
  recommendedTargetPage: string | null;
  fitScore: number; // 0-100
  policyRisk: 'LOW' | 'MEDIUM' | 'HIGH';
  confidence: number; // 0-100
  effort: 'LOW' | 'MEDIUM' | 'HIGH';
  recommendedNextAction: string;
  verificationMethod: string;
}

function normalizePathKey(rawUrl: string): string {
  try {
    const u = new URL(rawUrl.includes('://') ? rawUrl : `https://example.com${rawUrl.startsWith('/') ? rawUrl : `/${rawUrl}`}`);
    const p = u.pathname.replace(/\/+$/, '') || '/';
    return p.toLowerCase();
  } catch {
    return rawUrl.trim().toLowerCase().replace(/\/+$/, '') || '/';
  }
}

@Injectable()
export class BacklinkIntelligenceV2Service {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Engine 1 — Business DNA Intelligence
   * Consumes ProjectBusinessProfile + Project + Website + CompetitorDomain.
   */
  async getBusinessDna(projectId: string): Promise<BusinessDnaContext> {
    const [project, profile, competitors] = await Promise.all([
      this.prisma.project.findUnique({
        where: { id: projectId },
        select: {
          id: true,
          name: true,
          searchCountry: true,
          websites: {
            select: { id: true, domain: true, scope: true },
          },
        },
      }),
      this.prisma.projectBusinessProfile.findUnique({
        where: { projectId },
      }),
      this.prisma.competitorDomain.findMany({
        where: { projectId, status: { not: 'DISMISSED' } },
        select: { domain: true },
        take: 15,
      }),
    ]);

    if (!project) throw new NotFoundException('Project not found.');

    const own =
      project.websites.find((w) => (w.scope || '').toLowerCase() === 'own') ??
      project.websites[0] ??
      null;
    const domain = profile?.domain || own?.domain || '';
    const geoParts = [profile?.city, profile?.state, profile?.country || project.searchCountry].filter(Boolean);
    const geographicMarket = geoParts.length ? geoParts.join(', ') : null;

    const offerings = Array.isArray(profile?.offerings) ? profile!.offerings : [];
    const seedKeywords = Array.isArray(profile?.seedKeywords) ? profile!.seedKeywords : [];
    const signals = Array.isArray(profile?.signals) ? profile!.signals : [];
    const operatorConfirmed =
      profile?.source === 'operator' ||
      signals.some((s) => /confirmed by operator/i.test(s));

    const keywordsForMatching = [
      ...new Set(
        [
          profile?.businessName || project.name,
          bareDomain(domain) || domain,
          profile?.industry || '',
          profile?.city || '',
          ...offerings,
          ...seedKeywords,
        ]
          .flatMap((v) => v.split(/[,/|]+/))
          .map((s) => s.trim().toLowerCase())
          .filter((s) => s.length >= 3),
      ),
    ].slice(0, 30);

    return {
      projectId,
      domain,
      businessName: profile?.businessName || project.name,
      industry: profile?.industry ?? null,
      summary: profile?.summary ?? null,
      offerings,
      businessModel: profile?.businessModel ?? null,
      geographicMarket,
      targetAudience: profile?.targetAudience ?? null,
      businessGoal: profile?.businessGoal ?? null,
      seedKeywords,
      competitors: competitors.map((c) => bareDomain(c.domain) || c.domain),
      operatorConfirmed,
      source: profile?.source || 'inferred',
      keywordsForMatching,
    };
  }

  /**
   * Engine 3 — Page-Level Authority Intelligence
   * Combines verified backlinks + latest crawl Pages + GSC 28d + GA4 28d + InternalGraph.
   */
  async getPageLevelAuthority(projectId: string): Promise<{
    generatedAt: string;
    windowDays: number;
    summary: {
      totalEvaluatedPages: number;
      brokenLinkMagnets: number;
      highPriorityUnderlinked: number;
      strongAuthorityHubs: number;
      growthCandidates: number;
    };
    pages: PageAuthorityItem[];
  }> {
    const since = new Date(Date.now() - 28 * 86_400_000);
    const websites = await this.prisma.website.findMany({
      where: { projectId },
      select: { id: true, domain: true, scope: true },
    });
    const own =
      websites.find((w) => (w.scope || '').toLowerCase() === 'own') ??
      websites[0] ??
      null;

    const latestCrawl = own
      ? await this.prisma.crawlJob.findFirst({
          where: { websiteId: own.id, status: 'COMPLETED' },
          orderBy: { createdAt: 'desc' },
          select: { id: true },
        })
      : null;

    const [crawledPages, ownBacklinks, gscRows, ga4Rows, internalEdges] = await Promise.all([
      latestCrawl
        ? this.prisma.page.findMany({
            where: { crawlJobId: latestCrawl.id },
            select: {
              url: true,
              title: true,
              pageType: true,
              statusCode: true,
              blockedSuspected: true,
              indexability: true,
              wordCount: true,
            },
            orderBy: { id: 'asc' },
            take: 2000,
          })
        : Promise.resolve([]),
      this.prisma.backlink.findMany({
        where: {
          source: { projectId },
          targetKind: 'OWN',
          status: 'VERIFIED',
        },
        select: {
          targetUrl: true,
          followState: true,
          source: { select: { sourceUrl: true } },
        },
        take: 5000,
      }),
      this.prisma.gscDailyMetric.groupBy({
        by: ['page'],
        where: { projectId, grain: 'PAGE', date: { gte: since }, page: { not: null } },
        _sum: { clicks: true, impressions: true },
        _avg: { position: true },
      }),
      this.prisma.ga4DailyMetric.groupBy({
        by: ['landingPage'],
        where: { projectId, grain: 'LANDING_PAGE', date: { gte: since }, landingPage: { not: null } },
        _sum: { sessions: true, conversions: true },
      }),
      latestCrawl
        ? this.prisma.internalGraph.groupBy({
            by: ['targetUrl'],
            where: { crawlJobId: latestCrawl.id },
            _count: { _all: true },
          })
        : Promise.resolve([]),
    ]);

    // Index backlinks by normalized path
    const blByPath = new Map<string, { total: number; domains: Set<string>; followed: number; sampleUrl: string }>();
    for (const b of ownBacklinks) {
      const key = normalizePathKey(b.targetUrl);
      const cur = blByPath.get(key) ?? { total: 0, domains: new Set<string>(), followed: 0, sampleUrl: b.targetUrl };
      cur.total += 1;
      cur.domains.add(referringDomain(b.source.sourceUrl));
      if (b.followState === 'FOLLOWED') cur.followed += 1;
      blByPath.set(key, cur);
    }

    const gscByPath = new Map<string, { clicks: number; impressions: number; position: number | null }>();
    for (const g of gscRows) {
      if (!g.page) continue;
      const key = normalizePathKey(g.page);
      const prev = gscByPath.get(key);
      const clicks = (prev?.clicks ?? 0) + (g._sum.clicks ?? 0);
      const impressions = (prev?.impressions ?? 0) + (g._sum.impressions ?? 0);
      const position = typeof g._avg.position === 'number' ? Number(g._avg.position.toFixed(1)) : prev?.position ?? null;
      gscByPath.set(key, { clicks, impressions, position });
    }

    const ga4ByPath = new Map<string, { sessions: number; conversions: number | null }>();
    for (const row of ga4Rows) {
      if (!row.landingPage) continue;
      const key = normalizePathKey(row.landingPage);
      const prev = ga4ByPath.get(key);
      ga4ByPath.set(key, {
        sessions: (prev?.sessions ?? 0) + (row._sum.sessions ?? 0),
        conversions:
          row._sum.conversions !== null || (prev?.conversions ?? null) !== null
            ? (prev?.conversions ?? 0) + (row._sum.conversions ?? 0)
            : null,
      });
    }

    const internalByPath = new Map<string, number>();
    for (const edge of internalEdges) {
      const key = normalizePathKey(edge.targetUrl);
      internalByPath.set(key, (internalByPath.get(key) ?? 0) + edge._count._all);
    }

    const seenPaths = new Set<string>();
    const items: PageAuthorityItem[] = [];

    const evaluatePage = (p: {
      url: string;
      title: string | null;
      pageType: string | null;
      statusCode: number | null;
      blockedSuspected?: boolean | null;
      indexability: string | null;
      wordCount: number | null;
    }) => {
      const key = normalizePathKey(p.url);
      if (seenPaths.has(key)) return;
      seenPaths.add(key);

      const bl = blByPath.get(key);
      const gsc = gscByPath.get(key);
      const ga4 = ga4ByPath.get(key);
      const internalInboundLinks = internalByPath.get(key) ?? 0;
      const verifiedBacklinks = bl?.total ?? 0;
      const referringDomains = bl?.domains.size ?? 0;
      const followedLinks = bl?.followed ?? 0;

      const isWafBlocked = isBlockedOutcome(p.statusCode, p.blockedSuspected);
      const isRealHttpError = !isWafBlocked && p.statusCode !== null && p.statusCode >= 400;
      const isBrokenOrNotIndexable =
        isRealHttpError || (!isWafBlocked && p.indexability === 'NOT_INDEXABLE');
      const isCommercial = ['PRODUCT', 'SERVICE', 'LOCATION', 'HOME'].includes((p.pageType || '').toUpperCase());

      let classification: PageAuthorityItem['classification'] = 'GROWTH_CANDIDATE';
      let recommendedAction =
        'Strengthen internal links and enrich editorial usefulness so the page can attract natural references.';
      let priorityScore = 30;

      if (verifiedBacklinks > 0 && isWafBlocked) {
        classification = 'GROWTH_CANDIDATE';
        recommendedAction = `Destination was blocked or rate-limited (HTTP ${p.statusCode ?? '—'}) during the last crawl, so live status could not be confirmed. Verify the URL directly before making redirect or outreach changes.`;
        priorityScore = 45;
      } else if (verifiedBacklinks > 0 && isBrokenOrNotIndexable) {
        classification = 'BROKEN_LINK_MAGNET';
        recommendedAction = isRealHttpError
          ? 'Destination returns an HTTP error while receiving live backlinks. Restore the page or add a relevant 301 redirect via Fix Engine.'
          : 'Destination is marked non-indexable while receiving live backlinks. Verify whether noindex/canonical is intentional before pursuing more links.';
        priorityScore = 95;
      } else if ((isCommercial || (gsc?.impressions ?? 0) >= 100) && referringDomains < 3) {
        classification = 'HIGH_PRIORITY_UNDERLINKED';
        recommendedAction =
          'High-value page with search demand or commercial intent and few referring domains. Verify page readiness first, then prioritize relevant industry/editorial citations.';
        priorityScore = 78 + Math.min(15, Math.floor((gsc?.impressions ?? 0) / 500));
      } else if (referringDomains >= 3 && !isBrokenOrNotIndexable && !isWafBlocked) {
        classification = 'STRONG_AUTHORITY_HUB';
        recommendedAction =
          'Healthy authority hub receiving multiple referring domains. Pass equity via contextual internal links to priority commercial pages.';
        priorityScore = 55;
      } else {
        priorityScore = 40 + Math.min(20, Math.floor((gsc?.impressions ?? 0) / 300));
      }

      items.push({
        url: p.url,
        title: p.title,
        pageType: p.pageType,
        statusCode: p.statusCode,
        indexability: p.indexability,
        wordCount: p.wordCount,
        verifiedBacklinks,
        referringDomains,
        followedLinks,
        internalInboundLinks,
        gscClicks28d: gsc ? gsc.clicks : null,
        gscImpressions28d: gsc ? gsc.impressions : null,
        gscAvgPosition28d: gsc ? gsc.position : null,
        ga4Sessions28d: ga4 ? ga4.sessions : null,
        ga4Conversions28d: ga4 ? ga4.conversions : null,
        classification,
        priorityScore,
        recommendedAction,
      });
    };

    for (const p of crawledPages) evaluatePage(p);
    // Include any external backlink destination not in latest crawl (e.g. deleted 404 URLs)
    for (const [key, bl] of blByPath.entries()) {
      if (!seenPaths.has(key)) {
        evaluatePage({
          url: bl.sampleUrl,
          title: null,
          pageType: null,
          statusCode: null,
          indexability: null,
          wordCount: null,
        });
      }
    }

    items.sort((a, b) => b.priorityScore - a.priorityScore || b.verifiedBacklinks - a.verifiedBacklinks);

    return {
      generatedAt: new Date().toISOString(),
      windowDays: 28,
      summary: {
        totalEvaluatedPages: items.length,
        brokenLinkMagnets: items.filter((i) => i.classification === 'BROKEN_LINK_MAGNET').length,
        highPriorityUnderlinked: items.filter((i) => i.classification === 'HIGH_PRIORITY_UNDERLINKED').length,
        strongAuthorityHubs: items.filter((i) => i.classification === 'STRONG_AUTHORITY_HUB').length,
        growthCandidates: items.filter((i) => i.classification === 'GROWTH_CANDIDATE').length,
      },
      pages: items.slice(0, 100),
    };
  }

  /**
   * Engines 5 & 6 — Google Policy Intelligence + Reigel 3-Axis Scoring
   */
  async getPolicyAndScores(projectId: string): Promise<{
    policyVersion: string;
    scoringVersion: string;
    evaluatedAt: string;
    policyFindings: PolicyFinding[];
    rulesCatalog: GooglePolicyRuleDefinition[];
    scoreDistribution: {
      totalScored: number;
      highQuality: number;
      mediumQuality: number;
      lowQuality: number;
      insufficientEvidence: number;
      elevatedPolicyRisk: number;
      avgQualityScore: number | null;
      avgConfidenceScore: number | null;
    };
    scoredBacklinks: Array<{
      id: string;
      sourceUrl: string;
      referringDomain: string;
      targetUrl: string;
      anchorText: string | null;
      status: string;
      followState: string;
      score: BacklinkScoreBreakdown;
    }>;
  }> {
    const dna = await this.getBusinessDna(projectId);
    const [links, snapshot] = await Promise.all([
      this.prisma.backlink.findMany({
        where: { source: { projectId }, targetKind: 'OWN' },
        select: {
          id: true,
          targetUrl: true,
          status: true,
          followState: true,
          rel: true,
          placements: true,
          linkTypes: true,
          anchorText: true,
          surroundingText: true,
          lastVerifiedAt: true,
          source: { select: { sourceUrl: true, discovery: true } },
        },
        orderBy: { lastVerifiedAt: 'desc' },
        take: 500,
      }),
      this.prisma.backlinkDomainSnapshot.findFirst({
        where: { projectId, targetKind: 'OWN' },
        orderBy: { checkedAt: 'desc' },
        select: { topAnchors: true, topReferringDomains: true },
      }),
    ]);

    const providerDomains = new Set<string>();
    const highProviderSpamDomains: Array<{ domain: string; spamScore: number }> = [];
    if (snapshot && Array.isArray(snapshot.topReferringDomains)) {
      for (const item of snapshot.topReferringDomains as any[]) {
        if (item?.domain) {
          providerDomains.add(String(item.domain).toLowerCase().replace(/^www\./, ''));
          if (typeof item.spamScore === 'number' && item.spamScore > 30) {
            highProviderSpamDomains.push({ domain: String(item.domain), spamScore: item.spamScore });
          }
        }
      }
    }

    const sampledAnchors =
      snapshot && Array.isArray(snapshot.topAnchors)
        ? (snapshot.topAnchors as any[]).map((a) => ({
            anchor: String(a.anchor || ''),
            backlinks: Number(a.backlinks || 0),
            referringDomains: Number(a.referringDomains || 0),
          }))
        : [];

    const policyReport = evaluateGooglePolicies({
      brandTerms: [dna.businessName, bareDomain(dna.domain) || dna.domain].filter(Boolean),
      verifiedLinks: links.map((l) => ({
        sourceUrl: l.source.sourceUrl,
        referringDomain: referringDomain(l.source.sourceUrl),
        targetUrl: l.targetUrl,
        anchorText: l.anchorText,
        surroundingText: l.surroundingText,
        followState: l.followState,
        rel: l.rel,
        placements: l.placements,
        linkTypes: l.linkTypes,
        status: l.status,
      })),
      sampledAnchors,
      highProviderSpamDomains,
    });

    const scoredBacklinks = links.slice(0, 100).map((l) => {
      const refDom = referringDomain(l.source.sourceUrl);
      const score = scoreBacklink({
        sourceUrl: l.source.sourceUrl,
        referringDomain: refDom,
        targetUrl: l.targetUrl,
        status: l.status,
        followState: l.followState,
        rel: l.rel,
        placements: l.placements,
        anchorText: l.anchorText,
        surroundingText: l.surroundingText,
        lastVerifiedAt: l.lastVerifiedAt,
        destinationReady: null,
        businessKeywords: dna.keywordsForMatching,
        providerConfirmed: providerDomains.has(refDom),
      });
      return {
        id: l.id,
        sourceUrl: l.source.sourceUrl,
        referringDomain: refDom,
        targetUrl: l.targetUrl,
        anchorText: l.anchorText,
        status: l.status,
        followState: l.followState,
        score,
      };
    });

    const validQuality = scoredBacklinks
      .map((s) => s.score.qualityScore)
      .filter((v): v is number => typeof v === 'number');
    const avgQualityScore = validQuality.length
      ? Math.round(validQuality.reduce((a, b) => a + b, 0) / validQuality.length)
      : null;
    const avgConfidenceScore = scoredBacklinks.length
      ? Math.round(
          scoredBacklinks.reduce((a, b) => a + b.score.confidenceScore, 0) / scoredBacklinks.length,
        )
      : null;

    return {
      policyVersion: policyReport.policyVersion,
      scoringVersion: SCORING_VERSION,
      evaluatedAt: policyReport.evaluatedAt,
      policyFindings: policyReport.findings,
      rulesCatalog: policyReport.rulesCatalog,
      scoreDistribution: {
        totalScored: scoredBacklinks.length,
        highQuality: scoredBacklinks.filter((s) => s.score.qualityBand === 'HIGH').length,
        mediumQuality: scoredBacklinks.filter((s) => s.score.qualityBand === 'MEDIUM').length,
        lowQuality: scoredBacklinks.filter((s) => s.score.qualityBand === 'LOW').length,
        insufficientEvidence: scoredBacklinks.filter((s) => s.score.qualityBand === 'INSUFFICIENT_EVIDENCE').length,
        elevatedPolicyRisk: scoredBacklinks.filter((s) =>
          ['HIGH', 'CRITICAL'].includes(s.score.policyRiskLevel),
        ).length,
        avgQualityScore,
        avgConfidenceScore,
      },
      scoredBacklinks,
    };
  }

  /**
   * Engine 7 — Intelligent Multi-Source Backlink Opportunity Finder
   * Grounded in Business DNA + live backlinks + Competitor gaps + AI Visibility citations + GSC URL Inspections.
   */
  async getSmartOpportunities(projectId: string): Promise<{
    businessDna: BusinessDnaContext;
    generatedAt: string;
    totalOpportunities: number;
    opportunities: SmartBacklinkOpportunity[];
  }> {
    const [dna, pageAuth, lostLinks, compLinks, aiCitations, urlInspections] = await Promise.all([
      this.getBusinessDna(projectId),
      this.getPageLevelAuthority(projectId),
      this.prisma.backlink.findMany({
        where: { source: { projectId }, targetKind: 'OWN', status: 'LOST' },
        select: {
          id: true,
          targetUrl: true,
          anchorText: true,
          lostConfirmedAt: true,
          source: { select: { sourceUrl: true } },
        },
        orderBy: { lostConfirmedAt: 'desc' },
        take: 20,
      }),
      this.prisma.backlink.findMany({
        where: { source: { projectId }, targetKind: 'COMPETITOR', status: 'VERIFIED' },
        select: {
          id: true,
          targetHost: true,
          anchorText: true,
          source: { select: { sourceUrl: true } },
        },
        take: 100,
      }),
      this.prisma.aiVisibilityCitation.findMany({
        where: {
          brandMentioned: false,
          response: { scanRun: { scan: { projectId } } },
        },
        select: { url: true, domain: true, title: true },
        take: 80,
      }),
      this.prisma.urlIndexInspection.findMany({
        where: { projectId },
        select: { url: true, referringUrls: true },
        take: 50,
      }),
    ]);

    const opportunities: SmartBacklinkOpportunity[] = [];
    const seenIds = new Set<string>();
    const ownBare = bareDomain(dna.domain) || dna.domain;

    const pushOpp = (opp: SmartBacklinkOpportunity) => {
      if (seenIds.has(opp.id)) return;
      seenIds.add(opp.id);
      opportunities.push(opp);
    };

    // 1. Broken Destination Recovery (highest ROI — Fix Engine actionable)
    for (const page of pageAuth.pages.filter((p) => p.classification === 'BROKEN_LINK_MAGNET').slice(0, 10)) {
      pushOpp({
        id: `broken:${page.url}`,
        sourceDomain: ownBare || 'your-site',
        sourcePage: page.url,
        opportunityType: 'BROKEN_DESTINATION_RECOVERY',
        discoveryEvidence: [
          `${page.verifiedBacklinks} live-verified backlink(s) from ${page.referringDomains} referring domain(s) point to this URL.`,
          `Destination status: HTTP ${page.statusCode ?? 'unknown'}, indexability: ${page.indexability ?? 'unknown'}.`,
        ],
        businessRelevanceReason: `Reclaims existing external authority already pointing to ${dna.businessName} without outreach.`,
        recommendedTargetPage: page.url,
        fitScore: 96,
        policyRisk: 'LOW',
        confidence: 92,
        effort: 'LOW',
        recommendedNextAction: 'Repair destination page or create a relevant 301 redirect through Fix Engine.',
        verificationMethod: 'Re-crawl destination URL and confirm HTTP 200 + INDEXABLE.',
      });
    }

    // 2. Lost Backlink Recovery
    for (const lost of lostLinks.slice(0, 15)) {
      const refDom = referringDomain(lost.source.sourceUrl);
      pushOpp({
        id: `lost:${lost.id}`,
        sourceDomain: refDom,
        sourcePage: lost.source.sourceUrl,
        opportunityType: 'LOST_LINK_RECOVERY',
        discoveryEvidence: [
          `Previously verified link to ${lost.targetUrl} confirmed lost after 24h + 2 live checks.`,
          lost.anchorText ? `Previous anchor: "${lost.anchorText}"` : 'No previous anchor recorded.',
        ],
        businessRelevanceReason: `Publisher ${refDom} already referenced ${dna.businessName} once, indicating proven editorial relevance.`,
        recommendedTargetPage: lost.targetUrl,
        fitScore: 88,
        policyRisk: 'LOW',
        confidence: 88,
        effort: 'LOW',
        recommendedNextAction: 'Confirm target page is healthy, then draft an approval-reviewed recovery note in Outreach.',
        verificationMethod: 'Re-verify source URL via BacklinkFetcher after publisher update.',
      });
    }

    // 3. AI-Cited Third-Party Publications (Engine 13 synergy)
    const aiByDomain = new Map<string, { url: string; title: string | null; count: number }>();
    for (const cit of aiCitations) {
      const dom = bareDomain(cit.domain || cit.url) || cit.domain;
      if (!dom || dom === ownBare || dna.competitors.includes(dom)) continue;
      const cur = aiByDomain.get(dom) ?? { url: cit.url, title: cit.title, count: 0 };
      cur.count += 1;
      aiByDomain.set(dom, cur);
    }
    for (const [dom, info] of [...aiByDomain.entries()].sort((a, b) => b[1].count - a[1].count).slice(0, 12)) {
      const hay = `${dom} ${info.title || ''} ${info.url}`.toLowerCase();
      const matched = dna.keywordsForMatching.filter((k) => hay.includes(k));
      pushOpp({
        id: `ai-citation:${dom}`,
        sourceDomain: dom,
        sourcePage: info.url,
        opportunityType: 'AI_CITED_PUBLICATION',
        discoveryEvidence: [
          `Cited ${info.count} time(s) in AI Visibility responses for ${dna.businessName}'s buyer prompts without mentioning your brand.`,
          info.title ? `Cited page title: "${info.title}"` : 'Observed via live AI Visibility citation trace.',
        ],
        businessRelevanceReason:
          matched.length > 0
            ? `Directly overlaps ${dna.businessName}'s Business DNA (${matched.slice(0, 3).join(', ')}) and influences AI search answers.`
            : `Frequently cited by AI assistants for your category (${dna.industry || 'industry prompts'}).`,
        recommendedTargetPage: pageAuth.pages.find((p) => p.classification === 'HIGH_PRIORITY_UNDERLINKED')?.url ?? null,
        fitScore: Math.min(92, 74 + info.count * 4 + matched.length * 4),
        policyRisk: 'LOW',
        confidence: 80,
        effort: 'MEDIUM',
        recommendedNextAction: 'Inspect the cited page editorial criteria and prepare a factual inclusion or PR pitch.',
        verificationMethod: 'Live BacklinkFetcher verification + next AI Visibility scan citation check.',
      });
    }

    // 4. Competitor-Verified Referring Domains (Business DNA ranked)
    const compByDom = new Map<string, { sourceUrl: string; competitors: Set<string>; anchors: Set<string> }>();
    for (const cl of compLinks) {
      const dom = referringDomain(cl.source.sourceUrl);
      if (!dom || dom === ownBare) continue;
      const cur = compByDom.get(dom) ?? { sourceUrl: cl.source.sourceUrl, competitors: new Set(), anchors: new Set() };
      cur.competitors.add(cl.targetHost);
      if (cl.anchorText) cur.anchors.add(cl.anchorText);
      compByDom.set(dom, cur);
    }
    for (const [dom, info] of [...compByDom.entries()].sort((a, b) => b[1].competitors.size - a[1].competitors.size).slice(0, 15)) {
      const hay = `${dom} ${info.sourceUrl} ${[...info.anchors].join(' ')}`.toLowerCase();
      const matched = dna.keywordsForMatching.filter((k) => hay.includes(k));
      pushOpp({
        id: `comp-gap:${dom}`,
        sourceDomain: dom,
        sourcePage: info.sourceUrl,
        opportunityType: 'COMPETITOR_GAP',
        discoveryEvidence: [
          `Live-verified link to ${info.competitors.size} competitor(s): ${[...info.competitors].slice(0, 3).join(', ')}.`,
        ],
        businessRelevanceReason:
          matched.length > 0
            ? `Matches Business DNA signals (${matched.slice(0, 3).join(', ')}) and already covers competing ${dna.industry || 'market'} providers.`
            : `Covers competing providers in ${dna.geographicMarket || 'your target market'}.`,
        recommendedTargetPage: pageAuth.pages.find((p) => p.classification === 'HIGH_PRIORITY_UNDERLINKED')?.url ?? null,
        fitScore: Math.min(90, 62 + info.competitors.size * 10 + matched.length * 5),
        policyRisk: 'LOW',
        confidence: 85,
        effort: 'MEDIUM',
        recommendedNextAction: 'Run article gap analysis and verify destination page readiness before drafting outreach.',
        verificationMethod: 'Live BacklinkFetcher verification on source URL.',
      });
    }

    // 5. Google URL Inspection Referring URLs (free Google-observed seeds)
    for (const insp of urlInspections) {
      for (const refUrl of (insp.referringUrls || []).slice(0, 3)) {
        const refDom = referringDomain(refUrl);
        if (!refDom || refDom === ownBare) continue;
        pushOpp({
          id: `gsc-ref:${refDom}`,
          sourceDomain: refDom,
          sourcePage: refUrl,
          opportunityType: 'GSC_OBSERVED_REFERRER',
          discoveryEvidence: [
            `Google Search Console URL Inspection reported ${refUrl} as a referring URL for ${insp.url}.`,
          ],
          businessRelevanceReason: `Confirmed by Google's own index as an external referring URL pointing to ${dna.businessName}.`,
          recommendedTargetPage: insp.url,
          fitScore: 76,
          policyRisk: 'LOW',
          confidence: 90,
          effort: 'LOW',
          recommendedNextAction: 'Import into Source Checks and verify live link attributes and anchor text.',
          verificationMethod: 'Live BacklinkFetcher verification.',
        });
      }
    }

    opportunities.sort((a, b) => b.fitScore - a.fitScore || b.confidence - a.confidence);

    return {
      businessDna: dna,
      generatedAt: new Date().toISOString(),
      totalOpportunities: opportunities.length,
      opportunities: opportunities.slice(0, 50),
    };
  }
}
