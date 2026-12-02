import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { bareDomain } from '../search-intelligence/own-site';
import { referringDomain } from './backlink-analytics.helpers';
import { BacklinkBudgetService } from './backlink-budget.service';
import { DataForSeoBacklinksService } from './dataforseo-backlinks.service';
import { BacklinkIntelligenceV2Service } from './backlink-intelligence-v2.service';
import { BacklinkExecutionService } from './backlink-execution.service';

export interface RelationshipNode {
  id: string;
  label: string;
  type: 'BUSINESS' | 'COMPETITOR' | 'REFERRING_DOMAIN' | 'AI_CITED_PUBLICATION' | 'TARGET_PAGE';
  verified: boolean;
  metadata?: Record<string, any>;
}

export interface RelationshipEdge {
  id: string;
  sourceId: string;
  targetId: string;
  relation: 'VERIFIED_BACKLINK' | 'LOST_BACKLINK' | 'COMPETES_WITH' | 'LINKS_TO_COMPETITOR' | 'AI_CITES_CATEGORY';
  verified: boolean;
  evidence: string;
}

export interface NextBestActionDecision {
  id: string;
  priority: number;
  title: string;
  whatHappened: string;
  whyItMatters: string;
  supportingEvidence: string[];
  recommendedAction: string;
  expectedBenefit: string;
  effort: 'LOW' | 'MEDIUM' | 'HIGH';
  policyRisk: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  confidence: number;
  requiresApproval: boolean;
  verificationCriteria: string;
  feedbackStatus: 'PENDING' | 'ACCEPTED' | 'REJECTED' | 'COMPLETED';
  feedbackNote?: string | null;
}

