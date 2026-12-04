import { PrismaService } from '../../database/prisma.service';
import { TrafficAdapter } from './traffic.adapter';

describe('TrafficAdapter local location recommendations', () => {
  it('keeps one recommendation when a report priority repeats the same measured city gap', async () => {
    const prisma = {
      project: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'project-1',
          name: 'Sweet Lassi',
          organizationId: 'org-1',
          businessProfile: { businessName: 'Sweet Lassi', industry: 'Beverages', offerings: ['A2 milk'] },
          websites: [{ domain: 'sweetlassi.example' }],
        }),
      },
      googleReportSnapshot: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'report-1',
          report: {
            facts: {
              locationGaps: [{
                location: 'Mumbai',
                status: 'NO_CLICKS',
                sessions: 0,
                searchClicks: 0,
                searchImpressions: 42,
                matchingPages: [],
                recommendedSteps: ['Create a local landing page.'],
              }],
            },
            analysis: {
              priorities: [
                {
                  title: 'Capture missing traffic in Mumbai for Sweet Lassi (0 clicks recorded)',
                  impact: 'high',
                  effort: 'medium',
                  steps: ['Create a local landing page.'],
                },
                {
                  title: 'Review conversion tracking in Pune',
                  impact: 'medium',
                  effort: 'low',
                  steps: ['Review key events.'],
                },
              ],
            },
          },
        }),
      },
      integration: {
        findMany: jest.fn().mockResolvedValue([
          { provider: 'search_console', selectedResourceId: 'sc-property', updatedAt: new Date() },
        ]),
      },
      searchConsoleRow: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const adapter = new TrafficAdapter(prisma as unknown as PrismaService);

    const findings = await adapter.collect('project-1');
    const mumbaiFindings = findings.filter((finding) => /mumbai/i.test(finding.title));

    expect(mumbaiFindings).toHaveLength(1);
    expect(mumbaiFindings[0].fingerprint).toBe('traffic::report-location-gap::project-1::mumbai');
    expect(findings.some((finding) => /conversion tracking in Pune/i.test(finding.title))).toBe(true);
  });
});
