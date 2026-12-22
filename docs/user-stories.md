# User stories

This document lists the needs of each user role of Outfitted IMS. It uses the format "As a ... I want ... so that ...". Each story has acceptance criteria. The criteria say when the story is complete. Each story also names the SRS requirements that it comes from. See [`Outfitted-IMS-SRS-v1.3.md`](Outfitted-IMS-SRS-v1.3.md).

- The [demo script](demo-script.md) shows these stories in the running system.
- The [UAT script](ops/uat-script.md) tests the main flows step by step.
- The [role guides](guides/README.md) tell each user how to do the work.

## How to read a story

- **ID.** Each story has an ID, for example `US-REQ-02`. The letters show the module.
- **Role.** The role names are the eight system roles: Employee, Manager, HR, IT Asset Manager, Admin and Store, Finance, System Admin and Super Admin. The CEO has the Super Admin role.
- **Criteria.** Each criterion uses "Given, When, Then". Each one can be tested in the system.
- **SRS.** The last line of each story lists the SRS requirement numbers.

## Roles in this document

| Role | Demo login | Short description |
| --- | --- | --- |
| Employee | `employee@outfitted.demo` | Holds equipment. Asks for items. Reports faults. |
| Manager | `lead@outfitted.demo` | Approves the requests of the team. Department heads also approve purchases. |
| HR | `hr@outfitted.demo` | Starts joiner, mover and leaver events. |
| IT Asset Manager | `it@outfitted.demo` | Keeps the asset register. Fulfils requests. Repairs and licenses. |
| Admin and Store | `store@outfitted.demo` | Keeps stock. Makes purchase orders. Receives goods. |
| Finance | `finance.head@outfitted.demo` | Approves large purchases and disposals. Reads cost reports. |
| System Admin | `sysadmin@outfitted.demo` | Keeps the system running. Manages users and settings. |
| Super Admin (CEO) | `ceo@outfitted.demo` | Sees everything. Can override an approval, with a reason. |

All demo accounts use the password `Demo#2026!`.

---

## 1. Accountability and audit trail

This is the most important feature of the system. The system writes each change to an audit log that cannot be edited. The log uses a hash chain, so a change to an old row shows at once.

### US-AUD-01 See who did what and when
**As a** Super Admin, **I want** to search the audit log by person, record type and date, **so that** I can find who made a change.

- Given the audit log has rows, when I filter by an actor and a date range, then the list shows only the matching rows with the actor, time and action.
- Given I open a row, when the row has a reason, then I can read the reason and the values before and after the change.
- Given I filter the list, when I export it, then the system writes a CSV file and also records the export in the log.

SRS: FR-AUD-001, FR-AUD-007, FR-AUD-011, FR-AUD-030

### US-AUD-02 Prove that nobody changed the log
**As a** System Admin, **I want** to check the whole audit chain with one button, **so that** I can show an auditor that the log is intact.

- Given the log is unchanged, when I press Verify, then the screen shows "intact" with the last checked row number and the time.
- Given somebody changed or deleted a row on the database, when I press Verify, then the screen shows the first broken row.
- Given the system runs, when it is 03:00 in Karachi, then the job `audit-verify` checks the chain by itself.

SRS: FR-AUD-003, FR-AUD-012, FR-AUD-021, FR-AUD-033, FR-AUD-037

### US-AUD-03 See the history of one record
**As an** IT Asset Manager, **I want** the history of one asset on its own page, **so that** I can see each owner, status change and repair without a search.

- Given I open an asset, when I open the history tab, then I see each event in time order with the person who did it.
- Given an asset changed owner, when I look at the history, then I see each handover with its condition and its acknowledgement.

SRS: FR-AST-007, FR-AST-008, FR-AUD-008

### US-AUD-04 Know who held an asset on a date
**As a** Finance officer, **I want** to ask who held asset X on date D, **so that** I can settle a loss or a dispute.

- Given an asset with past owners, when I enter a date, then the system shows the person who held the asset on that date.
- Given a person, when I enter a date, then the system shows what that person held on that date.

SRS: FR-AUD-024

### US-AUD-05 See everything one person did
**As a** Super Admin, **I want** a report of all actions of one user, **so that** I can review the work of a person.

