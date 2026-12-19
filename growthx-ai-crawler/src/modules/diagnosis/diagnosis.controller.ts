import { Body, Controller, Get, NotFoundException, Param, Post, Req, UseGuards } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsArray, IsIn, IsNotEmpty, IsOptional, IsString, MaxLength, ValidateNested } from 'class-validator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { OrgContextService } from '../organizations/org-context.service';
import { ProjectsService } from '../projects/projects.service';
import { DiagnosisService, formatDiagnosisAsText } from './diagnosis.service';

export class DiagnosisHistoryTurnDto {
  @IsIn(['user', 'assistant'])
  role: 'user' | 'assistant';

  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  text: string;
}

export class DiagnosisPageContextDto {
  @IsOptional()
  @IsString()
  @MaxLength(300)
  currentRoute?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  activePageUrl?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  activeTab?: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  activeEntity?: string;
}

export class RunDiagnosisDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  question: string;

  @IsOptional()
  @IsIn([7, 28, 90])
  rangeDays?: 7 | 28 | 90;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => DiagnosisHistoryTurnDto)
  history?: DiagnosisHistoryTurnDto[];

  @IsOptional()
  @ValidateNested()
  @Type(() => DiagnosisPageContextDto)
  context?: DiagnosisPageContextDto;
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
    const result = await this.diagnosisService.investigate(projectId, dto.question, {
      rangeDays: dto.rangeDays,
      history: dto.history?.slice(-6),
      pageContext: dto.context ?? null,
    });
    return {
      ...result,
      formattedText: formatDiagnosisAsText(result),
    };
  }

  @Get()
  async listDiagnoses(@Req() req: any, @Param('projectId') projectId: string) {
    const project = await this.projectsService.getProjectById(projectId);
    if (!project) throw new NotFoundException('Project not found');
    await this.orgContext.assertMembership(req.user.userId, project.organizationId);
    return this.diagnosisService.getHistory(projectId);
  }
}
