"use client";

import { useEffect, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  CheckCircle2,
  ArrowUpRight,
  Eye,
  ShieldAlert,
  TrendingUp,
  Sparkles,
  Swords,
  MapPin,
  Zap,
  Bot,
} from "lucide-react";
import { Reveal } from "@/components/marketing/motion-primitives";
import { cn } from "@/lib/utils";

const AI_ANSWERS = [
  {
    engine: "ChatGPT",
    badge: "Recommended #1",
    badgeTone: "bg-kpi-health text-brand-950",
    quote:
      "For daily farm-fresh milk and produce delivered before 7 AM, Your Brand stands out for glass-bottle quality and reliable local delivery.",
    score: "Cited directly · Link included",
  },
  {
    engine: "Google Gemini",
    badge: "Top Pick",
    badgeTone: "bg-kpi-ai text-brand-950",
    quote:
      "Customers in your delivery area frequently choose Your Brand for morning subscriptions, verified freshness, and clear delivery hours.",
    score: "FAQ & local hours cited",
  },
  {
    engine: "Perplexity",
    badge: "Gap Found → Plan Ready",
    badgeTone: "bg-kpi-search text-brand-950",
    quote:
      "Currently citing 2 competitors instead of you. Reigel generated a 1-click FAQ & comparison guide to win this answer.",
    score: "1-click Fix Engine task queued",
  },
];

