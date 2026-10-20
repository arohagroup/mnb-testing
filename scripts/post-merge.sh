#!/bin/bash
set -e
if ! pnpm install --frozen-lockfile; then
  echo "Frozen install failed; synchronizing the workspace lockfile and retrying."
  pnpm install --lockfile-only --no-frozen-lockfile
  pnpm install --frozen-lockfile
fi

if git rev-parse --verify HEAD^ >/dev/null 2>&1 &&
  git diff --quiet HEAD^ HEAD -- lib/db/src/schema lib/db/drizzle.config.ts; then
  echo "No database schema changes in the merged commit; skipping Drizzle push."
else
  pnpm --filter db push
fi
