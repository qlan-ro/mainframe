# changelog-watch: claude 2.1.346 → 2.1.347 (2026-12-15)

Entries seen: 109 · risks: 1 · opportunities: 2 · relevant, no action: 19 · dropped as irrelevant: 87

The range is one version, 2.1.347.

## Compatibility risks

### low — "Added a warning in the last 7 days before an Enterprise Admin Console sign-in expires: at startup, on stderr in `claude -p`, and as a date in `claude auth status`" (2.1.347)

- Checklist row: CLAUDE-IO-01 — `packages/core-rs/crates/mainframe-adapter-claude/src/events.rs::classify_stderr` and `handle_stderr`
- Why it threatens the row: a stderr line that matches no ignore or notice pattern falls through to `StderrLine::Diagnostic`, and `handle_stderr` sends it to `sink.on_error`. The 2.1.347 bundle builds the warning at runtime from fragments (`organization sign-in expires in`, `login expires in`, `run claude auth login`), and none of them matches a CLAUDE-IO-01 pattern. Every Mainframe chat and title run started by an Enterprise Admin Console user in the last week before their sign-in expires would then show the warning as an error. Only that group is affected, and the failure is visible rather than silent, so this is low. The bundle strings prove the text exists. They don't prove it reaches stderr in a stream-json session, so check that before fixing.
- Recommended regression test: extend `stderr_reports_failures_and_keeps_notices_out_of_them` in `packages/core-rs/crates/mainframe-adapter-claude/src/events_tests_streams.rs`. Add a row with the warning line captured live, and expect an `info` or `warning` notice instead of an error.
- Verify live: .claude/skills/claude-protocol-debugger/. You need an Enterprise Admin Console sign-in within 7 days of expiry. Otherwise, read the expiry check in the bundle with .claude/skills/claude-source-researcher/ to get the exact line.

## Adoption opportunities

- "Added search to Claude's Artifact tool, so that it can find your artifacts by title" (2.1.347). Mainframe calls only the `list` and `read` actions over `claude mcp serve` (CLAUDE-RPC-01). A model-free title search would fit an artifact picker in Mainframe's artifact helper. It is unverified whether `claude mcp serve` exposes the new action without a model turn. Size: small.
- "Added a prompt to allow an action that auto mode blocked, shown when Claude stops without it. For a command in the terminal, press `ctrl+x y` to always allow it or `ctrl+x o` to allow it once" (2.1.347). Mainframe passes `--permission-mode auto` (CLAUDE-FLAG-01). If stream-json carries this offer as a `can_use_tool` request, CLAUDE-CTRL-01 already handles it. If it arrives as a new subtype, CLAUDE-CTRL-01's catch-all drops it, and Mainframe could show the offer as an "allow once / always" affordance after the turn ends. Confirm the shape with the protocol debugger first. Size: medium.

## Relevant, no action

