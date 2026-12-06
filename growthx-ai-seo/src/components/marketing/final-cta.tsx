import Link from "next/link";
import { DomainAuditForm } from "@/components/marketing/domain-audit-form";

export function FinalCTA() {
  return (
    <section className="relative overflow-hidden bg-surface-1 py-20 sm:py-24">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_60%_60%_at_50%_100%,rgba(140,112,238,0.11),transparent_70%)]"
      />
      <div className="relative mx-auto max-w-4xl px-4 sm:px-6 lg:px-8">
        <div className="rounded-3xl border border-brand-200 bg-canvas/80 p-8 text-center shadow-sm sm:p-12">
          <p className="font-mono text-xs font-semibold uppercase tracking-wider text-primary-600">
            Start in 60 seconds
          </p>
          <h2 className="mt-3 text-3xl font-bold tracking-[-0.03em] text-brand-950 sm:text-4xl">
            See what Google and AI assistants see on your website.
          </h2>
          <p className="mx-auto mt-3 max-w-xl text-sm sm:text-base text-brand-500">
            Enter your domain to run a measured crawl, inspect technical and AI-citation blockers,
            and get a prioritized action plan.
          </p>

          <div className="mx-auto mt-8 max-w-xl">
            <DomainAuditForm
              buttonLabel="Analyze my site"
              inputContainerClassName="bg-surface-1 border border-brand-300 focus-within:border-primary-500 shadow-sm"
            />
          </div>

          <p className="mt-4 text-xs text-brand-500">
            Plans start at ₹2,999/mo ($39/mo) ·{" "}
            <Link href="/pricing" className="font-semibold text-primary-700 hover:underline">
              View full pricing →
            </Link>
          </p>
        </div>
      </div>
    </section>
  );
}
