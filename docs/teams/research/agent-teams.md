# Agent Teams (777genius)

Agent Teams AI is a free, open-source (AGPL-3.0) Electron desktop app for macOS, Windows and Linux, made by
777genius, that runs teams of coding agents on Claude Code, Codex, OpenCode and other runtimes
([README](https://github.com/777genius/agent-teams-ai#what-is-this),
[repo](https://github.com/777genius/agent-teams-ai)). Its bot concept: a **team** is a named group of agents on one
project path with one **lead** that turns your goal into board tasks and delegates them to role-based
**teammates** ([Concepts](https://docs.agentteams.live/reference/concepts)). For Claude members it is built on Claude
Code's experimental agent teams: it launches the CLI with `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=1` (from source,
[TeamProvisioningEnvBuilder.ts](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/src/main/services/team/provisioning/TeamProvisioningEnvBuilder.ts)),
lets the native `TeamCreate` tool write the team `config.json` (from source,
[createDraftTeamConfig.ts](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/src/main/services/team/createDraftTeamConfig.ts)),
and keeps state in `~/.claude/teams/<team>/` and `~/.claude/tasks/<team>/`
([Privacy](https://docs.agentteams.live/reference/privacy-local-data)). What it adds on top: a GUI, a 5-lane kanban with
a separate review state, its own `agent-teams` MCP board server, mixed providers per teammate, cross-team messaging,
schedules, budgets, tool approvals, nudges and an org map. Version reviewed: v2.19.0, 25 Nov 2026
([release](https://github.com/777genius/agent-teams-ai/releases/tag/v2.19.0)); source read at commit `7e6a60e`.

Sources: [agentteams.live](https://agentteams.live/), [docs](https://docs.agentteams.live/),
[llms-full.txt](https://docs.agentteams.live/llms-full.txt), [README](https://github.com/777genius/agent-teams-ai),
[releases](https://github.com/777genius/agent-teams-ai/releases), controller source in
[agent-teams-controller/src](https://github.com/777genius/agent-teams-ai/tree/7e6a60ebc334b7d076d36758075f496e87bb89d6/agent-teams-controller/src).

## What a bot is

- **Team**: name, display name, description, color, language, members, project path, saved lead prompt
  (from source, [team.ts](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/src/shared/types/team.ts)).
  Up to 30 agents per team ([README](https://github.com/777genius/agent-teams-ai#what-is-this)).
- **Member fields**: `name`, `role`, `workflow` ("Per-agent workflow/instructions injected into spawn prompt"),
  `isolation: 'worktree'`, `providerId`, `model`, `effort`, `fastMode`, `mcpPolicy`, `color` (from source,
  [team.ts](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/src/shared/types/team.ts)).
  `mcpPolicy.mode` is one of `inheritLead`, `inheritScopes`, `strictAllowlist`, `appOnly` (same file). No avatar
  beyond a color; no per-member knowledge or skills field.
- **Lead**: the coordinator. It "turns a user goal into tasks, assigns or redirects teammates, tracks blockers, asks
  for review" ([Concepts](https://docs.agentteams.live/reference/concepts#lead)). The lead's first prompt carries the
  roster and strict rules: use exact teammate names, never spawn or respawn roster teammates with the Agent tool
  unless the app asks, and never do a teammate's deliverable before that teammate joins (from source,
  [TeamProvisioningRosterPrompt.ts](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/src/main/services/team/provisioning/TeamProvisioningRosterPrompt.ts)).
- **Recommended first team**: Lead, Builder, Reviewer, with sample instructions for each
  ([Create your first team](https://docs.agentteams.live/guide/create-first-team)).
- **Solo mode**: a one-member team whose agent creates its own tasks; "can expand to a full team anytime"
  ([README](https://github.com/777genius/agent-teams-ai#what-is-this)).
- **Creation**: by hand in the team editor; from a prompt ("AI-assisted team creation" through installed Claude Code
  or Codex); by importing a Claude-style agent folder; from templates
  ([README](https://github.com/777genius/agent-teams-ai#what-is-this)). Eight built-in templates (software, marketing,
  content, research, sales, support, operations, learning), each with 2-3 teammates; templates carry roles, workflows
  and lead coordination but no provider, model or workspace (from source,
  [team-templates README](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/src/features/team-templates/README.md)).
  Custom templates can be created, imported and exported
  ([v2.19.0](https://github.com/777genius/agent-teams-ai/releases/tag/v2.19.0)).
- **External agent as creator**: a local Claude Code or Codex can save team drafts through the app's MCP tools
  `team_create`, `team_update`, `team_trash`, with no automatic launch
  ([Connect an external agent](https://docs.agentteams.live/guide/connect-external-agent)). Agents inside a team
  cannot propose new teammates: not documented.

## Scope

- A team is "attached to one project path" ([Concepts](https://docs.agentteams.live/reference/concepts#team)).
  Folder or glob scope per member: not documented; the docs put file boundaries in the brief text instead
  ([Team brief examples](https://docs.agentteams.live/guide/team-brief-examples)).
- **Separate project context**: a team definition can be reused across projects. New teams default to
  `per_project` history (tasks and conversations separate per project); older teams stay `shared`
  ([README](https://github.com/777genius/agent-teams-ai#what-is-this)). Each project gets a "project copy" of the
  team, which must finish a first launch before it can receive cross-team messages (from source,
  [team-project-context README](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/src/features/team-project-context/README.md)).
- **Organizations**: teams sit in a nested tree (`organization`, `container`, `team` units) with relations such as
  `depends_on`, stored in `organizations/map.json`. "Hierarchy does not restrict which teams can communicate"
  (from source, [organizations README](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/src/features/organizations/README.md)).
- Personal vs shared bots, visibility to other people: not documented (single local user).

## Engine

- Provider and model per member; mixing providers in one team is supported, for example "a Claude lead with
  OpenCode builders" ([Create a team](https://docs.agentteams.live/guide/create-team)). Runtimes: Claude Code, Codex,
  OpenCode, plus Cursor, GitHub Copilot, Kiro and others; local models via Ollama, LM Studio, llama.cpp
  ([README](https://github.com/777genius/agent-teams-ai#what-is-this)).
- Guidance: "Use the most reliable runtime for the lead"; fast model for builders; careful model for reviewers
  ([Create your first team](https://docs.agentteams.live/guide/create-first-team)).
- Per member: **effort** (Low, Medium, High, plus minimal, xhigh, max where supported), **Fast mode**
  (On, Off, Inherit), **Limit context** ([Create a team](https://docs.agentteams.live/guide/create-team)). Team-level
  `syncModelsWithLead` and `limitContext` ("limited to 200K tokens") (from source,
  [team.ts](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/src/shared/types/team.ts)).
- Per-teammate API gateways with attributed usage ([README](https://github.com/777genius/agent-teams-ai#what-is-this)).
- Engine for spawned tasks separate from the member's chat: not applicable; a task runs in the owner's session.

## Autonomy and approval

- **Tool approvals**: teams launch with `--dangerously-skip-permissions` unless `skipPermissions` is false ("Default:
  true") (from source, [team.ts](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/src/shared/types/team.ts)).
  With manual approval on, settings are `autoAllowAll`, `autoAllowFileEdits`, `autoAllowSafeBash` (all `false` by
  default), and `timeoutAction` `allow` | `deny` | `wait` (default `wait`, `timeoutSeconds: 30`) (same file). Safe
  bash prefixes (git, pnpm, ls, grep, ...) are overridden by dangerous patterns (`rm`, `sudo`, `curl | sh`, `kill`,
  ...) (from source, [toolApprovalRules.ts](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/src/main/utils/toolApprovalRules.ts)).
- **Per-message action mode**: the composer has **Do** ("Full execution mode"), **Ask** ("Read-only discussion mode -
  no code/state changes or commands") and **Delegate** ("Lead-only orchestration - delegate everything, do not
  execute yourself") (from source,
  [ActionModeSelector.tsx](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/src/renderer/components/team/messages/ActionModeSelector.tsx)).
  Each injects a hidden rule block into the turn; Delegate forbids the lead from inspecting code or using the
  built-in Agent tool as a shortcut (from source,
  [actionModeInstructions.ts](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/src/main/services/team/actionModeInstructions.ts)).
- **Escalation to the human**: a blocked teammate sets `task_set_clarification` to `"lead"`, comments, then messages
  the lead; "only the team lead escalates to the user" (from source,
  [tasks.js](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/agent-teams-controller/src/internal/tasks.js)).
  The task then shows "a distinct badge on the board" ([README FAQ](https://github.com/777genius/agent-teams-ai#faq)).
- **Cross-team limits**: chain depth max 5, max 10 cross-team messages per minute per sending team, 3 s cooldown per
  team pair (from source,
  [cascadeGuard.js](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/agent-teams-controller/src/internal/cascadeGuard.js)).
- **Budgets**: monthly token or estimated-cost budgets globally, per team or per project, thresholds such as 80% and
  100% ([README](https://github.com/777genius/agent-teams-ai#what-is-this)). On exceed: `notify`, `block_launch` or
  `stop_team` (from source,
  [dto.ts](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/src/features/token-usage/contracts/dto.ts)).
- Fan-out, parallelism or follow-up step limits inside one team: not documented beyond the 30-agent team size.

## Work flow

- **Brief the lead**: the recommended brief shape is `Outcome / Scope / Boundaries / Coordination / Verification /
  Review` ([Team brief examples](https://docs.agentteams.live/guide/team-brief-examples)). Hidden
  `<info_for_agent>...</info_for_agent>` blocks reach agents but are stripped from the human view
  ([Concepts](https://docs.agentteams.live/reference/concepts#agent-block)).
- **Board tools**: agents coordinate only through the app's `agent-teams` MCP server, injected via a temporary
  `--mcp-config` file. Typical flow: `task_get -> task_start -> edit/test -> task_add_comment -> task_complete ->
  message_send` ([MCP integration](https://docs.agentteams.live/guide/mcp-integration)). Tool groups: task, lead,
  kanban, review, message, process, runtime, workSync, crossTeam (from source,
  [mcpToolCatalog.js](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/agent-teams-controller/src/mcpToolCatalog.js)).
- **Two task dimensions**: work status `pending`, `in_progress`, `completed`, and review state `none`, `review`,
  `needsFix`, `approved`, which "move independently"
  ([Agent workflow](https://docs.agentteams.live/guide/agent-workflow)). Tasks link with `blocked-by`; finishing a
  blocker notifies blocked owners by task comment (from source,
  [tasks.js](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/agent-teams-controller/src/internal/tasks.js)).
- **Result comes back** as a task result comment with the verification command, then a short message to the lead
  ([MCP integration](https://docs.agentteams.live/guide/mcp-integration)). The lead reports milestones, blockers and
  decisions to you ([docs home](https://docs.agentteams.live/)).
- **Review flow**: review moves only by tool (`review_request_changes`, `review_approve`); "Comments alone are
  insufficient for state transitions". The lead is the default reviewer; more reviewers can be added in Kanban
  settings ([Code review](https://docs.agentteams.live/guide/code-review)). Team setting `reviewFlow`:
  `agent_approval` (default), `human_approval`, or `lead_then_human`, plus an optional `reviewFlowPrompt` up to 1000
  characters (from source,
  [reviewFlow.js](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/agent-teams-controller/src/internal/reviewFlow.js)).
  In `lead_then_human`, the first reviewer's verdict opens a Lead sign-off stage; decisions need an explicit `from`
  actor so a reviewer cannot act as the Lead (from source,
  [reviewLeadSignoff.js](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/agent-teams-controller/src/internal/reviewLeadSignoff.js)).
- **Isolation**: optional git worktree per teammate. The docs say "currently limited to OpenCode members"
  ([Create a team](https://docs.agentteams.live/guide/create-team)); the README and the member type offer it per
  teammate without that limit ([README](https://github.com/777genius/agent-teams-ai#what-is-this)). "Do not auto-merge
  worktree output just because the task is complete"
  ([Git and worktree strategy](https://docs.agentteams.live/guide/git-worktree-strategy)).
- **Cross-team hand-off**: agents address a team by name (for example `orders-api`) and the message reaches its lead
  ([Agent workflow](https://docs.agentteams.live/guide/agent-workflow#cross-team-communication)).
- **Group chats**: an agent may create one with `group_chat_create` only when the human asked for it in a stored Do
  message (or a Delegate message to the lead), naming at least two agents (from source,
  [team-group-chats README](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/src/features/team-group-chats/README.md)).
- **Failure**: retry one teammate without restarting the team; **continue** action resumes stalled work; auto-resume
  after a known Claude rate-limit reset ([README](https://github.com/777genius/agent-teams-ai#what-is-this),
  [Run and monitor work](https://docs.agentteams.live/guide/run-and-monitor-work)).

## Monitoring

- **Schedules**: per agent (`executionMode: 'agent'`, defaulting to the lead) or per team, cron expression plus
  timezone, optional linked board task (`taskFirst`). Defaults: `warmUpMinutes` 15, `maxTurns` 50, auto-pause after 3
  consecutive failures; optional `maxBudgetUsd` passed as `--max-budget-usd` (from source,
  [schedule.ts](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/src/shared/types/schedule.ts),
  [SchedulerService.ts](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/src/main/services/schedule/SchedulerService.ts),
  [ScheduledTaskExecutor.ts](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/src/main/services/schedule/ScheduledTaskExecutor.ts)).
- **Work sync gate (nudges)**: the app computes each member's agenda of actionable tasks and reviews and fingerprints
  it. A member reports `still_working`, `blocked` or `caught_up` with a lease; the app nudges only when the state is
  `needs_sync` (no report, stale fingerprint, or expired lease) (from source,
  [SyncDecisionPolicy.ts](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/src/features/member-work-sync/core/domain/SyncDecisionPolicy.ts)).
  Nudges are rate limited per 60-minute window with retry backoff from 10 to 60 minutes (from source,
  [MemberWorkSyncNudgeDispatchPolicy.ts](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/src/features/member-work-sync/core/application/MemberWorkSyncNudgeDispatchPolicy.ts)).
  "Nudges are guarded and rate limited, so they are meant to help the agent continue, not spam it"
  ([README FAQ](https://github.com/777genius/agent-teams-ai#faq)).
- Readiness, stuck status and launch diagnostics per teammate; live processes registered by agents
  (`process_register`) ([README](https://github.com/777genius/agent-teams-ai#what-is-this)).
- Event watches on external sources: not documented. A PR Monitor tab shows project GitHub PRs read-only (from
  source, [pr-monitor README](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/src/features/pr-monitor/README.md)).

## Memory and knowledge

- No bot memory feature is documented. Durable context is the task itself: "task descriptions, comments, and
  attachments" ([Create a team](https://docs.agentteams.live/guide/create-team)).
- After the runtime compacts context, the app restores "the key team-management instructions" so board coordination
  survives ([README](https://github.com/777genius/agent-teams-ai#what-is-this)). The post-compact reminder uses a
  compact roster of name and role (from source,
  [TeamProvisioningRosterPrompt.ts](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/src/main/services/team/provisioning/TeamProvisioningRosterPrompt.ts)).
- Project knowledge comes from the runtime's own files and MCP scopes (`~/.claude.json`, `<project>/.mcp.json`)
  ([MCP integration](https://docs.agentteams.live/guide/mcp-integration)). Context usage by category (project
  instructions, tool output, team coordination) is shown per session
  ([README](https://github.com/777genius/agent-teams-ai#what-is-this)).

## Teams and collaboration

- Multiple humans, sharing a team, permissions: not documented. The app is local-first with no Agent Teams cloud
  backend ([README FAQ](https://github.com/777genius/agent-teams-ai#faq)); "The web version is currently in
  development" ([README](https://github.com/777genius/agent-teams-ai#quick-start)).
- Human participation is by DM, group chat, task comment or kanban quick action
  ([README](https://github.com/777genius/agent-teams-ai#what-is-this)). Lead inbox entries are relayed into the lead
  runtime; teammates read their own inbox files between turns
  ([Concepts](https://docs.agentteams.live/reference/concepts#lead)).

## UI surfaces

- **Kanban** is "the primary operating surface", lanes Todo, In Progress, Review, Done, Approved
  ([Run and monitor work](https://docs.agentteams.live/guide/run-and-monitor-work)). Cards have quick actions
  ([Agent workflow](https://docs.agentteams.live/guide/agent-workflow)).
- **Task detail**: owner, dependencies, comments, attachments, task-scoped execution logs and a **Changes** tab with
  per-hunk accept or reject and **Request Review** ([Code review](https://docs.agentteams.live/guide/code-review)).
- **Messages**: team history plus 1:1 threads and named group chats
  ([Run and monitor work](https://docs.agentteams.live/guide/run-and-monitor-work)).
- **Live graph** of messages and assignments across teams; **organization map**; **Attention** page with a header
  indicator for tasks needing you and unread messages across teams
  ([README](https://github.com/777genius/agent-teams-ai#what-is-this),
  [v2.19.0](https://github.com/777genius/agent-teams-ai/releases/tag/v2.19.0)).
- **Notifications**: desktop plus Telegram, Discord, Slack, Microsoft Teams, Google Chat or HTTPS webhook. External
  alerts carry "only a fixed event label", not message, team or task details; nothing is sent while the app is closed
  ([Notification channels](https://docs.agentteams.live/guide/notification-channels)).
- Also: built-in terminal, code editor, token analytics. Mobile: not documented (the README calls phone control a
  vision, [Vision](https://github.com/777genius/agent-teams-ai#vision)).

## Safety

- Authorization is the review state: `approved` via review tools, with `human_approval` or `lead_then_human` making a
  person the last step (from source,
  [reviewFlow.js](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/agent-teams-controller/src/internal/reviewFlow.js)).
  "Only the user may answer a task clarification" (from source,
  [tasks.js](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/agent-teams-controller/src/internal/tasks.js)).
- PR or merge gates: not documented; merging worktree output is manual
  ([Git and worktree strategy](https://docs.agentteams.live/guide/git-worktree-strategy)).
- The external-agent MCP connection cannot launch or stop teams, execute tasks or get shell access
  ([Connect an external agent](https://docs.agentteams.live/guide/connect-external-agent)).
- Kill switches: stop a team (docs list when to stop: review queue too large, vague tasks, unrelated edits)
  ([Run and monitor work](https://docs.agentteams.live/guide/run-and-monitor-work)); `stop_team` on budget exceed
  (from source, [dto.ts](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/src/features/token-usage/contracts/dto.ts)).
  A global stop-all: not documented.

## Pricing

Free, "$0", no paid tier; provider usage is billed by the provider ([agentteams.live](https://agentteams.live/)).
Includes a free OpenCode model with no sign-in ([FAQ](https://docs.agentteams.live/reference/faq)).

## Notable ideas for Mainframe

- **Per-message action mode** (Autonomy): Do / Ask / Delegate on the composer, with Delegate forbidding the
  coordinator from doing the work itself. A cheap way to keep a project coordinator bot orchestrating instead of
  coding.
- **Work status separate from review state** (Work flow): `completed` is the agent's claim; `approved` is the
  acceptance, moved only by a tool call, with a per-team `reviewFlow` (`agent_approval`, `human_approval`,
  `lead_then_human`). Maps well to Mainframe's merge proof.
- **Agenda fingerprint plus lease** (Monitoring): wake an agent only when its actionable set changed or its
  "still working" lease expired, with an hourly nudge cap. A model-free gate for coordinator heartbeats.
- **Cascade guard on bot-to-bot messages** (Autonomy): depth 5, 10 per minute per sender, 3 s pair cooldown. Concrete
  numbers for Mainframe's delegation limits.
- **Escalation only through the coordinator** (Autonomy): specialists flag the lead; only the lead raises a
  clarification to the user, and only the user answers it. Keeps the human's attention queue small.
- **Avoid**: relying on Claude Code's experimental agent teams and `~/.claude/teams` files as the store, and a
  `skipPermissions` default of true; the README's own comparison scores native teams lower on recovery
  ([Comparison](https://github.com/777genius/agent-teams-ai#comparison)).
