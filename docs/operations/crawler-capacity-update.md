# Crawler capacity and coverage update

This release improves the existing crawler without changing dashboard/API contracts or the database schema. It does not establish a measured user capacity or a one-hour SLA.

## Implemented

- Sitemap discovery depth no longer implies homepage identity. Real root and explicit audit landing URLs retain homepage handling.
- Automatic PageSpeed sampling is six total URLs per crawl by default, with one slot reserved for the homepage. Redis enforces the sample across workers. A dedicated BullMQ `page-speed` queue has shared global concurrency two, rather than using page-fetch slots or unbounded HTTP calls.
- Images and schemas are replaced in bounded batches inside a transaction. Link writes are bounded and awaited; a failed graph write retries the page instead of silently settling incomplete evidence. Replayed page attempts replace derived children rather than appending duplicates.
- The fair dispatcher uses an aggregate active-frontier count instead of per-tenant/per-site count queries. Its window includes rendering work, and its renewable lock is checked before new claims. Stale recovery recognises deterministic render handoffs. Actual robots delays and the resolved execution deadline survive fair dispatch.
- Origin spacing and Retry-After backoff use Redis reservations across worker processes. Explicit long origin delays are no longer shortened to ten seconds. This can make restricted sites take longer; the alternative would violate origin policy.
- Snapshot identity uses a full URL hash plus a UUID. Rendered pages preserve raw and rendered compressed snapshots separately through references in existing evidence JSON, falling back to DB HTML if storage fails. Existing file locators and cleanup prefixes remain readable.
- Full-browser configuration explicitly forces browser execution instead of only removing a render-budget cap. Conditional HTTP reuse is disabled in that mode so an unchanged HTML shell cannot suppress required browser evidence. Automatic mode's default budget remains unchanged; choose a sufficient total render budget for supported site sizes.
- New bounded-label `growthx_crawl_stage_duration_seconds` histograms record fetch, extraction and persistence/analysis/discovery time. These are pipeline timings, not the audited origin's response time.

## Offline validation

Run from repository root:

```sh
npm test --workspace=growthx-ai-crawler -- --runInBand src/modules/crawler src/modules/queue src/modules/graph src/modules/performance src/modules/security src/storage
npx --workspace=growthx-ai-crawler tsc --noEmit --incremental false
```

The optional Redis integration suite needs a local `redis-server` binary:

```sh
RUN_CRAWLER_REDIS_TESTS=1 npm test --workspace=growthx-ai-crawler -- --runInBand --runTestsByPath src/modules/crawler/capacity-redis.integration.spec.ts
```

It creates a disposable Redis over a private Unix socket, never uses application credentials, and removes it after the tests. Coverage includes cross-client origin spacing/Retry-After, a globally shared PageSpeed sample, enqueue failure recovery and deterministic handoff identity. Unit fixtures cover 1,500 sitemap pages without truncating processing, 20 independent tenant turns, browser queue ownership, failed writes/retries and same-millisecond snapshot uniqueness. These are correctness tests, not a real throughput benchmark.

## Deployment when the existing servers return

1. Build and deploy the same committed release to the API and every worker. Preserve the private environment, database and snapshot volumes. Do not run old and new accounting/handoff code together as a steady deployment.
2. Drain existing crawls and both static/render queues before enabling or disabling `CRAWL_FAIR_SCHEDULING`. Old jobs may have different handoff identities. Do not clear pending customer work to switch modes.
3. Keep concurrency conservative until actual CPU, WSL/container memory and database limits have been inspected. This release does not raise production fetch/browser concurrency or automatically enable fair scheduling.
4. Keep `CRAWL_MAX_AUTO_PSI_PAGES`, `CRAWL_PSI_CONCURRENCY`, fairness and render-budget settings consistent across services. Root Compose explicitly forwards these controls. Six PageSpeed samples do not mean only six pages are crawled: it limits the separate external performance measurements.
5. For automatic rendering of a 1,500-page audit, configure a total render allowance sufficient for all required pages, such as `CRAWL_MAX_RENDERED_PAGES=1500`, subject to any explicit per-job lower budget. This is not the simultaneous-browser count. `CRAWL_RENDER_ALL_PAGES=true` forces every eligible page through the browser and can substantially increase CPU usage.
6. Local Docker volumes do not span hosts. Mount a genuinely shared snapshot directory at the same container path on API and workers before relying on cross-host snapshot reads. An S3/object-store adapter is not implemented by this release. Verify read/delete/restore before promotion.
7. Test a small representative cohort, then all 20 audits together. Include HTML, SSR, CSR, ecommerce, language landing paths, slow APIs and rate-limited origins. Compare URL inventory, rendered content, headings, links, schemas, failures and evidence—not only the page counter. Keep the prior images for rollback.

## Still needs measured follow-up

- Inspect both servers and measure cold first crawls versus conditional rechecks.
- Validate 30,000 eligible page results with all 20 audits finishing within 60 minutes of submission; target 45 minutes on representative supported workloads. Never pass by truncating crawls or skipping required rendering.
- Tune process count, fair window, per-tenant slots, browser slots and combined Prisma pools based on observed queue wait, CPU, memory, origin latency and DB time.
- Further optimize frontier batch claims and per-link Redis checks if measurements show them dominating. Issue insertion remains the existing logic; safe bulk issue upserts need a separate deduplication/uniqueness design.
- Explicit worker-role isolation, deadline-aware delayed retries, atomic total render reservations, stronger finalization leases and a shared object-store adapter remain follow-up work. They are not silently claimed as complete by this release.
- Provider quota cooldown currently remains process-local; the new queue bounds aggregate concurrent PageSpeed requests but does not share that cooldown.

The servers being offline prevents live verification. It does not prevent local code review, unit regression tests and isolated Redis correctness tests.
