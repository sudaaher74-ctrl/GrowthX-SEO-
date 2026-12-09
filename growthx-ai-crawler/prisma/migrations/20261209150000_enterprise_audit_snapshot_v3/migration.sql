-- Reigel Enterprise Audit Upgrade V3 (100% additive, backward-compatible, zero data loss)

-- 1. Additive telemetry columns on Page
ALTER TABLE "Page"
  ADD COLUMN IF NOT EXISTS "transferBytes" INTEGER,
  ADD COLUMN IF NOT EXISTS "decodedHtmlBytes" INTEGER,
  ADD COLUMN IF NOT EXISTS "jsDependencyClass" TEXT,
  ADD COLUMN IF NOT EXISTS "pageIntent" TEXT,
  ADD COLUMN IF NOT EXISTS "evidenceJson" JSONB;

-- 2. Additive CWV & resource-weight columns on Performance
ALTER TABLE "Performance"
  ADD COLUMN IF NOT EXISTS "fcpMs" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "tbtMs" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "ttfbMs" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "strategy" TEXT DEFAULT 'MOBILE',
  ADD COLUMN IF NOT EXISTS "totalByteWeight" INTEGER,
  ADD COLUMN IF NOT EXISTS "resourceWeightsJson" JSONB;

-- 3. Additive multi-model & geo columns on ProjectBusinessProfile
ALTER TABLE "ProjectBusinessProfile"
  ADD COLUMN IF NOT EXISTS "secondaryBusinessTypes" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS "headquartersJson" JSONB,
  ADD COLUMN IF NOT EXISTS "targetGeographies" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS "primaryObjective" TEXT,
  ADD COLUMN IF NOT EXISTS "primaryConversionAction" TEXT,
  ADD COLUMN IF NOT EXISTS "detectedFeaturesJson" JSONB,
  ADD COLUMN IF NOT EXISTS "currency" TEXT,
  ADD COLUMN IF NOT EXISTS "languages" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

-- 4. Additive 10-state machine & domain verification columns on Integration
ALTER TABLE "Integration"
  ADD COLUMN IF NOT EXISTS "connectionState" TEXT,
  ADD COLUMN IF NOT EXISTS "verifiedDomainMatch" BOOLEAN,
  ADD COLUMN IF NOT EXISTS "verifiedDomainCheckedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "permissionLevel" TEXT,
  ADD COLUMN IF NOT EXISTS "lastErrorCode" TEXT,
  ADD COLUMN IF NOT EXISTS "lastErrorAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "lastDataDate" DATE;

-- 5. Scope GscDailyMetric unique index by projectId to eliminate cross-tenant property collisions
DROP INDEX IF EXISTS "GscDailyMetric_propertyId_date_grain_query_page_country_dev_key";
CREATE UNIQUE INDEX IF NOT EXISTS "GscDailyMetric_projectId_propertyId_date_grain_query_page_c_key"
  ON "GscDailyMetric"("projectId", "propertyId", "date", "grain", "query", "page", "country", "device");

-- 6. Tenant-scope SolutionCardCache to prevent cross-tenant brand/copy leaks
ALTER TABLE "SolutionCardCache"
  ADD COLUMN IF NOT EXISTS "tenantScope" TEXT NOT NULL DEFAULT 'global',
  ADD COLUMN IF NOT EXISTS "organizationId" TEXT,
  ADD COLUMN IF NOT EXISTS "projectId" TEXT,
  ADD COLUMN IF NOT EXISTS "domain" TEXT;

DROP INDEX IF EXISTS "SolutionCardCache_checkId_platform_businessType_rulesVersion_key";
CREATE UNIQUE INDEX IF NOT EXISTS "SolutionCardCache_tenantScope_checkId_platform_businessType_key"
  ON "SolutionCardCache"("tenantScope", "checkId", "platform", "businessType", "rulesVersion");
CREATE INDEX IF NOT EXISTS "SolutionCardCache_organizationId_projectId_idx"
  ON "SolutionCardCache"("organizationId", "projectId");

-- 7. Additive tenant column on AuditFindingFeedback
ALTER TABLE "AuditFindingFeedback"
  ADD COLUMN IF NOT EXISTS "organizationId" TEXT;

