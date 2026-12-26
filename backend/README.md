# PharmaCare Backend (Node.js + Express + PostgreSQL + Supabase Storage)

Standalone backend service for PharmaCare CRM, built on:
- **Node.js + Express** (runs locally or as a serverless function on **Vercel**).
- **PostgreSQL** (Aiven / Supabase PostgreSQL).
- **Supabase Storage** (private bucket `pharmacare-uploads` for expense receipts and attachments up to 5 MB).

## Quick Start

### 1. Database & Storage Setup
1. Provision a PostgreSQL database and apply `supabase/schema.sql`.
2. For existing databases, run `supabase/migrations/2026-12-21-token-version.sql` before deploying backend functions (`ensureUserAuthColumns()` in `src/utils/schemaEnsure.js` also runs the idempotent `ALTER` once per process).
3. In Supabase **Storage**, create a **Private** bucket named `pharmacare-uploads` (the backend issues short-lived signed URLs).
4. Copy `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `JWT_SECRET` into `backend/.env`.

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
- `POST /api/auth/login` — Email/password login with bcrypt and rate limiting (sets `HttpOnly` session cookie on Vercel).
- `POST /api/auth/logout` — Clears the `HttpOnly` session cookie.
- `GET  /api/auth/me` — Authoritative session user profile and role from cookie/JWT.
- `GET  /api/auth/branding` — Public login-screen branding (`logoUrl`, `tagline`, `desc`, `gradient`) with strict URL and hex `linear-gradient(...)` sanitization.
- `PUT  /api/auth/password` — Authenticated password change (blocked with `403` during `impersonatedBy` sessions).
- `POST /api/auth/impersonate` — Admin-only 2-hour impersonation token with `ADMIN_IMPERSONATE` audit logging.
- `POST /api/auth/confirm-reset` — Completes one-time token password reset.
- `GET/POST /api/users` — User directory and provisioning (`admin`/`hr`; omits shared default passwords and flags `{ inviteRequired: true }` when no password is supplied).
- `PATCH /api/users/me` — Authenticated self-service profile update (`name`, `phone`, `lang`, `photoURL` only; dual-writes to `master_data.users`).
- `PATCH /api/users/:id` — Role-scoped user update guarded by `canAdministerUser` (admin: all fields; HR: full on `medical_rep`/`district_manager` excluding `role`, `name`/`phone` only on other roles; dual-writes to `master_data.users`).
- `POST /api/users/:id/invite` — Stores a 30-minute one-time token first and emails an account invite via Resend (`admin`/`hr`; rolls back token on send failure).
- `PUT  /api/users/:id/password` — Admin/HR password update with `must_change_password = TRUE` (HR blocked from modifying Admin accounts).
- `PATCH /api/users/:id/status` — Immediate `Active` / `Inactive` toggle enforced on subsequent `requireAuth` checks.
- `POST /api/users/:id/reset-password` — Admin-only one-time reset token email (token persisted before email dispatch and deleted on send failure).
- `GET/PUT /api/state/master` — Role-scoped state snapshot with required `baseUpdatedAt` optimistic concurrency (`409` on conflict, `428` when omitted by non-admins), complete-key validation (`400`), per-tier `salesBudgets` merge guards (overlay for admins too), money-field lock after first decision, share self-approval block, tier-to-step workflow validation, and transactional identity sync to `users` (`src/utils/userAuthSync.js`).
- `GET/PUT /api/state/distributor-sales` — Indexed `distributor_sales_records` ledger with synthetic summary row rejection (`sum_*`), empty-replace protection (`409 EMPTY_REPLACE_BLOCKED` unless `allowEmpty: true` as admin), staging-table atomic replacement (`distributor_sales_staging`), hierarchy-scoped `append` (`ON CONFLICT DO NOTHING`), and `LIMIT safeLimit + 1` pagination (`getFilteredSalesRowsPage`, default `20,000`, max `50,000`) with exact `truncated: true`.
- `GET /api/state/audit` — Admin-only read-only reconciliation comparing `app_state.master_data` against normalized tables (`src/utils/masterReconcile.js`).
- `GET /api/sales`, `POST /api/sales/batch`, `DELETE /api/sales/batch/:batchId` — Cursor-paginated sales read (`(sales_month, id)`), idempotent batch insert, and admin batch delete (client helper `js/sales-api.js`, gated behind `window.PHARMA_SALES_API`, default `false`).
- `GET/POST /api/expenses`, `PATCH /api/expenses/:id`, `POST /api/expenses/:id/decision` — Per-row expenses API with `expectedStatus` optimistic concurrency (`409 STATUS_CONFLICT`), `assertStepAllowed`, `restoreLockedMoneyFields`, fail-closed `503` on `company_settings`/`pool.connect()` errors, step-preserving amount recalculation on `pending_*` updates, audit logging (`expense.patch` / `expense.decision`), and dual-write to `master_data.expenses` (client helper `js/claims-api.js`, gated behind `window.PHARMA_CLAIMS_API`, enabled in `js/firebase-config.js`).
- `GET/POST /api/services`, `POST /api/services/:id/decision`, `POST /api/services/:id/shares/:shareId/decision` — Per-row services & shared-service shares API with `expectedStatus` (`409 STATUS_CONFLICT`), self-approval blocking inside `assertStepAllowed`, and dual-write to `master_data.services`.
- `GET/PUT /api/settings` — Company settings with integer `version` optimistic concurrency (`409 VERSION_CONFLICT`, admin-only `PUT`) and dual-write to `master_data.companySettings`.
- `GET /api/reference/:entity` — Allowlisted read-only reference directory (`productLines`, `areas`, `doctors`, `hospitals`, `pharmacies`).
- `POST/DELETE /api/state/visits` and `GET/POST /api/visits` — Field visit persistence (server-side target-coordinate GPS verification ignoring client `gpsStatus`, joint visits via `double_with_user_id`, `200 { duplicate: true }` on conflict, and `409 VISIT_REP_MISMATCH` when a non-admin upsert matches no row).
- `GET/POST /api/state/chat` and `POST /api/state/chat/read` — Server-enforced channel membership for `direct_*`, `group_announcements`, `group_line_*`, and `group_district_*`.
- `POST /api/uploads/receipts` and `GET /api/uploads/receipts/sign` — Magic-byte validated receipt upload and on-demand 10-minute URL re-signing from `receiptPath`.
- `GET /api/reports/sales-summary`, `GET /api/reports/sales-aggregates`, and `POST /api/reports/pharmacy-sales` — Role-scoped reporting endpoints (HR blocked from commercial sales). `/sales-aggregates` groups in SQL by `month|product|rep|area|line` (max `24` months). `/pharmacy-sales` caps `monthKeys` at `24` (`400` beyond), pushes `product_id`, `line_id`, `area_id`, and plain `rep_id` predicates into SQL, and enforces `LIMIT 50000` with `truncated: true`. (`GET /api/reports/achievements` and `GET /api/reports/costing` were removed.)

> See `src/routes/README.md` for details on the live state write path. Legacy `leaves.js` remains unmounted and deleted; `expenses.js` and `services.js` are the Phase 2 guarded dual-write routes.

## Security & Resource Protections (`v2.0.4`)

- **Session Revocation & Password Policy:**
  - `users.token_version` (`supabase/migrations/2026-12-21-token-version.sql`) is embedded as `tv` in JWTs, verified on every `requireAuth` call, and incremented on password change/reset (deploying this column signs out pre-existing sessions once).
  - `src/utils/userInvite.js` enforces 8–72 bytes containing letters and digits for new passwords and resets (existing hashes continue to work for login).
- **Identity Sync & HR Scope (`src/utils/userAuthSync.js`, `src/utils/userAdmin.js`):**
  - `canAdministerUser` limits HR account actions and master-write sync to `medical_rep` and `district_manager` (non-managed roles are restricted to `name`/`phone` only, checked against the stored **base** role).
  - Self-service edits by non-admin/non-HR users sync only `name` and `phone` to the `users` table.
- **Global Error Handler (`api/index.js`):** Returns generic JSON errors for CORS, malformed JSON, and unexpected exceptions without leaking stack traces or file paths.
- **Row-Level Security (`supabase/schema.sql`):** `ENABLE ROW LEVEL SECURITY` enabled across all tables to block direct PostgREST/`anon` access.
- **Aiven Free PostgreSQL Memory Guard (1 GB RAM):**
  - `src/config/db.js`: Caps pool to `max: 1` per serverless instance (`idleTimeoutMillis: 10s`, `statement_timeout: 15s`, `allowExitOnIdle: true`). Note: log in periodically to `console.aiven.io` to keep free-tier services active.
  - `src/utils/salesStore.js`: Pushes role/month/`LIMIT`/`OFFSET` filters into SQL (`getFilteredSalesRowsPage`), batches writes in 500-row sub-chunks, prunes stale `distributor_sales_staging` rows before staged writes, and swaps full replacements atomically inside a single transaction.
- **Server-Side Authorization & Concurrency (`src/routes/state.js`):** Locks `salesBudgets` per role/line/tier (overlay for admins too), locks claim money fields after first workflow decision, scopes `GET /api/state/master` PII and workflow records to the caller's hierarchy while merging out-of-scope records on write, and requires `baseUpdatedAt` preconditions.
- **Workflow Settings Audit Note:** `resolveInitialWorkflowState` (`src/utils/policyEngine.js`) honours both `requireDM`/`requireDm` spellings and `buRule: 'all'` with `>=` threshold checks. Audit stored `companySettings.approvalWorkflows` to confirm every effective chain matches company policy.

## Approval Workflow & Production Notes (`2026-12-26`)

- **`APPROVAL_CHAIN_STRICT=true`** is enabled in Vercel Production (`pharmacare-backend`).
- **Session & Deployment Architecture:**
  - `HttpOnly` cookie-only session on Vercel (`src/utils/sessionCookie.js`) routed through the same-origin `/api/:path*` proxy in `vercel.json` (no JWT stored in browser storage).
  - **Single Official Frontend:** `https://pharmacare-frontend-gray.vercel.app` (Firebase Hosting is retired and returns `404`).
  - **Major Dependency Upgrades:** `express 5.3.0`, `bcryptjs 3.0.3`, `dotenv 18.0.10`, `express-rate-limit 8.7.6`, `helmet 9.0.0`.
