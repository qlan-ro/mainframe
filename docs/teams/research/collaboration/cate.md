# Cate: teams, collaboration, projects, artifacts and remote workers

Cate is a desktop app (Electron, plus an iOS client) that puts coding agents, terminals, editors and browsers for one
project on an infinite zoomable canvas. MIT licence. Each workspace runs its own daemon on the machine that holds the
files; other devices pair to it directly or through a relay Cate hosts. Repo pinned at `bf56e4c`. Round 1 skipped
Cate because it has no bot concept.

Sources: [README](https://github.com/0-AI-UG/cate/blob/bf56e4c0dd1c6aeff84834572b38d12c17cb0db7/README.md),
[docs/architecture.md](https://github.com/0-AI-UG/cate/blob/bf56e4c0dd1c6aeff84834572b38d12c17cb0db7/docs/architecture.md)
(copied as [upstream/cate/architecture.md](../upstream/cate/architecture.md)),
[plan.md](https://github.com/0-AI-UG/cate/blob/bf56e4c0dd1c6aeff84834572b38d12c17cb0db7/plan.md)
(copied as [upstream/cate/plan.md](../upstream/cate/plan.md)).

## Teams, spaces and workspaces

See [upstream/cate/architecture.md](../upstream/cate/architecture.md), sections 1, 7.5 to 7.7, 12.5 and 13.

- The unit is the **workspace**: one root folder with its worktrees, panels and layout, served by one daemon. Settings,
  credentials, browser data, skills, trust and pairings all belong to the workspace; nothing is shared between
  workspaces (architecture, decisions D1, D5, D6).
- No accounts, teams or roles. "Every client is the same to the runtime. No roles, no per-client permissions" (D3). A
  workspace "is shared only with trusted people, so every participant has full access". Per-person state and
  permissions are "left for later" (architecture intro).
- Membership is a list of paired **devices** (`devices.json`). The Share dialog sets who can join (this machine, same
  network, anywhere), creates a one-time QR code or typed pairing code, and lists devices with revoke. Creating the code
  requires the person to acknowledge "that whoever joins can use this computer as them" (7.7, 12.5).
- Every network connection uses a Noise XX handshake with pinned X25519 keys; unknown keys are refused. Removing a
  device drops its connections on every transport (7.6).
- Trust is one decision per workspace: until trusted, no process runs. "The first client to open an untrusted workspace
  asks; one person's answer applies to everyone" (9.2).
- Sign-in: none for local and paired use. Agent CLIs keep their own logins (architecture section 5). The unbuilt cloud
  plan adds Cate account login, organizations and workspace members ([plan.md](../upstream/cate/plan.md), "Control
  plane").

## Collaborative work

See [upstream/cate/architecture.md](../upstream/cate/architecture.md), sections 9.1, 13 and 10.4.

- Several people and phones work in one live workspace. "Because the application is in the runtime, that is a second
  client connecting" (architecture intro). Joining never clones the repository onto the joining device (13.1).
- Shared state: the document (panels, windows, canvases, relations, worktrees) is shared; viewport, zoom, active tab and
  selection are per client (9.1).
- Concurrency: the runtime is the only writer and orders everything. Document ops and settings are last write wins;
  file saves carry a base hash and fail with `conflict` when stale. In terminals "every viewer types into one PTY"; in
  editors one Yjs buffer per file merges concurrent typing (13.3).
- Presence: a non-persisted `presence` capability lists connected clients, the panel each views and focuses, and
  whether each has the person's attention; the desktop shows avatars on the sidebar row (9.1).
- Undo is per client, over that client's own confirmed document ops (13.6).
- Notifications: agent-needs-input and permission events go to every client and, through Cate Connect, as sealed pushes
  to paired devices (7.9, 10.4). The sidebar's Threads list shows agents waiting on the person across open workspaces
  (12.5).
- No comments, reviews between people, assignment or hand-off. Not documented.
- Offline: a workspace whose connection drops is covered with its state and fix; clients reconnect and resend
  unconfirmed ops (7.10, 13.4). No offline editing documented.

## Projects

- A workspace is "a project (a root path) with its worktrees, panels and layout" (architecture section 2). Opening a
  folder makes it a workspace with nothing to configure ([README](https://github.com/0-AI-UG/cate/blob/bf56e4c0dd1c6aeff84834572b38d12c17cb0db7/README.md)).
- Workspaces never nest: a daemon whose root contains or sits inside a live runtime's root refuses to open (7.3).
- Worktrees: naming a task creates a branch and worktree from a local branch, remote branch or open PR; checkouts live
  under `.cate/worktrees/` and panels carry the worktree's colour (README; architecture 9.5).
- What it holds: workspace data lives outside the repo in `~/.cate/workspaces/<runtimeId>/` (document, settings,
  secrets, devices, trust, agent state, browser data). The repo's `.cate/` holds only `skills.json`, `tmp/` and
  `worktrees/`, so a cloned repo cannot ship trust or credentials (7.2).
- Skills are installed per workspace into each agent's directories, with a manifest in `.cate/skills.json` (9.6).
- One repository per workspace. No tasks, memory or project home screen documented; the canvas is the home.

## Artifacts

- No artifact model. Outputs are ordinary files in the checkout, shown in panels: Monaco editors, browsers, Review
  panels of recorded agent edits, and PDF, image and Markdown viewers (README; architecture 11.3).
- Connected editors share a working file with an agent. An untitled editor connected to an agent's terminal gets a
  persistent `.cate/tmp/<document-id>.md` draft, autosaved after 300 ms; submitting a prompt flushes connected editors
  first. See [upstream/cate/connected-editors.md](../upstream/cate/connected-editors.md).
- Agent edits are recorded per checkout in `agents/changes/` and matched against git to attribute commits (10.3).
- No versioning beyond git, no publishing or sharing outside the workspace. Not documented.

## Remote workers and shared cloud

See [upstream/cate/architecture.md](../upstream/cate/architecture.md), sections 7.1 to 7.10, and
[upstream/cate/plan.md](../upstream/cate/plan.md) for the unbuilt cloud.

- Agents always run in the workspace's daemon on the machine that holds the files: local, an SSH host or a WSL distro.
  "Terminals, git and agents run where the files are" (README).
- SSH/WSL: the desktop runs system `ssh` or `wsl.exe`, streams the runtime tarball over the connection if the machine
  lacks it, and bridges the local socket over stdio. "SSH (or the Windows user) is the trust boundary; nothing listens
  and nothing pairs" (7.1).
- Headless share: `cate serve [path] [--connect]` starts the runtime on any machine, trusts the workspace, enables
  network access and prints a pairing code (7.1).
- Transports: same-network WebSocket with mDNS, or **Cate Connect**, a hosted service for signalling, STUN and TURN.
  Clients and runtimes talk over WebRTC data channels that prefer a direct path; the relay forwards only Noise
  ciphertext, so a compromised relay "can deny service but cannot read or inject anything" (7.5, 7.6).
- Who shares: everyone with a paired device on that workspace. No team pools or worker registry.
- Lifetime: workspace setting `keepRunningWhile` (`agents`, `commands`, `clients`, `always`) decides whether the
  runtime keeps running and keeps the machine awake after clients leave. A paired device cannot start a stopped
  workspace (7.4).
- Sessions don't move between devices; they stay in the runtime and every device attaches. Terminals resume with
  scrollback and agents resume their conversation after restarts (README; 10.3).
- Updates: client and runtime must share a compatibility version; an older runtime is updated through `runtime.update`
  and asks first when shared or busy (7.10).
- Planned, not built: **Cate Cloud**, one EBS-backed EC2 instance per paid cloud workspace, reached through a regional
  gateway over an outbound mTLS runner connection; GitHub App repo access; user secrets delivered from the desktop into
  tmpfs; private port previews; per-second metering billed through Stripe; organizations and workspace members. "Team
  co-editing" is listed as out of scope for v1 ([plan.md](../upstream/cate/plan.md)).
- Self-hosting: the daemon runs anywhere; Cate Connect "lives in its own repository" (7.7). Self-hosting that service is
  not documented.

## Upstream docs copied

- `upstream/cate/architecture.md` — `docs/architecture.md`, 1,346 lines. Teams (devices, pairing, trust),
  collaboration (presence, concurrency, several clients), projects (workspace, worktrees, data layout), remote workers
  (daemon, transports, Cate Connect, lifetime).
- `upstream/cate/plan.md` — `plan.md`, 655 lines. Remote workers and shared cloud: the planned Cate Cloud on EC2,
  billing, credentials, port previews.
- `upstream/cate/connected-editors.md` — `docs/connected-editors.md`, 35 lines. Artifacts and collaboration: editor
  drafts shared with agents, autosave and conflicts.
