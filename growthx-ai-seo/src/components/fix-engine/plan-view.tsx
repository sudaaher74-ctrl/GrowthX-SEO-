"use client";

import { useMemo, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ChevronDown,
  ChevronRight,
  Clock,
  Download,
  Eye,
  Globe,
  Layers,
  RefreshCw,
  UserCheck,
  Wrench,
  X,
} from "lucide-react";
import { PLAN_SOURCES } from "@/lib/plan-sources";
import { ActionButton, Pill, StatusNote } from "@/components/ui/console";
import { FailedState, LoadingState, NoDataState } from "@/components/ui/truthful-state";
import { CmsApplyModal } from "@/components/fix-engine/cms-apply-modal";
import { BatchFixModal } from "@/components/fix-engine/batch-fix-modal";
import { IssueSolutionGuide } from "@/components/fix-engine/issue-solution-guide";
import { VisualFixPreview } from "@/components/visual-preview/visual-fix-preview";
import {
  useFindings,
  useTransitionFinding,
  useVerifyManualFinding,
  useWorkspace,
} from "@/hooks/use-growthx";
import { classifyFindingExecution } from "@/lib/finding-execution";
import { api, type GrowthOpportunity, type ManualVerificationResult } from "@/lib/api-client";
import { errorMessage } from "@/lib/error-message";
import { formatSprintPackMarkdown } from "@/lib/implementation-specs";
import { getIssueFixGuide } from "@/lib/issue-fix-guides";
import { cn } from "@/lib/utils";

const GROUPS = PLAN_SOURCES;

const LIFECYCLE_LABEL: Record<string, string> = {
  DETECTED: "Open",
  QUEUED: "In plan",
  APPROVED: "Approved",
  APPLYING: "Applying",
  VERIFYING: "Checking live",
  VERIFIED: "Fixed ✓",
  MEASURED: "Verified lift",
  FAILED: "Needs retry",
  SNOOZED: "Snoozed",
  DISMISSED: "Dismissed",
  RESOLVED: "Resolved",
};

type DifficultyFilter = "ALL" | "NO_CODE" | "DEVELOPER" | "HIGH_IMPACT";

function groupOf(source: string) {
  const norm = (source || "").toUpperCase().trim();
  return GROUPS.find((g) => g.sources.some((s) => s.toUpperCase() === norm)) ?? null;
}

function impactDotClass(potential: string): string {
  if (potential === "HIGH") return "bg-error-500";
  if (potential === "MEDIUM") return "bg-warning-500";
  return "bg-brand-300";
}

/**
 * Plain-English Action Plan: every website finding explained without jargon,
 * showing who can fix it, how long it takes, platform-specific step-by-step
 * instructions, 1-click developer handoff, and optional CMS/GitHub auto-apply.
 */
