import { Body, Controller, ForbiddenException, Get, Param, Post, Req, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AuditReportService } from './audit-report.service';

@ApiTags('Website Audit Report')
@Controller('api/projects/:projectId/audit-report')
@UseGuards(JwtAuthGuard)
export class AuditReportController {
  constructor(private readonly reports: AuditReportService) {}

  private requireOrgId(req: any): string {
    const orgId = req?.organizationId;
    if (!orgId) {
      throw new ForbiddenException('Organization context is required.');
    }
    return orgId;
  }

  @Post()
  @ApiOperation({
    summary: 'The whole Website Audit as one plain-language report, written by AI',
    description: 'A POST because it spends model tokens. The facts are returned even when the analysis fails.',
  })
  generate(@Param('projectId') projectId: string, @Body() body: { crawlJobId?: string }, @Req() req: any) {
    return this.reports.generate(projectId, this.requireOrgId(req), body?.crawlJobId);
  }

  @Get('latest')
  @ApiOperation({ summary: 'The most recently generated Website Audit report, or null' })
  latest(@Param('projectId') projectId: string, @Req() req: any) {
    return this.reports.latest(projectId, this.requireOrgId(req));
  }

  @Post('pdf')
  @ApiOperation({ summary: 'Download a boardroom-grade Executive Website Audit PDF' })
  async exportPdf(@Param('projectId') projectId: string, @Body() body: { snapshotId?: string }, @Req() req: any, @Res() res: Response) {
    const { buffer, filename } = await this.reports.exportPdf(projectId, this.requireOrgId(req), body?.snapshotId);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Length', String(buffer.length));
    res.send(buffer);
  }
}
