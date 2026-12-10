/**
 * Boardroom Executive HTML → PDF Renderer for Website Audit Reports.
 *
 * Uses the exact same reconciled metrics, scope disclosures, score transparency /
 * suppression rules, epistemic labels (Observed / Inferred / Recommended / Illustrative),
 * and full un-truncated affected URL appendix as the web dashboard.
 */
import type { WebsiteAuditReport } from './audit-report.service';
import {
  ExecutivePdfWhiteLabel,
  escHtml,
  fmtNum,
  renderBusinessContextHtml,
  renderFourWeekPlanHtml,
  renderKpiCards,
  renderPlaybookHtml,
  wrapExecutiveDocument,
} from '../report-context/executive-pdf-chrome';

function auditGrade(
  score: number | null,
  status?: 'SCORED' | 'INSUFFICIENT_DATA',
  criticalCount = 0,
  opts?: { coveragePct?: number | null; homepageFailed?: boolean; nonIndexablePct?: number | null },
): { letter: string; label: string } {
  if (status === 'INSUFFICIENT_DATA' || score == null) {
    return { letter: 'N/A', label: 'Insufficient Data' };
  }
  if (opts?.homepageFailed || (opts?.coveragePct != null && opts.coveragePct < 90)) {
    return {
      letter: 'Incomplete',
      label: opts?.homepageFailed
        ? 'Incomplete Crawl (Homepage Unreachable) — Grade Withheld'
        : `Incomplete Crawl (${opts.coveragePct}% coverage) — Grade Withheld`,
    };
  }
  const highNonIndexable = opts?.nonIndexablePct != null && opts.nonIndexablePct > 0.1;
  if (score >= 90 && !highNonIndexable) return { letter: 'A+', label: `${score}/100 · Excellent` };
  if (score >= 80 && !highNonIndexable) return { letter: 'A', label: `${score}/100 · Healthy` };
  if (score >= 65 && !highNonIndexable) {
    return {
      letter: 'B',
      label: `${score}/100 · Fixable Gaps`,
    };
  }
  if (score >= 50 || highNonIndexable) {
    return {
      letter: 'C',
      label: highNonIndexable
        ? `${score}/100 · Indexability Signals Need Review (>10% non-indexable)`
        : `${score}/100 · Needs Attention`,
    };
  }
  return {
    letter: 'D',
    label: criticalCount > 0 ? `${score}/100 · Critical Fixes` : `${score}/100 · Major Improvements Needed`,
  };
}

function epistemicBadge(kind: 'OBSERVED' | 'INFERRED' | 'RECOMMENDED' | 'ILLUSTRATIVE'): string {
  const styles: Record<string, string> = {
    OBSERVED: 'background:rgb(236,253,245);color:rgb(4,120,87);border:1px solid rgb(167,243,208);',
    INFERRED: 'background:rgb(255,251,235);color:rgb(180,83,9);border:1px solid rgb(253,230,138);',
    RECOMMENDED: 'background:rgb(238,242,255);color:rgb(67,56,202);border:1px solid rgb(199,210,254);',
    ILLUSTRATIVE: 'background:rgb(241,245,249);color:rgb(71,85,105);border:1px solid rgb(203,213,225);',
  };
  const labels: Record<string, string> = {
    OBSERVED: 'Observed · Measured',
    INFERRED: 'Inferred · Unconfirmed Cause',
    RECOMMENDED: 'Recommended Action',
    ILLUSTRATIVE: 'Illustrative · Not Measured',
  };
  return `<span class="badge" style="${styles[kind]}">${labels[kind]}</span>`;
}

