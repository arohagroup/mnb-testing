---
name: Branch-scoped chart accounts
description: Shared accounts use one All Branches entry; only explicitly branch-specific accounts need separate records.
---

For an account belonging to all outlets, create one record with branch `All Branches` and reuse its ID across branch transactions and mappings. Do not duplicate the shared account once per outlet. Retain the actual transaction branch on documents and journals.

**Why:** The user explicitly changed the earlier per-branch import approach: “branch should be all branch create one entry ... it should be used across all the branch,” and “Let's not create duplicate entries for each branch one by one if it belongs to all the branches.”

**How to apply:** Allow active shared posting accounts alongside the selected outlet's accounts in selectors and posting validation. Bank-account masters still identify their actual outlet, independently of a shared chart account. Create branch-specific chart records only when explicitly required; never merge existing account history without separate approval.

Account choice labels show only code and account name, without appended branch names or “All Branches” wording.

**Why:** The user requested removing branch wording from the journal account dropdown and equivalent account labels throughout the app.

**How to apply:** Keep branch selectors, dedicated branch columns, stored scope and filtering intact. Remove branch qualifiers from account display labels rather than altering account records or stripping words from their actual names.
