# Traycer

Traycer is an open-source desktop app, made by the company Traycer, for running Claude Code, Codex, Cursor,
OpenCode and other coding agents in parallel inside a shared **Task**
([docs home](https://docs.traycer.ai/index.md), [README](https://github.com/traycerai/traycer)). It is MIT licensed
with 1,902 GitHub stars ([repo](https://github.com/traycerai/traycer)) and ships for macOS, Linux and Windows, plus
iPhone and Android apps ([README](https://github.com/traycerai/traycer),
[Mobile App](https://docs.traycer.ai/account/mobile-app.md)). Its agent concept: a Task holds **bots** (user-started
chats with a name, description and mascot, plus Slack/Discord/Teams/Telegram channels and triggers in source) and
**agents** (durable sessions that start workers, message each other across Tasks and machines, and share the Task's
artifacts).

Sources: [docs index](https://docs.traycer.ai/llms.txt), [Agent-to-Agent](https://docs.traycer.ai/concepts/agent-to-agent.md),
[Agents](https://docs.traycer.ai/panels/agents.md), [Artifact workflow](https://docs.traycer.ai/concepts/artifact-workflow.md),
[Agent selection](https://docs.traycer.ai/settings/agents.md), [Sharing](https://docs.traycer.ai/panels/sharing.md),
[Teams](https://docs.traycer.ai/account/teams.md), [Pricing](https://docs.traycer.ai/account/pricing.md),
[Permissions](https://docs.traycer.ai/settings/permissions.md), [Notifications](https://docs.traycer.ai/concepts/notifications.md),
[CLI](https://docs.traycer.ai/cli/commands.md), [Model routing](https://docs.traycer.ai/settings/model-routing.md),
[website](https://traycer.ai/), source files linked inline.

## What a bot is

- The docs use two words. An **agent** is "a durable coding-agent session inside a Task" that keeps its conversation,
  coding agent and model per run, permission and thinking-effort choices, and the artifacts and file changes it
  produced ([Agents](https://docs.traycer.ai/panels/agents.md)). A **bot** is what a person starts: **New bot** in the
  command palette opens **Start a new bot**, which has a prompt box but "no name field"; the bot is titled **New bot**
  until it gets a generated title, and **Edit Title** renames it ([Creating An Agent](https://docs.traycer.ai/panels/agents.md#creating-an-agent)).
- A bot has **threads**. The **Bots** panel lists "The Task's bots and their threads"
  ([Panels](https://docs.traycer.ai/panels/index.md)). (From source) a chat's kind is `bot` ("a person's chat ... or
  one an agent of another task started"), `agent` ("a child an agent of the same task started") or `thread` ("a thread
  of a bot") ([schemas.ts](https://github.com/traycerai/traycer/blob/main/protocol/src/host/bot/schemas.ts)).
- **Bot settings** (from source): **Name** (unique per Task), **Description** ("What this bot is for"), and a
  **Mascot** with a **Customize** editor for parts and colours
  ([bot-settings-dialog.tsx](https://github.com/traycerai/traycer/blob/main/clients/gui-app/src/components/task-bots/bot-settings-dialog.tsx)).
  The dialog also has **Channels**, **Triggers** and **Who can message** (**People with access to this bot** or
  **Everyone in the environment**) ([bot-connections-copy.ts](https://github.com/traycerai/traycer/blob/main/clients/gui-app/src/components/task-bots/bot-connections-copy.ts)).
  None of this is in the public docs.
- Instructions, pinned skills or a per-bot knowledge base: not documented. Skills are imported per provider, not per
  bot ([Skills](https://docs.traycer.ai/settings/providers/skills.md)).
- Templates: none for bots. The closest are the built-in skills (`traycer-execute`, `traycer-review`,
  `traycer-debate` and others) that turn any agent into a planner, orchestrator or reviewer
  ([Artifact workflow](https://docs.traycer.ai/concepts/artifact-workflow.md)).
- Agents create workers themselves with `traycer agent create`; settings left out are inherited from the calling
  agent ([CLI Create Options](https://docs.traycer.ai/cli/commands.md#create-options)).

## Scope

- The **Task** is "the top-level container for a piece of work". It groups agents, panels, artifacts, terminals,
  browser tabs, files, git diff and pull requests, and can attach one or more **workspace folders**
  ([Tasks and Workspace Folders](https://docs.traycer.ai/concepts/tasks-and-workspace-folders.md)). Bots belong to a
  Task.
- Agents can reach "your other agents in the same Task, in your other Tasks, and on your other hosts"
  ([Agent-to-Agent](https://docs.traycer.ai/concepts/agent-to-agent.md)).
- Folder-glob scope per bot: not documented.
- Visibility: an agent is private unless its owner turns on **Share my agents** for that Task
  ([Sharing](https://docs.traycer.ai/panels/sharing.md#share-my-agents)).

## Engine

- Each agent picks its **Coding agent / model**, **Thinking effort**, **Fast mode** and, for Claude Code,
  **Ultracode** (Claude Code's multi-agent mode). Model and effort changes apply from the next turn
  ([Agents](https://docs.traycer.ai/panels/agents.md#composer)). The README says you can "switch to another model within
  the same agent" with shared context ([README](https://github.com/traycerai/traycer)).
- Delegated work is routed by the **agent selection guide**, Markdown "written for agents" saying which coding agent,
  model and effort to use for implementation, review and exploration. The global guide lives at
  `~/.traycer/agent-selection-guide.md`; a repo can add `<workspace>/.traycer/agent-selection-guide.md`, read first, so
  it refines the global one ([Agent selection](https://docs.traycer.ai/settings/agents.md)).
- **Model routing**: when a rate limit or provider problem blocks a turn, the host can move the agent to another
  account, an equivalent model in the same tier, or wait for the reset. **Route automatically** is on by default; a
  per-agent **Wait it out here** overrides it ([Model routing](https://docs.traycer.ai/settings/model-routing.md)).
- Cost tiers: inference through the **Traycer** provider costs credits at upstream price plus a "20% Traycer markup";
  other coding agents use their own billing ([Pricing](https://docs.traycer.ai/account/pricing.md)).

## Autonomy and approval

- Two permission modes: **Full access** ("Runs everything. Nothing asks.") and **Auto** (experimental: "A judge
  approves routine commands and asks you about risky ones"). New conversations start in **Full access**
  ([Agents](https://docs.traycer.ai/panels/agents.md#permissions)).
- Agents created by the CLI or by another agent "start in **Full access** unless their creator passes
  `--permission-mode`" ([Permissions](https://docs.traycer.ai/settings/permissions.md#modes)).
- The Auto judge "never refuses an action on its own; anything it does not approve comes to you, including in a
  conversation another agent started" ([Agents](https://docs.traycer.ai/panels/agents.md#auto-mode)). Rules have
  **Environment**, **Always allow**, **Ask first**, **Never allow** and **Notes** sections; a repo's
  `.traycer/auto-policy.md` can only add restrictions. Edits to files "that define what runs later" (CI, hooks,
  manifests, agent settings) always ask ([Permissions](https://docs.traycer.ai/settings/permissions.md#rules)).
- **Allow from now on…** on an approval card drafts an **Always allow** rule narrowed to the repo and worktree branch;
  nothing changes until **Save rules** ([Permissions](https://docs.traycer.ai/settings/permissions.md#allow-from-now-on)).
- `traycer-execute` stops the run and "comes back to you" on product drift; `traycer-autobuild` asks you to approve
  the spec, grading rubric and verification method before its builder and evaluator agents iterate
  ([Artifact workflow](https://docs.traycer.ai/concepts/artifact-workflow.md#build)).
- Limits on delegation depth, fan-out or parallel workers: not documented.

## Work flow

- An agent can start a worker (on its own or another host, or in another Task it can edit), send instructions with
  or without asking for a reply, list agents and Tasks, read transcripts, and rename, stop, archive, fork or
  reconfigure an agent ([Agent-to-Agent](https://docs.traycer.ai/concepts/agent-to-agent.md#what-it-does)).
- A worker "has its own session, model, transcript, and run state. It does not merge into the parent agent."
  Hierarchy "is provenance only": any agent can reference any other in the Task
  ([Lineage And Sessions](https://docs.traycer.ai/concepts/agent-to-agent.md#lineage-and-sessions)).
- Three capabilities with different rules: **Reference** (always), **Transcript** (your own agents; another user's
  read-only in a shared Task), **Receive messages** (only your own agents). A message to another user's agent is
  rejected ([Agent-to-Agent](https://docs.traycer.ai/concepts/agent-to-agent.md#three-separate-capabilities)).
- Cross-host messages go through the cloud and return **queued**; if the receiving host does not collect one within
  **24 hours**, it reads **Not delivered** and a waiting sender is told. Messages over 16 MB are rejected. A reply
  lands in the sender's inbox in the sender's Task ([Messages](https://docs.traycer.ai/concepts/agent-to-agent.md#messages)).
- CLI: `traycer agent send --to <id> --message <text>`; `--expect-reply` asks for a reply ("Without it, the other
  agent never reports back"); `--response-id` answers a request ([CLI](https://docs.traycer.ai/cli/commands.md#agent-commands)).
- `traycer-execute` "orders [tickets] into batches by dependency, starts one worker per ticket, and reviews each batch
  against the plan"; passing tickets are marked done and small problems get a fix-up ticket
  ([Artifact workflow](https://docs.traycer.ai/concepts/artifact-workflow.md#build)). `traycer-debate` runs agents with
  different perspectives you approve and ends with a written synthesis.
- Isolation: agents work in the folder or in git worktrees under `~/.traycer/worktrees/`
  ([CLI](https://docs.traycer.ai/cli/commands.md#workspace-and-worktree-commands),
  [Worktrees](https://docs.traycer.ai/concepts/worktrees.md)); paid **cloud sandboxes** via `--sandbox`.
- Stop: stopping an agent with running workers asks **Also stop N sub-agents?** (**Only this agent** or **Stop all**);
  `traycer agent stop --cascade` does the same from the CLI. The **Workers** and **Background** panels each have
  **Stop all** ([Work In Progress](https://docs.traycer.ai/panels/agents.md#work-in-progress)).
- A provider-native subagent can be turned into a Traycer agent with **Continue as an agent**
  ([Agents](https://docs.traycer.ai/panels/agents.md#continue-a-subagent-as-an-agent)).
- Who owns the result: the parent "can read the result, continue the conversation, or use the worker's work as
  context"; an agent created in another Task belongs to that Task ([Agent-to-Agent](https://docs.traycer.ai/concepts/agent-to-agent.md)).

## Monitoring

- **Triggers** on a bot (from source): providers Slack, GitHub, Linear, Sentry, PagerDuty, Discord, Telegram, Teams,
  GitLab, Jira and Webhook ([connector-provider-labels.ts](https://github.com/traycerai/traycer/blob/main/protocol/src/environment/connector-provider-labels.ts),
  [connector-trigger-descriptors.ts](https://github.com/traycerai/traycer/blob/main/protocol/src/environment/connector-trigger-descriptors.ts)).
  Not in the public docs.
- Claude Code's scheduled jobs and wake-ups show in the **Background** panel ("Waiting until 14:30", **Cancel wake**)
  but "do not survive the session ending" ([Agents](https://docs.traycer.ai/panels/agents.md#claude-scheduled-jobs)).
- Schedules: the docs suggest cron with `traycer task create ... --idempotency-key` ([CLI example](https://docs.traycer.ai/cli/commands.md#start-a-task-every-night)).
- Metrics: `traycer metrics publish` records observations of "a custom metric that a Bot defined for the Task or
  Factory", idempotent per key ([Metrics Commands](https://docs.traycer.ai/cli/commands.md#metrics-commands)). The
  Factory dashboard (attention queue, work items, usage widgets) exists in source
  ([factory-dashboard](https://github.com/traycerai/traycer/tree/main/clients/gui-app/src/components/factory-dashboard));
  the "Software Factory" is on a waitlist ([website](https://traycer.ai/)).
- **Archive idle agents automatically** (off by default) archives agents started by agents after 1 hour to 30 days of
  idleness; **Include agents I started** extends it ([General](https://docs.traycer.ai/settings/general.md)).
- Gates that avoid waking the model: not documented.

## Memory and knowledge

- Shared Task context lives in **artifacts**: specs, tickets, stories and reviews that "preserve intent and progress",
  written "when something should outlive the conversation" ([Artifact workflow](https://docs.traycer.ai/concepts/artifact-workflow.md#how-artifacts-appear)).
  Artifacts have comments, version history and recovery ([Artifacts](https://docs.traycer.ai/panels/artifacts.md)).
- Feedback loop: comment on artifacts, ask an agent to address open threads; it updates the artifact and resolves
  handled threads ([Artifact workflow](https://docs.traycer.ai/concepts/artifact-workflow.md#feedback-through-comments)).
- The website lists "Decision history", "Specs" and "Memory" under shared context ([website](https://traycer.ai/)).
  A memory feature (what is saved, by whom, scopes) is not documented.
- Agents read repo `AGENTS.md` files (documented for the retired IDE extension, [AGENTS.md](https://docs.traycer.ai/extension/tasks/agents-md.md)).

## Teams and collaboration

- Task roles: **Owner** (creator) and **Editor** (everyone else). Anyone with access can invite; only the Owner removes
  people or shares with a team. There is no link sharing ([Sharing](https://docs.traycer.ai/panels/sharing.md)).
- **Share my agents**: collaborators "can view and clone a shared agent, but they can never act in it". The switch
  covers all your existing and future agents in the Task ([Sharing](https://docs.traycer.ai/panels/sharing.md#share-my-agents)).
- Bot threads: each thread can be set **Share with task** or **Make private**; the **Bots** filter **All threads**
  lists teammates' threads ([Agents](https://docs.traycer.ai/panels/agents.md#stopping-archiving-and-deleting)).
- Teams have **Admin** and **Member** roles, one subscription and one credit pool with per-member monthly bundle
  limits ([Teams](https://docs.traycer.ai/account/teams.md)). A team computer can be added with
  `traycer host install --team <slug>`; "The team can run agents and read or change files on the computer"
  ([CLI](https://docs.traycer.ai/cli/commands.md#add-a-team-computer)).
- Prompt text is hidden in usage logs for team-billed usage ([Teams FAQ](https://docs.traycer.ai/account/teams.md#frequently-asked-questions)).

## UI surfaces

- Nine sidebar panels per Task, led by **Bots** ([Panels](https://docs.traycer.ai/panels/index.md)). No side panel
  lists agents: a bot's agents appear in two chips above its message box, one for working or waiting, one for failed.
  A bot with a failed agent shows **Failed** in the Bots panel until read ([Finding An Agent](https://docs.traycer.ai/panels/agents.md#finding-an-agent)).
- **Agent office**: a tab per Task drawing agents as people at desks (each host a floor, top-level agents in cabins,
  workers in pods), messages as envelopes, with a **Graph** view and a replay timeline. Signals include "!" (Needs
  you), "…" (Waiting for a reply), cracked screen (turn failed) and an envelope pile (unanswered requests)
  ([Agent Office](https://docs.traycer.ai/concepts/agent-to-agent.md#agent-office)).
- **Send to** on an artifact passage quotes it into a bot's composer ([Send to a Bot](https://docs.traycer.ai/panels/artifacts/editing.md)).
- Notifications have four severities (**Needs action**, **Failure**, **Done**, **Info**) across a notification center,
  tab indicators, OS notifications, phone push and sounds; a parent agent shows its children's status
  ([Notifications](https://docs.traycer.ai/concepts/notifications.md)).
- Mobile runs the same interface and reaches hosts through Traycer's relay ([Mobile App](https://docs.traycer.ai/account/mobile-app.md)).
  Bots can also be reached through Slack, Discord, Teams and Telegram channels (from source,
  [connector-bot-settings.ts](https://github.com/traycerai/traycer/blob/main/protocol/src/environment/connector-bot-settings.ts)).

## Safety

- Authorization is the permission mode plus the Auto judge and rules; **Never allow** actions "always come to you,
  whatever the conversation says" ([Permissions](https://docs.traycer.ai/settings/permissions.md#rules)).
- Messages can only be delivered to your own agents; collaborators' agents are read-only to you
  ([Agent-to-Agent](https://docs.traycer.ai/concepts/agent-to-agent.md#three-separate-capabilities)).
- Kill switches: **Stop all** for workers and background work, `--cascade` stop, and the **Resource monitor** to stop
  shells or kill agent processes ([Resource monitor](https://docs.traycer.ai/concepts/hosts/resource-monitor.md)).
  A global stop-all across Tasks is not documented.
- PR or merge gates: not documented. The **Pull Requests** panel shows agent PRs with CI and reviews and sends review
  feedback to an agent ([Pull Requests](https://docs.traycer.ai/panels/pull-requests.md)).

## Pricing

**Free** ($0) includes your own coding agents, unlimited sessions, cloud sync, sharing with invited people, remote
hosts, mobile and agent-to-agent communication. **Sync** ($20/user/month, $16 billed yearly) adds sharing a Task with a
whole team. Credits are optional, $1 each, and never expire ([Pricing](https://docs.traycer.ai/account/pricing.md)).

## Notable ideas for Mainframe

- Separate **reference, transcript read and message delivery** as three capabilities with their own rules, and reject
  messages to another person's agent (Work flow). Fits shared projects where bots belong to different people.
- An **agent selection guide** in Markdown, global plus per-repo, that bots read before delegating, instead of hard
  per-bot engine fields (Engine). Cheap to copy for the coordinator's task-engine choice.
- Delegated agents default to **Full access** unless the creator passes a mode; avoid this. Mainframe should inherit
  the parent's mode or cap it, as [T3 Code does](https://github.com/pingdotgg/t3code/blob/main/docs/user/subagents.md) (Autonomy).
- `--expect-reply` makes reporting back opt-in, and a cross-host message expires after 24 hours with **Not delivered**
  surfaced to the sender (Work flow). A clear model for delivery state of bot-to-bot messages.
- The **Agent office** replay of who messaged whom, with "envelope pile" for unanswered requests, is a good debugging
  view for hand-off chains (UI surfaces).
- **Share my agents**: collaborators can view and clone but never act in another person's agent (Teams). A simple
  default for shared project bots with private history.
