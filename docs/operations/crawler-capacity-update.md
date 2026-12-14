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

## Completed follow-up work (December 14)

Frontier claims now use one PostgreSQL SKIP LOCKED batch with an additive index; link claims use bounded Redis pipelines. Issue writes use createMany under a per-crawl transaction advisory lock, preserving existing dedup keys without deleting historical data. Redis atomically reserves unique render URLs across workers. Replayed URLs reuse reservations.

Crawler workers support explicit `orchestrate,fetch,render,finalize,pagespeed` roles (default `all`). These controls apply to crawler queues, not every application background consumer. Origin pacing and transient failures use delayed BullMQ jobs so sleeps do not occupy page slots. Retry budgets and crawl deadlines are enforced; render deadlines close the page. PageSpeed quota cooldown is shared through Redis. Final graph/scoring work runs in its own retry queue with a renewable lease and ownership checks before publication; exhausted finalization records a visible failure and preserves page data.

Private S3-compatible snapshot storage supports compressed reads, immutable writes, scoped deletion and paginated retention. Local storage still works for a single host/shared mount. Storage failures keep database evidence fallback; repeated failed writes have a short circuit breaker. This does not provision a bucket or repair host networking.

## Deployment and validation

1. First repair and verify IMMUNITY09 connectivity to IMMUNITY03 PostgreSQL/Redis. December 14 read-only probes found both destination ports unreachable from WSL and a rapidly restarting secondary worker. Check Windows portproxy, WSL addresses, Tailscale ACLs and the narrowly scoped firewall rule described in `deploy-immunity03.md`. Do not expose either port publicly.
2. Back up PostgreSQL, private environment files and snapshot volumes. Drain customer crawls and crawl/page/render/finalization queues before switching fairness or mixing releases. Preserve queued work; do not flush Redis. Stop old consumers before starting the new fleet.
3. Build the same committed backend release on both hosts with Node 24 and the checked-in lockfile. Run `prisma migrate deploy` once through the API entrypoint (the worker deliberately skips migrations). The new frontier index is additive; building it can block writes on a large frontier, so use a maintenance window. Keep previous images.
4. Keep existing fetch concurrency 4 initially on each host, browser/render slots 1 each, finalization 1 and global PageSpeed 2. Both machines have 2 physical cores/4 threads and only about 6.7 GiB assigned to WSL. Raising orchestration concurrency does not create hardware capacity. Use `CRAWLER_WORKER_ROLES=all` initially; when splitting roles, ensure the fleet has every consumer, including `crawl-finalize` and `page-speed`. Dedicated render role requires split rendering enabled.
5. Cross-host snapshot access requires shared storage. Configure identical private `STORAGE_PROVIDER=s3`, `S3_BUCKET`, `S3_PREFIX`, region, endpoint, path-style setting and credentials/permissions on API and both workers. Grant only this bucket/prefix's read, write, list and delete permissions. Use HTTPS outside a trusted private transport. Never commit real credentials.
6. Before switching storage, run `node scripts/migrate-snapshots.cjs` in **each old snapshot volume** for a dry run, then `node scripts/migrate-snapshots.cjs --upload --verify` with private S3 settings available. The script preserves local files and old database locators; S3 mode falls back to migrated objects by filename. A conflicting old basename aborts rather than overwriting evidence. Resolve such a conflict with a separately reviewed locator migration before promotion. Keep both originals and the bucket through rollback; old images cannot read new S3-only locators.
7. After backend build, run `node scripts/crawler-preflight.cjs --storage-roundtrip` under each service's private runtime settings. This checks DB/index, Redis policy, queue counts/consumer counts and a synthetic storage write/read/delete. Confirm nonzero consumers for crawl-jobs, page-fetch, page-render (when enabled), crawl-finalize and page-speed. Also write a synthetic snapshot from a worker and read it through the API host to verify actual cross-host connectivity; the independent-client local protocol fixture cannot establish production permissions or routing.
8. Enable `CRAWL_FAIR_SCHEDULING=true` on the entire fleet only after draining old jobs. Start with dispatch window 12 and tenant slots 4; measure before increasing. Set `CRAWL_MAX_RENDERED_PAGES=1500` if promising complete automatic rendering for 1500-page sites. An explicit lower per-job budget still wins. `CRAWL_RENDER_ALL_PAGES=true` forces all pages through Chromium and costs substantially more. Crawl page count and optional PageSpeed sample count are separate.
9. Start representative smoke crawls, compare URL inventory/content/headings/links/schema and raw/rendered evidence, then run the 20-site benchmark below. Monitor CPU, memory, queue age, per-stage time, DB connections and origin failures. Review 429/robots exclusions rather than forcing origin rates. Roll back as a coordinated fleet after draining; leave the additive index and preserve snapshots. Do not drop database or Redis volumes.