- Given a user, when I open their activity, then I see every action of that user with filters for date and action type.

SRS: FR-AUD-023

### US-AUD-06 Make people give reasons
**As a** Super Admin, **I want** the system to ask for a written reason on sensitive actions, **so that** each important decision has an explanation.

- Given an approver rejects a request, when the reason has fewer than 10 characters, then the system refuses the action.
- Given I override an approval, when I save, then the reason is stored on the approval and in the audit log.
- Given a person has no permission for an action, when the person tries it, then the system refuses it and writes a denied-attempt row.

SRS: FR-REQ-014, FR-REQ-038, FR-AUD-013, FR-AUD-034

### US-AUD-07 Stop one person from approving their own work
**As an** auditor, **I want** a person to be unable to approve their own request, **so that** two different people always control each step.

- Given I am the requester, when I open my request in the approval list, then I cannot approve or reject it.
- Given a change gives the System Admin role to a person, when one admin proposes it, then the change waits until a second admin confirms it.
- Given any user, when the user wants to act as another user, then the system has no way to do it.

SRS: FR-REQ-043, FR-AUD-025, FR-AUD-026, FR-AUD-032, FR-CFG-032

---

## 2. Employee

### US-EMP-01 See what I hold
**As an** employee, **I want** one page that lists my equipment, loans and software seats, **so that** I know what I am responsible for.

- Given I sign in, when I open My items, then I see only my own items, with no cost.
- Given IT gave me an item, when I open My items, then the item shows "acknowledge".

SRS: FR-ASG-008, FR-AST-014

### US-EMP-02 Ask for equipment in under a minute
**As an** employee, **I want** to ask for a new item with a short form, **so that** I do not need to send informal messages to IT.

- Given I open Requests, when I choose a type, such as "New monitor", then the form shows only the questions of that type.
- Given I send the request, when the system saves it, then the status is Pending and the line manager is the approver.
- Given I changed my mind, when the request is still pending, then I can cancel it.

SRS: FR-REQ-001, FR-REQ-002, FR-REQ-003, FR-REQ-006

### US-EMP-03 Follow my request
**As an** employee, **I want** to see the status and the approval steps of my request, **so that** I know who must act next.

- Given a request, when I open it, then I see a time line, the approval steps and the comments.
- Given an approver rejects it, when I open it, then I see the written reason.

SRS: FR-REQ-007, FR-REQ-030

### US-EMP-04 Confirm that I received an item
**As an** employee, **I want** to confirm a handover, **so that** the record shows that I have the item and its condition.

- Given IT assigned an item to me, when I press Acknowledge, then the system records the time and my name.
- Given the item is damaged or wrong, when I acknowledge, then I can write the problem.

SRS: FR-ASG-006

### US-EMP-05 Report a fault
**As an** employee, **I want** to report a fault on my item, **so that** IT can repair it.

- Given I hold an item, when I report a fault with a description, then the system opens a maintenance ticket.
- Given a ticket is open for the item, when I report the same fault again, then the system refuses a second open ticket.
- Given the ticket changes status, when it changes, then I get a notice.

SRS: FR-MNT-001, FR-MNT-002, FR-MNT-003, FR-MNT-013

### US-EMP-06 Return or replace an item
**As an** employee, **I want** to start a return, **so that** IT takes the item back and my name leaves the record.

- Given I hold an item, when I start a return, then IT sees a return task.
- Given IT inspects the item, when it is good, then the item goes back to stock and my assignment closes.

SRS: FR-ASG-020, FR-ASG-021, FR-ASG-022

### US-EMP-07 Borrow a pool laptop
**As an** employee, **I want** to reserve a shared laptop for some days, **so that** I can work away from my desk.

- Given a pool laptop is free, when I reserve it, then the system holds it for my dates.
- Given I keep the laptop after the due date, when one working day has passed, then I get a reminder. When it is late more, my manager also gets a notice.

SRS: FR-ASG-010, FR-ASG-011, FR-ASG-013, FR-ASG-017

### US-EMP-08 Report a lost item
**As an** employee, **I want** to report a lost item, **so that** the company can start the correct process.

- Given I hold an item, when I report it lost, then my manager and Finance must approve a write-off.
- Given I have two losses in a short time, when the second one is approved, then HR gets a review task.
- The system never calculates or records a salary deduction.

