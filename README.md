# Outfitted IMS

Outfitted IMS is an office inventory system. It tracks IT equipment, assets, stationery, pantry stock, purchases, employee assignments, returns, maintenance and software licenses. It keeps a full audit trail.

The requirements are in [`docs/Outfitted-IMS-SRS-v1.3.md`](docs/Outfitted-IMS-SRS-v1.3.md). A `.docx` copy is in the same folder. The gap audit is also in that folder. In this file, a number such as "SRS 4.9" is a section of the SRS.

## Project status

The team built the system in phases. Each phase has its own branch and its own pull request.

| Phase | Scope                                                                                                                                 | Status                                  |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| 1     | Database schema, three database roles, hash-chained audit log, login and sessions, roles and permissions, settings, Swagger, seed, CI | Merged                                  |
| 2     | Master data, asset register, tags and QR labels, assignments, transfers, returns, physical audits, employee flows, web screens        | Merged                                  |
| 3     | Requests, approval engine, delegation, stock ledger, reorder alerts, web screens                                                      | Merged                                  |
| 4     | Software licenses and seats, fault tickets, loaners, preventive schedules, pool loans, approval-rules builder                         | Merged                                  |
| 5     | Purchase requests, quotes, purchase orders, receiving, vendor returns, disposal, write-off, depreciation                              | Merged                                  |
| 6A    | Dashboard, reports, month and year closes, notification inbox                                                                         | Merged                                  |
| 6B    | Job scheduler, jobs screen, status screen, demo reset                                                                                 | Merged                                  |
| 6C    | Kits, request types, acceptance and release checks                                                                                    | Kits and request types done. Rest open. |

Screenshots of the screens are in `docs/screenshots`.

## What you need

- Node.js 22 (see `.nvmrc`) and npm 10 or newer. The project uses npm workspaces. Do not use pnpm.
- PostgreSQL 16 and the `psql` client in your `PATH`. Use a local server, Docker Compose or a Neon project.
- A superuser account, only for a local server. It creates the database roles one time. Neon does not need it.
- Docker. This is optional. Compose can run the database, the API and the web app.

## Quick start

All three database options end in the same state. The three database roles exist, the migrations are applied and the seed is loaded.

```bash
cp .env.example .env              # do not commit .env. It holds secrets.
npm ci                            # install the packages
npm run db:generate               # generate the Prisma client
# ... get a database (see the options below) ...
DB_SEED=true npm run db:setup     # roles, then migrations as ims_owner, then seed as ims_app
npm run dev:api                   # http://localhost:3001
npm run dev:web                   # http://localhost:3000
```

### Option A: local PostgreSQL

Use PostgreSQL 16 where you can connect as a superuser. The defaults in `.env.example` expect `postgres` on `localhost:5432`. If your server is different, change `DATABASE_ADMIN_URL`.

`npm run db:setup` runs `scripts/db/bootstrap-roles.sh` when a role or the `ims` database is missing. The script uses the passwords in the three `DATABASE_*_URL` values.

### Option B: Docker Compose

```bash
docker compose up -d db           # PostgreSQL 16 on port 5432. Roles and database are created on first start.
DB_SEED=true npm run db:setup     # migrations and seed, from the host
docker compose up --build         # optional: also run the API (3001) and the web app (3000)
```

The Compose `api` service gets only the `ims_app` connection. Migrations always run from the host or from CI, with `ims_owner`. If you reuse an old volume, run `npm run db:bootstrap` one time.

### Option C: Neon

Read [`docs/neon-setup.md`](docs/neon-setup.md). The steps are:

1. Create the Neon project.
2. Put the pooled `ims_app` URL in `DATABASE_URL`.
3. Put the direct URLs in `DATABASE_OWNER_URL` and `DATABASE_RETENTION_URL`.
4. Add `sslmode=require` to all URLs.
5. Run `DB_SEED=true npm run db:setup`.

### Database roles and connection variables

