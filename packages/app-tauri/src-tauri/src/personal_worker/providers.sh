set -eu
umask 077

say() { printf '%s\n' "$*"; }
fail() { say "fail $1"; exit 3; }

ROOT="$HOME/.mainframe-personal-worker"
# A project worker keeps its CLIs and their sign-ins in its own home.
if [ "${1:-}" = project ]; then
  case "${2:-}" in ''|*[!0-9a-f]*) fail bad-args ;; esac
  ROOT="$HOME/.mainframe-project-workers/$2"
  HOME="$ROOT/home"; export HOME
  shift 2
fi
# Both official installers put their CLI here.
PATH="$HOME/.local/bin:$PATH"
export PATH

check_provider() { case "$1" in claude|codex) ;; *) fail bad-args ;; esac; }
check_login() { [ "$(id -u)" != 0 ] || fail root-login; }

bounded() {
  if command -v timeout >/dev/null 2>&1; then timeout 20 "$@"; else "$@"; fi
}

version_of() {
  v=$(bounded "$1" --version 2>/dev/null </dev/null | head -n 1 \
    | grep -oE '[0-9]+\.[0-9]+\.[0-9]+[0-9A-Za-z.+-]*' | head -n 1) || v=""
  if [ -n "$v" ]; then say "$v"; else say -; fi
}

# Only the exit status is read: the CLIs print account details we never keep.
account_of() {
  case "$1" in
    claude) set -- claude auth status ;;
    codex) set -- codex login status ;;
  esac
  if bounded "$@" >/dev/null 2>&1 </dev/null; then say signed-in
  else
    rc=$?
    if [ "$rc" -eq 124 ]; then say unknown; else say signed-out; fi
  fi
}

report() {
  if command -v "$1" >/dev/null 2>&1; then
    say "provider $1 installed $(version_of "$1") $(account_of "$1")"
  else
    say "provider $1 missing - unknown"
  fi
}

check() {
  [ "$#" -eq 0 ] || fail bad-args
  check_login
  report claude
  report codex
  say ok
}

install_provider() {
  [ "$#" -eq 1 ] || fail bad-args
  check_provider "$1"
  check_login
  if command -v "$1" >/dev/null 2>&1; then report "$1"; say ok; return 0; fi
  [ "$(uname -s)" = Linux ] || fail unsupported-host
  command -v curl >/dev/null 2>&1 || fail missing-curl
  case "$1" in
    claude) url=https://claude.ai/install.sh; shell=bash ;;
    codex) url=https://chatgpt.com/codex/install.sh; shell=sh ;;
  esac
  command -v "$shell" >/dev/null 2>&1 || fail missing-shell
  [ ! -L "$ROOT" ] || fail unsafe-root
  mkdir -p "$ROOT/incoming" "$ROOT/logs"
  chmod 700 "$ROOT" "$ROOT/incoming" "$ROOT/logs"
  log="$ROOT/logs/install-$1.log"
  installer="$ROOT/incoming/install-$1.sh"
  rm -f "$installer"
  if ! curl -fsSL --proto '=https' --tlsv1.2 -o "$installer" "$url" >>"$log" 2>&1; then
    rm -f "$installer"; fail download-failed
  fi
  if ! "$shell" "$installer" >>"$log" 2>&1 </dev/null; then
    rm -f "$installer"; fail install-failed
  fi
  rm -f "$installer"
  command -v "$1" >/dev/null 2>&1 || fail install-failed
  report "$1"
  say ok
}

op="${1:-}"
[ "$#" -gt 0 ] && shift
case "$op" in
  check) check "$@" ;;
  install) install_provider "$@" ;;
  *) fail bad-op ;;
esac
