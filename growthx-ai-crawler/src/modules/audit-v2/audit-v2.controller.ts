import { Body, Controller, Get, Header, Param, Post, Query, Req, Res, UseGuards, ForbiddenException } from '@nestjs/common';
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
  ) {}

  private async assertProjectOrg(projectId: string, req: any) {
    const orgId = req?.organizationId;
    if (!orgId) return;
    const project = await this.prisma.project.findFirst({
      where: { id: projectId, organizationId: orgId },
      select: { id: true },
    });
    if (!project) throw new ForbiddenException('Project not accessible in current organization.');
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
    await this.assertProjectOrg(projectId, req);
    const report = await this.reportService.generateForProject(projectId);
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
    await this.assertProjectOrg(projectId, req);
    const report = await this.reportService.generateForProject(projectId);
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
    await this.assertProjectOrg(projectId, req);
    return this.phase6.recordFeedback({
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
    await this.assertProjectOrg(projectId, req);
    const report = await this.reportService.generateForProject(projectId);
    const csv = this.reportService.toCsv(report);
    res.setHeader('Content-Disposition', `attachment; filename="audit-v2-${report.executive.domain}.csv"`);
    res.send(csv);
  }

  @Get('report/pdf')
  @ApiOperation({ summary: 'Export Audit V2 Report as A4 PDF' })
  async getReportPdf(@Param('projectId') projectId: string, @Req() req: any, @Res() res: Response) {
    await this.assertProjectOrg(projectId, req);
    const report = await this.reportService.generateForProject(projectId);
    const html = renderAuditV2PdfHtml(report);
    const buf = await renderHtmlToPdfBuffer(html, 'Reigel Audit V2', report.executive.domain);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="audit-v2-${report.executive.domain}.pdf"`);
    res.send(buf);
  }
}
