import { normalizeUrl } from './url/url-normalizer';
import { sameRegistrableDomain } from './url/registrable-domain';

export type Indexability = 'INDEXABLE' | 'NOT_INDEXABLE' | 'UNKNOWN';

export type IndexabilityReasonCode =
  | 'STATUS_NOT_2XX'
  | 'ROBOTS_TXT_DISALLOW'
  | 'META_ROBOTS_NOINDEX'
  | 'X_ROBOTS_TAG_NOINDEX'
  | 'CANONICAL_POINTS_ELSEWHERE'
  | 'FETCH_FAILED'
  | 'NOT_FETCHED'
  | 'CONFLICTING_CANONICALS'
  | 'RENDER_UNAVAILABLE';

export interface IndexabilityReason {
  code: IndexabilityReasonCode;
  /** The literal value observed, so a user can verify it themselves. */
  evidence: string;
}

export interface IndexabilitySignals {
  /** The status the ORIGIN answered with. Undefined when we never got one. */
  statusCode?: number;
  /** Whether robots.txt allows this URL for our token. Undefined = unknown. */
  robotsTxtAllows?: boolean;
  robotsTxtEvidence?: string;
  /** Raw `<meta name="robots">` content. Undefined = the tag is absent. */
  metaRobots?: string;
  /** Raw `X-Robots-Tag` response header. Undefined = the header is absent. */
  xRobotsTag?: string;
  /** Raw `<link rel="canonical">` href, already absolutised. */
  canonicalUrl?: string;
  canonicalUrls?: string[];
  renderUnavailable?: boolean;
  /** The URL this page was fetched at, to test a canonical for self-reference. */
  pageUrl: string;
  /** True when no origin response was obtained at all. */
  fetchFailed?: boolean;
  /** True when an anti-bot/WAF challenge (e.g. HTTP 403/429) refused the crawler. */
  blockedSuspected?: boolean;
}

export interface IndexabilityResult {
  indexability: Indexability;
  reasons: IndexabilityReason[];
}

const SEARCH_BOTS = new Set(['*', 'googlebot', 'googlebot-news', 'googlebot-image', 'bingbot', 'growthxbot', 'reigelbot']);

/** `noindex` is not a substring match: `index` must not match inside it. */
function hasNoindexDirective(value: string): boolean {
  if (!value) return false;
  const clauses = value.toLowerCase().split(/[,;]+/).map((c) => c.trim()).filter(Boolean);
  for (const clause of clauses) {
    const botMatch = clause.match(/^([a-z0-9_*-]+)\s*:\s*(.+)$/);
    if (botMatch) {
      const bot = botMatch[1].trim();
      const tokens = botMatch[2].trim().split(/\s+/);
      if (SEARCH_BOTS.has(bot) && tokens.some((t) => t === 'noindex' || t === 'none')) {
        return true;
      }
      continue;
    }
    const tokens = clause.split(/\s+/);
    if (tokens.some((t) => t === 'noindex' || t === 'none')) {
      return true;
    }
  }
  return false;
}

/**
 * Whether a page can appear in search results.
 *
 *     indexable = status is 2xx
 *              && robots.txt allows the URL for our token
 *              && meta robots has no 'noindex'
 *              && X-Robots-Tag has no 'noindex'
 *              && canonical is absent OR self-referential
 *
 * Nothing else. In particular, a status code is never evidence of a robots
 * directive: the previous implementation had no indexability field at all and
 * the UI derived it from `statusCode >= 400`, so a page carrying no meta
 * robots, no X-Robots-Tag and no canonical was labelled "Noindex" purely
 * because a phantom 403 had been recorded against it.
 *
 * A signal we could not determine yields UNKNOWN, not NOT_INDEXABLE. The two
 * are different claims and only one of them should ever turn a row red.
 */
