---
name: POS finance posting
description: User-approved rules for connecting new POS orders to accounting reports.
---

New POS sales may create journal entries only when the immutable order snapshot includes item, tax, and tender details and the configured finance-account mappings produce a balanced entry. Missing details or mappings remain in `NeedsReview`; do not guess accounts or tax treatment. Do not backfill historical POS orders. Do not classify a nonzero service charge as sales revenue without an explicit configured rule.

**Why:** The user explicitly approved new POS sales flowing into finance through itemized sales/tax data and configured mappings, with incomplete entries held for review, while preserving existing records.

**How to apply:** Capture the cart, stored tax amount, and tender allocations in the posting event snapshot. Keep retry idempotent and limited to events with complete source facts. Reports may read POS source snapshots, but only Posted entries affect the accounting ledger.