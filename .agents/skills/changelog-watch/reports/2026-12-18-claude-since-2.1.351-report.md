# changelog-watch: claude 2.1.351 → 2.1.352 (2026-12-18)

Entries seen: 112 · risks: 0 · opportunities: 0 · relevant, no action: 30 · dropped as irrelevant: 82

All 112 entries are in 2.1.352. The installed CLI is still 2.1.346.

Several fixes in this release cover paths Mainframe uses heavily: resumed headless sessions losing earlier turns, `-p` one-shots returning a truncated answer, and a short-lived child process signing the user out during a token refresh. Mainframe's title and quota one-shots start and stop the CLI exactly like that. None of these fixes changes a shape Mainframe parses.

I checked three consumers against the entries:

- Mainframe has no `requires_action` consumer, so the stale needs-input fix doesn't touch the queue.
- The artifact preview cache allows 200 MiB per artifact (`mainframe-server/src/routes/artifact_preview/cache.rs::MAX_ARTIFACT_BYTES`), well above the new 32 MiB publish limit.
- An unknown stderr line becomes a chat error (`src/events.rs::handle_stderr`).

## Compatibility risks

None.

## Adoption opportunities

None new. The auto-mode recursive-delete change adds one more case to the blocked-action prompt opportunity from the 2026-12-17 report.

## Relevant, no action

- "Fixed headless, SDK and cloud sessions losing their earlier conversation on resume, for example after an empty message or a background job's report" — CLAUDE-FLAG-01 / CLAUDE-FILE-04: a fix to the `--resume` path Mainframe uses. Resumed chats keep more context, in the same transcript format.
- "Fixed `claude -p` results holding only the last part of Claude's answer, or nothing when the reply ends in thinking" — CLAUDE-FLAG-02: title generation reads `-p --output-format text` stdout. Titles get the whole answer, and the empty case already falls back to the first message.
- "Fixed being signed out when another program starts Claude Code and stops it right after its first answer, while your login is being renewed" — CLAUDE-FLAG-02: this describes Mainframe's title, quota and model-probe one-shots. A fix, and the argv is unchanged.
- "Fixed `claude -p --input-format stream-json` failing with "This model does not support assistant message prefill" when a user message with empty `content` followed a reply" — CLAUDE-IO-02: chat sessions don't pass `-p`, and the envelope always carries a text or image block.
- "Fixed Claude being told that a command or edit was rejected when you pressed Esc after it had started, which could make it do the work twice" — CLAUDE-CTRL-03: Mainframe's `interrupt` now leaves the model a correct record. The request is unchanged.
- "Fixed a subagent refusing to continue after Claude stopped it, because it was told you had rejected its command" — CLAUDE-CTRL-03: `stop_task` keeps its shape.
- "Fixed background subagents in the desktop app, VS Code, `claude -p` and the SDK not resuming, after their command or Monitor finished, until the main conversation's first turn ended" — CLAUDE-EVT-08: a `task_notification` can arrive during the first turn, and the quiescence tracker already holds queued prompts for one.
- "Fixed programs started by a stopped subagent staying alive, and a subagent's result getting lost after another agent messaged it, on Bedrock, Vertex and Foundry, or with telemetry off" — CLAUDE-EVT-09: Mainframe sets none of those providers, and doesn't turn telemetry off.
- "Fixed sessions still showing as needing input after you answered Claude's question while a background agent was running" — CLAUDE-ENV-03: Mainframe reads only `idle` and `running` from `session_state_changed`.
- "Fixed plan mode asking you to approve a blank plan when Claude hadn't saved the plan to its file…" — CLAUDE-CTRL-04: fewer empty `ExitPlanMode` cards, and the answer envelope is unchanged.
- "Fixed the first turn after `/goal`, a `!` command or an MCP prompt starting without plan mode's instructions" — CLAUDE-IO-02: a typed slash command still goes as plain text.
- "Fixed built-in tool calls being refused when a `PreToolUse` hook in managed settings returned `updatedInput` with a field the tool doesn't have" — CLAUDE-CTRL-01: Mainframe registers no `PreToolUse` hook.
- "Fixed Claude repeating a connector's action, such as sending an email, when a new message from you cut it off" — CLAUDE-IO-03: steering and interrupts keep their envelopes. The model just stops repeating the action.
- "Fixed Claude not seeing why a command was flagged after you answer No to a dangerous `rm`…" — CLAUDE-CTRL-04: the deny envelope is unchanged, and the CLI now adds the reason itself.
- "Fixed Bash commands that set a shell variable, such as `X=1; ls`, briefly asking for permission… early in a session (regression in 2.1.333)" — CLAUDE-CTRL-01: fewer spurious `can_use_tool` asks, same envelope.
- "Fixed git commands asking every time below a home folder that is a git repository: the prompt now names a command that lets you trust that repository…" — CLAUDE-CTRL-01 / CLAUDE-FILE-06: only the `decision_reason` text changes. Mainframe shows it verbatim.
- "Fixed one very long message making every later message fail with "Prompt is too long" on Bedrock, Vertex, Foundry and gateways, and with telemetry off" — CLAUDE-ENV-01: CLIProxy chats are a gateway session and benefit. The env is unchanged.
- "Fixed tool calls failing with a missing parameter behind gateways that send a call's whole input at once instead of in pieces" — CLAUDE-ENV-01: same as the line above.
- "Fixed the Default, `opus` and `sonnet` models failing every turn when an `ANTHROPIC_BASE_URL` gateway refuses the newest model; turns now move to the previous one" — CLAUDE-ENV-01: proxy chats pass an explicit `--model`, and the Haiku default is set explicitly, so no alias reaches the step-down.
- "Fixed very long sessions' transcripts growing by gigabytes, and resuming slowly, because every compaction saved another list of all tool calls" — CLAUDE-FILE-04 / CLAUDE-FILE-09: history reconstruction doesn't read that list, and fork snapshots get smaller.
- "Fixed Claude Desktop sessions overwriting the signed-in account in `~/.claude.json`…" — CLAUDE-FILE-06: quota identity reads `oauthAccount` and now keeps the terminal's account.
- "Fixed skills synced from claude.ai failing with "Unknown skill" after another session renewed the login…" — CLAUDE-FILE-05: synced skills reach the picker only through the `init` command list (CLAUDE-EVT-01), which is unchanged.
- "Added support in settings files for deny and ask rules on one parameter of an MCP tool, such as `mcp__github__create_pull_request(repo:acme*)`" — CLAUDE-CTRL-04: a suggestion's `ruleContent` is still a string that Mainframe forwards verbatim.
- "Added a warning at startup when `CLAUDE_CONFIG_DIR` starts with `~`…" — CLAUDE-IO-01: Mainframe never sets the variable. A user who did would see the warning as a chat error, which names a real misconfiguration.
- "Changed auto mode to block a recursive delete that its safety check flags even if an ask rule covers it…" — CLAUDE-CTRL-01: a blocked action, which the 2026-12-17 opportunity already tracks. No `can_use_tool` change.
- "Changed commands over a minute old to move to the background when a subagent has a message, on Bedrock, Vertex and Foundry, or with telemetry off…" — CLAUDE-EVT-08: not Mainframe's providers. A moved command would be `local_bash`, which never holds the queue.
- "Changed Pro, Max and Ultra sessions with custom certificate or TLS settings: some model requests now use paths under `/v1/messages/`…" — CLAUDE-ENV-01: CLIProxy chats authenticate with `ANTHROPIC_AUTH_TOKEN`, not a subscription, so their request paths don't move.
- "Changed soon (January 5, 2027 or later): all paid subscriptions behind a proxy or custom CA will send some requests to paths under `/v1/messages/`…" — CLAUDE-ENV-01: same as the line above. Native chats don't go through a Mainframe proxy.
- "Changed subscriptions to events from MCP servers to no longer end after 30 minutes in Remote Control, VS Code and Claude Desktop sessions" — CLAUDE-FLAG-04: stream-json sessions still aren't named, so the 2026-12-17 MCP-events opportunity stays unconfirmed for headless chats.
- "Changed the Artifact tool to publish pages and files of up to 32 MiB, up from 23 MiB" — CLAUDE-RPC-01: the preview cache's 200 MiB limit covers it.

