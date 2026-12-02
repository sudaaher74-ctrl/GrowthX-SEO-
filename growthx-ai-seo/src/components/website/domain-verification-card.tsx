"use client";

import { useEffect, useState } from "react";
import { Check, Copy, Loader2, ShieldCheck } from "lucide-react";
import { api } from "@/lib/api-client";
import { cn } from "@/lib/utils";

type Method = "meta" | "dns";

/**
 * Inline ownership check shown when an audit is blocked because the domain is
 * not yet verified for this workspace. Every customer must prove they own a
 * site before Reigel crawls it, so one account can never audit someone else's
 * website. Two plain options: paste a meta tag, or add a DNS TXT record.
 */
export function DomainVerificationCard({
  domain,
  projectId,
  onVerified,
  onDismiss,
}: {
  domain: string;
  projectId?: string | null;
  onVerified: () => void;
  onDismiss?: () => void;
}) {
  const [websiteId, setWebsiteId] = useState<string | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [method, setMethod] = useState<Method>("meta");
  const [checking, setChecking] = useState(false);
  const [checkMessage, setCheckMessage] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .registerWebsite(`https://${domain}`, domain, projectId ?? undefined)
      .then((res) => {
        if (cancelled) return;
        setWebsiteId(res.id);
        setToken(res.verificationToken);
      })
      .catch((err) => {
        if (!cancelled) setLoadError(err instanceof Error ? err.message : "Could not load your verification code.");
      });
    return () => {
      cancelled = true;
    };
  }, [domain, projectId]);

  const metaTag = token ? `<meta name="growthx-verification" content="${token}" />` : "";

  const copy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      window.setTimeout(() => setCopied((c) => (c === key ? null : c)), 2000);
    } catch {
      // clipboard unavailable
    }
  };

  const handleCheck = async () => {
    if (!websiteId) return;
    setChecking(true);
    setCheckMessage(null);
    try {
      const res = await api.verifyWebsite(websiteId);
      if (res.isVerified) {
        onVerified();
      } else {
        setCheckMessage(
          method === "dns"
            ? "We couldn't find the TXT record yet. DNS changes can take 5–30 minutes — try again shortly."
            : "We couldn't find the tag on your homepage yet. Make sure it's published inside <head>, then try again.",
        );
      }
    } catch (err) {
      setCheckMessage(err instanceof Error ? err.message : "Verification check failed. Please try again.");
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="rounded-2xl border border-warning-200 bg-surface-1 p-5 shadow-2xs space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-warning-50 text-warning-700">
            <ShieldCheck size={17} />
          </span>
          <div>
            <h3 className="text-sm font-bold text-brand-950">Confirm you own {domain}</h3>
            <p className="mt-0.5 text-xs text-brand-500">
              For security, every workspace must prove ownership once before we audit a website. Pick one option below — it
              takes about 2 minutes.
            </p>
          </div>
        </div>
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            className="text-xs font-semibold text-brand-500 hover:text-brand-900 cursor-pointer"
          >
            Later
          </button>
        )}
      </div>

      {loadError ? (
        <p className="text-xs font-medium text-error-600">{loadError}</p>
      ) : !token ? (
        <div className="flex items-center gap-2 text-xs text-brand-500">
          <Loader2 size={13} className="animate-spin" />
          Preparing your verification code…
        </div>
      ) : (
        <>
          <div className="inline-flex items-center gap-1 rounded-xl border border-brand-200 bg-surface-2 p-1 text-xs">
            {(
              [
                { id: "meta", label: "Add a meta tag (easiest)" },
                { id: "dns", label: "Add a DNS TXT record" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setMethod(opt.id);
                  setCheckMessage(null);
                }}
                className={cn(
                  "rounded-lg px-3 py-1 font-semibold transition cursor-pointer",
                  method === opt.id ? "bg-surface-1 text-brand-950 shadow-xs" : "text-brand-500 hover:text-brand-950",
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {method === "meta" ? (
            <div className="space-y-2">
              <p className="text-xs text-brand-600">
                Paste this tag inside the <code className="font-mono">&lt;head&gt;</code> of your homepage (WordPress: a
                header-code plugin; Shopify: <span className="font-medium">theme.liquid</span>; Next.js:{" "}
                <span className="font-medium">layout metadata</span>), publish, then click Check.
              </p>
              <CopyRow value={metaTag} copied={copied === "meta"} onCopy={() => copy(metaTag, "meta")} />
            </div>
          ) : (
            <div className="space-y-2">
              <p className="text-xs text-brand-600">
                In your domain provider (GoDaddy, Cloudflare, Hostinger…), add a <span className="font-medium">TXT</span>{" "}
                record, save, then click Check.
              </p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <div className="rounded-xl border border-brand-200 bg-surface-2 px-3 py-2">
                  <p className="text-[10.5px] font-semibold uppercase tracking-wider text-brand-400">Type</p>
                  <p className="font-mono text-xs font-bold text-brand-950">TXT</p>
                </div>
                <div className="rounded-xl border border-brand-200 bg-surface-2 px-3 py-2 sm:col-span-2">
                  <p className="text-[10.5px] font-semibold uppercase tracking-wider text-brand-400">Host / Name</p>
                  <p className="font-mono text-xs font-bold text-brand-950">@ (root of {domain})</p>
                </div>
              </div>
              <CopyRow value={token} copied={copied === "dns"} onCopy={() => copy(token, "dns")} />
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3 border-t border-brand-100 pt-3">
            <button
              type="button"
              onClick={handleCheck}
              disabled={checking || !websiteId}
              className="inline-flex items-center gap-1.5 rounded-full bg-signal-400 px-4 py-1.5 text-xs font-bold text-signal-ink hover:bg-signal-500 disabled:opacity-50 transition cursor-pointer"
            >
              {checking ? <Loader2 size={13} className="animate-spin" /> : <ShieldCheck size={13} />}
              <span>{checking ? "Checking…" : "Check & start audit"}</span>
            </button>
            {checkMessage && <p className="text-xs font-medium text-warning-700">{checkMessage}</p>}
          </div>
        </>
      )}
    </div>
  );
}

function CopyRow({ value, copied, onCopy }: { value: string; copied: boolean; onCopy: () => void }) {
  return (
    <div className="flex items-center gap-2 rounded-xl border border-brand-200 bg-surface-2 px-3 py-2">
      <code className="min-w-0 flex-1 truncate font-mono text-[11.5px] text-brand-950">{value}</code>
      <button
        type="button"
        onClick={onCopy}
        className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-brand-200 bg-surface-1 px-2.5 py-1 text-[11px] font-semibold text-brand-700 hover:bg-brand-100/70 cursor-pointer"
      >
        {copied ? <Check size={11} className="text-success-600" /> : <Copy size={11} />}
        <span>{copied ? "Copied" : "Copy"}</span>
      </button>
    </div>
  );
}
