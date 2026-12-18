import { BadRequestException } from '@nestjs/common';
import { DiagnosisService } from './diagnosis.service';

describe('DiagnosisService', () => {
  let service: DiagnosisService;
  let prisma: any;
  let aiRouter: any;

  beforeEach(() => {
    prisma = {
      project: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'proj-1',
          name: 'milquufresh.in',
          organizationId: 'org-1',
        }),
      },
    };
    aiRouter = {
      generate: jest.fn().mockResolvedValue({
        text: JSON.stringify({
          directAnswer: 'Your site has 62 clicks and 3,111 impressions in the last 28 days.',
          measured: ['Google Search (28d): 62 clicks · 3111 impressions'],
          likelyExplanations: ['Top query milk subscription is at position 11.3 (Page 2).'],
          needsVerification: ['Conversion tracking events in GA4'],
          actions: [
            {
              title: 'Improve title & meta on subscription page',
              target: 'milquufresh.in/products',
              reason: 'Push position 11.3 onto Page 1',
              metricToMonitor: '28d Google Clicks & CTR',
              priority: 'HIGH',
              effort: 'LOW',
            },
          ],
        }),
      }),
    };
    service = new DiagnosisService(prisma, aiRouter);
  });

  it('rejects questions about another domain using selected workspace data', async () => {
    await expect(
      service.investigate('proj-1', 'Why is flipkart.com not getting clicks?'),
    ).rejects.toThrow(BadRequestException);
  });

  it('verifies search_visibility, conversion, and ai_visibility question categories', () => {
    expect(service.parseQuestion('Why do I have impressions but no clicks?').category).toBe('search_visibility');
    expect(service.parseQuestion('Why do visitors not contact me?').category).toBe('conversion');
    expect(service.parseQuestion('Why does AI mention them instead of me?').category).toBe('ai_visibility');
  });

  it('never claims GSC is disconnected when gscConnected and clicks are present', async () => {
    const res = await service.investigate('proj-1', 'Why do I have impressions but no clicks?', {
      gscConnected: true,
      gscSummary: { clicks: 62, impressions: 3111 },
      topQueries: [{ query: 'milk subscription', clicks: 4, impressions: 190, position: 11.3 }],
    });
    expect(res.evidence.some((e) => e.source === 'GSC' && e.status === 'MEASURED')).toBe(true);
    expect(res.unknowns.some((u) => u.includes('Search Console'))).toBe(false);
    expect(res.actions[0].target).toBeTruthy();
    expect(res.actions[0].metricToMonitor).toBeTruthy();
  });

  it('identifies missing data as unknowns rather than converting to zero', async () => {
    const res = await service.investigate('proj-1', 'Why did traffic drop?', {});
    expect(res.unknowns.length).toBeGreaterThan(0);
    expect(res.evidence.length).toBe(0);
  });
});
