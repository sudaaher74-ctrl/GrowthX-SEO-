/**
 * Boardroom Executive HTML → PDF Renderer for Competitor Intelligence Reports.
 */
import type { CompetitorIntelReport, ReportFacts } from './competitor-intel-report.service';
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

function competitiveGrade(facts: ReportFacts): { letter: string; label: string } {
  const youPages = facts.you?.pagesCrawled ?? 0;
  const crawledRivals = facts.rivals.filter((r) => r.advantages != null);
  if (facts.rivals.length === 0) return { letter: '—', label: 'Add Rivals' };
  if (crawledRivals.length === 0) return { letter: '—', label: 'Crawl Required' };
  const maxRivalPages = Math.max(...crawledRivals.map((r) => r.pagesCrawled ?? 0), 0);
  const missingTotal = crawledRivals.reduce((s, r) => s + (r.advantages?.missingTopicsTotal ?? 0), 0);
  if (youPages >= maxRivalPages && missingTotal <= 5) return { letter: 'A', label: 'Category Leader' };
  if (missingTotal <= 15) return { letter: 'B', label: 'Strong Challenger' };
  if (missingTotal <= 40) return { letter: 'C', label: 'Content & Area Gaps' };
  return { letter: 'D', label: 'Rivals Ahead · Attack Plan' };
}

function renderSiteFootprintSvg(facts: ReportFacts): string {
  const entries: Array<{ label: string; pages: number; isYou: boolean }> = [];
  if (facts.you) {
    entries.push({ label: `${facts.you.domain} (You)`, pages: facts.you.pagesCrawled ?? 0, isYou: true });
  }
  for (const r of facts.rivals.slice(0, 6)) {
    entries.push({ label: r.domain || r.name, pages: r.pagesCrawled ?? 0, isYou: false });
  }
  if (entries.length < 2) return '';
  const maxPages = Math.max(...entries.map((e) => e.pages), 1);
  const rowH = 27;
  const h = entries.length * rowH + 8;

  const rows = entries
    .map((e, i) => {
      const y = i * rowH + 4;
      const barW = Math.max(e.pages > 0 ? 5 : 0, Math.round((e.pages / maxPages) * 240));
      const color = e.isYou ? 'rgb(16,185,129)' : 'rgb(100,116,139)';
      return `
      <g transform="translate(0,${y})">
        <text x="0" y="14" font-size="10.5" font-weight="${e.isYou ? '800' : '600'}" fill="${e.isYou ? 'rgb(4,120,87)' : 'rgb(15,23,42)'}">${escHtml(e.label.slice(0, 26))}</text>
        <rect x="180" y="3" width="240" height="13" rx="4" fill="rgb(241,245,249)"/>
        ${barW > 0 ? `<rect x="180" y="3" width="${barW}" height="13" rx="4" fill="${color}"/>` : ''}
        <text x="515" y="14" text-anchor="end" font-size="10.5" font-weight="700" fill="rgb(30,41,59)">${escHtml(fmtNum(e.pages))} pages</text>
      </g>`;
    })
    .join('');

  return `
  <div class="chart-card">
    <div class="chart-title">Audited Site Footprint — Your Website vs. Tracked Rivals</div>
    <div class="chart-sub">Emerald marks your website; slate bars compare healthy crawled page scale across competitors</div>
    <svg viewBox="0 0 520 ${h}" width="100%" height="${h}" xmlns="http://www.w3.org/2000/svg" style="display:block;margin-top:8px;">
      ${rows}
    </svg>
  </div>`;
}

