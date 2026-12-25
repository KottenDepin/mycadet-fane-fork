#!/usr/bin/env bash
# Moves Fane (production) to a pushed commit of the Tasks fork.
#
#   scripts/fane-deploy.sh <commit>          # shows the plan, changes nothing
#   scripts/fane-deploy.sh <commit> --go     # does it
#
# Run it from your own terminal, never through Fane: Fane's shell is killed
# when it sleeps, so the wake would never run.
#
# What --go does, in order:
#   1. checks the commit is on GitHub and the checkout is clean
#   2. copies tasks.sqlite to backups/pre-deploy-<time>.sqlite
#   3. moves the pinned checkout to the commit
#   4. if Cadet or Tasks code changed: bun install, sleep and wake with the
#      checkout's own CLI, restart the web app (the one with the Tasks screen)
#   5. if the phone app changed: restarts it
#   6. runs scripts/fane-status.sh
# A Tasks schema upgrade needs --allow-schema-upgrade as well, because going
# back afterwards means restoring the tasks.sqlite.before-vN.bak copy.
# See docs/plans/try-tasks.md §6.
set -euo pipefail

FANE_DIR="${FANE_DIR:-$HOME/.local/share/cadet/assistants/Fane-Cadet}"
PROD_DIR="${PROD_DIR:-$HOME/Developer/VSCode/cadet-fane-prod}"
STORE="$FANE_DIR/workspace/plugins-data/default-tasks/tasks.sqlite"
HERE="$(cd "$(dirname "$0")" && pwd)"

COMMIT=""; GO=0; ALLOW_SCHEMA=0
for arg in "$@"; do
  case "$arg" in
    --go) GO=1 ;;
    --allow-schema-upgrade) ALLOW_SCHEMA=1 ;;
    -*) echo "Unknown option: $arg" >&2; exit 2 ;;
    *) COMMIT="$arg" ;;
  esac
done
[ -n "$COMMIT" ] || { sed -n '2,8p' "$0" | sed 's/^# \{0,1\}//'; exit 2; }
die() { echo "STOPPED: $1" >&2; exit 1; }

git -C "$PROD_DIR" fetch --quiet origin
# Names like HEAD or a branch mean "as seen from the working copy this script
# is in", not from the pinned checkout (whose HEAD is what Fane runs now).
COMMIT="$(git -C "$HERE/.." rev-parse --verify --quiet "$COMMIT^{commit}" || echo "$COMMIT")"
target="$(git -C "$PROD_DIR" rev-parse --verify --quiet "$COMMIT^{commit}")" \
  || die "unknown commit $COMMIT (push it first, then retry)"
current="$(git -C "$PROD_DIR" rev-parse HEAD)"
[ -n "$(git -C "$PROD_DIR" branch -r --contains "$target")" ] \
  || die "$COMMIT is not on GitHub. Push it first: Fane only runs pushed commits."
[ -z "$(git -C "$PROD_DIR" status --porcelain --untracked-files=no)" ] \
  || die "the pinned checkout has local changes"

schema_of() { git -C "$PROD_DIR" show "$1:assistant/src/plugins/defaults/tasks/src/db.ts" | grep -c '/\* v[0-9]*:' || true; }
new_schema="$(schema_of "$target")"
store_schema="$(sqlite3 -readonly "$STORE" 'PRAGMA user_version' 2>/dev/null || echo 0)"

echo "Fane now:   $(git -C "$PROD_DIR" log -1 --format='%h  %s' "$current" | cut -c1-90)"
echo "Move to:    $(git -C "$PROD_DIR" log -1 --format='%h  %s' "$target" | cut -c1-90)"
echo "Commits:    $(git -C "$PROD_DIR" rev-list --count "$current..$target") forward, $(git -C "$PROD_DIR" rev-list --count "$target..$current") back"
echo "Tasks data: store v$store_schema, new code v$new_schema"

