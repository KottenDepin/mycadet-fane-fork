#!/usr/bin/env bash
# The `cadet` command on this Mac, once scripts/fane-setup.sh has installed it.
# It runs the CLI of Fane's pinned checkout, so the launcher is always the same
# version as the code Fane runs (a stock 0.14.1 launcher cannot start 0.14.2).
#
#   cadet wake | sleep | ps | app ... | pair | ...   the checkout's CLI
#   cadet upgrade                                    refused: see scripts/fane-upgrade.sh
set -euo pipefail
PROD_DIR="${FANE_PROD_DIR:-$HOME/Developer/VSCode/cadet-fane-prod}"
BUN="${BUN:-$HOME/.bun/bin/bun}"
case "${1:-}" in
  upgrade|update)
    echo "Not on this Mac: Fane runs the owner's fork, and a stock upgrade would" >&2
    echo "silently replace it. Cadet releases come in through the fork:" >&2
    echo "  scripts/fane-upgrade.sh vX.Y.Z   (in ~/Developer/VSCode/mycadet-fane-fork)" >&2
    exit 1 ;;
esac
cd "$PROD_DIR"
CADET_ENVIRONMENT="${CADET_ENVIRONMENT:-production}" exec "$BUN" run cli/src/index.ts "$@"
