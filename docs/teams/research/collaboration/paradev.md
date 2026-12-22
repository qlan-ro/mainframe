# Paradev: teams, collaboration, projects, artifacts and remote workers

Paradev (formerly Superset) is a desktop app, CLI and mobile app for running CLI coding agents in parallel, one git
worktree per workspace. MIT licence. Local-first, with a hosted Paradev service for accounts, organizations, a relay,
Pages and paid cloud workspaces. Repo pinned at `53f4b34`. Round 1 (bots): [../paradev.md](../paradev.md).

Docs pages live under `apps/docs/content/docs/` and are published at `https://docs.paradev.com/<page>`.

## Teams, spaces and workspaces

- **Unit: the organization.** Sign-in creates an account (GitHub and Google sign-ins are separate accounts even with
  the same email) inside an organization; a user can belong to several and switch per window or per CLI call
  ([faq](https://github.com/ParadevAI/Paradev/blob/53f4b348e03c081871cdf672e44d1b520c948521/apps/docs/content/docs/faq.mdx),
  [multiple windows](https://github.com/ParadevAI/Paradev/blob/53f4b348e03c081871cdf672e44d1b520c948521/apps/docs/content/docs/multiple-windows.mdx),
  [CLI `organization switch`](https://github.com/ParadevAI/Paradev/blob/53f4b348e03c081871cdf672e44d1b520c948521/apps/docs/content/docs/cli/cli-reference.mdx)).
- **Roles:** owner, admin, member, in that order; an actor can only invite or change roles up to their own level
  ([roles.ts](https://github.com/ParadevAI/Paradev/blob/53f4b348e03c081871cdf672e44d1b520c948521/packages/shared/src/auth/roles/roles.ts),
  [InviteMemberDialog](https://github.com/ParadevAI/Paradev/blob/53f4b348e03c081871cdf672e44d1b520c948521/apps/desktop/src/renderer/routes/_authenticated/components/InviteMemberDialog/InviteMemberDialog.tsx)).
  The invitations page itself is not documented in the docs site.
- **Teams inside an organization:** `teams`, `team_members` and `invitations` (with an optional `team_id`) tables
  ([auth schema](https://github.com/ParadevAI/Paradev/blob/53f4b348e03c081871cdf672e44d1b520c948521/packages/db/src/schema/auth.ts)).
  Members, workspaces and automations can be assigned to a team
  ([changelog 2026-05-18](https://github.com/ParadevAI/Paradev/blob/53f4b348e03c081871cdf672e44d1b520c948521/apps/marketing/content/changelog/2026-05-18-teams-slack-sdk-workspaces.mdx)).
- **Per-resource access, not org-wide by default:**
  - Hosts: only the starter has access until they **Add member**; host owners promote or remove members
    ([remote access](../upstream/paradev/remote-access.md)).
  - Cloud workspaces: shared with users or teams; only the creator changes sharing
    ([CLI `workspaces share`](https://github.com/ParadevAI/Paradev/blob/53f4b348e03c081871cdf672e44d1b520c948521/apps/docs/content/docs/cli/cli-reference.mdx)).
  - Environments: **Only you** or **Organization** ([cloud workspaces](../upstream/paradev/cloud-workspaces.md)).
  - Pages: only you, organization (default) or anyone with the link ([pages](../upstream/paradev/pages.md)).
  - Organization plugins: install permission per role
    ([organization plugins](https://github.com/ParadevAI/Paradev/blob/53f4b348e03c081871cdf672e44d1b520c948521/apps/docs/content/docs/plugins/organization-plugins.mdx)).
- **Deleting a project** is allowed to an org owner or the device owner; the dialog shows what other people have
  running on each device and asks for the project name when someone else has agents running
  ([workspaces](../upstream/paradev/workspaces.md)).
- **Hosting:** the backend (API, relay, realtime, web) is in the repo under `apps/`, but self-hosting it is not
  documented. Enterprise tier adds SAML SSO, SCIM and audit logs
  ([multiplayer guide](https://github.com/ParadevAI/Paradev/blob/53f4b348e03c081871cdf672e44d1b520c948521/apps/marketing/content/category/multiplayer-coding-agents.mdx)).
- **CLI sign-in** uses OAuth device code + PKCE, or an API key for headless hosts
  ([changelog 2026-05-18](https://github.com/ParadevAI/Paradev/blob/53f4b348e03c081871cdf672e44d1b520c948521/apps/marketing/content/changelog/2026-05-18-teams-slack-sdk-workspaces.mdx),
  [remote access](../upstream/paradev/remote-access.md)).

## Collaborative work

- **Sharing is at the workspace (machine) level, not the chat.** A shared cloud workspace gives the teammate full
  access: terminals, the agent session, diff and browser, and they can prompt the agent, not only read
  ([multiplayer guide](https://github.com/ParadevAI/Paradev/blob/53f4b348e03c081871cdf672e44d1b520c948521/apps/marketing/content/category/multiplayer-coding-agents.mdx)).
  A read-only viewer role is not documented.
- **Shared hosts:** members granted access to a host see its workspaces in the Device filter and use terminals, agent
  runs and diffs through the relay. The docs warn that anyone granted access reaches everything the host can,
  including agent sign-ins ([remote access](../upstream/paradev/remote-access.md),
  [bring your own cloud](../upstream/paradev/bring-your-own-cloud.md)).
- **Hand-off between agents, not people:** fork a session natively or "Continue with another agent", which seeds a new
  session with the last 36,000 characters of terminal context and warns that nothing is redacted
  ([agent sessions](../upstream/paradev/agent-sessions.md)).
- **Team automations:** runs land in a live workspace "you or a teammate can open, review, and continue". The list has
  **Mine** and **Team** tabs; team automations are read-only to non-owners
  ([automations](../upstream/paradev/automations.md)).
- **Comments and review:**
  - Pages: pinned comments on page elements; a listening agent picks them up, republishes and resolves threads
    ([pages](../upstream/paradev/pages.md)).
  - Code: PR review comments in a Review tab; selected diff lines can be sent to a running or new agent session,
    posting to GitHub optional
    ([diff viewer](https://github.com/ParadevAI/Paradev/blob/53f4b348e03c081871cdf672e44d1b520c948521/apps/docs/content/docs/diff-viewer.mdx)).
  - Mobile: line comments collected into a review and sent to an agent session
    ([mobile](https://github.com/ParadevAI/Paradev/blob/53f4b348e03c081871cdf672e44d1b520c948521/apps/docs/content/docs/mobile.mdx)).
- **Assignment:** tasks have an assignee, synced from Linear or created natively; "Run in workspace" creates one
  workspace per task with the task as prompt
  ([tasks](https://github.com/ParadevAI/Paradev/blob/53f4b348e03c081871cdf672e44d1b520c948521/apps/docs/content/docs/tasks.mdx)).
- **Status and notifications:** lifecycle hooks report started, waiting and finished; board lanes Idle, Working,
  Needs attention, Finished · unread, In review, Merged, Deleted
  ([agent status](https://github.com/ParadevAI/Paradev/blob/53f4b348e03c081871cdf672e44d1b520c948521/apps/docs/content/docs/agent-status.mdx),
  [workspaces](../upstream/paradev/workspaces.md)). Mobile push notifications are "coming"
  ([faq](https://github.com/ParadevAI/Paradev/blob/53f4b348e03c081871cdf672e44d1b520c948521/apps/docs/content/docs/faq.mdx)).
- **Same workspace in two windows:** tabs and panes sync, selection stays local
  ([multiple windows](https://github.com/ParadevAI/Paradev/blob/53f4b348e03c081871cdf672e44d1b520c948521/apps/docs/content/docs/multiple-windows.mdx)).
- **Presence** (who is viewing a workspace) is not documented beyond "no one viewing" counting toward cloud idle stop.
- **Conflict handling:** no merge model for shared work; integration is through branches and PRs
  ([model](../upstream/paradev/superset-model.md)). Page `shared` storage is last-writer-wins
  ([pages](../upstream/paradev/pages.md)).
- **Offline:** restoring an archived workspace is unavailable while its device is offline
  ([workspaces](../upstream/paradev/workspaces.md)); automation runs fail if the target device isn't relay-connected
  at fire time ([troubleshooting](https://github.com/ParadevAI/Paradev/blob/53f4b348e03c081871cdf672e44d1b520c948521/apps/docs/content/docs/troubleshooting.mdx)).

## Projects

See [upstream/paradev/superset-model.md](../upstream/paradev/superset-model.md) and
[upstream/paradev/workspaces.md](../upstream/paradev/workspaces.md).

- **A project is a git repo** registered from a local folder or Git URL; a project must be a git repository
  ([faq](https://github.com/ParadevAI/Paradev/blob/53f4b348e03c081871cdf672e44d1b520c948521/apps/docs/content/docs/faq.mdx)).
  It holds lifecycle scripts (setup, teardown, Run) in `.paradev/config.json`, with per-machine overrides
  ([setup scripts](https://github.com/ParadevAI/Paradev/blob/53f4b348e03c081871cdf672e44d1b520c948521/apps/docs/content/docs/setup-teardown-scripts.mdx)),
  plus naming instructions and sparse-checkout folders in project settings
  ([monorepos](https://github.com/ParadevAI/Paradev/blob/53f4b348e03c081871cdf672e44d1b520c948521/apps/docs/content/docs/using-monorepos.mdx)).
- **One cloud project record per repo, shared across the organization.** The first machine runs `projects create`;
  every later machine runs `projects setup <id>` to attach. Projects are host-owned
  ([host server](https://github.com/ParadevAI/Paradev/blob/53f4b348e03c081871cdf672e44d1b520c948521/apps/docs/content/docs/cli/host-server.mdx)).
  Cross-machine identity is tied to GitHub, so non-GitHub repos can appear twice
  ([faq](https://github.com/ParadevAI/Paradev/blob/53f4b348e03c081871cdf672e44d1b520c948521/apps/docs/content/docs/faq.mdx)).
- **Workspaces** are worktrees (local) or clones (cloud), one branch each, created from a new branch, existing branch
  or PR. Existing worktrees can be imported. Archive keeps 7 days and saves uncommitted work to
  `refs/paradev/archived/<id>` before deleting.
- **Sessions = workspaces without a project:** a git-initialized scratch folder under `~/.paradev/sessions`.
- **Multiple repos:** a cloud environment holds 1–20 repos, same branch name in each; the primary repo's config wins
  ([cloud workspaces](../upstream/paradev/cloud-workspaces.md)).
- **Overview screens:** a Workspaces page with Board (default) and List views across projects, filterable by project,
  agent, PR state and device; projects can be grouped and workspaces pinned. No per-project home is documented.
- **Instructions, knowledge, memory:** no project-level knowledge store or memory. Skills come from the Paradev plugin
  and organization plugins (round 1).

## Artifacts

See [upstream/paradev/pages.md](../upstream/paradev/pages.md). Key facts:

- **Pages** are agent-published HTML (one file or a directory with `index.html` and assets), hosted by Paradev,
  published with `paradev pages publish` or MCP tools.
- **Versioning:** republishing the same source path from the same workspace makes a new version at the same link;
  versions can be previewed, pulled or duplicated into a private copy. The share link follows the latest version or
  is pinned to one.
- **Visibility:** only you, organization (default) or public link; public readers can't comment or see history.
- **Feedback loop:** element-pinned comments are delivered to "listening agents" (on any device), which republish and
  resolve threads. The page creator manages which agents listen.
- **Per-viewer storage** (`window.superset.storage`) with `slot`, `private` and `shared` scopes, 20 MiB per page, and
  **plugin tool calls run as the viewer** with per-page consent.
- Pages are listed per workspace and project, and can be archived without breaking links.
- Other outputs are branches and PRs; the diff viewer and PR pane review them
  ([pull requests](https://github.com/ParadevAI/Paradev/blob/53f4b348e03c081871cdf672e44d1b520c948521/apps/docs/content/docs/pull-requests.mdx)).
  Editable non-HTML documents are not documented.

## Remote workers and shared cloud

See [upstream/paradev/remote-access.md](../upstream/paradev/remote-access.md),
[upstream/paradev/cloud-workspaces.md](../upstream/paradev/cloud-workspaces.md) and
[upstream/paradev/bring-your-own-cloud.md](../upstream/paradev/bring-your-own-cloud.md). Key facts:

- **Every machine runs a host service** (`paradev start`), an HTTP server bound to `127.0.0.1` with state in
  `~/.paradev/host/<organizationId>/`. Terminals live in a separate terminal daemon, so they survive app quit,
  updates and host restarts
  ([host server](https://github.com/ParadevAI/Paradev/blob/53f4b348e03c081871cdf672e44d1b520c948521/apps/docs/content/docs/cli/host-server.mdx),
  [keep agents running](https://github.com/ParadevAI/Paradev/blob/53f4b348e03c081871cdf672e44d1b520c948521/apps/docs/content/docs/keep-agents-running.mdx)).
- **Three places agents run:**
  1. Your machine (Free plan).
  2. Another host you add through Remote Access (Pro): a Mac mini, a Linux server or your own cloud server.
  3. A Paradev-run cloud sandbox (paid plans).
- **Registration and auth:** enable the desktop toggle (typing a confirmation phrase; it restarts the host), or run
  `paradev auth login` + `paradev start --daemon`, or use an API key for headless hosts; the host claims itself to the
  key's user. **Settings → Hosts → Set up a host over SSH** runs `paradev hosts add` in an embedded terminal.
- **Who can use it:** a host is private to its starter until shared per member; host owners can promote members.
  Cloud workspaces are shared per user or team; environments per organization.
- **Transport:** all remote traffic (terminal, agent runs, diffs, forwarded ports) goes through Paradev Relay, so hosts
  need no inbound ports. Ports the workspace started are forwarded to the same local port over one tunnel per
  selected workspace; TCP only.
- **What syncs:** nothing is copied between devices; clients view the host. Cloud workspaces clone repos through the
  Paradev GitHub App; environment variables and secrets go into the sandbox, but agent and GitHub credentials never
  do: a proxy adds them to outgoing requests. Agents use the member's own provider sign-in; Paradev never proxies
  model calls.
- **Session movement between devices:** none needed; desktop, mobile and other desktops open the same workspace on
  its host. A laptop that sleeps or quits the app goes offline in the mobile app; the standalone CLI host keeps it
  reachable while the app is closed.
- **Cloud lifecycle and billing:** machine sizes Small to 2X-Large (2 GB RAM per vCPU, 64 GB disk), metered in
  GB-hours per organization with a usage limit; idle stop after about an hour with no viewer and no agent working,
  files kept 30 days; "Save as environment" snapshots a set-up workspace as a template.
- **Self-hosting:** Bring Your Own Cloud runs the host on your Linux server, but it still registers with the Paradev
  relay and API. Self-hosting the relay or API is not documented.

## Upstream docs copied

All from `apps/docs/content/docs/` at `53f4b34`, MIT.

- `upstream/paradev/superset-model.md` — `superset-model.mdx`, 35 lines — projects, workspaces, devices (overview).
- `upstream/paradev/workspaces.md` — `workspaces.mdx`, 149 lines — projects, worktrees, sessions, archive, project
  deletion with other people's running work.
- `upstream/paradev/cloud-workspaces.md` — `cloud-workspaces.mdx`, 141 lines — remote workers, environments, machine
  sizes, billing, credentials.
- `upstream/paradev/remote-access.md` — `remote-access.mdx`, 125 lines — remote workers, relay, SSH host setup,
  granting teammates access, port forwarding.
- `upstream/paradev/bring-your-own-cloud.md` — `bring-your-own-cloud.mdx`, 105 lines — remote workers, self-run host,
  security.
- `upstream/paradev/pages.md` — `pages.mdx`, 177 lines — artifacts, sharing, comments to agents, versions, storage.
- `upstream/paradev/agent-sessions.md` — `agent-sessions.mdx`, 81 lines — collaboration (fork, hand-off to another
  agent, resume).
- `upstream/paradev/orchestration.md` — `orchestration.mdx`, 37 lines — bots (coordinator skill, summarized in round 1).
- `upstream/paradev/automations.md` — `automations.mdx`, 206 lines — bots and team automations (summarized in round 1),
  device targeting.
