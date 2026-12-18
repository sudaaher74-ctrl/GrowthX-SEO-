import { computeCrawlSummary, summariseCoreWebVitals, computeHealth } from './crawl-summary';

describe('computeCrawlSummary', () => {
  // The contradiction on the screenshot: Technical SEO said "0 blocked" while
  // the Pages tab said "1 Blocked", from two formulas over the same rows.
  it('gives one answer for blocked, errored and unreachable', () => {
    const summary = computeCrawlSummary({
      pages: [
        { url: 'a', statusCode: 200, indexability: 'INDEXABLE' },
        { url: 'b', statusCode: 404, indexability: 'NOT_INDEXABLE' },
        { url: 'c', statusCode: 403, blockedSuspected: true, indexability: 'UNKNOWN' },
        { url: 'd', statusCode: undefined, fetchFailed: true, indexability: 'UNKNOWN' },
      ],
      issues: [],
    });

    expect(summary.successful).toBe(1);
    expect(summary.errored).toBe(1);
    expect(summary.blocked).toBe(1);
    expect(summary.unreachable).toBe(1);
    // A blocked page is not double-counted as an error.
    expect(summary.errored + summary.blocked + summary.unreachable + summary.successful).toBe(4);
  });

  it('counts a stored 0 as unreachable, not as a successful fetch', () => {
    // 0 is what the crawler writes when no origin answered.
    const summary = computeCrawlSummary({
      pages: [{ url: 'a', statusCode: 0, indexability: 'UNKNOWN' }],
      issues: [{ issueType: 'FETCH_FAILED', severity: 'CRITICAL', affectedUrl: 'a' }],
    });

    expect(summary.unreachable).toBe(1);
    expect(summary.successful).toBe(0);
    expect(summary.errored).toBe(0);
    // And it is excluded from the score: our network failure is not their defect.
    expect(summary.health.pagesExcluded).toBe(1);
    expect(summary.health.totalPenalty).toBe(0);
  });

  it('treats HTTP 403 as fetch-refused/unassessed (UNKNOWN indexability) while reading stored indexability on non-blocked 404/200 rows', () => {
    const summary = computeCrawlSummary({
      pages: [
        { url: 'a', statusCode: 403, indexability: 'INDEXABLE' },
        { url: 'b', statusCode: 404, indexability: 'INDEXABLE' },
      ],
      issues: [],
    });

    // 403 is always fetch-refused -> indexability UNKNOWN (never leaks into 1218 vs 1219 split)
    expect(summary.blocked).toBe(1);
    expect(summary.errored).toBe(1);
    expect(summary.indexable).toBe(1);
    expect(summary.indexabilityUnknown).toBe(1);
    expect(summary.nonIndexable).toBe(0);
  });

  it('counts unknown indexability apart from non-indexable', () => {
    const summary = computeCrawlSummary({
      pages: [
        { url: 'a', statusCode: 200, indexability: 'UNKNOWN' },
        { url: 'b', statusCode: 200, indexability: 'NOT_INDEXABLE' },
      ],
      issues: [],
    });

    expect(summary.indexabilityUnknown).toBe(1);
    expect(summary.nonIndexable).toBe(1);
  });

  it('counts pages by how they were discovered', () => {
    const summary = computeCrawlSummary({
      pages: [
        { url: 'a', statusCode: 200, discoverySource: 'sitemap' },
        { url: 'b', statusCode: 200, discoverySource: 'link' },
        { url: 'c', statusCode: 200, discoverySource: 'link' },
        { url: 'd', statusCode: 200, discoverySource: 'bundle' },
      ],
      issues: [],
    });

    expect(summary.bySource).toEqual({ sitemap: 1, link: 2, bundle: 1 });
  });
});

