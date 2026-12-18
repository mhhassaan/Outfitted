# Handoff for OpenAI Codex

Written 2026-12-18 by Claude (Claude Code) at the owner's request, before a usage limit stops further work. Read this file first, then `docs/Outfitted-IMS-SRS-v1.3.md` (the requirements) and `README.md` (commands, roster, env variables). Facts here were taken from the repository and the project notes; anything marked **Unverified** was not checked in code.

## 1. Product goal

Outfitted IMS is an office Inventory Management System for a software house of 100 to 200 employees in one building (3 floors). It manages IT equipment and other assets, consumables (stationery, pantry), purchases, stock, employee assignments, returns, maintenance and repairs, pool loans, software licenses and subscriptions (Jira, Stripe, Claude Code, VPS, ...), disposal, depreciation and reports.

Decisions from the owner (Hassaan) that shape everything:

- **Audit trail is the most important feature.** Append-only, hash-chained log; every business write is audited; denied attempts too.
- **Everything configurable by management**, not hardcoded: categories, item types, custom fields, roles and permissions, approval rules, kits, limits, settings. Lifecycle statuses stay fixed.
- Web only, local email and password auth (no SSO). Currency PKR. Company owns all equipment. HR runs onboarding and offboarding. Consumables are served per floor.
- Approvers: department heads (purchase limit PKR 100,000), Finance head, CTO, CEO. The CEO is Super Admin but view and decide only for operations.
- Employee floor is its own field, never derived from the desk. A pending disposal sets a `disposalPending` flag and leaves the asset status unchanged.
- Synthetic seed data. No fixed deadline: build the full system per SRS, no stubs.

## 2. Requirements

`docs/Outfitted-IMS-SRS-v1.3.md` (also `.docx`) is the source of truth (IEEE 29148 style, 110 screens SCR-xx, 432 FRs, BR-xxx business rules, 278 endpoints, 26 jobs). `docs/Outfitted-IMS-SRS-gap-audit.md` is the audit that produced v1.3. Section 9.1.1 is the phase plan with exit checks; section 4.9 is the seed spec; section 5.1.1 the UI rules (UI-001..027). When code and SRS disagree, read the SRS decision log (section 10) before changing either.

## 3. Stack and architecture

- Monorepo with **npm workspaces** (not pnpm): `apps/api`, `apps/web`, `packages/shared`. Node 22 (`.nvmrc`).
- API: NestJS (modular monolith), Prisma, PostgreSQL 16, Jest, Supertest, Swagger at `/api/docs`. Web: Next.js 15 App Router, Tailwind 4, Base UI, TanStack Query, react-hook-form.
- Three DB roles with separate duties: `ims_owner` (migrations only), `ims_app` (the API, seed and jobs; no DDL, cannot UPDATE or DELETE audit tables), `ims_retention` (audit purge only).
- `AuditService` plus the hash chain (HMAC with `AUDIT_HMAC_KEY`) was built before everything else. Writes go through `PrismaService.runInTx` (nestjs-cls). Integrity rules Prisma cannot declare live in a hand-written SQL migration (`uq_`, `ix_`, `ck_`, `trg_` objects).
- Permission guard on every route (`rbac-routes` e2e spec asserts every route has a permission or is public, and every mutation is audited). Approvals use one generic engine via `ApprovalSubjectHandler`; new approval subjects (purchases, disposals, short close) plug into it.
- Sensitive admin changes (roles, approver settings, approval rules) use the two-person admin change flow.
- Seed writes through the real services (never raw inserts), idempotent, resumable.
- Cost fields are masked unless the caller has `assets.cost.read`; the web shows "Restricted".

## 4. Repository layout

```
apps/api/prisma/        schema.prisma, migrations (3 so far), seed.ts
apps/api/src/           audit, auth, users, rbac, settings, master, assets, employees,
                        requests, approvals, stock, licenses, maintenance, loans, me,
                        seed, cli, common, config, prisma, health
apps/api/test/          *.e2e-spec.ts (integration); unit tests sit next to code (*.spec.ts)
apps/web/app/(app)/     screens (dashboard, assets, employees, requests, approvals, stock, licenses, tickets, loans, audit, settings ...)
apps/web/components/    ui (design system), data-table, forms, shell
apps/web/lib/           api/* typed modules, session, format
packages/shared/        shared types and constants
scripts/db/             bootstrap-roles, migrate, setup, reset, verify-integrity
scripts/ci/             migration drift guard, dependency audit gate
docs/                   SRS, gap audit, neon-setup.md, ui-direction.md, web-conventions.md, screenshots/phase-N
```

## 5. Conventions

