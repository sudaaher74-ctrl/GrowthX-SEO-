import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { isBlockedOutcome } from '../crawler/page-outcome';
import { bareDomain } from '../search-intelligence/own-site';
import { BacklinkIntelligenceV2Service } from './backlink-intelligence-v2.service';
import {
  ALLOWED_TRANSITIONS,
  assertValidTransition,
  OpportunityLifecycleState,
} from './opportunity-lifecycle';

export interface ContentOpportunityProposal {
  id: string;
  topic: string;
  assetType: 'ORIGINAL_BENCHMARK' | 'BUYER_GUIDE' | 'COMPARISON_RESOURCE' | 'LOCAL_INDUSTRY_HUB';
  targetAudience: string;
  businessRelevance: string;
  evidenceOfDemand: string[];
  requiredResearch: string[];
  outline: string[];
  estimatedEffort: 'LOW' | 'MEDIUM' | 'HIGH';
  distributionStrategy: string;
}

export interface BacklinkProofOfImpactReport {
  generatedAt: string;
  windowDays: number;
  summary: {
    verifiedActiveBacklinks: number;
    referringDomains: number;
    recoveredBacklinks: number;
    trackedExecutionOpportunities: number;
    verifiedExecutionOutcomes: number;
  };
  directReferralAttribution: {
    available: boolean;
    note: string;
    totalReferralSessions: number;
    totalReferralKeyEvents: number | null;
    topReferrers: Array<{
      source: string;
      medium: string;
      sessions: number;
      users: number;
      engagementRate: number;
      keyEvents: number | null;
      matchedKnownBacklink: boolean;
    }>;
  };
  observedOrganicCorrelation: {
    available: boolean;
    note: string;
    gscClicks28d: number | null;
    gscImpressions28d: number | null;
  };
  recentVerifiedMilestones: Array<{
    id: string;
    eventType: string;
    summary: string;
    createdAt: string;
  }>;
}

