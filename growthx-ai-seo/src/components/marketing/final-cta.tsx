import Link from "next/link";
import { DomainAuditForm } from "@/components/marketing/domain-audit-form";
import { FloatingMascot3D, Reveal } from "@/components/marketing/motion-primitives";

export function FinalCTA() {
  return (
    <section className="bg-surface-1 py-14 sm:py-20">
      <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8">
        <div className="relative overflow-hidden rounded-3xl border border-brand-800 bg-brand-950 p-6 text-center text-surface-1 shadow-xl sm:p-12">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-20 left-1/2 -translate-x-1/2 h-64 w-[520px] rounded-full bg-primary-500/25 blur-3xl"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-24 right-0 h-56 w-72 rounded-full bg-success-500/20 blur-3xl"
          />

          <Reveal className="relative">
            <div className="mb-4 flex justify-center">
              <FloatingMascot3D compact />
            </div>
            <span className="inline-flex items-center rounded-full border border-primary-400/30 bg-primary-500/15 px-3.5 py-1 font-mono text-[11px] font-semibold uppercase tracking-wider text-primary-300">
              Don&apos;t Let Rivals Own Your Market
            </span>
            <h2 className="mx-auto mt-4 max-w-2xl text-2xl font-extrabold tracking-[-0.03em] text-white sm:text-3xl lg:text-4xl leading-tight">
              Every day you wait, another buyer asks AI and finds your competitor.
            </h2>
            <p className="mx-auto mt-3 max-w-xl text-sm sm:text-base text-brand-300">
              Enter your website to see every hidden blocker, uncover why rivals outrank you, and
              get your prioritized action plan in minutes.
            </p>

            <div className="mx-auto mt-8 max-w-xl">
              <DomainAuditForm
                buttonLabel="Audit my website free"
                inputContainerClassName="bg-surface-1 border-2 border-primary-400/60 focus-within:border-primary-400 shadow-lg"
              />
            </div>

            <p className="mt-4 text-xs text-brand-400">
              No credit card required ·{" "}
              <Link href="/pricing" className="font-semibold text-primary-300 hover:underline">
                Compare all plans →
              </Link>
            </p>
          </Reveal>
        </div>
      </div>
    </section>
  );
}
