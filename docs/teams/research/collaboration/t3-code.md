# T3 Code: teams, collaboration, projects, artifacts and remote workers

T3 Code is an MIT-licensed control plane for coding agents by T3 Tools Inc. A server runs on each machine that holds
code (an "environment"); desktop, web (`app.t3.codes`) and iOS/Android apps are clients. The optional hosted
**T3 Connect** relay links environments to an account. Repo pinned at `3bea7a0`. Round 1 covered subagents and
workflows: [../t3-code.md](../t3-code.md).

## Teams, spaces and workspaces

- **Unit: the environment.** "One running server and the machine, credentials, workspace access, and state it owns."
  A client connects to one or more environments ([glossary][gloss]).
- **One owner per server.** Access is by pairing or by the owner's T3 Connect account; there is no team or member
  model. Teams, roles and shared workspaces: not documented.
- **T3 Connect account** (Clerk identity). Every environment on the account is added to every signed-in device and
  connects by itself; a device can hide one ([remote-access](../upstream/t3-code/remote-access.md),
  [06_t3-connect](../upstream/t3-code/06_t3-connect.md)).
- **Device approval**: off by default ("any device signed into your T3 Connect account can connect"); turning on
  **Require approval for new devices** needs a 10-minute code approved from an existing device
  ([remote-access](../upstream/t3-code/remote-access.md)).
- **Scoped sessions**: pairing links and session tokens take `--scope` values such as `orchestration:read`,
  `filesystem:write` or `terminal:operate`; exchanges can narrow a grant, never widen it
  ([remote-access](../upstream/t3-code/remote-access.md), [environment auth][auth]).
- **Machine policy for organizations**: an admin deploys a JSON policy (MDM, GPO or file) that sets defaults, locks
  settings and limits permission modes, providers or remote access for every user on a machine ([managed policy][policy]).
- **Settings split**: appearance and keybindings per device; providers, thread rules, worktree cleanup and scheduled
  tasks per environment, with per-project overrides ([user guide][guide]).
- **Plan limits**: a free T3 Connect account links up to 3 hosts; a linked T3 Chat Pro or Premier account raises it to
  10 or 100 ([remote-access](../upstream/t3-code/remote-access.md)).

## Collaborative work

- **Guest links** share one thread with one person in their browser for 24 hours, no account needed. Guests see
  messages and agent activity live; their messages wait as a **Request** until the owner chooses **Send** or
  **Dismiss**. No diffs, file browser, model switching, forking or approvals for guests
  ([guest-links](../upstream/t3-code/guest-links.md)). Guest tokens are HMAC tokens bound to one share, not sessions
  ([environment auth][auth]).
- **Thread links** (`app.t3.codes/threads/<environment>/<thread>`): "Only someone connected to the machine running
  that thread can view it." **Prompt links** open a prefilled draft and never auto-send ([prompt links][prompt]).
- **Linked machines' threads** can be followed live, read-only, in the right panel; **Connect to interact** pairs
  directly ([remote-access](../upstream/t3-code/remote-access.md)).
- **Outside agents** (Claude Code, Codex, ChatGPT, bots) connect over MCP OAuth at read-only or up to a granted mode
  ([outside agents][outside]).
- **Hand-off between machines**: **Continue on another machine** moves an idle thread with its conversation, unpushed
  commits, uncommitted edits and new files into a new worktree on a linked machine. The original becomes read-only;
  scheduled tasks stay behind; moves over 50 MB ask to push first. An agent can only propose a move, via a card
  ([remote-access](../upstream/t3-code/remote-access.md)).
- **Hand-off between providers** transfers a budgeted history selection ([portable handoffs][handoffs]).
- **Offline**: settle and snooze queue locally and sync on reconnect; remote changes win if the thread changed
  ([thread sidebar][sidebar]).
- **Notifications**: mobile push, iOS Live Activities and Android Live Updates, delivered through the relay
  ([mobile notifications][notif], [relay README][relay]).
- Comments between people, review assignment and presence: not documented.

## Projects

