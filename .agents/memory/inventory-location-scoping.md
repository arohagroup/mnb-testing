---
name: Inventory location scoping
description: Product rule for how Inventory Management responds to the global outlet selector.
---

When a specific outlet is selected globally, Inventory Management must show only that outlet's items and disable choices for other outlets in its location filter. When the global selector is All Locations, the page-level location filter can choose among inventory locations.

**Why:** The user explicitly asked for branch selection to constrain this page so other outlets' stock is not shown while a branch is selected.

**How to apply:** Keep the inventory query scope and local location control synchronized with the global location context. Do not change inventory records to implement this display rule.
