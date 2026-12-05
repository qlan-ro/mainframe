# changelog-watch: codex rust-v0.172.0 → rust-v0.173.0 (2026-12-04)

Entries seen: 80 · risks: 0 · opportunities: 0 · relevant, no action: 9 · dropped as irrelevant: 71

**How the entries were counted.** rust-v0.173.0 has 14 curated bullets and 85 per-PR Changelog lines (`compare/rust-v0.172.0...rust-v0.173.0`). The curated bullets cite 19 of those PRs, and each curated bullet is classified once together with the PRs it cites. That leaves 80 distinct entries: 14 curated and 66 standalone PR lines.

No compatibility risk. I fetched `codex_app_server_protocol.v2.schemas.json` at both tags and compared every definition:

- Added: `ConfiguredHookFailurePolicy` (hook `onFailure`), `GatewayOAuthTarget` and `StartupGatewayOAuthChangedNotification` (config-server OAuth). Mainframe neither sends nor handles any of them. An unrecognised notification is ignored.
- Removed: `WebSearchProvider`, a config enum. It is not `WebSearchItem` or its `action` (`CODEX-ITEM-04`), which are unchanged.
- Changed: `Config` and `ConfiguredHookHandler` (hook failure policy), `FsGetMetadataResponse` (file sizes) and `GatewayOAuthLoginParams`. Mainframe reads only `config.model` from `config/read` (`CODEX-RPC-08`), which is unchanged, and calls neither `fs/*` nor the login RPCs.

Every other definition is byte-identical, including `Thread`, `Turn`, `ThreadItem`, `ThreadStartParams`, `ThreadResumeParams`, `TurnStartParams`, `TurnSteerParams`, `ThreadForkParams`, `ThreadReadParams`, `ThreadTurnsListParams`, `ErrorNotification`, `TurnError`, `ThreadTokenUsageUpdatedNotification`, the approval request params, `ServerRequestResolvedNotification`, `AgentMessageDeltaNotification`, `RateLimitSnapshot` and `Model`. The compare touches no file under `codex-rs/state/`, no state migration and no `models.json`.

Still open from earlier runs: the rust-v0.169.1 low risk (`KNOWN_WINDOWS` lacks `gpt-6.2-sol` and still has `gpt-6.1-sol` at 272K). `models.json` didn't change in this range, so the gap is unchanged.

## Compatibility risks

None.

## Adoption opportunities

None.

## Relevant, no action

- "Codex shares MCP connections by default and supports older local servers that require `initialize` as their first request." (#62552) — `CODEX-FLAG-05`: the PR marks `mcp_connection_sharing` stable and changes local stdio discovery. The `mainframe` server is configured by `url`, and each chat runs its own app-server with its own token, so no connection is shared between chats.
- #62602 Apply additional context when turn input is delivered — `CODEX-RPC-11`: context now applies when the input passes its hooks rather than at submission. Omitting `additionalContext` or sending `null` keeps the current set, and a supplied map replaces it. Mainframe sends the same `mainframe_orchestration` map on every `turn/start` of an orchestrated chat and omits it on `turn/steer`, so the guidance stays in place. The param shape is unchanged.
- "Running threads pick up updated approval requirements and Guardian policies when you reload configuration, sign in, or sign out." (#62585, #62614) — `CODEX-CTRL-01`: approvals that reach the client still arrive as the same `requestApproval` requests.
- "Codex can report why the server rejected a WebSocket request, including when it was too large, even if the upload stalls or fails." (#62749, #62771) — `CODEX-EVT-09`: a failed turn gains a clearer message. Unrecognised `codexErrorInfo` values count as no metadata, so Codex's own text shows.
- #62609 Apply backpressure to app-server request replay on thread resume — `CODEX-RPC-02`: internal to how the server replays a resumed thread. `ThreadResumeParams` and its response are identical.
- #62537 Respect app-server turn admission for agent mailbox wakes — `CODEX-EVT-07`: a sub-agent message that wakes the parent now waits for turn admission. The parent and child still report `turn/started`/`turn/completed`, which the queue check reads.
- #62604 Expose current turn admission state on `CodexThread` — `CODEX-EVT-07`: an internal accessor that goes with #62537. No new notification.
- #62589 Remove cumulative MCP attribution from requests and rollouts — `CODEX-FILE-01`: new rollouts stop writing `mcp_attribution` to checkpoints. Rollout reconstruction reads the `{type, payload}` envelopes and tool-call records, not that field.
- #62857 Defer built-in Default mode instructions until after Plan mode — `CODEX-RPC-03`: changes which instructions the model gets, not the `collaborationMode.settings` shape Mainframe sends.

Dropped (71): TUI-only bullets and PRs (status-line alignment #62569 and #62637, Mermaid and LaTeX rendering #62550, #62554 and #62577, sidebar previews #62583, pasted image copies #62687, Agents overview #62858, task mentions #62691, shortcut docs #62560, slash-argument ranges #62624, warning hint #62642, thread-switch reset #62807, syntax highlighter reuse #62840, cloud emoji #62573); hooks `onFailure` (#62831); managed daemon updates (#62690); config-server OAuth (#62824, #62859); npm tarball size and release pruning (#62643, #62582, #62648); `fs/readFile` streaming and `fs/getMetadata` sizes (#62599, #62653), methods Mainframe doesn't call; about 15 Guardian scoring, retention and provider PRs (among them #62827, #62828 and #62829); inherited history visibility in the thread store (#62644); executor discovery V2 (#62640, #62674, #62675, #62679); rollout budget accounting (#62559, #62621); rollout trace links and MCP call outcomes in traces (#62709, #62833); `thread/list` scan overhead (#62636), a method Mainframe doesn't call; injected-item retention and pinned history (#62654, #62677); queue-only mail deferral (#62639); remote app-server shutdown (#62547); Responses WebSocket pongs (#62742); Search MCP routing removal (#62808); telemetry and analytics (#62567, #62684, #62810, #62854); config diagnostics and execution-policy refactors (#62587, #62615); thread context ID allocation (#62633, #62635); MCP tool-result memory release (#62641); exec-server retries (#62601); Windows sandbox explanations (#62593); Bazel and rusty_v8 build changes (#62558, #62820); test-timing fixes (#62564, #62566); and allocation or cloning refactors (#62525, #62532, #62540, #62557, #62568, #62849, #62534, #62842, #62852, #62846, #62571, #62588, #62607, #62627, #62610, #62837).