function renderAuditScopeHtml(report: WebsiteAuditReport): string {
  const { facts } = report;
  const s = facts.scope;
  const r = facts.reconciliation;
  if (!s && !r) return '';

  const gscLabel = s?.searchConsoleState === 'NOT_CONNECTED' ? 'Not Connected' : (s?.searchConsoleState ?? 'UNAVAILABLE');
  const ga4Label = s?.analyticsState === 'NOT_CONNECTED' ? 'Not Connected' : (s?.analyticsState ?? 'UNAVAILABLE');
  const gscBadge = `<span class="badge ${s?.searchConsoleState === 'DATA_AVAILABLE' ? 'badge-emerald' : 'badge-amber'}">Search Console: ${escHtml(gscLabel)} · ${s?.searchConsoleDataUsed ? 'used for priority' : 'not used'}</span>`;
  const ga4Badge = `<span class="badge ${s?.analyticsState === 'DATA_AVAILABLE' ? 'badge-emerald' : 'badge-amber'}">Analytics (GA4): ${escHtml(ga4Label)} · ${s?.analyticsDataUsed ? 'used' : 'not used'}</span>`;

  const scopeRows = s
    ? `
      <div class="grid-2" style="margin-top:6px;">
        <div style="font-size:10.5px;color:rgb(30,41,59);">
          <div><strong>Crawl Run ID:</strong> <code>${escHtml(s.crawlJobId ?? 'Not recorded')}</code></div>
          <div><strong>Crawl Completed:</strong> ${escHtml(s.crawledAt ? s.crawledAt.replace('T', ' ').slice(0, 19) + ' UTC' : 'Not recorded')}</div>
          <div><strong>Crawler Identity:</strong> ${escHtml(s.crawlerIdentity)}</div>
          <div><strong>Render Mode:</strong> ${escHtml(s.renderMode.replace(/_/g, ' '))}${s.renderedPages > 0 ? ` (${fmtNum(s.renderedPages)} JS-rendered pages)` : ''}</div>
        </div>
        <div style="font-size:10.5px;color:rgb(30,41,59);">
          <div style="margin-bottom:4px;display:flex;gap:4px;flex-wrap:wrap;">${gscBadge} ${ga4Badge}</div>
          <div><strong>Important Limitation:</strong> This crawl was executed by Reigel's crawler — <strong>not verified Googlebot</strong>. Fetch refusals do not confirm Googlebot is blocked, and rankings, traffic, or Google indexation are unmeasured unless Search Console / Analytics are connected.</div>
        </div>
      </div>
      ${
        s.excludedUrlClasses.length > 0
          ? `<div style="margin-top:8px;padding-top:6px;border-top:1px solid rgb(226,232,240);font-size:10px;color:rgb(71,85,105);">
              <strong>Excluded URL classes:</strong> ${s.excludedUrlClasses.map(escHtml).join(' · ')}
            </div>`
          : ''
      }`
    : '';

  const reconciliationTable = r
    ? `
      <div style="margin-top:10px;padding-top:8px;border-top:1px solid rgb(226,232,240);">
        <div class="spec-title" style="margin-bottom:6px;">Crawl Population Reconciliation (Single Crawl Run · ${r.attemptedReconciles && r.discoveryReconciles && r.indexabilityReconciles ? 'All Totals Reconciled' : 'Partial View'})</div>
        <table class="data-table" style="margin:0;">
          <thead>
            <tr>
              <th>Population</th>
              <th class="num">Count</th>
              <th>Definition &amp; Reconciliation Rule</th>
            </tr>
          </thead>
          <tbody>
            <tr><td><strong>Discovered URLs</strong></td><td class="num"><strong>${fmtNum(r.discovered)}</strong></td><td>Unique crawlable page URLs found via sitemap, homepage, and links (${fmtNum(r.attempted)} attempted + ${fmtNum(r.notFetched)} not fetched).</td></tr>
            <tr><td>Not Fetched</td><td class="num">${fmtNum(r.notFetched)}</td><td>Discovered URLs not requested during this run (queue limit, depth cap, or exclusions).</td></tr>
            <tr><td><strong>Attempted URLs</strong></td><td class="num"><strong>${fmtNum(r.attempted)}</strong></td><td>Exact partition: ${fmtNum(r.successful)} OK + ${fmtNum(r.redirected)} redirected + ${fmtNum(r.blocked)} fetch-refused + ${fmtNum(r.errored)} HTTP errors + ${fmtNum(r.unreachable)} unreachable = ${fmtNum(r.attempted)}.</td></tr>
            <tr><td>Successful (2xx readable)</td><td class="num">${fmtNum(r.successful)}</td><td>Non-blocked HTTP 2xx pages fetched and available for content/SEO checks.</td></tr>
            <tr><td>Redirected (3xx)</td><td class="num">${fmtNum(r.redirected)}</td><td>URLs whose final crawl response was HTTP 3xx.</td></tr>
            <tr><td>Fetch Refused / Rate-Limited (Unconfirmed Cause)</td><td class="num">${fmtNum(r.blocked)}</td><td>HTTP 401/403/429 or challenge response to Reigel Crawler; excluded from SEO score. Cause not confirmed as firewall or Googlebot block.</td></tr>
            <tr><td>Confirmed HTTP Errors (4xx/5xx)</td><td class="num">${fmtNum(r.errored)}</td><td>Non-refusal HTTP 4xx/5xx errors (e.g., 404 Not Found, 410 Gone, 500/502/503).</td></tr>
            <tr><td>Unreachable (No HTTP Response)</td><td class="num">${fmtNum(r.unreachable)}</td><td>DNS, TLS, timeout, or transport errors; excluded from SEO score.</td></tr>
            <tr><td>Indexability Signals (Assessed vs Unknown)</td><td class="num">${fmtNum(r.indexable)} / ${fmtNum(r.indexableAssessed)}</td><td>${fmtNum(r.indexable)} indexable + ${fmtNum(r.nonIndexable)} non-indexable + ${fmtNum(r.indexabilityUnknown)} unknown = ${fmtNum(r.attempted)} attempted. Verify Google indexing in Search Console.</td></tr>
            <tr><td>Deduplicated / Canonicalized / Excluded Files</td><td class="num">${fmtNum(r.deduplicated)} / ${fmtNum(r.canonicalized)} / ${fmtNum(r.excludedFiles)}</td><td>Duplicate URL references collapsed (${fmtNum(r.deduplicated)}), crawled pages canonicalized elsewhere (${fmtNum(r.canonicalized)}), linked non-HTML files excluded (${fmtNum(r.excludedFiles)}).</td></tr>
          </tbody>
        </table>
        ${r.reconciliationNote ? `<p style="margin:6px 0 0;font-size:9.5px;color:rgb(71,85,105);">${escHtml(r.reconciliationNote)}</p>` : ''}
      </div>`
    : '';

  return `
    <div class="card" style="border-left:4px solid rgb(15,23,42);background:rgb(248,250,252);">
      <div class="card-head" style="margin-bottom:4px;">
        <div class="card-title" style="font-size:12.5px;">Audit Scope, Crawler Identity &amp; Limitations</div>
        ${epistemicBadge('OBSERVED')}
      </div>
      ${scopeRows}
      ${reconciliationTable}
    </div>`;
}

