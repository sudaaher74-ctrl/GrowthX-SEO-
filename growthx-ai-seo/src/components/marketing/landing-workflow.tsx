import { Search, Compass, Sparkles, Swords, Rocket } from "lucide-react";
import { Reveal } from "@/components/marketing/motion-primitives";

const STEPS = [
  {
    num: "01",
    title: "See Every Page AI Misses",
    desc: "We read your entire website—including dynamic pages ChatGPT and Claude skip—understand your business, and give you exact solutions for every blocker.",
    badgeTone: "bg-kpi-health text-brand-950 border-success-400/50",
    icon: Search,
  },
  {
    num: "02",
    title: "Find Where Buyers Come From",
    desc: "Connect Google Search Console & Analytics to see which cities, searches, and pages bring real customers—and where you're losing Page-1 clicks.",
    badgeTone: "bg-kpi-search text-brand-950 border-warning-400/50",
    icon: Compass,
  },
  {
    num: "03",
    title: "Get Recommended by AI",
    desc: "See how ChatGPT, Gemini, Claude, and Perplexity describe your business today, and get the exact content plan to be recommended ahead of rivals.",
    badgeTone: "bg-kpi-ai text-brand-950 border-accent-400/60",
    icon: Sparkles,
  },
  {
    num: "04",
    title: "Reverse-Engineer Rivals",
    desc: "Discover why competitors rank above you, what they're doing on their site that you aren't, and launch a step-by-step plan to outrank them.",
    badgeTone: "bg-kpi-traffic text-brand-950 border-primary-300",
    icon: Swords,
  },
  {
    num: "05",
    title: "Fix, Verify & Prove Growth",
    desc: "Apply fixes in minutes via DIY guides, 1-click WhatsApp developer handoff, or auto-publish—then share live monthly growth reports.",
    badgeTone: "bg-primary-600 text-white border-primary-600",
    icon: Rocket,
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
          <span className="inline-flex items-center rounded-full border border-primary-200 bg-primary-50 px-3 py-1 font-mono text-[11px] font-semibold uppercase tracking-wider text-primary-700">
            How Reigel Works
          </span>
          <h2 className="mt-3 text-3xl font-extrabold tracking-[-0.03em] text-brand-950 sm:text-4xl">
            From invisible to #1 on Google and AI—in five clear steps.
          </h2>
          <p className="mt-3 text-base text-brand-600">
            Other tools hand you a confusing list of errors and walk away. Reigel guides you from
            discovery to verified traffic growth.
          </p>
        </div>

        {/* Connected 5-Step Journey */}
        <div className="relative mt-12">
          {/* Desktop gradient connector line */}
          <div
            aria-hidden="true"
            className="hidden lg:block absolute top-11 left-10 right-10 h-0.5 bg-gradient-to-r from-success-400 via-primary-400 to-primary-600 opacity-50"
          />

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
            {STEPS.map((step, idx) => {
              const Icon = step.icon;
              return (
                <Reveal key={step.num} delay={idx * 0.07} className="h-full">
                  <div className="relative flex h-full flex-col justify-between rounded-2xl border border-brand-200 bg-surface-1 p-5 shadow-2xs transition-all hover:-translate-y-0.5 hover:border-primary-300 hover:shadow-md">
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`inline-flex h-8 items-center rounded-lg border px-2.5 font-mono text-xs font-extrabold ${step.badgeTone}`}
                        >
                          {step.num}
                        </span>
                        <span className="flex h-9 w-9 items-center justify-center rounded-xl border border-brand-200 bg-surface-2 text-brand-700">
                          <Icon size={16} aria-hidden="true" />
                        </span>
                      </div>
                      <h3 className="mt-4 text-[15.5px] font-bold tracking-tight text-brand-950">
                        {step.title}
                      </h3>
                      <p className="mt-2 text-[13px] leading-relaxed text-brand-600">
                        {step.desc}
                      </p>
                    </div>
                  </div>
                </Reveal>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