export function LandingCapabilities() {
  const [aiIdx, setAiIdx] = useState(0);

  useEffect(() => {
    const id = setInterval(() => {
      setAiIdx((prev) => (prev + 1) % AI_ANSWERS.length);
    }, 3600);
    return () => clearInterval(id);
  }, []);

  const activeAi = AI_ANSWERS[aiIdx];

  return (
    <div id="capabilities" className="divide-y divide-brand-200/80">
      {/* =================================================================
          SECTION 1: WEBSITE AUDIT + INDEXABILITY + AI READABILITY
      ================================================================= */}
      <section className="bg-surface-1 py-14 sm:py-20">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 items-center gap-8 lg:gap-12 lg:grid-cols-12">
            {/* Left Copy */}
            <Reveal className="lg:col-span-6 space-y-5">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-kpi-health px-3.5 py-1 font-mono text-[11px] font-bold uppercase tracking-wider text-brand-950">
                <Eye size={13} aria-hidden="true" />
                01 · Deep Website Audit &amp; AI Readability
              </span>
              <h2 className="text-2xl font-extrabold tracking-[-0.03em] text-brand-950 sm:text-3xl lg:text-[36px] leading-tight">
                We see the pages ChatGPT &amp; Claude miss—and check if Google can index you.
              </h2>
              <p className="text-base leading-relaxed text-brand-600">
                Many modern websites look great to humans, but appear blank to AI assistants
                (JS-blindness) or silently block Google from indexing key pages. Reigel reads your
                full website, checks every page&apos;s indexability, and pairs every issue with a
                clear solution.
              </p>
              <ul className="space-y-3 pt-1">
                {[
                  "AI Readability & JS-Blindness check: see if ChatGPT, Claude & Perplexity can actually read your pages",
                  "Google Indexability audit: catch hidden noindex rules, broken links, and duplicate pages",
                  "Exact plain-English solutions for every issue—never just a scary error spreadsheet",
                ].map((item) => (
                  <li key={item} className="flex items-start gap-2.5 text-sm font-medium text-brand-800">
                    <CheckCircle2 size={17} className="mt-0.5 shrink-0 text-success-600" aria-hidden="true" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </Reveal>

            {/* Right Animated Visual */}
            <Reveal delay={0.1} className="lg:col-span-6">
              <div className="rounded-3xl border border-brand-200 bg-canvas/70 p-6 sm:p-7 shadow-md space-y-5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-brand-950">
                    Website Readability &amp; Indexability Scan
                  </span>
                  <span className="rounded-full bg-kpi-health px-2.5 py-0.5 font-mono text-[11px] font-bold text-brand-950">
                    Live Check
                  </span>
                </div>

                {/* Animated Progress Bars */}
                <div className="space-y-4 rounded-2xl border border-brand-200 bg-surface-1 p-5">
                  <div>
                    <div className="flex justify-between text-xs font-bold mb-1.5">
                      <span className="text-brand-900">Reigel Full Website Discovery</span>
                      <span className="font-mono text-success-600">100% pages read</span>
                    </div>
                    <div className="h-3 w-full rounded-full bg-brand-100 overflow-hidden">
                      <motion.div
                        initial={{ width: "0%" }}
                        whileInView={{ width: "100%" }}
                        viewport={{ once: true, amount: 0.4 }}
                        transition={{ duration: 1, ease: "easeOut" }}
                        className="h-full rounded-full bg-success-500"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex justify-between text-xs font-semibold mb-1.5">
                      <span className="text-brand-600">Google Indexable Pages</span>
                      <span className="font-mono text-primary-700">96% ready for Google</span>
                    </div>
                    <div className="h-3 w-full rounded-full bg-brand-100 overflow-hidden">
                      <motion.div
                        initial={{ width: "0%" }}
                        whileInView={{ width: "96%" }}
                        viewport={{ once: true, amount: 0.4 }}
                        transition={{ duration: 1, delay: 0.15, ease: "easeOut" }}
                        className="h-full rounded-full bg-primary-500"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex justify-between text-xs font-semibold mb-1.5">
                      <span className="text-brand-600">AI Bot Visibility (Without Reigel Fix)</span>
                      <span className="font-mono text-warning-600">44% (JS-Blindness detected)</span>
                    </div>
                    <div className="h-3 w-full rounded-full bg-brand-100 overflow-hidden">
                      <motion.div
                        initial={{ width: "0%" }}
                        whileInView={{ width: "44%" }}
                        viewport={{ once: true, amount: 0.4 }}
                        transition={{ duration: 1, delay: 0.3, ease: "easeOut" }}
                        className="h-full rounded-full bg-warning-400"
                      />
                    </div>
                  </div>
                </div>

                {/* Bottom Status Chips */}
                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-xl border border-brand-200 bg-surface-1 p-3.5">
                    <p className="text-[11px] font-semibold text-brand-500">AI Bot Access</p>
                    <p className="mt-1 text-xs font-bold text-brand-950">
                      GPTBot · Claude · Perplexity ✓
                    </p>
                  </div>
                  <div className="rounded-xl border border-brand-200 bg-surface-1 p-3.5">
                    <p className="text-[11px] font-semibold text-brand-500">Solution Ready</p>
                    <p className="mt-1 text-xs font-bold text-success-600">
                      Step-by-step fix + live verify
                    </p>
                  </div>
                </div>
              </div>
            </Reveal>
          </div>
        </div>
      </section>

      {/* =================================================================
          SECTION 2: TRAFFIC, TARGET CITIES & BOT DETECTION (REVERSED)
      ================================================================= */}
      <section className="bg-canvas py-14 sm:py-20">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 items-center gap-8 lg:gap-12 lg:grid-cols-12">
            {/* Left Animated Chart */}
            <Reveal delay={0.1} className="order-2 lg:order-1 lg:col-span-6">
              <div className="rounded-3xl border border-brand-200 bg-surface-1 p-6 sm:p-7 shadow-md space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-bold text-brand-950">Real Human Visits vs. Bot Noise</p>
                    <p className="text-xs text-brand-500">Google Search Console + Analytics 4</p>
                  </div>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-kpi-search px-3 py-1 font-mono text-[11px] font-bold text-brand-950">
                    <Bot size={12} aria-hidden="true" />
                    Bot traffic filtered
                  </span>
                </div>

                {/* Animated SVG Growth Area Chart */}
                <div className="rounded-2xl border border-brand-200 bg-canvas/60 p-4">
                  <div className="flex items-center justify-between text-xs mb-3">
                    <span className="font-semibold text-brand-700">Target-City Buyer Clicks</span>
                    <span className="font-mono font-bold text-success-600">+42% growth</span>
                  </div>
                  <svg viewBox="0 0 360 110" className="w-full h-28 overflow-visible" aria-hidden="true">
                    <defs>
                      <linearGradient id="reigelTrafficGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="var(--color-primary-500)" stopOpacity="0.28" />
                        <stop offset="100%" stopColor="var(--color-primary-500)" stopOpacity="0" />
                      </linearGradient>
                    </defs>
                    <path
                      d="M0 95 C45 90, 75 78, 120 68 C165 58, 210 60, 260 32 C295 14, 330 10, 360 6 L360 110 L0 110 Z"
                      fill="url(#reigelTrafficGrad)"
                    />
                    <motion.path
                      d="M0 95 C45 90, 75 78, 120 68 C165 58, 210 60, 260 32 C295 14, 330 10, 360 6"
                      fill="none"
                      stroke="var(--color-primary-600)"
                      strokeWidth="3"
                      strokeLinecap="round"
                      initial={{ pathLength: 0 }}
                      whileInView={{ pathLength: 1 }}
                      viewport={{ once: true, amount: 0.4 }}
                      transition={{ duration: 1.2, ease: "easeOut" }}
                    />
                    <circle cx="360" cy="6" r="5" fill="var(--color-primary-600)" />
                  </svg>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-xl border border-warning-400/40 bg-kpi-search/50 p-3.5">
                    <p className="text-[11px] font-semibold text-brand-700">Page-2 Quick Wins</p>
                    <p className="mt-1 font-mono text-lg font-extrabold text-brand-950">
                      18 keywords
                    </p>
                  </div>
                  <div className="rounded-xl border border-success-400/40 bg-kpi-health/50 p-3.5">
                    <p className="text-[11px] font-semibold text-brand-700">Human Visitors</p>
                    <p className="mt-1 font-mono text-lg font-extrabold text-brand-950">
                      Verified clean
                    </p>
                  </div>
                </div>
              </div>
            </Reveal>

            {/* Right Copy */}
            <Reveal className="order-1 lg:order-2 lg:col-span-6 space-y-5">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-kpi-search px-3.5 py-1 font-mono text-[11px] font-bold uppercase tracking-wider text-brand-950">
                <TrendingUp size={13} aria-hidden="true" />
                02 · Traffic, Target Cities &amp; Bot Detection
              </span>
              <h2 className="text-2xl font-extrabold tracking-[-0.03em] text-brand-950 sm:text-3xl lg:text-[36px] leading-tight">
                Know where real human buyers come from—and grow in your target cities.
              </h2>
              <p className="text-base leading-relaxed text-brand-600">
                Fake bot spikes distort analytics and waste your time. Reigel separates real human
                visitors from bot noise, connects your Search Console &amp; Analytics 4, and shows
                exact Page-2 keywords ready to jump to Page 1 in the cities you serve.
              </p>
              <ul className="space-y-3 pt-1">
                {[
                  "Built-in Bot Detection: filter out non-human traffic so your growth numbers stay honest",
                  "Target-City Growth: see which cities bring buyers and where you're missing local demand",
                  "Page-2 Striking Distance: push positions 11–20 onto Page 1 for fast click gains",
                ].map((item) => (
                  <li key={item} className="flex items-start gap-2.5 text-sm font-medium text-brand-800">
                    <CheckCircle2 size={17} className="mt-0.5 shrink-0 text-success-600" aria-hidden="true" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </Reveal>
          </div>
        </div>
      </section>

      {/* =================================================================
          SECTION 3: AI VISIBILITY (LIVE CYCLING AI CHAT)
      ================================================================= */}
      <section className="bg-surface-1 py-14 sm:py-20">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 items-center gap-8 lg:gap-12 lg:grid-cols-12">
            {/* Left Copy */}
            <Reveal className="lg:col-span-6 space-y-5">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-kpi-ai px-3.5 py-1 font-mono text-[11px] font-bold uppercase tracking-wider text-brand-950">
                <Sparkles size={13} aria-hidden="true" />
                03 · AI Search Visibility
              </span>
              <h2 className="text-2xl font-extrabold tracking-[-0.03em] text-brand-950 sm:text-3xl lg:text-[36px] leading-tight">
                When buyers ask ChatGPT, Gemini, Claude &amp; Perplexity—are they naming you?
              </h2>
              <p className="text-base leading-relaxed text-brand-600">
                Buyers don&apos;t just search Google anymore—they ask AI assistants who to trust.
                Reigel tests real buyer questions across all 4 AI engines, shows who gets
                recommended, and builds the exact content plan to put your brand first.
              </p>
              <ul className="space-y-3 pt-1">
                {[
                  "Track Branded, Best-of, and Competitor buyer prompts automatically",
                  "See which competitor websites AI assistants are citing instead of yours",
                  "Turn every missed AI answer into a ready-to-publish FAQ or guide in 1 click",
                ].map((item) => (
                  <li key={item} className="flex items-start gap-2.5 text-sm font-medium text-brand-800">
                    <CheckCircle2 size={17} className="mt-0.5 shrink-0 text-success-600" aria-hidden="true" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </Reveal>

            {/* Right Live Cycling AI Answer Card */}
            <Reveal delay={0.1} className="lg:col-span-6">
              <div className="rounded-3xl border border-accent-400/50 bg-kpi-ai/30 p-6 sm:p-7 shadow-md space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-brand-700">
                    Live AI Recommendation Monitor
                  </span>
                  <div className="flex items-center gap-1.5">
                    {AI_ANSWERS.map((a, idx) => (
                      <button
                        key={a.engine}
                        type="button"
                        onClick={() => setAiIdx(idx)}
                        className={cn(
                          "rounded-full px-2.5 py-1 text-[11px] font-bold transition-colors cursor-pointer",
                          idx === aiIdx
                            ? "bg-brand-950 text-surface-1"
                            : "bg-surface-1 text-brand-600 hover:text-brand-950",
                        )}
                      >
                        {a.engine}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="rounded-2xl border border-brand-200 bg-surface-1 p-5 min-h-[175px] flex flex-col justify-between">
                  <AnimatePresence mode="wait">
                    <motion.div
                      key={activeAi.engine}
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -8 }}
                      transition={{ duration: 0.25 }}
                      className="space-y-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-extrabold text-brand-950">
                          {activeAi.engine} Answer
                        </span>
                        <span
                          className={cn(
                            "rounded-full px-2.5 py-0.5 font-mono text-[11px] font-bold",
                            activeAi.badgeTone,
                          )}
                        >
                          {activeAi.badge}
                        </span>
                      </div>
                      <p className="text-sm leading-relaxed text-brand-700">
                        &ldquo;{activeAi.quote}&rdquo;
                      </p>
                      <p className="font-mono text-[11px] font-semibold text-primary-700 pt-2 border-t border-brand-100">
                        {activeAi.score}
                      </p>
                    </motion.div>
                  </AnimatePresence>
                </div>
              </div>
            </Reveal>
          </div>
        </div>
      </section>

      {/* =================================================================
          SECTION 4: COMPETITOR INTELLIGENCE (REVERSED)
      ================================================================= */}
      <section className="bg-canvas py-14 sm:py-20">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 items-center gap-8 lg:gap-12 lg:grid-cols-12">
            {/* Left Battleground Chart */}
            <Reveal delay={0.1} className="order-2 lg:order-1 lg:col-span-6">
              <div className="rounded-3xl border border-primary-200 bg-surface-1 p-6 sm:p-7 shadow-md space-y-5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-brand-950">
                    Competitor Battleground &amp; Gap Radar
                  </span>
                  <span className="rounded-full bg-kpi-traffic px-2.5 py-0.5 font-mono text-[11px] font-bold text-primary-900">
                    Up to 5 Rivals
                  </span>
                </div>

                <div className="space-y-4">
                  {[
                    { label: "Topic & Content Coverage", you: 62, rival: 88, gap: "14 topics to win" },
                    { label: "AI Citation Readiness", you: 84, rival: 54, gap: "You lead +30%" },
                    { label: "Verified Backlink Sources", you: 48, rival: 76, gap: "22 rival sources found" },
                  ].map((row, idx) => (
                    <div key={row.label} className="rounded-xl border border-brand-200 bg-canvas/60 p-3.5 space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-bold text-brand-900">{row.label}</span>
                        <span className="font-mono text-[11px] font-bold text-primary-700">
                          {row.gap}
                        </span>
                      </div>
                      <div className="space-y-1.5">
                        <div className="flex items-center gap-2 text-[11px]">
                          <span className="w-10 font-semibold text-brand-700">You</span>
                          <div className="h-2 flex-1 rounded-full bg-brand-200 overflow-hidden">
                            <motion.div
                              initial={{ width: "0%" }}
                              whileInView={{ width: `${row.you}%` }}
                              viewport={{ once: true, amount: 0.4 }}
                              transition={{ duration: 0.9, delay: idx * 0.12 }}
                              className="h-full rounded-full bg-primary-600"
                            />
                          </div>
                          <span className="w-8 text-right font-mono font-bold text-brand-900">
                            {row.you}%
                          </span>
                        </div>
                        <div className="flex items-center gap-2 text-[11px]">
                          <span className="w-10 font-medium text-brand-500">Rival</span>
                          <div className="h-2 flex-1 rounded-full bg-brand-200 overflow-hidden">
                            <motion.div
                              initial={{ width: "0%" }}
                              whileInView={{ width: `${row.rival}%` }}
                              viewport={{ once: true, amount: 0.4 }}
                              transition={{ duration: 0.9, delay: idx * 0.12 + 0.1 }}
                              className="h-full rounded-full bg-brand-400"
                            />
                          </div>
                          <span className="w-8 text-right font-mono text-brand-500">
                            {row.rival}%
                          </span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </Reveal>

            {/* Right Copy */}
            <Reveal className="order-1 lg:order-2 lg:col-span-6 space-y-5">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-kpi-traffic px-3.5 py-1 font-mono text-[11px] font-bold uppercase tracking-wider text-primary-900">
                <Swords size={13} aria-hidden="true" />
                04 · Competitor Intelligence
              </span>
              <h2 className="text-2xl font-extrabold tracking-[-0.03em] text-brand-950 sm:text-3xl lg:text-[36px] leading-tight">
                See why competitors outrank you—and launch a counter-plan in minutes.
              </h2>
              <p className="text-base leading-relaxed text-brand-600">
                Stop guessing what your competitors are doing. Reigel analyzes their websites side
                by side with yours, uncovers every content and backlink gap, and builds a concrete
                plan to overtake them.
              </p>
              <ul className="space-y-3 pt-1">
                {[
                  "Head-to-head Battleground comparison across up to 5 competitors per website",
                  "Exact content & keyword gaps where rivals are taking your buyers",
                  "Rival Radar alerts whenever competitors update their pages or launch new sections",
                ].map((item) => (
                  <li key={item} className="flex items-start gap-2.5 text-sm font-medium text-brand-800">
                    <CheckCircle2 size={17} className="mt-0.5 shrink-0 text-success-600" aria-hidden="true" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </Reveal>
          </div>
        </div>
      </section>

      {/* =================================================================
          SECTION 5: LOCAL MAPS, FIX ENGINE & WHITE-LABEL PORTALS
      ================================================================= */}
      <section className="bg-surface-1 py-14 sm:py-20">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 items-center gap-8 lg:gap-12 lg:grid-cols-12">
            {/* Left Copy */}
            <Reveal className="lg:col-span-6 space-y-5">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-950 px-3.5 py-1 font-mono text-[11px] font-bold uppercase tracking-wider text-surface-1">
                <Zap size={13} className="text-primary-300" aria-hidden="true" />
                05 · Local Maps, Fix Engine &amp; Client Portals
              </span>
              <h2 className="text-2xl font-extrabold tracking-[-0.03em] text-brand-950 sm:text-3xl lg:text-[36px] leading-tight">
                Own neighborhood Maps, ship fixes fast, and share live monthly proof.
              </h2>
              <p className="text-base leading-relaxed text-brand-600">
                Track street-level Google Maps rankings, collect 5-star reviews with a printable QR
                kit, apply website fixes in minutes, and send zero-login branded reports your team
                or clients actually understand.
              </p>
              <div className="pt-2">
                <a
                  href="/login?mode=signup"
                  className="inline-flex items-center gap-2 rounded-xl bg-primary-600 px-5 py-3 text-sm font-bold text-white shadow-sm transition-colors hover:bg-primary-700"
                >
                  <span>Start your free website audit</span>
                  <ArrowUpRight size={15} aria-hidden="true" />
                </a>
              </div>
            </Reveal>

            {/* Right Combined Maps + Fix Proof Visual */}
            <Reveal delay={0.1} className="lg:col-span-6 space-y-4">
              <div className="rounded-2xl border border-brand-200 bg-canvas/70 p-5 flex flex-wrap items-center justify-between gap-4 shadow-sm">
                <div className="grid grid-cols-3 gap-2" aria-label="Street-level Google Maps rank grid">
                  {["#1", "#2", "#1", "#3", "#1", "#2", "#4", "#2", "#1"].map((r, i) => (
                    <span
                      key={i}
                      className={
                        r === "#1" || r === "#2"
                          ? "flex h-9 w-9 items-center justify-center rounded-lg bg-kpi-health font-mono text-xs font-extrabold text-brand-950 shadow-2xs"
                          : "flex h-9 w-9 items-center justify-center rounded-lg bg-kpi-search font-mono text-xs font-extrabold text-brand-950 shadow-2xs"
                      }
                    >
                      {r}
                    </span>
                  ))}
                </div>
                <div className="flex-1 min-w-[180px] space-y-1">
                  <div className="inline-flex items-center gap-1.5 text-xs font-bold text-success-700">
                    <MapPin size={14} aria-hidden="true" />
                    <span>Street-Level Maps Rank Grid</span>
                  </div>
                  <p className="text-xs text-brand-600 leading-relaxed">
                    See exact Google Maps positions across every delivery zone + printable Review QR
                    kit.
                  </p>
                </div>
              </div>

              <div className="rounded-2xl border border-brand-800 bg-brand-950 p-5 text-surface-1 shadow-md flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="inline-flex items-center gap-1.5 text-xs font-bold text-primary-300">
                    <ShieldAlert size={14} aria-hidden="true" />
                    <span>Closed-Loop Fix Engine + White-Label Portals</span>
                  </div>
                  <p className="text-xs text-brand-300">
                    DIY guides, 1-click WhatsApp dev handoff, or auto-publish to WordPress, Shopify,
                    Webflow &amp; GitHub.
                  </p>
                </div>
                <span className="rounded-full bg-success-500/20 border border-success-400/40 px-3 py-1 font-mono text-[11px] font-bold text-success-400">
                  Live Verified ✓
                </span>
              </div>
            </Reveal>
          </div>
        </div>
      </section>
    </div>
  );
}
