#!/bin/sh
set -eu
test -f .data/PG_VERSION || { echo "No legacy database at .data" >&2; exit 1; }
bun run db:up
DATABASE_URL=postgres://utantill:development@127.0.0.1:55432/utantill bun run db:migrate
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cp scripts/import-legacy.mjs "$work/"
cp -R .data "$work/data"
cd "$work"
echo '{"private":true}' > package.json
bun add --exact @electric-sql/pglite@0.6.3 postgres@4.3.0
node import-legacy.mjs