export function PlanView({
  canAutoApply = false,
  onOpenGitHubFixes,
  onOpenContentStudio,
}: {
  canAutoApply?: boolean;
  onOpenGitHubFixes?: (findingId?: string) => void;
  onOpenContentStudio?: (finding: GrowthOpportunity) => void;
} = {}) {
  const { projectId, projects } = useWorkspace();
  const domain = projects.find((p) => p.id === projectId)?.name ?? null;
  const [group, setGroup] = useState<string>("ALL");
  const [difficultyFilter, setDifficultyFilter] = useState<DifficultyFilter>("ALL");
  const [cmsFinding, setCmsFinding] = useState<GrowthOpportunity | null | undefined>(undefined);
  const [previewFinding, setPreviewFinding] = useState<GrowthOpportunity | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [batchOpen, setBatchOpen] = useState(false);

  const findings = useFindings(projectId, { limit: 200 });
  const transition = useTransitionFinding(projectId);
  const verifyManual = useVerifyManualFinding(projectId);
  const queryClient = useQueryClient();

  const refresh = useMutation({
    mutationFn: async () => {
      const results = await Promise.allSettled([
        api.syncFindings(projectId!),
        api.detectOpportunities(projectId!),
      ]);
      const failed = results.flatMap((r) => (r.status === "rejected" ? [errorMessage(r.reason)] : []));
      if (failed.length) {
        throw new Error(
          `Some sources could not refresh: ${failed.join(" ")} Available findings are retained.`,
        );
      }
      const detection = results[1];
      if (
        detection.status === "fulfilled" &&
        "failedDetectors" in detection.value &&
        (detection.value.failedDetectors as string[]).length
      ) {
        throw new Error(
          "Some checks could not finish. Available findings are kept — check your connected sources.",
        );
      }
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["findings", projectId] }),
  });

  const enrichedItems = useMemo(() => {
    const raw = findings.data?.items ?? [];
    return raw.map((f) => ({
      finding: f,
      guide: getIssueFixGuide({
        title: f.title,
        summary: f.summary,
        recommendedAction: f.recommendedAction,
        domain,
        affectedPages: f.affectedPages,
        fixClass: f.fixClass,
        source: f.source,
      }),
    }));
  }, [findings.data?.items, domain]);

  if (!projectId || findings.isLoading) {
    return (
      <LoadingState
        compact
        title="Loading your action plan…"
        message="Gathering issues and preparing plain-English fix guides."
      />
    );
  }
  if (findings.error || !findings.data) {
    return (
      <FailedState
        title="Could not load your action plan"
        error={errorMessage(findings.error)}
        onRetry={() => findings.refetch()}
      />
    );
  }

  const counts = new Map<string, number>();
  for (const g of GROUPS) {
    counts.set(
      g.id,
      enrichedItems.filter(({ finding: i }) => {
        const norm = (i.source || "").toUpperCase().trim();
        return g.sources.some((s) => s.toUpperCase() === norm);
      }).length,
    );
  }

  const byGroup =
    group === "ALL"
      ? enrichedItems
      : enrichedItems.filter(({ finding: i }) => groupOf(i.source)?.id === group);

  const activeAll = byGroup.filter(
    ({ finding: i }) => !["DISMISSED", "RESOLVED"].includes(i.lifecycle ?? "DETECTED"),
  );

  const visibleItems = activeAll.filter(({ finding: f, guide }) => {
    if (difficultyFilter === "NO_CODE") return guide.difficulty === "no_code";
    if (difficultyFilter === "DEVELOPER") return guide.difficulty !== "no_code";
    if (difficultyFilter === "HIGH_IMPACT") return f.potential === "HIGH";
    return true;
  });

  const selectedFindings = activeAll
    .map((x) => x.finding)
    .filter((f) => selectedIds.includes(f.id));
  const batchFindings = selectedFindings.filter((finding) => classifyFindingExecution(finding).canGitHubPr);
  const manualCount = selectedFindings.length - batchFindings.length;

  const toggleSelectFinding = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id)
        ? prev.filter((item) => item !== id)
        : prev.length >= 15
          ? prev
          : [...prev, id],
    );
  };

  const handleDownloadDeveloperPack = () => {
    const targetList =
      selectedFindings.length > 0
        ? selectedFindings
        : visibleItems.map((x) => x.finding);
    if (targetList.length === 0) return;
    const md = formatSprintPackMarkdown(targetList, domain);
    const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${domain || "website"}-fix-instructions-${targetList.length}-items.md`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="space-y-4">
      {findings.data.warnings?.map((warning) => (
        <StatusNote key={warning} tone="bad">
          {warning}
        </StatusNote>
      ))}

      {/* Clean Filter & Action Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div
          role="group"
          aria-label="Filter by source module"
          className="inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-full border border-brand-200/70 bg-surface-1 p-1 text-[11.5px] font-semibold [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          <Chip active={group === "ALL"} onClick={() => setGroup("ALL")}>
            All <span className="ml-0.5 font-mono text-[10px] opacity-75">{enrichedItems.length}</span>
          </Chip>
          {GROUPS.map((g) => (
            <Chip key={g.id} active={group === g.id} onClick={() => setGroup(g.id)}>
              {g.label} <span className="ml-0.5 font-mono text-[10px] opacity-75">{counts.get(g.id) ?? 0}</span>
            </Chip>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {visibleItems.length > 0 && (
            <ActionButton
              variant="secondary"
              icon={<Download size={12} />}
              onClick={handleDownloadDeveloperPack}
            >
              Download Fix Guide (.md)
            </ActionButton>
          )}
          {canAutoApply && (
            <ActionButton
              variant="secondary"
              icon={<Globe size={12} />}
              onClick={() => setCmsFinding(null)}
            >
              Publish to Website
            </ActionButton>
          )}
          <ActionButton
            disabled={refresh.isPending}
            icon={<RefreshCw size={12} className={refresh.isPending ? "animate-spin" : undefined} />}
            onClick={() => refresh.mutate()}
          >
            {refresh.isPending ? "Refreshing…" : "Refresh plan"}
          </ActionButton>
        </div>
      </div>

      {refresh.error && <StatusNote tone="bad">{errorMessage(refresh.error)}</StatusNote>}

      {/* Contextual Batch Bar — ONLY appears when the user selects 1+ items */}
      {selectedFindings.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-signal-400/50 bg-surface-1 px-4 py-2.5 shadow-xs text-xs">
          <div className="flex items-center gap-2">
            <Layers size={14} className="text-signal-500 shrink-0" />
            <span className="font-semibold text-brand-950">
              {selectedFindings.length} {selectedFindings.length === 1 ? "issue" : "issues"} selected
            </span>
            {manualCount > 0 && (
              <span className="text-brand-600">
                {manualCount === 1 ? "1 issue requires" : `${manualCount} issues require`} manual work. Open each issue for instructions.
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="text-[11.5px] font-semibold text-brand-500 hover:text-brand-950 cursor-pointer"
            >
              Clear
            </button>
            <button
              type="button"
              onClick={handleDownloadDeveloperPack}
              className="inline-flex items-center gap-1.5 rounded-lg border border-brand-200 bg-surface-2 px-2.5 py-1 text-[11.5px] font-semibold text-brand-800 hover:bg-surface-3 transition cursor-pointer"
            >
              <Download size={12} />
              <span>Export for Developer</span>
            </button>
            {canAutoApply && batchFindings.length > 0 && (
              <button
                type="button"
                onClick={() => setBatchOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-signal-400 px-3 py-1 text-[11.5px] font-bold text-signal-ink hover:bg-signal-500 transition cursor-pointer"
              >
                <Layers size={12} />
                <span>Batch Auto-Apply ({batchFindings.length}) →</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Main Action Plan Container */}
      <section className="overflow-hidden rounded-2xl border border-brand-200/80 bg-surface-1 shadow-2xs">
        <div className="flex flex-col gap-3 border-b border-brand-100 px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-brand-950">
              Step-by-step action plan ({visibleItems.length})
            </h2>
            <p className="mt-0.5 text-xs text-brand-500">
              {(() => {
                const proposalCount = visibleItems.filter(({ finding }) => isProposalFinding(finding)).length;
                const measuredCount = visibleItems.length - proposalCount;
                return proposalCount > 0
                  ? `${measuredCount} measured ${measuredCount === 1 ? "issue" : "issues"} · ${proposalCount} strategic ${proposalCount === 1 ? "proposal" : "proposals"}. Click any item to see plain-English steps.`
                  : "Click any issue to read what’s wrong in plain English and see exact fix steps for your website platform.";
              })()}
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Filter by fix type"
            className="inline-flex max-w-full shrink-0 flex-nowrap items-center gap-1 overflow-x-auto rounded-xl border border-brand-200/80 bg-surface-2/70 p-1 text-[11.5px] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            {(
              [
                { id: "ALL", label: "All" },
                { id: "NO_CODE", label: "No coding needed" },
                { id: "DEVELOPER", label: "For developer" },
                { id: "HIGH_IMPACT", label: "High impact" },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                role="tab"
                aria-selected={difficultyFilter === f.id}
                onClick={() => setDifficultyFilter(f.id)}
                className={cn(
                  "shrink-0 whitespace-nowrap rounded-lg px-2.5 py-1 font-semibold transition cursor-pointer",
                  difficultyFilter === f.id
                    ? "bg-signal-400 text-signal-ink font-bold shadow-2xs"
                    : "text-brand-500 hover:bg-surface-1 hover:text-brand-950",
                )}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {visibleItems.length === 0 ? (
          <div className="p-6">
            <NoDataState
              compact
              title={enrichedItems.length === 0 ? "No issues detected yet" : "No issues match this filter"}
              missing={
                enrichedItems.length === 0
                  ? "Run a Website Audit or connect Google Search Console to populate your action plan."
                  : "Every issue in this category has been resolved or filtered out."
              }
              whyItMatters="Issues from Audit, Traffic, Competitors, and AI Visibility automatically appear here with plain-English guides."
              actionRequired={
                enrichedItems.length === 0
                  ? "Run an audit on the Dashboard, then click Refresh plan."
                  : "Switch to 'All' above to view your remaining issues."
              }
            />
          </div>
        ) : (
          <ul className="divide-y divide-brand-100">
            {visibleItems.map(({ finding: f, guide }) => (
              <FindingRow
                key={f.id}
                finding={f}
                guideDifficulty={guide.difficulty}
                guideDifficultyLabel={guide.difficultyLabel}
                guideTime={guide.estimatedTime}
                guideWhatIsWrong={guide.whatIsWrong}
                guideWhyItMatters={guide.whyItMatters}
                domain={domain}
                selected={selectedIds.includes(f.id)}
                onToggleSelect={() => toggleSelectFinding(f.id)}
                busy={transition.isPending}
                onMove={(to, reason) => transition.mutate({ id: f.id, to, reason })}
                onVerifyManual={(url, note) => verifyManual.mutateAsync({ id: f.id, url, note })}
                onOpenGitHubFixes={
                  canAutoApply && classifyFindingExecution(f).canGitHubPr && onOpenGitHubFixes
                    ? () => onOpenGitHubFixes(f.id)
                    : undefined
                }
                onOpenCmsApply={canAutoApply && classifyFindingExecution(f).canCms ? () => setCmsFinding(f) : undefined}
                onOpenContentStudio={onOpenContentStudio ? () => onOpenContentStudio(f) : undefined}
                onOpenVisualPreview={domain || f.affectedPages?.[0] ? () => setPreviewFinding(f) : undefined}
              />
            ))}
          </ul>
        )}

        {transition.error && (
          <p className="border-t border-brand-100 px-5 py-2.5 text-xs text-error-700">
            {errorMessage(transition.error)}
          </p>
        )}
      </section>

      {previewFinding && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-3 sm:p-5">
          <div className="flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-brand-200 bg-surface-1 shadow-2xl">
            <div className="flex items-center justify-between gap-3 border-b border-brand-200 px-5 py-3.5">
              <div className="min-w-0">
                <p className="text-[10.5px] font-bold uppercase tracking-wider text-brand-400">
                  Visual Before / After Preview
                </p>
                <h2 className="truncate text-sm font-bold text-brand-950">{previewFinding.title}</h2>
              </div>
              <button
                type="button"
                onClick={() => setPreviewFinding(null)}
                aria-label="Close visual preview"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-brand-200 text-brand-500 hover:bg-brand-100 hover:text-brand-950 cursor-pointer"
              >
                <X size={16} />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 sm:p-5">
              <VisualFixPreview
                url={
                  previewFinding.affectedPages?.[0] && /^https?:\/\//i.test(previewFinding.affectedPages[0])
                    ? previewFinding.affectedPages[0]
                    : domain
                      ? `https://${domain.replace(/^https?:\/\//i, "")}`
                      : ""
                }
                initialProposedH1={previewFinding.title}
                initialProposedParagraph={previewFinding.recommendedAction}
              />
            </div>
          </div>
        </div>
      )}

      {cmsFinding !== undefined && (
        <CmsApplyModal
          projectId={projectId}
          domain={domain}
          finding={cmsFinding}
          onClose={() => setCmsFinding(undefined)}
        />
      )}

      {batchOpen && canAutoApply && batchFindings.length > 0 && (
        <BatchFixModal
          projectId={projectId}
          domain={domain}
          findings={batchFindings}
          onClose={() => setBatchOpen(false)}
          onSuccessGitHub={() => {
            setSelectedIds([]);
            onOpenGitHubFixes?.();
          }}
        />
      )}
    </div>
  );
}

