---
name: Business document number policy
description: Rules for readable business-facing document numbers and immutable internal identifiers.
---

Use a short, readable business-facing document reference wherever the module supports that format: Accounts Module vouchers and expenses use the monthly `[VoucherType][YYYY]-[MM]-[NNN]` pattern (no hyphen between prefix and year; monthly reset), while other business documents use module/year sequences. Keep UUIDs as internal primary keys and use them for relationships, source links, and audit records. When an administrator explicitly approves migrating historical voucher numbers, preserve primary keys and idempotency keys and record old-to-new mappings in `voucher_number_migrations`; otherwise do not renumber posted references.

**Why:** Staff need concise references that can be recognized across pages, while changing posted numbers or primary keys risks breaking audit trails and external references.

**How to apply:** When adding or changing a document-number generator, reuse the shared transaction-safe sequence helper and ensure all pages display the stored document reference. Never replace the underlying record ID just to improve presentation.
