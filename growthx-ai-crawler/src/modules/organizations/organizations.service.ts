import { BadRequestException, ConflictException, ForbiddenException, HttpException, HttpStatus, Inject, Injectable, NotFoundException, Optional, forwardRef } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { Organization, Role } from '@prisma/client';
import { PLAN_LIMITS, SELF_SERVICE_FREE_TIERS, SubscriptionTier } from './subscription-quota.service';
import { CrawlerGateway } from '../socket/crawler.gateway';
import { TokensService } from '../tokens/tokens.service';

export interface WhiteLabelSettings {
  whiteLabelEnabled: boolean;
  agencyName: string | null;
  logoUrl: string | null;
  brandColor: string | null;
  contactLine: string | null;
  footerText: string | null;
}

export interface UpdateWhiteLabelDto {
  whiteLabelEnabled?: boolean;
  agencyName?: string | null;
  logoUrl?: string | null;
  brandColor?: string | null;
  contactLine?: string | null;
  footerText?: string | null;
}

/** Roles that can manage other members — everyone else can only view. */
const MANAGER_ROLES: ReadonlySet<Role> = new Set([Role.OWNER, Role.ADMIN]);

@Injectable()
export class OrganizationsService {
  constructor(
    private prisma: PrismaService,
    @Optional() private readonly crawlerGateway?: CrawlerGateway,
    @Optional() @Inject(forwardRef(() => TokensService)) private readonly tokens?: TokensService,
  ) {}

  /**
   * Only the name and slug come from the client. Passing the request body to
   * Prisma as-is accepted nested writes too — `members: { create: ... }` could
   * attach any user to the new organization, and a budget could be preset.
   */
  async createOrganization(userId: string, input: { name?: unknown; slug?: unknown }): Promise<Organization> {
    const name = typeof input?.name === 'string' ? input.name.trim() : '';
    const slug = typeof input?.slug === 'string' ? input.slug.trim().toLowerCase() : '';
    if (!name || !slug) throw new BadRequestException('An organization needs a name and a slug.');
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
      throw new BadRequestException('The slug may contain only lowercase letters, numbers and hyphens.');
    }

    const existing = await this.prisma.organization.findUnique({ where: { slug }, select: { id: true } });
    if (existing) throw new ConflictException('That slug is already taken. Choose another.');

