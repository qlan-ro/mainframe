# Agent of Empires: teams, collaboration, projects, artifacts and remote workers

Agent of Empires (AoE, CLI `aoe`) is a session manager for coding agents with a TUI, a CLI and a web dashboard, all
clients of one local daemon. MIT. It runs on the user's machine; CityHall, a separate MIT repo, is a self-hosted server
that runs one AoE per user for a team. Repos pinned at `096bf5e` (AoE) and `7b7bb0d` (CityHall). Round 1 (bots):
[../agent-of-empires.md](../agent-of-empires.md).

Link bases used below: AoE = `https://github.com/agent-of-empires/agent-of-empires/blob/096bf5e8f7129986a961efa17e58a6dcff1b4a59/`,
CityHall = `https://github.com/agent-of-empires/cityhall/blob/7b7bb0dbaa6782e05a8d4a0e9711f024fe9d31d7/`.

## Teams, spaces and workspaces

AoE itself is single-user; teams exist only through CityHall. See
[upstream/agent-of-empires/0002-single-user-daemon-multi-user-in-cityhall.md](../upstream/agent-of-empires/0002-single-user-daemon-multi-user-in-cityhall.md)
and [upstream/agent-of-empires/workspaces.md](../upstream/agent-of-empires/workspaces.md).