function renderAiMentionsRivalSvg(facts: ReportFacts): string {
  if (facts.aiAnswers.asked <= 0) return '';
  const entries: Array<{ label: string; mentions: number; isYou: boolean }> = [
    { label: `${facts.you?.name || facts.you?.domain || 'You'} (You)`, mentions: facts.aiAnswers.namedYou, isYou: true },
    ...facts.rivals
      .filter((r) => r.aiMentions != null)
      .slice(0, 6)
      .map((r) => ({ label: r.name || r.domain, mentions: r.aiMentions ?? 0, isYou: false })),
  ];
  if (entries.length < 2) return '';
  const maxVal = Math.max(...entries.map((e) => e.mentions), 1);
  const rowH = 26;
  const h = entries.length * rowH + 8;

  const rows = entries
    .map((e, i) => {
      const y = i * rowH + 4;
      const barW = Math.max(e.mentions > 0 ? 5 : 0, Math.round((e.mentions / maxVal) * 230));
      const color = e.isYou ? 'rgb(16,185,129)' : 'rgb(99,102,241)';
      return `
      <g transform="translate(0,${y})">
        <text x="0" y="14" font-size="10.5" font-weight="${e.isYou ? '800' : '600'}" fill="${e.isYou ? 'rgb(4,120,87)' : 'rgb(15,23,42)'}">${escHtml(e.label.slice(0, 26))}</text>
        <rect x="180" y="3" width="230" height="13" rx="4" fill="rgb(241,245,249)"/>
        ${barW > 0 ? `<rect x="180" y="3" width="${barW}" height="13" rx="4" fill="${color}"/>` : ''}
        <text x="515" y="14" text-anchor="end" font-size="10.5" font-weight="700" fill="rgb(30,41,59)">${e.mentions} / ${facts.aiAnswers.asked}</text>
      </g>`;
    })
    .join('');

  return `
  <div class="chart-card">
    <div class="chart-title">AI Assistant Recommendations — You vs. Rivals</div>
    <div class="chart-sub">How often ChatGPT, Gemini, Claude &amp; Perplexity named each brand across ${facts.aiAnswers.asked} buyer prompts</div>
    <svg viewBox="0 0 520 ${h}" width="100%" height="${h}" xmlns="http://www.w3.org/2000/svg" style="display:block;margin-top:8px;">
      ${rows}
    </svg>
  </div>`;
}

