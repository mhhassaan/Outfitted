#!/usr/bin/env bash
# One command to get a working database: `npm run db:setup`.
#   1. bootstrap roles and database, only if the owner cannot connect yet (or FORCE_BOOTSTRAP=1)
#   2. prisma migrate deploy as the owner
#   3. seed: runs `npm run db:seed` (as ims_app, SEED_MODE decides what) when DB_SEED=true
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
load_env
need_cmd psql; need_cmd node
: "${DATABASE_OWNER_URL:?DATABASE_OWNER_URL is required}"
: "${DATABASE_URL:?DATABASE_URL is required}"

if [ "${FORCE_BOOTSTRAP:-}" = 1 ] || ! psql_as "$DATABASE_OWNER_URL" -qtAc 'SELECT 1' >/dev/null 2>&1 \
   || ! psql_as "$DATABASE_URL" -qtAc 'SELECT 1' >/dev/null 2>&1; then
  echo "db:setup: roles or database missing, bootstrapping"
  "$DB_SCRIPTS_DIR/bootstrap-roles.sh"
else
  echo "db:setup: roles already exist, skipping bootstrap (FORCE_BOOTSTRAP=1 to re-run)"
fi

"$DB_SCRIPTS_DIR/migrate.sh" deploy

if [ "${DB_SEED:-false}" = true ]; then
  echo "db:setup: seeding (SEED_MODE=${SEED_MODE:-default for NODE_ENV=${NODE_ENV:-development}})"
  (cd "$REPO_ROOT" && npm run db:seed)
fi
echo "db:setup: done"
