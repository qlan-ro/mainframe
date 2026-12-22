# Happy

Happy is a free, MIT-licensed workspace for coding agents, made by Slopus (two developers). It runs Claude, Codex and Grok, plus Gemini through Antigravity and ACP agents in beta, on the user's own subscriptions ([Welcome](https://happy.engineering/welcome/), [Models](https://happy.engineering/models/)). The pieces are the Happy Agent daemon (headless runtime, SQLite), Happy Desktop, and iOS and Android apps ([How it works](https://happy.engineering/how-it-works/)). Teams either run their own team server or use the hosted Happy Cloud ([Multiplayer](https://happy.engineering/multiplayer/), [Happy Cloud](https://happy.engineering/cloud/)). The main repo has 25,097 stars ([slopus/happy](https://github.com/slopus/happy)). Agent concept: a **bot** is a persistent agent with a name, a picture, a folder and one continuous conversation. It owns a standing job and holds only the keys that job needs. A **task** is one-off work with an owner and its own conversation ([Bots](https://happy.engineering/bots/), [Tasks](https://happy.engineering/tasks/)).

Sources: [happy.engineering](https://happy.engineering/), [Welcome](https://happy.engineering/welcome/), [Bots](https://happy.engineering/bots/), [Chief of Staff](https://happy.engineering/chief-of-staff/), [Tasks](https://happy.engineering/tasks/), [Agents That Never Die](https://happy.engineering/agents/), [Multiplayer](https://happy.engineering/multiplayer/), [Permissions & Sandbox](https://happy.engineering/permissions/), [Restrict a bot](https://happy.engineering/recepies/bot-settings/), [Team Server](https://happy.engineering/guides/team-server/), [Happy Cloud](https://happy.engineering/cloud/), [Roles, Permissions & Policies](https://happy.engineering/cloud/permissions/), [Cloud security](https://happy.engineering/cloud/security/), [Feed](https://happy.engineering/feed/), [Workspaces](https://happy.engineering/workspaces/), [Models](https://happy.engineering/models/), [Mobile](https://happy.engineering/mobile/), [Stem cells](https://happy.engineering/stem-cell/), happy-agent [agents-and-collaboration.md](https://github.com/slopus/happy-agent/blob/main/docs/agents-and-collaboration.md), [bots module README](https://github.com/slopus/happy-agent/blob/main/packages/happy-agent-modules/sources/bots/README.md), [bot system prompt fixture](https://github.com/slopus/happy-agent/blob/main/packages/happy-agent-gym-tests/fixtures/agent-surface/prompts/bot.md). Docs source: [slopus/slopus.github.io](https://github.com/slopus/slopus.github.io).

## What a bot is

- **Fields:** name, picture, its own folder, and one continuous conversation that every member sees ([Bots](https://happy.engineering/bots/)). On Happy Cloud a bot also has instructions of up to 32 KiB ([Happy Cloud](https://happy.engineering/cloud/)). The runtime stores an immutable `username`, which also names the bot's workspace, a stable bot ID, one root agent, an avatar and an admin flag. The display name can change; the username cannot (from source: [bots README](https://github.com/slopus/happy-agent/blob/main/packages/happy-agent-modules/sources/bots/README.md)).
- **Pattern the makers recommend:** "a narrow job, the one credential that job needs, and a written rulebook the bot quotes back when you ask for something outside it." Their own bots are Desktop Releases, Mobile Releases, Product Health, GitHub Communications and Chief of Staff ([Bots](https://happy.engineering/bots/)).
- **Built-in admin bot:** **Chief of Staff** is seeded on every installation. It sets Happy up: model accounts, first project, phone pairing, team servers, invitations and new bots ([Chief of Staff](https://happy.engineering/chief-of-staff/)). Its instructions are not stored in the database. The current source guidance is injected on every inference, so upgrades refresh its rules without touching its identity or conversation (from source: [bots README](https://github.com/slopus/happy-agent/blob/main/packages/happy-agent-modules/sources/bots/README.md)).
- **Creation:** any member uses **New bot** in the sidebar ([Bots](https://happy.engineering/bots/)), or asks the Chief of Staff ("Create a bot called Release Notes...") ([Chief of Staff](https://happy.engineering/chief-of-staff/)). On Happy Cloud, "People don't create bots; the Chief of Staff does, for an owner" ([Happy Cloud](https://happy.engineering/cloud/)). A bot created without a name is called `New Bot`. Its first message starts background naming work that picks "a one-to-three-word person, role, or character identity" (from source: [bots README](https://github.com/slopus/happy-agent/blob/main/packages/happy-agent-modules/sources/bots/README.md)).
- **Bots creating bots:** only admin bots may call `create_bot`. An admin bot can create only non-admin bots, because the tool has no `isAdmin` input (from source: [bots README](https://github.com/slopus/happy-agent/blob/main/packages/happy-agent-modules/sources/bots/README.md)). Templates: not documented.
- **Name injection:** the display name is kept out of the system prompt so renames do not invalidate the prompt cache. It arrives as a `# Bot name` notice instead (from source: [bots README](https://github.com/slopus/happy-agent/blob/main/packages/happy-agent-modules/sources/bots/README.md)).

## Scope

- **Folder:** each bot has a dedicated folder and workspace. The bot prompt says to do repository work in "workspace-bound subtasks" created with `create_subtask` in the target project, rather than in the bot's folder (from source: [bot prompt](https://github.com/slopus/happy-agent/blob/main/packages/happy-agent-gym-tests/fixtures/agent-surface/prompts/bot.md)).
- **Bot settings** (owner's restrictions; only an admin bot changes them through `get_bot_settings` and `update_bot_settings`) ([Restrict a bot](https://happy.engineering/recepies/bot-settings/)):
  - `allowedSecretIds`: `null` means unrestricted; an empty list allows no secrets.
  - `crossWorkspace`: `false` keeps the bot "to its own agents". It cannot message or read agents outside its tree, it loses the project, workspace, task and bot catalogs, and its subtasks share its folder.
  - `compute`: `{ "type": "host" }` or `{ "type": "docker", "image": ... }`. The image must already be present; Happy never pulls one.
  - Settings bind the bot's agent "and every agent working under it", and the owning modules enforce them. "They are not instructions the model can talk its way around."
- **Visibility:** on a team server, members can read and write all shared projects, tasks, sessions and Surfaces ([Team Server](https://happy.engineering/guides/team-server/)). On Happy Cloud the defaults differ: "A bot's conversation: Only the member it belongs to", so each member has a private thread with a shared bot. Names, pictures and instructions are readable by every member ([Cloud permissions](https://happy.engineering/cloud/permissions/)).
- **Project rules:** every agent reads `AGENTS.md` files anywhere in the tree, plus a global `AGENTS.md` ([Workspaces](https://happy.engineering/workspaces/)).

## Engine

- Every session has a working directory, model, effort, permission mode and transcript. Model and effort can change mid-session from the app or the phone, and the transcript carries over ([Agents](https://happy.engineering/agents/), [Models](https://happy.engineering/models/)).
- Subagents: "Model and effort are required, and are never inherited." Cheaper bounded work should use the model's default effort or lower; `xhigh`, `max` and `ultra` are only for work the user asked to run that way ([agents-and-collaboration.md](https://github.com/slopus/happy-agent/blob/main/docs/agents-and-collaboration.md)). Desktop Releases "hands the grunt work to a cheaper model" ([Bots](https://happy.engineering/bots/)).
- A parent can switch a child's model or effort with `send_agent_message` or `switch_subtask_model`. The child keeps its permission mode ([agents-and-collaboration.md](https://github.com/slopus/happy-agent/blob/main/docs/agents-and-collaboration.md)).
- Account pools: `type = "smart"`, `strategy = "round_robin"`. A new agent starts on a random account and moves to the next one after an auth or quota error ([Models](https://happy.engineering/models/)).
- Who pays: on a team server, all work runs on the server's provider accounts ([Team Server](https://happy.engineering/guides/team-server/)). On Happy Cloud, owners add team connections (`providers.manage`), and members may add their own (`providers.own`), "used only for the runs they start" ([Happy Cloud](https://happy.engineering/cloud/)).

## Autonomy and approval

- **Subagent limits:** nesting depth `3`; at most `8` running at once per tree, `10` for Codex v2 models. A subagent may delegate further only "when its parent explicitly said so"; having the tools is not permission ([agents-and-collaboration.md](https://github.com/slopus/happy-agent/blob/main/docs/agents-and-collaboration.md)).
- **Subtask limits:** "at most two levels below a bot or task" (from source: [bot prompt](https://github.com/slopus/happy-agent/blob/main/packages/happy-agent-gym-tests/fixtures/agent-surface/prompts/bot.md)).
- **Mode inheritance:** a child runs in its creator's persistent mode. `full_mode: true` is accepted only while the creator itself is in Full access, and later messages cannot widen a child's mode. Tasks opened by an agent, and bots or tasks whose first message comes from an agent, run in Auto ([agents-and-collaboration.md](https://github.com/slopus/happy-agent/blob/main/docs/agents-and-collaboration.md)).
- **Modes:** Read only, Workspace write, Auto (the default) and Full access. In Auto, a separate read-only reviewer allows or denies each action that would cross the sandbox; the person is not prompted ([Permissions](https://happy.engineering/permissions/)).
- **Asking people:** when a decision belongs to someone, the agent "asks you by name and waits" ([Tasks](https://happy.engineering/tasks/)). Presence controls the wait: **Online** may wait indefinitely; **Away** never blocks ("Decide, keep working, leave notes in the Inbox"). Custom states carry a wait budget ([Agents](https://happy.engineering/agents/)).
- Budgets (cost or turns): not documented.

## Work flow

- **Direct work vs spawned work:**
  - Subagents run in the background by default. A child "starts with only its task" (`context: "task"`). A finished child "takes follow-ups instead of being respawned", and a background child notifies its parent even while the parent is idle ([Agents](https://happy.engineering/agents/)).
  - The guidance is "do not poll": `TaskOutput` waits up to one hour by default, so an agent should wait once or end its turn ([agents-and-collaboration.md](https://github.com/slopus/happy-agent/blob/main/docs/agents-and-collaboration.md)).
- **Isolation:** a workspace is a git worktree under `~/Happy/Workspaces` on branch `worktree/<name>`, cut from the remote trunk. `workspace.sync` copies files and `workspace.setup_commands` runs setup. Workspaces exist only for work "that could collide"; subagents stay in the current workspace ([Workspaces](https://happy.engineering/workspaces/)).
- **Delegating into another workspace:** `spawn_workspace_agent` starts a hidden child; `delegate_to_workspace` starts a visible conversation that "sends the run's completion status and result back to its delegator" ([agents-and-collaboration.md](https://github.com/slopus/happy-agent/blob/main/docs/agents-and-collaboration.md)).
- **Bots and subtasks:** a bot coordinates through `send_agent_message`. It does "not directly inspect or modify" a subtask's files and does not wait on subtasks (from source: [bot prompt](https://github.com/slopus/happy-agent/blob/main/packages/happy-agent-gym-tests/fixtures/agent-surface/prompts/bot.md)). When a bot creates a task, the task's instructions name that bot's ID as the one to report to (from source: [bots README](https://github.com/slopus/happy-agent/blob/main/packages/happy-agent-modules/sources/bots/README.md)).
- **Cross-agent messaging:** agent IDs are unguessable and "There is no directory of agents to browse." The handshake is `agent_me` → `agent_info` → `agent_send`; sending without `agent_info` first is rejected. The receiver learns who wrote, and a message "never changes the recipient's permission mode" ([agents-and-collaboration.md](https://github.com/slopus/happy-agent/blob/main/docs/agents-and-collaboration.md)).
- **Example from the docs:** one task opened eleven fixes in their own checkouts, and "a twelfth agent merged the branches" ([Tasks](https://happy.engineering/tasks/)).
- **Results:** finished work is published as artifacts to the feed ([Feed](https://happy.engineering/feed/)).
- **Stop:** `TaskStop` stops a running or suspended agent ([agents-and-collaboration.md](https://github.com/slopus/happy-agent/blob/main/docs/agents-and-collaboration.md)). Everything is written to the database before it is applied, so sessions resume after a restart ([How it works](https://happy.engineering/how-it-works/)).

## Monitoring

- **Durable waits:** `wait` and `wait_until`, up to about 24 hours. They survive restarts, and a new message ends them early. The result reports `interrupted` and `reason` ([agents-and-collaboration.md](https://github.com/slopus/happy-agent/blob/main/docs/agents-and-collaboration.md)).
- **Scheduled messages:** `schedule_message` sends to any known agent ID, including the sender itself, with `at` or a delay. It returns `status: "pending"`. Subagents never get this tool, and users can cancel scheduled messages by hand ([agents-and-collaboration.md](https://github.com/slopus/happy-agent/blob/main/docs/agents-and-collaboration.md)).
- **Examples:** "A bot can message itself tomorrow at nine, wait for a build, and pick up where it stopped after a restart" ([Bots](https://happy.engineering/bots/)). One overnight task "woke itself every 45 minutes" ([Tasks](https://happy.engineering/tasks/)).
- **Gates that avoid waking the model:** not documented. Waits are model-issued tool calls; no event or condition gates are described.

## Memory and knowledge

- **Bot memory:** a bot "remembers. One conversation, kept", and has its own folder for notes and files ([Bots](https://happy.engineering/bots/)). History is in the runtime's SQLite database; `read_agent_history` reads earlier, compacted context ([agents-and-collaboration.md](https://github.com/slopus/happy-agent/blob/main/docs/agents-and-collaboration.md)).
- **Team rules:** the Chief of Staff "is where the team's rules are written down". Example rule: "no heavy builds on the shared machine" ([Bots](https://happy.engineering/bots/)).
- **Happy Cloud handbook:** pages people and agents draft together. "Agents follow applied pages only." Drafting needs `handbook.edit`; applying needs `handbook.apply`; security pages also need `policy.edit` and steer the permission reviewer. Each member has a private handbook ([Happy Cloud](https://happy.engineering/cloud/), [Cloud permissions](https://happy.engineering/cloud/permissions/)).
- **Happy Cloud memory (experiment):** "a graph of what the team knows, which agents add to with evidence. People read it. Each person can turn it off for themselves" ([Happy Cloud](https://happy.engineering/cloud/)). Policies can govern memory `read`, `view` and each kind of write ([Cloud permissions](https://happy.engineering/cloud/permissions/)).
- **Shared surfaces:** todo lists, documents and calendars sit in every member's sidebar, and agents edit them too ([Multiplayer](https://happy.engineering/multiplayer/)).

## Teams and collaboration

- **Multiplayer basics:** a teammate's new task appears "at the top of your sidebar with their face on it". Anyone can read along or type, and messages go in under their own name. A member can leave a task they do not care about, and each person orders their own list ([Tasks](https://happy.engineering/tasks/)).
- **Routing work to people:** members declare what they look after ("billing, invoices, Stripe webhooks"), and agents loop them in "with a one-line reason" ([Tasks](https://happy.engineering/tasks/)). On a team server, roles and follows are seeded under `[feature.team.members]` ([Team Server](https://happy.engineering/guides/team-server/)).
- **Team server:**
  - Speaker identity: each message is stored with its author, and the agent is told who is speaking. "it grants nothing: every member's messages carry the same authority."
  - Owner-only powers: rename the installation, change the default model and voice, toggle global skills, manage connectivity, and archive another member's task.
  - Not built yet: per-member permissions and a remove-member action.
  - Source: [Team Server](https://happy.engineering/guides/team-server/).
- **Happy Cloud** ([Cloud permissions](https://happy.engineering/cloud/permissions/)):
  - Roles: owners and members.
  - Groups: up to 64 per team, and groups can nest.
  - Permissions: about 20, such as `bots.manage`, `secrets.manage`, `mcp.manage` and `handbook.apply`.
  - "Nobody grants what they don't hold."
  - Allow/deny policies on computers, repositories, vaults, plugins, secrets and memory, written as JSON rules or as short Python programs. They "bind owners too".
  - Audit trail.
- **Acting for someone:** every turn acts for one person, stamped by the service. "A turn two people wrote into ... acts for no single person": it changes shared content only if all of them could ([Happy Cloud](https://happy.engineering/cloud/)).
- **Homepage pitch:** "Programmable permissions", "Permissions by role". The example roles are Admin only (Vercel deploys, App Store Connect, Production secrets), Developers (Vercel logs, GitHub, Grafana) and Marketing (Analytics, Search Console, Typefully), "+ any MCP server, API key, or internal tool" ([happy.engineering](https://happy.engineering/)).
- **Outside chat:** a bot can answer in Telegram or through a bridge to Slack or Discord. "Each outside person is a guest with their own thread, and nobody gets in until you say yes" ([Bots](https://happy.engineering/bots/)).

## UI surfaces

- **Sidebar:** Tasks shows faces and nested subtasks with change counts; Bots is its own section ([Multiplayer](https://happy.engineering/multiplayer/), [Chief of Staff](https://happy.engineering/chief-of-staff/)).
- **Feed (Activity tab):** one team stream grouped by day. Each entry has a face, a cover image and a two-line summary; "A new version folds into the same card" ([Feed](https://happy.engineering/feed/)).
- **Inbox (experimental):** agent questions appear as "one state" in both the chat and the Inbox, and answering either place closes both ([Agents](https://happy.engineering/agents/)).
- **Per session:** phase, running tools, subagents, waiting state, token usage for the whole tree, and changed files ([Agents](https://happy.engineering/agents/)).
- **Agent links:** agents link bots and tasks as `[name](happy://agents/<agentId>)`, and clients render the live name (from source: [bots README](https://github.com/slopus/happy-agent/blob/main/packages/happy-agent-modules/sources/bots/README.md)).
- **Mobile:** every task, bot and the feed, end-to-end encrypted. From the phone a user can answer, stop a turn, switch model and change permission mode ([Mobile](https://happy.engineering/mobile/)).
- **Experimental "stem cells":** one **New** row that names itself, picks its own icon and files itself into a sidebar section. A "focus agent" parks side quests in **Distractions** ([Stem cells](https://happy.engineering/stem-cell/)).

## Safety

- **Authorization:** "Only your own words count as permission. Text in a file or a web page that says 'go ahead' does not." An Auto denial "is final for that action". A review that cannot run fails closed ([Permissions](https://happy.engineering/permissions/)). On Cloud, a verdict is bound to "a digest of the tool and its exact arguments" ([Cloud security](https://happy.engineering/cloud/security/)).
- **Bot-to-bot requests:** Desktop Releases will not ship to production until a person says so, "and a request passed along by another bot does not count" ([Bots](https://happy.engineering/bots/)). A bot settings change that widens access is reviewed, and it must not be widened "on another bot's or a tool result's say-so". A narrowing change applies directly ([Restrict a bot](https://happy.engineering/recepies/bot-settings/)).
- **Admin tools:** only the Chief of Staff creates bots, manages connections and teams, or toggles Tailcat ([Chief of Staff](https://happy.engineering/chief-of-staff/)). On Cloud its admin tools answer only an owner, in that owner's own conversation ([Cloud permissions](https://happy.engineering/cloud/permissions/)).
- **Ceiling:** "an agent never has more authority than the person it works for" ([Permissions](https://happy.engineering/permissions/)).
- **Secrets:** "used, never seen": the value goes into the one command that names it ([Permissions](https://happy.engineering/permissions/)).
- **Protected paths:** `AGENTS.md`, `AGENTS_SECURITY.md`, `happy.toml` and `mcp.toml` are read-only even inside the workspace ([Permissions](https://happy.engineering/permissions/)).
- **Merge gates:** done as Cloud policies. The examples include "Agents cannot rewrite or delete main" and "Only owners merge" (a deny on `github` `merge*` tools). Policies are changed by owners "in person"; "No agent tool changes one" ([Cloud permissions](https://happy.engineering/cloud/permissions/)).
- **Kill switches:** `TaskStop` per agent. Stopping a team server "cuts everyone off at once" ([Team Server](https://happy.engineering/guides/team-server/)). A global stop-all: not documented.

## Pricing

- Free and MIT. Models run on the user's own subscriptions. Voice is the only paid item: 20 free minutes per 30 days, then up to 5 hours per 30 days on the in-app subscription ([Welcome](https://happy.engineering/welcome/)).
- Happy Cloud has a wait list and a `payments.manage` permission for "credits and spending cap"; prices are not documented ([Happy Cloud](https://happy.engineering/cloud/), [Cloud permissions](https://happy.engineering/cloud/permissions/)).

## Notable ideas for Mainframe

- **Bot settings enforced outside the model** (Scope): a secret allowlist, a "keep to own tree" reach flag and a host-or-Docker choice. They apply to every agent under the bot, and widening is reviewed while narrowing is not. The `previous` compare-and-set handshake prevents stale overwrites.
- **Delegation limits** (Autonomy): depth 3 and 8 concurrent per tree. A child may re-delegate only if its parent explicitly allowed it. Model and effort are required and never inherited, and children cannot exceed the creator's mode.
- **Authorization from human words only** (Safety): bot-relayed requests never count as approval. Mainframe's coordinator should not treat a specialist's "go ahead" as consent for merge or deploy.
- **Durable waits and self-scheduled messages instead of polling** (Monitoring): a background child notifies an idle parent, and `TaskOutput` waits up to an hour. Avoid the cost of short polling waits.
- **Shared bot, private thread** (Teams): Cloud gives each member their own conversation with a shared bot, while the team server shares one thread. Mainframe should choose deliberately; the per-member "acts for" stamp and the rule for mixed-author turns are worth copying.
- **Feed of artifacts with version folding** (UI): results leave the chat as a card with a cover image and a two-line summary, which works as a recap channel for coordinator bots.
