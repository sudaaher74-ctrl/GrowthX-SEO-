import { BadRequestException, Body, Controller, Get, Header, Optional, Param, Post, Query, Req, Res, UseGuards, ForbiddenException } from '@nestjs/common';
import type { Response } from 'express';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PrismaService } from '../../database/prisma.service';
import { renderHtmlToPdfBuffer } from '../report-context/executive-pdf-chrome';
import { AuditRulesConfigService } from './audit-rules-config.service';
import { BusinessClassifierService } from './business-classifier.service';
import { ApplicabilityGateService } from './applicability-gate.service';
import { AuditV2ReportService } from './audit-v2-report.service';
import { renderAuditV2PdfHtml } from './audit-v2-report-pdf';
import { AuditRoleView, AuditV2Phase6Service, TicketFormat } from './audit-v2-phase6.service';
import { BusinessTypeV2 } from './audit-v2.types';
import { IssueWorkflowService, IssueWorkflowStatus } from './issue-workflow.service';
import { AuditSnapshotService } from './audit-snapshot.service';
import { SEO_RULE_REGISTRY, SEO_RULES_VERSION, GOOGLE_DOCUMENTATION_REGISTRY } from './seo-rule-registry';

@ApiTags('Audit V2')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('api/projects/:projectId/audit-v2')
export class AuditV2Controller {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rulesConfig: AuditRulesConfigService,
    private readonly classifier: BusinessClassifierService,
    private readonly applicability: ApplicabilityGateService,
    private readonly reportService: AuditV2ReportService,
    private readonly phase6: AuditV2Phase6Service,
    @Optional() private readonly workflowService?: IssueWorkflowService,
    @Optional() private readonly snapshotService?: AuditSnapshotService,
  ) {}

  private async assertProjectOrg(projectId: string, req: any): Promise<string> {
    const orgId = req?.organizationId;
    if (!orgId) {
      throw new ForbiddenException('Organization context is required.');
    }
    const project = await this.prisma.project.findFirst({
      where: { id: projectId, organizationId: orgId },
      select: { id: true },
    });
    if (!project) throw new ForbiddenException('Project not accessible in current organization.');
    return orgId;
  }

  private async assertCrawlBelongsToProject(projectId: string, crawlJobId?: string | null): Promise<void> {
    if (!crawlJobId) return;
    const job = await this.prisma.crawlJob.findFirst({
      where: { id: crawlJobId, website: { projectId } },
      select: { id: true },
    });
    if (!job) {
      throw new ForbiddenException('Referenced crawlJobId does not belong to this project.');
    }
  }

  @Get('profile')
  @ApiOperation({ summary: 'Get Audit V2 detected business profile, platform, signals, and feature-flag state' })
  async getProfile(@Param('projectId') projectId: string, @Req() req: any) {
    await this.assertProjectOrg(projectId, req);
    const classification = await this.classifier.getOrDetectForProject(projectId);
    return {
      auditV2Enabled: this.rulesConfig.isAuditV2Enabled(),
      rulesVersion: this.rulesConfig.getConfig().version,
      classification,
    };
  }

  @Post('profile/override')
  @ApiOperation({ summary: 'Override the Audit V2 business type and re-evaluate applicable checks' })
  async overrideProfile(
    @Param('projectId') projectId: string,
    @Body() body: { businessType: BusinessTypeV2 | null; visiblePriceOnPage?: boolean },
    @Req() req: any,
  ) {
    await this.assertProjectOrg(projectId, req);
    const classification = await this.classifier.setOverride(projectId, body.businessType ?? null);
    const effectiveType = classification?.businessType ?? body.businessType ?? 'lead_gen';
    const checkIds = Object.keys(this.rulesConfig.getConfig().checks);
    const applicabilitySummary = checkIds.map((id) =>
      this.applicability.evaluate(id, {
        businessType: effectiveType,
        visiblePriceOnPage: Boolean(body.visiblePriceOnPage),
      }),
    );

    return {
      auditV2Enabled: this.rulesConfig.isAuditV2Enabled(),
      classification,
      applicabilitySummary,
    };
  }

  @Get('report')
  @ApiOperation({ summary: 'Generate or retrieve Audit V2 structured JSON report' })
  async getReport(
    @Param('projectId') projectId: string,
    @Query('role') role: AuditRoleView | undefined,
    @Req() req: any,
  ) {
    const orgId = await this.assertProjectOrg(projectId, req);
    const report = await this.reportService.generateForProject(projectId, orgId);
    if (role) {
      return {
        ...report,
        solutionCards: this.phase6.filterCardsByRole(report.solutionCards, role),
      };
    }
    return report;
  }

  @Get('reaudit-diff')
  @ApiOperation({ summary: 'Compare current vs previous crawl findings (fixed / stillBroken / newIssues)' })
  async getReauditDiff(@Param('projectId') projectId: string, @Req() req: any) {
    await this.assertProjectOrg(projectId, req);
    return this.phase6.computeReauditDiff(projectId);
  }

  @Get('tickets')
  @ApiOperation({ summary: 'Export Audit V2 Solution Cards as Jira, Linear, or GitHub Issues payloads' })
  async getTickets(
    @Param('projectId') projectId: string,
    @Query('format') format: TicketFormat = 'github',
    @Req() req: any,
  ) {
    const orgId = await this.assertProjectOrg(projectId, req);
    const report = await this.reportService.generateForProject(projectId, orgId);
    return {
      format,
      tickets: this.phase6.exportTickets(report.solutionCards, format),
    };
  }

  @Post('feedback')
  @ApiOperation({ summary: 'Record "not_applicable" or "wrong_finding" feedback to feed golden regression fixtures' })
  async submitFeedback(
    @Param('projectId') projectId: string,
    @Body()
    body: {
      crawlJobId?: string | null;
      issueType: string;
      affectedUrl?: string | null;
      feedbackKind: 'not_applicable' | 'wrong_finding';
      businessType?: string | null;
      platform?: string | null;
      reason?: string | null;
    },
    @Req() req: any,
  ) {
    const orgId = await this.assertProjectOrg(projectId, req);
    await this.assertCrawlBelongsToProject(projectId, body.crawlJobId);
    return this.phase6.recordFeedback({
      organizationId: orgId,
      projectId,
      ...body,
      createdBy: req?.user?.userId ?? null,
    });
  }

  @Get('feedback')
  @ApiOperation({ summary: 'List recorded Audit V2 finding feedback for a project' })
  async getFeedback(@Param('projectId') projectId: string, @Req() req: any) {
    await this.assertProjectOrg(projectId, req);
    return this.phase6.listFeedback(projectId);
  }

  @Get('report/csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @ApiOperation({ summary: 'Export Audit V2 Solution Cards as CSV' })
  async getReportCsv(@Param('projectId') projectId: string, @Req() req: any, @Res() res: Response) {
    const orgId = await this.assertProjectOrg(projectId, req);
    const report = await this.reportService.generateForProject(projectId, orgId);
    const csv = this.reportService.toCsv(report);
    res.setHeader('Content-Disposition', `attachment; filename="audit-v2-${report.executive.domain}.csv"`);
    res.send(csv);
  }

  @Get('report/urls.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @ApiOperation({ summary: 'Export complete affected URL list per rule as downloadable CSV (no truncation)' })
  async getAffectedUrlsCsv(@Param('projectId') projectId: string, @Req() req: any, @Res() res: Response) {
    const orgId = await this.assertProjectOrg(projectId, req);
    const report = await this.reportService.generateForProject(projectId, orgId);
    const escapeCsv = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows: string[] = ['rule_id,issue_title,severity,confidence,affected_url'];
    for (const card of report.solutionCards) {
      const urls = new Set<string>([
        ...(card.affected_urls_sample || []),
        ...((card.evidence_refs || []).map((r) => r.url).filter(Boolean)),
      ]);
      for (const url of urls) {
        rows.push(
          [card.issue_id, card.title, card.severity, card.evidence_tier, url].map(escapeCsv).join(','),
        );
      }
    }
    res.setHeader('Content-Disposition', `attachment; filename="audit-v2-urls-${report.executive.domain}.csv"`);
    res.send(rows.join('\n'));
  }

  @Get('rules')
  @ApiOperation({ summary: 'Return versioned deterministic SEO Rule Registry and official Google Documentation Registry' })
  async getRuleRegistry(@Param('projectId') projectId: string, @Req() req: any) {
    await this.assertProjectOrg(projectId, req);
    return {
      rulesVersion: SEO_RULES_VERSION,
      rules: Object.values(SEO_RULE_REGISTRY),
      googleDocumentation: Object.values(GOOGLE_DOCUMENTATION_REGISTRY),
    };
  }

  @Get('snapshot')
  @ApiOperation({ summary: 'Retrieve the finalized immutable AuditSnapshot for the latest completed crawl' })
  async getLatestSnapshot(@Param('projectId') projectId: string, @Req() req: any) {
    const orgId = await this.assertProjectOrg(projectId, req);
    if (!this.snapshotService) return { snapshot: null };
    const snapshot = await this.snapshotService.getLatestForProject(orgId, projectId);
    return { snapshot };
  }

  @Get('workflow')
  @ApiOperation({ summary: 'List all 7-status issue workflows and comments for a project' })
  async listWorkflows(@Param('projectId') projectId: string, @Req() req: any) {
    const orgId = await this.assertProjectOrg(projectId, req);
    if (!this.workflowService) return [];
    return this.workflowService.listWorkflows(orgId, projectId);
  }

  @Post('workflow/status')
  @ApiOperation({ summary: 'Update issue status (7 states), assign owner, mark intentional, or dispute finding' })
  async updateWorkflowStatus(
    @Param('projectId') projectId: string,
    @Body()
    body: {
      issueFingerprint: string;
      issueType: string;
      affectedUrl?: string | null;
      status: IssueWorkflowStatus;
      assigneeUserId?: string | null;
      intentionalReason?: string | null;
      disputeReason?: string | null;
      beforeEvidenceJson?: unknown;
      afterEvidenceJson?: unknown;
    },
    @Req() req: any,
  ) {
    const orgId = await this.assertProjectOrg(projectId, req);
    if (!this.workflowService) return null;
    if (body.status === 'FIXED_AND_VERIFIED') {
      throw new BadRequestException('Use workflow/verify to mark a fix complete; the status requires a passing targeted recheck.');
    }
    return this.workflowService.upsertWorkflowStatus({
      organizationId: orgId,
      projectId,
      ...body,
      actorUserId: req?.user?.userId ?? null,
    });
  }

  @Post('workflow/comments')
  @ApiOperation({ summary: 'Add a customer comment to an issue workflow' })
  async addWorkflowComment(
    @Param('projectId') projectId: string,
    @Body()
    body: {
      issueFingerprint: string;
      issueType?: string;
      affectedUrl?: string | null;
      body: string;
    },
    @Req() req: any,
  ) {
    const orgId = await this.assertProjectOrg(projectId, req);
    if (!this.workflowService) return null;
    return this.workflowService.addComment({
      organizationId: orgId,
      projectId,
      ...body,
      authorUserId: req?.user?.userId ?? null,
    });
  }

  @Post('workflow/verify')
  @ApiOperation({ summary: 'Run a targeted live recrawl to verify a completed fix for an issue' })
  async verifyWorkflowFix(
    @Param('projectId') projectId: string,
    @Body()
    body: {
      issueFingerprint: string;
      issueType: string;
      affectedUrl: string;
      beforeEvidence?: unknown;
    },
    @Req() req: any,
  ) {
    const orgId = await this.assertProjectOrg(projectId, req);
    if (!this.workflowService) return null;
    return this.workflowService.verifyFixViaTargetedRecrawl({
      organizationId: orgId,
      projectId,
      ...body,
    });
  }

  @Get('report/pdf')
  @ApiOperation({ summary: 'Export Audit V2 Report as A4 PDF' })
  async getReportPdf(
    @Param('projectId') projectId: string,
    @Query('view') view: 'executive' | 'developer' | undefined,
    @Req() req: any,
    @Res() res: Response,
  ) {
    const orgId = await this.assertProjectOrg(projectId, req);
    const report = await this.reportService.generateForProject(projectId, orgId);
    const project = await this.prisma.project.findFirst({
      where: { id: projectId, organizationId: orgId },
      select: {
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
    const org = project?.organization;
    const whiteLabel = org?.whiteLabelEnabled && org.agencyName
      ? {
          enabled: true,
          agencyName: org.agencyName,
          logoUrl: org.logoUrl,
          brandColor: org.brandColor,
          contactLine: org.contactLine,
          footerText: org.footerText,
        }
      : null;
    const html = renderAuditV2PdfHtml(report, whiteLabel, view ?? 'executive');
    const brandLabel = whiteLabel?.enabled && whiteLabel.agencyName ? `${whiteLabel.agencyName} · Audit Report` : 'Reigel Audit Report';
    const buf = await renderHtmlToPdfBuffer(html, brandLabel, report.executive.domain);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="audit-v2-${view ?? 'executive'}-${report.executive.domain}.pdf"`);
    res.send(buf);
  }
}
