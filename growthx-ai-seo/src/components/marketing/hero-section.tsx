"use client";

import { useState } from "react";
import { Check, Sparkles, TrendingUp, AlertTriangle, ArrowUpRight, Globe } from "lucide-react";
import { DomainAuditForm } from "@/components/marketing/domain-audit-form";
import { AnimatedCounter } from "@/components/marketing/motion-primitives";
import { cn } from "@/lib/utils";

type HeroTab = "audit" | "ai" | "fix";

const HERO_TABS: { id: HeroTab; label: string }[] = [
  { id: "audit", label: "Website Audit" },
  { id: "ai", label: "AI Visibility" },
  { id: "fix", label: "Fix Engine" },
];

export function HeroSection() {
  const [activeTab, setActiveTab] = useState<HeroTab>("audit");

  return (
    <>
      {/* 1ST SCREEN: Full-viewport focused Hero */}
      <section className="flex min-h-[calc(100svh-4rem)] items-center border-b border-brand-200/80 bg-surface-1 pt-24 pb-16">
        <div className="mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8">
          {/* Clean Editorial Header */}
          <div className="mx-auto max-w-3xl text-center">
          <p className="font-mono text-xs font-semibold uppercase tracking-[0.14em] text-primary-600">
            Google SEO &amp; AI Search Workspace
          </p>

          <h1 className="mt-4 text-[34px] leading-[1.08] font-extrabold tracking-[-0.035em] text-brand-950 sm:text-5xl lg:text-[56px]">
            See what Google and AI miss on your site.{" "}
            <span className="text-primary-600">Fix it with proof.</span>
          </h1>

          <p className="mx-auto mt-5 max-w-2xl text-base leading-relaxed text-brand-600 sm:text-[17px]">
            Reigel reads every page of your website, checks how ChatGPT, Gemini, Claude, and
            Perplexity describe your brand, and gives you exact fixes you can verify live.
          </p>

          {/* Inline Live Domain Audit Form */}
          <div className="mx-auto mt-8 max-w-xl">
            <DomainAuditForm
              buttonLabel="Run free audit"
              inputContainerClassName="bg-surface-1 border border-brand-300 focus-within:border-brand-950 shadow-sm"
            />
            <div className="mt-3.5 flex flex-wrap items-center justify-center gap-x-5 gap-y-1.5 text-xs text-brand-500">
              <span className="inline-flex items-center gap-1.5">
                <Check size={13} className="text-success-600" aria-hidden="true" />
                No card required
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Check size={13} className="text-success-600" aria-hidden="true" />
                Real crawl measurements
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Check size={13} className="text-success-600" aria-hidden="true" />
                Works with WordPress, Shopify, Webflow &amp; GitHub
              </span>
            </div>
          </div>

          {/* Quiet Integration Row */}
          <p className="mt-8 text-xs text-brand-400">
            Connects with Google Search Console · Google Analytics 4 · Google Maps · ChatGPT ·
            Gemini · Claude · Perplexity
          </p>
          </div>
        </div>
      </section>

      {/* 2ND SCROLL: Crisp Product Preview Window */}
      <section id="preview" className="border-b border-brand-200/80 bg-canvas py-16 sm:py-24">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <div className="overflow-hidden rounded-2xl border border-brand-200 bg-surface-1 shadow-lg">
            {/* Window Top Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-brand-200 bg-surface-2 px-4 py-3 sm:px-5">
              <div className="flex items-center gap-2.5">
                <div className="flex items-center gap-1.5" aria-hidden="true">
                  <span className="h-2.5 w-2.5 rounded-full bg-brand-300" />
                  <span className="h-2.5 w-2.5 rounded-full bg-brand-300" />
                  <span className="h-2.5 w-2.5 rounded-full bg-brand-300" />
                </div>
                <span className="ml-1 font-mono text-[11px] font-medium text-brand-500">
                  app.reigel.in / workspace
                </span>
              </div>

              <div
                role="tablist"
                aria-label="Product preview modules"
                className="inline-flex max-w-full overflow-x-auto items-center gap-1 rounded-xl border border-brand-200 bg-surface-1 p-1"
              >
                {HERO_TABS.map((t) => {
                  const active = activeTab === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setActiveTab(t.id)}
                      className={cn(
                        "rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap",
                        active
                          ? "bg-brand-950 text-surface-1"
                          : "text-brand-600 hover:bg-surface-2 hover:text-brand-950",
                      )}
                    >
                      {t.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 4-KPI Identity Strip */}
            <div className="grid grid-cols-2 gap-3 border-b border-brand-200/80 bg-surface-1 p-4 sm:p-5 lg:grid-cols-4">
              <div className="rounded-xl border border-success-400/35 bg-kpi-health/75 p-3.5">
                <p className="font-mono text-[10.5px] font-semibold uppercase tracking-wider text-brand-700">
                  Site Health
                </p>
                <p className="mt-1 font-mono text-2xl font-extrabold text-brand-950 tabular-nums">
                  <AnimatedCounter target={84} />
                  <span className="text-sm font-semibold text-brand-600">/100</span>
                </p>
                <p className="mt-0.5 text-[11px] text-brand-700">Dynamic pages included</p>
              </div>
              <div className="rounded-xl border border-warning-400/35 bg-kpi-search/75 p-3.5">
                <p className="font-mono text-[10.5px] font-semibold uppercase tracking-wider text-brand-700">
                  Page-2 Opportunities
                </p>
                <p className="mt-1 font-mono text-2xl font-extrabold text-brand-950 tabular-nums">
                  <AnimatedCounter target={18} />
                </p>
                <p className="mt-0.5 text-[11px] text-brand-700">Ready to move to Page 1</p>
              </div>
              <div className="rounded-xl border border-primary-300/50 bg-kpi-traffic/75 p-3.5">
                <p className="font-mono text-[10.5px] font-semibold uppercase tracking-wider text-brand-700">
                  Target City Traffic
                </p>
                <p className="mt-1 font-mono text-2xl font-extrabold text-brand-950 tabular-nums">
                  <AnimatedCounter target={42} prefix="+" suffix="%" />
                </p>
                <p className="mt-0.5 text-[11px] text-brand-700">Human visits (bots filtered)</p>
              </div>
              <div className="rounded-xl border border-accent-400/45 bg-kpi-ai/75 p-3.5">
                <p className="font-mono text-[10.5px] font-semibold uppercase tracking-wider text-brand-700">
                  AI Recommendations
                </p>
                <p className="mt-1 font-mono text-2xl font-extrabold text-brand-950 tabular-nums">
                  3 / 4
                </p>
                <p className="mt-0.5 text-[11px] text-brand-700">AI engines citing your brand</p>
              </div>
            </div>

            {/* Active Tab Body */}
            <div className="p-5 sm:p-6 bg-canvas/50">
              {activeTab === "audit" && (
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                  <div className="lg:col-span-5 rounded-xl border border-brand-200 bg-surface-1 p-5 flex flex-col justify-between gap-4">
                    <div>
                      <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-warning-700">
                        <AlertTriangle size={13} aria-hidden="true" />
                        JS-blindness &amp; indexability check
                      </p>
                      <h3 className="mt-2.5 text-lg font-bold text-brand-950">
                        We read the pages ChatGPT and Claude skip.
                      </h3>
                      <p className="mt-2 text-xs sm:text-sm leading-relaxed text-brand-600">
                        Modern stores hide products behind interactive scripts. Reigel loads your
                        full site, checks whether Google can index each page, and pairs every issue
                        with a clear solution.
                      </p>
                    </div>
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-xs font-semibold">
                        <span className="text-brand-700">Reigel Full Discovery</span>
                        <span className="text-success-600">100% pages found</span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-brand-100 overflow-hidden">
                        <div className="h-full w-full rounded-full bg-success-500" />
                      </div>
                      <div className="flex items-center justify-between text-xs pt-1">
                        <span className="text-brand-500">Basic AI bots</span>
                        <span className="text-warning-600">44% (misses dynamic pages)</span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-brand-100 overflow-hidden">
                        <div className="h-full w-[44%] rounded-full bg-warning-400" />
                      </div>
                    </div>
                  </div>

                  <div className="lg:col-span-7 rounded-xl border border-brand-200 bg-surface-1 p-5">
                    <div className="flex items-center justify-between gap-2 pb-3 border-b border-brand-100">
                      <span className="text-sm font-bold text-brand-950">
                        Issues Found With Ready Solutions
                      </span>
                      <span className="font-mono text-[11px] text-brand-500">
                        Prioritized by impact
                      </span>
                    </div>
                    <div className="mt-3 divide-y divide-brand-100">
                      {[
                        {
                          sev: "HIGH",
                          tone: "bg-error-50 text-error-700 border-error-200",
                          title: "14 product & category pages missing buyer FAQ answers",
                          solution: "1-click FAQ & product details draft ready",
                        },
                        {
                          sev: "QUICK WIN",
                          tone: "bg-warning-50 text-warning-700 border-warning-200",
                          title: "8 high-margin pages buried 4 clicks deep from homepage",
                          solution: "Exact internal links to add today",
                        },
                        {
                          sev: "SPEED",
                          tone: "bg-primary-50 text-primary-700 border-primary-200",
                          title: "Mobile homepage takes 3.4s to load on 4G",
                          solution: "Step-by-step image & speed playbook ready",
                        },
                      ].map((row) => (
                        <div
                          key={row.title}
                          className="flex flex-wrap items-center justify-between gap-3 py-3"
                        >
                          <div className="min-w-0">
                            <p className="text-[13.5px] font-semibold text-brand-950">{row.title}</p>
                            <p className="mt-0.5 text-xs font-medium text-success-600">
                              Solution: {row.solution}
                            </p>
                          </div>
                          <span
                            className={cn(
                              "shrink-0 rounded-md border px-2 py-0.5 font-mono text-[10px] font-bold",
                              row.tone,
                            )}
                          >
                            {row.sev}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {activeTab === "ai" && (
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                  <div className="lg:col-span-5 rounded-xl border border-brand-200 bg-surface-1 p-5 space-y-3">
                    <p className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold uppercase text-primary-600">
                      <Sparkles size={12} aria-hidden="true" />
                      Buyer Prompt
                    </p>
                    <p className="text-base font-bold text-brand-950 leading-snug">
                      &ldquo;Best place to order farm-fresh milk and vegetables before 7 AM?&rdquo;
                    </p>
                    <p className="text-xs leading-relaxed text-brand-600">
                      Reigel checks how all 4 AI assistants answer your buyers and builds the
                      content plan to get your brand recommended.
                    </p>
                  </div>

                  <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {[
                      { engine: "ChatGPT", status: "Recommended #1", ok: true, note: "Brand named first with direct link" },
                      { engine: "Google Gemini", status: "Recommended", ok: true, note: "Cited delivery hours & FAQ" },
                      { engine: "Perplexity", status: "Rival named", ok: false, note: "Content plan queued in Fix Engine" },
                      { engine: "Claude", status: "Not mentioned", ok: false, note: "Local guide ready to publish" },
                    ].map((item) => (
                      <div
                        key={item.engine}
                        className="rounded-xl border border-brand-200 bg-surface-1 p-4 flex flex-col justify-between gap-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-bold text-brand-950">{item.engine}</span>
                          <span
                            className={cn(
                              "rounded-md px-2 py-0.5 text-[11px] font-semibold",
                              item.ok
                                ? "bg-success-50 text-success-700"
                                : "bg-warning-50 text-warning-700",
                            )}
                          >
                            {item.status}
                          </span>
                        </div>
                        <p className="text-xs text-brand-600">{item.note}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {activeTab === "fix" && (
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                  <div className="lg:col-span-7 rounded-xl border border-brand-200 bg-surface-1 p-5 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 text-sm font-bold text-brand-950">
                        <TrendingUp size={15} className="text-primary-600" aria-hidden="true" />
                        Preview Before You Publish
                      </span>
                      <span className="font-mono text-[11px] font-bold text-success-700">
                        Live Verified ✓
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="rounded-xl border border-error-200 bg-error-50/35 p-3.5">
                        <p className="font-mono text-[10px] font-bold uppercase text-error-700">
                          Before
                        </p>
                        <p className="mt-1 text-sm font-bold text-brand-900">Home - Products</p>
                        <p className="mt-1 text-xs text-brand-600">
                          Generic title, no local city signals, skipped by AI answers.
                        </p>
                      </div>
                      <div className="rounded-xl border border-success-400/50 bg-success-50/45 p-3.5">
                        <p className="font-mono text-[10px] font-bold uppercase text-success-700">
                          After Reigel Fix
                        </p>
                        <p className="mt-1 text-sm font-bold text-brand-950">
                          Farm-Fresh A2 Milk &amp; Produce Before 7 AM
                        </p>
                        <p className="mt-1 text-xs text-brand-700">
                          Clear buyer offer, target city signals, and AI-ready FAQ live.
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="lg:col-span-5 rounded-xl border border-brand-800 bg-brand-950 p-5 text-surface-1 flex flex-col justify-between gap-3">
                    <div className="space-y-2">
                      <p className="font-mono text-[11px] font-semibold uppercase text-primary-300">
                        Ship your way
                      </p>
                      <p className="text-sm font-bold text-white">
                        Fix it yourself, send to your dev on WhatsApp, or auto-publish.
                      </p>
                      <p className="text-xs leading-relaxed text-brand-300">
                        Works with WordPress, Shopify, Webflow, and GitHub. Reigel re-checks your
                        live URL to confirm every change.
                      </p>
                    </div>
                    <a
                      href="/login?mode=signup"
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-white px-4 py-2.5 text-xs font-extrabold text-brand-950 transition-colors hover:bg-brand-100"
                    >
                      <Globe size={13} aria-hidden="true" />
                      <span>Run your free audit</span>
                      <ArrowUpRight size={13} aria-hidden="true" />
                    </a>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
