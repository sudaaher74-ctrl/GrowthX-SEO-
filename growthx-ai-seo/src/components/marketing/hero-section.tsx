"use client";

import { useState } from "react";
import { Check, AlertTriangle } from "lucide-react";
import { DomainAuditForm } from "@/components/marketing/domain-audit-form";
import { cn } from "@/lib/utils";

type PreviewView = "before" | "after";

function HeroBeforeAfterPreview() {
  const [view, setView] = useState<PreviewView>("after");

  return (
    <div className="landing-cq w-full">
      <div className="overflow-hidden rounded-2xl border border-brand-200 bg-surface-1 shadow-card">
        {/* Clean Browser Top Bar + Mobile-Friendly Before / After Toggle */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-brand-200 bg-surface-2 px-4 py-3">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={cn(
                "h-2 w-2 shrink-0 rounded-full",
                view === "after" ? "bg-success-500" : "bg-warning-500",
              )}
              aria-hidden="true"
            />
            <span className="truncate font-mono text-xs font-medium text-brand-600">
              yourstore.com/fresh-delivery
            </span>
          </div>

          <div
            role="group"
            aria-label="Preview state"
            className="inline-flex items-center rounded-xl border border-brand-200 bg-surface-1 p-0.5"
          >
            <button
              type="button"
              aria-pressed={view === "before"}
              onClick={() => setView("before")}
              className={cn(
                "min-h-9 rounded-lg px-3 py-1 text-xs font-semibold transition-colors cursor-pointer",
                view === "before"
                  ? "bg-brand-950 text-surface-1"
                  : "text-brand-600 hover:text-brand-950",
              )}
            >
              Before
            </button>
            <button
              type="button"
              aria-pressed={view === "after"}
              onClick={() => setView("after")}
              className={cn(
                "min-h-9 rounded-lg px-3 py-1 text-xs font-bold transition-colors cursor-pointer",
                view === "after"
                  ? "bg-signal-400 text-signal-ink"
                  : "text-brand-600 hover:text-brand-950",
              )}
            >
              After fix
            </button>
          </div>
        </div>

        {/* High-Legibility Responsive Preview Surface (Zero tiny 9px desktop mockups) */}
        <div className="p-4 sm:p-6 space-y-4">
          {/* Google Search Snippet Card */}
          <div className="rounded-xl border border-brand-200/80 bg-surface-2/60 p-4 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-brand-500">
                Google search snippet
              </span>
              <span
                className={cn(
                  "rounded-full px-2 py-0.5 text-[11px] font-semibold",
                  view === "after"
                    ? "bg-success-50 text-success-700"
                    : "bg-warning-50 text-warning-700",
                )}
              >
                {view === "after" ? "Optimized" : "Cut off & vague"}
              </span>
            </div>
            <p className="font-mono text-xs text-brand-500 break-all">
              yourstore.com › fresh-delivery
            </p>
            <p className="text-base font-bold text-primary-700 leading-snug">
              {view === "after"
                ? "Daily Farm-Fresh Milk Delivery | Same-Morning Drop"
                : "Home - Products"}
            </p>
            <p className="landing-prose text-xs sm:text-[13px] text-brand-600 leading-relaxed">
              {view === "after"
                ? "Order chilled A2 cow & buffalo milk delivered before 7 AM. Flexible daily plans, glass bottles, and zero preservatives."
                : "Welcome to our store. Click here to browse categories and manage your account login..."}
            </p>
          </div>

          {/* Live On-Page Visual Diff Card */}
          <div
            className={cn(
              "rounded-xl border p-4 space-y-3 transition-colors",
              view === "after"
                ? "border-success-500/50 bg-success-50/30"
                : "border-warning-500/50 bg-warning-50/30",
            )}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-brand-700">
                {view === "after" ? "Visual preview · Changes applied" : "Live page · Issues found"}
              </span>
              <span className="font-mono text-[11px] text-brand-500">
                {view === "after" ? "Preferred URL + FAQ JSON-LD added" : "4 deep blockers detected"}
              </span>
            </div>

            <div className="space-y-1">
              <p className="text-lg sm:text-xl font-bold tracking-tight text-brand-950 leading-snug">
                {view === "after"
                  ? "Fresh Farm Milk Delivered Before 7 AM"
                  : "Welcome"}
              </p>
              <p className="landing-prose text-xs sm:text-sm text-brand-600 leading-relaxed">
                {view === "after"
                  ? "Direct morning doorstep delivery with transparent pricing, fixed image dimensions for zero mobile screen jumps, and structured FAQ answers."
                  : "Unlabeled hero heading, missing image width/height causing mobile layout shifts, and no structured data for Google or AI assistants."}
              </p>
            </div>

            {/* Diagnostic Status Checklist */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
              {(view === "after"
                ? [
                    "Clear search title & main headline",
                    "Fixed image sizes (zero mobile jump)",
                    "Preferred URL tag prevents duplicates",
                    "FAQ answers ready for Google & AI",
                  ]
                : [
                    "Search headline too short (15 chars)",
                    "Images causing mobile screen jumps",
                    "Duplicate URL risk (no preferred link)",
                    "Missing rich result & AI FAQ data",
                  ]
              ).map((item) => (
                <div
                  key={item}
                  className="flex items-start gap-2 rounded-lg border border-brand-200/70 bg-surface-1 px-3 py-2 text-xs text-brand-800"
                >
                  {view === "after" ? (
                    <Check size={14} aria-hidden="true" className="mt-0.5 shrink-0 text-success-600" />
                  ) : (
                    <AlertTriangle
                      size={14}
                      aria-hidden="true"
                      className="mt-0.5 shrink-0 text-warning-600"
                    />
                  )}
                  <span className="leading-snug">{item}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function HeroSection() {
  return (
    <section className="relative border-b border-brand-200 pt-24 pb-14 sm:pt-28 sm:pb-20 lg:pt-32 lg:pb-24">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-10 lg:grid-cols-12 lg:items-center lg:gap-12">
          {/* Left Copy + Audit Input */}
          <div className="space-y-6 lg:col-span-6">
            <p className="inline-flex items-center gap-2 rounded-full border border-brand-200 bg-surface-1 px-3 py-1 text-xs font-semibold text-brand-700">
              <span className="h-1.5 w-1.5 rounded-full bg-signal-400" aria-hidden="true" />
              <span>Deep Website Forensics · Google &amp; AI Search</span>
            </p>

            <h1 className="landing-h1 font-extrabold tracking-tight text-brand-950 leading-[1.12]">
              Find the deep website issues costing you Google &amp; AI traffic.
            </h1>

            <p className="landing-prose text-base sm:text-lg text-brand-600 leading-relaxed max-w-xl">
              Reigel uncovers hidden crawl, speed, and AI-visibility blockers in plain English, lets you preview changes on your real website before publishing, and verifies every fix live.
            </p>

            <div className="max-w-lg space-y-2.5 pt-1">
              <DomainAuditForm buttonLabel="Audit my website" />
              <p className="text-xs text-brand-500">
                Free audit on any public website. Works with WordPress, Shopify, Webflow, Next.js &amp; custom sites.
              </p>
            </div>
          </div>

          {/* Right Responsive Before/After Preview */}
          <div className="lg:col-span-6">
            <HeroBeforeAfterPreview />
          </div>
        </div>
      </div>
    </section>
  );
}
