'use strict';

const http = require('http');

const marker = 'REIGEL-IMMUNITY09-SYNTHETIC-STAGING-CONTENT';
let slowRequests = 0;

function page(label) {
  return `<!doctype html><html><head><title>${label}</title><meta name="description" content="Synthetic staging page"></head><body><main><h1>${label}</h1><p>${marker}. This page is generated only by the isolated staging fixture. It contains no customer or production data and is served inside the private Docker staging network.</p></main></body></html>`;
}

const server = http.createServer((req, res) => {
  const pathname = new URL(req.url || '/', 'http://stage-fixture').pathname;
  if (pathname === '/health') {
    res.writeHead(200, { 'content-type': 'text/plain' }).end('ok');
    return;
  }
  if (pathname === '/__state') {
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ slowRequests }));
    return;
  }
  if (pathname === '/robots.txt') {
    res.writeHead(200, { 'content-type': 'text/plain' }).end('User-agent: *\nAllow: /\n');
    return;
  }
  if (pathname === '/sitemap.xml') {
    res.writeHead(404, { 'content-type': 'text/plain' }).end('No sitemap in synthetic fixture');
    return;
  }
  if (pathname === '/slow') {
    slowRequests++;
    if (slowRequests === 1) {
      const timer = setTimeout(() => {
        if (!res.destroyed) res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(page('Synthetic recovery page'));
      }, 60000);
      res.on('close', () => clearTimeout(timer));
      return;
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(page('Synthetic recovery page'));
    return;
  }
  if (pathname === '/bench' || pathname.startsWith('/bench/')) {
    const links = pathname === '/bench' ? Array.from({ length: 49 }, (_, i) => `<a href="/bench/${i+1}">Synthetic product ${i+1}</a>`).join('') : '';
    setTimeout(() => res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(page('Synthetic benchmark product').replace('</main>', `<p>${marker.repeat(30)}</p>${links}</main>`)), 150);
    return;
  }
  if (pathname === '/fast') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(page('Synthetic fast page'));
    return;
  }
  res.writeHead(404, { 'content-type': 'text/html; charset=utf-8' }).end('<!doctype html><title>Not found</title>');
});

server.listen(8080, '0.0.0.0', () => process.stdout.write('synthetic fixture listening on 8080\n'));
