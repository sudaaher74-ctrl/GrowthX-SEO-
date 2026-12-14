import { S3Client, PutObjectCommand, GetObjectCommand, HeadObjectCommand,
  DeleteObjectCommand, ListObjectsV2Command, DeleteObjectsCommand } from '@aws-sdk/client-s3';

/** Private S3-compatible storage. Locators never contain credentials or signed URLs. */
export class S3SnapshotStore {
  readonly bucket: string;
  readonly prefix: string;
  private readonly client: S3Client;
  constructor(env: NodeJS.ProcessEnv = process.env, client?: S3Client) {
    this.bucket = env.S3_BUCKET || '';
    this.prefix = (env.S3_PREFIX || 'crawl-snapshots').replace(/^\/+|\/+$/g, '') + '/';
    if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(this.bucket)) throw new Error('Set a valid S3_BUCKET for shared snapshots');
    if (!/^[A-Za-z0-9/_-]+\/$/.test(this.prefix) || this.prefix.includes('//')) throw new Error('S3_PREFIX must be a nonempty safe key prefix');
    if (Boolean(env.S3_ACCESS_KEY_ID) !== Boolean(env.S3_SECRET_ACCESS_KEY)) throw new Error('Set both S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY');
    if (env.S3_ENDPOINT && !['http:', 'https:'].includes(new URL(env.S3_ENDPOINT).protocol)) throw new Error('Invalid S3_ENDPOINT');
    this.client = client ?? new S3Client({
      region: env.S3_REGION || 'us-east-1', endpoint: env.S3_ENDPOINT || undefined,
      forcePathStyle: env.S3_FORCE_PATH_STYLE === 'true', maxAttempts: 2,
      requestChecksumCalculation: 'WHEN_REQUIRED', responseChecksumValidation: 'WHEN_REQUIRED',
      requestHandler: { connectionTimeout: 5000, requestTimeout: 10000 },
      ...(env.S3_ACCESS_KEY_ID ? { credentials: { accessKeyId: env.S3_ACCESS_KEY_ID,
        secretAccessKey: env.S3_SECRET_ACCESS_KEY!, sessionToken: env.S3_SESSION_TOKEN } } : {}),
    });
  }

  locator(filename: string): string {
    if (!/^[A-Za-z0-9_=.-]+$/.test(filename) || filename.includes('..')) throw new Error('Invalid snapshot filename');
    return `s3://${this.bucket}/${this.prefix}${filename}`;
  }
  private key(locator: string): string | undefined {
    try {
      const u = new URL(locator);
      const key = decodeURIComponent(u.pathname.slice(1));
      if (u.protocol !== 's3:' || u.hostname !== this.bucket || u.username || u.password || u.search || u.hash || !key.startsWith(this.prefix)) return;
      const name = key.slice(this.prefix.length);
      if (!name || this.locator(name) !== locator) return;
      return key;
    } catch { return; }
  }
  async put(filename: string, body: Buffer): Promise<string> {
    const locator = this.locator(filename);
    await this.client.send(new PutObjectCommand({ Bucket: this.bucket, Key: this.key(locator)!, Body: body,
      ContentType: filename.endsWith('.gz') ? 'application/gzip' : 'text/html; charset=utf-8', IfNoneMatch: '*' }));
    return locator;
  }
  async read(locator: string): Promise<Buffer | null> {
    const key = this.key(locator);
    if (!key) return null;
    try {
      const result = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
      return result.Body ? Buffer.from(await result.Body.transformToByteArray()) : null;
    } catch (error: any) { if (error.$metadata?.httpStatusCode === 404) return null; throw error; }
  }
  async delete(locator: string): Promise<boolean> {
    const key = this.key(locator);
    if (!key) return false;
    try { await this.client.send(new HeadObjectCommand({ Bucket: this.bucket, Key: key })); }
    catch (error: any) { if (error.$metadata?.httpStatusCode === 404) return false; throw error; }
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
    return true;
  }
  async deleteJobs(jobIds: Iterable<string>, keep: Set<string>): Promise<number> {
    let deleted = 0;
    const keepNames = new Set([...keep].map(locator => {
      try { return decodeURIComponent(new URL(locator).pathname.split('/').pop() || ''); } catch { return ''; }
    }));
    for (const jobId of new Set(jobIds)) {
      if (!/^[A-Za-z0-9-]+$/.test(jobId)) throw new Error('Invalid crawl identity for snapshot retention');
      let cursor: string | undefined;
      do {
        const page = await this.client.send(new ListObjectsV2Command({ Bucket: this.bucket,
          Prefix: `${this.prefix}${jobId}_`, ContinuationToken: cursor, MaxKeys: 1000 }));
        const keys = (page.Contents || []).flatMap(object => {
          const key = object.Key;
          if (!key || !key.startsWith(`${this.prefix}${jobId}_`) || key.slice(this.prefix.length).includes('/') ||
              keep.has(`s3://${this.bucket}/${key}`) || keepNames.has(key.slice(this.prefix.length))) return [];
          return [{ Key: key }];
        });
        if (keys.length) {
          const result = await this.client.send(new DeleteObjectsCommand({ Bucket: this.bucket, Delete: { Objects: keys, Quiet: false } }));
          if (result.Errors?.length) throw new Error(`Shared snapshot retention failed for ${result.Errors.length} objects`);
          deleted += result.Deleted?.length ?? 0;
        }
        cursor = page.IsTruncated ? page.NextContinuationToken : undefined;
        if (page.IsTruncated && !cursor) throw new Error('S3 returned a truncated list without continuation token');
      } while (cursor);
    }
    return deleted;
  }
  close(): void { this.client.destroy(); }
}