function renderScoreMethodologyHtml(report: WebsiteAuditReport): string {
  const h = report.facts.health;
  if (!h) return '';

  if (h.status === 'INSUFFICIENT_DATA') {
    return `
      <div class="card" style="border-left:4px solid rgb(245,158,11);background:rgb(255,251,235);">
        <div class="card-head" style="margin-bottom:4px;">
          <div class="card-title" style="font-size:12.5px;">Health Score: Insufficient Data (Numeric Score Suppressed)</div>
          ${epistemicBadge('OBSERVED')}
        </div>
        <p class="body-p" style="margin:2px 0 6px;">${escHtml(h.insufficientDataReason || h.note)}</p>
        <div style="font-size:10px;color:rgb(71,85,105);">
          <strong>Suppression Rule:</strong> When fewer than 25% of attempted URLs have a score-eligible HTTP response (2xx, 3xx, or confirmed 4xx/5xx) on crawls of 10+ URLs, or no URLs are score-eligible, Reigel suppresses the 0–100 score instead of publishing a misleading rating.
          <strong>Scoring Formula (when eligible):</strong> <code>${escHtml(h.formula)}</code> · Weights: Critical=${h.weights.CRITICAL}, High=${h.weights.HIGH}, Medium=${h.weights.MEDIUM}, Low=${h.weights.LOW} · Confidence: Confirmed=${h.confidenceMultipliers.CONFIRMED}x, Likely=${h.confidenceMultipliers.LIKELY}x, Advisory=${h.confidenceMultipliers.ADVISORY}x · Per-URL cap=${h.maxPenaltyPerUrl}.
        </div>
      </div>`;
  }

  const penaltyRows = h.penalties
    .map(
      (p) =>
        `<tr><td>${escHtml(p.severity)}</td><td class="num">${fmtNum(p.count)}</td><td class="num">${p.penalty.toFixed(1)}</td><td class="num">-${p.normalizedPoints.toFixed(1)} pts</td></tr>`,
    )
    .join('');

  return `
    <div class="card">
      <div class="card-head" style="margin-bottom:4px;">
        <div class="card-title" style="font-size:12.5px;">Health Score Calculation &amp; Methodology (${h.score}/100)</div>
        ${epistemicBadge('OBSERVED')}
      </div>
      <p style="margin:2px 0 6px;font-size:10.5px;color:rgb(51,65,85);">
        <strong>Formula:</strong> <code>${escHtml(h.formula)}</code><br/>
        <strong>Scoring numerator / denominator:</strong> ${fmtNum(h.totalPenalty)} capped penalty units / (${fmtNum(h.pagesScored)} score-eligible HTTP-response URLs × ${h.maxPenaltyPerUrl}) = ${fmtNum(h.pagesScored * h.maxPenaltyPerUrl)} max units. Score-eligible responses are 2xx, 3xx, or confirmed 4xx/5xx; ${fmtNum(h.pagesExcluded)} fetch-refused/unreachable URLs are excluded (${Math.round(h.coverageRatio * 100)}% of ${fmtNum(h.pagesAttempted)} attempted). Readable 2xx coverage is a separate crawl metric.<br/>
        <strong>Weights:</strong> Critical=${h.weights.CRITICAL}, High=${h.weights.HIGH}, Medium=${h.weights.MEDIUM}, Low=${h.weights.LOW} · <strong>Confidence Multipliers:</strong> Confirmed=${h.confidenceMultipliers.CONFIRMED}x, Likely=${h.confidenceMultipliers.LIKELY}x, Advisory=${h.confidenceMultipliers.ADVISORY}x
      </p>
      <table class="data-table" style="margin:4px 0 6px;">
        <thead><tr><th>Severity</th><th class="num">Scored Findings</th><th class="num">Capped Penalty Units</th><th class="num">Score Impact</th></tr></thead>
        <tbody>${penaltyRows}</tbody>
      </table>
      <p style="margin:0;font-size:9.5px;color:rgb(71,85,105);"><strong>Exclusions:</strong> ${h.excludedCategories.map(escHtml).join(' · ')}. ${escHtml(h.note)}</p>
    </div>`;
}

function renderSeveritySvg(bySeverity: Record<string, number>, crawlAccessCount = 0): string {
  const buckets = [
    { key: 'CRITICAL', label: 'Urgent / Critical', color: 'rgb(225,29,72)' },
    { key: 'HIGH', label: 'Important / High', color: 'rgb(245,158,11)' },
    { key: 'MEDIUM', label: 'Moderate / Medium', color: 'rgb(59,130,246)' },
    { key: 'LOW', label: 'Minor / Low', color: 'rgb(148,163,184)' },
  ].map((b) => ({
    ...b,
    count: Number(bySeverity[b.key] ?? bySeverity[b.key.toLowerCase()] ?? 0),
  }));
  const total = buckets.reduce((s, b) => s + b.count, 0);
  if (total === 0) return '';
  const maxVal = Math.max(...buckets.map((b) => b.count), 1);
  const rowH = 27;
  const h = buckets.length * rowH + 8;

  const rows = buckets
    .map((b, i) => {
      const y = i * rowH + 4;
      const barW = Math.max(b.count > 0 ? 5 : 0, Math.round((b.count / maxVal) * 260));
      const share = total > 0 ? `${Math.round((b.count / total) * 100)}%` : '0%';
      return `
      <g transform="translate(0,${y})">
        <text x="0" y="14" font-size="10.5" font-weight="600" fill="rgb(15,23,42)">${escHtml(b.label)}</text>
        <rect x="136" y="3" width="260" height="13" rx="4" fill="rgb(241,245,249)"/>
        ${barW > 0 ? `<rect x="136" y="3" width="${barW}" height="13" rx="4" fill="${b.color}"/>` : ''}
        <text x="406" y="14" font-size="10.5" font-weight="700" fill="rgb(30,41,59)">${escHtml(fmtNum(b.count))}</text>
        <text x="515" y="14" text-anchor="end" font-size="10" fill="rgb(100,116,139)">${escHtml(share)}</text>
      </g>`;
    })
    .join('');

  return `
  <div class="chart-card">
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
      <div class="chart-title">SEO &amp; On-Page Findings Breakdown by Severity</div>
      ${epistemicBadge('OBSERVED')}
    </div>
    <div class="chart-sub">${fmtNum(total)} SEO findings on readable pages${crawlAccessCount > 0 ? ` (${fmtNum(crawlAccessCount)} separate crawler fetch-refusal/transport outcomes tracked apart from SEO defects)` : ''}</div>
    <svg viewBox="0 0 520 ${h}" width="100%" height="${h}" xmlns="http://www.w3.org/2000/svg" style="display:block;margin-top:8px;">
      ${rows}
    </svg>
  </div>`;
}

