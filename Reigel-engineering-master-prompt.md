# Reigel engineering master prompt

Act as the senior engineer responsible for Reigel's SEO accuracy, analytics, AI recommendations, UX and release quality. Implement, test and ship the improvements below in this repository. Work through every phase. A plan alone is insufficient.

Read AGENTS.md, the relevant local Next.js guides before coding, and Reigel-accuracy-audit-2026-12-04.md. That audit contains the 43-URL, 176-finding reference ledger. Use the December 4 MilQuuFresh snapshot as regression evidence. Reproduce against the current version first. Record already-fixed items with proof. Never hardcode this business, counts, names, products, technologies or cities into production logic.

## Operating rules

- Inventory routes, tabs, drawers, filters, pagination, help text, buttons, generated reports, exports, prompts, background jobs, data providers and downstream consumers. Trace each value from input to calculation, storage, display, recommendation, execution and verification. Record coverage per surface and state. Read every distinct string and inspect every row in the reference fixture. Use automated enumeration for repeated combinations.
- For every discrepancy record exact location, displayed wording, evidence, expected behavior, reproducible steps, root cause, affected consumers, implementation, test and status. Classify confirmed defect, unsupported inference, unclear scope, intentional behavior or unavailable evidence. Resolve scope differences before changing arithmetic.
- Preserve user work, existing integrations, entitlements, historical evidence and locked reports. Use isolated fixtures for writes, approval, billing, publishing and external delivery tests. Avoid charging customer credits, publishing customer content, modifying client websites, contacting anyone or changing client configuration during QA. Use approved deployment procedures for Reigel itself.
- Reuse existing architecture. Fix shared producers and all consumers. Include migration, cache invalidation, background workers and old records. Make retries idempotent. Prevent stale asynchronous responses from replacing newer data after workspace, date or filter changes.
- Deliver reviewable commits by phase. Run focused regressions, relevant full suites, type checks, lint, build and production smoke checks. Follow repository deployment rules for each affected host, document rollback and verify deployed revisions. Report concrete blockers and continue independent work.

## Phase 1 — Common evidence and metric rules

1. Establish one definition for every shared metric. Carry workspace, domain, source, snapshot/run ID, observed time, data window, timezone, filters, units, numerator, denominator and completeness where relevant. Distinguish source connection, permission, last success, coverage and current availability.
2. Represent measured zero, unavailable, disconnected, pending, partial, stale, failed and inapplicable separately. Preserve genuine zeros. Suppress unsupported comparisons, trends, percentage lift from a zero baseline, rankings, opportunity scores and automated tasks. Explain what would enable the measurement. Never show an empty result during loading as a completed check.
3. Every finding must expose the exact observation, affected URLs, detection rule, scope, confidence, severity rationale, intended page purpose, recommended action, responsible role and a check that repeats the original measurement. Distinguish observed facts, estimates, suggestions and owner-confirmed facts. Show contradictory signals together.
4. Route recommendations using stable issue identifiers and evidence subtypes. Keep diagnostic text, example, code, platform instructions, QA, scoring and Fix Engine actions consistent. An unknown issue should show its evidence and request review. Never silently substitute a generic fix.
5. Validate AI output against structured evidence after generation. Require source references for numbers, business claims, causes and outcomes. Use deterministic factual fallbacks when validation fails. Mark unsupported claims for confirmation throughout previews, editing, approval, copying, exports and downstream tasks. Revalidate on save and approval. Preserve edits and explain rejected claims.
6. Distinguish verified service areas, locations mentioned on pages, visitor locations, target markets and possible expansion areas. Track provenance and owner overrides. Handle aliases, overlapping regions and case consistently. Avoid inferring service, demand, guarantees, product availability or competitor wins from geography alone.

## Phase 2 — Website Audit, every tab and all 18 issue families

Technical Health. Reconcile discovered, fetched, eligible, excluded, redirected, failed and canonicalized URLs. Explain denominators and overlaps. Differentiate issue groups, occurrences, affected URLs and resolved findings. Show active filters and hidden counts. Distinguish unresolved, absent from a partial crawl and verified resolved. Document score weights, deductions, caps and rounding. Use the same scoring function for simulations. Explain the observed 20 to 74 estimate with two selected groups and the displayed deductions. Label projections and recalculate overlaps.

AI & Link Equity. Separate bot policy by agent and path, successful retrieval, rendered readability, index eligibility and actual indexing. Explain the 36/36 JS claim against the 23 core-dependent and 20 additional-content rows. Distinguish zero inbound links, unreachable from homepage, deep pages and low equity. Reconcile 30 unreachable with 7 link findings using explicit graph scope. Explain or correct /products as both hub and orphan. Separate schema pages, entities, valid items, invalid items and property errors.

