export type BusinessTypeV2 =
  | 'b2b_quote'
  | 'ecommerce'
  | 'local_service'
  | 'saas'
  | 'publisher'
  | 'lead_gen'
  | 'marketplace'
  | 'portfolio';

/**
 * 38+ granular enterprise business models supported independently alongside
 * the 8 V2 rule-engine umbrella buckets.
 */
export type GranularBusinessModel =
  | 'b2c_ecommerce'
  | 'b2b_ecommerce'
  | 'manufacturer'
  | 'exporter'
  | 'importer'
  | 'wholesaler'
  | 'distributor'
  | 'local_business'
  | 'professional_services'
  | 'interior_designer'
  | 'architect'
  | 'construction'
  | 'real_estate'
  | 'healthcare'
  | 'hospital'
  | 'clinic'
  | 'restaurant'
  | 'hotel'
  | 'travel_agency'
  | 'education'
  | 'university'
  | 'saas'
  | 'software_company'
  | 'it_services'
  | 'marketing_agency'
  | 'financial_services'
  | 'legal_services'
  | 'blog'
  | 'news_publisher'
  | 'marketplace'
  | 'directory'
  | 'ngo'
  | 'government'
  | 'personal_portfolio'
  | 'subscription'
  | 'food_delivery'
  | 'booking_platform'
  | 'hybrid'
  | 'unknown';

export type PlatformTypeV2 = 'shopify' | 'wordpress' | 'nextjs' | 'wix' | 'custom';

export type DetailedPlatformType =
  | 'wordpress'
  | 'woocommerce'
  | 'shopify'
  | 'react'
  | 'nextjs'
  | 'vue'
  | 'nuxt'
  | 'angular'
  | 'vite'
  | 'laravel'
  | 'wix'
  | 'webflow'
  | 'squarespace'
  | 'magento'
  | 'headless_cms'
  | 'custom_html'
  | 'custom_framework'
  | 'unknown';

export type PageTypeV2 = 'home' | 'category' | 'product' | 'article' | 'contact' | 'legal';

export type EvidenceTier = 'OBSERVED' | 'INFERRED' | 'ADVISORY';

export type AuditSeverityV2 = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW' | 'ADVISORY';

export interface ClassificationSignal {
  signal: string;
  matched: boolean;
  evidence?: string;
  sourceUrl?: string;
}

export interface DetectedSiteFeatures {
  hasProductsNav: boolean;
  hasRequestQuote: boolean;
  hasCartOrCheckout: boolean;
  hasBookingFlow: boolean;
  hasSubscriptionFlow: boolean;
  hasBlogNav: boolean;
  hasWhatsAppCta: boolean;
  hasVisiblePrices: boolean;
  navigationLabels: string[];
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
  // Enterprise V3 multi-dimensional business intelligence fields
  granularBusinessModel?: GranularBusinessModel;
  secondaryBusinessModels?: GranularBusinessModel[];
  detailedPlatform?: DetailedPlatformType;
  industry?: string;
  primaryObjective?: string;
  primaryConversionAction?: string;
  targetCustomer?: 'B2C' | 'B2B' | 'B2B_AND_B2C' | 'INSTITUTIONAL' | 'UNKNOWN';
  headquartersLocation?: string | null;
  targetGeographies?: string[];
  serviceAreas?: string[];
  productsDetected?: string[];
  servicesDetected?: string[];
  languages?: string[];
  currency?: string | null;
  onlinePurchaseAvailable?: boolean;
  quoteBasedPricing?: boolean;
  bookingAvailable?: boolean;
  subscriptionAvailable?: boolean;
  existingFeatures?: DetectedSiteFeatures;
}

export interface SiteSignalSnapshot {
  domain: string;
  htmlSamples: string[];
  urls: string[];
  /** Optional structured page samples with URLs for URL-cited evidence. */
  pages?: Array<{
    url: string;
    title?: string | null;
    metaDescription?: string | null;
    h1?: string[];
    html?: string | null;
    navigationLabels?: string[];
    schemaTypes?: string[];
    jsonLd?: any[];
  }>;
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
