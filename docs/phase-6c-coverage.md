# Phase 6C.1: SRS v1.3 coverage review

Checked against `main` at `02d34ff` on 2026-12-22, by reading code and tests (no UI run, no full e2e run). CI on that commit was green: 367 unit tests, 553 integration tests and 22 route inventory tests. Lint, typecheck and unit tests also passed locally. The detailed rows (one per requirement, with evidence and action) are in [docs/coverage/](coverage):

| File | Covers |
| --- | --- |
| [01](coverage/01-auth-audit-config.md) | FR-AUTH, FR-AUD, FR-CFG, settings and profile screens |
| [02](coverage/02-assets-assignments-master.md) | FR-AST, FR-ASG, FR-MDS, assets, employees, imports |
| [03](coverage/03-requests-stock-disposal.md) | FR-REQ, FR-STK, FR-DSP, approvals |
| [04](coverage/04-purchasing-licenses-maintenance.md) | FR-PUR, FR-LIC, FR-MNT, loans |
| [05](coverage/05-notifications-reports-jobs.md) | FR-NTF, FR-RPT, 26 jobs, reports R1 to R36 |
| [06](coverage/06-nfr-data-seed-acceptance.md) | NFR, integrity objects, seed 4.9, T-xx, AC-xx, security, deployment docs |

Statuses: **verified** (code read and a test or obvious declarative evidence), **partial**, **missing**, **unverified** (code exists, no test or not confirmable by reading). A route existing is not proof. Two requirements (FR-CFG-020, FR-CFG-022) are fixed in open PR #12.

## Totals

