<!-- Copied from https://github.com/ParadevAI/Paradev/blob/53f4b348e03c081871cdf672e44d1b520c948521/apps/docs/content/docs/orchestration.mdx (Paradev, MIT License, Copyright (c) 2025-2026 Superset Inc.). Relative links point back to that commit. -->

---
title: Agent Orchestration
description: Turn the agent you're already talking to into a coordinator of other agents. Fan out work across workspaces with the paradev:orchestrate skill.
---

<Callout type="info" title="Use when">
	the fan-out is mechanical: many similar slices, clear acceptance criteria, and results a coordinator can verify against tests. For work you want to review step by step, use the [parallel workstreams recipe](https://github.com/ParadevAI/Paradev/blob/53f4b348e03c081871cdf672e44d1b520c948521/apps/docs/content/docs/recipes/parallel-workstreams.mdx).
</Callout>

The `paradev:orchestrate` skill lets one agent coordinate workers in separate workspaces through the Paradev CLI.

![Agents working in parallel workspaces](https://raw.githubusercontent.com/ParadevAI/Paradev/53f4b348e03c081871cdf672e44d1b520c948521/images/agents-race.png)

The coordinator can be Claude Code or Codex; the workers can be any mix of agents Paradev runs.

## Install

The desktop app includes this skill. For standalone agents, see [Skills installation](https://github.com/ParadevAI/Paradev/blob/53f4b348e03c081871cdf672e44d1b520c948521/apps/docs/content/docs/skills.mdx#installation).

## What to Ask For

- **Fan out a refactor or migration** across several worktrees at once ("split this migration into independent slices and run a worker on each")
- **Hand a branch from one agent to another** with its full terminal context
- **Dispatch to a remote host** and monitor until every worker reports done or blocked

## How It Works

The coordinator uses the [Paradev CLI](https://github.com/ParadevAI/Paradev/blob/53f4b348e03c081871cdf672e44d1b520c948521/apps/docs/content/docs/cli/getting-started.mdx):

- `paradev workspaces create` for a separate branch per worker
- `paradev agents create` to launch a worker with a bounded prompt
- `paradev terminals read` / `send` to monitor progress and deliver follow-ups or dependency results

Workers finish by reporting a structured completion or blocked message, which the coordinator verifies before integrating. You review the results the same way as always: one branch and PR per worker.

Related: [Drive Paradev from Your Agent](https://github.com/ParadevAI/Paradev/blob/53f4b348e03c081871cdf672e44d1b520c948521/apps/docs/content/docs/recipes/agent-driven-superset.mdx) and [Command Your Fleet from the CLI](https://github.com/ParadevAI/Paradev/blob/53f4b348e03c081871cdf672e44d1b520c948521/apps/docs/content/docs/recipes/command-your-fleet.mdx) for worked examples, [Automations](https://github.com/ParadevAI/Paradev/blob/53f4b348e03c081871cdf672e44d1b520c948521/apps/docs/content/docs/automations.mdx) for runs on a schedule or an event, and the [MCP server](https://github.com/ParadevAI/Paradev/blob/53f4b348e03c081871cdf672e44d1b520c948521/apps/docs/content/docs/mcp-server.mdx) for agents that drive Paradev over MCP instead of the CLI.