function renderCrawlComparisonHtml(report: WebsiteAuditReport): string {
  const delta = report.facts.crawlComparison;
  const c = delta?.comparison;
  if (!delta || !c) return '';
  const changes = c.fetchOrRedirectStatusChanged.map((item) =>
    `<tr><td>${escHtml(item.previousUrl)}</td><td>${escHtml(String(item.previousStatus ?? 'unknown'))} → ${escHtml(String(item.currentStatus ?? 'not fetched'))}</td><td>${escHtml(item.previousFinalUrl ?? '—')} → ${escHtml(item.currentFinalUrl ?? '—')}</td></tr>`,
  ).join('');
  const pct = (readable: number, discovered: number) => discovered > 0 ? `${Math.round(readable / discovered * 100)}%` : 'not available';
  return `
    <div class="card" style="border-left:4px solid rgb(99,102,241);">
      <div class="card-head"><div class="card-title">Compared with the previous crawl</div>${epistemicBadge('OBSERVED')}</div>
      <table class="data-table" style="margin:0;">
        <thead><tr><th>Run</th><th>Date</th><th>Score</th><th>Readable 2xx</th><th>Discovered / attempted</th></tr></thead>
        <tbody>
          <tr><td><code>${escHtml(delta.previousCrawlId ?? 'Unavailable')}</code></td><td>${escHtml(c.baseline.crawledAt ?? '—')}</td><td>${c.baseline.healthScore == null ? 'Insufficient data' : fmtNum(c.baseline.healthScore)}</td><td>${fmtNum(c.baseline.readable)} / ${fmtNum(c.baseline.discovered)} (${pct(c.baseline.readable, c.baseline.discovered)})</td><td>${fmtNum(c.baseline.attempted)} / ${fmtNum(c.baseline.discovered)}</td></tr>
          <tr><td><code>${escHtml(delta.currentCrawlId ?? 'Unavailable')}</code></td><td>${escHtml(c.current.crawledAt ?? '—')}</td><td>${c.current.healthScore == null ? 'Insufficient data' : fmtNum(c.current.healthScore)}</td><td>${fmtNum(c.current.readable)} / ${fmtNum(c.current.discovered)} (${pct(c.current.readable, c.current.discovered)})</td><td>${fmtNum(c.current.attempted)} / ${fmtNum(c.current.discovered)}</td></tr>
        </tbody>
      </table>
      <p style="margin:5px 0;font-size:9.5px;color:rgb(51,65,85);">Comparable URLs: ${fmtNum(c.comparableUrls)} · newly discovered: ${fmtNum(c.newlyDiscoveredUrls)} · newly readable: ${fmtNum(c.newlyReadableUrls)} · previously readable now missing or unfetched: ${fmtNum(c.previouslyReadableNowMissingOrUnfetched)}. Exact checks: ${fmtNum(delta.fixed.length)} verified fixed · ${fmtNum(delta.stillBroken.length)} still open · ${fmtNum(delta.newIssues.length)} new · ${fmtNum(delta.unableToVerify?.length ?? 0)} unable to verify.</p>
      ${c.warnings.map((warning) => `<p style="margin:3px 0;font-size:9.5px;color:rgb(180,83,9);">${escHtml(warning)}</p>`).join('')}
      ${changes ? `<div style="font-size:9.5px;font-weight:700;margin:6px 0 3px;">Observed fetch and redirect changes</div><table class="data-table" style="margin:0;"><thead><tr><th>Original URL</th><th>Status</th><th>Final destination</th></tr></thead><tbody>${changes}</tbody></table>` : ''}
    </div>`;
}