-- 8. Immutable AuditSnapshot (Single Source of Truth per completed crawl)
CREATE TABLE IF NOT EXISTS "AuditSnapshot" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "userId" TEXT,
  "projectId" TEXT NOT NULL,
  "crawlJobId" TEXT NOT NULL,
  "requestedDomain" TEXT NOT NULL,
  "finalDomain" TEXT NOT NULL,
  "crawlStartedAt" TIMESTAMP(3),
  "crawlCompletedAt" TIMESTAMP(3),
  "crawlerVersion" TEXT NOT NULL DEFAULT '3.0.0',
  "rulesVersion" TEXT NOT NULL DEFAULT '3.0.0',
  "scoringVersion" TEXT NOT NULL DEFAULT '3.0.0',
  "aiModelVersion" TEXT,
  "reportVersion" TEXT NOT NULL DEFAULT '3.0.0',
  "deviceType" TEXT NOT NULL DEFAULT 'desktop',
  "userAgent" TEXT,
  "geographicRegion" TEXT,
  "language" TEXT,
  "crawlDepthLimit" INTEGER NOT NULL DEFAULT 10,
  "pageLimit" INTEGER,
  "crawlConfigJson" JSONB,
  "renderingConfigJson" JSONB,
  "integrationStatusJson" JSONB,
  "crawlCoverageJson" JSONB,
  "businessProfileJson" JSONB,
  "evidenceSummaryJson" JSONB,
  "issueRecordsJson" JSONB NOT NULL,
  "rootCausesJson" JSONB NOT NULL,
  "scoreBreakdownJson" JSONB NOT NULL,
  "reconciliationJson" JSONB NOT NULL,
  "qualityGateJson" JSONB,
  "healthScore" INTEGER,
  "healthStatus" TEXT NOT NULL DEFAULT 'SCORED',
  "contentHash" TEXT NOT NULL,
  "isLocked" BOOLEAN NOT NULL DEFAULT true,
  "lockedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AuditSnapshot_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "AuditSnapshot_crawlJobId_key" ON "AuditSnapshot"("crawlJobId");
CREATE INDEX IF NOT EXISTS "AuditSnapshot_organizationId_projectId_createdAt_idx" ON "AuditSnapshot"("organizationId", "projectId", "createdAt");
CREATE INDEX IF NOT EXISTS "AuditSnapshot_projectId_createdAt_idx" ON "AuditSnapshot"("projectId", "createdAt");

