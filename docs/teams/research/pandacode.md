# PandaCode

PandaCode is a native desktop workspace (Tauri 2, Rust, SQLite, plain TypeScript) that runs about 20 coding CLIs (Claude Code, Codex, Kimi, OpenCode, Copilot CLI, Cursor CLI, Devin CLI and others) side by side, for macOS, Windows and Linux, with an iPhone/Android companion app. It is open source under the "PandaCode License" (MIT plus a fork-attribution clause), has no account, license key or telemetry, and had 1,661 GitHub stars when checked ([README](https://github.com/aicodeking/pandacode#readme)). It has two agent concepts. **Agent teams** are per-task: an architect (lead) dispatches workers across harnesses and models, and they share a notes board and a mailbox. **Bots** are named, persistent agents with a profile, memory, schedules, a heartbeat and chat channels (Telegram, Slack, Discord, WhatsApp, local web), and they can message each other.

Sources: [README](https://github.com/aicodeking/pandacode#readme), [architect-workers.md](https://github.com/aicodeking/pandacode/blob/main/docs/architect-workers.md), [bots.md](https://github.com/aicodeking/pandacode/blob/main/docs/bots.md), [model-routing.md](https://github.com/aicodeking/pandacode/blob/main/docs/model-routing.md), [schedules.md](https://github.com/aicodeking/pandacode/blob/main/docs/schedules.md), [machine-orchestration.md](https://github.com/aicodeking/pandacode/blob/main/docs/machine-orchestration.md), [skill-manager.md](https://github.com/aicodeking/pandacode/blob/main/docs/skill-manager.md), [skills-library.md](https://github.com/aicodeking/pandacode/blob/main/docs/skills-library.md), [recipes.md](https://github.com/aicodeking/pandacode/blob/main/docs/recipes.md), [settings.md](https://github.com/aicodeking/pandacode/blob/main/docs/settings.md), [remote-access.md](https://github.com/aicodeking/pandacode/blob/main/docs/remote-access.md), [agent-reference.md](https://github.com/aicodeking/pandacode/blob/main/docs/agent-reference.md), [agent-tools.md](https://github.com/aicodeking/pandacode/blob/main/docs/agent-tools.md), source at commit [`9b7b359`](https://github.com/aicodeking/pandacode/tree/9b7b35912496a016613c0a3bea41b194672b8ccc).

## What a bot is

**Bots** ([bots.md](https://github.com/aicodeking/pandacode/blob/main/docs/bots.md)):
- A bot is "a named, persistent agent that lives in PandaCode and keeps working when you are away". The doc says it borrows from xAI's Grok Bot, Meta's Muse and OpenAI's Dots, with one difference: it runs on the user's own computer.
- Profile fields: **Name** (e.g. Leo), **Role** (e.g. Chief of staff), **Goals** ("Make sure I don't miss a ship date"), **Instructions** (duties, workflows, escalation thresholds, report formats) and an optional **Soul** (Markdown for tone and values). **Import soul.md…** copies the file in once (UTF-8, at most 64 KB), so later edits to the file never change the bot. The brief states that the soul "never grants tools, permissions, credentials or authority".
- Avatar, color, harness/model (under **Brain**), reasoning effort and permission mode are set per bot.
- Fields from source: `heartbeat_minutes` (0 to 7 days), `backup_models` (ordered list), `fallback_mode` (`ask` or `auto`), `notify`, `while_working` (`queue` or `steer` for messages sent while it works), `show_plan` (reply with a plan first and wait for approval), `skills` and `mcp` (by reference) ([bots.rs](https://github.com/aicodeking/pandacode/blob/9b7b35912496a016613c0a3bea41b194672b8ccc/src-tauri/src/bots.rs)) (from source).
- Skills are referenced by library id (`bots.skills`) and MCP servers by name (`bots.mcp`). Nothing is copied and no credentials are stored on the bot. A server only works if the bot's harness already has it in its own config. Otherwise the panel shows **Unsupported for this bot's harness**.
- Creation: the user creates a bot with **New bot** from the Bots sidebar. Picking a suggestion fills in the form. There are eight suggestions: Researcher, Inbox Triage, Chief of Staff, Code Reviewer, Release Notes, Standup, Monitor and Writer, each with a name, role, purpose and default heartbeat ([bots.ts](https://github.com/aicodeking/pandacode/blob/9b7b35912496a016613c0a3bea41b194672b8ccc/src/bots.ts)) (from source). Bot-proposed bots are not documented.

**Team roles** ([architect-workers.md](https://github.com/aicodeking/pandacode/blob/main/docs/architect-workers.md)):
- A team is an **architect** plus **worker profiles**. Worker profiles are "reusable model choices, not permanently running processes". The architect creates named assignments from them as it needs them.
- **Lead guidance** adds the user's own instructions to the built-in architect rules, for example "only coordinate and never edit files". It can be set app-wide (Settings → Agents) or per team, and it never replaces the built-in rules.
- **Named team profiles**: **Save as…** keeps a named team, and **Choose team profile** loads one. Named teams set `config.rosterOnly`, so workers can only use the roster's models ([agent-reference.md](https://github.com/aicodeking/pandacode/blob/main/docs/agent-reference.md)).

## Scope

- Each bot has its own **workspace project** (`bots.project_id`), which stays out of the project tree and project pickers. Its conversations are ordinary tasks in that workspace ([bots.md](https://github.com/aicodeking/pandacode/blob/main/docs/bots.md), [bots.rs](https://github.com/aicodeking/pandacode/blob/9b7b35912496a016613c0a3bea41b194672b8ccc/src-tauri/src/bots.rs)).
- **Project tasks with a bot**: a New task in an ordinary project has a **Bot** chip (No bot by default). Choosing a bot links the task (`bot_tasks`), applies the bot's harness and model, and sends the bot's brief with the first message. The task keeps its own project and checkout. Bot skills ride in that task's brief and are never written into the checkout, so tasks sharing a checkout stay isolated. Bot tools, channels and the Guard apply only to the bot's own conversations ([bots.md](https://github.com/aicodeking/pandacode/blob/main/docs/bots.md)).
- A team works in its parent task's project and checkout, or in the task's worktree if it has one. Workers do not create projects or show up in the sidebar or board ([architect-workers.md](https://github.com/aicodeking/pandacode/blob/main/docs/architect-workers.md)).
- **File scopes**: every assignment must declare its `files` scope, and an omitted scope is rejected. Overlapping writing scopes run one after another. An explicitly empty writer scope reserves the whole checkout. `readOnly: true` workers can run alongside anyone ([architect-workers.md](https://github.com/aicodeking/pandacode/blob/main/docs/architect-workers.md)).
- Skill switches can be set for **All projects** or for one project. A switch that is off for All projects cannot be turned back on by a project ([skill-manager.md](https://github.com/aicodeking/pandacode/blob/main/docs/skill-manager.md)).
- Single user. Bots are personal to one machine.

## Engine

- Each bot has its own harness, model and reasoning effort. Backup models are tried in order when the main one is unavailable, either after asking or automatically (`fallback_mode`). Each model switch appears in the transcript ([bots.md](https://github.com/aicodeking/pandacode/blob/main/docs/bots.md)).
- Team architect and workers can each use any of 21 harnesses. The roster holds up to 24 models ([architect-workers.md](https://github.com/aicodeking/pandacode/blob/main/docs/architect-workers.md)).
- **Model routing (Panda Router)** for automatic teams ([model-routing.md](https://github.com/aicodeking/pandacode/blob/main/docs/model-routing.md)):
  - The lead sets `profileId: "auto"` on an assignment.
  - A local ONNX profiler (Ettin-32M, int8) reads the task and returns a category, a difficulty from 1 to 10 and the skills it needs. A matcher then scores model cards for skills, price, context and latency, and returns a pick plus an **escalation ladder**. Routing takes 10 to 25 ms and sends nothing off the machine.
  - **Team** menu modes: *Cheap team* (lowest expected cost whose P(success) lower bound clears a minimum, default 50%, adjustable from 30 to 90%), *Balanced team* (default, best utility), *Best team* (most likely to succeed). The mode is global, not per task.
  - A new worker starts on the ladder's first, cheapest safe rung. When the lead's check fails, it dispatches a replacement with `replaces: <worker ID>`. The router never steps down to a model weaker than one that already failed. An assignment gets at most 2 retries (3 attempts), then the lead reports the failure.
  - **Tier list**: the user ranks models S, A, B, C or D, and the tier carries 70% of the weight in routing.
  - Intel Mac and x86_64 builds use a keyword heuristic instead of the profiler.
- **Effort from difficulty**: a routed assignment with no effort gets `low` (difficulty ≤3), `medium` (4–6) or `high` (≥7), shifted one step down by Cheap and one step up by Best, and never above `high` automatically. Effort is set at dispatch only, because changing it mid-conversation invalidates the prompt cache ([architect-workers.md](https://github.com/aicodeking/pandacode/blob/main/docs/architect-workers.md)).
- **Model health**: harness errors pause a model per harness, and a failed team worker moves to the same model on another harness ([agent-reference.md](https://github.com/aicodeking/pandacode/blob/main/docs/agent-reference.md)).
- **Account pools**: when one Claude Code or Codex account hits its limit, the task moves to the next account and continues the same conversation ([README](https://github.com/aicodeking/pandacode#readme)).

## Autonomy and approval

- **Bots** default to approvals for edits and commands. Full access is an explicit choice per bot ([bots.md](https://github.com/aicodeking/pandacode/blob/main/docs/bots.md#safety-model)).
- **Guard**: each approval request is checked against the bot's rules in a fixed order (deny wins, then the always-ask list, then allow), and anything else is asked. A fixed list of risky actions always asks, even under a broad allow rule: sudo, force push, `rm -rf`, piping downloads to a shell, passwords and money transfers. An allow rule never answers a request that offers only a lasting grant.
- Approvals can be answered in the app or in the channel with `yes #42`, `no #42` or `always #42`.
- **Team workers always run with full access** (`WORKER_PERMISSION_MODE = "full"`), even under a lead in Plan or Ask mode, "a worker that waited for approvals would stall the whole team". The backend answers workers' requests itself ([architect-workers.md](https://github.com/aicodeking/pandacode/blob/main/docs/architect-workers.md#worker-access-and-effort)):
  - One-time approvals are granted. Lasting-only grants are declined.
  - **Always-ask tools** (cloud CLIs, scheduled messages) are declined with "ask your lead".
  - Questions get "decide yourself" where text is accepted, or the option marked recommended/default. With none marked, the question is cancelled. Secret questions are cancelled.
  - Every automatic decision is kept as a note in the worker's transcript.
  - Worker sessions cannot be continued by hand, forked into full access or opened in a console.
- A lead in Plan mode can dispatch only read-only workers.
- **Limits**: the one setting is **workers at once** (Unlimited by default). Sub-workers are one level deep. A replacement chain allows 3 tries. Other brakes are a silence watchdog, at most one urgent wake per minute per team, and a **no-progress pause** after 8 lead turns in a row with no worker completing and no new assignment. "None of them bound a provider's bill." `maxRounds` and `maxAssignments` still parse in saved setups but are ignored.
- **Bot-to-bot** chains (`bot_message_bot`) are capped at three hops, and self-messages are rejected ([bots.md](https://github.com/aicodeking/pandacode/blob/main/docs/bots.md)).
- **Agent schedules**: up to 10 active per creating thread by default (0 to 100). With no `maxRuns`, an `after` schedule runs once and other kinds stop after 20 runs ([schedules.md](https://github.com/aicodeking/pandacode/blob/main/docs/schedules.md)).

## Work flow

- **Bot conversations** are ordinary PandaCode tasks. `bot_threads` maps `(bot, channel, external thread)` to a task, so each chat thread is one conversation. Replies are captured when the run finishes and sent back to the channel, split to fit channel limits. `/new` starts a fresh conversation ([bots.md](https://github.com/aicodeking/pandacode/blob/main/docs/bots.md)).
- **The bot brief** carries identity, role, instructions, goals, soul, memories and channel etiquette. It is sent at the start of a conversation and again whenever the profile or memories change (tracked by `memory_version` and `brief_version`), and after a harness switch.
- **Team dispatch** ([architect-workers.md](https://github.com/aicodeking/pandacode/blob/main/docs/architect-workers.md#execution)):
  - The architect can delegate several assignments in one call.
  - Before dispatch it gives each writer a **hypothesis block**: the observed symptom, its guess at the cause, the wanted behavior and what must not change.
  - Each assignment names an exact verification command. Workers must start their final report with the exact commands they ran, full output and exit status.
  - For multi-worker or multi-session objectives, the architect saves a spec (goal, scope, non-goals, acceptance criteria) as the team note `spec`, the source of truth for assignments and reviews.
- Dependencies (`dependsOn`) gate when assignments launch. **Assignment keys** stop a retried tool call from creating the same worker twice.
- **Sub-workers**: a worker can start its own sub-workers, one level deep, with a write scope inside its own. A parent whose children still run is **parked**: its process exits, and it resumes with one compact turn of results when they settle.
- **Waking, not polling**: an architect may end its turn while workers run. Completion events wake it for a compact review. A worker that fails while others run triggers a **Handling a failed worker** turn at once. A review that neither dispatches nor finishes gets one **Continuing the plan** turn; a second stall pauses the team.
- **Council** (per task): the lead convenes at least 2 independent read-only reviewers, each with a `councilLens`. Each scores the work out of 10 against a fixed rubric: correctness, verification and evidence, requirements coverage, and regressions and risks. Each also adds a `Merge danger: <one-way|two-way> door, blast radius <small|medium|large>` line. `finish_team` refuses until the **lowest** score reaches the target. Reviewers in later rounds are fresh and never see earlier scores. A round has at most 8 seats, and `maxRounds` defaults to 10. **Accept and finish** on the Council card lets the user override.
- **Design mode** gates a design pipeline: `philosophy → exploring → refining → implementing`, with 2–6 variation agents per round and 1–5 rounds.
- Explicit completion moves the parent task to **Review**. Pause and Stop cancel team processes; Resume retries unfinished work. After an app restart, the team is recovered as interrupted instead of starting more inference.
- **Machine orchestration** (off by default): an agent can launch, message, wait on and stop threads on the user's other linked computers. Each child appears locally as a mirror task. Access per computer is `read`, `ask` or `full`, and a child never gets more than its parent's mode. When the last child settles, the parent is woken with one message listing every unreported child, with final replies up to 2 KB each ([machine-orchestration.md](https://github.com/aicodeking/pandacode/blob/main/docs/machine-orchestration.md)).
- **Workflow recipes**: JSON files (`.pandacode/recipes/<name>.json` or global) with up to 50 steps of kind `prompt`, `slash`, `check` or `approval`. A dry run marks each step for the chosen harness as `supported`, `fallback`, `manual` or `blocked` ([recipes.md](https://github.com/aicodeking/pandacode/blob/main/docs/recipes.md)).

## Monitoring

- **Bot schedules** (`bot_schedules`): `once`, `interval`, `daily` or `weekdays`, each with a prompt, created by the user or the bot. A schedule due while the app was closed runs once at the next start; missed repeats are skipped ([bots.md](https://github.com/aicodeking/pandacode/blob/main/docs/bots.md), [bots.rs](https://github.com/aicodeking/pandacode/blob/9b7b35912496a016613c0a3bea41b194672b8ccc/src-tauri/src/bots.rs)).
- **Bot heartbeat**: optional, every `heartbeat_minutes` (0 to 7 days). It sends a fixed "Check-in" prompt: review standing goals and memory, use read-only steps only, and "If something needs the user's attention or a decision, say so briefly and propose the next step" ([schedule.rs](https://github.com/aicodeking/pandacode/blob/9b7b35912496a016613c0a3bea41b194672b8ccc/src-tauri/src/bots/schedule.rs)) (from source). The read-only limit is an instruction in the prompt, not enforced. The scheduler sleeps with zero wakeups when nothing is due ([schedule.rs](https://github.com/aicodeking/pandacode/blob/9b7b35912496a016613c0a3bea41b194672b8ccc/src-tauri/src/bots/schedule.rs)) (from source). A gate that skips the model when nothing has changed is not documented.
- **Task schedules** for any thread ([schedules.md](https://github.com/aicodeking/pandacode/blob/main/docs/schedules.md)):
  - Kinds: `once`, `interval` (5 to 10,080 minutes), `daily`, `weekly`, and `after` (fires when another thread in the same project finishes, optionally `onlyOnSuccess`).
  - **Workflows** chain `after` steps by `workflowId`. A loop check refuses cycles with "This would loop: …".
  - Agents get `pandacode_schedule_wakeup` (wake this thread later), `pandacode_schedule_message` (message another task in the project, approval-gated by default) and `pandacode_cancel_schedule`. Agents can cancel only agent-created schedules.
  - A fired schedule arrives as an ordinary message with a fixed trace header naming who set it and what triggered it. If the agent is running, the message is queued.
  - After 3 failures in a row, a schedule turns itself off. Global **Paused** holds everything.
- **Silence watchdog**: a team turn with no harness output for 20 minutes is stopped. A 30-second tick settles workers whose runs are gone ([architect-workers.md](https://github.com/aicodeking/pandacode/blob/main/docs/architect-workers.md)).
- **Turn checks**: after a clean turn, PandaCode can run the project's test or check command (two-minute limit). A failure queues one editable fix message ([settings.md](https://github.com/aicodeking/pandacode/blob/main/docs/settings.md)).

## Memory and knowledge

- **Bot memory** (`bot_memories`): each entry has `content` and `source` (`user` or `bot`). The bot writes memories with `bot_remember` and removes them with `bot_forget`; the user can show, edit and delete them in the app ([bots.md](https://github.com/aicodeking/pandacode/blob/main/docs/bots.md)).
- Up to 500 memories per bot. The brief includes the newest 200 ([bots.rs](https://github.com/aicodeking/pandacode/blob/9b7b35912496a016613c0a3bea41b194672b8ccc/src-tauri/src/bots.rs), [brief.rs](https://github.com/aicodeking/pandacode/blob/9b7b35912496a016613c0a3bea41b194672b8ccc/src-tauri/src/bots/brief.rs)) (from source).
- Memory changes are logged in `bot_activity`. **Reset bot** deletes conversations, memories and schedules together.
- **Team notes** (`pandacode_team_notes`: `set`, `get`, `list`): a shared blackboard for durable facts such as API shapes and decisions. Briefs include the newest notes up to a budget; later turns get only notes changed since. An objective over 8 KiB is saved whole as the reserved `objective` note ([architect-workers.md](https://github.com/aicodeking/pandacode/blob/main/docs/architect-workers.md#communication-and-checkpoints)).
- **Checkpoints** (`pandacode_checkpoint_worker`): progress summary, next steps and optional blocker. They survive restarts and are included in resumed prompts and architect reviews.
- **Learning loop**: after a team settles, the architect turns recurring review findings or user corrections into durable improvements, "preferring deterministic checks (lint or test rules, saved rules) over prose reminders, one line each".
- **Skills and rules**: one inventory across agents in Settings → Tools → **Skills**. Rules are imported once and turned on per harness and scope as marked blocks in `CLAUDE.md` or `AGENTS.md`. The **Bot library** holds skills only bots can use ([skills-library.md](https://github.com/aicodeking/pandacode/blob/main/docs/skills-library.md)).

## Teams and collaboration

- One human per install. PandaCode Connect links the user's own computers signed in to the same GitHub account ([remote-access.md](https://github.com/aicodeking/pandacode/blob/main/docs/remote-access.md)).
- Other people can reach a bot through a channel once paired: an unknown sender gets a four-digit pairing code that the owner approves in **Bots → Connections**. Web chat needs a per-bot token. Per-sender roles are not documented ([bots.md](https://github.com/aicodeking/pandacode/blob/main/docs/bots.md#connections)).
- **Shared bot channels** (e.g. `#launch`) are local group conversations between bots ([bots.md](https://github.com/aicodeking/pandacode/blob/main/docs/bots.md#shared-bot-channels)):
  - A channel has an ordered member list, and the first member is the lead.
  - A post with no `@mention` goes to the lead. Mentions route to at most two bots in parallel.
  - Each assignment carries the channel's latest eight other posts, each cut to 600 characters.
  - Users can Stop all active members, Continue a stopped post or Reassign it.
- **Bot-to-bot**: `bot_message_bot(to, text)` delivers work to another bot's desktop conversation, queued behind existing work. The target's result comes back to the sender as `Update from <bot>`.
- **Within a team**: direct messages (`pandacode_send_team_message` to the architect, one worker or `all`), a per-agent mailbox, and a directory of teammates. `urgent: true` steers a running worker, at most once a minute per sender and recipient. The architect is never steered. Every team tool result carries an unread digest, "so agents never poll" ([architect-workers.md](https://github.com/aicodeking/pandacode/blob/main/docs/architect-workers.md#communication-and-checkpoints)).

## UI surfaces

- **Bots view** in the sidebar: groups bots under Needs you, Pinned, Bots and Hidden, with badges for approvals, questions, work, usage limits, unread replies and completed runs. The plus menu offers New bot and New channel ([bots.md](https://github.com/aicodeking/pandacode/blob/main/docs/bots.md)).
- **Bot settings** tabs: Profile, Connections, Schedules, Memory, Skills and Activity (Conversations and Rules are sections of Activity), plus pause, reset and delete.
- A bot conversation header shows the bot's state, pause and Settings. Bot tool calls appear as folded markers with Queued, In progress, Completed or Failed status.
- **Team**: the composer's **Team** button. The dock's **Agents** item has a badge counting running workers, subagents and machine threads. A compact **Workers** list shows a tally ("3 working · 2 done") and a progress bar. **Workers → Team messages** lets the user inspect coordination. Each spawned worker is one line in the turn that started it ([README](https://github.com/aicodeking/pandacode#readme), [agent-reference.md](https://github.com/aicodeking/pandacode/blob/main/docs/agent-reference.md)).
- **Settings → Agents → Agent teams** holds named teams and the **Classic team setup** switch. **Model routing** has a **Route** tester ([settings.md](https://github.com/aicodeking/pandacode/blob/main/docs/settings.md)).
- **Mobile**: watch, steer and approve tasks. A paired phone can also manage bots (`bot.edit`, `bot.reset`, rules, schedules, activity) and post to shared channels. Every write needs the `full` grant and "Full access for remote tasks". The brief (instructions, goals, soul) is never sent to the phone ([bots.md](https://github.com/aicodeking/pandacode/blob/main/docs/bots.md)).
- A menu bar item lists running, waiting and finished tasks, and a quick launcher opens from a global shortcut ([README](https://github.com/aicodeking/pandacode#readme)).

## Safety

- **Pairing**: channels accept only paired senders. Channel tokens live in the OS secret store and never reach the webview or the agent ([bots.md](https://github.com/aicodeking/pandacode/blob/main/docs/bots.md#safety-model)).
- **A bot that leads a team takes no turn unless the bot itself is Full access**, because any paired sender, schedule or other bot would otherwise drive full-access workers. The same rule blocks remote devices from driving a team unless "Full access for remote tasks" is on ([architect-workers.md](https://github.com/aicodeking/pandacode/blob/main/docs/architect-workers.md), [remote-access.md](https://github.com/aicodeking/pandacode/blob/main/docs/remote-access.md)).
- **Kill switch**: `/stop` in any paired channel, or Pause in the app, stops a bot's running work and its schedules. Shared channels have a Stop that halts every member. Team Pause and Stop cancel all team processes.
- **Audit**: `bot_activity` records inbound messages, replies, approvals and rule decisions, memory changes, schedule runs and pairing changes.
- Worker output is treated "as data rather than instructions", and the guard for that is part of the built-in rules lead guidance can't remove.
- Cross-thread control: `pandacode_queue_message` and `pandacode_steer_task` into a thread that leads a team are refused from a non-Full bot. Machine links need the user to answer a **Link a machine** card, and agents never link on their own ([machine-orchestration.md](https://github.com/aicodeking/pandacode/blob/main/docs/machine-orchestration.md)).
- Merge gates: Council's lowest-score gate. Design writes (`pandacode_design_*`) always need a human, even under Full access.
- Not built yet: a model-based reviewer for outbound actions (the Guard is rule-based only).

## Pricing

Free and open source. No account, no license key, and PandaCode supplies no inference; users bring their own CLI subscriptions ([README](https://github.com/aicodeking/pandacode#readme), [architect-workers.md](https://github.com/aicodeking/pandacode/blob/main/docs/architect-workers.md)).

## Notable ideas for Mainframe

- **Escalation ladder with a never-step-down rule** (Engine): start a delegated task on the cheapest safe model, verify it, and on failure retry only on a stronger model, with a hard cap of 2 retries. That is concrete cost control for specialist bots.
- **A bot that leads a team must itself be Full access** (Safety): the coordinator's permission bounds what anyone who can message it can trigger. This matters for a project coordinator bot that takes external or scheduled input.
- **The bot brief resent on a version change** (Work flow): profile and memory carry a `memory_version`, and the brief is resent only when that version changes or the harness switches. This is cheap persistent identity across ordinary chat sessions.
- **Wake on events with one compact review, and stall detection** (Work flow, Monitoring): the lead ends its turn while workers run and is woken once when they settle. A stall gets one Continue turn and then a pause. Avoid an idle model polling loop.
- **Council: lowest score gates the finish, with fresh reviewers each round** (Work flow): a merge-proof mechanism that cannot be gamed by averaging, with an explicit user Accept override.
- **Copy carefully: auto-answering worker approvals** (Autonomy). It keeps teams moving but grants full access to every worker. Mainframe would need the audit note per decision and the always-ask list as a minimum.
