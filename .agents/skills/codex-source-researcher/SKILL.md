---
name: codex-source-researcher
description: Investigate Codex CLI internals from OpenAI's source code, including permissions, sandboxing, tool execution, sessions, skills, streaming, and app-server protocols. Use codex-protocol-debugger for live app-server events.
---

# Codex source researcher

Use the [official Codex repository](https://github.com/openai/codex). For a local checkout, check `git config --local --path --get mainframe.codexSource` from Mainframe. The optional key points to the checkout containing `codex-rs/`. Keep it outside Mainframe and verify its origin.

## Establish the version

Read the checkout's applicable `AGENTS.md` files before working in it. Run `git rev-parse HEAD` in the Codex checkout and record the commit used for the investigation. Compare it with the requested or installed Codex version when relevant. A checkout of the default branch does not prove what an installed release does.

If the checkout is missing, locate another checkout with the official origin or read the relevant files in the official repository. Report which source revision you used. Update or switch revisions only when the task requires it, preserving local changes.

## Source map

Paths below are relative to the Codex repository root. Verify them at the selected revision before relying on the map.

| Question | Starting point |
|---|---|
| CLI entry and command routing | `codex-rs/cli/src/` |
| Session and turn lifecycle | `codex-rs/core/src/session/` |
| Tool registration and handlers | `codex-rs/core/src/tools/` |
| Command execution | `codex-rs/core/src/exec.rs`, `codex-rs/core/src/unified_exec/` |
| Permissions and sandbox policy | `codex-rs/core/src/exec_policy.rs`, `codex-rs/core/src/exec_policy/`, `codex-rs/core/src/sandboxing/` |
| Configuration | `codex-rs/core/src/config/` |
| Skills and their dependencies | `codex-rs/core/src/skills.rs`, `codex-rs/core/src/mcp_skill_dependencies.rs` |
| Persisted rollouts | `codex-rs/core/src/rollout.rs` |
| Shared protocol events | `codex-rs/protocol/src/` |
| App-server implementation | `codex-rs/app-server/src/` |
| App-server request and response types | `codex-rs/app-server-protocol/src/` |
| Noninteractive execution | `codex-rs/exec/src/` |
| Terminal UI | `codex-rs/tui/src/` |
| TypeScript SDK | `sdk/typescript/` |

## Investigation

Search with `rg` for the concrete method, event, configuration key, or tool name. Read the implementation and trace its callers and consumers across crate boundaries. Consult nearby tests for intended behavior, distinguishing test coverage from observed runtime behavior.

Cite source paths and line numbers, and include the source commit. For shareable citations, link to `https://github.com/openai/codex/blob/<commit>/<path>#L<line>`. State where the source does not establish the answer or differs from the user's installed version.

Use the [adapter references](../../../docs/research/adapters/README.md) to trace a field to its Mainframe consumer. For installed app-server behaviour, use [codex-protocol-debugger](../codex-protocol-debugger/SKILL.md).
