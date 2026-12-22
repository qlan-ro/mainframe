# bb: teams, collaboration, projects, artifacts and remote workers

bb is an open-source agent IDE (MIT) where one bb server stores every thread and dispatches work to the server's own
computer, other enrolled machines or Modal sandboxes. Browsers, the desktop app and phones are control surfaces. The
optional getbb.app account adds a relay tunnel. A separate experimental package, bb box, is a self-hosted multi-member
workspace. Repo pinned at `feac1ee`. Round 1 (bots): [../bb.md](../bb.md).

## Teams, spaces and workspaces

Main bb is single-owner. bb box is the team product, and it is still experimental.

- Main bb: "one computer runs the bb server. It stores your threads, the database, and settings, and every browser and
  execution machine connects to it" ([multiple-devices.md](../upstream/bb/multiple-devices.md)).
- Main bb has no members or roles. bb connect URLs "require the paired account owner's session". Only an "owner
  session" can set a machine's permission ceiling
  ([multiple-devices.md](../upstream/bb/multiple-devices.md),
  [configuration.md](https://github.com/get-bb/bb/blob/feac1ee3f2bd688486932c96b30e91faefe5bd5f/docs/configuration.md#multi-machine)).
- Device sign-in (experiment `serverRoutes`): **Require sign-in** makes every device pair with a one-time code that
  lasts 10 minutes. Devices are listed and revocable in Settings → Devices. These are devices of one person, not accounts
  ([multiple-devices.md](../upstream/bb/multiple-devices.md#sign-in)).
- bb box: "A workspace for a team, run by one command on your own computer." A setup link creates the owner's account.
  Others join through an invitation link from Settings → Members. The owner can remove a member, "which ends everything
  they have open at once" ([bb-box-README.md](../upstream/bb/bb-box-README.md)).
- bb box sign-in is email and password, or GitHub OAuth when configured. "Organisations and teams on GitHub decide
  nothing: an account still needs the setup link or an invitation"
  ([what-is-left.md](https://github.com/get-bb/bb/blob/feac1ee3f2bd688486932c96b30e91faefe5bd5f/bb-box/docs/what-is-left.md)).
- bb box roles: "Roles are owner and member. No admins, no grants per app, no groups"
  ([what-is-left.md](https://github.com/get-bb/bb/blob/feac1ee3f2bd688486932c96b30e91faefe5bd5f/bb-box/docs/what-is-left.md)).
- bb box hosting: one server is one workspace. It listens on loopback and is exposed through a proxy such as
  `tailscale serve`. A gateway across servers, identity across workspaces and a relay are not built
  ([bb-box-README.md](../upstream/bb/bb-box-README.md), [layers.md](../upstream/bb/layers.md),
  [what-is-left.md](https://github.com/get-bb/bb/blob/feac1ee3f2bd688486932c96b30e91faefe5bd5f/bb-box/docs/what-is-left.md)).
- bb box splits the platform, which owns members, sign-in, roles and grants, from apps such as Machines, Docs and a
  possible Coding app, which own the product data. "bb box ships Machines, not a coding app"
  ([platform-vs-apps.md](https://github.com/get-bb/bb/blob/feac1ee3f2bd688486932c96b30e91faefe5bd5f/bb-box/docs/platform-vs-apps.md)).

## Collaborative work

There is no multi-person session sharing. The closest features serve one person on many devices, plus agent hand-off.

- Every browser, desktop app and phone sees the same server's threads live
  ([multiple-devices.md](../upstream/bb/multiple-devices.md)).
- Push notifications: `activeDeviceFirst` notifies the device used in the last two minutes first, and reading on one
  device clears the notification on all of them
  ([configuration.md](https://github.com/get-bb/bb/blob/feac1ee3f2bd688486932c96b30e91faefe5bd5f/docs/configuration.md#push-notifications)).
- Hand-off happens between agents (parent and child threads, covered in round 1), not between people.
- Forks: the side-chat plugin forks a thread up to a message into a panel and can "Send to main thread"
  ([side-chat](https://github.com/get-bb/bb/blob/feac1ee3f2bd688486932c96b30e91faefe5bd5f/plugins/side-chat/PLUGIN_OVERVIEW.md)).
  The SDK has `threads.fork`
  ([threads.fork](https://github.com/get-bb/bb/blob/feac1ee3f2bd688486932c96b30e91faefe5bd5f/plugins/bb-harness/skills/bb-sdk/references/full/threads.fork.md)).
- Comments and assignment: the Tasks plugin is "a Linear-style tracker inside bb" with Markdown comments, statuses,
  priorities and delegation to agent threads through presets. **Notify last responding agent** sends a new comment to
  the thread that last replied
  ([tasks README](https://github.com/get-bb/bb/blob/feac1ee3f2bd688486932c96b30e91faefe5bd5f/plugins/tasks/README.md)).
  Human assignees and multi-user comments: not documented.
- Sharing previews: `bb connect expose <port>` gives an `https://<machine>--<port>.<domain>` URL. "It works for viewers
  who have the owner's getbb.app session; it is not a public internet link"
  ([share-server-links skill](https://github.com/get-bb/bb/blob/feac1ee3f2bd688486932c96b30e91faefe5bd5f/plugins/connect/skills/share-server-links/SKILL.md)).
- Conflicts: Docs saves use SHA-256 compare-and-swap. A change that arrives during unsaved typing offers "Keep mine or
  Use theirs" ([docs-README.md](../upstream/bb/docs-README.md)).
- Offline: "while the server machine is asleep or off, nothing can reach bb and running threads may stop"
  ([multiple-devices.md](../upstream/bb/multiple-devices.md)).
- In bb box, members share computers with each other (see Remote workers). Threads, an inbox and presence belong to a
  coding app that is not built
  ([platform-vs-apps.md](https://github.com/get-bb/bb/blob/feac1ee3f2bd688486932c96b30e91faefe5bd5f/bb-box/docs/platform-vs-apps.md)).

## Projects

See [bb-guide-projects.md](../upstream/bb/bb-guide-projects.md) and [worktrees.md](../upstream/bb/worktrees.md).

- "A project maps to a code repository. All threads belong to a project." A built-in **Personal** project
  (`proj_personal`) holds projectless work ([bb-guide-projects.md](../upstream/bb/bb-guide-projects.md)).
- A project has one or more machine-local **sources**: a path, or a clone of the project's remote on a given machine,
  with one default. Extra **folders** (sibling repos, shared data, docs) are readable and writable by every thread of
  the project on that machine ([bb-guide-projects.md](../upstream/bb/bb-guide-projects.md)).
- **Environments** decide where a thread runs: Project checkout, Worktree or Personal folder. Several threads can share
  one environment, for example a builder and a reviewer
  ([bb-guide-environments](https://github.com/get-bb/bb/blob/feac1ee3f2bd688486932c96b30e91faefe5bd5f/packages/templates/src/templates/bb-guide-environments.md)).
- Worktrees: `.worktreeinclude`, `.bb-env-setup.sh` and `.bb-env-teardown.sh`, with a 15-minute timeout, run only in
  paths bb owns. A worktree environment can also create worktrees of the project's other repos on the same branch
  ([worktrees.md](../upstream/bb/worktrees.md), [bb-guide-projects.md](../upstream/bb/bb-guide-projects.md)).
- Instructions and knowledge: `<folder>/.bb/AGENTS.md` and `.bb/skills/` per project, with user-level versions too
  (round 1). Encrypted per-project environment variables "follow the project across machines and worktrees"
  ([configuration.md](https://github.com/get-bb/bb/blob/feac1ee3f2bd688486932c96b30e91faefe5bd5f/docs/configuration.md#machine-environment)).
- Project attachments: uploads of up to 35 MB per file, with no list or remove command
  ([bb-guide-projects.md](../upstream/bb/bb-guide-projects.md)).
- Nesting: project nesting is not documented. The optional Conductor layout groups threads by shared environment into
  "workspaces" under each project
  ([conductor README](https://github.com/get-bb/bb/blob/feac1ee3f2bd688486932c96b30e91faefe5bd5f/plugins/conductor/README.md)).
  A project home or overview screen: not documented.

## Artifacts

See [docs-README.md](../upstream/bb/docs-README.md).

- Docs plugin: "a filesystem-first document library". Documents stay ordinary Markdown, HTML and asset files in
  **vaults**, each a `{hostId, rootPath}` pair, so a vault can live on a remote machine. The default vault is `~/Notes`
  on the server machine ([docs-README.md](../upstream/bb/docs-README.md)).
- Agents store plans and HTML artifacts in a vault when asked and return `::docs{vault path}` links. These open as
  editable cards in the thread timeline, where agent proposals show inline diffs with Accept and Reject
  ([docs-README.md](../upstream/bb/docs-README.md)).
- HTML runs in sandboxed iframes (`allow-scripts`, never `allow-same-origin`). `bb docs pull` and `bb docs push` sync a
  vault to a local folder through a three-way manifest ([docs-README.md](../upstream/bb/docs-README.md)).
- The inline-vis plugin renders HTML pages and Markdown inside assistant messages from an `inline-vis` fence
  ([inline-vis README](https://github.com/get-bb/bb/blob/feac1ee3f2bd688486932c96b30e91faefe5bd5f/plugins/inline-vis/README.md)).
- Versioning: none beyond files and git. Publishing: none. Sharing: only by making the server or a port reachable.
  Not documented otherwise.
- Retention: the Storage & retention plugin (off by default) archives, moves to cold storage as an exported file, or
  deletes threads by policy
  ([storage-retention README](https://github.com/get-bb/bb/blob/feac1ee3f2bd688486932c96b30e91faefe5bd5f/plugins/storage-retention/README.md)).

## Remote workers and shared cloud

See [multiple-devices.md](../upstream/bb/multiple-devices.md),
[environment-modal-sandbox-README.md](../upstream/bb/environment-modal-sandbox-README.md) and, for bb box,
[machines-README.md](../upstream/bb/machines-README.md).

- Where agents run: the server's own host daemon, other **execution machines** (macOS, Linux, WSL2, native Windows in
  alpha) or **Modal sandboxes**. "Browser access and execution remain independent"
  ([multiple-devices.md](../upstream/bb/multiple-devices.md),
  [platform-support.md](https://github.com/get-bb/bb/blob/feac1ee3f2bd688486932c96b30e91faefe5bd5f/docs/platform-support.md)).
- Registration: Settings → Machines → Add a machine generates a one-line installer. It installs a host-only `bb-app`
  served by that server, enrolls the daemon and adds a launchd or systemd service with `--auto-update`. Each joined
  server gets its own daemon instance and data directory, so one machine can serve several bb servers
  ([multiple-devices.md](../upstream/bb/multiple-devices.md#add-an-execution-machine)).
- Routes: bb connect, a relay tunnel at `https://<handle>.getbb.app` gated by the account; Tailscale Serve; a trusted
  local network over plain HTTP that needs Require sign-in; or a manual URL. Machines try every route and keep the first
  that answers, in a configured order ([multiple-devices.md](../upstream/bb/multiple-devices.md)).
- Who can use them: the server owner. A per-machine `maxPermissionMode` ceiling is settable only from an owner session.
  The server's `gh` login is forwarded to other machines as `GH_TOKEN`
  ([configuration.md](https://github.com/get-bb/bb/blob/feac1ee3f2bd688486932c96b30e91faefe5bd5f/docs/configuration.md#multi-machine)).
- What syncs: the project source is cloned or mapped per machine, and global and project environment variables sync
  encrypted to every daemon. Threads and the database stay on the server
  ([configuration.md](https://github.com/get-bb/bb/blob/feac1ee3f2bd688486932c96b30e91faefe5bd5f/docs/configuration.md#machine-environment)).
- Modal sandboxes: a "New sandbox" machine is built from a saved Dockerfile, then core clones the project and runs
  `.bb-env-setup.sh`. Machines pause after 15 idle minutes with a filesystem snapshot and resume with the same host
  identity. Compute has a 24-hour maximum lifetime, and the user pays Modal
  ([environment-modal-sandbox-README.md](../upstream/bb/environment-modal-sandbox-README.md)).
- Quota: every paired phone or connect device "takes one of the account's machine slots". Pricing: not documented
  ([multiple-devices.md](../upstream/bb/multiple-devices.md#use-the-bb-mobile-app)).
- bb box Machines app: members pair their own computers with a code confirmed by the member's own press on a page.
  They then share a computer "with everyone or with them by name", or make it read-only. "Sharing a computer lets whoever
  it is shared with run commands there … as the user its daemon runs as." Unsharing, removal or a member's removal stops
  that member's runs, jobs and terminals there ([machines-README.md](../upstream/bb/machines-README.md)).
- bb box layers: Shell, Frontends, Platform, App backends, Runners. Your agent UI could show one thread list across your
  personal workspace and a team's, and ask "which workspace it lives in and then which runner"
  ([layers.md](../upstream/bb/layers.md)).
- Self-hosting: everything is self-hosted. getbb.app only provides accounts, the relay and the device list.

## Upstream docs copied

- `upstream/bb/multiple-devices.md`: `docs/multiple-devices.md`, 341 lines. Remote workers, device sign-in, relay and
  tunnel routes, mobile.
- `upstream/bb/worktrees.md`: `docs/worktrees.md`, 266 lines. Projects (worktrees, setup and teardown, cleanup).
- `upstream/bb/bb-guide-projects.md`: `packages/templates/src/templates/bb-guide-projects.md`, 162 lines. Projects
  (sources, folders, attachments).
- `upstream/bb/bb-box-README.md`: `bb-box/README.md`, 109 lines. Teams (owner, invitations, members, hosting).
- `upstream/bb/layers.md`: `bb-box/docs/layers.md`, 105 lines. Teams and remote workers (workspace layers, personal and
  team workspaces).
- `upstream/bb/machines-README.md`: `bb-box/apps/machines/README.md`, 191 lines. Remote workers shared among members.
- `upstream/bb/environment-modal-sandbox-README.md`: `plugins/environment-modal-sandbox/README.md`, 175 lines. Remote
  workers (cloud sandboxes).
- `upstream/bb/docs-README.md`: `plugins/docs/README.md`, 263 lines. Artifacts (document vaults, sync, conflicts).

Not copied: `docs/configuration.md` (1,922 lines), a settings reference rather than a bot or topic doc, which is linked
by section instead. The round 1 guides (orchestrate, schedule) are on getbb.app, not in the repo.
