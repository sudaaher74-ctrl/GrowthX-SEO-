import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { fingerprintFor, fingerprintScope, issueGroupKey } from '../issues/fingerprint.util';
import { canonicalUrl } from '../crawler/canonical-url';

export interface GraphNode {
  url: string;
  /** Exact BFS click depth from homepage, or null when unreachable by HTML internal links (never fabricated as 4!). */
  crawlDepth: number | null;
  /** Total incoming internal HTML anchor edges (excluding self-links, sitemap, canonical, JSON-LD). */
  inDegree: number;
  /** Distinct referring pages linking to this URL via HTML anchors. */
  uniqueReferringPages: number;
  outDegree: number;
  linkEquityScore: number;
  isOrphan: boolean;
  /** Distinguishes confirmed orphan (complete crawl) from possible orphan (partial/truncated crawl). */
  orphanClassification: 'NONE' | 'CONFIRMED_IN_SCOPE' | 'POSSIBLE_INCOMPLETE_CRAWL';
  isWeaklyLinked: boolean;
  isExcessiveDepth: boolean;
  sitemapOnly: boolean;
}

export interface InternalLinkRecommendation {
  sourceUrl: string;
  destinationUrl: string;
  suggestedAnchorText: string;
  suggestedPlacement: 'category_grid' | 'contextual_body' | 'breadcrumb' | 'related_content';
  reason: string;
}

export interface GraphAnalysisReport {
  jobId: string;
  totalNodes: number;
  totalEdges: number;
  crawlComplete: boolean;
  orphanPages: string[];
  possibleOrphanPages: string[];
  weaklyLinkedPages: string[];
  excessiveDepthPages: string[];
  recommendations: InternalLinkRecommendation[];
  nodes: GraphNode[];
}

const NON_HTML_SYNTHETIC_ANCHORS = new Set(['structured_data', 'canonical', 'pagination']);
const UTILITY_PATH_RE = /\/(?:login|signin|sign-in|register|signup|cart|checkout|account|app|admin|dashboard|privacy[-_a-z]*|terms[-_a-z]*|cookie[-_a-z]*|refund[-_a-z]*|legal|disclaimer|api)(?:\/|$)/i;

