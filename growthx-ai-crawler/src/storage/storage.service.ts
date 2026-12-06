import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import { promisify } from 'util';
import * as zlib from 'zlib';

const gzipAsync = promisify(zlib.gzip);
const gunzipAsync = promisify(zlib.gunzip);

function errorCode(error: unknown): string | undefined {
  return typeof error === 'object' && error !== null ? (error as NodeJS.ErrnoException).code : undefined;
}

@Injectable()
export class StorageService implements OnModuleInit {
  private readonly logger = new Logger(StorageService.name);
  private readonly provider = process.env.STORAGE_PROVIDER || 'local';
  private readonly requireMount = process.env.SNAPSHOT_REQUIRE_MOUNT === 'true';
  private readonly mountId = process.env.SNAPSHOT_MOUNT_ID || '';
  private readonly mountSentinel = process.env.SNAPSHOT_MOUNT_SENTINEL || '.reigel-volume-id';

  /**
   * Resolved once, at construction.
   *
   * The configured value is relative by default, so it was previously resolved
   * against the working directory at each call — meaning the directory that got
   * created and the directory that got written to could differ if anything
   * changed the cwd.
   */
  private readonly localPath = path.resolve(process.env.LOCAL_STORAGE_PATH || './storage/snapshots');

  /** Whether the snapshot directory is known to exist and be writable. */
  private directoryReady = false;

  async onModuleInit(): Promise<void> {
    if (this.provider !== 'local') {
      throw new Error(`STORAGE_PROVIDER=${this.provider} is not implemented. Configure shared snapshot storage before deploying multiple API or worker hosts.`);
    }
    if (this.provider === 'local') {
      // Surfaced once at boot so a misconfigured volume is visible in the
      // deploy log rather than only in the first crawl that tries to use it.
      const ready = await this.ensureDirectory();
      if (this.requireMount && !ready) throw new Error('Required shared snapshot storage is unavailable; worker startup refused.');
    }
  }

  /**
   * Makes the snapshot directory exist, or explains why it cannot.
   *
   * The previous version did this once in the constructor and swallowed any
   * failure as a warning. On a container whose /app is root-owned while the
   * process runs as `node`, that mkdir fails with EACCES — and every write
   * afterwards fails with ENOENT against a directory that was never created,
   * which reads as a missing-directory bug rather than a permissions one.
   *
   * Retried on each failure rather than latched, so a directory that becomes
   * writable later — a volume mounted late, permissions corrected — recovers
   * without a restart. A success is remembered, so the common path is a single
   * boolean rather than a syscall per page.
   */
  private async mountedStorageAvailable(): Promise<boolean> {
    if (!this.requireMount) return true;
    if (!this.mountId || path.basename(this.mountSentinel) !== this.mountSentinel) return false;
    try {
      return (await fs.promises.readFile(path.join(this.localPath, this.mountSentinel), 'utf8')).trim() === this.mountId;
    } catch { return false; }
  }

  private async ensureDirectory(): Promise<boolean> {
    // Check even after a successful write: an unmounted SSHFS directory must
    // never become an accidental local replacement for the primary store.
    if (!(await this.mountedStorageAvailable())) {
      this.directoryReady = false;
      this.logger.error('Required snapshot mount is unavailable; refusing local-directory fallback.');
      return false;
    }
    if (this.directoryReady) return true;

    try {
      await fs.promises.mkdir(this.localPath, { recursive: true });
      this.directoryReady = true;
      return true;
    } catch (error) {
      const code = errorCode(error);
      this.directoryReady = false;
      this.logger.error(
        `Cannot create the snapshot directory ${this.localPath} (${code ?? 'unknown error'}). ` +
          (code === 'EACCES' || code === 'EPERM'
            ? 'The process does not own that path — create it in the image with the right owner, or point ' +
              'LOCAL_STORAGE_PATH somewhere writable. '
            : '') +
          'Snapshots will not be stored; the crawl itself continues.',
      );
      return false;
    }
  }

  /**
   * Stores one page snapshot and returns a locator for it.
   *
   * Never throws. A snapshot is a diagnostic artifact, not the crawl's output —
   * the page, its issues and its metrics are already persisted by the caller —
   * so a storage failure is reported and represented in the return value rather
   * than being allowed to abort a crawl mid-run.
   */
  async saveSnapshot(
    jobId: string,
    pageId: string,
    content: string | Buffer,
    extension: string = 'html',
    options?: { compress?: boolean },
  ): Promise<string> {
    const shouldCompress = Boolean(options?.compress) || extension.endsWith('.gz');
    const normalizedExt =
      shouldCompress && !extension.endsWith('.gz') ? `${extension}.gz` : extension;
    const filename = `${jobId}_${pageId}_${Date.now()}.${normalizedExt}`;

    if (this.provider !== 'local') return `error://storage-unavailable/${filename}`;

    if (!(await this.ensureDirectory())) {
      return `error://storage-unavailable/${filename}`;
    }

    const targetPath = path.join(this.localPath, filename);
    let payload: string | Buffer = content;
    if (shouldCompress) {
      const rawBuf = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8');
      payload = await gzipAsync(rawBuf, { level: 6 });
    }

    try {
      await this.publishSnapshot(targetPath, payload);
      return `file://${targetPath}`;
    } catch (error) {
      // ENOENT after a successful mkdir means the directory went away between
      // the two — a cleaned tmpfs, an unmounted volume. Rebuild it and retry
      // once; anything still failing is reported rather than retried further.
      if (errorCode(error) === 'ENOENT') {
        this.directoryReady = false;
        if (await this.ensureDirectory()) {
          try {
            await this.publishSnapshot(targetPath, payload);
            this.logger.warn(`Recreated ${this.localPath}, which had gone missing, and stored ${filename}.`);
            return `file://${targetPath}`;
          } catch (retryError) {
            this.logger.error(`Failed to write snapshot at ${targetPath} after recreating the directory`, retryError);
            return `error://storage-failure/${filename}`;
          }
        }
      }

      this.logger.error(`Failed to write snapshot locally at ${targetPath}`, error);
      return `error://storage-failure/${filename}`;
    }
  }

