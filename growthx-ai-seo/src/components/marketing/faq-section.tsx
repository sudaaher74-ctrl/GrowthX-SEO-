"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { FAQS } from "@/lib/faqs";
import { cn } from "@/lib/utils";

export function FaqSection() {
  const [openIndex, setOpenIndex] = useState<number | null>(0);

  return (
    <section
      id="faq"
      className="border-b border-brand-200/80 bg-canvas py-20 sm:py-24"
    >
      <div className="mx-auto max-w-3xl px-4 sm:px-6 lg:px-8">
        <div className="text-center">
          <p className="font-mono text-xs font-semibold uppercase tracking-wider text-primary-600">
            Frequently Asked Questions
          </p>
          <h2 className="mt-2.5 text-3xl font-bold tracking-[-0.03em] text-brand-950 sm:text-4xl">
            Clear answers before you connect your site.
          </h2>
        </div>

        <div className="mt-10 divide-y divide-brand-200 rounded-2xl border border-brand-200 bg-surface-1 shadow-2xs">
          {FAQS.map((item, idx) => {
            const isOpen = openIndex === idx;
            return (
              <div key={item.q}>
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => setOpenIndex(isOpen ? null : idx)}
                  className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left transition-colors hover:bg-surface-2/50 cursor-pointer sm:px-6"
                >
                  <span className="text-[15px] font-semibold text-brand-950">
                    {item.q}
                  </span>
                  <ChevronDown
                    size={17}
                    aria-hidden="true"
                    className={cn(
                      "shrink-0 text-brand-500 transition-transform duration-200",
                      isOpen && "rotate-180 text-primary-600",
                    )}
                  />
                </button>
                {isOpen && (
                  <div className="px-5 pb-5 text-sm leading-relaxed text-brand-500 sm:px-6">
                    {item.a}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
