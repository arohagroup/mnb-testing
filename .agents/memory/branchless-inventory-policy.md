---
name: Shared catalog and branch stock policy
description: Why shared item creation must not assign balances, merge uncertain legacy identities or rewrite allocated names.
---

Create inventory identities once for all outlets. The user said branch mapping happens when a purchase order or GRN is created for the item, not in Add Inventory Item.

**Why:** This separates what the restaurant stocks from where it physically holds it. Shared catalog identity must never mean shared quantity, cost, minimum level or package conversion.

**How to apply:** Catalog creation has no outlet or opening-stock side effects. Allocate zero stock to the receiving branch through purchasing; change quantity only through the existing posting workflows. Never use another branch's stock unit or conversion as an inferred fallback.

Protect allocated item names and categories rather than automatically renaming legacy records or merging matching names.

**Why:** Existing documents and recipes still include name-based references, while stock movements and finance retain original IDs and valuations. Rewriting those records to fit a new identity could change historical meaning.

**How to apply:** Link only unambiguous legacy identities. Leave duplicates or conflicting units/categories intact for explicit review. Renaming an allocated identity or moving branch stock requires a separately reviewed migration, not a normal catalog edit.
