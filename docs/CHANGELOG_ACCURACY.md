# Reigel Accuracy & Scoring Changelog

All changes to crawler failure classification, coverage gates, severity/scoring rules, URL normalization, and report validation are documented here.

## [2026-12-11] — Round 4 Accuracy & Linter Upgrade

- `content-ideas.service.ts`: Filtered `sitePages` to `INDEXABLE` 200 pages; added `matchContentIdeaTarget` with topic overlap + page-type compatibility (`New page idea` when unmatched).
- `executive-pdf-chrome.ts`: Labeled Copy-Paste Growth Kit `TEMPLATE` unless `allClaimsVerified` is true.
- `src/config/issueRules.ts` & `issue-rules.ts`: Added `RAW_RENDERED_HEAD_DIFFER` (`MEDIUM`), downgraded identical JS-only `MULTIPLE_TITLE_TAGS` to `LOW`, and added `justification` field to `IssueRuleDefinition`.
- `report-linter.ts`: Added blocking checks for per-URL evidence parity, suggested copy pixel-width, invalid content-idea targets, utility-page High findings, lowercase prose fragments, unnamed unfetched URLs, and generic `"Business Services"` when product/service evidence exists.
- `eval/accuracy-eval.spec.ts`: Added multi-platform `/eval` harness (Shopify, WordPress, Next.js SPA, B2B, Local Service, Content Site) enforcing `>= 95%` precision and `0` false High findings.

---

## [2026-12-09] — Phases 1–9 Accuracy Upgrade

### Phase 1: Crawler Reliability
- `fetch-error.ts`: Added strict `FetchFailureCode` taxonomy (`DNS_ERROR`, `TLS_ERROR`, `CONNECT_TIMEOUT`, `READ_TIMEOUT`, `CONNECTION_RESET`, `CRAWLER_CANCELLED`, `HTTP_4XX`, `HTTP_5XX`, `BLOCKED_CHALLENGE`). `AbortError` / `CanceledError` / `ERR_CANCELED` map to `CRAWLER_CANCELLED` and are never emitted as site defects.
- `fetch.service.ts`: Set default timeout to `25s`, added up to 3 retries with exponential backoff (`2s, 5s, 10s`), and recorded per-attempt `FetchAttemptRecord` telemetry (`attemptNumber`, `startTime`, `endTime`, `ttfbMs`, `totalTimeMs`, `userAgent`).
- `crawl-engine.ts`: Set default per-host concurrency to `3` with a global semaphore (`MAX_GLOBAL_CRAWL_CONCURRENCY = 12`), added a second-pass retry for transient failures, recorded `crawlStartedAt`/`crawlFinishedAt`, and excluded `fetchFailed` from `deadSitemapUrls`.

### Phase 2: Coverage Gate
- `audit-report-pdf.ts`: Audits with `coverage < 90%` or failed homepage return `Incomplete` (grade withheld). Audits with `> 10%` non-indexable pages are capped below `A`/`B`.
- `graph.service.ts`: Suppressed `ORPHAN_PAGE` when homepage failed.

### Phase 3 & 4: Single Severity Config & URL Normalization
- `src/config/issueRules.ts`: Created single source of truth for rule `severity`, `weight`, `exclusions`, and pixel-width font metrics (`TITLE_MAX_PX = 580`, `META_DESC_MAX_PX = 920`).
- `issue-rules.ts` & `audit-report.service.ts`: Wired `SEVERITY_WEIGHTS` and `severityRationaleFor` post-gate so label, weight, and rationale never disagree. Excluded utility/parameterized URLs from metadata/thin-content scoring. Differentiated raw vs JS-only `MULTIPLE_TITLE_TAGS` and `MULTIPLE_META_DESCRIPTIONS`.
- `indexability.ts`: Normalized `www.` vs apex canonical host comparison so host-prefix differences do not mark sites `NOT_INDEXABLE`.
- `crawl-engine.ts`: Skipped query-parameter variants (`?service=`, `?location=`, `?sort=`, `?brand=`, `?category=`, `?variant=`, `?filter*`) at discovery time with separate `parameterVariantsSkipped` counter.

