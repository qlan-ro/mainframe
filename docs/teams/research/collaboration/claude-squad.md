# Claude Squad: teams, collaboration, projects, artifacts and remote workers

Claude Squad (`cs`) is a Go terminal app that runs several coding agents (Claude Code by default, also Codex, Gemini,
Aider) in separate tmux sessions, each on its own git worktree. AGPL-3.0, so nothing is copied here. Local only, single
user. Repo pinned at `070eb93`. Round 1 skipped it because it has no bot concept.

Sources: [README](https://github.com/smtg-ai/claude-squad/blob/070eb9387cda2be2e64aa1a32ee81be160c457a1/README.md) and
source files linked below. The docs site ([smtg-ai.github.io/claude-squad](https://smtg-ai.github.io/claude-squad/),
built from [web/](https://github.com/smtg-ai/claude-squad/tree/070eb9387cda2be2e64aa1a32ee81be160c457a1/web)) is a
single landing page with no further docs.

## Teams, spaces and workspaces

- No teams, accounts, roles, invitations or sign-in. Not documented.
- The README's "workspace" means an isolated git worktree per task ("Each task gets its own isolated git workspace").
- All state is per OS user: config in `~/.claude-squad/config.json` (path shown by `cs debug`) and instances in a state
  file in the same directory
  ([config/state.go](https://github.com/smtg-ai/claude-squad/blob/070eb9387cda2be2e64aa1a32ee81be160c457a1/config/state.go)).
- Agent sign-in stays with each agent CLI; the README only says to export `OPENAI_API_KEY` for Codex.

## Collaborative work

- No sharing, live viewing by others, comments, assignment or presence. Not documented.
- One person moves between sessions in one terminal: attach to reprompt (`↵`/`o`), detach (`ctrl-q`), switch between a
  preview tab and a diff tab (README, "Menu").
- Review before applying: the diff tab shows each session's changes against the base commit; `s` commits and pushes the
  branch to GitHub, `c` checks out (commits and pauses the session), `r` resumes it (README).
- Hand-off is through git: pausing commits any dirty changes locally, removes the worktree, keeps the branch and copies
  the branch name to the clipboard
  ([session/instance.go](https://github.com/smtg-ai/claude-squad/blob/070eb9387cda2be2e64aa1a32ee81be160c457a1/session/instance.go),
  `Pause`).
- Background work: with `--autoyes` (experimental), quitting the TUI launches a hidden daemon that keeps pressing Enter
  on prompts for every running session; starting `cs` again stops it
  ([main.go](https://github.com/smtg-ai/claude-squad/blob/070eb9387cda2be2e64aa1a32ee81be160c457a1/main.go),
  [daemon/daemon.go](https://github.com/smtg-ai/claude-squad/blob/070eb9387cda2be2e64aa1a32ee81be160c457a1/daemon/daemon.go)).
- No notifications documented.

## Projects

- No project object. `cs` must be run from inside a git repository; new sessions use the current directory's repo
  ([main.go](https://github.com/smtg-ai/claude-squad/blob/070eb9387cda2be2e64aa1a32ee81be160c457a1/main.go),
  [app/app.go](https://github.com/smtg-ai/claude-squad/blob/070eb9387cda2be2e64aa1a32ee81be160c457a1/app/app.go)).
- Each session (instance) stores title, repo path, worktree path, branch, base commit SHA, program, status and diff stats
  ([session/storage.go](https://github.com/smtg-ai/claude-squad/blob/070eb9387cda2be2e64aa1a32ee81be160c457a1/session/storage.go)).
- Worktrees live under `~/.claude-squad/worktrees/`; branches use a configurable `branch_prefix`, by default the OS
  user name ([session/git/worktree.go](https://github.com/smtg-ai/claude-squad/blob/070eb9387cda2be2e64aa1a32ee81be160c457a1/session/git/worktree.go),
  [config/config.go](https://github.com/smtg-ai/claude-squad/blob/070eb9387cda2be2e64aa1a32ee81be160c457a1/config/config.go)).
  A session can also start from an existing branch (branch picker overlay).
- Settings are global: default program, named **profiles** (name plus launch command) picked per session, auto-yes and
  daemon poll interval (README, "Configuration").
- A global limit of 10 instances (`GlobalInstanceLimit` in `app/app.go`).
- No instructions, memory, tasks or overview screen of its own; those stay with the agent CLI.

## Artifacts

- No artifact model. Outputs are commits on each session's branch; the diff tab is the only view of them (README).
- No versioning beyond git, no publishing or sharing. Not documented.

## Remote workers and shared cloud

- Agents run only on the local machine, inside tmux sessions created by `cs` (README, "How It Works").
- No remote machines, SSH, containers, cloud sandboxes, pairing, relay or self-hosted server. Not documented.
- Sessions persist across `cs` restarts through the state file and tmux; they do not move between devices.

## Upstream docs copied

None: the licence is AGPL-3.0
([LICENSE.md](https://github.com/smtg-ai/claude-squad/blob/070eb9387cda2be2e64aa1a32ee81be160c457a1/LICENSE.md)), and the
repo has no docs on these topics beyond the README.
