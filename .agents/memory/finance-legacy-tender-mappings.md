---
name: Legacy tender mapping compatibility
description: Preserve older tender-clearing references when current finance mappings are read or saved.
---

Legacy finance settings may contain `cardClearing`, `benefitClearing`, and `onlineClearing` values in branch overrides. Keep them as opaque non-empty strings when validating and serializing the current mapping object; they are not current posting-flow account mappings.

**Why:** Older production settings must remain readable and survive saves without changing financial assignments or guessing how they should map to current payment-method accounts.

**How to apply:** Do not reject the full finance-mapping response because of these fields, delete them during form serialization, or translate them automatically. Any business migration to current tender mappings requires reviewing the actual chart of accounts first.