| Group | Rows | Verified | Partial | Missing | Unverified |
| --- | --- | --- | --- | --- | --- |
| FR-AUTH, AUD, CFG | 116 | 94 (+2 in PR #12) | 13 | 0 | 7 |
| FR-AST, ASG, MDS | 105 | 82 | 16 | 2 | 5 |
| FR-REQ, STK, DSP | 94 | 73 | 14 | 0 | 7 |
| FR-PUR, LIC, MNT | 76 | 62 | 6 | 0 | 8 |
| FR-NTF, RPT | 41 | 23 | 7 | 4 | 7 |
| Jobs (26 plus one extra) | 26 | 19 | 1 | 0 | 6 |
| Reports R1 to R36 | 36 | 3 | 0 | 0 | 33 |
| NFR, integrity, seed, T, AC, security, docs | 441 | 259 | 118 | 25 | 39 |

Reading: no functional area is empty. The functional core is largely there and tested. The gaps are in the importers, leaver clearance, a few promised user flows, operations and deployment material, seed size, and test depth (all 36 reports return 200 but only three have content assertions; the web app has no tests at all).

All 129 `uq_`, `ix_`, `ck_` and `trg_` names the SRS lists exist in the migrations. All 26 scheduled job cron strings match the SRS.

## Release blockers

Confirmed by reading the code unless noted.

1. **Asset and license CSV importers are not wired.** `AssetCsvImporter` is a provider in `assets.module.ts` but is never registered with the import registry (`importers.bootstrap.ts` registers only users, vendors, locations and opening stock), and no license importer exists. The import screen offers both, and they fail with 404. The e2e test calls the class directly, which hides it. (FR-MDS-020, FR-MDS-023, FR-AST-024)
2. **QR labels cannot be scanned by a phone.** They encode a relative `/scan?tag=...` (`labels.service.ts:58`), with no host. The test asserts the relative URL. Needs a public web URL setting. (FR-AST-015, FR-AST-031)
3. **Leaver clearance skips the return rules.** Laptops go back to stock with no wipe record, damaged returns open no ticket, no receipt is issued, and MISSING, WAIVED and ESCALATED_HR lines never open the write-off approval. (FR-ASG-022 to 025, BR-216; `clearance.service.ts:211-241`). A normal RETURN request for a laptop also cannot be fulfilled, because the fulfil body has no wipe field.
4. **No way to change roles on an existing user, or to propose a System Admin grant.** Roles can only be set when a user is created, and `adminChangesApi.propose` has no caller. This also makes the two-person flow unreachable from the UI. (FR-AUTH-018, FR-AUTH-023, SCR-65, SCR-82)
5. **Approver banner is not built** (`ntf.showBanner`, FR-NTF-022, AC-73, T-72), and the `LOSS_REVIEW_HR` and `IMPORT_FINISHED` notifications are defined but never sent.
6. **Email does not deliver.** `AuthMailer.delivers` is hard-coded to false, so forgot-password and admin resets cannot work in production, and there are no notification emails, so emailed report schedules (FR-RPT-010) are missing too. (FR-NTF-016)
7. **Seed is smaller than SRS 4.9.** 60 assets in small and 400 in full, against 120 and 1,200. There are no import batches, and the RETIRED, DISPOSED, IN_REPAIR, LOST and ORDERED mix is absent. The 2,000-asset performance run and the "full seed" UAT cannot be done as specified.
8. **Operations and deployment material is missing:** no backup script or cron, no restore record, no admin runbook, deployment guide, reverse proxy config, ERD, role guides or UAT script. `docker-compose.yml` has no restart policy, healthchecks, migrate step or retention URL for the API. SRS 9.6.1 items 4, 8 and 11 cannot be ticked.
9. **Several scheduled jobs have no job-level test:** `audit-verify`, `audit-purge`, `anonymise-leavers`, and only a smoke run for the cleanup and retention jobs.

## Should fix

Functional:
- Approvals menu entry needs `requests.approve`, so a fallback approver, escalation target or delegate without it has no way in (FR-REQ-047, `menu.ts:20`).
- Fulfilment differs from the SRS: no reserve step, no completer recorded, APPROVED stays until the first fulfil call (FR-REQ-027 to 029).
- Manual stock receive needs `stock.issue` instead of `purchases.receive`, and the vendor is stored only in a note (FR-STK-006). Ad-hoc `POST /stock/issue` accepts any `requestId` without checking it is an approved consumable request.
- Borrower acknowledgement of a loan with the two-day reminder is not built (BR-044). BR-225 sends a notification only, the loaner is issued by hand.
- Kit selection uses only an explicit kit or the department default, and ignores role links and the `kit.default` setting (FR-CFG-021).
- Spend report uses invoice date, the SRS says purchase date (FR-PUR-015). Usage-based licenses reuse `costPerSeat` with no per-month history (FR-LIC-020).
- Missing: asset-versus-consumable suggestion (FR-AST-005), HR review after two losses (FR-ASG-026). Partial: location transfer requests, reservation start time, per-line cancel with a note.
- Notification preferences have no API or screen (FR-NTF-017). `APPROVAL_NEEDED` is never auto-resolved (FR-NTF-019). One bad record aborts several jobs, and `approval-reminders` failures are forced to SUCCESS (`dispatcher.ts:154`).
- Report viewer rules disagree between FR-RPT-007 and the SRS table (IT and Admin cannot open R23, R24, R36). **Needs an owner decision.**
- Single-session revocation and login rate limits live in process memory, so they reset on restart and do not work across two API instances (FR-AUTH-004, FR-AUTH-012).
- Anonymisation keeps the employee code (FR-AUTH-019). Reading asset cost is never audited (FR-AUD-018). Custom fields are missing from the asset CSV export (FR-CFG-009).
- `If-Match` is missing on purchase requests and orders. A completed disposal is protected only by the absence of an edit endpoint, with no DB trigger (FR-DSP-012).
- Structured logging (redaction, rotation, slow-query log) is absent, and no generated OpenAPI types or CI diff exist.

Test gaps:
- 33 of 36 reports and the retention jobs have no content assertions.
- The T-07 permission matrix covers about 12 routes, there is no IDOR matrix (T-50), no Super Admin 403 check (T-79), no audit-failure rollback test (T-32).
- Untested requirements are listed per area (for example FR-REQ-018, 033, 036, FR-STK-012, FR-DSP-003, 009, FR-MNT-012, 020, FR-PUR-001, 004, 016, 018).
- Only 16 of the 82 T-xx ids are tagged in tests, and the web app has no tests, so usability, accessibility, 360 px and browser NFRs are all unverified.

## Minor

Success toasts last 5 s (SRS 6 s), the web CSP allows inline scripts, `no-explicit-any` is only a warning, 32 files exceed 400 lines, the common-password list is small, a locked account answers 423 for a known email and 401 for an unknown one, `/my/requests` and `/my/waiting` are served at `/my-requests` and `/waiting`, `/settings/users/[id]` (SCR-100) has no route, the profile lacks department, manager, desk and contract end, and the web hard-codes PKR and Asia/Karachi instead of reading Settings.

## Corrections to earlier notes

- The Phase 4 leftover "licenses CSV importer" is still open (see blocker 1). It is worse than a leftover, because the screen offers it.
- Codex's handoff said the audit routes match the SRS. They are `/audit/logs` and `/audit/logs/export` instead of `/audit` and `/audit/export`. Not changed.

## Suggested order of work

1. **Wire importers and QR URL** (blockers 1 and 2): small and visible.
2. **Leaver clearance and return rules** (blocker 3), and the RETURN wipe field.
3. **User role changes and the two-person admin flow in the UI** (blocker 4).
4. **Notifications:** banner, missing events, preferences, SMTP delivery and the mailer (blockers 5 and 6).
5. **Seed to SRS size** with import batches and the status mix (blocker 7), then profile the slow navigation on that data.
6. **Ops pack:** backup script, restore drill, runbook, compose hardening, ERD, role guides, UAT script (blocker 8).
7. **Test depth:** job tests, report content assertions, IDOR and permission matrices, then the should-fix items above.

Decisions needed from the owner: the report viewer rules (conflict inside the SRS), whether SMTP is in scope for the demo, and whether the public URL for QR labels is a Setting or an environment variable.
