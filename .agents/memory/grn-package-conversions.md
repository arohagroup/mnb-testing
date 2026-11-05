---
name: GRN package conversion rules
description: User requirements for configurable package-to-stock-unit factors on goods receipts.
---

Receiving package sizes are specific to the inventory item and must be set by an administrator using a verified factor. Do not assume that “Carton,” “Car,” or another supplier unit contains a standard quantity. A package factor applies to future GRNs; already-posted receipts retain the factor used when they were posted.

**Why:** the user explained that package contents differ by item and must be editable from inventory item management; an invented factor would change stock quantities and valuation.

**How to apply:** show only configured receiving packages for their matching item in GRNs, convert received quantities to that item's stock unit, and hold posting when the mapping is missing or ambiguous. Never recalculate historical stock movements after a factor change.
