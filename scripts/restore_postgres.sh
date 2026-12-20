#!/bin/sh
# Restore a CivicTrace PostgreSQL backup produced by scripts/backup_postgres.sh.
#
# Usage:
#   CONFIRM_RESTORE=yes DATABASE_URL=postgres://user:pass@host:5432/dbname \
#       sh scripts/restore_postgres.sh backups/civictrace-20260101T000000Z.dump
#
# The target database must already exist (it is cleaned per object by
# pg_restore --clean --if-exists and restored inside a single transaction).
# Set BACKUP_GPG_RECIPIENT only if the .gpg file was encrypted for you; gpg
# will prompt for your private key passphrase when needed.
set -eu

if [ "${CONFIRM_RESTORE:-}" != "yes" ]; then
    echo "error: refusing to overwrite data; set CONFIRM_RESTORE=yes to proceed" >&2
    exit 1
fi

if [ -z "${DATABASE_URL:-}" ]; then
    echo "error: DATABASE_URL is required" >&2
    exit 1
fi

if [ "$#" -lt 1 ]; then
    echo "usage: CONFIRM_RESTORE=yes DATABASE_URL=... sh scripts/restore_postgres.sh <backup-file>" >&2
    exit 1
fi

INPUT=$1
if [ ! -f "$INPUT" ]; then
    echo "error: backup file not found: $INPUT" >&2
    exit 1
fi

if ! command -v pg_restore >/dev/null 2>&1; then
    echo "error: pg_restore not found on PATH (install the PostgreSQL client)" >&2
    exit 1
fi

DIR=$(CDPATH= cd -- "$(dirname -- "$INPUT")" && pwd)
FILE=$(basename -- "$INPUT")

if [ -f "$DIR/$FILE.sha256" ]; then
    echo "Verifying checksum ..."
    (
        cd "$DIR"
        if command -v sha256sum >/dev/null 2>&1; then
            sha256sum -c "$FILE.sha256"
        elif command -v shasum >/dev/null 2>&1; then
            shasum -a 256 -c "$FILE.sha256"
        else
            echo "warning: no sha256sum/shasum available; skipping checksum" >&2
        fi
    )
fi

RESTORE_FILE="$DIR/$FILE"
TMP_DECRYPT=""
cleanup() {
    if [ -n "$TMP_DECRYPT" ]; then
        rm -f "$TMP_DECRYPT"
    fi
}
trap cleanup EXIT INT TERM

case "$FILE" in
    *.gpg)
        if ! command -v gpg >/dev/null 2>&1; then
            echo "error: encrypted backup requires gpg" >&2
            exit 1
        fi
        TMP_DECRYPT=$(mktemp "${TMPDIR:-/tmp}/civictrace-restore-XXXXXX.dump")
        gpg --batch --quiet --decrypt --output "$TMP_DECRYPT" "$RESTORE_FILE"
        RESTORE_FILE="$TMP_DECRYPT"
        ;;
esac

echo "Restoring $INPUT into target database ..."
pg_restore --clean --if-exists --no-owner --no-privileges \
    --single-transaction --exit-on-error \
    --dbname="$DATABASE_URL" "$RESTORE_FILE"

echo "Restore complete. Run 'python manage.py migrate --noinput' if the backup predates current migrations."
