import Link from "next/link";
import { DomainAuditForm } from "@/components/marketing/domain-audit-form";

export function FinalCTA() {
  return (
    <section className="bg-surface-1 py-14 sm:py-20">
      <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8">
        <div className="rounded-3xl border border-primary-200 bg-primary-50 p-7 text-center text-brand-950 shadow-sm sm:p-12">
          <p className="font-mono text-xs font-semibold uppercase tracking-[0.14em] text-primary-700">
            Free website audit
          </p>
          <h2 className="mx-auto mt-3 max-w-2xl text-2xl font-extrabold tracking-[-0.03em] text-brand-950 sm:text-3xl lg:text-4xl leading-tight">
            Find your first fix.
          </h2>
          <p className="mx-auto mt-3 max-w-xl text-sm sm:text-base text-brand-600">
            Enter your domain to check indexability, AI readability, and
            competitor gaps with a prioritized plan you can act on immediately.
          </p>

          <div className="mx-auto mt-8 max-w-xl">
            <DomainAuditForm inputContainerClassName="bg-surface-1 border border-brand-200 focus-within:border-primary-400 shadow-md" />
          </div>

          <p className="mt-4 text-sm text-brand-600">
            No credit card required ·{" "}
            <Link
              href="/pricing"
              className="font-semibold text-primary-700 hover:underline"
            >
              Compare all plans →
            </Link>
          </p>
        </div>
      </div>
    </section>
  );
}
