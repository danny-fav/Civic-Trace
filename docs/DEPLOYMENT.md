# CivicTrace Deployment & Operations Runbook (Phase 8)

Operational guide for running CivicTrace in production: persistent media,
PostgreSQL, migrations and backups, email, observability, rate limits,
Docker Compose parity, release/rollback, and security hardening.

Companion checklist: [`docs/LAUNCH_CHECKLIST.md`](./LAUNCH_CHECKLIST.md).

---

## 1. Reference architecture

| Component | Technology | Notes |
|-----------|------------|-------|
| Frontend | React 19 + Vite static build | Vercel/CDN or nginx container |
| Backend | Django 5.2 + DRF + Gunicorn | `render.yaml` or `backend/Dockerfile` |
| Database | PostgreSQL 14+ | `DATABASE_URL`; SQLite is dev/test only |
| Shared cache | Redis 7 (optional but recommended) | `REDIS_URL`; shared DRF throttle counters |
| Media | S3-compatible storage (AWS S3, Cloudflare R2, DO Spaces, Backblaze B2, MinIO, Wasabi) | `django-storages[s3]`; local disk only for single-node/Compose |
| Static assets | WhiteNoise compressed manifest storage | `collectstatic` during build/release |
| Transactional email | SMTP provider (SES, SendGrid, Mailgun, Postmark, ...) | password reset + organization decisions |
| Error tracking | Sentry (backend `sentry-sdk[django]`, frontend loader script) | both optional, opt-in via DSN env vars |
| Logs | Structured JSON to stdout with `X-Request-ID` | collected by platform log drain |

Request flow when deployed via containers:

```
browser -> nginx (TLS/CDN) -> static SPA + /api/ + /media/ proxy -> Gunicorn/Django
                                                     |-> PostgreSQL
                                                     |-> Redis (throttling)
                                                     |-> S3-compatible media
                                                     |-> SMTP provider
                                                     |-> Sentry
```

No secrets or personal data are committed to the repository. See
[`.env.compose.example`](../.env.compose.example) and
[`backend/.env.example`](../backend/.env.example).

---

## 2. Production environment variables

### Core Django (required in production)

| Variable | Example / guidance |
|----------|--------------------|
| `DJANGO_ENV` | `production` (enables strict config validation + JSON logs) |
| `DEBUG` | `False` — must be explicitly set; `True` raises on boot |
| `SECRET_KEY` | Random 50+ characters (`python -c "import secrets; print(secrets.token_urlsafe(64))"`) |
| `ALLOWED_HOSTS` | Comma-separated API hostnames, e.g. `api.civictrace.ng` |
| `DATABASE_URL` | `postgres://user:password@host:5432/dbname?sslmode=require` |
| `CORS_ALLOWED_ORIGINS` | Frontend origin(s), e.g. `https://civictrace.ng` |
| `CSRF_TRUSTED_ORIGINS` | Same origin(s) as the frontend |
| `FRONTEND_URL` | Public frontend URL used in password-reset links |
| `APP_VERSION` | Release label attached to Sentry releases/logs (default `1.0.0`) |

### Cookies & HTTPS

| Variable | Guidance |
|----------|----------|
| `SECURE_PROXY_SSL_HEADER` | `HTTP_X_FORWARDED_PROTO,https` when TLS terminates at a proxy/load balancer |
| `SECURE_SSL_REDIRECT` | `True` unless TLS redirect is enforced strictly at the edge |
| `SECURE_HSTS_SECONDS` | Start with `3600`, raise to `31536000` once HTTPS is verified; set `SECURE_HSTS_INCLUDE_SUBDOMAINS=True`, `SECURE_HSTS_PRELOAD=True` only when appropriate |
| `SESSION_COOKIE_SAMESITE` / `CSRF_COOKIE_SAMESITE` | `Lax` for same-site deploys; `None` for cross-site (e.g. Vercel frontend + Render API) — `Secure` is automatic in production |
| `SESSION_COOKIE_DOMAIN` / `CSRF_COOKIE_DOMAIN` | Leave unset (host-only); only set for an intentional shared parent domain |

