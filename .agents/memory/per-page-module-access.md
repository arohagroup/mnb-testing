---
name: Per-page module access
description: Distinguishes strict page authorization from broader permission-group detection.
---

Explicit staff module access is a list of individually granted pages and must use exact route matching. Broader permission-group checks may use route-prefix matching only to determine whether the staff member has at least one page in that group.

**Why:** Treating a selected parent-like page such as Inventory Management as a route prefix unintentionally grants sibling pages such as Stock Adjustments and Wastage Management.

**How to apply:** Use exact matching for sidebar visibility and direct-page authorization. Use prefix matching only for aggregate dashboard/module-category visibility.