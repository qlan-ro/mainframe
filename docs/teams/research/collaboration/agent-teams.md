# Agent Teams (777genius): teams, collaboration, projects, artifacts and remote workers

Agent Teams AI is a free Electron desktop app that runs teams of coding agents (a lead plus teammates) on Claude Code,
Codex, OpenCode and other runtimes. Licence AGPL-3.0, so nothing here is copied. It is single-user and local-first,
with an optional standalone HTTP server and Docker image; there is no Agent Teams cloud. Repo pinned at `7e6a60e`.
Round 1 (bots) is in [../agent-teams.md](../agent-teams.md).

Sources: [README](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/README.md),
the product docs in [landing/product-docs](https://github.com/777genius/agent-teams-ai/tree/7e6a60ebc334b7d076d36758075f496e87bb89d6/landing/product-docs)
(published at docs.agentteams.live), design notes in
[docs/team-management](https://github.com/777genius/agent-teams-ai/tree/7e6a60ebc334b7d076d36758075f496e87bb89d6/docs/team-management),
feature READMEs under [src/features](https://github.com/777genius/agent-teams-ai/tree/7e6a60ebc334b7d076d36758075f496e87bb89d6/src/features),
and source where the docs leave gaps.

## Teams, spaces and workspaces

- **The "team" is a team of agents, not people.** A team is "a named group of agents attached to one project path"
  with a lead, teammates, runtime settings, prompts, inboxes, tasks and launch state
  ([concepts](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/landing/product-docs/reference/concepts.md)).
  Teams nest in an **organization** map (`organization`, `container`, `team` units), stored locally in
  `organizations/map.json`; the hierarchy does not restrict which teams can talk
  ([organizations README](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/src/features/organizations/README.md)).
- **Human membership, roles, invitations, permissions between people:** Not documented. Every doc describes one local
  user. The README FAQ says there is no Agent Teams cloud backend
  ([README](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/README.md#L400)).
- **Sign-in:** none for the app. "no signup, API key or credit card needed to get started"
  ([README](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/README.md#L21)).
  Provider auth belongs to each runtime; "Agent Teams orchestrates tasks and messages, but it does not replace
  provider authentication"
  ([concepts](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/landing/product-docs/reference/concepts.md)).
- **Hosting:** desktop app on macOS, Windows, Linux
  ([README](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/README.md#L21)).
  "The desktop app is the main product. The web version is currently in development"
  ([README](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/README.md#L377)).
  A standalone Fastify server serves the UI over HTTP on port 3456, also as a Docker image
  ([Dockerfile](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/docker/Dockerfile),
  [docker-compose.yml](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/docker/docker-compose.yml)).
  An Ideas list, commented out in the README source, calls it a "limited standalone dashboard for local or trusted-network use" that "does not
  provide the full desktop runtime and should not be exposed directly to the internet without authentication and a
  reverse proxy" ([README](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/README.md#L581)).
- **Multi-device:** Not documented. The vision is phone control with voice instructions to the lead
  ([README Vision](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/README.md#L450)).
- **Storage:** team config, inboxes, launch state and kanban under `~/.claude/teams/<team>/`, task JSON under
  `~/.claude/tasks/<team>/`, sessions under `~/.claude/projects/<encoded-project>/`
  ([privacy and local data](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/landing/product-docs/reference/privacy-local-data.md)).
  App config at `~/.claude/agent-teams-config.json`
  ([SECURITY.md](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/.github/SECURITY.md)).

## Collaborative work

Collaboration is between the human and agents, and between agents. No human-to-human features are documented.

- **Human to agents:** direct messages, named group chats, task comments and kanban quick actions; the lead reports
  milestones and blockers ([README](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/README.md#L237),
  [concepts](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/landing/product-docs/reference/concepts.md)).
  Messages are durable local inbox files; delivery depends on the runtime being alive
  ([concepts](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/landing/product-docs/reference/concepts.md)).
- **Review:** the human reviews per task: description, attachments, execution logs, then a **Changes** tab with
  per-file and per-hunk keep or undo, then Approve or a written fix request
  ([review and approve](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/landing/product-docs/guide/review-and-approve.md)).
  Review is "tied to local diffs and task history"
  ([concepts](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/landing/product-docs/reference/concepts.md)).
  The team-level review flow (`agent_approval`, `human_approval`, `lead_then_human`) is in round 1. It belongs to
  the team definition and is copied to the board of every project
  ([per-project launch settings](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/docs/team-management/per-project-launch-settings.md),
  [per-project review flow](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/docs/team-management/per-project-review-flow.md)).
- **Assignment:** tasks have one owner; the lead assigns. Tasks can be grouped into folders by drag and drop and
  opened in separate tabs ([README](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/README.md#L266),
  [task folders](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/src/features/task-folders/README.md)).
- **Attention inbox:** a read-only projection of tasks waiting on the user and unread messages across teams, with
  filters by kind, team, scope and waiting time. It adds no notification delivery or database of its own
  ([user-attention README](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/src/features/user-attention/README.md)).
- **Notifications:** desktop plus Telegram, Discord, Slack, Microsoft Teams, Google Chat or an HTTPS webhook. Outbound
  only, "not two-way messaging"; payloads carry fixed labels and no team content; credentials sit in an encrypted
  vault ([notification-channels README](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/src/features/notification-channels/README.md),
  [notification channels guide](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/landing/product-docs/guide/notification-channels.md)).
- **Conflict handling** is a written policy, not a mechanism: pause one task or name one integration owner when two
  teammates edit the same file; rebase or merge diverged worktree branches manually after review
  ([git and worktree strategy](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/landing/product-docs/guide/git-worktree-strategy.md)).
- **Sharing sessions with people, live viewing by another person, presence, hand-off between people:** Not documented.
- **Offline:** the app is local; only provider calls need the network
  ([privacy and local data](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/landing/product-docs/reference/privacy-local-data.md)).
  The Docker server can run with `--network none`
  ([SECURITY.md](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/.github/SECURITY.md)).

## Projects

- **A project is a local folder path,** usually a Git repo. The app auto-discovers Claude Code projects from
  `~/.claude/` ([README](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/README.md#L508)).
  Create Team picks a project path and can create the folder on an explicit action
  ([project-folder README](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/src/features/project-folder/README.md)).
- **Team definition vs project history.** A team definition can be reused across projects. New teams default to
  `per_project` history, where tasks and conversations stay separate per project; older teams stay `shared`
  ([README](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/README.md#L251),
  [team-project-context README](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/src/features/team-project-context/README.md)).
  Mechanically, each project gets a **project copy** of the team (`ptc-<hex>`, a native team) that holds tasks,
  inboxes, sessions and run identities; the logical team holds only the definition
  ([per-project team editing](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/docs/team-management/per-project-team-editing.md)).
- **What lives where:**
  - Definition (shared across projects): name, description, colour, lead instructions, lead runtime and model,
    authored roster (role, workflow, runtime, MCP policy, isolation), review flow
    ([per-project team editing](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/docs/team-management/per-project-team-editing.md)).
  - Per project: `cwd`, `worktree`, `skipPermissions` and `extraCliArgs`, because "trust is granted per project"
    ([per-project launch settings](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/docs/team-management/per-project-launch-settings.md)).
  - Edits always go to the definition and are projected into stopped copies; editing a copy directly is refused
    ([per-project team editing](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/docs/team-management/per-project-team-editing.md)).
- **Project instructions and knowledge** come from the runtime's own files and MCP scopes; the app adds no project
  knowledge store ([../agent-teams.md](../agent-teams.md), Memory and knowledge). Curating per-agent context
  (files, docs, MCP servers, skills) is in the same commented-out Ideas list
  ([README](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/README.md#L581)).
- **Several teams per project and several projects at once** are supported
  ([README FAQ](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/README.md#L428)).
  Multiple repos in one project: Not documented.
- **Worktrees:** optional git worktree per teammate, chosen at launch
  ([README](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/README.md#L304)).
  The docs limit it to OpenCode members on a Git-tracked project
  ([git and worktree strategy](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/landing/product-docs/guide/git-worktree-strategy.md)).
- **Project screens:** a built-in code editor with Git support that restores open tabs per project (up to 64 tabs,
  32 recent projects) ([editor-tab-sessions README](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/src/features/editor-tab-sessions/README.md)),
  a terminal scoped to team and project, recent tasks across projects, a PR monitor
  ([README](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/README.md#L247)).
  A dedicated project home or overview: Not documented; the kanban is "the primary operating surface"
  ([../agent-teams.md](../agent-teams.md), UI surfaces).

## Artifacts

No "artifact" concept. Outputs are task attachments, code changes in the repo, and chat visualizations.

- **Task attachments:** "Auto-attach, agents read & attach files"
  ([README comparison](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/README.md#L344)).
  When the user sends images to the lead, it creates a task and attaches the files to it
  ([README](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/README.md#L278)).
  Agents attach through MCP tools `task_attach_file` and `task_attach_comment_file`
  ([mcpToolCatalog.js](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/agent-teams-controller/src/mcpToolCatalog.js)).
  Files are stored under the app data folder at `task-attachments/<team>/<task>/<id>--<name>`, 20 MB each
  (from source, [TeamTaskAttachmentStore.ts](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/src/main/services/team/TeamTaskAttachmentStore.ts)).
- **Attachments sent to agents:** originals are immutable and optimized variants are "derived artifacts"; multiple
  images go together or not at all; which file types reach which runtime is gated per runtime and model
  ([agent attachments](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/docs/team-management/agent-attachments.md)).
- **Previews:** read-only PDF, DOCX, XLSX and PPTX up to 20 MiB in the project editor, in a sandboxed iframe; the
  preview never writes the file
  ([document-preview README](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/src/features/document-preview/README.md)).
- **Chat visualizations:** agents can emit OpenUI fences (tables, bar, line and pie charts) and Mermaid in messages,
  rendered in chat with size bounds; "No new message transport, tool provider, actions, or persistence"
  ([chat-visualizations README](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/src/features/chat-visualizations/README.md)).
- **Code output** is reviewed in the task's Changes tab; worktree output is never auto-merged
  ([git and worktree strategy](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/landing/product-docs/guide/git-worktree-strategy.md)).
- **Versioning, publishing, sharing artifacts with people:** Not documented.

## Remote workers and shared cloud

- **Where agents run:** as local processes of the desktop app, on the user's machine
  ([privacy and local data](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/landing/product-docs/reference/privacy-local-data.md)).
  Models can be local or remote: Ollama, LM Studio, llama.cpp or OpenAI-compatible endpoints "on your computer, local
  network or a remote HTTPS server"
  ([README](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/README.md#L250)).
- **SSH (read side only):** Settings > SSH connects to a host (password, key, agent or `~/.ssh/config` alias) and
  switches the app to an SSH **context** that reads the remote `~/.claude/projects/` over SFTP; the local context
  is permanent and contexts switch, not merge
  (from source, [SshConnectionManager.ts](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/src/main/services/infrastructure/SshConnectionManager.ts),
  [ServiceContextRegistry.ts](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/src/main/services/infrastructure/ServiceContextRegistry.ts),
  [SECURITY.md](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/.github/SECURITY.md)).
  Launching teams on a remote machine over SSH ("stream-json protocol over SSH channel, SFTP-based file monitoring")
  is an unchecked item in the commented-out Ideas list
  ([README](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/README.md#L581)).
- **Self-hosted server:** the standalone server or Docker image mounts `~/.claude` read-only and serves the UI over
  HTTP; SSH, the auto-updater and Electron telemetry are off in that mode
  ([docker-compose.yml](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/docker/docker-compose.yml),
  [SECURITY.md](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/.github/SECURITY.md)).
  Authentication: none built in; the README asks for one plus a reverse proxy before internet exposure
  ([README](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/README.md#L581)).
  Local-state APIs accept only exact loopback hosts and origins
  (from source, [localAccess.ts](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/src/main/http/localAccess.ts)).
- **External agents** (a local Claude Code or Codex) reach the running app over a loopback MCP HTTP bridge, on by
  default; "Loopback identity is an expectation contract, not authentication"
  ([external-agent-connection README](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/src/features/external-agent-connection/README.md)).
- **Cloud:** "Launching 24/7 autonomous teams in the cloud (in progress)" is on the roadmap with no design doc
  ([README](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/README.md#L443)).
  A 2026-03 research note picks a transport abstraction (Electron IPC or JSON-RPC over WebSocket) so the same React
  renderer can run against a VPS server that spawns the agents, with JWT or session auth
  ([web deployment research](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/docs/research/web-deployment.md),
  in Russian).
- **Pairing, shared worker pools, team-shared workers, session hand-off between devices, relay or tunnel:** Not
  documented.
- **Billing or quotas:** the app is free; provider usage is billed by the provider. Token and cost budgets are local
  ([../agent-teams.md](../agent-teams.md), Pricing and Autonomy).

## Upstream docs copied

None: AGPL-3.0 ([LICENSE](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/LICENSE)).
Docs on these topics, summarized above:

- [docs/team-management/per-project-team-editing.md](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/docs/team-management/per-project-team-editing.md),
  [per-project-launch-settings.md](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/docs/team-management/per-project-launch-settings.md),
  [per-project-team-targets.md](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/docs/team-management/per-project-team-targets.md),
  [per-project-review-flow.md](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/docs/team-management/per-project-review-flow.md): projects.
- [landing/product-docs/reference/privacy-local-data.md](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/landing/product-docs/reference/privacy-local-data.md): teams (hosting), remote.
- [landing/product-docs/guide/review-and-approve.md](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/landing/product-docs/guide/review-and-approve.md),
  [git-worktree-strategy.md](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/landing/product-docs/guide/git-worktree-strategy.md): collaboration, projects.
- [docs/team-management/agent-attachments.md](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/docs/team-management/agent-attachments.md): artifacts.
- [docs/research/web-deployment.md](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/docs/research/web-deployment.md),
  [.github/SECURITY.md](https://github.com/777genius/agent-teams-ai/blob/7e6a60ebc334b7d076d36758075f496e87bb89d6/.github/SECURITY.md): remote.
