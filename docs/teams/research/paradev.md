# Paradev

Paradev (formerly Superset) is a local-first desktop workspace for running CLI coding agents (Claude Code, Codex, OpenCode,
Amp, Gemini and others) in parallel, one git worktree per workspace, made by Paradev, a San Francisco company ([team](https://paradev.com/team)). It is open
source under MIT ([GitHub](https://github.com/ParadevAI/Paradev), 17,483 stars), runs on macOS (Linux AppImage
experimental), with iPhone, iPad and Android apps, a CLI, a TypeScript SDK and an MCP server
([FAQ](https://docs.paradev.com/faq)). It has no named persistent bots: its "coordinator" is whatever agent you are talking
to once it loads the `paradev:orchestrate` skill, plus a Slack bot (`@Paradev`) and event-driven automations shared within
an organization.

Sources: [overview model](https://docs.paradev.com/superset-model), [orchestration](https://docs.paradev.com/orchestration),
[orchestrate skill (source)](https://github.com/ParadevAI/Paradev/blob/main/plugins/paradev/skills/orchestrate/SKILL.md),
[skills](https://docs.paradev.com/skills), [automations](https://docs.paradev.com/automations),
[remote access](https://docs.paradev.com/remote-access), [organization plugins](https://docs.paradev.com/plugins/organization-plugins),
[Slack](https://docs.paradev.com/use-with-slack), [MCP server](https://docs.paradev.com/mcp-server),
[pages](https://docs.paradev.com/pages), [agent sessions](https://docs.paradev.com/agent-sessions),
[FAQ](https://docs.paradev.com/faq), [pricing](https://paradev.com/pricing).

## What a bot is

There is no bot or persona object. The model is five concepts: projects, workspaces, terminals, agents and devices, and
"agents" means third-party CLIs launched in a workspace ([model](https://docs.paradev.com/superset-model)). Per-agent
settings are launch command, model, effort, resume args and fork args under **Settings → Terminal → Agent settings**
([FAQ](https://docs.paradev.com/faq), [sessions](https://docs.paradev.com/agent-sessions)).

Behaviour comes from skills the app installs into every agent: `paradev:orchestrate`, `paradev:automate`,
`paradev:standup` ("Digest of what your Paradev agents did and what needs you"), `paradev:page` and others. The desktop app
writes managed copies into `~/.claude/skills/paradev/`, `~/.agents/skills/` and `~/.agents/commands/` at each launch,
marks them, and never overwrites a user file at the same path ([skills](https://docs.paradev.com/skills)).

Closest things to named bots:
- The **coordinator**: "Turn the agent you're already talking to into a coordinator of other agents." It can be Claude Code
  or Codex; workers can be any agent ([orchestration](https://docs.paradev.com/orchestration)).
- **`@Paradev` in Slack**: files and triages tasks or starts a cloud workspace and coding agent from a mention
  ([Slack](https://docs.paradev.com/use-with-slack)).
- **Automations**: a saved Title, Prompt, Device, Workspace, Project, Trigger and Agent, i.e. a standing job rather than an
  identity ([automations](https://docs.paradev.com/automations)).

## Scope

A project is a registered git repo; every workspace lives inside one, and a project carries lifecycle scripts in
`.paradev/config.json` ([model](https://docs.paradev.com/superset-model)). A project has no shared instructions, knowledge
or memory beyond the repo itself: not documented. A project-less "session" workspace exists for scratch work
([FAQ](https://docs.paradev.com/faq)).

Visibility is per organization. Automations split into **Mine** and **Team** tabs; team automations are read-only to
everyone but the owner ([automations](https://docs.paradev.com/automations)). A host is visible only to the user who
started it until they **Add member** in **Settings → Hosts**; owners can promote members to owner
([remote access](https://docs.paradev.com/remote-access)). Organization plugins have a per-role setting (owner, admin,
member): **Unavailable**, **Available** or **Installed** (installed for everyone in the role, can be disabled but not
removed) ([organization plugins](https://docs.paradev.com/plugins/organization-plugins)).

## Engine

Agents use the user's own subscriptions and keys; "Paradev never proxies model calls" ([FAQ](https://docs.paradev.com/faq)).
Model and effort are set per agent in settings, and `agents_create` / `workspaces_create` accept "per-launch model and
effort overrides" ([MCP](https://docs.paradev.com/mcp-server)). The coordinator and each worker can be different CLIs
([orchestration](https://docs.paradev.com/orchestration)). Each automation picks one agent
([automations](https://docs.paradev.com/automations)). No separate coordinator-vs-task engine setting or cost tiers:
not documented.

## Autonomy and approval

The orchestrate skill keeps the coordinator on a short leash (from source,
[SKILL.md](https://github.com/ParadevAI/Paradev/blob/main/plugins/paradev/skills/orchestrate/SKILL.md)):
- Adding an SSH host "changes that machine, so ask first"; deleting a workspace "needs explicit scope".
- A run-summary page is published "only if the user agrees: pages are org-visible".
- Redispatch a failed task "only with a changed prompt, input or worker; stop after repeats and report".
- "Paradev does not merge worker branches."

No numeric limits on depth, fan-out or parallelism: not documented. Automations allow up to 25 triggers each; webhook
tokens allow 300 requests per minute ([automations](https://docs.paradev.com/automations)). The Slack bot's plugin tools
"cannot delete resources, merge pull requests, or perform bulk writes" ([Slack](https://docs.paradev.com/use-with-slack)).

## Work flow

The rule is "delegate in workspaces, integrate through branches and PRs"; one branch per workspace
([model](https://docs.paradev.com/superset-model)). Orchestration steps
([orchestration](https://docs.paradev.com/orchestration), [SKILL.md](https://github.com/ParadevAI/Paradev/blob/main/plugins/paradev/skills/orchestrate/SKILL.md)):
1. The coordinator keeps a table in its own context: task, dependencies, workspace, host, `kind`, `sessionId`, status
   (`pending`, `ready`, `running`, `completed`, `blocked`, `failed`), result. "You own the task list, dependencies and
   completion state."
2. It creates one workspace per parallel editor (`paradev workspaces create`) and launches a worker with a bounded prompt
   (`paradev agents create`). The prompt lists objective, files it may change, acceptance checks, inputs from
   dependencies and a warning not to widen scope.
3. Each worker must end with a text envelope, `SUPERSET_WORKER_DONE` (task, summary, files, checks, handoff) or
   `SUPERSET_WORKER_BLOCKED` (task, reason, needs). "A missing or malformed one means: read the full output yourself."
4. The coordinator marks a task `completed` "only after a DONE envelope whose evidence you checked", passes results to
   dependants, and reports "worker claims" separately from "checks you ran".

Follow-ups: `terminals send`, or for chat sessions `sessions send` with `--mode steer` to inject into the running turn
instead of queueing it ([SKILL.md](https://github.com/ParadevAI/Paradev/blob/main/plugins/paradev/skills/orchestrate/SKILL.md)).
The user can take over a worker with `paradev terminals attach`.

Hand-off between agents: **Continue with another agent** seeds a fresh session with the last 36,000 characters of the
terminal context, marked read-only, and tells the new agent the workspace, not the transcript, is the source of truth.
**Fork session** uses each CLI's native fork ([agent sessions](https://docs.paradev.com/agent-sessions)). Crashed terminals
resume automatically with a "Resuming…" pill; deliberate kills stay down (same page).

## Monitoring

Automations fire on a schedule (RFC 5545 RRULE) or on events from GitHub, Slack, Linear, Sentry, Notion, Microsoft Teams or
a webhook. Text filters are case-insensitive "contains" matches; triggers can filter by people (Anyone, Me, specific
people), which the docs recommend to stop an agent's own comments from re-triggering it. Slack triggers ignore the bot's
own messages. The event payload (capped at 24,000 characters) is prepended to the prompt. Run states are `created`,
`creating`, `missed` (no device online, not retried) and `failed`; delivery is at-least-once, and there is "No
agent-outcome tracking" ([automations](https://docs.paradev.com/automations)).

The coordinator polls with `paradev agents wait --until settled --timeout 120` (states `idle` or `blocked`) and is told
never to use screen matching to detect completion because the prompt echo matches the envelope
([SKILL.md](https://github.com/ParadevAI/Paradev/blob/main/plugins/paradev/skills/orchestrate/SKILL.md)). No gate that
avoids waking a model: not documented.

## Memory and knowledge

No agent memory feature: not documented. Knowledge is shared through skills and organization plugins synced from a GitHub
repo ([organization plugins](https://docs.paradev.com/plugins/organization-plugins)) and through Pages, agent-published
HTML with version history and per-page storage in `slot`, `private` and `shared` scopes ([pages](https://docs.paradev.com/pages)).

## Teams and collaboration

Organizations with roles owner, admin and member ([organization plugins](https://docs.paradev.com/plugins/organization-plugins)).
Shared hosts via **Add member** ([remote access](https://docs.paradev.com/remote-access)); cloud workspaces can be shared
with members or teams (`workspaces_share_add`) ([MCP](https://docs.paradev.com/mcp-server)). An automation run "produces a
live workspace you or a teammate can open, review, and continue" ([automations](https://docs.paradev.com/automations)).

Pages close a review loop with people: teammates pin comments to page elements; "Listening agents" watching the page
receive them, republish and resolve the threads. The page creator can add or remove listening agents. Pages default to
"Anyone in your organization" ([pages](https://docs.paradev.com/pages)).

## UI surfaces

Workspaces sidebar with list or board views ([workspaces](https://docs.paradev.com/workspaces)), a Device filter for remote hosts ([remote access](https://docs.paradev.com/remote-access)),
an Automations page with 7-day run health and Mine/Team/Archived tabs ([automations](https://docs.paradev.com/automations)),
a Pages tab with a **Listening agents** menu ([pages](https://docs.paradev.com/pages)), Slack threads where follow-ups reach
the bot without a mention and `!mute`, `!unmute`, `!stop` control it ([Slack](https://docs.paradev.com/use-with-slack)).
Mobile apps continue terminals, send prompts, review diffs and merge PRs; they need Pro ([FAQ](https://docs.paradev.com/faq)).
Workers can be shown as tabs with `paradev panes new-tab --terminal <id>`
([SKILL.md](https://github.com/ParadevAI/Paradev/blob/main/plugins/paradev/skills/orchestrate/SKILL.md)).

## Safety

- Enabling relay access on a workstation requires typing a confirmation phrase, and the docs advise a separate machine
  with only the repos you intend to share ([remote access](https://docs.paradev.com/remote-access)).
- Hand-off sends terminal output to the next provider without redaction; the dialog shows character and token counts
  first ([agent sessions](https://docs.paradev.com/agent-sessions)).
- Plugin credentials "never reach the agent or your machine"; Paradev injects them on tool calls
  ([organization plugins](https://docs.paradev.com/plugins/organization-plugins)).
- Slack `!stop` ends the Slack turn but "does not undo actions or stop coding agents already launched in workspaces"
  ([Slack](https://docs.paradev.com/use-with-slack)). No global stop-all: not documented.
- Worktrees are not sandboxes; agents share the machine ([FAQ](https://docs.paradev.com/faq)).

## Pricing

Free ($0, 1 user); Pro $20/user/month (up to 5 members) with automations, remote access, mobile and 40 cloud hours/seat;
Team $60/user/month (unlimited members, 150 hours/seat); Ultra $200/user/month; Enterprise custom with SSO/SAML, SCIM and
audit log ([pricing](https://paradev.com/pricing)).

## Notable ideas for Mainframe

- Work flow: a fixed DONE/BLOCKED text envelope (task, summary, files, checks, handoff / reason, needs) plus "completed only
  after evidence you checked" gives the coordinator a cheap, uniform result contract across any CLI.
- Work flow: hand-off to another engine seeds the last 36,000 characters as read-only history and says "the workspace, not
  the transcript, is the source of truth", with a token preview before sending.
- Monitoring: per-trigger people filters and self-message suppression to stop a bot re-triggering itself; worth copying
  for watches. Avoid the "missed, not retried" semantics for offline devices, which drop work silently.
- Work flow: steer vs queue for follow-ups to a running worker (`--mode steer`) maps well onto follow-ups to running tasks.
- Teams: role-based plugin rollout (Unavailable / Available / Installed) is a simple model for sharing bot skills in a
  shared project.
- Teams: comment-driven loops with explicit "listening agents" that the owner can add or remove make the bot-to-thread
  binding visible and revocable.
