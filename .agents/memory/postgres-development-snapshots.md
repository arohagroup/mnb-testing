---
name: PostgreSQL development snapshots
description: Safe cloning considerations when external production and Replit development PostgreSQL versions differ.
---

For production-to-development snapshots, use the dump client compatible with the production server and restore atomically into the development database. A newer pg_dump may emit session settings unsupported by an older target; remove only verified incompatible header settings, never alter production data, and verify table names plus row counts after restore. Disable development bootstrapping while the cloned app starts, or its demo seeders can silently add records to the snapshot.

**Why:** The restaurant app uses an external Neon production database and Replit-managed PostgreSQL for development; their major versions may differ, and development startup normally writes seed data.

**How to apply:** Confirm source and target versions first, keep the source read-only, preserve rollback with a single-transaction restore, compare table/row counts, then run the app with development seeding/bootstrap disabled when using a production snapshot.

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
