import { publicAxios } from '../../security/ssrf';
import { Injectable, Logger } from '@nestjs/common';
import * as zlib from 'zlib';
import * as cheerio from 'cheerio';
import { parseRobotsTxt, ParsedRobots, isAllowedByRobots, selectGroup } from './robots-txt';
import { parseSitemapXml, SitemapEntry } from './sitemap-parser';
import { describeHtmlResponse, isHtmlResponse } from './html-response';
import { normalizeUrl } from '../url/url-normalizer';
import { registrableDomain, sameRegistrableDomain } from '../url/registrable-domain';
import { REIGEL_CRAWLER_UA } from '../fetch/fetch.service';
import { deadlineSignal } from '../fetch/http-deadline';
import { extractUrlsFromJsonLd } from '../page-extract';
import { crawlExclusionReason } from '../crawlable';

export type DiscoverySource =
  | 'seed'
  | 'sitemap'
  | 'homepage'
  | 'internal_links'
  | 'javascript_dom'
  | 'canonical'
  | 'hreflang'
  | 'redirect_destination'
  | 'pagination'
  | 'breadcrumb'
  | 'navigation'
  | 'footer'
  | 'gsc_data'
  | 'ga4_data'
  | 'server_logs'
  | 'user_list'
  | 'other'
  | 'link'
  | 'bundle'
  | 'robots';

export interface DiscoveredUrl {
  url: string;
  normalizedUrl: string;
  source: DiscoverySource;
  /** The sitemap or page this URL was found in. */
  foundIn?: string;
}

export interface SitemapFinding {
  kind: 'WRONG_DOMAIN' | 'UNREACHABLE' | 'NOT_A_SITEMAP' | 'EMPTY';
  sitemapUrl: string;
  evidence: string;
  /** Sample of the offending URLs, for the issue's evidence. */
  sampleUrls?: string[];
  foreignDomain?: string;
  /**
   * NOT_A_SITEMAP only: the body was an HTML page (a soft 404, a catch-all
   * route, a bot challenge) rather than malformed XML.
   */
  servedHtml?: boolean;
}

export interface DiscoveryResult {
  urls: DiscoveredUrl[];
  robots?: ParsedRobots;
  robotsFetched: boolean;
  crawlDelayMs?: number;
  sitemapsFetched: string[];
  sitemapEntries: SitemapEntry[];
  /** Sitemap URLs that are not on the crawl target's registrable domain. */
  foreignSitemapUrls: string[];
  findings: SitemapFinding[];
}

/** Tried in order when robots.txt declares no sitemap. */
const FALLBACK_SITEMAP_PATHS = [
  '/sitemap.xml',
  '/sitemap_index.xml',
  '/sitemap-index.xml',
  '/wp-sitemap.xml',
  '/sitemap/sitemap.xml',
  '/sitemap/index.xml',
];

const DEFAULT_MAX_INDEX_DEPTH = 3;

/**
 * Seeds the frontier from every source a site offers, not just its links.
 *
 * The previous crawler did parse the sitemap, but nothing compared the URLs it
 * returned to the site being crawled. On dronaarchery.com the sitemap lists
 * five URLs on `deonaarcheryacademy.com`, which does not resolve; all five were
 * enqueued, all five failed DNS, and the crawl reported "sitemap found" and
 * finished with one page. The union here exists so that no single broken source
 * can end a crawl, and the findings exist so that a broken one is reported
 * rather than absorbed.
 */
@Injectable()
export class DiscoveryService {
  private readonly logger = new Logger(DiscoveryService.name);

  get userAgentToken(): string {
    return process.env.CRAWLER_UA_TOKEN || 'ReigelBot';
  }

  private get robotsTokensToCheck(): string[] {
    const primary = this.userAgentToken;
    const tokens = [primary];
    if (!tokens.some((t) => t.toLowerCase() === 'reigelbot')) tokens.push('ReigelBot');
    if (!tokens.some((t) => t.toLowerCase() === 'growthxbot')) tokens.push('GrowthXBot');
    return tokens;
  }

  private get httpHeaders(): Record<string, string> {
    return {
      'User-Agent': process.env.CRAWLER_USER_AGENT || REIGEL_CRAWLER_UA,
      Accept: 'application/xml, text/xml, text/plain, */*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.9',
      'Accept-Encoding': 'gzip, deflate',
    };
  }

