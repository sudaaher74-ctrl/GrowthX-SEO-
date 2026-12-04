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
