# CivicTrace Frontend

**Tagline:** *Your community. Your voice. Visible change.*

CivicTrace is a Nigeria-focused civic technology web application enabling residents to report community and infrastructure problems, browse and support public reports, track progress through transparent status timelines, and view authority responses and resolution evidence.

The codebase is written exclusively in **JavaScript and React JSX** (`.js` / `.jsx`) with Tailwind CSS v4 and a centralized API service layer connected to the **Django REST Framework** backend in `../backend`.

---

## 1. Frontend Architecture

- **React 19** with JSX (automatic runtime)
- **Vite** — development server and production build tool
- **React Router DOM 7** — client-side routing with role-based route guards
- **Tailwind CSS v4** — utility-first styling with light/dark theme support
- **Lucide React** — iconography
- **Framer Motion** — animation for transitions and loading states

### Folder Structure

```text
.
├── Dockerfile                  # Multi-stage build: Node 22 Vite build -> nginx runtime
├── nginx.conf                  # SPA serve, gzip, security headers, /api + /media proxy
├── index.html                  # Document entry, Inter & JetBrains Mono fonts, meta/OG/Twitter tags, manifest/icons
├── metadata.json               # Application manifest
├── public/                     # PWA assets: manifest.webmanifest, sw.js, offline.html, icons/, robots.txt, sitemap.xml
├── vite.config.js              # Vite config (React + Tailwind v4 + /api/v1 dev proxy)
├── scripts/
│   └── check-syntax.js         # Pure JS/JSX syntax & zero-TypeScript check
├── .env.example                # Environment variable template
├── package.json                # Dependencies and scripts
├── vercel.json                 # SPA rewrites for Vercel deployment
└── src/
    ├── App.jsx                 # Client router & role-guarded route tree
    ├── main.jsx                # React root mount
    ├── index.css               # Tailwind v4 setup & dark mode custom variant
    ├── components/
    │   ├── AnalyticsPanel.jsx   # Admin/authority analytics: trends, SLA, hotspots, CSV export
    │   ├── ChangePasswordSection.jsx # Authenticated password change form
    │   ├── ConfirmDialog.jsx
    │   ├── OfflineBanner.jsx    # Connectivity status strip for cached offline shell
    │   ├── ShareButtons.jsx     # Native/WhatsApp/X/copy-link report sharing
    │   ├── DashboardLayout.jsx # Responsive sidebar workspace shell
    │   ├── InteractiveMapPanel.jsx # Real Leaflet clustered map, selected-report summary, accessible report list
    │   ├── LocationPickerMap.jsx # Shared Leaflet location picker for Submit/Edit (pin, drag, geolocation, clear)
    │   ├── ReportMapCanvas.jsx # Leaflet map canvas: clustered divIcon markers, focus/selection, tile fallback
    │   ├── ProtectedRoute.jsx  # Role-based route guards (backend remains authoritative)
    │   ├── PublicLayout.jsx    # Public topbar + footer shell
    │   ├── ReportCard.jsx
    │   ├── SafeImage.jsx
    │   ├── StateFeedback.jsx   # EmptyState, ErrorBanner, LoadingSkeleton
    │   └── StatusBadge.jsx     # Light/dark WCAG AA status indicators
    ├── context/
    │   ├── AppStateContext.jsx # Backend-derived auth session + unread notifications
    │   └── ThemeContext.jsx    # Dual light/dark theme persistence
    ├── hooks/
    │   └── useDocumentSeo.js   # Applies/restores per-page title, description, OG/Twitter, canonical
    ├── data/
    │   └── brandAssets.js      # Shared logo, avatar and illustrative map images
    ├── pages/
    │   ├── public/             # Home, Explore, Details, Submit, About, Login, Register, Forgot/Reset Password
    │   ├── resident/           # Dashboard, My Reports, Notifications, Profile, Edit, Organization Onboarding
    │   ├── authority/          # Overview, Queue, Report Management, Activity, Org Profile
    │   ├── admin/              # Overview, Users, Organizations & Claims, Report Moderation, Categories
    │   └── NotFoundPage.jsx
    ├── services/
    │   └── civicService.js     # Centralized DRF API client (auth, reports, admin, authority)
    └── utils/
        ├── analytics.js        # Analytics normalization, duration/percent formatting, trend bars
        ├── civicConstants.js   # 6 categories, 7 statuses, Nigerian states/LGAs, roles
        ├── errorReporting.js   # Optional Sentry Loader Script init (privacy defaults, no-op without DSN)
        ├── imageTools.js       # Client-side image validation, crop geometry, resize/compress
        ├── mapLogic.js         # Coordinate normalization/validation, clustering, bbox, location facets
        ├── reportApiMapping.js # API <-> UI model mapping
        ├── reportLogic.js      # Pure filtering, sorting, form validation, metrics
        ├── seo.js              # SEO metadata builders and DOM application/restore helpers
        ├── share.js            # Report share URL builders (WhatsApp/X) and clipboard fallback
        ├── sla.js              # SLA calculation + formatting helpers
        └── *.test.js           # Node built-in unit tests (utils + services)
```

