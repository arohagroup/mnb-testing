---
name: Inventory location scoping
description: Product rule for how Inventory Management responds to the global outlet selector.
---

The outlet-facing Inventory Management list and its location selector are limited to the eight canonical restaurant branches. When a specific outlet is selected globally, show only that outlet's items and disable choices for other outlets. Central Kitchen is a warehouse location, not a ninth restaurant branch; retain its stock and goods-receiving history for warehouse flows, but keep it out of the outlet-facing list. Do not globally filter the shared inventory API.

**Why:** The user wants this page to represent the eight restaurant outlets, while Central Kitchen stock is tied to warehouse and receiving activity that must remain intact.

**How to apply:** Limit the page's display, selector, and outlet-facing entry choices without deleting inventory to implement the display rule. Remove outside-location records only when the user explicitly scopes their deletion; include linked stock movements and posted accounting entries, and preserve unrelated warehouse and branch history.
