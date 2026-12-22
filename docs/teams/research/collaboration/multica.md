# Multica: teams, collaboration, projects, artifacts and remote workers

Multica is a shared issue board, chat and docs space where coding agents work next to people. It is
source-available under the custom "Multica License" (Apache-2.0 plus hosting and branding conditions; `server/ee/` and
`packages/ee/` have their own terms) ([LICENSE]). It runs as Multica Cloud or a self-hosted Go server with PostgreSQL;
agents always run on computers people connect. Repo pinned at `b9df6eb`. Round 1 (bots): [../multica.md](../multica.md).

Doc links below point to the MDX source of the docs site (`multica.ai/docs/<page>`) at the pinned commit.

## Teams, spaces and workspaces

- **Unit: the workspace.** Members, issues, projects, agents, skills, runtimes and run history belong to one workspace
  and are isolated from every other. A workspace also holds a shared **Context** that every agent in it receives
  ([Workspaces]).
- **One account, many workspaces.** Switching changes only what you view; it moves no data ([Workspaces]). The API
  scopes every query by `workspace_id` and checks membership before a workspace route ([Architecture]).
- **Roles:** `owner`, `admin`, `member`, plus project-scoped **guests**. Owners and admins change settings and invite;
  only owners grant `owner` or delete the workspace; the last owner cannot leave ([Members and roles]).
- **Roles do not open everything.** An owner or admin does not see a private project unless on its member list, and
  cannot run an agent whose Access does not include them ([Members and roles], [Projects]).
- **Guests** read, comment, react and follow issues only in projects shared with them. They cannot create issues, run
  or mention agents, or open Docs ([Members and roles], [Workspace docs]).
- **Invitations:** by email with a role, valid 7 days; the invitee signs in with that email, no prior signup. Owners
  and admins can also create **share links** with a role and an expiry ([Members and roles]).
- **Leaving or removal** deactivates the person's runtimes, archives agents bound to them, cancels their unfinished
  runs, pauses their autopilots and clears Access grants they held on other agents ([Members and roles]).
- **Sign-in:** email verification codes by default, optional Google OAuth; self-hosted instances can restrict signup
  and set an instance allowlist ([Auth setup]). The CLI signs in through the browser (creates a 90-day personal access
  token), with `--remote` for machines without a browser, or with a token ([CLI and daemon guide]).
- **Clients:** web, Electron desktop and an iOS app built from source. All read the same server, so "nothing needs to
  be synced" between them ([Desktop app], [Mobile app]).
- **Hosting:** Multica Cloud (Free, Pro, Business, billed per seat per workspace) or self-hosted with Docker Compose or
  Kubernetes; self-hosted has no plans or limits ([Plans and billing], [SELF_HOSTING.md]). Private projects, guests,
  per-person agent Access and runtime sharing with specific members are Business features on Cloud ([Plans and
  billing]).

## Collaborative work

- **The issue is the shared record.** Issues can be assigned to a member, an agent or a squad. Agents comment as they
  go and move the issue to `in_review`; every run is listed on the issue ([Share an agent pool]).
- **Hand-off** runs through assignment, comments and @-mentions. A reviewer reads the run log and the linked PR, then
  @-mentions an agent to fix review comments; the mentioned agent continues on the same issue with the whole
  discussion. `done` is left to a person or to the GitHub integration ([Share an agent pool]).
- **Workflows** fix the steps per project: each status can hand the issue to an agent, a member or the project lead,
  with "When done, move to" and "If rejected, send back to" ([Share an agent pool], [Projects]).
- **Comments:** threads, replies, resolve (or resolve with a chosen reply), pin, reactions, and inline annotations
  on a selected passage of any comment. `html` and `mermaid` blocks render in place ([Comments]).
- **@-mentions:** a member gets an inbox notification; an agent gets a run; a squad triggers its leader; `@all`
  notifies every member ([Comments]).
- **Steering:** a comment or chat message can join an agent's running turn instead of queuing a new run, where the
  coding tool supports it ([Chat], [CLI and daemon guide]).
- **Live viewing:** each issue's **Execution log** updates over a realtime connection. **View transcript** streams the
  agent's messages, tool calls and errors while a run is in progress, and a header chip ("Engineer is working") shows
  active runs ([Runs]). Any member who can see the issue can read its transcripts. An agent owner can turn on
  **Restrict tool details** so only the owner, owners and admins see tool inputs and outputs ([Runs]).
