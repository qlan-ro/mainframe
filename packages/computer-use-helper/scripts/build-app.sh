#!/usr/bin/env bash
# Builds the helper as an app and prints its path. Never opens it.
#
#   build-app.sh --release      the app Mainframe ships
#   build-app.sh --development  its own bundle ID, and accepts a daemon nobody signed
#
# SIGN_IDENTITY: the identity to sign with. Without one the app is signed ad hoc, and macOS forgets
#                its permissions at every build.
# PROFILE:       the app's Developer ID provisioning profile. It opens the keychain group "Always
#                allow" is kept in; without it a release doesn't offer that.
# VERSION:       the version it reports, 0.0.0 by default.
# ARCHS:         "arm64 x86_64" for both, this Mac's own by default.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

case "${1:-}" in
  --release) kind=release name="Mainframe Computer Use" bundle_id=ro.qlan.mainframe.computer-helper any_daemon=0 ;;
  --development) kind=development name="Mainframe Computer Use Dev" bundle_id=ro.qlan.mainframe.computer-helper.dev any_daemon=1 ;;
  *) echo "usage: $0 --release | --development" >&2; exit 2 ;;
esac
version="${VERSION:-0.0.0}"
[[ "$version" =~ ^[0-9]+(\.[0-9]+){0,2}$ ]] || { echo "VERSION must be numbers and dots" >&2; exit 2; }

# A folder for each kind, so a release can't pick up what a development build compiled.
build=(swift build --configuration release --product ComputerHelper --scratch-path ".build/$kind")
for arch in ${ARCHS:-}; do build+=(--arch "$arch"); done
export HELPER_BUILD_ACCEPTS_ANY_DAEMON="$any_daemon"
"${build[@]}" >&2
binary="$("${build[@]}" --show-bin-path)/ComputerHelper"

app="build/$kind/$name.app"
rm -rf "$app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
cp "$binary" "$app/Contents/MacOS/ComputerHelper"
cp ../app-tauri/src-tauri/icons/icon.icns "$app/Contents/Resources/icon.icns"
sed -e "s/@NAME@/$name/" -e "s/@BUNDLE_ID@/$bundle_id/" -e "s/@VERSION@/$version/" \
  Resources/Info.plist > "$app/Contents/Info.plist"
plutil -lint -s "$app/Contents/Info.plist"

entitlements="build/$kind/helper.entitlements"
cp Resources/helper.entitlements "$entitlements"
if [[ -n "${PROFILE:-}" ]]; then
  cp "$PROFILE" "$app/Contents/embedded.provisionprofile"
  security cms -D -i "$PROFILE" > "build/$kind/profile.plist"
  team="$(/usr/libexec/PlistBuddy -c 'Print :TeamIdentifier:0' "build/$kind/profile.plist")"
  /usr/libexec/PlistBuddy \
    -c "Add :com.apple.application-identifier string $team.$bundle_id" \
    -c "Add :com.apple.developer.team-identifier string $team" \
    -c "Add :keychain-access-groups array" \
    -c "Add :keychain-access-groups:0 string $team.$bundle_id" "$entitlements"
elif [[ "$kind" == release ]]; then
  echo "No PROFILE: this build doesn't offer \"Always allow this app\"." >&2
fi

identity="${SIGN_IDENTITY:--}"
sign=(codesign --force --options runtime --entitlements "$entitlements" --sign "$identity")
[[ "$identity" == "Developer ID"* ]] && sign+=(--timestamp)
"${sign[@]}" "$app" >&2
codesign --verify --strict "$app"
echo "$PWD/$app"
