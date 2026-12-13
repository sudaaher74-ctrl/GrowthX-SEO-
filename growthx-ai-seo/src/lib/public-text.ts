import dns from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import { pipeline } from "node:stream/promises";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";
import ipaddr from "ipaddr.js";

const MAX_BYTES = 2 * 1024 * 1024;
const REDIRECTS = new Set([301, 302, 303, 307, 308]);

type Options = {
  timeoutMs: number;
  headers: Record<string, string>;
  sitemapDomain?: string;
};

function checkTarget(url: URL, sitemapDomain?: string) {
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password ||
      !host.includes(".") || /\.(local|localhost|internal)$/.test(host) ||
      (sitemapDomain && host.replace(/^www\./, "") !== sitemapDomain.replace(/^www\./, ""))) {
    throw new Error("Invalid public website address");
  }
  // Node skips lookup for IP literals.
  if (ipaddr.isValid(host) && ipaddr.parse(host).range() !== "unicast") {
    throw new Error("Non-public address");
  }
}

// Filter at socket creation. Never perform a second, unvalidated DNS lookup.
const publicLookup: NonNullable<http.RequestOptions["lookup"]> = (host, options, callback) => {
  dns.lookup(host, { all: true }).then((answers) => {
    if (!answers.length || answers.some(({ address }) => ipaddr.parse(address).range() !== "unicast")) {
      throw new Error("Non-public address");
    }
    return answers;
  }).then((answers) => {
    if (options.all) callback(null, answers);
    else callback(null, answers[0].address, answers[0].family);
  }, (error) => callback(error, "", 0));
};

function open(url: URL, headers: Options["headers"], signal: AbortSignal) {
  return new Promise<http.IncomingMessage>((resolve, reject) => {
    const transport = url.protocol === "https:" ? https : http;
    transport.get(url, { agent: false, headers, lookup: publicLookup, signal }, resolve)
      .on("error", reject);
  });
}

// Create once per inbound request so concurrent sitemap reads share one budget.
export function createPublicReader() {
  let remaining = 8 * 1024 * 1024;
  return async function read(target: string, { timeoutMs, headers, sitemapDomain }: Options) {
    let url = new URL(target);
    const signal = AbortSignal.timeout(timeoutMs);
    for (let hop = 0; hop <= 4; hop++) {
      checkTarget(url, sitemapDomain);
      if (remaining <= 0) throw new Error("Download limit exceeded");
      const res = await open(url, headers, signal);
      try {
        const status = res.statusCode;
        if (!status) throw new Error("Missing HTTP status");
        if (REDIRECTS.has(status) && res.headers.location) {
          url = new URL(res.headers.location, url);
          continue;
        }
        const ok = status >= 200 && status < 300;
        const result = { status, ok, url: url.href, headers: new Headers(), text: "" };
        for (const key of ["content-security-policy", "x-frame-options"]) {
          const value = res.headers[key];
          if (typeof value === "string") result.headers.set(key, value);
        }
        if (!ok) return result;

        const chunks: Buffer[] = [];
        let size = 0;
        async function collect(source: AsyncIterable<Buffer>) {
          for await (const chunk of source) {
            size += chunk.length;
            remaining -= chunk.length;
            if (size > MAX_BYTES || remaining < 0) throw new Error("Download limit exceeded");
            chunks.push(chunk);
          }
        }
        switch (res.headers["content-encoding"]?.toLowerCase()) {
          case "gzip": await pipeline(res, createGunzip(), collect, { signal }); break;
          case "deflate": await pipeline(res, createInflate(), collect, { signal }); break;
          case "br": await pipeline(res, createBrotliDecompress(), collect, { signal }); break;
          case undefined:
          case "identity": await pipeline(res, collect, { signal }); break;
          default: throw new Error("Unsupported content encoding");
        }
        result.text = Buffer.concat(chunks).toString("utf8");
        return result;
      } finally {
        res.destroy();
      }
    }
    throw new Error("Too many redirects");
  };
}
