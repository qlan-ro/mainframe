#!/usr/bin/env bash
set -euo pipefail

cd "$(git rev-parse --show-toplevel)"

check() {
  local message=$1 pattern=$2 status=0
  git grep -nE "$pattern" -- 'packages/mobile/**/*.ts' 'packages/mobile/**/*.tsx' \
    'packages/mobile/*.ts' 'packages/mobile/*.tsx' \
    ':(exclude,glob)**/__tests__/**' ':(exclude,glob)**/*.test.*' \
    ':(exclude,glob)**/*.spec.*' ':(exclude,glob)**/gallery/fixtures.ts' || status=$?
  case "$status" in
    0) printf '%s\n' "$message" >&2; return 1 ;;
    1) return 0 ;;
    *) return "$status" ;;
  esac
}

# Match shared declaration names plus common names for new protocol copies.
declarations='^[[:space:]]*(export[[:space:]]+)?(declare[[:space:]]+)?(type|interface|enum)[[:space:]]+'
shared_types=$(git grep --cached -hE '^export (interface|type|enum) [A-Za-z0-9_]+' -- packages/types/src |
  sed -E 's/^export (interface|type|enum) ([A-Za-z0-9_]+).*/\2/' | sort -u | paste -sd '|' -)
test -n "$shared_types"

result=0
check 'Import daemon wire types from mainframe-types.' \
  "${declarations}(${shared_types}|AgentMessageKind|TaskResultMarker|(Daemon|JsonRpc|Acp)[[:alnum:]_]*(Event|Request|Response|Frame|Payload|Message)|[[:alnum:]_]+Wire(Type|Event|Request|Response|Frame|Payload)?)([^[:alnum:]_]|$)|^[[:space:]]*jsonrpc[?]?[[:space:]]*:" || result=1
check 'Use the shared daemon clients for endpoint paths.' \
  "(['\"\`]|\})(https?://[^[:space:]'\"\`/]+|wss?://[^[:space:]'\"\`/]+)?/(api/|acp/|health[^[:alnum:]_]|events[^[:alnum:]_])" || result=1
check 'Use client-core and mainframe-types for session rules.' \
  '(function|const|let)[[:space:]]+(buildSessionTree|arrangeSessions|applySessionFilters|sessionStatus|isSideChat|isTerminalTaskStatus|sessionAttentionId|sessionListNeedsReload)[[:space:]<(=:]|\.temporary[[:space:]]*&&[^;]*\.parentChatId' || result=1

exit "$result"
