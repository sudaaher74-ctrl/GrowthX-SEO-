/** Publication gate uses analysed final pages, never attempted fetches. */
export interface AuditPublicationEvidence {
  crawlStatus: string;
  discoveredUrls: string[];
  analysedFinalUrls: string[];
  /** Redirect sources resolve to these final URLs before coverage comparison. */
  redirects?: Array<{ sourceUrl: string; finalUrl: string }>;
  homepageAnalysed: boolean;
  failedNavigationUrls: string[];
}

function identity(value: string): string {
  let url: URL;
  try { url = new URL(value); } catch { return `invalid:${String(value)}`; }
  if (!['http:', 'https:'].includes(url.protocol)) return `invalid:${value}`;
  url.hostname = url.hostname.toLowerCase().replace(/^www\./, '');
  url.hash = '';
  url.pathname = url.pathname.replace(/\/+$/, '') || '/';
  return url.toString();
}

export function auditPublicationGate(evidence: AuditPublicationEvidence) {
  const redirects = new Map((evidence.redirects ?? []).map(row => [identity(row.sourceUrl), identity(row.finalUrl)]));
  const resolve = (value: string): string => {
    let url = identity(value);
    const visited = new Set<string>();
    while (redirects.has(url) && !visited.has(url)) {
      visited.add(url);
      url = redirects.get(url)!;
    }
    return url;
  };
  const discovered = new Set(evidence.discoveredUrls.map(resolve));
  const analysed = new Set(evidence.analysedFinalUrls.map(identity));
  const missingUrls = [...discovered].filter(url => !analysed.has(url));
  const analysedCount = discovered.size - missingUrls.length;
  const coverage = discovered.size ? analysedCount / discovered.size : 0;
  const reasons: string[] = [];
  if ([...evidence.discoveredUrls, ...evidence.analysedFinalUrls].some(url => identity(url).startsWith('invalid:'))) reasons.push('Stored URL evidence is invalid');
  if (evidence.crawlStatus !== 'COMPLETED') reasons.push('Crawl has not completed');
  if (coverage < 0.9) reasons.push('Less than 90% of discovered pages were analysed');
  if (!evidence.homepageAnalysed) reasons.push('Homepage was not analysed');
  if (evidence.failedNavigationUrls.length) reasons.push('Main navigation pages were not analysed');
  return {
    status: reasons.length ? 'INCOMPLETE' as const : 'COMPLETE' as const,
    canPublishScore: reasons.length === 0,
    coverage,
    missingUrls,
    failedNavigationUrls: [...evidence.failedNavigationUrls],
    reasons,
  };
}
