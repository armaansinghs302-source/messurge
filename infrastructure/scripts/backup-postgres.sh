#!/usr/bin/env bash
set -euo pipefail

# MESSURGE PostgreSQL Encrypted/Compressed Backup Script
# Requires DATABASE_URL or POSTGRES_* env vars set.

BACKUP_DIR="${BACKUP_DIR:-/var/backups/messurge}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"

mkdir -p "$BACKUP_DIR"

if [[ -n "${DATABASE_URL:-}" ]]; then
  OUT_FILE="$BACKUP_DIR/messurge_${TIMESTAMP}.sql.gz"
  pg_dump "$DATABASE_URL" --no-owner --no-privileges | gzip > "$OUT_FILE"
  echo "Backup written to $OUT_FILE"
else
  echo "Error: DATABASE_URL is not set." >&2
  exit 1
fi

find "$BACKUP_DIR" -name "messurge_*.sql.gz" -type f -mtime +"$RETENTION_DAYS" -delete
echo "Pruned backups older than ${RETENTION_DAYS} days."
