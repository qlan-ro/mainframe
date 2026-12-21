# Kandev

Kandev is an open-source (AGPL-3.0, about 1,298 GitHub stars) self-hosted "workbench for coding agents" from kdlbs. It
has a Go backend and a web UI, plus a desktop app, mobile web access, Docker, SSH, Sprites and Kubernetes executors. It
drives about 20 agent CLIs, mostly over ACP ([site](https://kandev.ai/),
[README](https://github.com/kdlbs/kandev/blob/main/README.md)). Its agent concept has two layers:

- In regular Kanban, a **coordinator** agent can split work into sessions and subtasks through the task MCP.
- The experimental **Office mode** adds persistent agent teams: named identities with roles, reporting lines,
  instructions, skills, memory, permissions, budgets and routines, led by a CEO coordinator.

Sources: [README](https://github.com/kdlbs/kandev/blob/main/README.md),
[office.md](https://github.com/kdlbs/kandev/blob/main/docs/public/office.md),
[office-agents.md](https://github.com/kdlbs/kandev/blob/main/docs/public/office-agents.md),
[office-getting-started.md](https://github.com/kdlbs/kandev/blob/main/docs/public/office-getting-started.md),
[office-tasks.md](https://github.com/kdlbs/kandev/blob/main/docs/public/office-tasks.md),
[office-operations.md](https://github.com/kdlbs/kandev/blob/main/docs/public/office-operations.md),
[office-routines.md](https://github.com/kdlbs/kandev/blob/main/docs/public/office-routines.md),
[coordinator.md](https://github.com/kdlbs/kandev/blob/main/docs/public/coordinator.md),
[coordination.md](https://github.com/kdlbs/kandev/blob/main/docs/public/coordination.md),
[team-access.md](https://github.com/kdlbs/kandev/blob/main/docs/public/team-access.md).

## What a bot is

- An **Office agent** is "a persistent identity with a name, role, instructions, skills, permissions, and history".
  - An **execution profile** picks the CLI, model and launch settings. An **executor** picks where the agent runs.
  - "Changing a provider does not create a new Office team member"
    ([office.md](https://github.com/kdlbs/kandev/blob/main/docs/public/office.md)).
- Fields on create: unique name, role, **Reports to**, **Max concurrent**, executor preference and a monthly budget
  (0 means no agent-level limit). Pages include Instructions (multiple files plus an entry file), Skills, Permissions,
  Memory, Runs, Dashboard and Channels
  ([office-agents.md](https://github.com/kdlbs/kandev/blob/main/docs/public/office-agents.md)).
- Roles are CEO, Worker, Specialist, Assistant, Security, QA and DevOps. "CEO agents are top-level and cannot report to
  another agent". The **Org** view shows the topology (same source).
- The setup wizard creates the coordinator, named **CEO** by default, with a starter task. That task asks it to
  inspect repos, propose projects and a team, and "wait for human approval before follow-up work"
  ([getting started](https://github.com/kdlbs/kandev/blob/main/docs/public/office-getting-started.md)).
- Agent-proposed hires go through approval: "Workspace governance requests, such as hiring an agent or changing
  skills, have their own human approval controls"
  ([office-tasks.md](https://github.com/kdlbs/kandev/blob/main/docs/public/office-tasks.md#handle-human-requests)).

## Scope

- An **Office workspace** holds the team, projects, tasks, routines and settings. Switching workspaces "does not stop
  another workspace's agents" ([office.md](https://github.com/kdlbs/kandev/blob/main/docs/public/office.md)).
- A **project** supplies repository sources and execution defaults
  ([office.md](https://github.com/kdlbs/kandev/blob/main/docs/public/office.md)).
- Chat scope per agent:
  - Chat with an agent covers "up to 500 of the employee's most recently updated unfinished assignments in the
    selected project".
  - **Project access in chat** lets the agent read other cards' documents and comments
    ([office-agents.md](https://github.com/kdlbs/kandev/blob/main/docs/public/office-agents.md#chat-with-an-agent)).
- Run scope: "A task-bound run has only its assigned task in scope". A taskless run covers the eligible tasks assigned
  to it when it starts (same source).
- Folder globs: not documented.

## Engine

- The wizard asks for three tier profiles, **Frontier**, **Balanced** and **Economy**. "The tiers ... are not
  additional Office agents"
  ([getting started](https://github.com/kdlbs/kandev/blob/main/docs/public/office-getting-started.md)).
- Each agent picks a tier and provider order, and can use optional **Dynamic agent routing**. A provider switch
  starts a fresh session because native history does not move across providers
  ([office-agents.md](https://github.com/kdlbs/kandev/blob/main/docs/public/office-agents.md#choose-how-the-agent-executes)).
- Regular workflows can mix agents per step, for example "Claude Code Opus to design a plan, GitHub Copilot Sonnet to
  implement it, and Codex GPT 5.4 to review" ([README](https://github.com/kdlbs/kandev/blob/main/README.md)).
- A coordinator has an **Agent for created tasks** setting: an agent profile plus an executor profile
  ([coordinator.md](https://github.com/kdlbs/kandev/blob/main/docs/public/coordinator.md)).

## Autonomy and approval

Coordinator autonomy (the **Autonomy** settings):

- A **Cost ceiling** in USD per 24 hours (0.01–10000.00) plus **Let the coordinator act on its own**.
- **Containment** requires four conditions before unattended runs:
  - an isolated executor;
  - Kandev auth on;
  - no Kandev credential in the agent environment;
  - no extra MCP servers on the profile.
- Strip states are **Active**, **Held** (with a reason), **Paused** and **Off**. "Unavailable never means healthy"
  ([coordinator.md](https://github.com/kdlbs/kandev/blob/main/docs/public/coordinator.md)).
- Pause keeps queued events, while turning autonomy off discards them (same source).

Earned autonomy:

- Under **May do**, only **Create a card** can be raised from **Requires approval** to **Automatic**.
- The coordinator must earn it first:
  - its first decided card is at least 30 days old;
  - at least 20 cards were decided in the last 30 days;
  - at least 90% of them were approved without edits;
  - none of its created tasks were undone;
  - a manager reviewed the last 30 days within the past 7.
- Automatic approvals are capped at 10 per 24 hours. Undoing an auto-created task lowers the permission again
  ([coordinator.md](https://github.com/kdlbs/kandev/blob/main/docs/public/coordinator.md#let-it-create-tasks-on-its-own)).

Office permissions:

- Permissions govern coordination actions: subtasks, agents, task status, runs, skills and memory. Each control shows
  a **Role default**.
- "Office permissions do not sandbox a local shell"
  ([office-agents.md](https://github.com/kdlbs/kandev/blob/main/docs/public/office-agents.md#review-permissions)).
- **Preferences** sets approval requirements for new agents, task completion and skill changes. These requests appear
  in **Inbox** (same source).

Limits:

- Each session accepts 10 queued messages by default.
- Only a direct parent may interrupt or stop its child
  ([coordination.md](https://github.com/kdlbs/kandev/blob/main/docs/public/coordination.md#coordinate-with-targeted-messages)).
- Depth and fan-out caps are not documented.

## Work flow

The coordination boundary is chosen by need:

- an additional named session in the same environment;
- a subtask that inherits the parent workspace;
- a subtask with a new workspace;
- a multi-repo task
  ([coordination.md](https://github.com/kdlbs/kandev/blob/main/docs/public/coordination.md#choose-a-coordination-boundary)).

Messaging and stopping between tasks:

- `message_task_kandev` queues FIFO to a running target and starts a turn on an idle one.
- `delivery_mode: "interrupt"` stops the current turn and redispatches the task with the new message.
- `stop_task_kandev` halts a direct child without sending a new prompt (same source).

Results and hand-off:

- **When Child Tasks Complete** moves the parent to a step once every direct child is `COMPLETED`. A failed child
  keeps the parent waiting
  ([coordination.md](https://github.com/kdlbs/kandev/blob/main/docs/public/coordination.md#wait-for-child-tasks)).
- The hand-off record lists completed work, branch and commit, tests and failures, PR state, blockers, and files
  another writer must not overwrite
  ([coordination.md](https://github.com/kdlbs/kandev/blob/main/docs/public/coordination.md#keep-durable-coordination-state)).

Office tasks:

- The flow is Backlog → Work → Review → Approval → Done. Reviewers and approvers are Office agents.
- "human users have no workflow approval or request-changes buttons". A human comment does not satisfy the gate
  ([office-tasks.md](https://github.com/kdlbs/kandev/blob/main/docs/public/office-tasks.md#work-through-review-and-approval)).
- Assigning a task wakes the agent when the step permits auto-start and no blocker is pending
  ([office-tasks.md](https://github.com/kdlbs/kandev/blob/main/docs/public/office-tasks.md#create-and-assign-a-task)).

## Monitoring

- **Coordinator heartbeat** is a routine installed by onboarding:
  - cron `*/5 * * * *`, Coalesce if active, Summarize missed, catch-up max 25;
  - no task template, so it uses a run-owned session.
- Routine concurrency is **Skip if active**, **Coalesce if active** or **Always create**. Catch-up is **Summarize
  missed** or **Skip missed**
  ([office-routines.md](https://github.com/kdlbs/kandev/blob/main/docs/public/office-routines.md)).
- An autonomous coordinator wakes on events such as a stalled task. There is "the five-minute gap between turns". A
  turn shows **Woken by N events**
  ([coordinator.md](https://github.com/kdlbs/kandev/blob/main/docs/public/coordinator.md)).
- Regular Kanban automations run on schedules or webhooks
  ([README](https://github.com/kdlbs/kandev/blob/main/README.md)).

## Memory and knowledge

- The agent **Memory** page shows persistent entries and their scope. "Keep enduring preferences or learned facts
  there; use task documents for deliverables"
  ([office-agents.md](https://github.com/kdlbs/kandev/blob/main/docs/public/office-agents.md#inspect-memory-and-run-history)).
- Workspace **Skills** are either read-only system skills or editable workspace skills. Desired and actual install
  state are shown separately (same source).
- **Shadow dream** is a daily self-review of the coordinator's own turns. It proposes changes but "Shadow changes
  nothing". Managers rate items **Useful**, **Not useful** or **Harmful**, and reports are kept 400 days
  ([coordinator.md](https://github.com/kdlbs/kandev/blob/main/docs/public/coordinator.md#learn-from-its-own-turns)).
- **Config Sync** can reconcile agents, skills, projects and routines from a Git repo
  ([office-operations.md](https://github.com/kdlbs/kandev/blob/main/docs/public/office-operations.md#manage-workspace-configuration)).

## Teams and collaboration

- With auth on, the experimental **Team access** model uses organisation units: membership in a unit reaches every
  workspace below it. A personal unit stays private
  ([team-access.md](https://github.com/kdlbs/kandev/blob/main/docs/public/team-access.md)).
- Workspace roles are `owner`, `maintainer`, `collaborator` and `viewer`. Org roles are `admin`, `member` and `guest`
  (same source).
- A task has two independent assignees: the **agent** that runs it and the **person** who owns it.
- "Takeover is reassign plus continue". It takes no lock and is advisory.
- Concurrent prompts from two people are "serialized, not blocked" (same source).
- In Office, "Workspace managers share one conversation per agent"
  ([office-agents.md](https://github.com/kdlbs/kandev/blob/main/docs/public/office-agents.md#chat-with-an-agent)).

## UI surfaces

- Office sidebar sections are Dashboard, Tasks, Inbox, Activity, Agents (with chat bubbles), Org, Routines, Costs,
  Skills and Preferences, plus an error badge.
- Chat bubble status: amber when queued or retrying, cyan when working, red when delivery failed, and a blue dot for a
  new reply
  ([office-agents.md](https://github.com/kdlbs/kandev/blob/main/docs/public/office-agents.md#chat-with-an-agent)).
- Workspace **Coordinators**, **Needs you** and **Queue** surfaces carry the autonomy strip
  ([coordinator.md](https://github.com/kdlbs/kandev/blob/main/docs/public/coordinator.md)).
- Mobile navigation covers Office
  ([office-operations.md](https://github.com/kdlbs/kandev/blob/main/docs/public/office-operations.md#use-office-on-a-phone)).
- Experimental agent **Channels** connect Telegram, Slack, Discord or webhooks
  ([office-agents.md](https://github.com/kdlbs/kandev/blob/main/docs/public/office-agents.md#evaluate-external-channels-carefully)).

## Safety

- **Pause workspace** needs a reason. It blocks new launches and sweeps running ones. Resume does not replay cancelled
  work
  ([office-operations.md](https://github.com/kdlbs/kandev/blob/main/docs/public/office-operations.md#pause-and-resume-a-workspace)).
- The default ceiling is "50 USD of priced spend per workspace per UTC day" for unattended runs.
- Budget policies:
  - scope: workspace, agent or project;
  - period: daily, monthly, yearly or total;
  - **Action on Exceed**: Notify only, Pause agent or Block new tasks.
- "Unknown or unpriceable spend is not equivalent to free usage"
  ([office-operations.md](https://github.com/kdlbs/kandev/blob/main/docs/public/office-operations.md#control-spend)).
- "The coordinator ... cannot bypass branch protection, provider approval rules, or human workflow gates"
  ([coordination.md](https://github.com/kdlbs/kandev/blob/main/docs/public/coordination.md#coordinator-led-and-human-led-patterns)).

## Pricing

Not documented. Kandev is open source and self-hosted ([site](https://kandev.ai/)).

## Notable ideas for Mainframe

- **Earned autonomy** (Autonomy): a coordinator only unlocks automatic task creation after a measured track record of
  ≥20 cards and ≥90% approved unedited, with a daily cap of 10. Undoing an auto-created task demotes it. This
  concretely answers "Starts on its own vs Asks before starting".
- **Containment checklist before unattended runs** (Autonomy): an isolated executor and no credentials in the agent
  environment, shown as Met or Not met.
- **Pause vs off semantics** (Autonomy, Safety): pause keeps queued wake events, off discards them. Workspace pause
  needs a reason and shows who paused it.
- **Identity separate from engine** (What a bot is, Engine): bots keep identity across provider switches, with tiers
  Frontier, Balanced and Economy instead of per-bot model picks.
- **Two assignees per task** (Teams): an agent runner and a human owner. Takeover is reassign plus continue, with no
  lock.
- **Shadow self-review** (Memory): the bot proposes improvements that a human rates, and nothing is auto-applied.
