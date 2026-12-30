#!/usr/bin/env bash
# Starts an image the way the Compose file does, then checks health, backup and a clean stop.
# Usage: deploy/cloud/smoke.sh IMAGE
set -euo pipefail

image="${1:?usage: smoke.sh IMAGE}"
name="mainframe-cloud-smoke-$$"
trap 'docker rm -fv "$name" >/dev/null 2>&1 || true' EXIT

docker run -d --name "$name" --read-only --tmpfs /tmp --cap-drop ALL \
  --security-opt no-new-privileges \
  -e MAINFRAME_CLOUD_PUBLIC_URL=https://cloud.example.com \
  -e MAINFRAME_CLOUD_ORIGINS=tauri://localhost \
  -e MAINFRAME_CLOUD_GITHUB_CLIENT_ID=smoke \
  -e MAINFRAME_CLOUD_TRUSTED_PROXIES=192.0.2.1 "$image" >/dev/null

status=starting
for _ in $(seq 60); do
  status="$(docker inspect -f '{{.State.Health.Status}}' "$name")"
  [ "$status" = starting ] || break
  sleep 0.5
done
if [ "$status" != healthy ]; then
  echo "container is $status" >&2
  docker logs "$name" >&2
  exit 1
fi

docker exec "$name" mainframe-cloud backup
[ "$(docker exec "$name" id -u)" != 0 ] || { echo "runs as root" >&2; exit 1; }
docker stop -t 30 "$name" >/dev/null
code="$(docker inspect -f '{{.State.ExitCode}}' "$name")"
[ "$code" = 0 ] || { echo "exit code $code" >&2; docker logs "$name" >&2; exit 1; }
echo "healthy, backed up and stopped cleanly"
