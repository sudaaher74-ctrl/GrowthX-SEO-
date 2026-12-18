# Launch engineering brief for Reigel

## Master instruction

Act as the engineer responsible for Fix Engine accuracy. Implement each numbered ticket separately and report its tests. Read AGENTS.md and the installed Next.js guides before coding. Reproduce against the current revision first. Preserve working fixes. Use isolated fixtures and a test repository. Keep customer changes reviewable. Do not merge customer PRs, publish content or alter production records during testing. Follow repository release procedures for approved releases. Preserve historical evidence and supply rollback steps.

Read the [audit](Reigel-Fix-Engine-launch-audit.md). For one issue, copy this instruction and the corresponding ticket. P0 blocks broad automatic processing or trustworthy completion claims. P1 is required for a clear launch experience. Locations below refer to revision 3477018c. F means growthx-ai-seo/src/components/fix-engine and B means growthx-ai-crawler/src/modules/automation. E means B/engineer-agent.service.ts and G means F/github-fixes-log-view.tsx.

First export a read-only inventory for the selected project and time range. Include every page of results, nested finding and saved task. For every ID record source snapshot, raw observation, recommendation, eligibility, prerequisites, owner, URLs, current run, PR, verification and next action. Reconcile inventory totals to each tab. Explain every difference. Do not assume all 92 historical items still exist. Return one disposition per requested ID even for invalid, deferred or unchanged work.

## Dispatch and coverage

### FE01 · P0 · Remove the early stop
E 585–623, 927 and PR #27. Remove the instruction to finish after 1–3 key pages. Keep examples for explanation only. Plan against every intended target. Locate shared producers before page overrides. Continue in bounded batches with saved remaining IDs. Test 36 pages with one shared template, 36 independent overrides and a run interrupted after three. Require explicit remaining work and safe resume.

### FE02 · P0 · Preserve every URL
E 552 enriches the first 40 unique URLs. The short instruction samples three and additional affectedPages data is also passed. Trace upstream grouping, storage, retrieval and display for other limits. Persist a frozen target list per run and fetch evidence in chunks. Track missing evidence explicitly. Test 41, 43 and 101 URLs, repeated URLs across different rules and a failure on the last URL. Confirm later URLs receive the same checks.

### FE03 · P0 · Route work by capability
G 95, F/plan-view.tsx 185 and E 291. Replace inconsistent eligibility decisions with one server decision shared by every entry point. Return available actions, reason, missing input and verification method. Split mixed tasks into linked children. Offer GitHub only for an actionable repository change with a known target or a clearly labeled investigation. Offer CMS, external setup, owner review, monitoring or no action otherwise. Test connected and disconnected projects, missing files and every route below.

### FE04 · P0 · Make selection limits consistent
G 802–831, 957, 1710, F/plan-view.tsx 185–196, F/batch-fix-modal.tsx 94, B/automation.controller.ts 134 and E 503–537. “Queue next 8” takes six. Plan/controller permit 15 while engineer rejects above eight. Use a shared advertised limit and split larger submissions into tracked batches. Count eligible items after filtering. Test 0, 1, 6, 8, 9, 15, 16 and 92. A 15-item eligible selection at eight per run yields 8+7.

### FE05 · P0 · Return truthful receipts
E 515–537 and G queue handler. Mixed selections can lose ineligible IDs or stop on a stale group. UI can advance requested items despite partial acceptance and ignored transition failures. Have the server own acceptance and state changes. Return accepted, blocked, stale, missing and already active IDs with reasons. Handle partial success explicitly. Test a valid, stale, external and missing ID together plus a failed write. No rejected ID may appear queued.

### FE06 · P0 · Make “next” advance
G 670, 802. Selection starts from the top with no reliable progress indicator there. Exclude active, covered and pending-review work. Use stable ordering, durable progress and duplicate submission protection per project, finding, target and evidence revision. Test double-click, two tabs, timeout after PR creation, restart, closed unmerged PR and a later regression. Reuse an existing matching PR and allow intentional retry with history.

### FE07 · P1 · Expose the whole list
G 1722. Replace the first-12 slice with accessible pagination or load more. Preserve filters, selection and counts. Distinguish select visible, next eligible and all matching. Test the 21/17/6/48 fixture. Reach every one of 92 exactly once across source filters, including item 92, without guessing search words.

### FE08 · P0 · Scope Quick-Fix
G 845, 942, 1660 and B/automation.service.ts 247, 755. UI counts groups, submits without IDs and server selects up to 25 open AI-fixable issues across project crawl history before patch safety checks. Preview and submit exact current issue IDs. Revalidate at execution, explain unsafe, unmapped and failed patches and expose the remainder. Test an AI filter, two crawl generations, 26 eligible rows and an unsafe patch. No unrelated or superseded row may change.

### FE09 · P0 · Preserve staged tasks
F/saved-tasks-panel.tsx 88, 210. “Dispatch All” flattens tasks into limited text, with 2,500 and 2,000 character budgets reduced by guard text. Pass structured IDs and complete instructions separately. Label composer preparation and actual submission distinctly. Test long multilingual tasks with unique final instructions. Every ID and final instruction must survive or receive an explicit blocking reason.

