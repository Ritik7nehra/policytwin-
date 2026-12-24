#!/usr/bin/env bash
# Starts the built app in production mode and checks /api/health. Needs `npm run build` first.
# With DATABASE_URL set it also requires the app to be using PostgreSQL, and restarts it once to prove that
# schema setup is safe to run against a database that already has the schema.
set -euo pipefail

PORT="${SMOKE_PORT:-3299}"
export DEMO_PASSCODE="${DEMO_PASSCODE:-smoke-only-passcode}"
export SESSION_SECRET="${SESSION_SECRET:-smoke-only-session-secret-0123456789}"
EXPECT_DB=memory
[ -n "${DATABASE_URL:-}" ] && EXPECT_DB=postgres

pid=""
stop() {
  if [ -n "$pid" ]; then
    kill "$pid" 2>/dev/null || true
    wait "$pid" 2>/dev/null || true # a server we stopped exits 143; that is not a failure
    pid=""
  fi
}
trap stop EXIT

check() {
  node node_modules/next/dist/bin/next start -p "$PORT" &
  pid=$!
  local body=""
  for _ in $(seq 1 60); do
    body=$(curl -fsS -m 10 "http://127.0.0.1:$PORT/api/health" 2>/dev/null) && break
    sleep 1
  done
  echo "$body"
  echo "$body" | node -e '
    const h = JSON.parse(require("fs").readFileSync(0, "utf8"));
    if (h.status !== "healthy" || h.runtime.db_mode !== process.argv[1]) {
      console.error(`smoke test failed: status=${h.status} db_mode=${h.runtime.db_mode}, expected healthy/${process.argv[1]}`);
      process.exit(1);
    }' "$EXPECT_DB"
  stop
}

check
check
echo "smoke test passed (database: $EXPECT_DB)"
