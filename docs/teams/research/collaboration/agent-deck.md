# Agent Deck: teams, collaboration, projects, artifacts and remote workers

Agent Deck is a single Go binary (TUI, CLI and web UI) that manages coding-agent sessions, each in its own tmux
session. MIT licence. It is local-first and self-hosted: one person's machine is the "controller", and other machines
join as SSH remotes or disposable sandboxes; there is no hosted service. Repo pinned at `58e2990`. Round 1 (the
conductor bot): [../agent-deck.md](../agent-deck.md).

## Teams, spaces and workspaces

- **No team unit or user accounts.** The unit of separation is a **profile** (`agent-deck -p work ...`), which has its
  own state database, event bus and message ledger under `profiles/<profile>/`
  ([architecture](https://github.com/asheshgoplani/agent-deck/blob/58e2990aeca8ff21396082824d88a66936bd2d58/docs/architecture.md)).
- **Account slots, not people.** When two logins share one macOS user, `AGENTDECK_ACCOUNT` or `--account` pins a
  session to a credential slot; restarts, forks and nested commands keep it. The docs say "`owner` identifies the
  credential slot, not a human"
  ([SSH accounts](https://github.com/asheshgoplani/agent-deck/blob/58e2990aeca8ff21396082824d88a66936bd2d58/docs/SSH-ACCOUNTS.md)).
  Groups and conductors can also be pinned to a different Claude config directory
  ([sessions](../upstream/agent-deck/sessions.md#per-group-claude-config)).
- **Web access is owner-only.** `agent-deck web` requires an owner token (generated and stored with mode 0600, or
  `--token`/`--token-file`); a tokened visit sets a 30-day cookie. `--read-only` serves a watch-only UI
  ([remote and web](../upstream/agent-deck/remote-and-web.md#web-mode)).
- **External assistants** connect with their own scoped token: `read` (default), `send`, `approve`, `launch`; no stop
  or delete tool ([assistants](../upstream/agent-deck/assistants-README.md#scopes)).
- Invitations, roles, membership: Not documented.

## Collaborative work

- **Hand-off between people is by file.** The session-share skill exports a Claude conversation to JSON (keys, tokens,
  home paths and thinking redacted by default); the colleague imports it and continues with full context
  ([session share](../upstream/agent-deck/session-share.md)). Transfer is manual (Slack, email, AirDrop).
- **Live viewing.** Several clients can watch the same tmux session; on touch devices the terminal is a cropped view
  that doesn't resize the window for desktop viewers. The web Chat tab is read-only unless `[web] chat_send = true`
  ([remote and web](../upstream/agent-deck/remote-and-web.md)). A `session viewers` command exists
  ([remote commands](../upstream/agent-deck/REMOTE-COMMANDS.md)); its semantics are not documented.
- **Fleet board.** The web **Fleet** tab can show a kanban by each session's annotated `status` (Needs input, Ready for
  review, In progress, Parked, Done, Untriaged), with goal, current state and decision hints; conductors are pinned
  above it ([remote and web](../upstream/agent-deck/remote-and-web.md#fleet-board-semantic-status)).
- **Command Center** shows conductors, active children, waiting decisions (with a comment action) and recent
  completions live, and can send instructions
  ([Command Center](https://github.com/asheshgoplani/agent-deck/blob/58e2990aeca8ff21396082824d88a66936bd2d58/docs/COMMAND-CENTER.md)).
- **Notifications**: browser push with `agent-deck web --push` when a session needs you
  ([remote and web](../upstream/agent-deck/remote-and-web.md#web-mode)), and conductor escalation to
  Telegram/Slack/Discord/Mattermost (round 1).
- **Forks** carry the conversation via each tool's native fork and, from the TUI, a new worktree with the parent's
  uncommitted state ([sessions](../upstream/agent-deck/sessions.md#forking-sessions)).
- **Offline**: remote Chat mode caches history locally and writes messages to an outbox, delivered later with an
  idempotency key; a message of unknown fate shows as `uncertain` rather than being resent
  ([remote and web](../upstream/agent-deck/remote-and-web.md#chat-mode)).
- Comments on outputs, assignment between people, presence: Not documented.

## Projects

- **No project object.** Sessions are created in a path (`agent-deck add <path>`) and organized in nested **groups**.
  A group carries policy: `default_path`, `max_concurrent`, and per-group Claude config/env file. Groups can be
  declared in `config.toml`. The docs say to create a group only when "something policy-shaped differs" and to use
  parent linkage, not group names, for dispatch relationships
  ([sessions](../upstream/agent-deck/sessions.md#declarative-groups)). A design proposes a one-line group **purpose**
  and an explicit task id
  ([session identity design](https://github.com/asheshgoplani/agent-deck/blob/58e2990aeca8ff21396082824d88a66936bd2d58/docs/design/2026-07-26-session-identity-and-group-purpose.md)).
- **Per-project state in the repo**: skills attached per project are written to `.agent-deck/skills.toml` and
  materialized into `.claude/skills`; MCP servers toggle per project (LOCAL) or globally
  ([sessions](../upstream/agent-deck/sessions.md#skills-manager)).
- **Worktrees**: sibling, `.worktrees/` subdirectory or custom location; `.worktreeinclude` copies ignored files;
  setup/destroy scripts in `.agent-deck/` need approval; `worktree finish` merges and removes; bare-repo layouts are
  supported ([worktrees](../upstream/agent-deck/worktrees.md)).
- Multiple repos per session, a project home screen: Not documented.

## Artifacts

Not documented. Agent output stays in the terminal and the tool's own transcript. The nearest things are session
annotations (goal, state, decision) shown on the Fleet board, conductor state files (`LEARNINGS.md`, `task-log.md`;
see [conductor](../upstream/agent-deck/conductor-README.md#state-files)) and exported session JSON files.

## Remote workers and shared cloud

See [remote and web](../upstream/agent-deck/remote-and-web.md),
[remote commands](../upstream/agent-deck/REMOTE-COMMANDS.md) and
[plug in any machine](../upstream/agent-deck/PLUG-IN-ANY-MACHINE.md). Key facts:

- **Remotes are other agent-decks over SSH.** `agent-deck remote add dev user@dev-box` registers a host (installing
  agent-deck there if missing). The local machine is the controller; it polls remotes and shows their sessions in the
  same tree. Auth is the user's own `ssh`, keys and `~/.ssh/config`, with host key checking kept on. "A remote does
  not connect back to your machine. Your controller connects to it"
  ([security](https://github.com/asheshgoplani/agent-deck/blob/58e2990aeca8ff21396082824d88a66936bd2d58/docs/guide/security.md#remotes-and-ssh)).
- **Commands proxy through.** `remote <name> <command>` runs list, show, send, launch, fork, archive and more on the
  remote; paths, worktrees and account slots resolve there. New-session in remote mode takes path suggestions from the
  remote host. The controller keeps older remotes' binaries updated.
- **Results across machines.** Completion notifications are parent-linked and "a `parent_session_id` cannot point
  across machines", so `remote drain <name> --into <conductor>` pulls a remote's reports into a local conductor's
  inbox. Remote reads (`recall timeline`, `events follow`) stream over SSH with cursors
  ([remote recall](https://github.com/asheshgoplani/agent-deck/blob/58e2990aeca8ff21396082824d88a66936bd2d58/docs/remote-recall.md)).
- **Per-session SSH** (`add --ssh user@host --remote-path ...`) runs one session on a host without a registered remote
  ([CLI reference](https://github.com/asheshgoplani/agent-deck/blob/58e2990aeca8ff21396082824d88a66936bd2d58/skills/agent-deck/references/cli-reference.md)).
- **Disposable sandboxes via providers.** A provider is any executable speaking a JSON stdin/stdout contract with
  `create`, `list`, `status`, `destroy`; after `create` the machine becomes a normal remote. A Docker provider ships
  as an example; cloud VMs are possible. Each sandbox records an **owner** label (`[sandbox] owner` or `$USER`) that
  the provider can show in its own console.
- **Local Docker sandbox**: the project is bind-mounted read-write; host tool auth is shared into containers, except
  the macOS Claude Keychain login ([worktrees](../upstream/agent-deck/worktrees.md#docker-sandbox)).
- **Secrets do not sync.** A session uses the secrets of the machine it runs on; `secret push <name> <remote>` copies
  one over SSH stdin; `--ssh` and Docker sessions don't get `secret:` values
  ([secrets](https://github.com/asheshgoplani/agent-deck/blob/58e2990aeca8ff21396082824d88a66936bd2d58/docs/guide/secrets.md#remotes)).
- **UI reach.** The web UI binds loopback by default; reaching it from a phone is via Tailscale Serve/Funnel or a reverse
  proxy, with an owner token and per-device lockout on failed sign-ins. No relay is run by the project.
- Who shares a remote is whoever has SSH access as that user; team pools, quotas and billing: Not documented.

## Upstream docs copied

- `upstream/agent-deck/remote-and-web.md` — `docs/guide/remote-and-web.md`, 309 lines: remote workers, web access,
  live viewing, push, offline chat outbox, fleet board.
- `upstream/agent-deck/REMOTE-COMMANDS.md` — `docs/REMOTE-COMMANDS.md`, 124 lines: remote workers.
- `upstream/agent-deck/PLUG-IN-ANY-MACHINE.md` — `docs/PLUG-IN-ANY-MACHINE.md`, 327 lines: remote workers (sandbox
  providers), owners.
- `upstream/agent-deck/sessions.md` — `docs/guide/sessions.md`, 328 lines: projects (groups, per-project skills and
  MCP), account pinning, forks.
- `upstream/agent-deck/worktrees.md` — `docs/guide/worktrees.md`, 224 lines: projects (worktrees), Docker sandbox.
- `upstream/agent-deck/session-share.md` — `skills/agent-deck/references/session-share.md`, 206 lines: collaboration
  (hand-off between developers).
- `upstream/agent-deck/conductor-README.md` — `docs/conductor/README.md`, 349 lines: round-1 bot (conductor).
- `upstream/agent-deck/assistants-README.md` — `docs/assistants/README.md`, 135 lines: round-1 bot doc; scoped access
  for external assistants (teams).
- `upstream/agent-deck/orders.md` — `docs/orders.md`, 88 lines: round-1 bot doc (standing orders).
