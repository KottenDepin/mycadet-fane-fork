#!/usr/bin/env bash
# Starts Fane Tasks phone with the Mac (launchd) from this checkout, and
# publishes it on the tailnet at https://<this mac>.ts.net:8443.
# Needs the state folder set up first (README.md, "Setup").
#
#   fane-tasks-phone/install.sh          # install or move to this checkout
#   fane-tasks-phone/install.sh remove   # stop it and take it off the tailnet
set -euo pipefail

LABEL="com.fane.tasks-phone"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
HERE="$(cd "$(dirname "$0")" && pwd -P)"
STATE="${FANE_TASKS_PHONE_STATE:-$HOME/.local/share/fane-tasks-phone}"
TS="${TAILSCALE:-/Applications/Tailscale.app/Contents/MacOS/Tailscale}"
BUN="$(command -v bun)"
PORT="$(python3 -c "import json,sys;print(json.load(open(sys.argv[1]))['port'])" "$STATE/config.json")"

launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null || true
if [ "${1:-}" = "remove" ]; then
  rm -f "$PLIST"
  "$TS" serve --https=8443 off || true
  echo "Removed."
  exit 0
fi

[ -f "$STATE/credential.json" ] || { echo "No credential in $STATE (see README.md)" >&2; exit 1; }

cat > "$PLIST" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array><string>$BUN</string><string>$HERE/server.ts</string></array>
  <key>EnvironmentVariables</key>
  <dict><key>FANE_TASKS_PHONE_STATE</key><string>$STATE</string></dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>10</integer>
  <key>StandardOutPath</key><string>$HOME/Library/Logs/fane-tasks-phone.log</string>
  <key>StandardErrorPath</key><string>$HOME/Library/Logs/fane-tasks-phone.log</string>
</dict>
</plist>
PLIST
launchctl bootstrap "gui/$(id -u)" "$PLIST"
"$TS" serve --bg --https=8443 "$PORT" >/dev/null
echo "Running from $HERE on 127.0.0.1:$PORT, published on the tailnet at port 8443."
