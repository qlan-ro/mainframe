---
name: claude-source-researcher
description: Trace Claude Code CLI implementation questions through a local TypeScript source snapshot. Use claude-protocol-debugger for live events and installed CLI behaviour.
---

# Claude Code source researcher

Use a source snapshot supplied for the task or check `git config --local --path --get mainframe.claudeSource` from Mainframe. The optional key points to the checkout containing `src/`. Keep the checkout outside Mainframe. Read its applicable instructions and record the commit or snapshot date.

If source is unavailable, state the gap. Use the [adapter references](../../../docs/research/adapters/README.md) for known dependencies and [claude-protocol-debugger](../claude-protocol-debugger/SKILL.md) for permitted runtime checks.

## Source map

Paths are relative to the snapshot's `src/`. Verify them at the selected revision.

### Core Engine
| File | Purpose |
|------|---------|
| `QueryEngine.ts` | LLM API calls, streaming, tool-call loops, retry logic, token counting |
| `Tool.ts` | Base tool types, input schemas, permission models |
| `commands.ts` | Slash command registry and execution |
| `context.ts` | System/user context collection for prompts |
| `cost-tracker.ts` | Token cost tracking |
| `history.ts` | Session JSONL read/write |
| `setup.ts` | CLI initialization and config |
| `main.tsx` | CLI parser and React/Ink renderer |

### Key Directories
| Directory | Purpose |
|-----------|---------|
| `tools/` | Tool implementations including Bash, FileRead, FileEdit, Grep, Agent and MCP |
| `commands/` | Slash commands including /compact, /mcp and /config |
| `hooks/toolPermission/` | Permission modes, rule matching and classification |
| `services/` | API client, MCP, OAuth, LSP, analytics and compaction |
| `bridge/` | IDE integration over WebSocket via `--sdk-url` |
| `components/` | Ink terminal UI components |
| `coordinator/` | Multi-agent orchestration |
| `types/` | TypeScript type definitions |
| `utils/permissions/` | Permission modes, rule evaluation, classifier decisions |
| `state/` | State management |
| `skills/` | Skill system implementation |
| `plugins/` | Plugin system |
| `memdir/` | Persistent memory system |
| `tasks/` | Task management |
| `remote/` | Remote sessions |
| `server/` | Server mode |
| `keybindings/` | Keybinding config |
| `schemas/` | Zod config schemas |

## Investigation

Search the snapshot with `rg` for the event, type or literal. Read the surrounding implementation and follow its calls and imports.

| Question Type | Where to Look |
|---------------|---------------|
| How does tool X work? | `tools/<ToolName>.ts` or grep for `name: "ToolName"` |
| Permission/approval logic | `utils/permissions/`, `hooks/toolPermission/` |
| What slash command does Y? | `commands/` directory |
| Protocol/event format | `bridge/`, `types/`, grep for event name |
| How does streaming work? | `QueryEngine.ts` |
| MCP integration | `services/mcp/` |
| Session/history format | `history.ts` |
| Feature flags | Search for `feature(` and `bun:bundle` compile-time flags |
| OAuth/auth flow | `services/oauth/` |
| How is context built? | `context.ts` |
| Agent/subagent spawning | `tools/AgentTool`, `coordinator/` |
| Compaction/context window | `services/compact/` |

## Evidence

Cite files and line numbers for each finding. Trace the relevant event or field to Mainframe's consumer when applicable. Distinguish the snapshot from the installed version. For example, the March 2026 snapshot cannot establish how a newer release behaves. Report what remains unverified.
