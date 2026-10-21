---
name: Supplier catalog deletion safety
description: Why supplier category deletion must not rewrite existing supplier classifications
---

Deleting a supplier category is cleanup of an unused custom choice, not a way to reclassify existing suppliers. Protect built-in categories and categories referenced by any supplier, including Pending and Inactive suppliers. Removing a selected unused option must require the user to choose another category before saving the supplier.

**Why:** The user asked for convenient removal of newly added test categories. That should not silently change existing supplier records or remove standard choices used by the application.

**How to apply:** Keep deletion explicitly confirmed and enforce the same protections on the server, even when another user's dropdown has stale information. Any future reclassification or merging of used categories needs a separate, explicit workflow.

Supplier dropdowns must support mouse-wheel scrolling while preserving the parent modal's background scroll lock.

**Why:** A portaled list can be treated as outside the dialog by its scroll lock, cancelling wheel events even though the list visibly has a scrollbar.

**How to apply:** Test wheel events in both directions with the dropdown inside the actual modal context, not only as an isolated field. Do not solve this by disabling the dialog's background scroll protection.
