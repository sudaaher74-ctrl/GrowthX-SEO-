import { Search, ListChecks, Wrench, CheckCircle2, FileBarChart2 } from "lucide-react";

const STEPS = [
  {
    num: "01",
    title: "Crawl & Measure",
    desc: "Deep HTML + Playwright JS crawl, PageSpeed vitals, GSC queries, GA4 traffic, Maps geo-grid, and 4-LLM AI visibility checks.",
    icon: Search,
  },
  {
    num: "02",
    title: "Prioritize",
    desc: "Every finding carries literal evidence, severity, and confidence—grouped into one Action Plan split by no-code vs developer.",
    icon: ListChecks,
  },
  {
    num: "03",
    title: "Fix & Ship",
    desc: "Follow 5-platform step-by-step guides, draft grounded SEO content, hand off via WhatsApp, or auto-apply via GitHub PR & CMS.",
    icon: Wrench,
  },
  {
    num: "04",
    title: "Verify Live",
    desc: "Re-fetch the live URL to confirm the fix is actually in production, then track before-and-after impact in Verified Results.",
    icon: CheckCircle2,
  },
  {
    num: "05",
    title: "Report & Guard",
    desc: "Lock frozen monthly snapshots, share zero-login white-label client portals, and let Regression Guard catch new issues early.",
    icon: FileBarChart2,
  },
];

export function LandingWorkflow() {
  return (
    <section
      id="how-it-works"
      className="border-b border-brand-200/80 bg-canvas py-20 sm:py-24"
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <div className="max-w-2xl">
          <p className="font-mono text-xs font-semibold uppercase tracking-wider text-primary-600">
            The Reigel Closed Loop
          </p>
          <h2 className="mt-2.5 text-3xl font-bold tracking-[-0.03em] text-brand-950 sm:text-4xl">
            From raw crawl evidence to verified rankings in five steps.
          </h2>
          <p className="mt-3 text-base text-brand-500">
            Most SEO tools stop at a spreadsheet of warnings. Reigel connects measurement,
            execution, live verification, and client reporting in one workspace.
          </p>
        </div>

        <div className="mt-12 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {STEPS.map((step) => {
            const Icon = step.icon;
            return (
              <div
                key={step.num}
                className="group relative flex flex-col justify-between rounded-2xl border border-brand-200 bg-surface-1 p-5 transition-all hover:border-primary-300 hover:shadow-sm"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-bold text-primary-600">
                      {step.num}
                    </span>
                    <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-brand-200 bg-surface-2 text-brand-700 transition-colors group-hover:border-primary-200 group-hover:bg-primary-50 group-hover:text-primary-700">
                      <Icon size={15} aria-hidden="true" />
                    </span>
                  </div>
                  <h3 className="mt-4 text-[15px] font-bold tracking-tight text-brand-950">
                    {step.title}
                  </h3>
                  <p className="mt-2 text-[13px] leading-relaxed text-brand-500">
                    {step.desc}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
