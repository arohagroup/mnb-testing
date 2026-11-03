---
name: PostgreSQL audit-query validation and test isolation
description: Polymorphic JSON parameter typing and transaction-pooled Neon testing constraints.
---

Approval-history SQL using polymorphic JSON builders needs explicit parameter types for values that have no typed SQL context.

**Why:** Mock-backed workflow tests passed while real PostgreSQL rejected an untyped JSON action parameter with SQLSTATE 42P18. A non-null string does not fix parse-time type inference.

**How to apply:** Validate affected SQL with real PostgreSQL, using read-only EXPLAIN for diagnosis and isolated transactional tests for execution. Do not mistake mocked-query success for SQL correctness.

Never rely on closing a client connection to clean up temporary tables on transaction-pooled Neon connections.

**Why:** The pool can reuse a backend session retaining temporary tables, even after the client disconnects. Tables named like application tables can shadow production tables for later clients.

**How to apply:** Pin all temporary-table tests inside one outer transaction, use ON COMMIT DROP, emulate service transactions with savepoints, and always roll back the outer transaction. Do not run application service COMMIT statements directly on an unpinned temporary-table session.

Imported database numeric precision can be stricter than the application's schema model.

**Why:** A weighted stock-cost restoration calculated more precision than the live database could store, even though the model did not declare that restriction. PostgreSQL rounded the value on UPDATE.

**How to apply:** Read live column precision before maintenance calculations and verify the stored result against that precision. Preserve raw PostgreSQL JSON in recovery copies so serialization does not lose numeric precision. For destructive cleanups, test actual deletion and restoration in one rollback-only transaction and compare retained and restored table fingerprints before committing the real operation.
