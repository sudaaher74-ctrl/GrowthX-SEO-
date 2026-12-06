CREATE TABLE "ProjectCrawlPageCharge" (
 "crawlJobId" TEXT NOT NULL, "urlHash" TEXT NOT NULL, "projectId" TEXT NOT NULL,
 "month" TIMESTAMP(3) NOT NULL, "chargedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY ("crawlJobId", "urlHash")
);
CREATE INDEX "ProjectCrawlPageCharge_projectId_month_idx" ON "ProjectCrawlPageCharge" ("projectId", "month");
-- Count pages already stored this month when introducing the limit.
INSERT INTO "ProjectCrawlPageCharge" ("crawlJobId", "urlHash", "projectId", "month", "chargedAt")
SELECT p."crawlJobId", encode(sha256(convert_to(p.url, 'UTF8')), 'hex'), COALESCE(w."projectId", CASE WHEN w.scope LIKE 'competitor:%' THEN substring(w.scope from 12) END),
 date_trunc('month', p."crawledAt"), p."crawledAt"
FROM "Page" p JOIN "CrawlJob" j ON j.id=p."crawlJobId" JOIN "Website" w ON w.id=j."websiteId"
WHERE p."crawledAt" >= date_trunc('month', CURRENT_TIMESTAMP AT TIME ZONE 'UTC')
 AND (w."projectId" IS NOT NULL OR w.scope LIKE 'competitor:%')
ON CONFLICT DO NOTHING;
