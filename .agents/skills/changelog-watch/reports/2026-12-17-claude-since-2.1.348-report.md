# changelog-watch: claude 2.1.348 → 2.1.351 (2026-12-17)

Entries seen: 89 · risks: 2 · opportunities: 2 (4 entries) · relevant, no action: 25 · dropped as irrelevant: 58

2.1.350 and 2.1.351 each say only "Bug fixes and reliability improvements". The other 87 entries are in 2.1.349. The installed CLI is still 2.1.346.

**Bundle check.** I downloaded `@anthropic-ai/claude-code-darwin-arm64@2.1.351` and ran fixed-string searches on it and on the installed 2.1.346. All 34 checklist strings I tried appear in both builds. They include `can_use_tool`, `control_cancel_request`, `get_usage`, `get_context_usage`, `get_settings`, `apply_flag_settings`, `set_permission_mode`, `cancel_async_message`, `stop_task`, `session_state_changed`, `background_tasks_changed`, `command_lifecycle`, `task_notification`, `compact_boundary`, `rate_limit_event`, `fork-context-ref`, `--replay-user-messages`, `--system-prompt-snapshot`, `--allow-dangerously-skip-permissions`, the CLAUDE-ENV-01 to 03 and CLAUDE-EVT-10 env vars, `CLAUDE_CODE_TMPDIR`, `hasTrustDialogAccepted`, "Created a new Artifact at" and "Your questions have been answered".

## Compatibility risks

### low — "Fixed a resumed session sometimes running a command or edit again after Claude Code was killed or crashed in the middle of a reply: Claude is now told that it may have run already" (2.1.349)

- Checklist row: CLAUDE-EVT-03 — `src/user_event.rs::handle_user_event`; CLAUDE-FILE-04 — `src/history_converters.rs`.
- Why it threatens the row: Mainframe resumes chats whose CLI it killed: on daemon restart, and in the SIGINT fallback of CLAUDE-CTRL-03. The CLI now adds a note to such a resume. If the note arrives as a plain `user` message, without `isMeta` or `isSynthetic`, Mainframe shows CLI text as a user bubble, live and in reopened history. I couldn't find the note's wording in the bundle, so its shape is unknown. It's low because at worst one extra bubble appears after a crash.
- Recommended regression test: capture the note first. Then extend `src/events_tests_messages.rs::top_level_user_events_reach_only_their_callbacks` with the captured stdout line, and `src/history_converters_tests.rs::only_what_the_transcript_shows_is_converted` with the matching JSONL record. Assert that neither reaches the transcript as a user message.
- Verify live: .claude/skills/claude-protocol-debugger/. Start a stream-json session, kill the CLI with SIGKILL while a Bash call runs, resume with `--resume`, and record stdout and the JSONL.

### low — "Fixed skills and agents not loading from trusted folders listed in `permissions.additionalDirectories` in `.claude/settings.local.json`" (2.1.349)

- Checklist row: CLAUDE-FILE-05 — `src/skills.rs::{list_skills, list_agents}`, `src/skill_base.rs::injection`.
- Why it threatens the row: the CLI now loads skills from folders Mainframe never scans. The `init` command list (CLAUDE-EVT-01) still names them, so the picker shows them and they run. But a base directory under an additional folder matches no skill available to the session project, so the chat doesn't link the skill file. `unresolved_skill_instructions_stay_out_of_parent_and_child_messages` keeps the instructions out of the chat. It's low because only the link is missing.
- Recommended regression test: if Mainframe starts reading `additionalDirectories`, add `#[test] a_skill_from_an_additional_directory_links_to_its_file` in `src/events_tests_skills.rs`. Pin a `Base directory for this skill:` header under a temp additional folder listed in `.claude/settings.local.json`, and assert the resolved path.
- Verify live: .claude/skills/claude-protocol-debugger/, with a skill in a folder listed in `permissions.additionalDirectories`.

## Adoption opportunities

