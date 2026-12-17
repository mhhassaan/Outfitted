# Outfitted IMS SRS v1.2: final gap audit (findings only, SRS not changed)

Three independent audits: completeness (C), consistency (K), risk/security/buildability (R). Each finding was verified against the SRS text. Nothing here has been applied yet.

---

# Completeness audit of the Outfitted IMS SRS

Scope: gaps and half-covered areas, each checked by grep across t1 to t6. Ranked High, Medium, Low. Format per finding: ID | severity | where | what is missing | suggested fix.

## High

C-01 | High | FR-AUTH-008, POST /users/{id}/reset-password (t4), SCR-65, 5.6 SMTP | With `MAIL_DRIVER=log` (the demo and any deployment without SMTP, A-15) nobody can receive a reset link or a first password. The admin reset "issues reset link" but no requirement says how the admin sees or hands it over. FR-AUTH-008 is only Should. | Add FR-AUTH-026: when mail driver is `log`, admin reset and user create show a one-time temporary password or reset link once on screen, with `mustChangePassword` true.

C-02 | High | Absent in t2 (only t3 User.mustChangePassword and the seed note) | No FR defines first login: forced password change screen, blocking all other routes until changed, how an initial password is set on `POST /users` (`password?` is optional with no default rule). | Add FR-AUTH-027 "first login": while `mustChangePassword` is true the API allows only change-password and logout; create without password generates a random temporary one (see C-01).

C-03 | High | FR-AST-024, `/assets/import`, A-02, t6 row 9 | CSV import is Won't-for-demo and covers assets only, yet there is no inventory list and 100 to 200 users, vendors, locations, licenses and stock levels must be loaded for real use. Hand entry blocks go-live and a "deployed" demo looks empty. | Promote FR-AST-024 to Should and add FR-MDS-020 CSV import with dry run for users (with manager by employee code), vendors, locations, licenses and opening stock balances (RECEIVE movements with reference "opening balance").

C-04 | High | FR-ASG-003, FR-ASG-001, RequestKind TRANSFER (FR-REQ-003) | No requirement transfers an asset directly from person A to person B or between desks and floors. Assign accepts only IN_STOCK, and TRANSFER is listed as a request kind with no behaviour defined anywhere. Users will try "give my monitor to Ali". | Add FR-ASG-042 `POST /assets/{id}/transfer {toUserId or toLocationId, reason}` that closes the old Assignment and opens the new one in one transaction, with new acknowledgement, and define the TRANSFER request kind to call it.

C-05 | High | AST (3.4), PATCH /assets/{id}, AssetHistory | No explicit "move asset to another floor or room" action for unassigned assets. `locationId` is only an edit field; there is no reason capture, no bulk move and no scan-to-move. Floor-to-floor moves are a daily operation. | Add FR-AST-027 `POST /assets/{id}/move {locationId, reason}` writing AssetHistory, also callable from the scan page (SCR-19) and for a selection of assets.

C-06 | High | BR-171, FR-ASG-001..025, FR-STK-003 | No undo path for a wrong assignment, wrong receipt or wrong stock issue. BR-171 says "compensate" but no requirement names the action. Today a mistaken assignment needs return plus reassign and leaves a false acknowledgement task and a "returned" record the person never held. | Add FR-ASG-043 "void assignment" (permission `assets.assign`, only before acknowledgement or within a Setting window, reason required, status VOIDED not deleted) and FR-STK-027 "reverse movement" that writes an opposite ADJUST linked to the original.

C-07 | High | LEAVER flow (FR-ASG-031..036, BR-055..064) and FR-AUTH-014 | A leaving manager or department head is not handled as data. BR-013/014 move pending approval steps, but direct reports keep `managerId` pointing to an INACTIVE user, `Department.headId` stays on a leaver, TEAM scope and LINE_MANAGER resolution then fail, and tickets assigned to a leaving IT user, open reservations and requests raised by the leaver are not addressed. | Add FR-ASG-044: on LEAVER event the HR form must reassign each direct report, department head and ticket assignee, cancel the leaver's open requests and reservations, and block INACTIVE while any remains.

C-08 | High | Purchasing PUR (3.10, all Could), SCR-48..50 Stubbed, FR-STK-012, FR-PUR-016 | The low-stock alert, unmet request lines and licence shortfall all say "Create purchase request", but purchasing is Stubbed. A demo audience clicking it reaches a dead end, and without a goods receipt screen the only receive path for assets is manual create. | Make a minimal PR to PO to receipt path Built (FR-PUR-001, 006, 009, 010) or hide the action and show "Designed" text on the button in the demo build (UI-021).

C-09 | High | Absent (PUR, FR-PUR-009 to 013) | A PARTIALLY_RECEIVED PO that the vendor will never complete cannot be closed, and a wrong receipt cannot be reversed. `quantityRejected` exists in the API and data model but no FR explains return to vendor, rejected goods, or short close. | Add FR-PUR-020 "close PO short" (reason, approval if value above limit), FR-PUR-021 "reverse goods receipt before any assignment", and FR-PUR-022 rejected quantity creates a vendor return record with a debit note reference.

## Medium

C-10 | Medium | Absent (user fields, t3 User) | No employment type. Interns, contractors and consultants cannot be told apart, have no contract end date, and nothing stops permanent kits or approvals from applying to them. | Add `User.employmentType` (EMPLOYEE, INTERN, CONTRACTOR, CONSULTANT) and `contractEndsAt`; alert HR 14 days before and start the LEAVER flow on that date.

C-11 | Medium | FR-AUTH-004, t3 User.lockedUntil, t4 error 423 | No unlock endpoint or screen. The text says "A System Admin can clear it" but no route `POST /users/{id}/unlock` exists and SCR-65 lists only create, deactivate, reset, roles. | Add `POST /users/{id}/unlock` with permission `users.manage` and an audit row `user.unlock`.

C-12 | Medium | FR-LIC-019, R16 (t2 line 729) | Report R16 shows "last used" for each seat but no field stores usage or last-active date. There is also no reclaim workflow: seats of inactive or moved people are freed only on leaver or mover events. | Add `LicenseSeat.lastUsedAt` (manual or CSV update) and FR-LIC-023 "reclaim candidates" list of seats unused for N days (Setting `license.reclaimDays`, 60) with a one-click revoke task.

C-13 | Medium | A-05 (t1), FR-MNT-005 | AMC and vendor service contracts are explicitly out of scope, but IT hardware and ACs in a software house usually have them. No contract entity, no expiry alert, and warranty alert (FR-NTF-006) covers only `Asset.warrantyEnd`. | Add `ServiceContract` (vendor, covered assets, start, end, cost) and extend the warranty job to alert on contract end; or record in Decisions as deferred with the field `Asset.serviceContractRef` for now.

C-14 | Medium | FR-PUR-014, BR-125, t3 Asset.taxAmount | Pakistan tax is only half covered: sales tax rate per line is Could, totals and the approval bands do not say whether they include tax, and withholding tax on vendor payment and vendor NTN checks are absent. | Add FR-PUR-023: PR and PO totals show net, sales tax and gross, approval bands use gross, `GoodsReceipt.withholdingTaxAmount` optional field; list ex-tax versus inc-tax in Decisions.

C-15 | Medium | Absent (PUR) | No quotation or vendor comparison. A PurchaseRequest has one vendor and an estimated price; the common office rule of "three quotes above a limit" cannot be evidenced. | Add FR-PUR-024: attach up to 3 quotes as Attachments with `quoteRef` and `selectedQuote` on PurchaseRequest, required above Setting `purchase.quotesRequiredAbove`.

C-16 | Medium | FR-STK-001 to 027 | Stock corrections: `AdjustmentReason` lacks RECEIPT_ERROR, ISSUE_ERROR and LOSS_THEFT, so a mistaken receipt must be disguised as COUNT_CORRECTION. No unit conversion (box versus pcs) between purchase and issue. | Add reasons RECEIPT_ERROR, ISSUE_ERROR, THEFT to AdjustmentReason and `ItemModel.packSize` for receive-in-boxes, issue-in-pieces.