- **One daemon, one human.** "The Daemon never models several users. A factory runs one Daemon per user, orchestrated
  and authenticated by CityHall." Sessions carry no owner field and there is no human audit log in the daemon
  ([ADR 0002](https://github.com/agent-of-empires/agent-of-empires/blob/096bf5e8f7129986a961efa17e58a6dcff1b4a59/docs/adr/0002-single-user-daemon-multi-user-in-cityhall.md)).
- **Principals.** A request to the daemon acts as one of four principals: local owner (Unix socket), Device (passphrase
  login bound to a browser), Token holder, or Proxy (such as CityHall)
  ([ADR 0002](https://github.com/agent-of-empires/agent-of-empires/blob/096bf5e8f7129986a961efa17e58a6dcff1b4a59/docs/adr/0002-single-user-daemon-multi-user-in-cityhall.md),
  [CONTEXT.md](https://github.com/agent-of-empires/agent-of-empires/blob/096bf5e8f7129986a961efa17e58a6dcff1b4a59/CONTEXT.md)).
- **Profiles** are the local partition: "a named, isolated set of Sessions, Projects and setting overrides"
  ([CONTEXT.md](https://github.com/agent-of-empires/agent-of-empires/blob/096bf5e8f7129986a961efa17e58a6dcff1b4a59/CONTEXT.md)).
  They are per-context separation for one person, not membership.
- **CityHall unit: the workspace**, "one long-lived aoe instance per user, spawned and managed by CityHall"
  ([workspaces](https://github.com/agent-of-empires/cityhall/blob/7b7bb0dbaa6782e05a8d4a0e9711f024fe9d31d7/docs/workspaces.md)).
  There is no shared team workspace: each user gets their own.
- **Accounts and sign-in.** CityHall has user accounts, cookie sessions, a seeded `admin`, password reset, email invites,
  OIDC SSO (authorization code with PKCE) and optional self-signup with a domain allow-list
  ([README](https://github.com/agent-of-empires/cityhall/blob/7b7bb0dbaa6782e05a8d4a0e9711f024fe9d31d7/README.md),
  [configuration](https://github.com/agent-of-empires/cityhall/blob/7b7bb0dbaa6782e05a8d4a0e9711f024fe9d31d7/docs/configuration.md)).
  SSO can be made mandatory with `AUTH_PASSWORD_LOGIN=false`.
- **Roles.** A role is a set of permission keys: `users.*`, `roles.*`, `settings.*`, `workspaces.use`, `workspaces.read`,
  `workspaces.write`, `workspaces.activity`, `dashboard.read`; built-in `admin` (`*`) and `member`
  ([api](https://github.com/agent-of-empires/cityhall/blob/7b7bb0dbaa6782e05a8d4a0e9711f024fe9d31d7/docs/api.md)).
  `workspaces.full` picks the workspace mode
  ([workspaces](https://github.com/agent-of-empires/cityhall/blob/7b7bb0dbaa6782e05a8d4a0e9711f024fe9d31d7/docs/workspaces.md)).
- **Two workspace modes by role.** Full mode serves the whole dashboard, including terminal, diffs, worktrees and yolo.
  Composer mode (`aoe serve --cityhall`) offers only the message composer and structured view; terminal, diff, project
  management and advanced settings are hidden and refused server-side
  ([GLOSSARY](https://github.com/agent-of-empires/cityhall/blob/7b7bb0dbaa6782e05a8d4a0e9711f024fe9d31d7/GLOSSARY.md),
  [web-dashboard](https://github.com/agent-of-empires/agent-of-empires/blob/096bf5e8f7129986a961efa17e58a6dcff1b4a59/docs/guides/web-dashboard.md)).
  A role change applies at the next workspace start, not live.
- **Hosting.** AoE: local only, optionally exposed through a tunnel. CityHall: self-hosted single Rust binary, SQLite,
  Postgres or MySQL, Docker, Compose, Kubernetes or VPS
  ([README](https://github.com/agent-of-empires/cityhall/blob/7b7bb0dbaa6782e05a8d4a0e9711f024fe9d31d7/README.md)).
  No hosted cloud is documented.

## Collaborative work

There is no person-to-person collaboration inside AoE. What exists is one person on many devices, plus
CityHall admins handing workspaces to users.

- **Many clients, one session.** TUI, CLI and web dashboard all pilot the same daemon. ADR 0009 (proposed) has the
  daemon record which client is attached to which surface of a session. Many clients can watch a terminal, exactly one
  holds `live_send` (raw keys), and another client takes over explicitly, which drops the previous one to read-only.
  Approvals are brokered once by the daemon and "retract resolved approvals on every device". See
  [upstream/agent-of-empires/0009-daemon-served-surfaces.md](../upstream/agent-of-empires/0009-daemon-served-surfaces.md).
- **Read-only viewing.** `aoe serve --read-only` streams terminals but sends no input and hides triage actions
  ([terminal](https://github.com/agent-of-empires/agent-of-empires/blob/096bf5e8f7129986a961efa17e58a6dcff1b4a59/docs/guides/web/terminal.md)).
  It is a server-wide mode, not a per-viewer share.
- **Hand-off between people.** "Moving agents between users" belongs to CityHall and is open work (cityhall#99)
  ([ADR 0002](https://github.com/agent-of-empires/agent-of-empires/blob/096bf5e8f7129986a961efa17e58a6dcff1b4a59/docs/adr/0002-single-user-daemon-multi-user-in-cityhall.md)).
  Today an admin can set a user's agent credentials "which is how a workspace can be handed over ready to use"
  ([workspaces](https://github.com/agent-of-empires/cityhall/blob/7b7bb0dbaa6782e05a8d4a0e9711f024fe9d31d7/docs/workspaces.md)).
- **Admin visibility.** CityHall polls each running workspace's `GET /api/sessions` read-only every 10 seconds; an admin
  activity view is planned (cityhall#15)
  ([workspaces](https://github.com/agent-of-empires/cityhall/blob/7b7bb0dbaa6782e05a8d4a0e9711f024fe9d31d7/docs/workspaces.md),
  [ADR 0002](https://github.com/agent-of-empires/agent-of-empires/blob/096bf5e8f7129986a961efa17e58a6dcff1b4a59/docs/adr/0002-single-user-daemon-multi-user-in-cityhall.md)).
- **Review and comments.** Diff comments in the web dashboard are sent to the agent as one prompt; they are stored in the
  browser's `localStorage` per session and go stale when the range changes
  ([diff view](https://github.com/agent-of-empires/agent-of-empires/blob/096bf5e8f7129986a961efa17e58a6dcff1b4a59/docs/guides/diff-view.md)).
  Comments are for the agent, not for other people.
- **Fork.** A fork is a new session seeded from another session's agent conversation; the original is untouched
  ([session-resume](https://github.com/agent-of-empires/agent-of-empires/blob/096bf5e8f7129986a961efa17e58a6dcff1b4a59/docs/guides/session-resume.md)).
- **Attention and triage.** Sessions can be pinned, archived, snoozed, ignored or trashed; a Board lays sessions out in
  sticky Stage columns and rule-driven Signal columns, such as a pending approval
  ([CONTEXT.md](https://github.com/agent-of-empires/agent-of-empires/blob/096bf5e8f7129986a961efa17e58a6dcff1b4a59/CONTEXT.md)).
  Plugins publish suggested sessions, such as a PR that wants review; see
  [upstream/agent-of-empires/suggested-sessions.md](../upstream/agent-of-empires/suggested-sessions.md).
- **Notifications.** Web Push (VAPID) for Waiting, Idle, Error, approvals and questions, with a 60-second per-session
  cooldown; typing in the TUI suppresses pushes for 30 seconds on every device
  ([push](https://github.com/agent-of-empires/agent-of-empires/blob/096bf5e8f7129986a961efa17e58a6dcff1b4a59/docs/push-notifications.md)).
- **Conflicts.** File edits in the dashboard use an atomic exchange; a conflict keeps the draft and can leave a
  `.aoe-conflict` recovery file
  ([dashboard](https://github.com/agent-of-empires/agent-of-empires/blob/096bf5e8f7129986a961efa17e58a6dcff1b4a59/docs/guides/web/dashboard.md)).
- **Offline.** An installed dashboard with no connection shows the last copy it fetched and the last session list, with
  a Try again banner
  ([web-dashboard](https://github.com/agent-of-empires/agent-of-empires/blob/096bf5e8f7129986a961efa17e58a6dcff1b4a59/docs/guides/web-dashboard.md)).
  Presence is not documented.

## Projects

See [upstream/agent-of-empires/multi-repo-workspaces.md](../upstream/agent-of-empires/multi-repo-workspaces.md).

- **Project** = "a registered directory in the project registry, usually a Repository", with defaults such as base
  branch, smart rename, default agent, worktree, sandbox and MCP access level
  ([CONTEXT.md](https://github.com/agent-of-empires/agent-of-empires/blob/096bf5e8f7129986a961efa17e58a6dcff1b4a59/CONTEXT.md),
  [dashboard](https://github.com/agent-of-empires/agent-of-empires/blob/096bf5e8f7129986a961efa17e58a6dcff1b4a59/docs/guides/web/dashboard.md)).
  The registry is scoped global or per profile; pinning keeps an empty project visible.
- **Substrates.** A session runs local, in a worktree, in a multi-repo workspace, in a sandbox container, or as a scratch
  session with no project
  ([CONTEXT.md](https://github.com/agent-of-empires/agent-of-empires/blob/096bf5e8f7129986a961efa17e58a6dcff1b4a59/CONTEXT.md)).
- **Multi-repo workspaces**: one worktree per repo on a shared branch name, under one directory, driven by one agent. A
  repo can be added to a running session; the workspace uses the first repo's config, hooks and MCP servers only.
- **Worktrees** are created and cleaned up with the session, locked, moved to `.aoe-trash/` on trash and restored on
  restore
  ([worktrees](https://github.com/agent-of-empires/agent-of-empires/blob/096bf5e8f7129986a961efa17e58a6dcff1b4a59/docs/guides/worktrees.md)).
- **Shared repo config.** A repo can commit `.agent-of-empires/config.toml` "so team members share project defaults and
  lifecycle hooks". Each developer approves hook commands, and a repo cannot set keys that decide what AoE launches
  ([repo-config](https://github.com/agent-of-empires/agent-of-empires/blob/096bf5e8f7129986a961efa17e58a6dcff1b4a59/docs/guides/repo-config.md)).
- **Team project list (CityHall).** An admin keeps one config bundle (TOML) of settings, projects and HTTP MCP servers.
  Projects carry a git remote, not a path; each workspace clones them on start. Applying is idempotent and never touches
  uncommitted work. Git credentials are per user, composed into the bundle at fetch time
  ([workspaces](https://github.com/agent-of-empires/cityhall/blob/7b7bb0dbaa6782e05a8d4a0e9711f024fe9d31d7/docs/workspaces.md),
  [web-dashboard](https://github.com/agent-of-empires/agent-of-empires/blob/096bf5e8f7129986a961efa17e58a6dcff1b4a59/docs/guides/web-dashboard.md)).
  `default_instructions` in the bundle is added to the first message of structured sessions.
- No project home or overview screen is documented beyond the dashboard's landing page, sidebar groups and Board.
  Project knowledge or memory is not documented.

## Artifacts

No artifact concept. Outputs are the session's working directory, its diff and its transcript.

- The Files pane browses the session's working directory; Markdown renders with a Rendered/Raw toggle. Files outside the
  repo open only if the agent read or wrote them in that session
  ([diff view](https://github.com/agent-of-empires/agent-of-empires/blob/096bf5e8f7129986a961efa17e58a6dcff1b4a59/docs/guides/diff-view.md)).
- Text files up to 5 MB can be edited in the dashboard when enabled; files are unavailable in CityHall mode
  ([dashboard](https://github.com/agent-of-empires/agent-of-empires/blob/096bf5e8f7129986a961efa17e58a6dcff1b4a59/docs/guides/web/dashboard.md)).
- Sharing, publishing and versioning of outputs: Not documented. Pull requests happen outside AoE ("No per-repo PR
  tracking")
  ([multi-repo workspaces](https://github.com/agent-of-empires/agent-of-empires/blob/096bf5e8f7129986a961efa17e58a6dcff1b4a59/docs/guides/multi-repo-workspaces.md)).

## Remote workers and shared cloud

See [upstream/agent-of-empires/web-dashboard.md](../upstream/agent-of-empires/web-dashboard.md) (solo remote access) and
[upstream/agent-of-empires/workspaces.md](../upstream/agent-of-empires/workspaces.md) (CityHall).

Solo user:

- **Where agents run.** On the daemon's machine: tmux panes for terminal sessions, detached per-session workers for
  structured sessions, optionally in a per-session Docker, Podman or Apple Container sandbox. Sessions survive browser
  crashes and reconnects
  ([CONTEXT.md](https://github.com/agent-of-empires/agent-of-empires/blob/096bf5e8f7129986a961efa17e58a6dcff1b4a59/CONTEXT.md),
  [sandbox](https://github.com/agent-of-empires/agent-of-empires/blob/096bf5e8f7129986a961efa17e58a6dcff1b4a59/docs/guides/sandbox.md)).
  A custom agent can be an SSH wrapper such as `ssh -t lenovo claude`
  ([configuration](https://github.com/agent-of-empires/agent-of-empires/blob/096bf5e8f7129986a961efa17e58a6dcff1b4a59/docs/guides/configuration.md)).
- **Reaching it.** `aoe serve --remote` picks Tailscale Funnel, then a named Cloudflare tunnel, then a Cloudflare quick
  tunnel; `--tailnet` stays inside the tailnet; `--behind-proxy` sits behind a TLS reverse proxy. Plain HTTP from a
  non-loopback peer gets `426`.
- **Pairing and auth.** A 256-bit token in the URL becomes a cookie; remote mode prints a phone-pairing QR code. The token
  rotates every 4 hours in remote modes. Optional passphrase wall, passkeys, devices listed and revocable, step-up
  passphrase for settings that could plant code, and lockout after 5 failures.
- **Remote daemon.** A TUI or CLI on another machine targets a daemon with `--daemon-url` or `AOE_DAEMON_URL` plus a
  token or passphrase, and never falls back to local storage
  ([CLI reference](https://github.com/agent-of-empires/agent-of-empires/blob/096bf5e8f7129986a961efa17e58a6dcff1b4a59/docs/cli/reference.md)).
- **Sync.** Nothing is synced; clients read the daemon. Sandboxes get per-session agent stores; Claude sandboxes share one
  credential file because refresh tokens rotate
  ([sandbox](https://github.com/agent-of-empires/agent-of-empires/blob/096bf5e8f7129986a961efa17e58a6dcff1b4a59/docs/guides/sandbox.md)).

Team (CityHall):

- **One worker per user.** Each user's workspace is a Docker container, a Kubernetes Deployment plus PVC, or a bare
  process with its own `HOME` (development only). The whole `$HOME` persists: clones, worktrees, installed agents and
  their logins.
- **Lifecycle.** A request starts or resumes the workspace; it stops after 30 idle minutes (open WebSockets count as
  activity) and keeps its volume. Admins pin aoe versions per user or group, and destroy a workspace with its volume.
- **Reaching it.** A separate proxy listener authenticates with the CityHall session cookie and injects a per-workspace
  bearer that CityHall mints and stores encrypted. One origin serves every workspace, routed by cookie.
- **Credentials.** Users store their own git token or SSH key and a closed list of provider variables
  (`ANTHROPIC_API_KEY`, `CLAUDE_CODE_OAUTH_TOKEN`, `OPENAI_API_KEY` and others); admins can set them for a user. CityHall
  brokers no subscription login: in Full mode the user logs in from the workspace terminal.
- **Isolation.** Full mode gives a shell, so Docker refuses it (workspaces share a bridge network); Kubernetes allows it
  and relies on a shipped NetworkPolicy that needs an enforcing CNI.
- **Sharing.** There is no shared pool of workers and no worker shared by a team. Moving a session between users or
  devices is not documented. Billing and quotas: Not documented; the PVC is 20 Gi per workspace by default.

## Upstream docs copied

- `upstream/agent-of-empires/0002-single-user-daemon-multi-user-in-cityhall.md`: AoE
  `docs/adr/0002-single-user-daemon-multi-user-in-cityhall.md`, 33 lines. Teams, remote workers.
- `upstream/agent-of-empires/0009-daemon-served-surfaces.md`: AoE `docs/adr/0009-daemon-served-surfaces.md`, 51 lines.
  Collaborative work across clients and devices.
- `upstream/agent-of-empires/multi-repo-workspaces.md`: AoE `docs/guides/multi-repo-workspaces.md`, 134 lines. Projects.
- `upstream/agent-of-empires/web-dashboard.md`: AoE `docs/guides/web-dashboard.md`, 322 lines. Remote access, auth,
  CityHall client mode and config bundle.
- `upstream/agent-of-empires/mcp-control.md`: AoE `docs/guides/mcp-control.md`, 109 lines. Agent teams (round 1).
- `upstream/agent-of-empires/suggested-sessions.md`: AoE `docs/guides/suggested-sessions.md`, 172 lines. Agent
  suggestions and triage (round 1).
- `upstream/agent-of-empires/workspaces.md`: CityHall `docs/workspaces.md` at `7b7bb0d`, 815 lines. Teams, remote
  workers, projects (config bundle), credentials.
