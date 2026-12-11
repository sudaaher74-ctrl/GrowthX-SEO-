# Reigel Accuracy & Determinism Engineering Plan

**Goal:** Ensure every number, count, status, severity, and finding in Reigel reports is produced deterministically from stored crawl data, passes an automated report linter (`validateReport`), and is protected by regression fixtures and CI.

---

## Architecture & File Map

| Phase | Scope | Primary Files |
|---|---|---|
| **Phase 1: Crawler Reliability** | Per-host concurrency (3) + global concurrency cap, 25s timeout, 3 retries with `2s/5s/10s` backoff, final second pass, strict error taxonomy (`DNS_ERROR`, `TLS_ERROR`, `CONNECT_TIMEOUT`, `READ_TIMEOUT`, `CONNECTION_RESET`, `CRAWLER_CANCELLED`, `HTTP_4XX`, `HTTP_5XX`, `BLOCKED_CHALLENGE`), per-fetch telemetry (`attempt`, `startTime`, `endTime`, `ttfbMs`, `totalTimeMs`, `userAgent`), apex vs `www` probe, `crawl_started_at` / `crawl_finished_at`, 2-attempt threshold before user-facing `unreachable` | `growthx-ai-crawler/src/modules/crawler/fetch/fetch-error.ts`, `growthx-ai-crawler/src/modules/crawler/fetch/fetch.service.ts`, `growthx-ai-crawler/src/modules/crawler/crawl-engine.ts`, `growthx-ai-crawler/src/modules/crawler/crawler.service.ts` |
| **Phase 2: Coverage Gate** | `coverage = readable / discovered`; mark `INCOMPLETE` & withhold grade if `coverage < 90%`, homepage failed, or nav link failed; cap grade below `A`/`B` if `> 10%` scored pages are non-indexable; skip link-graph checks (`not assessed`) when hub pages failed or links are static-only on JS sites | `growthx-ai-crawler/src/modules/audit-report/audit-report.service.ts`, `growthx-ai-crawler/src/modules/audit-report/audit-report-pdf.ts`, `growthx-ai-crawler/src/modules/graph/graph.service.ts`, `growthx-ai-seo/src/components/website/audit-v2-panel.tsx` |
| **Phase 3: Single Source of Truth for Severity** | Central `config/issueRules.ts` (`id`, `severity`, `weight`, `confidence`, `appliesTo`, `exclusions`, `title`, `fixSteps`); utility-page exclusions; pixel-width title (`~580px`) & meta (`~920px`); template-relative `THIN_CONTENT`; price-gated `SCHEMA_PRODUCT_OFFERS`; `noindex` on utility vs commercial pages; raw vs rendered `MULTIPLE_TITLE_TAGS` / `MULTIPLE_META_DESCRIPTIONS`; normalized canonical check; deterministic score recomputation | `growthx-ai-crawler/src/config/issueRules.ts`, `growthx-ai-crawler/src/modules/crawler/issue-rules.ts`, `growthx-ai-crawler/src/modules/audit-report/audit-report.service.ts`, `growthx-ai-crawler/src/modules/audit-v2/unified-health-scorer.service.ts` |
| **Phase 4: URL Normalisation & Discovery** | Lowercase host, `www`/apex equivalence for comparisons, strip trailing slash/fragments, sort/strip tracking params; skip parameter variants (`?service=`, `?location=`, `?sort=`, `?brand=`, `?category=`, `?variant=`, `?filter*`) at discovery time with separate `parameterVariantsSkipped` counter; `CANONICAL_HOST_MISMATCH` (`LOW`, informational) | `growthx-ai-crawler/src/modules/crawler/url/url-normalizer.ts`, `growthx-ai-crawler/src/modules/crawler/crawl-engine.ts`, `growthx-ai-crawler/src/modules/crawler/indexability.ts` |
| **Phase 5: Rendered-DOM Checks** | Store raw vs rendered counts (`titleCount`, `metaDescriptionCount`, `h1`, `wordCount`, `links`, `canonical`, `robots`); build internal link graph from rendered DOM on JS sites; `JS_RENDER_REQUIRED` informational unless raw `< 50` words and `0` links | `growthx-ai-crawler/src/modules/crawler/page-extract.ts`, `growthx-ai-crawler/src/modules/crawler/crawl-engine.ts`, `growthx-ai-crawler/src/modules/graph/graph.service.ts` |
| **Phase 6: Report Linter (`validateReport`)** | Pre-save/pre-publish validation gate checking 11 invariants (`FAILED_VALIDATION`, diagnostic log + admin alert on failure); quick wins generated strictly from findings | `growthx-ai-crawler/src/modules/audit-report/report-linter.ts`, `growthx-ai-crawler/src/modules/audit-report/audit-report.service.ts` |
| **Phase 7: AI Text Isolation & Grounding** | AI only receives structured JSON of computed facts/extracted text; `[CONFIRM: ...]` requirement; post-check verifying every number & URL exists in input with deterministic fallback; topic-matched content ideas (never `/contact`, query-param, or utility URLs); brand/portfolio keyword labeling | `growthx-ai-crawler/src/modules/audit-report/audit-report.service.ts`, `growthx-ai-crawler/src/modules/audit-v2/recommendation-builder.service.ts`, `growthx-ai-crawler/src/modules/report-context/business-brain.service.ts` |
| **Phase 8: Real Data Integrations** | PSI/CrUX separation from crawler fetch time, GSC data verification, `robots.txt` / XML sitemap / redirect-chain checks, placeholder/duplicate footer & bare social link checks, e-commerce `0%` JSON-LD finding | `growthx-ai-crawler/src/modules/crawler/issue-rules.ts`, `growthx-ai-crawler/src/modules/audit-report/audit-report.service.ts` |
| **Phase 9: Regression Protection & Docs** | `/tests/fixtures` for 5 test sites + 5 healthy control sites, 11 regression tests (a–k) + determinism, CI workflow gate, nightly monitor job, `/docs/REPORT_RULES.md`, `/docs/CHANGELOG_ACCURACY.md`, before/after 5-site comparison | `growthx-ai-crawler/tests/fixtures/`, `growthx-ai-crawler/src/modules/audit-report/accuracy-regression.spec.ts`, `.github/workflows/ci.yml`, `docs/REPORT_RULES.md`, `docs/CHANGELOG_ACCURACY.md` |


