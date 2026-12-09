import { Injectable, Logger } from '@nestjs/common';

export interface SchemaFinding {
  property: string;
  message: string;
  severity: 'HIGH' | 'MEDIUM' | 'LOW';
  confidence: 'CONFIRMED' | 'LIKELY' | 'ADVISORY';
  isRequired: boolean;
  recommendation: string;
}

export type GoogleFeatureEligibility =
  | 'ELIGIBLE'
  | 'PARTIAL'
  | 'INELIGIBLE'
  | 'NOT_GOOGLE_RICH_RESULT'
  | 'UNKNOWN';

export interface ValidatedSchema {
  schemaType: string;
  rawSchemaType?: string;
  format?: 'json-ld' | 'microdata' | 'rdfa';
  isValid: boolean;
  syntacticallyValid?: boolean;
  propertiesComplete?: boolean;
  consistentWithVisibleContent?: 'CONSISTENT' | 'MISMATCH' | 'UNKNOWN';
  googleSupportedFeature?: boolean;
  googleFeatureEligibility?: GoogleFeatureEligibility;
  merchantListingEligibility?: GoogleFeatureEligibility;
  actualGoogleAppearance?: 'UNKNOWN_REQUIRES_GSC';
  errors: string[];
  findings: SchemaFinding[];
  rawJson: string;
}

export interface SchemaValidationOptions {
  isB2B?: boolean;
  pageUrl?: string;
  /** Malformed raw JSON-LD blocks captured before parsing. */
  malformedJsonLd?: Array<{ raw: string; error: string }>;
  /** Extracted HTML Microdata entities (`itemscope`/`itemtype`/`itemprop`). */
  microdataEntities?: Array<{ type: string; properties: Record<string, string[]> }>;
  /** Extracted HTML RDFa entities (`typeof`/`property`). */
  rdfaEntities?: Array<{ type: string; properties: Record<string, string[]> }>;
  /** Optional visible page variant observations for cross-checking schema vs visible content. */
  visibleVariant?: {
    name?: string;
    price?: number;
    currency?: string;
    availability?: 'in_stock' | 'out_of_stock' | 'preorder' | 'unknown';
    brand?: string;
    sku?: string;
  };
}

/**
 * Schema.org types that currently map to a documented Google Search Rich Result feature.
 * Types NOT in this set (e.g., Service, WebSite, Person, Organization/LocalBusiness
 * without specific feature properties) are valid Schema.org vocabulary but do not
 * automatically unlock a dedicated Google rich result.
 */
const GOOGLE_RICH_RESULT_TYPES = new Set([
  'Product',
  'ProductGroup',
  'Article',
  'NewsArticle',
  'BlogPosting',
  'BreadcrumbList',
  'FAQPage',
  'Review',
  'AggregateRating',
  'VideoObject',
  'Recipe',
  'Event',
  'JobPosting',
  'Organization',
  'LocalBusiness',
  'Restaurant',
  'Hotel',
]);

@Injectable()
export class SchemaValidatorService {
  private readonly logger = new Logger(SchemaValidatorService.name);

  private readonly supportedTypes: Record<string, string> = {
    Organization: 'ORGANIZATION',
    Corporation: 'ORGANIZATION',
    LocalBusiness: 'LOCAL_BUSINESS',
    Restaurant: 'LOCAL_BUSINESS',
    Hotel: 'LOCAL_BUSINESS',
    Store: 'LOCAL_BUSINESS',
    MedicalClinic: 'LOCAL_BUSINESS',
    Hospital: 'LOCAL_BUSINESS',
    Product: 'PRODUCT',
    ProductGroup: 'PRODUCT',
    Offer: 'OFFER',
    AggregateOffer: 'OFFER',
    Service: 'SERVICE',
    Article: 'ARTICLE',
    NewsArticle: 'ARTICLE',
    BlogPosting: 'ARTICLE',
    BreadcrumbList: 'BREADCRUMB',
    WebSite: 'WEBSITE',
    Person: 'PERSON',
    FAQPage: 'FAQ',
    Review: 'REVIEW',
    AggregateRating: 'REVIEW',
    VideoObject: 'VIDEO',
    Recipe: 'RECIPE',
    Event: 'EVENT',
    JobPosting: 'JOB_POSTING',
  };

