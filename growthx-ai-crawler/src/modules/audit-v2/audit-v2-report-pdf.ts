import { ExecutivePdfWhiteLabel, escHtml, fmtNum, wrapExecutiveDocument } from '../report-context/executive-pdf-chrome';
import { AuditV2ReportPayload } from './audit-v2-report.service';
import { GOOGLE_DOCUMENTATION_REGISTRY, SEO_RULES_VERSION, getSeoRuleDefinition } from './seo-rule-registry';

function severityBadgeClass(sev: string): string {
  switch (String(sev || '').toUpperCase()) {
    case 'CRITICAL':
      return 'badge-red';
    case 'HIGH':
      return 'badge-amber';
    case 'MEDIUM':
      return 'badge-blue';
    case 'LOW':
    case 'ADVISORY':
    default:
      return 'badge-slate';
  }
}

function clickableUrl(url: string): string {
  const safe = escHtml(url);
  if (/^https?:\/\//i.test(url)) {
    return `<a href="${safe}" target="_blank" rel="noopener noreferrer" style="color:rgb(37,99,235);text-decoration:underline;word-break:break-all;">${safe}</a>`;
  }
  return `<span style="word-break:break-all;">${safe}</span>`;
}

/**
 * Premium 9-Section A4 Audit PDF Renderer (Executive & Developer Views).
 *
 * Driven 100% from a single finalized report snapshot so every score, severity,
 * URL count, and limitation matches the dashboard and CSV exports identically.
 */
