# CivicTrace Launch & Security Checklist (through Phase 10)

Use this checklist before opening CivicTrace to the public and again for
material changes. Pair it with [`docs/DEPLOYMENT.md`](./DEPLOYMENT.md).
Copy into the release ticket and record owner/date for every checked item.

Environment URLs (fill in):

- Frontend: `https://________________`
- Backend API: `https://________________`
- Admin login: `https://________________/login`
- Sentry project(s): `________________`
- Status/incident channel: `________________`
- Backup location: `________________`

---

## 1. Release gate: code, tests, builds

- [ ] Frontend lint passes (pure JS/JSX, zero TypeScript):
      `cd civic-trace-main && npm run lint`
- [ ] Frontend unit tests pass: `npm test` (297 tests as of Phase 10)
- [ ] Frontend production build succeeds: `npm run build`
- [ ] Backend test suite passes: `cd backend && python manage.py test`
      (556 tests as of Phase 10)
- [ ] No pending model changes:
      `python manage.py makemigrations --check --dry-run`
- [ ] No Django system check errors: `python manage.py check`
- [ ] CI workflow is green on the release commit (frontend + backend jobs).
- [ ] `requirements.txt` and `package-lock.json` are committed and installable
      from a clean checkout (`pip install -r requirements.txt`, `npm ci`).
- [ ] Docker images build cleanly (local or CI):
      `docker compose build`
- [ ] `docker compose config -q` validates with production-like `.env`.

---

## 2. Secrets & environment configuration

- [ ] `DJANGO_ENV=production` and `DEBUG=False` on the backend.
- [ ] `SECRET_KEY` is 50+ random characters, unique per environment, and not
      committed or shared with staging/local.
- [ ] `ALLOWED_HOSTS`, `CORS_ALLOWED_ORIGINS`, and `CSRF_TRUSTED_ORIGINS`
      contain only real production hostnames/origins (no localhost, no `*`).
- [ ] `FRONTEND_URL` is the production frontend URL (password-reset links).
- [ ] `DATABASE_URL` uses TLS (`sslmode=require`) and a least-privilege app
      role (not the database superuser/owner unless required for migrations —
      if separate, the migration role is used only during releases).
- [ ] `REDIS_URL` points to a production Redis with authentication/TLS and is
      reachable from the backend.
- [ ] `SENTRY_DSN` / `VITE_SENTRY_DSN` are production projects, with
      `send_default_pii` effectively disabled (default in this codebase).
- [ ] AI copilot is configured intentionally: `AI_ENABLED` is `False` unless
      approved; if enabled, `AI_PROVIDER`/`AI_API_KEY` are set as secrets and
      rollout starts with `AI_SHADOW_MODE=True` (deterministic triage works
      with AI disabled).
- [ ] `SUPERADMIN_EMAIL` / `SUPERADMIN_PASSWORD` were used only for first boot
      and removed from the environment afterward; the initial admin password
      was rotated and stored in the team password manager.
- [ ] `.env` files and any generated secrets are absent from git history and
      build artifacts; repository secret scanning is enabled.

---

## 3. Database, migrations & backups

- [ ] Production PostgreSQL is provisioned with a backup policy (automated
      daily backups and/or PITR if supported by the provider).
- [ ] `python manage.py showmigrations core` shows all migrations applied.
- [ ] `python manage.py check --deploy` passes with the production environment
      and every warning/hint is reviewed or addressed (CI runs with
      `--fail-level WARNING` using hardened HSTS/SSL/Redis/SMTP settings).
- [ ] Fresh backup taken immediately before the release:
      `DATABASE_URL=... sh scripts/backup_postgres.sh`
- [ ] Off-site copy exists in a separate bucket/account with encryption at
      rest and restricted access (lifecycle/versioning configured).
- [ ] Backup checksum verifies, and a **restore drill** into a disposable
      database succeeded using `scripts/restore_postgres.sh` (or the Compose
      `pg_restore` equivalent), with smoke checks afterward.
- [ ] RPO/RTO values are documented and match the backup frequency.
- [ ] Database connections are restricted to the app/ops network; public DB
      access is disabled unless protected by SSL + allowlist.
- [ ] Backup failure alerting exists (cron/platform job failure notification).

---

## 4. Persistent media storage

- [ ] Either S3-compatible storage is configured
      (`AWS_STORAGE_BUCKET_NAME`, region, endpoint/custom domain, key or
      instance role), or `SERVE_MEDIA_FILES=True` with a persistent volume on
      a single-node deployment.
- [ ] Bucket is private unless `AWS_QUERYSTRING_AUTH=False` + CDN/public
      policy is intentional; versioning/lifecycle policy is configured.
- [ ] Backend credentials are scoped to bucket/prefix (`GetObject`,
      `PutObject`, `DeleteObject`, `ListBucket` only); no wildcard admin keys.
- [ ] Upload a report photo in production, reload it from a second
      device/incognito window, and restart/redeploy the backend — the image
      still loads (not stored on ephemeral disk).
