"use client";

import { useState } from "react";
import Link from "next/link";
import { Check, ArrowRight } from "lucide-react";
import {
  PLANS,
  annualSavings,
  planPrice,
  type BillingCycle,
  type Currency,
} from "@/lib/pricing";
import { cn } from "@/lib/utils";

export function LandingPricing() {
  const [currency, setCurrency] = useState<Currency>("INR");
  const [cycle, setCycle] = useState<BillingCycle>("yearly");

  return (
    <section
      id="pricing"
      className="border-b border-brand-200/80 bg-canvas py-14 sm:py-20"
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col justify-between gap-6 md:flex-row md:items-end">
          <div className="max-w-xl">
            <p className="font-mono text-xs font-semibold uppercase tracking-[0.12em] text-primary-600">
              Pricing
            </p>
            <h2 className="mt-3 text-2xl font-extrabold tracking-[-0.03em] text-brand-950 sm:text-3xl lg:text-[36px] leading-tight">
              Choose your plan
            </h2>
            <p className="mt-3 text-brand-600">
              Start free with a website crawl and a prioritised list of fixes.
              No card required.
            </p>
          </div>

          {/* Currency & Billing Toggles */}
          <div className="flex flex-wrap items-center gap-3">
            <div className="inline-flex rounded-xl border border-brand-200 bg-surface-1 p-1">
              {(["monthly", "yearly"] as const).map((c) => (
                <button
                  key={c}
                  aria-pressed={cycle === c}
                  type="button"
                  onClick={() => setCycle(c)}
                  className={cn(
                    "rounded-lg px-3 py-2 text-sm font-semibold transition-colors cursor-pointer",
                    cycle === c
                      ? "bg-brand-950 text-surface-1"
                      : "text-brand-600 hover:text-brand-950",
                  )}
                >
                  {c === "yearly" ? "Yearly (Save 20%)" : "Monthly"}
                </button>
              ))}
            </div>

            <div className="inline-flex rounded-xl border border-brand-200 bg-surface-1 p-1">
              {(["INR", "USD"] as const).map((cur) => (
                <button
                  key={cur}
                  aria-pressed={currency === cur}
                  type="button"
                  onClick={() => setCurrency(cur)}
                  className={cn(
                    "rounded-lg px-2.5 py-2 font-mono text-sm font-bold transition-colors cursor-pointer",
                    currency === cur
                      ? "bg-primary-600 text-white"
                      : "text-brand-600 hover:text-brand-950",
                  )}
                >
                  {cur}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* 3 Plan Cards */}
        <div className="mt-10 grid grid-cols-1 gap-5 min-[830px]:grid-cols-3">
          {PLANS.map((plan) => {
            const isPopular = Boolean(plan.popular);
            return (
              <div
                key={plan.id}
                className={cn(
                  "relative flex flex-col justify-between rounded-2xl border p-4 lg:p-6 transition-all",
                  isPopular
                    ? "border-2 border-primary-500 bg-primary-50 shadow-lg"
                    : "border-brand-200 bg-surface-1 shadow-2xs",
                )}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-lg font-extrabold text-brand-950">
                      {plan.name}
                    </h3>
                    {isPopular && (
                      <span className="rounded-full bg-primary-600 px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase text-white">
                        Most Popular
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-sm font-medium text-brand-500">
                    {plan.audience}
                  </p>

                  <div className="mt-5 flex items-baseline gap-1.5">
                    <span className="font-mono text-4xl font-extrabold tracking-tight text-brand-950 tabular-nums">
                      {planPrice(plan.id, currency, cycle)}
                    </span>
                    <span className="text-sm font-medium text-brand-500">
                      / month
                    </span>
                  </div>
                  {cycle === "yearly" && (
                    <p className="mt-2 text-sm font-semibold text-success-600">
                      Billed yearly · Save {annualSavings(plan.id, currency)}{" "}
                      per year
                    </p>
                  )}
                  <p className="mt-3 text-sm leading-relaxed text-brand-600">
                    {plan.blurb}
                  </p>

                  <ul className="mt-6 space-y-2.5 border-t border-brand-100 pt-5">
                    {plan.features.slice(0, 4).map((feat) => (
                      <li
                        key={feat}
                        className="flex items-start gap-2 text-sm text-brand-700"
                      >
                        <Check
                          size={15}
                          className="mt-0.5 shrink-0 text-success-600"
                          aria-hidden="true"
                        />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <Link
                  href={`/login?mode=signup&plan=${plan.id}`}
                  className={cn(
                    "mt-7 inline-flex items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-bold transition-colors",
                    isPopular
                      ? "bg-primary-600 text-white hover:bg-primary-700"
                      : "bg-brand-950 text-surface-1 hover:bg-brand-800",
                  )}
                >
                  <span>Start with {plan.name}</span>
                  <ArrowRight size={14} aria-hidden="true" />
                </Link>
              </div>
            );
          })}
        </div>
        <details className="mt-6">
          <summary className="cursor-pointer text-center font-bold py-3">
            Compare all plan features
          </summary>
          <div className="grid gap-6 min-[830px]:grid-cols-3 mt-4">
            {PLANS.map((plan) => (
              <div key={plan.id}>
                <h3 className="font-bold">{plan.name}</h3>
                <ul className="mt-3 list-disc pl-5 space-y-2 text-sm">
                  {plan.features.map((feature) => (
                    <li key={feature}>{feature}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <Link className="block text-center mt-6 underline" href="/pricing">
            Full pricing details
          </Link>
        </details>
      </div>
    </section>
  );
}
