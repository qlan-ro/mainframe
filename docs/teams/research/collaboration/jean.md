# Jean: teams, collaboration, projects, artifacts and remote workers

Jean is a desktop app and a headless Linux server (`jean-server`) that run coding-agent CLIs in parallel, one git
worktree per task. Apache-2.0. Everything is self-hosted: one person's desktop, plus any number of their own servers,
reached from the desktop, a browser or a phone app. Repo pinned at `7e70a26`. Round 1 (bots): [../jean.md](../jean.md).

## Teams, spaces and workspaces

- No team, organisation or user model. Jean "works with CLI authentication you've already configured, rather than
  inventing a separate hosted account model" ([local-first and security](https://jean.build/docs/about/local-first-and-security)).
  Jean "is not a hosted coding agent service" ([what is Jean](https://jean.build/docs/about/what-is-jean)).
- The access unit is one Jean instance guarded by one token. Token auth is on by default; the token goes in the URL
  (`?token=`) or a bearer header ([headless server](https://github.com/coollabsio/jean/blob/7e70a2685e2424f69a813b781ebd73e6aab38580/docs/headless-server.md)).
  No accounts or roles are described; anyone holding the token reaches the same instance
  ([web access and headless](https://jean.build/docs/manage/web-access-and-headless)).
- Workspaces in the sidebar are grouped by server: "Projects from Local and every enabled remote appear together in one
  sidebar, grouped by server" ([README](https://github.com/coollabsio/jean/blob/7e70a2685e2424f69a813b781ebd73e6aab38580/README.md)).
- Multi-device: desktop, browser (Web Access) and a phone app for iPhone, iPad and Android prototype, which "shows the
  same page as the desktop app, with all machines on it"
  ([mobile app](https://github.com/coollabsio/jean/blob/7e70a2685e2424f69a813b781ebd73e6aab38580/docs/developer/mobile-app.md)).
- The site addresses "teams and solo developers" but documents no team feature
  ([what is Jean](https://jean.build/docs/about/what-is-jean)).

## Collaborative work

Not documented as a feature. What exists is several clients of one person attached to one instance:

- One host, many clients. Events go "to the desktop page and to every WebSocket client", with replay buffers for
  reconnecting clients ([server architecture](https://github.com/coollabsio/jean/blob/7e70a2685e2424f69a813b781ebd73e6aab38580/docs/developer/server-architecture.md)).
  Navigation state is stored per client in `ui-clients/<client>.json`
  ([data persistence](https://github.com/coollabsio/jean/blob/7e70a2685e2424f69a813b781ebd73e6aab38580/docs/developer/data-persistence.md)).
- Conflicts: server-owned preference writes "include the current preference revision so concurrent changes fail
  instead of being overwritten" ([server architecture](https://github.com/coollabsio/jean/blob/7e70a2685e2424f69a813b781ebd73e6aab38580/docs/developer/server-architecture.md)).
  Saving preferences emits a cache invalidation so other clients refetch
  ([data persistence](https://github.com/coollabsio/jean/blob/7e70a2685e2424f69a813b781ebd73e6aab38580/docs/developer/data-persistence.md)).
- Presence and notifications: the phone reports presence every 30 s while visible; a server does not push to an
  active device. Desktop clients report activity at most once a minute, and a phone with `away_minutes` set gets no
  push while the user is at a computer. Kinds `finished`, `plan_ready`, `failed`, `needs_input` can be muted per device
  ([push notifications](https://github.com/coollabsio/jean/blob/7e70a2685e2424f69a813b781ebd73e6aab38580/docs/developer/push-notifications.md),
  [mobile app](https://github.com/coollabsio/jean/blob/7e70a2685e2424f69a813b781ebd73e6aab38580/docs/developer/mobile-app.md)).
- Sharing with other people happens through the repo: `jean.json` prompts and commands are "Shared with everyone who
  uses the repository", but cannot pick a backend, model or execution mode
  ([magic prompts](https://github.com/coollabsio/jean/blob/7e70a2685e2424f69a813b781ebd73e6aab38580/docs/magic-prompts.md)).
- Review: AI code review "stores findings you can revisit in the Review panel"; PR Comments loads inline GitHub
  review comments to handle one by one ([magic commands](https://jean.build/docs/workflows/magic-commands)). Diff
  viewer has line comments ([README](https://github.com/coollabsio/jean/blob/7e70a2685e2424f69a813b781ebd73e6aab38580/README.md)).
- Session references: one session can be attached to another as an MCP pointer; it "never embeds the message history:
  the agent fetches what it needs through Jean MCP" (from source:
  [savedcontexts.go](https://github.com/coollabsio/jean/blob/7e70a2685e2424f69a813b781ebd73e6aab38580/internal/projects/savedcontexts.go)).
- Assignment, comments between people and hand-off to another person: not documented.
- Offline: the phone app reconnects each machine's WebSocket when it returns from the background; browser Web Access
  blocks input until a test command gets a reply, then reloads if it fails
  ([mobile app](https://github.com/coollabsio/jean/blob/7e70a2685e2424f69a813b781ebd73e6aab38580/docs/developer/mobile-app.md),
  [server architecture](https://github.com/coollabsio/jean/blob/7e70a2685e2424f69a813b781ebd73e6aab38580/docs/developer/server-architecture.md)).
  No offline editing.

## Projects

- Hierarchy: Folder, Project, then a Base session or Worktrees, each with session tabs. A project "is the repository
  Jean can act on" ([projects, worktrees and sessions](https://jean.build/docs/core-concepts/projects-worktrees-and-sessions)).
- A project stores defaults for backend and provider, worktree directory, MCP servers, a custom system prompt, Linear
  settings and linked projects (same page). The registry is `projects.json` with three rotating backups
  ([data persistence](https://github.com/coollabsio/jean/blob/7e70a2685e2424f69a813b781ebd73e6aab38580/docs/developer/data-persistence.md)).
- Repo-level config `jean.json`: setup, teardown and run scripts, magic prompts, custom commands, port hosts
  ([magic prompts](https://github.com/coollabsio/jean/blob/7e70a2685e2424f69a813b781ebd73e6aab38580/docs/magic-prompts.md),
  [headless server](https://github.com/coollabsio/jean/blob/7e70a2685e2424f69a813b781ebd73e6aab38580/docs/headless-server.md)).
  Settings layer: project settings (this machine only) over `jean.json` over global settings.
- Worktrees record branch, path, setup-script result, PR link, origin (issue, PR, security, Linear, Mr. Robot),
  labels, cached git/PR status and archive state. Sessions can be forked into a new worktree with chat history
  ([projects, worktrees and sessions](https://jean.build/docs/core-concepts/projects-worktrees-and-sessions)).
- Multiple repos: linked projects give sessions read access to the linked repos' directories (Claude `--add-dir`) and
  a prompt to read their `CLAUDE.md`, `AGENTS.md` or `docs/`. Links are symmetric; writes stay in the active
  worktree ([project linking](https://jean.build/docs/core-concepts/project-linking)).
- Same repo on several servers: "Copies of one repository on several servers match by their git origin." **Clone to
  <server>** clones it where missing ([README](https://github.com/coollabsio/jean/blob/7e70a2685e2424f69a813b781ebd73e6aab38580/README.md)).
- Project home: the **project canvas** shows worktrees and session cards grouped by status (awaiting input, planning,
  running, review-ready), git and PR status, and filter tabs for Issues, PRs, Mr. Robot and pinned labels
  ([project canvas and chat](https://jean.build/docs/workflows/project-canvas-and-chat)). A cross-project GitHub
  dashboard aggregates issues, PRs and workflows ([GitHub, Linear and reviews](https://jean.build/docs/workflows/github-linear-and-reviews)).
- Automation workspace: Mr. Robot worktrees (`origin == auto_fix`) are hidden from normal lists and live in their own
  view; see [upstream/jean/mr-robot.md](../upstream/jean/mr-robot.md).

## Artifacts

No artifact concept. Agent output stays in the worktree, the chat and a few stored by-products:

- Saved contexts: Save Context "stores a summarized snapshot for later reuse"
  ([magic commands](https://jean.build/docs/workflows/magic-commands)). They are Markdown files in the data
  directory; attaching one copies it into the session's context files (from source:
  [savedcontexts.go](https://github.com/coollabsio/jean/blob/7e70a2685e2424f69a813b781ebd73e6aab38580/internal/projects/savedcontexts.go)).
  Linked projects add a "Linked project contexts" section ([project linking](https://jean.build/docs/core-concepts/project-linking)).
- Session recaps (digests), review findings, PR content, commit messages and release notes are generated by magic
  commands ([magic commands](https://jean.build/docs/workflows/magic-commands)). Where release notes are saved is not
  documented.
- Files: file browser with preview and editing, diff viewer, built-in browser for dev-server previews
  ([README](https://github.com/coollabsio/jean/blob/7e70a2685e2424f69a813b781ebd73e6aab38580/README.md)). Previews follow
  the attached server; over an SSH tunnel Jean forwards loopback preview ports
  ([ssh tunnel](https://github.com/coollabsio/jean/blob/7e70a2685e2424f69a813b781ebd73e6aab38580/docs/developer/ssh-tunnel.md)).
- Versioning, publishing and sharing of outputs: not documented beyond git and PRs.

## Remote workers and shared cloud

See [upstream/jean/headless-server.md](../upstream/jean/headless-server.md),
[upstream/jean/server-architecture.md](../upstream/jean/server-architecture.md),
[upstream/jean/ssh-tunnel.md](../upstream/jean/ssh-tunnel.md) and
[upstream/jean/mobile-app.md](../upstream/jean/mobile-app.md). Key facts:

- Where agents run: on the machine that owns the project, either the desktop (Local) or a `jean-server` on Linux
  (binary, systemd unit or Docker image). "There is no switching: sessions, terminals, file previews, and git actions
  run on the server that owns the project" ([README](https://github.com/coollabsio/jean/blob/7e70a2685e2424f69a813b781ebd73e6aab38580/README.md)).
  New worktrees pick a machine with **Run on** in the new-session dialog. Copying the project's `.env` files to a new
  clone is off by default and never replaces existing files (same source).
- Registration: **Add remote** with **Install via SSH** (Jean pins the host key after the user confirms it, installs
  `jean-server` bound to `127.0.0.1`, opens a managed `ssh -N` forward and keeps the token in the OS credential store),
  **SSH tunnel** to an existing server, or **Existing URL** with a token
  ([headless server](https://github.com/coollabsio/jean/blob/7e70a2685e2424f69a813b781ebd73e6aab38580/docs/headless-server.md)).
  Phones pair by scanning a `jean://pair?url=…&token=…` QR code; the link only fills the form and the user taps Save
  & Connect ([mobile app](https://github.com/coollabsio/jean/blob/7e70a2685e2424f69a813b781ebd73e6aab38580/docs/developer/mobile-app.md)).
- Who can use it: whoever holds the instance token. No per-user access, sharing or pools.
- Reach: direct HTTP/WebSocket; Tailscale (`tailscale serve`), WireGuard, SSH tunnel or a TLS reverse proxy are
  recommended. The only hosted piece is a push relay at `api.jean.build` that holds the APNs key and stores nothing;
  phones hand each server a sealed device blob
  ([push relay](https://github.com/coollabsio/jean/blob/7e70a2685e2424f69a813b781ebd73e6aab38580/docs/developer/push-relay.md)).
- Client multi-server: the native client keeps one connection per server; remote resource ids are
  `serverId:resourceId`. Browser Web Access sees only its own server
  ([server architecture](https://github.com/coollabsio/jean/blob/7e70a2685e2424f69a813b781ebd73e6aab38580/docs/developer/server-architecture.md)).
- What syncs: nothing between instances. "One host holds the projects, worktrees, and sessions", clients view and
  drive it ([web access and headless](https://jean.build/docs/manage/web-access-and-headless)). Repos reach other
  servers by git clone; secrets only by the opt-in `.env` copy.
- Disconnect: switching or disconnecting a client leaves "jobs and terminals" running on the server
  ([remote connections design](https://github.com/coollabsio/jean/blob/7e70a2685e2424f69a813b781ebd73e6aab38580/docs/superpowers/specs/2026-07-18-remote-jean-connections-design.md)).
  systemd units use `KillMode=process` so agent processes survive restarts; server self-update is refused while chat
  sessions run ([headless server](https://github.com/coollabsio/jean/blob/7e70a2685e2424f69a813b781ebd73e6aab38580/docs/headless-server.md)).
- Provider sign-in on a server: Codex uses `codex login --device-auth` (same source).
- Billing: none documented. "Jean uses your own CLI installations and subscriptions, and everything runs on machines
  you control" ([README](https://github.com/coollabsio/jean/blob/7e70a2685e2424f69a813b781ebd73e6aab38580/README.md)).

## Upstream docs copied

- `upstream/jean/headless-server.md` — `docs/headless-server.md`, 446 lines. Remote workers: install, tokens, Docker,
  reverse proxy, Add remote (SSH install, tunnel, URL), updates.
- `upstream/jean/server-architecture.md` — `docs/developer/server-architecture.md`, 94 lines. Remote workers and
  collaboration: one core for desktop and server, event fan-out, multi-server client, preference revisions.
- `upstream/jean/ssh-tunnel.md` — `docs/developer/ssh-tunnel.md`, 73 lines. Remote workers: SSH transport, host-key
  pinning, token storage, preview forwarding.
- `upstream/jean/mobile-app.md` — `docs/developer/mobile-app.md`, 138 lines. Workspaces and remote workers: phone
  client of all machines, QR pairing, push registration.
- `upstream/jean/push-notifications.md` — `docs/developer/push-notifications.md`, 117 lines. Collaboration
  (notifications, presence, away rule) and the hosted relay.
- `upstream/jean/magic-prompts.md` — `docs/magic-prompts.md`, 68 lines. Projects: settings layers and repo-shared
  `jean.json` (round 1 bot doc).
- `upstream/jean/mr-robot.md` — `docs/developer/mr-robot.md`, 74 lines. Projects: separate automation workspace
  (round 1 bot doc).