- [ ] Upload resolution evidence as an authority user and verify it loads.
- [ ] Oversized (>5 MB) or non-image upload is rejected client-side and
      server-side; photo count of 4 per report is enforced.
- [ ] Old/dev media files are not referenced by production reports; database
      and media backup/restore procedures are aligned.

---

## 5. Transactional email

- [ ] `EMAIL_BACKEND=django.core.mail.backends.smtp.EmailBackend` and SMTP
      host/port/credentials/TLS settings are set for the chosen provider
      (SES, SendGrid, Mailgun, Postmark, ...).
- [ ] `DEFAULT_FROM_EMAIL` uses a verified sending domain; SPF, DKIM, and
      DMARC records are published and pass (check provider/domain checker).
- [ ] `EMAIL_TIMEOUT` is set (default 10s) so SMTP outages do not hang workers.
- [ ] Password-reset email requested for a real test account arrives, link
      opens the production frontend, and reset succeeds.
- [ ] Expired/reused reset token is rejected; unknown email gets the same
      generic response and sends no mail.
- [ ] Organization approval/rejection decision email arrives for a test
      organization claim.
- [ ] Simulated SMTP failure logs `transactional_email_failed` without
      returning a 5xx or revealing account existence.
- [ ] System check does not warn `core.W001` (non-delivering email backend).

---

## 6. Rate limits & abuse handling

- [ ] Report creation is throttled at 10/hour per resident; the 11th
      `POST /api/v1/reports/` within the window returns HTTP 429, while
      `GET /api/v1/reports/` still returns 200.
- [ ] Login/refresh (5/min per IP), registration (5/hour per IP), password
      reset (5/hour per IP, confirm 10/min per IP), change password (5/min per
      user), comments (5/min), supports (20/min), flags (5/min), org
      onboarding (10/hour), and photo/evidence uploads (60/hour) behave as
      documented in `docs/DEPLOYMENT.md`.
- [ ] With `REDIS_URL` configured, throttle counters are shared across
      Gunicorn workers and survive a backend restart (verify by hitting a
      limit, restarting, and confirming the limit still holds).
- [ ] Redis outage/failover procedure is understood (Redis is required for
      throttled endpoints when configured; monitor it).
- [ ] Cloud/WAF/DDoS protection and request body size limits are enabled at
      the edge where available (`client_max_body_size 25m` in nginx config).
- [ ] Admin moderation flow verified: flag report → resolve/dismiss → optional
      hide/restore; moderation history is recorded.
- [ ] CSV analytics exports return attachment headers, include
      `X-Content-Type-Options: nosniff`, neutralise formula-leading text, and
      exclude reporter PII.

---

## 7. Observability, uptime & alerting

- [ ] `GET /api/v1/health/` returns 200 from an external monitor.
- [ ] `GET /api/v1/health/ready/` returns 200 in production and 503 when DB is
      unreachable (verify in staging).
- [ ] External uptime checks configured from at least two regions for API
      liveness, API readiness, and frontend home page.
- [ ] Alerts route to an on-call channel/email with runbook link; alert test
      was received and acknowledged.
- [ ] Backend logs are collected from stdout as structured JSON and include
      `request_id`, `method`, `path`, `status_code`, `duration_ms`.
- [ ] API responses include `X-Request-ID`; a client-supplied unsafe value is
      replaced; the same id appears in logs for a test request.
- [ ] Backend Sentry receives a controlled test exception with environment and
      release tags; PII is not attached.
- [ ] Frontend Sentry (if `VITE_SENTRY_DSN` set) receives a controlled browser
      error with `sendDefaultPii` false; if unset, verify no Sentry script is
      loaded.
- [ ] Alerting exists for 5xx spikes, 429 spikes, readiness failures, backup
      failures, and `transactional_email_failed` logs.
- [ ] Log retention and access controls are set on the logging platform.

---

## 8. Frontend, PWA, SEO & accessibility

- [ ] Frontend production build points `VITE_API_BASE_URL` at the production
      API (or same-origin `/api/v1` behind the nginx proxy).
- [ ] HTTPS is active with a valid certificate; HTTP redirects to HTTPS; HSTS
      enabled appropriately.
- [ ] `robots.txt` and `sitemap.xml` use the real production origin (replace
      placeholder `https://civictrace.ng`).
- [ ] Home, Explore, About, Submit, and a report detail page return 200 on
      direct URL load/refresh (SPA rewrite works on host/nginx).
- [ ] Dynamic report page title, description, canonical URL, Open Graph and
      Twitter meta tags render correctly (inspect page source or link preview
      debugger).
- [ ] PWA manifest (`/manifest.webmanifest`) loads with valid PNG/SVG icons;
      install prompt/Add to Home Screen works on supported browsers.
- [ ] Service worker (`/sw.js`) registers in production, caches the app shell
      and static assets only, never `/api/` or cross-origin traffic, and
      `/offline.html` is shown when navigating offline. Serving headers for
      `/sw.js` are `no-cache`.
