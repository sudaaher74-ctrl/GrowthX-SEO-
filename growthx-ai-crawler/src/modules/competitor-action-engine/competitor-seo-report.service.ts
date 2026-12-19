import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { SiteProfile, countOf, indexableOf, issuesOf } from './site-profile';
import { SiteProfileLoader } from './site-profile.loader';
import { PAGE_TYPE_LABELS } from '../crawler/page-type';
import {
  ComparisonReadiness,
  CrawlDiagnosticSummary,
  meetsDomainComparisonThreshold,
} from '../crawler/crawl-diagnostics';

/** One kind of problem the crawl found, and where to see it. */
export interface IssueGroup {
  issueType: string;
  severity: string;
  /** Distinct pages affected, counted the way the health score counts them. */
  pages: number;
  /** What the crawler said about it, taken from the first occurrence. */
  description: string;
  recommendation: string;
  exampleUrls: string[];
}

/** A number for one site set beside the customer's own. */
export interface SideBySide {
  label: string;
  whatItMeans: string;
  higherIsBetter: boolean;
  them: number | null;
  you: number | null;
  /** Who leads: `them`, `you`, `level`, or `unknown` when either is unmeasured. */
  leader: 'them' | 'you' | 'level' | 'unknown';
}

export interface CompetitorSeoReport {
  competitor: {
    id: string;
    name: string;
    domain: string;
    status: string;
    lastAnalyzedAt: string | null;
  };
  crawl: {
    /** Null when this competitor has never been crawled. */
    crawledAt: string | null;
    pagesCrawled: number | null;
    healthScore: number | null;
    /** Plain-language reading of the score, or why there is none. */
    verdict: string;
    /** Structured crawl state, coverage confidence, and exact failure reasons. */
    diagnostics?: CrawlDiagnosticSummary | null;
  };
  /** READY | PARTIAL | UNAVAILABLE — gates scores, gap counts, and leader labels. */
  comparisonState?: ComparisonReadiness;
  /** Pages by kind, so "they have nine service pages" is answerable. */
  coverage: Array<{ pageType: string; label: string; count: number; exampleUrl: string | null }>;
  /** What is wrong with their site, worst first. */
  issues: IssueGroup[];
  issuesBySeverity: Record<string, number>;
  /** Their numbers against yours, on the things that decide rankings. */
  comparison: SideBySide[];
  /** Anything the report could not measure, said plainly. */
  notes: string[];
}

// Defined beside the page-type rules so every screen names page kinds alike.
export { PAGE_TYPE_LABELS };

const SEVERITY_ORDER = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'];

/** How many example URLs to keep per problem. Enough to check, not a dump. */
const EXAMPLES_PER_ISSUE = 3;

/**
 * Everything the crawler learned about one competitor's site, set beside the
 * customer's own.
 *
 * The crawler already produced all of it. A competitor crawl runs through the
 * same pipeline as the customer's: it scores the site, it runs the issue
 * engine over every page, it types each page. What was missing was anywhere
 * to read it — the competitor tabs showed page counts and a coverage
 * comparison, and the health score and the issue list sat in the database
 * unread. "How good is their SEO?" is answered by exactly those two.
 *
 * Nothing here is inferred. A competitor with no crawl reports nulls and says
 * why, because a report that quietly renders zeros for an un-crawled site
 * tells the customer their rival has a perfect record.
 */
