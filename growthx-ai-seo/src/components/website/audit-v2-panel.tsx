"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, Flag, RefreshCw, ShieldAlert } from "lucide-react";
import { api } from "@/lib/api-client";
import { cn } from "@/lib/utils";

const BUSINESS_TYPES = [
  { id: "b2b_quote", label: "B2B Quote / Exporter" },
  { id: "ecommerce", label: "E-Commerce Store" },
  { id: "local_service", label: "Local Service" },
  { id: "saas", label: "SaaS / Software" },
  { id: "publisher", label: "Publisher / Blog" },
  { id: "lead_gen", label: "Lead Generation" },
  { id: "marketplace", label: "Marketplace" },
  { id: "portfolio", label: "Portfolio" },
] as const;

export function AuditV2Panel({ projectId }: { projectId: string }) {
  const queryClient = useQueryClient();
  const [role, setRole] = useState<"all" | "owner" | "marketer" | "developer">("all");
  const [copiedTicket, setCopiedTicket] = useState<string | null>(null);
  const [feedbackSent, setFeedbackSent] = useState<Record<string, string>>({});

  const profile = useQuery({
    queryKey: ["audit-v2-profile", projectId],
    queryFn: () => api.auditV2.profile(projectId),
    enabled: Boolean(projectId),
    retry: false,
  });

  const enabled = Boolean(profile.data?.auditV2Enabled);

  const report = useQuery({
    queryKey: ["audit-v2-report", projectId, role],
    queryFn: () => api.auditV2.report(projectId, role === "all" ? undefined : role),
    enabled: Boolean(projectId) && enabled,
    retry: false,
  });

  const diff = useQuery({
    queryKey: ["audit-v2-diff", projectId],
    queryFn: () => api.auditV2.reauditDiff(projectId),
    enabled: Boolean(projectId) && enabled,
    retry: false,
  });

  const overrideMutation = useMutation({
    mutationFn: (businessType: string | null) => api.auditV2.overrideProfile(projectId, businessType),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["audit-v2-profile", projectId] });
      void queryClient.invalidateQueries({ queryKey: ["audit-v2-report", projectId] });
    },
  });

  const feedbackMutation = useMutation({
    mutationFn: (payload: { issueType: string; feedbackKind: "not_applicable" | "wrong_finding" }) =>
      api.auditV2.submitFeedback(projectId, {
        ...payload,
        businessType: profile.data?.classification?.businessType,
      }),
    onSuccess: (_, vars) => {
      setFeedbackSent((prev) => ({ ...prev, [vars.issueType]: vars.feedbackKind }));
    },
  });

  if (!enabled) return null;

  const currentType = profile.data?.classification?.businessType ?? "lead_gen";
  const currentPlatform = profile.data?.classification?.platform ?? "custom";
  const cards: any[] = report.data?.solutionCards ?? [];

  async function handleCopyTickets(format: "github" | "jira" | "linear") {
    const res = await api.auditV2.tickets(projectId, format);
    const text = res.tickets.map((t) => `# ${t.title}\n\n${t.body}`).join("\n\n---\n\n");
    await navigator.clipboard.writeText(text);
    setCopiedTicket(format);
    setTimeout(() => setCopiedTicket(null), 2000);
  }

  return (
    <div className="rounded-xl border border-brand-200 bg-surface-1 p-5 shadow-card space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-brand-500">
            Audit V2 Accuracy Engine · {currentPlatform}
          </p>
          <h3 className="text-sm font-bold text-brand-950">
            Business Profile, Role Views, Re-Audit Diff &amp; Ticket Export
          </h3>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="text-xs font-semibold text-brand-700">
            Business Type:
            <select
              value={currentType}
              onChange={(e) => overrideMutation.mutate(e.target.value)}
              disabled={overrideMutation.isPending}
              className="ml-2 rounded-lg border border-brand-200 bg-surface-2 px-2.5 py-1 text-xs font-semibold text-brand-950"
            >
              {BUSINESS_TYPES.map((bt) => (
                <option key={bt.id} value={bt.id}>
                  {bt.label}
                </option>
              ))}
            </select>
          </label>
          {overrideMutation.isPending && <RefreshCw size={13} className="animate-spin text-brand-500" />}
        </div>
      </div>

      {/* Role switcher + Ticket exports */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-brand-200/70 pt-3">
        <div className="flex items-center gap-1 rounded-xl border border-brand-200 bg-surface-2 p-1 text-xs">
          {(["all", "owner", "marketer", "developer"] as const).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setRole(r)}
              className={cn(
                "rounded-lg px-2.5 py-1 font-semibold capitalize cursor-pointer",
                role === r ? "bg-signal-400 text-signal-ink font-bold" : "text-brand-600 hover:text-brand-950",
              )}
            >
              {r}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(["github", "jira", "linear"] as const).map((fmt) => (
            <button
              key={fmt}
              type="button"
              onClick={() => handleCopyTickets(fmt)}
              className="inline-flex items-center gap-1 rounded-lg border border-brand-200 bg-surface-2 px-2.5 py-1 text-xs font-semibold text-brand-800 hover:bg-brand-100 cursor-pointer"
            >
              {copiedTicket === fmt ? <Check size={12} className="text-success-600" /> : <Copy size={12} />}
              <span className="capitalize">{copiedTicket === fmt ? `Copied ${fmt}` : `Export ${fmt}`}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Re-audit Diff */}
      {diff.data && (
        <div className="grid grid-cols-3 gap-2.5 text-xs">
          <div className="rounded-lg border border-success-200 bg-success-50 px-3 py-2 text-success-800">
            Fixed since last crawl: <strong className="font-mono">{diff.data.fixed.length}</strong>
          </div>
          <div className="rounded-lg border border-warning-200 bg-warning-50 px-3 py-2 text-warning-800">
            Still broken: <strong className="font-mono">{diff.data.stillBroken.length}</strong>
          </div>
          <div className="rounded-lg border border-error-200 bg-error-50 px-3 py-2 text-error-800">
            New issues: <strong className="font-mono">{diff.data.newIssues.length}</strong>
          </div>
        </div>
      )}

      {/* Solution Cards with Feedback Buttons */}
      {cards.length > 0 && (
        <div className="space-y-2.5">
          {cards.slice(0, 10).map((c) => (
            <div key={c.issue_id} className="rounded-xl border border-brand-200/80 bg-surface-2/40 p-3.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-brand-950">
                  {c.title} ({c.affected_count} URLs)
                </span>
                <div className="flex items-center gap-1.5">
                  <span className="rounded-full border border-brand-200 bg-surface-1 px-2 py-0.5 text-[10px] font-bold text-brand-700">
                    {c.severity} · {c.evidence_tier}
                  </span>
                  {feedbackSent[c.issue_id] ? (
                    <span className="text-[10.5px] font-semibold text-success-700">
                      Feedback saved ({feedbackSent[c.issue_id].replace("_", " ")})
                    </span>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => feedbackMutation.mutate({ issueType: c.issue_id, feedbackKind: "not_applicable" })}
                        className="inline-flex items-center gap-1 rounded-md border border-brand-200 bg-surface-1 px-2 py-0.5 text-[10.5px] font-semibold text-brand-600 hover:bg-brand-100 cursor-pointer"
                      >
                        <ShieldAlert size={10} />
                        <span>Not applicable</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => feedbackMutation.mutate({ issueType: c.issue_id, feedbackKind: "wrong_finding" })}
                        className="inline-flex items-center gap-1 rounded-md border border-brand-200 bg-surface-1 px-2 py-0.5 text-[10.5px] font-semibold text-brand-600 hover:bg-brand-100 cursor-pointer"
                      >
                        <Flag size={10} />
                        <span>Wrong finding</span>
                      </button>
                    </>
                  )}
                </div>
              </div>
              <p className="text-xs text-brand-700">{c.how_to_fix?.summary}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
