# MonoCode: teams, collaboration, projects, artifacts and remote workers

MonoCode is a single-user desktop GUI (React/Tauri, plus an experimental Rust + GPUI preview) that runs the user's own
logged-in coding CLIs, with an Expo phone companion. It is MIT-licensed, has no account or hosted service, and can run
sessions on another machine over SSH. Repo pinned at `09d0443`. Bot content (Monos, `/operator`) is in round 1:
[../monocode.md](../monocode.md).

## Teams, spaces and workspaces

- No team, workspace, membership, role or invitation concept is documented. The product sign-in is the provider CLIs'
  own: "If they're installed and logged in, MonoCode can run them" ([README](https://github.com/hardbeat920/monocode/blob/09d04436babb39ad72198cdf22f735067027fc04/README.md)).
  The website lists downloads and providers only, with no account, cloud or pricing content ([usemono.dev](https://usemono.dev/)).
- Several Claude Code or Codex accounts can be saved as named profiles in desktop **Settings → Accounts**; choosing
  another account from an existing chat opens a new conversation with the same model
  ([mobile/README.md](https://github.com/hardbeat920/monocode/blob/09d04436babb39ad72198cdf22f735067027fc04/mobile/README.md)).
- Multi-device, not multi-user: a remote host accepts one device credential per desktop, and a phone pairs with one
  desktop. "Tokens grant control of the host as its OS user"
  ([remote-access.md](https://github.com/hardbeat920/monocode/blob/09d04436babb39ad72198cdf22f735067027fc04/docs/remote-access.md)).
- Hosting: local desktop app; optional self-installed host on the user's own machine. No cloud service.

## Collaborative work

- Sharing a session or chat with another person, comments, assignment and presence: Not documented.
- Several clients can follow one host session. Host tests cover "cross-client reattachment, duplicate sends, approval
  races", and closing the desktop or losing the tunnel "does not stop a host session"
  ([remote-access.md](https://github.com/hardbeat920/monocode/blob/09d04436babb39ad72198cdf22f735067027fc04/docs/remote-access.md)).
- Lost responses: "An uncertain request retains its original command ID, including creation of a new session and its
  first message. **Retry** asks the host for that same command's receipt", so a retry does not create a second
  conversation or resend the prompt. Pending requests survive a desktop restart (same source).
- Phone: lists projects and sessions, reads the latest 200 blocks of a conversation, sends text, starts sessions and
  stops turns. "Agent approvals and questions still need attention on the desktop." Offline, it keeps the workspace
  list and failed-send drafts but "does not queue commands offline"
  ([mobile/README.md](https://github.com/hardbeat920/monocode/blob/09d04436babb39ad72198cdf22f735067027fc04/mobile/README.md)).
  A later changelog entry adds iPhone pairing from **Settings → Connections → Your phones**, invite-only TestFlight
  ([CHANGELOG](https://github.com/hardbeat920/monocode/blob/09d04436babb39ad72198cdf22f735067027fc04/CHANGELOG.md)).
- Conflict handling is per object, not collaborative: Mono soul writes are hash-checked and fail with `conflict`
  (round 1); a late save from another window cannot bring a deleted artifact's cards back
  ([artifacts.rs](https://github.com/hardbeat920/monocode/blob/09d04436babb39ad72198cdf22f735067027fc04/src-tauri/src/artifacts.rs)).
  The Native preview shares the same database, so users should "avoid editing the same conversations in both apps at
  once" ([README](https://github.com/hardbeat920/monocode/blob/09d04436babb39ad72198cdf22f735067027fc04/README.md)).
- Inbox: GitHub, GitLab, Linear, Azure DevOps and Jira items, with **Ask** and **Start work** in a local project; Jira
  comments can be posted from the app ([jira.md](https://github.com/hardbeat920/monocode/blob/09d04436babb39ad72198cdf22f735067027fc04/docs/jira.md),
  [inbox.rs](https://github.com/hardbeat920/monocode/blob/09d04436babb39ad72198cdf22f735067027fc04/crates/monocode-core/src/inbox.rs)).
  An Inbox discussion is a read-only review session: it must not clone, check out or post, and "work requiring changes
  belongs in a separate project session" ([inbox.md](https://github.com/hardbeat920/monocode/blob/09d04436babb39ad72198cdf22f735067027fc04/src/instructions/inbox.md)).
- Notifications can be muted per project for 1, 4 or 8 hours, until resumed, or a custom time
  ([project_settings.rs](https://github.com/hardbeat920/monocode/blob/09d04436babb39ad72198cdf22f735067027fc04/crates/monocode-gpui/src/shell/project_settings.rs)).

## Projects

- A project is a folder in the project rail, local or "a folder on a connected machine", marked with a globe; every
  session in a remote project runs on that machine
  ([remote-access.md](https://github.com/hardbeat920/monocode/blob/09d04436babb39ad72198cdf22f735067027fc04/docs/remote-access.md)).
- Each project keeps its own name, color, logo, mascot and background, even when two folders share a name
  ([CHANGELOG](https://github.com/hardbeat920/monocode/blob/09d04436babb39ad72198cdf22f735067027fc04/CHANGELOG.md),
  [project_appearance.rs](https://github.com/hardbeat920/monocode/blob/09d04436babb39ad72198cdf22f735067027fc04/crates/monocode-core/src/project_appearance.rs)).
- Sessions are tabs, can be split side by side and organized in sidebar folders; agents can move them with
  `folders.move` ([agent-access.md](https://github.com/hardbeat920/monocode/blob/09d04436babb39ad72198cdf22f735067027fc04/docs/agent-access.md)).
  Inbox, Notes and Automations show the active project's items ([CHANGELOG](https://github.com/hardbeat920/monocode/blob/09d04436babb39ad72198cdf22f735067027fc04/CHANGELOG.md)).
- Worktrees: a session can create or pick a worktree before its first message, then it is fixed. "Sessions can share a
  worktree"; deleting one keeps its sessions and branch
  ([worktrees.rs](https://github.com/hardbeat920/monocode/blob/09d04436babb39ad72198cdf22f735067027fc04/crates/monocode-gpui/src/settings/pages/worktrees.rs),
  [remote-access.md](https://github.com/hardbeat920/monocode/blob/09d04436babb39ad72198cdf22f735067027fc04/docs/remote-access.md)).
- Multiple repositories: a Mono is assigned several projects, and its overview's Changes tab groups changes by
  repository or worktree with a separate commit draft each ([CHANGELOG](https://github.com/hardbeat920/monocode/blob/09d04436babb39ad72198cdf22f735067027fc04/CHANGELOG.md)).
- Automations run on schedules or Inbox events in a selected local project, with "reusable or isolated workspaces"
  (same source).
- Project-level instructions, knowledge or a project home screen: Not documented. The closest overview is the Mono
  overview (Sessions, Documents, Habits, Changes), which belongs to a Mono, not a project (round 1).

## Artifacts

- **Notes**: user notes with title, Markdown body (up to 1,000,000 characters), up to 20 tags, and the source session
  and project folder they came from ([notes.rs](https://github.com/hardbeat920/monocode/blob/09d04436babb39ad72198cdf22f735067027fc04/crates/monocode-core/src/notes.rs)).
  Agents with `/operator` can list, read and write them; a selected reply paragraph can be added to notes
  ([agent-access.md](https://github.com/hardbeat920/monocode/blob/09d04436babb39ad72198cdf22f735067027fc04/docs/agent-access.md),
  [CHANGELOG](https://github.com/hardbeat920/monocode/blob/09d04436babb39ad72198cdf22f735067027fc04/CHANGELOG.md)).
- **Mono artifacts**: kind `document` (Markdown) or `html`, stored in the same content store as notes, with source
  session, source folder and timestamps ([artifacts.rs](https://github.com/hardbeat920/monocode/blob/09d04436babb39ad72198cdf22f735067027fc04/src-tauri/src/artifacts.rs)).
  Monos and habit runs create or revise them with `app artifacts.write`; a card appears under the reply and opens a
  reader that refreshes on revision. Retrying a create reuses the saved document; deleting removes its cards from saved
  conversations ([CHANGELOG](https://github.com/hardbeat920/monocode/blob/09d04436babb39ad72198cdf22f735067027fc04/CHANGELOG.md)).
- HTML artifacts render in a sandboxed frame from a custom scheme. They follow the app theme and may run inline scripts
  and load public assets, but "cannot fetch, frame, submit forms or leave its sandbox"
  ([artifacts.rs](https://github.com/hardbeat920/monocode/blob/09d04436babb39ad72198cdf22f735067027fc04/src-tauri/src/artifacts.rs)).
- Plans are editable Markdown Plan cards approved with **Build**; generated images persist in transcripts
  ([CHANGELOG](https://github.com/hardbeat920/monocode/blob/09d04436babb39ad72198cdf22f735067027fc04/CHANGELOG.md)).
- The phone can view a Mono's documents ([mobile/src/app](https://github.com/hardbeat920/monocode/tree/09d04436babb39ad72198cdf22f735067027fc04/mobile/src/app)).
- Version history, publishing and sharing with other people: Not documented. Revisions overwrite the stored body.

## Remote workers and shared cloud

See [upstream/monocode/remote-access.md](../upstream/monocode/remote-access.md). Key facts:

- **Where agents run**: on the desktop, or on a Windows, Linux or macOS host reached over SSH. "The host owns the
  provider processes and session database." No cloud sandbox or hosted runner.
- **Registration and auth**: **Settings → Connections → Add machine** takes an SSH address. MonoCode downloads the host
  package for that release, verifies its checksum, installs a user service (systemd with linger, a LaunchAgent, or a
  per-user Task Scheduler task), pairs the desktop with a device credential and opens an SSH forward to the host's
  loopback port. Providers must be installed and signed in on the host under the same OS account.
- **Who can use it**: whoever holds a device credential, with the host OS user's full rights. Each desktop gets its own
  credential; **Revoke access and remove** revokes it on the host, **Remove from this desktop only** keeps it valid.
  No team or org sharing.
- **How the UI reaches it**: a private SSH tunnel, or an HTTPS reverse proxy the user runs. No relay, LAN discovery or
  "account-based tunnels" yet. The phone connects directly to the desktop over QUIC with mutual TLS, using
  NAT-PMP/UPnP or a VPN; the desktop must stay awake ([mobile/README.md](https://github.com/hardbeat920/monocode/blob/09d04436babb39ad72198cdf22f735067027fc04/mobile/README.md)).
- **What syncs**: transcripts, by polling deltas (0.75 s while running, 3 s idle). Host snapshots are not written to
  the local store. "Source files stay on the host; this feature shares host-owned sessions, not working-directory
  synchronization." Secrets are not synced.
- **Offline**: host sessions keep running when the desktop closes; the remote view reloads the host's latest snapshot on
  reconnect. A host restart marks running turns interrupted and never replays uncertain provider operations.
- **Not available remotely**: terminals, `@` mentions, most skills and slash commands, `/operator`, automations and
  orchestration.
- **Billing**: none; "MonoCode does not sell tokens" ([README](https://github.com/hardbeat920/monocode/blob/09d04436babb39ad72198cdf22f735067027fc04/README.md)).

## Upstream docs copied

- `upstream/monocode/remote-access.md` — `docs/remote-access.md`, 123 lines. Remote workers (SSH host install,
  pairing, revocation, sync, offline, scope); touches projects (remote folders) and collaboration (retry receipts).
- `upstream/monocode/agent-access.md` — `docs/agent-access.md`, 33 lines. The `/operator` and Mono app CLI summarized
  in round 1; touches projects (sessions, folders, worktrees) and artifacts (notes).

Not copied: `mobile/README.md` is mainly a build guide (its pairing section is summarized above); `docs/jira.md` is an
integration setup guide.