> Cross-site deployments (different registrable domains) require
> `SameSite=None`, which in turn requires HTTPS. Same-origin deployments behind
> nginx should keep `Lax`.

### Media storage (Cloudinary or S3-compatible)

**Option A — Cloudinary** (preferred when configured; recommended for Render):

| Variable | Notes |
|----------|-------|
| `CLOUDINARY_CLOUD_NAME` | Your Cloudinary cloud name |
| `CLOUDINARY_API_KEY` | Backend-only API key |
| `CLOUDINARY_API_SECRET` | Backend-only API secret |
| `CLOUDINARY_URL` | Alternative single-URL form (`cloudinary://<key>:<secret>@<cloud>`) |
| `CLOUDINARY_FOLDER` | Optional folder prefix (default `civictrace`) |

When Cloudinary credentials are set, `STORAGES["default"]` switches to
`core.storage.CloudinaryMediaStorage`, which stores uploads under
`<CLOUDINARY_FOLDER>/report_photos/...` and
`<CLOUDINARY_FOLDER>/resolution_photos/...` and returns permanent HTTPS URLs.

**Option B — S3-compatible:**

| Variable | Notes |
|----------|-------|
| `AWS_STORAGE_BUCKET_NAME` | Bucket name. When set, `STORAGES["default"]` switches to `storages.backends.s3.S3Storage` |
| `AWS_S3_REGION_NAME` | e.g. `eu-west-1` (or `auto` for R2) |
| `AWS_S3_ENDPOINT_URL` | R2/Spaces/B2/MinIO endpoint; omit for AWS S3 |
| `AWS_S3_CUSTOM_DOMAIN` | Optional CDN/custom domain for public object URLs |
| `AWS_LOCATION` | Key prefix, default `media` |
| `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` / `AWS_SESSION_TOKEN` | Omit keys to use instance role/IRSA/IAM role credentials |
| `AWS_S3_ADDRESSING_STYLE` | e.g. `path` for MinIO/some S3-compatible providers |
| `AWS_QUERYSTRING_AUTH` | Default `True` (signed URLs). Set `False` with a public bucket + `AWS_S3_CUSTOM_DOMAIN` |
| `SERVE_MEDIA_FILES` | Default `False`. Set `True` only on a single node/Compose with a persistent disk so Django serves `/media/` |

Required bucket permissions for the backend principal:
`s3:GetObject`, `s3:PutObject`, `s3:DeleteObject` on
`arn:aws:s3:::<bucket>/<prefix>/*`, and `s3:ListBucket` on
`arn:aws:s3:::<bucket>`.

With `querystring_auth=True` (default), `image_url` values are short-lived
signed URLs; with `False`, objects must be readable via bucket policy or the
configured CDN domain for public report images. Uploads always go through the
backend — the frontend never receives storage credentials.

### Transactional email

| Variable | Guidance |
|----------|----------|
| `EMAIL_BACKEND` | `django.core.mail.backends.smtp.EmailBackend` (console default is flagged by system check `core.W001`) |
| `EMAIL_HOST`, `EMAIL_PORT` | Provider SMTP endpoint (`587` TLS or `465` SSL) |
| `EMAIL_HOST_USER`, `EMAIL_HOST_PASSWORD` | Provider SMTP credentials (or SES SMTP credentials) |
| `EMAIL_USE_TLS` / `EMAIL_USE_SSL` | `True`/`False` for port 587; `False`/`True` for port 465 |
| `EMAIL_TIMEOUT` | Seconds, default `10` |
| `DEFAULT_FROM_EMAIL` | Verified sender, e.g. `CivicTrace <no-reply@yourdomain>` |

Publish SPF, DKIM, and DMARC records for the sending domain. Failed sends are
caught, logged as `transactional_email_failed` (without exposing account
existence), and never break the API response.

### Cache, logging, monitoring

