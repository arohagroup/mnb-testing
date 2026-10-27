---
name: Restaurant ERP production preview safety
description: Operational constraints for intentionally routing the preview API to the live Neon database.
---

A preview connected to production Neon is write-capable: POS orders and settings changes affect live data. Never route a development-mode API to production because development startup paths seed demo records and create schema.

As of 2026-10-24, the user explicitly chose to have the development preview and production share `PRODUCTION_NEON_DATABASE_URL` temporarily, with plans to connect a separate final production database later. Treat all preview writes as live production writes; do not assume the preview is isolated.

**Why:** This project selects `PRODUCTION_NEON_DATABASE_URL` in production mode, while development startup enables seeders and schema initializers. Live payment schema must be applied explicitly before the production-mode API serves payment features.

**How to apply:** For an intentional production-backed preview, use the development-only `USE_PRODUCTION_DATABASE` switch that runs the API with `NODE_ENV=production`, verify the Neon schema and apply any approved versioned migration before restarting, and keep the switch disabled otherwise. Do not copy the production URL into `NEON_DATABASE_URL` or `DATABASE_URL`, and do not use an unreviewed schema push against production.

For the 2026-10-02 clean-slate reset, remove non-POS sample business rows and prevent their reseeding. Preserve POS orders, order lines and payments, menu/catalog, restaurant tables, payment methods, tax setup, and access/operational setup. Finance reports and the Executive Overview must exclude pre-cutover POS orders, legacy invoices, and back-office invoices without filtering POS-terminal queries.

**Why:** The user explicitly asked for non-POS modules to show no sample data while keeping POS Terminal and Menu Management intact. Existing POS orders are needed by the terminal but had been leaking into sales and finance reports.

**How to apply:** Build an exact candidate list from current seed code, check dependencies and counts, delete atomically, disable non-POS demo seeders, and use the cleanup date as the lower bound for non-POS sales aggregates. Keep POS order queries unfiltered; never broadly truncate production.

On 2026-10-26, the user authorized Sales Reports and Revenue Analytics to include existing POS orders from 2026-07-26 onward. This exception is for those two non-ledger analytics views only; it does not authorize synthetic POS transactions, journal postings, stock movements, or widening finance/Executive Overview reporting. The user subsequently required any demo sales, invoices, payments, VAT, inventory movements, or journals to use a separate, clearly labelled demo dataset/environment that cannot affect live financial, stock, or tax reports.

**Why:** The user wanted older sales visible in analytics while keeping live financial reports and inventory unchanged.

**How to apply:** Include the preserved POS source rows in Sales Reports and Revenue Analytics only; keep the finance and Executive Overview cutoff unchanged, and do not create accounting or inventory records for the historical rows.

Financial discrepancies must be investigated read-only and reported with affected accounts or transactions before proposing a correction. Do not automatically modify, delete, reverse, or repost transactions, or conceal negative values.

**Why:** The user explicitly required a read-only investigation and a root-cause report before financial corrections.

**How to apply:** Distinguish mathematical reconciliation with posted records from the business correctness and completeness of those records. Keep unresolved mapping and valuation issues explicit and require approval for corrections.