# Omnara

Omnara is an open-source (Apache 2.0, about 3,497 GitHub stars) managed agent platform: a REST API, TypeScript SDK, CLI,
MCP server and dashboard. It runs agents on any model and any machine with durable state, tools, permissions and
integrations. It is Y Combinator-backed and positions itself as an alternative to Claude Managed Agents
([site](https://www.omnara.com/), [README](https://github.com/omnara-ai/omnara/blob/main/README.md)). Unlike a desktop
orchestrator, it is infrastructure for building agents. Its agent concept is an immutable **config** behind a stable
**profile**, launched as long-lived agents inside **projects**. Those agents can have subagents, shared memory stores,
schedules and Slack, Discord or GitHub presence.

Sources: [README](https://github.com/omnara-ai/omnara/blob/main/README.md),
[configuration](https://docs.omnara.com/agents/configuration),
[concepts](https://docs.omnara.com/concepts),
[permissions](https://docs.omnara.com/tools/permissions),
[interactions](https://docs.omnara.com/events/interactions.md),
[budgets](https://docs.omnara.com/organization/budgets.md),
[members](https://docs.omnara.com/organization/members.md),
[pricing](https://www.omnara.com/pricing).

## What a bot is

- Config fields are `instruction` (required), `model`, `tools`, `mcp`, `machine_sources`, `skills`, `subagents`,
  `max_subagents`, `max_depth`, `agents`, `memory_stores`, `code_mode`, `git_credentials` and
  `interaction_handlers` ([configuration](https://docs.omnara.com/agents/configuration)).
- Configs are immutable (`acfg_…`). A **profile** (`aprf_…`) is a stable name that points to a config.
  - Updating a profile bumps `current_generation`. Future launches use the new config, and running agents keep theirs.
  - `expected_current_config_id` guards against conflicting edits with a `409` (same source).
- No avatar or persona fields are documented. Example agents include an SRE agent, a PR review agent and a Slack
  coding agent ([README](https://github.com/omnara-ai/omnara/blob/main/README.md)).
- Agents are created through the API, the CLI, the dashboard **New agent** flow, or the `setup-omnara-agent` skill from
  a coding agent ([README](https://github.com/omnara-ai/omnara/blob/main/README.md),
  [budgets](https://docs.omnara.com/organization/budgets.md)).

## Scope

- The hierarchy is organisation, then project, then agents, configs and profiles. "a project can use a resource only if
  it owns it or holds an explicit grant" ([concepts](https://docs.omnara.com/concepts)).
- Skills and secrets can be owned at org, project or user level. The advice is to own each at the narrowest scope that
  needs it and then grant outward (same source).
- Folder scoping: not documented. Each machine source sets a `cwd` ([configuration](https://docs.omnara.com/agents/configuration)).

## Engine

- Bring your own keys for OpenAI, Anthropic, OpenRouter, Bedrock, LiteLLM, Ollama or compatible endpoints
  ([README](https://github.com/omnara-ai/omnara/blob/main/README.md)).
- Model settings include `reasoning.effort`, `context_window_tokens` and `cache_retention` (`none`, `short` default,
  `long`) ([configuration](https://docs.omnara.com/agents/configuration)).
- A subagent entry can override `model` and append to `instruction`, so a cheaper model can run delegated work (same
  source).
- "Live config changes": the model, tools, permissions or instructions of a running agent change at its next model
  call ([README](https://github.com/omnara-ai/omnara/blob/main/README.md)).

## Autonomy and approval

- Tool permission modes are `always_allow`, `always_ask` and `always_deny`.
- Defaults: built-in tools `always_allow`, MCP tools `always_ask`, custom tools `always_allow`
  ([permissions](https://docs.omnara.com/tools/permissions)).
- An `always_ask` call waits in `awaiting_permission` until a person resolves the interaction. No timeout is
  documented. Resolution is first-writer-wins
  ([interactions](https://docs.omnara.com/events/interactions.md)).
- Subagent limits: `max_subagents` caps active subagents, and `max_depth` is at most 8 with a default of 1. "Depth is
  carried into every subagent config and can't be raised by a subagent". There is also a per-entry `max_instances`
  ([configuration](https://docs.omnara.com/agents/configuration)).
- Budgets can apply to org, project, profile or top-level agent (see Safety).

## Work flow

- Subagent `type` is `profile` or `self`. The parent uses `stop_agent`, `list_agents`, `read_agent` and
  `send_agent_message` to spawn, stop, list, read and message subagents.
- "The final answer is sent back automatically". Questions and failures appear in the parent's timeline.
  `archive_after_idle_minutes` archives idle subagents
  ([configuration](https://docs.omnara.com/agents/configuration)).
- Subagents share the parent's machines. They do not inherit integration tools, handlers or Git credentials.
  Archiving a parent archives its subagents (same source).
- Peer messaging is configured under `agents` with `agent_ids`, `agent_profile_ids` or `all_project_agents`. "Access is
  one-way, so each side needs permission to reply". "A subagent can reach only the subagents it spawned itself" (same
  source).
- Durable state: every step is saved in Postgres, so an agent resumes after crashes "and crash recovery doesn't rerun
  tools" ([README](https://github.com/omnara-ai/omnara/blob/main/README.md)).
- Stop or archive cancels in-flight interactions
  ([interactions](https://docs.omnara.com/events/interactions.md)).

## Monitoring

- Cron triggers with time zones can message an existing agent, launch one from a profile, or start a new Slack or
  Discord thread ([README](https://github.com/omnara-ai/omnara/blob/main/README.md)).
- Delayed self-input: agent inputs accept `scheduled_for`. Waiting inputs can be listed and cancelled
  ([llms index](https://docs.omnara.com/llms.txt),
  [create input](https://docs.omnara.com/api-reference/endpoints/agents/create-agent-input.md)).
- GitHub can start an agent when a PR opens or someone mentions it
  ([README](https://github.com/omnara-ai/omnara/blob/main/README.md)).
- Gates that avoid model wakes: not documented.

## Memory and knowledge

- Memory stores are project-owned file stores mounted at `/memory/<store-name>/…`.
  - Each agent attaches a store with `read` or `read_write` access.
  - Writes need both the attachment and the store's `agent_access` set to `read_write`.
  - Several agents can share a store.
  - "Files keep only current contents (no edit history)". Replacing a file needs `--expected-digest`
    ([configuration](https://docs.omnara.com/agents/configuration)).
- Skills package instructions and files, and are loaded on demand
  ([README](https://github.com/omnara-ai/omnara/blob/main/README.md)).
- When memory is captured, and by whom, is left to the agent. No capture rules are documented.

## Teams and collaboration

- Org roles are `owner`, `admin` and `member`. Project roles are `admin`, `developer`, `operator` and `viewer`.
  - `operator` can launch agents, send inputs, resolve interactions and stop work, but cannot change configs
    ([members](https://docs.omnara.com/organization/members.md)).
- Visibility follows project access. Per-user private conversations are not documented (same source).
- One deployment can serve many organisations ([README](https://github.com/omnara-ai/omnara/blob/main/README.md)).

## UI surfaces

- In the dashboard, conversations show live interaction cards: Allow/Deny with an optional reason, and question
  forms ([interactions](https://docs.omnara.com/events/interactions.md)).
- In Slack and Discord, mentioning the bot starts an agent in a thread, where it "replies, asks questions, and
  requests approvals" ([README](https://github.com/omnara-ai/omnara/blob/main/README.md)).
- Streaming and webhooks are available for custom UIs (same source). A mobile app is not documented.

## Safety

- Budget `interval` is `day`, `week`, `month` or `lifetime` (UTC), with `amount_usd`.
  - On exceed, new model calls in that scope stop, including subagent calls.
  - Overshoot is at most one call per running agent.
  - The agent names the broadest budget reached.
  - Only org owners and admins can set budgets ([budgets](https://docs.omnara.com/organization/budgets.md)).
- Resolving an interaction with `cancel_open_interactions: true` supersedes pending prompts
  ([interactions](https://docs.omnara.com/events/interactions.md)).
- Merge gates and a global stop-all are not documented.

## Pricing

- The platform fee is $0, with no per-seat fees.
- Managed models are billed at provider rates. Managed machines cost $0.0414 per GiB-hour of runtime.
- Omnara credits carry a 5% service fee. Self-hosting is free, and Enterprise is custom
  ([pricing](https://www.omnara.com/pricing)).

## Notable ideas for Mainframe

- **Immutable config plus a moving profile** (What a bot is): editing a bot only affects new launches, while running
  work keeps the version it started with. This avoids mid-task drift.
- **Depth carried down and not raisable** (Autonomy): `max_depth` (default 1, max 8) is copied into every child. A
  direct model for hand-off depth limits.
- **One-way messaging grants** (Work flow): a bot can message another only if configured, and replies need the
  reverse grant. This is useful for "control over other chats".
- **Per-bot memory access modes** (Memory): shared stores attach as `read` or `read_write` per bot.
- **Budget overshoot bound** (Safety): in-flight calls finish, and the overshoot is capped at one call per running
  agent. The message names the broadest budget hit.
