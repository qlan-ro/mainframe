#!/usr/bin/env bash
set -euo pipefail

app_path=${1:?Usage: check-ios-launch.sh <simulator .app path> <booted simulator UDID>}
device=${2:?A booted simulator UDID is required}
bundle_id=$(/usr/libexec/PlistBuddy -c 'Print CFBundleIdentifier' "$app_path/Info.plist")

xcrun simctl install "$device" "$app_path"
launch=$(xcrun simctl launch --terminate-running-process "$device" "$bundle_id")
printf '%s\n' "$launch"
app_pid=${launch##*: }
[[ "$app_pid" =~ ^[0-9]+$ ]] || { echo 'No application PID returned' >&2; exit 1; }

sleep 10
processes=$(xcrun simctl spawn "$device" launchctl list)
if ! awk -v pid="$app_pid" -v bundle="$bundle_id" \
  '$1 == pid && index($0, bundle) { found = 1 } END { exit !found }' <<< "$processes"; then
  echo "$bundle_id exited within 10 seconds of launch" >&2
  exit 1
fi

echo "$bundle_id is still running after 10 seconds; inspect its screen before upload."