### Phase 6, 7, 8 & 9: Report Linter, AI Grounding, New Checks & Regression Suite
- `report-linter.ts`: Added `validateReport(report)` checking population reconciliation, severity/weight parity, GSC consistency, quick-win contradiction checks, incomplete-audit grade gate, and timestamp bounds.
- `audit-report.service.ts`: Required non-zero GSC/GA4 metrics for `Connected` status; added `[CONFIRM: ...]` scrubbing for unverified percentage/superlative claims.
- `issue-rules.ts`: Added `PLACEHOLDER_OR_DUPLICATE_LINKS` and `PLACEHOLDER_SOCIAL_LINKS`.
- `tests/fixtures/sites.json` & `accuracy-regression.spec.ts`: Added 10 fixture sites (5 test sites + 5 healthy controls) and regression tests (a)–(k).

---

## Before / After Comparison (5 Fixture Sites)

| Site | Old Score / Grade | New Behavior | False Positives Removed | New Findings / Gates Added |
|---|---|---|---|---|
| `brandkettle.co.in` | `72` (graded despite 83% coverage & failed homepage) | `INCOMPLETE` (grade withheld until full crawl succeeds) | Transient `timeout: canceled` homepage failure, false dead-sitemap `/about` & `/services`, false orphans | `CRAWLER_CANCELLED` suppressed; 90% coverage gate; second-pass retry |
| `milquufresh.in` | `23` | Re-scored without utility/cart inflation or mismatched Medium/Weight-8 | Cart `noindex` High penalty; contradictory `MEDIUM` label with `weight 8` rationale; unverified `"farm-fresh ... doorstep"` | Commercial `noindex` on product pages elevated to `HIGH`; `[CONFIRM: ...]` tag on unverified copy |
| `aivaenterprises.com` | `48` (graded despite 89% coverage & failed homepage) | `INCOMPLETE` (grade withheld); `0` Offer schema findings when no public price | 23 B2B `SCHEMA_PRODUCT_OFFERS` HIGH penalties; 23 false orphans while homepage failed | B2B price gate (`no_visible_price`); orphan suppression on failed hub |
| `osinterior.in` | `85 (A)` despite 53/55 non-indexable & 19 `?location=` URLs | `www` vs apex canonical no longer `NOT_INDEXABLE`; `?location=` skipped at discovery | 53 false `NOT_INDEXABLE` canonicals; 19 `?location=` contact URLs in totals | `CANONICAL_HOST_MISMATCH` (`LOW` informational); `>10%` non-indexable grade cap |
| `www.beupros.com` | `64` (graded despite 72% coverage) | `INCOMPLETE` (grade withheld); 243-word page not flagged thin against 250; `LONG_TITLE` `LOW` | `"too little content to rank for anything"` on 243-word pages; inconsistent `LONG_TITLE` severity | `PLACEHOLDER_OR_DUPLICATE_LINKS` (footer `/shop` links), `PLACEHOLDER_SOCIAL_LINKS`, `NO_STRUCTURED_DATA_ECOMMERCE` (`0%` JSON-LD) |


## Current release review — 2026-12-10

# Accuracy behavior changelog

## 85798b8 — deployed

- Cloudflare email protection crawler failures are advisory with browser verification guidance.
- Competitor topic gaps without measured query demand have low confidence and require business-fit review.
- Organic Search property totals use the GSC summary rather than summing the visible query subset.
- Thin-content guidance includes commercial details only where verified and appropriate to the business model.

Validation: clean backend build; eight relevant Jest suites, 138 passing tests; frontend data, design, typecheck and production build passed. Deployment script completed successfully on retry. Full post-deploy report verification remains in progress.

## Working plan

