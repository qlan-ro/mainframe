# changelog-watch: codex rust-v0.173.0 → rust-v0.174.0 (2026-12-05)

Entries seen: 466 · risks: 0 · opportunities: 0 · relevant, no action: 38 · dropped as irrelevant: 428

**How the entries were counted.** rust-v0.174.0 has 17 curated bullets and 483 per-PR Changelog lines (`compare/rust-v0.173.0...rust-v0.174.0`). The curated bullets cite 34 of those PRs. Each curated bullet is classified once, together with the PRs it cites. That leaves 466 distinct entries: 17 curated and 449 standalone PR lines.

No compatibility risk. I fetched `codex_app_server_protocol.v2.schemas.json` at both tags and compared every definition:

- Added: `PromptWellbeingResult` (agent-message moderation) and `AccountVoiceOption` (voice). Mainframe reads neither.
- Changed: `ThreadItem` gains an optional `imageMetadata` on the `imageGeneration` variant only. It still has 19 variants with the same required fields. `ImageGenerationItem` in `thread_item_variants.rs` does not deny unknown fields, so the field is ignored. `AgentMessageModeration` gains optional `promptWellbeingResults`, and Mainframe never reads `moderation`. `McpServerStatusUpdatedNotification` gains optional `durationMs`; Mainframe handles no `mcpServer/*` notification, and unknown methods are ignored. `ListMcpServerStatusParams` gains `connectorId`, and the hook types change only their spill-limit descriptions. Mainframe calls neither.
- `ServerNotification`, `ServerRequest` and `ClientRequest` add and remove no methods. `DynamicToolCallParams` and `DynamicToolResultFormat` changed for structured Code Mode results. Mainframe registers no dynamic tools, so it never receives `item/tool/call`.

Every other definition is byte-identical, including `Thread`, `Turn`, `ThreadStartParams`, `ThreadResumeParams`, `TurnStartParams`, `TurnSteerParams`, `ThreadForkParams`, `ThreadTurnsListParams`, `ErrorNotification`, `TurnError`, `ThreadTokenUsageUpdatedNotification`, the approval request params, `ServerRequestResolvedNotification`, `CollabAgentTool`, `WebSearchItem`, `RateLimitSnapshot` and `Model`. `codex-rs/models-manager/models.json` was last changed on 2026-11-17 and `codex-rs/state/migrations` on 2026-11-16, both before rust-v0.173.0. The compare API caps its file list at 300, so I checked both paths through the commits API instead.

Still open from earlier runs: the rust-v0.169.1 low risk (`KNOWN_WINDOWS` lacks `gpt-6.2-sol` and still has `gpt-6.1-sol` at 272K). `models.json` didn't change in this range, so the gap is unchanged.

## Compatibility risks

None.

## Adoption opportunities

None.

## Relevant, no action