| Variable                 | Role                                 | Used by                                                                                 | Neon host                                 |
| ------------------------ | ------------------------------------ | --------------------------------------------------------------------------------------- | ----------------------------------------- |
| `DATABASE_URL`           | `ims_app`                            | The API, the seed and all jobs. It owns nothing. It cannot change or delete audit rows. | Pooled (`-pooler`), with `pgbouncer=true` |
| `DATABASE_OWNER_URL`     | `ims_owner` (`neondb_owner` on Neon) | Migrations, the dev reset and the Prisma CLI. Never put it on an application server.    | Direct (no `-pooler`)                     |
| `DATABASE_RETENTION_URL` | `ims_retention`                      | The audit purge job and the actor-name anonymisation job. Nothing else uses it.         | Direct                                    |
| `DATABASE_ADMIN_URL`     | PostgreSQL superuser                 | `npm run db:bootstrap` on a self-hosted server, one time. Neon does not need it.        | Not applicable                            |

## Commands

Run all commands from the repository root.

| Command                                                                                     | Action                                                                                                                            |
| ------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `npm run dev:api` / `npm run dev:web`                                                       | Start the API (watch mode, port `API_PORT`, default 3001) or the web app (port 3000)                                              |
| `npm run build`                                                                             | Build the shared package, the API and the web app                                                                                 |
| `npm run db:setup`                                                                          | Make the roles if they are missing, run `prisma migrate deploy` as owner, then run the seed if `DB_SEED=true`                     |
| `npm run db:bootstrap`                                                                      | Make or update `ims_owner`, `ims_app` and `ims_retention`                                                                         |
| `npm run db:migrate` / `db:migrate:status` / `db:migrate:dev`                               | Apply migrations / show migration status / make a new migration (development only)                                                |
| `npm run db:seed`                                                                           | Load the seed through the application services (see "Seed")                                                                       |
| `npm run db:reset`                                                                          | Run migrations, empty all tables (including the audit log), reset the chain head, then seed. For development, test and demo only. |
| `npm run db:verify`                                                                         | On a throwaway database, check the role script, grants, append-only tables, chain guard and reset (227 checks)                    |
| `npm run admin:create -- --role SYSTEM_ADMIN --name "Full Name" --email person@company.com` | Make an administrator with a generated one-time password (see "Production")                                                       |
| `npm run audit-verify -w @outfitted/api`                                                    | Calculate the whole audit hash chain again. Exit code 0 means intact. Exit code 2 means broken.                                   |
| `npm run lint` / `npm run format:check` / `npm run format`                                  | Run ESLint and the web type check / check Prettier / write Prettier                                                               |
| `npm run typecheck`                                                                         | Run `tsc --noEmit` for the API and the web app                                                                                    |
| `npm test`                                                                                  | Run the unit tests                                                                                                                |
| `npm run test:e2e`                                                                          | Run the integration tests on the local database. It resets the database first.                                                    |
| `npm run ci:migrations`                                                                     | Run the migration drift guard. The database checks need a migrated database.                                                      |

`npm run db:reset` gives a clean demo. It refuses to run unless `NODE_ENV` is `development`, `test` or `demo`, and `ENABLE_DB_RESET=true`. The SQL checks the environment again inside the transaction.

## URLs

| URL                                       | Content                                                                                                                                                                                                                                                                             |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| http://localhost:3000                     | Web app                                                                                                                                                                                                                                                                             |
| http://localhost:3001/api/docs            | Swagger UI. First sign in with `POST /api/v1/auth/login`. The API accepts its own origin in development, test and demo, so "Try it out" works. The JSON is at `/api/docs-json`. In production, Swagger is off unless you set `DOCS_BASIC_AUTH_USER` and `DOCS_BASIC_AUTH_PASSWORD`. |
| http://localhost:3001/api/v1/health       | Liveness check. It does not use the database.                                                                                                                                                                                                                                       |
| http://localhost:3001/api/v1/health/ready | Readiness check. It tests the database, the migrations and the audit chain head.                                                                                                                                                                                                    |

A request that changes data needs an `Origin` header. The origin must be in `CORS_ORIGIN` or `WEB_ORIGIN` (default `http://localhost:3000`). Example:

```bash
curl -s -c jar -H 'Origin: http://localhost:3000' -H 'content-type: application/json' \
  -d '{"email":"ceo@outfitted.demo","password":"Demo#2026!"}' http://localhost:3001/api/v1/auth/login
curl -s -b jar http://localhost:3001/api/v1/auth/me
```

## Web app

The web app is in `apps/web`. It uses Next.js 15 (App Router), Tailwind 4, Base UI and TanStack Query.

- Run `npm run dev:web`. The app opens at http://localhost:3000.
- The app sends requests to `NEXT_PUBLIC_API_URL`. The default is `http://localhost:3001/api/v1`. See `apps/web/.env.example`.
- `CORS_ORIGIN` and `WEB_ORIGIN` of the API must include `http://localhost:3000`. This is the default.
- Sign in with a demo account (see below). The quick login panel shows only when the API has `DEMO_MODE=true` in `.env`. Restart the API after you set it.
- The page `/design` shows all components. It is available in development only.
- Rules for new screens: `docs/web-conventions.md`. Look and feel: `docs/ui-direction.md`.

## Demo accounts

The seed creates these accounts in development, test and demo. It never creates them in production. All accounts use the password `Demo#2026!`. `mustChangePassword` is false, so you can sign in immediately. The seed prints a notice. The system has no impersonation. To act for a person, sign in as that person.

| Login                         | Name                     | Role                    | Position                                                               |
| ----------------------------- | ------------------------ | ----------------------- | ---------------------------------------------------------------------- |
| `ceo@outfitted.demo`          | Chief Executive          | SUPER_ADMIN and MANAGER | CEO (`approver.ceo`), head of Management. The only seeded Super Admin. |
| `cto@outfitted.demo`          | Chief Technology Officer | MANAGER                 | CTO (`approver.cto`), head of Engineering                              |
| `finance.head@outfitted.demo` | Finance Head             | FINANCE and MANAGER     | `approver.financeHead` and `approver.fallback`, head of Finance        |
| `hr@outfitted.demo`           | HR Officer               | HR                      | HR, head of HR                                                         |
| `it@outfitted.demo`           | IT Support               | IT_ASSET_MANAGER        | IT, head of IT                                                         |
| `store@outfitted.demo`        | Store Keeper             | ADMIN_STORE             | Admin                                                                  |
| `admin.head@outfitted.demo`   | Admin Head               | ADMIN_STORE and MANAGER | Head of Admin                                                          |
| `finance@outfitted.demo`      | Accounts Officer         | FINANCE                 | Finance                                                                |
| `sysadmin@outfitted.demo`     | System Administrator     | SYSTEM_ADMIN            | IT. Not an approver of business requests.                              |
| `lead@outfitted.demo`         | Team Lead                | MANAGER                 | Engineering team lead. Manager of the next three users.                |
| `employee@outfitted.demo`     | Product Developer        | EMPLOYEE                | Engineering, product team                                              |
| `leaver@outfitted.demo`       | Leaving Employee         | EMPLOYEE                | Engineering, product team (leaver scenario)                            |
| `designer@outfitted.demo`     | Product Designer         | EMPLOYEE                | Design, product team                                                   |
| `sales@outfitted.demo`        | Sales Executive          | EMPLOYEE                | Sales                                                                  |
| `mover@outfitted.demo`        | Moving Employee          | EMPLOYEE                | Sales. Moves into Product on the demo day.                             |

The seed also makes other users. They have generated names and the email format `firstname.lastname@outfitted.demo`. They use the same password. The seed makes one INTERN (Engineering, contract ends in 45 days) and one CONTRACTOR (Sales, 10 days). These two users are for the contract-end scenarios.

## Seed

`npm run db:seed` runs `apps/api/prisma/seed.ts`. It is also available in `apps/api`. The seed is a standalone Nest application context. It loads the real modules and writes through the same services as the API. It connects as `ims_app` (`DATABASE_URL`). It never inserts business rows with SQL scripts.

