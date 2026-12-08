# CivicTrace Frontend

**Tagline:** *Your community. Your voice. Visible change.*

CivicTrace is a Nigeria-focused civic technology web application enabling residents to report community and infrastructure problems, browse and support public reports, track progress through transparent status timelines, and view authority responses and resolution evidence.

The codebase is written exclusively in **JavaScript and React JSX** (`.js` / `.jsx`) with Tailwind CSS v4 and a centralized API service layer structured for integration with a **Django REST Framework** backend.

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
├── index.html                  # Document entry, Inter & JetBrains Mono fonts, metadata
├── metadata.json               # Application manifest
├── vite.config.js              # Vite configuration (React + Tailwind v4)
├── scripts/
│   └── check-syntax.js         # Pure JS/JSX syntax & zero-TypeScript check
├── .env.example                # Environment variable template
├── package.json                # Dependencies and scripts
├── bun.lock                    # Lockfile
└── src/
    ├── App.jsx                 # Client router & role-guarded route tree
    ├── main.jsx                # React root mount
    ├── index.css               # Tailwind v4 setup & dark mode custom variant
    ├── components/
    │   ├── ConfirmDialog.jsx
    │   ├── DashboardLayout.jsx # Responsive sidebar workspace shell
    │   ├── InteractiveMapPanel.jsx # Map visualization (static image + pin clusters)
    │   ├── ProtectedRoute.jsx  # Role-based route guards (frontend UX only)
    │   ├── PublicLayout.jsx    # Public topbar + footer shell
    │   ├── ReportCard.jsx
    │   ├── SafeImage.jsx
    │   ├── StateFeedback.jsx   # EmptyState, ErrorBanner, LoadingSkeleton
    │   └── StatusBadge.jsx     # Light/dark WCAG AA status indicators
    ├── context/
    │   ├── AppStateContext.jsx # Prototype in-memory state (mock data only)
    │   └── ThemeContext.jsx    # Dual light/dark theme persistence
    ├── data/
    │   └── mockData.js         # Sample reports, users, agencies (demo data only)
    ├── pages/
    │   ├── public/             # Home, Explore, Details, Submit, About, Login, Register
    │   ├── resident/           # Dashboard, My Reports, Notifications, Profile
    │   ├── authority/          # Overview, Queue, Report Management, Activity, Org Profile
    │   ├── admin/              # Overview, Users, Organizations, Report Moderation, Categories
    │   └── NotFoundPage.jsx
    ├── services/
    │   └── civicService.js     # Centralized DRF API client (stubs until backend exists)
    └── utils/
        ├── civicConstants.js   # 6 categories, 7 statuses, Nigerian states/LGAs, roles
        ├── reportLogic.js      # Pure filtering, sorting, form validation, metrics
        └── reportLogic.test.js # Node built-in unit test suite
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
| `npm start` | Serves the compiled `dist/` bundle via `vite preview` |
| `npm run preview` | Preview the production build locally |
| `npm run lint` | Runs `scripts/check-syntax.js` (esbuild parse validation across all `.js`/`.jsx` files and confirms zero `.ts`/`.tsx` files exist) |
| `npm test` | Runs unit tests (`node --test src/utils/*.test.js`) |
| `npm run clean` | Removes the `dist/` directory |

---

## 4. Required Environment Variables

Copy `.env.example` to `.env` and configure:

```bash
cp .env.example .env
```

| Variable | Description | Default |
|----------|-------------|---------|
| `VITE_API_BASE_URL` | Base URL for the Django REST Framework backend | `/api/v1` |
| `APP_URL` | Public URL where this frontend is hosted | `http://localhost:3000` |

---

## 5. Connecting to Django REST Framework

The frontend is ready for Django backend integration via `src/services/civicService.js`. The service layer exports:

- **`API_BASE_URL`** — configurable via `VITE_API_BASE_URL` environment variable
- **`buildDjangoEndpoint(path)`** — builds a full API URL from a path
- **`authApi`** — login, register, logout, me
- **`reportsApi`** — list, get, create, uploadPhotos, updateStatus, addComment, toggleSupport, flag
- **`usersApi`** — list, get, updateStatus, updateRole
- **`organizationsApi`** — list, get, updateApproval
- **`categoriesApi`** — list, create, toggleActive

Each method uses `fetch()` with JSON request/response handling. File uploads use `FormData` (the browser sets the multipart `Content-Type` boundary automatically). Authentication headers accept a bearer token that can later use Django-issued credentials.

Until Django is implemented, all service methods are clearly identified stubs — they do not make live backend calls and do not pretend that API calls succeed.

---

## 6. Mock Data & Prototype Boundaries

All initial demonstration records live in `src/data/mockData.js`:

- `INITIAL_REPORTS` — Sample reports covering all 6 issue categories and all 7 lifecycle statuses.
- `INITIAL_USERS` — Sample accounts for Resident, Authority Staff, and Platform Administrator roles.
- `INITIAL_ORGANIZATIONS` — Sample agencies with fictitious contact details.
- `INITIAL_NOTIFICATIONS` and `INITIAL_ACTIVITY_LOG`.

**Important:** All sample data is illustrative only. Sample organizations are not verified government partners. Sample metrics are not actual nationwide impact figures. Contact details are fictitious placeholder values.

Mutations during preview (submitting reports, toggling support, posting comments, updating status) update live in-memory React state via `src/context/AppStateContext.jsx`. These are prototype-only operations. Django will enforce real permissions and data persistence on the backend.

Route guards distinguish guests, residents, authority staff, and administrators. These are frontend UX guards only — Django enforces real authorization.

---

## 7. Build for Production

```bash
npm run build
npm start
```

The production build outputs static assets to `dist/`. `npm start` serves them via Vite's preview server.

---

## 8. Linting

```bash
npm run lint
```

Validates that all files are parseable JavaScript/JSX and that no TypeScript (`.ts`/`.tsx`) files exist.

---

## 9. Running Frontend and Backend Together

The Django backend lives in the sibling `backend/` directory. Start both servers in separate terminals:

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
cd ai-studio/civic-trace-main
npm install
npm run dev
```

The frontend runs on `http://localhost:3000` and proxies `/api/v1` requests to the Django backend at `http://127.0.0.1:8000` via the Vite development proxy (configured in `vite.config.js`). Django CORS settings control which browser origins may make cross-origin requests; they do not proxy traffic. Both servers must run during local development.

Verify the backend health endpoint through the Vite proxy:

```bash
curl http://localhost:3000/api/v1/health/
# Expected: {"status":"ok","service":"civictrace-backend"}
```

---
