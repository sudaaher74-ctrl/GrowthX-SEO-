import { spawn, execFileSync, ChildProcess } from 'child_process';
import { mkdtempSync, rmSync, readFileSync } from 'fs';
import { resolve } from 'path';
import { PrismaClient } from '@prisma/client';
import * as cheerio from 'cheerio';
import { FrontierService } from './frontier/frontier.service';
import { IssueEngineService } from '../issues/issue-engine.service';

const integration = process.env.RUN_CRAWLER_POSTGRES_TESTS === '1' ? describe : describe.skip;
integration('real PostgreSQL claims and issue persistence', () => {
  let dir: string;
  let server: ChildProcess;
  let db: PrismaClient;
  let jobId: string;
  beforeAll(async () => {
    dir = mkdtempSync('/tmp/reigel-pg-');
    execFileSync('initdb', ['-D', `${dir}/data`, '-A', 'trust', '--username=crawl_test', '--no-locale', '-E', 'UTF8'], { stdio: 'ignore' });
    server = spawn('postgres', ['-D', `${dir}/data`, '-k', dir, '-h', '', '-p', '55432'], { stdio: 'ignore' });
    const url = `postgresql://crawl_test@localhost:55432/postgres?host=${encodeURIComponent(dir)}`;
    db = new PrismaClient({ datasources: { db: { url } } });
    let ready = false;
    for (let n = 0; !ready && n < 100; n++) {
      try { await db.$queryRaw`SELECT 1`; ready = true; } catch { await new Promise(resolve => setTimeout(resolve, 20)); }
    }
    if (!ready) throw new Error('Disposable PostgreSQL did not start');
    execFileSync(process.execPath, [require.resolve('prisma/build/index.js'), 'db', 'push', '--skip-generate',
      '--schema', resolve('prisma/schema.prisma')], { env: { ...process.env, DATABASE_URL: url, DIRECT_URL: url }, stdio: 'pipe' });
    const migration = readFileSync(resolve('prisma/migrations/20261213200000_frontier_batch_claim_index/migration.sql'), 'utf8');
    await db.$executeRawUnsafe(migration);
  }, 30000);
  beforeEach(async () => {
    await db.website.deleteMany();
    const site = await db.website.create({ data: { domain: 'business.example', scope: 'own', url: 'https://business.example' } });
    const job = await db.crawlJob.create({ data: { websiteId: site.id, status: 'RUNNING', concurrency: 4, depthLimit: 10 } });
    jobId = job.id;
  });
  afterAll(async () => {
    await db?.$disconnect();
    if (server && server.exitCode === null) {
      const exited = new Promise<void>(resolve => server.once('exit', () => resolve()));
      server.kill('SIGTERM'); await exited;
    }
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  it('claims 1,500 pages concurrently without duplicate ownership or overshoot', async () => {
    for (let start = 0; start < 1500; start += 200) await db.crawlFrontier.createMany({
      data: Array.from({ length: Math.min(200, 1500 - start) }, (_, n) => ({
        crawlJobId: jobId, url: `https://business.example/p${start + n}`, normalizedUrl: `https://business.example/p${start + n}`,
      })),
    });
    const workers = [new FrontierService(db as any), new FrontierService(db as any)];
    const batches = await Promise.all(Array.from({ length: 10 }, (_, n) => workers[n % 2].claimNext(jobId, 200)));
    const rows = batches.flat();
    expect(rows).toHaveLength(1500);
    expect(new Set(rows.map(row => row.id)).size).toBe(1500);
    expect(await db.crawlFrontier.count({ where: { crawlJobId: jobId, state: 'IN_PROGRESS', attempts: 1 } })).toBe(1500);
  });

  it('skips assets and still fills a requested batch with valid pages', async () => {
    await db.crawlFrontier.createMany({ data: ['image.jpg', 'brochure.pdf', 'contact', 'services'].map(path => ({
      crawlJobId: jobId, url: `https://business.example/${path}`, normalizedUrl: `https://business.example/${path}`,
    })) });
    const rows = await new FrontierService(db as any).claimNext(jobId, 2);
    expect(rows).toHaveLength(2);
    expect(rows.every(row => !/\.(jpg|pdf)$/.test(row.url))).toBe(true);
  });

  it('deduplicates concurrent issue batches and increments the job count exactly once', async () => {
    const page = await db.page.create({ data: { crawlJobId: jobId, url: 'https://business.example/',
      finalUrl: 'https://business.example/', statusCode: 200, responseTimeMs: 10 } });
    const engine = new IssueEngineService(db as any);
    const evaluate = () => engine.evaluateAndPersistIssues(jobId, null, 'site', page.id, page.url, 200, [],
      '<html><body><main>Business services</main></body></html>', cheerio.load('<html><body>Business services</body></html>'),
      { title: '', h1: [], h2: [], h3: [], canonicalUrl: '', metaDescription: '', robotsMeta: '' } as any,
      [], { internalCount: 1, externalCount: 0, brokenAnchors: [], nofollowLinks: [] } as any,
      { wordCount: 300, headingStructureErrors: [] } as any, [], false, true, 'OTHER');
    await Promise.all(Array.from({ length: 6 }, evaluate));
    const issues = await db.issue.findMany({ where: { crawlJobId: jobId } });
    expect(issues.length).toBeGreaterThan(0);
    expect(new Set(issues.map(issue => issue.dedupKey)).size).toBe(issues.length);
    expect((await db.crawlJob.findUniqueOrThrow({ where: { id: jobId } })).issuesFound).toBe(issues.length);
  });
});
