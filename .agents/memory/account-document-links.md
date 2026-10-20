---
name: Account document links
description: User intent for finding GRNs through their selected Chart of Accounts entry.
---

Every Chart of Accounts name should open the GRNs explicitly assigned to that account, including newly created Draft notes.

**Why:** The user wants to select an account such as Furniture & Fixture when creating a GRN, then click that account to find the note. This is document discoverability, not authorization to change balances or bypass the finance posting review policy.

**How to apply:** Match the saved account identity, not the account name or an inferred category. Do not assign unlinked historical notes automatically. Keep document lookup and financial posting separate.

Selecting an account alone never changes its balance. The user subsequently approved new-receipt GRNI accounting on final posting, separate from this lookup; see [GRNI workflow](grni-workflow.md).
