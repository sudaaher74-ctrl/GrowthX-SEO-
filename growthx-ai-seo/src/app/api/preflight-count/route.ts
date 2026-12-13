import { createPublicReader } from "@/lib/public-text";
import { NextResponse } from "next/server";
import { cleanDomainInput } from "@/lib/domain-utils";

const FREE_PAGE_LIMIT = 500;
const DOMAIN_RE = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;

function isPrivateOrBlockedHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  if (h === "localhost" || h.endsWith(".local") || h.endsWith(".internal")) return true;
  if (/^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(h)) return true;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(h)) return true;
  if (h === "::1" || h.startsWith("fc") || h.startsWith("fd") || h.startsWith("fe80:")) return true;
  return false;
}

function extractXmlLocs(xml: string): { sitemaps: string[]; urls: string[] } {
  const isIndex = /<sitemapindex[\s>]/i.test(xml);
  const locs = Array.from(xml.matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\s]+)\s*(?:\]\]>)?\s*<\/loc>/gi)).map(
    (m) => m[1].trim(),
  );
  if (isIndex) return { sitemaps: locs, urls: [] };
  return { sitemaps: [], urls: locs };
}

export async function POST(req: Request) {
  let rawDomain = "";
  try {
    const body = (await req.json()) as { domain?: string };
    rawDomain = String(body?.domain ?? "");
  } catch {
    return NextResponse.json({ message: "Invalid JSON body" }, { status: 400 });
  }

  const cleaned = cleanDomainInput(rawDomain);

  if (!cleaned || !DOMAIN_RE.test(cleaned) || isPrivateOrBlockedHost(cleaned)) {
    return NextResponse.json({ message: "Please enter a valid public website domain." }, { status: 400 });
  }

  const origin = `https://${cleaned}`;
  const read = createPublicReader();
  async function fetchTextFast(url: string, timeoutMs: number, sitemapDomain?: string) {
    try {
      const res = await read(url, {
        timeoutMs, sitemapDomain,
        headers: { "User-Agent": "GrowthXBot/2.0 (+https://reigel.in)" },
      });
      return res.ok ? res.text : null;
    } catch {
      return null;
    }
  }
  const urlSet = new Set<string>();
  let sitemapCount = 0;
  let homeLinkCount = 0;

  const [robotsTxt, homeHtml, rootSitemapXml, wpSitemapXml] = await Promise.all([
    fetchTextFast(`${origin}/robots.txt`, 3500),
    fetchTextFast(origin, 4500),
    fetchTextFast(`${origin}/sitemap.xml`, 4500),
    fetchTextFast(`${origin}/wp-sitemap.xml`, 3500),
  ]);

  // 1. Collect homepage internal links
  if (homeHtml) {
    const hrefs = Array.from(homeHtml.matchAll(/href=["']([^"']+)["']/gi)).map((m) => m[1]);
    for (const href of hrefs) {
      try {
        const resolved = new URL(href, origin);
        if (resolved.hostname.replace(/^www\./, "") === cleaned && !/\.(css|js|png|jpg|jpeg|webp|svg|pdf|ico|woff2?)$/i.test(resolved.pathname)) {
          const cleanUrl = `${resolved.origin}${resolved.pathname}`;
          if (!urlSet.has(cleanUrl)) {
            urlSet.add(cleanUrl);
            homeLinkCount++;
          }
        }
      } catch {
        // Ignore invalid href
      }
    }
  }

  // 2. Collect sitemap URLs (plus up to 6 child sitemaps from any sitemap index in parallel)
  const sitemapCandidates = new Set<string>();
  if (robotsTxt) {
    for (const m of robotsTxt.matchAll(/^Sitemap:\s*(https?:\/\/\S+)/gim)) {
      sitemapCandidates.add(m[1].trim());
    }
  }

  const childSitemaps: string[] = [];
  for (const xml of [rootSitemapXml, wpSitemapXml]) {
    if (!xml) continue;
    const { sitemaps, urls } = extractXmlLocs(xml);
    for (const u of urls) {
      if (!urlSet.has(u)) {
        urlSet.add(u);
        sitemapCount++;
      }
    }
    for (const sm of sitemaps) childSitemaps.push(sm);
  }

  for (const extraSm of sitemapCandidates) {
    if (extraSm !== `${origin}/sitemap.xml` && extraSm !== `${origin}/wp-sitemap.xml`) {
      childSitemaps.push(extraSm);
    }
  }

  if (childSitemaps.length > 0) {
    const childXmls = await Promise.all(childSitemaps.slice(0, 6).map((sm) => fetchTextFast(sm, 4000, cleaned)));
    for (const xml of childXmls) {
      if (!xml) continue;
      const { urls } = extractXmlLocs(xml);
      for (const u of urls) {
        if (!urlSet.has(u)) {
          urlSet.add(u);
          sitemapCount++;
        }
      }
    }
  }

  const estimatedPages = Math.max(1, urlSet.size);
  return NextResponse.json({
    domain: cleaned,
    origin,
    estimatedPages,
    sitemapCount,
    homeLinkCount,
    sitemapFound: sitemapCount > 0,
    sampleUrls: Array.from(urlSet).slice(0, 6),
    freePageLimit: FREE_PAGE_LIMIT,
    exceedsFreeLimit: estimatedPages > FREE_PAGE_LIMIT,
    planTier: "founder_free",
    planCrawlLimit: FREE_PAGE_LIMIT,
    timedOut: false,
  });
}
