#!/usr/bin/env bash
# Nightly backup (NFR-BAK-01, NFR-BAK-03): one pg_dump plus the attachment folder, same schedule.
#
#   scripts/ops/backup.sh            -> writes BACKUP_DIR/ims-YYYY-MM-DD.dump and ims-attachments-YYYY-MM-DD.tar.gz
#
# Keeps the last BACKUP_KEEP_DAYS days (default 30) and the first backup of each month for BACKUP_KEEP_MONTHS
# months (default 12, files named ims-monthly-YYYY-MM.*). The `backup-check` job looks for *.dump files in
# BACKUP_DIR and alerts the System Admin when the newest one is older than 26 hours (NFR-BAK-06).
# BACKUP_DIR should be a different disk or host from the database (NFR-BAK-05); encrypt it if it is off-site.
# Connects as DATABASE_OWNER_URL (pg_dump needs to read every table, including the audit tables).
set -euo pipefail
. "$(dirname "${BASH_SOURCE[0]}")/../db/lib.sh"
load_env
need_cmd pg_dump; need_cmd tar
: "${DATABASE_OWNER_URL:?DATABASE_OWNER_URL is required}"
BACKUP_DIR="${BACKUP_DIR:-/backups}"
ATTACHMENT_DIR="${ATTACHMENT_DIR:-$REPO_ROOT/storage/attachments}"
KEEP_DAYS="${BACKUP_KEEP_DAYS:-30}"
KEEP_MONTHS="${BACKUP_KEEP_MONTHS:-12}"
mkdir -p "$BACKUP_DIR"

day="$(date +%Y-%m-%d)"; month="$(date +%Y-%m)"
dump="$BACKUP_DIR/ims-$day.dump"
tmp="$dump.partial"
# --format=custom is compressed and restorable with pg_restore; a partial file never looks like a finished backup.
PGPASSWORD="$(url_part "$DATABASE_OWNER_URL" password)" pg_dump \
  --host "$(url_part "$DATABASE_OWNER_URL" host)" --port "$(url_part "$DATABASE_OWNER_URL" port)" \
  --username "$(url_part "$DATABASE_OWNER_URL" user)" --format=custom --no-owner --file "$tmp" \
  "$(url_part "$DATABASE_OWNER_URL" database)"
mv "$tmp" "$dump"
if [ -d "$ATTACHMENT_DIR" ]; then
  tar -czf "$BACKUP_DIR/ims-attachments-$day.tar.gz.partial" -C "$ATTACHMENT_DIR" .
  mv "$BACKUP_DIR/ims-attachments-$day.tar.gz.partial" "$BACKUP_DIR/ims-attachments-$day.tar.gz"
fi

# the first backup of a month is also kept as the monthly copy
if ! ls "$BACKUP_DIR"/ims-monthly-"$month".* >/dev/null 2>&1; then
  cp "$dump" "$BACKUP_DIR/ims-monthly-$month.dump"
  [ -f "$BACKUP_DIR/ims-attachments-$day.tar.gz" ] && cp "$BACKUP_DIR/ims-attachments-$day.tar.gz" "$BACKUP_DIR/ims-monthly-$month.attachments.tar.gz"
fi

# retention: daily files older than KEEP_DAYS, monthly files older than KEEP_MONTHS months
find "$BACKUP_DIR" -maxdepth 1 -type f \( -name 'ims-20*.dump' -o -name 'ims-attachments-20*.tar.gz' \) -mtime +"$KEEP_DAYS" -delete
find "$BACKUP_DIR" -maxdepth 1 -type f -name 'ims-monthly-*' -mtime +"$((KEEP_MONTHS * 31))" -delete
echo "backup: $dump ($(du -h "$dump" | cut -f1))"