C-17 | Medium | Section 5.6 Notifications, FR-NTF-016, UI-002 | With email off, the only alert channel is the bell. No requirement for a dashboard "needs my action" block to be the primary route, no daily in-app digest, and no rule for approvers who never log in (escalation goes to the next in-app user). | Add FR-NTF-018: dashboard widget "Waiting for me" for approvals, clearances and acknowledgements on every role dashboard, and a Setting `ntf.showBanner` for overdue approvals; state in section 1 that email is off by default.

C-18 | Medium | FR-AST-017, SCR-19 (Stubbed camera) | The phone camera scan is Could and Stubbed, so QR labels printed in the demo cannot be scanned from inside the app. Phone OS cameras do open the URL (t4 line 765) but only after login on the phone, and a bare redirect is not specified. | Make the `/scan?tag=` route redirect to login and back (`returnTo`) as an FR, and state that the OS camera path is the supported demo path.

C-19 | Medium | FR-AST-015, SCR-18 | Labels have no reprint tracking, damaged label replacement, or a label for non-asset items such as StockLocations and shelves. Tag is permanent, so a reprint is common. | Add `Asset.labelPrintedAt` and `labelPrintCount`, with a "needs label" filter on SCR-15.

C-20 | Medium | FR-AST-012, SCR-15 | No bulk operations on the asset list other than label print and CSV: bulk status change, bulk move, bulk assign to a department location, bulk archive of a closed department's users. Archiving a department with active users is refused (FR-MDS alt flow 2) with no tool to move them. | Add FR-AST-028 bulk move and bulk status for selected assets (max 200), and FR-AUTH-028 bulk department change for users.

C-21 | Medium | FR-LIC-002, t3 SoftwareLicense.exchangeRateToPkr | The USD rate is stored per licence at entry and never refreshed. Renewal cost in PKR drifts, and there is no single company rate or yearly update at renewal. | Add Setting `fx.usdToPkr` as default, copied at renewal (FR-LIC-015), with the used rate and date shown on the renewal record.

C-22 | Medium | FR-AST-001, FR-MNT-007, EmployeeEvent | Wipe on return is a checkbox (FR-ASG-023) with no record of method or who wiped, and DataWipeMethod exists only on Disposal. A returned laptop re-assigned without a wipe record is a data risk. | Reuse `DataWipeMethod` on the return line and require it for laptops, phones and drives before IN_STOCK.

C-23 | Medium | NFR-RET, NFR-BAK, 9.x | The `backup-check` job alerts when a dump is over 26 hours old, but no screen shows last backup age, disk space or job health, and nothing checks the attachment volume. | Add FR-CFG-024 admin status page: last backup timestamp (from the backup-check job), disk free for uploads, job last-run times.

C-24 | Medium | FR-AUTH-010, NFR-SEC-27 | Session security: no "my active sessions" list or "sign out everywhere" button for users, and no force sign-out of a user by an admin (deactivate revokes tokens, a suspected compromise does not). | Add FR-AUTH-029 `GET /auth/sessions` and `DELETE /auth/sessions/{id}`; admin can revoke all sessions of a user (`users.manage`).

## Low

C-25 | Low | FR-MDS-018, NFR-SEC | Attachment content checks cover type and size but there is no virus scan hook, no per-record attachment limit, and no retention rule for attachments of disposed assets. | Add NFR-SEC-28 optional ClamAV hook behind `ATTACH_SCAN=on` and an attachment count limit per owner (20).

C-26 | Low | NFR-LOC-08 | Urdu names are accepted but there is no requirement for sort and search collation, PDF label font support for Urdu names, or a font for CSV. A person's name printed in Urdu on a label would show boxes. | Add NFR-LOC-09: label PDFs embed a Unicode font that includes Urdu; state "no Urdu UI" in section 1 scope.

C-27 | Low | t1 scope, UI-015 | Offline use is not mentioned (no hit for "offline"). A physical audit in a basement or stairwell with weak signal loses scans. | State in Decisions that audit scans need a connection and add FR-AST-029 (Could) to queue AssetAuditScan locally and sync.

C-28 | Low | Section 5.1, NFR-ACC | No supported browser matrix (only zoom and WCAG). The demo may run on an old laptop or phone browser, and the camera API needs a modern one. | Add NFR-USA-xx: latest two versions of Chrome, Edge, Firefox, Safari on iOS 15+ and Chrome on Android 10+.

C-29 | Low | Fiscal year and time zone (BR-125, UI-016) | Reports take a "financial year" filter but there is no definition of which date (purchase, in-service, receipt) attributes spend and depreciation to a year, and no year-end freeze or opening-balance report. | Add BR-xxx: spend uses purchase date, depreciation uses in-service date, and a "year-end snapshot" report R-FY stored read-only.

C-30 | Low | t3 Vendor, FR-MDS-004 | Vendors have no price history, rating, payment terms or document store (certificate, contract, NTN proof). Price change at the PO stage is handled only against the estimate (FR-PUR-008). | Add `Vendor.paymentTerms` and `lastUnitPrice` on ItemModel updated at receipt, and attachments allowed on Vendor.

C-31 | Low | FR-ASG-010..019 | Loans: no handling of a loaned asset that goes to repair or a borrower who leaves while holding a Loan beyond FR-ASG-031 listing. No loan for non-laptops (projector, camera, dongles) beyond category flag, and no "reserve for a future date" calendar. | State that `isLoanPoolEligible` is settable for any category and add `LoanReservation.startAt` display in a simple per-model calendar.

C-32 | Low | FR-DSP (3.11), disposal of consumables | Disposal covers assets only. Expired or written-off consumable stock uses an ADJUST with approval but has no certificate or proof attachment path, and licence termination is not a disposal. | Allow Attachment on StockAdjustment and require one for EXPIRED and DAMAGED above the adjustment limit.

C-33 | Low | Section 6 NFR, A-15 | Hosting and domain are undecided, but there is no requirement for a seeded demo-mode banner in a deployed build, a "reset demo data" admin action, or a notice that data is synthetic. A deployed demo with `Demo#2026!` is a security exposure if left on. | Add FR-CFG-025 `DEMO_MODE` flag: banner on every page, login hint shown only when on, and the build refuses to start with the shared password when `NODE_ENV=production`.

C-34 | Low | Reports R1 to R26, FR-RPT | Reports people usually ask for that are not listed: asset ageing (past useful life), assets without holder or location for 90 days, warranty-expired-and-still-in-use, spend by department (chargeback), and an employee "holdings sheet" PDF for HR at exit. | Add R27 asset ageing, R28 idle assets, R29 department spend, R30 printable holdings sheet (PDF) for a user.

C-35 | Low | FR-AUTH-016, 5.5 | Employee directory shows data per permission but there is no profile photo or phone-visible rule, no "find my manager" view, and no export of org chart for HR to check manager cycles before import. | Add a read-only org tree view `/employees/tree` for HR (Could).

---

# Consistency and traceability audit of the Outfitted IMS SRS (t1 to t6)

Scope: read-only audit of /home/user/srs/t1.md to t6.md against conventions.md. 38 findings kept, ranked High, Medium, Low. Every finding was checked against the text. Nothing was edited.

Counts verified and found consistent (no finding needed): 53 permission codes in 5.5 (53 unique rows; every code used in FRs, endpoints and screens exists, no stray code); SUPER_ADMIN 24 codes (list in 5.5 rule 11 equals the SU cells); SYSTEM_ADMIN 50 = 53 minus 3 protected; 8 roles everywhere (no leftover "seven" except the history notes); 47 AC (AC-01 to AC-47, no gaps); 43 T (T-01 to T-43); 191 BR (BR-001 to BR-191, no gaps, no duplicates); 357 FR IDs (no duplicates); 150 NFR; 82 SCR (SCR-01 to SCR-82, plus sub-tabs SCR-16a to 16g); 220 endpoints (no duplicate method and path; every METHOD /path quoted in FRs, tests and examples exists); 36 notification types in 5.3; 18 jobs in 5.4; 91 decision log rows; every FR, BR, AC, T, NFR and SCR ID or range quoted anywhere exists; proposal IDs [FR-01] to [FR-32] each used; no TODO, TBD or em dashes; error codes used in endpoint tables all exist in the error table.

