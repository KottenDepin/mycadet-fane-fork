#!/usr/bin/env bash
# Sets this Mac up so every piece of Fane runs from the pinned checkout.
# Safe to run again; it only fixes what is not already in place.
#
#   scripts/fane-setup.sh
#
#   1. `cadet` (and `mycadet`) in ~/.bun/bin become the shim that runs the
#      checkout's CLI. The stock links are kept next to them as *.stock.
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

