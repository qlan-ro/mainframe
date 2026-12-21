# CodeLayer (HumanLayer): teams, collaboration, projects, artifacts and remote workers

HumanLayer (formerly CodeLayer) runs Claude Code, Codex, OpenCode and Pi on the user's machines, steered from one
desktop, web and phone UI that syncs through a hosted API. Apache-2.0. The hosted cloud is shutting down and the repo is
the documented self-host path. Repo pinned at `08f6748`. Round 1 (bots): [../codelayer.md](../codelayer.md).

Sources: the [README](https://github.com/humanlayer/humanlayer/blob/08f6748f390ce95281da36eb2e568ae04f55b09f/README.md),
the user docs in [apps/docs](https://github.com/humanlayer/humanlayer/tree/08f6748f390ce95281da36eb2e568ae04f55b09f/apps/docs)
(also served at docs.humanlayer.com), the
[release notes](https://github.com/humanlayer/humanlayer/blob/08f6748f390ce95281da36eb2e568ae04f55b09f/apps/docs/release-notes.md)
(cited by version below), the design doc
[golden/sync_architecture.md](https://github.com/humanlayer/humanlayer/blob/08f6748f390ce95281da36eb2e568ae04f55b09f/golden/sync_architecture.md),
and source in `packages/db` and `apps/riptide-*` to fill gaps.

## Teams, spaces and workspaces

- **Unit: the organization.** Every row is scoped by `organization_id`. Organizations sit in WorkOS
  ([organizations.ts](https://github.com/humanlayer/humanlayer/blob/08f6748f390ce95281da36eb2e568ae04f55b09f/packages/db/src/tables/organizations.ts)).
  A `teams` table sits under the organization, and a project can point at a team
  ([teams.ts](https://github.com/humanlayer/humanlayer/blob/08f6748f390ce95281da36eb2e568ae04f55b09f/packages/db/src/tables/teams.ts),
  [projects.ts](https://github.com/humanlayer/humanlayer/blob/08f6748f390ce95281da36eb2e568ae04f55b09f/packages/db/src/tables/projects.ts)).
  No user doc describes teams.
- **Roles:** an invitation sets the role to Member or Admin
  ([InvitationForm.tsx](https://github.com/humanlayer/humanlayer/blob/08f6748f390ce95281da36eb2e568ae04f55b09f/packages/ui/src/administration/InvitationForm.tsx)).
  Admins enable optional features such as multiplayer prompting (0.160.0), connect Linear and Jira, turn on PR tracking
  (0.176.0), deactivate and reactivate members (0.138.0), and rename or archive teammates' tasks (0.137.0)
  ([release notes](https://github.com/humanlayer/humanlayer/blob/08f6748f390ce95281da36eb2e568ae04f55b09f/apps/docs/release-notes.md)).
- **Invitations:** admins create email invitations with an expiry in the admin web app (`apps/riptide-cloud`: organizations,
  invites, settings) ([README](https://github.com/humanlayer/humanlayer/blob/08f6748f390ce95281da36eb2e568ae04f55b09f/README.md)).
  People outside an org can send an access request (0.105.0). Since 0.203.0, new organizations are blocked, and the
  message says "ask a teammate for an invite"
  ([release notes](https://github.com/humanlayer/humanlayer/blob/08f6748f390ce95281da36eb2e568ae04f55b09f/apps/docs/release-notes.md)).
- **Sign-in:** the UI signs in through WorkOS AuthKit (JWT with user and org claims). The API signs a separate RS256
  token for each daemon that carries `userId`, `orgId` and `hostId`
  ([sync_architecture.md](https://github.com/humanlayer/humanlayer/blob/08f6748f390ce95281da36eb2e568ae04f55b09f/golden/sync_architecture.md)).
  The CLI uses a device-code login, and the user picks the organization in the browser
  ([remote daemon guide](https://github.com/humanlayer/humanlayer/blob/08f6748f390ce95281da36eb2e568ae04f55b09f/apps/docs/guide/remote-daemons.md)).
- **Multi-device:** the same UI runs on desktop, web and phone. The browser lacks workspace management, the terminal and
  path autocomplete ([remote-daemons](../upstream/codelayer/remote-daemons.md)).
- **Hosting:** HumanLayer Cloud on AWS. Self-hosting means adapting the reference Pulumi stacks in the
  `self-host-humanlayer` skill: "a reference, not a supported install"
  ([README](https://github.com/humanlayer/humanlayer/blob/08f6748f390ce95281da36eb2e568ae04f55b09f/README.md)).
  Hobby (Starter) allows "up to 3 active members plus pending invites" (0.115.0). Paid tiers are on the product page
  (round 1).

## Collaborative work

The shared unit is the **task**. See [upstream/codelayer/tasks.md](../upstream/codelayer/tasks.md).

- **Task access control:** per-user and org-wide grants at `read`, `comment` or `edit`, each recording who granted it
  ([task-user-acl.ts](https://github.com/humanlayer/humanlayer/blob/08f6748f390ce95281da36eb2e568ae04f55b09f/packages/db/src/tables/task-user-acl.ts),
  [task-organization-acl.ts](https://github.com/humanlayer/humanlayer/blob/08f6748f390ce95281da36eb2e568ae04f55b09f/packages/db/src/tables/task-organization-acl.ts)).
  Since 0.162.0 "Tasks are shared by default — Teammates can create sessions that share task artifacts". Mobile has My
  Tasks and Shared Tasks (0.137.0)
  ([release notes](https://github.com/humanlayer/humanlayer/blob/08f6748f390ce95281da36eb2e568ae04f55b09f/apps/docs/release-notes.md)).
- **Hand-off between people:** one task can hold sessions from several people on different workstations ("Ask another
  person or agent to continue the same work") ([tasks](../upstream/codelayer/tasks.md)). "Transfer task ownership —
  Hand a task to another member" (0.160.0). Session tables show each session's creator (0.139.0, "Visible session
  creators")
  ([release notes](https://github.com/humanlayer/humanlayer/blob/08f6748f390ce95281da36eb2e568ae04f55b09f/apps/docs/release-notes.md)).
- **Shared live sessions:** multiplayer prompting shares a running session "for a set time so they can prompt,
  interrupt, and resolve approvals; every message now shows who sent it" (0.160.0). 0.175.0 added a shared prompt draft
  with "shared text, named cursors, presence, read-only viewing, and draft recovery"
  ([release notes](https://github.com/humanlayer/humanlayer/blob/08f6748f390ce95281da36eb2e568ae04f55b09f/apps/docs/release-notes.md)).
- **Conflicting instructions:** the agent receives `<message from="Name">` blocks. "When blocks in one turn conflict,
  follow the later one and say which person's instruction you followed"
  ([system-prompt-additions](../upstream/codelayer/system-prompt-additions.md)).
- **Comments and review:** comments on synced artifacts and inline diff comments. Filters are Open, Resolved and All,
  and outdated comments keep their original text (0.181.0). `/rpi:review-artifact-comments` works through the comments
  with the agent ([skills-workflows](../upstream/codelayer/skills-workflows.md)). Public review links let outsiders view
  or comment (0.179.0).
- **Notifications:** a bell lists sessions waiting on you (0.181.0). Mobile comment notifications clear when a thread is
  resolved (0.138.0). Slack automations post chosen artifact and comment events (round 1).
- **Offline:** work can be queued on a registered offline host and starts when its daemon returns
  ([local-daemon guide](https://github.com/humanlayer/humanlayer/blob/08f6748f390ce95281da36eb2e568ae04f55b09f/apps/docs/guide/local-daemon.md)).
  Offline clients: not documented. The UI makes optimistic writes and waits on a Postgres transaction ID
  ([sync_architecture.md](../upstream/codelayer/sync_architecture.md)).

## Projects

- **Project (Projects V2, 0.175.0):** "project-first sidebar, repository setup controls, browser task launching, and
  enforced sharing settings". The sidebar marks shared projects and can hide teammates' projects that contain none of
  your tasks (0.182.0)
  ([release notes](https://github.com/humanlayer/humanlayer/blob/08f6748f390ce95281da36eb2e568ae04f55b09f/apps/docs/release-notes.md)).
  A project row holds a name, description, a `private` flag, an optional team, an owner and a `repositories` list
  ([projects.ts](https://github.com/humanlayer/humanlayer/blob/08f6748f390ce95281da36eb2e568ae04f55b09f/packages/db/src/tables/projects.ts)).
  The user docs do not describe projects further.
- **Workspace config:** a committed `.humanlayer/workspace.json` plus a per-machine, uncommitted
  `.humanlayer/workspace.local.json` merge into the effective config. It sets worktree path and branch templates, the
  source ref, copied files and a setup command. See [workspace-model](../upstream/codelayer/workspace-model.md).
- **Multiple repos:** one worktree per repo under a shared parent. A primary repo supplies the launch directory and the
  Claude/MCP config. Skills and instruction files load from every repo
  ([workspace-model](../upstream/codelayer/workspace-model.md)).
- **Worktrees:** per task, created **Now**, **Later** or **Never**
  ([skills-workflows](../upstream/codelayer/skills-workflows.md)). A "directory task" runs on a folder instead of a
  project. It gets worktrees from that folder's `workspace.json`, or the user can pick "In this directory" (0.201.0)
  ([release notes](https://github.com/humanlayer/humanlayer/blob/08f6748f390ce95281da36eb2e568ae04f55b09f/apps/docs/release-notes.md)).
- **What a task holds:** sessions, task files, comments and history ([tasks](../upstream/codelayer/tasks.md)). Project
  knowledge comes from Context Shards (round 1). Project memory: not documented.
- **Project home screen:** not documented. A task page has a workflow graph of its sessions (0.105.0, "Workflow graph
  stability"), and tasks also show as a Kanban board
  ([release notes](https://github.com/humanlayer/humanlayer/blob/08f6748f390ce95281da36eb2e568ae04f55b09f/apps/docs/release-notes.md)).

## Artifacts

See [upstream/codelayer/tasks.md](../upstream/codelayer/tasks.md), section "Task files have a local and cloud form".

- **Storage:** each task has `.humanlayer/tasks/<task-slug>/`, linked into the repo and git-ignored by the daemon
  ([remote-daemons](../upstream/codelayer/remote-daemons.md)). A file syncs only when the agent reads or writes it with
  a file tool. "A file does not upload only because another program placed it in the directory."
- **Formats:** Markdown, text and JSON are text artifacts (10 MB cap). Images, PDFs and HTML go through object storage
  ([tasks](../upstream/codelayer/tasks.md)). The viewer renders HTML walkthroughs, images, PDFs and a JSON tree,
  including on shared links (0.180.0 and earlier)
  ([release notes](https://github.com/humanlayer/humanlayer/blob/08f6748f390ce95281da36eb2e568ae04f55b09f/apps/docs/release-notes.md)).
- **Versioning:** each artifact keeps numbered versions with a content hash and author. Versions survive deletion of
  the task ("preserves version history if task is deleted")
  ([artifact-versions.ts](https://github.com/humanlayer/humanlayer/blob/08f6748f390ce95281da36eb2e568ae04f55b09f/packages/db/src/tables/artifact-versions.ts)).
  The viewer compares versions (round 1). There is no draft and publish step: every synced write is a version.
- **Publishing:** a public link has permission `off`, `view` or `comment`. The org setting "creating publicly shareable
  links" overrides every artifact
  ([artifact-public-permission.ts](https://github.com/humanlayer/humanlayer/blob/08f6748f390ce95281da36eb2e568ae04f55b09f/packages/db/src/artifact-public-permission.ts)).
- **Across machines:** another workstation downloads the task files when it runs the task. Copy-path actions resolve to
  each person's own machine, and file actions hide where no local copy exists (0.156.0)
  ([release notes](https://github.com/humanlayer/humanlayer/blob/08f6748f390ce95281da36eb2e568ae04f55b09f/apps/docs/release-notes.md)).
  `/hl:orchestrate` can upload, copy or move artifacts between tasks (0.182.0).
- **Agent outputs:** numbered phase documents, `pr-description.md` and `pr-walkthrough.html`
  ([skills-workflows](../upstream/codelayer/skills-workflows.md)). An alpha private scratch pad stays on the device
  (0.154.0).

## Remote workers and shared cloud

See [upstream/codelayer/remote-daemons.md](../upstream/codelayer/remote-daemons.md) and
[upstream/codelayer/sync_architecture.md](../upstream/codelayer/sync_architecture.md).

- **Where agents run:** a daemon on the desktop (started by the app), or a remote daemon on a cloud VM, workstation,
  container or private-network machine. The daemon gives agents "the file and network access of the user that runs it".
  The desktop can turn off its local daemon and use remote hosts only
  ([local-daemon guide](https://github.com/humanlayer/humanlayer/blob/08f6748f390ce95281da36eb2e568ae04f55b09f/apps/docs/guide/local-daemon.md)).
- **Registration and auth:** either `humanlayer login` (device code, refresh token stored on the host) or a short-lived
  launch token from **Settings > Daemons** that lasts for one daemon process
  ([remote daemon guide](https://github.com/humanlayer/humanlayer/blob/08f6748f390ce95281da36eb2e568ae04f55b09f/apps/docs/guide/remote-daemons.md)).
  The host ID lives in `~/.humanlayer/riptide/host_id`. Lose it and the machine registers as a new host.
- **Transport:** outbound HTTPS only, to the API and to the sync service (Electric SQL behind an auth proxy). The API
  makes work available to a connected daemon, and the daemon sends events back through the API to every UI. There is no
  inbound port, tunnel or direct connection ([remote-daemons](../upstream/codelayer/remote-daemons.md)).
- **Who can use a host:** host registrations are keyed by host, user and org. Every org member can see them: the proxy
  test is titled "Org member sees another member online host"
  ([online-hosts.ts](https://github.com/humanlayer/humanlayer/blob/08f6748f390ce95281da36eb2e568ae04f55b09f/packages/db/src/tables/online-hosts.ts),
  [v2.online-hosts.test.ts](https://github.com/humanlayer/humanlayer/blob/08f6748f390ce95281da36eb2e568ae04f55b09f/apps/riptide-electric-proxy/test/v2.online-hosts.test.ts)).
  Coding-agent sign-in settings "list only your own hosts" (0.181.0). Whether a member can launch a session on a
  teammate's host: not documented. A shared pool or org-owned workers: not documented.
- **Moving sessions:** sessions are bound to their host. A directory task's next session can run on any online host
  (0.203.0). `/hl:teleport` commits and pushes, writes `handoff.md` and starts a new session in the same task on a
  sandbox (Freestyle, Daytona, E2B, Modal), a cloud VM or an SSH/Tailscale machine. It copies chosen secret files by
  name
  ([teleport SKILL.md](https://github.com/humanlayer/humanlayer/blob/08f6748f390ce95281da36eb2e568ae04f55b09f/apps/riptide-humanlayer-claude-plugin/skills/teleport/SKILL.md)).
  Hand-off between Claude Code and Codex keeps the task, worktree and transcript (0.179.0).
- **What syncs:** session state and events, task files and artifacts. The repository and secrets do not sync. Claude
  Code resumes from the host's `~/.claude/`, while HumanLayer stores Codex conversations
  ([remote-daemons](../upstream/codelayer/remote-daemons.md)).
- **Offline behaviour:** a suspended host's waiting sessions continue after any length of suspend. If a running or
  approval-waiting session's daemon is silent for about two minutes, the session is marked failed but can still take
  new messages ([remote-daemons](../upstream/codelayer/remote-daemons.md)).
- **Ephemeral workers:** `humanlayer automation run` registers a bounded, ephemeral host for CI or cron, and those
  hosts expire on their own (0.181.0) ([automation sessions](https://github.com/humanlayer/humanlayer/blob/08f6748f390ce95281da36eb2e568ae04f55b09f/apps/docs/guide/automation-sessions.md)).
- **Updates:** the app pushes a matching CLI version to npm-installed daemons. `--no-self-update` lets an image own the
  version ([remote daemon guide](https://github.com/humanlayer/humanlayer/blob/08f6748f390ce95281da36eb2e568ae04f55b09f/apps/docs/guide/remote-daemons.md)).
- **Billing:** a session's cost goes to the person who ran it (0.179.0, round 1). Quotas: Hobby has 200 sessions a
  month (round 1). Hosts report their coding agents' usage-limit windows
  ([online-hosts.ts](https://github.com/humanlayer/humanlayer/blob/08f6748f390ce95281da36eb2e568ae04f55b09f/packages/db/src/tables/online-hosts.ts)).

## Upstream docs copied

- `upstream/codelayer/tasks.md`: `apps/docs/explanation/tasks.md`, 112 lines. Collaboration, projects, artifacts.
- `upstream/codelayer/remote-daemons.md`: `apps/docs/explanation/remote-daemons.md`, 174 lines. Remote workers.
- `upstream/codelayer/workspace-model.md`: `apps/docs/explanation/workspace-model.md`, 112 lines. Projects, multiple
  repos, worktrees.
- `upstream/codelayer/sync_architecture.md`: `golden/sync_architecture.md`, 327 lines. Remote workers (auth, sync,
  interrupt), teams (org scoping).
- `upstream/codelayer/skills-workflows.md`: `apps/docs/reference/skills-workflows.md`, 641 lines. Workflow phases,
  artifacts, worktree timing (round 1's agent workflow doc).
- `upstream/codelayer/subagent-models.md`: `apps/docs/reference/subagent-models.md`, 112 lines. Sub-agent roster
  (round 1).
- `upstream/codelayer/system-prompt-additions.md`: `apps/docs/reference/system-prompt-additions.md`, 292 lines.
  Multiplayer message rules, task artifact directory.