## Current release review — 2026-12-10

# Audit accuracy implementation plan

Status: in progress. Baseline release: 85798b8cbf23c53085600c8f510a08ffbf5c2e8f.

## Evidence and acceptance

The ten phases in the user accuracy brief remain required. Existing tests or a successful deployment do not establish report accuracy. Release acceptance requires hand-reviewed evaluation fixtures, precision >=95%, zero false High findings, all report validation checks, production deployment verification, and fresh crawls of the five customer projects.

Live observations on 2026-12-10: an active BrandKettle crawl displayed score 84 while only 38 pages were scored, and displayed 39 pages elsewhere. MilQuuFresh completed run e09ca076-afcd-4b60-bb0e-f54572d2cb89 eventually displayed score 50 and 138 findings across 40 readable pages. Earlier intermediate values were not final results and must not be used as a baseline. BrandKettle crawl was already running when work resumed; do not restart it.

## Files and implementation order

1. Inspect crawler/fetcher.service.ts, crawler.processor.ts, page-outcome.ts and crawl-job-state.ts: attempts, timing, redirect chains, concurrency, failure classification and final retry pass.
2. Inspect crawler/canonical-url.ts, canonical-parameter.util.ts, crawlable.ts, page-type.ts and crawl-summary.ts: URL identity, excluded variants, named unfetched URLs and consistent denominators.
3. Inspect audit-v2/unified-health-scorer.service.ts, audit-v2-scorer.service.ts, audit-v2-report.service.ts and frontend audit score consumers: gate all numeric scores on completion, >=90% coverage and successful homepage/navigation reads. Gate link graph independently.
4. Trace raw/rendered extraction in the crawler and schema detectors: preserve both evidence sources, render limitations and large-change rechecks.
5. Consolidate crawler/issue-rules.ts, audit-v2/seo-rule-registry.ts and audit-rules-config.service.ts into one authoritative rule definition. Require justifications, applicability, evidence, confidence, acceptance checks and root-cause penalty caps.
6. Extend report-quality-gate.service.ts and report generation with all thirteen validateReport invariants, re-fetch verification, FAILED_VALIDATION publication blocking and named limitations.
7. Inspect business-classifier.service.ts, applicability-gate.service.ts and recommendation-builder.service.ts: evidence-backed taxonomy, offerings and locations; quote-led commercial guidance; reject generic actions.
8. Inspect claim-verifier.util.ts, gemini-card-pipeline.service.ts and solution-card-lint.ts: verified facts only, claim grounding, TEMPLATE labels, existing-page matching and forecast wording.
9. Add evaluation fixtures under eval covering >=15 businesses/platforms with independently reviewed ground truth. Measure precision/recall and false High findings; wire required CI gates.
10. Add report version provenance, finding feedback storage/candidate fixtures, control-site monitoring and alerts. Keep tenant data isolated.