  /** Reads and parses robots.txt. Returns undefined when it could not be read. */
  async fetchRobots(origin: string): Promise<ParsedRobots | undefined> {
    const robotsUrl = new URL('/robots.txt', origin).toString();
    const robotsTimeout = Number(process.env.ROBOTS_TIMEOUT_MS || 10000);
    try {
      const response = await publicAxios.get(robotsUrl, {
        headers: this.httpHeaders,
        timeout: robotsTimeout,
        signal: deadlineSignal(robotsTimeout),
        validateStatus: () => true,
        responseType: 'text',
        transitional: { silentJSONParsing: false, forcedJSONParsing: false, clarifyTimeoutError: true },
      });
      if (response.status !== 200 || typeof response.data !== 'string') {
        // An absent robots.txt is an allow-all, and saying so explicitly is
        // different from failing to read one.
        this.logger.debug(`No robots.txt at ${robotsUrl} (HTTP ${response.status}).`);
        return { groups: [], sitemaps: [], raw: '' };
      }
      // An HTML page at /robots.txt (a catch-all route, a soft 404) is an
      // absent robots.txt too, not a file whose markup holds directives.
      if (isHtmlResponse(response.data, String(response.headers?.['content-type'] ?? ''))) {
        this.logger.debug(describeHtmlResponse(robotsUrl, response.data));
        return { groups: [], sitemaps: [], raw: '' };
      }
      return parseRobotsTxt(response.data);
    } catch (err) {
      this.logger.warn(`robots.txt at ${robotsUrl} could not be read: ${(err as Error).message}`);
      return undefined;
    }
  }

  isAllowed(robots: ParsedRobots | undefined, targetUrl: string): { allowed: boolean; evidence: string } | undefined {
    if (!robots) return undefined;
    // Prefer an exact token group matching ReigelBot or legacy GrowthXBot before falling back to '*'.
    for (const token of this.robotsTokensToCheck) {
      const exactGroup = robots.groups.find((g) => g.agents.includes(token.toLowerCase()));
      if (exactGroup) {
        return isAllowedByRobots(robots, token, targetUrl);
      }
    }
    return isAllowedByRobots(robots, this.userAgentToken, targetUrl);
  }

  /**
   * Fetches one sitemap document, transparently ungzipping a `.xml.gz`.
   *
   * Read as bytes rather than text because that is the only way to tell a
   * gzipped body from one that merely claims to be: plenty of hosts serve
   * `.xml.gz` with `content-type: application/xml` and no `content-encoding`,
   * and plenty serve a plain `.xml` under a `.gz` name. The magic number
   * decides.
   */
  private async fetchSitemapDocument(
    sitemapUrl: string,
  ): Promise<{ status: number; xml?: string; contentType?: string; error?: string }> {
    const sitemapTimeout = Number(process.env.SITEMAP_TIMEOUT_MS || 15000);
    try {
      const maxSitemapBytes = Number(process.env.MAX_SITEMAP_BYTES || 50 * 1024 * 1024);
      const response = await publicAxios.get(sitemapUrl, {
        headers: this.httpHeaders,
        timeout: sitemapTimeout,
        signal: deadlineSignal(sitemapTimeout),
        validateStatus: () => true,
        responseType: 'arraybuffer',
        decompress: true,
        maxContentLength: maxSitemapBytes,
        maxBodyLength: maxSitemapBytes,
      });
      if (response.status !== 200) return { status: response.status };
      const contentType = String(response.headers?.['content-type'] ?? '') || undefined;

      let buffer = Buffer.from(response.data as ArrayBuffer);
      if (buffer.length > 2 && buffer[0] === 0x1f && buffer[1] === 0x8b) {
        try {
          // Bound decompressed output to prevent gzip decompression bombs from OOMing workers.
          buffer = zlib.gunzipSync(buffer, { maxOutputLength: maxSitemapBytes });
        } catch (err) {
          return { status: response.status, error: `gzip could not be decoded (or exceeded size cap): ${(err as Error).message}` };
        }
      }
      return { status: response.status, xml: buffer.toString('utf8'), contentType };
    } catch (err) {
      return { status: 0, error: (err as Error).message };
    }
  }

