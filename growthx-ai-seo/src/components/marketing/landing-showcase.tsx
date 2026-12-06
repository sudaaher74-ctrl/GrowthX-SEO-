"use client";

import { useState } from "react";
import { AlertCircle, CheckCircle2, ArrowUpRight, Sparkles, Search, Compass, Swords } from "lucide-react";
import { cn } from "@/lib/utils";

type ShowcaseId = "audit" | "traffic" | "ai" | "competitors";

const SHOWCASE_ITEMS: {
  id: ShowcaseId;
  label: string;
  icon: typeof Search;
  problem: string;
  solution: string;
  outcome: string;
  highlights: string[];
}[] = [
  {
    id: "audit",
    label: "1. Full Website Audit",
    icon: Search,
    problem:
      "AI bots and basic crawlers skip interactive pages on modern websites—leaving half your catalog invisible while other tools just hand you a confusing error list.",
    solution:
      "Reigel reads your complete website like a real customer, understands your business, and pairs every single issue with a clear, ready-to-apply solution.",
    outcome: "More pages discovered, faster mobile load times, and zero guesswork on what to fix first.",
    highlights: [
      "Finds dynamic pages that ChatGPT & Claude miss",
      "Plain-English solutions for WordPress, Shopify, Webflow & custom sites",
      "Re-checks your live website to verify every fix worked",
    ],
  },
  {
    id: "traffic",
    label: "2. Traffic & Target Cities",
    icon: Compass,
    problem:
      "You're getting impressions in Google, but visitors aren't clicking—or traffic is coming from outside the cities you actually serve.",
    solution:
      "Reigel connects your Google Search Console and Analytics 4 to pinpoint where buyers come from, surface Page-2 quick wins, and build a targeted growth plan for your cities.",
    outcome: "Turn near-miss searches into Page-1 clicks and local customers.",
    highlights: [
      "Spots high-impression keywords stuck on Page 2 (positions 11–20)",
      "Shows which pages get traffic without conversions",
      "Maps buyer visits by city so you grow where you actually sell",
    ],
  },
  {
    id: "ai",
    label: "3. AI Visibility Plan",
    icon: Sparkles,
    problem:
      "More buyers now ask ChatGPT, Gemini, Claude, and Perplexity who to buy from. If AI recommends your competitor, you lose the sale before anyone clicks Google.",
    solution:
      "Reigel tests real buyer questions across all 4 AI assistants, shows exactly how they describe your brand today, and creates the content plan to get you recommended.",
    outcome: "Show up as the #1 recommended brand inside AI answers.",
    highlights: [
      "Tracks Branded, Best-of, and Competitor buyer prompts",
      "Shows which rival websites AI is citing instead of you",
      "1-click AI Content Writer drafts FAQs & guides built for AI citations",
    ],
  },
  {
    id: "competitors",
    label: "4. Competitor Counter-Attack",
    icon: Swords,
    problem:
      "Your competitors are outranking you on high-value searches, and you're stuck guessing what they're doing differently on their website.",
    solution:
      "Reigel analyzes up to 5 competitors per website—showing why they rank, what content and links they have that you don't, and your exact plan to overtake them.",
    outcome: "Stop guessing and systematically close every ranking gap.",
    highlights: [
      "Head-to-head Battleground comparison against your top rivals",
      "Exact content & keyword gaps where competitors steal your buyers",
      "Live Rival Radar alerts when competitors change their site",
    ],
  },
];

export function LandingShowcase() {
  const [selected, setSelected] = useState<ShowcaseId>("audit");
  const current = SHOWCASE_ITEMS.find((item) => item.id === selected) ?? SHOWCASE_ITEMS[0];

  return (
    <section
      id="showcase"
      className="relative overflow-hidden border-b border-brand-800 bg-brand-950 py-14 sm:py-20 text-surface-1"
    >
      {/* Ambient dark-section glows */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 right-0 h-[360px] w-[480px] rounded-full bg-primary-600/20 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-24 left-0 h-[320px] w-[420px] rounded-full bg-success-500/15 blur-3xl"
      />

      <div className="relative mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <div className="max-w-2xl">
          <span className="inline-flex items-center rounded-full border border-primary-400/30 bg-primary-500/15 px-3 py-1 font-mono text-[11px] font-semibold uppercase tracking-wider text-primary-300">
            See What Changes
          </span>
          <h2 className="mt-3 text-2xl font-extrabold tracking-[-0.03em] text-white sm:text-3xl lg:text-[36px] leading-tight">
            Why businesses switch to Reigel in their first week.
          </h2>
        </div>

        {/* Interactive Tab Strip */}
        <div
          role="tablist"
          aria-label="Business outcomes"
          className="mt-8 flex flex-wrap gap-2"
        >
          {SHOWCASE_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = item.id === selected;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSelected(item.id)}
                className={cn(
                  "inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-semibold transition-all cursor-pointer",
                  active
                    ? "border-primary-400 bg-primary-600 text-white shadow-md"
                    : "border-brand-700 bg-brand-900/70 text-brand-300 hover:border-brand-600 hover:text-white",
                )}
              >
                <Icon size={15} aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* Active Walkthrough Card */}
        <div className="mt-6 grid grid-cols-1 gap-6 rounded-2xl border border-brand-800 bg-brand-900/80 p-6 sm:p-8 lg:grid-cols-12 backdrop-blur-sm">
          <div className="lg:col-span-7 space-y-5">
            {/* The Problem (FOMO) */}
            <div className="rounded-xl border border-warning-500/30 bg-warning-500/10 p-4">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-warning-400">
                <AlertCircle size={14} aria-hidden="true" />
                <span>What&apos;s costing you customers right now</span>
              </div>
              <p className="mt-2 text-sm leading-relaxed text-brand-100">{current.problem}</p>
            </div>

            {/* What Reigel Does */}
            <div>
              <p className="font-mono text-[11px] font-semibold uppercase tracking-wider text-primary-300">
                How Reigel Fixes It
              </p>
              <p className="mt-2 text-base font-medium leading-relaxed text-white">
                {current.solution}
              </p>
            </div>

            <ul className="space-y-2.5 pt-1">
              {current.highlights.map((h) => (
                <li key={h} className="flex items-start gap-2.5 text-sm text-brand-200">
                  <CheckCircle2
                    size={16}
                    className="mt-0.5 shrink-0 text-success-400"
                    aria-hidden="true"
                  />
                  <span>{h}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* Right Outcome Card */}
          <div className="lg:col-span-5 flex flex-col justify-between gap-5 rounded-xl border border-primary-400/25 bg-brand-950 p-6">
            <div>
              <span className="inline-flex items-center rounded-full bg-success-500/15 px-3 py-1 font-mono text-[11px] font-bold uppercase text-success-400">
                The Result
              </span>
              <p className="mt-4 text-xl font-bold leading-snug text-white">
                {current.outcome}
              </p>
              <p className="mt-3 text-xs leading-relaxed text-brand-400">
                Every recommendation is backed by real measurements from your website—never
                guessed or invented.
              </p>
            </div>

            <a
              href="/login?mode=signup"
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-primary-500 px-5 py-3 text-sm font-bold text-white transition-colors hover:bg-primary-400"
            >
              <span>Run this on your website free</span>
              <ArrowUpRight size={15} aria-hidden="true" />
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}
