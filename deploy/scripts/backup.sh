#!/usr/bin/env bash
# Creates a compressed, optionally encrypted PostgreSQL backup plus a tarball of private file storage.
# Usage: DATABASE_URL=... STORAGE_DIR=... BACKUP_DIR=... [BACKUP_PASSPHRASE=...] ./backup.sh
set -euo pipefail
: "${DATABASE_URL:?DATABASE_URL is required}"
BACKUP_DIR="${BACKUP_DIR:-./backups}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"
DB_FILE="$BACKUP_DIR/jam3iyati-db-$STAMP.dump"
pg_dump --format=custom --no-owner --no-privileges --dbname="$DATABASE_URL" --file="$DB_FILE"
if [ -n "${STORAGE_DIR:-}" ] && [ -d "$STORAGE_DIR" ]; then
  tar -C "$STORAGE_DIR" -czf "$BACKUP_DIR/jam3iyati-files-$STAMP.tar.gz" .
fi
if [ -n "${BACKUP_PASSPHRASE:-}" ]; then
  for f in "$BACKUP_DIR"/*"$STAMP"*; do
    openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt -in "$f" -out "$f.enc" -pass env:BACKUP_PASSPHRASE && rm -f "$f"
  done
fi
# Integrity manifest
( cd "$BACKUP_DIR" && sha256sum *"$STAMP"* > "manifest-$STAMP.sha256" )
# Retention (default 30 days)
find "$BACKUP_DIR" -type f -mtime +"${RETENTION_DAYS:-30}" -delete
echo "$STAMP"
