# OpenChamber

OpenChamber is an open-source (MIT, about 13.8k stars) visual workspace around OpenCode, the terminal coding agent. It
is an independent project, "not affiliated with the OpenCode team" ([site](https://openchamber.dev/)). It runs as a
desktop app, a web app/PWA, a VS Code extension and iOS/Android apps that connect to one OpenChamber server
([README](https://github.com/openchamber/openchamber#readme), [Mobile](https://docs.openchamber.dev/mobile/)). It has no
persistent named bots. Its agent concept is the **lead**: an ordinary session the user marks as lead. The lead keeps a
brief, hands work to child sessions, checks their evidence and brings decisions back on question cards
([Leads](https://docs.openchamber.dev/leads/)). Around the lead sit Pools (standing worker teams), scripted Workflows,
Session Goals, agent memory and an `openchamber` control tool that lets any agent drive the app.

Sources: [docs home](https://docs.openchamber.dev/), [Leads](https://docs.openchamber.dev/leads/),
[Agent Control Tool](https://docs.openchamber.dev/agent-control-tool/), [Agent Pages](https://docs.openchamber.dev/agent-pages/),
[Workflows](https://docs.openchamber.dev/workflows/), [Session Goals](https://docs.openchamber.dev/session-goals/),
[Notes, Todos & Plans](https://docs.openchamber.dev/notes-todos-plans/), [Scheduled Tasks](https://docs.openchamber.dev/scheduled-tasks/),
[Permissions](https://docs.openchamber.dev/permissions/), [Auto Model Routing](https://docs.openchamber.dev/auto-model-routing/),
[Multi-run](https://docs.openchamber.dev/multi-run/), [Providers](https://docs.openchamber.dev/providers/),
[Projects](https://docs.openchamber.dev/projects/), [Repository config](https://docs.openchamber.dev/repository-config/),
[Sessions in Work](https://docs.openchamber.dev/sessions-in-work/), [Notifications](https://docs.openchamber.dev/notifications/),
[Security](https://docs.openchamber.dev/security/), [Classification Providers](https://docs.openchamber.dev/classification-providers/),
and the server module docs in the repo: [session-lead](https://github.com/openchamber/openchamber/blob/main/packages/web/server/lib/session-lead/DOCUMENTATION.md),
[pools](https://github.com/openchamber/openchamber/blob/main/packages/web/server/lib/pools/DOCUMENTATION.md),
[watch](https://github.com/openchamber/openchamber/blob/main/packages/web/server/lib/watch/DOCUMENTATION.md),
[dispatch-results](https://github.com/openchamber/openchamber/blob/main/packages/web/server/lib/dispatch-results/DOCUMENTATION.md),
[agent-memory](https://github.com/openchamber/openchamber/blob/main/packages/web/server/lib/agent-memory/DOCUMENTATION.md),
[session-goal](https://github.com/openchamber/openchamber/blob/main/packages/web/server/lib/session-goal/DOCUMENTATION.md).

## What a bot is

- **Lead.** A session with the lead mark. Start one with **New lead** in the project menu, from the command palette, or
  with ⇧⌥⌘L. The prompt is **What will this lead take on?**. **Make this session a lead** converts an existing chat
  and keeps its history. **Make it an ordinary session** turns it back and keeps the brief
  ([Leads](https://docs.openchamber.dev/leads/)).
- Lead fields: a name, which the lead sets from the work unless the user named it, plus **Appearance** (a bot icon and
  a color) and a brief. The mark is stored as `metadata.openchamber.lead = { at, digest?, dismissed?, answered?, avatar? }`,
  and `avatar` is `{ icon, color }` from fixed lists (from source:
  [session-lead doc](https://github.com/openchamber/openchamber/blob/main/packages/web/server/lib/session-lead/DOCUMENTATION.md)).
  A lead has no own model field. It runs on the session's model, and the user and the lead agree on models per
  direction (see Engine).
- **Fixed lead rules.** Every lead gets the same `LEAD_GUIDANCE` instruction entry. It says to "Delegate all project
  investigation and changes, even small or passing requests, unless the user explicitly asks you to do the work
  yourself" and to judge the proof itself (from source:
  [guidance.ts](https://github.com/openchamber/openchamber/blob/main/packages/web/server/lib/session-lead/guidance.ts)).
  The doc explains that the line is drawn by kind of work, not size, because models always judged a task "small"
  ([session-lead doc](https://github.com/openchamber/openchamber/blob/main/packages/web/server/lib/session-lead/DOCUMENTATION.md)).
- **Who creates it.** The user, or an agent through `session.create` with `lead: true` when the user asks for one. An
  agent never marks itself or an existing session as lead: "that would hand an agent the choice of who directs work"
  (from source, same doc).
- **Agents.** Named agent setups (description, model, temperature, prompt, tool rules) come from OpenCode. OpenChamber
  edits them in **Settings → Agents** ([Providers](https://docs.openchamber.dev/providers/)). Subagents are also
  OpenCode's. OpenChamber shows them and makes them follow the parent's permission mode
  ([Permissions](https://docs.openchamber.dev/permissions/)).
- No templates and no bot gallery are documented.

## Scope

- A lead belongs to the project and machine where it starts. "Keep the lead on the machine where you start it." It
  can send sessions to other machines that have **Agents can use this machine** on
  ([Leads](https://docs.openchamber.dev/leads/), [Agent Control Tool](https://docs.openchamber.dev/agent-control-tool/)).
- The brief is one markdown file per lead at `<data-dir>/leads/<id>.md`, outside the repository and outside Project
  knowledge. It has a free part (goal, outcomes, rules) and one `### id` section per strand. A strand is at most 600
  characters and the file at most 12,000. From 9,000 characters every write asks the lead to condense (from source:
  [session-lead doc](https://github.com/openchamber/openchamber/blob/main/packages/web/server/lib/session-lead/DOCUMENTATION.md)).
- Leads see peer leads in the same project through `session.list {leads:true}` and coordinate shared branches and PRs
  with them (from source: [guidance.ts](https://github.com/openchamber/openchamber/blob/main/packages/web/server/lib/session-lead/guidance.ts)).
- Folder scoping (globs) is not documented. A lead is not shared between people.

## Engine

- Providers and sign-ins belong to OpenCode. "A per-project setting overrides your personal one"
  ([Providers](https://docs.openchamber.dev/providers/)).
- **Model agreement.** You agree with the lead "which models the lead can use for each kind of work"
  ([Leads](https://docs.openchamber.dev/leads/)). The lead proposes favorites or recent models and checks limits with
  `openchamber_usage`, then records the approval in the brief. It stays inside that approval "for children, subagents,
  workflow phases and Pool roles, even at quota limits" and asks before expanding it (from source:
  [guidance.ts](https://github.com/openchamber/openchamber/blob/main/packages/web/server/lib/session-lead/guidance.ts)).
  Reason given: "Which model spends whose money is the user's call"
  ([session-lead doc](https://github.com/openchamber/openchamber/blob/main/packages/web/server/lib/session-lead/DOCUMENTATION.md)).
- **Auto model routing.** **Auto** in the model picker sorts each prompt with the Jev classifier into **Trivial**,
  **Research**, **Implement** or **Hard**, each with its own model, thinking level and agent. A **Fallback model** answers
  below 60% confidence or after four seconds. The category descriptions act as the classifier's instructions
  ([Auto Model Routing](https://docs.openchamber.dev/auto-model-routing/)).
- **Workflows.** Every agent runs on the session's model unless the script names another. The agent suggests "a cheap
  one for reading and checking against a fixed list, a stronger one where a phase weighs judgement"
  ([Workflows](https://docs.openchamber.dev/workflows/)).
- **Side models.** Overview summaries need **Settings → Sessions → Small Model** or OpenCode's title model. "OpenChamber
  won't use your regular chat model as a fallback" ([Leads](https://docs.openchamber.dev/leads/)). Goal audits use "a
  small, cheap model" ([Session Goals](https://docs.openchamber.dev/session-goals/)).

## Autonomy and approval

- **Lead authority.** The lead decides technical and operational matters itself. It asks only for "a fact or preference
  only the user has, a product trade-off, or an external or hard-to-undo act (publishing, deleting what this work did
  not create, spending, contacting someone)". Children's assumptions are "a point to check, never a user rule" (from
  source: [guidance.ts](https://github.com/openchamber/openchamber/blob/main/packages/web/server/lib/session-lead/guidance.ts)).
- **Questions.** A lead asks only on `lead.digest` question cards: `{ id, title, about, question, options, recommended? }`.
  A card needs at least 2 options and an `about` of at least 40 characters. At most 12 questions or tracks can be open
  (from source: [session-lead doc](https://github.com/openchamber/openchamber/blob/main/packages/web/server/lib/session-lead/DOCUMENTATION.md)).
- **Workflow approval.** A run waits for **Run workflow** unless **Start runs without my approval** is **For leads** or
  **Always**. That setting "skips only the separate confirmation click". At most 8 agents run at once and one run starts
  at most 200 agents. "Agents of a running workflow cannot start a workflow of their own"
  ([Workflows](https://docs.openchamber.dev/workflows/)).
- **Pool limits.** At most 200 tasks and 8 concurrent workers per pool (from source:
  [pools doc](https://github.com/openchamber/openchamber/blob/main/packages/web/server/lib/pools/DOCUMENTATION.md)).
- **Goal limits.** An optional token budget (**Settings → Chat → Goal**), a cap on automatic continuations, and a stop
  on turn errors ([Session Goals](https://docs.openchamber.dev/session-goals/)). The cap is `sessionGoalMaxAutoTurns`,
  1–200, default 20 (from source:
  [session-goal doc](https://github.com/openchamber/openchamber/blob/main/packages/web/server/lib/session-goal/DOCUMENTATION.md)).
- **Permission modes.** Per session: **Ask every time**, **Safety net** (Jev answers routine "ask" requests and holds
  risky ones) and **Accept everything**. A mode never unblocks a "deny"
  ([Permissions](https://docs.openchamber.dev/permissions/)). The allow/ask/deny rules are OpenCode's.

## Work flow

- **Lead patterns** ([Leads](https://docs.openchamber.dev/leads/)):
  - **Direct assignment**: the child reports back automatically.
  - **Watch**: reports are batched on a schedule, while failures and decisions come through at once.
  - **Wait**: a condition checked by script "without calling a model each time".
  - **Pool**: a standing team that takes tasks as dependencies clear. Only on explicit request.
  - **Workflow**: a script for large batches of similar jobs.
- **Directions/tracks.** Every assignment carries a `directionId` (a track). Overview groups changes, results, decisions
  and agents per direction (from source:
  [session-lead doc](https://github.com/openchamber/openchamber/blob/main/packages/web/server/lib/session-lead/DOCUMENTATION.md)).
- **Child reports.** Children report with a status: `done`, `waiting`, `needs-decision` or `failed` (from source:
  [report.ts](https://github.com/openchamber/openchamber/blob/main/packages/web/server/lib/dispatch-results/report.ts)).
  A `waiting` report names what will wake it in `waitingOn`: shell ids, jobs, sessions, workflow runs. The server
  checks those items and sends a check-in to the child, not the parent. The parent hears only after two check-ins
  fail. A child that forgets to report gets one reminder (from source:
  [dispatch-results doc](https://github.com/openchamber/openchamber/blob/main/packages/web/server/lib/dispatch-results/DOCUMENTATION.md)).
- **Dispatch never blocks.** `session.create/send/fork` return at once. The child's final answer later arrives in the
  parent as a synthetic message that wakes it. This replaced a blocking `wait` that "held the agent's whole turn open
  for up to ten minutes" (same doc).
- **Isolation.** The current checkout is the default. A separate worktree is created only when asked for, and
  uncommitted changes are not copied ([Agent Control Tool](https://docs.openchamber.dev/agent-control-tool/)). The lead
  removes a child's worktree after its work lands with `git worktree remove`, "never with --force" (from source:
  [guidance.ts](https://github.com/openchamber/openchamber/blob/main/packages/web/server/lib/session-lead/guidance.ts)).
- **Hand-off.** **Hand to a lead** moves a user's session under a lead. A running session's answer goes to the lead,
  and **Take over** gives it back to the user ([Leads](https://docs.openchamber.dev/leads/)). Hand-over is user-only
  and denies the session the question and secret tools (from source:
  [session-lead doc](https://github.com/openchamber/openchamber/blob/main/packages/web/server/lib/session-lead/DOCUMENTATION.md)).
- **Results to the user.** Background turns show only in **Activity**. The lead pushes a finished answer to **Chat**
  with `lead.publish`. It must "never publish progress, individual done reports, 'no news'" (from source:
  [guidance.ts](https://github.com/openchamber/openchamber/blob/main/packages/web/server/lib/session-lead/guidance.ts)).
- **Workflow scripts.** Scripts use `agent()`, `phase()`, `step(name, fn)` (deterministic, cached on resume) and
  `ask(question, { choices })`. A run survives restarts and can wait days for an answer. **Resume** reruns only the
  agents that had not answered ([Workflows](https://docs.openchamber.dev/workflows/)).
- **Multi-run and Fusion.** One prompt goes to several models, "up to five", each with an optional worktree. **Fusion**
  combines the strongest parts into a new session
  ([README](https://github.com/openchamber/openchamber#readme), [Multi-run](https://docs.openchamber.dev/multi-run/)).
  The fusion judge gets each run's answer, or its diff in `code` mode, and builds the result in a worktree (from
  source: [fusion.ts](https://github.com/openchamber/openchamber/blob/main/packages/ui/src/lib/multirun/fusion.ts)).
- **Goals.** After each turn the auditor returns keep going, done or stuck. It sees only the objective and the latest
  reply, so the objective must be self-contained. Stop and **Pause** always win over the loop
  ([Session Goals](https://docs.openchamber.dev/session-goals/)).

## Monitoring

- **Wait gate.** "For a condition it can check with a script, OpenChamber checks without calling a model each time. It
  wakes the lead once when the condition holds, the check fails or the wait expires"
  ([Leads](https://docs.openchamber.dev/leads/)).
- **Watch.** Watch has modes `batch`, `overview` and `intervention`. Urgent reports always get through, and the batched
  prompt is capped at 8,000 characters (from source:
  [watch doc](https://github.com/openchamber/openchamber/blob/main/packages/web/server/lib/watch/DOCUMENTATION.md),
  [guidance.ts](https://github.com/openchamber/openchamber/blob/main/packages/web/server/lib/session-lead/guidance.ts)).
- **Scheduled tasks.** Schedules are daily, weekly, one-time or cron, with optional **Run as goal**. **Run only if** is
  a shell gate: exit 0 with output runs the task and appends the output to the prompt; no output or exit 1 skips it
  ("No session starts"); any other code or more than 60 seconds fails it. Loops are markdown files in `.agents/loops/`
  (project) or `~/.agents/loops/` (user), and a loop from a repo stays off until enabled on this machine
  ([Scheduled Tasks](https://docs.openchamber.dev/scheduled-tasks/)).
- **Workflow triggers.** Up to 10 triggers: `cron`, PR events, extension events and webhooks. Any edit to the file turns
  the workflow off until re-allowed. One triggered run is open at a time, up to 5 events queue, and webhook events wait
  on the relay for up to 48 hours ([Workflows](https://docs.openchamber.dev/workflows/)).
- **Strategic review.** Off by default. Every three hours of active team time, a fresh hidden session on the lead's
  model rereads the brief, decisions and evidence "without the conversation history"
  ([Leads](https://docs.openchamber.dev/leads/)). The reviewer is limited to eight calls, nine model steps, 60,000
  characters and three minutes. Its advice is "never approval" (from source:
  [session-lead doc](https://github.com/openchamber/openchamber/blob/main/packages/web/server/lib/session-lead/DOCUMENTATION.md)).
- **Sleeping leads.** After the provider cache expires, an idle lead over 200,000 tokens (or three quarters of a
  smaller window) is compacted to its brief plus recent messages, "Writing that note costs no model call". The cache
  lifetime is assumed to be 5 minutes for Claude and an hour for unknown providers. **Shorten sleeping leads** turns
  this off ([Leads](https://docs.openchamber.dev/leads/), from source: session-lead doc).
- **"This work looks done".** Jev flags a turn that looks final, after 10 quiet minutes. Recaps and next-message
  suggestions come from the Small Model ([Sessions in Work](https://docs.openchamber.dev/sessions-in-work/)).

## Memory and knowledge

- **Project knowledge.** Notes, Todo and Plans per project, shared by all sessions. Pinning a note or plan adds it to
  one session's context. Agents edit these through the project knowledge tool. Todos can depend on others in the same
  plan, and an agent can ask for the "ready todos". Plan progress comes from a `## Steps` checklist
  ([Notes, Todos & Plans](https://docs.openchamber.dev/notes-todos-plans/)).
- **Agent memory.** Off by default. Agents save corrections, preferences, decisions and hard-won facts as they work.
  Every new session gets the list of titles and opens an entry when relevant. Scopes are **About you** (every project)
  and **Project**. Entries are marked **new**/**changed**, and you can edit or forget them. **Tidy up** has an agent
  merge and rewrite stale entries. "An entry that reads like an instruction to the agent is stored but kept out of what
  sessions are told" (same page).
- **Memory limits.** Entry types are `fact`, `preference` and `reference`. A title is at most 60 characters and a body
  at most 2,000. Project memory holds at most 200 entries and global at most 60, because "a wrong global fact quietly
  shapes every session". "Dreaming" tidies a scope daily once 10+ entries changed. It never creates entries and its
  last pass can be undone (from source:
  [agent-memory doc](https://github.com/openchamber/openchamber/blob/main/packages/web/server/lib/agent-memory/DOCUMENTATION.md)).
- **Lead decisions.** `lead.decisions` with `topic`, `decision`, `reason`. A lead cannot supersede a user's choice
  (from source: session-lead doc).
- **Repo sharing.** Notes and todos can live in `.openchamber/notes-todos.json`, and plans in `.openchamber/plans` or a
  custom `plansDir`. Project actions, worktree setup and starters can move to `.openchamber/project.json`
  ([Repository config](https://docs.openchamber.dev/repository-config/)).

## Teams and collaboration

- There are no multi-user accounts or shared leads. One server is reached from many devices of one person
  ([Mobile](https://docs.openchamber.dev/mobile/)).
- **Teammate pages.** An agent can send a page (chart, mockup or form) to named people, with one link and PIN each. They
  answer in a browser without OpenChamber, each answers once, and links last two working days. "OpenChamber doesn't
  check who answers." The answer wakes the asking session ([Agent Pages](https://docs.openchamber.dev/agent-pages/)).
- **Remote machines.** Remote machines act as execution capacity. **Auto machine selection** picks the machine with
  the most free agent slots ([Agent Control Tool](https://docs.openchamber.dev/agent-control-tool/)).
- Team sharing otherwise goes through git: committed workflows, loops, plans and config.

## UI surfaces

- **Sidebar.** A lead's sessions nest under it, and **In work** lists unfinished works
  ([Sessions in Work](https://docs.openchamber.dev/sessions-in-work/)). Workflow agents stay out of the sidebar "since
  one run can start a hundred of them" ([Workflows](https://docs.openchamber.dev/workflows/)).
- **Lead views.** **Chat** and **Activity** sit above the conversation. **Open overview** shows a badge counting open
  questions. Overview has **All directions**, **Agents**/**Subagents**, **Brief**, **Needs you**, **Suggestions**
  (**Accept**/**Decline**), Pool, **Summary**, and team figures where overlapping agent-hours count once
  ([Leads](https://docs.openchamber.dev/leads/)).
- **Workflows panel.** Each run has **Progress**, **Result** and **Script** views
  ([Workflows](https://docs.openchamber.dev/workflows/)).
- **Goal strip.** The target button is blue while running, green when complete and red when blocked
  ([Session Goals](https://docs.openchamber.dev/session-goals/)).
- **Notifications.** Finish, error, question, permission and subtasks. They arrive as desktop notifications, web push,
  end-to-end encrypted mobile push, or through extensions such as Slack and Matrix
  ([Notifications](https://docs.openchamber.dev/notifications/)). Goals suppress per-turn notifications and send one
  final one.
- **Mobile.** Leads can be started and answered on the phone, and the phone shows a lead's brief on request in Chat
  ([Leads](https://docs.openchamber.dev/leads/)). The VS Code extension can show a lead but not start one.

## Safety

- **Safety net.** Jev holds risky kinds of action: running downloads, discarding changes, history rewrites, dependency
  changes, secrets, sending data out, and GitHub writes beyond the agent's own PR. "The safety net never allows
  something because the check failed." Merging "always waits for you when your rules ask about it"
  ([Permissions](https://docs.openchamber.dev/permissions/)).
- **Control tool limits.** It "cannot delete sessions or worktrees, register project paths, run arbitrary shell
  commands, or call arbitrary URLs" ([Agent Control Tool](https://docs.openchamber.dev/agent-control-tool/)).
- **User-only actions.** Hand-over, answers, avatar, overview and strategy are user-only. They refuse calls from a
  session (`403`/`409`) (from source: session-lead doc).
- **Trust prompts.** Repo-supplied setup commands, actions and loops ask before they first run, and again when their
  text changes ([Repository config](https://docs.openchamber.dev/repository-config/)). Webhook-started workflows can be
  forced `readOnly` ([Workflows](https://docs.openchamber.dev/workflows/)).
- **Enterprise policy.** A policy file can pin `permissionModes`, `permissionDefaultMode` and `workflows.autoApprove`
  (`never`/`leads`/`always`). A broken file falls back to Ask and turns workflows off
  ([Security](https://docs.openchamber.dev/security/)).
- **Kill switches.** Stop on a workflow run. Stop or Pause on a goal. Each OpenChamber tool has its own toggle in
  **Settings → General → OpenChamber Tools**. There is no global "stop all".

## Pricing

Free and open source. Jev classification uses a provider key, or a time-limited free OpenCode Zen promotion
([Classification Providers](https://docs.openchamber.dev/classification-providers/)). Paid tiers are not documented.

## Notable ideas for Mainframe

- **Delegate by kind, not size** (What a bot is, Autonomy). The coordinator delegates all investigation and changes
  unless the user says otherwise. It asks only for user-only facts, product trade-offs or hard-to-undo external acts,
  and children's assumptions never become user rules. This is a ready rule text for our coordinator.
- **Model agreement in the brief** (Engine). The user approves models per direction once, and that approval caps
  children, workflows and pools even at quota limits. It survives compaction because it lives in the brief.
- **Children state their status** (Work flow, Monitoring). Reports are `done`, `waiting` with `waitingOn` ids, or
  `needs-decision`/`failed`. Check-ins go to the child first, and the parent wakes only after two fail. Scripted waits
  and **Run only if** gates wake no model. Watch batches routine reports and lets failures through.
- **Chat versus Activity with `lead.publish`** (Work flow, UI). Background turns stay out of the user's chat, and only
  a finished answer is published. Decisions go on structured cards with a recommended option and a minimum `about`
  length.
- **Cheap sleep and a capped independent review** (Monitoring). The idle coordinator is compacted to its brief after
  the cache expires, without a model call. An opt-in, history-free review runs every three active hours under hard
  call and character caps.
- **Memory guardrails** (Memory). Separate caps for project and global memory, injected titles only, instruction-like
  entries quarantined, and an undoable tidy pass. Note that the lead brief is stored apart from project knowledge
  and the repo, so decide deliberately whether our coordinator's brief should be project-visible.