export function renderCompetitorExecutivePdfHtml(
  report: CompetitorIntelReport,
  whiteLabel?: ExecutivePdfWhiteLabel | null,
): string {
  const { facts, analysis: a, ideas } = report;
  const domain = facts.you?.domain || facts.you?.name || 'Website';
  const grade = competitiveGrade(facts);
  const missingTopicsTotal = facts.rivals.reduce((s, r) => s + (r.advantages?.missingTopicsTotal ?? 0), 0);
  const topRivalAi = Math.max(...facts.rivals.map((r) => r.aiMentions ?? 0), 0);

  const sections: string[] = [];

  if (a?.executiveSummary) {
    sections.push(`
      <div class="exec-box">
        <h3>Competitive Intelligence Verdict</h3>
        <p>${escHtml(a.executiveSummary)}</p>
      </div>`);
  }

  sections.push(
    renderKpiCards([
      { label: 'Tracked Rivals', value: fmtNum(facts.rivals.length), sub: facts.rivals.slice(0, 2).map((r) => r.domain).join(', ') || 'No rivals' },
      { label: 'Your Audited Pages', value: fmtNum(facts.you?.pagesCrawled), sub: facts.you?.domain || 'Own website' },
      {
        label: 'Missing Rival Topics',
        value: fmtNum(missingTopicsTotal),
        sub: 'Commercial pages rivals have & you lack',
        alert: missingTopicsTotal >= 10,
      },
      {
        label: 'Your AI Mentions',
        value: facts.aiAnswers.asked > 0 ? `${facts.aiAnswers.namedYou}/${facts.aiAnswers.asked}` : '—',
        sub: facts.aiAnswers.asked > 0 ? `Top rival: ${topRivalAi}/${facts.aiAnswers.asked}` : 'Run AI Visibility scan',
        alert: facts.aiAnswers.asked > 0 && facts.aiAnswers.namedYou < topRivalAi,
      },
    ]),
  );

  sections.push(renderSiteFootprintSvg(facts));
  sections.push(renderAiMentionsRivalSvg(facts));
  sections.push(renderBusinessContextHtml(facts.businessContext));

  if (a?.whyTheyRank?.length) {
    sections.push(`
      <h2 class="sec-title">Why Your Competitors Rank <span class="sec-tag">Rival Advantage Teardown</span></h2>
      ${a.whyTheyRank
        .map((c) => {
          const tCls = c.threat === 'high' ? 'badge-rose' : c.threat === 'medium' ? 'badge-amber' : 'badge-slate';
          return `<div class="card">
            <div class="card-head">
              <div class="card-title">${escHtml(c.competitor)}</div>
              <span class="badge ${tCls}">${escHtml(c.threat)} threat</span>
            </div>
            <ul class="compact-list">
              ${c.reasons.map((r) => `<li><strong>${escHtml(r.factor)}:</strong> ${escHtml(r.evidence)}</li>`).join('')}
            </ul>
          </div>`;
        })
        .join('')}`);
  }

  if (a?.gaps?.length) {
    sections.push(`
      <h2 class="sec-title">Counter-Attack Gap Queue <span class="sec-tag">${a.gaps.length} Priority Gaps to Close</span></h2>
      ${a.gaps
        .map((g, idx) => {
          const pCls = g.priority === 'high' ? 'badge-rose' : g.priority === 'medium' ? 'badge-amber' : 'badge-slate';
          const eCls = g.effort === 'low' ? 'badge-emerald' : g.effort === 'medium' ? 'badge-amber' : 'badge-slate';
          return `<div class="card">
            <div class="card-head">
              <div>
                <div class="card-title">${idx + 1}. ${escHtml(g.title)}</div>
                ${g.rivals.length ? `<div class="card-sub">Held by: ${escHtml(g.rivals.join(', '))}</div>` : ''}
              </div>
              <div style="display:flex;gap:4px;">
                <span class="badge ${pCls}">${escHtml(g.priority)} priority</span>
                <span class="badge ${eCls}">${escHtml(g.effort)} effort</span>
              </div>
            </div>
            ${g.evidence ? `<div class="evidence-strip"><strong>Evidence:</strong> ${escHtml(g.evidence)}</div>` : ''}
            ${g.whyItHelpsThemRank ? `<p class="body-p">${escHtml(g.whyItHelpsThemRank)}</p>` : ''}
            ${g.howToBeatIt.length ? `<ol class="compact-list">${g.howToBeatIt.map((s) => `<li>${escHtml(s)}</li>`).join('')}</ol>` : ''}
          </div>`;
        })
        .join('')}`);
  }

  if (a?.whereYouLead?.length) {
    sections.push(`
      <div class="card" style="border-left:4px solid rgb(16,185,129);">
        <div class="spec-title" style="color:rgb(4,120,87);">Where You Already Beat Your Rivals</div>
        <ul class="compact-list">${a.whereYouLead.map((w) => `<li>${escHtml(w)}</li>`).join('')}</ul>
      </div>`);
  }

  sections.push(renderFourWeekPlanHtml(a?.plan));
  sections.push(renderPlaybookHtml(a?.playbook));

  if (ideas && (ideas.keywords.length > 0 || ideas.blogIdeas.length > 0)) {
    sections.push(`
      <h2 class="sec-title">Counter-Attack Keywords &amp; Content Briefs <span class="sec-tag">Capture Rival Traffic</span></h2>
      <div class="grid-2">
        ${
          ideas.keywords.length > 0
            ? `<div class="card" style="margin-bottom:0;">
                <div class="spec-title">Target Phrases</div>
                <ul class="compact-list">${ideas.keywords.slice(0, 8).map((k) => `<li><strong>${escHtml(k.phrase)}</strong> — ${escHtml(k.why)}</li>`).join('')}</ul>
              </div>`
            : ''
        }
        ${
          ideas.blogIdeas.length > 0
            ? `<div class="card" style="margin-bottom:0;">
                <div class="spec-title">Pages &amp; Articles to Launch</div>
                <ul class="compact-list">${ideas.blogIdeas.slice(0, 6).map((b) => `<li><strong>${escHtml(b.title)}</strong> (${escHtml(b.keyword)}) — ${escHtml(b.covers)}</li>`).join('')}</ul>
              </div>`
            : ''
        }
      </div>`);
  }

  return wrapExecutiveDocument({
    title: 'Competitor Intelligence & Counter-Attack Blueprint',
    eyebrow: 'Competitive Strategy Deck',
    domain,
    subtitle: `${facts.rivals.length} rival${facts.rivals.length === 1 ? '' : 's'} analyzed · Generated ${report.generatedAt.slice(0, 10)}${facts.businessContext?.primaryCity ? ` · Market: ${facts.businessContext.primaryCity}` : ''}`,
    gradeLetter: grade.letter,
    gradeLabel: grade.label,
    generatedDate: report.generatedAt.slice(0, 10),
    whiteLabel,
    bodyHtml: sections.filter(Boolean).join('\n'),
  });
}
