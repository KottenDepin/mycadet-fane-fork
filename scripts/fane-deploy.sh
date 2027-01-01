#!/usr/bin/env bash
# Moves Fane (production) to a pushed commit of the fork.
#
#   scripts/fane-deploy.sh <commit>          # shows the plan, changes nothing
#   scripts/fane-deploy.sh <commit> --go     # does it
#
# Run it from your own terminal, never through Fane: Fane's shell is killed
# when it sleeps, so the wake would never run.
#
# What --go does, in order:
#   1. checks the commit is on GitHub and the checkout is clean
#   2. if Cadet code changed: bun install, sleep and wake with the
#      checkout's own CLI, restart the web app
#   3. runs scripts/fane-status.sh
# Tasks is no longer part of the fork (it is a plugin kept in the owner's
# private plugins repository), so nothing here touches the task file.
set -euo pipefail

FANE_DIR="${FANE_DIR:-$HOME/.local/share/cadet/assistants/Fane-Cadet}"
PROD_DIR="${PROD_DIR:-$HOME/Developer/VSCode/cadet-fane-prod}"
HERE="$(cd "$(dirname "$0")" && pwd)"

COMMIT=""; GO=0
for arg in "$@"; do
  case "$arg" in
    --go) GO=1 ;;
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

echo "Fane now:   $(git -C "$PROD_DIR" log -1 --format='%h  %s' "$current" | cut -c1-90)"
echo "Move to:    $(git -C "$PROD_DIR" log -1 --format='%h  %s' "$target" | cut -c1-90)"
echo "Commits:    $(git -C "$PROD_DIR" rev-list --count "$current..$target") forward, $(git -C "$PROD_DIR" rev-list --count "$target..$current") back"
if [ "$GO" = 0 ]; then
  echo "Plan only. Run again with --go to deploy."
  exit 0
fi

# What changed decides what restarts. A deploy that only touches the
# scripts, the docs or the root AGENTS.md (instructions for a
# session, not code) leaves Fane and the web app running.
changed="$(git -C "$PROD_DIR" diff --name-only "$current" "$target")"
light=1
while IFS= read -r f; do
  case "$f" in ""|AGENTS.md|scripts/*|docs/*|.github/*) ;; *) light=0 ;; esac
done <<<"$changed"

git -C "$PROD_DIR" checkout --quiet --detach "$target"
rollback_hint="To go back: scripts/fane-deploy.sh ${current:0:10} --go"
fane_cli() { (cd "$PROD_DIR" && CADET_ENVIRONMENT=production bun run cli/src/index.ts "$@"); }

if [ "$light" = 1 ]; then
  echo "Only scripts or docs changed: Fane and the web app keep running."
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

echo
if "$HERE/fane-status.sh"; then
  echo "Deployed ${target:0:10}. $rollback_hint"
else
  die "deployed, but the status check found problems (above). $rollback_hint"
fi
