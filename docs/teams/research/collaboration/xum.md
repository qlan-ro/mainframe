# Xum: teams, collaboration, projects, artifacts and remote workers

Xum (formerly Mux) is Coder's desktop and browser app for running parallel coding agents, each in its own workspace. It
is its own agent harness and calls model providers directly. Licence AGPL-3.0, so nothing is copied here. It runs
locally as a desktop app or as a self-hosted `xum server`; there is no hosted Xum cloud. Repo pinned at `b4a02f8`.
Round 1 (agents and bots): [../xum.md](../xum.md).

Links below point at the docs sources in the repo at the pinned commit
(`https://github.com/coder/xum/blob/b4a02f89e16a9b0a93d3c1f263c0c5325278133b/...`); the same pages are published at
[xum.cdr.dev](https://xum.cdr.dev/).

## Teams, spaces and workspaces

- **No team unit.** A Xum "workspace" is one agent session with its own chat history and, depending on runtime, its
  own checkout ([workspaces](https://github.com/coder/xum/blob/b4a02f89e16a9b0a93d3c1f263c0c5325278133b/docs/workspaces/index.mdx)).
  It is not a shared space for people.
- **Single user per server.** `xum server` is protected by a bearer token: `--no-auth`, `--auth-token`,
  `XUM_SERVER_AUTH_TOKEN`, or one generated at startup. An optional GitHub Device Flow login admits "exactly one
  GitHub account"; the docs say it "does not support multiple users or GitHub organization membership rules"
  ([server access](https://github.com/coder/xum/blob/b4a02f89e16a9b0a93d3c1f263c0c5325278133b/docs/config/server-access.mdx)).
- **Sessions, not roles.** Settings → Server Access lists cookie-backed browser sessions; the owner can refresh,
  revoke one, log out, or revoke all others. Token access lasts until the token changes (same source).
- **Multi-device** means the same person opening the server from a browser, phone or another machine
  ([CLI: `xum server`](https://github.com/coder/xum/blob/b4a02f89e16a9b0a93d3c1f263c0c5325278133b/docs/reference/cli.mdx)).
- Invitations, roles and permissions for other people: Not documented.

## Collaborative work

- **Two processes, one data directory.** The desktop app and `xum server` can run on the same data at once and both
  read and write the same projects, workspaces, chat history and tasks. Config writes and chat appends take a shared
  lock; rename, delete and archive fail while the other process has a turn, terminal or background command in the
  workspace. Streams, Stop and queues belong to the process that started them, and an open chat does not refresh when
  the other process writes
  ([server access](https://github.com/coder/xum/blob/b4a02f89e16a9b0a93d3c1f263c0c5325278133b/docs/config/server-access.mdx)).
  This is the closest thing to conflict handling; it is about one person's two clients, not two people.
- **Open Server Window** opens the local server's web UI in a desktop window, signing in with the token from
  `server.lock`, so the desktop app can drive the server's own streams (same source).
- **Fork** (`/fork <name>`) copies a workspace's conversation, model, thinking level, mode and draft input onto a new
  branch from HEAD; uncommitted changes are not copied
  ([fork](https://github.com/coder/xum/blob/b4a02f89e16a9b0a93d3c1f263c0c5325278133b/docs/workspaces/fork.mdx)).
- **Side chats** (`/side`) are a frozen copy of the current chat in the same checkout, read-only tools only, able to
  message their own main chat. Two root chats can message each other only after the user gives both the same
  **messaging tag** with `xum api workspace set-messaging-tag`; no agent tool can set a tag, and received messages
  "grant no control over the other chat"
  ([side chats](https://github.com/coder/xum/blob/b4a02f89e16a9b0a93d3c1f263c0c5325278133b/docs/workspaces/side-chats.mdx)).
- **Review** is git-based: the user stages agent edits, reviews agent commits from the main checkout, or lets the agent
  push and open a PR with a dedicated identity
  ([workspaces](https://github.com/coder/xum/blob/b4a02f89e16a9b0a93d3c1f263c0c5325278133b/docs/workspaces/index.mdx)).
- **Comments on outputs.** Annotate mode lets the user comment on a span of a Markdown, JSON, CSV or canvas artifact,
  or drop a pin on an HTML/SVG one; the comment is attached to the next message with its anchor
  ([artifacts](https://github.com/coder/xum/blob/b4a02f89e16a9b0a93d3c1f263c0c5325278133b/docs/workspaces/artifacts.mdx)).
- **Notifications** are native OS notifications, either on every response or from an agent `notify` tool
  ([notifications](https://github.com/coder/xum/blob/b4a02f89e16a9b0a93d3c1f263c0c5325278133b/docs/config/notifications.mdx)).
- Sharing a session with another person, live viewing by others, presence, assignment, hand-off between people:
  Not documented.

## Projects

- **A project is a directory**, usually a git repo, added in the UI or with `xum server --add-project <path>`
  ([CLI](https://github.com/coder/xum/blob/b4a02f89e16a9b0a93d3c1f263c0c5325278133b/docs/reference/cli.mdx)). Each
  project holds many workspaces. With SSH + no isolation, the local project need not be a git repo
  ([runtimes](https://github.com/coder/xum/blob/b4a02f89e16a9b0a93d3c1f263c0c5325278133b/docs/runtime/index.mdx)).
- **Per-project settings**: runtime defaults (global or per project, Settings → Runtimes; see the
  [default-runtime RFC](https://github.com/coder/xum/blob/b4a02f89e16a9b0a93d3c1f263c0c5325278133b/rfc/260223_workspace-default-runtime.md)),
  **project secrets** injected into every bash command of every workspace in the project, stored in plaintext in
  `~/.xum/secrets.json` ([project secrets](https://github.com/coder/xum/blob/b4a02f89e16a9b0a93d3c1f263c0c5325278133b/docs/config/project-secrets.mdx)),
  and **project trust**, which gates repo-controlled hooks, workflows, plugins and MCP servers
  ([CLI: trust](https://github.com/coder/xum/blob/b4a02f89e16a9b0a93d3c1f263c0c5325278133b/docs/reference/cli.mdx)).
- **Instructions** layer from `~/.xum/AGENTS.md`, the workspace root's `AGENTS.md`/`AGENT.md`/`CLAUDE.md` plus
  `.xum/AGENTS.md`, and each repo of a multi-project workspace
  ([instruction files](https://github.com/coder/xum/blob/b4a02f89e16a9b0a93d3c1f263c0c5325278133b/docs/agents/instruction-files.mdx)).
  Project agents live in `.xum/agents` (round 1).
- **Multiple repos.** A **multi-project workspace** spans several projects' checkouts; sandbox settings take the
  strictest of its projects and hooks run per project with that project's secrets
  ([agent sandbox](https://github.com/coder/xum/blob/b4a02f89e16a9b0a93d3c1f263c0c5325278133b/docs/config/agent-sandbox.mdx),
  [lifecycle hooks](https://github.com/coder/xum/blob/b4a02f89e16a9b0a93d3c1f263c0c5325278133b/docs/hooks/lifecycle.mdx)).
- **Worktrees** live at `~/.xum/src/<project>/<workspace>` and share `.git`; Xum can keep a `.code-workspace` file in
  sync with the project's worktrees
  ([worktree runtime](https://github.com/coder/xum/blob/b4a02f89e16a9b0a93d3c1f263c0c5325278133b/docs/runtime/worktree.mdx)).
- **No project needed.** **Scratch chats** get an app-managed folder under `~/.xum/scratch/<workspace-id>` with no git
  ([scratch chats](https://github.com/coder/xum/blob/b4a02f89e16a9b0a93d3c1f263c0c5325278133b/docs/workspaces/scratch-chats.mdx)).
- A project page exists (the RFC mentions its configure button); its contents as a project home: Not documented.

## Artifacts

See [artifacts](https://github.com/coder/xum/blob/b4a02f89e16a9b0a93d3c1f263c0c5325278133b/docs/workspaces/artifacts.mdx)
(an experiment behind Settings → Experiments). Key facts:

- The agent writes files to `$XUM_SCRATCH_DIR/artifacts/`, local or on the remote host/container depending on runtime,
  and publishes them with an `artifact` tool (title, kind, shelf pin). An **Artifacts** tab renders Markdown, JSON
  trees and `$xum` tables, CSV, images, diffs, Mermaid, sandboxed HTML/SVG, `.canvas.json` canvases and PDFs.
- **No versioning.** "The tab always shows the file as it is now ... Xum keeps no earlier copies." Deleting a workspace
  deletes its scratch folder; archiving keeps it.
- **Shelf**: an artifact pinned to the **project shelf** appears in every workspace of the project; the **global
  shelf** in every workspace. Pins are read-only copies under `~/.xum/artifacts/`, up to 10 MB, readable by agents
  with `artifact_list`/`artifact_read`. Multi-project workspaces have no project shelf.
- **Two-way HTML artifacts**: `window.xum.send()` sends a message to the agent from a user click (unprompted sends need
  confirmation), `setState()` stores JSON the agent can read, and theme CSS variables are injected.
- **Layout check**: published HTML is measured in a headless browser at 390, 768 and 1440 px with the network off,
  and again at turn end for edited pages.
- **Status page**: an optional `status.html` per workspace, kept current by a small background "status page agent",
  can replace the chat as the workspace's main view; a `goal.status.html` board tracks an active goal.
- Sharing artifacts with other people or publishing them outside the app: Not documented.

## Remote workers and shared cloud

- **Runtime = project isolation × workspace isolation.** Project isolation: Local, SSH, or Coder workspace (over SSH).
  Workspace isolation: none, git worktree, Docker (or Podman), Dev Container. SSH supports none and worktree; Coder
  supports worktree only
  ([runtimes](https://github.com/coder/xum/blob/b4a02f89e16a9b0a93d3c1f263c0c5325278133b/docs/runtime/index.mdx)).
- **SSH remotes.** Any `ssh <host>` value works; auth is delegated to the system `ssh` (keys, agent, `~/.ssh/config`).
  The remote is treated as hostile: keys are not forwarded, and only a git archive of the project plus explicit
  project secrets are synced. Each workspace gets its own worktree on the host, or with no isolation runs in an
  existing host directory that needs its own trust
  ([SSH runtime](https://github.com/coder/xum/blob/b4a02f89e16a9b0a93d3c1f263c0c5325278133b/docs/runtime/ssh.mdx)).
- **Coder workspaces** as hosts: Xum uses the logged-in Coder CLI to create a workspace from a template and preset, or
  attach to an existing one, writing SSH aliases into `~/.ssh/config`. Several Xum workspaces can share one Coder
  workspace; archiving a Xum-created one stops it
  ([Coder runtime](https://github.com/coder/xum/blob/b4a02f89e16a9b0a93d3c1f263c0c5325278133b/docs/runtime/coder.mdx)).
  Who may use a Coder template is governed by the Coder deployment, not Xum.
- **Containers.** Docker workspaces sync code by git bundle to `/src`; "Share credentials" forwards the SSH agent,
  copies `~/.gitconfig` and sets up `gh` from a `GH_TOKEN` secret
  ([Docker runtime](https://github.com/coder/xum/blob/b4a02f89e16a9b0a93d3c1f263c0c5325278133b/docs/runtime/docker.mdx)).
- **Xum itself remote.** `xum server` serves HTTP/WebSocket to browsers and phones on the LAN/VPN
  ([server access](https://github.com/coder/xum/blob/b4a02f89e16a9b0a93d3c1f263c0c5325278133b/docs/config/server-access.mdx));
  a Coder registry module installs and starts Xum inside a Coder workspace with a browser app link
  ([Coder runtime](https://github.com/coder/xum/blob/b4a02f89e16a9b0a93d3c1f263c0c5325278133b/docs/runtime/coder.mdx)).
  The desktop app can connect to another server by URL (Settings → Remote Connection). A hidden
  [MCP sign-in relay](https://github.com/coder/xum/blob/b4a02f89e16a9b0a93d3c1f263c0c5325278133b/docs/oauth/relay.mdx)
  page passes MCP OAuth callbacks back to the remote server that started them. No Xum-run relay or tunnel is
  documented; reachability is the user's network.
- **Headless runs.** `xum run --runtime "ssh user@host"` runs a task from the CLI, and `xum run` is used in GitHub
  Actions with provider keys from repository secrets
  ([CLI](https://github.com/coder/xum/blob/b4a02f89e16a9b0a93d3c1f263c0c5325278133b/docs/reference/cli.mdx),
  [GitHub Actions](https://github.com/coder/xum/blob/b4a02f89e16a9b0a93d3c1f263c0c5325278133b/docs/guides/github-actions.mdx)).
- **Session state stays with the Xum process.** Remote runtimes move execution, not the chat: history lives in the
  Xum data directory of the machine running Xum. Moving a session between Xum servers: Not documented.
- Team pools of workers, quotas and billing: Not documented (free software; users pay their model providers).

## Upstream docs copied

None: Xum is AGPL-3.0, so its docs are linked at the pinned commit and summarized instead.
