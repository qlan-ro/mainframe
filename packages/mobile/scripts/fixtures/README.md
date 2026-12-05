# ACP permissions smoke fixture

`qa380-permissions.0.ndjson` supplies a controlled Bash permission and queue-edit window for the mobile smoke test. The mock adapter replays six events; it executes no shell command or provider. The input marker selects `sendMessage` by method, so the smoke keeps its existing prompt text.

## Run against an isolated daemon

Start from `packages/mobile` with dependencies installed. Set `SMOKE_DAEMON` to an already verified daemon binary and choose an unused, owned loopback port. Record the binary hash, PID, data directory and checkout SHA with the run identity. Never reuse a production data directory or port 31415.

```sh
: "${SMOKE_DAEMON:?Set this to the verified daemon binary}"
SMOKE_ROOT="$PWD"
SMOKE_PORT=32380
SMOKE_RUN_DIR="$(mktemp -d)"
mkdir -p "$SMOKE_RUN_DIR/project"
git init "$SMOKE_RUN_DIR/project"

MAINFRAME_DATA_DIR="$SMOKE_RUN_DIR/data" \
DAEMON_PORT="$SMOKE_PORT" \
E2E_MODE=mock \
E2E_RECORDINGS_DIR="$SMOKE_ROOT/scripts/fixtures" \
E2E_RECORDING_KEY=qa380-permissions \
E2E_MOCK_MAX_DELAY_MS=15000 \
"$SMOKE_DAEMON" >"$SMOKE_RUN_DIR/daemon.log" 2>&1 &
SMOKE_DAEMON_PID=$!
```

Use a clean launch environment without inherited authentication or profile overrides. Wait for the owned daemon to report ready, then check its health and run the committed test from the same shell:

```sh
curl --fail "http://127.0.0.1:$SMOKE_PORT/health"

NODE_ENV= \
ACP_SMOKE_URL="http://127.0.0.1:$SMOKE_PORT" \
ACP_SMOKE_REPO="$SMOKE_RUN_DIR/project" \
ACP_SMOKE_RUNTIME_ID="qa380-current-$SMOKE_DAEMON_PID" \
ACP_SMOKE_EXPECT_VERSION=0.0.0 \
ACP_SMOKE_EXPECT_CREATION=true \
ACP_SMOKE_EXPECT_REPLAY=true \
ACP_SMOKE_PROFILE=mock-cli \
ACP_SMOKE_SCENARIO=permissions \
pnpm test scripts/acp-live-smoke.test.ts

kill "$SMOKE_DAEMON_PID"
wait "$SMOKE_DAEMON_PID" || true
```

Stop only the PID started above, including after a failed check. Keep the run directory for evidence. Start a fresh daemon and data directory for each attempt: mock recordings are selected by chat index.

For the verified older baseline, use its binary and a distinct run identity and port; set `ACP_SMOKE_EXPECT_VERSION=2.5.1`, `ACP_SMOKE_EXPECT_CREATION=absent`, and `ACP_SMOKE_EXPECT_REPLAY=absent`. The verified current baseline reports `0.0.0` with both flags `true`. Set expectations from the actual verified artifact if another baseline is used; the run label alone does not verify its binary hash.

## Fixture and assertions

The permission arrives at 80 ms. The tool result and terminal `onResult` arrive at 10000 and 10100 ms. Keep `onResult` in the same uninterrupted output batch as the gate so the mock marks the turn busy while the smoke queues, edits and cancels a prompt. Keep `E2E_MOCK_MAX_DELAY_MS=15000`; the ordinary recording and default delay cap do not provide this queue window.

Editing removes the old queued row and creates a replacement. The smoke reacquires the edited row, checks the old ID is gone, and cancels the replacement ID. It also checks the exact prompt and segment metadata, permission answer, tool result, cursor resume, socket reconnect, connected wake and disconnected wake with stable transcript IDs.

Without `ACP_SMOKE_URL`, the smoke is skipped. A skipped test or typecheck is not runtime evidence. This recording covers the permissions scenario; clear-context uses its separate plan recording.
