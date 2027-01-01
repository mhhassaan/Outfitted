# Workflow audit report

Date: 2027-01-01. Basis: SRS v1.3 and the user stories in PR 40.

## Method

- The app ran locally: API, web app and a seeded PostgreSQL 16 database.
- Eight agents each acted as one role: Employee, Manager, HR, IT Asset Manager, Admin and Store, Finance, System Admin and CEO.
- Each agent ran the user stories of its role through the real API and the web screens. An agent used another role only to pass a chain to the next step.
- Each agent also tried actions that its role must not do.
- The agents did not change code. They wrote one report each. The reports list steps, cause and fix for each problem.
- The lead then fixed the major problems (see "Fixed in this branch").

## Result

| Measure | Value |
| --- | --- |
| Story rows checked | 75 |
| Stories with FAIL | 2 (US-ALL-01, US-AUD-04 for Finance) |
| Problems found | 77 (21 Major, 42 Minor, 14 Cosmetic) |
| Problems fixed in this branch | 75 of 77 (see the tables) |
| Unit tests | 430 pass |
| End-to-end tests | Full run: 601 pass, 1 skipped, 0 fail |

The core chains work. A request goes from the employee to the manager, to the approver, to IT or Store, to the employee. Returns, repair tickets, loans, disposal, purchasing, stock and the leaver checklist work. The audit entries are written. Permission limits give clean errors.

## Fixed in this branch

| ID | Problem | Fix |
| --- | --- | --- |
| SYS-01, EMP-11, FIN-03, HR-09, IT-02, MGR-02, STORE-03, CEO-06 | A 429 answer had no CORS headers. The screen showed "Cannot reach the server" and could sign the user out. | `enableCors` now runs before the rate limit (`setup.ts`). |
| CEO-01, HR-08 | "Import CSV" on Employees led to a missing page. | Link now goes to `/imports/new?entity=users`. |
| CEO-02 | The admin-change notice led to a missing page. | Link now goes to `/settings/admin-changes`. |
| (import notice) | The import-finished notice led to a missing page. | Link now goes to `/imports`. |
| IT-03 | The browser blocked the camera, so label scan did not work. | `Permissions-Policy` now has `camera=(self)`. |
| HR-01 | HR could not deactivate a user (FR-AUTH-014). | `employees.manage` or `users.manage` may deactivate. |
| HR-10 | HR could edit System Admin and Super Admin accounts. | Only `users.manage` may edit or deactivate those accounts. |
| IT-01 | IT could cancel a request line of a category it does not manage. | `cancelLine` now checks the category, and writes a denied audit row. |
| MGR-01 | A delegate without `requests.approve` got 403 when it approved. FR-REQ-047 lets such a delegate see the menu. | A delegate acts for the delegator, so the code check applies only to a direct approver. |
| EMP-01 | "Approval needed" notices stayed unread after the decision (FR-NTF-019). | A decision marks them read for the approver and the delegates. |
| FIN-01 | Finance could not see stock adjustments in the audit view. | `stock_adjustment` is in the financial list. |
| STORE-01 | A small stock adjustment over the percent limit had no rule and went to the Finance Head. | The seed rule has no minimum amount now. An existing database needs the rule edited in Settings, Approval rules. |
| STORE-02 | The `Idempotency-Key` header was ignored. A repeat posted the stock twice. | New interceptor. The same user, path and key in 24 hours gets the first answer. |
| STORE-04 | Record history could not read old rows of goods receipt, vendor return, purchase order and asset (class names as entity type). | History reads both the snake_case and the class name. |

Tests added or changed: a new unit test for the idempotency interceptor; the user deactivate e2e test now checks that HR can deactivate a normal user and cannot deactivate a System Admin.

## Fixed in the second batch

