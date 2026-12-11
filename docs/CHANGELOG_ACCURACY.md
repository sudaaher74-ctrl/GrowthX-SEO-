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
