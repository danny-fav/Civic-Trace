# CivicTrace Backend

Django REST Foundation backend for CivicTrace — a Nigeria-focused civic technology platform for reporting and tracking community infrastructure issues.

## Prerequisites

- **Python**: 3.10 or later (tested with Python 3.14)
- **pip**: Python package manager

## Virtual Environment Setup (Windows)

Create and activate a virtual environment inside the `backend/` directory:

```powershell
# Create the virtual environment
python -m venv .venv

# Activate it
.venv\Scripts\Activate.ps1
```

Verify activation: your PowerShell prompt should prefix with `(.venv)`.

## Dependency Installation

Install the required backend packages:

```powershell
pip install -r requirements.txt
```

This installs:
- **Django** — web framework
- **djangorestframework** — REST API toolkit
- **djangorestframework-simplejwt** — JWT authentication with refresh/rotation/blacklist
- **django-cors-headers** — CORS support for local frontend/backend communication
- **python-decouple** — environment variable configuration
- **Pillow** — image validation for report photo uploads

- **cloudinary** - optional Cloudinary persistent media storage (HTTPS URLs, used when `CLOUDINARY_*` env vars are set)
- **django-storages[s3]** - S3-compatible persistent media storage (with boto3)
- **sentry-sdk[django]** - optional error tracking (no-op when `SENTRY_DSN` unset)
- **redis** - optional shared cache for DRF throttling across workers
- **psycopg[binary]** / **gunicorn** / **whitenoise** - PostgreSQL driver, WSGI server, static assets

## Environment Configuration

Copy `.env.example` to `.env` and adjust values for your environment:

```powershell
Copy-Item .env.example .env
```

Key settings:

| Variable | Description | Default |
|----------|-------------|---------|
| `SECRET_KEY` | Django secret key | `django-insecure-change-me-in-production` |
| `DEBUG` | Debug mode (True/False) | `True` |
| `ALLOWED_HOSTS` | Comma-separated allowed hosts | `localhost,127.0.0.1` |
| `DJANGO_ENV` | Environment name (development/production) | `development` |
| `ACCESS_TOKEN_LIFETIME_MINUTES` | Simple JWT access token lifetime | `15` |
| `REFRESH_TOKEN_LIFETIME_DAYS` | Simple JWT refresh token lifetime | `7` |
| `FRONTEND_URL` | Frontend origin used to build password reset links | `http://localhost:5173` |
| `PASSWORD_RESET_TIMEOUT_MINUTES` | Lifetime of single-use password reset tokens | `30` |
| `EMAIL_BACKEND` | Django email backend (console in development, SMTP in production) | `django.core.mail.backends.console.EmailBackend` |
| `EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_HOST_USER`, `EMAIL_HOST_PASSWORD`, `EMAIL_USE_TLS` | SMTP connection settings for transactional email | localhost / `587` / empty / `True` |
| `DEFAULT_FROM_EMAIL` | Sender address on account emails | `CivicTrace <no-reply@civictrace.ng>` |

**Do not commit `.env`** — it contains local secrets.

## Database Setup

SQLite is the default database for local development. No setup is required.

To apply migrations:

```powershell
python manage.py migrate
```

PostgreSQL is supported for future deployment via `DATABASE_URL` (see `config/settings.py`). No PostgreSQL installation is required for local development.

## Bootstrap Platform Administrator

Create the initial platform administrator account (interactive, password prompted):

```powershell
python manage.py bootstrap_admin --email admin@civictrace.ng
```

## Starting the Development Server

```powershell
python manage.py runserver
```

The server starts at `http://127.0.0.1:8000/`.

## Running Tests

```powershell
python manage.py test
```

## Health Endpoint

```
GET http://127.0.0.1:8000/api/v1/health/
```

Response:

```json
{
  "status": "ok",
  "service": "civictrace-backend"
}
```

No authentication required.

### Readiness Endpoint

```
GET http://127.0.0.1:8000/api/v1/health/ready/
```

Runs `SELECT 1` against the default database and returns:

```json
{
  "status": "ok",
  "service": "civictrace-backend",
  "checks": { "database": "ok" }
}
```

HTTP 503 with `"status": "error"` and `"checks": {"database": "error"}` when
the database is unreachable (no exception details are exposed). Use
`health/` for liveness and `health/ready/` for readiness/uptime checks; neither
endpoint is throttled.

## Production Hardening & Operations (Phase 8)

See [`../docs/DEPLOYMENT.md`](../docs/DEPLOYMENT.md) and
[`../docs/LAUNCH_CHECKLIST.md`](../docs/LAUNCH_CHECKLIST.md) for the full
runbook. Key backend additions:

