"use client";

import { useSyncExternalStore } from "react";
import type { Currency, BillingCycle } from "./pricing";

export type SubscriptionTierId = "founder_free" | "starter" | "growth" | "agency";

/** Only the first 2 plans can be self-claimed for free (once per account). */
export const SELF_SERVICE_FREE_TIERS: readonly SubscriptionTierId[] = ["founder_free", "starter"] as const;

export function isSelfServiceFreeTier(tierId: SubscriptionTierId | null | undefined): tierId is "founder_free" | "starter" {
  return tierId === "founder_free" || tierId === "starter";
}

export function normalizeSubscriptionTier(raw: unknown): SubscriptionTierId {
  const normalized = typeof raw === "string" ? raw.toLowerCase().trim() : "";
  if (normalized === "agency") return "agency";
  if (normalized === "growth") return "growth";
  if (normalized === "starter") return "starter";
  return "founder_free";
}

/** Automated Fix Engine (GitHub PRs, direct CMS auto-apply, batch pushes) is exclusive to Agency. */
export function hasAutomatedFixEngine(tierId: SubscriptionTierId | null | undefined): boolean {
  return tierId === "agency";
}

export interface SubscriptionPlanDef {
  id: SubscriptionTierId;
  name: string;
  badge: string;
  blurb: string;
  monthlyPrice: Record<Currency, number>;
  websiteLimit: number;
  crawlPageLimit: number;
  aiCyclesMonthly: number;
  competitorsLimit: number;
  creditsMonthly: number;
  features: string[];
  popular?: boolean;
  isPromotionalFree?: boolean;
}

export interface ClaimedSubscription {
  tierId: SubscriptionTierId;
  tierName: string;
  claimedAt: string;
  expiresAt: string;
  status: "active" | "expired";
  billingCycle: BillingCycle;
  currency: Currency;
  limits: {
    websites: number;
    crawlPages: number;
    aiCycles: number;
    competitors: number;
    credits: number;
  };
}

export const DEFAULT_SUBSCRIPTION_LIMITS = {
  websites: 1,
  crawlPages: 5000,
  aiCycles: 2,
  competitors: 5,
  credits: 500000,
} as const;

export const SUBSCRIPTION_PLANS: readonly SubscriptionPlanDef[] = [
  {
    id: "founder_free",
    name: "Founder Early Access Pass",
    badge: "100% Free Access",
    blurb: "Complimentary access for founders & marketing teams through December 31, 2026.",
    monthlyPrice: { INR: 0, USD: 0 },
    websiteLimit: 1,
    crawlPageLimit: 5000,
    aiCyclesMonthly: 2,
    competitorsLimit: 5,
    creditsMonthly: 500000,
    isPromotionalFree: true,
    popular: true,
    features: [
      "1 Monitored Website",
      "5,000 Crawl Pages per audit cycle",
      "2 Monthly AI Visibility Audits (ChatGPT, Perplexity, Claude, Gemini)",
      "Plain-English Action Plan & step-by-step platform fix guides",
      "5 Tracked Competitors & Rival Radar",
      "500,000 monthly credits allowance",
      "Zero card required · Zero auto-renew",
    ],
  },
  {
    id: "starter",
    name: "Starter",
    badge: "Solo Business",
    blurb: "Audit your site, watch your rivals and see how AI assistants talk about you.",
    monthlyPrice: { INR: 2999, USD: 39 },
    websiteLimit: 1,
    crawlPageLimit: 5000,
    aiCyclesMonthly: 2,
    competitorsLimit: 5,
    creditsMonthly: 500000,
    isPromotionalFree: false,
    features: [
      "1 Monitored Website",
      "5,000 Crawl Pages per audit cycle",
      "2 Monthly AI Visibility Audits",
      "Up to 5 competitors tracked",
      "Google Search Console & GA4 reports",
      "Plain-English Action Plan, 5-platform fix guides & developer handoff",
      "Live URL fix verification",
      "Email support",
    ],
  },
  {
    id: "growth",
    name: "Growth",
    badge: "Growing Brands",
    blurb: "More sites, Google Business rankings, and the complete fix-and-verify loop.",
    monthlyPrice: { INR: 7999, USD: 99 },
    websiteLimit: 5,
    crawlPageLimit: 25000,
    aiCyclesMonthly: 10,
    competitorsLimit: 15,
    creditsMonthly: 2000000,
    isPromotionalFree: false,
    features: [
      "Up to 5 Monitored Websites",
      "25,000 Crawl Pages capacity",
      "10 Monthly AI Visibility Audits",
      "Daily rival page tracking with counter-move drafts",
      "Google Business Profile: audit, reviews & local map grid",
      "Before/after re-crawl proof for every fix",
      "2,000,000 monthly credits allowance",
      "Priority support",
    ],
  },
  {
    id: "agency",
    name: "Agency",
    badge: "Agencies & Enterprise",
    blurb: "Run many client workspaces, export client reports, and white-label your portal.",
    monthlyPrice: { INR: 14999, USD: 189 },
    websiteLimit: 20,
    crawlPageLimit: 100000,
    aiCyclesMonthly: 50,
    competitorsLimit: 50,
    creditsMonthly: 10000000,
    isPromotionalFree: false,
    features: [
      "Up to 20 Monitored Websites",
      "100,000 Crawl Pages capacity",
      "50 Monthly AI Visibility Audits",
      "Automated Fix Engine (GitHub PRs, CMS auto-apply & batch fixes)",
      "White-Label Client Portal & Branding Suite",
      "Multiple Google Business Profile locations",
      "Client-ready PDF executive reports",
      "10,000,000 monthly credits allowance",
      "Dedicated 24/7 priority support",
    ],
  },
] as const;

