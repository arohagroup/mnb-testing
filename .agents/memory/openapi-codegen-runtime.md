---
name: OpenAPI codegen runtime
description: Runtime compatibility constraint for generating OpenAPI clients and Zod schemas.
---

Orval 8.38's Zod generator calls `Map.groupBy`, which is not available in the workspace's Node 20 runtime. Run generation under a runtime with `Map.groupBy` or supply a process-only compatibility polyfill; do not hand-edit generated output as a workaround.

**Why:** Running the documented codegen command under Node 20.20.0 failed after cleaning generated files, before the Zod sources were restored.

**How to apply:** When Orval reports `Map.groupBy is not a function`, verify the active Node version and provide `Map.groupBy` to the codegen process, then confirm the generated files and library typecheck succeed.

Formatless OpenAPI integer schemas can also generate Zod-4-style `zod.int()` while this workspace uses Zod 3. Use a numeric schema constrained by `multipleOf: 1` when that generator path is affected, rather than hand-editing generated code or making an unapproved major Zod upgrade.

**Why:** Integer IDs in the new contract generated invalid Zod 3 code despite successful Orval generation; the integer-constrained numeric schema preserved validation and restored library compilation.

Use a named component schema for request inputs rather than an inline operation body when the Zod barrel exports both runtime schemas and generated types.

**Why:** Inline bodies can produce the same exported `*Body` identifier in both modules, causing ambiguous wildcard exports. A distinct named input component keeps the runtime body validator separate from the input type.