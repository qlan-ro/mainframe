# Vibe Kanban: teams, collaboration, projects, artifacts and remote workers

Vibe Kanban (BloopAI, Apache-2.0) is a local app, started with `npx vibe-kanban`, that runs coding agents in git
worktree "workspaces". Team features (organisations, shared projects, issues) and remote access need a server you host
yourself; the hosted cloud was shut down. Repo pinned at `09576b3`. Bots and agent configurations are covered in
round 1: [../vibe-kanban.md](../vibe-kanban.md).

## Teams, spaces and workspaces

See [upstream/vibe-kanban/cloud-index.md](../upstream/vibe-kanban/cloud-index.md),
[organizations.md](../upstream/vibe-kanban/organizations.md) and
[team-members.md](../upstream/vibe-kanban/team-members.md).

- The team unit is the **organisation**. It holds members, projects and shared settings. Every member sees and works on
  every project in it ([organisations](https://github.com/BloopAI/vibe-kanban/blob/09576b3e6589abe3ee11d090fc1abd506bc39272/docs/cloud/organizations.mdx)).
- First sign-in creates a **personal organisation** with an "Initial Project". It can't take members and can't be
  deleted (same source).
- Two roles: **Admin** manages members, roles, settings and deletion; **Member** has the same project and issue access
  but no organisation management. The last admin can't be demoted or removed
  ([team members](https://github.com/BloopAI/vibe-kanban/blob/09576b3e6589abe3ee11d090fc1abd506bc39272/docs/cloud/team-members.mdx)).
- Invitations go by email (needs `LOOPS_EMAIL_API_KEY` on the server) and expire after 7 days. Admins see and revoke
  pending invitations. A removed member loses access at once; their comments stay under their name (same source).
- Sign-in: GitHub or Google OAuth, or one bootstrap email and password set on the server. GitHub and Google accounts are
  separate users; account linking isn't supported. There is no "sign out everywhere"
  ([authentication](https://github.com/BloopAI/vibe-kanban/blob/09576b3e6589abe3ee11d090fc1abd506bc39272/docs/cloud/authentication.mdx)).
- Hosting: the app runs on each developer's machine. A self-hosted remote server (Postgres, ElectricSQL, web app) stores
  organisations, projects and issues; an optional relay server enables remote access. The app connects through
  `VK_SHARED_API_BASE` and `VK_SHARED_RELAY_API_BASE` ([self-hosting overview](https://github.com/BloopAI/vibe-kanban/blob/09576b3e6589abe3ee11d090fc1abd506bc39272/docs/self-hosting/overview.mdx),
  [deploy with Docker](https://github.com/BloopAI/vibe-kanban/blob/09576b3e6589abe3ee11d090fc1abd506bc39272/docs/self-hosting/deploy-docker.mdx)).
- Without a server the app works fully local with no account
  ([cloud overview](https://github.com/BloopAI/vibe-kanban/blob/09576b3e6589abe3ee11d090fc1abd506bc39272/docs/cloud/index.mdx)).

## Collaborative work

- Shared work happens on **issues**, not on agent sessions. Issues have multiple assignees, priority, tags, one level of
  sub-issues, and a comment thread with emoji reactions; authors edit or delete their own comments
  ([issues](https://github.com/BloopAI/vibe-kanban/blob/09576b3e6589abe3ee11d090fc1abd506bc39272/docs/cloud/issues.mdx)).
- The board has **Team** and **Personal** tabs ([issue management](https://github.com/BloopAI/vibe-kanban/blob/09576b3e6589abe3ee11d090fc1abd506bc39272/docs/issue-management.mdx)).
- Changes sync live to all members through ElectricSQL; the docs claim "no conflicts or manual merging"
  ([cloud overview](https://github.com/BloopAI/vibe-kanban/blob/09576b3e6589abe3ee11d090fc1abd506bc39272/docs/cloud/index.mdx), [deploy with Docker](https://github.com/BloopAI/vibe-kanban/blob/09576b3e6589abe3ee11d090fc1abd506bc39272/docs/self-hosting/deploy-docker.mdx)).
- An issue lists its linked workspaces with status (active, idle, completed), age and PR status. Any member can create
  or link a workspace from the issue ([issues](https://github.com/BloopAI/vibe-kanban/blob/09576b3e6589abe3ee11d090fc1abd506bc39272/docs/cloud/issues.mdx)). The server stores a workspace row with
  owner, issue, name and diff counts, not the transcript
  ([`db/workspaces.rs`](https://github.com/BloopAI/vibe-kanban/blob/09576b3e6589abe3ee11d090fc1abd506bc39272/crates/remote/src/db/workspaces.rs)).
- Sharing a session or watching another member's agent live: not documented. Agent sessions stay on the machine that
  runs them ([self-hosting overview](https://github.com/BloopAI/vibe-kanban/blob/09576b3e6589abe3ee11d090fc1abd506bc39272/docs/self-hosting/overview.mdx)).
- Code review is single-user: inline comments on the workspace diff are sent back to the agent
  ([reviewing code](https://github.com/BloopAI/vibe-kanban/blob/09576b3e6589abe3ee11d090fc1abd506bc39272/docs/reviewing-code.mdx), [changes](https://github.com/BloopAI/vibe-kanban/blob/09576b3e6589abe3ee11d090fc1abd506bc39272/docs/workspaces/changes.mdx)).
- Notifications: the local app has sound and browser push for task completion and "needs attention"
  ([general settings](https://github.com/BloopAI/vibe-kanban/blob/09576b3e6589abe3ee11d090fc1abd506bc39272/docs/settings/general.mdx)). The server keeps issue notifications (comment added, status,
  assignee, priority, title or description changed, reactions, deletion), issue followers and an email digest; these
  are in code only, not in the docs ([`notification.rs`](https://github.com/BloopAI/vibe-kanban/blob/09576b3e6589abe3ee11d090fc1abd506bc39272/crates/api-types/src/notification.rs),
  [`db/issue_followers.rs`](https://github.com/BloopAI/vibe-kanban/blob/09576b3e6589abe3ee11d090fc1abd506bc39272/crates/remote/src/db/issue_followers.rs),
  [`db/digest.rs`](https://github.com/BloopAI/vibe-kanban/blob/09576b3e6589abe3ee11d090fc1abd506bc39272/crates/remote/src/db/digest.rs)).
- Presence: not documented.
- Offline: local workspaces work offline; projects and issues need the server
  ([cloud overview](https://github.com/BloopAI/vibe-kanban/blob/09576b3e6589abe3ee11d090fc1abd506bc39272/docs/cloud/index.mdx)).
- Conflicts inside one workspace: several sessions share files and "the last write wins"
  ([multi-repo and sessions](https://github.com/BloopAI/vibe-kanban/blob/09576b3e6589abe3ee11d090fc1abd506bc39272/docs/workspaces/multi-repo-sessions.mdx)).

## Projects

See [upstream/vibe-kanban/workspaces-index.md](../upstream/vibe-kanban/workspaces-index.md) and
[multi-repo-sessions.md](../upstream/vibe-kanban/multi-repo-sessions.md).

- "Project" means two things:
  - Locally, a project is "a container that groups related repositories (configured once in Settings)"
    ([workspaces overview](https://github.com/BloopAI/vibe-kanban/blob/09576b3e6589abe3ee11d090fc1abd506bc39272/docs/workspaces/index.mdx)). Project settings override global settings
    ([projects and repositories](https://github.com/BloopAI/vibe-kanban/blob/09576b3e6589abe3ee11d090fc1abd506bc39272/docs/settings/projects-repositories.mdx)).
  - On the server, a project is a kanban board in an organisation, with issues, statuses and tags, a name and a colour.
    Deleting it removes its issues and comments ([projects](https://github.com/BloopAI/vibe-kanban/blob/09576b3e6589abe3ee11d090fc1abd506bc39272/docs/cloud/projects.mdx),
    [remote projects](https://github.com/BloopAI/vibe-kanban/blob/09576b3e6589abe3ee11d090fc1abd506bc39272/docs/settings/remote-projects.mdx)).
- A **workspace** is the unit of agent work: one task, one or more repositories each on its own git worktree and
  branch, several agent sessions, a terminal, notes and a preview browser
  ([workspaces overview](https://github.com/BloopAI/vibe-kanban/blob/09576b3e6589abe3ee11d090fc1abd506bc39272/docs/workspaces/index.mdx)).
- Multi-repo: a workspace can include several repositories, each with its own target branch, commits and PR; the diff
  view is unified ([multi-repo and sessions](https://github.com/BloopAI/vibe-kanban/blob/09576b3e6589abe3ee11d090fc1abd506bc39272/docs/workspaces/multi-repo-sessions.mdx)).
- Sessions within a workspace share files but not conversation history; each can use a different agent
  ([sessions](https://github.com/BloopAI/vibe-kanban/blob/09576b3e6589abe3ee11d090fc1abd506bc39272/docs/workspaces/sessions.mdx)).
- Per-repository setup, cleanup and dev-server scripts run in every workspace that uses the repository
  ([projects and repositories](https://github.com/BloopAI/vibe-kanban/blob/09576b3e6589abe3ee11d090fc1abd506bc39272/docs/settings/projects-repositories.mdx)).
- An issue becomes the agent's prompt when a workspace is created from it; "Create draft workspace immediately" links
  one at creation ([issue management](https://github.com/BloopAI/vibe-kanban/blob/09576b3e6589abe3ee11d090fc1abd506bc39272/docs/issue-management.mdx), [issues](https://github.com/BloopAI/vibe-kanban/blob/09576b3e6589abe3ee11d090fc1abd506bc39272/docs/cloud/issues.mdx)).
- Project-level instructions, knowledge or memory: not documented. Agent prompt additions live in agent configurations
  (`append_prompt`) ([agent configurations](https://github.com/BloopAI/vibe-kanban/blob/09576b3e6589abe3ee11d090fc1abd506bc39272/docs/settings/agent-configurations.mdx)).
- Project home screen: the kanban board and list view are the project's main screens
  ([kanban board](https://github.com/BloopAI/vibe-kanban/blob/09576b3e6589abe3ee11d090fc1abd506bc39272/docs/cloud/kanban-board.mdx), [list view](https://github.com/BloopAI/vibe-kanban/blob/09576b3e6589abe3ee11d090fc1abd506bc39272/docs/cloud/list-view.mdx)).

## Artifacts

- Agent output is code in the workspace worktree: reviewed as a diff, then turned into a PR or merged locally
  ([changes](https://github.com/BloopAI/vibe-kanban/blob/09576b3e6589abe3ee11d090fc1abd506bc39272/docs/workspaces/changes.mdx), [git operations](https://github.com/BloopAI/vibe-kanban/blob/09576b3e6589abe3ee11d090fc1abd506bc39272/docs/workspaces/git-operations.mdx)).
- The built-in preview browser shows the running dev server, with desktop, mobile and custom viewports
  ([browser testing](https://github.com/BloopAI/vibe-kanban/blob/09576b3e6589abe3ee11d090fc1abd506bc39272/docs/browser-testing.mdx)).
- Workspace notes are a per-workspace text area ([workspaces overview](https://github.com/BloopAI/vibe-kanban/blob/09576b3e6589abe3ee11d090fc1abd506bc39272/docs/workspaces/index.mdx)).
- The server stores file **attachments** on issues and comments: a blob with name, MIME type, size, hash, image
  dimensions, thumbnail and an optional expiry, served by presigned URL. Storage is Azure Blob (Azurite locally). Code
  only, not in the docs ([`attachment.rs`](https://github.com/BloopAI/vibe-kanban/blob/09576b3e6589abe3ee11d090fc1abd506bc39272/crates/api-types/src/attachment.rs),
  [remote README](https://github.com/BloopAI/vibe-kanban/blob/09576b3e6589abe3ee11d090fc1abd506bc39272/crates/remote/README.md)).
- PRs can be linked to issues ([cloud overview](https://github.com/BloopAI/vibe-kanban/blob/09576b3e6589abe3ee11d090fc1abd506bc39272/docs/cloud/index.mdx)).
- A separate `review` CLI turns a GitHub PR, optionally with a linked Claude Code session, into a narrative summary on a
  review server; the hosted service is gone and it now takes a self-hosted URL
  ([`review/src/main.rs`](https://github.com/BloopAI/vibe-kanban/blob/09576b3e6589abe3ee11d090fc1abd506bc39272/crates/review/src/main.rs)).
- Versioning, publishing or a document library: not documented.

## Remote workers and shared cloud

See [upstream/vibe-kanban/remote-access.md](../upstream/vibe-kanban/remote-access.md) and
[overview.md](../upstream/vibe-kanban/overview.md).

- Agents run only where `npx vibe-kanban` runs: each developer's machine. No containers, VMs or cloud sandboxes are
  documented ([self-hosting overview](https://github.com/BloopAI/vibe-kanban/blob/09576b3e6589abe3ee11d090fc1abd506bc39272/docs/self-hosting/overview.mdx)).
- **Remote access** lets another device (for example a phone browser) reach a host machine through the self-hosted
  relay. The host signs in, shows a pairing code under Settings → Remote Access; the client signs in to the server web
  app with the same account, picks the host and enters the code. The client then lists that host's workspaces
  ([remote access](https://github.com/BloopAI/vibe-kanban/blob/09576b3e6589abe3ee11d090fc1abd506bc39272/docs/remote-access.mdx)).
- Pairing uses a SPAKE2 enrollment code and Ed25519 keys. From 0.1.47 every relayed request except pairing must carry
  a valid signature from a paired device ([remote access](https://github.com/BloopAI/vibe-kanban/blob/09576b3e6589abe3ee11d090fc1abd506bc39272/docs/remote-access.mdx),
  [`trusted-key-auth`](https://github.com/BloopAI/vibe-kanban/blob/09576b3e6589abe3ee11d090fc1abd506bc39272/crates/trusted-key-auth/src/lib.rs)).
- Transport: WebRTC data channel first, relay WebSocket as fallback
  ([`open_remote_editor.rs`](https://github.com/BloopAI/vibe-kanban/blob/09576b3e6589abe3ee11d090fc1abd506bc39272/crates/server/src/routes/host_relay/open_remote_editor.rs),
  [`relay-webrtc`](https://github.com/BloopAI/vibe-kanban/blob/09576b3e6589abe3ee11d090fc1abd506bc39272/crates/relay-webrtc/src/lib.rs)). The host also embeds an SSH and SFTP server reachable over the
  relay, authenticated by the client's key, used to open a remote workspace in a local editor
  ([`embedded-ssh`](https://github.com/BloopAI/vibe-kanban/blob/09576b3e6589abe3ee11d090fc1abd506bc39272/crates/embedded-ssh/src/lib.rs)).
- The relay needs wildcard DNS and TLS for `*.relay.<domain>` ([deploy with Docker](https://github.com/BloopAI/vibe-kanban/blob/09576b3e6589abe3ee11d090fc1abd506bc39272/docs/self-hosting/deploy-docker.mdx)).
- Who can use a host: the docs describe only the owner's own devices. The `hosts` table has a
  `shared_with_organization_id` column and the access query admits members of that organisation, but registration
  always writes NULL and no UI or doc sets it
  ([migration](https://github.com/BloopAI/vibe-kanban/blob/09576b3e6589abe3ee11d090fc1abd506bc39272/crates/remote/migrations/20260226100000_relay_hosts_and_sessions.sql),
  [`db/hosts.rs`](https://github.com/BloopAI/vibe-kanban/blob/09576b3e6589abe3ee11d090fc1abd506bc39272/crates/remote/src/db/hosts.rs),
  [relay `hosts.rs`](https://github.com/BloopAI/vibe-kanban/blob/09576b3e6589abe3ee11d090fc1abd506bc39272/crates/relay-tunnel/src/server_bin/db/hosts.rs)).
- What syncs: issues, projects and workspace metadata through the server. Repos, files, secrets and session state stay
  on the host. Session hand-off between devices is remote control of the same host, not migration
  ([self-hosting overview](https://github.com/BloopAI/vibe-kanban/blob/09576b3e6589abe3ee11d090fc1abd506bc39272/docs/self-hosting/overview.mdx)).
- Hostname access without the relay (LAN, Tailscale, Cloudflare Tunnel, ngrok) works after adding the name to
  `VK_ALLOWED_HOSTS` (same source).
- Offline host: not documented beyond the host status `online`/`offline` in the schema.
- Billing: none; the paid hosted plans ended with the shutdown ([round 1](../vibe-kanban.md)).
- Self-hosting: Docker Compose for the remote server, Postgres, ElectricSQL and the optional relay
  ([deploy with Docker](https://github.com/BloopAI/vibe-kanban/blob/09576b3e6589abe3ee11d090fc1abd506bc39272/docs/self-hosting/deploy-docker.mdx)).

## Upstream docs copied

Apache-2.0, confirmed with `LICENSE` at the pinned SHA. Docs-site links inside the copies (for example
`/self-hosting/overview`) resolve to repo paths without the `docs/` prefix and the `.mdx` extension, so some point at
missing files.

- `upstream/vibe-kanban/overview.md`: `docs/self-hosting/overview.mdx`, 110 lines. Teams (hosting, sign-in), remote.
- `upstream/vibe-kanban/remote-access.md`: `docs/remote-access.mdx`, 68 lines. Remote workers (pairing, relay).
- `upstream/vibe-kanban/cloud-index.md`: `docs/cloud/index.mdx`, 158 lines. Teams, collaboration (local vs cloud).
- `upstream/vibe-kanban/organizations.md`: `docs/cloud/organizations.mdx`, 224 lines. Teams (organisations, roles).
- `upstream/vibe-kanban/team-members.md`: `docs/cloud/team-members.mdx`, 285 lines. Teams (invitations, roles, removal).
- `upstream/vibe-kanban/workspaces-index.md`: `docs/workspaces/index.mdx`, 129 lines. Projects (workspace, repo,
  session).
- `upstream/vibe-kanban/multi-repo-sessions.md`: `docs/workspaces/multi-repo-sessions.mdx`, 183 lines. Projects
  (multi-repo, parallel sessions, conflicts).
- `upstream/vibe-kanban/agent-configurations.md`: `docs/settings/agent-configurations.mdx`, 325 lines. The agent
  configuration doc round 1 summarized.