---

## 2. Install Dependencies

```bash
npm install
```

Required: Node.js v20.x or v22.x LTS, npm v10.x or newer.

---

## 3. Run Locally

Start the Vite development server:

```bash
npm run dev
```

Open `http://localhost:3000` in your browser.

### Available Scripts

| Script | Description |
|--------|-------------|
| `npm run dev` | Starts the Vite development server on port 3000 |
| `npm run build` | Generates the optimized production bundle in `dist/` |
| `npm start` | Serves the compiled `dist/` bundle via `vite preview` on port 3000 |
| `npm run preview` | Preview the production build locally |
| `npm run lint` | Runs `scripts/check-syntax.js` (esbuild parse validation, zero TypeScript) |
| `npm test` | Runs unit tests (`src/utils/*.test.js` and `src/services/*.test.js`) |
| `npm run clean` | Removes the `dist/` directory (cross-platform) |

---

## 4. Required Environment Variables

Copy `.env.example` to `.env` and configure if needed:

```bash
cp .env.example .env
```

| Variable | Description | Default |
|----------|-------------|---------|
| `VITE_API_BASE_URL` | Base URL for the Django REST Framework API | `/api/v1` |
| `VITE_API_PROXY_TARGET` | Dev-server proxy target for `/api/v1` | `http://127.0.0.1:8000` |
| `APP_URL` | Public URL where this frontend is hosted | `http://localhost:3000` |
| `VITE_SENTRY_DSN` | Optional https Sentry SaaS DSN for production browser error tracking (loader script; nothing loaded when unset/invalid) | unset |
| `VITE_SENTRY_TRACES_SAMPLE_RATE` | Frontend traces sample rate (`0.0`–`1.0`) | `0` |
| `VITE_APP_VERSION` | Release label attached to frontend Sentry events | unset |

---

## 5. Backend Integration

All pages fetch live data from the Django REST Framework backend through `src/services/civicService.js`:

- **`API_BASE_URL`** — configurable via `VITE_API_BASE_URL`
- **`authApi`** — CSRF token, login, register (with name/state/LGA), refresh, logout, me, profile update, password reset request/confirm, change password
- **`reportsApi`** — list (filters/bbox/pagination), map markers (`reports/map/`), live State/LGA locations (`reports/locations/`), get, create, mine, update, photo upload, comments, support toggle, flag
- **`adminReportsApi`** - admin report listing, assignment, status updates, flag listing/decisions, report visibility, moderation history
- **`adminUsersApi`** — list, detail, status, role, organization assignment, profile update, audit history
- **`organizationsApi`** — admin organization list, detail, update, approval (with optional reviewer note)
- **`onboardingApi`** — public approved organizations, submit new-organization/claim requests, own onboarding history, admin claim listing and approve/reject decisions
- **`adminStatsApi`** — dashboard counts for users, reports, organizations, flags
- **`authorityReportsApi`** — org-scoped report list, activity, status updates, agency organization details, resolution evidence upload
- **`notificationsApi`** — list, unread count, mark one read, mark all read
- **`categoriesApi`** - list categories (admin includes inactive), create and edit/activate/deactivate (admin)
- **`analyticsApi`** - admin overview + CSV export (`admin/analytics/`, `admin/analytics/export/`) and organization-scoped authority overview + CSV export (`authority/analytics/`, `authority/analytics/export/`); downloads use authenticated fetch, parse `Content-Disposition`, and trigger a blob download.
- **`triageApi`** - admin/authority triage overview, per-report triage detail, refresh, and apply/override priority suggestion (`admin/triage/`, `authority/triage/`, `.../reports/<id>/triage/`, `.../triage/refresh/`, `.../triage/apply/`).
- **`aiApi`** - AI status (`admin/ai/status/`, `authority/ai/status/`), per-report suggestion listing/generation (`.../reports/<id>/ai-suggestions/`), and human accept/reject decisions (`.../ai-suggestions/<suggestion_id>/decision/`).

