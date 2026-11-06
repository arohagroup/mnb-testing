---
name: Linked module approvals
description: Durable consistency rules for source-module records and the centralized approval workflow.
---

Every live approval must use a stable source type and source identifier, with one workflow record per source row. Approval decisions and resubmissions must update the workflow record and source status in the same database transaction. Legacy seeded approvals remain readable without source links.

**Why:** Independent workflow rows drift from their source modules, allow duplicate submissions, and can show a decision that the operational record never received.

**How to apply:** Derive submitter and decision-maker identity from the authenticated staff session, keep the source link unique, send source-module approvals through the shared workflow service, and preserve unlinked legacy records as read-only history.

Create a new source record and its approval in the same database transaction using `submitForApprovalInTransaction`; commit both together or roll both back. When binding values to polymorphic JSON builders such as `jsonb_build_object`, explicitly cast placeholders to their intended types.

**Why:** If approval linking fails after the source insert commits, the source is left without its workflow record. PostgreSQL also cannot infer an untyped placeholder used as a polymorphic JSON-builder argument.

**How to apply:** Begin a transaction on one client, insert the source, submit its approval through that same client, and commit. Use explicit casts such as `$n::text` for text fields passed into JSON builders.

New employee records and employee edits require approval before they become live. Keep a new hire Inactive and preserve the current employee row while an edit is pending; only an authorized HR reviewer for every affected outlet, other than the submitter, may approve it. Returned or rejected changes must not affect payroll or the live employee record.

**Why:** The user chose review for both new employees and edits; the existing HR leave workflow establishes branch-scoped review and prevents self-approval.

**How to apply:** Store the complete proposed employee snapshot separately, link it to one approval record transactionally, and apply it only on approval. Resubmissions must preserve source identity and audit history. Payroll remains based on the approved Basic Salary only.

New GRNs must use an approved, active supplier. Pending or inactive suppliers must not be selectable, and no manual supplier-name fallback should bypass that restriction.

**Why:** The user explicitly requested approved vendors only in the GRN vendor selector.

**How to apply:** Treat the supplier's Active status as the operational approval state for GRN selection and validate it on creation. Preserve historical GRNs rather than rewriting them when a supplier's status changes.