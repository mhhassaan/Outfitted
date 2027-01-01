# Deployment guide

How to put Outfitted IMS on one office server (SRS 9.6, NFR-DEP). Read the runbook (`runbook.md`) for day-to-day operation.

## What you need

- A Linux server with Docker and Docker Compose, 2 CPU cores, 4 GB RAM, 40 GB disk, plus a separate disk or host for backups.
- A name such as `ims.company.com` that points to the server, ports 80 and 443 open.
- About one hour.

## Steps

1. **Get the code**: `git clone https://github.com/mhhassaan/Outfitted.git /opt/outfitted && cd /opt/outfitted`.
2. **Create `.env`** from `.env.example` (`cp .env.example .env`) and set every value below. Use long random values (for example `openssl rand -base64 32`).

   | Variable | Value |
   | --- | --- |
   | `NODE_ENV` | `production` |
   | `JWT_SECRET`, `AUDIT_HMAC_KEY` | two different random secrets. Save both in the password manager. `AUDIT_HMAC_KEY` must never change later. |
   | `POSTGRES_PASSWORD`, `IMS_OWNER_PASSWORD`, `IMS_APP_PASSWORD`, `IMS_RETENTION_PASSWORD` | four different random passwords |
   | `WEB_ORIGIN`, `PUBLIC_WEB_URL` | `https://ims.company.com`. `PUBLIC_WEB_URL` is the address printed in QR labels, so use the final one. |
   | `BACKUP_HOST_DIR` | folder of the backup disk, for example `/mnt/backup/ims` |
   | `SEED_MODE` | `none` (production never gets demo data) |

   Build the web image with `NEXT_PUBLIC_API_URL=https://ims.company.com/api/v1` so the browser calls the same address.
3. **Start**: `docker compose up -d --build`. The database container creates the three roles on its first start; `migrate` creates the tables; `api` and `web` then start.
4. **Load the reference data and create the first administrator** (roles, permissions, settings; no demo data):
   ```bash
   docker compose run --rm -e SEED_MODE=none api npm run db:seed -w @outfitted/api
   docker compose run --rm api npm run admin:create -w @outfitted/api -- --role SYSTEM_ADMIN --name "Full Name" --email person@company.com
   docker compose run --rm api npm run admin:create -w @outfitted/api -- --role SUPER_ADMIN --name "CEO Name" --email ceo@company.com --force
   ```
   Each command prints a one-time password once; the person must change it at first sign-in.
5. **HTTPS**: install Caddy (or any reverse proxy) with `docker/proxy/Caddyfile`, name edited. Check `https://ims.company.com/api/v1/health/ready` says ready.
6. **Set it up** in the web app as System Admin: departments, locations, categories, users (or CSV import), approver positions (Settings → Limits). Everything configurable is under Settings.
7. **Backups**: add the cron line from the runbook, run one backup by hand, then do the first restore drill and write it in the runbook.
8. **Go-live checklist**: SRS 9.6.1 (`docs/Outfitted-IMS-SRS-v1.3.md`). Also: demo users do not exist, `/api/docs` returns 404, the status page shows backup age and chain OK, a test user can sign in over HTTPS.

## Demo or test server

Set `NODE_ENV=demo`, `DEMO_MODE=true`, `SEED_MODE=small` or `full`, protect the site with basic auth or an IP allow list. Demo logins are in the README. Reset with `npm run db:reset` (refused in production).

## Updating

`git pull && docker compose up -d --build`. Take a backup first (`bash scripts/ops/backup.sh`).

## Not included

Email delivery (SMTP) is not built; users get their notices in the in-app inbox. There is no offline mode and no single sign-on.
