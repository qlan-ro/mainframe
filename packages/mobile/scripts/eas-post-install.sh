#!/usr/bin/env bash
set -euo pipefail

if [[ "${EAS_BUILD_PLATFORM:-}" == ios ]] && ! command -v cmake >/dev/null; then
  echo "The iOS shared transcript requires CMake on PATH to build the static-server pod. See packages/mobile/README.md." >&2
  exit 1
fi

exec bash "$(dirname "$0")/prepare-transcript-embed.sh"
