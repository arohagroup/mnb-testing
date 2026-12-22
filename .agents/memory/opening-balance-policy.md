---
name: Opening balance policy
description: User decisions on division, approvals and opening-balance accounting boundaries.
---

Opening balances have Vendor, Customer and GL sections with the same entry format. “Div.” is a separate department/division field, not the restaurant branch.

**Why:** The user explicitly chose a separate department or division when clarifying the supplied opening-balance form.

**How to apply:** Preserve the division on each row, and collect the actual branch independently for branch-scoped reporting and posting.

Opening balances affect finance only after approval. Vendor/customer openings must be included in their subledgers and linked to the GL without counting the same AP/AR control balance twice. Do not seed the screenshot's example amounts.

**Why:** The user explicitly chose integrated finance updates after approval; the screenshot was a format reference, not an instruction to post its contents.

**How to apply:** Require a separate Finance approver, an explicitly selected control and equity offset, and one atomic posting. Preserve posted sources and use a reviewed correction rather than an unrelated standalone journal reversal.

Opening-balance postings use the existing monthly voucher sequence: GL openings use JV, supplier openings and settlements use PV, and customer openings and settlements use RV. Drafts have no voucher number; keep the batch identifier internal and show the posted journal voucher number.

**Why:** The user asked to replace UUID-like opening-balance references with the established voucher template, while preserving the accounting audit trail.

Existing posted opening-balance references remain unchanged; the user chose to keep them.

**Why:** Renumbering posted references can affect the audit trail, and the user explicitly chose to preserve existing numbers.

**How to apply:** Allocate voucher numbers only when an independent approver posts the transaction. Never migrate historical opening-balance references unless the user changes this decision.
