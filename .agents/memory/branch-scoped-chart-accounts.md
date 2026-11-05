---
name: Branch-scoped chart accounts
description: The same account code and name may exist at multiple outlets, while each outlet keeps its own account row.
---

Use a consistent code and display name for the same logical account at different outlets. Keep one account record per branch so balances and journal history remain separate; do not merge records just to remove outlet names from labels.

**Why:** The user chose the same code for every branch and approved normalizing existing Petty Cash and Accounts Receivable rows without changing their branch assignments or financial history.

**How to apply:** Enforce code uniqueness within a branch, resolve code-only references using the transaction's branch, and preserve account IDs for postings and history. Show the branch separately wherever users select or compare accounts.
