# Admin runbook

For the System Admin who runs Outfitted IMS. It covers backup, restore, keys, restart order, audit checks and the daily routine (SRS NFR-BAK-08, NFR-MNT-11, DOC-RUNBOOK). Commands run from the repository root of the server unless stated.

## 1. What runs where

| Part | What it is | Port |
| --- | --- | --- |
| `db` | PostgreSQL 16. Roles `ims_owner` (migrations, backup), `ims_app` (the API), `ims_retention` (audit purge) | 5432 |
| `migrate` | One-shot container that applies migrations as `ims_owner` and exits | none |
| `api` | NestJS API and the job scheduler. Health: `/api/v1/health` (alive), `/api/v1/health/ready` (database and migrations) | 3001 |
| `web` | Next.js web app | 3000 |
| proxy | Caddy example in `docker/proxy/Caddyfile`, HTTPS in front of both | 443 |

Volumes: `pgdata` (database), `attachments` (uploaded files and import credential files), `audit` (the daily audit head export and purge archive, kept outside the database so a database rewind can be detected; copy it off the server with the backups), `backups` (dumps; mount a different disk or host in production, NFR-BAK-05).

## 2. Start, stop and restart order

Start order: `db` → `migrate` → `api` → `web` → proxy. `docker compose up -d` does this because each service waits for the one before it to be healthy.

Stop order: proxy → `web` → `api` → `db`. Never stop `db` first: running jobs would fail halfway.

All services restart on their own after a server reboot (`restart: unless-stopped`). Check with `docker compose ps`: `api` and `web` must say `healthy`.

After an update: `git pull`, `docker compose build`, `docker compose up -d`. The `migrate` container applies new migrations before the API starts. Migrations only go forward; to undo one, restore a backup (section 4).

## 3. Backup

- Schedule: every night at 02:00 PKT. Add to the server's crontab (`crontab -e`), with the environment file in place:
  `0 2 * * * cd /opt/outfitted && BACKUP_DIR=/mnt/backup/ims bash scripts/ops/backup.sh >> /var/log/ims-backup.log 2>&1`
  The server clock should be Asia/Karachi, or convert 02:00 PKT to UTC (21:00 the day before).
- What it writes to `BACKUP_DIR`: `ims-YYYY-MM-DD.dump` (the database), `ims-attachments-YYYY-MM-DD.tar.gz` (attachment folder) and, for the first backup of each month, `ims-monthly-YYYY-MM.*`.
- Retention: 30 days of daily files and 12 monthly copies (`BACKUP_KEEP_DAYS`, `BACKUP_KEEP_MONTHS`).
- Put `BACKUP_DIR` on a different disk or host from the database. Encrypt it if it is off-site (for example an encrypted volume, or copy to a bucket with server-side encryption).
- The `backup-check` job runs daily at 03:30. If the newest `.dump` is older than 26 hours, every System Admin gets a `BACKUP_FAILED` notice. The status page (Settings → Status) shows the backup age.
- The key `AUDIT_HMAC_KEY` and the `.env` file are NOT in the backup. Keep a copy in the company password manager (section 6).

Run one by hand: `BACKUP_DIR=/mnt/backup/ims bash scripts/ops/backup.sh`.

## 4. Restore

### Restore drill (before go-live, then every quarter)

1. `DATABASE_ADMIN_URL=postgresql://postgres:<password>@<host>:5432/postgres bash scripts/ops/restore.sh /mnt/backup/ims/ims-<date>.dump /mnt/backup/ims/ims-attachments-<date>.tar.gz`
2. The script restores into a scratch database `ims_restore_check`, prints row counts, runs the audit chain checks (every check must print zero rows) and reads the attachment archive. It drops the scratch database at the end (`KEEP=1` keeps it).
3. Add a line to the drill log in section 9: date, dump used, minutes taken, result, who ran it. The target is under 4 hours (RTO) with at most 24 hours of lost work (RPO).

### Restore for real (database lost or damaged)