| Variable | Notes |
|----------|-------|
| `REDIS_URL` | e.g. `redis://:password@host:6379/1`. Enables Django's built-in Redis cache so DRF throttles are shared across Gunicorn workers and survive restarts. Without it, LocMemCache is per-process |
| `CACHE_KEY_PREFIX` | Optional key prefix, default `civictrace` |
| `LOG_LEVEL` | `INFO` in production (structured JSON to stdout) |
| `SENTRY_DSN` | Backend Sentry DSN (optional; no-op when empty) |
| `SENTRY_TRACES_SAMPLE_RATE` | `0.0`–`1.0`, default `0.0` |
| `SUPERADMIN_EMAIL` / `SUPERADMIN_PASSWORD` | Only for first-boot admin bootstrap; remove/rotate after initial provisioning |

Production hardening system checks (`python manage.py check --deploy`) emit
advisory warnings for console email, unserved local media, weak `SECRET_KEY`,
disabled SSL redirect (info), and missing shared cache (info).

### Deterministic triage & AI triage copilot (Phases 9-10)

Deterministic triage needs no environment variables. Reports are scored and
clustered automatically on create, edit, support toggle, assignment, and
status change; failures are logged and never block the request. Backfill or
refresh on a schedule with:

```bash
python manage.py refresh_triage --limit 200
```

The optional AI triage copilot is advisory only and disabled by default:

| Variable | Notes |
|----------|-------|
| `AI_ENABLED` | Default `False`. When false the UI shows AI as disabled while deterministic triage remains available |
| `AI_PROVIDER` | `disabled`, `heuristic` (offline deterministic rules), `groq` (Groq OpenAI-compatible endpoint), or `openai` (OpenAI-compatible chat completions) |
| `AI_API_BASE_URL` | OpenAI-compatible base URL; defaults to `https://api.groq.com/openai/v1` when `AI_PROVIDER=groq`, otherwise `https://api.openai.com/v1` |
| `AI_API_KEY` | Provider API key (backend-only secret; never place in Vercel frontend env vars) |
| `AI_MODEL` | Model name (e.g. Groq free-tier `openai/gpt-oss-20b` or `openai/gpt-oss-120b`; default `gpt-4o-mini`) |
| `AI_TIMEOUT_SECONDS` | Provider request timeout (1-120, default `15`) |
| `AI_MAX_OUTPUT_TOKENS` | Output token cap (64-2000, default `600`) |
| `AI_SHADOW_MODE` | Default `True`. Records suggestions for evaluation without allowing acceptance; set `False` for human accept/reject (assist) mode |

- **Privacy & safety**: `backend/core/ai.py` sends only title, description
  capped at 4000 characters, category, state/LGA, coordinates rounded to 3
  decimals, age, support/cluster counts, and status. Reporter identity, email,
  report reference, and exact coordinates are never sent; report text is
  treated as untrusted data and responses are strictly JSON-validated.
  Provider errors/timeouts fall back to the deterministic `heuristic` provider
  with structured logging.
- **Rollout**: start with `AI_ENABLED=True`, the `heuristic` provider or a
  configured OpenAI-compatible provider, and `AI_SHADOW_MODE=True`. Inspect
  stored suggestions, then set `AI_SHADOW_MODE=False` for human review in
  assist mode. Accepting a category updates the report category; accepting a
  priority updates priority and records a `ReportTriageDecision`; all review
  decisions record reviewer/timestamp/note. Generation is throttled to
  20 requests/hour per user; the UI never applies suggestions automatically.
- **Backfill/cron**: `python manage.py generate_ai_suggestions --limit 100 --dry-run`
  previews, then run without `--dry-run`; supports `--report <id>` and
  `--force`. Shadow-mode suggestions are read-only in the API and UI.

---

## 3. Database: PostgreSQL, migrations, backups

### Database configuration

