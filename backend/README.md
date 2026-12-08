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

## Project Structure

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
│   ├── admin.py         # Django admin (UserAdmin, OrganizationAdmin)
│   ├── apps.py
│   ├── management/
│   │   └── commands/
│   │       └── bootstrap_admin.py  # Bootstrap initial platform admin
│   ├── migrations/
│   │   └── 0005_reportcomment_reportflag_reportsupport.py
│   ├── tests.py         # Backend tests
│   ├── urls.py          # Core app URLs
│   └── views.py         # Health, auth, report, comment, support, flag views
├── .env.example         # Environment variable template
├── .gitignore           # Git ignore rules
├── manage.py            # Django CLI
├── README.md            # This file
└── requirements.txt     # Pinned Python dependencies
```

## Stage Scope

Stage 4F (complete):

- **4D**: Authentication — register, login, refresh, logout, me (JWT access token in body, HttpOnly refresh cookie, rotation + blacklist)
- **4E.1**: Reports — public listing/filtering/pagination, resident creation, resident edit of Submitted reports, photo upload (max 4, 5MB, image validation)
- **4E.2**: Report photos — upload with concurrency-safe locking, orphaned file cleanup on DB failure
- **4E.3**: Authority & admin workflows — org-scoped authority report list, org-isolated status updates, admin cross-organization status updates, admin report assignment, status history audit trail, conditional UPDATE for conflict protection
- **4E.4**: Comments (public GET, authenticated POST, server-assigned author "Resident" label), support toggle (idempotent, unique per user/report), flagging (idempotent per user/report, admin-only flag list with no flagger PII)
- **4F.2.1**: Read-only API contract verification against frontend workflows
- **4F.3**: Frontend authentication integration — real API service, backend-derived auth state, ProtectedRoute with backend role enforcement, auth loading state routing

Frontend: React 19 + Vite + React Router + Tailwind v4 at `ai-studio/civic-trace-main/`