Phase 7 product polish behavior:

- **Analytics**: `AnalyticsPanel` is embedded on the admin and authority overviews (server enforces scope), with loading skeletons, retryable errors, empty states, accessible trend data table, hotspot bars, category workload, and CSV export with success/error feedback.
- **Sharing & supports**: public report details offer native share, WhatsApp, X, and copy-link (clipboard API + `execCommand` fallback) plus optimistic support toggles that reconcile with the server and roll back with an inline error on failure.
- **PWA/offline**: production builds register `public/sw.js`; the manifest, icons, `offline.html`, and offline banner cover low-bandwidth/offline launches. The service worker caches only the app shell and static assets (never `/api/` or cross-origin requests), and map tiles still need network access.
- **Image processing**: Submit Report photos (up to 4, with original/4:3/square framing) and authority resolution evidence are validated (JPEG/PNG/WebP, max 5 MB) and resized/compressed on-device before upload.
- **SEO & accessibility**: dynamic per-page/report title, description, Open Graph/Twitter tags, and canonical URLs (`useDocumentSeo`); `robots.txt` and `sitemap.xml`; skip-to-content links, `#main-content` landmarks, dialog semantics/Escape close for the mobile sidebar, labelled controls, and reduced-motion/contrast-friendly styles.

Foundation hardening (Phase 8):