`DATABASE_URL` accepts `postgres://` / `postgresql://` (psycopg 3 driver,
pinned in `requirements.txt`) or `sqlite://` for local use. PostgreSQL
connections use `CONN_MAX_AGE=600`, `CONN_HEALTH_CHECKS=True`, and pass query
parameters (e.g. `sslmode=require`) through as Django `OPTIONS`.

### Migrations

Migrations are committed under `backend/core/migrations/` and must ship with
every model change. Run before starting a new release (or rely on
`backend/docker-entrypoint.sh`, which runs `migrate --noinput` and
`collectstatic --noinput` on boot):

```bash
cd backend
python manage.py migrate --noinput
python manage.py collectstatic --noinput
```

Release practices:

1. Make migrations backwards-compatible (expand/contract) so old and new app
   instances can overlap during rolling deploys.
2. Verify locally/CI with `python manage.py makemigrations --check --dry-run`.
3. Take a fresh backup before deploying non-trivial migrations.
4. Avoid relying on reverse migrations for rollback; restore from backup or
   roll forward with a corrective change.

### Backups (`scripts/backup_postgres.sh`)

Custom-format `pg_dump` (compressed, restorable selectively) with optional
GPG encryption, SHA-256 checksum, S3 upload, and retention pruning:

```bash
export DATABASE_URL='postgres://user:pass@host:5432/dbname?sslmode=require'
export BACKUP_DIR=/var/backups/civictrace
export BACKUP_RETENTION_DAYS=14
# Optional:
# export BACKUP_GPG_RECIPIENT='ops@yourdomain'
# export BACKUP_S3_URI='s3://your-backups/civictrace'

sh scripts/backup_postgres.sh
```

Requirements: PostgreSQL client tools (`pg_dump`), plus `gpg` and/or AWS CLI
when the optional variables are set. Example cron (daily 02:15 UTC, logs to
syslog):

```cron
15 2 * * * cd /opt/civictrace && . /etc/civictrace/backup.env && sh scripts/backup_postgres.sh >> /var/log/civictrace-backup.log 2>&1
```

Recommended policy:

- Automated daily backups (plus platform PITR if available, e.g. Render
  PostgreSQL managed backups or cloud RDS automated backups).
- Keep at least 7–14 daily copies, with at least one copy off-site (S3 bucket
  with versioning + lifecycle rules and restricted access).
- Encrypt backups at rest (GPG recipient and/or encrypted bucket).
- **Test a restore regularly** (see below), not just on launch day.

### Restore (`scripts/restore_postgres.sh`)

Restore into an existing, empty-or-disposable target database. Objects are
dropped/recreated with `pg_restore --clean --if-exists --single-transaction
--exit-on-error`:

```bash
export DATABASE_URL='postgres://user:pass@restore-host:5432/civictrace_restore?sslmode=require'
export CONFIRM_RESTORE=yes
sh scripts/restore_postgres.sh /var/backups/civictrace/civictrace-20260101T021500Z.dump
```

The script verifies an adjacent `.sha256` file when present and decrypts
`.dump.gpg` with `gpg` if needed. After restoring, run
`python manage.py migrate --noinput` (if the backup predates current
migrations) and smoke-test `/api/v1/health/ready/` plus a login and report
read before switching traffic.

Docker Compose equivalent (no host `pg_dump` required):

```bash
docker compose exec -T db pg_dump --format=custom --no-owner --no-privileges \
  -U civictrace civictrace > backups/civictrace-compose.dump
docker compose exec -T db pg_restore --clean --if-exists --no-owner \
  --no-privileges -U civictrace -d civictrace < backups/civictrace-compose.dump
```

### Retention / recovery targets

Document your RPO/RTO before launch (e.g. RPO <= 24h or PITR, RTO <= 2h) and
ensure the backup schedule, off-site copy, and restore drill meet them.

---

## 4. Observability & uptime

### Health endpoints

| Endpoint | Purpose | Behavior |
|----------|---------|----------|
| `GET /api/v1/health/` | Liveness (process up) | `200 {"status":"ok",...}`; never touches the DB, never throttled |
| `GET /api/v1/health/ready/` | Readiness (DB reachable) | `200` when `SELECT 1` succeeds; `503 {"status":"error","checks":{"database":"error"}}` otherwise; never leaks exception details |