export function computeIndexability(signals: IndexabilitySignals): IndexabilityResult {
  const reasons: IndexabilityReason[] = [];

  if (signals.fetchFailed) {
    return {
      indexability: 'UNKNOWN',
      reasons: [{ code: 'FETCH_FAILED', evidence: 'No response was obtained from the origin, so no indexability signal could be read.' }],
    };
  }

  if (signals.blockedSuspected) {
    return {
      indexability: 'UNKNOWN',
      reasons: [
        {
          code: 'FETCH_FAILED',
          evidence: `HTTP ${signals.statusCode ?? 'refused'}: Reigel crawler fetch was refused (cause unconfirmed — not verified Googlebot), so indexability could not be evaluated.`,
        },
      ],
    };
  }

  if (signals.statusCode === undefined) {
    if (signals.robotsTxtAllows === false) {
      return {
        indexability: 'NOT_INDEXABLE',
        reasons: [
          {
            code: 'ROBOTS_TXT_DISALLOW',
            evidence: signals.robotsTxtEvidence || 'robots.txt disallows this path for our user-agent token.',
          },
        ],
      };
    }
    return {
      indexability: 'UNKNOWN',
      reasons: [{ code: 'NOT_FETCHED', evidence: 'This URL has not been fetched.' }],
    };
  }

  if (signals.statusCode !== 304 && (signals.statusCode < 200 || signals.statusCode >= 300)) {
    reasons.push({ code: 'STATUS_NOT_2XX', evidence: `HTTP ${signals.statusCode}` });
  }

  if (signals.robotsTxtAllows === false) {
    reasons.push({
      code: 'ROBOTS_TXT_DISALLOW',
      evidence: signals.robotsTxtEvidence || 'robots.txt disallows this path for our user-agent token.',
    });
  }

  if (signals.metaRobots && hasNoindexDirective(signals.metaRobots)) {
    reasons.push({ code: 'META_ROBOTS_NOINDEX', evidence: `<meta name="robots" content="${signals.metaRobots}">` });
  }

  if (signals.xRobotsTag && hasNoindexDirective(signals.xRobotsTag)) {
    reasons.push({ code: 'X_ROBOTS_TAG_NOINDEX', evidence: `X-Robots-Tag: ${signals.xRobotsTag}` });
  }

  // HTTP and robots directives remain evidence even when rendering fails.
  if (reasons.length > 0 && (signals.renderUnavailable || (signals.canonicalUrls?.length || 0) > 1)) return { indexability: 'NOT_INDEXABLE', reasons };
  if (signals.renderUnavailable) return {
    indexability: 'UNKNOWN',
    reasons: [{ code: 'RENDER_UNAVAILABLE', evidence: 'The rendered page could not be assessed.' }],
  };
  const canonicals = [...new Set((signals.canonicalUrls || []).map(url => normalizeUrl(url)).filter(Boolean))];
  if (canonicals.length > 1) return {
    indexability: 'UNKNOWN',
    reasons: [{ code: 'CONFLICTING_CANONICALS', evidence: `Conflicting canonical targets: ${canonicals.join(', ')}` }],
  };
  if (signals.canonicalUrl) {
    const canonical = normalizeUrl(signals.canonicalUrl);
    const self = normalizeUrl(signals.pageUrl);
    const stripWwwHost = (u: string): string => {
      try {
        const parsed = new URL(u);
        parsed.hostname = parsed.hostname.replace(/^www\./i, '');
        return parsed.toString();
      } catch {
        return u;
      }
    };
    // An unparseable canonical is a signal we could not read, not one that
    // said no; it is reported as its own issue instead.
    // A bare www vs apex difference on the same registrable domain is a host
    // consistency issue, not proof that the page is non-indexable.
    if (canonical && self && canonical !== self && stripWwwHost(canonical) !== stripWwwHost(self)) {
      reasons.push({
        code: 'CANONICAL_POINTS_ELSEWHERE',
        evidence:
          `<link rel="canonical" href="${signals.canonicalUrl}"> on ${signals.pageUrl}` +
          (sameRegistrableDomain(canonical, self) ? '' : ' (a different domain)'),
      });
    }
  }

  // robots.txt we could not read at all leaves the answer genuinely open.
  const robotsUnknown = signals.robotsTxtAllows === undefined;
  if (reasons.length > 0) return { indexability: 'NOT_INDEXABLE', reasons };
  if (robotsUnknown) {
    return {
      indexability: 'UNKNOWN',
      reasons: [{ code: 'NOT_FETCHED', evidence: 'robots.txt could not be read, so its rules for this URL are unknown.' }],
    };
  }
  return { indexability: 'INDEXABLE', reasons: [] };
}
