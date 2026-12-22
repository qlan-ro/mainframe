# Paseo: teams, collaboration, projects, artifacts and remote workers

Paseo runs coding agents from many providers in a daemon that desktop, mobile, web and CLI clients connect to, locally
or remotely. It is Apache-2.0 (third-party components keep their own licences). The daemon is always self-hosted; the
optional relay and Paseo Hub (event triggers for an organization) are hosted services that can also be self-hosted.
Repo pinned at `ba9fb41`. Round 1 (bots): [../paseo.md](../paseo.md).

## Teams, spaces and workspaces

There are two separate units: a **daemon** with its own principals, and a **Hub organization** above daemons. See
[upstream/paseo/permissions.md](../upstream/paseo/permissions.md) and
[upstream/paseo/concepts.md](../upstream/paseo/concepts.md).

- Daemon: "no telemetry, requires no account"
  ([security](https://github.com/getpaseo/paseo/blob/ba9fb410e9719588130dc6c7c9453cf8319cd714/public-docs/security.md)).
  Access is a principal with additive semantic permissions (`workspace.read`, `workspace.write`, `access.manage`,
  `hub.execute` and others). Owner, operator and viewer are UI presets, not stored roles. A pairing invitation is
  "expiring, single-use" and creates a principal and credential with the permissions its issuer picked
  ([permissions](https://github.com/getpaseo/paseo/blob/ba9fb410e9719588130dc6c7c9453cf8319cd714/docs/permissions.md)).
- Permissions are daemon-wide; workspace-scoped grants are a planned shape, blocked until file preview enforces
  resources ([permissions](https://github.com/getpaseo/paseo/blob/ba9fb410e9719588130dc6c7c9453cf8319cd714/docs/permissions.md)).
- Daemon sign-in: a password (bcrypt hash in `config.json`, sent as Bearer or inside the encrypted relay channel) or
  the relay pairing link, whose daemon public key is the trust anchor
  ([security](https://github.com/getpaseo/paseo/blob/ba9fb410e9719588130dc6c7c9453cf8319cd714/public-docs/security.md)).
  External MCP clients use owner-created tokens or an OAuth sign-in the owner approves
  ([mcp-server](https://github.com/getpaseo/paseo/blob/ba9fb410e9719588130dc6c7c9453cf8319cd714/docs/mcp-server.md)).
- A **Device** is "a computer or phone running a Paseo client"; **Devices** in a host's settings connects another
  ([glossary](https://github.com/getpaseo/paseo/blob/ba9fb410e9719588130dc6c7c9453cf8319cd714/docs/glossary.md)).
  Many clients can use one daemon
  ([product](https://github.com/getpaseo/paseo/blob/ba9fb410e9719588130dc6c7c9453cf8319cd714/docs/product.md)).
- Hub organization: owns integrations, daemons, triggers and Activity
  ([hub concepts](https://github.com/getpaseo/paseo/blob/ba9fb410e9719588130dc6c7c9453cf8319cd714/public-docs/hub/concepts.md)).
  Hosted Free has one seat; Pro adds seats and "team invitations"
  ([hosted](https://github.com/getpaseo/paseo/blob/ba9fb410e9719588130dc6c7c9453cf8319cd714/public-docs/hub/hosted.md)).
  Owners, admins and members all see daemons, triggers, run history and routing outcomes
  ([Hub pricing](https://paseo.sh/hub)). Self-hosted Hub has an operator account and no plans or billing
  ([self-hosting](https://github.com/getpaseo/paseo/blob/ba9fb410e9719588130dc6c7c9453cf8319cd714/public-docs/hub/self-hosting/index.md)).
- The daemon never interprets Hub accounts, organizations or roles; Hub authenticates as a service principal and,
  with `access.manage`, may create and revoke linked daemon principals
  ([permissions](https://github.com/getpaseo/paseo/blob/ba9fb410e9719588130dc6c7c9453cf8319cd714/docs/permissions.md)).

## Collaborative work

- No shared-session or session-sharing feature between people is documented. Anyone holding `workspace.read` on a
  daemon reads every project, agent, timeline, file, diff and terminal output on it
  ([permissions](https://github.com/getpaseo/paseo/blob/ba9fb410e9719588130dc6c7c9453cf8319cd714/docs/permissions.md)).
- Live viewing across devices: each client receives a live `agent_stream` and fetches authoritative history; a
  continuously subscribed client "applies every committed row in order"
  ([timeline sync](https://github.com/getpaseo/paseo/blob/ba9fb410e9719588130dc6c7c9453cf8319cd714/docs/timeline-sync.md)).
- Team touchpoints go through Hub: events from GitHub, Linear, Slack or Discord start or continue an agent; by default
  events on the same thread, issue or PR continue one agent session. The agent answers with `reply`
  ([hub concepts](https://github.com/getpaseo/paseo/blob/ba9fb410e9719588130dc6c7c9453cf8319cd714/public-docs/hub/concepts.md)).
  `from_users` limits who can trigger a run
  ([hub FAQ](https://github.com/getpaseo/paseo/blob/ba9fb410e9719588130dc6c7c9453cf8319cd714/public-docs/hub/faq.md)).
- Hand-off link: replies carry **Open in Paseo**, which opens the exact agent only for signed-in organization members
  ([hub concepts](https://github.com/getpaseo/paseo/blob/ba9fb410e9719588130dc6c7c9453cf8319cd714/public-docs/hub/concepts.md)).
- Triggers can live in the repo as `.paseo/triggers/*.yml` and deploy with `paseo hub deploy`, so the team reviews
  them as code ([hub concepts](https://github.com/getpaseo/paseo/blob/ba9fb410e9719588130dc6c7c9453cf8319cd714/public-docs/hub/concepts.md)).
- Review: diff review drafts are workspace-owned client state (`@paseo:review-draft-store`), not shared
  ([data model](https://github.com/getpaseo/paseo/blob/ba9fb410e9719588130dc6c7c9453cf8319cd714/docs/data-model.md)).
  A second agent in the same workspace can review the first agent's diff
  ([parallel development](https://github.com/getpaseo/paseo/blob/ba9fb410e9719588130dc6c7c9453cf8319cd714/public-docs/parallel-development.md)).
- Notifications: per-device preferences sync with mobile push tokens so the daemon filters pushes per token;
  "notification generation and presence remain daemon concerns"
  ([notifications](https://github.com/getpaseo/paseo/blob/ba9fb410e9719588130dc6c7c9453cf8319cd714/docs/notifications.md)).
- Conflict handling for retries: creation keys and message IDs are journaled; an unfinished delivery after restart
  reports `agent_request_outcome_unknown` instead of resending
  ([hub](https://github.com/getpaseo/paseo/blob/ba9fb410e9719588130dc6c7c9453cf8319cd714/docs/hub.md)).
- Comments, assignment and human presence indicators: not documented.

## Projects

See [upstream/paseo/workspaces.md](../upstream/paseo/workspaces.md).

- A **project** is "a git repository, a GitHub project, or any directory on a machine running the Paseo daemon". It
  contains **workspaces**; a workspace is one working directory and holds agent sessions, terminals, browsers and
  diffs as tabs. "Paseo is organized around workspaces, not chats."
- Isolation per workspace: Project directory, New worktree or Existing worktree. Several workspaces can share one
  worktree; Paseo removes a worktree it created after the last workspace using it is archived.
- Project identity: a host-local opaque `prj_…` ID plus a `projectKey` that groups the same logical project across
  hosts (today a normalized Git remote)
  ([data model](https://github.com/getpaseo/paseo/blob/ba9fb410e9719588130dc6c7c9453cf8319cd714/docs/data-model.md),
  [glossary](https://github.com/getpaseo/paseo/blob/ba9fb410e9719588130dc6c7c9453cf8319cd714/docs/glossary.md)).
  One project row aggregates each daemon's workspaces ("Project host entry").
- Directory-backed state (git diff, PR info, file preview) is shared by workspaces on the same `cwd`; workspace-owned
  state (tabs, agents, review drafts, attachments) is not
  ([architecture](https://github.com/getpaseo/paseo/blob/ba9fb410e9719588130dc6c7c9453cf8319cd714/docs/architecture.md)).
- Per-repo config: `paseo.json` holds worktree setup and teardown, scripts and services with allocated ports;
  `.worktreeinclude` copies local files
  ([worktrees](https://github.com/getpaseo/paseo/blob/ba9fb410e9719588130dc6c7c9453cf8319cd714/public-docs/worktrees/index.md)).
- Workspaces carry free-form JSON `metadata` (issues, summary, notes) that agents can set (round 1, [../paseo.md](../paseo.md)).
- Project-level instructions, knowledge, memory or a project home screen: not documented. Agent profiles are
  host-wide, not per project ([upstream/paseo/agent-profiles.md](../upstream/paseo/agent-profiles.md)).

## Artifacts

No artifact store, versioning or publishing is documented. What exists:

- Files and diffs are read from the workspace directory on the daemon; **Files** allows browsing and editing
  ([parallel development](https://github.com/getpaseo/paseo/blob/ba9fb410e9719588130dc6c7c9453cf8319cd714/public-docs/parallel-development.md)).
- Composer attachments: web stores blobs in IndexedDB (`paseo-attachment-bytes`)
  ([data model](https://github.com/getpaseo/paseo/blob/ba9fb410e9719588130dc6c7c9453cf8319cd714/docs/data-model.md)).
- Browser tabs run inside the desktop app; with browser automation an agent can verify a flow and take a screenshot
  ([parallel development](https://github.com/getpaseo/paseo/blob/ba9fb410e9719588130dc6c7c9453cf8319cd714/public-docs/parallel-development.md)).
- Sharing a running preview: a workspace service can be exposed over HTTPS through a tunnel provider (Cloudflare
  Tunnel, Tailscale Funnel); the tunnel closes when the service stops or the workspace is archived
  ([worktrees](https://github.com/getpaseo/paseo/blob/ba9fb410e9719588130dc6c7c9453cf8319cd714/public-docs/worktrees/index.md)).
- Plugins can add panels; examples include `markdown-panel` and `pdf-panel`
  ([plugin examples](https://github.com/getpaseo/paseo/tree/ba9fb410e9719588130dc6c7c9453cf8319cd714/plugin-examples)).

## Remote workers and shared cloud

See [upstream/paseo/connectivity.md](../upstream/paseo/connectivity.md),
[upstream/paseo/connected-hosts.md](../upstream/paseo/connected-hosts.md) and
[upstream/paseo/daemons.md](../upstream/paseo/daemons.md).

- Where agents run: on whatever machine runs the daemon, such as a laptop, Mac Mini, VPS or Docker container
  ([security](https://github.com/getpaseo/paseo/blob/ba9fb410e9719588130dc6c7c9453cf8319cd714/public-docs/security.md)).
  The Docker image runs daemon and web UI as a non-root user; agent CLIs are added in a child image
  ([docker](https://github.com/getpaseo/paseo/blob/ba9fb410e9719588130dc6c7c9453cf8319cd714/public-docs/docker.md)).
  There is no Paseo-hosted sandbox or runner.
- How clients reach a daemon: SSH to an already running daemon (Paseo never installs or starts it remotely), the
  relay, or a direct/VPN connection such as Tailscale. The relay is off by default; pairing is a QR code or link.
- Relay: the daemon connects outbound; the relay is "designed to be untrusted"; Noise NK end-to-end encryption bound
  to the daemon's key, which travels in the URL fragment and never reaches the relay. A daemon password adds a second
  check so a leaked link alone is not enough
  ([security](https://github.com/getpaseo/paseo/blob/ba9fb410e9719588130dc6c7c9453cf8319cd714/public-docs/security.md)).
  The relay server is open source
  ([paseo-relay](https://github.com/getpaseo/paseo-relay)).
- Daemon-to-daemon: daemon A saves daemon B as a **connected host**. Agents on A list hosts and create workspaces or
  agents on B by `serverId`; remote creation needs an explicit provider and model. Forwarded caller grants are
  intersected with the link's authority; no second hop and no reverse access. A owns durable subscriptions to remote
  agents and restores them after restarts.
- Hub as shared execution: a daemon logs in, enrolls with a single-use token and stores its own credential. Hub gets
  presence only until the machine's owner grants `hub.execute` locally; revoking is local too. One daemon belongs to
  one organization. Triggers name a target daemon and an existing `cwd`; Hub does not clone repos. A trigger can cut a
  per-run worktree.
- Who shares: organization members target enrolled daemons through triggers; anyone who can edit a trigger chooses its
  daemon, `cwd` and agent settings
  ([hub security](https://github.com/getpaseo/paseo/blob/ba9fb410e9719588130dc6c7c9453cf8319cd714/public-docs/hub/security.md)).
  A shared pool or scheduler across daemons: not documented.
- What syncs: nothing is copied; clients read the daemon's state. Hub sends launch intents over the same RPC protocol
  as the app ([hub concepts](https://github.com/getpaseo/paseo/blob/ba9fb410e9719588130dc6c7c9453cf8319cd714/public-docs/hub/concepts.md)).
  Hub connects by its own outbound WebSocket, not through the relay
  ([hub](https://github.com/getpaseo/paseo/blob/ba9fb410e9719588130dc6c7c9453cf8319cd714/docs/hub.md)).
- Offline: if the target daemon is offline, Hub queues the run and retries until `max_runtime`
  ([hub FAQ](https://github.com/getpaseo/paseo/blob/ba9fb410e9719588130dc6c7c9453cf8319cd714/public-docs/hub/faq.md)).
  Lost connections fail pending requests with `outcome: "unknown"` rather than replaying mutations
  ([connected hosts](https://github.com/getpaseo/paseo/blob/ba9fb410e9719588130dc6c7c9453cf8319cd714/docs/connected-hosts.md)).
- Billing: Paseo is free; hosted Hub Free is $0 with 50 agent runs a month and 1 seat, Pro $15 per seat per month
  ([Hub pricing](https://paseo.sh/hub)). Self-hosting Hub: `npx @getpaseo/hub` with embedded PGlite or PostgreSQL
  ([self-hosting](https://github.com/getpaseo/paseo/blob/ba9fb410e9719588130dc6c7c9453cf8319cd714/public-docs/hub/self-hosting/index.md)).

## Upstream docs copied

- `upstream/paseo/workspaces.md` — `public-docs/workspaces.md`, 71 lines. Projects (projects, workspaces, isolation).
- `upstream/paseo/connectivity.md` — `public-docs/connectivity.md`, 92 lines. Remote workers (SSH, relay, Tailscale).
- `upstream/paseo/connected-hosts.md` — `docs/connected-hosts.md`, 101 lines. Remote workers (daemon-to-daemon
  delegation, authority, recovery).
- `upstream/paseo/permissions.md` — `docs/permissions.md`, 63 lines. Teams (principals, permissions, Hub authority).
- `upstream/paseo/concepts.md` — `public-docs/hub/concepts.md`, 67 lines. Teams, collaboration, remote workers (Hub).
- `upstream/paseo/daemons.md` — `public-docs/hub/daemons.md`, 139 lines. Remote workers (enrollment, `hub.execute`,
  recovery).
- `upstream/paseo/orchestration.md` — `public-docs/orchestration.md`, 72 lines. Bots, summarized in round 1.
- `upstream/paseo/agent-profiles.md` — `public-docs/agent-profiles.md`, 55 lines. Bots, summarized in round 1.