## High

### K-01 Purchase band boundary at PKR 500,000 contradicts itself and the seed
- Locations: t5 BR-019; t6 10.1 decision 16; t3 4.9.10 default approval rules (rows "Purchase 100,000 to 500,000" and "Purchase over 500,000"); conventions.md key defaults.
- Contradiction: BR-019 says exactly 100,000 or exactly 500,000 uses the middle band. Decision 16 says "lower bound inclusive, upper exclusive", which puts 500,000 in the top band. The seed rules use `100,000 <= amount < 500,000` and `amount >= 500,000` (top band, CEO step), and conventions says "> 500,000 + CEO".
- Fix: define the middle band as `100,000 <= amount <= 500,000` and the top band as `amount > 500,000` in BR-019, decision 16 and the two seed rule rows (and add a boundary case at 500,000.00 to T-04).

### K-02 Write-off approval chain has four different definitions
- Locations: t5 BR-021 and BR-129 (Finance head approves every write-off); t5 BR-076 (line manager approves, Finance head only above book value PKR 100,000, Setting `loss.financeApprovalBookValue`); t3 4.9.10 rule "Write-off of lost asset" (1 LINE_MANAGER, 2 FINANCE_HEAD for any value); t3 4.5.1 IN_STOCK to LOST row ("Write-off approval created" at the loss report) versus 4.5.8 (Disposal PROPOSED creates the Finance head approval row, subject DISPOSAL or WRITE_OFF); t2 FR-CFG-019, FR-DSP-004, FR-ASG-019, FR-ASG-025.
- Contradiction: a developer cannot tell who approves a write-off, at what value, or whether one approval (at loss report) or two (loss report and Disposal of method WRITE_OFF) exist.
- Fix: state one chain, line manager then Finance head for every write-off (drop the PKR 100,000 split and the Setting, or keep the Setting and change the seed and BR-021, BR-129, FR-CFG-019, FR-DSP-004 to match), and state that the write-off approval is the Disposal approval, not a second one.

### K-03 Rejection reason: 5 characters or 10 characters
- Locations: t5 BR-016, t2 FR-REQ-014 and its field table ("rejection reason 5 to 1,000"), t3 Setting `approval.rejectMinChars` (5), t6 decision 13 and 10.4.1, t4 `POST /approvals/{id}/reject`; versus t5 BR-162 and BR-163, t2 FR-AUD-013 and 3.14.1 (`approval.reject` Reason required Y, 10 to 1,000), t6 AC-34 and T-28.
- Contradiction: both lists name rejections as needing a reason, with minimums of 5 and 10. T-28 says a 9-character reason is refused on every action marked Y, which fails a valid 5 to 9 character rejection.
- Fix: one minimum. Remove `approval.rejectMinChars`, BR-016's "5", decision 13 and the 5 to 1,000 row, so rejections use `audit.reasonMinLength` (10), or else remove rejections from BR-162, AC-34, T-28 and mark `approval.reject` N in 3.14.1.

### K-04 Loan at +14 days: is the asset LOST or only flagged?
- Locations: t5 BR-040, t4 5.4 job `loan-ladder`, t2 FR-ASG-017 (Loan LOST, asset flagged `lossReviewPending`, asset LOST only after IT confirms); versus t3 4.5.1 row "ON_LOAN, Overdue 14 days, LOST, Daily job" and t3 4.5.4 row "OVERDUE +14 days, LOST: Asset LOST pending review". AC-23 says "flagged Lost, pending review".
- Contradiction: the state machines move the asset to LOST in the job, the rules and job say the asset stays ON_LOAN until a person confirms.
- Fix: edit 4.5.1 and 4.5.4 so the job sets Loan LOST and `Asset.lossReviewPending` only, and add an ON_LOAN to LOST row guarded by `loans.manage` through `POST /loans/{id}/resolve-lost`.

### K-05 Cancelling a request that is IN_FULFILMENT
- Locations: t5 BR-015 ("a request already IN_FULFILMENT can be cancelled only by IT or Admin with a reason"); t2 FR-REQ-005 ("CANCELLED allowed from any non-final status"); versus t3 4.5.2 (cancel only from DRAFT, SUBMITTED, PENDING_APPROVAL, APPROVED; no IN_FULFILMENT to CANCELLED row, not in the diagram) and FR-REQ-006 (requester until final decision).
- Contradiction: the transition map would return INVALID_TRANSITION for something two rules allow.
- Fix: add IN_FULFILMENT to CANCELLED to 4.5.2 and its diagram (guard `requests.fulfil`, reason required, issued items returned or released), and make FR-REQ-005 list the exact allowed sources.

### K-06 ESCALATED approval is terminal in one place and live in three others
- Locations: t3 4.5.3 last row (APPROVED, REJECTED, SKIPPED, SKIPPED_BY_OVERRIDE, ESCALATED, CANCELLED are terminal); versus t5 BR-012 ("the original approver can still decide until the next approver does"), t3 4.5.3 override row (from PENDING, ESCALATED), t4 5.4 `approval-reminders`.
- Contradiction: ESCALATED cannot be both final and decidable or overridable.
- Fix: remove ESCALATED from the terminal row and add rows ESCALATED to APPROVED, REJECTED, CANCELLED (original approver decides, or next-level decision supersedes), keeping the override row.

### K-07 SYSTEM_ADMIN permissions: catalogue column, rule 9, seed, navigation map and fallback role disagree
- Locations: t4 5.5 table (SA appears in 30 rows; absent from `assets.assign`, `loans.manage`, `requests.fulfil`, `stock.approve`, `purchases.approve`, `disposals.approve`, `licenses.assign` and 16 more) versus 5.5 rule 9, t3 4.9.10 and t6 T-43 (SA holds all 50 non-protected codes); t4 5.1.3 nav map (SA: Approvals No, Loan pool No, Request queue No); t5 BR-013 and t3 seed (`approver.fallback` is the System Admin demo user, who must decide purchase and disposal steps).
- Contradiction: read as a table, SA cannot open the inbox or decide a PURCHASE or DISPOSAL step it receives as fallback; read as rule 9, SA holds everything and also approves its own proposals' chains, against the separation intent of BR-189.
- Fix: make the SA cells in the 5.5 table the seed (list the exact 50 or the intended set), update rule 9, 4.9.10, T-43 and the nav map to that set, and give SA explicitly requests.approve plus the approve code of each subject it can receive as fallback, or change the fallback to a role that holds them.

### K-08 IN_REPAIR to RETIRED guard can never be true
- Locations: t3 4.5.1 (IN_REPAIR to RETIRED needs "Ticket RESOLVED with `recommendRetire` true"; "Repair complete, held by a user" to ASSIGNED); t3 4.5.5 (RESOLVED: "Asset status restored"; Cancel: "Asset status restored"); t2 3.9 workflow 4 ("IT cancels the repair... the asset stays IN_REPAIR, flagged `disposalPending`"); t5 BR-128 and BR-138 (open ticket blocks disposal unless RESOLVED with `recommendRetire`).
- Contradiction: at RESOLVED the asset is already back in IN_STOCK or ASSIGNED, so an IN_REPAIR asset with a RESOLVED ticket does not exist, an ASSIGNED asset has no path to RETIRED, and workflow 4 keeps IN_REPAIR after a cancel that 4.5.5 says restores status.
- Fix: in 4.5.5 keep the asset IN_REPAIR at RESOLVED when `recommendRetire` is true (restore status only otherwise), change workflow 4 to resolve the ticket instead of cancelling it, and add ASSIGNED to RETIRED only if holders may keep a disposal-pending asset (otherwise force return first).

