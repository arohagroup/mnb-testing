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

When a Balance Sheet is requested as of an earlier date, start from each account's current signed balance and subtract the net debit-minus-credit movement from posted journals dated after that cutoff. Derive unclosed Profit & Loss from those same as-of account balances.

**Why:** The accounts table stores the latest balance, but a historical Balance Sheet must show the position on its selected date without changing or backdating ledger entries.

**How to apply:** Include only `Posted` journals after the cutoff in the reversal calculation; leave drafts and review events out, keep the Balance Sheet totals independent from text search, and use the same cutoff for assets, liabilities, equity, and unclosed Profit & Loss.

The Balance Sheet includes the signed, unclosed Profit & Loss account balance as a separate equity line. Present each balance on its normal side without applying absolute values, so abnormal-side balances remain visible and the statement can reconcile without changing journal data.

**Why:** The user approved showing unclosed Profit & Loss separately in Equity after the report omitted it and appeared out of balance; absolute values obscured abnormal debit/credit sides.

**How to apply:** Derive the line from current account balances using the ledger's account-type sign rules. Keep it clearly labeled as unclosed Profit & Loss, and preserve negative signs in detail rows and totals.

For this restaurant's Trial Balance YTD, the financial year starts on 1 April; PTD is the selected calendar month, and YTD runs from 1 April through the selected month's end.

**Why:** The user specified an April–March financial year and asked for PTD/YTD balances alongside the existing all-time columns.

**How to apply:** Keep the existing all-time Opening/Period/Closing columns intact unless the user explicitly asks to date-filter them; calculate PTD and YTD from posted journal lines only.

Year-end closing is branch-specific: create a separate Draft JV for each branch, close completed April–March years oldest-first, and transfer the result to an explicitly selected compatible active Equity posting account. Keep approval and final posting as separate steps.

**Why:** The user chose branch-specific closing drafts and had already approved the existing JV approval-then-Post workflow.

**How to apply:** Never post a year-end close automatically or consolidate branch journals. Keep closing and reversal entries out of P&L period totals, while allowing a posted close to update Trial Balance and equity on the Balance Sheet.

For General Ledger date filtering, opening balance includes all posted voucher types before the selected start date; the voucher-type filter applies only to movement inside the selected period. For a selected branch on a shared or differently assigned account, do not allocate the consolidated opening balance without an explicit branch allocation; show only that branch's posted movement and label the limitation.

**Why:** The user specified that historical opening must remain the account's full posted history and that shared-account branch reports must not imply an unsupported opening allocation.

**How to apply:** Keep account, branch, date, and voucher filters consistent across GL totals and running balances. Preserve consolidated behavior with no branch selected, and distinguish branch-account balances from branch activity on shared accounts.