import { Check, Minus } from "lucide-react";

const ROWS = [
  {
    feature: "Reads every dynamic page (even pages ChatGPT & Claude miss)",
    reigel: "Included",
    legacy: "Misses dynamic pages",
    agency: "Manual spot-checks",
  },
  {
    feature: "Tracks & improves AI recommendations (ChatGPT, Gemini, Claude, Perplexity)",
    reigel: "Built-in",
    legacy: "Missing or pricey add-on",
    agency: "Rarely tracked",
  },
  {
    feature: "Exact solutions & 5-platform fix guides (not just error lists)",
    reigel: "Included",
    legacy: "Generic warnings only",
    agency: "Billed hourly",
  },
  {
    feature: "1-click WhatsApp dev handoff or auto-publish (WordPress, Shopify, Webflow, GitHub)",
    reigel: "Included / Agency",
    legacy: "None",
    agency: "Weeks of waiting",
  },
  {
    feature: "Live verification after every fix + target-city traffic growth",
    reigel: "Closed-loop",
    legacy: "None",
    agency: "Static monthly PDF",
  },
  {
    feature: "Zero-login branded client portals & frozen monthly proof",
    reigel: "Agency plan",
    legacy: "Manual exports",
    agency: "Custom slide decks",
  },
];

export function LandingComparison() {
  return (
    <section
      id="compare"
      className="border-b border-brand-200/80 bg-surface-1 py-14 sm:py-20"
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <div className="max-w-2xl">
          <span className="inline-flex items-center rounded-full border border-primary-200 bg-primary-50 px-3 py-1 font-mono text-[11px] font-semibold uppercase tracking-wider text-primary-700">
            Why Reigel Wins
          </span>
          <h2 className="mt-3 text-2xl font-extrabold tracking-[-0.03em] text-brand-950 sm:text-3xl lg:text-[36px] leading-tight">
            One growth engine instead of 5 tools and an agency retainer.
          </h2>
        </div>

        <div className="mt-10 overflow-x-auto rounded-2xl border-2 border-primary-200 bg-surface-1 shadow-sm">
          <table className="w-full min-w-[640px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-brand-200 bg-surface-2/80">
                <th className="py-4 px-5 font-bold text-brand-800">What You Actually Get</th>
                <th className="py-4 px-5 font-extrabold text-white bg-primary-600">
                  Reigel
                </th>
                <th className="py-4 px-5 font-semibold text-brand-600">Old SEO Tools</th>
                <th className="py-4 px-5 font-semibold text-brand-600">Expensive Agencies</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-brand-100">
              {ROWS.map((row) => (
                <tr key={row.feature} className="hover:bg-surface-2/40 transition-colors">
                  <td className="py-4 px-5 font-semibold text-brand-900">{row.feature}</td>
                  <td className="py-4 px-5 font-bold text-brand-950 bg-primary-50/70">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-kpi-health px-2.5 py-0.5 text-xs font-bold text-brand-950">
                      <Check size={13} className="text-success-600 shrink-0" aria-hidden="true" />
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
