import { canonicalUrl } from '../crawler/canonical-url';
import { isCrawlablePage } from '../crawler/crawlable';
import { closestMatch, distinctiveTokens, MATCH_THRESHOLD, siteBoilerplate } from '../content-intelligence/topic-match';
import { PAGE_TYPE_LABELS } from './competitor-seo-report.service';

/**
 * What a rival's site has that the customer's does not, counted from the two
 * crawls.
 *
 * The competitor report used to list each rival's own SEO problems. A
 * customer cannot act on a rival's broken canonicals; they can act on the
 * topics, page kinds and structured data that rival has and they lack. Those
 * are the on-site reasons a rival is likely to rank where the customer does
 * not, and every item here names the pages it was counted from.
 */

export interface AdvantagePage {
  url: string;
  title: string | null;
  pageType: string;
  wordCount: number;
  h2: string[];
  h3: string[];
  schemaTypes: string[];
}

export type CompetitorComparisonScope = 'in_scope' | 'all';

export interface OfferingScopeContext {
  /** User's confirmed or crawl-detected products/services (e.g. ["A2 Cow Milk", "Gir Cow Ghee", "Paneer"]). */
  offerings: string[];
  /** Optional industry/buyer search terms to keep adjacent guides in scope. */
  seedKeywords?: string[];
  /** Target cities / neighborhoods (rival location pages for these areas stay in scope). */
  serviceAreas?: string[];
  /** 'in_scope' (default: focus on your products & filter out unrelated rival SKUs) | 'all' (full rival catalog). */
  mode?: CompetitorComparisonScope;
}

export interface RivalAdvantages {
  /** Their pages whose topic no page of yours covers (scoped to your offerings when mode='in_scope'), most substantial first. */
  missingTopics: Array<{ title: string; url: string; pageType: string; wordCount: number }>;
  missingTopicsTotal: number;
  /** Out-of-catalog rival product/category pages excluded because they don't match what you sell. */
  outOfScopeTopics?: Array<{ title: string; url: string; pageType: string; wordCount: number }>;
  outOfScopeTotal?: number;
  /** Summary of how offering-scoping filtered this rival's catalog. */
  scopeSummary?: {
    mode: CompetitorComparisonScope;
    activeOfferings: string[];
    inScopeCount: number;
    outOfScopeFilteredCount: number;
  };
  /** Your pages whose topic they do not cover: where you lead. */
  yourUniqueTopicsTotal: number;
  /** Kinds of page they have more of. */
  pageTypes: Array<{ pageType: string; label: string; you: number; them: number }>;
  /** Structured data types they use on more pages than you. */
  schema: Array<{ type: string; you: number; them: number; exampleUrl: string }>;
  depth: {
    yourMedianWords: number | null;
    theirMedianWords: number | null;
    /** Pages of LONG_PAGE_WORDS or more: the in-depth guides that rank for broad terms. */
    yourLongPages: number;
    theirLongPages: number;
  };
  /** Questions they answer in headings, the shape AI answers and FAQ results pull from. */
  questions: { theirs: string[]; theirCount: number; yourCount: number };
}

export const LONG_PAGE_WORDS = 1000;
const MISSING_TOPICS_KEPT = 15;
const QUESTIONS_KEPT = 8;
/** Page kinds that are never a ranking topic: every site has one of each. */
const NOT_TOPICS = new Set(['LEGAL', 'HOME', 'ABOUT', 'CONTACT']);

/** One entry per real page: files dropped, URL variants merged. */
export function dedupePages<T extends { url: string }>(pages: T[]): T[] {
  const byKey = new Map<string, T>();
  for (const page of pages) {
    if (!isCrawlablePage(page.url)) continue;
    const key = canonicalUrl(page.url);
    if (!byKey.has(key)) byKey.set(key, page);
  }
  return [...byKey.values()];
}

