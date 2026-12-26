#!/usr/bin/env bash
# Says whether Fane is running the Tasks fork, and from which commit.
# Read-only: it changes nothing. Exit code 0 = on the fork and consistent,
# 1 = something needs attention (each problem is printed as "PROBLEM: ...").
#
#   scripts/fane-status.sh
#
# Why it exists: Cadet runs the newest entry in the assistant's runtime/
# folder, so `cadet upgrade` (or anything installing a runtime) silently
# moves Fane back to stock Cadet, without Tasks. See docs/plans/try-tasks.md §6.
set -uo pipefail

FANE_DIR="${FANE_DIR:-$HOME/.local/share/cadet/assistants/Fane-Cadet}"
PROD_DIR="${PROD_DIR:-$HOME/Developer/VSCode/cadet-fane-prod}"
FORK_RUNTIME="${FORK_RUNTIME:-$HOME/.local/share/cadet/fork-runtime}"
TASKS_BRANCH="${TASKS_BRANCH:-origin/Fane-Work-tasks}"
STORE="$FANE_DIR/workspace/plugins-data/default-tasks/tasks.sqlite"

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
  problem "the newest runtime is not the fork: Fane is on stock Cadet, without Tasks. Take the release through Fane-Work-tasks, then run scripts/fane-deploy.sh."
fi

# 2. The fork runtime must link into the pinned checkout.
for pkg in assistant gateway credential-executor; do
  link="$FORK_RUNTIME/node_modules/@mycadet/$pkg"
  if [ "$(resolve "$link")" != "$(resolve "$PROD_DIR/$pkg")" ]; then
    problem "$link does not point at $PROD_DIR/$pkg"
  fi
done

# 3. The commit Fane runs, and how far behind the Tasks branch it is.
commit="$(git -C "$PROD_DIR" rev-parse --short=10 HEAD)"
echo "Fane's commit:   $commit  $(git -C "$PROD_DIR" log -1 --format='%ci  %s' | cut -c1-90)"
if [ -n "$(git -C "$PROD_DIR" status --porcelain --untracked-files=no)" ]; then
  problem "the pinned checkout has local changes; Fane is not running a clean commit"
fi
if [ -z "$(git -C "$PROD_DIR" branch -r --contains HEAD 2>/dev/null)" ]; then
  problem "Fane's commit is not on GitHub (no remote branch contains it)"
fi
if git -C "$PROD_DIR" rev-parse -q --verify "$TASKS_BRANCH" >/dev/null; then
  behind="$(git -C "$PROD_DIR" rev-list --count "HEAD..$TASKS_BRANCH")"
  echo "Behind $TASKS_BRANCH: $behind commit(s) (as of the last fetch)"
fi

# 4. Tasks data: the store's schema against what this code knows.
code_schema="$(grep -c '/\* v[0-9]*:' "$PROD_DIR/assistant/src/plugins/defaults/tasks/src/db.ts" 2>/dev/null || echo 0)"
if [ -f "$STORE" ] && command -v sqlite3 >/dev/null; then
  store_schema="$(sqlite3 -readonly "$STORE" 'PRAGMA user_version' 2>/dev/null || echo '?')"
  echo "Tasks store:     schema v$store_schema (code knows v$code_schema)"
  if [ "$store_schema" != "?" ] && [ "$store_schema" -gt "$code_schema" ]; then
    problem "the Tasks store is newer (v$store_schema) than the code (v$code_schema): Tasks refuses to open it. Move Fane forward, or restore tasks.sqlite.before-v$store_schema.bak with Fane asleep."
  fi
  # A mail is linked by its Gmail id (provider gmail) or by its Message-ID (provider apple_mail).
  # Tasks files a gmail link that holds a Message-ID as apple_mail; one found here was written
  # before that, and Gmail answers an error to it.
  wrong_links="$(sqlite3 -readonly "$STORE" "SELECT count(*) FROM todo_task_links WHERE kind = 'email' AND provider = 'gmail' AND external_id LIKE '%@%'" 2>/dev/null || echo '?')"
  if [ "$wrong_links" = 0 ]; then
    echo "Mail links:      no gmail link holds a Message-ID"
  elif [ "$wrong_links" != "?" ]; then
    problem "$wrong_links gmail mail link(s) hold a Message-ID, not a Gmail id: they should be apple_mail links (docs/plans/task-plugin-design.md)"
  fi
  last_backup="$(ls -t "$(dirname "$STORE")/backups" 2>/dev/null | head -1)"
  echo "Last backup:     ${last_backup:-none}"
