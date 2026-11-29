"use client";

const CAPABILITIES = [
  {
    index: "01",
    title: "Deep Website Forensics",
    body: "Catches slow server start times, mobile image layout jumps, internal nofollow leaks, redirect hops, and AI crawler blocks.",
  },
  {
    index: "02",
    title: "Visual Before / After",
    body: "Preview edited titles, headings, copy, and FAQ sections visually on your real website before touching production.",
  },
  {
    index: "03",
    title: "Plain-English Fix Guides",
    body: "Every problem translated out of SEO jargon into clear step-by-step instructions for WordPress, Shopify, Webflow, Wix & devs.",
  },
  {
    index: "04",
    title: "Verified After Publish",
    body: "Re-crawls your live page after every fix to confirm it shipped cleanly, with 1-click rollback on connected CMSes.",
  },
] as const;

export function LandingCapabilities() {
  return (
    <section
      id="capabilities"
      aria-label="Core capabilities"
      className="border-b border-brand-200 bg-surface-1 py-12 sm:py-16"
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4 lg:gap-8">
          {CAPABILITIES.map((item) => (
            <div
              key={item.index}
              className="space-y-2 border-t border-brand-200 pt-4 sm:border-t-0 sm:pt-0 sm:border-l sm:pl-5 first:border-t-0 first:pt-0 sm:first:border-l-0 sm:first:pl-0"
            >
              <p className="font-mono text-xs font-bold text-brand-400">{item.index}</p>
              <h2 className="text-[15px] font-bold tracking-tight text-brand-950">
                {item.title}
              </h2>
              <p className="landing-prose text-xs sm:text-[13px] leading-relaxed text-brand-600">
                {item.body}
              </p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
