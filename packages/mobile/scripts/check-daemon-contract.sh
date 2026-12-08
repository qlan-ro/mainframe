#!/usr/bin/env bash
set -euo pipefail

cd "$(git rev-parse --show-toplevel)"

check() {
  local message=$1 pattern=$2 status=0
  local matches
  matches=$(git grep -nP "$pattern" -- 'packages/mobile/**/*.ts' 'packages/mobile/**/*.tsx' \
    'packages/mobile/*.ts' 'packages/mobile/*.tsx' \
    ':(exclude,glob)**/__tests__/**' ':(exclude,glob)**/*.test.*' \
    ':(exclude,glob)**/*.spec.*' ':(exclude,glob)**/gallery/fixtures.ts') || status=$?
  case "$status" in
    0)
      matches=$(printf '%s\n' "$matches" | awk '!/^[^:]+:[0-9]+:[[:space:]]*(\/\/|\/\*|\*)/')
      [[ -n "$matches" ]] || return 0
      printf '%s\n' "$message" "$matches" >&2
      return 1 ;;
    1) return 0 ;;
    *) return "$status" ;;
  esac
}

# Match shared declaration names plus common names for new protocol copies.
declarations='^[[:space:]]*(export[[:space:]]+)?(declare[[:space:]]+)?(type|interface|enum)[[:space:]]+'
shared_types=$(git grep --cached -hE '^export (interface|type|enum) [A-Za-z0-9_]+' -- packages/types/src \
  ':(exclude)packages/types/src/host' ':(exclude)packages/types/src/display.ts' |
  sed -E 's/^export (interface|type|enum) ([A-Za-z0-9_]+).*/\2/' | sort -u | paste -sd '|' -)
test -n "$shared_types"

result=0
check 'Import daemon wire types from mainframe-types.' \
  "${declarations}(${shared_types}|AgentMessageKind|TaskResultMarker|(Daemon|JsonRpc|Acp)[[:alnum:]_]*(Event|Request|Response|Frame|Payload|Message)|[[:alnum:]_]+Wire(Type|Event|Request|Response|Frame|Payload)?)([[:space:]]|[<={])|^[[:space:]]*jsonrpc[?]?[[:space:]]*:" || result=1
check 'Use the shared daemon clients for endpoint paths.' \
  "(['\"\`]|\})/(api|acp)([/\"'\`]|$)|['\"\`](api|acp)/|(['\"\`]|\})/(health|events)[^[:alnum:]_]" || result=1
check 'Use client-core and mainframe-types for session rules.' \
  "${declarations}DelegatedTaskRow([[:space:]]|[<={])|(function|const|let)[[:space:]]+(buildSessionTree|arrangeSessions|applySessionFilters|sessionStatus|isSideChat|isTerminalTaskStatus|sessionAttentionId|sessionListNeedsReload|delegatedTasksOf|nestingParentId|isTaskChat|taskStatusLabel)[[:space:]<(=:]" || result=1

receiver='[[:alpha:]_$][[:alnum:]_$.]*'
parent_check='[[:space:]]*(!={1,2}[[:space:]]*(null|undefined))?'
check 'Use isSideChat from client-core for side-chat checks.' \
  "(?<![[:alnum:]_$.])(?<forward>${receiver})\.temporary[[:space:]]*&&[[:space:]]*\k<forward>\.parentChatId([^[:alnum:]_$]|$)|(?<![[:alnum:]_$.])(?<reverse>${receiver})\.parentChatId${parent_check}[[:space:]]*&&[[:space:]]*\k<reverse>\.temporary([^[:alnum:]_$]|$)" || result=1

exit "$result"