- MCP server events. 2.1.349: "Added subscribing to events from MCP servers (opt-in beta on Pro, Max and Ultra)". Mainframe's orchestration server could push a delegated task's result to the parent chat, which today waits through `chat_wait` and `task_status` with waits of about 45 seconds. It would land in `mainframe-orchestration/src/protocol.rs::initialize_result`, which declares only `tools` (CLAUDE-FLAG-04). I found no new string for the feature in the 2.1.351 bundle, and `notifications/events` was already present in 2.1.346. So whether headless stream-json sessions can opt in is unknown. Read the MCP docs page and check live first. Size: medium.
- Prompts the CLI now raises outside a tool call. Three 2.1.349 entries: "Changed the sandbox's network prompt: a command to a site you haven't allowed now fails at once; a card asks after the turn…", "Improved auto mode, when connected to Anthropic directly, to also ask you about a command it blocked in a subagent, once the subagent has finished", and "Added a sign-in prompt when an MCP server or a claude.ai connector asks for authentication during a tool call". Together with the blocked-Auto-action prompt from the 2026-12-16 pass, these are the cases where the CLI asks the user something other than `can_use_tool`. The 2.1.351 bundle has "A question about a blocked call failed" next to the sandbox text, so the CLI does treat these as questions. If stream-json carries them as a `control_request` subtype, `src/event_control.rs::handle_control_request_event` drops them today (CLAUDE-CTRL-01), and the user never sees the offer. Capture one live, then route it to a permission card. Size: small if the shape matches `can_use_tool`, medium otherwise.

## Relevant, no action

- "Added `CLAUDE_CODE_WEB_SEARCH_MODEL` to choose the model that runs web searches and summarizes the results" (2.1.349) — CLAUDE-ENV-01: optional. Mainframe already points the Haiku default at a model the proxy serves in CLIProxy chats.
- "Fixed Bash commands over 10,000 characters being blocked or asked about because a quoted heredoc… mentions a command in your `deny` or `ask` rules (regression in 2.1.347)" (2.1.349) — CLAUDE-CTRL-01: fewer spurious `can_use_tool` asks, same envelope.
- "Fixed auto mode and plan mode asking about ordinary shell commands when `permissions.blockReadsOutsideWorkingDirectories` is on…" (2.1.349) — CLAUDE-CTRL-01: fewer asks, same envelope.
- "Fixed Claude replacing a long conversation with a summary on your return after you had turned idle compaction off" (2.1.349) — CLAUDE-EVT-01: fewer unwanted compactions. The boundary event is unchanged.
- "Fixed sessions forked in VS Code or with the Agent SDK's `forkSession()` losing earlier messages after a very long message" (2.1.349) — CLAUDE-FILE-09: Mainframe copies the transcript prefix itself and resumes it with `--fork-session`.
- "Fixed Claude sometimes ignoring a request typed right after a pasted email that ends in a quoted line, in the desktop app and VS Code (regression in 2.1.347)" (2.1.349) — CLAUDE-IO-02: a fix to a regression the installed 2.1.346 never had. The envelope is unchanged.
- "Fixed Ctrl+C at an idle prompt stopping background agents for good: Claude can now resume them when you ask, also after `claude --resume`" (2.1.349) — CLAUDE-EVT-08: a resumed agent sends `task_started` again, and the tracker keys tasks by `task_id`.
- "Fixed subagents losing a very large starting prompt to auto-compaction, and a `/login` to another account resetting a 400K auto-compact window to 1M" (2.1.349) — CLAUDE-ENV-01: Mainframe never sends `/login` in a session, and the env-set window is unchanged.
- "Fixed subagents being unable to stop the background agents they started" (2.1.349) — CLAUDE-EVT-08: the task events still end with `task_notification`.
- "Fixed a skill with `context: fork` sometimes returning "Skill execution completed" or "Command completed" instead of its last text in `-p`, SDK…" (2.1.349) — CLAUDE-EVT-03: the `tool_result` now carries the real text, in the same shape.
- "Fixed `--fork-session` copies working on the original session's `/goal` while the original is still open…" (2.1.349) — CLAUDE-FILE-09: Mainframe never sets a goal.
- "Fixed an MCP server losing all its tools when one tool is malformed, on Bedrock, Vertex and Foundry, with API keys, and with servers on the newest MCP protocol" (2.1.349) — CLAUDE-FLAG-04: a fix, and Mainframe's tool list is fixed and well-formed.
- "Fixed sandboxed Monitor tool commands always asking for permission when `sandbox.autoAllowBashIfSandboxed` is on…" (2.1.349) — CLAUDE-CTRL-01: fewer asks, same envelope.
- "Fixed `-p` and SDK sessions losing a tool call when a `PreToolUse` hook deferred several in one response…" (2.1.349) — CLAUDE-CTRL-01: Mainframe registers no `PreToolUse` hook.
- "Fixed `claude -p --resume` running a tool call that a hook had deferred but giving Claude an error instead of its result…" (2.1.349) — CLAUDE-CTRL-01: same. Mainframe registers no deferring hook.
- "macOS: Fixed a repeated permission dialog about `rm` on managed Macs that block programs in the home folder (regression in 2.1.347)" (2.1.349) — CLAUDE-CTRL-01: a regression the installed 2.1.346 never had.
- "Improved cloud, `-p` and Agent SDK sessions: when a background command reaches its two-hour limit, Claude can now keep waiting for a long job, or resume it" (2.1.349) — CLAUDE-EVT-08: more `local_bash` tasks, which never hold the queue.
- "Improved background commands that are stopped because memory runs low: Claude can now restart one…" (2.1.349) — CLAUDE-EVT-08: same as the line above.
- "Changed the default limit on subagents running at once in a session from 20 to 64, or 32 with 4 GB of memory or less…" (2.1.349) — CLAUDE-EVT-08: more concurrent tasks. The tracker has no fixed limit.
- "Changed commands with a long `sleep` to run instead of being blocked, now on every provider; they move to the background at their timeout, or when you send a message" (2.1.349) — CLAUDE-EVT-08 / CLAUDE-IO-03: a steered or queued prompt can move a running command to the background as `local_bash`, which never holds the queue. The steer still folds at the next boundary.
- "Changed interactive sessions to stop loading uninstalled plugins from a project's `enabledPlugins` when its `extraKnownMarketplaces` are set up…" (2.1.349) — CLAUDE-FILE-05: Mainframe selects plugins from `installed_plugins.json`, never `enabledPlugins`.
- "Changed startup to stop downloading a plugin from your own `enabledPlugins` when only the project declares its marketplace…" (2.1.349) — CLAUDE-FILE-05: same.
- "Changed sandboxed sessions to ask before a Bash command that sets a variable runs outside the sandbox, or refuse it in `claude -p`…" (2.1.349) — CLAUDE-CTRL-01: Mainframe's chats don't pass `-p`, so the ask arrives as `can_use_tool`.
- "Changed Claude's `git status`, `diff` and `log` to ask first, except in auto mode, where you trust only a folder inside the repository…" (2.1.349) — CLAUDE-CTRL-01 / CLAUDE-FILE-06: Default chats now show a card for these commands, which Mainframe already handles. In Auto, a project whose path is a subfolder of its repository also asks, because Mainframe trusts the project path (`write_workspace_trust`), not the repository root. Worktree chats are unaffected: each worktree is its own repository top.
- "Removed `/design-login`, `/design consent` and `/design revoke`, now that standalone Claude Design has closed" (2.1.349) — CLAUDE-ENV-02: Mainframe turns the Artifact tool on with `CLAUDE_CODE_ARTIFACT=1` and never sends these commands.

