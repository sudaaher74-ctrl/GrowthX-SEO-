"use client";
import { cn } from "@/lib/utils";

/**
 * Console design system.
 *
 * The primitives every page in the agency console is built from, so the whole
 * app shares one set of measurements and colours rather than each page
 * re-inventing them. Values come from the design file's own tokens.
 */

/**
 * Colour belongs to the design system, not to this file.
 *
 * This used to be a second palette of raw hex strings, and because every page
 * copies its patterns from these primitives, the whole app copied the habit —
 * 900+ hardcoded hex values across 40 routes, with three different greens for
 * "good". The tokens in globals.css are the single source of truth; components
 * below reference them through Tailwind's generated utilities (`text-brand-500`,
 * `border-line`) or `var(--...)` where a style prop is unavoidable.
 */

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
      <div>
        <h1 className="text-[26px] font-bold tracking-[-0.02em] text-brand-950">{title}</h1>
        {subtitle && <p className="mt-0.5 text-[13px] text-brand-500">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function ActionButton({
  children,
  variant = "secondary",
  icon,
  ...props
}: {
  children: React.ReactNode;
  variant?: "primary" | "secondary";
  icon?: React.ReactNode;
} & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...props}
      className={cn(
        "flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12px] font-semibold transition-colors disabled:opacity-50 cursor-pointer",
        variant === "primary"
          ? "bg-signal-400 text-signal-ink font-bold shadow-xs hover:bg-signal-500"
          : "border border-brand-200 bg-surface-2 text-brand-700 hover:bg-surface-3 hover:text-brand-950",
        props.className,
      )}
    >
      {icon}
      {children}
    </button>
  );
}

export function Kpi({
  label,
  value,
  delta,
  deltaSuffix = "",
  deltaGood = "up",
  sub,
  tone = "default",
  domain,
  meter,
  trend,
  aside,
}: {
  label: string;
  value: string;
  delta?: number | null;
  deltaSuffix?: string;
  /** Which direction is an improvement. Issues going up is not good news. */
  deltaGood?: "up" | "down";
  sub?: React.ReactNode;
  tone?: "default" | "danger" | "good" | "warn" | "info";
  /** Data family used to tint neutral KPI cards consistently across the platform. */
  domain?: "health" | "search" | "traffic" | "ai";
  /** 0-100. Draws the value as a proportion beneath it. */
  meter?: number | null;
  /** Real historical values, oldest first. Two points minimum, or no line. */
  trend?: number[] | null;
  /** Rendered to the right of the value — a Pill, a trend, a unit. */
  aside?: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "platform-data-card flex flex-col rounded-2xl border p-4 shadow-2xs",
        tone === "danger" && "border-error-200/80 bg-error-50/50",
        tone === "warn" && "border-warning-200/80 bg-warning-50/50",
        tone === "good" && "border-success-200/80 bg-success-50/50",
        tone === "info" && "border-accent-200/80 bg-accent-50/50",
        tone === "default" && "border-brand-200 bg-surface-1",
      )}
      data-tone={tone}
      data-kpi={tone === "default" ? domain : undefined}
    >
      <p className="text-[10px] font-semibold uppercase tracking-[0.07em] text-brand-400">{label}</p>
      <div className="mt-1.5 flex items-baseline gap-2">
        <span
          className={cn(
            "font-mono text-[24px] font-bold tracking-[-0.02em]",
            tone === "danger"
              ? "text-error-600"
              : tone === "warn"
                ? "text-warning-700"
                : tone === "good"
                  ? "text-success-600"
                  : tone === "info"
                    ? "text-accent-700"
                    : "text-brand-950",
          )}
        >
          {value}
        </span>
        {delta != null && (
          <span
            className={cn(
              "font-mono text-[12px] font-medium",
              (deltaGood === "up" ? delta >= 0 : delta <= 0) ? "text-success-600" : "text-error-600",
            )}
          >
            {delta >= 0 ? "+" : ""}
            {delta}
            {deltaSuffix}
          </span>
        )}
        {aside}
      </div>
      {meter != null && (
        <div className="mt-2.5" role="progressbar" aria-label={typeof label === "string" ? label : "Progress"} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.max(0, meter))}>
          <MeterBar value={meter} tone={meter >= 70 ? "good" : "accent"} width="100%" />
        </div>
      )}
      {/* One reading is not a trend. Below two points the line would be a
          flat stub that implies a history the client does not have. */}
      {trend != null && trend.length >= 2 && (
        <div className="mt-2 -mb-0.5">
          <Sparkline values={trend} width={96} height={20} />
        </div>
      )}
      {sub && <p className="mt-1.5 text-[11px] text-brand-500">{sub}</p>}
    </div>
  );
}

