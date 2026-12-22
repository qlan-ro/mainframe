# Maestro: teams, collaboration, projects, artifacts and remote workers

Maestro is an Electron desktop app for running many CLI coding agents side by side, with a phone web client and
`maestro-cli`. Licence AGPL-3.0. Everything runs on the user's machines: there is no Maestro cloud account or hosted
workspace. Agents can run on remote hosts over SSH. Repo pinned at `61dcf3f`. Bots (Group Chat, Pianola, Cue) are
covered in round 1: [../maestro.md](../maestro.md).

Doc links below point at the `docs/` folder at the pinned commit, written as `docs/<name>.md`. The **Federation**
page is published on the docs site but is not in `docs/` at that commit, so it is cited by its site URL and may
describe a release-candidate build.

## Teams, spaces and workspaces

- **No team, workspace or org unit.** The app is single-user: one person drives a set of agents. The docs mention no
  sign-up, Maestro account, invitations or roles for the desktop app
  ([docs/getting-started.md](https://github.com/RunMaestro/Maestro/blob/61dcf3f1744dfb06116d212520bb33b882ce134b/docs/getting-started.md)).
- **The person is described, not authenticated.** The **Conductor Profile** (Settings → General → **About Me**) is a
  short description of the user that goes into each session's system prompt
  ([docs/configuration.md](https://github.com/RunMaestro/Maestro/blob/61dcf3f1744dfb06116d212520bb33b882ce134b/docs/configuration.md)).
- **Web Login, the only user accounts.** Off by default. In Settings → Extensions the desktop owner adds accounts
  (username, display name, password) for people who use the web interface. A sign-in lasts 30 days per browser. "There
  are no roles. Every account is an equal operator; the desktop is the administrator." A browser cannot add, remove
  or reset accounts. The URL token is still required, so login is a second factor
  ([docs/remote-control.md](https://github.com/RunMaestro/Maestro/blob/61dcf3f1744dfb06116d212520bb33b882ce134b/docs/remote-control.md)).
- **Several devices, one owner.** **Cross-Device Sync (Beta)** moves the storage folder into iCloud Drive, Dropbox
  or OneDrive. Settings, agents, groups and session metadata sync. Window layout and the bootstrap file stay local.
  "Only run Maestro on one device at a time": the last write wins and there is no conflict resolution
  ([docs/configuration.md](https://github.com/RunMaestro/Maestro/blob/61dcf3f1744dfb06116d212520bb33b882ce134b/docs/configuration.md)).
- **Shared remote hosts are the closest thing to a team.** Several people's Maestro installs can drive agents on one
  host (see Remote workers). Access is whoever holds the SSH login: "Share a host only with people you would give that
  SSH login to" ([Federation](https://docs.runmaestro.ai/federation)).
- **Hosting:** local desktop app. Optional remote hosts over SSH, and a headless `maestro-cli host`
  ([Federation](https://docs.runmaestro.ai/federation)). No hosted service apart from the Stable Link redirector
  (see Remote workers).

## Collaborative work

- **Live viewing through the web interface.** The desktop serves the full app to a browser on the LAN or through a
  Cloudflare tunnel. It shows the same agents, tabs, transcripts, Auto Run and settings, "live-synced with the desktop
  window". With Web Login on, each message is credited to its sender: a pill on the History entry, a **sender** filter,
  and a `user_name` column in the usage database. Each browser keeps its own focused agent and tab
  ([docs/remote-control.md](https://github.com/RunMaestro/Maestro/blob/61dcf3f1744dfb06116d212520bb33b882ce134b/docs/remote-control.md)).
  Every connected person has full control. There is no read-only viewer role (same page).
- **Shared queue.** On a hosted agent, all conductors' messages go into one host queue per tab, in arrival order.
  **Stop** ends the turn for everyone. Deleting a message removes it and its reply for everyone
  ([Federation](https://docs.runmaestro.ai/federation)). A Group Chat queue "is the same queue on every device"
  ([docs/group-chat.md](https://github.com/RunMaestro/Maestro/blob/61dcf3f1744dfb06116d212520bb33b882ce134b/docs/group-chat.md)).
- **Cross-host shared history.** With **Sync history to remote** on (per agent, off by default), each Maestro writes
  its own `history-<hostname>.jsonl` into the project's `.maestro/history/` on the SSH host. Each machine writes only
  its own file, so there are no write conflicts. Readers merge all files, dedupe by ID and sort by time. Entries from
  other machines carry a **☁ Remote** pill and the hostname. The docs give "Team Collaboration on a Shared Server" as a
  use case: team members SSH into one VPS that has no Maestro installed
  ([docs/ssh-remote-execution.md](https://github.com/RunMaestro/Maestro/blob/61dcf3f1744dfb06116d212520bb33b882ce134b/docs/ssh-remote-execution.md),
  [docs/history.md](https://github.com/RunMaestro/Maestro/blob/61dcf3f1744dfb06116d212520bb33b882ce134b/docs/history.md)).
- **Review of agent work, human to agent.** Line comments on the Git Diff viewer or on any file in the preview or
  editor collect in a **Review** tray and go to the agent as one message. Each comment cites `path:lines` and the
  quoted hunk. Comments on lines that changed are marked **Outdated** and never sent. Pending comments survive closing
  the viewer but not quitting the app
  ([docs/diff-review.md](https://github.com/RunMaestro/Maestro/blob/61dcf3f1744dfb06116d212520bb33b882ce134b/docs/diff-review.md),
  [docs/file-review.md](https://github.com/RunMaestro/Maestro/blob/61dcf3f1744dfb06116d212520bb33b882ce134b/docs/file-review.md)).
  Review between people is not documented.
- **Marking reviewed work.** A **Validated** toggle on successful AUTO and CUE history entries is a personal bookmark
  for "an overnight Auto Run leaves a stack of entries". It gates nothing
  ([docs/history.md](https://github.com/RunMaestro/Maestro/blob/61dcf3f1744dfb06116d212520bb33b882ce134b/docs/history.md)).
- **Hand-off between sessions and agents.** The tab menu has **Context: Merge Into**, **Context: Send to Agent**
  (to any agent, including another provider), **Export as HTML**, **Copy to Clipboard** and **Publish as GitHub
  Gist** (public or secret)
  ([docs/context-management.md](https://github.com/RunMaestro/Maestro/blob/61dcf3f1744dfb06116d212520bb33b882ce134b/docs/context-management.md)).
  **Copy Deep Link** gives a `maestro://session/{id}/tab/{tabId}` URL. It opens only on a machine that has that agent
  ([docs/deep-links.md](https://github.com/RunMaestro/Maestro/blob/61dcf3f1744dfb06116d212520bb33b882ce134b/docs/deep-links.md)).
- **Prompt Links.** A `maestro://run/{token}` link runs a stored prompt on a chosen agent. It is one-shot by default,
  can expire, and Maestro stores only a hash of the token. It runs only from outside Maestro. The docs warn that a
  calendar event is copied to every attendee
  ([docs/deep-links.md](https://github.com/RunMaestro/Maestro/blob/61dcf3f1744dfb06116d212520bb33b882ce134b/docs/deep-links.md)).
- **Assignment and claiming, open-source only.** In **Maestro Symphony**, maintainers label GitHub issues that list
  Auto Run documents. A contributor's agent clones the repo, works through the documents and opens a draft PR on its
  first commit, which "claims the issue so others know it's in progress". A `blocking` label shows the issue as
  blocked ([docs/symphony.md](https://github.com/RunMaestro/Maestro/blob/61dcf3f1744dfb06116d212520bb33b882ce134b/docs/symphony.md)).
- **Presence.** Cue has `presence.return` and `presence.leave` triggers for the local user's idle state (round 1).
  Presence of other people is not documented.
- **Notifications.** OS notifications, a Notification Center, toasts and custom notification commands. Clicking an
  OS notification opens the agent's tab
  ([docs/configuration.md](https://github.com/RunMaestro/Maestro/blob/61dcf3f1744dfb06116d212520bb33b882ce134b/docs/configuration.md),
  [docs/deep-links.md](https://github.com/RunMaestro/Maestro/blob/61dcf3f1744dfb06116d212520bb33b882ce134b/docs/deep-links.md)).
- **Conflicts.** Hosted agents show **Federation Settings Conflicts**: take the host's value, keep yours, or
  **Merge** some text fields ([Federation](https://docs.runmaestro.ai/federation)). Storage-folder sync is last write
  wins (see above). Concurrent edits to the same file by two people are not documented.
- **Offline.** The web client reconnects after a drop and then reloads. Unsent text typed during the gap must be sent
  again ([docs/remote-control.md](https://github.com/RunMaestro/Maestro/blob/61dcf3f1744dfb06116d212520bb33b882ce134b/docs/remote-control.md)).
  Messages sent to a disconnected hosted agent stay local, and an Agent Resilience card resends them later
  ([Federation](https://docs.runmaestro.ai/federation)).

## Projects

- **No project object.** The unit is the **agent**: a named session bound to one working directory, with tabs (each
  tab is a provider session), a Command Terminal, files, history and Auto Run
  ([docs/general-usage.md](https://github.com/RunMaestro/Maestro/blob/61dcf3f1744dfb06116d212520bb33b882ce134b/docs/general-usage.md)).
- **Groups** organise agents in the Left Bar "for better project management", with a name and an emoji. Agents can be
  bookmarked. A group can move to its own window
  ([docs/general-usage.md](https://github.com/RunMaestro/Maestro/blob/61dcf3f1744dfb06116d212520bb33b882ce134b/docs/general-usage.md),
  [docs/multi-window.md](https://github.com/RunMaestro/Maestro/blob/61dcf3f1744dfb06116d212520bb33b882ce134b/docs/multi-window.md)).
  Nested groups belong to the Groups+ plugin (round 1).
- **Per-repo state lives in `.maestro/`:** `.maestro/playbooks/` holds Auto Run documents (the setup wizard writes to
  `Initiation/`), `.maestro/cue.yaml` holds automation and `.maestro/history/` holds shared history
  ([docs/getting-started.md](https://github.com/RunMaestro/Maestro/blob/61dcf3f1744dfb06116d212520bb33b882ce134b/docs/getting-started.md),
  [docs/ssh-remote-execution.md](https://github.com/RunMaestro/Maestro/blob/61dcf3f1744dfb06116d212520bb33b882ce134b/docs/ssh-remote-execution.md)).
  Instructions are the provider's own files plus the agent's New Session Message (round 1).
- **Onboarding.** The **Onboarding Wizard** reads the folder, holds a discovery conversation and generates an initial
  Auto Run playbook ([docs/getting-started.md](https://github.com/RunMaestro/Maestro/blob/61dcf3f1744dfb06116d212520bb33b882ce134b/docs/getting-started.md)).
- **Worktrees.** Worktree sub-agents appear nested under their parent agent, each with its own directory, history and
  state. Per parent agent: a worktree base directory, **Watch for new worktrees**, and a **Setup Script** that runs in
  each new worktree with `MAESTRO_WORKTREE_PATH`, `MAESTRO_MAIN_REPO_PATH` and similar variables, capped at 10 minutes.
  Agents are told to create worktrees only through `maestro-cli create-worktree`, so every worktree is registered and
  visible. Removal offers **Remove** (keep the directory) or **Remove and Delete**. **Create Pull Request** needs `gh`
  ([docs/git-worktrees.md](https://github.com/RunMaestro/Maestro/blob/61dcf3f1744dfb06116d212520bb33b882ce134b/docs/git-worktrees.md)).
- **Multiple repos:** an agent can get **Additional Directories** with separate read and write toggles (round 1).
  Group Chat can mix agents from different repos and machines
  ([docs/ssh-remote-execution.md](https://github.com/RunMaestro/Maestro/blob/61dcf3f1744dfb06116d212520bb33b882ce134b/docs/ssh-remote-execution.md)).
- **Overview screens.** **Director's Notes** puts every agent's history on one timeline with an AI synopsis (round
  1). The **Execution Queue** view lists queued messages across all agents, and **Draft Messages** lists unsent
  drafts across agents
  ([docs/general-usage.md](https://github.com/RunMaestro/Maestro/blob/61dcf3f1744dfb06116d212520bb33b882ce134b/docs/general-usage.md)).
  A per-project home screen is not documented.

## Artifacts

- **Files in the working directory are the artifacts.** The File Preview renders Markdown, code, CSV/TSV, JSON/JSONL,
  Parquet, media and diagrams. It edits text with CodeMirror. A selection can be sent to an agent with its path and
  line range
  ([docs/file-formats.md](https://github.com/RunMaestro/Maestro/blob/61dcf3f1744dfb06116d212520bb33b882ce134b/docs/file-formats.md),
  [docs/file-editor.md](https://github.com/RunMaestro/Maestro/blob/61dcf3f1744dfb06116d212520bb33b882ce134b/docs/file-editor.md)).
  **Document Graph** shows wiki-link and Markdown-link relations between `.md` files
  ([docs/document-graph.md](https://github.com/RunMaestro/Maestro/blob/61dcf3f1744dfb06116d212520bb33b882ce134b/docs/document-graph.md)).
- **Auto Run documents and playbooks.** Checkbox Markdown files run task by task. **Reset on Completion** writes
  working copies to `runs/`, which serve as audit logs. Pasted images go to `images/`. Saved playbooks keep document
  order and loop settings
  ([docs/autorun-playbooks.md](https://github.com/RunMaestro/Maestro/blob/61dcf3f1744dfb06116d212520bb33b882ce134b/docs/autorun-playbooks.md)).
  The **Playbook Exchange** imports community playbooks from a GitHub repo, and contributions arrive by PR
  ([docs/playbook-exchange.md](https://github.com/RunMaestro/Maestro/blob/61dcf3f1744dfb06116d212520bb33b882ce134b/docs/playbook-exchange.md)).
- **Agent-made live views (Concerto, opt-in plugin).** Agents compose **Movement** panels on an in-app stage and
  always-on-top **Cadenza** HUD cards, through `maestro-cli movement|cadenza`. A view is either JSON blocks (stats,
  tables, progress, sparklines and so on) or a self-contained HTML mockup in a sandboxed iframe with no network access.
  Agents update a view in place by its id. `movement inspect` captures a PNG plus console errors, and
  `movement interact` clicks or types, so the agent can check its own render. Chat points at a view with a
  `maestro://concerto/movement/<id>` chip. A Cadenza can ask the user a decision question with buttons
  ([docs/concerto.md](https://github.com/RunMaestro/Maestro/blob/61dcf3f1744dfb06116d212520bb33b882ce134b/docs/concerto.md)).
  Views are not documented as saved, versioned or shared beyond the session.
- **Publishing.** A file from the preview, or a conversation from the tab menu, can be published as a public or
  secret GitHub Gist through `gh`. A conversation can be exported as a self-contained HTML file
  ([docs/general-usage.md](https://github.com/RunMaestro/Maestro/blob/61dcf3f1744dfb06116d212520bb33b882ce134b/docs/general-usage.md),
  [docs/context-management.md](https://github.com/RunMaestro/Maestro/blob/61dcf3f1744dfb06116d212520bb33b882ce134b/docs/context-management.md)).
- **Versioning:** git through the git menu (log, diff, branch, pull, push, PR)
  ([docs/git-worktrees.md](https://github.com/RunMaestro/Maestro/blob/61dcf3f1744dfb06116d212520bb33b882ce134b/docs/git-worktrees.md)).
  Artifact-level versions, a shared library and draft/publish states are not documented.

## Remote workers and shared cloud

- **Where agents run:** locally, or on any host reachable over SSH. Remotes are set in Settings → **SSH Hosts**: name,
  host, port, user, key, remote working directory, environment variables, extra `ssh -o` options (`ProxyCommand`,
  `ProxyJump`), and import from `~/.ssh/config`. The remote is chosen per agent at creation (default **Local
  Execution**). Remote agents get the file explorer, Auto Run, worktrees, the terminal and Group Chat. The remote needs
  a POSIX shell (Git Bash or WSL on Windows) and the provider CLI installed and signed in
  ([docs/ssh-remote-execution.md](https://github.com/RunMaestro/Maestro/blob/61dcf3f1744dfb06116d212520bb33b882ce134b/docs/ssh-remote-execution.md)).
- **Registering and authenticating:** SSH keys only. **Test Connection** checks SSH and, separately, whether the agent
  binary is installed. An outage is recorded only after two failed probes. A down remote is rechecked every 30 s, and
  a dialog appears only when the outage affects the agent being viewed or a running turn
  ([docs/ssh-remote-execution.md](https://github.com/RunMaestro/Maestro/blob/61dcf3f1744dfb06116d212520bb33b882ce134b/docs/ssh-remote-execution.md)).
- **Hosted agents, so work continues while the laptop sleeps.** Federation (opt-in) installs a headless
  `maestro-cli host` into `~/.maestro` on the remote, without sudo, and **Move to Host** hands an agent to it. The host
  owns turns, queue, Auto Run and Cue. It keeps running while the laptop sleeps and is reconnected on wake. There is no
  pairing code or invite: on each connect the laptop runs `maestro-cli host endpoint --json` over SSH and reaches the
  loopback-only host through an SSH local forward. "Any number of conductors can drive one hosted agent." Settings such
  as model, effort and instructions are shared; per-tab model choices stay private; secret environment variables stay
  local unless sent explicitly. Limits: SSH only, no worktrees for hosted agents, and the queue lives in host memory,
  so a reboot loses waiting messages ([Federation](https://docs.runmaestro.ai/federation)).
- **Who can use a worker:** whoever has the SSH login. No roles or per-person permissions
  ([Federation](https://docs.runmaestro.ai/federation)). A team sharing one VPS is a documented use case
  ([docs/ssh-remote-execution.md](https://github.com/RunMaestro/Maestro/blob/61dcf3f1744dfb06116d212520bb33b882ce134b/docs/ssh-remote-execution.md)).
  Pools of workers and scheduling across hosts are not documented.
- **How the phone reaches the desktop:**
  - The desktop's built-in server listens on `127.0.0.1` while **OFFLINE**. **LIVE** rebinds it to `0.0.0.0` and
    shows a QR code. The token in the URL is the only credential.
  - **Remote Control** adds a Cloudflare quick tunnel, which needs no account.
  - **Stable Link** gives a lasting `https://runmaestro.ai/r/<id>#<token>` address. runmaestro.ai stores only the
    current tunnel address, a write-key hash and a timestamp. The token sits after `#`, so the server never sees it.
  - A user can instead run their own Cloudflare tunnel on their own domain, optionally behind Cloudflare Access or Web
    Login.

  Source: [docs/remote-control.md](https://github.com/RunMaestro/Maestro/blob/61dcf3f1744dfb06116d212520bb33b882ce134b/docs/remote-control.md).
- **What syncs:**
  - Repo and files stay on the remote and are read over SSH.
  - Settings, agents and groups sync through a cloud-drive storage folder (single device at a time).
  - History syncs through `.maestro/history/` files.
  - On hosted agents, settings sync live between host and conductors, with conflict resolution.

  Tunnel and Stable Link settings never leave the machine
  ([docs/configuration.md](https://github.com/RunMaestro/Maestro/blob/61dcf3f1744dfb06116d212520bb33b882ce134b/docs/configuration.md),
  [docs/remote-control.md](https://github.com/RunMaestro/Maestro/blob/61dcf3f1744dfb06116d212520bb33b882ce134b/docs/remote-control.md),
  [Federation](https://docs.runmaestro.ai/federation)).
- **Moving sessions between devices:** **Move to Host** and **Move Back from Host** (`maestro-cli lift` / `unlift`);
  the move back is refused while a turn runs or messages are queued ([Federation](https://docs.runmaestro.ai/federation)).
  Within one machine, agents move between windows without restarting
  ([docs/multi-window.md](https://github.com/RunMaestro/Maestro/blob/61dcf3f1744dfb06116d212520bb33b882ce134b/docs/multi-window.md)).
- **Billing or quotas:** no paid plan. Spend limits exist only as Cue safety presets (round 1). Cloud sandboxes and
  containers are not documented.
- **Self-hosting:** everything is self-hosted. The only Maestro-run service is the optional Stable Link redirector
  ([docs/remote-control.md](https://github.com/RunMaestro/Maestro/blob/61dcf3f1744dfb06116d212520bb33b882ce134b/docs/remote-control.md)).

## Upstream docs copied

None: AGPL-3.0. The main sources are linked above: `docs/ssh-remote-execution.md`, `docs/remote-control.md`,
`docs/history.md`, `docs/git-worktrees.md`, `docs/configuration.md`, `docs/concerto.md`, `docs/diff-review.md`,
`docs/file-review.md`, `docs/context-management.md`, `docs/symphony.md` and the docs-site Federation page.