@Injectable()
export class BacklinkAdvancedService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly v2: BacklinkIntelligenceV2Service,
    private readonly execution: BacklinkExecutionService,
    private readonly budget: BacklinkBudgetService,
    private readonly dataforseo: DataForSeoBacklinksService,
  ) {}

  /**
   * Engine 10 — PostgreSQL-backed Business Relationship Graph
   * Connects Business <-> Competitors <-> Referring Domains <-> AI-Cited Publications <-> Target Pages,
   * distinguishing VERIFIED relationships from INFERRED opportunities.
   */
  async getRelationshipGraph(projectId: string): Promise<{
    generatedAt: string;
    summary: {
      totalNodes: number;
      totalEdges: number;
      verifiedEdges: number;
      inferredEdges: number;
    };
    nodes: RelationshipNode[];
    edges: RelationshipEdge[];
  }> {
    const [dna, links, aiCitations] = await Promise.all([
      this.v2.getBusinessDna(projectId),
      this.prisma.backlink.findMany({
        where: { source: { projectId }, status: { in: ['VERIFIED', 'LOST'] } },
        select: {
          id: true,
          targetKind: true,
          targetHost: true,
          targetUrl: true,
          status: true,
          source: { select: { sourceUrl: true } },
        },
        take: 250,
      }),
      this.prisma.aiVisibilityCitation.findMany({
        where: {
          brandMentioned: false,
          response: { scanRun: { scan: { projectId } } },
        },
        select: { domain: true, url: true, title: true },
        take: 40,
      }),
    ]);

    const nodes = new Map<string, RelationshipNode>();
    const edges = new Map<string, RelationshipEdge>();

    const businessId = `business:${bareDomain(dna.domain) || projectId}`;
    nodes.set(businessId, {
      id: businessId,
      label: dna.businessName,
      type: 'BUSINESS',
      verified: true,
      metadata: { domain: dna.domain, industry: dna.industry, market: dna.geographicMarket },
    });

    for (const comp of dna.competitors.slice(0, 10)) {
      const compId = `competitor:${comp}`;
      nodes.set(compId, { id: compId, label: comp, type: 'COMPETITOR', verified: true });
      edges.set(`${businessId}->${compId}`, {
        id: `${businessId}->${compId}`,
        sourceId: businessId,
        targetId: compId,
        relation: 'COMPETES_WITH',
        verified: true,
        evidence: 'Tracked project competitor domain',
      });
    }

    for (const link of links) {
      const refDom = referringDomain(link.source.sourceUrl);
      if (!refDom) continue;
      const refId = `referrer:${refDom}`;
      if (!nodes.has(refId)) {
        nodes.set(refId, {
          id: refId,
          label: refDom,
          type: 'REFERRING_DOMAIN',
          verified: link.status === 'VERIFIED',
        });
      }

      if (link.targetKind === 'OWN') {
        const edgeId = `${refId}->${businessId}:${link.status}`;
        edges.set(edgeId, {
          id: edgeId,
          sourceId: refId,
          targetId: businessId,
          relation: link.status === 'VERIFIED' ? 'VERIFIED_BACKLINK' : 'LOST_BACKLINK',
          verified: true,
          evidence: `${link.status} live link on ${link.source.sourceUrl}`,
        });
      } else if (link.targetKind === 'COMPETITOR') {
        const compDom = bareDomain(link.targetHost) || link.targetHost;
        const compId = `competitor:${compDom}`;
        if (!nodes.has(compId)) {
          nodes.set(compId, { id: compId, label: compDom, type: 'COMPETITOR', verified: true });
        }
        const edgeId = `${refId}->${compId}:COMP`;
        edges.set(edgeId, {
          id: edgeId,
          sourceId: refId,
          targetId: compId,
          relation: 'LINKS_TO_COMPETITOR',
          verified: true,
          evidence: `Observed competitor backlink on ${link.source.sourceUrl}`,
        });
      }
    }

    const ownBare = bareDomain(dna.domain) || dna.domain;
    for (const cit of aiCitations) {
      const dom = bareDomain(cit.domain || cit.url) || cit.domain;
      if (!dom || dom === ownBare || dna.competitors.includes(dom)) continue;
      const aiId = `ai-pub:${dom}`;
      if (!nodes.has(aiId)) {
        nodes.set(aiId, {
          id: aiId,
          label: dom,
          type: 'AI_CITED_PUBLICATION',
          verified: false,
          metadata: { sampleUrl: cit.url, title: cit.title },
        });
      }
      const edgeId = `${aiId}->${businessId}:AI`;
      edges.set(edgeId, {
        id: edgeId,
        sourceId: aiId,
        targetId: businessId,
        relation: 'AI_CITES_CATEGORY',
        verified: false,
        evidence: `Inferred opportunity: cited by AI assistants for category prompts without mentioning ${dna.businessName}`,
      });
    }

    const nodeList = [...nodes.values()];
    const edgeList = [...edges.values()];

    return {
      generatedAt: new Date().toISOString(),
      summary: {
        totalNodes: nodeList.length,
        totalEdges: edgeList.length,
        verifiedEdges: edgeList.filter((e) => e.verified).length,
        inferredEdges: edgeList.filter((e) => !e.verified).length,
      },
      nodes: nodeList,
      edges: edgeList,
    };
  }

  /**
   * Engine 16 — AI Backlink Decision & Next Best Action
   * Connects Page Authority, Google Policy, Execution Graph, and Smart Opportunities
   * into one plain-English prioritized decision queue with feedback persistence.
   */
  async getNextBestActions(projectId: string): Promise<{
    generatedAt: string;
    decisions: NextBestActionDecision[];
  }> {
    const [pageAuth, policy, opps, execGraph, feedbacks] = await Promise.all([
      this.v2.getPageLevelAuthority(projectId),
      this.v2.getPolicyAndScores(projectId),
      this.v2.getSmartOpportunities(projectId),
      this.execution.listExecutionGraph(projectId),
      this.prisma.backlinkDecisionFeedback.findMany({ where: { projectId } }),
    ]);

    const fbMap = new Map<string, { status: string; note: string | null }>();
    for (const fb of feedbacks) {
      fbMap.set(fb.decisionId, { status: fb.status, note: fb.note });
    }

    const decisions: NextBestActionDecision[] = [];
    const withFeedback = (
      base: Omit<NextBestActionDecision, 'feedbackStatus' | 'feedbackNote'>,
    ): NextBestActionDecision => {
      const fb = fbMap.get(base.id);
      return {
        ...base,
        feedbackStatus: (fb?.status as NextBestActionDecision['feedbackStatus']) || 'PENDING',
        feedbackNote: fb?.note ?? null,
      };
    };

    // 1. Broken Link Magnets (reclaim existing authority immediately)
    for (const broken of pageAuth.pages.filter((p) => p.classification === 'BROKEN_LINK_MAGNET').slice(0, 3)) {
      decisions.push(
        withFeedback({
          id: `nba:broken:${broken.url}`,
          priority: 98,
          title: `Reclaim ${broken.verifiedBacklinks} live backlink(s) pointing to a broken/non-indexable page`,
          whatHappened: `${broken.url} receives ${broken.verifiedBacklinks} verified backlink(s) from ${broken.referringDomains} domain(s), but returns HTTP ${broken.statusCode ?? 'unknown'} (${broken.indexability ?? 'UNKNOWN'}).`,
          whyItMatters: 'You already earned these external links, but technical/indexability issues stop visitors and search engines from using them.',
          supportingEvidence: [
            `Verified backlinks: ${broken.verifiedBacklinks} (${broken.referringDomains} domains)`,
            `Latest crawl status: HTTP ${broken.statusCode ?? '—'} · ${broken.indexability ?? 'UNKNOWN'}`,
          ],
          recommendedAction: broken.recommendedAction,
          expectedBenefit: 'Immediate authority and referral recovery without external outreach.',
          effort: 'LOW',
          policyRisk: 'LOW',
          confidence: 94,
          requiresApproval: true,
          verificationCriteria: 'Re-crawl target URL and confirm HTTP 200 + INDEXABLE.',
        }),
      );
    }

    // 2. Direct Google Policy signals
    for (const pf of policy.policyFindings.filter((f) => f.classification === 'DIRECT_VIOLATION_SIGNAL').slice(0, 2)) {
      decisions.push(
        withFeedback({
          id: `nba:policy:${pf.ruleId}`,
          priority: 92,
          title: `Review Google Policy signal: ${pf.title}`,
          whatHappened: pf.observableEvidence[0] || pf.title,
          whyItMatters: pf.potentialConsequences,
          supportingEvidence: [...pf.observableEvidence, `Policy ref: ${pf.officialDocUrl}`],
          recommendedAction: pf.recommendedAction,
          expectedBenefit: 'Reduces link-spam policy risk while preserving legitimate editorial links.',
          effort: 'LOW',
          policyRisk: pf.riskSeverity,
          confidence: pf.confidence,
          requiresApproval: true,
          verificationCriteria: 'Re-verify referring page and confirm rel="sponsored" or rel="nofollow" where required.',
        }),
      );
    }

    // 3. Execution Graph items awaiting human approval
    const awaitingApproval = execGraph.items.filter((i) => i.state === 'READY_FOR_REVIEW');
    if (awaitingApproval.length > 0) {
      decisions.push(
        withFeedback({
          id: `nba:approvals:${projectId}`,
          priority: 86,
          title: `Review and approve ${awaitingApproval.length} qualified backlink opportunity(ies)`,
          whatHappened: `${awaitingApproval.length} opportunity(ies) passed policy and readiness screening and are waiting for your approval before outreach.`,
          whyItMatters: 'Reigel never sends outreach automatically; approving qualified opportunities unlocks verified execution.',
          supportingEvidence: awaitingApproval.slice(0, 3).map((i) => `${i.sourceDomain} (${i.opportunityType}, fit ${i.fitScore}/100)`),
          recommendedAction: 'Open the Execution Graph sub-tab and approve or reject each READY_FOR_REVIEW opportunity.',
          expectedBenefit: 'Moves vetted, relevant opportunities into controlled execution.',
          effort: 'LOW',
          policyRisk: 'LOW',
          confidence: 90,
          requiresApproval: true,
          verificationCriteria: 'Opportunities transition to APPROVED with recorded user audit event.',
        }),
      );
    }

    // 4. Top Smart Opportunities (Lost Link / AI-Cited / Competitor Gap)
    for (const opp of opps.opportunities.filter((o) => o.opportunityType !== 'BROKEN_DESTINATION_RECOVERY').slice(0, 4)) {
      decisions.push(
        withFeedback({
          id: `nba:opp:${opp.id}`,
          priority: Math.min(84, opp.fitScore),
          title: `Pursue ${opp.opportunityType.replace(/_/g, ' ').toLowerCase()} on ${opp.sourceDomain}`,
          whatHappened: opp.discoveryEvidence[0] || `Identified opportunity on ${opp.sourceDomain}.`,
          whyItMatters: opp.businessRelevanceReason,
          supportingEvidence: opp.discoveryEvidence,
          recommendedAction: opp.recommendedNextAction,
          expectedBenefit: 'Builds business-relevant editorial authority and referral discovery.',
          effort: opp.effort,
          policyRisk: opp.policyRisk,
          confidence: opp.confidence,
          requiresApproval: true,
          verificationCriteria: opp.verificationMethod,
        }),
      );
    }

    decisions.sort((a, b) => b.priority - a.priority);
    return {
      generatedAt: new Date().toISOString(),
      decisions,
    };
  }

  async recordDecisionFeedback(
    projectId: string,
    decisionId: string,
    status: string,
    note?: string,
    actorId?: string | null,
  ) {
    const cleanStatus = (status || '').toUpperCase();
    if (!['ACCEPTED', 'REJECTED', 'COMPLETED'].includes(cleanStatus)) {
      throw new BadRequestException('Feedback status must be ACCEPTED, REJECTED, or COMPLETED.');
    }
    return this.prisma.backlinkDecisionFeedback.upsert({
      where: { projectId_decisionId: { projectId, decisionId } },
      update: { status: cleanStatus, note: note ?? null, actorId: actorId ?? null },
      create: { projectId, decisionId, status: cleanStatus, note: note ?? null, actorId: actorId ?? null },
    });
  }

  /**
   * Engine 15 — Backlink Growth Autopilot Settings
   * External outreach & website code changes ALWAYS remain approval-controlled.
   */
  async getAutopilotSettings(projectId: string) {
    const existing = await this.prisma.backlinkAutopilotSettings.findUnique({
      where: { projectId },
    });
    const budgetSummary = await this.budget.getUsageSummary(projectId);
    return {
      projectId,
      dailyVerificationEnabled: existing?.dailyVerificationEnabled ?? true,
      weeklyCompetitorRefreshEnabled: existing?.weeklyCompetitorRefreshEnabled ?? true,
      tenDayRecommendationRefreshEnabled: existing?.tenDayRecommendationRefreshEnabled ?? true,
      monthlyImpactReportEnabled: existing?.monthlyImpactReportEnabled ?? true,
      maxDailyVerifications: existing?.maxDailyVerifications ?? 25,
      monthlyBudgetCapUsd: existing?.monthlyBudgetCapUsd ?? budgetSummary.monthlyBudgetUsd,
      // Hard safety invariants — never disabled
      requireHumanApprovalForOutreach: true,
      requireHumanApprovalForCodeChanges: true,
      updatedAt: existing?.updatedAt?.toISOString() ?? null,
    };
  }

  async updateAutopilotSettings(
    projectId: string,
    input: {
      dailyVerificationEnabled?: boolean;
      weeklyCompetitorRefreshEnabled?: boolean;
      tenDayRecommendationRefreshEnabled?: boolean;
      monthlyImpactReportEnabled?: boolean;
      maxDailyVerifications?: number;
      monthlyBudgetCapUsd?: number | null;
    },
  ) {
    const maxDaily =
      typeof input.maxDailyVerifications === 'number' && Number.isFinite(input.maxDailyVerifications)
        ? Math.min(Math.max(1, Math.floor(input.maxDailyVerifications)), 200)
        : undefined;
    const budgetCap =
      input.monthlyBudgetCapUsd === null
        ? null
        : typeof input.monthlyBudgetCapUsd === 'number' && Number.isFinite(input.monthlyBudgetCapUsd) && input.monthlyBudgetCapUsd > 0
          ? Number(input.monthlyBudgetCapUsd.toFixed(2))
          : undefined;

    await this.prisma.backlinkAutopilotSettings.upsert({
      where: { projectId },
      update: {
        ...(typeof input.dailyVerificationEnabled === 'boolean' ? { dailyVerificationEnabled: input.dailyVerificationEnabled } : {}),
        ...(typeof input.weeklyCompetitorRefreshEnabled === 'boolean' ? { weeklyCompetitorRefreshEnabled: input.weeklyCompetitorRefreshEnabled } : {}),
        ...(typeof input.tenDayRecommendationRefreshEnabled === 'boolean' ? { tenDayRecommendationRefreshEnabled: input.tenDayRecommendationRefreshEnabled } : {}),
        ...(typeof input.monthlyImpactReportEnabled === 'boolean' ? { monthlyImpactReportEnabled: input.monthlyImpactReportEnabled } : {}),
        ...(maxDaily !== undefined ? { maxDailyVerifications: maxDaily } : {}),
        ...(budgetCap !== undefined ? { monthlyBudgetCapUsd: budgetCap } : {}),
      },
      create: {
        projectId,
        dailyVerificationEnabled: input.dailyVerificationEnabled ?? true,
        weeklyCompetitorRefreshEnabled: input.weeklyCompetitorRefreshEnabled ?? true,
        tenDayRecommendationRefreshEnabled: input.tenDayRecommendationRefreshEnabled ?? true,
        monthlyImpactReportEnabled: input.monthlyImpactReportEnabled ?? true,
        maxDailyVerifications: maxDaily ?? 25,
        monthlyBudgetCapUsd: budgetCap ?? null,
      },
    });

    return this.getAutopilotSettings(projectId);
  }

  /**
   * Internal Cost Optimization Dashboard (Master Spec Section 25)
   */
  async getCostDashboard(projectId: string) {
    const usage = await this.budget.getUsageSummary(projectId);
    let providerBalance: { balanceUsd: number | null; totalDepositedUsd: number | null; totalSpentUsd: number | null } | null = null;
    if (this.dataforseo.isConfigured()) {
      providerBalance = await this.dataforseo.getAccountBalance().catch(() => null);
    }
    return {
      generatedAt: new Date().toISOString(),
      providerConfigured: this.dataforseo.isConfigured(),
      providerBalance,
      usage,
    };
  }
}
