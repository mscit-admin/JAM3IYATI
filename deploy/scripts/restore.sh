#!/usr/bin/env bash
# Restores a backup produced by backup.sh into TARGET_DATABASE_URL (which must be empty or disposable).
# Usage: TARGET_DATABASE_URL=... BACKUP_DIR=... STAMP=20260101T000000Z [STORAGE_DIR=...] [BACKUP_PASSPHRASE=...] ./restore.sh
set -euo pipefail
: "${TARGET_DATABASE_URL:?TARGET_DATABASE_URL is required}"
: "${STAMP:?STAMP is required}"
BACKUP_DIR="${BACKUP_DIR:-./backups}"
cd "$BACKUP_DIR"
sha256sum -c "manifest-$STAMP.sha256"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
for f in *"$STAMP"*; do
  case "$f" in
    *.enc) openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -in "$f" -out "$TMP/${f%.enc}" -pass env:BACKUP_PASSPHRASE ;;
    manifest-*) ;;
    *) cp "$f" "$TMP/" ;;
  esac
done
pg_restore --no-owner --no-privileges --exit-on-error --dbname="$TARGET_DATABASE_URL" "$TMP/jam3iyati-db-$STAMP.dump"
if [ -n "${STORAGE_DIR:-}" ] && [ -f "$TMP/jam3iyati-files-$STAMP.tar.gz" ]; then
  mkdir -p "$STORAGE_DIR" && tar -C "$STORAGE_DIR" -xzf "$TMP/jam3iyati-files-$STAMP.tar.gz"
fi
echo "restored $STAMP"
