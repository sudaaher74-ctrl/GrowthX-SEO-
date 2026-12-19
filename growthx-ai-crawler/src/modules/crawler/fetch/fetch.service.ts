import { blockedHostname, handleBrowserPublicRoute, publicOnly } from '../../security/ssrf';
import { Injectable, Logger } from '@nestjs/common';
import axios from 'axios';
import { BrowserPoolService, DEFAULT_CHROME_UA } from './browser-pool.service';
import { FetchError, FetchFailureCode, classifyTransportError } from './fetch-error';
import { EscalationReason, shouldEscalateToRender, spaFingerprints } from './render-escalation';
import { registrableDomain, sameRegistrableDomain } from '../url/registrable-domain';
import { deadlineSignal } from './http-deadline';
import { isHtmlResponse } from '../crawlable';
import { renderedContentReady } from './render-readiness';
import {
  CrawlFailureCategory,
  CrawlRenderingMode,
  UrlCrawlDiagnostic,
  classifyTransportFailureCategory,
  detectChallengeOrAccessBlock,
  failureCategoryLabel,
  isTemporaryFailureCategory,
} from '../crawl-diagnostics';

/** One hop of a redirect chain, recorded rather than collapsed. */
export interface RedirectHop {
  url: string;
  status: number;
  location?: string;
}

export interface FetchAttemptRecord {
  attemptNumber: number;
  startTime: string;
  endTime: string;
  errorType?: FetchFailureCode;
  status?: number;
  redirectChain: RedirectHop[];
  ttfbMs?: number;
  totalTimeMs: number;
  userAgent: string;
}

export interface FetchOptions {
  userAgent?: string;
  timeoutMs?: number;
  /** Render even when the static body looks complete. */
  forceRender?: boolean;
  /** False when the crawl's render budget is spent. */
  renderAllowed?: boolean;
  maxRedirects?: number;
  /** Max retries for transient fetch errors (default 3 in production). */
  maxRetries?: number;
  /** Exponential backoff schedule in ms (default [2000, 5000, 10000]). */
  retryBackoffMs?: number[];
  /** Upper cap on per-attempt Retry-After sleep in ms. */
  maxRetryAfterMs?: number;
  /** Optional metadata carried into per-URL crawl diagnostics. */
  discoverySource?: string;
  crawlRunId?: string;
  robotsDecision?: { allowed: boolean | null; evidence: string | null };
  /** Conditional HTTP validators from the prior crawl to enable 304 delta skips. */
  conditional?: {
    etag?: string | null;
    lastModified?: string | null;
  };
}

export interface StageDomSnapshot {
  capturedAtMs: number;
  title?: string;
  titlesCount: number;
  metaDescription?: string;
  metaDescriptionsCount: number;
  canonicalUrls: string[];
  robotsMeta?: string;
  h1: string[];
  loadingH1s: string[];
  wordCount: number;
  linkCount: number;
  imageCount: number;
  jsonLdCount: number;
  hasProductOfferSchema: boolean;
}

export interface VisiblePageObservation {
  visibleWordCount: number;
  visibleH1: string[];
  visiblePrices: string[];
  availabilitySignals: string[];
  ctaButtons: string[];
  navigationLabels: string[];
}

export interface FailedResourceRecord {
  url: string;
  resourceType: string;
  status?: number;
  errorText?: string;
}

export type JsDependencyClass = 'NONE' | 'ADDITIONAL_CONTENT' | 'CORE_CONTENT_DEPENDENT' | 'RENDER_FAILED';

export interface FetchOutcome {
  url: string;
  finalUrl: string;
  /** The status the ORIGIN answered with. Never a number we invented. */
  statusCode?: number;
  statusChain: RedirectHop[];
  headers: Record<string, string>;
  contentType?: string;
  contentLength?: number;
  /** Wire transfer bytes (compressed/HTTP Content-Length when reported). */
  transferBytes?: number;
  /** Decoded UTF-8 HTML document bytes. */
  decodedHtmlBytes?: number;
  /** Parsed Retry-After delay in milliseconds when origin returns 429/503 with Retry-After. */
  retryAfterMs?: number;
  /** Origin ETag / Last-Modified validators for subsequent incremental re-crawls. */
  etag?: string | null;
  lastModified?: string | null;
  /** True when the origin answered HTTP 304 Not Modified to conditional validators. */
  notModified?: boolean;
  /** True when static analysis detected this page requires Chromium rendering. */
  needsRender?: boolean;
  rawHtml: string;
  renderedHtml?: string;
  /** The HTML the SEO signals must be read from: rendered when we have it. */
  html: string;
  jsRequired: boolean;
  /** Distinguishes static pages, JS-enhanced pages, core-JS-dependent pages, and render failures. */
  jsDependencyClass?: JsDependencyClass;
  escalationReasons: EscalationReason[];
  /** Multi-stage browser observations: (B) early DOM, (C) settled DOM, (D) visible content. */
  earlyDom?: StageDomSnapshot;
  settledDom?: StageDomSnapshot;
  visibleContent?: VisiblePageObservation;
  failedResources?: FailedResourceRecord[];
  /** Raw-versus-rendered measurements, kept as verifiable evidence. */
  renderDiff?: {
    rawWordCount: number;
    renderedWordCount: number;
    rawLinkCount: number;
    renderedLinkCount: number;
    rawTitle?: string;
    renderedTitle?: string;
    rawTitleCount?: number;
    renderedTitleCount?: number;
    rawDescCount?: number;
    renderedDescCount?: number;
    rawJsonLdCount?: number;
    renderedJsonLdCount?: number;
    offerAppearedAfterJs?: boolean;
    loadingH1sFiltered?: string[];
    failedResourcesCount?: number;
    fingerprints: string[];
  };
  blockedSuspected: boolean;
  blockedEvidence?: string;
  ttfbMs?: number;
  totalMs: number;
  /** Strict failure taxonomy when no origin response or challenge occurred. */
  failureCode?: FetchFailureCode;
  /** Exact crawl failure category for UI diagnostics and retry eligibility. */
  failureCategory?: CrawlFailureCategory;
  /** Rendering mode that produced the final extracted content ('http' | 'browser' | 'none'). */
  renderingMode?: CrawlRenderingMode;
  /** True only when usable readable content was extracted for this URL. */
  readableContentExtracted?: boolean;
  /** Concise human-readable reason content was rejected or unavailable. */
  contentRejectedReason?: string | null;
  /** Number of retries executed after the initial attempt. */
  retryCount?: number;
  /** Reasons recorded for each retry attempt. */
  retryReasons?: string[];
  /** Complete per-URL diagnostic record. */
  diagnostic?: UrlCrawlDiagnostic;
  /** Per-attempt telemetry (attempt number, start/end, errorType, status, TTFB, total, UA). */
  attemptRecords?: FetchAttemptRecord[];
  /** Set only when no origin response was obtained at all. */
  error?: FetchError;
  tier: 'static' | 'rendered' | 'failed';
  /** True when the render tier was wanted but the browser was unavailable. */
  renderUnavailable?: boolean;
}