- Reference data uses the `IMPORT` actor.
- Purchase and disposal workflows run as the correct demo users. The permission checks and approval history are then the same as in the interactive workflow.
- At the end, the seed verifies the audit hash chain and prints the result. It exits with code 2 if the chain is broken. It exits with code 1 if anything else fails.

`SEED_MODE` selects the content (SRS 4.9):

| Mode    | Default when                      | Content                                                                              |
| ------- | --------------------------------- | ------------------------------------------------------------------------------------ |
| `full`  | `NODE_ENV` is development or demo | All content, full counts: 150 users, 150 desks, 24 rooms, 60 item models, 15 vendors |
| `small` | `NODE_ENV` is test                | Same shape, small counts: 30 users, 36 desks, 9 rooms, 50 item models, 8 vendors     |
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

## Purchasing and disposal (Phase 5)

- **Purchase request.** Store opens **Purchases**, makes a draft, attaches vendor quotes and submits it. A request can also start from a low stock level, an unmet request line or a full license. A gross total of PKR 100,000 or more needs three quotes or a written exception. The default top approval band starts at exactly PKR 500,000. IT lines and software lines add the CTO to the saved approval chain.
- **Approval and order.** Approvers decide in **Approvals**. After approval, make a purchase order. Check the vendor and the delivery date. Then issue the order. The default `po.priceTolerancePercent` is 5. If a price is above the tolerance, the order needs a new approval. Earlier decisions stay visible.
- **Receiving.** Receive goods against the order. Accepted units make tagged assets, stock movements or license seats. Rejected units leave the balance open and make a vendor return. If you made a receipt in error and nobody used the goods, reverse the receipt. To close a partial order above the set remaining value, you need Finance approval.
- **Finance reports.** Finance can see posted withholding by vendor and month. Finance can also see accepted spend by vendor, category and financial year (July to June). The spend report uses the invoice date when it exists. Otherwise it uses the receipt date in Karachi time. It does not include reversed receipts.
- **Disposal.** Open **Disposals** from an asset or from a repair recommendation. A proposal blocks assignment and checkout. Record the data wipe. For scrap or donation, attach evidence before you complete the disposal. The asset keeps its history and its book value at disposal.
- **Loss.** For a reported asset loss, the holder stays assigned until the manager and Finance approve the write-off. A confirmed loan loss marks the asset as lost at once and opens a write-off.

To use the Phase 5 modules on an existing database:

1. Run `npm run db:setup` to apply migrations.
2. Run `npm run db:generate` to make the Prisma client again.
3. Run `SEED_MODE=small npm run db:seed`. Use the same seed mode as the first setup. If you do not set `SEED_MODE`, the seed uses the mode of the earlier run.

The integration tests reset their target database. Use an isolated local database for them.

## Kits and request types (Phase 6C)

This work closes two SRS configuration gaps. No migration is necessary.

- **Kits** (FR-CFG-020, SCR-67). The API has `GET/POST /kits`, `GET/PUT /kits/{id}` and `POST /kits/{id}/archive`. The screen is at Settings → Kits. A kit has items (item model or license, quantity, and a flag that the item stays with the desk). A kit can also have a base kit, a department, a role, employment types and a pre-approved flag. The API refuses loops in base kits. You cannot archive a kit that is a department default or the base of another kit.
- **Request types** (FR-CFG-022, SCR-68). The API has `POST /request-types` and `PATCH /request-types/{id}`. The screen is at Settings → Request types. The type stores the extra form questions. After requests use a type, you cannot change its kind. Set `active: false` to archive a type.
- Both functions need the `settings.manage` permission. The audit log keeps the values before and after each change. The test file is `apps/api/test/kits-request-types.e2e-spec.ts`. See the [screenshots](docs/screenshots/phase-6c).
- Known limit: request forms do not show the extra questions of a type. The system does not store the answers on the request.

## Reports and inbox (Phase 6A)

Apply the forward migration with `npm run db:migrate`. Then run `npm run db:generate`. See the [desktop screenshots](docs/screenshots/phase-6a).

