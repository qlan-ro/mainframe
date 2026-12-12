# changelog-watch: codex rust-v0.174.0 → rust-v0.177.3 (2026-12-12)

Entries seen: 433 · risks: 1 (3 entries) · opportunities: 0 · relevant, no action: 42 · dropped as irrelevant: 388

**The fetched delta missed a release.** `fetch-delta.mjs` returned five releases: rust-v0.175.0, rust-v0.177.0, rust-v0.176.1, rust-v0.177.1 and rust-v0.177.3. It skipped rust-v0.176.0, a stable release published on 2026-12-10 with 15 curated bullets and 243 PR lines. GitHub's paged `GET /repos/openai/codex/releases` leaves it out of every page: pages 1 to 4 run from rust-v0.177.3 back past rust-v0.174.0 without it. `GET /releases/tags/rust-v0.176.0` returns it as `prerelease: false`. The rerun reproduced the gap. I classified rust-v0.176.0 from its release body, saved as the gitignored `2026-12-12-codex-rust-v0.176.0-missed-release-delta.md`. rust-v0.177.0's own notes start with `compare/rust-v0.176.0...rust-v0.177.0`, so the missing link was visible in the delta. There is a todo draft for the fetcher.

**How the entries were counted.** Each curated bullet is classified once, together with the PRs it cites, and each remaining PR line counts as one entry. rust-v0.177.3 has 2 bullets and no PR list. rust-v0.177.1 and rust-v0.176.1 have empty bodies. rust-v0.177.0 has 11 bullets and 20 standalone PR lines, rust-v0.176.0 has 15 and 214, and rust-v0.175.0 has 16 and 155. That makes 44 curated entries plus 389 standalone ones.

**Schema check.** I compared `codex_app_server_protocol.v2.schemas.json` at rust-v0.174.0 and rust-v0.177.3:

- Added definitions: `ThreadTurnsListTurn`, `ThreadTurnMetadataPage`, `ThreadTurnMetadataRecord`, `ThreadMetadataEntry`, `ThreadTurnSearchLink`, `ThreadSampleTextDeltaNotification`, `SpendControlUnit` and `AccountVoiceSettingsReadParams`. None is removed.
- `ServerNotification` adds only `thread/sample/textDelta`. `ClientRequest` keeps 110 methods. `ServerRequest.json` lists the same ten methods at both tags.
- Changed definitions Mainframe reads:
  - `Turn` gains an optional `clientTurnId`.
  - `ThreadTurnsListResponse.data` now points to `ThreadTurnsListTurn`, which has the same required fields (`id`, `items`, `status`) and the same properties as `Turn`.
  - `ApprovalsReviewer` changes only its description (see the risk).
  - `PlanType` gains `hc_consumption`, `law` and `finserv`. Mainframe reads the plan type as a plain string (`chatgpt_subscription.rs`).
  - `GetAccountRateLimitsParams` gains an optional `threadId`, which Mainframe doesn't send.
  - `ThreadItem` changes only a description on `imageGeneration.inputImages`.
- Byte-identical, among others: `ThreadStartParams`, `ThreadResumeParams`, `ThreadForkParams`, `TurnStartParams`, `RateLimitSnapshot` and `CollabAgentTool`. Also unchanged: the separate request and response files for command, file-change and user-input approvals, and `McpServerElicitationRequestResponse`. `McpServerElicitationRequestParams` only drops `"format": "double"` from number fields in form schemas.
- Elsewhere: `codex-rs/state/migrations` ends at `0064_thread_listing_indexes.sql` at both tags, and upstream still refers to `state_5.sqlite` (CODEX-FILE-02). `models.json` adds `gpt-6.3-astra` at 272,000 tokens.

## Compatibility risks

### low — "Approval requests now go directly to you by default. Automatic review remains available through `approvals_reviewer`." (rust-v0.176.0, #66480)

Classified with it: #65236 "Default eligible OpenAI sessions to automatic approval review" and #65237 "Resolve approval reviewers from destination thread settings" (both rust-v0.175.0).