/** Parses numeric seconds OR HTTP-date `Retry-After` header into bounded milliseconds. */
export function parseRetryAfterMs(headerValue?: string | null): number | undefined {
  if (!headerValue) return undefined;
  const trimmed = headerValue.trim();
  if (!trimmed) return undefined;
  if (/^\d+$/.test(trimmed)) {
    const secs = Number(trimmed);
    return Number.isFinite(secs) && secs >= 0 ? Math.min(secs * 1000, 120_000) : undefined;
  }
  const parsedDate = Date.parse(trimmed);
  if (!Number.isNaN(parsedDate)) {
    const delta = parsedDate - Date.now();
    return delta > 0 ? Math.min(delta, 120_000) : 0;
  }
  return undefined;
}

/** Transparent Reigel crawler identity (Chrome-compatible for WAFs, never impersonates verified Googlebot). */
export const REIGEL_CRAWLER_UA =
  process.env.CRAWLER_USER_AGENT ||
  `${DEFAULT_CHROME_UA} ReigelBot/1.0 (+https://reigel.in/bot)`;

/** Statuses a WAF hands a non-browser client that a browser would not see. */
const CHALLENGE_STATUSES = new Set([401, 403, 405, 406, 409, 418, 429, 503]);

/**
 * Header set a real Chrome sends. Many WAFs key on the absence of these rather
 * than on the User-Agent string alone, which is why sending only a UA is not
 * enough to stop being 403'd.
 *
 * Sent through axios rather than the runtime's `fetch` because undici treats
 * `Sec-Fetch-Mode` as a forbidden header and rewrites it to `cors` whatever the
 * caller asked for. A document request announcing `cors` is exactly the
 * mismatch a strict WAF looks for, so the one header we cannot set is the one
 * most worth setting.
 */
function browserHeaders(
  userAgent: string,
  conditional?: { etag?: string | null; lastModified?: string | null },
): Record<string, string> {
  const headers: Record<string, string> = {
    'User-Agent': userAgent,
    Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
    'Accept-Language': 'en-US,en;q=0.9',
    'Accept-Encoding': 'gzip, deflate, br',
    'Upgrade-Insecure-Requests': '1',
    'Sec-Fetch-Dest': 'document',
    'Sec-Fetch-Mode': 'navigate',
    'Sec-Fetch-Site': 'none',
    'Sec-Fetch-User': '?1',
  };
  const hasValidators = Boolean(conditional?.etag || conditional?.lastModified);
  if (hasValidators) {
    if (conditional?.etag) headers['If-None-Match'] = conditional.etag;
    if (conditional?.lastModified) headers['If-Modified-Since'] = conditional.lastModified;
  } else {
    headers['Cache-Control'] = 'no-cache';
    headers.Pragma = 'no-cache';
  }
  return headers;
}

