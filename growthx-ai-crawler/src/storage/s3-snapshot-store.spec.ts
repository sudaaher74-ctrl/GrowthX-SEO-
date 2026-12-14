import { createServer, Server } from 'http';
import { AddressInfo } from 'net';
import { mkdtempSync, rmSync } from 'fs';
import { StorageService } from './storage.service';
import { S3SnapshotStore } from './s3-snapshot-store';

/** A local S3 protocol fixture exercises the real signing/HTTP SDK. */
describe('shared snapshots across independent API/worker storage clients', () => {
  let server: Server;
  let dir: string;
  let worker: StorageService;
  let api: StorageService;
  const objects = new Map<string, Buffer>();
  const saved = { ...process.env };
  let requests = 0;
  beforeAll(async () => {
    server = createServer(async (request, response) => {
      requests++;
      if (!request.headers.authorization?.startsWith('AWS4-HMAC-SHA256')) { response.writeHead(403).end(); return; }
      const url = new URL(request.url!, 'http://fixture');
      const key = decodeURIComponent(url.pathname.replace(/^\/snapshots\//, ''));
      const body: Buffer[] = [];
      for await (const chunk of request) body.push(Buffer.from(chunk));
      if (url.searchParams.get('list-type') === '2') {
        const prefix = url.searchParams.get('prefix') || '';
        const after = url.searchParams.get('continuation-token') || '';
        const all = [...objects.keys()].filter(key => key.startsWith(prefix) && key > after).sort();
        const page = all.slice(0, 2); // Force pagination even for tiny tests.
        response.setHeader('Content-Type', 'application/xml');
        response.end(`<ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><IsTruncated>${all.length > page.length}</IsTruncated>${page.map(Key => `<Contents><Key>${Key}</Key><Size>${objects.get(Key)!.length}</Size></Contents>`).join('')}${all.length > page.length ? `<NextContinuationToken>${page[page.length - 1]}</NextContinuationToken>` : ''}</ListBucketResult>`);
      } else if (request.method === 'POST' && url.searchParams.has('delete')) {
        const keys = [...Buffer.concat(body).toString().matchAll(/<Key>([^<]+)<\/Key>/g)].map(match => match[1]);
        keys.forEach(key => objects.delete(key));
        response.setHeader('Content-Type', 'application/xml');
        response.end(`<DeleteResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/">${keys.map(key => `<Deleted><Key>${key}</Key></Deleted>`).join('')}</DeleteResult>`);
      } else if (request.method === 'PUT') {
        if (objects.has(key) && request.headers['if-none-match'] === '*') {
          response.writeHead(412, { 'Content-Type': 'application/xml' }).end('<Error><Code>PreconditionFailed</Code></Error>'); return;
        }
        objects.set(key, Buffer.concat(body)); response.writeHead(200).end();
      } else if (!objects.has(key)) {
        response.writeHead(404, { 'Content-Type': 'application/xml' }).end('<Error><Code>NoSuchKey</Code></Error>');
      } else if (request.method === 'DELETE') { objects.delete(key); response.writeHead(204).end(); }
      else if (request.method === 'HEAD') response.writeHead(200, { 'Content-Length': objects.get(key)!.length }).end();
      else response.writeHead(200, { 'Content-Length': objects.get(key)!.length }).end(objects.get(key));
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    dir = mkdtempSync('/tmp/reigel-snapshots-');
    Object.assign(process.env, { STORAGE_PROVIDER: 's3', S3_BUCKET: 'snapshots', S3_PREFIX: 'crawl-snapshots',
      S3_ENDPOINT: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, S3_FORCE_PATH_STYLE: 'true',
      S3_ACCESS_KEY_ID: 'fixture-access', S3_SECRET_ACCESS_KEY: 'fixture-secret', LOCAL_STORAGE_PATH: dir });
    worker = new StorageService(); api = new StorageService();
    await Promise.all([worker.onModuleInit(), api.onModuleInit()]);
  });
  beforeEach(() => { objects.clear(); requests = 0; });
  afterAll(async () => {
    worker?.onModuleDestroy(); api?.onModuleDestroy();
    await new Promise<void>(resolve => server.close(() => resolve()));
    rmSync(dir, { recursive: true, force: true }); process.env = { ...saved };
  });

  it('writes compressed evidence on a worker and reads/deletes it from the API', async () => {
    const html = '<html><h1>Business catalogue — उत्पाद</h1></html>';
    const locator = await worker.saveCompressedHtmlSnapshot('job1', 'page1', html);
    expect(locator).toMatch(/^s3:\/\/snapshots\/crawl-snapshots\/job1_/);
    expect([...objects.values()][0].subarray(0, 2)).toEqual(Buffer.from([0x1f, 0x8b]));
    await expect(api.readSnapshot(locator)).resolves.toBe(html);
    await expect(api.deleteSnapshot(locator)).resolves.toBe(true);
    await expect(api.readSnapshot(locator)).resolves.toBeNull();
  });

  it('deletes only selected crawl prefixes, paginates, and honours kept evidence', async () => {
    const locators = await Promise.all(Array.from({ length: 6 }, (_, n) => worker.saveSnapshot('job1', `page${n}`, `<h1>${n}</h1>`)));
    const other = await worker.saveSnapshot('job10', 'page', '<h1>Other crawl</h1>');
    expect(await api.deleteSnapshotsForJobs(['job1'], new Set([locators[1]]))).toBe(5);
    await expect(api.readSnapshot(locators[1])).resolves.toBe('<h1>1</h1>');
    await expect(api.readSnapshot(other)).resolves.toBe('<h1>Other crawl</h1>');
    expect(objects.size).toBe(2);
  });

  it('rejects foreign buckets, prefixes and path traversal without issuing requests', async () => {
    await expect(api.readSnapshot('s3://another-bucket/crawl-snapshots/page.html')).resolves.toBeNull();
    await expect(api.deleteSnapshot('s3://snapshots/outside/page.html')).resolves.toBe(false);
    await expect(api.deleteSnapshot('s3://snapshots/crawl-snapshots/%2e%2e%2Fprivate.html')).resolves.toBe(false);
    expect(requests).toBe(0);
  });

  it('reads migrated legacy file locators without rewriting database references', async () => {
    const store = new S3SnapshotStore();
    try {
      await store.put('legacy_page_123.html', Buffer.from('<html>Existing evidence</html>'));
      await expect(api.readSnapshot(`file://${dir}/legacy_page_123.html`)).resolves.toBe('<html>Existing evidence</html>');
    } finally { store.close(); }
  });
});
