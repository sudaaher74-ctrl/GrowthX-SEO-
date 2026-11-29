"use client";

import { useId, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, Check, RotateCcw } from "lucide-react";
import { cn } from "@/lib/utils";

type ShowcaseTabId = "forensics" | "visual" | "execute";
type StackId = "wordpress" | "shopify" | "webflow" | "github";

const TABS: ReadonlyArray<{ id: ShowcaseTabId; label: string }> = [
  { id: "forensics", label: "Deep Website Forensics" },
  { id: "visual", label: "Visual Before / After" },
  { id: "execute", label: "Safe Fixes & Rollback" },
];

const FORENSIC_FINDINGS = [
  {
    severity: "Important",
    tone: "warn" as const,
    area: "Page Speed",
    title: "Slow Server Start Time",
    detail: "Server took 1.94s before sending the first byte of HTML, delaying mobile paint and Google crawl budget.",
    fix: "Enable edge caching or CDN HTML cache so server start time stays under 600ms.",
  },
  {
    severity: "Moderate",
    tone: "info" as const,
    area: "Mobile Experience",
    title: "Images Causing Mobile Screen Jumps",
    detail: "6 product images have no fixed width and height in HTML, pushing buttons down while shoppers scroll.",
    fix: "Declare explicit width and height attributes (or aspect-ratio) on every image.",
  },
  {
    severity: "Moderate",
    tone: "info" as const,
    area: "Search Rankings",
    title: "Internal Link Blocking Ranking Power",
    detail: "3 links pointing to your own service pages carry rel=\"nofollow\", blocking authority flow inside your site.",
    fix: "Remove rel=\"nofollow\" from internal navigation and footer links.",
  },
  {
    severity: "Moderate",
    tone: "info" as const,
    area: "AI & Citations",
    title: "Menus & Footers Drowning Out Page Copy",
    detail: "Over 80% of words on this URL come from repeated header/footer links instead of unique main answers.",
    fix: "Add clear customer FAQs and unique product facts inside the main page body.",
  },
] as const;

const STACKS: ReadonlyArray<{
  id: StackId;
  label: string;
  target: string;
  mode: string;
  before: string;
  after: string;
  cta: string;
  done: string;
  rollback: boolean;
}> = [
  {
    id: "wordpress",
    label: "WordPress",
    target: "/services/local-delivery · Yoast & JSON-LD",
    mode: "WordPress REST API · Draft or Live",
    before: 'Title: "Services | Site" · Missing preferred URL · No FAQ schema',
    after: 'Title: "Same-Day Fresh Delivery | Brand" · Self-canonical + Valid FAQPage JSON-LD',
    cta: "Preview push to WordPress",
    done: "Published cleanly · Re-crawl confirmed HTTP 200 & live tags",
    rollback: true,
  },
  {
    id: "shopify",
    label: "Shopify",
    target: "/collections/daily-essentials · SEO Meta & Product Schema",
    mode: "Shopify Admin API · Snapshot saved first",
    before: "Empty meta description · Images missing width/height attributes",
    after: "Grounded buyer summary · Fixed image dimensions + Merchant Product schema",
    cta: "Preview push to Shopify",
    done: "Synced to Shopify · Re-crawl verified Rich Results markup",
    rollback: true,
  },
  {
    id: "webflow",
    label: "Webflow",
    target: "CMS Collection /guides · Title, OG Preview & Headings",
    mode: "Webflow Data API · Staged draft",
    before: "Blank WhatsApp/LinkedIn share card · Skipped heading levels (H1 → H4)",
    after: "Complete OG preview card + clean H1 → H2 → H3 section structure",
    cta: "Preview stage on Webflow",
    done: "Staged in Webflow · Ready to publish or undo in 1 click",
    rollback: true,
  },
  {
    id: "github",
    label: "GitHub PR",
    target: "app/products/page.tsx · Clean Pull Request",
    mode: "Pull Request · Never auto-merged",
    before: "Blocking noindex tag + temporary 302 redirect on live route",
    after: "Indexable metadata + permanent 301 redirect in 1 reviewable PR",
    cta: "Preview GitHub PR",
    done: "Pull Request opened · Waiting for your team's review & merge",
    rollback: false,
  },
];

