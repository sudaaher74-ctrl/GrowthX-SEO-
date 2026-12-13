import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { StorageService } from './storage.service';

/**
 * Snapshot deletion takes a locator read from the database, so it must only
 * ever remove files inside the snapshot directory, whatever the locator says.
 */
describe('StorageService — deleting snapshots', () => {
  let dir: string;
  let outside: string;
  let storage: StorageService;
  const previous = process.env.LOCAL_STORAGE_PATH;

  beforeEach(() => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'snapshots-'));
    dir = path.join(root, 'snapshots');
    fs.mkdirSync(dir);
    outside = path.join(root, 'outside.html');
    fs.writeFileSync(outside, 'not a snapshot');
    process.env.LOCAL_STORAGE_PATH = dir;
    storage = new StorageService();
  });

  afterEach(() => {
    if (previous === undefined) delete process.env.LOCAL_STORAGE_PATH;
    else process.env.LOCAL_STORAGE_PATH = previous;
  });

  const write = (name: string) => {
    fs.writeFileSync(path.join(dir, name), '<html></html>');
    return `file://${path.join(dir, name)}`;
  };

  it('deletes a snapshot inside the snapshot directory', async () => {
    const locator = write('job1_page_1.html');

    await expect(storage.deleteSnapshot(locator)).resolves.toBe(true);
    expect(fs.existsSync(locator.slice('file://'.length))).toBe(false);
  });

  it('refuses a locator that points outside the snapshot directory', async () => {
    await expect(storage.deleteSnapshot(`file://${outside}`)).resolves.toBe(false);
    await expect(storage.deleteSnapshot(`file://${dir}/../outside.html`)).resolves.toBe(false);
    await expect(storage.readSnapshot(`file://${outside}`)).resolves.toBeNull();
    expect(fs.existsSync(outside)).toBe(true);
  });

  it('treats an already missing file as nothing to do', async () => {
    await expect(storage.deleteSnapshot(`file://${path.join(dir, 'gone.html')}`)).resolves.toBe(false);
  });

  it('removes every file of the given crawls, retries included, except those kept', async () => {
    write('job1_pageA_100.html');
    write('job1_pageA_200.html'); // a retry of the same page
    const kept = write('job1_pageB_100.html');
    write('job2_pageA_100.html');
    write('job10_pageA_100.html'); // prefix "job1" must not match "job10"

    const removed = await storage.deleteSnapshotsForJobs(['job1'], new Set([kept]));

    expect(removed).toBe(2);
    expect(fs.readdirSync(dir).sort()).toEqual(['job10_pageA_100.html', 'job1_pageB_100.html', 'job2_pageA_100.html']);
  });

  it('does nothing when there is no snapshot directory', async () => {
    fs.rmSync(dir, { recursive: true });

    await expect(storage.deleteSnapshotsForJobs(['job1'])).resolves.toBe(0);
  });

  it('refuses the unimplemented S3 mode rather than returning a fake snapshot URL', async () => {
    const previousProvider = process.env.STORAGE_PROVIDER;
    process.env.STORAGE_PROVIDER = 's3';
    try {
      const s3Storage = new StorageService();
      await expect(s3Storage.onModuleInit()).rejects.toThrow('not implemented');
      await expect(s3Storage.saveSnapshot('job', 'page', '<html/>')).resolves.toContain('error://storage-unavailable/');
    } finally {
      if (previousProvider === undefined) delete process.env.STORAGE_PROVIDER;
      else process.env.STORAGE_PROVIDER = previousProvider;
    }
  });

  it('gzip-compresses .html.gz snapshots on disk and transparently decompresses on read', async () => {
    const html = `<!doctype html><html><head><title>Large Page</title></head><body>${'<p>SEO content paragraph repeated for realistic compression ratio. </p>'.repeat(120)}</body></html>`;
    const locator = await storage.saveCompressedHtmlSnapshot('job-gz', 'page-1', html);

    expect(locator).toMatch(/^file:\/\/.*\.html\.gz$/);
    const filePath = locator.slice('file://'.length);
    const rawDiskBytes = fs.readFileSync(filePath);
    // Gzip magic header (0x1f 0x8b) and substantial size reduction
    expect(rawDiskBytes[0]).toBe(0x1f);
    expect(rawDiskBytes[1]).toBe(0x8b);
    expect(rawDiskBytes.length).toBeLessThan(Buffer.byteLength(html, 'utf8') * 0.25);

    const restored = await storage.readSnapshot(locator);
    expect(restored).toBe(html);
  });
  it('keeps concurrent same-page snapshots distinct even in the same millisecond', async () => {
    const time = jest.spyOn(Date, 'now').mockReturnValue(12345);
    try {
      const bodies = Array.from({ length: 40 }, (_, i) => `<html>page ${i}</html>`);
      const urls = await Promise.all(bodies.map(body => storage.saveSnapshot('job', 'shared-prefix', body)));
      expect(new Set(urls).size).toBe(bodies.length);
      expect(await Promise.all(urls.map(url => storage.readSnapshot(url)))).toEqual(bodies);
    } finally { time.mockRestore(); }
  });

});