### K-09 Cost and book value are not actually gated by `assets.cost.read`
- Locations: t2 FR-AST-011 and FR-RPT-007 (hide cost from users lacking `assets.cost.read` or `reports.finance`); t4 5.5 (`assets.cost.read`: IT, AS, F, SA, SU only); t4 SCR-16a (permission `assets.read`, shows cost and live book value) and SCR-16g (`reports.finance or assets.read ALL`); `assets.cost.read` appears in no screen and no endpoint row.
- Contradiction: HR, which has `assets.read` ALL and no cost code, would see cost, salvage and book value on SCR-16a and SCR-16g. Employees (OWN) see cost of their own items.
- Fix: set SCR-16a cost fields, SCR-16g and the `GET /assets/{id}` cost fields to `assets.cost.read` (or `reports.finance`), and list that code in the endpoint column of every asset and dashboard route that returns cost.

## Medium

### K-10 Test count: "15 to 25 focused tests" versus 43
- Locations: t5 NFR-MNT-07; t6 8.2.1 principle 3 ("The demo ships 15 to 25 focused tests"); versus t6 8.2.3 (T-01 to T-43, "the tests the demo ships").
- Contradiction: 43 tests listed against a 15 to 25 requirement that CI or review could enforce.
- Fix: change both statements to "about 40 focused tests (T-01 to T-43), of which T-01 to T-10 come from the proposal".

### K-11 FR priority contradicts the module cut line
- Locations: t1 1.2.4 and t6 9.1.2 (STK, MNT, AUD are Should); t1 1.5.2 (Must means "the demo fails without it"); t2 priority counts: STK 20 Must of 26, MNT 13 Must of 20, AUD 31 Must of 36.
- Contradiction: the cut line cuts these modules first, while most of their FRs say the demo fails without them.
- Fix: set each FR priority to its module class (or state in 3.x intro that FR priority is product priority, not demo priority, and add a demo class column).

### K-12 Plan and cut line miss work that FRs, tests and the demo script assume
- Locations: t6 9.1.1 and 9.1.2 versus t2 FR-REQ-035 to 044 (Must), t6 AC-43 to AC-47, T-37 to T-43, UAT steps 19 to 21; t6 9.1.1 Day 5 ("Should items: ... dashboard") versus 9.1.2 and t1 1.2.4 (dashboard is Must); 9.1.1 Day 3 "pool loans" and demo step 2 versus the Must list (only "assign and return"); kits are Should but the Must joiner story needs the kit; 1.2.3 and 9.1.2 put finance reports in Won't while AC-24, FR-RPT-005 (Must), T-06 and UAT step 16 open Finance depreciation and license spend reports.
- Fix: add Super Admin override and decision, pool loans and joiner kits to the Must row, move the dashboard to Day 4 or 5 Must work, and mark R6 and R15 (as used by AC-24 and step 7) as Built.

### K-13 "Admin manager" approver has no data model
- Locations: t3 4.9.10 rule row ("ROLE ADMIN_STORE manager (a user flagged as Admin manager)"); t3 4.9.11 (admin.head "also the Admin manager"); t5 BR-021, BR-086; t6 AC-16, UAT step 11; versus t6 decision 33 and open item 10 (any ADMIN_STORE holder other than the requester can approve); no flag field exists in User or ApprovalRuleStep.
- Contradiction: tests and AC say the Admin manager approves, the model lets any store keeper approve another store keeper.
- Fix: delete "a user flagged as Admin manager" from 4.9.10 and reword BR-021, BR-086 and AC-16 to "an ADMIN_STORE holder other than the requester" (default, narrowed by a custom role).

### K-14 Loan reservation status after a hold is created
- Locations: t3 4.5.4 first row ("Reserve a free pool asset" to Loan RESERVED, "LoanReservation FULFILLED"); t3 ReservationStatus ("FULFILLED (loan started)"); t2 FR-ASG-014 ("set the reservation to OFFERED and create a Loan in status RESERVED"); t5 BR-032.
- Contradiction: the reservation is OFFERED while the held Loan is RESERVED, and FULFILLED only after collection, but 4.5.4 sets FULFILLED at hold time.
- Fix: in 4.5.4 set the reservation to OFFERED on hold and FULFILLED on the RESERVED to ACTIVE collect row.

### K-15 Leaver clearance cannot complete before the last working day
- Locations: t3 4.5.10 (LEAVER becomes IN_PROGRESS only when the effective date arrives; COMPLETED only from IN_PROGRESS); t3 4.9.12 (leaver has last working day in 5 days, status NOTICE, event still open); t6 AC-07, T-10, UAT step 15 (IT clears the leaver after returns and both sign-offs); t5 BR-060, BR-064.
- Contradiction: UAT step 15 and T-10 clear a leaver whose event is still PLANNED, which the map forbids.
- Fix: allow LEAVER COMPLETED from PLANNED or IN_PROGRESS once clearance is done, with the user set INACTIVE by the `employee-events` job on the day after the last working day.

### K-16 Entity count 55 versus 56
- Locations: t3 4.1 ("It holds 55 entities"); t6 10.3 and 10.4.1 ("49 to 55"); versus t3 4.3 (56 entity headings) and 4.1.1 (56 names in the groups).
- Fix: change 55 to 56 in 4.1, 10.3 and 10.4.1.

### K-17 Seed volumes: small product-team count and purchase count
- Locations: t3 4.9.2 (small product-team users 9+3+3+4 = 19) versus 4.9.7 ("20 in small", Claude Code and VPS seats 20); t3 4.9.1 (small purchase requests 3) versus 4.9.12 (approved, pending software, rejected, plus the PKR 650,000 override purchase = 4).
- Fix: make small Engineering 10 (total stays 30 by reducing Sales to 2) or change 4.9.7 to 19 seats; set small purchase requests to 4.

### K-18 Seed licenses and seed modes disagree between 4.9 and 8.2.4 and 9.x
- Locations: t6 8.2.4 (small seed "20 sample licenses") versus t3 4.9.1 (10 software subscriptions); t3 4.9 intro ("SEED_MODE=small|full (default small)") versus t6 8.2.4 and 9.3 (third mode `none`, "must be `none` or unset in production", where unset is small); t3 4.9 safety (production seed creates one System Admin and one Super Admin with random printed passwords) versus t6 9.6 (created by a one-time command, `none` loads kits too).
- Fix: use 10 in 8.2.4, add `none` to 4.9 with exactly the content listed in 8.2.4, make production require `SEED_MODE=none` (unset fails startup), and describe the first admin creation once.

### K-19 Traceability matrix leaves 13 FRs and 5 BRs unmapped
- Locations: t6 8.3. Unmapped FRs: FR-AST-022, FR-AST-023, FR-AST-024, FR-LIC-012, FR-LIC-014 to FR-LIC-017, FR-LIC-020, FR-LIC-022, FR-DSP-014 to FR-DSP-016 (the last three are named by T-35 and AC-42). Unmapped BRs: BR-105 to BR-108, BR-160.
- Fix: extend the ranges in the "No record of who holds what", "Asset value is unknown" and cross-cutting rows (for example FR-LIC-001 to FR-LIC-022, FR-DSP-001 to FR-DSP-016, FR-AST-001 to FR-AST-026, BR-096 to BR-108, BR-160 under "No record of what the company owns").

### K-20 Bare "FR-NN" proposal IDs still used in section 4 and the seed
- Locations: t3 (24 uses, for example 4.3 Category "(FR-30)", 4.5 "(FR-22)", "(FR-20)", "(FR-21)", seed "FR-25", "FR-18 and FR-19", "matching FR-07") and t1 one use; t6 8.1 says the proposal IDs were renamed AC-NN so they cannot be confused with FR-<MOD>-NNN.
- Contradiction: FR-22 in 4.5 reads as an FR ID but means AC-22.
- Fix: replace every bare FR-NN in t1 and t3 by the AC-NN or the FR-<MOD>-NNN it means.

### K-21 Reason column versus rules for cancel, extend and seat revoke
- Locations: t2 3.14.1 (`request.cancel` Reason Y, `loan.extend` Y, `license.seat.revoke` Y) versus t5 BR-015 and t3 4.5.2 (requester cancels with no reason; only IT or Admin cancel needs one), BR-031, and the leaver flow where IT revokes every seat (BR-101).
- Contradiction: BR-162 makes a 10-character reason mandatory, so a requester cancelling a draft or IT ticking each leaver seat would be refused.
- Fix: set `request.cancel` to Y only when `requests.fulfil` cancels, and `license.seat.revoke` and `loan.extend` to N (or add the reason to the matching FRs and screens).