const TECH_JARGON_RE = /\b(json-?ld|canonical|hreflang|dom|http\s*\d|cls|lcp|inp|ttfb|h1|h2|meta\s+tag|schema\.org|og:|noindex|robots\.txt|crawl\s+depth|serp)\b/i;

function isProposalFinding(f: GrowthOpportunity): boolean {
  if (f.detailType === "CONVERSION_FUNNEL" || f.detailType === "REPORT_PLAN") return true;
  if (/^proposal:/i.test(f.title || "")) return true;
  return (f.evidence ?? []).some(
    (e) =>
      /finding kind/i.test(e.label || "") ||
      /strategic proposal|not been measured/i.test(e.value || ""),
  );
}

function findingSnapshotLabel(f: GrowthOpportunity): { dateText: string | null; staleWarning: string | null } {
  const sourceScan = (f.evidence ?? []).find((e) => /source scan/i.test(e.label || ""));
  const freshness = (f.evidence ?? []).find((e) => /scan freshness/i.test(e.label || ""));
  if (sourceScan?.value) {
    return {
      dateText: `Scan ${sourceScan.value}`,
      staleWarning: freshness?.value ?? null,
    };
  }
  const rawDate = f.updatedAt || f.createdAt;
  if (!rawDate) return { dateText: null, staleWarning: null };
  try {
    const d = new Date(rawDate);
    if (Number.isNaN(d.getTime())) return { dateText: null, staleWarning: null };
    return {
      dateText: `Updated ${d.toLocaleDateString("en-US", { month: "short", day: "numeric" })}`,
      staleWarning: null,
    };
  } catch {
    return { dateText: null, staleWarning: null };
  }
}

