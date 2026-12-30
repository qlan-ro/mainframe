set -eu
umask 077

say() { printf '%s\n' "$*"; }
fail() { say "fail $1"; exit 3; }

# A project worker has its own folder and home beside the personal worker's.
ROOT="$HOME/.mainframe-personal-worker"
WORKER_HOME="$HOME"
UNIT_PREFIX=mainframe-personal-worker
if [ "${1:-}" = project ]; then
  case "${2:-}" in ''|*[!0-9a-f]*) fail bad-args ;; esac
  [ ! -L "$HOME/.mainframe-project-workers" ] || fail unsafe-root
  ROOT="$HOME/.mainframe-project-workers/$2"
  WORKER_HOME="$ROOT/home"
  UNIT_PREFIX="mainframe-project-worker-$2"
  shift 2
fi

check_version() { case "$1" in ''|*[!0-9A-Za-z.+-]*) fail bad-args ;; esac; }
check_hex() { case "$1" in *[!0-9a-f]*) fail bad-args ;; esac; [ "${#1}" -eq 64 ] || fail bad-args; }
check_id() { case "$1" in ''|*[!0-9A-Za-z_-]*) fail bad-args ;; esac; }
check_port() { case "$1" in ''|*[!0-9]*) fail bad-args ;; esac; [ "$1" -ge 1024 ] && [ "$1" -le 65535 ] || fail bad-args; }

sha256_of() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1" | cut -d' ' -f1
  else shasum -a 256 "$1" | cut -d' ' -f1; fi
}

prepare() {
  [ "$#" -eq 1 ] || fail bad-args
  check_version "$1"
  [ "$(id -u)" != 0 ] || fail root-login
  [ "$(uname -s)" = Linux ] || fail unsupported-host
  case "$(uname -m)" in
    x86_64|amd64) arch=x64 ;;
    aarch64|arm64) arch=arm64 ;;
    *) fail unsupported-host ;;
  esac
  [ ! -L "$ROOT" ] || fail unsafe-root
  mkdir -p "$ROOT/releases" "$ROOT/incoming" "$ROOT/data" "$ROOT/run" "$ROOT/logs"
  chmod 700 "$ROOT" "$ROOT/releases" "$ROOT/incoming" "$ROOT/data" "$ROOT/run" "$ROOT/logs"
  [ "$WORKER_HOME" = "$HOME" ] || { mkdir -p "$WORKER_HOME"; chmod 700 "$WORKER_HOME"; }
  if [ -f "$ROOT/releases/$1/.complete" ]; then say "ok $arch installed"
  elif [ -e "$ROOT/releases/$1" ]; then fail incomplete-release
  else say "ok $arch missing"; fi
}

install_release() {
  [ "$#" -eq 3 ] || fail bad-args
  check_version "$1"; check_hex "$2"; check_hex "$3"
  dest="$ROOT/releases/$1"
  upload="$ROOT/incoming/$3.tar.gz"
  stage="$ROOT/releases/.stage-$3"
  [ -f "$upload" ] || fail missing-upload
  if [ "$(sha256_of "$upload")" != "$2" ]; then rm -f "$upload"; fail digest-mismatch; fi
  if [ -f "$dest/.complete" ]; then rm -f "$upload"; say "ok installed"; return 0; fi
  [ ! -e "$dest" ] || fail incomplete-release
  rm -rf "$stage"
  mkdir "$stage"
  if ! tar -xzf "$upload" -C "$stage" --strip-components=1 --no-same-owner; then
    rm -rf "$stage" "$upload"; fail bad-archive
  fi
  rm -f "$upload"
  [ -f "$stage/bin/mainframe-daemon" ] || { rm -rf "$stage"; fail bad-archive; }
  chmod 700 "$stage/bin/mainframe-daemon"
  if [ -f "$stage/bin/mainframe-worker-gateway" ]; then chmod 700 "$stage/bin/mainframe-worker-gateway"; fi
  # An older glibc or a missing library keeps the binary from starting at all.
  if ! (cd "$stage" && env -i HOME="$WORKER_HOME" PATH=/usr/bin:/bin bin/mainframe-daemon --version) >/dev/null 2>&1
  then rm -rf "$stage"; fail cannot-run; fi
  : > "$stage/.complete"
  mv "$stage" "$dest" 2>/dev/null || { rm -rf "$stage"; fail incomplete-release; }
  [ -f "$dest/.complete" ] || fail incomplete-release
  say "ok installed"
}