  /**
   * Flattens top-level JSON-LD blocks (arrays, `@graph`, nested objects) and builds
   * an `@id` reference lookup table so linked nodes (`{"@id": "#offer-1"}`) resolve
   * cleanly instead of triggering false missing-property findings.
   */
  private flattenAndIndexJsonLd(rawItems: any[]): {
    nodes: any[];
    idIndex: Map<string, any>;
    parseFailures: ValidatedSchema[];
  } {
    const nodes: any[] = [];
    const idIndex = new Map<string, any>();
    const parseFailures: ValidatedSchema[] = [];

    const indexNode = (obj: any) => {
      if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return;
      if (typeof obj['@id'] === 'string' && obj['@id'].trim() && Object.keys(obj).length > 1) {
        idIndex.set(obj['@id'].trim(), obj);
      }
      for (const val of Object.values(obj)) {
        if (Array.isArray(val)) val.forEach(indexNode);
        else if (val && typeof val === 'object') indexNode(val);
      }
    };

    const collectTopLevel = (rawItem: any) => {
      if (!rawItem) return;
      let item = rawItem;
      if (typeof rawItem === 'string') {
        try {
          item = JSON.parse(rawItem);
        } catch (parseErr) {
          parseFailures.push({
            schemaType: 'INVALID_JSON_LD',
            format: 'json-ld',
            isValid: false,
            syntacticallyValid: false,
            propertiesComplete: false,
            consistentWithVisibleContent: 'UNKNOWN',
            googleSupportedFeature: false,
            googleFeatureEligibility: 'INELIGIBLE',
            actualGoogleAppearance: 'UNKNOWN_REQUIRES_GSC',
            errors: [`Invalid JSON-LD syntax: ${(parseErr as Error).message}`],
            findings: [
              {
                property: 'json-ld',
                message: `Failed to parse JSON-LD block: ${(parseErr as Error).message}`,
                severity: 'HIGH',
                confidence: 'CONFIRMED',
                isRequired: true,
                recommendation: 'Fix JSON syntax errors in <script type="application/ld+json"> tag.',
              },
            ],
            rawJson: rawItem.slice(0, 300),
          });
          return;
        }
      }
      if (Array.isArray(item)) {
        item.forEach(collectTopLevel);
        return;
      }
      if (typeof item !== 'object' || item === null) return;

      indexNode(item);

      if (item['@graph'] && Array.isArray(item['@graph'])) {
        item['@graph'].forEach(collectTopLevel);
        return;
      }
      nodes.push(item);
    };

    for (const rawItem of rawItems || []) {
      collectTopLevel(rawItem);
    }

    return { nodes, idIndex, parseFailures };
  }

  private resolveRef(val: any, idIndex: Map<string, any>): any {
    if (!val) return val;
    if (Array.isArray(val)) return val.map((v) => this.resolveRef(v, idIndex));
    if (typeof val === 'object' && typeof val['@id'] === 'string' && Object.keys(val).length <= 2) {
      return idIndex.get(val['@id'].trim()) ?? val;
    }
    return val;
  }

  private normalizeOfferList(rawOffers: any, idIndex: Map<string, any>): any[] {
    if (!rawOffers) return [];
    const arr = Array.isArray(rawOffers) ? rawOffers : [rawOffers];
    return arr
      .map((o) => this.resolveRef(o, idIndex))
      .filter((o) => o && typeof o === 'object');
  }

  private offerHasValidPrice(offer: any): boolean {
    if (!offer || typeof offer !== 'object') return false;
    const rawType = String(Array.isArray(offer['@type']) ? offer['@type'][0] : offer['@type'] || '');
    if (/AggregateOffer/i.test(rawType)) {
      return (
        offer.lowPrice !== undefined ||
        offer.highPrice !== undefined ||
        offer.price !== undefined ||
        Boolean(offer.priceSpecification)
      );
    }
    return (
      (offer.price !== undefined && String(offer.price).trim() !== '') ||
      offer.lowPrice !== undefined ||
      Boolean(offer.priceSpecification)
    );
  }

