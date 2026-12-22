#!/usr/bin/env bash
# Restore a backup into a SCRATCH database and prove it is usable (NFR-BAK-04, restore drill).
#
#   scripts/ops/restore.sh /backups/ims-2026-12-22.dump [attachments.tar.gz]
#
# Never restores over the live database. It creates `ims_restore_check` (override with RESTORE_DB) on the server
# of DATABASE_ADMIN_URL, restores into it, prints row counts, verifies the audit hash chain and drops the scratch
# database unless KEEP=1. Record the date, the dump used, the elapsed time and the result in docs/ops/runbook.md
# (section "Restore drill log"). The target RTO is 4 hours (NFR-BAK-02).
# To really recover a lost database, follow the runbook (section "Restore for real").
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/../db/lib.sh"
load_env
need_cmd pg_restore; need_cmd psql
dump="${1:?usage: restore.sh <dump file> [attachments.tar.gz]}"
[ -f "$dump" ] || die "no such file: $dump"
ADMIN="${DATABASE_ADMIN_URL:?DATABASE_ADMIN_URL is required (a superuser connection)}"
DB="${RESTORE_DB:-ims_restore_check}"
export PGPASSWORD="$(url_part "$ADMIN" password)"
args=(--host "$(url_part "$ADMIN" host)" --port "$(url_part "$ADMIN" port)" --username "$(url_part "$ADMIN" user)")
started=$(date +%s)
psql "${args[@]}" -d postgres -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS \"$DB\"" -c "CREATE DATABASE \"$DB\""
pg_restore "${args[@]}" --dbname "$DB" --no-owner --exit-on-error "$dump"
echo "== row counts"
psql "${args[@]}" -d "$DB" -At -c "select 'users', count(*) from users union all select 'assets', count(*) from assets union all select 'audit_logs', count(*) from audit_logs"
echo "== audit chain (every query below must print zero rows)"
psql "${args[@]}" -d "$DB" -v ON_ERROR_STOP=1 -f "$(dirname "${BASH_SOURCE[0]}")/../db/audit-chain-verify.sql"
if [ -n "${2:-}" ]; then
  [ -f "$2" ] || die "no such file: $2"
  echo "== attachments: $(tar -tzf "$2" | wc -l) entries readable"
fi
echo "restore drill OK in $(( $(date +%s) - started )) s (target: under 4 hours)"
[ "${KEEP:-0}" = 1 ] || psql "${args[@]}" -d postgres -c "DROP DATABASE \"$DB\"" >/dev/null