Configure uptime monitoring (Better Stack, UptimeRobot, Pingdom, cloud
synthetic checks) from at least two regions:

- Liveness: `https://<api-host>/api/v1/health/` every 1–5 minutes.
- Readiness / database: `https://<api-host>/api/v1/health/ready/` every
  1–5 minutes; alert on non-200 for 2 consecutive checks.
- Frontend: HTTP 200 on `https://<frontend-host>/` (or `/healthz` behind the
  nginx container).
- Alert routing: on-call email/Slack/PagerDuty; include runbook link and
  dashboard URLs.

### Structured logging and request correlation

`config.middleware.RequestLoggingMiddleware` runs first on every request:

- Accepts a client `X-Request-ID` only if it is 1–64 chars of
  `[A-Za-z0-9._-]`; otherwise generates a UUID4 hex id (prevents header/log
  injection).
- Echoes the id in the response `X-Request-ID` header (exposed via CORS) so
  users can quote it in bug reports.
- Logs one `request_completed` record with `method`, `path`, `status_code`,
  `duration_ms`, and `request_id` (ERROR level for 5xx, INFO otherwise).

In production (`DJANGO_ENV=production`), logs are single-line JSON:

```json
{"timestamp":"2026-01-01T00:00:00+00:00","level":"INFO","logger":"civictrace.requests","message":"request_completed","request_id":"...","method":"GET","path":"/api/v1/health/","status_code":200,"duration_ms":1.5}
```

No reporter email, tokens, passwords, or raw query strings are logged. Point
your platform log drain at stdout and set retention/alerts on 5xx rates and
`transactional_email_failed` errors.

### Error tracking (Sentry)

- Backend: set `SENTRY_DSN` (optionally `SENTRY_TRACES_SAMPLE_RATE`,
  `APP_VERSION`). `sentry-sdk[django]` initializes with
  `send_default_pii=False`; unset DSN means complete no-op.
- Frontend: set `VITE_SENTRY_DSN` at build time (valid `https` Sentry SaaS
  DSN) and optionally `VITE_SENTRY_TRACES_SAMPLE_RATE`, `VITE_APP_VERSION`.
  Production builds load the Sentry Loader Script with `sendDefaultPii:
  false`; unset/invalid DSN loads nothing. Self-hosted Sentry requires
  bundling `@sentry/browser` instead of the loader script.
- Verify after deploy by triggering a controlled test error (or Sentry's test
  event) and confirming it appears with environment/release tags.

---

## 5. Rate limits & abuse handling

Throttles are enforced by DRF throttle classes in `backend/core/views.py`.
Throttle state uses Django's cache; set `REDIS_URL` so limits are shared
across Gunicorn workers. Exceeded limits return HTTP `429 Too Many Requests`
(usually with `Retry-After`).

| Endpoint / action | Scope | Limit |
|-------------------|-------|-------|
| `POST auth/login/`, `POST auth/refresh/` | per client IP | 5/min |
| `POST auth/register/` | per client IP | 5/hour |
| `POST auth/password-reset/` | per client IP | 5/hour |
| `POST auth/password-reset/confirm/` | per client IP | 10/min |
| `POST auth/change-password/` | per user | 5/min |
| `POST organizations/onboarding/` | per user | 10/hour |
| `POST reports/` (creation) | per user | 10/hour |
| `POST reports/<id>/photos/` | per user | 60/hour |
| `POST authority/reports/<id>/resolution-evidence/` | per user | 60/hour |
| `POST reports/<id>/comments/` | per user | 5/min |
| `POST reports/<id>/support/` | per user | 20/min |
| `POST reports/<id>/flag/` | per user | 5/min |
| `POST admin/reports/<id>/ai-suggestions/`, `POST authority/reports/<id>/ai-suggestions/` | per user | 20/hour |

