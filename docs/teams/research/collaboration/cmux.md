# cmux: teams, collaboration, projects, artifacts and remote workers

cmux is a native macOS app from Manaflow with Ghostty terminals, browser tabs and agent chats in one window. A Rust core
(cmux-tui) and an agent daemon (acpmux) also run headless on Linux and on cmux Cloud machines. The app and CLI are
GPL-3.0-or-later; the server directories (`web/`, `workers/…`, `services/iroh-relay-minter/`, one relay) are BUSL-1.1
([LICENSE](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/LICENSE)). It runs local
first, with optional self-run remote machines and a hosted cloud. Repo pinned at `4d37d76`. Round 1 (Chief, the bot)
is in [../cmux.md](../cmux.md).

Many of the repo docs cited below are design proposals or drafts. Each bullet says so where the doc does. The cmux-next
docs pages are generated from
[web/data/next-docs/pages.ts](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/web/data/next-docs/pages.ts)
(served at [cmux.com/next/docs](https://cmux.com/next/docs)). This file cites that source as "pages.ts".

## Teams, spaces and workspaces

- **Two unrelated units.** A *team* is an account object on cmux.com, used for billing, cloud machines, model accounts
  and contacts. A *space* is a local layout grouping: "a named set of windows and workspaces, for example Work and
  Personal", each with its own colour, icon, theme, terminal defaults and groups
  ([pages.ts L352](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/web/data/next-docs/pages.ts#L352)).
  Spaces aren't shared.
- **Layout hierarchy.** Window, then workspaces, then panes, then tabs. A tab is a terminal, browser, chat, file, diff
  or Markdown. Workspace groups nest workspaces in the sidebar
  ([pages.ts L298-L316](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/web/data/next-docs/pages.ts#L298-L316),
  [workspace-groups.md](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/docs/workspace-groups.md)).
- **Team roles.** There are two: `admin` and `member`. Admins invite, remove, change roles, rename, manage billing and
  delete. "A team always keeps one admin"
  ([team-settings-and-invites.md](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/docs/team-settings-and-invites.md)).
  The viewer gets a permission map (`updateTeam`, `inviteMembers`, `removeMembers`, `manageApiKeys`, `manageBilling`, …)
  (same doc, "Team API contract").
- **Invitations.** Admins can invite by email (1-20 addresses per request, with a role). They can also create a
  reusable link with an optional expiry of 1, 7 or 30 days, an optional use limit, and revocation. "Links grant `member`
  only; admin is granted by email invite or by promotion after join, so a leaked link never hands out admin"
  ([team-settings-and-invites.md](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/docs/team-settings-and-invites.md)).
- **Seats.** A Team subscription costs "$60 per member" and its quantity follows the member count. "Joining is never
  blocked"; a reconciler updates Stripe after membership changes. Pro and Max personal teams keep a fixed 3-member cap
  (same doc).
- **Sign-in.** Stack Auth (Hexclave) with cookie or native bearer tokens. The selected team travels in
  `X-Cmux-Team-Id`
  ([web/services/vms/README.md](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/web/services/vms/README.md#L38-L57)).
  An account is optional for local use: "The app, the CLI, terminals, browser tabs, remote machines, and Home are free"
  ([pages.ts L544-L566](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/web/data/next-docs/pages.ts#L544-L566)).
- **Multi-device.** Every signed-in Mac and iPhone is a device in a registry, keyed by device UUID and app-instance
  tag. Presence is "team scoped and owner bound": the first user to announce a `deviceId` owns it, and a co-member's
  heartbeat for it gets `403 device_owner_mismatch`
  ([presence-service.md](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/docs/presence-service.md)).
- **Hosting.** The app runs locally. Your own Linux boxes or Macs can run `cmux server`. cmux Cloud machines are
  hosted microVMs (see the last section).

## Collaborative work

- **People and group chats.** Home is a messages-style list. "People in your team show up as contacts. You can message
  one, or start a group chat with several people and Chiefs." Group chats have Hide Alerts, Pin/Unpin Conversation and
  Leave Group
  ([pages.ts L153-L155](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/web/data/next-docs/pages.ts#L153-L155)).
  The docs don't say how group-chat history is stored or shared.
- **Workspace presence.** The sidebar shows avatars of who is "Viewing this workspace". Focused viewers are at full
  opacity and passive viewers are dimmed. Viewing leases renew every 15 s and expire after 45 s
  ([CmuxWorkspacePresence README](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/Packages/Shared/CmuxWorkspacePresence/README.md),
  [WorkspacePresencePolicy.swift](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/Sources/Cloud/WorkspacePresencePolicy.swift)).
  Presence rooms come in two kinds. "An on-device room is account-private; Cloud rooms belong to a verified team", so
  teammates see each other only on Cloud workspaces (from source,
  [workspacePresence.ts](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/workers/presence/src/workspacePresence.ts)).
  "The Worker never changes terminal access or device reachability"; presence is display only.
- **Live viewing of a terminal by several people.** "Several Macs can view one Cloud terminal at once … whether they
  belong to one user or to several." The PTY owner (the host) decides the grid. Each viewer is a participant with a
  verified `user_id`, device kind and viewport. The size policy is one of `smallest`, `largest`, `latest`, `priority`
  or `fixed`, and viewers can be disconnected
  ([shared-terminal-sizing.md](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/docs/shared-terminal-sizing.md)).
  A Mac can also view another Mac's local terminal through Devices (same doc). Read-only versus input rights per viewer
  aren't documented. On the remote daemon, "A connected device can access every workspace and can run arbitrary
  commands as that user"
  ([cmux-tui/docs/remote.md](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/cmux-tui/docs/remote.md)).
- **One agent session, many clients.** acpmux "records every message, so any number of clients can attach to a
  session"
  ([pages.ts L660](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/web/data/next-docs/pages.ts#L660)).
- **Hand-off to a person.** `cmux vm handoff <id>` prints "a short attach block to paste to a human or another agent":
  id, provider, status, `attach: cmux vm shell <id>`, `inspect: cmux vm tools <id>`
  ([cmux-cloud-vm commands](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/skills/cmux-cloud-vm/references/commands.md)).
  Cloud machines belong to a team (see below), so a teammate can attach.
- **Agent-to-agent and person-to-agent messages.** `cmux agent message` delivers through hooks (covered in round 1).
  A proposed "Agent Rooms" layer adds stable addresses such as `reviewer@payments` and typed messages with per-recipient
  receipts (`queued`, `delivered`, `acknowledged`, `failed`, `dead-lettered`). Messages are stored before the
  recipient is woken. "An agent message cannot approve a merge, deployment, credential change, spending action". Status:
  in progress, with the broker implemented and persistence, UI and remote federation proposed
  ([plans/feat-agent-rooms/DESIGN.md](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/plans/feat-agent-rooms/DESIGN.md)).
- **Decisions inbox.** Feed collects permission requests, plan approvals and agent questions in a sidebar. Hooks park
  on a semaphore for up to 120 s
  ([feed.md](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/docs/feed.md)).
  It is per user. Assigning work to teammates isn't documented.
- **Reviews and comments.** No comment or review model. PRs attach to a workspace's sidebar row with `cmux pr <url>`
  ([pr-handoff.md](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/docs/pr-handoff.md)).
- **Notifications.** Notification rings and a Dock badge on the Mac. Push to iPhone is opt-in, with a "Hide content"
  option ([cmux.com/docs/ios](https://cmux.com/docs/ios)).
- **Conflict handling.** Session-level fencing exists only as a draft RFC (see the last section). Conflicts between
  people editing shared files aren't documented.
- **Offline.** Terminals and agents live in daemons and survive the app quitting
  ([pages.ts L635-L696](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/web/data/next-docs/pages.ts#L635-L696)).
  The phone keeps a versioned delta cursor per collection and gets a snapshot when its cursor is too old
  ([mobile-state-sync-v2.md](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/docs/mobile-state-sync-v2.md)).

## Projects

- **No project entity.** The closest units are the workspace (a set of panes with a working directory), the workspace
  group, and the space. Group configuration is "keyed by the anchor's working directory" with globs or path prefixes,
  longest match wins
  ([workspace-groups.md](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/docs/workspace-groups.md)).
- **Repo files cmux reads.**
  - A project-level `cmux.json` or `.cmux/cmux.json` overrides user declarations with the same `id`, "resolved from
    the agent session's directory"
    ([configuration.md](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/docs/configuration.md)).
  - `.cmux/cloud.json` (proposed) records a cloud environment recipe: size, setup, checks, named env vars, ports and
    layout. It is "committable, reviewable", and "A repo that ships `.cmux/cloud.json` never runs detection … on every
    machine, for every teammate"
    ([cloud-project-environments.md](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/docs/cloud-project-environments.md)).
  - Secrets are "named, never valued, in the repo" (same doc).
- **Work environment (proposal).** "owned by one user", "attached to a project or workspace group", holding a machine
  binding, setup recipe, agent hooks, a deny-by-default capability profile, credential references and a notification
  route. Every revision is immutable, and each session records the environment id and revision, so the UI can answer
  "why is this session allowed to do that?"
  ([cloud-work-environment.md](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/docs/cloud-work-environment.md)).
- **Worktrees.** Chief dispatches a worker into a fresh git worktree with `--worktree <repo>` (round 1). Workspace
  groups can carry a "New Worktree" action
  ([workspace-groups.md](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/docs/workspace-groups.md)).
  `cmux pr` resolves a workspace from any worktree of the same repo
  ([pr-handoff.md](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/docs/pr-handoff.md)).
- **Tasks.** Workspace todos: each workspace gets a status lane (todo, working, needs-attention, review, done),
  inferred from agent state, PRs and the dirty tree, or pinned by hand. It also gets a checklist that agents can edit
  ([configuration.md](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/docs/configuration.md)).
  These are local and not shared.
- **Templates.** "Save Layout as Template" saves a workspace's panes and tabs
  ([pages.ts L342](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/web/data/next-docs/pages.ts#L342)).
  `cmux vm layout export|apply` moves layouts as JSON between the Mac and machines
  ([cloud-agent-primitives.md](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/docs/cloud-agent-primitives.md)).
- **Project home screen, knowledge, shared memory.** Not documented. Chief memory is per user (round 1).

## Artifacts

- **No artifact store.** Files are viewed in place. "Markdown files open as rendered pages in a pane"; other files
  open in the editor or file preview
  ([pages.ts L423-L432](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/web/data/next-docs/pages.ts#L423-L432)).
  The Markdown panel live-reloads on every write. The bundled skill tells agents to write a plan file and open it with
  `cmux markdown open plan.md`
  ([cmux-markdown SKILL.md](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/skills/cmux-markdown/SKILL.md)).
- **Canvas layout.** An opt-in freeform 2D canvas places panes (terminal, browser, Markdown, file preview, agent
  session) on an infinite surface. It arranges panes and doesn't produce documents
  ([canvas-layout-design.md](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/docs/canvas-layout-design.md)).
- **Phone access to files.** `mobile.artifactFolderAccess` controls which folders iOS may browse "after a chat
  references a directory". Paths are compared canonically and symlinks can't escape
  ([configuration.md](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/docs/configuration.md)).
  The iroh transport "rejects artifact lanes until a concrete preview consumer registers"
  ([iroh-app-transport-architecture.md](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/docs/iroh-app-transport-architecture.md)).
- **Outputs from cloud machines.** `cmux vm run --sync --pull dist` uploads first and downloads a result.
  Checkpoints save a machine's disk, including its environment file, and fork or restore make new machines from them
  ([cmux.com/docs/cloud/workspaces](https://cmux.com/docs/cloud/workspaces),
  [cmux.com/docs/cloud/machines](https://cmux.com/docs/cloud/machines)).
- **Previews.** Machine ports open in a cmux browser tab over the owner's private WireGuard network. "They have no
  public URL" ([cmux.com/docs/cloud-security](https://cmux.com/docs/cloud-security)). A public-URL design exists as a
  plan
  ([plans/feat-cloud-vm-public-urls/DESIGN.md](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/plans/feat-cloud-vm-public-urls/DESIGN.md)).
- **Versioning, publishing, sharing documents.** Not documented.

## Remote workers and shared cloud

**Three kinds of place to run agents.** The Mac; a "remote machine", which is "a computer you own: a Mac mini, a Linux
box, or a server"; and a "cloud machine", which is "a remote computer that cmux sets up for you". All run the same
cmux-tui and acpmux, "so its workspaces and agents work like local ones"
([pages.ts L434-L496](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/web/data/next-docs/pages.ts#L434-L496),
[L680](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/web/data/next-docs/pages.ts#L680)).

**Own machines over SSH.**
- **Add Machine** (palette or sidebar) takes a host name or a Tailscale device. It checks SSH-key reach ("no
  passwords"), installs cmux-tui, "copies your agent profiles across", starts the agent daemon and shows a re-runnable
  checklist ([pages.ts L460-L490](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/web/data/next-docs/pages.ts#L460-L490)).
- **Who sees a machine.** "Only your own devices are probed. A teammate's machine shows only when they share it with
  you." Connections use SSH over the tailnet, and "cmux opens no public port" (same lines). The docs don't describe how
  a machine is shared.
- **`cmux server install ssh://user@host`** installs into `~/.local/bin` without sudo and verifies a SHA-256. It runs a
  systemd user unit with lingering, or a macOS LaunchAgent, so the session survives logout and reboot. "Nothing listens
  on the network but sshd." cmux "never accepts a host key for you" and disables agent, X11 and port forwarding
  ([pages.ts L491-L543](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/web/data/next-docs/pages.ts#L491-L543)).
- **Pairing without SSH (cmux-tui remote).** A daemon issues single-device invitations valid for five minutes, which
  must be approved on the daemon. Each device has its own key and revocation record, inside an end-to-end Noise
  session over iroh, relay or WebSocket. "Every enrolled device has full daemon authority, including all workspaces."
  To get different trust boundaries, "Use separate microVMs"
  ([cmux-tui/docs/remote.md](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/cmux-tui/docs/remote.md)).
- **Outbound-only sharing through Cloud.** `cmux machine-agent` registers a local session with cmux Cloud over
  outbound SSH and prints a one-time pairing code to enter in the Cloud TUI. "The agent opens no listener and changes
  no shell or SSH files"
  ([cmux-tui/docs/machines.md](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/cmux-tui/docs/machines.md)).
- **Draft: one "My machines" list across devices.**
  - Identity is the machine's daemon key; names, IPs and Tailscale identities are "reachability hints", and "none of
    them authorizes anything".
  - Starting a session uses a typed request (`machine.session.request`: agent enum, allowed cwd, prompt as data) with
    no command fields.
  - The target admits or refuses using a local per-peer trust tier: **None** (default toward a personal Mac), **Ask**,
    **Folders** (listed agents in listed folders) or **Shell** (not shipped).
  - Every request is logged on the target, and sessions started by a peer are labelled "Started by Build VM".
  - Team-shared machines are out of scope.
  - Source:
    [multi-machine-sessions.md](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/docs/multi-machine-sessions.md).

**cmux Cloud machines.**
- **What they are.** "Each machine is a microVM with its own Linux kernel", with passwordless root; "The VM is the
  security boundary" ([cloud-security](https://cmux.com/docs/cloud-security)). Claude Code, Codex, OpenCode and Pi
  are preinstalled with hooks wired to the Mac ([cloud/workspaces](https://cmux.com/docs/cloud/workspaces)).
- **Team ownership.** Every VM has an immutable `owner_team_id`, and access is "validated against the caller's current
  Stack team membership. The creator's user id and billing attribution do not independently grant access." Personal
  machines use the user's personal scope
  ([web/services/vms/README.md](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/web/services/vms/README.md#L38-L57)).
  The realtime machine list is per team
  ([workers/presence/README.md](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/workers/presence/README.md)).
  When an account is deleted, its shared-team machines pass to a sentinel rather than being destroyed
  ([vms README](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/web/services/vms/README.md)).
- **Shared model accounts.** "Provider accounts are team resources." A member's import is shared with the team by
  default in an organization and private in a personal scope. "An organization VM never inherits its creator's private
  access." Model credentials "never enter the machine"; the cmux TLS edge adds them after requests leave
  ([web/services/coderouter/README.md](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/web/services/coderouter/README.md),
  [cloud-security](https://cmux.com/docs/cloud-security)). `cmux ai-accounts upload claude` shares an account with the
  team ([cloud/workspaces](https://cmux.com/docs/cloud/workspaces)).
- **Pool or shared workspace.** Each machine is separate: no shared team workspace and no scheduler across members.
  `cmux vm run` picks a machine on first run from a directory and "remembers it for 14 days"
  ([cloud/workspaces](https://cmux.com/docs/cloud/workspaces)). There is also one pinned persistent "Base" machine per
  user ([cmux-cloud-vm commands](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/skills/cmux-cloud-vm/references/commands.md)).
- **How the UI reaches them.** Every machine joins its owner's private network (VPC), and the owner's computers join
  over WireGuard tunnels. The machine has "no public inbound port at all"
  ([vms README L742](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/web/services/vms/README.md#L742)).
  Lifecycle commands (create, delete, checkpoint, fork, pause) "run only on your Mac"
  ([cloud/workspaces](https://cmux.com/docs/cloud/workspaces)).
- **What syncs.**
  - `vm push` / `vm pull` (chunked, hashed, `--watch`).
  - Secrets go through `vm env set` into a 0600 file on the machine, sent "with PTY echo off", so "no server, command
    line, or screen ever holds them".
  - Big repos can be cloned in the cloud (`vm repo clone`, marked next).
  - Source:
    [cloud-agent-primitives.md](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/docs/cloud-agent-primitives.md).
- **Moving sessions.** `cmux cloud move` moves an existing chat to the cloud and `cmux cloud bring-back` returns it
  ([pages.ts L442-L451](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/web/data/next-docs/pages.ts#L442-L451)).
  `cmux session move <id> --to <ssh-destination|local>` exists
  ([multi-machine-sessions.md](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/docs/multi-machine-sessions.md)).
  A draft RFC treats a session as "a durable logical object". The surface, sidecar, account and machine are
  replaceable attachments. Its handoff packet carries references and digests, never credentials, and lease epochs
  fence writes so "two sidecars [cannot accept] prompts for one session". Phase 4 moves lease authority to the control
  plane for cloud and multi-device handoffs
  ([agent-runtime-handoff-and-routing.md](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/docs/rfcs/agent-runtime-handoff-and-routing.md)).
- **Offline.** Terminals survive disconnects and quitting cmux. After a daemon restart the layout returns, but
  running processes don't. Machines don't pause when idle; pausing keeps the disk, workspaces and history
  ([cloud/workspaces](https://cmux.com/docs/cloud/workspaces), [cloud/machines](https://cmux.com/docs/cloud/machines)).
  In-VM `cmux notify` lands in a durable ledger that the Mac drains on reconnect. Push to a closed laptop is next
  ([cloud-agent-primitives.md](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/docs/cloud-agent-primitives.md)).
- **Billing and quotas.**
  - Free accounts can't create machines.
  - Pro allows 5 active machines sharing 20 vCPU and 40 GB; Team allows "up to 5 active machines for each paid seat";
    Max shares 80 vCPU and 160 GB ([cloud/machines](https://cmux.com/docs/cloud/machines)).
  - Credits pay for cloud time and cmux-run models (1 credit = 1 USD). "Team plans pool the included credits of all
    seats" ([pages.ts L544-L566](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/web/data/next-docs/pages.ts#L544-L566)).
  - "There is no team-wide enforced policy yet" for network rules; each machine has its own
    ([cloud-security](https://cmux.com/docs/cloud-security)).
- **Self-hosting.** Own machines are self-run with `cmux server`. The cloud control plane is BUSL-1.1, "which requires
  a commercial license from Manaflow for production use, including self-hosting"
  ([LICENSE](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/LICENSE)).

**Phone.** The iOS app is a beta companion that pairs per device with a Mac through a Mobile Connect window. The public
page says terminal traffic goes directly over the user's network (Tailscale or WireGuard) and that cmux "does not proxy
or relay terminal traffic" ([cmux.com/docs/ios](https://cmux.com/docs/ios)). The newer transport doc instead makes
iroh with managed relays the default and calls IP addresses "reachability hints only"
([iroh-app-transport-architecture.md](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/docs/iroh-app-transport-architecture.md)).
A plan merges workspaces from every paired Mac into one phone list
([plans/feat-ios-multi-mac-workspaces/DESIGN.md](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/plans/feat-ios-multi-mac-workspaces/DESIGN.md)).

## Upstream docs copied

None: cmux is GPL-3.0-or-later (app, CLI, `docs/`, `plans/`, `skills/`, `cmux-tui/`) and BUSL-1.1 (`web/`, `workers/`),
neither of which allows verbatim copying under the owner's rule. The docs this summary relies on, all at `4d37d76`:

- [docs/team-settings-and-invites.md](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/docs/team-settings-and-invites.md) (117 lines): teams.
- [docs/multi-machine-sessions.md](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/docs/multi-machine-sessions.md) (383 lines, draft): remote workers.
- [docs/shared-terminal-sizing.md](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/docs/shared-terminal-sizing.md) (381 lines): collaboration.
- [docs/presence-service.md](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/docs/presence-service.md) (286 lines): teams, collaboration.
- [docs/rfcs/agent-runtime-handoff-and-routing.md](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/docs/rfcs/agent-runtime-handoff-and-routing.md) (547 lines, draft): remote workers.
- [docs/cloud-work-environment.md](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/docs/cloud-work-environment.md) (106 lines, proposal) and [docs/cloud-project-environments.md](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/docs/cloud-project-environments.md) (104 lines, design): projects, remote workers.
- [docs/cloud-agent-primitives.md](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/docs/cloud-agent-primitives.md) (126 lines, roadmap): remote workers, artifacts.
- [docs/workspace-groups.md](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/docs/workspace-groups.md) (157 lines): projects.
- [plans/feat-agent-rooms/DESIGN.md](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/plans/feat-agent-rooms/DESIGN.md) (154 lines, in progress): collaboration.
- [cmux-tui/docs/remote.md](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/cmux-tui/docs/remote.md) (456 lines) and [cmux-tui/docs/machines.md](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/cmux-tui/docs/machines.md) (114 lines): remote workers.
- [web/services/vms/README.md](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/web/services/vms/README.md) (872 lines) and [web/services/coderouter/README.md](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/web/services/coderouter/README.md): cloud machine and model-account ownership.
- [web/data/next-docs/pages.ts](https://github.com/manaflow-ai/cmux/blob/4d37d7676228b2c28cdc3b27d082cf5434b5506c/web/data/next-docs/pages.ts) (722 lines): source of the cmux-next docs pages (Home, workspaces, spaces, cloud, remote, server, plans, architecture).
