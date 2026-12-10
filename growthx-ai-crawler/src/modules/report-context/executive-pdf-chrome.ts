/**
 * Shared Boardroom Executive PDF Design System & Headless Chromium Renderer
 * used across Website Audit, Competitor Intelligence, and AI Visibility reports.
 *
 * Pure inline HTML + crisp CSS + vector SVG ready, zero external fonts/CDNs,
 * print-safe high-contrast charcoal ink on white paper, full White-Label support,
 * and clean running A4 page numbers with zero `about:blank` browser chrome.
 */
import type { BusinessContextSummary, ReportGrowthPlaybook } from './report-playbook.types';
import { handleBrowserPublicRoute } from '../security/ssrf';

export interface ExecutivePdfWhiteLabel {
  enabled: boolean;
  agencyName?: string | null;
  logoUrl?: string | null;
  brandColor?: string | null;
  contactLine?: string | null;
  footerText?: string | null;
}

export interface ExecutiveKpiCard {
  label: string;
  value: string;
  sub: string;
  alert?: boolean;
}

export function escHtml(v: string | number | null | undefined): string {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function fmtNum(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return '—';
  return Math.round(v).toLocaleString('en-US');
}

export function fmtPct(v: number | null | undefined, digits = 1): string {
  if (v == null || !Number.isFinite(v)) return '—';
  return `${(v * 100).toFixed(digits)}%`;
}

export function safeAccent(raw?: string | null): string {
  const c = (raw || '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(c) || /^rgb\(\s*\d+,\s*\d+,\s*\d+\s*\)$/.test(c)) return c;
  return 'rgb(163, 230, 53)';
}

export function renderKpiCards(cards: ExecutiveKpiCard[]): string {
  if (!cards.length) return '';
  const cols = cards.length <= 4 ? cards.length : 3;
  return `<div class="kpi-grid" style="grid-template-columns:repeat(${cols},1fr);">
    ${cards
      .map(
        (c) => `<div class="kpi-card${c.alert ? ' alert' : ''}">
          <div class="kpi-label">${escHtml(c.label)}</div>
          <div class="kpi-val">${escHtml(c.value)}</div>
          <div class="kpi-sub">${escHtml(c.sub)}</div>
        </div>`,
      )
      .join('')}
  </div>`;
}

export function renderBusinessContextHtml(ctx?: BusinessContextSummary | null): string {
  if (!ctx) return '';
  const geo = [ctx.primaryCity, ctx.state, ctx.country].filter(Boolean).join(', ');
  return `
  <h2 class="sec-title">Business &amp; Local Market Profile <span class="sec-tag">${escHtml(ctx.industry || 'Verified Context')}</span></h2>
  <div class="card">
    <div class="grid-2">
      <div>
        <div class="spec-title">Business &amp; Offerings</div>
        <p class="body-p"><strong>${escHtml(ctx.businessName)}</strong>${ctx.businessModel ? ` · ${escHtml(ctx.businessModel)}` : ''}</p>
        ${ctx.summary ? `<p class="body-p" style="font-size:10.5px;">${escHtml(ctx.summary)}</p>` : ''}
        ${
          ctx.offerings.length > 0
            ? `<div class="chip-group">${ctx.offerings.slice(0, 6).map((o) => `<span class="chip chip-geo">${escHtml(o)}</span>`).join('')}</div>`
            : ''
        }
      </div>
      <div>
        <div class="spec-title">Target Geography &amp; Local Footprint</div>
        ${geo ? `<p class="body-p"><strong>Primary Market:</strong> ${escHtml(geo)}</p>` : ''}
        ${
          ctx.coveredAreas.length > 0
            ? `<div class="chip-group"><span class="chip-label">Covered Areas:</span>${ctx.coveredAreas.slice(0, 6).map((a) => `<span class="chip chip-geo">${escHtml(a)}</span>`).join('')}</div>`
            : ''
        }
        ${
          ctx.missingAreas.length > 0
            ? `<div class="chip-group"><span class="chip-label">Uncovered High-Demand Areas:</span>${ctx.missingAreas.slice(0, 6).map((a) => `<span class="chip chip-warn">${escHtml(a)}</span>`).join('')}</div>`
            : ''
        }
        ${
          ctx.localPresence && (ctx.localPresence.rating != null || ctx.localPresence.reviewCount != null)
            ? `<p class="body-p" style="font-size:10.5px;margin-top:6px;"><strong>Google Maps Listing:</strong> ${ctx.localPresence.rating ?? '—'}★ (${fmtNum(ctx.localPresence.reviewCount)} reviews)</p>`
            : ''
        }
      </div>
    </div>
  </div>`;
}

export function renderFourWeekPlanHtml(plan?: Array<{ week: string; actions: string[] }> | null): string {
  if (!plan || plan.length === 0) return '';
  return `
  <h2 class="sec-title">4-Week Execution Sprint <span class="sec-tag">Week-by-Week Action Plan</span></h2>
  <div class="grid-2">
    ${plan
      .map(
        (w) => `<div class="card" style="margin-bottom:0;">
          <div class="card-title" style="font-size:12px;">${escHtml(w.week)}</div>
          <ul class="compact-list">${w.actions.map((x) => `<li>${escHtml(x)}</li>`).join('')}</ul>
        </div>`,
      )
      .join('')}
  </div>`;
}

export function renderPlaybookHtml(playbook?: ReportGrowthPlaybook | null): string {
  if (!playbook) return '';
  const parts: string[] = [];

  if (playbook.businessAngle) {
    parts.push(`
      <div class="exec-box" style="margin-top:14px;">
        <h3>Winning Growth Angle for This Business</h3>
        <p>${escHtml(playbook.businessAngle)}</p>
      </div>`);
  }

  if (playbook.possibilities.length > 0) {
    parts.push(`
      <h2 class="sec-title">Modeled 30 / 60 / 90-Day Growth Scenarios <span class="sec-tag">Illustrative · Not Guaranteed Forecasts</span></h2>
      <p style="font-size:9.5px;color:rgb(100,116,139);margin:-4px 0 8px;">These directional scenarios illustrate possible outcomes assuming confirmed technical fixes are shipped; actual traffic, rankings, and conversions require Search Console and Analytics tracking.</p>
      <div class="grid-3">
        ${playbook.possibilities
          .map((sc) => {
            const cls = sc.tier === 'aggressive' ? 'badge-indigo' : sc.tier === 'realistic' ? 'badge-emerald' : 'badge-slate';
            return `<div class="card" style="margin-bottom:0;">
              <div class="card-head"><span class="badge ${cls}">${escHtml(sc.tier)} · ${escHtml(sc.timeframe)}</span></div>
              <div class="card-title" style="font-size:12px;margin-bottom:4px;">${escHtml(sc.headline)}</div>
              <p class="body-p" style="font-size:10.5px;">${escHtml(sc.expectedOutcome)}</p>
              ${sc.unlocksBy.length ? `<div class="spec-title" style="margin-top:6px;">Unlocked By</div><ul class="compact-list">${sc.unlocksBy.map((u) => `<li>${escHtml(u)}</li>`).join('')}</ul>` : ''}
            </div>`;
          })
          .join('')}
      </div>`);
  }

  if (playbook.methods.length > 0) {
    parts.push(`
      <h2 class="sec-title">Strategic Growth Playbooks <span class="sec-tag">${playbook.methods.length} Tailored Methods</span></h2>
      ${playbook.methods
        .map(
          (m) => `<div class="card">
            <div class="card-head">
              <div>
                <div class="card-title" style="font-size:12.5px;">${escHtml(m.title)}</div>
                <div class="card-sub">${escHtml(m.objective)}</div>
              </div>
              <div style="display:flex;gap:4px;flex-wrap:wrap;justify-content:flex-end;">
                <span class="badge badge-indigo">${escHtml(m.category.replace(/_/g, ' '))}</span>
                <span class="badge badge-slate">Owner: ${escHtml(m.owner)}</span>
                <span class="badge ${m.expectedImpact === 'high' ? 'badge-emerald' : 'badge-amber'}">${escHtml(m.expectedImpact)} impact</span>
              </div>
            </div>
            ${m.whyForThisBusiness ? `<p class="body-p" style="font-size:10.5px;"><strong>Why for this business:</strong> ${escHtml(m.whyForThisBusiness)}</p>` : ''}
            ${m.howToApply.length ? `<ol class="compact-list">${m.howToApply.map((s) => `<li>${escHtml(s)}</li>`).join('')}</ol>` : ''}
            ${m.verifyWith ? `<div class="measure-strip">Verify with: ${escHtml(m.verifyWith)}</div>` : ''}
          </div>`,
        )
        .join('')}`);
  }

  if (playbook.roadmap90Day.length > 0) {
    parts.push(`
      <h2 class="sec-title">90-Day Execution Roadmap — Owner vs. Developer Split <span class="sec-tag">Execution Accountability</span></h2>
      ${playbook.roadmap90Day
        .map(
          (m) => `<div class="card">
            <div class="card-head"><div class="card-title">${escHtml(m.phase)}</div></div>
            ${m.goal ? `<p class="body-p"><strong>Milestone Goal:</strong> ${escHtml(m.goal)}</p>` : ''}
            <div class="grid-2">
              <div class="spec-box" style="margin-top:0;">
                <div class="spec-title">Business Owner / Marketing Tasks</div>
                <ul class="compact-list">${m.ownerTasks.map((t) => `<li>${escHtml(t)}</li>`).join('')}</ul>
              </div>
              <div class="spec-box" style="margin-top:0;">
                <div class="spec-title">Developer / Fix Engine Tasks</div>
                <ul class="compact-list">${m.developerTasks.map((t) => `<li>${escHtml(t)}</li>`).join('')}</ul>
              </div>
            </div>
            ${m.kpiTarget ? `<div class="measure-strip">Checkpoint KPI: ${escHtml(m.kpiTarget)}</div>` : ''}
          </div>`,
        )
        .join('')}`);
  }

  if (playbook.readyToUseAssets.length > 0) {
    const hasPlaceholders = playbook.readyToUseAssets.some((a) =>
      /\[[^\]]+\]/.test(`${a.title} ${a.copyText} ${a.usageNote ?? ''}`),
    );
    const kitTag = hasPlaceholders ? 'Template' : 'Ready to Publish Today';
    parts.push(`
      <h2 class="sec-title">Copy-Paste Growth Kit <span class="sec-tag">${kitTag}</span></h2>
      ${playbook.readyToUseAssets
        .map(
          (asset) => `<div class="card">
            <div class="card-head">
              <div>
                <div class="card-title" style="font-size:12px;">${escHtml(asset.title)}</div>
                <div class="card-sub">Target: ${escHtml(asset.targetUrlOrChannel)}</div>
              </div>
              <span class="badge badge-indigo">${escHtml(asset.kind.replace(/_/g, ' '))}</span>
            </div>
            <pre class="asset-code">${escHtml(asset.copyText)}</pre>
            ${asset.usageNote ? `<p class="body-p" style="font-size:10px;color:rgb(71,85,105);margin:6px 0 0;"><strong>How to deploy:</strong> ${escHtml(asset.usageNote)}</p>` : ''}
          </div>`,
        )
        .join('')}`);
  }

  return parts.join('\n');
}

export function wrapExecutiveDocument(opts: {
  title: string;
  eyebrow: string;
  domain: string;
  subtitle: string;
  gradeLetter: string;
  gradeLabel: string;
  generatedDate: string;
  whiteLabel?: ExecutivePdfWhiteLabel | null;
  bodyHtml: string;
}): string {
  const isWl = Boolean(opts.whiteLabel?.enabled && opts.whiteLabel?.agencyName);
  const brandName = isWl ? opts.whiteLabel!.agencyName! : 'Reigel AI SEO';
  const accent = safeAccent(isWl ? opts.whiteLabel?.brandColor : null);

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${escHtml(opts.title)} — ${escHtml(opts.domain)}</title>
<style>
@page { size: A4; margin: 13mm 12mm 15mm 12mm; }
* { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body {
  margin: 0; padding: 0;
  background: rgb(255,255,255); color: rgb(15,23,42);
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
  font-size: 11.5px; line-height: 1.52;
}
.page-wrap { max-width: 820px; margin: 0 auto; }
.masthead {
  background: rgb(15,23,42); color: rgb(248,250,252);
  border-radius: 12px; padding: 20px 22px 18px;
  border-top: 4px solid ${accent}; margin-bottom: 16px;
}
.masthead-top { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; }
.brand-eyebrow {
  display: inline-flex; align-items: center; gap: 8px;
  font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.1em; color: ${accent};
}
.brand-logo { height: 24px; max-width: 110px; object-fit: contain; border-radius: 4px; background: rgb(255,255,255); padding: 2px 5px; }
.masthead h1 { margin: 6px 0 4px; font-size: 20px; line-height: 1.2; font-weight: 800; color: rgb(255,255,255); }
.masthead-meta { font-size: 11px; color: rgb(203,213,225); }
.grade-box {
  min-width: 120px; text-align: center;
  background: rgba(255,255,255,0.08); border: 1px solid rgba(255,255,255,0.16);
  border-radius: 10px; padding: 8px 12px;
}
.grade-letter { font-size: 22px; font-weight: 900; line-height: 1.1; color: ${accent}; }
.grade-lbl { font-size: 9.5px; color: rgb(226,232,240); margin-top: 2px; font-weight: 600; }

h2.sec-title {
  font-size: 14px; font-weight: 800; color: rgb(15,23,42);
  margin: 20px 0 10px; padding-bottom: 5px; border-bottom: 2px solid rgb(226,232,240);
  display: flex; align-items: center; justify-content: space-between; break-after: avoid;
}
.sec-tag { font-size: 9.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: rgb(100,116,139); }

.exec-box {
  background: rgb(248,250,252); border: 1px solid rgb(226,232,240);
  border-left: 4px solid rgb(15,23,42); border-radius: 8px;
  padding: 12px 15px; margin-bottom: 14px; break-inside: avoid;
}
.exec-box h3 { margin: 0 0 4px; font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.07em; color: rgb(71,85,105); }
.exec-box p { margin: 0; font-size: 12px; color: rgb(15,23,42); }

.kpi-grid { display: grid; gap: 10px; margin-bottom: 14px; }
.kpi-card {
  background: rgb(255,255,255); border: 1px solid rgb(226,232,240);
  border-radius: 9px; padding: 10px 12px; break-inside: avoid;
}
.kpi-card.alert { border-color: rgb(252,165,165); background: rgb(254,242,242); }
.kpi-label { font-size: 9.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: rgb(100,116,139); }
.kpi-val { font-size: 19px; font-weight: 800; color: rgb(15,23,42); margin: 3px 0 2px; line-height: 1.15; }
.kpi-sub { font-size: 10px; color: rgb(71,85,105); }

.chart-card {
  background: rgb(255,255,255); border: 1px solid rgb(226,232,240);
  border-radius: 10px; padding: 12px 14px; margin-bottom: 12px; break-inside: avoid;
}
.chart-title { font-size: 12px; font-weight: 700; color: rgb(15,23,42); }
.chart-sub { font-size: 10px; color: rgb(100,116,139); margin-top: 1px; }

.card {
  background: rgb(255,255,255); border: 1px solid rgb(226,232,240);
  border-radius: 10px; padding: 12px 14px; margin-bottom: 10px; break-inside: avoid;
}
.card-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; margin-bottom: 6px; }
.card-title { font-size: 13px; font-weight: 800; color: rgb(15,23,42); }
.card-sub { font-size: 10.5px; color: rgb(71,85,105); margin-top: 1px; }
.body-p { margin: 4px 0 8px; color: rgb(30,41,59); }

.badge {
  display: inline-block; padding: 2px 8px; border-radius: 999px;
  font-size: 9.5px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.05em; white-space: nowrap;
}
.badge-emerald { background: rgb(209,250,229); color: rgb(6,95,70); }
.badge-amber { background: rgb(254,243,199); color: rgb(146,64,14); }
.badge-rose { background: rgb(254,226,226); color: rgb(153,27,27); }
.badge-indigo { background: rgb(224,231,255); color: rgb(55,48,163); }
.badge-slate { background: rgb(241,245,249); color: rgb(51,65,85); }

.chip-group { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; margin: 6px 0; }
.chip-label { font-size: 10px; font-weight: 700; color: rgb(71,85,105); margin-right: 3px; }
.chip { display: inline-block; padding: 2px 7px; border-radius: 5px; font-size: 10px; font-weight: 600; }
.chip-geo { background: rgb(236,253,245); color: rgb(6,95,70); border: 1px solid rgb(167,243,208); }
.chip-warn { background: rgb(255,251,235); color: rgb(146,64,14); border: 1px solid rgb(253,230,138); }
.chip-kw { background: rgb(248,250,252); color: rgb(30,41,59); border: 1px solid rgb(203,213,225); }

.spec-box {
  background: rgb(248,250,252); border: 1px solid rgb(226,232,240);
  border-radius: 8px; padding: 9px 11px; margin-top: 8px;
}
.spec-title { font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.06em; color: rgb(71,85,105); margin-bottom: 5px; }

.grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.grid-3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }

code {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 10px; background: rgb(241,245,249); color: rgb(15,23,42);
  padding: 1px 5px; border-radius: 4px; word-break: break-all;
}
pre.asset-code {
  margin: 6px 0 0; padding: 9px 11px;
  background: rgb(15,23,42); color: rgb(241,245,249); border-radius: 7px;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 10px; line-height: 1.48;
  white-space: pre-wrap; word-break: break-word;
}
table.data-table { width: 100%; border-collapse: collapse; font-size: 10.5px; margin: 8px 0 12px; }
table.data-table th {
  background: rgb(241,245,249); color: rgb(30,41,59); text-align: left;
  padding: 6px 8px; font-weight: 700; border-bottom: 1.5px solid rgb(203,213,225);
}
table.data-table td {
  padding: 6px 8px; border-bottom: 1px solid rgb(226,232,240); color: rgb(15,23,42); vertical-align: top;
}
table.data-table td.num, table.data-table th.num { text-align: right; white-space: nowrap; }

ul.compact-list, ol.compact-list { margin: 5px 0 0; padding-left: 17px; color: rgb(30,41,59); }
ul.compact-list li, ol.compact-list li { margin-bottom: 3px; }

.evidence-strip {
  background: rgb(248,250,252); border-left: 3px solid rgb(100,116,139);
  padding: 5px 9px; font-size: 10.5px; color: rgb(51,65,85);
  margin: 6px 0; border-radius: 0 5px 5px 0;
}
.measure-strip { margin-top: 6px; font-size: 10.5px; color: rgb(4,120,87); font-weight: 600; }

.doc-footer {
  margin-top: 22px; padding-top: 10px; border-top: 1.5px solid rgb(226,232,240);
  display: flex; justify-content: space-between; font-size: 9.5px; color: rgb(100,116,139);
}
</style>
</head>
<body>
<div class="page-wrap">
  <div class="masthead">
    <div class="masthead-top">
      <div>
        <div class="brand-eyebrow">
          ${isWl && opts.whiteLabel?.logoUrl ? `<img class="brand-logo" src="${escHtml(opts.whiteLabel.logoUrl)}" alt="${escHtml(brandName)}" />` : ''}
          <span>${escHtml(brandName)} · ${escHtml(opts.eyebrow)}</span>
        </div>
        <h1>${escHtml(opts.title)}: ${escHtml(opts.domain)}</h1>
        <div class="masthead-meta">${escHtml(opts.subtitle)}</div>
        ${isWl && opts.whiteLabel?.contactLine ? `<div class="masthead-meta" style="margin-top:3px;">${escHtml(opts.whiteLabel.contactLine)}</div>` : ''}
      </div>
      <div class="grade-box">
        <div class="grade-letter">${escHtml(opts.gradeLetter)}</div>
        <div class="grade-lbl">${escHtml(opts.gradeLabel)}</div>
      </div>
    </div>
  </div>

  ${opts.bodyHtml}

  <div class="doc-footer">
    <div>${escHtml(isWl && opts.whiteLabel?.footerText ? opts.whiteLabel.footerText : `${brandName} · Confidential ${opts.title} for ${opts.domain}`)}</div>
    <div>Generated ${escHtml(opts.generatedDate)}</div>
  </div>
</div>
</body>
</html>`;
}

/**
 * Renders any Executive HTML document into a pixel-perfect A4 PDF buffer via
 * headless Playwright Chromium with running page numbers and zero browser print chrome.
 */
export async function renderHtmlToPdfBuffer(
  html: string,
  footerLabel: string,
  domain: string,
): Promise<Buffer> {
  const safeBrand = footerLabel.replace(/[<>&"]/g, '');
  const safeDomain = domain.replace(/[<>&"]/g, '');

  const { chromium } = await import('playwright');
  const browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  });
  try {
    const context = await browser.newContext({
      javaScriptEnabled: false,
      serviceWorkers: 'block',
      ignoreHTTPSErrors: false,
    });
    const page = await context.newPage();
    // Guard every external asset fetch (e.g. agency white-label logoUrl) against SSRF / private networks.
    await page.route('**/*', (route) => {
      const reqUrl = route.request().url();
      if (reqUrl.startsWith('data:') || reqUrl === 'about:blank') {
        return route.continue();
      }
      return handleBrowserPublicRoute(route as any, {
        blockMedia: false,
        blockThirdPartyStylesheets: false,
        blockTrackers: true,
        timeoutMs: 8000,
      });
    });
    await page.setContent(html, { waitUntil: 'load', timeout: 15000 });
    const pdfBytes = await page.pdf({
      format: 'A4',
      printBackground: true,
      displayHeaderFooter: true,
      headerTemplate: '<div></div>',
      footerTemplate: `<div style="width:100%;font-size:8.5px;font-family:-apple-system,Segoe UI,Roboto,sans-serif;color:#64748b;padding:0 14mm;display:flex;justify-content:space-between;align-items:center;"><span>${safeBrand} (${safeDomain})</span><span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span></div>`,
      margin: { top: '12mm', bottom: '16mm', left: '10mm', right: '10mm' },
    });
    await context.close().catch(() => undefined);
    return Buffer.from(pdfBytes);
  } finally {
    await browser.close().catch(() => undefined);
  }
}