function median(values: number[]): number | null {
  const sorted = values.filter((v) => v > 0).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

function questionsOf(pages: AdvantagePage[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const page of pages) {
    for (const heading of [...page.h2, ...page.h3]) {
      const text = heading.replace(/\s+/g, ' ').trim();
      if (!text.endsWith('?') || text.length < 12 || text.length > 160) continue;
      const key = text.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(text);
    }
  }
  return out;
}

function countBy<T>(items: T[], key: (item: T) => string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const item of items) for (const k of new Set(key(item))) counts.set(k, (counts.get(k) ?? 0) + 1);
  return counts;
}

const SCOPE_STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'best', 'top', 'buy', 'online', 'price', 'shop', 'store',
  'order', 'fresh', 'pure', 'natural', 'organic', 'free', 'new', 'near', 'india', 'home', 'delivery',
  'service', 'services', 'product', 'products', 'company', 'agency', 'platform', 'solution', 'solutions',
  'your', 'our', 'get', 'how', 'why', 'what', 'pack', 'packs', 'combo', 'offer', 'offers', 'sale',
]);

function scopeTokensOf(text: string): string[] {
  return (text || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .split(/\s+/)
    .map((t) => (t.length > 4 && t.endsWith('s') && !t.endsWith('ss') ? t.slice(0, -1) : t))
    .filter((t) => t.length >= 3 && !SCOPE_STOP_WORDS.has(t) && !/^\d+$/.test(t));
}

function buildScopeVocabulary(ours: AdvantagePage[], scope?: OfferingScopeContext): {
  offeringTokens: Set<string>;
  areaTokens: Set<string>;
} {
  const offeringTokens = new Set<string>();
  const areaTokens = new Set<string>();
  if (!scope) return { offeringTokens, areaTokens };

  for (const item of scope.offerings ?? []) {
    for (const tok of scopeTokensOf(item)) offeringTokens.add(tok);
  }
  for (const kw of scope.seedKeywords ?? []) {
    for (const tok of scopeTokensOf(kw)) offeringTokens.add(tok);
  }
  // Include tokens from the user's own PRODUCT/SERVICE pages only when offerings were sparse
  if (offeringTokens.size < 3) {
    for (const p of ours) {
      if (p.pageType === 'PRODUCT' || p.pageType === 'SERVICE') {
        for (const tok of scopeTokensOf(`${p.title ?? ''} ${p.url}`)) offeringTokens.add(tok);
      }
    }
  }
  for (const area of scope.serviceAreas ?? []) {
    const clean = (area || '').trim().toLowerCase();
    if (clean.length >= 3) areaTokens.add(clean);
  }
  return { offeringTokens, areaTokens };
}

function pageMatchesScope(
  page: AdvantagePage,
  vocab: { offeringTokens: Set<string>; areaTokens: Set<string> },
): boolean {
  const titleUrlText = `${page.title ?? ''} ${page.url}`.toLowerCase();
  const pageTokens = new Set(scopeTokensOf(`${page.title ?? ''} ${page.url} ${(page.h2 ?? []).slice(0, 4).join(' ')}`));

  for (const tok of vocab.offeringTokens) {
    if (pageTokens.has(tok)) return true;
  }

  // Keep rival LOCATION pages covering one of the user's target cities/areas
  if (page.pageType === 'LOCATION' && vocab.areaTokens.size > 0) {
    for (const area of vocab.areaTokens) {
      if (titleUrlText.includes(area)) return true;
    }
  }

  return false;
}

export function computeAdvantages(
  ours: AdvantagePage[],
  theirs: AdvantagePage[],
  offeringScope?: OfferingScopeContext,
): RivalAdvantages {
  const ourBoilerplate = siteBoilerplate(ours);
  const theirBoilerplate = siteBoilerplate(theirs);
  const isTopic = (p: AdvantagePage) => !NOT_TOPICS.has(p.pageType) && (p.title ?? '').trim().length > 0;

  /** Pages on one side whose topic nothing on the other side covers. */
  const uncovered = (
    side: AdvantagePage[],
    other: AdvantagePage[],
    boilerplate: { theirs: Set<string>; ours: Set<string> },
  ) =>
    side.filter((page) => {
      // A page with no topic words of its own (a bare brand title) is never a gap.
      if (!isTopic(page) || distinctiveTokens(page, boilerplate.theirs).size === 0) return false;
      const match = closestMatch(page, other, boilerplate);
      return match === null || match.score < MATCH_THRESHOLD;
    });

  const allMissing = uncovered(theirs, ours, { theirs: theirBoilerplate, ours: ourBoilerplate }).sort(
    (a, b) => b.wordCount - a.wordCount,
  );
  const yourUnique = uncovered(ours, theirs, { theirs: ourBoilerplate, ours: theirBoilerplate });

  const mode: CompetitorComparisonScope = offeringScope?.mode === 'all' ? 'all' : 'in_scope';
  const activeOfferings = (offeringScope?.offerings ?? []).filter(Boolean);
  const vocab = buildScopeVocabulary(ours, offeringScope);
  const canScope = mode === 'in_scope' && vocab.offeringTokens.size >= 1 && activeOfferings.length > 0;

  let missing = allMissing;
  let outOfScope: AdvantagePage[] = [];
  if (canScope) {
    const inScopePages: AdvantagePage[] = [];
    const excludedPages: AdvantagePage[] = [];
    for (const p of allMissing) {
      if (pageMatchesScope(p, vocab)) inScopePages.push(p);
      else excludedPages.push(p);
    }
    missing = inScopePages;
    outOfScope = excludedPages;
  }

  const ourTypes = countBy(ours, (p) => [p.pageType]);
  const theirTypes = countBy(theirs, (p) => [p.pageType]);
  const pageTypes = [...theirTypes.entries()]
    .filter(([type, them]) => type !== 'OTHER' && them > (ourTypes.get(type) ?? 0))
    .map(([pageType, them]) => ({ pageType, label: PAGE_TYPE_LABELS[pageType] ?? pageType, you: ourTypes.get(pageType) ?? 0, them }))
    .sort((a, b) => b.them - b.you - (a.them - a.you));

  const ourSchema = countBy(ours, (p) => p.schemaTypes);
  const theirSchema = countBy(theirs, (p) => p.schemaTypes);
  const schema = [...theirSchema.entries()]
    .filter(([type, them]) => type !== 'OTHER' && them > (ourSchema.get(type) ?? 0))
    .map(([type, them]) => ({
      type,
      you: ourSchema.get(type) ?? 0,
      them,
      exampleUrl: theirs.find((p) => p.schemaTypes.includes(type))?.url ?? '',
    }))
    .sort((a, b) => a.you - b.you || b.them - a.them);

  const ourQuestions = questionsOf(ours);
  const scopedTheirPages = canScope
    ? theirs.filter((p) => pageMatchesScope(p, vocab))
    : theirs;
  const theirQuestions = questionsOf(scopedTheirPages.length > 0 ? scopedTheirPages : theirs);

  return {
    missingTopics: missing.slice(0, MISSING_TOPICS_KEPT).map((p) => ({
      title: (p.title ?? '').trim(),
      url: p.url,
      pageType: p.pageType,
      wordCount: p.wordCount,
    })),
    missingTopicsTotal: missing.length,
    ...(outOfScope.length > 0
      ? {
          outOfScopeTopics: outOfScope.slice(0, 10).map((p) => ({
            title: (p.title ?? '').trim(),
            url: p.url,
            pageType: p.pageType,
            wordCount: p.wordCount,
          })),
          outOfScopeTotal: outOfScope.length,
        }
      : {}),
    ...(offeringScope
      ? {
          scopeSummary: {
            mode,
            activeOfferings,
            inScopeCount: missing.length,
            outOfScopeFilteredCount: outOfScope.length,
          },
        }
      : {}),
    yourUniqueTopicsTotal: yourUnique.length,
    pageTypes,
    schema,
    depth: {
      yourMedianWords: median(ours.map((p) => p.wordCount)),
      theirMedianWords: median(theirs.map((p) => p.wordCount)),
      yourLongPages: ours.filter((p) => p.wordCount >= LONG_PAGE_WORDS).length,
      theirLongPages: theirs.filter((p) => p.wordCount >= LONG_PAGE_WORDS).length,
    },
    questions: { theirs: theirQuestions.slice(0, QUESTIONS_KEPT), theirCount: theirQuestions.length, yourCount: ourQuestions.length },
  };
}