### K-22 Jobs console permission
- Locations: t4 SCR-73 (`settings.manage`) and SCR-78 "Run now (jobs.run)" versus t4 endpoints `GET /jobs`, `GET /jobs/runs`, `POST /jobs/{name}/run` (`jobs.run`) and 5.5 (`jobs.run` held by SA only).
- Contradiction: a role with `settings.manage` but not `jobs.run` sees SCR-73 and gets 403 on every call.
- Fix: set SCR-73 permission to `jobs.run` and list `jobs.run` in the nav map Settings row.

### K-23 License renewal approval has no mechanism
- Locations: t2 FR-LIC-016 (Finance approves or rejects when annual cost exceeds `license.renewalApprovalAmount`, PKR 500,000); t4 `POST /licenses/{id}/renew` ("renewal approval by the Finance head"); t3 ApprovalSubject (no renewal subject); t4 5.5 `licenses.renew` (IT and F).
- Contradiction: there is no subject, rule, status, endpoint or screen for the approval, and the text says "Finance" in one place and "Finance head" in another; USD licenses are compared with a PKR limit without a stated conversion.
- Fix: add ApprovalSubject LICENSE_RENEWAL with a seeded Finance head rule, a pending state on the renewal, and compare annual cost converted to PKR.

### K-24 CSV export audit scope
- Locations: t2 FR-RPT-004 ("an AuditLog row for each export of a cost report"); versus t5 BR-170, NFR-RET-10, t2 3.14.1 `export.csv`, t6 AC-40 (every CSV export).
- Fix: change FR-RPT-004 to "every CSV export".

### K-25 Audit retention: purge or never delete
- Locations: t5 NFR-LOG-13 ("a purge only after a chain anchor") and t6 T-27 ("A purge with an anchor still verifies"); versus t5 BR-154 ("may be archived to cold storage but never edited"), BR-169, NFR-RET-01 ("No delete function exists"), t4 5.5 rule 8, t3 4.6.6.
- Contradiction: a purge function exists in one place and is forbidden in the others.
- Fix: replace "purge" in NFR-LOG-13 and T-27 with "archive to cold storage with an anchor row", and state who runs it.

### K-26 Notification types without a catalogue entry
- Locations: t3 NotificationType includes JOB_FAILED and BACKUP_FAILED; t4 5.4 (`consistency-check` writes JOB_FAILED, `backup-check` alerts SYSTEM_ADMIN); t4 5.3 has 36 types and neither of these two.
- Fix: add two rows to 5.3 (trigger, recipients SYSTEM_ADMIN, template, dedupe key) or remove the enum values.

### K-27 Overdue ladder: working days or calendar days
- Locations: t2 FR-ASG-017 ("+1 working day... +3... +7... +14"); t5 BR-037 to BR-040, t4 5.3 and t3 4.5.4 ("+1 day"); t4 5.4 `loan-ladder` runs `15 8 * * 1-5` (weekdays only); Setting `loan.overdueLadder` "overdue days".
- Contradiction: a laptop due Friday is +1 on Saturday in calendar days but +1 working day on Monday.
- Fix: state one unit (working days, via the `calendar.*` settings) in BR-037 to BR-040, 4.5.4, 5.3 and FR-ASG-017.

### K-28 Ticket auto-close and reopen windows
- Locations: t3 4.5.5 (RESOLVED to CLOSED "auto-close after 3 days (default, configurable)"; reopen "within 7 days" from RESOLVED); no Setting key in the 4.3 table, no FR in 3.9, NFR-MNT-10 forbids constants.
- Contradiction: with auto-close at 3 days, a 7-day reopen from RESOLVED can never be used, and the "configurable" values have no key.
- Fix: add Settings `ticket.autoCloseDays` (3) and `ticket.reopenDays` (7, reopen allowed from CLOSED too), and add an FR for both in 3.9.

## Low

### K-29 AC-36 and AC-38 recipients and confirmers narrower than the rules
- Locations: t6 AC-36 ("every System Admin gets AUDIT_CHAIN_BROKEN"), AC-38 and T-31 ("a different System Admin confirms") versus t4 5.3 and t5 NFR-LOG-11 (System Admin and Super Admin), t5 BR-186 and AC-46 (a different Super Admin or System Admin).
- Fix: change AC-36, AC-38 and T-31 to "System Admin or Super Admin holders".

### K-30 Setting key count
- Locations: t6 10.4.1 ("51 keys") versus t3 4.3 Setting keys table (54 rows).
- Fix: change 51 to 54.

### K-31 Leaver deactivation time
- Locations: t5 BR-061 and t6 decision 26 (login deactivated at 00:00 PKT next day) versus t4 5.4 and t3 4.5.10 (`employee-events` runs at 00:30).
- Fix: deactivate by a login-time check (`leftAt` + 1 day) at 00:00 and let the 00:30 job only set status and sessions, or change BR-061 to 00:30.

### K-32 Performance reference load
- Locations: t5 6.3 intro (10 concurrent users) versus NFR-PERF-05 and t6 8.2.5 (50 concurrent users); NFR-PERF-01 asks for a 2,000-asset run but the full seed has 1,200 assets (only `SEED_ASSETS` override).
- Fix: set the reference load to 50 concurrent users and state `SEED_ASSETS=2000` in NFR-PERF-01 and 8.2.5.

### K-33 License field name in API versus model
- Locations: t4 error NO_FREE_SEAT details and `GET /licenses` (`seatsUsed`) versus t3 SoftwareLicense (`seatsAssigned`).
- Fix: rename the API field to `seatsAssigned`.

### K-34 Extension block scope
- Locations: t2 FR-ASG-012 (refuse extension when a reservation waits for the same item model) versus t5 BR-031 (same asset category) and BR-032 ("item model or category") versus LoanReservation (only `itemModelId`).
- Fix: use item model in BR-031 and BR-032.

### K-35 UAT step 8 uses a license that is not full
- Locations: t6 UAT step 8 ("assign the seat when the license is full") after step 6 requests a Jira seat; t3 4.9.7 (Jira 98 of 100; Figma 15 of 15 is the seeded full license).
- Fix: change step 6 to a Figma seat or step 8 to Figma.

### K-36 Seed asset counts versus desks and workstations
- Locations: t3 4.9.1 (36 desks small, 150 full) versus 4.9.5 (Desk assets 14 and 140 "one per desk", Monitor 28 and 280 "2 per workstation"); small seed has 30 users and 14 workstations.
- Fix: set desk assets equal to desks (36 and 150) or reword the notes to "one per workstation, not per desk".

### K-37 Notification retention wording
- Locations: t5 NFR-RET-09 (180 days after read) versus t4 5.4 `notification-purge` and Setting `retention.notificationReadDays` (unread deleted after 365 days).
- Fix: add the 365-day unread rule to NFR-RET-09.

### K-38 "Retire" arrow in the asset diagram
- Locations: t3 4.5.1 mermaid (`IN_STOCK --> RETIRED: retire`, `IN_REPAIR --> RETIRED: beyond repair`) versus the table (RETIRED only through Finance-approved disposal) and t5 BR-161.
- Fix: relabel both arrows "disposal approved" so the diagram shows no manual retire.

---

# Risk audit: security, buildability, overlooked basics

Scope: t1.md to t6.md and conventions.md of the Outfitted IMS SRS (read only audit). Every finding was checked against the quoted text. Ranked High first. Angle: A security and audit integrity, B buildability and plan, C overlooked basics.

## High

**R-01 | A | High | t3.md 4.6.11 "How AuditService writes a row" and "Canonical content"**
The hash covers `createdAt`, but the INSERT sets `created_at` with `clock_timestamp()` inside the database, after the app has already computed `row_hash`. The app cannot know that value, so every row would fail verification (AC-36, T-27).
Fix: have the app read `clock_timestamp()` under the head lock and pass it as a parameter (truncated to microseconds), or compute `row_hash` inside the BEFORE INSERT trigger with one SQL canonicalisation that the verifier also uses.

