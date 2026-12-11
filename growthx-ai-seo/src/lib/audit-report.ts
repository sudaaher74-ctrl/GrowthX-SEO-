import { ideasToMarkdown } from "@/lib/content-ideas";
import { buildAuditImplementationSpecs, formatSpecAsMarkdown } from "@/lib/implementation-specs";
import { businessContextToMarkdown, playbookToMarkdown } from "@/lib/report-playbook-markdown";
import { escapeCsvCell } from "@/lib/report-csv";
import type { WebsiteAuditReport } from "@/lib/api-client";

/** Downloads for the Website Audit report: Markdown to read, CSV to work in. Print goes through the shared renderer. */

const SEVERITY_WORDS: Record<string, string> = {
  CRITICAL: "critical",
  HIGH: "important",
  MEDIUM: "worth fixing",
  LOW: "minor",
};

export function severityWord(severity: string): string {
  return SEVERITY_WORDS[severity.toUpperCase()] ?? severity.toLowerCase();
}

function date(iso: string | null | undefined): string {
  if (!iso) return "never";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

export function auditReportFilename(report: WebsiteAuditReport, ext: string): string {
  return `website-audit-${report.facts.site?.domain ?? "site"}-${report.generatedAt.slice(0, 10)}.${ext}`;
}

/** The page numbers as plain rows: reconciled single-crawl measurements. */
export function pageRows(report: WebsiteAuditReport): Array<{ label: string; value: string; ok: boolean | null }> {
  const p = report.facts.pages;
  if (!p) return [];
  const rows: Array<{ label: string; value: string; ok: boolean | null }> = [];
  if (p.discovered != null) rows.push({ label: "Discovered page URLs", value: String(p.discovered), ok: null });
  if (p.notFetched != null && p.notFetched > 0) rows.push({ label: "Discovered URLs not fetched", value: String(p.notFetched), ok: null });
  if (p.attempted != null) rows.push({ label: "Attempted URLs (this crawl run)", value: String(p.attempted), ok: null });
  rows.push({ label: "Readable 2xx pages fetched", value: String(p.read), ok: p.read > 0 });
  if ((p.redirected ?? 0) > 0) rows.push({ label: "Redirected 3xx URLs", value: String(p.redirected), ok: null });
  if ((p.blocked ?? 0) > 0) rows.push({ label: "Fetch-refused / rate-limited URLs (cause unconfirmed)", value: String(p.blocked), ok: false });
  if ((p.unreachable ?? 0) > 0) rows.push({ label: "Unreachable URLs (network/timeout)", value: String(p.unreachable), ok: false });
  rows.push(
    { label: "Confirmed HTTP error pages (404/410/5xx)", value: String(p.broken), ok: p.broken === 0 },
    { label: "Slow pages (over 1 second)", value: String(p.slow), ok: p.slow === 0 },
    { label: "Average time to respond (readable pages)", value: p.averageResponseMs != null ? `${(p.averageResponseMs / 1000).toFixed(1)} s` : "not measured", ok: p.averageResponseMs == null ? null : p.averageResponseMs <= 1000 },
    { label: "Primary indexable pages evaluated for metadata", value: String(p.evaluatedForMetadata ?? p.read), ok: null },
    { label: "Pages with lighter copy than similar templates on this site", value: String(p.thin), ok: p.thin === 0 },
    { label: "Typical page length (readable pages)", value: p.medianWords != null ? `${p.medianWords} words` : "not measured", ok: null },
    { label: "Primary pages missing a title tag", value: String(p.missingTitle), ok: p.missingTitle === 0 },
    { label: "Primary pages missing a meta description", value: String(p.missingDescription), ok: p.missingDescription === 0 },
    { label: "Primary pages missing a main H1 headline", value: String(p.missingHeadline), ok: p.missingHeadline === 0 },
    { label: "Crawl-level non-indexable signals (verify in Search Console)", value: String(p.hiddenFromGoogle), ok: p.hiddenFromGoogle === 0 },
    { label: "Readable pages with structured data (JSON-LD)", value: String(p.withGoogleDetails), ok: null },
  );
  return rows;
}

export function auditToMarkdown(report: WebsiteAuditReport): string {
  const { facts, analysis } = report;
  const out: string[] = [];
  const scoreLabel =
    facts.health?.status === "INSUFFICIENT_DATA" || facts.site?.healthScore == null
      ? "Insufficient data (suppressed)"
      : `${facts.site.healthScore}/100`;
  out.push(`# Website audit: ${facts.site?.domain ?? "your website"}`);
  out.push(
    `Generated ${date(report.generatedAt)} · Prepared by Reigel Audit Intelligence · website read ${date(facts.site?.crawledAt)} · health score: ${scoreLabel} · ${facts.findingOccurrences ?? "—"} normalized rule/URL findings · ${facts.uniqueAffectedUrls ?? "—"} unique URLs`,
  );
  if (facts.scope) {
    out.push(
      `## Audit Scope & Limitations [OBSERVED]\n` +
        `- **Crawl Run ID:** ${facts.scope.crawlJobId ?? "unknown"}\n` +
        `- **Crawler Identity:** ${facts.scope.crawlerIdentity}\n` +
        `- **Render Mode:** ${facts.scope.renderMode} (${facts.scope.renderedPages} JS-rendered pages)\n` +
        `- **Google Search Console:** state ${facts.scope.searchConsoleState ?? (facts.scope.searchConsoleConnected ? "CONNECTED" : "NOT_CONNECTED")}; ${facts.scope.searchConsoleDataUsed ? "organic clicks used for finding priority" : "not used in this report"}; property ${facts.scope.searchConsolePropertyId ?? "none"}; data ${facts.scope.searchConsoleDataPeriodStart ?? "unknown"} to ${facts.scope.searchConsoleDataPeriodEnd ?? "unknown"}; ${facts.scope.searchConsoleRowCount ?? 0} rows; domain match ${facts.scope.searchConsoleVerifiedDomainMatch ?? "unknown"}\n` +
        `- **Google Analytics 4:** state ${facts.scope.analyticsState ?? (facts.scope.analyticsConnected ? "CONNECTED" : "NOT_CONNECTED")}; ${facts.scope.analyticsDataUsed ? "used in this report" : "not used in this report"}; property ${facts.scope.analyticsPropertyId ?? "none"}; data ${facts.scope.analyticsDataPeriodStart ?? "unknown"} to ${facts.scope.analyticsDataPeriodEnd ?? "unknown"}; ${facts.scope.analyticsRowCount ?? 0} rows; domain match ${facts.scope.analyticsVerifiedDomainMatch ?? "unknown"}`,
    );
  }
  if (facts.health) {
    out.push(
      `## Health Score Methodology [OBSERVED]\n` +
        (facts.health.status === "INSUFFICIENT_DATA"
          ? `**Status:** Insufficient data — ${facts.health.insufficientDataReason}`
          : `**Score:** ${facts.health.score}/100 · **Formula:** \`${facts.health.formula}\` · **Scored pages:** ${facts.health.pagesScored} (${facts.health.pagesExcluded} excluded)`),
    );
  }

  const comparison = facts.crawlComparison?.comparison;
  if (comparison) {
    const delta = facts.crawlComparison!;
    out.push(
      `## Previous crawl comparison [OBSERVED]\n` +
        `- Baseline run: ${delta.previousCrawlId ?? "unavailable"} · ${date(comparison.baseline.crawledAt)} · score ${comparison.baseline.healthScore ?? "not scored"}/100 · readable ${comparison.baseline.readable}/${comparison.baseline.discovered} discovered\n` +
        `- Current run: ${delta.currentCrawlId ?? "unavailable"} · ${date(comparison.current.crawledAt)} · score ${comparison.current.healthScore ?? "not scored"}/100 · readable ${comparison.current.readable}/${comparison.current.discovered} discovered\n` +
        `- Comparable URLs: ${comparison.comparableUrls}; newly discovered: ${comparison.newlyDiscoveredUrls}; newly readable: ${comparison.newlyReadableUrls}; previously readable now missing or unfetched: ${comparison.previouslyReadableNowMissingOrUnfetched}\n` +
        `- Exact-check changes: ${delta.fixed.length} verified fixed; ${delta.stillBroken.length} still open; ${delta.newIssues.length} new; ${delta.unableToVerify?.length ?? 0} unable to verify\n` +
        `${comparison.warnings.length ? `- Comparison limits: ${comparison.warnings.join(" ")}` : "- Crawl depth and page limit are comparable."}`,
    );
    if (comparison.fetchOrRedirectStatusChanged.length) {
      out.push(`### Fetch or redirect changes\n${comparison.fetchOrRedirectStatusChanged.map((change) =>
        `- ${change.previousUrl} (${change.previousStatus ?? "unknown"} → ${change.currentStatus ?? "not fetched"})${change.currentUrl ? `; current URL ${change.currentUrl}` : "; absent from current crawl"}${change.previousFinalUrl || change.currentFinalUrl ? `; final destination ${change.previousFinalUrl ?? "unknown"} → ${change.currentFinalUrl ?? "unknown"}` : ""}`,
      ).join("\n")}`);
    }
  }

  out.push(...businessContextToMarkdown(facts.businessContext));

  if (analysis) {
    out.push(`## Summary\n${analysis.summary || "No summary returned."}`);
    if (analysis.scoreExplained) out.push(`## Your health score\n${analysis.scoreExplained}`);
    if (analysis.quickWins.length) out.push(`## Quick wins (under an hour)\n${analysis.quickWins.map((q) => `- ${q}`).join("\n")}`);
    out.push(`## What to fix (${analysis.fixes.length})`);
    analysis.fixes.forEach((f, i) => {
      out.push(
          `### ${i + 1}. ${f.title}\n**Priority:** ${f.priority} · **Why this order:** ${f.priorityReason ?? "priority basis unavailable"} · **Who can fix it:** ${f.whoCanFix === "you" ? "you" : "your web developer"} · **Effort:** ${f.effort}${f.pages ? ` · **Pages:** ${f.pages}` : ""}\n\n` +
          `**What's wrong:** ${f.whatIsWrong || "—"}\n\n**Why it matters:** ${f.whyItMatters || "—"}\n\n` +
          `**How to fix it:**\n${f.steps.map((s, n) => `${n + 1}. ${s}`).join("\n") || "—"}\n\n**Acceptance criteria:** ${f.acceptanceCriteria ?? "Recheck the same rule on readable affected URLs; inaccessible pages remain unable to verify."}\n\n**Affected URLs:**\n${(f.affectedUrls ?? []).map((url) => `- ${url}`).join("\n") || "- See the measured finding below."}`,
      );
    });
    if (analysis.whatIsGood.length) out.push(`## What's already good\n${analysis.whatIsGood.map((g) => `- ${g}`).join("\n")}`);
    if (analysis.plan.length) {
      out.push("## 4-week plan");
      analysis.plan.forEach((w) => out.push(`### ${w.week}\n${w.actions.map((a) => `- ${a}`).join("\n")}`));
    }
    if (analysis.dataGaps.length) out.push(`## Not measured yet\n${analysis.dataGaps.map((g) => `- ${g}`).join("\n")}`);
    out.push(...playbookToMarkdown(analysis.playbook));
  } else {
    out.push(`## Analysis\nNot available: ${report.analysisError ?? "unknown reason"}. The measured facts below are complete.`);
  }

  out.push(...ideasToMarkdown(report.ideas));

  const rows = pageRows(report);
  if (rows.length) {
    out.push(`## Your pages, measured\n| Check | Result | OK |\n| --- | --- | --- |\n${rows.map((r) => `| ${r.label} | ${r.value} | ${r.ok == null ? "" : r.ok ? "yes" : "no"} |`).join("\n")}`);
  }
  out.push(`## Every problem found [OBSERVED / INFERRED] (${facts.problems.length}${facts.moreProblems ? ` of ${facts.problems.length + facts.moreProblems}` : ""})`);
  facts.problems.forEach((p) => {
    const urls = p.fullUrls && p.fullUrls.length > 0 ? p.fullUrls : p.exampleUrls;
    out.push(
      `### ${p.title}\n_[${p.epistemicClass ?? "OBSERVED"}] · ${severityWord(p.severity)}_ · ${p.findingOccurrences ?? p.pages} finding occurrence(s) on ${p.uniqueAffectedUrls ?? p.pages} unique URL(s)\n\n` +
        `${p.evidence ? `**Evidence:** ${p.evidence}\n\n` : ""}` +
        `${p.priorityEvidence ? `**Priority data:** Google Search Console property ${p.priorityEvidence.propertyId}, ${p.priorityEvidence.metric}, ${p.priorityEvidence.dateStart} to ${p.priorityEvidence.dateEnd}; ${p.priorityEvidence.affectedClicks.toLocaleString()} of ${p.priorityEvidence.totalClicks.toLocaleString()} project clicks, matched on ${p.priorityEvidence.affectedPagesWithData} of ${p.priorityEvidence.affectedPages} affected pages (${p.priorityEvidence.projectPagesWithData} project pages had data).\n\n` : ""}` +
        `**Why it matters:** ${p.why}\n\n**What to do:** ${p.action}\n\n**Affected URLs (showing ${urls.length} of ${p.uniqueAffectedUrls ?? p.pages}; full, untruncated):**\n${urls.map((u) => `- ${u}`).join("\n") || "- none"}`,
    );
  });
  if (facts.moreProblems) out.push(`_…and ${facts.moreProblems} smaller problems. See Website Audit for the full list._`);

  const specs = buildAuditImplementationSpecs(report);
  if (specs.length > 0) {
    out.push("## Universal Implementation & Developer Handoff Guide");
    out.push(
      "_Platform-agnostic briefs with standard HTML, JSON-LD, redirect mappings, and QA checks — usable by any website owner, CMS editor, or web developer._",
    );
    specs.forEach((s) => out.push(formatSpecAsMarkdown(s)));
  }

  return out.join("\n\n") + "\n";
}

export function auditToCsv(report: WebsiteAuditReport): string {
  const header = ["crawl_run_id", "crawl_completed_at", "type", "title", "priority", "pages", "finding_occurrences", "unique_affected_urls", "who_can_fix", "why_it_matters", "what_to_do", "affected_urls", "evidence", "priority_data"];
  const rows: unknown[][] = [];
  const provenance = [report.crawlRunId ?? report.facts.scope?.crawlJobId ?? "", report.facts.scope?.crawledAt ?? report.facts.site?.crawledAt ?? ""];
  report.analysis?.fixes.forEach((f) =>
    rows.push([...provenance, "fix", f.title, f.priority, f.pages || "", "", f.pages || "", f.whoCanFix === "you" ? "you" : "web developer", f.whyItMatters, [f.priorityReason, ...f.steps, `Acceptance: ${f.acceptanceCriteria ?? ""}`].filter(Boolean).join(" | "), (f.affectedUrls ?? []).join(" | "), f.whatIsWrong, ""]),
  );
  report.facts.problems.forEach((p) =>
    rows.push([...provenance, "problem", p.title, severityWord(p.severity), p.pages, p.findingOccurrences ?? p.pages, p.uniqueAffectedUrls ?? p.pages, "", p.why, p.action, (p.fullUrls ?? p.exampleUrls).join(" | "), p.evidence ?? "", p.priorityEvidence ? `Google Search Console property ${p.priorityEvidence.propertyId}; organic clicks ${p.priorityEvidence.dateStart} to ${p.priorityEvidence.dateEnd}; ${p.priorityEvidence.affectedClicks}/${p.priorityEvidence.totalClicks}; ${p.priorityEvidence.affectedPagesWithData}/${p.priorityEvidence.affectedPages} affected pages had data` : ""]),
  );
  pageRows(report).forEach((r) => rows.push([...provenance, "page_check", r.label, r.ok == null ? "" : r.ok ? "ok" : "needs work", r.value, "", "", "", "", "", "", "", ""]));
  const comparison = report.facts.crawlComparison;
  if (comparison?.comparison) {
    const c = comparison.comparison;
    rows.push([...provenance, "crawl_comparison", `Baseline ${comparison.previousCrawlId ?? "unknown"} → current ${comparison.currentCrawlId ?? "unknown"}`, "observed", "", "", "", "", "", "", `Score ${c.baseline.healthScore ?? "—"} → ${c.current.healthScore ?? "—"}; readable ${c.baseline.readable}/${c.baseline.discovered} → ${c.current.readable}/${c.current.discovered}; comparable URLs ${c.comparableUrls}; newly discovered ${c.newlyDiscoveredUrls}; newly readable ${c.newlyReadableUrls}; previously readable now missing/unfetched ${c.previouslyReadableNowMissingOrUnfetched}; verified fixed ${comparison.fixed.length}; still open ${comparison.stillBroken.length}; new ${comparison.newIssues.length}; unable to verify ${comparison.unableToVerify?.length ?? 0}`, "", "", ""]);
  }
  return [header, ...rows].map((r) => r.map(escapeCsvCell).join(",")).join("\n") + "\n";
}
