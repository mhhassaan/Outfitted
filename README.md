# Outfitted IMS

Office Inventory Management System: IT equipment, assets, stationery and pantry stock, purchases, employee assignments, returns, maintenance, software licenses, and a full audit trail.

The requirements live in [`docs/Outfitted-IMS-SRS-v1.3.md`](docs/Outfitted-IMS-SRS-v1.3.md) (also as `.docx`), with the gap audit alongside. Section numbers below (for example "SRS 4.9") point into it.

## Phase status

The system is built in phases, each on its own branch and merged through a pull request.

| Phase                                 | Scope                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Status                                                                        |
| ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| 1. Foundation, audit, auth, roles     | Prisma schema and integrity migration, three database roles, hash-chained audit log, auth (login, refresh, logout, first login, unlock, sessions), permission guard, users, roles and permission editor, two-person admin changes, settings, health, Swagger, seed runner, CI                                                                                                                                                                                                                                                                                                             | Merged (PR #1)                                                                |
| 2. Master data, assets, assignments   | Departments, locations, categories, custom fields, item models, vendors, attachments, CSV import, asset register with tags and QR labels, assign, transfer, return, void, scan and move, physical audits, employee directory, joiner, leaver and mover flows with clearance, audit log, user activity, record history, custody lookup, chain check, and the web screens for all of it (design in `docs/ui-direction.md`)                                                                                                                                                                  | Merged (PR #2)                                                                |
| 3. Requests, approvals, stock         | Request engine (draft, submit, cancel rules, comments, urgent, on behalf, server-set costs, fulfilment), approval chain builder saved at submit, delegation, reminders and escalation, executive decision and override, the shared engine for other subjects (stock adjustments now, purchases and disposals later), consumable stock ledger (receive, issue, bulk issue to floor pantries, transfer, adjustments with limits and approval, reversal, counts, reorder alerts, stock reports) and the web screens for all of it. Seed adds in-flight requests and 90 days of stock history | Merged (PR #3)                                                                |
| 4. Licenses, maintenance, loans       | Software licenses and seats (no free seat is refused, renewal approval, reclaim of unused seats, leaver revocation), fault tickets with loaners and repair-or-replace advice, preventive schedules, pool loans, reservations and the overdue ladder with IT loss confirmation; request-form license and return lines, `GET /me/waiting`, approval-rules builder                                                                                                                                                                                                                           | Done. Screenshots in `docs/screenshots/phase-4`                               |
| 5. Purchasing, disposal, depreciation | Purchase requests, quotes, purchase orders, receiving, reversals, short close, vendor returns, tax and spend, disposal and write-off decisions, loss and loaner flows                                                                                                                                                                                                                                                                                                                                                                                                                     | See [Phase 5](#phase-5-workflows) and [screenshots](docs/screenshots/phase-5) |
| 6. Reports and operations             | Remaining reports, dashboards, notifications, job scheduling, deployment and acceptance checks                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | [Phase 6B](#phase-6b-operations) implemented, acceptance pending              |

## Prerequisites

- Node.js 22 (`.nvmrc`) and npm 10 or newer. The repository uses npm workspaces, not pnpm.
- PostgreSQL 16 with the `psql` client on your `PATH`, from one of: a local server, Docker Compose, or a Neon project. Superuser access is needed only for a local server (to create the roles once); Neon does not need it.
- Docker is optional (Compose runs the database, and can run the api and web too).

## Quick start

All three options end the same way: the three database roles exist, the migrations are applied, and the seed is loaded.

```bash
cp .env.example .env              # never commit .env; it holds secrets
npm ci                            # install (use `npm install` when you change dependencies)
npm run db:generate               # generate the Prisma client
# ... get a database, see below ...
DB_SEED=true npm run db:setup     # roles (if missing) -> migrate as ims_owner -> seed as ims_app
npm run dev:api                   # http://localhost:3001
npm run dev:web                   # http://localhost:3000
```

### Option A: local PostgreSQL

Any PostgreSQL 16 where you can connect as a superuser. The defaults in `.env.example` expect `postgres` on `localhost:5432`; change `DATABASE_ADMIN_URL` if yours differs. `npm run db:setup` runs `scripts/db/bootstrap-roles.sh` for you when the roles or the `ims` database are missing, using the passwords inside the three `DATABASE_*_URL` values.

### Option B: Docker Compose

```bash
docker compose up -d db           # PostgreSQL 16 on :5432, roles and database created on first start
DB_SEED=true npm run db:setup     # migrations and seed from the host
docker compose up --build         # optional: also run the api (:3001) and web (:3000) in containers
```

The compose `api` service gets only the `ims_app` connection. Migrations always run from the host (or CI) with `ims_owner`. If you reuse an old volume, run `npm run db:bootstrap` once.

### Option C: Neon

See [`docs/neon-setup.md`](docs/neon-setup.md). In short: create the project, put the pooled `ims_app` URL in `DATABASE_URL` and the direct URLs in `DATABASE_OWNER_URL` and `DATABASE_RETENTION_URL`, all with `sslmode=require`, then run `DB_SEED=true npm run db:setup`.

### Database roles and connection variables

| Variable                 | Role                                 | Used by                                                                                         | Neon host                                 |
| ------------------------ | ------------------------------------ | ----------------------------------------------------------------------------------------------- | ----------------------------------------- |
| `DATABASE_URL`           | `ims_app`                            | The API, the seed, every job. Owns nothing, no DDL, cannot UPDATE or DELETE the audit tables    | Pooled (`-pooler`), with `pgbouncer=true` |
| `DATABASE_OWNER_URL`     | `ims_owner` (`neondb_owner` on Neon) | Migrations, the dev reset, the Prisma CLI (`directUrl`). Never deploy it to application servers | Direct (no `-pooler`)                     |
| `DATABASE_RETENTION_URL` | `ims_retention`                      | The audit purge and actor-name anonymisation job only                                           | Direct                                    |
| `DATABASE_ADMIN_URL`     | PostgreSQL superuser                 | `npm run db:bootstrap` on a self-hosted server, once. Not needed on Neon                        | n/a                                       |

## Commands

Run from the repository root.

| Command                                                                                     | What it does                                                                                                         |
| ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `npm run dev:api` / `npm run dev:web`                                                       | Start the API (Nest watch mode, port `API_PORT`, default 3001) or the web app (3000)                                 |
| `npm run build`                                                                             | Build shared, api and web                                                                                            |
| `npm run db:setup`                                                                          | From scratch: bootstrap roles if missing, `prisma migrate deploy` as owner, then the seed when `DB_SEED=true`        |
| `npm run db:bootstrap`                                                                      | Create or re-sync `ims_owner`, `ims_app`, `ims_retention` (local superuser or Neon owner)                            |
| `npm run db:migrate` / `db:migrate:status` / `db:migrate:dev`                               | Apply migrations / show status / create a new one (development only)                                                 |
| `npm run db:seed`                                                                           | Load the seed through the application services (see "Seed")                                                          |
| `npm run db:reset`                                                                          | Migrate, empty every table including the audit log, reset the chain head, then seed. Development, test and demo only |
| `npm run db:verify`                                                                         | Throwaway database: role script, grants, append-only tables, chain guard, reset (227 checks)                         |
| `npm run admin:create -- --role SYSTEM_ADMIN --name "Full Name" --email person@company.com` | Create an administrator with a generated one-time password (see "Production")                                        |
| `npm run audit-verify -w @outfitted/api`                                                    | Recompute the whole audit hash chain; exit 0 intact, 2 broken                                                        |
| `npm run lint` / `npm run format:check` / `npm run format`                                  | ESLint plus the web type check / Prettier check / Prettier write                                                     |
| `npm run typecheck`                                                                         | `tsc --noEmit` for api and web                                                                                       |
| `npm test`                                                                                  | Unit tests                                                                                                           |
| `npm run test:e2e`                                                                          | Integration tests against the local database (resets it first)                                                       |
| `npm run ci:migrations`                                                                     | Migration drift guard (needs a migrated database for the database checks)                                            |

`npm run db:reset` is the one command that gives a clean demo: it refuses unless `NODE_ENV` is `development`, `test` or `demo` and `ENABLE_DB_RESET=true`, and the SQL repeats the environment check inside the transaction.

## URLs

| URL                                       | What                                                                                                                                                                                                                                                                                         |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| http://localhost:3000                     | Web app (skeleton)                                                                                                                                                                                                                                                                           |
| http://localhost:3001/api/docs            | Swagger UI. Sign in with `POST /api/v1/auth/login` first; cookie auth is declared, and the API's own origin is allowed in development, test and demo so "Try it out" works. JSON at `/api/docs-json`. Off in production unless `DOCS_BASIC_AUTH_USER` and `DOCS_BASIC_AUTH_PASSWORD` are set |
| http://localhost:3001/api/v1/health       | Liveness, no database                                                                                                                                                                                                                                                                        |
| http://localhost:3001/api/v1/health/ready | Readiness: database, migrations, audit chain head                                                                                                                                                                                                                                            |

State-changing requests need an `Origin` header that is in `CORS_ORIGIN` or `WEB_ORIGIN` (default `http://localhost:3000`), for example:

```bash
curl -s -c jar -H 'Origin: http://localhost:3000' -H 'content-type: application/json' \
  -d '{"email":"ceo@outfitted.demo","password":"Demo#2026!"}' http://localhost:3001/api/v1/auth/login
curl -s -b jar http://localhost:3001/api/v1/auth/me
```

## Web app

`apps/web` is Next.js 15 (App Router), Tailwind 4, Base UI, TanStack Query. `npm run dev:web` serves http://localhost:3000 and talks to `NEXT_PUBLIC_API_URL` (default `http://localhost:3001/api/v1`, see `apps/web/.env.example`); the API's `CORS_ORIGIN`/`WEB_ORIGIN` must include `http://localhost:3000` (the default). Sign in with a demo account below. `/design` shows every component (development only). Conventions for new screens: `docs/web-conventions.md`; look and feel: `docs/ui-direction.md`.

## Demo accounts

Created by the seed in development, test and demo (never in production). All use the shared password `Demo#2026!`, with `mustChangePassword` false, so you can sign in at once. The seed prints a notice. There is no impersonation: sign in as the person whose records you want to act on.

| Login                         | Name                     | Role                    | Position                                                              |
| ----------------------------- | ------------------------ | ----------------------- | --------------------------------------------------------------------- |
| `ceo@outfitted.demo`          | Chief Executive          | SUPER_ADMIN and MANAGER | CEO (`approver.ceo`), head of Management. The only seeded Super Admin |
| `cto@outfitted.demo`          | Chief Technology Officer | MANAGER                 | CTO (`approver.cto`), head of Engineering                             |
| `finance.head@outfitted.demo` | Finance Head             | FINANCE and MANAGER     | `approver.financeHead` and `approver.fallback`, head of Finance       |
| `hr@outfitted.demo`           | HR Officer               | HR                      | HR, head of HR                                                        |
| `it@outfitted.demo`           | IT Support               | IT_ASSET_MANAGER        | IT, head of IT                                                        |
| `store@outfitted.demo`        | Store Keeper             | ADMIN_STORE             | Admin                                                                 |
| `admin.head@outfitted.demo`   | Admin Head               | ADMIN_STORE and MANAGER | Head of Admin                                                         |
| `finance@outfitted.demo`      | Accounts Officer         | FINANCE                 | Finance                                                               |
| `sysadmin@outfitted.demo`     | System Administrator     | SYSTEM_ADMIN            | IT. Not an approver of business requests                              |
| `lead@outfitted.demo`         | Team Lead                | MANAGER                 | Engineering team lead, manager of the three below                     |
| `employee@outfitted.demo`     | Product Developer        | EMPLOYEE                | Engineering, product team                                             |
| `leaver@outfitted.demo`       | Leaving Employee         | EMPLOYEE                | Engineering, product team (leaver scenario)                           |
| `designer@outfitted.demo`     | Product Designer         | EMPLOYEE                | Design, product team                                                  |
| `sales@outfitted.demo`        | Sales Executive          | EMPLOYEE                | Sales                                                                 |
| `mover@outfitted.demo`        | Moving Employee          | EMPLOYEE                | Sales (moves into Product on the demo day)                            |

The other users get generated, deterministic names and emails `firstname.lastname@outfitted.demo` with the same password, so a tester can sign in as any user. One INTERN (Engineering, contract ends in 45 days) and one CONTRACTOR (Sales, 10 days) are generated for the contract-end scenarios.

## Seed

`npm run db:seed` (also in `apps/api`) runs `apps/api/prisma/seed.ts`: a standalone Nest application context that loads the real modules and writes through the same services as the API, connected as `ims_app` (`DATABASE_URL`). It never inserts business rows with SQL scripts. Reference data uses the `IMPORT` actor. Purchase and disposal workflows run as the appropriate demo users so permission checks and approval history match the interactive workflow. At the end it verifies the audit hash chain, prints the result, and exits non-zero when the chain is broken (exit 2) or anything fails (exit 1).

`SEED_MODE` selects the content (SRS 4.9):

| Mode    | Default when                   | Content                                                                                           |
| ------- | ------------------------------ | ------------------------------------------------------------------------------------------------- |
| `full`  | `NODE_ENV` development or demo | Everything below with the full counts: 150 users, 150 desks, 24 rooms, 60 item models, 15 vendors |
| `small` | `NODE_ENV` test                | Same shape, small counts: 30 users, 36 desks, 9 rooms, 50 item models, 8 vendors                  |
| `none`  | never (required in production) | Reference data only, no people, no vendors, no consumables, no desks or rooms                     |

The seed is idempotent: it looks every row up by its natural key (email, code, name within parent) and skips what exists, so running it twice creates nothing and writes no audit row. Production refuses `small` and `full`, and an unset `SEED_MODE` in production fails.

What Phase 1 seeds:

- The 53 permissions and the 8 system roles with their default grants (`RbacSeedService`), plus every key of the settings registry with its default (`SettingsService.set`), including `approver.ceo`, `approver.cto`, `approver.financeHead` and `approver.fallback` once the users exist.
- 10 departments (4 product teams) with heads and default kits, locations HQ > Main Building > Floors 1 to 3 (rooms and desks in `small` and `full`), 27 categories (18 leaves with tag prefixes, useful lives and flags of SRS 4.9.4), 18 custom field definitions, one tag sequence per prefix.
- 10 request types and the 11 default approval rules with their steps.
- Item models (asset models, 30 consumables), the Claude Code and VPS license products, and the three kits (Standard workstation, Product team kit, Pool laptop access).
- 4 stock locations (Central Store and three floor pantries), vendors, the 15 named demo users and the generated users, with the manager hierarchy.

Both demo modes add assets, assignments, people events, requests, stock history, licenses, maintenance and loans. The seed reports progress by stage and resumes existing purchase and disposal scenarios. Small mode includes a quoted order with a partial delivery of assets and consumables, an open vendor return, a pending software purchase, a rejection and a PKR 650,000 executive decision. It also includes a proposed resale, a completed scrap with a certificate and a write-off awaiting Finance. Full mode adds the PKR 500,000 boundary case, a short close and a reversed receipt.

## Phase 5 workflows

- Open **Purchases** as Store to draft a request, attach vendor quotes and submit it. A request can also start from a low stock level, an unmet request line or a full license. A gross total of PKR 100,000 requires three quotes or a documented exception. The default top band starts at exactly PKR 500,000. IT and software lines add the CTO to the saved chain.
- Use **Approvals** for the current decision. After approval, create a purchase order, check the vendor and delivery date, then issue it. The default `po.priceTolerancePercent` is 5. Exceeding it requires a new approval and keeps earlier decisions visible.
- Receive against the order. Accepted units create tagged assets, stock movements or license seats. Rejections leave the balance open and create a vendor return. Use reversal for an unused erroneous receipt. Closing a partial order above the configured remaining value requires Finance approval.
- Finance can review posted withholding by vendor and month, and accepted spend by vendor, category and July–June financial year. The spend report uses invoice date when available and otherwise the Karachi receipt date. Reversed receipts are excluded.
- Open **Disposals** from an asset or a repair recommendation. A proposal blocks assignment and checkout. Record the required wipe and attach evidence for scrap or donation before completion. The asset retains its history and its book value at disposal. For a reported asset loss, the holder stays assigned until the manager and Finance approve the write-off. A confirmed loan loss marks the asset lost immediately and opens a write-off.

Apply pending migrations with `npm run db:setup` and regenerate the client with `npm run db:generate` before running the new modules. For an existing demo database, run `SEED_MODE=small npm run db:seed` using the same seed mode as the original setup. Integration tests reset their target database. Use an isolated local database for them.

Deviations from SRS 4.9 worth knowing: the audit actor is `IMPORT` instead of a demo user (there are no business services to impersonate yet); small mode has Engineering 8 and Sales 4 users (instead of 9 and 3) so that the department heads and the required contractor fit in 30; `hr@` and `it@` are also the heads of their one- and two-person departments; ASSET group categories (IT, Computers, ...) carry their own tag prefixes because the database requires one on every ASSET category.

## Phase 6C kits and request types

Closes two SRS configurability gaps found when Codex's Phase 5 to 6B work was audited against v1.3. No migration is needed.

- **Kits** (FR-CFG-020, SCR-67). `GET/POST /kits`, `GET/PUT /kits/{id}` and `POST /kits/{id}/archive`, screen at Settings → Kits. A kit has items (item model or license, quantity, stays with the desk), an optional base kit, department, role, employment types and a pre-approved flag. Loops in base kits are refused, and a kit that is a department default or the base of another kit cannot be archived.
- **Request types** (FR-CFG-022, SCR-68). `POST /request-types` and `PATCH /request-types/{id}`, screen at Settings → Request types. Extra form questions are saved on the type. The kind is locked once requests use the type, and `active: false` archives it.
- Both need `settings.manage`, every change is audited with before and after values, and the e2e suite is `apps/api/test/kits-request-types.e2e-spec.ts`. See the [screenshots](docs/screenshots/phase-6c).
- Known limit: request forms do not yet render the extra questions of a type, and answers are not stored on the request.

## Phase 6A reports and inbox

Apply the forward migration and regenerate the Prisma client with `npm run db:migrate` and `npm run db:generate`. See the [desktop screenshots](docs/screenshots/phase-6a).

- **Dashboard** starts with live waiting items and personal counts. Approval actions refresh the pending list. The remaining summaries are cached per user and grants for up to one minute.
- **Reports** lists the reports available to the signed-in user. Select a report, apply filters, then use **Views** to keep a named filter set on this browser. Views are separate for each user and page. The CSV download uses the applied filters across all pages, with a 50,000-row limit. Choose one person for the printable holdings sheet (R32).
- **Finance** can filter department spend (R31) by July–June year and kind. Depreciation uses the same calculation as asset detail. On the last day of a month, run `POST /api/v1/jobs/monthly-depreciation/run`. On 30 June, `POST /api/v1/jobs/year-end-snapshot/run` also freezes the register and financial totals for R33. Both calls require `jobs.run` and `reports.finance`. Repeating a close keeps its first snapshot. The scheduler runs both closes automatically. Manual runs are available for retries. Use an empty JSON object in production.
- **Notifications** opens from the bell. Filter the signed-in user's inbox by read state, type or date. Dismissal hides a notification and preserves its record.

API clients can discover the permitted filters and columns with `GET /api/v1/reports`. Use `GET /api/v1/reports/{id}/rows` for paginated previews and `POST /api/v1/reports/{id}/export` with a JSON `filters` object for CSV. Existing domain report URLs remain available. The holdings PDF uses `GET /api/v1/reports/holdings-sheet?userId={id}`.

## Phase 6B operations

Apply migrations with `npm run db:migrate` and regenerate the client with `npm run db:generate` before starting the API. The HTTP server starts the [job catalogue](apps/api/src/jobs/catalogue.ts) by default in Asia/Karachi. Set `SCHEDULER_ENABLED=false` to disable timers while preparing a database or running a manual-only instance. CLI seed and test contexts do not start timers.

- Open [Settings → Jobs](docs/screenshots/phase-6b/jobs.png) with `jobs.run` to check the last result, next run and history. Under `/api/v1`, use `GET /jobs`, `GET /jobs/runs` and `POST /jobs/{name}/run` with `{}`. Check the recorded outcome before retrying. Concurrent attempts can be skipped. Financial closes also require `reports.finance`.
- Open [Settings → Status](docs/screenshots/phase-6b/status.png) with `settings.read` or call `GET /api/v1/admin/status`. The backup check alerts admins if no dump is found in `BACKUP_DIR` (default `/backups`) or the newest dump is over 26 hours old. Schedule external backups and test restores separately. Set `DATABASE_VOLUME_DIR` only when the API can see a directory on the database filesystem. Unavailable readings appear as dashes.
- Before enabling retention, configure `DATABASE_RETENTION_URL` for `ims_retention` and persist `AUDIT_ANCHOR_PATH` and `AUDIT_ARCHIVE_DIR` outside the database volume. Review retention settings before first startup.
- **Disposable demo only.** A System Admin with `jobs.run` can reset the seed in Settings when `NODE_ENV=demo`, `DEMO_MODE=true`, `ENABLE_DB_RESET=true` and `SEED_MODE=small` or `full`. Check that owner and application URLs point to the same disposable database. Confirm with `RESET DEMO`. The optional re-date control moves seed scenarios to today. Reset clears existing data and sessions, reseeds and verifies the audit chain. Sign in again afterward.

## Operations and guides

- [Admin runbook](docs/ops/runbook.md): start and restart order, backup, restore drill, keys, audit checks, routine.
- [Deployment guide](docs/ops/deployment-guide.md) and the reverse proxy example `docker/proxy/Caddyfile`.
- Backup and restore scripts: `scripts/ops/backup.sh`, `scripts/ops/restore.sh`.
- [Entity relationship diagram](docs/ops/erd.md), [user guides per role](docs/guides/README.md), [UAT script](docs/ops/uat-script.md).

## Production

```bash
NODE_ENV=production SEED_MODE=none npm run db:seed        # reference data only
npm run admin:create -- --role SYSTEM_ADMIN --name "Full Name" --email person@company.com
npm run admin:create -- --role SUPER_ADMIN  --name "Full Name" --email person@company.com --force
```

`admin:create` makes one named administrator per call with a generated one-time temporary password, printed once and never stored in clear, with `mustChangePassword` true. It refuses to run on a database that already has users unless `--force` is given (so the second command above needs it). The shared demo password is never set in production, and the API refuses to start in production if a `@outfitted.demo` account still accepts it. In `demo`, set `DEMO_MODE=true` and protect the deployment with basic auth or an IP allow list.

## Environment variables

Validated at startup by `apps/api/src/config/env.schema.ts` (zod). `.env.example` lists them with local defaults. Secrets come from the environment or a secret store, never from the repository.

| Variable                                                                                          | Default                                         | Purpose                                                                    |
| ------------------------------------------------------------------------------------------------- | ----------------------------------------------- | -------------------------------------------------------------------------- |
| `NODE_ENV`                                                                                        | `development`                                   | `development`, `test`, `demo` or `production`                              |
| `DATABASE_URL`                                                                                    | required                                        | `ims_app` connection (pooled on Neon)                                      |
| `DATABASE_OWNER_URL`                                                                              | none                                            | `ims_owner` direct connection: migrations, reset, Prisma CLI               |
| `DATABASE_RETENTION_URL`                                                                          | none                                            | `ims_retention` direct connection                                          |
| `DATABASE_ADMIN_URL`                                                                              | `postgresql://postgres@localhost:5432/postgres` | Superuser for `db:bootstrap` on self-hosted servers                        |
| `IMS_OWNER_PASSWORD`, `IMS_APP_PASSWORD`, `IMS_RETENTION_PASSWORD`                                | from the URLs                                   | Role passwords for bootstrap and the Docker database                       |
| `POSTGRES_PASSWORD`                                                                               | `postgres`                                      | Superuser password of the Compose database                                 |
| `DB_SEED`                                                                                         | `false`                                         | `true` makes `db:setup` run the seed                                       |
| `SEED_MODE`                                                                                       | by `NODE_ENV`                                   | `none`, `small`, `full`                                                    |
| `ENABLE_DB_RESET`                                                                                 | unset                                           | Must be `true` for `db:reset` (development, test, demo only)               |
| `API_PORT`                                                                                        | `3001`                                          | API port                                                                   |
| `JWT_SECRET`                                                                                      | required                                        | Token signing key (32+ random characters in production)                    |
| `AUDIT_HMAC_KEY`                                                                                  | required                                        | Key of the audit hash chain, kept outside the database (32+ in production) |
| `AUDIT_ANCHOR_PATH`                                                                               | none                                            | Where the audit anchor is exported                                         |
| `CORS_ORIGIN`, `WEB_ORIGIN`                                                                       | `http://localhost:3000`                         | Origin allowlist for CORS and the Origin check (required in production)    |
| `API_PUBLIC_ORIGIN`                                                                               | none                                            | The API's own origin, allowed outside production for Swagger               |
| `COOKIE_SECRET`, `COOKIE_DOMAIN`, `COOKIE_SECURE`, `COOKIE_SAMESITE`                              | secure in production and demo; `lax`            | Cookie settings                                                            |
| `JWT_ACCESS_TTL_SECONDS`, `JWT_REFRESH_TTL_DAYS`                                                  | `900`, `7`                                      | Token lifetimes                                                            |
| `TRUST_PROXY`                                                                                     | none                                            | Express `trust proxy` (`true`, hop count or subnets)                       |
| `DEMO_MODE`                                                                                       | `false`                                         | Demo banner and login hint. Not allowed in production                      |
| `DOCS_BASIC_AUTH_USER`, `DOCS_BASIC_AUTH_PASSWORD`                                                | none                                            | Enable Swagger behind basic auth in production                             |
| `MAIL_DRIVER`, `MAIL_FROM`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_SECURE` | `log`                                           | Mail (the log driver prints instead of sending)                            |
| `LOG_LEVEL`                                                                                       | `log`                                           | `error`, `warn`, `log`, `debug`, `verbose`                                 |
| `NEXT_PUBLIC_API_URL`                                                                             | `http://localhost:3001`                         | API URL for the web app                                                    |

## Testing

```bash
npm test                 # unit tests (no database needed)
npm run test:e2e         # integration tests: resets the local `ims` database through scripts/db/reset.sh, then runs them
npm run db:verify        # role script and integrity layer on a throwaway database (needs a superuser connection)
npm run ci:migrations    # migration drift guard
```

`test:e2e` is destructive for the database named in `DATABASE_URL`: it empties every table. Use a development database, never a shared one. The suite includes the audit chain and tamper tests, auth, roles, the route inventory (`rbac-routes`: every route has a permission or is public, every mutation is audited), the seed (`seed.e2e-spec.ts`, small mode: counts, idempotency, chain, demo login, production refusals) and the role script (`scripts-roles.e2e-spec.ts`, wrapping `scripts/db/verify-integrity.sh`; it skips itself without a superuser connection and restores the role passwords afterwards).

CI (`.github/workflows/ci.yml`) runs on every pull request: `npm ci`, lint and format check, type check, a PostgreSQL 16 service, the role script then `migrate deploy`, grant checks, the migration drift guard, unit tests, integration tests, the route inventory, a seed from a reset database run twice, the build, the dependency audit (exceptions with reasons and expiry in `.audit-exceptions.json`) and the role-script job.

## Project layout

```text
apps/api/                NestJS API (Prisma, PostgreSQL)
  prisma/schema.prisma   data model; prisma/migrations holds the table migration and the hand-written integrity migration (SRS 4.6)
  prisma/seed.ts         entry of `npm run db:seed`
  db/reset.sql           the reset run by scripts/db/reset.sh
  src/audit              hash-chained audit service, verifier, `audit-verify` CLI
  src/auth, users, rbac  login and sessions, users, roles, permission catalogue, two-person admin changes
  src/settings           settings registry and service
  src/purchases, receipts, disposals    Phase 5 workflows and Finance summaries
  src/seed               seed runner and services; src/cli/create-admin.ts is `admin:create`
  src/common, config, prisma, health
  test/                  integration tests (*.e2e-spec.ts); unit tests sit next to the code (*.spec.ts)
apps/web/                Next.js (App Router) + Tailwind, skeleton
packages/shared/         types and constants shared by api and web
scripts/db/              role bootstrap, migrate, setup, reset, integrity verification
scripts/ci/              migration drift guard, dependency audit gate
docker/initdb/           role and database bootstrap SQL
docs/                    SRS, gap audit, Neon setup
```

## Workflow

Each phase is built on its own branch (`phase/<n>-<name>` or `feature/...`) and merged through a pull request into `main`. Migrations are forward-only. Never edit `uq_`, `ix_`, `ck_` or `trg_` objects through `prisma migrate dev`: delete any generated `DROP` of them from the migration SQL (the drift guard fails the build otherwise).
