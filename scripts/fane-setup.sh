#!/usr/bin/env bash
# Sets this Mac up so every piece of Fane runs from the pinned checkout.
# Safe to run again; it only fixes what is not already in place.
#
#   scripts/fane-setup.sh
#
#   1. `cadet` (and `mycadet`) in ~/.bun/bin become the shim that runs the
#      checkout's CLI. The stock links are kept next to them as *.stock.
#   2. The Tasks phone app runs from the checkout, not from a working copy.
set -euo pipefail
PROD_DIR="${PROD_DIR:-$HOME/Developer/VSCode/cadet-fane-prod}"
BIN="${BIN_DIR:-$HOME/.bun/bin}"
SHIM="$PROD_DIR/scripts/fane-cadet-shim.sh"
[ -x "$SHIM" ] || { echo "The checkout has no shim yet: deploy a commit that has scripts/fane-cadet-shim.sh first." >&2; exit 1; }

for name in cadet mycadet; do
  link="$BIN/$name"
  if [ "$(readlink "$link" 2>/dev/null || true)" = "$SHIM" ]; then
    echo "$name: already the checkout's CLI"
    continue
  fi
  if [ -e "$link" ] || [ -L "$link" ]; then mv -f "$link" "$link.stock"; fi
  ln -s "$SHIM" "$link"
  echo "$name: now runs the checkout's CLI (stock launcher kept as $link.stock)"
done

if launchctl print "gui/$(id -u)/com.fane.tasks-phone" 2>/dev/null | grep -qF "$PROD_DIR/"; then
  echo "Tasks phone app: already runs from the checkout"
elif [ -f "$HOME/Library/LaunchAgents/com.fane.tasks-phone.plist" ]; then
  "$PROD_DIR/fane-tasks-phone/install.sh"
else
  echo "Tasks phone app: not installed (fane-tasks-phone/README.md)"
fi
