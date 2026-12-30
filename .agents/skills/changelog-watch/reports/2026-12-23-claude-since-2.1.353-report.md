# changelog-watch: claude 2.1.353 → 2.1.356 (2026-12-23)

Entries seen: 162 · risks: 1 (2 entries) · opportunities: 0 (1 from the live probe) · relevant, no action: 31 · dropped as irrelevant: 129

2.1.354 has 160 of the entries. 2.1.355 and 2.1.356 say only "Bug fixes and reliability improvements". The installed CLI is 2.1.354.

**Live check.** I sent `initialize`, with no prompt, to the installed 2.1.354 on a claude.ai login, as `src/probe_models.rs` does:

- `default` and `opus` resolve to `claude-opus-5-6`, and `sonnet` to `claude-sonnet-5-6`.
- None of the three has a context size: no "NNN context" phrase in the description and no `[1m]` suffix.
- Both 5.6 models list low, medium, high, xhigh and max, with adaptive thinking. Neither reports `supportsFastMode`.
- Opus 5.5 and Sonnet 5.5 are still listed, as `overflow` entries, so the picker keeps them.

## Compatibility risks

### medium — "Added Claude Opus 5.6 (`claude-opus-5-6`), now the default Opus model on most plans and providers — 1M context, $4/$20 per Mtok" (2.1.354)

Classified with it: "Added Claude Sonnet 5.6 (`claude-sonnet-5-6`), now the default Sonnet model on most plans and providers — 1M context, $2/$10 per Mtok".

- Checklist row: CLAUDE-PROBE-02 — `src/models_catalog.rs::CURRENT_MODELS`, read by `src/models.rs::enrich_with_context_window`.
- Why it threatens the row: the catalog has neither ID, so `default`, `opus` and `sonnet` get no context window. Those are the models most chats run. Three things follow:
  - The picker drops the "· 1M" label.
  - The handoff budget uses the session's last reported window, or 128K when there is none.
  - When the probe fails, the fallback list doesn't offer 5.6 at all.

  Chats still run on 5.6. This is the same gap as todo #422 (Fable 5.1, Sonnet 5.5 and Haiku 5.5), now closed. The two new entries need `fast: false`, going by the probe on this login.
- Recommended regression test: extend `src/models_catalog_tests.rs::tagline_aliases_receive_registry_windows`. Pin `opus` → `claude-opus-5-6` and `sonnet` → `claude-sonnet-5-6` with their 2.1.354 descriptions, and assert `Some(1_000_000)`.
- Verify live: done for the probe, see above. The effect in the app is from reading the code.

## Adoption opportunities

None from the changelog. One from the live probe:

- `supportsThinkingOff` on each model entry — CLAUDE-PROBE-01. It's `false` for Opus 5.6, Sonnet 5.6, the 5.5 models and every Fable, and `true` for Opus 5, Sonnet 5 and older. Mainframe doesn't read it, so its Adaptive thinking toggle still offers "off" where the CLI says thinking can't be turned off. The field predates this range (it's in the 2.1.346 bundle). It would land in `src/probe_models.rs::apply_model_capabilities` and the picker footer. What the CLI does with `alwaysThinkingEnabled: false` on those models is unverified. Size: small.

## Relevant, no action