**R-02 | A | High | t3.md 4.6.1 last paragraph; 4.6.6; 4.6.8 (assignments/loans CHECKs)**
After a unique violation, Postgres aborts the whole transaction. "The service reads the current holder after the conflict" inside the same transaction therefore fails with 25P02, so AC-04 and AC-35 cannot show the holder. Custom SQLSTATEs (`P0409`, `23505` raised from a trigger) reach Prisma as a generic unknown-request error or P2002 without a usable code, so "the API maps SQLSTATE P0409" needs message parsing that is not specified.
Fix: pre-check the holder with `SELECT ... FOR UPDATE` on the asset row before insert, or catch the error, roll back, then read the holder in a new transaction; map errors by parsing the message prefix (`DISPOSAL_PENDING`) in one helper.

**R-03 | A | High | t4.md 5.2.2 `POST /users` (users.manage or employees.manage, request has `roleIds`); t4.md 5.5 `employees.manage` held by H**
An HR officer with only `employees.manage` can create a user with any `roleIds`, including SYSTEM_ADMIN or SUPER_ADMIN, which skips `users.manage`, the PendingAdminChange two-person rule and BR-188.
Fix: accept `roleIds` on `POST /users` only with `users.manage`; route any admin role through PendingAdminChange; HR-created users get EMPLOYEE only; add a negative test to T-31/T-40.

**R-04 | A | High | t4.md 5.2.2 `POST /users/{id}/reset-password`, `POST /users` (reset link); t6.md 9.3 `MAIL_DRIVER=log`; t3.md BR-185 / conventions "cannot act as another user"**
Anyone with `users.manage` (System Admin, and the Super Admin) can issue a reset link for any account, including the CEO, and the demo mail driver writes the link into the server log. That is impersonation by another route and defeats the "no impersonation" promise.
Fix: never return or log reset links outside `NODE_ENV` development/demo; refuse admin reset of accounts holding SYSTEM_ADMIN or SUPER_ADMIN; set `mustChangePassword`, notify the target, write an audit row with reason.

**R-05 | B | High | t3.md 4.6.6 and 4.6.11 (`ims_app`, `ims_owner`, `ims_retention`); t6.md 9.3 env table; t4.md 5.4 job table**
No SQL creates the three roles, no grants give `ims_app` its privileges on all other tables and sequences, and no connection string exists for `ims_retention`. The yearly audit purge job is not in the 5.4 job table. Day 1 "migrations and seed run from scratch" and AC-36 cannot be met as written.
Fix: add a bootstrap SQL (`docker/initdb/00-roles.sql`) that creates the roles, `ALTER DEFAULT PRIVILEGES ... GRANT SELECT, INSERT, UPDATE, DELETE TO ims_app`, then the explicit REVOKE on audit tables; add `DATABASE_RETENTION_URL` and the `audit-purge` job (Designed).

**R-06 | B | High | t3.md 4.6.6 last paragraph; 4.9 intro; t6.md 8.2.2 test rules, 9.4 `db:reset`**
Seed (`TRUNCATE all tables`), `pnpm db:reset` and every integration file (`ims_test_reset`) truncate `audit_logs`, but the BEFORE TRUNCATE trigger raises for every caller, and `audit_chain_head` is never reset to (0, zeros), so the next audit insert fails the guard with "out of order". `db:reset` also runs as an unspecified role (`ims_app` cannot truncate).
Fix: define reset as `DROP SCHEMA public CASCADE` plus `migrate deploy` under `ims_owner`, or a helper that disables the two triggers, truncates `audit_logs` and `audit_chain_head`, and reinserts the head row. State which role each command uses.

**R-07 | B | High | t6.md 9.1.1 plan; t4.md 5.1.2 (89 screens, 76 plain "Built" plus 4 partial); t6.md 8.1 (47 ACs)**
The plan builds roughly 80 screens, an approval engine, joiner/leaver/mover, licenses, stock with counts and adjustments, the Super Admin console, the hash chain, custody and chain-verification screens in 7 days. Day 4 alone holds requests, approvals, three HR flows, licenses and clearance; Day 5 holds tickets, stock, alerts, dashboards, kits, purchasing/disposal API and a deployment. 9.1.2 calls audit screens "Should" while SCR-75 to SCR-78 and SCR-79 to SCR-82 are all "Built".
Fix: mark about 30 screens Built; set audit chain verification, custody, SCR-80 to SCR-82, stock counts and adjustments, kits, dashboards other than employee/IT as Stubbed (API plus seed); update 5.1.2, 9.1.2 and the ACs they drop.

**R-08 | B | High | t6.md 8.2.7 steps 10 and 12, 9.1.3 demo story step 5; t4.md SCR-47 to SCR-49 "Stubbed"; t6.md 9.1.2 purchasing "Could"**
The UAT and the demo story need a purchase request raised from the low-stock alert and a PKR 300,000 software purchase with a three-step chain in the UI, but purchasing screens are Stubbed ("minimal or no UI") and the feature is cut-line Could. AC-14, AC-17 to AC-21 and AC-43 depend on it.
Fix: either promote one purchase-request form and detail page (SCR-48) plus the approval chain view to Built, or rewrite step 5 of the story and UAT steps 10 and 12 to use Swagger or seeded records.

**R-09 | B | High | t6.md 9.1.1 Day 1 to Day 5 order; t3.md 4.9 intro and 4.9.12; t2.md FR-AUD-005**
Dependencies are out of order: the audit service is Day 2 but login logging (FR-AUD-005) is Day 1; the seed must create audit rows "by the services" (4.9.1) and in-flight purchases, disposals, override, loans, counts and clearance, yet those services land through Day 5 and the seed is only a "skeleton" on Day 1. There is no seed completion task and the Day 5 deploy needs the full seed.
Fix: move AuditService and the chain to Day 1 with auth; add "seed completion" to Day 5 and Day 6; allow the seed to insert in-flight records through repository code with `actorType IMPORT` instead of every service.

**R-10 | B | High | t3.md 4.6.11 insert procedure; NFR-LOG-15; t5.md NFR-LOG-16**
No text covers how AuditService joins the business transaction. Prisma interactive transactions give a client object, so every service must pass `tx` down, or use AsyncLocalStorage/nestjs-cls; nothing is stated, and Prisma's default interactive-transaction timeout (5 s) and pool size are not set. All transactions queue on one head row (R-18), so slow ones will time out.
Fix: add a short design note: `PrismaService.runInTx(fn)` backed by nestjs-cls, AuditService reading the CLS transaction, `maxWait`/`timeout` 15 s, pool size at least 10.

## Medium

**R-11 | A | Medium | t4.md 5.2.2 `/auth/logout`; t5.md NFR-SEC-04 and conventions (refresh cookie path `/api/v1/auth/refresh`)**
The refresh cookie is only sent to `/auth/refresh`, so `/auth/logout` and `/auth/change-password` never receive it. FR-AUTH-006 (revoke the current RefreshToken) and "revoke all other tokens" cannot identify the session.
Fix: set the refresh cookie path to `/api/v1/auth`, or have the access JWT carry the family id and revoke by that.

**R-12 | A | Medium | t2.md FR-AUTH-005 and alternative flow 2; t3.md RefreshToken**
Rotation with reuse detection and no grace window: two parallel requests (several tabs, server-side rendering, Next middleware) that both hit an expired access token present the same refresh token, the second looks like reuse, and the whole family is revoked. Users get random logouts.
Fix: add a 10 second reuse grace for the immediate predecessor (`replacedById` set within 10 s returns the same new token pair), and a single-flight refresh in the web API client.