Dropped (82): 9 `[VSCode]`, 7 `[Claude Code on the web]`, 2 `[Claude Tag]`, 1 `[Code Review]`, 5 Windows, 3 self-hosted runner. The other 55: `/code-review --stack`; `pluginRedirects`; `/diff` tabs; `sandbox.network.allowLocalPorts`; fast mode on Google Cloud; `OTEL_LOG_TOOL_NAMES`; `/claude-api` Rust; `/doctor` warnings; Claude in Chrome; `builtin: not found`; npm update; message after `/clear`; workflow agents; worktree mounts; `claude purge`; backgrounding ×2; four sign-in and subscription messages; claude.ai connector auth; apps-gateway defaults ×3; `claude --agent`; `CLAUDE_CODE_EXTRA_BODY`; stopped teammate; cloud Stop; Remote Control; wake-ups; `/goal` turn limit; clear-context plan approval; classic renderer; spinner; `/` menu; tmux; mise; Grep on online files; server-managed plugins; `autoCompactWindow`; `/reload-plugins`; `/sandbox exclude`; auto-memory; `setup-token`; macOS paste; `/mcp` pending servers; auto mode on Bedrock; Node `fetch` in the sandbox; `/code-review` nits; fullscreen scroll; remote-control trust menu; `claude plugin list --json`; Desktop auto-compact; `CLAUDE_CODE_ENABLE_XAA` removal (Mainframe's MCP server uses a bearer header); `PostToolUse` empty success (no hook registered).

## Unannounced surface changes

`binary-diff.mjs --from 2.1.351 --to 2.1.352` reported 2 added and 2 removed env vars. None of the removed ones is cited by the checklist.

- `CLAUDE_CODE_ENABLE_XAA` (env var, removed) — announced in 2.1.352 and dropped above.
- `CLAUDE_CODE_HOST_AUTH_WAIT` (env var, added) — dropped. The bundle text ties it to the SDK host's `getHostAuthToken` callback, which Mainframe doesn't use.
- `CLAUDE_CODE_ASK_BEFORE_CLOUD_UPLOAD` (env var, added) — dropped. It guards the repository upload when a cloud session starts.
- `CLAUDE_CODE_PROFILE_QUERY` (env var, removed) — dropped. It's an internal profiling switch Mainframe never set.

The extractor still finds no slash commands, flags or protocol subtypes in these ahead-of-time compiled builds, so unannounced changes of those kinds remain unknown for this range. The diff file isn't committed.

Dropped from the binary diff: 3
