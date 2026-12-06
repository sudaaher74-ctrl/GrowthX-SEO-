import { Check, Minus } from "lucide-react";

const ROWS = [
  {
    feature: "Deep HTML + Playwright JS crawl & cascade rule",
    reigel: "Included",
    legacy: "Basic HTML crawl",
    agency: "Manual / periodic",
  },
  {
    feature: "AI Search Visibility (ChatGPT, Gemini, Claude, Perplexity)",
    reigel: "Built-in",
    legacy: "Add-on or missing",
    agency: "Manual spot-checks",
  },
  {
    feature: "Plain-English 5-platform fix guides & WhatsApp handoff",
    reigel: "Included",
    legacy: "Generic warnings",
    agency: "Billed hourly",
  },
  {
    feature: "Automated GitHub PRs & WordPress/Shopify/Webflow publish",
    reigel: "Agency plan",
    legacy: "None",
    agency: "Slow dev queue",
  },
  {
    feature: "Live URL verification & before/after impact tracking",
    reigel: "Closed-loop",
    legacy: "None",
    agency: "Monthly spreadsheet",
  },
  {
    feature: "Zero-login white-label client portals & frozen snapshots",
    reigel: "Agency plan",
    legacy: "Static PDFs",
    agency: "Custom slide decks",
  },
];

export function LandingComparison() {
  return (
    <section
      id="compare"
      className="border-b border-brand-200/80 bg-surface-1 py-20 sm:py-24"
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <div className="max-w-2xl">
          <p className="font-mono text-xs font-semibold uppercase tracking-wider text-primary-600">
            Why Reigel
          </p>
          <h2 className="mt-2.5 text-3xl font-bold tracking-[-0.03em] text-brand-950 sm:text-4xl">
            Replace fragmented audits, rank trackers, and manual reporting.
          </h2>
        </div>

        <div className="mt-10 overflow-x-auto rounded-2xl border border-brand-200 bg-surface-1 shadow-2xs">
          <table className="w-full min-w-[640px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-brand-200 bg-surface-2/70">
                <th className="py-4 px-5 font-semibold text-brand-700">Capability</th>
                <th className="py-4 px-5 font-bold text-primary-700 bg-primary-50/60">
                  Reigel
                </th>
                <th className="py-4 px-5 font-semibold text-brand-600">Legacy SEO Tools</th>
                <th className="py-4 px-5 font-semibold text-brand-600">Traditional Agencies</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-brand-100">
              {ROWS.map((row) => (
                <tr key={row.feature} className="hover:bg-surface-2/40 transition-colors">
                  <td className="py-4 px-5 font-medium text-brand-900">{row.feature}</td>
                  <td className="py-4 px-5 font-semibold text-brand-950 bg-primary-50/35">
                    <span className="inline-flex items-center gap-1.5">
                      <Check size={14} className="text-success-600 shrink-0" aria-hidden="true" />
                      {row.reigel}
                    </span>
                  </td>
                  <td className="py-4 px-5 text-brand-500">
                    <span className="inline-flex items-center gap-1.5">
                      <Minus size={13} className="text-brand-300 shrink-0" aria-hidden="true" />
                      {row.legacy}
                    </span>
                  </td>
                  <td className="py-4 px-5 text-brand-500">{row.agency}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
