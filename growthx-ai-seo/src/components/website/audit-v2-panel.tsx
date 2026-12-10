"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Copy, Download, FileSpreadsheet, Flag, RefreshCw, ShieldAlert } from "lucide-react";
import { api } from "@/lib/api-client";
import { cn } from "@/lib/utils";

const BUSINESS_TYPES = [
  { id: "b2b_quote", label: "B2B Quote / Exporter / Manufacturer" },
  { id: "ecommerce", label: "E-Commerce / Retail / Delivery" },
  { id: "local_service", label: "Local Business / Healthcare / Hospitality" },
  { id: "saas", label: "SaaS / Software Company" },
  { id: "publisher", label: "Publisher / News / Blog" },
  { id: "lead_gen", label: "Lead Gen / Interior / Agency / Services" },
  { id: "marketplace", label: "Marketplace / Directory / Booking" },
  { id: "portfolio", label: "Portfolio / Creative Studio" },
] as const;

const WORKFLOW_STATUSES = [
  { id: "OPEN", label: "Open" },
  { id: "IN_PROGRESS", label: "In progress" },
  { id: "NEEDS_VERIFICATION", label: "Needs verification" },
  { id: "INTENTIONALLY_ACCEPTED", label: "Intentionally accepted" },
  { id: "FIXED_AND_VERIFIED", label: "Fixed & verified" },
  { id: "REGRESSED", label: "Regressed" },
  { id: "UNABLE_TO_VERIFY", label: "Unable to verify" },
] as const;

type WorkflowStatusId = (typeof WORKFLOW_STATUSES)[number]["id"];

