# changelog-watch: claude 2.1.352 → 2.1.353 (2026-12-19)

Entries seen: 137 · risks: 0 · opportunities: 0 · relevant, no action: 30 · dropped as irrelevant: 107

All 137 entries are in 2.1.353. The installed CLI is still 2.1.346. Codex is current at rust-v0.179.0, so it has no report today.

Three entries needed a check against code or the bundle before they could be cleared:

- The `x-api-key` change affects CLIProxy chats, which set `ANTHROPIC_BASE_URL` and `ANTHROPIC_AUTH_TOKEN`. CLIProxyAPI's `internal/access/config_access/provider.go` takes the key from `Authorization: Bearer` as well as `X-Api-Key`. Mainframe's own `/v1/models` fetch (`src/cliproxy.rs::fetch_models`) already authenticates with `bearer_auth`.
- The trust dialog rewrite could have changed the stderr text that CLAUDE-IO-01 matches. The 2.1.353 bundle still has "this workspace has not been trusted. Run Claude Code interactively here once and accept the trust dialog, or set projects[…].hasTrustDialogAccepted: true", the same wording as 2.1.346.
- The HTTP MCP reconnect and notification-stream fixes don't reach Mainframe's orchestration server. `mainframe-server/src/routes/mcp.rs` is stateless: no `Mcp-Session-Id` and no SSE.

## Compatibility risks

None.

## Adoption opportunities

None new.

## Relevant, no action

- "Skills from MCP servers are now generally available" — CLAUDE-FILE-05 / CLAUDE-EVT-01: they reach the picker through the `init` command list. An MCP-served skill has no file, so the skill panel shows nothing for one, as the 2026-11-24 report found for `fromMcpServer`.
- "Added `earlier_results` to `claude -p --output-format json`…" — CLAUDE-FLAG-02: the one-shots use `--output-format text`.
- "Added retirement warnings for Claude Opus 4.1, which retires on Bedrock on January 8, 2027 and was retired on Vertex on September 14, 2026…" — CLAUDE-PROBE-02: Mainframe uses neither provider. Separately, and older than this release, `src/models_catalog.rs::OLDER_MODELS` still offers Opus 4.1 with the description "Retires August 5, 2026", a date that has passed.
- "Fixed a queued message, a background task's report or an active `/goal` restarting work you had stopped, on Bedrock, Vertex and Foundry, or with telemetry off" — CLAUDE-EVT-08: Mainframe uses none of those providers and leaves telemetry on.
- "Fixed Claude missing finished background commands and agent results when you stop background agents with Ctrl+X Ctrl+K" — CLAUDE-CTRL-03: a fix to stopping background agents. Mainframe's `stop_task` request is unchanged.
- "Fixed `claude -p` and the SDK returning an empty result when a reply switched to a fallback model partway through" — CLAUDE-FLAG-02 / CLAUDE-EVT-04: titles and the `result` event get the full reply, in the same shape.
- "Fixed `structured_output` missing from `claude -p --output-format json --json-schema`…" — CLAUDE-FLAG-02: Mainframe never passes `--json-schema`.
- "Fixed every turn failing with a 400 error when the system prompt was only whitespace" — CLAUDE-FLAG-01: Mainframe appends fixed, non-empty text and omits the flag when there is none (`src/session_spawn.rs::append_system_prompt_text`).
- "Fixed Claude being told you refused every queued tool call when you said No to one…" — CLAUDE-CTRL-04: the deny envelope is per call and unchanged. The model now sees the right record.
- "Fixed auto mode denying some actions because its safety check failed when it ran on Opus 5" — CLAUDE-CTRL-01: fewer spurious blocks in `--permission-mode auto` chats, with no protocol change.
- "Fixed file reads and searches that Claude had lined up but not started still asking for approval after you switch to auto mode" — CLAUDE-CTRL-03 / CLAUDE-CTRL-01: after `set_permission_mode`, fewer `can_use_tool` asks arrive. The envelope is the same.
- "Fixed auto mode refusing a tool call once… after a hook changed that call or an earlier one in the same reply" — CLAUDE-CTRL-01: Mainframe registers no `PreToolUse` hook. A user's own hooks get the fix.
- "Fixed permission prompts not showing why auto mode asked about a file, Chrome or a workflow" — CLAUDE-CTRL-01: `decision_reason` may be set more often, and Mainframe shows it verbatim.
- "Fixed `SubagentStop` hooks being unable to block a subagent that reports through `SubagentHandback`…" — CLAUDE-EVT-10: Mainframe consumes only `hook_event: "Stop"`.
- "Fixed attached images and files being dropped ahead of newer tool screenshots in long sessions on Bedrock, Vertex, Foundry and gateways…" — CLAUDE-ENV-01: CLIProxy chats count as a gateway session and keep their images. The env is unchanged.
- "Fixed idle compaction repeating after every pause, while freeing almost nothing…" — CLAUDE-EVT-01: fewer `compacting` statuses and boundaries, with the same shapes.
- "Fixed MCP tool calls failing with "transport dropped mid-call" or "connection closed" when only an HTTP server's notification stream had dropped…" — CLAUDE-FLAG-04: the orchestration server opens no notification stream.
- "Fixed Claude Code not reconnecting to HTTP MCP servers that answer with errors such as "Invalid session ID" after a restart" — CLAUDE-FLAG-04: the server is stateless, so a daemon restart leaves no session to invalidate.
- "Fixed a case where an MCP tool call could run twice after an HTTP server rejected another request's credentials" — CLAUDE-FLAG-04: a fix. A repeated `delegate_task` call would still dedup on its `clientRequestId`.
- "Fixed MCP tool list changes being missed…" — CLAUDE-FLAG-04: the orchestration tool list doesn't change during a session.
- "Fixed Stop not ending an MCP tool call waiting for its server to restart, or, in cloud, SDK and Remote Control sessions, a Bash command still running after a message interrupted the turn" — CLAUDE-CTRL-03 / CLAUDE-IO-03: `interrupt` now also ends a running Bash. Steering sends `priority: "next"`, which doesn't interrupt.
- "Fixed sometimes being signed out after pressing Ctrl+C at startup… while Claude Code was renewing your login" — CLAUDE-CTRL-03 / CLAUDE-FLAG-02: the SIGINT fallback and one-shot timeouts are safer during a token refresh. Nothing Mainframe sends changes.
- "Fixed instructions meant for Claude showing in the output of commands whose network access the sandbox blocked, and, in the Claude apps, in place of a nested subagent's report" — CLAUDE-EVT-03 / CLAUDE-EVT-09: a nested Agent's `tool_result` now carries its report. The block shape is unchanged.
- "Agent teams: Fixed `TaskUpdate` not warning when an agent claims a task that is still blocked" — CLAUDE-EVT-02: the warning goes into the tool result. The `TaskUpdate` input Mainframe reads is unchanged.
- "Improved the prompt after auto mode blocks a command…" — CLAUDE-CTRL-01: a terminal prompt. A block still sends no `can_use_tool`, which is the blocked-action opportunity from the 2026-12-17 report.
- "Improved auto-compact on Bedrock, Vertex and Foundry, and with telemetry off…" — CLAUDE-EVT-01 / CLAUDE-EVT-08: none of those apply to Mainframe's chats. Compaction events keep their shapes.
- "Changed `x-api-key` on requests with `ANTHROPIC_AUTH_TOKEN` and a custom `ANTHROPIC_BASE_URL`…" — CLAUDE-ENV-01: CLIProxyAPI accepts the key as `Authorization: Bearer`. See the check above.
- "Changed auto mode to show Claude the block rules from your settings…" — CLAUDE-CTRL-01: the model hits fewer blocks, with no protocol change.
- "Changed the folder trust dialog at launch to show only the folder or repository being trusted…" — CLAUDE-IO-01: the interactive dialog changed. The headless stderr warning kept its wording (see above).
- "Changed web fetches to show as a single tool call, without a subagent row under the prompt…" — CLAUDE-EVT-01 / CLAUDE-EVT-09: fewer child events for a WebFetch, and the parent tool_use is unchanged.