@Injectable()
export class CompetitorSeoReportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly profiles: SiteProfileLoader,
  ) {}

  async report(projectId: string, competitorId: string): Promise<CompetitorSeoReport> {
    const competitor = await this.prisma.competitorDomain.findFirst({
      where: { id: competitorId, projectId },
      select: {
        id: true,
        domain: true,
        name: true,
        label: true,
        status: true,
        lastAnalyzedAt: true,
        websiteId: true,
      },
    });
    if (!competitor) throw new NotFoundException('Competitor not found for this project.');

    const notes: string[] = [];

    const theirs = competitor.websiteId
      ? await this.profiles.forWebsite(competitor.websiteId, competitor.domain)
      : null;
    const yours = await this.profiles.forProject(projectId);

    if (!theirs) {
      notes.push(
        `${competitor.domain} has not been crawled yet, so there is nothing to report on it. ` +
          'Its first crawl starts within ten minutes of it being added.',
      );
    }
    if (!yours) {
      notes.push(
        'Your own site has not been crawled yet, so nothing can be set beside theirs. Run a site crawl first.',
      );
    }

    const issues =
      competitor.websiteId && theirs && theirs.totalPages > 0
        ? await this.issuesFor(competitor.websiteId)
        : [];
    const diag = theirs?.diagnostics ?? null;
    const comparisonState: ComparisonReadiness = !theirs || theirs.totalPages === 0
      ? 'UNAVAILABLE'
      : diag
        ? diag.comparisonState
        : 'READY';
    const domainComparable = Boolean(theirs && theirs.totalPages > 0 && (!diag || meetsDomainComparisonThreshold(diag)));

    if (theirs && theirs.totalPages === 0) {
      notes.push(
        diag?.comparisonUnavailableReason ||
          `0 readable pages were retrieved from ${competitor.domain}; comparison is unavailable.`,
      );
    } else if (theirs && theirs.healthScore == null) {
      notes.push(
        diag && !domainComparable
          ? diag.comparisonUnavailableReason ||
            `Coverage on ${competitor.domain} is below the threshold required for a reliable health score.`
          : 'This crawl finished before a health score was recorded, so there is no overall score for it. ' +
            'The next crawl records one.',
      );
    }
    if (theirs && theirs.totalPages > 0 && diag?.historicalDataNote) {
      notes.push(diag.historicalDataNote);
    } else if (theirs && theirs.totalPages > 0 && (theirs.blockedPages > 0 || (theirs.failedPages ?? 0) > 0)) {
      const reasonSuffix = diag?.failureSummary ? ` (${diag.failureSummary})` : '';
      notes.push(
        `${competitor.domain} had ${theirs.blockedPages} blocked and ${theirs.failedPages ?? 0} failed URL(s)${reasonSuffix} ` +
          `(${theirs.totalPages} readable pages). Coverage and comparisons reflect only readable pages.`,
      );
    }
    if (yours && yours.blockedPages > 0) {
      notes.push(
        `Your site (${yours.domain}) had ${yours.blockedPages} blocked URL(s) during the crawl ` +
          `(${yours.totalPages} readable pages were read), so some gaps may reflect pages the crawler could not reach.`,
      );
    }

    return {
      competitor: {
        id: competitor.id,
        name: competitor.name || competitor.label || competitor.domain,
        domain: competitor.domain,
        status: competitor.status,
        lastAnalyzedAt: competitor.lastAnalyzedAt?.toISOString() ?? null,
      },
      crawl: {
        crawledAt: theirs?.crawledAt?.toISOString() ?? null,
        pagesCrawled: theirs ? theirs.totalPages : null,
        healthScore: domainComparable ? (theirs?.healthScore ?? null) : null,
        verdict: verdictFor(theirs, yours),
        diagnostics: diag,
      },
      comparisonState,
      coverage: theirs && theirs.totalPages > 0 ? coverageOf(theirs) : [],
      issues,
      issuesBySeverity: theirs && theirs.totalPages > 0 ? (theirs.issuesBySeverity ?? {}) : {},
      comparison: compare(theirs, yours),
      notes,
    };
  }

  /**
   * The problems the crawl found, grouped by kind.
   *
   * Grouped rather than listed: a site with a missing meta description on 180
   * pages has one problem to fix, not 180 to read. The page count is what says
   * how big it is, and a few example URLs are what let someone check it.
   */
  async issuesFor(websiteId: string): Promise<IssueGroup[]> {
    const job = await this.prisma.crawlJob.findFirst({
      where: { websiteId, status: 'COMPLETED' },
      orderBy: { finishedAt: 'desc' },
      select: { id: true },
    });
    if (!job) return [];

    const rows = await this.prisma.issue.findMany({
      where: { crawlJobId: job.id, status: 'OPEN' },
      select: {
        issueType: true,
        severity: true,
        affectedUrl: true,
        description: true,
        recommendation: true,
        dedupKey: true,
      },
    });

    const groups = new Map<string, IssueGroup & { seen: Set<string> }>();
    for (const row of rows) {
      const key = `${row.severity}::${row.issueType}`;
      let group = groups.get(key);
      if (!group) {
        group = {
          issueType: row.issueType,
          severity: row.severity,
          pages: 0,
          description: row.description,
          recommendation: row.recommendation,
          exampleUrls: [],
          seen: new Set<string>(),
        };
        groups.set(key, group);
      }

      const dedup = row.dedupKey || `${row.affectedUrl}::${row.issueType}`;
      if (group.seen.has(dedup)) continue;
      group.seen.add(dedup);
      group.pages++;
      if (group.exampleUrls.length < EXAMPLES_PER_ISSUE) group.exampleUrls.push(row.affectedUrl);
    }

    return [...groups.values()]
      .map(({ seen: _seen, ...group }) => group)
      .sort(
        (a, b) =>
          SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity) || b.pages - a.pages,
      );
  }
}

