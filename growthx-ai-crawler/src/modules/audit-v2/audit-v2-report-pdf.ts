import { ExecutivePdfWhiteLabel, escHtml, fmtNum, wrapExecutiveDocument } from '../report-context/executive-pdf-chrome';
import { AuditV2ReportPayload } from './audit-v2-report.service';

export function renderAuditV2PdfHtml(
  report: AuditV2ReportPayload,
  whiteLabel?: ExecutivePdfWhiteLabel | null,
): string {
  const { executive: ex, roadmap, solutionCards, readyToUseAssets, opportunities, notApplicable, couldNotVerify } = report;

  const execHtml = `
    <div class="card">
      <div class="card-head">
        <div class="card-title">1. Executive Summary · ${escHtml(ex.label)} (${fmtNum(ex.score)}/100)</div>
        <span class="badge badge-slate">${escHtml(ex.businessType.businessType)} · ${escHtml(ex.businessType.platform)}</span>
      </div>
      <p style="font-size:11px;margin:4px 0 8px;">${escHtml(ex.summary)}</p>
      <div style="font-size:10.5px;"><strong>Top 3 Issues:</strong> ${
        ex.top3Issues.length
          ? ex.top3Issues.map((i) => `${escHtml(i.title)} (${escHtml(i.severity)} · ${fmtNum(i.affected_count)})`).join(' · ')
          : 'None'
      }</div>
      <div style="font-size:10.5px;margin-top:4px;"><strong>What Is Working:</strong> ${ex.whatIsWorking.map(escHtml).join(' · ')}</div>
    </div>`;

  const roadmapHtml = `
    <div class="card">
      <div class="card-title">2. Priority Roadmap</div>
      <div class="grid-3" style="margin-top:6px;font-size:10px;">
        <div><strong>This Week</strong><ul>${roadmap.this_week.map((r) => `<li>${escHtml(r.title)} (${escHtml(r.owner)}, ${r.hours}h)</li>`).join('') || '<li>None</li>'}</ul></div>
        <div><strong>This Month</strong><ul>${roadmap.this_month.map((r) => `<li>${escHtml(r.title)} (${escHtml(r.owner)}, ${r.hours}h)</li>`).join('') || '<li>None</li>'}</ul></div>
        <div><strong>Next 90 Days</strong><ul>${roadmap.next_90_days.map((r) => `<li>${escHtml(r.title)} (${escHtml(r.owner)}, ${r.hours}h)</li>`).join('') || '<li>None</li>'}</ul></div>
      </div>
    </div>`;

  const cardsHtml = solutionCards
    .map(
      (c, i) => `
    <div class="card">
      <div class="card-head">
        <div class="card-title">3.${i + 1}. ${escHtml(c.title)}</div>
        <span class="badge badge-slate">${escHtml(c.severity)} · ${escHtml(c.evidence_tier)} · ${fmtNum(c.affected_count)} URLs</span>
      </div>
      <p style="font-size:10.5px;"><strong>What we found:</strong> ${escHtml(c.what_we_found)}</p>
      <p style="font-size:10.5px;"><strong>How to fix:</strong> ${escHtml(c.how_to_fix.summary)}</p>
      <ol class="compact-list" style="font-size:10px;">${c.how_to_fix.steps.map((s) => `<li>[${escHtml(s.owner)} · ${escHtml(s.time)}] ${escHtml(s.action)}</li>`).join('')}</ol>
      <p style="font-size:9.5px;color:rgb(71,85,105);"><strong>Verify:</strong> ${c.how_to_verify.map(escHtml).join(' · ')}</p>
    </div>`,
    )
    .join('');

  const assetsHtml = `
    <div class="card">
      <div class="card-head">
        <div class="card-title">4. Ready-to-Use Assets</div>
        <span class="badge badge-amber">${escHtml(readyToUseAssets.draftNotice)}</span>
      </div>
      <p style="font-size:10px;">Titles &amp; Meta drafts: ${fmtNum(readyToUseAssets.titlesAndMeta.length)} · JSON-LD blocks: ${fmtNum(readyToUseAssets.jsonLdBlocks.length)} · Internal Link rows: ${fmtNum(readyToUseAssets.internalLinkTable.length)} · FAQ drafts: ${fmtNum(readyToUseAssets.faqDrafts.length)}</p>
    </div>`;

  const oppHtml = `
    <div class="card">
      <div class="card-head">
        <div class="card-title">5. Opportunities &amp; Keyword Ideas</div>
        <span class="badge badge-slate">${opportunities.illustrative ? 'Illustrative · Not Measured' : 'Search Console Connected'}</span>
      </div>
      <p style="font-size:10px;">${escHtml(opportunities.note)}</p>
    </div>`;

  const naHtml = `
    <div class="card">
      <div class="card-title">6. Not Applicable &amp; What We Could Not Verify</div>
      <ul class="compact-list" style="font-size:10px;">
        ${notApplicable.map((n) => `<li><strong>${escHtml(n.checkId)}:</strong> ${escHtml(n.notApplicableReason || 'Not applicable')}</li>`).join('')}
        ${couldNotVerify.map((m) => `<li><strong>Unverified:</strong> ${escHtml(m)}</li>`).join('')}
      </ul>
    </div>`;

  return wrapExecutiveDocument({
    title: 'Website Audit V2 Report',
    eyebrow: 'Reigel Accuracy Engine V2',
    domain: ex.domain,
    subtitle: `${ex.businessType.businessType} · ${ex.businessType.platform} · ${ex.label}`,
    gradeLetter: ex.label.split(' ')[0] || 'N/A',
    gradeLabel: ex.label,
    generatedDate: report.generatedAt.slice(0, 10),
    whiteLabel,
    bodyHtml: [execHtml, roadmapHtml, cardsHtml, assetsHtml, oppHtml, naHtml].join('\n'),
  });
}
