# Nimbalyst: teams, collaboration, projects, artifacts and remote workers

Nimbalyst is a local-first Electron workspace for running Claude Code, Codex and other agents, with built-in editors,
trackers, a wiki and iOS/Android companion apps. The desktop and mobile code is MIT ([LICENSE]); the sync server behind
`sync.nimbalyst.com` is "a separate project" that is not in the repository ([LICENSING.md]). Teams is a hosted beta
service. Repository pinned at `eef9c38`. Round 1 (bots): [../nimbalyst.md](../nimbalyst.md).

## Teams, spaces and workspaces

See [upstream/nimbalyst/IDENTITY_AUTH_AND_ROOMS.md](../upstream/nimbalyst/IDENTITY_AUTH_AND_ROOMS.md) for the server
model and the Collaboration section of [upstream/nimbalyst/FEATURE_INVENTORY.md](../upstream/nimbalyst/FEATURE_INVENTORY.md).

- **Unit: the organization.** It "holds the member roster, billing, messaging settings, and encryption"; the creator
  is its owner ([Set up Teams]). Every user also has a personal org; personal sync always uses the personal org id,
  team rooms use the team org from the JWT ([Collaboration design README]).
- **Team project = one git repository**, identified by its `origin` remote, so "clones of the same repo reach the same
  team project" ([Set up Teams]). Shared projects can also be opened into a chosen local folder, "including projects
  without a Git repository" ([FEATURE_INVENTORY.md]). An org holds several projects, each with its own trackers and
  documents, sharing the roster and encryption ([FEATURE_INVENTORY.md]).
- **Roles:** Owner, Admin, Member. Admins invite, revoke invites, remove members and change roles; members see
  settings read-only and no Billing or Danger zone ([Set up Teams]). Per-project **Manage access** controls who reaches
  a project's documents and trackers ([Set up Teams]); the server checks role and project grant on WebSocket connect
  and fails closed ([IDENTITY_AUTH_AND_ROOMS.md]).
- **Invitations:** by email with a role, extra projects and folders to share; acceptance opens the web console
  ([Set up Teams]). Admins can also create invite links with role, project access, expiry and an optional use limit,
  see who used them and revoke them ([FEATURE_INVENTORY.md]).
- **Sign-in:** Stytch B2B; the JWT `sub` is a member id that differs per org ([IDENTITY_AUTH_AND_ROOMS.md]). Phones
  sign in with Google or an email magic link ([Mobile app]). Several accounts and several orgs per user are supported
  ([Set up Teams]).