- **Switch agent:** a queued run can be handed to another eligible agent without cancelling it ([Runs]).
- **Private chat:** a one-to-one chat with an agent is visible only to its author, "admins included". It can carry a
  project as context; the agent acts with the author's access when asked ([Chat]).
- **Presence:** shown in Docs (avatars and cursors in live co-editing) and through the agent "Working" view and agent
  workload (working, queued, idle) ([Workspace docs], [Share an agent pool]). Not documented for issues or members.
- **Notifications:** an inbox per member with subscriptions (creator, assignee, commenters, mentioned people),
  snooze, archive, and "key updates only" on other people's issues. Agents have no inbox ([Inbox]).
- **Conflicts:** Docs merge live edits when the collab service runs; otherwise a stale save stops, keeps the draft and
  offers **Reload latest** ([Workspace docs]). In worktree runs on a local folder, if your uncommitted edits collide
  with the agent's branch, the next run starts conflicted and the agent must finish the merge ([Project resources]).
- **Offline:** comments that fail to send stay with **Retry**, **Edit** and **Discard** ([Comments]); runs and chat
  messages wait in the queue while a runtime is offline ([Chat], [Daemon and runtimes]). Offline client use is not
  documented.

## Projects

- **What a project is:** a group of issues with a shared goal, status, priority, lead (member or agent), dates,
  progress, **resources** and a **workflow**. Single-issue work does not need one ([Projects]).
- **Context for agents:** the project name and description enter the run context of every issue in it. A resource
  list is written to `.multica/project/resources.json` in the working directory ([Projects], [Project resources]).
- **Project page:** tabs Overview (description and resources), Issues (list, board, table, Gantt, swimlane) and
  Activity, plus a sidebar with properties, progress, a completion forecast and a breakdown by assignee or label
  ([Projects]).
- **Repositories:** a project can link several Git repositories (any reachable Git URL; GitHub, plus Forgejo, Gitea
  or GitLab on self-hosted), each with a default ref and optional sparse-checkout paths ([Project resources]).
- **Local directories:** a project can bind at most one existing folder per daemon; each teammate can bind their own
  folder for the same project. Modes: `in_place` (agent edits the folder, one run at a time) or `worktree` (each run
  gets a git worktree; uncommitted and untracked files are replayed in; the result is an `agent/<agent>/<issue>`
  branch that follow-up runs continue; Multica never merges it) ([Project resources]).
- **Per-run directories:** managed checkouts come from a bare-repo cache per workspace repository on each computer;
  each run gets a worktree of it ([Daemon and runtimes]).
- **Nesting:** projects do not nest. **Folders** group projects, nest to any depth and are shared by members; they do
  not change visibility. Sidebar pins and folder order are personal ([Projects]).
- **Private projects:** visible only to the member list, whatever the role. An agent run sees a private project only
  when both the person who triggered it and the agent's owner are on the list. The workspace owner can join a private
  project from a recovery screen that shows names and members only ([Projects]).
- **Workspace-level knowledge** sits outside projects: workspace Context, skills and Docs ([Workspaces], [Workspace
  docs]).

## Artifacts

- **Deliverables on issues:** files uploaded in comments, by members or agents, collect in the issue's
  **Deliverables** section. Uploading the same name and type again adds a new version (`v2`), and the viewer switches
  versions. Description attachments count as inputs, not deliverables ([Issues]).
- **Workspace Docs:** Markdown documents in a **Workspace** section (every member edits) or an **Only me** section
  (private to the author and agents they run). A private doc or folder can be published to Workspace keeping its link
  and history, and moved back by its creator or an admin ([Workspace docs]).
- **Doc editing:** live co-editing with cursors (needs the optional collab service on self-hosted), Mermaid and HTML
  previews in code blocks, comments on selected text, and issues created from checklist items or selections
  ([Workspace docs]).
- **Doc versions:** history shows who saved each version; one person's edits within about 30 minutes form one
  version; restoring saves a new version. Deleting a doc deletes its history ([Workspace docs]).
- **Agents and docs:** agents read and edit docs through `multica doc` commands; @-mentioning an agent in a doc
  discussion starts a run that replies and may edit the doc. Agent runs default to workspace scope so private drafts
  stay out of shared tasks. Agents cannot delete docs ([Workspace docs]).
- **Code output** is a git branch (worktree mode) or a PR; the GitHub integration shows PR state and CI on the issue
  ([Project resources], [Share an agent pool]).