- Structured JSON logging in production (`config/log_formatters.py`,
  `LOG_LEVEL`, `APP_VERSION`) with request correlation ids
  (`config/middleware.py`): validates or generates `X-Request-ID`, echoes it,
  and logs `request_completed` with method/path/status/duration.
- Optional Sentry backend (`SENTRY_DSN`, `SENTRY_TRACES_SAMPLE_RATE`,
  `send_default_pii=False`).
- S3-compatible persistent media storage via `django-storages`
  (`AWS_STORAGE_BUCKET_NAME` and related `AWS_*` env vars); `STORAGES` uses
  WhiteNoise compressed manifest static storage. `SERVE_MEDIA_FILES=True`
  opts in to Django serving `/media/` for single-node/Compose deployments,
  and production URLconf serves media only when that flag is enabled.
- Shared Redis cache (`REDIS_URL`) for DRF throttling across Gunicorn workers;
  report creation (10/hour/user), photo/evidence uploads (60/hour/user), and
  existing auth/community throttles reviewed and documented.
- SMTP email hardening: `EMAIL_TIMEOUT`, `fail_silently=False`, structured
  `transactional_email_failed` logging, production system-check warnings for
  non-delivering email backends, unserved local media, weak `SECRET_KEY`, and
  advisory infos for SSL redirect/shared cache.
- PostgreSQL `DATABASE_URL` with `CONN_MAX_AGE=600`, health checks, and
  query-string pass-through (e.g. `sslmode=require`).
- Container/deployment assets: `Dockerfile`, `docker-entrypoint.sh` (migrate,
  collectstatic, optional admin bootstrap), `.dockerignore`, root
  `docker-compose.yml` (PostgreSQL + Redis + backend + nginx frontend),
  `../scripts/backup_postgres.sh` / `restore_postgres.sh`, and updated
  `render.yaml` health check + environment placeholders.

## Deterministic Triage & AI Copilot (Phases 9-10)

- **Deterministic triage (`core/triage.py`)**: every non-hidden report gets an
  explainable 0-100 impact score from severity wording, supporters, nearby
  cluster size, recency, SLA pressure, and category urgency. Suggested priority
  bands are `Critical` (>=70), `High` (>=45), `Medium` (>=22), otherwise `Low`
  (mapped to report priorities `Critical`/`High`/`Normal`/`Low`). Reports in
  the same category within 500 m and 45 days form a `ReportCluster`; reports
  without coordinates are still scored but not clustered. Apply/override
  decisions are stored in `ReportTriageDecision`. Triage refreshes on create,
  edit, support toggle, assignment, and status changes; failures are logged
  and never block the primary request.
- **Management commands**:
  `python manage.py refresh_triage --limit 200` (backfill/scheduled refresh)
  and `python manage.py generate_ai_suggestions --limit 100 [--report ID] [--force] [--dry-run]`.
- **AI copilot (`core/ai.py`, optional)**: disabled by default
  (`AI_ENABLED=False`). The `heuristic` provider works offline and uses
  deterministic keyword rules; the OpenAI-compatible provider (including Groq
  via `AI_PROVIDER=groq`, base URL `https://api.groq.com/openai/v1`) uses
  `AI_API_BASE_URL`, `AI_API_KEY`, `AI_MODEL`, `AI_TIMEOUT_SECONDS`, and
  `AI_MAX_OUTPUT_TOKENS`. Provider failures fall back to the heuristic with
  logging. `AI_SHADOW_MODE=True` records suggestions for evaluation without
  allowing acceptance; assist mode (`AI_SHADOW_MODE=False`) enables human
  accept/reject. Suggestions are advisory only: accepting a category updates
  the report category, accepting a priority updates priority and records a
  triage decision, and all review decisions are audited.
- **Privacy**: the context builder sends only title, capped description,
  category, state/LGA, rounded coordinates, age, support/cluster counts, and
  status; reporter identity, email, reference, and exact coordinates are
  excluded, and report text is treated as untrusted data.
- **Endpoints**: triage overview/detail/refresh/apply under
  `admin/triage/` and `authority/triage/`; AI status and per-report
  `ai-suggestions/` (GET/POST) plus `.../ai-suggestions/<suggestion_id>/decision/`
  under both admin and authority scopes. AI suggestion generation is throttled
  to 20 requests/hour per user; authority scope is limited to the assigned
  organization and hidden reports are excluded.

---

