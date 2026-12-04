import type { FindingExecutionMode, GrowthOpportunity } from "./api-types";

export function classifyFindingExecution(finding: GrowthOpportunity): FindingExecutionMode {
  // Older responses can still be in the browser cache during a release.
  return finding.execution ?? {
    canGitHubPr: finding.fixClass === "AUTO" || finding.fixClass === "APPROVAL",
    canCms: finding.fixClass === "AUTO" || finding.fixClass === "APPROVAL",
    externalRoute: null,
  };
}
