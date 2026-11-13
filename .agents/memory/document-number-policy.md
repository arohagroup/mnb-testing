---
name: Business document number policy
description: Rules for readable business-facing document numbers and immutable internal identifiers.
---

Use a short, readable business-facing document reference with a module prefix, year, and sequential suffix wherever the module supports that format. Keep UUIDs as internal primary keys and use them for relationships, source links, and audit records. Do not renumber existing posted document references; preserve them as historical audit identifiers.

**Why:** Staff need concise references that can be recognized across pages, while changing posted numbers or primary keys risks breaking audit trails and external references.

**How to apply:** When adding or changing a document-number generator, reuse the shared transaction-safe sequence helper and ensure all pages display the stored document reference. Never replace the underlying record ID just to improve presentation.
