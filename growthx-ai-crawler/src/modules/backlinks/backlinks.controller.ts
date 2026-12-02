import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { BacklinkQueue } from "./backlink-queue.service";
import {
  BacklinkPageDto,
  BacklinkAnalyticsDto,
  ExploreBacklinksDto,
  ImportAndAnalyzeGapDto,
  ImportBacklinksDto,
  PlanBacklinkDto,
  SyncBacklinkIntelligenceDto,
  SyncLinkGapDto,
  UpdateOutreachDto,
  VerifyBacklinksDto,
} from "./backlinks.dto";
import { BacklinksService } from "./backlinks.service";
import { BacklinkAnalyticsService } from "./backlink-analytics.service";
import { BacklinkDiscovery } from "./backlink-discovery.service";
import { RecommendationService } from "./recommendation.service";
import { BacklinkIntelligenceService } from "./backlink-intelligence.service";
import { BacklinkOutreachService, OutreachKind, OutreachStatus } from "./backlink-outreach.service";
import { BacklinkBudgetService } from "./backlink-budget.service";
import { BacklinkIntelligenceV2Service } from "./backlink-intelligence-v2.service";
import { BacklinkExecutionService } from "./backlink-execution.service";
import { BacklinkAdvancedService } from "./backlink-advanced.service";
import { IsIn, IsOptional, IsString, MaxLength } from "class-validator";

export class CreateOutreachDraftDto {
  @IsIn(["LOST_LINK_RECOVERY", "COMPETITOR_GAP"])
  kind: OutreachKind;

  @IsString()
  @MaxLength(2048)
  sourceUrl: string;

  @IsOptional()
  @IsString()
  @MaxLength(2048)
  targetUrl?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(320)
  contactEmail?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  notes?: string | null;
}

export class UpdateOutreachItemDto {
  @IsOptional()
  @IsIn(["IDENTIFIED", "DRAFTED", "CONTACTED", "RECOVERED", "DISMISSED"])
  status?: OutreachStatus;

  @IsOptional()
  @IsString()
  @MaxLength(320)
  contactEmail?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  subject?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(12000)
  emailDraft?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  notes?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(2048)
  targetUrl?: string | null;
}

@ApiTags("Backlink intelligence")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller("api/projects/:projectId/backlinks")
export class BacklinksController {
  constructor(
    private readonly backlinks: BacklinksService,
    private readonly queue: BacklinkQueue,
    private readonly analytics: BacklinkAnalyticsService,
    private readonly discovery: BacklinkDiscovery,
    private readonly recommendations: RecommendationService,
    private readonly intelligence: BacklinkIntelligenceService,
    private readonly outreach: BacklinkOutreachService,
    private readonly budget: BacklinkBudgetService,
    private readonly v2: BacklinkIntelligenceV2Service,
    private readonly execution: BacklinkExecutionService,
    private readonly advanced: BacklinkAdvancedService,
  ) {}

  @Get("usage")
  getUsageSummary(@Param("projectId") projectId: string) {
    return this.budget.getUsageSummary(projectId);
  }

  // ── Backlink Intelligence 2.0 (Engines 1, 3, 5, 6, 7)

  @Get("v2/business-dna")
  getBusinessDna(@Param("projectId") projectId: string) {
    return this.v2.getBusinessDna(projectId);
  }

  @Get("v2/page-authority")
  getPageAuthority(@Param("projectId") projectId: string) {
    return this.v2.getPageLevelAuthority(projectId);
  }

  @Get("v2/policy-and-scores")
  getPolicyAndScores(@Param("projectId") projectId: string) {
    return this.v2.getPolicyAndScores(projectId);
  }

  @Get("v2/opportunities")
  getSmartOpportunities(@Param("projectId") projectId: string) {
    return this.v2.getSmartOpportunities(projectId);
  }

  // ── Phase 3: Opportunity-to-Outcome Execution Graph, Content Intelligence & Proof of Impact