@Injectable()
export class BacklinkExecutionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly v2: BacklinkIntelligenceV2Service,
  ) {}

  /**
   * Lists all tracked Opportunity-to-Outcome Execution Graph items with their audit timeline.
   */
  async listExecutionGraph(projectId: string) {
    const items = await this.prisma.backlinkExecutionOpportunity.findMany({
      where: { projectId },
      orderBy: [{ updatedAt: 'desc' }],
      take: 100,
      include: {
        events: {
          orderBy: { createdAt: 'asc' },
          take: 25,
        },
      },
    });

    const byState: Record<string, number> = {};
    for (const item of items) {
      byState[item.state] = (byState[item.state] ?? 0) + 1;
    }

    return {
      total: items.length,
      byState,
      items: items.map((item) => ({
        ...item,
        allowedNextStates: ALLOWED_TRANSITIONS[item.state as OpportunityLifecycleState] ?? [],
      })),
    };
  }

  /**
   * Tracks an opportunity into the 17-state Opportunity-to-Outcome Execution Graph,
   * automatically running Engine 8 (Backlink Readiness Gate) against the latest crawl.
   */
  async trackOpportunity(
    projectId: string,
    input: {
      fingerprint: string;
      sourceDomain: string;
      sourcePage?: string | null;
      targetPage?: string | null;
      opportunityType: string;
      fitScore?: number;
      policyRisk?: string;
      confidence?: number;
      effort?: string;
      businessRelevance: string;
      evidence?: string[];
      recommendedAction: string;
    },
    actorId?: string | null,
  ) {
    const fingerprint = (input.fingerprint || '').trim();
    if (!fingerprint) throw new BadRequestException('Opportunity fingerprint is required.');

    // Engine 8 — Pre-Outreach Destination Readiness Check against latest completed crawl
    let readinessState: 'READY' | 'NEEDS_FIX' | 'UNKNOWN' = 'UNKNOWN';
    let readinessReason = 'Destination URL has not been audited in a completed crawl yet.';

    if (input.targetPage) {
      const targetPage = await this.prisma.page.findFirst({
        where: {
          url: input.targetPage,
          crawlJob: { website: { projectId }, status: 'COMPLETED' },
        },
        orderBy: { crawlJob: { createdAt: 'desc' } },
        select: { statusCode: true, blockedSuspected: true, indexability: true, indexabilityReason: true },
      });
      if (targetPage) {
        const isWafBlocked = isBlockedOutcome(targetPage.statusCode, targetPage.blockedSuspected);
        const isBroken = !isWafBlocked && targetPage.statusCode >= 400;
        const isNotIndexable = !isWafBlocked && targetPage.indexability === 'NOT_INDEXABLE';
        if (isWafBlocked) {
          readinessState = 'UNKNOWN';
          readinessReason = `Destination returned HTTP ${targetPage.statusCode} (blocked or rate-limited by firewall) in latest crawl — verify live page before outreach.`;
        } else if (isBroken || isNotIndexable) {
          readinessState = 'NEEDS_FIX';
          readinessReason = isBroken
            ? `Destination returned HTTP ${targetPage.statusCode} in latest crawl — fix or redirect before outreach.`
            : `Destination is NOT_INDEXABLE (${targetPage.indexabilityReason || 'noindex/canonical'}) — review before outreach.`;
        } else {
          readinessState = 'READY';
          readinessReason = `Destination returned HTTP ${targetPage.statusCode} and is ${targetPage.indexability}.`;
        }
      }
    }

    const policyRisk = (input.policyRisk || 'LOW').toUpperCase();
    const initialState: OpportunityLifecycleState =
      policyRisk === 'HIGH' || policyRisk === 'CRITICAL'
        ? 'BLOCKED_BY_POLICY'
        : readinessState === 'NEEDS_FIX' || input.opportunityType === 'BROKEN_DESTINATION_RECOVERY'
          ? 'NEEDS_PAGE_IMPROVEMENT'
          : 'READY_FOR_REVIEW';

    const existing = await this.prisma.backlinkExecutionOpportunity.findUnique({
      where: { projectId_fingerprint: { projectId, fingerprint } },
      include: { events: { orderBy: { createdAt: 'asc' } } },
    });
    if (existing) {
      return {
        ...existing,
        allowedNextStates: ALLOWED_TRANSITIONS[existing.state as OpportunityLifecycleState] ?? [],
      };
    }

    const created = await this.prisma.backlinkExecutionOpportunity.create({
      data: {
        projectId,
        fingerprint,
        sourceDomain: input.sourceDomain,
        sourcePage: input.sourcePage ?? null,
        targetPage: input.targetPage ?? null,
        opportunityType: input.opportunityType,
        state: initialState,
        fitScore: Math.round(input.fitScore ?? 50),
        policyRisk,
        confidence: Math.round(input.confidence ?? 60),
        effort: (input.effort || 'MEDIUM').toUpperCase(),
        businessRelevance: input.businessRelevance,
        evidence: (input.evidence ?? []) as any,
        recommendedAction: input.recommendedAction,
        readinessState,
        readinessReason,
        events: {
          create: [
            {
              fromState: null,
              toState: 'DISCOVERED',
              actorType: actorId ? 'USER' : 'SYSTEM',
              actorId: actorId ?? null,
              reason: 'Opportunity entered the Opportunity-to-Outcome Execution Graph.',
              metadata: { opportunityType: input.opportunityType },
            },
            {
              fromState: 'DISCOVERED',
              toState: initialState,
              actorType: 'SYSTEM',
              actorId: null,
              reason:
                initialState === 'BLOCKED_BY_POLICY'
                  ? 'Blocked automatically by Google Policy risk gate; requires human review.'
                  : initialState === 'NEEDS_PAGE_IMPROVEMENT'
                    ? `Pre-outreach readiness gate: ${readinessReason}`
                    : 'Passed initial policy & readiness screening; ready for human approval.',
              metadata: { readinessState, policyRisk },
            },
          ],
        },
      },
      include: { events: { orderBy: { createdAt: 'asc' } } },
    });

    return {
      ...created,
      allowedNextStates: ALLOWED_TRANSITIONS[created.state as OpportunityLifecycleState] ?? [],
    };
  }

  /**
   * Advances an opportunity through the 17-state lifecycle with strict transition
   * & mandatory human-approval validation, recording an immutable audit event.
   */
  async transitionOpportunity(
    projectId: string,
    opportunityId: string,
    toState: string,
    actorId: string | null,
    reason?: string,
  ) {
    const opp = await this.prisma.backlinkExecutionOpportunity.findFirst({
      where: { id: opportunityId, projectId },
    });
    if (!opp) throw new NotFoundException('Backlink execution opportunity not found.');

    const actorType = actorId ? 'USER' : 'SYSTEM';
    const { from, to } = assertValidTransition(opp.state, toState, actorType);

    const updated = await this.prisma.backlinkExecutionOpportunity.update({
      where: { id: opp.id },
      data: {
        state: to,
        ...(to === 'APPROVED' ? { approvedByUserId: actorId, approvedAt: new Date() } : {}),
        events: {
          create: {
            fromState: from,
            toState: to,
            actorType,
            actorId: actorId ?? null,
            reason: (reason || '').trim() || `Transitioned from ${from} to ${to}.`,
          },
        },
      },
      include: { events: { orderBy: { createdAt: 'asc' } } },
    });

    if (to === 'BACKLINK_VERIFIED') {
      await this.prisma.fixImpactLedgerEvent
        .create({
          data: {
            projectId,
            eventType: 'BACKLINK_VERIFIED',
            title: `Verified backlink from ${opp.sourceDomain}`,
            description: `Verified backlink outcome from ${opp.sourceDomain} (${opp.opportunityType}).`,
            actor: actorId || 'SYSTEM',
            affectedUrl: opp.targetPage,
            evidenceData: { opportunityId: opp.id, sourceDomain: opp.sourceDomain, targetPage: opp.targetPage } as any,
          },
        })
        .catch(() => undefined);
    }

    return {
      ...updated,
      allowedNextStates: ALLOWED_TRANSITIONS[updated.state as OpportunityLifecycleState] ?? [],
    };
  }

  /**
   * Engine 8 & 12 — Creates a linked Fix Engine task (`GrowthOpportunity`) for
   * a destination page that needs technical remediation before outreach or recovery.
   */
  async createFixEngineTask(projectId: string, opportunityId: string, actorId?: string | null) {
    const [opp, project] = await Promise.all([
      this.prisma.backlinkExecutionOpportunity.findFirst({
        where: { id: opportunityId, projectId },
      }),
      this.prisma.project.findUnique({
        where: { id: projectId },
        select: { organizationId: true },
      }),
    ]);
    if (!opp) throw new NotFoundException('Backlink execution opportunity not found.');
    if (!project) throw new NotFoundException('Project not found.');

    const fingerprint = `backlink-readiness::${opp.id}`;
    const fixTask = await this.prisma.growthOpportunity.upsert({
      where: { projectId_fingerprint: { projectId, fingerprint } },
      update: {
        status: 'OPEN',
        title: `Repair destination page for backlink opportunity (${opp.sourceDomain})`,
        summary: `${opp.readinessReason || opp.recommendedAction} Target URL: ${opp.targetPage || 'unresolved'}.`,
      },
      create: {
        projectId,
        organizationId: project.organizationId,
        fingerprint,
        source: 'BACKLINKS',
        category: 'SEO',
        title: `Repair destination page for backlink opportunity (${opp.sourceDomain})`,
        summary: `${opp.readinessReason || opp.recommendedAction} Target URL: ${opp.targetPage || 'unresolved'}.`,
        recommendedAction: opp.recommendedAction,
        evidence: [
          { label: 'Referring Domain', value: opp.sourceDomain, source: 'Backlink Execution Graph' },
          { label: 'Target Page', value: opp.targetPage || 'Unresolved', source: 'Backlink Readiness Gate' },
          { label: 'Readiness', value: opp.readinessReason || opp.readinessState, source: 'Website Audit' },
        ] as any,
        potential: 'HIGH',
        effort: opp.effort === 'LOW' ? 'LOW' : 'MEDIUM',
        confidence: opp.confidence,
        impact: opp.fitScore,
        priority: opp.fitScore,
        fixClass: 'APPROVAL',
        affectedPages: opp.targetPage ? [opp.targetPage] : [],
        affectedCount: 1,
        detailType: 'BACKLINK_READINESS',
        detailRef: opp.id,
      },
    });

    const updated = await this.prisma.backlinkExecutionOpportunity.update({
      where: { id: opp.id },
      data: {
        fixOpportunityId: fixTask.id,
        events: {
          create: {
            fromState: opp.state,
            toState: opp.state,
            actorType: actorId ? 'USER' : 'SYSTEM',
            actorId: actorId ?? null,
            reason: `Linked Fix Engine remediation task (${fixTask.id}) for pre-outreach destination repair.`,
            metadata: { fixOpportunityId: fixTask.id },
          },
        },
      },
      include: { events: { orderBy: { createdAt: 'asc' } } },
    });

    return {
      opportunity: {
        ...updated,
        allowedNextStates: ALLOWED_TRANSITIONS[updated.state as OpportunityLifecycleState] ?? [],
      },
      fixOpportunityId: fixTask.id,
    };
  }

  /**
   * Engine 9 — Link-Worthy Content Intelligence
   * Proposes grounded, non-fabricated linkable content assets from Business DNA + Page Authority + Competitor gaps.
   */
  async getContentOpportunities(projectId: string): Promise<{
    generatedAt: string;
    proposals: ContentOpportunityProposal[];
  }> {
    const [dna, pageAuth] = await Promise.all([
      this.v2.getBusinessDna(projectId),
      this.v2.getPageLevelAuthority(projectId),
    ]);

    const industry = dna.industry || 'your industry';
    const geo = dna.geographicMarket || 'your target market';
    const primaryOffering = dna.offerings[0] || dna.businessName;
    const underlinkedCount = pageAuth.summary.highPriorityUnderlinked;
    const proposals: ContentOpportunityProposal[] = [];

    proposals.push({
      id: `content:benchmark:${projectId}`,
      topic: `${geo} ${industry} Consumer & Quality Benchmark Guide`,
      assetType: 'ORIGINAL_BENCHMARK',
      targetAudience: dna.targetAudience || `${industry} buyers and local journalists in ${geo}`,
      businessRelevance: `Positions ${dna.businessName} as a primary citable source for ${primaryOffering} without fabricating statistics.`,
      evidenceOfDemand: [
        `${underlinkedCount} high-priority page(s) currently have fewer than 3 referring domains.`,
        `Tracked ${dna.competitors.length} competitor(s) competing for editorial citations in ${geo}.`,
      ],
      requiredResearch: [
        'Compile verifiable internal operational metrics (delivery coverage, quality tests, sourcing standards) approved by the business owner.',
        'Include transparent methodology and publish date so journalists can cite it accurately.',
      ],
      outline: [
        `Executive summary of ${industry} quality standards in ${geo}`,
        'Verified checklist for evaluating providers (transparent criteria)',
        'First-party operational data & sourcing proof',
        'Downloadable reference table for local media and community editors',
      ],
      estimatedEffort: 'HIGH',
      distributionStrategy: 'Share with local publications, nutrition/industry blogs, and trade associations identified in Smart Opportunities.',
    });

    proposals.push({
      id: `content:buyer-guide:${projectId}`,
      topic: `Complete Practical Guide to Choosing ${primaryOffering}`,
      assetType: 'BUYER_GUIDE',
      targetAudience: dna.targetAudience || `Prospective customers researching ${primaryOffering}`,
      businessRelevance: `Builds an educational hub that earns natural citations and passes internal link equity to ${dna.businessName}'s commercial pages.`,
      evidenceOfDemand: [
        `Business DNA core offerings: ${dna.offerings.slice(0, 4).join(', ') || primaryOffering}.`,
        'Educational guides attract editorial references more reliably than direct product/checkout pages.',
      ],
      requiredResearch: [
        'Document real customer questions from support/sales teams.',
        'Reference official regulatory or industry standards with outbound citations.',
      ],
      outline: [
        `Key quality factors when comparing ${primaryOffering}`,
        'Common myths vs. verifiable facts',
        'Storage, usage, or implementation best practices',
        'FAQ section structured with clean semantic HTML',
      ],
      estimatedEffort: 'MEDIUM',
      distributionStrategy: 'Pitch as a supporting reference to resource pages and AI-cited publications covering this topic.',
    });

    if (dna.geographicMarket) {
      proposals.push({
        id: `content:local-hub:${projectId}`,
        topic: `${dna.geographicMarket} Local ${industry} Resource Directory & FAQ`,
        assetType: 'LOCAL_INDUSTRY_HUB',
        targetAudience: `Residents, community groups, and local partners in ${dna.geographicMarket}`,
        businessRelevance: `Aligns directly with ${dna.businessName}'s local service footprint in ${dna.geographicMarket}.`,
        evidenceOfDemand: [
          `Verified geographic market in Business DNA: ${dna.geographicMarket}.`,
          'Local community portals and neighborhood guides routinely link to practical regional resources.',
        ],
        requiredResearch: [
          `Verify local service areas, delivery/operating norms, and regional community organizations in ${dna.geographicMarket}.`,
        ],
        outline: [
          `Overview of ${industry} availability across ${dna.geographicMarket}`,
          'Neighborhood-level guide & practical tips',
          'Verified local associations, standards bodies, and community links',
        ],
        estimatedEffort: 'MEDIUM',
        distributionStrategy: `Share with local chambers of commerce, neighborhood blogs, and regional business directories in ${dna.geographicMarket}.`,
      });
    }

    return {
      generatedAt: new Date().toISOString(),
      proposals,
    };
  }

  /**
   * Engine 14 — Backlink Proof of Impact
   * Joins verified backlinks + Execution Graph outcomes + GA4 referral traffic/conversions
   * + GSC 28d organic totals + FixImpactLedgerEvent, strictly separating direct referral
   * attribution from observed organic search correlation.
   */
  async getProofOfImpact(projectId: string): Promise<BacklinkProofOfImpactReport> {
    const since = new Date(Date.now() - 28 * 86_400_000);

    const [verifiedLinks, recoveredCount, execOpps, ga4Snapshot, gscAgg, ledgerEvents] = await Promise.all([
      this.prisma.backlink.findMany({
        where: { source: { projectId }, targetKind: 'OWN', status: 'VERIFIED' },
        select: { source: { select: { sourceUrl: true } } },
        take: 5000,
      }),
      this.prisma.backlinkChange.count({
        where: { backlink: { source: { projectId }, targetKind: 'OWN' }, kind: 'RECOVERED' },
      }),
      this.prisma.backlinkExecutionOpportunity.findMany({
        where: { projectId },
        select: { state: true },
      }),
      this.prisma.ga4ReportSnapshot.findFirst({
        where: { projectId, range: '28d' },
        select: { data: true },
      }),
      this.prisma.gscDailyMetric.aggregate({
        where: { projectId, grain: 'TOTAL', date: { gte: since } },
        _sum: { clicks: true, impressions: true },
      }),
      this.prisma.fixImpactLedgerEvent.findMany({
        where: {
          projectId,
          eventType: { in: ['BACKLINK_RECOVERED', 'BACKLINK_VERIFIED'] },
        },
        orderBy: { createdAt: 'desc' },
        take: 15,
        select: { id: true, eventType: true, title: true, description: true, createdAt: true },
      }),
    ]);

    const knownDomains = new Set<string>();
    for (const l of verifiedLinks) {
      const d = bareDomain(l.source.sourceUrl);
      if (d) knownDomains.add(d);
    }

    // Parse GA4 referral sources directly from cached 28d Ga4ReportSnapshot
    const ga4Data = (ga4Snapshot?.data as any) ?? null;
    const rawSources: any[] = Array.isArray(ga4Data?.sources) ? ga4Data.sources : [];
    const referralSources = rawSources
      .filter((s) => String(s?.medium || '').toLowerCase() === 'referral')
      .map((s) => {
        const src = String(s.source || '').toLowerCase().replace(/^www\./, '');
        return {
          source: src,
          medium: String(s.medium || 'referral'),
          sessions: Number(s.sessions || 0),
          users: Number(s.users || 0),
          engagementRate: Number(s.engagementRate || 0),
          keyEvents: typeof s.keyEvents === 'number' ? s.keyEvents : null,
          matchedKnownBacklink: knownDomains.has(src),
        };
      })
      .sort((a, b) => b.sessions - a.sessions);

    const totalReferralSessions = referralSources.reduce((acc, r) => acc + r.sessions, 0);
    const hasKeyEvents = referralSources.some((r) => r.keyEvents !== null);
    const totalReferralKeyEvents = hasKeyEvents
      ? referralSources.reduce((acc, r) => acc + (r.keyEvents ?? 0), 0)
      : null;

    const gscClicks = gscAgg._sum.clicks;
    const gscImpressions = gscAgg._sum.impressions;

    return {
      generatedAt: new Date().toISOString(),
      windowDays: 28,
      summary: {
        verifiedActiveBacklinks: verifiedLinks.length,
        referringDomains: knownDomains.size,
        recoveredBacklinks: recoveredCount,
        trackedExecutionOpportunities: execOpps.length,
        verifiedExecutionOutcomes: execOpps.filter((o) =>
          ['BACKLINK_VERIFIED', 'MONITORING', 'IMPACT_MEASURED'].includes(o.state),
        ).length,
      },
      directReferralAttribution: {
        available: Boolean(ga4Snapshot),
        note: ga4Snapshot
          ? 'Direct referral visits and key events attributed by GA4 (last 28 days).'
          : 'Connect Google Analytics 4 to measure direct referral sessions and conversions.',
        totalReferralSessions,
        totalReferralKeyEvents,
        topReferrers: referralSources.slice(0, 20),
      },
      observedOrganicCorrelation: {
        available: gscImpressions !== null,
        note:
          gscImpressions !== null
            ? 'Observed Search Console organic totals (last 28 days). Correlation only — organic shifts also reflect content, technical fixes, seasonality, and search updates.'
            : 'Connect Google Search Console to track organic search performance trends.',
        gscClicks28d: gscClicks,
        gscImpressions28d: gscImpressions,
      },
      recentVerifiedMilestones: ledgerEvents.map((e) => ({
        id: e.id,
        eventType: e.eventType,
        summary: e.description || e.title,
        createdAt: e.createdAt.toISOString(),
      })),
    };
  }
}