-- 9. Expiring, revocable signed share links bound to AuditSnapshot
CREATE TABLE IF NOT EXISTS "AuditShareLink" (
  "id" TEXT NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "projectId" TEXT NOT NULL,
  "snapshotId" TEXT NOT NULL,
  "viewType" TEXT NOT NULL DEFAULT 'executive',
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "revokedAt" TIMESTAMP(3),
  "createdBy" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AuditShareLink_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AuditShareLink_snapshotId_fkey" FOREIGN KEY ("snapshotId") REFERENCES "AuditSnapshot"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "AuditShareLink_tokenHash_key" ON "AuditShareLink"("tokenHash");
CREATE INDEX IF NOT EXISTS "AuditShareLink_organizationId_projectId_idx" ON "AuditShareLink"("organizationId", "projectId");
CREATE INDEX IF NOT EXISTS "AuditShareLink_expiresAt_idx" ON "AuditShareLink"("expiresAt");

-- 10. Per-URL multi-stage evidence records
CREATE TABLE IF NOT EXISTS "UrlEvidence" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT,
  "projectId" TEXT,
  "crawlJobId" TEXT NOT NULL,
  "pageId" TEXT,
  "normalizedUrl" TEXT NOT NULL,
  "rawHtmlSha256" TEXT,
  "renderedHtmlSha256" TEXT,
  "transferBytes" INTEGER,
  "decodedHtmlBytes" INTEGER,
  "earlyDomJson" JSONB,
  "settledDomJson" JSONB,
  "visibleContentJson" JSONB,
  "rawVsRenderedDiffJson" JSONB,
  "failedResourcesJson" JSONB,
  "structuredDataJson" JSONB,
  "canonicalAnalysisJson" JSONB,
  "parameterAnalysisJson" JSONB,
  "contentSignalsJson" JSONB,
  "capturedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "UrlEvidence_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "UrlEvidence_crawlJobId_normalizedUrl_key" ON "UrlEvidence"("crawlJobId", "normalizedUrl");
CREATE INDEX IF NOT EXISTS "UrlEvidence_crawlJobId_idx" ON "UrlEvidence"("crawlJobId");
CREATE INDEX IF NOT EXISTS "UrlEvidence_projectId_normalizedUrl_idx" ON "UrlEvidence"("projectId", "normalizedUrl");

-- 11. Directed internal link graph edges
CREATE TABLE IF NOT EXISTS "InternalLinkEdge" (
  "id" TEXT NOT NULL,
  "crawlJobId" TEXT NOT NULL,
  "sourcePageId" TEXT,
  "targetPageId" TEXT,
  "sourceUrl" TEXT NOT NULL,
  "targetUrl" TEXT NOT NULL,
  "originalHref" TEXT NOT NULL,
  "resolvedUrl" TEXT NOT NULL,
  "finalDestination" TEXT NOT NULL,
  "anchorText" TEXT,
  "domLocation" TEXT NOT NULL DEFAULT 'body',
  "linkPlacement" TEXT NOT NULL DEFAULT 'contextual',
  "sourceStage" TEXT NOT NULL DEFAULT 'RAW',
  "isNofollow" BOOLEAN NOT NULL DEFAULT false,
  "isJsOnlyControl" BOOLEAN NOT NULL DEFAULT false,
  "discoveredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "InternalLinkEdge_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "InternalLinkEdge_crawlJobId_sourceUrl_idx" ON "InternalLinkEdge"("crawlJobId", "sourceUrl");
CREATE INDEX IF NOT EXISTS "InternalLinkEdge_crawlJobId_finalDestination_idx" ON "InternalLinkEdge"("crawlJobId", "finalDestination");
CREATE INDEX IF NOT EXISTS "InternalLinkEdge_crawlJobId_linkPlacement_idx" ON "InternalLinkEdge"("crawlJobId", "linkPlacement");

-- 12. Persistent 7-status IssueWorkflow & threaded IssueComment
CREATE TABLE IF NOT EXISTS "IssueWorkflow" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "projectId" TEXT NOT NULL,
  "fingerprint" TEXT NOT NULL,
  "groupKey" TEXT,
  "issueType" TEXT NOT NULL,
  "affectedUrl" TEXT,
  "status" TEXT NOT NULL DEFAULT 'OPEN',
  "assigneeUserId" TEXT,
  "intentionalReason" TEXT,
  "disputeReason" TEXT,
  "disputedAt" TIMESTAMP(3),
  "lastVerifiedAt" TIMESTAMP(3),
  "lastVerificationJson" JSONB,
  "beforeEvidenceJson" JSONB,
  "afterEvidenceJson" JSONB,
  "historyJson" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "updatedBy" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "IssueWorkflow_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "IssueWorkflow_projectId_fingerprint_key" ON "IssueWorkflow"("projectId", "fingerprint");
CREATE INDEX IF NOT EXISTS "IssueWorkflow_organizationId_projectId_status_idx" ON "IssueWorkflow"("organizationId", "projectId", "status");
CREATE INDEX IF NOT EXISTS "IssueWorkflow_projectId_issueType_idx" ON "IssueWorkflow"("projectId", "issueType");

CREATE TABLE IF NOT EXISTS "IssueComment" (
  "id" TEXT NOT NULL,
  "workflowId" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "projectId" TEXT NOT NULL,
  "authorUserId" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "IssueComment_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "IssueComment_workflowId_fkey" FOREIGN KEY ("workflowId") REFERENCES "IssueWorkflow"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "IssueComment_workflowId_createdAt_idx" ON "IssueComment"("workflowId", "createdAt");
CREATE INDEX IF NOT EXISTS "IssueComment_organizationId_projectId_idx" ON "IssueComment"("organizationId", "projectId");
