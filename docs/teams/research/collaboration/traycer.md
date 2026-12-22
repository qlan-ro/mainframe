# Traycer: teams, collaboration, projects, artifacts and remote workers

Traycer is a desktop app (macOS, Linux, Windows, plus iPhone and Android) that runs Claude Code, Codex, OpenCode,
Cursor and other coding agents inside a shared **Task**. The client is MIT licensed; the sync service, relay and cloud
sandboxes are Traycer's hosted service and are not in the repository. Repo pinned at `0cc6abf`. Round 1 (bots):
[../traycer.md](../traycer.md).

Docs live in the repo under `mintlify/` and are served at [docs.traycer.ai](https://docs.traycer.ai/). Links below
point at the pinned commit. The retired IDE extension's docs (`mintlify/extension/`) describe an older product and are
used only where noted.

## Teams, spaces and workspaces

See [upstream/traycer/teams.md](../upstream/traycer/teams.md) and [upstream/traycer/sharing.md](../upstream/traycer/sharing.md).

- Two units. A **Task** is the shared unit of work; a **team** is a billing and membership unit that can be granted
  access to Tasks ([teams.mdx](https://github.com/traycerai/traycer/blob/0cc6abf777047d8bc44e54db0735c4614577c991/mintlify/account/teams.mdx)).
- Task roles: **Owner** (creator, not transferable from the panel) and **Editor** (everyone else). Any Editor can
  invite people by email or GitHub handle; only the Owner removes people or shares with a team. Removing someone closes
  their open sessions on the Task at once. There is no link sharing
  ([sharing.mdx](https://github.com/traycerai/traycer/blob/0cc6abf777047d8bc44e54db0735c4614577c991/mintlify/panels/sharing.mdx)).
- Team roles: **Admin** and **Member**. Only admins invite, subscribe and remove; the last admin can't be removed;
  there is no Leave button. Teams are managed in the web dashboard, not the app
  ([teams.mdx](https://github.com/traycerai/traycer/blob/0cc6abf777047d8bc44e54db0735c4614577c991/mintlify/account/teams.mdx)).
- Sharing a Task with a team makes every team member an Editor and needs the paid **Sync** plan ($20/user/month);
  inviting individuals works on Free. A seat is billed when the invite is sent
  ([pricing.mdx](https://github.com/traycerai/traycer/blob/0cc6abf777047d8bc44e54db0735c4614577c991/mintlify/account/pricing.mdx),
  [teams.mdx](https://github.com/traycerai/traycer/blob/0cc6abf777047d8bc44e54db0735c4614577c991/mintlify/account/teams.mdx)).
- A team has one credit pool for Traycer-provider inference, with per-member monthly bundle limits. Prompt text is
  hidden in usage logs for team-billed usage ([teams.mdx](https://github.com/traycerai/traycer/blob/0cc6abf777047d8bc44e54db0735c4614577c991/mintlify/account/teams.mdx)).
- Sign-in: GitHub, Google, Apple or an email code, approved in the browser with a matching code (device-code flow).
  No SSO or SAML ([sign-in.mdx](https://github.com/traycerai/traycer/blob/0cc6abf777047d8bc44e54db0735c4614577c991/mintlify/account/sign-in.mdx),
  [teams.mdx FAQ](https://github.com/traycerai/traycer/blob/0cc6abf777047d8bc44e54db0735c4614577c991/mintlify/account/teams.mdx)).
- **Sessions** in Settings lists every signed-in browser, app, CLI, phone and host, with **Sign out** and **Sign out
  everywhere** behind an emailed code ([account.mdx](https://github.com/traycerai/traycer/blob/0cc6abf777047d8bc44e54db0735c4614577c991/mintlify/settings/account.mdx)).
- Hosting: hosts run on the user's machines; Task data syncs through Traycer's cloud, which is required for sharing.
  Self-hosting the cloud: not documented.

## Collaborative work

- **Agents are private by default.** **Share my agents** is one switch per person per Task: it shares all of that
  person's current and future agents. Collaborators can view and clone a shared agent but "can never act in it"
  ([sharing.mdx](https://github.com/traycerai/traycer/blob/0cc6abf777047d8bc44e54db0735c4614577c991/mintlify/panels/sharing.mdx)).
  Bot threads can also be set **Share with task** or **Make private** one by one ([round 1](../traycer.md)).
- A collaborator's agent always opens from its last **published copy** in the cloud, read-only, because it runs on the
  owner's machine ([sync-and-offline.mdx](https://github.com/traycerai/traycer/blob/0cc6abf777047d8bc44e54db0735c4614577c991/mintlify/concepts/sync-and-offline.mdx)).
- Agent-to-agent rules separate **reference** (any agent in the Task), **transcript** (own agents; a collaborator's
  read-only while shared) and **receive messages** (own agents only). A message to another user's agent is rejected
  ([agent-to-agent.mdx](https://github.com/traycerai/traycer/blob/0cc6abf777047d8bc44e54db0735c4614577c991/mintlify/concepts/agent-to-agent.mdx)).
- Hand-off between people: clone or fork a shared agent into your own. A fork on another host gets a transcript copy;
  folders and uncommitted changes stay on the original machine
  ([agents.mdx Forking](https://github.com/traycerai/traycer/blob/0cc6abf777047d8bc44e54db0735c4614577c991/mintlify/panels/agents.mdx)).
- Artifacts are co-edited live: "everyone with the Task open sees them live. Collaborators' cursors appear in the text"
  ([editing.mdx](https://github.com/traycerai/traycer/blob/0cc6abf777047d8bc44e54db0735c4614577c991/mintlify/panels/artifacts/editing.mdx)).
- Comments: anchored threads on document text, HTML elements or canvas points; **@** mentions notify a collaborator;
  anyone with access can resolve, reopen or delete a thread; only the author edits a comment. Threads are mirrored to
  `<artifact>/.comments/<thread-id>.md`; agents can change only the `status:` line, so they resolve but cannot reply
  ([comments.mdx](https://github.com/traycerai/traycer/blob/0cc6abf777047d8bc44e54db0735c4614577c991/mintlify/panels/comments.mdx)).
- Reviews: **Review** artifacts hold findings; the **Pull Requests** panel shows CI and reviews and sends feedback to
  an agent ([artifacts.mdx](https://github.com/traycerai/traycer/blob/0cc6abf777047d8bc44e54db0735c4614577c991/mintlify/panels/artifacts.mdx),
  [pull-requests.mdx](https://github.com/traycerai/traycer/blob/0cc6abf777047d8bc44e54db0735c4614577c991/mintlify/panels/pull-requests.mdx)).
- Assignment: tickets have status (Todo, In Progress, Done) but the desktop docs describe no assignee. Ticket
  assignment and presence indicators are documented only for the retired extension's Epic Mode
  ([extension collaboration.mdx](https://github.com/traycerai/traycer/blob/0cc6abf777047d8bc44e54db0735c4614577c991/mintlify/extension/tasks/collaboration.mdx)),
  though the README still lists ticket assignment ([README](https://github.com/traycerai/traycer/blob/0cc6abf777047d8bc44e54db0735c4614577c991/README.md)).
- Notifications: four severities (Needs action, Failure, Done, Info) per host, gathered from all of your hosts through
  the cloud feed, with OS and phone push
  ([notifications.mdx](https://github.com/traycerai/traycer/blob/0cc6abf777047d8bc44e54db0735c4614577c991/mintlify/concepts/notifications.mdx)).
- Read state for artifacts is per device, so each collaborator and device has its own unread bars
  ([artifacts.mdx](https://github.com/traycerai/traycer/blob/0cc6abf777047d8bc44e54db0735c4614577c991/mintlify/panels/artifacts.mdx)).
- Conflicts and offline: see [upstream/traycer/sync-and-offline.md](../upstream/traycer/sync-and-offline.md). A
  per-change indicator reports **Change replaced** when a newer change from another device wins, and closing a tab with
  changes the host hasn't received asks first. When the cloud is unreachable, the host holds changes until it
  reconnects ([sync-and-offline.mdx](https://github.com/traycerai/traycer/blob/0cc6abf777047d8bc44e54db0735c4614577c991/mintlify/concepts/sync-and-offline.mdx)).
- General chat between people: not documented.

## Projects

See [upstream/traycer/tasks-and-workspace-folders.md](../upstream/traycer/tasks-and-workspace-folders.md).

- There is no project above the Task. A **Task** is "the top-level container for a piece of work": agents, panels,
  artifacts, terminals, browser tabs, files, git diff and pull requests
  ([tasks-and-workspace-folders.mdx](https://github.com/traycerai/traycer/blob/0cc6abf777047d8bc44e54db0735c4614577c991/mintlify/concepts/tasks-and-workspace-folders.mdx)).
- A Task attaches zero or more **workspace folders**; each folder picks its own run location: **Local**, **New
  worktree** or **Existing worktree**. Non-git folders run Local only
  ([worktrees.mdx](https://github.com/traycerai/traycer/blob/0cc6abf777047d8bc44e54db0735c4614577c991/mintlify/concepts/worktrees.mdx)).
  `traycer task create` without `--workspace` gives an agent with no folder
  ([commands.mdx](https://github.com/traycerai/traycer/blob/0cc6abf777047d8bc44e54db0735c4614577c991/mintlify/cli/commands.mdx)).
- Per-repo settings live in the repository, not the Task: `.traycer/environment.json` (worktree setup and teardown
  scripts, branch prefix; "commit the environment file to share these scripts"), `.traycer/agent-selection-guide.md`
  and `.traycer/auto-policy.md`
  ([scripts.mdx](https://github.com/traycerai/traycer/blob/0cc6abf777047d8bc44e54db0735c4614577c991/mintlify/concepts/worktrees/scripts.mdx),
  [agents.mdx settings](https://github.com/traycerai/traycer/blob/0cc6abf777047d8bc44e54db0735c4614577c991/mintlify/settings/agents.mdx),
  [permissions.mdx](https://github.com/traycerai/traycer/blob/0cc6abf777047d8bc44e54db0735c4614577c991/mintlify/settings/permissions.mdx)).
- Skills are scoped Global or per workspace, and a skill can be **Personal** (every provider on all your hosts) or
  your **team's** ("every provider on every member's hosts")
  ([skills.mdx](https://github.com/traycerai/traycer/blob/0cc6abf777047d8bc44e54db0735c4614577c991/mintlify/settings/providers/skills.mdx)).
- Organisation of many Tasks: **History** (⌘Y) with labels, pins, and filters for Mine/Shared, repository, host and
  workspace; search covers Task titles, branches, PR numbers and message text on a connected computer
  ([history.mdx](https://github.com/traycerai/traycer/blob/0cc6abf777047d8bc44e54db0735c4614577c991/mintlify/concepts/history.mdx)).
- Task knowledge is held in artifacts (specs, decisions). A Task-level instructions file or memory store: not
  documented. Project home or overview screen: not documented; a Task opens on its panels.

## Artifacts

See [upstream/traycer/artifacts.md](../upstream/traycer/artifacts.md),
[upstream/traycer/comments.md](../upstream/traycer/comments.md) and
[upstream/traycer/artifact-workflow.md](../upstream/traycer/artifact-workflow.md).

- Types: **Spec**, **Ticket**, **Story**, **Review** (Markdown with frontmatter), **HTML** (folder with `index.html`),
  **Canvas** (`canvas.json` plus board HTML) and **File** (PDF, Word, images). Tickets and stories carry status.
  Artifacts nest in a tree ([artifacts.mdx](https://github.com/traycerai/traycer/blob/0cc6abf777047d8bc44e54db0735c4614577c991/mintlify/panels/artifacts.mdx)).
- Storage: `~/.traycer/epics/<task-id>/artifacts/` on each host. Agents create an artifact by writing a new folder
  with `index.md`. Artifacts sync with the Task, so collaborators see them without access to the repository. A host's
  copy is current only while the Task is open there or one of its agents works in it
  ([artifacts.mdx](https://github.com/traycerai/traycer/blob/0cc6abf777047d8bc44e54db0735c4614577c991/mintlify/panels/artifacts.mdx)).
- No draft/publish split: edits save as you type and are live for everyone in the Task
  ([editing.mdx](https://github.com/traycerai/traycer/blob/0cc6abf777047d8bc44e54db0735c4614577c991/mintlify/panels/artifacts/editing.mdx)).
  Every artifact in a Task is visible to everyone with access; per-artifact privacy: not documented.
- Version history (Markdown): versions saved on every edit, labelled **Agent edit** (linked to its conversation),
  **Several agents**, **Your edit**, **External edit**, **Restored version**, **Deleted**. Restore creates a new
  version; deleted artifacts can be restored one at a time. Retention is set per host (default 30 days, 200 versions,
  8 MB). Viewing is open to all; restoring needs Editor or Owner
  ([version-history.mdx](https://github.com/traycerai/traycer/blob/0cc6abf777047d8bc44e54db0735c4614577c991/mintlify/panels/artifacts/version-history.mdx)).
- HTML artifacts have a version picker and **Download ZIP**; comments only on **Latest**; page content is sandboxed
  from files and the signed-in session ([html.mdx](https://github.com/traycerai/traycer/blob/0cc6abf777047d8bc44e54db0735c4614577c991/mintlify/panels/artifacts/html.mdx)).
- Export: Markdown or PDF for documents, downloads for HTML and files
  ([export.mdx](https://github.com/traycerai/traycer/blob/0cc6abf777047d8bc44e54db0735c4614577c991/mintlify/panels/artifacts/export.mdx)).
  Public publishing or a share link: not documented (no link sharing at all).
- Agents reference artifacts with **@**; **Send to** quotes a passage or HTML element into a bot's draft
  ([artifacts.mdx](https://github.com/traycerai/traycer/blob/0cc6abf777047d8bc44e54db0735c4614577c991/mintlify/panels/artifacts.mdx),
  [comments.mdx](https://github.com/traycerai/traycer/blob/0cc6abf777047d8bc44e54db0735c4614577c991/mintlify/panels/comments.mdx)).

## Remote workers and shared cloud

See [upstream/traycer/hosts.md](../upstream/traycer/hosts.md),
[upstream/traycer/remote-hosts.md](../upstream/traycer/remote-hosts.md) and
[upstream/traycer/sync-and-offline.md](../upstream/traycer/sync-and-offline.md).

- A **host** is the Traycer process on one machine; it owns folders, terminals, git state, agents, provider setup,
  browser sessions and port forwards. The app connects to the local host, else another online host of yours, else
  **Traycer Cloud** ([hosts.mdx](https://github.com/traycerai/traycer/blob/0cc6abf777047d8bc44e54db0735c4614577c991/mintlify/concepts/hosts.mdx)).
- Adding a personal remote host: on the other machine run `npm install -g @traycerai/cli` (or Homebrew),
  `traycer login` (device code approved from any device) and `traycer host ensure`, which installs, registers and
  starts the host (systemd user service on Linux). The app shows **Host connected** when it joins the account.
  **Remove from account** uninstalls nothing
  ([remote-hosts.mdx](https://github.com/traycerai/traycer/blob/0cc6abf777047d8bc44e54db0735c4614577c991/mintlify/concepts/hosts/remote-hosts.mdx)).
- **Team computers**: `traycer host install --team <slug>`, signed in as a team admin or editor; or, for an unattended
  machine, an install token from **Settings → Environment → team → Members → Computers**, single use, valid one hour.
  "The team can run agents and read or change files on the computer"
  ([commands.mdx](https://github.com/traycerai/traycer/blob/0cc6abf777047d8bc44e54db0735c4614577c991/mintlify/cli/commands.mdx)).
- **Cloud sandboxes**: paid per hour from credits. The composer offers **New Personal sandbox** when no computer is
  online, and the sandbox bills "while awake, even if you never send the draft"
  ([hosts.mdx](https://github.com/traycerai/traycer/blob/0cc6abf777047d8bc44e54db0735c4614577c991/mintlify/concepts/hosts.mdx)).
  `traycer task create --sandbox --team <slug>` makes a team sandbox that the team pays for; a Task on a team computer
  or sandbox "belongs to that team and its first message is billed to the team"; resting sandboxes wake on use
  ([commands.mdx](https://github.com/traycerai/traycer/blob/0cc6abf777047d8bc44e54db0735c4614577c991/mintlify/cli/commands.mdx)).
  Sandbox sizes and provider: not documented in the docs.
- How the UI reaches hosts: through Traycer's relay. Per the transport contract, client-to-host traffic is end-to-end
  encrypted (Noise NK, host authenticated by a public key published in the host registry), so the relay sees only
  ciphertext ([REMOTE-TRANSPORT.md](https://github.com/traycerai/traycer/blob/0cc6abf777047d8bc44e54db0735c4614577c991/clients/shared/host-client/REMOTE-TRANSPORT.md),
  [mobile-app.mdx](https://github.com/traycerai/traycer/blob/0cc6abf777047d8bc44e54db0735c4614577c991/mintlify/account/mobile-app.mdx)).
  Agents can forward a host port to another machine and the listening side tries the same port number first
  ([port-forwarding.mdx](https://github.com/traycerai/traycer/blob/0cc6abf777047d8bc44e54db0735c4614577c991/mintlify/concepts/hosts/port-forwarding.mdx)).
- Mobile: no host of its own; paired from the desktop by QR or typed code plus a two-digit match approved on the
  desktop; codes expire after about a minute; `traycer link-phone` does the same from a terminal
  ([mobile-app.mdx](https://github.com/traycerai/traycer/blob/0cc6abf777047d8bc44e54db0735c4614577c991/mintlify/account/mobile-app.mdx)).
- What syncs: Tasks, their history, artifacts and comment threads go to the cloud. Live work (agents, terminals,
  files, diffs) stays bound to the host that started it; the repository is not synced, so the code must already be
  checked out on the remote machine
  ([hosts.mdx](https://github.com/traycerai/traycer/blob/0cc6abf777047d8bc44e54db0735c4614577c991/mintlify/concepts/hosts.mdx),
  [work-across-machines.mdx](https://github.com/traycerai/traycer/blob/0cc6abf777047d8bc44e54db0735c4614577c991/mintlify/guides/work-across-machines.mdx)).
  Secrets: provider keys are per host in Settings › Providers
  ([commands.mdx](https://github.com/traycerai/traycer/blob/0cc6abf777047d8bc44e54db0735c4614577c991/mintlify/cli/commands.mdx)).
- Moving between devices: follow an agent live from any device while its host is reachable. When the host is
  offline, the agent opens read-only from its cloud **published copy**, and **Clone** continues it as a new agent on
  a connected computer; files and uncommitted changes stay on the offline machine
  ([sync-and-offline.mdx](https://github.com/traycerai/traycer/blob/0cc6abf777047d8bc44e54db0735c4614577c991/mintlify/concepts/sync-and-offline.mdx)).
- Cross-host agent messages go through the cloud, return **queued**, and expire as **Not delivered** after 24 hours
  if the receiving host doesn't collect them
  ([agent-to-agent.mdx](https://github.com/traycerai/traycer/blob/0cc6abf777047d8bc44e54db0735c4614577c991/mintlify/concepts/agent-to-agent.mdx)).
- Billing: remote hosts, mobile and sync are free; sandboxes and Traycer-provider inference use credits ($1 each,
  20% markup on upstream model prices); other coding agents bill through their own accounts
  ([pricing.mdx](https://github.com/traycerai/traycer/blob/0cc6abf777047d8bc44e54db0735c4614577c991/mintlify/account/pricing.mdx)).
- Self-hosting the relay, sync service or sandboxes: not documented, and their code is not in the repository.

## Upstream docs copied

All from `mintlify/` at `0cc6abf`, MIT.

- `upstream/traycer/sharing.md` — `mintlify/panels/sharing.mdx`, 77 lines. Teams, collaboration.
- `upstream/traycer/teams.md` — `mintlify/account/teams.mdx`, 84 lines. Teams, billing.
- `upstream/traycer/sync-and-offline.md` — `mintlify/concepts/sync-and-offline.mdx`, 86 lines. Collaboration
  (conflicts, offline), remote workers.
- `upstream/traycer/hosts.md` — `mintlify/concepts/hosts.mdx`, 72 lines. Remote workers.
- `upstream/traycer/remote-hosts.md` — `mintlify/concepts/hosts/remote-hosts.mdx`, 57 lines. Remote workers
  (registration).
- `upstream/traycer/tasks-and-workspace-folders.md` — `mintlify/concepts/tasks-and-workspace-folders.mdx`, 31 lines.
  Projects.
- `upstream/traycer/artifacts.md` — `mintlify/panels/artifacts.mdx`, 208 lines. Artifacts.
- `upstream/traycer/comments.md` — `mintlify/panels/comments.mdx`, 103 lines. Collaboration, artifacts.
- `upstream/traycer/artifact-workflow.md` — `mintlify/concepts/artifact-workflow.mdx`, 116 lines. Artifacts, agent
  teams (summarized in round 1).
- `upstream/traycer/agent-to-agent.md` — `mintlify/concepts/agent-to-agent.mdx`, 159 lines. Agent teams (round 1),
  collaboration and remote (cross-host messaging, transcript access).
- `upstream/traycer/agents.md` — `mintlify/panels/agents.mdx`, 241 lines. Bots and agents (round 1), forking.

Not copied: version history, mobile app, CLI commands and the work-across-machines guide (summarized above; the guide
repeats remote-hosts.md), settings pages, and the retired extension's collaboration doc.