SRS: FR-ASG-026, FR-ASG-027, FR-DSP-017

### US-EMP-09 Choose my notices
**As an** employee, **I want** to choose which notices I get, **so that** I see only what is useful.

- Given I open my profile, when I turn off a notice type, then the system does not send that type to me again.
- Given I change my password in my profile, when I finish, then my other sessions can end.

SRS: FR-NTF-017, FR-AUTH-001, FR-AUTH-002

---

## 3. Manager

### US-MGR-01 Decide requests on one screen
**As a** manager, **I want** one list of the requests that wait for me, **so that** the requests do not wait.

- Given requests wait for me, when I open Approvals, then I see each request with the requester, item and cost.
- Given I open a request, when I approve it, then the next step starts, or the request becomes Approved if it was the last step.
- Given two approvers decide the same step at the same time, then the system accepts the first decision and refuses the second one.

SRS: FR-REQ-012, FR-REQ-013, FR-REQ-015, FR-REQ-025

### US-MGR-02 Give a reason when I reject
**As a** manager, **I want** to write why I reject a request, **so that** the employee understands.

- Given I reject a request, when my reason has fewer than 10 characters, then the system refuses it.
- Given I give a good reason, when I save, then the requester sees the reason.

SRS: FR-REQ-014

### US-MGR-03 Pass my approvals to a delegate
**As a** manager, **I want** to name a delegate for the days that I am away, **so that** approvals do not stop.

- Given I set a delegation with dates, when a request comes in those dates, then my delegate can decide it.
- Given a delegate decides, when I read the log, then I see both the delegate and me.
- Given the delegate is the requester, then the system refuses the delegation.

SRS: FR-REQ-016, FR-REQ-017, FR-REQ-018, FR-AUD-006

### US-MGR-04 Know when an approval is late
**As a** manager, **I want** a reminder and a banner when an approval waits too long, **so that** I act in time.

- Given a step is pending for 2 working days, when the job runs, then I get a reminder.
- Given a step waits longer, then the step escalates to the next approver.
- Given I have a pending approval, when I open any page, then a banner tells me.

SRS: FR-REQ-019, FR-REQ-020, FR-NTF-009, FR-NTF-022

### US-MGR-05 See the equipment of my team
**As a** manager, **I want** to see what my team members hold, **so that** I know the cost and the risk of each person.

- Given I manage a team, when I open the team view, then I see the requests and items of my team only.

SRS: FR-REQ-026, FR-MNT-015

### US-MGR-06 Approve a department purchase
**As a** department head, **I want** to approve a purchase up to my limit, **so that** small purchases do not wait for Finance.

- Given a purchase of PKR 90,000, when I approve it, then no more steps follow.
- Given a purchase of PKR 150,000, when I approve it, then Finance must also approve it.

SRS: FR-PUR-003, FR-REQ-008, FR-CFG-015

---

## 4. HR

### US-HR-01 Start a new employee with the right kit
**As an** HR officer, **I want** to add a joiner and choose a desk, **so that** the new person has equipment on the first day.

- Given I add a joiner with a department and role, when I save, then the system picks the kit for that department and role.
- Given the kit is pre-approved, when the event starts, then the system makes a pre-approved request with no extra approvals.
- Given I choose a desk, then the desk shows the floor of the person.

SRS: FR-ASG-028, FR-ASG-029, FR-ASG-030, FR-CFG-021, FR-REQ-032

### US-HR-02 Collect everything when a person leaves
**As an** HR officer, **I want** a checklist for each leaver, **so that** the company gets all items back.

- Given I start a leaver event with a last working day, when I save, then the system lists every item, seat and open task of the person.
- Given an item is not returned, when I try to clear the leaver, then the system blocks the clearance.
- Given an item is missing, then the system starts a write-off for approval.
- Given the last day passes, then the person becomes inactive and the software seats come back.

SRS: FR-ASG-031, FR-ASG-032, FR-ASG-033, FR-ASG-035, FR-ASG-047, FR-LIC-009

### US-HR-03 Move a person to another team
**As an** HR officer, **I want** to record a move to a new department or floor, **so that** the equipment and approvers change on the correct day.