  @Get("v2/execution-graph")
  listExecutionGraph(@Param("projectId") projectId: string) {
    return this.execution.listExecutionGraph(projectId);
  }

  @Post("v2/execution-graph/track")
  trackExecutionOpportunity(
    @Param("projectId") projectId: string,
    @Body() body: any,
    @Req() req?: any,
  ) {
    return this.execution.trackOpportunity(projectId, body, req?.user?.userId ?? null);
  }

  @Post("v2/execution-graph/:opportunityId/transition")
  transitionExecutionOpportunity(
    @Param("projectId") projectId: string,
    @Param("opportunityId") opportunityId: string,
    @Body() body: { toState: string; reason?: string },
    @Req() req?: any,
  ) {
    return this.execution.transitionOpportunity(
      projectId,
      opportunityId,
      body?.toState,
      req?.user?.userId ?? null,
      body?.reason,
    );
  }

  @Post("v2/execution-graph/:opportunityId/fix-task")
  createExecutionFixTask(
    @Param("projectId") projectId: string,
    @Param("opportunityId") opportunityId: string,
    @Req() req?: any,
  ) {
    return this.execution.createFixEngineTask(projectId, opportunityId, req?.user?.userId ?? null);
  }

  @Get("v2/content-opportunities")
  getContentOpportunities(@Param("projectId") projectId: string) {
    return this.execution.getContentOpportunities(projectId);
  }

  @Get("v2/proof-of-impact")
  getProofOfImpact(@Param("projectId") projectId: string) {
    return this.execution.getProofOfImpact(projectId);
  }

  // ── Phase 4: Relationship Graph, Next Best Action, Growth Autopilot & Cost Dashboard

  @Get("v2/relationship-graph")
  getRelationshipGraph(@Param("projectId") projectId: string) {
    return this.advanced.getRelationshipGraph(projectId);
  }

  @Get("v2/next-best-actions")
  getNextBestActions(@Param("projectId") projectId: string) {
    return this.advanced.getNextBestActions(projectId);
  }

  @Post("v2/next-best-actions/:decisionId/feedback")
  recordDecisionFeedback(
    @Param("projectId") projectId: string,
    @Param("decisionId") decisionId: string,
    @Body() body: { status: string; note?: string },
    @Req() req?: any,
  ) {
    return this.advanced.recordDecisionFeedback(
      projectId,
      decisionId,
      body?.status,
      body?.note,
      req?.user?.userId ?? null,
    );
  }

  @Get("v2/autopilot")
  getAutopilotSettings(@Param("projectId") projectId: string) {
    return this.advanced.getAutopilotSettings(projectId);
  }

  @Patch("v2/autopilot")
  updateAutopilotSettings(@Param("projectId") projectId: string, @Body() body: any) {
    return this.advanced.updateAutopilotSettings(projectId, body || {});
  }

  @Get("v2/cost-dashboard")
  getCostDashboard(@Param("projectId") projectId: string) {
    return this.advanced.getCostDashboard(projectId);
  }

  private assertCanForceRefresh(req: any, forceRefresh: boolean) {
    if (forceRefresh && req?.membershipRole === "VIEWER") {
      throw new ForbiddenException("Viewers cannot trigger live provider refreshes.");
    }
  }

  // ── DataForSEO Backlink Intelligence

  @Get("intelligence")
  getIntelligenceOverview(
    @Param("projectId") projectId: string,
    @Query("domain") domain?: string,
    @Query("refresh") refresh?: string,
    @Req() req?: any,
  ) {
    const forceRefresh = refresh === "true";
    this.assertCanForceRefresh(req, forceRefresh);
    return this.intelligence.getOverview(projectId, domain, forceRefresh);
  }

  @Post("intelligence/sync")
  syncIntelligence(
    @Param("projectId") projectId: string,
    @Body() body?: SyncBacklinkIntelligenceDto,
  ) {
    return this.intelligence.syncDomainIntelligence(projectId, body?.domain, body?.targetKind);
  }