Speed. Separate response time, lab results and field Core Web Vitals. Show source, device, sample size, thresholds and missing-data reasons. 108 ms crawler latency cannot establish user experience. Avoid staging speculative performance fixes. Match platform advice to detected or selected technology.

Pages and Content. Preserve URL variants, canonical relationships and discovery sources. Explain 10 types versus displayed groupings. Compare initial HTML, rendered DOM and main visible content. Exclude boilerplate consistently. Explain 37 under 350 words, 26 under 250 and 9 actionable findings using actual rule thresholds. Show each exclusion reason. Classify public, private, utility, variant and unknown intent before recommending indexing or acquisition work.

Problems to Fix. Apply the following rules to every affected URL, all supported platform tabs, developer snippets, Full Report and staged actions. Counts are fixture expectations for the old output. Document justified changes after correction.

|Original finding|Required behavior and verification|
|---|---|
|36 multiple titles|Identify tag producers where supported. Remove extras. Count tags in source and rendered DOM. A title rewrite alone cannot clear this check.|
|8 Product schema|Show exact validation failure and eligible alternatives. Supply matching Product guidance and verified Offer fields where applicable. Never substitute Organization markup, invented reviews, prices or stock. Validate every affected product.|
|33 multiple descriptions|Remove duplicate injection and verify one intended rendered description. Separate from identical descriptions across URLs.|
|1 incorrect robots|/cart shows index, follow, noindex, nofollow. Resolve both conflicting pairs using intended policy. Show meta, header and robots.txt independently. Require an actual matching rule for a robots.txt diagnosis.|
|1 conflicting canonical|Show all observed targets and where they appeared. Confirm preferred destination before suggesting one consistent declaration.|
|2 duplicate-content groups|List cluster members and compare rendered main text. Check shared app shells. Recommend consolidation, differentiation or intentional exclusion as appropriate.|
|7 missing internal links|Show graph scope, suggested relevant source pages and anchors. Verify incoming links. Avoid asserting lost rankings.|
|10 missing H1|Verify headings after rendering. Tailor headings to each page. Separate usability from search acquisition.|
|5 missing descriptions|Check public intent. Avoid sales advice for private app routes and predictions about exact Google snippets.|
|9 thin pages|Assess purpose, existing useful content and canonical status. Avoid universal word quotas or guaranteed ranking claims.|
|43 JS findings|Replace all generic drafting guides. For 23 core-dependent rows identify missing main content and advise appropriate rendering changes. For 20 additional-content rows show the difference and downgrade optional enhancements. Recheck initial versus rendered content.|
|4 alternate canonicals|Preserve intentional variants. Explain destination and report only unsupported or conflicting choices as actionable.|
|5 missing canonicals|Determine policy per URL. Never copy one example target onto unrelated pages.|
|5 short titles|Show actual text, context and optional improvement for eligible pages.|
|3 noindex|Preserve intentional cart exclusion. Review commercial exclusions before keyword targeting, indexing or rich-result tasks.|
|1 nofollow|Evaluate link-following separately and reconcile with the conflicting robots task.|
|1 short description|Check cart intent first. Use consistent advisory length guidance.|
|2 long titles|Label truncation risk. Resolve multiple tags first and verify the final title.|

Full Report. Bind generation to immutable evidence. Show crawl date, report date and newer-data notices. Prevent mixing snapshots. Preserve old downloads with clear dates. Label top five actions, twelve handoffs and eighteen total groups as separate selections. Show all URLs or “3 of 36 examples” with access to the rest. Ensure high-priority recommendations have actionable handoffs. Align owner, effort, code and verification. Check all report text, quick wins, weekly plans, scenarios, keyword targets, copy assets, handoffs, Markdown, CSV, print and PDF.

Remove unsupported claims about invisibility, actual Google snippets, lost sales and guaranteed growth. Treat ₹90 as illustrative only and replace stock instructions with verified values. Require confirmation for Juhu, Worli, Parel, Vashi, delivery guarantees and “No preservatives.” Check existing contact links and listings before suggesting additions. Replace “verify all pages are indexed” with intended-public-page checks. Resolve contradictory Search Console connection messages. Correct singular/plural, capitalization, truncated domains and internal identifiers throughout.

## Phase 3 — Search, traffic, competitors and AI

### Organic Search