- **Single-Connection Pool Rule (`max: 1`):** Inside any `pool.connect()` transaction (e.g., `PUT /api/state/master`, `expenses.js`, `services.js`), pass `txClient` to helpers like `getSubordinateIds` and policy queries — calling `pool.query` inside an open transaction deadlocks after 10s (`HTTP 500`).
- **Approval Guards & Fail-Closed Behavior:**
  - `state.js` reads dynamic chains from `companySettings.approvalWorkflows` via `resolveStoredChain` (with `pending_admin` fallback; `marketingServices` orders `pm` first), advances intermediate legacy leave decisions while preventing forged step approvals, returns `serverLeaves` on `PUT /api/state/master`, recomputes leave `days` on create, logs master writes with diff summary (`#49`), and blocks creating pre-approved/accepted/disbursed records or deleting decided records via snapshot overwrite.
  - `validateApprovalChainConfig` (`src/utils/policyEngine.js`) is shared by `PUT /api/settings` and `PUT /api/state/master` and rejects all-disabled chains and threshold-only `BU` chains (`400`).
  - `leaveChain.js` skips steps at or below `requesterRole` (`dm`, `lm`, `bu`); `hr`, `admin`, and `general_manager` leaves auto-approve with `autoApproval.reason = 'self_approval_bypass'`.
  - `expenses.js` and `services.js` wrap `pool.connect()` inside `try/catch` and return fail-closed `503` when `company_settings` or the DB connection fails; `expenses.js` preserves already-approved steps on `pending_*` amount changes (resuming to `approved` when all remaining steps passed) and logs `expense.patch`/`expense.decision`; `services.js` validates share percentages sum to `100` after line-ownership checks (`403`), ignores client `share.status`, enforces reporting hierarchy on share decisions, and preserves existing `shares` on parent sync.
  - `moneyLock.js` locks `startDate`, `endDate`, `isHalfDay`, and `halfDaySide` alongside `days`.
- **Concurrency, Geofence & CI:**
  - `masterPayload.js` checks exact millisecond equality (`storedInfo.ms === baseInfo.ms`).
  - `users.js` `syncUserIntoMaster` runs inside a `FOR UPDATE` transaction on `app_state` (falling back to `query` when mocked without `pool`).
  - `POST /api/visits` looks up target `lat`/`lng` from `doctors`/`hospitals`/`pharmacies` before `validateVisitAgainstPolicies`, stores authoritative server coordinates (`target_lat`/`target_lng`), and returns `409 VISIT_REP_MISMATCH` on coworker ID collision.
  - CI runs the full `test_*.js` suite including DB-backed `test_sales_batch_atomicity` against a PostgreSQL service (plus uptime monitoring workflow).
- **Known Trade-off (Intentionally Kept):** `js/firebase-sync.js` keeps a single automatic `409` retry (`test_conflict_retry.js` / Fix 6 H1) so saves with a stale `baseUpdatedAt` refresh and succeed; concurrent edits to the same collection by two users can therefore overwrite each other.
