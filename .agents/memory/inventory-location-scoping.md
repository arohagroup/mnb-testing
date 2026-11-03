---
name: Inventory location scoping
description: Product rule for how Inventory Management responds to the global outlet selector.
---

The outlet-facing Inventory Management list and its location selector are limited to the eight canonical restaurant branches. When a specific outlet is selected globally, show only that outlet's items and disable choices for other outlets. Central Kitchen is a warehouse location, not a ninth restaurant branch; retain its stock and goods-receiving history for warehouse flows, but keep it out of the outlet-facing list. Do not globally filter the shared inventory API.

**Why:** The user wants this page to represent the eight restaurant outlets, while Central Kitchen stock is tied to warehouse and receiving activity that must remain intact.

**How to apply:** Limit the page's display, selector, and outlet-facing entry choices without deleting inventory to implement the display rule. Remove outside-location records only when the user explicitly scopes their deletion; include linked stock movements and posted accounting entries, and preserve unrelated warehouse and branch history.

On 2026-11-03, the user explicitly approved a one-time removal of the current Central Kitchen inventory data and linked history, while preserving the eight restaurant branches. The audit found five Central Kitchen inventory rows and no linked stock transactions, receipts, purchases, transfers, adjustments, production, wastage, finance, journal, or invoice records; only those five inventory rows were removed. This does not change the general rule to preserve future Central Kitchen warehouse records.

**Why:** The user asked to keep exactly the eight branch inventories and specifically confirmed deleting Central Kitchen inventory after learning it was a warehouse location.

**How to apply:** Do not restore or reseed the deleted Central Kitchen stock rows without new authorization. Preserve the eight branches and continue treating any future Central Kitchen records as protected warehouse data unless the user scopes another cleanup.
