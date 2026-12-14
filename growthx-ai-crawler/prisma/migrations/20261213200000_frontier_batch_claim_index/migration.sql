-- Additive index for bounded FIFO claims. No crawl rows are rewritten.
CREATE INDEX IF NOT EXISTS "CrawlFrontier_crawlJobId_state_depth_createdAt_id_idx"
ON "CrawlFrontier" ("crawlJobId", "state", "depth", "createdAt", "id");
