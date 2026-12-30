#!/usr/bin/env bash
# Stops a public release that would contain a Mainframe Cloud address before Cloud is ready.
set -euo pipefail

set_names=()
for name in VITE_MAINFRAME_CLOUD_URL VITE_MAINFRAME_WORKER_DOMAIN \
  EXPO_PUBLIC_MAINFRAME_CLOUD_URL EXPO_PUBLIC_MAINFRAME_WORKER_DOMAIN; do
  [ -z "${!name:-}" ] || set_names+=("$name")
done

if [ ${#set_names[@]} -eq 0 ]; then
  echo "No Cloud address is set. This release has no Mainframe Cloud features."
elif [ "${MAINFRAME_CLOUD_RELEASE_READY:-}" = true ]; then
  echo "Cloud is released. This release uses: ${set_names[*]}"
else
  echo "::error::These repository variables would put a Cloud address into a public release: ${set_names[*]}." \
    "Remove them, or set the repository variable MAINFRAME_CLOUD_RELEASE_READY to true if they name the production server."
  exit 1
fi
