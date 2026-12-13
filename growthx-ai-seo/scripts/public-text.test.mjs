import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import dns from "node:dns/promises";
import https from "node:https";
import { Readable } from "node:stream";
import { gzipSync } from "node:zlib";
import { createPublicReader } from "../src/lib/public-text.ts";

const options = { headers: {}, timeoutMs: 2000 };
const site = "https://example.com/";
const publicAnswer = { address: "93.184.216.34", family: 4 };

// Exercise the actual socket lookup callback without sending any network traffic.
function fixture(t, responses, answers = [publicAnswer]) {
  const lookup = t.mock.method(dns, "lookup", async () => answers);
  t.mock.method(https, "get", (url, opts, respond) => {
    const request = new EventEmitter();
    opts.lookup(url.hostname, { all: true }, (error, addresses) => {
      if (error) return request.emit("error", error);
      assert.deepEqual(addresses, [publicAnswer]);
      const { statusCode = 200, headers = {}, chunks = ["ok"] } = responses.shift();
      respond(Object.assign(Readable.from(chunks.map((c) => Buffer.from(c))), { statusCode, headers }));
    });
    return request;
  });
  return lookup;
}

test("public redirects recheck DNS and preserve response headers and UTF-8", async (t) => {
  const lookup = fixture(t, [
    { statusCode: 302, headers: { location: "/about" } },
    { headers: { "x-frame-options": "DENY" }, chunks: ["café"] },
  ]);
  const response = await createPublicReader()(site, options);
  assert.equal(response.url, site + "about");
  assert.equal(response.headers.get("x-frame-options"), "DENY");
  assert.equal(response.text, "café");
  assert.equal(lookup.mock.callCount(), 2);
});

test("mixed public and private DNS records fail closed", async (t) => {
  fixture(t, [], [publicAnswer, { address: "fd00::1", family: 6 }]);
  await assert.rejects(createPublicReader()(site, options), /Non-public/);
});

test("a redirect to a private literal is rejected before connecting", async (t) => {
  fixture(t, [{ statusCode: 301, headers: { location: "https://127.0.0.1/" } }]);
  await assert.rejects(createPublicReader()(site, options), /Non-public/);
});

test("child sitemaps stay on the selected domain across redirects", async (t) => {
  const lookup = fixture(t, [{ statusCode: 307, headers: { location: "https://other.example/" } }]);
  const read = createPublicReader();
  const scoped = { ...options, sitemapDomain: "example.com" };
  await assert.rejects(read("https://other.example/", scoped), /Invalid public/);
  await assert.rejects(read("https://www.example.com/", scoped), /Invalid public/);
  assert.equal(lookup.mock.callCount(), 1);
});

test("stream limits apply to chunked and compressed data after decoding", async (t) => {
  const block = Buffer.alloc(2 * 1024 * 1024);
  fixture(t, [
    { chunks: [block, "x"] },
    { headers: { "content-encoding": "gzip" }, chunks: [gzipSync(Buffer.alloc(block.length + 1))] },
    { headers: { "content-encoding": "gzip" }, chunks: [gzipSync("ok")] },
  ]);
  for (let n = 0; n < 2; n++) await assert.rejects(createPublicReader()(site, options), /limit/);
  assert.equal((await createPublicReader()(site, options)).text, "ok");
});

test("parallel reads share one byte budget, independent requests get fresh budgets", async (t) => {
  fixture(t, Array.from({ length: 5 }, () => ({ chunks: [Buffer.alloc(2 * 1024 * 1024)] })));
  const read = createPublicReader();
  await Promise.all(Array.from({ length: 4 }, () => read(site, options)));
  await assert.rejects(read(site, options), /limit/);
  assert.equal((await createPublicReader()(site, options)).status, 200);
});