function coverageOf(profile: SiteProfile) {
  return Object.entries(profile.byType)
    .map(([pageType, count]) => ({
      pageType,
      label: PAGE_TYPE_LABELS[pageType] ?? pageType,
      count,
      exampleUrl: profile.exampleUrlByType[pageType] ?? null,
    }))
    .sort((a, b) => b.count - a.count);
}

/** The rows that decide whether their site out-ranks the customer's. */
const COMPARISON_ROWS: Array<{
  label: string;
  whatItMeans: string;
  higherIsBetter: boolean;
  read: (profile: SiteProfile) => number | null;
}> = [
  {
    label: 'SEO health score',
    whatItMeans: "The crawler's overall verdict out of 100, from the problems it found weighted by cost.",
    higherIsBetter: true,
    read: (p) => p.healthScore,
  },
  {
    label: 'Critical problems',
    whatItMeans: 'Faults serious enough to keep a page out of search results.',
    higherIsBetter: false,
    read: (p) => issuesOf(p, 'CRITICAL'),
  },
  {
    label: 'High-priority problems',
    whatItMeans: 'Faults costing rankings on pages that are indexed.',
    higherIsBetter: false,
    read: (p) => issuesOf(p, 'HIGH'),
  },
  {
    label: 'Indexable pages',
    whatItMeans: 'Reachable, unblocked pages without a noindex tag that a crawler could read.',
    higherIsBetter: true,
    read: (p) => indexableOf(p),
  },
  {
    label: 'Service pages',
    whatItMeans: 'A page per thing sold. One page listing everything competes for nothing in particular.',
    higherIsBetter: true,
    read: (p) => countOf(p, 'SERVICE'),
  },
  {
    label: 'Location pages',
    whatItMeans: 'Pages written for one city or area — what can rank for "service + city" searches.',
    higherIsBetter: true,
    read: (p) => countOf(p, 'LOCATION'),
  },
  {
    label: 'Articles and guides',
    whatItMeans: 'Content answering what buyers ask before they buy.',
    higherIsBetter: true,
    read: (p) => countOf(p, 'BLOG'),
  },
  {
    label: 'Pages with structured data',
    whatItMeans: 'Markup stating what a page is, so search and AI answers do not have to guess.',
    higherIsBetter: true,
    read: (p) => p.pagesWithSchema,
  },
  {
    label: 'Pages missing a description',
    whatItMeans: 'Google writes its own snippet when none is given, usually a worse one.',
    higherIsBetter: false,
    read: (p) => p.pagesMissingMetaDescription,
  },
];

