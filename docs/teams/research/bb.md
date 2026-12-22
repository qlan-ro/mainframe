# bb

bb, from Terragon Labs, is "an agentic IDE that builds itself". It runs coding agents in threads that you can follow
live, steer, or "hand off to another agent" ([README](https://github.com/get-bb/bb/blob/main/README.md)). It is MIT
licensed, has about 6.8k stars, and runs on macOS, Windows and Linux (desktop or `npx bb-app@latest`), with iPhone
(TestFlight) and Android apps ([site](https://getbb.app/)). bb has no named bot personas. Its agent concept is threads:
a **parent** thread spawns child threads, and a **manager** is "one long-lived thread for a job". The manager learns
skills and runs on automations ([orchestrate guide](https://getbb.app/guides/orchestrate-coding-agents)).

Sources: [getbb.app](https://getbb.app/),
[Orchestrate your coding agents](https://getbb.app/guides/orchestrate-coding-agents),
[Run an agent on a schedule](https://getbb.app/guides/run-an-agent-on-a-schedule),
[README](https://github.com/get-bb/bb/blob/main/README.md),
[configuration.md](https://github.com/get-bb/bb/blob/main/docs/configuration.md),
[VISION.md](https://github.com/get-bb/bb/blob/main/docs/VISION.md),
[multiple-devices.md](https://github.com/get-bb/bb/blob/main/docs/multiple-devices.md).

## What a bot is

- There is no bot entity with name, role or avatar fields. The nearest thing is a **manager**: a thread named after a job.
  You "walk through it once, correct it, then ask it to save a skill (e.g. `issue-triage`)"
  ([orchestrate guide](https://getbb.app/guides/orchestrate-coding-agents)).
- A manager's lasting knowledge is its skill, not its transcript: "Long threads get compacted, so corrections should be
  added to the skill" ([orchestrate guide](https://getbb.app/guides/orchestrate-coding-agents)).
- The homepage demo shows a pinned thread called "Chief" ([site](https://getbb.app/)). No docs describe "Chief" as a
  feature, so it appears to be an ordinary pinned thread.
- Skills are `SKILL.md` folders. User skills live in `<dataDir>/skills/<name>/` (usually `~/.bb/skills`), project skills
  in `<folder>/.bb/skills/<name>/`, and plugins can contribute more. "Project skills override user skills, which override
  plugin skills, by name" ([configuration](https://github.com/get-bb/bb/blob/main/docs/configuration.md#skills)).
- An agent creates skills when asked. The build-and-review recipe ends by offering to save itself at
  `.bb/skills/build-and-review/SKILL.md` ([orchestrate guide](https://getbb.app/guides/orchestrate-coding-agents)).
- Templates: Automations has a **Browse** list of templates
  ([schedule guide](https://getbb.app/guides/run-an-agent-on-a-schedule)). Bot templates: not documented.

## Scope

- Threads belong to a project and an environment (`BB_PROJECT_ID`, `BB_ENVIRONMENT_ID`, `--project`,
  `--environment`) ([orchestrate guide](https://getbb.app/guides/orchestrate-coding-agents)).
- Instructions are layered. bb appends `<dataDir>/AGENTS.md` (all projects) and then `<folder>/.bb/AGENTS.md`
  (repo-specific) to every provider thread's system prompt. bb injects these itself, "so they apply to every provider".
  Provider-native `AGENTS.md` and `CLAUDE.md` stay separate
  ([configuration](https://github.com/get-bb/bb/blob/main/docs/configuration.md#agent-instructions)).
- `sharedSkillRoots` in `~/.bb/config.json` adds one provider-neutral skill collection for user and project
  ([configuration](https://github.com/get-bb/bb/blob/main/docs/configuration.md#skills)).
- Folder globs or a per-bot scope: not documented.

## Engine

- Each thread picks a provider. Claude Code, Codex and Pi are built in, and any ACP agent works. Cursor, opencode and
  Hermes Agent work once installed ([orchestrate guide](https://getbb.app/guides/orchestrate-coding-agents)).
- Children can use another provider: `bb provider list` to "pick a signed-in agent other than yourself", then
  `bb thread spawn --provider <provider-id>`. The guide suggests this "for plan-then-handoff to a cheaper, faster model"
  ([orchestrate guide](https://getbb.app/guides/orchestrate-coding-agents)).
- Automations set `--provider` and `--model` per job, and `bb provider models <provider> --json` lists the models
  ([schedule guide](https://getbb.app/guides/run-an-agent-on-a-schedule)).
- Cost: bb uses the user's existing subscriptions or API keys ([site](https://getbb.app/)). An experimental Account
  Pooler rotates between accounts with `accountSelection` set to `stay`, `first`, `spread` or `expiring-first`
  ([configuration](https://github.com/get-bb/bb/blob/main/docs/configuration.md)).

## Autonomy and approval

- "Agents start other threads only when you ask." Workflows start "only when asked by name"
  ([orchestrate guide](https://getbb.app/guides/orchestrate-coding-agents)).
- Permission modes include `full`, `accept-edits` and `auto` (`--permission-mode auto` on automations)
  ([configuration](https://github.com/get-bb/bb/blob/main/docs/configuration.md),
  [schedule guide](https://getbb.app/guides/run-an-agent-on-a-schedule)).
- Each machine has a **permission ceiling**, `maxPermissionMode` (default `full`). "Every thread on that machine is
  resolved down to the ceiling". Only an owner session can set it, and "it is deliberately absent from the SDK and CLI"
  ([configuration](https://github.com/get-bb/bb/blob/main/docs/configuration.md#multi-machine)).
- The recipe prompts carry their own limits: "if a wait times out, wait again up to three times", "if a check fails,
  stop and report", "Don't push, open a PR, or merge unless asked". They ask about Task and Reviewer one at a time,
  summarize the plan in three bullets and wait for confirmation
  ([orchestrate guide](https://getbb.app/guides/orchestrate-coding-agents)).
- Workflows plugin (off by default) limits: `maxActiveRuns` 4 (1 to 32), `maxConcurrentAgents` 8 (1 to 64) per run,
  `maxAgentCalls` 100 (1 to 1000) per run, `totalRunTimeoutMs` 24 h, and `maxNotificationBytes` 16384
  ([configuration](https://github.com/get-bb/bb/blob/main/docs/configuration.md#workflows-plugin)).
- The Concurrency limit plugin caps running threads. It is unlimited overall by default, Auto per host (one thread per
  processor), and `0` pauses new work
  ([configuration](https://github.com/get-bb/bb/blob/main/docs/configuration.md#concurrency-limit)).
- Delegation depth limits: not documented.

## Work flow

- Parent and child: `bb thread spawn --json --parent-self --provider ... --title ... --prompt ...` returns a thread id.
  `bb thread wait <id>` and `bb thread output <id>` read the result, and `bb thread tell <id> "<question>"` messages it
  ([orchestrate guide](https://getbb.app/guides/orchestrate-coding-agents)).
- "The parent only hears back from threads nested under it." A free-standing thread can be dragged onto a parent to nest
  it. "The parent is notified when a review finishes"
  ([orchestrate guide](https://getbb.app/guides/orchestrate-coding-agents)).
- Messages "reach a busy agent mid-turn". One sent to an agent waiting on a question "is delivered after you answer"
  ([orchestrate guide](https://getbb.app/guides/orchestrate-coding-agents)).
- Isolation: choose **Worktree** for a thread's own branch. A reviewer can share the builder's worktree but must stay
  read-only, and "a reviewer in a separate worktree can't see uncommitted work"
  ([orchestrate guide](https://getbb.app/guides/orchestrate-coding-agents)). Warm worktree pools keep 0 to 4 ready per
  project ([configuration](https://github.com/get-bb/bb/blob/main/docs/configuration.md#worktree-warm-pools)).
- Manager versus workflow: "A manager is one long-lived thread for a job. A workflow is a single run split across many
  workers that then finishes", for example one Codex worker per folder, a Claude Code checker for each, and one PR at
  the end ([orchestrate guide](https://getbb.app/guides/orchestrate-coding-agents)).
- Stop: "A stopped thread keeps its history and worktree, but bb doesn't tell the other agent, so tell it yourself".
  Workflow runs have **Stop workflow** ([orchestrate guide](https://getbb.app/guides/orchestrate-coding-agents)).
- Restarts: interrupted turns resume as "Resume after bb restarted", up to attempt 4. "A child thread that resumes does
  not notify its parent that it was interrupted; the parent hears when the child finishes"
  ([configuration](https://github.com/get-bb/bb/blob/main/docs/configuration.md)).
- Ownership of results: the parent summarizes. The demo "Ship the release" lead splits work between Codex and Cursor and
  sums up ([orchestrate guide](https://getbb.app/guides/orchestrate-coding-agents)).

## Monitoring

- Automations message a manager on a schedule, "so runs accumulate in one thread"
  ([orchestrate guide](https://getbb.app/guides/orchestrate-coding-agents)). They are created with
  `bb automation create --name ... --disabled --cron '<expr>' --timezone <IANA>` or `--at <ISO time>`, plus
  `--target-thread <id>` for a single report thread or `--new-environment worktree` for code changes
  ([schedule guide](https://getbb.app/guides/run-an-agent-on-a-schedule)).
- Script gate: a `--script-file` runs on the bb server "without a model" and starts an agent with
  `"$BB_CLI" thread spawn` only when there is work. "Printing nothing counts as skipped", and skipped runs show
  "Skipped · empty output" ([schedule guide](https://getbb.app/guides/run-an-agent-on-a-schedule)).
- Safety valves: "three failures in a row pause it", and it also pauses when its target thread is archived, deleted or
  stuck. Missed runs happen once when the machine wakes; scheduling does not wake a sleeping machine
  ([schedule guide](https://getbb.app/guides/run-an-agent-on-a-schedule)).
- New automations are created paused and tested with **Run now** or `bb automation run <id>` before
  `bb automation resume <id>` ([schedule guide](https://getbb.app/guides/run-an-agent-on-a-schedule)).
- **Send later…** schedules a single message ([schedule guide](https://getbb.app/guides/run-an-agent-on-a-schedule)).

## Memory and knowledge

- Knowledge lives in files: user and project `AGENTS.md`, plus skills at user, project and plugin level
  ([configuration](https://github.com/get-bb/bb/blob/main/docs/configuration.md#agent-instructions)).
- Capture happens on request: the user asks a manager to save its corrections as a skill
  ([orchestrate guide](https://getbb.app/guides/orchestrate-coding-agents)).
- Automatic memory, per-bot memory and privacy rules: not documented.

## Teams and collaboration

- One computer runs the bb server and stores threads, the database and settings. Browsers are control surfaces, and
  execution machines run host daemons ([multiple devices](https://github.com/get-bb/bb/blob/main/docs/multiple-devices.md)).
- `bb connect` makes the server reachable at `https://<handle>.getbb.app`
  ([configuration](https://github.com/get-bb/bb/blob/main/docs/configuration.md#connect-and-bb-account)).
- The vision says bb should be shaped by "users, teams, and agents" and that "users and agents are both first-class
  operators" ([VISION.md](https://github.com/get-bb/bb/blob/main/docs/VISION.md)).
- Multiple humans with their own accounts, roles or a shared bot: not documented. An "owner session" exists for
  machine settings ([configuration](https://github.com/get-bb/bb/blob/main/docs/configuration.md#multi-machine)).

## UI surfaces

- Threads sit in the sidebar, with children nested under their parent. The reviewer's menu has **Open in split**
  ([orchestrate guide](https://getbb.app/guides/orchestrate-coding-agents)).
- A thread context card at the top right shows the parent and child threads, git changes and PR status. Phones show a
  context row instead ([configuration](https://github.com/get-bb/bb/blob/main/docs/configuration.md#thread-context-card)).
- The **Automations** page lists project, schedule, next run and an on/off switch. Each automation has **Runs**,
  **Run now** and **Edit prompt** ([schedule guide](https://getbb.app/guides/run-an-agent-on-a-schedule)).
- Push notifications: `defaultLevel` is `all` for top-level threads, but `childLevel` is `input-only`, so child threads
  only notify when they need input. `activeDeviceFirst` notifies the device used in the last two minutes first and the
  others 90 seconds later if the thread is still unread. Reading on one device clears the notification on all
  ([configuration](https://github.com/get-bb/bb/blob/main/docs/configuration.md#push-notifications)).
- Mobile: iPhone and Android apps are paired in **Settings → Mobile**
  ([configuration](https://github.com/get-bb/bb/blob/main/docs/configuration.md#connect-and-bb-account)).

## Safety

- Authorization: the user asks by name, and recipes confirm a plan before starting
  ([orchestrate guide](https://getbb.app/guides/orchestrate-coding-agents)).
- PR and merge gates are prompt rules ("Don't push, open a PR, or merge unless asked"), not enforced checks
  ([orchestrate guide](https://getbb.app/guides/orchestrate-coding-agents)).
- An owner-only per-machine permission ceiling that the SDK and CLI cannot change
  ([configuration](https://github.com/get-bb/bb/blob/main/docs/configuration.md#multi-machine)).
- Kill switches: per-thread stop, **Stop workflow**, and concurrency limit `0` to pause new work
  ([configuration](https://github.com/get-bb/bb/blob/main/docs/configuration.md#concurrency-limit)). A global stop-all:
  not documented.

## Pricing

Free and open source (MIT). Users bring their own subscriptions or API keys ([site](https://getbb.app/)).

## Notable ideas for Mainframe

- Manager threads: a bot is a long-lived thread named after a job. It learns by being corrected once and saving a skill,
  because "long threads get compacted" (What a bot is, Memory and knowledge).
- A script gate before the model: a scheduled script prints nothing to skip, or spawns an agent when there is work.
  Skipped runs are visible, and three failures auto-pause (Monitoring).
- Child notifications default to `input-only` while top-level threads notify on everything. This fits a coordinator
  whose workers should only interrupt the human when blocked (UI surfaces).
- An owner-only permission ceiling that agents cannot raise through the CLI or SDK (Autonomy and approval, Safety).
- Workflow budgets as named, bounded settings: active runs, concurrent agents, total agent calls and total timeout
  (Autonomy and approval).
- Avoid: stopping a child does not tell the parent ("tell it yourself"). Mainframe should report stops and failures to
  the delegating bot (Work flow).
