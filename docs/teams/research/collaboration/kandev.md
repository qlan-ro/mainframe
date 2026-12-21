# Kandev: teams, collaboration, projects, artifacts and remote workers

Kandev is a self-hosted workbench for coding agents from kdlbs: a Go server with a web UI, a desktop app and a phone
web app. It is AGPL-3.0 and runs locally or on your own server, "not tied to any cloud" ([README](https://github.com/kdlbs/kandev/blob/cefc9d1d64fd75d8352c917ff4d56b8b310c07b7/README.md)). Repo pinned at
`cefc9d1`. Round 1 covered its bots: [../kandev.md](../kandev.md).

## Teams, spaces and workspaces

**Units of organisation.** Four layers, of which only the workspace is always present:

- **Workspace.** The main scope. It holds repositories, workflows, tasks, integrations and defaults (executor, agent
  profile, task prefix, Kanban workflow) ([tasks-and-workflows.md](https://github.com/kdlbs/kandev/blob/cefc9d1d64fd75d8352c917ff4d56b8b310c07b7/docs/public/tasks-and-workflows.md#understand-the-model)).
  A team usually has one or two ([team-access.md](https://github.com/kdlbs/kandev/blob/cefc9d1d64fd75d8352c917ff4d56b8b310c07b7/docs/public/team-access.md#building-the-tree)).
- **Organization unit** (experimental). A tree of units that holds child units, workspaces and members. Membership in a
  unit reaches every workspace below it, including later ones. Each person has a personal unit that takes no members;
  it replaces the old private flag ([team-access.md](https://github.com/kdlbs/kandev/blob/cefc9d1d64fd75d8352c917ff4d56b8b310c07b7/docs/public/team-access.md)).
- **Organization** (experimental, off in every profile). A tenant identifier above users. One person belongs to exactly
  one organization; there is no switcher. It is not yet a hard boundary: install-wide backup, storage and feature
  toggles are still reachable by org admins, and WebSocket notification fan-out can fail open
  ([organizations.md](https://github.com/kdlbs/kandev/blob/cefc9d1d64fd75d8352c917ff4d56b8b310c07b7/docs/public/organizations.md#current-limits)).
- **Instance.** One server; executors and agent profiles are instance-wide shared configuration unless marked private
  ([authentication.md](https://github.com/kdlbs/kandev/blob/cefc9d1d64fd75d8352c917ff4d56b8b310c07b7/docs/public/authentication.md#what-is-isolated)).

**Sign-in and accounts.**

- Authentication is off by default: Kandev ships as a single-user local tool. With it off, every reachable client gets
  one synthetic administrator identity ([authentication.md](https://github.com/kdlbs/kandev/blob/cefc9d1d64fd75d8352c917ff4d56b8b310c07b7/docs/public/authentication.md),
  [mobile-remote-access.md](https://github.com/kdlbs/kandev/blob/cefc9d1d64fd75d8352c917ff4d56b8b310c07b7/docs/public/mobile-remote-access.md#choose-an-access-boundary)).
- With it on: email and password, 30-day sliding browser sessions, personal access tokens (`kandev_pat_…`) for scripts
  and external MCP clients, and workspace-scoped external agent tokens (`kandev_agent_…`) for `/api/v1/external`.
  Local accounts only; OIDC/SSO is "later" ([authentication.md](https://github.com/kdlbs/kandev/blob/cefc9d1d64fd75d8352c917ff4d56b8b310c07b7/docs/public/authentication.md),
  [external-agent-access.md](https://github.com/kdlbs/kandev/blob/cefc9d1d64fd75d8352c917ff4d56b8b310c07b7/docs/public/external-agent-access.md)).
- Invitations are tokenized links shared out of band (optional pinned email, role, single use, 7-day default expiry);
  no email server. Admins can also create accounts directly
  ([authentication.md](https://github.com/kdlbs/kandev/blob/cefc9d1d64fd75d8352c917ff4d56b8b310c07b7/docs/public/authentication.md#users-and-invites)).

**Roles and permissions.**

- Org roles: `admin` (manages users and shared configuration, but is "a management role, not a reach role"), `member`,
  `guest` (only explicitly shared workspaces).
- Workspace roles: `owner`, `maintainer`, `collaborator`, `viewer`. The highest role from a unit or a direct row
  applies. A viewer reads board and transcripts only; terminal and shell access is a separate permission from prompting
  an agent ([team-access.md](https://github.com/kdlbs/kandev/blob/cefc9d1d64fd75d8352c917ff4d56b8b310c07b7/docs/public/team-access.md#roles)).
- Fixed scopes such as `workspace.read`, `task.write`, `session.prompt`, `session.control`, `session.exec`,
  `secret.manage`, `member.manage`; no custom roles
  ([team-access.md](https://github.com/kdlbs/kandev/blob/cefc9d1d64fd75d8352c917ff4d56b8b310c07b7/docs/public/team-access.md#permission-reference)).
- Every workspace has one accountable owner; ownership transfers with **Make owner**. Shared credentials, MCP
  definitions, membership, relocation and deletion stay with the owner
  ([team-access.md](https://github.com/kdlbs/kandev/blob/cefc9d1d64fd75d8352c917ff4d56b8b310c07b7/docs/public/team-access.md#what-stays-with-the-owner)).
- Secrets come in personal, workspace **Shared** (use policy: owner only, or owner and collaborators) and **Org**
  (admins only, whole org, or selected workspaces) kinds. "Use implies read access" is stated in the UI before sharing
  ([team-access.md](https://github.com/kdlbs/kandev/blob/cefc9d1d64fd75d8352c917ff4d56b8b310c07b7/docs/public/team-access.md#shared-secrets)).

**Isolation limits.** All users share one OS user's filesystem tree (`~/.kandev`) and agent CLI logins. The docs say
to run separate instances or OS users for hard isolation
([authentication.md](https://github.com/kdlbs/kandev/blob/cefc9d1d64fd75d8352c917ff4d56b8b310c07b7/docs/public/authentication.md#limitations)).

**Upgrade path.** Turning on auth assigns existing data to the first admin. Turning on team access moves owned
workspaces into the owner's personal unit, so "an upgrade never widens access"
([team-access.md](https://github.com/kdlbs/kandev/blob/cefc9d1d64fd75d8352c917ff4d56b8b310c07b7/docs/public/team-access.md#upgrading-an-existing-server)).

## Collaborative work

- **Sharing a board.** Moving a workspace into a unit shares it; it "simply appears" for members, with no invitation or
  acceptance step ([team-access.md](https://github.com/kdlbs/kandev/blob/cefc9d1d64fd75d8352c917ff4d56b8b310c07b7/docs/public/team-access.md#what-a-colleague-sees)).
- **Live viewing and takeover.** Members can open a colleague's task, read the agent conversation, test the preview
  and take it over. "Takeover is reassign plus continue": no lock, no session torn down. Message attribution comes from
  the authenticated session (same source).
- **Assignment.** A task has two independent assignees: the agent that runs it and the person who owns it. Human
  assignment is advisory; anyone with `task.write` can reassign. The server refuses to assign someone who cannot reach
  the workspace ([team-access.md](https://github.com/kdlbs/kandev/blob/cefc9d1d64fd75d8352c917ff4d56b8b310c07b7/docs/public/team-access.md#assigning-a-task-to-a-person)).
- **Conflicts.** Two people prompting the same session are "serialized, not blocked": messages queue in arrival order
  and both are attributed. Kandev deliberately does not lock a session to one human
  ([team-access.md](https://github.com/kdlbs/kandev/blob/cefc9d1d64fd75d8352c917ff4d56b8b310c07b7/docs/public/team-access.md#current-limits)).
- **Presence.** None: "no cursors, typing indicators, or 'who else is viewing' markers" (same source).
- **Comments and review.**
  - Diff review: line and whole-file comments, collected and sent to the agent with **Fix comments**. Pending comments
    live only in the browser's `sessionStorage` and do not sync to other people. Reviewed state is per session and
    resets when the file's diff hash changes
    ([sessions-and-review.md](https://github.com/kdlbs/kandev/blob/cefc9d1d64fd75d8352c917ff4d56b8b310c07b7/docs/public/sessions-and-review.md#review-a-diff)).
  - Plan comments: select plan text, comment, then send it to a session or run it in plan mode
    ([tasks-and-workflows.md](https://github.com/kdlbs/kandev/blob/cefc9d1d64fd75d8352c917ff4d56b8b310c07b7/docs/public/tasks-and-workflows.md#use-the-task-plan)).
  - Office tasks (experimental) have durable task comments that can wake the relevant agent. Reviewer and approver
    seats are agents only; "human users have no workflow approval or request-changes buttons"
    ([office-tasks.md](https://github.com/kdlbs/kandev/blob/cefc9d1d64fd75d8352c917ff4d56b8b310c07b7/docs/public/office-tasks.md#work-through-review-and-approval)).
- **Sharing a session outside Kandev.** **Share** publishes a redacted snapshot as a secret GitHub Gist rendered
  through `gist.githack.com`. Unlisted, not access-controlled; revocation deletes the Gist
  ([sessions-and-review.md](https://github.com/kdlbs/kandev/blob/cefc9d1d64fd75d8352c917ff4d56b8b310c07b7/docs/public/sessions-and-review.md#share-a-session)).
- **Notifications.** Web Push per device, with selectable events (agent questions, permission requests, failed
  sessions, finished turns). A push is suppressed when a focused window already shows the task
  ([mobile-remote-access.md](https://github.com/kdlbs/kandev/blob/cefc9d1d64fd75d8352c917ff4d56b8b310c07b7/docs/public/mobile-remote-access.md#receive-push-notifications)). Notification
  providers are shared configuration managed by org admins
  ([team-access.md](https://github.com/kdlbs/kandev/blob/cefc9d1d64fd75d8352c917ff4d56b8b310c07b7/docs/public/team-access.md#roles)).
- **Hand-off between workspaces.** A task moves to another workspace with its history, plan, sessions, repositories
  and PRs, even mid-turn, but only when both workspaces have the same owner and matching step settings
  ([tasks-and-workflows.md](https://github.com/kdlbs/kandev/blob/cefc9d1d64fd75d8352c917ff4d56b8b310c07b7/docs/public/tasks-and-workflows.md#move-a-task-to-another-workspace)). Office agents can
  hand work to a different workspace as a new delivery task with provenance in both
  ([cross-workspace-task-handoff](https://github.com/kdlbs/kandev/blob/cefc9d1d64fd75d8352c917ff4d56b8b310c07b7/docs/specs/cross-workspace-task-handoff/README.md)).
- **Shared process.** Workflows and saved prompts can be synced from a GitHub or GitLab directory, so changes go
  through PR review ([workflow-sync.md](https://github.com/kdlbs/kandev/blob/cefc9d1d64fd75d8352c917ff4d56b8b310c07b7/docs/public/workflow-sync.md),
  [prompt-sync.md](https://github.com/kdlbs/kandev/blob/cefc9d1d64fd75d8352c917ff4d56b8b310c07b7/docs/public/prompt-sync.md)). Repository sets are shared by everyone who can see the workspace
  ([tasks-and-workflows.md](https://github.com/kdlbs/kandev/blob/cefc9d1d64fd75d8352c917ff4d56b8b310c07b7/docs/public/tasks-and-workflows.md#repository-sets)).
- **Offline.** No offline client mode is documented. The offline budget below covers agents losing the server, not
  people.

## Projects

Kandev has no single "project" object. Three things play that role:

- **Workspace.** The everyday container for repositories, workflows, tasks and defaults (see above). Workspaces can be
  cloned: settings, repository configuration, repository sets, workflows and GitHub queries copy; tasks, sessions,
  members and secrets do not ([tasks-and-workflows.md](https://github.com/kdlbs/kandev/blob/cefc9d1d64fd75d8352c917ff4d56b8b310c07b7/docs/public/tasks-and-workflows.md#clone-a-workspace)).
- **Agent Project** (feature toggle). Inside a workspace, it "keeps one coordinator conversation, its worker tasks, and
  shared context together". It has one or more repositories with a primary one, a coordinator profile and economy and
  frontier worker profiles. Workers each get their own checkout and submit reports that a human accepts or sends back.
  Shared context is a Markdown folder with `index.md` and `notes.md`, stored under `<home>/agent-projects/` and not in
  database backups ([tasks-and-workflows.md](https://github.com/kdlbs/kandev/blob/cefc9d1d64fd75d8352c917ff4d56b8b310c07b7/docs/public/tasks-and-workflows.md#create-an-agent-project)).
- **Office project** (experimental). A label on Office tasks that lists repository sources (local paths or Git URLs)
  and executor settings. Root tasks without an explicit repository inherit the project's sources at creation; later
  edits don't change existing tasks ([office-tasks.md](https://github.com/kdlbs/kandev/blob/cefc9d1d64fd75d8352c917ff4d56b8b310c07b7/docs/public/office-tasks.md#create-a-project-and-connect-repositories)).
  Office projects, agents, skills and routines can be synced from a Git repository
  ([office-config-sync.md](https://github.com/kdlbs/kandev/blob/cefc9d1d64fd75d8352c917ff4d56b8b310c07b7/docs/public/office-config-sync.md)).

**Repositories and worktrees.**

- A task can attach several repositories (each with base and optional checkout branch) and live local folders. The
  Worktree executor creates one worktree per repository. With several repositories, the agent starts in a parent folder
  with the repositories as siblings ([executors.md](https://github.com/kdlbs/kandev/blob/cefc9d1d64fd75d8352c917ff4d56b8b310c07b7/docs/public/executors.md#worktree),
  [tasks-and-workflows.md](https://github.com/kdlbs/kandev/blob/cefc9d1d64fd75d8352c917ff4d56b8b310c07b7/docs/public/tasks-and-workflows.md#multiple-repositories)).
- Sources can be added to an idle task later; batches are atomic
  ([executors.md](https://github.com/kdlbs/kandev/blob/cefc9d1d64fd75d8352c917ff4d56b8b310c07b7/docs/public/executors.md#workspace-sources)).

**Overview screens.** An opt-in **Integrated control** view lists workspaces, coordinators and each coordinator's
current conversation across workspaces without switching the active workspace
([use-kandev.md](https://github.com/kdlbs/kandev/blob/cefc9d1d64fd75d8352c917ff4d56b8b310c07b7/docs/public/use-kandev.md#browse-coordinator-conversations-across-workspaces)). Office adds a
dashboard and inbox (see round 1).

## Artifacts

- **Task plan.** Each regular task has one shared, editable Markdown plan with revision history (preview, compare,
  restore as a new revision). Agents read and write it through task MCP tools; human edits are visible to the next
  agent ([tasks-and-workflows.md](https://github.com/kdlbs/kandev/blob/cefc9d1d64fd75d8352c917ff4d56b8b310c07b7/docs/public/tasks-and-workflows.md#use-the-task-plan)).
- **Office task documents** (experimental). Several named Markdown documents per task, with revision history
  ([office-tasks.md](https://github.com/kdlbs/kandev/blob/cefc9d1d64fd75d8352c917ff4d56b8b310c07b7/docs/public/office-tasks.md#keep-deliverables-in-documents)).
- **Walkthroughs.** An agent publishes a step-by-step code walkthrough with per-step comments; replacing it updates its
  timestamp ([sessions-and-review.md](https://github.com/kdlbs/kandev/blob/cefc9d1d64fd75d8352c917ff4d56b8b310c07b7/docs/public/sessions-and-review.md#generate-a-walkthrough)).
- **Worker reports.** Accepting an Agent Project worker report saves its summary and artifact references in project
  history ([tasks-and-workflows.md](https://github.com/kdlbs/kandev/blob/cefc9d1d64fd75d8352c917ff4d56b8b310c07b7/docs/public/tasks-and-workflows.md#review-a-worker-report)).
- **Canvases** (experimental, on by default). An agent builds a packaged static web app for a task:
  - It starts bound to the task (up to 10 per task). Only a user can promote it to workspace navigation; promotion
    shows every data read and write, event subscription and external HTTPS origin, and rejects a stale review.
  - Every release is immutable. Kandev keeps the active release, one prior release and one pending release. A release
    that asks for more access stays pending until a user approves it. Rollback is available.
  - Editing goes through a Quick Chat bound to that canvas. A stale edit cannot replace a newer release.
  - An agent "cannot promote, demote, grant permissions, approve a release, archive, restore, roll back, or remove a
    canvas".
  - Limits: 100 canvases per workspace, 2 GiB per workspace, 10 GiB per installation.
  - Sharing is a downloadable `.tar.gz` bundle or source ZIP. Recipients install it as an independent canvas from a
    file, an HTTPS link or a registry; the official registry is admitted by PR.
  ([canvases.md](https://github.com/kdlbs/kandev/blob/cefc9d1d64fd75d8352c917ff4d56b8b310c07b7/docs/public/canvases.md))
- **Storage.** Canvas metadata and grants live in the database. Release artifacts live in `plugins/webapps/` under the
  Kandev home and must be backed up with the database
  ([operations.md](https://github.com/kdlbs/kandev/blob/cefc9d1d64fd75d8352c917ff4d56b8b310c07b7/docs/public/operations.md#canvas-artifacts-and-recovery)).
- **Publishing outside Kandev.** Session snapshots go to a secret Gist (see Collaborative work). Code leaves through
  commits and PRs ([sessions-and-review.md](https://github.com/kdlbs/kandev/blob/cefc9d1d64fd75d8352c917ff4d56b8b310c07b7/docs/public/sessions-and-review.md#commit-and-open-a-change-request)).

## Remote workers and shared cloud

**Topology.** One Kandev server is the control plane. Every client (browser, phone, desktop app) talks to that origin;
the server routes each task to an executor
([mobile-remote-access.md](https://github.com/kdlbs/kandev/blob/cefc9d1d64fd75d8352c917ff4d56b8b310c07b7/docs/public/mobile-remote-access.md#how-a-phone-request-reaches-an-agent)). The desktop
app runs its own server bound to `127.0.0.1` ([desktop-app.md](https://github.com/kdlbs/kandev/blob/cefc9d1d64fd75d8352c917ff4d56b8b310c07b7/docs/public/desktop-app.md#startup-and-local-security)).
The README states the goal as "a single control plane: offload execution to servers, orchestrate from anywhere,
including your phone" ([README](https://github.com/kdlbs/kandev/blob/cefc9d1d64fd75d8352c917ff4d56b8b310c07b7/README.md)).

**Where agents run.** Executors, each with reusable profiles
([executors.md](https://github.com/kdlbs/kandev/blob/cefc9d1d64fd75d8352c917ff4d56b8b310c07b7/docs/public/executors.md#current-support)):

| Executor | Runs in |
|---|---|
| Worktree (default), Local | The Kandev host |
| Local Docker | A container on the host |
| Remote Docker | A container on a remote daemon, reached over SSH; writes nothing to the remote filesystem |
| SSH | A task folder on a remote host (Linux, macOS, Windows x64) |
| Kubernetes | One Pod or Agent Sandbox per task; a paused Sandbox keeps its workspace without a Pod |
| Sprites.dev | A provider cloud sandbox |
| Plugin remote | Compute from an installed provider plugin that reports retention (`persistent`, `bounded`, `ephemeral`, `unknown`) |

**Registration and pairing.**

- Remote hosts are not paired agents. Kandev uploads a platform-matched `agentctl` helper (over SFTP for SSH), starts
  it in the task directory and forwards its port to local loopback. Helpers are downloaded from GitHub releases on
  first use and digest-checked ([executors.md](https://github.com/kdlbs/kandev/blob/cefc9d1d64fd75d8352c917ff4d56b8b310c07b7/docs/public/executors.md#ssh),
  [executors.md](https://github.com/kdlbs/kandev/blob/cefc9d1d64fd75d8352c917ff4d56b8b310c07b7/docs/public/executors.md#stable-remote-helpers)).
- SSH connections are managed by administrators: Ed25519 identities encrypted with the master key, explicit host-key
  trust, an optional single bastion hop, and a **Test executor** check. A background poller reports reachability every
  60 s but never blocks a launch ([ssh-connection-manager.md](https://github.com/kdlbs/kandev/blob/cefc9d1d64fd75d8352c917ff4d56b8b310c07b7/docs/public/ssh-connection-manager.md),
  [executors.md](https://github.com/kdlbs/kandev/blob/cefc9d1d64fd75d8352c917ff4d56b8b310c07b7/docs/public/executors.md#reachability)).
- Kubernetes, Remote Docker and Sprites profiles are admin-created; members can select and use them
  ([executors.md](https://github.com/kdlbs/kandev/blob/cefc9d1d64fd75d8352c917ff4d56b8b310c07b7/docs/public/executors.md#kubernetes)).

**Who can use a worker.** Executors and profiles are shared across the instance by default. An owner can mark an
executor or profile **Only me**; a private executor restricts every profile below it. Sharing a workspace never grants
use of someone else's private compute: history stays readable, but start, resume, prompt and shell check executor
eligibility ([executors.md](https://github.com/kdlbs/kandev/blob/cefc9d1d64fd75d8352c917ff4d56b8b310c07b7/docs/public/executors.md#private-executors-and-profiles),
[team-access.md](https://github.com/kdlbs/kandev/blob/cefc9d1d64fd75d8352c917ff4d56b8b310c07b7/docs/public/team-access.md#private-compute-on-a-shared-board)). Admins can disable executor types
instance-wide ([executors.md](https://github.com/kdlbs/kandev/blob/cefc9d1d64fd75d8352c917ff4d56b8b310c07b7/docs/public/executors.md#restrict-executor-availability)).

**What syncs.**

- Repositories: remote executors clone the origin. Local uncommitted changes and unpushed commits are not copied
  ([tasks-and-workflows.md](https://github.com/kdlbs/kandev/blob/cefc9d1d64fd75d8352c917ff4d56b8b310c07b7/docs/public/tasks-and-workflows.md#multiple-repositories)).
- Credentials: each remote profile picks **Kandev managed** (copy auth files, resolve stored secrets, or run an auth
  script) or **Use remote host credentials** ([executors.md](https://github.com/kdlbs/kandev/blob/cefc9d1d64fd75d8352c917ff4d56b8b310c07b7/docs/public/executors.md#remote-credentials)).
  Workspace-provided profile inputs let one profile use a different secret per workspace
  ([team-access.md](https://github.com/kdlbs/kandev/blob/cefc9d1d64fd75d8352c917ff4d56b8b310c07b7/docs/public/team-access.md#workspace-provided-profile-credentials)).
- Session state: durable delivery records in executor storage let Kandev replay output after an `agentctl`
  replacement or backend restart ([executors.md](https://github.com/kdlbs/kandev/blob/cefc9d1d64fd75d8352c917ff4d56b8b310c07b7/docs/public/executors.md#agent-lifetime-and-reconnect)).

**Disconnection.** Remote agents keep running when the Kandev server stops. On return it reconnects and replays saved
output without re-sending a prompt. Agent tool calls to Kandev wait up to an "offline budget" (15 min default,
1 to 1440 per profile); after that the turn is cancelled and a "paused" notice is recorded
([executors.md](https://github.com/kdlbs/kandev/blob/cefc9d1d64fd75d8352c917ff4d56b8b310c07b7/docs/public/executors.md#offline-budget)). Local agents stop with Kandev unless the "Agent survival
across backend restart" toggle is on (same source).

**Devices and network access.** No relay service. A phone reaches the server through Tailscale Serve, Cloudflare
Tunnel with Access, or a private VPN. Authentication is required for multiple people
([mobile-remote-access.md](https://github.com/kdlbs/kandev/blob/cefc9d1d64fd75d8352c917ff4d56b8b310c07b7/docs/public/mobile-remote-access.md)). Sessions don't move between devices because they
live on the server; any client opens the same task.

**Self-hosting.** Native binary (Homebrew, Scoop, npm), desktop app, Docker, a user or system service, or an
experimental single-replica Kubernetes deployment ([README](https://github.com/kdlbs/kandev/blob/cefc9d1d64fd75d8352c917ff4d56b8b310c07b7/README.md),
[run-as-a-service.md](https://github.com/kdlbs/kandev/blob/cefc9d1d64fd75d8352c917ff4d56b8b310c07b7/docs/public/run-as-a-service.md), [k8s.md](https://github.com/kdlbs/kandev/blob/cefc9d1d64fd75d8352c917ff4d56b8b310c07b7/docs/public/k8s.md)). The multi-tenancy spec
names a future hosted deployment as the reason the organization boundary must be real
([multi-tenancy spec](https://github.com/kdlbs/kandev/blob/cefc9d1d64fd75d8352c917ff4d56b8b310c07b7/docs/specs/multi-tenancy/spec.md)).

**Billing and quotas.** Not documented for Kandev itself. Organizations have no per-organization billing, quotas or
metering; suspension is the only lever ([organizations.md](https://github.com/kdlbs/kandev/blob/cefc9d1d64fd75d8352c917ff4d56b8b310c07b7/docs/public/organizations.md#current-limits)).

## Upstream docs copied

None: Kandev is licensed AGPL-3.0 (confirmed in `LICENSE` at the pinned SHA), so nothing is copied. The docs used are
linked above at the pinned commit; the most relevant are `docs/public/team-access.md`, `authentication.md`,
`organizations.md`, `executors.md`, `canvases.md` and `mobile-remote-access.md`.
