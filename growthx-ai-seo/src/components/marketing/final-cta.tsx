"use client";

import { CheckCircle } from "lucide-react";
import { DomainAuditForm } from "@/components/marketing/domain-audit-form";

export function FinalCTA() {
  return (
    <section className="py-16 sm:py-24 relative">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="bg-surface-1 rounded-2xl sm:rounded-3xl px-5 sm:px-10 lg:px-14 py-10 sm:py-14 relative border border-brand-200 shadow-card">
          <div className="relative flex flex-col lg:flex-row lg:items-center lg:justify-between gap-8 lg:gap-10">
            {/* Left */}
            <div className="max-w-xl space-y-3">
              <p className="font-mono text-xs font-semibold uppercase tracking-widest text-brand-500">
                Start your free audit
              </p>
              <h2 className="landing-h2 font-extrabold text-brand-950 leading-tight tracking-tight">
                See what is holding your website back — in minutes.
              </h2>
              <p className="landing-prose text-sm sm:text-base text-brand-600 leading-relaxed">
                Get deep plain-English diagnostics and visual Before/After previews on your live site. No credit card required.
              </p>
            </div>

            {/* Right */}
            <div className="flex flex-col items-start lg:items-end gap-3 shrink-0 w-full lg:w-[420px]">
              <DomainAuditForm
                buttonLabel="Audit my website"
                className="w-full"
                inputContainerClassName="bg-surface-2 border border-brand-200 focus-within:border-brand-400 shadow-2xs"
              />

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-brand-500">
                {["Free account", "No card needed", "Ready in minutes"].map((item) => (
                  <div key={item} className="flex items-center gap-1.5">
                    <CheckCircle size={13} aria-hidden="true" className="text-success-500 shrink-0" />
                    <span>{item}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
