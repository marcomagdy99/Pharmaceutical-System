# Backend Routes Overview

## Live Web Client Write & Sync Path

The browser client (`js/firebase-sync.js` and `js/app.js`) persists application state through:

- **`GET /api/state/master` and `PUT /api/state/master`** (`backend/src/routes/state.js`) — single JSONB state snapshot (`app_state.master_data`) protected by `enforceMasterWriteGuards`, `enforceWorkflowGuards`, `mergeBudgetWrites`, `assertCompleteMasterPayload`, `checkPrecondition`, `scopeMasterPayload` / `mergeScopedMasterPayload`, and transactional `users` table synchronization (`userAuthSync.js`).
- **`GET /api/state/distributor-sales` and `PUT /api/state/distributor-sales`** (`backend/src/routes/state.js` + `backend/src/utils/salesStore.js`) — normalized `distributor_sales_records` ledger with staging-table atomic replacement, empty-replace protection, bounded reads, and scoped append.
- **`GET /api/reports/sales-summary` and `POST /api/reports/pharmacy-sales`** (`backend/src/routes/reports.js`) — role-scoped aggregated sales summary and paginated pharmacy sales report.
- **`POST /api/state/visits` and `DELETE /api/state/visits/:id`** (`backend/src/routes/state.js`) — per-visit sync table writes with server-authoritative GPS verification.
- **`GET /api/state/chat`, `POST /api/state/chat`, and `POST /api/state/chat/read`** (`backend/src/routes/state.js`) — channel-scoped team and direct messaging.
- **`POST /api/uploads/receipts` and `GET /api/uploads/receipts/sign`** (`backend/src/routes/uploads.js`) — receipt file upload and on-demand URL signing.
- **`/api/auth/*` and `/api/users/*`** (`backend/src/routes/auth.js`, `backend/src/routes/users.js`) — authentication, session verification (`/api/auth/me`), user provisioning, and password reset/invite tokens.

## Removed Dead Routes

The legacy unwired route files (`leaves.js`, `expenses.js`, `services.js`) and unused report endpoints (`GET /api/reports/costing`, `GET /api/reports/achievements`) have been deleted and unmounted from `backend/api/index.js`. All workflow state transitions and read scoping are enforced in `backend/src/routes/state.js` and its pure utilities under `backend/src/utils/`.
