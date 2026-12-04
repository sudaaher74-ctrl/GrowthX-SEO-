# Fix Engine acceptance record

Broad automated launch is blocked. This record tracks the draft repair against the December 4 audit. The production customer inventory and public page observations belong outside Git.

| Ticket | Implemented in this branch | Remaining acceptance work |
|---|---|---|
| FE01, FE02 | Removed representative-page completion. The audit adapter retrieves complete group membership and the engineer refreshes historical sample lists before dispatch. Run steps and PR descriptions retain the target list. Evidence lookup includes URLs beyond 40. | Persist and resume individual target work and test recovery after interruption. |
| FE03–06 | The server rejects an explicit selection containing unavailable or external findings. The next-eight control selects up to eight. | Common eligibility contract, linked external tasks, mixed-selection receipts, resumable batching, cross-request duplicate prevention. |
| FE07–09 | Auto-Apply renders the full loaded list. Audit Quick-Fix appears only on the Website filter. Saved tasks preserve the original instruction when opened. | Backend pagination, explicit Quick-Fix IDs, server continuation and long-instruction submission. |
| FE10–12 | Removed mandatory growth edits. A no-edit review retains inspected paths, supporting excerpt, proposed disposition, next step and original targets. An unsupported quote yields insufficient evidence. No lifecycle success or live verification event is written from model prose. | Independent rule-specific validation of repository conclusions, cross-module classification and historical reconciliation. |
| FE13–15 | Removed rotating attribution. Attributed edits require a requested finding ID and one of its target URLs. Draft creation leaves finding lifecycle unchanged. Improvement Log labels its events by type. | Prove file ownership, support many-to-many attribution, recover failed ledger writes and reconcile historical states. |
| FE16–18 | The Auto-Apply row requires a matching single target before using one PR change as a live pass. The repository-review card cannot resolve a batch. Batch CMS edits require replacement content and a destination. | Independent per-target verification, manual attestation, approval consistency, gated publishing and impact measurements. |
| FE19–21 | Draft PRs include requested findings and targets. Production read-only inventory returned 92 open database records. GitHub inspection confirmed five historical PRs merged and one open. | Validate deployed customer revisions and page behavior, reconcile records through a reversible preview, and exercise exports and reporting. |

The full local API suite passed 3,006 tests with 18 skipped. Both application type checks passed. The guide fixture exercised 176 rows across five platforms. Its assertions cover structural presence and JavaScript subtypes. Semantic acceptance for every issue family, every connected module and a complete isolated end-to-end execution remains outstanding.

This branch adds no database migration. Existing customer records retain their historical values. For deployment and rollback use the release phases in [the server runbook](move-server.md). Record the running revision and smoke results after activation.

## Follow-up repair under review in PR #193

| Tickets | Root cause and change | Remaining verification |
|---|---|---|
| FE01–02 | A single crawl supplied evidence for the project. The engineer now loads the latest completed populated crawl for each owned site, reads targets in groups of 50 and explicitly lists missing evidence. The 41-, 43- and 101-target fixtures include a missing final observation. | Durable per-target execution and resumption after an interrupted edit. |
| FE03–06 | The plan and GitHub screen classified the same task differently. The findings API and GitHub dispatcher now use the same classifier. When the worker claims a finding run, the claim and detected-to-queued transitions share one database transaction. | Mixed linked tasks, per-ID partial receipts, multiple sequential batches, cross-request duplicate prevention and CMS API eligibility enforcement. |
| FE07–10 | The existing findings hook follows every server cursor. The server now uses a stable ID tie-breaker. Website Audit shows and submits exact issue IDs and revalidates the latest eligible crawl at execution. Saved tasks carry separate IDs and the complete composer text, with an explicit 32,000-character limit. CMS requires one selected item, destination, field and replacement text. | Browser coverage for stale, unsupported, cancelled and multi-platform selections. |
| FE11–16 | An isolated live pass could close an entire group. Verification now compares the run’s original finding/URL pairs and records the current attempt. Fix history distinguishes GitHub merge from live coverage and measured impact. A 1-of-36 fixture leaves 35 pending. | Deployed customer revision, many-to-many edit attribution, rejection of unrelated live matches, persisted progress across interruptions and all reporting surfaces. |
| FE17–21 | The read-only historical ledger includes dated current measurements for 176 rows on 43 paths. The dashboard counts GitHub PRs, CMS publications and recorded live URL/field matches separately. | Manual evidence, controlled CMS apply/rollback, impact windows, historical reconciliation preview and export acceptance. |

The 43-page Chromium capture returned HTTP 200 for every path. It reproduced the recorded condition on 115 rows, found the condition absent on 16 and left 45 for further review. The counts describe observed page signals. Owner intent, indexing, business impact and attribution to a customer deployment require separate evidence. The private per-row observations are outside Git.

PR #192 reached production at `4719ab741ee3263175087cb90ffdadbe98f34f0a` on 4 December 2026. The production alias and API reported the same revision. Both server containers were running with zero restarts at the check, and the worker reported its BullMQ listener. Five protected-route contract checks passed. An HTTP 502 occurred during container startup and the subsequent public health request succeeded. The release reused the verified pre-cutover PostgreSQL backup from the same live revision after the smoke-selector-only commit.

Local follow-up checks passed 3,014 backend tests with 18 skipped, both type checks, the production frontend build and 47 browser smoke tests. The updated next-batch selector skips active and pending-review work in the loaded run history. Durable cross-client deduplication remains open.
