#!/usr/bin/env bash
# Runs the daemon's real client against the helper's real server, session and socket, with a fake
# engine. Shows nothing on the screen. RUNNER may name a command to run cargo through.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

swift build --product FakeHelperServer >&2
FAKE_HELPER_SERVER="$(swift build --product FakeHelperServer --show-bin-path)/FakeHelperServer"
export FAKE_HELPER_SERVER
# rustup picks the daemon's toolchain by the folder.
cd ../core-rs
read -ra runner <<< "${RUNNER:-}"
CARGO_INCREMENTAL=0 "${runner[@]+"${runner[@]}"}" \
  cargo test -j 4 -p mainframe-computer --test swift_helper -- --ignored
