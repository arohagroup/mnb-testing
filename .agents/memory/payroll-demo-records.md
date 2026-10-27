---
name: Synthetic HR payroll records
description: Handling the clearly labeled synthetic employee and draft payroll records already present in the live restaurant database.
---

The live database contains clearly labeled demo employees and unposted draft payroll rows. Keep them visibly marked and exclude them from real payroll preparation unless an administrator deliberately opts in. Identify synthetic data only from explicit demo/synthetic labels; do not infer it from ordinary names, branches, or salary values.

**Why:** The user stated that these synthetic rows exist in the live database and must not be confused with real payroll.

**How to apply:** Preserve the shared HR synthetic-record classification when changing employee or payroll routes. Protect draft creation, approval, and payment server-side as well as in the UI.
