#!/bin/sh
# Create a consistent, custom-format PostgreSQL backup for CivicTrace.
#
# Usage:
#   DATABASE_URL=postgres://user:pass@host:5432/dbname sh scripts/backup_postgres.sh
#
# Optional environment:
#   BACKUP_DIR              Directory for local backup files (default: ./backups)
#   BACKUP_RETENTION_DAYS   Delete local backups older than N days (default: 14, 0 = keep all)
#   BACKUP_GPG_RECIPIENT    If set, encrypt the dump with GPG for this recipient
#   BACKUP_S3_URI           If set (e.g. s3://bucket/civictrace-backups), upload with AWS CLI
#   PGSSLMODE               e.g. require (recommended for managed PostgreSQL)
#
# Requires pg_dump (PostgreSQL client) on PATH. For Docker Compose, see
# docs/DEPLOYMENT.md for the equivalent `docker compose exec db pg_dump` flow.
set -eu

if [ -z "${DATABASE_URL:-}" ]; then
    echo "error: DATABASE_URL is required" >&2
    exit 1
fi

if ! command -v pg_dump >/dev/null 2>&1; then
    echo "error: pg_dump not found on PATH (install the PostgreSQL client)" >&2
    exit 1
fi

BACKUP_DIR=${BACKUP_DIR:-./backups}
BACKUP_RETENTION_DAYS=${BACKUP_RETENTION_DAYS:-14}
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
mkdir -p "$BACKUP_DIR"

OUT="$BACKUP_DIR/civictrace-$STAMP.dump"
PARTIAL="$OUT.partial"
cleanup() {
    rm -f "$PARTIAL"
}
trap cleanup EXIT INT TERM

echo "Dumping database to $OUT ..."
# Custom format is compressed, supports selective restore, and works with pg_restore.
pg_dump --format=custom --compress=6 --no-owner --no-privileges \
    --dbname="$DATABASE_URL" --file="$PARTIAL"
mv "$PARTIAL" "$OUT"

if [ -n "${BACKUP_GPG_RECIPIENT:-}" ]; then
    if ! command -v gpg >/dev/null 2>&1; then
        echo "error: BACKUP_GPG_RECIPIENT is set but gpg is not installed" >&2
        exit 1
    fi
    gpg --batch --yes --quiet --encrypt --recipient "$BACKUP_GPG_RECIPIENT" \
        --output "$OUT.gpg" "$OUT"
    rm -f "$OUT"
    OUT="$OUT.gpg"
fi

BASE=$(basename "$OUT")
(
    cd "$BACKUP_DIR"
    if command -v sha256sum >/dev/null 2>&1; then
        sha256sum "$BASE" > "$BASE.sha256"
    elif command -v shasum >/dev/null 2>&1; then
        shasum -a 256 "$BASE" > "$BASE.sha256"
    else
        echo "warning: no sha256sum/shasum available; skipping checksum" >&2
    fi
)

if [ -n "${BACKUP_S3_URI:-}" ]; then
    if ! command -v aws >/dev/null 2>&1; then
        echo "error: BACKUP_S3_URI is set but the AWS CLI (aws) is not installed" >&2
        exit 1
    fi
    echo "Uploading backup to $BACKUP_S3_URI ..."
    aws s3 cp "$OUT" "$BACKUP_S3_URI/$BASE" --only-show-errors
    if [ -f "$OUT.sha256" ]; then
        aws s3 cp "$OUT.sha256" "$BACKUP_S3_URI/$BASE.sha256" --only-show-errors
    fi
fi

if [ "$BACKUP_RETENTION_DAYS" -gt 0 ] 2>/dev/null; then
    find "$BACKUP_DIR" -type f \( -name 'civictrace-*.dump' -o -name 'civictrace-*.dump.gpg' \
        -o -name 'civictrace-*.sha256' \) -mtime +"$BACKUP_RETENTION_DAYS" -print -delete
fi

echo "Backup complete: $OUT"
