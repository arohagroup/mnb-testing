#!/usr/bin/env bash
# A schema-only, disposable PostgreSQL instance. Never changes the app/test source database.
set -euo pipefail
cd "$(dirname "$0")/../../.."
P="${P2P_PG_BIN:-$(dirname "$(command -v pg_dump)")}"
test -x "$P/pg_dump" || { echo "Set P2P_PG_BIN to a PostgreSQL client/server matching the source major."; exit 1; }
test -n "${API_TEST_DATABASE_URL:-}" || { echo "API_TEST_DATABASE_URL is required for a schema-only read."; exit 1; }
T=$(mktemp -d /tmp/p2p-disposable-XXXXXX)
cleanup() { "$P/pg_ctl" -D "$T/db" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$T"; }
trap cleanup EXIT
"$P/initdb" -D "$T/db" --auth=trust --no-locale >"$T/init.log" 2>&1
"$P/pg_ctl" -D "$T/db" -l "$T/server.log" -o "-p 55439 -h 127.0.0.1 -k $T" -w start >/dev/null
"$P/createdb" -h 127.0.0.1 -p 55439 -U runner p2p_disposable
"$P/pg_dump" --schema-only --schema=public --no-owner --no-privileges --dbname="$API_TEST_DATABASE_URL" >"$T/schema.sql"
"$P/psql" -X -h 127.0.0.1 -p 55439 -U runner -d p2p_disposable -c 'DROP SCHEMA public' >/dev/null
"$P/psql" -X -h 127.0.0.1 -p 55439 -U runner -d p2p_disposable -v ON_ERROR_STOP=1 -f "$T/schema.sql" >"$T/restore.log" 2>&1 \
  || { tail -10 "$T/restore.log"; exit 1; }
node artifacts/api-server/tests/run-p2p-postgres.mjs --disposable-local
