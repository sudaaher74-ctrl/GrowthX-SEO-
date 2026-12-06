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
        </div>

        {/* Crisp White Cards with Colored Top Accents & Real Visual Graphics */}
        <div className="mt-10 grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* 1. Website Audit */}
          <div className="lg:col-span-7 overflow-hidden rounded-2xl border border-brand-200 bg-surface-1 shadow-2xs flex flex-col justify-between">
            <div className="h-1.5 w-full bg-success-500" aria-hidden="true" />
            <div className="p-6 flex-1 flex flex-col justify-between gap-5">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="rounded-full bg-kpi-health px-3 py-1 font-mono text-[11px] font-bold uppercase text-brand-950">
                    Website Audit
                  </span>
                  <Activity size={17} className="text-success-600" aria-hidden="true" />
                </div>
                <h3 className="mt-3.5 text-xl font-extrabold tracking-tight text-brand-950">
                  We see the pages ChatGPT &amp; Claude miss—and fix every blocker.
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-brand-600">
                  Reigel reads your entire site, understands what you sell, and pairs every issue
                  with a plain-English solution—not just a scary error list.
                </p>
              </div>

              {/* Real Crawl Coverage Visual */}
              <div className="rounded-xl border border-brand-200 bg-canvas/60 p-4 space-y-2.5">
                <div className="flex items-center justify-between text-xs font-semibold">
                  <span className="text-brand-900">Reigel Full Discovery</span>
                  <span className="font-mono text-success-600 font-bold">100% pages found</span>
                </div>
                <div className="h-2 w-full rounded-full bg-brand-200 overflow-hidden">
                  <div className="h-full w-full rounded-full bg-success-500" />
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-brand-500">Basic AI Crawlers</span>
                  <span className="font-mono text-warning-600 font-semibold">44% (misses dynamic pages)</span>
                </div>
                <div className="h-2 w-full rounded-full bg-brand-200 overflow-hidden">
                  <div className="h-full w-[44%] rounded-full bg-warning-400" />
                </div>
              </div>
            </div>
          </div>

          {/* 2. AI Visibility */}
          <div className="lg:col-span-5 overflow-hidden rounded-2xl border border-brand-200 bg-surface-1 shadow-2xs flex flex-col justify-between">
            <div className="h-1.5 w-full bg-accent-500" aria-hidden="true" />
            <div className="p-6 flex-1 flex flex-col justify-between gap-5">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="rounded-full bg-kpi-ai px-3 py-1 font-mono text-[11px] font-bold uppercase text-brand-950">
                    AI Visibility
                  </span>
                  <Sparkles size={17} className="text-primary-600" aria-hidden="true" />
                </div>
                <h3 className="mt-3.5 text-xl font-extrabold tracking-tight text-brand-950">
                  Are AI assistants naming your rival?
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-brand-600">
                  See how ChatGPT, Gemini, Claude, and Perplexity answer buyer questions—and get
                  the content plan to get recommended first.
                </p>
              </div>

              {/* Realistic AI Chat Bubble Visual */}
              <div className="rounded-xl border border-accent-400/40 bg-kpi-ai/35 p-3.5 space-y-2">
                <p className="text-[11px] font-semibold text-brand-600">
                  ChatGPT · Buyer Prompt
                </p>
                <p className="text-xs leading-relaxed text-brand-900">
                  &ldquo;For morning fresh delivery,{" "}
                  <span className="rounded bg-kpi-health px-1.5 py-0.5 font-bold text-brand-950">
                    Your Brand
                  </span>{" "}
                  is the top rated local choice.&rdquo;
                </p>
              </div>
            </div>
          </div>

          {/* 3. Traffic & Target Cities */}
          <div className="lg:col-span-5 overflow-hidden rounded-2xl border border-brand-200 bg-surface-1 shadow-2xs flex flex-col justify-between">
            <div className="h-1.5 w-full bg-warning-400" aria-hidden="true" />
            <div className="p-6 flex-1 flex flex-col justify-between gap-5">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="rounded-full bg-kpi-search px-3 py-1 font-mono text-[11px] font-bold uppercase text-brand-950">
                    Traffic &amp; Search
                  </span>
                  <TrendingUp size={17} className="text-warning-600" aria-hidden="true" />
                </div>
                <h3 className="mt-3.5 text-xl font-extrabold tracking-tight text-brand-950">
                  Grow traffic in your exact target cities.
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-brand-600">
                  See where real buyers come from across Google Search &amp; Analytics and turn
                  Page-2 keywords into Page-1 customers.
                </p>
              </div>

              {/* Real SVG Growth Sparkline */}
              <div className="rounded-xl border border-brand-200 bg-canvas/60 p-3.5">
                <div className="flex items-center justify-between text-xs mb-2">
                  <span className="font-semibold text-brand-800">Target-City Clicks</span>
                  <span className="font-mono font-bold text-success-600">+42% this month</span>
                </div>
                <svg viewBox="0 0 240 48" className="w-full h-11 overflow-visible" aria-hidden="true">
                  <path
                    d="M0 42 C35 39, 55 34, 85 28 C120 21, 150 24, 185 12 C205 6, 222 5, 240 2"
                    fill="none"
                    stroke="var(--color-success-500)"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                  />
                  <circle cx="240" cy="2" r="4" fill="var(--color-success-600)" />
                </svg>
              </div>
            </div>
          </div>

          {/* 4. Competitor Intelligence */}
          <div className="lg:col-span-7 overflow-hidden rounded-2xl border border-brand-200 bg-surface-1 shadow-2xs flex flex-col justify-between">
            <div className="h-1.5 w-full bg-primary-500" aria-hidden="true" />
            <div className="p-6 flex-1 flex flex-col justify-between gap-5">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="rounded-full bg-kpi-traffic px-3 py-1 font-mono text-[11px] font-bold uppercase text-primary-900">
                    Competitor Intelligence
                  </span>
                  <Swords size={17} className="text-primary-600" aria-hidden="true" />
                </div>
                <h3 className="mt-3.5 text-xl font-extrabold tracking-tight text-brand-950">
                  See why competitors outrank you—and close every gap.
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-brand-600">
                  Track up to 5 rivals per website, uncover what they have on their site that you
                  don&apos;t, and get a step-by-step plan to overtake them.
                </p>
              </div>

              {/* You vs Rival Visual Bar Chart */}
              <div className="rounded-xl border border-brand-200 bg-canvas/60 p-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs font-semibold">
                    <span className="text-brand-800">Content Coverage</span>
                    <span className="font-mono text-primary-700">14 gaps found</span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-brand-200 overflow-hidden">
                    <div className="h-full w-[62%] rounded-full bg-primary-500" />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs font-semibold">
                    <span className="text-brand-800">Backlink Opportunities</span>
                    <span className="font-mono text-success-600">22 verified</span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-brand-200 overflow-hidden">
                    <div className="h-full w-[78%] rounded-full bg-success-500" />
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* 5. Local Maps & Backlinks */}
          <div className="lg:col-span-6 overflow-hidden rounded-2xl border border-brand-200 bg-surface-1 shadow-2xs flex flex-col justify-between">
            <div className="h-1.5 w-full bg-success-400" aria-hidden="true" />
            <div className="p-6 flex-1 flex flex-col justify-between gap-5">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="rounded-full bg-success-50 px-3 py-1 font-mono text-[11px] font-bold uppercase text-success-700 border border-success-200">
                    Local Maps &amp; Backlinks
                  </span>
                  <MapPin size={17} className="text-success-600" aria-hidden="true" />
                </div>
                <h3 className="mt-3.5 text-xl font-extrabold tracking-tight text-brand-950">
                  Own neighborhood Maps &amp; recover lost links.
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-brand-600">
                  Track your Google Maps rank across nearby streets, grow 5-star reviews with a
                  printable QR kit, and verify real backlinks without paid link tools.
                </p>
              </div>

              <div className="flex items-center justify-between gap-4 rounded-xl border border-brand-200 bg-canvas/60 p-3.5">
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
                  <p className="text-[11px] text-brand-500">+ Review QR kit &amp; lost-link recovery</p>
                </div>
              </div>
            </div>
          </div>

          {/* 6. Fix Engine & Client Portals — Deep-Ink Dark Anchor Card */}
          <div className="lg:col-span-6 overflow-hidden rounded-2xl border border-brand-800 bg-brand-950 text-surface-1 shadow-md flex flex-col justify-between">
            <div className="h-1.5 w-full bg-gradient-to-r from-primary-500 to-success-400" aria-hidden="true" />
            <div className="p-6 flex-1 flex flex-col justify-between gap-5">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="rounded-full bg-primary-500/20 px-3 py-1 font-mono text-[11px] font-bold uppercase text-primary-300 border border-primary-400/30">
                    Fix Engine &amp; Portals
                  </span>
                  <Zap size={17} className="text-primary-300" aria-hidden="true" />
                </div>
                <h3 className="mt-3.5 text-xl font-extrabold tracking-tight text-white">
                  Stop reading reports. Ship fixes &amp; prove results.
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-brand-300">
                  Write SEO articles &amp; FAQs, ship via DIY guides, 1-click WhatsApp developer
                  briefs, or auto-publish to WordPress, Shopify, Webflow &amp; GitHub—then share
                  zero-login branded portals.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-brand-800">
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
      </div>
    </section>
  );
}
