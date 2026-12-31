#!/usr/bin/env bash
# Starts the daemon five minutes before CAPTURE_TIME (determinism.mts), so its timestamps read the same on every run.
# Its clock runs at a tenth of the speed: whole seconds then stay the same however long a step takes.
set -euo pipefail
TARGET=$(dirname "$0")/../../../packages/core-rs/target
DAEMON=$TARGET/release/mainframe-daemon
[ -x "$DAEMON" ] || DAEMON=$TARGET/debug/mainframe-daemon
LIB=$(ls /usr/lib/*/faketime/libfaketime.so.1)
exec env LD_PRELOAD="$LIB" FAKETIME='@2026-11-25 11:55:01 x0.1' FAKETIME_DONT_FAKE_MONOTONIC=1 \
  "$DAEMON" "$@"
