'use strict';
// Operator-only commissioning probe. Never called by a scheduler or at startup.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { NestFactory } = require('@nestjs/core');
process.env.WORKER_MODE = 'false';
process.env.DISABLE_WORKERS = 'true';
process.env.SCHEDULER_ENABLED = 'false';
const { AppModule } = require('../dist/app.module');
const { PrismaService } = require('../dist/database/prisma.service');
const { CrawlerService } = require('../dist/modules/crawler/crawler.service');
const { StorageService } = require('../dist/storage/storage.service');
(async () => {
  const [command, id, confirmation] = process.argv.slice(2);
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false });
  try {
    const db = app.get(PrismaService);
    if (command === 'start') {
      assert.equal(confirmation, '--confirm-owned-site');
      const website = await db.website.findUniqueOrThrow({ where: { id } });
      assert.equal(website.scope, 'own');
      assert.ok(website.projectId);
      assert.equal(new URL(website.url).hostname, 'reigel.in');
      const jobId = await app.get(CrawlerService).startCrawlJob(id, {
        pageLimit: 1, maxDepth: 1, maxConcurrency: 1, useSitemap: false,
      });
      console.log(JSON.stringify({ jobId, websiteId: id, maximumPages: 1 }));
    } else if (command === 'verify') {
      const job = await db.crawlJob.findUniqueOrThrow({ where: { id }, include: { website: true } });
      assert.equal(job.website.scope, 'own');
      assert.equal(new URL(job.website.url).hostname, 'reigel.in');
      const pages = await db.page.findMany({ where: { crawlJobId: id } });
      const charges = await db.projectCrawlPageCharge.count({ where: { crawlJobId: id } });
      if (job.status !== 'COMPLETED') {
        console.log(JSON.stringify({ jobId: id, status: job.status, pages: pages.length, charges }));
        return;
      }
      assert.equal(pages.length, 1);
      assert.equal(charges, 1);
      assert.ok(pages[0].htmlSnapshotUrl?.startsWith('file://'));
      const html = await app.get(StorageService).readSnapshot(pages[0].htmlSnapshotUrl);
      assert.ok(html && /reigel/i.test(html));
      console.log(JSON.stringify({ jobId: id, status: job.status, pages: pages.length, charges,
        snapshotReadback: true, sha256: crypto.createHash('sha256').update(html).digest('hex') }));
    } else { throw new Error('Use start WEBSITE_ID --confirm-owned-site or verify JOB_ID'); }
  } finally { await app.close(); }
})().catch(error => { console.error(error.message); process.exitCode = 1; });
