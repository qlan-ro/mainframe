# OpenChamber: teams, collaboration, projects, artifacts and remote workers

OpenChamber is a desktop, web, VS Code and phone interface around the OpenCode agent, MIT licensed. Each install runs
its own OpenChamber server on the person's computer. Other computers and phones connect to it directly, over SSH, over a
tunnel, or through OpenChamber's end-to-end encrypted relay. Repo pinned at `513d20e`. Round 1 (leads, pools, workflows):
[../openchamber.md](../openchamber.md).

## Teams, spaces and workspaces

- **No team, workspace or role model.** The unit is one person's server and the devices and machines they connect to it.
  Access is per device: a UI password, passkeys tied to that password, and per-device tokens from single-use pairing
  links or QR codes ([security.mdx](https://github.com/openchamber/openchamber/blob/513d20ed58be06d5ad89b11576395fa4c3596a65/packages/docs/content/docs/security.mdx),
  [connect-devices.mdx](https://github.com/openchamber/openchamber/blob/513d20ed58be06d5ad89b11576395fa4c3596a65/packages/docs/content/docs/connect-devices.mdx)). **Who can use this computer** lists every
  granted connection, with **Revoke** on each ([remote-instances.mdx](https://github.com/openchamber/openchamber/blob/513d20ed58be06d5ad89b11576395fa4c3596a65/packages/docs/content/docs/remote-instances.mdx)).
- **OpenChamber accounts exist in code but are not launched.** `ACCOUNTS_LAUNCHED` is `false`. With no account API set,
  the status is `not_launched` and every account action answers 404
  ([openchamber-account doc](https://github.com/openchamber/openchamber/blob/513d20ed58be06d5ad89b11576395fa4c3596a65/packages/web/server/lib/openchamber-account/DOCUMENTATION.md)). The account is personal:
  it enrols the person's devices into an end-to-end encrypted keyring and syncs their settings across them
  ([account-core doc](https://github.com/openchamber/openchamber/blob/513d20ed58be06d5ad89b11576395fa4c3596a65/packages/account-core/DOCUMENTATION.md),
  [account-sync doc](https://github.com/openchamber/openchamber/blob/513d20ed58be06d5ad89b11576395fa4c3596a65/packages/web/server/lib/account-sync/DOCUMENTATION.md)).
- **Teams are planned, not built.** Account-to-account page delivery says "recipients must be on the same team, with
  cross-team delivery possible only when org policy allows it. Until teams exist, the staging allow-list is the team and
  production refuses all account delivery" ([share-pages doc](https://github.com/openchamber/openchamber/blob/513d20ed58be06d5ad89b11576395fa4c3596a65/packages/web/server/lib/share-pages/DOCUMENTATION.md)).
  The head format already carries an org admin key (`orgEncPub`) ([account-core doc](https://github.com/openchamber/openchamber/blob/513d20ed58be06d5ad89b11576395fa4c3596a65/packages/account-core/DOCUMENTATION.md)).
- **Organization control is a policy file.** Enterprise mode, set by a policy file or an environment variable, limits
  conversation content to the configured OpenCode providers. It turns off public tunnels, keeps the relay to a pinned
  self-hosted endpoint, refuses new provider keys and shows "Managed by <organization>" in Settings
  ([security.mdx](https://github.com/openchamber/openchamber/blob/513d20ed58be06d5ad89b11576395fa4c3596a65/packages/docs/content/docs/security.mdx),
  [enterprise-boundary skill](https://github.com/openchamber/openchamber/blob/513d20ed58be06d5ad89b11576395fa4c3596a65/.agents/skills/enterprise-boundary/SKILL.md)).

## Collaborative work

- **No shared sessions, live viewing, presence or hand-off between people.** Not documented anywhere in the docs site
  or the module docs.
- **Agent pages to a teammate.** An agent can send a rendered page (chart, mockup, form) to named people. Each person
  gets their own link and PIN, which the user forwards by hand. They answer in a browser without OpenChamber, and the
  answer comes back into the session that asked, with a notification. One answer per person, final. Links last two
  working days. Anyone with the link and the PIN can answer. The relay keeps only ciphertext and deletes it once the
  answer arrives. See [upstream/openchamber/agent-pages.md](../upstream/openchamber/agent-pages.md).
- **Receiving a page.** A pasted share link becomes a chip with a PIN field. The person's own agent can read the page,
  marked as another person's content, and suggest an answer; only the person sends it
  ([agent-pages](../upstream/openchamber/agent-pages.md)).
- **Sharing through Git.** Project actions, worktree setup commands, draft starters and plans can move into
  `.openchamber/project.json` or the repo's plans folder, so teammates who pull get them. Notes and todos can live in
  `.openchamber/notes-todos.json`. Scheduled tasks never go into the repo. See
  [upstream/openchamber/repository-config.md](../upstream/openchamber/repository-config.md).
- **Comments and review** are the person's own: file and diff comments become composer context for their agent
  ([comments doc](https://github.com/openchamber/openchamber/blob/513d20ed58be06d5ad89b11576395fa4c3596a65/packages/ui/src/components/comments/DOCUMENTATION.md)).
- **Conflicts.** Account sync never deletes on absence, holds a conflict until the person resolves it, and pauses large
  delete sets for confirmation ([account-sync doc](https://github.com/openchamber/openchamber/blob/513d20ed58be06d5ad89b11576395fa4c3596a65/packages/web/server/lib/account-sync/DOCUMENTATION.md)). Project
  knowledge refuses an agent's whole-note replace when the text changed since it read it
  ([notes-todos-plans](../upstream/openchamber/notes-todos-plans.md)).
- **Notifications** go to the person's own devices, including phone push through the relay
  ([connect-devices.mdx](https://github.com/openchamber/openchamber/blob/513d20ed58be06d5ad89b11576395fa4c3596a65/packages/docs/content/docs/connect-devices.mdx)).

## Projects

- **A project is a folder on the computer**, usually one codebase. Switching projects switches sessions, Git and
  notes. Name, color and icon are per project, and so is an environment command such as `direnv export json`. That
  command is never read from the repo. See [upstream/openchamber/projects.md](../upstream/openchamber/projects.md).
- **Session folders** belong to the project root or one worktree. They are stored on the server, so every device on
  that server sees the same ones ([projects](../upstream/openchamber/projects.md)).
- **Project knowledge**: notes, a todo list with dependencies, plans and optional agent memory ("About you" across
  projects, plus per project). They belong to the project, not a session, and agents edit them through a tool. Pinning
  a note or plan adds it to one session's context. See
  [upstream/openchamber/notes-todos-plans.md](../upstream/openchamber/notes-todos-plans.md).
- **Worktree sessions** give a session its own branch and folder. Setup and teardown commands come from personal
  settings or the repo file ([worktrees.mdx](https://github.com/openchamber/openchamber/blob/513d20ed58be06d5ad89b11576395fa4c3596a65/packages/docs/content/docs/worktrees.mdx)).
- **Chats** are sessions without a project, in a managed folder
  ([chats.mdx](https://github.com/openchamber/openchamber/blob/513d20ed58be06d5ad89b11576395fa4c3596a65/packages/docs/content/docs/chats.mdx)).
- **Home screens.** **In work** in the sidebar lists unfinished works across projects
  ([sessions-in-work.mdx](https://github.com/openchamber/openchamber/blob/513d20ed58be06d5ad89b11576395fa4c3596a65/packages/docs/content/docs/sessions-in-work.mdx)). A cross-project Overview page (what waits
  on me, running, done, cleanup) ships dark behind `OPENCHAMBER_OVERVIEW_ENABLED`. Its ADR rules out a kanban board
  ([overview ADR](https://github.com/openchamber/openchamber/blob/513d20ed58be06d5ad89b11576395fa4c3596a65/packages/ui/src/components/overview/ADR.md)).
- Multiple repos per project: not documented.

## Artifacts

- **Agent pages** are the closest thing. Self-contained HTML rendered in a sandboxed frame in the chat, with **Open full
  screen** and **Download as HTML**. They can be shared read-only or as questionnaires
  ([agent-pages](../upstream/openchamber/agent-pages.md)). Shared groups are stored as
  `<dataDir>/share-pages/<groupId>.json` and `.html`. Kinds: page, questionnaire, message and plan
  ([share-pages doc](https://github.com/openchamber/openchamber/blob/513d20ed58be06d5ad89b11576395fa4c3596a65/packages/web/server/lib/share-pages/DOCUMENTATION.md)).
- **Plans** are Markdown files, personal or in the repo's plans folder. Agents write them and the person comments on
  lines ([notes-todos-plans](../upstream/openchamber/notes-todos-plans.md)).
- **Previews**: a built-in browser opens dev servers, including ones on another machine or inside a space, and supports
  page annotation ([preview.mdx](https://github.com/openchamber/openchamber/blob/513d20ed58be06d5ad89b11576395fa4c3596a65/packages/docs/content/docs/preview.mdx)).
- Versioning, publishing to a shared library, and an artifact store: not documented.

## Remote workers and shared cloud

- **Machines.** Another computer running OpenChamber is added from **Settings → Machines** by a single-use pairing
  link, an address with a password or token, or SSH (with an optional install of OpenChamber there). Its sessions then
  open in the current window. See
  [upstream/openchamber/remote-instances.md](../upstream/openchamber/remote-instances.md).
- **Who can use a machine.** One person: the machine owner grants and revokes each connection. **Agents can use this
  machine** and **Send work here when it has room**, with **Agents at once** as a cap, let agents and workflows place
  sessions there. **Auto machine selection** picks the eligible machine with the most free slots
  ([agent-control-tool.mdx](https://github.com/openchamber/openchamber/blob/513d20ed58be06d5ad89b11576395fa4c3596a65/packages/docs/content/docs/agent-control-tool.mdx)).
- **Preparing a project there.** **Use on a machine…** reuses or clones the repo with the machine's own Git
  credentials. Picked gitignored files (such as `.env`) are sealed to the machine's key and sent over HTTPS, SSH or the
  relay, never plain HTTP. The cap is 100 files and 8 MB. **Keep it up to date** fetches regularly, and each new session
  gets a fresh worktree ([projects-on-machines.mdx](https://github.com/openchamber/openchamber/blob/513d20ed58be06d5ad89b11576395fa4c3596a65/packages/docs/content/docs/projects-on-machines.mdx),
  [machine-work doc](https://github.com/openchamber/openchamber/blob/513d20ed58be06d5ad89b11576395fa4c3596a65/packages/web/server/lib/machine-work/DOCUMENTATION.md)).
- **Moving a session.** An idle session moves with its conversation, tracked changes and (over a private route)
  untracked files. It gets a new id on the destination, and old links redirect there. Busy sessions, queues and pending
  shared pages block the move. See
  [upstream/openchamber/move-session-to-machine.md](../upstream/openchamber/move-session-to-machine.md) and the
  [machine-work doc](https://github.com/openchamber/openchamber/blob/513d20ed58be06d5ad89b11576395fa4c3596a65/packages/web/server/lib/machine-work/DOCUMENTATION.md).
- **How the UI reaches them.** Direct address, SSH (`ssh -W` to the machine's port), or a relay tunnel opened on use
  ([nodes doc](https://github.com/openchamber/openchamber/blob/513d20ed58be06d5ad89b11576395fa4c3596a65/packages/web/server/lib/nodes/DOCUMENTATION.md)). The Private Relay is an outbound connection from the
  server. Device and server agree keys end to end, the relay holds no keys, and it starts and stops with relay-paired
  devices. See [upstream/openchamber/private-relay.md](../upstream/openchamber/private-relay.md). Public URLs use
  Cloudflare, ngrok or Tailscale tunnels ([tunnels.mdx](https://github.com/openchamber/openchamber/blob/513d20ed58be06d5ad89b11576395fa4c3596a65/packages/docs/content/docs/tunnels.mdx)).
- **Isolated spaces (containers).** Off by default. A space is a Docker container with a copy of the code and a
  separate gatekeeper container as its only way out. It runs on local Docker or on Docker on another machine over SSH.
  Grants for model keys and logins stay in the gatekeeper, and the network is an allowlist or open on port 443 only.
  Work comes back as a branch or as uncommitted changes. A space keeps running when OpenChamber closes and stops after
  idle hours. See [upstream/openchamber/spaces-DOCUMENTATION.md](../upstream/openchamber/spaces-DOCUMENTATION.md).
- **Offline.** An offline machine's sessions show as last seen and can't be continued until it reconnects
  ([sidebar.mdx](https://github.com/openchamber/openchamber/blob/513d20ed58be06d5ad89b11576395fa4c3596a65/packages/docs/content/docs/sidebar.mdx)). An offline Docker-over-SSH machine keeps its spaces listed
  as `unreachable` ([spaces doc](../upstream/openchamber/spaces-DOCUMENTATION.md)).
- **What syncs across a person's devices (account, unlaunched).** Themes, prompts, snippets, agents, commands, skills,
  plugins, MCP and OpenCode config, sign-ins, memory, notes, todos, plans, scheduled tasks, extensions, session folders,
  drafts and profile. Secrets and SSH keys sync only when policy allows. Transcripts are not a sync kind
  ([account-sync doc](https://github.com/openchamber/openchamber/blob/513d20ed58be06d5ad89b11576395fa4c3596a65/packages/web/server/lib/account-sync/DOCUMENTATION.md)).
- **Shared cloud, team worker pools, billing:** none. Self-hosting is the default; enterprises can pin their own relay
  ([security.mdx](https://github.com/openchamber/openchamber/blob/513d20ed58be06d5ad89b11576395fa4c3596a65/packages/docs/content/docs/security.mdx)).

## Upstream docs copied

- `upstream/openchamber/projects.md`: `packages/docs/content/docs/projects.mdx`, 61 lines. Projects.
- `upstream/openchamber/notes-todos-plans.md`: `packages/docs/content/docs/notes-todos-plans.mdx`, 73 lines. Projects
  (knowledge, memory), artifacts (plans).
- `upstream/openchamber/repository-config.md`: `packages/docs/content/docs/repository-config.mdx`, 106 lines. Projects,
  collaboration through Git.
- `upstream/openchamber/remote-instances.md`: `packages/docs/content/docs/remote-instances.mdx`, 49 lines. Remote
  workers, access.
- `upstream/openchamber/move-session-to-machine.md`: `packages/docs/content/docs/move-session-to-machine.mdx`, 17 lines.
  Remote workers, hand-off between devices.
- `upstream/openchamber/private-relay.md`: `packages/docs/content/docs/private-relay.mdx`, 46 lines. Remote workers
  (relay).
- `upstream/openchamber/agent-pages.md`: `packages/docs/content/docs/agent-pages.mdx`, 85 lines. Collaboration,
  artifacts.
- `upstream/openchamber/leads.md`: `packages/docs/content/docs/leads.mdx`, 79 lines. Bot doc summarized in round 1.
- `upstream/openchamber/spaces-DOCUMENTATION.md`: `packages/web/server/lib/spaces/DOCUMENTATION.md`, 1,588 lines.
  Remote workers (containers locally or over SSH). Parent folder prefixed because the basename alone says nothing.
