#!/usr/bin/env bash
# Starts the daemon five minutes before CAPTURE_TIME (determinism.mts), so its timestamps read the same on every run.
set -euo pipefail
LIB=$(ls /usr/lib/*/faketime/libfaketime.so.1)
exec env LD_PRELOAD="$LIB" FAKETIME='@2026-11-25 11:55:01' FAKETIME_DONT_FAKE_MONOTONIC=1 \
  "$(dirname "$0")/../../../packages/core-rs/target/release/mainframe-daemon" "$@"
