# Binary surface diff: claude 2.1.332 → 2.1.333

Changes: 45. Extracted from the bundle text, not run.
Each item is either announced (matches a changelog entry in the same range) or
unannounced; classify the unannounced ones per classification.md.

## Slash commands

Removed (2):

- `radio`
- `stickers`

## CLI flags

Added (3):

- `--instruction-dirs`
- `--launch-model-request`
- `--locked-off`

## Protocol subtypes (control requests, system events)

Added (5):

- `decide_held_peer_message`
- `set_peer_delivery`
- `ui_audio`
- `ui_view`
- `update_queued_message`

## Environment variables

Added (16):

- `CLAUDE_BG_LAUNCH_MODEL_REQUEST`
- `CLAUDE_CODE_AWAIT_FIRST_MESSAGE`
- `CLAUDE_CODE_DISABLE_IN_PLACE_DELTAS`
- `CLAUDE_CODE_DISABLE_IN_PROCESS_SHELL_READS`
- `CLAUDE_CODE_DISABLE_POWERSHELL_PARSER_OVERLAP`
- `CLAUDE_CODE_DISABLE_SUBAGENT_NAMES`
- `CLAUDE_CODE_HOST_FIRST_TURN_PLUGIN_FETCH_TIMEOUT_MS`
- `CLAUDE_CODE_HOST_KEEPS_ROUTE`
- `CLAUDE_CODE_HOST_KEPT_ENV`
- `CLAUDE_CODE_MCP_SERVE_CHILD`
- `CLAUDE_CODE_MCP_TOOL_DISCOVERY`
- `CLAUDE_CODE_QUIET_GIRAFFE`
- `CLAUDE_CODE_SIDE_CHAT`
- `CLAUDE_CODE_WEBFETCH_SILENCE_MS`
- `CLAUDE_CODE_WOBBLY_TOUCAN`
- `CLAUDE_RUNNER_HOST_DISABLES_AUTO_MODE`

Removed (10):

- `CLAUDE_SDK_MCP_SERVERS_ARGV_DEPRECATED`
- `GRPC_DEFAULT_SSL_ROOTS_FILE_PATH`
- `GRPC_EXPERIMENTAL_ENABLE_OUTLIER_DETECTION`
- `GRPC_NODE_TRACE`
- `GRPC_NODE_USE_ALTERNATIVE_RESOLVER`
- `GRPC_NODE_VERBOSITY`
- `GRPC_SSL_CIPHER_SUITES`
- `GRPC_TRACE`
- `GRPC_VERBOSITY`
- `OTEL_EXPORTER_PROMETHEUS_PORT`

## Described schema keys (settings and tool inputs)

Added (9):

- `backgroundedByPlugin`
- `builtInFork`
- `catalogPinned`
- `connectorsPending`
- `find`
- `hostLineRunsOwn`
- `observesOnly`
- `permissionDecisionReasonCode`
- `savedFilesNote`
