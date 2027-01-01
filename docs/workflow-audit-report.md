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
| Problems fixed in this branch | 22 (8 are the same CORS bug) |
| Unit tests | 399 pass |
| End-to-end tests | The full run failed in two suites before the fixes. The two suites pass now. The other suites passed in the full run. |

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

## Open problems

Each problem has steps, cause and fix in the role report. Reports are in `/mnt/project-files/audit/roles/`.

### Major

| ID | Problem | Proposed fix |
| --- | --- | --- |
| EMP-02 | The HR loss-review notice links to a page that HR cannot open. | Let HR read a write-off that has a loss review, or link to the employee page. |
| FIN-02 | The Finance custody lookup gives 403 (needs `audit.read`). | Accept `audit.read.financial` on both custody routes. Update the SRS rows. |
| HR-05 | The seed has no vacant desk. The joiner desk step cannot run. | Seed extra desks on each floor. |

### Minor and cosmetic (short list)

- Approvals: the banner uses the 4-day threshold, not 2 days (MGR-03). The dialog text is wrong for the lead (MGR-04).
- Requests: request types have no form fields (EMP-05). My items has no Return button (EMP-06). The IT waiting list shows a return that IT cannot fulfil (EMP-07). A DAMAGED receipt raises no alert (EMP-08). A reservation shows WAITING while pool laptops are free (EMP-14).
- Finance: the book value total includes disposed and lost assets (FIN-04). The disposal report has no gain or loss (FIN-05). License spend by department differs from the total by PKR 92.40 (FIN-07).
- HR: the write-off does not close the MISSING line (HR-03). HR cannot try the clear action (HR-04). The contract notice waits for the daily job (HR-06). A JOINER event overwrites `joinedAt` (HR-07). A user can start a leaver event for itself (HR-11). A new user gets no manager (HR-13).
- IT: the loan pool lists an asset that needs a wipe (IT-04). The warranty alert covers RETIRED assets (IT-05). IT gets 403 on license history (IT-06).
- Store: the low-stock link does not filter the item (STORE-05). A manual issue has no recipient (STORE-06). Rejected units need no reason (STORE-07). Three quotes can come from one vendor (STORE-08). The Withholding tab shows for Store but the API refuses it (STORE-09).
- System Admin: the fallback approver is not checked for `requests.approve` (SYS-02). Unlock does not clear the sign-in throttle (SYS-03). One admin can empty a system role or turn off the two-person rule (SYS-05, SYS-06). The status page shows "Unavailable" for backup, disk and migrations (SYS-07).
- Screens: touch targets under 44 px on a phone (EMP-03). Admin screens open by URL for an employee but show no data (EMP-04). Some pages call an API that returns 403 (EMP-12, MGR-05, CEO-09). The 403 body lists permission codes (EMP-10).
- Reports: IT cannot open R35 (CEO-04). System Admin sees extra reports and R6 is listed twice (CEO-05). Dashboard cache lags by up to 60 seconds (CEO-03).
- Other: see the role reports for the cosmetic items.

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