Read-only endpoints (report list/map/locations, comments GET, photo list GET,
triage overview/detail GET, AI status/suggestions GET, health checks) are
never throttled. Additional abuse controls already in the
app: 5 MB image size cap, JPEG/PNG/WebP validation, max 4 photos per report,
resident-only report creation, role/organization scoping, moderation flags
with admin review, report hide/restore with audit history, and
`X-Content-Type-Options: nosniff` / attachment headers on CSV exports with
spreadsheet-formula neutralisation.

Abuse response playbook:

1. Alert on 429 spikes and 5xx spikes (logs/Sentry).
2. Temporarily lower specific throttle rates via a code deploy or block
   abusive IPs at the edge/CDN/WAF.
3. Deactivate compromised accounts via admin user management and blacklist
   refresh tokens (`auth/logout/` / status change revokes sessions).
4. Review moderation flags and hide/restore reports with audit notes.

---

## 6. Docker Compose (local production-parity stack)

Files: [`docker-compose.yml`](../docker-compose.yml),
[`backend/Dockerfile`](../backend/Dockerfile),
[`civic-trace-main/Dockerfile`](../civic-trace-main/Dockerfile),
[`civic-trace-main/nginx.conf`](../civic-trace-main/nginx.conf).

Services:

- `db`: PostgreSQL 16 with healthcheck and `postgres_data` volume.
- `redis`: Redis 7 (ephemeral) for shared throttle cache.
- `backend`: Gunicorn + Django production settings, non-root user, runs
  `migrate`, `collectstatic`, optional `bootstrap_admin`, exposes port 8000 on
  loopback only, healthcheck hits `/api/v1/health/ready/`, media persisted in
  `media_data` volume with `SERVE_MEDIA_FILES=True`.
- `frontend`: Node 22 build stage → nginx serving SPA + security headers +
  gzip, proxies `/api/` and `/media/` to `backend:8000`, published on
  `http://localhost:8080`.

Usage:

```bash
cp .env.compose.example .env
# Edit .env: generate SECRET_KEY (50+ chars), set POSTGRES_PASSWORD.
docker compose up --build -d
docker compose ps
curl http://localhost:8080/api/v1/health/ready/
# First admin (interactive inside the container):
docker compose exec backend python manage.py bootstrap_admin --email admin@example.com
# Or set SUPERADMIN_EMAIL + SUPERADMIN_PASSWORD in .env before first boot.
docker compose logs -f backend
```

Notes:

- Production settings mark cookies `Secure`; modern browsers treat
  `http://localhost` as a secure context. For non-local HTTP testing use a
  TLS-terminating proxy or keep to localhost.
- Uploaded photos live in the `media_data` Docker volume. To exercise real
  S3-compatible storage, fill the optional `AWS_*` variables in `.env`.
- Backups/restore in Compose use `docker compose exec -T db ...` (see
  section 3).
- Tear down including data: `docker compose down -v` (destructive).

Optional CI validation: `SECRET_KEY=ci-placeholder docker compose config -q`.

---

## 7. Platform deployment (Render + Vercel reference)

### Backend on Render

[`render.yaml`](../render.yaml) defines the web service with:

- Build: `pip install -r requirements.txt && python manage.py migrate --noinput && python manage.py bootstrap_admin --non-interactive && python manage.py collectstatic --noinput`
- Start: `gunicorn config.wsgi:application --bind 0.0.0.0:$PORT --workers 3 --timeout 120 --access-logfile - --error-logfile -`
- Health check: `/api/v1/health/ready/`
- Production env vars and dashboard-managed secrets (`sync: false`).

Fill in the dashboard-managed values: `SECRET_KEY`, `DATABASE_URL` (Render
PostgreSQL with SSL), `ALLOWED_HOSTS`, `CORS_ALLOWED_ORIGINS`,
`CSRF_TRUSTED_ORIGINS`, `FRONTEND_URL`, `REDIS_URL` (Render Redis or Upstash),
`SENTRY_DSN`, S3/`AWS_*` values, SMTP `EMAIL_*` values, and one-time
`SUPERADMIN_*` values (remove after bootstrap; rotate the admin password).
Render's free tier has ephemeral local disk, so configure S3-compatible media
storage there.

