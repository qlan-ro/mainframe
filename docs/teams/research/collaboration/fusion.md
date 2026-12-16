# Fusion: teams, collaboration, projects, artifacts and remote workers

Fusion (Runfusion) is a self-hosted kanban "software factory": a Node server with a web dashboard, CLI (`fn`), desktop
shell and mobile apps, where agents plan, build, review and merge tasks in git worktrees. MIT licence. Everything runs on
machines the operator controls; there is no hosted Fusion service in the docs. Repo pinned at `eaa4917`. Round 1 (bots):
[../fusion.md](../fusion.md).

Links below use `B` = `https://github.com/Runfusion/Fusion/blob/eaa4917a19a3dc31e2ce58f99538a0b1d435e5d3`.

## Teams, spaces and workspaces

- **No teams, users or roles.** The unit is one Fusion installation (a server process) that holds many registered
  projects. The dashboard API, including the terminal WebSocket, is protected by one bearer token stored in
  `~/.fusion/settings.json`, or set with `FUSION_DASHBOARD_TOKEN` / `FUSION_DAEMON_TOKEN`; `--no-auth` turns it off
  ([B/docs/cli-reference.md](https://github.com/Runfusion/Fusion/blob/eaa4917a19a3dc31e2ce58f99538a0b1d435e5d3/docs/cli-reference.md),
  "Authentication"; [B/docs/docker.md](https://github.com/Runfusion/Fusion/blob/eaa4917a19a3dc31e2ce58f99538a0b1d435e5d3/docs/docker.md)).
- The human is modelled as a single recipient: agent notices go to one `DASHBOARD_USER_ID`
  ([upstream/fusion/agents.md](../upstream/fusion/agents.md), "Artifact registry tools").
- **Invitations:** none. Access is shared by handing out a login URL or QR code that carries a persistent or
  short-lived token (`/remote-login?rt=...`). The docs treat these links as secrets
  ([upstream/fusion/remote-access.md](../upstream/fusion/remote-access.md), section 6).
- **Multi-device:** desktop shell, PWA and iOS/Android apps connect to a server through saved connection profiles
  (URL plus optional token) ([upstream/fusion/native-shell.md](../upstream/fusion/native-shell.md)).
- **Hosting:** local (embedded PostgreSQL under `~/.fusion/embedded-postgres/`), Docker, or headless `fn serve`
  on a server ([upstream/fusion/multi-project.md](../upstream/fusion/multi-project.md);
  [B/docs/docker.md](https://github.com/Runfusion/Fusion/blob/eaa4917a19a3dc31e2ce58f99538a0b1d435e5d3/docs/docker.md)).
- **Sign-in:** only provider sign-in (Anthropic, OpenAI Codex, Copilot and others, by OAuth or API key) and optional
  GitHub OAuth or `gh` on the host. These credentials belong to the machine running Fusion, not to a person
  ([B/docs/getting-started.md](https://github.com/Runfusion/Fusion/blob/eaa4917a19a3dc31e2ce58f99538a0b1d435e5d3/docs/getting-started.md),
  [B/docs/dashboard-guide.md](https://github.com/Runfusion/Fusion/blob/eaa4917a19a3dc31e2ce58f99538a0b1d435e5d3/docs/dashboard-guide.md), "OAuth Re-login Banner").

## Collaborative work

Collaboration between humans is not designed as such. Anyone holding the token sees the same board. What exists:

- **Shared terminal sessions.** Terminals run on the server; several browsers can watch and type into the same
  session. Closing a tab asks "Close in this browser" (session keeps running) or "End session" (kills it for
  everyone); **Reopen** reattaches sessions opened elsewhere
  ([B/docs/dashboard-guide.md](https://github.com/Runfusion/Fusion/blob/eaa4917a19a3dc31e2ce58f99538a0b1d435e5d3/docs/dashboard-guide.md), "Shared terminal sessions").
- **Live board.** The dashboard follows a project-scoped SSE stream (`/api/events`), so every connected client sees
  task changes live
  ([B/docs/dashboard-realtime.md](https://github.com/Runfusion/Fusion/blob/eaa4917a19a3dc31e2ce58f99538a0b1d435e5d3/docs/dashboard-realtime.md)).
- **Comments, steering and review.** Task comments are general notes; steering comments are injected into a running
  agent session; the Review tab shows PR review threads or reviewer-agent findings and can request a same-task
  revision. A user comment on a planned but not running task sends it back to re-planning
  ([B/docs/task-management.md](https://github.com/Runfusion/Fusion/blob/eaa4917a19a3dc31e2ce58f99538a0b1d435e5d3/docs/task-management.md),
  "Task Comments vs Steering Comments").
- **Assignment** is to agents, not people: tasks carry `assignedAgentId`, and durable agents auto-claim matching work
  (see round 1).
- **Chat rooms** hold the user and agents; agents answer when mentioned
  ([B/docs/architecture.md](https://github.com/Runfusion/Fusion/blob/eaa4917a19a3dc31e2ce58f99538a0b1d435e5d3/docs/architecture.md), "Chat Room API").
- **Notifications:** Mailbox inbox in the dashboard, plus ntfy and webhook providers with per-event filters
  (`in-review`, `awaiting-approval`, `message:agent-to-user`, and others) and deep links
  ([B/docs/settings-reference.md](https://github.com/Runfusion/Fusion/blob/eaa4917a19a3dc31e2ce58f99538a0b1d435e5d3/docs/settings-reference.md)).
- **Conflict handling:** task documents save with a revision/hash precondition. If another writer wins, the editor
  keeps the draft and asks the operator to review and rebase; it never overwrites silently
  ([B/docs/dashboard-guide.md](https://github.com/Runfusion/Fusion/blob/eaa4917a19a3dc31e2ce58f99538a0b1d435e5d3/docs/dashboard-guide.md), "Artifacts View").
- **Presence, hand-off between people, offline editing:** not documented. With shared PostgreSQL down, nodes do not
  queue offline task writes ([upstream/fusion/shared-mesh-protocol.md](../upstream/fusion/shared-mesh-protocol.md), section 6).

## Projects

See [upstream/fusion/multi-project.md](../upstream/fusion/multi-project.md) and
[upstream/fusion/workspaces.md](../upstream/fusion/workspaces.md).

- A **project** is a registered local path that must be a usable git work tree, with project-scoped settings and data
  ([B/CONCEPTS.md](https://github.com/Runfusion/Fusion/blob/eaa4917a19a3dc31e2ce58f99538a0b1d435e5d3/CONCEPTS.md), "Projects").
  Its identity marker is `.fusion/project.json`, so a project can reattach to the central registry after central state
  is lost.
- Many projects live in one central registry (`central` schema). Tasks, agents, settings, workflows, missions and
  secrets are per project in the `project` schema, isolated by `project_id` and row-level security.
- A **workspace** is a project whose root is not a git repo and whose direct children are repos, listed in
  `.fusion/workspace.json`. A task gets one worktree per member repo under one task directory; landing is per repo and
  not atomic. Nested repos are not discovered.
- Settings resolve global then project, with workflow and per-task overrides (round 1; [B/docs/settings-reference.md](https://github.com/Runfusion/Fusion/blob/eaa4917a19a3dc31e2ce58f99538a0b1d435e5d3/docs/settings-reference.md)).
- What a project holds: tasks with `PROMPT.md` specs, missions/milestones, workflows, agents, memory
  (`scope="project"`), secrets, MCP servers, routines, research runs and artifacts.
- Each task runs in its own worktree `fusion/{task-id}` (round 1).
- Home screen: Command Center (capacity, team tab, system controls) and the board; a Projects view lists projects with
  their node mappings
  ([B/docs/dashboard-guide.md](https://github.com/Runfusion/Fusion/blob/eaa4917a19a3dc31e2ce58f99538a0b1d435e5d3/docs/dashboard-guide.md), "Command Center", "Node Dashboard").

## Artifacts

No standalone doc; the material is in the dashboard guide, storage doc and agents doc.

- **Registry.** `artifacts` is a PostgreSQL metadata table: type (`document`, `image`, `video`, `audio`, `other`),
  title, description, MIME type, size, author identity, optional task link, inline `content` or a relative `uri`.
  Binary bytes stay on disk under `.fusion/tasks/{ID}/artifacts/` or `.fusion/artifacts/`
  ([B/docs/storage.md](https://github.com/Runfusion/Fusion/blob/eaa4917a19a3dc31e2ce58f99538a0b1d435e5d3/docs/storage.md), "Artifact registry").
- **Agent tools.** `fn_artifact_register` (inline content, a file path checked to stay inside the worktree or temp
  dir, base64 image, or URI), `fn_artifact_list`, `fn_artifact_view`. Registration sends a best-effort inbox notice
  ([upstream/fusion/agents.md](../upstream/fusion/agents.md), "Artifact registry tools").
- **Artifacts view.** Tabs for Artifacts (gallery by Images, Docs, PDFs, Videos, Audio, Other), Project Files
  (repo markdown) and Task Documents. HTML renders as a sandboxed live preview with a Preview/Source toggle; videos
  stream with seeking; inline docs can be edited in place
  ([B/docs/dashboard-guide.md](https://github.com/Runfusion/Fusion/blob/eaa4917a19a3dc31e2ce58f99538a0b1d435e5d3/docs/dashboard-guide.md), "Artifacts View").
- **Versioning.** Task documents have revisions and conditional saves. Registry artifacts are edited in place
  (`PATCH /api/artifacts/:id`); no version history for them is documented.
- **Sharing and publishing:** visible to anyone on the instance; no private/shared split, public links or export
  beyond the Reports plugin's standalone HTML are documented.

## Remote workers and shared cloud

See [upstream/fusion/shared-mesh-protocol.md](../upstream/fusion/shared-mesh-protocol.md),
[upstream/fusion/remote-access.md](../upstream/fusion/remote-access.md) and
[upstream/fusion/native-shell.md](../upstream/fusion/native-shell.md).

- **Where agents run:** on the machine running the Fusion engine, in per-task worktrees. Optional Linux sandbox
  backend `bubblewrap` limits writes to the worktree and can cut the network
  ([B/docs/sandbox.md](https://github.com/Runfusion/Fusion/blob/eaa4917a19a3dc31e2ce58f99538a0b1d435e5d3/docs/sandbox.md)).
  Docker containers and headless `fn serve` are the remote forms.
- **Nodes (multi-machine).** Several Fusion nodes share one board by pointing at the same external `DATABASE_URL`.
  Each node registers in `central.nodes` and records its own checkout path per project
  (`project_node_path_mappings`). Execution is exclusive per task through a claim row and a lease epoch; a stale owner
  is fenced off and the task requeued under a handoff policy (`park`, `reassign-to-local`, `reassign-any-healthy`).
  Live sessions never migrate between nodes.
- **What syncs:** tasks, settings, agents, workflows and missions through the shared database. Worktrees, agent
  processes, task file blobs and provider credentials (`auth.json`) stay on the node, with optional credential sync
  over authenticated peer HTTP. A cross-node sync passphrase is stored locally and never transmitted
  ([B/docs/secrets.md](https://github.com/Runfusion/Fusion/blob/eaa4917a19a3dc31e2ce58f99538a0b1d435e5d3/docs/secrets.md)).
- **Registration and auth:** add a remote node by URL and optional API key; Fusion first calls the node's
  `/api/projects` to discover projects and prefill path mappings. mDNS (`_fusion._tcp`) offers LAN discovery. Peer
  HTTP requires the node API key when configured
  ([B/docs/dashboard-guide.md](https://github.com/Runfusion/Fusion/blob/eaa4917a19a3dc31e2ce58f99538a0b1d435e5d3/docs/dashboard-guide.md), "Node Dashboard").
- **Managed Docker nodes:** the dashboard can provision a container on a local or TLS-reachable Docker host, generate
  its mesh config, register it and health-check it
  ([B/docs/architecture.md](https://github.com/Runfusion/Fusion/blob/eaa4917a19a3dc31e2ce58f99538a0b1d435e5d3/docs/architecture.md), "Docker Node Provisioning").
- **How the UI reaches them:** the dashboard switches nodes in the header and proxies API calls and SSE through
  `/api/proxy/:nodeId/...`. For access from outside, the server starts a Tailscale Funnel or a Cloudflare tunnel
  (named or quick) on demand; login is a tokenized URL or QR code. A supervised restart hands the Tailscale funnel to
  the relaunched process so the URL stays up ([B/docs/docker.md](https://github.com/Runfusion/Fusion/blob/eaa4917a19a3dc31e2ce58f99538a0b1d435e5d3/docs/docker.md)).
- **Who can use a worker:** whoever holds the dashboard or node token. No per-person or per-team scoping.
- **Offline:** a node that loses PostgreSQL stops writing tasks; an offline owner's claim is recovered by another
  node. The dashboard falls back to local mode when the selected remote node is unregistered; shells keep saved
  connection profiles.
- **Billing or quotas:** none; global concurrency limits and per-agent token budgets only (round 1).
- **Self-hosting:** the only model.

## Upstream docs copied

- `upstream/fusion/remote-access.md` — `docs/remote-access.md`, 333 lines. Remote workers: tunnels, tokenized login.
- `upstream/fusion/native-shell.md` — `docs/native-shell.md`, 97 lines. Teams (devices), remote workers: connection
  profiles, local/remote modes.
- `upstream/fusion/shared-mesh-protocol.md` — `docs/shared-mesh-protocol.md`, 135 lines. Remote workers: multi-node
  claims, leases, what syncs.
- `upstream/fusion/multi-project.md` — `docs/multi-project.md`, 461 lines. Projects, remote workers: central registry,
  shared PostgreSQL runbook.
- `upstream/fusion/workspaces.md` — `docs/workspaces.md`, 194 lines. Projects: multi-repo workspaces.
- `upstream/fusion/agents.md` — `docs/agents.md`, 1,785 lines. Round 1 bot doc; also artifact tools.
- `upstream/fusion/agents-playbooks.md` — `docs/agents-playbooks.md`, 71 lines. Round 1 bot doc (heartbeat playbooks).
