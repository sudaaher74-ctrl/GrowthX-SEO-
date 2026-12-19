import { CompetitorAdapter } from './competitor.adapter';
import { PrismaService } from '../../database/prisma.service';

describe('CompetitorAdapter', () => {
  let adapter: CompetitorAdapter;
  let mockPrisma: any;

  beforeEach(() => {
    mockPrisma = {
      project: {
        findUnique: jest.fn().mockResolvedValue({ organizationId: 'org-1', name: 'Client', businessProfile: { industry: 'B2B export supplier', businessName: 'Client' }, websites: [{ domain: 'client.example' }] }),
      },
      competitorDomain: { findMany: jest.fn().mockResolvedValue([]) },
      competitorFinding: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'finding-1',
            projectId: 'proj-1',
            category: 'TECHNICAL_SEO',
            summary: 'Competitor has 50 Schema types',
            detail: 'Detailed competitor breakdown',
            sourcePlatform: 'WEBSITE',
            sourceUrl: 'https://rival.com',
            confidence: 'HIGH',
            observedAt: new Date('2026-09-15'),
          },
        ]),
      },
      contentGap: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'gap-1',
            projectId: 'proj-1',
            gapType: 'COMPETITOR_WINNING',
            title: 'Best Dental Implants Guide',
            description: 'Competitor ranks top 3 for dental implants',
            competitionLevel: 'LOW',
            opportunityScore: 82,
            confidenceScore: 85,
            effortLevel: 'MEDIUM',
            relatedKeywords: ['dental implants', 'implants cost'],
            recommendedAction: 'Publish pillar guide on dental implants',
            status: 'OPEN',
          },
        ]),
      },
    };

    adapter = new CompetitorAdapter(mockPrisma as unknown as PrismaService);
  });

  it('produces stable fingerprints across two invocations with identical inputs', async () => {
    const run1 = await adapter.collect('proj-1');
    const run2 = await adapter.collect('proj-1');

    expect(run1).toHaveLength(3);
    expect(run2).toHaveLength(3);
    expect(run1[2].fingerprint).toBe('competitor::track-rivals::proj-1');
    expect(run2[2].fingerprint).toBe(run1[2].fingerprint);

    expect(run1[0].fingerprint).toBe(run2[0].fingerprint);
    expect(run1[0].fingerprint).toBe('proj-1::COMPETITOR::TECHNICAL_SEO::competitor-has-50-schema-types');
    expect(run1[0].detailType).toBe('COMPETITOR_FINDING');

    expect(run1[1].fingerprint).toBe(run2[1].fingerprint);
    expect(run1[1].fingerprint).toBe('proj-1::COMPETITOR::CONTENT_GAP::best-dental-implants-guide');
    expect(run1[1].detailType).toBe('CONTENT_GAP');
    expect(run1[1].impact).toBe(82);
  });

  it('does not present generated competitor proposals as measured high-impact findings', async () => {
    mockPrisma.competitorDomain.findMany.mockResolvedValue([
      {
        id: 'rival-1',
        domain: 'rival.example',
        name: 'Rival Foods',
        websiteId: 'w-r1',
      },
    ]);
    mockPrisma.crawlJob = { findMany: jest.fn().mockResolvedValue([{ id: 'job-r1' }]) };
    mockPrisma.page = { count: jest.fn().mockResolvedValue(12) };

    const findings = await adapter.collect('proj-1');
    const proposals = findings.filter((finding) =>
      ['TOPIC_GAP', 'COMPARISON_GUIDE', 'SCHEMA_GAP'].includes(finding.detailType),
    );

    expect(proposals).toHaveLength(3);
    expect(proposals.every((finding) => finding.potential === 'MEDIUM')).toBe(true);
    expect(proposals.every((finding) => finding.confidence < 60 && finding.impact < 50)).toBe(true);
    expect(proposals.flatMap((finding) => finding.evidence).some((item) => /not verified|unverified|not attached/i.test(item.value))).toBe(true);
    expect(proposals.map((finding) => finding.summary).join(' ')).not.toMatch(/actively search|high commercial search demand/);
    expect(proposals.find((finding) => finding.detailType === 'SCHEMA_GAP')?.recommendedAction).not.toMatch(/AggregateRating|price badges/i);
  });

  it('does not generate competitor Action Plan items when the competitor has 0 readable crawled pages', async () => {
    mockPrisma.competitorFinding.findMany.mockResolvedValue([
      {
        id: 'finding-blocked',
        projectId: 'proj-1',
        competitorId: 'rival-blocked',
        category: 'TECHNICAL_SEO',
        summary: 'Stale finding',
        detail: 'Should be suppressed when rival has 0 readable pages',
        sourcePlatform: 'WEBSITE',
        sourceUrl: 'https://screamingfrog.co.uk',
        confidence: 'HIGH',
        observedAt: new Date('2026-12-19'),
      },
    ]);
    mockPrisma.competitorDomain.findMany.mockResolvedValue([
      {
        id: 'rival-blocked',
        domain: 'screamingfrog.co.uk',
        name: 'Screaming Frog',
        websiteId: 'w-sf',
      },
    ]);
    mockPrisma.crawlJob = { findMany: jest.fn().mockResolvedValue([{ id: 'job-sf' }]) };
    mockPrisma.page = { count: jest.fn().mockResolvedValue(0) };

    const findings = await adapter.collect('proj-1');
    const proposals = findings.filter((finding) =>
      ['TOPIC_GAP', 'COMPARISON_GUIDE', 'SCHEMA_GAP', 'COMPETITOR_FINDING'].includes(finding.detailType),
    );
    expect(proposals).toHaveLength(0);
  });
});
