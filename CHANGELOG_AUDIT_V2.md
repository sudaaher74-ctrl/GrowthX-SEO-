# Changelog — Reigel Audit V2

## [2.0.0] — Audit Accuracy Engine & Evidence-Grounded Gemini Pipeline (Feature-Flagged `AUDIT_V2`)

### Phase 1 — Foundation, Config, Classifier & Applicability Gate
- Added single-source `config/audit_rules.yaml` for all business types, platform signatures, page-type thresholds, scoring caps, label rules, and banned phrases.
- Added backward-compatible Prisma migration `20261209113000_audit_v2_foundation` (`ProjectBusinessProfile` V2 columns + `SolutionCardCache` + `AuditFindingFeedback`).
- Implemented `BusinessClassifierService` (8 business types + 5 CMS platforms + user override) and `ApplicabilityGateService` (gates `SCHEMA_PRODUCT_OFFERS` to `ADVISORY` for `b2b_quote` and `HIGH` only when visible prices exist on `ecommerce`/`marketplace`).

### Phase 2 — Issue-Level Scoring, Caps, Labels, Thresholds & New Checks
- Implemented `AuditV2ScorerService` with 12% Issue cap, 35% Category cap, and severity-consistent grade labels (`D · Critical Fixes` requires >= 1 Critical Issue).
- Implemented `evaluatePageThresholdsFromConfig` (`home`, `category`, `product`, `article`, `contact`, `legal`) and `verifyClaimAgainstCrawl` (`evidence_ref`, banned phrases, link-graph duplicate-suggestion prevention).
- Added 5 deterministic checks in `AuditV2ChecksService`: `DEAD_FOOTER_OR_NAV_LINKS`, `APEX_WWW_REDIRECT`, `CARDS_WITHOUT_ANCHORS`, `LOGO_AS_H1`, `SOCIAL_PROFILE_TYPE`, plus rendered-DOM `ORPHAN_PAGE`.

### Phase 3 — Playbook Library & Schemas
- Added `PLAYBOOK_LIBRARY` covering the top 20 SEO checks with unique non-duplicated steps, owners, timing, and platform-specific guidance.
- Added Gemini `responseSchema` contracts in `prompts/v1/schemas.ts`.

### Phase 4 — Versioned Gemini Pipeline, Verifier Loop, Lint & Cache
- Added `prompts/v1/solution-card.system.txt`, `verifier.system.txt`, and `executive-roadmap.system.txt`.
- Implemented `lintSolutionCard`, `GeminiCardPipelineService` (parallel card generation, Verifier loop, max 2 retries with violation feedback, deterministic playbook fallback, and `SolutionCardCache`).

### Phase 5 — V2 Report Structure & Exports
- Implemented `AuditV2ReportService` and `renderAuditV2PdfHtml` with Executive Summary, 3-Phase Roadmap, Solution Cards, Ready-to-Use Assets (`DRAFT: review before publishing`), Illustrative Opportunities, Not Applicable / Unverified sections, and PDF/CSV/JSON endpoints.

### Phase 6 — Re-Audit Diff, Ticket Export, Role Views & Feedback Loop
- Implemented `AuditV2Phase6Service` (`computeReauditDiff`, `exportTickets` for Jira/Linear/GitHub Issues, `filterCardsByRole`, `AuditFindingFeedback` persistence).
- Added `AuditV2Panel` in `growthx-ai-seo` behind `AUDIT_V2` with Business Type override, Role switcher, Ticket Export, Re-audit Diff, and `"Not applicable"` / `"Wrong finding"` feedback buttons.
- Added 24 golden-site fixtures (3 per business type including `aivaenterprises.com`) and full acceptance test suite.