- Given I record a mover event with an effective date, when the date comes, then the manager and the kit change.
- Given the person has desk items, then the desk items stay at the desk.
- Given requests are pending, then the approvals that already exist stay valid.

SRS: FR-ASG-037, FR-ASG-038, FR-ASG-039, FR-ASG-040, FR-ASG-041

### US-HR-04 Reassign the work of a leaver
**As an** HR officer, **I want** to give the work of a leaver to another person, **so that** open approvals, tickets and loans have an owner.

- Given a leaver has open work, when I reassign it, then the new person sees it.
- Given I do not reassign it, then the system does not complete the event.

SRS: FR-ASG-045, FR-ASG-046

### US-HR-05 Know when a contract ends
**As an** HR officer, **I want** a notice before a contract ends, **so that** I can plan the return of equipment.

- Given an intern or contractor has an end date, when the date is near, then I get a notice.

SRS: FR-NTF-024, FR-NTF-025

---

## 5. IT Asset Manager

### US-AST-01 Add an asset with a QR tag
**As an** IT asset manager, **I want** each new asset to get a unique tag and a QR label, **so that** I can find it in seconds.

- Given I make an asset, when I save it, then the system gives it a tag `OFT-<PREFIX>-<5 digits>`.
- Given a duplicate serial number for the same model, then the system refuses it.
- Given I print the label, then the QR code opens the asset page on the public address of the system.

SRS: FR-AST-001, FR-AST-002, FR-AST-003, FR-AST-015, FR-AST-030

### US-AST-02 Scan to find the owner
**As an** IT asset manager, **I want** to scan the QR label with a phone, **so that** I see the owner and the history at once.

- Given I open the scan page, when I scan a label, then the system opens the asset.
- Given I am not signed in, then the system asks me to sign in and then opens the same asset.

SRS: FR-AST-016, FR-AST-017, FR-AST-031

### US-AST-03 Hand out an asset
**As an** IT asset manager, **I want** to assign a stock item to a person, **so that** the record shows who holds it.

- Given an asset is in stock, when I assign it, then the status changes to Assigned and the holder gets an acknowledge task.
- Given an asset is not in stock, then the system refuses the assignment.
- Given an asset has a disposal pending, then the system refuses the assignment.

SRS: FR-ASG-001, FR-ASG-002, FR-ASG-003, FR-ASG-006, FR-DSP-014

### US-AST-04 Fulfil an approved request
**As an** IT asset manager, **I want** a queue of approved requests, **so that** I can issue each line.

- Given a request is approved, when I open the queue, then I see it with each line.
- Given I issue a line, then the asset is assigned to the requester and the line is complete.
- Given I cannot fill a line, then I can cancel that one line with a note.

SRS: FR-REQ-027, FR-REQ-028, FR-REQ-029, FR-ASG-030

### US-AST-05 Check the register against the floor
**As an** IT asset manager, **I want** to audit a room by scanning its items, **so that** I find missing assets.

- Given I open an audit for a room, when I scan all items but one, then the difference lists the missing item.
- Given the audit ends, then the system shows the accuracy of the register.

SRS: FR-AST-022, FR-AST-023

### US-AST-06 Run the repair process
**As an** IT asset manager, **I want** to move a ticket from open to closed with costs, **so that** each repair has a record.

- Given a ticket, when I choose in-house or vendor repair, then the status follows the allowed steps only.
- Given the ticket closes, then the system records the parts cost and labour cost.
- Given the asset is under warranty, then the ticket shows it.
- Given I issue a loaner, then the loaner goes back to stock when the ticket closes.

SRS: FR-MNT-004, FR-MNT-005, FR-MNT-006, FR-MNT-007, FR-MNT-008, FR-MNT-009

### US-AST-07 Repair or replace
**As an** IT asset manager, **I want** a hint when the repair cost is near the book value, **so that** I do not repair an item that is not worth it.

- Given the repair costs of an asset pass the set share of its book value, when I open the asset, then it shows a replace hint and a button to propose a disposal.

SRS: FR-MNT-011, FR-MNT-012, FR-AST-025

### US-AST-08 Keep equipment on a schedule
**As an** IT asset manager, **I want** preventive tickets on a schedule, **so that** AC units and other equipment get regular service.

