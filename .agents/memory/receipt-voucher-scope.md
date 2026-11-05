---
name: Receipt voucher scope
description: Agreed behavior for customer receipt vouchers and unverified Catalyst features.
---

For the Receipt Voucher module, follow the existing MnB invoice-receipt behavior unless the user supplies verified Catalyst requirements. Receipts stay linked to an existing invoice; a valid mapping posts debit to the configured payment-method account and credit to Accounts Receivable; missing mappings remain in NeedsReview. Do not assume advance receipts, editing/deleting saved receipts, or a separate approval stage.

**Why:** The user chose to proceed using MnB behavior because the available Catalyst reference did not establish the full voucher workflow.

**How to apply:** Keep future receipt changes source-linked and preserve existing posting history. Add unverified accounting flows only after the user confirms their rules.