  /**
   * Parses and validates JSON-LD (arrays, `@graph`, `@id` references, malformed blocks),
   * Microdata, and RDFa entities with multi-Product awareness, variant consistency checks,
   * separate Product Snippet vs Merchant Listing eligibility, and B2B quote handling.
   */
  validateSchemas(jsonLdArray: any[], options?: SchemaValidationOptions): ValidatedSchema[] {
    const { nodes, idIndex, parseFailures } = this.flattenAndIndexJsonLd(jsonLdArray || []);
    const results: ValidatedSchema[] = [...parseFailures];

    // Surface malformed raw JSON-LD blocks captured during HTML extraction
    for (const bad of options?.malformedJsonLd || []) {
      results.push({
        schemaType: 'INVALID_JSON_LD',
        format: 'json-ld',
        isValid: false,
        syntacticallyValid: false,
        propertiesComplete: false,
        consistentWithVisibleContent: 'UNKNOWN',
        googleSupportedFeature: false,
        googleFeatureEligibility: 'INELIGIBLE',
        actualGoogleAppearance: 'UNKNOWN_REQUIRES_GSC',
        errors: [`Invalid JSON-LD syntax: ${bad.error}`],
        findings: [
          {
            property: 'json-ld',
            message: `Failed to parse JSON-LD block: ${bad.error}`,
            severity: 'HIGH',
            confidence: 'CONFIRMED',
            isRequired: true,
            recommendation: 'Fix JSON syntax errors in <script type="application/ld+json"> tag.',
          },
        ],
        rawJson: (bad.raw || '').slice(0, 300),
      });
    }

    // Multi-Product entity inspection (Case A):
    // Before claiming a Product entity is missing offers/reviews across a page that emits
    // multiple Product blocks (e.g., an initial SSR shell + a hydrated Product with full Offer),
    // inspect ALL Product entities on the page. Never merge distinct product variants.
    const productNodes = nodes.filter((n) => {
      const t = Array.isArray(n['@type']) ? n['@type'] : [n['@type']];
      return t.some((x: any) => x === 'Product' || x === 'ProductGroup');
    });
    const anyProductHasCompleteOffer = productNodes.some((p) => {
      const offers = this.normalizeOfferList(p.offers, idIndex);
      return offers.some((o) => this.offerHasValidPrice(o));
    });
    const anyProductHasReviewOrRating = productNodes.some((p) => Boolean(p.review || p.aggregateRating));
    const distinctProductNames = new Set(
      productNodes
        .map((p) => (typeof p.name === 'string' ? p.name.trim().toLowerCase() : ''))
        .filter(Boolean),
    );
    // True when multiple blocks describe the same product (e.g. duplicate/layered Product schema)
    const hasCoexistingCompleteSameProduct =
      productNodes.length > 1 && distinctProductNames.size <= 1 && (anyProductHasCompleteOffer || anyProductHasReviewOrRating);

    for (const item of nodes) {
      const rawType = item['@type'];
      if (!rawType) {
        results.push({
          schemaType: 'MISSING_TYPE',
          format: 'json-ld',
          isValid: false,
          syntacticallyValid: true,
          propertiesComplete: false,
          consistentWithVisibleContent: 'UNKNOWN',
          googleSupportedFeature: false,
          googleFeatureEligibility: 'INELIGIBLE',
          actualGoogleAppearance: 'UNKNOWN_REQUIRES_GSC',
          errors: ['JSON-LD object is missing "@type" declaration.'],
          findings: [
            {
              property: '@type',
              message: 'JSON-LD object lacks a schema @type property.',
              severity: 'HIGH',
              confidence: 'CONFIRMED',
              isRequired: true,
              recommendation: 'Specify a valid Schema.org @type (e.g., Organization, Product, Article).',
            },
          ],
          rawJson: JSON.stringify(item).slice(0, 300),
        });
        continue;
      }

      const typeStr = Array.isArray(rawType) ? String(rawType[0]) : String(rawType);
      const mappedType = this.supportedTypes[typeStr] || 'OTHER';
      const googleSupported = GOOGLE_RICH_RESULT_TYPES.has(typeStr);

      const findings: SchemaFinding[] = [];
      const errors: string[] = [];
      let consistentWithVisibleContent: ValidatedSchema['consistentWithVisibleContent'] = 'UNKNOWN';
      let googleFeatureEligibility: GoogleFeatureEligibility = googleSupported ? 'ELIGIBLE' : 'NOT_GOOGLE_RICH_RESULT';
      let merchantListingEligibility: GoogleFeatureEligibility | undefined;

      switch (mappedType) {
        case 'ORGANIZATION':
        case 'LOCAL_BUSINESS':
          if (!item.name) {
            findings.push({
              property: 'name',
              message: `${typeStr}: Missing required property "name"`,
              severity: 'HIGH',
              confidence: 'CONFIRMED',
              isRequired: true,
              recommendation: 'Add the official organization or business name.',
            });
          }
          if (!item.url && !item.address) {
            findings.push({
              property: 'url',
              message: `${typeStr}: Recommended to provide "url" or "address"`,
              severity: 'LOW',
              confidence: 'ADVISORY',
              isRequired: false,
              recommendation: 'Include a canonical website URL or postal address.',
            });
          }
          if (mappedType === 'LOCAL_BUSINESS' && !item.address) {
            findings.push({
              property: 'address',
              message: `${typeStr}: Missing "address" (required for LocalBusiness rich features)`,
              severity: 'MEDIUM',
              confidence: 'LIKELY',
              isRequired: false,
              recommendation: 'Provide a structured PostalAddress matching the visible business address.',
            });
          }
          break;

        case 'PRODUCT': {
          // Google Product Snippet requirement: "name" AND at least one of "offers", "review", or "aggregateRating"
          if (!item.name) {
            findings.push({
              property: 'name',
              message: 'Product: Missing required property "name"',
              severity: 'HIGH',
              confidence: 'CONFIRMED',
              isRequired: true,
              recommendation: 'Provide the exact product title or model name in the "name" property.',
            });
          }

          const offers = this.normalizeOfferList(item.offers, idIndex);
          const hasOffers = offers.length > 0;
          const hasValidOfferPrice = offers.some((o) => this.offerHasValidPrice(o));
          const hasOfferCurrency = offers.some((o) => Boolean(o.priceCurrency));
          const hasOfferAvailability = offers.some((o) => Boolean(o.availability));
          const hasReviews = Boolean(
            this.resolveRef(item.review, idIndex) || this.resolveRef(item.aggregateRating, idIndex),
          );
          const hasVariantProducts = Array.isArray(item.hasVariant) && item.hasVariant.length > 0;

          if (!hasOffers && !hasReviews && !hasVariantProducts) {
            if (options?.isB2B) {
              // Quote-based B2B: never invent retail prices or require Offer schema
              findings.push({
                property: 'offers',
                message: 'Product: Missing "offers" property (acceptable for quote-based B2B items without public retail prices; required only if seeking Google Product Snippets)',
                severity: 'MEDIUM',
                confidence: 'ADVISORY',
                isRequired: false,
                recommendation: 'For quote-based B2B catalogs without public retail prices, do not fabricate retail Offer schema. Keep Product details accurate and provide clear Request Quote / MOQ / specification data on the page.',
              });
              googleFeatureEligibility = 'INELIGIBLE';
              merchantListingEligibility = 'INELIGIBLE';
            } else if (hasCoexistingCompleteSameProduct) {
              // Another Product entity on the same page for the same product already supplies offers/reviews!
              findings.push({
                property: 'offers',
                message: 'Product: Multiple Product schema blocks exist on this page with differing completeness (another Product block supplies offers/reviews). Consolidate into one complete Product entity.',
                severity: 'LOW',
                confidence: 'CONFIRMED',
                isRequired: false,
                recommendation: 'Consolidate duplicate/partial Product JSON-LD blocks into a single unified Product entity so search engines read consistent offer and availability signals.',
              });
              googleFeatureEligibility = 'PARTIAL';
            } else {
              findings.push({
                property: 'offers',
                message: 'Product: Must provide at least one of "offers", "review", or "aggregateRating" for Google Product Snippets',
                severity: 'HIGH',
                confidence: 'LIKELY',
                isRequired: false,
                recommendation: 'Add real public pricing via "offers" (only if a public price is displayed) or verified customer review/aggregateRating schema to qualify for Google Product Snippets.',
              });
              googleFeatureEligibility = 'INELIGIBLE';
              merchantListingEligibility = 'INELIGIBLE';
            }
          } else if (hasOffers) {
            if (!hasValidOfferPrice) {
              if (options?.isB2B) {
                findings.push({
                  property: 'offers.price',
                  message: 'Product Offer has no price (B2B quote-based item)',
                  severity: 'LOW',
                  confidence: 'ADVISORY',
                  isRequired: false,
                  recommendation: 'Specify pricing terms or link to the quote inquiry pathway instead of fabricating a retail price.',
                });
                merchantListingEligibility = 'INELIGIBLE';
              } else {
                findings.push({
                  property: 'offers.price',
                  message: 'Product: Offer is missing "price" (or "lowPrice"/"priceSpecification")',
                  severity: 'HIGH',
                  confidence: 'CONFIRMED',
                  isRequired: true,
                  recommendation: 'Specify numerical "price" and ISO 4217 "priceCurrency" matching the visible selected variant.',
                });
                merchantListingEligibility = 'INELIGIBLE';
              }
            } else {
              if (!hasOfferCurrency) {
                findings.push({
                  property: 'offers.priceCurrency',
                  message: 'Product Offer is missing ISO 4217 "priceCurrency"',
                  severity: 'MEDIUM',
                  confidence: 'CONFIRMED',
                  isRequired: false,
                  recommendation: 'Add a 3-letter ISO 4217 currency code (e.g., INR, USD, EUR) matching the displayed price.',
                });
              }
              merchantListingEligibility =
                item.name && hasValidOfferPrice && hasOfferCurrency && hasOfferAvailability && item.image
                  ? 'ELIGIBLE'
                  : 'PARTIAL';
            }

            // Visible selected-variant consistency check (price & currency)
            if (options?.visibleVariant && offers[0]) {
              const schemaPrice = Number(offers[0].price ?? offers[0].lowPrice);
              const visiblePrice = options.visibleVariant.price;
              const schemaCurrency = String(offers[0].priceCurrency || '').toUpperCase();
              const visibleCurrency = String(options.visibleVariant.currency || '').toUpperCase();
              let mismatch = false;
              if (Number.isFinite(schemaPrice) && typeof visiblePrice === 'number' && Math.abs(schemaPrice - visiblePrice) > 0.01) {
                mismatch = true;
                findings.push({
                  property: 'offers.price',
                  message: `Product Offer price (${schemaPrice}) does not match visible selected variant price (${visiblePrice})`,
                  severity: 'HIGH',
                  confidence: 'CONFIRMED',
                  isRequired: true,
                  recommendation: 'Synchronize JSON-LD Offer price with the visible price of the currently selected product variant.',
                });
              }
              if (schemaCurrency && visibleCurrency && schemaCurrency !== visibleCurrency) {
                mismatch = true;
                findings.push({
                  property: 'offers.priceCurrency',
                  message: `Product Offer currency (${schemaCurrency}) does not match visible currency (${visibleCurrency})`,
                  severity: 'MEDIUM',
                  confidence: 'CONFIRMED',
                  isRequired: false,
                  recommendation: 'Match priceCurrency to the currency displayed on the page.',
                });
              }
              consistentWithVisibleContent = mismatch ? 'MISMATCH' : 'CONSISTENT';
            }
          }

          if (!hasReviews) {
            findings.push({
              property: 'aggregateRating',
              message: 'Product: Optional "aggregateRating" or "review" is not provided',
              severity: 'LOW',
              confidence: 'ADVISORY',
              isRequired: false,
              recommendation: 'Add genuine customer reviews and ratings (only when visible on the page) to be eligible for review stars.',
            });
          }
          break;
        }

        case 'ARTICLE':
          if (!item.headline) {
            findings.push({
              property: 'headline',
              message: 'Article: Missing required property "headline"',
              severity: 'HIGH',
              confidence: 'CONFIRMED',
              isRequired: true,
              recommendation: 'Add a clear article headline matching the visible page title/H1.',
            });
          }
          if (!item.author) {
            findings.push({
              property: 'author',
              message: 'Article: Missing recommended property "author"',
              severity: 'MEDIUM',
              confidence: 'LIKELY',
              isRequired: false,
              recommendation: 'Specify author Person or Organization matching the visible byline.',
            });
          }
          if (!item.datePublished) {
            findings.push({
              property: 'datePublished',
              message: 'Article: Recommended to provide "datePublished"',
              severity: 'LOW',
              confidence: 'ADVISORY',
              isRequired: false,
              recommendation: 'Add ISO 8601 publication date timestamp.',
            });
          }
          break;

        case 'BREADCRUMB':
          if (!item.itemListElement || !Array.isArray(item.itemListElement) || item.itemListElement.length === 0) {
            findings.push({
              property: 'itemListElement',
              message: 'BreadcrumbList: "itemListElement" array is missing or empty',
              severity: 'HIGH',
              confidence: 'CONFIRMED',
              isRequired: true,
              recommendation: 'Populate itemListElement with ordered ListItem entries.',
            });
          } else {
            for (let i = 0; i < item.itemListElement.length; i++) {
              const el = this.resolveRef(item.itemListElement[i], idIndex);
              if (!el?.position) {
                findings.push({
                  property: `itemListElement[${i}].position`,
                  message: `BreadcrumbList: ListItem #${i + 1} missing "position"`,
                  severity: 'MEDIUM',
                  confidence: 'CONFIRMED',
                  isRequired: true,
                  recommendation: 'Add 1-based sequential position index to each breadcrumb item.',
                });
              }
              if (!el?.item && !el?.name) {
                findings.push({
                  property: `itemListElement[${i}].name`,
                  message: `BreadcrumbList: ListItem #${i + 1} missing "item" or "name"`,
                  severity: 'MEDIUM',
                  confidence: 'CONFIRMED',
                  isRequired: true,
                  recommendation: 'Provide target URL in "item" and label in "name".',
                });
              }
            }
          }
          break;

        case 'FAQ':
          if (!item.mainEntity || !Array.isArray(item.mainEntity) || item.mainEntity.length === 0) {
            findings.push({
              property: 'mainEntity',
              message: 'FAQPage: "mainEntity" array is missing or empty',
              severity: 'HIGH',
              confidence: 'CONFIRMED',
              isRequired: true,
              recommendation: 'Include Question and Answer objects in mainEntity array.',
            });
          } else {
            for (let i = 0; i < item.mainEntity.length; i++) {
              const q = this.resolveRef(item.mainEntity[i], idIndex);
              if (q?.['@type'] !== 'Question') {
                findings.push({
                  property: `mainEntity[${i}].@type`,
                  message: `FAQPage item #${i + 1} must be of @type "Question"`,
                  severity: 'MEDIUM',
                  confidence: 'CONFIRMED',
                  isRequired: true,
                  recommendation: 'Set @type to "Question".',
                });
              }
              if (!q?.name) {
                findings.push({
                  property: `mainEntity[${i}].name`,
                  message: `FAQPage Question #${i + 1} is missing question text in "name"`,
                  severity: 'HIGH',
                  confidence: 'CONFIRMED',
                  isRequired: true,
                  recommendation: 'Set question title or inquiry in "name".',
                });
              }
              const ans = this.resolveRef(q?.acceptedAnswer, idIndex);
              if (!ans || !ans.text) {
                findings.push({
                  property: `mainEntity[${i}].acceptedAnswer.text`,
                  message: `FAQPage Question #${i + 1} is missing "acceptedAnswer.text"`,
                  severity: 'HIGH',
                  confidence: 'CONFIRMED',
                  isRequired: true,
                  recommendation: 'Provide answer text in acceptedAnswer.text.',
                });
              }
            }
          }
          break;

        case 'EVENT':
          if (!item.name || !item.startDate || !item.location) {
            findings.push({
              property: !item.name ? 'name' : !item.startDate ? 'startDate' : 'location',
              message: 'Event: Missing required property ("name", "startDate", or "location")',
              severity: 'HIGH',
              confidence: 'CONFIRMED',
              isRequired: true,
              recommendation: 'Provide event name, ISO 8601 startDate, and Place/VirtualLocation.',
            });
          }
          break;

        case 'RECIPE':
          if (!item.name || !item.image) {
            findings.push({
              property: !item.name ? 'name' : 'image',
              message: 'Recipe: Missing required property ("name" or "image")',
              severity: 'HIGH',
              confidence: 'CONFIRMED',
              isRequired: true,
              recommendation: 'Provide recipe name and high-resolution image URL.',
            });
          }
          break;

        case 'JOB_POSTING':
          for (const reqProp of ['title', 'description', 'datePosted', 'hiringOrganization']) {
            if (!item[reqProp]) {
              findings.push({
                property: reqProp,
                message: `JobPosting: Missing required property "${reqProp}"`,
                severity: 'HIGH',
                confidence: 'CONFIRMED',
                isRequired: true,
                recommendation: `Add valid "${reqProp}" to JobPosting structured data.`,
              });
            }
          }
          break;

        case 'VIDEO':
          for (const reqProp of ['name', 'thumbnailUrl', 'uploadDate']) {
            if (!item[reqProp]) {
              findings.push({
                property: reqProp,
                message: `VideoObject: Missing required property "${reqProp}"`,
                severity: 'HIGH',
                confidence: 'CONFIRMED',
                isRequired: true,
                recommendation: `Add "${reqProp}" to VideoObject schema.`,
              });
            }
          }
          break;

        case 'SERVICE':
        case 'WEBSITE':
        case 'PERSON':
          if (!item.name) {
            findings.push({
              property: 'name',
              message: `${typeStr}: Recommended property "name" is missing`,
              severity: 'LOW',
              confidence: 'ADVISORY',
              isRequired: false,
              recommendation: `Include a clear "name" on ${typeStr} schema.`,
            });
          }
          break;
      }

      for (const f of findings) {
        if (f.isRequired || f.severity === 'HIGH') {
          errors.push(f.message);
        }
      }

      if (errors.length > 0 && googleSupported) {
        googleFeatureEligibility = 'INELIGIBLE';
      }

      results.push({
        schemaType: mappedType,
        rawSchemaType: typeStr,
        format: 'json-ld',
        isValid: errors.length === 0,
        syntacticallyValid: true,
        propertiesComplete: findings.every((f) => !f.isRequired),
        consistentWithVisibleContent,
        googleSupportedFeature: googleSupported,
        googleFeatureEligibility,
        merchantListingEligibility,
        actualGoogleAppearance: 'UNKNOWN_REQUIRES_GSC',
        errors,
        findings,
        rawJson: JSON.stringify(item).slice(0, 500),
      });
    }

    // Validate Microdata & RDFa entities alongside JSON-LD
    const validateHtmlEntities = (
      entities: Array<{ type: string; properties: Record<string, string[]> }> | undefined,
      format: 'microdata' | 'rdfa',
    ) => {
      for (const ent of entities || []) {
        const typeStr = ent.type.replace(/^https?:\/\/schema\.org\//i, '').replace(/^schema:/i, '');
        const mappedType = this.supportedTypes[typeStr] || 'OTHER';
        const googleSupported = GOOGLE_RICH_RESULT_TYPES.has(typeStr);
        const findings: SchemaFinding[] = [];
        const errors: string[] = [];

        if (mappedType === 'PRODUCT') {
          if (!ent.properties.name?.length) {
            findings.push({
              property: 'name',
              message: `Product (${format}): Missing required property "name"`,
              severity: 'HIGH',
              confidence: 'CONFIRMED',
              isRequired: true,
              recommendation: 'Add itemprop/property="name" on the Product element.',
            });
          }
          const hasOfferProp = Boolean(ent.properties.offers?.length || ent.properties.price?.length);
          const hasReviewProp = Boolean(ent.properties.review?.length || ent.properties.aggregateRating?.length);
          if (!hasOfferProp && !hasReviewProp && !options?.isB2B && !anyProductHasCompleteOffer) {
            findings.push({
              property: 'offers',
              message: `Product (${format}): Missing offers, review, or aggregateRating`,
              severity: 'HIGH',
              confidence: 'LIKELY',
              isRequired: false,
              recommendation: 'Include Offer pricing or review markup for Google Product Snippet eligibility.',
            });
          }
        }
        for (const f of findings) {
          if (f.isRequired || f.severity === 'HIGH') errors.push(f.message);
        }
        results.push({
          schemaType: mappedType,
          rawSchemaType: typeStr,
          format,
          isValid: errors.length === 0,
          syntacticallyValid: true,
          propertiesComplete: findings.every((f) => !f.isRequired),
          consistentWithVisibleContent: 'UNKNOWN',
          googleSupportedFeature: googleSupported,
          googleFeatureEligibility: !googleSupported
            ? 'NOT_GOOGLE_RICH_RESULT'
            : errors.length === 0
              ? 'ELIGIBLE'
              : 'INELIGIBLE',
          actualGoogleAppearance: 'UNKNOWN_REQUIRES_GSC',
          errors,
          findings,
          rawJson: JSON.stringify({ '@type': typeStr, format, properties: ent.properties }).slice(0, 500),
        });
      }
    };

    validateHtmlEntities(options?.microdataEntities, 'microdata');
    validateHtmlEntities(options?.rdfaEntities, 'rdfa');

    return results;
  }
}
