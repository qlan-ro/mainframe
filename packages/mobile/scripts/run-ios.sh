#!/usr/bin/env bash
#
# Launch the Mainframe iOS app in one of four modes. Run with --help for the
# differences between them.
#
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."

BOLD=$'\033[1m'; DIM=$'\033[2m'; YELLOW=$'\033[33m'; RESET=$'\033[0m'

die() { printf '%s\n' "$*" >&2; exit 1; }

usage() {
  cat <<EOF
${BOLD}Usage${RESET}  ./scripts/run-ios.sh <mode> [device-name] [-- <extra expo flags>]

${BOLD}Modes${RESET}
  go        Expo Go on the Simulator. JS only — no native build.
  sim       Development build on the Simulator.        (default)
  device    Development build on a USB-attached iPhone.
  release   Release build on a USB-attached iPhone.

                    runs on     fast refresh   JS comes from   signing       build
  go                simulator   yes            Metro (LAN)     none          instant
  sim               simulator   yes            Metro (LAN)     none          minutes*
  device            USB iPhone  yes            Metro (LAN)     development   minutes*
  release           USB iPhone  no             embedded        development   minutes*

  * first build only; later builds are incremental.

${BOLD}Examples${RESET}
  ./scripts/run-ios.sh sim
  ./scripts/run-ios.sh device "My iPhone"
  ./scripts/run-ios.sh release
  ./scripts/run-ios.sh sim -- --scheme mainframe
EOF
}

# Expo Go is a rented binary: it ignores app.json's entitlements and Info.plist,
# so anything this app needs from its own native config is silently absent.
warn_expo_go() {
  cat >&2 <<EOF
${YELLOW}Expo Go runs your JS inside Expo's prebuilt app, not the Mainframe binary.${RESET}
${DIM}Not available in this mode:
  · push notifications (expo-notifications dropped remote push in Expo Go)
  · the aps-environment entitlement and the local-network Info.plist keys,
    so daemon discovery over the LAN may prompt or fail
Use 'sim' for anything beyond a quick render check.${RESET}

EOF
}

banner() {
  printf '%s→ %s%s  %s\n\n' "$BOLD" "$1" "$RESET" "${DIM}$2${RESET}"
}

require_macos() {
  [[ "$(uname -s)" == Darwin ]] || die "iOS builds need macOS."
}

require_native_project() {
  [[ -d ios ]] || die "No ios/ directory. Run 'npx expo prebuild --platform ios' first."
}

main() {
  local mode="${1:-sim}"
  [[ "$mode" == "--help" || "$mode" == "-h" ]] && { usage; exit 0; }
  shift || true

  # An optional device name, then anything after `--` goes straight to expo.
  local device=""
  if [[ $# -gt 0 && "$1" != "--" ]]; then device="$1"; shift; fi
  [[ "${1:-}" == "--" ]] && shift

  case "$mode" in
    go)
      require_macos
      pnpm prepare:embed
      warn_expo_go
      banner "Expo Go · Simulator" "JS from Metro, no native build"
      exec npx expo start --go --ios "$@"
      ;;
    sim)
      require_macos; require_native_project
      pnpm prepare:embed
      banner "Development build · Simulator" "JS from Metro, Fast Refresh on"
      exec npx expo run:ios "$@"
      ;;
    device)
      require_macos; require_native_project
      pnpm prepare:embed
      banner "Development build · USB device" \
        "JS from Metro over your LAN — keep the phone on the same Wi-Fi"
      if [[ -n "$device" ]]; then
        exec npx expo run:ios --device "$device" "$@"
      fi
      exec npx expo run:ios --device "$@"
      ;;
    release)
      require_macos; require_native_project
      pnpm prepare:embed
      banner "Release build · USB device" \
        "JS embedded in the binary — no Metro, no Fast Refresh, no dev menu"
      printf '%s\n\n' "${DIM}Needs a signing team on the Xcode target; automatic signing is fine.${RESET}"
      if [[ -n "$device" ]]; then
        exec npx expo run:ios --device "$device" --configuration Release --no-bundler "$@"
      fi
      exec npx expo run:ios --device --configuration Release --no-bundler "$@"
      ;;
    *)
      usage >&2
      die $'\nUnknown mode: '"$mode"
      ;;
  esac
}

main "$@"
