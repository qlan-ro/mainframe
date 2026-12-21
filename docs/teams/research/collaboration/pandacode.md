# PandaCode: teams, collaboration, projects, artifacts and remote workers

PandaCode is a Tauri desktop workspace that runs about 20 coding CLIs, with a phone companion app. It is local-first:
no account, plus an optional relay, PandaCode Connect, between one person's devices. The licence is the custom
"PandaCode License" (MIT plus a fork-attribution clause), so nothing is copied here. The repo is pinned at `9b7b359`.
Bots and agent teams are covered in round 1: [../pandacode.md](../pandacode.md).

Doc links below point to `https://github.com/aicodeking/pandacode/blob/9b7b35912496a016613c0a3bea41b194672b8ccc/`.

## Teams, spaces and workspaces

- There is no team, workspace or membership unit. The only shared unit is a person's own devices: "one of the
  user's computers signed in to the same GitHub account, with **Allow remote control of this computer** turned on"
  ([remote-access.md](https://github.com/aicodeking/pandacode/blob/9b7b35912496a016613c0a3bea41b194672b8ccc/docs/remote-access.md)).
- **Sign-in** is optional and off by default. Connect uses GitHub's OAuth device flow with identity-only scope. The
  relay registers the device and returns its own token, valid for 30 days. Up to 10 devices per account
  ([remote-access.md › Accounts, Limits](https://github.com/aicodeking/pandacode/blob/9b7b35912496a016613c0a3bea41b194672b8ccc/docs/remote-access.md#accounts)).
- **Per-device grants act as roles.** A device that signs in starts as **pending** on each host. The host then
  grants it **View** (read only), **Control** ("also send, steer, stop and answer approvals") or **Full** ("also
  start tasks, merge pull requests and act as a bot"). Each host keeps its own grants in `connect-grants.json`
  ([headless.md › Device grants](https://github.com/aicodeking/pandacode/blob/9b7b35912496a016613c0a3bea41b194672b8ccc/docs/headless.md#device-grants)).
- **A self-hosted relay on a PandaOS server** replaces GitHub sign-in with pairing. `services.panda-relay.connectUsers`
  lists the SSH users allowed to pair devices (example: `[ "panda" "alice" ]`). The relay holds a single account,
  and only root on the server approves, grants and revokes devices
  ([pandaos-relay.md](https://github.com/aicodeking/pandacode/blob/9b7b35912496a016613c0a3bea41b194672b8ccc/docs/pandaos-relay.md),
  [remote-access.md › Which relay](https://github.com/aicodeking/pandacode/blob/9b7b35912496a016613c0a3bea41b194672b8ccc/docs/remote-access.md#which-relay-pandacode-connect-or-a-pandaos-server)).
  The docs never present this as a multi-person team.
- Invitations, organisations and shared membership: Not documented.

## Collaborative work

- Collaboration between people is not documented. In round 1, other people reach a bot through Telegram, Slack,
  Discord, WhatsApp or web chat after the owner approves a pairing code (see [../pandacode.md](../pandacode.md)).
- **Live viewing across your own devices.** A task started on another computer appears locally as a *mirror* row,
  with the same transcript, composer, approvals and model picker as a local task. Messages are copied from the host
  after each run ends. Approval cards follow the host's `pending` list, so "one answered elsewhere is cleared"
  ([remote-access.md › Mirrors](https://github.com/aicodeking/pandacode/blob/9b7b35912496a016613c0a3bea41b194672b8ccc/docs/remote-access.md#mirrors)).
- **The phone is a viewer.** It lists the user's computers and can watch, prompt, steer, approve and start tasks.
  Tasks never run on the phone
  ([mobile/src/connect/README.md](https://github.com/aicodeking/pandacode/blob/9b7b35912496a016613c0a3bea41b194672b8ccc/mobile/src/connect/README.md)).
- **Comments on designs.** Design Studio comments are element-pinned and have threaded replies, open or resolved
  status, and an author: You, Agent, Phone, or **From file** when the author is unverified. Provenance is signed
  per install with HMAC
  ([design-canvas.md](https://github.com/aicodeking/pandacode/blob/9b7b35912496a016613c0a3bea41b194672b8ccc/docs/design-canvas.md)).
  The phone can list, reply to and resolve comments over Connect
  ([remote-access.md › Design comment pages](https://github.com/aicodeking/pandacode/blob/9b7b35912496a016613c0a3bea41b194672b8ccc/docs/remote-access.md#design-comment-pages)).
- **Conflicts.** The message queue stays on the viewing computer; routing it to the host too "would let both windows deliver the same entry".
  Starts are idempotent through a `startId`. A design comment listing fails with "Comments changed during download"
  when the file changed between pages
  ([remote-access.md](https://github.com/aicodeking/pandacode/blob/9b7b35912496a016613c0a3bea41b194672b8ccc/docs/remote-access.md#starting-a-task-on-another-computer)).
- Notifications: phone push goes through the relay
  ([relay/README.md](https://github.com/aicodeking/pandacode/blob/9b7b35912496a016613c0a3bea41b194672b8ccc/relay/README.md)).
  Presence covers devices only (online or hosting), not people.

## Projects

- A project is a registered local folder, usually a git checkout. Remote starts find a project by `projectId` or by
  a GitHub `origin`. If no project matches, the host clones the repo into `~/PandaCode/<name>` and adds it
  ([remote-access.md › Starting a task on another computer](https://github.com/aicodeking/pandacode/blob/9b7b35912496a016613c0a3bea41b194672b8ccc/docs/remote-access.md#starting-a-task-on-another-computer)).
- **Projectless chats** get their own folder, `~/PandaCode Chats/chat-<id>/`. Internally each one is a hidden project
  named "Chat", and an empty chat can **Move to project…**
  ([chats.md](https://github.com/aicodeking/pandacode/blob/9b7b35912496a016613c0a3bea41b194672b8ccc/docs/chats.md)).
- **Worktrees.** Each task works in the main checkout (**Local**) or its own **Worktree**, on a branch
  `pandacode/<name>` in `<project>-worktrees/<branch>`. A worktree task stays in its project. A one-click **Merge into
  main** is available
  ([worktrees.md](https://github.com/aicodeking/pandacode/blob/9b7b35912496a016613c0a3bea41b194672b8ccc/docs/worktrees.md)).
- **Board.** Tasks move through four stages: Pending, In progress, Review and Settled. The board can be filtered by
  project. "No Git commit or merge is implied by settling"
  ([task-board.md](https://github.com/aicodeking/pandacode/blob/9b7b35912496a016613c0a3bea41b194672b8ccc/docs/task-board.md)).
- What a project holds:
  - skills switched on or off per project;
  - moodboards: up to 24 per project, stored in the local database;
  - the run script `pandacode-run.sh`;
  - Design Studio files under `.pandacode/design/`;
  - GitHub issues and PRs through `gh`.

  Sources: [README](https://github.com/aicodeking/pandacode/blob/9b7b35912496a016613c0a3bea41b194672b8ccc/README.md),
  [moodboards.md](https://github.com/aicodeking/pandacode/blob/9b7b35912496a016613c0a3bea41b194672b8ccc/docs/moodboards.md),
  [run-project.md](https://github.com/aicodeking/pandacode/blob/9b7b35912496a016613c0a3bea41b194672b8ccc/docs/run-project.md).
- Nesting, several repos in one project, and a project home or overview screen: Not documented.

## Artifacts

- **Design Studio.** Agents and users create HTML artboards together inside the task checkout, under
  `.pandacode/design/`: `*.html` boards, `tokens.json` and `tokens.css`, `system.md`, `canvas.json` and
  `comments.json`. Because they live in the checkout, "turn changes, diffs, code review, and worktree merges cover
  them like ordinary source files". Limits: up to 100 artboards per checkout and 500 comments
  ([design-canvas.md](https://github.com/aicodeking/pandacode/blob/9b7b35912496a016613c0a3bea41b194672b8ccc/docs/design-canvas.md)).
  The phone can preview boards over Connect.
- **Moodboards.** Per-project image boards stored as app-owned copies in the local database. A board can be attached
  to a message, and agents read it with read-only tools
  ([moodboards.md](https://github.com/aicodeking/pandacode/blob/9b7b35912496a016613c0a3bea41b194672b8ccc/docs/moodboards.md)).
- **Other outputs.** The app saves each turn's changes with diffs and keeps a visual progress timeline of annotated
  screenshots. Attachments include files, folders and sketched mockups. Viewers handle PDF, Word and spreadsheets
  ([README](https://github.com/aicodeking/pandacode/blob/9b7b35912496a016613c0a3bea41b194672b8ccc/README.md),
  [attachments.md](https://github.com/aicodeking/pandacode/blob/9b7b35912496a016613c0a3bea41b194672b8ccc/docs/attachments.md)).
- Versioning goes through git, since design files live in the checkout. Publishing or sharing artifacts with other
  people: Not documented. Deploy tasks for Vercel, Netlify and others publish apps, not artifacts.

## Remote workers and shared cloud

- **Other computers.** A task can run on another of the user's computers. The relay is a Cloudflare Worker with one
  Durable Object per account. It "stores no task content" and forwards frames encrypted end to end (X25519, then
  XChaCha20-Poly1305 per device pair). A task started this way runs on the host. Commands that need the checkout
  refuse on the viewing computer with "This task runs on <name>."
  ([remote-access.md](https://github.com/aicodeking/pandacode/blob/9b7b35912496a016613c0a3bea41b194672b8ccc/docs/remote-access.md),
  [relay/README.md](https://github.com/aicodeking/pandacode/blob/9b7b35912496a016613c0a3bea41b194672b8ccc/relay/README.md)).
  There is no per-device key pinning: "The relay could add a device to the account".
- **Headless host.** `pandacode serve` runs as an always-on host on a Linux server or Mac mini. It can also serve
  the full UI in a browser (`--port`, bound to loopback, reached over an SSH tunnel)
  ([headless.md](https://github.com/aicodeking/pandacode/blob/9b7b35912496a016613c0a3bea41b194672b8ccc/docs/headless.md)).
- **PandaOS boxes.** A setup wizard installs or connects NixOS "agent-ready" boxes and self-hosted `boat` microVM
  servers. The server can run its own relay, paired over SSH (no code) or over HTTPS with a code approved on the
  server ([pandaos.md](https://github.com/aicodeking/pandacode/blob/9b7b35912496a016613c0a3bea41b194672b8ccc/docs/pandaos.md)).
- **Cloud agents.** A New task's **Run on** menu offers about 20 sandbox providers (Daytona, Docker, AWS, E2B, Modal
  and others) on the user's own accounts
  ([cloud-agents.md](https://github.com/aicodeking/pandacode/blob/9b7b35912496a016613c0a3bea41b194672b8ccc/docs/cloud-agents.md)):
  - One machine per task. PandaCode installs the harness and pushes the local logins (or a `claude setup-token`)
    before every run.
  - The checkout travels as a git bundle from a local mirror worktree, and changes are pulled back after each run.
  - The run continues while the laptop sleeps. Machines stop after 15 idle minutes and are rebuilt from the mirror
    worktree plus saved harness session files.
- **Machine orchestration** (off by default). An agent may launch, message and wait on threads on linked computers.
  Each link has an access level of `read`, `ask` or `full`, and the remote host's own grant still applies
  ([machine-orchestration.md](https://github.com/aicodeking/pandacode/blob/9b7b35912496a016613c0a3bea41b194672b8ccc/docs/machine-orchestration.md)).
- **Who shares workers.** One person across their own devices. A worker pool shared by a team: Not documented.
- **Quotas.** The free relay allows 10 devices, one socket per device, 256 KiB frames and 20 frames per second.
  Cloud runs bill the user's provider account.
- **Self-hosting.** The relay deploys to the user's own Cloudflare account, or runs on a PandaOS server.

## Upstream docs copied

None: the PandaCode License is MIT with an added fork-attribution requirement. That is a non-standard licence, so
the docs are linked at the pinned SHA and summarized instead. The closest topic docs are `docs/remote-access.md`
(2,141 lines), `docs/headless.md`, `docs/cloud-agents.md`, `docs/machine-orchestration.md`, `docs/pandaos.md`,
`docs/pandaos-relay.md`, `docs/design-canvas.md`, `docs/worktrees.md`, `docs/task-board.md` and `docs/chats.md`.
