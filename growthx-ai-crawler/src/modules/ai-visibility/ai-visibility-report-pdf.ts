/**
 * Boardroom Executive HTML → PDF Renderer for AI Visibility Reports.
 */
import type { VisibilityInsights } from './ai-visibility-insights.service';
import {
  ExecutivePdfWhiteLabel,
  escHtml,
  fmtNum,
  renderBusinessContextHtml,
  renderKpiCards,
  renderPlaybookHtml,
  wrapExecutiveDocument,
} from '../report-context/executive-pdf-chrome';

export interface AiVisibilityPdfData {
  domain: string;
  generatedAt: string;
  summary: {
    checked: number;
    cited: number;
    citationSharePct: number;
    failedChecks?: number;
  };
  byAssistant: Array<{
    assistant: string;
    model?: string;
    checked: number;
    cited: number;
    citationSharePct: number;
  }>;
  shareOfVoice: Array<{
    label: string;
    domain?: string | null;
    mentions: number;
    sharePct: number;
    isOwn?: boolean;
  }>;
  questions: Array<{
    text: string;
    outcome: string;
    rivalsCited: string[];
    ownPageUrl?: string | null;
  }>;
  insights: VisibilityInsights | null;
}

function aiGrade(pct: number, checked: number): { letter: string; label: string } {
  if (checked <= 0) return { letter: '—', label: 'Scan Pending' };
  if (pct >= 50) return { letter: 'A+', label: `${Math.round(pct)}% · AI Category Leader` };
  if (pct >= 30) return { letter: 'A', label: `${Math.round(pct)}% · Strong Presence` };
  if (pct >= 15) return { letter: 'B', label: `${Math.round(pct)}% · Growing Visibility` };
  if (pct > 0) return { letter: 'C', label: `${Math.round(pct)}% · Early Citations` };
  return { letter: 'D', label: '0% · Not Cited Yet' };
}

function renderAssistantChartSvg(byAssistant: AiVisibilityPdfData['byAssistant']): string {
  if (!byAssistant.length) return '';
  const rowH = 28;
  const h = byAssistant.length * rowH + 8;

  const rows = byAssistant
    .map((a, i) => {
      const y = i * rowH + 4;
      const pct = Math.max(0, Math.min(100, Math.round(a.citationSharePct)));
      const barW = Math.max(pct > 0 ? 5 : 0, Math.round((pct / 100) * 240));
      const color = pct >= 40 ? 'rgb(16,185,129)' : pct >= 15 ? 'rgb(99,102,241)' : 'rgb(245,158,11)';
      return `
      <g transform="translate(0,${y})">
        <text x="0" y="14" font-size="10.5" font-weight="700" fill="rgb(15,23,42)">${escHtml(a.assistant.slice(0, 20))}</text>
        <rect x="145" y="3" width="240" height="13" rx="4" fill="rgb(241,245,249)"/>
        ${barW > 0 ? `<rect x="145" y="3" width="${barW}" height="13" rx="4" fill="${color}"/>` : ''}
        <text x="395" y="14" font-size="10.5" font-weight="700" fill="rgb(30,41,59)">${pct}%</text>
        <text x="515" y="14" text-anchor="end" font-size="10" fill="rgb(100,116,139)">${a.cited}/${a.checked} cited</text>
      </g>`;
    })
    .join('');

  return `
  <div class="chart-card">
    <div class="chart-title">AI Assistant Citation Share by Engine</div>
    <div class="chart-sub">How often each AI search assistant recommended or cited your brand across tracked buyer prompts</div>
    <svg viewBox="0 0 520 ${h}" width="100%" height="${h}" xmlns="http://www.w3.org/2000/svg" style="display:block;margin-top:8px;">
      ${rows}
    </svg>
  </div>`;
}

function renderShareOfVoiceSvg(sov: AiVisibilityPdfData['shareOfVoice']): string {
  const items = sov.slice(0, 7);
  if (items.length === 0) return '';
  const maxMentions = Math.max(...items.map((x) => x.mentions), 1);
  const rowH = 26;
  const h = items.length * rowH + 8;

  const rows = items
    .map((s, i) => {
      const y = i * rowH + 4;
      const barW = Math.max(s.mentions > 0 ? 5 : 0, Math.round((s.mentions / maxMentions) * 230));
      const color = s.isOwn ? 'rgb(16,185,129)' : 'rgb(99,102,241)';
      return `
      <g transform="translate(0,${y})">
        <text x="0" y="14" font-size="10.5" font-weight="${s.isOwn ? '800' : '600'}" fill="${s.isOwn ? 'rgb(4,120,87)' : 'rgb(15,23,42)'}">${escHtml(s.label.slice(0, 24))}${s.isOwn ? ' (You)' : ''}</text>
        <rect x="175" y="3" width="230" height="13" rx="4" fill="rgb(241,245,249)"/>
        ${barW > 0 ? `<rect x="175" y="3" width="${barW}" height="13" rx="4" fill="${color}"/>` : ''}
        <text x="515" y="14" text-anchor="end" font-size="10.5" font-weight="700" fill="rgb(30,41,59)">${s.mentions} (${Math.round(s.sharePct)}%)</text>
      </g>`;
    })
    .join('');

  return `
  <div class="chart-card">
    <div class="chart-title">Brand Share of Voice Across AI Answers</div>
    <div class="chart-sub">Emerald marks your brand; indigo bars show rival mentions captured across buyer questions</div>
    <svg viewBox="0 0 520 ${h}" width="100%" height="${h}" xmlns="http://www.w3.org/2000/svg" style="display:block;margin-top:8px;">
      ${rows}
    </svg>
  </div>`;
}