- Checklist row: CODEX-RPC-02b — `src/session_thread.rs::permission_mode_policy`. The row records that Mainframe sends no `approvalsReviewer`.
- Why it threatens the row: rust-v0.175.0 changed the default reviewer for eligible OpenAI sessions to `auto_review`, and rust-v0.176.0 changed it back to the user a day later. On a 0.175.0 install, a Mainframe chat in `acceptEdits` or `auto` (`workspace-write`) had its sandbox escapes, blocked network access and MCP approval prompts decided by Codex's reviewing subagent. Mainframe never saw the prompt and nothing errored. Current releases route to the user, so today only installs still on 0.175.0 are affected, which is why this is low. Two things make it worth closing: the default moved twice in two days, and the generated schema at rust-v0.177.3 still describes `auto_review` as the default for eligible OpenAI sessions. Sending `approvalsReviewer: "user"` explicitly pins today's behaviour. It's a valid value in both params schemas.
- Recommended regression test: add `#[test] thread_requests_name_the_user_as_approvals_reviewer` in `packages/core-rs/crates/mainframe-adapter-codex/src/thread_request_tests.rs`. Assert that the built `thread/start` and `thread/resume` params carry `"approvalsReviewer": "user"` for each permission mode.
- Verify live: .claude/skills/codex-protocol-debugger/. With a ChatGPT login, start an `acceptEdits` thread and trigger a network escalation with and without the explicit reviewer.

## Adoption opportunities

None. `thread/sample/textDelta` streams provisional text from `thread/sample`, which Mainframe doesn't call. `Turn.clientTurnId` echoes a caller-supplied id, but `TurnStartParams` gains no field to supply one.

## Relevant, no action

