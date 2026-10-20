---
name: OpenAPI codegen runtime
description: Runtime compatibility constraint for generating OpenAPI clients and Zod schemas.
---

Orval 8.38's Zod generator calls `Map.groupBy`, which is not available in the workspace's Node 20 runtime. Run generation under a runtime with `Map.groupBy` or supply a process-only compatibility polyfill; do not hand-edit generated output as a workaround.

**Why:** Running the documented codegen command under Node 20.20.0 failed after cleaning generated files, before the Zod sources were restored.

**How to apply:** When Orval reports `Map.groupBy is not a function`, verify the active Node version and provide `Map.groupBy` to the codegen process, then confirm the generated files and library typecheck succeed.