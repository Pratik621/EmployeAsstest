# Asset Tracker – IT assets with permanent QR codes

React + Vite + TypeScript (plain CSS) · Express 5 + TypeScript · Supabase (Postgres) + Prisma.

Every box in the UI has a coloured line on its left side (blue = normal, green = good, orange = warning, red = problem, grey = inactive, purple = info). No CSS framework is used: all styling is in `frontend/src/index.css`.

## Setup (Supabase Postgres)

Needs Node 20+.

1. Supabase dashboard > SQL Editor > paste and run **backend/prisma/supabase_setup.sql** (tables, security, audit protection, starter data, one admin user).
2. Put your database password in **backend/.env** (`DATABASE_URL`, copy it from Project Settings > Database > Connection string).
3. Run:

```bash
npm run install:all   # once, from the project root
npm run dev           # starts API (:4000) and web (:5173) together
```

First login: admin@company.com / Admin@123 (change it). Optional sample employees/assets: `npm run db:seed` in backend.
Tests (API running): `cd backend && npm test`.

The Supabase secret key lives only in backend/.env. Never put it in the frontend. All tables have Row Level Security on with no policies, so the public key cannot read data; only the backend can.

## How the important rules are enforced

| Rule | Where |
|---|---|
| One active assignment per asset | `asset_assignments.activeAssetId` is UNIQUE and set to NULL when closed, so the database itself rejects a second open assignment. On top of that, assign does an atomic `UPDATE … WHERE status='AVAILABLE'`; concurrent requests: one wins, the rest get 409. |
| QR never changes | `assets.qrToken` is generated once (192-bit random) and no endpoint updates it. Reassignment only creates a new assignment row. |
| Stock is never stored | `/api/stock/*` and the dashboard count asset rows by status on every request. |
| History is permanent | Returns flip `status` to RETURNED and keep the row. Audit rows are only ever inserted; there is no update/delete route, and `supabase_setup.sql` blocks it in Postgres. Assets are archived, never hard-deleted. |
| Transactions | Assign, return, reassign, asset create (ID counter), bulk import, exit clearance and maintenance all run in `prisma.$transaction`. |
| Fully Cleared can't be faked | Clearance status is derived from real open assignments (`refreshClearance`); there is no endpoint that sets it. Unreturnable assets are closed through an audited "exception" (lost/damaged) by IT/Super Admin. |
| QR privacy | The QR holds only `https://host/scan/<token>`. The token resolves via `GET /api/assets/scan/:token`, which requires login. Employee QR (`/e/<token>`) additionally requires HR/IT/Super Admin. Uploaded images are also served only to logged-in users. |

Roles and their permissions live in one file: `backend/src/permissions.ts`.

## Folder structure

```
backend/
  prisma/schema.prisma, seed.ts, supabase_setup.sql
  src/app.ts, index.ts, config.ts, middleware.ts, permissions.ts, upload.ts, excel.ts, utils.ts
  src/services/transactions.ts   assign / return / reassign / clearance logic
  src/routes/*.ts                one file per module
  src/tests/lifecycle.test.ts
frontend/
  src/index.css                  all styling
  src/api.ts, auth.tsx
  src/components/                Layout, ui (Table, Modal, pickers…), SecureImage
  src/lib/                       pdf.ts (receipt, clearance, stickers, reports), qr.ts, useList.ts
  src/pages/                     one file per screen
```

## API (all under `/api`, JSON, `Authorization: Bearer <jwt>`)

Lists accept `page`, `pageSize` (≤200), `q`, `sortBy`, `sortDir` and the filters listed; they return `{ data, total, page, pageSize }`. Errors: `{ message, errors? }` with 400 validation, 401, 403, 404, 409 conflict.

| Area | Endpoints |
|---|---|
| Auth | `POST /auth/login` · `POST /auth/logout` · `GET /auth/me` · `POST /auth/change-password` |
| Employees | `GET/POST /employees` (`q, departmentId, status`) · `GET/PUT /employees/:id` · `GET /employees/:id/assets` · `GET /employees/:id/history` · `GET /employees/lookup` · `GET /employees/export` · `GET /employees/scan/:token` · `POST /employees/:id/image` |
| Assets | `GET/POST /assets` (`q, categoryId, status, condition, archived, ids`) · `GET/PUT/DELETE(archive) /assets/:id` · `POST /assets/:id/restore` · `POST /assets/:id/status` · `GET /assets/:id/history` · `GET /assets/scan/:token` · `GET /assets/lookup` · `POST /assets/import` (xlsx) · `GET /assets/import-template` · `GET /assets/export` · `POST /assets/:id/image` |
| Categories / departments | `GET/POST /categories` · `PUT/DELETE /categories/:id` · same for `/departments` |
| Assignments | `POST /assignments` (`employeeId, assetIds[], assignedAt, expectedReturn?, remarks?`) · `POST /assignments/reassign` · `GET /assignments` · `GET /assignments/:id` |
| Returns | `POST /returns` (multipart: `assignmentId, returnedAt, outcome=GOOD\|FAIR\|DAMAGED\|NEEDS_REPAIR\|LOST, remarks, images[]`) · `GET /returns` · `GET /returns/:id` |
| Stock | `GET /stock/summary` · `GET /stock/by-category` (filters: `categoryId, brand, status, purchaseFrom, purchaseTo, departmentId`) · `GET /stock/brands` |
| History | `GET /history` (`q, assetId, employeeId, action, from, to`) – read-only |
| Maintenance | `GET/POST /maintenance` · `PUT /maintenance/:id/complete` |
| Clearance | `GET/POST /clearance` · `GET /clearance/:employeeId` · `POST /clearance/:employeeId/exception` |
| Reports | `GET /reports/:type` (`assets, available, assigned, employee-wise, department-wise, assignments, returns, pending-returns, damaged, lost, maintenance, employee-clearance`; filters `from, to, categoryId, departmentId, employeeId`; add `format=xlsx` for Excel) |
| Admin | `GET /dashboard` · `GET/POST/PUT /users` · `GET /roles` · `GET/PUT /settings` · `GET /notifications` · `PUT /notifications/read-all` · `GET /files/:name` |

## Deployment (one Vercel project: frontend + API)

`api/index.js` runs the Express app as a serverless function on /api/*, and `vercel.json` builds the frontend into the same project.

1. Vercel > Import the repo. **Root Directory: the repo root** (not frontend/backend). Leave Build/Install/Output settings on defaults (vercel.json sets them); framework preset: Other.
2. Environment variables (Settings > Environment Variables):
   - `DATABASE_URL` – use the Supabase **Transaction pooler** string (port 6543) and add `?pgbouncer=true&connection_limit=1` at the end (serverless opens many short connections).
   - `SUPABASE_URL`, `SUPABASE_SECRET_KEY`
   - `JWT_SECRET` (long random), `JWT_EXPIRES_IN=8h`, `CLIENT_URL` = your Vercel site URL
3. Deploy. Uploaded images are stored in a private Supabase Storage bucket named `uploads` (created automatically).
4. In **Settings** inside the app, set the public base URL before printing QR stickers.
