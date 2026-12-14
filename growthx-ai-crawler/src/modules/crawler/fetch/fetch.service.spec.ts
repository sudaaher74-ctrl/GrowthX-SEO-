import { BrowserPoolService } from './browser-pool.service';
import { FetchService } from './fetch.service';
import { startFixtureServer, FixtureServer, SPA_SHELL_HTML } from '../testing/fixture-server';
import { SPA_CLIENT_BUNDLE, staticPage } from '../testing/spa-bundle';

describe('FetchService', () => {
  let pool: BrowserPoolService;
  let fetcher: FetchService;
  let server: FixtureServer | undefined;

  beforeAll(() => {
    pool = new BrowserPoolService();
    fetcher = new FetchService(pool);
  });

  afterAll(async () => {
    await pool.onModuleDestroy();
  });

  afterEach(async () => {
    await server?.close();
    server = undefined;
  });

  it('never renders a non-HTML response even when forceRender is requested', async () => {
    server = await startFixtureServer({ '/download': { headers: { 'content-type': 'image/png' }, body: 'binary asset' } });
    const render = jest.spyOn(pool, 'withPage');
    try {
      const out = await fetcher.fetch(server.url('/download'), { forceRender: true });
      expect(out.contentType).toBe('image/png');
      expect(out.tier).toBe('static');
      expect(render).not.toHaveBeenCalled();
    } finally { render.mockRestore(); }
  });

  it('uses one timeout budget for the entire changing redirect chain', async () => {
    server = await startFixtureServer({ '*': { handler: (req, res) => {
      const step = Number(new URL(req.url!, 'http://fixture.test').searchParams.get('step') || 0);
      setTimeout(() => { res.writeHead(302, { location: `/redirect?step=${step + 1}` }); res.end(); }, 100);
    } } });
    const started = Date.now();
    const out = await fetcher.fetch(server.url('/redirect?step=0'), { timeoutMs: 250, maxRedirects: 10 });
    expect(out.error?.kind).toBe('timeout');
    expect(Date.now() - started).toBeLessThan(1000);
    // Allow for the request whose response races with the single 250ms deadline.
    expect(server.requests.length).toBeLessThan(7);
  });

  it('does not start a browser after the shared render reservation is denied', async () => {
    server = await startFixtureServer({ '/': { body: SPA_SHELL_HTML } });
    const render = jest.spyOn(pool, 'withPage');
    const beforeRender = jest.fn(async () => false);
    try {
      const out = await fetcher.fetch(server.url('/'), { beforeRender });
      expect(beforeRender).toHaveBeenCalledTimes(1);
      expect(render).not.toHaveBeenCalled();
      expect(out.renderUnavailable).toBe(true);
      expect(out.renderBudgetExhausted).toBe(true);
    } finally { render.mockRestore(); }
  });

  it('does not request a page after its crawl deadline has expired', async () => {
    server = await startFixtureServer({ '/': { body: SPA_SHELL_HTML } });
    const out = await fetcher.fetch(server.url('/'), { deadlineAt: Date.now() - 1, maxRetries: 0 });
    expect(out.error?.kind).toBe('timeout');
    expect(server.requests).toHaveLength(0);
  });

  describe('SPA with an empty shell', () => {
    // Reproduces dronaarchery.com: an 803-byte body whose only content is
    // <div id="root">, with the title, meta description, JSON-LD, headings and
    // every link injected by JavaScript.
    beforeEach(async () => {
      server = await startFixtureServer({
        '/': { body: SPA_SHELL_HTML },
        '/assets/index-DrDh8OKf.js': { headers: { 'content-type': 'application/javascript' }, body: SPA_CLIENT_BUNDLE },
        '/assets/index-CUehCp4Q.css': { headers: { 'content-type': 'text/css' }, body: 'body{margin:0}' },
      });
    });

    it('escalates to the render tier and reads the rendered page', async () => {
      const out = await fetcher.fetch(server!.url('/'));

      expect(out.tier).toBe('rendered');
      expect(out.statusCode).toBe(200);
      expect(out.jsRequired).toBe(true);

      // The raw body is the shell; the rendered DOM is the page.
      expect(out.rawHtml.length).toBeLessThan(1000);
      expect(out.rawHtml).toContain('<div id="root">');
      expect(out.renderedHtml).toBeDefined();

      expect(out.renderDiff!.rawTitle).toBe('AURA | Premium Archery Academy');
      expect(out.renderDiff!.renderedTitle).toBe(
        'Best Archery Academy New Panvel | Archery Coaching Navi Mumbai | Drona Archery Academy',
      );
      expect(out.renderDiff!.renderedWordCount).toBeGreaterThan(400);
      expect(out.renderDiff!.rawLinkCount).toBe(0);
      expect(out.renderDiff!.renderedLinkCount).toBeGreaterThanOrEqual(10);
    });

    it('names why it escalated, with the SPA build fingerprints it saw', async () => {
      const out = await fetcher.fetch(server!.url('/'));

      expect(out.escalationReasons).toEqual(
        expect.arrayContaining(['EMPTY_BODY_TEXT', 'NO_ANCHORS', 'EMPTY_MOUNT_NODE', 'SPA_FINGERPRINT']),
      );
      expect(out.renderDiff!.fingerprints).toEqual(expect.arrayContaining(['vite-asset-bundle', 'vite-favicon']));
    });
  });

  it('waits past a stable loading message until the route content arrives', async () => {
    server = await startFixtureServer({ '/': { body: `<html><head><title>Loading</title></head><body><div id="root">Loading your fresh experience...</div><script>setTimeout(() => { document.querySelector('#root').innerHTML = '<main><h1>Fresh milk delivery</h1><p>Order fresh milk for your home.</p></main>'; document.title = 'Fresh milk delivery'; }, 2200);</script></body></html>` } });
    const out = await fetcher.fetch(server.url('/'), { forceRender: true });
    expect(out.tier).toBe('rendered');
    expect(out.html).toContain('<h1>Fresh milk delivery</h1>');
    expect(out.renderDiff?.renderedTitle).toBe('Fresh milk delivery');
  });

  it('does not render a page the origin already serves complete', async () => {
    server = await startFixtureServer({ '/': { body: staticPage({ title: 'Complete' }) } });

    const out = await fetcher.fetch(server!.url('/'));

    expect(out.tier).toBe('static');
    expect(out.jsRequired).toBe(false);
    expect(out.renderedHtml).toBeUndefined();
  });

  it('sends conditional ETag/Last-Modified validators and short-circuits on HTTP 304 without launching Playwright (Optimization #2)', async () => {
    const etag = '"v42-abc"';
    const lastModified = 'Mon, 23 Nov 2026 00:00:00 GMT';
    server = await startFixtureServer({
      '/': {
        handler: (req, res) => {
          if (req.headers['if-none-match'] === etag) {
            res.writeHead(304, { etag, 'last-modified': lastModified });
            res.end();
            return;
          }
          res.writeHead(200, {
            'content-type': 'text/html',
            etag,
            'last-modified': lastModified,
          });
          res.end(SPA_SHELL_HTML);
        },
      },
    });

    // First fetch captures ETag + Last-Modified
    const first = await fetcher.fetch(server.url('/'), { renderAllowed: false });
    expect(first.statusCode).toBe(200);
    expect(first.etag).toBe(etag);
    expect(first.lastModified).toBe(lastModified);
    expect(first.notModified).toBe(false);

    // Second fetch sends validators -> 304 Not Modified -> skips body download and Playwright render
    const renderSpy = jest.spyOn(pool, 'withPage');
    try {
      const second = await fetcher.fetch(server.url('/'), {
        renderAllowed: true,
        conditional: { etag: first.etag, lastModified: first.lastModified },
      });
      expect(second.statusCode).toBe(304);
      expect(second.notModified).toBe(true);
      expect(second.tier).toBe('static');
      expect(second.etag).toBe(etag);
      expect(renderSpy).not.toHaveBeenCalled();
      expect(server.requests[1].headers['if-none-match']).toBe(etag);
      expect(server.requests[1].headers['if-modified-since']).toBe(lastModified);
      expect(server.requests[1].headers['cache-control']).toBeUndefined();
    } finally {
      renderSpy.mockRestore();
    }
  });

  describe('a WAF that 403s a bare client', () => {
    // The origin answers 403 unless the request carries the header set a real
    // browser sends. The old fetcher sent a bare bot UA, took the 403 at face
    // value and recorded it against the page.
    beforeEach(async () => {
      server = await startFixtureServer({
        '/': {
          handler: (req, res) => {
            const ua = String(req.headers['user-agent'] || '');
            const looksLikeBrowser = /Chrome\//.test(ua) && Boolean(req.headers['sec-fetch-mode']) && Boolean(req.headers['accept-language']);
            if (!looksLikeBrowser) {
              res.writeHead(403, { 'content-type': 'text/html', server: 'test-waf' });
              res.end('<html><body>Forbidden</body></html>');
              return;
            }
            res.writeHead(200, { 'content-type': 'text/html' });
            res.end(staticPage({ title: 'Behind the WAF' }));
          },
        },
      });
    });

    it('sends browser headers and records no 403 at all', async () => {
      const out = await fetcher.fetch(server!.url('/'));

      expect(out.statusCode).toBe(200);
      expect(out.blockedSuspected).toBe(false);
      expect(out.html).toContain('Behind the WAF');
    });

    it('sends the headers a browser sends, not a bare User-Agent', async () => {
      await fetcher.fetch(server!.url('/'));

      const first = server!.requests[0];
      expect(first.userAgent).toMatch(/Chrome\//);
      expect(first.headers['accept-language']).toBeDefined();
      expect(first.headers['sec-fetch-mode']).toBe('navigate');
      expect(first.headers['upgrade-insecure-requests']).toBe('1');
    });
  });

  it('reports a persistent block as a suspicion carrying its evidence, not as a fact', async () => {
    server = await startFixtureServer({
      '/': { status: 403, headers: { server: 'cloudfront', 'cf-mitigated': 'challenge' }, body: 'blocked' },
    });

    const out = await fetcher.fetch(server!.url('/'));

    expect(out.blockedSuspected).toBe(true);
    expect(out.blockedEvidence).toContain('HTTP 403');
    expect(out.blockedEvidence).toContain('cloudfront');
    expect(out.blockedEvidence).toContain('cf-mitigated=challenge');
  });

  it('walks an apex to www to https chain hop by hop and calls it zero errors', async () => {
    // One origin standing in for three hops, since a loopback fixture cannot
    // own two hostnames; what is under test is that every hop is recorded and
    // that none of them is treated as a failure.
    server = await startFixtureServer({
      '/apex': { status: 301, headers: { location: '/www' } },
      '/www': { status: 301, headers: { location: '/www/secure' } },
      '/www/secure': { body: staticPage({ title: 'Landed' }) },
    });

    const out = await fetcher.fetch(server!.url('/apex'));

    expect(out.statusCode).toBe(200);
    expect(out.error).toBeUndefined();
    expect(out.statusChain.map((h) => h.status)).toEqual([301, 301, 200]);
    expect(out.statusChain[0].location).toBe('/www');
    expect(out.finalUrl).toBe(server!.url('/www/secure'));
  });

  it('refuses to invent a status when the transport fails', async () => {
    // A closed port on loopback: the connection is refused outright, so no
    // origin ever answers. The old fetcher wrote 500 here, and 403 for a
    // malformed URL, so a fault on our side became a fact about the site.
    const closed = await startFixtureServer({});
    const deadOrigin = closed.origin;
    await closed.close();

    const out = await fetcher.fetch(`${deadOrigin}/`);

    expect(out.statusCode).toBeUndefined();
    expect(out.tier).toBe('failed');
    expect(out.error).toBeDefined();
    expect(['dns', 'proxy', 'timeout', 'unknown']).toContain(out.error!.kind);
  });

  it('gives up on a request that never answers, as a timeout and not a status', async () => {
    server = await startFixtureServer({
      '/hang': { handler: () => { /* deliberately never responds */ } },
    });

    const out = await fetcher.fetch(server!.url('/hang'), { timeoutMs: 800 });

    expect(out.statusCode).toBeUndefined();
    expect(out.error!.kind).toBe('timeout');
  });

  it('attributes a proxy gateway error to our network, not to the site', async () => {
    // A bare 502 carrying none of the headers an origin gateway attaches, while
    // a forward proxy is configured for this process.
    const previous = process.env.HTTPS_PROXY;
    process.env.HTTPS_PROXY = 'http://127.0.0.1:1';
    try {
      server = await startFixtureServer({ '/': { status: 502, body: 'Bad Gateway' } });

      const out = await fetcher.fetch(server!.url('/'));

      expect(out.statusCode).toBeUndefined();
      expect(out.error!.kind).toBe('proxy');
    } finally {
      if (previous === undefined) delete process.env.HTTPS_PROXY;
      else process.env.HTTPS_PROXY = previous;
    }
  });

  it('still trusts a 502 that identifies itself as an origin gateway', async () => {
    const previous = process.env.HTTPS_PROXY;
    process.env.HTTPS_PROXY = 'http://127.0.0.1:1';
    try {
      server = await startFixtureServer({ '/': { status: 502, headers: { server: 'nginx/1.24.0' }, body: 'Bad Gateway' } });

      const out = await fetcher.fetch(server!.url('/'));

      expect(out.statusCode).toBe(502);
      expect(out.error).toBeUndefined();
    } finally {
      if (previous === undefined) delete process.env.HTTPS_PROXY;
      else process.env.HTTPS_PROXY = previous;
    }
  });

  it('classifies a malformed URL as our fault, never as a 403', async () => {
    const out = await fetcher.fetch('http://[not a url');

    expect(out.statusCode).toBeUndefined();
    expect(out.error!.kind).not.toBe('http');
  });

  it('stops a redirect loop instead of following it forever', async () => {
    server = await startFixtureServer({
      '/loop': { status: 302, headers: { location: '/loop' } },
    });

    const out = await fetcher.fetch(server!.url('/loop'));

    expect(out.tier).toBe('failed');
    expect(out.error!.message).toMatch(/loop/i);
  });

  it('honours a spent render budget rather than rendering anyway', async () => {
    server = await startFixtureServer({
      '/': { body: SPA_SHELL_HTML },
      '/assets/index-DrDh8OKf.js': { headers: { 'content-type': 'application/javascript' }, body: SPA_CLIENT_BUNDLE },
    });

    const out = await fetcher.fetch(server!.url('/'), { renderAllowed: false });

    expect(out.tier).toBe('static');
    expect(out.renderUnavailable).toBe(true);
    expect(out.escalationReasons.length).toBeGreaterThan(0);
  });

  it('waits for hydration and in-flight API fetches on a pre-rendered Vite SPA shell', async () => {
    const preRenderedShell = `<!doctype html><html><head><title>Shop</title><script type="module" src="/assets/index-Abc12345.js"></script></head><body><div id="root"><h1>Shop</h1><p>Static fallback text with enough characters to look populated before React hydrates and calls the product catalog API.</p><nav><a href="/about">About</a></nav></div></body></html>`;
    const clientScript = `
      setTimeout(() => {
        fetch('/api/catalog').then(r => r.json()).then(items => {
          const links = items.map(i => '<a href="/product/' + i.slug + '">' + i.name + '</a>').join('');
          document.querySelector('#root').innerHTML =
            '<main><h1>Hydrated Product Catalog</h1>' +
            '<p>Explore our complete freshly hydrated dairy catalog loaded dynamically from the live inventory API with farm-direct pricing and daily delivery options.</p>' +
            '<nav><a href="/about">About</a>' + links + '</nav></main>';
        });
      }, 200);
    `;
    server = await startFixtureServer({
      '/': { body: preRenderedShell },
      '/assets/index-Abc12345.js': { headers: { 'content-type': 'application/javascript' }, body: clientScript },
      '/api/catalog': {
        handler: (_req, res) => {
          setTimeout(() => {
            res.writeHead(200, { 'content-type': 'application/json' });
            res.end(JSON.stringify([{ slug: 'dynamic-sku', name: 'Dynamic SKU' }]));
          }, 600);
        },
      },
    });

    const out = await fetcher.fetch(server.url('/'));

    expect(out.tier).toBe('rendered');
    expect(out.html).toContain('/product/dynamic-sku');
    expect(out.jsRequired).toBe(true);
  });
});
