# changelog-watch: claude 2.1.346 → 2.1.348 (2026-12-16)

Entries seen: 213 · risks: 3 (5 entries) · opportunities: 1 (2 entries) · relevant, no action: 40 · dropped as irrelevant: 166

The range covers two changelog versions: 2.1.347 (109 entries) and 2.1.348 (104). The installed CLI is 2.1.346, so the 2.1.347 regressions that 2.1.348 fixes never reached this machine.

**Bundle check.** I downloaded `@anthropic-ai/claude-code-darwin-arm64@2.1.348` and searched both builds for fixed strings. All 50 checklist strings I tried are still in 2.1.348. These include the spawn flags in CLAUDE-FLAG-01 and the control subtypes in CLAUDE-CTRL-03, plus `session_state_changed`, `background_tasks_changed`, `command_lifecycle` and the env vars in CLAUDE-ENV-01 to 03. The Artifact publish wording, the AskUserQuestion result prefix, `COMPACT_SUMMARY_PREAMBLE` and the trust text are also unchanged.

## Compatibility risks

### medium — "Changed VS Code and `claude -p` to stop before a Claude plan's chat continues on a Console API key. To go on, use `/fork` in VS Code, or `--fork-session` or `--allow-account-switch` with `claude -p`" (2.1.348)

Classified with it: "Added a prompt in VS Code and background sessions before a conversation continues on a different account or organization than it started on (rolling out)" (2.1.347).

