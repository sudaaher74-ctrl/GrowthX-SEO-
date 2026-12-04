interface ExternalExecutionRoute {
  label: string;
  href: string;
  badge: string;
  reason: string;
}

export interface FindingExecutionMode {
  canGitHubPr: boolean;
  canCms: boolean;
  externalRoute: ExternalExecutionRoute | null;
}

export function classifyFindingExecution(finding: {
  source?: string | null;
  detailRef?: string | null;
  detailType?: string | null;
  fixClass?: string | null;
  title?: string | null;
  recommendedAction?: string | null;
}): FindingExecutionMode {
  const detailType = (finding.detailType || "").toUpperCase().trim();
  const detailRef = (finding.detailRef || "").toUpperCase().trim();
  const source = (finding.source || "").toUpperCase().trim();
  const hay = `${finding.title} ${finding.recommendedAction}`.toLowerCase();

  if (
    detailType === "INTEGRATION" ||
    /\b(connect|refresh|authorize|re-?connect)\s+google\s+(search\s+console|analytics)\b/i.test(finding.title ?? "")
  ) {
    const isRefresh = /\brefresh\b/i.test(finding.title ?? "");
    return {
      canGitHubPr: false,
      canCms: false,
      externalRoute: {
        label: isRefresh ? "Open Organic Search" : "Connect Integration",
        href: isRefresh ? "/organic-search" : "/integrations",
        badge: "Integration Action",
        reason: isRefresh
          ? "Refresh Search Console query data directly in Organic Search — no code change needed."
          : "Complete the external account connection in Integrations.",
      },
    };
  }

  if (
    detailType === "COMPETITOR_ONBOARDING" ||
    /\bidentify and track your top \d+ industry competitors\b/i.test(finding.title ?? "")
  ) {
    return {
      canGitHubPr: false,
      canCms: false,
      externalRoute: {
        label: "Add Competitors",
        href: "/competitor-intelligence",
        badge: "Workspace Setup",
        reason: "Add rival domains in Competitor Intelligence to unlock automated gap tracking.",
      },
    };
  }

  if (
    detailType === "BACKLINK_OPPORTUNITY" ||
    detailType === "LOST_BACKLINK" ||
    (source === "BACKLINKS" &&
      detailType !== "BACKLINK_READINESS" &&
      /\b(editorial opportunity|links to competitors|pitch your business|reclaim lost backlink|disavow)\b/i.test(hay))
  ) {
    return {
      canGitHubPr: false,
      canCms: false,
      externalRoute: {
        label: "Open Backlinks",
        href: "/backlinks",
        badge: "Off-Page Outreach",
        reason: "External publisher outreach is managed in Backlink Intelligence rather than your GitHub repo.",
      },
    };
  }

  if (
    source === "LOCAL" &&
    /\b(google business profile|\bgbp\b|maps reviews?|respond to .*review|verify .*profile|upload .*photos?)\b/i.test(hay) &&
    !/\b(schema|json-ld|title|meta|h1|landing page|website)\b/i.test(hay)
  ) {
    return {
      canGitHubPr: false,
      canCms: false,
      externalRoute: {
        label: "Open Local & Maps",
        href: "/local-seo",
        badge: "Google Profile Action",
        reason: "Complete this action in Google Business Profile / Local & Maps SEO.",
      },
    };
  }

  if (detailRef === "SERVER_ERROR_5XX" || detailRef === "HTTPS_ISSUE") {
    return {
      canGitHubPr: false,
      canCms: false,
      externalRoute: {
        label: "Inspect Pages",
        href: "/website",
        badge: "Server / Hosting Config",
        reason: "Upstream HTTP 5xx or TLS certificate errors require hosting, CDN, or DNS configuration.",
      },
    };
  }

  if (finding.fixClass === "MANUAL") {
    return {
      canGitHubPr: false,
      canCms: false,
      externalRoute: {
        label: "Review action plan", href: "/fix-engine", badge: "Owner review",
        reason: "Follow the manual steps and record the outcome in the action plan.",
      },
    };
  }

  return {
    canGitHubPr: true,
    canCms: true,
    externalRoute: null,
  };
}
