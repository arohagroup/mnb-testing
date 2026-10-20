---
name: Restaurant ERP Excel imports
description: Safety boundaries for bulk Excel import flows across restaurant operations and finance.
---

Bulk imports should validate and preview rows, then call each module's existing create workflow rather than adding bypass endpoints. Treat successful rows as saved even when later rows fail, report partial results clearly, and invalidate the affected list queries.

Imported invoices, purchase entries, purchase orders, and journal entries stay Draft. Do not call submit, approve, receive, payment, issue, or posting transitions from an import flow. Vendor imports must explicitly confirm that each accepted row creates a Pending vendor and approval request. Inventory imports must explicitly confirm that Opening Stock sets on-hand quantity immediately. Menu imports must disclose that items become available in POS.

**Why:** Bulk imports can create operational or financial side effects at scale. Reusing the normal create path preserves module rules; explicit confirmations protect users from approval and stock changes they may not expect.

**How to apply:** Before adding a new import type, audit its create endpoint and normal form behavior, validate external references and duplicates where possible, preview before saving, and keep workflow transitions outside the importer.