import { Body, Controller, Get, NotFoundException, Param, Post, Req, UseGuards } from '@nestjs/common';
import { IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { OrgContextService } from '../organizations/org-context.service';
import { ProjectsService } from '../projects/projects.service';
import { DiagnosisService } from './diagnosis.service';

export class RunDiagnosisDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  question: string;

  @IsOptional()
  context?: Record<string, unknown>;
}

@Controller(['api/projects/:projectId/diagnosis', 'projects/:projectId/diagnosis'])
@UseGuards(JwtAuthGuard)
export class DiagnosisController {
  constructor(
    private readonly diagnosisService: DiagnosisService,
    private readonly projectsService: ProjectsService,
    private readonly orgContext: OrgContextService,
  ) {}

  @Post()
  async runDiagnosis(
    @Req() req: any,
    @Param('projectId') projectId: string,
    @Body() dto: RunDiagnosisDto,
  ) {
    const project = await this.projectsService.getProjectById(projectId);
    if (!project) throw new NotFoundException('Project not found');
    await this.orgContext.assertMembership(req.user.userId, project.organizationId);
    return this.diagnosisService.investigate(projectId, dto.question, dto.context);
  }

  @Get()
  async listDiagnoses(@Req() req: any, @Param('projectId') projectId: string) {
    const project = await this.projectsService.getProjectById(projectId);
    if (!project) throw new NotFoundException('Project not found');
    await this.orgContext.assertMembership(req.user.userId, project.organizationId);
    return this.diagnosisService.getHistory(projectId);
  }
}
