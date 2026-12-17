#!/usr/bin/env bash
# Empty every application table, including audit_logs, and reset the audit chain head (SRS 4.6.15).
# Runs as the owner (DATABASE_OWNER_URL) in one transaction via apps/api/db/reset.sql.
# Forbidden in production: it refuses unless NODE_ENV is development, test or demo AND
# ENABLE_DB_RESET=true. reset.sql repeats the environment check inside the transaction.
#
#   scripts/db/reset.sh            migrate deploy, then reset
#   scripts/db/reset.sh --seed     migrate deploy, reset, then `npm run db:seed` (what `npm run db:reset` does)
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
[ "${ENABLE_DB_RESET:-}" = true ] || die "db reset needs ENABLE_DB_RESET=true"

if [ -z "${RESET_SKIP_MIGRATE:-}" ]; then "$DB_SCRIPTS_DIR/migrate.sh" deploy; fi

echo "db reset: emptying $(url_part "$DATABASE_OWNER_URL" database) on $(url_part "$DATABASE_OWNER_URL" host)"
psql_as "$DATABASE_OWNER_URL" \
  -c "SET ims.environment = '${NODE_ENV}'" \
  -f "$REPO_ROOT/apps/api/db/reset.sql"
if [ "${1:-}" = "--seed" ]; then
  echo "db reset: seeding (SEED_MODE=${SEED_MODE:-default for NODE_ENV=$NODE_ENV})"
  (cd "$REPO_ROOT" && npm run db:seed)
fi
echo "db reset: done"
