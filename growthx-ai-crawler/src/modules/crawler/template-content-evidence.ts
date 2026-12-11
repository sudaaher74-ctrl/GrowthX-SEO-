export interface TemplateContentPage {
  url: string;
  template: string;
  wordCount: number;
  readable: boolean;
  publicContent: boolean;
}

/** Same-site callers must pass one immutable crawl only. Unknown templates are not compared. */
export function templateContentEvidence(pages: TemplateContentPage[]) {
  const cohorts = new Map<string, TemplateContentPage[]>();
  for (const page of pages) {
    if (!page.readable || !page.publicContent || !page.template || page.template === 'OTHER' || !Number.isFinite(page.wordCount) || page.wordCount < 0) continue;
    const cohort = cohorts.get(page.template) ?? [];
    if (!cohort.some(peer => peer.url === page.url)) cohort.push(page);
    cohorts.set(page.template, cohort);
  }
  return [...cohorts].flatMap(([template, cohort]) => {
    if (cohort.length < 3) return [];
    const values = cohort.map(page => page.wordCount).sort((a,b) => a-b);
    const middle = Math.floor(values.length / 2);
    const median = values.length % 2 ? values[middle] : (values[middle-1] + values[middle]) / 2;
    if (median <= 0) return [];
    return cohort.filter(page => page.wordCount < median / 2).map(page => ({
      url: page.url, template, wordCount: page.wordCount, medianWords: median,
      cohortSize: cohort.length, peerUrls: cohort.map(peer => peer.url),
    }));
  });
}