- [ ] Offline banner appears when connectivity drops and clears on reconnect.
- [ ] Client-side image validation, compression, and framing (Original/4:3/1:1)
      work on Submit Report; authority evidence upload shows optimising/busy
      states.
- [ ] Share buttons (copy link, WhatsApp, X, native share where supported)
      produce the canonical report URL and show status feedback.
- [ ] Optimistic support toggle updates immediately and rolls back with an
      inline error on simulated failure.
- [ ] Light/dark themes, mobile widths (320–414px), and desktop layouts
      visually reviewed on Home, Explore, Report detail, Submit, dashboards
      (resident, authority, admin), auth, and analytics panels.
- [ ] Keyboard-only pass: skip-to-content link works in public and dashboard
      layouts; mobile sidebar traps focus/dialog semantics and closes with
      Escape; focus outlines visible; all form controls labelled.
- [ ] Lighthouse/axe review: no critical accessibility issues; color contrast
      checked in light and dark modes; reduced-motion preference respected for
      animations.

---

## 9. Security & privacy sign-off

- [ ] Public report APIs never expose reporter email/identity; analytics JSON
      and CSV contain no reporter PII.
- [ ] Role/organization scoping verified: resident cannot access
      authority/admin endpoints; authority only sees assigned organization's
      non-hidden reports; admin-only endpoints reject other roles (401/403).
- [ ] `/api/v1/admin/analytics/`, `/authority/analytics/`, and CSV exports
      enforce authentication/authorization and return 403/401 when unauthenticated.
- [ ] Triage/AI endpoints enforce admin/authority scope (authority limited to
      assigned organization, hidden reports excluded) and return 403/401 for
      unauthorized roles. AI suggestions never apply automatically; shadow mode
      is read-only, assist mode requires explicit human accept/reject, and AI
      generation is throttled at 20/hour/user.
- [ ] AI context privacy verified: only anonymised report fields (no reporter
      identity, email, reference, or exact coordinates) are sent to a provider;
      provider failures fall back to the heuristic provider with logging.
- [ ] Deterministic triage backfill tested: `python manage.py refresh_triage --limit 50`
      (and `python manage.py generate_ai_suggestions --limit 20 --dry-run` if AI
      is enabled).
- [ ] Production cookies have `Secure`; `SameSite`/`HttpOnly` verified in
      browser devtools; CSRF protection active on cookie-auth flows.
- [ ] Django admin access limited to platform admins and protected at the
      edge if desired; default/weak demo accounts do not exist.
- [ ] Dependency audit reviewed (`pip-audit` optional, `npm audit
      --omit=dev`); no unpatched critical vulnerabilities.
- [ ] Privacy policy/terms and data-retention expectations reviewed for
      uploaded photos/evidence; contact path for takedown/correction exists.
- [ ] Sentry/logging stacks do not receive passwords, tokens, or full PII;
      `send_default_pii=False` confirmed for both backend and frontend.
- [ ] `python manage.py check --deploy` has no unresolved production
      warnings (HSTS include-subdomains/preload flags are set only when
      appropriate; CI runs the strict warning gate).

---

## 10. Launch day & rollback readiness

- [ ] Latest database backup exists and restore command was tested.
- [ ] Previous backend image/release tag and frontend deployment are known and
      can be rolled back quickly.
- [ ] Environment variables for rollback target remain documented.
- [ ] Incident contacts table in `docs/DEPLOYMENT.md` is filled in and
      accessible to on-call responders.
- [ ] Smoke test script completed after deploy: health + readiness, register,
      verify, login, submit report with photo, support/comment, authority
      status update + resolution evidence, admin analytics + CSV export,
      password reset email.
- [ ] Post-launch monitoring window (first 24–72h): watch Sentry, 5xx/429
      spikes, DB connections/CPU, Redis availability, media storage errors,
      and email failures.
- [ ] Post-launch retrospective scheduled and launch checklist archived in the
      release ticket.

---

## Quick verification commands

```bash
# Backend (from backend/)
python manage.py test
python manage.py check
python manage.py makemigrations --check --dry-run
# Use the production env values from section 2. Add
# SECURE_HSTS_INCLUDE_SUBDOMAINS / SECURE_HSTS_PRELOAD and Redis/SMTP/S3
# settings to make this warning-free.
DJANGO_ENV=production DEBUG=False SECRET_KEY=... ALLOWED_HOSTS=... \
  DATABASE_URL=... python manage.py check --deploy

# Frontend (from civic-trace-main/)
npm run lint
npm test
npm run build

# Compose parity (from repo root)
cp .env.compose.example .env   # then edit SECRET_KEY/POSTGRES_PASSWORD
docker compose up --build -d
docker compose ps
curl -fsS http://localhost:8080/api/v1/health/ready/
curl -fsS -I http://localhost:8080/
curl -fsS http://localhost:8080/sw.js | head -n 5
```