- **A project is environment-local**: "An environment-local workspace record rooted at a directory": a Git repo, a
  multi-repo folder or a plain folder. Scratch threads need no project ([glossary][gloss], [user guide][guide]).
- **Repository identity** correlates clones across environments, but "work never silently crosses environments"
  ([05_remote](../upstream/t3-code/05_remote.md)). Pinning or archiving a project on several machines needs all of them
  connected ([project-settings](../upstream/t3-code/project-settings.md)).
- **Multi-repo projects**: discovered repos, external folders (up to 128), submodules, per-repo diffs and PRs, and a
  custom `worktreeLayout` script whose exact command text the user must approve
  ([multi-repo-projects](../upstream/t3-code/multi-repo-projects.md)).
- **Settings inheritance**: project override → environment setting → `t3.json` in the repo → built-in default
  ([project-settings](../upstream/t3-code/project-settings.md), [t3.json][t3json]).
- **Per-project**: providers on/off, worktree naming, sparse checkout, cleanup rules, scheduled tasks and webhooks
  ([project-settings](../upstream/t3-code/project-settings.md)).
- Project memory, knowledge or a project home screen: not documented.

## Artifacts

- **Visual replies**: agents render self-contained HTML (charts, diagrams, mockups) inline above the reply, sandboxed;
  local images are embedded so they survive file moves ([HTML renders][html]).
- **MCP Apps** render interactive UIs under tool calls; T3 asks before they run non-read-only tools or save files
  ([HTML renders][html]).
- **File access** goes through signed asset URLs for one file; an HTML page's URL also serves files under its own
  folder ([environment auth][auth]).
- On a linked machine, "files, images, and HTML renders stay on the remote machine until you connect directly"
  ([remote-access](../upstream/t3-code/remote-access.md)).
- **Browser tabs belong to the host environment**, shared between the user and agents from any device
  ([remote-access](../upstream/t3-code/remote-access.md)).
- Publishing, versioning or sharing artifacts: not documented.

## Remote workers and shared cloud

See [remote-access](../upstream/t3-code/remote-access.md), [05_remote](../upstream/t3-code/05_remote.md) and
[06_t3-connect](../upstream/t3-code/06_t3-connect.md).

- **Where agents run**: on the machine running the T3 server (laptop, workstation, VPS). "Code and prompts go
  directly from your host machine to your chosen provider—never through T3 Code servers" ([user guide][guide]).
  Hosted sandboxes: not documented.
- **T3 Connect**: the relay manages links, bootstrap credentials and managed Cloudflare tunnels; HTTP and WebSocket
  traffic goes directly to the environment's tunnel hostname. The environment mints a one-time credential bound to
  the client's DPoP key; Connect sessions last an hour and never renew on the host
  ([06_t3-connect](../upstream/t3-code/06_t3-connect.md)).
- **Adding a headless host**: `t3 up` or `t3 connect`; or `t3 connect --for <email>` waits up to 7 days for approval
  of the printed code ([remote-access](../upstream/t3-code/remote-access.md)).
- **Direct routes**: LAN, Tailscale HTTPS, VPN, public URL or SSH, with one-time pairing links; sessions unused for
  30 days must re-pair. The client picks the fastest working route and returns to preferred ones
  ([remote-access](../upstream/t3-code/remote-access.md)).
- **Desktop-managed SSH** downloads the runtime to `~/.t3/runtime`, starts or reuses a server and forwards ports
  ([remote-access](../upstream/t3-code/remote-access.md)).
- **Linked environments**: one machine's agents launch, message and delegate to threads on another through an OAuth
  peer link to its `/mcp`. Links are one-way, expire after 30 days idle, and narrow modes; below full access, linked
  work is fenced by an immutable `linkOrigin` ([05_remote](../upstream/t3-code/05_remote.md)).
- **Load balancing**: with 2+ machines, a client can auto-pick the host for new threads in shared projects
  (**Prefer**, **Normal**, **Less often**, **Manual only**); machines online under 22 hours a day count as often
  offline ([remote-access](../upstream/t3-code/remote-access.md)).
