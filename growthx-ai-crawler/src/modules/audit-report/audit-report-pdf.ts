/**
 * Boardroom Executive HTML → PDF Renderer for Website Audit Reports.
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

function auditGrade(score: number | null): { letter: string; label: string } {
  if (score == null) return { letter: '—', label: 'Audit Pending' };
  if (score >= 90) return { letter: 'A+', label: `${score}/100 · Excellent` };
  if (score >= 80) return { letter: 'A', label: `${score}/100 · Healthy` };
  if (score >= 65) return { letter: 'B', label: `${score}/100 · Fixable Gaps` };
  if (score >= 50) return { letter: 'C', label: `${score}/100 · Needs Attention` };
  return { letter: 'D', label: `${score}/100 · Critical Fixes` };
}

function renderSeveritySvg(bySeverity: Record<string, number>): string {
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
    <div class="chart-title">Audit Findings Breakdown by Severity</div>
    <div class="chart-sub">${fmtNum(total)} total issue occurrences across audited pages</div>
    <svg viewBox="0 0 520 ${h}" width="100%" height="${h}" xmlns="http://www.w3.org/2000/svg" style="display:block;margin-top:8px;">
      ${rows}
    </svg>
  </div>`;
}

function renderOnPageReadinessSvg(pages: WebsiteAuditReport['facts']['pages']): string {
  if (!pages || pages.read <= 0) return '';
  const total = pages.read;
  const pctOk = (bad: number) => Math.max(0, Math.min(100, Math.round(((total - bad) / total) * 100)));
  const metrics = [
    { label: 'Crawl-Indexable', pct: pctOk(pages.hiddenFromGoogle) },
    { label: 'Fast Response (<1s)', pct: pctOk(pages.slow) },
    { label: 'Has SEO Title Tag', pct: pctOk(pages.missingTitle) },
    { label: 'Has Meta Description', pct: pctOk(pages.missingDescription) },
    { label: 'Has Main H1 Headline', pct: pctOk(pages.missingHeadline) },
    { label: 'Substantial Copy (250+ words)', pct: pctOk(pages.thin) },
    { label: 'Structured Data (JSON-LD)', pct: Math.min(100, Math.round((pages.withGoogleDetails / total) * 100)) },
  ];
  const rowH = 25;
  const h = metrics.length * rowH + 8;

  const rows = metrics
    .map((m, i) => {
      const y = i * rowH + 4;
      const barW = Math.max(m.pct > 0 ? 4 : 0, Math.round((m.pct / 100) * 240));
      const color = m.pct >= 85 ? 'rgb(16,185,129)' : m.pct >= 60 ? 'rgb(245,158,11)' : 'rgb(225,29,72)';
      return `
      <g transform="translate(0,${y})">
        <text x="0" y="13" font-size="10.5" font-weight="600" fill="rgb(15,23,42)">${escHtml(m.label)}</text>
        <rect x="190" y="3" width="240" height="12" rx="4" fill="rgb(241,245,249)"/>
        ${barW > 0 ? `<rect x="190" y="3" width="${barW}" height="12" rx="4" fill="${color}"/>` : ''}
        <text x="515" y="13" text-anchor="end" font-size="10.5" font-weight="700" fill="rgb(30,41,59)">${m.pct}%</text>
      </g>`;
    })
    .join('');

  return `
  <div class="chart-card">
    <div class="chart-title">On-Page &amp; Technical Readiness Scorecard</div>
    <div class="chart-sub">Percentage of ${fmtNum(total)} healthy crawled pages meeting each search-readiness benchmark</div>
    <svg viewBox="0 0 520 ${h}" width="100%" height="${h}" xmlns="http://www.w3.org/2000/svg" style="display:block;margin-top:8px;">
      ${rows}
    </svg>
  </div>`;
}

export function renderAuditExecutivePdfHtml(
  report: WebsiteAuditReport,
  whiteLabel?: ExecutivePdfWhiteLabel | null,
): string {
  const { facts, analysis: a, ideas } = report;
  const domain = facts.site?.domain || facts.site?.name || 'Website';
  const score = facts.site?.healthScore ?? null;
  const grade = auditGrade(score);
  const p = facts.pages;
  const urgentCount =
    Number(facts.problemsBySeverity['CRITICAL'] ?? 0) + Number(facts.problemsBySeverity['HIGH'] ?? 0);

  const kpis = renderKpiCards([
    { label: 'Site Health Score', value: score != null ? `${score}/100` : '—', sub: grade.label },
    {
      label: 'Pages Audited',
      value: p ? fmtNum(p.read) : '—',
      sub: p
        ? (p.blocked ?? 0) > 0
          ? `${fmtNum(p.attempted ?? p.read)} attempted · ${fmtNum(p.blocked ?? 0)} blocked · ${fmtNum(p.broken)} errors`
          : `${fmtNum(p.broken)} broken · ${fmtNum(p.slow)} slow`
        : 'Crawl required',
    },
    {
      label: 'Avg Response Time',
      value: p?.averageResponseMs != null ? `${p.averageResponseMs} ms` : '—',
      sub: p?.medianWords != null ? `Median length: ${fmtNum(p.medianWords)} words` : 'Server latency',
    },
    {
      label: 'Urgent & High Issues',
      value: fmtNum(urgentCount),
      sub: `${facts.problems.length} issue groups detected`,
      alert: urgentCount > 0,
    },
    {
      label: 'Non-Indexable (Crawl)',
      value: p ? fmtNum(p.hiddenFromGoogle) : '—',
      sub: p ? `${p.missingTitle} missing title · ${p.missingDescription} missing meta` : 'Crawl check only',
      alert: Boolean(p && p.hiddenFromGoogle > 0),
    },
    {
      label: 'Structured Data',
      value: p && p.read > 0 ? `${Math.round((p.withGoogleDetails / p.read) * 100)}%` : '—',
      sub: p ? `${p.withGoogleDetails} of ${p.read} pages have JSON-LD` : 'Rich snippet readiness',
    },
  ]);

  const sections: string[] = [];

  if (a?.summary || a?.scoreExplained) {
    sections.push(`
      <div class="exec-box">
        <h3>Executive Audit Verdict</h3>
        ${a.summary ? `<p>${escHtml(a.summary)}</p>` : ''}
        ${a.scoreExplained ? `<p style="margin-top:6px;color:rgb(51,65,85);"><strong>Score Diagnosis:</strong> ${escHtml(a.scoreExplained)}</p>` : ''}
      </div>`);
  }

  sections.push(kpis);
  sections.push(renderSeveritySvg(facts.problemsBySeverity));
  sections.push(renderOnPageReadinessSvg(p));
  sections.push(renderBusinessContextHtml(facts.businessContext));

  if (a?.fixes?.length) {
    sections.push(`
      <h2 class="sec-title">Prioritized Fix Execution Queue <span class="sec-tag">${a.fixes.length} Ranked Fixes</span></h2>
      ${a.fixes
        .map((f, idx) => {
          const pCls = f.priority === 'high' ? 'badge-rose' : f.priority === 'medium' ? 'badge-amber' : 'badge-slate';
          const whoCls = f.whoCanFix === 'you' ? 'badge-emerald' : 'badge-indigo';
          return `<div class="card">
            <div class="card-head">
              <div class="card-title">${idx + 1}. ${escHtml(f.title)}</div>
              <div style="display:flex;gap:4px;flex-wrap:wrap;justify-content:flex-end;">
                <span class="badge ${pCls}">${escHtml(f.priority)} priority</span>
                <span class="badge ${whoCls}">${f.whoCanFix === 'you' ? 'Owner / CMS' : 'Developer / PR'}</span>
                <span class="badge badge-slate">${escHtml(f.effort)} effort${f.pages > 0 ? ` · ${f.pages} pages` : ''}</span>
              </div>
            </div>
            ${f.whatIsWrong ? `<div class="evidence-strip"><strong>What is wrong:</strong> ${escHtml(f.whatIsWrong)}</div>` : ''}
            ${f.whyItMatters ? `<p class="body-p">${escHtml(f.whyItMatters)}</p>` : ''}
            ${f.steps.length ? `<ol class="compact-list">${f.steps.map((s) => `<li>${escHtml(s)}</li>`).join('')}</ol>` : ''}
          </div>`;
        })
        .join('')}`);
  } else if (facts.problems.length > 0) {
    sections.push(`
      <h2 class="sec-title">Measured Technical Findings <span class="sec-tag">${facts.problems.length} Issue Groups</span></h2>
      <table class="data-table">
        <thead><tr><th>Finding</th><th>Severity</th><th class="num">Pages</th><th>Recommended Fix</th></tr></thead>
        <tbody>
          ${facts.problems
            .slice(0, 15)
            .map(
              (pr) => `<tr><td><strong>${escHtml(pr.title)}</strong></td><td>${escHtml(pr.severity)}</td><td class="num">${fmtNum(pr.pages)}</td><td>${escHtml(pr.action)}</td></tr>`,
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
                <div class="spec-title">Quick Wins (Under 1 Hour)</div>
                <ul class="compact-list">${a.quickWins.map((w) => `<li>${escHtml(w)}</li>`).join('')}</ul>
              </div>`
            : ''
        }
        ${
          a.whatIsGood?.length
            ? `<div class="card" style="margin-bottom:0;">
                <div class="spec-title">What Is Already Working Well</div>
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
      <h2 class="sec-title">High-Intent Keyword &amp; Content Opportunities <span class="sec-tag">Organic Expansion</span></h2>
      <div class="grid-2">
        ${
          ideas.keywords.length > 0
            ? `<div class="card" style="margin-bottom:0;">
                <div class="spec-title">Target Search Phrases</div>
                <ul class="compact-list">${ideas.keywords.slice(0, 8).map((k) => `<li><strong>${escHtml(k.phrase)}</strong> — ${escHtml(k.why)}</li>`).join('')}</ul>
              </div>`
            : ''
        }
        ${
          ideas.blogIdeas.length > 0
            ? `<div class="card" style="margin-bottom:0;">
                <div class="spec-title">Recommended Content &amp; Landing Pages</div>
                <ul class="compact-list">${ideas.blogIdeas.slice(0, 6).map((b) => `<li><strong>${escHtml(b.title)}</strong> (${escHtml(b.keyword)}) — ${escHtml(b.covers)}</li>`).join('')}</ul>
              </div>`
            : ''
        }
      </div>`);
  }

  if (a?.dataGaps?.length) {
    sections.push(`
      <div class="card" style="margin-top:12px;">
        <div class="spec-title">Not Measured Yet</div>
        <ul class="compact-list">${a.dataGaps.map((g) => `<li>${escHtml(g)}</li>`).join('')}</ul>
      </div>`);
  }

  return wrapExecutiveDocument({
    title: 'Website Technical & Growth Audit',
    eyebrow: 'Website Audit Blueprint',
    domain,
    subtitle: `Audited ${facts.site?.crawledAt ? facts.site.crawledAt.slice(0, 10) : report.generatedAt.slice(0, 10)} · ${p ? `${fmtNum(p.read)} pages checked` : 'Full site review'}${facts.businessContext?.primaryCity ? ` · Primary Market: ${facts.businessContext.primaryCity}` : ''}`,
    gradeLetter: grade.letter,
    gradeLabel: grade.label,
    generatedDate: report.generatedAt.slice(0, 10),
    whiteLabel,
    bodyHtml: sections.filter(Boolean).join('\n'),
  });
}
