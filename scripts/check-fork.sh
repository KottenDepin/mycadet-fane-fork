#!/usr/bin/env bash
# Checks the fork's own changes against the Cadet code they sit in: type
# check of the assistant, then lint, format and tests of the files the fork
# changes. Run it after merging a Cadet release into the fork:
#
#   scripts/check-fork.sh
#
# The fork's changes are the files that differ from BASE_REF (default: the
# last Cadet release this branch took) under assistant/ and
# credential-executor/. Type errors are printed for every file, but only
# those in the fork's files fail the check.
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
BASE_REF="${BASE_REF:-$(git describe --tags --abbrev=0 --match 'v[0-9]*' --exclude '*-dev*' HEAD)}"
FAIL=0
step() { printf '\n== %s\n' "$1"; }
fail() { echo "FAILED: $1"; FAIL=1; }

git rev-parse --verify --quiet "$BASE_REF^{commit}" >/dev/null \
  || { echo "Cannot find $BASE_REF; fetch it first." >&2; exit 2; }
CHANGED="$(git diff --name-only --diff-filter=d "$BASE_REF" -- assistant credential-executor)"
CHANGED="$(echo "$CHANGED" | grep -E '\.tsx?$' | sort -u)"
echo "Against $BASE_REF the fork changes:"; echo "$CHANGED" | sed 's/^/  /'

in_pkg() { echo "$CHANGED" | grep "^$1/" | sed "s#^$1/##"; }

step "assistant: type check"
errors="$( (cd assistant && bunx tsc --noEmit 2>&1) | grep -E '^[^ ].*\([0-9]+,[0-9]+\): error TS' || true)"
if [ -n "$errors" ]; then
  echo "$errors" | sed 's#^#assistant/#'
  ours="$(echo "$errors" | while IFS= read -r line; do
    if echo "$CHANGED" | grep -qxF "assistant/${line%%(*}"; then echo "$line"; fi
  done)"
  if [ -n "$ours" ]; then fail "type errors in files the fork changes"
  else echo "(only errors outside the fork's files; not failing on them)"; fi
fi

files="$(in_pkg assistant)"
if [ -n "$files" ]; then
  step "assistant: lint and format (the fork's files)"
  (cd assistant && bunx eslint --max-warnings 0 $files) || fail "assistant lint"
  (cd assistant && bunx prettier --check $files | grep -v "^Checking") || fail "assistant format"
  step "assistant: tests next to the fork's files"
  tests="$(for f in $files; do
    if [ "${f%.test.ts}" != "$f" ]; then echo "$f"
    elif [ -f "assistant/${f%.ts}.test.ts" ]; then echo "${f%.ts}.test.ts"; fi
  done | sort -u)"
  [ -z "$tests" ] || (cd assistant && bun test $tests) || fail "assistant tests"
fi

files="$(in_pkg credential-executor | grep '\.test\.ts$' || true)"
if [ -n "$files" ]; then
  step "credential-executor: the fork's tests"
  (cd credential-executor && bun test $files) || fail "credential-executor tests"
fi

echo
if [ "$FAIL" -ne 0 ]; then echo "Fork check: FAILED"; exit 1; fi
echo "Fork check: OK"
