import * as fs from 'fs';
import * as path from 'path';
import { computeCrawlSummary } from '../crawler/crawl-summary';
import { renderAuditExecutivePdfHtml } from './audit-report-pdf';
import type { WebsiteAuditReport } from './audit-report.service';

describe('renderAuditExecutivePdfHtml — PDF & UI consistency, scope, score suppression, and untruncated appendix', () => {
  const longAffectedUrl =
    'https://biancahome.com/collections/luxury-egyptian-cotton-king-size-bedsheets/products/bianca-signature-400tc-sateen-bedsheet-set-ivory-white';

  const makeBiancaReport = (): WebsiteAuditReport => {
    const pages = [
      ...Array.from({ length: 84 }, (_, i) => ({ url: `https://biancahome.com/p-idx-${i}`, statusCode: 200, indexability: 'INDEXABLE' })),
      ...Array.from({ length: 23 }, (_, i) => ({ url: `https://biancahome.com/p-noidx-${i}`, statusCode: 200, indexability: 'NOT_INDEXABLE' })),
      ...Array.from({ length: 65 }, (_, i) => ({ url: `https://biancahome.com/p-unk-${i}`, statusCode: 200, indexability: 'UNKNOWN' })),
      ...Array.from({ length: 1219 }, (_, i) => ({ url: `https://biancahome.com/p-blk-${i}`, statusCode: 403, blockedSuspected: i < 1218, indexability: 'UNKNOWN' })),
      ...Array.from({ length: 10 }, (_, i) => ({ url: `https://biancahome.com/p-unreach-${i}`, statusCode: 0, fetchFailed: true, indexability: 'UNKNOWN' })),
    ];
    const summary = computeCrawlSummary({
      pages,
      issues: [
        { issueType: 'FETCH_BLOCKED_SUSPECTED', severity: 'HIGH', affectedUrl: 'https://biancahome.com/p-blk-0' },
        { issueType: 'MISSING_META_DESCRIPTION', severity: 'MEDIUM', affectedUrl: longAffectedUrl },
      ],
      discoveryMetrics: {
        urlsDiscovered: 1742,
        urlsCrawled: 1401,
        duplicates: 152,
        canonicalized: 18,
        filesLinked: 1915,
      },
    });

    return {
      generatedAt: '2026-12-08T04:00:00.000Z',
      model: 'gemini-3.1-flash-lite',
      analysisError: null,
      facts: {
        site: {
          name: 'Bianca Home',
          domain: 'biancahome.com',
          crawledAt: '2026-12-07T08:00:00.000Z',
          crawlJobId: 'run-bianca-20261207',
          healthScore: summary.health.score,
          healthScoreStatus: summary.health.status,
        },
        scope: {
          crawlJobId: 'run-bianca-20261207',
          crawledAt: '2026-12-07T08:00:00.000Z',
          crawlStatus: 'PARTIAL',
          crawlerIdentity: 'Reigel Crawler (GrowthXBot — NOT verified Googlebot)',
          userAgent: 'Mozilla/5.0 Chrome/120',
          isVerifiedGooglebot: false,
          renderMode: 'static_http',
          renderedPages: 0,
          excludedUrlClasses: ['1,915 linked non-HTML files excluded before crawling'],
          searchConsoleConnected: false,
          analyticsConnected: false,
          searchConsoleState: 'NOT_CONNECTED',
          analyticsState: 'NOT_CONNECTED',
          searchConsoleDataUsed: false,
          analyticsDataUsed: false,
        },
        reconciliation: summary.reconciliation,
        health: summary.health,
        pages: {
          discovered: summary.reconciliation.discovered,
          notFetched: summary.reconciliation.notFetched,
          attempted: summary.reconciliation.attempted,
          read: summary.reconciliation.successful,
          redirected: summary.reconciliation.redirected,
          blocked: summary.reconciliation.blocked,
          broken: summary.reconciliation.errored,
          unreachable: summary.reconciliation.unreachable,
          evaluatedForMetadata: 150,
          parseOrRenderIncomplete: 0,
          slow: 0,
          averageResponseMs: 393,
          thin: 32,
          medianWords: 410,
          missingTitle: 0,
          missingDescription: 115,
          missingHeadline: 0,
          hiddenFromGoogle: 23,
          indexable: 84,
          indexabilityUnknown: 1294,
          withGoogleDetails: 150,
        },
        problemsBySeverity: { CRITICAL: 0, HIGH: 5, MEDIUM: 474, LOW: 0 },
        crawlAccessIssuesCount: 1219,
        problems: [
          {
            title: '1,219 pages could not be fetched by our audit tool (cause unconfirmed)',
            severity: 'HIGH',
            pages: 1219,
            why: 'Incomplete crawl visibility',
            action: 'Check Search Console before changing firewall settings',
            exampleUrls: ['https://biancahome.com/p-blk-0'],
            fullUrls: ['https://biancahome.com/p-blk-0', 'https://biancahome.com/p-blk-1'],
            issueType: 'FETCH_BLOCKED_SUSPECTED',
            evidence: 'HTTP 403 | Crawler: Reigel Crawler (not verified Googlebot)',
            epistemicClass: 'INFERRED',
            severityRationale: 'Incomplete crawler access limits audit coverage; does not confirm Googlebot is blocked.',
            crawlJobId: 'run-bianca-20261207',
          },
          {
            title: '115 pages are missing a meta description',
            severity: 'MEDIUM',
            pages: 115,
            why: 'Missing search description',
            action: 'Add unique descriptions',
            exampleUrls: [longAffectedUrl],
            fullUrls: [longAffectedUrl],
            issueType: 'MISSING_META_DESCRIPTION',
            evidence: 'No <meta name="description"> tag found in parsed HTTP 200 document head.',
            epistemicClass: 'OBSERVED',
            severityRationale: 'Medium: noticeable on-page optimization gap.',
            crawlJobId: 'run-bianca-20261207',
          },
        ],
        moreProblems: 0,
      },
      analysis: {
        summary: 'Reigel Crawler attempted 1,401 of 1,742 discovered URLs and read 172 pages cleanly.',
        scoreExplained: summary.health.insufficientDataReason || '',
        fixes: [
          {
            title: 'Verify 1,219 URLs our crawler could not fetch (cause unconfirmed)',
            priority: 'high',
            whatIsWrong: 'Observed: HTTP 403/429 responses to Reigel Crawler.',
            whyItMatters: 'Audit coverage is incomplete; Googlebot status is unconfirmed.',
            prerequisites: ['Check affected URLs in Google Search Console before changing firewall rules.'],
            steps: ['Inspect 5–10 affected URLs in Google Search Console URL Inspection.'],
            whoCanFix: 'developer',
            effort: 'low',
            pages: 1219,
            epistemicClass: 'RECOMMENDED',
          },
        ],
        quickWins: ['Add meta descriptions to top 10 readable collection pages.'],
        whatIsGood: ['All 172 readable pages responded with 393 ms average latency.'],
        plan: [{ week: 'Week 1', actions: ['Verify crawl status in Search Console'] }],
        dataGaps: ['Google Search Console is not connected.'],
        playbook: {
          businessAngle: 'Focus on luxury bedding product clarity.',
          possibilities: [
            {
              tier: 'conservative',
              timeframe: '30 days',
              headline: 'Cleaner search snippets on readable pages',
              expectedOutcome: 'Illustrative directional improvement after shipping unique meta descriptions.',
              assumptions: ['Assumes changes are shipped on readable collection pages and verified in Search Console.'],
              unlocksBy: ['Add meta descriptions'],
            },
          ],
          methods: [],
          roadmap90Day: [],
          readyToUseAssets: [],
        },
      },
      ideas: {
        keywords: [{ phrase: '400 tc cotton bedsheets', why: 'Matches observed product pages', usePage: null }],
        blogIdeas: [],
        model: 'gemini-3.1-flash-lite',
      },
    };
  };

  it('renders reconciled counts, scope limitations, suppressed Insufficient Data score, epistemic badges, and full untruncated URL appendix', () => {
    const html = renderAuditExecutivePdfHtml(makeBiancaReport());

    // Scope & Crawler Identity (distinguishes Reigel Crawler from verified Googlebot)
    expect(html).toContain('Audit Scope, Crawler Identity &amp; Limitations');
    expect(html).toContain('run-bianca-20261207');
    expect(html).toContain('NOT verified Googlebot');
    expect(html).toContain('Search Console: Not Connected · not used');
    expect(html).toContain('Analytics (GA4): Not Connected · not used');

    // Reconciled populations (1,219 everywhere — never 1,218 vs 1,219!)
    expect(html).toContain('1,742');
    expect(html).toContain('1,401');
    expect(html).toContain('172');
    expect(html).toContain('1,219');
    expect(html).not.toContain('1,218');
    expect(html).toContain('All Totals Reconciled');

    // Suppressed numeric score
    expect(html).toContain('Insufficient Data');
    expect(html).not.toContain('57/100');

    // All 4 epistemic classes explicitly separated
    expect(html).toContain('Observed · Measured');
    expect(html).toContain('Inferred · Unconfirmed Cause');
    expect(html).toContain('Recommended Action');
    expect(html).not.toContain('Illustrative · Not Guaranteed Forecasts');
    expect(html).not.toContain('Modeled 30 / 60 / 90-Day Growth Scenarios');
    expect(html).toContain('Illustrative · Not Measured Search Volume');

    // Prerequisite check before firewall edits
    expect(html).toContain('Verify first (Prerequisite):');
    expect(html).toContain('Google Search Console');
    expect(html).not.toMatch(/whitelist googlebot/i);

    // Full untruncated URL appendix
    expect(html).toContain('Appendix: Auditable Affected URLs &amp; Evidence');
    expect(html).toContain(longAffectedUrl);
  });

  it('publishes complete score formula, weights, and denominator when crawl coverage is sufficient', () => {
    const pages = Array.from({ length: 10 }, (_, i) => ({
      url: `https://example.com/p-${i}`,
      statusCode: 200,
      indexability: 'INDEXABLE',
    }));
    const summary = computeCrawlSummary({
      pages,
      issues: [{ issueType: 'MISSING_META_DESCRIPTION', severity: 'MEDIUM', confidence: 'CONFIRMED', affectedUrl: 'https://example.com/p-0' }],
    });
    const html = renderAuditExecutivePdfHtml({
      generatedAt: '2026-12-08T04:00:00.000Z',
      model: 'gemini-3.1-flash-lite',
      analysisError: null,
      analysis: null,
      facts: {
        site: { name: 'Example', domain: 'example.com', crawledAt: '2026-12-08T03:00:00.000Z', healthScore: summary.health.score, healthScoreStatus: 'SCORED' },
        reconciliation: summary.reconciliation,
        health: summary.health,
        pages: { read: 10, attempted: 10, broken: 0, slow: 0, averageResponseMs: 200, thin: 0, medianWords: 500, missingTitle: 0, missingDescription: 1, missingHeadline: 0, hiddenFromGoogle: 0, withGoogleDetails: 10 },
        problemsBySeverity: { CRITICAL: 0, HIGH: 0, MEDIUM: 1, LOW: 0 },
        problems: [],
        moreProblems: 0,
      },
    });

    expect(html).toContain(`Health Score Calculation &amp; Methodology (${summary.health.score}/100)`);
    expect(html).toContain('Weights:</strong> Critical=20, High=8, Medium=3, Low=1');
    expect(html).toContain('Scoring numerator / denominator:</strong> 3 capped penalty units / (10 score-eligible HTTP-response URLs × 20) = 200 max units.');
    expect(html).toContain('All 10 URLs with score-eligible HTTP responses were included in scoring.');
    expect(html).not.toContain('Insufficient Data (Numeric Score Suppressed)');
  });

  it('keeps frontend and backend crawl-summary reconciliation constants in lockstep', () => {
    const frontendSummaryPath = path.resolve(__dirname, '../../../../growthx-ai-seo/src/lib/crawl-summary.ts');
    const backendSummaryPath = path.resolve(__dirname, '../crawler/crawl-summary.ts');
    const fe = fs.readFileSync(frontendSummaryPath, 'utf-8');
    const be = fs.readFileSync(backendSummaryPath, 'utf-8');

    for (const token of [
      'MIN_SCORABLE_COVERAGE_RATIO = 0.25',
      'MIN_ATTEMPTED_FOR_COVERAGE_GATE = 10',
      'HEALTH_MAX_PENALTY_PER_URL = 20',
      "status: 'INSUFFICIENT_DATA'",
      'NON_SEO_CRAWL_OUTCOME_ISSUES',
      'CrawlPopulationReconciliation',
    ]) {
      expect(be).toContain(token);
      expect(fe).toContain(token);
    }
  });

  it('keeps frontend and backend executive PDF renderers aligned on scope, reconciliation, suppression, and URL appendix', () => {
    const frontendPdfPath = path.resolve(__dirname, '../../../../growthx-ai-seo/src/lib/audit-executive-pdf.ts');
    const backendPdfPath = path.resolve(__dirname, './audit-report-pdf.ts');
    const fe = fs.readFileSync(frontendPdfPath, 'utf-8');
    const be = fs.readFileSync(backendPdfPath, 'utf-8');

    for (const token of [
      'Audit Scope, Crawler Identity &amp; Limitations',
      'Crawl Population Reconciliation',
      'Insufficient Data (Numeric Score Suppressed)',
      'Health Score Calculation &amp; Methodology',
      'Observed · Measured',
      'Inferred · Unconfirmed Cause',
      'Illustrative · Not Measured',
      'Appendix: Auditable Affected URLs &amp; Evidence',
    ]) {
      expect(be).toContain(token);
      expect(fe).toContain(token);
    }
  });
});