Dropped (107): 14 `[VSCode]`, 4 `[Claude Code on the web]`, 2 `[Code Review]`, 4 self-hosted runner, 3 Remote Control, 3 Mods, 1 Windows, 4 screen reader. The other 72: `ctrl+x d`; image thumbnails; link tooltips; hand pointer; `claude doctor` Chrome and sandbox sections; managed `sandbox` value; `pluginRedirects`; subagents in a removed start folder; `--teleport`; `find -prune -delete`; `/rewind` ×2; overwritten saved edits; `claude purge`; sandboxed HTTPS downloads; background commands on terminal close; deeply nested tool input; `--tools ""`; `sleep` and `browser_wait_for` ordering; MCP web search in auto mode; `FileChanged` hooks; Desktop compaction failures; stdio MCP stderr in the debug log; Git LFS plugin installs; Enter after `/plugin`; `plugin install --config`; `plugin validate --strict`; `CLAUDE_CONFIG_DIR` login; Team to Enterprise; managed settings behind proxies; login files that `exec`; Desktop Bash login files; Grep and Glob on missing folders; web search domains; WebFetch HTTPS notice; `@` after `/clear`; background sessions in repos without commits; `ultrathink` after a path; `claude install` exit code; cloud scheduled tasks; `/run-skill-generator`; "bash output unavailable"; subagent memory folder; sandbox network prompt; fullscreen crash; `claude agents`; WSL colors; CJK links and `pbcopy`; vim CJK words; `/diff`; urxvt scrolling; `/stats`; `rm -r` prompt folder; workflows in cloud; `--resume` desktop notes; CPU; `/claude-api`; MCP sign-in confirmation; sandbox blocked-site prompt; sandbox "always allow"; `/background` network prompt; Reduce Motion; dimmed dialogs; hidden characters as `U+` codes; notification previews; `disableAllHooks` precedence; `mcp_tool` hook `onFailure`; gateway `autoAllowBashIfSandboxed`; `plugin disable --all`; release-channel rollback; the auto mode notice removal.

## Unannounced surface changes

`binary-diff.mjs --from 2.1.352 --to 2.1.353` reported 2 added env vars and nothing removed.

- `CLAUDE_CODE_ENABLE_DEPRECATED_ADVISOR` (env var, added): dropped. The name points at a deprecated advisor feature. Mainframe doesn't set it.
- `CLAUDE_RUNNER_CHECKOUT_PATH` (env var, added): dropped. It belongs to the self-hosted runner.

The extractor still finds no slash commands, flags or protocol subtypes in these builds, so unannounced changes of those kinds remain unknown for this range. The diff file isn't committed.

Dropped from the binary diff: 2