function FindingRow({
  finding: f,
  guideDifficulty,
  guideDifficultyLabel,
  guideTime,
  guideWhatIsWrong,
  guideWhyItMatters,
  domain,
  selected,
  onToggleSelect,
  busy,
  onMove,
  onVerifyManual,
  onOpenGitHubFixes,
  onOpenCmsApply,
  onOpenContentStudio,
  onOpenVisualPreview,
}: {
  finding: GrowthOpportunity;
  guideDifficulty: "no_code" | "cms_or_dev" | "developer";
  guideDifficultyLabel: string;
  guideTime: string;
  guideWhatIsWrong: string;
  guideWhyItMatters: string;
  domain: string | null;
  selected: boolean;
  onToggleSelect: () => void;
  busy: boolean;
  onMove: (to: string, reason?: string) => void;
  onVerifyManual: (url?: string, note?: string) => Promise<ManualVerificationResult>;
  onOpenGitHubFixes?: () => void;
  onOpenCmsApply?: () => void;
  onOpenContentStudio?: () => void;
  onOpenVisualPreview?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const group = groupOf(f.source);
  const lifecycle = f.lifecycle ?? "DETECTED";
  const pageCount = f.affectedCount ?? f.affectedPages?.length ?? 0;
  const isProposal = isProposalFinding(f);
  const snapshotMeta = findingSnapshotLabel(f);
  const plainHeadline =
    !f.summary || TECH_JARGON_RE.test(f.summary)
      ? guideWhatIsWrong || f.summary
      : f.summary;

  return (
    <li className="px-5 py-3.5 transition hover:bg-surface-2/40">
      <div className="flex items-start gap-3">
        <input
          type="checkbox"
          checked={selected}
          onChange={onToggleSelect}
          aria-label={`Select ${f.title}`}
          className="mt-1 h-3.5 w-3.5 shrink-0 rounded border-brand-300 cursor-pointer"
        />

        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className="flex min-w-0 flex-1 items-start justify-between gap-4 text-left cursor-pointer"
        >
          <div className="flex min-w-0 items-start gap-2.5">
            <span
              className={cn("mt-1.5 h-2 w-2 shrink-0 rounded-full", impactDotClass(f.potential))}
              title={`${f.potential.toLowerCase()} impact`}
              aria-hidden="true"
            />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[13.5px] font-semibold text-brand-950">{f.title}</span>
                {isProposal && <Pill tone="info">Proposal</Pill>}
                {f.potential === "HIGH" && <Pill tone="warn">High impact</Pill>}
                {snapshotMeta.staleWarning && (
                  <span
                    title={snapshotMeta.staleWarning}
                    className="inline-flex items-center rounded-full border border-warning-300 bg-warning-50 px-2 py-0.5 text-[10px] font-semibold text-warning-700"
                  >
                    Prior scan
                  </span>
                )}
                {snapshotMeta.dateText && (
                  <span className="font-mono text-[10px] text-brand-400">
                    {snapshotMeta.dateText}
                  </span>
                )}
                {lifecycle !== "DETECTED" && (
                  <Pill tone={lifecycle === "VERIFIED" || lifecycle === "MEASURED" ? "good" : "default"}>
                    {LIFECYCLE_LABEL[lifecycle] ?? lifecycle}
                  </Pill>
                )}
              </div>
              <p className="mt-0.5 line-clamp-1 text-xs text-brand-600">{plainHeadline}</p>
              {!open && guideWhyItMatters && (
                <p className="mt-0.5 line-clamp-1 text-[11px] text-brand-400">
                  Why it matters: {guideWhyItMatters}
                </p>
              )}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2.5 text-[11.5px]">
            <span className="hidden lg:inline-flex items-center rounded-full border border-brand-200/80 bg-surface-2 px-2 py-0.5 text-[10.5px] font-medium text-brand-700">
              {group?.id === "traffic"
                ? "More Google clicks"
                : group?.id === "ai"
                  ? "Better AI visibility"
                  : group?.id === "competitors"
                    ? "Beat competitors"
                    : group?.id === "backlinks"
                      ? "Stronger authority"
                      : "Faster indexing"}
            </span>

            <span
              className={cn(
                "hidden sm:inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-medium",
                guideDifficulty === "no_code"
                  ? "bg-success-50 text-success-700"
                  : "bg-brand-100 text-brand-600",
              )}
            >
              {guideDifficulty === "no_code" ? <UserCheck size={11} /> : <Wrench size={11} />}
              <span>{guideDifficulty === "no_code" ? "Easy fix" : guideDifficultyLabel === "Best sent to developer" ? "Developer" : "Quick fix"}</span>
            </span>

            <span className="hidden md:inline-flex items-center gap-1 font-mono text-[11px] text-brand-400 tabular-nums">
              <Clock size={11} />
              {guideTime}
            </span>

            {pageCount > 0 && (
              <span className="hidden lg:inline font-mono text-[11px] text-brand-400 tabular-nums">
                {pageCount} {pageCount === 1 ? "page" : "pages"}
              </span>
            )}

            <span className="inline-flex items-center gap-1 font-semibold text-brand-700">
              <span className="hidden sm:inline">{open ? "Hide" : "How to fix"}</span>
              {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            </span>
          </div>
        </button>

        {onOpenVisualPreview && (
          <button
            type="button"
            onClick={onOpenVisualPreview}
            title="Preview this fix visually on your live website"
            className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-brand-200 bg-surface-1 px-2.5 py-1 text-[11px] font-semibold text-brand-700 hover:border-signal-400 hover:bg-signal-400/10 hover:text-brand-950 transition cursor-pointer"
          >
            <Eye size={12} className="text-primary-600" />
            <span className="hidden sm:inline">Visual Preview</span>
          </button>
        )}
      </div>

      {open && (
        <div className="pl-6">
          <IssueSolutionGuide
            finding={f}
            domain={domain}
            sourceLink={
              group
                ? {
                    href: f.detailType === "REPORT_PLAN" ? group.report : group.href,
                    label:
                      f.detailType === "REPORT_PLAN"
                        ? "Open source report →"
                        : `Open ${group.label} →`,
                  }
                : null
            }
            busy={busy}
            onMove={onMove}
            onVerifyManual={onVerifyManual}
            onOpenCmsApply={onOpenCmsApply}
            onOpenContentStudio={onOpenContentStudio}
            onOpenGitHubFixes={onOpenGitHubFixes}
          />
        </div>
      )}
    </li>
  );
}

function Chip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "inline-flex shrink-0 items-center gap-1 rounded-full px-3 py-1.5 text-[11.5px] font-semibold transition-colors cursor-pointer",
        active
          ? "bg-signal-400 text-signal-ink font-bold shadow-xs"
          : "text-brand-500 hover:text-brand-950",
      )}
    >
      {children}
    </button>
  );
}
