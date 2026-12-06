import { createHash } from 'crypto';
import { PrismaService } from '../../database/prisma.service';

export const PROJECT_MONTHLY_PAGE_LIMIT = 10_000;

/** A credit means one distinct page admitted for fetching in a crawl.
 * Failed fetches count; retrying that page in the same crawl does not.
 * The database lock coordinates every API and worker, including remote hosts.
 */
export async function chargeProjectPage(prisma: PrismaService, jobId: string, url: string): Promise<boolean> {
  const job = await prisma.crawlJob.findUnique({ where: { id: jobId },
    select: { website: { select: { projectId: true, scope: true } } } });
  if (!job) return false;
  const site = job.website;
  const projectId = site.projectId ?? (site.scope.startsWith('competitor:') ? site.scope.slice(11) : null);
  // Standalone legacy websites must be attached to a project before fetching.
  if (!projectId) return false;
  const hash = createHash('sha256').update(url).digest('hex');
  return prisma.$transaction(async (tx) => {
    const now = new Date();
    const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${`crawl-month:${projectId}:${month.toISOString()}`}, 0))`;
    const existing = await tx.$queryRaw<Array<{ present: number }>>`SELECT 1 AS present FROM "ProjectCrawlPageCharge" WHERE "crawlJobId"=${jobId} AND "urlHash"=${hash}`;
    if (existing.length) return true;
    const rows = await tx.$queryRaw<Array<{ used: bigint }>>`SELECT count(*) AS used FROM "ProjectCrawlPageCharge" WHERE "projectId"=${projectId} AND "month"=${month}`;
    if (Number(rows[0].used) >= PROJECT_MONTHLY_PAGE_LIMIT) return false;
    await tx.$executeRaw`INSERT INTO "ProjectCrawlPageCharge" ("crawlJobId", "urlHash", "projectId", "month") VALUES (${jobId}, ${hash}, ${projectId}, ${month})`;
    return true;
  });
}

export async function remainingProjectPages(prisma: PrismaService, projectId: string): Promise<number> {
  const now = new Date();
  const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const rows = await prisma.$queryRaw<Array<{ used: bigint }>>`SELECT count(*) AS used FROM "ProjectCrawlPageCharge" WHERE "projectId"=${projectId} AND "month"=${month}`;
  return Math.max(0, PROJECT_MONTHLY_PAGE_LIMIT - Number(rows[0].used));
}
