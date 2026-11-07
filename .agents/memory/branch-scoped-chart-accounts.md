---
name: Branch-scoped chart accounts
description: Shared accounts use one All Branches entry; only explicitly branch-specific accounts need separate records.
---

For an account belonging to all outlets, create one record with branch `All Branches` and reuse its ID across branch transactions and mappings. Do not duplicate the shared account once per outlet. Retain the actual transaction branch on documents and journals.

**Why:** The user explicitly changed the earlier per-branch import approach: “branch should be all branch create one entry ... it should be used across all the branch,” and “Let's not create duplicate entries for each branch one by one if it belongs to all the branches.”

**How to apply:** Allow active shared posting accounts alongside the selected outlet's accounts in selectors and posting validation. Bank-account masters still identify their actual outlet, independently of a shared chart account. Create branch-specific chart records only when explicitly required; never merge existing account history without separate approval.
