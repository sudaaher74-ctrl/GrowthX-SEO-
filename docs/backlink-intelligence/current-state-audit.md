# Reigel Backlink Intelligence 2.0 — Phase 0 Current-State Audit

**Audit Date:** 2026-12-02  
**Audited Commit:** `ddefbff5` (`main`)  
**Scope:** End-to-end verification of `growthx-ai-seo` (Next.js frontend), `growthx-ai-crawler` (NestJS backend, BullMQ workers, Prisma schema/migrations), adjacent Reigel modules, git history (including PR #116 & PR #117), and live Jest test execution.

---

## 1. Executive Summary & Verified Completion Methodology

### Git & PR History Verification
- **PR #116 (`03d0b064`, merged 2026-10-22):** Delivered the core in-house Backlink Intelligence module (`BacklinksService`, `BacklinkFetcher`, `BacklinkQueue`, `BacklinkAnalyticsService`, `backlink-evidence.ts`, explorer/profile/changes endpoints, and initial frontend workspace).
- **PR #117 (`41fce014`, merged 2026-10-22):** Delivered automatic backlink discovery (`BacklinkDiscovery`, `PublicBacklinkIndex` Common Crawl WAT reverse index, Wikimedia `exturlusage`, homepage footprint crawl, and `BacklinkDiscoveryPanel`).
- **Subsequent commits on `main`:**
  - `cb4be0e8` / `35dd1c12`: Recommendation Intelligence 3.0 (`RecommendationService`, deterministic article gap engine, `RecommendationDiscovery` UI).
  - `febb327e`: Initial DataForSEO Backlinks v3 integration (`DataForSeoBacklinksService`, `BacklinkIntelligenceService`, `BacklinkDomainSnapshot` model — **without a Prisma migration**).
  - `2bf3bbd0` / `10cd70ff` / `67bffd6c`: Competitor Link Gap UI, Overview charts, client-side Disavow workspace.
  - `83288db4`: `FindingSyncService` hook on `BacklinkDiscovery.onDiscoveryCompleted` + `BacklinksAdapter`.
  - `69f98b4c`: `BacklinkOutreachService` (`BacklinkOutreachItem` migration) + `BacklinkOutreachRecovery` UI + `BACKLINK_RECOVERED` ledger event.

### Verified Completion Percentage (36 Capabilities Audited)

Every capability in the Backlink Intelligence 2.0 Master Specification was traced end-to-end (Frontend → API Client → Controller → Service → Worker/Queue → Prisma/Migration → External Source → Tests) and classified strictly:

| Classification | Count | Share of 36 |
|---|---:|---:|
| **Completed and functional** | 6 | **16.7%** |
| **Implemented but partially functional** | 17 | **47.2%** |
| **Implemented but broken** | 4 | **11.1%** |
| **Requires security review** | 1 | **2.8%** |
| **Missing** | 8 | **22.2%** |
| **Pure mock data (whole feature)** | 0* | **0.0%** |

> \*No entire feature is pure mock data, **but 4 specific UI/adapter surfaces contain hardcoded or fabricated claims**: `BacklinksAdapter.collect()` injects 3 static strategy findings on every project; `backlink-workspace.tsx:192-196` hardcodes `"Spam Shield: Protected"`; `backlink-overview.tsx:793-829` shows static playbook cards claiming `"converts over 30% into live dofollow links"`; `recommendation-discovery.tsx:179` hardcodes `"47,800+ public archive records"`.

**Documented Methodology:**
- **Strict Completed Rate:** `6 / 36 = 16.7%` (only features verified working end-to-end with no broken wiring, schema drift, or blocking defects).
- **Partially Functional Rate (reported separately):** `17 / 36 = 47.2%`.
- **Weighted Readiness Index** (`Completed = 1.0`, `Partial = 0.5`, `Security Review = 0.5`, `Broken = 0.0`, `Missing = 0.0`): `(6×1.0 + 17×0.5 + 1×0.5) / 36 = 15.0 / 36 = 41.7%`.

### Live Test Execution Results (`ddefbff5`)
Command: `cd growthx-ai-crawler && npx jest --runInBand src/modules/backlinks/ src/modules/search-intelligence/dataforseo.service.spec.ts --no-coverage`
- **Test Suites:** 10 passed, **2 failed**, **1 skipped** (13 total)
- **Tests:** 78 passed, **3 failed**, **9 skipped** (90 total)
- **Failures (verified root cause):**
  - `backlink-evidence.spec.ts:70` & `public-backlink-index.spec.ts:48,94`: `ssrf.ts:134-141` (`allowedHosts()`) automatically allowlists hostnames parsed from `HTTP_PROXY`/`HTTPS_PROXY`. When a local proxy points to `127.0.0.1`, `assertPublicUrl("http://127.0.0.1/")` fails to throw.
- **Skipped:** `backlinks.integration.spec.ts` (9 tests, skipped unless `BACKLINKS_INTEGRATION=true`).
- **Frontend Tests:** 0 unit/component tests; 1 Playwright E2E spec (`growthx-ai-seo/e2e/backlinks-live.spec.ts`) skipped by default with **7 stale/broken UI selectors** after the tab redesign.

---

## 2. Feature Coverage Matrix (36 Capabilities)

| # | Feature Name | Current Status | Frontend Status | Backend Status | Database Status | Evidence | Missing Functionality | Required Action | Priority |
|---|---|---|---|---|---|---|---|---|---|
| 1 | Backlink Explorer (Base) | Implemented but partially functional | `BacklinkExplorer` in `backlink-analysis.tsx:101-135` (7 filters, search, pagination; hardcodes `pageSize=50`) | `BacklinkAnalyticsService.explore()` (`backlink-analytics.service.ts:62-145`) | `Backlink` + `BacklinkSource` indexed | `GET /backlinks/explore` works; `api.backlinks.links` unused in UI | DataForSEO links view, dynamic pageSize, country/lang/topic filters, saved filters | Wire DataForSEO/unified explorer + fix `pageSize` | P1 |
| 2 | Referring Domain Reports | Implemented but partially functional | `backlink-analysis.tsx` (top 100) + `backlink-overview.tsx:369-490` (top 10 slice, broken drilldown subtitle) | `profile()` uses `referringDomain()` (eTLD+1); `report()` uses `hostOf()` (mismatch) | `BacklinkSource` + `BacklinkDomainSnapshot` | `api.backlinks.referringDomains` (`api-client.ts:676`) never called | Domain drilldown drawer, consistent eTLD+1 counting, server pagination | Unify eTLD+1 counting + add domain drilldown | P1 |
| 3 | Anchor Text Analysis | Implemented but partially functional | `backlink-analysis.tsx` + `backlink-overview.tsx:620-665` | `profile()` top 100 anchors + `getAnchors()` DataForSEO | `Backlink.anchorText` + `BacklinkDomainSnapshot.topAnchors` | `backlink-overview.tsx:629` mislabels local heuristic as `"Google SpamBrain Alert"`; green banner shown on empty list | Honest anchor classification, full pagination (`api.backlinks.anchors` unused) | Remove fake SpamBrain alert; fix empty state | P1 |
| 4 | Top Linked Pages | Completed and functional | `backlink-analysis.tsx` (`pages` sub-view) | `BacklinkAnalyticsService.profile()` top 100 pages + readiness join | `Backlink` + `Page` | Verified in `backlink-analytics.service.ts:265-285` | Page-level GSC/GA4/authority enrichment (see #19) | Preserve and extend in Engine 3 | P2 |
| 5 | Competitor Backlink Intersection & Link Gap | Implemented but partially functional | `CompetitorLinkGap` (`competitor-link-gap.tsx`) + `Intersection` (`backlink-analysis.tsx:87-99`) | `getCompetitorLinkGap()` + `syncCompetitorLinkGap()` + `profile()` | `Backlink` + `BacklinkDomainSnapshot` + `PublicBacklinkEdge` | `backlink-intelligence.service.ts:434-437` loads **all historical** snapshots unpaginated | Server pagination/sorting, latest-only snapshot query, background sync | Optimize query (`distinct`/latest), move sync to queue | P1 |
| 6 | New, Lost, Recovered & Changed Detection | Completed and functional | `Trend` & `Changes` in `backlink-analysis.tsx:69-85,137-146` | `absenceState()` (24h + 2-check rule) + `BacklinkChange` recording | `Backlink` + `BacklinkChange` | Verified by `backlink-evidence.spec.ts` & `backlink-analytics.service.ts` | Automated recovery trigger to Fix Engine | Preserve; hook into Engine 12 | P2 |
| 7 | Follow/Nofollow/Sponsored/UGC, Text/Image & Placement | Completed and functional | Filterable in `BacklinkExplorer` + chart in `backlink-charts.tsx` | `extractBacklinks()` + `summarizeOccurrences()` | `Backlink.rel`, `followState`, `linkTypes`, `placements` | Verified by `backlink-evidence.spec.ts` & `backlink-analytics.helpers.spec.ts` | Surrounding text snippet extraction | Preserve; add surrounding text column | P2 |
| 8 | CSV & GSC Links CSV Import | Completed and functional | `backlink-workspace.tsx:398-456` (500 KB file/paste, `MANUAL`/`GSC_CSV`/`CSV`) | `parseImport()` + `BacklinksService.import()` (200 rows/call, 2k sources cap) | `BacklinkSource` + `Backlink` | Verified by `backlink-evidence.spec.ts`; N+1 loop inside `Serializable` tx | Batch upsert to eliminate N+1; ingest `UrlIndexInspection.referringUrls` | Batch DB writes; add GSC URL Inspection seed | P2 |
| 9 | Common Crawl WAT & Public Footprint Discovery | Completed and functional | `BacklinkDiscoveryPanel` (`backlink-discovery.tsx`) | `BacklinkDiscovery` (5 stages) + `PublicBacklinkIndex` (streaming gzip, budgets) | `PublicBacklinkEdge`, `PublicBacklinkSlice`, `BacklinkDiscoveryRun` | Verified by `public-backlink-index.service.spec.ts` (5/5 pass) | Scheduled cron broken in split API/Worker mode (see #14) | Fix split-mode scheduling | P1 |
| 10 | Live Backlink Verification (Robots/SSRF/Host Pacing) | Requires security review | `backlink-workspace.tsx:120-126,482-513` | `BacklinkFetcher` (`publicAxios`, `robots.txt`, Redis host pacing 1.5s, 2MB cap, 5 hops) | `BacklinkObservation` (capped at 30/source) | `backlink-fetcher.service.spec.ts` (5/5 pass), **but** `ssrf.ts:134` whitelists `HTTP_PROXY` host (`127.0.0.1`) | Separate egress proxy allowlist from crawl-target SSRF check; store redirect chain & canonicals | Fix `ssrf.ts:134` proxy-host leak immediately | P0 |
| 11 | CSV Export | Completed and functional | `BacklinkExplorer` CSV button + `BacklinksReport` CSV/MD | `BacklinkAnalyticsService.export()` (10k row cap, `csvCell` formula neutralization) | Read-only query | Verified by `backlink-analytics.helpers.spec.ts` | Streaming response instead of 10k JSON-buffered string | Preserve; stream large exports in Phase 1 | P3 |
| 12 | DataForSEO Backlinks API Integration | Implemented but partially functional | Overview sync + Link Gap sync (`backlink-overview.tsx`, `competitor-link-gap.tsx`) | `DataForSeoBacklinksService` (4 endpoints: `summary`, `backlinks`, `referring_domains`, `anchors`; 429 retry) | `BacklinkDomainSnapshot` (**MISSING MIGRATION**) | `dataforseo-backlinks.service.spec.ts` (12/12 pass); `search-intelligence/dataforseo.service.ts` duplicates client | 13 endpoints (`domain_intersection`, `page_intersection`, `new_and_lost_*`, `timeseries`, `pages_summary`, `bulk_*`), circuit breaker, balance check, per-tenant budget caps, Redis cache, background job, Prisma migration | Add migration, unify adapter, add budgets/circuit breaker/queue | P0 |
| 13 | Hybrid Normalization & Source Provenance | Implemented but partially functional | Displays `discovery` badge in Source Checks | `BacklinksService` + `BacklinkIntelligenceService` | Separate tables (`Backlink` vs `BacklinkDomainSnapshot` JSON blobs) | DataForSEO links are NOT normalized into `Backlink` observations; no surrounding text, redirect chain, or source/dest canonicals | Unified observation model preserving multi-provider provenance & discovery vs creation dates | Build unified normalization layer in Phase 1 | P1 |
| 14 | Background Queues & Recurring Scheduling | Implemented but broken | Queue banner in `backlink-workspace.tsx` + status poll in `backlink-discovery.tsx` | `BacklinkQueue` (`backlink-verification`) + `BacklinkDiscovery` (`backlink-discovery`) | `BacklinkDiscoveryRun` partial unique index | **Broken in split API/Worker mode**: `@Interval` jobs check `if (!this.worker) return`, while `worker` disables `ScheduleModule` intervals (`scheduler.module.ts:11`); no DLQ (`removeOnFail: true`) | Decouple enqueue cron (API) from worker execution (Worker); add DLQ + job cancellation | Fix split-mode cron guard immediately | P0 |
| 15 | Tenant Isolation, RBAC & Subscription Gating | Implemented but broken | Zero plan/subscription gating in UI (`useSubscription` unused) | `JwtAuthGuard` on controller, **but** `BacklinksService.report()` L893-918 drops `projectId` filter; `req?.membershipRole` never set; billable GETs on cache miss | `projectId` FK on tenant tables | **CRITICAL LEAK**: `...where, source: { discovery: { not: "DATAFORSEO" } }` overwrites `source: { projectId }`, leaking up to 10k links across tenants | Fix tenant leak, fix `VIEWER` role check, stop billable GET cache-miss syncs, add `SubscriptionQuotaService` + `TokensService` limits + route `@Throttle` | **P0 HOTFIX BEFORE ANY FEATURE WORK** | P0 |
| 16 | Automated Test Coverage | Implemented but partially functional | 1 Playwright E2E (`e2e/backlinks-live.spec.ts`) with 7 stale selectors; 0 unit tests | 12 Jest spec files (10 pass, 2 fail on SSRF proxy host, 1 integration skipped) | Integration spec uses real Postgres/Redis when enabled | 78 passed, 3 failed, 9 skipped; no controller/tenant-isolation/outreach-route tests | Fix SSRF test, enable integration tests in CI, add tenant-isolation & frontend component tests | Fix failing specs + add P0 security regression tests | P0 |
| 17 | Engine 1 — Business DNA Intelligence | Implemented but partially functional | Business Profile editable in `/analyze` / settings, not surfaced in Backlinks | `BusinessBrainService` + `UnifiedReportContextService` exist in `report-context/` | `ProjectBusinessProfile` (`schema.prisma:1220`) | Completely unwired from `modules/backlinks/` | Connect Business DNA to opportunity relevance, competitor selection, anchor context, outreach | Inject `BusinessBrainService` in Phase 2 | P1 |
| 18 | Engine 2 — Advanced Backlink Explorer 2.0 | Implemented but partially functional | `BacklinkExplorer` has 7 basic filters; no detail drawer, bulk select, or saved filters | `BacklinkAnalyticsService.explore()` | `Backlink` lacks country, language, topic, surrounding text, redirect chain, quality/risk/confidence scores | Verified in `backlink-analysis.tsx:101-135` & `schema.prisma:657-682` | Country/lang/topic/score filters, detail evidence drawer, bulk actions, saved filters | Extend schema + API + UI in Phase 1–2 | P1 |
| 19 | Engine 3 — Page-Level Authority Intelligence | Missing | None | None (only `profile().pages` basic link count) | `GscDailyMetric`, `Ga4DailyMetric`, `Page`, `InternalGraph` exist in other modules | No service joins page backlinks with GSC clicks/impressions/queries, GA4 conversions, internal equity, or competitor pages | Page Authority scoring service, action plans, UI tab | Build in Phase 2 reusing GSC/GA4/Crawler tables | P1 |
| 20 | Engine 4 — Competitor Backlink DNA | Implemented but partially functional | `CompetitorLinkGap` shows shared/missing referring domains | `getCompetitorLinkGap()` + `CompetitorDomain` + `RivalPageSnapshot` | `BacklinkDomainSnapshot` + `CompetitorDomain` | No competitor growth velocity, anchor/editorial/geo patterns, linkable-asset breakdown, or policy risk flags | Competitor DNA analyzer + UI view with uncertainty labels | Extend in Phase 2 | P2 |
| 21 | Engine 5 — Google Policy Intelligence | Implemented but broken | Fake `"Google SpamBrain Alert"` + ephemeral client-side Disavow (`Clear All` bug) | None (no policy rule engine, no policy versions, no Google docs monitor) | None | `backlink-overview.tsx:629` & `L76-92` directly violate Section 10 policy principles | Versioned Google Search Central rule engine, evidence-backed findings, policy update monitor, remove fake alert | Remove fake alert in Phase 1; build Policy Engine in Phase 2 | P1 |
| 22 | Engine 6 — Reigel Quality, Risk & Confidence Scoring | Missing | None | None | None | Only DataForSEO `rank`/`spamScore` displayed raw | 3 independent explainable scores (Quality, Risk, Confidence) + versioned score breakdown + "insufficient evidence" state | Build in Phase 2 | P1 |
| 23 | Engine 7 — Intelligent Backlink Opportunity Finder | Implemented but partially functional | `RecommendationDiscovery` + `CompetitorLinkGap` | `RecommendationService` + `recommendation-gap-engine.ts` (deterministic article gap) | `RecommendationAnalysis` JSON | Only handles competitor-linked articles; missing broken external links, unlinked brand mentions, directories, associations, suppliers, digital PR, Business DNA ranking | Multi-source Opportunity Finder + Business DNA fit ranking | Build in Phase 2 | P1 |
| 24 | Engine 8 — Backlink Readiness & Fix Engine Integration | Implemented but partially functional | `ProspectPlan` readiness check + links to `/fix-engine` | `BacklinksService.readiness()` + `BacklinksAdapter` + `FindingSyncService` | `GrowthOpportunity` + `Page` | `BacklinksAdapter` emits 3 hardcoded generic findings; no mandatory pre-outreach readiness gate or automated Fix Engine PR loop for broken targets | Remove hardcoded findings; wire pre-outreach readiness gate to `EngineerAgentService` | Upgrade in Phase 3 | P1 |
| 25 | Engine 9 — Link-Worthy Content Intelligence | Missing | None | None | None | No service analyzes competitor linkable assets or proposes research/guide/tool briefs | Content Opportunity analyzer + UI tab | Build in Phase 3 | P2 |
| 26 | Engine 10 — Business Relationship Graph | Missing | None | None | None | No entity-relationship tables or graph visualization | PostgreSQL entity/edge tables + interactive graph UI | Build in Phase 4 | P2 |
| 27 | Engine 11 — AI Outreach Execution Agent | Implemented but partially functional | `BacklinkOutreachRecovery` (`mailto:`/copy) + `OutreachModal` (render-time `setState` bug, dead button when unselected) | `BacklinkOutreachService` + `RecommendationService.updateOutreach()` (deterministic templates) | `BacklinkOutreachItem` | Missing URL validation on draft creation, contact discovery/verification, approved email sending, follow-up scheduling, reply tracking, suppression/opt-out lists, sending limits | Fix modal/URL bugs; build approval-controlled Outreach Workspace in Phase 3 | P2 |
| 28 | Engine 12 — Backlink Recovery Intelligence | Implemented but partially functional | `BacklinkOutreachRecovery` lists lost links & drafts recovery emails | `BacklinkOutreachService.listWorkspace()` + `BacklinksService.syncSourceActions()` | `Backlink` + `BacklinkOutreachItem` + `FixImpactLedgerEvent` | Missing broken-destination 404/redirect remediation via Fix Engine, changed-target/attribute recovery workflows, automated post-fix verification | Connect broken-target recovery to Fix Engine + verification loop in Phase 3 | P1 |
| 29 | Engine 13 — AI Citation & Brand Authority Intelligence | Missing | None | `AiVisibilityCitation` exists in `ai-visibility/`, zero backlink integration | `AiVisibilityCitation`, `AiVisibilityBrandMention` | No cross-module query linking AI-cited third-party domains to Backlink Opportunities | Build AI Citation Opportunity Center reusing `AiVisibilityCitation` in Phase 4 | P2 |
| 30 | Engine 14 — Backlink Proof of Impact | Implemented but partially functional | `BacklinksReport` (`/reports/backlinks`) shows basic counts + outreach list | Logs `BACKLINK_RECOVERED` to `FixImpactLedgerEvent`; `ProofOfImpactService`, `GscDailyMetric`, `Ga4ReportSnapshot.data.sources` exist elsewhere | `FixImpactLedgerEvent`, `FixIntervention`, `Ga4ReportSnapshot` | No campaign before/after baselines, no GA4 referral traffic/conversion attribution by referring domain, no causal vs correlation separation | Join `Ga4ReportSnapshot.sources` + `GscDailyMetric` + `FixImpactLedgerEvent` in Phase 4 | P2 |
| 31 | Engine 15 — Backlink Growth Autopilot | Missing | None (no Automation Settings tab) | `@Interval` jobs exist but are broken in split mode (see #14) | None | No configurable daily/weekly/10-day/monthly tier-aware, budget-aware recurring autopilot | Build BullMQ repeatable/cron autopilot with distributed locks & budgets in Phase 4 | P2 |
| 32 | Engine 16 — AI Backlink Decision & Next Best Action | Implemented but partially functional | `Verified next actions` card in `backlink-workspace.tsx:304-355` | `BacklinksService.report()` generates basic rule-based `nextActions` | None (computed on the fly, no feedback tracking) | No unified cross-engine decision ranker, no accepted/rejected outcome learning, no dependency/effort/confidence fields | Build Decision Engine + Action Center in Phase 4 | P2 |
| 33 | Opportunity-to-Outcome Execution Graph | Missing | None | None | None | No 17-state lifecycle machine or end-to-end audit graph | Build state machine + immutable lifecycle events + timeline UI in Phase 3 | P1 |
| 34 | Cost Optimization & Internal Cost Dashboard | Missing | None | `BacklinkDomainSnapshot.costUsd` stored per call only | No API usage ledger or budget table | No monthly spending caps, auto-suspension, row/token accounting, cache hit rate tracking, or internal cost dashboard | Build `BacklinkApiUsageLedger` + budget enforcer + internal cost dashboard in Phase 1 & 5 | P1 |
| 35 | Dashboard Completeness & Honest UX States | Implemented but partially functional | 6 tabs exist (10 of 16 target sections missing); missing loading/error states in Outreach & Report; `100%` safe shown on 0 domains; `BacklinksReport` status pill mismatch | N/A | N/A | Verified in `backlink-overview.tsx`, `backlink-outreach-recovery.tsx`, `backlinks-report.tsx` | Fix deceptive/missing states in Phase 1; build remaining sections incrementally | P1 |
| 36 | Production Schema & Documentation Integrity | Implemented but broken | N/A | `DATAFORSEO_AUTH_HEADER` & `BACKLINK_INDEX_*` undocumented in `growthx-ai-crawler/.env.example` | **`BacklinkDomainSnapshot` missing Prisma migration** | Verified across `prisma/migrations/` & `.env.example` | Generate migration for `BacklinkDomainSnapshot`; update `.env.example` & docs | P0 |

---

## 3. Critical P0 Defects (Must Fix Before Feature Expansion)

1. **Cross-Tenant Data Leak (`growthx-ai-crawler/src/modules/backlinks/backlinks.service.ts:893-918`)**
   - `BacklinksService.report()` spreads `{ ...where, source: { discovery: { not: "DATAFORSEO" } } }`, overwriting `source: { projectId }`. Every call to `GET /api/projects/:projectId/backlinks` leaks cross-tenant counts and up to 10,000 verified links across all organizations.
2. **Missing Prisma Migration for `BacklinkDomainSnapshot` (`growthx-ai-crawler/prisma/schema.prisma:4241-4276`)**
   - Present in `schema.prisma` and queried by `BacklinkIntelligenceService`, but has no migration in `prisma/migrations/`. Any fresh `prisma migrate deploy` fails.
3. **Broken `VIEWER` Role Guard & Accidental Billable DataForSEO GETs (`backlinks.controller.ts:107-111`, `backlink-intelligence.service.ts:274,309,344`)**
   - `assertCanForceRefresh` checks `req?.membershipRole === "VIEWER"`, which `JwtAuthGuard` never sets. `VIEWER` users can trigger billable DataForSEO refreshes via `?refresh=true`, and cache-miss GETs on `referring-domains`, `links`, and `anchors` trigger live billable DataForSEO calls even with `refresh=false`.
4. **Dead Scheduled Jobs in Split API/Worker Deployments (`backlink-queue.service.ts:139`, `backlink-discovery.service.ts:537,558`, `scheduler.module.ts:11`)**
   - In production Docker Compose (`api` has `WORKER_MODE=false`; `worker` has `WORKER_MODE=true`), `api` has no `this.worker` and `worker` disables NestJS `@Interval` scheduling, so `scheduleDue()`, `schedule()`, and `repairInterrupted()` never run.
5. **SSRF Proxy-Host Whitelist Bug (`growthx-ai-crawler/src/modules/security/ssrf.ts:134-141`)**
   - `allowedHosts()` automatically allows the hostname of `HTTP_PROXY`/`HTTPS_PROXY` (`127.0.0.1` in proxied environments), causing `assertPublicUrl("http://127.0.0.1/")` to pass and breaking 3 SSRF tests in `backlink-evidence.spec.ts` and `public-backlink-index.spec.ts`.
6. **Zero Subscription/Budget Gating on Billable DataForSEO Endpoints**
   - No `SubscriptionQuotaService` quota, `TokensService` charge, monthly cap, or route-level `@Throttle` protects `intelligence/sync` or `intelligence/gap/sync`.

---

## 4. Architectural Strengths, Weaknesses & Bottlenecks

### Strengths
- **Strong Verification Foundation:** `BacklinkFetcher` enforces `robots.txt`, Redis host pacing (1.5s+), manual redirect validation (5 hops), 2 MB HTML caps, and 24h + 2-check loss confirmation (`absenceState`) so transient errors never produce false lost links.
- **Zero-Cost Discovery Pipeline:** Common Crawl WAT streaming ingestion (`PublicBacklinkIndex`) + Wikipedia `exturlusage` + homepage footprint crawl already work with strict byte/page/slice budgets.
- **Rich Adjacent Reigel Platform Ready for Reuse:** `BusinessBrainService` (`ProjectBusinessProfile`), `GscDailyMetric`, `UrlIndexInspection.referringUrls`, `Ga4ReportSnapshot.data.sources`, `Page` + `computeIndexability()`, `AiVisibilityCitation`, `FindingSyncService` + `EngineerAgentService` (GitHub PRs), `ProofOfImpactService`, `SubscriptionQuotaService`, and `TokensService` all exist and are production-hardened.

### Weaknesses & Performance Bottlenecks
- **Synchronous Heavy HTTP Handlers:** `intelligence/sync`, `intelligence/gap/sync`, `recommendations/:sourceId/analyze`, `gap/import-and-analyze`, and `reconcile` execute long remote HTTP/DataForSEO calls synchronously inside HTTP requests (up to 60s+ timeouts).
- **Unbounded & N+1 Queries:**
  - `BacklinksService.import()` runs ~4 sequential queries per row inside a `Serializable` transaction (up to ~800 queries/import).
  - `BacklinkIntelligenceService.getCompetitorLinkGap()` loads **all historical** `BacklinkDomainSnapshot` rows (with full JSON arrays) instead of only the latest per domain.
  - `RecommendationService.stats()` loads full `RecommendationAnalysis.analysis` JSON blobs just to count 4 integers.
  - `BacklinkAnalyticsService.profile()` serializes up to 2,000 source rows into JSONB parameters for 4 raw SQL queries and runs `groupBy` up to 50,001 rows.
- **Duplicate DataForSEO Clients:** `DataForSeoBacklinksService` (`modules/backlinks/`) and `DataForSeoService` (`modules/search-intelligence/`) duplicate auth/HTTP logic and support inconsistent env vars (`DATAFORSEO_AUTH_HEADER` vs `DATAFORSEO_LOGIN`/`PASSWORD`).
- **Two Separate Backlink Data Worlds:** Live-verified links live in `Backlink`/`BacklinkSource`, while DataForSEO results live in JSON blobs inside `BacklinkDomainSnapshot` with no unified normalization or deduplication.

---

## 5. DataForSEO Integration Readiness & Cost Assumptions

- **Current Status:** `DataForSeoBacklinksService` (`dataforseo-backlinks.service.ts`) is wired to 4 of 17 live endpoints (`/v3/backlinks/summary/live`, `/backlinks/live`, `/referring_domains/live`, `/anchors/live`) with 429 retry and `costUsd` capture.
- **Missing for Production 2.0:**
  - Remaining 13 endpoints (`referring_networks`, `competitors`, `domain_intersection`, `page_intersection`, `new_and_lost_backlinks`, `new_and_lost_referring_domains`, `timeseries_summary`, `pages_summary`, `bulk_backlinks`, `bulk_ranks`, `bulk_referring_domains`, `bulk_spam_score`, `bulk_new_lost_backlinks`).
  - Circuit breaker, request deduplication, Redis response caching, `/v3/appendix/user_data` balance check, BullMQ async execution, and `BacklinkApiUsageLedger` with per-tenant monthly caps.
- **Estimated API Consumption Assumptions (to verify against live `dataforseo.com/pricing/backlinks` before enabling paid autopilot):**
  - DataForSEO Backlinks API uses per-request + per-row pricing (Live endpoints charge a base request fee + per-returned-row fee; Bulk endpoints charge per-domain at much lower cost than full-list queries).
  - **Cost-control strategy:** Use `bulk_ranks` / `bulk_referring_domains` / `bulk_spam_score` for screening; cap `backlinks/live` and `referring_domains/live` to 100–250 rows per initial sync (cache TTL 7–14 days for own site, 14–30 days for competitors); use Reigel's own `BacklinkFetcher` + Common Crawl for live verification and ongoing monitoring; enforce hard per-project monthly USD caps and `SubscriptionQuotaService` tier limits.

---

## 6. Recommended Database, Backend & Frontend Roadmap

### Phase 0.5 — Immediate P0 Stabilization (PR #1 — Small, High-Urgency)
1. Fix cross-tenant leak in `BacklinksService.report()` (`backlinks.service.ts:893-918`) + add tenant-isolation regression test.
2. Add Prisma migration for `BacklinkDomainSnapshot` (using `CREATE TABLE IF NOT EXISTS` for safe idempotency on hosts where `db push` was used).
3. Fix `VIEWER` guard (`backlinks.controller.ts:108`), block billable DataForSEO calls on cache-miss GETs, validate URLs in `BacklinkOutreachService.createOrDraftItem`, and add `@Throttle` + `SubscriptionQuotaService` checks.
4. Fix `ssrf.ts:134` so proxy hostnames are never treated as allowed crawl targets (restores 3 failing SSRF tests).
5. Fix split-mode `@Interval` scheduling in `BacklinkQueue` and `BacklinkDiscovery`.
6. Remove fake `"Google SpamBrain Alert"`, hardcoded `"Spam Shield: Protected"`, static `"30% conversion"` claim, and `BacklinksAdapter` 3 static findings; fix `OutreachModal` render-time `setState` and `BacklinksReport` status pill/error states.

### Phase 1 — Data Foundation (PRs #2–#4)
- Unify DataForSEO adapter (circuit breaker, Redis cache, balance monitor, BullMQ async sync, remaining priority endpoints, `BacklinkApiUsageLedger` + budget caps).
- Add unified `BacklinkObservation` / normalized provenance fields (surrounding text, redirect chain, source/destination canonicals, provider metrics, discovery vs creation date) without breaking existing tables.
- Fix N+1 in `import()`, latest-only query in `getCompetitorLinkGap()`, and `profile()`/`stats()` query bottlenecks.
- Upgrade Explorer UI (detail evidence drawer, domain drilldown wiring unused `referringDomains`/`links`/`anchors` endpoints, saved filters, bulk select).

### Phase 2 — Intelligence Engines (PRs #5–#7)
- **Engine 1 (Business DNA):** Inject `BusinessBrainService` into backlink discovery, relevance scoring, and opportunity ranking.
- **Engine 3 (Page-Level Authority):** Join `Backlink` + `GscDailyMetric` + `Ga4DailyMetric` + `Page` + `InternalGraph`.
- **Engine 4 (Competitor Backlink DNA):** Growth velocity, anchor/editorial/geo patterns, linkable-asset breakdown.
- **Engine 5 (Google Policy Intelligence):** Versioned Google Search Central rule engine + evidence-backed findings + policy-diff review monitor.
- **Engine 6 (Quality / Risk / Confidence Scoring):** 3-axis explainable scoring with stored score versions and `INSUFFICIENT_EVIDENCE` support.
- **Engine 7 (Intelligent Opportunity Finder):** Multi-source finder (competitor gaps, broken external links, unlinked brand mentions, directories/associations, `UrlIndexInspection.referringUrls`).

### Phase 3 — Execution & Lifecycle Graph (PRs #8–#10)
- **Engine 8 (Backlink Readiness & Fix Engine):** Mandatory pre-outreach readiness gate connected to `EngineerAgentService` GitHub PR workflow.
- **Engine 9 (Link-Worthy Content Intelligence):** Evidence-backed asset proposals grounded in competitor linkable assets.
- **Engine 11 (AI Outreach Execution Agent):** Contact verification, suppression/opt-out lists, sending/follow-up limits, audit logs, approval gates.
- **Engine 12 (Backlink Recovery Intelligence):** Broken destination 404/redirect remediation via Fix Engine + automated post-fix verification.
- **Opportunity-to-Outcome Execution Graph:** 17-state validated lifecycle machine (`DISCOVERED` → `IMPACT_MEASURED` / `BLOCKED_BY_POLICY`) with immutable audit events.

### Phase 4 — Advanced Intelligence & Autopilot (PRs #11–#13)
- **Engine 10 (Business Relationship Graph):** PostgreSQL entity/edge tables + interactive graph UI.
- **Engine 13 (AI Citation Intelligence):** Integrate `AiVisibilityCitation` into an AI Citation Opportunity Center.
- **Engine 14 (Proof of Impact):** Join `Ga4ReportSnapshot.sources` (referral sessions/conversions) + `GscDailyMetric` + `FixImpactLedgerEvent` with explicit baseline windows and correlation vs attribution separation.
- **Engine 15 (Backlink Growth Autopilot):** Tier- & budget-aware daily/weekly/10-day/monthly BullMQ recurring workflows.
- **Engine 16 (Next Best Action):** Unified decision ranker with user-outcome feedback tracking.

### Phase 5 — Production Hardening (PR #14)
- Internal Cost Dashboard, full 20-scenario acceptance test suite (including prompt-injection, SSRF, cross-tenant, budget exhaustion), Playwright E2E repair, migration & rollback verification.
