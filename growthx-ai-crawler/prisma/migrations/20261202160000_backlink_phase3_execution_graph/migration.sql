-- Phase 3 Backlink Intelligence 2.0: Opportunity-to-Outcome Execution Graph (17-state lifecycle)
CREATE TABLE IF NOT EXISTS "BacklinkExecutionOpportunity" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "sourceDomain" TEXT NOT NULL,
    "sourcePage" TEXT,
    "targetPage" TEXT,
    "opportunityType" TEXT NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'DISCOVERED',
    "fitScore" INTEGER NOT NULL DEFAULT 0,
    "policyRisk" TEXT NOT NULL DEFAULT 'LOW',
    "confidence" INTEGER NOT NULL DEFAULT 0,
    "effort" TEXT NOT NULL DEFAULT 'MEDIUM',
    "businessRelevance" TEXT NOT NULL,
    "evidence" JSONB NOT NULL DEFAULT '[]',
    "recommendedAction" TEXT NOT NULL,
    "readinessState" TEXT NOT NULL DEFAULT 'UNKNOWN',
    "readinessReason" TEXT,
    "fixOpportunityId" TEXT,
    "outreachItemId" TEXT,
    "approvedByUserId" TEXT,
    "approvedAt" TIMESTAMP(3),
    "verifiedBacklinkId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BacklinkExecutionOpportunity_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "BacklinkExecutionOpportunity_projectId_fingerprint_key"
    ON "BacklinkExecutionOpportunity"("projectId", "fingerprint");
CREATE INDEX IF NOT EXISTS "BacklinkExecutionOpportunity_projectId_state_updatedAt_idx"
    ON "BacklinkExecutionOpportunity"("projectId", "state", "updatedAt");

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'BacklinkExecutionOpportunity_projectId_fkey'
    ) THEN
        ALTER TABLE "BacklinkExecutionOpportunity"
            ADD CONSTRAINT "BacklinkExecutionOpportunity_projectId_fkey"
            FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

CREATE TABLE IF NOT EXISTS "BacklinkLifecycleEvent" (
    "id" TEXT NOT NULL,
    "opportunityId" TEXT NOT NULL,
    "fromState" TEXT,
    "toState" TEXT NOT NULL,
    "actorType" TEXT NOT NULL DEFAULT 'SYSTEM',
    "actorId" TEXT,
    "reason" TEXT NOT NULL,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BacklinkLifecycleEvent_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "BacklinkLifecycleEvent_opportunityId_createdAt_idx"
    ON "BacklinkLifecycleEvent"("opportunityId", "createdAt");

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'BacklinkLifecycleEvent_opportunityId_fkey'
    ) THEN
        ALTER TABLE "BacklinkLifecycleEvent"
            ADD CONSTRAINT "BacklinkLifecycleEvent_opportunityId_fkey"
            FOREIGN KEY ("opportunityId") REFERENCES "BacklinkExecutionOpportunity"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;
