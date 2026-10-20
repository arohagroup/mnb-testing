# Restaurant Management ERP

A full-featured restaurant management system built as a pnpm monorepo.

## Stack

- **Frontend**: React + Vite + Tailwind CSS + shadcn/ui (`artifacts/restaurant-management`)
- **Backend**: Express.js API server (`artifacts/api-server`)
- **Database**: PostgreSQL via Drizzle ORM (`lib/db`)
- **API contract**: OpenAPI spec + generated React Query hooks (`lib/api-spec`, `lib/api-client-react`)

## How to run

Install dependencies from the existing lockfile with `pnpm install --frozen-lockfile`. Then start both managed artifact workflows in the Replit Workflows pane (or restart them by their exact names). Do not run the frontend/API commands alone from the root: the managed workflows supply the service environment.

The API uses Express 5.3 or newer so installation resolves the updated
`proxy-addr` dependency rather than the version blocked by the package firewall.

| Workflow | Port |
|---|---|
| `artifacts/restaurant-management: web` | auto-assigned by artifact system |
| `artifacts/api-server: API Server` | 8080 |

The Vite dev server proxies `/api` requests to `localhost:8080`, so both services must be running for full functionality.

Verify the running services from the workspace shell:
```bash
curl -f http://localhost:80/api/healthz
curl -f -o /dev/null http://localhost:80/
```
The home page displays the staff sign-in screen; an unauthenticated `/api/auth/me` request returns 401 as expected.

Import setup verification: both application workflows start successfully,
database initialization completes, `/api/healthz` and `/` return HTTP 200, and
the staff sign-in page renders in the preview. Signed-in screens have not been
verified. The optional component-preview workflow is not needed to run the app.
Development startup now awaits base database initialization before checking
dependent payment tables, so a fresh database starts without a missing-orders
table error.

## Database

This imported workspace uses `USE_PRODUCTION_DATABASE=false` in development.
The original external database secrets (`NEON_DATABASE_URL` and
`PRODUCTION_NEON_DATABASE_URL`) were not included in the import. The preview
therefore uses the workspace's `DATABASE_URL`; it was empty on import and has
been initialized with a read-only production snapshot. Development uses
`SKIP_DATABASE_BOOTSTRAP=true` so startup does not add demo records or alter
the copied schema. Original live restaurant records are not changed by the
development app.

Keep `USE_PRODUCTION_DATABASE=false` for this isolated preview. Setting it to
`true` runs the API in production mode and selects
`PRODUCTION_NEON_DATABASE_URL` (falling back to `DATABASE_URL` if absent).
Reconnect an external database only deliberately: a preview connected to live
data can modify it. Restart the API workflow after changing database secrets.
The published API uses the same production-mode connection selection.
Production-mode API startup skips automatic schema creation and demo-data
seeding; confirm the production schema before publishing, as the app expects its
API tables to already exist. When the development database mode is explicitly
selected, it uses `NEON_DATABASE_URL` or Replit's `DATABASE_URL`; development
startup can create missing tables and seed demo data and staff accounts into an
empty development database. Initial demo account credentials are defined in
`artifacts/api-server/src/lib/staff-credentials.ts`; replace them before exposing
the app publicly.

The imported project currently reports API route-handler return-path errors and
frontend type errors during `pnpm run typecheck`; these do not prevent the
development services from starting, but should be corrected before treating
the codebase as release-ready.

To push schema changes:
```bash
pnpm --filter @workspace/db run push
```

## Project structure

```
artifacts/
  restaurant-management/   # React/Vite frontend
  api-server/              # Express API + Drizzle queries
lib/
  db/                      # Drizzle schema + connection pool
  api-spec/                # OpenAPI spec + codegen config
  api-client-react/        # Generated React Query hooks
  api-zod/                 # Generated Zod schemas
```

## User preferences

- Keep the existing project structure — do not restructure or migrate
