# Orca: teams, collaboration, projects, artifacts and remote workers

Orca (Stably AI) is a desktop app that runs CLI coding agents side by side, each in its own git worktree, with a phone
companion and paired remote servers. MIT licence. Local-first: sign-in is optional, and Orca Cloud only relays phones,
connectors and published artifacts. Repo pinned at `afa73d8`. Bots were covered in round 1: [orca.md](../orca.md).

## Teams, spaces and workspaces

- **No team or workspace unit in the app.** The units are a person's machine (a "host"), its projects and its worktrees.
  "By default, Orca is local-first and sign-in is optional"
  ([managed-configuration.mdx](https://github.com/stablyai/orca/blob/afa73d84078a6add5dcaf0c4c1d8465ba51dbbaf/docs/site/content/docs/managed-configuration.mdx)).
  See [upstream/orca/managed-configuration.md](../upstream/orca/managed-configuration.md).
- **Organizations exist only for sign-in policy.** Admins push an OS-level managed policy (MDM) with `requireSignIn`,
  `allowedOrgIds`, `ssoDomainHint`, `offlineGraceHours` (default 72) and `disableTelemetry`. A malformed policy locks
  Orca ("fail-closed"). Teams on Orca Cloud download prefilled profiles from **Orca Cloud Console → Settings → Enterprise**
  ([managed-configuration.mdx](https://github.com/stablyai/orca/blob/afa73d84078a6add5dcaf0c4c1d8465ba51dbbaf/docs/site/content/docs/managed-configuration.mdx)).
- **Team policy flags** can block features per team, for example bots ("Bots are turned off by your team.")
  ([bot-team-policy.ts](https://github.com/stablyai/orca/blob/afa73d84078a6add5dcaf0c4c1d8465ba51dbbaf/src/main/bots/bot-team-policy.ts)).
  The full flag list, roles and team membership management: not documented.
- **Accounts.** One sign-in can belong to several organizations; the CLI refuses an email shared by two accounts and asks
  for the id ([cli/reference.mdx](https://github.com/stablyai/orca/blob/afa73d84078a6add5dcaf0c4c1d8465ba51dbbaf/docs/site/content/docs/cli/reference.mdx)).
  Artifacts use the account's PropelAuth session
  ([artifacts.md](https://github.com/stablyai/orca/blob/afa73d84078a6add5dcaf0c4c1d8465ba51dbbaf/src/cli/skills/guides/orca-cli/references/artifacts.md)).
- **Sharing is per object, not per workspace.** The two shared things are a paired machine (whole-runtime access by a
  revocable link) and a bot (shared with Orca accounts or invited emails, up to 50,
  [bot-team-shares.ts](https://github.com/stablyai/orca/blob/afa73d84078a6add5dcaf0c4c1d8465ba51dbbaf/src/shared/bots/bot-team-shares.ts)).
- **Multi-device.** Desktop, browser client and phone pair to one host; the host is the source of truth
  ([mobile.mdx](https://github.com/stablyai/orca/blob/afa73d84078a6add5dcaf0c4c1d8465ba51dbbaf/docs/site/content/docs/mobile.mdx)).

## Collaborative work

- **Shared bots are the only multi-person surface.** People on a bot's **Who can ask** list (from Slack, Linear, GitHub,
  Discord or Telegram) use the owner's access on the owner's computer and can "start, steer, approve and stop its work"
  ([bots/security.mdx](https://github.com/stablyai/orca/blob/afa73d84078a6add5dcaf0c4c1d8465ba51dbbaf/docs/site/content/docs/bots/security.mdx)).
  See [upstream/orca/security.md](../upstream/orca/security.md) and [upstream/orca/connectors.md](../upstream/orca/connectors.md).
- **Teammate view of a shared bot** (source only). A teammate reaches every chat of the shared bot, but lists and streams
  are filtered to the bot's Home and its workers' worktrees. Nothing a teammate does opens or drives the host's window.
  Each person has their own tab list in the bot's Home; anyone may watch anyone's list, and watching writes nothing
  ([teammate-rules.ts](https://github.com/stablyai/orca/blob/afa73d84078a6add5dcaf0c4c1d8465ba51dbbaf/src/main/bots/team-share/teammate-rules.ts)).
  A share records `acceptedAt`, `declinedAt` and the teammate's own Home Chat
  ([bot-team-shares.ts](https://github.com/stablyai/orca/blob/afa73d84078a6add5dcaf0c4c1d8465ba51dbbaf/src/shared/bots/bot-team-shares.ts)).
- **Attribution.** Orca stamps "asked by <name> via <bot>" on Linear comments, Gmail drafts, calendar events and Docs
  comments ([bots/connectors.mdx](https://github.com/stablyai/orca/blob/afa73d84078a6add5dcaf0c4c1d8465ba51dbbaf/docs/site/content/docs/bots/connectors.mdx)).
- **Shared server, several clients.** Several paired clients can use one Remote Orca Server; the sidebar can **Hide
  other-client workspaces** so a device lists only the workspaces it created
  ([remote-servers.mdx](https://github.com/stablyai/orca/blob/afa73d84078a6add5dcaf0c4c1d8465ba51dbbaf/docs/site/content/docs/remote-servers.mdx),
  [worktrees.mdx](https://github.com/stablyai/orca/blob/afa73d84078a6add5dcaf0c4c1d8465ba51dbbaf/docs/site/content/docs/model/worktrees.mdx)).
  Per-user permissions on a shared server: none; a paired device "can read workspace files, send terminal input, and
  control agents" and "Pairing is not an enterprise read-only or per-repository sandbox"
  ([mobile.mdx](https://github.com/stablyai/orca/blob/afa73d84078a6add5dcaf0c4c1d8465ba51dbbaf/docs/site/content/docs/mobile.mdx)).
- **Hand-off.** On the phone, **Hand over** gives a workspace to a managed agent with an optional goal
  ([mobile.mdx](https://github.com/stablyai/orca/blob/afa73d84078a6add5dcaf0c4c1d8465ba51dbbaf/docs/site/content/docs/mobile.mdx)).
  Between bots: item **Assignee** and `orchestration send --type handoff` (round 1). Hand-off between people: not
  documented.
- **Reviews and comments.** Review is person-to-agent: **Annotate AI Diff** pins line comments to a generated diff and
  sends them to an agent as one batch; threads can be resolved
  ([annotate-ai-diff.mdx](https://github.com/stablyai/orca/blob/afa73d84078a6add5dcaf0c4c1d8465ba51dbbaf/docs/site/content/docs/review/annotate-ai-diff.mdx)).
  Person-to-person review goes through GitHub/GitLab PRs shown inline, with replies and reactions
  ([review/github.mdx](https://github.com/stablyai/orca/blob/afa73d84078a6add5dcaf0c4c1d8465ba51dbbaf/docs/site/content/docs/review/github.mdx)).
- **Assignment and boards.** Tasks shows GitHub Projects boards across repos; dragging a card writes its status back, and
  any card can start a worktree
  ([review/github.mdx](https://github.com/stablyai/orca/blob/afa73d84078a6add5dcaf0c4c1d8465ba51dbbaf/docs/site/content/docs/review/github.mdx)).
- **Presence and notifications.** Agent status glyphs (working, needs you, done, blocked, idle) on every worktree
  ([agents-sessions.mdx](https://github.com/stablyai/orca/blob/afa73d84078a6add5dcaf0c4c1d8465ba51dbbaf/docs/site/content/docs/model/agents-sessions.mdx)).
  An experimental Activity inbox merges finished turns, waiting agents and bot **Needs you** items; read state syncs
  across paired devices ([activity.mdx](https://github.com/stablyai/orca/blob/afa73d84078a6add5dcaf0c4c1d8465ba51dbbaf/docs/site/content/docs/activity.mdx)).
  Phone push goes through Orca's push gateway
  ([cloud/README.md](https://github.com/stablyai/orca/blob/afa73d84078a6add5dcaf0c4c1d8465ba51dbbaf/cloud/README.md)).
  Human presence (who is viewing): not documented.
- **Conflict handling.** Worktrees isolate parallel agents ("they never step on each other's files")
  ([worktrees.mdx](https://github.com/stablyai/orca/blob/afa73d84078a6add5dcaf0c4c1d8465ba51dbbaf/docs/site/content/docs/model/worktrees.mdx)).
  Orchestration decision gates keep the first answer and fail a different one with `answer_conflict`
  ([cli/orchestration.mdx](https://github.com/stablyai/orca/blob/afa73d84078a6add5dcaf0c4c1d8465ba51dbbaf/docs/site/content/docs/cli/orchestration.mdx)).
- **Offline.** Phone sends queue while the desktop is unreachable and go in order on reconnect; drafts survive restarts
  ([mobile.mdx](https://github.com/stablyai/orca/blob/afa73d84078a6add5dcaf0c4c1d8465ba51dbbaf/docs/site/content/docs/mobile.mdx)).
  SSH keystrokes typed while disconnected are delivered once, in order
  ([ssh.mdx](https://github.com/stablyai/orca/blob/afa73d84078a6add5dcaf0c4c1d8465ba51dbbaf/docs/site/content/docs/ssh.mdx)).

## Projects

See [upstream/orca/worktrees.md](../upstream/orca/worktrees.md) and
[upstream/orca/multi-repo-projects.md](../upstream/orca/multi-repo-projects.md).

- **A project is a repo or folder on one host**; every task is a worktree with its own branch, files and agent terminals.
  Plain folders become folder projects without worktrees
  ([worktrees.mdx](https://github.com/stablyai/orca/blob/afa73d84078a6add5dcaf0c4c1d8465ba51dbbaf/docs/site/content/docs/model/worktrees.mdx),
  [mobile.mdx](https://github.com/stablyai/orca/blob/afa73d84078a6add5dcaf0c4c1d8465ba51dbbaf/docs/site/content/docs/mobile.mdx)).
- **Multi-repo projects.** A parent folder with nested repos becomes one project. A new workspace is a **Task Folder**
  with one worktree per selected repo on the same branch, and loose files such as `AGENTS.md` linked in. Source Control
  shows all members, and a PR rollup badge (`2/3 PRs`) aggregates CI
  ([multi-repo-projects.mdx](https://github.com/stablyai/orca/blob/afa73d84078a6add5dcaf0c4c1d8465ba51dbbaf/docs/site/content/docs/model/multi-repo-projects.mdx)).
- **What a project holds.** Checked-in `orca.yaml` (setup and archive scripts, default tabs, shared gitignored
  directories) and `.worktreeinclude` (files copied into each worktree)
  ([orca-yaml.mdx](https://github.com/stablyai/orca/blob/afa73d84078a6add5dcaf0c4c1d8465ba51dbbaf/docs/site/content/docs/model/orca-yaml.mdx)).
  Project settings add MCP server overrides and project secrets injected into every terminal and agent
  ([multi-repo-projects.mdx](https://github.com/stablyai/orca/blob/afa73d84078a6add5dcaf0c4c1d8465ba51dbbaf/docs/site/content/docs/model/multi-repo-projects.mdx)).
  Project instructions or knowledge beyond the repo's own files: not documented. Bots may bind to one project with
  owner-approved secret grants (round 1).
- **Nesting.** Worktrees can have child worktrees (**N children** chip); orchestration workers start as `new-child`
  under the caller's workspace, also across machines
  ([settings.mdx](https://github.com/stablyai/orca/blob/afa73d84078a6add5dcaf0c4c1d8465ba51dbbaf/docs/site/content/docs/settings.mdx),
  [placement-and-remote.md](https://github.com/stablyai/orca/blob/afa73d84078a6add5dcaf0c4c1d8465ba51dbbaf/src/cli/skills/guides/orchestration/references/placement-and-remote.md)).
- **Overview screens.** Project home: not documented. The closest are worktree cards in the sidebar, the retired Agent
  Dashboard kanban and the Session History panel scoped by workspace, project or all
  ([agents-sessions.mdx](https://github.com/stablyai/orca/blob/afa73d84078a6add5dcaf0c4c1d8465ba51dbbaf/docs/site/content/docs/model/agents-sessions.mdx),
  [session-history.mdx](https://github.com/stablyai/orca/blob/afa73d84078a6add5dcaf0c4c1d8465ba51dbbaf/docs/site/content/docs/agents/session-history.mdx)).

## Artifacts

See [upstream/orca/artifacts.md](../upstream/orca/artifacts.md).

- **Public links for HTML or Markdown.** `orca artifacts share|update|unshare|list|delete`, or **Share as artifact**
  from an open HTML page or Markdown editor. Viewing needs no sign-in; publishing does. Up to 10 MiB per file; relative
  HTML assets are not uploaded
  ([cli/reference.mdx](https://github.com/stablyai/orca/blob/afa73d84078a6add5dcaf0c4c1d8465ba51dbbaf/docs/site/content/docs/cli/reference.mdx),
  [settings.mdx](https://github.com/stablyai/orca/blob/afa73d84078a6add5dcaf0c4c1d8465ba51dbbaf/docs/site/content/docs/settings.mdx)).
- **Identity is the local file path.** `share` stores an edit token in the Orca profile; `update` and `unshare` find it by
  the same path and profile. `update` re-uploads to the same link
  ([artifacts.md](https://github.com/stablyai/orca/blob/afa73d84078a6add5dcaf0c4c1d8465ba51dbbaf/src/cli/skills/guides/orca-cli/references/artifacts.md)).
  Version history for artifacts: not documented.
- **Human-only gate.** A device-wide setting, "Allow publishing public artifact links", gates `share` and `update`; only
  a human can change it. `list`, `unshare` and `delete` are never gated "so old links stay auditable and revocable".
  Agents may publish only when the user explicitly asks for Orca
  ([orca-cli.md](https://github.com/stablyai/orca/blob/afa73d84078a6add5dcaf0c4c1d8465ba51dbbaf/src/cli/skills/guides/orca-cli.md)).
- **Ownership is per account.** The sidebar **Artifacts** page lists account-owned links with search, preview and bulk
  delete ([settings.mdx](https://github.com/stablyai/orca/blob/afa73d84078a6add5dcaf0c4c1d8465ba51dbbaf/docs/site/content/docs/settings.mdx)).
  Team or project artifact libraries: not documented.
- **Skill bundles** publish to unlisted links; re-sharing under the same bundle name adds a version. Agent publishing
  needs a separate default-off permission
  ([skill-sharing.md](https://github.com/stablyai/orca/blob/afa73d84078a6add5dcaf0c4c1d8465ba51dbbaf/src/cli/skills/guides/orca-cli/references/skill-sharing.md)).
- **Headless servers cannot publish** (`sharing_unavailable_on_host`): no Orca Cloud sign-in there
  ([cli/reference.mdx](https://github.com/stablyai/orca/blob/afa73d84078a6add5dcaf0c4c1d8465ba51dbbaf/docs/site/content/docs/cli/reference.mdx)).
- Other agent outputs are files in the worktree, reviewed in the diff viewer and shipped by commit and PR
  ([worktrees.mdx](https://github.com/stablyai/orca/blob/afa73d84078a6add5dcaf0c4c1d8465ba51dbbaf/docs/site/content/docs/model/worktrees.mdx)).

## Remote workers and shared cloud

See [upstream/orca/ways-to-run.md](../upstream/orca/ways-to-run.md),
[upstream/orca/remote-servers.md](../upstream/orca/remote-servers.md), [upstream/orca/ssh.md](../upstream/orca/ssh.md)
and [upstream/orca/mobile.md](../upstream/orca/mobile.md). Key facts:

- **Four run modes**: local; SSH target (laptop owns the runtime, picks a host per worktree under **Run on**); Remote
  Orca Server (another machine owns the full runtime, clients are UI); Cloud VM per workspace from a checked-in recipe.
  "Orca does **not** sell managed VPS hosting"; remote modes use machines and cloud accounts you control
  ([ways-to-run.mdx](https://github.com/stablyai/orca/blob/afa73d84078a6add5dcaf0c4c1d8465ba51dbbaf/docs/site/content/docs/ways-to-run.mdx)).
- **Pairing.** The server creates an access link (**Share this computer → Create link**) or `orca serve` prints one; the
  client pastes it. Each client gets its own revocable token; revoking disconnects it at once. Only the server's own user
  can create pairings (`orca pair`); paired clients cannot
  ([remote-servers.mdx](https://github.com/stablyai/orca/blob/afa73d84078a6add5dcaf0c4c1d8465ba51dbbaf/docs/site/content/docs/remote-servers.mdx)).
- **Transport.** Desktop clients connect directly over a private path (Tailscale recommended, LAN, SSH forwarding);
  `orca serve` refuses public addresses unless allowed. Phones can pair over Orca Relay, which needs the host signed in
  to Orca ([remote-servers.mdx](https://github.com/stablyai/orca/blob/afa73d84078a6add5dcaf0c4c1d8465ba51dbbaf/docs/site/content/docs/remote-servers.mdx)).
  The relay splices outbound WebSockets from phone and desktop; they never talk directly
  ([cloud/README.md](https://github.com/stablyai/orca/blob/afa73d84078a6add5dcaf0c4c1d8465ba51dbbaf/cloud/README.md)).
- **SSH hosts** get a managed Orca server installed and updated on first connect; PTY sessions survive the laptop app
  closing and reattach with scrollback
  ([ssh.mdx](https://github.com/stablyai/orca/blob/afa73d84078a6add5dcaf0c4c1d8465ba51dbbaf/docs/site/content/docs/ssh.mdx)).
- **What lives where.** The server keeps projects, worktrees, terminals, provider accounts and sessions. Agent CLIs and
  credentials must be installed on the server; "A login on your laptop does not automatically carry over". Headless
  servers register Claude/Codex accounts from the shell (`orca account add`)
  ([remote-servers.mdx](https://github.com/stablyai/orca/blob/afa73d84078a6add5dcaf0c4c1d8465ba51dbbaf/docs/site/content/docs/remote-servers.mdx)).
- **Who shares a worker.** Whoever holds a pairing link; ways-to-run lists the owner as "You (or your team)". There are
  no per-user grants on a server (see Collaborative work).
- **Device continuity.** Agents keep running when the client sleeps; reconnecting returns to the server-owned
  workspace and tabs ([remote-servers.mdx](https://github.com/stablyai/orca/blob/afa73d84078a6add5dcaf0c4c1d8465ba51dbbaf/docs/site/content/docs/remote-servers.mdx)).
  The phone sees worktrees from every connected host in one list
  ([mobile.mdx](https://github.com/stablyai/orca/blob/afa73d84078a6add5dcaf0c4c1d8465ba51dbbaf/docs/site/content/docs/mobile.mdx)).
  Session History can search transcripts indexed on other paired computers; data stays on each computer, and Resume
  runs only in local workspaces
  ([session-history.mdx](https://github.com/stablyai/orca/blob/afa73d84078a6add5dcaf0c4c1d8465ba51dbbaf/docs/site/content/docs/agents/session-history.mdx)).
- **Cross-machine workers.** A coordinator can start a worker on a connected server (`worker-start --on <server>`),
  nested under its own workspace; the Run stays on the caller
  ([placement-and-remote.md](https://github.com/stablyai/orca/blob/afa73d84078a6add5dcaf0c4c1d8465ba51dbbaf/src/cli/skills/guides/orchestration/references/placement-and-remote.md)).
- **Cloud VMs** are BYO provider (Vercel Sandbox, Fly, Modal, SSH, Docker). A recipe defines create, suspend, resume and
  destroy, and connects back by pairing URL or SSH details
  ([ways-to-run.mdx](https://github.com/stablyai/orca/blob/afa73d84078a6add5dcaf0c4c1d8465ba51dbbaf/docs/site/content/docs/ways-to-run.mdx)).
- **Self-hosting.** A server-only Linux tarball (orcad plus CLI), `orca serve service install` for systemd or launchd,
  per-terminal memory caps, and `ORCA_INSTANCE_ID` for cloned machine images
  ([remote-servers.mdx](https://github.com/stablyai/orca/blob/afa73d84078a6add5dcaf0c4c1d8465ba51dbbaf/docs/site/content/docs/remote-servers.mdx)).
  The relay and push gateway source is public; deployment config is private
  ([cloud/README.md](https://github.com/stablyai/orca/blob/afa73d84078a6add5dcaf0c4c1d8465ba51dbbaf/cloud/README.md)).
- **Billing or quotas.** Orca Cloud pricing: not documented. The push gateway enforces per-host quotas
  ([cloud/README.md](https://github.com/stablyai/orca/blob/afa73d84078a6add5dcaf0c4c1d8465ba51dbbaf/cloud/README.md)).

## Upstream docs copied

All MIT (LICENSE at the pinned SHA: "Copyright (c) 2026 Lovecast Inc.").

- `upstream/orca/ways-to-run.md`: `docs/site/content/docs/ways-to-run.mdx`, 138 lines. Remote workers.
- `upstream/orca/remote-servers.md`: `docs/site/content/docs/remote-servers.mdx`, 403 lines. Remote workers, teams
  (shared server, pairing).
- `upstream/orca/ssh.md`: `docs/site/content/docs/ssh.mdx`, 235 lines. Remote workers.
- `upstream/orca/mobile.md`: `docs/site/content/docs/mobile.mdx`, 208 lines. Remote workers, collaboration (devices,
  offline queue).
- `upstream/orca/worktrees.md`: `docs/site/content/docs/model/worktrees.mdx`, 176 lines. Projects.
- `upstream/orca/multi-repo-projects.md`: `docs/site/content/docs/model/multi-repo-projects.mdx`, 57 lines. Projects.
- `upstream/orca/managed-configuration.md`: `docs/site/content/docs/managed-configuration.mdx`, 41 lines. Teams
  (organizations, MDM).
- `upstream/orca/artifacts.md`: `src/cli/skills/guides/orca-cli/references/artifacts.md`, 33 lines. Artifacts.
- `upstream/orca/bots-index.md`: `docs/site/content/docs/bots/index.mdx`, 144 lines. Bots (round 1), collaboration.
- `upstream/orca/security.md`: `docs/site/content/docs/bots/security.mdx`, 126 lines. Bots, teams (Who can ask).
- `upstream/orca/connectors.md`: `docs/site/content/docs/bots/connectors.mdx`, 161 lines. Bots, collaboration.
- `upstream/orca/orchestration.md`: `docs/site/content/docs/cli/orchestration.mdx`, 234 lines. Bots/agent teams,
  remote workers.
