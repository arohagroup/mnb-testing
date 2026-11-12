---
name: Supplier purchase-credit business rules
description: User-approved separation between financial Purchase Return credits and operational goods returns.
---

Purchase Return means an invoice-linked supplier credit, separate from the Goods Receipt Note Return workflow.

**Why:** The user explicitly chose invoice-linked supplier credit rather than making Purchase Return a second physical goods-return process.

**How to apply:** Keep the source invoice and supplier traceable. Drafts do not change payables; confirmed credits reduce the explicitly linked invoice payable once. Do not change inventory or issue cash refunds when confirming a financial credit.

Accounts Payable follows finalized supplier invoices minus invoice-linked confirmed credits and completed payments. Purchase orders are commitments; GRNs accrue GRNI and must not create a second supplier debt.

**Why:** The user approved changing Accounts Payable from the former received-LPO basis to the standard invoice-based flow. Counting invoices and received purchase orders together would double-count debt.

**How to apply:** Use the same invoice basis in Supplier Activity and the procurement payable report, not a parallel received-LPO debt calculation. Require explicit invoice links for new settlements. Preserve older PO-only payments as unallocated for review; never infer their invoice or backfill ledger history. Compare document net debt with the AP control-account balance and show differences, including opening balances/manual postings. Do not claim a scoped reconciliation when a shared account mixes inaccessible branches.

The Accounts Payable page should be vendor-centered: show balances by vendor and branch, finalized invoice details, linked PO/GRN references, and payment method, bank/cash account, reference, status, and invoice allocation together. Pending or processed payments remain visible but do not reduce AP until completed and linked.

**Why:** The user clarified that Accounts Payable is for vendor and payment details and approved consolidating those details in its page.

**How to apply:** Keep vendor balances, invoice detail, and payment audit rows distinct but searchable together; do not change posting behavior or infer missing document links.
