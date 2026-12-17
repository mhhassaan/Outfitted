#!/usr/bin/env bash
# Run the Prisma CLI as the table owner (ims_owner; neondb_owner on Neon), never as ims_app.
#
#   scripts/db/migrate.sh                 -> prisma migrate deploy   (default; forward-only, used everywhere)
#   scripts/db/migrate.sh dev --name x    -> prisma migrate dev --name x   (development only)
#   scripts/db/migrate.sh status|resolve|...  -> any other Prisma command
#
# schema.prisma has  url = env("DATABASE_URL")  (ims_app, used by the API at run time) and
# directUrl = env("DATABASE_OWNER_URL")  (used by the Prisma CLI). This wrapper also points
# DATABASE_URL at the owner connection so that every Prisma CLI command, including ones that ignore
# directUrl, runs with owner rights. On Neon, DATABASE_OWNER_URL must be the DIRECT host: migrations
# take advisory locks and run DDL, which the pooler does not support.
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
load_env
: "${DATABASE_OWNER_URL:?DATABASE_OWNER_URL is required (owner connection, direct host)}"

host="$(url_part "$DATABASE_OWNER_URL" host)"
case "$host" in *-pooler*) die "DATABASE_OWNER_URL must use the DIRECT host (no -pooler) for migrations" ;; esac

export DATABASE_URL="$DATABASE_OWNER_URL"
cd "$REPO_ROOT/apps/api"
if [ "$#" -eq 0 ]; then set -- deploy; fi
case "$1" in
  deploy|dev|status|resolve|reset|diff) set -- migrate "$@" ;;
esac
exec npx prisma "$@"