- **UI:** `docs/ui-direction.md` is binding (quiet, dense, fast; motion follows frequency; Base UI, cmdk, Sonner, cva, recharts; light and dark; keyboard first; tables are the product). `docs/web-conventions.md` says how to add a resource module, list screen and forms (URL-synced filters, `<Money>`, `<DateText>`, sentence-case enums via `StatusBadge`, `useCan` only hides things, the API decides).
- **UI rule from Hassaan (not yet applied, see section 9):** never show end users role or permission info on dashboards ("you can open N screens with your roles", "Your access"). Role/permission info belongs only under Settings > Roles and permissions, and the account profile (which shows the user's roles). Hide what a user cannot use. A denied page says plainly "You don't have access, ask your admin", with no permission codes.
- **Backend:** forward-only migrations; never let `prisma migrate dev` drop `uq_`, `ix_`, `ck_`, `trg_` objects (delete such `DROP`s from generated SQL, the drift guard fails CI otherwise). Every write is audited. Money in PKR. Jobs write a `JobRun` row and a `job.run` audit row, are idempotent, and currently run via `POST /jobs/<name>/run`.
- Run `npm run format` before committing (CI runs `format:check`).

## 6. Local setup

```bash
cp .env.example .env     # never commit .env
npm ci
npm run db:generate
npm run build -w @outfitted/shared
# get a database (below), then:
DB_SEED=true npm run db:setup     # roles if missing -> migrate as ims_owner -> seed as ims_app
npm run dev:api                   # http://localhost:3001  (Swagger /api/docs)
npm run dev:web                   # http://localhost:3000
```

Demo logins: all `@outfitted.demo`, password `Demo#2026!` (for example `ceo@`, `cto@`, `finance.head@`, `hr@`, `it@`, `store@`, `sysadmin@`, `lead@`, `employee@`). Full roster in README.

**Local Postgres:** Docker (`docker compose up -d db`) or a local server with superuser (`DATABASE_ADMIN_URL`); `db:setup` bootstraps the roles. In the cloud sandbox used so far, Postgres 16 ran via `pg_ctlcluster` with the `postgres` password set to `postgres` (approved by the owner).

**Neon (current shared database, decided 2026-12-17):** see `docs/neon-setup.md`. Variables:

| Variable                                     | Role                            | Host                                                                     |
| -------------------------------------------- | ------------------------------- | ------------------------------------------------------------------------ |
| `DATABASE_URL`                               | `ims_app`                       | pooled (`-pooler`), `sslmode=require&pgbouncer=true&connection_limit=10` |
| `DATABASE_OWNER_URL`                         | `neondb_owner`                  | direct, `sslmode=require`                                                |
| `DATABASE_RETENTION_URL`                     | `ims_retention`                 | direct                                                                   |
| `IMS_APP_PASSWORD`, `IMS_RETENTION_PASSWORD` | passwords the bootstrap assigns | n/a                                                                      |

Plus `JWT_SECRET`, `AUDIT_HMAC_KEY` (32+ chars in production), `WEB_ORIGIN`/`CORS_ORIGIN`. At the time of writing **`DATABASE_OWNER_URL` and `DATABASE_URL` for Neon were still to be supplied by Hassaan**; ask him, never invent or commit them. Real values live only in `.env` or a secret store.

**Seeding:** `SEED_MODE` is `full` (150 users, 400 assets, 90 days stock history), `small` (30 users, about 60 assets, default under `NODE_ENV=test`) or `none` (production). Seeding Neon from Pakistan is very slow (every statement is a round trip; full can take over an hour). Use `SEED_MODE=small` first, raise `DB_TX_TIMEOUT_MS`/`DB_TX_MAX_WAIT_MS` (the seed already allows 10 minutes), and expect resumable reruns (steps are skipped when present). The Phase 5 to-do includes progress lines and batching.

## 7. Tests and CI

```bash
npm run lint && npm run format:check && npm run typecheck
npm test                      # unit (342 passing at end of Phase 4)
npm run build -w @outfitted/shared && npm run test:e2e   # resets the local DB first! never point at a shared DB
npm run db:verify             # roles/integrity on a throwaway DB (needs superuser; not on Neon)
npm run ci:migrations
```

Phase 4 baseline: e2e 510 passing, 1 skipped. CI (`.github/workflows/ci.yml`) must be green on every PR: lint, format, types, migrations, unit, e2e, route inventory, seed twice, build, dependency audit. Re-run only failing specs while fixing (`npx jest -c test/jest-e2e.json <file>` in `apps/api`).

## 8. Git workflow

- Repo: github.com/mhhassaan/Outfitted. **One descriptive branch and one PR per phase** (for example `feature/phase-5-purchasing-disposal-depreciation`). Never push to `main`.
- **Hassaan squash-merges PRs himself** in the GitHub UI (for Verified commits). Open the PR, do not merge it.
- Commits are authored as `mhhassaan <mh.hassaan03@gmail.com>`. Keep the Co-Authored-By trailer for the AI that did the work (for Codex, use its own co-author line).
- PR descriptions must list **everything done on the branch in detail** (modules, endpoints, screens, seed, tests, known gaps), like PR #5. A PR template may exist; mirror its headings.
- Hassaan wants **screenshots of new screens** committed under `docs/screenshots/phase-N/` (1440px desktop; mobile for My items and scan).
- Update the README phase table and seed notes in every phase.

## 9. State of the project

| Phase | Scope                                                                                                 | State                                                                                   |
| ----- | ----------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| 1     | Foundation, audit, auth, roles                                                                        | Merged, PR #1                                                                           |
| 2     | Master data, assets, assignments, joiner/leaver/mover, audit screens                                  | Merged, PR #2                                                                           |
| 3     | Requests, approvals, consumable stock                                                                 | Merged, PR #3                                                                           |
| 4     | Licenses, maintenance, loans, request license/return lines, `GET /me/waiting`, approval-rules builder | Merged, PR #5 (PR #4 was the remote-seed fix, also merged)                              |
| 5     | Purchasing, disposal, depreciation                                                                    | **Not started.** No `feature/phase-5*` branch exists on the remote (checked 2026-12-18) |
| 6     | Reports, dashboards, notifications, jobs, hardening                                                   | Not started                                                                             |

### Phase 5 scope (SRS 9.1.1 and the SRS purchasing/disposal/depreciation sections)

Purchase requests, quotes, approval bands (lower bound inclusive, upper bound exclusive; PKR 500,000 falls in the top band; dept head limit PKR 100,000), purchase orders, goods receipts (a receipt creates assets and stock in one transaction), short close and receipt reversal, vendor returns, tax and withholding fields. Disposal proposal, approval, wipe record where required, one write-off and disposal chain, completion. Straight-line depreciation, live book value (never below salvage value), cost-field masking. Seed adds in-flight purchases, a disposal and a write-off, created through the services. Exit checks: PKR 650,000 and PKR 500,000 purchases both follow the top-band chain; disposal needs approval; book value respects salvage. Plug purchases, disposals and short close into the generic approval engine as new subjects. Menu entries for these screens currently show the 404 page.

Also do in Phase 5 (agreed with Hassaan):

1. **Dashboard role-text rule:** remove the "You can open N screens with your role" and "Your access" cards; apply the plain access-denied page; profile shows the user's roles; Settings shows full permissions.
2. Seed: progress lines plus faster, batched steps for the new seed content (Neon is very slow).
3. Phase 4 leftovers that need disposal/purchasing: disposal on a confirmed loan loss, BR-225 loaner offer on loan-to-repair.

### Known gaps and leftovers

- **Phase 4 leftovers:** borrower acknowledgement of a loan (BR-044) not built; report-lost is a row action, not its own dialog (SCR-108); licenses CSV importer; department-spend report R31; USAGE_BASED licenses keep the monthly amount in `costPerSeat`; vendor-returns waiting items have no link target; `EmployeesService.contractsEnding` reads `contract.alertDays` which is missing from the settings registry.
- **No scheduler:** jobs run only through `POST /jobs/<name>/run`. The cron runner belongs to Phase 6 (all 26 jobs of SRS 5.4 including `audit-purge`).
- **Slow navigation:** the owner reported that moving between screens in the web app is slow. Cause **not investigated** (suspects: remote Neon latency from Pakistan, unbatched API calls per screen, no prefetch or caching, dev-mode compilation). Profile API timings per screen first; add indexes and batching, TanStack Query caching, and `next build` production checks. Treat as a Phase 6 performance item at the latest.
- **Slow Neon seed:** see section 6.
- **Security review requested, not done:** Hassaan asked for a security review after noticing credentials appearing in a URL. What exactly he saw is **Unverified** (the details were not recorded). Check first: whether any `DATABASE_*` string, token, password or session value ends up in a browser URL, query string, log line, error message, Swagger link, redirect, or the committed docs; that auth uses httpOnly cookies and never query parameters; that `.env` is git-ignored and no secret was ever committed (`git log -p -S` for `postgresql://` and `JWT_SECRET`); that API request logging masks query strings. If a real credential was exposed, tell Hassaan so he can rotate it. Then run the `security-review` pass on the whole repo, and fix findings on their own branch and PR. SRS Phase 6 also lists security tests.
- Nothing else is known to be broken; the Phase 4 PR reported lint clean and all tests green.

### Remaining phases

Phase 5 (above), then Phase 6: reports (including R31), dashboards, saved views, formula-safe CSV exports, notification inbox, the cron runner for all jobs, admin status page, demo reset and re-date, seed completion in full mode, performance check, accessibility pass, restore test, security tests, user guide per role, admin runbook, ERD, final README, deployment readiness checklist (SRS 9.6), UAT (8.2.7). Done means SRS 9.5 holds for the whole system.

## 10. How to work

1. Read the SRS sections for the phase and the matching module code (Phase 4 modules are good templates: `apps/api/src/licenses`, `loans`, `maintenance`, and their web screens).
2. Branch from latest `main`, build API, then web, then seed, then e2e tests, then screenshots, then README.
3. Keep every write audited and every route permission-guarded, or `rbac-routes` fails.
4. Open the PR with a detailed description and stop. Do not merge.
5. Save durable decisions in the PR description and in this file (update section 9 as phases complete).
