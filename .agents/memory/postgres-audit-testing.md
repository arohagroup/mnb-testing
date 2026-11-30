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

Replace copied serial defaults when cloning application tables for rollback-only tests.

**Why:** `CREATE TEMP TABLE ... LIKE ... INCLUDING ALL` can retain defaults referencing public sequences. Calling `nextval` advances those real sequences even when the surrounding transaction is rolled back.

**How to apply:** Give every cloned serial column a temporary sequence before exercising inserts. A pinned rollback alone does not make public-sequence access harmless.

Integration audits must exercise the actual saved configuration values, not only hand-written fixture conventions.

**Why:** Refund fixtures using title-case payment types passed while the customer's lowercase Cash/Card configuration was rejected by both the refund selector and API. Correct account mappings alone did not establish payment-method compatibility.

**How to apply:** Read configuration without modifying it, replay representative saved values in isolated local fixtures, and test selector/API agreement. Do not rewrite historical payment-method records simply to make tests pass.

Imported database numeric precision can be stricter than the application's schema model.

**Why:** A weighted stock-cost restoration calculated more precision than the live database could store, even though the model did not declare that restriction. PostgreSQL rounded the value on UPDATE.

**How to apply:** Read live column precision before maintenance calculations and verify the stored result against that precision. Preserve raw PostgreSQL JSON in recovery copies so serialization does not lose numeric precision. For destructive cleanups, test actual deletion and restoration in one rollback-only transaction and compare retained and restored table fingerprints before committing the real operation.

Finance-flow fixtures with fixed reporting dates must use a matching test-process clock when POS creation stamps the current business date.

**Why:** A refund/reconciliation audit initially showed negative October revenue because November POS sales were excluded while October-dated credits were included. Aligning only the isolated test clock made the ledger, P&L, and Balance Sheet reconcile; production reporting code did not need a sign change.

**How to apply:** Check source dates against report windows before treating a failed period-total assertion as an accounting bug. Freeze time only within the isolated test process, never in the running application.

Do not assume the local PostgreSQL database has the application schema just because the shared Neon database does.

**Why:** The local audit runner stopped before testing because its public account table was absent. Schema-only metadata from Neon allowed rollback-only local temporary fixtures without copying or changing live records.

**How to apply:** Verify the local target, use authoritative column types/defaults and required fixture dependencies, isolate sequences, and roll back all local test/schema changes. Keep remote access read-only; do not redirect transaction-producing tests to the shared database.

For BHD ledger checks, compare values in integer thousandths rather than with JavaScript float equality.

**Why:** Binary floating-point arithmetic can make a correct three-decimal PostgreSQL balance appear unequal to an expected balance after a large debit or credit.

**How to apply:** Convert stored and expected BHD values to rounded thousandths before asserting balances or deltas. If a post-commit check fails, inspect the saved journals and balances read-only before considering any retry.

A configured API test URL can identify the same database as an app URL. Do not weaken the isolation guard because the secret is named as a test database.

**Why:** Isolation checks have rejected this workspace's configured test target. Schema-only reads plus a fresh disposable loopback PostgreSQL server allow real SQL tests without customer data or writes to the source.

**How to apply:** Keep the source read-only, use a matching PostgreSQL major, bind disposable servers to loopback, and stop/remove them after the test. PostgreSQL's text rendering of a loopback inet value may include `/32`; validate that representation explicitly rather than broadly relaxing the host check.