export function LandingShowcase() {
  const baseId = useId();
  const tabRefs = useRef<Partial<Record<ShowcaseTabId, HTMLButtonElement | null>>>({});
  const [activeTab, setActiveTab] = useState<ShowcaseTabId>("forensics");

  // Interactive Live Visual Preview Editor state
  const [demoTitle, setDemoTitle] = useState("Organic Coffee Subscription | Freshly Roasted Daily");
  const [demoH1, setDemoH1] = useState("Small-Batch Coffee Delivered to Your Door");
  const [demoCopy, setDemoCopy] = useState(
    "Single-origin beans roasted to order with flexible weekly delivery plans and free shipping.",
  );

  // Interactive Safe Execution state
  const [stackId, setStackId] = useState<StackId>("wordpress");
  const [execState, setExecState] = useState<"ready" | "shipped" | "reverted">("ready");
  const currentStack = STACKS.find((s) => s.id === stackId) ?? STACKS[0];

  const selectTab = (next: ShowcaseTabId, focus = false) => {
    setActiveTab(next);
    const el = tabRefs.current[next];
    if (el) {
      el.scrollIntoView({ block: "nearest", inline: "nearest" });
      if (focus) el.focus();
    }
  };

  const handleTabKeyDown = (e: React.KeyboardEvent, idx: number) => {
    let nextIdx = idx;
    if (e.key === "ArrowRight") nextIdx = (idx + 1) % TABS.length;
    else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + TABS.length) % TABS.length;
    else if (e.key === "Home") nextIdx = 0;
    else if (e.key === "End") nextIdx = TABS.length - 1;
    else return;
    e.preventDefault();
    selectTab(TABS[nextIdx].id, true);
  };

  return (
    <section
      id="showcase"
      aria-labelledby={`${baseId}-heading`}
      className="border-b border-brand-200 py-16 sm:py-24"
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 space-y-8">
        <div className="max-w-2xl space-y-2.5">
          <p className="font-mono text-xs font-semibold uppercase tracking-widest text-brand-500">
            Inside Reigel
          </p>
          <h2
            id={`${baseId}-heading`}
            className="landing-h2 font-extrabold tracking-tight text-brand-950 leading-tight"
          >
            See what other tools miss — and test every fix before it goes live.
          </h2>
          <p className="landing-prose text-sm sm:text-base text-brand-600 leading-relaxed">
            Built for founders, marketers, and agencies who want real answers instead of a 200-row spreadsheet of confusing codes.
          </p>
        </div>

        {/* Single-Row Accessible Scrollable Tablist (WCAG 1.4.1 border indicator) */}
        <div
          role="tablist"
          aria-label="Product capabilities"
          className="landing-tablist gap-2 border-b border-brand-200"
        >
          {TABS.map((t, idx) => {
            const selected = activeTab === t.id;
            return (
              <button
                key={t.id}
                ref={(el) => {
                  tabRefs.current[t.id] = el;
                }}
                id={`${baseId}-tab-${t.id}`}
                type="button"
                role="tab"
                aria-selected={selected}
                tabIndex={selected ? 0 : -1}
                onClick={() => selectTab(t.id)}
                onKeyDown={(e) => handleTabKeyDown(e, idx)}
                className={cn(
                  "landing-tab min-h-11 px-4 py-2.5 text-sm font-semibold whitespace-nowrap transition-colors cursor-pointer",
                  selected ? "text-brand-950" : "text-brand-500 hover:text-brand-900",
                )}
              >
                {t.label}
              </button>
            );
          })}
        </div>

        {/* Tab Panels (No padding/border on hidden panel element itself) */}
        <div
          role="tabpanel"
          aria-labelledby={`${baseId}-tab-forensics`}
          hidden={activeTab !== "forensics"}
        >
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {FORENSIC_FINDINGS.map((item) => (
              <article
                key={item.title}
                className="flex flex-col justify-between gap-3 rounded-2xl border border-brand-200 bg-surface-1 p-5 shadow-2xs"
              >
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={cn(
                        "rounded-md px-2 py-0.5 text-[11px] font-semibold",
                        item.tone === "warn"
                          ? "bg-warning-50 text-warning-700"
                          : "bg-brand-100 text-brand-700",
                      )}
                    >
                      {item.severity}
                    </span>
                    <span className="text-xs font-medium text-brand-500">{item.area}</span>
                  </div>
                  <h3 className="text-base font-bold text-brand-950">{item.title}</h3>
                  <p className="landing-prose text-xs sm:text-sm text-brand-600 leading-relaxed">
                    {item.detail}
                  </p>
                </div>
                <div className="border-t border-brand-100 pt-3 text-xs text-brand-700">
                  <span className="font-semibold text-brand-950">Plain-English fix: </span>
                  {item.fix}
                </div>
              </article>
            ))}
          </div>
        </div>

        <div
          role="tabpanel"
          aria-labelledby={`${baseId}-tab-visual`}
          hidden={activeTab !== "visual"}
        >
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 rounded-2xl border border-brand-200 bg-surface-1 p-5 sm:p-6 shadow-2xs">
            {/* Live Inputs */}
            <div className="space-y-4 lg:col-span-5">
              <div>
                <h3 className="text-base font-bold text-brand-950">Try editing live</h3>
                <p className="mt-1 text-xs text-brand-500">
                  Type below to see how Reigel previews title and on-page changes before anything touches your real website.
                </p>
              </div>
              <div className="space-y-3">
                <div>
                  <label
                    htmlFor={`${baseId}-title-input`}
                    className="block text-xs font-semibold text-brand-700 mb-1"
                  >
                    Google Search Title ({demoTitle.length}/60)
                  </label>
                  <input
                    id={`${baseId}-title-input`}
                    type="text"
                    value={demoTitle}
                    onChange={(e) => setDemoTitle(e.target.value)}
                    className="w-full min-h-11 rounded-xl border border-brand-200 bg-surface-2 px-3 py-2 text-sm text-brand-950 focus:border-brand-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor={`${baseId}-h1-input`}
                    className="block text-xs font-semibold text-brand-700 mb-1"
                  >
                    Hero Headline (H1)
                  </label>
                  <input
                    id={`${baseId}-h1-input`}
                    type="text"
                    value={demoH1}
                    onChange={(e) => setDemoH1(e.target.value)}
                    className="w-full min-h-11 rounded-xl border border-brand-200 bg-surface-2 px-3 py-2 text-sm text-brand-950 focus:border-brand-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor={`${baseId}-copy-input`}
                    className="block text-xs font-semibold text-brand-700 mb-1"
                  >
                    Lead Copy
                  </label>
                  <textarea
                    id={`${baseId}-copy-input`}
                    rows={2}
                    value={demoCopy}
                    onChange={(e) => setDemoCopy(e.target.value)}
                    className="w-full rounded-xl border border-brand-200 bg-surface-2 px-3 py-2 text-sm text-brand-950 focus:border-brand-500 focus:outline-none"
                  />
                </div>
              </div>
            </div>

            {/* Live Updated Output */}
            <div className="space-y-4 lg:col-span-7">
              <div className="rounded-xl border border-brand-200 bg-surface-2/60 p-4 space-y-1">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-brand-500">
                  Live Google Search Result
                </p>
                <p className="font-mono text-xs text-brand-500 break-all">
                  yourwebsite.com › delivery
                </p>
                <p className="text-base font-bold text-primary-700 leading-snug">
                  {demoTitle || "Enter a page title…"}
                </p>
                <p className="text-xs text-brand-600 line-clamp-2">{demoCopy}</p>
              </div>

              <div className="rounded-xl border-2 border-success-500/50 bg-surface-1 p-5 space-y-2.5">
                <span className="inline-block rounded-full bg-success-50 px-2.5 py-0.5 text-[11px] font-bold text-success-700">
                  After fix · Live website preview
                </span>
                <p className="text-xl sm:text-2xl font-extrabold tracking-tight text-brand-950 leading-snug">
                  {demoH1 || "Enter a main headline…"}
                </p>
                <p className="landing-prose text-sm text-brand-600 leading-relaxed">
                  {demoCopy}
                </p>
                <div className="pt-2 flex flex-wrap gap-2">
                  <span className="rounded-lg bg-brand-950 px-3.5 py-2 text-xs font-semibold text-surface-1">
                    Shop Beans
                  </span>
                  <span className="rounded-lg border border-brand-200 px-3.5 py-2 text-xs font-semibold text-brand-700">
                    Start Subscription
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div
          role="tabpanel"
          aria-labelledby={`${baseId}-tab-execute`}
          hidden={activeTab !== "execute"}
        >
          <div className="rounded-2xl border border-brand-200 bg-surface-1 p-5 sm:p-6 shadow-2xs space-y-5">
            {/* Stack Switcher */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {STACKS.map((s) => {
                  const active = s.id === stackId;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        setStackId(s.id);
                        setExecState("ready");
                      }}
                      className={cn(
                        "min-h-10 rounded-xl border px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer",
                        active
                          ? "border-brand-950 bg-brand-950 text-surface-1"
                          : "border-brand-200 bg-surface-2 text-brand-700 hover:text-brand-950",
                      )}
                    >
                      {s.label}
                    </button>
                  );
                })}
              </div>
              <span className="text-xs font-medium text-brand-500">{currentStack.mode}</span>
            </div>

            {/* Clean Before / After Diff Cards (Zero horizontal overflow on mobile) */}
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div className="rounded-xl border border-brand-200 bg-surface-2/70 p-4 space-y-1.5">
                <p className="text-[11px] font-bold uppercase tracking-wider text-brand-500">
                  Before (Saved snapshot)
                </p>
                <p className="font-mono text-xs text-brand-700 break-words leading-relaxed">
                  {currentStack.before}
                </p>
              </div>
              <div className="rounded-xl border border-success-500/50 bg-success-50/30 p-4 space-y-1.5">
                <p className="text-[11px] font-bold uppercase tracking-wider text-success-700">
                  After (Approved update)
                </p>
                <p className="font-mono text-xs text-brand-950 break-words leading-relaxed">
                  {currentStack.after}
                </p>
              </div>
            </div>

            {/* Interactive Simulation Controls */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-t border-brand-100 pt-4">
              <p className="text-xs text-brand-600 break-words">
                {execState === "shipped" ? (
                  <span className="inline-flex items-center gap-1.5 font-semibold text-success-700">
                    <Check size={14} aria-hidden="true" className="shrink-0" />
                    <span>{currentStack.done}</span>
                  </span>
                ) : execState === "reverted" ? (
                  <span className="font-semibold text-brand-800">
                    Restored exact previous snapshot cleanly.
                  </span>
                ) : (
                  <span>Target: {currentStack.target}</span>
                )}
              </p>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {execState === "shipped" && currentStack.rollback ? (
                  <button
                    type="button"
                    onClick={() => setExecState("reverted")}
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-brand-300 bg-surface-1 px-4 py-2 text-xs font-bold text-brand-950 hover:bg-surface-2 cursor-pointer"
                  >
                    <RotateCcw size={13} aria-hidden="true" />
                    <span>1-Click Rollback</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setExecState("shipped")}
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-signal-400 px-4 py-2 text-xs font-bold text-signal-ink hover:bg-signal-500 cursor-pointer"
                  >
                    <span>{currentStack.cta}</span>
                    <ArrowRight size={13} aria-hidden="true" />
                  </button>
                )}
                <Link
                  href="/login?mode=signup"
                  className="inline-flex min-h-10 items-center rounded-xl border border-brand-200 px-3.5 py-2 text-xs font-semibold text-brand-700 hover:bg-surface-2 hover:text-brand-950"
                >
                  Run on my site
                </Link>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