- "Changed Opus 5.5 and Sonnet 5.5 picks saved to your account to move to 5.6 (on Enterprise, once an admin allows it); model IDs in settings stay…" — CLAUDE-FLAG-01 / CLAUDE-CTRL-06: a chat with its own model passes `--model`. A chat that inherits follows the CLI, as intended.
- "Changed effort to start at medium on Opus 5.6 and Sonnet 5.6…" — CLAUDE-CTRL-03: Mainframe always sends `effortLevel`, and its own fallback is Medium (`mainframe-chat/src/resolve_tuning.rs`).
- "On Enterprise plans, Opus 5.6 and Sonnet 5.6 are off at first, and an admin can turn them on…" — CLAUDE-PROBE-01: the probe reports what the account resolves to.
- "Changed new sessions with fast mode on, in the terminal and VS Code, to stay on Opus 5.5 where Opus 5.6 can't run fast…" — CLAUDE-CTRL-03: Mainframe sends `fastMode: true` only for a model that reports it. The probe doesn't for Opus 5.6, so fast mode is off there until the user picks Opus 5.5.
- "Changed the default Opus to one that requires data retention, unless your organization is confirmed for zero data retention with it…" — CLAUDE-CTRL-06: a policy change on the inherited default. Mainframe reads the resolved model and doesn't choose it.
- "Added `sandbox.filesystem.ask`: paths that sandboxed commands can't open until you allow them on a prompt" — CLAUDE-CTRL-01: applies only when the user sets it. How the prompt reaches a stream-json client isn't stated. If it isn't `can_use_tool`, Mainframe would log it and drop it.
- "Fixed `claude -p --json-schema` and workflow agents with a schema reporting success when the content filter stopped the reply…" — CLAUDE-FLAG-02: Mainframe never passes `--json-schema`.
- "Fixed `claude -p --json-schema` returning no structured output when `--agent` names an agent with a `tools` list" — CLAUDE-FLAG-02: the same.
- "Fixed `claude -p` sometimes exiting before a background subagent reported back…" — CLAUDE-EVT-08: a fix. The task events are unchanged.
- "Fixed `claude -p` stopping background subagents and workflows after 10 minutes while a scheduled wakeup still kept the run open" — CLAUDE-EVT-08: a fix, same events.
- "Fixed `claude -p` sometimes staying open after background work had finished, and then ending on a second answer…" — CLAUDE-EVT-08 / CLAUDE-EVT-04: fewer unexpected follow-up turns, same `result` shape.
- "Fixed `claude -p` sometimes printing no reply when it was stopped by SIGTERM or Ctrl+C while waiting for background work" — CLAUDE-FLAG-02: the one-shots start no background work.
- "Fixed `claude -p` exiting 1 with "No messages returned from query" when a usage-limit update arrived after the result…" — CLAUDE-EVT-04 / CLAUDE-EVT-05: a fix to a false failure after `result`.
- "Fixed prompt cache misses after a restart in `claude -p` and Agent SDK sessions, caused by a hint about charts in the system prompt…" — CLAUDE-FLAG-01: cheaper resumes. Mainframe's appended prompt is unchanged.
- "Fixed conversations on the default model sometimes switching models when the login expired partway through…" — CLAUDE-CTRL-06: a fix to the inherited model.
- "Fixed a session staying on a skill's or command's `model`, meant for one turn, after you move it to the background or use `--continue` or `--resume`" — CLAUDE-CTRL-06: Mainframe already resolves and passes the model on a resume.
- "Fixed fast mode staying on for the rest of the turn and in subagents after it was switched off" — CLAUDE-CTRL-03: turning `fastMode` off now takes effect at once.
- "Fixed every message and `/compact` failing with "does not support image input" after an image reached a model that takes none…" — CLAUDE-IO-02 / CLAUDE-ENV-01: a fix that `cliproxy/` chats can benefit from.
- "Fixed an API error when a damaged PNG was read or pasted, and good images being dropped…" — CLAUDE-IO-02: the `image` block is unchanged.
- "Fixed every later message failing behind some gateways after a command printed NUL bytes…" — CLAUDE-ENV-01: a gateway fix. The env is unchanged.
- "Fixed auto mode blocking safe actions behind gateways that send the stop reason `END_TURN` in capitals" — CLAUDE-CTRL-01 / CLAUDE-ENV-01: a fix near open todo #588 (Auto mode on CLIProxy models), but it doesn't add the classifier fallback #588 asks for.
- "Fixed auto mode asking for permission when `cp`, or `sed -n` with `$` or a pattern, only reads a file through a symlink…" — CLAUDE-CTRL-01: fewer `can_use_tool` requests.
- "Fixed needless Bash permission prompts on Bedrock, Vertex, Foundry and gateways…" — CLAUDE-CTRL-01: fewer requests in `cliproxy/` chats.
- "Fixed Claude not being told that a command's long output was cut…, or that Grep and Glob results are partial when a message sent with "Send now" stopped the search" — CLAUDE-IO-03: Mainframe steers with `priority: "next"`, which stops nothing.
- "Fixed `/usage` Stats showing token totals two to three times too high…" — CLAUDE-PROBE-03: the parser reads the limit percentages, not Stats.
- "Fixed `/usage` Stats leaving out Workflow agents and the start of sessions whose transcript is over 100 MB" — CLAUDE-PROBE-03: the same.
- "Fixed background command and monitor output staying in the temp folder after a normal exit with `--no-session-persistence`…" — CLAUDE-FLAG-03 / CLAUDE-FILE-08: this removes a temporary chat's task output when its CLI exits normally. From the code, opening a finished task's output after that returns `invalid_path` in place of the text. Leaving nothing behind is what a temporary chat promises, so I didn't class it as a risk.
- "Reverted letting `SubagentStop` hooks block structured output or read it in `last_assistant_message`…" — CLAUDE-EVT-10: Mainframe consumes only `hook_event: "Stop"`.
- "Improved subagents after you decline one of their tool calls: they're less likely to look for another way to do it" — CLAUDE-CTRL-04: the deny envelope is unchanged.
- "Changed (breaking) `sonnet`: Sonnet 5.6 gives an error if `CLAUDE_CODE_EXTRA_BODY` sets thinking to `disabled` or `between_tools`…" — CLAUDE-CTRL-03: Mainframe doesn't set that variable. See `supportsThinkingOff` above for the setting it does send.
- "Changed @-mentions to leave out some symlinks that lead outside the project…" — CLAUDE-IO-02: Mainframe sends the text as typed. A mention of such a symlink may no longer attach the file.

