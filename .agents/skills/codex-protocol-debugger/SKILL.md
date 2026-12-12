---
name: codex-protocol-debugger
description: Diagnose live Codex app-server requests, approvals, notifications and schema mismatches in Mainframe's Rust adapter.
---

# Codex protocol debugger

Use [codex-source-researcher](../codex-source-researcher/SKILL.md) for questions about upstream implementation.

1. Record the configured executable's `--version` and find the method and existing coverage in the [Codex checklist](../../../docs/research/adapters/codex/CONSUMED-SURFACE.md).
2. For a field mismatch, run `codex app-server generate-ts --out <fresh-directory>` with that executable. Generate a second copy with `--experimental` if relevant. Search by method, then follow the referenced types. A schema describes declared fields. Verify what the server accepts, emits or persists with a matching probe.
3. Reproduce one action with synthetic data. If Mainframe is needed, use the [isolated QA harness](../../live-qa.md) and follow the [agent rules](../../../docs/guides/agent-rules.md). Never use the installed app or its logs.

For a direct stdio probe, send `initialize` with the same capabilities as `session_spawn.rs`, wait for its response, then send `initialized`. Stop as soon as the question is answered. Schema and handshake checks need no model turn.

Trace the exchange in the [Codex adapter](../../../packages/core-rs/crates/mainframe-adapter-codex/src). Start with `jsonrpc/dispatch.rs` to distinguish replies, server requests and notifications.

| Symptom | Trace |
|---|---|
| Start and resume differ | Compare the shared fields in `session_thread.rs` with the branches in `thread_request.rs`. Match each reply or error to the outgoing request ID. |
| Approval hangs | Follow the server request ID through `session_lifecycle.rs` and `approval_handler.rs` to the reply. |
| Event disappears | Match the method, thread, turn and item IDs to `event_mapper.rs` (`handle_notification`). Check deserialization before tracing the sink callback. |

Report the CLI version, negotiated capabilities, first divergence and smallest redacted example. Separate observations from untested assumptions. Keep prompts, credentials, local paths and raw transcripts out of logs and reports.
