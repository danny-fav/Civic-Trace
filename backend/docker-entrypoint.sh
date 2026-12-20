#!/bin/sh
# Container entrypoint: apply migrations, collect static assets, optionally
# bootstrap the initial administrator, then exec the server process.
set -eu

if [ "${RUN_MIGRATIONS:-true}" = "true" ]; then
    python manage.py migrate --noinput
fi

if [ "${COLLECT_STATIC:-true}" = "true" ]; then
    python manage.py collectstatic --noinput
fi

if [ -n "${SUPERADMIN_EMAIL:-}" ] && [ -n "${SUPERADMIN_PASSWORD:-}" ]; then
    python manage.py bootstrap_admin --non-interactive
fi

exec "$@"
