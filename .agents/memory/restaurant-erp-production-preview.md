---
name: Restaurant ERP production preview safety
description: Operational constraints for intentionally routing the preview API to the live Neon database.
---

A preview connected to production Neon is write-capable: POS orders and settings changes affect live data. Never route a development-mode API to production because development startup paths seed demo records and create schema.

On 2026-10-24, the user temporarily chose to have the development preview and production share `PRODUCTION_NEON_DATABASE_URL`. On 2026-10-27, the user chose an isolated non-production database for synthetic POS sales. On 2026-10-30, the user again authorized the preview to use production; `USE_PRODUCTION_DATABASE=true` was confirmed during the audit.

**Why:** This project selects `PRODUCTION_NEON_DATABASE_URL` in production mode, while development startup enables seeders and schema initializers. The preview is write-capable when it is production-backed.

**How to apply:** Check `USE_PRODUCTION_DATABASE` before any preview operation that could write; with it set to `true`, treat the preview as production and do not run demo seeders or unreviewed schema changes. Reconfirm the flag before future work because the user may change the database choice.

For the current setup, the user explicitly requested that both the Replit preview and production use the same Neon database.

**Why:** The user asked to connect their production Neon database to both environments.

**How to apply:** Use the shared `NEON_DATABASE_URL` secret for development and production unless `PRODUCTION_NEON_DATABASE_URL` is explicitly configured. Treat all preview actions as production writes and do not seed or run unreviewed schema changes.

For the 2026-10-02 clean-slate reset, remove non-POS sample business rows and prevent their reseeding. Preserve POS orders, order lines and payments, menu/catalog, restaurant tables, payment methods, tax setup, and access/operational setup. Finance reports and the Executive Overview must exclude pre-cutover POS orders, legacy invoices, and back-office invoices without filtering POS-terminal queries.

**Why:** The user explicitly asked for non-POS modules to show no sample data while keeping POS Terminal and Menu Management intact. Existing POS orders are needed by the terminal but had been leaking into sales and finance reports.

**How to apply:** Build an exact candidate list from current seed code, check dependencies and counts, delete atomically, disable non-POS demo seeders, and use the cleanup date as the lower bound for non-POS sales aggregates. Keep POS order queries unfiltered; never broadly truncate production.

On 2026-10-26, the user authorized Sales Reports and Revenue Analytics to include existing POS orders from 2026-07-26 onward. This exception is for those two non-ledger analytics views only; it does not authorize synthetic POS transactions, journal postings, stock movements, or widening finance/Executive Overview reporting. The user subsequently required any demo sales, invoices, payments, VAT, inventory movements, or journals to use a separate, clearly labelled demo dataset/environment that cannot affect live financial, stock, or tax reports.

**Why:** The user wanted older sales visible in analytics while keeping live financial reports and inventory unchanged.

**How to apply:** Include the preserved POS source rows in Sales Reports and Revenue Analytics only; keep the finance and Executive Overview cutoff unchanged, and do not create accounting or inventory records for the historical rows.

On 2026-11-03, the user requested that the Reports > Sales Reports page exclude POS sales dated before 2026-11-03 while retaining the new sale POS-ORD-00035. This is a report-only cutoff: preserve the underlying POS orders, payment records, journals, and inventory history. Apply it to that page's sales metrics and tender panel, not to shared cash-closing or other finance consumers.

**Why:** The user wants the new POS sale visible without older history cluttering this report, while preserving linked operational and accounting records.

**How to apply:** Enforce the 2026-11-03 lower date bound in the Sales Reports UI and API. Keep the report date filter from moving earlier, and do not delete source records to make the report appear clean.

Financial discrepancies must be investigated read-only and reported with affected accounts or transactions before proposing a correction. Do not automatically modify, delete, reverse, or repost transactions, or conceal negative values.

**Why:** The user explicitly required a read-only investigation and a root-cause report before financial corrections.

**How to apply:** Distinguish mathematical reconciliation with posted records from the business correctness and completeness of those records. Keep unresolved mapping and valuation issues explicit and require approval for corrections.

The client-demo cleanup must preserve POS Terminal, Menu Management, Table Management, Recipe Management, Inventory Management, Warehouse Management, Supplier Master, every Accounts & Finance module, User Management, Roles and Permissions, System Settings, Company and Branches, and Restaurant Configuration. This explicit keep list supersedes the narrower historical cleanup scope above.

**Why:** The user repeated that none of these modules' data may be removed, including when deleting linked records from other modules.

**How to apply:** Keep protected records even when an unprotected source is cleared. If a screen appears empty, verify the saved rows, the active database target, the exact query, and outlet scope before attempting restoration. Never reseed, overwrite, or duplicate existing protected data to make an empty screen look populated.