#!/usr/bin/env bash
# Checks the Tasks plugin against the Cadet code it sits in: type checks,
# lint, format, the plugin's tests, the plugin-state boundary guard and the
# web client. Run it after merging a Cadet release into the fork:
#
#   scripts/check-tasks-plugin.sh
#
# Type errors are reported for every file, but only errors in files this
# branch adds or changes (against BASE_REF, default origin/main) fail the
# check, so unrelated breakage already on main does not hide ours.
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
BASE_REF="${BASE_REF:-origin/main}"
FAIL=0
step() { printf '\n== %s\n' "$1"; }
fail() { echo "FAILED: $1"; FAIL=1; }

cd "$ROOT"
BASE="$(git merge-base HEAD "$BASE_REF" 2>/dev/null || true)"
if [ -z "$BASE" ]; then
  echo "Cannot find the merge base with $BASE_REF; fetch it first." >&2
  exit 2
fi
CHANGED="$(git diff --name-only "$BASE" HEAD; git diff --name-only; git ls-files --others --exclude-standard)"

# Print type errors and fail on those in files this branch touches.
# $1: package dir relative to the repo root; stdin: tsc output.
gate_type_errors() {
  local dir="$1" errors ours
  errors="$(grep -E '^[^ ].*\([0-9]+,[0-9]+\): error TS' || true)"
  [ -z "$errors" ] && return 0
  echo "$errors" | sed "s#^#$dir/#"
  ours="$(echo "$errors" | while IFS= read -r line; do
    file="$dir/${line%%(*}"
    if echo "$CHANGED" | grep -qxF "$file"; then echo "$line"; fi
  done)"
  if [ -n "$ours" ]; then
    fail "type errors in files this branch changes"
  else
    echo "(only errors outside the Tasks changes; not failing on them)"
  fi
}

TASKS_ASSISTANT="src/plugins/defaults/tasks src/config/bundled-skills/tasks"
TASKS_WEB="src/domains/tasks"

step "assistant: type check"
(cd assistant && bunx tsc --noEmit 2>&1) | gate_type_errors assistant

step "assistant: lint and format (Tasks files)"
(cd assistant && bunx eslint $TASKS_ASSISTANT) || fail "assistant lint"
(cd assistant && bunx prettier --check $TASKS_ASSISTANT >/dev/null) || fail "assistant format"

step "assistant: Tasks tests, boundary guard, tool schema drift"
(cd assistant && bun test src/plugins/defaults/tasks src/plugins/__tests__/plugin-state-boundary-guard.test.ts) \
  || fail "assistant tests"

step "web: generate API clients from the assistant routes"
(cd clients/web && bun run openapi-ts >/dev/null) || fail "openapi-ts"

step "web: type check"
(cd clients/web && bunx tsc --noEmit -p . 2>&1) | gate_type_errors clients/web

step "web: lint, format and dead code (Tasks files)"
(cd clients/web && bunx eslint $TASKS_WEB) || fail "web lint"
(cd clients/web && bunx prettier --check $TASKS_WEB >/dev/null) || fail "web format"
(cd clients/web && bun run knip) || fail "knip"

step "web: Tasks tests"
(cd clients/web && bun test $TASKS_WEB) || fail "web tests"

echo
if [ "$FAIL" -ne 0 ]; then
  echo "Tasks plugin check: FAILED"
  exit 1
fi
echo "Tasks plugin check: OK"
