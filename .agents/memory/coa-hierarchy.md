---
name: Multi-level Chart of Accounts
description: Decisions behind the stored 4-level COA (class → group → account head → posting) mapped from the client's level-based workbook.
---

- The chart is a stored tree: L1 class (X00000) → L2 group (XY0000) → L3 account head (XYZZ00) → L4 posting (XYZZNN). Codes carry the parent prefix. Hierarchy rules apply only when accounts carry `hierarchy_level`, so flat-chart tests still work.
- Approved and applied to live data on 2026-12-14, with a full copy kept in table `accounts_backup_before_coa4_20261214`. The client workbook (copied into `scripts/data/`) is the source of the tree and codes; the migration and Excel export scripts rebuild from it.
- The client's existing code stays in `code` but, per the user (2026-12-14), is hidden from the COA table and form; the 6-digit code is labelled "Account Code"; account IDs, balances and journal lines never change. Posting names stay as in the software; workbook name differences are listed as exceptions, not applied.
- User decision: keep each account's accounting type even where the workbook tree disagrees. L1 is presentation-only and may mix types (Shareholder Equity sits under the Liabilities class; Current Year P&L is its own class, type Equity). From L2 down, children share the parent's type.
- User decision: live accounts missing from the workbook (GRNI, POS COGS, system Other Income/Other Expenses) were placed in the nearest group under new account heads and flagged for client confirmation.
- Financial dimensions and per-account rules are configuration only; journal lines do not capture dimensions yet, so rules are not enforced in posting.

**Why:** user requirement (Dec 2026) to keep historical codes for reconciliation, and approved live migration.
**How to apply:** new posting accounts go under an L3 head with a unique 6-digit code starting with the head's first 4 digits; never rewrite history when moving accounts; ask before reclassifying any account type.
