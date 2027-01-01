# Demo script

This script shows Outfitted IMS in about 35 minutes. It follows the [user stories](user-stories.md). Each act is one story of one person. The last act shows the audit trail, which is the most important feature.

## Before the demo

1. Use a disposable database with the demo seed. Set `NODE_ENV=demo` and `SEED_MODE=full`. See the [README](../README.md).
2. Start the API and the web app. Open http://localhost:3000.
3. Set `PUBLIC_WEB_URL` to the address that the phone can reach. The QR labels use this address.
4. Make one browser profile for each person. You can also use private windows. Sign in to each one before the demo. Each login uses the password `Demo#2026!`.

| Window | Login | Use in act |
| --- | --- | --- |
| A | `employee@outfitted.demo` | 1, 2, 3 |
| B | `lead@outfitted.demo` | 2, 3 |
| C | `it@outfitted.demo` | 2, 3, 4 |
| D | `store@outfitted.demo` | 5 |
| E | `finance.head@outfitted.demo` | 5, 6 |
| F | `hr@outfitted.demo` | 7 |
| G | `ceo@outfitted.demo` | 8, 9 |
| H | `sysadmin@outfitted.demo` | 9 |

5. Keep a phone with a printed label or a label on a second screen for act 3.
6. Do a dry run. If the data is dirty, reset it. Use the demo reset in Settings as `sysadmin@outfitted.demo`. Type `RESET DEMO` to confirm. The reset deletes all data, seeds again and checks the audit chain. Sign in again after the reset.

## Do not show

- Email delivery. Email is out of scope for now. The system shows notices in the app only.
- Anything that you did not rehearse. If a step fails, say "this is a demo database" and go to the next act. Then read the "If something fails" section.

## Opening (2 minutes)

Say:

- "Outfitted IMS manages all office equipment for 150 people in one building with 3 floors."
- "It covers IT equipment, office assets, stationery, pantry stock, software licenses, purchases, repairs and disposal."
- "Each action goes to an audit log that nobody can edit. I show this at the end."

Open the dashboard as `ceo@outfitted.demo` (window G). Show the live figures. Do not explain them yet.

---

## Act 1. An employee asks for equipment (4 minutes)

**Story:** US-EMP-01, US-EMP-02, US-EMP-03.

1. In window A, open **My items**. Show that the page lists only the items of this person. It shows no costs.
2. Open **Requests → New request**. Choose a type, for example a new monitor. Show that the form has few fields.
3. Send the request. Show the status **Pending** and the line manager as the approver.
4. Open the request. Show the time line and the approval steps.

Say: "Before this system, people sent informal messages to IT. Now each request has an owner, a status and a history."

## Act 2. A manager decides, and IT fulfils (5 minutes)

**Story:** US-MGR-01, US-MGR-02, US-AST-04, US-EMP-04.

1. In window B, open **Approvals**. Open the request.
2. Press **Reject** and write "no" in the reason. The system refuses the short reason. Then write a real reason of 10 characters or more and reject it. Show the reason in window A.
3. In window A, send the request again. In window B, approve it.
4. In window C, open **Fulfilment**. Show the request in the queue. Issue the line with an asset that is in stock.
5. In window A, open **My items**. Press **Acknowledge** on the new item.

Say: "Nobody can approve their own request. The system does not allow it."

## Act 3. Scan a QR label (3 minutes)

**Story:** US-AST-01, US-AST-02, US-AST-05.

1. In window C, open **Assets**. Open the asset of act 2. Show its tag `OFT-...`, its owner and its history.
2. Open **Assets → Labels**. Show the QR label.
3. Open **Scan** on the phone. Scan the label. The asset page opens.
4. Optional: open an **Audit** of a room. Scan all items but one. Show the difference list with the missing item.

Say: "Anybody with a phone can find the owner of an item in seconds."

## Act 4. A fault, a repair and a license (4 minutes)

**Story:** US-EMP-05, US-AST-06, US-AST-07, US-AST-09.

1. In window A, open the item. Press **Report a fault**. Write the problem.
2. In window C, open the ticket. Move it to in progress. Close it with a parts cost and a labour cost.
3. Show the warranty flag and the repair history on the asset page.
4. Open **Licenses**. Open a product with one free seat. Assign the seat. Try to assign one more. Show the clear message that no seat is free.

Say: "Each repair has a cost. The system warns when a repair costs more than the item is worth."

## Act 5. Stock, purchase and receiving (6 minutes)

**Story:** US-STK-01, US-STK-02, US-STK-03, US-STK-05, US-STK-06, US-FIN-01.

1. In window D, open **Stock**. Show the quantity and reorder level of each item. Open the low-stock notice.
2. Open **Stock → Bulk issue**. Send tea or other pantry items to one floor. Show the movement history.
3. Start a **purchase request** from the low-stock notice. Add the vendor quotes. Show that a purchase of PKR 100,000 or more needs three quotes or a written exception.
4. Submit the request. In window E (Finance head), open **Approvals**. Show the saved approval chain. Approve it.
5. In window D, make a **purchase order**. Issue it. Open **Receive**. Receive only a part of the goods.
6. Show that new assets get a tag and that the stock level goes up by itself. Show the order status "part received".