- **Running previews:** the issue sidebar lists dev servers a run started (detected) or declared in
  `.multica/environments.toml`, with open, stop, restart and logs. A localhost URL opens only on the machine running
  it ([Environments]).
- **Storage:** attachments go to local disk or S3 on the server, up to 100 MiB each ([SELF_HOSTING_ADVANCED.md]);
  on Cloud they count toward a per-workspace storage limit ([Plans and billing]).

## Remote workers and shared cloud

- **Where agents run:** always on a connected computer. The daemon on that machine claims runs and invokes the local
  coding tool. The server stores issues, comments, agent config, run context, run records and results; tool
  credentials and code stay on the machine ([How Multica works], [Daemon and runtimes]).
- **Runtime = one computer plus one coding tool** (or one custom runtime profile), registered per workspace. Each
  agent is bound to one runtime ([Daemon and runtimes], [Agents]).
- **Registration:** Desktop registers its own machine after sign-in, using a separate CLI profile. Another machine or
  server runs the install script and `multica setup` (browser sign-in, or `--remote` with a one-time PKCE code). The
  daemon detects installed coding tools on `PATH` ([Cloud quickstart], [Desktop app], [CLI and daemon guide]).
- **Containers:** documented as a long-lived runtime: log in with a mounted PAT, keep `~/.multica` on persistent
  storage, or the replacement container registers as a new runtime ([Daemon and runtimes]).
- **Connection:** the daemon keeps an outbound WebSocket to the server with 15-second heartbeats, falls back to HTTP
  batches and also polls. No tunnel or relay to the client is needed, because clients only talk to the server
  ([Daemon and runtimes], [Architecture]).
- **Who can use a runtime:** private to its owner by default (admins included). Only the owner can make it **Public**
  or share it with **Specific members**; sharing lets others route their agents' runs there but does not share the
  tool's login. Narrowing access cancels other people's runs on it, after a preview ([Daemon and runtimes]).
- **Team pool:** the guide recommends a shared machine such as a cloud VM, made public or shared with members, with
  shared agents set to "Entire workspace" Access ([Share an agent pool]).
- **Hosted runtime:** Qoder Cloud Agents is a server-supervised remote runtime connected with a Qoder token; no local
  daemon is needed ([Daemon and runtimes]). A changelog entry says "Cloud node setup and Cloud Node token sign-in are
  retired" ([landing changelog]). Multica Cloud does not otherwise document running agents itself.
- **Offline:** queued runs wait for their runtime and never move to another computer. In-progress runs fail with
  `runtime_offline` after a 3-hour grace by default; a restarted daemon reclaims unfinished runs. Runtimes offline for
  7 days are removed ([Daemon and runtimes]).
- **Moving between devices:** issues, chats and run transcripts live on the server, so any client (web, desktop,
  iOS) can follow and continue them. The run itself stays on the agent's runtime ([Mobile app], [Runs]).
- **What syncs to the worker:** run context, task-scoped token, the agent's custom environment variables and MCP
  config (stored on the server). Code comes from the repo cache or a bound local folder ([How Multica works], [Daemon
  and runtimes]).
- **Isolation:** none by default. A run has the daemon user's full permissions; the docs recommend a dedicated user,
  container or VM. Per-run workdir, per-run Codex home and run-scoped API tokens limit blast radius only
  ([Security model]).
- **Limits:** 20 concurrent runs per daemon and 6 per agent by default ([Daemon and runtimes]). Runtimes and agents
  take no seat ([Plans and billing]).
- **Self-hosting:** the whole server, including realtime and the optional collab service, self-hosts; daemons point
  at it with `multica setup self-host` or CLI profiles ([SELF_HOSTING.md], [CLI and daemon guide]).

## Upstream docs copied

None: the custom Multica License (Apache-2.0 plus hosting and branding conditions, source-available) is not on the
list of licences we copy under. Docs are linked at the pinned commit and summarized above.

