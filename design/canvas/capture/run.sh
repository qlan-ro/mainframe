#!/usr/bin/env bash
# Re-captures one area's product boards from the running app (mock mode), or only the boards named after it:
#   bash design/canvas/capture/run.sh shell
#   bash design/canvas/capture/run.sh shell Shell-Window Shell-States
# CAPTURE_SKIP_BUILD=1 reuses the UI bundle of the previous run. See README.md.
set -euo pipefail
cd "$(dirname "$0")"
HERE=$PWD
AREA=${1:?usage: run.sh <area> [board …]}
shift
CAPTURE_SOURCE=$(node ../../tools/instances.mjs)
export CAPTURE_SOURCE
if [ "$AREA" = all ]; then
  [ "$#" = 0 ] || exit 2
  STAGE=$(mktemp -d)
  trap 'rm -rf "$STAGE"' EXIT
  unset CAPTURE_SKIP_BUILD MF_E2E_SKIP_BUILD
  FAILED=
  for recipe in areas/*.mts; do
    name=$(basename "$recipe" .mts)
    CAPTURE_OUTPUT="${CAPTURE_OUTPUT:-$STAGE}" bash run.sh "$name" || { FAILED+=" $name"; continue; }
    cp ".work/$name.json" "$STAGE/"
    export CAPTURE_SKIP_BUILD=1
  done
  [ -z "$FAILED" ] || { echo "Areas that failed:$FAILED" >&2; exit 1; }
  [ "$(node ../../tools/instances.mjs)" = "$CAPTURE_SOURCE" ] || { echo "UI changed during capture" >&2; exit 1; }
  if [ -z "${CAPTURE_OUTPUT:-}" ]; then
    cp "$STAGE"/*.json .work/
    for recipe in areas/*.mts; do python3 build.py "$(basename "$recipe" .mts)"; done
    python3 ../foundations/build.py
    node ../../tools/instances.mjs --save .work/*.receipt.json
    node ../../tools/check.mjs
  fi
  exit
fi
[ -f "areas/$AREA.mts" ] || { echo "no areas/$AREA.mts; areas: $(cd areas && echo *.mts | sed 's/\.mts//g')" >&2; exit 2; }

# Ports of its own, so a capture never meets a dev app or an e2e run.
export MF_E2E_DAEMON_PORT=${MF_E2E_DAEMON_PORT:-31516}
export MF_E2E_PREVIEW_PORT=${MF_E2E_PREVIEW_PORT:-4399}
# The boards show the app with its account features, as a build with a Cloud address does. Nothing listens there.
export VITE_MAINFRAME_CLOUD_URL=http://127.0.0.1:4398
export E2E_MODE=mock
export TZ=UTC
# The seeded repositories are made with git's own defaults, not this machine's config.
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_SYSTEM=/dev/null
export CAPTURE_AREA=$AREA
CAPTURE_BOARDS=$(IFS=,; echo "$*")
export CAPTURE_BOARDS
STAMP=../../../packages/ui/dist/.design-source
if [ "${CAPTURE_SKIP_BUILD:-0}" = 1 ]; then
  [ -f "$STAMP" ] && [ "$(cat "$STAMP")" = "$CAPTURE_SOURCE" ] || { echo 'Rebuild the capture UI first' >&2; exit 1; }
  export MF_E2E_SKIP_BUILD=1
else
  unset MF_E2E_SKIP_BUILD
  pnpm --dir ../../.. run build:types
fi

rm -rf .work
mkdir .work
pnpm --dir ../../../packages/e2e exec playwright test -c "$HERE/playwright.config.mts"
[ "$(node ../../tools/instances.mjs)" = "$CAPTURE_SOURCE" ] || { echo 'UI changed during capture' >&2; exit 1; }
echo "$CAPTURE_SOURCE" > "$STAMP"
if [ -n "${CAPTURE_OUTPUT:-}" ]; then
  mkdir -p "$CAPTURE_OUTPUT"
  python3 build.py "$AREA" "$CAPTURE_OUTPUT"
  cp .work/*.png "$CAPTURE_OUTPUT/"
else
  python3 build.py "$AREA"
  node ../../tools/check.mjs
fi