### FE10 · P1 · Fix CMS multi-selection
G 1651. The CMS action opens the first selected item. Either enforce single selection with clear wording or step through all supported items with progress. Test three selected items, one unsupported and one cancelled. Preserve unsent work.

## Correctness and proof

### FE11 · P0 · Stop forcing edits
E 621–623. Remove mandatory edits for traffic, competitor and AI tasks. Apply instructions per finding, splitting incompatible batches. Permit evidence-backed unchanged, unresolved and external outcomes. Test an already-correct page alongside missing metadata and GA4 setup. Only justified code belongs in the draft.

### FE12 · P0 · Remove prose-based success
E 745–767. Words such as “verified” or “present” can advance a whole no-change batch. Require structured evidence per target and scope. Test “not verified”, “not present”, unrelated positive text and a mixed batch with one confirmed repository match. None establishes live success. Preserve unknown status when evidence is missing.

### FE13 · P0 · Attribute edits explicitly
E 1255. Remove rotating assignment by edit order and first-URL fallback. Link each edit to actual finding IDs, files, fields and target URLs. Support many edits for one finding and one edit for many pages. Leave unmapped edits pending review. Test reversed edit order, shared layout and two rules on one URL. Never invent a baseline.

### FE14 · P0 · Prevent premature progress and lost history
E 796, 1349. Advance only covered items after PR creation. Track write failures and reconcile interrupted ledger updates against the existing run and PR. Test a PR covering one of four tasks, then interrupt the ledger write. Recovery must preserve three outstanding tasks without creating another PR.

### FE15 · P0 · Separate repository, deployment and live proof
B/proof-of-impact.service.ts 873–1104 and G 2324. Model draft, merged, deployed, live checked, manual confirmation and impact independently. Derive labels from event type and evidence scope. Initialization, baseline and repository checks cannot display Verified Live. Reproduce #9bb8a229, a merged undeployed PR, failed deployment, unsupported generic edit and rollback. Require a dated passing live check for that target and revision.

### FE16 · P0 · Verify the full original scope
B/proof-of-impact.service.ts 873–1104, 1382, 1539, 1781. Audit first-snapshot selection and snapshot counts. Join distinct current checks to the frozen finding × URL list. Keep retries as history. Show pass, fail, pending, unsupported, blocked and approved exclusions. Missing pages cannot silently shrink the denominator. Test 3/36, 35/36 plus one timeout, repeat passes for one URL and a later failure. Require complete applicable coverage for group success and disclose exclusions.

### FE17 · P0 · Replace generic checks with rule-specific verification
Generic CODE_AND_SEO_UPDATE can return unsupported. Persist original rule and expected result with each edit. Reuse the audit evaluator on deployed output. Record URL, timestamp, revision when known, observed before/after, method and failure reason. Unsupported work gets a named manual check. Run all W cases below. Keep technical resolution independent of traffic or AI impact.

### FE18 · P0 · Protect manual confirmation and approval
G 1850. Preserve owner attestation separately from automated proof. Require scope, evidence and reason. Keep unsupported claims blocked in Content Studio until resolved. Test a queued item, external setup, unresolved claim and evidence-free Verified Results. No fabricated observation progress, approval or automated pass.

### FE19 · P1 · Show actual validation
G 1931 and PR #21. Report syntax, build, tests, preview and live checks individually as passed, failed, skipped or unavailable with reasons. Include target coverage and unresolved items in PR body. Test skipped build, failed build and a successful build with a failing rendered page. Keep incomplete work visibly draft.

### FE20 · P1 · Reconcile counts and terminology
Trace Action Plan, Auto-Apply, Improvement Log, Verified Results and Monthly Report to scoped IDs. Define open, staged, queued, accepted, applied and verified. Show source date, filters and units. Explain 19 versus 21 audit actions, 18 historical rule groups, 90 queued labels, one applied entry and six historical PR links. Test frozen monthly snapshots and current data separately. Never force unlike totals to agree.

### FE21 · P0 · Recheck old work
Revalidate current evidence before dispatch. Reconcile stale tasks and historical PRs #19–27 listed in the audit. Preserve original records. Produce a dry-run migration mapping every unsupported success to review, with reasons and rollback. Test cart image, restored competitor page, overlapping Sweet Lassi suggestions and already-covered local areas. Preserve distinct products and intents. Rerunning reconciliation must be harmless.

## Website Audit · individual repair instructions

Apply each instruction to every matching row in the [page checklist](Reigel-Fix-Engine-page-checks.md). Counts are historical fixtures. Reproduce each condition first. Compare Problems to Fix, full report, plan, PR description and post-deployment recheck against the same rule and URL. Keep already-correct guidance. Where a prerequisite is missing, ask the owner and keep the finding open for review.

