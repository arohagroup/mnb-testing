---
name: Multi-level Chart of Accounts
description: Decisions behind the stored 3-level COA (category → classification → posting) and new_code migration.
---

- The chart is a stored tree: level 1 category group → level 2 classification group → level 3 posting account. Hierarchy rules apply only when accounts carry `hierarchy_level`, so flat-chart tests still work.
- Old codes, account IDs, balances and journal lines are never changed; the workbook's new 6-digit code is a separate field. Groups carry no balance and are excluded from TB/P&L/BS rows; reports group posting rows by the category/classification fields the API adds.
- Workbook duplicates resolved with the user: Discount Received keeps 420000, POS Cost of goods sold keeps 510000; Other Income → 421000; Expenses/Cost of Goods Sold → 510060 (510010 was already Customs Duty).
- Financial dimensions (Department, Cost Center, Business Unit, Purpose) and per-account rules are configuration only; journal lines do not capture dimensions yet, so rules are not enforced in posting.

**Why:** user requirement (Dec 2026) to keep historical codes for reconciliation, and approved live migration.
**How to apply:** new accounts must sit under a level-2 group with a unique 6-digit code whose first digit matches the type; never rewrite history when moving accounts.
