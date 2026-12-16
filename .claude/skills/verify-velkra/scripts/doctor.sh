#!/usr/bin/env bash
# Read-only check: is the Velkra preview on PORT, with its API on PORT-1000, worth driving?
# Usage: .claude/skills/verify-velkra/scripts/doctor.sh PORT   (the slot's VELKRA_APP_PORT)
set -euo pipefail

PORT="${1:?usage: doctor.sh PORT, where PORT is the slot VELKRA_APP_PORT}"
ROOT="$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"
WEB="$ROOT/apps/web"

fail() {
  echo "DOCTOR FAIL: $*" >&2
  exit 1
}

pid="$(lsof -nP -iTCP:"$PORT" -sTCP:LISTEN -t 2>/dev/null | head -1 || true)"
[ -n "$pid" ] || fail "nothing listens on port $PORT; launch the preview first"

command="$(ps -o command= -p "$pid")"
case "$command" in
  *vite*preview*) ;;
  *) fail "port $PORT belongs to another program: $command" ;;
esac

cwd="$(lsof -a -p "$pid" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p')"
[ "$cwd" = "$WEB" ] || fail "port $PORT serves $cwd, not this checkout's apps/web"

headers="$(curl -fsSI "http://localhost:$PORT/")" || fail "http://localhost:$PORT/ does not answer"
grep -qi '^cross-origin-opener-policy: same-origin' <<<"$headers" ||
  fail "missing Cross-Origin-Opener-Policy; Turso's local database cannot start"
grep -qi '^cross-origin-embedder-policy: require-corp' <<<"$headers" ||
  fail "missing Cross-Origin-Embedder-Policy; Turso's local database cannot start"

[ -f "$WEB/dist/index.html" ] || fail "no build in apps/web/dist; run bun run --cwd apps/web build"
stale="$(find "$WEB/src" "$WEB/index.html" "$WEB/vite.config.ts" "$ROOT"/packages/*/src -type f -newer "$WEB/dist/index.html" 2>/dev/null | head -1)"
[ -z "$stale" ] || fail "the build is older than ${stale#"$ROOT/"}; rebuild, then restart the preview"

API_PORT=$((PORT - 1000))
[ "$(curl -fsS "http://localhost:$API_PORT/" 2>/dev/null || true)" = "OK" ] ||
  fail "the API does not answer on http://localhost:$API_PORT/; start it as in SKILL.md Launch"

echo "DOCTOR OK: Velkra preview pid $pid on http://localhost:$PORT, cross-origin isolated, build is current, API on $API_PORT"
