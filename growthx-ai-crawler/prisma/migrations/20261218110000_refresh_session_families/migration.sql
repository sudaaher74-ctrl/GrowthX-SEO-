ALTER TABLE "RefreshSession" ADD COLUMN "familyId" TEXT;
CREATE INDEX "RefreshSession_userId_familyId_idx" ON "RefreshSession"("userId", "familyId");