### Frontend on Vercel

- Root directory: `civic-trace-main/`; build `npm run build`; output `dist`.
- Environment: `VITE_API_BASE_URL=https://<backend-host>/api/v1`, optional
  `VITE_SENTRY_DSN`, `VITE_SENTRY_TRACES_SAMPLE_RATE`, `VITE_APP_VERSION`.
- `vercel.json` already rewrites SPA routes to `/index.html`. Ensure the
  service worker `sw.js` is served with `no-cache` (Vercel serves public files
  with revalidation by default; verify after deploy).
- Update public origin: `civic-trace-main/public/robots.txt` and `sitemap.xml`
  contain placeholder `https://civictrace.ng`; replace with the live domain
  and regenerate per-report URLs if you maintain an expanded sitemap.

### Cross-site cookies

If frontend and backend are on different domains: backend needs
`SESSION_COOKIE_SAMESITE=None`, `CSRF_COOKIE_SAMESITE=None`,
`CORS_ALLOWED_ORIGINS`/`CSRF_TRUSTED_ORIGINS` including the frontend origin,
and the frontend must call the API with `credentials: 'include'` (already done
in `civicService.js`). Both sides must be HTTPS.

---

## 8. Release, rollback & incident runbook

### Pre-release

1. CI green (frontend lint/tests/build, backend tests + migration check).
2. Run `python manage.py check --deploy` with production env; address warnings.
3. Take a database backup and note its location/checksum.
4. Review new env vars and update deployment secrets before deploying code.

### Release

1. Deploy backend (migrations + collectstatic run before/with start).
2. Verify `GET /api/v1/health/` and `GET /api/v1/health/ready/` return 200.
3. Verify a JSON log line appears with `X-Request-ID`.
4. Deploy frontend; verify home page, `/sw.js`, `/manifest.webmanifest`,
   `/offline.html`, `robots.txt`, `sitemap.xml`, and API requests.
5. Run smoke checks: register/login, list reports, submit report with photo,
   authority resolution update, admin analytics/CSV export.

### Rollback

- **Code-only regression:** redeploy the previous frontend build and backend
  release/image tag (Render rollback / `docker compose` previous image).
  Migrations are expand/contract so the older code can run against the newer
  schema.
- **Data corruption / bad migration:** stop writes, restore the latest good
  backup into a new database (or use PITR), point `DATABASE_URL` at it, run
  `migrate --noinput` if needed, smoke-test, then resume traffic.
- **Media incident:** media in S3 is versioned/independent of app deploys;
  restore object versions from the bucket if overwritten/deleted.

### Incident contacts (fill before launch)

| Role | Name | Contact |
|------|------|---------|
| On-call engineer | | |
| Platform owner | | |
| Security/privacy lead | | |
| Email/SMS provider support | | |
| Hosting support (Render/Vercel/S3) | | |

### Security notes

- Run `python manage.py check --deploy` with the production environment and
  resolve/review every warning; CI enforces `--fail-level WARNING` with
  hardened HSTS/SSL/Redis/SMTP settings.
- TLS everywhere; enable HSTS at the edge/app after verifying HTTPS; keep
  `DEBUG=False`; never commit `.env` files.
- Rotate `SECRET_KEY` (invalidates sessions/JWTs), DB passwords, SMTP
  credentials, S3 keys, and Sentry DSNs after suspected exposure.
- Keep dependencies patched (`pip list --outdated`, `npm audit`, Dependabot).
- Restrict S3 bucket access, backup bucket access, and database network
  exposure (private networking / IP allowlists / SSL required).
- Django admin at `/admin/` exists on the backend origin; restrict access via
  admin role + edge rules, and prefer the CivicTrace admin UI for day-to-day
  moderation.