|Case|Historical rows|Implementation and passing evidence|
|---|---:|---|
|W01 Multiple titles|36|Locate competing initial and rendered title producers. Remove duplication in the owning template or CMS. Assert one correct title after navigation and reload.|
|W02 Product schema|8|Show exact missing Product fields. Use confirmed product and offer facts only. Validate rendered markup and report indexing eligibility separately. Test unavailable stock and excluded products.|
|W03 Multiple descriptions|33|Find both producers. Remove the duplicate at source. Verify exactly one intended rendered description on each target. Rewriting both strings cannot pass.|
|W04 Robots conflict|1|Confirm cart policy. Inspect response headers and initial and rendered directives for both indexing and following. Resolve conflicts in the actual producer. Recommend robots.txt changes only with independent evidence.|
|W05 Conflicting canonicals|1|Show all cart targets. Confirm intended destination before edits. Check headers and rendered output agree with the chosen policy.|
|W06 Identical content|2|Compare rendered main content and intent for both routes. Exclude shared shells. Seek editorial approval for differentiation or consolidation. Recheck both routes and destinations.|
|W07 No incoming links|7|Propose relevant source pages and anchors. Edit the source. Recrawl and verify an incoming navigable link to each intended article. Avoid ranking claims.|
|W08 Missing H1|10|Check rendered headings and page purpose. Add the intended main heading in template or CMS where appropriate. Separate account usability from search acquisition.|
|W09 Missing description|5|Review eligibility for each app route. Add factual descriptions to approved public pages. Verify exactly one. Record intentional exceptions.|
|W10 Thin content|9|Expose actual threshold, rendered evidence and page purpose. Check canonical variants. Require editorial review before adding useful material. Re-evaluate the original rule and avoid padding.|
|W11 JavaScript dependency|43|Compare initial and rendered main sections. Test 23 core and 20 additional-content examples. Address necessary initial content in rendering code. Document optional differences. Confirm both views retain intended content.|
|W12 Alternate canonical|4|Verify destination and intent. Preserve valid consolidation. Fix only unintended targets and verify final destination and declaration.|
|W13 Missing canonical|5|Choose the intended target per route. Avoid copying /app everywhere. Verify correct declaration or record justified exception.|
|W14 Short title|5|Show actual text, intent and threshold. Review eligible pages. Confirm approved title and uniqueness. Length alone is advisory.|
|W15 Noindex|3|Preserve intentional cart exclusion. Ask about commercial routes independently. Align keyword and schema advice. Verify effective directives without promising indexing.|
|W16 Nofollow|1|Check cart link policy independently of indexing. Resolve conflicting directives and retest both dimensions. Combine compatible edits with W04 while preserving separate checks.|
|W17 Short description|1|Review cart eligibility before suggesting copy. Preserve intentional exclusions. If approved, check actual rendered text and uniqueness.|
|W18 Long title|2|Resolve W01 first. Reassess actual title length and relevance on both blog pages. Describe truncation as possible. Verify approved output.|

## Other modules · separate routing tickets

|Ticket|Required behavior and test|
|---|---|
|M01 Organic Search|Separate inferred keyword ideas, tracked terms and measured Search Console queries. Test unavailable data versus measured zero. Require query, page, period and intent before proposing a page edit. Tracking setup belongs in the product.|
|M02 Traffic|Split GA4 signup instrumentation from property configuration and event validation. Test existing tracking to avoid double firing. Confirm one test signup and its recorded event. Never infer zero clicks from absent data.|
|M03 Competitor Intelligence|Require comparable successful captures and relevant product or area. Test an error page followed by recovery. Route research to review and only approved owned-page changes to implementation.|
|M04 AI Visibility|Separate own mentions, rival mentions and source citations. Normalize mobile directory domains while retaining URLs. Route Justdial to listing review and genuine rival comparisons to fact checking. Test generic versus branded prompts, disconnected engines and repeat answers. Keep citation outcomes separate from deployed edits.|
|M05 Local & Maps|Verify listing identity, service area and claims. Route profile edits to the listing owner. Test mismatched business names and duplicate location coverage. Allow approved site changes separately.|
|M06 Backlinks|Distinguish unknown, pending and measured absence. Route outreach externally. Only owned link changes qualify for implementation. Verify the actual referring page separately.|
|M07 Content Studio and CMS|Require approval of factual claims and choose one publishing destination. Test unsupported delivery guarantees, draft saves and published page evidence. Prevent duplicate GitHub and CMS publication.|
|M08 Dashboard, Clients, Settings and reporting|Check project, period, integration health, snapshot date and counts against underlying IDs. Test disconnected, delayed, empty and populated data. Exported reports must preserve uncertainty and partial results.|

## Release acceptance

Run automated unit, integration and browser tests with isolated data. Include a full journey from finding through partial PR, review, merge, deployment, recrawl, failure, retry and regression. Repeat with a CMS task, an external task and an intentionally excluded route. Check narrow screens, keyboard navigation and long labels. Verify the selected project and filters survive navigation.

For every ticket return reproduction, root cause, changed files, test result, evidence, remaining risk and rollback. Return the complete row inventory with each disposition and next owner. Record untested cases explicitly. Preserve the original ledger and locked reports. Compare deployment revision with tested revision and repeat read-only checks after release. Hold automatic rollout while any P0 fails or lacks evidence. Do not promise every issue a PR. Require every issue to have an accountable next step.