- Given a schedule, when the due date comes, then the system opens a preventive ticket. It does not open a second ticket for the same date.

SRS: FR-MNT-017, FR-MNT-018, FR-MNT-019

### US-AST-09 Control software seats
**As an** IT asset manager, **I want** to assign licence seats to people, **so that** the company does not buy too many or use too many.

- Given a license has a free seat, when I assign it, then the seat count changes.
- Given no seat is free, when I try, then the system refuses with a clear message.
- Given a person already has a seat of the license, then the system refuses a second one.

SRS: FR-LIC-004, FR-LIC-005, FR-LIC-006, FR-LIC-011

### US-AST-10 Reclaim unused seats
**As an** IT asset manager, **I want** a list of seats that nobody uses, **so that** I can save money.

- Given seats show no use for a long time, when I open the reclaim list, then I see them with the monthly cost.
- Given I send a reclaim notice, then the holder can keep or release the seat.

SRS: FR-LIC-019, FR-LIC-023, FR-LIC-024, FR-LIC-025

### US-AST-11 Never miss a renewal or warranty end
**As an** IT asset manager, **I want** alerts 30 days and 7 days before a renewal or a warranty end, **so that** nothing expires by surprise.

- Given a license renews in 30 days, when the daily job runs, then the owner gets a notice.
- Given a warranty ends in 30 days, when the daily job runs, then IT gets a notice.

SRS: FR-LIC-014, FR-NTF-006, FR-NTF-007, FR-AST-026

### US-AST-12 Run a loan desk
**As an** IT asset manager, **I want** to check out and check in pool assets, **so that** shared laptops have a clear owner at all times.

- Given a reservation, when I check out the laptop, then the borrower is accountable until check-in.
- Given a laptop is late for 14 days, then I can confirm a loss and the write-off starts.
- Given a laptop returns, then the system offers it to the next person in the queue.

SRS: FR-ASG-014, FR-ASG-016, FR-ASG-017, FR-ASG-019, FR-ASG-048

---

## 6. Admin and Store

### US-STK-01 Know my stock at all times
**As a** store keeper, **I want** the stock of each item in each store and pantry, **so that** I know what to buy.

- Given stock locations, when I open Stock, then I see the quantity, the reorder level and the average cost.
- Given I issue the last unit twice at the same time, then the system issues one and refuses the other. Stock never goes below zero.

SRS: FR-STK-001, FR-STK-002, FR-STK-004, FR-STK-005, FR-STK-020, FR-STK-022

### US-STK-02 Get a warning when stock is low
**As a** store keeper, **I want** an alert when an item passes its reorder level, **so that** I can buy in time.

- Given the quantity falls below the reorder level, then I get one low-stock notice.
- Given I open the notice, then I can start a purchase request from it.

SRS: FR-STK-011, FR-STK-012, FR-STK-013, FR-NTF-005, FR-PUR-016

### US-STK-03 Serve the pantry of each floor
**As a** store keeper, **I want** to issue tea and other pantry items to a floor in bulk, **so that** the office boy can serve the floor.

- Given the central store has stock, when I bulk issue to a floor pantry, then the store quantity falls and the pantry quantity rises.
- Given the pantry has unused items, then I can return them to the store.
- Given I open pantry usage, then I see the use of each floor.

SRS: FR-STK-008, FR-STK-009, FR-STK-010, FR-STK-026

### US-STK-04 Count the stock and fix the difference
**As a** store keeper, **I want** to count a location and post the difference, **so that** the book quantity matches the shelf.

- Given a stock count, when I enter counted quantities, then the system shows the variance for each line.
- Given the adjustment has a high value, then it waits for approval before it changes stock.
- Given I post an adjustment, then I must choose a reason.

SRS: FR-STK-014, FR-STK-015, FR-STK-017, FR-STK-018, FR-STK-019

### US-STK-05 Buy with three quotes
**As a** store keeper, **I want** to attach vendor quotes to a purchase request, **so that** the company buys at a fair price.

- Given a purchase of PKR 100,000 or more, when I submit it, then the system needs three quotes or a written exception.
- Given the request has IT lines, then the CTO is also an approver.

SRS: FR-PUR-001, FR-PUR-003, FR-PUR-004, FR-PUR-026

