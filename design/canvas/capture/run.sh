#!/usr/bin/env bash
# Re-captures one area's product boards from the running app (mock mode), or only the boards named after it:
#   bash design/canvas/capture/run.sh shell
#   bash design/canvas/capture/run.sh shell Shell-Window Shell-States
#   bash design/canvas/capture/run.sh all
# CAPTURE_SKIP_BUILD=1 reuses the UI bundle of the previous run. See README.md.
# design-drift.yml runs the parts of `all` as separate jobs: `build`, `collect <dir> <area>…`, `assemble <dir>`.
set -euo pipefail
cd "$(dirname "$0")"
HERE=$PWD
AREA=${1:?usage: run.sh <area> [board …]}
shift
CAPTURE_SOURCE=$(node ../../tools/instances.mjs)
export CAPTURE_SOURCE
STAMP=../../../packages/ui/dist/.design-source
DAEMON=../../../packages/core-rs/target

# Ports of its own, so a capture never meets a dev app or an e2e run.
export MF_E2E_DAEMON_PORT=${MF_E2E_DAEMON_PORT:-31516}
export MF_E2E_PREVIEW_PORT=${MF_E2E_PREVIEW_PORT:-4399}
# The boards show the app with its account features, as a build with a Cloud address does. Nothing listens there.
export VITE_MAINFRAME_CLOUD_URL=http://127.0.0.1:4398
export TZ=UTC

same_source() {
  [ "$(node ../../tools/instances.mjs)" = "$CAPTURE_SOURCE" ] || { echo 'UI changed during capture' >&2; exit 1; }
}

build() {
  if [ -z "${MF_E2E_RUST_DAEMON_PATH:-}" ] && [ ! -x "$DAEMON/release/mainframe-daemon" ] && [ ! -x "$DAEMON/debug/mainframe-daemon" ]; then
    (cd ../../../packages/core-rs && cargo build --release --locked -p mainframe-daemon)
  fi
  pnpm --dir ../../.. run build:types
  VITE_DAEMON_PORT=$MF_E2E_DAEMON_PORT pnpm --dir ../../../packages/ui run build
  same_source
  echo "$CAPTURE_SOURCE" > "$STAMP"
}

# Every named area's state goes to the stage directory. One that fails does not stop the others.
collect() {
  local stage=$1 failed= name
  shift
  for name in "$@"; do
    CAPTURE_SKIP_BUILD=1 CAPTURE_STAGE=$stage bash run.sh "$name" || failed+=" $name"
  done
  [ -z "$failed" ] || { echo "Areas that failed:$failed" >&2; exit 1; }
}

assemble() {
  same_source
  mkdir -p .work
  cp "$1"/*.json .work/
  for recipe in areas/*.mts; do python3 build.py "$(basename "$recipe" .mts)"; done
  python3 ../foundations/build.py
  node ../../tools/instances.mjs --save .work/*.receipt.json
  node ../../tools/check.mjs
}

case $AREA in
  build) build; exit ;;
  collect) collect "$@"; exit ;;
  assemble) rm -rf .work; assemble "$1"; exit ;;
  all)
    [ "$#" = 0 ] || exit 2
    STAGE=$(mktemp -d)
    trap 'rm -rf "$STAGE"' EXIT
    build
    collect "$STAGE" $(cd areas && echo *.mts | sed 's/\.mts//g')
    [ -n "${CAPTURE_OUTPUT:-}" ] || assemble "$STAGE"
    exit
    ;;
esac
[ -f "areas/$AREA.mts" ] || { echo "no areas/$AREA.mts; areas: $(cd areas && echo *.mts | sed 's/\.mts//g')" >&2; exit 2; }

export E2E_MODE=mock
# The seeded repositories are made with git's own defaults, not this machine's config.
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_SYSTEM=/dev/null
export CAPTURE_AREA=$AREA
CAPTURE_BOARDS=$(IFS=,; echo "$*")
export CAPTURE_BOARDS
if [ "${CAPTURE_SKIP_BUILD:-0}" = 1 ]; then
  [ -f "$STAMP" ] && [ "$(cat "$STAMP")" = "$CAPTURE_SOURCE" ] || { echo 'Rebuild the capture UI first' >&2; exit 1; }
else
  build
fi
export MF_E2E_SKIP_BUILD=1
if [ -z "${MF_E2E_RUST_DAEMON_PATH:-}" ] && [ -x "$DAEMON/release/mainframe-daemon" ] && ls /usr/lib/*/faketime/libfaketime.so.1 > /dev/null 2>&1; then
  export MF_E2E_RUST_DAEMON_PATH=$HERE/daemon-at-capture-time.sh
fi

rm -rf .work
mkdir .work
pnpm --dir ../../../packages/e2e exec playwright test -c "$HERE/playwright.config.mts"
same_source
if [ -n "${CAPTURE_STAGE:-}" ]; then
  cp ".work/$AREA.json" "$CAPTURE_STAGE/"
  [ -n "${CAPTURE_OUTPUT:-}" ] || exit 0
fi
if [ -n "${CAPTURE_OUTPUT:-}" ]; then
  mkdir -p "$CAPTURE_OUTPUT"
  python3 build.py "$AREA" "$CAPTURE_OUTPUT"
  cp .work/*.png "$CAPTURE_OUTPUT/"
else
  python3 build.py "$AREA"
  node ../../tools/check.mjs
fi