  /**
   * Walks a sitemap tree, following index files up to `maxDepth` levels.
   *
   * Every document fetched is recorded whether or not it yielded URLs, and a
   * sitemap that is unreachable or is not XML becomes a finding. Silence about
   * a broken sitemap is what let a crawl end at one page while reporting that
   * a sitemap had been found.
   */
  private async walkSitemap(
    sitemapUrl: string,
    crawlOrigin: string,
    visited: Set<string>,
    result: DiscoveryResult,
    depth: number,
    maxDepth: number,
  ): Promise<void> {
    if (depth > maxDepth || visited.has(sitemapUrl)) return;
    visited.add(sitemapUrl);

    const doc = await this.fetchSitemapDocument(sitemapUrl);
    if (doc.status !== 200 || !doc.xml) {
      result.findings.push({
        kind: 'UNREACHABLE',
        sitemapUrl,
        evidence: doc.error ? `${sitemapUrl} could not be fetched: ${doc.error}` : `${sitemapUrl} returned HTTP ${doc.status}`,
      });
      return;
    }

    // Checked before parsing. An HTML page is not broken XML: it is a page
    // where no sitemap exists, or a challenge that kept us out, and treating it
    // as XML is what turned every catch-all site into a "broken sitemap".
    if (isHtmlResponse(doc.xml, doc.contentType)) {
      this.logger.debug(`${sitemapUrl} answered with HTML, not a sitemap.`);
      result.findings.push({
        kind: 'NOT_A_SITEMAP',
        sitemapUrl,
        servedHtml: true,
        evidence: describeHtmlResponse(sitemapUrl, doc.xml),
      });
      return;
    }

    const parsed = parseSitemapXml(doc.xml);
    if (parsed.kind === 'unknown') {
      result.findings.push({
        kind: 'NOT_A_SITEMAP',
        sitemapUrl,
        evidence: `${sitemapUrl} returned 200 but is neither a <urlset> nor a <sitemapindex>. First 120 bytes: ${doc.xml.slice(0, 120).replace(/\s+/g, ' ')}`,
      });
      return;
    }

    result.sitemapsFetched.push(sitemapUrl);

    if (parsed.kind === 'index') {
      if (parsed.children.length === 0) {
        result.findings.push({ kind: 'EMPTY', sitemapUrl, evidence: `${sitemapUrl} is a sitemap index containing no <sitemap> entries.` });
      }
      for (const child of parsed.children) {
        await this.walkSitemap(child, crawlOrigin, visited, result, depth + 1, maxDepth);
      }
      return;
    }

    if (parsed.entries.length === 0) {
      result.findings.push({ kind: 'EMPTY', sitemapUrl, evidence: `${sitemapUrl} is a <urlset> containing no <url> entries.` });
      return;
    }

    const foreign: string[] = [];
    for (const entry of parsed.entries) {
      result.sitemapEntries.push(entry);

      // hreflang alternates are real, crawlable URLs and belong in the frontier.
      const candidates = [entry.loc, ...(entry.alternates || []).map((a) => a.href)];
      for (const candidate of candidates) {
        if (!sameRegistrableDomain(candidate, crawlOrigin)) {
          foreign.push(candidate);
          continue;
        }
        const normalized = normalizeUrl(candidate);
        if (normalized) {
          result.urls.push({ url: candidate, normalizedUrl: normalized, source: 'sitemap', foundIn: sitemapUrl });
        }
      }
    }

    if (foreign.length > 0) {
      result.foreignSitemapUrls.push(...foreign);
      result.findings.push({
        kind: 'WRONG_DOMAIN',
        sitemapUrl,
        foreignDomain: registrableDomain(foreign[0]),
        sampleUrls: foreign.slice(0, 5),
        evidence:
          `${foreign.length} of ${parsed.entries.length} URLs in ${sitemapUrl} are on ${registrableDomain(foreign[0])}, ` +
          `not ${registrableDomain(crawlOrigin)}. For example: ${foreign.slice(0, 3).join(', ')}`,
      });
    }
  }

