import {
  Activity,
  Sparkles,
  TrendingUp,
  Swords,
  MapPin,
  Zap,
  CheckCircle2,
} from "lucide-react";

export function LandingCapabilities() {
  return (
    <section
      id="capabilities"
      className="border-b border-brand-200/80 bg-surface-1 py-20 sm:py-24"
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <div className="max-w-2xl">
          <span className="inline-flex items-center rounded-full border border-primary-200 bg-primary-50 px-3 py-1 font-mono text-[11px] font-semibold uppercase tracking-wider text-primary-700">
            Everything You Need to Win
          </span>
          <h2 className="mt-3 text-3xl font-extrabold tracking-[-0.03em] text-brand-950 sm:text-4xl">
            Stop losing customers to competitors who show up first.
          </h2>
          <p className="mt-3 text-base text-brand-600">
            Six connected growth engines built to uncover missed traffic, win AI recommendations,
            and ship real fixes fast.
          </p>
        </div>

        {/* Color-Coded Bento Grid with Mini Visuals */}
        <div className="mt-12 grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* 1. Website Audit — Fresh Lime */}
          <div className="lg:col-span-7 flex flex-col justify-between rounded-2xl border border-success-400/40 bg-kpi-health/45 p-6 shadow-2xs">
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="rounded-full bg-surface-1 px-3 py-1 font-mono text-[11px] font-bold uppercase text-brand-800 border border-success-400/40">
                  Website Audit
                </span>
                <Activity size={18} className="text-success-600" aria-hidden="true" />
              </div>
              <h3 className="mt-4 text-xl font-extrabold tracking-tight text-brand-950">
                We see the pages ChatGPT &amp; Claude miss—and fix every blocker.
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-brand-700">
                Basic tools miss dynamic pages and dump scary error lists. Reigel reads your full
                website, understands what you sell, and gives you plain-English solutions for every
                issue.
              </p>
            </div>

            {/* Mini Visual */}
            <div className="mt-5 grid grid-cols-3 gap-2.5 rounded-xl border border-brand-200/80 bg-surface-1 p-3.5">
              <div>
                <p className="text-[11px] text-brand-500">Dynamic Pages</p>
                <p className="font-mono text-sm font-bold text-success-600">100% Read</p>
              </div>
              <div>
                <p className="text-[11px] text-brand-500">Speed &amp; Vitals</p>
                <p className="font-mono text-sm font-bold text-brand-950">Tracked</p>
              </div>
              <div>
                <p className="text-[11px] text-brand-500">Solutions</p>
                <p className="font-mono text-sm font-bold text-primary-600">Step-by-step</p>
              </div>
            </div>
          </div>

          {/* 2. AI Visibility — Sky Blue */}
          <div className="lg:col-span-5 flex flex-col justify-between rounded-2xl border border-accent-400/50 bg-kpi-ai/55 p-6 shadow-2xs">
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="rounded-full bg-surface-1 px-3 py-1 font-mono text-[11px] font-bold uppercase text-brand-800 border border-accent-400/50">
                  AI Visibility
                </span>
                <Sparkles size={18} className="text-primary-600" aria-hidden="true" />
              </div>
              <h3 className="mt-4 text-xl font-extrabold tracking-tight text-brand-950">
                Are AI assistants naming your rival instead of you?
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-brand-700">
                Find out how ChatGPT, Gemini, Claude, and Perplexity answer buyer questions—and get
                the exact content plan to get recommended first.
              </p>
            </div>

            <div className="mt-5 grid grid-cols-2 gap-2">
              {[
                { name: "ChatGPT", badge: "Cited ✓", ok: true },
                { name: "Gemini", badge: "Cited ✓", ok: true },
                { name: "Perplexity", badge: "Rival #1", ok: false },
                { name: "Claude", badge: "Plan ready", ok: false },
              ].map((e) => (
                <div
                  key={e.name}
                  className="flex items-center justify-between rounded-lg border border-brand-200/80 bg-surface-1 px-3 py-2 text-xs"
                >
                  <span className="font-semibold text-brand-900">{e.name}</span>
                  <span
                    className={
                      e.ok
                        ? "font-bold text-success-600"
                        : "font-semibold text-warning-600"
                    }
                  >
                    {e.badge}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* 3. Traffic & Target Areas — Warm Amber */}
          <div className="lg:col-span-5 flex flex-col justify-between rounded-2xl border border-warning-400/45 bg-kpi-search/55 p-6 shadow-2xs">
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="rounded-full bg-surface-1 px-3 py-1 font-mono text-[11px] font-bold uppercase text-brand-800 border border-warning-400/50">
                  Traffic &amp; Search
                </span>
                <TrendingUp size={18} className="text-warning-600" aria-hidden="true" />
              </div>
              <h3 className="mt-4 text-xl font-extrabold tracking-tight text-brand-950">
                Grow traffic in your exact target cities.
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-brand-700">
                See where real buyers come from across Google Search and Analytics, spot Page-2
                keywords ready to jump to Page 1, and fix pages that get clicks without sales.
              </p>
            </div>

            <div className="mt-5 rounded-xl border border-brand-200/80 bg-surface-1 p-3.5 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-brand-900">Page-2 Quick Wins</span>
                <span className="rounded-full bg-warning-50 px-2 py-0.5 font-mono text-[11px] font-bold text-warning-700">
                  Pos 11–20 → Page 1
                </span>
              </div>
              <div className="flex items-center justify-between text-xs text-brand-600">
                <span>Target city growth plan</span>
                <span className="font-semibold text-success-600">Ready to run →</span>
              </div>
            </div>
          </div>

          {/* 4. Competitor Intelligence — Soft Lavender */}
          <div className="lg:col-span-7 flex flex-col justify-between rounded-2xl border border-primary-300/60 bg-kpi-traffic/55 p-6 shadow-2xs">
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="rounded-full bg-surface-1 px-3 py-1 font-mono text-[11px] font-bold uppercase text-primary-800 border border-primary-200">
                  Competitor Intelligence
                </span>
                <Swords size={18} className="text-primary-600" aria-hidden="true" />
              </div>
              <h3 className="mt-4 text-xl font-extrabold tracking-tight text-brand-950">
                See why competitors outrank you—and steal their playbook.
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-brand-700">
                Track up to 5 rivals per website. Uncover what they&apos;re doing on their site that
                you aren&apos;t, spot their content and backlink gaps, and get a step-by-step plan
                to beat them.
              </p>
            </div>

            <div className="mt-5 grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {[
                { label: "Battleground", desc: "Head-to-head score" },
                { label: "Content Gaps", desc: "Topics rivals own" },
                { label: "Rival Radar", desc: "Live site changes" },
              ].map((item) => (
                <div
                  key={item.label}
                  className="rounded-xl border border-primary-200/80 bg-surface-1 p-3"
                >
                  <p className="text-xs font-bold text-brand-950">{item.label}</p>
                  <p className="text-[11px] text-brand-500 mt-0.5">{item.desc}</p>
                </div>
              ))}
            </div>
          </div>

          {/* 5. Local Maps & Backlinks — Mint */}
          <div className="lg:col-span-6 flex flex-col justify-between rounded-2xl border border-success-400/45 bg-success-50/70 p-6 shadow-2xs">
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="rounded-full bg-surface-1 px-3 py-1 font-mono text-[11px] font-bold uppercase text-success-700 border border-success-200">
                  Local Maps &amp; Backlinks
                </span>
                <MapPin size={18} className="text-success-600" aria-hidden="true" />
              </div>
              <h3 className="mt-4 text-xl font-extrabold tracking-tight text-brand-950">
                Own neighborhood Maps &amp; recover lost backlinks.
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-brand-700">
                See your Google Maps rank across nearby streets, collect 5-star reviews with a
                printable QR kit, and verify real backlinks without paying for pricey link tools.
              </p>
            </div>

            {/* Mini 3x3 Maps Heat Grid */}
            <div className="mt-5 flex items-center justify-between gap-4 rounded-xl border border-brand-200/80 bg-surface-1 p-3.5">
              <div className="grid grid-cols-3 gap-1.5" aria-label="Sample local rank grid">
                {["#1", "#2", "#1", "#3", "#1", "#2", "#4", "#2", "#1"].map((r, i) => (
                  <span
                    key={i}
                    className={
                      r === "#1" || r === "#2"
                        ? "flex h-7 w-7 items-center justify-center rounded-md bg-kpi-health font-mono text-[11px] font-bold text-brand-950"
                        : "flex h-7 w-7 items-center justify-center rounded-md bg-kpi-search font-mono text-[11px] font-bold text-brand-950"
                    }
                  >
                    {r}
                  </span>
                ))}
              </div>
              <div className="text-right">
                <p className="text-xs font-bold text-brand-950">Street-Level Rank Map</p>
                <p className="text-[11px] text-brand-500">+ Review QR kit &amp; lost-link alerts</p>
              </div>
            </div>
          </div>

          {/* 6. Fix Engine & Client Portals — Deep-Ink Dark Anchor Card */}
          <div className="lg:col-span-6 flex flex-col justify-between rounded-2xl border border-brand-800 bg-brand-950 p-6 text-surface-1 shadow-md">
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="rounded-full bg-primary-500/20 px-3 py-1 font-mono text-[11px] font-bold uppercase text-primary-300 border border-primary-400/30">
                  Fix Engine &amp; Portals
                </span>
                <Zap size={18} className="text-primary-300" aria-hidden="true" />
              </div>
              <h3 className="mt-4 text-xl font-extrabold tracking-tight text-white">
                Stop reading reports. Ship fixes &amp; prove results.
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-brand-300">
                Write SEO articles &amp; FAQs, apply fixes via DIY guides, 1-click WhatsApp
                developer briefs, or auto-publish to WordPress, Shopify, Webflow &amp; GitHub—then
                share branded zero-login monthly portals.
              </p>
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-2 pt-4 border-t border-brand-800">
              {["Live URL Verified", "AI Content Writer", "White-Label Portals"].map((tag) => (
                <span
                  key={tag}
                  className="inline-flex items-center gap-1.5 rounded-full bg-brand-900 border border-brand-700 px-3 py-1 text-xs font-semibold text-brand-100"
                >
                  <CheckCircle2 size={12} className="text-success-400" aria-hidden="true" />
                  {tag}
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
