import { Body, Controller, Delete, Get, Param, Patch, Post, Request, UseGuards } from '@nestjs/common';
import { OrganizationsService, UpdateWhiteLabelDto } from './organizations.service';
import { SubscriptionQuotaService } from './subscription-quota.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AllowWithoutOrganization } from '../auth/allow-without-organization.decorator';
import { Role } from '@prisma/client';

// Every route here is scoped by the caller's user id rather than by a current
// workspace, and an account with no membership yet has to reach them — it is
// the account trying to create or be added to one.
@Controller('organizations')
@UseGuards(JwtAuthGuard)
@AllowWithoutOrganization()
export class OrganizationsController {
  constructor(
    private organizationsService: OrganizationsService,
    private quotaService: SubscriptionQuotaService,
  ) {}

  @Post()
  async createOrganization(@Request() req: any, @Body() body: { name?: string; slug?: string }) {
    return this.organizationsService.createOrganization(req.user.userId, body);
  }

  @Get()
  async getOrganizations(@Request() req: any) {
    return this.organizationsService.getOrganizationsForUser(req.user.userId);
  }

  @Get(':id/members')
  async listMembers(@Request() req: any, @Param('id') id: string) {
    return this.organizationsService.listMembers(id, req.user.userId);
  }

  @Post(':id/members')
  async addMember(@Request() req: any, @Param('id') id: string, @Body() body: { email: string; role?: Role }) {
    return this.organizationsService.addMember(id, req.user.userId, body.email, body.role ?? Role.MEMBER);
  }

  @Patch(':id/members/:memberId')
  async updateMemberRole(
    @Request() req: any,
    @Param('id') id: string,
    @Param('memberId') memberId: string,
    @Body() body: { role: Role },
  ) {
    return this.organizationsService.updateMemberRole(id, req.user.userId, memberId, body.role);
  }

  @Delete(':id/members/:memberId')
  async removeMember(@Request() req: any, @Param('id') id: string, @Param('memberId') memberId: string) {
    await this.organizationsService.removeMember(id, req.user.userId, memberId);
    return { success: true };
  }

  @Post(':id/subscription/claim')
  async claimFreePlan(
    @Request() req: any,
    @Param('id') id: string,
    @Body() body: { tier?: string },
  ) {
    return this.organizationsService.claimFreePlan(id, req.user.userId, body?.tier);
  }

  @Get(':id/white-label')
  async getWhiteLabel(@Request() req: any, @Param('id') id: string) {
    return this.organizationsService.getWhiteLabel(id, req.user.userId);
  }

  @Patch(':id/white-label')
  async updateWhiteLabel(
    @Request() req: any,
    @Param('id') id: string,
    @Body() body: UpdateWhiteLabelDto,
  ) {
    const tier = await this.quotaService.resolveTierForOrganization(id);
    return this.organizationsService.updateWhiteLabel(id, req.user.userId, tier, body);
  }
}

