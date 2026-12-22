# Ralph TUI: teams, collaboration, projects, artifacts and remote workers

Ralph TUI is a Bun terminal app that runs an agent CLI (Claude Code, Codex, OpenCode and others) in an autonomous loop
over a task list from a tracker (prd.json, Beads, Jira, Linear), optionally in parallel worktrees. MIT licence. Runs
locally; any instance can listen for authenticated remote clients. Repo pinned at `c0424d7`. Round 1 skipped it because
it has no bot concept.

Sources: [README](https://github.com/subsy/ralph-tui/blob/c0424d7e08061b9fb5215ff14a51ab22557d122a/README.md) and the
docs site [ralph-tui.com](https://ralph-tui.com), built from
[website/content/docs/](https://github.com/subsy/ralph-tui/tree/c0424d7e08061b9fb5215ff14a51ab22557d122a/website/content/docs).

## Teams, spaces and workspaces

- No accounts, teams, roles or invitations. Not documented.
- The unit is a **project directory** with `.ralph-tui/config.toml`; global settings live in
  `~/.config/ralph-tui/config.toml`
  ([config-file.mdx](https://github.com/subsy/ralph-tui/blob/c0424d7e08061b9fb5215ff14a51ab22557d122a/website/content/docs/configuration/config-file.mdx)).
- Multi-machine for one operator: a TUI shows a Local tab plus one tab per configured remote instance
  (README, "Remote Instance Management").
- Sign-in: agent CLIs keep their own logins. Remote access uses a server token; tracker access uses each tracker's API
  key or token (env var or project config).

## Collaborative work

- No sharing between people, presence or comments inside Ralph. Not documented.
- Work moves through the external tracker: Ralph picks the highest-priority unblocked task, runs the agent, detects
  completion and marks the task done. With Jira it transitions the story to Done and posts a completion comment with the
  acceptance-criteria checklist, duration and summary; with Linear it moves the issue to the completed state and posts a
  comment. See [upstream/ralph-tui/jira-tracker.md](../upstream/ralph-tui/jira-tracker.md) and
  [upstream/ralph-tui/linear-tracker.md](../upstream/ralph-tui/linear-tracker.md).
- Remote control is full control: a client can view output, logs and task lists, pause, resume, cancel, add or remove
  iterations and start runs; "All operations work identically to local control" (README, "Full Remote Control").
- Conflict handling for parallel workers: completed workers merge one at a time in priority order, with a backup tag
  before each merge, AI resolution of three-way conflicts, rollback on failure and one re-queue per task. See
  [upstream/ralph-tui/merge-and-conflicts.md](../upstream/ralph-tui/merge-and-conflicts.md).
- Session persistence: state is saved to `.ralph-tui/session.json`; `ralph-tui resume` continues after crashes, resets
  stale `in_progress` tasks, and `--force` overrides a stale lock. A global registry
  `~/.config/ralph-tui/sessions.json` lists sessions across projects
  ([resume.mdx](https://github.com/subsy/ralph-tui/blob/c0424d7e08061b9fb5215ff14a51ab22557d122a/website/content/docs/cli/resume.mdx)).
- Notifications: remote reconnect toasts after three silent retries (README). Others not documented.

## Projects

- A project is a git working directory with `.ralph-tui/` (config, session state, iteration logs, progress file)
  ([config-file.mdx](https://github.com/subsy/ralph-tui/blob/c0424d7e08061b9fb5215ff14a51ab22557d122a/website/content/docs/configuration/config-file.mdx)).
- Tasks come from a tracker plugin: `prd.json`, Beads variants (git-backed, with dependencies), Jira (stories under an
  epic) or Linear (child issues under a parent). Blocking relations decide what can run
  ([plugins/overview.mdx](https://github.com/subsy/ralph-tui/blob/c0424d7e08061b9fb5215ff14a51ab22557d122a/website/content/docs/plugins/overview.mdx);
  jira-tracker.md; linear-tracker.md).
- A PRD can be written with an agent (`ralph-tui create-prd --chat`) and converted to tracker format (README).
- Memory between tasks: a progress file (`.ralph-tui/progress.md`) carries "cross-iteration context"; parallel workers
  keep isolated progress files (config-file.mdx).
- Prompt templates (Handlebars) and skills directories are configurable per project or globally (README).
- **Multi-epic sessions**: several epics form one session with one scheduler, one repo lock, one session branch and one
  merge queue; TUI epic tabs are view filters only (README).
- Worktrees: parallel workers get worktrees on branches named `ralph-parallel/<session>/<scope>/<task>`, removed after
  merge ([git-worktrees.mdx](https://github.com/subsy/ralph-tui/blob/c0424d7e08061b9fb5215ff14a51ab22557d122a/website/content/docs/parallel/git-worktrees.mdx)).
- No project home screen beyond the TUI dashboard (status, agent, tracker, branch, sandbox, auto-commit).

## Artifacts

- No artifact model. Outputs are commits (optional `autoCommit`) and per-iteration logs in `.ralph-tui/iterations`
  (config-file.mdx; `ralph-tui logs` in the README).
- Tracker comments act as the published summary of each finished task (Jira, Linear).
- No versioning beyond git, no publishing. Not documented.

## Remote workers and shared cloud

See [upstream/ralph-tui/remote.md](../upstream/ralph-tui/remote.md) and
[upstream/ralph-tui/sandbox.md](../upstream/ralph-tui/sandbox.md).

- Agents run where ralph-tui runs: the local machine or any machine the user starts it on. `--sandbox` wraps the agent
  in Bubblewrap (Linux) or `sandbox-exec` (macOS), limiting writes to the project and optional network cut-off; "not a
  VM-level security boundary".
- A server is any instance started with `ralph-tui run --listen` (default port 7890). Without a token it binds to
  localhost; with one it binds to all interfaces.
- Auth: a server token (90 days, shown once, rotatable with `--rotate-token`) and a connection token (24 hours,
  auto-refreshed). Remote actions are written to `~/.config/ralph-tui/audit.log`.
- Clients register remotes with `ralph-tui remote add <alias> <host:port> --token …` or the TUI's `A` form; they are
  stored with tokens in plain text in `~/.config/ralph-tui/remotes.toml`. `--secure` uses `wss://` behind a
  TLS-terminating proxy such as Caddy or nginx.
- Transport: direct WebSocket. No relay or tunnel service; reaching a remote is the user's network job.
- `ralph-tui run --remote-only` runs the TUI as a pure client with no local engine.
- **Config push**: `remote push-config` copies global or project config to one or all remotes, with preview, backup
  and TOML validation, then installs skills and templates on the remote.
- **Remote orchestration**: clients start, pause, resume and stop parallel runs (`orchestrate:*` messages) and receive
  worker and merge-queue events. One active orchestration per server.
- Who shares: anyone with the server token. No team pools, billing or quotas. Self-hosting is the only model.

## Upstream docs copied

- `upstream/ralph-tui/remote.md` — `website/content/docs/cli/remote.mdx`, 398 lines. Remote workers: remotes,
  tokens, config push, remote parallel orchestration, pure-client mode.
- `upstream/ralph-tui/sandbox.md` — `website/content/docs/configuration/sandbox.mdx`, 208 lines. Remote workers:
  where agents run and how they are confined.
- `upstream/ralph-tui/merge-and-conflicts.md` — `website/content/docs/parallel/merge-and-conflicts.mdx`, 120 lines.
  Collaboration: sequential merge queue, AI conflict resolution, rollback.
- `upstream/ralph-tui/jira-tracker.md` — `docs/jira-tracker.md`, 205 lines. Projects and collaboration: Jira as the
  task source, status mapping, completion comments.
- `upstream/ralph-tui/linear-tracker.md` — `docs/linear-tracker.md`, 125 lines. Projects and collaboration: Linear as
  the task source, status mapping, completion comments.
