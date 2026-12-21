# Outfitted IMS — engineering handoff

## Resume here

Phase 6A merged in [PR #9](https://github.com/mhhassaan/Outfitted/pull/9) at `b84f097`. **Phase 6B, operations**, is implemented and submitted for review in [PR #10](https://github.com/mhhassaan/Outfitted/pull/10) on `feature/phase-6b-operations`. Check `git status -sb`, `git log --oneline b84f097..HEAD` and the PR on GitHub before changing anything. If the owner has merged it, fetch the new main and branch from that commit. Otherwise resume this branch and keep its review history intact.

The owner wants a separate, descriptive commit for each completed unit, as in PR #5. Keep related commits on one branch, open a detailed PR with evidence and limitations, and leave merging to the owner. If delegating, the owner requested GPT-6.3 Astra as orchestrator and GPT-6.2 Sol at medium effort for subagents where available.

Read sections 6–10 below and the relevant parts of `docs/Outfitted-IMS-SRS-v1.3.md`. For operations, start with 3.12, 5.4, SCR-73, SCR-102, T-78 and 9.7. The summaries of older phases are historical context.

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
apps/api/prisma/        schema.prisma, migrations, seed.ts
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
- **UI rule from Hassaan (applied in Phase 5):** never show end users role or permission info on dashboards ("you can open N screens with your roles", "Your access"). Role/permission info belongs only under Settings > Roles and permissions, and the account profile (which shows the user's roles). Hide what a user cannot use. A denied page says plainly "You don't have access, ask your admin", with no permission codes.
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

Plus `JWT_SECRET`, `AUDIT_HMAC_KEY` (32+ chars in production), `WEB_ORIGIN`/`CORS_ORIGIN`. Check which connections are configured without printing any credentials. Real values live only in `.env` or a secret store.

**Seeding:** `SEED_MODE` is `full` (150 users, 400 assets, 90 days stock history), `small` (30 users, about 60 assets, default under `NODE_ENV=test`) or `none` (production). Seeding Neon from Pakistan is very slow (every statement is a round trip; full can take over an hour). Use `SEED_MODE=small` first, raise `DB_TX_TIMEOUT_MS`/`DB_TX_MAX_WAIT_MS` (the seed already allows 10 minutes), and expect resumable reruns (steps are skipped when present). Phase 5 adds stage progress and batched lookups.

## 7. Tests and CI

```bash
npm run lint && npm run format:check && npm run typecheck
npm test                      # unit tests
npm run build -w @outfitted/shared && npm run test:e2e   # resets the local DB first! never point at a shared DB
npm run db:verify             # roles/integrity on a throwaway DB (needs superuser; not on Neon)
npm run ci:migrations
```

CI (`.github/workflows/ci.yml`) must be green on every PR: lint, format, types, migrations, unit, e2e, route inventory, seed twice, build, dependency audit. Re-run only failing specs while fixing (`npx jest -c test/jest-e2e.json <file>` in `apps/api`).

## 8. Git workflow

- Repo: github.com/mhhassaan/Outfitted. **One descriptive branch and one PR per phase** (for example `feature/phase-5-purchasing-disposal-depreciation`). Never push to `main`.
- **Hassaan squash-merges PRs himself** in the GitHub UI (for Verified commits). Open the PR, do not merge it.
- Commits are authored as `mhhassaan <mh.hassaan03@gmail.com>`. Keep the Co-Authored-By trailer for the AI that did the work (for Codex, use its own co-author line).
- PR descriptions must list **everything done on the branch in detail** (modules, endpoints, screens, seed, tests, known gaps), like PR #5. A PR template may exist; mirror its headings.
- Hassaan wants **screenshots of new screens** committed under `docs/screenshots/phase-N/` (1440px desktop; mobile for My items and scan).
- Update the README phase table and seed notes in every phase.

## 9. State of the project

| Phase | Scope                                                                                                 | State                                                      |
| ----- | ----------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| 1     | Foundation, audit, auth, roles                                                                        | Merged, PR #1                                              |
| 2     | Master data, assets, assignments, joiner/leaver/mover, audit screens                                  | Merged, PR #2                                              |
| 3     | Requests, approvals, consumable stock                                                                 | Merged, PR #3                                              |
| 4     | Licenses, maintenance, loans, request license/return lines, `GET /me/waiting`, approval-rules builder | Merged, PR #5 (PR #4 was the remote-seed fix, also merged) |
| 5     | Purchasing, disposal, depreciation                                                                    | Merged, PR #8                                              |
| 6     | Reports, dashboards, notifications, jobs, hardening                                                   | 6A merged in #9, 6B submitted in #10, 6C pending           |

### Phase 5 implementation

See the README for workflows and seed scenarios. Purchases, short closes, disposals and write-offs use the existing approval registry. A new purchase approval cycle appends steps after the closed chain. A write-off routes first to the holder’s manager, then to Finance. The purchasing and disposal modules use forward migrations and the existing asset, stock, license and audit services. The dashboard access cards have been removed. Phase 5 also links confirmed loan losses and repair loaners to their source records.

### Phase 6A implementation

PR #9 delivered the report catalogue, dashboard, named browser views, notification inbox and Finance snapshot commands. See README for the reporting API and close process. Use the same branch for related work and commit each logical unit as it is completed, following the granular history of PR #5. Keep API, web, test and documentation changes easy to review.

### Phase 6B implementation

- `apps/api/src/jobs/catalogue.ts` defines the 26 SRS schedules plus the monthly R6 depreciation close. `dispatcher.ts` uses Karachi business dates and PostgreSQL transaction advisory locks. Only the HTTP entry point starts timers. Set `SCHEDULER_ENABLED=false` for manual-only operation. Never enable automatic retention against a database you intend to keep without checking its policy, credentials and archive volume.
- The jobs console at `/settings/jobs` uses `GET /jobs`, `GET /jobs/runs` and `POST /jobs/{name}/run`. All need `jobs.run`. Financial closes also require `reports.finance`. Destructive jobs refuse simulated dates. Check the JobRun status and affected counts, since a completed HTTP request can report a failed job.
- `/settings/status` calls `GET /admin/status` with `settings.read`. A missing backup directory, inaccessible migration table or remote database volume can leave readings unknown. The backup check inspects existing dumps. It does not create backups or prove recovery.
- `apps/api/src/demo` contains the guarded reset. Only use a disposable demo database. T-78 and section 9.7 specify the exact confirmation `RESET DEMO`. The caller needs the System Admin role and jobs.run, demo environment and mode, reset enabled, seed mode other than none and matching application and owner database targets. The web and CLI paths share `apps/api/db/reset.sql`. Reset logs the action on the fresh chain and invalidates existing sessions.
- Apply all forward migrations including `20261221100000_retention_jobs`. Keep the owner, application and retention URLs distinct. Never copy credentials into the handoff or PR. Check `.env.example` for scheduling, backup, archive and mail configuration.

### Verification and continuation

Local verification for PR #10 used Node 24 and isolated PostgreSQL databases. Lint, formatting, type checks, both production builds, migration checks (443 protected objects) and 367 API unit tests passed. The initial end-to-end run passed 549 of 550 tests across 32 suites. The audit test selected an unrelated leaver after contract fixtures were added. It now uses the exact clearance event ID. All 35 people tests passed on rerun. The separate operations and snapshot run passed 6 tests, including the four new operations tests. Check `gh pr checks 10` for a complete run on the latest commit.

On a disposable small demo, all 27 manual handlers ran without failures. The stock-count reminder skipped outside the first working day and monthly depreciation skipped an existing close. A second API boot with timers enabled returned 27 next-run dates. Verified CLI reseed and HTTP reset with re-dating, then confirmed the prior session received 401. See [Jobs](docs/screenshots/phase-6b/jobs.png) and [Status](docs/screenshots/phase-6b/status.png). External SMTP, production-sized remote reset, long-running timers and restore from backups remain unverified.

**Next agent:** Check the PR and CI first. Resolve any failures on the operations branch. After merge, start Phase 6C on a new branch from updated main. Begin with a checklist mapping SRS 8.2.7, 9.5 and 9.6 to existing test evidence and gaps, then reconcile the full demo seed and profile the reported navigation delay. Keep the deferred security review visible in the release checklist. Do not run reset or destructive tests on shared data.

### Known gaps and leftovers

- **Phase 4 leftovers:** borrower acknowledgement of a loan (BR-044) not built; report-lost is a row action, not its own dialog (SCR-108); licenses CSV importer; USAGE_BASED licenses keep the monthly amount in `costPerSeat`.
- **Slow navigation:** the owner reported that moving between screens in the web app is slow. Cause **not investigated** (suspects: remote Neon latency from Pakistan, unbatched API calls per screen, no prefetch or caching, dev-mode compilation). Profile API timings per screen first; add indexes and batching, TanStack Query caching, and `next build` production checks. Treat as a Phase 6 performance item at the latest.
- **Slow Neon seed:** see section 6.
- PR #7 addressed the reported login URL issue and added web and API protections. The owner deferred further review. Phase 6 still includes security testing.

### Remaining phases

1. Reconcile the full demo seed with the SRS data requirements. Review the open gaps above and test report permissions, job retries and notification delivery.
2. Measure navigation and dashboard performance, run accessibility checks and test restore of both database and attachment storage in an isolated environment.
3. Run the security and acceptance checks, record evidence for SRS 8.2.7, and close the deployment checklist in 9.6.
4. Complete the role guides, admin runbook, ERD and final README. Use SRS 9.5 to assess readiness. A green build alone does not establish release readiness.

## 10. How to work

1. Read the SRS sections for the phase and the matching module code (Phase 4 modules are good templates: `apps/api/src/licenses`, `loans`, `maintenance`, and their web screens).
2. Branch from latest `main`, build API, then web, then seed, then e2e tests, then screenshots, then README.
3. Keep every write audited and every route permission-guarded, or `rbac-routes` fails.
4. Open the PR with a detailed description and stop. Do not merge.
5. Save durable decisions in the PR description and in this file (update section 9 as phases complete).
