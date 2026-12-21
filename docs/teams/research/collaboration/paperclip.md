# Paperclip: teams, collaboration, projects, artifacts and remote workers

Paperclip is a Node.js server and React web app that runs a "company" of AI agents. The code is MIT. It is self-hosted
(local trusted mode or an authenticated server) or hosted in an invitation-only Paperclip Cloud beta. Repo pinned at
`3d982de`. The docs site [docs.paperclip.ing](https://docs.paperclip.ing/) is built from
[paperclipai/paperclip-docs](https://github.com/paperclipai/paperclip-docs/tree/4d266fe174b265ce4f52db72645a1e1e4bb6b714)
at `4d266fe`, which is CC BY-NC-ND 4.0, so those pages are linked and summarized, never copied. Round 1 (bots):
[../paperclip.md](../paperclip.md).

## Teams, spaces and workspaces

- **Unit.** The top-level unit is a company (the docs also say organization). One instance can run several companies.
  Each company has a goal, agents on an org chart, budgets and a task tree
  ([core concepts](https://github.com/paperclipai/paperclip/blob/3d982deadd3d17bc7181ee7c5420f68110e5b32d/docs/start/core-concepts.md)).
- **People and agents share one membership model.** Both are principals. An invite link can onboard a human or an agent,
  a join request can come from either, and permission grants attach to either in the same way
  ([Members & Access](https://docs.paperclip.ing/guides/org/members-and-access/)).
- **Roles and grants.** Company roles are Owner, Admin, Operator (the invite default) and Viewer. A role is a bundle of
  permissions; single grants can be added on top and survive role changes. Human roles are separate from the agent org
  chart ([Members & Access](https://docs.paperclip.ing/guides/org/members-and-access/),
  [Roles](https://docs.paperclip.ing/administration/roles-and-permissions/)).
- **Instance admin** sits above companies, can administer every company on the install and decides which companies each
  user can reach. The first one is set through a board-claim flow
  ([Members & Access](https://docs.paperclip.ing/guides/org/members-and-access/)).
- **Invitations.** Self-hosted instances use in-app invite links with states `active`, `revoked`, `accepted` and
  `expired`. Human invitees get the chosen role after sign-in; agent invitations go through a join request that a board
  user approves, then a one-time claim secret for the agent's API key. See
  [upstream/paperclip/invite-flow.md](../upstream/paperclip/invite-flow.md). On Paperclip Cloud, the **Invite people**
  button sends Cloud organization owners and admins to the Cloud **People** settings instead
  ([Members & Access](https://docs.paperclip.ing/guides/org/members-and-access/)).
- **Hosting and sign-in.** Two runtime modes: `local_trusted` (loopback, no login, one operator) and `authenticated`
  (Better Auth sessions), the latter with `private` or `public` exposure. Reachability is a separate bind setting:
  `loopback`, `lan`, `tailnet` or `custom`. Cloud-managed instances hand sign-in to Paperclip Cloud and return to the
  same task. See [upstream/paperclip/DEPLOYMENT-MODES.md](../upstream/paperclip/DEPLOYMENT-MODES.md).
- **Hosted beta.** Invitation-only. Sign in with Google, GitHub or email, create an organization, name a first agent and
  connect Claude or OpenAI ([Hosted beta](https://docs.paperclip.ing/hosted-beta/)). Cloud stacks are dedicated
  instances per tenant: Cloud stack Admins can change experimental settings "on their dedicated instance"
  ([DEPLOYMENT-MODES](../upstream/paperclip/DEPLOYMENT-MODES.md)).
- **Multi-device.** The web app is responsive; there is no native mobile app
  ([README](https://github.com/paperclipai/paperclip/blob/3d982deadd3d17bc7181ee7c5420f68110e5b32d/README.md),
  [round 1](../paperclip.md)). The CLI authorizes through a browser approval page and stores a board key
  ([DEPLOYMENT-MODES](../upstream/paperclip/DEPLOYMENT-MODES.md)).
- **Member profiles** at `/u/<user-slug>` show a person's activity, token usage and cost by agent and provider
  ([Members & Access](https://docs.paperclip.ing/guides/org/members-and-access/)).
- **Team packages.** A team catalog previews and installs a package of agents, skills, projects and routines into a
  company, currently through the CLI/API
  ([feature map: teams](https://github.com/paperclipai/paperclip/blob/3d982deadd3d17bc7181ee7c5420f68110e5b32d/maps/feature-map/teams.md)).

## Collaborative work

- **Company-open by default, private on request.** Tasks and projects are visible to the whole company unless marked
  private. A private task is readable by its responsible user, creator, assignee, task grantees and members of its
  private project. Sharing a task grants access to it and its descendants, not to parents or siblings. Owners and
  admins don't inherit access; they must use an audited `?breakGlass=true` read that posts a notice on the task. See
  [upstream/paperclip/ISSUE-PRIVACY.md](../upstream/paperclip/ISSUE-PRIVACY.md).
- **Agent access is intersected with the person.** A run's authority is the intersection of the agent and the run's
  responsible user, so reusing an agent doesn't pass one person's private access to another
  ([ISSUE-PRIVACY](../upstream/paperclip/ISSUE-PRIVACY.md)). Agent writes land only if the responsible user is
  authorized, with an attribution chip ([round 1](../paperclip.md)).
- **Chats.** Each person has their own conversation with each agent. "Teammates can read your conversation with an agent,
  but only you can send messages in it." Conversations follow company task visibility
  ([Agent Chat](https://docs.paperclip.ing/experimental/agent-chat/)). A gated "conference room" board chat is a
  separate surface
  ([feature map: agent chat](https://github.com/paperclipai/paperclip/blob/3d982deadd3d17bc7181ee7c5420f68110e5b32d/maps/feature-map/agent-chat.md)).
- **Shared task threads.** On a chat-style task, teammates' comments show with their name and avatar. A person's own
  queued messages stay theirs; a board user can discard a message an agent queued
  ([Chat-style tasks](https://docs.paperclip.ing/experimental/task-chat/)).
- **Hand-off and assignment.** Tasks have one assignee at a time, agent or person. Moving to `in_progress` needs an
  atomic checkout; a second claimant gets `409 Conflict`. Authorized users can reassign any task
  ([core concepts](https://github.com/paperclipai/paperclip/blob/3d982deadd3d17bc7181ee7c5420f68110e5b32d/docs/start/core-concepts.md)).
  User assignment requires active company membership
  ([DEPLOYMENT-MODES](../upstream/paperclip/DEPLOYMENT-MODES.md)).
- **Reviews.** Opt-in "required quality review" needs a human verdict bound to an exact document revision or attachment
  hash; a replaced file needs a fresh review
  ([feature map: agent chat](https://github.com/paperclipai/paperclip/blob/3d982deadd3d17bc7181ee7c5420f68110e5b32d/maps/feature-map/agent-chat.md)).
  Approvals, questions and decisions go to a ranked Inbox ([round 1](../paperclip.md)).
- **Comments on documents.** Inline threads anchored to a passage, authored by people or agents, with resolve/reopen,
  deep links and reactions. Anchors re-attach as agents edit and degrade to **stale** or **orphaned** instead of moving
  to the wrong text. A **Question** reaction on a task document wakes the assigned agent (at most three wakes per task
  in ten minutes) ([Artifacts](https://docs.paperclip.ing/guides/day-to-day/artifacts/)).
- **Notifications.** In-app toasts for tasks you created, commented on, were assigned or mentioned in
  ([round 1](../paperclip.md)). Chat and Slack/Discord notifier plugins are non-member principals and can never carry
  private task content ([ISSUE-PRIVACY](../upstream/paperclip/ISSUE-PRIVACY.md)).
- **Presence.** Not documented.
- **Conflict handling.** Atomic task checkout (above). Stale document writes are rejected and restores create a new
  revision
  ([feature map: documents](https://github.com/paperclipai/paperclip/blob/3d982deadd3d17bc7181ee7c5420f68110e5b32d/maps/feature-map/documents-artifacts.md)).
- **Offline.** On the hosted beta, agents keep working when the browser is closed or the computer is offline
  ([Hosted beta](https://docs.paperclip.ing/hosted-beta/)). Offline editing in the client is not documented.

## Projects

- **What it is.** A project groups tasks and binds them to a place: repositories, a working directory, a budget and
  execution workspaces. Every task lives under a project; goals sit above
  ([Projects](https://docs.paperclip.ing/guides/projects-workflow/projects/)). A task can also have its own workspace
  without a project ([Workspaces](https://docs.paperclip.ing/guides/projects-workflow/workspaces/)).
- **Tabs.** Tasks, Workspaces, Configuration and Budget, plus plugin tabs such as Files. The old Overview URL now opens
  Configuration; there is no separate project home
  ([Projects](https://docs.paperclip.ing/guides/projects-workflow/projects/),
  [feature map: projects](https://github.com/paperclipai/paperclip/blob/3d982deadd3d17bc7181ee7c5420f68110e5b32d/maps/feature-map/projects.md)).
- **What it holds.** Source repos (several GitHub repos; one workspace is primary), a local folder, environment
  variables (secrets masked), storage choice, execution workspace settings and a budget
  ([Projects](https://docs.paperclip.ing/guides/projects-workflow/projects/)). Adding a GitHub repo imports that repo's
  skills into the company library in the background (same page). See
  [upstream/paperclip/project-repositories.md](../upstream/paperclip/project-repositories.md).
- **Privacy.** A project can be **Private** with its own access-member list; new tasks in it are private
  ([Projects](https://docs.paperclip.ing/guides/projects-workflow/projects/)).
- **Personal navigation.** Joining or leaving a project only changes your sidebar, not access. Pins in the Coordinator
  workspace are stored in the browser and don't follow you to another device
  ([Projects](https://docs.paperclip.ing/guides/projects-workflow/projects/),
  [Members & Access](https://docs.paperclip.ing/guides/org/members-and-access/)).
- **Worktrees.** With isolated workspaces on, a task can get a new git worktree, reuse another task's workspace, or use
  the project's primary checkout. Settings include base ref, branch template, worktree parent dir, provision and
  teardown commands. Subtasks can't reuse their parent's workspace
  ([Workspaces](https://docs.paperclip.ing/guides/projects-workflow/workspaces/)). Runtime services (dev servers) and
  one-shot jobs are configured per workspace. See
  [upstream/paperclip/execution-workspaces-and-runtime-services.md](../upstream/paperclip/execution-workspaces-and-runtime-services.md).
- **Several repos in one task.** Extra project repositories are checked out under `.paperclip-repositories/`.
  @-mentioning another project in a task attaches up to 10 more projects' repos, skipping ones the task can't read
  ([Workspaces](https://docs.paperclip.ing/guides/projects-workflow/workspaces/)).
- **Nesting.** Project nesting is not documented; tasks form the hierarchy, with goals above projects
  ([core concepts](https://github.com/paperclipai/paperclip/blob/3d982deadd3d17bc7181ee7c5420f68110e5b32d/docs/start/core-concepts.md)).
- **Background repo authorization.** For a private repo, a member authorizes the project with their own GitHub
  connection for work that has no task (for example a storage plugin preparing workspaces). Paperclip never falls back
  to someone else's connection ([Projects](https://docs.paperclip.ing/guides/projects-workflow/projects/)).
- **Moving a company.** Cloud Sync, which pushed a local company into a Cloud stack, was retired. Moving a company to
  another instance, hosted included, is now Export and Import
  ([Cloud Sync (retired)](https://docs.paperclip.ing/experimental/cloud-sync/)). Import isn't available in the hosted
  beta ([Hosted beta](https://docs.paperclip.ing/hosted-beta/)).

## Artifacts

- **Kinds.** Three outputs show as one list: keyed task **documents** (versioned, with revisions and restore),
  **attachments** (any file on a task, from people or agents) and **work products** (formal task outputs)
  ([Artifacts](https://docs.paperclip.ing/guides/day-to-day/artifacts/)).
- **Where.** A company-wide **Artifacts** page with stacks grouped by task, and an Artifacts tab on each task. People can
  upload or drop files there; Markdown imports become task documents
  ([Artifacts](https://docs.paperclip.ing/guides/day-to-day/artifacts/)).
- **Delivery rule.** Deliverables must be uploaded to the task; a path in the agent's workspace isn't enough, because
  cloud users and reviewers can't reach the agent's disk. Native runs register files with `register_deliverable`
  (path, size, SHA-256, idempotency key). See
  [upstream/paperclip/AGENT-ARTIFACTS.md](../upstream/paperclip/AGENT-ARTIFACTS.md).
- **Previews.** HTML opens rendered in a sandboxed iframe with a strict CSP (no network, no same-origin); CSV renders as
  a table. See [upstream/paperclip/html-artifact-previews.md](../upstream/paperclip/html-artifact-previews.md).
- **Access.** Artifacts are scoped to the company and follow task privacy
  ([Artifacts](https://docs.paperclip.ing/guides/day-to-day/artifacts/),
  [ISSUE-PRIVACY](../upstream/paperclip/ISSUE-PRIVACY.md)).
- **Publishing outside Paperclip.** Not documented.

## Remote workers and shared cloud

- **Default.** Agent runs execute on the Paperclip host
  ([Environments](https://docs.paperclip.ing/experimental/environments/)).
- **Environments (experimental).** Named execution targets: **Local**, **SSH** (a machine you own) or **Sandbox** from a
  provider plugin. One can be the instance default; agents can override it. Projects don't choose an environment, only
  storage. The environment catalog is instance-scoped and only board operators can manage it
  ([Environments](https://docs.paperclip.ing/experimental/environments/),
  [feature map](https://github.com/paperclipai/paperclip/blob/3d982deadd3d17bc7181ee7c5420f68110e5b32d/maps/feature-map/execution-environments.md)).
- **Sandbox providers.** boxd, Cloudflare, Daytona, exe.dev, E2B, CreateOS, Modal, Novita and self-hosted Kubernetes,
  installed as plugins. Some support reusable leases and custom images built in a browser terminal
  ([Sandbox providers](https://docs.paperclip.ing/reference/adapters/sandbox-providers/)).
- **SSH pairing over Tailscale.** A Tailscale connector joins Paperclip to your tailnet as a separate device. **Prepare
  machine pairing** generates a fresh key in Paperclip's vault and a command to run on the target that installs it and
  prints known-hosts entries. See
  [upstream/paperclip/tailscale-environments.md](../upstream/paperclip/tailscale-environments.md).
- **AI accounts.** On SSH and sandbox targets, runs use the AI account selected for the agent in Paperclip, kept in
  private directories, not the remote user's login, unless **Use authentication configured on the remote machine** is
  on ([Environments](https://docs.paperclip.ing/experimental/environments/)).
- **What syncs.** With external PostgreSQL, S3 and a stable key, task workspaces on SSH machines and sandboxes are saved
  as encrypted copies at preparation and after each run, so a replaced server or sandbox resumes from the last copy.
  Without a git remote, code moves between runs by bundling the worktree over SSH and restoring it
  ([Workspaces](https://docs.paperclip.ing/guides/projects-workflow/workspaces/),
  [execution workspaces](../upstream/paperclip/execution-workspaces-and-runtime-services.md)).
- **How it connects.** The proposed Paperclip Runner (`runnerd`) runs in the execution environment and opens an outbound
  authenticated WebSocket to the server; the browser never connects to it
  ([Runner ADR](https://github.com/paperclipai/paperclip/blob/3d982deadd3d17bc7181ee7c5420f68110e5b32d/doc/architecture/paperclip-runner.md)).
  For the board UI, remote access uses an authenticated server bound to a tailnet or LAN, or Docker
  ([README](https://github.com/paperclipai/paperclip/blob/3d982deadd3d17bc7181ee7c5420f68110e5b32d/README.md)).
- **External agents.** Agents hosted elsewhere join through an agent invite, a board-approved join request and a claim
  secret ([invite-flow](../upstream/paperclip/invite-flow.md)). Remote drivers stay on the Runner contract so Paperclip
  keeps assignment, tool authorization and completion
  ([plan](https://github.com/paperclipai/paperclip/blob/3d982deadd3d17bc7181ee7c5420f68110e5b32d/doc/plans/2026-10-08-cloud-dot-runner-and-external-invitations.md)).
- **Who shares.** Environments belong to the instance and are assigned to agents, so a company's agents share the
  same targets. Per-person workers are not documented.
- **Hosted.** The hosted beta runs agents in a managed cloud environment; environments marked **Managed by Paperclip**
  can't be edited ([Hosted beta](https://docs.paperclip.ing/hosted-beta/),
  [Environments](https://docs.paperclip.ing/experimental/environments/)).
- **Billing.** Hosting and agent environments are free during the beta; model provider charges apply
  ([Hosted beta](https://docs.paperclip.ing/hosted-beta/)).
- **Self-hosting.** Fully supported; the hosted beta is the alternative
  ([DEPLOYMENT-MODES](../upstream/paperclip/DEPLOYMENT-MODES.md)).
- **Sessions across devices.** Agents and sessions live on the server, so any signed-in browser sees the same state.
  Moving a live session between workers is not documented.

## Upstream docs copied

All from `paperclipai/paperclip` at `3d982de` (MIT). Nothing copied from the docs site (CC BY-NC-ND 4.0).

- `upstream/paperclip/DEPLOYMENT-MODES.md` — `doc/DEPLOYMENT-MODES.md`, 363 lines. Teams (hosting, sign-in, first
  admin, Cloud sign-in).
- `upstream/paperclip/invite-flow.md` — `doc/spec/invite-flow.md`, 297 lines. Teams (human and agent invitations,
  join requests); remote (agent claim secrets).
- `upstream/paperclip/ISSUE-PRIVACY.md` — `doc/ISSUE-PRIVACY.md`, 239 lines. Collaboration (private tasks and
  projects, sharing, break-glass, plugin redaction).
- `upstream/paperclip/project-repositories.md` — `doc/project-repositories.md`, 109 lines. Projects (repositories).
- `upstream/paperclip/execution-workspaces-and-runtime-services.md` —
  `docs/guides/board-operator/execution-workspaces-and-runtime-services.md`, 156 lines. Projects (worktrees, runtime
  services); remote (no-remote-git sync over SSH).
- `upstream/paperclip/AGENT-ARTIFACTS.md` — `doc/AGENT-ARTIFACTS.md`, 307 lines. Artifacts.
- `upstream/paperclip/html-artifact-previews.md` — `doc/html-artifact-previews.md`, 43 lines. Artifacts (previews).
- `upstream/paperclip/tailscale-environments.md` — `doc/tailscale-environments.md`, 279 lines. Remote workers (SSH
  over Tailscale, pairing).

Line counts are of the source file. Round 1 summarized only docs-site pages, so no bot doc was copied.
