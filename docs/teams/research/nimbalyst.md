# Nimbalyst

Nimbalyst is a local-first desktop workspace (Electron) for running Claude Code, Codex and other coding agents in
parallel, with built-in editors, a tracker, a wiki and an iOS/Android companion app
([llms.txt](https://nimbalyst.com/llms.txt), [open source page](https://nimbalyst.com/open-source/)). It is made by the
Nimbalyst company; the desktop and iOS apps are MIT licensed ([repo](https://github.com/nimbalyst/nimbalyst), 2,194
stars at the time of writing), and the separate wiki plugin is MIT too
([nimbalyst-wiki](https://github.com/nimbalyst/nimbalyst-wiki)). The documented agent story is project knowledge (a wiki
agents write), shared trackers and team documents, plus parallel sessions. Named bots exist only in source and the
changelog: **Crew**, an alpha extension that is off by default, holds "persistent agent teammates that work scheduled
shifts within token budgets" ([changelog](https://github.com/nimbalyst/nimbalyst/blob/main/CHANGELOG.md)). An alpha
**Meta Agent** session type coordinates child sessions.

Sources: docs pages [Agent Teams](https://nimbalyst.com/docs/developer-features/agent-teams-and-super-loops/), [Wiki plugin and nim CLI](https://nimbalyst.com/docs/wiki/agents-and-the-wiki/),
[Capture decisions](https://nimbalyst.com/docs/wiki/capture-decisions/), [Recall decisions](https://nimbalyst.com/docs/wiki/recall-decisions/),
[Start in your coding agent](https://nimbalyst.com/docs/wiki/start-in-your-coding-agent/), [Set up your wiki](https://nimbalyst.com/docs/wiki/set-up-your-wiki/),
[Decisions, questions, links and views](https://nimbalyst.com/docs/wiki/decisions-questions-links-and-views/), [Wiki in the app](https://nimbalyst.com/docs/wiki/wiki-in-the-app/),
[Wiki Teams](https://nimbalyst.com/docs/wiki/wiki-for-teams/), [Tracker AI integration](https://nimbalyst.com/docs/task-management/ai-integration/),
[Sharing plans and trackers](https://nimbalyst.com/docs/task-management/sharing-plans-and-trackers/),
[Linking sessions](https://nimbalyst.com/docs/task-management/linking-sessions-and-tracked-items/), [nim CLI](https://nimbalyst.com/docs/task-management/nim-cli/),
[Automations](https://nimbalyst.com/docs/session-management/automations/), [Workstreams](https://nimbalyst.com/docs/session-management/workstreams/),
[Share link to a session](https://nimbalyst.com/docs/session-management/share-link-to-a-session/), [Settings scopes](https://nimbalyst.com/docs/setup-nimbalyst/settings-scopes/),
[Permissions and safety](https://nimbalyst.com/docs/open-safe-private-secure/permissions-and-safety/), [Mobile app](https://nimbalyst.com/docs/mobile/mobile-app/),
[Project Graph](https://nimbalyst.com/docs/file-management/project-graph/), [Multi-folder projects](https://nimbalyst.com/docs/file-management/multi-folder-projects/),
[Teams overview](https://nimbalyst.com/docs/team-collaboration/overview/), [Set up Teams](https://nimbalyst.com/docs/team-collaboration/setup-teams-and-orgs/),
[Collaborative trackers](https://nimbalyst.com/docs/team-collaboration/trackers/), [Decision blocks](https://nimbalyst.com/docs/team-collaboration/decisions/),
[Feedback requests](https://nimbalyst.com/docs/team-collaboration/feedback-requests/). Source: [Crew extension](https://github.com/nimbalyst/nimbalyst/tree/main/packages/extensions/crew),
[metaAgentServer.ts](https://github.com/nimbalyst/nimbalyst/blob/main/packages/electron/src/main/mcp/metaAgentServer.ts),
[sessionContextServer.ts](https://github.com/nimbalyst/nimbalyst/blob/main/packages/electron/src/main/mcp/sessionContextServer.ts),
[TEAMMATE_IMPLEMENTATION.md](https://github.com/nimbalyst/nimbalyst/blob/main/docs/TEAMMATE_IMPLEMENTATION.md),
[nimbalyst-memory](https://github.com/nimbalyst/nimbalyst/tree/main/packages/extensions/nimbalyst-memory).

## What a bot is

The public docs describe no persistent bot. Three things come close.

**Crew member (from source, alpha).** The extension manifest calls members "Long-running agent crew members with a job,
a schedule, a journal, and a way to reach you", with `"defaultEnabled": false`
([manifest.json](https://github.com/nimbalyst/nimbalyst/blob/main/packages/extensions/crew/manifest.json)). A member is a
markdown file `nimbalyst-local/crew/<slug>.md` with YAML under a `crew:` key and the job as the body
([hire.md](https://github.com/nimbalyst/nimbalyst/blob/main/packages/extensions/crew/claude-plugin/commands/hire.md)).
Fields ([types.ts](https://github.com/nimbalyst/nimbalyst/blob/main/packages/extensions/crew/src/shared/types.ts)):

| Field | Meaning (from source) |
| --- | --- |
| `name`, `role` | Required. Name is "a short first name"; the file name derives from it. |
| `avatar`, `color` | Optional avatar path; quoted hex colour, unique per crew by convention. |
| `provider`, `model` | Default `claude-code` + `sonnet`; `openai-codex` uses `gpt-6.1-sol`. |
| `personality` | Free text tone, added to the standing instructions. |
| body (`directive`) | "direct instructions to the member: what each shift is for, what counts as worth flagging, what it must not do". |
| `schedule[]` | Each entry has a `prompt` and one of `daily`, `weekly`, `interval` (min 15 minutes) or `at`. |
| `notify` | `maxLevel` `note`/`flag`/`page`; `quietHours` like `"22:00-08:00"`. |
| `budget` | `tokensPerWeek` (all tokens incl. cache reads) and `shiftsPerDay` (default 6). |
| `paused` | Pauses the member. |

Six templates ship: Pat (PM), Ada (Architect), Mo (Marketer), Scout (Social), Quinn (QA Skeptic), Rel (Release Captain)
([crewTemplates.ts](https://github.com/nimbalyst/nimbalyst/blob/main/packages/extensions/crew/src/backend/crewTemplates.ts)).
Creation paths: a Hire dialog from template or clone (`source: 'template'` in `CrewHireRequest`,
[types.ts](https://github.com/nimbalyst/nimbalyst/blob/main/packages/extensions/crew/src/shared/types.ts)), or
`/crew:hire <job>` in any agent session, which asks the user about timing, loudness, quiet hours and "What it may
change", shows the full draft and calls `crew_hire` only after approval
([hire.md](https://github.com/nimbalyst/nimbalyst/blob/main/packages/extensions/crew/claude-plugin/commands/hire.md)).
Members can also hire through the `crew_hire` tool, which says "Confirm the draft with the user first"
([crewTools.ts](https://github.com/nimbalyst/nimbalyst/blob/main/packages/extensions/crew/src/backend/crewTools.ts)).

**Meta Agent (alpha).** A session type started from **New Meta Agent** in the New session menu, enabled under
**Settings > Application > Agent Features** ([agent window docs](https://nimbalyst.com/docs/session-management/agent-window-and-session-management/),
[alpha features](https://nimbalyst.com/docs/setup-nimbalyst/alpha-features/)). It has no name, role or memory fields;
it is a session with orchestration tools (see Work flow).

**Automations.** Recurring prompts as files in `nimbalyst-local/automations/` with `id`, `title`, `enabled`,
`schedule`, `output`, optional `provider` and `model`. `/automation <description>` drafts one disabled for review
([Automations](https://nimbalyst.com/docs/session-management/automations/)). No identity or memory.

## Scope

- A project is one folder; a workspace can attach "up to eight attached folders in addition to the primary one", and
  attached folders inherit the project's agent trust level, so "agents in the project will be able to read and write
  it" ([Multi-folder projects](https://nimbalyst.com/docs/file-management/multi-folder-projects/)).
- Crew is per workspace: one runtime per open workspace, definitions live in that project's `nimbalyst-local/crew/`
  (from source, [crewRuntime.ts](https://github.com/nimbalyst/nimbalyst/blob/main/packages/extensions/crew/src/backend/crewRuntime.ts)).
  `nimbalyst-local/` is meant to stay out of git, so members are personal by default
  ([local wiki files](https://nimbalyst.com/docs/wiki/local-wiki-files/)). No folder globs restrict a member.
- The wiki is the only thing with code scope: a page can carry `paths: [src/payments/**, "!src/payments/generated/**"]`,
  `.gitignore`-style globs that link it to the code it explains ([Recall](https://nimbalyst.com/docs/wiki/recall-decisions/)).
- Team scope: an organization holds members, billing and encryption; a team project is one git repo matched by its
  `origin` remote, so every clone reaches the same shared docs and trackers
  ([Set up Teams](https://nimbalyst.com/docs/team-collaboration/setup-teams-and-orgs/)). An agent can read another
  project's team pages by naming it, "but its edits stay in the current project"
  ([Wiki Teams](https://nimbalyst.com/docs/wiki/wiki-for-teams/)).

## Engine

- Providers: Claude Code, Codex, OpenCode (alpha), GitHub Copilot (alpha); models from Anthropic and OpenAI
  ([open source page](https://nimbalyst.com/open-source/)). Project-specific provider overrides live under Project settings
  ([Settings scopes](https://nimbalyst.com/docs/setup-nimbalyst/settings-scopes/)).
- Crew: one provider and model per member, frozen per chapter; edits to personality, job or model "take effect when
  the next chapter starts", and the panel shows that an edit is pending via `definitionChangedSinceChapter`
  (from source, [types.ts](https://github.com/nimbalyst/nimbalyst/blob/main/packages/extensions/crew/src/shared/types.ts),
  [crewDirective.ts](https://github.com/nimbalyst/nimbalyst/blob/main/packages/extensions/crew/src/backend/crewDirective.ts)).
- Meta Agent children inherit the caller's provider and model unless overridden; `effortLevel` (`low` to `ultra`) is
  not inherited and is clamped to the model's ceiling (from source,
  [metaAgentServer.ts](https://github.com/nimbalyst/nimbalyst/blob/main/packages/electron/src/main/mcp/metaAgentServer.ts)).
- Automations default to Claude Code, with optional `provider` and `model`
  ([Automations](https://nimbalyst.com/docs/session-management/automations/)). Super Loops pick a model at creation
  ([Agent Teams](https://nimbalyst.com/docs/developer-features/agent-teams-and-super-loops/)).

## Autonomy and approval

- Permission modes per project: **Agent-verified** (default; the provider's automatic reviewer checks risky actions),
  **Allow everything**, **Allow edits only**, **Ask every time** with **Deny**, **Allow Once**, **Session**, **Always**
  ([Permissions](https://nimbalyst.com/docs/open-safe-private-secure/permissions-and-safety/)).
- Crew limits (from source): `budget.tokensPerWeek` is a rolling seven-day cap with a derived daily ceiling of
  `tokensPerWeek / 3`; `shiftsPerDay` caps runs; a crew-wide cap of 600,000,000 tokens per week applies; caps are checked
  at shift start, never mid-shift; "The user asking directly starts a shift regardless of quiet hours and budget"
  ([crewPolicy.ts](https://github.com/nimbalyst/nimbalyst/blob/main/packages/extensions/crew/src/backend/crewPolicy.ts)).
  Members can change their own schedule, but a change "is refused if it would run inside quiet hours or exceed your
  shifts per day on any of the next seven days" and every change is shown with a reason
  ([crewTools.ts](https://github.com/nimbalyst/nimbalyst/blob/main/packages/extensions/crew/src/backend/crewTools.ts)).
- Crew directive: "Nothing outward-facing happens from you: do not push, publish, release, post, or comment on GitHub.
  Draft it and ask; the user sends it" (from source,
  [crewDirective.ts](https://github.com/nimbalyst/nimbalyst/blob/main/packages/extensions/crew/src/backend/crewDirective.ts)).
- Meta Agent limits (from source): **Max concurrent child sessions** default 4 and **Max child sessions per agent**
  default 50, both in Settings > Agent Features
  ([keys.ts](https://github.com/nimbalyst/nimbalyst/blob/main/packages/electron/src/shared/settings/keys.ts),
  [metaAgentSessionQueries.ts](https://github.com/nimbalyst/nimbalyst/blob/main/packages/electron/src/main/services/metaAgentSessionQueries.ts)).
  `create_session` takes `toolScope` `read` / `write` / `full` so a research child "physically cannot run" commands.
- Super Loops stop at a chosen maximum number of iterations
  ([Agent Teams](https://nimbalyst.com/docs/developer-features/agent-teams-and-super-loops/)). New automations start
  `enabled: false` ([Automations](https://nimbalyst.com/docs/session-management/automations/)).
- Wiki edits by agents "apply right away, with no approval step"; control comes from an "Updated *page*" transcript
  line and version history ([Wiki in the app](https://nimbalyst.com/docs/wiki/wiki-in-the-app/)).

## Work flow

- **Agent Teams** (Claude Agent, experimental): "When the agent decides subtasks can run in parallel, it spawns
  teammates automatically"; teammate output stays out of the main transcript and "The main session waits for all
  teammates to finish" ([Agent Teams](https://nimbalyst.com/docs/developer-features/agent-teams-and-super-loops/)).
  Nimbalyst intercepts the SDK's `Task` and `SendMessage` calls and runs teammates in-process as `{name}@{teamName}`
  with running, idle and completed states; shutdown needs the teammate's approval (from source,
  [TEAMMATE_IMPLEMENTATION.md](https://github.com/nimbalyst/nimbalyst/blob/main/docs/TEAMMATE_IMPLEMENTATION.md)).
- **Super Loop**: fresh context per iteration, progress kept in files, task in `.superloop/task.md`, always in a new
  worktree ([Agent Teams](https://nimbalyst.com/docs/developer-features/agent-teams-and-super-loops/)).
- **Workstreams**: `/launch-new-session` spins off a sibling sharing the edited-files view; "isolated bug fix" makes a
  top-level session; worktree is an independent choice ([Workstreams](https://nimbalyst.com/docs/session-management/workstreams/)).
- **Meta Agent tools** (from source, [metaAgentServer.ts](https://github.com/nimbalyst/nimbalyst/blob/main/packages/electron/src/main/mcp/metaAgentServer.ts)):
  `create_session`, `spawn_session`, `get_session_status`, `get_session_result`, `send_prompt`, `respond_to_prompt`,
  `notify_user`, `list_spawned_sessions`, `consume_session_inbox`. `spawn_session` encodes three hand-off shapes:
  `isolated=true` (unrelated work, fire and forget), `besideCaller=true` ("a chain of handoffs stays flat") and nested
  workers with `reporting` `none` / `final` / `messages`. `send_prompt` has a `messageKind` (`instruction`, `report`,
  `status`, `question`, `error`); reports are batched, and `interrupt` stops the current turn. Children run in the
  parent's shared workspace so the parent can read their output.
- **Crew shifts** (from source, [crewRuntime.ts](https://github.com/nimbalyst/nimbalyst/blob/main/packages/extensions/crew/src/backend/crewRuntime.ts)):
  each member has a workstream; each shift runs in a "chapter" session. One shift at a time per member; wakes arriving
  mid-shift are queued into the chapter. A shift ends with a summary that becomes the journal entry. A chapter rolls
  "when it is a week old or when measured context crosses 70% of the window. There is no compaction step"
  ([crewPolicy.ts](https://github.com/nimbalyst/nimbalyst/blob/main/packages/extensions/crew/src/backend/crewPolicy.ts)).
  Sessions a member delegates are owned by it and "report back to you when they settle; you do not need to poll them".
- Stop: "Stop now also stops the session's queued prompts and cancels its scheduled wakeups"
  ([changelog](https://github.com/nimbalyst/nimbalyst/blob/main/CHANGELOG.md)).

## Monitoring

- Crew triggers: `user`, `schedule`, `self`, `child-session`, `launch-catchup`. Missed runs while the project was
  closed collapse into one catch-up shift; bursts of child-session wakes are coalesced over a 10-minute window "so
  twenty finished sessions produce one shift"; quiet hours hold everything except an urgent wake (a delegated session
  blocked on the user, when the member may page) (from source,
  [crewPolicy.ts](https://github.com/nimbalyst/nimbalyst/blob/main/packages/extensions/crew/src/backend/crewPolicy.ts)).
  `crew_wake_me` sets a one-off wake.
- Any session can call `schedule_wakeup` (`delaySeconds` 60 to 604,800, one pending wakeup per session, a `reason`
  shown in the UI); it fires only while the app runs (from source,
  [sessionContextServer.ts](https://github.com/nimbalyst/nimbalyst/blob/main/packages/electron/src/main/mcp/sessionContextServer.ts)).
- Feedback requests can **Wake this session** when enough people reply; sealing a decision block "wakes the session
  that asked" ([Feedback requests](https://nimbalyst.com/docs/team-collaboration/feedback-requests/),
  [Decision blocks](https://nimbalyst.com/docs/team-collaboration/decisions/)).
- Automations: `daily`, `weekly`, `interval`; output modes `new-file`, `append`, `replace`; `history.json` per run;
  no retroactive runs when the app was closed ([Automations](https://nimbalyst.com/docs/session-management/automations/)).
- Radar on shared trackers: **Needs you**, **Moved**, **Sweeps**, **Stalled**, windowed to **Since you left** or 2h to
  3 days ([Collaborative trackers](https://nimbalyst.com/docs/team-collaboration/trackers/)). Project Graph's **Pulse**
  shows where activity moved over time ([Project Graph](https://nimbalyst.com/docs/file-management/project-graph/)).

## Memory and knowledge

- **Wiki** is the main knowledge layer: local markdown in `nimbalyst-local/wiki` (gitignored) or a checked-in folder,
  or a Team section on the sync service ([Wiki in the app](https://nimbalyst.com/docs/wiki/wiki-in-the-app/)).
  `/wiki:setup` (or `/nimbalyst-wiki:setup`) builds Home, starter pages and a **How we write this wiki** guide that
  "both people and agents follow"; setup never overwrites the guide
  ([Set up](https://nimbalyst.com/docs/wiki/set-up-your-wiki/)).
- **Decision marks** on the sentence:
  `[We store flags in Flagship.]{decided by="Dana Lee" email=... on=2026-09-30 over="our own Durable Object store"}`,
  and `{open by=...}` for questions; **Decisions list** and **Open questions list** views place them on Home
  ([Capture](https://nimbalyst.com/docs/wiki/capture-decisions/),
  [Decisions and views](https://nimbalyst.com/docs/wiki/decisions-questions-links-and-views/)).
- **Capture** (`/nimbalyst-wiki:capture`): finds pages whose `paths` cover files the session changed, lists decisions,
  questions and context, drops "routine progress and anything the code or `git log` already says", writes each where
  it belongs, or reports "nothing to record". Quotes come from the session transcript via `nimbalyst-session`; "The
  agent never invents a decision, a reason, or a quote". A Claude Code hook reminds once at the end of a session with
  substantial work (threshold `NIMBALYST_WIKI_NUDGE_MIN_EDITS`) ([Capture](https://nimbalyst.com/docs/wiki/capture-decisions/)).
- **Recall** reads marks first, then pages, "About five at most", flags stale or `outdated` pages, and "never changes a
  page" ([Recall](https://nimbalyst.com/docs/wiki/recall-decisions/)). At session start the plugin tells the agent
  which pages cover uncommitted files ([Wiki plugin](https://nimbalyst.com/docs/wiki/agents-and-the-wiki/)).
- **Crew memory** (from source): per member `notes.md` (long-term, every chapter starts from it) and `journal.md`
  (shift summaries, flags, schedule changes). Notes `replace` needs the read revision and "is refused if the user
  edited the notes since"; members must use the tools, not edit their files
  ([crewTools.ts](https://github.com/nimbalyst/nimbalyst/blob/main/packages/extensions/crew/src/backend/crewTools.ts),
  [crewDirective.ts](https://github.com/nimbalyst/nimbalyst/blob/main/packages/extensions/crew/src/backend/crewDirective.ts)).
- **Memory extension** (from source, off by default): indexes docs, plans, `CLAUDE.md` and trackers into a rebuildable
  index and serves `search_project_knowledge`, `remember` (ADD-only facts) and `recall` over MCP
  ([engine README](https://github.com/nimbalyst/nimbalyst/blob/main/packages/extensions/nimbalyst-memory/engine/README.md)).
- Tracker items link to sessions only when the agent or user opts in: "Neither creating nor updating an item
  auto-links the current session" ([AI integration](https://nimbalyst.com/docs/task-management/ai-integration/)).

## Teams and collaboration

- Each teammate runs their own app and agents; Teams adds a shared layer for docs, trackers and the wiki. "Only
  explicitly shared content enters the team collaboration flow"
  ([Teams overview](https://nimbalyst.com/docs/team-collaboration/overview/)).
- Roles: **Owner**, **Admin**, **Member**; invites can add projects and shared folders; identity fingerprints are
  verified out of band ([Set up Teams](https://nimbalyst.com/docs/team-collaboration/setup-teams-and-orgs/)).
  Rooms and direct messages exist under **Window > Organization Messages**.
- Trackers are personal or the team's per type; sharing "cannot be undone"; team trackers can make new items drafts
  until published; session links are personal and cleared when an item is shared
  ([Collaborative trackers](https://nimbalyst.com/docs/team-collaboration/trackers/),
  [Sharing plans](https://nimbalyst.com/docs/task-management/sharing-plans-and-trackers/)).
- Team wiki: real-time editing by people and every teammate's agents, comments with `@` mentions to the inbox, shared
  types ([Wiki Teams](https://nimbalyst.com/docs/wiki/wiki-for-teams/)). Readers need only console.nimbalyst.com.
- Agents ask humans through feedback requests: the agent drafts a card; "Nothing is sent and nothing is published until
  you press **Send request**"; answers can stay hidden until each person answers; "only a person seals it"
  ([Feedback requests](https://nimbalyst.com/docs/team-collaboration/feedback-requests/),
  [Decision blocks](https://nimbalyst.com/docs/team-collaboration/decisions/)).
- Sessions are private; a read-only share link (1, 7 or 30 days, encrypted with the key in the URL fragment) is the
  only way to show one ([Share link](https://nimbalyst.com/docs/session-management/share-link-to-a-session/)). Crew is
  not shared across a team (not documented; definitions sit in `nimbalyst-local/`).

## UI surfaces

- Crew (from source): a full-screen **Crew** panel with roster, desks, schedule tab and feed; roster statuses `idle`,
  `on-shift`, `sleeping`, `waiting-on-user`, `over-budget`, `paused`, `error`, with lines like "Sleeping until 18:30";
  unread counts; a one-click pause for the whole crew (`allPaused`)
  ([manifest.json](https://github.com/nimbalyst/nimbalyst/blob/main/packages/extensions/crew/manifest.json),
  [types.ts](https://github.com/nimbalyst/nimbalyst/blob/main/packages/extensions/crew/src/shared/types.ts)).
- Notification ladder (from source): `note` feed only, `flag` OS notification, `page` adds phone push; `maxLevel`
  caps it and quiet hours drop delivery to the feed without lowering the recorded level
  ([crewPolicy.ts](https://github.com/nimbalyst/nimbalyst/blob/main/packages/extensions/crew/src/backend/crewPolicy.ts)).
- Meta Agent: a delegated sessions panel that can be folded; children group under it on mobile
  ([changelog](https://github.com/nimbalyst/nimbalyst/blob/main/CHANGELOG.md)). Agent Teams: "Each teammate shows a
  distinct progress indicator in the transcript" ([Agent Teams](https://nimbalyst.com/docs/developer-features/agent-teams-and-super-loops/)).
- Tracker changes show as transcript widgets; a session sidebar lists linked tracker items
  ([AI integration](https://nimbalyst.com/docs/task-management/ai-integration/)).
- Mobile (iOS): start, resume and redirect sessions, answer approvals, queue prompts offline, voice, Lock Screen Live
  Activity "ranked by how long each one has been waiting on you"; push goes to the phone only when you are away from
  the desktop ([Mobile app](https://nimbalyst.com/docs/mobile/mobile-app/)).

## Safety

- Trust gate: "Projects must be explicitly trusted before the agent can do anything"; sensitive paths such as `~/.ssh`
  are always blocked; compound bash commands get one-time patterns only
  ([Permissions](https://nimbalyst.com/docs/open-safe-private-secure/permissions-and-safety/)).
- Tracker tools can be removed per project with **AI Agent Access** under Settings > Project > Trackers
  ([AI integration](https://nimbalyst.com/docs/task-management/ai-integration/)).
- Control over other sessions: a Meta Agent can answer a child's `permission_request`, `ask_user_question_request` or
  `exit_plan_mode_request` with `respond_to_prompt` (from source,
  [metaAgentServer.ts](https://github.com/nimbalyst/nimbalyst/blob/main/packages/electron/src/main/mcp/metaAgentServer.ts)).
  The docs do not say how this is bounded.
- Crew members may not push, publish or comment externally (directive text above); `crew_flag` and AskUserQuestion are
  their way to reach the user. Pausing a member or the whole crew is the kill switch (from source).
- Hosted Teams data is encrypted in transit and at rest with server-managed keys, "not zero-knowledge"; personal mobile
  sync is end-to-end encrypted ([Teams overview](https://nimbalyst.com/docs/team-collaboration/overview/)).
- PR or merge gates: not documented. **Auto-approve Commits** is a setting under Agent Features
  ([alpha features](https://nimbalyst.com/docs/setup-nimbalyst/alpha-features/)).

## Pricing

The local app and the local wiki are free ([open source page](https://nimbalyst.com/open-source/),
[Start in your coding agent](https://nimbalyst.com/docs/wiki/start-in-your-coding-agent/)). Teams is in beta:
"Organizations are free during beta and will require a paid Nimbalyst Teams subscription after launch"; prices are not
documented ([Teams overview](https://nimbalyst.com/docs/team-collaboration/overview/)).

## Notable ideas for Mainframe

- **Chapters instead of compaction** (Work flow, Memory): a persistent bot runs in a session that rolls at 70% context
  or 7 days and restarts from its `notes.md` plus recent journal, with the definition frozen per chapter and a visible
  "edit applies next chapter" marker. A clean answer to long-lived bot context.
- **Budgets and ladders as data** (Autonomy, UI surfaces): per-bot `tokensPerWeek` and `shiftsPerDay`, checked only at
  shift start, plus a crew-wide cap; a `note`/`flag`/`page` ladder capped by `maxLevel`, with quiet hours that keep the
  record but silence delivery. A direct user request bypasses both.
- **Wake coalescing** (Monitoring): finished child sessions wake their owner once per 10-minute window, and missed
  schedules collapse into one catch-up shift. Cheap protection against wake storms in a coordinator bot.
- **Attributed decision marks tied to code globs** (Memory): `{decided by on over}` on the sentence, pages linked to
  code with `paths` globs, capture that refuses to invent reasons and quotes the user, and recall that reads at most
  about five pages. A good model for project-bot memory that teammates can audit.
- **Hand-off shape as an explicit parameter** (Work flow): `isolated` / `besideCaller` / nested, plus `reporting` and
  `messageKind` with batched reports, keeps delegation chains flat and result routing explicit.
- **Avoid**: `respond_to_prompt` lets a coordinator answer a child's permission prompt with no documented bound
  (Safety); Mainframe should keep permission answers with the human.
