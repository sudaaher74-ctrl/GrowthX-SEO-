export interface WhiteLabelMeta {
  enabled: boolean;
  agencyName: string;
  logoUrl: string | null;
  brandColor: string;
  contactLine: string | null;
  footerText: string | null;
}

export interface MonthlyBusinessProfileSummary {
  businessName?: string | null;
  industry?: string | null;
  summary?: string | null;
  offerings: string[];
  serviceAreas: string[];
}

export interface MonthlyReportPayload {
  domain: string;
  month: string;
  monthLabel: string;
  generatedAt: string;
  beforeAfterAudit?: {
    startHealthScore: number | null;
    endHealthScore: number | null;
    verifiedExternalFixesCount: number;
    verifiedExternalFixes: Array<{
      issueType: string;
      severity: string;
      affectedUrl: string | null;
      verifiedAt: string;
      source: string;
      beforeValue?: string | null;
      afterValue?: string | null;
    }>;
  };
  whiteLabel: WhiteLabelMeta;
  businessProfile?: MonthlyBusinessProfileSummary | null;
  executiveSummary?: {
    wins: string[];
    workCompleted: string[];
    nextMonthFocus: string[];
  };
  kpis?: {
    clicks?: number | null;
    clicksDiff?: number | null;
    impressions?: number | null;
    ctrPct?: string | null;
    sessions?: number | null;
    humanSessions?: number | null;
    botSessionsFiltered?: number | null;
    botHubsDetected?: number | null;
    sessionsDiff?: number | null;
    peakUsers?: number | null;
    healthScore?: number | null;
    pagesCrawled?: number | null;
    verifiedFixes?: number;
    rollbacks?: number;
    regressions?: number;
    aiCitationSharePct?: number | null;
    referringDomains?: number | null;
    verifiedBacklinks?: number | null;
  };
  dailyTrend?: Array<{ date: string; clicks: number | null; sessions: number | null }>;
  topKeywords?: Array<{ query: string; clicks: number; impressions: number; position: number; ctr?: number }>;
  decliningKeywords?: Array<{ query: string; clicks: number; position: number; previousPosition?: number | null }>;
  aiVisibility?: {
    citationSharePct: number | null;
    averagePosition: number | null;
    byAssistant: Array<{ assistant: string; cited: number; checked: number; citationSharePct: number }>;
  } | null;
  backlinks?: {
    totalVerified: number;
    referringDomains: number;
    newCount: number;
    lostCount: number;
    topSources: Array<{ domain: string; url: string; status: string }>;
  } | null;
  competitors?: {
    summary: string | null;
    rivals: Array<{ label: string; pages: number; crawledAt: string | null }>;
  } | null;
  fixes?: Array<{
    title: string;
    url: string;
    field: string;
    status: string;
    verifiedAt?: string | null;
    pullRequestUrl?: string | null;
  }>;
  accountabilityEvents?: Array<{
    eventType: string;
    title: string;
    affectedUrl?: string | null;
    createdAt: string;
  }>;
  nextMonthPriorities?: Array<{
    title: string;
    source: string;
    potential: string;
    effort: string;
    roiNote?: string | null;
  }>;
}

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeCssColor(value: string | null | undefined): string {
  const trimmed = (value ?? '').trim();
  if (/^#[0-9a-fA-F]{3,8}$/.test(trimmed)) return trimmed;
  return '#111827';
}

function safeImageUrl(value: string | null | undefined): string | null {
  const trimmed = (value ?? '').trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) return escapeHtml(trimmed);
  return null;
}

function fmtNum(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return new Intl.NumberFormat('en-US').format(v);
}

function fmtDelta(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '';
  const sign = v >= 0 ? '+' : '';
  const cls = v >= 0 ? 'delta-pos' : 'delta-neg';
  return `<span class="delta ${cls}">${sign}${fmtNum(v)} vs last mo</span>`;
}

function healthGrade(score: number | null | undefined): { letter: string; label: string } {
  if (score == null || !Number.isFinite(score)) return { letter: '—', label: 'Baseline' };
  if (score >= 90) return { letter: 'A+', label: 'Excellent' };
  if (score >= 80) return { letter: 'A', label: 'Strong' };
  if (score >= 65) return { letter: 'B', label: 'Solid' };
  if (score >= 50) return { letter: 'C', label: 'Needs Work' };
  return { letter: 'D', label: 'Priority Fixes' };
}

