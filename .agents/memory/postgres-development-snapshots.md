---
name: PostgreSQL development snapshots
description: Safe cloning considerations when external production and Replit development PostgreSQL versions differ.
---

For production-to-development snapshots, use the dump client compatible with the production server and restore atomically into the development database. A newer pg_dump may emit session settings unsupported by an older target; remove only verified incompatible header settings, never alter production data, and verify table names plus row counts after restore. Disable development bootstrapping while the cloned app starts, or its demo seeders can silently add records to the snapshot.

**Why:** The restaurant app uses an external Neon production database and Replit-managed PostgreSQL for development; their major versions may differ, and development startup normally writes seed data.

**How to apply:** Confirm source and target versions first, keep the source read-only, preserve rollback with a single-transaction restore, compare table/row counts, then run the app with development seeding/bootstrap disabled when using a production snapshot.