  @Get("intelligence/referring-domains")
  getReferringDomains(
    @Param("projectId") projectId: string,
    @Query("domain") domain?: string,
    @Query("limit") limit?: string,
    @Query("offset") offset?: string,
    @Query("refresh") refresh?: string,
    @Req() req?: any,
  ) {
    const forceRefresh = refresh === "true";
    this.assertCanForceRefresh(req, forceRefresh);
    return this.intelligence.getReferringDomains(projectId, domain, {
      limit: limit ? Number(limit) : undefined,
      offset: offset ? Number(offset) : undefined,
      forceRefresh,
    });
  }

  @Get("intelligence/links")
  getBacklinksList(
    @Param("projectId") projectId: string,
    @Query("domain") domain?: string,
    @Query("limit") limit?: string,
    @Query("offset") offset?: string,
    @Query("mode") mode?: "as_is" | "one_per_domain",
    @Query("refresh") refresh?: string,
    @Req() req?: any,
  ) {
    const forceRefresh = refresh === "true";
    this.assertCanForceRefresh(req, forceRefresh);
    return this.intelligence.getBacklinksList(projectId, domain, {
      limit: limit ? Number(limit) : undefined,
      offset: offset ? Number(offset) : undefined,
      mode,
      forceRefresh,
    });
  }

  @Get("intelligence/anchors")
  getAnchorAnalysis(
    @Param("projectId") projectId: string,
    @Query("domain") domain?: string,
    @Query("limit") limit?: string,
    @Query("offset") offset?: string,
    @Query("refresh") refresh?: string,
    @Req() req?: any,
  ) {
    const forceRefresh = refresh === "true";
    this.assertCanForceRefresh(req, forceRefresh);
    return this.intelligence.getAnchors(projectId, domain, {
      limit: limit ? Number(limit) : undefined,
      offset: offset ? Number(offset) : undefined,
      forceRefresh,
    });
  }

  @Get("intelligence/gap")
  getCompetitorLinkGap(
    @Param("projectId") projectId: string,
    @Query("competitorDomain") competitorDomain?: string,
    @Query("refresh") refresh?: string,
    @Req() req?: any,
  ) {
    const forceRefresh = refresh === "true";
    this.assertCanForceRefresh(req, forceRefresh);
    return this.intelligence.getCompetitorLinkGap(projectId, {
      forceRefresh,
      competitorDomain,
    });
  }

  @Post("intelligence/gap/sync")
  syncCompetitorLinkGap(
    @Param("projectId") projectId: string,
    @Body() body?: SyncLinkGapDto,
  ) {
    return this.intelligence.syncCompetitorLinkGap(projectId, body?.competitorDomain);
  }

  @Post("intelligence/gap/import-and-analyze")
  importAndAnalyzeGapSource(
    @Param("projectId") projectId: string,
    @Body() body: ImportAndAnalyzeGapDto,
  ) {
    return this.intelligence.importAndAnalyzeGapSource(projectId, body);
  }

  @Get()
  async report(
    @Param("projectId") projectId: string,
    @Query() query: BacklinkPageDto,
  ) {
    const [report, queue] = await Promise.all([
      this.backlinks.report(projectId, query.offset),
      this.queue.status(),
    ]);
    return { ...report, queue };
  }

  @Post("import")
  import(
    @Param("projectId") projectId: string,
    @Body() body: ImportBacklinksDto,
  ) {
    return this.backlinks.import(projectId, body.text, body.discovery);
  }

  @Get("analytics")
  analyticsReport(
    @Param("projectId") projectId: string,
    @Query() query: BacklinkAnalyticsDto,
  ) {
    return this.analytics.profile(projectId, query.days);
  }

  @Get("explore")
  explore(
    @Param("projectId") projectId: string,
    @Query() query: ExploreBacklinksDto,
  ) {
    return this.analytics.explore(projectId, query);
  }

  @Get("export")
  export(
    @Param("projectId") projectId: string,
    @Query() query: ExploreBacklinksDto,
  ) {
    return this.analytics.export(projectId, query);
  }