Keep business keyword discovery usable without Search Console. Separate inferred ideas, user-tracked terms, observed queries and third-party estimates. Show source, product, location, intent, matching eligible page, evidence and reason for priority. Preserve user selections and explain saved Action Plan origins. Display volume, difficulty or CPC only with a real source, market and date. Check Keyword Ideas, Top, New, Rising, Page-2, Low CTR, Declining and Cannibalization individually. Require adequate history, impressions, comparable periods and URL-level evidence. Missing rows cannot establish healthy CTR. Explain the rank bands, comparison baseline and competing-page criteria. Verify search, sort, filters, tracking, pagination and competitor gap links.

### Traffic and Growth Report

- Reconcile 125 human visitors, 131 global visitors, 148 city traffic, 187 country totals, 183 channel sessions, 182 raw sessions and 176 estimated clean sessions. Trace source queries, aggregation, top-N limits, distinct users, bot filtering, timezones and snapshot dates. Preserve legitimate differences and expose why they differ. Check landing-share denominator, daily averages, engagement weighting and period comparisons.
- Label suspected datacenter traffic as estimated. Boardman alone accounts for 3/182, about 1.65%. Both hubs together account for 6/182, about 3.30%. Retain raw views. Review internal/admin visits, unknown landing paths and Reigel referrals without automatically excluding legitimate visits.
- Exercise Globe, Map, Flows, city/country/live controls, timeline, channels, referrers, landing details, devices and AI referrals. Zero measured events alone cannot prove missing configuration. Distinguish setup unknown, configured with zero events and unavailable. Explain attribution limitations.
- Remove zero-click conclusions and high-priority city tasks derived from unavailable GSC across all seven locations. Exact GA4 city absence cannot establish absent local demand. Check existing relevant pages before creating another. Avoid assigning Sweet Lassi or rewriting the homepage for every market without relevance evidence. Preserve valid location-specific actions.
- Reconcile Growth Report 0/20 AI answers with AI Visibility 0/30 by displaying run, engines and included answers. Rebuild affected editable reports under normal generation rules, with historical versions retained.

### Competitor Intelligence

- Battleground and both rival dossiers. Compare equivalent crawl scope, health methodology, freshness and completeness. Distinguish indexed, indexable and fetched. Explain rank and top-rival selection.
- Gaps. Trace 535 raw topics versus 18 opportunities. Show filter, grouping, deduplication and display limits. Reconcile 31 items, 11 architecture comparisons, eight types and two depth comparisons. Replace repeated “Pages” headings with actual categories. Match synonyms, product variants, existing equivalents and geography. Investigate sesame oil under the dairy-only filter. Separate adjacent opportunities. Explain zero schema gaps versus invalid own Product markup.
- Rival Radar. Reject failed reads and error documents as editorial baselines. Nine headline events reference “403 Forbidden.” Recompute related word, metadata and headline changes using comparable successful snapshots. Separate recovered access, incomplete coverage, missing pages and confirmed changes. Show comparison dates and last successful run. Reassess existing staged actions while preserving history. Check all 40 reference events and both rival filters.
- Full Report. Apply identical scope to counts, narrative, plans and exports. Avoid inferring traffic, demand or quality from word count alone.

### AI Visibility

- Tracked Prompts. Reclassify all ten prompts by explicit brand, named competitor and purchase intent. Six generic prompts were labeled branded. Make persona choices fit household dairy buyers and other business types. Distinguish requested language/location from actual measured coverage. Use one engine registry for ChatGPT, Gemini, Claude, Perplexity, Sarvam and future engines. Keep disabled, unconfigured, queued, failed and measured states consistent.
- Responses. Compare every saved answer with extracted entities, exact supporting excerpts, source URLs, date, language and engine. Separate mention, recommendation, linked citation and source-only reference. Account for aliases and negation. Explain 15 mentions versus six answers and 30 measured answers. Exclude failed or unavailable answers from denominators. Preserve full evidence for review.
- Gap tasks. Inspect all 69 reference candidates. Distinguish direct brands, directories, marketplaces, publishers and unverified entities. Group mobile and www aliases where appropriate while preserving original URLs. Replace “MilQuuFresh vs Justdial” with an evidence-based listing review. Match task to buyer intent, existing content and verified facts. Show priority reasoning, confidence and a repeatable follow-up measurement.
- Simulator. Label saved API previews, actual search observations and hypothetical content distinctly. Explain Gemini naming Country Delight while showing zero competitor threat. Reconcile source counts such as 125 mentions and 100% share with the defined universe. Link snippets to the correct crawl. Explain the 63% readiness calculation and label it as a heuristic unless calibrated. Show observed citation rate separately. Remove unsupported causal explanations. Mark already-passing crawler checks appropriately.

## Phase 4 — Remaining modules and execution

