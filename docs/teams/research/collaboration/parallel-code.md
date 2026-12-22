# Parallel Code: teams, collaboration, projects, artifacts and remote workers

Parallel Code is a single-user Electron desktop app (macOS, Linux) that runs terminal coding agents side by side, each
task in its own git worktree, with a phone UI and an Android app. It is MIT-licensed, has no account and "no server of
its own"; everything runs on the user's computer. Repo pinned at `54181d0`. Bot content (Project chat, orchestration
over MCP) is in round 1: [../parallel-code.md](../parallel-code.md).

## Teams, spaces and workspaces

- No team, workspace, membership or roles. "MIT licensed, no account, no extra subscription. Parallel Code has no
  server of its own" ([README](https://github.com/johannesjo/parallel-code/blob/54181d055b4caacce8bf6610fc6bebd2acbc9d88/README.md)).
- Sharing is an explicit non-goal of the projects work: "Sharing projects, memory or the library with other people"
  ([projects-plan.md](https://github.com/johannesjo/parallel-code/blob/54181d055b4caacce8bf6610fc6bebd2acbc9d88/docs/projects-plan.md)).
- Sign-in is each agent CLI's own: "Each runs as its own CLI, with your own login and plan"
  ([README](https://github.com/johannesjo/parallel-code/blob/54181d055b4caacce8bf6610fc6bebd2acbc9d88/README.md)).
- Multi-device means one desktop plus phones: up to eight paired phones per desktop
  ([PRIVACY.md](https://github.com/johannesjo/parallel-code/blob/54181d055b4caacce8bf6610fc6bebd2acbc9d88/PRIVACY.md)).

## Collaborative work

There is no human-to-human collaboration. What exists is collaboration between the user, agents and devices:

- **Phone access, two levels**: the URL token is read-only (agent list, recent terminal output, notes, diffs, merge
  checks). Acting needs pairing with a 6-digit code, which mints a separate token; a paired phone can type into agents,
  answer, interrupt, edit notes, create, close and merge tasks, and hand a task to a cloud session
  ([PRIVACY.md](https://github.com/johannesjo/parallel-code/blob/54181d055b4caacce8bf6610fc6bebd2acbc9d88/PRIVACY.md)).
  See [upstream/parallel-code/phone.md](../upstream/parallel-code/phone.md).
- **Notifications**: Web Push or Android notifications when a task needs input; they carry only the task name and id
  ([phone.md](https://github.com/johannesjo/parallel-code/blob/54181d055b4caacce8bf6610fc6bebd2acbc9d88/docs/phone.md)).
- **Review**: inline diff comments sent back to the agent, guided change tours, and confidence ratings from a separate
  reviewer model, "so the task's agent never rates its own work"
  ([features.md](https://github.com/johannesjo/parallel-code/blob/54181d055b4caacce8bf6610fc6bebd2acbc9d88/docs/features.md)).
- **Hand-off between agents**: **Second opinion** sends selected context to another agent session
  ([agent-handoff-plan.md](https://github.com/johannesjo/parallel-code/blob/54181d055b4caacce8bf6610fc6bebd2acbc9d88/docs/agent-handoff-plan.md));
  **Hand to Project chat** gives an existing task to the project coordinator; a fresh Project chat starts from a
  handover note written by the previous one ([kanban.md](https://github.com/johannesjo/parallel-code/blob/54181d055b4caacce8bf6610fc6bebd2acbc9d88/docs/kanban.md)).
- **Conflict handling between parallel tasks**: **Overlap hints** in the Finish dialog show which other open tasks
  merging this one would newly break, using `git merge-tree` without touching worktrees
  ([projects-plan.md](https://github.com/johannesjo/parallel-code/blob/54181d055b4caacce8bf6610fc6bebd2acbc9d88/docs/projects-plan.md)).
  In document workspaces, a proposal whose base is no longer HEAD is stale and acceptance refuses it
  ([document-workspaces.md](https://github.com/johannesjo/parallel-code/blob/54181d055b4caacce8bf6610fc6bebd2acbc9d88/docs/document-workspaces.md)).
- **Offline**: messages to Project chat are "kept on your computer while Project chat is not running"
  ([phone.md](https://github.com/johannesjo/parallel-code/blob/54181d055b4caacce8bf6610fc6bebd2acbc9d88/docs/phone.md)).
  Phones need to reach the desktop; nothing works through a hosted service.
- Presence and assignment to people: Not documented.

## Projects

See [upstream/parallel-code/projects-plan.md](../upstream/parallel-code/projects-plan.md) and
[upstream/parallel-code/kanban.md](../upstream/parallel-code/kanban.md). Key facts:

- A project is a local folder, usually a git repository; folders without git and direct mode on the main branch are
  supported ([features.md](https://github.com/johannesjo/parallel-code/blob/54181d055b4caacce8bf6610fc6bebd2acbc9d88/docs/features.md)).
  Two project types: **Code** and experimental **Documents**
  ([document-workspaces.md](https://github.com/johannesjo/parallel-code/blob/54181d055b4caacce8bf6610fc6bebd2acbc9d88/docs/document-workspaces.md)).
- Tasks are the unit of work: each gets a branch and worktree, optionally a Docker container. Project settings hold
  worktree setup, teardown, suspend and resume scripts, which ignored files to symlink or copy, run commands and a
  block of 10 ports per task. These live "in app state, not the repository, so opening a clone never runs its
  commands" ([features.md](https://github.com/johannesjo/parallel-code/blob/54181d055b4caacce8bf6610fc6bebd2acbc9d88/docs/features.md)).
- **Project page**: opens on an **Overview** tab (open tasks grouped as the Board groups them, memory proposals waiting,
  each schedule's next or missed run, latest finished tasks), beside History, Memory and Schedules, with Plan and
  GitHub issues one click away ([projects-plan.md](https://github.com/johannesjo/parallel-code/blob/54181d055b4caacce8bf6610fc6bebd2acbc9d88/docs/projects-plan.md)).
- **Plan**: a Kanban board kept as `KANBAN.md` in the project root, Obsidian-compatible; cards start tasks and follow
  them ([kanban.md](https://github.com/johannesjo/parallel-code/blob/54181d055b4caacce8bf6610fc6bebd2acbc9d88/docs/kanban.md)).
- **Project memory**: entries of kind decision, constraint or fact, with status proposed, active, superseded or
  archived, optional file citations and a staleness check against the base branch. Agents only propose; the user
  accepts. Active entries are appended to every new task's first prompt. Memory, library and schedules are stored in
  app data, not the repository ([projects-plan.md](https://github.com/johannesjo/parallel-code/blob/54181d055b4caacce8bf6610fc6bebd2acbc9d88/docs/projects-plan.md)).
- **Copy as guidance** moves a durable memory entry into `AGENTS.md` or `CLAUDE.md` by the user's hand; the app never
  writes those files (same source).
- **Scheduled runs**: presets (daily, weekdays, weekly, every N hours, once) that start a task, with a confirmation of
  agent, permissions and prompt, missed-run tracking and **Close if nothing changed** (same source).
- Removing a project keeps its memory and library unless the user ticks **Also delete memory and library**; re-adding
  the same path reattaches them (same source).
- Nesting and multiple repositories per project: Not documented.

## Artifacts

- **Library**: when a task closes or merges, one snapshot is kept: name, prompts, branch, PR link, outcome, agent,
  confidence rating, latest plan, agent tour, completion report and loose ends. It is searchable on the History tab,
  and agents can read it with `library_search` and `library_read` (read-only)
  ([projects-plan.md](https://github.com/johannesjo/parallel-code/blob/54181d055b4caacce8bf6610fc6bebd2acbc9d88/docs/projects-plan.md)).
- **Per-task outputs**: plans, notes, a live Markdown canvas, a mind map, the agent's reasoning graph, task cards
  published through `card_publish`, saved `.tour.md` tours, PR description drafts and loose ends
  ([features.md](https://github.com/johannesjo/parallel-code/blob/54181d055b4caacce8bf6610fc6bebd2acbc9d88/docs/features.md)).
- **Document workspaces** (experimental): a document project is a git repository of Markdown or HTML documents.
  Agents return proposals in their own worktrees from the same base; the user compares and accepts one, which lands as
  one squashed commit. History lists versions with **Save version**, restore and **Undo this change**; comments are
  attached to passages. HTML pages run scripts in a sandbox that reaches only files beside the page. See
  [upstream/parallel-code/document-workspaces.md](../upstream/parallel-code/document-workspaces.md).
- A document opened from a code repository becomes a **quick edit**: a private copy in its own repository under app
  data, synced both ways every 700 ms; on a clash the original wins and the copy is saved as a `.conflict-<time>` file
  (same source).
- Publishing or sharing artifacts with other people: Not documented (sharing is a non-goal).

## Remote workers and shared cloud

- **Where agents run**: local subprocesses, or a local Docker container per task built from the project's
  `.parallel-code/Dockerfile`. "Docker mode is not a security boundary"
  ([PRIVACY.md](https://github.com/johannesjo/parallel-code/blob/54181d055b4caacce8bf6610fc6bebd2acbc9d88/PRIVACY.md)).
  The README says it "is not for agents that keep working in the cloud while your laptop is off"
  ([README](https://github.com/johannesjo/parallel-code/blob/54181d055b4caacce8bf6610fc6bebd2acbc9d88/README.md)).
  Remote machines over SSH: Not documented.
- **Cloud hand-off**: **Continue in cloud** (desktop or paired phone) starts a claude.ai cloud session from the task's
  branch with `claude --cloud=<prompt>`, optionally after a work-in-progress commit and push; the local agent keeps
  running ([android/README.md](https://github.com/johannesjo/parallel-code/blob/54181d055b4caacce8bf6610fc6bebd2acbc9d88/android/README.md),
  [claude-cloud.ts](https://github.com/johannesjo/parallel-code/blob/54181d055b4caacce8bf6610fc6bebd2acbc9d88/src/lib/claude-cloud.ts)).
  The same file sends `/remote-control <task name>` to expose a Claude Code session on claude.ai. Claude Code only.
- **How the UI reaches the desktop**: the desktop runs an HTTP and WebSocket listener on all interfaces; phones reach it
  on the same Wi-Fi or through Tailscale. Traffic is unencrypted HTTP with the token in the URL; HTTPS needs the user's
  own proxy such as Tailscale Serve. "No traffic is routed through infrastructure operated by the Parallel Code
  project" ([PRIVACY.md](https://github.com/johannesjo/parallel-code/blob/54181d055b4caacce8bf6610fc6bebd2acbc9d88/PRIVACY.md),
  [phone.md](https://github.com/johannesjo/parallel-code/blob/54181d055b4caacce8bf6610fc6bebd2acbc9d88/docs/phone.md)).
- **Auth**: a fresh bearer token each time Remote Access starts; pairing with a 6-digit code mints a per-phone token,
  stored on the desktop as a hash; turning Remote Access off forgets every paired phone (PRIVACY.md).
- **Who shares**: one user. **What syncs**: nothing; the phone reads live state from the desktop. **Billing**: none.
  **Self-hosting**: not applicable; there is no server.

## Upstream docs copied

- `upstream/parallel-code/projects-plan.md` — `docs/projects-plan.md`, 613 lines. Projects (project page, memory,
  schedules, storage), artifacts (Library), collaboration (overlap hints), the Project chat coordinator.
- `upstream/parallel-code/kanban.md` — `docs/kanban.md`, 313 lines. Projects (`KANBAN.md` plan), Project chat,
  hand-over to Project chat, phone use. Summarized in round 1.
- `upstream/parallel-code/phone.md` — `docs/phone.md`, 35 lines. Remote access (phone, Tailscale, push), collaboration
  across devices.
- `upstream/parallel-code/document-workspaces.md` — `docs/document-workspaces.md`, 579 lines. Projects (document
  project type), artifacts (versions, proposals, comments, HTML pages), conflict handling.
- `upstream/parallel-code/agent-coordination-plan.md` — `docs/agent-coordination-plan.md`, 249 lines. Agent-to-agent
  coordination, completion reports and reviews. Summarized in round 1.
- `upstream/parallel-code/agent-consult-plan.md` — `docs/agent-consult-plan.md`, 184 lines. Agents consulting other
  agents. Summarized in round 1.
- `upstream/parallel-code/agent-handoff-plan.md` — `docs/agent-handoff-plan.md`, 107 lines. Second opinion and hand-off
  between agent sessions. Summarized in round 1.

Not copied: `docs/features.md` (a feature list, summarized above), `PRIVACY.md` (a privacy policy; its remote-access
facts are summarized above), `docs/custom-agents.md` (agent CLI setup).