export function renderAuditV2PdfHtml(
  report: AuditV2ReportPayload,
  whiteLabel?: ExecutivePdfWhiteLabel | null,
  view: 'executive' | 'developer' = 'executive',
): string {
  const { executive: ex, roadmap, solutionCards, readyToUseAssets, opportunities, notApplicable, couldNotVerify } = report;
  const isDev = view === 'developer';
  const biz = ex.businessType;

  const criticalCount = solutionCards.filter((c) => c.severity === 'CRITICAL').length;
  const highCount = solutionCards.filter((c) => c.severity === 'HIGH').length;
  const mediumCount = solutionCards.filter((c) => c.severity === 'MEDIUM').length;
  const lowCount = solutionCards.filter((c) => c.severity === 'LOW').length;
  const advisoryCount = solutionCards.filter((c) => c.severity === 'ADVISORY').length;
  const totalUniqueUrls = new Set(solutionCards.flatMap((c) => c.affected_urls_sample || [])).size;

  // SECTION 1 — EXECUTIVE OVERVIEW (keeps "1. Executive Summary" marker for report contract compatibility)
  const section1Html = `
    <div class="card" style="break-inside:avoid;">
      <div class="card-head">
        <div class="card-title">1. Executive Summary &amp; Overview · ${escHtml(ex.label)} (${fmtNum(ex.score)}/100)</div>
        <span class="badge badge-slate">${escHtml(isDev ? 'Developer View' : 'Executive View')} · ${escHtml(biz.businessType)} · ${escHtml(biz.platform)}</span>
      </div>
      <p style="font-size:11px;margin:4px 0 8px;line-height:1.5;">${escHtml(ex.summary)}</p>
      <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:8px 0;font-size:10px;">
        <div style="padding:8px;border:1px solid rgb(226,232,240);border-radius:6px;">
          <div style="color:rgb(100,116,139);">Technical Health</div>
          <div style="font-size:15px;font-weight:700;">${fmtNum(ex.score)}/100</div>
          <div style="color:rgb(100,116,139);font-size:8.5px;">Reigel internal score</div>
        </div>
        <div style="padding:8px;border:1px solid rgb(226,232,240);border-radius:6px;">
          <div style="color:rgb(100,116,139);">Business Model</div>
          <div style="font-size:11px;font-weight:700;">${escHtml(biz.granularBusinessModel || biz.businessType)}</div>
          <div style="color:rgb(100,116,139);font-size:8.5px;">Confidence: ${escHtml(biz.confidence)} (${biz.confidenceScore}%)</div>
        </div>
        <div style="padding:8px;border:1px solid rgb(226,232,240);border-radius:6px;">
          <div style="color:rgb(100,116,139);">Primary Objective</div>
          <div style="font-size:9.5px;font-weight:600;">${escHtml(biz.primaryObjective || 'Organic visibility & conversions')}</div>
        </div>
        <div style="padding:8px;border:1px solid rgb(226,232,240);border-radius:6px;">
          <div style="color:rgb(100,116,139);">Actionable Findings</div>
          <div style="font-size:11px;font-weight:700;">${criticalCount} Crit · ${highCount} High · ${mediumCount} Med · ${lowCount} Low</div>
          <div style="color:rgb(100,116,139);font-size:8.5px;">${advisoryCount} advisory · ${fmtNum(totalUniqueUrls)} unique URLs</div>
        </div>
      </div>
      <div style="font-size:10.5px;margin-top:6px;"><strong>Top 3 Recommended Actions:</strong> ${
        ex.top3Issues.length
          ? ex.top3Issues.map((i) => `${escHtml(i.title)} (${escHtml(i.severity)} · ${fmtNum(i.affected_count)} URLs)`).join(' · ')
          : 'No critical or high blockers detected within crawl scope.'
      }</div>
      <div style="font-size:10.5px;margin-top:4px;"><strong>What Is Working Well:</strong> ${ex.whatIsWorking.map(escHtml).join(' · ')}</div>
      <div style="font-size:9.5px;color:rgb(71,85,105);margin-top:6px;">
        <strong>Important Note:</strong> Reigel's Technical Health Score is an internal diagnostic index based on crawled evidence — it is not Google's ranking score and a third-party crawl does not guarantee Google indexing.
      </div>
    </div>`;

  // SECTION 2 — WEBSITE HEALTH BREAKDOWN + IMPLEMENTATION ROADMAP
  const sevBuckets: Array<[string, number]> = [
    ['Critical Blockers', criticalCount],
    ['High Technical Issues', highCount],
    ['Medium Optimizations', mediumCount],
    ['Low Cleanup Items', lowCount],
    ['Advisory Opportunities', advisoryCount],
  ];
  const section2BreakdownHtml = `
    <div class="card" style="break-inside:avoid;">
      <div class="card-head">
        <div class="card-title">Website Health Breakdown</div>
        <span class="badge badge-slate">Report v${escHtml(report.version)} · Registry v${escHtml(SEO_RULES_VERSION)}</span>
      </div>
      <table style="width:100%;border-collapse:collapse;font-size:10px;margin-top:6px;">
        <thead>
          <tr style="border-bottom:1px solid rgb(203,213,225);text-align:left;">
            <th style="padding:5px 4px;">Audit Dimension</th>
            <th style="padding:5px 4px;">Issue Groups</th>
            <th style="padding:5px 4px;">Status</th>
          </tr>
        </thead>
        <tbody>
          ${sevBuckets
            .map(
              ([cat, cnt]) => `
            <tr style="border-bottom:1px solid rgb(241,245,249);">
              <td style="padding:5px 4px;font-weight:600;">${escHtml(cat)}</td>
              <td style="padding:5px 4px;">${fmtNum(cnt)}</td>
              <td style="padding:5px 4px;">${cnt === 0 ? 'Clear' : cat.includes('Critical') ? 'Immediate Action' : cat.includes('High') ? 'Priority Fix' : 'Review Recommended'}</td>
            </tr>`,
            )
            .join('')}
        </tbody>
      </table>
    </div>`;

  // SECTION 3 — PRIORITIZED ACTION PLAN & ROADMAP (keeps "2. Priority Roadmap" marker)
  const section3RoadmapHtml = `
    <div class="card" style="break-inside:avoid;">
      <div class="card-title">2. Priority Roadmap &amp; Prioritized Action Plan</div>
      <div class="grid-3" style="margin-top:6px;font-size:10px;">
        <div><strong>Immediate Priority</strong><ul>${roadmap.this_week.map((r) => `<li>${escHtml(r.title)} (${escHtml(r.owner)}, ${r.hours}h)</li>`).join('') || '<li>No urgent blockers</li>'}</ul></div>
        <div><strong>Short-Term Sprint</strong><ul>${roadmap.this_month.map((r) => `<li>${escHtml(r.title)} (${escHtml(r.owner)}, ${r.hours}h)</li>`).join('') || '<li>None queued</li>'}</ul></div>
        <div><strong>Ongoing Optimization</strong><ul>${roadmap.next_90_days.map((r) => `<li>${escHtml(r.title)} (${escHtml(r.owner)}, ${r.hours}h)</li>`).join('') || '<li>Monitor via recrawls</li>'}</ul></div>
      </div>
      ${
        solutionCards.length > 0
          ? `<table style="width:100%;border-collapse:collapse;font-size:9.5px;margin-top:8px;">
              <thead>
                <tr style="border-bottom:1px solid rgb(203,213,225);text-align:left;">
                  <th style="padding:4px;">Issue</th>
                  <th style="padding:4px;">Severity</th>
                  <th style="padding:4px;">Confidence</th>
                  <th style="padding:4px;">Affected URLs</th>
                  <th style="padding:4px;">Effort / Impact</th>
                  <th style="padding:4px;">Owner</th>
                </tr>
              </thead>
              <tbody>
                ${solutionCards
                  .map(
                    (c) => `
                  <tr style="border-bottom:1px solid rgb(241,245,249);">
                    <td style="padding:4px;font-weight:600;">${escHtml(c.title)}</td>
                    <td style="padding:4px;"><span class="badge ${severityBadgeClass(c.severity)}">${escHtml(c.severity)}</span></td>
                    <td style="padding:4px;">${escHtml(c.evidence_tier)}</td>
                    <td style="padding:4px;">${fmtNum(c.affected_count)}</td>
                    <td style="padding:4px;">${escHtml(c.effort)} / ${escHtml(c.impact)}</td>
                    <td style="padding:4px;">${escHtml(c.how_to_fix.steps[0]?.owner || 'developer')}</td>
                  </tr>`,
                  )
                  .join('')}
              </tbody>
            </table>`
          : ''
      }
    </div>`;

  // SECTION 4 — DETAILED ISSUE CARDS (Executive shows top 10 crisp summaries; Developer shows full technical steps, code, URLs & rule refs)
  const visibleCards = isDev ? solutionCards : solutionCards.slice(0, 12);
  const section4CardsHtml = visibleCards
    .map((c, i) => {
      const ruleDef = getSeoRuleDefinition(c.issue_id);
      const maxUrls = isDev ? 15 : 5;
      const sampleUrls = (c.affected_urls_sample || []).slice(0, maxUrls);
      const urlLabel =
        c.affected_count > sampleUrls.length
          ? `Showing ${sampleUrls.length} of ${fmtNum(c.affected_count)} affected URLs (full list in CSV export)`
          : `${fmtNum(sampleUrls.length)} affected URL(s)`;
      return `
    <div class="card" style="break-inside:avoid;">
      <div class="card-head">
        <div class="card-title">3.${i + 1}. ${escHtml(c.title)}</div>
        <span class="badge ${severityBadgeClass(c.severity)}">${escHtml(c.severity)} · ${escHtml(c.evidence_tier)} · ${fmtNum(c.affected_count)} URLs</span>
      </div>
      <div style="font-size:9px;color:rgb(100,116,139);margin-bottom:4px;">
        Rule ID: <code>${escHtml(c.issue_id)}</code>
        ${ruleDef ? ` · Source: <strong>${escHtml(ruleDef.source_type)}</strong>` : ''}
        ${ruleDef?.google_documentation_url ? ` · <a href="${escHtml(ruleDef.google_documentation_url)}" style="color:rgb(37,99,235);">Google Docs</a>` : ''}
      </div>
      <p style="font-size:10.5px;margin:4px 0;"><strong>Observed Problem:</strong> ${escHtml(c.what_we_found)}</p>
      <p style="font-size:10.5px;margin:4px 0;"><strong>Why It Matters:</strong> ${escHtml(c.why_it_matters_for_you)}</p>
      <p style="font-size:10.5px;margin:4px 0;"><strong>Recommended Solution:</strong> ${escHtml(c.how_to_fix.summary)}</p>
      <ol class="compact-list" style="font-size:10px;margin:4px 0 6px;">${c.how_to_fix.steps.map((s) => `<li>[${escHtml(s.owner)} · ${escHtml(s.time)}] ${escHtml(s.action)}</li>`).join('')}</ol>
      ${
        isDev && c.how_to_fix.ready_to_use?.content
          ? `<pre style="background:rgb(248,250,252);border:1px solid rgb(226,232,240);padding:6px;border-radius:4px;font-size:8.5px;white-space:pre-wrap;word-break:break-word;margin:4px 0;">${escHtml(c.how_to_fix.ready_to_use.content)}</pre>`
          : ''
      }
      ${
        sampleUrls.length > 0
          ? `<div style="font-size:9px;margin:4px 0;"><strong>${urlLabel}:</strong><ul class="compact-list">${sampleUrls.map((u: string) => `<li>${clickableUrl(u)}</li>`).join('')}</ul></div>`
          : ''
      }
      <p style="font-size:9.5px;color:rgb(71,85,105);margin:4px 0 0;"><strong>How to Verify:</strong> ${c.how_to_verify.map(escHtml).join(' · ')}</p>
    </div>`;
    })
    .join('');

  // SECTION 5 & 6 — READY-TO-USE ASSETS & ARCHITECTURE + BUSINESS OPPORTUNITIES
  const section5AssetsHtml = `
    <div class="card" style="break-inside:avoid;">
      <div class="card-head">
        <div class="card-title">4. Ready-to-Use Assets &amp; Website Architecture</div>
        <span class="badge badge-amber">${escHtml(readyToUseAssets.draftNotice)}</span>
      </div>
      <p style="font-size:10px;">
        Titles &amp; Meta drafts: ${fmtNum(readyToUseAssets.titlesAndMeta.length)} ·
        JSON-LD blocks: ${fmtNum(readyToUseAssets.jsonLdBlocks.length)} ·
        Internal Link recommendations: ${fmtNum(readyToUseAssets.internalLinkTable.length)} ·
        FAQ drafts: ${fmtNum(readyToUseAssets.faqDrafts.length)}
      </p>
      ${
        readyToUseAssets.internalLinkTable.length > 0
          ? `<table style="width:100%;border-collapse:collapse;font-size:9px;margin-top:6px;">
              <thead>
                <tr style="border-bottom:1px solid rgb(203,213,225);text-align:left;">
                  <th style="padding:3px;">Source Page</th>
                  <th style="padding:3px;">Destination Page</th>
                  <th style="padding:3px;">Suggested Anchor</th>
                </tr>
              </thead>
              <tbody>
                ${readyToUseAssets.internalLinkTable
                  .slice(0, isDev ? 15 : 6)
                  .map(
                    (row) => `
                  <tr style="border-bottom:1px solid rgb(241,245,249);">
                    <td style="padding:3px;">${clickableUrl(row.sourceUrl)}</td>
                    <td style="padding:3px;">${clickableUrl(row.targetUrl)}</td>
                    <td style="padding:3px;">${escHtml(row.anchorText)}</td>
                  </tr>`,
                  )
                  .join('')}
              </tbody>
            </table>`
          : ''
      }
    </div>`;

  // SECTION 6 & 7 — BUSINESS-SPECIFIC OPPORTUNITIES & SEARCH PERFORMANCE
  const section6OppHtml = `
    <div class="card" style="break-inside:avoid;">
      <div class="card-head">
        <div class="card-title">5. Opportunities, Business Context &amp; Search Performance</div>
        <span class="badge badge-slate">${opportunities.illustrative ? 'Search Console Not Connected · Illustrative Only' : 'Search Console Verified'}</span>
      </div>
      <p style="font-size:10px;margin:4px 0;">${escHtml(opportunities.note)}</p>
      ${
        biz.headquartersLocation || (biz.targetGeographies && biz.targetGeographies.length > 0)
          ? `<p style="font-size:9.5px;color:rgb(71,85,105);margin:4px 0;">
              ${biz.headquartersLocation ? `<strong>Headquarters:</strong> ${escHtml(biz.headquartersLocation)} · ` : ''}
              ${biz.targetGeographies?.length ? `<strong>Target Markets:</strong> ${biz.targetGeographies.map(escHtml).join(', ')}` : ''}
            </p>`
          : ''
      }
    </div>`;

  // SECTION 8 & 9 — NOT APPLICABLE, LIMITATIONS & TECHNICAL APPENDIX (keeps "6. Not Applicable & What We Could Not Verify" marker)
  const docRefs = Object.values(GOOGLE_DOCUMENTATION_REGISTRY).slice(0, 6);
  const section9AppendixHtml = `
    <div class="card" style="break-inside:avoid;">
      <div class="card-title">6. Not Applicable &amp; What We Could Not Verify (Technical Appendix)</div>
      <ul class="compact-list" style="font-size:10px;margin:4px 0 8px;">
        ${notApplicable.map((n) => `<li><strong>${escHtml(n.checkId)}:</strong> ${escHtml(n.notApplicableReason || 'Excluded by business/page context')}</li>`).join('') || '<li>No rules excluded by business context.</li>'}
        ${couldNotVerify.map((m) => `<li><strong>Limitation / Unverified:</strong> ${escHtml(m)}</li>`).join('')}
      </ul>
      <div style="font-size:9px;color:rgb(71,85,105);border-top:1px solid rgb(226,232,240);padding-top:6px;">
        <strong>Methodology &amp; Provenance:</strong>
        Crawl Job ID: <code>${escHtml(report.crawlJobId || 'N/A')}</code> ·
        Report Version: <code>${escHtml(report.version)}</code> (Rule Registry v${escHtml(SEO_RULES_VERSION)}) ·
        Generated: ${escHtml(report.generatedAt)} ·
        View: ${escHtml(view)}<br/>
        <strong>Scoring:</strong> Health Score ${fmtNum(ex.score)}/100 (${escHtml(ex.label)}), critical blockers: ${fmtNum(ex.criticalIssues)}.<br/>
        <strong>Official Google References:</strong> ${docRefs.map((d) => `<a href="${escHtml(d.url)}" style="color:rgb(37,99,235);">${escHtml(d.title)}</a>`).join(' · ')}
      </div>
    </div>`;

  return wrapExecutiveDocument({
    title: isDev ? 'Technical SEO Audit — Developer Report' : 'Website Audit V2 — Executive Report',
    eyebrow: isDev ? 'Reigel Enterprise Audit Engine · Developer View' : 'Reigel Enterprise Audit Engine · Executive View',
    domain: ex.domain,
    subtitle: `${biz.granularBusinessModel || biz.businessType} · ${biz.detailedPlatform || biz.platform} · ${ex.label}`,
    gradeLetter: ex.label.split(' ')[0] || 'N/A',
    gradeLabel: ex.label,
    generatedDate: report.generatedAt.slice(0, 10),
    whiteLabel,
    bodyHtml: [
      section1Html,
      section2BreakdownHtml,
      section3RoadmapHtml,
      section4CardsHtml,
      section5AssetsHtml,
      section6OppHtml,
      section9AppendixHtml,
    ].join('\n'),
  });
}
