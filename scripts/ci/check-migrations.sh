#!/usr/bin/env bash
# Migration drift guard (SRS 8.2.5 "Migration drift", 4.6.12).
#
# Prisma does not know the objects of the hand-written integrity migration (partial and expression indexes, CHECK
# constraints, triggers, functions, the audit tables), so `prisma migrate dev` proposes to drop them. This script
# makes sure that never reaches a migration file or a database:
#
#   1. static: no migration may DROP INDEX / DROP CONSTRAINT / DROP TRIGGER on a uq_, ix_, ck_ or trg_ name
#      unless the same name is created again later in the migration history;
#   2. database (when DATABASE_OWNER_URL is set and psql exists): every such object, trigger and function that
#      the migrations create exists in the migrated database;
#   3. database: `prisma migrate diff` from the migrated database to schema.prisma shows nothing beyond the known,
#      allow-listed differences Prisma cannot express (below). Anything else is real drift between
#      schema.prisma and the migrations.
#
#   scripts/ci/check-migrations.sh            static check, plus the database checks when a database is configured
#   CHECK_MIGRATIONS_STATIC_ONLY=1 ...        static check only
set -uo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/../db/lib.sh"
MIG_DIR="${MIGRATIONS_DIR:-$REPO_ROOT/apps/api/prisma/migrations}"
fail=0
bad() { echo "  FAIL  $*" >&2; fail=1; }
ok()  { echo "  ok    $*"; }

# ---- 1. static ---------------------------------------------------------------------------------------------------
echo "== static: protected objects are never dropped for good"
all="$(mktemp)"; trap 'rm -f "$all"' EXIT
for f in $(ls "$MIG_DIR"/*/migration.sql | sort); do
  # strip SQL line comments, keep one statement-ish line per source line, remember the migration name
  sed -E 's/--.*$//' "$f" | awk -v m="$(basename "$(dirname "$f")")" '{ print m "\t" $0 }'
done > "$all"

drops="$(grep -Eio 'DROP[[:space:]]+(INDEX|CONSTRAINT|TRIGGER)([[:space:]]+IF[[:space:]]+EXISTS)?[[:space:]]+(CONCURRENTLY[[:space:]]+)?"?(uq_|ix_|ck_|trg_)[A-Za-z0-9_]+' "$all" | sed -E 's/.*"?((uq_|ix_|ck_|trg_)[A-Za-z0-9_]+)$/\1/I' | sort -u)"
if [ -z "$drops" ]; then
  ok "no DROP INDEX / CONSTRAINT / TRIGGER on uq_, ix_, ck_ or trg_ objects in $(ls "$MIG_DIR"/*/migration.sql | wc -l) migrations"
else
  for name in $drops; do
    # line numbers (in history order) of the last drop and the last creation of this name
    last_drop="$(grep -nEi "DROP[[:space:]]+(INDEX|CONSTRAINT|TRIGGER)([[:space:]]+IF[[:space:]]+EXISTS)?[[:space:]]+(CONCURRENTLY[[:space:]]+)?\"?$name\\b" "$all" | tail -1 | cut -d: -f1)"
    last_make="$(grep -nEi "(CREATE[[:space:]]+(UNIQUE[[:space:]]+)?INDEX([[:space:]]+(CONCURRENTLY|IF[[:space:]]+NOT[[:space:]]+EXISTS))*|ADD[[:space:]]+CONSTRAINT|CREATE[[:space:]]+TRIGGER)[[:space:]]+\"?$name\\b" "$all" | tail -1 | cut -d: -f1)"
    if [ -n "$last_make" ] && [ "$last_make" -gt "$last_drop" ]; then ok "$name is dropped and re-created later"; else bad "$name is dropped and never re-created (delete that statement from the generated migration, SRS 4.6.12)"; fi
  done
fi

# ---- 2 and 3. database -----------------------------------------------------------------------------------------------
if [ -n "${CHECK_MIGRATIONS_STATIC_ONLY:-}" ] || [ -z "${DATABASE_OWNER_URL:-}" ] || ! command -v psql >/dev/null 2>&1; then
  echo "== database checks skipped (static only, or no DATABASE_OWNER_URL / psql)"
