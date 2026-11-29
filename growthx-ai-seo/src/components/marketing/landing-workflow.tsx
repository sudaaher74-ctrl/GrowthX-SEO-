"use client";

const STEPS = [
  {
    step: "Step 01",
    title: "Run a deep live crawl",
    body: "Enter your URL. Reigel inspects every reachable page, HTTP header, redirect chain, image size, schema tag, and AI crawler rule — with zero fabricated estimates.",
  },
  {
    step: "Step 02",
    title: "Preview fixes on your real site",
    body: "Problems are grouped by root cause and explained in plain English. Open the Visual Before/After studio to inspect headline, snippet, and FAQ updates live.",
  },
  {
    step: "Step 03",
    title: "Ship safely & verify live",
    body: "Follow step-by-step guides for your CMS, hand off ready instructions to your developer, or publish directly with 1-click rollback. Reigel re-checks your live site to confirm.",
  },
] as const;

export function LandingWorkflow() {
  return (
    <section
      id="how-it-works"
      aria-labelledby="how-it-works-heading"
      className="border-b border-brand-200 bg-surface-1 py-16 sm:py-24"
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 space-y-10">
        <div className="max-w-2xl space-y-2.5">
          <p className="font-mono text-xs font-semibold uppercase tracking-widest text-brand-500">
            How it works
          </p>
          <h2
            id="how-it-works-heading"
            className="landing-h2 font-extrabold tracking-tight text-brand-950 leading-tight"
          >
            From raw website crawl to verified fix in three clear steps.
          </h2>
        </div>

        <ol className="grid grid-cols-1 gap-6 md:grid-cols-3">
          {STEPS.map((s) => (
            <li
              key={s.step}
              className="flex flex-col gap-3 rounded-2xl border border-brand-200 bg-surface-2/50 p-6"
            >
              <span className="font-mono text-xs font-bold uppercase tracking-wider text-brand-500">
                {s.step}
              </span>
              <h3 className="text-lg font-bold tracking-tight text-brand-950">{s.title}</h3>
              <p className="landing-prose text-sm leading-relaxed text-brand-600">{s.body}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