[LICENSE]: https://github.com/multica-ai/multica/blob/b9df6ebbd45bb3f3a469806817809c198ebb51d2/LICENSE
[SELF_HOSTING.md]: https://github.com/multica-ai/multica/blob/b9df6ebbd45bb3f3a469806817809c198ebb51d2/SELF_HOSTING.md
[SELF_HOSTING_ADVANCED.md]: https://github.com/multica-ai/multica/blob/b9df6ebbd45bb3f3a469806817809c198ebb51d2/SELF_HOSTING_ADVANCED.md
[CLI and daemon guide]: https://github.com/multica-ai/multica/blob/b9df6ebbd45bb3f3a469806817809c198ebb51d2/CLI_AND_DAEMON.md
[landing changelog]: https://github.com/multica-ai/multica/blob/b9df6ebbd45bb3f3a469806817809c198ebb51d2/apps/web/features/landing/i18n/en.ts#L625
[Workspaces]: https://github.com/multica-ai/multica/blob/b9df6ebbd45bb3f3a469806817809c198ebb51d2/apps/docs/content/docs/workspaces.mdx
[Members and roles]: https://github.com/multica-ai/multica/blob/b9df6ebbd45bb3f3a469806817809c198ebb51d2/apps/docs/content/docs/members-roles.mdx
[Auth setup]: https://github.com/multica-ai/multica/blob/b9df6ebbd45bb3f3a469806817809c198ebb51d2/apps/docs/content/docs/auth-setup.mdx
[Plans and billing]: https://github.com/multica-ai/multica/blob/b9df6ebbd45bb3f3a469806817809c198ebb51d2/apps/docs/content/docs/billing.mdx
[Architecture]: https://github.com/multica-ai/multica/blob/b9df6ebbd45bb3f3a469806817809c198ebb51d2/apps/docs/content/docs/developers/architecture.mdx
[Desktop app]: https://github.com/multica-ai/multica/blob/b9df6ebbd45bb3f3a469806817809c198ebb51d2/apps/docs/content/docs/desktop-app.mdx
[Mobile app]: https://github.com/multica-ai/multica/blob/b9df6ebbd45bb3f3a469806817809c198ebb51d2/apps/docs/content/docs/mobile-app.mdx
[Share an agent pool]: https://github.com/multica-ai/multica/blob/b9df6ebbd45bb3f3a469806817809c198ebb51d2/apps/docs/content/docs/team-agent-pool.mdx
[Comments]: https://github.com/multica-ai/multica/blob/b9df6ebbd45bb3f3a469806817809c198ebb51d2/apps/docs/content/docs/comments.mdx
[Chat]: https://github.com/multica-ai/multica/blob/b9df6ebbd45bb3f3a469806817809c198ebb51d2/apps/docs/content/docs/chat.mdx
[Runs]: https://github.com/multica-ai/multica/blob/b9df6ebbd45bb3f3a469806817809c198ebb51d2/apps/docs/content/docs/tasks.mdx
[Inbox]: https://github.com/multica-ai/multica/blob/b9df6ebbd45bb3f3a469806817809c198ebb51d2/apps/docs/content/docs/inbox.mdx
[Workspace docs]: https://github.com/multica-ai/multica/blob/b9df6ebbd45bb3f3a469806817809c198ebb51d2/apps/docs/content/docs/workspace-docs.mdx
[Projects]: https://github.com/multica-ai/multica/blob/b9df6ebbd45bb3f3a469806817809c198ebb51d2/apps/docs/content/docs/projects.mdx
[Project resources]: https://github.com/multica-ai/multica/blob/b9df6ebbd45bb3f3a469806817809c198ebb51d2/apps/docs/content/docs/project-resources.mdx
[Issues]: https://github.com/multica-ai/multica/blob/b9df6ebbd45bb3f3a469806817809c198ebb51d2/apps/docs/content/docs/issues.mdx
[Environments]: https://github.com/multica-ai/multica/blob/b9df6ebbd45bb3f3a469806817809c198ebb51d2/apps/docs/content/docs/environments.mdx
[How Multica works]: https://github.com/multica-ai/multica/blob/b9df6ebbd45bb3f3a469806817809c198ebb51d2/apps/docs/content/docs/how-multica-works.mdx
[Daemon and runtimes]: https://github.com/multica-ai/multica/blob/b9df6ebbd45bb3f3a469806817809c198ebb51d2/apps/docs/content/docs/daemon-runtimes.mdx
[Agents]: https://github.com/multica-ai/multica/blob/b9df6ebbd45bb3f3a469806817809c198ebb51d2/apps/docs/content/docs/agents.mdx
[Cloud quickstart]: https://github.com/multica-ai/multica/blob/b9df6ebbd45bb3f3a469806817809c198ebb51d2/apps/docs/content/docs/cloud-quickstart.mdx
[Security model]: https://github.com/multica-ai/multica/blob/b9df6ebbd45bb3f3a469806817809c198ebb51d2/apps/docs/content/docs/security-model.mdx
