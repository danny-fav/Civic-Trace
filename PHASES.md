# CivicTrace Completion Roadmap

This roadmap closes the gaps between the current Stage 4F build and a complete,
premium, production-ready civic reporting platform.

| Phase | Theme | Key Outcomes |
|-------|-------|--------------|
| 1 | Foundation & developer workflow | Local proxy, cross-platform scripts, full test coverage, cleanup, CI, truthful docs |
| 2 | Notifications | Persistent notifications on status changes / comments / flags, badge + page |
| 3 | Admin completeness | Report assignment UI, category edit/deactivate, flag resolution |
| 4 | Authority & resolution evidence | Evidence photo upload on resolve, org profile details, SLA awareness |
| 5 | Resident onboarding & account lifecycle | Password reset/change, richer registration, org onboarding flow |
| 6 | Real map & location intelligence | Interactive map with stored coordinates, clustering, LGA coverage |
| 7 | Premium product polish | SLA analytics, trend charts, exports, PWA/offline, accessibility, sharing, SEO |
| 8 | Production hardening | Persistent media storage, throttles, email, observability, backups, launch checklist |
| 9 | Deterministic triage | Explainable impact scoring, nearby issue clusters, priority suggestions with audit trail, dashboard panels |
| 10 | AI triage copilot | Optional heuristic/OpenAI-compatible advisory suggestions (category, priority, summary, duplicate) with human accept/reject, shadow mode, privacy-safe context |

---

## Phase 1 — Foundation & Developer Workflow ✅ Complete

Goal: make the dev loop trustworthy and cross-platform before adding features.

- [x] Vite dev proxy defaults to local Django (`http://127.0.0.1:8000`), override via
      `VITE_API_PROXY_TARGET` (never silently hits production).
- [x] `npm test` runs all frontend tests, including `src/services/civicService.test.js`.
- [x] `npm start` and `npm run clean` work on Windows PowerShell (no POSIX env syntax / `rm -rf`).
- [x] Remove demo/mock `mockData.js`; keep brand/map assets in a focused `brandAssets.js`.
- [x] Update `.env.example`, frontend README and backend README to describe the real API-connected app.
- [x] Add GitHub Actions CI: frontend lint/tests/build + backend Django tests.
- [x] Fast password hasher under `manage.py test` (402 tests: >12 min → ~5 s).
- [x] Verify: lint, 168 frontend tests, production build, 402 backend tests all pass.

## Phase 2 — Notifications (end-to-end) ✅ Complete

Goal: replace the placeholder notifications page with real, persisted notifications.

