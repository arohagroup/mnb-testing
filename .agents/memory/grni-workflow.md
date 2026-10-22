---
name: GRNI workflow
description: User-approved receipt accrual and full-value invoice matching policy; no historical backfill.
---

New posted GRNs accrue their valued goods: debit the explicitly selected asset/cost/expense account and credit a separately configured GRNI liability. Draft/Verified notes are document links only. Missing mappings, inactive/group accounts, invalid valuation or incompatible account branches stay in Finance Review; never guess or silently broaden an account's branch.

**Why:** After asking for the standard purchasing flow, the user approved posted-GRN accrual and later invoice matching. They approved new records only, not historical reposting.

**How to apply:** Preserve legacy notes/invoices without backfill. A new GRN may store VAT as an estimate and carry its rate into the matched invoice as an editable suggestion; never include that estimate in goods value/GRNI or Input VAT reports. Match one full-value vendor invoice to one finance-posted new GRN, with matching vendor and goods value before VAT. Partial invoices and price differences need a separate policy, not inferred variance entries. Draft matches may be corrected/released before finalization. On invoice finalization, debit the original GRNI account, debit configured Input VAT when applicable, credit Accounts Payable, and never receive stock a second time. Use the receipt's original posted journal accounts, not mappings that may have since changed.

Physical returns reverse the original receipt accrual. A return after invoicing leaves a GRNI debit until a separately confirmed invoice-linked supplier credit reverses the invoice; neither operation implies a cash refund. Keep existing LPO-based payable reports separate to avoid counting the same debt twice.

**Why:** Inventory returns, supplier credits and payments are distinct business events; merging them creates duplicate stock, debt or refund effects.

**How to apply:** Preserve original return quantities/valuations, require explicit supplier credit and settlement records, and keep source finalization, ledger event and inventory movement atomic and idempotent. Active original-journal reversals block new automatic matching/return accounting for finance review.
