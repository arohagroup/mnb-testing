---
name: Synthetic HR payroll records
description: Handling the clearly labeled synthetic employee and draft payroll records already present in the live restaurant database.
---

The live database contains clearly labeled demo employees and unposted draft payroll rows. Keep them visibly marked and exclude them from real payroll preparation unless an administrator deliberately opts in. Identify synthetic data only from explicit demo/synthetic labels; do not infer it from ordinary names, branches, or salary values.

**Why:** The user stated that these synthetic rows exist in the live database and must not be confused with real payroll.

**How to apply:** Preserve the shared HR synthetic-record classification when changing employee or payroll routes. Protect draft creation, approval, and payment server-side as well as in the UI.

## One-time development demo approval

The user confirmed HR review and authorized the 19 explicitly labeled October 2026 synthetic payroll drafts to be approved and posted in development only, using branch-specific Payroll Expense and Payroll Payable accounts. No salary payments were authorized or recorded. This opt-in does not apply to other periods or production.

**Why:** The user selected approval of the reviewed payroll drafts as part of a temporary client-demo correction.

**How to apply:** Treat this as a one-time data authorization. Reconcile these synthetic postings before live operations; continue to require separate review and approval for other payroll records.