Say: "A purchase of PKR 90,000 needs only the department head. A purchase of PKR 150,000 also needs Finance. The seed has a PKR 500,000 case and a PKR 650,000 case for the top approval band."

## Act 6. Disposal and book value (3 minutes)

**Story:** US-FIN-02, US-FIN-03.

1. In window E, open **Reports**. Open the asset register with cost. Show the book value of an asset.
2. Open **Disposals**. Open the proposal in the seed that waits for approval.
3. Show that the asset keeps its status but has a pending flag. The system will not assign it.
4. Show a completed disposal with its data-wipe record and its certificate. Try to edit it. The system gives no edit action.

Say: "Finance sees the cost and the book value. Employees do not see them."

## Act 7. A leaver and a mover (4 minutes)

**Story:** US-HR-02, US-HR-03.

1. In window F (HR), open **People → Employees**. Open `leaver@outfitted.demo`.
2. Open the leaver form. Show the checklist of items, license seats and open work.
3. Show that the system blocks clearance while an item is not returned.
4. Open `mover@outfitted.demo`. Show the mover event, the new kit and the new manager from the effective date.

Say: "HR starts the process. The system makes sure that nothing leaves the building with the person."

## Act 8. The CEO overrides an approval (2 minutes)

**Story:** US-CEO-01, US-CEO-02, US-AUD-06.

1. In window G, open the **Dashboard**. Show the waiting approvals.
2. Open a pending request. Press **Override**. Write a reason of 10 characters or more.
3. Show that the later steps are marked "skipped by override". Show the new override row on the request history.

Say: "The CEO can unblock work, but the override is public. It always has a reason and a name."

---

## Act 9. The audit trail (6 minutes)

This is the most important part of the demo. Take your time.

**Story:** US-AUD-01 to US-AUD-07.

1. In window H (System Admin), open **Audit**. Show the list. Say: "Each row shows who, what, when and why."
2. Filter by the actor of act 8, `ceo@outfitted.demo`. Open the override row. Show the reason and the values before and after.
3. Open **Audit → Custody**. Choose the asset of act 2 and a date. Show who held it on that date. Choose a person and a date. Show what that person held.
4. Open an asset page. Show the history tab. It lists each owner and each status change.
5. Open **Audit → Verify**. Press **Verify**. Show the result "intact", the number of rows checked and the time.
6. Show the denied attempts. Sign in as `employee@outfitted.demo`. Open a settings page. The page says "You do not have access. Ask your admin." Then look for this attempt in the audit log.
7. Show the two-person rule. As `sysadmin@outfitted.demo`, open **Settings → Users** and propose a System Admin grant. The change waits. A second admin must confirm it.
8. Show that the database also protects the log. In a terminal, connect as the application role and try to change a row:

```bash
psql "$DATABASE_URL" -c "UPDATE audit_logs SET actor_name = 'x' WHERE sequence = 1;"
```

   The database refuses the change. The error says that `audit_logs` is append-only.
9. Run the chain check from the command line:

```bash
npm run audit-verify -w @outfitted/api
```

   The exit code is 0 when the chain is intact.

Say: "The audit log has a hash chain. Each row holds the hash of the row before it. A change to an old row breaks the chain, and the nightly job finds it. The application role cannot update or delete a row."

---

## Closing (1 minute)

Say:

- "Everything that we showed uses configurable data. Management adds categories, custom fields, kits, request types, limits and approval rules in Settings. No developer is necessary."
- "The system has role-based screens, a job scheduler, reports with CSV export and a phone-friendly layout."
- "The system has a full set of automated tests and a UAT script for the customer."

Open **Settings** in window H. Show the lists of kits, approval rules and request types. Then stop.

## Questions that people ask

| Question | Answer |
| --- | --- |
| Can an admin delete an audit row? | No. No API edits or deletes audit rows. The database also refuses it. |
| Can somebody act as another user? | No. The system has no impersonation. |
| What about a salary deduction for a lost item? | The system never calculates or records one. |
| Does it send email? | Not now. Email is out of scope. The system shows notices in the app. |
| Can we change an approval rule? | Yes, in Settings. Requests that are already pending keep their saved chain. |
| What does the system cost to run? | One PostgreSQL database, one API process and one web process. See the [deployment guide](ops/deployment-guide.md). |

## If something fails

- **A screen is slow.** Wait for it. Do not click again. Neon cloud databases are slow when they wake up.
- **The seed data is dirty.** Use the demo reset. Sign in again after the reset.
- **The phone cannot open the QR link.** Check `PUBLIC_WEB_URL`. Use the scan page on the laptop instead.
- **The audit check shows a broken chain.** Stop the demo. Do not reset. Run `npm run audit-verify -w @outfitted/api` and read the first broken row. This is a real problem.
- **A button does not exist.** Go to the next act. Tell the audience that the step is in the [UAT script](ops/uat-script.md).

## Rehearsal checklist

- [ ] The database has the demo seed and the audit check says "intact".
- [ ] All eight windows are signed in.
- [ ] The phone opens the QR link.
- [ ] You tried acts 1 to 9 one time without a stop.
- [ ] You know the time of each act. The total is about 35 minutes.
