"use client";

import { useState } from "react";
import {
  Check,
  Sparkles,
  TrendingUp,
  AlertTriangle,
  ArrowUpRight,
  Globe,
  ShieldCheck,
} from "lucide-react";
import { DomainAuditForm } from "@/components/marketing/domain-audit-form";
import {
  TiltCard,
  AnimatedCounter,
  LiveTickerMarquee,
  FloatingMascot3D,
} from "@/components/marketing/motion-primitives";
import { cn } from "@/lib/utils";

type HeroTab = "audit" | "ai" | "fix";

const HERO_TABS: { id: HeroTab; label: string; pill: string }[] = [
  { id: "audit", label: "Website Audit", pill: "Full site" },
  { id: "ai", label: "AI Visibility", pill: "4 AI engines" },
  { id: "fix", label: "Instant Fixes", pill: "Live proof" },
];

const INTEGRATIONS = [
  { name: "Google Search Console", tone: "bg-kpi-search text-brand-900 border-warning-400/40" },
  { name: "Google Analytics 4", tone: "bg-kpi-traffic text-brand-900 border-primary-300/60" },
  { name: "Google Maps", tone: "bg-kpi-health text-brand-900 border-success-400/50" },
  { name: "ChatGPT", tone: "bg-kpi-ai text-brand-900 border-accent-400/50" },
  { name: "Gemini", tone: "bg-primary-50 text-primary-800 border-primary-200" },
  { name: "Claude", tone: "bg-warning-50 text-warning-800 border-warning-200" },
  { name: "Perplexity", tone: "bg-success-50 text-success-800 border-success-200" },
  { name: "WordPress · Shopify · Webflow · GitHub", tone: "bg-surface-2 text-brand-700 border-brand-200" },
];