| Area | IDs | Change |
| --- | --- | --- |
| Finance and reports | FIN-02, FIN-04, FIN-05, FIN-06, FIN-07, CEO-04, CEO-05, CEO-07 | Finance can look up custody by asset. One write-off filter (DISPOSED, LOST, RETIRED) for the book value report, the dashboard and the month close. Disposal report has a gain and loss column. License spend by department equals the license total. Clearer errors. IT can open R35. The schedule report is now R6a, so R6 is not listed twice. |
| Approvals and access | MGR-03, MGR-04, MGR-05, EMP-09, EMP-10, EMP-12, CEO-03, CEO-08, CEO-09 | The banner uses the 2-day reminder threshold. The dialog text is correct. The repeat-loss flag fires when the loss is approved. The 403 body no longer lists permission codes. Eight pages check the permission before they call an API. Dashboard cache is 10 seconds. |
| HR and employees | EMP-02, HR-02, HR-03, HR-04, HR-05, HR-06, HR-07, HR-11, HR-13, EMP-04, EMP-05, EMP-06, EMP-07, EMP-08, EMP-13, EMP-14 | HR loss notice links to the employee page. The seed has 64 vacant-capable desks per floor (full mode). Write-off closes the MISSING line. A JOINER event keeps `joinedAt`. A person cannot start a leaver event for self. Request types have form fields. My items has a Return button. The IT waiting list shows only what IT can fulfil. A DAMAGED receipt alerts IT. |
| IT | IT-04, IT-05, IT-06, IT-07, IT-08, IT-09 | The loan pool hides assets that need a wipe. The warranty job skips RETIRED assets. IT can read license history. `interest-cohort` removed from the header. |
| Store and purchasing | STORE-05, STORE-07, STORE-08, STORE-10, STORE-11 | The low-stock notice opens the item filter and refreshes the text. Rejected units need a reason. Three quotes need three vendors. The duplicate vendor error is clean. |
| System Admin | SYS-02, SYS-03, SYS-04, SYS-05, SYS-06, SYS-07, SYS-08 (part) | The fallback approver must hold `requests.approve`. Unlock is idempotent and reset clears the sign-in throttle. The role dialog shows the number of affected users. A system role cannot be emptied. Switching off the two-person rule needs a second admin. The status page gives the reason for "Unavailable". |

Tests changed for the new behavior: stock, purchases, users, disposals, reports and admin-changes e2e specs, and the seed spec.

## Fixed in the third batch

| ID | Change |
| --- | --- |
| STORE-06 | A manual stock issue needs a recipient: a person, a name, or a floor pantry. The issue form and the movement list show it. The audit row shows who or where. |
| HR-12 | New notice type `CLEARANCE_COMPLETE` (migration `20270101130000_clearance_complete_notice`). A person can opt out of it. The critical `CLEARANCE_PENDING` stays. |
| EMP-02 | HR "Waiting for me" has a loss-review list. It opens the employee page. "Mark reviewed" closes the item. |
| EMP-03 | On touch screens, buttons, links, tabs, menu items and text fields have a 44 px touch area. The desktop layout does not change. Checkboxes and radio buttons are not changed. |
| EMP-13 | Plain error messages. The notification preferences use the same shape to read and to save. |
| SYS-05, SYS-08 | A role with active users cannot be deactivated. The 409 error lists up to 20 of them. `allowUrgent` is optional. An oversize JSON body gives `PAYLOAD_TOO_LARGE`. |
| SYS-07 | The status screen shows if the database is a managed cloud service or our own server (`DATABASE_HOST_TYPE`, default `auto`). Cloud: size against the plan limit (`database.planLimitGb` in Settings). Own server: free disk space. Backup age from `BACKUP_DIR`, with a warning if it is not set. Pending migrations from `_prisma_migrations`. See the README. |
| FIN-08 | The purchase order shows the withholding tax and the net amount. The spend reports show only real spend by default. One financial year format (`2025-26`). The back-dated close is built from history (status changes, audit edits of cost, salvage, life and dates, stock ledger). |

## Open problems

| ID | Reason |
| --- | --- |
| FIN-08 (part) | Stock value in a back-dated close uses the last priced movement, so it is approximate. A change of the useful life of a category is not tracked in history. |
| EMP-03 (part) | Checkboxes and radio buttons have no larger touch area. |
| SYS-07 (part) | Without `DATABASE_OWNER_URL` the migration check is a schema probe only. |
| FIN-08 (part) | Four small items from the finance report are design choices. |
| SYS-08 (part) | One small API inconsistency stays. |

## Not tested

- The overdue-loan reminder ladder (no HTTP route, by design).
- Offering a returned laptop to the next person in the queue.
- Login refusal of an INACTIVE leaver. Reassign of tickets, licenses and department head in a real case.
- Break detection of the audit chain (the agent did not damage a row in the shared database).
- The `license-reclaim` job.

## Notes on the test run

- The agents ran at the same time on one database. Their data carries "AUDIT-" in names and notes. The agents made small changes to shared data (tea stock, one disposed chair, a few users).
- One agent ran a job with changed time and it escalated 18 pending approval steps. One password-change test ended 58 employee sessions.
- The rate limit of 600 requests a minute for each IP was reached by the parallel agents. This showed the CORS bug.