if [ "$new_schema" -lt "$store_schema" ]; then
  die "the new code knows Tasks schema v$new_schema but the store is v$store_schema. Going back needs tasks.sqlite.before-v$store_schema.bak restored with Fane asleep."
fi
if [ "$new_schema" -gt "$store_schema" ] && [ "$ALLOW_SCHEMA" = 0 ]; then
  echo "This deploy upgrades the Tasks store from v$store_schema to v$new_schema."
  echo "A copy is kept as tasks.sqlite.before-v$new_schema.bak; going back later means restoring it."
  die "add --allow-schema-upgrade to accept that"
fi
if [ "$GO" = 0 ]; then
  echo "Plan only. Run again with --go to deploy."
  exit 0
fi

stamp="$(date +%Y%m%d-%H%M%S)"
if [ -f "$STORE" ]; then
  mkdir -p "$(dirname "$STORE")/backups"
  copy="$(dirname "$STORE")/backups/pre-deploy-$stamp.sqlite"
  sqlite3 "$STORE" "VACUUM INTO '$copy'"
  echo "Backup:     $copy"
fi

# What changed decides what restarts. A deploy that only touches the phone
# app, the scripts, the docs or the root AGENTS.md (instructions for a
# session, not code) leaves Fane and the web app running.
changed="$(git -C "$PROD_DIR" diff --name-only "$current" "$target")"
light=1
while IFS= read -r f; do
  case "$f" in ""|AGENTS.md|fane-tasks-phone/*|scripts/*|docs/*|.github/*) ;; *) light=0 ;; esac
done <<<"$changed"

git -C "$PROD_DIR" checkout --quiet --detach "$target"
rollback_hint="To go back: scripts/fane-deploy.sh ${current:0:10} --go"
fane_cli() { (cd "$PROD_DIR" && CADET_ENVIRONMENT=production bun run cli/src/index.ts "$@"); }

if [ "$light" = 1 ]; then
  echo "Only the phone app, scripts or docs changed: Fane and the web app keep running."
else
  (cd "$PROD_DIR" && bun install)
  # bun install rewrites bun.lock here (it prunes packages); keep the checkout clean.
  git -C "$PROD_DIR" checkout --quiet -- bun.lock
  # Sleep and wake with the checkout's own CLI, never an installed `cadet`:
  # a launcher older than the checkout looks for start files that no longer
  # exist (0.14.1 cannot start 0.14.2).
  fane_cli sleep || echo "(sleep reported an error; continuing to wake)"
  fane_cli wake || die "wake failed. $rollback_hint"
  app_out="$(fane_cli app restart 2>&1)" \
    || { echo "$app_out" | grep -v 'App server login'; die "the web app did not restart. $rollback_hint"; }
  # Since 0.14.2 the web app asks for a login and prints a new password once
  # (first start only). Keep it out of the terminal: save it in a private file.
  if grep -q 'App server login' <<<"$app_out"; then
    login_file="${XDG_CONFIG_HOME:-$HOME/.config}/cadet/app-login.txt"
    (umask 077; grep 'App server login' <<<"$app_out" > "$login_file")
    echo "$app_out" | grep -v 'App server login'
    echo "The web app has a new login. It is saved in $login_file:"
    echo "read it, keep the password in your password manager, then delete the file."
  else
    echo "$app_out"
  fi
fi

# The phone app runs from the checkout too: restart it when its files changed.
if grep -q '^fane-tasks-phone/' <<<"$changed" \
  && launchctl print "gui/$(id -u)/com.fane.tasks-phone" 2>/dev/null | grep -qF "$PROD_DIR/"; then
  launchctl kickstart -k "gui/$(id -u)/com.fane.tasks-phone" && echo "Phone app restarted."
fi

echo
if "$HERE/fane-status.sh"; then
  echo "Deployed ${target:0:10}. Open Tasks in the browser to confirm. $rollback_hint"
else
  die "deployed, but the status check found problems (above). $rollback_hint"
fi
