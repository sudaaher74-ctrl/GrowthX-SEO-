#!/usr/bin/env node
// Safe pre-deployment report. Optional storage roundtrip uses synthetic data only.
const { PrismaClient } = require('@prisma/client');
const Redis = require('ioredis');
const { Queue } = require('bullmq');
const { randomUUID } = require('node:crypto');
const { crawlerRoles } = require('../dist/modules/crawler/worker-roles');
const { containerMemory } = require('../dist/modules/crawler/fetch/memory-budget');
const { StorageService } = require('../dist/storage/storage.service');
async function main() {
  const db = new PrismaClient();
  const redis = process.env.REDIS_URL ? new Redis(process.env.REDIS_URL, { maxRetriesPerRequest: 1, connectTimeout: 5000 }) : new Redis({ host: process.env.REDIS_HOST || '127.0.0.1', port: Number(process.env.REDIS_PORT || 6379), maxRetriesPerRequest: 1, connectTimeout: 5000 });
  const queues = [];
  const storage = new StorageService();
  const report = { checkedAt: new Date().toISOString(), node: process.version, roles: [...crawlerRoles()], memory: containerMemory(), storage: process.env.STORAGE_PROVIDER || 'local' };
  redis.on('error', () => {});
  try {
    await db.$queryRaw`SELECT 1`;
    report.database = { connected: true, activeCrawls: await db.crawlJob.count({ where: { status: { in: ['PENDING', 'RUNNING'] } } }),
      connections: await db.$queryRaw`SELECT COUNT(*)::int AS total FROM pg_stat_activity`,
      frontierClaimIndex: (await db.$queryRaw`SELECT indexname FROM pg_indexes WHERE indexname = 'CrawlFrontier_crawlJobId_state_depth_createdAt_id_idx'`).length === 1 };
    report.redis = { pong: await redis.ping(), policy: await redis.config('GET', 'maxmemory-policy').catch(() => ['unavailable']) };
    report.queues = {};
    for (const name of ['crawl-jobs', 'page-fetch', 'page-render', 'page-speed', 'crawl-finalize']) {
      const queue = new Queue(name, { connection: redis }); queues.push(queue);
      report.queues[name] = { ...await queue.getJobCounts('waiting', 'active', 'delayed', 'failed'), workers: (await queue.getWorkers()).length };
    }
    // Reject malformed storage config even for read-only checks.
    await storage.onModuleInit();
    if (process.argv.includes('--storage-roundtrip')) {
      const nonce = randomUUID(); const html = `<html>crawler-preflight-${nonce}</html>`;
      const locator = await storage.saveCompressedHtmlSnapshot(`preflight-${nonce}`, 'probe', html);
      try { if ((await storage.readSnapshot(locator)) !== html) throw new Error('Storage roundtrip did not preserve evidence'); }
      finally { if (!locator.startsWith('error://')) await storage.deleteSnapshot(locator); }
      report.storageRoundtrip = true;
    }
    report.ready = report.database.frontierClaimIndex && (!Array.isArray(report.redis.policy) || report.redis.policy[1] === 'noeviction');
    console.log(JSON.stringify(report, null, 2));
    if (!report.ready) process.exitCode = 1;
  } finally { storage.onModuleDestroy(); await Promise.allSettled(queues.map(queue => queue.close())); redis.disconnect(); await db.$disconnect(); }
}
main().catch(error => { console.error(`Crawler preflight failed (${error.code || error.name || 'unknown'}); check private runtime settings and service logs.`); process.exitCode = 1; });