```
backend/
├── config/              # Django project configuration
│   ├── __init__.py
│   ├── asgi.py
│   ├── settings.py      # Django settings (env-based via python-decouple)
│   ├── urls.py          # URL routing (/api/v1/ -> core app)
│   └── wsgi.py
├── core/                # Core API app
│   ├── __init__.py
│   ├── admin.py         # Django admin (UserAdmin with audit-aware role/status changes)
│   ├── apps.py
│   ├── management/
│   │   └── commands/
│   │       └── bootstrap_admin.py  # Bootstrap initial platform admin
│   ├── migrations/      # Schema migrations (through 0013_reportcluster_reporttriage_reporttriagedecision_and_more)
│   ├── models.py        # User, Organization, onboarding claims, reset tokens, categories, reports, photos/evidence, history, notifications, comments, support, flags
│   ├── permissions.py   # IsResident, IsAuthority, IsPlatformAdmin, report-scope helpers
│   ├── serializers.py   # Validation + public/admin/authority representations
│   ├── tests.py         # Backend test suite
│   ├── urls.py          # Core app URLs (/api/v1/...)
│   └── views.py         # Auth, reports, photos, comments, support, flags, authority, admin views
├── .env.example         # Environment variable template
├── .gitignore           # Git ignore rules
├── manage.py            # Django CLI
├── README.md            # This file
└── requirements.txt     # Pinned Python dependencies
```

## API Overview (all under `/api/v1/`)