function renderTopActionsHtml(report: WebsiteAuditReport): string {
  const fixes = report.analysis?.fixes.slice(0, 3) ?? [];
  if (!fixes.length) return '';
  return `<div class="card" style="border-left:4px solid rgb(99,102,241);"><div class="card-head"><div class="card-title">Start here · first three actions</div>${epistemicBadge('RECOMMENDED')}</div>${fixes.map((fix, index) => {
    const problem = fix.issueType ? report.facts.problems.find((p) => p.issueType.toUpperCase() === fix.issueType!.toUpperCase()) : undefined;
    const url = fix.affectedUrls?.[0] ?? problem?.exampleUrls[0];
    return `<div style="padding:5px 0;border-top:1px solid rgb(226,232,240);"><strong>${index + 1}. ${escHtml(fix.title)}</strong><div style="font-size:9.5px;margin-top:2px;">${escHtml(fix.priorityReason ?? 'Priority basis unavailable')} · ${escHtml(fix.whoCanFix === 'you' ? 'Owner' : 'Developer')} · ${escHtml(fix.effort)} effort${fix.pages ? ` · ${fmtNum(fix.pages)} affected URLs` : ''}</div>${problem?.evidence ? `<div style="font-size:9px;margin-top:2px;"><strong>Evidence:</strong> ${escHtml(problem.evidence)}</div>` : ''}${url ? `<div style="font-size:9px;word-break:break-all;"><strong>Representative URL:</strong> ${escHtml(url)}</div>` : ''}<div style="font-size:9px;margin-top:2px;"><strong>Next:</strong> ${escHtml(fix.steps[0] ?? 'Review the affected URLs and evidence.')}</div><div style="font-size:9px;margin-top:2px;"><strong>Acceptance:</strong> ${escHtml(fix.acceptanceCriteria ?? 'Verify the same rule on readable affected URLs.')}</div></div>`;
  }).join('')}</div>`;
}

function renderOnPageReadinessSvg(pages: WebsiteAuditReport['facts']['pages']): string {
  if (!pages || pages.read <= 0) return '';
  const total = pages.read;
  const metaDenom = pages.evaluatedForMetadata && pages.evaluatedForMetadata > 0 ? pages.evaluatedForMetadata : total;
  const pctOk = (bad: number, denom = total) =>
    denom > 0 ? Math.max(0, Math.min(100, Math.round(((denom - bad) / denom) * 100))) : 0;
  const metrics = [
    { label: 'Crawl-Indexable (of readable)', pct: pctOk(pages.hiddenFromGoogle, total) },
    { label: 'Fast Response (<1s)', pct: pctOk(pages.slow, total) },
    { label: `Has SEO Title Tag (of ${fmtNum(metaDenom)} primary)`, pct: pctOk(pages.missingTitle, metaDenom) },
    { label: `Has Meta Description (of ${fmtNum(metaDenom)} primary)`, pct: pctOk(pages.missingDescription, metaDenom) },
    { label: `Has Main H1 Headline (of ${fmtNum(metaDenom)} primary)`, pct: pctOk(pages.missingHeadline, metaDenom) },
    { label: `Substantial Copy 250+w (of ${fmtNum(metaDenom)} primary)`, pct: pctOk(pages.thin, metaDenom) },
    { label: 'Structured Data (JSON-LD)', pct: Math.min(100, Math.round((pages.withGoogleDetails / total) * 100)) },
  ];
  const rowH = 25;
  const h = metrics.length * rowH + 8;

  const rows = metrics
    .map((m, i) => {
      const y = i * rowH + 4;
      const barW = Math.max(m.pct > 0 ? 4 : 0, Math.round((m.pct / 100) * 210));
      const color = m.pct >= 85 ? 'rgb(16,185,129)' : m.pct >= 60 ? 'rgb(245,158,11)' : 'rgb(225,29,72)';
      return `
      <g transform="translate(0,${y})">
        <text x="0" y="13" font-size="10" font-weight="600" fill="rgb(15,23,42)">${escHtml(m.label)}</text>
        <rect x="230" y="3" width="210" height="12" rx="4" fill="rgb(241,245,249)"/>
        ${barW > 0 ? `<rect x="230" y="3" width="${barW}" height="12" rx="4" fill="${color}"/>` : ''}
        <text x="515" y="13" text-anchor="end" font-size="10.5" font-weight="700" fill="rgb(30,41,59)">${m.pct}%</text>
      </g>`;
    })
    .join('');

  return `
  <div class="chart-card">
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
      <div class="chart-title">On-Page &amp; Technical Readiness Scorecard</div>
      ${epistemicBadge('OBSERVED')}
    </div>
    <div class="chart-sub">Measured on ${fmtNum(total)} readable 2xx pages (${fmtNum(metaDenom)} primary parsed indexable pages for metadata checks${(pages.parseOrRenderIncomplete ?? 0) > 0 ? `; ${fmtNum(pages.parseOrRenderIncomplete!)} unparsed/incomplete excluded` : ''})</div>
    <svg viewBox="0 0 520 ${h}" width="100%" height="${h}" xmlns="http://www.w3.org/2000/svg" style="display:block;margin-top:8px;">
      ${rows}
    </svg>
  </div>`;
}

