# Fusion (Runfusion)

Fusion is an open-source (MIT) "software factory" from Runfusion: a self-hosted dashboard, CLI (`fn`) and engine that
plans, builds, reviews and merges code through a kanban flow, with each task in its own git worktree. It runs on macOS,
Windows and Linux desktops, as a PWA, and as iOS and Android apps, and is labelled "Early Preview"
([site](https://runfusion.ai/), [README](https://github.com/Runfusion/Fusion/blob/main/README.md)). It has about 1,364
GitHub stars. Its agent concept: durable, named **agents** with a role, a "soul", instructions, memory, a heartbeat
schedule and a `reportsTo` manager, organised into an org chart. You can import whole "agent companies" (CEO, CTO,
engineers) that coordinate over a mailbox and chat rooms.

Sources: [runfusion.ai](https://runfusion.ai/), [README](https://github.com/Runfusion/Fusion/blob/main/README.md),
[docs/agents.md](https://github.com/Runfusion/Fusion/blob/main/docs/agents.md),
[docs/agents-playbooks.md](https://github.com/Runfusion/Fusion/blob/main/docs/agents-playbooks.md).

## What a bot is

- A durable agent has these fields: `name`, `role`, `title`, `icon`, `imageUrl` (avatar upload), `reportsTo`,
  `runtimeConfig`, `permissions`, `permissionPolicy`, `instructionsPath`, `instructionsText`, `soul`, `memory`,
  `bundleConfig` and `metadata`. The skills list lives in `metadata.skills`
  ([field matrix](https://github.com/Runfusion/Fusion/blob/main/docs/agents.md#agent-field-parity-matrix)).
- Roles are `triage`, `executor`, `reviewer`, `merger`, `engineer` and `custom`
  ([agent updates](https://github.com/Runfusion/Fusion/blob/main/docs/agents.md#agent-configuration-updates-from-agents)).
- Limits: `soul` 10,000 chars, `instructions_text` 50,000 chars, path fields 500 chars (same section).
- Creation paths:
  - The **New Agent** dialog has a 3-step flow with **Preset personas** cards or a **Custom agent** tab that has a
    "Generate with AI" entry point. Presets are "Soul" markdown files with `Operating Principles` and
    `Communication Style` sections
    ([presets](https://github.com/Runfusion/Fusion/blob/main/docs/agents.md#new-agent-presets-dashboard-ui)).
  - Company import with `npx companies.sh add` brings in "440+ agents across 16 companies", in the same format as
    Paperclip ([README](https://github.com/Runfusion/Fusion/blob/main/README.md)).
  - Agents can create agents with `agent_create`. A non-privileged caller can only create direct reports to itself
    ([delegation](https://github.com/Runfusion/Fusion/blob/main/docs/agents.md#agent-delegation)).
- At startup Fusion provisions built-in owners **Workflow Planner**, **Workflow Executor**, **Workflow Reviewer** and
  **Workflow Merger**, each with its own instructions and soul. It mirrors them to editable `AGENTS.md` and `soul.md`
  files ([built-in owners](https://github.com/Runfusion/Fusion/blob/main/docs/agents.md#built-in-workflow-owner-identities)).
- Agents are either durable ("permanent") or ephemeral: runtime task workers named `executor-FN-*`, or spawned
  children (same doc).

## Scope

- Agents are resolved "within the current project". IDs are authoritative, and duplicate display names return
  `AMBIGUOUS_AGENT_NAME`
  ([identity lookup](https://github.com/Runfusion/Fusion/blob/main/docs/agents.md#durable-agent-identity-lookup)).
- Settings follow a global-then-project hierarchy, and a "Multi-project central registry" exists
  ([site](https://runfusion.ai/), [README model system](https://github.com/Runfusion/Fusion/blob/main/README.md)).
- Folder scoping per agent is not documented. Tasks carry a "File Scope", and adding to it is a gated action
  (`file_scope`)
  ([permission presets](https://github.com/Runfusion/Fusion/blob/main/docs/agents.md#permission-policy-presets-permanent-and-ephemeral-agents)).
- Assignment eligibility per agent: `assignmentPolicy` is `auto`, `explicit-only` or `none`. `none` is for
  liaison or observer agents that must never be bound to implementation tasks
  ([runtime fields](https://github.com/Runfusion/Fusion/blob/main/docs/agents.md#runtime-configuration-fields)).

## Engine

- Model lanes are Executor, Planning, Validator, Merger, Title Summarization and Workflow Step Refinement. Each has
  global baseline keys and project overrides, and per-task overrides exist
  ([README model system](https://github.com/Runfusion/Fusion/blob/main/README.md)).
- A per-agent `runtimeConfig.modelProvider`/`modelId` applies to that agent's heartbeat and chat sessions
  ([identity inheritance](https://github.com/Runfusion/Fusion/blob/main/docs/agents.md#permanent-role-agent-identity-chat-and-heartbeat-model-inheritance)).
- For task execution, the task's model wins, then the project/global lane, then the assigned agent's model
  ([precedence](https://github.com/Runfusion/Fusion/blob/main/docs/agents.md#assigned-agent-runtime-model-precedence-for-task-execution)).
  This is the same chat-versus-task engine split Synara uses.
- Providers include Anthropic, OpenAI Codex, Gemini, llama.cpp and custom OpenAI- or Anthropic-compatible endpoints.
  Hermes, Paperclip and OpenClaw run as runtime plugins
  ([README](https://github.com/Runfusion/Fusion/blob/main/README.md)).

## Autonomy and approval

Action gating:

- `permissionPolicy` presets are `unrestricted` (the default), `approval-required` and `locked-down`. Categories are
  `git_write`, `file_write_delete`, `command_execution`, `network_api`, `task_agent_mutation`, `review_gate_bypass`
  and `file_scope`.
- Each category resolves to `allow`, `block` or `require-approval`, with per-tool `toolRules` overrides
  ([permission presets](https://github.com/Runfusion/Fusion/blob/main/docs/agents.md#permission-policy-presets-permanent-and-ephemeral-agents)).

Planner oversight:

- Workflows and tasks set **planner oversight** to `off`, `observe`, `steer` or `autonomous` (the default).
- "Even at `autonomous`, merge/PR progression and any destructive or external-service side effect always require an
  explicit, recorded human confirmation"
  ([README](https://github.com/Runfusion/Fusion/blob/main/README.md)).
- `requirePlanApproval` gates Planning → Todo (same source).

Limits:

- Spawning: `maxSpawnedAgentsPerParent` (default 5) and `maxSpawnedAgentsGlobal` (default 20)
  ([spawning](https://github.com/Runfusion/Fusion/blob/main/docs/agents.md#agent-spawning)).
- Heartbeats: `maxConcurrentRuns` (default 1), and a heartbeat stops with `heartbeat_progress_budget_exhausted`
  after 100 tool calls
  ([runtime fields](https://github.com/Runfusion/Fusion/blob/main/docs/agents.md#runtime-configuration-fields),
  [running-state](https://github.com/Runfusion/Fusion/blob/main/docs/agents.md#running-state-invariant-for-assigned-durable-agents-fn-4249)).
- Token budget per agent: `budgetConfig` with `tokenBudget`, `usageThreshold`, and `budgetPeriod` (`daily`,
  `weekly`, `monthly` or `total`).
  - Timer heartbeats skip once the agent is over its threshold.
  - Assignment and on-demand runs still go when the agent is over its threshold but not over budget.
  - Skips are recorded as visible `budget_exhausted` runs
    ([budget](https://github.com/Runfusion/Fusion/blob/main/docs/agents.md#budget-governance)).

Org-chart authority: an agent may only edit, create or delete agents in its own subtree of reports. Calls from the CLI
or a user are "privileged"
([agent updates](https://github.com/Runfusion/Fusion/blob/main/docs/agents.md#agent-configuration-updates-from-agents)).

## Work flow

Task flow:

- Tasks move Triage → Todo → In Progress → In Review → Done. A planning agent writes `PROMPT.md` with steps, file
  scope and acceptance criteria. Each task runs on a branch and worktree named `fusion/{task-id}`
  ([README](https://github.com/Runfusion/Fusion/blob/main/README.md)).

Two delegation primitives:

- `delegate_task` creates a todo task for a named durable agent. That agent picks it up on its next heartbeat.
  - Implementation tasks need an `executor` or `engineer` role unless the caller passes `override=true`.
- `spawn_agent` creates ephemeral children in separate worktrees. They end when the parent task ends
  ([delegation](https://github.com/Runfusion/Fusion/blob/main/docs/agents.md#agent-delegation),
  [spawning](https://github.com/Runfusion/Fusion/blob/main/docs/agents.md#agent-spawning)).

Heartbeats:

- A heartbeat is a coordination window that does "one concrete action per run, then `fn_heartbeat_done`".
- Implementation happens on the executor path. A default strict heartbeat must not write code, run tests or commit
  ([prompt composition](https://github.com/Runfusion/Fusion/blob/main/docs/agents.md#heartbeat-prompt-composition-and-autonomous-run-behavior),
  [playbooks](https://github.com/Runfusion/Fusion/blob/main/docs/agents-playbooks.md)).
- Each wake prompt contains an `Identity Snapshot` and a `Wake Delta` (source, wake reason, assignments, messages)
  (same section).

Auto-claim and messaging:

- A durable agent with no task may auto-claim one unassigned, unblocked todo task that matches its role.
  `autoClaimRelevantTasks` defaults to true. Backlog pickup is executor-only by default
  ([auto-claim](https://github.com/Runfusion/Fusion/blob/main/docs/agents.md#no-task-auto-claim-behavior)).
- Messages use `fn_send_message` and `fn_read_messages`. Mail has a `mailKind` of message, report or approval
  ([messaging](https://github.com/Runfusion/Fusion/blob/main/docs/agents.md#inter-agent-messaging)).
- Chat rooms answer from members who are mentioned. "ambient members can join up to a cap"
  ([README](https://github.com/Runfusion/Fusion/blob/main/README.md)).

Recovery and stopping:

- Self-healing re-dispatches orphaned assigned work and retries transient agent errors up to 5 attempts
  (`heartbeatErrorRecoveryAttempts`)
  ([runtime fields](https://github.com/Runfusion/Fusion/blob/main/docs/agents.md#runtime-configuration-fields),
  [error recovery](https://github.com/Runfusion/Fusion/blob/main/docs/agents.md#durable-agent-transient-error-auto-recovery)).
- Stop a run with `POST /api/agents/:id/runs/stop`
  ([stopping](https://github.com/Runfusion/Fusion/blob/main/docs/agents.md#stopping-runs)).

## Monitoring

- `HeartbeatTriggerScheduler` trigger types are `timer`, `assignment`, `on_demand`, `automation` and `routine`
  ([triggers](https://github.com/Runfusion/Fusion/blob/main/docs/agents.md#heartbeat-monitoring-and-trigger-scheduling)).
- The heartbeat interval is clamped to a 5-minute minimum. `heartbeatMultiplier` scales all intervals
  ([runtime fields](https://github.com/Runfusion/Fusion/blob/main/docs/agents.md#runtime-configuration-fields)).
- Gates that avoid waking the model:
  - `skipHeartbeatWhenIdle` skips timer ticks when the agent has no task.
  - `messageResponseMode` is `immediate` or `on-heartbeat`.
  - `enabled:false` disables the agent's heartbeat.
  - A **Coordination-only agent** preset sets candidate injection to 0 for CEO-style routers.
  - `runMissedHeartbeatOnStartup` fires one catch-up run (same section).
- Managers see a reports-health block. A report is stale past `max(interval × 1.5, 10 minutes)` and stuck past
  `2 × heartbeatTimeoutMs`. The rule is "Do not stop or reassign an agent with live progress"
  ([scope discipline](https://github.com/Runfusion/Fusion/blob/main/docs/agents.md#default-procedure-bound-task-scope-discipline)).
- Routines are agent tasks triggered by cron, webhook or manual runs, scoped global or per project
  ([README routines](https://github.com/Runfusion/Fusion/blob/main/README.md)).

## Memory and knowledge

- `fn_memory_append` writes to `scope="agent"`, which is private, or `scope="project"`, which is shared repo knowledge.
- Per-agent files are `.fusion/agent-memory/{agentId}/MEMORY.md` for long-term memory, `DREAMS.md` for synthesized
  patterns, and `YYYY-MM-DD.md` daily notes
  ([memory layers](https://github.com/Runfusion/Fusion/blob/main/docs/agents.md#agent-memory-layers-in-runtime-tools)).
- Self-improvement runs every `selfImproveIntervalMs`: default 4 hours, minimum 1 hour.
  - The agent reads its own ratings and edits its own `soul`, `instructionsText` or `memory` through
    `fn_update_identity`.
  - Managers can rate reports 1–5 through `fn_agent_evaluation_followup`
    ([self-improvement](https://github.com/Runfusion/Fusion/blob/main/docs/agents.md#self-improvement-cycle),
    [manager tools](https://github.com/Runfusion/Fusion/blob/main/docs/agents.md#manager-evaluation-tools)).
- Edits are kept as config revisions (same sections). Privacy controls are not documented.

## Teams and collaboration

- Multiple agents coordinate through the org chart, mailbox and rooms (see Work flow).
- Multiple humans: not documented. The dashboard has a single daemon token (`FUSION_DAEMON_TOKEN`) and no user
  accounts or roles are described ([README](https://github.com/Runfusion/Fusion/blob/main/README.md)).
- A multi-node "mesh" syncs task state across machines (same source).

## UI surfaces

- The **Agents** roster shows role, reports-to chain, heartbeat and token share. Each card has a heartbeat dropdown
  that includes **Disabled**.
- **Agent Detail** has tabs for Settings, Instructions, Agent Memory and Memory Files. Settings auto-save
  ([agent detail](https://github.com/Runfusion/Fusion/blob/main/docs/agents.md#per-agent-configuration)).
- **Command Center** has a Team tab with an org chart and token share per agent.
- **Mailbox** has Inbox, Outbox, Agents and Approvals views. Chat Rooms and mobile apps exist
  ([README](https://github.com/Runfusion/Fusion/blob/main/README.md)).

## Safety

- Merges and destructive actions always need recorded human confirmation (see Autonomy).
- Smart merge has a global auto-merge default plus per-task auto or manual overrides
  ([README](https://github.com/Runfusion/Fusion/blob/main/README.md)).
- Pause controls:
  - `globalPause` is a hard stop for all heartbeat triggers.
  - `enginePaused` skips only timer triggers
    ([triggers](https://github.com/Runfusion/Fusion/blob/main/docs/agents.md#heartbeat-monitoring-and-trigger-scheduling)).
- Approvals route through `awaiting-approval` and `/api/approvals/:id/decision`
  ([spawning](https://github.com/Runfusion/Fusion/blob/main/docs/agents.md#agent-spawning)).

## Pricing

Not documented. The code is MIT and model provider costs are separate ([site](https://runfusion.ai/)).

## Notable ideas for Mainframe

- **Heartbeat as coordination only** (Work flow): a bot's wake does one action, then stops. Implementation runs as a
  separate task. This keeps a coordinator from drifting into coding.
- **Wake gates per bot** (Monitoring): `skipHeartbeatWhenIdle`, `on-heartbeat` messages and a coordination-only preset
  cut idle model wakes. Budget skips are recorded as visible runs, not dropped silently.
- **Org-chart authority** (Autonomy): a bot may only create, edit or delete bots below it. This is a clean rule for
  "a bot proposes another bot".
- **Two delegation verbs** (Work flow): `delegate_task` sends work to a durable named bot's queue, while
  `spawn_agent` creates ephemeral, worktree-isolated children with a per-parent cap of 5 and a global cap of 20.
- **Agent vs project memory scope** (Memory): the agent chooses `scope="agent"` or `scope="project"` at write time.
- Avoid: self-improvement that rewrites the bot's own soul and instructions without review (Memory). Mainframe should
  gate this behind a human.
