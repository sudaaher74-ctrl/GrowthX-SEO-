-- Phase 1 Backlink Intelligence 2.0 Data Foundation
-- 1. Optional unified provenance columns on Backlink (idempotent)
ALTER TABLE "Backlink" ADD COLUMN IF NOT EXISTS "surroundingText" TEXT;
ALTER TABLE "Backlink" ADD COLUMN IF NOT EXISTS "sourceCanonical" TEXT;
ALTER TABLE "Backlink" ADD COLUMN IF NOT EXISTS "destinationCanonical" TEXT;
ALTER TABLE "Backlink" ADD COLUMN IF NOT EXISTS "redirectChain" JSONB;
ALTER TABLE "Backlink" ADD COLUMN IF NOT EXISTS "providerRank" INTEGER;
ALTER TABLE "Backlink" ADD COLUMN IF NOT EXISTS "providerSpamScore" DOUBLE PRECISION;
ALTER TABLE "Backlink" ADD COLUMN IF NOT EXISTS "providerFirstSeenAt" TIMESTAMP(3);
ALTER TABLE "Backlink" ADD COLUMN IF NOT EXISTS "confidenceScore" INTEGER;

-- 2. BacklinkApiUsageLedger for per-request cost accounting & monthly budget caps
CREATE TABLE IF NOT EXISTS "BacklinkApiUsageLedger" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "organizationId" TEXT,
    "provider" TEXT NOT NULL DEFAULT 'dataforseo',
    "endpoint" TEXT NOT NULL,
    "target" TEXT NOT NULL,
    "rowsReturned" INTEGER NOT NULL DEFAULT 0,
    "costUsd" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "cacheHit" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'SUCCESS',
    "errorCode" TEXT,
    "durationMs" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BacklinkApiUsageLedger_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "BacklinkApiUsageLedger_projectId_createdAt_idx" ON "BacklinkApiUsageLedger"("projectId", "createdAt");
CREATE INDEX IF NOT EXISTS "BacklinkApiUsageLedger_organizationId_createdAt_idx" ON "BacklinkApiUsageLedger"("organizationId", "createdAt");
CREATE INDEX IF NOT EXISTS "BacklinkApiUsageLedger_provider_endpoint_createdAt_idx" ON "BacklinkApiUsageLedger"("provider", "endpoint", "createdAt");

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'BacklinkApiUsageLedger_projectId_fkey'
    ) THEN
        ALTER TABLE "BacklinkApiUsageLedger"
            ADD CONSTRAINT "BacklinkApiUsageLedger_projectId_fkey"
            FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;
