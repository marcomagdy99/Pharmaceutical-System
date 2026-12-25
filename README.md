# PharmaCare — Medical Rep CRM

PharmaCare is a pharmaceutical field-management CRM for medical
representatives, district/line/business-unit managers, HR, and admins.
It covers visit planning and reporting, doctor/pharmacy coverage,
leaves, expenses and marketing/commercial services with configurable
approval workflows, sales data, quizzes, chat, and reporting.

## Architecture

- **Frontend** — Vanilla HTML/CSS/JS progressive web app (PWA) in the
  repository root (`*.html`, `js/`, `css/`). No build step.
- **Backend** — Node.js + Express in `backend/`, deployed as a Vercel
  serverless function. See `backend/README.md` for endpoints and setup.
- **Database** — PostgreSQL (Aiven). Application state lives in
  normalized tables plus a scoped `master_data` document guarded by
  optimistic concurrency and role-based merge rules.
- **Storage** — Supabase Storage (private bucket) for receipts and
  attachments, served through short-lived signed URLs.
- **Sync** — The client keeps a local cache and syncs with the backend;
  conflicts surface to the user instead of being silently overwritten.

## Approval workflows

Approval sequences are **admin-configurable** in Settings
(`companySettings.approvalWorkflows`) per module — leaves, expenses,
marketing/commercial services, and relocation (GPS / account-location /
reschedule). The server derives the initial status and enforces each
step from those settings; chains are never hardcoded.

## Running locally

Frontend: serve the repository root with any static file server.

Backend:

```bash
cd backend
cp .env.example .env   # fill in DATABASE_URL, JWT_SECRET, Supabase keys
npm install
npm run dev
```

Health check: `GET http://localhost:4000/api/health`

## Tests

```bash
cd backend
npm test
```

The suite runs in CI (GitHub Actions) on every push and pull request,
including a PostgreSQL-backed atomicity test against a throwaway
database service.

## Deployment

- Frontend and backend deploy to Vercel from `main`.
- A Firebase Hosting copy of the frontend also exists; its CSP is kept
  aligned with the Vercel policy.
- Uptime checks run every 15 minutes via GitHub Actions.

## Security notes

- Passwords are bcrypt-hashed; JWT sessions carry a token version so
  password changes and deactivation invalidate existing sessions.
- All SQL is parameterized; uploads are verified by magic bytes.
- User-controlled values rendered into HTML go through the central
  `window.escapeHtml` (see `GEMINI.md`).
- Seed/demo accounts must be disabled or password-rotated before any
  real data is loaded.