    return this.prisma.$transaction(async (tx) => {
      const org = await tx.organization.create({ data: { name, slug } });
      
      await tx.organizationMember.create({
        data: {
          userId,
          organizationId: org.id,
          role: Role.OWNER,
        },
      });

      return org;
    });
  }

  async getOrganizationsForUser(userId: string): Promise<Array<Organization & { planClaimLocked?: boolean }>> {
    const orgs = await this.prisma.organization.findMany({
      where: {
        members: {
          some: { userId },
        },
      },
    });
    if (orgs.length === 0 || !this.prisma.auditLog?.findMany) {
      return orgs;
    }

    const orgIds = orgs.map((o) => o.id);
    const claims = await this.prisma.auditLog
      .findMany({
        where: {
          action: 'SUBSCRIPTION_PLAN_CLAIMED',
          OR: [{ userId }, { organizationId: { in: orgIds } }],
        },
        select: { organizationId: true, userId: true },
      })
      .catch(() => [] as Array<{ organizationId: string | null; userId: string | null }>);

    const userClaimedAny = claims.some((c) => c.userId === userId);
    const claimedOrgIds = new Set(claims.map((c) => c.organizationId).filter(Boolean));

    return orgs.map((org) => ({
      ...org,
      planClaimLocked:
        userClaimedAny ||
        claimedOrgIds.has(org.id) ||
        org.subscriptionTier === 'growth' ||
        org.subscriptionTier === 'agency',
    }));
  }

  /**
   * One-time self-service free plan activation (`founder_free` or `starter` only).
   * - Blocks `growth` and `agency` plans from self-service activation.
   * - Locks the account & organization after first claim so the same user ID
   *   cannot convert or switch plans again without admin/billing approval.
   * - Immediately synchronizes the organization's token wallet allowance.
   */
  async claimFreePlan(organizationId: string, userId: string, rawTier: unknown) {
    const member = await this.prisma.organizationMember.findUnique({
      where: { userId_organizationId: { userId, organizationId } },
      select: { role: true },
    });
    if (!member) throw new NotFoundException('Organization not found');
    if (!MANAGER_ROLES.has(member.role)) {
      throw new ForbiddenException('Only organization owners or admins can select a workspace plan.');
    }

    const normalized = typeof rawTier === 'string' ? rawTier.toLowerCase().trim() : '';
    if (!SELF_SERVICE_FREE_TIERS.has(normalized as SubscriptionTier)) {
      throw new ForbiddenException(
        'Only the first two free plans (Founder Early Access and Starter) are available for self-service activation. Growth and Agency plans are currently locked.',
      );
    }
    const tier = normalized as SubscriptionTier;

    const org = await this.prisma.organization.findUnique({
      where: { id: organizationId },
      select: { id: true, subscriptionTier: true },
    });
    if (!org) throw new NotFoundException('Organization not found');

    if (org.subscriptionTier === 'growth' || org.subscriptionTier === 'agency') {
      throw new ConflictException(
        'This workspace is already on a managed plan and cannot be switched via self-service.',
      );
    }

    if (this.prisma.auditLog?.findFirst) {
      const priorClaim = await this.prisma.auditLog.findFirst({
        where: {
          action: 'SUBSCRIPTION_PLAN_CLAIMED',
          OR: [{ organizationId }, { userId }],
        },
        select: { id: true, details: true },
      });
      if (priorClaim) {
        throw new ConflictException(
          'Your account has already activated a free plan and cannot switch or convert plans again with the same account.',
        );
      }
    }

    await this.prisma.organization.update({
      where: { id: organizationId },
      data: { subscriptionTier: tier },
    });

    if (this.prisma.auditLog?.create) {
      await this.prisma.auditLog.create({
        data: {
          organizationId,
          userId,
          action: 'SUBSCRIPTION_PLAN_CLAIMED',
          resource: `organization:${organizationId}`,
          details: {
            tier,
            creditsMonthly: PLAN_LIMITS[tier].creditsMonthly,
          },
        },
      });
    }

    if (this.tokens?.syncPlanAllowance) {
      await this.tokens.syncPlanAllowance(organizationId, tier, userId);
    }

    return {
      organizationId,
      subscriptionTier: tier,
      planClaimLocked: true,
      limits: PLAN_LIMITS[tier],
    };
  }

  /** Members only: this lists every member's email address. */
  async listMembers(organizationId: string, requesterId: string) {
    const requester = await this.prisma.organizationMember.findUnique({
      where: { userId_organizationId: { userId: requesterId, organizationId } },
      select: { id: true },
    });
    if (!requester) throw new NotFoundException('Organization not found');

    const members = await this.prisma.organizationMember.findMany({
      where: { organizationId },
      include: { user: { select: { id: true, email: true, firstName: true, lastName: true } } },
      orderBy: { createdAt: 'asc' },
    });
    return members.map((m) => ({
      id: m.id,
      role: m.role,
      joinedAt: m.createdAt,
      userId: m.user.id,
      email: m.user.email,
      firstName: m.user.firstName,
      lastName: m.user.lastName,
    }));
  }

  /**
   * Attaches an already-registered user to the org by email.
   *
   * There is no outbound email in this system yet, so this cannot invite
   * someone who hasn't signed up — it can only be honest about that rather
   * than pretending to send an invite that never arrives.
   */
  async addMember(organizationId: string, requesterId: string, email: string, role: Role) {
    assertRole(role);
    const requester = await this.assertManager(organizationId, requesterId);
    if (role === Role.OWNER) assertOwner(requester.role);

    const user = await this.prisma.user.findUnique({ where: { email: email.toLowerCase().trim() } });
    if (!user) {
      throw new NotFoundException(
        `No GrowthX AI account exists for ${email}. They need to create one at /register before you can add them to this organization.`,
      );
    }

    const existing = await this.prisma.organizationMember.findUnique({
      where: { userId_organizationId: { userId: user.id, organizationId } },
    });
    if (existing) throw new ConflictException(`${email} is already a member of this organization.`);

    const member = await this.prisma.organizationMember.create({
      data: { userId: user.id, organizationId, role },
      include: { user: { select: { id: true, email: true, firstName: true, lastName: true } } },
    });
    return {
      id: member.id,
      role: member.role,
      joinedAt: member.createdAt,
      userId: member.user.id,
      email: member.user.email,
      firstName: member.user.firstName,
      lastName: member.user.lastName,
    };
  }

  async updateMemberRole(organizationId: string, requesterId: string, memberId: string, role: Role) {
    assertRole(role);
    const requester = await this.assertManager(organizationId, requesterId);
    const member = await this.requireMember(organizationId, memberId);
    // An admin managing members must not be able to make an owner, or unmake one.
    if (member.role === Role.OWNER || role === Role.OWNER) assertOwner(requester.role);

    if (member.role === Role.OWNER && role !== Role.OWNER) {
      await this.assertNotLastOwner(organizationId, member.id);
    }

    return this.prisma.organizationMember.update({ where: { id: memberId }, data: { role } });
  }

  async removeMember(organizationId: string, requesterId: string, memberId: string) {
    const requester = await this.assertManager(organizationId, requesterId);
    const member = await this.requireMember(organizationId, memberId);
    if (member.role === Role.OWNER) assertOwner(requester.role);

    if (member.role === Role.OWNER) {
      await this.assertNotLastOwner(organizationId, member.id);
    }

    await this.prisma.organizationMember.delete({ where: { id: memberId } });
    // Immediately revoke any active WebSocket room subscriptions held by this user for this org.
    this.crawlerGateway?.revokeOrganizationAccess(member.userId, organizationId);
  }

  async getWhiteLabel(organizationId: string, requesterId: string): Promise<WhiteLabelSettings> {
    if (!requesterId) throw new NotFoundException('Organization not found');
    const requester = await this.prisma.organizationMember.findUnique({
      where: { userId_organizationId: { userId: requesterId, organizationId } },
      select: { id: true },
    });
    if (!requester) throw new NotFoundException('Organization not found');

    const org = await this.prisma.organization.findUnique({
      where: { id: organizationId },
      select: {
        whiteLabelEnabled: true,
        agencyName: true,
        logoUrl: true,
        brandColor: true,
        contactLine: true,
        footerText: true,
      },
    });
    if (!org) throw new NotFoundException('Organization not found');
    return org;
  }

  async updateWhiteLabel(
    organizationId: string,
    requesterId: string,
    tier: SubscriptionTier,
    dto: UpdateWhiteLabelDto,
  ): Promise<WhiteLabelSettings> {
    await this.assertManager(organizationId, requesterId);

    // Enforce tier gating: White-labeling is exclusive to the Agency plan
    if (dto.whiteLabelEnabled && tier !== 'agency') {
      throw new HttpException(
        {
          error: 'TIER_UPGRADE_REQUIRED',
          metric: 'whiteLabel',
          tier,
          message: 'White-labeling is exclusive to the Agency plan. Upgrade your subscription to add custom agency branding and remove Reigel badges.',
        },
        HttpStatus.PAYMENT_REQUIRED,
      );
    }

    // Input validations
    if (dto.agencyName !== undefined && dto.agencyName !== null) {
      if (typeof dto.agencyName !== 'string' || dto.agencyName.trim().length > 100) {
        throw new BadRequestException('Agency name must be 100 characters or fewer.');
      }
    }

    if (dto.brandColor !== undefined && dto.brandColor !== null && dto.brandColor !== '') {
      if (typeof dto.brandColor !== 'string' || !/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(dto.brandColor.trim())) {
        throw new BadRequestException('Brand color must be a valid hex color code (e.g. #4F46E5).');
      }
    }

    if (dto.contactLine !== undefined && dto.contactLine !== null) {
      if (typeof dto.contactLine !== 'string' || dto.contactLine.trim().length > 200) {
        throw new BadRequestException('Contact line must be 200 characters or fewer.');
      }
    }

    if (dto.footerText !== undefined && dto.footerText !== null) {
      if (typeof dto.footerText !== 'string' || dto.footerText.trim().length > 500) {
        throw new BadRequestException('Footer text must be 500 characters or fewer.');
      }
    }

    return this.prisma.organization.update({
      where: { id: organizationId },
      data: {
        ...(dto.whiteLabelEnabled !== undefined ? { whiteLabelEnabled: Boolean(dto.whiteLabelEnabled) } : {}),
        ...(dto.agencyName !== undefined ? { agencyName: dto.agencyName ? dto.agencyName.trim() : null } : {}),
        ...(dto.logoUrl !== undefined ? { logoUrl: dto.logoUrl ? dto.logoUrl.trim() : null } : {}),
        ...(dto.brandColor !== undefined ? { brandColor: dto.brandColor ? dto.brandColor.trim() : null } : {}),
        ...(dto.contactLine !== undefined ? { contactLine: dto.contactLine ? dto.contactLine.trim() : null } : {}),
        ...(dto.footerText !== undefined ? { footerText: dto.footerText ? dto.footerText.trim() : null } : {}),
      },
      select: {
        whiteLabelEnabled: true,
        agencyName: true,
        logoUrl: true,
        brandColor: true,
        contactLine: true,
        footerText: true,
      },
    });
  }

  private async requireMember(organizationId: string, memberId: string) {
    const member = await this.prisma.organizationMember.findFirst({ where: { id: memberId, organizationId } });
    if (!member) throw new NotFoundException('Member not found in this organization.');
    return member;
  }

  private async assertManager(organizationId: string, requesterId: string) {
    const requester = await this.prisma.organizationMember.findUnique({
      where: { userId_organizationId: { userId: requesterId, organizationId } },
    });
    if (!requester || !MANAGER_ROLES.has(requester.role)) {
      throw new ForbiddenException('Only owners and admins can manage team members.');
    }
    return requester;
  }

  private async assertNotLastOwner(organizationId: string, excludingMemberId: string) {
    const otherOwners = await this.prisma.organizationMember.count({
      where: { organizationId, role: Role.OWNER, id: { not: excludingMemberId } },
    });
    if (otherOwners === 0) {
      throw new ConflictException('An organization must keep at least one owner.');
    }
  }
}

function assertRole(role: unknown): asserts role is Role {
  if (!Object.values(Role).includes(role as Role)) {
    throw new BadRequestException(`Role must be one of ${Object.values(Role).join(', ')}.`);
  }
}

function assertOwner(role: Role) {
  if (role !== Role.OWNER) {
    throw new ForbiddenException('Only an owner can grant, change or remove the owner role.');
  }
}
