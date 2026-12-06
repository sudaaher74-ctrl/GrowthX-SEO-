'use strict';
const assert = require('node:assert/strict');
const { PrismaClient } = require('@prisma/client');
const Redis = require('ioredis');
const { StorageService } = require('../dist/storage/storage.service');

(async () => {
  assert.equal(process.env.WORKER_ROLES, 'crawl');
  assert.equal(process.env.SNAPSHOT_REQUIRE_MOUNT, 'true');
  assert.ok(process.env.SNAPSHOT_MOUNT_ID);
  for (const key of ['DATABASE_URL', 'REDIS_URL']) {
    assert.equal(new URL(process.env[key]).hostname, '127.0.0.1');
  }
  for (const key of ['GOOGLE_CLIENT_SECRET', 'OPENAI_API_KEY', 'SARVAM_API_KEY', 'MAMMOUTH_API_KEY']) {
    assert.ok(!process.env[key], 'Unneeded provider credentials must be absent');
  }
  const db = new PrismaClient();
  const redis = new Redis(process.env.REDIS_URL, { maxRetriesPerRequest: 1, connectTimeout: 5000 });
  try {
    await db.$queryRaw`SELECT 1`;
    assert.equal(await redis.ping(), 'PONG');
    const storage = new StorageService();
    await storage.onModuleInit();
    const body = '<html>Reigel worker readiness</html>';
    const uri = await storage.saveCompressedHtmlSnapshot('worker-readiness', require('node:crypto').randomUUID(), body);
    assert.ok(uri.startsWith('file://'));
    assert.equal(await storage.readSnapshot(uri), body);
    await storage.deleteSnapshot(uri);
    console.log('PASS: worker database, queue and shared snapshot readiness');
  } finally {
    await db.$disconnect();
    redis.disconnect();
  }
})().catch(() => {
  console.error('Worker readiness failed; refusing to consume jobs');
  process.exitCode = 1;
});