- **Org operations:** move a project to another org with its history and member access, merge two orgs ("higher role
  wins") ([FEATURE_INVENTORY.md]).
- **Hosting:** team data runs on Nimbalyst's Cloudflare service; Teams is "encrypted in transit and at rest" with
  server-managed keys and "is not zero-knowledge" ([Teams overview]). Personal device sync stays end-to-end encrypted
  ([Teams overview], [IDENTITY_AUTH_AND_ROOMS.md]). Self-hosting Teams: not documented; the KEK provider mentions a
  self-host mode, but the server code lives in a separate repository ([IDENTITY_AUTH_AND_ROOMS.md], [LICENSING.md]).
- **Pricing:** "Organizations are free during beta and will require a paid Nimbalyst Teams subscription after launch"
  ([Teams overview]).

## Collaborative work

- **What is shared:** Teams adds "a shared layer for files and Trackers without replacing anyone's local workspace,
  environment, or agents"; "Only explicitly shared content enters the team collaboration flow" ([Teams overview]).
- **Sessions are not shared with teammates.** The only way to show one is a read-only share link, encrypted with the
  key in the URL fragment and expiring after 1, 7 or 30 days
  ([session-share-cloudflare-hosting.md], [FEATURE_INVENTORY.md]). Tracker-item session links are personal and are
  cleared when an item is shared (round 1, [Sharing plans]).
- **Live co-editing:** shared documents use Yjs over Cloudflare Durable Objects; presence avatars, live cursors and
  selections; each teammate's local agents edit the same shared copy ([Team documents], [FEATURE_INVENTORY.md]).
  Agents can edit shared documents without an open tab ([FEATURE_INVENTORY.md]).
- **Comments:** on passages, with replies, resolve and reopen ([Team documents]). The feature list says mentions in
  shared-document comments reach the recipient's inbox ([FEATURE_INVENTORY.md]); the July 2026 identity doc lists
  comment-mention delivery as an open gap (G5) ([IDENTITY_AUTH_AND_ROOMS.md]).
- **Messaging and inbox:** organization inbox, rooms and direct messages with mentions, live document and tracker
  links, unread badges and desktop notifications; inbox entries for mentions, assigned work, replies and tracker
  comments ([FEATURE_INVENTORY.md]).
- **Feedback requests and decisions:** an agent drafts questions for chosen teammates; nothing is sent until a person
  presses Send; answers can stay private until each person answers, a person seals the outcome and the waiting agent
  resumes (round 1, [FEATURE_INVENTORY.md]).
- **Trackers:** personal or team per type; field-level last-writer-wins merge ([Collaboration design README]);
  unpublished team items stay private ([FEATURE_INVENTORY.md]). Radar gives a "since-you-left" digest and agents can
  call `work_radar` before starting on an item ([FEATURE_INVENTORY.md]).
- **Unread state:** dots on shared docs and tracker rows changed by someone else; agent edits count as unread
  ([FEATURE_INVENTORY.md]).
- **Reviews:** GitHub pull requests can be reviewed, commented on, approved and merged in the app ([PR reviews]). No
  review workflow for documents beyond history and restore.
- **Offline:** previously opened shared documents open from an encrypted local copy; a durable queue survives restarts
  and merges on reconnect ([Team documents]). The phone reads cached sessions and queues prompts offline ([Mobile app]).
- **Hand-off between people:** not documented beyond shared trackers (assignment) and share links.

## Projects

- **A project is a workspace folder.** A workspace can attach "up to eight attached folders in addition to the primary
  one", which inherit the project's agent trust level ([Multi-folder projects]).
- **Settings scopes:** Application, Account and Project. Project holds sharing and org membership, agent permissions,
  tracker configuration, provider overrides, MCP servers, GitHub integration and extension settings ([Settings scopes]).
- **Files in the project:** tracker types in `.nimbalyst/trackers/*.yaml` ([TRACKER_SCHEMA_SHARING.md]);
  `nimbalyst-local/` (normally gitignored) holds the local wiki, Actions (`nimbalyst-local/ai-actions.md`), automations
  and crew definitions ([AI actions], round 1).
- **Knowledge:** the wiki, local markdown or a Team section, with decisions and open questions marked on sentences and
  pages linked to code by `paths` globs (round 1).
- **Worktrees:** "One worktree can have multiple sessions, but one session can only belong to one worktree"; merge,
  rebase, squash, archive, pin ([WORKTREES.md], [FEATURE_INVENTORY.md]). A per-project default base branch applies to
  agent, mobile and loop worktrees ([FEATURE_INVENTORY.md]).
- **Sessions inside a project:** nested session trees, user-made workstream containers, a session kanban by phase
  ([SESSION_HIERARCHY.md], [FEATURE_INVENTORY.md]).
- **Overview screens:** Project Graph (Atlas, Pulse, Evidence Trails) (round 1); no separate project home documented.

## Artifacts

- **Files are the artifacts.** Built-in editors cover markdown, mockups, Excalidraw, Mermaid, data models, calc
  sheets, code, PDF and a `.canvas` board of live file cards stored as JSON Canvas ([FEATURE_INVENTORY.md], [Canvas]).
- **Promoting to the team:** right-click **Share to Team** copies a local file into the team space with a link back to
  the source; embedded files are listed and pre-checked; **Share Folder to Team** mirrors subfolders ([Team documents]).
  "Copy to Wiki..." copies a file as a wiki page ([FEATURE_INVENTORY.md]).
- **Versioning:** each shared document keeps history with authors; Cmd/Ctrl+S saves a revision; compare in red/green
  and restore ([Team documents], [FEATURE_INVENTORY.md]). A linked local file can pull the latest shared content
  ([FEATURE_INVENTORY.md]).
- **Publishing outside the team:** encrypted, expiring share links for markdown files and sessions
  ([FEATURE_INVENTORY.md]); an org admin can publish a project's knowledge graph at `/public/wiki/<slug>` after
  confirming what becomes visible ([FEATURE_INVENTORY.md]); `nim wiki export --static` writes a static site
  ([FEATURE_INVENTORY.md]).
- **Storage:** shared documents in per-document Durable Objects; share links in R2 with metadata in D1
  ([IDENTITY_AUTH_AND_ROOMS.md], [session-share-cloudflare-hosting.md]).
- **Feedback on artifacts:** feedback requests show artifact and mockup previews with side-by-side options and a
  publish destination ([FEATURE_INVENTORY.md]).

## Remote workers and shared cloud

See [upstream/nimbalyst/node-README.md](../upstream/nimbalyst/node-README.md),
[upstream/nimbalyst/cloudflare-sandbox-README.md](../upstream/nimbalyst/cloudflare-sandbox-README.md) and
[upstream/nimbalyst/SYNC_ARCHITECTURE.md](../upstream/nimbalyst/SYNC_ARCHITECTURE.md).

- **Default: agents run on the user's desktop.** A session started from the phone "runs on your desktop machine"; a
  sleeping desktop breaks the connection, and a keep-awake setting exists ([Mobile app]).
- **Personal sync is the relay.** Devices join a per-user index room on `sync.nimbalyst.com` and announce presence every
  30 s; phone prompts travel as queued prompts in session metadata ([SYNC_ARCHITECTURE.md]). Content is AES-256-GCM
  with a key from the QR pairing seed ([Mobile app]). Nothing uploads until a phone or another computer on the same
  account has been seen ([FEATURE_INVENTORY.md]).
- **Other computers:** a session machine picker lists paired computers; stale ones can be hidden or renamed
  ([CHANGELOG.md], [FEATURE_INVENTORY.md]). Phone-started sessions run on one desktop only ([CHANGELOG.md]).
- **Headless worker:** `nimbalyst-node serve` joins personal sync as a device of type `headless`, claims create-session
  requests addressed to its `deviceId`, checks out the mapped repo branch and runs Claude Code turns. A workspaces file
  maps the requester's local project path to `repoUrl`, `branch` and `checkoutDir` ([node-README.md]).
- **Pairing:** only the desktop runs the device-authorization handshake (`/auth/device/code`, `/approve`, `/token`); the
  node only refreshes the issued credential, whose refresh token rotates on every use ([node-README.md]).
- **Cloud sandbox:** Settings deploys a private Worker and container into the user's own Cloudflare account through
  their local Wrangler SSO profile; one sandbox per installation, at most one `standard-3` instance, idle sleep after
  five minutes, files and processes ephemeral, egress limited to an allowlist ([cloudflare-sandbox-README.md]).
- **Sandbox sessions in the UI** appear in the normal session list; follow-ups and stop go to the remote host; at most
  four remote transcripts are observed at once; interactive question and permission answers and remote worktrees are
  not supported ([cloudflare-sandbox-README.md], [FEATURE_INVENTORY.md]).
- **Credentials:** the container image bakes in none; the launcher clears inherited environment variables and keys are
  provisioned explicitly ([container README]).
- **Who can use a worker:** personal only. `serve` "speaks personal sync only" and holds no team JWT ([node-README.md]).
  Teammates each run their own agents ([Teams overview]); no shared team worker pool is documented.
- **Session hand-off:** the same session is visible and steerable from desktop, phone and other paired computers
  through personal sync ([SYNC_ARCHITECTURE.md]); a sandbox does not restore execution state after a restart
  ([cloudflare-sandbox-README.md]).
- **Billing and quotas:** sandbox compute runs on the user's Cloudflare account; Nimbalyst quotas are not documented.
- **Self-hosting:** the sync server URL is configurable (`sessionSync.serverUrl`) ([SYNC_ARCHITECTURE.md]), but the
  server source is not published ([LICENSING.md]).

## Upstream docs copied

All MIT ([LICENSE]); copied with attribution headers at `eef9c38`.

- `upstream/nimbalyst/IDENTITY_AUTH_AND_ROOMS.md`: `docs/IDENTITY_AUTH_AND_ROOMS.md`, 286 lines. Teams (orgs, JWT
  scopes, room taxonomy, key custody); collaboration (inbox, conversation rooms).
- `upstream/nimbalyst/FEATURE_INVENTORY.md`: `docs/FEATURE_INVENTORY.md`, 641 lines. All five topics; the most current
  list of collaboration, shared links, mobile and remote-execution features.
- `upstream/nimbalyst/node-README.md`: `packages/node/README.md`, 149 lines. Remote workers (headless runner, pairing,
  workspace mapping).
- `upstream/nimbalyst/cloudflare-sandbox-README.md`: `packages/cloudflare-sandbox/README.md`, 36 lines. Remote
  workers (cloud sandbox in the user's account).
- `upstream/nimbalyst/SYNC_ARCHITECTURE.md`: `design/MobileSync/SYNC_ARCHITECTURE.md`, 598 lines. Remote workers and
  multi-device (rooms, queued prompts, presence). Older: it still names the Capacitor mobile app.
- `upstream/nimbalyst/session-share-cloudflare-hosting.md`: `design/Collaboration/session-share-cloudflare-hosting.md`,
  440 lines. Collaboration and artifacts (public session links).
- `upstream/nimbalyst/WORKTREES.md`: `docs/WORKTREES.md`, 340 lines. Projects (worktrees).
- `upstream/nimbalyst/TEAMMATE_IMPLEMENTATION.md`: `docs/TEAMMATE_IMPLEMENTATION.md`, 243 lines. Bot doc summarized in
  round 1 (Agent Teams teammates).

Not copied: `design/Collaboration/README.md` and `realtime-document-collaboration.md` describe a client-side E2E team
encryption that [IDENTITY_AUTH_AND_ROOMS.md] says was removed; the docs site pages are not in the repository.

[LICENSE]: https://github.com/nimbalyst/nimbalyst/blob/eef9c3855ca23dbf22c2ded2bf2aa2dfcc49e56c/LICENSE
[LICENSING.md]: https://github.com/nimbalyst/nimbalyst/blob/eef9c3855ca23dbf22c2ded2bf2aa2dfcc49e56c/LICENSING.md
[IDENTITY_AUTH_AND_ROOMS.md]: https://github.com/nimbalyst/nimbalyst/blob/eef9c3855ca23dbf22c2ded2bf2aa2dfcc49e56c/docs/IDENTITY_AUTH_AND_ROOMS.md
[FEATURE_INVENTORY.md]: https://github.com/nimbalyst/nimbalyst/blob/eef9c3855ca23dbf22c2ded2bf2aa2dfcc49e56c/docs/FEATURE_INVENTORY.md
[node-README.md]: https://github.com/nimbalyst/nimbalyst/blob/eef9c3855ca23dbf22c2ded2bf2aa2dfcc49e56c/packages/node/README.md
[cloudflare-sandbox-README.md]: https://github.com/nimbalyst/nimbalyst/blob/eef9c3855ca23dbf22c2ded2bf2aa2dfcc49e56c/packages/cloudflare-sandbox/README.md
[container README]: https://github.com/nimbalyst/nimbalyst/blob/eef9c3855ca23dbf22c2ded2bf2aa2dfcc49e56c/packages/cloudflare-sandbox/container/README.md
[SYNC_ARCHITECTURE.md]: https://github.com/nimbalyst/nimbalyst/blob/eef9c3855ca23dbf22c2ded2bf2aa2dfcc49e56c/design/MobileSync/SYNC_ARCHITECTURE.md
[session-share-cloudflare-hosting.md]: https://github.com/nimbalyst/nimbalyst/blob/eef9c3855ca23dbf22c2ded2bf2aa2dfcc49e56c/design/Collaboration/session-share-cloudflare-hosting.md
[WORKTREES.md]: https://github.com/nimbalyst/nimbalyst/blob/eef9c3855ca23dbf22c2ded2bf2aa2dfcc49e56c/docs/WORKTREES.md
[SESSION_HIERARCHY.md]: https://github.com/nimbalyst/nimbalyst/blob/eef9c3855ca23dbf22c2ded2bf2aa2dfcc49e56c/docs/SESSION_HIERARCHY.md
[TRACKER_SCHEMA_SHARING.md]: https://github.com/nimbalyst/nimbalyst/blob/eef9c3855ca23dbf22c2ded2bf2aa2dfcc49e56c/docs/TRACKER_SCHEMA_SHARING.md
[Collaboration design README]: https://github.com/nimbalyst/nimbalyst/blob/eef9c3855ca23dbf22c2ded2bf2aa2dfcc49e56c/design/Collaboration/README.md
[CHANGELOG.md]: https://github.com/nimbalyst/nimbalyst/blob/eef9c3855ca23dbf22c2ded2bf2aa2dfcc49e56c/CHANGELOG.md
[Set up Teams]: https://nimbalyst.com/docs/team-collaboration/setup-teams-and-orgs/
[Teams overview]: https://nimbalyst.com/docs/team-collaboration/overview/
[Team documents]: https://nimbalyst.com/docs/team-collaboration/documents/
[Sharing plans]: https://nimbalyst.com/docs/task-management/sharing-plans-and-trackers/
[PR reviews]: https://nimbalyst.com/docs/developer-features/pull-request-reviews/
[Mobile app]: https://nimbalyst.com/docs/mobile/mobile-app/
[Multi-folder projects]: https://nimbalyst.com/docs/file-management/multi-folder-projects/
[Settings scopes]: https://nimbalyst.com/docs/setup-nimbalyst/settings-scopes/
[AI actions]: https://nimbalyst.com/docs/session-management/ai-actions/
[Canvas]: https://nimbalyst.com/docs/visual-editors-powered-by-ai/canvas/