1. Tell people the system is down. `docker compose stop web api`.
2. Make a safety copy of whatever is left: `docker compose exec db pg_dump -U postgres -Fc ims > /tmp/ims-before-restore.dump` (skip if the database does not start).
3. Recreate the database: `psql "$DATABASE_ADMIN_URL" -c 'DROP DATABASE IF EXISTS ims' -c 'CREATE DATABASE ims'`, then `npm run db:bootstrap` to recreate the three roles and their grants.
4. `pg_restore --no-owner --dbname "$DATABASE_OWNER_URL" ims-<date>.dump` (use the owner connection so ownership and grants end up right).
5. Restore attachments: `tar -xzf ims-attachments-<date>.tar.gz -C <attachment volume path>`.
6. `docker compose up -d`. Open Settings → Status and Audit log → Verify: it must say the chain is intact.
7. Work done since the backup is lost. Tell people the date and time of the backup.

## 5. Audit trail

- The audit log is append-only and hash-chained. The `audit-verify` job checks the whole chain every night at 02:30 and raises `AUDIT_CHAIN_BROKEN` to System Admins if a row was edited, removed or inserted.
- "Chain OK" on the status page means no row changed since it was written. It does not mean the actions were correct.
- A break is serious: do not "fix" rows. Keep the server as it is, take a database dump, and compare it with the last backup (`scripts/ops/restore.sh` on yesterday's dump shows where the chain differs). Report it to the CEO (Super Admin).
- To check by hand: Audit log → Verify in the web app (System Admin or Super Admin), or `psql "$DATABASE_URL" -f scripts/db/audit-chain-verify.sql` (every query must return zero rows).
- Old rows are purged only by the `audit-purge` job under `ims_retention`, after the retention setting (`retention.auditYears`), and it leaves an anchor row so the chain still verifies.

## 6. Secrets and keys

| Secret | Where | If you change it |
| --- | --- | --- |
| `JWT_SECRET` | `.env` / secret store | Everyone is signed out once. Safe to rotate: set a new value, restart `api`. |
| `AUDIT_HMAC_KEY` | `.env` / secret store | Do NOT rotate. Existing audit rows were hashed with it; with another key the chain check fails for the old rows. Keep a copy in the password manager and the sealed envelope of the System Admin. If it leaks, tell the CEO and plan a controlled re-key as a code change, not an environment edit. |
| `IMS_*_PASSWORD`, `POSTGRES_PASSWORD` | `.env` | Change in the database with `ALTER ROLE`, then in `.env`, then restart `migrate`, `api`. `npm run db:bootstrap` re-syncs role passwords from the URLs. |
| Demo password `Demo#2026!` | seed only | Never exists in production. The API refuses to start in production if a demo account still accepts it. |

Never put these in a ticket, chat or the repository. `.env` is not committed.

## 7. Jobs

26 scheduled jobs run inside the API (Settings → Jobs): audit verify, backup check, approval reminders and escalation, loan overdue ladder, low stock, warranty and license alerts, daily digest, leaver anonymisation, cleanups. The status page shows the last run and result of each. A failed job raises `JOB_FAILED` to System Admins. Run one by hand from Settings → Jobs (Run now) or `POST /api/v1/jobs/<name>/run`. Jobs store dates, so a job missed while the server was down catches up on the next run.

## 8. Routine

| When | What |
| --- | --- |
| Every morning | Open Settings → Status: backup age under 26 hours, audit chain OK, no failed jobs, disk space. |
| Weekly | Look at the notification inbox for `JOB_FAILED`, `BACKUP_FAILED`, `AUDIT_CHAIN_BROKEN`. Check Settings → Users for locked accounts and pending admin role changes. |
| Monthly | Check that a monthly backup copy exists. Review the System Admin and Super Admin lists. |
| Quarterly | Restore drill (section 4). Record it below. |

Common problems: a user is locked out (Settings → Users → Unlock); the API is not ready (read `docker compose logs api`; usually a pending migration or wrong password in `.env`); QR labels open the wrong address (set `PUBLIC_WEB_URL`); emails are not sent (SMTP is not built, the in-app inbox is the channel).

## 9. Restore drill log

| Date | Dump used | Minutes | Result | Run by |
| --- | --- | --- | --- | --- |
| 2026-12-22 | local test dump (scripts checked on the development machine, 432 KB) | 1 | OK, row counts and audit chain checks clean | Claude (script test, not the production drill) |
| | | | | |

The first real drill, on the production server with a real backup, must be done and written here before go-live.
