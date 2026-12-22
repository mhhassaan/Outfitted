# User acceptance test script

Run on the demo or a staging server with `SEED_MODE=small` or `full` (demo logins in the README; all use the shared demo password). Tick each step and write the date and tester at the bottom. It checks the main business flows end to end; the Ref column names the SRS acceptance case where one maps directly. The SRS acceptance cases (section 8) remain the full list. A step passes only if you see exactly what the "Expect" column says.

| # | Sign in as | Do | Expect | Ref |
| --- | --- | --- | --- | --- |
| 1 | any demo user | Sign in with the wrong password 3 times, then the right one | Generic error on the wrong ones; right one signs in; no hint which part was wrong |  |
| 2 | employee | Open Waiting for me, My items | Only own items; no costs; no role or permission text on the home page |  |
| 3 | employee | Requests → New → monitor request, send | Request is Pending with the line manager as approver |  |
| 4 | manager | Approvals → open it, Reject with 5 characters, then 10 | 5 characters refused; 10 accepted; requester sees the reason |  |
| 5 | employee | Send the request again; manager approves | Status moves to approved, then appears in IT's Request queue |  |
| 6 | IT | Request queue → fulfil with an in-stock monitor | Asset assigned; employee gets an acknowledge task and a notice |  |
| 7 | employee | My items → Acknowledge | Acknowledged; the audit log has the assignment and the acknowledgement |  |
| 8 | IT | Assets → New asset; Print labels; open `/scan` on a phone and scan | Tag OFT-…; the QR opens the asset page on the deployed address |  |
| 9 | IT | Assets → Audits: audit a room, scan all but one | The missing asset is listed in the difference |  |
| 10 | IT | Licenses → assign the last free seat; try one more | Second attempt refused with a clear no-free-seat message |  |
| 11 | employee / IT | Reserve a pool laptop, collect, return late | Overdue ladder notices; IT can confirm a loss at +14 days |  |
| 12 | employee | Report a fault on an item | IT sees a ticket; repair and close with cost |  |
| 13 | manager (head) | Approve a purchase of PKR 90,000, then one of PKR 150,000 | First needs only the head; second also needs Finance |  |
| 14 | Admin/store | Receive part of an order; short-close | Order shows part received; short-close needs the right approval |  |
| 15 | Finance | Approve a disposal; run the asset register report with cost | Disposal needs a data wipe record before it completes; report shows book value |  |
| 16 | HR | Start a leaver with 2 items; mark one returned, one missing | Returned asset goes back through the return rules; missing opens a write-off for approval |  |
| 17 | manager | Approve the write-off; Finance approves | Asset LOST after the last approval |  |
| 18 | manager | Leave an approval pending past the escalation days (use Settings → Jobs → Run now, with the date moved) | Banner appears for the approver; step escalates | AC-73 |
| 19 | system admin | Settings → Users → Change roles: give someone SYSTEM_ADMIN | Change waits for a second administrator; a different admin confirms it |  |
| 20 | system admin | Audit log → Verify | Chain intact |  |
| 21 | CEO (Super Admin) | Dashboard → Override an approval with a reason | Skipped steps marked as skipped by override; audit row exists |  |
| 22 | system admin | Settings → Status | Backup age, disk, last run of every job shown | AC-81 |
| 23 | server admin | `scripts/ops/backup.sh`, then `scripts/ops/restore.sh` on the dump | Restore drill OK, audit chain checks clean | NFR-BAK-04 |

Result: passed ___ of 23. Failed steps and notes:

Tester ______________ Date ____________ Version (git commit) ____________
