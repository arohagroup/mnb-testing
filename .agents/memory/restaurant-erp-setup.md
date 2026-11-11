---
name: Restaurant ERP Replit Setup
description: How the artifact registration and preview routing was fixed for this imported project
---

# Artifact Registration Fix

When this project was imported from GitHub, the artifact.toml files existed on disk but the artifacts weren't registered with Replit (listArtifacts returned empty). This caused the preview proxy to return 502 because the application router had no route entries.

## The fix

Calling `verifyAndReplaceArtifactToml` with the existing artifact.toml (even unchanged) triggered re-registration of all three artifacts:
- `artifacts/restaurant-management` (web, previewPath `/`)
- `artifacts/api-server` (api)
- `artifacts/mockup-sandbox` (design)

Once registered, their managed workflows appeared and the proxy routed correctly.

**Why:** The project uses `router = "application"` in `.replit` deployment config, which relies entirely on registered artifacts for routing. Port mappings in `[[ports]]` alone are not sufficient with this router mode.

## Managed workflow names (use these, not manual configureWorkflow)
- `artifacts/restaurant-management: web`
- `artifacts/api-server: API Server`
- `artifacts/mockup-sandbox: Component Preview Server`

**How to apply:** For any imported project that has artifact.toml files but empty listArtifacts(), call verifyAndReplaceArtifactToml (writing the existing content to a sibling .edit.toml temp file) to re-register.

## Post-merge dependency and schema setup

Post-merge setup should reconcile workspace manifests and the pnpm lockfile before its final frozen install. Run a database schema push only when the merged change touches the schema source or Drizzle config; do not force through an interactive schema conflict.

**Why:** Merged package changes can leave the lockfile stale, while unconditional Drizzle pushes can prompt on unrelated UI/test changes and may touch data unnecessarily.

**How to apply:** Regenerate a stale lockfile, verify it with a frozen install, and gate schema pushes on changed database schema/config paths. Resolve schema prompts through review rather than a blind force.

## Generic JSX and preview metadata

Avoid explicit generic type arguments directly on JSX tags in this project's web preview; specialize the generic component in a typed variable and render that alias instead.

**Why:** The preview's metadata transform inserts attributes before JSX type arguments, producing invalid JSX. Simply removing the type arguments can instead break TypeScript inference for narrow state setters.

**How to apply:** Preserve the component's precise types through a typed alias, then verify both the Vite build and TypeScript. Do not weaken the component to accept arbitrary strings just to suppress the error.

## Artifact build environment

Ad-hoc Vite builds need the same `PORT` and `BASE_PATH` values injected by the managed web workflow.

**Why:** The Vite config fails before building if either workflow-provided variable is absent.

**How to apply:** Read the artifact's service environment and pass those values to one-off build commands; do not change the managed workflow to work around local build invocation.

## Radix Select tests

Test Radix account selectors as custom comboboxes, not native HTML select elements. The jsdom environment needs pointer-capture and scrollIntoView stubs before opening a Radix selector.

**Why:** Without those browser APIs, the selector throws during opening and the test misleadingly reports that its options are missing. Native `.options` assertions are also invalid for these controls.

**How to apply:** Match the actual control, provide missing browser APIs in the test setup, open it and select by accessible option roles.

## Browser errors without an Error object

A generic “unknown runtime error” with an empty stack does not identify an application or database failure. Browser-generated ErrorEvents can carry their actual explanation only in `message`, without an `error` object.

**Why:** The preview reporter discarded a ResizeObserver delivery-loop message and marked the artifact failed while the report and its API continued running. Repeated restarts and valid-data checks did not explain it.

**How to apply:** Capture the original ErrorEvent message, source, and location before diagnosing generic preview failures. Do not suppress unknown errors or alter saved data based on the generic overlay alone.
