import { Body, Controller, Delete, Get, NotFoundException, Param, Post, Req, UseGuards } from '@nestjs/common';
import { IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { ProjectsService } from './projects.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { OrgContextService } from '../organizations/org-context.service';
import { SubscriptionQuotaService } from '../organizations/subscription-quota.service';
import { PlatformAdminService } from '../admin/platform-admin.service';
import { PrismaService } from '../../database/prisma.service';
import { AiTask, MultiAiRouterService } from '../ai-search/multi-ai-router/multi-ai-router.service';

export class ProjectChatDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  question: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  scope?: string;

  @IsOptional()
  context?: Record<string, unknown>;
}

/**
 * The body used to accept `Prisma.ProjectCreateInput` directly, which meant the
 * request chose both the owning organization and the shape of the write. The
 * global ValidationPipe runs with `whitelist: true`, but a Prisma type carries
 * no class-validator metadata, so nothing was stripped and nothing was checked.
 */
export class CreateProjectDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name: string;

  @IsUUID()
  organizationId: string;

  /** Agency-facing retainer label. Free text, matching the Project model. */
  @IsOptional()
  @IsString()
  @MaxLength(100)
  tier?: string;
}

@Controller(['api/projects', 'projects'])
@UseGuards(JwtAuthGuard)
export class ProjectsController {
  constructor(
    private projectsService: ProjectsService,
    private readonly orgContext: OrgContextService,
    private readonly quotaService: SubscriptionQuotaService,
    private readonly platformAdmin: PlatformAdminService,
    private readonly prisma: PrismaService,
    private readonly aiRouter: MultiAiRouterService,
  ) {}

  @Post()
  async createProject(@Req() req: any, @Body() body: CreateProjectDto) {
    // Without this the caller could create a project inside any organization
    // id they cared to type, including one they have never been a member of.
    await this.orgContext.assertCanWrite(req.user.userId, body.organizationId);

    const tier = await this.quotaService.resolveTierForOrganization(body.organizationId);
    await this.quotaService.assertWebsiteQuota(body.organizationId, tier);

    return this.projectsService.createProject({
      name: body.name,
      tier: body.tier,
      organization: { connect: { id: body.organizationId } },
    });
  }

  @Get('org/:orgId')
  async getProjectsByOrganization(@Req() req: any, @Param('orgId') orgId: string) {
    await this.orgContext.assertMembership(req.user.userId, orgId);
    return this.projectsService.getProjectsByOrganization(orgId);
  }

  @Get(':id')
  async getProjectById(@Req() req: any, @Param('id') id: string) {
    const project = await this.projectsService.getProjectById(id);
    if (!project) throw new NotFoundException('Project not found');

    // The id alone proves nothing: it is the project's own organization that
    // decides who may read it.
    await this.orgContext.assertMembership(req.user.userId, project.organizationId);
    return project;
  }

  @Delete(':id')
  async deleteProject(@Req() req: any, @Param('id') id: string) {
    const project = await this.projectsService.getProjectById(id);
    if (!project) throw new NotFoundException('Project not found');

    const isPlatformAdmin = await this.platformAdmin.isPlatformAdmin(req.user?.userId);

    if (!isPlatformAdmin) {
      // Deleting a project destroys crawls, reports, and revokes integrations: manager (OWNER/ADMIN) only.
      await this.orgContext.assertManager(req.user.userId, project.organizationId);
    }

    await this.projectsService.deleteProject(id);
    return { success: true };
  }

  @Post(':id/chat')
  async chatWithProjectData(
    @Req() req: any,
    @Param('id') id: string,
    @Body() dto: ProjectChatDto,
  ) {
    const project = await this.projectsService.getProjectById(id);
    if (!project) throw new NotFoundException('Project not found');
    await this.orgContext.assertMembership(req.user.userId, project.organizationId);

    const completion = await this.aiRouter.generate({
      task: AiTask.SEO_ANALYSIS,
      organizationId: project.organizationId,
      systemInstruction:
        'You are Reigel AI, a senior SEO & Business Growth Analyst. Answer the user using the provided live project data across Website Audit, Organic Search, Competitors, and AI Visibility. Be specific, cite exact numbers/domains/cities, and give clear actionable steps in plain English. Do not use any markdown syntax (no ###, no **, no *, no backticks). Use clean plain text with short section titles and numbered or bulleted (•) points.',
      prompt: `Project: ${project.name}\nScope: ${dto.scope || 'all'}\nLive Project Data:\n${JSON.stringify(dto.context ?? {})}\n\nUser Question: ${dto.question}`,
      maxTokens: 900,
    });

    return {
      answer: completion?.text?.trim() || 'Unable to generate an answer right now. Please try again.',
    };
  }
}
