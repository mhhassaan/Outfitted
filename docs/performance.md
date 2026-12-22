# Performance: slow screen navigation

This document explains why screens felt slow, what we changed, and how to measure it again.

## Finding

On a local database, every screen of a production build answers in under 120 ms. The screens are not slow in the code
itself. They are slow when the database is far away (for example a hosted Neon database).

Every database statement then costs one network round trip. The API sent many statements one after the other.
At 120 ms for each round trip, 20 statements in a row take 2.4 seconds.

Two patterns caused most of the delay:

1. **One query for each relation level.** Prisma loads `include` relations with one extra query for each level, in a
   chain. The asset list sent 8 queries in a row.
2. **Work for every page.** The approver banner called `GET /me/waiting` on every page. That call sends about 50 queries
   for all eight sources, and it runs again every minute and each time the tab gets focus.

## Changes

| Change                                                                                                                                                                                  | Where                                                            |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| All reads that load relations (`include` or a relational `select`) now use one joined SQL statement (`relationLoadStrategy: 'join'`). A call can still choose `'query'`.                | `PrismaService` (`withRelationJoins`), schema preview feature `relationJoins` |
| The banner calls the new `GET /me/waiting/banner`. It reads only approval steps. It runs only for users who can approve. It runs every 2 minutes, not every minute.                      | `me.controller.ts`, `approver-banner.tsx`                        |
| The full waiting list reads 3 sources at a time, not 1.                                                                                                                                  | `waiting.service.ts`, `common/map-limit.ts`                      |
| The approval list and the approval source load the subject of each row 6 rows at a time, not one row at a time.                                                                          | `approval-queries.service.ts`, `approvals.source.ts`             |
| The employee list finds the floor of all desks in one query, not one query for each employee.                                                                                            | `employees.service.ts`                                           |
| A setting is read once for each request. A later change shows in the next request.                                                                                                      | `settings.service.ts`                                            |

## Measurements

Conditions: production build, full demo data (`SEED_MODE=full`), API on the delay proxy at 120 ms for each round trip,
one signed-in CEO account, one request for each endpoint, time to the full response.

| Endpoint                | Before | After   |
| ----------------------- | ------ | ------- |
| `/assets` (25 rows)     | 1.97 s | 0.31 s  |
| `/employees` (25 rows)  | 2.02 s | 0.80 s  |
| `/requests` (25 rows)   | 2.96 s | 0.80 s  |
| `/approvals` (50 rows)  | 3.83 s | 1.49 s  |
| `/me/waiting` (screen)  | 4.18 s | 1.26 s  |
| Banner on every page    | 4.18 s | 0.88 s  |
| `/dashboard`            | 5.06 s | 2.60 s  |
| `/auth/me`              | 0.50 s | 0.51 s  |

Without the delay (local database) all of these stay under 120 ms, before and after.

## Still open

- The dashboard still needs about 2.6 s at 120 ms. Its panels run in parallel, but each panel has its own chain of
  queries. The panels are cached for 60 seconds for each user, so only the first load is slow.
- `/auth/me` and every other call pay about 4 round trips for session and permission checks. A cache for the
  permission lookup must not weaken the audit trail or the permission checks, so we did not change it here.
- Deploy the API in the same region as the database. This removes most of the cost for every query.

## How to measure again

1. `npm run db:reset` with `SEED_MODE=full`, then `npm run build`.
2. `DELAY=60 node scripts/perf/delay-proxy.mjs` (60 ms each way).
3. Start the API with a `DATABASE_URL` that uses port 5433 (same user and database). Start the web app.
4. Sign in and call each endpoint with `curl -w '%{time_total}'`. Compare with and without the proxy.
5. To count the statements of one call, set `log_statement = 'all'` in Postgres and count the `ims_app` lines.