  /**
   * Every URL the site tells us about, before a single page is fetched.
   *
   * The start URL is always included, so a site whose robots.txt and sitemap
   * are both broken still gets crawled from its homepage.
   */
  async discoverSeeds(startUrl: string, options: { useSitemap?: boolean; maxIndexDepth?: number } = {}): Promise<DiscoveryResult> {
    const origin = new URL(startUrl).origin;
    const result: DiscoveryResult = {
      urls: [],
      robotsFetched: false,
      sitemapsFetched: [],
      sitemapEntries: [],
      foreignSitemapUrls: [],
      findings: [],
    };

    const startNormalized = normalizeUrl(startUrl);
    if (startNormalized) {
      result.urls.push({ url: startUrl, normalizedUrl: startNormalized, source: 'seed' });
    }

    const robots = await this.fetchRobots(origin);
    result.robots = robots;
    result.robotsFetched = robots !== undefined;
    if (robots) {
      let delay: number | undefined;
      for (const token of this.robotsTokensToCheck) {
        const g = selectGroup(robots, token);
        if (g?.crawlDelayMs != null) {
          delay = delay == null ? g.crawlDelayMs : Math.max(delay, g.crawlDelayMs);
        }
      }
      result.crawlDelayMs = delay;
    }

    if (options.useSitemap === false) return result;

    // Declared sitemaps first, then the conventional paths. Both are tried:
    // a declared sitemap on the wrong domain is precisely the case where the
    // fallbacks are the only thing that saves the crawl.
    const candidates: string[] = [];
    for (const declared of robots?.sitemaps || []) {
      // Raised from the declaration itself, before a request is made. A
      // sitemap declared on a domain that does not resolve cannot be fetched,
      // so waiting for the fetch to fail would report it as merely unreachable
      // and lose the actual finding: robots.txt is pointing somewhere else.
      if (!sameRegistrableDomain(declared, origin)) {
        result.findings.push({
          kind: 'WRONG_DOMAIN',
          sitemapUrl: declared,
          foreignDomain: registrableDomain(declared),
          sampleUrls: [declared],
          evidence:
            `robots.txt at ${origin}/robots.txt declares "Sitemap: ${declared}", which is on ` +
            `${registrableDomain(declared)} rather than ${registrableDomain(origin)}.`,
        });
      }
      candidates.push(declared);
    }
    for (const path of FALLBACK_SITEMAP_PATHS) {
      const candidate = new URL(path, origin).toString();
      if (!candidates.includes(candidate)) candidates.push(candidate);
    }

    const visited = new Set<string>();
    const maxDepth = options.maxIndexDepth ?? Number(process.env.MAX_SITEMAP_INDEX_DEPTH || DEFAULT_MAX_INDEX_DEPTH);
    for (const candidate of candidates) {
      await this.walkSitemap(candidate, origin, visited, result, 0, maxDepth);
    }

    // A fallback path that simply is not there is not a finding; only a
    // declared sitemap that fails is. Otherwise every site without a
    // /wp-sitemap.xml collects four spurious issues.
    const declared = new Set(robots?.sitemaps || []);
    result.findings = result.findings.filter((f) => f.kind !== 'UNREACHABLE' || declared.has(f.sitemapUrl) || result.sitemapsFetched.length === 0);

    // The same goes for a guessed path that answers with an HTML page: on a
    // site that serves a page for every URL, that is how "not here" looks.
    // Once a real sitemap has been read they say nothing at all. When none
    // was, they say one thing, "no sitemap could be found", and it is said once
    // rather than once per guessed path.
    const guessedHtml = result.findings.filter((f) => f.servedHtml && !declared.has(f.sitemapUrl));
    if (guessedHtml.length > 0) {
      result.findings = result.findings.filter((f) => !guessedHtml.includes(f));
      if (result.sitemapsFetched.length === 0 && declared.size === 0) {
        result.findings.push({
          ...guessedHtml[0],
          evidence:
            guessedHtml.length === 1
              ? guessedHtml[0].evidence
              : `No sitemap was found: ${guessedHtml.length} conventional sitemap paths ` +
                `(${guessedHtml.map((f) => new URL(f.sitemapUrl).pathname).join(', ')}) returned an HTML page instead. ` +
                guessedHtml[0].evidence,
        });
      }
    }

    return result;
  }

