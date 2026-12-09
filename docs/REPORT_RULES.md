# Reigel Report Rules & Linter Specification

Human-readable reference for [`growthx-ai-crawler/src/config/issueRules.ts`](../growthx-ai-crawler/src/config/issueRules.ts) and [`growthx-ai-crawler/src/modules/audit-report/report-linter.ts`](../growthx-ai-crawler/src/modules/audit-report/report-linter.ts).

## 1. Severity & Scoring Weights (Single Source of Truth)

| Severity | Weight | Meaning |
|---|---:|---|
| `CRITICAL` | 20 | Confirmed blocker preventing page loading or core search-engine access on primary pages |
| `HIGH` | 8 | Material technical defect degrading crawlability, indexing signals, or commercial visibility |
| `MEDIUM` | 3 | Noticeable on-page, structured data, or internal linking optimization gap |
| `LOW` | 1 | Minor hygiene or pixel-width / display optimization |
| `ADVISORY` | 0 | Optional business or editorial improvement |
| `INFORMATIONAL` | 0 | Expected behavior or diagnostic observation |

## 2. Issue Rules & Exclusions

| Rule ID | Severity | Weight | Exclusions |
|---|---|---|---|
| `FETCH_FAILED` | `HIGH` | 8 | `single_attempt_only`, `crawler_cancelled` (`CRAWLER_CANCELLED` never shown as site defect) |
| `NOINDEX_ON_COMMERCIAL_PAGE` | `HIGH` | 8 | `utility_page` (`/cart`, `/checkout`, `/account`, `/login`, `/register`, `/app/*`, `/search`, `?param`) |
| `MISSING_TITLE` | `HIGH` | 8 | `utility_page`, `noindex`, `canonicalized_away` |
| `LONG_TITLE` | `LOW` | 1 | `utility_page`, `noindex`, `canonicalized_away` (evaluated at `~580px` display width) |
| `MISSING_META_DESCRIPTION` | `MEDIUM` | 3 | `utility_page`, `noindex`, `canonicalized_away` |
| `LONG_META_DESCRIPTION` | `LOW` | 1 | `utility_page`, `noindex`, `canonicalized_away` (evaluated at `~920px` display width) |
| `MULTIPLE_TITLE_TAGS` | `HIGH` (raw) / `MEDIUM` (JS-only) | 8 / 3 | `utility_page` |
| `MULTIPLE_META_DESCRIPTIONS` | `HIGH` (raw) / `MEDIUM` (JS-only) | 8 / 3 | `utility_page` |
| `THIN_CONTENT` | `LOW` | 1 | `utility_page`, `noindex`, `duplicate_cluster`, `gallery` |
| `CANONICAL_POINTS_ELSEWHERE` | `MEDIUM` | 3 | `utility_page`, `normalized_self_equivalent` (`www`/apex, trailing slash) |
| `CANONICAL_HOST_MISMATCH` | `LOW` | 1 | Informational only; never marks page `NOT_INDEXABLE` |
| `SCHEMA_PRODUCT_OFFERS` | `MEDIUM` | 3 | `b2b_quote_only`, `no_visible_price` |
| `NO_STRUCTURED_DATA_ECOMMERCE` | `MEDIUM` | 3 | Non-ecommerce sites |
| `PLACEHOLDER_OR_DUPLICATE_LINKS` | `MEDIUM` | 3 | Root `/` links; requires `>= 3` distinct nav/footer labels pointing to same URL |
| `PLACEHOLDER_SOCIAL_LINKS` | `LOW` | 1 | Social URLs with full brand profile path |
| `ORPHAN_PAGE` | `MEDIUM` | 3 | `utility_page`, `incomplete_crawl`, `failed_hub_page` |
| `JS_RENDER_REQUIRED` | `INFORMATIONAL` | 0 | Informational unless raw HTML has `< 50` words and `0` links |

## 3. Report Linter (`validateReport`) Blocking Checks

1. `RECONCILIATION_INDEXABILITY`: `indexable + nonIndexable + indexabilityUnknown == attempted`.
2. `RECONCILIATION_FETCH`: `successful + redirected + blocked + errored + unreachable == attempted`.
3. `SEVERITY_WEIGHT_MISMATCH`: every finding's severity matches its scoring weight.
4. `HEADLINE_URGENT_MISMATCH`: headline Critical+High count matches recomputed findings.
5. `GSC_CONNECTED_NO_DATA` / `GSC_COVER_LIMITATIONS_CONFLICT`: Search Console Connected requires real GSC data and must agree with limitations.
6. `QUICK_WIN_FAILED_URL` / `QUICK_WIN_CONTRADICTS_APPENDIX`: quick wins cannot cite failed URLs without `unverified` or contradict appendix findings.
7. `GRADE_ON_INCOMPLETE_AUDIT`: `INCOMPLETE` audits (`coverage < 90%` or failed homepage) cannot emit a letter grade.
8. `HIGH_GRADE_DESPITE_NON_INDEXABLE`: no `A`/`A+`/`B` grade when `> 10%` of assessed pages are non-indexable.
9. `TIMESTAMP_OUT_OF_BOUNDS`: timestamps must lie within `[crawlStartedAt, crawlFinishedAt]`.
