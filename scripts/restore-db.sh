#!/usr/bin/env sh
# ============================================================
# Smart ERP Multi-Business Platform — Encrypted DB Restore Script
# Verifies SHA-256 checksum if present, decrypts AES-256-CBC (.enc),
# and restores to PostgreSQL or SQLite based on DATABASE_URL.
# Usage: DATABASE_URL=... [BACKUP_ENCRYPTION_KEY=...] ./scripts/restore-db.sh <backup-file>
# ============================================================
set -eu

if [ "$#" -lt 1 ]; then
  echo "Usage: $0 <backup-file (.sql.gz | .sql.gz.enc | .db.gz | .db.gz.enc)>" >&2
  exit 1
fi

INPUT_FILE="$1"
DATABASE_URL="${DATABASE_URL:-file:./dev.db}"

if [ ! -f "$INPUT_FILE" ]; then
  echo "[restore] ERROR: Backup file not found: ${INPUT_FILE}" >&2
  exit 1
fi

if [ -f "${INPUT_FILE}.sha256" ] && command -v sha256sum >/dev/null 2>&1; then
  echo "[restore] Verifying SHA-256 checksum..."
  sha256sum -c "${INPUT_FILE}.sha256"
fi

TMP_GZ="$(mktemp /tmp/erp-restore-XXXXXX.gz)"
cleanup() { rm -f "$TMP_GZ"; }
trap cleanup EXIT

case "$INPUT_FILE" in
  *.enc)
    if [ -z "${BACKUP_ENCRYPTION_KEY:-}" ]; then
      echo "[restore] ERROR: BACKUP_ENCRYPTION_KEY is required to decrypt ${INPUT_FILE}" >&2
      exit 1
    fi
    echo "[restore] Decrypting AES-256-CBC archive..."
    openssl enc -d -aes-256-cbc -pbkdf2 \
      -in "$INPUT_FILE" \
      -out "$TMP_GZ" \
      -pass env:BACKUP_ENCRYPTION_KEY
    ;;
  *)
    cp "$INPUT_FILE" "$TMP_GZ"
    ;;
esac

case "$DATABASE_URL" in
  postgres://*|postgresql://*)
    echo "[restore] Restoring PostgreSQL database..."
    gzip -dc "$TMP_GZ" | psql "$DATABASE_URL" --set ON_ERROR_STOP=1
    ;;
  file:*)
    SQLITE_PATH="${DATABASE_URL#file:}"
    echo "[restore] Restoring SQLite database -> ${SQLITE_PATH}"
    if [ -f "$SQLITE_PATH" ]; then
      cp "$SQLITE_PATH" "${SQLITE_PATH}.pre-restore.bak"
    fi
    gzip -dc "$TMP_GZ" > "$SQLITE_PATH"
    ;;
  *)
    echo "[restore] ERROR: Unsupported DATABASE_URL scheme" >&2
    exit 1
    ;;
esac

echo "[restore] Restore completed successfully."