Recorded the ten-phase acceptance scope and live incomplete-crawl scoring defect in ACCURACY_PLAN.md. Documentation introduces no runtime behavior change.

### Pending integration

Added an explicit publication gate contract requiring completed crawl, 90% unique analysed URL coverage, homepage success and no failed main-navigation pages. This helper is not yet wired to report consumers; existing production behavior remains until integration and required verification pass.

### Coverage integration in progress

Full report generation now checks stored final URLs, homepage and navigation evidence before retaining a legacy score. Invalid URL evidence suppresses the score instead of throwing. Technical Health suppresses numeric scores during unfinished crawls and below 90% readable coverage. Gate/report regression suites: 47 tests passed. Backend clean build passed before the final validation changes; complete release checks remain pending.

Release verification: clean backend build passed; 3 Jest suites / 47 tests passed; frontend check:data, check:design, typecheck and production build passed after final edits. Remaining score surfaces and ten-phase acceptance work remain open.

### Pending comparison correction

Live verification confirmed running-score suppression. Hide the historical comparison ribbon unless the current crawl is completed. Public website HTTP 200 confirmed after deployment.

### Pending report consistency correction

Propagate current-report score suppression into its crawl comparison and display the actual suppression reason, rather than claiming too few readable pages. Source review found the severity mismatch comes from assigning a group maximum severity to every occurrence while the Technical Health chart counts each stored finding severity. A shared severity definition remains required.

Mixed-severity groups retain per-finding severity counts for headline totals and expose their split in the expanded report. Group badges identify the most severe member and are explicitly labelled as such. Regression: one Medium plus one Low remains one of each.

Pending: preserve prior raw/rendered HTML on HTTP 304 reuse so navigation and rendering evidence survive unchanged-page crawls. Test the saved navigation evidence, rather than treating reused metadata as a newly analysed empty page.

HTML reuse verification: clean backend build, 4 relevant Jest suites / 78 passing tests, and frontend data/design/typecheck/build all passed.

Pending production validation integration: added a deterministic report adapter preserving mixed-severity counts and an explicit linter rejection of numeric scores on incomplete audits. Save/read enforcement and the remaining requested checks are still being implemented.

Validation enforcement now runs on generation, latest saved report reads, and explicit snapshot exports. Generated reports persist validation diagnostics; failed validation returns FAILED_VALIDATION without report contents. Missing legacy facts and contradictory legacy totals are rejected. Verified: clean backend build, 4 Jest suites / 52 passing tests, frontend data/design/typecheck/build passed. This implements the existing linter boundary; remaining thirteen-check coverage and admin alert delivery are still open.

Pending admin visibility: operations summary queries persisted FAILED_VALIDATION reports from the last24hours and displays critical alerts with project/report identifiers. Database errors are not silently treated as zero failures. Validation and deployment are pending.

Admin alert verification: clean backend build, 3 relevant suites / 37 passing tests (including 13 admin tests), and frontend data/design/typecheck/build passed. Alerts identify blocked reports using persisted diagnostics; failures to query diagnostics are surfaced rather than interpreted as healthy.

Pending content-rule integration: introduced deterministic same-template cohort evidence (at least3 readable public pages; flag copy below half the cohort median; unknown templates unassessed). It is not yet wired to detectors or report counts. No production content-rule behavior changes until integration and validation complete.

Content comparison integration: crawl completion replaces fixed-threshold THIN_CONTENT findings with within-crawl page-type cohort evidence. Requires at least3 readable indexable public peers, excludes parameter variants and duplicate-content hashes, flags copy below half the cohort median, and records peer URLs/median/cohort size. Main per-page detector no longer invents a cohort comparison; alternate detector requires explicit cohort evidence. Technical Health opportunities and report thin-page counts read persisted findings; exports no longer label them under250words. Verified clean backend build, 7 Jest suites /115 passing tests, and frontend data/design/typecheck/build. Page-type cohorts are used; finer CMS-template detection remains an evaluation limitation.