### US-STK-06 Order and receive goods
**As a** store keeper, **I want** to make a purchase order and receive goods against it, **so that** the stock and the register update by themselves.

- Given an approved purchase, when I issue a purchase order, then the vendor and the price are checked against a tolerance.
- Given I receive goods, then accepted assets get tags and consumables go to stock in one step.
- Given I receive only a part, then the order shows "part received".
- Given a receipt was wrong and nobody used the goods, then I can reverse it.

SRS: FR-PUR-006, FR-PUR-008, FR-PUR-009, FR-PUR-010, FR-PUR-013, FR-PUR-021

### US-STK-07 Return bad goods to a vendor
**As a** store keeper, **I want** to reject damaged goods and follow the return, **so that** the company does not pay for them.

- Given I reject units on a receipt, then the system opens a vendor return.
- Given the vendor return, then I follow it from open to sent to closed.

SRS: FR-PUR-022, FR-PUR-023

---

## 7. Finance

### US-FIN-01 Approve large purchases
**As a** finance head, **I want** to approve a purchase above the department limit, **so that** large spend has a second control.

- Given a purchase of PKR 150,000, when the department head approves, then it comes to me.
- Given a purchase at the top band of PKR 500,000 or more, then the executive step also applies.
- Given a PO price is above the tolerance, then the order needs a new approval.

SRS: FR-PUR-003, FR-PUR-008, FR-REQ-008, FR-CFG-015

### US-FIN-02 Control disposals and write-offs
**As a** finance head, **I want** to approve each disposal and write-off, **so that** the books show the true value.

- Given a disposal is proposed, then the asset keeps its status and shows a pending flag.
- Given the asset holds data, then the disposal cannot complete without a data-wipe record.
- Given a scrap or donation, then the disposal needs a certificate or receipt.
- Given a disposal is completed, then nobody can edit it.

SRS: FR-DSP-001, FR-DSP-002, FR-DSP-005, FR-DSP-006, FR-DSP-009, FR-DSP-012

### US-FIN-03 See depreciation and book value
**As a** finance head, **I want** the book value of each asset every month, **so that** the books are correct.

- Given an asset with a cost and a useful life, when I open it, then I see the monthly depreciation and the book value.
- Given a month ends, then the monthly close freezes the figures. A second run does not change them.

SRS: FR-AST-009, FR-AST-010, FR-AST-011, FR-RPT-005, FR-RPT-009

### US-FIN-04 See spend by vendor, category and department
**As a** finance head, **I want** spend reports for the financial year, **so that** I can control the budget.

- Given a year from July to June, when I open the spend report, then I see spend by vendor and category.
- Given I want the data in a sheet, when I export, then I get a CSV file.

SRS: FR-PUR-015, FR-RPT-003, FR-RPT-004, FR-RPT-014

### US-FIN-05 Find waste in software
**As a** finance head, **I want** the monthly cost of each license and its unused seats, **so that** the company stops paying for seats that nobody uses.

- Given licenses, when I open the report, then I see the cost for each license, category and department and the unused seat share.

SRS: FR-LIC-018, FR-LIC-019, FR-RPT-012

### US-FIN-06 Hide costs from other roles
**As a** finance head, **I want** cost columns to stay hidden from people who do not need them, **so that** price data stays private.

- Given a user without the cost permission, when the user opens an asset report, then the cost columns are not shown.

SRS: FR-RPT-007, FR-STK-025

---

## 8. System Admin

### US-SYS-01 Make everything configurable
**As a** System Admin, **I want** to add categories, custom fields, kits, request types, limits and approval rules in Settings, **so that** a change does not need a developer.

- Given I add a category or a custom field, when I save, then the forms show it at once.
- Given I change an approval rule, then the system keeps the saved chain of requests that are already pending.
- Given I save a setting, then the audit log keeps the values before and after.

SRS: FR-CFG-001, FR-CFG-004, FR-CFG-009, FR-CFG-015, FR-CFG-020, FR-CFG-022, FR-CFG-023, FR-CFG-024, FR-CFG-026, FR-REQ-011

### US-SYS-02 Test an approval rule before use
**As a** System Admin, **I want** to test a rule with a sample request, **so that** I know who will approve before I save it.