- **Dashboard.** The dashboard shows live waiting items and personal counts. An approval action refreshes the pending list. The system keeps the other summaries in a cache for each user and set of grants, for up to one minute.
- **Reports.** The page shows the reports that the signed-in user can open. Select a report and set the filters. Use **Views** to keep a named set of filters in this browser. Views are separate for each user and each page. The CSV download uses the applied filters on all pages. The limit is 50,000 rows. For the printable holdings sheet (R32), choose one person.
- **Finance.** Finance can filter department spend (R31) by July–June year and kind. Depreciation uses the same calculation as the asset detail page.
- **Closes.** On the last day of a month, run `POST /api/v1/jobs/monthly-depreciation/run`. On 30 June, run `POST /api/v1/jobs/year-end-snapshot/run`. This call also freezes the register and the financial totals for R33. Both calls need the `jobs.run` and `reports.finance` permissions. A repeated close keeps its first snapshot. The scheduler runs both closes automatically. Use the manual run only to retry. In production, send an empty JSON object as the body.
- **Notifications.** Open the inbox from the bell. Filter by read state, type or date. If a user dismisses a notification, the system hides it and keeps its record.

API clients can find the allowed filters and columns with `GET /api/v1/reports`. Use `GET /api/v1/reports/{id}/rows` for pages of preview rows. Use `POST /api/v1/reports/{id}/export` with a JSON `filters` object for a CSV file. The older domain report URLs still work. The holdings PDF uses `GET /api/v1/reports/holdings-sheet?userId={id}`.

## Operations (Phase 6B)

Before you start the API, apply migrations with `npm run db:migrate`. Then run `npm run db:generate`.

- **Scheduler.** The HTTP server starts the [job catalogue](apps/api/src/jobs/catalogue.ts) by default. The time zone is Asia/Karachi. To stop the timers, set `SCHEDULER_ENABLED=false`. Do this when you prepare a database or run an instance for manual use only. The CLI seed and the test contexts do not start timers.
- **Jobs screen.** With the `jobs.run` permission, open [Settings → Jobs](docs/screenshots/phase-6b/jobs.png). It shows the last result, the next run and the history. In the API, use `GET /jobs`, `GET /jobs/runs` and `POST /jobs/{name}/run` with `{}`. Read the recorded result before you try again. The system can skip concurrent attempts. Financial closes also need `reports.finance`.
- **Status screen.** With the `settings.read` permission, open [Settings → Status](docs/screenshots/phase-6b/status.png) or call `GET /api/v1/admin/status`. The backup check alerts the admins when `BACKUP_DIR` (default `/backups`) has no dump, or when the newest dump is more than 26 hours old. Schedule external backups and test restores separately. Set `DATABASE_VOLUME_DIR` only if the API can see a directory on the database file system. If a reading is not available, the screen shows a dash.
- **Retention.** Before you enable retention, set `DATABASE_RETENTION_URL` for `ims_retention`. Keep `AUDIT_ANCHOR_PATH` and `AUDIT_ARCHIVE_DIR` outside the database volume. Review the retention settings before the first start.
- **Demo reset (disposable demo only).** A System Admin with `jobs.run` can reset the seed in Settings. These conditions must be true: `NODE_ENV=demo`, `DEMO_MODE=true`, `ENABLE_DB_RESET=true`, and `SEED_MODE` is `small` or `full`. Make sure the owner URL and the application URL point to the same disposable database. Type `RESET DEMO` to confirm. The optional re-date control moves the seed scenarios to today. The reset deletes all data and sessions, seeds again and verifies the audit chain. Sign in again after the reset.

## Operations guides

- [Admin runbook](docs/ops/runbook.md): start and restart order, backup, restore drill, keys, audit checks and routine tasks.
- [Deployment guide](docs/ops/deployment-guide.md). The reverse proxy example is `docker/proxy/Caddyfile`.
- Backup and restore scripts: `scripts/ops/backup.sh` and `scripts/ops/restore.sh`.
- [Entity relationship diagram](docs/ops/erd.md), [user guides for each role](docs/guides/README.md) and [UAT script](docs/ops/uat-script.md).

## Production