export function AuditV2Panel({ projectId }: { projectId: string }) {
  const queryClient = useQueryClient();
  const [role, setRole] = useState<"all" | "owner" | "marketer" | "developer">("all");
  const [copiedTicket, setCopiedTicket] = useState<string | null>(null);
  const [downloading, setDownloading] = useState<string | null>(null);
  const [feedbackSent, setFeedbackSent] = useState<Record<string, string>>({});
  const [statusMap, setStatusMap] = useState<Record<string, WorkflowStatusId>>({});
  const [verifyingId, setVerifyingId] = useState<string | null>(null);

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

  const workflows = useQuery({
    queryKey: ["audit-v2-workflows", projectId],
    queryFn: () => api.auditV2.workflows(projectId),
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

  const workflowStatusMutation = useMutation({
    mutationFn: (payload: { issueFingerprint: string; issueType: string; affectedUrl?: string | null; status: WorkflowStatusId }) =>
      api.auditV2.updateWorkflowStatus(projectId, payload),
    onSuccess: (_, vars) => {
      setStatusMap((prev) => ({ ...prev, [vars.issueFingerprint]: vars.status }));
      void queryClient.invalidateQueries({ queryKey: ["audit-v2-workflows", projectId] });
    },
  });

  const verifyFixMutation = useMutation({
    mutationFn: (payload: { issueFingerprint: string; issueType: string; affectedUrl: string; beforeEvidence?: unknown }) => {
      setVerifyingId(payload.issueFingerprint);
      return api.auditV2.verifyFix(projectId, payload);
    },
    onSettled: () => {
      setVerifyingId(null);
      void queryClient.invalidateQueries({ queryKey: ["audit-v2-workflows", projectId] });
    },
  });

  if (!enabled) return null;

  const currentType = profile.data?.classification?.businessType ?? "lead_gen";
  const currentPlatform =
    profile.data?.classification?.detailedPlatform ?? profile.data?.classification?.platform ?? "custom";
  const granularModel = profile.data?.classification?.granularBusinessModel ?? null;
  const cards: any[] = report.data?.solutionCards ?? [];
  const savedWorkflowByFp = new Map((workflows.data ?? []).map((w) => [w.issueFingerprint, w.status as WorkflowStatusId]));

  async function handleCopyTickets(format: "github" | "jira" | "linear") {
    const res = await api.auditV2.tickets(projectId, format);
    const text = res.tickets.map((t) => `# ${t.title}\n\n${t.body}`).join("\n\n---\n\n");
    await navigator.clipboard.writeText(text);
    setCopiedTicket(format);
    setTimeout(() => setCopiedTicket(null), 2000);
  }

  async function handleDownloadBlob(kind: "executive" | "developer" | "urls") {
    setDownloading(kind);
    try {
      const blob =
        kind === "urls"
          ? await api.auditV2.downloadUrlsCsv(projectId)
          : await api.auditV2.downloadPdf(projectId, kind);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download =
        kind === "urls"
          ? `reigel-affected-urls.csv`
          : `reigel-audit-${kind}-report.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } finally {
      setDownloading(null);
    }
  }

  return (
    <div className="rounded-xl border border-brand-200 bg-surface-1 p-5 shadow-card space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-brand-500">
            Reigel Enterprise Audit Engine · {currentPlatform}
            {granularModel ? ` · ${granularModel.replace(/_/g, " ")}` : ""}
          </p>
          <h3 className="text-sm font-bold text-brand-950">
            Business Intelligence, Role Views, Fix Verification &amp; Reports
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

      {/* Role switcher + Executive/Developer PDF + Full URLs CSV + Ticket exports */}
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
          <button
            type="button"
            disabled={downloading !== null}
            onClick={() => void handleDownloadBlob("executive")}
            className="inline-flex items-center gap-1 rounded-lg border border-brand-200 bg-surface-2 px-2.5 py-1 text-xs font-semibold text-brand-900 hover:bg-brand-100 cursor-pointer"
          >
            <Download size={12} />
            <span>{downloading === "executive" ? "Exporting..." : "Executive PDF"}</span>
          </button>
          <button
            type="button"
            disabled={downloading !== null}
            onClick={() => void handleDownloadBlob("developer")}
            className="inline-flex items-center gap-1 rounded-lg border border-brand-200 bg-surface-2 px-2.5 py-1 text-xs font-semibold text-brand-900 hover:bg-brand-100 cursor-pointer"
          >
            <Download size={12} />
            <span>{downloading === "developer" ? "Exporting..." : "Developer PDF"}</span>
          </button>
          <button
            type="button"
            disabled={downloading !== null}
            onClick={() => void handleDownloadBlob("urls")}
            className="inline-flex items-center gap-1 rounded-lg border border-brand-200 bg-surface-2 px-2.5 py-1 text-xs font-semibold text-brand-900 hover:bg-brand-100 cursor-pointer"
          >
            <FileSpreadsheet size={12} />
            <span>{downloading === "urls" ? "Exporting..." : "All URLs CSV"}</span>
          </button>
          {(["github", "jira", "linear"] as const).map((fmt) => (
            <button
              key={fmt}
              type="button"
              onClick={() => void handleCopyTickets(fmt)}
              className="inline-flex items-center gap-1 rounded-lg border border-brand-200 bg-surface-2 px-2.5 py-1 text-xs font-semibold text-brand-800 hover:bg-brand-100 cursor-pointer"
            >
              {copiedTicket === fmt ? <Check size={12} className="text-success-600" /> : <Copy size={12} />}
              <span className="capitalize">{copiedTicket === fmt ? `Copied ${fmt}` : `Export ${fmt}`}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Re-audit Diff (explicitly separating Unable to Verify from Fixed) */}
      {diff.data && (
        <div className="space-y-2">
        {diff.data.comparison && (
          <div className="rounded-lg border border-brand-200 bg-surface-2 px-3 py-2.5 text-xs text-brand-700">
            <p className="font-semibold text-brand-950">Crawl coverage beside score change</p>
            <p className="mt-1">
              Score {diff.data.comparison.baseline.healthScore ?? "—"} → {diff.data.comparison.current.healthScore ?? "—"}
              {diff.data.comparison.baseline.healthScore != null && diff.data.comparison.current.healthScore != null
                ? ` (${diff.data.comparison.current.healthScore - diff.data.comparison.baseline.healthScore >= 0 ? "+" : ""}${diff.data.comparison.current.healthScore - diff.data.comparison.baseline.healthScore})` : ""}
              {" · "}Readable {diff.data.comparison.baseline.readable} → {diff.data.comparison.current.readable}
              {" · "}Attempted {diff.data.comparison.baseline.attempted} → {diff.data.comparison.current.attempted}
              {" · "}Discovered {diff.data.comparison.baseline.discovered} → {diff.data.comparison.current.discovered}
            </p>
            <p className="mt-1">Comparable URLs: {diff.data.comparison.comparableUrls} · newly discovered: {diff.data.comparison.newlyDiscoveredUrls} · newly readable: {diff.data.comparison.newlyReadableUrls} · previously readable now missing/unfetched: {diff.data.comparison.previouslyReadableNowMissingOrUnfetched} · status/redirect changed: {diff.data.comparison.fetchOrRedirectStatusChanged.length}</p>
            {diff.data.comparison.warnings.map((warning) => <p key={warning} className="mt-1 text-warning-700">{warning}</p>)}
            {diff.data.comparison.current.healthScore != null && diff.data.comparison.baseline.healthScore != null && diff.data.comparison.current.healthScore > diff.data.comparison.baseline.healthScore && diff.data.comparison.current.readable < diff.data.comparison.baseline.readable && (
              <p className="mt-1 font-semibold text-warning-700">The score increase coincides with fewer readable pages; don’t treat it as verified progress.</p>
            )}
          </div>
        )}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
          <div className="rounded-lg border border-success-200 bg-success-50 px-3 py-2 text-success-800">
            Fixed &amp; verified: <strong className="font-mono">{diff.data.fixed.length}</strong>
          </div>
          <div className="rounded-lg border border-warning-200 bg-warning-50 px-3 py-2 text-warning-800">
            Still open: <strong className="font-mono">{diff.data.stillBroken.length}</strong>
          </div>
          <div className="rounded-lg border border-error-200 bg-error-50 px-3 py-2 text-error-800">
            New issues: <strong className="font-mono">{diff.data.newIssues.length}</strong>
          </div>
          <div className="rounded-lg border border-brand-200 bg-surface-2 px-3 py-2 text-brand-700">
            Unable to verify: <strong className="font-mono">{diff.data.unableToVerify?.length ?? 0}</strong>
          </div>
        </div>
        </div>
      )}

      {/* Solution Cards with 7-Status Workflow, Targeted Recrawl Verification & Feedback */}
      {cards.length > 0 && (
        <div className="space-y-2.5">
          {cards.slice(0, 12).map((c) => {
            const fp = c.fingerprint ?? `${c.issue_id}::${c.affected_urls_sample?.[0] ?? "site"}`;
            const currentStatus: WorkflowStatusId =
              statusMap[fp] ?? savedWorkflowByFp.get(fp) ?? "OPEN";
            const sampleUrl = c.affected_urls_sample?.[0] ?? "";
            return (
              <div key={c.issue_id} className="rounded-xl border border-brand-200/80 bg-surface-2/40 p-3.5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-brand-950">
                    {c.title} ({c.affected_count} URLs)
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="rounded-full border border-brand-200 bg-surface-1 px-2 py-0.5 text-[10px] font-bold text-brand-700">
                      {c.severity} · {c.evidence_tier}
                    </span>
                    <select
                      aria-label={`Workflow status for ${c.title}`}
                      value={currentStatus}
                      onChange={(e) =>
                        workflowStatusMutation.mutate({
                          issueFingerprint: fp,
                          issueType: c.issue_id,
                          affectedUrl: sampleUrl || null,
                          status: e.target.value as WorkflowStatusId,
                        })
                      }
                      className="rounded-md border border-brand-200 bg-surface-1 px-2 py-0.5 text-[10.5px] font-semibold text-brand-800"
                    >
                      {WORKFLOW_STATUSES.filter((st) => st.id !== "FIXED_AND_VERIFIED" || currentStatus === "FIXED_AND_VERIFIED").map((st) => (
                        <option key={st.id} value={st.id}>
                          {st.label}
                        </option>
                      ))}
                    </select>
                    {sampleUrl && (
                      <button
                        type="button"
                        disabled={verifyingId === fp}
                        onClick={() =>
                          verifyFixMutation.mutate({
                            issueFingerprint: fp,
                            issueType: c.issue_id,
                            affectedUrl: sampleUrl,
                            beforeEvidence: {
                              observedAt: report.data?.generatedAt ?? null,
                              crawlRunId: report.data?.crawlJobId ?? null,
                              finding: c.what_we_found,
                              evidence: c.evidence_refs?.filter((e: { url: string }) => e.url === sampleUrl) ?? [],
                            },
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-md border border-brand-200 bg-surface-1 px-2 py-0.5 text-[10.5px] font-semibold text-brand-700 hover:bg-brand-100 cursor-pointer"
                      >
                        <RefreshCw size={10} className={verifyingId === fp ? "animate-spin" : ""} />
                        <span>{verifyingId === fp ? "Verifying..." : "Verify fix"}</span>
                      </button>
                    )}
                    {feedbackSent[c.issue_id] ? (
                      <span className="text-[10.5px] font-semibold text-success-700">
                        Saved ({feedbackSent[c.issue_id].replace("_", " ")})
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
                          <span>Dispute</span>
                        </button>
                      </>
                    )}
                  </div>
                </div>
                <p className="text-xs text-brand-700">{c.how_to_fix?.summary}</p>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
