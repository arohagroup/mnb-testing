---
name: POS finance posting
description: User-approved rules for connecting new POS orders to accounting reports.
---

New POS sales may create journal entries only when the immutable order snapshot includes item, tax, and tender details and the configured finance-account mappings produce a balanced entry. Missing details or mappings remain in `NeedsReview`; do not guess accounts or tax treatment. Do not backfill historical POS orders. Do not classify a nonzero service charge as sales revenue without an explicit configured rule.

**Why:** The user explicitly approved new POS sales flowing into finance through itemized sales/tax data and configured mappings, with incomplete entries held for review, while preserving existing records.

**How to apply:** Capture the cart, stored tax amount, and tender allocations in the posting event snapshot. Keep retry idempotent and limited to events with complete source facts. Reports may read POS source snapshots, but only Posted entries affect the accounting ledger.

Operational gross sales, net posted income and accounting completeness are separate checks. Equal Trial Balance totals do not prove that every source sale has a journal.

**Why:** The development snapshot contained served POS orders without linked automatic postings while the Trial Balance still tallied. The user needs source-to-ledger reconciliation, not just a balanced-total badge.

**How to apply:** Show unlinked/review sales explicitly. Do not equate VAT-inclusive operational sales with net P&L revenue, or bank-statement records with posted cash/payment-account ledger entries. Preserve older records for review instead of silently backfilling.

Keep POS accounts separate by branch; do not make Head Office accounts shared to bypass posting restrictions.

**Why:** The user explicitly chose separate branch accounts and approved adding missing zero-balance accounts in development, while preserving existing balances and history.

**How to apply:** Reuse explicitly configured compatible posting accounts, use branch-specific overrides for missing POS roles, and leave uncertain corporate-credit/voucher treatment for accountant review. Development approval is not permission to change production.

POS recipe consumption must be all-or-nothing for each new served order. If any ingredient is unmapped or stock is insufficient, hold all not-yet-posted ingredient lines for review rather than deducting a partial recipe. Retries must not duplicate lines already posted.

**Why:** Provisional recipes include ingredients not yet represented in every branch's inventory, and partial deductions would misstate both stock and cost.

**How to apply:** Keep the all-lines guard in POS inventory posting; resolve recipe mappings and branch stock before retrying, and never use today's recipes to backfill historical orders.