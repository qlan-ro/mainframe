# Happy: teams, collaboration, projects, artifacts and remote workers

Happy (Slopus, MIT) is a desktop app, iOS and Android apps, the original `happy` CLI and an encrypted relay. All of it runs on Happy Agent, a headless agent daemon. Teams run their own team server (one Happy Agent in team mode) or use the hosted Happy Cloud ([slopus/happy README](https://github.com/slopus/happy/blob/cac1b1348841e526e04ee20333aecf6cee82f066/README.md), [Happy Cloud](https://happy.engineering/cloud/)). The product repo is pinned at `cac1b13`. Most of the collaboration docs live in the MIT [slopus/happy-agent](https://github.com/slopus/happy-agent/tree/658c3365fb7de5cf53d32bc62da5e0a8f0f5b46b) repo, pinned at `658c336`, and on happy.engineering. The site's source repo ([slopus/slopus.github.io](https://github.com/slopus/slopus.github.io)) has no licence, so its pages are summarized here and not copied. Bots are covered in round 1: [../happy.md](../happy.md).

## Teams, spaces and workspaces

Happy has three deployment shapes:

- **Standalone.** One person's Happy Agent, reached over an owner-only Unix socket with a local bearer token. No Happy account is needed for provider access ([docs/README.md](https://github.com/slopus/happy-agent/blob/658c3365fb7de5cf53d32bc62da5e0a8f0f5b46b/docs/README.md), [team-mode.md](https://github.com/slopus/happy-agent/blob/658c3365fb7de5cf53d32bc62da5e0a8f0f5b46b/docs/team-mode.md)).
- **Team server (self-hosted).** See [upstream/happy/happy-teams.md](../upstream/happy/happy-teams.md) and [upstream/happy/team-mode.md](../upstream/happy/team-mode.md).
  - A team is a WorkOS organization with a registered Happy Agent endpoint. Its creator becomes the administrator. Creating a team deploys no server.
  - Members sign in through "Happy Social" (WorkOS). Every request, health checks included, carries a WorkOS access token checked against the configured organization. Enterprise JWT sign-in (Okta, Entra ID and others) is an alternative ([Team Server](https://happy.engineering/guides/team-server/)).
  - Invitations go by email through WorkOS, sent by an active admin bot (the Chief of Staff). An invitation creates an ordinary member, never an admin.
  - Roles are only owner and member. The owner alone can rename the installation, change the default model and voice, toggle global skills, manage connectivity and archive another member's task. Per-member permissions and a remove-member action are not built. "Stopping the server cuts everyone off at once" ([Team Server](https://happy.engineering/guides/team-server/)).
  - Members can carry a `role` and a `follows` text, which can be seeded in `[feature.team.members]` in `happy.toml` ([team-mode.md](../upstream/happy/team-mode.md)).
- **Happy Cloud (hosted).** See the [Happy Cloud overview](https://happy.engineering/cloud/) and [Roles, permissions & policies](https://happy.engineering/cloud/permissions/).
  - Members sign in with Apple, GitHub or an emailed six-digit code, then create a team or accept an invitation. The team name becomes the team's address. Its creator is the first owner. New teams can start on a wait list.
  - The API calls the team a "server" and the groups inside it "teams". People are owners or members and hold the permissions of every group they are in. A team has up to 64 groups, which can nest. There are about 20 permissions, such as `content.write`, `pools.manage`, `repositories.manage` and `providers.own`.
  - Policies (JSON rules or Python) narrow what anyone, owners included, may do to computers, repositories, vaults, plugins, secrets and memory.
- **Sharing your own machine.** Turn on Tailcat and privately send someone the address, port and API token. "They are then you": they share your projects, sessions, accounts and sandbox choice. Revoking means turning Tailcat off and rotating `[api] token` ([Team Server](https://happy.engineering/guides/team-server/#share-your-own-computer-with-someone)).

Multi-device:

- On a team server, each member pairs their own phone.
- Phone sync uses the relay's public-key account. The client signs a challenge, and the server upserts an account by public key and issues a JWT ([user-identity.md](https://github.com/slopus/happy/blob/cac1b1348841e526e04ee20333aecf6cee82f066/docs/user-identity.md)).
- Desktop pairing shows one QR code, with either a direct pairing that needs no Cloud account (an emoji check) or a Happy Cloud sign-in that the phone approves ([desktop-pairing.md](https://github.com/slopus/happy/blob/cac1b1348841e526e04ee20333aecf6cee82f066/docs/desktop-pairing.md)).

## Collaborative work

On a team server, everything is shared:

- Shared: projects, tasks, sessions, Surfaces and the server's provider accounts. Any member can read and write any of them ([Team Server](https://happy.engineering/guides/team-server/)).
- Each member's own: sign-in, profile, drafts, task and sidebar order, and phone.
- **Live viewing and steering.** A teammate's new task appears at the top of your sidebar with their face on it. Opening it means reading along live, and a typed message goes in under your name ([Tasks](https://happy.engineering/tasks/)).
- **Speaker identity.** Each message is stored with its author, and the agent is told who is speaking. This "grants nothing: every member's messages carry the same authority" ([Team Server](https://happy.engineering/guides/team-server/)).
- **No per-session invites.** No session-level sharing control exists on the team server ([Remote server](https://happy.engineering/guides/remote-server/#share-it-with-your-team)). The relay README still advertises inviting "a colleague or a friend into the session" for the original CLI, and the relay API has friend routes (`/v1/friends/*`) ([README](https://github.com/slopus/happy/blob/cac1b1348841e526e04ee20333aecf6cee82f066/README.md), [api.md](https://github.com/slopus/happy/blob/cac1b1348841e526e04ee20333aecf6cee82f066/docs/api.md)). The iOS port has no entry point for friends ([FEATURES.md](https://github.com/slopus/happy/blob/cac1b1348841e526e04ee20333aecf6cee82f066/packages/happy-ios/docs/FEATURES.md)).
- **Joining and leaving.** Members join new tasks and Surfaces by default and can leave any of them. An agent can loop a teammate in with `loop_in_teammate`, which puts a `looped_in` unread mark on all of that member's connections, phone included ([team-mode.md](../upstream/happy/team-mode.md)).
- **Presence.** Online or Away. Away stops agents from waiting on that person ([Tasks](https://happy.engineering/tasks/), [agents-and-collaboration.md](../upstream/happy/agents-and-collaboration.md)).
- **Viewers.** Who is looking at an agent session, a Surface or an artifact right now, plus each person's durable `lastSeenAt`. Team mode only ([API.md, Viewers](https://github.com/slopus/happy-agent/blob/658c3365fb7de5cf53d32bc62da5e0a8f0f5b46b/packages/happy-agent/API.md#viewers)).
- **Notifications.** The Feed is one list per person of new tasks, bots, Surfaces, artifacts and artifact versions. Unseen changes to one subject fold into one entry, and document edits fold into 10-minute edit sessions ([API.md, Feed](https://github.com/slopus/happy-agent/blob/658c3365fb7de5cf53d32bc62da5e0a8f0f5b46b/packages/happy-agent/API.md#feed), [Feed](https://happy.engineering/feed/)).
- **Inbox.** Agent questions appear as one state in the chat and the Inbox ([agents-and-collaboration.md](../upstream/happy/agents-and-collaboration.md)).
- **Happy Cloud differences** ([Happy Cloud](https://happy.engineering/cloud/)):
  - Each member has a private conversation with each bot.
  - Every turn "acts for" one person, stamped by the service. A turn that two people wrote into acts for no single person, so it changes shared content only if every one of them could.
  - The Handbook holds pages that people and agents draft and an owner applies.
- **Comments, reviews and assignment.** Tasks have one owner ([Tasks](https://happy.engineering/tasks/)). Comment threads and review workflows: not documented.
- **Conflict handling.**
  - Writes use version handshakes: `If-Match` on profiles, and the `previous` value on bot settings ([team-mode.md](../upstream/happy/team-mode.md), [bot-settings.md](../upstream/happy/bot-settings.md)).
  - A write to an artifact that someone else changed during the call fails instead of overwriting it ([API.md, Artifacts](https://github.com/slopus/happy-agent/blob/658c3365fb7de5cf53d32bc62da5e0a8f0f5b46b/packages/happy-agent/API.md#artifacts)).
- **Offline.**
  - The iOS app reads from disk first and applies every action optimistically. Actions wait in a durable outbox, are sent idempotently with backoff, and roll back quietly when refused ([offline-first.md](https://github.com/slopus/happy/blob/cac1b1348841e526e04ee20333aecf6cee82f066/packages/happy-ios/docs/offline-first.md)).
  - The relay keeps encrypted sessions readable from the phone while the server is offline ([Team Server](https://happy.engineering/guides/team-server/)).

## Projects

See [upstream/happy/workspaces.md](../upstream/happy/workspaces.md). Key facts:

- **Projects and workspaces.** A project is a registered folder, or a repository the daemon cloned. "Every project is itself a workspace", the root of a tree whose workspaces nest to any depth ([API.md, Projects and workspaces](https://github.com/slopus/happy-agent/blob/658c3365fb7de5cf53d32bc62da5e0a8f0f5b46b/packages/happy-agent/API.md#projects-and-workspaces)).
  - A project records its `compute`: a host folder, a runner folder or a container.
  - It also records Git state, `workspaceSetupCommands`, settings (a default workspace compute and an initial prompt) and its root agents.
  - A built-in home project stands for the machine outside any repository.
- **Workspaces** are Git worktrees under `~/Happy/Workspaces`, on branch `worktree/<name>`, cut from the remote trunk. `workspace.sync` copies files such as `.env` one way. Workspaces exist only for work that could collide. Only the session that created a workspace may archive it.
- **Instructions.** Every agent reads `AGENTS.md` files anywhere in the tree, plus a global `AGENTS.md` ([Projects & Workspaces](https://happy.engineering/workspaces/)).
- **Multiple repositories.** A task opens subtasks, each in its own copy of a repository on its own branch ([Tasks](https://happy.engineering/tasks/)).
- **Happy Cloud repositories** ([Git Repositories](https://happy.engineering/cloud/repositories/)):
  - The team keeps a list of repositories. A subtask can check out up to 8 at once into `/workspace/<name>`, on branch `happy/<agent id prefix>`.
  - All fetches and pushes go through Happy Cloud's git relay, which adds the credential, so no computer holds a git credential.
  - The repository's root `AGENTS.md` (up to 32 KiB) and `AGENTS_SECURITY.md` (up to 16 KiB) go into the agent's instructions.
- **Knowledge and memory.** On Cloud, vaults are shared folders of files that agents mount. Memory is an experimental team graph ([Happy Cloud](https://happy.engineering/cloud/)).
- **Planned: folders.** A tree of folders holding ordered items (a workspace, a project or a document), each folder with a main chat. Projects and workspaces link into folders without becoming folders, and unsorted chats sort themselves or are archived within 24 hours ([master plan 18](https://github.com/slopus/happy-agent/blob/658c3365fb7de5cf53d32bc62da5e0a8f0f5b46b/master-plans/18-folders-and-documents.md)).
- Project home or overview screen: not documented. The desktop sidebar shows tasks, bots and Surfaces ([Multiplayer](https://happy.engineering/multiplayer/)).

## Artifacts

The artifact model is in [API.md, Artifacts](https://github.com/slopus/happy-agent/blob/658c3365fb7de5cf53d32bc62da5e0a8f0f5b46b/packages/happy-agent/API.md#artifacts). The file has 17,982 lines, so it is summarized here and not copied. Live shared HTML apps: [upstream/happy/artifact-apps.md](../upstream/happy/artifact-apps.md).

- **Types.**
  - Markdown or HTML bundles with their files, live-URL pages, images, image series, video, documents such as PDF, and Gen UI documents.
  - Collaborative types: `todo`, `rich_document` and `calendar`.
- **Catalog.** Artifacts are global. One catalog holds every artifact on the installation, and in team mode every member sees all of it. Each artifact records its `source`, creator and last editor.
- **Versioning.**
  - Creating an artifact and every later update make a new immutable version, minor unless `major` is set. Deleting leaves a tombstone.
  - An agent can make at most 100 versions of one artifact per hour.
  - Content is stored once per distinct file, in the daemon's private data directory.
- **Agent tools and review.**
  - The tools are `create_artifact`, `write_artifact_file`, `edit_artifact_file`, `update_artifact` and others.
  - An agent writes its own artifacts without review. In Auto, writing someone else's artifact is reviewed. Live-URL artifacts are always reviewed and are opened through a daemon proxy.
- **Collaborative artifacts.** Content lives beside the catalog with permanent per-item history (todo revisions, a document change log), and edits make no version. An admin can mark a `rich_document` as an "important document" that goes into agents' instructions.
- **Publishing.** Artifacts land in the Feed (the Activity tab) with a cover image and a two-line summary. "A new version folds into the same card" ([Feed](https://happy.engineering/feed/)).
- **Shared HTML apps.** Each HTML artifact gets one key-value store shared by every version and every team member. The store gives viewer identity, authorship on every write, UUIDv7 versions, offline-queued idempotent writes and realtime push ([artifact-apps.md](../upstream/happy/artifact-apps.md)).
- **Happy Cloud.** Every member reads artifacts and the feed. Writing needs `content.write`. An agent deletes another author's artifact only when a person asked in the same turn ([Cloud permissions](https://happy.engineering/cloud/permissions/)).
- **Relay.** The relay stores artifacts encrypted end to end, with versioned updates (`POST /v1/artifacts/:id`) ([api.md](https://github.com/slopus/happy/blob/cac1b1348841e526e04ee20333aecf6cee82f066/docs/api.md), [encryption.md](https://github.com/slopus/happy/blob/cac1b1348841e526e04ee20333aecf6cee82f066/docs/encryption.md)).
- Draft-then-publish flow, approval or comments on artifacts: not documented.

## Remote workers and shared cloud

See [upstream/happy/happy.md](../upstream/happy/happy.md), [upstream/happy/add-runner.md](../upstream/happy/add-runner.md) and [upstream/happy/team-mode.md](../upstream/happy/team-mode.md).

- **Own machine with a phone remote.** The original CLI or the daemon registers the machine with the relay, which stores only ciphertext. Clients use user-scoped sockets, daemons machine-scoped ones, and RPC is routed through `rpc:<userId>:<method>` rooms ([realtime-sync-and-rpc.md](https://github.com/slopus/happy/blob/cac1b1348841e526e04ee20333aecf6cee82f066/docs/realtime-sync-and-rpc.md)).
  - A message from the phone enters the same session and queue as one from the terminal. "There is no separate remote mode" ([happy.md](../upstream/happy/happy.md)).
  - A machine silent for 10 minutes is marked inactive ([backend-architecture.md](https://github.com/slopus/happy/blob/cac1b1348841e526e04ee20333aecf6cee82f066/docs/backend-architecture.md)).
- **Standalone remote (one person).** A personal Happy Agent on a VPS or Mac mini. The Chief of Staff installs it over SSH from a public recipe ([deploy-standalone-remote.md](https://github.com/slopus/happy-agent/blob/658c3365fb7de5cf53d32bc62da5e0a8f0f5b46b/docs/recipe/deploy-standalone-remote.md), [Remote server](https://happy.engineering/guides/remote-server/)).
  - The remote has its own projects, agents, profile and provider credentials. The recipe prefers a fresh provider sign-in on the server to copying credentials.
  - Desktop keeps a roster of remotes in `[connections.<id>]` (at most 100), each authenticated by a token (standalone) or a WorkOS organization (team) ([API.md, Remote connections](https://github.com/slopus/happy-agent/blob/658c3365fb7de5cf53d32bc62da5e0a8f0f5b46b/packages/happy-agent/API.md#remote-connections)). There is no "add remote" button yet.
- **Transport.** Desktop reaches a remote over Tailcat, a WireGuard tunnel with no account, open port or public IP; SSH is used only to install ([tailcat.md](https://github.com/slopus/happy-agent/blob/658c3365fb7de5cf53d32bc62da5e0a8f0f5b46b/docs/tailcat.md), [Remote server](https://happy.engineering/guides/remote-server/)).
  - The `tc…` address carries the pre-shared key. It is a secret, but every request still needs the API token or a team sign-in.
  - Phones use Happy's relay instead. The server publishes sessions end to end encrypted, at most the latest 50 messages, without tool output. A "Direct" pairing option skips the relay.
  - A team server can instead sit behind an HTTPS SSO load balancer ([Team Server](https://happy.engineering/guides/team-server/)).
- **Runners.** A runner separates compute from data ([add-runner.md](../upstream/happy/add-runner.md), [API.md, Runners](https://github.com/slopus/happy-agent/blob/658c3365fb7de5cf53d32bc62da5e0a8f0f5b46b/packages/happy-agent/API.md#runners)).
  - The node keeps the database, provider credentials and inference. The runner holds project folders and runs commands, Git, checkouts, terminals, previews and MCP stdio servers.
  - Runners are registered in `[runners.<id>]` (at most 32) with a pre-shared token written on both machines. There is no join step.
  - Once any runner exists, the node runs nothing locally unless `default = "local"`. The docs recommend a runner for every remote node.
- **Team server sharing.** One server serves the whole team, and all work spends the server's provider accounts. Any member can switch a session to Full access, so it is "for people who trust each other" ([Team Server](https://happy.engineering/guides/team-server/)).
- **Happy Cloud computers** ([Computers & the Supervisor](https://happy.engineering/cloud/computers/), [Networking](https://happy.engineering/cloud/networking/)):
  - Happy hosts the conversations, `python`, vaults, plugins, secrets and the git relay. Commands run on computers the team connects. Each computer runs `happy-supervisor`, which dials out over one WebSocket and opens no port.
  - Joining uses a single-use token that expires within the hour and installs the supervisor as a service. The computer's credential lasts 90 days and renews over the link.
  - **Shared** computers are installed with `sudo`, added by `pools.manage` holders and run every member's agents as `happy-workload`. **Private** computers run only their owner's agents, each after the owner approves it. The access type is fixed at install. A team has at most 64 computers.
  - Every agent gets its own folder and joins one computer at a time. It is detached after an idle limit, a day by default.
  - Auto commands have no network except git through the relay. Endpoint secrets are injected by the supervisor's proxy, so they never sit on the computer.
  - Members-only preview links open a dev server through a short-lived launch link. The app can also open tunnels to a computer's loopback.
  - Offline: a computer is offline after 60 s without an answer. Both sides queue messages, so a reconnect within 5 minutes loses and repeats nothing. A computer restart kills its running commands but keeps their files.
- **Billing.**
  - Happy Cloud offers no model. Turns run on team connections (`providers.manage`) or a member's own (`providers.own`, used only for their runs). Usage is recorded per agent, provider and model, never estimated ([Happy Cloud](https://happy.engineering/cloud/)).
  - Prices: not documented.
- **Session hand-off between devices.** Desktop and phone attach to one durable session. Moving a session between daemons: not documented.
- **Self-hosting.**
  - A team server is self-hosted by design.
  - `happy server` runs the relay locally with embedded PGlite and filesystem uploads ([happy-server-self-host README](https://github.com/slopus/happy/blob/cac1b1348841e526e04ee20333aecf6cee82f066/packages/happy-server-self-host/README.md)).
- **Planned: P2P between installations.** Joining one installation to another with an invitation and an emoji check. The inviter becomes the single configuration master, peers are isolated by default and capabilities are explicit. Work belongs to the installation running it and continues through a network partition ([master plan 15](https://github.com/slopus/happy-agent/blob/658c3365fb7de5cf53d32bc62da5e0a8f0f5b46b/master-plans/15-p2p-networking.md)).

## Upstream docs copied

All from `slopus/happy-agent` at `658c336` (MIT). `slopus/happy` itself has no doc on these topics that the happy-agent docs don't cover better. The happy.engineering site source has no licence, so it was linked, not copied.

- `upstream/happy/happy-teams.md`: `docs/happy-teams.md`, 84 lines. Teams: WorkOS organization, setup order, email invitations.
- `upstream/happy/team-mode.md`: `docs/team-mode.md`, 431 lines. Teams and remote workers: team-mode deployment, WorkOS auth, members, roles and follows, looping in.
- `upstream/happy/workspaces.md`: `docs/workspaces.md`, 312 lines. Projects: workspaces, worktrees, sync, delegation into workspaces.
- `upstream/happy/happy.md`: `docs/happy.md`, 392 lines. Collaboration, remote workers and artifacts: the relay, Happy 2, files and documents.
- `upstream/happy/add-runner.md`: `docs/recipe/add-runner.md`, 195 lines. Remote workers: runners that separate compute from data.
- `upstream/happy/artifact-apps.md`: `docs/recipe/artifact-apps.md`, 649 lines. Artifacts: live shared HTML artifacts and their per-artifact store.
- `upstream/happy/agents-and-collaboration.md`: `docs/agents-and-collaboration.md`, 421 lines. Agent teams (summarized in round 1), presence, Inbox.
- `upstream/happy/bot-settings.md`: `docs/recipe/bot-settings.md`, 99 lines. Bots (summarized in round 1).
- `upstream/happy/bots-README.md`: `packages/happy-agent-modules/sources/bots/README.md`, 115 lines. Bots (summarized in round 1).
