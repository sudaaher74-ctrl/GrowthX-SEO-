import { AuditRulesConfigService } from './audit-rules-config.service';
import { PageTypeV2 } from './audit-v2.types';

export function classifyPageTypeV2(url: string): PageTypeV2 {
  let pathname = '/';
  try {
    pathname = new URL(url).pathname.toLowerCase() || '/';
  } catch {
    pathname = (url || '/').toLowerCase().split('?')[0] || '/';
  }
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/') return 'home';
  if (/\/(privacy|terms|legal|cookie|refund|disclaimer|gdpr)/i.test(clean)) return 'legal';
  if (/\/(contact|support|get-in-touch|quote|rfq|reach-us)/i.test(clean)) return 'contact';
  if (/\/(blog|news|articles|insights|journal|guides)\//i.test(clean)) return 'article';
  if (/\/(product|products|item|sku)\//i.test(clean)) return 'product';
  if (/\/(collection|collections|category|categories|catalog|solutions|services)\b/i.test(clean)) return 'category';
  return 'product';
}

export interface ThresholdCheckResult {
  pageType: PageTypeV2;
  minWords: number;
  isThinContent: boolean;
  titleLengthRange: [number, number];
  metaDescriptionLengthRange: [number, number];
}

export function evaluatePageThresholdsFromConfig(
  rulesConfig: AuditRulesConfigService,
  url: string,
  wordCount: number,
): ThresholdCheckResult {
  const pageType = classifyPageTypeV2(url);
  const cfg = rulesConfig.getConfig().page_types[pageType];
  return {
    pageType,
    minWords: cfg.min_words,
    isThinContent: wordCount > 0 && wordCount < cfg.min_words,
    titleLengthRange: cfg.title_length,
    metaDescriptionLengthRange: cfg.meta_description_length,
  };
}
