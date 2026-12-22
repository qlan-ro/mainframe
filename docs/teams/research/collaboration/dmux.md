# dmux: teams, collaboration, projects, artifacts and remote workers

dmux is a Node terminal app that opens a tmux pane per task, each with its own git worktree and branch, and launches
one or more agent CLIs in it (Claude Code, Codex, OpenCode and nine others). MIT licence. Local only, single user.
Repo pinned at `8cb3d92`. Round 1 skipped it because it has no bot concept.

Sources: [README](https://github.com/standardagents/dmux/blob/8cb3d926631a9349ab67f7ece41d218427ac7e24/README.md), the
docs site [dmux.ai](https://dmux.ai), whose pages are JavaScript render functions in
[docs/src/content/](https://github.com/standardagents/dmux/tree/8cb3d926631a9349ab67f7ece41d218427ac7e24/docs/src/content),
and the maintainer notes in
[context/](https://github.com/standardagents/dmux/tree/8cb3d926631a9349ab67f7ece41d218427ac7e24/context).

## Teams, spaces and workspaces

- No accounts, teams, roles, invitations or sign-in. Not documented.
- The closest thing to a team is a **team settings layer**: `.dmux.defaults.json`, committed in the repo, holds "defaults
  shared across the project". Global `~/.dmux.global.json` overrides it, and project `.dmux/settings.json` overrides
  both ([configuration.js](https://github.com/standardagents/dmux/blob/8cb3d926631a9349ab67f7ece41d218427ac7e24/docs/src/content/configuration.js)).
- The working unit is a **tmux session** per project, named like `dmux-your-project-a1b2c3d4`
  ([core-concepts.js](https://github.com/standardagents/dmux/blob/8cb3d926631a9349ab67f7ece41d218427ac7e24/docs/src/content/core-concepts.js)).
- Agent sign-in stays with each CLI. dmux's own inference (naming, commit messages, pane analysis) uses an API-key
  provider, an OpenAI-compatible endpoint, or a Codex or Grok Build login (README, "Quick Start").

## Collaborative work

- No sharing between people, presence, comments or assignment. Not documented.
- Collaboration is between agents on one machine
  ([multi-agent.js](https://github.com/standardagents/dmux/blob/8cb3d926631a9349ab67f7ece41d218427ac7e24/docs/src/content/multi-agent.js)):
  - **A/B pairs and multiple runs**: one prompt launches up to three panes per selected agent, each in its own worktree;
    the person compares, merges the winner and closes the rest.
  - **Agents sharing a worktree**: `a` adds another agent to an existing worktree (for example one codes, one reviews);
    `A` adds a plain shell. Closing a pane leaves the worktree until its last pane closes.
- Status and attention: each pane is `working`, `analyzing`, `waiting` or `idle`; panes that need the person get a
  sidebar and border indicator and, on macOS, a native notification when not focused (core-concepts.js).
- Autopilot (`enableAutopilotByDefault`, default on) accepts agent option dialogs "when no risk is detected"; the default
  `permissionMode` is `bypassPermissions` (configuration.js).
- Conflict handling: merging is two-phase (main into the worktree, then the worktree into main). On conflict dmux aborts
  and offers an AI resolution pane in the same worktree or manual resolution. See
  [upstream/dmux/MERGE.md](../upstream/dmux/MERGE.md).
- Hand-off to people is through git: the pane menu offers Merge or "Create GitHub PR" (README).
- Pane visibility: hide a pane, hide all others, or show one project only, without stopping work (core-concepts.js).

## Projects

- A project is a git repository. Pane tracking lives in `.dmux/dmux.config.json`; worktrees live in
  `.dmux/worktrees/<slug>/` (core-concepts.js).
- **Multi-project sessions**: `p` attaches another repo to the same tmux session. Each project keeps its own `.dmux/`
  and worktree space and appears as a sidebar group
  ([multi-project.js](https://github.com/standardagents/dmux/blob/8cb3d926631a9349ab67f7ece41d218427ac7e24/docs/src/content/multi-project.js)).
- **Nested worktrees**: dmux discovers a worktree inside another project's directory (monorepo packages) and merges the
  deepest first (multi-project.js).
- Branch options per pane: base branch, branch prefix and an explicit branch or worktree name, for example a ticket ID
  (README, "Git Branch Controls").
- Project settings: enabled agents, default agent, permission mode, autopilot, goal mode, base branch and prefix,
  notifications (configuration.js).
- Lifecycle hooks run on pane create and close, worktree create and remove, pre- and post-merge, and on "Run Test" and
  "Run Dev". dmux looks in `.dmux-hooks/` at the repo root first (dmux's own repo commits one), then `.dmux/hooks/`, then
  `~/.dmux/hooks/`; an agent pane can write hooks from a plain-language request
  ([hooks.js](https://github.com/standardagents/dmux/blob/8cb3d926631a9349ab67f7ece41d218427ac7e24/docs/src/content/hooks.js),
  [context/HOOKS.md](https://github.com/standardagents/dmux/blob/8cb3d926631a9349ab67f7ece41d218427ac7e24/context/HOOKS.md)).
- Durable terminals: dmux records each terminal's directory and agent session and resumes the conversation when a pane
  or session is recreated (README; core-concepts.js).
- No instructions, memory, tasks or project home screen of its own.

## Artifacts

- No artifact model. Outputs are worktree files and commits.
- A read-only file browser per worktree searches files and previews contents or git diffs (core-concepts.js).
- Auto-commit before merge writes an AI-generated conventional commit message, falling back to a generic one
  ([merging.js](https://github.com/standardagents/dmux/blob/8cb3d926631a9349ab67f7ece41d218427ac7e24/docs/src/content/merging.js)).
- Dev-server URLs: the `run_dev` hook can start a dev server, optionally open a public tunnel with cloudflared or ngrok,
  and POST the URL back to dmux through `DMUX_CALLBACK_URL` (context/HOOKS.md).
- No versioning beyond git, no publishing. Not documented.

## Remote workers and shared cloud

- Agents run only on the local machine in tmux panes. No SSH targets, containers, cloud sandboxes, pairing or relay are
  documented.
- [context/API.md](https://github.com/standardagents/dmux/blob/8cb3d926631a9349ab67f7ece41d218427ac7e24/context/API.md)
  describes a localhost-only HTTP API (no authentication) with an SSE pane stream and a web dashboard, and lists
  "Authentication/authorization" and "Remote access" as future work. At this commit `src/server/` holds only
  `embedded-assets.ts` and the dependencies include no HTTP server, so whether that API still ships is unclear.
- No team or shared workers, billing or self-hosting. Not documented.

## Upstream docs copied

- `upstream/dmux/MERGE.md` — `context/MERGE.md`, 252 lines. Collaboration and projects: two-phase merge, AI or manual
  conflict resolution, pane lifecycles during a merge.

Not copied: the dmux.ai pages are JavaScript files (`docs/src/content/*.js`) that render HTML, not Markdown docs, so
they are cited at the pinned commit instead. `context/HOOKS.md` (863 lines) is about lifecycle scripts rather than the
five topics, and `context/API.md` may describe a removed server; both are linked above.
