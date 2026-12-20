# PharmaCare Backend (Node.js + Express + PostgreSQL + Supabase Storage)

Standalone backend service for PharmaCare CRM, built on:
- **Node.js + Express** (runs locally or as a serverless function on **Vercel**).
- **PostgreSQL** (Aiven / Supabase PostgreSQL).
- **Supabase Storage** (private bucket `pharmacare-uploads` for expense receipts and attachments up to 5 MB).

## Quick Start

### 1. Database & Storage Setup
1. Provision a PostgreSQL database and apply `supabase/schema.sql`.
2. In Supabase **Storage**, create a **Private** bucket named `pharmacare-uploads` (the backend issues short-lived signed URLs).
3. Copy `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `JWT_SECRET` into `backend/.env`.

### 2. Run Locally
```bash
cd backend
cp .env.example .env
# Fill in environment variables in .env
npm install
npm run dev
```
Verify health via `GET http://localhost:4000/api/health`.

### 3. Optional Firestore Migration
```bash
FIREBASE_API_KEY=... FIREBASE_ADMIN_EMAIL=admin@pharmacare.com FIREBASE_ADMIN_PASSWORD=... npm run migrate:firestore
```

### 4. Deploy to Vercel
- Set **Root Directory** = `backend` (or run `vercel --prod` from `backend/`).
- Configure `.env` keys in **Vercel Environment Variables**.

## Active API Endpoints

- `GET  /api/health` — Server and PostgreSQL health check.
- `POST /api/auth/login` — Email/password login with bcrypt and rate limiting.
- `GET  /api/auth/me` — Authoritative session user profile and role from JWT.
- `GET  /api/auth/branding` — Public login-screen branding (`logoUrl`, `tagline`, `desc`, `gradient`) with strict URL and hex `linear-gradient(...)` sanitization.
- `PUT  /api/auth/password` — Authenticated password change (blocked with `403` during `impersonatedBy` sessions).
- `POST /api/auth/impersonate` — Admin-only 2-hour impersonation token with `ADMIN_IMPERSONATE` audit logging.
- `POST /api/auth/confirm-reset` — Completes one-time token password reset.
- `GET/POST /api/users` — User directory and provisioning (`admin`/`hr`; omits shared default passwords and flags `{ inviteRequired: true }` when no password is supplied).
- `POST /api/users/:id/invite` — Stores a 30-minute one-time token first and emails an account invite via Resend (`admin`/`hr`; rolls back token on send failure).
- `PUT  /api/users/:id/password` — Admin/HR password update with `must_change_password = TRUE` (HR blocked from modifying Admin accounts).
- `PATCH /api/users/:id/status` — Immediate `Active` / `Inactive` toggle enforced on subsequent `requireAuth` checks.
- `POST /api/users/:id/reset-password` — Admin-only one-time reset token email (token persisted before email dispatch and deleted on send failure).
- `GET/PUT /api/state/master` — Role-scoped state snapshot with required `baseUpdatedAt` optimistic concurrency (`409` on conflict, `428` when omitted by non-admins), complete-key validation (`400`), per-tier `salesBudgets` merge guards, money-field lock after first decision, and tier-to-step workflow validation.
- `GET/PUT /api/state/distributor-sales` — Indexed `distributor_sales_records` ledger with synthetic summary row rejection (`sum_*`), staging-table atomic replacement (`distributor_sales_staging`), and hierarchy-scoped `append` (`ON CONFLICT DO NOTHING`).
- `POST/DELETE /api/state/visits` and `GET/POST /api/visits` — Field visit persistence (including joint visits via `double_with_user_id` and `200 { duplicate: true }` on conflict).
- `GET/POST /api/state/chat` and `POST /api/state/chat/read` — Server-enforced channel membership for `direct_*`, `group_announcements`, `group_line_*`, and `group_district_*`.
- `POST /api/uploads/receipts` and `GET /api/uploads/receipts/sign` — Magic-byte validated receipt upload and on-demand 10-minute URL re-signing from `receiptPath`.
- `GET /api/reports/sales-summary`, `POST /api/reports/pharmacy-sales`, `GET /api/reports/achievements`, `GET /api/reports/costing` — Role-scoped reporting endpoints (HR blocked from commercial sales summaries).

> See `src/routes/README.md` for details on the live state write path versus unwired normalized routes (`expenses.js`, `services.js`, `leaves.js`).

## Security & Resource Protections (`v2.0.2`)

- **Global Error Handler (`api/index.js`):** Returns generic JSON errors for CORS, malformed JSON, and unexpected exceptions without leaking stack traces or file paths.
- **Row-Level Security (`supabase/schema.sql`):** `ENABLE ROW LEVEL SECURITY` enabled across all tables to block direct PostgREST/`anon` access.
- **Aiven Free PostgreSQL Memory Guard (1 GB RAM):**
  - `src/config/db.js`: Caps pool to `max: 1` per serverless instance (`idleTimeoutMillis: 10s`, `statement_timeout: 15s`, `allowExitOnIdle: true`). Note: log in periodically to `console.aiven.io` to keep free-tier services active.
  - `src/utils/salesStore.js`: Pushes role/month/`LIMIT`/`OFFSET` filters into SQL (`getFilteredSalesRows`), batches writes in 500-row sub-chunks, and swaps full replacements atomically from `distributor_sales_staging` inside a single transaction.
- **Server-Side Authorization & Concurrency (`src/routes/state.js`):** Locks `salesBudgets` per role/line/tier, locks claim money fields after first workflow decision, scopes `GET /api/state/master` PII and workflow records to the caller's hierarchy while merging out-of-scope records on write, and requires `baseUpdatedAt` preconditions.