- **Error tracking**: production builds call `initErrorTracking` before React mounts. When `VITE_SENTRY_DSN` is a valid `https` Sentry SaaS DSN, the Sentry Loader Script is loaded with `sendDefaultPii: false` and a clamped trace sample rate; invalid/unset DSNs (and self-hosted Sentry) load nothing, so the app has no runtime dependency on Sentry.
- **Docker-ready build**: `Dockerfile` builds the Vite bundle and serves it with nginx (`nginx.conf`) including SPA fallback, compressed assets, security headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`), `/healthz`, no-cache for `/sw.js`/manifest/HTML, and reverse-proxy routes for `/api/` and `/media/` to the backend service. The root `docker-compose.yml` wires PostgreSQL + Redis + backend + frontend (see [`../docs/DEPLOYMENT.md`](../docs/DEPLOYMENT.md)).
- **Tests**: utility/service suite covers 297 frontend unit tests (including Sentry loader URL/init behavior, triage/AI/category helpers, and service methods); CI adds production deployment checks and Compose config validation.

Triage & AI copilot (Phases 9-10):

- **Explainable triage**: `TriagePanel` on the admin and authority overviews shows impact band counts, top-scored reports with a "Why this priority?" factor breakdown, nearby same-category clusters, and one-click application of the suggested priority (audited server-side). `ReportTriageSummary` on the authority report detail page shows the score, current vs suggested priority, factors, cluster context, refresh, and apply actions.
- **AI suggestions**: `AiSuggestionsPanel` appears on the authority report detail page and as an expandable panel per report in admin moderation. It shows provider/mode status, a "Generate suggestions" action, suggestion cards (confidence, rationale, structured preview), and accept/reject controls with optional notes. Controls are hidden in shadow mode; disabled AI shows explanatory copy while deterministic triage stays available.
- **Category management**: admins can add categories from `/admin/categories` (plus a shortcut from the admin overview) with client-side validation, slug generation, SLA/lead-agency fields, success feedback, and edit/activate/deactivate controls. Slugs are derived from category names and remain immutable after creation.
- **Helpers**: pure utilities in `src/utils/triage.js` and `src/utils/categories.js` (normalization, formatting, AI labels/errors, validation/slug helpers) are covered by Node tests alongside `triageApi`/`aiApi` service tests.

Map & location behavior:

- Explore uses Leaflet with OpenStreetMap tiles, clustered markers from `GET /reports/map/`, live State/LGA filters from `GET /reports/locations/` (static supported states as fallback), and map↔list selection sync including a card "Map" action for reports with coordinates.
- Reports without coordinates remain listed and selectable but are clearly marked as not plotted.
- Submit and Edit use the shared `LocationPickerMap` (click or drag pin, browser geolocation when available, clear pin) plus optional manual latitude/longitude fields; coordinates are sent as numbers when pinned or `null` when cleared.

Account lifecycle routes: `/login`, `/register` (name, state, LGA validated against `civicConstants`), `/forgot-password`, `/reset-password?token=...`; authenticated residents/authority staff reach organization onboarding at `/onboarding/organization` (sidebar "Organization access"), where they can request a new organization or claim an approved one and track review status. Password changes are available from the resident and authority profile pages.

Authentication model:

- Access token is kept in memory only (never `localStorage`/`sessionStorage`)
- Refresh token lives in a backend-managed HttpOnly cookie
- CSRF token is fetched from `GET /api/v1/auth/csrf-token/` and sent as `X-CSRFToken`
- On 401, the client attempts one automatic refresh + retry, deduplicating concurrent refreshes
- Session restoration on startup uses `POST /api/v1/auth/refresh/` then `GET /api/v1/auth/me/`

Role guards (resident / authority / admin) in `ProtectedRoute` are UX-only; Django enforces authorization on every endpoint.

---

## 6. Known Gaps

See the root [`PHASES.md`](../PHASES.md) for the completion roadmap. Current known gaps include:

- Uploaded photos and resolution evidence use backend-local media storage in local development; production deployments should configure the backend's S3-compatible storage (or `SERVE_MEDIA_FILES=True` with a persistent volume for single-node/Compose)
- Frontend Sentry integration uses the SaaS Loader Script only (self-hosted Sentry requires bundling `@sentry/browser` instead)
- Map tiles require network access to OpenStreetMap; the app shell/static assets work offline but offline map tiles are not cached
- Service worker registration is production-only; API responses remain network-only by design
- `robots.txt`/`sitemap.xml` use the placeholder public origin `https://civictrace.ng` and must be updated for the real deployment domain

---

## 7. Build for Production

```bash
npm run build
npm start
```

The production build outputs static assets to `dist/`. Deploy `dist/` to Vercel (SPA rewrites are configured in `vercel.json`), or build the container image (`docker build -t civictrace-web .`) and run it behind TLS. For a complete local parity stack (PostgreSQL + Redis + backend + nginx frontend), use the root `docker-compose.yml`; operational steps, backups, rate limits, monitoring and rollback are documented in [`../docs/DEPLOYMENT.md`](../docs/DEPLOYMENT.md) and [`../docs/LAUNCH_CHECKLIST.md`](../docs/LAUNCH_CHECKLIST.md).

---

## 8. Running Frontend and Backend Together

The Django backend lives in the sibling `backend/` directory. Start both servers in separate terminals.

**Terminal 1 — Backend (Django):**

```powershell
cd ../backend
python -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
python manage.py migrate
python manage.py runserver
```

**Terminal 2 — Frontend (Vite):**

```bash
cd civic-trace-main
npm install
npm run dev
```

The frontend runs on `http://localhost:3000` and proxies `/api/v1` to `http://127.0.0.1:8000` (override with `VITE_API_PROXY_TARGET`).

Verify the backend health endpoint through the Vite proxy:

```bash
curl http://localhost:3000/api/v1/health/
# Expected: {"status":"ok","service":"civictrace-backend"}
```