Dropped (58): 2.1.350 and 2.1.351 ("Bug fixes and reliability improvements"); 17 `[VSCode]` entries; `[Claude Code on the web]` command output; the Claude Platform plugin (interactive terminals only); Bedrock and Agent Platform `deniedModels`; sandbox `$PWD` aliases, startup files in an empty folder and paths ending in a space; unicode escapes in edits; saved-edit overwrite on @-mention; screen lines after a retry; rewind menu typing; pasted lines in a question answer; IDE selection after an MCP reload; queued request on an IDE file; subagents mixing fetched pages; cloud session restarts; MCP sign-in scope (Mainframe's server uses a bearer header); `.mcpb`/`.dxt` manifests; `claude plugin test` and `claude plugin validate`; `/web-setup`; scheduled task cancel; seat and billing message; `/code-review` flag typo; `claude respawn` hint; OpenTelemetry ×4; MacBook lid-closed resend; Linux file watches and `pgrep`; Remote Control slash commands; Windows startup and Cygwin git; `PostToolUse` output for backgrounded `sleep` (Mainframe registers no `PostToolUse` hook); prompt suggestions; `/design-sync`; self-hosted runner ×2.

## Unannounced surface changes

`binary-diff.mjs --from 2.1.348 --to 2.1.351` reported 2 added env vars and nothing removed.

- `CLAUDE_CODE_WEB_SEARCH_MODEL` (env var) — announced in 2.1.349 and classified above.
- `CLAUDE_CODE_AUTO_BACKGROUND_TIMEOUT_MS` (env var) — CLAUDE-EVT-08, no action. A fixed-string search finds it in 2.1.346 too, so the extractor reported it as added by mistake. It's the timeout after which a long command moves to the background, matching the long-`sleep` entry above. Mainframe doesn't set it.

Removed and cited by the checklist: none. The extractor still finds no slash commands, flags or protocol subtypes in these ahead-of-time compiled builds, so unannounced changes of those kinds remain unknown for this range. The diff file isn't committed.

Dropped from the binary diff: 0
