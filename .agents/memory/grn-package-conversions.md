---
name: GRN package conversion rules
description: User requirements for configurable package-to-stock-unit factors on goods receipts.
---

Receiving package sizes are specific to each item at each restaurant branch and must be set by an administrator using a verified factor. Keep inventory in its existing stock unit (for example, liters); “Carton,” “Car,” or another receipt unit converts into that unit. Do not assume that a package contains a standard quantity. A factor applies to future GRNs for that branch; already-posted receipts retain the factor used when they were posted.

**Why:** the user explained that package contents differ by item and branch, and confirmed that receipt units should convert into liters without changing on-hand stock units. An invented factor would change stock quantities and valuation.

**How to apply:** let admins configure or edit the factor beside the stock-unit field on the branch's Inventory Management item editor, even when stock is on hand. Show only that branch's configured receipt units in GRNs, convert received quantities to the stock unit, and hold posting when the mapping is missing or ambiguous. Never recalculate historical stock movements after a factor change.
