# Parallel Code

Parallel Code is a free, MIT-licensed Electron desktop app for macOS and Linux, mostly maintained by one developer
(the author of Super Productivity). It runs CLI coding agents (Claude Code, Codex CLI, OpenCode, Copilot CLI,
Antigravity CLI or any terminal agent) side by side, each task in its own git worktree, on one Board
([README](https://github.com/johannesjo/parallel-code/blob/main/README.md)). It has no server or account. Its bot
concept is **Project chat**: one per-project coordinator agent that turns goals into Kanban cards, starts tasks,
gets batched reports on them and follows up, with a reviewed project memory beside it. Any worktree agent can also
orchestrate sub-tasks over MCP.

Sources: [README](https://github.com/johannesjo/parallel-code/blob/main/README.md),
[features.md](https://github.com/johannesjo/parallel-code/blob/main/docs/features.md),
[kanban.md](https://github.com/johannesjo/parallel-code/blob/main/docs/kanban.md),
[projects-plan.md](https://github.com/johannesjo/parallel-code/blob/main/docs/projects-plan.md),
[agent-coordination-plan.md](https://github.com/johannesjo/parallel-code/blob/main/docs/agent-coordination-plan.md),
[agent-consult-plan.md](https://github.com/johannesjo/parallel-code/blob/main/docs/agent-consult-plan.md),
[agent-handoff-plan.md](https://github.com/johannesjo/parallel-code/blob/main/docs/agent-handoff-plan.md),
[custom-agents.md](https://github.com/johannesjo/parallel-code/blob/main/docs/custom-agents.md),
[phone.md](https://github.com/johannesjo/parallel-code/blob/main/docs/phone.md), site
[parallelcode.app](https://parallelcode.app/). Status of plan docs: projects-plan.md says phase 1 and phase 2 are
"Built"; agent-coordination-plan.md says steps A–C are implemented and D–E (captured reviews, request changes) remain
planned; the consult plan's phase 1 and the handoff plan are built.

## What a bot is

- There is exactly one bot type with an identity: **Project chat**, "the project's own agent, a separate hidden
  session ... in the project checkout" ([kanban.md](https://github.com/johannesjo/parallel-code/blob/main/docs/kanban.md#project-chat)).
  It has no name, avatar or role fields; it is named after its project.
- It is created implicitly: opening Plan or the project page starts its CLI "but sends nothing"
  ([kanban.md](https://github.com/johannesjo/parallel-code/blob/main/docs/kanban.md#project-chat)).
- Its instructions are an app-supplied brief (`sessionInstructions`): it "answers, routes and tracks, and leaves code
  and diffs to tasks" ([projects-plan.md, §4 As built](https://github.com/johannesjo/parallel-code/blob/main/docs/projects-plan.md#as-built-3)).
  User-editable per-project instructions were deliberately not built: "`AGENTS.md` and `CLAUDE.md` are where
  instructions live" ([projects-plan.md, Choices made](https://github.com/johannesjo/parallel-code/blob/main/docs/projects-plan.md#choices-made)).
- "No state of its own": everything it needs (followed tasks, memory, `KANBAN.md`) lives in app state and is read
  through tools, so a fresh session carries on where the last stopped
  ([projects-plan.md, Policies](https://github.com/johannesjo/parallel-code/blob/main/docs/projects-plan.md#policies)).
- "Custom agents" are only CLI launch definitions (**Name**, **Command**, **Launch args**, **Resume args**, **Skip
  permissions args**), not personas ([custom-agents.md](https://github.com/johannesjo/parallel-code/blob/main/docs/custom-agents.md)).
- No templates and no bot-proposed bots: not documented.

## Scope

- One Project chat per code project; it works in the project's main checkout with `gitIsolation: 'none'`
  ([projects-plan.md, §4](https://github.com/johannesjo/parallel-code/blob/main/docs/projects-plan.md#4-project-coordinator)).
- It follows only tasks it created or that the user handed to it (`coordinatorFollows`); it may message only those,
  and "following is one way": no task can message Project chat
  ([projects-plan.md, §4 As built](https://github.com/johannesjo/parallel-code/blob/main/docs/projects-plan.md#as-built-3)).
- Memory never crosses projects; an id from another project "reads as not found"
  ([projects-plan.md, Step 2](https://github.com/johannesjo/parallel-code/blob/main/docs/projects-plan.md#step-2-memory-index-remember-that-restoring-entries)).
- Folder-level scope (globs): not documented. Single user only; sharing projects or memory "with other people" is a
  non-goal ([projects-plan.md, Non-goals](https://github.com/johannesjo/parallel-code/blob/main/docs/projects-plan.md#non-goals)).

## Engine

- "A fast front desk and a strategist": Project chat starts on a fast model (Claude Code on Sonnet at low effort,
  Codex on its default model at low reasoning). For hard calls (splitting a large goal, overlapping tasks, a task
  failing twice, architecture or merge order, or "think hard") it uses `consult`, answered read-only in the checkout
  by a strategist that defaults to the same provider at high effort (Claude Code on Opus). Both are chosen per
  project in the Project chat header (`projectChatModels`) and apply from the next session
  ([projects-plan.md, §4 As built](https://github.com/johannesjo/parallel-code/blob/main/docs/projects-plan.md#as-built-3)).
- Tasks pick their agent in the New Task dialog; "a separate agent or model per created task" is listed as deferred
  ([projects-plan.md, §4 Deferred](https://github.com/johannesjo/parallel-code/blob/main/docs/projects-plan.md#deferred-1)).
- **Agent consults** (Settings → Agents → **Let agents consult other agents**): Claude Code can ask Codex and the
  reverse, read-only, in the same worktree. At most two consults per task, four app-wide, each up to 15 minutes
  ([features.md](https://github.com/johannesjo/parallel-code/blob/main/docs/features.md)).
- A separate reviewer model rates work in the Finish dialog ("Confidence ratings"), "so the task's agent never rates
  its own work" ([features.md](https://github.com/johannesjo/parallel-code/blob/main/docs/features.md)).

## Autonomy and approval

- **Confirm tasks before they start**, per project, ticked by default: a task Project chat creates waits as a card
  with **Start task**, **Edit first**, **Dismiss** (and **Start all**). At most eight cards wait; a repeated request
  returns the same card ([kanban.md](https://github.com/johannesjo/parallel-code/blob/main/docs/kanban.md#confirming-tasks-before-they-start)).
  The rationale: Project chat "can start paid tasks on a phone message, a scheduled prompt or a task report while
  nobody watches" ([projects-plan.md, Policies](https://github.com/johannesjo/parallel-code/blob/main/docs/projects-plan.md#policies)).
- Project chat is forbidden `merge_task`, `close_task` and `land_self`: "The coordinator never merges, closes or
  lands work" ([projects-plan.md](https://github.com/johannesjo/parallel-code/blob/main/docs/projects-plan.md#product-decisions)).
- Limits (from source, [coordinator-limits.ts](https://github.com/johannesjo/parallel-code/blob/main/electron/shared/coordinator-limits.ts)):
  concurrent sub-tasks per coordinator default 4, range 1–20; open independent tasks per creator default 12, range
  1–100, "so a looping agent cannot start worktrees without end". Handed-over tasks do not count against the cap
  ([kanban.md](https://github.com/johannesjo/parallel-code/blob/main/docs/kanban.md#handing-a-task-to-project-chat)).
- Depth: a sub-task cannot create tasks (`canCreate: orchestrationEnabled && !task.parentTaskId`), so delegation is
  one level deep (from source, [delegation.ts](https://github.com/johannesjo/parallel-code/blob/main/electron/mcp/delegation.ts)).
- "The concurrent child limit is not a spending cap"; no budget control is documented
  ([features.md](https://github.com/johannesjo/parallel-code/blob/main/docs/features.md)).

## Work flow

- Plan: `KANBAN.md` in the project root (Obsidian Kanban compatible); cards carry a checklist (acceptance criteria),
  `depends:` and `issue:`. Project chat edits the file directly and can start a task from a card by exact title; a
  title not on the plan "is refused before anything starts". Cards move forward on their own, never backwards
  ([kanban.md](https://github.com/johannesjo/parallel-code/blob/main/docs/kanban.md)).
- Tasks are independent worktree tasks; general **Agent orchestration** (Settings → Agents → **Allow agents to
  orchestrate tasks**) lets any worktree agent create sub-tasks over MCP, prompt them, wait, and review results
  ([features.md](https://github.com/johannesjo/parallel-code/blob/main/docs/features.md)). Sub-tasks branch from the
  parent and land into it with `land_self`
  ([projects-plan.md, §4](https://github.com/johannesjo/parallel-code/blob/main/docs/projects-plan.md#why-not-the-child-relation)).
- Follow-ups go through peer tools (`get_agent_output`, `send_agent_prompt`, `wait_for_agent_prompt`) and a peer
  queue that waits for prompt readiness and never overwrites drafts or recent typing; `list_created_tasks` returns
  `lane`, `state`, `prUrl`, `finishRequestPending`, `messagesPaused`
  ([projects-plan.md, §4](https://github.com/johannesjo/parallel-code/blob/main/docs/projects-plan.md#what-changes)).
- **Hand to Project chat** gives it a task you started; **Take back** ends it; **Stop Project chat messages** holds
  its messages without taking the task back
  ([kanban.md](https://github.com/johannesjo/parallel-code/blob/main/docs/kanban.md#handing-a-task-to-project-chat)).
- Results: children call `signal_done` with an optional bounded `result` (summary, checks, artifacts, unresolved
  issues; 16 KiB total, 4 KiB summary, 20 checks, 20 artifacts, 10 issues)
  ([agent-coordination-plan.md](https://github.com/johannesjo/parallel-code/blob/main/docs/agent-coordination-plan.md#completion-report)).
- **Task reports**: a report is recorded when a followed task finishes a turn, waits for an answer, reports done,
  errors, exits or asks to be finished. Reports gather for 30 seconds into one batch (name, lane, event, PR, first
  sentence of its completion report, count of loose ends). By default the batch is staged as **Task reports (N)**
  with **Send**, **Edit**, **Dismiss**. With **Send task reports automatically**, routine reports wait until one that
  needs a decision goes, or 10 minutes
  ([kanban.md](https://github.com/johannesjo/parallel-code/blob/main/docs/kanban.md#task-reports-and-what-waits)).
- Delivery: nothing is typed into Project chat while it works, asks, or holds a draft; items wait in a persisted
  outbox and go "oldest first, one per turn" (same section).
- **Fresh Project chat…** asks the old session for a handover note (open commitments, user instructions, next
  steps; capped at 1,500 characters, 90-second timeout), then starts a new session from an app-built brief
  ([kanban.md](https://github.com/johannesjo/parallel-code/blob/main/docs/kanban.md#fresh-project-chat)).
- Merge-order help: `merge_impact { taskId }` lists which other open tasks would newly conflict; "only you merge"
  ([kanban.md](https://github.com/johannesjo/parallel-code/blob/main/docs/kanban.md#project-chat)).

## Monitoring

- **Keep Project chat running** keeps it mounted off screen so reports and scheduled prompts reach it; restarts after
  5 s, 30 s, 2 min, 10 min, reset after 10 minutes of uptime
  ([kanban.md](https://github.com/johannesjo/parallel-code/blob/main/docs/kanban.md#keeping-project-chat-running)).
- **Schedules** use presets, not cron (daily, weekdays, weekly, every N hours, once). A run starts a task or, with
  **Goes to Project chat**, sends a prompt to Project chat. A run is skipped while the previous one is open; at most
  5 scheduled tasks open per project; a run more than 10 minutes late is recorded as missed with **Run now**.
  **Close if nothing changed** closes a run with no commits and a clean tree, without waking a model. Schedules need
  explicit confirmation of agent, permissions and prompt (a fingerprint) and restore off if it no longer matches
  ([projects-plan.md, §5](https://github.com/johannesjo/parallel-code/blob/main/docs/projects-plan.md#5-scheduled-runs)).
- **Babysit** sends failing CI checks or conflicts on a task's PR to its agent, until it gets stuck (agent exited or
  idle six minutes without a fix) ([features.md](https://github.com/johannesjo/parallel-code/blob/main/docs/features.md)).

## Memory and knowledge

- Project memory lives in app data, not the repo, so "opening a hostile clone" cannot change what agents read
  ([projects-plan.md](https://github.com/johannesjo/parallel-code/blob/main/docs/projects-plan.md#product-decisions)).
- Entry fields: `text` (≤500 chars), `summary` (≤100), `kind` (`decision`, `constraint`, `fact`), `status`
  (`proposed`, `active`, `superseded`, `archived`), `source`, up to 5 `citations`, `acceptedAtCommit`, `supersedes`
  ([projects-plan.md, §3](https://github.com/johannesjo/parallel-code/blob/main/docs/projects-plan.md#entries)).
- Agents only propose (`memory_propose`); "Nothing an agent proposes for memory reaches other tasks until the user
  accepts it". Caps: 5 pending proposals per task, 30 per project. The user's own "remember that …" in the app's
  prompt box saves at once, with **Undo**; an agent claiming the user asked "proves nothing"
  ([projects-plan.md, Memory index](https://github.com/johannesjo/parallel-code/blob/main/docs/projects-plan.md#memory-index)).
- Active entries are injected into every new task's first prompt (at send time, not stored in the prompt). Up to
  8 KB in full; past that, constraints in full plus a one-line index read with `memory_read { ids }`; 64 KB stored.
- Staleness: if a cited file changed since `acceptedAtCommit`, the entry shows **Cited code changed** with **Still
  true**, **Replace**, **Archive**. Superseded entries are kept as history, as with ADRs.
- **Library**: a snapshot of each finished task (prompts, plan, report, loose ends, output tail) that agents can
  search with `library_search` and `library_read`, read-only
  ([projects-plan.md, §1 As built](https://github.com/johannesjo/parallel-code/blob/main/docs/projects-plan.md#as-built)).
- A **Tidy project memory** weekly schedule template proposes merges via `supersedes` (§5 Templates).

## Teams and collaboration

Single user. Sharing projects, memory or library with others is an explicit non-goal
([projects-plan.md](https://github.com/johannesjo/parallel-code/blob/main/docs/projects-plan.md#non-goals)).

## UI surfaces

- Project chat sits beside the Plan board, on the left of the project page, and in a panel over the running-tasks
  Board (⌘/Ctrl+Shift+Y). A **Proposed** lane shows proposals; a Project chat card joins **Needs you** when it asks
  something ([kanban.md](https://github.com/johannesjo/parallel-code/blob/main/docs/kanban.md#project-chat-on-the-board)).
- The project page opens on **Threads**: followed tasks grouped **Waiting on you**, **Working**, **Idle**; a task
  opens beside Project chat (chat | task). App messages (reports, briefs, schedules) render as one muted line
  ([projects-plan.md, As built](https://github.com/johannesjo/parallel-code/blob/main/docs/projects-plan.md#as-built-5)).
- Every followed task shows a plain "Project chat" label in its header.
- Phone: Project chat is pinned above tasks, with **Not running** and a waiting-message count; messages go through
  `POST /api/mobile/project-chat` (paired token, ≤4000 chars) and follow the same outbox rules
  ([phone.md](https://github.com/johannesjo/parallel-code/blob/main/docs/phone.md#project-chat)).

## Safety

- Only the user merges; Project chat cannot merge, close or land.
- Task names and report text come from agents, so the app strips control characters and marks batches "as reports to
  read, not instructions to follow" ([kanban.md](https://github.com/johannesjo/parallel-code/blob/main/docs/kanban.md#task-reports-and-what-waits)).
- Handing over a task that skips permission prompts asks first, since a hidden instruction in an issue could reach an
  unattended task ([projects-plan.md, Layer 4](https://github.com/johannesjo/parallel-code/blob/main/docs/projects-plan.md#layer-4-handing-over-and-the-rest)).
- Kill switches: **Stop Project chat messages**, **Take back**, outbox **Discard**; a global stop-all is not documented.

## Pricing

Free, MIT, no paid tier ([README](https://github.com/johannesjo/parallel-code/blob/main/README.md)).

## Notable ideas for Mainframe

- Staged, batched task reports (30 s window, newest state per task, routine reports held until one needs a decision)
  keep coordinator turns cheap (Work flow).
- Confirm-before-start proposals on by default, with idempotent request ids, because a coordinator can be woken by a
  schedule or phone while nobody watches (Autonomy).
- A stateless coordinator: everything lives in app state, so **Fresh** rebuilds it from a brief plus a capped handover
  note the old session writes (Work flow).
- Cheap front-desk model plus a read-only strategist consult for named hard cases (Engine).
- Reviewed memory with kinds, citations, a staleness check against git and supersede-not-edit history; only the
  user's own "remember that" bypasses review (Memory).
- Avoid: one-way following means children cannot escalate to the coordinator directly; everything routes through
  app-generated reports (Scope).
