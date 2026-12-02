import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { FindingAdapter, NormalisedFinding } from '../opportunities/finding-adapter.interface';

function hostOf(urlStr: string): string {
  try {
    return new URL(urlStr).hostname.replace(/^www\./, '');
  } catch {
    return urlStr;
  }
}

@Injectable()
export class BacklinksAdapter implements FindingAdapter {
  private readonly logger = new Logger(BacklinksAdapter.name);
  readonly source = 'BACKLINKS' as const;

  constructor(private readonly prisma: PrismaService) {}

  async collect(projectId: string): Promise<NormalisedFinding[]> {
    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      include: {
        websites: { select: { domain: true }, take: 1 },
      },
    });

    if (!project) return [];

    const organizationId = project.organizationId;
    const domain = project.websites[0]?.domain || project.name || 'your website';
    const findings: NormalisedFinding[] = [];

    // 1. Monitored backlink sources & competitor candidate links
    const sources = await this.prisma.backlinkSource.findMany({
      where: { projectId },
      include: {
        links: true,
        recommendation: { select: { analysis: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });

    const seenFingerprints = new Set<string>();

    for (const source of sources) {
      const compLinks = source.links.filter((l) => l.targetKind === 'COMPETITOR');
      const lostLinks = source.links.filter((l) => l.status === 'LOST');
      const sourceHost = hostOf(source.sourceUrl);

      // A. Publisher recommends competitors but not the customer
      if (compLinks.length > 0) {
        const compHosts = [...new Set(compLinks.map((l) => l.targetHost || hostOf(l.targetUrl)))];
        const fp = `backlink::candidate-publisher::${source.id}`;
        if (!seenFingerprints.has(fp)) {
          seenFingerprints.add(fp);
          findings.push({
            projectId,
            organizationId,
            fingerprint: fp,
            source: 'BACKLINKS',
            category: 'SEO',
            title: `Editorial opportunity: ${sourceHost} links to competitors but not you`,
            summary: `This publisher covers your market and currently links to competitors (${compHosts.slice(0, 3).join(', ')}). Your site is not featured yet.`,
            recommendedAction: `Review editorial guidelines for ${source.sourceUrl} and pitch your business or product listing to the editor.`,
            evidence: [
              { label: 'Publisher URL', value: source.sourceUrl, source: 'Backlink Intelligence' },
              { label: 'Competitors Featured', value: compHosts.join(', '), source: 'Competitor Link Observation' },
              { label: 'Opportunity Type', value: 'High-fit editorial inclusion', source: 'Recommendation Engine' },
            ],
            potential: 'HIGH',
            effort: 'MEDIUM',
            confidence: 88,
            impact: 80,
            fixClass: 'MANUAL',
            affectedPages: [source.sourceUrl],
            affectedCount: 1,
            detailType: 'BACKLINK_OPPORTUNITY',
            detailRef: source.id,
          });
        }
      }

      // B. Lost backlinks that can be reclaimed
      for (const link of lostLinks) {
        const fp = `backlink::lost-link::${link.id}`;
        if (!seenFingerprints.has(fp)) {
          seenFingerprints.add(fp);
          findings.push({
            projectId,
            organizationId,
            fingerprint: fp,
            source: 'BACKLINKS',
            category: 'SEO',
            title: `Reclaim lost backlink from ${sourceHost}`,
            summary: `A previously verified backlink pointing to ${link.targetUrl} is no longer detected on ${source.sourceUrl}.`,
            recommendedAction: `Check if your target page URL changed (set up a 301 permanent redirect) or contact the site owner to restore the link.`,
            evidence: [
              { label: 'Referring Source', value: source.sourceUrl, source: 'Backlink Observation' },
              { label: 'Destination URL', value: link.targetUrl, source: 'Backlink Monitor' },
              { label: 'Link Status', value: 'Lost / Link absent in recent sweep', source: 'Crawler Verification' },
            ],
            potential: 'HIGH',
            effort: 'LOW',
            confidence: 90,
            impact: 75,
            fixClass: 'MANUAL',
            affectedPages: [link.targetUrl],
            affectedCount: 1,
            detailType: 'LOST_BACKLINK',
            detailRef: link.id,
          });
        }
      }
    }

    return findings;
  }
}