- "Deprecated `-c` and `--config` and restricted them to legacy configuration keys. Use dedicated flags or `config.toml` for other settings." (rust-v0.175.0, #65357) — CODEX-FLAG-01 / CODEX-FLAG-05: `codex-rs/cli/src/main.rs` at rust-v0.177.3 skips the legacy-key capture for `app-server` (`if !matches!(&cli.subcommand, Some(Subcommand::AppServer(_)))`), and the PR states the same. Mainframe passes `-c` only to `app-server`. The title run (CODEX-FLAG-04) passes no `-c`.
- #65134 Centralize CLI config flag expansion — CODEX-FLAG-01: covered by the same `app-server` exemption.
- #65578 Track legacy CLI config override usage — CODEX-FLAG-01: telemetry on the same path, skipped for `app-server`.
- "Allow local `codex exec` runs on Unix to be interrupted even when an output pipe is blocked." (rust-v0.175.0, #65099) — CODEX-FLAG-04: the title run's argv and output are unchanged.
- #66219 Handle Unix output backpressure in `codex exec` — CODEX-FLAG-04: the same.
- #65604 Fail early when codex exec needs OpenAI credentials — CODEX-FLAG-04: a title run without credentials now fails sooner, and Mainframe already falls back to the truncated first message.
- "View rate limits reported by custom model providers in `/status`." (rust-v0.175.0, #65091) — CODEX-EVT-06: `RateLimitSnapshot` is unchanged. A window of an unknown duration is dropped, as before.
- "Document streaming assistant text and reading provider-specific spending limits through the app-server API." (rust-v0.175.0, #65167, #65193) — CODEX-RPC-05: `GetAccountRateLimitsParams` gains an optional `threadId`. Mainframe omits it and gets the default provider, as before.
- #65168 Add monthly spend reads for custom model providers — CODEX-RPC-05: spend-control fields Mainframe doesn't read.
- #66340 Support Enterprise consumption plans in Codex — CODEX-FILE-03 / CODEX-RPC-05: `PlanType` gains values, and Mainframe reads the plan type as a string.
- "Ensure steering messages sent during automatic compaction reach the next model request." (rust-v0.177.0, #66531) — CODEX-RPC-09: a fix. `turn/steer` is unchanged.
- "Preserve sandbox protections for workspace metadata when resuming workers." (rust-v0.177.0, #66576) — CODEX-RPC-02b: the `sandbox` Mainframe sends now survives resume. Params are unchanged.
- "Legacy MCP servers can connect again when they reject discovery requests over HTTP or stdio." (rust-v0.176.0, #65734, #65753, #65754, #65755) — CODEX-FLAG-05: Mainframe's server answers the current handshake.
- #65600 Preserve integer precision in MCP elicitation forms — CODEX-RPC-10: only number formats inside form schemas changed. Mainframe reads `serverName`.
- #65596 Parse each app-server stdio message only once — CODEX-EVT-05: server-side input parsing. The output framing Mainframe parses is unchanged.
- #65730 Honor app-server notification filters during initialization — CODEX-RPC-01: Mainframe sets no notification filter in `initialize`.
- #65767 Skip thread store reads for loaded ephemeral threads — CODEX-RPC-08: the temporary ephemeral `thread/start` keeps its response shape.
- #65770 Skip stored title lookups when starting ephemeral threads — CODEX-RPC-06: the same.
- #65807 Preserve client turn IDs in lifecycle events and history — CODEX-EVT-01: `Turn` gains an optional `clientTurnId`, which lenient deserialization ignores.
- #66236 Expose caller-supplied turn IDs in app-server notifications and history — CODEX-EVT-01: the same field.
- #65369 Preserve client turn IDs across queueing and recovery — CODEX-EVT-01: the same field.
- #66404 Allow paginated reads before live thread metadata is indexed — CODEX-RPC-12: fewer first-page failures. The fallback to `thread/read` stays.
- #66420 Expose saved turn metadata in the app server — CODEX-RPC-12: metadata rides on `summary` turns. Mainframe asks for `itemsView: "full"`, and `ThreadTurnsListTurn` matches `Turn`.
- #66519 Bound MCP tool call arguments and errors in paginated history — CODEX-RPC-12: `McpToolCall` keeps its shape. A long `mcp__mainframe__*` argument may be cut in the first paged window, and the full `thread/read` load still fills the cache.
- #66464 Preserve command completion when an approval interrupts a turn — CODEX-CTRL-01: approval methods and item shapes are unchanged.
- #66231 Bind permission replies to live requests — CODEX-CTRL-01: server-side matching. The request and response schemas are identical at both tags.
- #66206 Route user input replies to individual prompts — CODEX-CTRL-01: `ToolRequestUserInputParams` and `ToolRequestUserInputResponse` are identical at both tags, and Mainframe already answers per question id.
- #65952 Defer loading the request_user_input tool when discoverable — CODEX-CTRL-01: the model finds the tool later. The request shape is unchanged.
- #66134 Move permission requests into the `permissions` tool namespace — CODEX-CTRL-01: a model-facing namespace. `ServerRequest` methods are identical.
- #66269 Remember MCP tool approvals when auto review falls back to the user — CODEX-RPC-10: Mainframe's server is answered through elicitation, which is unchanged.
- #65348 Support conversation-scoped MCP tool approvals — CODEX-RPC-10: MCP approvals still arrive as `mcpServer/elicitation/request`.
- #65111 Pass the last inherited turn ID when creating a fork — CODEX-RPC-07: `ThreadForkParams` is identical.
- #65359 Allow parent-aware thread ID allocation for local child agents — CODEX-EVT-07: children still report lifecycle by `threadId`.
- #65287 Enforce session ownership in V1 multi-agent tools — CODEX-ITEM-03: `CollabAgentTool` is identical.
- #65076 Require V3 workers to report results with `send_message` — CODEX-ITEM-03: the same enum, unchanged.
- #65341 Omit the turn-aborted marker when a turn goes to sleep — CODEX-FILE-01: rollout reconstruction reads tool-call records, not that marker.
- #65332 Simplify local thread reads and rollout metadata resolution — CODEX-RPC-04: `thread/read` keeps its shape.
- #66215 Allow rollout compression to retry after interruption — CODEX-FILE-01: compression to `.jsonl.zst` predates this range. `history_children.rs::is_compressed` already leaves such files to the CLI.
- #66156 Avoid extra SQLite syncs when creating local WAL databases — CODEX-FILE-02: no migration in range, and the file is still `state_5.sqlite`.
- "GPT-6.3 Astra is now the default model in the bundled catalog and is available on Amazon Bedrock and Google Vertex AI." (rust-v0.177.3, #67276) — CODEX-PROBE-02: `model/list` fields are unchanged. `context_window.rs` doesn't list `gpt-6.3-astra`, but its fallback is 272,000, the model's window in `models.json`. `known_context_window` is used only when the wire's `modelContextWindow` is absent. Add the row at the next snapshot refresh.
- "Hide unsupported Persistent reasoning options on Bedrock and Vertex AI, and Fast mode on Vertex AI." (rust-v0.177.3, #67276) — CODEX-PROBE-02: Mainframe already skips `persistent` as unknown (verified 2026-12-12 on 0.177.1), and a model without a fast tier just lacks the toggle.
- #65092 Use model-specific speeds for `/model --speed` — CODEX-FLAG-02: TUI only. Mainframe sends `serviceTier: "fast"` only when `additionalSpeedTiers` lists it.
