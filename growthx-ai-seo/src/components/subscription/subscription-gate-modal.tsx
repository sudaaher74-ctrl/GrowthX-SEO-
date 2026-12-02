"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Loader2,
  Lock,
  Sparkles,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { api } from "@/lib/api-client";
import {
  SUBSCRIPTION_PLANS,
  isSelfServiceFreeTier,
  subscriptionEngine,
} from "@/lib/subscription-engine";
import type { Currency, BillingCycle } from "@/lib/pricing";

interface SubscriptionGateModalProps {
  orgId: string | null;
  onClaimed?: () => void;
}

export function SubscriptionGateModal({ orgId, onClaimed }: SubscriptionGateModalProps) {
  const queryClient = useQueryClient();
  const [selectedTier, setSelectedTier] = useState<"founder_free" | "starter">(() => {
    if (typeof window === "undefined") return "founder_free";
    try {
      const pending = sessionStorage.getItem("growthx_pending_plan");
      if (pending === "starter") return "starter";
    } catch {}
    return "founder_free";
  });
  const [currency, setCurrency] = useState<Currency>("INR");
  const [cycle, setCycle] = useState<BillingCycle>(() => {
    if (typeof window === "undefined") return "monthly";
    try {
      const pending = sessionStorage.getItem("growthx_pending_cycle");
      if (pending === "yearly") return "yearly";
    } catch {}
    return "monthly";
  });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const selectedPlan =
    SUBSCRIPTION_PLANS.find((p) => p.id === selectedTier) ?? SUBSCRIPTION_PLANS[0];

  const handleClaim = async () => {
    if (!orgId) return;
    setIsSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await api.claimFreeSubscription(orgId, selectedTier);
      subscriptionEngine.syncFromServer(orgId, res.subscriptionTier, {
        cycle,
        currency,
        forceClaim: true,
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["organizations"] }),
        queryClient.invalidateQueries({ queryKey: ["tokens"] }),
      ]);
      setIsSuccess(true);
      setTimeout(() => {
        onClaimed?.();
      }, 500);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Could not activate this plan. Please refresh and try again.",
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-brand-950/80 backdrop-blur-md p-4 sm:p-6">
      <div className="relative w-full max-w-4xl rounded-3xl border border-brand-200/80 bg-surface-1 p-6 sm:p-8 shadow-2xl my-auto animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="text-center max-w-xl mx-auto space-y-2">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-signal-400/40 bg-signal-400/15 px-3 py-0.5 text-xs font-mono font-bold text-brand-950">
            <Sparkles size={13} className="text-signal-500" />
            <span>Free Early Access · First 2 Plans Open</span>
          </div>

          <h2 className="text-2xl sm:text-3xl font-black tracking-tight text-brand-950">
            Choose your free plan
          </h2>
          <p className="text-xs sm:text-sm text-brand-500">
            Pick one of the first two plans to start free with 500,000 monthly credits. Each account can activate a free plan once — Growth and Agency are currently locked.
          </p>

          {/* Currency & Billing Cycle Toggles */}
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <div className="inline-flex items-center rounded-lg border border-brand-200 bg-surface-2 p-0.5 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setCurrency("INR")}
                className={cn(
                  "rounded-md px-2.5 py-1 transition cursor-pointer",
                  currency === "INR" ? "bg-surface-1 text-brand-950 shadow-xs" : "text-brand-500"
                )}
              >
                ₹ INR
              </button>
              <button
                type="button"
                onClick={() => setCurrency("USD")}
                className={cn(
                  "rounded-md px-2.5 py-1 transition cursor-pointer",
                  currency === "USD" ? "bg-surface-1 text-brand-950 shadow-xs" : "text-brand-500"
                )}
              >
                $ USD
              </button>
            </div>

            <div className="inline-flex items-center rounded-lg border border-brand-200 bg-surface-2 p-0.5 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setCycle("monthly")}
                className={cn(
                  "rounded-md px-2.5 py-1 transition cursor-pointer",
                  cycle === "monthly" ? "bg-surface-1 text-brand-950 shadow-xs" : "text-brand-500"
                )}
              >
                Monthly
              </button>
              <button
                type="button"
                onClick={() => setCycle("yearly")}
                className={cn(
                  "inline-flex items-center gap-1 rounded-md px-2.5 py-1 transition cursor-pointer",
                  cycle === "yearly" ? "bg-surface-1 text-brand-950 shadow-xs" : "text-brand-500"
                )}
              >
                <span>Yearly</span>
                <span className="rounded-full bg-signal-400 px-1 py-0.2 text-[9px] font-mono text-signal-ink font-extrabold">
                  -20%
                </span>
              </button>
            </div>
          </div>
        </div>

        {/* 4 Plan Cards (First 2 Free & Selectable, Growth & Agency Locked) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 my-6 items-stretch">
          {SUBSCRIPTION_PLANS.map((plan) => {
            const isFreeSelectable = isSelfServiceFreeTier(plan.id);
            const isAgency = plan.id === "agency";
            const isSelected = isFreeSelectable && selectedTier === plan.id;
            const price = plan.monthlyPrice[currency];
            const isYearly = cycle === "yearly";
            const effectivePrice = isYearly && price > 0 ? Math.round(price * 0.8) : price;

            return (
              <div
                key={plan.id}
                onClick={() => {
                  if (isSelfServiceFreeTier(plan.id)) setSelectedTier(plan.id);
                }}
                aria-disabled={!isFreeSelectable}
                className={cn(
                  "flex flex-col justify-between rounded-2xl border p-4 transition-all relative",
                  !isFreeSelectable
                    ? "border-brand-200/70 bg-surface-2/60 opacity-65 cursor-not-allowed"
                    : isSelected
                      ? "border-signal-400 bg-surface-1 ring-2 ring-signal-400/30 shadow-card cursor-pointer"
                      : "border-brand-200 bg-surface-1 hover:border-brand-300 cursor-pointer"
                )}
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="rounded-full bg-brand-100 px-2 py-0.5 text-[10px] font-bold text-brand-700">
                      {isFreeSelectable ? "Free Access" : isAgency ? "Blocked" : "Locked"}
                    </span>
                    {isSelected ? (
                      <CheckCircle2 size={15} className="text-signal-500" />
                    ) : !isFreeSelectable ? (
                      <Lock size={13} className="text-brand-400" />
                    ) : null}
                  </div>

                  <div>
                    <h3 className="font-extrabold text-sm text-brand-950">{plan.name}</h3>
                    <div className="mt-1 flex items-baseline gap-1">
                      <span className="text-xl font-black text-brand-950">
                        {isFreeSelectable
                          ? currency === "INR" ? "₹0" : "$0"
                          : currency === "INR" ? `₹${effectivePrice.toLocaleString("en-IN")}` : `$${effectivePrice}`}
                      </span>
                      <span className="text-[11px] text-brand-500 font-medium">
                        {isFreeSelectable ? "free" : "/mo"}
                      </span>
                    </div>
                  </div>

                  <ul className="space-y-1.5 pt-2 border-t border-brand-200/70 text-xs text-brand-700">
                    <li className="flex items-center gap-1.5">
                      <Check size={12} className="text-success-600 shrink-0" />
                      <span>{plan.websiteLimit} {plan.websiteLimit === 1 ? "website" : "websites"}</span>
                    </li>
                    <li className="flex items-center gap-1.5">
                      <Check size={12} className="text-success-600 shrink-0" />
                      <span>{plan.crawlPageLimit.toLocaleString()} crawl pages</span>
                    </li>
                    <li className="flex items-center gap-1.5">
                      <Check size={12} className="text-success-600 shrink-0" />
                      <span>{(plan.creditsMonthly / 1_000).toLocaleString()}K credits / mo</span>
                    </li>
                    <li className="flex items-center gap-1.5">
                      <Check size={12} className="text-success-600 shrink-0" />
                      <span>{plan.competitorsLimit} rivals tracked</span>
                    </li>
                  </ul>
                </div>

                <div className="mt-4 pt-3 border-t border-brand-200/70 text-center">
                  <span
                    className={cn(
                      "inline-flex items-center gap-1 text-xs font-bold",
                      !isFreeSelectable
                        ? "text-brand-400"
                        : isSelected
                          ? "text-brand-950"
                          : "text-brand-500"
                    )}
                  >
                    {!isFreeSelectable ? (
                      <>
                        <Lock size={11} />
                        <span>{isAgency ? "Agency Blocked" : "Admin Upgrade Only"}</span>
                      </>
                    ) : isSelected ? (
                      "Selected"
                    ) : (
                      "Click to select"
                    )}
                  </span>
                </div>
              </div>
            );
          })}
        </div>

        {errorMsg && (
          <div className="mb-4 rounded-xl border border-error-200 bg-error-50 px-3.5 py-2.5 text-xs font-semibold text-error-700">
            {errorMsg}
          </div>
        )}

        {/* Claim Action Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-brand-200/80">
          <p className="text-xs text-brand-500">
            Selected: <strong className="text-brand-950">{selectedPlan.name}</strong> · One-time free activation per account
          </p>

          <button
            type="button"
            disabled={isSubmitting || isSuccess || !orgId}
            onClick={handleClaim}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-signal-400 hover:bg-signal-500 active:scale-[0.98] px-6 py-2.5 text-xs font-extrabold text-signal-ink shadow-xs transition cursor-pointer disabled:opacity-60"
          >
            {isSubmitting ? (
              <>
                <Loader2 size={14} className="animate-spin text-signal-ink" />
                <span>Activating…</span>
              </>
            ) : isSuccess ? (
              <>
                <CheckCircle2 size={14} className="text-signal-ink" />
                <span>Plan Active!</span>
              </>
            ) : (
              <>
                <span>Activate {selectedPlan.name}</span>
                <ArrowRight size={14} />
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

