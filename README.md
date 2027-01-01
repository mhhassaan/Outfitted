# Outfitted IMS

Outfitted IMS is an office inventory system. It tracks IT equipment, assets, stationery, pantry stock, purchases, employee assignments, returns, maintenance and software licenses. It keeps a full audit trail of every change.

Stack: NestJS, Next.js, Tailwind, PostgreSQL, Prisma, Jest, Supertest and Swagger.

## Documentation

| Document                                                                            | Content                                                                                                                     |
| ----------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| [Requirements (SRS v1.3)](docs/Outfitted-IMS-SRS-v1.3.md)                           | Source of truth for the system. A `.docx` copy is in the same folder. In this file, "SRS 4.9" means section 4.9 of the SRS. |
| [Gap audit](docs/Outfitted-IMS-SRS-gap-audit.md)                                    | The audit that led to SRS v1.3                                                                                              |
| [Entity relationship diagram](docs/ops/erd.md)                                      | All 65 tables in 10 groups, with their links                                                                                |
| [Features](docs/features.md)                                                        | How purchasing, disposal, kits, request types, reports and the inbox work                                                   |
| [User guides](docs/guides/README.md)                                                | One guide for each role                                                                                                     |
| [Seed data](docs/seed.md)                                                           | Seed modes and the data the seed loads                                                                                      |
| [Configuration](docs/ops/configuration.md)                                          | All environment variables                                                                                                   |
| [Operations](docs/ops/operations.md)                                                | Scheduler, status screen, retention and demo reset                                                                          |
| [Runbook](docs/ops/runbook.md)                                                      | Start order, backup, restore drill, keys and audit checks                                                                   |
| [Deployment guide](docs/ops/deployment-guide.md)                                    | Deployment steps. The reverse proxy example is `docker/proxy/Caddyfile`.                                                    |
| [Neon setup](docs/neon-setup.md)                                                    | Use a Neon database                                                                                                         |
| [UAT script](docs/ops/uat-script.md)                                                | Acceptance test steps                                                                                                       |
| [Web conventions](docs/web-conventions.md) and [UI direction](docs/ui-direction.md) | Rules for new screens                                                                                                       |
| [SRS coverage](docs/phase-6c-coverage.md)                                           | Which SRS items the system covers                                                                                           |
| [Screenshots](docs/screenshots)                                                     | Screens of the web app                                                                                                      |

A full index is in [docs/README.md](docs/README.md).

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

## System status screen

Open Settings, then Status. The screen shows the health of the system. Each value has a fixed source.

| Value                  | Source                                                                                                                                                                                                                                                 |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Latest database backup | The API reads the newest file in the folder `BACKUP_DIR`. The backup tool (for example a nightly `pg_dump`) writes these files. The app does not make backups. If `BACKUP_DIR` is not set, the screen shows a warning and the backup is not monitored. |
| Database size          | The API asks PostgreSQL with `pg_database_size()`.                                                                                                                                                                                                     |
| Pending migrations     | The API compares the table `_prisma_migrations` with the migration folders that come with the app. It reads the table with `DATABASE_OWNER_URL`. If that variable is not set, it runs a schema check only and shows the reason.                        |
| Database disk free     | Shown only for your own server. The API reads the free space of the folder `DATABASE_VOLUME_DIR`.                                                                                                                                                      |
| Database plan usage    | Shown only for a managed cloud database. The screen shows the database size as a percent of the plan limit. An admin sets the limit in Settings (`database.planLimitGb`).                                                                              |

The screen shows if the database is a managed cloud service (for example Neon) or our own server. The variable `DATABASE_HOST_TYPE` sets this. Use `cloud` or `own`. The default is `auto`. With `auto`, the API reads the host name in `DATABASE_URL`. A known cloud host name (for example `*.neon.tech`) means cloud. All other names mean our own server.

A managed cloud provider runs the disk. The app cannot read free disk space there.

## Commands

Run all commands from the repository root.

| Command                                                                                     | Action                                                                                                                            |
| ------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `npm run dev:api` / `npm run dev:web`                                                       | Start the API (watch mode, port `API_PORT`, default 3001) or the web app (port 3000)                                              |
| `npm run build`                                                                             | Build the shared package, the API and the web app                                                                                 |
| `npm run db:setup`                                                                          | Make the roles if they are missing, run `prisma migrate deploy` as owner, then run the seed if `DB_SEED=true`                     |
| `npm run db:bootstrap`                                                                      | Make or update `ims_owner`, `ims_app` and `ims_retention`                                                                         |
| `npm run db:migrate` / `db:migrate:status` / `db:migrate:dev`                               | Apply migrations / show migration status / make a new migration (development only)                                                |
| `npm run db:seed`                                                                           | Load the seed through the application services (see [Seed data](docs/seed.md))                                                    |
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
- Sign in with a demo account (see below). The login page has a quick login panel. It lists the seeded demo accounts, and one click signs in. It shows when the seed made demo users. It never shows in production. It does not need `DEMO_MODE`.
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
  src/purchases, receipts, disposals    purchasing, receiving, disposal and Finance summaries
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
docs/                    SRS, ERD, guides, operations documents (see docs/README.md)
```

## Workflow

- Build each change on its own branch (`feature/...`, `fix/...` or `docs/...`). Merge it into `main` through a pull request.
- Migrations are forward-only.
- Do not edit `uq_`, `ix_`, `ck_` or `trg_` objects with `prisma migrate dev`. If the tool makes a `DROP` for one of them, delete that `DROP` from the migration SQL. If you do not, the drift guard fails the build.
- Write all documents, README text and pull request descriptions in ASD-STE100 Simplified Technical English.
