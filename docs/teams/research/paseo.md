# Paseo

Paseo is an "agentic development environment" for running coding agents (Claude Code, Codex, OpenCode, Pi and 35+
more through ACP) across desktop, iOS, Android, web and a CLI, all talking to one local or remote daemon
([site](https://paseo.sh/), [product doc](https://github.com/getpaseo/paseo/blob/main/docs/product.md)). It is made by a
single maintainer with community contributors and no company behind it ([site](https://paseo.sh/)). The product doc
says it is Apache-2.0 licensed ([product doc](https://github.com/getpaseo/paseo/blob/main/docs/product.md)); GitHub's
license detection reports `NOASSERTION` for the [repo](https://github.com/getpaseo/paseo) (28,248 stars at the time of
writing). Its agent concept: no persistent named bots, but any agent can orchestrate others through built-in tools,
pick worker settings from saved **Agent profiles** whose notes say when to use them, and be started by **Paseo Hub**
triggers that a team shares.

Sources: [Orchestration](https://paseo.sh/docs/orchestration), [Common workflows](https://paseo.sh/docs/orchestration-workflows),
[Agent profiles](https://paseo.sh/docs/agent-profiles), [MCP reference](https://paseo.sh/docs/mcp),
[Schedules](https://paseo.sh/docs/schedules), [Skills](https://paseo.sh/docs/skills), [Hub](https://paseo.sh/docs/hub),
[Hub concepts](https://paseo.sh/docs/hub/concepts), [Hub triggers](https://paseo.sh/docs/hub/triggers),
[Hub daemons](https://paseo.sh/docs/hub/daemons), [Hub security](https://paseo.sh/docs/hub/security),
[Hub FAQ](https://paseo.sh/docs/hub/faq), [Hosted Hub](https://paseo.sh/docs/hub/hosted), [Hub pricing](https://paseo.sh/hub),
repo docs [glossary](https://github.com/getpaseo/paseo/blob/main/docs/glossary.md),
[agent lifecycle](https://github.com/getpaseo/paseo/blob/main/docs/agent-lifecycle.md),
[permissions](https://github.com/getpaseo/paseo/blob/main/docs/permissions.md),
[hub](https://github.com/getpaseo/paseo/blob/main/docs/hub.md),
[mcp-server](https://github.com/getpaseo/paseo/blob/main/docs/mcp-server.md).

## What a bot is

There is no persistent bot or persona. The closest thing is an **Agent profile**: "a named launch bundle: provider,
model, mode, thinking option, feature values, optional system prompt, and free-text notes"
([glossary](https://github.com/getpaseo/paseo/blob/main/docs/glossary.md)).

- Created by the user in **Settings → Host → Agent profiles → New profile**, with fields name, provider, model, mode,
  thinking level, features, optional **System prompt**, and **When to use** (the notes)
  ([Agent profiles](https://paseo.sh/docs/agent-profiles)).
- Example profiles in the docs: **UI work**, **Planning**, **Review**
  ([Agent profiles](https://paseo.sh/docs/agent-profiles)).
- A profile is applied and then forgotten: "there is no selected profile, no default profile, and no drift tracking"
  ([glossary](https://github.com/getpaseo/paseo/blob/main/docs/glossary.md)). Editing a profile does not change agents
  already launched ([Agent profiles](https://paseo.sh/docs/agent-profiles)).
- The notes are written for an orchestrating agent, which reads them through the `list_profiles` tool before choosing
  how to launch a worker ([MCP reference](https://paseo.sh/docs/mcp)).
- Agents can be given a name and labels with `update_agent` ([MCP reference](https://paseo.sh/docs/mcp)). Templates,
  avatars, knowledge and suggested or bot-proposed profiles: not documented.

## Scope

- Profiles are "saved on that host", stored daemon-wide as `agentProfiles`
  ([Agent profiles](https://paseo.sh/docs/agent-profiles), [glossary](https://github.com/getpaseo/paseo/blob/main/docs/glossary.md)).
  Per-project or per-folder profiles: not documented.
- Work happens in **workspaces** (project directory, new worktree, or existing worktree)
  ([glossary](https://github.com/getpaseo/paseo/blob/main/docs/glossary.md)). Workspaces carry free-form JSON
  `metadata` such as `issues`, `summary` or `notes`, persisted across restarts ([MCP reference](https://paseo.sh/docs/mcp)).
- A Hub trigger is scoped to one target daemon and one `cwd`, plus resource filters such as `repo`, `channels` or
  Linear `project` ([Hub triggers](https://paseo.sh/docs/hub/triggers)).
- Daemon permissions are daemon-wide today; workspace-scoped grants are a planned shape, not shipped
  ([permissions](https://github.com/getpaseo/paseo/blob/main/docs/permissions.md)).

## Engine

- Any provider configured on the host; each profile can use a different provider and model
  ([Agent profiles](https://paseo.sh/docs/agent-profiles)). Model, mode and thinking can be changed on a running
  agent with `update_agent` ([MCP reference](https://paseo.sh/docs/mcp)).
- The orchestrator picks the engine per worker: `create_agent` has no profile parameter and takes a `provider/model`
  pair, with the profile fields mapped into `settings` ([MCP reference](https://paseo.sh/docs/mcp)).
- If no profile fits, the bundled `/paseo` skill tells the agent to discover providers and models and "tell you about
  the fallback" ([Skills](https://paseo.sh/docs/skills)). `/paseo-committee` prefers "different provider families when
  possible" ([Skills](https://paseo.sh/docs/skills)).
- `list_profiles` can attach quota and balance reports per profile through `usageReportIds` when usage reporting is on
  ([MCP reference](https://paseo.sh/docs/mcp)). Cost tiers: not documented.

## Autonomy and approval

- Built-in Paseo tools are on by default (**Settings → Host → Tools & prompts → Enable tools**), split into groups:
  `orchestration`, `schedules`, `changeRequests` (all `true`) and `browser` (`false`)
  ([MCP reference](https://paseo.sh/docs/mcp)). Narrowing the catalog "is not a security boundary for an agent that can
  access the host through a shell" ([MCP reference](https://paseo.sh/docs/mcp)).
- Agents can answer other agents' permission requests: `list_pending_permissions` and `respond_to_permission`
  ([MCP reference](https://paseo.sh/docs/mcp)).
- Hub triggers set `max_runtime` and `idle_timeout` per run (examples: `90m`, `10m`) and can cap replies with
  `run.outputs` (`max`, `required: true`) ([Hub triggers](https://paseo.sh/docs/hub/triggers),
  [Hub security](https://paseo.sh/docs/hub/security)).
- List tools default to `20` rows, max `100` ([MCP reference](https://paseo.sh/docs/mcp)). Delegation depth, fan-out
  and parallelism limits: not documented.

## Work flow

- An agent calls `create_agent` (asynchronous, returns at once). By default the new agent is an attached
  **subagent** in the caller's workspace; `workspaceId` places it elsewhere without changing parentage;
  `detached: true` makes an independent agent ([agent lifecycle](https://github.com/getpaseo/paseo/blob/main/docs/agent-lifecycle.md)).
  "Workspaces decide where work happens; agent parentage decides who owns the work"
  ([MCP reference](https://paseo.sh/docs/mcp)).
- Isolation: create a workspace first with `create_workspace` for a worktree, branch or PR checkout
  ([MCP reference](https://paseo.sh/docs/mcp)).
- Results: attached subagents start with a durable subscription that notifies the parent when the child settles,
  errors, needs permission, or closes while active ([MCP reference](https://paseo.sh/docs/mcp)). "Settled" means idle
  with no active turn, no pending permissions and no PR watch; heartbeats do not hold settlement
  ([agent lifecycle](https://github.com/getpaseo/paseo/blob/main/docs/agent-lifecycle.md)). Any agent can
  `subscribe_agent` to another ([MCP reference](https://paseo.sh/docs/mcp)).
- Follow-ups and peer messages: `send_agent_prompt` to any agent ID on the host, "including with agents they did not
  launch". `activeTurnBehavior` is `queue` (default: wait for the turn), `steer` or `interrupt`
  ([Common workflows](https://paseo.sh/docs/orchestration-workflows)).
- Hand-off: `/paseo-handoff` transfers a task "with a briefing: relevant files, progress, decisions, constraints, and
  acceptance criteria"; `/paseo-committee` gets two independent analyses; `/paseo-advisor` a second opinion
  ([Skills](https://paseo.sh/docs/skills)).
- Stop: `cancel_agent` aborts the run and keeps the agent; `archive_agent` soft-deletes; `kill_agent` ends it
  ([MCP reference](https://paseo.sh/docs/mcp)). After Stop, queued messages are held, not dropped
  ([agent lifecycle](https://github.com/getpaseo/paseo/blob/main/docs/agent-lifecycle.md)).
- Archive cascade: children archive with the parent, except a child in another workspace or open in a tab, which is
  detached instead ([agent lifecycle](https://github.com/getpaseo/paseo/blob/main/docs/agent-lifecycle.md)).
- Hub runs: Hub owns creation, recovery and completion. A lost create response is retried with the same execution ID
  and the daemon returns the existing agent; a crashed agent marks the run interrupted and "does not silently start a
  second agent" ([Hub daemons](https://paseo.sh/docs/hub/daemons)). An unknown delivery after restart reports
  `agent_request_outcome_unknown` instead of resending ([hub](https://github.com/getpaseo/paseo/blob/main/docs/hub.md)).

## Monitoring

- **Schedules** start a new agent on a cron cadence; **Archive on finish** is on by default
  ([Schedules](https://paseo.sh/docs/schedules)).
- **Heartbeats** send a recurring prompt into one existing agent, preserving its conversation; created or deleted only
  (`create_heartbeat`, `delete_heartbeat`), with an expiry the agent can set ("expire after two hours")
  ([Schedules](https://paseo.sh/docs/schedules), [Common workflows](https://paseo.sh/docs/orchestration-workflows)).
- PR and MR watching is a tool group (`changeRequests`) ([MCP reference](https://paseo.sh/docs/mcp)).
- Hub triggers fire on GitHub, Linear, Slack, Discord, `schedule.tick`, `webhook.received` and `manual.run`
  ([Hub triggers](https://paseo.sh/docs/hub/triggers)). Event filters (`from_users`, `repo`, `channels`, `labels`,
  `contains`, `pattern` and more, AND-combined) act as gates before any agent starts
  ([Hub triggers](https://paseo.sh/docs/hub/triggers)). Scheduled triggers "skip overlapping ticks while an earlier run
  is active" ([Hub FAQ](https://paseo.sh/docs/hub/faq)).
- Continuation: triggers default to `continuation: { mode: conversation }`, so events on the same thread, issue or PR
  continue one agent; a busy agent gets the new prompt as a steer. Other modes: `key` and `new`
  ([Hub triggers](https://paseo.sh/docs/hub/triggers)).

## Memory and knowledge

Not documented as a feature. The only persisted context is profile system prompts, profile notes and workspace
`metadata` ([Agent profiles](https://paseo.sh/docs/agent-profiles), [MCP reference](https://paseo.sh/docs/mcp)). Hub
injects issue or thread history only when the prompt includes `${{ paseo.context }}`
([Hub security](https://paseo.sh/docs/hub/security)).

## Teams and collaboration

- The daemon has its own principals and semantic permissions: `daemon.read`, `daemon.manage`, `tunnel.manage`,
  `access.manage`, `workspace.read`, `workspace.write`, `workspace.manage`, `automation.manage`, `hub.execute`.
  Owner, operator and viewer are UI presets, never stored as roles
  ([permissions](https://github.com/getpaseo/paseo/blob/main/docs/permissions.md)).
- **Paseo Hub** is an organization above daemons. Owners, admins and members all see daemons, triggers, "run history,
  and routing outcomes" ([Hub pricing](https://paseo.sh/hub)). Integrations, daemons, triggers and **Activity** belong
  to the organization ([Hub concepts](https://paseo.sh/docs/hub/concepts)).
- Enrolling a daemon gives Hub no execution authority; the machine's owner grants `hub.execute` locally and can revoke
  it with `paseo hub permissions revoke hub.execute` ([Hub security](https://paseo.sh/docs/hub/security)).
- Triggers can live in the repo as `.paseo/triggers/*.yml` and deploy with `paseo hub deploy`, so the team reviews
  them like code ([Hub](https://paseo.sh/docs/hub)).
- **Open in Paseo** links in replies open the exact agent only for signed-in organization members
  ([Hub concepts](https://paseo.sh/docs/hub/concepts)).

## UI surfaces

- Delegated workers appear in the **Subagents track** near the composer; the main agent is notified when a worker
  finishes ([Orchestration](https://paseo.sh/docs/orchestration)). A subagent in another workspace also opens as a tab
  there ([Common workflows](https://paseo.sh/docs/orchestration-workflows)).
- **Copy agent id** on an agent tab for peer messaging ([Common workflows](https://paseo.sh/docs/orchestration-workflows)).
- `background: true` hides an agent from tabs, lists, the subagent track and notifications
  ([MCP reference](https://paseo.sh/docs/mcp)).
- Schedules view in the app; Hub dashboard with **Home** checklist, **Triggers** (Form or YAML), **Activity**,
  **Integrations → Known unrouted events** ([Schedules](https://paseo.sh/docs/schedules),
  [Hosted Hub](https://paseo.sh/docs/hub/hosted), [Hub](https://paseo.sh/docs/hub)).
- Native iOS and Android apps with per-device push preferences filtered by the daemon
  ([site](https://paseo.sh/), [notifications](https://github.com/getpaseo/paseo/blob/main/docs/notifications.md)).

## Safety

- A principal can only grant authority it already holds; adding a permission "must not silently widen an existing
  principal" ([permissions](https://github.com/getpaseo/paseo/blob/main/docs/permissions.md)).
- External MCP clients need an owner-created token or an OAuth sign-in the owner approves in a Paseo client, with
  presets Read-only, Orchestrate and Full stored as explicit permissions
  ([mcp-server](https://github.com/getpaseo/paseo/blob/main/docs/mcp-server.md)).
- Hub does not sandbox the agent; external text is untrusted and provider-native restrictions go under
  `run.agent.options` ([Hub security](https://paseo.sh/docs/hub/security)). External provider triggers require a
  non-empty `from_users` ([Hub triggers](https://paseo.sh/docs/hub/triggers)).
- PR or merge gates and a global stop-all: not documented. Detaching a subagent is a manual user action only, with no
  agent-facing tool ([MCP reference](https://paseo.sh/docs/mcp)).

## Pricing

Paseo is free. Hub: self-hosted free; hosted Free at $0 with "50 agent runs a month" and "1 seat"; Pro at $15 per seat
per month with unlimited runs and no seat cap. People who only trigger agents from GitHub, Slack or Discord do not
count as seats ([Hub pricing](https://paseo.sh/hub), [Hosted Hub](https://paseo.sh/docs/hub/hosted)).

## Notable ideas for Mainframe

- **Profile notes for the coordinator** (What a bot is, Engine): a short "When to use" field the coordinator reads
  before choosing a specialist's engine is a cheap way to route work without a full bot model.
- **Parentage separate from placement** (Work flow): a child can run in another workspace yet stay owned by its parent;
  archive cascades except for children open elsewhere. Useful for bots that hand off into other projects.
- **Settled-only notifications** (Work flow, Monitoring): wake the parent only when a child is idle with no pending
  permission or PR watch, and re-notify after each permission checkpoint.
- **Heartbeat vs schedule split** (Monitoring): "continue this same agent every N minutes until done, expire after X"
  differs from "start a fresh agent on cron"; both are worth exposing to bots.
- **Idempotent dispatch** (Work flow): reuse the run ID on retry and report "outcome unknown" instead of resending, so a
  restart never doubles a bot's work.
- **Local grant for remote automation** (Teams, Safety): a shared org can target a machine only after its owner grants
  `hub.execute` locally; avoid daemon-wide grants that reach agents the automation did not create.
