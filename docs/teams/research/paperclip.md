# Paperclip

Paperclip is a self-hosted Node.js server and React web app from Paperclip Labs, Inc. It runs a "company" of AI agents
toward a goal. It is open source under MIT, has about 122k GitHub stars, runs on macOS, Linux and the web, and has a
cloud version on a waitlist ([README](https://github.com/paperclipai/paperclip),
[directory entry](https://yetanotherorchestrator.app/apps/paperclip/)). Its bot concept: an agent is an "AI employee"
hired into a role on a strict org chart, with a manager, a monthly budget and an instruction folder. It works on
ticket-style tasks in short wake-ups called heartbeats, and the human sits above the CEO agent as "the board"
([Key concepts](https://docs.paperclip.ing/guides/welcome/key-concepts/)). The docs used here are versioned
v2026.10xx to v2026.12xx (front matter of each page).

Sources: [README](https://github.com/paperclipai/paperclip), [Key concepts](https://docs.paperclip.ing/guides/welcome/key-concepts/), [Agents](https://docs.paperclip.ing/guides/org/agents/), [Delegation](https://docs.paperclip.ing/guides/org/delegation/), [Approvals](https://docs.paperclip.ing/guides/day-to-day/approvals/), [Execution policy](https://docs.paperclip.ing/guides/power/execution-policy/),
[Heartbeats and routines](https://docs.paperclip.ing/guides/projects-workflow/routines/), [Routines API](https://docs.paperclip.ing/reference/api/routines/), [Task watchdogs](https://docs.paperclip.ing/guides/projects-workflow/task-watchdogs/), [Trust](https://docs.paperclip.ing/administration/trust-and-low-trust-review/), [Roles](https://docs.paperclip.ing/administration/roles-and-permissions/), [Costs](https://docs.paperclip.ing/guides/day-to-day/costs/),
[Agent Chat](https://docs.paperclip.ing/experimental/agent-chat/), [Coordinator workspace](https://docs.paperclip.ing/experimental/coordinator-workspace/), [Issues](https://docs.paperclip.ing/guides/day-to-day/issues/), [Workspaces](https://docs.paperclip.ing/guides/projects-workflow/workspaces/), docs source [paperclipai/paperclip-docs](https://github.com/paperclipai/paperclip-docs).

## What a bot is

- **Record fields.** The agent YAML `spec` core holds `name`, `role`, `title`, `icon`, `appearance`, `reportsTo`,
  `capabilities`, `adapterType`, `adapterConfig`, `runtimeConfig`, `defaultEnvironmentId`, `budgetMonthlyCents` and
  `metadata`. Further sections hold `permissions`, `instructions`, `skills`, `tools` and `channels`
  ([Agent YAML](https://docs.paperclip.ing/guides/org/agent-configuration-yaml/)).
- **Instructions are a folder ("instructions bundle")** with an entry file, usually `AGENTS.md`, that is fed to the
  agent on every run. The docs suggest four files: `AGENTS.md` (the role), `SOUL.md` (persona, "under ~40 short
  lines"), `HEARTBEAT.md` (a checklist for recurring runs) and `TOOLS.md` (tool notes that the agent itself grows). A
  bundle is **Managed** (Paperclip storage) or **External** (a folder on disk set by **Root path** and **Root file**)
  ([Agents: Identity](https://docs.paperclip.ing/guides/org/agents/)).
- **Seeding.** The first agent is always the CEO. Later agents get role `general`, report to the CEO, have a blank
  title, and start with the heartbeat timer off. New agents get a one-line `AGENTS.md`, and the docs advise against
  pasting an operating manual into it, because the runtime already supplies Paperclip procedures
  ([Agents: Hiring](https://docs.paperclip.ing/guides/org/agents/)).
- **Avatar.** Each agent gets an illustrated character in one of 17 random palettes. Its pose follows status
  (Running = Working, Error = Confused). There is no palette picker; you change it through the API's `appearance`
  ([Agents](https://docs.paperclip.ing/guides/org/agents/)).
- **Creation paths.** (1) A board user clicks **New Agent**: the **Meet your next agent** dialog asks for **Agent
  name** and an adapter, then Connect, Configure (with **Run test**) and **Finish setup**. (2) An agent proposes a
  hire through `POST /api/companies/{id}/agent-hires`, with the bundled `paperclip-create-agent` skill
  ([Agents](https://docs.paperclip.ing/guides/org/agents/),
  [Hire approvals](https://docs.paperclip.ing/how-to/handle-board-approvals-for-hires/)). (3) Install a
  **Team Catalog** team, such as the "core executive team" (CEO, CTO, QA) or "product-engineering" (CTO, Senior Coder,
  QA), with a preview before install ([Team Catalog](https://docs.paperclip.ing/guides/org/team-catalog/)).
  (4) Provision a registry "built-in" agent: `briefs`, `learning`, or `reflection-coach`, which proposes instruction
  and skill changes and asks approval before applying them
  ([Built-in agents](https://docs.paperclip.ing/reference/api/built-in-agents/)).
- **Primary agent.** Each person can mark one agent as "my primary" with a crown. It is listed first and is the
  default for Chat and new tasks ([Agents](https://docs.paperclip.ing/guides/org/agents/)).
- **Config history.** Every config save is a revision you can **Restore**. Instruction-file edits are excluded
  ([Agents: Agent history](https://docs.paperclip.ing/guides/org/agents/)).

## Scope

- **Company** is the hard boundary: agents, tasks, budgets and secrets all belong to one company, and one deployment
  hosts many companies ([Key concepts](https://docs.paperclip.ing/guides/welcome/key-concepts/)).
- **Org chart** is a strict tree. Every agent except the CEO has exactly one manager; cycles are refused with
  "Reporting relationship would create cycle" ([Org structure](https://docs.paperclip.ing/guides/org/org-structure/)).
- **Projects** carry repos and workspaces. A project can be private, with its own member list
  ([Issues: Private projects](https://docs.paperclip.ing/guides/day-to-day/issues/)).
- **Visibility gates writes.** A standard agent can comment on, edit, create children under, and assign any issue it
  can read ([Roles: How agents write across issues](https://docs.paperclip.ing/administration/roles-and-permissions/)).
- **Low-trust agents** are confined by a `trustBoundary` with `projectIds`, `rootIssueId` or `issueIds`, plus
  `allowedAgentIds`, `allowedSecretBindingIds` and `allowedToolClasses`. Narrower always wins across the agent,
  project, issue and run layers ([Trust](https://docs.paperclip.ing/administration/trust-and-low-trust-review/)).
- **Personal vs shared.** All agents are company-wide. Per-person state covers your chat thread with each agent, your
  primary agent and your sidebar "join/leave", and the docs say join/leave is "navigation, not authorization"
  ([Members and access](https://docs.paperclip.ing/guides/org/members-and-access/)). Folder-glob scope: not
  documented.

## Engine

- **One adapter (harness) per agent:** `claude_local`, `codex_local`, `gemini_local`, `opencode_local`, `cursor`,
  `pi_local` and `hermes_local`. Also available, though not in the dropdown: `openclaw_gateway`, `process` and `http`
  ([Key concepts](https://docs.paperclip.ing/guides/welcome/key-concepts/)). Model, **Thinking effort**, **Command**,
  **Extra args**, environment and env vars sit on **Harness / Runtime**. Switching adapters resets the model
  ([Agents](https://docs.paperclip.ing/guides/org/agents/)).
- **Per-message override.** The composer picks the model and effort for each message, with **Reset to agent default**.
  New tasks remember your last model per agent in the browser
  ([Task chat](https://docs.paperclip.ing/experimental/task-chat/)).
- **Connection pools (experimental).** Each new task gets the next account in a pool and "keeps the same account,
  harness, and session for as long as it lives". There is an optional skip at 90% usage
  ([Task-pinned routing](https://docs.paperclip.ing/experimental/task-pinned-ai-routing/)).
- **Work modes:** **Auto** (`standard`), **Plan** (`planning`, which produces a Plan document plus an **Approve plan**
  card) and **Ask** (`ask`, read-only) ([Work modes](https://docs.paperclip.ing/guides/day-to-day/work-modes/)).
- **Sessions persist across heartbeats** through the adapter's session ID. **Reset sessions** wipes it
  ([Agents](https://docs.paperclip.ing/guides/org/agents/)).
- Cost tiers: not documented. Costs are tracked per provider and model
  ([Costs](https://docs.paperclip.ing/guides/day-to-day/costs/)).

## Autonomy and approval

- **Approval types:** **Hire Agent**, **CEO Strategy**, **Budget Override** and **Board Approval**, with **Approve**,
  **Reject** and **Request revision**. The states are `pending → approved | rejected | revision_requested →
  resubmitted → pending`, with no limit on revision rounds and no expiry
  ([Approvals](https://docs.paperclip.ing/guides/day-to-day/approvals/)).
- **Strategy gate.** "The CEO cannot move tasks to 'in progress' until you approve its strategy"
  ([Approvals](https://docs.paperclip.ing/guides/day-to-day/approvals/)).
- **Hire gate.** This is a per-company toggle, **Require board approval for new hires**
  (`requireBoardApprovalForNewAgents`). With it off, agent hires go live at once, but an agent cannot set a budget
  (`403 Board access required`) ([Hire approvals](https://docs.paperclip.ing/how-to/handle-board-approvals-for-hires/)).
  The summary hides the budget and reporting line; you must open **See full request**
  ([Approvals](https://docs.paperclip.ing/guides/day-to-day/approvals/)).
- **Capabilities.** The switches are **Can create new agents**, **Can create/import skills** and **Can assign tasks**.
  Turning hiring off on the CEO is remembered and cannot be undone by the agent
  ([Agents: Permissions / Trust](https://docs.paperclip.ing/guides/org/agents/)).
- **Delegation guardrails, applied to agents only:**
  - Assigning to a paused agent is refused: "Cannot assign work to a paused agent…".
  - A child task assigned back to the creator of a still-open ancestor is refused with `delegation_cycle`.
  - Agent-created trees stop at **two levels**: a deeper child is silently placed beside its parent, and the response
    carries `parentAdjusted`.
  - Source: [Delegation](https://docs.paperclip.ing/guides/org/delegation/).
- **Per-run cross-issue cap.** A run may make at most **20** writes to issues other than the one it woke for
  (`CROSS_ISSUE_INFLUENCE_LIMIT`). The docs call it log-only, with enforcement from 2026-08-11; the current state was
  not verified ([Roles](https://docs.paperclip.ing/administration/roles-and-permissions/)).
- **Parallelism.** `maxConcurrentRuns` sets runs per agent (default block `20`). Extra tasks wait "in line" with
  *Waiting for Ada · 3 slots max · 2 of 7 in line*, and work people asked for goes first
  ([Routines](https://docs.paperclip.ing/guides/projects-workflow/routines/),
  [Issues](https://docs.paperclip.ing/guides/day-to-day/issues/)). A daily run limit and a daily cost limit exist;
  queued chat messages wait until "00:00 UTC". Their field names are not documented
  ([Agent Chat](https://docs.paperclip.ing/experimental/agent-chat/)).
- **Budgets.** There are three scopes: company (monthly UTC), agent (monthly UTC) and project (lifetime). A warning
  fires at **80%** and work continues; at **100%** a hard stop pauses only that scope. **Reserve per run (USD)** holds
  money before a run starts, and unpriced usage can block work. Agents cannot change budgets
  ([Costs](https://docs.paperclip.ing/guides/day-to-day/costs/)).

## Work flow

- **Tasks (issues):** `backlog → todo → in_progress → in_review → done`, plus `blocked` and `cancelled`
  ([Key concepts](https://docs.paperclip.ing/guides/welcome/key-concepts/)). Blockers use `blockedByIssueIds`, not
  nesting ([Delegation](https://docs.paperclip.ing/guides/org/delegation/)).
- **Heartbeat protocol (9 steps):** identity, approval follow-up, inbox, pick work, `POST /issues/{id}/checkout`
  (atomic; "Never retry a 409"), context, work, status update with the `X-Paperclip-Run-Id` header, then delegation
  with `parentId` and `goalId` ([Routines appendix](https://docs.paperclip.ing/guides/projects-workflow/routines/)).
- **Execution policy.** The runtime intercepts an executor's move to `done` and routes the task through **review**
  then **approval** stages (participants are agents or users, with self-review excluded). "Changes requested" returns
  the task to the executor and then to the *same* reviewer. After `maxReviewRounds` consecutive agent-initiated
  change requests (default **3**, range 1–50), the task escalates to the issue's responsible human. The hold is
  sticky, and human decisions reset the counter
  ([Execution policy](https://docs.paperclip.ing/guides/power/execution-policy/)).
- **Comment-required backstop.** Every issue-bound run must post a comment. A missing comment gets one retry wake
  (`missing_issue_comment`) and then `retry_exhausted`
  ([Execution policy](https://docs.paperclip.ing/guides/power/execution-policy/)).
- **Isolation.** The workspace modes are **Isolated (new workspace)** (a git worktree off the base ref plus a provision
  command), **Reuse existing workspace** and **Project primary workspace**. A subtask always gets its own workspace and
  never the parent's branch ([Workspaces](https://docs.paperclip.ing/guides/projects-workflow/workspaces/)).
  Low-trust runs require isolated workspaces and the `sandbox` driver, and fail closed otherwise
  ([Trust](https://docs.paperclip.ing/administration/trust-and-low-trust-review/)).
- **Follow-ups to running work.** Reassigning during a run interrupts it with **Interrupt & assign**. A comment from
  the new owner queues a single "scoped wake" for that owner. A plain-text name or an `@`-mention never routes work.
  Card answers made mid-run queue, with **Steer** or **Interrupt**
  ([Issues](https://docs.paperclip.ing/guides/day-to-day/issues/)).
- **Chat hand-off.** In Agent Chat the agent clarifies the work and then creates ordinary tasks, assigned to itself
  unless you name someone. On Paperclip Runner it can post a **task proposal** card (**Accept drafts** / **Reject**)
  ([Agent Chat](https://docs.paperclip.ing/experimental/agent-chat/),
  [Coordinator](https://docs.paperclip.ing/experimental/coordinator-workspace/)).
- **Recaps.** When a task created from a chat is marked done, the chat agent wakes and posts what finished. Several
  finishes are batched into one report, and a task already named in a reply is not repeated. Blocked, failed and
  cancelled tasks are not announced ([Agent Chat](https://docs.paperclip.ing/experimental/agent-chat/)).
- **Failure handling.** **Retry** and **Resume** (`resumeFromRunId`, after `process_lost`). Provider limits hold work
  (`provider_limit_wait`) until a recheck. **Stop** and **Pause subtree** with **Resume subtree**
  ([Agents](https://docs.paperclip.ing/guides/org/agents/),
  [Issues](https://docs.paperclip.ing/guides/day-to-day/issues/)).

## Monitoring

- **Wake sources:** Timer, Assignment (including a new comment on the agent's task), On demand and Automation
  (routine). The timer is **off by default**. Defaults are `enabled: false`, `intervalSec: 300`,
  `wakeOnDemand: true`, `skipTimerWhenNoActionableWork: true`, `cooldownSec: 10` and `maxConcurrentRuns: 20`.
  "@-mentions don't wake an agent"
  ([Routines](https://docs.paperclip.ing/guides/projects-workflow/routines/)).
- **Routines.** A routine is a cron schedule (default `0 9 * * 1-5`), a signed webhook, or an API trigger. Each firing
  creates or reopens a task assigned to one agent. `concurrencyPolicy` defaults to `coalesce_if_active` (alternatives:
  skip, `always_enqueue`). `catchUpPolicy` defaults to `skip_missed` (or `enqueue_missed_with_cap`). Agents can only
  create routines assigned to themselves ([Routines API](https://docs.paperclip.ing/reference/api/routines/)).
- **Activity gate (wakes no model).** With `activityGatePolicy: require_external_activity` (scope `company` or
  `project`), a tick fires only if a new activity-log entry exists since the last dispatched run. The routine's own
  runs and scheduler records do not count. A quiet tick is logged as `skipped` with `no_external_activity`
  ([Routines API: Activity gate](https://docs.paperclip.ing/reference/api/routines/)).
- **Task watchdog.** A watchdog is an agent attached to one issue. It wakes only when every leaf of the subtree is at
  rest, and it treats each stop "as a claim that has to be verified". The stopped state is fingerprinted, so it is
  reviewed once per distinct state. A watchdog cannot leave the subtree, approve board-level decisions, or edit its
  own configuration. The limit is one per issue
  ([Task watchdogs](https://docs.paperclip.ing/guides/projects-workflow/task-watchdogs/)).
- **Silent-run watchdog.** It flags **suspicious** after 5 minutes without output and **critical** after 15, takes no
  action, and also supports automatic liveness recovery
  ([Task watchdogs](https://docs.paperclip.ing/guides/projects-workflow/task-watchdogs/)).
- **Escalation-path banner.** An amber **Escalation path is paused** banner appears when a manager up the chain is
  paused ([Delegation](https://docs.paperclip.ing/guides/org/delegation/)).

## Memory and knowledge

- **Agent home folder.** A managed bundle is copied to `AGENT_HOME` for each run, and the agent's changes sync back
  at turn boundaries, with last write winning and no file history. Limits are 100,000 entries, 256 MiB per file and
  2 GiB total. A run that exceeds them shows **Agent storage warning** and none of its changes are saved
  ([Agents: Identity](https://docs.paperclip.ing/guides/org/agents/)).
- **Context comes from the tree.** Task, project and company goal ancestry is passed to the agent
  ([README](https://github.com/paperclipai/paperclip)). Task threads hold comments, keyed documents and plans
  ([Issues](https://docs.paperclip.ing/guides/day-to-day/issues/)).
- **Skills.** A company skill library with **Skill Studio**, versions, pinning (`versionId`) and catalog updates
  ([Skills](https://docs.paperclip.ing/guides/org/skills/)).
- **Memory connectors (experimental, off by default).** Mem0, Zep, Supermemory, Cognee and Honcho, reached through
  ordinary tool calls. There is "no … automatic conversation upload, or background memory sync". Writes start as
  **Allowed** and can be set to **Ask first**
  ([Memory connectors](https://docs.paperclip.ing/connectors/memory-connectors/)).
- **Optional plugins and built-ins.** The `plugin-llm-wiki` plugin builds a cited wiki from issues and documents
  ([LLM Wiki](https://docs.paperclip.ing/reference/plugins/llm-wiki/)). The `learning` built-in agent "maintains
  reusable company learning" ([Built-in agents](https://docs.paperclip.ing/reference/api/built-in-agents/)).
- **Privacy warning.** Sharing a private task with a shared agent warns that content "may stay in that agent's memory
  and workspace and come up in later runs for other people"
  ([Issues](https://docs.paperclip.ing/guides/day-to-day/issues/)).

## Teams and collaboration

- **Roles.** The company roles are **Owner**, **Admin**, **Operator** (the invite default) and **Viewer**, built on
  permission keys such as `agents:create`, `tasks:assign` and `users:manage_permissions`
  ([Roles](https://docs.paperclip.ing/administration/roles-and-permissions/)).
- **Responsible user.** Every agent write is made on behalf of a responsible user and "only lands if that responsible
  user is themselves authorized". Comments show an attribution chip, and field changes record before/after receipts
  ([Roles](https://docs.paperclip.ing/administration/roles-and-permissions/),
  [Issues](https://docs.paperclip.ing/guides/day-to-day/issues/)). Routines also carry a **Default responsible user**
  ([Routines](https://docs.paperclip.ing/guides/projects-workflow/routines/)).
- **Chats.** Each person has one conversation per agent. Teammates can read it, but "only you can send messages in
  it". Agents can post into your chat with another agent from tasks they run for you
  ([Agent Chat](https://docs.paperclip.ing/experimental/agent-chat/)).
- **Interaction permissions.** Each agent has paired outgoing and incoming switches, for example
  `canAssignTasksToAgents` / `canReceiveAssignmentsFromAgents` and `canConfigureOtherAgents` /
  `canReceiveConfigurationChangesFromAgents`. "Both sides have to allow it", and only a human with
  `users:manage_permissions` can change them ([Roles](https://docs.paperclip.ing/administration/roles-and-permissions/)).
- **Who may resolve a card.** **Anyone**, **Anyone except creator** or **Human only**. **Interaction governance** sets
  per-kind defaults and caps that can only narrow
  ([Issues](https://docs.paperclip.ing/guides/day-to-day/issues/)).
- **Private tasks** inherit privacy to subtasks and are shared through **Share…**
  ([Issues](https://docs.paperclip.ing/guides/day-to-day/issues/)). **Areas & Responsibilities (experimental).** Each
  person has a private dashboard, drafted by an agent interview and applied through a reviewable "proposes" card with
  Undo and Versions ([Responsibilities](https://docs.paperclip.ing/experimental/responsibilities/)).

## UI surfaces

- **Coordinator workspace (default).** The sidebar has **Chat**, **Tasks** and **Inbox**; Projects, Routines, Agents,
  Skills, Audit and Settings sit under **More**. Pinned agents open straight into their chat. On a phone the bottom
  bar has **Chat**, **Tasks**, **Inbox** and **New task**
  ([Coordinator](https://docs.paperclip.ing/experimental/coordinator-workspace/)).
- **Agent list** with an org-chart view. The agent page has Overview tiles, Identity, Skills, Harness / Runtime,
  Permissions / Trust, Advanced (YAML), and Audit sections for Runs, Activity, Costs and Budgets. Run detail shows the
  invocation (with secrets redacted), transcript, logs, touched issues and session IDs before and after
  ([Agents](https://docs.paperclip.ing/guides/org/agents/)).
- **Statuses** are `active`, `idle`, `running`, `error`, `paused` and `terminated`. A status line shows **Preparing
  agent** / **Verifying agent** ([Agents](https://docs.paperclip.ing/guides/org/agents/)).
- **Inbox / Decisions.** A ranked queue of approvals, agent questions, failed runs, budget alerts and similar items.
  Tabs are **For you**, **Unassigned**, **Company**, **Archived** and **Everyone**, and each card has a **Why me?**
  line ([Decisions](https://docs.paperclip.ing/guides/day-to-day/decisions/)).
- **Chat cards.** Questions from tasks a chat created appear in that chat as well; answering once leaves a receipt
  such as **Approved** ([Coordinator](https://docs.paperclip.ing/experimental/coordinator-workspace/)).
- **Notifications.** In-app toasts only for tasks you created, commented on, were assigned or were mentioned in
  ([Issues](https://docs.paperclip.ing/guides/day-to-day/issues/)).
- **Agent commentary.** Agents file `submit_complaint` and `submit_suggestion`, which the board reads under
  **Audit → Commentary** ([Commentary](https://docs.paperclip.ing/administration/agent-commentary/)).
- **Mobile** is the responsive web app; there is no native companion
  ([directory](https://yetanotherorchestrator.app/apps/paperclip/)).

## Safety

- **Board powers.** Pause, resume or terminate any agent, reassign any task, and create agents directly. Pause is a
  hard stop that blocks event wakes too; "heartbeat off" does not
  ([Approvals](https://docs.paperclip.ing/guides/day-to-day/approvals/),
  [Routines](https://docs.paperclip.ing/guides/projects-workflow/routines/)).
- **Authorization for low-trust work** comes only from a signed-in board user's own chat or assignment, and covers
  that one task. "a claim from another agent" does not qualify
  ([Trust](https://docs.paperclip.ing/administration/trust-and-low-trust-review/)).
- **Merge gates.** Done-gating comes from execution-policy stages. Only the current participant can advance a stage
  (others get `422`), and approvals need a non-empty comment
  ([Execution policy](https://docs.paperclip.ing/guides/power/execution-policy/)). A GitHub PR merge gate is not
  documented in the pages read.
- **Secrets** are redacted in run views as `***REDACTED***`. Agents get a short-lived JWT (`PAPERCLIP_API_KEY`) and a
  persistent Ed25519 identity ([Agents](https://docs.paperclip.ing/guides/org/agents/)).
- **Stop-all** (company-wide) is not documented as one button. Pausing a company or project refuses new work
  ([Costs](https://docs.paperclip.ing/guides/day-to-day/costs/)).

## Pricing

Free and open source (MIT), self-hosted. Paperclip Cloud is on a waitlist
([README](https://github.com/paperclipai/paperclip)). Cloud prices are not documented.

## Notable ideas for Mainframe

- **Copy: heartbeat off by default** (Monitoring). Bots wake on events (assignment, comment, approval, routine), and
  the activity gate skips scheduled ticks without a model call when nothing external happened. This is a cheap,
  concrete answer to idle burn.
- **Copy: refuse bad hand-offs in the API, with a remedy in the error** (Autonomy). The paused-assignee refusal,
  `delegation_cycle` keyed on the creator of an open ancestor, and silent two-level flattening via `parentAdjusted`
  all apply only to agents, never to humans.
- **Copy: the runtime owns "done"** (Work flow). Intercept completion into review and approval stages, cap agent-agent
  change-request ping-pong at 3, then escalate to the responsible human with a sticky hold, and require a recap
  comment per run with one retry.
- **Copy: the responsible user bounds every bot write** (Teams, Safety). Add per-bot incoming and outgoing interaction
  switches that need both sides to agree, plus a per-run cap on writes outside the bot's own task.
- **Copy: watchdog fingerprinting** (Monitoring). A verifier bot wakes only when a whole subtree is at rest and reviews
  each distinct stopped state once.
- **Avoid: hiding consequential fields in raw JSON** (Autonomy). Budget and reporting line are absent from the hire
  summary. Also avoid last-write-wins bot memory files with no history
  ([Agents: Identity](https://docs.paperclip.ing/guides/org/agents/)).
