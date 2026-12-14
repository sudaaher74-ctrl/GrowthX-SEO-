import { Injectable, Logger, Optional } from '@nestjs/common';
import axios from 'axios';
import { createHash } from 'crypto';
import { QueueService } from '../queue/queue.service';
import { PrismaService } from '../../database/prisma.service';

export interface PerformanceMetrics {
  performanceScore?: number;
  accessibilityScore?: number;
  bestPracticesScore?: number;
  seoScore?: number;
  lcpMs?: number;
  inpMs?: number;
  clsScore?: number;
  isSimulated?: boolean;
}

const scorePercent = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1
    ? Math.round(value * 100)
    : undefined;

const metricValue = (value: unknown, digits: number): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Number(value.toFixed(digits))
    : undefined;

@Injectable()
export class PerformanceService {
  private readonly logger = new Logger(PerformanceService.name);
  private readonly apiKey = process.env.PAGESPEED_API_KEY;
  /** Cooldown timestamp after an HTTP 429 quota exhaustion to avoid hanging worker threads on 60s timeouts */
  private quotaExhaustedUntil: number | null = null;

  constructor(private readonly prisma: PrismaService, @Optional() private readonly queue?: QueueService) {}

  /**
   * Fetches Google PageSpeed Insights Core Web Vitals and Lighthouse scores for a URL
   */
  async fetchPageSpeedMetrics(pageId: string, targetUrl: string, strategy: 'MOBILE' | 'DESKTOP' = 'MOBILE'): Promise<PerformanceMetrics> {
    const redis = this.queue?.getRedisClient();
    const cooldownKey = `provider:pagespeed:cooldown:${createHash('sha256').update(this.apiKey || 'anonymous').digest('hex')}`;
    if (redis) {
      try { if (await redis.pttl(cooldownKey) > 0) return {}; }
      catch { this.logger.warn('PageSpeed shared cooldown unavailable; measurement deferred'); return {}; }
    }
    if (this.quotaExhaustedUntil && Date.now() < this.quotaExhaustedUntil) {
      const waitSeconds = Math.round((this.quotaExhaustedUntil - Date.now()) / 1000);
      this.logger.debug(
        `PageSpeed quota currently exhausted; skipping external call for ${targetUrl} (cooldown active for ${waitSeconds}s).`,
      );
      return {};
    }

    this.logger.log(`Fetching PageSpeed Insights (${strategy}) for: ${targetUrl}`);

    let metrics: PerformanceMetrics = {};

    // PageSpeed v5 accepts requests without an API key — an unkeyed call is
    // rate-limited against a shared daily pool rather than rejected — so we try
    // regardless and simply record nothing when the quota is spent. A key only
    // raises the quota; it was never required to get real numbers.
    //
    // What this must never do again is invent them. This previously derived
    // Core Web Vitals from a hash of the URL, and the `isSimulated` flag was
    // not persisted, so fabricated scores were indistinguishable from measured
    // ones in the database and in the client's report.
    {
      const hasKey = Boolean(this.apiKey && this.apiKey !== 'your_google_pagespeed_api_key');
      try {
        const params = [
          `url=${encodeURIComponent(targetUrl)}`,
          `strategy=${strategy}`,
          'category=PERFORMANCE',
          'category=ACCESSIBILITY',
          'category=BEST_PRACTICES',
          'category=SEO',
          ...(hasKey ? [`key=${this.apiKey}`] : []),
        ].join('&');
        const apiUrl = `https://www.googleapis.com/pagespeedonline/v5/runPagespeed?${params}`;

        // Keyless calls queue behind a shared pool and are slower.
        const response = await axios.get(apiUrl, { timeout: hasKey ? 20000 : 60000 });
        if (response.status === 200 && response.data) {
          const lighthouse = response.data.lighthouseResult?.categories || {};
          const audits = response.data.lighthouseResult?.audits || {};

          // INP is CrUX field data, not a Lighthouse lab audit. The PSI API
          // exposes its p75 value in loadingExperience.metrics.
          const fieldMetrics = response.data.loadingExperience?.metrics || {};
          const inpFieldMetric =
            fieldMetrics.INTERACTION_TO_NEXT_PAINT ||
            fieldMetrics.EXPERIMENTAL_INTERACTION_TO_NEXT_PAINT;

          metrics = {
            performanceScore: scorePercent(lighthouse.performance?.score),
            accessibilityScore: scorePercent(lighthouse.accessibility?.score),
            bestPracticesScore: scorePercent(lighthouse['best-practices']?.score),
            seoScore: scorePercent(lighthouse.seo?.score),
            lcpMs: metricValue(audits['largest-contentful-paint']?.numericValue, 1),
            inpMs: metricValue(inpFieldMetric?.percentile, 1),
            clsScore: metricValue(audits['cumulative-layout-shift']?.numericValue, 3),
            isSimulated: false,
          };
        }
      } catch (error: any) {
        // A failed measurement is missing data, not average data.
        const status = error?.response?.status;
        if (status === 429) {
          // Set 15-minute cooldown to avoid hammering the exhausted pool with 60-second timeouts
          const retryAfter = error.response?.headers?.['retry-after'];
          const asked = Number(retryAfter) > 0 ? Number(retryAfter) * 1000 : Date.parse(retryAfter || '') - Date.now();
          const cooldownMs = Math.max(15 * 60 * 1000, Number.isFinite(asked) ? asked : 0);
          this.quotaExhaustedUntil = Date.now() + cooldownMs;
          if (redis) await redis.eval(`local ttl = redis.call('PTTL', KEYS[1]);
            if ttl < tonumber(ARGV[1]) then redis.call('SET', KEYS[1], '1', 'PX', ARGV[1]) end; return 1`,
            1, cooldownKey, cooldownMs).catch(() => undefined);
          this.logger.warn(
            `PageSpeed quota exhausted for ${targetUrl}` +
              (hasKey
                ? '. Nothing recorded; cooling down for 15 minutes.'
                : '. Set PAGESPEED_API_KEY for a private quota — unkeyed calls share one pool with every anonymous caller.'),
          );
        } else {
          this.logger.warn(`PageSpeed failed for ${targetUrl}: ${error.message}. No performance data recorded.`);
        }
        return {};
      }
    }

    // Nothing measured (for example the API returned a non-200), so there is
    // nothing to store. Writing a row of undefined scores would show the page
    // as measured with blank results.
    if (
      metrics.performanceScore === undefined &&
      metrics.lcpMs === undefined &&
      metrics.inpMs === undefined &&
      metrics.clsScore === undefined &&
      metrics.accessibilityScore === undefined &&
      metrics.bestPracticesScore === undefined &&
      metrics.seoScore === undefined
    ) {
      this.logger.warn(`PageSpeed returned no usable metrics for ${targetUrl}; nothing recorded.`);
      return {};
    }

    // Save to Database
    try {
      await this.prisma.performance.upsert({
        where: { pageId },
        update: {
          performanceScore: metrics.performanceScore,
          accessibilityScore: metrics.accessibilityScore,
          bestPracticesScore: metrics.bestPracticesScore,
          seoScore: metrics.seoScore,
          lcpMs: metrics.lcpMs,
          inpMs: metrics.inpMs,
          clsScore: metrics.clsScore,
          fetchedAt: new Date(),
        },
        create: {
          pageId,
          performanceScore: metrics.performanceScore,
          accessibilityScore: metrics.accessibilityScore,
          bestPracticesScore: metrics.bestPracticesScore,
          seoScore: metrics.seoScore,
          lcpMs: metrics.lcpMs,
          inpMs: metrics.inpMs,
          clsScore: metrics.clsScore,
        },
      });
    } catch (dbErr) {
      this.logger.error(`Error saving Performance metrics for page ${pageId}`, dbErr);
    }

    return metrics;
  }

}
