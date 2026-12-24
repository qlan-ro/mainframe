#!/usr/bin/env bash
# Runs a local image with 1 CPU and 1 GB under the load of 100 people. Takes about a minute.
# Usage: deploy/cloud/load-check.sh IMAGE   (LOAD_IDLE_LINKS, LOAD_BUSY_LINKS and LOAD_SECONDS adjust it)
# LOAD_LOOPS=intervals polls like an app that ignores the project revisions.
set -euo pipefail

image="${1:?usage: load-check.sh IMAGE}"
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
port="${LOAD_PORT:-18080}"
name="mainframe-cloud-load-$$"
data="$(mktemp -d)"
sampler=""

cleanup() {
  if [ -n "$sampler" ]; then kill "$sampler" 2>/dev/null || true; fi
  docker rm -f "$name" >/dev/null 2>&1 || true
  rm -rf "$data"
}
trap cleanup EXIT

(cd "$root/packages/core-rs" && cargo build --quiet --release -p mainframe-cloud --example cloud_load)
load="$root/packages/core-rs/target/release/examples/cloud_load"
mkdir "$data/db"
"$load" seed "$data/db/cloud.db" "$data/tokens"

docker run -d --name "$name" --cpus 1 --memory 1g --memory-swap 1g --read-only --tmpfs /tmp \
  --cap-drop ALL --security-opt no-new-privileges --ulimit nofile=16384 \
  --user "$(id -u):$(id -g)" -v "$data/db:/data" -p "127.0.0.1:$port:8080" \
  -e MAINFRAME_CLOUD_PUBLIC_URL="http://127.0.0.1:$port" \
  -e MAINFRAME_CLOUD_ORIGINS=tauri://localhost \
  -e MAINFRAME_CLOUD_GITHUB_CLIENT_ID=loadcheck \
  -e MAINFRAME_CLOUD_TRUSTED_PROXIES=192.0.2.1 "$image" >/dev/null
for _ in $(seq 50); do
  docker exec "$name" mainframe-cloud health >/dev/null 2>&1 && break
  sleep 0.2
done

resident() { docker exec "$name" awk '/^VmRSS|^VmHWM/ {printf "%s %.1f MiB  ", $1, $2 / 1024}' /proc/1/status; }
echo "memory at start:  $(resident)"
(while sleep 3; do docker stats --no-stream --format '{{.CPUPerc}} {{.MemUsage}}' "$name" 2>/dev/null; done) >"$data/stats" &
sampler=$!
"$load" run "http://127.0.0.1:$port" "$data/tokens"
kill "$sampler" 2>/dev/null || true
sampler=""
echo "memory at end:    $(resident)"
echo "container samples (CPU, memory with file cache):"
sort -n "$data/stats" | awk '{line[NR]=$0} END {print "  median " line[int((NR + 1) / 2)]; print "  most   " line[NR]}'
docker stop -t 30 "$name" >/dev/null
echo "exit code after stop: $(docker inspect -f '{{.State.ExitCode}}' "$name")"
