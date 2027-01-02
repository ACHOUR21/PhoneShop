#!/usr/bin/env sh
# ============================================================
# Smart ERP Multi-Business Platform — Encrypted DB Backup Script
# Supports PostgreSQL (pg_dump) and SQLite (file copy / .backup).
# Encrypts with AES-256-CBC (PBKDF2) when BACKUP_ENCRYPTION_KEY is set.
# ============================================================
set -eu

BACKUP_DIR="${BACKUP_DIR:-./backups}"
DATABASE_URL="${DATABASE_URL:-file:./dev.db}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"

mkdir -p "$BACKUP_DIR"

case "$DATABASE_URL" in
  postgres://*|postgresql://*)
    RAW_FILE="${BACKUP_DIR}/erp-pg-${TIMESTAMP}.sql.gz"
    echo "[backup] Dumping PostgreSQL database -> ${RAW_FILE}"
    pg_dump "$DATABASE_URL" --no-owner --no-acl | gzip -9 > "$RAW_FILE"
    ;;
  file:*)
    SQLITE_PATH="${DATABASE_URL#file:}"
    if [ ! -f "$SQLITE_PATH" ]; then
      echo "[backup] ERROR: SQLite database file not found at ${SQLITE_PATH}" >&2
      exit 1
    fi
    RAW_FILE="${BACKUP_DIR}/erp-sqlite-${TIMESTAMP}.db.gz"
    echo "[backup] Backing up SQLite database (${SQLITE_PATH}) -> ${RAW_FILE}"
    gzip -9 -c "$SQLITE_PATH" > "$RAW_FILE"
    ;;
  *)
    echo "[backup] ERROR: Unsupported DATABASE_URL scheme" >&2
    exit 1
    ;;
esac

FINAL_FILE="$RAW_FILE"
if [ -n "${BACKUP_ENCRYPTION_KEY:-}" ]; then
  ENC_FILE="${RAW_FILE}.enc"
  echo "[backup] Encrypting archive with AES-256-CBC (PBKDF2) -> ${ENC_FILE}"
  openssl enc -aes-256-cbc -pbkdf2 -salt \
    -in "$RAW_FILE" \
    -out "$ENC_FILE" \
    -pass env:BACKUP_ENCRYPTION_KEY
  rm -f "$RAW_FILE"
  FINAL_FILE="$ENC_FILE"
fi

if command -v sha256sum >/dev/null 2>&1; then
  sha256sum "$FINAL_FILE" > "${FINAL_FILE}.sha256"
fi

echo "[backup] Completed: ${FINAL_FILE}"

# Prune archives older than RETENTION_DAYS
find "$BACKUP_DIR" -maxdepth 1 -type f \( -name "erp-*.gz" -o -name "erp-*.enc" -o -name "erp-*.sha256" \) \
  -mtime "+${RETENTION_DAYS}" -delete 2>/dev/null || true