| Area | Endpoints |
|------|-----------|
| Health & auth | `health/` (liveness), `health/ready/` (readiness incl. DB), `auth/csrf-token/`, `auth/register/`, `auth/login/`, `auth/refresh/`, `auth/logout/`, `auth/me/`, `auth/password-reset/`, `auth/password-reset/confirm/`, `auth/change-password/` |
| Public organizations & onboarding | `organizations/approved/` (public safe list), `organizations/onboarding/` (request new org or claim approved org), `organizations/onboarding/mine/` (own requests/claims) |
| Categories | `categories/` (GET public active list; admin `?include_inactive=1`; POST admin create), `categories/<id>/` (PATCH admin edit/activate/deactivate) |
| Reports | `reports/` (GET public list, POST resident create; filters `category/status/state/lga/search/bbox`), `reports/map/` (GET public lightweight markers, same filters + `bbox` + `limit`), `reports/locations/` (GET live State/LGA facets), `reports/mine/`, `reports/<id>/` (GET detail, PATCH owner edit), `reports/<id>/photos/`, `reports/<id>/comments/`, `reports/<id>/support/`, `reports/<id>/flag/` |
| Authority | `authority/organization/` (signed-in authority's agency profile), `authority/analytics/` + `authority/analytics/export/` (org-scoped summary + CSV), `authority/triage/` (impact overview + clusters), `authority/ai/status/`, `authority/reports/`, `authority/reports/activity/`, `authority/reports/<id>/triage/` + `.../triage/refresh/` + `.../triage/apply/`, `authority/reports/<id>/ai-suggestions/` (GET/POST) + `.../ai-suggestions/<suggestion_id>/decision/`, `authority/reports/<id>/status/`, `authority/reports/<id>/resolution-evidence/` |
| Notifications | `notifications/`, `notifications/unread-count/`, `notifications/read-all/`, `notifications/<id>/read/` (recipient-scoped, authenticated) |
| Admin reports | `admin/analytics/` + `admin/analytics/export/` (platform summary + CSV), `admin/triage/` (impact overview + clusters), `admin/ai/status/`, `admin/reports/flags/` (status filter), `admin/reports/flags/<id>/` (resolve/dismiss + optional hide), `admin/reports/<id>/visibility/` (hide/restore), `admin/reports/moderation-history/`, `admin/reports/<id>/status/`, `admin/reports/<id>/assignment/`, `admin/reports/<id>/triage/` + `.../triage/refresh/` + `.../triage/apply/`, `admin/reports/<id>/ai-suggestions/` (GET/POST) + `.../ai-suggestions/<suggestion_id>/decision/` |
| Admin users | `admin/users/`, `admin/users/<id>/`, `.../status/`, `.../role/`, `.../profile/`, `.../organization/`, `.../audit-history/` |
| Admin organizations | `admin/organizations/`, `admin/organizations/<id>/`, `admin/organizations/<id>/approval/`, `admin/organization-claims/`, `admin/organization-claims/<id>/` |

## Implemented Scope

- **Auth**: register (requires validated name, state, and LGA against `core/civic_constants.py`; always resident role), login, refresh rotation + blacklist, logout, me, profile update; JWT access token in body, HttpOnly refresh cookie, CSRF token flow, login/registration throttles. Password reset emails a single-use, expiring token (`PasswordResetToken`, SHA-256 hash, configurable timeout) with a generic response (no account enumeration) and revokes outstanding sessions on confirmation; authenticated change-password verifies the current password, rejects reuse, and blacklists refresh tokens.
- **Reports**: public listing/filtering/search/pagination (including optional `bbox` viewport filtering), resident creation with race-safe `CT-YYYY-NNNN` reference allocation, resident edit of Submitted reports, photo upload (max 4, 5MB, image validation, orphan cleanup on failure). Coordinates (`latitude`/`longitude`) are optional WGS84 pairs validated as a pair; reports without coordinates stay listed but are omitted from markers.
- **Map & location intelligence**: `/reports/map/` serves lightweight public markers (non-hidden, coordinates present, same filters as the list, optional `bbox`, `limit` default 500/max 1000, truncation metadata, no reporter identity); `/reports/locations/` serves live State/LGA counts for filter facets. Malformed, non-finite, or inverted bbox bounds return 400.
- **Community**: comments (public GET, authenticated POST, anonymous public author label), idempotent support toggle, idempotent flagging (admin flag list exposes no flagger PII).
- **Notifications**: persisted per-recipient notifications on status changes, new comments (non-self), and report assignment; list/unread-count/mark-read/mark-all-read endpoints; polling badge + full resident notifications page.
- **Authority & admin workflows**: org-scoped authority list/activity, org-isolated authority status updates, admin cross-org status updates + assignment, status history audit trail, conditional UPDATE conflict protection.
- **Admin completeness**: category edit/activate/deactivate with inactive listing, flag resolve/dismiss with optional report hiding, report hide/restore excluded from public/authority feeds, append-only `ReportModerationEvent` audit trail exposed to admins, reporter moderation notifications.
- **Admin management**: users (status/role/organization assignment/profile/audit history, self + last-admin protection, deactivation revokes refresh tokens), organizations (list/detail/update/approval with reviewer metadata and requester email), organization claims (admin list + approve/reject; approval promotes resident to authority staff and assigns the organization transactionally), dashboard counts via `adminStatsApi`.
- **Organization onboarding**: authenticated residents/authority staff can request a new organization or claim an existing approved organization via `organizations/onboarding/`; admins review requests through organization approval and claims through `/admin/organization-claims/`; staff-to-organization assignments are audited in `UserOrganizationHistory` and merged into per-user audit history.
- **Resolution evidence & transparency**: assigned-organization authority staff can upload up to 4 validated evidence photos (5 MB, JPEG/PNG/WebP) once a report is `Resolved`; public report detail exposes resolution photos, a safe role-labeled status timeline, and category SLA hours; authority profile endpoint returns the user's agency details.
- **Analytics & CSV export**: `core/analytics.py` builds role-scoped analytics payloads without reporter PII: totals/resolution rate/supporters, status and category mixes, resolution time (average/median/per-category), SLA buckets (met, breached, overdue, at-risk, on-track, closed, untracked, breach total, met rate), trailing monthly creation/resolution trends (`months` 1–24, default 6), and top-10 State/LGA hotspots. Admin endpoints aggregate every report; authority endpoints are restricted to the signed-in user's organization and exclude hidden reports. CSV exports include report metadata/coordinates/supporters/created/resolved/SLA state with attachment headers, `nosniff`, and formula-injection neutralisation.
- **Production hardening & observability (Phase 8)**: structured JSON logs + `X-Request-ID` correlation; optional Sentry (backend via `sentry-sdk[django]`, frontend loader script); liveness (`health/`) and DB readiness (`health/ready/`) probes; S3-compatible persistent media storage + opt-in local media serving; optional Redis shared cache with report-create (10/hour/user) and upload (60/hour/user) throttles plus reviewed auth/community limits; SMTP email timeout/failure logging; production system checks (`core/checks.py`); Docker/Compose stack, backup/restore scripts, deployment runbook and launch checklist.
- **Deterministic triage & AI copilot (Phases 9-10)**: explainable impact scoring, priority bands, nearby same-category clustering, scoped triage overview/detail/apply endpoints with audit trail; optional advisory AI suggestions (disabled/heuristic/OpenAI-compatible) with anonymised context, strict JSON validation, heuristic fallback, shadow/assist modes, human accept/reject decisions, throttling, and `refresh_triage`/`generate_ai_suggestions` management commands.
- **Frontend integration**: React 19 + Vite + React Router + Tailwind v4 at `../civic-trace-main/` consumes the live API through `src/services/civicService.js`.

Remaining work is tracked in [`../PHASES.md`](../PHASES.md).
