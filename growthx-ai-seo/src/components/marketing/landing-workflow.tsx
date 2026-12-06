"use client";

import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Search, Compass, Sparkles, Swords, Rocket, CheckCircle2, ArrowRight } from "lucide-react";
import { cn } from "@/lib/utils";

const STEPS = [
  {
    num: "01",
    title: "See Every Page AI Misses",
    short: "Full-site discovery + exact solutions",
    desc: "We read your entire website—including dynamic pages ChatGPT and Claude skip—understand your business, and pair every blocker with a plain-English solution.",
    badgeTone: "bg-kpi-health text-brand-950 border-success-400/50",
    icon: Search,
  },
  {
    num: "02",
    title: "Find Where Buyers Come From",
    short: "Target-city traffic & Page-2 quick wins",
    desc: "Connect Google Search Console & Analytics to see which cities, searches, and pages bring real customers—and where you're leaving Page-1 clicks on the table.",
    badgeTone: "bg-kpi-search text-brand-950 border-warning-400/50",
    icon: Compass,
  },
  {
    num: "03",
    title: "Get Recommended by AI",
    short: "ChatGPT, Gemini, Claude & Perplexity",
    desc: "See how AI assistants describe your brand today, spot where rivals get named instead of you, and get the exact content plan to win AI recommendations.",
    badgeTone: "bg-kpi-ai text-brand-950 border-accent-400/60",
    icon: Sparkles,
  },
  {
    num: "04",
    title: "Reverse-Engineer Competitors",
    short: "Why rivals rank #1 & how to beat them",
    desc: "Analyze up to 5 competitors per website. Uncover what they have on their site that you don't, and launch a step-by-step plan to outrank them.",
    badgeTone: "bg-kpi-traffic text-brand-950 border-primary-300",
    icon: Swords,
  },
  {
    num: "05",
    title: "Fix, Verify & Prove Growth",
    short: "Ship in minutes & share live proof",
    desc: "Apply fixes via 5-platform guides, 1-click WhatsApp developer handoff, or auto-publish—then verify live and share branded monthly portals.",
    badgeTone: "bg-primary-600 text-white border-primary-600",
    icon: Rocket,
  },
];

