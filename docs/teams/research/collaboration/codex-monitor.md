# CodexMonitor: teams, collaboration, projects, artifacts and remote workers

CodexMonitor is a Tauri desktop app (with a work-in-progress iOS build) for running several Codex agents across local
workspaces through `codex app-server`. MIT licence. Local-first; an optional daemon lets another device drive it over
TCP, typically across the user's own Tailscale tailnet. Repo pinned at `dd61b9a`. Round 1 skipped it because it has no
bot concept.

Sources: [README](https://github.com/Dimillian/CodexMonitor/blob/dd61b9abd37de5ded86e82b9fe8a83fd49d46fa5/README.md)
(copied as [upstream/codex-monitor/README.md](../upstream/codex-monitor/README.md)),
[docs/mobile-ios-tailscale-blueprint.md](https://github.com/Dimillian/CodexMonitor/blob/dd61b9abd37de5ded86e82b9fe8a83fd49d46fa5/docs/mobile-ios-tailscale-blueprint.md),
[REMOTE_BACKEND_POC.md](https://github.com/Dimillian/CodexMonitor/blob/dd61b9abd37de5ded86e82b9fe8a83fd49d46fa5/REMOTE_BACKEND_POC.md),
[src/types.ts](https://github.com/Dimillian/CodexMonitor/blob/dd61b9abd37de5ded86e82b9fe8a83fd49d46fa5/src/types.ts).

## Teams, spaces and workspaces

- Single user. No accounts, teams, roles or invitations. Not documented.
- The unit is a **workspace**: a local folder added in the sidebar, persisted to `workspaces.json` in the app data
  directory (README, "Notes").
- Workspaces can be put into named **groups** and sorted (`WorkspaceGroup` in `src/types.ts`).
- Sign-in is only Codex's own account flow (`codex_login`, `account_read`, `account_rate_limits` in the README's IPC
  list); the sidebar shows the account's usage and credits.
- Multi-device: an iOS app (WIP) or another desktop can run in remote mode against a daemon, authenticated by one shared
  token. See [Remote workers](#remote-workers-and-shared-cloud).

## Collaborative work

- No sharing, presence, comments or hand-off between people. Not documented.
- Within one user: threads can be pinned, renamed, archived, copied and forked; each thread keeps its own draft; turns
  can be interrupted; follow-up messages queue or steer a running turn (README, "Workspaces & Threads" and "Composer").
- CLI sessions whose `cwd` matches a workspace path appear in its thread list, but are "not live-streamed unless
  resumed" (README, "Notes").
- Reviews: `/review` and `start_review` run Codex's own review on a thread. GitHub issues, PRs and PR comments are read
  through `gh`; "Ask PR" sends PR context into a new agent thread (README, "Git & GitHub").
- Notifications: sound notifications and a tray list of recent threads (README; `TrayRecentThreadEntry` in
  `src/types.ts`).
- Offline: on launch and window focus the app reconnects and refreshes thread lists (README, "Notes").

## Projects

- A workspace is a folder, usually a git repo. Each gets its own `codex app-server` process (README).
- Worktree and **clone** agents: a worktree workspace has `kind: "worktree"` and a `parentId`; a clone workspace keeps
  `cloneSourceWorkspaceId`. Worktrees live under the app data directory (`worktrees/<workspace-id>`), and the app no
  longer edits the repo's `.gitignore` (README; `src/types.ts`).
- Per-workspace settings: git root, launch scripts with icons, a worktree setup script, a worktrees folder, and an
  optional custom Codex binary and Codex home (`WorkspaceSettings` in `src/types.ts`; README, "Notes").
- Prompt library at global and workspace level; workspace prompts can be run in current or new threads (README).
- A home dashboard shows recent agent activity and a usage snapshot (README).
- Instructions, memory and agent roles stay in Codex's own config: settings sync to `$CODEX_HOME/config.toml`, and an
  Agents settings screen mirrors Codex's `[agents]` roles
  ([docs/multi-agent-sync-runbook.md](https://github.com/Dimillian/CodexMonitor/blob/dd61b9abd37de5ded86e82b9fe8a83fd49d46fa5/docs/multi-agent-sync-runbook.md)).

## Artifacts

- No artifact model. The conversation view renders reasoning, tool calls, diffs and review items (README; `ConversationItem`
  kinds in `src/types.ts`).
- Outputs are repo files, seen through the file tree, git diff panels, commit log and generated commit messages
  (README, "Git & GitHub" and "Files & Prompts").
- Image attachments go into the composer by picker, drag and drop or paste (README).
- No versioning, publishing or sharing. Not documented.

## Remote workers and shared cloud

See [upstream/codex-monitor/mobile-ios-tailscale-blueprint.md](../upstream/codex-monitor/mobile-ios-tailscale-blueprint.md)
and [upstream/codex-monitor/REMOTE_BACKEND_POC.md](../upstream/codex-monitor/REMOTE_BACKEND_POC.md).

- Agents run on the machine that hosts the backend: the local desktop by default, or a machine running
  `codex_monitor_daemon` (intended for WSL2/Linux, or the desktop itself for iOS).
- The daemon speaks line-delimited JSON-RPC over TCP. The first request must be `auth` with a token; there is no
  pairing, device list or per-user identity (POC doc).
- A client switches `backendMode` from `local` to `remote` and can save several remote targets (name, host, token,
  last connected). The only provider is `tcp` (`RemoteBackendTarget` in `src/types.ts`).
- Network path: the user's Tailscale tailnet. The desktop's Settings > Server has a Tailscale helper that detects the
  tailnet host name; "Hosted relay providers are out of scope" (blueprint).
- Headless: `codex_monitor_daemonctl start|stop|status` runs the daemon without the desktop UI (README).
- iOS defaults to remote mode; terminal and dictation are unavailable there. "The desktop daemon must stay running while
  iOS is connected" (blueprint).
- What syncs: nothing. The remote client calls the daemon for workspaces, threads, files, git and settings. Thread
  history stays in Codex's session files on the daemon host.
- Who shares: anyone holding the token. No team or pool. No billing or quotas.
- REMOTE_BACKEND_POC.md still says the daemon is "not wired into the desktop app yet"; the README and blueprint show it
  has since been wired in.

## Upstream docs copied

- `upstream/codex-monitor/README.md` — `README.md`, 318 lines. Workspaces, threads, worktrees and clones, settings,
  iOS remote setup and the headless daemon. Copied because the topic material is mainly there.
- `upstream/codex-monitor/REMOTE_BACKEND_POC.md` — `REMOTE_BACKEND_POC.md`, 73 lines. Remote workers: daemon protocol,
  token auth, method list.
- `upstream/codex-monitor/mobile-ios-tailscale-blueprint.md` — `docs/mobile-ios-tailscale-blueprint.md`, 86 lines.
  Remote workers: iOS to desktop over Tailscale.
