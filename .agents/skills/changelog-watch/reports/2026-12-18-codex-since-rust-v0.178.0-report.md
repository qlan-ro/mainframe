# changelog-watch: codex rust-v0.178.0 → rust-v0.179.0 (2026-12-18)

Entries seen: 156 · risks: 2 · opportunities: 2 (3 entries) · relevant, no action: 13 · dropped as irrelevant: 138

The delta is one release. rust-v0.179.0 has 16 curated bullets and 164 PR lines. 24 of those PRs are cited by a bullet and classified with it, which leaves 140 standalone PR entries.

**Schema check.** I compared `codex_app_server_protocol.v2.schemas.json` at rust-v0.178.0 and rust-v0.179.0:

- Methods: 198 at both tags, none added or removed.
- Added definitions: `WorkspaceAnnouncement`, for managed workspace announcements.
- Changed definitions: only `ConfigRequirements`, which gains the announcements. Mainframe doesn't read it.
- Everything Mainframe sends or parses is byte-identical, including `ThreadStartParams`, `TurnStartParams`, `Turn`, `ThreadItem` and the approval schemas. The experimental `isolatedDynamicTools` option (#67973) is absent from this stable file.
- `CommandExecutionRequestApprovalParams` changes only its `approvalId` doc comment (generated TypeScript and `v2/item.rs`). The meaning change behind it is the first risk below.
- `codex-rs/state/migrations` still ends at `0064_thread_listing_indexes.sql`, so the file is still `state_5.sqlite` (CODEX-FILE-02).

## Compatibility risks

### low — "Require separate approval when retrying a sandboxed command without sandbox restrictions." (#67933, rust-v0.179.0)

- Checklist row: CODEX-CTRL-01 — `src/approval_handler/intake.rs::handle_request`, `src/approval_handler/terminal_input.rs::command_request`.
- Why it threatens the row: a command that fails in the sandbox and is retried without it now raises a second `item/commandExecution/requestApproval` with the same `itemId` and its own non-null `approvalId`. The item stays open during the review. `command_request` ignores `approvalId` for anything but `writeStdin` and uses `itemId` as the tool-use ID, so both gates carry the same tool-use ID. In the code, each gate gets its own Mainframe request ID, the reply goes back by JSON-RPC ID, and the UI validates an answer against its own request, so the two shouldn't collide. Nothing pins this, though, and Mainframe's Default mode (`on-request`, `read-only`) reaches it whenever Codex escalates a command. It's low because the shapes are unchanged and a collision would show as a missing card, not lost data. Accept-for-session on the first prompt no longer covers the retry, which is intended.
- Recommended regression test: add `#[test] a_sandbox_retry_on_the_same_item_gets_its_own_gate_and_reply` in `tests/approval_handler/routing.rs`. Pin two `item/commandExecution/requestApproval` requests with `itemId: "cmd-1"`, the first with `approvalId: null` and the second with `approvalId: "sandbox-retry:1"`, under distinct JSON-RPC IDs. Assert two pending gates, and that answering the second sends its `{decision}` to the second JSON-RPC ID only.
- Verify live: .claude/skills/codex-protocol-debugger/, in a Default-mode chat with a command that writes outside the workspace.

### low — #68347 Warn once per TUI launch about deprecated `-c` overrides (rust-v0.179.0)

- Checklist row: CODEX-FLAG-01 — `src/session_spawn.rs::build_app_server_command`, `src/home.rs::apply_home`; CODEX-FLAG-05 — `src/orchestration_args.rs::apply_orchestration`.
- Why it threatens the row: Codex now calls every `-c/--config` override deprecated. The TUI warns, and the CLI counts each legacy key in `codex.cli.config_override.*` analytics (`codex-rs/utils/cli/src/override_usage.rs`). `codex app-server` still accepts and validates them (rust-v0.178.0's #67348) without a warning. Mainframe passes four: `sqlite_home`, and `url`, `bearer_token_env_var` and `tool_timeout_sec` under `mcp_servers.mainframe`. When upstream removes `-c`, chat app-servers fail to start, or start without the `mainframe` tools. That would be high, but nothing breaks in this release. Possible replacements already exist. `CODEX_SQLITE_HOME` is set next to `sqlite_home`. `thread/start` takes a free-form `config` object, which could carry the MCP server per thread. Whether it does for `mcp_servers` is unverified.
- Recommended regression test: if Mainframe moves the MCP server to `thread/start.config`, add `#[test] an_orchestration_launch_carries_the_mcp_server_in_thread_start_config` in `tests/orchestration_prompt.rs`. Pin `config.mcp_servers.mainframe.{url, bearer_token_env_var, tool_timeout_sec}` in the captured `thread/start` params, and replace `src/orchestration_args_tests.rs::launch_adds_three_config_overrides_and_the_env_token`.
- Verify live: .claude/skills/codex-protocol-debugger/. Start an app-server without `-c`, send `thread/start` with `config.mcp_servers.mainframe`, and check that the tools are listed.

## Adoption opportunities

- Isolated threads with client-supplied tools. Classified with it: #67966 "Add explicit session isolation for host-supplied instructions". The experimental `isolatedDynamicTools` option on `thread/start` requires explicit `baseInstructions` and `developerInstructions`. It exposes only the client's dynamic tools, skips configured MCP servers and local prompts, and reports the isolation mode in the response. Title generation could use it in place of the `codex exec --ephemeral --ignore-user-config` one-shot (CODEX-FLAG-04), and so could other helper threads that must not see the user's setup. It would land in `src/title_generator.rs`. An isolated thread rejects `thread/resume`. Size: medium.
- #67980 Add `--log-dir` for direct app-server launches — CODEX-FLAG-01: chat app-servers could write their logs under the chat's Codex home, which would give the protocol debugger and bug reports a per-chat log. It would land in `src/session_spawn.rs::build_app_server_command`. Size: small.

## Relevant, no action

- "Preserve read-only sandbox restrictions when accessing directories through symlinks." (#68036) — CODEX-RPC-02b: Default's `read-only` sandbox gets stricter, as intended.
- "Restore MCP tools on subsequent turns after temporary HTTP startup failures." (#67948) — CODEX-FLAG-05: Mainframe's orchestration server is an HTTP MCP server. A chat that started while the daemon was briefly unreachable gets the `mainframe` tools back on the next turn.
- #67995 Preserve delegated and scheduled prompts in turn summaries — CODEX-RPC-12: only the `summary` view changes. Mainframe asks for `full`.
- #68009 Repair interrupted thread archives during rollout scans — CODEX-FILE-01: archive repair. Import scans only `sessions/`.
- #68032 Configure skill tool deferral and description length per model — CODEX-RPC-13: affects how the model finds skills. An explicit `{type: "skill", name, path}` input is still resolved by path.
- #67977, #68274 and #68348, on `skills.list` and `skills.read` (host skills without local paths, unlisted skills read by exact name, listing across authorities) — CODEX-RPC-13: these are the model's skill tools, not the `skills/list` RPC. The RPC schema is byte-identical.
- #68283 Omit interruption markers from inherited V2 child forks — CODEX-ITEM-01: child threads carry fewer inherited markers, and Mainframe already renders the child's own items.
- #68292 Let the app server resolve permissions for new TUI sessions — CODEX-RPC-02b: TUI only. Mainframe always sends `approvalPolicy` and `sandbox`.
- #68297 Tag local compaction prompts as harness-generated content — CODEX-ITEM-01: metadata on the model request. It keeps the `user` role, and `ThreadItem` is unchanged.
- #68335 Handle oversized and malformed MCP responses with `rmcp` 3.14.0 — CODEX-FLAG-05: the client side of calls Mainframe's server answers. A fix only.
- #68365 Add subagent flags for new local `codex exec` threads — CODEX-FLAG-04: new optional flags. The title argv is unchanged.

## Unannounced surface changes

Codex ships compiled binaries, so there is no binary diff. The schema check above covers the app-server protocol.
