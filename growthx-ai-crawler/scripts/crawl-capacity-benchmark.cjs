#!/usr/bin/env node
const fs = require('node:fs/promises');

async function benchmark({ baseUrl, targets, run = false, reportPath, deadlineMs = 3600000, pollMs = 15000,
  request = fetch, now = Date.now, sleep = ms => new Promise(resolve => setTimeout(resolve, ms)), env = process.env }) {
  const base = new URL(baseUrl);
  if (base.username || base.password || (base.protocol !== 'https:' && !['127.0.0.1', 'localhost'].includes(base.hostname))) throw new Error('Use HTTPS or local loopback for the benchmark API');
  if (!Array.isArray(targets) || targets.length !== 20 || new Set(targets.map(target => target.websiteId)).size !== 20) throw new Error('Provide 20 distinct authorised website IDs');
  if (targets.some(target => !/^[A-Z][A-Z0-9_]*$/.test(target.tokenEnv || '') || !target.websiteId)) throw new Error('Each target needs websiteId and tokenEnv (environment variable name only)');
  if (!run) return { mode: 'dry-run', audits: 20, pagesPerAudit: 1500, deadlineMs, expectedAggregatePagesPerMinute: 500 };
  if (targets.some(target => !env[target.tokenEnv])) throw new Error('Missing benchmark authentication environment variables');
  const startedAt = now();
  const result = { startedAt: new Date(startedAt).toISOString(), requiredPages: 30000, deadlineMs, audits: [], passed: false };
  async function api(target, pathname, body) {
    const response = await request(new URL(pathname, base), { method: body ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${env[target.tokenEnv]}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(30000), redirect: 'error' });
    if (!response.ok) throw new Error(`API HTTP ${response.status}`); // Never print tokens or response bodies.
    return response.json();
  }
  await Promise.all(targets.map(async (target, index) => {
    const row = { target: target.label || `business-${index + 1}`, passed: false, pages: 0 };
    result.audits[index] = row;
    try {
      const submitted = await api(target, '/api/crawls/start', { websiteId: target.websiteId, pageLimit: 1500, useSitemap: true });
      if (!submitted.jobId) throw new Error('API did not return a crawl ID');
      row.jobId = submitted.jobId;
      while (now() - startedAt <= deadlineMs) {
        const job = await api(target, `/api/crawls/${encodeURIComponent(row.jobId)}`);
        if (job.createdAt && Date.parse(job.createdAt) < startedAt - 1000) throw new Error('Existing audit returned; excluded from a cold simultaneous benchmark');
        if (job.pageLimit && job.pageLimit < 1500) throw new Error('Account page allowance is below the test target');
        row.status = job.status; row.pages = job.pagesCrawled || 0;
        if (['FAILED', 'CANCELLED'].includes(job.status)) throw new Error(`Crawl ${job.status}`);
        if (job.status === 'COMPLETED') {
          row.elapsedMs = (job.finishedAt ? Date.parse(job.finishedAt) : now()) - startedAt;
          row.coverage = job.qualityDiagnostics?.crawlStatus;
          if (row.elapsedMs < 0 || row.elapsedMs > deadlineMs || row.pages < 1500 || row.coverage === 'PARTIAL') throw new Error('Deadline or complete-page target missed');
          const verified = new Set();
          for (let page = 1; ; page++) {
            const data = await api(target, `/api/crawls/${encodeURIComponent(row.jobId)}/pages?page=${page}&limit=200`);
            if (!Array.isArray(data.data)) throw new Error('Page verification response is incomplete');
            for (const item of data.data) {
              if (item.statusCode >= 200 && item.statusCode < 300 && !item.fetchErrorKind && !item.blockedSuspected &&
                  item.indexability !== 'UNKNOWN' && (item.decodedHtmlBytes > 0 || item.evidenceJson?.decodedHtmlBytes > 0) &&
                  (!item.jsRequired || item.renderedHtml || (item.evidenceJson?.renderedHtmlSnapshotUrl && !item.evidenceJson.renderedHtmlSnapshotUrl.startsWith('error://')))) {
                const identity = item.normalizedUrl || item.url;
                if (identity) verified.add(identity);
              }
            }
            if (page * 200 >= data.meta?.total || !data.data.length) break;
          }
          row.verifiedPages = verified.size;
          if (verified.size < 1500) throw new Error('Fewer than 1,500 successful pages with required evidence');
          row.passed = true; return;
        }
        await sleep(pollMs);
      }
      throw new Error('One-hour deadline exceeded; audit was not automatically cancelled');
    } catch (error) { row.error = error.message; }
  }));
  result.finishedAt = new Date(now()).toISOString();
  result.passed = result.audits.every(audit => audit.passed);
  if (reportPath) await fs.writeFile(reportPath, JSON.stringify(result, null, 2), { mode: 0o600 });
  return result;
}
async function main() {
  if (process.argv.includes('--help')) { console.log('CRAWL_BENCH_API_URL=https://api.example CRAWL_BENCH_TARGETS=/private/targets.json node scripts/crawl-capacity-benchmark.cjs [--run]\nDefault is dry-run. --run starts 20 real audits using each target tokenEnv, normal account limits and provider usage. Set CRAWL_BENCH_REPORT for the result file.'); return; }
  const targets = JSON.parse(await fs.readFile(process.env.CRAWL_BENCH_TARGETS, 'utf8'));
  const result = await benchmark({ baseUrl: process.env.CRAWL_BENCH_API_URL, targets, run: process.argv.includes('--run'), reportPath: process.env.CRAWL_BENCH_REPORT });
  console.log(JSON.stringify(result, null, 2)); if (result.passed === false) process.exitCode = 1;
}
if (require.main === module) main().catch(() => { console.error('Benchmark configuration or execution failed; check the private target file and API settings.'); process.exitCode = 1; });
module.exports = { benchmark };