  /**
   * Links from a rendered page: anchors, rel=next/prev/canonical/alternate,
   * JSON-LD structured data, and hrefs embedded in inline scripts/JSON.
   */
  extractLinks(html: string, pageUrl: string, defaultSource?: DiscoverySource): DiscoveredUrl[] {
    const $ = cheerio.load(html || '');
    const found = new Map<string, DiscoveredUrl>();

    const isHomepage = (() => {
      try {
        const u = new URL(pageUrl);
        return u.pathname === '/' || u.pathname === '';
      } catch {
        return false;
      }
    })();

    const linkSource: DiscoverySource = defaultSource || (isHomepage ? 'homepage' : 'internal_links');

    const add = (href: string | undefined, source: DiscoverySource) => {
      if (!href) return;
      const normalized = normalizeUrl(href, { base: pageUrl });
      if (!normalized || !sameRegistrableDomain(normalized, pageUrl)) return;
      if (!found.has(normalized)) {
        found.set(normalized, { url: normalized, normalizedUrl: normalized, source, foundIn: pageUrl });
      }
    };

    $('a[href]').each((_, el) => {
      const $el = $(el);
      let source: DiscoverySource = linkSource;
      if ($el.closest('nav[aria-label*="breadcrumb" i], [class*="breadcrumb" i], ol.breadcrumb').length > 0) {
        source = 'breadcrumb';
      } else if ($el.closest('footer, [role="contentinfo"]').length > 0) {
        source = 'footer';
      } else if ($el.closest('header, nav, [role="navigation"]').length > 0) {
        source = isHomepage ? 'homepage' : 'navigation';
      }
      add($el.attr('href'), source);
    });
    $('link[rel]').each((_, el) => {
      const $el = $(el);
      const rel = ($el.attr('rel') || '').toLowerCase();
      if (['next', 'prev', 'previous'].includes(rel)) {
        add($el.attr('href'), 'pagination');
      } else if (rel === 'alternate' && $el.attr('hreflang')) {
        add($el.attr('href'), 'hreflang');
      } else if (rel === 'alternate') {
        add($el.attr('href'), linkSource);
      } else if (rel === 'canonical') {
        add($el.attr('href'), 'canonical');
      }
    });

    // Next.js ships its route data in a JSON island; a route named there is a
    // page, and on an app that renders its navigation client-side it may be the
    // only place the route appears at all.
    $('script[type="application/json"], script#__NEXT_DATA__').each((_, el) => {
      const raw = $(el).html();
      if (!raw || raw.length > 2_000_000) return;
      for (const match of raw.matchAll(/"(\/(?!\/)[A-Za-z0-9._~\-/]*)"/g)) {
        add(match[1], linkSource);
      }
    });

    // Extract URLs from JSON-LD structured data
    const jsonLd: unknown[] = [];
    $('script[type="application/ld+json" i]').each((_, el) => {
      const raw = $(el).html();
      if (!raw) return;
      try {
        const parsed = JSON.parse(raw.trim());
        if (Array.isArray(parsed)) jsonLd.push(...parsed);
        else jsonLd.push(parsed);
      } catch {}
    });
    for (const jsonUrl of extractUrlsFromJsonLd(jsonLd, pageUrl)) {
      add(jsonUrl, linkSource);
    }

    return [...found.values()];
  }

