#!/usr/bin/env bash
set -euo pipefail

# Nightly backup of the live Supabase Postgres database for ai-sales.
#
# Policy (established 2026-11-27 after a go-live audit found no backup
# routine existed for the production database):
#   - Dump the full database (schema + data) with pg_dump in custom format
#     (-Fc), which is compressed and restorable with pg_restore.
#   - Dumps are written OUTSIDE the repo/web root, at /root/db-backups/ai-sales,
#     so they are never git-committed and never served by nginx.
#   - Keep the last 14 daily dumps; older ones are deleted automatically so
#     disk usage stays bounded.
#   - Every run appends one line to backup.log (success or failure) so a
#     human can check history without re-running anything.
#
# Usage: ./scripts/backup-db.sh
# Intended to run from cron (see deploy docs); safe to run manually too.

cd "$(dirname "$0")/.."  # repo app/ directory

BACKUP_DIR="/root/db-backups/ai-sales"
KEEP_DAYS=14
LOG_FILE="$BACKUP_DIR/backup.log"
STAMP="$(date -u +%Y%m%d_%H%M%S)"
OUT_FILE="$BACKUP_DIR/ai-sales-${STAMP}.dump"

# Dumps contain the full live customer database in plain form — keep the
# directory and every file in it readable by root only.
umask 077
mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

log() {
  echo "$(date -u +%FT%TZ) $1" >> "$LOG_FILE"
}

# .env.local may have CRLF line endings (edited on Windows); strip \r so the
# value doesn't get corrupted when read by shell tools.
DB_URL="$(grep '^SUPABASE_DB_URL=' .env.local | tr -d '\r' | cut -d= -f2-)"

if [ -z "$DB_URL" ]; then
  log "FAILED: SUPABASE_DB_URL not found in .env.local"
  exit 1
fi

if pg_dump "$DB_URL" --no-owner --no-privileges -Fc -f "$OUT_FILE" 2>>"$LOG_FILE"; then
  SIZE="$(du -h "$OUT_FILE" | cut -f1)"
  log "OK: $OUT_FILE ($SIZE)"
else
  log "FAILED: pg_dump exited non-zero, see errors above this line"
  rm -f "$OUT_FILE"
  exit 1
fi

# Rotation: delete dumps older than KEEP_DAYS.
find "$BACKUP_DIR" -maxdepth 1 -name 'ai-sales-*.dump' -mtime "+${KEEP_DAYS}" -print -delete | while read -r removed; do
  log "removed old backup: $removed"
done

# Offsite copy (added 2026-11-27): mirror the current, already-rotated local
# backup set to Backblaze B2, so losing this one VPS doesn't also lose every
# backup. `sync` (not `copy`) so the remote's retention matches local's —
# deleting an old local dump above also removes it remotely on the next run.
# A failed offsite sync is logged as a warning, not a hard failure: the local
# backup for tonight already succeeded by this point.
if rclone sync "$BACKUP_DIR" "b2-ai-sales:ai-sales-db-backups-536251" --exclude "backup.log" >>"$LOG_FILE" 2>&1; then
  log "OK: synced to offsite Backblaze B2"
else
  log "WARNING: offsite sync to B2 failed (tonight's local backup is still fine)"
fi

exit 0
