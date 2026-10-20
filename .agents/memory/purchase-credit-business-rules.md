---
name: Supplier purchase-credit business rules
description: User-approved separation between financial Purchase Return credits and operational goods returns.
---

Purchase Return means an invoice-linked supplier credit, separate from the Goods Receipt Note Return workflow.

**Why:** The user explicitly chose invoice-linked supplier credit rather than making Purchase Return a second physical goods-return process.

**How to apply:** Keep the source invoice and supplier traceable. Drafts do not change payables; confirmed credits reduce the explicitly linked LPO payable once. Do not change inventory or issue cash refunds when confirming a financial credit.

Keep invoices and GRNs informational in payable reports while received LPOs remain the existing payable basis.

**Why:** The existing invoice register does not reliably identify its LPO; treating every invoice or receipt as a second payable would double-count supplier debt. Historical source balances are not verified opening balances.

**How to apply:** Require explicit source links for credits, show ambiguous financial mappings for review, and state the report's current-document basis rather than presenting inferred historical balances as audited figures.