- Local & Maps. Preserve the warning about AAI EKVIRA ENTERPRISES until association with the workspace is established. Propagate listing confidence to ratings, reviews, QR posters, generated copy and schema. Never silently switch listings. Verify Overview, Rank Map, Reviews, Listings and Posts. Separate unchecked, missing and confirmed listings. Explain rank grid coverage and dates.
- Backlinks. Check Overview, Intelligence and its nested sections, Link Gap, Recovery, Opportunities, Profile, Reports and Source Checks. Distinguish provider index, observed links, verified live links, pending checks and confirmed losses. Show coverage, provider date, destination, evidence and next step. Avoid claims of complete coverage or an authority change without measurements.
- Fix Engine. Trace actions from every module through staging, assignment, editing, approval, applying, rechecking and reporting. Deduplicate by workspace, intended outcome, target and root cause. Keep separate products and legitimate distinct actions. Explain 19 audit tasks versus 18 groups and reconcile open, queued, staged and verified counts. Revalidate legacy tasks and flag obsolete or contradicted advice before reuse. Preserve completed work and manual edits.
- Content Studio. Exercise unsupported claim markers, edits, saving, reopening, alternate approval paths and exports. Require factual confirmation or removal. Ensure markers cannot disappear through formatting alone. Validate generated structured data against visible facts.
- Auto-Apply and Verified Results. Distinguish proposed, approved, applied, deployment pending, live check passed, observing, measured change and inconclusive. Require recorded evidence for every transition. Preserve the three earlier fixes covering observation progress, claim approval and duplicate local tasks. Test failures, retries and rollback. Avoid attributing performance changes to a fix without evidence.
- Dashboard and Clients. Reconcile ten prompts and thirty checks with portfolio zero and Verified Results “Not measured.” Label distinct scopes. Verify workspace switching, onboarding completion, plan usage and date controls.
- Monthly Report. Exercise every section, previews and export formats. Keep the December 1 locked snapshot and its 20 checks historically accurate. Show snapshot date, coverage and later changes separately. Confirm shared views agree with locked data.
- Settings. Verify websites, integrations, agents, automation, account, credits, subscriptions, product tour and white-label controls using safe fixtures. Propagate property and sync status consistently. Check disconnected, expired, empty, partial and successful states.

## Phase 5 — Advanced improvements after accuracy fixes

1. Add an evidence drawer wherever users need to understand a metric or recommendation. Include source, calculation, affected URLs, before/after evidence, limitations, owner and verification.
2. Group repeated template defects into one actionable task with every affected URL and separate per-URL verification. Support intentional exclusions with reasons, review dates and audit history.
3. Add explainable prioritization using observed severity, affected eligible pages, business relevance, confidence and effort. Mark forecasts and assumptions. Avoid fabricated revenue or traffic.
4. Connect business keywords, local service areas, existing landing pages, competitor evidence and AI buyer prompts. Suggest update, consolidate, investigate or create based on actual coverage.
5. Provide consistent progress history from discovery to verified result. Surface regressions and stale evidence. Add report consistency checks before generation and export. Make missing evidence visible even in client presentation mode.
6. Improve plain-language wording, keyboard navigation, mobile tables, accessible labels, empty states and recovery instructions. Retain technical detail on demand.

## Release gates

- Produce a coverage matrix with route, tab, control, state, fixture, expected, actual, result and proof. Track pass, fail, blocked and untested explicitly. No sampling for the reference dataset.
- Replay all 176 original findings across all supported guide variants. For each, verify URL, diagnosis, action, snippet, QA and downstream wording. Record intended suppressions and score changes. Add regression tests for every confirmed mapping defect.
- Test additional businesses including a local service provider, national ecommerce shop, SaaS company, multilingual site and a new workspace without integrations. Cover real zero, missing, partial, stale, conflicting and complete data. Verify 7/28/90-day changes, pagination, timezone boundaries and workspace isolation.
- Compare UI, generated text, staged tasks and every export against the same fixture. Inspect actual rendered PDFs for clipped tables, incomplete URLs, stale numbers and unsupported statements. Verify locked reports stay stable.
- Require zero known high-impact wrong fixes, invented business facts, false verification successes and missing-as-zero decisions in release fixtures. Prevent affected features from presenting unsupported results when evidence is incomplete.
- Measure accuracy using independently labeled expected results. Report detection precision and recall only where ground truth includes missed cases. Report guide correctness, evidence coverage, cross-view agreement and unsupported claim rate with explicit numerators, denominators and exclusions. Never infer universal accuracy from one customer.
- Deliver the release summary, issue register, changed files, tests and results, before/after examples, migrations, deployment identifiers, smoke evidence, rollback instructions and remaining limitations. State exactly what is fixed locally, deployed, verified or blocked. Continue through all authorized work.