export function LandingWorkflow() {
  const [activeIdx, setActiveIdx] = useState(0);
  const current = STEPS[activeIdx];

  return (
    <section
      id="how-it-works"
      className="border-b border-brand-200/80 bg-canvas py-14 sm:py-20"
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <div className="max-w-2xl">
          <span className="inline-flex items-center rounded-full border border-primary-200 bg-primary-50 px-3 py-1 font-mono text-[11px] font-semibold uppercase tracking-wider text-primary-700">
            How Reigel Works
          </span>
          <h2 className="mt-3 text-2xl font-extrabold tracking-[-0.03em] text-brand-950 sm:text-3xl lg:text-[36px] leading-tight">
            From invisible to #1 on Google and AI—in five clear steps.
          </h2>
        </div>

        {/* Interactive 2-Column Stepper */}
        <div className="mt-10 grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
          {/* Left: Clickable Steps */}
          <div className="lg:col-span-5 space-y-2.5" role="tablist" aria-label="Workflow steps">
            {STEPS.map((step, idx) => {
              const Icon = step.icon;
              const isActive = idx === activeIdx;
              return (
                <button
                  key={step.num}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setActiveIdx(idx)}
                  className={cn(
                    "w-full text-left rounded-2xl border p-4 transition-all cursor-pointer flex items-center gap-3.5",
                    isActive
                      ? "border-primary-500 bg-surface-1 shadow-md"
                      : "border-brand-200/80 bg-surface-1/60 hover:bg-surface-1 hover:border-brand-300",
                  )}
                >
                  <span
                    className={cn(
                      "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border font-mono text-xs font-extrabold",
                      step.badgeTone,
                    )}
                  >
                    {step.num}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold text-brand-950">{step.title}</p>
                    <p className="text-xs text-brand-500 truncate mt-0.5">{step.short}</p>
                  </div>
                  <Icon
                    size={16}
                    className={cn(
                      "shrink-0 transition-colors",
                      isActive ? "text-primary-600" : "text-brand-400",
                    )}
                    aria-hidden="true"
                  />
                </button>
              );
            })}
          </div>

          {/* Right: Animated Live Visual Stage */}
          <div className="lg:col-span-7 rounded-2xl border border-brand-200 bg-surface-1 p-5 sm:p-7 shadow-sm min-h-[320px] flex flex-col justify-between">
            <AnimatePresence mode="wait">
              <motion.div
                key={current.num}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.22 }}
                className="space-y-6"
              >
                <div>
                  <span
                    className={cn(
                      "inline-flex items-center rounded-full border px-3 py-1 font-mono text-[11px] font-bold",
                      current.badgeTone,
                    )}
                  >
                    Step {current.num} of 05
                  </span>
                  <h3 className="mt-3 text-2xl font-extrabold tracking-tight text-brand-950">
                    {current.title}
                  </h3>
                  <p className="mt-2 text-sm sm:text-[15px] leading-relaxed text-brand-600">
                    {current.desc}
                  </p>
                </div>

                {/* Step-specific visual mockup */}
                {activeIdx === 0 && (
                  <div className="rounded-xl border border-brand-200 bg-canvas/70 p-4 space-y-3">
                    <div className="flex items-center justify-between text-xs font-bold">
                      <span className="text-brand-900">Reigel Full Website Discovery</span>
                      <span className="text-success-600">100% Pages Read</span>
                    </div>
                    <div className="h-2.5 w-full rounded-full bg-brand-200 overflow-hidden">
                      <div className="h-full w-full rounded-full bg-success-500" />
                    </div>
                    <div className="flex items-center justify-between text-xs font-medium pt-1">
                      <span className="text-brand-500">Basic Crawlers &amp; AI Bots</span>
                      <span className="text-warning-600">44% (Misses dynamic pages)</span>
                    </div>
                    <div className="h-2.5 w-full rounded-full bg-brand-200 overflow-hidden">
                      <div className="h-full w-[44%] rounded-full bg-warning-400" />
                    </div>
                  </div>
                )}

                {activeIdx === 1 && (
                  <div className="rounded-xl border border-brand-200 bg-canvas/70 p-4 space-y-2.5">
                    <p className="font-mono text-[11px] font-bold uppercase text-brand-500">
                      Target City &amp; Page-2 Opportunities
                    </p>
                    {[
                      { q: "fresh vegetables delivery near me", pos: "#12 → #3", gain: "+420 clicks/mo" },
                      { q: "farm fresh A2 milk subscription", pos: "#15 → #4", gain: "+290 clicks/mo" },
                    ].map((row) => (
                      <div
                        key={row.q}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-brand-200 bg-surface-1 px-3.5 py-2.5 text-xs"
                      >
                        <span className="font-semibold text-brand-950">{row.q}</span>
                        <div className="flex items-center gap-2">
                          <span className="rounded-full bg-kpi-search px-2 py-0.5 font-mono font-bold text-brand-950">
                            {row.pos}
                          </span>
                          <span className="font-bold text-success-600">{row.gain}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {activeIdx === 2 && (
                  <div className="rounded-xl border border-accent-400/50 bg-kpi-ai/40 p-4 space-y-3">
                    <p className="text-xs font-semibold text-brand-600">
                      Buyer asks ChatGPT: &ldquo;Best farm-fresh grocery delivery before 7 AM?&rdquo;
                    </p>
                    <div className="rounded-xl border border-brand-200 bg-surface-1 p-3.5 text-xs leading-relaxed text-brand-800 shadow-2xs">
                      <span className="font-bold text-primary-700">1. Your Brand</span> — Known for
                      chilled glass-bottle A2 milk and morning produce delivery before 7 AM.
                      <span className="ml-2 inline-flex items-center rounded-full bg-kpi-health px-2 py-0.5 font-mono text-[10px] font-bold text-brand-950">
                        Recommended #1 ✓
                      </span>
                    </div>
                  </div>
                )}

                {activeIdx === 3 && (
                  <div className="rounded-xl border border-brand-200 bg-canvas/70 p-4 space-y-3">
                    <p className="font-mono text-[11px] font-bold uppercase text-brand-500">
                      You vs. Top Competitor Gap
                    </p>
                    {[
                      { label: "Local FAQ & Product Guides", you: "42%", rival: "88%" },
                      { label: "AI Citation Readiness", you: "84%", rival: "51%" },
                    ].map((bar) => (
                      <div key={bar.label} className="space-y-1">
                        <div className="flex justify-between text-xs font-semibold text-brand-800">
                          <span>{bar.label}</span>
                          <span className="font-mono text-primary-700">You {bar.you} · Rival {bar.rival}</span>
                        </div>
                        <div className="h-2 w-full rounded-full bg-brand-200 overflow-hidden">
                          <div className="h-full w-[72%] rounded-full bg-primary-500" />
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {activeIdx === 4 && (
                  <div className="rounded-xl border border-success-400/50 bg-kpi-health/40 p-4 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <CheckCircle2 size={20} className="text-success-600 shrink-0" aria-hidden="true" />
                      <div>
                        <p className="text-sm font-bold text-brand-950">Fix Verified Live on Production</p>
                        <p className="text-xs text-brand-700">
                          Auto-logged in your shareable Monthly Report portal.
                        </p>
                      </div>
                    </div>
                    <span className="rounded-full bg-surface-1 border border-success-400/50 px-3 py-1 font-mono text-xs font-bold text-success-700">
                      Proof Locked ✓
                    </span>
                  </div>
                )}
              </motion.div>
            </AnimatePresence>

            <div className="mt-6 pt-4 border-t border-brand-100 flex items-center justify-between">
              <a
                href="/login?mode=signup"
                className="inline-flex items-center gap-1.5 text-xs font-bold text-primary-700 hover:underline"
              >
                <span>Start Step 01 on your website free</span>
                <ArrowRight size={13} aria-hidden="true" />
              </a>
              <span className="font-mono text-[11px] text-brand-400">
                Click any step to preview
              </span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
