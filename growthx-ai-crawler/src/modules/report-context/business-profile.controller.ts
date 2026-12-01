import { Body, Controller, Get, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { BusinessBrainService, UpdateBusinessProfileInput } from './business-brain.service';

@ApiTags('Business Profile')
@Controller('api/projects/:projectId/business-profile')
@UseGuards(JwtAuthGuard)
export class BusinessProfileController {
  constructor(private readonly brain: BusinessBrainService) {}

  @Get()
  @ApiOperation({ summary: 'Read the project Business Brain (what you sell, where you serve, how you operate)' })
  getProfile(@Param('projectId') projectId: string, @Req() req: any) {
    return this.brain.getForProject(projectId, req?.organizationId);
  }

  @Patch()
  @ApiOperation({ summary: 'Update and confirm the project Business Brain (used across all reports & competitor scoping)' })
  updateProfile(
    @Param('projectId') projectId: string,
    @Body() body: UpdateBusinessProfileInput,
  ) {
    return this.brain.updateForProject(projectId, body ?? {});
  }

  @Post('refresh')
  @ApiOperation({ summary: 'Re-read the latest Website Audit crawl to refresh the Business Brain' })
  refreshProfile(@Param('projectId') projectId: string, @Req() req: any) {
    return this.brain.extractFromLatestCrawl(projectId, {
      organizationId: req?.organizationId,
      force: true,
    });
  }
}