  /**
   * Normalizes and validates URLs from authorized external/user-supplied
   * discovery sources (Google Search Console, GA4 landing pages, server logs,
   * or user-provided URL lists), strictly scoped to the crawl origin's
   * registrable domain.
   */
  discoverFromAuthorizedSources(
    origin: string,
    sources: {
      gscUrls?: string[];
      ga4Urls?: string[];
      serverLogUrls?: string[];
      userProvidedUrls?: string[];
    },
  ): DiscoveredUrl[] {
    const out: DiscoveredUrl[] = [];
    const seen = new Set<string>();
    const addBatch = (rawUrls: string[] | undefined, source: DiscoverySource, foundIn: string) => {
      if (!Array.isArray(rawUrls)) return;
      for (const raw of rawUrls) {
        if (!raw || typeof raw !== 'string') continue;
        const normalized = normalizeUrl(raw.trim(), { base: origin });
        if (!normalized || !sameRegistrableDomain(normalized, origin)) continue;
        if (crawlExclusionReason(normalized)) continue;
        const key = `${source}:${normalized}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ url: raw.trim(), normalizedUrl: normalized, source, foundIn });
      }
    };

    addBatch(sources.gscUrls, 'gsc_data', 'authorized:google_search_console');
    addBatch(sources.ga4Urls, 'ga4_data', 'authorized:google_analytics_4');
    addBatch(sources.serverLogUrls, 'server_logs', 'authorized:server_logs');
    addBatch(sources.userProvidedUrls, 'user_list', 'authorized:user_list');
    return out;
  }

  /**
   * Routes read out of a JavaScript bundle, for an app that renders its own
   * navigation.
   *
   * Best-effort by nature, and marked `bundle` so nothing downstream mistakes a
   * guess for a fact. Distinguishes authoritative build manifests (Next.js
   * `_buildManifest.js`) from heuristic string extraction in generic bundles:
   * on hosts that return HTTP 200 for any unknown path (SPA catch-all rewrites),
   * heuristic bundle guesses cannot be verified by status code alone and are
   * skipped to avoid polluting crawls with synthetic soft-404s.
   */
  async discoverBundleRoutes(origin: string, html: string, robots?: ParsedRobots): Promise<DiscoveredUrl[]> {
    const $ = cheerio.load(html || '');
    const scripts: string[] = [];
    $('script[src]').each((_, el) => {
      const src = $(el).attr('src');
      if (src) {
        try {
          scripts.push(new URL(src, origin).toString());
        } catch {}
      }
    });

    const manifestRoutes = new Set<string>();
    const heuristicRoutes = new Set<string>();

    // Next.js publishes its route table verbatim.
    const buildManifest = scripts.find((s) => /_buildManifest\.js$/.test(s));
    if (buildManifest) {
      const body = await this.fetchText(buildManifest);
      if (body) {
        for (const match of body.matchAll(/"(\/[A-Za-z0-9._~\-/[\]]*)"\s*:/g)) {
          const route = match[1];
          // Dynamic segments and internal error/special Next routes cannot be fetched as pages.
          if (!route.includes('[') && !/^\/_(?:app|document|error|not-found)\b/.test(route)) {
            manifestRoutes.add(route);
          }
        }
      }
    }

    // React Router and friends: root-anchored path string literals in the main bundle.
    for (const script of scripts.filter((s) => !/_buildManifest\.js$/.test(s)).slice(0, 3)) {
      const body = await this.fetchText(script);
      if (!body) continue;
      for (const match of body.matchAll(/path\s*:\s*["'](\/[A-Za-z0-9._~\-/]*)["']/g)) {
        heuristicRoutes.add(match[1]);
      }
      for (const match of body.matchAll(/(?:to|href)\s*:\s*["'](\/[A-Za-z0-9._~\-/]{2,})["']/g)) {
        heuristicRoutes.add(match[1]);
      }
    }

    // On SPA hosts with catch-all fallback routing, a random nonexistent path
    // returns HTTP 200. Only probe heuristic guesses when the origin distinguishes
    // missing routes from real ones; authoritative build manifests stay eligible.
    let isCatchAllHost = false;
    if (heuristicRoutes.size > 0) {
      const probePath = `/__reigel_route_probe_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      isCatchAllHost = await this.urlResponds(new URL(probePath, origin).toString());
    }

    const candidates = new Set<string>([
      ...manifestRoutes,
      ...(isCatchAllHost ? [] : heuristicRoutes),
    ]);

    const verified: DiscoveredUrl[] = [];
    for (const route of [...candidates].slice(0, Number(process.env.MAX_BUNDLE_ROUTES || 50))) {
      if (/\.(js|css|map|png|jpe?g|svg|webp|ico|woff2?|json)$/i.test(route)) continue;
      const absolute = new URL(route, origin).toString();
      const normalized = normalizeUrl(absolute);
      if (!normalized || crawlExclusionReason(normalized)) continue;
      if (robots && this.isAllowed(robots, normalized)?.allowed === false) continue;
      if (manifestRoutes.has(route) || (await this.urlResponds(absolute))) {
        verified.push({ url: absolute, normalizedUrl: normalized, source: 'bundle', foundIn: 'javascript bundle' });
      }
    }
    return verified;
  }

  private async fetchText(url: string): Promise<string | undefined> {
    try {
      const response = await publicAxios.get(url, {
        headers: this.httpHeaders,
        timeout: 15000,
        signal: deadlineSignal(15000),
        validateStatus: () => true,
        responseType: 'text',
        transitional: { silentJSONParsing: false, forcedJSONParsing: false, clarifyTimeoutError: true },
        maxContentLength: Number(process.env.MAX_BUNDLE_BYTES || 8 * 1024 * 1024),
      });
      return response.status === 200 && typeof response.data === 'string' ? response.data : undefined;
    } catch {
      return undefined;
    }
  }

  /** A HEAD, falling back to a GET for hosts that refuse HEAD. */
  private async urlResponds(url: string): Promise<boolean> {
    for (const method of ['head', 'get'] as const) {
      try {
        const response = await publicAxios.request({
          url,
          method,
          headers: this.httpHeaders,
          timeout: 10000,
          signal: deadlineSignal(10000),
          validateStatus: () => true,
          maxRedirects: 3,
          responseType: 'text',
        });
        if (response.status >= 200 && response.status < 300) return true;
        if (response.status === 405 || response.status === 501) continue;
        return false;
      } catch {
        continue;
      }
    }
    return false;
  }
}
