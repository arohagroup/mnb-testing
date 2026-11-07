---
name: Restaurant sales accounting safety
description: Why customer QR requests, sales credits, payouts and ingredient valuations must remain separate.
---

Customer QR submissions are unpaid requests for staff to check and collect payment, not evidence of a sale or bank settlement.

**Why:** A public visitor can request food but cannot truthfully confirm that restaurant cash or a bank account received money.

**How to apply:** Keep staff checkout and its source finalization authoritative. Never let a customer-submitted status create a paid order or journal.

Sales credits and actual refund payouts are separate. A credit reduces the original revenue and tax; a payout must be capped by verified prior payment. Do not restock raw ingredients when cooked food is returned. Partial credits without a verified original item/tax allocation require review.

**Why:** Crediting an unpaid bill does not spend cash. Returning a cooked meal does not return the raw ingredients that were consumed. Guessing partial tax allocation can reverse the wrong VAT amount.

**How to apply:** Retain original source facts, keep credits idempotent, record actual payouts separately, and preserve ambiguous historical returns for accountant review.

Ingredient-cost retries must reuse the valuation captured when stock was consumed, never today's recipe or price.

**Why:** Editing a recipe or unit cost later must not rewrite the cost of a completed sale or consume stock twice.

**How to apply:** Require reliable recipes, units, quantities, cost evidence and branch account mappings. Missing source evidence stays in review; a mapping-only retry must not repeat stock movements.

POS menu items use only two explicit VAT treatments: Standard Rated at the configured VAT rate, or Zero Rated at 0%. Never infer a treatment from the menu category; an unclassified item cannot be sold.

**Why:** The user asked to replace category-based tax overrides with an explicit per-item choice, including removing the legacy category excise override.

**How to apply:** Require the saved menu-item choice for POS/QR tax calculations and leave historical order tax snapshots unchanged.
