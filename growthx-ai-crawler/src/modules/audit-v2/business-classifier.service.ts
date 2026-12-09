import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { AuditRulesConfigService } from './audit-rules-config.service';
import {
  BusinessClassificationResult,
  BusinessTypeV2,
  ClassificationSignal,
  PlatformTypeV2,
  SiteSignalSnapshot,
} from './audit-v2.types';

const PRICE_REGEX = /(?:₹|\$|€|£|\bUSD\b|\bINR\b|\bEUR\b)\s*\d[\d,]*(?:\.\d{2})?/i;
const CART_REGEX = /\b(add to cart|shopping cart|checkout|buy now|cart-drawer|wc-add-to-cart)\b/i;
const QUOTE_REGEX = /\b(request a quote|get a quote|request quote|rfq|bulk inquiry|send inquiry|enquire now|ask for price)\b/i;
const MOQ_INCOTERMS_REGEX = /\b(moq|minimum order quantity|fob|cif|exw|incoterms|exporter|manufacturer|wholesale)\b/i;
const SAAS_PRICING_REGEX = /\b(per month|\/mo|free trial|book a demo|start free|api docs|documentation|integrations)\b/i;
const LOCAL_REGEX = /\b(book appointment|call us|opening hours|serving|near me|directions|google maps)\b/i;
const PHONE_REGEX = /(?:\+?\d{1,3}[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}/;
const MARKETPLACE_REGEX = /\b(become a seller|multi-vendor|sellers|listings|marketplace)\b/i;

@Injectable()
export class BusinessClassifierService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rulesConfig: AuditRulesConfigService,
  ) {}

  detectPlatform(snapshot: SiteSignalSnapshot): { platform: PlatformTypeV2; platformSignals: string[] } {
    const config = this.rulesConfig.getConfig();
    const combinedHtml = snapshot.htmlSamples.join('\n').toLowerCase();
    const combinedUrls = snapshot.urls.join('\n').toLowerCase();

    for (const platform of ['shopify', 'wordpress', 'nextjs', 'wix'] as PlatformTypeV2[]) {
      const sigs = config.platforms[platform]?.signatures ?? [];
      const matched = sigs.filter(
        (sig) => combinedHtml.includes(sig.toLowerCase()) || combinedUrls.includes(sig.toLowerCase()),
      );
      if (matched.length > 0) {
        return { platform, platformSignals: matched };
      }
    }
    return { platform: 'custom', platformSignals: [] };
  }

  classify(
    snapshot: SiteSignalSnapshot,
    userOverrideType: BusinessTypeV2 | null = null,
  ): BusinessClassificationResult {
    const combinedHtml = snapshot.htmlSamples.join('\n');
    const urls = snapshot.urls;
    const { platform, platformSignals } = this.detectPlatform(snapshot);

    const hasCart = snapshot.hasCartOrCheckout ?? CART_REGEX.test(combinedHtml);
    const hasPrice = snapshot.hasVisiblePrices ?? PRICE_REGEX.test(combinedHtml);
    const hasQuote = snapshot.hasQuoteOrRfqCta ?? QUOTE_REGEX.test(combinedHtml);
    const hasMoq = snapshot.hasMoqOrIncoterms ?? MOQ_INCOTERMS_REGEX.test(combinedHtml);
    const hasPricingTiers = snapshot.hasPricingTiers ?? SAAS_PRICING_REGEX.test(combinedHtml);
    const hasAddressPhone =
      snapshot.hasAddressAndPhone ?? (LOCAL_REGEX.test(combinedHtml) && PHONE_REGEX.test(combinedHtml));
    const articleCount =
      snapshot.articleCount ?? urls.filter((u) => /\/(blog|news|articles|insights|journal)\//i.test(u)).length;
    const productCount =
      snapshot.productCount ?? urls.filter((u) => /\/(product|products|item|catalog)\//i.test(u)).length;
    const totalPages = snapshot.totalPages ?? Math.max(1, urls.length);

    const scores: Record<BusinessTypeV2, number> = {
      b2b_quote: 0,
      ecommerce: 0,
      local_service: 0,
      saas: 0,
      publisher: 0,
      lead_gen: 0,
      marketplace: 0,
      portfolio: 0,
    };

    const signals: ClassificationSignal[] = [
      { signal: 'quote_cta', matched: hasQuote, evidence: hasQuote ? 'Quote/RFQ CTA detected' : undefined },
      { signal: 'moq_or_incoterms', matched: hasMoq, evidence: hasMoq ? 'MOQ/Incoterms/Wholesale terms detected' : undefined },
      { signal: 'cart_or_checkout', matched: hasCart, evidence: hasCart ? 'Cart/checkout markup detected' : undefined },
      { signal: 'visible_price', matched: hasPrice, evidence: hasPrice ? 'Visible currency/price detected' : undefined },
      { signal: 'pricing_tiers', matched: hasPricingTiers, evidence: hasPricingTiers ? 'SaaS pricing/trial/docs detected' : undefined },
      { signal: 'address_and_phone', matched: hasAddressPhone, evidence: hasAddressPhone ? 'Local address/phone + booking CTA' : undefined },
      { signal: 'high_article_volume', matched: articleCount >= 10, evidence: articleCount >= 10 ? `${articleCount} article URLs` : undefined },
    ];

    if (hasQuote && (hasMoq || productCount > 0)) scores.b2b_quote += 45;
    if (hasMoq) scores.b2b_quote += 35;
    if (!hasCart && !hasPrice && productCount > 0) scores.b2b_quote += 25;

    if (hasCart) scores.ecommerce += 50;
    if (hasPrice) scores.ecommerce += 35;
    if (platform === 'shopify' && hasCart) scores.ecommerce += 20;

    if (hasPricingTiers && !hasCart) scores.saas += 60;
    if (hasAddressPhone && !hasCart && !hasMoq) scores.local_service += 55;
    if (articleCount >= 10 && articleCount / totalPages >= 0.4 && !hasCart) scores.publisher += 65;
    if (MARKETPLACE_REGEX.test(combinedHtml)) scores.marketplace += 60;
    if (hasQuote && !hasMoq && productCount === 0) scores.lead_gen += 55;
    if (totalPages <= 12 && !hasCart && !hasQuote && !hasPricingTiers) scores.portfolio += 40;

    const ranked = (Object.entries(scores) as Array<[BusinessTypeV2, number]>).sort((a, b) => b[1] - a[1]);
    const [topType, topScore] = ranked[0];
    const detectedType: BusinessTypeV2 = topScore > 0 ? topType : 'lead_gen';
    const effectiveType = userOverrideType ?? detectedType;
    const confidenceScore = Math.min(100, Math.max(25, topScore));
    const confidence: 'high' | 'medium' | 'low' =
      confidenceScore >= 70 ? 'high' : confidenceScore >= 40 ? 'medium' : 'low';

    return {
      businessType: effectiveType,
      detectedType,
      userOverrideType,
      platform,
      confidence,
      confidenceScore,
      signals,
      platformSignals,
    };
  }

  async getOrDetectForProject(projectId: string): Promise<BusinessClassificationResult | null> {
    const profile = await this.prisma.projectBusinessProfile.findUnique({
      where: { projectId },
    });
    if (profile?.businessTypeV2) {
      const detected = profile.businessTypeV2 as BusinessTypeV2;
      const override = (profile.userOverrideType as BusinessTypeV2 | null) ?? null;
      return {
        businessType: override ?? detected,
        detectedType: detected,
        userOverrideType: override,
        platform: (profile.platformDetected as PlatformTypeV2) ?? 'custom',
        confidence: (profile.confidence as 'high' | 'medium' | 'low') ?? 'medium',
        confidenceScore: profile.confidence === 'high' ? 85 : profile.confidence === 'low' ? 35 : 60,
        signals: Array.isArray(profile.classificationSignals)
          ? (profile.classificationSignals as unknown as ClassificationSignal[])
          : [],
        platformSignals: [],
      };
    }

    const website = await this.prisma.website.findFirst({
      where: { projectId },
      orderBy: { createdAt: 'asc' },
      select: { id: true, domain: true },
    });
    if (!website) return null;

    const latestCrawl = await this.prisma.crawlJob.findFirst({
      where: { websiteId: website.id, status: 'COMPLETED' },
      orderBy: { createdAt: 'desc' },
      select: { id: true },
    });

    const pages = latestCrawl
      ? await this.prisma.page.findMany({
          where: { crawlJobId: latestCrawl.id, statusCode: 200 },
          take: 30,
          select: { url: true, title: true, metaDescription: true, h1: true },
        })
      : [];

    const htmlSamples = pages.map((p) => `${p.title ?? ''} ${p.metaDescription ?? ''} ${(p.h1 ?? []).join(' ')}`);
    const result = this.classify({
      domain: website.domain,
      htmlSamples,
      urls: pages.map((p) => p.url),
      totalPages: pages.length,
    });

    if (profile) {
      await this.prisma.projectBusinessProfile.update({
        where: { projectId },
        data: {
          businessTypeV2: result.detectedType,
          platformDetected: result.platform,
          classificationSignals: result.signals as any,
        },
      });
    }

    return result;
  }

  async setOverride(projectId: string, overrideType: BusinessTypeV2 | null) {
    const existing = await this.prisma.projectBusinessProfile.findUnique({ where: { projectId } });
    if (existing) {
      await this.prisma.projectBusinessProfile.update({
        where: { projectId },
        data: { userOverrideType: overrideType },
      });
    } else {
      const website = await this.prisma.website.findFirst({ where: { projectId }, select: { domain: true } });
      await this.prisma.projectBusinessProfile.create({
        data: {
          projectId,
          domain: website?.domain ?? 'unknown',
          businessName: website?.domain ?? 'Website',
          industry: overrideType ?? 'general',
          businessTypeV2: overrideType ?? 'lead_gen',
          userOverrideType: overrideType,
          source: 'manual',
        },
      });
    }
    return this.getOrDetectForProject(projectId);
  }
}