export function HeroSection() {
  const [activeTab, setActiveTab] = useState<HeroTab>("audit");

  return (
    <section className="relative overflow-hidden border-b border-brand-200/80 bg-surface-1 pt-24 pb-12 sm:pt-32 sm:pb-16">
      {/* Subtle dot grid + dual ambient glows (lavender + sky) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-60 bg-[radial-gradient(var(--color-brand-200)_1px,transparent_1px)] [background-size:22px_22px]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 h-[440px] w-[780px] rounded-full bg-primary-200/45 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-28 right-0 h-[320px] w-[420px] rounded-full bg-kpi-ai/70 blur-3xl"
      />

      <div className="relative mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        {/* Hero Split: Copy + Floating 3D Reigel Mascot */}
        <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12">
          <div className="lg:col-span-8 text-center lg:text-left">
            <div className="inline-flex items-center gap-2 rounded-full border border-primary-200 bg-primary-50/90 px-4 py-1.5 text-xs font-semibold text-primary-800 shadow-2xs">
              <span className="h-2 w-2 rounded-full bg-primary-600 animate-pulse" aria-hidden="true" />
              <span>Every day you wait, competitors take your Google &amp; AI buyers</span>
            </div>

            <h1 className="mt-5 text-[32px] leading-[1.1] font-extrabold tracking-[-0.035em] text-brand-950 sm:text-5xl lg:text-[54px] lg:leading-[1.06]">
              Your rivals are winning Google &amp; AI answers.{" "}
              <span className="text-primary-600">Take them back.</span>
            </h1>

            <p className="mx-auto lg:mx-0 mt-5 max-w-2xl text-base leading-relaxed text-brand-600 sm:text-[17px]">
              See every page AI assistants miss, uncover why competitors outrank you, and turn every
              website blocker into a verified fix—without hiring an expensive agency.
            </p>

            {/* Inline Live Domain Audit Form */}
            <div className="mx-auto lg:mx-0 mt-8 max-w-xl">
              <DomainAuditForm
                buttonLabel="See what's costing you traffic"
                inputContainerClassName="bg-surface-1 border-2 border-primary-300/80 focus-within:border-primary-600 shadow-md"
              />
              <div className="mt-3.5 flex flex-wrap items-center justify-center lg:justify-start gap-x-5 gap-y-1.5 text-xs font-medium text-brand-600">
                <span className="inline-flex items-center gap-1.5">
                  <Check size={13} className="text-success-600" aria-hidden="true" />
                  No credit card required
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Check size={13} className="text-success-600" aria-hidden="true" />
                  Exact solutions, not just errors
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Check size={13} className="text-success-600" aria-hidden="true" />
                  Live proof after every fix
                </span>
              </div>
            </div>
          </div>

          <div className="lg:col-span-4 flex justify-center">
            <FloatingMascot3D />
          </div>
        </div>

        {/* Colorful Integration Strip */}
        <div className="mt-8 flex flex-wrap items-center justify-center gap-2">
          {INTEGRATIONS.map((item) => (
            <span
              key={item.name}
              className={cn(
                "rounded-full border px-3 py-1 text-[11.5px] font-semibold",
                item.tone,
              )}
            >
              {item.name}
            </span>
          ))}
        </div>

        {/* Colorful Interactive Product Window with 3D Tilt + AI Scanner Beam */}
        <div className="mt-10 sm:mt-12">
          <TiltCard maxTilt={2.5}>
          <div className="relative overflow-hidden rounded-2xl border border-brand-200 bg-surface-1 shadow-xl">
            {/* Window Top Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-brand-200 bg-surface-2 px-4 py-3 sm:px-5">
              <div className="flex items-center gap-2.5">
                <div className="flex items-center gap-1.5" aria-hidden="true">
                  <span className="h-2.5 w-2.5 rounded-full bg-error-400" />
                  <span className="h-2.5 w-2.5 rounded-full bg-warning-400" />
                  <span className="h-2.5 w-2.5 rounded-full bg-success-400" />
                </div>
                <span className="ml-1 rounded-md border border-brand-200 bg-surface-1 px-2.5 py-0.5 font-mono text-[11px] font-medium text-brand-600">
                  Reigel Growth Workspace · Live Preview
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
                        "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer",
                        active
                          ? "bg-primary-600 text-white shadow-2xs"
                          : "text-brand-600 hover:bg-surface-2 hover:text-brand-950",
                      )}
                    >
                      <span>{t.label}</span>
                      <span
                        className={cn(
                          "hidden sm:inline rounded px-1.5 py-0.5 font-mono text-[10px]",
                          active ? "bg-white/20 text-white" : "bg-surface-2 text-brand-500",
                        )}
                      >
                        {t.pill}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Colorful 4-KPI Identity Strip */}
            <div className="grid grid-cols-2 gap-3 border-b border-brand-200/80 bg-surface-1 p-4 sm:p-5 lg:grid-cols-4">
              <div className="rounded-xl border border-success-400/40 bg-kpi-health p-3.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-brand-700">
                  Site Health
                </p>
                <p className="mt-1 font-mono text-2xl font-extrabold text-brand-950 tabular-nums">
                  <AnimatedCounter target={84} />
                  <span className="text-sm font-semibold text-brand-600">/100</span>
                </p>
                <p className="mt-0.5 text-[11px] font-medium text-brand-700">
                  Every dynamic page scanned
                </p>
              </div>
              <div className="rounded-xl border border-warning-400/40 bg-kpi-search p-3.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-brand-700">
                  Page-2 Quick Wins
                </p>
                <p className="mt-1 font-mono text-2xl font-extrabold text-brand-950 tabular-nums">
                  <AnimatedCounter target={18} />
                </p>
                <p className="mt-0.5 text-[11px] font-medium text-brand-700">
                  Keywords ready for Page 1
                </p>
              </div>
              <div className="rounded-xl border border-primary-300/60 bg-kpi-traffic p-3.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-brand-700">
                  Target Area Traffic
                </p>
                <p className="mt-1 font-mono text-2xl font-extrabold text-brand-950 tabular-nums">
                  <AnimatedCounter target={42} prefix="+" suffix="%" />
                </p>
                <p className="mt-0.5 text-[11px] font-medium text-brand-700">
                  Local buyer visits tracked
                </p>
              </div>
              <div className="rounded-xl border border-accent-400/50 bg-kpi-ai p-3.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-brand-700">
                  AI Recommendations
                </p>
                <p className="mt-1 font-mono text-2xl font-extrabold text-brand-950 tabular-nums">
                  3 / 4
                </p>
                <p className="mt-0.5 text-[11px] font-medium text-brand-700">
                  AI engines naming your brand
                </p>
              </div>
            </div>

            {/* Active Tab Details */}
            <div className="p-5 sm:p-6 bg-canvas/60">
              {activeTab === "audit" && (
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                  <div className="lg:col-span-5 rounded-xl border border-brand-200 bg-surface-1 p-5 flex flex-col justify-between gap-4">
                    <div>
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-warning-50 px-2.5 py-1 text-[11px] font-semibold text-warning-700">
                        <AlertTriangle size={12} aria-hidden="true" />
                        Why basic crawlers miss your pages
                      </span>
                      <h3 className="mt-3 text-lg font-bold text-brand-950">
                        We see the pages ChatGPT &amp; Claude can&apos;t read.
                      </h3>
                      <p className="mt-2 text-xs sm:text-sm leading-relaxed text-brand-600">
                        Modern stores hide products and menus behind interactive scripts. Reigel
                        loads your full website like a real customer, understands your business, and
                        pairs every issue with a ready-made fix.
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
                      <div className="flex items-center justify-between text-xs font-medium pt-1">
                        <span className="text-brand-500">Basic AI bots</span>
                        <span className="text-warning-600">Misses dynamic pages</span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-brand-100 overflow-hidden">
                        <div className="h-full w-[44%] rounded-full bg-warning-400" />
                      </div>
                    </div>
                  </div>

                  <div className="lg:col-span-7 rounded-xl border border-brand-200 bg-surface-1 p-5">
                    <div className="flex items-center justify-between gap-2 pb-3 border-b border-brand-100">
                      <span className="text-sm font-bold text-brand-950">
                        Issues Found — With Ready-to-Use Solutions
                      </span>
                      <span className="rounded-full bg-primary-50 px-2.5 py-0.5 text-[11px] font-semibold text-primary-700">
                        Plain-English guides
                      </span>
                    </div>
                    <div className="mt-3 divide-y divide-brand-100">
                      {[
                        {
                          sev: "HIGH IMPACT",
                          tone: "bg-error-50 text-error-700 border-error-200",
                          title: "14 product & category pages missing buyer FAQ answers",
                          solution: "Solution ready: 1-click FAQ & product details generator",
                        },
                        {
                          sev: "QUICK WIN",
                          tone: "bg-warning-50 text-warning-700 border-warning-200",
                          title: "8 high-margin pages buried 4 clicks deep from homepage",
                          solution: "Solution ready: Exact internal links to add today",
                        },
                        {
                          sev: "SPEED FIX",
                          tone: "bg-primary-50 text-primary-700 border-primary-200",
                          title: "Mobile homepage takes 3.4s to load on 4G",
                          solution: "Solution ready: Step-by-step image & speed playbook",
                        },
                      ].map((row) => (
                        <div
                          key={row.title}
                          className="flex flex-wrap items-center justify-between gap-3 py-3"
                        >
                          <div className="min-w-0">
                            <p className="text-[13.5px] font-semibold text-brand-950">{row.title}</p>
                            <p className="mt-0.5 text-xs font-medium text-success-600">
                              ✓ {row.solution}
                            </p>
                          </div>
                          <span
                            className={cn(
                              "shrink-0 rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-bold",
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
                  <div className="lg:col-span-5 rounded-xl border border-primary-200 bg-primary-50/50 p-5 space-y-3">
                    <div className="inline-flex items-center gap-1.5 rounded-full bg-surface-1 px-2.5 py-1 text-[11px] font-semibold text-primary-700 border border-primary-200">
                      <Sparkles size={12} aria-hidden="true" />
                      Real Buyer Question
                    </div>
                    <p className="text-base font-bold text-brand-950 leading-snug">
                      &ldquo;What&apos;s the best place to order farm-fresh milk &amp; vegetables in
                      my city before 7 AM?&rdquo;
                    </p>
                    <p className="text-xs leading-relaxed text-brand-600">
                      If AI assistants recommend your competitor instead of you, you lose the sale
                      before the buyer even opens Google. Reigel builds the exact content plan to
                      get your brand cited.
                    </p>
                  </div>

                  <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {[
                      { engine: "ChatGPT", status: "Recommended #1", ok: true, note: "Your store named first with direct link" },
                      { engine: "Google Gemini", status: "Recommended", ok: true, note: "Cited your delivery hours & FAQ" },
                      { engine: "Perplexity", status: "Rival named instead", ok: false, note: "Content plan ready to win this answer" },
                      { engine: "Claude", status: "Not mentioned yet", ok: false, note: "1-click local guide queued in Fix Engine" },
                    ].map((item) => (
                      <div
                        key={item.engine}
                        className="rounded-xl border border-brand-200 bg-surface-1 p-4 flex flex-col justify-between gap-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-bold text-brand-950">{item.engine}</span>
                          <span
                            className={cn(
                              "rounded-full px-2.5 py-0.5 text-[11px] font-semibold",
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
                      <span className="rounded-full bg-success-50 px-2.5 py-0.5 text-[11px] font-bold text-success-700">
                        Live Verified ✓
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="rounded-xl border border-error-200 bg-error-50/40 p-3.5">
                        <p className="font-mono text-[10px] font-bold uppercase text-error-700">
                          Before
                        </p>
                        <p className="mt-1 text-sm font-bold text-brand-900">Home - Products</p>
                        <p className="mt-1 text-xs text-brand-600">
                          Vague title, no local city signals, invisible to AI answers.
                        </p>
                      </div>
                      <div className="rounded-xl border border-success-400/50 bg-success-50/50 p-3.5">
                        <p className="font-mono text-[10px] font-bold uppercase text-success-700">
                          After Reigel Fix
                        </p>
                        <p className="mt-1 text-sm font-bold text-brand-950">
                          Farm-Fresh A2 Milk &amp; Produce Delivered Before 7 AM
                        </p>
                        <p className="mt-1 text-xs text-brand-700">
                          Clear buyer offer, local service area, and AI-ready FAQ block live.
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="lg:col-span-5 rounded-xl border border-brand-200 bg-brand-950 p-5 text-surface-1 flex flex-col justify-between gap-3">
                    <div className="space-y-2">
                      <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary-300">
                        <ShieldCheck size={14} aria-hidden="true" />
                        Zero guesswork execution
                      </div>
                      <p className="text-sm font-bold">
                        Fix it yourself, send to your dev on WhatsApp, or auto-publish.
                      </p>
                      <p className="text-xs leading-relaxed text-brand-300">
                        Works with WordPress, Shopify, Webflow, and GitHub—then automatically
                        re-checks your live website to prove the fix worked.
                      </p>
                    </div>
                    <a
                      href="/login?mode=signup"
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-white px-4 py-2.5 text-xs font-extrabold text-brand-950 shadow-sm transition-colors hover:bg-primary-100"
                    >
                      <Globe size={13} aria-hidden="true" />
                      <span>Run your free audit now</span>
                      <ArrowUpRight size={13} aria-hidden="true" />
                    </a>
                  </div>
                </div>
              )}
            </div>
          </div>
          </TiltCard>
        </div>
      </div>

      {/* Infinite Live AI & SEO Wins Ticker */}
      <div className="relative mt-10 sm:mt-12">
        <LiveTickerMarquee />
      </div>
    </section>
  );
}
