#!/bin/bash
set -e
if ! pnpm install --frozen-lockfile; then
  echo "Frozen install failed; synchronizing the workspace lockfile and retrying."
  pnpm install --lockfile-only --no-frozen-lockfile
  pnpm install --frozen-lockfile
fi

if [ -n "${NEON_DATABASE_URL:-}" ] || [ -n "${PRODUCTION_NEON_DATABASE_URL:-}" ]; then
  # This project uses external Neon. Never push the whole development schema
  # into that target. Apply only this task's additive, history-preserving change.
  if ! git rev-parse --verify HEAD^ >/dev/null 2>&1 ||
    ! git diff --quiet HEAD^ HEAD -- lib/db/migrations/inventory-catalog.sql; then
    node scripts/migrate-inventory-catalog.mjs --apply
  fi
  pnpm run typecheck:libs
elif git rev-parse --verify HEAD^ >/dev/null 2>&1 &&
  git diff --quiet HEAD^ HEAD -- lib/db/src/schema lib/db/drizzle.config.ts; then
  echo "No database schema changes in the merged commit; skipping Drizzle push."
else
  pnpm --filter db push
fi
