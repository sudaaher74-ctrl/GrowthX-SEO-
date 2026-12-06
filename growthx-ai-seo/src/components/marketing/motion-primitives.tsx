"use client";

import { useEffect, useRef, useState } from "react";
import {
  motion,
  useMotionValue,
  useSpring,
  useTransform,
  useInView,
} from "framer-motion";
import { Sparkles, TrendingUp, CheckCircle2, ShieldCheck } from "lucide-react";
import { cn } from "@/lib/utils";

/** Smooth 3D perspective tilt card with spring physics on mouse move. */
export function TiltCard({
  children,
  className,
  maxTilt = 6,
}: {
  children: React.ReactNode;
  className?: string;
  maxTilt?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const x = useMotionValue(0);
  const y = useMotionValue(0);

  const rotateX = useSpring(useTransform(y, [-0.5, 0.5], [maxTilt, -maxTilt]), {
    stiffness: 260,
    damping: 22,
  });
  const rotateY = useSpring(useTransform(x, [-0.5, 0.5], [-maxTilt, maxTilt]), {
    stiffness: 260,
    damping: 22,
  });

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    x.set((e.clientX - rect.left) / rect.width - 0.5);
    y.set((e.clientY - rect.top) / rect.height - 0.5);
  };

  const handleMouseLeave = () => {
    x.set(0);
    y.set(0);
  };

  return (
    <motion.div
      ref={ref}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      style={{
        rotateX,
        rotateY,
        transformStyle: "preserve-3d",
      }}
      className={cn("will-change-transform", className)}
    >
      {children}
    </motion.div>
  );
}

/** Scroll-triggered fade-up reveal. */
export function Reveal({
  children,
  className,
  delay = 0,
}: {
  children: React.ReactNode;
  className?: string;
  delay?: number;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.2 }}
      transition={{ duration: 0.48, delay, ease: [0.22, 1, 0.36, 1] }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

/** Smooth count-up number when scrolled into view. */
export function AnimatedCounter({
  target,
  prefix = "",
  suffix = "",
  duration = 1100,
}: {
  target: number;
  prefix?: string;
  suffix?: string;
  duration?: number;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true, amount: 0.4 });
  const [val, setVal] = useState(0);

  useEffect(() => {
    if (!inView) return;
    const start = performance.now();
    let frameId = 0;

    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      setVal(Math.round(target * eased));
      if (progress < 1) {
        frameId = requestAnimationFrame(tick);
      }
    };
    frameId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frameId);
  }, [inView, target, duration]);

  return (
    <span ref={ref} className="tabular-nums">
      {prefix}
      {val}
      {suffix}
    </span>
  );
}

/** Glowing AI scanner beam that sweeps vertically across a preview surface. */
export function AiScannerBeam() {
  return (
    <motion.div
      aria-hidden="true"
      initial={{ top: "-8%" }}
      animate={{ top: ["0%", "96%", "0%"] }}
      transition={{ duration: 5.5, repeat: Infinity, ease: "easeInOut" }}
      className="pointer-events-none absolute inset-x-0 z-10 h-0.5 bg-gradient-to-r from-transparent via-primary-500 to-transparent shadow-[0_0_16px_2px_rgba(140,112,238,0.65)]"
    />
  );
}

const TICKER_ITEMS = [
  { text: "ChatGPT recommended your brand #1", icon: Sparkles, tone: "bg-kpi-ai text-brand-950 border-accent-400/50" },
  { text: "18 Page-2 keywords ready for Page 1", icon: TrendingUp, tone: "bg-kpi-search text-brand-950 border-warning-400/50" },
  { text: "Dynamic store pages 100% discovered", icon: CheckCircle2, tone: "bg-kpi-health text-brand-950 border-success-400/50" },
  { text: "Perplexity cited your FAQ block", icon: Sparkles, tone: "bg-kpi-traffic text-brand-950 border-primary-300/60" },
  { text: "Lost backlink recovered & verified live", icon: ShieldCheck, tone: "bg-success-50 text-success-800 border-success-200" },
  { text: "Competitor content gap closed in 1 click", icon: TrendingUp, tone: "bg-primary-50 text-primary-800 border-primary-200" },
];

/** Infinite horizontal marquee of live-style AI & SEO wins (pauses on hover). */
export function LiveTickerMarquee() {
  const [paused, setPaused] = useState(false);

  return (
    <div
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      className="relative overflow-hidden py-3 border-y border-brand-200/80 bg-surface-2/70"
      aria-label="Platform highlights"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-0 z-10 w-16 bg-gradient-to-r from-surface-1 to-transparent"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 right-0 z-10 w-16 bg-gradient-to-l from-surface-1 to-transparent"
      />

      <motion.div
        className="flex w-max items-center gap-3"
        animate={paused ? undefined : { x: ["0%", "-50%"] }}
        transition={{ duration: 28, repeat: Infinity, ease: "linear" }}
      >
        {[...TICKER_ITEMS, ...TICKER_ITEMS].map((item, idx) => {
          const Icon = item.icon;
          return (
            <span
              key={`${item.text}-${idx}`}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap shadow-2xs",
                item.tone,
              )}
            >
              <Icon size={13} aria-hidden="true" />
              <span>{item.text}</span>
            </span>
          );
        })}
      </motion.div>
    </div>
  );
}

/** Floating 3D Reigel Mascot with mouse-reactive tilt and holographic badges. */
export function FloatingMascot3D({ compact = false }: { compact?: boolean }) {
  return (
    <div className={cn("relative mx-auto select-none", compact ? "w-44 h-44" : "w-56 h-56 sm:w-64 sm:h-64")}>
      {/* Soft lavender aura behind mascot */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-4 rounded-full bg-primary-300/40 blur-2xl"
      />

      <TiltCard maxTilt={12} className="relative h-full w-full flex items-center justify-center">
        <motion.div
          animate={{ y: [0, -10, 0] }}
          transition={{ duration: 4.2, repeat: Infinity, ease: "easeInOut" }}
          className="relative h-full w-full flex items-center justify-center"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/images/reigel-mascot-3d.jpg"
            alt="Reigel 3D AI SEO Scout Mascot"
            className="h-full w-full object-cover drop-shadow-[0_18px_28px_rgba(115,85,212,0.22)] rounded-3xl border border-primary-200/70"
          />

          {/* Floating Holographic Badges */}
          {!compact && (
            <>
              <motion.div
                animate={{ y: [0, -6, 0] }}
                transition={{ duration: 3.4, repeat: Infinity, ease: "easeInOut", delay: 0.4 }}
                className="absolute -top-2 -right-4 rounded-xl border border-accent-400/50 bg-kpi-ai px-2.5 py-1 text-[11px] font-bold text-brand-950 shadow-sm"
              >
                #1 on ChatGPT
              </motion.div>
              <motion.div
                animate={{ y: [0, 6, 0] }}
                transition={{ duration: 3.8, repeat: Infinity, ease: "easeInOut", delay: 0.8 }}
                className="absolute bottom-2 -left-5 rounded-xl border border-success-400/50 bg-kpi-health px-2.5 py-1 text-[11px] font-bold text-brand-950 shadow-sm"
              >
                Fix Verified ✓
              </motion.div>
            </>
          )}
        </motion.div>
      </TiltCard>
    </div>
  );
}