## Validation and deployment

For each source change run the relevant Jest suites and clean backend build. Run frontend data/design/typecheck/build checks. Commit small verified changes to main, push, deploy with scripts/deploy-all.sh, wait for exit zero and inspect scripts/ops-status.sh plus public HTTP status. Then fresh-crawl each target once and record exact run IDs and final results. Never report an accuracy percentage from health score changes.

## Outstanding evidence

All ten phases require source-level gap review and requirement-by-requirement proof. No 95% precision or 10/10 accuracy claim is established. Remaining current-release crawls: BrandKettle in progress; AIVA, OS Interior and Reigel pending. Google data provenance for the two connected projects needs final live inspection.

## Source review findings

- audit-v2/unified-health-scorer.service.ts currently gates discovered coverage at only 10% and computes it from attempted URLs, which fails the required analysed-final-URL 90% gate.
- Frontend lib/crawl-summary.ts has a separate 25% eligible-response gate; technical-seo-tab.tsx recomputes scores and can fall back to stored crawl.healthScore. These paths must use the same publication verdict.
- components/website/pages/page-score.ts independently penalises fixed word counts and character lengths and double-counts issue totals. It conflicts with the requested single rules source and template-relative content policy.
- The live partial score therefore has multiple source paths; a UI-only hiding change would leave exports and backend scores unsupported. Implement and verify the shared verdict across consumers before deploying the next release.

## Production acceptance gap review — 2026-12-11

- Repository search shows validateReport is invoked only from accuracy-regression tests; WebsiteAuditReport generation currently proceeds directly to store(). Required next work: invoke the validator at production save/show boundaries, persist FAILED_VALIDATION diagnostics, and prevent invalid saved reports from being displayed. Existing linter checks also do not implement all thirteen requested invariants.
- benchmark-60-sites.spec.ts builds synthetic fixtures with build60Fixtures(); this cannot establish measured precision/recall on >=15 independently reviewed sites. No /eval directory exists in this checkout. Do not report its asserted precision as achieved real-site accuracy.
- Prior live verification already found score leakage, differing severity totals, ungrounded peer-site comparisons, client venue keywords and fixed-word-count roadmaps. The overall acceptance criteria remain unproven.

Validation boundary implementation map: AuditReportService.generate must validate the complete facts/analysis/ideas before store; latest and bySnapshotId must validate frozen snapshots before returning them. Persist validation diagnostics with report version and FAILED_VALIDATION status. PDF/Markdown/CSV access must use the same checked read path. Extend the linter input to preserve per-finding severity splits instead of recomputing headline urgency from a group maximum. Existing synthetic fixture metrics must remain distinct from real-site evaluation metrics.
