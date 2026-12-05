"use client";

import { useState } from "react";
import Image from "next/image";
import { cn } from "@/lib/utils";

function getFaviconUrl(domain?: string | null): string | null {
  if (!domain?.trim()) return null;
  try {
    const url = new URL(domain.includes("://") ? domain : `https://${domain}`);
    if (!url.hostname.includes(".")) return null;
    return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(url.hostname)}&sz=64`;
  } catch {
    return null;
  }
}

function getInitials(name: string): string {
  return name.trim().split(/[\s.-]+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("") || "?";
}

/** A company's site favicon with a stable initials fallback when no logo is available. */
export function DomainLogo({
  domain,
  name,
  size = 32,
  className,
}: {
  domain?: string | null;
  name: string;
  size?: number;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  const src = getFaviconUrl(domain);
  const showFallback = !src || failed;

  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-flex shrink-0 items-center justify-center overflow-hidden rounded-lg border border-brand-200 bg-surface-1 text-[10px] font-semibold text-brand-600",
        className,
      )}
      style={{ width: size, height: size }}
    >
      {showFallback ? (
        getInitials(name)
      ) : (
        <Image
          src={src}
          alt=""
          width={size}
          height={size}
          unoptimized
          loading="lazy"
          decoding="async"
          className="h-full w-full object-contain p-1"
          onError={() => setFailed(true)}
        />
      )}
    </span>
  );
}
