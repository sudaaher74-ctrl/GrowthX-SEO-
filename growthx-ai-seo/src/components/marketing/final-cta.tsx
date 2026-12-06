import Link from "next/link";
import { DomainAuditForm } from "@/components/marketing/domain-audit-form";

export function FinalCTA() {
  return (
    <section className="bg-surface-1 py-14 sm:py-20">
      <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8">
        <div className="rounded-3xl border border-brand-800 bg-brand-950 p-7 text-center text-surface-1 shadow-lg sm:p-12">
          <p className="font-mono text-xs font-semibold uppercase tracking-[0.14em] text-primary-300">
            Start in 60 seconds
          </p>
          <h2 className="mx-auto mt-3 max-w-2xl text-2xl font-extrabold tracking-[-0.03em] text-white sm:text-3xl lg:text-4xl leading-tight">
            See what Google and AI assistants see on your website today.
          </h2>
          <p className="mx-auto mt-3 max-w-xl text-sm sm:text-base text-brand-300">
            Enter your domain to check indexability, AI readability, and competitor gaps with a
            prioritized plan you can act on immediately.
          </p>

          <div className="mx-auto mt-8 max-w-xl">
            <DomainAuditForm
              buttonLabel="Run free audit"
              inputContainerClassName="bg-surface-1 border border-brand-700 focus-within:border-primary-400 shadow-md"
            />
          </div>

          <p className="mt-4 text-xs text-brand-400">
            No credit card required ·{" "}
            <Link href="/pricing" className="font-semibold text-primary-300 hover:underline">
              Compare all plans →
            </Link>
          </p>
        </div>
      </div>
    </section>
  );
}
