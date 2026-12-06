#!/usr/bin/env bash
set -euo pipefail

if [[ "${EXPO_PUBLIC_TRANSCRIPT_EMBED:-}" == 1 && "${EAS_BUILD_PLATFORM:-}" == ios ]] && ! command -v cmake >/dev/null; then
  echo "The iOS shared transcript requires CMake on PATH to build the static-server pod. See packages/mobile/README.md." >&2
  exit 1
fi

cd "$(dirname "$0")/../../.."
pnpm build:types

if [[ "${EXPO_PUBLIC_TRANSCRIPT_EMBED:-}" == 1 ]]; then
  pnpm --filter @qlan-ro/mainframe-ui build:embed
  revision="${EAS_BUILD_GIT_COMMIT_HASH:-}"
  if [[ -z "$revision" ]]; then
    revision="$(git rev-parse HEAD 2>/dev/null || echo unknown)"
  fi
  python3 packages/mobile/scripts/pin-transcript-embed.py packages/ui/dist/transcript-embed "$revision"
fi