# running_pid <pid file> <binary>
running_pid() {
  [ -f "$ROOT/run/$1.pid" ] || return 1
  rp=$(cat "$ROOT/run/$1.pid")
  case "$rp" in ''|*[!0-9]*) return 1 ;; esac
  exe=$(readlink "/proc/$rp/exe" 2>/dev/null) || return 1
  exe=${exe% (deleted)}
  case "$exe" in "$ROOT"/releases/*/bin/"$2") say "$rp" ;; *) return 1 ;; esac
}

running_release() {
  rel=$(readlink "/proc/$1/exe") || return 1
  rel=${rel#"$ROOT"/releases/}
  say "${rel%%/*}"
}

# `~` makes `sort -V` place a pre-release before its release.
older() {
  [ "$1" != "$2" ] || return 1
  first=$(printf '%s\n%s\n' "$1" "$2" | tr - '~' | sort -V | head -n 1)
  [ "$first" = "$(say "$1" | tr - '~')" ]
}

stop_process() {
  kill -TERM "$1" 2>/dev/null || true
  tries=0
  while kill -0 "$1" 2>/dev/null; do
    [ "$tries" -lt 60 ] || fail stop-timeout
    sleep 0.5; tries=$((tries + 1))
  done
}

listening_inode() {
  hex=$(printf '%04X' "$1")
  awk -v a="0100007F:$hex" -v w="00000000:$hex" \
    '($2 == a || $2 == w) && $4 == "0A" { print $10; found = 1; exit } END { exit found ? 0 : 1 }' \
    /proc/net/tcp
}

owns_port() {
  ino=$(listening_inode "$2") || return 1
  for fd in /proc/"$1"/fd/*; do
    [ "$(readlink "$fd" 2>/dev/null)" = "socket:[$ino]" ] && return 0
  done
  return 1
}

# CLOUD_URL is empty when the desktop has no Cloud address. The daemon must not see an empty one.
launch() {
  run_clean daemon MAINFRAME_DATA_DIR="$ROOT/data" DAEMON_PORT="$2" MAINFRAME_STRICT_AUTH=1 \
    MAINFRAME_PROVIDER_BIN_DIRS="$WORKER_HOME/.local/bin" \
    ${CLOUD_URL:+MAINFRAME_BRANCH_CLOUD_URL="$CLOUD_URL"} \
    "$ROOT/releases/$1/bin/mainframe-daemon"
}

GATEWAY_KEY="$ROOT/run/gateway.key"
GATEWAY_SOCKET="$ROOT/run/daemon.sock"
# Both processes start in the data folder. A socket's path may have at most 107 bytes.
SOCKET_FROM_DATA=../run/daemon.sock
QUEUE_CREDENTIAL="$ROOT/run/queue.credential"

# The gateway proves itself to the daemon with this key; other logins can't read it.
ensure_gateway_key() {
  [ ! -L "$GATEWAY_KEY" ] || fail unsafe-root
  if [ ! -s "$GATEWAY_KEY" ]; then
    rm -f "$GATEWAY_KEY.new"
    head -c 32 /dev/urandom | od -An -v -tx1 | tr -d ' \n' > "$GATEWAY_KEY.new"
    [ "$(wc -c < "$GATEWAY_KEY.new")" -eq 64 ] || fail no-gateway-key
    mv "$GATEWAY_KEY.new" "$GATEWAY_KEY"
  fi
  chmod 600 "$GATEWAY_KEY"
}

# The gateway checks every caller with Cloud, then reaches this daemon on its socket.
launch_workspace() {
  run_clean daemon MAINFRAME_DATA_DIR="$ROOT/data" DAEMON_PORT="$2" \
    MAINFRAME_PROVIDER_BIN_DIRS="$WORKER_HOME/.local/bin" \
    MAINFRAME_WORKER_PROJECT_ID="$PROJECT_ID" MAINFRAME_WORKER_ID="$WORKER_ID" \
    MAINFRAME_WORKSPACE_ID="$WORKSPACE_ID" MAINFRAME_BRANCH_CLOUD_URL="$CLOUD_URL" \
    MAINFRAME_QUEUE_CLOUD_URL="$CLOUD_URL" MAINFRAME_QUEUE_CREDENTIAL_FILE="$QUEUE_CREDENTIAL" \
    MAINFRAME_GATEWAY_KEY_FILE="$GATEWAY_KEY" MAINFRAME_GATEWAY_SOCKET="$SOCKET_FROM_DATA" \
    "$ROOT/releases/$1/bin/mainframe-daemon"
}

launch_gateway() {
  run_clean gateway MAINFRAME_GATEWAY_SOCKET="$SOCKET_FROM_DATA" MAINFRAME_GATEWAY_PORT="$2" \
    MAINFRAME_WORKER_PROJECT_ID="$PROJECT_ID" MAINFRAME_WORKER_ID="$WORKER_ID" \
    MAINFRAME_WORKSPACE_ID="$WORKSPACE_ID" MAINFRAME_CLOUD_URL="$CLOUD_URL" \
    MAINFRAME_QUEUE_CREDENTIAL_FILE="$QUEUE_CREDENTIAL" MAINFRAME_GATEWAY_KEY_FILE="$GATEWAY_KEY" \
    "$ROOT/releases/$1/bin/mainframe-worker-gateway"
}

# A worker that is still starting, as after a reboot, gets time to listen.
settles_on() {
  waited=0
  until owns_port "$1" "$2"; do
    if listening_inode "$2" >/dev/null; then owns_port "$1" "$2"; return; fi
    [ "$waited" -lt 40 ] && kill -0 "$1" 2>/dev/null || return 1
    sleep 0.5; waited=$((waited + 1))
  done
}

# bring_up <pid file> <port file> <binary> <launcher> <version> <port>
# Sets pid, port, release and state. A newer release another computer installed
# runs instead, also after a reboot: its data must not go back to an older one.
bring_up() {
  version="$5"
  last=$(launched_release "$1" "$3")
  if [ -n "$last" ] && older "$version" "$last"; then version="$last"; fi
  if pid=$(running_pid "$1" "$3"); then
    port=$(cat "$ROOT/run/$2" 2>/dev/null || true)
    case "$port" in ''|*[!0-9]*) fail listener-not-owned ;; esac
    settles_on "$pid" "$port" || fail listener-not-owned
    release=$(running_release "$pid") || fail daemon-exited
    older "$release" "$version" || { state=running; keep_after_reboot "$1" running; return 0; }
  fi
  if [ ! -f "$ROOT/releases/$version/.complete" ]; then
    [ "$version" = "$5" ] || fail newer-release
    fail not-installed
  fi
  [ -z "$pid" ] || stop_process "$pid"
  if listening_inode "$6" >/dev/null; then fail port-busy; fi
  pid=$("$4" "$version" "$6"); port="$6"; release="$version"; state=started
  say "$pid" > "$ROOT/run/$1.pid"
  say "$port" > "$ROOT/run/$2"
  tries=0
  while [ "$tries" -lt 60 ]; do
    if owns_port "$pid" "$port"; then keep_after_reboot "$1" started; return 0; fi
    kill -0 "$pid" 2>/dev/null || { drop_unit "$1" stop; fail daemon-exited; }
    sleep 0.5; tries=$((tries + 1))
  done
  fail start-timeout
}

# start_daemon <version> <port> [cloud]
start_daemon() {
  [ "$#" -eq 2 ] || [ "$#" -eq 3 ] || fail bad-args
  check_version "$1"; check_port "$2"
  CLOUD_URL="${3:-}"
  case "$CLOUD_URL" in ''|https://*) ;; *) fail bad-args ;; esac
  check_restart
  bring_up daemon port mainframe-daemon launch "$1" "$2"
  say "ok $state $pid $port $release $AFTER_REBOOT"
}

# start_workspace <version> <daemon port> <gateway port> <project> <worker> <workspace> <cloud>
start_workspace() {
  [ "$#" -eq 7 ] && [ "$WORKER_HOME" != "$HOME" ] || fail bad-args
  check_version "$1"; check_port "$2"; check_port "$3"
  check_id "$4"; check_id "$5"; check_id "$6"
  case "$7" in https://*) ;; *) fail bad-args ;; esac
  [ -f "$ROOT/releases/$1/bin/mainframe-worker-gateway" ] || fail no-gateway
  PROJECT_ID="$4"; WORKER_ID="$5"; WORKSPACE_ID="$6"; CLOUD_URL="$7"
  ensure_gateway_key
  check_restart
  bring_up daemon port mainframe-daemon launch_workspace "$1" "$2"
  DAEMON_AT="$port"
  [ -f "$ROOT/releases/$release/bin/mainframe-worker-gateway" ] || fail no-gateway
  # A gateway from before this start may still answer for other Cloud records.
  if [ "$state" = started ] && pid=$(running_pid gateway mainframe-worker-gateway); then stop_process "$pid"; fi
  bring_up gateway gateway.port mainframe-worker-gateway launch_gateway "$release" "$3"
  say "ok workspace $DAEMON_AT $port $AFTER_REBOOT"
}

# Every process of this worker, whether or not its pid was recorded.
worker_pids() {
  for proc in /proc/[0-9]*; do
    case "$(readlink "$proc/exe" 2>/dev/null)" in "$ROOT"/releases/*/bin/*) say "${proc#/proc/}" ;; esac
  done
}

# Its data, releases and sign-ins stay.
stop_worker() {
  [ "$#" -eq 0 ] || fail bad-args
  for part in gateway daemon; do drop_unit "$part" stop; done
  for left in $(worker_pids); do stop_process "$left"; done
  for part in gateway daemon; do
    rm -f "$ROOT/run/$part.launch" "$ROOT/run/$part.launch.new" "$ROOT/run/$part.pid"
  done
  rm -f "$ROOT/run/port" "$ROOT/run/gateway.port" "$GATEWAY_KEY" "$GATEWAY_KEY.new" "$GATEWAY_SOCKET"
  rm -f "$QUEUE_CREDENTIAL" "$QUEUE_CREDENTIAL".*
  say "ok stopped"
}

# The daemon's own binary reads the owner-only auth secret to mint the code,
# which reaches the Mac only on this session's stdout.
pair_code() {
  [ "$#" -eq 1 ] || fail bad-args
  case "$1" in ''|*[!0-9]*) fail bad-args ;; esac
  pid=$(running_pid daemon mainframe-daemon) || fail not-running
  [ "$pid" = "$1" ] || fail listener-not-owned
  port=$(cat "$ROOT/run/port" 2>/dev/null || true)
  case "$port" in ''|*[!0-9]*) fail listener-not-owned ;; esac
  owns_port "$pid" "$port" || fail listener-not-owned
  bin=$(readlink "/proc/$pid/exe") || fail not-running
  [ -x "$bin" ] || fail pairing-failed
  code=$(cd "$ROOT/data" && env -i HOME="$HOME" PATH=/usr/bin:/bin \
    MAINFRAME_DATA_DIR="$ROOT/data" DAEMON_PORT="$port" "$bin" pair --code 2>/dev/null) \
    || fail pairing-failed
  case "$code" in
    [A-Z0-9][A-Z0-9][A-Z0-9][A-Z0-9][A-Z0-9][A-Z0-9]) say "ok code $code" ;;
    *) fail pairing-failed ;;
  esac
}

op="${1:-}"
[ "$#" -gt 0 ] && shift
case "$op" in
  prepare) prepare "$@" ;;
  install) install_release "$@" ;;
  start) start_daemon "$@" ;;
  pair) pair_code "$@" ;;
  workspace) start_workspace "$@" ;;
  stop) stop_worker "$@" ;;
  *) fail bad-op ;;
esac
