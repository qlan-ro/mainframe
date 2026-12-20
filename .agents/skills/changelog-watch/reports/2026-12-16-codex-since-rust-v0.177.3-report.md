# changelog-watch: codex rust-v0.177.3 → rust-v0.178.0 (2026-12-16)

Entries seen: 200 · risks: 0 · opportunities: 1 (2 entries) · relevant, no action: 34 · dropped as irrelevant: 164

The delta has two releases. rust-v0.177.4 has an empty body. rust-v0.178.0 has 16 curated bullets and 221 PR lines; 37 of those PRs are cited by a bullet and classified with it, which leaves 184 standalone PR entries. Its compare link starts at rust-v0.177.0. The PRs from 0.177.1 to 0.177.4 appear here for the first time because those releases had no PR list. The tag list confirms that no stable release between rust-v0.177.3 and rust-v0.178.0 is missing.

**Schema check.** I compared `codex_app_server_protocol.v2.schemas.json` at rust-v0.177.3 and rust-v0.178.0:

- Methods: 198 at both tags, none added or removed.
- Added definitions: 21, all for features Mainframe doesn't use: automations, browser and site tools, computer use, web MCP calls, and turn-metadata records (`ThreadTurnToolCard`, `ThreadTurnAgentActivity`, `ThreadTurnMetadataFileEdit` and others). None are removed.
- Changed definitions Mainframe reads:
  - `ThreadTurnsListResponse` gains an optional `itemsRevision`, and `ThreadResumeResponse` gains the same field.
  - `CodexErrorInfo` gains `gatewaySpendLimitExceeded`.
- Byte-identical: `ThreadStartParams`, `ThreadResumeParams`, `ThreadForkParams`, `TurnStartParams`, `TurnSteerParams`, `Turn`, `ThreadItem`, `Thread`, `UserInput`, `RateLimitSnapshot`, `CollabAgentTool`, `ApprovalsReviewer`, `SandboxPolicy` and the notification shapes in CODEX-EVT-01.
- `codex-rs/state/migrations` still ends at `0064_thread_listing_indexes.sql`, so the file is still `state_5.sqlite` (CODEX-FILE-02).

## Compatibility risks

None.

The closest call is #67348 "Validate app-server config overrides and preserve saved daemon toggles". `codex app-server` used to skip `-c` validation. It now validates every `-c` against the frozen legacy vocabulary in `codex-rs/utils/cli/src/legacy_fields.rs` and fails startup on an unknown key. The one exception is a run on the default `unix://` socket where every override is a boolean `features.*` toggle. Mainframe passes four overrides (CODEX-FLAG-01, CODEX-FLAG-05), and all four keys are in that vocabulary at rust-v0.178.0: `sqlite_home` at the top level, and `url`, `bearer_token_env_var` and `tool_timeout_sec` under `mcp_servers.*`. A value that isn't valid TOML still falls back to a plain string (`config_override.rs::entries`). It's listed under no action below. A new `-c` key added to Mainframe must now be in that list, or every chat app-server fails to start.

## Adoption opportunities