const STORAGE_PREFIX = "growthx_subscription_claim_";
const PROMO_END_DATE = "2026-12-31T23:59:59.999Z";

function getStorageKey(orgId: string | null | undefined): string {
  return `${STORAGE_PREFIX}${orgId || "default"}`;
}

const listeners = new Set<() => void>();
const snapshotCache = new Map<string, { raw: string | null; parsed: ClaimedSubscription | null }>();

function notifyListeners() {
  for (const listener of listeners) {
    try {
      listener();
    } catch {
      // ignore
    }
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    if (e.key?.startsWith(STORAGE_PREFIX)) {
      snapshotCache.clear();
      notifyListeners();
    }
  });
}

export const subscriptionEngine = {
  getClaimedSubscription(orgId: string | null | undefined): ClaimedSubscription | null {
    if (typeof window === "undefined") return null;
    const key = getStorageKey(orgId);
    try {
      const raw = localStorage.getItem(key);
      const cached = snapshotCache.get(key);
      if (cached && cached.raw === raw) {
        return cached.parsed;
      }

      if (!raw) {
        snapshotCache.set(key, { raw: null, parsed: null });
        return null;
      }

      const parsed: ClaimedSubscription = JSON.parse(raw);
      if (!parsed || !parsed.tierId) {
        snapshotCache.set(key, { raw, parsed: null });
        return null;
      }

      const planDef =
        SUBSCRIPTION_PLANS.find((p) => p.id === parsed.tierId) ?? SUBSCRIPTION_PLANS[0];

      parsed.limits = {
        websites: parsed.limits?.websites ?? planDef.websiteLimit,
        crawlPages: parsed.limits?.crawlPages ?? planDef.crawlPageLimit,
        aiCycles: parsed.limits?.aiCycles ?? planDef.aiCyclesMonthly,
        competitors: parsed.limits?.competitors ?? planDef.competitorsLimit,
        credits: parsed.limits?.credits ?? planDef.creditsMonthly,
      };

      snapshotCache.set(key, { raw, parsed });
      return parsed;
    } catch {
      return null;
    }
  },

  claimSubscription(
    orgId: string | null | undefined,
    tierId: SubscriptionTierId,
    options?: {
      cycle?: BillingCycle;
      currency?: Currency;
    }
  ): ClaimedSubscription {
    const plan = SUBSCRIPTION_PLANS.find((p) => p.id === tierId) ?? SUBSCRIPTION_PLANS[0];
    const now = new Date().toISOString();
    const key = getStorageKey(orgId);

    const claimed: ClaimedSubscription = {
      tierId: plan.id,
      tierName: plan.name,
      claimedAt: now,
      expiresAt: PROMO_END_DATE,
      status: "active",
      billingCycle: options?.cycle ?? "monthly",
      currency: options?.currency ?? "INR",
      limits: {
        websites: plan.websiteLimit,
        crawlPages: plan.crawlPageLimit,
        aiCycles: plan.aiCyclesMonthly,
        competitors: plan.competitorsLimit,
        credits: plan.creditsMonthly,
      },
    };

    if (typeof window !== "undefined") {
      try {
        const raw = JSON.stringify(claimed);
        localStorage.setItem(key, raw);
        snapshotCache.set(key, { raw, parsed: claimed });
        notifyListeners();
      } catch {
        // ignore storage errors
      }
    }

    return claimed;
  },

  /**
   * Aligns the client-cached subscription with the authoritative PostgreSQL
   * `Organization.subscriptionTier` returned by `/organizations`.
   * Prevents the UI from ever displaying stale client-only tiers (e.g. showing
   * "Agency · 20 sites" while the server enforces a 1-site tier) and immediately
   * reflects server/admin plan upgrades.
   */
  syncFromServer(
    orgId: string | null | undefined,
    serverTierRaw: unknown,
    options?: { cycle?: BillingCycle; currency?: Currency; forceClaim?: boolean }
  ): ClaimedSubscription | null {
    if (!orgId || typeof window === "undefined") return null;
    const serverTier = normalizeSubscriptionTier(serverTierRaw);
    const existing = this.getClaimedSubscription(orgId);
    const isPaidTier = serverTier !== "founder_free";

    // Preserve the initial welcome modal for brand-new founder_free workspaces
    // that have never claimed yet, unless explicitly forced.
    if (!existing && !isPaidTier && !options?.forceClaim) {
      return null;
    }

    const plan = SUBSCRIPTION_PLANS.find((p) => p.id === serverTier) ?? SUBSCRIPTION_PLANS[0];
    const nextCycle = options?.cycle ?? existing?.billingCycle ?? "monthly";
    const nextCurrency = options?.currency ?? existing?.currency ?? "INR";

    if (
      existing &&
      existing.tierId === plan.id &&
      existing.tierName === plan.name &&
      existing.status === "active" &&
      existing.billingCycle === nextCycle &&
      existing.currency === nextCurrency &&
      existing.limits.websites === plan.websiteLimit &&
      existing.limits.crawlPages === plan.crawlPageLimit &&
      existing.limits.aiCycles === plan.aiCyclesMonthly &&
      existing.limits.competitors === plan.competitorsLimit &&
      existing.limits.credits === plan.creditsMonthly
    ) {
      return existing;
    }

    const synced: ClaimedSubscription = {
      tierId: plan.id,
      tierName: plan.name,
      claimedAt: existing?.claimedAt ?? new Date().toISOString(),
      expiresAt: existing?.expiresAt ?? PROMO_END_DATE,
      status: "active",
      billingCycle: nextCycle,
      currency: nextCurrency,
      limits: {
        websites: plan.websiteLimit,
        crawlPages: plan.crawlPageLimit,
        aiCycles: plan.aiCyclesMonthly,
        competitors: plan.competitorsLimit,
        credits: plan.creditsMonthly,
      },
    };

    try {
      const key = getStorageKey(orgId);
      const raw = JSON.stringify(synced);
      localStorage.setItem(key, raw);
      snapshotCache.set(key, { raw, parsed: synced });
      notifyListeners();
    } catch {
      // ignore storage errors
    }

    return synced;
  },

  hasClaimedSubscription(orgId: string | null | undefined): boolean {
    const sub = this.getClaimedSubscription(orgId);
    return Boolean(sub && sub.status === "active");
  },

  checkQuota(
    orgId: string | null | undefined,
    metric: "websites" | "crawlPages" | "aiCycles" | "competitors",
    currentUsage: number
  ): { allowed: boolean; limit: number; remaining: number } {
    const sub = this.getClaimedSubscription(orgId);
    const limit = sub ? sub.limits[metric] : DEFAULT_SUBSCRIPTION_LIMITS[metric];
    const remaining = Math.max(0, limit - currentUsage);
    const allowed = currentUsage < limit;

    return {
      allowed,
      limit,
      remaining,
    };
  },

  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};

/**
 * React hook to observe and interact with the workspace's subscription state.
 */
export function useSubscription(orgId: string | null | undefined) {
  const subscription = useSyncExternalStore(
    (onStoreChange) => subscriptionEngine.subscribe(onStoreChange),
    () => subscriptionEngine.getClaimedSubscription(orgId),
    () => null
  );

  const isClaimed = Boolean(subscription && subscription.status === "active");
  const plan = subscription
    ? SUBSCRIPTION_PLANS.find((p) => p.id === subscription.tierId) ?? SUBSCRIPTION_PLANS[0]
    : null;

  return {
    subscription,
    isClaimed,
    plan,
    canUseFixEngine: hasAutomatedFixEngine(subscription?.tierId),
    allPlans: SUBSCRIPTION_PLANS,
    claim: (tierId: SubscriptionTierId, options?: { cycle?: BillingCycle; currency?: Currency }) =>
      subscriptionEngine.claimSubscription(orgId, tierId, options),
    checkQuota: (metric: "websites" | "crawlPages" | "aiCycles" | "competitors", currentUsage: number) =>
      subscriptionEngine.checkQuota(orgId, metric, currentUsage),
  };
}
