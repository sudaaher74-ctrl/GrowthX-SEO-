import { ExecutionContext, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';
import { PrismaService } from '../../database/prisma.service';
import { ALLOW_WITHOUT_ORGANIZATION } from './allow-without-organization.decorator';
import { ROLES_KEY } from './roles.decorator';

const READ_ONLY_METHODS: ReadonlySet<string> = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Authenticates the request and puts the caller's organization where the API
 * expects to find it.
 *
 * Passport writes the validated principal to `request.user`, but 72 call sites
 * across this codebase read `request.organizationId` — the shape the strategy's
 * own comment anticipated a middleware would provide. No middleware ever
 * existed, so every one of those reads was `undefined`: services that scope a
 * query with `...(organizationId ? { organizationId } : {})` silently dropped
 * the tenant filter, and writes that require the column failed outright.
 *
 * Mapping it in one place fixes every call site without touching them, and
 * keeps the value sourced from the verified principal rather than from
 * anything the client sends.
 */
@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  private readonly logger = new Logger(JwtAuthGuard.name);

  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {
    super();
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    // Signs every unauthenticated request in as the seeded dev user. Opt-in
    // only: keying it off NODE_ENV alone meant any server started without
    // NODE_ENV=production accepted requests with no token at all.
    if (process.env.AUTH_DEV_BYPASS === 'true' && process.env.NODE_ENV !== 'production') {
      const request = context.switchToHttp().getRequest();
      try {
        const user = await this.prisma.user.findUnique({ where: { email: 'dev@growthx.ai' } });
        if (user) {
          const membership = await this.prisma.organizationMember.findFirst({ where: { userId: user.id } });
          if (membership) {
            request.user = { userId: user.id, email: user.email, organizationId: membership.organizationId };
            request.organizationId = membership.organizationId;
            await this.assertProjectScope(request, context);
            return true;
          }
        }
      } catch (_err) {}
    }

    const allowed = (await super.canActivate(context)) as boolean;
    if (!allowed) return false;

    const request = context.switchToHttp().getRequest();
    request.organizationId = request.user?.organizationId;

    // An account with no membership row resolves to no organization. Letting
    // that through is worse than refusing it: a read scoped with
    // `where: { organizationId }` silently drops the filter when the value is
    // undefined — returning another tenant's rows — while a write that requires
    // the column fails deep inside Prisma as an unhandled 500 naming nothing.
    if (!request.organizationId && !this.allowsNoOrganization(context)) {
      this.logger.warn(
        `${request.user?.email ?? 'a signed-in user'} belongs to no organization; refused ` +
          `${request.method} ${request.url}. Repair with: ` +
          'npx ts-node scripts/check-memberships.ts --attach <email> --org <slug>',
      );
      throw new ForbiddenException(
        'Your account is not a member of any organization, so there is no workspace to act on. ' +
          'Ask an administrator to attach your account to the workspace.',
      );
    }

    await this.assertProjectScope(request, context);
    return true;
  }

  /**
   * Every `/api/projects/:projectId/...` route acts on one project, and most
   * services load it by id alone. Without this, any signed-in user of any
   * organization could read or change another customer's project by its id.
   *
   * Checked once here, for every such route, against the caller's actual
   * memberships. A project the caller cannot see answers 404 rather than 403,
   * so its existence is not confirmed either. The request is then scoped to
   * the project's own organization, which is also right for a member of
   * several organizations acting outside their default one.
   */
  private async assertProjectScope(request: any, context: ExecutionContext): Promise<void> {
    const projectId = request.params?.projectId;
    if (!projectId) return;

    const userId = request.user?.userId;
    const project = await this.prisma.project.findUnique({
      where: { id: String(projectId) },
      select: { organizationId: true },
    });
    const membership =
      project && userId
        ? await this.prisma.organizationMember.findUnique({
            where: { userId_organizationId: { userId, organizationId: project.organizationId } },
            select: { id: true, role: true },
          })
        : null;

    if (!project || !membership) {
      throw new NotFoundException('Project not found');
    }

    // A viewer may look but not change: every write on a project route is
    // refused for that role. Reads are GET/HEAD/OPTIONS by convention here.
    if (membership.role === 'VIEWER' && !READ_ONLY_METHODS.has(String(request.method).toUpperCase())) {
      throw new ForbiddenException('Your role in this organization is view-only.');
    }

    // Actions marked @Roles(...) — deleting, approving a fix, publishing,
    // connecting an account — need one of those roles in the project's org.
    const required = this.reflector.getAllAndOverride<string[]>(ROLES_KEY, [context.getHandler(), context.getClass()]);
    if (required?.length && !required.includes(membership.role)) {
      throw new ForbiddenException('Only an organization owner or admin can do this.');
    }

    request.organizationId = project.organizationId;
    request.membershipRole = membership.role;
    if (request.user) {
      request.user.organizationId = project.organizationId;
      request.user.membershipRole = membership.role;
    }
  }

  /** Routes an account must be able to reach before it belongs anywhere. */
  private allowsNoOrganization(context: ExecutionContext): boolean {
    return Boolean(
      this.reflector.getAllAndOverride<boolean>(ALLOW_WITHOUT_ORGANIZATION, [
        context.getHandler(),
        context.getClass(),
      ]),
    );
  }
}
