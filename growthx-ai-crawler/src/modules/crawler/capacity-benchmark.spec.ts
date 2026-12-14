import { createRequire } from 'module';
const { benchmark } = createRequire(__filename)('../../../scripts/crawl-capacity-benchmark.cjs');

describe('capacity benchmark result verification', () => {
  const targets = Array.from({ length: 20 }, (_, n) => ({ websiteId: `site-${n}`, tokenEnv: `BENCH_${n}` }));
  const env = Object.fromEntries(targets.map(target => [target.tokenEnv, 'private-test-token']));
  const started = Date.parse('2026-12-14T00:00:00Z');
  async function run(broken: boolean) {
    const request = jest.fn(async (url: URL, options: any) => {
      if (options.method === 'POST') return { ok: true, json: async () => ({ jobId: JSON.parse(options.body).websiteId }) };
      if (url.pathname.endsWith('/pages')) {
        const page = Number(url.searchParams.get('page'));
        const offset = (page - 1) * 200;
        return { ok: true, json: async () => ({ data: Array.from({ length: Math.min(200, 1500 - offset) }, (_, n) => ({
          url: `https://business.example/${broken ? 0 : offset + n}`, statusCode: 200, indexability: 'INDEXABLE', decodedHtmlBytes: 2000,
        })), meta: { total: 1500 } }) };
      }
      return { ok: true, json: async () => ({ status: 'COMPLETED', pagesCrawled: 1500, createdAt: new Date(started).toISOString(), finishedAt: new Date(started + 10000).toISOString() }) };
    });
    return benchmark({ baseUrl: 'https://api.example', targets, run: true, env, now: () => started, request });
  }
  it('does not start audits in dry-run mode', async () => {
    const request = jest.fn();
    expect(await benchmark({ baseUrl: 'https://api.example', targets, request })).toMatchObject({ mode: 'dry-run', audits: 20 });
    expect(request).not.toHaveBeenCalled();
  });
  it('passes only when all 20 audits provide 1500 distinct successful pages', async () => {
    expect((await run(false)).passed).toBe(true);
    const bad = await run(true);
    expect(bad.passed).toBe(false);
    expect(bad.audits[0].verifiedPages).toBe(1);
  });
});
