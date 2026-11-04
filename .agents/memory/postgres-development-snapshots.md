---
name: PostgreSQL development snapshots
description: Verify database isolation before writes and safely manage PostgreSQL snapshots.
---

Do not infer that Development and Production use different databases from environment names, mode flags, or the presence of `DATABASE_URL`. Verify the actual targets through safe, non-secret connection metadata before any write-capable test, seed, migration, or cleanup. In this workspace review, both scopes had `NEON_DATABASE_URL`, Development selected it before `DATABASE_URL`, Production preferred a production-only URL that was absent and then fell back to `NEON_DATABASE_URL`; the actual secret values were not accessed, so isolation could not be established.

**Why:** A shared secret name can resolve to the same external database in multiple modes. A flag saying “not production” does not make the selected database separate.

**How to apply:** Confirm the effective Development and Production targets without printing credentials. If separation is not proven, stop all write testing. Once isolated, use the dump client compatible with the source server and restore atomically; disable bootstrap/seeding, compare schema and row counts, and keep the source read-only.

For development-to-production merges, missing primary keys alone are not enough to establish a safe import. Check schema compatibility, business-key conflicts, and changes to existing records before writing. Do not copy posted journals independently of their current account balances and source-posting state.

**Why:** Posted journals can depend on an existing account balance/branch change and existing posting-event links. An insert-only journal copy can leave closing balances incorrect or allow a later retry to post the same source again.

**How to apply:** Audit read-only first, preserve production-only records, and obtain explicit permission before expanding an insert-only import into schema additions or targeted changes to existing accounting records. Do not perform a partial financial import when those dependencies are unresolved. When the databases are separate connections, fetch key/content-hash sets independently and compare them client-side; row counts alone miss changed records, and a SQL join cannot span the two connections.

For user-approved development-to-production copies, existing production rows are authoritative: do not update or delete them. Add only development rows that do not collide on primary or business keys, preserve production-only and conflicting rows, and disclose any development records that cannot be merged.

**Why:** The user explicitly required this data copy to preserve all existing production data while adding development data.

**How to apply:** Compare both databases before writing, keep the merge insert-only, and stop or report if a conflict or financial dependency makes an otherwise new row unsafe to import.

Keep one-off merges manual and transactional, with protected, Git-excluded preimages of any approved existing-row changes. When importing explicit serial IDs, advance sequences with a transactional `ALTER SEQUENCE ... RESTART` under the write lock, never `setval` inside a rollback rehearsal.

**Why:** `setval` changes survive transaction rollback, so a supposedly rolled-back rehearsal can still alter production counters. Explicit imported IDs also do not advance serial sequences automatically.

**How to apply:** Preserve the greater of the existing next sequence value and imported maximum plus one; verify the committed result through a fresh read-only connection. Never attach a data-copy script to app startup or publishing.

When Neon reports `snapshots limit exceeded`, do not delete or replace an existing snapshot without explicit approval. Prefer reversible production changes, such as deactivation, while preserving transaction history until a fresh rollback point is available.

**Why:** The production project reached its manual snapshot limit while preparing a branch-master cleanup; the existing snapshot was older than the current production data.

**How to apply:** Check the snapshot list before production writes. If a fresh snapshot cannot be created, avoid permanent deletes and record exactly which reversible changes were made.