else
  echo "Tasks store:     not found at $STORE"
fi

# 5. Discord: the gateway reads its keys through links into ces-security.
for f in keys.enc store.key; do
  if [ ! -L "$FANE_DIR/gateway-security/$f" ]; then
    problem "gateway-security/$f is not a link to ces-security/$f; Discord will not connect"
  fi
done

# 6. The web app on 7840 must be served from the pinned checkout. `cadet app
# start` or `restart` from the installed CLI (Fane itself has done it) serves
# the stock UI instead: no Tasks screen.
APP_PORT="${APP_PORT:-7840}"
app_pid="$(lsof -nP -tiTCP:"$APP_PORT" -sTCP:LISTEN 2>/dev/null | head -1)"
if [ -z "$app_pid" ]; then
  echo "Web app:         not running (start it from the checkout: CADET_ENVIRONMENT=production bun run cli/src/index.ts app restart)"
elif ps -o command= -p "$app_pid" | grep -qF "$PROD_DIR/cli/"; then
  echo "Web app:         served from the checkout (Tasks screen available)"
else
  problem "the web app on $APP_PORT is the stock one, without the Tasks screen. Fix: cd $PROD_DIR && CADET_ENVIRONMENT=production bun run cli/src/index.ts app restart"
fi

# 7. The `cadet` command should be the shim that runs the checkout's CLI.
# A stock launcher drifts from the checkout's version, cannot wake Fane once
# they differ, and its `app start` serves the stock web app.
cadet_bin="$(command -v cadet 2>/dev/null || true)"
if [ -z "$cadet_bin" ]; then
  echo "cadet command:   none on PATH (scripts/fane-setup.sh installs it)"
elif [ "$(python3 -c 'import os,sys;print(os.path.realpath(sys.argv[1]))' "$cadet_bin")" = "$PROD_DIR/scripts/fane-cadet-shim.sh" ]; then
  echo "cadet command:   runs the checkout's CLI"
else
  problem "the cadet command is a stock launcher, not the checkout's CLI. Fix: scripts/fane-setup.sh"
fi

# 8. Fane Tasks phone (fane-tasks-phone/): its server on 7850, published on
# the tailnet at :8443. Optional: only reported, never a problem when absent.
PHONE_PORT="${PHONE_PORT:-7850}"
if curl -s -m 3 "http://127.0.0.1:$PHONE_PORT/healthz" 2>/dev/null | grep -q '"ok":true'; then
  phone_pid="$(lsof -nP -tiTCP:"$PHONE_PORT" -sTCP:LISTEN 2>/dev/null | head -1)"
  phone_from="$(ps -o command= -p "$phone_pid" 2>/dev/null | awk '{print $2}' | xargs dirname 2>/dev/null)"
  echo "Tasks phone app: running from ${phone_from:-?} (tailnet port 8443)"
  case "$phone_from" in "$PROD_DIR"/*) ;; *)
    echo "                 (not the pinned checkout: edits in that folder go live at once. $PROD_DIR/fane-tasks-phone/install.sh moves it)" ;;
  esac
else
  echo "Tasks phone app: not running (fane-tasks-phone/install.sh starts it)"
fi

# 7. Is Fane awake?
if [ -f "$FANE_DIR/gateway.pid" ] && kill -0 "$(cat "$FANE_DIR/gateway.pid")" 2>/dev/null; then
  echo "Fane:            awake"
else
  echo "Fane:            asleep (after a reboot: scripts/fane-wake.sh)"
fi

if [ "$PROBLEMS" = 0 ]; then
  echo "Fane status: OK (on the Tasks fork)"
else
  echo "Fane status: NEEDS ATTENTION"
fi
exit "$PROBLEMS"
