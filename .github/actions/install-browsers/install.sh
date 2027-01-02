#!/usr/bin/env bash
# Downloads with a time limit, once more from Ubuntu's own mirror instead of Azure's if that fails, and then installs.
# Only downloads are limited: stopping an installation would leave dpkg locked and half done.
set -euo pipefail
read -ra browsers <<< "$BROWSERS"
packages="$HOME/.cache/playwright-apt"
mkdir -p "$packages/partial"
echo "Dir::Cache::Archives \"$packages\";" | sudo tee /etc/apt/apt.conf.d/99playwright-cache > /dev/null
download_only=$(mktemp)
echo 'APT::Get::Download-Only "true";' > "$download_only"
playwright=(node packages/e2e/node_modules/@playwright/test/cli.js)

download() {
  # As root, because a time limit cannot stop an apt-get that Playwright started with sudo.
  sudo env "PATH=$PATH" "APT_CONFIG=$download_only" timeout --kill-after=10 "$1" "${playwright[@]}" install-deps "${browsers[@]}" &&
    timeout --kill-after=10 "$1" "${playwright[@]}" install "${browsers[@]}"
}

if ! download "${FIRST_LIMIT:-180}"; then
  echo '::warning::The browsers did not download in time. Trying once more from another mirror.'
  sudo find /etc/apt -type f -exec sed -i 's/azure\.archive\.ubuntu\.com/archive.ubuntu.com/g' {} +
  # A stopped apt-get may need a moment to let go of its lock.
  while pgrep -x apt-get > /dev/null; do sleep 1; done
  download 420
fi

# Playwright would ask the mirror again, without a limit. This apt-get uses only what is here.
offline=$(mktemp -d)
printf '#!/bin/sh\n[ "$1" = update ] || exec /usr/bin/apt-get --no-download "$@"\n' > "$offline/apt-get"
chmod 755 "$offline" "$offline/apt-get"
sudo env "PATH=$offline:$PATH" "${playwright[@]}" install-deps "${browsers[@]}"
