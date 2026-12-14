#!/usr/bin/env node
// Execute inside the API container: docker exec -i CONTAINER node - --start DOMAIN < this-file
// Or: docker exec -i CONTAINER node - --status JOB_ID < this-file
// Tokens are short-lived, remain in memory and use an existing site's manager;
// requests still pass normal authentication, membership and quota checks.
async function main() {
  const [mode, target] = process.argv.slice(2);
  if (mode === '--help') { console.log('Run inside API: node - --start DOMAIN | --status JOB_ID | --verify JOB_ID'); return; }
  if (!['--start', '--status', '--verify', '--cancel'].includes(mode) || !target) throw new Error('Invalid smoke-test arguments');
  const { PrismaClient } = require('@prisma/client');
  const jwt = require('jsonwebtoken');
  const db = new PrismaClient();
  try {
    const prior = mode === '--start' ? undefined : await db.crawlJob.findUnique({ where: { id: target }, select: { websiteId: true } });
    const website = await db.website.findFirst({ where: mode === '--start' ? { domain: target, projectId: { not: null }, OR: [{ scope: 'own' }, { scope: { startsWith: 'claim:' } }] } : { id: prior?.websiteId || 'missing' },
      select: { id: true, domain: true, project: { select: { organizationId: true } } } });
    if (!website?.project) throw new Error('No workspace-owned test site');
    const member = await db.organizationMember.findFirst({ where: { organizationId: website.project.organizationId, role: { in: ['OWNER', 'ADMIN'] } }, select: { userId: true } });
    if (!member) throw new Error('No existing manager for test site');
    const token = jwt.sign({ sub: member.userId, organizationId: website.project.organizationId, type: 'access' }, process.env.JWT_SECRET, { expiresIn: '15m' });
    async function api(path, body) {
      const response = await fetch(`http://127.0.0.1:3000/api/${path}`, { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(30000) });
      if (!response.ok) throw Object.assign(new Error('API request failed'), { code: `HTTP_${response.status}` });
      return response.json();
    }
    if (mode === '--start') {
      const result = await api('crawls/start', { websiteId: website.id, pageLimit: 1500, maxConcurrency: 2, maxDepth: 25, useSitemap: true });
      console.log(JSON.stringify({ website: website.domain, jobId: result.jobId, submittedAt: new Date().toISOString() })); return;
    }
    if (mode === '--cancel') {
      await api(`crawls/${encodeURIComponent(target)}/cancel`, {});
      console.log(JSON.stringify({ cancelledTestJob: target })); return;
    }
    const job = await api(`crawls/${encodeURIComponent(target)}`);
    const pages = [];
    for (let page = 1; ; page++) {
      const result = await api(`crawls/${encodeURIComponent(target)}/pages?page=${page}&limit=200`);
      pages.push(...result.data);
      if (!result.data.length || page * 200 >= result.meta.total) break;
    }
    const inventory = await db.crawlFrontier.groupBy({ by: ['state'], where: { crawlJobId: target }, _count: true });
    const failedFetches = pages.filter(page => page.fetchErrorKind || page.blockedSuspected || page.indexability === 'UNKNOWN' || !(page.statusCode >= 200 && page.statusCode < 300)).length;
    const pending = inventory.filter(row => ['PENDING', 'IN_PROGRESS'].includes(row.state)).reduce((sum, row) => sum + row._count, 0);
    const coverage = job.qualityDiagnostics?.crawlStatus;
    const passed = job.status === 'COMPLETED' && pages.length > 0 && pages.length === job.pagesCrawled && failedFetches === 0 && pending === 0 && !['PARTIAL','LIMIT_REACHED'].includes(coverage);
    console.log(JSON.stringify({ jobId: target, website: website.domain, status: job.status, pagesCrawled: job.pagesCrawled, pagesDiscovered: job.pagesDiscovered,
      actualPages: pages.length, failedFetches, renderedPages: pages.filter(page => page.jsRequired).length, unknownPages: pages.filter(page => page.indexability === 'UNKNOWN').length,
      pagesWithHeadings: pages.filter(page => page.h1?.length).length, pagesWithDatabaseHtml: pages.filter(page => page.rawHtml || page.renderedHtml).length,
      cappedHtmlCopies: pages.filter(page => [page.rawHtml, page.renderedHtml].some(html => html?.includes('<!-- truncated by the crawler -->'))).length,
      coverage, startedAt: job.startedAt, finishedAt: job.finishedAt, inventory, passed }));
    if (mode === '--verify' && !passed) process.exitCode = 1;
  } finally { await db.$disconnect(); }
}
main().catch(error => { console.error(`Smoke check failed (${error.code || error.name}); inspect private service logs.`); process.exitCode = 1; });
