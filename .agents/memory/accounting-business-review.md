---
name: Accounting classification and authorization decisions
description: Classification and authorization safety, sales-control purpose, and current voucher usage policy.
---

Do not infer existing accounts' financial classifications from their names, codes, or balances. Keep uncertain classifications marked for business review, preserve legacy account types, and do not move historical transactions to newly invented leaf accounts.

**Why:** The accounting audit requires preservation of customer data and manual review whenever role or classification migration is unsafe. The supplied example accounts are illustrative, not permission to replace the customer's chart.

**How to apply:** Review the underlying chart before proposing a replacement account for a blocked draft. An actual bank account can have been incorrectly made a parent of a different bank account; with the user's authorization and verified history, correct that hierarchy and preserve the actual bank account's code and draft references. Genuine groups remain non-postable. Never create a child or remap a journal merely to suppress validation; ask before adding an account when no suitable posting account exists.

**Why this distinction matters:** The user explicitly requires correcting the underlying account classification/hierarchy first, not changing a journal simply to hide a group-account error. Distinct bank currencies must not be treated as interchangeable.

Journal decisions are authorized for Super Admins and staff with Accounts & Finance access, including decisions on their own submissions. Journal posting remains restricted to administrator permission, and branch scope still applies.

**Why:** The user explicitly decided that Super Admins and staff granted Accounts & Finance access must be able to approve, return, or reject journal entries, including a Super Admin's own submission.

**How to apply:** Use the journal-approval permission check for decisions, keep posting authorization separate, and preserve journal branch-scope checks. Do not restore maker-checker rejection for authorized finance approvers.

Sales mapping audits must check an account's business purpose, not only its branch, active status, and posting eligibility.

**Why:** Corporate and voucher tenders passed branch-only checks while pointing to inventory, cash, or Benefit clearing accounts. A same-branch account can still be the wrong accounting control.

**How to apply:** Confirm customer credit uses a customer-receivable control rather than supplier payable or inventory. Distinguish prepaid gift-card redemption from promotional discounts before configuring voucher accounting; obtain the user's choice instead of assuming those treatments are interchangeable. Preserve historic balances and supplier-side mappings.

Voucher / Gift Card is not currently used; keep it disabled for now.

**Why:** The user said, "for voucher/gift cards disable for now because currently we are not using it."

**How to apply:** Do not automatically re-enable voucher tenders or create gift-card liability accounts. Revisit the accounting treatment only if the user later decides to use prepaid cards or promotional vouchers; disabling the option must not delete historical records.
