#!/usr/bin/env bash
# Create (or re-sync) the database roles ims_owner / ims_app / ims_retention and their grants
# (SRS 4.6.13, 9.3). Idempotent: safe to run on every deploy.
#
# Two modes, chosen by DB_BOOTSTRAP_MODE=local|neon|auto (default auto: "neon" when the owner URL
# points at *.neon.tech):
#
#   local  A superuser creates the roles and the database (docker/initdb/00-roles.sql).
#          Admin connection:  DATABASE_ADMIN_URL  (default postgresql://postgres@localhost:5432/postgres)
#          Owner role:        ims_owner, from DATABASE_OWNER_URL.
#
#   neon   No superuser. The existing database owner (neondb_owner) acts as ims_owner; only ims_app and
#          ims_retention are created (scripts/db/roles.neon.sql). Connects with DATABASE_OWNER_URL, which
#          must be the DIRECT host (no -pooler), as that role.
#
# Passwords come from IMS_OWNER_PASSWORD / IMS_APP_PASSWORD / IMS_RETENTION_PASSWORD, or else from the
# password inside DATABASE_OWNER_URL / DATABASE_URL / DATABASE_RETENTION_URL. They are handed to psql
# through the environment, never on the command line.
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
load_env
need_cmd psql; need_cmd node

: "${DATABASE_OWNER_URL:?DATABASE_OWNER_URL is required}"
: "${DATABASE_URL:?DATABASE_URL is required}"
: "${DATABASE_RETENTION_URL:?DATABASE_RETENTION_URL is required}"

mode="${DB_BOOTSTRAP_MODE:-auto}"
if [ "$mode" = auto ]; then
  if is_neon_url "$DATABASE_OWNER_URL"; then mode=neon; else mode=local; fi
fi

export IMS_APP_PASSWORD="${IMS_APP_PASSWORD:-$(url_part "$DATABASE_URL" password)}"
export IMS_RETENTION_PASSWORD="${IMS_RETENTION_PASSWORD:-$(url_part "$DATABASE_RETENTION_URL" password)}"
[ -n "$IMS_APP_PASSWORD" ] || die "no password for ims_app (set IMS_APP_PASSWORD or put it in DATABASE_URL)"
[ -n "$IMS_RETENTION_PASSWORD" ] || die "no password for ims_retention (set IMS_RETENTION_PASSWORD or put it in DATABASE_RETENTION_URL)"

case "$mode" in
  local)
    export IMS_OWNER_PASSWORD="${IMS_OWNER_PASSWORD:-$(url_part "$DATABASE_OWNER_URL" password)}"
    [ -n "$IMS_OWNER_PASSWORD" ] || die "no password for ims_owner (set IMS_OWNER_PASSWORD or put it in DATABASE_OWNER_URL)"
    export IMS_DB_NAME="${IMS_DB_NAME:-$(url_part "$DATABASE_OWNER_URL" database)}"
    # CREATEDB for ims_owner (Prisma shadow database for `migrate dev`) only outside production.
    if [ -z "${IMS_DEV_CREATEDB:-}" ]; then
      if [ "${NODE_ENV:-development}" = production ]; then IMS_DEV_CREATEDB=false; else IMS_DEV_CREATEDB=true; fi
    fi
    export IMS_DEV_CREATEDB
    admin="${DATABASE_ADMIN_URL:-postgresql://postgres@localhost:5432/postgres}"
    echo "bootstrap-roles: local mode, database '$IMS_DB_NAME' on $(url_part "$admin" host)"
    # PGPASSWORD lets \connect inside the script reuse the admin password.
    PGPASSWORD="$(url_part "$admin" password)" \
      psql_as "$admin" -f "$REPO_ROOT/docker/initdb/00-roles.sql"
    ;;
  neon)
    host="$(url_part "$DATABASE_OWNER_URL" host)"
    case "$host" in *-pooler*) die "DATABASE_OWNER_URL must use the DIRECT host (no -pooler): roles and migrations cannot run through the pooler" ;; esac
    echo "bootstrap-roles: neon mode on $host (owner role: $(url_part "$DATABASE_OWNER_URL" user))"
    psql_as "$DATABASE_OWNER_URL" -f "$DB_SCRIPTS_DIR/roles.neon.sql"
    ;;
  *) die "DB_BOOTSTRAP_MODE must be local, neon or auto" ;;
esac
echo "bootstrap-roles: done"