- Checklist row: CLAUDE-FLAG-01 — `src/session_spawn.rs::{build_args, append_resume_args}` (the `--resume <id>` arm). Also CLAUDE-FILE-06 (`src/trust_store.rs::read_claude_account_identity`).
- Why it threatens the row: the 2026-12-12 report raised this risk for the 2.1.341 account-switch refusal. Nobody has filed a todo for it, and the refusal now covers more cases. A chat that started on a claude.ai plan and resumes after the CLI moved to a Console API key now stops in `claude -p`, and Mainframe's sessions run headless the same way. `--allow-account-switch` and `--fork-session` are both in the 2.1.348 bundle. Mainframe passes neither on a plain resume, so every message in such a chat fails, and Mainframe has no account picker that could answer the CLI's prompt. This stays medium rather than high because the refusal should surface as a result error (#1248), but nobody has captured it on stream-json yet.
- Recommended regression test: capture the refusal live first. Then add `#[test] an_account_switch_refusal_reaches_the_user` in `packages/core-rs/crates/mainframe-adapter-claude/src/events_tests_result_errors.rs`, pin the captured line, and assert that the refusal text reaches the sink. If the fix passes `--allow-account-switch` or `--fork-session` on resume, extend the resume tests in `src/session_tests_spawn_part_1.rs` to pin the flag.
- Verify live: .claude/skills/claude-protocol-debugger/. Start a chat on a claude.ai login, switch the CLI to a Console API key, resume over stream-json and record stdout and stderr.

### low — "Added a warning on stderr when `claude -p` continues although a managed hook couldn't run, timed out or returned invalid JSON (on Windows, only with text output in a terminal)" (2.1.348)

Classified with it: "Added a warning in the last 7 days before an Enterprise Admin Console sign-in expires: at startup, on stderr in `claude -p`, and as a date in `claude auth status`" (2.1.347).

- Checklist row: CLAUDE-IO-01 — `src/events.rs::{classify_stderr, handle_stderr}`.
- Why it threatens the row: `classify_stderr` treats any line it doesn't recognise as `StderrLine::Diagnostic`, and `handle_stderr` sends that to `sink.on_error`. Both new lines are warnings, yet a chat would show them as errors. Only organisations with managed hooks or an Enterprise Admin Console sign-in see them, which is why this is low. The 2.1.348 bundle contains `organization sign-in expires in` (absent from 2.1.346). The managed-hook wording can't be read reliably from the pooled AOT strings. Mainframe's chats don't pass `-p`, so whether stream-json sessions print these lines is also unverified.
- Recommended regression test: extend `src/events_tests_streams.rs::stderr_reports_failures_and_keeps_notices_out_of_them` with both captured lines, and assert that each becomes a notice and never an error.
- Verify live: .claude/skills/claude-protocol-debugger/. Use a managed-settings file with a hook that exits with invalid JSON, start a stream-json session and record stderr.

### low — "Fixed sessions with `--plugin-dir`, `--mcp-config` or `--agents` still being refused after an admin removed `disableSideloadFlags` from server-managed settings" (2.1.347)

- Checklist row: CLAUDE-FLAG-04 — `src/orchestration_args.rs::orchestration_args`, `src/session_spawn.rs::build_args`.
- Why it threatens the row: the fix itself is harmless. The problem is the policy it reveals: when managed settings set `disableSideloadFlags`, the CLI refuses any launch that names MCP servers of its own (`sideload_flags_disabled` in the bundle, present since at least 2.1.337). Every orchestrated Claude chat passes `--mcp-config`, so in such an organisation it fails to start. This gap predates this range, and the refusal is visible rather than silent, which is why it's low. Retrying without `--mcp-config` would keep the chat usable without orchestration tools, but that's a product decision.
- Recommended regression test: capture the refusal under a managed `disableSideloadFlags: true`. Then add `#[test] a_sideload_refusal_names_the_orchestration_flag` in `src/events_tests_result_errors.rs`, pinning the captured `sideload_flags_disabled` output and asserting that the reason reaches the sink.
- Verify live: .claude/skills/claude-protocol-debugger/, with a local managed-settings file that sets `disableSideloadFlags`.

## Adoption opportunities

- Approving a blocked Auto action. 2.1.347: "Added a prompt to allow an action that auto mode blocked, shown when Claude stops without it. For a command in the terminal, press `ctrl+x y` to always allow it or `ctrl+x o` to allow it once". Classified with it: "Improved the prompt after auto mode blocks a command: commands with pipes or `&&` can now be allowed for the session, not just once" (2.1.348). In the bundle I found only terminal key hints for this prompt. If stream-json carries the offer as a `control_request` subtype or a `system` event, Mainframe could show it in Auto chats as a permission card. It would land in `src/events.rs::handle_control_request_event` (CLAUDE-CTRL-01), which drops unknown subtypes today. Check live first. Size: small if it reuses `can_use_tool`, medium otherwise.

## Relevant, no action

- "Added `attachments` to the input of `UserPromptSubmit` hooks" (2.1.348) — CLAUDE-EVT-10: hook input, which Mainframe never reads.
- "Added `CLAUDE_CODE_RESTORE_CONFIG_FROM_BACKUP`: with it set, `claude -p` restores a damaged `~/.claude.json` from its newest good backup instead of exiting" (2.1.348) — CLAUDE-FILE-06: opt-in, and the default is unchanged. Mainframe's trust write uses tmp+rename, so it can't cause the damage itself.
- "Fixed some HTTP MCP servers losing their tools after a short network loss (regression in 2.1.347)" (2.1.348) — CLAUDE-FLAG-04: a fix for a regression that the installed 2.1.346 never had.
- "Fixed every message failing on newer models behind a gateway or cloud proxy that refuses a new beta header with a 403 naming it (regression in 2.1.347)" (2.1.348), with "Changed Bedrock, Google Cloud and Claude apps gateway requests to carry one more beta header…" (2.1.347) — CLAUDE-ENV-01: only a CLIProxy chat on 2.1.347 could have hit this. The env contract is unchanged.
- "Fixed Claude restarting a background command, agent, monitor or MCP call that you had stopped, after the app restarts or you reopen the session" (2.1.348) — CLAUDE-EVT-08: a fix. The task events the queue reads are unchanged.
- "Fixed the usage limit message repeating each time a background command, scheduled task, teammate or other notice woke Claude at the limit" (2.1.348) — CLAUDE-EVT-04: fewer repeated error results, same shape.
- "Fixed messages typed during `/compact` or a `!` command being sent as separate turns, one per message" (2.1.348) — CLAUDE-EVT-11: Mainframe already holds its queue while a compaction is queued or running.
- Four Auto mode fixes in 2.1.348: "blocking steps of a plan that you had just approved…", "refusing Claude's first edit to common project files, such as `package.json`, just because your `PreToolUse` or `PermissionRequest` hooks mention them (regression in 2.1.346)", "refusing some Bash commands that delete nothing as dangerous removals", and "behind a gateway sending a message up to 13 times… (regression in 2.1.347)" — CLAUDE-CTRL-01 / CLAUDE-ENV-01: fixes to the CLI's own classifier. The `package.json` regression does affect the installed 2.1.346 in Auto chats, and updating the CLI clears it. Todo #588 (Auto on CLIProxy) is unaffected.
- "Fixed Claude waiting indefinitely when told to continue only after a background subagent completes" (2.1.348) — CLAUDE-EVT-08: a fix. `idle` still follows the follow-up turn.
- "Fixed a slow commit or push being moved to the background when a subagent reported back…" (2.1.348) — CLAUDE-EVT-08: fewer spurious `local_bash` tasks, and those never hold the queue anyway.
- "Fixed resumed sessions outside auto mode failing with a 400 at every message when a non-Claude model behind a gateway requires its earlier thinking (regression in 2.1.347)" (2.1.348) — CLAUDE-ENV-01: CLIProxy GPT chats on 2.1.347 only. Fixed.
- "Fixed plugin marketplace updates deleting your own unpushed changes in the marketplace's folder; they now go to `~/.claude/plugins/.trash` for a while" (2.1.348) — CLAUDE-FILE-05: Mainframe chooses plugins by `installPath` in `installed_plugins.json`, so it never lists a `.trash` copy.
- "Fixed custom agents, commands, and output styles in `~/.claude` disappearing from a running session when reloading them took longer than 3 seconds" (2.1.348) — CLAUDE-EVT-01: `slash_commands` in `init` stays complete.
- "Fixed "No transcript found for agent ID" when Claude messages an earlier subagent after `/branch` or after copying a session to another account" (2.1.348) — CLAUDE-FILE-04: a fix to the CLI's own lookup. Mainframe's forks copy the transcript themselves (CLAUDE-FILE-09).
- "Fixed forms from MCP servers: … HTTP tool calls timed out after 60 seconds while one was open" (2.1.348) — CLAUDE-FLAG-04: a fix. Mainframe's server sets its own 3,900,000 ms timeout, and todo #601 tracks elicitation cards separately.
- "Linux: Fixed `~/.claude.json` not being saved, and first-run setup repeating, when the file is writable but its folder is read-only, as in a sandbox" (2.1.348) — CLAUDE-FILE-06: only Linux sandboxes hit this, and Mainframe writes trust itself.
- "Improved `claude -p` and `dontAsk` mode: when a permission rule allows a program but not through `xargs`, Claude now runs the program directly instead of giving up" (2.1.348) — CLAUDE-CTRL-01: Mainframe never uses `dontAsk`.
- "Changed `claude -p` and piped runs: `!` shell lines in skills and commands that use piped arguments, beyond one plain word, are left for Claude to run; pass arguments you trust in the prompt instead" (2.1.348) — CLAUDE-IO-02: Mainframe sends a command as typed text over piped stdin. A custom command with `!` lines and arguments may now run those lines as Bash tool calls, which can prompt. Nothing Mainframe parses changes, and there's no flag to restore the old behaviour.
- "Changed the Artifact tool to publish pages and files of up to 23 MiB, up from 16 MiB…" (2.1.348) — CLAUDE-RPC-01: the preview cache allows 200 MiB per artifact (`artifact_preview/cache.rs::MAX_ARTIFACT_BYTES`).
- "Added MCP tasks (long-running tool calls) in forks, in subagents in VS Code and Claude Desktop, and in both apps on Bedrock, Vertex and Foundry; `CLAUDE_CODE_DISABLE_MCP_TASKS=1` turns them off" (2.1.347) — CLAUDE-FLAG-04: Mainframe's server declares only `tools` (`mainframe-orchestration/src/protocol.rs::initialize_result`), and its waits already return within about 45 seconds.
- "Added search to Claude's Artifact tool, so that it can find your artifacts by title" (2.1.347) — CLAUDE-RPC-01: Mainframe calls only `list` and `read`.
- "Fixed Claude being told to carry on with its last task and ask you nothing after `/compact`…" (2.1.347) — CLAUDE-PROBE-03: the full `COMPACT_SUMMARY_PREAMBLE` appears 4 times in both builds.
- "Fixed auto mode ignoring what you say when it decides what to allow…" (2.1.347) — CLAUDE-CTRL-01: a classifier fix.
- "Fixed `WebFetch` allow rules not covering pages that Claude reads through a subagent…" (2.1.347) — CLAUDE-CTRL-01: fewer `can_use_tool` asks. The envelope is unchanged.
- "Fixed MCP tools missing or out of date for a whole session when an HTTP server's first list of them is cut off…" (2.1.347) — CLAUDE-FLAG-04: a fix that helps the `mainframe` server.
- "Fixed subagents and tools being unable to open images that you send while Claude is working" (2.1.347) — CLAUDE-IO-03: images in a steered message now reach the tools. The envelope is unchanged.
- "Fixed plugins in your own `enabledPlugins` settings not loading when they weren't on your computer yet…, and claude.ai plugins never loading in short `claude -p` runs" (2.1.347) — CLAUDE-FILE-05: Mainframe reads `installed_plugins.json`, not `enabledPlugins`. One-shots may now take longer while plugins load, which `ONE_SHOT_TIMEOUT` (60 s) already allows for.
- "Fixed every turn failing after `/effort` or a compaction behind a gateway that drops or rewrites effort settings…" (2.1.347) — CLAUDE-ENV-01 / CLAUDE-CTRL-03: a fix. `apply_flag_settings` is unchanged.
- "Fixed plan mode in `claude -p` spending turns looking for a tool that isn't there before it gives the plan" (2.1.347) — CLAUDE-FLAG-01: Plan chats get their plan sooner. The argv is unchanged.
- "Improved `/effort` and `ultrathink` on Bedrock, Google Cloud and the Claude apps gateway: … changing effort keeps the prompt cache…" (2.1.347) — CLAUDE-CTRL-03: same request, better cache use.
- "Changed (breaking) `CLAUDE_CONFIG_DIR`: when it's set, `~/.claude` instructions stop loading…" (2.1.347) — CLAUDE-FILE-01: Mainframe never sets `CLAUDE_CONFIG_DIR` for its children. One older gap is worth a separate check: transcript and discovery paths assume `~/.claude`, so a user who sets `CLAUDE_CONFIG_DIR` gets no history. Only `mainframe-server/src/cli_update/latest.rs` reads the variable.
- "Changed (breaking) Bash allow rules such as `Bash(rm *)` and `Bash(sed *)` to no longer cover those commands when `xargs` runs them…" (2.1.347) — CLAUDE-CTRL-01: Mainframe passes `--permission-prompt-tool stdio`, so these commands now ask through `can_use_tool` instead of failing.
- "Changed (breaking) Agent SDK apps and Claude Code GitHub Actions: read-only Bash commands with shell syntax, such as `$` or brackets, now need the app's permission or a `Bash` allow rule" (2.1.347) — CLAUDE-CTRL-01: if the CLI counts Mainframe as an SDK app, Default chats get more `can_use_tool` asks, which Mainframe already shows as cards.
- "Changed plan mode to ask you more often before it plans, where what you want is unclear" (2.1.347) — CLAUDE-PROBE-03: "Your questions have been answered: " is unchanged in 2.1.348.
- "Changed recovery from unexplained 400 errors behind gateways…: Claude Code retries once, then turns off optional API features until `/clear`" (2.1.347) — CLAUDE-ENV-01: CLIProxy chats recover. No contract changes.
- "Changed the wait for a first response on custom base URLs, gateways, Bedrock, Vertex and Foundry to end at 5 minutes instead of 5 to 6…" (2.1.347) — CLAUDE-ENV-01: effectively the same limit for CLIProxy chats.

## Unannounced surface changes

`binary-diff.mjs --from 2.1.346 --to 2.1.348` reported 21 changes, all of them env vars. As on 2026-12-12, the extractor doesn't read the ahead-of-time compiled builds properly. It found no slash command, flag or protocol subtype in either build, and it missed the announced `CLAUDE_CODE_RESTORE_CONFIG_FROM_BACKUP`. Several names are fragments of pooled strings (`CLAUDE_CODE_HOST_AUTH_ENV_VARCLAUDE_CODE_USE_GATEWAY`, `CLAUDE_CODE_CCR_FOLD_FIRST_TURN_RESCANMONO_PATHC`).

A fixed-string search of both binaries settles each item:

- Removed and cited by the checklist: none. Every cited string checked is still present.
- Actually removed: `CLAUDE_HOOK_GATE_BEFORE`, `CLAUDE_HOOK_GATE_IMPORTS`, `CLAUDE_HOOK_GATE_SCRIPT`. These are internal hook-gate settings with no checklist row.
- Actually added: `CLAUDE_GATEWAY_KEY_EXCHANGES`, an internal gateway setting with no checklist row.
- Every other "removed" or "added" name is present in both builds, including `NODE_EXTRA_CA_CERTS`, `CLAUDE_CODE_MAX_TURNS` and `CLAUDE_CODE_DISABLE_TERMINAL_TITLE`.

Dropped from the binary diff: 21. The diff file was removed rather than committed, because it lists false removals. Unannounced changes to flags, commands and subtypes in this range remain unknown until the extractor can read AOT builds.