**R-13 | A | Medium | t5.md NFR-SEC-06 and NFR-SEC-07; t2.md FR-AUTH-004; t3.md User `lockedUntil`**
A per-email limit of 5 failures per 15 minutes lets any anonymous attacker keep any account (CEO, last System Admin) permanently in 429 or, with 10 failures, in a 15 minute lock. The two numbers also interact so that the lockout can barely trigger before the rate limit does.
Fix: key the limit on (email, IP) with the per-IP cap; lock by exponential delay rather than hard lock for accounts holding admin permissions; admin unlock plus a notification.

**R-14 | A | Medium | t5.md NFR-SEC-23; t2.md FR-AUTH-012; t4.md UI-020 and NFR-SEC-27**
Deactivated users must stop within 60 seconds, but the access JWT lasts 15 minutes and nothing says the guard checks user status; the permission cache does not list status. Idle timeout (30 minutes) is only a UI behaviour while refresh silently renews for 7 days.
Fix: the guard loads `status` and `tokenVersion` with the cached permissions (60 s); store `lastActivityAt` on the refresh row and refuse refresh when idle longer than the setting.

**R-15 | A | Medium | t3.md RequestLine `estimatedUnitCost` (default 0, line 965); t5.md BR-025; t3.md Setting `urgent.maxValue`**
The value that decides the urgent fulfil-before-approval limit, approval amount conditions and the asset threshold is entered by the requester; nothing says it comes from `ItemModel.defaultUnitCost`. An employee can submit 0 and have IT fulfil an urgent request without approval.
Fix: the server sets `estimatedUnitCost` from the item model (or the last receipt cost); only IT/Finance may edit it, with an audit row; compute `estimatedValue` server side.

**R-16 | A | Medium | t4.md 5.2.2 `GET /attachments/{id}/download` ("read permission on the parent"); t2.md FR-MDS-018 (invoices); t4.md 5.5 `assets.cost.read`**
Invoice files attached to an asset are readable by anyone who can read the asset (employee own items, manager team), though cost is hidden behind `assets.cost.read`. Upload permission "or the user created the parent" with a free `ownerType/ownerId` pair also needs an existence and ownership check per type.
Fix: add `attachments.kind` (INVOICE, CERTIFICATE) that requires the cost or finance permission to read; resolve ownerType through a typed registry that runs the parent's scope check on both upload and download.

