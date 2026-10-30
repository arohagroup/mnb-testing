---
name: Synthetic HR payroll records
description: Handling the clearly labeled synthetic employee and draft payroll records already present in the live restaurant database.
---

The live database contains clearly labeled demo employees and unposted draft payroll rows. Keep them visibly marked and exclude them from real payroll preparation unless an administrator deliberately opts in. Identify synthetic data only from explicit demo/synthetic labels; do not infer it from ordinary names, branches, or salary values.

**Why:** The user stated that these synthetic rows exist in the live database and must not be confused with real payroll.

**How to apply:** Preserve the shared HR synthetic-record classification when changing employee or payroll routes. Protect draft creation, approval, and payment server-side as well as in the UI.

## One-time October demo approval

The user confirmed HR review and authorized the 19 explicitly labeled October 2026 synthetic payroll drafts to be approved and posted in development, then explicitly extended the same approval to the matching production demo records for the eight restaurant branches. Use each branch's Payroll Expense and Payroll Payable accounts. No salary payments were authorized or recorded. This opt-in does not apply to other periods or payroll records.

**Why:** The user selected approval of the reviewed synthetic payroll drafts as part of a temporary client-demo correction and later requested the same scoped update in production.

**How to apply:** Treat this as a one-time data authorization only. Reconcile these synthetic postings before live operations; continue to require separate review and approval for all other payroll records.
