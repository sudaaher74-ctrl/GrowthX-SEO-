import { Body, Controller, Delete, Get, HttpException, HttpStatus, Optional, Param, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AutomationService } from './automation.service';
import { ContentGenerationService } from './content-generation.service';
import { EngineerAgentService } from './engineer-agent.service';
import { ProofOfImpactService } from './proof-of-impact.service';
import { WordPressCmsService } from './wordpress-cms.service';
import { SubscriptionQuotaService } from '../organizations/subscription-quota.service';
import { IsString, IsOptional, IsEnum, IsBoolean, MaxLength, MinLength, IsArray, ArrayMaxSize, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';

export class ConnectWordPressDto {
  @IsString()
  @MaxLength(512)
  siteUrl: string;
  @IsString()
  @MaxLength(256)
  username: string;
  @IsString()
  @MaxLength(256)
  appPassword: string;
  @IsOptional()
  @IsEnum(['yoast', 'rankmath', 'aioseo', 'core'])
  seoPlugin?: 'yoast' | 'rankmath' | 'aioseo' | 'core';
}

export class StageWordPressFixDto {
  @IsOptional()
  @IsString()
  @MaxLength(128)
  findingId?: string;
  @IsString()
  @MaxLength(2048)
  targetUrl: string;
  @IsString()
  @MaxLength(128)
  field: string;
  @IsOptional()
  @IsString()
  @MaxLength(50000)
  beforeValue?: string;
  @IsString()
  @MaxLength(50000)
  afterValue: string;
  @IsOptional()
  @IsString()
  @MaxLength(512)
  findingTitle?: string;
  @IsOptional()
  @IsEnum(['draft', 'publish'])
  publishMode?: 'draft' | 'publish';
}

export class VerifyManualCmsFixDto {
  @IsOptional()
  @IsString()
  @MaxLength(128)
  findingId?: string;
  @IsString()
  @MaxLength(2048)
  targetUrl: string;
  @IsString()
  @MaxLength(128)
  field: string;
  @IsOptional()
  @IsString()
  @MaxLength(50000)
  beforeValue?: string;
  @IsString()
  @MaxLength(50000)
  expectedAfterValue: string;
  @IsOptional()
  @IsString()
  @MaxLength(512)
  findingTitle?: string;
  @IsOptional()
  @IsString()
  @MaxLength(64)
  platform?: string;
}

export class ConnectShopifyDto {
  @IsString()
  @MaxLength(512)
  shopDomain: string;
  @IsString()
  @MaxLength(512)
  accessToken: string;
}

export class ConnectWebflowDto {
  @IsString()
  @MaxLength(256)
  siteId: string;
  @IsString()
  @MaxLength(512)
  apiToken: string;
  @IsOptional()
  @IsString()
  @MaxLength(512)
  siteUrl?: string;
}

export class ConnectRepoDto {
  @IsString()
  owner: string;
  @IsString()
  name: string;
  @IsString()
  accessToken: string;
  @IsOptional()
  @IsString()
  defaultBranch?: string;
  @IsOptional()
  @IsEnum(['nextjs', 'static-html', 'unknown'])
  framework?: 'nextjs' | 'static-html' | 'unknown';
  @IsOptional()
  @IsString()
  contentDir?: string;
  @IsOptional()
  @IsBoolean()
  autoMerge?: boolean;
}

export class EngineerRunDto {
  @IsString()
  @MinLength(8)
  @MaxLength(32000)
  instruction: string;
  @IsOptional() @IsArray() @ArrayMaxSize(200) @IsString({ each: true })
  savedTaskIds?: string[];
}

export class PlanFixesDto {
  @IsOptional() @IsArray() @ArrayMaxSize(15) @IsString({ each: true })
  findingIds?: string[];
  @IsOptional() @IsString() @MaxLength(40)
  sourceModule?: string;
}

export class BatchCmsFixesDto {
  @IsEnum(['WORDPRESS', 'SHOPIFY', 'WEBFLOW'])
  platform: 'WORDPRESS' | 'SHOPIFY' | 'WEBFLOW';

  @IsOptional()
  @IsEnum(['draft', 'publish'])
  publishMode?: 'draft' | 'publish';

  @IsArray()
  @ArrayMaxSize(15)
  @ValidateNested({ each: true })
  @Type(() => StageWordPressFixDto)
  items: StageWordPressFixDto[];
}

export class RunSelectionsDto {
  @IsOptional() @IsArray() @ArrayMaxSize(25) @IsString({ each: true })
  issueIds?: string[];
  @IsOptional() @IsArray() @ArrayMaxSize(25) @IsString({ each: true })
  pieceIds?: string[];
}

/**
 * The autonomous loop: crawl → analyse → plan content → edit the site's code →
 * open a pull request.
 *
 * A pull request is the only deliverable. Nothing is merged or published by the
 * platform; the customer reviews and merges.
 */
@ApiTags('Autonomous engineer')
@ApiBearerAuth()
@Controller('api/projects/:projectId/automation')
@UseGuards(JwtAuthGuard)
export class AutomationController {
  constructor(
    private readonly automation: AutomationService,
    private readonly content: ContentGenerationService,
    private readonly engineer: EngineerAgentService,
    private readonly proofOfImpact: ProofOfImpactService,
    @Optional() private readonly wordpress?: WordPressCmsService,
    @Optional() private readonly quotaService?: SubscriptionQuotaService,
  ) {}

  /**
   * Enforces server-side Agency entitlement for automated Fix Engine actions
   * (GitHub PR creation, direct CMS auto-apply, and batch pushes).
   */
  private async assertAutomatedFixEngineAccess(projectId: string): Promise<void> {
    if (!this.quotaService) return;
    const tier = await this.quotaService.resolveTierForProject(projectId);
    if (tier !== 'agency') {
      throw new HttpException(
        {
          error: 'PLAN_REQUIRED',
          requiredTier: 'agency',
          currentTier: tier,
          message:
            'Automated Fix Engine (GitHub PRs, direct CMS auto-apply, and batch pushes) is exclusive to the Agency plan.',
        },
        HttpStatus.PAYMENT_REQUIRED,
      );
    }
  }

  // ── repository

  @Get('repository')
  @ApiOperation({ summary: 'The connected repository (never returns the token)' })
  @ApiParam({ name: 'projectId' })
  getRepository(@Param('projectId') projectId: string) {
    return this.automation.getRepository(projectId);
  }

  @Post('repository')
  @ApiOperation({ summary: "Connect the client's website repository" })
  @ApiParam({ name: 'projectId' })
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        owner: { type: 'string', example: 'acme-inc' },
        name: { type: 'string', example: 'website' },
        accessToken: { type: 'string', description: 'GitHub PAT with Contents: Read and write' },
        defaultBranch: { type: 'string', example: 'main' },
        framework: { type: 'string', enum: ['nextjs', 'static-html', 'unknown'] },
        contentDir: { type: 'string', example: 'content/blog' },
        autoMerge: { type: 'boolean', example: false },
      },
    },
  })
  connectRepository(@Req() req: any, @Param('projectId') projectId: string, @Body() body: ConnectRepoDto) {
    return this.automation.connectRepository(projectId, body, {
      organizationId: req.organizationId,
      userId: req.user?.userId,
    });
  }

  @Delete('repository')
  @ApiOperation({ summary: 'Disconnect GitHub repository for this project' })
  @ApiParam({ name: 'projectId' })
  disconnectRepository(@Param('projectId') projectId: string) {
    return this.automation.disconnectRepository(projectId);
  }

  @Post('repository/disconnect')
  @ApiOperation({ summary: 'Disconnect GitHub repository for this project' })
  @ApiParam({ name: 'projectId' })
  disconnectRepositoryPost(@Param('projectId') projectId: string) {
    return this.automation.disconnectRepository(projectId);
  }

  // ── content pipeline

  @Post('content/plan')
  @ApiOperation({ summary: "Turn the latest strategy's content plan into tracked pieces" })
  @ApiParam({ name: 'projectId' })
  planContent(@Param('projectId') projectId: string) {
    return this.content.planFromStrategy(projectId);
  }

  @Post('content/custom')
  @ApiOperation({ summary: 'Create a custom planned content piece' })
  @ApiParam({ name: 'projectId' })
  createCustom(
    @Param('projectId') projectId: string,
    @Body() body: { title: string; targetQuery?: string; format?: string; rationale?: string },
  ) {
    return this.content.createCustomPiece(projectId, body);
  }

  @Get('content')
  @ApiOperation({ summary: 'Planned, drafted and shipped content for this client' })
  @ApiParam({ name: 'projectId' })
  listContent(@Param('projectId') projectId: string) {
    return this.content.list(projectId);
  }

  @Post('content/:pieceId/draft')
  @ApiOperation({ summary: 'Write the actual page for a planned piece' })
  @ApiParam({ name: 'projectId' })
  @ApiParam({ name: 'pieceId' })
  draft(@Req() req: any, @Param('projectId') projectId: string, @Param('pieceId') pieceId: string) {
    return this.content.draft(projectId, pieceId, req.organizationId);
  }

  // ── runs

  @Post('runs/fixes')
  @ApiOperation({ summary: 'Apply approved SEO fixes to the repo and open a PR' })
  @ApiParam({ name: 'projectId' })
  @ApiBody({ required: false, schema: { type: 'object', properties: { issueIds: { type: 'array', items: { type: 'string' } } } } })
  async runFixes(@Req() req: any, @Param('projectId') projectId: string, @Body() body?: RunSelectionsDto) {
    await this.assertAutomatedFixEngineAccess(projectId);
    return this.engineer.startApprovedFixes(projectId, req.organizationId, body?.issueIds, req.user?.userId).then(r => r.run);
  }

  @Post('runs/engineer')
  @ApiOperation({ summary: 'Describe a change in words; the engineer edits the repo and opens a pull request' })
  @ApiParam({ name: 'projectId' })
  @ApiBody({ schema: { type: 'object', required: ['instruction'], properties: { instruction: { type: 'string', example: 'Change the homepage title to "Fresh A2 milk delivered in Pune"' } } } })
  async runEngineer(@Req() req: any, @Param('projectId') projectId: string, @Body() body: EngineerRunDto) {
    await this.assertAutomatedFixEngineAccess(projectId);
    // Returns at once with the run (RUNNING); it finishes in the background and shows in GET runs.
    return this.engineer.start(projectId, req.organizationId, body.instruction, [], undefined, req.user?.userId, body.savedTaskIds).then((r) => r.run);
  }

  @Post('runs/plan-fixes')
  @ApiOperation({ summary: 'Apply selected Fix Engine findings across all tabs via GitHub and open a pull request' })
  @ApiParam({ name: 'projectId' })
  @ApiBody({
    required: false,
    schema: {
      type: 'object',
      properties: {
        findingIds: { type: 'array', items: { type: 'string' } },
        sourceModule: { type: 'string', example: 'ALL' },
      },
    },
  })
  async runPlanFixes(
    @Req() req: any,
    @Param('projectId') projectId: string,
    @Body() body?: PlanFixesDto,
  ) {
    await this.assertAutomatedFixEngineAccess(projectId);
    return this.engineer.startForFindings(projectId, req.organizationId, body, req.user?.userId).then((r) => r.run);
  }

  @Post('runs/content')
  @ApiOperation({ summary: 'Commit drafted pages to the repo and open a PR' })
  @ApiParam({ name: 'projectId' })
  @ApiBody({ required: false, schema: { type: 'object', properties: { pieceIds: { type: 'array', items: { type: 'string' } } } } })
  async runContent(@Req() req: any, @Param('projectId') projectId: string, @Body() body?: RunSelectionsDto) {
    await this.assertAutomatedFixEngineAccess(projectId);
    return this.engineer.startContent(projectId, req.organizationId, body?.pieceIds, req.user?.userId).then(r => r.run);
  }

  @Get('runs')
  @ApiOperation({ summary: 'History of automation runs, with per-step logs' })
  @ApiParam({ name: 'projectId' })
  listRuns(@Param('projectId') projectId: string) {
    return this.automation.listRuns(projectId);
  }

  @Post('runs/:runId/dismiss')
  @ApiOperation({ summary: 'Dismiss a failed automation run from the project queue' })
  @ApiParam({ name: 'projectId' })
  @ApiParam({ name: 'runId' })
  dismissRun(@Param('projectId') projectId: string, @Param('runId') runId: string) {
    return this.automation.dismissRun(projectId, runId);
  }

  @Post('runs/dismiss-failed')
  @ApiOperation({ summary: 'Dismiss all failed automation runs for this project' })
  @ApiParam({ name: 'projectId' })
  dismissFailedRuns(@Param('projectId') projectId: string) {
    return this.automation.dismissFailedRuns(projectId);
  }

  @Get('engineer/status')
  engineerStatus() { return this.engineer.queueStatus(); }

  @Get('changes')
  @ApiOperation({ summary: 'Saved before/after fix evidence and subsequent crawl measurements' })
  listChanges(@Req() req: any, @Param('projectId') projectId: string) {
    return this.automation.listChanges(projectId, req.organizationId);
  }

  // ── Proof of Impact (Fix Engine 2.0)

  @Get('impact/overview')
  @ApiOperation({ summary: 'Fix Engine 2.0 Overview dashboard metrics' })
  @ApiParam({ name: 'projectId' })
  getImpactOverview(@Param('projectId') projectId: string) {
    return this.proofOfImpact.getOverview(projectId);
  }

  @Get('impact/history')
  @ApiOperation({ summary: 'Searchable fix history with status and impact' })
  @ApiParam({ name: 'projectId' })
  getImpactHistory(@Param('projectId') projectId: string) {
    return this.proofOfImpact.getFixHistory(projectId);
  }

  @Get('impact/fixes/:runId')
  @ApiOperation({ summary: 'Comprehensive before & after fix detail, comparisons, and attribution' })
  @ApiParam({ name: 'projectId' })
  @ApiParam({ name: 'runId' })
  getFixDetail(@Param('projectId') projectId: string, @Param('runId') runId: string) {
    return this.proofOfImpact.getFixDetail(projectId, runId);
  }

  @Post('impact/fixes/:runId/verify')
  @ApiOperation({ summary: 'Trigger live deployment verification crawl and check for regressions' })
  @ApiParam({ name: 'projectId' })
  @ApiParam({ name: 'runId' })
  verifyFixDeployment(
    @Param('projectId') projectId: string,
    @Param('runId') runId: string,
  ) {
    return this.proofOfImpact.verifyDeployment(projectId, runId);
  }

  @Post('runs/:runId/rollback')
  @ApiOperation({ summary: '1-click safe rollback for a GitHub PR or CMS fix run' })
  @ApiParam({ name: 'projectId' })
  @ApiParam({ name: 'runId' })
  rollbackRun(
    @Param('projectId') projectId: string,
    @Param('runId') runId: string,
    @Req() req: any,
  ) {
    return this.proofOfImpact.rollbackRun(projectId, runId, req.organizationId);
  }

  @Get('impact/ledger')
  @ApiOperation({ summary: 'Append-only chronological audit ledger of fix engine events' })
  @ApiParam({ name: 'projectId' })
  getImpactLedger(@Param('projectId') projectId: string) {
    return this.proofOfImpact.getImpactLedger(projectId);
  }

  @Get('impact/proof-cards')
  @ApiOperation({ summary: 'Visual before 30/90 days vs now proof cards for website changes' })
  @ApiParam({ name: 'projectId' })
  getImpactProofCards(@Param('projectId') projectId: string) {
    return this.proofOfImpact.get30d90dProof(projectId);
  }

  @Post('impact/loop/trigger')
  @ApiOperation({ summary: 'Evaluate 14-30 day search lift and trigger closed-loop feedback pivots if flat' })
  @ApiParam({ name: 'projectId' })
  triggerImpactLoop(
    @Param('projectId') projectId: string,
    @Body() body?: { runId?: string },
  ) {
    return this.proofOfImpact.evaluateAndTriggerLoop(projectId, body?.runId);
  }

  @Get('impact/analytics')
  @ApiOperation({ summary: 'Technical, Search (GSC), AI Visibility, and GA4 Business impact analytics' })
  @ApiParam({ name: 'projectId' })
  getImpactAnalytics(@Param('projectId') projectId: string) {
    return this.proofOfImpact.getImpactAnalytics(projectId);
  }

  @Get('impact/report')
  @ApiOperation({ summary: 'Generate structured evidence-based impact report for a fix or monthly summary' })
  @ApiParam({ name: 'projectId' })
  getImpactReport(
    @Param('projectId') projectId: string,
    @Req() req: any,
  ) {
    const runId = req.query?.runId as string | undefined;
    return this.proofOfImpact.generateImpactReport(projectId, runId);
  }

  // ── WordPress & Non-GitHub CMS Integration

  @Get('wordpress')
  @ApiOperation({ summary: 'Get WordPress connection status for this project' })
  @ApiParam({ name: 'projectId' })
  getWordPressConnection(@Param('projectId') projectId: string) {
    return this.wordpress!.getConnection(projectId);
  }

  @Post('wordpress/connect')
  @ApiOperation({ summary: 'Verify and connect a WordPress site via Application Password' })
  @ApiParam({ name: 'projectId' })
  connectWordPress(
    @Param('projectId') projectId: string,
    @Body() body: ConnectWordPressDto,
  ) {
    return this.wordpress!.connectWordPress(projectId, body);
  }

  @Post('wordpress/disconnect')
  @ApiOperation({ summary: 'Disconnect WordPress integration for this project' })
  @ApiParam({ name: 'projectId' })
  disconnectWordPress(@Param('projectId') projectId: string) {
    return this.wordpress!.disconnectWordPress(projectId);
  }

  @Post('wordpress/apply')
  @ApiOperation({ summary: 'Stage a draft locally or explicitly publish an SEO fix via WordPress REST API' })
  @ApiParam({ name: 'projectId' })
  async stageWordPressFix(
    @Param('projectId') projectId: string,
    @Body() body: StageWordPressFixDto,
  ) {
    await this.assertAutomatedFixEngineAccess(projectId);
    return this.wordpress!.stageWordPressFix(projectId, body);
  }

  @Post('wordpress/runs/:runId/publish')
  @ApiOperation({ summary: 'Explicitly publish a previously locally staged WordPress draft fix to the live site' })
  @ApiParam({ name: 'projectId' })
  @ApiParam({ name: 'runId' })
  async publishStagedWordPressFix(
    @Param('projectId') projectId: string,
    @Param('runId') runId: string,
  ) {
    await this.assertAutomatedFixEngineAccess(projectId);
    return this.wordpress!.publishStagedWordPressFix(projectId, runId);
  }

  @Post('cms/verify-manual')
  @ApiOperation({ summary: 'Verify a manually applied CMS fix against live HTML and record proof' })
  @ApiParam({ name: 'projectId' })
  verifyManualCmsFix(
    @Param('projectId') projectId: string,
    @Body() body: VerifyManualCmsFixDto,
  ) {
    return this.wordpress!.verifyManualCmsFix(projectId, body);
  }

  @Get('cms/connections')
  @ApiOperation({ summary: 'Get WordPress, Shopify, and Webflow CMS connection statuses for this project' })
  @ApiParam({ name: 'projectId' })
  getAllCmsConnections(@Param('projectId') projectId: string) {
    return this.wordpress!.getAllCmsConnections(projectId);
  }

  // ── Shopify Admin API Integration

  @Get('shopify')
  @ApiOperation({ summary: 'Get Shopify connection status for this project' })
  @ApiParam({ name: 'projectId' })
  getShopifyConnection(@Param('projectId') projectId: string) {
    return this.wordpress!.getShopifyConnection(projectId);
  }

  @Post('shopify/connect')
  @ApiOperation({ summary: 'Verify and connect a Shopify store via Admin API token' })
  @ApiParam({ name: 'projectId' })
  connectShopify(
    @Param('projectId') projectId: string,
    @Body() body: ConnectShopifyDto,
  ) {
    return this.wordpress!.connectShopify(projectId, body);
  }

  @Post('shopify/disconnect')
  @ApiOperation({ summary: 'Disconnect Shopify integration for this project' })
  @ApiParam({ name: 'projectId' })
  disconnectShopify(@Param('projectId') projectId: string) {
    return this.wordpress!.disconnectShopify(projectId);
  }

  @Post('shopify/apply')
  @ApiOperation({ summary: 'Stage locally or explicitly publish an SEO fix via Shopify Admin API' })
  @ApiParam({ name: 'projectId' })
  async stageShopifyFix(
    @Param('projectId') projectId: string,
    @Body() body: StageWordPressFixDto,
  ) {
    await this.assertAutomatedFixEngineAccess(projectId);
    return this.wordpress!.stageShopifyFix(projectId, body);
  }

  @Post('shopify/runs/:runId/publish')
  @ApiOperation({ summary: 'Explicitly publish a previously locally staged Shopify draft fix to the live store' })
  @ApiParam({ name: 'projectId' })
  @ApiParam({ name: 'runId' })
  async publishStagedShopifyFix(
    @Param('projectId') projectId: string,
    @Param('runId') runId: string,
  ) {
    await this.assertAutomatedFixEngineAccess(projectId);
    return this.wordpress!.publishStagedShopifyFix(projectId, runId);
  }

  // ── Webflow Data API v2 Integration

  @Get('webflow')
  @ApiOperation({ summary: 'Get Webflow connection status for this project' })
  @ApiParam({ name: 'projectId' })
  getWebflowConnection(@Param('projectId') projectId: string) {
    return this.wordpress!.getWebflowConnection(projectId);
  }

  @Post('webflow/connect')
  @ApiOperation({ summary: 'Verify and connect a Webflow site via Data API v2 token' })
  @ApiParam({ name: 'projectId' })
  connectWebflow(
    @Param('projectId') projectId: string,
    @Body() body: ConnectWebflowDto,
  ) {
    return this.wordpress!.connectWebflow(projectId, body);
  }

  @Post('webflow/disconnect')
  @ApiOperation({ summary: 'Disconnect Webflow integration for this project' })
  @ApiParam({ name: 'projectId' })
  disconnectWebflow(@Param('projectId') projectId: string) {
    return this.wordpress!.disconnectWebflow(projectId);
  }

  @Post('webflow/apply')
  @ApiOperation({ summary: 'Stage locally or explicitly publish an SEO fix via Webflow Data API v2' })
  @ApiParam({ name: 'projectId' })
  async stageWebflowFix(
    @Param('projectId') projectId: string,
    @Body() body: StageWordPressFixDto,
  ) {
    await this.assertAutomatedFixEngineAccess(projectId);
    return this.wordpress!.stageWebflowFix(projectId, body);
  }

  @Post('webflow/runs/:runId/publish')
  @ApiOperation({ summary: 'Explicitly publish a previously locally staged Webflow draft fix via Webflow Data API v2' })
  @ApiParam({ name: 'projectId' })
  @ApiParam({ name: 'runId' })
  async publishStagedWebflowFix(
    @Param('projectId') projectId: string,
    @Param('runId') runId: string,
  ) {
    await this.assertAutomatedFixEngineAccess(projectId);
    return this.wordpress!.publishStagedWebflowFix(projectId, runId);
  }

  @Post('cms/batch-apply')
  @ApiOperation({ summary: 'Apply a batch of up to 15 safe SEO fixes to WordPress, Shopify, or Webflow with per-fix rollback snapshots' })
  @ApiParam({ name: 'projectId' })
  async stageBatchCmsFixes(
    @Param('projectId') projectId: string,
    @Body() body: BatchCmsFixesDto,
  ) {
    await this.assertAutomatedFixEngineAccess(projectId);
    return this.wordpress!.stageBatchCmsFixes(projectId, body);
  }
}
