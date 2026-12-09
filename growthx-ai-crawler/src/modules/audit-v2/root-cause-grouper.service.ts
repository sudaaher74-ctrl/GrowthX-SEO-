import { Injectable } from '@nestjs/common';

export interface RawFindingForGrouping {
  id?: string;
  issueType: string;
  severity: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW' | 'ADVISORY' | 'INFORMATIONAL';
  confidence: 'CONFIRMED' | 'LIKELY' | 'NEEDS_VERIFICATION' | 'UNKNOWN' | 'ADVISORY';
  category?: string;
  affectedUrl: string;
  pageTemplate?: string;
  description?: string;
  evidence?: string;
  recommendation?: string;
}

export interface RootCauseGroup {
  rootCauseId: string;
  rootCauseTitle: string;
  rootCauseCategory:
    | 'SHARED_HEAD_HYDRATION'
    | 'SHARED_TITLE_TEMPLATE'
    | 'SHARED_METADATA_CONFIG'
    | 'CANONICAL_HOST_CONFIG'
    | 'PARAMETER_CONSOLIDATION'
    | 'TEMPLATE_LINK_COMPONENT'
    | 'SCHEMA_TEMPLATE'
    | 'CONTENT_DUPLICATION'
    | 'INDIVIDUAL_FINDING';
  confidence: 'CONFIRMED' | 'LIKELY' | 'NEEDS_VERIFICATION';
  severity: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW' | 'ADVISORY' | 'INFORMATIONAL';
  affectedTemplates: string[];
  affectedUrls: string[];
  affectedUrlCount: number;
  symptomTypes: string[];
  totalSymptomOccurrences: number;
  evidenceSamples: string[];
  recommendedSharedFix: string;
  verificationMethod: string;
  /** Child findings rolled into this root cause so one page is never double-penalized. */
  findings: RawFindingForGrouping[];
}

const SEVERITY_ORDER: Record<string, number> = {
  CRITICAL: 5,
  HIGH: 4,
  MEDIUM: 3,
  LOW: 2,
  ADVISORY: 1,
  INFORMATIONAL: 0,
};

/**
 * Infers a deterministic URL template bucket (e.g. `/products/:slug`, `/blog/:slug`, `/`)
 * so template-wide issues can be grouped without hardcoding domain names.
 */
export function inferUrlTemplate(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const segments = parsed.pathname.split('/').filter(Boolean);
    if (segments.length === 0) return '/';
    if (segments.length === 1) {
      return parsed.search ? `/${segments[0]}?*` : `/${segments[0]}`;
    }
    return `/${segments[0]}/:slug${segments.length > 2 ? '/...' : ''}`;
  } catch {
    return 'unknown';
  }
}

