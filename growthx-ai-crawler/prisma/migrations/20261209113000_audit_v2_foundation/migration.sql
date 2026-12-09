-- Audit V2 Foundation (100% additive & backward-compatible)
ALTER TABLE "ProjectBusinessProfile"
  ADD COLUMN IF NOT EXISTS "businessTypeV2" TEXT,
  ADD COLUMN IF NOT EXISTS "platformDetected" TEXT,
  ADD COLUMN IF NOT EXISTS "userOverrideType" TEXT,
  ADD COLUMN IF NOT EXISTS "classificationSignals" JSONB;

CREATE TABLE IF NOT EXISTS "SolutionCardCache" (
  "id" TEXT NOT NULL,
  "checkId" TEXT NOT NULL,
  "platform" TEXT NOT NULL,
  "businessType" TEXT NOT NULL,
  "rulesVersion" TEXT NOT NULL DEFAULT '2.0.0',
  "cardJson" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SolutionCardCache_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "SolutionCardCache_checkId_platform_businessType_rulesVersion_key"
  ON "SolutionCardCache"("checkId", "platform", "businessType", "rulesVersion");
CREATE INDEX IF NOT EXISTS "SolutionCardCache_checkId_idx" ON "SolutionCardCache"("checkId");

CREATE TABLE IF NOT EXISTS "AuditFindingFeedback" (
  "id" TEXT NOT NULL,
  "projectId" TEXT NOT NULL,
  "crawlJobId" TEXT,
  "issueType" TEXT NOT NULL,
  "affectedUrl" TEXT,
  "feedbackKind" TEXT NOT NULL,
  "businessType" TEXT,
  "platform" TEXT,
  "reason" TEXT,
  "createdBy" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AuditFindingFeedback_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "AuditFindingFeedback_projectId_createdAt_idx"
  ON "AuditFindingFeedback"("projectId", "createdAt");
CREATE INDEX IF NOT EXISTS "AuditFindingFeedback_issueType_feedbackKind_idx"
  ON "AuditFindingFeedback"("issueType", "feedbackKind");