@Injectable()
export class GraphService {
  private readonly logger = new Logger(GraphService.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * Builds a true directed internal HTML link graph:
   * - Normalizes URLs scheme/www-invariantly via `canonicalUrl`
   * - Resolves redirect targets via `page.finalUrl`
   * - Excludes self-links, sitemap references, canonicals, and JSON-LD URLs from HTML in-degree
   * - Tracks unique referring pages separately from total incoming links
   * - Runs BFS from homepage (`null` depth for unreachable, never fake `4`)
   * - Runs O(V + E) iterative PageRank (replacing O(V^2 * d) nested scan)
   * - Distinguishes confirmed in-scope orphans from possible orphans on incomplete crawls
   * - Generates contextual internal-link recommendations using actual existing hub pages
   */
  async generateGraphReport(
    crawlJobId: string,
    options: { persistIssues?: boolean } = { persistIssues: true },
  ): Promise<GraphAnalysisReport> {
    let graphProjectId: string | null = null;
    let graphWebsiteId: string | null = null;
    let crawlComplete = true;
    try {
      const graphJob = await this.prisma.crawlJob.findUnique({
        where: { id: crawlJobId },
        select: {
          websiteId: true,
          pagesCrawled: true,
          pagesDiscovered: true,
          qualityDiagnostics: true,
          website: { select: { projectId: true } },
        },
      });
      graphProjectId = graphJob?.website?.projectId ?? null;
      graphWebsiteId = graphJob?.websiteId ?? null;
      const qd = graphJob?.qualityDiagnostics as Record<string, any> | null | undefined;
      const status = qd?.crawlStatus;
      if (
        status === 'PARTIAL' ||
        status === 'LIMIT_REACHED' ||
        (graphJob?.pagesDiscovered && graphJob.pagesCrawled && graphJob.pagesCrawled < graphJob.pagesDiscovered * 0.9)
      ) {
        crawlComplete = false;
      }
    } catch {
      this.logger.warn(`Could not resolve project for crawl ${crawlJobId}; graph findings will carry none.`);
    }
    const graphScope = fingerprintScope(graphProjectId, graphWebsiteId ?? crawlJobId);

    this.logger.log(`Generating directed internal link graph for Job: ${crawlJobId}`);

    const pages = await this.prisma.page.findMany({
      where: { crawlJobId },
      select: {
        id: true,
        url: true,
        finalUrl: true,
        title: true,
        statusCode: true,
        canonicalUrl: true,
        robotsMeta: true,
        indexability: true,
        pageType: true,
        discoverySource: true,
      },
    });

    if (pages.length === 0) {
      return {
        jobId: crawlJobId,
        totalNodes: 0,
        totalEdges: 0,
        crawlComplete,
        orphanPages: [],
        possibleOrphanPages: [],
        weaklyLinkedPages: [],
        excessiveDepthPages: [],
        recommendations: [],
        nodes: [],
      };
    }

    const pageMap = new Map<
      string,
      {
        id: string;
        url: string;
        title: string | null;
        depth: number | null;
        pageType: string;
        canonicalUrl: string | null;
        isNoindex: boolean;
        indexability: string;
        discoverySource: string;
      }
    >();
    const redirectResolutionMap = new Map<string, string>();

    for (const p of pages) {
      const norm = this.normalizeUrl(p.url);
      const finalNorm = p.finalUrl ? this.normalizeUrl(p.finalUrl) : norm;
      if (finalNorm && finalNorm !== norm) {
        redirectResolutionMap.set(norm, finalNorm);
      }
      const isNoindex =
        Boolean(p.robotsMeta && /(?:^|[,;\s])(?:noindex|none)(?:$|[,;\s])/i.test(p.robotsMeta)) ||
        p.indexability === 'NOT_INDEXABLE';
      pageMap.set(norm, {
        id: p.id,
        url: p.url,
        title: p.title ?? null,
        depth: null,
        pageType: p.pageType || 'OTHER',
        canonicalUrl: p.canonicalUrl,
        isNoindex,
        indexability: p.indexability || 'UNKNOWN',
        discoverySource: p.discoverySource || 'seed',
      });
    }

    // Load HTML internal hyperlinks ONLY (excluding synthetic canonical/JSON-LD/pagination rows)
    let realLinks: any[] = [];
    try {
      if (this.prisma.link?.findMany) {
        realLinks =
          (await this.prisma.link.findMany({
            where: {
              sourcePage: { crawlJobId },
              linkType: 'INTERNAL',
            },
            select: {
              sourcePage: { select: { url: true } },
              targetUrl: true,
              anchorText: true,
            },
          })) || [];
      }
    } catch {
      realLinks = [];
    }

    let rawEdges: Array<{ sourceUrl: string; targetUrl: string }> = [];
    if (realLinks.length > 0) {
      rawEdges = realLinks
        .filter((l) => !NON_HTML_SYNTHETIC_ANCHORS.has((l.anchorText || '').toLowerCase()))
        .map((l) => ({
          sourceUrl: l.sourcePage.url,
          targetUrl: l.targetUrl,
        }));
    } else {
      rawEdges = await this.prisma.internalGraph.findMany({
        where: { crawlJobId },
        select: { sourceUrl: true, targetUrl: true },
      });
    }

    const inDegreeMap = new Map<string, number>();
    const outDegreeMap = new Map<string, number>();
    const uniqueReferrersMap = new Map<string, Set<string>>();
    const uniqueOutNeighbors = new Map<string, Set<string>>();
    const incomingNeighbors = new Map<string, Set<string>>();

    for (const norm of pageMap.keys()) {
      inDegreeMap.set(norm, 0);
      outDegreeMap.set(norm, 0);
      uniqueReferrersMap.set(norm, new Set());
      uniqueOutNeighbors.set(norm, new Set());
      incomingNeighbors.set(norm, new Set());
    }

    let countedEdges = 0;
    for (const edge of rawEdges) {
      const srcNorm = this.normalizeUrl(edge.sourceUrl);
      let tgtNorm = this.normalizeUrl(edge.targetUrl);
      // Resolve 3xx redirect chain to final destination if destination was crawled
      const resolvedRedirect = redirectResolutionMap.get(tgtNorm);
      if (resolvedRedirect && pageMap.has(resolvedRedirect)) {
        tgtNorm = resolvedRedirect;
      }

      if (!pageMap.has(srcNorm) || !pageMap.has(tgtNorm)) continue;
      if (srcNorm === tgtNorm) continue; // Never count self-links as proof of discovery from another page

      countedEdges++;
      outDegreeMap.set(srcNorm, (outDegreeMap.get(srcNorm) || 0) + 1);
      inDegreeMap.set(tgtNorm, (inDegreeMap.get(tgtNorm) || 0) + 1);
      uniqueReferrersMap.get(tgtNorm)!.add(srcNorm);
      uniqueOutNeighbors.get(srcNorm)!.add(tgtNorm);
      incomingNeighbors.get(tgtNorm)!.add(srcNorm);
    }

    // BFS from Homepage (depth 0) using index pointer (O(V + E))
    const startPage = pages.find((p) => this.isRootPath(p.url)) || pages[0];
    const startNorm = this.normalizeUrl(startPage.url);
    if (startPage && pageMap.has(startNorm)) {
      const queue: Array<{ url: string; depth: number }> = [{ url: startNorm, depth: 0 }];
      const visited = new Set<string>([startNorm]);
      pageMap.get(startNorm)!.depth = 0;

      for (let head = 0; head < queue.length; head++) {
        const curr = queue[head];
        const neighbors = uniqueOutNeighbors.get(curr.url);
        if (!neighbors) continue;
        for (const nxt of neighbors) {
          if (!visited.has(nxt)) {
            visited.add(nxt);
            const nxtObj = pageMap.get(nxt);
            if (nxtObj) nxtObj.depth = curr.depth + 1;
            queue.push({ url: nxt, depth: curr.depth + 1 });
          }
        }
      }
    }

    // O(V + E) iterative PageRank (5 iterations over unique outgoing edges)
    const n = pageMap.size || 1;
    const d = 0.85;
    const equityMap = new Map<string, number>();
    for (const norm of pageMap.keys()) equityMap.set(norm, 1.0 / n);

    for (let iter = 0; iter < 5; iter++) {
      const nextEquity = new Map<string, number>();
      let danglingSum = 0;
      for (const [norm, outSet] of uniqueOutNeighbors.entries()) {
        if (outSet.size === 0) danglingSum += equityMap.get(norm) || 0;
      }
      const baseRank = (1 - d) / n + (d * danglingSum) / n;
      for (const norm of pageMap.keys()) {
        let sumIn = 0;
        const inSet = incomingNeighbors.get(norm);
        if (inSet) {
          for (const src of inSet) {
            const srcOut = uniqueOutNeighbors.get(src)?.size || 1;
            sumIn += (equityMap.get(src) || 0) / srcOut;
          }
        }
        nextEquity.set(norm, baseRank + d * sumIn);
      }
      for (const [k, v] of nextEquity.entries()) equityMap.set(k, v);
    }

    const homepageRow = pages.find((p) => this.isRootPath(p.url));
    const homepageFailed = Boolean(
      homepageRow && (homepageRow.statusCode == null || homepageRow.statusCode >= 400 || homepageRow.indexability === 'UNKNOWN'),
    );
    const suppressOrphanChecks = homepageFailed;

    const nodes: GraphNode[] = [];
    const orphanRecords: Array<{
      url: string;
      pageId: string;
      reason: string;
      severity: 'HIGH' | 'MEDIUM' | 'LOW';
      confidence: 'CONFIRMED' | 'LIKELY' | 'ADVISORY';
      classification: 'CONFIRMED_IN_SCOPE' | 'POSSIBLE_INCOMPLETE_CRAWL';
    }> = [];
    const possibleOrphanPages: string[] = [];
    const weaklyLinkedPages: string[] = [];
    const excessiveDepthPages: string[] = [];

    for (const p of pages) {
      const pNorm = this.normalizeUrl(p.url);
      const inDeg = inDegreeMap.get(pNorm) || 0;
      const uniqueRef = uniqueReferrersMap.get(pNorm)?.size || 0;
      const outDeg = outDegreeMap.get(pNorm) || 0;
      const meta = pageMap.get(pNorm);
      const depth = meta?.depth ?? null;
      const equity = equityMap.get(pNorm) != null ? parseFloat((equityMap.get(pNorm)! * n).toFixed(4)) : 1.0;

      const isRoot = this.isRootPath(p.url);
      const isUtility = this.isUtilityPage(p.url) || meta?.pageType === 'LEGAL';
      const isCanonicalizedAway = Boolean(meta?.canonicalUrl && this.normalizeUrl(meta.canonicalUrl) !== pNorm);
      const isIndexableCandidate =
        p.statusCode === 200 && !meta?.isNoindex && p.indexability !== 'UNKNOWN';
      const sitemapOnly = meta?.discoverySource === 'sitemap' && uniqueRef === 0;

      let isOrphan = false;
      let orphanClassification: GraphNode['orphanClassification'] = 'NONE';
      if (!suppressOrphanChecks && uniqueRef === 0 && !isRoot && !isUtility && !isCanonicalizedAway && isIndexableCandidate) {
        isOrphan = true;
        orphanClassification = crawlComplete ? 'CONFIRMED_IN_SCOPE' : 'POSSIBLE_INCOMPLETE_CRAWL';
        if (!crawlComplete) possibleOrphanPages.push(p.url);
        orphanRecords.push({
          url: p.url,
          pageId: p.id,
          classification: orphanClassification,
          reason:
            `Incoming internal HTML links: 0 (unique referring pages: 0) | Source pages checked: ${pages.length} | ` +
            `Crawl complete: ${crawlComplete} | Discovery: ${meta?.discoverySource ?? 'unknown'} | Canonicalized elsewhere: false`,
          severity: crawlComplete ? 'MEDIUM' : 'LOW',
          confidence: crawlComplete ? 'CONFIRMED' : 'LIKELY',
        });
      }

      const isWeaklyLinked = !isOrphan && !isRoot && !isUtility && isIndexableCandidate && uniqueRef === 1;
      if (isWeaklyLinked) weaklyLinkedPages.push(p.url);

      const isExcessiveDepth = depth !== null && depth > 3;
      if (isExcessiveDepth) excessiveDepthPages.push(p.url);

      nodes.push({
        url: p.url,
        crawlDepth: depth,
        inDegree: inDeg,
        uniqueReferringPages: uniqueRef,
        outDegree: outDeg,
        linkEquityScore: equity,
        isOrphan,
        orphanClassification,
        isWeaklyLinked,
        isExcessiveDepth,
        sitemapOnly,
      });

      if (options.persistIssues !== false) {
        this.prisma.internalGraph
          .updateMany({
            where: { crawlJobId, targetUrl: p.url },
            data: { crawlDepth: depth ?? 999, linkEquityScore: equity },
          })
          .catch(() => {});
      }
    }

    // Build concrete, evidence-grounded internal linking recommendations using actual existing hub pages
    const recommendations = this.buildInternalLinkRecommendations(
      orphanRecords.map((o) => o.url).concat(weaklyLinkedPages.slice(0, 10)),
      pages,
      nodes,
    );

    if (options.persistIssues !== false) {
      for (const orphan of orphanRecords) {
        const dedupKey = `${orphan.url}::ORPHAN_PAGE`;
        const rec = recommendations.find((r) => r.destinationUrl === orphan.url);
        const specificRec = rec
          ? `Add a contextual <a href="${orphan.url}"> link with anchor "${rec.suggestedAnchorText}" from ${rec.sourceUrl} (${rec.reason}).`
          : 'Add crawlable <a href> internal links from relevant category, hub, or related content pages.';
        try {
          const existing = await this.prisma.issue.findFirst({ where: { crawlJobId, dedupKey } });
          if (!existing) {
            await this.prisma.issue.create({
              data: {
                crawlJobId,
                projectId: graphProjectId,
                fingerprint: fingerprintFor(graphScope, 'ORPHAN_PAGE', orphan.url),
                groupKey: issueGroupKey(graphScope, 'ORPHAN_PAGE'),
                pageId: orphan.pageId,
                issueType: 'ORPHAN_PAGE',
                severity: orphan.severity,
                confidence: orphan.confidence,
                category: 'LINKS',
                affectedUrl: orphan.url,
                description:
                  orphan.classification === 'CONFIRMED_IN_SCOPE'
                    ? 'Confirmed absence of incoming internal HTML links within crawl scope.'
                    : 'Possible orphan page (0 incoming internal HTML links observed; crawl coverage was incomplete).',
                explanation:
                  'No other crawled page linked to this URL via a crawlable <a href> element. Sitemap references and JS-only click handlers do not pass standard internal link signals.',
                impact:
                  'Search engines and visitors may struggle to discover or prioritize pages with no internal HTML link pathways.',
                recommendation: specificRec,
                evidence: orphan.reason,
                dedupKey,
                status: 'OPEN',
                aiFixAvailable: true,
              },
            });
            await this.prisma.crawlJob.update({
              where: { id: crawlJobId },
              data: { issuesFound: { increment: 1 } },
            });
          }
        } catch (err) {
          this.logger.error(`Failed to record orphan page issue for ${orphan.url}`, err);
        }
      }

      for (const deepUrl of excessiveDepthPages) {
        const pObj = pages.find((p) => p.url === deepUrl);
        if (!pObj) continue;
        const measuredDepth = pageMap.get(this.normalizeUrl(deepUrl))?.depth;
        const dedupKey = `${deepUrl}::EXCESSIVE_CRAWL_DEPTH`;
        try {
          const existing = await this.prisma.issue.findFirst({ where: { crawlJobId, dedupKey } });
          if (!existing) {
            await this.prisma.issue.create({
              data: {
                crawlJobId,
                projectId: graphProjectId,
                fingerprint: fingerprintFor(graphScope, 'EXCESSIVE_CRAWL_DEPTH', deepUrl),
                groupKey: issueGroupKey(graphScope, 'EXCESSIVE_CRAWL_DEPTH'),
                pageId: pObj.id,
                issueType: 'EXCESSIVE_CRAWL_DEPTH',
                severity: 'LOW',
                confidence: 'LIKELY',
                category: 'LINKS',
                affectedUrl: deepUrl,
                description: `Page requires ${measuredDepth} clicks from the homepage to reach (internal guideline is ≤ 3).`,
                explanation: 'Deeply nested pages receive less internal link equity and slower discovery during crawls.',
                impact: 'Lower discoverability for important commercial or editorial content.',
                recommendation: 'Add direct crawlable links from relevant parent category pages, hub pages, or breadcrumbs.',
                evidence: `Measured shortest-path BFS click depth from homepage: ${measuredDepth}`,
                dedupKey,
                status: 'OPEN',
                aiFixAvailable: true,
              },
            });
            await this.prisma.crawlJob.update({
              where: { id: crawlJobId },
              data: { issuesFound: { increment: 1 } },
            });
          }
        } catch (err) {
          this.logger.error(`Failed to record excessive depth issue for ${deepUrl}`, err);
        }
      }
    }

    return {
      jobId: crawlJobId,
      totalNodes: nodes.length,
      totalEdges: countedEdges,
      crawlComplete,
      orphanPages: orphanRecords.filter((o) => o.classification === 'CONFIRMED_IN_SCOPE').map((o) => o.url),
      possibleOrphanPages,
      weaklyLinkedPages,
      excessiveDepthPages,
      recommendations,
      nodes,
    };
  }

  private buildInternalLinkRecommendations(
    targetUrls: string[],
    pages: Array<{ url: string; title: string | null; pageType: string; statusCode: number }>,
    nodes: GraphNode[],
  ): InternalLinkRecommendation[] {
    const nodeByUrl = new Map(nodes.map((n) => [n.url, n]));
    const healthyHubs = pages
      .filter((p) => p.statusCode === 200 && !this.isUtilityPage(p.url))
      .sort((a, b) => (nodeByUrl.get(b.url)?.linkEquityScore ?? 0) - (nodeByUrl.get(a.url)?.linkEquityScore ?? 0));

    const homeHub = healthyHubs.find((p) => this.isRootPath(p.url)) ?? healthyHubs[0];
    const blogHub = healthyHubs.find((p) => /\/(blog|articles|insights|news|resources)\/?$/i.test(p.url));
    const productsHub = healthyHubs.find((p) => /\/(products|shop|catalog|catalogue|collections)\/?$/i.test(p.url));
    const servicesHub = healthyHubs.find((p) => /\/(services|solutions)\/?$/i.test(p.url));

    const recs: InternalLinkRecommendation[] = [];
    for (const destUrl of Array.from(new Set(targetUrls)).slice(0, 20)) {
      const destPage = pages.find((p) => p.url === destUrl);
      const pathLower = destUrl.toLowerCase();
      let source = homeHub;
      let placement: InternalLinkRecommendation['suggestedPlacement'] = 'contextual_body';
      let reason = 'High-equity hub page within the site architecture';

      if (/\/(blog|articles|insights|news)\//.test(pathLower) && blogHub && blogHub.url !== destUrl) {
        source = blogHub;
        placement = 'related_content';
        reason = 'Existing blog/article index hub for editorial articles';
      } else if (/\/(product|products|item)\//.test(pathLower) && productsHub && productsHub.url !== destUrl) {
        source = productsHub;
        placement = 'category_grid';
        reason = 'Existing Products listing/category page (ensure product cards use crawlable <a href> links)';
      } else if (/\/(service|services|solutions)\//.test(pathLower) && servicesHub && servicesHub.url !== destUrl) {
        source = servicesHub;
        placement = 'category_grid';
        reason = 'Existing Services overview page';
      }

      if (!source || source.url === destUrl) continue;
      const slugAnchor = this.humanAnchor(destUrl, destPage?.title);
      recs.push({
        sourceUrl: source.url,
        destinationUrl: destUrl,
        suggestedAnchorText: slugAnchor,
        suggestedPlacement: placement,
        reason,
      });
    }
    return recs;
  }

  private humanAnchor(rawUrl: string, title?: string | null): string {
    if (title && title.trim().length >= 3) {
      return title.split(/[|\-–—]/)[0].trim().slice(0, 70);
    }
    try {
      const seg = new URL(rawUrl).pathname.replace(/^\/+|\/+$/g, '').split('/').pop() || 'Learn more';
      return seg.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
    } catch {
      return 'View page';
    }
  }

  private normalizeUrl(rawUrl: string): string {
    // Use scheme/www-invariant canonicalUrl so apex <-> www and http <-> https links resolve cleanly
    const canon = canonicalUrl(rawUrl);
    return canon || rawUrl.trim().toLowerCase();
  }

  private isRootPath(rawUrl: string): boolean {
    try {
      const parsed = new URL(rawUrl);
      return parsed.pathname === '/' || parsed.pathname === '';
    } catch {
      return false;
    }
  }

  private isUtilityPage(rawUrl: string): boolean {
    try {
      return UTILITY_PATH_RE.test(new URL(rawUrl).pathname);
    } catch {
      return UTILITY_PATH_RE.test(rawUrl);
    }
  }
}
