export type BusinessTypeV2 =
  | 'b2b_quote'
  | 'ecommerce'
  | 'local_service'
  | 'saas'
  | 'publisher'
  | 'lead_gen'
  | 'marketplace'
  | 'portfolio';

export type PlatformTypeV2 = 'shopify' | 'wordpress' | 'nextjs' | 'wix' | 'custom';

export type PageTypeV2 = 'home' | 'category' | 'product' | 'article' | 'contact' | 'legal';

export type EvidenceTier = 'OBSERVED' | 'INFERRED' | 'ADVISORY';

export type AuditSeverityV2 = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW' | 'ADVISORY';

export interface ClassificationSignal {
  signal: string;
  matched: boolean;
  evidence?: string;
}

export interface BusinessClassificationResult {
  businessType: BusinessTypeV2;
  detectedType: BusinessTypeV2;
  userOverrideType: BusinessTypeV2 | null;
  platform: PlatformTypeV2;
  confidence: 'high' | 'medium' | 'low';
  confidenceScore: number;
  signals: ClassificationSignal[];
  platformSignals: string[];
}

export interface SiteSignalSnapshot {
  domain: string;
  htmlSamples: string[];
  urls: string[];
  hasVisiblePrices?: boolean;
  hasCartOrCheckout?: boolean;
  hasQuoteOrRfqCta?: boolean;
  hasMoqOrIncoterms?: boolean;
  hasPricingTiers?: boolean;
  hasAddressAndPhone?: boolean;
  articleCount?: number;
  productCount?: number;
  totalPages?: number;
}

export interface ApplicabilityResult {
  checkId: string;
  status: 'APPLICABLE' | 'NOT_APPLICABLE';
  severity: AuditSeverityV2;
  evidenceTier: EvidenceTier;
  titleOverride?: string;
  whyOverride?: string;
  actionOverride?: string;
  notApplicableReason?: string;
}
