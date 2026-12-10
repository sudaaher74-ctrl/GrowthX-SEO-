import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { normaliseUrl } from './fingerprint.util';
import { FixClass, fixClassFor } from './fix-class';
import { impactScore } from './impact-score.util';
import { IssueCountService, OpenFinding, Severity } from './issue-count.service';
import { renderCopy } from './issue-copy';
import { clusterUrlsByTemplate, TemplateCluster } from './template-cluster.util';
import { doesGooglePropertyMatchDomain } from '../integrations/google/google-integration-state.service';

/**
 * One problem on one site, however many pages it touches.
 *
 * The unit the queue is displayed in. Before this, the dashboard's priority
 * queue showed five rows that were all the same schema defect on five product
 * URLs, and the user never learned there were 150 findings of other kinds.
 */
export interface IssueGroup {
  groupKey: string;
  issueType: string;
  category: string | null;
  /** The most severe member. A group is as urgent as its worst page. */
  severity: Severity;
  /** The least certain member. A group is as trustworthy as its weakest evidence. */
  confidence: 'CONFIRMED' | 'LIKELY' | 'ADVISORY';
  affectedCount: number;
  /** Distinct rule × normalized-URL finding occurrences. */
  findingOccurrences: number;
  /** The first five, for the collapsed row. */
  sampleUrls: string[];
  affectedUrls?: string[];
  fixTargets: Array<{ id: string; url: string }>;
  /** True only when every member can be auto-fixed. One exception makes it false. */
  aiFixAvailable: boolean;
  fixClass: FixClass;
  /** 0-100. §6 of docs/workflow/00-ARCHITECTURE.md. */
  impact: number;
  /** False when impact used the neutral stand-in because Search Console is not connected. */
  reachAvailable: boolean;
  priorityEvidence?: {
    source: 'Google Search Console';
    propertyId: string;
    metric: 'clicks';
    dateStart: string;
    dateEnd: string;
    totalClicks: number;
    affectedClicks: number;
    affectedPages: number;
    affectedPagesWithData: number;
    projectPagesWithData: number;
    sharePercent: number;
  } | null;
  firstDetectedAt: string;
  /** The highest across the group. */
  regressionCount: number;
  /**
   * Readable but still technical. The plain-language copy layer replaces these
   * three; until then they carry the engine's own description and
   * recommendation rather than anything written to sound better than it is.
   */
  title: string;
  summary: string;
  action: string;
  /** Representative crawl evidence for this finding, kept separate from impact copy. */
  evidence: string | null;
  /** CMS / URL route template clusters so teams can fix 1 template instead of hundreds of URLs. */
  templateClusters?: TemplateCluster[];
  /** Closed-loop Fix Engine status when a matching opportunity / PR / verification exists. */
  fixLoop?: {
    findingId: string | null;
    lifecycle: string;
    prUrl?: string | null;
    prNumber?: number | null;
    verifiedAt?: string | null;
  } | null;
}

export interface IssueGroupList {
  groups: IssueGroup[];
  /** Distinct normalized URLs across matching open groups, before list pagination. */
  uniqueAffectedPages: number;
  /**
   * Whether the ordering is traffic-weighted. When false, the UI says
   * "connect Search Console for traffic-weighted priority" rather than
   * presenting a confidently wrong order as if it were measured.
   */
  reachAvailable: boolean;
}

export interface IssueGroupPages {
  items: Array<{ url: string; severity: Severity; firstDetectedAt: string; regressionCount: number }>;
  nextCursor: string | null;
  total: number;
}

export interface GroupFilters {
  status?: string;
  source?: string;
  severity?: string;
  limit?: number;
  crawlJobId?: string;
}

/** Lower is less certain. The group takes its least certain member's rating. */
const CONFIDENCE_RANK: Record<string, number> = { ADVISORY: 1, LIKELY: 2, CONFIRMED: 3 };
const SEVERITY_RANK: Record<string, number> = { LOW: 1, MEDIUM: 2, HIGH: 3, CRITICAL: 4 };

const SAMPLE_SIZE = 5;
const DEFAULT_GROUP_LIMIT = 50;
const DEFAULT_PAGE_LIMIT = 100;
const MAX_PAGE_LIMIT = 500;

