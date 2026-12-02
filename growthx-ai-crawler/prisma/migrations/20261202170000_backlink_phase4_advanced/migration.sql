-- Phase 4 Backlink Intelligence 2.0: Decision Feedback & Growth Autopilot Settings
CREATE TABLE IF NOT EXISTS "BacklinkDecisionFeedback" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "decisionId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "note" TEXT,
    "actorId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BacklinkDecisionFeedback_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "BacklinkDecisionFeedback_projectId_decisionId_key"
    ON "BacklinkDecisionFeedback"("projectId", "decisionId");
CREATE INDEX IF NOT EXISTS "BacklinkDecisionFeedback_projectId_status_idx"
    ON "BacklinkDecisionFeedback"("projectId", "status");

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'BacklinkDecisionFeedback_projectId_fkey'
    ) THEN
        ALTER TABLE "BacklinkDecisionFeedback"
            ADD CONSTRAINT "BacklinkDecisionFeedback_projectId_fkey"
            FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;

CREATE TABLE IF NOT EXISTS "BacklinkAutopilotSettings" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "dailyVerificationEnabled" BOOLEAN NOT NULL DEFAULT true,
    "weeklyCompetitorRefreshEnabled" BOOLEAN NOT NULL DEFAULT true,
    "tenDayRecommendationRefreshEnabled" BOOLEAN NOT NULL DEFAULT true,
    "monthlyImpactReportEnabled" BOOLEAN NOT NULL DEFAULT true,
    "maxDailyVerifications" INTEGER NOT NULL DEFAULT 25,
    "monthlyBudgetCapUsd" DOUBLE PRECISION,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BacklinkAutopilotSettings_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "BacklinkAutopilotSettings_projectId_key"
    ON "BacklinkAutopilotSettings"("projectId");

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'BacklinkAutopilotSettings_projectId_fkey'
    ) THEN
        ALTER TABLE "BacklinkAutopilotSettings"
            ADD CONSTRAINT "BacklinkAutopilotSettings_projectId_fkey"
            FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;
