---
name: Restaurant ERP outlet migration
description: Rules for moving staff authorization from legacy branch labels to the eight named restaurant outlets.
---

The eight restaurant branches are Hoora, Muharraq, Juffair, Isa Town, Zallaq, Riffa, Nuwaidrat, and Budaiya. "Mohammed Noor Bukhari Restaurant" is not a ninth branch or an established alias for Budaiya.

**Why:** The user explicitly confirmed this list after seeing unrelated names in the Executive Dashboard.

**How to apply:** Use these eight choices for current restaurant selectors and access; keep historical records and legacy staff assignments under their original labels until the administrator confirms a specific migration. Consolidated finance may still include Head Office, Central Kitchen, and historical entries; do not relabel them as one of the eight or silently discard their amounts.

Current Chart of Accounts branch configuration must use only these eight outlets. The user authorized deleting extra-branch setups and their history, but explicitly prohibited touching any data belonging to the eight outlets. Keep the shared "All Branches" scope. Do not derive branch-wide finance imports from raw active `branches` rows: on 2026-11-07, that table had Asker and Sitra active but lacked Nuwaidrat.

**Why:** The user explicitly rejected extra configured branches in Chart of Accounts. A live database check also found that the active branch table had drifted from the canonical outlet list.

**How to apply:** Delete only records exclusively belonging to extra branches after dependency checks. The user explicitly approved preserving accounts used by the eight branches. Keep their dependent history whenever deletion would change retained balances or break source links; do not silently migrate protected journals, change balances, broaden account scope, or delete required shared accounts. New branch choices are restricted to the eight outlets plus shared scope. For branch-wide finance imports, use the canonical eight and report any mismatch with active branch records without silently adding or removing branches. The default Chart of Accounts list must exclude retained extra-branch accounts; expose them through an explicit retained-linked-accounts option without excluding them from financial reports.

**Why this display distinction matters:** The user objected to Head Office, Central Kitchen, and Adliya still appearing in the main account list even after approving preservation of their linked accounts. Preservation does not mean mixing those legacy records into the default eight-branch setup view.

Do not infer a mapping from legacy `Restaurant 1`, `Restaurant 2`, or `Restaurant 3` staff assignments to the eight named outlets. Preserve those assignments as legacy access until a Super Admin explicitly selects the correct outlet or outlets for each staff member.

**Why:** The historic labels do not identify a corresponding named location. Guessing a mapping could grant staff access to the wrong outlet or remove their intended access.

**How to apply:** Show legacy assignments clearly in administration screens and require an administrator to choose from the canonical eight-outlet list before converting the account to multi-outlet access.

Confirmed historical record labels may be mapped to a canonical outlet only for read-scoping: Muharraq Souq → Muharraq, Juffair Square → Juffair, and Riffa Views → Riffa. This does not change staff assignments.

**Why:** These names are explicit record aliases, unlike the ambiguous Restaurant 1/2/3 staff labels. The mapping allows branch-scoped finance and staff data without granting access to unrelated outlet records.

**How to apply:** Keep record aliases explicit and conservative. Do not infer aliases for unrecognized branch labels, and do not reuse these aliases to migrate staff outlet access.