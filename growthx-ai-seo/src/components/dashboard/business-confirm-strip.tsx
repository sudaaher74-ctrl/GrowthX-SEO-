"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Loader2, Plus, X } from "lucide-react";
import { api } from "@/lib/api-client";

/**
 * Quiet, single-line dashboard strip shown ONLY once after a website audit
 * extracts the business profile and before the owner confirms it.
 *
 * Clicking "Looks right" marks the profile confirmed and removes the strip
 * permanently. Clicking "Edit" opens a compact inline editor right in place
 * (no modals, no extra tabs).
 */
export function BusinessConfirmStrip({ projectId }: { projectId: string | null | undefined }) {
  const qc = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [dismissedFor, setDismissedFor] = useState<string | null>(null);
  const [offerings, setOfferings] = useState<string[]>([]);
  const [newOffering, setNewOffering] = useState("");
  const [areasText, setAreasText] = useState("");
  const [summaryText, setSummaryText] = useState("");

  const profileQuery = useQuery({
    queryKey: ["business-profile", projectId],
    queryFn: () => api.getBusinessProfile(projectId!),
    enabled: Boolean(projectId),
    staleTime: 60_000,
    retry: false,
  });

  const invalidateRelated = () => {
    if (!projectId) return;
    for (const key of [
      "business-profile",
      "rival-advantages",
      "competitor-report-latest",
      "audit-report-latest",
      "google-improvement-report-latest",
      "visibility-insights",
    ]) {
      void qc.invalidateQueries({ queryKey: [key, projectId] });
    }
  };

  const confirmMutation = useMutation({
    mutationFn: (payload: {
      offerings: string[];
      serviceAreas: string[];
      city?: string;
      summary?: string;
    }) => api.updateBusinessProfile(projectId!, payload),
    onSuccess: () => {
      setEditing(false);
      invalidateRelated();
    },
  });

  const profile = profileQuery.data;
  if (!projectId || !profile || profile.confirmedByUser) return null;
  if (dismissedFor === projectId) return null;

  const detectedOfferings = (profile.offerings ?? []).filter(Boolean);
  const detectedAreas = Array.from(
    new Set([...(profile.serviceAreas ?? []), ...(profile.city ? [profile.city] : [])].filter(Boolean)),
  );

  if (detectedOfferings.length === 0 && detectedAreas.length === 0) return null;

  const offeringsPreview =
    detectedOfferings.length > 3
      ? `${detectedOfferings.slice(0, 3).join(", ")} +${detectedOfferings.length - 3} more`
      : detectedOfferings.join(", ");
  const areasPreview =
    detectedAreas.length > 3
      ? `${detectedAreas.slice(0, 3).join(", ")} +${detectedAreas.length - 3} more`
      : detectedAreas.join(", ");

  const openEditor = () => {
    setOfferings(detectedOfferings.slice(0, 12));
    setAreasText(detectedAreas.join(", "));
    setSummaryText(profile.summary ?? "");
    setNewOffering("");
    setEditing(true);
  };

  const addOffering = () => {
    const clean = newOffering.trim();
    if (!clean) return;
    if (!offerings.some((o) => o.toLowerCase() === clean.toLowerCase())) {
      setOfferings((prev) => [...prev, clean]);
    }
    setNewOffering("");
  };

  const handleConfirmAsIs = () => {
    confirmMutation.mutate({
      offerings: detectedOfferings,
      serviceAreas: detectedAreas,
      city: detectedAreas[0] || undefined,
      summary: profile.summary || undefined,
    });
  };

  const handleSaveEdited = () => {
    const areas = areasText
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    confirmMutation.mutate({
      offerings,
      serviceAreas: areas,
      city: areas[0] || undefined,
      summary: summaryText.trim() || undefined,
    });
  };

  return (
    <div className="rounded-xl border border-brand-200/80 bg-surface-1 px-4 py-2.5 text-[12px]">
      {!editing ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="min-w-0 flex-1 text-brand-600">
            <span>From your website, we see you </span>
            {offeringsPreview ? (
              <>
                <span>sell </span>
                <strong className="font-semibold text-brand-950">{offeringsPreview}</strong>
              </>
            ) : (
              <span>serve customers</span>
            )}
            {areasPreview ? (
              <>
                <span> in </span>
                <strong className="font-semibold text-brand-950">{areasPreview}</strong>
              </>
            ) : null}
            <span>. Confirm so every report focuses on your exact products.</span>
          </p>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={handleConfirmAsIs}
              disabled={confirmMutation.isPending}
              className="inline-flex items-center gap-1 rounded-lg bg-signal-400 px-2.5 py-1 text-[11.5px] font-bold text-signal-ink transition hover:bg-signal-500 disabled:opacity-50 cursor-pointer"
            >
              {confirmMutation.isPending ? (
                <Loader2 size={12} className="animate-spin" />
              ) : (
                <Check size={12} />
              )}
              <span>Looks right</span>
            </button>
            <button
              type="button"
              onClick={openEditor}
              disabled={confirmMutation.isPending}
              className="rounded-lg border border-brand-200 bg-surface-1 px-2.5 py-1 text-[11.5px] font-semibold text-brand-700 transition hover:bg-brand-50 hover:text-brand-950 cursor-pointer"
            >
              Edit
            </button>
            <button
              type="button"
              onClick={() => setDismissedFor(projectId)}
              aria-label="Dismiss business confirmation banner"
              className="p-1 text-brand-400 transition hover:text-brand-800 cursor-pointer"
            >
              <X size={13} />
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-3 py-1">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[12px] font-semibold text-brand-950">
              Confirm your products &amp; service areas
            </p>
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="text-[11.5px] font-medium text-brand-500 hover:text-brand-950 cursor-pointer"
            >
              Cancel
            </button>
          </div>

          <div className="space-y-1.5">
            <label className="block text-[11px] font-semibold text-brand-600">
              Products or services you actually sell
            </label>
            <div className="flex flex-wrap items-center gap-1.5">
              {offerings.map((item) => (
                <span
                  key={item}
                  className="inline-flex items-center gap-1 rounded-full border border-brand-200 bg-surface-2 px-2.5 py-0.5 text-[11px] font-medium text-brand-800"
                >
                  {item}
                  <button
                    type="button"
                    onClick={() => setOfferings((prev) => prev.filter((o) => o !== item))}
                    aria-label={`Remove ${item}`}
                    className="text-brand-400 hover:text-error-600 cursor-pointer"
                  >
                    <X size={11} />
                  </button>
                </span>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={newOffering}
                onChange={(e) => setNewOffering(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addOffering();
                  }
                }}
                placeholder="Add a product or service (e.g. Organic Coffee Beans)"
                className="flex-1 rounded-lg border border-brand-200 bg-surface-1 px-2.5 py-1.5 text-[12px] text-brand-950 placeholder:text-brand-400 focus:border-primary-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={addOffering}
                className="inline-flex items-center gap-1 rounded-lg border border-brand-200 bg-surface-2 px-2.5 py-1.5 text-[11.5px] font-semibold text-brand-700 hover:bg-brand-100 cursor-pointer"
              >
                <Plus size={12} />
                <span>Add</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-brand-600">
                Cities or neighborhoods you serve (comma-separated)
              </label>
              <input
                type="text"
                value={areasText}
                onChange={(e) => setAreasText(e.target.value)}
                placeholder="e.g. Austin, Round Rock, Cedar Park"
                className="w-full rounded-lg border border-brand-200 bg-surface-1 px-2.5 py-1.5 text-[12px] text-brand-950 placeholder:text-brand-400 focus:border-primary-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-brand-600">
                One-line description of your business
              </label>
              <input
                type="text"
                value={summaryText}
                onChange={(e) => setSummaryText(e.target.value)}
                placeholder="e.g. Small-batch roasted coffee delivered weekly"
                className="w-full rounded-lg border border-brand-200 bg-surface-1 px-2.5 py-1.5 text-[12px] text-brand-950 placeholder:text-brand-400 focus:border-primary-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={handleSaveEdited}
              disabled={confirmMutation.isPending}
              className="inline-flex items-center gap-1.5 rounded-lg bg-signal-400 px-3 py-1.5 text-[11.5px] font-bold text-signal-ink transition hover:bg-signal-500 disabled:opacity-50 cursor-pointer"
            >
              {confirmMutation.isPending ? (
                <Loader2 size={12} className="animate-spin" />
              ) : (
                <Check size={12} />
              )}
              <span>Save &amp; confirm</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
