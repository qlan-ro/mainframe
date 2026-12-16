# T3 Code

T3 Code is "the open-source control plane for coding agents", made by T3 Tools Inc. It is MIT licensed
(about 102,900 GitHub stars in December 2026) and runs as a server on the machine that holds the code. Desktop, web
(`app.t3.codes`) and iOS/Android apps are clients of that server. It drives existing harnesses (Claude Code, Codex,
Grok Build, Antigravity, OpenCode, Kiro, Pi, Muse Code, fx, ACP agents) rather than shipping its own agent
([user guide](https://github.com/pingdotgg/t3code/blob/main/docs/user/README.md), [site](https://t3.codes/)). It has
no named bots or personas. Its agent concept is threads that delegate to child threads through T3's own MCP tools,
plus durable scripted workflows. This file covers upstream T3 Code only; the Synara fork is documented separately.

Sources: [README](https://github.com/pingdotgg/t3code/blob/main/docs/user/README.md),
[subagents](https://github.com/pingdotgg/t3code/blob/main/docs/user/subagents.md),
[workflows](https://github.com/pingdotgg/t3code/blob/main/docs/user/workflows.md),
[project settings](https://github.com/pingdotgg/t3code/blob/main/docs/user/project-settings.md),
[t3.json](https://github.com/pingdotgg/t3code/blob/main/docs/user/t3-json.md),
[multi-repo projects](https://github.com/pingdotgg/t3code/blob/main/docs/user/multi-repo-projects.md),
[permission modes](https://github.com/pingdotgg/t3code/blob/main/docs/user/permission-modes.md),
[guest links](https://github.com/pingdotgg/t3code/blob/main/docs/user/guest-links.md),
[portable handoffs](https://github.com/pingdotgg/t3code/blob/main/docs/user/portable-handoffs.md),
[outside agents](https://github.com/pingdotgg/t3code/blob/main/docs/user/outside-agents.md),
[remote access](https://github.com/pingdotgg/t3code/blob/main/docs/user/remote-access.md),
[mobile notifications](https://github.com/pingdotgg/t3code/blob/main/docs/user/mobile-notifications.md),
[managed policy](https://github.com/pingdotgg/t3code/blob/main/docs/user/managed-policy.md),
[composer](https://github.com/pingdotgg/t3code/blob/main/docs/user/composer.md),
[orchestration instructions (source)](https://github.com/pingdotgg/t3code/blob/main/packages/provider-core/src/server/orchestrationInstructions.ts),
[orchestrator MCP tools (source)](https://github.com/pingdotgg/t3code/blob/main/apps/server/src/mcp/toolkits/orchestrator/tools.ts).

## What a bot is

There is no bot, persona or role object. The unit is a **thread** on a project, with a provider, model and
permission mode that can change mid-thread
([README](https://github.com/pingdotgg/t3code/blob/main/docs/user/README.md)). The closest things to agents with a
job are:

- **T3-delegated subagents**: child threads an agent starts with `delegate_task`, each with its own composer
  ([subagents](https://github.com/pingdotgg/t3code/blob/main/docs/user/subagents.md)).
- **Provider-native subagents**: spawned inside Claude, Codex and others, read-only in T3, with approvals surfaced
  in the parent "with the subagent's name" (same page).
- **Workflow agent steps**: `T3.agent` steps in a TypeScript workflow, each run in a hidden regular thread
  ([workflows](https://github.com/pingdotgg/t3code/blob/main/docs/user/workflows.md)).
- **Scheduled tasks**: a saved prompt on a timer or webhook bound to a thread destination
  ([project settings](https://github.com/pingdotgg/t3code/blob/main/docs/user/project-settings.md#scheduled-tasks-and-webhooks)).

Name, avatar, saved instructions, pinned skills or templates for an agent identity: not documented.

## Scope

- A **project** points to a folder on an environment: one repo, a multi-repo folder, or a plain folder; threads can
  also run with no project ([README](https://github.com/pingdotgg/t3code/blob/main/docs/user/README.md)).
- Multi-repo projects discover repos one level down (plus one more inside non-repo folders), allow up to 128 added
  external folders per project, and give each selected repo its own worktree on the thread's branch
  ([multi-repo](https://github.com/pingdotgg/t3code/blob/main/docs/user/multi-repo-projects.md)).
- Settings resolve `Project override` → `Environment setting` → `t3.json` in the repo → `Built-in default`, and
  providers can be enabled or disabled per project
  ([project settings](https://github.com/pingdotgg/t3code/blob/main/docs/user/project-settings.md)).
- `t3.json` is checked into the repo and shares up to 50 project actions (setup, dev, settle scripts), worktree
  defaults and multi-repo settings "with everyone opening the repo"
  ([t3.json](https://github.com/pingdotgg/t3code/blob/main/docs/user/t3-json.md)). It holds no agent instructions.
- Folder-glob scope for an agent: not documented.

## Engine

- Provider and model are per thread and can switch mid-thread; switching transfers a budgeted history
  ([portable handoffs](https://github.com/pingdotgg/t3code/blob/main/docs/user/portable-handoffs.md)).
- `delegate_task` lets a child use another provider or model, an isolated worktree, or a linked machine
  ([subagents](https://github.com/pingdotgg/t3code/blob/main/docs/user/subagents.md)). Typing `@opus` or
  `@opus:opencode` tells the agent which model to delegate to without changing the parent's model (same page).
- The injected instructions tell the agent to use its native subagent tool when the child uses the same provider and
  model, and `delegate_task` for another provider, a worktree, or "children past native slots"
  ([source](https://github.com/pingdotgg/t3code/blob/main/packages/provider-core/src/server/orchestrationInstructions.ts)).
- Cheap "text generation" models handle titles, commits and PR descriptions
  ([README index](https://github.com/pingdotgg/t3code/blob/main/docs/user/README.md)).
- Cost tiers per role: not documented. Usage pools subscription quotas across environments and keeps 92 days of
  history by default ([usage](https://github.com/pingdotgg/t3code/blob/main/docs/user/usage.md)).

## Autonomy and approval

- Four per-thread modes: **Supervised**, **Auto-accept edits**, **Auto** (provider auto-review), **Full access**;
  the default for new threads is **Full access**, projects can override, and admins can cap it
  ([permission modes](https://github.com/pingdotgg/t3code/blob/main/docs/user/permission-modes.md)).
- "A delegated subagent can never exceed its parent thread's permission mode"
  ([subagents](https://github.com/pingdotgg/t3code/blob/main/docs/user/subagents.md)).
- Codex calls to built-in T3 tools such as starting a delegate can be remembered with **Always allow in this
  project**, revoked under **Settings → Tools → T3 Code tools**
  ([permission modes](https://github.com/pingdotgg/t3code/blob/main/docs/user/permission-modes.md)).
- Pushes that would run local Git hooks below Full access prompt every time, with no "always allow" (same page).
- `/goal <criteria>` keeps an agent working across turns until the goal is met
  ([composer](https://github.com/pingdotgg/t3code/blob/main/docs/user/composer.md#goals)).
- Workflows: a whole-workflow `concurrency` cap and named step pools with `within("builders", { limit: 4 }, ...)`,
  queued FIFO ([workflows](https://github.com/pingdotgg/t3code/blob/main/docs/user/workflows.md#concurrency-limits)).
- Delegation depth or fan-out limits: not documented. The injected instructions say a child should "start no
  subagents unless your task says to"
  ([source](https://github.com/pingdotgg/t3code/blob/main/packages/provider-core/src/server/orchestrationInstructions.ts)).

## Work flow

- `delegate_task` starts "one child agent with only `task`. No parent history", optionally with
  `isolation:'worktree'`; it returns a `taskId` for `task_status` and `task_cancel`
  ([source](https://github.com/pingdotgg/t3code/blob/main/apps/server/src/mcp/toolkits/orchestrator/tools.ts)).
- The parent is woken when a delegate completes; the instructions forbid polling with `task_status`, `sleep` or
  watchers and say to follow the delegate's `next`
  ([source](https://github.com/pingdotgg/t3code/blob/main/packages/provider-core/src/server/orchestrationInstructions.ts)).
  `task_status` reports `workState` as `working`, `waiting_for_children` or `result_available`, and reading the
  summary "marks it delivered"
  ([source](https://github.com/pingdotgg/t3code/blob/main/apps/server/src/mcp/toolkits/orchestrator/tools.ts)).
- Every new review or re-check must be a new `delegate_task` with brief, findings and objections, not a message to
  the old child; small review findings are fixed by the parent itself
  ([source](https://github.com/pingdotgg/t3code/blob/main/packages/provider-core/src/server/orchestrationInstructions.ts)).
- Follow-ups: `t3_thread_send` with `mode:'auto'` starts, steers or queues; a send to a finished child "starts a new
  task" with a new `taskId`
  ([source](https://github.com/pingdotgg/t3code/blob/main/apps/server/src/mcp/toolkits/orchestrator/tools.ts)).
  Users can **Queue** or **Steer** messages into a running turn
  ([composer](https://github.com/pingdotgg/t3code/blob/main/docs/user/composer.md)).
- Stop: **Stop** on a parent also stops its delegated subagents; you must wait for or cancel delegates before
  archiving the parent ([subagents](https://github.com/pingdotgg/t3code/blob/main/docs/user/subagents.md)).
  `task_cancel` stops a delegate's turns, its own delegates and its PR watches
  ([source](https://github.com/pingdotgg/t3code/blob/main/apps/server/src/mcp/toolkits/orchestrator/tools.ts)).
- Linked machines: an agent can delegate to another T3 machine, which runs a regular thread and wakes the parent when
  done ([remote access](https://github.com/pingdotgg/t3code/blob/main/docs/user/remote-access.md#link-another-environment)).
  **Continue on another machine** moves an idle thread with its unpushed commits and uncommitted edits (same page).
- Workflows chain agent steps, code steps and `ask` approvals; completed steps are checkpointed and resume after
  restarts. An agent step with a `returns` schema must call `t3_submit_output`; `quiet` and `timeout` bound the
  wait. Failed code steps retry after 5, 20 and 80 minutes; failed agent steps pause for manual resume
  ([workflows](https://github.com/pingdotgg/t3code/blob/main/docs/user/workflows.md)).
- Result ownership: the parent thread watches PRs, subagents cannot
  ([subagents](https://github.com/pingdotgg/t3code/blob/main/docs/user/subagents.md)).

## Monitoring

- Scheduled tasks: fixed-time, **Once**, or **On webhook**; destination **New thread each run**, **One thread
  (continue conversation)** or **One thread (fresh session each run)**; delivery **Queue** (default) or **Steer or
  start** ([project settings](https://github.com/pingdotgg/t3code/blob/main/docs/user/project-settings.md#scheduled-tasks-and-webhooks)).
- **Quiet runs**: a successful run with no reply settles its thread without a completion alert (same page). This is
  the only gate against noise; a cheap pre-check that avoids waking the model is not documented.
- Webhook tasks: HMAC signatures, filters on headers/body, a **Duplicate request key** (7 days), a **Coalesce key**
  with a 10–3600 s window (default 120 s), 60/min rate limit, and payload values wrapped in `<webhook-data-…>` tags
  with `$`/`@`/leading `/` neutralized (same page).
- Workflow triggers: `every`, `daily`, webhooks, and new issues/PRs polled about every minute
  ([workflows](https://github.com/pingdotgg/t3code/blob/main/docs/user/workflows.md#triggers)).
- PR watching per thread ([subagents](https://github.com/pingdotgg/t3code/blob/main/docs/user/subagents.md)).
- Outside bots can subscribe to MCP events (turn, approval, guest, PR watch, workflow) via webhook leases up to
  1 hour, with the latest 1,000 milestones buffered
  ([outside agents](https://github.com/pingdotgg/t3code/blob/main/docs/user/outside-agents.md)).

## Memory and knowledge

- No memory feature is documented. Project knowledge is limited to `t3.json` actions and settings
  ([t3.json](https://github.com/pingdotgg/t3code/blob/main/docs/user/t3-json.md)) and whatever the harness reads
  (e.g. AGENTS.md); skills can be hidden per environment with `disabledSkills`
  ([tools](https://github.com/pingdotgg/t3code/blob/main/docs/user/tools.md)).
- Portable handoffs carry a budgeted history (`T3CODE_CONTEXT_HANDOFF_TOKEN_CAP`, default 16,000 tokens) and leave
  the rest retrievable through a thread-reading tool
  ([portable handoffs](https://github.com/pingdotgg/t3code/blob/main/docs/user/portable-handoffs.md)).
- Workflows have a `store` of "shared state persisted between runs"
  ([workflows](https://github.com/pingdotgg/t3code/blob/main/docs/user/workflows.md#cli-commands)).

## Teams and collaboration

- Single owner per server. **Guest links** share one thread with one person in their browser for 24 hours; guest
  messages wait as a **Request** until the owner chooses **Send** or **Dismiss**, and guests cannot see diffs, switch
  models or answer approvals ([guest links](https://github.com/pingdotgg/t3code/blob/main/docs/user/guest-links.md)).
- Outside agents (Claude Code, Codex, ChatGPT, bots) connect over MCP with OAuth at **Read only** or up to a granted
  permission mode; sign-ins last 30 days
  ([outside agents](https://github.com/pingdotgg/t3code/blob/main/docs/user/outside-agents.md)).
- Workflow answers record `answeredAt` and `answeredBy`
  ([workflows](https://github.com/pingdotgg/t3code/blob/main/docs/user/workflows.md)).
- Shared bots, roles for teammates, or private vs shared history: not documented.

## UI surfaces

- Subagents appear under the parent's work duration and open as a right-panel tab by default (**Settings → Chat →
  Open subagents and side chats in**); mobile shows an **Agents** list
  ([subagents](https://github.com/pingdotgg/t3code/blob/main/docs/user/subagents.md)).
- Workflows page: **Needs you** (open questions, filterable by `kind`) and **All runs**, keyboard-driven
  ([workflows](https://github.com/pingdotgg/t3code/blob/main/docs/user/workflows.md)).
- Mobile: push alerts when agents finish, fail or need input, iOS Live Activities, Android Live Updates and an
  **Agent Activity** widget that marks unfinished work stale after 10 minutes
  ([mobile notifications](https://github.com/pingdotgg/t3code/blob/main/docs/user/mobile-notifications.md)).

## Safety

- Child permission ≤ parent permission; linked-machine agents get at most the link's access level, and below Full
  access may only modify threads they started
  ([remote access](https://github.com/pingdotgg/t3code/blob/main/docs/user/remote-access.md)).
- Approvals from subagents bubble to the parent with the subagent's name; typing a reply while an approval is pending
  declines it with feedback ([permission modes](https://github.com/pingdotgg/t3code/blob/main/docs/user/permission-modes.md)).
- Managing workflow runs from an outside agent requires **Full access**
  ([outside agents](https://github.com/pingdotgg/t3code/blob/main/docs/user/outside-agents.md)).
- Managed policy can cap permission modes, disable webhooks (`webhookTasks: false`) and linked environments
  ([managed policy](https://github.com/pingdotgg/t3code/blob/main/docs/user/managed-policy.md)).
- Kill switch: parent **Stop** cascades to delegates; a global stop-all: not documented.
- Merge gates: not documented beyond the Git push hook prompt.

## Pricing

Free and MIT licensed; users bring their own subscriptions and T3 "doesn't resell tokens"
([site](https://t3.codes/), [README](https://github.com/pingdotgg/t3code/blob/main/docs/user/README.md)).

## Notable ideas for Mainframe

- **Wake, don't poll** (Work flow): delegates wake the parent on completion, tools tell the agent not to poll, and
  `task_status` distinguishes `waiting_for_children` from `result_available`, with "reading marks it delivered".
- **Fresh delegate per review round** (Work flow): re-checks are new `delegate_task` calls carrying the brief and
  findings, not messages to an old child, which keeps review independent.
- **Permission ceiling inherited by children** (Autonomy, Safety): a child can never exceed the parent's mode, and
  linked machines add a second ceiling. Cheap to copy for coordinator bots.
- **Quiet runs and coalesced webhooks** (Monitoring): a scheduled check that finds nothing settles silently; webhook
  bursts coalesce into one run. Both reduce noise for watch-style bots.
- **Workflow `ask` with `kind` and `answeredBy`** (Monitoring, Teams): durable human gates with a single **Needs you**
  queue are a model for bot approval inboxes.
- Avoid: no persistent agent identity or memory means every coordinator is just "the thread you are in", so
  T3 offers little for per-project bots beyond the delegation plumbing.
