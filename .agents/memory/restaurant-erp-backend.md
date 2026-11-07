---
name: Restaurant ERP Backend Integration
description: All DB tables, API routes, and frontend pages for Mohammed Noor Bukhari Restaurant ERP
---

## DB Tables (18 total, all seeded)
**Original 12:** vendors, customers, employees, expenses, purchase_orders, purchase_order_lines, vendor_payments, back_office_invoices, invoice_lines, payroll_entries, menu_categories, menu_items

**Operations (3):** orders (336 rows, 8 locations × 7 days), restaurant_tables (68 rows, 8 locations), inventory_items (22 rows)

**Invoicing (3):** quotations (5 rows), sales_returns (5 rows), sales_return_lines (6 rows)

Demo date fixed at `2026-08-11` (Sunday). The `TODAY` const in `operations.ts` controls this.

Seeded demo orders retain their fixed historical date, while new POS orders use the current `Asia/Bahrain` business date.

**Why:** Live order and payment totals must land on the restaurant's operating day for date-based reports and cash closing, without rewriting the demo history.
**How to apply:** Keep historical fixtures stable; use the Bahrain business date for newly created POS orders and any related reconciliation.

## API Routes (all under /api/)
Registered in `artifacts/api-server/src/routes/index.ts`.
- vendors, customers, employees, expenses — full CRUD
- procurement — purchase-orders + vendor-payments
- invoicing — back_office_invoices (GET, POST, PATCH status)
- payroll, menu (categories + items CRUD)
- operations — stats, revenue-trend, location-performance
- GET /orders — all orders (location + status filter params)
- POST /orders — create order from POS
- GET /restaurant-tables — filter by location
- PATCH /restaurant-tables/:id — update status/bill/seated/reservation
- GET /inventory-items — filter by location
- quotations — GET, POST, PATCH /quotations/:id/status
- sales-returns — GET, POST, PATCH /sales-returns/:id/status

## PostgreSQL calendar dates
The `pg` driver can return PostgreSQL `DATE` columns as JavaScript `Date` objects; `String(date).slice(0, 10)` is not a valid ISO calendar date and breaks comparisons.

**Why:** Reconciliation period checks rejected a valid in-period statement line when database dates were stringified as weekday/month text.
**How to apply:** Normalize date-only values to `YYYY-MM-DD` using UTC ISO formatting when they arrive as `Date` objects, or configure date columns to stay in string mode.

## Frontend Pages — All Live DB Data
| Page | Status |
|---|---|
| Executive Dashboard | ✅ Live |
| Role Dashboards | ✅ Live (BHD badge, no $ icon) |
| Menu Management (pos.tsx) | ✅ Live |
| Back Office Invoice | ✅ Live |
| Invoices (invoices.tsx) | ✅ Live — useQuery on /invoices |
| Quotations (quotations.tsx) | ✅ Live — useQuery on /quotations |
| Sales Returns | ✅ Live — useQuery on /sales-returns |
| Table Management (tables.tsx) | ✅ Live — seeds from /restaurant-tables, mutates via PATCH |
| POS Terminal (pos-terminal.tsx) | ✅ Live — menu items, tables, orders, customers from DB |

## Key Field Mappers (api.ts)
- `api.ts` auto-camelizes all responses via `camelize()` function
- Finance UI components receive camelCase fields from API responses; frontend test fixtures should match that post-camelize shape to catch response-key mismatches.
- **Why:** Mocking raw snake_case server JSON bypasses the client transformation and can hide pages rendering real balances as zero.
- **How to apply:** Use camelCase field names in UI and tests, or explicitly support both shapes at a data boundary when raw server payloads are also consumed.
- mapEmployee: fullName→name, empId→employeeId, jobTitle→position
- mapPO: no→poNumber, date→issueDate, lines→items
- mapInvoice: invoiceNumber→no, invoiceDate→issueDate, totalAmount→amount, customerName→customer
- mapPayroll: empId→employeeId, fullName→name, grossSalary→salary, netPay→net

## POS Terminal DB Data Strategy
- `POS_ITEMS` computed inside component from `useQuery(api.menu.items)` — shadowing module-level constant
- `FAVORITES_IDS` = first 2 items per category (DB has no popular field)
- `MOCK_TABLES` computed from `api.tables.list("all")`
- `MOCK_RUNNING_ORDERS` = orders filtered to status "Serving" or "Preparing"
- `MOCK_CUSTOMERS` from `api.customers.list()`

## Tables Page DB Strategy
- `useQuery(api.tables.list(location))` seeds module-level cache `_tableListCache[location]`
- All UI mutations (seat, pay, reserve) call `tablePatchMutation` → `PATCH /api/restaurant-tables/:id`
- Menu items for "add item" dialog come from `useQuery(api.menu.items)`

**Why:** All pages must use zero hardcoded data — every value from PostgreSQL via Express API.
**How to apply:** When adding new pages, always create DB table + seed + API route + useQuery in frontend.

## Authorization schema startup
Database setup for staff-account and access-control fields must complete before the API starts accepting requests.

**Why:** Import-time asynchronous initialization can race authenticated requests, which query staff access immediately and fail when a newly added column is not yet present.

**How to apply:** Put required authorization-table migrations in the awaited API startup sequence rather than relying only on a route module’s background initializer.

## Role-derived module defaults
Staff sidebar pages are initialized from their role permissions, including all existing accounts; changing a user’s role in User Management resets the form to that role’s defaults.

**Why:** The agreed staff-access workflow starts from a consistent role-based baseline, without requiring an administrator to configure every current user manually.

**How to apply:** Backfill only accounts without a saved module assignment so a later custom page selection remains an intentional override.
