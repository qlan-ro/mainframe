# Runs a worker's processes, as systemd user units where those survive a logout.

# /proc names a process by its real path, which a symlinked home would never match.
HOME=$(cd "${HOME:?}" 2>/dev/null && pwd -P) || { printf 'fail no-home\n'; exit 3; }
export HOME

UNIT_DIR="$HOME/.config/systemd/user"

has_systemd() { [ -d /run/systemd/system ] && command -v systemctl >/dev/null 2>&1; }

user_systemctl() {
  XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}" timeout 40 systemctl --user "$@" 2>/dev/null
}

lingers() {
  [ "$(timeout 10 loginctl show-user "$(id -un)" --property=Linger --value 2>/dev/null)" = yes ]
}

# Sets AFTER_REBOOT to automatic, needs-linger or unsupported.
check_restart() {
  AFTER_REBOOT=unsupported
  case "$ROOT" in *[!0-9A-Za-z/._@+-]*) return 0 ;; esac
  has_systemd || return 0
  if ! lingers; then
    timeout 10 loginctl --no-ask-password enable-linger "$(id -un)" >/dev/null 2>&1 || true
    lingers || { AFTER_REBOOT=needs-linger; return 0; }
  fi
  asked=0
  until user_systemctl show-environment >/dev/null; do
    [ "$asked" -lt 10 ] || return 0
    sleep 0.5; asked=$((asked + 1))
  done
  AFTER_REBOOT=automatic
}

unit_of() { say "$UNIT_PREFIX-$1.service"; }

# By default systemd stops the whole service when the kernel kills one process for memory,
# such as an agent's build.
write_unit() {
  mkdir -p "$UNIT_DIR" || return 1
  cat > "$UNIT_DIR/$(unit_of "$1")" <<UNIT
[Unit]
Description=Mainframe worker $1
ConditionPathExists=$ROOT/run/$1.launch
StartLimitIntervalSec=300
StartLimitBurst=10

[Service]
ExecStart=/bin/sh $ROOT/run/$1.launch
Restart=on-failure
RestartSec=5
OOMPolicy=continue
TimeoutStopSec=30

[Install]
WantedBy=default.target
UNIT
}

enable_unit() {
  write_unit "$1" && user_systemctl daemon-reload && user_systemctl enable "$(unit_of "$1")" >/dev/null
}

# launched_release <name> <binary>: the release its start file names, which ran last.
launched_release() {
  [ -f "$ROOT/run/$1.launch" ] || return 0
  sed -n "s|^exec .*/releases/\([0-9A-Za-z.+-]*\)/bin/$2' .*|\1|p" "$ROOT/run/$1.launch"
}

# drop_unit <name> [stop]: otherwise a running process is left alone.
drop_unit() {
  unit=$(unit_of "$1")
  [ -e "$UNIT_DIR/$unit" ] || return 0
  user_systemctl disable "$unit" >/dev/null || true
  [ "${2:-}" != stop ] || user_systemctl stop "$unit" || true
  rm -f "$UNIT_DIR/$unit" "$UNIT_DIR/default.target.wants/$unit"
  user_systemctl daemon-reload || true
  user_systemctl reset-failed "$unit" || true
}

# Prints the pid, or fails with nothing left running.
start_unit() {
  unit=$(unit_of "$1")
  if enable_unit "$1" && { user_systemctl reset-failed "$unit" || true; } && user_systemctl restart "$unit"; then
    main=$(user_systemctl show "$unit" --property=MainPID --value) || main=0
    case "$main" in ''|0|*[!0-9]*) ;; *) say "$main"; return 0 ;; esac
  fi
  drop_unit "$1" stop
  return 1
}

# keep_after_reboot <name> <started|running>
keep_after_reboot() {
  if [ "$AFTER_REBOOT" != automatic ]; then drop_unit "$1"; return 0; fi
  if user_systemctl is-enabled "$(unit_of "$1")" >/dev/null; then return 0; fi
  if [ "$2" = running ] && [ -f "$ROOT/run/$1.launch" ] && enable_unit "$1"; then return 0; fi
  AFTER_REBOOT=unsupported
}

quoted() { printf "'%s'" "$(printf '%s' "$1" | sed "s/'/'\\\\''/g")"; }

# The unit and a plain start both run this file, so a reboot repeats the start.
write_launch() {
  launch_file="$ROOT/run/$1.launch"
  launch_log="$ROOT/logs/$1.out"
  launch_pid="$ROOT/run/$1.pid"
  shift
  {
    say 'set -eu'
    say 'umask 077'
    say "echo \$\$ > $(quoted "$launch_pid")"
    say "cd $(quoted "$ROOT/data")"
    printf 'exec env -i'
    for word in "$@"; do printf ' %s' "$(quoted "$word")"; done
    say " >> $(quoted "$launch_log") 2>&1 < /dev/null"
  } > "$launch_file.new"
  mv "$launch_file.new" "$launch_file"
}

# run_clean <name> <NAME=value or command...>: detached, with none of the login's environment.
run_clean() {
  name="$1"; shift
  write_launch "$name" HOME="$WORKER_HOME" USER="${USER:-}" LOGNAME="${LOGNAME:-}" \
    SHELL="${SHELL:-/bin/sh}" LANG="${LANG:-C.UTF-8}" PATH=/usr/local/bin:/usr/bin:/bin "$@"
  if [ "${AFTER_REBOOT:-}" = automatic ] && start_unit "$name"; then return 0; fi
  nohup /bin/sh "$ROOT/run/$name.launch" >/dev/null 2>&1 </dev/null &
  say "$!"
}
