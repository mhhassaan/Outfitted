#!/usr/bin/env bash
# Empty the application tables and reset the audit chain head (SRS 4.6.15).
# Runs as the owner (DATABASE_OWNER_URL) via apps/api/db/reset.sql.
# Forbidden in production. ENABLE_DB_RESET defaults to true in demo, false elsewhere.
#
#   scripts/db/reset.sh            migrate deploy, then reset
#   scripts/db/reset.sh --seed     migrate deploy, then reset and seed in one transaction (`npm run db:reset`)
#   RESET_SKIP_MIGRATE=1 scripts/db/reset.sh   reset only (used by the test suites)
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
load_env
need_cmd psql; need_cmd node
: "${DATABASE_OWNER_URL:?DATABASE_OWNER_URL is required}"

case "${NODE_ENV:-}" in
  development|test|demo) ;;
  *) die "db reset is forbidden unless NODE_ENV is development, test or demo (NODE_ENV='${NODE_ENV:-}')" ;;
esac
reset_enabled="${ENABLE_DB_RESET-}"
if [ "${ENABLE_DB_RESET+x}" != x ] && [ "$NODE_ENV" = demo ]; then reset_enabled=true; fi
case "$(printf '%s' "$reset_enabled" | tr '[:upper:]' '[:lower:]' | sed 's/^[[:space:]]*//;s/[[:space:]]*$//')" in
  1|true|yes|on) ;;
  *) die "db reset needs ENABLE_DB_RESET=true" ;;
esac

if [ -z "${RESET_SKIP_MIGRATE:-}" ]; then "$DB_SCRIPTS_DIR/migrate.sh" deploy; fi

echo "db reset: emptying $(url_part "$DATABASE_OWNER_URL" database) on $(url_part "$DATABASE_OWNER_URL" host)"
if [ "${1:-}" = "--seed" ]; then
  echo "db reset: seeding (SEED_MODE=${SEED_MODE:-default for NODE_ENV=$NODE_ENV})"
  (cd "$REPO_ROOT" && npm run db:seed -w @outfitted/api -- --reset)
else
  psql_as "$DATABASE_OWNER_URL" \
    -c "SET ims.environment = '${NODE_ENV}'" \
    -f "$REPO_ROOT/apps/api/db/reset.sql"
fi
echo "db reset: done"