export function Panel({
  title,
  subtitle,
  actions,
  children,
  padded = false,
  className,
}: {
  title?: string;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
  padded?: boolean;
  className?: string;
}) {
  return (
    <div className={`overflow-hidden rounded-2xl border border-brand-200 bg-surface-1 shadow-2xs ${className ?? ""}`}>
      {title && (
        <div
          className="flex flex-wrap items-baseline justify-between gap-2 border-b border-brand-200/80 px-4 py-3"
        >
          <div>
            <h2 className="text-[13px] font-semibold text-brand-950">{title}</h2>
            {subtitle && <p className="mt-0.5 text-[11px] text-brand-400">{subtitle}</p>}
          </div>
          {actions}
        </div>
      )}
      <div className={padded ? "p-4" : undefined}>{children}</div>
    </div>
  );
}

/**
 * Segmented control used for the design's page-level tabs.
 *
 * Every module routes its page-level tabs through here. Nine pages used to
 * hand-roll an underlined bar instead, in two variants that disagreed about
 * which colour marks the active tab, so the same control changed appearance
 * as you moved through the nav.
 */
export function Tabs<T extends string>({
  tabs,
  active,
  onChange,
}: {
  tabs: { id: T; label: string; tag?: string; icon?: React.ElementType }[];
  active: T;
  onChange: (id: T) => void;
}) {
  return (
    <div
      role="tablist"
      className="-mx-1 flex flex-nowrap gap-1.5 overflow-x-auto px-1 pb-1 sm:flex-wrap sm:overflow-visible"
    >
      {tabs.map((tab) => {
        const isActive = active === tab.id;
        const Icon = tab.icon;
        return (
          <button
            key={tab.id}
            role="tab"
            type="button"
            aria-selected={isActive}
            onClick={() => onChange(tab.id)}
            className={cn(
              "flex shrink-0 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12px] font-medium whitespace-nowrap transition-colors cursor-pointer",
              isActive
                ? "border-signal-400 bg-signal-400 font-bold text-signal-ink shadow-xs"
                : "border-brand-200/80 bg-surface-1 text-brand-600 hover:bg-surface-2 hover:text-brand-950",
            )}
          >
            {Icon && <Icon size={13} className={isActive ? "text-signal-ink" : "text-brand-400"} />}
            {tab.label}
            {tab.tag && (
              <span
                className={cn(
                  "rounded-full px-[5px] py-px font-mono text-[9.5px] font-semibold",
                  isActive ? "bg-signal-ink/15 text-signal-ink" : "bg-brand-100 text-brand-500",
                )}
              >
                {tab.tag}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Transient result of an action the user just took. Three pages each had their
 * own copy of this in raw emerald, which is off-palette and was the only green
 * in the app that ignored the success tokens.
 */
export function StatusNote({ children, tone = "good" }: { children: React.ReactNode; tone?: "good" | "warn" | "info" | "bad" }) {
  return (
    <div
      className={cn(
        "rounded-xl border px-4 py-2.5 text-[12px]",
        tone === "good"
          ? "border-success-200 bg-success-50 text-success-700"
          : tone === "warn"
            ? "border-warning-200 bg-warning-50 text-warning-700"
            : tone === "info"
              ? "border-accent-200 bg-accent-50 text-accent-700"
              : "border-error-200 bg-error-50 text-error-700",
      )}
    >
      {children}
    </div>
  );
}

export function Pill({
  children,
  tone = "default",
  dot = false,
}: {
  children: React.ReactNode;
  tone?: "default" | "good" | "bad" | "warn" | "info";
  dot?: boolean;
}) {
  const styles = {
    default: "border-brand-200/90 bg-brand-50 text-brand-700",
    good: "border-success-200/90 bg-success-50 text-success-700",
    bad: "border-error-200/90 bg-error-50 text-error-700",
    warn: "border-warning-200/90 bg-warning-50 text-warning-700",
    info: "border-accent-200/90 bg-accent-50 text-accent-700",
  }[tone];
  const dotColor = {
    default: "bg-brand-400",
    good: "bg-success-500",
    bad: "bg-error-500",
    warn: "bg-warning-500",
    info: "bg-accent-500",
  }[tone];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 font-mono text-[10.5px] font-semibold leading-4 whitespace-nowrap tabular-nums",
        styles,
      )}
    >
      {dot && <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", dotColor)} aria-hidden="true" />}
      {children}
    </span>
  );
}

/* ── table primitives ───────────────────────────────────────────── */

export function Table({ children, minWidth = 800 }: { children: React.ReactNode; minWidth?: number }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full" style={{ minWidth }}>
        {children}
      </table>
    </div>
  );
}

export function Th({
  children,
  align = "left",
  onClick,
  sorted,
}: {
  children: React.ReactNode;
  align?: "left" | "right";
  onClick?: () => void;
  sorted?: "asc" | "desc" | null;
}) {
  return (
    <th
      onClick={onClick}
      className={cn(
        "border-b border-brand-200/80 px-4 py-2.5 text-[10px] font-semibold uppercase tracking-[0.06em] text-brand-400",
        align === "right" ? "text-right" : "text-left",
        onClick && "cursor-pointer select-none hover:text-brand-600",
      )}
    >
      {children}
      {sorted && <span className="ml-1">{sorted === "desc" ? "↓" : "↑"}</span>}
    </th>
  );
}

export function Td({
  children,
  align = "left",
  className,
  colSpan,
}: {
  children: React.ReactNode;
  align?: "left" | "right";
  className?: string;
  colSpan?: number;
}) {
  return (
    <td colSpan={colSpan} className={cn("px-4 py-3 align-middle", align === "right" ? "text-right" : "text-left", className)}>
      {children}
    </td>
  );
}

export function Tr({ children, className, ...props }: React.HTMLAttributes<HTMLTableRowElement>) {
  return (
    <tr {...props} className={cn("border-b border-brand-200/60 transition-colors last:border-0 hover:bg-surface-2/60", className)}>
      {children}
    </tr>
  );
}

export function Mono({ children, tone }: { children: React.ReactNode; tone?: "good" | "bad" | "soft" }) {
  return (
    <span
      className={cn(
        "font-mono text-[12px]",
        tone === "good" ? "text-success-600" : tone === "bad" ? "text-error-600" : tone === "soft" ? "text-brand-400" : "text-brand-700",
      )}
    >
      {children}
    </span>
  );
}

/** Horizontal proportion bar used across the citation and share views. */
export function MeterBar({ value, tone = "accent", width = 64 }: { value: number; tone?: "accent" | "good"; width?: number | string }) {
  return (
    <div className="h-1.5 overflow-hidden rounded-full bg-brand-100" style={{ width }}>
      <div
        className="h-full rounded-full transition-all duration-500 ease-out"
        style={{ width: `${Math.max(0, Math.min(100, value))}%`, background: `var(--color-${tone === "good" ? "success" : "accent"}-600)` }}
      />
    </div>
  );
}

/** Inline sparkline — subtle fill + endpoint marker, no chart library for a 12-point series. */
export function Sparkline({ values, width = 68, height = 22 }: { values: number[]; width?: number; height?: number }) {
  if (values.length < 2) return <span className="text-[11px] text-brand-300">—</span>;

  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const padY = 2;
  const innerH = Math.max(4, height - padY * 2);
  const coords = values.map((v, i) => ({
    x: (i / (values.length - 1)) * width,
    y: padY + innerH - ((v - min) / span) * innerH,
  }));
  const linePoints = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
  const areaPoints = `0,${height} ${linePoints} ${width},${height}`;
  const isUp = values[values.length - 1] >= values[0];
  const tone = isUp ? "success" : "error";
  const last = coords[coords.length - 1];

  return (
    <svg width={width} height={height} className="overflow-visible" aria-hidden="true">
      <polygon
        points={areaPoints}
        fill={`var(--color-${tone}-500)`}
        fillOpacity={0.12}
      />
      <polyline
        points={linePoints}
        fill="none"
        stroke={`var(--color-${tone}-600)`}
        strokeWidth={1.6}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx={last.x} cy={last.y} r={2} fill={`var(--color-${tone}-600)`} />
    </svg>
  );
}

export function relativeTime(iso: string | null | undefined): string {
  if (!iso) return "never";
  const mins = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 60) return `${Math.max(1, mins)}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}
