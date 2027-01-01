#!/usr/bin/env bash
# Takes a Cadet release into the fork, checks it and tries it on the
# test assistant. It changes this working copy only: nothing is pushed and
# Fane is not touched.
#
#   scripts/fane-upgrade.sh v0.14.3
#   scripts/fane-upgrade.sh v0.14.3 --merge-only   # stop after the merge
#
# Steps:
#   1. fetches the release tags from Cadet (remote "upstream")
#   2. merges the tag into Fane-Work-tasks. A conflict in a file the fork
#      never changed (version numbers, files Cadet deleted) takes Cadet's
#      side; a conflict in a file the fork changed stops here, for a person.
#   3. bun install, then scripts/check-fork.sh (must end "OK")
#   4. restarts the test assistant on the new code and checks its version
# Then it prints the two commands that put it on Fane.
# See AGENTS.md.
set -euo pipefail

TAG="${1:-}"
[[ "$TAG" =~ ^v[0-9]+\.[0-9]+\.[0-9]+ ]] || { sed -n '2,7p' "$0" | sed 's/^# \{0,1\}//'; exit 2; }
HERE="$(cd "$(dirname "$0")" && pwd)"
cd "$HERE/.."
SANDBOX="${SANDBOX:-$HOME/Developer/cadet-sandbox}"
die() { echo "STOPPED: $1" >&2; exit 1; }
step() { echo; echo "== $1"; }

MERGE_ONLY=0; [ "${2:-}" = "--merge-only" ] && MERGE_ONLY=1
BRANCH="${BRANCH:-Fane-Work-tasks}"
LOG="${TMPDIR:-/tmp}/fane-upgrade-check.log"
[ "$(git branch --show-current)" = "$BRANCH" ] || die "switch to the $BRANCH branch first"
[ -z "$(git status --porcelain --untracked-files=no)" ] || die "commit or set aside the local changes first"

step "1. Fetch Cadet releases"
git fetch --quiet --no-tags upstream 'refs/tags/v*:refs/tags/v*'
git rev-parse --verify --quiet "$TAG^{commit}" >/dev/null || die "Cadet has no tag $TAG"
if git merge-base --is-ancestor "$TAG" HEAD; then
  echo "$TAG is already in this branch."
else
  # The last release this branch took: files that differ from it are the
  # fork's own work.
  prev="$(git describe --tags --abbrev=0 --match 'v[0-9]*' --exclude '*-dev*' HEAD)"
  step "2. Merge $TAG (the branch is on $prev)"
  if ! git -c rerere.enabled=false merge --no-edit --no-ff "$TAG" >/dev/null 2>&1; then
    stuck=""
    conflicted="$(git diff --name-only --diff-filter=U)"
    while IFS= read -r f; do
      if git diff --quiet "$prev" HEAD -- "$f"; then
        if git cat-file -e "$TAG:$f" 2>/dev/null; then
          git checkout --quiet --theirs -- "$f" && git add -- "$f"
        else
          git rm --quiet -- "$f"
        fi
        echo "  Cadet's side kept: $f"
      else
        stuck="$stuck  $f"$'\n'
      fi
    done <<<"$conflicted"
    if [ -n "$stuck" ]; then
      echo "These files were changed by the fork and by Cadet:"; printf '%s' "$stuck"
      die "resolve them, commit the merge, then run this again (it continues from step 3). To give up: git merge --abort"
    fi
    git commit --quiet --no-edit
  fi
  echo "Merged: $(git log -1 --format='%h %s')"
fi

[ "$MERGE_ONLY" = 0 ] || exit 0

step "3. Install and check"
bun install >/dev/null 2>&1 || die "bun install failed"
git checkout --quiet -- bun.lock   # bun install prunes packages and rewrites it
BASE_REF="$TAG" scripts/check-fork.sh > $LOG 2>&1 \
  || { tail -30 $LOG; die "the fork check failed (full log: $LOG)"; }
tail -1 $LOG

step "4. Test assistant"
if [ -f "$SANDBOX/config/cadet/lockfile.json" ]; then
  sandbox_cli() {
    XDG_CONFIG_HOME="$SANDBOX/config" XDG_DATA_HOME="$SANDBOX/data" CADET_ENVIRONMENT=production \
      bun run cli/src/index.ts "$@"
  }
  port="$(python3 -c "import json,sys;print(json.load(open(sys.argv[1]))['assistants'][0]['port'])" "$SANDBOX/config/cadet/lockfile.json")"
  sandbox_cli sleep >/dev/null 2>&1 || true
  sandbox_cli wake >/dev/null 2>&1 || die "the test assistant did not start on the new code"
  running="$(curl -s -m 10 "http://127.0.0.1:$port/healthz" | python3 -c "import json,sys;print(json.load(sys.stdin).get('version','?'))" 2>/dev/null || echo '?')"
  [ "v${running%%-*}" = "${TAG%%-*}" ] || die "the test assistant reports version $running, expected $TAG"
  # The gateway answering with the new version is not enough: a daemon left
  # over from an older run keeps its port and its old code (seen with 0.15.0).
  dport="$(python3 -c "import json,sys;print(json.load(open(sys.argv[1]))['assistants'][0].get('daemonPort',''))" "$SANDBOX/config/cadet/lockfile.json")"
  dver() { curl -s -m 10 "http://127.0.0.1:$dport/healthz" | python3 -c "import json,sys;print(json.load(sys.stdin).get('version','?'))" 2>/dev/null || echo '?'; }
  if [ -n "$dport" ] && [ "v$(dver | sed 's/-.*//')" != "${TAG%%-*}" ]; then
    old="$(lsof -nP -tiTCP:"$dport" -sTCP:LISTEN 2>/dev/null | head -1)"
    sandbox_cli sleep >/dev/null 2>&1 || true
    [ -z "$old" ] || kill "$old" 2>/dev/null || true
    sleep 2
    sandbox_cli wake >/dev/null 2>&1 || die "the test assistant did not start on the new code"
    [ "v$(dver | sed 's/-.*//')" = "${TAG%%-*}" ] || die "the test assistant's daemon reports version $(dver), expected $TAG"
  fi
  echo "The test assistant runs $running (gateway and daemon)."
else
  echo "No test assistant at $SANDBOX: skipped."
fi

echo
echo "Ready. To put it on Fane:"
echo "  git push origin $BRANCH"
echo "  scripts/fane-deploy.sh $(git rev-parse --short=10 HEAD) --go"