@Injectable()
export class RootCauseGrouperService {
  /**
   * Groups repeated page-level SEO symptoms that share an underlying template,
   * client-side head-injection layer, repeated brand suffix, canonical host rule,
   * or component defect.
   *
   * Example (Case A):
   *   38 MULTIPLE_TITLE_TAGS + 35 MULTIPLE_META_DESCRIPTIONS + 38 CONFLICTING_CANONICALS
   *   occurring on overlapping URLs with hydrated-DOM evidence roll into ONE shared
   *   `SHARED_HEAD_HYDRATION` root cause — so each page is penalized ONCE for the
   *   underlying head-injection bug instead of 3x!
   *
   * Example (Case C):
   *   Repeated brand suffixes (`| Brand | Brand`) across 25 URLs roll into ONE
   *   `SHARED_TITLE_TEMPLATE` root cause.
   */
  groupFindings(findings: RawFindingForGrouping[]): RootCauseGroup[] {
    if (!findings || findings.length === 0) return [];

    const assigned = new Set<number>();
    const groups: RootCauseGroup[] = [];

    // 1. Detect shared client-side / template head duplication cluster
    // (MULTIPLE_TITLE_TAGS + MULTIPLE_META_DESCRIPTIONS + CONFLICTING_CANONICALS across >=2 URLs)
    const headDupIndices: number[] = [];
    const headDupTypes = new Set(['MULTIPLE_TITLE_TAGS', 'MULTIPLE_META_DESCRIPTIONS', 'CONFLICTING_CANONICALS']);
    const headDupUrls = new Set<string>();
    const headDupDistinctTypes = new Set<string>();

    findings.forEach((f, idx) => {
      if (headDupTypes.has(f.issueType)) {
        headDupIndices.push(idx);
        headDupUrls.add(f.affectedUrl);
        headDupDistinctTypes.add(f.issueType);
      }
    });

    if (headDupUrls.size >= 2 && headDupDistinctTypes.size >= 2) {
      const groupedFindings = headDupIndices.map((i) => {
        assigned.add(i);
        return findings[i];
      });
      const hydratedEvidenceCount = groupedFindings.filter((f) =>
        /rendered html|client-side|javascript|hydration/i.test(`${f.description || ''} ${f.evidence || ''}`),
      ).length;
      const maxSev = this.highestSeverity(groupedFindings);

      groups.push({
        rootCauseId: 'RC_SHARED_HEAD_METADATA_DUPLICATION',
        rootCauseTitle:
          hydratedEvidenceCount > 0
            ? 'Shared Head / Client-Side Metadata Duplication (Duplicate Titles, Descriptions & Canonicals)'
            : 'Shared Template Head Metadata Duplication (Duplicate Titles, Descriptions & Canonicals)',
        rootCauseCategory: hydratedEvidenceCount > 0 ? 'SHARED_HEAD_HYDRATION' : 'SHARED_METADATA_CONFIG',
        confidence: hydratedEvidenceCount >= Math.ceil(groupedFindings.length / 2) ? 'CONFIRMED' : 'LIKELY',
        severity: maxSev,
        affectedTemplates: this.uniqueTemplates(groupedFindings),
        affectedUrls: Array.from(headDupUrls),
        affectedUrlCount: headDupUrls.size,
        symptomTypes: Array.from(headDupDistinctTypes),
        totalSymptomOccurrences: groupedFindings.length,
        evidenceSamples: groupedFindings
          .map((f) => `${f.issueType} on ${f.affectedUrl}: ${f.evidence || f.description || ''}`)
          .slice(0, 6),
        recommendedSharedFix:
          hydratedEvidenceCount > 0
            ? 'Fix the shared layout / client-side head manager (e.g., React Helmet / Next.js Metadata / index.html fallback) so route updates replace existing <title>, <meta name="description">, and <link rel="canonical"> tags instead of appending duplicates.'
            : 'Deduplicate base HTML template and SEO plugin head emitters so each URL outputs exactly one <title>, one <meta name="description">, and one <link rel="canonical">.',
        verificationMethod:
          'Recrawl affected templates and verify both raw and settled rendered DOM contain exactly 1 <title>, 1 <meta name="description">, and 1 <link rel="canonical">.',
        findings: groupedFindings,
      });
    }

    // 2. Group template-wide REPEATED_BRAND_SUFFIX findings into a single shared title template root cause
    const brandSuffixIndices: number[] = [];
    findings.forEach((f, idx) => {
      if (!assigned.has(idx) && f.issueType === 'REPEATED_BRAND_SUFFIX') {
        brandSuffixIndices.push(idx);
      }
    });
    if (brandSuffixIndices.length >= 2) {
      const groupedFindings = brandSuffixIndices.map((i) => {
        assigned.add(i);
        return findings[i];
      });
      const urls = Array.from(new Set(groupedFindings.map((f) => f.affectedUrl)));
      groups.push({
        rootCauseId: 'RC_SHARED_TITLE_BRAND_SUFFIX',
        rootCauseTitle: 'Repeated Brand Suffix in Shared Title Template',
        rootCauseCategory: 'SHARED_TITLE_TEMPLATE',
        confidence: 'CONFIRMED',
        severity: this.highestSeverity(groupedFindings),
        affectedTemplates: this.uniqueTemplates(groupedFindings),
        affectedUrls: urls,
        affectedUrlCount: urls.length,
        symptomTypes: ['REPEATED_BRAND_SUFFIX'],
        totalSymptomOccurrences: groupedFindings.length,
        evidenceSamples: groupedFindings.map((f) => f.evidence || f.description || f.affectedUrl).slice(0, 5),
        recommendedSharedFix:
          'Update the global title template (or CMS SEO title pattern) so the brand name is appended once rather than both in individual page metadata and the layout wrapper.',
        verificationMethod: 'Recrawl affected URLs and confirm each <title> contains the brand suffix at most once.',
        findings: groupedFindings,
      });
    }

    // 3. Group shared DUPLICATE_TITLE + DUPLICATE_META_DESCRIPTION occurring on overlapping templates
    const dupMetaIndices: number[] = [];
    const dupMetaUrls = new Set<string>();
    const dupMetaTypes = new Set<string>();
    findings.forEach((f, idx) => {
      if (!assigned.has(idx) && (f.issueType === 'DUPLICATE_TITLE' || f.issueType === 'DUPLICATE_META_DESCRIPTION')) {
        dupMetaIndices.push(idx);
        dupMetaUrls.add(f.affectedUrl);
        dupMetaTypes.add(f.issueType);
      }
    });
    if (dupMetaUrls.size >= 3 && dupMetaTypes.size === 2) {
      const groupedFindings = dupMetaIndices.map((i) => {
        assigned.add(i);
        return findings[i];
      });
      groups.push({
        rootCauseId: 'RC_SHARED_STATIC_METADATA_FALLBACK',
        rootCauseTitle: 'Shared Static Fallback Title & Meta Description Across Multiple URLs',
        rootCauseCategory: 'SHARED_METADATA_CONFIG',
        confidence: 'LIKELY',
        severity: this.highestSeverity(groupedFindings),
        affectedTemplates: this.uniqueTemplates(groupedFindings),
        affectedUrls: Array.from(dupMetaUrls),
        affectedUrlCount: dupMetaUrls.size,
        symptomTypes: Array.from(dupMetaTypes),
        totalSymptomOccurrences: groupedFindings.length,
        evidenceSamples: groupedFindings.map((f) => `${f.issueType}: ${f.evidence || f.affectedUrl}`).slice(0, 5),
        recommendedSharedFix:
          'Generate dynamic, page-specific title and meta description metadata from each page’s record/route parameters instead of falling back to site-wide defaults.',
        verificationMethod: 'Recrawl affected URLs and verify unique titles and meta descriptions per distinct canonical route.',
        findings: groupedFindings,
      });
    }

    // 4. Group remaining findings by (issueType + template) when >=2 URLs share the same template defect
    const remainingByKey = new Map<string, RawFindingForGrouping[]>();
    findings.forEach((f, idx) => {
      if (assigned.has(idx)) return;
      const tpl = f.pageTemplate || inferUrlTemplate(f.affectedUrl);
      const key = `${f.issueType}::${tpl}`;
      const list = remainingByKey.get(key) || [];
      list.push(f);
      remainingByKey.set(key, list);
    });

    for (const [key, list] of remainingByKey.entries()) {
      const issueType = list[0].issueType;
      const urls = Array.from(new Set(list.map((f) => f.affectedUrl)));
      const templates = this.uniqueTemplates(list);
      const isTemplateWide = urls.length >= 2;
      const rootCategory: RootCauseGroup['rootCauseCategory'] =
        issueType.includes('CANONICAL') || issueType === 'APEX_WWW_REDIRECT'
          ? 'CANONICAL_HOST_CONFIG'
          : issueType.startsWith('SCHEMA_')
            ? 'SCHEMA_TEMPLATE'
            : issueType === 'CARDS_WITHOUT_ANCHORS' || issueType === 'ORPHAN_PAGE'
              ? 'TEMPLATE_LINK_COMPONENT'
              : issueType === 'INTENTIONAL_FORM_PREFILL_CANONICAL'
                ? 'PARAMETER_CONSOLIDATION'
                : 'INDIVIDUAL_FINDING';

      groups.push({
        rootCauseId: `RC_${key.replace(/[^A-Za-z0-9_]/g, '_').toUpperCase()}`,
        rootCauseTitle: isTemplateWide
          ? `${issueType.replace(/_/g, ' ')} across ${templates.join(', ')} (${urls.length} URLs)`
          : `${issueType.replace(/_/g, ' ')}`,
        rootCauseCategory: rootCategory,
        confidence: list.some((f) => f.confidence === 'CONFIRMED')
          ? 'CONFIRMED'
          : list.some((f) => f.confidence === 'LIKELY')
            ? 'LIKELY'
            : 'NEEDS_VERIFICATION',
        severity: this.highestSeverity(list),
        affectedTemplates: templates,
        affectedUrls: urls,
        affectedUrlCount: urls.length,
        symptomTypes: [issueType],
        totalSymptomOccurrences: list.length,
        evidenceSamples: list.map((f) => f.evidence || f.description || f.affectedUrl).slice(0, 5),
        recommendedSharedFix:
          list[0].recommendation ||
          `Resolve ${issueType.replace(/_/g, ' ')} at the shared template or page level.`,
        verificationMethod: `Recrawl affected URL(s) and verify ${issueType} no longer triggers.`,
        findings: list,
      });
    }

    return groups.sort(
      (a, b) =>
        (SEVERITY_ORDER[b.severity] ?? 0) - (SEVERITY_ORDER[a.severity] ?? 0) ||
        b.affectedUrlCount - a.affectedUrlCount,
    );
  }

  private highestSeverity(list: RawFindingForGrouping[]): RootCauseGroup['severity'] {
    let best: RootCauseGroup['severity'] = 'INFORMATIONAL';
    for (const item of list) {
      if ((SEVERITY_ORDER[item.severity] ?? 0) > (SEVERITY_ORDER[best] ?? 0)) {
        best = item.severity;
      }
    }
    return best;
  }

  private uniqueTemplates(list: RawFindingForGrouping[]): string[] {
    return Array.from(new Set(list.map((f) => f.pageTemplate || inferUrlTemplate(f.affectedUrl))));
  }
}