else
  echo "== database: every protected object created by the migrations exists"
  q() { psql_as "$DATABASE_OWNER_URL" -qtA -c "$1"; }
  missing=0; checked=0
  for name in $(grep -Eio '(CREATE[[:space:]]+(UNIQUE[[:space:]]+)?INDEX[[:space:]]+(IF[[:space:]]+NOT[[:space:]]+EXISTS[[:space:]]+)?"?(uq_|ix_)[A-Za-z0-9_]+|ADD[[:space:]]+CONSTRAINT[[:space:]]+"?(uq_|ck_)[A-Za-z0-9_]+)' "$all" | sed -E 's/.*[[:space:]]"?((uq_|ix_|ck_)[A-Za-z0-9_]+)$/\1/' | sort -u); do
    checked=$((checked+1))
    n="$(q "SELECT (SELECT count(*) FROM pg_class WHERE relname = '$name' AND relkind = 'i') + (SELECT count(*) FROM pg_constraint WHERE conname = '$name')")"
    [ "${n:-0}" -ge 1 ] || { bad "missing in the database: $name"; missing=1; }
  done
  for name in $(grep -Eio 'CREATE[[:space:]]+(OR[[:space:]]+REPLACE[[:space:]]+)?TRIGGER[[:space:]]+"?[A-Za-z0-9_]+' "$all" | sed -E 's/.*[[:space:]]"?([A-Za-z0-9_]+)$/\1/' | sort -u); do
    checked=$((checked+1))
    n="$(q "SELECT count(*) FROM pg_trigger WHERE tgname = '$name' AND NOT tgisinternal")"
    [ "${n:-0}" -ge 1 ] || { bad "trigger missing in the database: $name"; missing=1; }
  done
  for name in $(grep -Eio 'CREATE[[:space:]]+(OR[[:space:]]+REPLACE[[:space:]]+)?FUNCTION[[:space:]]+"?[A-Za-z0-9_]+' "$all" | sed -E 's/.*[[:space:]]"?([A-Za-z0-9_]+)$/\1/' | sort -u); do
    checked=$((checked+1))
    n="$(q "SELECT count(*) FROM pg_proc WHERE proname = '$name'")"
    [ "${n:-0}" -ge 1 ] || { bad "function missing in the database: $name"; missing=1; }
  done
  [ "$missing" -eq 0 ] && ok "$checked indexes, constraints, triggers and functions present"

  echo "== database: schema.prisma and the migrations agree (prisma migrate diff)"
  diff_out="$(cd "$REPO_ROOT/apps/api" && DATABASE_URL="$DATABASE_OWNER_URL" npx prisma migrate diff --from-url "$DATABASE_OWNER_URL" --to-schema-datamodel prisma/schema.prisma --script 2>&1)"
  rc=$?
  if [ $rc -ne 0 ]; then bad "prisma migrate diff failed: $diff_out"; else
    # Known differences Prisma cannot express, all of them the "drop what Prisma does not know" kind:
    #  - DROP INDEX of the raw ix_/uq_ indexes (GIN, trigram, BRIN, text_pattern_ops, partial and expression indexes)
    #  - DROP TABLE of the audit hash-chain tables, which are not in schema.prisma on purpose (SRS 4.6.11)
    #  - the generated column stock_count_lines.variance (DROP DEFAULT)
    leftover="$(printf '%s\n' "$diff_out" | awk -v RS= -v ORS='\n\n' '
      /DROP INDEX "(ix_|uq_)[A-Za-z0-9_]+";/ { next }
      /DROP TABLE "(audit_chain_head|audit_chain_anchor|audit_retention_config)";/ { next }
      /ALTER TABLE "stock_count_lines" ALTER COLUMN "variance" DROP DEFAULT;/ { next }
      /^-- This is an empty migration/ { next }
      { print }')"
    if [ -z "$(printf '%s' "$leftover" | tr -d '[:space:]')" ]; then ok "no drift beyond the known raw-SQL objects"; else bad "schema.prisma and the migrated database differ:"; printf '%s\n' "$leftover" >&2; fi
    # Whatever Prisma would drop, it must never touch a constraint or a trigger.
    if printf '%s\n' "$diff_out" | grep -Eiq 'DROP[[:space:]]+(CONSTRAINT|TRIGGER)[[:space:]]+"?(uq_|ck_|trg_)'; then bad "prisma migrate diff would drop a uq_, ck_ or trg_ object"; fi
  fi
fi

echo
if [ "$fail" -eq 0 ]; then echo "check-migrations: OK"; else echo "check-migrations: FAILED" >&2; exit 1; fi
