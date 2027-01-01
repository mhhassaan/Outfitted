# Seed data

`npm run db:seed` runs `apps/api/prisma/seed.ts`. It is also available in `apps/api`. The seed is a standalone Nest application context. It loads the real modules and writes through the same services as the API. It connects as `ims_app` (`DATABASE_URL`). It never inserts business rows with SQL scripts.

- Reference data uses the `IMPORT` actor.
- Purchase and disposal workflows run as the correct demo users. The permission checks and approval history are then the same as in the interactive workflow.
- At the end, the seed verifies the audit hash chain and prints the result. It exits with code 2 if the chain is broken. It exits with code 1 if anything else fails.

`SEED_MODE` selects the content ([SRS 4.9](Outfitted-IMS-SRS-v1.3.md)):

| Mode    | Default when                      | Content                                                                              |
| ------- | --------------------------------- | ------------------------------------------------------------------------------------ |
| `full`  | `NODE_ENV` is development or demo | All content, full counts: 150 users, 192 desks (64 per floor, so each floor keeps vacant desks), 24 rooms, 60 item models, 15 vendors |
| `small` | `NODE_ENV` is test                | Same shape, small counts: 30 users, 48 desks, 9 rooms, 50 item models, 8 vendors     |
| `none`  | Never. Production must set it.    | Reference data only. No people, vendors, consumables, desks or rooms.                |

The seed is idempotent. It finds each row by its natural key (email, code, or name inside its parent) and skips rows that exist. If you run it twice, it creates nothing and writes no audit row. Production refuses `small` and `full`. Production fails if `SEED_MODE` is not set.

The seed loads this reference data:

- 53 permissions and 8 system roles with their default grants.
- Every key of the settings registry with its default. This includes `approver.ceo`, `approver.cto`, `approver.financeHead` and `approver.fallback`.
- 10 departments (4 product teams) with heads and default kits.
- Locations: HQ, Main Building and Floors 1 to 3. Rooms and desks are in `small` and `full`.
- 27 categories (18 leaf categories with tag prefixes, useful lives and flags from SRS 4.9.4).
- 18 custom field definitions and one tag sequence for each prefix.
- 10 request types and 11 default approval rules with their steps.
- Item models (asset models and 30 consumables), the Claude Code and VPS license products, and three kits (Standard workstation, Product team kit, Pool laptop access).
- 4 stock locations (Central Store and three floor pantries), vendors, the 15 named demo users and the generated users, with the manager hierarchy.

Both demo modes also add assets, assignments, people events, requests, stock history, licenses, maintenance and loans. The seed shows progress for each stage. It continues existing purchase and disposal scenarios.

- Small mode includes a quoted order with a partial delivery of assets and consumables, an open vendor return, a pending software purchase, a rejection and a PKR 650,000 executive decision. It also includes a proposed resale, a completed scrap with a certificate and a write-off that waits for Finance.
- Full mode adds the PKR 500,000 boundary case, a short close and a reversed receipt.

Differences from SRS 4.9:

- The audit actor is `IMPORT`, not a demo user.
- Small mode has 8 Engineering users and 4 Sales users (the SRS has 9 and 3). This lets the department heads and the required contractor fit in 30 users.
- `hr@` and `it@` are also the heads of their small departments (one and two people).
- ASSET group categories (IT, Computers and others) have their own tag prefixes. The database needs a prefix on each ASSET category.