- **Device pools**: SSH device hosts and Simlock pools lease simulators and phones to threads ([devices][devices]).
- **Always-on**: a background user service; webhooks can be held up to 24 hours while offline
  ([background service][bg], [project-settings](../upstream/t3-code/project-settings.md)).
- **Usage**: subscription quotas pooled per provider across environments ([usage][usage]).
- **Self-hosting**: every server is self-hosted; the relay is T3's hosted control plane, with its source in
  `infra/relay` ([relay README][relay]).

## Upstream docs copied

All MIT, pinned at `3bea7a0`.

- `upstream/t3-code/remote-access.md` — `docs/user/remote-access.md`, 148 lines. Remote workers, hand-off between machines, teams (devices, approval).
- `upstream/t3-code/05_remote.md` — `docs/internals/05_remote.md`, 79 lines. Remote architecture, peer links.
- `upstream/t3-code/06_t3-connect.md` — `docs/internals/06_t3-connect.md`, 96 lines. Relay, tunnels, device approval.
- `upstream/t3-code/guest-links.md` — `docs/user/guest-links.md`, 21 lines. Collaboration.
- `upstream/t3-code/multi-repo-projects.md` — `docs/user/multi-repo-projects.md`, 92 lines. Projects.
- `upstream/t3-code/project-settings.md` — `docs/user/project-settings.md`, 74 lines. Projects, scheduled tasks.
- `upstream/t3-code/subagents.md` — `docs/user/subagents.md`, 22 lines. Round 1 agent doc.
- `upstream/t3-code/workflows.md` — `docs/user/workflows.md`, 99 lines. Round 1 agent doc.

[gloss]: https://github.com/pingdotgg/t3code/blob/3bea7a007b1287838d5e43b2307bc5ef78438874/docs/internals/00_glossary.md
[guide]: https://github.com/pingdotgg/t3code/blob/3bea7a007b1287838d5e43b2307bc5ef78438874/docs/user/README.md
[auth]: https://github.com/pingdotgg/t3code/blob/3bea7a007b1287838d5e43b2307bc5ef78438874/docs/internals/04_environment-auth.md
[policy]: https://github.com/pingdotgg/t3code/blob/3bea7a007b1287838d5e43b2307bc5ef78438874/docs/user/managed-policy.md
[prompt]: https://github.com/pingdotgg/t3code/blob/3bea7a007b1287838d5e43b2307bc5ef78438874/docs/user/prompt-links.md
[outside]: https://github.com/pingdotgg/t3code/blob/3bea7a007b1287838d5e43b2307bc5ef78438874/docs/user/outside-agents.md
[handoffs]: https://github.com/pingdotgg/t3code/blob/3bea7a007b1287838d5e43b2307bc5ef78438874/docs/user/portable-handoffs.md
[sidebar]: https://github.com/pingdotgg/t3code/blob/3bea7a007b1287838d5e43b2307bc5ef78438874/docs/user/thread-sidebar.md
[notif]: https://github.com/pingdotgg/t3code/blob/3bea7a007b1287838d5e43b2307bc5ef78438874/docs/user/mobile-notifications.md
[relay]: https://github.com/pingdotgg/t3code/blob/3bea7a007b1287838d5e43b2307bc5ef78438874/infra/relay/README.md
[t3json]: https://github.com/pingdotgg/t3code/blob/3bea7a007b1287838d5e43b2307bc5ef78438874/docs/user/t3-json.md
[html]: https://github.com/pingdotgg/t3code/blob/3bea7a007b1287838d5e43b2307bc5ef78438874/docs/user/html-renders.md
[devices]: https://github.com/pingdotgg/t3code/blob/3bea7a007b1287838d5e43b2307bc5ef78438874/docs/user/devices.md
[bg]: https://github.com/pingdotgg/t3code/blob/3bea7a007b1287838d5e43b2307bc5ef78438874/docs/user/background-service.md
[usage]: https://github.com/pingdotgg/t3code/blob/3bea7a007b1287838d5e43b2307bc5ef78438874/docs/user/usage.md
