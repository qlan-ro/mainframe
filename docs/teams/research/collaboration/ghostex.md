# Ghostex: teams, collaboration, projects, artifacts and remote workers

Ghostex is a desktop workspace for CLI coding agents, with phone apps. Each computer runs its own server (`gxserver`)
that owns its sessions. It is MIT-licensed and needs no Ghostex account. The team features use a backend that
each team deploys and hosts itself. The repo is pinned at `e50fa86`. Bots are covered in round 1:
[../ghostex.md](../ghostex.md).

Most user docs are on [ghostex.dev/docs](https://ghostex.dev/docs), which is not in the repo. The longest source is
the in-repo agent guide
[`server/src/ghostex_cli/guide/features.md`](https://github.com/maddada/Ghostex/blob/e50fa86dd79e7558dbe053231bdb6bfdc1681ef1/server/src/ghostex_cli/guide/features.md)
(12,190 lines, too long to copy). It is cited below as "features.md" with line anchors.

## Teams, spaces and workspaces

- **Space**: a named set of projects, such as "Work" or "Side projects". Switching Spaces filters the sidebar. Spaces
  are off by default ([Projects and Spaces](https://ghostex.dev/docs/basics/projects)).
- **Workspace** (experimental, off by default): one per company, plus a personal one. Each workspace has its own
  projects, Spaces, Linear key, Claude account and browser sign-ins, and a window shows one workspace at a time.
  A workspace is labelled **Work** or **Personal**
  ([Issues and workspaces](https://ghostex.dev/docs/views/issues)).
- **Team backend.** A Work workspace can connect to "your team's own Convex project (not one Ghostex runs)". It
  receives Slack and Linear events while your computer is off and passes each request to the right person's Ghostex
  once that person is online ([features.md](https://github.com/maddada/Ghostex/blob/e50fa86dd79e7558dbe053231bdb6bfdc1681ef1/server/src/ghostex_cli/guide/features.md#L10172)).
  - Setup: one person runs `ghostex team deploy --workspace <name>` with their own Convex CLI login and becomes the
    team's owner. Settings > Workspaces makes a one-time invite link, valid for a week, and teammates join with it.
  - Roles: `owner` and `member`
    ([schema.ts](https://github.com/maddada/Ghostex/blob/e50fa86dd79e7558dbe053231bdb6bfdc1681ef1/packages/team-sync/convex/schema.ts)).
    Only owners change the team flow and the team's Linear key. Members see both read-only
    ([features.md](https://github.com/maddada/Ghostex/blob/e50fa86dd79e7558dbe053231bdb6bfdc1681ef1/server/src/ghostex_cli/guide/features.md#L10234)).
  - Auth: "There is no external auth provider." Each member holds a random token in Ghostex's private credentials
    file, and the database stores only its SHA-256. Invite codes are hashed the same way and work once
    ([schema.ts](https://github.com/maddada/Ghostex/blob/e50fa86dd79e7558dbe053231bdb6bfdc1681ef1/packages/team-sync/convex/schema.ts)).
  - Identity linking: a member links their Slack user with a one-time code that lasts 30 minutes. A member can
    have Slack tickets created with their own Linear key. Settings warns that "the team's Convex admins can
    technically read stored keys".
  - CLI: `ghostex team join|status|deploy|invite|identity|threads|ping|leave|flow`
    ([team.rs](https://github.com/maddada/Ghostex/blob/e50fa86dd79e7558dbe053231bdb6bfdc1681ef1/server/src/ghostex_cli/team.rs)).
- **Devices** (your own phones and computers) are paired, not invited: both sides show three words and you approve
  on the computer ([Phone](https://ghostex.dev/docs/anywhere/phone)).
- An app-wide user account or sign-in: Not documented. Workspaces and the team backend are the only multi-person
  units.

## Collaborative work

- **Collab: sharing one chat.** Collab is an optional extension. Share creates a link and a separate code. The guest
  opens the link in a browser with "no app, no account", enters a name and the code, and follows the chat live
  ([Share a chat](https://ghostex.dev/docs/workflows/share)).
  - Guest messages have three modes: **Ask me** (the default: the host must Send, Edit or Decline each message),
    **Send** and **View only**. A guest's message reaches the agent labelled with their name.
  - A guest can answer the agent's questions and forms, "but never approve a permission prompt, stop the agent",
    change its model, or see any other chat, file or setting.
  - Presence: you get a notification when a guest joins. The popover lists current viewers with **Remove**, and
    "<name> is typing…" shows in your chat box
    ([features.md](https://github.com/maddada/Ghostex/blob/e50fa86dd79e7558dbe053231bdb6bfdc1681ef1/server/src/ghostex_cli/guide/features.md#L9257)).
  - Links last one hour by default, configurable up to **Until I stop it**. **Stop sharing** ends the share at once.
    Guests can follow only while the host's Ghostex runs.
  - Traffic goes through Ghostex's share relay, encrypted end to end with the key in the link's `#fragment`.
    Limits: 10 guests per chat and 6 messages a minute per guest. See
    [upstream/ghostex/share-relay-README.md](../upstream/ghostex/share-relay-README.md).
  - When an agent asks to create a share, Ghostex shows an Approve card first.
- **Slack team flow.** With the team backend, `@Ghostex cloud|local <task>` in a Slack thread reads the thread and
  finds or creates a Linear ticket or GitHub issue. Each ticket gets one working thread in the team's working
  channel and one working session; a later request for the same ticket goes to that session. The working thread
  tags only the requester and the dev/QC owner. If the requester's Ghostex is off, the request waits until it
  comes back. Owners set team instructions, and they are added to every session started from Slack
  ([features.md](https://github.com/maddada/Ghostex/blob/e50fa86dd79e7558dbe053231bdb6bfdc1681ef1/server/src/ghostex_cli/guide/features.md#L10197)).
  The backend stores requests as `commands` with a status (`unassigned`, `pending`, `claimed`, `done`, `failed`,
  `cancelled`). A request from a Slack user who is not yet linked to a member stays `unassigned` until it is handed
  over ([schema.ts](https://github.com/maddada/Ghostex/blob/e50fa86dd79e7558dbe053231bdb6bfdc1681ef1/packages/team-sync/convex/schema.ts)).
- **Issues and review.** Sessions link to their PR and ticket. The Issues view defaults to **Assigned to me**, and a
  green dot marks an item one of your sessions is working on. **Watch this PR** tells the agent about reviews,
  comments, checks and merges. Comments are read-only in Ghostex
  ([Issues](https://ghostex.dev/docs/views/issues)).
- **Annotations on documents.** In Files, selected text takes a comment or a tag (Looks good, Clarify, Needs tests,
  Remove this). **Send** delivers the notes to a session as a numbered list with line numbers
  ([Files](https://ghostex.dev/docs/views/files)).
- **Conflicts.** If an agent changes a file you are editing, you get Compare, Keep mine or Take theirs
  ([Files](https://ghostex.dev/docs/views/files)). For settings sync, "the later change wins", with **Undo** and an
  optional **Main computer** whose settings win
  ([Sync](https://ghostex.dev/docs/anywhere/sync)).
- **Hand-off between people**: Not documented. Hand-off between your own computers is covered under remote workers.

## Projects

- "A **project** is a folder on your computer, usually a git repository." Every session belongs to one project and
  starts in its folder. You add a project from a folder, a git URL or clone command, or **New project**
  ([Projects and Spaces](https://ghostex.dev/docs/basics/projects)).
- Nesting: Spaces hold projects, and **Project Group** groups related projects. Chats without a project go under
  **No project**, which starts in a configurable folder.
- **Across computers**: "a project on several computers (the same git remote, else the same folder name) is one
  entry with the sessions of every copy". Each session shows its computer. **Clone on…** puts the project on a
  computer that lacks it
  ([features.md](https://github.com/maddada/Ghostex/blob/e50fa86dd79e7558dbe053231bdb6bfdc1681ef1/server/src/ghostex_cli/guide/features.md#L8024)).
- **Worktrees** are created from New chat (the branch is named from the first message), **Add Worktree**, or
  automatically for coordinator threads. They live beside the project, or in a global worktrees folder with one
  subfolder per project ([Git and worktrees](https://ghostex.dev/docs/workflows/git)).
- Project settings: docs folders shown in Files, a Linear key, saved **Actions** (commands such as `npm run dev`) and
  Cloud Box preparation. Each project remembers its own view tabs
  ([Views](https://ghostex.dev/docs/views/overview)).
- Several repos in one project, and a project home or overview screen: Not documented. The "Overview" page is the
  per-project tool panel (VS Code, Browser, Files, Changes, Beads, Issues).

## Artifacts

- **Files view.** Shows Markdown, HTML and Excalidraw files from the project's docs folders, and is "the easiest way
  to review a plan, a report, or a mockup an agent made". It also previews PDF, CSV, JSON, read-only SQLite, fonts and
  images, and HTML pages can be annotated ([Files](https://ghostex.dev/docs/views/files)).
- **Live pages.** Self-contained HTML pages (mockups, small tools, questions that need a picture) that an agent
  publishes with `ghostex show`. The chat shows each one as a card that opens the page. A page can be exported as a
  standalone HTML file
  ([visual_guide.md](https://github.com/maddada/Ghostex/blob/e50fa86dd79e7558dbe053231bdb6bfdc1681ef1/server/src/ghostex_cli/visual_guide.md),
  [features.md](https://github.com/maddada/Ghostex/blob/e50fa86dd79e7558dbe053231bdb6bfdc1681ef1/server/src/ghostex_cli/guide/features.md#L9269)).
- **Ghostex Apps** (beta, off by default). An app is one HTML file plus an icon that keeps its address and saved data
  across updates. Publishing the same file again "makes the next version of the same app", and the same file
  published from another project is a new app. Saved data is limited to 1 MiB and 256 keys. Each power (`send`,
  `notifications` and others) must be declared in the file, and the user grants each one. See
  [upstream/ghostex/ghostex_app_guide.md](../upstream/ghostex/ghostex_app_guide.md).
- **Share Links.** A Live page or a local dev port can be shared through a public HTTPS link over an OpenTunnel
  tunnel. Options: an expiry (1 hour, 24 hours, 7 days or until stopped) and an optional 6-digit passcode. Anyone
  with the link "can view the page and answer its open questions". Only a click from the user creates a link;
  agents cannot ([features.md](https://github.com/maddada/Ghostex/blob/e50fa86dd79e7558dbe053231bdb6bfdc1681ef1/server/src/ghostex_cli/guide/features.md#L9269)).
- Storage is local: artifacts are files in the project or data on the computer. A shared library, version history for
  documents, or publishing to a team: Not documented.

## Remote workers and shared cloud

- **Other computers.** Ghostex can drive agents on your other machines, such as a desktop or a build server. Their
  projects and sessions appear in your sidebar ([Other computers](https://ghostex.dev/docs/anywhere/other-computers)).
  - Pairing: a code that works once and expires after five minutes, then three matching words approved on both
    sides. A headless server runs `gxserver` and `ghostex computer-code`.
  - Transports: Easy Connect, Tailscale or SSH. Easy Connect "meets the phone on a relay": Ghostex's own relay
    first, then Tailscale's public relays, or a custom relay you run (Tailscale's derper)
    ([features.md](https://github.com/maddada/Ghostex/blob/e50fa86dd79e7558dbe053231bdb6bfdc1681ef1/server/src/ghostex_cli/guide/features.md#L8519)).
  - Who can use them: one person's own devices. An **Agent access** switch per computer controls whether agents may
    start, message and read sessions there.
  - Offline: each computer "keeps running its own agents, even when you disconnect". A message sent to a computer
    that is off waits until it comes back.
- **Handing work to another computer.** **Handoff to an agent** starts a new session on the chosen computer with the
  conversation attached as a file (the last 20 turns by default). "Only the conversation moves": code must be
  committed and pushed first. A coordinator can also run threads on another computer
  ([features.md](https://github.com/maddada/Ghostex/blob/e50fa86dd79e7558dbe053231bdb6bfdc1681ef1/server/src/ghostex_cli/guide/features.md#L8024)).
- **What syncs.** Sidebar organisation syncs by default. Appearance, agent defaults, skills and the account list can
  be turned on. "Sign-ins and secrets never sync", and chats are not listed as syncing. "Nothing goes through a
  server": computers sync directly, and the phone relays changes between them
  ([Sync](https://ghostex.dev/docs/anywhere/sync)).
- **Phone.** A remote control that pairs over Easy Connect or Tailscale. Agents keep running on the computer
  ([Phone](https://ghostex.dev/docs/anywhere/phone)).
- **Cloud.** Two options ([Cloud](https://ghostex.dev/docs/anywhere/cloud)):
  - **Claude cloud** sessions run Claude Code on the web from the GitHub repo and count against the Claude plan.
    **Bring to This Computer** continues one locally in a worktree.
  - **Cloud Boxes** are Linux VMs on your own Instabox or Boat account: "Ghostex never bills you; your provider
    account does". Settings has a monthly cap, and idle boxes stop after 15 minutes. **More providers** runs boxes
    through agentbox, on Docker or your own server.
  - Teams can choose where Slack-started work runs (`cloud` or `local`) as a team setting.
- **Hubs** share Claude and Codex sign-ins (a CLIProxyAPI) across your own computers. "Only add a CLIProxyAPI that is
  yours." ([Hubs](https://ghostex.dev/docs/workflows/hubs)).
- A pool of workers or a cloud workspace shared by a team: Not documented. Workers belong to one person, and team
  requests run on the requester's own Ghostex or Claude cloud.

## Upstream docs copied

- `upstream/ghostex/share-relay-README.md`: `server/share-relay/README.md`, 93 lines. Collaborative work: the Collab
  share relay, the pinned guest page, encryption and limits.
- `upstream/ghostex/ghostex_app_guide.md`: `server/src/ghostex_cli/ghostex_app_guide.md`, 124 lines. Artifacts: how
  Ghostex Apps are published, versioned, store data and get permissions.
- `upstream/ghostex/coordinators-playbook.md`: `server/src/coordinators/playbook.md`, 56 lines. Bots from round 1:
  the coordinator.
- `upstream/ghostex/playbook_chapters.md`: `server/src/coordinators/playbook_chapters.md`, 87 lines. Bots from round
  1: the coordinator's playbook chapters.
- `upstream/ghostex/gbots-playbook.md`: `server/src/gbots/playbook.md`, 364 lines. Bots from round 1: GBots.
- `upstream/ghostex/chief-playbook.md`: `server/src/chief/playbook.md`, 371 lines. Bots from round 1: Ghostex AI.
- `upstream/ghostex/guide.md`: `server/src/ghostex_cli/agents/guide.md`, 327 lines. Bots from round 1: agents
  working together.
- Not copied: `server/src/ghostex_cli/guide/features.md` (12,190 lines, over the 2,000-line limit; summarized above)
  and the ghostex.dev pages, which are not in the repo.
