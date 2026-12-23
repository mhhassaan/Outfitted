# Features

Short notes on how the main functions work. For the full requirements, see the [SRS](Outfitted-IMS-SRS-v1.3.md). To learn a role's daily tasks, see the [user guides](guides/README.md).

## Purchasing and disposal

- **Purchase request.** Store opens **Purchases**, makes a draft, attaches vendor quotes and submits it. A request can also start from a low stock level, an unmet request line or a full license. A gross total of PKR 100,000 or more needs three quotes or a written exception. The default top approval band starts at exactly PKR 500,000. IT lines and software lines add the CTO to the saved approval chain.
- **Approval and order.** Approvers decide in **Approvals**. After approval, make a purchase order. Check the vendor and the delivery date. Then issue the order. The default `po.priceTolerancePercent` is 5. If a price is above the tolerance, the order needs a new approval. Earlier decisions stay visible.
- **Receiving.** Receive goods against the order. Accepted units make tagged assets, stock movements or license seats. Rejected units leave the balance open and make a vendor return. If you made a receipt in error and nobody used the goods, reverse the receipt. To close a partial order above the set remaining value, you need Finance approval.
- **Finance reports.** Finance can see posted withholding by vendor and month. Finance can also see accepted spend by vendor, category and financial year (July to June). The spend report uses the invoice date when it exists. Otherwise it uses the receipt date in Karachi time. It does not include reversed receipts.
- **Disposal.** Open **Disposals** from an asset or from a repair recommendation. A proposal blocks assignment and checkout. Record the data wipe. For scrap or donation, attach evidence before you complete the disposal. The asset keeps its history and its book value at disposal.
- **Loss.** For a reported asset loss, the holder stays assigned until the manager and Finance approve the write-off. A confirmed loan loss marks the asset as lost at once and opens a write-off.

## Kits and request types

- **Kits** (FR-CFG-020, SCR-67). The API has `GET/POST /kits`, `GET/PUT /kits/{id}` and `POST /kits/{id}/archive`. The screen is at Settings → Kits. A kit has items (item model or license, quantity, and a flag that the item stays with the desk). A kit can also have a base kit, a department, a role, employment types and a pre-approved flag. The API refuses loops in base kits. You cannot archive a kit that is a department default or the base of another kit.
- **Request types** (FR-CFG-022, SCR-68). The API has `POST /request-types` and `PATCH /request-types/{id}`. The screen is at Settings → Request types. The type stores the extra form questions. After requests use a type, you cannot change its kind. Set `active: false` to archive a type.
- Both functions need the `settings.manage` permission. The audit log keeps the values before and after each change. The test file is `apps/api/test/kits-request-types.e2e-spec.ts`. See the [screenshots](screenshots/phase-6c).

## Reports and inbox

See the [screenshots](screenshots/phase-6a).

- **Dashboard.** The dashboard shows live waiting items and personal counts. An approval action refreshes the pending list. The system keeps the other summaries in a cache for each user and set of grants, for up to one minute.
- **Reports.** The page shows the reports that the signed-in user can open. Select a report and set the filters. Use **Views** to keep a named set of filters in this browser. Views are separate for each user and each page. The CSV download uses the applied filters on all pages. The limit is 50,000 rows. For the printable holdings sheet (R32), choose one person.
- **Finance.** Finance can filter department spend (R31) by July–June year and kind. Depreciation uses the same calculation as the asset detail page.
- **Closes.** On the last day of a month, run `POST /api/v1/jobs/monthly-depreciation/run`. On 30 June, run `POST /api/v1/jobs/year-end-snapshot/run`. This call also freezes the register and the financial totals for R33. Both calls need the `jobs.run` and `reports.finance` permissions. A repeated close keeps its first snapshot. The scheduler runs both closes automatically. Use the manual run only to retry. In production, send an empty JSON object as the body.
- **Notifications.** Open the inbox from the bell. Filter by read state, type or date. If a user dismisses a notification, the system hides it and keeps its record.

API clients can find the allowed filters and columns with `GET /api/v1/reports`. Use `GET /api/v1/reports/{id}/rows` for pages of preview rows. Use `POST /api/v1/reports/{id}/export` with a JSON `filters` object for a CSV file. The older domain report URLs still work. The holdings PDF uses `GET /api/v1/reports/holdings-sheet?userId={id}`.
