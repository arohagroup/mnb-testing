---
name: Neon backup client and TLS
description: PostgreSQL client-version and TLS trust requirements for safe Neon database dumps and restores in this workspace.
---

Use a `pg_dump` and `pg_restore` client compatible with the source server's major version; the default shell client may lag behind Neon. Keep `sslmode=verify-full` enabled and configure a trusted CA bundle explicitly for libpq rather than weakening certificate verification.

**Why:** During a database copy, the shell's PostgreSQL client was older than the Neon server, and libpq could not verify the server with its default or system CA path. An ephemeral matching client and the Node runtime's trusted CA bundle resolved both without changing application database settings.

**How to apply:** For future Neon backups, verify the source/target identities and target emptiness first, use an ephemeral matching client, keep production read-only, pass connection details through protected temporary service/password files, restore atomically, compare row fingerprints, and remove local dump and credential files after verification.

When supplying a protected `PGPASSFILE`, remove inherited `PGPASSWORD` from the libpq subprocess environment.

**Why:** An inherited password overrode the correct temporary password file and caused authentication failures even though the same connection credentials worked through the application driver.

**How to apply:** Sanitize the child-process environment before invoking backup clients; never print either credential value or weaken TLS to troubleshoot authentication.