function countWords(text: string): number {
  return (text || '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean).length;
}

/**
 * Fetches a URL through two tiers, cheapest first.
 *
 * The contract that matters: `statusCode` is only ever a number an origin
 * actually sent. Anything that goes wrong on our side — DNS, TLS, a timeout,
 * our own proxy — arrives as a typed `FetchError` with a `kind`, and
 * `statusCode` stays undefined. The previous fetcher wrote 403 for a
 * malformed-URL exception and 500 for a transport failure, which is how a site
 * that answers 200 to every user agent came to be recorded as refusing us, and
 * how four content issues came to be raised against a body we never received.
 */
@Injectable()
export class FetchService {
  private readonly logger = new Logger(FetchService.name);

  /** Canonical host per registrable domain, learned from the first good fetch. */
  private readonly canonicalHosts = new Map<string, string>();

  constructor(private readonly browserPool: BrowserPoolService) {}

  get defaultUserAgent(): string {
    return process.env.CRAWLER_USER_AGENT || REIGEL_CRAWLER_UA || DEFAULT_CHROME_UA;
  }

  /** The host spelling this site actually serves, once we have seen one work. */
  canonicalHostFor(url: string): string | undefined {
    return this.canonicalHosts.get(registrableDomain(url));
  }

  async fetch(targetUrl: string, options: FetchOptions = {}): Promise<FetchOutcome> {
    const startedAt = Date.now();
    const userAgent = options.userAgent || this.defaultUserAgent;
    const timeoutMs = options.timeoutMs ?? Number(process.env.FETCH_TIMEOUT_MS || 25000);
    const maxRetries =
      options.maxRetries ?? (process.env.NODE_ENV === 'test' ? 1 : 3);
    const backoffSchedule =
      options.retryBackoffMs ?? (process.env.NODE_ENV === 'test' ? [10, 20, 40] : [2000, 5000, 10000]);
    const maxRetryAfterMs =
      options.maxRetryAfterMs ?? (process.env.NODE_ENV === 'test' ? 2_500 : 15_000);
    const attemptRecords: FetchAttemptRecord[] = [];
    const retryReasons: string[] = [];

    const buildDiagnostic = (params: {
      finalUrl: string;
      httpStatus: number | null;
      redirectChain: RedirectHop[];
      contentType: string | null;
      renderingMode: CrawlRenderingMode;
      errorType: CrawlFailureCategory | null;
      readableContentExtracted: boolean;
      contentRejectedReason: string | null;
      technicalDetail: string | null;
    }): UrlCrawlDiagnostic => ({
      requestedUrl: targetUrl,
      finalUrl: params.finalUrl,
      discoverySource: options.discoverySource || 'seed',
      timestamp: new Date().toISOString(),
      crawlRunId: options.crawlRunId ?? null,
      httpStatus: params.httpStatus,
      redirectChain: params.redirectChain,
      contentType: params.contentType,
      userAgent,
      renderingMode: params.renderingMode,
      robotsDecision: options.robotsDecision ?? { allowed: null, evidence: null },
      errorType: params.errorType,
      retryCount: Math.max(0, attemptRecords.length - 1),
      retryReasons: [...retryReasons],
      readableContentExtracted: params.readableContentExtracted,
      contentRejectedReason: params.contentRejectedReason,
      technicalDetail: params.technicalDetail,
      isTemporaryFailure: isTemporaryFailureCategory(params.errorType),
    });

    const guard = this.ssrfGuard(targetUrl);
    if (guard) {
      const failureCategory = classifyTransportFailureCategory(guard.kind, guard.failureCode, undefined);
      const diagnostic = buildDiagnostic({
        finalUrl: targetUrl,
        httpStatus: null,
        redirectChain: [],
        contentType: null,
        renderingMode: 'none',
        errorType: failureCategory,
        readableContentExtracted: false,
        contentRejectedReason: guard.label,
        technicalDetail: guard.message,
      });
      const res = this.failed(targetUrl, guard, startedAt);
      return {
        ...res,
        failureCode: guard.failureCode,
        failureCategory,
        renderingMode: 'none',
        readableContentExtracted: false,
        contentRejectedReason: guard.label,
        retryCount: 0,
        retryReasons: [],
        diagnostic,
        attemptRecords,
      };
    }

    // Tier 1 — static with bounded exponential backoff retries on temporary errors
    // (transport timeouts/resets/DNS, HTTP 429 rate limits honoring Retry-After, and HTTP 503).
    // Persistent access denials (HTTP 401/403, Cloudflare/bot challenges) stop immediately.
    let statik!: StaticResponse;
    let lastErr: FetchError | undefined;
    let pendingDelayMs = 0;
    for (let attempt = 1; attempt <= 1 + maxRetries; attempt++) {
      if (attempt > 1) {
        const delayMs =
          pendingDelayMs > 0
            ? pendingDelayMs
            : (backoffSchedule[Math.min(attempt - 2, backoffSchedule.length - 1)] ?? 2000);
        pendingDelayMs = 0;
        await new Promise((r) => setTimeout(r, delayMs));
      }
      const attemptStart = Date.now();
      try {
        statik = await this.fetchStatic(
          targetUrl,
          browserHeaders(userAgent, options.conditional),
          timeoutMs,
          options.maxRedirects ?? 5,
        );
        const attemptEnd = Date.now();
        attemptRecords.push({
          attemptNumber: attempt,
          startTime: new Date(attemptStart).toISOString(),
          endTime: new Date(attemptEnd).toISOString(),
          status: statik.status,
          redirectChain: statik.hops,
          ttfbMs: statik.ttfbMs,
          totalTimeMs: attemptEnd - attemptStart,
          userAgent,
          ...(statik.status >= 500
            ? { errorType: 'HTTP_5XX' as const }
            : statik.status === 401 || statik.status === 403 || statik.status === 429
              ? { errorType: 'BLOCKED_CHALLENGE' as const }
              : statik.status >= 400
                ? { errorType: 'HTTP_4XX' as const }
                : {}),
        });
        lastErr = undefined;

        // Retry temporary rate-limiting (429) and transient service unavailability (503)
        // while honoring Retry-After. Never retry persistent 403 / bot challenges.
        const isTemporaryHttpStatus = statik.status === 429 || statik.status === 503;
        const earlyChallenge = isTemporaryHttpStatus
          ? detectChallengeOrAccessBlock({ statusCode: statik.status, headers: statik.headers, body: statik.body })
          : null;
        const isPersistentChallenge =
          earlyChallenge?.category === 'CLOUDFLARE_CHALLENGE' || earlyChallenge?.category === 'BOT_CHALLENGE';

        if (isTemporaryHttpStatus && !isPersistentChallenge && attempt <= maxRetries) {
          const parsedRetryAfter = parseRetryAfterMs(statik.headers['retry-after']);
          const backoffMs = backoffSchedule[Math.min(attempt - 1, backoffSchedule.length - 1)] ?? 2000;
          pendingDelayMs =
            parsedRetryAfter !== undefined ? Math.min(parsedRetryAfter, maxRetryAfterMs) : backoffMs;
          retryReasons.push(
            statik.headers['retry-after']
              ? `HTTP ${statik.status} (Retry-After: ${statik.headers['retry-after']})`
              : `HTTP ${statik.status} temporary pushback`,
          );
          continue;
        }
        break;
      } catch (err) {
        const attemptEnd = Date.now();
        const fe = err instanceof FetchError ? err : classifyTransportError(err);
        lastErr = fe;
        attemptRecords.push({
          attemptNumber: attempt,
          startTime: new Date(attemptStart).toISOString(),
          endTime: new Date(attemptEnd).toISOString(),
          errorType: fe.failureCode ?? 'CONNECTION_RESET',
          redirectChain: [],
          totalTimeMs: attemptEnd - attemptStart,
          userAgent,
        });
        // Do not retry non-transient errors (TLS, SSRF, redirect loops) or exhausted retries
        const retryable = ['timeout', 'proxy', 'unknown', 'dns'].includes(fe.kind);
        if (!retryable || attempt > maxRetries) {
          const failureCategory = classifyTransportFailureCategory(fe.kind, fe.failureCode, fe.upstreamStatus);
          const diagnostic = buildDiagnostic({
            finalUrl: targetUrl,
            httpStatus: null,
            redirectChain: [],
            contentType: null,
            renderingMode: 'none',
            errorType: failureCategory,
            readableContentExtracted: false,
            contentRejectedReason: fe.label,
            technicalDetail: fe.message,
          });
          const res = this.failed(targetUrl, fe, startedAt);
          return {
            ...res,
            failureCode: fe.failureCode,
            failureCategory,
            renderingMode: 'none',
            readableContentExtracted: false,
            contentRejectedReason: fe.label,
            retryCount: Math.max(0, attemptRecords.length - 1),
            retryReasons,
            diagnostic,
            attemptRecords,
          };
        }
        retryReasons.push(`${fe.kind}: ${fe.label}`);
      }
    }
    if (lastErr) {
      const failureCategory = classifyTransportFailureCategory(lastErr.kind, lastErr.failureCode, lastErr.upstreamStatus);
      const diagnostic = buildDiagnostic({
        finalUrl: targetUrl,
        httpStatus: null,
        redirectChain: [],
        contentType: null,
        renderingMode: 'none',
        errorType: failureCategory,
        readableContentExtracted: false,
        contentRejectedReason: lastErr.label,
        technicalDetail: lastErr.message,
      });
      const res = this.failed(targetUrl, lastErr, startedAt);
      return {
        ...res,
        failureCode: lastErr.failureCode,
        failureCategory,
        renderingMode: 'none',
        readableContentExtracted: false,
        contentRejectedReason: lastErr.label,
        retryCount: Math.max(0, attemptRecords.length - 1),
        retryReasons,
        diagnostic,
        attemptRecords,
      };
    }

    // Incremental delta hit: origin confirmed page is unchanged since prior crawl.
    // Skip body parsing and Playwright rendering entirely.
    if (statik.status === 304 && (options.conditional?.etag || options.conditional?.lastModified)) {
      const diagnostic = buildDiagnostic({
        finalUrl: statik.finalUrl,
        httpStatus: 304,
        redirectChain: statik.hops,
        contentType: statik.headers['content-type'] || 'text/html',
        renderingMode: 'http',
        errorType: null,
        readableContentExtracted: true,
        contentRejectedReason: null,
        technicalDetail: 'HTTP 304 Not Modified (unchanged since prior crawl)',
      });
      return {
        url: targetUrl,
        finalUrl: statik.finalUrl,
        statusCode: 304,
        statusChain: statik.hops,
        headers: statik.headers,
        contentType: statik.headers['content-type'] || 'text/html',
        contentLength: 0,
        etag: statik.headers['etag'] || options.conditional.etag || null,
        lastModified: statik.headers['last-modified'] || options.conditional.lastModified || null,
        notModified: true,
        needsRender: false,
        rawHtml: '',
        html: '',
        jsRequired: false,
        escalationReasons: [],
        blockedSuspected: false,
        ttfbMs: statik.ttfbMs,
        totalMs: Date.now() - startedAt,
        renderingMode: 'http',
        readableContentExtracted: true,
        contentRejectedReason: null,
        retryCount: Math.max(0, attemptRecords.length - 1),
        retryReasons,
        diagnostic,
        attemptRecords,
        tier: 'static',
      };
    }

    let blockedSuspected = false;
    let blockedEvidence: string | undefined;
    let failureCategory: CrawlFailureCategory | undefined;
    let contentRejectedReason: string | null = null;
    let technicalDetail: string | null = null;

    const challenge = detectChallengeOrAccessBlock({
      statusCode: statik.status,
      headers: statik.headers,
      body: statik.body,
    });

    if (challenge.isChallengeOrBlock || CHALLENGE_STATUSES.has(statik.status)) {
      if (challenge.isChallengeOrBlock && challenge.category) {
        blockedSuspected = true;
        failureCategory = challenge.category;
        contentRejectedReason = challenge.reason || failureCategoryLabel(challenge.category);
        technicalDetail = challenge.technicalDetail;
      } else if (statik.status >= 500) {
        failureCategory = 'HTTP_5XX';
        contentRejectedReason = `Origin returned HTTP ${statik.status}`;
        technicalDetail = `HTTP ${statik.status} from ${statik.finalUrl}`;
      } else if (statik.status === 405 || statik.status === 406 || statik.status === 409 || statik.status === 418) {
        blockedSuspected = true;
        failureCategory = 'HTTP_403_FORBIDDEN';
        contentRejectedReason = `Origin refused request (HTTP ${statik.status})`;
        technicalDetail = `HTTP ${statik.status} from ${statik.finalUrl}`;
      }

      if (blockedSuspected) {
        blockedEvidence =
          `HTTP ${statik.status} from ${statik.finalUrl} (${contentRejectedReason}). ` +
          `server=${statik.headers['server'] || 'unknown'}` +
          (statik.headers['cf-mitigated'] ? `, cf-mitigated=${statik.headers['cf-mitigated']}` : '') +
          (statik.headers['retry-after'] ? `, retry-after=${statik.headers['retry-after']}` : '');
        this.logger.warn(`[${targetUrl}] ${blockedEvidence}`);
      }
    } else if (statik.status >= 500) {
      failureCategory = 'HTTP_5XX';
      contentRejectedReason = `Origin server error (HTTP ${statik.status})`;
      technicalDetail = `HTTP ${statik.status} from ${statik.finalUrl}`;
    } else if (statik.status >= 400) {
      failureCategory = 'HTTP_4XX';
      contentRejectedReason = `Origin returned HTTP ${statik.status}`;
      technicalDetail = `HTTP ${statik.status} from ${statik.finalUrl}`;
    }

    if (
      this.canonicalHosts.get(registrableDomain(targetUrl)) === undefined &&
      statik.status >= 200 &&
      statik.status < 400 &&
      !blockedSuspected
    ) {
      try {
        this.canonicalHosts.set(registrableDomain(targetUrl), new URL(statik.finalUrl).host);
      } catch {
        /* a final URL we cannot parse teaches us nothing about the host */
      }
    }

    const htmlResponse = isHtmlResponse(statik.headers['content-type']);
    if (!failureCategory && statik.status >= 200 && statik.status < 300 && !htmlResponse) {
      failureCategory = 'NON_HTML';
      contentRejectedReason = `Non-HTML response (${statik.headers['content-type'] || 'unknown content type'})`;
      technicalDetail = `content-type=${statik.headers['content-type'] || 'unknown'}`;
    }

    const verdict =
      htmlResponse && !blockedSuspected && statik.status >= 200 && statik.status < 300
        ? shouldEscalateToRender(statik.body, { force: options.forceRender })
        : { reasons: [] as EscalationReason[], escalate: false, rawBodyTextLength: 0, rawAnchorCount: 0, rawTitle: undefined };
    const renderAllowed = options.renderAllowed !== false;

    const decodedHtmlBytes = Buffer.byteLength(statik.body || '', 'utf8');
    const reportedContentLength = Number(statik.headers['content-length']);
    const transferBytes =
      Number.isFinite(reportedContentLength) && reportedContentLength > 0
        ? reportedContentLength
        : decodedHtmlBytes;
    const retryAfterMs = parseRetryAfterMs(statik.headers['retry-after']);

    const staticReadable =
      statik.status >= 200 &&
      statik.status < 300 &&
      htmlResponse &&
      !blockedSuspected &&
      (verdict.rawBodyTextLength > 0 || verdict.rawAnchorCount > 0 || Boolean(verdict.rawTitle));

    const base: FetchOutcome = {
      url: targetUrl,
      finalUrl: statik.finalUrl,
      statusCode: statik.status,
      statusChain: statik.hops,
      headers: statik.headers,
      contentType: statik.headers['content-type'],
      contentLength: decodedHtmlBytes,
      transferBytes,
      decodedHtmlBytes,
      retryAfterMs,
      etag: statik.headers['etag'] ?? null,
      lastModified: statik.headers['last-modified'] ?? null,
      notModified: false,
      rawHtml: statik.body,
      html: statik.body,
      jsRequired: false,
      jsDependencyClass: 'NONE',
      escalationReasons: verdict.reasons,
      blockedSuspected,
      blockedEvidence,
      failureCategory,
      renderingMode: blockedSuspected || statik.status >= 400 ? 'none' : 'http',
      readableContentExtracted: staticReadable,
      contentRejectedReason,
      retryCount: Math.max(0, attemptRecords.length - 1),
      retryReasons,
      attemptRecords,
      ttfbMs: statik.ttfbMs,
      totalMs: Date.now() - startedAt,
      tier: 'static',
    };

    // Browser rendering runs ONLY for HTTP 2xx HTML responses whose initial HTML
    // is sparse or JS-dependent. Never launch a headless browser on 401/403/429
    // refusals or bot/Cloudflare challenge pages, and never attempt to solve
    // or bypass anti-bot gates.
    const worthRendering = statik.status >= 200 && statik.status < 300 && htmlResponse && !blockedSuspected;
    const wantsRender = worthRendering && verdict.escalate;
    if (!wantsRender || !renderAllowed) {
      if (wantsRender && !renderAllowed) {
        this.logger.debug(`[${targetUrl}] needs rendering but the crawl's render budget is spent.`);
        const cat: CrawlFailureCategory = staticReadable ? 'EMPTY_CONTENT' : 'EMPTY_CONTENT';
        const reason = 'JavaScript rendering needed but render budget was exhausted';
        return {
          ...base,
          needsRender: true,
          renderUnavailable: true,
          jsDependencyClass: 'RENDER_FAILED',
          failureCategory: staticReadable ? undefined : cat,
          readableContentExtracted: staticReadable,
          contentRejectedReason: staticReadable ? null : reason,
          diagnostic: buildDiagnostic({
            finalUrl: base.finalUrl,
            httpStatus: statik.status,
            redirectChain: statik.hops,
            contentType: statik.headers['content-type'] ?? null,
            renderingMode: staticReadable ? 'http' : 'none',
            errorType: staticReadable ? null : cat,
            readableContentExtracted: staticReadable,
            contentRejectedReason: staticReadable ? null : reason,
            technicalDetail: `Escalation reasons: ${verdict.reasons.join(', ')}`,
          }),
        };
      }
      const emptyStatic = statik.status >= 200 && statik.status < 300 && htmlResponse && !blockedSuspected && !staticReadable;
      const finalCategory = failureCategory ?? (emptyStatic ? 'EMPTY_CONTENT' : undefined);
      const finalRejectedReason =
        contentRejectedReason ?? (emptyStatic ? 'HTTP 200 response contained no readable text, title, or links' : null);
      return {
        ...base,
        needsRender: false,
        failureCategory: finalCategory,
        contentRejectedReason: finalRejectedReason,
        diagnostic: buildDiagnostic({
          finalUrl: base.finalUrl,
          httpStatus: statik.status,
          redirectChain: statik.hops,
          contentType: statik.headers['content-type'] ?? null,
          renderingMode: base.renderingMode ?? 'http',
          errorType: finalCategory ?? null,
          readableContentExtracted: staticReadable,
          contentRejectedReason: finalRejectedReason,
          technicalDetail: technicalDetail ?? blockedEvidence ?? null,
        }),
      };
    }

    // Tier 2 — rendered (only reached for HTTP 2xx HTML responses needing JS execution).
    const rendered = await this.fetchRendered(targetUrl, userAgent, timeoutMs, {
      hasSpaFingerprint: verdict.reasons.includes('SPA_FINGERPRINT'),
      rawBodyTextLength: verdict.rawBodyTextLength,
      rawAnchorCount: verdict.rawAnchorCount,
    });
    if (!rendered) {
      const reason = 'Browser rendering did not produce settled content';
      return {
        ...base,
        renderUnavailable: true,
        jsDependencyClass: 'RENDER_FAILED',
        failureCategory: staticReadable ? undefined : 'EMPTY_CONTENT',
        renderingMode: staticReadable ? 'http' : 'none',
        readableContentExtracted: staticReadable,
        contentRejectedReason: staticReadable ? null : reason,
        diagnostic: buildDiagnostic({
          finalUrl: base.finalUrl,
          httpStatus: statik.status,
          redirectChain: statik.hops,
          contentType: statik.headers['content-type'] ?? null,
          renderingMode: staticReadable ? 'http' : 'none',
          errorType: staticReadable ? null : 'EMPTY_CONTENT',
          readableContentExtracted: staticReadable,
          contentRejectedReason: staticReadable ? null : reason,
          technicalDetail: `Escalation reasons: ${verdict.reasons.join(', ')}`,
        }),
        totalMs: Date.now() - startedAt,
      };
    }

    const rawWordCount = countWords(stripTags(statik.body));
    const renderedWordCount = countWords(rendered.text);
    const rawLinkCount = verdict.rawAnchorCount;
    const rawTitleCount = (statik.body.match(/<title\b[^>]*>[\s\S]*?<\/title>/gi) || []).length;
    const rawDescCount = (statik.body.match(/<meta\b[^>]*name\s*=\s*["']description["'][^>]*>/gi) || []).length;
    const rawJsonLdBlocks = statik.body.match(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>[\s\S]*?<\/script>/gi) || [];
    const rawHasOffer = rawJsonLdBlocks.some((b) => /"offers"\s*:|"@type"\s*:\s*"(?:Offer|AggregateOffer)"/i.test(b));
    const renderedHasOffer = Boolean(rendered.settledDom?.hasProductOfferSchema);

    const originStatus = rendered.status ?? statik.status;
    const renderedChallenge = detectChallengeOrAccessBlock({
      statusCode: originStatus,
      headers: statik.headers,
      body: rendered.html,
      title: rendered.title,
      failedResources: rendered.failedResources,
    });
    const renderedBlocked = renderedChallenge.isChallengeOrBlock || CHALLENGE_STATUSES.has(originStatus);

    // Meaningful JS dependency classification (never set on challenge/blocked pages)
    const wordDelta = renderedWordCount - rawWordCount;
    const linkDelta = rendered.linkCount - rawLinkCount;
    const titleChanged = Boolean(rendered.title && rendered.title.trim() !== (verdict.rawTitle || '').trim());
    const offerAppearedAfterJs = !rawHasOffer && renderedHasOffer;
    const coreMissingInRaw = rawWordCount < 40 || rawLinkCount < 3 || !verdict.rawTitle?.trim();
    const meaningfulJsAddition =
      wordDelta >= 25 ||
      (rawWordCount > 0 && wordDelta / rawWordCount >= 0.2 && wordDelta >= 15) ||
      linkDelta >= 3 ||
      titleChanged ||
      offerAppearedAfterJs;

    const jsDependencyClass: JsDependencyClass = renderedBlocked
      ? 'NONE'
      : coreMissingInRaw && (renderedWordCount >= 25 || rendered.linkCount >= 3 || Boolean(rendered.title))
        ? 'CORE_CONTENT_DEPENDENT'
        : meaningfulJsAddition
          ? 'ADDITIONAL_CONTENT'
          : 'NONE';

    const renderedReadable =
      !renderedBlocked &&
      originStatus >= 200 &&
      originStatus < 300 &&
      (renderedWordCount > 0 || rendered.linkCount > 0 || Boolean(rendered.title?.trim()));

    const renderedFailureCategory: CrawlFailureCategory | undefined = renderedBlocked
      ? renderedChallenge.category || 'BOT_CHALLENGE'
      : !renderedReadable
        ? 'EMPTY_CONTENT'
        : undefined;
    const renderedRejectReason = renderedBlocked
      ? renderedChallenge.reason || failureCategoryLabel(renderedFailureCategory!)
      : !renderedReadable
        ? 'Rendered DOM contained no readable text, title, or links'
        : null;

    // Choose winning rendering mode honestly: if browser rendering produced
    // meaningful additional or core content, record 'browser'; otherwise 'http'.
    const winningMode: CrawlRenderingMode = renderedBlocked
      ? 'none'
      : renderedReadable && (jsDependencyClass !== 'NONE' || !staticReadable)
        ? 'browser'
        : staticReadable
          ? 'http'
          : 'none';

    return {
      ...base,
      finalUrl: rendered.finalUrl || statik.finalUrl,
      statusCode: originStatus,
      renderedHtml: rendered.html,
      html: rendered.html,
      contentLength: Buffer.byteLength(rendered.html, 'utf8'),
      decodedHtmlBytes,
      transferBytes,
      jsRequired: !renderedBlocked && (jsDependencyClass === 'CORE_CONTENT_DEPENDENT' || jsDependencyClass === 'ADDITIONAL_CONTENT'),
      jsDependencyClass,
      earlyDom: rendered.earlyDom,
      settledDom: rendered.settledDom,
      visibleContent: rendered.visibleContent,
      failedResources: rendered.failedResources,
      blockedSuspected: renderedBlocked,
      blockedEvidence: renderedBlocked ? (renderedChallenge.technicalDetail || blockedEvidence) : undefined,
      failureCategory: renderedFailureCategory,
      renderingMode: winningMode,
      readableContentExtracted: renderedReadable,
      contentRejectedReason: renderedRejectReason,
      diagnostic: buildDiagnostic({
        finalUrl: rendered.finalUrl || statik.finalUrl,
        httpStatus: originStatus,
        redirectChain: statik.hops,
        contentType: statik.headers['content-type'] ?? null,
        renderingMode: winningMode,
        errorType: renderedFailureCategory ?? null,
        readableContentExtracted: renderedReadable,
        contentRejectedReason: renderedRejectReason,
        technicalDetail: renderedChallenge.technicalDetail ?? (renderedReadable ? `Raw ${rawWordCount}w -> Rendered ${renderedWordCount}w` : null),
      }),
      renderDiff: {
        rawWordCount,
        renderedWordCount,
        rawLinkCount,
        renderedLinkCount: rendered.linkCount,
        rawTitle: verdict.rawTitle,
        renderedTitle: rendered.title,
        rawTitleCount,
        renderedTitleCount: rendered.settledDom?.titlesCount,
        rawDescCount,
        renderedDescCount: rendered.settledDom?.metaDescriptionsCount,
        rawJsonLdCount: rawJsonLdBlocks.length,
        renderedJsonLdCount: rendered.settledDom?.jsonLdCount,
        offerAppearedAfterJs,
        loadingH1sFiltered: rendered.settledDom?.loadingH1s ?? [],
        failedResourcesCount: rendered.failedResources?.length ?? 0,
        fingerprints: spaFingerprints(statik.body),
      },
      totalMs: Date.now() - startedAt,
      tier: 'rendered',
    };
  }


  /**
   * Recognises a gateway error our own network produced, so it is never written
   * down as the site's status.
   *
   * 407 is unambiguous — only a proxy sends it. The 502/504 arm is a heuristic
   * and is deliberately narrow: it fires only when a proxy is configured for
   * this process AND the response carries none of the headers an origin
   * gateway would attach. An nginx or Cloudflare 502 identifies itself in
   * `server`; a proxy failing to reach a host that does not resolve typically
   * does not. A miss here costs us a page recorded as `proxy` rather than
   * `http`, which is the safer direction: the previous fetcher had no way to
   * express the distinction at all and recorded every one of these against the
   * customer's site.
   */
  private proxyInjectedError(status: number, headers: Record<string, string>): FetchError | undefined {
    if (status === 407) {
      return new FetchError('proxy', 'Our forward proxy refused the request (HTTP 407).', undefined, 502);
    }
    const proxyConfigured = Boolean(process.env.HTTPS_PROXY || process.env.https_proxy || process.env.HTTP_PROXY || process.env.http_proxy);
    if (!proxyConfigured) return undefined;
    if (status !== 502 && status !== 504) return undefined;
    if (headers['server'] || headers['x-served-by'] || headers['cf-ray'] || headers['x-amz-cf-id'] || headers['via']) return undefined;
    return new FetchError(
      'proxy',
      `HTTP ${status} with no origin gateway headers while a forward proxy is configured; treating it as our network, not the site's.`,
      undefined,
      status,
    );
  }

  /** Refuses internal and reserved addresses. Its own outcome, not a 403. */
  /**
   * The check a URL can be given before any connection: a malformed URL, a
   * literal internal address, or a name that only means this network. Names
   * that resolve to internal addresses are refused by the agent as it
   * connects (see security/ssrf.ts). Run on every redirect hop, not only the
   * first: checking the first alone let any site redirect the crawler to the
   * cloud metadata service.
   */
  private ssrfGuard(targetUrl: string): FetchError | undefined {
    let host: string;
    try {
      host = new URL(targetUrl).hostname;
    } catch {
      // Deliberately NOT an http kind: a URL we cannot parse is our problem,
      // and calling it a 403 is precisely the bug this rebuild removes.
      return new FetchError('unknown', `Malformed URL: ${targetUrl}`);
    }
    const blocked = blockedHostname(host);
    return blocked ? new FetchError('ssrf', `Refusing to crawl internal or reserved address: ${blocked}`) : undefined;
  }

  private async fetchStatic(
    targetUrl: string,
    headers: Record<string, string>,
    timeoutMs: number,
    maxRedirects: number,
  ): Promise<StaticResponse> {
    const hops: RedirectHop[] = [];
    const seen = new Set<string>();
    const deadline = Date.now() + timeoutMs;
    let current = targetUrl;
    let ttfbMs: number | undefined;

    for (let i = 0; i <= maxRedirects; i++) {
      if (seen.has(current)) {
        throw new FetchError('http', `Redirect loop at ${current}`, 508);
      }
      seen.add(current);

      const guard = this.ssrfGuard(current);
      if (guard) throw guard;
      const remainingMs = deadline - Date.now();
      if (remainingMs <= 0) throw new FetchError('timeout', `Redirect chain exceeded ${timeoutMs}ms at ${targetUrl}`);

      const hopStart = Date.now();
      let response: { status: number; headers: Record<string, unknown>; data: unknown };
      try {
        response = await axios.get(current, {
          ...publicOnly(),
          headers,
          timeout: remainingMs,
          // A hard cap as well as axios's idle timeout: see deadlineSignal.
          signal: deadlineSignal(remainingMs),
          // Every hop is walked by hand. The chain itself is a finding: an
          // apex-to-www-to-https chain is three hops of normal housekeeping and
          // a loop is a defect, and a client that collapses both to a final URL
          // cannot tell them apart.
          maxRedirects: 0,
          validateStatus: () => true,
          responseType: 'text',
          transitional: { silentJSONParsing: false, forcedJSONParsing: false, clarifyTimeoutError: true },
          maxContentLength: Number(process.env.MAX_PAGE_BYTES || 10 * 1024 * 1024),
          maxBodyLength: Number(process.env.MAX_PAGE_BYTES || 10 * 1024 * 1024),
        });
      } catch (err) {
        throw classifyTransportError(err);
      }
      if (ttfbMs === undefined) ttfbMs = Date.now() - hopStart;

      const responseHeaders: Record<string, string> = {};
      for (const [key, value] of Object.entries(response.headers || {})) {
        responseHeaders[key.toLowerCase()] = Array.isArray(value) ? value.join(', ') : String(value);
      }

      const proxyFault = this.proxyInjectedError(response.status, responseHeaders);
      if (proxyFault) throw proxyFault;

      const location = responseHeaders['location'];
      hops.push({ url: current, status: response.status, location });

      if (response.status >= 300 && response.status < 400 && location) {
        let next: string;
        try {
          next = new URL(location, current).toString();
        } catch {
          throw new FetchError('http', `Unparseable Location header "${location}" at ${current}`, response.status);
        }
        // Off-site redirects are followed too; where they land is the finding,
        // and refusing to look would hide it.
        if (!sameRegistrableDomain(next, current)) {
          this.logger.debug(`[${targetUrl}] redirects off ${registrableDomain(current)} to ${registrableDomain(next)}`);
        }
        current = next;
        continue;
      }

      return {
        status: response.status,
        finalUrl: current,
        headers: responseHeaders,
        body: typeof response.data === 'string' ? response.data : '',
        hops,
        ttfbMs,
      };
    }

    throw new FetchError('http', `More than ${maxRedirects} redirects starting at ${targetUrl}`, 310);
  }

  private async fetchRendered(
    targetUrl: string,
    userAgent: string,
    timeoutMs: number,
    baseline?: { hasSpaFingerprint?: boolean; rawBodyTextLength?: number; rawAnchorCount?: number },
  ): Promise<RenderedResponse | undefined> {
    const settleMs = Number(process.env.RENDER_SETTLE_MS || 3000);

    return this.browserPool.withPage(userAgent, async (page) => {
      // Subresources that cannot change a single SEO signal are not fetched.
      // Fonts, images and media are read from the DOM, never from their bytes,
      // and a third-party stylesheet changes nothing we extract. Blocking them
      // is ordinary crawler practice - it is faster and it spends nobody
      // else's bandwidth - and it also removes a real failure mode: a webfont
      // host that hangs is render-blocking, so the page never reaches
      // domcontentloaded, the navigation times out, and we capture the empty
      // shell and report it as a page with no title and no words.
      //
      // Scripts and same-origin stylesheets are always allowed: a site whose
      // application bundle is served from a CDN must still be able to render.
      let targetHost: string | undefined;
      try {
        targetHost = new URL(targetUrl).host;
      } catch {
        targetHost = undefined;
      }
      await page
        .route('**/*', (route) =>
          handleBrowserPublicRoute(route as any, {
            targetHost,
            blockMedia: true,
            blockThirdPartyStylesheets: true,
            blockTrackers: process.env.CRAWL_BLOCK_TRACKERS !== 'false',
            timeoutMs,
          }),
        )
        .catch(() => {});

      let documentStatus: number | undefined;
      const pendingDataRequests = new Set<object>();
      const failedResources: FailedResourceRecord[] = [];
      const renderStartedAt = Date.now();

      // Track in-flight XHR/fetch requests AND resource failures (blocked JS/CSS/API calls)
      page.on('request', (req) => {
        const type = req.resourceType();
        if (type === 'fetch' || type === 'xhr') pendingDataRequests.add(req);
      });
      page.on('requestfinished', (req) => pendingDataRequests.delete(req));
      page.on('requestfailed', (req) => {
        pendingDataRequests.delete(req);
        const type = req.resourceType();
        if (['script', 'stylesheet', 'xhr', 'fetch', 'document'].includes(type) && failedResources.length < 30) {
          failedResources.push({
            url: req.url(),
            resourceType: type,
            errorText: req.failure()?.errorText || 'request_failed',
          });
        }
      });

      // Only the main frame's own document response tells us the page's status;
      // record HTTP 4xx/5xx script/API subresource failures for diagnostics.
      page.on('response', (res) => {
        if (res.request().resourceType() === 'document' && res.request().isNavigationRequest() && res.frame() === page.mainFrame()) {
          documentStatus = res.status();
        } else if (
          res.status() >= 400 &&
          ['script', 'stylesheet', 'xhr', 'fetch'].includes(res.request().resourceType()) &&
          failedResources.length < 30
        ) {
          failedResources.push({
            url: res.url(),
            resourceType: res.request().resourceType(),
            status: res.status(),
          });
        }
      });

      const captureStageSnapshot = async (): Promise<StageDomSnapshot | undefined> => {
        const capturedAtMs = Date.now() - renderStartedAt;
        return page
          .evaluate((atMs: number) => {
            const loadingRe =
              /^(?:loading(?:\s+(?:page|content|products|catalog|data|results|store|please wait))?(?:\.{0,3}|…)?|please\s+wait(?:\.{0,3}|…)?|initializing(?:\.{0,3}|…)?|fetching(?:\s+data)?(?:\.{0,3}|…)?)[.!\s]*$/i;
            const titles = Array.from(document.querySelectorAll('title'))
              .map((el) => (el.textContent || '').replace(/\s+/g, ' ').trim())
              .filter(Boolean);
            const descs = Array.from(document.querySelectorAll('meta[name="description" i]'))
              .map((el) => (el.getAttribute('content') || '').trim())
              .filter(Boolean);
            const canonicals = Array.from(document.querySelectorAll('link[rel="canonical" i]'))
              .map((el) => (el.getAttribute('href') || '').trim())
              .filter(Boolean);
            const robotsMeta = Array.from(document.querySelectorAll('meta[name="robots" i], meta[name="googlebot" i]'))
              .map((el) => (el.getAttribute('content') || '').trim())
              .filter(Boolean)
              .join(', ') || undefined;
            const h1: string[] = [];
            const loadingH1s: string[] = [];
            document.querySelectorAll('h1').forEach((el) => {
              const t = ((el as HTMLElement).innerText ?? el.textContent ?? '').replace(/\s+/g, ' ').trim();
              if (!t) return;
              if (loadingRe.test(t) || el.closest('[aria-busy="true"], .loader, .loading, .skeleton')) {
                loadingH1s.push(t);
              } else {
                h1.push(t);
              }
            });
            const text = (document.body?.innerText || '').replace(/\s+/g, ' ').trim();
            const wordCount = text ? text.split(' ').filter(Boolean).length : 0;
            const ldNodes = Array.from(document.querySelectorAll('script[type="application/ld+json" i]'));
            const hasProductOfferSchema = ldNodes.some((n) =>
              /"offers"\s*:|"@type"\s*:\s*"(?:Offer|AggregateOffer)"/i.test(n.textContent || ''),
            );
            return {
              capturedAtMs: atMs,
              title: titles.length > 0 ? titles[titles.length - 1] : undefined,
              titlesCount: titles.length,
              metaDescription: descs.length > 0 ? descs[descs.length - 1] : undefined,
              metaDescriptionsCount: descs.length,
              canonicalUrls: canonicals,
              robotsMeta,
              h1,
              loadingH1s,
              wordCount,
              linkCount: document.querySelectorAll('a[href]').length,
              imageCount: document.querySelectorAll('img').length,
              jsonLdCount: ldNodes.length,
              hasProductOfferSchema,
            };
          }, capturedAtMs)
          .catch(() => undefined);
      };

      let navigationStatus: number | undefined;
      try {
        const response = await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: timeoutMs });
        navigationStatus = response?.status();
      } catch (err) {
        this.logger.debug(`[${targetUrl}] render navigation did not settle cleanly: ${(err as Error).message}`);
      }

      // Stage B — Early Browser DOM snapshot immediately after domcontentloaded
      const earlyDom = await captureStageSnapshot();

      // Deferred ES module scripts (`<script type="module">`) used by Vite/React/Vue
      // execute after `domcontentloaded` and before `load`. Since images, fonts,
      // media, third-party CSS, and trackers are aborted above, `load` cleanly waits
      // for application JS bundles without stalling on slow media.
      if (baseline?.hasSpaFingerprint) {
        await page.waitForLoadState('load', { timeout: settleMs }).catch(() => {});
      }

      await page.waitForLoadState('networkidle', { timeout: settleMs * 2 }).catch(() => {});

      // Wait briefly for any in-flight API XHR/fetch calls triggered during mount
      // so catalog/feed links populated asynchronously are present in the DOM.
      if (pendingDataRequests.size > 0) {
        const xhrDeadline = Date.now() + Math.min(settleMs * 2, 6000);
        while (pendingDataRequests.size > 0 && Date.now() < xhrDeadline) {
          await page.waitForTimeout(100).catch(() => undefined);
        }
      }

      // Then the explicit settle: the first anchor, or the framework's mount
      // node acquiring children, whichever lands first. `networkidle` is not a
      // settle on its own - a framework can be idle on the wire and still be a
      // tick away from mounting.
      await Promise.race([
        page.waitForSelector('a[href]', { timeout: settleMs, state: 'attached' }).catch(() => undefined),
        page
          .waitForFunction(
            () => {
              const mount = document.querySelector('#root, #app, #__next, [data-reactroot]');
              return !mount || mount.children.length > 0;
            },
            undefined,
            { timeout: settleMs, polling: 100 },
          )
          .catch(() => undefined),
      ]);

      // One retry when the DOM is still the shell we started with. A framework
      // that has not mounted within the settle is usually contending for CPU -
      // several renders in flight, a large bundle - rather than genuinely
      // inert, and reading the shell here is exactly the wrong answer: it is
      // recorded as a page with no title and no words, which is then reported
      // as four separate content defects.
      const stillAShell = await page
        .evaluate(() => {
          const mount = document.querySelector('#root, #app, #__next, [data-reactroot]');
          return document.querySelectorAll('a[href]').length === 0 && Boolean(mount) && mount!.children.length === 0;
        })
        .catch(() => false);

      if (stillAShell) {
        this.logger.debug(`[${targetUrl}] still an empty shell after the first settle; waiting once more.`);
        await page
          .waitForFunction(
            () => {
              const mount = document.querySelector('#root, #app, #__next, [data-reactroot]');
              return document.querySelectorAll('a[href]').length > 0 || (mount ? mount.children.length > 0 : true);
            },
            undefined,
            { timeout: settleMs * 2, polling: 100 },
          )
          .catch(() => undefined);
      }

      // The settles above fire on the *first* sign of life — one anchor, or the
      // mount node gaining any child — and a framework reaches that state while
      // still building. Usually that is fine: measured against a live SPA,
      // three of four pages read identically either way. The exception is the
      // one that matters, because a page caught mid-build is recorded with
      // fewer words than it has, and an undercount is what turns a real page
      // into a THIN_CONTENT finding.
      //
      // So wait for the rendered text to stop changing: it grows as components
      // mount and data resolves, then goes flat. Two identical samples end it.
      //
      // Empty never counts as settled, which is the part that took a
      // measurement to learn. A page whose text is briefly empty — a route
      // transition, a loading state swapped for content — is "unchanged at
      // zero" for as long as it takes, and accepting that reads a blank page
      // as a finished one. Waiting through it turned a homepage that captured
      // 112 words into one that captured none. The cap bounds a page that
      // never settles at all.
      // Wait for DOM text + <head> metadata + dynamic JSON-LD structured data to stabilize
      // (3 consecutive identical polls = ~450ms quiet window) so delayed Product Offers and
      // React Helmet/Next metadata finish hydrating before capture.
      await page
        .waitForFunction(
          (quietPolls: number) => {
            const w = window as any;
            const length = (document.body?.innerText || '').length;
            if (length === 0) {
              w.__gxStable = 0;
              w.__gxSig = '';
              return false;
            }
            const ldLen = Array.from(document.querySelectorAll('script[type="application/ld+json" i]'))
              .reduce((sum, el) => sum + (el.textContent || '').length, 0);
            const sig = `${length}|${document.title || ''}|${document.querySelectorAll('title').length}|${document.querySelectorAll('meta[name="description" i]').length}|${ldLen}|${document.querySelectorAll('a[href]').length}`;
            if (w.__gxSig === sig) w.__gxStable = (w.__gxStable || 0) + 1;
            else {
              w.__gxSig = sig;
              w.__gxStable = 0;
            }
            return w.__gxStable >= quietPolls;
          },
          3,
          { timeout: Number(process.env.RENDER_STABLE_TIMEOUT_MS || 12_000), polling: 150 },
        )
        .catch(() => undefined);

      const ready = await page.waitForFunction(renderedContentReady, undefined, {
        timeout: Number(process.env.RENDER_STABLE_TIMEOUT_MS || 12_000), polling: 150,
      }).then(() => true).catch(() => false);
      if (!ready) {
        this.logger.debug(`[${targetUrl}] rendered content remained empty or loading; assessment unavailable.`);
        return undefined;
      }

      // Stage C — Settled Rendered DOM snapshot + Stage D — Visible Page Content observation
      const settledDom = await captureStageSnapshot();
      const html = await page.content().catch(() => '');
      const measured = await page
        .evaluate(() => {
          const isVisible = (el: Element): boolean => {
            const style = window.getComputedStyle(el);
            return style.display !== 'none' && style.visibility !== 'hidden' && Number(style.opacity || '1') > 0.05;
          };
          const text = document.body ? document.body.innerText : '';
          const visibleH1 = Array.from(document.querySelectorAll('h1'))
            .filter(isVisible)
            .map((el) => ((el as HTMLElement).innerText || '').replace(/\s+/g, ' ').trim())
            .filter(Boolean);
          const priceMatches = Array.from(
            new Set(
              (text.match(/(?:₹|\$|€|£|\b(?:INR|USD|EUR|GBP)\b)\s*\d[\d,]*(?:\.\d{1,2})?/gi) || []).slice(0, 15),
            ),
          );
          const availMatches = Array.from(
            new Set(
              (text.match(/\b(?:in stock|out of stock|sold out|available now|currently unavailable|pre-?order|backorder)\b/gi) || []).slice(0, 8),
            ),
          );
          const ctaButtons = Array.from(document.querySelectorAll('button, a[role="button"], input[type="submit"], a[class*="btn" i], a[class*="cta" i]'))
            .filter(isVisible)
            .map((el) => ((el as HTMLElement).innerText || (el as HTMLInputElement).value || el.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim())
            .filter((t) => t.length >= 2 && t.length <= 60)
            .slice(0, 25);
          const navigationLabels = Array.from(document.querySelectorAll('header a, nav a'))
            .filter(isVisible)
            .map((el) => ((el as HTMLElement).innerText || el.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim())
            .filter((t) => t.length >= 2 && t.length <= 40)
            .slice(0, 30);

          return {
            text,
            linkCount: document.querySelectorAll('a[href]').length,
            title: document.title,
            visibleContent: {
              visibleWordCount: text.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean).length,
              visibleH1,
              visiblePrices: priceMatches,
              availabilitySignals: availMatches,
              ctaButtons: Array.from(new Set(ctaButtons)),
              navigationLabels: Array.from(new Set(navigationLabels)),
            },
          };
        })
        .catch(() => ({
          text: '',
          linkCount: 0,
          title: '',
          visibleContent: {
            visibleWordCount: 0,
            visibleH1: [],
            visiblePrices: [],
            availabilitySignals: [],
            ctaButtons: [],
            navigationLabels: [],
          },
        }));

      return {
        html,
        finalUrl: page.url(),
        status: documentStatus ?? navigationStatus,
        text: measured.text,
        linkCount: measured.linkCount,
        title: measured.title,
        earlyDom,
        settledDom,
        visibleContent: measured.visibleContent,
        failedResources,
      };
    });
  }

  private failed(targetUrl: string, error: FetchError, startedAt: number): FetchOutcome {
    return {
      url: targetUrl,
      finalUrl: targetUrl,
      statusCode: undefined,
      statusChain: [],
      headers: {},
      rawHtml: '',
      html: '',
      jsRequired: false,
      escalationReasons: [],
      blockedSuspected: false,
      totalMs: Date.now() - startedAt,
      error,
      tier: 'failed',
    };
  }
}

interface StaticResponse {
  status: number;
  finalUrl: string;
  headers: Record<string, string>;
  body: string;
  hops: RedirectHop[];
  ttfbMs?: number;
}

interface RenderedResponse {
  html: string;
  finalUrl: string;
  status?: number;
  text: string;
  linkCount: number;
  title: string;
  earlyDom?: StageDomSnapshot;
  settledDom?: StageDomSnapshot;
  visibleContent?: VisiblePageObservation;
  failedResources?: FailedResourceRecord[];
}

function stripTags(html: string): string {
  return (html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<head[\s\S]*?<\/head>/gi, ' ')
    .replace(/<[^>]+>/g, ' ');
}
