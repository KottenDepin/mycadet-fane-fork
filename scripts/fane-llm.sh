#!/usr/bin/env bash
# Switches Fane between model providers in one step.
#
#   scripts/fane-llm.sh                     # says which preset Fane is on
#   scripts/fane-llm.sh mistral             # shows what would change
#   scripts/fane-llm.sh mistral --go        # does it
#   scripts/fane-llm.sh anthropic --go      # and back
#
# Run it from your own terminal, never through Fane (its shell dies when it
# sleeps). How it works and what a preset holds: docs/plans/fane-llm-switch.md.
#
# Every call site, schedule and pinned conversation names one of four
# profiles (balanced, sonnet-long, quality-optimized, cost-optimized). A
# preset (scripts/fane-llm/presets.json) says which model sits behind each
# of them, the default connection, and the few call sites that change
# profile between providers. Nothing else in the config is touched.
# --go: copies config.json to the backups folder, puts Fane to sleep, writes
# the preset, wakes Fane.
set -euo pipefail
FANE_DIR="${FANE_DIR:-$HOME/.local/share/cadet/assistants/Fane-Cadet}"
CADET="${CADET:-$HOME/.bun/bin/cadet}"
BACKUPS="${BACKUPS:-$HOME/.local/share/cadet/backups}"
HERE="$(cd "$(dirname "$0")" && pwd)"
CONFIG="$FANE_DIR/workspace/config.json"
PRESETS="$HERE/fane-llm/presets.json"

PRESET=""; GO=0
for arg in "$@"; do
  case "$arg" in
    --go) GO=1 ;;
    -*) echo "Unknown option: $arg" >&2; exit 2 ;;
    *) PRESET="$arg" ;;
  esac
done

# mode: status | plan | apply. Prints what differs; apply also writes.
patch() {
  python3 - "$CONFIG" "$PRESETS" "$1" "$PRESET" <<'PY'
import json, sys
config_path, presets_path, mode, name = sys.argv[1:5]
config = json.load(open(config_path))
presets = json.load(open(presets_path))
llm = config["llm"]

def diff(preset):
    out = []
    if llm.get("default") != preset["default"]:
        out.append(f"default connection: {llm.get('default', {}).get('provider_connection')} -> {preset['default']['provider_connection']}")
    for prof, want in preset["profiles"].items():
        have = llm["profiles"].get(prof)
        if have != want:
            show = lambda p: "built-in default" if p is None else f"{p['model']} ({p['contextWindow']['maxInputTokens'] // 1000}k)"
            out.append(f"{prof}: {show(have)} -> {show(want)}")
    for price in preset.get("pricing", []):
        if price not in llm.get("pricingOverrides", []):
            out.append(f"price line added: {price['modelPattern']}")
    moved = {}
    for site, prof in preset.get("callSites", {}).items():
        have = llm.get("callSites", {}).get(site, {}).get("profile")
        if have != prof:
            moved.setdefault(f"{have} -> {prof}", []).append(site)
    for change, sites in moved.items():
        out.append(f"{len(sites)} call sites {change}: {', '.join(sites)}")
    return out

if mode == "status":
    on = [n for n, p in presets.items() if not diff(p)]
    print("Fane is on: " + (", ".join(on) if on else "no preset exactly (edited by hand?)"))
    for prof in next(iter(presets.values()))["profiles"]:
        have = llm["profiles"].get(prof)
        print(f"  {prof}: " + ("built-in default" if have is None else f"{have['model']} via {have['provider_connection']}"))
    sys.exit(0)

if name not in presets:
    sys.exit(f"Unknown preset '{name}'. Known: {', '.join(presets)}")
preset = presets[name]
changes = diff(preset)
if not changes:
    print(f"Fane is already on '{name}'.")
    sys.exit(3)
print("\n".join(changes))
if mode == "apply":
    llm["default"] = preset["default"]
    for prof, want in preset["profiles"].items():
        if want is None:
            llm["profiles"].pop(prof, None)
        else:
            llm["profiles"][prof] = want
    for price in preset.get("pricing", []):
        if price not in llm.setdefault("pricingOverrides", []):
            llm["pricingOverrides"].append(price)
    for site, prof in preset.get("callSites", {}).items():
        if prof not in llm["profiles"] and prof != "cost-optimized":
            sys.exit(f"Profile '{prof}' (for {site}) is not in the config.")
        llm.setdefault("callSites", {})[site] = {"profile": prof}
    with open(config_path, "w") as f:
        json.dump(config, f, indent=2, ensure_ascii=False)
        f.write("\n")
PY
}

if [ -z "$PRESET" ]; then patch status; exit 0; fi
if [ "$GO" = 0 ]; then
  patch plan || [ $? = 3 ]
  echo "Plan only. Run again with --go to switch."
  exit 0
fi
patch plan >/dev/null || { [ $? = 3 ] && { echo "Fane is already on '$PRESET'."; exit 0; }; exit 1; }
copy="$BACKUPS/config-before-llm-$PRESET-$(date +%Y%m%d-%H%M%S).json"
cp -p "$CONFIG" "$copy"
echo "Backup: $copy"
"$CADET" sleep || echo "(sleep reported an error; continuing)"
patch apply
"$CADET" wake || { echo "STOPPED: wake failed. Put $copy back as $CONFIG and run: cadet wake" >&2; exit 1; }
patch status