  /** Publish only completed bytes; readers never see a partially written gzip. */
  private async publishSnapshot(targetPath: string, payload: string | Buffer): Promise<void> {
    const temporary = `${targetPath}.${process.pid}.${Math.random().toString(16).slice(2)}.partial`;
    try {
      await fs.promises.writeFile(temporary, payload, { flag: 'wx' });
      await fs.promises.rename(temporary, targetPath);
    } finally {
      await fs.promises.unlink(temporary).catch(() => undefined);
    }
  }

  /** Stores an HTML snapshot gzip-compressed (~75-85% smaller on disk). */
  async saveCompressedHtmlSnapshot(jobId: string, pageId: string, html: string): Promise<string> {
    return this.saveSnapshot(jobId, pageId, html, 'html.gz', { compress: true });
  }

  /**
   * Removes one stored snapshot. Returns whether a file was deleted.
   *
   * Only a `file://` locator inside this service's own snapshot directory is
   * ever touched. The locator comes from the database, and a path that
   * resolves anywhere else is refused rather than trusted. A file that is
   * already gone counts as done: a restart on an ephemeral disk removes them
   * all, and the caller only wants it not to be there.
   */
  async deleteSnapshot(fileUrl: string): Promise<boolean> {
    if (!fileUrl.startsWith('file://') || !(await this.mountedStorageAvailable())) return false;
    const filePath = path.resolve(fileUrl.slice('file://'.length));
    if (path.dirname(filePath) !== this.localPath) {
      this.logger.warn(`Refusing to delete ${filePath}: it is outside the snapshot directory ${this.localPath}.`);
      return false;
    }
    try {
      await fs.promises.unlink(filePath);
      return true;
    } catch (error) {
      if (errorCode(error) !== 'ENOENT') {
        this.logger.warn(`Could not delete snapshot ${filePath}: ${(error as Error).message}`);
      }
      return false;
    }
  }

  /**
   * Deletes every local snapshot file written for the given crawls, except
   * the locators in `keep`. Returns how many files were removed.
   *
   * Matched on the `<jobId>_` filename prefix rather than on the locators the
   * pages recorded, because a page fetched more than once (a retry, a
   * re-run after a stalled lock) writes a file each time and records only the
   * last. One directory read covers every crawl in the batch.
   */
  async deleteSnapshotsForJobs(jobIds: Iterable<string>, keep: Set<string> = new Set()): Promise<number> {
    const prefixes = [...jobIds].map((id) => `${id}_`);
    if (prefixes.length === 0 || this.provider === 's3') return 0;

    let names: string[];
    try {
      names = await fs.promises.readdir(this.localPath);
    } catch (error) {
      if (errorCode(error) !== 'ENOENT') {
        this.logger.warn(`Could not list snapshots in ${this.localPath}: ${(error as Error).message}`);
      }
      return 0;
    }

    let removed = 0;
    for (const name of names) {
      if (!prefixes.some((prefix) => name.startsWith(prefix))) continue;
      const locator = `file://${path.join(this.localPath, name)}`;
      if (keep.has(locator)) continue;
      if (await this.deleteSnapshot(locator)) removed++;
    }
    return removed;
  }

  async readSnapshot(fileUrl: string): Promise<string | null> {
    if (!(await this.mountedStorageAvailable())) return null;
    if (fileUrl.startsWith('file://')) {
      const filePath = path.resolve(fileUrl.slice('file://'.length));
      if (path.dirname(filePath) !== this.localPath) {
        this.logger.warn(`Refusing to read a snapshot outside ${this.localPath}.`);
        return null;
      }
      try {
        if (filePath.endsWith('.gz')) {
          const compressed = await fs.promises.readFile(filePath);
          const decompressed = await gunzipAsync(compressed);
          return decompressed.toString('utf8');
        }
        return await fs.promises.readFile(filePath, 'utf-8');
      } catch (err) {
        this.logger.error(`Failed to read local snapshot from ${filePath}`, err);
        return null;
      }
    }
    return null;
  }
}
