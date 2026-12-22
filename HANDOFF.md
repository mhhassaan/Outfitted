# Outfitted IMS — engineering handoff

## Resume here

**Phase 6B is merged. Phase 6C.1 is next.** The last implementation merge was [PR #10](https://github.com/mhhassaan/Outfitted/pull/10) at `ce19ce8`. The owner merged it after CI passed. No release sign-off has been recorded.

Start with `git status -sb` and `git fetch origin main`. Check `git log --first-parent --oneline -8 origin/main` for work after this handoff. With a clean tree, branch from the latest main for the SRS coverage review. See [section 9](#9-state-of-the-project) for the takeover history and [the Phase 6C plan](#phase-6c-plan) for the first deliverable. The operations branch is historical.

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

**Seeding:** `SEED_MODE` is `full` (150 users, 1,200 assets, 90 days stock history), `small` (30 users, about 120 assets, default under `NODE_ENV=test`) or `none` (production). Seeding Neon from Pakistan is very slow (every statement is a round trip; full can take over an hour). Use `SEED_MODE=small` first, raise `DB_TX_TIMEOUT_MS`/`DB_TX_MAX_WAIT_MS` (the seed already allows 10 minutes), and expect resumable reruns (steps are skipped when present). Phase 5 adds stage progress and batched lookups.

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

- Repo: github.com/mhhassaan/Outfitted. **One descriptive branch and one PR per substantial milestone** (for example `feature/phase-5-purchasing-disposal-depreciation`). Never push to `main`.
- **Hassaan merges PRs himself** in the GitHub UI. Open the PR and leave the merge to him.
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
| 6     | Reports, dashboards, notifications, jobs, hardening                                                   | 6A merged in #9, 6B merged in #10, 6C pending              |

### Where Codex took over

The starting point was `9ec988a`, the [original handoff in PR #6](https://github.com/mhhassaan/Outfitted/pull/6). Main already contained Phase 4 ([#5](https://github.com/mhhassaan/Outfitted/pull/5)), the remote seed improvements in #4 and the login URL and security fixes in [#7](https://github.com/mhhassaan/Outfitted/pull/7). The owner deferred further security review and asked Codex to proceed with Phase 5. The following three implementation PRs cover the work since takeover.

To review what each phase changed, run `git diff --stat 9ec988a 114f067`, then compare the next consecutive merge hashes below. Use `git log --oneline --no-merges b84f097..ce19ce8` for the individual operations commits, including the fixes made during CI.

### Phase 5 implementation

[PR #8](https://github.com/mhhassaan/Outfitted/pull/8) merged at `114f067`. Review [the screens](docs/screenshots/phase-5) alongside `apps/api/src/purchases`, `receipts` and `disposals`.

- **Requests and quotes.** Low stock, unfulfilled request lines and exhausted license seats can initiate purchases. Quote selection retains evidence. Gross value determines approval routing. At PKR 100,000 the requester needs three quotes or a documented exception.
- **Ordering and delivery.** Approved requests become orders with printable PDFs. A price increase above tolerance (5% by default) appends an approval cycle without replacing earlier decisions. Partial deliveries keep remaining quantities open. High-value short closes go to Finance.
- **Inventory and Finance.** Accepted receipts create assets, stock movements or license seats. Rejected items remain open for replacement. Vendor returns track debit notes. Reversals undo unused receipts and their inventory movements. Spend and withholding reports exclude reversals.
- **Disposal and loss.** A pending disposal blocks reassignment and checkout. Completion records wipe evidence, freezes book value and calculates gain or loss. Write-offs go through the holder’s manager and Finance. Confirmed loan loss opens a write-off and recovery cancels an open chain. Repair loaners link back to their source records.
- **Integration.** Reused the approval registry, audit service and custody workflows. Added three forward migrations, seed scenarios and integration coverage. Removed dashboard permission summaries. After this PR the owner requested smaller commits, so subsequent phases split API, screens, tests and documentation by completed unit.

### Phase 6A implementation

[PR #9](https://github.com/mhhassaan/Outfitted/pull/9) merged at `b84f097`. See [the screens](docs/screenshots/phase-6a) and the API modules `dashboard`, `reports`, `snapshots` and `notifications`.

- **Dashboard.** Personal counts and pending approvals stay live. Other panels cache results for up to one minute per user and permission scope. Preserve those boundaries when profiling slow navigation.
- **Reports.** The R1–R36 catalogue, row previews and exports enforce domain access, team scope and cost visibility. HR has a names-only holder view. Saved filters live in the browser per user and page. CSV exports use applied filters, formula-safe text, a UTF-8 BOM and a 50,000-row limit. R32 prints a person’s holdings as a PDF.
- **Financial closes.** R6 uses book values and an append-only monthly depreciation schedule. R31 groups department spend by kind and July–June financial year. R33 reads the frozen June close. Retrying a close preserves the first snapshot. Phase 6A introduced manual closes and 6B scheduled them.
- **Inbox.** The bell displays the unread count and latest 50 alerts. The inbox filters by date, type and read state. Users can mark items read or unread, dismiss them and follow links to the relevant records.

### Phase 6B implementation

[PR #10](https://github.com/mhhassaan/Outfitted/pull/10) merged at `ce19ce8`. See [Jobs](docs/screenshots/phase-6b/jobs.png) and [Status](docs/screenshots/phase-6b/status.png).

- The dispatcher unifies scheduled and manual execution, records skipped and failed attempts and prevents overlapping runs of the same job. Scheduled work includes inventory alerts, license and loan follow-up, maintenance, approval reminders, delegation windows, employee transitions, clearance and contract reminders, admin expiry and the financial closes.
- Daily digests use pending work and notification preferences. Consistency and backup checks alert administrators. Audit verification exports chain heads. Dedicated retention work covers archives, expired tokens, imports, notifications, job history and leaver anonymisation. The reset path reads permission grants inside the active transaction to avoid blocking on its own locks.

- `apps/api/src/jobs/catalogue.ts` defines the 26 SRS schedules plus the monthly R6 depreciation close. `dispatcher.ts` uses Karachi business dates and PostgreSQL transaction advisory locks. Only the HTTP entry point starts timers. Set `SCHEDULER_ENABLED=false` for manual-only operation. Never enable automatic retention against a database you intend to keep without checking its policy, credentials and archive volume.
- The jobs console at `/settings/jobs` uses `GET /jobs`, `GET /jobs/runs` and `POST /jobs/{name}/run`. All need `jobs.run`. Financial closes also require `reports.finance`. Destructive jobs refuse simulated dates. Check the JobRun status and affected counts, since a completed HTTP request can report a failed job.
- `/settings/status` calls `GET /admin/status` with `settings.read`. A missing backup directory, inaccessible migration table or remote database volume can leave readings unknown. The backup check inspects existing dumps. It does not create backups or prove recovery.
- `apps/api/src/demo` contains the guarded reset. Only use a disposable demo database. T-78 and section 9.7 specify the exact confirmation `RESET DEMO`. The caller needs the System Admin role and jobs.run, demo environment and mode, reset enabled, seed mode other than none and matching application and owner database targets. The web and CLI paths share `apps/api/db/reset.sql`. Reset logs the action on the fresh chain and invalidates existing sessions.
- Apply all forward migrations including `20261221100000_retention_jobs`. Keep the owner, application and retention URLs distinct. Never copy credentials into the handoff or PR. Check `.env.example` for scheduling, backup, archive and mail configuration.

### Verification and CI fixes

[Final PR #10 CI run](https://github.com/mhhassaan/Outfitted/actions/runs/50878502941) passed on `5d2da4d` before merge. GitHub reported 367 unit tests passed, 553 integration tests passed and one skipped, and 22 route inventory tests passed. The separate T-62 role and integrity job passed. Formatting, lint, types, migrations, repeat seeding, build and dependency audit passed. The audit still used four existing documented exceptions. Recheck their expiry before release.

These fixes explain differences between early test reports and the merged code.

- **Clearance history** (`97bdd85`). The contract fixtures introduced another leaver. The audit assertion now uses the exact event that produced the denied clearance attempt.
- **Repeat seeding** (`b74a1f9`, `9809f74`). A transactional reset gives assets identical creation times. Matching globally by time and tag paired a chair with the IT actor and caused a 403. Replay now matches by model and tag order. The regression test forces equal timestamps. Keep the category authorization check intact.
- **Dependency audit** (`516b636`). Upgraded Nodemailer from 8.0.11 to 10.6.10 for three high-severity advisories. The local SMTP loopback test passed. No new audit exception was added.
- **Karachi dates** (`05e21e3`, `5d2da4d`). Between 19:00 and midnight UTC, the business date is already tomorrow in Karachi. Stock, license and delegation fixtures now use the business calendar. All 107 tests in the affected suites passed locally during that window.

On a disposable small demo, all 27 manual handlers ran without failures. The stock-count reminder skipped outside the first working day and monthly depreciation skipped an existing close. A second API boot with timers enabled returned 27 next-run dates. Verified CLI reseed and HTTP reset with re-dating, then confirmed the prior session received 401. See [Jobs](docs/screenshots/phase-6b/jobs.png) and [Status](docs/screenshots/phase-6b/status.png). External SMTP, production-sized remote reset, long-running timers and restore from backups remain unverified.

The smoke tests above used isolated data. Never point `db:reset` or the integration suite at shared or production data.

### Audit of Phases 5 to 6B (2026-12-22)

Claude audited the Codex work against SRS v1.3 by comparing the 277 endpoint rows with the 319 routes in code, rerunning lint, typecheck and the 367 unit tests, and reading the purchasing rules. It found the two gaps below, fixed on `feature/phase-6c-kits-request-types-management`: no kit management (`/kits`, SCR-67) and no request type create or edit (SCR-68). Remaining differences: the audit list and export routes are `/audit/logs` and `/audit/logs/export` instead of `/audit` and `/audit/export`. The full SRS coverage matrix (6C.1) is still to do.

### Known gaps and leftovers

- **Request type form questions:** the type stores them, but the request form does not render them and the request has no field for the answers yet.

- **Phase 4 leftovers:** borrower acknowledgement of a loan (BR-044) not built; report-lost is a row action, not its own dialog (SCR-108); licenses CSV importer; USAGE_BASED licenses keep the monthly amount in `costPerSeat`.
- **Slow navigation:** the owner reported that moving between screens in the web app is slow. Cause **not investigated** (suspects: remote Neon latency from Pakistan, unbatched API calls per screen, no prefetch or caching, dev-mode compilation). Profile API timings per screen first; add indexes and batching, TanStack Query caching, and `next build` production checks. Treat as a Phase 6 performance item at the latest.
- **Slow Neon seed:** see section 6.
- PR #7 addressed the reported login URL issue and added web and API protections. The owner deferred further review. Phase 6 still includes security testing.

### Phase 6C plan

The following sequence is proposed for acceptance and release readiness. The owner has not signed off these stages. Keep evidence separate from assumptions and record any change to priorities here.

**6C.1 — Review SRS coverage first.** Suggested branch `docs/phase-6c-srs-coverage`. Create `docs/phase-6c-coverage.md` against a recorded main commit. The existing SRS gap audit explains how v1.3 was written. This review should compare the running implementation with v1.3.

1. Start with the phase exit criteria in 9.1.1, UAT scenarios in 8.2.7, definitions of done in 9.5 and 9.5.1, and deployment checklist in 9.6.1. Cross-reference the screen, functional requirement, business rule and test IDs for each workflow. Consult section 10 for decisions.
2. Record one row per check with the SRS reference, expected behavior, affected role, code or screen path, test or manual evidence, status and remaining action. Use **verified**, **partial**, **missing** or **unverified**. A route existing alone does not prove a workflow works.
3. Reproduce the known gaps above before prioritising fixes. Include denied access, audit history, empty states and retries. Distinguish a missing feature from an untested one. Flag release blockers and any decisions the owner needs to make.
4. Submit the coverage matrix and prioritised backlog for review. Link the evidence from this file. Keep implementation changes in subsequent PRs so reviewers can see which findings each change resolves.

| Proposed stage                      | Work and evidence to deliver                                                                                                                                                                                                                                      |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **6C.2 — Feature and seed gaps**    | Address confirmed omissions in priority order. Compare the full demo seed with SRS 4.9 on an isolated database. Record counts, scenario coverage, repeat-seed behavior and audit verification.                                                                    |
| **6C.3 — Performance**              | Reproduce slow navigation with a production web build. Measure dashboard and screen transitions, API latency, query counts and database time. Compare before and after under the same conditions. Verify that cache changes preserve permission boundaries.       |
| **6C.4 — Accessibility and mobile** | Check keyboard navigation, focus, forms, contrast and narrow layouts against the UI requirements. Include My items and scanning on mobile. Record affected routes, fixes and screenshots.                                                                         |
| **6C.5 — Operations and security**  | Restore database and attachments together in isolation. Verify audit continuity, scheduled retries, backup alerts and SMTP delivery. Revisit the deferred security review and audit exceptions with the owner. Record deployment and rollback checks under 9.6.1. |
| **6C.6 — Acceptance and release**   | Run the role-based UAT scripts in 8.2.7, collect outcomes and owner sign-off, and complete role guides, the admin runbook, ERD and README. Reconcile open issues against 9.5.1 before recommending release.                                                       |

## 10. How to work

1. Read the SRS sections for the phase and the matching module code (Phase 4 modules are good templates: `apps/api/src/licenses`, `loans`, `maintenance`, and their web screens).
2. Branch from latest `main`, build API, then web, then seed, then e2e tests, then screenshots, then README.
3. Keep every write audited and every route permission-guarded, or `rbac-routes` fails.
4. Open the PR with a detailed description and stop. Do not merge.
5. Save durable decisions in the PR description and in this file (update section 9 as phases complete).