@Injectable()
export class IssueGroupService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly counts: IssueCountService,
  ) {}

  async groupsForProject(
    projectId: string,
    filters: GroupFilters = {},
    periodDays = 28,
    includeAllTargets = false,
  ): Promise<IssueGroupList> {
    // Findings in this module are all the website audit's. Asking for another
    // detector's findings gets an honest empty list, not the audit's findings
    // relabelled.
    if (filters.source && filters.source.toUpperCase() !== 'WEBSITE') {
      return { groups: [], uniqueAffectedPages: 0, reachAvailable: false };
    }
    // Only open findings exist in the latest crawl's queue. Anything else is a
    // history question this endpoint does not answer.
    if (filters.status && filters.status.toUpperCase() !== 'OPEN') {
      return { groups: [], uniqueAffectedPages: 0, reachAvailable: false };
    }

    const selectedCrawl = filters.crawlJobId
      ? await this.prisma.crawlJob.findFirst({ where: { id: filters.crawlJobId, website: { projectId } }, select: { id: true, websiteId: true, pagesCrawled: true, healthScore: true, finishedAt: true, createdAt: true } })
      : null;
    if (filters.crawlJobId && !selectedCrawl) return { groups: [], uniqueAffectedPages: 0, reachAvailable: false };
    const open = await this.counts.openFindings(projectId, selectedCrawl ? [selectedCrawl] : undefined);
    const members = groupBy(open, (f) => f.groupKey);
    const [reach, text, fixLoops] = await Promise.all([
      this.reachByGroup(projectId, members, periodDays),
      this.representativeText(projectId, members, filters.crawlJobId),
      this.fixLoopByIssueType(projectId),
    ]);

    const groups: IssueGroup[] = [];
    for (const [groupKey, findings] of members) {
      const group = summarise(groupKey, findings, reach.get(groupKey) ?? null, text.get(groupKey));
      if (filters.severity && group.severity !== filters.severity.toUpperCase()) continue;
      if (includeAllTargets) {
        const urlsByIdentity = new Map<string, string>();
        for (const finding of findings) {
          const identity = normaliseUrl(finding.affectedUrl);
          if (!urlsByIdentity.has(identity)) urlsByIdentity.set(identity, finding.affectedUrl);
        }
        group.affectedUrls = [...urlsByIdentity.values()].sort();
      }
      const matchedLoop = fixLoops.get(group.issueType.toUpperCase()) ?? null;
      if (matchedLoop) group.fixLoop = matchedLoop;
      groups.push(group);
    }

    // Highest impact first. On a tie, the older finding: something open for
    // three weeks should not sit below a newcomer with the same score.
    groups.sort(
      (a, b) =>
        b.impact - a.impact ||
        a.firstDetectedAt.localeCompare(b.firstDetectedAt) ||
        a.groupKey.localeCompare(b.groupKey),
    );

    const limit = clampLimit(filters.limit, DEFAULT_GROUP_LIMIT, MAX_PAGE_LIMIT);
    const uniqueAffectedPages = new Set(
      groups.flatMap((group) => (members.get(group.groupKey) ?? []).map((finding) => normaliseUrl(finding.affectedUrl))),
    ).size;
    return {
      groups: includeAllTargets ? groups : groups.slice(0, limit),
      uniqueAffectedPages,
      reachAvailable: groups.length > 0 ? groups.every((g) => g.reachAvailable) : reach.size > 0,
    };
  }

  /**
   * Every affected page of one group, paginated.
   *
   * The collapsed row shows five. A group can have thousands, and the list
   * behind "29 pages" has to be reachable in full.
   */
  async pagesForGroup(
    projectId: string,
    groupKey: string,
    limit?: number,
    cursor?: string,
  ): Promise<IssueGroupPages> {
    const open = await this.counts.openFindings(projectId);
    const members = open
      .filter((f) => f.groupKey === groupKey)
      .sort((a, b) => a.affectedUrl.localeCompare(b.affectedUrl));

    const size = clampLimit(limit, DEFAULT_PAGE_LIMIT, MAX_PAGE_LIMIT);
    const start = decodeCursor(cursor);
    const slice = members.slice(start, start + size);
    const next = start + size;

    return {
      items: slice.map((f) => ({
        url: f.affectedUrl,
        severity: f.severity,
        firstDetectedAt: f.firstDetectedAt.toISOString(),
        regressionCount: f.regressionCount,
      })),
      nextCursor: next < members.length ? encodeCursor(next) : null,
      total: members.length,
    };
  }

  /**
   * Share of the project's search impressions that lands on each group's
   * pages, 0-100. Absent entirely when Search Console has no page data for the
   * project — which the caller turns into the neutral stand-in, labelled as one.
   *
   * URLs are compared normalised. Search Console reports
   * `https://www.example.com/a` while the crawler may have recorded
   * `https://example.com/a/`; compared raw, a connected project would look as
   * though none of its problem pages ever received a single impression.
   */
  private async reachByGroup(
    projectId: string,
    members: Map<string, OpenFinding[]>,
    periodDays: number,
  ): Promise<Map<string, { share: number; evidence: NonNullable<IssueGroup['priorityEvidence']> }>> {
    const since = new Date(Date.now() - periodDays * 24 * 60 * 60 * 1000);
    const [selectedProperty, website] = await Promise.all([
      this.prisma.integration?.findFirst?.({
      where: { projectId, provider: 'search_console' },
      select: { selectedResourceId: true, selectedResourceName: true, verifiedDomainMatch: true },
      }).catch(() => null),
      this.prisma.website.findFirst({ where: { projectId }, orderBy: { createdAt: 'asc' }, select: { domain: true } }).catch(() => null),
    ]);
    if (!selectedProperty?.selectedResourceId || selectedProperty.verifiedDomainMatch === false) return new Map();
    if (selectedProperty.verifiedDomainMatch !== true && doesGooglePropertyMatchDomain('search_console', selectedProperty.selectedResourceId, selectedProperty.selectedResourceName, website?.domain) !== true) return new Map();
    const rows = await this.prisma.gscDailyMetric.groupBy({
      by: ['page'],
      where: { projectId, propertyId: selectedProperty.selectedResourceId, grain: 'PAGE', date: { gte: since }, page: { not: null } },
      _sum: { clicks: true },
      _min: { date: true },
      _max: { date: true },
    });

    const byPage = new Map<string, number>();
    let total = 0;
    let dateStart: Date | null = null;
    let dateEnd: Date | null = null;
    for (const row of rows) {
      const clicks = row._sum.clicks ?? 0;
      if (!row.page) continue;
      const key = normaliseUrl(row.page);
      byPage.set(key, (byPage.get(key) ?? 0) + clicks);
      total += clicks;
      if (row._min?.date && (!dateStart || row._min.date < dateStart)) dateStart = row._min.date;
      if (row._max?.date && (!dateEnd || row._max.date > dateEnd)) dateEnd = row._max.date;
    }

    const reach = new Map<string, { share: number; evidence: NonNullable<IssueGroup['priorityEvidence']> }>();
    if (total === 0 || !dateStart || !dateEnd) return reach;
    const projectPagesWithData = byPage.size;

    for (const [groupKey, findings] of members) {
      const pages = new Set(findings.map((f) => normaliseUrl(f.affectedUrl)));
      let clicks = 0;
      let affectedPagesWithData = 0;
      for (const page of pages) {
        if (byPage.has(page)) affectedPagesWithData++;
        clicks += byPage.get(page) ?? 0;
      }
      const share = (clicks / total) * 100;
      reach.set(groupKey, {
        share,
        evidence: {
          source: 'Google Search Console',
          propertyId: selectedProperty.selectedResourceId,
          metric: 'clicks',
          dateStart: dateStart.toISOString().slice(0, 10),
          dateEnd: dateEnd.toISOString().slice(0, 10),
          totalClicks: total,
          affectedClicks: clicks,
          affectedPages: pages.size,
          affectedPagesWithData,
          projectPagesWithData,
          sharePercent: Math.round(share * 10) / 10,
        },
      });
    }
    return reach;
  }

  /**
   * One description and recommendation per group, taken from a real row.
   *
   * These are the engine's own words. The plain-language layer will replace
   * them; until it does, a group says exactly what its findings said rather
   * than a paraphrase nobody wrote down.
   */
  private async representativeText(
    projectId: string,
    members: Map<string, OpenFinding[]>,
    crawlJobId?: string,
  ): Promise<Map<string, { summary: string; action: string; evidence: string | null }>> {
    const crawls = crawlJobId
      ? [{ id: crawlJobId }]
      : await this.counts.latestCrawls(projectId);
    if (crawls.length === 0 || members.size === 0) return new Map();

    const types = [...new Set([...members.values()].map((fs) => fs[0].issueType))];
    const rows = await this.prisma.issue.findMany({
      where: {
        crawlJobId: { in: crawls.map((c) => c.id) },
        status: 'OPEN',
        issueType: { in: types },
      },
      select: { issueType: true, description: true, recommendation: true, evidence: true },
      distinct: ['issueType'],
    });

    const byType = new Map(rows.map((r) => [r.issueType, r]));
    const text = new Map<string, { summary: string; action: string; evidence: string | null }>();
    for (const [groupKey, findings] of members) {
      const row = byType.get(findings[0].issueType);
      if (row) text.set(groupKey, { summary: row.description, action: row.recommendation, evidence: row.evidence });
    }
    return text;
  }

  private async fixLoopByIssueType(projectId: string) {
    const out = new Map<
      string,
      { findingId: string | null; lifecycle: string; prUrl?: string | null; prNumber?: number | null; verifiedAt?: string | null }
    >();
    const oppModel = (this.prisma as any).growthOpportunity;
    if (typeof oppModel?.findMany !== 'function') return out;

    try {
      const opps = await oppModel.findMany({
        where: { projectId, sourceModule: 'WEBSITE' },
        orderBy: { updatedAt: 'desc' },
        take: 100,
        select: { id: true, issueType: true, lifecycle: true, resolvedAt: true },
      });
      for (const opp of opps) {
        const key = String(opp.issueType || '').toUpperCase();
        if (!key || out.has(key)) continue;
        out.set(key, {
          findingId: opp.id,
          lifecycle: String(opp.lifecycle || 'DETECTED'),
          verifiedAt: opp.resolvedAt ? new Date(opp.resolvedAt).toISOString() : null,
        });
      }
    } catch {
      // Optional enrichment — never fail issue grouping if opportunity table is unavailable
    }
    return out;
  }
}

