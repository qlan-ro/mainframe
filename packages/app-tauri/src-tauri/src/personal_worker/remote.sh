set -eu
umask 077
ROOT="$HOME/.mainframe-personal-worker"

say() { printf '%s\n' "$*"; }
fail() { say "fail $1"; exit 3; }

check_version() { case "$1" in ''|*[!0-9A-Za-z.+-]*) fail bad-args ;; esac; }
check_hex() { case "$1" in *[!0-9a-f]*) fail bad-args ;; esac; [ "${#1}" -eq 64 ] || fail bad-args; }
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
  : > "$stage/.complete"
  mv "$stage" "$dest" 2>/dev/null || { rm -rf "$stage"; fail incomplete-release; }
  [ -f "$dest/.complete" ] || fail incomplete-release
  say "ok installed"
}

running_pid() {
  [ -f "$ROOT/run/daemon.pid" ] || return 1
  rp=$(cat "$ROOT/run/daemon.pid")
  case "$rp" in ''|*[!0-9]*) return 1 ;; esac
  exe=$(readlink "/proc/$rp/exe" 2>/dev/null) || return 1
  exe=${exe% (deleted)}
  case "$exe" in "$ROOT"/releases/*/bin/mainframe-daemon) say "$rp" ;; *) return 1 ;; esac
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

stop_daemon() {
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

launch() {
  bin="$ROOT/releases/$1/bin/mainframe-daemon"
  cd "$ROOT/data"
  nohup env -i HOME="$HOME" USER="${USER:-}" LOGNAME="${LOGNAME:-}" SHELL="${SHELL:-/bin/sh}" \
    LANG="${LANG:-C.UTF-8}" PATH=/usr/local/bin:/usr/bin:/bin \
    MAINFRAME_DATA_DIR="$ROOT/data" DAEMON_PORT="$2" MAINFRAME_STRICT_AUTH=1 \
    MAINFRAME_PROVIDER_BIN_DIRS="$HOME/.local/bin" \
    "$bin" >>"$ROOT/logs/daemon.out" 2>&1 </dev/null &
  say "$!"
}

# A newer release another computer installed keeps running: its data must not
# go back to an older one.
start_daemon() {
  [ "$#" -eq 2 ] || fail bad-args
  check_version "$1"; check_port "$2"
  pid=$(running_pid) || pid=
  if [ -n "$pid" ]; then
    port=$(cat "$ROOT/run/port" 2>/dev/null || true)
    case "$port" in ''|*[!0-9]*) fail listener-not-owned ;; esac
    owns_port "$pid" "$port" || fail listener-not-owned
    release=$(running_release "$pid") || fail daemon-exited
    older "$release" "$1" || { say "ok running $pid $port $release"; return 0; }
  fi
  [ -f "$ROOT/releases/$1/.complete" ] || fail not-installed
  [ -z "$pid" ] || stop_daemon "$pid"
  if listening_inode "$2" >/dev/null; then fail port-busy; fi
  pid=$(launch "$1" "$2")
  say "$pid" > "$ROOT/run/daemon.pid"
  say "$2" > "$ROOT/run/port"
  tries=0
  while [ "$tries" -lt 60 ]; do
    if owns_port "$pid" "$2"; then say "ok started $pid $2 $1"; return 0; fi
    kill -0 "$pid" 2>/dev/null || fail daemon-exited
    sleep 0.5; tries=$((tries + 1))
  done
  fail start-timeout
}

# The daemon's own binary reads the owner-only auth secret to mint the code,
# which reaches the Mac only on this session's stdout.
pair_code() {
  [ "$#" -eq 1 ] || fail bad-args
  case "$1" in ''|*[!0-9]*) fail bad-args ;; esac
  pid=$(running_pid) || fail not-running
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
  *) fail bad-op ;;
esac
