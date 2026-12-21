# Alethe: teams, collaboration, projects, artifacts and remote workers

Alethe is a local-first desktop workspace (Tauri, Rust, React) that runs coding-agent CLIs in real PTYs inside saved
project layouts, for Windows and Linux; macOS is a separate SwiftUI app. Licence AGPL-3.0-or-later. Agents run on the
user's machine; an optional hosted Alethe Cloud syncs one person's settings and project list. Repo pinned at
`12f6a98`. Round 1 (bots): [../alethe.md](../alethe.md).

Key sources at the pinned commit: [README](https://github.com/Kc1t/alethe-agents/blob/12f6a98cc551e9b114daee4a18655647ec5a1a34/README.md),
[OVERVIEW](https://github.com/Kc1t/alethe-agents/blob/12f6a98cc551e9b114daee4a18655647ec5a1a34/docs/OVERVIEW.md),
[FEATURES](https://github.com/Kc1t/alethe-agents/blob/12f6a98cc551e9b114daee4a18655647ec5a1a34/docs/FEATURES.md),
[SYNC_PROTOCOL](https://github.com/Kc1t/alethe-agents/blob/12f6a98cc551e9b114daee4a18655647ec5a1a34/docs/SYNC_PROTOCOL.md),
[PRIVACY](https://github.com/Kc1t/alethe-agents/blob/12f6a98cc551e9b114daee4a18655647ec5a1a34/docs/PRIVACY.md),
[ROADMAP](https://github.com/Kc1t/alethe-agents/blob/12f6a98cc551e9b114daee4a18655647ec5a1a34/docs/ROADMAP.md),
ADRs [003](https://github.com/Kc1t/alethe-agents/blob/12f6a98cc551e9b114daee4a18655647ec5a1a34/docs/adr/003-worktree-manager.md),
[006](https://github.com/Kc1t/alethe-agents/blob/12f6a98cc551e9b114daee4a18655647ec5a1a34/docs/adr/006-merge-analyzer.md),
[007](https://github.com/Kc1t/alethe-agents/blob/12f6a98cc551e9b114daee4a18655647ec5a1a34/docs/adr/007-conflict-resolution.md).

## Teams, spaces and workspaces

- **No teams, members, roles or invitations.** The product is single-user. Nothing in the docs describes sharing a
  workspace with another person ([OVERVIEW](https://github.com/Kc1t/alethe-agents/blob/12f6a98cc551e9b114daee4a18655647ec5a1a34/docs/OVERVIEW.md),
  [FEATURES](https://github.com/Kc1t/alethe-agents/blob/12f6a98cc551e9b114daee4a18655647ec5a1a34/docs/FEATURES.md)).
- **Local profiles ("local accounts").** One installation holds several profiles. Each has isolated projects,
  preferences, sessions, scrollback, caches and tokens; the active one shows in the title bar; users create, switch,
  rename and delete them ([FEATURES, Local Accounts](https://github.com/Kc1t/alethe-agents/blob/12f6a98cc551e9b114daee4a18655647ec5a1a34/docs/FEATURES.md#local-accounts)).
  Data lives under `profiles/<profileId>/` in the app-data folder ([OVERVIEW, Persistence](https://github.com/Kc1t/alethe-agents/blob/12f6a98cc551e9b114daee4a18655647ec5a1a34/docs/OVERVIEW.md#persistence)).
- **Account is optional.** "Alethe does not require an Alethe cloud account"
  ([OVERVIEW](https://github.com/Kc1t/alethe-agents/blob/12f6a98cc551e9b114daee4a18655647ec5a1a34/docs/OVERVIEW.md#current-scope)).
- **Alethe Cloud sign-in** is GitHub device flow with no scopes. The GitHub token is sent once to the Alethe server,
  which returns its own 30-day session token (refreshed in the last 7 days) kept in the OS keyring. Each device is
  registered by name, platform and app version; users list devices and revoke one
  ([SYNC_PROTOCOL, Sign-in and devices](https://github.com/Kc1t/alethe-agents/blob/12f6a98cc551e9b114daee4a18655647ec5a1a34/docs/SYNC_PROTOCOL.md#sign-in-and-devices)).
- **Multi-device, one person.** Cloud data belongs to one GitHub account. Plans are `free` and `supporter`; the API
  accepts `?profile=<slug>` but clients always use the default profile
  ([SYNC_PROTOCOL, Documents](https://github.com/Kc1t/alethe-agents/blob/12f6a98cc551e9b114daee4a18655647ec5a1a34/docs/SYNC_PROTOCOL.md#documents)).
- **Hosting.** The app is local. The Cloud server is "hosted and closed source", on Cloudflare Workers and D1
  ([SYNC_PROTOCOL](https://github.com/Kc1t/alethe-agents/blob/12f6a98cc551e9b114daee4a18655647ec5a1a34/docs/SYNC_PROTOCOL.md),
  [PRIVACY, network inventory](https://github.com/Kc1t/alethe-agents/blob/12f6a98cc551e9b114daee4a18655647ec5a1a34/docs/PRIVACY.md#network-and-process-inventory)).
  The licence note says official hosted services "may be proprietary and offered separately"
  ([README, License](https://github.com/Kc1t/alethe-agents/blob/12f6a98cc551e9b114daee4a18655647ec5a1a34/README.md#license)).
  Self-hosting the Cloud server: not documented (a debug URL for `wrangler dev` exists, and `ALETHE_SYNC_SERVER`
  overrides the URL) ([SYNC_PROTOCOL, Server](https://github.com/Kc1t/alethe-agents/blob/12f6a98cc551e9b114daee4a18655647ec5a1a34/docs/SYNC_PROTOCOL.md#server)).

## Collaborative work

- **Between people: not documented.** No shared sessions, comments, assignment or presence for other users.
- **Remote Control (phone on the LAN).** Off by default. It serves an authenticated web view over plain HTTP and
  WebSocket on the LAN interface (ports 9340–9360), paired by QR code; pairing opens for two minutes with a token.
  Clean-profile limits: one device, one-hour sessions, read-only on, shell input off. A non-read-only device can
  answer agents and start a Claude Code or Codex terminal in an existing project
  ([README, Stay in control](https://github.com/Kc1t/alethe-agents/blob/12f6a98cc551e9b114daee4a18655647ec5a1a34/README.md#what-it-does),
  [PRIVACY, network inventory](https://github.com/Kc1t/alethe-agents/blob/12f6a98cc551e9b114daee4a18655647ec5a1a34/docs/PRIVACY.md#network-and-process-inventory)).
- **Per-terminal sharing flag.** A terminal is visible to a paired device only once marked `remoteShared`;
  "Everything else ... stays private by default". Orchestrator workers are shown only for projects that share at
  least one terminal ([remote/workspace.rs](https://github.com/Kc1t/alethe-agents/blob/12f6a98cc551e9b114daee4a18655647ec5a1a34/src-tauri/src/remote/workspace.rs)).
- **Hand-off between agents, not people.** A Claude Code conversation can move to Codex and back through an editable
  Markdown context packet. Scopes: "Full conversation" (default) or "Only my messages". Regex redaction runs before
  display and again on save, described as best effort. The packet is written to `handoffs/<id>/context.md` and
  cleaned up after the first target turn
  ([PRIVACY, Handoff artifacts](https://github.com/Kc1t/alethe-agents/blob/12f6a98cc551e9b114daee4a18655647ec5a1a34/docs/PRIVACY.md#handoff-artifacts-and-redaction-limits)).
- **Reviews.** The merge panel finds the open GitHub PR for an agent worktree via local `gh`, and can run a read-only
  AI review in that worktree with no commits, pushes or GitHub comments. Squash-merge stays a human action, blocked
  when the head SHA moved, the PR is a draft or GitHub reports conflicts
  ([README](https://github.com/Kc1t/alethe-agents/blob/12f6a98cc551e9b114daee4a18655647ec5a1a34/README.md#what-it-does)).
- **Conflict handling between agents.** ADR 006: the app, not an agent, decides whether a merge conflicts, by a trial
  merge in a disposable worktree; files are classified to give the resolver minimal context. ADR 007: a resolver agent
  works in an ephemeral merge worktree; `merge_finalize` requires no markers and passing validation, then integrates
  `--ff-only`. The Merge Center UI was removed in 1.6.0; the backend remains
  ([ADR 006](https://github.com/Kc1t/alethe-agents/blob/12f6a98cc551e9b114daee4a18655647ec5a1a34/docs/adr/006-merge-analyzer.md),
  [ADR 007](https://github.com/Kc1t/alethe-agents/blob/12f6a98cc551e9b114daee4a18655647ec5a1a34/docs/adr/007-conflict-resolution.md)).
- **Sync conflicts.** Clients do a three-way merge (`base`, `local`, `remote`) per scope; the server only versions
  documents and returns `409 conflict` on a stale `If-Match`; the client retries up to 3 times. If both sides changed
  a field, local wins; with no base, remote wins
  ([SYNC_PROTOCOL, Merge](https://github.com/Kc1t/alethe-agents/blob/12f6a98cc551e9b114daee4a18655647ec5a1a34/docs/SYNC_PROTOCOL.md#merge)).
- **Offline.** Workspace state is local and the Cloud account is optional; on the free plan sync runs on "Sync now"
  or sign-in plus one check at startup; Supporter also syncs on change, on focus and every five minutes
  ([PRIVACY, network inventory](https://github.com/Kc1t/alethe-agents/blob/12f6a98cc551e9b114daee4a18655647ec5a1a34/docs/PRIVACY.md#network-and-process-inventory)).
- **Notifications.** Not documented beyond in-app toasts and Discord Rich Presence (on by default, generic text only)
  ([PRIVACY](https://github.com/Kc1t/alethe-agents/blob/12f6a98cc551e9b114daee4a18655647ec5a1a34/docs/PRIVACY.md#network-and-process-inventory)).

## Projects

- **Model.** Group → Project → Terminal → sub-tabs. A Project is "a saved working context: terminals, layout, color,
  local state"; a Group "opens, collapses, and suspends together"; subgroups nest groups; a Container is the visible
  frame of an open project, and closing it keeps the PTY running
  ([README, Core Concepts](https://github.com/Kc1t/alethe-agents/blob/12f6a98cc551e9b114daee4a18655647ec5a1a34/README.md#core-concepts),
  [OVERVIEW, Core Model](https://github.com/Kc1t/alethe-agents/blob/12f6a98cc551e9b114daee4a18655647ec5a1a34/docs/OVERVIEW.md#core-model)).
- **A project is a folder.** The `alethe` command opens the current or given folder as a project, reusing an existing
  one ([README, Terminal Command](https://github.com/Kc1t/alethe-agents/blob/12f6a98cc551e9b114daee4a18655647ec5a1a34/README.md#terminal-command)).
  Several repositories per project: not documented; each terminal and sub-tab has its own cwd
  ([FEATURES, Terminal Sub-Tabs](https://github.com/Kc1t/alethe-agents/blob/12f6a98cc551e9b114daee4a18655647ec5a1a34/docs/FEATURES.md#terminal-sub-tabs)).
- **What it holds.** Terminals, layout, colour and icons; per-project agent settings (`worktreeMode`,
  `validationCommands`, health check, review and conflict agent provider and model, `autoWorktree`,
  `mergePostAction`, Graphify) and a tooling manifest
  ([SYNC_PROTOCOL, Per-machine settings](https://github.com/Kc1t/alethe-agents/blob/12f6a98cc551e9b114daee4a18655647ec5a1a34/docs/SYNC_PROTOCOL.md#per-machine-settings)).
  Todos per project with a Pomodoro timer and a Git panel per project
  ([README](https://github.com/Kc1t/alethe-agents/blob/12f6a98cc551e9b114daee4a18655647ec5a1a34/README.md#what-it-does)).
  The orchestration board is scoped per project (round 1).
- **Tasks.** A task DAG with dependencies, priority, resource leases and statuses exists in the backend but is fed
  only by GSD `.planning/` files. The roadmap plans a first-class persisted `Task` bound to a worktree
  ([ROADMAP, Phase 1–2](https://github.com/Kc1t/alethe-agents/blob/12f6a98cc551e9b114daee4a18655647ec5a1a34/docs/ROADMAP.md#phase-1--own-the-task-model)).
- **Worktrees.** Two modes per project: `GitWorktree` under `<repo>/.alethe/worktrees/<id>/`, or `LocalCopy`
  (`git clone --local` with hardlinked objects). Whether `.git` is a file or a folder tells them apart; no extra state
  is stored ([ADR 003](https://github.com/Kc1t/alethe-agents/blob/12f6a98cc551e9b114daee4a18655647ec5a1a34/docs/adr/003-worktree-manager.md)).
- **Project identity across machines.** Cloud projects belong to the account; folders belong to machines. Each
  machine writes only its own `machines[<id>]` entry (path relative to home). A project added on another machine is
  listed as available, not created, until the user adds it with a found folder, a picked folder or none
  (`pendingRelocation`). Unmatched local projects link to remote ones by normalised Git remote or folder hint, via a
  local alias, so local ids never change. Setting groups can stay per-machine (`localOverrides`, published as
  `custom`) ([SYNC_PROTOCOL, Machines](https://github.com/Kc1t/alethe-agents/blob/12f6a98cc551e9b114daee4a18655647ec5a1a34/docs/SYNC_PROTOCOL.md#machines),
  [Project identity](https://github.com/Kc1t/alethe-agents/blob/12f6a98cc551e9b114daee4a18655647ec5a1a34/docs/SYNC_PROTOCOL.md#project-identity)).
- **Project home.** A global Home shows recent projects and terminals, quick actions and usage widgets
  ([FEATURES, Home and Continuity](https://github.com/Kc1t/alethe-agents/blob/12f6a98cc551e9b114daee4a18655647ec5a1a34/docs/FEATURES.md#home-and-continuity)).
  A per-project overview screen: not documented.
- **Instructions and memory.** Per-project instructions: not documented beyond the agents' own files. AI memory is a
  third-party `ai-memory` MCP bridge, off by default
  ([ai-memory design](https://github.com/Kc1t/alethe-agents/blob/12f6a98cc551e9b114daee4a18655647ec5a1a34/docs/superpowers/specs/2026-09-25-ai-memory-managed-service-design.md)).

## Artifacts

- **No artifact model.** There is no document, publishing or versioning feature for agent output. Content panes show
  files next to terminals: file explorer, Markdown, diffs, images, video and an embedded browser
  ([README](https://github.com/Kc1t/alethe-agents/blob/12f6a98cc551e9b114daee4a18655647ec5a1a34/README.md#what-it-does)).
- **Orchestration outputs.** The bundled `alethe` skill writes one folder per orchestration under `orchestrations/`
  next to the saved policy: per wave `state.json` and `plan.json`, per worker `prompt.txt`, logs, `result.md`,
  `outcome.json`, `diff.patch` and an optional `mark.json`. `report --format html` writes a single offline
  `report.html`. Isolated writer worktrees are never removed automatically
  ([operations.md](https://github.com/Kc1t/alethe-agents/blob/12f6a98cc551e9b114daee4a18655647ec5a1a34/src-tauri/assets/skills/alethe/references/operations.md)).
- **Handoff packets** are temporary Markdown files (see Collaborative work).
- **Backups and exports.** A profile backup ZIP holds `projects.json`, scrollback and handoff artifacts; a `.alethe`
  settings file holds the synced scopes without secrets or terminals
  ([PRIVACY, Export and deletion controls](https://github.com/Kc1t/alethe-agents/blob/12f6a98cc551e9b114daee4a18655647ec5a1a34/docs/PRIVACY.md#export-and-deletion-controls)).
- **Versioning of synced data.** Each Cloud scope is a JSON document with an integer version; earlier revisions are
  listed and restored by a normal `PUT` of the old payload. Free keeps the previous version, Supporter 30 days
  ([SYNC_PROTOCOL, Documents](https://github.com/Kc1t/alethe-agents/blob/12f6a98cc551e9b114daee4a18655647ec5a1a34/docs/SYNC_PROTOCOL.md#documents),
  [PRIVACY, Retention](https://github.com/Kc1t/alethe-agents/blob/12f6a98cc551e9b114daee4a18655647ec5a1a34/docs/PRIVACY.md#retention)).

## Remote workers and shared cloud

- **Where agents run.** Only on the local machine, as PTY child processes, including WSL distros on Windows through
  `wsl.exe -d <distro>` ([OVERVIEW](https://github.com/Kc1t/alethe-agents/blob/12f6a98cc551e9b114daee4a18655647ec5a1a34/docs/OVERVIEW.md),
  [wsl command builder](https://github.com/Kc1t/alethe-agents/blob/12f6a98cc551e9b114daee4a18655647ec5a1a34/src-tauri/src/system/wsl/command_builder/mod.rs)).
  SSH hosts, containers, VMs and cloud sandboxes: not documented.
- **No hosted execution.** The roadmap lists "No hosted orchestration" as a non-goal: "Everything stays local-first"
  ([ROADMAP, Explicit non-goals](https://github.com/Kc1t/alethe-agents/blob/12f6a98cc551e9b114daee4a18655647ec5a1a34/docs/ROADMAP.md#explicit-non-goals)).
- **Reaching the app from another device.** Only Remote Control over the LAN, direct HTTP/WebSocket, no relay or
  tunnel, no TLS (see Collaborative work).
- **What syncs between a person's devices.** Include-listed preferences, plugin enable state, project settings with
  each machine's folder, and the MCP and skill list without secret values. Terminals, scrollback, layouts, PTY and
  session ids, API keys and MCP secrets never travel; MCP env and header values are re-entered per machine. Documents
  are stored as plaintext JSON, not end-to-end encrypted
  ([SYNC_PROTOCOL, Payloads](https://github.com/Kc1t/alethe-agents/blob/12f6a98cc551e9b114daee4a18655647ec5a1a34/docs/SYNC_PROTOCOL.md#payloads-format-3),
  [PRIVACY](https://github.com/Kc1t/alethe-agents/blob/12f6a98cc551e9b114daee4a18655647ec5a1a34/docs/PRIVACY.md#network-and-process-inventory)).
  Sessions do not move between devices.
- **Machine identity.** A random id in a root `machine-id` file; non-default profiles use `<machineId>:<profileId>`.
  "Forget machine" removes a retired computer's entries on the next sync
  ([SYNC_PROTOCOL, Machines](https://github.com/Kc1t/alethe-agents/blob/12f6a98cc551e9b114daee4a18655647ec5a1a34/docs/SYNC_PROTOCOL.md#machines)).
- **Billing and quotas.** Free: 256 KB per scope, 30 writes per hour. Supporter: 1 MB, 600 writes per hour, plus
  reserved `workspace`, `stats` and `vault` scopes not yet written. Checkout runs through Polar
  ([SYNC_PROTOCOL](https://github.com/Kc1t/alethe-agents/blob/12f6a98cc551e9b114daee4a18655647ec5a1a34/docs/SYNC_PROTOCOL.md#billing)).
  Agents use the user's own CLI subscriptions (round 1).
- **Offline.** Agents keep running locally; sync just waits. A client that reads a newer payload format stops and asks
  the user to update, and never overwrites it
  ([SYNC_PROTOCOL, Payloads](https://github.com/Kc1t/alethe-agents/blob/12f6a98cc551e9b114daee4a18655647ec5a1a34/docs/SYNC_PROTOCOL.md#payloads-format-3)).
- **Self-hosting.** The desktop app is open source; the Cloud server is closed source. Not documented.

## Upstream docs copied

None: AGPL-3.0. Docs are linked at the pinned commit and summarized above.
