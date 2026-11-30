---
name: GRNI workflow
description: User-approved receipt accrual and full-value invoice matching policy; no historical backfill.
---

New posted GRNs accrue their valued goods: debit the explicitly selected asset/cost/expense account and credit a separately configured GRNI liability. Draft/Verified notes are document links only. Missing mappings, inactive/group accounts, invalid valuation or incompatible account branches stay in Finance Review; never guess or silently broaden an account's branch.

Purchase Input VAT and Accounts Payable controls use branch-specific mappings across the eight restaurant outlets. Shared GRNI is intentional and remains valid; do not require separate GRNI accounts merely because the other controls are branch-specific.

**Why:** The user requested extending the Isa Town control-account correction to every other restaurant branch while preserving existing accounts, balances, and historical activity.

**How to apply:** Reuse valid existing controls; create missing branch controls with zero opening balances and valid classifications, changing only the relevant branch overrides. Do not broaden Head Office accounts or automatically retry/post blocked invoices.

The GRN account picker must show only accounts compatible with the selected branch: accounts assigned to that branch plus shared accounts. Changing the branch clears the prior account selection.

**Why:** The user explicitly asked for the GRN account list to follow its selected branch, and the existing Finance branch-compatibility policy permits shared accounts but not accounts assigned to another branch.

**How to apply:** Filter choices by the current branch and reject a branch-specific account from another branch on save.

Purchase Order VAT is an estimate carried to the GRN and then suggested on the supplier invoice. It never creates a journal or supplier debt by itself. Keep net goods value separate from estimated VAT/gross totals, and do not infer VAT on older orders.

**Why:** The user approved VAT visibility throughout purchasing while requiring the existing accounting flow and historical balances to remain unchanged.

**How to apply:** Save the estimate with new orders, allow explicit rate overrides, and recognize actual Input VAT only from the finalized supplier invoice. Do not add estimated VAT to values used for GRN accrual or legacy order-payable calculations.

When a supplier invoice is matched to a GRN, prefill the invoice date from the receipt date but keep it editable because the supplier's document date may differ. Prefill a single received line's item, actual received quantity, and category from the posted inventory movement; if category data is missing, require an explicit choice rather than defaulting to an unrelated category.

**Why:** Matching must not silently replace a five-unit receipt with quantity one, use a generic category, or mistake the receipt date for the supplier invoice date.

**How to apply:** Read the posted GRN lines and linked inventory item for prefill; keep invoice date editable and preserve full-value GRNI matching before VAT.

When a GRN is linked to a Purchase Order, keep the copied item, ordered quantity, unit, and unit cost locked; only the actual received quantity is editable. Direct GRNs retain their existing editable line fields.

**Why:** The user explicitly requires PO terms to remain unchanged on receipt and only the physical quantity received to be entered.

**How to apply:** Disable the PO-derived line inputs while a PO reference is selected; do not alter the direct-receipt flow.

The new-GRN dialog should save a Draft and must not offer an immediate “Create & Post” action; posting stays in the later receipt workflow.

**Why:** The user asked to remove the immediate-post button from GRN creation.

**How to apply:** Keep new receipt creation as Draft-only and retain the separate verification/posting controls for saved GRNs.

**Why:** After asking for the standard purchasing flow, the user approved posted-GRN accrual and later invoice matching. They approved new records only, not historical reposting.

**How to apply:** Preserve legacy notes/invoices without backfill. A new GRN may store VAT as an estimate and carry its rate into the matched invoice as an editable suggestion; never include that estimate in goods value/GRNI or Input VAT reports. Match invoices to finance-posted new GRNs with matching supplier, quantities, prices and goods value before VAT. The newer purchasing brief requires partial invoicing and multiple-invoice payment allocations; the original full-value-only policy is not a standing business restriction. Price differences still require an explicit policy, not inferred variance entries. Draft matches may be corrected/released before finalization. On invoice finalization, debit the original GRNI account, debit configured Input VAT when applicable, credit Accounts Payable, and never receive stock a second time. Use the receipt's original posted journal accounts, not mappings that may have since changed. See the P2P balance policy for the user's requested scope.

Physical returns reverse the original receipt accrual. A return after invoicing leaves a GRNI debit until a separately confirmed invoice-linked supplier credit reverses the invoice; neither operation implies a cash refund. Keep existing LPO-based payable reports separate to avoid counting the same debt twice.

**Why:** Inventory returns, supplier credits and payments are distinct business events; merging them creates duplicate stock, debt or refund effects.

**How to apply:** Preserve original return quantities/valuations, require explicit supplier credit and settlement records, and keep source finalization, ledger event and inventory movement atomic and idempotent. Active original-journal reversals block new automatic matching/return accounting for finance review.

For a posted GRN whose inventory movement succeeded but whose GRNI finance event is blocked by its selected account, use a finance-only correction: preserve the posted GRN, its captured source account, quantities, costs, and stock movement; record the replacement account, reason, actor, and time against the finance event; then require a separate explicit finance retry.

**Why:** The user approved finance-only correction for this case so finance can resolve an invalid account without editing finalized purchasing or inventory history.

**How to apply:** Allow this only for valued, new-flow posted GRNs with no journal already linked, after verifying the captured snapshot still matches the GRN. Require an active posting-level compatible account and branch scope. Keep the event in NeedsReview after saving; never retry automatically or alter GRN/inventory rows.