function renderAffectedUrlsAppendixHtml(report: WebsiteAuditReport): string {
  const { facts } = report;
  const problemsWithUrls = facts.problems.filter((p) => (p.fullUrls?.length ?? p.exampleUrls.length) > 0);
  if (problemsWithUrls.length === 0) return '';

  const runMeta = facts.scope?.crawlJobId
    ? `Crawl Run ID: ${facts.scope.crawlJobId} · Crawled: ${facts.scope.crawledAt ? facts.scope.crawledAt.replace('T', ' ').slice(0, 19) + ' UTC' : '—'}`
    : '';

  const blocks = problemsWithUrls
    .map((p, idx) => {
      const urls = p.fullUrls && p.fullUrls.length > 0 ? p.fullUrls : p.exampleUrls;
      const cls = p.epistemicClass ?? 'OBSERVED';
      return `
        <div class="card" style="break-inside:auto;">
          <div class="card-head">
            <div class="card-title" style="font-size:11.5px;">A${idx + 1}. ${escHtml(p.title)} (${fmtNum(p.pages)} affected)</div>
            <div style="display:flex;gap:4px;flex-wrap:wrap;justify-content:flex-end;">
              ${epistemicBadge(cls)}
              <span class="badge badge-slate">${escHtml(p.severity)} · ${escHtml(p.issueType)}</span>
            </div>
          </div>
          ${
            p.templateClusters && p.templateClusters.length > 0
              ? `<p style="margin:2px 0 4px;font-size:9.5px;color:rgb(51,65,85);"><strong>Affected Templates:</strong> ${p.templateClusters
                  .slice(0, 4)
                  .map((t) => `${escHtml(t.label)} (<code>${escHtml(t.pattern)}</code> · ${fmtNum(t.count)})`)
                  .join(' · ')}</p>`
              : ''
          }
          ${p.severityRationale ? `<p style="margin:2px 0 4px;font-size:9.5px;color:rgb(71,85,105);"><strong>Severity rationale:</strong> ${escHtml(p.severityRationale)}</p>` : ''}
          ${p.evidence ? `<div class="evidence-strip" style="word-break:break-word;"><strong>Captured evidence:</strong> ${escHtml(p.evidence)}</div>` : ''}
          ${p.priorityEvidence ? `<div class="evidence-strip" style="word-break:break-word;"><strong>Priority data:</strong> Google Search Console property ${escHtml(p.priorityEvidence.propertyId)} · ${escHtml(p.priorityEvidence.metric)} · ${escHtml(p.priorityEvidence.dateStart)} to ${escHtml(p.priorityEvidence.dateEnd)} · ${fmtNum(p.priorityEvidence.affectedClicks)} of ${fmtNum(p.priorityEvidence.totalClicks)} project clicks · data for ${fmtNum(p.priorityEvidence.affectedPagesWithData)} of ${fmtNum(p.priorityEvidence.affectedPages)} affected pages (${fmtNum(p.priorityEvidence.projectPagesWithData)} project pages had data).</div>` : ''}
          <div style="font-size:9.5px;font-weight:700;color:rgb(51,65,85);margin:6px 0 3px;">Full Affected URLs (showing ${urls.length} of ${fmtNum(p.pages)} — untruncated):</div>
          <ol class="compact-list" style="margin:0;padding-left:18px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:9px;word-break:break-all;">
            ${urls.map((u) => `<li>${escHtml(u)}</li>`).join('')}
          </ol>
        </div>`;
    })
    .join('');

  return `
    <h2 class="sec-title">Appendix: Auditable Affected URLs &amp; Evidence <span class="sec-tag">Observed · Full Untruncated URLs</span></h2>
    ${runMeta ? `<p style="margin:-4px 0 8px;font-size:9.5px;color:rgb(71,85,105);font-family:ui-monospace,monospace;">${escHtml(runMeta)}</p>` : ''}
    ${blocks}`;
}

