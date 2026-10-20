---
name: Neon TLS compatibility
description: PostgreSQL client compatibility warning observed when connecting to the external Neon production database.
---

The current PostgreSQL client warns that `sslmode=require` is treated as `verify-full`, but a future major release will use weaker libpq-compatible semantics for `require`.

**Why:** A production Neon connection emitted this warning during the approved migration and read-only account audit; an unreviewed driver upgrade could change TLS verification behavior.

**How to apply:** When updating the PostgreSQL client, make the intended verification mode explicit in all Neon scripts and connection setup. Preserve hostname verification with `sslmode=verify-full` unless the project deliberately chooses another documented mode.