  @Get("changes")
  changes(
    @Param("projectId") projectId: string,
    @Query() query: BacklinkPageDto,
  ) {
    return this.analytics.changes(projectId, query.offset);
  }

  @Post("discover")
  discover(@Param("projectId") projectId: string) {
    return this.backlinks.discover(projectId);
  }

  @Post("discovery")
  startDiscovery(@Param("projectId") projectId: string) {
    return this.discovery.start(projectId);
  }

  @Get("discovery")
  discoveryStatus(@Param("projectId") projectId: string) {
    return this.discovery.status(projectId);
  }

  @Post("verify")
  verify(
    @Param("projectId") projectId: string,
    @Body() body: VerifyBacklinksDto,
  ) {
    return this.queue.enqueue(projectId, body.sourceId);
  }

  @Post("reconcile")
  reconcile(@Param("projectId") projectId: string) {
    return this.backlinks.reconcile(projectId);
  }

  @Post("plan")
  plan(@Param("projectId") projectId: string, @Body() body: PlanBacklinkDto) {
    return this.backlinks.plan(projectId, body.sourceId, body.targetUrl);
  }

  @Get("recommendations/stats")
  recommendationStats(@Param("projectId") projectId: string) {
    return this.recommendations.stats(projectId);
  }

  @Get("recommendations")
  recommendationLeads(
    @Param("projectId") projectId: string,
    @Query() query: BacklinkPageDto,
  ) {
    return this.recommendations.candidates(projectId, query.offset);
  }

  @Get("recommendations/:sourceId")
  recommendationAnalysis(
    @Param("projectId") projectId: string,
    @Param("sourceId") sourceId: string,
  ) {
    return this.recommendations.analysis(projectId, sourceId);
  }

  @Post("recommendations/:sourceId/analyze")
  analyzeRecommendation(
    @Param("projectId") projectId: string,
    @Param("sourceId") sourceId: string,
  ) {
    return this.recommendations.analyze(projectId, sourceId);
  }

  @Post("recommendations/:sourceId/opportunity")
  pushRecommendationOpportunity(
    @Param("projectId") projectId: string,
    @Param("sourceId") sourceId: string,
  ) {
    return this.recommendations.pushToOpportunities(projectId, sourceId);
  }

  @Post("recommendations/:sourceId/outreach")
  updateRecommendationOutreach(
    @Param("projectId") projectId: string,
    @Param("sourceId") sourceId: string,
    @Body() body: UpdateOutreachDto,
  ) {
    return this.recommendations.updateOutreach(projectId, sourceId, body);
  }

  @Get("sources/:sourceId/history")
  history(
    @Param("projectId") projectId: string,
    @Param("sourceId") sourceId: string,
    @Query() query: BacklinkPageDto,
  ) {
    return this.backlinks.history(projectId, sourceId, query.offset);
  }

  @Delete("sources/:sourceId")
  remove(
    @Param("projectId") projectId: string,
    @Param("sourceId") sourceId: string,
  ) {
    return this.backlinks.remove(projectId, sourceId);
  }

  // ── Lost-Link Recovery & Outreach Tracker

  @Get("outreach")
  listOutreach(@Param("projectId") projectId: string) {
    return this.outreach.listWorkspace(projectId);
  }

  @Post("outreach/draft")
  createOutreachDraft(
    @Param("projectId") projectId: string,
    @Body() body: CreateOutreachDraftDto,
  ) {
    return this.outreach.createOrDraftItem(projectId, body);
  }

  @Patch("outreach/:itemId")
  updateOutreachItem(
    @Param("projectId") projectId: string,
    @Param("itemId") itemId: string,
    @Body() body: UpdateOutreachItemDto,
  ) {
    return this.outreach.updateItem(projectId, itemId, body);
  }

  @Delete("outreach/:itemId")
  deleteOutreachItem(
    @Param("projectId") projectId: string,
    @Param("itemId") itemId: string,
  ) {
    return this.outreach.deleteItem(projectId, itemId);
  }
}
