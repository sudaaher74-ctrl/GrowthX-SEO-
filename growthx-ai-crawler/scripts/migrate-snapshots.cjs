#!/usr/bin/env node
// Run after building. Default is a filesystem-only dry run; uploads are explicit.
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
async function main() {
  if (process.argv.includes('--help')) {
    console.log('node scripts/migrate-snapshots.cjs [--upload] [--verify]\nUses LOCAL_STORAGE_PATH and private S3_* settings. Never deletes local files or rewrites database rows.'); return;
  }
  const dir = path.resolve(process.env.LOCAL_STORAGE_PATH || './storage/snapshots');
  const names = (await fs.readdir(dir, { withFileTypes: true })).filter(entry => entry.isFile() && /^[A-Za-z0-9_=.-]+$/.test(entry.name) && !entry.name.includes('..')).map(entry => entry.name);
  const upload = process.argv.includes('--upload');
  if (!upload) { console.log(JSON.stringify({ mode: 'dry-run', directory: dir, files: names.length })); return; }
  const { S3SnapshotStore } = require('../dist/storage/s3-snapshot-store');
  const store = new S3SnapshotStore();
  let written = 0, existing = 0;
  const hash = body => crypto.createHash('sha256').update(body).digest('hex');
  try {
    for (const filename of names) {
      const body = await fs.readFile(path.join(dir, filename));
      const locator = store.locator(filename);
      const prior = await store.read(locator);
      if (prior) {
        if (hash(prior) !== hash(body)) throw new Error(`Snapshot name collision: ${filename}; existing evidence was not overwritten`);
        existing++;
      } else {
        // IfNoneMatch prevents another host's concurrent import from overwriting evidence.
        try { await store.put(filename, body); written++; }
        catch (error) {
          if (error.$metadata?.httpStatusCode !== 412) throw error;
          const raced = await store.read(locator);
          if (!raced || hash(raced) !== hash(body)) throw new Error(`Concurrent snapshot conflict: ${filename}`);
          existing++;
        }
      }
      if (process.argv.includes('--verify')) {
        const check = await store.read(locator);
        if (!check || hash(check) !== hash(body)) throw new Error(`Snapshot verification failed: ${filename}`);
      }
    }
    console.log(JSON.stringify({ written, existing, localFilesPreserved: names.length }));
  } finally { store.close(); }
}
if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
module.exports = { main };
