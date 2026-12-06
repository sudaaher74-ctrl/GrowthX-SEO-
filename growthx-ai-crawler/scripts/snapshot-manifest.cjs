'use strict';
// Run against the live snapshot directory and again against an isolated restore.
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const { promisify } = require('node:util');
const gunzip = promisify(zlib.gunzip);
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
async function walk(root, relative = '') {
  const entries = await fs.readdir(path.join(root, relative), { withFileTypes: true });
  const result = [];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const name = path.join(relative, entry.name);
    if (entry.isDirectory()) result.push(...await walk(root, name));
    else if (entry.isFile() && entry.name.endsWith('.gz')) {
      const compressed = await fs.readFile(path.join(root, name));
      const decoded = await gunzip(compressed); // Fails on a corrupt gzip stream.
      result.push({ path: name, bytes: compressed.length, sha256: hash(compressed), decodedSha256: hash(decoded) });
    }
  }
  return result;
}
(async () => {
  const files = await walk(process.argv[2] || process.env.LOCAL_STORAGE_PATH || '/app/storage/snapshots');
  const content = JSON.stringify(files);
  console.log(JSON.stringify({ files: files.length, compressedBytes: files.reduce((sum, file) => sum + file.bytes, 0), manifestSha256: hash(content), entries: files }));
})().catch(() => { console.error('Snapshot integrity verification failed'); process.exitCode = 1; });
