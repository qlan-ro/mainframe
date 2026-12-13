---
name: claude-protocol-debugger
description: Diagnose live Claude Code stream-json events, permission exchanges and discrepancies between Mainframe sessions and reloaded JSONL history.
---

# Claude protocol debugger

Use [claude-source-researcher](../claude-source-researcher/SKILL.md) for questions about CLI internals.

1. Record the configured executable's `--version`, working directory context, launch flags and whether the session resumed. Find the event and existing coverage in the [Claude checklist](../../../docs/research/adapters/claude/CONSUMED-SURFACE.md).
2. Reproduce one action with synthetic data. If Mainframe is needed, use the [isolated QA harness](../../live-qa.md) and follow the [agent rules](../../../docs/guides/agent-rules.md). Never use the installed app or its logs.
3. Compare the CLI event with the Rust adapter's output. For a reload discrepancy, match the same turn in JSONL by UUID or tool-use ID. Check the exact nesting and casing on each side.

Start in the [Claude adapter](../../../packages/core-rs/crates/mainframe-adapter-claude/src).

| Symptom | Trace |
|---|---|
| Missing live event | Check `session_spawn.rs` for the stream flags, then trace `events.rs` from `handle_stdout` to `handle_event` and the relevant sink callback. |
| Stuck permission | Match the CLI's `control_request` in `event_control.rs` to `respond_to_permission` in `session_prompt.rs` by `request_id`. For requests Mainframe sends, check `session_control.rs` instead. |
| Different after reload | Compare `user_event_tools.rs` with `history_user_entry.rs` for tool results. Trace JSONL reading and conversion in `history_reader.rs` and `history_load.rs`. |

Report the first divergence, CLI version and smallest redacted example. Keep prompts, credentials, local paths and raw transcripts out of logs and reports. Label anything you could not reproduce.

Consult [earlier probes](protocol-findings.md) or [historical binary notes](cli-binary-internals.md) only for a matching symptom. Recheck version-specific findings on the target CLI.
