#!/usr/bin/env bash
# Says whether Fane is running the fork, and from which commit.
# Read-only: it changes nothing. Exit code 0 = on the fork and consistent,
# 1 = something needs attention (each problem is printed as "PROBLEM: ...").
#
#   scripts/fane-status.sh
#
# Why it exists: Cadet runs the newest entry in the assistant's runtime/
# folder, so `cadet upgrade` (or anything installing a runtime) silently
# moves Fane to stock Cadet, without the fork's changes. See AGENTS.md.
set -uo pipefail

FANE_DIR="${FANE_DIR:-$HOME/.local/share/cadet/assistants/Fane-Cadet}"
PROD_DIR="${PROD_DIR:-$HOME/Developer/VSCode/cadet-fane-prod}"
FORK_RUNTIME="${FORK_RUNTIME:-$HOME/.local/share/cadet/fork-runtime}"
LIVE_BRANCH="${LIVE_BRANCH:-origin/Fane-Work-tasks}"

PROBLEMS=0
problem() { echo "PROBLEM: $1"; PROBLEMS=1; }
resolve() { (cd "$1" 2>/dev/null && pwd -P); }

[ -d "$FANE_DIR" ] || { echo "No assistant at $FANE_DIR" >&2; exit 2; }
[ -d "$PROD_DIR" ] || { echo "No pinned checkout at $PROD_DIR" >&2; exit 2; }

# 1. Which runtime Cadet will pick: the newest entry in runtime/.
newest="$(ls -t "$FANE_DIR/runtime" 2>/dev/null | head -1)"
echo "Runtime in use:  ${newest:-none}"
if [ -z "$newest" ]; then
  problem "no runtime entry in $FANE_DIR/runtime"
elif [ "$(resolve "$FANE_DIR/runtime/$newest")" != "$(resolve "$FORK_RUNTIME")" ]; then
  problem "the newest runtime is not the fork: Fane is on stock Cadet, without the fork's changes. Take the release with scripts/fane-upgrade.sh, then run scripts/fane-deploy.sh."
fi

# 2. The fork runtime must link into the pinned checkout.
for pkg in assistant gateway credential-executor; do
  link="$FORK_RUNTIME/node_modules/@mycadet/$pkg"
  if [ "$(resolve "$link")" != "$(resolve "$PROD_DIR/$pkg")" ]; then
    problem "$link does not point at $PROD_DIR/$pkg"
  fi
done

# 3. The commit Fane runs, and how far behind the deployed branch it is.
commit="$(git -C "$PROD_DIR" rev-parse --short=10 HEAD)"
echo "Fane's commit:   $commit  $(git -C "$PROD_DIR" log -1 --format='%ci  %s' | cut -c1-90)"
if [ -n "$(git -C "$PROD_DIR" status --porcelain --untracked-files=no)" ]; then
  problem "the pinned checkout has local changes; Fane is not running a clean commit"
fi
if [ -z "$(git -C "$PROD_DIR" branch -r --contains HEAD 2>/dev/null)" ]; then
  problem "Fane's commit is not on GitHub (no remote branch contains it)"
fi
if git -C "$PROD_DIR" rev-parse -q --verify "$LIVE_BRANCH" >/dev/null; then
  behind="$(git -C "$PROD_DIR" rev-list --count "HEAD..$LIVE_BRANCH")"
  echo "Behind $LIVE_BRANCH: $behind commit(s) (as of the last fetch)"
fi

# 4. Discord: the gateway reads its keys through links into ces-security.
for f in keys.enc store.key; do
  if [ ! -L "$FANE_DIR/gateway-security/$f" ]; then
    problem "gateway-security/$f is not a link to ces-security/$f; Discord will not connect"
  fi
done

# 5. The web app on 7840 should be served from the pinned checkout, so that
# it is the same version as the assistant it talks to.
APP_PORT="${APP_PORT:-7840}"
app_pid="$(lsof -nP -tiTCP:"$APP_PORT" -sTCP:LISTEN 2>/dev/null | head -1)"
if [ -z "$app_pid" ]; then
  echo "Web app:         not running (start it from the checkout: CADET_ENVIRONMENT=production bun run cli/src/index.ts app restart)"
elif ps -o command= -p "$app_pid" | grep -qF "$PROD_DIR/cli/"; then
  echo "Web app:         served from the checkout"
else
  problem "the web app on $APP_PORT is not served from the checkout. Fix: cd $PROD_DIR && CADET_ENVIRONMENT=production bun run cli/src/index.ts app restart"
fi

# 6. The `cadet` command should be the shim that runs the checkout's CLI.
# A stock launcher drifts from the checkout's version, cannot wake Fane once
# they differ.
cadet_bin="$(command -v cadet 2>/dev/null || true)"
if [ -z "$cadet_bin" ]; then
  echo "cadet command:   none on PATH (scripts/fane-setup.sh installs it)"
elif [ "$(python3 -c 'import os,sys;print(os.path.realpath(sys.argv[1]))' "$cadet_bin")" = "$PROD_DIR/scripts/fane-cadet-shim.sh" ]; then
  echo "cadet command:   runs the checkout's CLI"
else
  problem "the cadet command is a stock launcher, not the checkout's CLI. Fix: scripts/fane-setup.sh"
fi

# 7. Is Fane awake?
if [ -f "$FANE_DIR/gateway.pid" ] && kill -0 "$(cat "$FANE_DIR/gateway.pid")" 2>/dev/null; then
  echo "Fane:            awake"
else
  echo "Fane:            asleep (after a reboot: scripts/fane-wake.sh)"
fi

if [ "$PROBLEMS" = 0 ]; then
  echo "Fane status: OK (on the fork)"
else
  echo "Fane status: NEEDS ATTENTION"
fi
exit "$PROBLEMS"
