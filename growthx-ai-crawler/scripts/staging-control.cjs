'use strict';

const crypto = require('crypto');
const { NestFactory } = require('@nestjs/core');
const { AppModule } = require('../dist/app.module');
const { PrismaService } = require('../dist/database/prisma.service');
const { CrawlerService } = require('../dist/modules/crawler/crawler.service');
const { StorageService } = require('../dist/storage/storage.service');
const { Queue } = require('bullmq');
const IORedis = require('ioredis');

const fixtureOrigin = 'http://stage-fixture:8080';
const marker = 'REIGEL-IMMUNITY09-SYNTHETIC-STAGING-CONTENT';

async function appContext() {
  process.env.WORKER_MODE = 'false';
  process.env.DISABLE_WORKERS = 'true';
  process.env.SCHEDULER_ENABLED = 'false';
  return NestFactory.createApplicationContext(AppModule, { logger: false });
}

async function startCrawl(mode) {
  const app = await appContext();
  try {
    const prisma = app.get(PrismaService);
    const crawler = app.get(CrawlerService);
    const org = await prisma.organization.upsert({ where: { slug: 'synthetic-reliability' },
      create: { name: 'Synthetic staging', slug: 'synthetic-reliability' }, update: {} });
    const project = await prisma.project.upsert({ where: { id: 'synthetic-reliability-project' },
      create: { id: 'synthetic-reliability-project', name: 'Synthetic staging', organizationId: org.id }, update: {} });
    const scope = `staging-${mode}-${Date.now()}`;
    const url = `${fixtureOrigin}/${mode === 'slow' ? 'slow' : mode === 'bench' ? 'bench' : 'fast'}`;
    const website = await prisma.website.upsert({
      where: { domain_scope: { domain: 'stage-fixture', scope } },
      create: {
        domain: 'stage-fixture', scope, url, isVerified: true, projectId: project.id,
        maxConcurrency: 4, maxDepth: 1, rateLimitDelayMs: mode === 'bench' ? 500 : 1,
      },
      update: { url, isVerified: true, maxConcurrency: 4, maxDepth: 1, rateLimitDelayMs: mode === 'bench' ? 500 : 1 },
    });
    const jobId = await crawler.startCrawlJob(website.id, {
      maxConcurrency: 4, maxDepth: 1, useSitemap: false,
      pageLimit: mode === 'bench' ? 50 : 1, rateLimitDelayMs: 0, timeBudgetMs: 180000,
    });
    process.stdout.write(JSON.stringify({ mode, websiteId: website.id, jobId }) + '\n');
  } finally {
    await app.close();
  }
}

async function status(jobId) {
  const app = await appContext();
  try {
    const prisma = app.get(PrismaService);
    const job = await prisma.crawlJob.findUnique({ where: { id: jobId } });
    if (!job) throw new Error('staging crawl job not found');
    const pages = await prisma.page.findMany({
      where: { crawlJobId: jobId },
      select: { id: true, url: true, htmlSnapshotUrl: true },
    });
    const urls = pages.map((p) => p.url);
    const uniqueUrls = new Set(urls);
    process.stdout.write(JSON.stringify({
      jobId, status: job.status, pagesCrawled: job.pagesCrawled,
      pagesDiscovered: job.pagesDiscovered, issuesFound: job.issuesFound,
      pageRows: pages.length, uniqueUrls: uniqueUrls.size,
      duplicateRows: pages.length - uniqueUrls.size,
      snapshotCount: pages.filter((p) => p.htmlSnapshotUrl && p.htmlSnapshotUrl.startsWith('file://')).length,
      hasErrorSnapshotMarker: pages.some((p) => p.htmlSnapshotUrl && p.htmlSnapshotUrl.startsWith('error://')),
    }) + '\n');
  } finally {
    await app.close();
  }
}

async function readSnapshot(jobId) {
  const app = await appContext();
  try {
    const prisma = app.get(PrismaService);
    const page = await prisma.page.findFirst({
      where: { crawlJobId: jobId, htmlSnapshotUrl: { startsWith: 'file://' } },
      select: { htmlSnapshotUrl: true },
    });
    if (!page?.htmlSnapshotUrl) throw new Error('no file snapshot reference on synthetic page');
    const storage = new StorageService();
    await storage.onModuleInit();
    const html = await storage.readSnapshot(page.htmlSnapshotUrl);
    const ok = Boolean(html && html.includes(marker));
    if (!ok) throw new Error('API container could not read/decompress the expected synthetic snapshot');
    process.stdout.write(JSON.stringify({ ok, gzipDecoded: true, markerPresent: true,
      sha256: crypto.createHash('sha256').update(html).digest('hex') }) + '\n');
  } finally {
    await app.close();
  }
}

async function queues() {
  const connection = new IORedis(process.env.REDIS_URL, { maxRetriesPerRequest: null });
  const names = ['crawl-jobs', 'page-fetch', 'page-render'];
  const result = {};
  try {
    for (const name of names) {
      const queue = new Queue(name, { connection });
      result[name] = await queue.getJobCounts('waiting', 'active', 'delayed', 'completed', 'failed');
      await queue.close();
    }
    const fixture = await fetch(`${fixtureOrigin}/__state`).then((r) => r.json());
    process.stdout.write(JSON.stringify({ queues: result, fixture }) + '\n');
  } finally {
    await connection.quit();
  }
}

async function main() {
  const [command, arg] = process.argv.slice(2);
  if (command === 'start' && ['fast', 'slow', 'outage', 'bench'].includes(arg)) return startCrawl(arg);
  if (command === 'status' && arg) return status(arg);
  if (command === 'read' && arg) return readSnapshot(arg);
  if (command === 'queues') return queues();
  throw new Error('usage: staging-control.cjs start fast|slow|outage | status JOB_ID | read JOB_ID | queues');
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