Dropped (129): 13 `[VSCode]`, 5 Remote Control, 5 self-hosted runner, 6 Windows, 1 `[Code Review]`, 1 Linux, and the 2 "Bug fixes and reliability improvements" lines, which name no surface. The other 96 are:

- **Cloud providers and the Claude apps gateway:** 5.6 rollout, regions, defaults, fallbacks, timeouts and quota on Bedrock, Vertex, Foundry and Claude Platform on AWS.
- **Terminal UI:** the effort shortcut, scrolling, thumbnails, reduced motion, `claude agents`, `/config`, `/permissions`, `/model`, `/rewind`, `/goal`, `/feedback`, `/doctor`, start-up and resume notices.
- **Connectors, MCP and plugins:** connector file transfers (not in `-p`), MCP sign-in, `mcp_tool` hooks, npm plugins.
- **Managed settings and sign-in.**
- **Hooks other than Stop.**
- **Sandbox, worktree and shell fixes.**
- **The desktop app's Code tab.**
- **Telemetry and the `/claude-api` skill.**

## Unannounced surface changes

`binary-diff.mjs --from 2.1.353 --to 2.1.356` reported 0 changes, and that's wrong. The 2.1.356 bundle contains `VERTEX_REGION_CLAUDE_5_6_OPUS` and `VERTEX_REGION_CLAUDE_5_6_SONNET`, which 2.1.353 doesn't. Since 2.1.339 the builds pool their strings back to back, so the extractor's delimiters no longer match. Until now it returned partial results. For this range it returned none.

I replaced it with a byte search of both bundles, splitting pooled env names on their prefixes:

- Removed and cited by the checklist: none. Every flag, subtype and variable the checklist cites that is in 2.1.353 is also in 2.1.356.
- Also unchanged: "has not been trusted", "Created a new Artifact at ", "Updated the Artifact at ", the compaction preamble and "Your questions have been answered".
- Added env vars: 12. Two are the announced `VERTEX_REGION_*` names. The other 10 touch no checklist row: `CLAUDE_CC_COMMAND_TEXT_SAMPLE`, `CLAUDE_CODE_ASK_AGAIN_WHEN_NOT_CONNECTED`, `CLAUDE_CODE_HOST_OPENED_FOLDER`, `CLAUDE_CODE_REMOTE_TOOLS_CHAT_TOOLS`, `CLAUDE_CODE_SESSION_NAMED_BY_PERSON`, `CLAUDE_CODE_SHELL_NEEDS_VERDICT`, `CLAUDE_CODE_STARTER_RETRY_SAVINGS`, `CLAUDE_CODE_TIMED_MODEL_HASHES`, `CLAUDE_CODE_USE_GATEWAY_AUTH` and `DISABLE_USAGE_REPORTING`. Pooling can join a name to its neighbour, so treat these as approximate.
- 2.1.354 → 2.1.356 adds and removes no env var.

New slash commands, flags and subtypes are still unknown for this range: pooled strings give too many false matches to list them.

One older mismatch turned up: CLAUDE-PROBE-04 cites "An earlier attempt of this call already created the Artifact at <url>", and that wording isn't in the 2.1.346, 2.1.353 or 2.1.356 bundle as one string. It may be pooled in pieces or reworded, and it predates this range.

The script's diff file isn't committed.

Dropped from the binary diff: 10
