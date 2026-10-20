---
name: Restaurant ERP ledger balance semantics
description: How all-time Trial Balance and General Ledger opening balances reconcile with the account records.
---

For reports without a date range, treat `accounts.balance` as the current normal-side balance maintained by journal posting. Convert it to debit-minus-credit sign, then derive opening balance as signed closing balance minus all posted debit-minus-credit movement. Start account running balances from that derived opening amount.

**Why:** The account record stores a current balance, not a separate opening-balance field, and Trial Balance currently includes all posted journal activity. Using the current balance as the closing amount keeps reports reconciled without counting activity twice.

**How to apply:** Keep the normal-side account types consistent with journal posting. If a report gains a date range, calculate opening balance from activity before the selected start date and totals from activity inside the range; do not subtract all historical movement.

For the all-time Trial Balance, include every active posting (leaf) account even when opening, period, and closing values are zero. Continue including inactive or group accounts when they have existing balance or posted activity, but do not add empty inactive or group accounts.

**Why:** Hiding all zero-value rows made active account types appear missing from the Trial Balance, while showing empty groups or inactive accounts would add clutter and could duplicate hierarchy totals.

**How to apply:** Keep this inclusion rule specific to the all-time Trial Balance and preserve existing nonzero/history rows; do not infer new account classifications or modify ledger data to make accounts appear.