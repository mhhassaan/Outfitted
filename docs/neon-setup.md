# Running Outfitted IMS on Neon

Neon is serverless PostgreSQL. It works for the demo and for small deployments. This page covers the three database roles, the two kinds of connection string, and the commands. Nothing here is a secret: all passwords below are placeholders you choose, and the real values go into `.env` (which is git-ignored) or your host's secret store. Never commit `.env`.

## 1. Create the project

1. Create a Neon project with PostgreSQL 16 and a database (the default is `neondb`, owned by the role `neondb_owner`).
2. In the Neon console open **Connect** and copy two connection strings for the database: the **pooled** one (host contains `-pooler`) and the **direct** one (no `-pooler`). Both need `sslmode=require`.

## 2. Pooled versus direct URLs

| | Host | Use for | Why |
| --- | --- | --- | --- |
| Pooled | `ep-xxxx-pooler.<region>.aws.neon.tech` | The running API and the seed (`DATABASE_URL`) | PgBouncer in transaction mode shares few connections among many clients. Prisma needs `pgbouncer=true` on it |
| Direct | `ep-xxxx.<region>.aws.neon.tech` | Migrations, role bootstrap, reset, retention job (`DATABASE_OWNER_URL`, `DATABASE_RETENTION_URL`) | Migrations take advisory locks and run DDL, which the pooler does not support |

The scripts refuse a `-pooler` host for the owner URL.

## 3. Roles on Neon

Neon gives you no superuser and the database already exists, so the layout differs a little from a self-hosted server (SRS 4.6.13):

| Role | Who | Created by |
| --- | --- | --- |
| `ims_owner` (plays the part) | Neon's `neondb_owner` | Already exists. Owns the schema and tables; used by migrations and the dev reset only |
| `ims_app` | The API, the seed, every job. No DDL, cannot UPDATE or DELETE the audit tables | `npm run db:bootstrap` |
| `ims_retention` | The audit purge and anonymisation job only | `npm run db:bootstrap` |

`npm run db:bootstrap` detects a `*.neon.tech` owner URL and runs `scripts/db/roles.neon.sql` as `neondb_owner` over the direct host. It creates `ims_app` and `ims_retention` and sets their grants. It is idempotent.

## 4. Configure `.env`

```bash
cp .env.example .env
```

Replace the local database block with:

```bash
# Pooled host, ims_app: the app and the seed
DATABASE_URL=postgresql://ims_app:<APP_PASSWORD>@ep-xxxx-pooler.<region>.aws.neon.tech/neondb?sslmode=require&pgbouncer=true&connection_limit=10
# Direct host, neondb_owner: migrations, bootstrap, reset
DATABASE_OWNER_URL=postgresql://neondb_owner:<NEON_OWNER_PASSWORD>@ep-xxxx.<region>.aws.neon.tech/neondb?sslmode=require
# Direct host, ims_retention: the purge job
DATABASE_RETENTION_URL=postgresql://ims_retention:<RETENTION_PASSWORD>@ep-xxxx.<region>.aws.neon.tech/neondb?sslmode=require

# Passwords the bootstrap gives to the two roles it creates (choose long random values)
IMS_APP_PASSWORD=<APP_PASSWORD>
IMS_RETENTION_PASSWORD=<RETENTION_PASSWORD>
```

Which variable goes where:

- `DATABASE_URL` (pooled, `ims_app`) is the only database variable the running API needs. Deploy it to the application server.
- `DATABASE_OWNER_URL` (direct, owner) stays on the machine or pipeline that runs migrations. Do not deploy it to application servers.
- `DATABASE_RETENTION_URL` (direct, `ims_retention`) goes only to the retention job.
- `DATABASE_ADMIN_URL` is not used on Neon.
- URL-encode special characters in passwords (`@` becomes `%40`).

Also set `JWT_SECRET` and `AUDIT_HMAC_KEY` to long random values (32 or more characters are required in production), and `CORS_ORIGIN` to the real web origin.

## 5. Create the schema and load data

```bash
npm ci
npm run db:generate
DB_SEED=true npm run db:setup      # bootstrap ims_app and ims_retention, migrate as owner, seed as ims_app
```

For a demo database that is the end: sign in as `ceo@outfitted.demo` (see the roster in the README). For production use `SEED_MODE=none` and create the administrators with `npm run admin:create`, see the README section "Production".

`db:reset` works on Neon too, as long as `NODE_ENV` is `development`, `test` or `demo` and `ENABLE_DB_RESET=true`. It empties every table including the audit log. Never enable it on a production branch.

## 6. Checks and troubleshooting

- `curl http://localhost:3001/api/v1/health/ready` reports the database, applied migrations and the audit chain head.
- `npm run audit-verify -w @outfitted/api` recomputes the audit chain through the pooled connection.
- Cold start: a suspended compute takes a second or two to wake up; the first request after a pause can be slow. Raise `connect_timeout` in the URL (for example `&connect_timeout=15`) if the first call times out.
- `permission denied` on migrate: the owner URL is pointing at `ims_app`. Use `neondb_owner` on the direct host.
- `prepared statement ... already exists`: the pooled URL is missing `pgbouncer=true`.
- Migration or bootstrap hangs: you are using the `-pooler` host. Switch to the direct host.
- `db:verify` (`scripts/db/verify-integrity.sh`) needs a superuser to create a throwaway database, so run it against local PostgreSQL or CI, not Neon.

## Seeding a remote database

Every statement is a network round trip, and the seed writes through the real services (each write plus its
audit row), so a far-away Neon project is slow: `SEED_MODE=full` (400 assets, 90 days of stock history) can take
well over an hour from another continent.

- Use `SEED_MODE=small` (about 60 assets) for a first look: `$env:SEED_MODE="small"; npm run db:seed`.
- Better, run the seed from a machine near the database (same region), for example a small cloud VM or Codespace.
- `db:seed` allows 10-minute transactions (`DB_TX_TIMEOUT_MS`, `DB_TX_MAX_WAIT_MS`) and prints progress. A blank value in `.env` is the same as no value.
- If the connection drops, `db:seed` does not stop. A transaction that lost its connection (Prisma `P2028`, `P1017`) runs again, up to 4 times (`DB_TX_RETRIES`). If a drop happens outside a transaction, the seed starts again, up to 4 runs. Work that is already done is skipped.
- `npm run db:reset` empties the database in one short transaction. Then it seeds in many small transactions. If the seed stops, run `npm run db:seed` to continue (use the same `SEED_MODE`). The web demo reset still uses one transaction.
- A re-run uses the seed mode of the first run. If you do not set `SEED_MODE`, the seed finds the mode in the database and tells you. If you set a different `SEED_MODE`, the seed stops before it writes anything and tells you which mode to use.
- The asset step is resumable: after an interruption just run `npm run db:seed` again; registered assets,
  assignments, life events and printed label sheets are skipped. The stock history and request steps are
  all-or-nothing by design: if one of them fails halfway, `npm run db:reset` (development only) and seed again.
