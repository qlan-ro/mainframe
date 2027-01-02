#!/usr/bin/env bash
# Two attempts with a time limit each. The second one uses Ubuntu's own mirror instead of Azure's.
set -euo pipefail
read -ra browsers <<< "$BROWSERS"
packages="$HOME/.cache/playwright-apt"
mkdir -p "$packages/partial"
echo "Dir::Cache::Archives \"$packages\";" | sudo tee /etc/apt/apt.conf.d/99playwright-cache > /dev/null

install() {
  # As root, because a time limit cannot stop an apt-get that Playwright started with sudo.
  sudo env "PATH=$PATH" timeout --kill-after=10 "$1" \
    node packages/e2e/node_modules/@playwright/test/cli.js install-deps "${browsers[@]}" &&
    timeout --kill-after=10 "$1" node packages/e2e/node_modules/@playwright/test/cli.js install "${browsers[@]}"
}

install "${FIRST_LIMIT:-180}" && exit
echo '::warning::The browsers did not install in time. Trying once more from another mirror.'
sudo grep -rl 'azure\.archive\.ubuntu\.com' /etc/apt | sudo xargs --no-run-if-empty sed -i 's/azure\.archive\.ubuntu\.com/archive.ubuntu.com/g'
# The first attempt may have been stopped between unpacking and configuring.
sudo dpkg --configure -a
install 420
