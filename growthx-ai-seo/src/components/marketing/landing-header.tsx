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
  { label: "Product", href: "/#showcase" },
  { label: "Workflow", href: "/#how-it-works" },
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
        "fixed top-0 inset-x-0 z-50 border-b transition-all duration-200 pt-[env(safe-area-inset-top,0px)]",
        scrolled || isPricing || mobileOpen
          ? "bg-surface-1/92 backdrop-blur-xl border-brand-200/90 shadow-2xs"
          : "bg-surface-1/75 backdrop-blur-md border-transparent",
      )}
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <div className="flex h-16 items-center justify-between gap-4">
          {/* Brand Wordmark */}
          <Link
            href="/"
            aria-current={pathname === "/" ? "page" : undefined}
            className="flex items-center gap-2.5 shrink-0 group"
          >
            <span
              aria-hidden="true"
              className="flex h-7 w-7 items-center justify-center rounded-lg bg-brand-950 font-mono text-xs font-bold text-surface-1 shadow-2xs transition-transform group-hover:scale-105"
            >
              R
            </span>
            <span className="text-[16px] font-bold tracking-[-0.02em] text-brand-950">
              Reigel
            </span>
            <span className="hidden sm:inline-flex items-center rounded-full border border-primary-200 bg-primary-50 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-primary-700">
              AI SEO
            </span>
          </Link>

          {/* Primary Navigation */}
          <nav aria-label="Primary" className="hidden lg:flex items-center gap-0.5">
            {NAV_LINKS.map((item) => (
              <Link
                key={item.label}
                href={item.href}
                className="inline-flex h-9 items-center rounded-lg px-3 text-[13.5px] font-medium text-brand-500 transition-colors hover:bg-surface-2 hover:text-brand-950"
              >
                {item.label}
              </Link>
            ))}
            <Link
              href="/pricing"
              aria-current={isPricing ? "page" : undefined}
              className={cn(
                "inline-flex h-9 items-center rounded-lg px-3 text-[13.5px] font-medium transition-colors",
                isPricing
                  ? "bg-surface-2 text-brand-950 font-semibold"
                  : "text-brand-500 hover:bg-surface-2 hover:text-brand-950",
              )}
            >
              Pricing
            </Link>
          </nav>

          {/* Right Controls */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
              className="hidden sm:inline-flex h-9 w-9 items-center justify-center rounded-lg border border-brand-200/80 bg-surface-1 text-brand-500 transition-colors hover:bg-surface-2 hover:text-brand-950 cursor-pointer"
            >
              {isDark ? <Sun size={15} aria-hidden="true" /> : <Moon size={15} aria-hidden="true" />}
            </button>

            {signedIn ? (
              <Link
                href="/dashboard"
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand-950 px-4 text-[13px] font-semibold text-surface-1 shadow-2xs transition-colors hover:bg-brand-800 whitespace-nowrap"
              >
                <span>Dashboard</span>
                <ArrowRight size={13} aria-hidden="true" />
              </Link>
            ) : (
              <>
                <Link
                  href="/login"
                  className="hidden sm:inline-flex h-9 items-center rounded-lg px-3 text-[13px] font-medium text-brand-600 transition-colors hover:bg-surface-2 hover:text-brand-950"
                >
                  Sign in
                </Link>
                <Link
                  href="/login?mode=signup"
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand-950 px-4 text-[13px] font-semibold text-surface-1 shadow-2xs transition-colors hover:bg-brand-800 whitespace-nowrap"
                >
                  <span>Start free</span>
                  <ArrowRight size={13} aria-hidden="true" />
                </Link>
              </>
            )}

            <button
              type="button"
              aria-expanded={mobileOpen}
              aria-controls={menuId}
              aria-label={mobileOpen ? "Close menu" : "Open menu"}
              onClick={() => setMobileOpen((prev) => !prev)}
              className="inline-flex lg:hidden h-9 w-9 items-center justify-center rounded-lg border border-brand-200 bg-surface-1 text-brand-700 hover:bg-surface-2 cursor-pointer"
            >
              {mobileOpen ? <X size={17} /> : <Menu size={17} />}
            </button>
          </div>
        </div>
      </div>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div
          id={menuId}
          className="lg:hidden border-t border-brand-200 bg-surface-1 px-4 py-4 space-y-1 shadow-lg"
        >
          {NAV_LINKS.map((item) => (
            <Link
              key={item.label}
              href={item.href}
              onClick={() => setMobileOpen(false)}
              className="block rounded-lg px-3 py-2.5 text-sm font-medium text-brand-700 hover:bg-surface-2 hover:text-brand-950"
            >
              {item.label}
            </Link>
          ))}
          <Link
            href="/pricing"
            onClick={() => setMobileOpen(false)}
            className="block rounded-lg px-3 py-2.5 text-sm font-medium text-brand-700 hover:bg-surface-2 hover:text-brand-950"
          >
            Pricing
          </Link>
          {!signedIn && (
            <Link
              href="/login"
              onClick={() => setMobileOpen(false)}
              className="block rounded-lg px-3 py-2.5 text-sm font-medium text-brand-700 hover:bg-surface-2 hover:text-brand-950"
            >
              Sign in
            </Link>
          )}
        </div>
      )}
    </header>
  );
}