- Given a rule, when I enter a sample, then the system shows the approval chain it would build.

SRS: FR-CFG-017, FR-CFG-018

### US-SYS-03 Manage users and roles safely
**As a** System Admin, **I want** to create users and change roles, **so that** each person has the correct access.

- Given I change a role, then the screen first shows how many users it affects.
- Given a change would leave no active System Admin, then the system refuses it.
- Given I grant the System Admin role, then a second admin must confirm.

SRS: FR-CFG-011, FR-CFG-013, FR-CFG-014, FR-AUTH-018, FR-AUD-026

### US-SYS-04 Keep the system healthy
**As a** System Admin, **I want** a status page and a job screen, **so that** I know that backups and jobs run.

- Given I open Status, then I see the backup age, the disk and the last run of each job.
- Given a job failed, when I run it again, then the system shows the new result and the old history.

SRS: FR-CFG-036, FR-NTF-013, FR-NTF-014, FR-NTF-015

### US-SYS-05 Protect logins
**As a** System Admin, **I want** safe sign-in rules, **so that** a stranger cannot guess a password.

- Given a user enters a wrong password, then the system gives the same error for a wrong email and a wrong password.
- Given many failed attempts, then the system limits the attempts and locks a normal account for a short time.
- Given an admin account, then the system adds a delay but never locks it.

SRS: FR-AUTH-001, FR-AUTH-003, FR-AUTH-004

---

## 9. Super Admin (CEO)

### US-CEO-01 See the whole company on one page
**As a** CEO, **I want** an executive dashboard, **so that** I see assets, spend, approvals and risks without a request to staff.

- Given I sign in, then the dashboard shows live figures that match the reports.
- Given I have the Super Admin role only, then I can read operational data but not change it.

SRS: FR-RPT-001, FR-RPT-002, FR-RPT-013

### US-CEO-02 Override a blocked approval
**As a** CEO, **I want** to override an approval step, **so that** an urgent item is not blocked.

- Given a pending request, when I override it with a reason of 10 characters or more, then the later steps show "skipped by override".
- Given the override, then the system adds an override row and notifies each skipped approver.
- Given I am the requester, then the system refuses the override.

SRS: FR-REQ-037, FR-REQ-038, FR-REQ-039, FR-REQ-040, FR-REQ-041, FR-REQ-043, FR-AUD-034

### US-CEO-03 Approve the largest purchases
**As a** CEO, **I want** to see and decide the purchases above PKR 500,000, **so that** the largest spend has my approval.

- Given a purchase of PKR 650,000, when it reaches the top band, then it comes to me after the other approvers.

SRS: FR-PUR-003, FR-REQ-035, FR-REQ-036

---

## 10. All users

### US-ALL-01 Find the next action fast
**As a** user, **I want** a "Waiting for me" block and a notice bell, **so that** I do not miss a task.

- Given I have tasks, when I open the home page, then the block shows them first.
- Given a notice, when I open it, then it links to the record.
- Given an approval is decided, then the related notice resolves by itself.

SRS: FR-NTF-001, FR-NTF-003, FR-NTF-004, FR-NTF-019, FR-NTF-020, FR-NTF-021

### US-ALL-02 See only what I can use
**As a** user, **I want** the menu to show only my screens, **so that** the system is simple.

- Given my role, when I open the menu, then I see only the screens that I can use.
- Given I open a screen that I cannot use, then the page says "You do not have access. Ask your admin." It shows no permission codes.

SRS: FR-CFG-025, FR-CFG-030, NFR-USA-02

### US-ALL-03 Use the system on a phone
**As a** user, **I want** the screens to work on a phone, **so that** I can scan a label or approve a request away from my desk.

- Given a phone screen, when I open a list, then it shows as cards.
- Given a phone, then buttons and links are large enough to touch.

SRS: NFR-USA-07, NFR-USA-10, NFR-USA-15

---

## Story count

| Module | Stories |
| --- | --- |
| Accountability and audit trail | 7 |
| Employee | 9 |
| Manager | 6 |
| HR | 5 |
| IT Asset Manager | 12 |
| Admin and Store | 7 |
| Finance | 6 |
| System Admin | 5 |
| Super Admin (CEO) | 3 |
| All users | 3 |
| **Total** | **63** |