function renderDailyTrendSvg(
  points: Array<{ date: string; clicks: number | null; sessions: number | null }> | undefined,
): string {
  const rows = (points ?? []).filter((p) => (p.clicks ?? 0) > 0 || (p.sessions ?? 0) > 0);
  if (rows.length < 2) return '';

  const all = points ?? [];
  const w = 660;
  const h = 152;
  const padL = 34;
  const padR = 14;
  const padT = 16;
  const padB = 26;
  const chartW = w - padL - padR;
  const chartH = h - padT - padB;

  const maxVal = Math.max(
    1,
    ...all.map((p) => Math.max(p.clicks ?? 0, p.sessions ?? 0)),
  );
  const stepX = all.length > 1 ? chartW / (all.length - 1) : chartW;

  const toCoords = (getter: (p: { clicks: number | null; sessions: number | null }) => number | null) =>
    all
      .map((p, i) => {
        const val = getter(p);
        if (val == null) return null;
        const x = padL + i * stepX;
        const y = padT + chartH - (Math.max(0, val) / maxVal) * chartH;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .filter((pt): pt is string => Boolean(pt));

  const clicksPts = toCoords((p) => p.clicks);
  const sessionsPts = toCoords((p) => p.sessions);

  const gridLines = [0, 0.5, 1]
    .map((ratio) => {
      const y = padT + chartH - ratio * chartH;
      const val = Math.round(maxVal * ratio);
      return `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${w - padR}" y2="${y.toFixed(1)}" stroke="#e2e8f0" stroke-dasharray="3 3" />
        <text x="${padL - 6}" y="${(y + 3).toFixed(1)}" text-anchor="end" font-size="8.5" fill="#64748b">${fmtNum(val)}</text>`;
    })
    .join('');

  const labelIndices = [0, Math.floor((all.length - 1) / 2), all.length - 1];
  const xLabels = Array.from(new Set(labelIndices))
    .map((idx) => {
      const x = padL + idx * stepX;
      const d = all[idx]?.date?.slice(5) ?? '';
      return `<text x="${x.toFixed(1)}" y="${h - 6}" text-anchor="middle" font-size="8.5" fill="#64748b">${escapeHtml(d)}</text>`;
    })
    .join('');

  return `<div class="chart-card">
    <div class="chart-head">
      <div>
        <div class="chart-title">Daily Search Clicks &amp; Website Visits</div>
        <div class="chart-sub">Daily momentum across Google Search and Analytics</div>
      </div>
      <div class="legend">
        ${clicksPts.length >= 2 ? '<span><i class="dot dot-green"></i>Search Clicks</span>' : ''}
        ${sessionsPts.length >= 2 ? '<span><i class="dot dot-blue"></i>Website Visits</span>' : ''}
      </div>
    </div>
    <svg viewBox="0 0 ${w} ${h}" width="100%" height="${h}" role="img" aria-label="Monthly search clicks and visits chart">
      ${gridLines}
      ${sessionsPts.length >= 2 ? `<polyline fill="none" stroke="#2563eb" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" points="${sessionsPts.join(' ')}" />` : ''}
      ${clicksPts.length >= 2 ? `<polyline fill="none" stroke="#16a34a" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" points="${clicksPts.join(' ')}" />` : ''}
      ${xLabels}
    </svg>
  </div>`;
}

function renderAiBarsSvg(
  ai: MonthlyReportPayload['aiVisibility'],
): string {
  const rows = (ai?.byAssistant ?? []).filter((a) => a.checked > 0);
  if (rows.length === 0) return '';

  const barHtml = rows
    .slice(0, 6)
    .map((a) => {
      const pct = Math.max(0, Math.min(100, Math.round(a.citationSharePct)));
      return `<div class="bar-row">
        <div class="bar-label">${escapeHtml(a.assistant)}</div>
        <div class="bar-track"><div class="bar-fill" style="width:${pct}%"></div></div>
        <div class="bar-val">${pct}% <span class="bar-meta">(${a.cited}/${a.checked})</span></div>
      </div>`;
    })
    .join('');

  return `<div class="chart-card">
    <div class="chart-head">
      <div>
        <div class="chart-title">AI Search Assistant Mentions</div>
        <div class="chart-sub">How often AI assistants recommend your business when buyers ask</div>
      </div>
      ${ai?.citationSharePct != null ? `<div class="badge">${Math.round(ai.citationSharePct)}% overall share</div>` : ''}
    </div>
    <div class="bar-list">${barHtml}</div>
  </div>`;
}

/**
 * Generates a self-contained, boardroom-grade A4 HTML document for server-side
 * Playwright PDF rendering with white-label branding, SVG charts, Business Brain
 * scope context, and clean human-visitor metrics.
 */
export function renderMonthlyReportHtml(
  payload: MonthlyReportPayload,
  agencyNotes?: string | null,
): string {
  const wl = payload.whiteLabel;
  const accent = safeCssColor(wl?.enabled ? wl.brandColor : '#10b981');
  const brandTitle = escapeHtml(wl?.enabled && wl.agencyName ? wl.agencyName : 'Reigel');
  const logoSrc = wl?.enabled ? safeImageUrl(wl.logoUrl) : null;
  const kpis = payload.kpis ?? {};
  const grade = healthGrade(kpis.healthScore);

  const hasBotFilter =
    kpis.humanSessions != null &&
    kpis.botSessionsFiltered != null &&
    kpis.botSessionsFiltered > 0;
  const displayedSessions = hasBotFilter ? kpis.humanSessions : kpis.sessions;

  const kpiCards = [
    {
      label: 'Search Clicks',
      value: fmtNum(kpis.clicks),
      sub: fmtDelta(kpis.clicksDiff),
    },
    {
      label: 'Search Impressions',
      value: fmtNum(kpis.impressions),
      sub: kpis.ctrPct ? `<span class="kpi-note">${escapeHtml(kpis.ctrPct)} avg CTR</span>` : '',
    },
    {
      label: hasBotFilter ? 'Human Website Visits' : 'Website Visits',
      value: fmtNum(displayedSessions),
      sub: hasBotFilter
        ? `<span class="kpi-note">${fmtNum(kpis.botSessionsFiltered)} cloud bots filtered</span>`
        : fmtDelta(kpis.sessionsDiff),
    },
    {
      label: 'Site Health Score',
      value: kpis.healthScore != null ? `${kpis.healthScore}/100` : '—',
      sub: kpis.pagesCrawled != null ? `<span class="kpi-note">${fmtNum(kpis.pagesCrawled)} pages audited</span>` : '',
    },
    {
      label: 'AI Mention Share',
      value: kpis.aiCitationSharePct != null ? `${kpis.aiCitationSharePct}%` : '—',
      sub: kpis.aiCitationSharePct != null
        ? '<span class="kpi-note">Across checked AI assistants</span>'
        : '<span class="kpi-note">Not measured yet</span>',
    },
    {
      label: 'Referring Domains',
      value: fmtNum(kpis.referringDomains),
      sub: kpis.verifiedBacklinks != null ? `<span class="kpi-note">${fmtNum(kpis.verifiedBacklinks)} verified links</span>` : '',
    },
    {
      label: 'Verified Fixes Shipped',
      value: fmtNum(kpis.verifiedFixes ?? payload.fixes?.length ?? 0),
      sub: '<span class="kpi-note">Confirmed live on site</span>',
    },
    {
      label: 'Regressions Detected',
      value: fmtNum(kpis.regressions ?? 0),
      sub: kpis.rollbacks ? `<span class="kpi-note">${fmtNum(kpis.rollbacks)} rolled back safely</span>` : '<span class="kpi-note">Regression guard monitoring</span>',
    },
  ];

  const bp = payload.businessProfile;
  const bpOfferings = (bp?.offerings ?? []).filter(Boolean).slice(0, 6);
  const bpAreas = (bp?.serviceAreas ?? []).filter(Boolean).slice(0, 6);
  const businessStripHtml =
    bp && (bpOfferings.length > 0 || bpAreas.length > 0 || bp.summary)
      ? `<div class="biz-strip">
          ${bp.summary ? `<div class="biz-summary">${escapeHtml(bp.summary)}</div>` : ''}
          <div class="biz-meta">
            ${bpOfferings.length > 0 ? `<span><strong>Core Offerings:</strong> ${escapeHtml(bpOfferings.join(', '))}</span>` : ''}
            ${bpAreas.length > 0 ? `<span><strong>Service Areas:</strong> ${escapeHtml(bpAreas.join(', '))}</span>` : ''}
          </div>
        </div>`
      : '';

  const renderBullets = (items?: string[], empty = 'No measured items recorded for this period.') =>
    items && items.length > 0
      ? `<ul>${items.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>`
      : `<p class="muted">${escapeHtml(empty)}</p>`;

  const keywordsHtml =
    payload.topKeywords && payload.topKeywords.length > 0
      ? `<table><thead><tr><th>Search Phrase</th><th class="num">Clicks</th><th class="num">Impressions</th><th class="num">Avg Position</th></tr></thead><tbody>${payload.topKeywords
          .slice(0, 12)
          .map(
            (k) =>
              `<tr><td><strong>${escapeHtml(k.query)}</strong></td><td class="num">${fmtNum(k.clicks)}</td><td class="num">${fmtNum(k.impressions)}</td><td class="num">#${Number(k.position).toFixed(1)}</td></tr>`,
          )
          .join('')}</tbody></table>`
      : '<p class="muted">Connect Google Search Console to include monthly top search phrases.</p>';

  const backlinksHtml = payload.backlinks
    ? `<div class="mini-grid">
        <div class="mini-kpi"><span>Verified Links</span><strong>${fmtNum(payload.backlinks.totalVerified)}</strong></div>
        <div class="mini-kpi"><span>Referring Domains</span><strong>${fmtNum(payload.backlinks.referringDomains)}</strong></div>
        <div class="mini-kpi"><span>New This Month</span><strong>${fmtNum(payload.backlinks.newCount)}</strong></div>
        <div class="mini-kpi"><span>Lost Links</span><strong>${fmtNum(payload.backlinks.lostCount)}</strong></div>
      </div>
      ${
        payload.backlinks.topSources.length > 0
          ? `<table><thead><tr><th>Referring Domain</th><th>Source URL</th><th>Status</th></tr></thead><tbody>${payload.backlinks.topSources
              .slice(0, 8)
              .map(
                (s) =>
                  `<tr><td><strong>${escapeHtml(s.domain)}</strong></td><td class="mono">${escapeHtml(s.url)}</td><td>${escapeHtml(s.status)}</td></tr>`,
              )
              .join('')}</tbody></table>`
          : ''
      }`
    : '<p class="muted">Run Backlink Intelligence to include referring domain metrics.</p>';

  const fixesHtml =
    payload.fixes && payload.fixes.length > 0
      ? `<table><thead><tr><th>Improvement Shipped</th><th>Page URL</th><th>Area</th><th>Status</th></tr></thead><tbody>${payload.fixes
          .slice(0, 15)
          .map(
            (f) =>
              `<tr><td><strong>${escapeHtml(f.title)}</strong></td><td class="mono">${escapeHtml(f.url)}</td><td>${escapeHtml(f.field)}</td><td>${escapeHtml(f.status)}</td></tr>`,
          )
          .join('')}</tbody></table>`
      : '<p class="muted">No live verified website changes were recorded in this month.</p>';

  const prioritiesHtml =
    payload.nextMonthPriorities && payload.nextMonthPriorities.length > 0
      ? `<table><thead><tr><th>Priority Action</th><th>Area</th><th>Impact</th><th>Effort</th></tr></thead><tbody>${payload.nextMonthPriorities
          .slice(0, 5)
          .map(
            (p) =>
              `<tr><td><strong>${escapeHtml(p.title)}</strong>${p.roiNote ? `<div class="sub">${escapeHtml(p.roiNote)}</div>` : ''}</td><td>${escapeHtml(p.source)}</td><td>${escapeHtml(p.potential)}</td><td>${escapeHtml(p.effort)}</td></tr>`,
          )
          .join('')}</tbody></table>`
      : '<p class="muted">No open prioritized recommendations remaining.</p>';

  const trendSvg = renderDailyTrendSvg(payload.dailyTrend);
  const aiSvg = renderAiBarsSvg(payload.aiVisibility);

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(payload.domain)} — Monthly Performance Report (${escapeHtml(payload.monthLabel)})</title>
  <style>
    * { box-sizing: border-box; }
    @page { size: A4; margin: 14mm 14mm 16mm 14mm; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
      color: #0f172a;
      background: #ffffff;
      margin: 0;
      padding: 0;
      font-size: 10.5px;
      line-height: 1.5;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .cover {
      background: linear-gradient(135deg, #0f172a 0%, #1e293b 100%);
      color: #f8fafc;
      border-radius: 14px;
      padding: 20px 22px;
      margin-bottom: 16px;
      border-top: 4px solid ${accent};
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 16px;
    }
    .brand {
      font-size: 9.5px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.1em;
      color: #94a3b8;
    }
    .logo { max-height: 30px; max-width: 150px; object-fit: contain; margin-bottom: 6px; display: block; }
    .cover h1 { margin: 4px 0 3px; font-size: 22px; font-weight: 800; letter-spacing: -0.02em; color: #ffffff; }
    .cover-meta { color: #cbd5e1; font-size: 10.5px; }
    .grade-box {
      flex-shrink: 0;
      text-align: center;
      background: rgba(255, 255, 255, 0.08);
      border: 1px solid rgba(255, 255, 255, 0.16);
      border-radius: 12px;
      padding: 10px 16px;
      min-width: 84px;
    }
    .grade-letter { font-size: 24px; font-weight: 800; line-height: 1.05; color: #ffffff; }
    .grade-label { font-size: 8.5px; text-transform: uppercase; letter-spacing: 0.08em; color: #cbd5e1; margin-top: 2px; }
    .biz-strip {
      border: 1px solid #e2e8f0;
      border-left: 3.5px solid ${accent};
      background: #f8fafc;
      border-radius: 10px;
      padding: 10px 13px;
      margin-bottom: 14px;
    }
    .biz-summary { font-size: 11px; font-weight: 600; color: #0f172a; margin-bottom: 4px; }
    .biz-meta { display: flex; flex-wrap: wrap; gap: 12px; font-size: 9.8px; color: #475569; }
    .kpi-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 14px; }
    .kpi {
      border: 1px solid #e2e8f0;
      border-radius: 10px;
      padding: 10px 11px;
      background: #ffffff;
      break-inside: avoid;
    }
    .kpi span.kpi-lbl { display: block; font-size: 8.5px; text-transform: uppercase; letter-spacing: 0.06em; color: #64748b; font-weight: 700; }
    .kpi strong { display: block; font-size: 17px; font-weight: 800; margin-top: 3px; color: #0f172a; font-variant-numeric: tabular-nums; }
    .kpi-note { display: block; font-size: 8.8px; color: #64748b; margin-top: 2px; }
    .delta { display: inline-block; font-size: 8.8px; font-weight: 700; margin-top: 2px; }
    .delta-pos { color: #15803d; }
    .delta-neg { color: #b91c1c; }
    .summary-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin-bottom: 14px; }
    .card {
      border: 1px solid #e2e8f0;
      border-radius: 10px;
      padding: 11px 13px;
      background: #f8fafc;
      break-inside: avoid;
    }
    .card h3 { margin: 0 0 6px; font-size: 10px; text-transform: uppercase; letter-spacing: 0.06em; color: #0f172a; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; }
    .card ul { margin: 0; padding-left: 15px; }
    .card li { margin-bottom: 4px; color: #334155; }
    .chart-card {
      border: 1px solid #e2e8f0;
      border-radius: 10px;
      padding: 12px 14px;
      margin-bottom: 14px;
      background: #ffffff;
      break-inside: avoid;
    }
    .chart-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; margin-bottom: 8px; }
    .chart-title { font-size: 11.5px; font-weight: 700; color: #0f172a; }
    .chart-sub { font-size: 9.2px; color: #64748b; }
    .legend { display: flex; gap: 10px; font-size: 9px; color: #475569; font-weight: 600; }
    .dot { display: inline-block; width: 7px; height: 7px; border-radius: 99px; margin-right: 4px; vertical-align: middle; }
    .dot-green { background: #16a34a; }
    .dot-blue { background: #2563eb; }
    .badge { font-size: 9.5px; font-weight: 700; background: #f1f5f9; color: #0f172a; border: 1px solid #e2e8f0; padding: 3px 8px; border-radius: 99px; }
    .bar-list { display: flex; flex-direction: column; gap: 7px; }
    .bar-row { display: grid; grid-template-columns: 115px 1fr 78px; align-items: center; gap: 10px; }
    .bar-label { font-size: 10px; font-weight: 600; color: #0f172a; }
    .bar-track { height: 9px; border-radius: 99px; background: #e2e8f0; overflow: hidden; }
    .bar-fill { height: 100%; border-radius: 99px; background: ${accent}; }
    .bar-val { text-align: right; font-size: 10px; font-weight: 700; color: #0f172a; font-variant-numeric: tabular-nums; }
    .bar-meta { font-weight: 500; color: #64748b; font-size: 9px; }
    h2 { font-size: 12.5px; font-weight: 800; margin: 16px 0 8px; padding-bottom: 4px; border-bottom: 1.5px solid #e2e8f0; color: #0f172a; letter-spacing: -0.01em; }
    .notes { border-left: 3.5px solid ${accent}; background: #f8fafc; padding: 10px 13px; border-radius: 6px; white-space: pre-wrap; margin-bottom: 14px; break-inside: avoid; color: #1e293b; }
    .mini-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 10px; }
    .mini-kpi { border: 1px solid #e2e8f0; border-radius: 8px; padding: 8px 10px; background: #f8fafc; }
    .mini-kpi span { display: block; font-size: 8.5px; color: #64748b; text-transform: uppercase; font-weight: 700; }
    .mini-kpi strong { font-size: 14px; color: #0f172a; }
    table { width: 100%; border-collapse: collapse; margin-top: 6px; font-size: 10px; }
    th, td { text-align: left; padding: 6px 8px; border-bottom: 1px solid #e2e8f0; vertical-align: top; }
    th { font-size: 8.5px; text-transform: uppercase; letter-spacing: 0.05em; color: #475569; background: #f8fafc; font-weight: 700; }
    td.num, th.num { text-align: right; font-variant-numeric: tabular-nums; }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 9px; word-break: break-all; color: #334155; }
    .sub { color: #15803d; font-size: 9px; margin-top: 2px; font-weight: 600; }
    .muted { color: #64748b; font-style: italic; margin: 4px 0; }
    .section { break-inside: avoid-page; margin-bottom: 14px; }
    footer { margin-top: 20px; padding-top: 8px; border-top: 1px solid #e2e8f0; font-size: 9px; color: #64748b; display: flex; justify-content: space-between; }
  </style>
</head>
<body>
  <div class="cover">
    <div>
      ${logoSrc ? `<img class="logo" src="${logoSrc}" alt="${brandTitle}" />` : ''}
      <div class="brand">${brandTitle} · Monthly Performance Report</div>
      <h1>${escapeHtml(bp?.businessName || payload.domain)}</h1>
      <div class="cover-meta">${escapeHtml(payload.domain)} · ${escapeHtml(payload.monthLabel)} · Generated ${escapeHtml(new Date(payload.generatedAt).toLocaleDateString('en-US', { day: 'numeric', month: 'long', year: 'numeric' }))}${wl?.enabled && wl.contactLine ? ` · ${escapeHtml(wl.contactLine)}` : ''}</div>
    </div>
    <div class="grade-box">
      <div class="grade-letter">${escapeHtml(grade.letter)}</div>
      <div class="grade-label">${escapeHtml(grade.label)}</div>
    </div>
  </div>

  ${businessStripHtml}

  <div class="kpi-grid">
    ${kpiCards.map((c) => `<div class="kpi"><span class="kpi-lbl">${escapeHtml(c.label)}</span><strong>${escapeHtml(c.value)}</strong>${c.sub}</div>`).join('')}
  </div>

  ${
    payload.executiveSummary
      ? `<div class="summary-grid">
          <div class="card"><h3>What Grew This Month</h3>${renderBullets(payload.executiveSummary.wins)}</div>
          <div class="card"><h3>What Was Fixed</h3>${renderBullets(payload.executiveSummary.workCompleted)}</div>
          <div class="card"><h3>Next Month&apos;s Priorities</h3>${renderBullets(payload.executiveSummary.nextMonthFocus)}</div>
        </div>`
      : ''
  }

  ${
    payload.beforeAfterAudit && payload.beforeAfterAudit.verifiedExternalFixesCount > 0
      ? (() => {
          const fixes = payload.beforeAfterAudit.verifiedExternalFixes as Array<any>;
          const currentlyVerifiedCount = fixes.filter((f) => f.stillOpenInLatestCrawl === false).length;
          const reappearedCount = fixes.filter((f) => f.stillOpenInLatestCrawl === true).length;
          const unconfirmedCount = fixes.length - currentlyVerifiedCount - reappearedCount;
          return `<div class="card" style="margin-top:12px;">
          <h3>Before &amp; After · ${currentlyVerifiedCount} Currently Verified Fix(es)${
            reappearedCount > 0 ? ` · ${reappearedCount} Reappeared` : ''
          }${unconfirmedCount > 0 ? ` · ${unconfirmedCount} Unconfirmed` : ''}${
            payload.beforeAfterAudit.startHealthScore != null && payload.beforeAfterAudit.endHealthScore != null
              ? ` (Health Score: ${payload.beforeAfterAudit.startHealthScore}/100 &rarr; ${payload.beforeAfterAudit.endHealthScore}/100)`
              : ''
          }</h3>
          <ul style="margin:6px 0 0;padding-left:16px;font-size:11px;line-height:1.5;">
            ${payload.beforeAfterAudit.verifiedExternalFixes
              .slice(0, 15)
              .map(
                (f: any) =>
                  `<li><strong>${escapeHtml(f.issueType.replace(/_/g, ' '))}</strong> (${escapeHtml(f.affectedUrl ?? '')})${
                    f.beforeValue && f.afterValue && f.beforeValue !== f.afterValue
                      ? `: "${escapeHtml(f.beforeValue)}" &rarr; "${escapeHtml(f.afterValue)}"`
                      : ''
                  }${
                    f.stillOpenInLatestCrawl === true
                      ? ' <em>(Reappeared in latest audit)</em>'
                      : f.stillOpenInLatestCrawl !== false
                        ? ' <em>(Verification unconfirmed)</em>'
                        : ''
                  }</li>`,
              )
              .join('')}
          </ul>
          ${
            payload.beforeAfterAudit.verifiedExternalFixes.length > 15
              ? `<p style="margin:6px 0 0;font-size:10px;color:#64748b;">Showing 15 of ${payload.beforeAfterAudit.verifiedExternalFixes.length} recorded fixes.</p>`
              : ''
          }
        </div>`;
        })()
      : ''
  }

  ${trendSvg}
  ${aiSvg}

  ${
    agencyNotes?.trim()
      ? `<div class="section"><h2>Notes &amp; Commentary</h2><div class="notes">${escapeHtml(agencyNotes.trim())}</div></div>`
      : ''
  }

  <div class="section">
    <h2>Top Search Phrases</h2>
    ${keywordsHtml}
  </div>

  <div class="section">
    <h2>Backlinks &amp; Authority</h2>
    ${backlinksHtml}
  </div>

  <div class="section">
    <h2>Verified Website Improvements</h2>
    ${fixesHtml}
  </div>

  <div class="section">
    <h2>Next Month&apos;s Top Priorities</h2>
    ${prioritiesHtml}
  </div>

  <footer>
    <span>${escapeHtml(wl?.enabled && wl.footerText ? wl.footerText : `${brandTitle} — Measured monthly performance report. "—" indicates not yet measured.`)}</span>
    <span>${escapeHtml(payload.domain)} · ${escapeHtml(payload.month)}</span>
  </footer>
</body>
</html>`;
}
