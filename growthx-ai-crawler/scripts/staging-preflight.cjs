// Run only inside the synthetic IMMUNITY09 staging API/worker environment.
const assert = require('node:assert/strict');
const { PrismaClient } = require('@prisma/client');
const Redis = require('ioredis');
const { StorageService } = require('../dist/storage/storage.service');
(async () => {
 const db = new URL(process.env.DATABASE_URL); const redisUrl = new URL(process.env.REDIS_URL);
 const bridge = process.env.STAGING_PRIVATE_BRIDGE === 'true';
 if (bridge) assert.equal(process.env.WORKER_ROLES, 'crawl');
 assert.equal(db.hostname, bridge ? '127.0.0.1' : 'db'); assert.equal(db.pathname, '/reigel_staging');
 if (bridge) assert.equal(db.port, '25432');
 assert.equal(redisUrl.hostname, bridge ? '127.0.0.1' : 'reigel-reliability-stage-redis');
 if (bridge) assert.equal(redisUrl.port, '26379');
 assert.ok(redisUrl.password);
 for (const key of ['GOOGLE_CLIENT_SECRET', 'SARVAM_API_KEY', 'OPENAI_API_KEY', 'MAMMOUTH_API_KEY']) assert.ok(!process.env[key], 'production/provider key must be absent');
 const prisma = new PrismaClient(); const redis = new Redis(process.env.REDIS_URL, { maxRetriesPerRequest: 1 });
 try {
  await prisma.$queryRaw`SELECT 1`; assert.equal(await redis.ping(), 'PONG');
  const storage = new StorageService(); await storage.onModuleInit();
  const uri = await storage.saveCompressedHtmlSnapshot('staging-preflight', 'probe', '<html>synthetic readiness</html>');
  assert.ok(uri.startsWith('file://')); assert.equal(await storage.readSnapshot(uri), '<html>synthetic readiness</html>');
  await storage.deleteSnapshot(uri);
  console.log('PASS: authenticated staging DB/Redis reachable; snapshot write/read/gzip passed; provider credentials absent');
 } finally { await prisma.$disconnect(); redis.disconnect(); }
})().catch((error) => { console.error(error.message); process.exitCode = 1; });