## Reproducible capacity benchmark

`node scripts/crawl-capacity-benchmark.cjs --help` explains the dry-run/default and explicit `--run`. Provide a private JSON array of exactly 20 distinct authorised websites, each with `websiteId`, optional `label`, and `tokenEnv` naming an environment variable containing that customer's bearer token. Example entry: `{ "websiteId": "owned-site-id", "label": "business-1", "tokenEnv": "BENCH_USER_1" }`. Never store the real token in that file or Git.

Set `CRAWL_BENCH_API_URL`, `CRAWL_BENCH_TARGETS` and optionally `CRAWL_BENCH_REPORT`. Use normal accounts with sufficient page allowance and sites with at least 1500 eligible distinct pages. The explicit run submits all audits together and passes only if every audit finishes within one hour from submission, with at least 1500 successful pages carrying required evidence. It rejects partial coverage, failed audits, insufficient plan limits and reused old jobs. It does not auto-cancel ongoing audits when the deadline expires. A complete smaller website is valid product behavior but cannot prove a 1500-page capacity target.

These changes reduce database round trips, worker occupancy and duplicate browser work. Local correctness tests do not establish a percentage speed gain or prove 30,000 pages/hour on these two machines. That remains a measured production/staging result.

## Windows startup connection repair

Run the committed `scripts/repair-immunity03-network.ps1` on IMMUNITY03. It starts the existing GrowthX-Fresh-WSL scheduled keepalive, verifies database/Redis loopback endpoints, and reinstates only the existing private portproxy mappings and source-restricted firewall rule. It refuses to broaden exposure when WSL is unavailable. Verify both ports from IMMUNITY09 after it finishes.

The committed `deploy/crawler-small-fleet.json` is the initial two-host profile. It enables fair scheduling only on drained queues, caps browsers at one per host and temporarily keeps a capped HTML copy for every page in PostgreSQL because no private S3 bucket is configured. This preserves API access to new worker evidence across hosts, with increased database storage cost. The existing DB HTML field cap remains 128 KiB in string units; full gzip snapshots stay on each writer until shared S3 is configured. Full-page extraction precedes this storage cap. Switch to shared S3 and the homepage-only DB policy after migrating and verifying both volumes. `scripts/prepare-crawler-runtime.py` creates private resolved runtime/rollback configs from the actual running service environments without printing secrets. Point watchdog `COMPOSE_FILE` at the release runtime JSON and set `GROWTHX_COMPOSE_ENV_FILE` to the existing private env file so reboot recovery retains the pinned release.

Verified December 14 connection repair: starting the existing WSL keepalive restored Windows loopback access. Recreating (delete/add) the two existing private portproxy entries restored actual listeners; merely updating the entries and restarting IP Helper did not. The boot repair is installed at `C:\ProgramData\Reigel\repair-network.ps1` under the source-controlled procedure. The on-demand/startup task `Reigel-Repair-Private-Ports` runs it independently of SSH as the existing Windows account; its wrapper records errors in `network-repair.log`. Do not restart IP Helper directly over SSH: Tailscale is a dependent service and must be restored by an independent task. Verify PostgreSQL SELECT 1 and Redis PONG from inside the remote worker, not just that Windows is online.

Install the boot repair reproducibly by running `scripts/install-immunity03-network-repair.ps1` in Windows as the existing administrator. It installs the committed repair script and an independent startup task with error capture; `-RunNow` explicitly runs the repair and can briefly reset private DB connections. Its five-minute task limit allows WSL to start on these small hosts.

For this rollout, install `deploy/immunity03-watchdog-release.conf` as a systemd drop-in for `reigel-fresh-watchdog.service`, reload systemd, and restart just the watchdog after activation. The process-only stop policy preserves its detached healthy Cloudflare tunnel while the controller restarts. It pins recovery to the resolved release JSON instead of rebuilding the older host checkout. The file contains a public tunnel identifier, not its credentials.
