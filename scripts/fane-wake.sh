#!/usr/bin/env bash
# Starts Fane (production) and its web app from the pinned checkout.
# Use it after a reboot, in place of `cadet wake`: the installed `cadet` can be
# older than the checkout and then cannot start it (0.14.1 cannot start 0.14.2),
# and its `app start` serves the stock web app without the Tasks screen.
#
#   scripts/fane-wake.sh
set -euo pipefail
PROD_DIR="${PROD_DIR:-$HOME/Developer/VSCode/cadet-fane-prod}"
HERE="$(cd "$(dirname "$0")" && pwd)"
(cd "$PROD_DIR" && CADET_ENVIRONMENT=production bun run cli/src/index.ts wake)
(cd "$PROD_DIR" && CADET_ENVIRONMENT=production bun run cli/src/index.ts app restart)
"$HERE/fane-status.sh"
