import { wrapExecutiveDocument, renderKpiCards, escHtml } from '../report-context/executive-pdf-chrome';

export interface PlanPdfFinding {
  title: string;
  source?: string | null;
  priority?: string | null;
  impact?: string | null;
  effort?: string | null;
  description?: string | null;
  recommendation?: string | null;
  affectedPages?: string[] | null;
  lifecycle?: string | null;
}

export function buildPlanReportHtml(input: {
  domain: string;
  generatedAt?: string;
  findings: PlanPdfFinding[];
}): string {
  const findings = input.findings ?? [];
  const open = findings.filter((f) => f.lifecycle !== 'VERIFIED' && f.lifecycle !== 'RESOLVED');
  const verified = findings.filter((f) => f.lifecycle === 'VERIFIED' || f.lifecycle === 'RESOLVED');
  const highImpact = open.filter((f) => String(f.impact || f.priority || '').toUpperCase() === 'HIGH');

  const kpis = renderKpiCards([
    { label: 'Open Findings', value: String(open.length), sub: 'Across all modules' },
    { label: 'High Impact', value: String(highImpact.length), sub: 'Priority actions', alert: highImpact.length > 0 },
    { label: 'Verified Live', value: String(verified.length), sub: 'Confirmed on re-crawl' },
    { label: 'Total Tracked', value: String(findings.length), sub: 'Audit + GSC + GA4 + AI' },
  ]);

  const bySource = new Map<string, PlanPdfFinding[]>();
  for (const f of open) {
    const src = String(f.source || 'OTHER').toUpperCase();
    const list = bySource.get(src) ?? [];
    list.push(f);
    bySource.set(src, list);
  }

  const sections: string[] = [kpis];
  for (const [src, list] of bySource.entries()) {
    const rows = list
      .slice(0, 25)
      .map(
        (f) => `
      <div class="card">
        <div class="card-head">
          <strong>${escHtml(f.title)}</strong>
          <span class="badge">${escHtml(String(f.impact || f.priority || 'MEDIUM').toUpperCase())}</span>
        </div>
        ${f.description ? `<p>${escHtml(f.description)}</p>` : ''}
        ${f.recommendation ? `<p><strong>What to do:</strong> ${escHtml(f.recommendation)}</p>` : ''}
        ${
          Array.isArray(f.affectedPages) && f.affectedPages.length > 0
            ? `<div class="meta" style="margin-top:6px;"><strong>Affected URLs (${f.affectedPages.length}):</strong><ul style="margin:4px 0 0 16px;padding:0;word-break:break-all;">${f.affectedPages.map((u) => `<li style="margin:2px 0;">${escHtml(u)}</li>`).join('')}</ul></div>`
            : ''
        }
      </div>`,
      )
      .join('');
    sections.push(`<section><h2>${escHtml(src)} (${list.length})</h2>${rows}</section>`);
  }

  return wrapExecutiveDocument({
    title: `Complete Improvement Plan: ${input.domain}`,
    subtitle: `${open.length} open findings · Generated ${(input.generatedAt || new Date().toISOString()).slice(0, 10)}`,
    eyebrow: 'REIGEL AI SEO · COMPLETE IMPROVEMENT PLAN',
    gradeLetter: highImpact.length > 0 ? '!' : '✓',
    gradeLabel: `${open.length} Open`,
    generatedDate: (input.generatedAt || new Date().toISOString()).slice(0, 10),
    domain: input.domain,
    bodyHtml: sections.join('\n'),
  });
}