- [x] Backend `Notification` model (recipient, kind, title/body, report FK, read_at, created_at) + migration `0009_notification`.
- [x] Notifications created atomically on status changes (authority/admin), new comments (not self), and admin assignment to an organization's active authority staff.
- [x] Endpoints: `notifications/` (paginated, `unread=1` filter, includes `unread_count`), `notifications/unread-count/`, `notifications/<id>/read/`, `notifications/read-all/`; strict recipient scoping (404 for others' items).
- [x] Frontend: `notificationsApi`, backend-driven unread badge in `AppStateContext` (load on auth, refresh on focus + 60s poll), full `ResidentNotificationsPage` (All/Unread tabs, mark one/all read, pagination, errors/empty/loading).
- [x] Also wired the API client's registered 401 refresh handler in `AppStateContext` so access-token rotation works during sessions.
- [x] Tests: 17 new backend tests (creation hooks, recipient scoping, idempotent mark-read, read-all), 5 new frontend service tests. Suite: 419 backend / 173 frontend passing.

## Phase 3 — Admin Completeness ✅ Complete

Goal: every admin capability implied by the UI and backend exists.

- [x] Report assignment UI wired to `PATCH /admin/reports/<id>/assignment/` using the admin organizations list (assign/reassign/unassign, current agency shown, error handling; hidden reports included for admins via `include_hidden=1`).
- [x] Category management: `PATCH /categories/<id>/` (name, description, SLA, lead agency, active flag; immutable slug), admin `GET /categories/?include_inactive=1`, frontend edit form + activate/deactivate with status badges.
- [x] Flag moderation: `PATCH /admin/reports/flags/<id>/` resolve/dismiss with note + optional `hide_report`, status filter on admin flag list, decide-once/idempotent/conflict rules.
- [x] Report visibility: `PATCH /admin/reports/<id>/visibility/` hide/restore; hidden reports excluded from public/authority feeds, public detail 404 except admin/reporter; reporter notified via `moderation` notification.
- [x] Audit history: `ReportModerationEvent` model (migration `0010_admin_completeness`) + `GET /admin/reports/moderation-history/` with `report_id`/`flag_id` filters, surfaced as an audit trail section on the admin reports page.
- [x] Tests: 20 new backend tests (category management, flag decisions, visibility lifecycle, permissions, audit history), 9 new frontend service tests, mapping tests updated. Suite: 439 backend / 189 frontend passing.

## Phase 4 — Authority & Resolution Evidence ✅ Complete

Goal: transparent, verifiable resolutions.

- [x] `ReportResolutionPhoto` model (migration `0011_authority_resolution_evidence`) + `POST /authority/reports/<id>/resolution-evidence/` (assigned-org authority only, `Resolved` status only, max 4, 5 MB, JPEG/PNG/WebP content validation, orphan cleanup on failure).
- [x] Public report detail exposes `resolution_photos` (safe `image_url`, `caption`, `uploaded_at`) and `status_history` (previous/new status, reason, timestamp, role-based `actor_label` with no personal identity); public report list/detail expose `category_sla_hours`; public `ReportTimeline` renders submission, transitions, and resolution evidence.
- [x] `GET /authority/organization/` returns the signed-in authority user's organization details (name, code, state, sectors, approval status, contact/hq, authority count); `AuthorityProfilePage` fetches and renders them (loading/error/unassigned states).
- [x] SLA helpers (`src/utils/sla.js`) and `SlaBadge` compute on-track / at-risk / overdue / met / breached / closed from `Category.sla_hours` and `created_at` (using recorded closing transition timestamp when available), shown on the authority queue and authority report detail.
- [x] Authority report detail adds resolution evidence upload UI (preview, caption, 5 MB/type validation, status gating) and a per-report public timeline; fixed multipart `Content-Type` handling for photo/evidence uploads.
- [x] Tests: 12 new backend tests (org profile access, evidence upload permissions/org scoping/hidden reports, transition gating, size/format/max limits, public rendering, hidden evidence 404) and frontend mapping/service/SLA tests. Suite: 451 backend / 211 frontend passing.

## Phase 5 — Resident Onboarding & Account Lifecycle — ✅ Complete

Goal: users can fully self-serve.

- [x] Backend registration requires validated `name`, `state`, and `lga` (mirrored Nigerian states/LGAs in `core/civic_constants.py` matching the frontend); `RegisterPage` collects state/LGA dependent selects and `validateRegisterForm` rejects unsupported jurisdictions; tests cover validation and role forcing.
- [x] Single-use, SHA-256-hashed, expiring `PasswordResetToken` plus throttled `POST /auth/password-reset/` (generic response, no account enumeration) and `POST /auth/password-reset/confirm/`; `POST /auth/change-password/` verifies current password, rejects reuse, and revokes refresh sessions.
- [x] Frontend `/forgot-password` and `/reset-password?token=` pages with validation and error/success states; `ChangePasswordSection` added to resident and authority profile pages; Login "Forgot password?" links to the reset request flow.
- [x] Organization onboarding: `Organization` review metadata (`submitted_by`, `reviewed_by`, `reviewed_at`, `review_note`), `OrganizationClaimRequest`, `UserOrganizationHistory`, `GET /organizations/approved/`, `POST /organizations/onboarding/` (`new` request or `claim` approved org), `GET /organizations/onboarding/mine/`, and `OnboardingPage` UI at `/onboarding/organization` with request/claim forms and history.
- [x] Admin workflows: `GET /admin/organization-claims/` + `PATCH /admin/organization-claims/<id>/` (transactional approve promotes resident→authority and assigns org; rejection leaves role/org unchanged; decided claims final) surfaced in `AdminOrganizationsPage` with detail fetch, submitter/reviewer metadata, authority staff and claim review; `PATCH /admin/users/<id>/organization/` + selector for authority staff in `AdminUsersPage`; per-user audit history merges role, status, and organization changes.
- [x] Tests: 38 new backend tests (registration validation, reset expiry/single-use/session revocation, change password, organization/claim workflows, role and org scoping, staff assignment), 16 new frontend service/validation tests. Suite: 489 backend / 227 frontend passing; lint and production build pass.

## Phase 6 — Real Map & Location Intelligence — Complete

Goal: replace the static map with real geospatial functionality.

- [x] Backend map endpoints: `GET /reports/map/` returns lightweight public markers for non-hidden reports with coordinates using the same `category/status/state/lga/search` filters plus optional `bbox=min_lng,min_lat,max_lng,max_lat` and `limit` (default 500, max 1000) with `{count, returned, limit, truncated, markers}`; `GET /reports/locations/` returns live State/LGA facets with counts ordered alphabetically. Shared `_filter_public_reports`/`_parse_report_bbox` also power list filtering and reject malformed, non-finite, or inverted bounds with 400.
- [x] Coordinates are optional WGS84 pairs: `ReportCoordinateValidationMixin` validates latitude (-90..90) / longitude (-180..180), requires both when either is supplied on create, supports partial PATCH when the counterpart already exists, and allows clearing both to `null`. Map markers exclude reporter identity; reports without coordinates remain listed and are omitted from markers.
- [x] Frontend Leaflet (`leaflet@^1.9.4`, vanilla Leaflet in React wrappers, OpenStreetMap raster tiles, SVG/divIcon markers): `ReportMapCanvas` plots clustered markers with zoom-aware pixel-grid clustering (`src/utils/mapLogic.js`), active-marker highlighting, cluster click zoom/fit, and tile-error fallback status.
- [x] `InteractiveMapPanel` is now a real clustered map with a selected-report summary, accessible keyboard/screen-reader report list fallback, missing-coordinate notices, loading status and retryable error banner.
- [x] `ExploreReportsPage`: live State/LGA filters from `reportsApi.locations()` (with static fallback), dependent LGA select, dedicated map marker fetch from `reportsApi.mapMarkers`, split/list/map view modes, map/list selection sync, and ReportCard "Map" locate action that focuses the marker and switches to split view.
- [x] `LocationPickerMap` (click map or drag pin, geolocation button with permission/error states, clear pin, state-center sync, manual lat/lng inputs) wired into `SubmitReportPage` and `ResidentReportEditPage`; both accept optional coordinates, clear stale pins on state change, and serialize `latitude`/`longitude` as numbers or `null`.
- [x] Tests: 9 new backend tests (`ReportMapAndLocationPhase6Tests`) covering visibility, coords-only markers, filters, bbox, limit/truncation, privacy, location facets, and create/edit coordinate validation/clearing; frontend `mapLogic` unit tests, service tests for `reportsApi.mapMarkers`/`locations`, and mapping tests. Suite: 498 backend / 246 frontend passing; lint and production build pass.

## Phase 7 — Premium Product Polish — ✅ Complete

Goal: an experience that feels flagship.

- [x] Backend analytics engine (`core/analytics.py`) over scoped report querysets: totals, status/category counts, resolution time (average/median/per-category), SLA bucket counts (met/breached/overdue/at-risk/on-track/closed/untracked, breach totals, met rate), trailing 6-month creation/resolution trends (`months` 1–24), and top-10 State/LGA hotspots; reporter identity is never included.
- [x] Endpoints: `GET /admin/analytics/` + `GET /admin/analytics/export/` (platform admin, all reports) and `GET /authority/analytics/` + `GET /authority/analytics/export/` (authority, assigned org, non-hidden); CSV exports omit reporter PII, return attachment filenames, and neutralise spreadsheet formula injection.
- [x] Frontend `analyticsApi` (overview + authenticated CSV blob download), `src/utils/analytics.js`, and reusable `AnalyticsPanel` wired into `AdminOverviewPage` and `AuthorityOverviewPage` with loading skeletons, retryable error state, empty state, trend bars + accessible data table, hotspot bars, category workload, and CSV export feedback.
- [x] Report sharing: `ShareButtons` on `ReportDetailsPage` with native share (when supported), WhatsApp, X, and copy-link with clipboard fallback and live status, backed by `src/utils/share.js` tests.
- [x] Optimistic support toggles on `ReportDetailsPage`: immediate count/state flip, server reconciliation, exact rollback + inline error on failure, and duplicate-click guarding.
- [x] PWA/offline shell: `public/manifest.webmanifest`, PNG/SVG/maskable icons, `public/sw.js` (production-only registration; caches app shell + static assets only, never `/api/` or cross-origin traffic), `public/offline.html`, and a layout `OfflineBanner`.
- [x] Client-side image processing (`src/utils/imageTools.js`): type/5 MB validation, optional aspect crop, downscale/JPEG compression, wired into `SubmitReportPage` (up to 4 photos, framing selector, busy state) and `AuthorityReportDetailPage` resolution evidence.
- [x] Accessibility & SEO: skip-to-content links and `#main-content` targets in `PublicLayout`/`DashboardLayout`, mobile sidebar dialog semantics + Escape close, footer cleanup; dynamic per-page/report title, description, Open Graph/Twitter tags, and canonical URL via `useDocumentSeo` (`ReportDetailsPage`, Home, Explore, About, Submit); `public/robots.txt` + `public/sitemap.xml`; richer meta tags in `index.html`.
- [x] Tests: 7 new backend tests (`PlatformAnalyticsPhase7Tests`) covering role/org scoping, hidden reports, analytics metrics, monthly query bounds, CSV headers/content/attachment and injection neutralisation; frontend unit tests for analytics, share, SEO, image tools, and `analyticsApi` service calls. Suite: 505 backend / 276 frontend passing; lint and production build pass.

## Phase 8 — Production Hardening & Launch — ✅ Complete

Goal: safe, observable, durable deployment.

- [x] Persistent media storage: `STORAGES["default"]` switches to `django-storages` S3-compatible `S3Storage` when `AWS_STORAGE_BUCKET_NAME` is set (region/endpoint/custom domain/key prefix/optional credentials/query-string auth), with `requirements.txt` updated (`django-storages[s3]`, `boto3`). Local disk remains the dev default; `SERVE_MEDIA_FILES=True` opts in to Django serving `/media/` only for single-node/Compose deployments, and URLconf media routes are DEBUG-only otherwise. Backend and nginx Compose configs persist media in a named volume.
- [x] Production PostgreSQL: `DATABASE_URL` parsing (`postgres://`/`postgresql://`) with `CONN_MAX_AGE=600`, `CONN_HEALTH_CHECKS=True`, and query options pass-through (e.g. `sslmode=require`); migrations checked in CI (`makemigrations --check --dry-run`) and run on container boot. Added `scripts/backup_postgres.sh` (custom-format dump, optional GPG encryption, SHA-256 checksum, optional S3 upload, retention pruning) and `scripts/restore_postgres.sh` (checksum verification, optional GPG decrypt, single-transaction restore) plus backup/restore/rollback runbook in `docs/DEPLOYMENT.md`.
- [x] Shared cache & rate limits: optional Redis cache (`REDIS_URL`, `django.core.cache.backends.redis.RedisCache`, `redis` pinned) so DRF throttle counters are shared across Gunicorn workers; Compose runs Redis 7 and wires `REDIS_URL`. Added `ReportCreateRateThrottle` (10/hour per resident, POST only), `MediaUploadRateThrottle` (60/hour per user for photo/evidence uploads, POST only), and reviewed/documented all auth, onboarding, comment, support, and flag limits; public GET endpoints and health probes remain unthrottled.
- [x] Transactional email hardening: `EMAIL_TIMEOUT` env setting, SMTP provider configuration documented (SPF/DKIM/DMARC checks), `send_mail(fail_silently=False)` with structured `transactional_email_failed` logging on failure (password-reset and organization-decision emails still respond generically and never leak account existence).
- [x] Observability: `RequestLoggingMiddleware` validates/generates `X-Request-ID`, echoes it (exposed via CORS), and logs `request_completed` with method/path/status/duration; production `LOGGING` emits single-line JSON via `config/log_formatters.py`. Optional backend Sentry (`SENTRY_DSN`, `sentry-sdk[django]`, `send_default_pii=False`) and optional frontend Sentry Loader Script (`VITE_SENTRY_DSN`, `src/utils/errorReporting.js`, privacy defaults, no-op when unset/invalid) with tests. Added `GET /api/v1/health/` liveness (no DB) and `GET /api/v1/health/ready/` readiness (`SELECT 1`, 200/503 safe payload) plus uptime/alerting guidance.
- [x] Production checks: `core/checks.py` (registered via `CoreConfig.ready`) warns on non-delivering email backends, unserved local media, weak `SECRET_KEY`, and advises on SSL redirect/shared cache in production; `python manage.py check --deploy` reviewed and CI enforces `--fail-level WARNING` with hardened env.
- [x] Docker & deployment: `backend/Dockerfile` (non-root Gunicorn runtime, healthcheck, entrypoint runs migrate/collectstatic/optional admin bootstrap), `civic-trace-main/Dockerfile` (Node 22 build → nginx 1.27), `civic-trace-main/nginx.conf` (SPA fallback, gzip, security headers, no-cache for sw/manifest/HTML, `/api/` + `/media/` proxy, `/healthz`), root `docker-compose.yml` (PostgreSQL 16 + Redis 7 + backend + frontend with healthchecks/volumes), `.env.compose.example`, `.dockerignore` files, `.gitattributes`; `render.yaml` now includes `/api/v1/health/ready/` health check and Phase 8 env placeholders. CI adds migrations check, production deployment check, and Compose config validation.
- [x] Documentation: `docs/DEPLOYMENT.md` (architecture, env reference, S3/Postgres/Redis/SMTP setup, backups/restore drills, structured logging, Sentry, uptime checks, rate-limit/abuse table and playbook, Docker Compose, Render/Vercel deployment, release/rollback/incident runbook) and `docs/LAUNCH_CHECKLIST.md` (code/CI, secrets, DB/backups, media, email, throttling/abuse, observability, frontend/PWA/SEO/a11y, security/privacy, launch/rollback checklist with verification commands); backend and frontend READMEs updated.
- [x] Verification: 19 new backend tests (`ProductionHardeningPhase8Tests`: liveness/readiness, request-id middleware + logging, JSON formatter, report/upload throttling and GET bypass, email failure logging, hardening checks, opt-in media serving, production settings subprocess covering S3/Redis/Sentry/Postgres/JSON logs) → 524 backend tests pass; `manage.py check` clean; `makemigrations --check --dry-run` reports no changes; production `check --deploy --fail-level WARNING` passes with hardened env. 6 new frontend errorReporting tests → 283 frontend tests pass; lint (71 files) and Vite production build pass. `docker compose config -q` passes; `bash -n` script syntax checks passed via Git Bash. Full container smoke run was not executed because the Docker daemon is unavailable in this environment (CI validates config only).

---

## Phase 9 — Deterministic Triage, Clustering & Impact Scoring - Complete

Goal: help admins and authorities focus on the most urgent and widespread issues using explainable, offline-capable logic before any AI is involved.

- [x] Triage data model: `ReportCluster` (nearby same-category issue group with centroid, member/supporter/open counts and first/last reported timestamps), `ReportTriage` (per-report score, band, suggested priority, factor breakdown, version, computed timestamp) and `ReportTriageDecision` (audit trail for accepted/overridden priority suggestions).
- [x] Deterministic scoring engine in `core/triage.py`: impact score 0–100 from text severity keywords, supporter count, nearby cluster size, recency, SLA pressure and category urgency; band (`Low`/`Medium`/`High`/`Critical`) and suggested priority (`Low`/`Normal`/`High`/`Critical`) with an itemised `factors` list for "Why this priority?".
- [x] Issue clustering: same category, within ~500 m (haversine), inside a 45-day window; cluster membership stored on triage rows and cluster statistics recomputed from non-hidden members. Reports without coordinates are still scored but not clustered.
- [x] Freshness hooks: refresh triage when reports are created, edited, supported, reassigned or change status, plus a `refresh_triage` management command for backfill and scheduled use; triage failures never block the primary request.
- [x] Scoped endpoints: `GET /admin/triage/` and `GET /authority/triage/` (summary counts, top reports, clusters), `GET /admin/reports/<id>/triage/` + authority equivalent (score breakdown and cluster members), `POST .../triage/refresh/`, and `POST .../triage/apply/` to accept the suggested priority or override it with an audit record. Reporter identity is never exposed; authority scope is limited to its assigned organization and excludes hidden reports.
- [x] Frontend `TriagePanel` on Admin and Authority dashboards (band counts, top reports with score and "Why?" factors, nearby clusters, one-click apply suggested priority) and triage summary on the authority report detail page. Utility functions in `src/utils/triage.js` with unit tests.
- [x] Verification: 32 new backend tests for scoring determinism/thresholds, clustering radius/window/category/visibility behaviour, scope permissions, apply/override audit, freshness hooks, anonymised AI payloads, heuristic and mocked HTTP providers with fallback, shadow/assist permissions, accept/reject effects, throttling, and public PII safety; 14 new frontend tests (triage/AI/category helpers + service methods); suite: 556 backend / 297 frontend passing, manage.py check, makemigrations --check --dry-run, lint and production build pass.

---

## Phase 10 — AI Triage Copilot (Suggestions, Not Decisions) - Complete

Goal: add optional AI assistance for category, priority, summary and duplicate hints while keeping humans accountable and the platform fully functional without an AI provider.

- [x] `ReportAISuggestion` model (kind, suggested value/label, confidence, rationale, structured data, provider/model, `shadow`/`assist` mode, review status, reviewer/note/timestamps) with pending suggestions superseded on regeneration.
- [x] Provider abstraction in `core/ai.py`: `disabled`, deterministic `heuristic` provider (keyword category/severity/summary, works offline), and OpenAI-compatible HTTP provider (`AI_API_BASE_URL`, `AI_API_KEY`, `AI_MODEL`, timeout) using strict JSON output parsing and validation. Any provider error falls back to the heuristic with logging.
- [x] Privacy & prompt-safety: anonymised context builder sends only title, capped description, category, state/LGA, rounded coordinates, age, support/cluster counts and status; no reporter identity, email, exact coordinates or reference; report text is treated as untrusted data.
- [x] Settings & feature flags: `AI_ENABLED`, `AI_PROVIDER`, `AI_API_BASE_URL`, `AI_API_KEY`, `AI_MODEL`, `AI_TIMEOUT_SECONDS`, `AI_SHADOW_MODE`, `AI_MAX_OUTPUT_TOKENS`; default `AI_ENABLED=False`. Shadow mode records suggestions without allowing acceptance; assist mode enables human accept/reject.
- [x] Endpoints: `GET /admin/ai/status/` and authority equivalent; `POST`/`GET /admin/reports/<id>/ai-suggestions/` and authority equivalents; `POST .../ai-suggestions/<suggestion_id>/decision/` with accept/reject and note. Accepting a category suggestion updates the report category; accepting a priority suggestion updates priority and records a triage decision. Throttled per user; authority scope limited to assigned organization; all decisions audited.
- [x] Management command `generate_ai_suggestions` (`--limit`, `--report`, `--force`, `--dry-run`) for backfill/cron in shadow or assist mode.
- [x] Frontend `AiSuggestionsPanel` on the authority report detail page and admin moderation view: availability badge, "Generate suggestions" action, suggestion cards with confidence/rationale/structured preview, accept/reject controls (hidden/disabled in shadow mode), loading/error/empty states. Service methods in `civicService.js`, helpers in `src/utils/triage.js` with tests.
- [x] Docs & verification: env examples, backend/frontend READMEs, deployment/launch docs (AI privacy, provider setup, shadow rollout) updated; backend tests for anonymised payload, heuristic suggestions, HTTP provider parsing/fallback via mocked transport, permissions/scope, shadow mode, accept/reject effects and throttling; frontend tests for AI/triage helpers and panel plumbing; full suites, lint and build pass.