- "Read-only chats retain their restrictions across repeated resumes. Linux and Windows sandboxes also enforce filesystem restrictions when the same directory is reachable through a symlink or junction." (#64829, #64415, #64416) — `CODEX-RPC-02b`: Codex now keeps the `sandbox` value Mainframe sends. The param shape is unchanged.
- "`codex exec` honors configured approvals for new chats and inherits the saved policy and reviewer when resuming or forking. It warns when a human reviewer is required and declines requests that need interactive approval." (#63515) — `CODEX-FLAG-04`: the title run is a one-shot `exec` with `-s read-only` that only produces text, so no approval comes up.
- "Interrupting a turn during startup preserves the accepted prompt in history and stops a resumable shell command that was still starting." (#63523, #64753) — `CODEX-RPC-03`: `turn/interrupt` is unchanged. The fix keeps the prompt that history reload reads.
- "Choose Auto, Concise, Detailed, or None for reasoning summaries in new chats under **Sessions** in `/config`. OpenAI models default to Auto in the terminal." (#62904, #62905) — `CODEX-FLAG-02`: the new default applies to the TUI. Mainframe sends `summary` only when the user sets one.
- #62903 Enable concurrent reasoning summaries by default — `CODEX-EVT-01`: the reasoning item and summary delta shapes are unchanged. Only their timing moves.
- "Terminal sign-in now offers guided setup for Google Cloud Vertex AI and custom gateways by default. Compatible HTTPS gateways can populate the model picker from their `/models` endpoint." (#64795, #64791, #63807) — `CODEX-RPC-05`: `model/list` and `Model` are unchanged. Only gateway configurations get a different catalog.
- #63533 Refresh the model catalog from Responses WebSocket handshakes — `CODEX-PROBE-02`: `model/list` may return a fresher list. Its fields are unchanged, and so is `models.json`.
- #62871 Preserve per-image metadata in app-server image generation items — `CODEX-ITEM-01`: optional `imageMetadata` is ignored by lenient deserialization.
- #63886 Carry prompt wellbeing results through answer moderation — `CODEX-ITEM-01`: optional `moderation.promptWellbeingResults`. Mainframe doesn't read `moderation`.
- #63896 Publish process exit status and exit code together — `CODEX-ITEM-01`: `commandExecution` keeps the same `status` and `exitCode` fields. They now arrive in the same update.
- #64341 Persist command completions when approval is declined or fails — `CODEX-FILE-01`: history gains a completed `commandExecution` for declined commands, with the same item shape Mainframe already reconstructs.
- #64349 Preserve command approval items through turn interruption — `CODEX-CTRL-01`: approval requests keep the same methods and params.
- #64368 Interrupt running commands promptly when approval is canceled — `CODEX-CTRL-02`: `serverRequest/resolved` is unchanged. The command just stops sooner.
- #64740 Honor Stop while recording a declined command approval — `CODEX-RPC-03`: `turn/interrupt` now ends the turn in this case.
- #64960 Handle Stop after multiple command approval declines — `CODEX-RPC-03`: the same fix, for repeated declines.
- #64002 Preserve initial turn input when suspension races with startup — `CODEX-RPC-03`: internal to turn startup. `turn/start` is unchanged.
- #65035 Restore token usage after compaction on paginated thread resume — `CODEX-EVT-04`: `thread/tokenUsage/updated` is unchanged. Resumed chats get correct usage sooner.
- #63428 Keep active turns running when `/compact` is rejected — `CODEX-EVT-04`: Mainframe starts native compaction only when idle, so no active turn is involved.
- #64804 Record model attribution in persisted token usage — `CODEX-FILE-01`: rollout token records gain a field. Rollout reconstruction reads envelopes and tool-call records only.
- #64820 Preserve service tier intent when starting, resuming, and forking — `CODEX-RPC-02`: the service tier Mainframe sends now survives resume and fork. Params are unchanged.
- #64839 Support prepared creation of persisted threads — `CODEX-RPC-02`: `ThreadStartParams` and `ThreadStartResponse` are unchanged.
- #64704 Streamline rollout history handling for thread forks — `CODEX-RPC-07`: `ThreadForkParams` and the fork response are unchanged.
- #63382 Avoid cloning turn history in `thread/fork` — `CODEX-RPC-07`: a server-side allocation change.
- #63621 Let idle child threads unload while the message board is connected — `CODEX-EVT-07`: the queue check reads children's `turn/started` and `turn/completed`, and an idle child that unloads has no open turn.
- #63312 Wake idle root threads on persisted agent messages — `CODEX-EVT-07`: a woken parent still reports `turn/started` and `turn/completed`.
- #65061 Add `stop_agent` for multi-agent V3 — `CODEX-ITEM-03`: the `CollabAgentTool` enum is unchanged, so no new `tool` value reaches `classify_collab_tool`. Recheck if a later release adds it to the enum.
- #64750 Resume idle V3 workers with `send_message` — `CODEX-ITEM-03`: `sendInput` and friends are unchanged in the enum.
- #63843 Raise the per-value additional context limit to 10,000 tokens — `CODEX-RPC-11`: the `mainframe_orchestration` value gets more room. The shape is unchanged.
- #63769 Track additional context in conversation world state — `CODEX-RPC-11`: internal bookkeeping. `additionalContext` on `turn/start` is unchanged.
- #63782 Recover when an MCP reply hits an expired HTTP session — `CODEX-FLAG-05`: a fix to the HTTP transport the `mainframe` MCP server uses. Its config is unchanged.
- #64011 Clean up abandoned MCP sessions during HTTP recovery — `CODEX-FLAG-05`: the same transport fix.
- #63075 Prevent MCP reply POSTs from resolving pending requests — `CODEX-FLAG-05`: the same transport fix.
- #62893 Broaden legacy fallback for MCP discovery over HTTP — `CODEX-FLAG-05`: discovery fallback only. Mainframe's server answers the current handshake.
- #63613 Report per-server MCP startup durations — `CODEX-EVT-02`: optional `durationMs` on an `mcpServer/*` notification that Mainframe ignores.
- #63647 Return startup timing with MCP connection attempts — `CODEX-EVT-02`: the same field.
- #62884 Track explicit web search modes and expose indexed in the SDK — `CODEX-ITEM-04`: `WebSearchItem` and its `action` are unchanged.
- #62894 Add an opt-in indexed web search default — `CODEX-ITEM-04`: opt-in config. Item shapes are unchanged.
- #65029 Accept LF and CRLF checksums for SQLite migrations — `CODEX-FILE-02`: migration checksum handling only. There is no new migration, so `state_5.sqlite` stays.

Dropped (428): TUI-only bullets and PRs (Agent Command Center, workspace sidebar, `/diff` tab, `/status` modal, custom status lines, pets, clipboard, bidi text, scrollback, terminal capabilities, onboarding wizards, about 200 lines); Cloud chats, `--cloud` and Cloud reconnect (#65063, #64930, #64770, #64932 and others); Guardian v2/v3 review internals and shadow boards (about 45); Statsig, telemetry and tracing (about 20); hooks, including `SessionEnd`, PowerShell exit codes and spill limits (#64000, #64013, #63922, #63474); Code Mode internals (#63766, #64939, #63537, #63540, #63594, #63730); app-server daemon packaging (#65043, #65046, #65049); plugin archive signing and marketplace hardening (#63484 to #63491, #63527, #63528, #63806); MCP Unix sockets, header helpers and connector filtering (#63497, #64828, #64672, #64527); unified-exec, sandbox and network-proxy internals; Responses API and WebSocket request changes (#62863, #63461, #63479, #64324, #64923); remote exec, remote control and hosted-agent changes; skill discovery and selection (#63266, #63897, #63993, #64805); voice and audio (#63169, #63810, #63667); Daybreak goals (#62879, #63774, #63809); test-only, Bazel, dependency bumps and allocation refactors.