export function renderAuditExecutivePdfHtml(
  report: WebsiteAuditReport,
  whiteLabel?: ExecutivePdfWhiteLabel | null,
): string {
  const { facts, analysis: a, ideas } = report;
  const domain = facts.site?.domain || facts.site?.name || 'Website';
  const score = facts.health?.status === 'INSUFFICIENT_DATA' ? null : (facts.site?.healthScore ?? null);
  const scoreStatus = facts.health?.status ?? (score == null ? 'INSUFFICIENT_DATA' : 'SCORED');
  const criticalCount = Number(facts.problemsBySeverity['CRITICAL'] ?? 0);
  const p = facts.pages;
  const r = facts.reconciliation;
  const coveragePct =
    r && r.attempted > 0
      ? Math.round(((r.successful + r.redirected + r.errored) / r.attempted) * 100)
      : null;
  const nonIndexablePct =
    r && r.indexableAssessed > 0 ? r.nonIndexable / r.indexableAssessed : null;
  const grade = auditGrade(score, scoreStatus, criticalCount, {
    coveragePct,
    nonIndexablePct,
  });
  const urgentCount =
    Number(facts.problemsBySeverity['CRITICAL'] ?? 0) + Number(facts.problemsBySeverity['HIGH'] ?? 0);

  const scoreSuppressed =
    scoreStatus === 'INSUFFICIENT_DATA' ||
    score == null ||
    grade.letter === 'Incomplete';

  const kpis = renderKpiCards([
    {
      label: 'Site Health Score',
      value: scoreSuppressed ? 'Incomplete' : `${score}/100`,
      sub:
        scoreSuppressed
          ? (grade.letter === 'Incomplete' ? grade.label : `Only ${fmtNum(p?.read ?? 0)} of ${fmtNum(p?.attempted ?? 0)} attempted URLs readable`)
          : grade.label,
      alert: scoreSuppressed,
    },
    {
      label: 'Readable Pages (2xx)',
      value: p ? fmtNum(p.read) : '—',
      sub: p
        ? `${fmtNum(p.attempted ?? p.read)} attempted of ${fmtNum(p.discovered ?? p.attempted ?? p.read)} discovered · ${fmtNum(p.blocked ?? 0)} fetch-refused · ${fmtNum(p.broken)} errors`
        : 'Crawl required',
    },
    {
      label: 'Avg Response Time',
      value: p?.averageResponseMs != null ? `${p.averageResponseMs} ms` : '—',
      sub: p?.medianWords != null ? `Median length (readable): ${fmtNum(p.medianWords)} words` : 'Server latency',
    },
    {
      label: 'SEO Critical & High',
      value: fmtNum(urgentCount),
      sub:
        (facts.crawlAccessIssuesCount ?? 0) > 0
          ? `${facts.problems.length} issue groups · ${fmtNum(facts.crawlAccessIssuesCount!)} fetch outcomes tracked separately`
          : `${facts.problems.length} issue groups detected`,
      alert: urgentCount > 0,
    },
    {
      label: 'Crawl Non-Indexable',
      value: p ? fmtNum(p.hiddenFromGoogle) : '—',
      sub: p
        ? `${fmtNum(p.indexable ?? Math.max(0, p.read - p.hiddenFromGoogle))} indexable · ${fmtNum(p.indexabilityUnknown ?? 0)} unknown · verify in GSC`
        : 'Crawl check only',
      alert: Boolean(p && p.hiddenFromGoogle > 0),
    },
    {
      label: 'Structured Data',
      value: p && p.read > 0 ? `${Math.round((p.withGoogleDetails / p.read) * 100)}%` : '—',
      sub: p ? `${fmtNum(p.withGoogleDetails)} of ${fmtNum(p.read)} readable pages have JSON-LD` : 'Rich snippet readiness',
    },
  ]);

  const sections: string[] = [];

  // 1. Prominent Scope, Crawler Identity, Limitations & Reconciled Populations (OBSERVED)
  sections.push(renderAuditScopeHtml(report));

  // 2. KPI Strip (OBSERVED)
  sections.push(kpis);

  // 2a. Exact run comparison and first actions are visible in the first pages.
  sections.push(renderCrawlComparisonHtml(report));
  sections.push(renderTopActionsHtml(report));

  // 3. Score Methodology / Suppression Box (OBSERVED)
  sections.push(renderScoreMethodologyHtml(report));

  // 4. Summary is grounded in the selected crawl facts and its first recommended action.
  if (a?.summary || a?.scoreExplained) {
    const scrubScoreWhenSuppressed = (txt: string): string =>
      scoreSuppressed ? txt.replace(/\b\d{1,3}\s*\/\s*100\b/g, 'score withheld (incomplete crawl)') : txt;
    const safeSummary = a.summary ? scrubScoreWhenSuppressed(a.summary) : '';
    const safeScoreExplained = a.scoreExplained ? scrubScoreWhenSuppressed(a.scoreExplained) : '';
    sections.push(`
      <div class="exec-box">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:4px;">
          <h3 style="margin:0;">Executive Audit Summary</h3>
          ${a.summarySource === 'FACTS_AND_ACTION' ? `${epistemicBadge('OBSERVED')} ${epistemicBadge('RECOMMENDED')}` : epistemicBadge('INFERRED')}
        </div>
        ${safeSummary ? `<p>${escHtml(safeSummary)}</p>` : ''}
        ${safeScoreExplained ? `<p style="margin-top:6px;color:rgb(51,65,85);"><strong>Score Note:</strong> ${escHtml(safeScoreExplained)}</p>` : ''}
      </div>`);
  }

  // 5. Measured Charts (OBSERVED)
  sections.push(renderSeveritySvg(facts.problemsBySeverity, facts.crawlAccessIssuesCount ?? 0));
  sections.push(renderOnPageReadinessSvg(p));
  sections.push(renderBusinessContextHtml(facts.businessContext));

  // 6. Prioritized Fix Queue (RECOMMENDED)
  if (a?.fixes?.length) {
    sections.push(`
      <h2 class="sec-title">Prioritized Fix Execution Queue <span class="sec-tag">Recommended · ${a.fixes.length} Actions</span></h2>
      ${a.fixes
        .map((f, idx) => {
          const pCls = f.priority === 'high' ? 'badge-rose' : f.priority === 'medium' ? 'badge-amber' : 'badge-slate';
          const whoCls = f.whoCanFix === 'you' ? 'badge-emerald' : 'badge-indigo';
          return `<div class="card">
            <div class="card-head">
              <div class="card-title">${idx + 1}. ${escHtml(f.title)}</div>
              <div style="display:flex;gap:4px;flex-wrap:wrap;justify-content:flex-end;">
                ${epistemicBadge('RECOMMENDED')}
                <span class="badge ${pCls}">${escHtml(f.priority)} priority</span>
                <span class="badge ${whoCls}">${f.whoCanFix === 'you' ? 'Owner / CMS' : 'Developer / PR'}</span>
              <span class="badge badge-slate">${escHtml(f.effort)} effort${f.pages > 0 ? ` · ${fmtNum(f.pages)} affected URLs` : ''}</span>
              </div>
            </div>
            ${f.whatIsWrong ? `<div class="evidence-strip" style="word-break:break-word;"><strong>Observed / Context:</strong> ${escHtml(f.whatIsWrong)}</div>` : ''}
            ${f.prerequisites?.length ? `<div style="margin:4px 0 6px;padding:6px 8px;border-radius:6px;background:rgb(255,251,235);border:1px solid rgb(253,230,138);font-size:10px;color:rgb(146,64,14);"><strong>Verify first (Prerequisite):</strong> ${f.prerequisites.map(escHtml).join(' · ')}</div>` : ''}
            ${f.whyItMatters ? `<p class="body-p">${escHtml(f.whyItMatters)}</p>` : ''}
            ${f.priorityReason ? `<div class="evidence-strip"><strong>Priority basis:</strong> ${escHtml(f.priorityReason)}</div>` : ''}
            ${f.steps.length ? `<ol class="compact-list">${f.steps.map((s) => `<li>${escHtml(s)}</li>`).join('')}</ol>` : ''}
            ${f.acceptanceCriteria ? `<div class="evidence-strip"><strong>How to verify:</strong> ${escHtml(f.acceptanceCriteria)}</div>` : ''}
          </div>`;
        })
        .join('')}`);
  } else if (facts.problems.length > 0) {
    sections.push(`
      <h2 class="sec-title">Measured Technical Findings <span class="sec-tag">Observed · ${facts.problems.length} Issue Groups</span></h2>
      <table class="data-table">
        <thead><tr><th>Finding</th><th>Class</th><th>Severity</th><th class="num">Pages</th><th>Recommended Next Step</th></tr></thead>
        <tbody>
          ${facts.problems
            .slice(0, 15)
            .map(
              (pr) =>
                `<tr><td><strong>${escHtml(pr.title)}</strong></td><td>${escHtml(pr.epistemicClass ?? 'OBSERVED')}</td><td>${escHtml(pr.severity)}</td><td class="num">${fmtNum(pr.pages)}</td><td>${escHtml(pr.action)}</td></tr>`,
            )
            .join('')}
        </tbody>
      </table>`);
  }

  if (a?.whatIsGood?.length || a?.quickWins?.length) {
    sections.push(`
      <div class="grid-2" style="margin-top:12px;">
        ${
          a.quickWins?.length
            ? `<div class="card" style="margin-bottom:0;">
                <div class="card-head" style="margin-bottom:4px;"><div class="spec-title" style="margin:0;">Quick Wins (Under 1 Hour)</div>${epistemicBadge('RECOMMENDED')}</div>
                <ul class="compact-list">${a.quickWins.map((w) => `<li>${escHtml(w)}</li>`).join('')}</ul>
              </div>`
            : ''
        }
        ${
          a.whatIsGood?.length
            ? `<div class="card" style="margin-bottom:0;">
                <div class="card-head" style="margin-bottom:4px;"><div class="spec-title" style="margin:0;">What Is Already Working Well</div>${epistemicBadge('OBSERVED')}</div>
                <ul class="compact-list">${a.whatIsGood.map((w) => `<li>${escHtml(w)}</li>`).join('')}</ul>
              </div>`
            : ''
        }
      </div>`);
  }

  sections.push(renderFourWeekPlanHtml(a?.plan));
  sections.push(renderPlaybookHtml(a?.playbook));

  if (ideas && (ideas.keywords.length > 0 || ideas.blogIdeas.length > 0)) {
    sections.push(`
      <h2 class="sec-title">Content &amp; Keyword Ideas <span class="sec-tag">Illustrative · Not Measured Search Volume</span></h2>
      <p style="font-size:9.5px;color:rgb(100,116,139);margin:-4px 0 8px;">AI-suggested topic ideas based on observed site copy. Search demand and rankings are not measured without Search Console / keyword telemetry.</p>
      <div class="grid-2">
        ${
          ideas.keywords.length > 0
            ? `<div class="card" style="margin-bottom:0;">
                <div class="spec-title">Suggested Search Phrases (Illustrative)</div>
                <ul class="compact-list">${ideas.keywords.slice(0, 8).map((k) => `<li><strong>${escHtml(k.phrase)}</strong> — ${escHtml(k.why)}</li>`).join('')}</ul>
              </div>`
            : ''
        }
        ${
          ideas.blogIdeas.length > 0
            ? `<div class="card" style="margin-bottom:0;">
                <div class="spec-title">Suggested Content Topics (Illustrative)</div>
                <ul class="compact-list">${ideas.blogIdeas.slice(0, 6).map((b) => `<li><strong>${escHtml(b.title)}</strong> (${escHtml(b.keyword)}) — ${escHtml(b.covers)}</li>`).join('')}</ul>
              </div>`
            : ''
        }
      </div>`);
  }

  if (a?.dataGaps?.length) {
    sections.push(`
      <div class="card" style="margin-top:12px;">
        <div class="card-head" style="margin-bottom:4px;">
          <div class="spec-title" style="margin:0;">Not Measured / Audit Limitations</div>
          ${epistemicBadge('OBSERVED')}
        </div>
        <ul class="compact-list">${a.dataGaps.map((g) => `<li>${escHtml(g)}</li>`).join('')}</ul>
      </div>`);
  }

  // 7. Full Auditable Affected URLs Appendix (OBSERVED)
  sections.push(renderAffectedUrlsAppendixHtml(report));

  const subtitleParts = [
    `Audited ${facts.site?.crawledAt ? facts.site.crawledAt.slice(0, 10) : report.generatedAt.slice(0, 10)}`,
    r
      ? `${fmtNum(r.successful)} readable of ${fmtNum(r.attempted)} attempted (${fmtNum(r.discovered)} discovered${r.blocked > 0 ? ` · ${fmtNum(r.blocked)} fetch-refused` : ''})`
      : p
        ? `${fmtNum(p.read)} readable of ${fmtNum(p.attempted ?? p.read)} attempted`
        : 'Full site review',
    facts.scope?.crawlJobId ? `Run ${facts.scope.crawlJobId.slice(0, 8)}` : null,
  ].filter(Boolean);

  return wrapExecutiveDocument({
    title: 'Website Technical & Growth Audit',
    eyebrow: 'Website Audit Blueprint',
    domain,
    subtitle: subtitleParts.join(' · '),
    gradeLetter: grade.letter,
    gradeLabel: grade.label,
    generatedDate: report.generatedAt.slice(0, 10),
    whiteLabel,
    bodyHtml: sections.filter(Boolean).join('\n'),
  });
}