describe('summariseCoreWebVitals', () => {
  // The previous rule scored a missing metric as passing.
  it('says "No data" rather than "Good" when nothing was measured', () => {
    const cwv = summariseCoreWebVitals([]);

    expect(cwv.status).toBe('No data');
    expect(cwv.lcpMs).toBeNull();
    expect(cwv.pagesMeasured).toBe(0);
  });

  it('says "No data" for rows that exist but hold no metrics', () => {
    expect(summariseCoreWebVitals([{ lcpMs: null, inpMs: null, clsScore: null }]).status).toBe('No data');
  });

  it('grades real measurements', () => {
    expect(summariseCoreWebVitals([{ lcpMs: 1800, inpMs: 90, clsScore: 0.02 }]).status).toBe('Good');
    expect(summariseCoreWebVitals([{ lcpMs: 3200 }]).status).toBe('Needs Work');
    expect(summariseCoreWebVitals([{ lcpMs: 5200 }]).status).toBe('Poor');
    expect(summariseCoreWebVitals([{ clsScore: 0.4 }]).status).toBe('Poor');
  });
});

describe('computeHealth', () => {
  it('caps correlated MilQuuFresh head-template symptoms per URL', () => {
    const issues = ['DUPLICATE_TITLE', 'MULTIPLE_TITLE_TAGS', 'MULTIPLE_META_DESCRIPTIONS'].map(issueType => ({
      issueType, severity: 'MEDIUM', affectedUrl: 'https://milquufresh.in/products/milk',
    }));
    const result = computeHealth(issues, 1, 0);
    expect(result.totalPenalty).toBe(3);
    expect(result.penalties.find(row => row.severity === 'MEDIUM')?.count).toBe(3);
    expect(result.formula).toContain('capped at 3');
  });
  it('shows what subtracted what', () => {
    const health = computeHealth(
      [
        { issueType: 'A', severity: 'CRITICAL', affectedUrl: 'p1' },
        { issueType: 'B', severity: 'MEDIUM', affectedUrl: 'p2' },
      ],
      10,
      0,
    );

    expect(health.penalties.find((p) => p.severity === 'CRITICAL')).toEqual({
      severity: 'CRITICAL',
      count: 1,
      penalty: 20,
      normalizedPoints: 10,
    });
    expect(health.penalties.find((p) => p.severity === 'MEDIUM')).toEqual({
      severity: 'MEDIUM',
      count: 1,
      penalty: 3,
      normalizedPoints: 1.5,
    });
    expect(health.totalPenalty).toBe(23);
    expect(health.score).toBe(89);
  });

  it('allows health score to reach 0 when 100% of pages have critical errors', () => {
    const allDead = Array.from({ length: 10 }, (_, i) => ({ issueType: '500_ERROR', severity: 'CRITICAL', affectedUrl: `p${i}` }));
    expect(computeHealth(allDead, 10, 0).score).toBe(0);
  });

  it('caps one broken page so it cannot sink the whole site', () => {
    const many = Array.from({ length: 10 }, (_, i) => ({ issueType: `T${i}`, severity: 'CRITICAL', affectedUrl: 'same-page' }));

    expect(computeHealth(many, 10, 0).totalPenalty).toBe(20);
  });

  it('deduplicates one rule and URL across protocol, www, slash, and tracking variants', () => {
    const result = computeHealth([
      { issueType: 'MISSING_TITLE', severity: 'HIGH', affectedUrl: 'http://www.example.com/page/?utm_source=mail' },
      { issueType: 'MISSING_TITLE', severity: 'HIGH', affectedUrl: 'https://example.com/page' },
    ], 1, 0);
    expect(result.penalties.find((row) => row.severity === 'HIGH')).toMatchObject({ count: 1, penalty: 8 });
    expect(result.totalPenalty).toBe(8);
  });

  it('excludes pages we could not fetch, and says so', () => {
    const summary = computeCrawlSummary({
      pages: [
        { url: 'ok', statusCode: 200 },
        { url: 'dead', statusCode: undefined, fetchFailed: true },
      ],
      issues: [
        { issueType: 'FETCH_FAILED', severity: 'CRITICAL', affectedUrl: 'dead' },
        { issueType: 'MISSING_H1', severity: 'HIGH', affectedUrl: 'ok' },
      ],
    });

    expect(summary.health.pagesExcluded).toBe(1);
    expect(summary.health.note).toContain('not counted as SEO defects');
    // Only the finding on the page we actually read counts.
    expect(summary.health.totalPenalty).toBe(8);
  });

  it('suppresses score as INSUFFICIENT_DATA on 0 pages and never returns NaN or negative score', () => {
    const empty = computeHealth([], 0, 0);
    expect(empty.score).toBeNull();
    expect(empty.status).toBe('INSUFFICIENT_DATA');
    expect(empty.insufficientDataReason).toMatch(/No pages/i);

    const huge = Array.from({ length: 500 }, (_, i) => ({ issueType: 'T', severity: 'CRITICAL', affectedUrl: `p${i}` }));
    expect(computeHealth(huge, 1, 0).score).toBe(0);
  });

  it('reconciles all Bianca Home-scale populations (discovered > attempted > readable) and suppresses score when readable coverage < 25%', () => {
    const pages = [
      ...Array.from({ length: 84 }, (_, i) => ({ url: `https://biancahome.com/p-idx-${i}`, statusCode: 200, indexability: 'INDEXABLE' })),
      ...Array.from({ length: 23 }, (_, i) => ({ url: `https://biancahome.com/p-noidx-${i}`, statusCode: 200, indexability: 'NOT_INDEXABLE' })),
      ...Array.from({ length: 65 }, (_, i) => ({ url: `https://biancahome.com/p-unk-${i}`, statusCode: 200, indexability: 'UNKNOWN' })),
      // 1,218 with blockedSuspected=true + 1 HTTP 403 with blockedSuspected=false -> MUST reconcile to 1,219 blocked, 0 errored!
      ...Array.from({ length: 1218 }, (_, i) => ({ url: `https://biancahome.com/p-blk-${i}`, statusCode: 403, blockedSuspected: true, indexability: 'UNKNOWN' })),
      { url: 'https://biancahome.com/p-blk-edge', statusCode: 403, blockedSuspected: false, indexability: 'UNKNOWN' },
      ...Array.from({ length: 10 }, (_, i) => ({ url: `https://biancahome.com/p-unreach-${i}`, statusCode: 0, fetchFailed: true, indexability: 'UNKNOWN' })),
    ];

    const summary = computeCrawlSummary({
      pages,
      issues: [
        { issueType: 'FETCH_BLOCKED_SUSPECTED', severity: 'HIGH', affectedUrl: 'https://biancahome.com/p-blk-0' },
        { issueType: 'MISSING_META_DESCRIPTION', severity: 'MEDIUM', affectedUrl: 'https://biancahome.com/p-idx-0' },
      ],
      discoveryMetrics: {
        urlsDiscovered: 1742,
        urlsCrawled: 1401,
        duplicates: 152,
        canonicalized: 18,
        filesLinked: 1915,
      },
    });

    const r = summary.reconciliation;
    expect(r.discovered).toBe(1742);
    expect(r.attempted).toBe(1401);
    expect(r.notFetched).toBe(341);
    expect(r.successful).toBe(172);
    expect(r.blocked).toBe(1219);
    expect(r.errored).toBe(0);
    expect(r.unreachable).toBe(10);
    expect(r.successful + r.redirected + r.blocked + r.errored + r.unreachable).toBe(r.attempted);
    expect(r.attempted + r.notFetched).toBe(r.discovered);
    expect(r.indexable + r.nonIndexable + r.indexabilityUnknown).toBe(r.attempted);
    expect(r.attemptedReconciles).toBe(true);
    expect(r.discoveryReconciles).toBe(true);
    expect(r.indexabilityReconciles).toBe(true);

    // Indexability percentage is over assessed pages (84 / 107 = 79%), NOT 84 / 1401 = 6%!
    expect(summary.indexableAssessed).toBe(107);
    expect(summary.indexablePercent).toBe(79);

    // Score is suppressed because only 172/1401 (12%) were readable (< 25% minimum sample)
    expect(summary.health.status).toBe('INSUFFICIENT_DATA');
    expect(summary.health.score).toBeNull();
    expect(summary.health.pagesScored).toBe(172);
    expect(summary.health.pagesExcluded).toBe(1229);
    expect(summary.health.insufficientDataReason).toMatch(/172.*1,401.*12%/);
  });

  it('keeps non-firewall transport/HTTP errors cleanly separate from fetch-refused outcomes and publishes transparent score math', () => {
    const pages = [
      ...Array.from({ length: 8 }, (_, i) => ({ url: `https://example.com/ok-${i}`, statusCode: 200, indexability: 'INDEXABLE' })),
      { url: 'https://example.com/not-found', statusCode: 404, indexability: 'NOT_INDEXABLE' },
      { url: 'https://example.com/server-err', statusCode: 500, indexability: 'NOT_INDEXABLE' },
      { url: 'https://example.com/dns-timeout', statusCode: 0, fetchFailed: true, indexability: 'UNKNOWN' },
    ];
    const summary = computeCrawlSummary({
      pages,
      issues: [
        { issueType: 'BROKEN_LINK_4XX', severity: 'HIGH', confidence: 'CONFIRMED', affectedUrl: 'https://example.com/not-found' },
        { issueType: 'SERVER_ERROR_5XX', severity: 'CRITICAL', confidence: 'CONFIRMED', affectedUrl: 'https://example.com/server-err' },
        { issueType: 'FETCH_FAILED', severity: 'CRITICAL', confidence: 'CONFIRMED', affectedUrl: 'https://example.com/dns-timeout' },
      ],
    });

    expect(summary.blocked).toBe(0);
    expect(summary.errored).toBe(2);
    expect(summary.unreachable).toBe(1);
    expect(summary.health.status).toBe('SCORED');
    expect(summary.health.pagesScored).toBe(10); // 8 OK + 2 HTTP errors
    expect(summary.health.pagesExcluded).toBe(1); // 1 DNS timeout
    expect(summary.health.totalPenalty).toBe(28); // 20 (CRITICAL) + 8 (HIGH); FETCH_FAILED excluded
    expect(summary.health.score).toBe(86); // 100 - (28 / 200) * 100 = 86
    expect(summary.health.formula).toContain('pagesScored');
    expect(summary.health.weights.CRITICAL).toBe(20);
    const sumNorm = summary.health.penalties.reduce((s, p) => s + p.normalizedPoints, 0);
    expect(Math.round(100 - sumNorm)).toBe(summary.health.score);
  });

  it('keeps the existing score denominator while separating readable coverage from 3xx response outcomes', () => {
    const summary = computeCrawlSummary({
      pages: [
        ...Array.from({ length: 12 }, (_, i) => ({ url: `https://aiva.test/page-${i}`, statusCode: 200 })),
        ...Array.from({ length: 23 }, (_, i) => ({ url: `https://aiva.test/redirect-${i}`, statusCode: 301 })),
      ],
      issues: [{ issueType: 'MISSING_TITLE', severity: 'HIGH', affectedUrl: 'https://aiva.test/page-0' }],
      discoveryMetrics: { urlsDiscovered: 43, urlsCrawled: 35 },
    });

    expect(summary.health.pagesScored).toBe(35);
    expect(summary.health.pagesAttempted).toBe(35);
    expect(summary.health.coverageRatio).toBe(1);
    expect(summary.successful).toBe(12);
    expect(summary.redirected).toBe(23);
    expect(summary.readableCoveragePercent).toBe(28); // 12 readable 2xx pages / 43 discovered; redirects stay separate
    expect(summary.health.score).toBe(99); // denominator stays unchanged by this reporting fix
  });
});
