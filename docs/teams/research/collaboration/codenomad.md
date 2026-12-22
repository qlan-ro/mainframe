# CodeNomad: teams, collaboration, projects, artifacts and remote workers

CodeNomad is a desktop, browser and mobile client for the OpenCode agent, with a Rust server
(`codenomad-rs`) that runs on the machine where projects and agents live. MIT licence. It is
self-hosted only: one host per person, reached locally, over HTTPS or through a relay tunnel. Repo
pinned at `65ac032`. Round 1 (Missions, playbooks, memory): [../codenomad.md](../codenomad.md).

## Teams, spaces and workspaces

There are no teams, organizations, accounts or roles. The unit of access is one backend host and the
devices paired with it.

- Sign-in: a local password (stored as a salted scrypt hash in `auth.json`) works only on the host's
  loopback listener. Every other device pairs
  ([security.md](https://github.com/NeuralNomadsAI/CodeNomad/blob/65ac032a4014922a222924f43e63b7bab776b7f8/docs/help/en/security.md#authentication)).
- Pairing is a five-minute, one-use link or QR code created on the host. A paired device can approve
  another device by typing a six-character approval code. Up to 32 devices; a device expires after
  30 days without use and the host can revoke it
  ([remote-control.md](https://github.com/NeuralNomadsAI/CodeNomad/blob/65ac032a4014922a222924f43e63b7bab776b7f8/docs/help/en/remote-control.md#paired-devices)).
- Invitations: `codenomad-rs pair --invite --name <label> [--days N]` creates a named, single-use
  invitation (default seven days, 1–30). `pair --invites` shows use; `--revoke-invite` with
  `--with-devices` also revokes the paired device
  ([remote-control.md](https://github.com/NeuralNomadsAI/CodeNomad/blob/65ac032a4014922a222924f43e63b7bab776b7f8/docs/help/en/remote-control.md#invite-someone)).
- No permission levels: "Pairing is powerful access, not a read-only sharing link". Paired devices
  use the same project, conversation, file and permission APIs as the host user
  ([remote-control.md](https://github.com/NeuralNomadsAI/CodeNomad/blob/65ac032a4014922a222924f43e63b7bab776b7f8/docs/help/en/remote-control.md#remote-surface)).
  Host-only actions: password changes, starting or stopping the tunnel, creating pairing links and
  revoking devices (same source).
- "CodeNomad is not a multi-tenant execution sandbox". Agents act with the host's permissions
  ([security.md](https://github.com/NeuralNomadsAI/CodeNomad/blob/65ac032a4014922a222924f43e63b7bab776b7f8/docs/help/en/security.md#host-boundary)).
- Administrator policy: `CODENOMAD_REMOTE_CONTROL=disabled` turns off the tunnel and all paired-device
  access; `CODENOMAD_LOCKED_HOST` pins the listening address
  ([remote-access.md](https://github.com/NeuralNomadsAI/CodeNomad/blob/65ac032a4014922a222924f43e63b7bab776b7f8/docs/help/en/remote-access.md#administrator-policy)).
- Desktop data profiles separate window state, drafts and preview storage, not sessions or
  credentials. "Do not use profile names as account-security isolation"
  ([desktop.md](https://github.com/NeuralNomadsAI/CodeNomad/blob/65ac032a4014922a222924f43e63b7bab776b7f8/docs/help/en/desktop.md#data-profiles)).

## Collaborative work

Collaboration is several devices (or people with paired devices) driving the same host. There is no
per-person identity in conversations.

- Shared state: OpenCode sessions and messages belong to the shared OpenCode service, so "another
  window can see the same conversation". Tabs, selection and layout belong to a window
  ([desktop.md](https://github.com/NeuralNomadsAI/CodeNomad/blob/65ac032a4014922a222924f43e63b7bab776b7f8/docs/help/en/desktop.md#windows-tabs)).
- Presence: in **Recent tabs**, a green **Open elsewhere** dot marks a project connection on the
  server outside this window
  ([projects.md](https://github.com/NeuralNomadsAI/CodeNomad/blob/65ac032a4014922a222924f43e63b7bab776b7f8/docs/help/en/projects.md#open-project)).
- Device hand-off: **Recent tabs** groups folders by the device that opened them. Selecting a paired
  phone shows its recent and last synced open tabs; opening one leaves it open on the phone
  ([remote-access.md](https://github.com/NeuralNomadsAI/CodeNomad/blob/65ac032a4014922a222924f43e63b7bab776b7f8/docs/help/en/remote-access.md#remote-project-tabs)).
- Favorites are shared by windows on the same backend for the same folder
  ([conversations.md](https://github.com/NeuralNomadsAI/CodeNomad/blob/65ac032a4014922a222924f43e63b7bab776b7f8/docs/help/en/conversations.md#favorites)).
- Approvals: questions, forms and permissions appear in an interruption dock on any client; paired
  clients use the same Mission controls
  ([missions.md](https://github.com/NeuralNomadsAI/CodeNomad/blob/65ac032a4014922a222924f43e63b7bab776b7f8/docs/help/en/missions.md#create)).
- Conflict handling: file saves check the file version and warn "File was modified by the agent.
  Overwrite agent's changes?"
  ([files.md](https://github.com/NeuralNomadsAI/CodeNomad/blob/65ac032a4014922a222924f43e63b7bab776b7f8/docs/help/en/files.md#edit-save)).
  Agent edits to settings "check the last-read value and preserve intervening human edits"
  ([missions.md](https://github.com/NeuralNomadsAI/CodeNomad/blob/65ac032a4014922a222924f43e63b7bab776b7f8/docs/help/en/missions.md#saved-briefs)).
  Reconnects never resend a send, answer or delete automatically
  ([server.md](https://github.com/NeuralNomadsAI/CodeNomad/blob/65ac032a4014922a222924f43e63b7bab776b7f8/docs/help/en/server.md#events)).
- Notifications: on-screen, history or system per kind, plus an app-icon status badge (round 1).
- Comments: only **Comment mode** in a web preview, which appends a note about a selected page
  element to the conversation draft
  ([browser-sidecars.md](https://github.com/NeuralNomadsAI/CodeNomad/blob/65ac032a4014922a222924f43e63b7bab776b7f8/docs/help/en/browser-sidecars.md#signins-automation)).
- Session sharing links, read-only viewers, assignment and reviews between people: not documented.
- Offline: the mobile apps and browser have "No local backend ... or offline workspace"
  ([mobile.md](https://github.com/NeuralNomadsAI/CodeNomad/blob/65ac032a4014922a222924f43e63b7bab776b7f8/docs/help/en/mobile.md#limits)).

## Projects

See [upstream/codenomad/projects.md](../upstream/codenomad/projects.md).

- A project is a tab connected to a folder on the backend computer. Several tabs can open the same
  folder; closing a tab does not stop sessions, which live in OpenCode
  ([projects.md](https://github.com/NeuralNomadsAI/CodeNomad/blob/65ac032a4014922a222924f43e63b7bab776b7f8/docs/help/en/projects.md#close-stop)).
- Ways in: browse a folder, **Recent tabs** (last 200), **Clone repository**, or a **Temporary tab**
  (a managed empty folder you later **Keep**, **Discard** or **Keep as project**)
  ([projects.md](https://github.com/NeuralNomadsAI/CodeNomad/blob/65ac032a4014922a222924f43e63b7bab776b7f8/docs/help/en/projects.md#temporary-workspaces)).
- Git is optional: without it, conversations and file browsing still work in "directory-only mode"
  ([projects.md](https://github.com/NeuralNomadsAI/CodeNomad/blob/65ac032a4014922a222924f43e63b7bab776b7f8/docs/help/en/projects.md#initialize-git)).
- Worktrees live under `.codenomad/worktrees`. The composer's worktree selector moves a parent
  conversation and all its descendants as one family; deleting a worktree moves those families back
  to the root checkout first
  ([projects.md](https://github.com/NeuralNomadsAI/CodeNomad/blob/65ac032a4014922a222924f43e63b7bab776b7f8/docs/help/en/projects.md#select-create-worktree),
  [WORKTREE_SESSION_PLACEMENT.md](https://github.com/NeuralNomadsAI/CodeNomad/blob/65ac032a4014922a222924f43e63b7bab776b7f8/dev-docs/WORKTREE_SESSION_PLACEMENT.md)).
- What a project holds: Missions (stored per project in OpenCode's plugin KV store), project-scoped
  plugins and MCP, and project memory keyed by the normalized Git remote, so worktrees share it
  (round 1;
  [integrations.md](https://github.com/NeuralNomadsAI/CodeNomad/blob/65ac032a4014922a222924f43e63b7bab776b7f8/docs/help/en/integrations.md#plugins)).
- Full-history search covers a project's directory tree and its worktrees
  ([history.md](https://github.com/NeuralNomadsAI/CodeNomad/blob/65ac032a4014922a222924f43e63b7bab776b7f8/docs/help/en/history.md#full-history-search)).
- Multi-repo projects and a project home or overview screen: not documented. The Missions tab is the
  closest overview of project work
  ([missions.md](https://github.com/NeuralNomadsAI/CodeNomad/blob/65ac032a4014922a222924f43e63b7bab776b7f8/docs/help/en/missions.md#tracking)).

## Artifacts

There is no artifact store. Agent output is files in the checkout plus Mission reports.

- The **Files** panel browses a checkout, shows changes and commit history, and edits files with an
  explicit **Save**. `.md`, `.mmd` (Mermaid) and `.html` files have rendered previews; HTML previews
  stay offline and load no sibling files
  ([files.md](https://github.com/NeuralNomadsAI/CodeNomad/blob/65ac032a4014922a222924f43e63b7bab776b7f8/docs/help/en/files.md#browse-workspace)).
- Versioning is Git: stage, unstage and commit from the panel
  ([files.md](https://github.com/NeuralNomadsAI/CodeNomad/blob/65ac032a4014922a222924f43e63b7bab776b7f8/docs/help/en/files.md#stage-commit)).
- Mission reports: each task result is recorded as a report, and the coordinator ends with a final
  report (delivered, remaining, needs your decision), read in the central reader
  ([playbooks.md](https://github.com/NeuralNomadsAI/CodeNomad/blob/65ac032a4014922a222924f43e63b7bab776b7f8/docs/help/en/playbooks.md#briefings)).
- Web previews: per-session embedded browser whose URL, viewport and history (32 URLs) persist with
  the session; agents can drive it
  ([browser-sidecars.md](https://github.com/NeuralNomadsAI/CodeNomad/blob/65ac032a4014922a222924f43e63b7bab776b7f8/docs/help/en/browser-sidecars.md#session-browser)).
- Panel extensions, including a **Design** panel from the `CodeNomad-Panels` catalogue
  ([README](https://github.com/NeuralNomadsAI/CodeNomad/blob/65ac032a4014922a222924f43e63b7bab776b7f8/README.md#what-makes-codenomad-20-different)).
  What the Design panel stores: not documented in this repo.
- Publishing, share links and artifact version history outside Git: not documented.

## Remote workers and shared cloud

See [upstream/codenomad/remote-control.md](../upstream/codenomad/remote-control.md),
[upstream/codenomad/remote-access.md](../upstream/codenomad/remote-access.md) and
[upstream/codenomad/mobile.md](../upstream/codenomad/mobile.md).

- Where agents run: always on the backend host, in the shared OpenCode service. "Browser and mobile
  access do not move execution off the host"
  ([server.md](https://github.com/NeuralNomadsAI/CodeNomad/blob/65ac032a4014922a222924f43e63b7bab776b7f8/docs/help/en/server.md)).
  The host can be the desktop app's embedded backend or a standalone `codenomad-rs serve` on any
  machine, installable as a user service.
- Multi-backend: one window can hold local projects and projects on "any number of paired remote
  servers" in tabs
  ([README](https://github.com/NeuralNomadsAI/CodeNomad/blob/65ac032a4014922a222924f43e63b7bab776b7f8/README.md#what-makes-codenomad-20-different)).
- Reaching a host, five paths: same-machine loopback, LAN or VPN over HTTPS, a reverse proxy, the
  Remote Control tunnel, or a saved SSH server that forwards to the destination's loopback listener
  with key authentication
  ([remote-access.md](https://github.com/NeuralNomadsAI/CodeNomad/blob/65ac032a4014922a222924f43e63b7bab776b7f8/docs/help/en/remote-access.md#access-paths)).
- Relay: Remote Control uses OpenTunnel. TLS ends in the CodeNomad backend, so the relay "forwards
  ciphertext"; it sees hostnames, timing and sizes. `CODENOMAD_REMOTE_CONTROL_API` points at a
  self-hosted OpenTunnel
  ([remote-control.md](https://github.com/NeuralNomadsAI/CodeNomad/blob/65ac032a4014922a222924f43e63b7bab776b7f8/docs/help/en/remote-control.md#relay-privacy)).
- Direct HTTPS pairing pins the generated certificate's fingerprint from the pairing link; the host
  generates its own CA
  ([remote-access.md](https://github.com/NeuralNomadsAI/CodeNomad/blob/65ac032a4014922a222924f43e63b7bab776b7f8/docs/help/en/remote-access.md#generated-certificates)).
- Saved-server relay: a paired client can use and manage servers saved on its host, through the
  host's `/api/backends/` routes, gated by `ui.settings.multiBackend`
  ([REMOTE_CONTROL.md](https://github.com/NeuralNomadsAI/CodeNomad/blob/65ac032a4014922a222924f43e63b7bab776b7f8/dev-docs/REMOTE_CONTROL.md#saved-profile-relay)).
  Memory and **Tidy up** are unavailable through that relay
  ([AGENT_MEMORY.md](https://github.com/NeuralNomadsAI/CodeNomad/blob/65ac032a4014922a222924f43e63b7bab776b7f8/dev-docs/AGENT_MEMORY.md)).
- Who can use a host: whoever holds a paired device. No team pool or scheduling across hosts.
- What syncs: nothing is copied between hosts. Repos, credentials and sessions stay on the host;
  OpenCode owns conversation storage and provider connections
  ([server.md](https://github.com/NeuralNomadsAI/CodeNomad/blob/65ac032a4014922a222924f43e63b7bab776b7f8/docs/help/en/server.md#storage)).
  Per-device recent and open tabs sync to the host so other devices can see them (above).
- Offline and lifetime: closing a browser does not stop the host. Quitting the desktop app takes
  Remote Control offline; a standalone server keeps it up
  ([remote-control.md](https://github.com/NeuralNomadsAI/CodeNomad/blob/65ac032a4014922a222924f43e63b7bab776b7f8/docs/help/en/remote-control.md#lifetime)).
  Missions and armed schedules keep running in OpenCode with CodeNomad closed
  ([missions.md](https://github.com/NeuralNomadsAI/CodeNomad/blob/65ac032a4014922a222924f43e63b7bab776b7f8/docs/help/en/missions.md#lifetime)).
- Clients: desktop, WebAssembly browser (installable as a home-screen shortcut), Android APK and a
  sideloaded iOS IPA, all as clients of a host
  ([mobile.md](https://github.com/NeuralNomadsAI/CodeNomad/blob/65ac032a4014922a222924f43e63b7bab776b7f8/docs/help/en/mobile.md)).
- Cloud sandboxes, containers, hosted runners, billing or quotas: not documented. The README notes
  provider quota-reset retry and account rotation (round 1).

## Upstream docs copied

- `upstream/codenomad/projects.md` — `docs/help/en/projects.md`, 106 lines. Projects (tabs, temporary
  workspaces, worktrees, Git optional), remote tab restore.
- `upstream/codenomad/remote-control.md` — `docs/help/en/remote-control.md`, 120 lines. Remote
  workers (tunnel, pairing, device approval, lifetime, relay privacy), teams (invitations, device
  limits, revocation).
- `upstream/codenomad/remote-access.md` — `docs/help/en/remote-access.md`, 142 lines. Remote workers
  (direct HTTPS, reverse proxy, TLS, saved SSH servers, remote project tabs), device hand-off.
- `upstream/codenomad/security.md` — `docs/help/en/security.md`, 80 lines. Teams (sign-in methods,
  sessions, host boundary).
- `upstream/codenomad/mobile.md` — `docs/help/en/mobile.md`, 66 lines. Remote workers (mobile and
  browser clients, capability limits, offline).
- `upstream/codenomad/missions.md` — `docs/help/en/missions.md`, 190 lines. Agent teams (round 1
  topic): Missions, scheduling, lifetime.
- `upstream/codenomad/playbooks.md` — `docs/help/en/playbooks.md`, 240 lines. Agent teams (round 1
  topic): coordinator, roles, sub-missions, reports.