export function compare(theirs: SiteProfile | null, yours: SiteProfile | null): SideBySide[] {
  const theirHasReadable = Boolean(theirs && theirs.totalPages > 0);
  const yourHasReadable = Boolean(yours && yours.totalPages > 0);
  const theirDomainComparable = Boolean(
    theirHasReadable && (!theirs?.diagnostics || meetsDomainComparisonThreshold(theirs.diagnostics)),
  );
  const yourDomainComparable = Boolean(
    yourHasReadable && (!yours?.diagnostics || meetsDomainComparisonThreshold(yours.diagnostics)),
  );

  return COMPARISON_ROWS.map((row) => {
    // Never turn a 0-readable-page or blocked crawl into zeros that award "You Lead".
    const them =
      !theirHasReadable
        ? null
        : row.label === 'SEO health score' && !theirDomainComparable
          ? null
          : row.read(theirs!);
    const you =
      !yourHasReadable
        ? null
        : row.label === 'SEO health score' && !yourDomainComparable
          ? null
          : row.read(yours!);

    // Unknown, not level or "you lead". Missing figures OR coverage below the
    // domain-comparison threshold suppress leader verdicts so partial/blocked
    // crawls never claim "You Lead".
    let leader: SideBySide['leader'] = 'unknown';
    if (them != null && you != null && theirDomainComparable && yourDomainComparable) {
      if (them === you) leader = 'level';
      else if (row.higherIsBetter) leader = them > you ? 'them' : 'you';
      else leader = them < you ? 'them' : 'you';
    }

    return {
      label: row.label,
      whatItMeans: row.whatItMeans,
      higherIsBetter: row.higherIsBetter,
      them,
      you,
      leader,
    };
  });
}

/** One sentence on where this competitor's site stands against the customer's. */
export function verdictFor(theirs: SiteProfile | null, yours: SiteProfile | null): string {
  if (!theirs) return 'This competitor has not been crawled yet, so their site has not been assessed.';
  if (theirs.totalPages === 0) {
    return (
      theirs.diagnostics?.comparisonUnavailableReason ||
      `0 readable pages were retrieved from ${theirs.domain}${theirs.diagnostics?.failureSummary ? ` (${theirs.diagnostics.failureSummary})` : ''}; comparison is unavailable.`
    );
  }
  if (theirs.diagnostics && !meetsDomainComparisonThreshold(theirs.diagnostics)) {
    return (
      theirs.diagnostics.comparisonUnavailableReason ||
      `Limited coverage on ${theirs.domain} (${theirs.totalPages} readable page(s)); domain-level comparison is suppressed.`
    );
  }
  if (theirs.healthScore == null) {
    return `${theirs.totalPages} pages were crawled, but this crawl recorded no health score.`;
  }
  if (!yours || yours.totalPages === 0 || yours.healthScore == null) {
    return `${theirs.domain} scores ${theirs.healthScore} out of 100. Crawl your own site to see how that compares.`;
  }

  const gap = theirs.healthScore - yours.healthScore;
  const blockedCaveat =
    theirs.blockedPages > theirs.totalPages || yours.blockedPages > yours.totalPages
      ? ' Note: one or both crawls were heavily restricted by firewall/rate limits, so treat score differences cautiously.'
      : '';
  if (gap === 0) {
    return `${theirs.domain} and your site both score ${theirs.healthScore} out of 100.${blockedCaveat}`;
  }
  return gap > 0
    ? `${theirs.domain} scores ${theirs.healthScore} against your ${yours.healthScore} — ${gap} points ahead. The problems below are what that gap is made of.${blockedCaveat}`
    : `${theirs.domain} scores ${theirs.healthScore} against your ${yours.healthScore} — you are ${-gap} points ahead. Their coverage gaps are the better place to press.${blockedCaveat}`;
}
