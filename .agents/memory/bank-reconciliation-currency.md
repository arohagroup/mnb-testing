---
name: Bank reconciliation currency
description: Currency scope confirmed for the restaurant bank reconciliation workflow.
---

Bank accounts and statement reconciliation are BHD-only; do not add foreign-currency fields or conversion behavior unless the user changes this requirement.

**Why:** The user explicitly chose BHD-only for bank reconciliation.

**How to apply:** Keep bank setup, statement imports, matching, and reconciliation balances in BHD, while preserving the separate no-journal-posting rule for statement matches.
