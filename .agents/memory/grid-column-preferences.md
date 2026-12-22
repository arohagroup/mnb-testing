---
name: Per-user AG Grid column preferences
description: Storage, merge rules, and Finance defaults for reusable AG Grid column customisation
---

Per-user AG Grid column preferences are stored in PostgreSQL (`user_grid_preferences`, keyed by `(staff_id, grid_id)` with `jsonb` column state) and exposed under authenticated `/api/user-preferences/grids` routes before module permission checks. Newly added columns follow the grid's default visibility (`hide: true` stays hidden, standard columns appear visible), removed columns are silently dropped, and `Class / Group / Head` defaults to hidden on Finance ledger/journal grids.

**Why:** The user confirmed dedicated PostgreSQL table storage so preferences follow each login across devices, following grid defaults for new columns, and hiding `Class / Group / Head` by default on Finance grids without affecting sorting, filtering, pinning, or row actions.

**How to apply:** Keep `DataTable` and `CoaTreeTable` wired to `useGridColumnManager` + `GridColumnChooser`. Never include `sort` or `sortIndex` in persisted column state, and pass explicit slash-free `gridId` props when a grid's `exportFilename` is dynamic.
