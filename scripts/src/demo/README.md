# Development-only RMS demonstration dataset

This is a manual maintenance tool, not an application startup or publish hook.
It must never target production. It refuses external databases, production mode,
an unknown target, a changed backup source, and a previously created dataset.

## Approved scope

The user explicitly replaced the read-only journal investigation with a reset of
the isolated development/demo business data. Live journals and balances remain
outside this authorization. A production reset is not supported.

Authentication users, passwords, roles, permissions, activity logs, tax/payment
configuration, restaurant configuration, delivery platform connections, and
classification/unit/category configuration are preserved. Existing account
definitions and branch identities are reused. Account and bank balances are
reset and regenerated from documented opening and transaction journals.
Additional branch-specific posting accounts and demo bank accounts are added.
The existing inactive eighth restaurant is activated for the demo.

`master.mjs` contains the exact reset allowlist and protected-table allowlist.
The reset uses dependency-ordered DELETE statements, never CASCADE/TRUNCATE or
schema recreation. Every change is inside one transaction. Existing settings
are retained, except the explicitly extended finance bindings and new demo marker.

## Run

Stop the managed API workflow first to prevent concurrent edits. Do not run
these commands against a database anyone is actively using.

```sh
# Creates a full backup, restores it into a disposable verification database,
# and verifies all public table counts and content hashes.
USE_PRODUCTION_DATABASE=false NODE_ENV=development \
  node scripts/src/demo/backup.mjs --development-only

# Full rehearsal. Checks accounting, then rolls back both rows and sequences.
USE_PRODUCTION_DATABASE=false NODE_ENV=development \
  node scripts/src/demo/run.mjs --development-only

# Only after backup verification and reset-plan approval:
USE_PRODUCTION_DATABASE=false NODE_ENV=development \
  node scripts/src/demo/run.mjs --development-only --apply

# Exercise existing report GET handlers against the committed dataset.
USE_PRODUCTION_DATABASE=false NODE_ENV=development \
  node scripts/src/demo/verify-reports.mjs --development-only

# Creates the shareable, self-contained validation report (no backup/auth data).
node scripts/src/demo/report.mjs
```

The rollback rehearsal is optional; the apply command independently runs all
pre-commit accounting checks before committing any replacement. If any
check fails it rolls back the whole reset. Restart the existing API workflow
afterward; keep `SKIP_DATABASE_BOOTSTRAP=true`. The backup and generated results
are private, Git-excluded, and deployment-excluded in
`generated-artifacts/demo-reset/`. Never upload the backup as a public asset.
The backup includes preserved authentication material.

The one large reset transaction write-locks all public tables. Its maintenance-
only query adapter reuses one real advisory lock for posting calls; otherwise
tens of thousands of per-document transaction locks exhaust PostgreSQL shared
lock memory. Normal application concurrency/locking is not changed. All engine
source uniqueness checks, account validations, and balance updates still run.

A repeated apply is intentionally refused. A new reset needs renewed approval,
a freshly verified backup and an explicitly reviewed removal of the existing
dataset marker. It is not a routine "seed on every startup" command.

## Model and accounting decisions

- Eight existing restaurants, Central Kitchen warehouse and Al Zain Head Office.
- Opening capital on 2025-09-30; daily history from 2025-10-01 to 2026-10-27.
- Four itemized POS orders per restaurant per day, with varied cash/card/Benefit/
  online tenders. Sales tax and service charges use the existing tax calculator.
- Monthly purchase order, GRN and invoice chains use the GRNI posting builders.
  Matched supplier invoices never add stock a second time.
- Existing purchase requests represent store replenishment requests; transfers
  reference their request numbers. There is no separate store-request table.
- Raw materials, a cooked rice base, packaged finished meals and five recipes/BOMs.
  Production is value-neutral within the same inventory control account.
- New warehouse transfers invoke both existing transfer posting stages and
  subsequent two-sided branch bank settlements.
- Catering invoices dispatch finished stock separately from issuing the invoice.
  Allocated customer and supplier payments leave recent aged balances.
- Full cooked-POS returns reverse original revenue/tax, then a separate payout
  clears the customer credit. They do not restock ingredients or reverse COGS.
- Monthly operating expenses capture net cost and input VAT separately in their
  source posting snapshots. Posted events cannot be retried as guessed tax-free
  expenses. Petty cash has explicit linked demo approval evidence.