function summarise(
  groupKey: string,
  findings: OpenFinding[],
  reach: { share: number; evidence: NonNullable<IssueGroup['priorityEvidence']> } | null,
  text: { summary: string; action: string; evidence: string | null } | undefined,
): IssueGroup {
  const first = findings[0];
  let severity = first.severity;
  let confidence = first.confidence;
  let firstDetectedAt = first.firstDetectedAt;
  let regressionCount = 0;
  let allAutoFixable = true;

  for (const f of findings) {
    if ((SEVERITY_RANK[f.severity] ?? 0) > (SEVERITY_RANK[severity] ?? 0)) severity = f.severity;
    if ((CONFIDENCE_RANK[f.confidence] ?? 0) < (CONFIDENCE_RANK[confidence] ?? 0)) confidence = f.confidence;
    if (f.firstDetectedAt < firstDetectedAt) firstDetectedAt = f.firstDetectedAt;
    regressionCount = Math.max(regressionCount, f.regressionCount);
    allAutoFixable = allAutoFixable && f.aiFixAvailable;
  }

  const fixClass = fixClassFor(first.issueType);
  const { impact, reachAvailable } = impactScore({ severity, confidence, fixClass, reach: reach?.share ?? null });
  const urlsByIdentity = new Map<string, string>();
  for (const finding of findings) {
    const identity = normaliseUrl(finding.affectedUrl);
    if (!urlsByIdentity.has(identity)) urlsByIdentity.set(identity, finding.affectedUrl);
  }
  const urls = [...urlsByIdentity.values()].sort();

    const copy = renderCopy(first.issueType, { n: urls.length, traffic: reach?.share ?? null });

  return {
    groupKey,
    issueType: first.issueType,
    category: first.category,
    severity,
    confidence: normaliseConfidence(confidence),
    affectedCount: urls.length,
    findingOccurrences: urls.length,
    sampleUrls: urls.slice(0, SAMPLE_SIZE),
    fixTargets: allAutoFixable ? [...new Map(findings.map((f) => [normaliseUrl(f.affectedUrl), f])).values()].map(f => ({ id: f.id, url: f.affectedUrl })).sort((a, b) => a.url.localeCompare(b.url)) : [],
    aiFixAvailable: allAutoFixable,
    fixClass,
    impact,
    reachAvailable,
    priorityEvidence: reach?.evidence ?? null,
    firstDetectedAt: firstDetectedAt.toISOString(),
    regressionCount,
    title: copy.title || readableType(first.issueType),
    summary: copy.cost || text?.summary || '',
    action: copy.action || text?.action || '',
    evidence: text?.evidence ?? null,
    templateClusters: clusterUrlsByTemplate(urls),
  };
}

