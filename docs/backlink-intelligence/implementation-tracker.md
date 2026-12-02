# Reigel Backlink Intelligence 2.0 — Implementation Tracker & Deployment Guide

**Updated:** 2026-12-02  
**Status:** Phases 0, 0.5, 1, 2, 3, 4 & 5 implemented and verified.

---

## 1. Engine & Capability Implementation Matrix

| Engine / Capability | Status | Backend Code | Frontend Code | Tests |
|---|---|---|---|---|
| **P0 Security & Integrity** (Tenant leak fix, `VIEWER` guard, billable GET guard, SSRF loopback fix, split-mode scheduling) | Completed | `backlinks.service.ts`, `jwt-auth.guard.ts`, `backlink-intelligence.service.ts`, `ssrf.ts`, `backlink-queue.service.ts`, `backlink-discovery.service.ts`, `backlink-outreach.service.ts`, `backlinks.adapter.ts` | `backlink-overview.tsx`, `backlink-workspace.tsx`, `recommendation-discovery.tsx`, `backlink-outreach-recovery.tsx`, `backlinks-report.tsx` | `ssrf.spec.ts`, `backlink-evidence.spec.ts`, `public-backlink-index.spec.ts`, `backlink-intelligence.service.spec.ts` |
| **DataForSEO v3 Adapter** (All 17 endpoints, circuit breaker, dedup, balance check) | Completed | `dataforseo-backlinks.service.ts` | `backlink-overview.tsx`, `backlink-intelligence-v2.tsx` | `dataforseo-backlinks.service.spec.ts` |
| **Budget Ledger & Cost Dashboard** | Completed | `backlink-budget.service.ts`, `backlink-advanced.service.ts` | `backlink-overview.tsx` (budget pill), `backlink-intelligence-v2.tsx` (`Autopilot & Costs`) | `backlink-budget.service.spec.ts`, `backlink-advanced.service.spec.ts` |
| **Engine 1 — Business DNA** | Completed | `backlink-intelligence-v2.service.ts` (`getBusinessDna`) | `backlink-intelligence-v2.tsx` (`Smart Opportunities`) | `backlink-intelligence-v2.spec.ts` |
| **Engine 2 — Explorer 2.0 & Drilldowns** | Completed | `backlink-analytics.service.ts`, `backlink-evidence.ts` (surroundingText + sourceCanonical) | `backlink-analysis.tsx` (Evidence Drawer), `backlink-overview.tsx` (Domain Drilldown) | `backlink-evidence.spec.ts`, `backlink-analytics.helpers.spec.ts` |
| **Engine 3 — Page-Level Authority** | Completed | `backlink-intelligence-v2.service.ts` (`getPageLevelAuthority`) | `backlink-intelligence-v2.tsx` (`Page Authority`) | `backlink-intelligence-v2.spec.ts` |
| **Engine 4 — Competitor Link Gap** | Completed | `backlink-intelligence.service.ts` (latest-only `distinct` query) | `competitor-link-gap.tsx` | `backlink-intelligence.service.spec.ts` |
| **Engine 5 — Google Policy Intelligence** | Completed | `google-policy-engine.ts` (`v2026-12-01.1`) | `backlink-intelligence-v2.tsx` (`Google Policy & Scores`) | `backlink-intelligence-v2.spec.ts` |
| **Engine 6 — 3-Axis Explainable Scoring** | Completed | `backlink-scoring-engine.ts` (`reigel-bl-score-1.0`) | `backlink-intelligence-v2.tsx` (`Google Policy & Scores`) | `backlink-intelligence-v2.spec.ts` |
| **Engine 7 — Multi-Source Opportunity Finder** | Completed | `backlink-intelligence-v2.service.ts` (`getSmartOpportunities`) | `backlink-intelligence-v2.tsx` (`Smart Opportunities`) | `backlink-intelligence-v2.spec.ts` |
| **Engine 8 & 12 — Readiness Gate, Recovery & Fix Engine Link** | Completed | `backlink-execution.service.ts` (`trackOpportunity`, `createFixEngineTask`), `backlink-outreach.service.ts` | `backlink-intelligence-v2.tsx` (`Execution Graph`), `backlink-outreach-recovery.tsx` | `opportunity-lifecycle.spec.ts`, `backlink-outreach.service.spec.ts` |
| **Engine 9 — Link-Worthy Content Intelligence** | Completed | `backlink-execution.service.ts` (`getContentOpportunities`) | `backlink-intelligence-v2.tsx` (`Content Assets`) | Verified via build + service tests |
| **Engine 10 — Business Relationship Graph** | Completed | `backlink-advanced.service.ts` (`getRelationshipGraph`) | `backlink-intelligence-v2.tsx` (`Relationship Graph`) | `backlink-advanced.service.spec.ts` |
| **Engine 13 — AI Citation Synergy** | Completed | `backlink-intelligence-v2.service.ts` & `backlink-advanced.service.ts` (`AiVisibilityCitation`) | `backlink-intelligence-v2.tsx` (`Smart Opportunities` & `Relationship Graph`) | `backlink-advanced.service.spec.ts` |
| **Engine 14 — Proof of Impact (GA4 + GSC)** | Completed | `backlink-execution.service.ts` (`getProofOfImpact`) | `backlink-intelligence-v2.tsx` (`Proof of Impact`) | Verified via build + service tests |
| **Engine 15 — Growth Autopilot Settings** | Completed | `backlink-advanced.service.ts` (`getAutopilotSettings`, `updateAutopilotSettings`) | `backlink-intelligence-v2.tsx` (`Autopilot & Costs`) | `backlink-advanced.service.spec.ts` |
| **Engine 16 — AI Next Best Action & Feedback** | Completed | `backlink-advanced.service.ts` (`getNextBestActions`, `recordDecisionFeedback`) | `backlink-intelligence-v2.tsx` (`Action Center`) | `backlink-advanced.service.spec.ts` |
| **17-State Opportunity-to-Outcome Execution Graph** | Completed | `opportunity-lifecycle.ts`, `backlink-execution.service.ts` | `backlink-intelligence-v2.tsx` (`Execution Graph`) | `opportunity-lifecycle.spec.ts` |