- "Fixed Claude being told to carry on with its last task and ask you nothing after `/compact`, or when a compaction runs just before your new prompt" — CLAUDE-IO-02: an upstream fix behind the plain-text `/compact` Mainframe sends. The envelope doesn't change.
- "Fixed auto mode ignoring what you say when it decides what to allow: to a running subagent, in the terminal when you decline a prompt or plan, and, behind gateways, in answer to Claude's questions" — CLAUDE-CTRL-04: auto mode now reads the deny message Mainframe already sends. The answer envelope is unchanged.
- "Fixed `WebFetch` allow rules not covering pages that Claude reads through a subagent: auto mode reviewed each one, and an `ask` rule for `Agent` made them ask, or fail in `claude -p`" — CLAUDE-CTRL-01: Mainframe gets fewer `can_use_tool` requests, in the same shape.
- "Fixed MCP tools missing or out of date for a whole session when an HTTP server's first list of them is cut off, or they change while Claude Code loads them" — CLAUDE-FLAG-04: a fix for the HTTP server type Mainframe injects. Its config is unchanged.
- "Fixed sessions with `--plugin-dir`, `--mcp-config` or `--agents` still being refused after an admin removed `disableSideloadFlags` from server-managed settings" — CLAUDE-FLAG-04: affects `--mcp-config` only when an admin has changed the policy, and the fix makes it work again.
- "Fixed subagents and tools being unable to open images that you send while Claude is working" — CLAUDE-IO-03: a fix for image blocks sent with a steer. The envelope is unchanged.
- "Fixed plugins in your own `enabledPlugins` settings not loading when they weren't on your computer yet (anthropics/claude-code#76759), and claude.ai plugins never loading in short `claude -p` runs" — CLAUDE-FLAG-02: title and `/usage` runs may now load claude.ai plugins. The row's 60-second limit was set for exactly this install time.
- "Fixed every turn failing after `/effort` or a compaction behind a gateway that drops or rewrites effort settings, and turns failing behind LiteLLM when it falls back to an older model" — CLAUDE-ENV-01 / CLAUDE-CTRL-03: helps CLIProxy chats that change effort with `apply_flag_settings`. The request is unchanged.
- "Fixed plan mode in `claude -p` spending turns looking for a tool that isn't there before it gives the plan" — CLAUDE-FLAG-01: a fix for headless `--permission-mode plan`. The flags are unchanged.
- "Improved `/effort` and `ultrathink` on Bedrock, Google Cloud and the Claude apps gateway: with newer models, changing effort keeps the prompt cache, and `ultrathink` runs its turn at xhigh" — CLAUDE-CTRL-03: covers providers Mainframe doesn't route to. `effortLevel` still applies the same way.
- "Changed (breaking) Bash allow rules such as `Bash(rm *)` and `Bash(sed *)` to no longer cover those commands when `xargs` runs them: they now ask, or are refused in `claude -p`" — CLAUDE-CTRL-01: with `--permission-prompt-tool stdio` the new asks arrive as ordinary `can_use_tool` requests.
- "Changed (breaking) Agent SDK apps and Claude Code GitHub Actions: read-only Bash commands with shell syntax, such as `$` or brackets, now need the app's permission or a `Bash` allow rule" — CLAUDE-CTRL-01: Mainframe sessions run on the SDK entrypoint, so Default-mode chats will show more prompts, for commands like `echo $HOME`. They arrive through the existing `can_use_tool` path. This is a visible change in behaviour, not a parse risk.
- "Changed plan mode to ask you more often before it plans, where what you want is unclear" — CLAUDE-CTRL-04: more `AskUserQuestion` calls, which the row's answer handling already covers.
- "Changed recovery from unexplained 400 errors behind gateways and on Bedrock, Vertex and Foundry: Claude Code retries once, then turns off optional API features until `/clear`" — CLAUDE-ENV-01: CLIProxy chats may drop optional features after a 400. Nothing Mainframe parses changes.
- "Changed the wait for a first response on custom base URLs, gateways, Bedrock, Vertex and Foundry to end at 5 minutes instead of 5 to 6. To wait longer, raise `CLAUDE_STREAM_IDLE_TIMEOUT_MS`" — CLAUDE-ENV-01: Mainframe sets no stream timeout for CLIProxy chats, and the change is within a minute of the old one.
- "Added MCP tasks (long-running tool calls) in forks, in subagents in VS Code and Claude Desktop, and in both apps on Bedrock, Vertex and Foundry; `CLAUDE_CODE_DISABLE_MCP_TASKS=1` turns them off" — CLAUDE-FLAG-04: this extends where task-augmented calls work. The injected server config and its 3,900,000 ms timeout are unchanged.
- "Fixed prices such as `$20` in skills and commands being overwritten by arguments; `$N` is now one digit, so use `$ARGUMENTS[10]` for later ones (anthropics/claude-code#87109)" — CLAUDE-FILE-05: Mainframe reads skill and command files for discovery and linking but never substitutes arguments.
- "Changed a `$N` written after one or two capitals, such as `ID$1`, to stay as written in skills and commands; use `$ARGUMENTS[1]` instead" — CLAUDE-FILE-05: same reason as the previous entry.
- "Changed (breaking) `CLAUDE_CONFIG_DIR`: when it's set, `~/.claude` instructions stop loading. To keep them, add `@~/.claude/CLAUDE.md` to its `CLAUDE.md` and link its `rules` to `~/.claude/rules`" — CLAUDE-FILE-05: Mainframe never sets `CLAUDE_CONFIG_DIR` on a child. It reads the variable only to find `settings.json` in `mainframe-server/src/cli_update/latest.rs`, and that file isn't affected.

Dropped as irrelevant (87): TUI and fullscreen, VS Code, Claude Code on the web, self-hosted runner, Remote Control, Windows, Linux seccomp and macOS sandbox fixes; telemetry and OpenTelemetry; sign-in, logout, TLS and certificate changes; new slash commands (`/eval-builder`, `/desktop`, `/code-review` changes), which reach Mainframe only through the `init` command list it already rebuilds each turn; `SessionStart`, `InstructionsLoaded` and mod hooks (Mainframe consumes only `Stop` hooks, CLAUDE-EVT-10); `/rewind`, `/resume`, `--continue`, memory and Jupyter fixes; and the 403 "run /login" wording, which Mainframe shows without parsing.

## Unannounced surface changes

`binary-diff.mjs` found 16 changes, all environment variables. The report marks none as cited by the checklist, and a grep of `packages/core-rs`, `packages/app-tauri/src-tauri/src` and `docs/research/adapters` finds none of them.

- `CLAUDE_CODE_EVAL_CONFINED` (env var, added) belongs to the announced `/eval-builder`.
- `NODE_EXTRA_CA_CERTS` and `NODE_USE_SYSTEM_CA` (env vars, removed) are probably connected to the announced TLS change. Mainframe sets neither. The strings may only have moved out of the scanned shapes, which a live check hasn't ruled out.
- `CLAUDE_CODE_MAX_TURNS` (env var, removed): Mainframe never passes a turn cap.
- Three items are scanner artifacts made by joining adjacent strings: `…RESCANMONO_PATHC`, `…KEEPINGTLS` and `CLAUDE_CODE_HOST_AUTH_ENV_VARCLAUDE_CODE_USE_GATEWAY`.

No unannounced item touches a checklist surface or a "Not consumed" candidate.

Dropped from the binary diff: 16
