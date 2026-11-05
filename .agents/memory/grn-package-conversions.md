---
name: GRN package conversion rules
description: User requirements for configurable package-to-stock-unit factors on goods receipts.
---

Package sizes are specific to each item at each restaurant branch and must be set by an administrator using a verified factor. “Car” can be the saved stock unit, with a branch-and-item-specific liters-per-Car factor. Current stock and minimum stock are always quantities in the selected stock unit; unit cost is the cost per that same unit. Do not assume a standard package size or invent factor values. When the administrator changes between liters and Car, convert the on-hand and minimum quantities atomically and adjust unit cost to preserve stock value. POS recipes in liters, GRNs, and interbranch transfers must use the correct item/branch factor; transfers between package units use each branch’s own factor. Preserve the original conversion snapshot for posted history and returns.

**Why:** the user clarified that Car/carton is sometimes the stock unit, quantity and unit cost are denominated in the selected unit, its size varies by item and branch, and existing stock should be converted when changing units. Invented factors would change stock quantities and valuation.

**How to apply:** let admins configure or edit liters per Car in that branch’s Inventory Management item editor. Require an explicit factor and preserve inventory value when converting stock. Apply branch-specific factors to POS ingredient movements, GRNs, and transfers; leave movements posted before a factor change unchanged. Hold posting when the required mapping is missing or ambiguous.
