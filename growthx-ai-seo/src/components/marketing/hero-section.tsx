"use client";

import { useState } from "react";
import { Check, Sparkles, ShieldCheck, GitPullRequest, Globe, Search } from "lucide-react";
import { DomainAuditForm } from "@/components/marketing/domain-audit-form";
import { cn } from "@/lib/utils";

type HeroTab = "audit" | "ai" | "fix";

const HERO_TABS: { id: HeroTab; label: string; badge: string }[] = [
  { id: "audit", label: "Website Audit", badge: "7 tabs" },
  { id: "ai", label: "AI Visibility", badge: "4 LLMs" },
  { id: "fix", label: "Fix Engine", badge: "Live diff" },
];

export function HeroSection() {
  const [activeTab, setActiveTab] = useState<HeroTab>("audit");

  return (
    <section className="relative overflow-hidden border-b border-brand-200/80 bg-surface-1 pt-28 pb-20 sm:pt-36 sm:pb-24">
      {/* Subtle editorial grid + soft lavender ambient glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[420px] bg-[radial-gradient(ellipse_65%_50%_at_50%_-10%,rgba(140,112,238,0.12),transparent_70%)]"
      />

      <div className="relative mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        {/* Centered Editorial Copy */}
        <div className="mx-auto max-w-3xl text-center">
          <div className="inline-flex items-center gap-2 rounded-full border border-brand-200 bg-surface-2/80 px-3.5 py-1 text-xs font-medium text-brand-600 shadow-2xs">
            <span className="h-1.5 w-1.5 rounded-full bg-primary-500" aria-hidden="true" />
            <span className="font-mono text-[11px] uppercase tracking-wider text-brand-700">
              Measured SEO · AI Search · Closed-Loop Fixes
            </span>
          </div>

          <h1 className="mt-6 text-4xl font-bold tracking-[-0.035em] text-brand-950 sm:text-5xl lg:text-[56px] lg:leading-[1.06]">
            Rank on Google and AI answers.{" "}
            <span className="text-primary-600">Fix what blocks you.</span>
          </h1>

          <p className="mx-auto mt-5 max-w-2xl text-base leading-relaxed text-brand-500 sm:text-[17px]">
            Reigel crawls your site, connects Search Console and Analytics, checks how ChatGPT,
            Gemini, Claude, and Perplexity describe your brand, and turns every blocker into
            verified fixes.
          </p>

          {/* Inline Live Domain Audit Form */}
          <div className="mx-auto mt-8 max-w-xl">
            <DomainAuditForm
              buttonLabel="Run free audit"
              inputContainerClassName="bg-surface-1 border border-brand-300/90 focus-within:border-primary-500 shadow-sm"
            />
            <div className="mt-3.5 flex flex-wrap items-center justify-center gap-x-5 gap-y-1.5 text-xs text-brand-500">
              <span className="inline-flex items-center gap-1.5">
                <Check size={13} className="text-success-600" aria-hidden="true" />
                No card required
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Check size={13} className="text-success-600" aria-hidden="true" />
                Measured crawl evidence
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Check size={13} className="text-success-600" aria-hidden="true" />
                WordPress, Shopify, Webflow &amp; GitHub
              </span>
            </div>
          </div>
        </div>

        {/* Interactive Product Window */}
        <div className="mt-14 sm:mt-16">
          <div className="overflow-hidden rounded-2xl border border-brand-200 bg-surface-1 shadow-[0_20px_60px_-25px_rgba(17,18,26,0.14)]">
            {/* Window Chrome + Module Switcher */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-brand-200 bg-surface-2/80 px-4 py-3 sm:px-5">
              <div className="flex items-center gap-2.5">
                <div className="flex items-center gap-1.5" aria-hidden="true">
                  <span className="h-2.5 w-2.5 rounded-full bg-brand-300" />
                  <span className="h-2.5 w-2.5 rounded-full bg-brand-300" />
                  <span className="h-2.5 w-2.5 rounded-full bg-brand-300" />
                </div>
                <span className="ml-1 rounded-md border border-brand-200 bg-surface-1 px-2.5 py-0.5 font-mono text-[11px] text-brand-500">
                  app.reigel.in / workspace
                </span>
              </div>

              <div
                role="tablist"
                aria-label="Product preview modules"
                className="inline-flex items-center gap-1 rounded-xl border border-brand-200 bg-surface-1 p-1"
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
                        "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer",
                        active
                          ? "bg-brand-950 text-surface-1 shadow-2xs"
                          : "text-brand-600 hover:text-brand-950",
                      )}
                    >
                      <span>{t.label}</span>
                      <span
                        className={cn(
                          "hidden sm:inline rounded px-1.5 py-0.5 font-mono text-[10px]",
                          active ? "bg-surface-1/15 text-surface-1" : "bg-surface-2 text-brand-500",
                        )}
                      >
                        {t.badge}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Preview Canvas */}
            <div className="p-5 sm:p-7 bg-canvas/50">
              {activeTab === "audit" && (
                <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                  {/* Left KPIs */}
                  <div className="lg:col-span-4 space-y-3">
                    <div className="rounded-xl border border-brand-200 bg-surface-1 p-4">
                      <p className="font-mono text-[11px] uppercase tracking-wider text-brand-500">
                        Health Score
                      </p>
                      <div className="mt-2 flex items-baseline gap-2">
                        <span className="font-mono text-3xl font-bold text-brand-950 tabular-nums">
                          84
                        </span>
                        <span className="text-xs font-semibold text-success-600">/ 100 · +12 after fixes</span>
                      </div>
                      <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-brand-100">
                        <div className="h-full w-[84%] rounded-full bg-success-500" />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div className="rounded-xl border border-brand-200 bg-surface-1 p-3.5">
                        <p className="text-[11px] font-medium text-brand-500">Indexable</p>
                        <p className="mt-1 font-mono text-xl font-bold text-brand-950 tabular-nums">
                          96.4%
                        </p>
                      </div>
                      <div className="rounded-xl border border-brand-200 bg-surface-1 p-3.5">
                        <p className="text-[11px] font-medium text-brand-500">AI Bots</p>
                        <p className="mt-1 font-mono text-xl font-bold text-primary-600 tabular-nums">
                          llms.txt ✓
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Right Findings */}
                  <div className="lg:col-span-8 rounded-xl border border-brand-200 bg-surface-1 p-4 sm:p-5">
                    <div className="flex items-center justify-between gap-2 pb-3 border-b border-brand-100">
                      <div className="flex items-center gap-2">
                        <Search size={15} className="text-primary-600" aria-hidden="true" />
                        <span className="text-sm font-semibold text-brand-950">
                          Prioritized Crawl Findings (Evidence-Backed)
                        </span>
                      </div>
                      <span className="font-mono text-[11px] text-brand-500">
                        Cascade rule active
                      </span>
                    </div>

                    <div className="mt-3 divide-y divide-brand-100">
                      {[
                        {
                          sev: "CRITICAL",
                          tone: "bg-error-50 text-error-700 border-error-200",
                          title: "Missing Product & FAQ JSON-LD on top 14 category pages",
                          meta: "Schema · Confirmed · AI fix available",
                        },
                        {
                          sev: "HIGH",
                          tone: "bg-warning-50 text-warning-700 border-warning-200",
                          title: "8 product pages buried at click-depth 4+ with weak internal links",
                          meta: "AI & Link Equity · Confirmed",
                        },
                        {
                          sev: "MEDIUM",
                          tone: "bg-primary-50 text-primary-700 border-primary-200",
                          title: "LCP 3.4s on mobile hero banner (unoptimized PNG)",
                          meta: "Speed & Vitals · PageSpeed measured",
                        },
                      ].map((row) => (
                        <div
                          key={row.title}
                          className="flex flex-wrap items-center justify-between gap-3 py-3"
                        >
                          <div className="min-w-0">
                            <p className="text-[13.5px] font-semibold text-brand-950">{row.title}</p>
                            <p className="mt-0.5 text-xs text-brand-500">{row.meta}</p>
                          </div>
                          <span
                            className={cn(
                              "shrink-0 rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold",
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
                <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                  <div className="lg:col-span-5 rounded-xl border border-brand-200 bg-surface-1 p-5 space-y-3">
                    <div className="flex items-center gap-2">
                      <Sparkles size={15} className="text-primary-600" aria-hidden="true" />
                      <span className="font-mono text-[11px] uppercase tracking-wider text-brand-500">
                        Tracked Buyer Prompt
                      </span>
                    </div>
                    <p className="text-base font-semibold text-brand-950 leading-snug">
                      &ldquo;Best place to order farm-fresh milk &amp; vegetables before 7 AM?&rdquo;
                    </p>
                    <p className="text-xs text-brand-500">
                      Category: <strong className="text-brand-800">Best-of</strong> · Checked across
                      4 live AI assistants with domain citation parsing.
                    </p>
                  </div>

                  <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {[
                      { engine: "ChatGPT", status: "Recommended", ok: true, note: "Named #1 with homepage citation" },
                      { engine: "Google Gemini", status: "Recommended", ok: true, note: "Cited delivery FAQ & hours" },
                      { engine: "Perplexity", status: "Cited rival instead", ok: false, note: "Gap task staged in Fix Engine" },
                      { engine: "Claude", status: "Mentioned only", ok: false, note: "Needs structured local schema" },
                    ].map((item) => (
                      <div
                        key={item.engine}
                        className="rounded-xl border border-brand-200 bg-surface-1 p-4 flex flex-col justify-between gap-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-bold text-brand-950">{item.engine}</span>
                          <span
                            className={cn(
                              "rounded-full px-2 py-0.5 text-[11px] font-semibold",
                              item.ok
                                ? "bg-success-50 text-success-700"
                                : "bg-warning-50 text-warning-700",
                            )}
                          >
                            {item.status}
                          </span>
                        </div>
                        <p className="text-xs text-brand-500">{item.note}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {activeTab === "fix" && (
                <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
                  <div className="lg:col-span-7 rounded-xl border border-brand-200 bg-surface-1 p-5 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <GitPullRequest size={15} className="text-primary-600" aria-hidden="true" />
                        <span className="text-sm font-semibold text-brand-950">
                          Visual &amp; Code Diff Preview
                        </span>
                      </div>
                      <span className="rounded-full bg-success-50 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-success-700">
                        Verified live ✓
                      </span>
                    </div>
                    <div className="rounded-lg border border-brand-200 bg-surface-2/70 p-3.5 font-mono text-xs space-y-1.5 overflow-x-auto">
                      <p className="text-error-600">- &lt;title&gt;Home - Products&lt;/title&gt;</p>
                      <p className="text-success-600">
                        + &lt;title&gt;Farm-Fresh A2 Milk &amp; Produce Delivery Before 7 AM&lt;/title&gt;
                      </p>
                      <p className="text-success-600">
                        + &lt;script type=&quot;application/ld+json&quot;&gt;{"{\"@type\":\"FAQPage\"...}"}&lt;/script&gt;
                      </p>
                    </div>
                  </div>

                  <div className="lg:col-span-5 rounded-xl border border-brand-200 bg-surface-1 p-5 flex flex-col justify-between gap-3">
                    <div className="space-y-2">
                      <div className="flex items-center gap-2">
                        <ShieldCheck size={15} className="text-success-600" aria-hidden="true" />
                        <span className="text-sm font-semibold text-brand-950">
                          Ship Your Way
                        </span>
                      </div>
                      <p className="text-xs leading-relaxed text-brand-500">
                        Follow plain-English 5-platform DIY guides, send a 1-click WhatsApp brief to
                        your developer, or auto-apply via GitHub PRs and WordPress / Shopify /
                        Webflow on Agency.
                      </p>
                    </div>
                    <div className="flex items-center gap-2 text-xs font-medium text-brand-700 pt-2 border-t border-brand-100">
                      <Globe size={14} className="text-primary-600" aria-hidden="true" />
                      <span>Live URL re-checked after publish</span>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
