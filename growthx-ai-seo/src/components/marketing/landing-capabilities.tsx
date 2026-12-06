import {
  Activity,
  Sparkles,
  LineChart,
  Swords,
  Link2,
  MapPin,
  FileCheck2,
  Bot,
} from "lucide-react";

const CAPABILITIES = [
  {
    eyebrow: "Website Audit",
    title: "7-Tab Technical, Speed & AI-Readiness Audit",
    desc: "HTML + Playwright JS discovery, 100-point on-page scorecards, Core Web Vitals, click-depth funnels, and an AI crawler matrix for GPTBot, ClaudeBot, PerplexityBot, and llms.txt.",
    span: "lg:col-span-7",
    icon: Activity,
    tags: ["Cascade rule", "Page X-Ray", "Crawl diffs", "A4 PDF"],
  },
  {
    eyebrow: "AI Visibility",
    title: "Track ChatGPT, Gemini, Claude & Perplexity",
    desc: "Run buyer prompts across Branded, Best-of, Competitor, and Jobs-to-be-Done categories. See who gets recommended, which domains get cited, and turn gaps into tasks.",
    span: "lg:col-span-5",
    icon: Sparkles,
    tags: ["4 LLMs", "Citation parser", "Gap tasks"],
  },
  {
    eyebrow: "Search & Traffic",
    title: "Unified Search Console & GA4 Intelligence",
    desc: "Surface page-2 striking-distance queries, low-CTR opportunities, keyword cannibalization, index funnels, engagement, and conversions—without mixing definitions.",
    span: "lg:col-span-5",
    icon: LineChart,
    tags: ["GSC + GA4", "Index funnel", "CSV export"],
  },
  {
    eyebrow: "Competitors & Backlinks",
    title: "Rival Radar & Evidence-First Backlinks",
    desc: "Benchmark up to 5 rivals per site across Battleground, Gaps, and Rival Radar. Verify real backlinks and confirmed lost links directly from public pages—no paid index needed.",
    span: "lg:col-span-7",
    icon: Swords,
    tags: ["Rival snapshots", "Competitor link gap", "Lost-link recovery"],
  },
  {
    eyebrow: "Local & Maps SEO",
    title: "Street-Level Geo-Grid & Review QR Kit",
    desc: "Connect your Google Business Profile, scan neighborhood Maps rankings on a geo-grid, draft review replies, and print a QR kit for packaging or storefronts.",
    span: "lg:col-span-6",
    icon: MapPin,
    tags: ["Geo-grid map", "Review replies", "GBP posts"],
  },
  {
    eyebrow: "Execution & Agency",
    title: "Fix Engine, AI Content Writer & White-Label Portals",
    desc: "Generate grounded articles, FAQs, and JSON-LD, ship via GitHub PRs or WordPress/Shopify/Webflow, verify live URLs, and share zero-login white-label monthly reports.",
    span: "lg:col-span-6",
    icon: FileCheck2,
    tags: ["GitHub PRs", "CMS publish", "Frozen snapshots"],
  },
];

export function LandingCapabilities() {
  return (
    <section
      id="capabilities"
      className="border-b border-brand-200/80 bg-surface-1 py-20 sm:py-24"
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div className="max-w-2xl">
            <p className="font-mono text-xs font-semibold uppercase tracking-wider text-primary-600">
              Complete Platform
            </p>
            <h2 className="mt-2.5 text-3xl font-bold tracking-[-0.03em] text-brand-950 sm:text-4xl">
              Every SEO and AI-search workflow in one measured workspace.
            </h2>
          </div>
          <div className="inline-flex items-center gap-2 rounded-full border border-brand-200 bg-surface-2 px-3 py-1.5 text-xs font-medium text-brand-600 self-start sm:self-auto">
            <Bot size={14} className="text-primary-600" aria-hidden="true" />
            <span>Zero invented metrics — unavailable data stays honest</span>
          </div>
        </div>

        <div className="mt-12 grid grid-cols-1 gap-4 lg:grid-cols-12">
          {CAPABILITIES.map((cap) => {
            const Icon = cap.icon;
            return (
              <div
                key={cap.title}
                className={`group flex flex-col justify-between rounded-2xl border border-brand-200 bg-canvas/55 p-6 transition-all hover:border-primary-300 hover:bg-surface-1 hover:shadow-sm ${cap.span}`}
              >
                <div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-primary-600">
                      {cap.eyebrow}
                    </span>
                    <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-brand-200 bg-surface-1 text-brand-700 transition-colors group-hover:border-primary-200 group-hover:bg-primary-50 group-hover:text-primary-700">
                      <Icon size={16} aria-hidden="true" />
                    </span>
                  </div>
                  <h3 className="mt-4 text-lg font-bold tracking-tight text-brand-950">
                    {cap.title}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-brand-500">
                    {cap.desc}
                  </p>
                </div>

                <div className="mt-5 flex flex-wrap gap-1.5 pt-4 border-t border-brand-200/70">
                  {cap.tags.map((tag) => (
                    <span
                      key={tag}
                      className="rounded-md border border-brand-200 bg-surface-1 px-2 py-0.5 font-mono text-[11px] text-brand-600"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              </div>
            );
          })}
        </div>

        {/* Subtle bottom strip for link/local/security confidence */}
        <div className="mt-6 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-brand-200 bg-surface-2/60 px-5 py-3.5 text-xs text-brand-600">
          <div className="flex items-center gap-2">
            <Link2 size={14} className="text-primary-600" aria-hidden="true" />
            <span>
              Built-in <strong className="text-brand-900">SSRF defense</strong>, encrypted
              integration credentials, and multi-tenant isolation.
            </span>
          </div>
          <a
            href="/legal/security"
            className="font-semibold text-primary-700 hover:underline"
          >
            Read security architecture →
          </a>
        </div>
      </div>
    </section>
  );
}
