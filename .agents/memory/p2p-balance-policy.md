---
name: Purchase-to-payment balance semantics
description: User-required separation of procurement commitments, GRNI, supplier AP and bank payments.
---

Show PO → GRN → supplier invoice → vendor payment as one understandable purchase flow in a table, with readable document references rather than GUIDs. Distinguish unreceived PO commitment, GRNI liability, supplier AP and cash/bank paid; never combine them into one unnamed running balance.

**Why:** The user requires a professional multi-branch purchasing audit trail and explicitly distinguished these four balances. Their example is an order for 100, receipt/invoice/payment of 50: remaining commitment 50, GRNI zero, AP zero, bank reduction 50.

**How to apply:** A PO creates no GL debt. Posted receipts accrue GRNI; posted matched invoices clear GRNI and create AP; actual allocated payments clear AP. Receipt quantities determine partial/full receipt status, not invoice or payment status. Use PO prices for unreceived commitment, excluding estimated VAT. Show actual posted journal debits/credits separately from supplier document AP movements, and expose reconciliation differences.

Partial invoicing and payments allocated across multiple invoices are required purchasing scope. Do not infer price variances, legacy allocations, or opening balances to make a flow reconcile.

**Why:** The user explicitly included these capabilities in the P2P requirements, along with duplicate prevention, approvals, controlled reversals and regression testing.

**How to apply:** Preserve existing posted history and require explicit, validated allocations with a reviewed schema rollout where needed. Test with disposable or demonstrably isolated data, never by creating transactions in production.