- Payroll is explicitly synthetic and administrator-authorized. It uses fixed
  master salaries, no inferred attendance-based deductions, and zero insurance/
  deductions in this fixture. Existing synthetic-payroll UI safeguards remain.
- Every opening and external financial movement uses the existing journal posting
  engine. Current accounts/banks are computed from those movements, not KPI targets.
- Development reports use the explicit demo start only on the local isolated
  database with the exact marker. Production keeps its established cutoff.

The monthly targets are illustrative. Final results are reported, not forced.
The default stock valuation is quantity times the documented fixed demo unit cost;
all fixture receipts use that same cost, so costing methods do not diverge here.

## Additive two-month location history

To add historical POS activity for the eight user-confirmed locations without
deleting or changing existing orders, first run the preflight and then the
development-only seeder:

```sh
USE_PRODUCTION_DATABASE=false NODE_ENV=development \
  node scripts/src/demo/seed-two-month-location-history.mjs --development-only --preflight-only

USE_PRODUCTION_DATABASE=false NODE_ENV=development \
  node scripts/src/demo/seed-two-month-location-history.mjs --development-only
```

It adds two months of served POS orders through the configured tax and finance
posting engines, balanced opening ingredient stock, recipe consumption, product
mix, delivery fulfillment, and daily cash closings. It preserves existing
records and stores sample provenance internally. The local reporting marker is
written only after all batches finish; production is not changed.

## Additive branch sales variation

If the eight locations need distinct sales volumes for a walkthrough, first run
the guarded preflight and then the variation seeder:

```sh
USE_PRODUCTION_DATABASE=false NODE_ENV=development \
  node scripts/src/demo/seed-branch-sales-variation.mjs --development-only --preflight-only

USE_PRODUCTION_DATABASE=false NODE_ENV=development \
  node scripts/src/demo/seed-branch-sales-variation.mjs --development-only
```

It adds distinct daily POS volumes from August 28 through October 28, 2026,
using the existing tax, POS finance, recipe-consumption, delivery, product-mix,
and cash-closing paths. The preflight checks branch mappings, existing sample
history, and stock minimums. It is additive and development-only.

## Prepare the Talabat sale correction

Only after confirming that JV-2026-008 was intended to be an ordinary sale, this
guarded script creates a reversal draft and a corrected-sale draft. It does not
edit or delete the posted source journal and does not change account balances.
Submit both drafts through the existing journal approval and posting flow before
expecting the corrected balance in reports.

```sh
USE_PRODUCTION_DATABASE=false NODE_ENV=development \
  node scripts/src/demo/prepare-talabat-sale-correction.mjs --development-only

USE_PRODUCTION_DATABASE=false NODE_ENV=development \
  node scripts/src/demo/submit-talabat-correction-for-approval.mjs --development-only
```

The second command submits both drafts for review; an authorized Finance user
must still approve and post them before balances change.

## Verification commands

```sh
node --test scripts/src/demo/safety.test.mjs
pnpm exec vitest run --config artifacts/restaurant-management/vitest.config.ts \
  src/pages/demo-dataset-ui.test.tsx
```

`final-validation.json` contains transaction counts, reset counts, exact Trial
Balance totals, stock-to-GL reconciliation by location, monthly P&L, VAT controls,
AR/AP reconciliation and the Balance Sheet equation.
`report-handler-validation.json` records checks of the actual report handlers.
These tests do not claim to verify a signed-in browser session.

## Additive HR-only sample records

For a workforce walkthrough without running the full demo reset, use the separate
HR-only seeder:

```sh
USE_PRODUCTION_DATABASE=false NODE_ENV=development \
  node scripts/src/demo/seed-hr-sample.mjs --development-only
```

This script only adds rows with `DEMO-WF-` identifiers to HR tables. It never
deletes or updates existing rows, changes branch/account masters, or creates
Finance posting events. It is safe to rerun because inserts are conflict-safe.
The sample set includes 20 employees for the eight confirmed restaurant
branches, three months of attendance and timesheets, weekly shifts, leave
requests, performance reviews, and three months of payroll drafts. Payroll
remains synthetic and unposted; keep the
Payroll page's synthetic-record option off unless an administrator deliberately
wants to view the sample payroll rows.