/** MISSING_META_DESCRIPTION -> "Missing meta description". */
export function readableType(issueType: string): string {
  const words = issueType.toLowerCase().split('_').filter(Boolean).join(' ');
  return words ? words[0].toUpperCase() + words.slice(1) : issueType;
}

function normaliseConfidence(c: string): IssueGroup['confidence'] {
  return c === 'CONFIRMED' || c === 'ADVISORY' ? c : 'LIKELY';
}

function groupBy<T>(items: T[], key: (t: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    const list = out.get(k);
    if (list) list.push(item);
    else out.set(k, [item]);
  }
  return out;
}

function clampLimit(limit: number | undefined, fallback: number, max: number): number {
  if (limit === undefined || !Number.isFinite(limit) || limit <= 0) return fallback;
  return Math.min(Math.floor(limit), max);
}

/**
 * Cursors are opaque offsets. Opaque so a client cannot build one by hand and
 * come to depend on the encoding; an offset because the list is one crawl's
 * findings, held in memory, and stable between two requests for it.
 */
function encodeCursor(offset: number): string {
  return Buffer.from(String(offset), 'utf8').toString('base64url');
}

function decodeCursor(cursor: string | undefined): number {
  if (!cursor) return 0;
  const n = parseInt(Buffer.from(cursor, 'base64url').toString('utf8'), 10);
  return Number.isFinite(n) && n > 0 ? n : 0;
}