**R-17 | A | Medium | t5.md NFR-SEC-15 and t2.md "attachment" validation rule (PDF, PNG, JPEG, WEBP, CSV, XLSX)**
CSV has no magic bytes and XLSX is a plain ZIP, so "type checked by content" cannot be implemented; spreadsheets opened by another user from an attachment carry formula injection. The demo has no use for them (import is Won't).
Fix: drop CSV and XLSX from the attachment allowlist; keep PDF, PNG, JPEG, WEBP verified with `file-type`; strip filenames to a stored random name and return the original name only in the header.

**R-18 | A | Medium | t3.md 4.6.11 (single head row), D-73 in t6.md 10.1 row 73; t2.md FR-AUD-005, FR-AUD-017, FR-AUD-018**
Every audit write, including failed logins from anonymous clients, each 403, each denied attempt and each sensitive read (a GET), takes the global head lock and appends a row. A flood of bad logins or 403s from one account fills the table and serialises all writers; "acceptable for 200 users" ignores this abuse path. A denied row written on a separate connection while the main transaction still holds the head lock would also wait on itself.
Fix: write denied rows only after the business transaction has rolled back; throttle denied-row writes per actor (aggregate repeated rows with a counter); keep reads out of the chain or batch them.

**R-19 | A | Medium | t3.md 4.6.11 "Verification"; t6.md T-27**
Verification proves internal consistency only. The database owner or a superuser can edit a row, recompute the hashes forward and update `audit_chain_head`; deleting the newest rows and rewinding the head is also undetected. The SRS claims detection of "any edit, deletion or insertion".
Fix: use HMAC-SHA-256 with a key held outside the database (env or secret store), and export the daily head (sequence, hash) to a place the DB admin cannot write (log shipper, email to Super Admin, or append-only file). Say plainly in the SRS what verification proves.

**R-20 | A | Medium | t3.md 4.8 AuditLog row and anonymisation table; 4.6.6 `forbid_modification()`; t4.md 5.4**
Anonymisation changes only `actor_name`. `before`, `after`, `reason`, `ip` and `user_agent` still carry the leaver's name, email and phone (User updates are logged), and these are in the hash so they cannot be scrubbed. The purge branch hardcodes 7 years while retention is configurable, `ims_retention` has no INSERT grant on `audit_chain_anchor`, and the SECURITY DEFINER function path would change `current_user` and fail the trigger test.
Fix: keep PII out of audit snapshots (store ids, mask email/phone), or exclude them from the hash like `actor_name`; read the retention years from a table the trigger uses; grant and test the purge path.

**R-21 | A | Medium | t4.md 5.2.2 `POST /jobs/{name}/run` with `asOf`; t4.md 5.4; t5.md NFR-SEC-20**
`asOf` ("demo time travel") is available to System Admin everywhere. Running `anonymise-leavers`, `notification-purge`, `token-cleanup` or `loan-ladder` with a future date performs irreversible deletion or status changes in a production database.
Fix: accept `asOf` only when `NODE_ENV` is development, test or demo, and never for destructive jobs; reject with 422 otherwise.

**R-22 | A | Medium | t4.md 5.2.2 (Settings) and 5.5; t3.md Setting `approver.fallback`; t6.md 4.9.10 seed**
A System Admin holds `settings.manage` and `users.manage`, and is the seeded fallback approver. They can set `approver.fallback`, `approver.financeHead` or edit rules to themselves or an accomplice, and the escalation job then routes decisions to them. Only audit rows record it.
Fix: changes to `approver.*` settings and to approval rules require the two-person confirmation already used for admin roles (PendingAdminChange type SETTING), or Super Admin confirmation.

**R-23 | A | Medium | t2.md/t4.md 5.5 `purchases.read` M (OWN), `requests.read` M (TEAM); t5.md NFR-SEC-11; t6.md 8.2.7 step 12**
A department head or CTO approving a purchase holds only `purchases.read` OWN, so under the 404-outside-scope rule the approver cannot open the purchase they must decide. Rule 1 of 5.5 gives approval authority but no read access to the subject.
Fix: add to `scopeFor` an "is current or past approver or active delegate of this subject" clause for requests, purchases, disposals and adjustments.

**R-24 | B | Medium | t3.md 4.6.8 `ck_assignments_return`, `ck_loans_return`, Loan table (`conditionOut`, `dueAt` required), 4.5.1 "ASSIGNED Report lost", 4.5.4 "RESERVED Hold expires"**
The state machine contradicts the CHECKs. An assignment closed because the asset is lost has no `condition_in` and fails `ck_assignments_return`. A RESERVED loan that is never collected goes to RETURNED without `returned_at` and `condition_in`, and RESERVED rows must already have `conditionOut` and `dueAt`. `ck_loans_extension` says 0 to 3 while the dictionary says 0 to the setting (1).
Fix: add `closeReason` (RETURNED, LOST, CANCELLED) and require `condition_in` only when RETURNED; use status CANCELLED for uncollected reservations; make `conditionOut` and `dueAt` nullable until ACTIVE; align the extension bound.

**R-25 | B | Medium | t3.md 4.5.1 "ON_LOAN Overdue 14 days LOST" and 4.5.4 "+14 days"; t4.md 5.4 `loan-ladder`**
Two behaviours for the same event: 4.5.1/4.5.4 set the asset to LOST at +14 days, 5.4 and BR-040 set only `lossReviewPending` and make the asset LOST after IT confirms. AC-23 says "flagged Lost, pending review".
Fix: pick one (recommended: Loan LOST and `lossReviewPending` at +14, asset stays ON_LOAN until IT confirms) and update 4.5.1, 4.5.4, AC-23 and the reconciliation query accordingly.

**R-26 | B | Medium | t3.md 4.6 intro, t6.md 9.2 repo tree (`0001_integrity.sql`), NFR-REL-16**
Prisma migrate dev cannot represent partial indexes, expression indexes, CHECKs and triggers; every later `migrate dev` may propose dropping or altering them, and with schema freeze after Day 2 the developer will hit this at the first column change. The migration file name also differs between 4.6 (`<timestamp>_integrity_constraints/migration.sql`) and 9.2 (`0001_integrity.sql`), and it must sort after the table-creating migration. The shadow database needs `CREATE EXTENSION` rights.
Fix: state one name and order; document `migrate dev --create-only`, review the diff before applying, and a CI step that fails when `prisma migrate diff` shows dropped `uq_`/`ix_`/`ck_` objects; give the shadow DB the same init script as R-05.

**R-27 | B | Medium | t3.md 4.9.1, 4.9.2, 4.9.11; t6.md 8.1 AC-25 and metrics**
Seed numbers do not agree. Small mode has 19 product-team users (9+3+3+4) but 20 Claude Code and VPS seats are assigned to them; the IT department has 1 small-mode user but `it@` and `sysadmin@` both need one; departments for `leaver@`, `hr@`, `finance.head@` are not stated. AC-25 uses 40 seats, the seed has 15 (Figma). Confluence has 5% unused seats while the success measure says under 5%. No AssetAudit is seeded for the 98% accuracy measure. "Two runs produce identical data" is false for ids and timestamps once audit rows use `clock_timestamp()`.
Fix: correct the table (small IT 2, product users 19 or 20 seats), add a seeded AssetAudit, change AC-25 to "all seats used", say "same names and values, new ids".

**R-28 | B | Medium | t2.md FR-AUD-028, t5.md NFR-LOG-10, t6.md 8.2.5**
The CI test that calls every mutating OpenAPI route with a "valid payload" and checks an audit row exists is a large build in itself (about 150 routes, each needing fixtures and state). It is not budgeted in the plan.
Fix: replace with a decorator based check (`@Audited(action)` required on mutating handlers, verified by route inventory) plus audit assertions in the existing feature tests.

**R-29 | B | Medium | t3.md AuditLog `sequence`, TagSequence `nextValue` (BigInt); 4.6.7**
Prisma returns `bigint` for BigInt columns and raw queries, and Nest's JSON serialiser throws on BigInt. Raw statements in 4.6.2 and 4.6.7 set `updated_at` by hand, because Prisma's `@updatedAt` is client side only. NFR-REL-06 says "database sequence per prefix" while 4.6.7 deliberately uses a table.
Fix: add a global BigInt-to-string serialiser (or use Int for tags), note the raw SQL rule, and reword NFR-REL-06 to "tag counter row".

**R-30 | C | Medium | t4.md SCR-02/SCR-03 (Built), t6.md 9.3 `MAIL_DRIVER=log`, t6.md 10.2 item 3**
Forgot-password, new-user and joiner reset links go only to the server log in the demo, so a reviewer using the Forgot password screen never receives anything. Email is Won't, yet the screens are Built.
Fix: in `NODE_ENV=demo` show the reset link in the API response for a dev banner, or add a Mailpit container to docker-compose and link it in the README; label it in the UI.

**R-31 | C | Medium | t4.md SCR-01 (login screen), t3.md 4.9.11, t5.md NFR-SEC-20, t6.md 9.1.3 (deployed copy)**
The login page has no demo account picker, and a reviewer must log out and in as 15 users with one shared password published in the SRS. A deployed demo copy (`NODE_ENV=demo`) is internet reachable with that known password and 15 named demo accounts including the CEO and System Admin, since NFR-SEC-20 blocks only `production`.
Fix: when `NODE_ENV=demo`, show a "Demo accounts" panel on SCR-01 (name, role, one click fills the form) and a banner "Demo data"; put the deployed copy behind basic auth or an IP allowlist; list the account roster in the README.

**R-32 | C | Medium | t6.md 9.1.3 and 9.4 `pnpm db:reset`; t4.md 5.6; t3.md 4.9.12 (dates relative to run date)**
Reset is a shell command that needs the repository and `ENABLE_DB_RESET`; a reviewer on the deployed copy cannot restore the demo, and relative dates ("due in 2 days", mover "tomorrow", overdue loans) go stale after a day or two so the story stops matching the data.
Fix: add `POST /admin/demo/reset` (System Admin, only when `NODE_ENV=demo`, with a typed confirmation) and a button in the jobs console; add a "re-date the seed" option that shifts all seeded dates.

**R-33 | C | Medium | t4.md 5.2.1 CSRF row and 5.2 Swagger; t6.md 9.3 `CORS_ORIGIN` default; 9.1.3 "Swagger as backup path"**
The Origin check requires `Origin` to match `CORS_ORIGIN` (default `http://localhost:3000`). Swagger "Try it out" on `http://localhost:4000/api/docs` sends Origin `http://localhost:4000`, so every POST from Swagger returns 403, and the SRS does not say how Swagger authenticates with cookies. Swagger and `/api/docs-json` are also served in production with no restriction.
Fix: add the API origin to the allowlist in non-production, define `addCookieAuth` and a login example, and disable or password protect `/api/docs` when `NODE_ENV=production`.

**R-34 | B | Medium | t3.md 4.6.1 `uq_*` and 4.6.5 partial and expression indexes; Prisma schema ownership; t3.md Setting**
Partial unique indexes on nullable columns (`uq_settings_global`, `uq_license_seats_open_*`) are used for upserts, but Prisma `upsert` and `findUnique` cannot target them and ON CONFLICT needs the exact predicate. The SRS names no raw SQL path for these writes, so developers will use find-then-create, which races.
Fix: list which writes use `$queryRaw ... ON CONFLICT (cols) WHERE pred` (settings, seats, reservations), and add a parallel test for each.

## Low

**R-35 | A | Low | t3.md 4.6.11 `audit_chain_guard()`**
`SECURITY DEFINER` without `SET search_path = pg_catalog, public` is a known privilege escalation pattern; the function also takes the head lock a second time after the app already holds it.
Fix: add `SET search_path`, schema-qualify names, and add a test that `ims_app` cannot UPDATE `audit_chain_head`.

**R-36 | A | Low | t5.md NFR-SEC-28; t2.md FR-RPT-004; t4.md `GET /audit/export`**
The escape rule covers `=`, `+`, `-`, `@` only; tab and carriage return starters are missed, and prefixing `-` corrupts negative numbers. The export is a GET with side effects (an audit row), so a top-level link can trigger it under SameSite=Lax.
Fix: escape cells starting with `=+-@`, tab or CR unless the column is typed numeric; make the export a POST with `reason`.

**R-37 | B | Low | t5.md NFR-USA-03 versus t2.md FR-RPT-004, FR-STK-021, FR-MDS-015, FR-AUD-011**
NFR-USA-03 says CSV export is Won't-for-demo; four requirements list CSV export as Must or Should and SCR-15 shows a CSV button.
Fix: choose one: export Built only for assets and audit; others Stubbed; update NFR-USA-03.

**R-38 | C | Low | t4.md 5.1.3 navigation table versus 5.5 `requests.approve` row**
SYSTEM_ADMIN has no Approvals menu, yet it is the fallback approver and holds `requests.approve` (fallback only). Escalated steps assigned to the seeded fallback therefore have no screen.
Fix: show Approvals for any user with a pending step or active delegation, not only by permission.

**R-39 | C | Low | t5.md NFR-REL-15, NFR-LOG-07; t4.md `GET /health`; t6.md 9.6**
Only one `/health` endpoint exists; the readiness check (migrations pending) and the container health check are not separated, and the path is listed outside the `/api/v1` base in places.
Fix: define `GET /api/v1/health` (liveness, no DB) and `GET /api/v1/health/ready` (DB and migrations), both public, and use them in the Compose health checks.

**R-40 | C | Low | t6.md 9.2 `docs/`, NFR-MNT-11, 9.1.1 Day 6**
The README, ERD, user guides and runbook are all scheduled for Day 6 after feature freeze, and the README is the only place the demo logins and reset steps live. A reviewer who opens the repository first sees nothing until then.
Fix: create the README skeleton (run, logins, reset, URLs for `/api/docs` and `/health`) on Day 1 and extend it daily.
