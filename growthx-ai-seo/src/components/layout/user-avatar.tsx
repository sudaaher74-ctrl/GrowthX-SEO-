"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

export function UserAvatar({
  photoUrl,
  initials,
  size = 32,
  showStatus = false,
  className,
}: {
  photoUrl?: string | null;
  initials: string;
  size?: number;
  showStatus?: boolean;
  className?: string;
}) {
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => {
    setImageFailed(false);
  }, [photoUrl]);

  return (
    <span
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-signal-400 font-mono font-black text-signal-ink shadow-xs",
        className,
      )}
      style={{ width: size, height: size }}
    >
      {photoUrl && !imageFailed ? (
        <img
          src={photoUrl}
          alt=""
          width={size}
          height={size}
          loading="lazy"
          referrerPolicy="no-referrer"
          className="absolute inset-0 h-full w-full object-cover"
          onError={() => setImageFailed(true)}
        />
      ) : (
        <span className="text-[10.5px]">{initials}</span>
      )}
      {showStatus && (
        <span className="absolute bottom-0 right-0 h-2 w-2 rounded-full bg-success-500 ring-2 ring-surface-1" />
      )}
    </span>
  );
}