export function renderAiVisibilityExecutivePdfHtml(
  data: AiVisibilityPdfData,
  whiteLabel?: ExecutivePdfWhiteLabel | null,
): string {
  const ins = data.insights;
  const grade = aiGrade(data.summary.citationSharePct, data.summary.checked);
  const missed = data.questions.filter((q) => q.outcome === 'NOT_CITED');
  const citedQuestions = data.questions.filter((q) => q.outcome === 'CITED' || q.outcome === 'MENTIONED');
  const pendingQuestions = Math.max(0, data.questions.length - missed.length - citedQuestions.length);

  const sections: string[] = [];

  if (ins?.summary) {
    sections.push(`
      <div class="exec-box">
        <h3>AI Search Visibility Verdict</h3>
        <p>${escHtml(ins.summary)}</p>
      </div>`);
  }

  sections.push(
    renderKpiCards([
      {
        label: 'Weighted AI Citation Score',
        value: data.summary.checked > 0 ? `${Math.round(data.summary.citationSharePct * 10) / 10}%` : '—',
        sub: `${data.summary.cited} of ${data.summary.checked} answers (${data.summary.checked > 0 ? Math.round((data.summary.cited / data.summary.checked) * 100) : 0}% raw)`,
        alert: data.summary.checked > 0 && data.summary.cited === 0,
      },
      { label: 'AI Engines Audited', value: fmtNum(data.byAssistant.length), sub: data.byAssistant.map((a) => a.assistant).slice(0, 3).join(', ') || 'Pending' },
      {
        label: 'Buyer Prompts Audited',
        value: fmtNum(data.questions.length),
        sub: `${citedQuestions.length} cited · ${missed.length} missed${pendingQuestions > 0 ? ` · ${pendingQuestions} pending` : ''}`,
      },
      { label: 'Rivals Cited in AI', value: fmtNum(data.shareOfVoice.filter((s) => !s.isOwn).length), sub: data.shareOfVoice.filter((s) => !s.isOwn).slice(0, 2).map((s) => s.label).join(', ') || 'None yet' },
    ]),
  );

  sections.push(renderAssistantChartSvg(data.byAssistant));
  sections.push(renderShareOfVoiceSvg(data.shareOfVoice));
  sections.push(renderBusinessContextHtml(ins?.businessContext));

  if (ins?.findings?.length) {
    sections.push(`
      <h2 class="sec-title">Key AI Citation Findings <span class="sec-tag">Root-Cause Analysis</span></h2>
      <div class="grid-2">
        ${ins.findings
          .map(
            (f) => `<div class="card" style="margin-bottom:0;">
              <div class="card-title" style="font-size:12px;">${escHtml(f.title)}</div>
              <p class="body-p" style="font-size:10.5px;">${escHtml(f.detail)}</p>
              ${f.evidence ? `<div class="evidence-strip" style="margin-bottom:0;">${escHtml(f.evidence)}</div>` : ''}
            </div>`,
          )
          .join('')}
      </div>`);
  }

  if (ins?.recommendations?.length) {
    sections.push(`
      <h2 class="sec-title">Priority AI Visibility Action Plan <span class="sec-tag">${ins.recommendations.length} Actions</span></h2>
      ${ins.recommendations
        .map((r, idx) => {
          const pCls = r.priority === 'HIGH' ? 'badge-rose' : r.priority === 'MEDIUM' ? 'badge-amber' : 'badge-slate';
          const eCls = r.effort === 'LOW' ? 'badge-emerald' : r.effort === 'MEDIUM' ? 'badge-amber' : 'badge-slate';
          return `<div class="card">
            <div class="card-head">
              <div class="card-title">${idx + 1}. ${escHtml(r.title)}</div>
              <div style="display:flex;gap:4px;">
                <span class="badge badge-indigo">${escHtml(r.category.replace(/_/g, ' '))}</span>
                <span class="badge ${pCls}">${escHtml(r.priority)}</span>
                <span class="badge ${eCls}">${escHtml(r.effort)} effort</span>
              </div>
            </div>
            <p class="body-p">${escHtml(r.rationale)}</p>
            ${r.evidence ? `<div class="evidence-strip" style="margin-bottom:0;"><strong>Evidence:</strong> ${escHtml(r.evidence)}</div>` : ''}
          </div>`;
        })
        .join('')}`);
  }

  if (missed.length > 0) {
    sections.push(`
      <h2 class="sec-title">Missed Buyer Prompts to Capture <span class="sec-tag">${missed.length} Uncited Queries</span></h2>
      <table class="data-table">
        <thead><tr><th>Buyer Prompt</th><th>Rivals Recommended Instead</th><th>Your Matched Page</th></tr></thead>
        <tbody>
          ${missed
            .slice(0, 12)
            .map(
              (q) =>
                `<tr><td><strong>${escHtml(q.text)}</strong></td><td>${escHtml(q.rivalsCited.slice(0, 3).join(', ') || 'None named')}</td><td><code>${escHtml(q.ownPageUrl || 'No matching page yet')}</code></td></tr>`,
            )
            .join('')}
        </tbody>
      </table>`);
  }

  sections.push(renderPlaybookHtml(ins?.playbook));

  return wrapExecutiveDocument({
    title: 'AI Search Visibility & Citation Blueprint',
    eyebrow: 'AI Visibility Intelligence',
    domain: data.domain,
    subtitle: `${fmtNum(data.summary.checked)} AI answers audited · Generated ${data.generatedAt.slice(0, 10)}${ins?.businessContext?.primaryCity ? ` · Market: ${ins.businessContext.primaryCity}` : ''}`,
    gradeLetter: grade.letter,
    gradeLabel: grade.label,
    generatedDate: data.generatedAt.slice(0, 10),
    whiteLabel,
    bodyHtml: sections.filter(Boolean).join('\n'),
  });
}