- Deferred history payloads and revision-checked reuse. Curated: "The app-server reference shows how to load images and tool output on demand when reading chat history." (#66785, #67260). Classified with it: #66798 "Expose thread item revisions for cache reuse across resume". With `experimentalApi`, clients can now:
  - set `deferImages` on paginated `thread/turns/list` summaries and `thread/items/list`, then fetch images with `thread/images/read`;
  - set `deferOutput` on `thread/items/read`;
  - compare `itemsRevision` across `thread/resume` to reuse cached item pages.

  All of it is opt-in, and images stay inline by default. CODEX-RPC-04 requests `itemsView: "full"`, which is unchanged. This would land in `src/history_page.rs` and `src/image_generation_history.rs`, and could replace part of the 64 MiB image budget's work on long histories. Size: medium.

## Relevant, no action

- "New chats default to GPT-6.3 Astra for eligible consumer and business accounts with no model configured." (#67276, #67370, #67380) — CODEX-RPC-08 / CODEX-PROBE-02: Mainframe asks the CLI which model it would use (`config/read`, then an ephemeral `thread/start`). The trial button is TUI-only. `gpt-6.3-astra` falls back to 272,000 tokens, as the 2026-12-12 report noted.
- "In supported chats, run `/goal` on its own, then send your task. Use `/persistent` to toggle Persistent mode…" (#67312–#67315) — CODEX-PROBE-02: TUI commands. The `persistent` effort is still skipped as unknown, which is a pending owner decision.
- "`/status` shows monthly spending for supported providers and gateways. Codex warns you at 70% and 85% of your spending limit." (#66752, #66772, #66783) — CODEX-RPC-05 / CODEX-EVT-06: Mainframe ignores the spend fields, and the rate-limit windows are unchanged.
- "`codex exec --json` reports previously missing tool calls, hook prompts, and subagent activity…" (#66906) — CODEX-FLAG-04: the title run doesn't pass `--json`.
- "Linux and macOS sandboxes keep protected workspace metadata read-only when writable folders overlap." (#66733, #67048, #67096), with #67130 "Keep writable roots visible when sandbox metadata cannot resolve" — CODEX-RPC-02b: the `sandbox` values Mainframe sends keep their meaning.
- #67348 Validate app-server config overrides and preserve saved daemon toggles — CODEX-FLAG-01 / CODEX-FLAG-05: all four keys Mainframe passes are in the legacy vocabulary (see above).
- #67320 Replay unfinished items when clients resume a running thread — CODEX-RPC-02 / CODEX-EVT-01: Mainframe resumes in a fresh app-server, where the thread isn't running, so it gets no replay. A replayed `item/started` would carry an item id the mapper already keys by.
- #67029 Add support for saving a second ChatGPT login — CODEX-FILE-03: the second login is stored next to the active one. `auth.json`'s active `tokens.account_id` is what the quota identity reads.
- #66999 Surface gateway spend-limit errors with actionable guidance — CODEX-EVT-09: the new `gatewaySpendLimitExceeded` value counts as no metadata, so Codex's own message is shown.
- #67279 Expose item revisions on experimental turn summary pages — CODEX-RPC-12: applies only to the summary view. Mainframe asks for `full`.
- Eight turn-metadata PRs: #66631 (generated images), #66656 (intermediate activity), #66678 (subagent activity), #66692 (web search), #66758 (file edits), #66812 (MCP tool calls), #66924 (tool cards), #66947 (hosted MCP tool cards) — CODEX-RPC-12: metadata records on `summary` turns. `Turn` and `ThreadItem` are byte-identical.
- #67353 Place additional context before `AGENTS.md` instructions — CODEX-RPC-11: only the position of `mainframe_orchestration` in the prompt changes. The `additionalContext` shape is unchanged.
- #67359 Upgrade `rmcp` to 3.12.1 and preserve MCP client compatibility — CODEX-FLAG-05: the client side of the handshake that Mainframe's server already answers.
- #67290 Unload idle V2 child threads with only progress observers — CODEX-EVT-07: an unloaded child reports `notLoaded` or `thread/closed`, and both already settle it.
- #67261 Update thread recency when `turn/steer` succeeds — CODEX-RPC-09: list ordering only. `TurnSteerParams` is identical.
- #66997 Add plugin filtering to `skills.list` — CODEX-RPC-13: an optional parameter Mainframe doesn't send.
- #66935 Add plugin metadata for grouped skill catalogs — CODEX-RPC-13: extra fields, which lenient deserialization ignores.
- #66740 Add model catalog time budgets for root Persistent turns — CODEX-PROBE-02: catalog data for the effort Mainframe skips.
- #66701, #66702, #66744, #66907 Search MCP (native fallback, local Apps gateways, discovery, an opt-in preference for local CLI threads) — CODEX-ITEM-04: opt-in. A search made through Search MCP would arrive as an `mcpToolCall` item and render as an MCP card, not a Web card.
- #66626, #66637, #66647 network approval resolution and serialization — CODEX-CTRL-01: the approval request and response schemas are identical. Prompts now arrive one at a time.
- #66749 Enforce sandbox mode allowlists for root-write profiles — CODEX-RPC-02b: this applies only under managed requirements.

## Unannounced surface changes

Codex ships compiled binaries, so there is no binary diff. The schema check above covers the app-server protocol.
