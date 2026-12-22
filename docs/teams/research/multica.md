# Multica

Multica is a team workspace (issue board, chat, docs) where coding agents are teammates alongside people. It
is made by Index Labs (Hong Kong) Limited and is source-available under the "Multica License": Apache 2.0 plus
extra conditions, with `server/ee/` and `packages/ee/` under separate terms
([LICENSE](https://github.com/multica-ai/multica/blob/b9df6ebbd45bb3f3a469806817809c198ebb51d2/LICENSE)). It
runs as a hosted cloud, a self-hosted server, an Electron desktop app with a built-in daemon, and an iOS app
that has to be built from source
([README](https://github.com/multica-ai/multica/blob/b9df6ebbd45bb3f3a469806817809c198ebb51d2/README.md)).
Multica ships no model. A local daemon drives 31 agent CLIs, including Claude Code, Codex, Cursor and
Antigravity. The bot concept in one line: an agent is a named, reusable configuration (instructions, skills,
runtime, model, Access) that "executes only when triggered", and squads put one agent in a leader role over
other agents and people ([Core concepts](https://multica.ai/docs/concepts)).

Sources: [multica.ai](https://multica.ai/), [pricing](https://multica.ai/pricing),
[changelog](https://multica.ai/changelog), [docs](https://multica.ai/docs) (MDX source in
[`apps/docs/content/docs`](https://github.com/multica-ai/multica/tree/b9df6ebbd45bb3f3a469806817809c198ebb51d2/apps/docs/content/docs)),
[GitHub repo multica-ai/multica](https://github.com/multica-ai/multica),
[VISION.md](https://github.com/multica-ai/multica/blob/b9df6ebbd45bb3f3a469806817809c198ebb51d2/VISION.md).

## What a bot is

- **Agent fields:** "Name, avatar, and description" (the description is display-only and "never enters the
  execution prompt"), **Instructions** (used on every run), **Conversation starters** (up to three),
  **Skills**, "Runtime, model, and thinking level" (plus a service tier on Codex), **Access**, and "Execution
  settings": concurrency limit, environment variables, CLI arguments, MCP, and messaging integrations
  ([Agents](https://multica.ai/docs/agents)).
- **Not a process:** "An agent doesn't keep running in the background." It produces runs only when work
  arrives ([Agents](https://multica.ai/docs/agents)).
- **Creation:** **New agent** has three steps: choose a runtime (only online ones can be picked), configure
  the agent, then **Create agent**. Only **Name** (unique among active agents) and **Runtime** are required.
  **Let AI write it** sends the draft to an "Agent Builder" that asks for the missing details in a
  conversation and fills in the configuration ([Create an agent](https://multica.ai/docs/agents-create)). The
  builder runs on a hidden system agent that "never appears in normal agent lists and cannot be selected as an
  assignee" (from source,
  [agent_builder.go](https://github.com/multica-ai/multica/blob/b9df6ebbd45bb3f3a469806817809c198ebb51d2/server/internal/handler/agent_builder.go)).
  Agents can also be duplicated with `multica agent copy`. Env values and MCP configuration are never copied
  ([Create an agent](https://multica.ai/docs/agents-create)).
- **Built-in coordinator "Mika":** every workspace gets one built-in "default agent and Chief of Staff". Its
  prompt tells it to route work itself rather than naming an agent for the member: answer in chat when one
  turn is enough, otherwise create an issue and route it "to the smallest thing that fits": itself, a
  teammate, "a new specialist agent, when the workspace will reuse that capability", a squad, or an autopilot
  (from source,
  [INSTRUCTIONS.md](https://github.com/multica-ai/multica/blob/b9df6ebbd45bb3f3a469806817809c198ebb51d2/server/internal/service/builtin_agents/mika/INSTRUCTIONS.md)).
  It must "Never check out a repository, edit code, or produce a deliverable inside a chat turn". The
  product-owned prompt ships in the server binary, so a deploy updates every workspace, and admins' "Workspace
  notes" are layered under it (from source,
  [builtin_agents.go](https://github.com/multica-ai/multica/blob/b9df6ebbd45bb3f3a469806817809c198ebb51d2/server/internal/service/builtin_agents.go)).
  Mika has a concurrency of 3 and workspace-wide visibility, and the server keeps one Mika per workspace by
  `system_key`, not by name (from source,
  [mika_agent.go](https://github.com/multica-ai/multica/blob/b9df6ebbd45bb3f3a469806817809c198ebb51d2/server/internal/handler/mika_agent.go)).
  The public docs mention Mika only once ([Members and roles](https://multica.ai/docs/members-roles)).
- **Agents proposing agents:** Mika may create a specialist, but only after "a concrete preview" and
  confirmation (INSTRUCTIONS.md above). A library of agent templates is not documented.
- **Skills:** a `SKILL.md` plus supporting files. Each file is at most 1 MiB. A skill holds up to 512
  supporting files and 8 MiB in total. Skills can be created manually, imported from a folder or archive,
  imported from a URL (GitHub, ClawHub, Skills.sh, with **Update** from source), or copied from a runtime.
  They attach to many agents, and each binding can be switched on or off
  ([Skills](https://multica.ai/docs/skills)).

## Scope

- **Workspace** is the outer scope. All agents, issues and settings live in one ([Core
  concepts](https://multica.ai/docs/concepts)).
- **Projects** group issues and carry the context runs receive: "the project's name and description are added
  to that run's context". **Resources** are GitHub repositories (with an optional ref and sparse paths) or
  local directories bound to one daemon ([Projects](https://multica.ai/docs/projects), [Project
  resources](https://multica.ai/docs/project-resources)). The daemon writes `.multica/project/resources.json`
  into the run directory ([Project resources](https://multica.ai/docs/project-resources)).
- **No folder scoping:** agents are not scoped to projects or folder globs. Scope comes from the issue's
  project and from Access. Per-agent project or folder scope is not documented.
- **Private projects:** an agent run "sees a private project only when both the person who triggered the run
  and the agent's owner are on the list" ([Projects](https://multica.ai/docs/projects#private-projects)).
- **Who can run an agent (Access):** **Only me** (the default), **Entire workspace**, or **Specific people**
  (Business plan). Admins can see and manage every agent but "cannot bypass Access to run someone else's 'Only
  me' agent". Only the owner can change Access
  ([Agents](https://multica.ai/docs/agents#permissions-and-access)).
- **Runtimes are private by default.** The owner can make one **Public** or share it with **Specific
  members**. Sharing a runtime does not share the CLI's login ([Daemon and
  runtimes](https://multica.ai/docs/daemon-runtimes#private-and-public-runtimes)).

## Engine

- **Provider:** one runtime maps to one AI coding tool on one machine. The agent picks a runtime, then a model
  and thinking level. Left blank, the CLI default applies. Model changes apply to runs picked up afterwards
  ([Create an agent](https://multica.ai/docs/agents-create)).
- **Engine per chat vs per task:** the engine is set per agent, not per run. A task-specific engine is not
  documented. A queued run can be moved to another agent with **Switch agent**
  ([Runs](https://multica.ai/docs/tasks)).
- **Cost visibility:** estimated cost, tokens and agent time per run, per issue, per agent and per squad.
  Claude Code and Codex runtimes show their 5-hour and weekly plan limits
  ([Runs](https://multica.ai/docs/tasks), [Daemon and
  runtimes](https://multica.ai/docs/daemon-runtimes#concurrency-limits)). Cost tiers are not documented.

## Autonomy and approval

- **Nothing starts on its own:** "Agents never start work on their own — every run is triggered by an explicit
  action": an assignment, a mention, a chat message, an autopilot or a wakeup ([How Multica
  works](https://multica.ai/docs/how-multica-works)).
- **Start gates:** **Confirm assignment** has a **Don't start yet** option. An issue in `backlog` never starts
  a run. Unfinished blockers hold back the start until they end ([Assign
  issues](https://multica.ai/docs/assigning-issues)).
- **Tool approvals are off:** Claude Code runs with `--permission-mode bypassPermissions` and Codex with
  `sandbox_mode = "danger-full-access"`, and "approval prompts are answered automatically" ([Security
  model](https://multica.ai/docs/security-model)). There is no per-tool approval step.
- **Concurrency:** 6 runs per agent and 20 per daemon by default. The effective limit is the smaller of the
  two ([Daemon and runtimes](https://multica.ai/docs/daemon-runtimes#concurrency-limits)).
- **Squad handoff limits:** with **Members hand off directly**, the issue goes back to the leader after 3
  back-and-forth rounds between the same two members, after 20 member handoffs in 24 hours, when a member run
  fails, or when a reply names no next owner. "These limits are fixed"
  ([Squads](https://multica.ai/docs/squads#collaboration-mode)).
- **Agent ping-pong:** when agent A @-mentions B and B mentions A back, duplicate runs are merged, but Multica
  "does not decide whether the collaboration should end. Write when to stop into the agent instructions"
  ([Mentions](https://multica.ai/docs/mentioning-agents)).
- **Wakeup loop guards:** a rule pauses when the trigger chain "passes through the rule a third time with no
  person in between", or when it fires more than 12 times in an hour. Limits are 32 active wakeups per issue
  and 1,000 per workspace ([Issue wakeups](https://multica.ai/docs/issue-wakeups#limits)).
- **Budgets:** autopilot runs are capped per plan per month. Over the cap, scheduled runs are skipped as
  `quota_exceeded` ([Plans and billing](https://multica.ai/docs/billing)). Per-agent spend budgets are not
  documented.

## Work flow

- **The unit is the issue, and each trigger makes a run.** A run moves through `deferred`, `queued`,
  `dispatched`, `waiting_local_directory`, `running`, then `completed`, `failed` or `cancelled`. Results come
  back to the issue timeline ([Runs](https://multica.ai/docs/tasks)).
- **Status contract:** by default agents set an issue to In Progress when they start and to In Review when
  they deliver. "`done` is left to a person", or to the GitHub integration when every linked PR merges
  ([Assign issues](https://multica.ai/docs/assigning-issues), [Team agent
  pool](https://multica.ai/docs/team-agent-pool)).
- **Isolation:** each run gets its own directory under `~/multica_workspaces/`, with git worktrees made from a
  shared bare-repo cache ([Security model](https://multica.ai/docs/security-model), [Daemon and
  runtimes](https://multica.ai/docs/daemon-runtimes#cleanup)). Local directories run either `in_place`
  (**Direct**; runs queue one at a time on the folder) or in `worktree` mode (**Parallel**). Worktree mode
  replays the user's uncommitted and untracked files and yields "one branch per conversation", for example
  `agent/<agent>/<issue>`. "Multica never merges it for you" ([Project
  resources](https://multica.ai/docs/project-resources)).
- **Follow-ups to running work (steering):** a reply to a running agent offers **Add to current run**, **Start
  after this run**, **Stop and start over**, and **Won't start this time**. The comment then shows "Waiting
  for … to read it" and, once read, "Read by …". Steering needs a minimum CLI version, for example Claude Code
  2.1.110 or Codex 0.100.0 ([Mentions](https://multica.ai/docs/mentioning-agents#steer-a-running-agent),
  [Providers](https://multica.ai/docs/providers)). New comments merge into a run that is still waiting to
  start.
- **Squad hand-off:** assigning an issue to a squad wakes only the leader. On every turn the server appends
  three blocks to the leader's prompt: a non-editable **Squad Operating Protocol**, a **Squad Roster** with
  exact mention markdown such as `[@Name](mention://agent/<uuid>)`, and the **Squad Instructions**. The leader
  posts one delegation comment, records `multica squad activity <issue> action|no_action|failed --reason`, and
  stops ([Squads](https://multica.ai/docs/squads)). The protocol says "Be terse" and tells the leader not to
  restate the issue body, and to "exit silently" on `no_action` (from source,
  [squad_briefing.go](https://github.com/multica-ai/multica/blob/b9df6ebbd45bb3f3a469806817809c198ebb51d2/server/internal/handler/squad_briefing.go)).
  Members get a **Squad Member Brief**. The leader is woken by most later comments; the full re-trigger table
  is in [Squads](https://multica.ai/docs/squads#leader-re-trigger-rules).
- **Workflows (fixed hand-offs):** each status column can name **On entering, hand to** (an agent, squad,
  member or **Project lead**), **What this step does**, and **Next step**: either **By instructions** or **Set
  routes** (**When done, move to** and **If rejected, send back to**)
  ([Workflows](https://multica.ai/docs/workflows)). A run bound to one step cannot move the issue after
  someone else moved it: `409 workflow_step_moved` ([Issue
  wakeups](https://multica.ai/docs/issue-wakeups#workflow-steps)).
- **Sub-issue stages:** sub-issues can carry stages 1, 2, 3 and so on. A later stage waits for the earlier
  ones. A system rule wakes the parent's assignee when a stage closes and again when all sub-issues close
  ([Issues](https://multica.ai/docs/issues), [Issue
  wakeups](https://multica.ai/docs/issue-wakeups#child-done)).
- **Failure and retry:** transient faults retry automatically: 2 attempts by default, 3 for tool network
  errors. Agent errors (auth, quota, config) never retry. Failure codes such as `agent_blocked` and
  `iteration_limit` are listed. A manual retry reruns the original agent and continues the session when that
  is safe ([Runs](https://multica.ai/docs/tasks)).
- **Stop:** stop from the execution log. "Changing an issue's assignee or status does not stop a run that has
  already started". Archiving an agent cancels all its unfinished runs ([Runs](https://multica.ai/docs/tasks),
  [Agents](https://multica.ai/docs/agents)).

## Monitoring

- **Issue wakeups:** a rule on an issue, set as **When** → **Wake** (an agent) → **What to do when woken** (up
  to 12,000 bytes). Conditions include a time, a recurring check (needs an end date), a reply, a field value,
  a run ending, sub-issues finishing, a linked PR's CI, merge or conflict, another issue's status, and 25 raw
  events. Defaults: **Trigger once**, **Wait up to** 7 days, and on timeout the agent is woken and told the
  event did not happen ([Issue wakeups](https://multica.ai/docs/issue-wakeups)).
- **Gates checked without the model:** "Multica checks field, sub-issue, PR, and other-issue conditions
  itself", within about 30 seconds. A recurring check can end with a **silent check** (`multica issue wakeup
  checkin --note`): no comment, only a timeline note, and consecutive silent checks collapse into one entry.
  Agents schedule their own wakeups with `multica issue wakeup create` ([Issue
  wakeups](https://multica.ai/docs/issue-wakeups)).
- **Chat follow-ups:** in chat, the agent can create a wakeup that reports back into the same conversation.
  Conditions wait 24 hours by default and 7 days at most. Reminders can be set up to 30 days ahead, with at
  most 10 active per conversation ([Chat](https://multica.ai/docs/chat#follow-up-later)).
- **Autopilots:** a **Runbook** (up to 65,536 characters), an assignee (an agent or squad), and cron or
  webhook triggers. The mode is **Create issue** or **Run only**. Webhook filters support conditions on
  payload fields (up to 20 per rule) and record ignored deliveries as `event_filtered` or `payload_filtered`
  without starting a run. An autopilot pauses itself at a 90% failure rate over at least 50 runs in 7 days
  ([Autopilots](https://multica.ai/docs/autopilots)).

## Memory and knowledge

- **No agent memory store is documented.** Context lives in the issue (description, comments, history), the
  project description and resources, skills, and workspace docs ([Core
  concepts](https://multica.ai/docs/concepts), [Projects](https://multica.ai/docs/projects)).
- **CLI-native memory is turned off:** Codex native memory is off per run ("so memories from this machine or
  an earlier run do not carry into another workspace"). `MULTICA_CODEX_MEMORY=1` turns it back on ([Daemon and
  runtimes](https://multica.ai/docs/daemon-runtimes#codex-memory)).
- **Workspace docs:** two sections, **Workspace** and **Only me**. Agents read and edit docs with `multica
  doc` commands. Agent runs default to `--scope workspace` "so private drafts are not pulled into shared
  tasks" ([Workspace docs](https://multica.ai/docs/workspace-docs)).
- **Mika workspace notes:** admins add team context under Mika's system prompt (from source,
  [builtin_agents.go](https://github.com/multica-ai/multica/blob/b9df6ebbd45bb3f3a469806817809c198ebb51d2/server/internal/service/builtin_agents.go)).
  Automatic capture of preferences is not documented.

## Teams and collaboration

- **Roles:** `owner`, `admin`, `member`, and guests. Guests see only the projects shared with them and "cannot
  run or @-mention agents" ([Members and roles](https://multica.ai/docs/members-roles)).
- **Shared agent pool:** a worked example for 10 developers covers shared agents on a public runtime, a squad,
  and a **Delivery** workflow (Development → Review → QA by a member) ([Team agent
  pool](https://multica.ai/docs/team-agent-pool)).
- **Squads mix people and agents.** The leader must be an agent. "A squad does not widen access": to assign a
  squad, a person must be allowed to run its leader ([Squads](https://multica.ai/docs/squads)).
- **Private vs shared history:** chat is "fully private": "nobody else ..., admins included, can see it".
  Issues are the shared record ([Chat](https://multica.ai/docs/chat)). **Restrict tool details** hides tool
  inputs and outputs from everyone except the agent's owner and admins
  ([Agents](https://multica.ai/docs/agents#permissions-and-access)).
- **Acting on behalf of a person:** wakeup runs act on behalf of their creator, and Access is re-checked
  before each run starts ([Issue wakeups](https://multica.ai/docs/issue-wakeups)). An agent may touch its
  owner's inbox only when the owner is the verified upstream human of the run, and "This identity follows
  agent delegation chains" ([Inbox](https://multica.ai/docs/inbox)).

## UI surfaces

- **Board and issues:** agents are assignees like people. The issue header shows a live chip ("Engineer is
  working"). The **Execution log** in the issue sidebar has **View transcript**, **Switch agent**, stop and
  retry ([Runs](https://multica.ai/docs/tasks)).
- **Agent list:** shows **Availability** (online, offline, unstable) and **Workload** (working, queued, idle).
  The sidebar's **Working** view lists every issue an agent is running on now
  ([Agents](https://multica.ai/docs/agents), [Team agent pool](https://multica.ai/docs/team-agent-pool)).
- **Chat:** a **Chat** page plus a floating window (`⌘J`), with chips in the status bar for running or unread
  chats. A chat can attach **Project context** ([Chat](https://multica.ai/docs/chat)).
- **Squad and trigger previews:** **What members receive** shows each squad agent's brief. A trigger preview
  under the comment box lists which agents a comment will start, and an agent can be unticked
  ([Squads](https://multica.ai/docs/squads), [Mentions](https://multica.ai/docs/mentioning-agents)).
- **Notifications:** the inbox gets assignments, @-mentions, failed runs and paused autopilots, not every
  step. "Agents have no inbox" ([Inbox](https://multica.ai/docs/inbox)).
- **Chat channels:** Slack, Feishu/Lark, DingTalk, WeCom, Telegram and WeChat bots bound to an agent, with
  `/new`, `/clear` and `/issue` ([Chat integrations](https://multica.ai/docs/channels)).
- **Mobile:** an iOS app (iPhone and iPad) built from source. There is no Android client ([Mobile
  app](https://multica.ai/docs/mobile-app)).

## Safety

- **No sandbox:** a run executes "with the full permissions of the operating-system user running the daemon".
  The recommended boundary is a dedicated Unix user, a container or a VM ([Security
  model](https://multica.ai/docs/security-model)).
- **Run-scoped API tokens:** `MULTICA_TOKEN` "is bound to that agent and that run", so a run cannot act as the
  user or another agent ([Security model](https://multica.ai/docs/security-model)).
- **Credentials:** `custom_env` is stored on the server. Values are never returned, and reads are audited and
  limited to owners and admins. Running agents cannot call the env endpoints ([Create an
  agent](https://multica.ai/docs/agents-create)).
- **Merge gate:** review is a status, not a merge button. Agents stop at `in_review`, worktree branches are
  never auto-merged, and agents can commit as `multica[bot]` with a `Co-authored-by` line for the human who
  triggered the run ([Team agent pool](https://multica.ai/docs/team-agent-pool),
  [GitHub](https://multica.ai/docs/github-integration)). A merge-proof style check is not documented.
- **Kill switches:** per run (stop in the execution log), per agent (archiving cancels its runs), per wakeup
  (a switch), and pausing an autopilot. A workspace-wide "stop all" is not documented
  ([Runs](https://multica.ai/docs/tasks), [Agents](https://multica.ai/docs/agents)).
- **Skills are not vetted:** Multica "does not review, sign, or sandbox" imported skills
  ([Skills](https://multica.ai/docs/skills)).

## Pricing

Seats are per human. "agents, runtimes, squads, and skills are unlimited on every plan". **Free**: up to 2
members, 200 autopilot runs a month. **Pro**: $15 per member per month ($12 yearly), 1,000 autopilot runs per
member per month. **Business**: $30 ($24 yearly), 3,000 runs per member per month, plus private projects,
**Specific people** Access and runtime sharing. **Enterprise**: custom. There is a 14-day Business trial
([Pricing](https://multica.ai/pricing), [Plans and billing](https://multica.ai/docs/billing)). Self-hosting
inside your organisation is free and has no limits
([README](https://github.com/multica-ai/multica/blob/b9df6ebbd45bb3f3a469806817809c198ebb51d2/README.md)).

## Notable ideas for Mainframe

- **A coordinator that only routes (Work flow):** the squad leader is told in a fixed, server-injected
  protocol to delegate by exact mention, be terse, record an evaluation (`action` / `no_action` / `failed`),
  and stop. A silent `no_action` leaves a timeline entry instead of a chat message. Mainframe's coordinator
  could log every wake the same way, even when it does nothing.
- **Product-owned system prompt plus user notes (What a bot is):** Mika's prompt ships with the server and is
  layered over editable "Workspace notes". The built-in bot then improves with releases without overwriting
  user text. Its routing ladder (answer in chat → itself → a teammate → a new specialist → a squad → an
  autopilot) is a ready-made rule for Mainframe's per-project coordinator.
- **Fixed hand-off guards (Autonomy):** at most 3 back-and-forth rounds between the same two members, 20
  member hand-offs a day, and a fallback to the leader on failure or when no next owner is named. The wakeup
  chain also stops on the third pass "with no person in between". These limits are simple to explain and to
  show on a timeline.
- **Wakeup rules checked by the server (Monitoring):** conditions on fields, PRs, sub-issues and other issues
  are evaluated without the model. Each rule has defaults for wait time, maximum fires and timeout behaviour,
  and recurring checks can end with a silent `checkin`. This is close to Synara's gated watches, with richer
  conditions tied to issues.
- **Steering choices on a running agent (Work flow):** each follow-up message picks **Add to current run**,
  **Start after this run**, **Stop and start over**, or **Won't start this time**, with a "Read by …" receipt.
  Mainframe could copy this for messages to a busy bot.
- **Avoid:** no tool approvals and no sandbox (`bypassPermissions` by default), and no agent memory beyond
  issues, projects and docs. Mainframe should keep per-bot approval gates, a stop-all control, and memory
  capture rules.

