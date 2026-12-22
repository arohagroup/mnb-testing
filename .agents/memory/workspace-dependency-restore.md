---
name: Workspace dependency restore
description: Safe recovery steps when imported pnpm lockfile versions are blocked by the package firewall.
---

Keep the existing pnpm workspace and prefer a newer compatible dependency release over bypassing the package firewall. Resolve blocked transitive packages to compatible releases, and keep shared tool versions in the workspace catalog.

**Why:** An imported lockfile can pin package tarballs rejected by the package firewall even when the package version satisfies the manifest. A catalog change alone may also leave an optional peer dependency resolved to a separate version.

**How to apply:** Update the smallest compatible package range, regenerate the lockfile, inspect `pnpm why` for optional peer versions, then verify with a frozen install.
