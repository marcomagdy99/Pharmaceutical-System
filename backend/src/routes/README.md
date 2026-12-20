# Backend Routes Overview

## Live Web Client Write & Sync Path

The browser client (`js/firebase-sync.js` and `js/app.js`) persists application state through:

- **`GET /api/state/master` and `PUT /api/state/master`** (`backend/src/routes/state.js`) — single JSONB state snapshot (`app_state.master_data`) protected by `enforceMasterWriteGuards`, `enforceWorkflowGuards`, `mergeBudgetWrites`, `assertCompleteMasterPayload`, `checkPrecondition`, and `scopeMasterPayload` / `mergeScopedMasterPayload`.
- **`GET /api/state/distributor-sales` and `PUT /api/state/distributor-sales`** (`backend/src/routes/state.js` + `backend/src/utils/salesStore.js`) — normalized `distributor_sales_records` ledger with staging-table atomic replacement and scoped append.
- **`GET /api/reports/sales-summary`** (`backend/src/routes/reports.js`) — read-only aggregated sales summary for dashboard and report views.
- **`POST /api/state/visits` and `DELETE /api/state/visits/:id`** (`backend/src/routes/state.js`) — per-visit sync table writes.
- **`GET /api/state/chat`, `POST /api/state/chat`, and `POST /api/state/chat/read`** (`backend/src/routes/state.js`) — channel-scoped team and direct messaging.
- **`POST /api/uploads/receipts` and `GET /api/uploads/receipts/sign`** (`backend/src/routes/uploads.js`) — receipt file upload and on-demand URL signing.
- **`/api/auth/*` and `/api/users/*`** (`backend/src/routes/auth.js`, `backend/src/routes/users.js`) — authentication, session verification (`/api/auth/me`), user provisioning, and password reset/invite tokens.

## Unwired Normalized Workflow Routes (Not Called by the Web Client)

The following route files implement normalized SQL endpoints that are **not** called by the web client (`tests/test_no_dead_route_calls.js` enforces this boundary):

- `backend/src/routes/expenses.js` (`/api/expenses`)
- `backend/src/routes/services.js` (`/api/services`)
- `backend/src/routes/leaves.js` (`/api/leaves`)

Keep their authorization and workflow rules in sync with `backend/src/routes/state.js`, or migrate the client deliberately onto them in a dedicated change instead of half-wiring both write paths at once.
