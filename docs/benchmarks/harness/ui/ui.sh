#!/bin/bash
# ui.sh <arm> <port>: production UI bundle of the worktree in BENCH_WORKTREE, written to BENCH_DIR/ui-<arm>.
set -euo pipefail
unset DAEMON_PORT VITE_DAEMON_HTTP_PORT VITE_DAEMON_WS_PORT MAINFRAME_MCP_TOKEN
: "${BENCH_DIR:?}" "${BENCH_WORKTREE:?}"
cd "$BENCH_WORKTREE/packages/ui"
VITE_DAEMON_PORT=$2 npx vite build --outDir "$BENCH_DIR/ui-$1" --emptyOutDir >"$BENCH_DIR/ui-build-$1.log" 2>&1