```bash
NODE_ENV=production SEED_MODE=none npm run db:seed        # reference data only
npm run admin:create -- --role SYSTEM_ADMIN --name "Full Name" --email person@company.com
npm run admin:create -- --role SUPER_ADMIN  --name "Full Name" --email person@company.com --force
```

- `admin:create` makes one named administrator for each call.
- It generates a one-time temporary password. It shows the password one time and does not store it in clear text. `mustChangePassword` is true.
- It refuses to run on a database that has users, unless you use `--force`. The second command above needs `--force`.
- The system never sets the shared demo password in production.
- In production, the API does not start if an `@outfitted.demo` account still accepts the demo password.
- In `demo`, set `DEMO_MODE=true`. Protect the deployment with basic auth or an IP allow list.

## Environment variables

The API checks these variables at start (`apps/api/src/config/env.schema.ts`, zod). `.env.example` lists them with local defaults. Get secrets from the environment or from a secret store. Never put them in the repository.

| Variable                                                                                          | Default                                         | Purpose                                                                                                                       |
| ------------------------------------------------------------------------------------------------- | ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `NODE_ENV`                                                                                        | `development`                                   | `development`, `test`, `demo` or `production`                                                                                 |
| `DATABASE_URL`                                                                                    | required                                        | `ims_app` connection (pooled on Neon)                                                                                         |
| `DATABASE_OWNER_URL`                                                                              | none                                            | `ims_owner` direct connection for migrations, reset and the Prisma CLI                                                        |
| `DATABASE_RETENTION_URL`                                                                          | none                                            | `ims_retention` direct connection                                                                                             |
| `DATABASE_ADMIN_URL`                                                                              | `postgresql://postgres@localhost:5432/postgres` | Superuser for `db:bootstrap` on self-hosted servers                                                                           |
| `IMS_OWNER_PASSWORD`, `IMS_APP_PASSWORD`, `IMS_RETENTION_PASSWORD`                                | from the URLs                                   | Role passwords for bootstrap and for the Docker database                                                                      |
| `POSTGRES_PASSWORD`                                                                               | `postgres`                                      | Superuser password of the Compose database                                                                                    |
| `DB_SEED`                                                                                         | `false`                                         | `true` makes `db:setup` run the seed                                                                                          |
| `SEED_MODE`                                                                                       | by `NODE_ENV`                                   | `none`, `small` or `full`                                                                                                     |
| `ENABLE_DB_RESET`                                                                                 | not set                                         | Must be `true` for `db:reset` (development, test and demo only)                                                               |
| `API_PORT`                                                                                        | `3001`                                          | API port                                                                                                                      |
| `JWT_SECRET`                                                                                      | required                                        | Token signing key. In production, use 32 or more random characters.                                                           |
| `AUDIT_HMAC_KEY`                                                                                  | required                                        | Key of the audit hash chain. Keep it outside the database. In production, use 32 or more characters.                          |
| `AUDIT_ANCHOR_PATH`                                                                               | none                                            | Path where the system exports the audit anchor                                                                                |
| `CORS_ORIGIN`, `WEB_ORIGIN`                                                                       | `http://localhost:3000`                         | Origin allowlist for CORS and for the Origin check (required in production)                                                   |
| `API_PUBLIC_ORIGIN`                                                                               | none                                            | Origin of the API. Swagger accepts it outside production.                                                                     |
| `COOKIE_SECRET`, `COOKIE_DOMAIN`, `COOKIE_SECURE`, `COOKIE_SAMESITE`                              | secure in production and demo; `lax`            | Cookie settings                                                                                                               |
| `JWT_ACCESS_TTL_SECONDS`, `JWT_REFRESH_TTL_DAYS`                                                  | `900`, `7`                                      | Token lifetimes                                                                                                               |
| `TRUST_PROXY`                                                                                     | none                                            | Express `trust proxy` (`true`, a hop count or subnets)                                                                        |
| `DEMO_MODE`                                                                                       | `false`                                         | Shows the demo banner and the quick login panel on the login page. Restart the API after a change. Not allowed in production. |
| `DOCS_BASIC_AUTH_USER`, `DOCS_BASIC_AUTH_PASSWORD`                                                | none                                            | Turn on Swagger behind basic auth in production                                                                               |
| `MAIL_DRIVER`, `MAIL_FROM`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_SECURE` | `log`                                           | Mail settings. The `log` driver prints the mail and does not send it.                                                         |
| `LOG_LEVEL`                                                                                       | `log`                                           | `error`, `warn`, `log`, `debug` or `verbose`                                                                                  |
| `SCHEDULER_ENABLED`                                                                               | `true`                                          | `false` stops the job timers                                                                                                  |
| `BACKUP_DIR`                                                                                      | `/backups`                                      | Folder where the status check looks for database dumps                                                                        |
| `NEXT_PUBLIC_API_URL`                                                                             | `http://localhost:3001/api/v1`                  | API URL for the web app                                                                                                       |

