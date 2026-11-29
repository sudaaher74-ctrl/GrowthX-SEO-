"use client";

import { useEffect, useId, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu, X, ArrowRight, Sun, Moon } from "lucide-react";
import { auth, subscribeToAuthChange } from "@/lib/api-client";
import { useTheme } from "@/hooks/use-theme";
import { cn } from "@/lib/utils";

const NAV_LINKS = [
  { label: "Capabilities", href: "/#capabilities" },
  { label: "Live preview", href: "/#showcase" },
  { label: "How it works", href: "/#how-it-works" },
  { label: "Compare", href: "/#compare" },
  { label: "FAQ", href: "/#faq" },
];

export function LandingHeader() {
  const pathname = usePathname();
  const menuId = useId();
  const [scrolled, setScrolled] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const { isDark, toggleTheme } = useTheme();

  const signedIn = useSyncExternalStore(
    subscribeToAuthChange,
    () => auth.isAuthenticated(),
    () => false,
  );

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileOpen]);

  const isPricing = pathname === "/pricing";

  return (
    <header
      className={cn(
        "fixed top-0 inset-x-0 z-50 border-b transition-colors duration-200 pt-[env(safe-area-inset-top,0px)]",
        scrolled || isPricing || mobileOpen
          ? "bg-surface-1/95 backdrop-blur-md border-brand-200 shadow-2xs"
          : "bg-surface-1/85 backdrop-blur-md border-brand-200/70",
      )}
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <div className="flex min-h-16 items-center justify-between gap-3">
          {/* Brand Wordmark */}
          <Link
            href="/"
            aria-current={pathname === "/" ? "page" : undefined}
            className="flex min-h-11 items-center gap-2.5 shrink-0"
          >
            <span
              aria-hidden="true"
              className="flex h-7 w-7 items-center justify-center rounded-lg bg-signal-400 font-mono text-xs font-extrabold text-signal-ink shadow-2xs"
            >
              R
            </span>
            <span className="text-[17px] font-extrabold tracking-tight text-brand-950">
              Reigel
            </span>
          </Link>

          {/* Primary Navigation (Single semantic nav landmark) */}
          <nav aria-label="Primary" className="hidden lg:flex items-center gap-1">
            {NAV_LINKS.map((item) => (
              <Link
                key={item.label}
                href={item.href}
                className="inline-flex min-h-10 items-center rounded-lg px-3 py-1.5 text-[13.5px] font-medium text-brand-600 transition-colors hover:bg-surface-2 hover:text-brand-950"
              >
                {item.label}
              </Link>
            ))}
            <Link
              href="/pricing"
              aria-current={isPricing ? "page" : undefined}
              className={cn(
                "inline-flex min-h-10 items-center rounded-lg px-3 py-1.5 text-[13.5px] font-medium transition-colors",
                isPricing
                  ? "bg-surface-2 text-brand-950 font-semibold underline decoration-signal-400 decoration-2 underline-offset-4"
                  : "text-brand-600 hover:bg-surface-2 hover:text-brand-950",
              )}
            >
              Pricing
            </Link>
          </nav>

          {/* Right Controls — Primary CTA ALWAYS visible on mobile & desktop */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
              className="hidden sm:inline-flex h-10 w-10 items-center justify-center rounded-full border border-brand-200 bg-surface-1 text-brand-600 transition-colors hover:bg-surface-2 hover:text-brand-950 cursor-pointer"
            >
              {isDark ? <Sun size={15} aria-hidden="true" /> : <Moon size={15} aria-hidden="true" />}
            </button>

            {signedIn ? (
              <Link
                href="/dashboard"
                className="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-signal-400 px-3.5 sm:px-4 py-2 text-xs sm:text-[13px] font-bold text-signal-ink shadow-2xs transition-colors hover:bg-signal-500 whitespace-nowrap"
              >
                <span>Dashboard</span>
                <ArrowRight size={13} aria-hidden="true" />
              </Link>
            ) : (
              <>
                <Link
                  href="/login"
                  className="hidden sm:inline-flex min-h-10 items-center justify-center rounded-full px-3.5 py-2 text-[13px] font-semibold text-brand-700 transition-colors hover:bg-surface-2 hover:text-brand-950 whitespace-nowrap"
                >
                  Log in
                </Link>
                <Link
                  href="/login?mode=signup"
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-signal-400 px-3.5 sm:px-4 py-2 text-xs sm:text-[13px] font-bold text-signal-ink shadow-2xs transition-colors hover:bg-signal-500 whitespace-nowrap"
                >
                  <span>Free audit</span>
                  <ArrowRight size={13} aria-hidden="true" />
                </Link>
              </>
            )}

            <button
              type="button"
              onClick={() => setMobileOpen((o) => !o)}
              aria-expanded={mobileOpen}
              aria-controls={menuId}
              aria-label={mobileOpen ? "Close navigation menu" : "Open navigation menu"}
              className="lg:hidden inline-flex h-11 w-11 items-center justify-center rounded-xl border border-brand-200 bg-surface-1 text-brand-800 transition-colors hover:bg-surface-2 cursor-pointer"
            >
              {mobileOpen ? <X size={19} aria-hidden="true" /> : <Menu size={19} aria-hidden="true" />}
            </button>
          </div>
        </div>
      </div>

      {/* Mobile Navigation Drawer */}
      {mobileOpen && (
        <div
          id={menuId}
          className="lg:hidden border-t border-brand-200 bg-surface-1 px-4 pb-[max(1.25rem,env(safe-area-inset-bottom,0px))] pt-3 shadow-xl max-h-[calc(100dvh-4.25rem)] overflow-y-auto"
        >
          <nav aria-label="Mobile navigation" className="space-y-1">
            {NAV_LINKS.map((item) => (
              <Link
                key={item.label}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                className="flex min-h-11 items-center rounded-xl px-3.5 py-2.5 text-[15px] font-medium text-brand-800 transition-colors hover:bg-surface-2 hover:text-brand-950"
              >
                {item.label}
              </Link>
            ))}
            <Link
              href="/pricing"
              aria-current={isPricing ? "page" : undefined}
              onClick={() => setMobileOpen(false)}
              className={cn(
                "flex min-h-11 items-center rounded-xl px-3.5 py-2.5 text-[15px] font-medium transition-colors",
                isPricing
                  ? "bg-surface-2 text-brand-950 font-semibold"
                  : "text-brand-800 hover:bg-surface-2 hover:text-brand-950",
              )}
            >
              Pricing
            </Link>
          </nav>

          <div className="mt-3 flex items-center justify-between border-t border-brand-200 pt-3 px-1">
            <span className="text-xs font-medium text-brand-500">Theme</span>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
              className="inline-flex min-h-10 items-center gap-2 rounded-full border border-brand-200 bg-surface-2 px-3.5 py-1.5 text-xs font-semibold text-brand-800 cursor-pointer"
            >
              {isDark ? <Sun size={14} aria-hidden="true" /> : <Moon size={14} aria-hidden="true" />}
              <span>{isDark ? "Light mode" : "Dark mode"}</span>
            </button>
          </div>

          {!signedIn && (
            <div className="mt-3 grid grid-cols-2 gap-2 pt-2">
              <Link
                href="/login"
                onClick={() => setMobileOpen(false)}
                className="inline-flex min-h-11 items-center justify-center rounded-xl border border-brand-200 bg-surface-2 text-sm font-semibold text-brand-950"
              >
                Log in
              </Link>
              <Link
                href="/login?mode=signup"
                onClick={() => setMobileOpen(false)}
                className="inline-flex min-h-11 items-center justify-center rounded-xl bg-signal-400 text-sm font-bold text-signal-ink"
              >
                Start free audit
              </Link>
            </div>
          )}
        </div>
      )}
    </header>
  );
}