---

## 2. Database Migrations (All Additive & Idempotent)

All 4 new migrations use `CREATE TABLE IF NOT EXISTS`, `ADD COLUMN IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`, and guarded FK constraints so they are safe on both fresh databases and existing production databases:

1. `20261202140000_backlink_domain_snapshot` — `BacklinkDomainSnapshot`
2. `20261202150000_backlink_phase1_foundation` — `Backlink` provenance columns + `BacklinkApiUsageLedger`
3. `20261202160000_backlink_phase3_execution_graph` — `BacklinkExecutionOpportunity` + `BacklinkLifecycleEvent`
4. `20261202170000_backlink_phase4_advanced` — `BacklinkDecisionFeedback` + `BacklinkAutopilotSettings`

---

## 3. Environment Variables (Optional / Existing)

- `DATAFORSEO_LOGIN` + `DATAFORSEO_PASSWORD` (or `DATAFORSEO_AUTH_HEADER`) — backend only, never exposed to frontend.
- `BACKLINK_MONTHLY_BUDGET_USD` (optional) — overrides default per-tier monthly USD cap (`$5` founder_free / `$15` starter / `$50` growth / `$150` agency).
- `BACKLINK_INDEX_MAX_EDGES` (default `500000`), `BACKLINK_ARCHIVE_SLICES_PER_DAY` (default `4`).

---

## 4. Deployment & Rollback Guide

- **Deploy:** Pull `origin/main`, run `npx prisma migrate deploy` (handled by `scripts/deploy-compose-release.py` or container startup), rebuild and restart `api` + `worker` via `scripts/deploy-compose-release.py`.
- **Rollback:** Because every migration is strictly additive (new tables + nullable columns), rolling back the application image to an earlier commit requires **zero destructive schema rollback** and preserves all existing customer data.
