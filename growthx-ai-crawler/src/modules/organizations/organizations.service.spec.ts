import { Test, TestingModule } from '@nestjs/testing';
import { Role } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { OrganizationsService } from './organizations.service';

describe('OrganizationsService', () => {
  let service: OrganizationsService;
  let tx: { organization: { create: jest.Mock }; organizationMember: { create: jest.Mock } };
  let prisma: any;

  beforeEach(async () => {
    tx = {
      organization: { create: jest.fn().mockResolvedValue({ id: 'org_1', name: 'Acme' }) },
      organizationMember: { create: jest.fn().mockResolvedValue({}) },
    };
    prisma = {
      $transaction: jest.fn().mockImplementation((cb: any) => cb(tx)),
      organization: {
        findMany: jest.fn().mockResolvedValue([{ id: 'org_1' }]),
        findUnique: jest.fn().mockResolvedValue(null),
      },
      organizationMember: {
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
        update: jest.fn().mockResolvedValue({}),
        delete: jest.fn().mockResolvedValue({}),
        count: jest.fn().mockResolvedValue(1),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [OrganizationsService, { provide: PrismaService, useValue: prisma }],
    }).compile();
    service = module.get(OrganizationsService);
  });

  it('makes the creator the OWNER in the same transaction', async () => {
    const result = await service.createOrganization('u1', { name: 'Acme', slug: 'acme' } as any);

    expect(result).toMatchObject({ id: 'org_1' });
    expect(tx.organizationMember.create).toHaveBeenCalledWith({
      data: { userId: 'u1', organizationId: 'org_1', role: Role.OWNER },
    });
    // Both writes must be atomic — an org with no owner is unreachable.
    expect(prisma.$transaction).toHaveBeenCalled();
  });

  it('lists only organizations the user is a member of', async () => {
    await service.getOrganizationsForUser('u1');
    expect(prisma.organization.findMany).toHaveBeenCalledWith({
      where: { members: { some: { userId: 'u1' } } },
    });
  });

  it('stores only the name and slug, never nested writes from the request', async () => {
    await service.createOrganization('u1', {
      name: 'Acme',
      slug: 'acme',
      members: { create: [{ userId: 'victim', role: Role.OWNER }] },
      aiMonthlyBudgetUsd: 0,
    } as any);

    expect(tx.organization.create).toHaveBeenCalledWith({ data: { name: 'Acme', slug: 'acme' } });
  });

  it('refuses a slug that is already taken, instead of failing with a 500', async () => {
    prisma.organization.findUnique.mockResolvedValue({ id: 'org_other' });
    await expect(service.createOrganization('u1', { name: 'Acme', slug: 'acme' })).rejects.toThrow('already taken');
  });

  it("does not list another organization's members", async () => {
    prisma.organizationMember.findUnique.mockResolvedValue(null);
    await expect(service.listMembers('org_other', 'u1')).rejects.toThrow('Organization not found');
    expect(prisma.organizationMember.findMany).not.toHaveBeenCalled();
  });

  describe('owner role', () => {
    const asAdmin = () => prisma.organizationMember.findUnique.mockResolvedValue({ id: 'm_admin', role: Role.ADMIN });

    it('an admin cannot demote an owner', async () => {
      asAdmin();
      prisma.organizationMember.findFirst.mockResolvedValue({ id: 'm_owner', role: Role.OWNER });
      await expect(service.updateMemberRole('org_1', 'u_admin', 'm_owner', Role.MEMBER)).rejects.toThrow('Only an owner');
      expect(prisma.organizationMember.update).not.toHaveBeenCalled();
    });

    it('an admin cannot make someone an owner', async () => {
      asAdmin();
      prisma.organizationMember.findFirst.mockResolvedValue({ id: 'm2', role: Role.MEMBER });
      await expect(service.updateMemberRole('org_1', 'u_admin', 'm2', Role.OWNER)).rejects.toThrow('Only an owner');
    });

    it('an admin cannot remove an owner', async () => {
      asAdmin();
      prisma.organizationMember.findFirst.mockResolvedValue({ id: 'm_owner', role: Role.OWNER });
      await expect(service.removeMember('org_1', 'u_admin', 'm_owner')).rejects.toThrow('Only an owner');
      expect(prisma.organizationMember.delete).not.toHaveBeenCalled();
    });

    it('rejects an unknown role instead of failing in the database', async () => {
      await expect(service.updateMemberRole('org_1', 'u1', 'm2', 'SUPERUSER' as Role)).rejects.toThrow('Role must be one of');
    });
  });

  describe('White-Label Settings', () => {
    it('retrieves white label settings for an authorized organization member', async () => {
      prisma.organizationMember.findUnique.mockResolvedValue({ id: 'mem_1' });
      prisma.organization.findUnique.mockResolvedValue({
        whiteLabelEnabled: true,
        agencyName: 'Apex Growth Agency',
        logoUrl: 'https://apex.com/logo.png',
        brandColor: '#4F46E5',
        contactLine: 'support@apex.com',
        footerText: 'Prepared by Apex',
      });

      const res = await service.getWhiteLabel('org_1', 'u1');
      expect(res.agencyName).toBe('Apex Growth Agency');
      expect(res.whiteLabelEnabled).toBe(true);
      expect(prisma.organizationMember.findUnique).toHaveBeenCalledWith({
        where: { userId_organizationId: { userId: 'u1', organizationId: 'org_1' } },
        select: { id: true },
      });
    });

    it('rejects reading white-label branding for an unrelated user or user with no organization (Low #24)', async () => {
      prisma.organizationMember.findUnique.mockResolvedValue(null);

      await expect(service.getWhiteLabel('org_other', 'u_outsider')).rejects.toThrow('Organization not found');
      await expect(service.getWhiteLabel('org_other', '')).rejects.toThrow('Organization not found');
      expect(prisma.organization.findUnique).not.toHaveBeenCalled();
    });

    it('rejects enabling white-label on Starter or Growth plans', async () => {
      prisma.organizationMember.findUnique.mockResolvedValue({ role: Role.OWNER });

      await expect(
        service.updateWhiteLabel('org_1', 'u1', 'growth', {
          whiteLabelEnabled: true,
          agencyName: 'Apex Agency',
        }),
      ).rejects.toThrow('White-labeling is exclusive to the Agency plan');
    });

    it('permits enabling white-label on the Agency plan', async () => {
      prisma.organizationMember.findUnique.mockResolvedValue({ role: Role.OWNER });
      prisma.organization.update = jest.fn().mockResolvedValue({
        whiteLabelEnabled: true,
        agencyName: 'Apex Agency',
        logoUrl: 'https://apex.com/logo.png',
        brandColor: '#4F46E5',
        contactLine: 'support@apex.com',
        footerText: 'Prepared by Apex',
      });

      const res = await service.updateWhiteLabel('org_1', 'u1', 'agency', {
        whiteLabelEnabled: true,
        agencyName: 'Apex Agency',
        brandColor: '#4F46E5',
      });

      expect(res.whiteLabelEnabled).toBe(true);
      expect(res.agencyName).toBe('Apex Agency');
      expect(prisma.organization.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'org_1' },
          data: expect.objectContaining({
            whiteLabelEnabled: true,
            agencyName: 'Apex Agency',
            brandColor: '#4F46E5',
          }),
        }),
      );
    });

    it('rejects invalid hex brand color format', async () => {
      prisma.organizationMember.findUnique.mockResolvedValue({ role: Role.OWNER });

      await expect(
        service.updateWhiteLabel('org_1', 'u1', 'agency', {
          brandColor: 'not-a-color',
        }),
      ).rejects.toThrow('Brand color must be a valid hex color code');
    });
  });

  describe('claimFreePlan', () => {
    it('blocks Agency and Growth from self-service activation', async () => {
      prisma.organizationMember.findUnique.mockResolvedValue({ role: Role.OWNER });

      await expect(service.claimFreePlan('org_1', 'u1', 'agency')).rejects.toThrow(
        /first two free plans/i,
      );
      await expect(service.claimFreePlan('org_1', 'u1', 'growth')).rejects.toThrow(
        /first two free plans/i,
      );
    });

    it('activates a free plan once, syncs tokens, and locks subsequent switches with the same user ID', async () => {
      const tokensMock: any = { syncPlanAllowance: jest.fn().mockResolvedValue({}) };
      const svcWithTokens = new OrganizationsService(prisma, undefined, tokensMock);

      prisma.organizationMember.findUnique.mockResolvedValue({ role: Role.OWNER });
      prisma.organization.findUnique.mockResolvedValue({ id: 'org_1', subscriptionTier: 'founder_free' });
      prisma.organization.update = jest.fn().mockResolvedValue({ id: 'org_1', subscriptionTier: 'starter' });
      prisma.auditLog = {
        findFirst: jest.fn().mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'log_1' }),
        create: jest.fn().mockResolvedValue({ id: 'log_1' }),
      };

      const first = await svcWithTokens.claimFreePlan('org_1', 'u1', 'starter');
      expect(first.subscriptionTier).toBe('starter');
      expect(first.planClaimLocked).toBe(true);
      expect(tokensMock.syncPlanAllowance).toHaveBeenCalledWith('org_1', 'starter', 'u1');
      expect(prisma.auditLog.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            action: 'SUBSCRIPTION_PLAN_CLAIMED',
            organizationId: 'org_1',
            userId: 'u1',
          }),
        }),
      );

      // Second attempt with same user ID or org ID is permanently rejected
      await expect(svcWithTokens.claimFreePlan('org_1', 'u1', 'founder_free')).rejects.toThrow(
        /already activated a free plan/i,
      );
    });
  });
});