## Tests

```bash
npm test                 # unit tests (no database necessary)
npm run test:e2e         # integration tests. It resets the local `ims` database with scripts/db/reset.sh, then runs the tests.
npm run db:verify        # role script and integrity layer on a throwaway database (needs a superuser connection)
npm run ci:migrations    # migration drift guard
```

**Warning:** `test:e2e` deletes all data in the database named in `DATABASE_URL`. Use a development database. Never use a shared database.

The integration suite includes these tests:

- The audit chain and tamper tests.
- Authentication and roles.
- The route inventory (`rbac-routes`). It checks that each route has a permission or is public, and that each mutation is audited.
- The seed (`seed.e2e-spec.ts`, small mode). It checks the counts, idempotency, the chain, the demo login and the production refusals.
- The role script (`scripts-roles.e2e-spec.ts`). It uses `scripts/db/verify-integrity.sh`. It skips itself if no superuser connection exists. It sets the role passwords back afterward.

CI (`.github/workflows/ci.yml`) runs on each pull request. It does these steps:

1. `npm ci`.
2. Lint and format check.
3. Type check.
4. Start a PostgreSQL 16 service. Run the role script, then `migrate deploy`.
5. Check grants and run the migration drift guard.
6. Run unit tests, integration tests and the route inventory.
7. Reset the database and run the seed two times.
8. Build the project.
9. Run the dependency audit. Exceptions, with reasons and expiry dates, are in `.audit-exceptions.json`.
10. Run the role-script job.

## Project layout

```text
apps/api/                NestJS API (Prisma, PostgreSQL)
  prisma/schema.prisma   data model. prisma/migrations holds the table migration and the hand-written integrity migration (SRS 4.6).
  prisma/seed.ts         entry point of `npm run db:seed`
  db/reset.sql           the reset that scripts/db/reset.sh runs
  src/audit              hash-chained audit service, verifier, `audit-verify` CLI
  src/auth, users, rbac  login and sessions, users, roles, permission catalogue, two-person admin changes
  src/settings           settings registry and service
  src/purchases, receipts, disposals    Phase 5 workflows and Finance summaries
  src/jobs               job catalogue and scheduler
  src/seed               seed runner and services. src/cli/create-admin.ts is `admin:create`.
  src/common, config, prisma, health
  test/                  integration tests (*.e2e-spec.ts). Unit tests are next to the code (*.spec.ts).
apps/web/                Next.js (App Router) and Tailwind
packages/shared/         types and constants for the API and the web app
scripts/db/              role bootstrap, migrate, setup, reset, integrity verification
scripts/ci/              migration drift guard, dependency audit gate
scripts/ops/             backup and restore scripts
docker/initdb/           role and database bootstrap SQL
docs/                    SRS, gap audit, Neon setup, guides, operations documents
```

## Workflow

- Build each phase on its own branch (`phase/<n>-<name>` or `feature/...`). Merge it into `main` through a pull request.
- Migrations are forward-only.
- Do not edit `uq_`, `ix_`, `ck_` or `trg_` objects with `prisma migrate dev`. If the tool makes a `DROP` for one of them, delete that `DROP` from the migration SQL. If you do not, the drift guard fails the build.
- Write all documents, README text and pull request descriptions in ASD-STE100 Simplified Technical English.
