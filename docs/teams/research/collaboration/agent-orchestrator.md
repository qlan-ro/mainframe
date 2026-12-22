# Agent Orchestrator: teams, collaboration, projects, artifacts and remote workers

Agent Orchestrator ("AO", Orchestrator.inc) is a desktop app, CLI and Go daemon that runs coding agents locally, with a
paid hosted service, Orchestrator Cloud, for remote sessions and sharing. The code is Apache-2.0. Repo pinned at
`e489f0e`. Its in-repo docs (`frontend/src/docs/content/`) are the source of docs.orchestrator.inc. Round 1 (agents and
roles): [../agent-orchestrator.md](../agent-orchestrator.md).

## Teams, spaces and workspaces

- Local use needs no account. The local API listens on loopback only and treats every caller on the machine as the
  user ([remote-access](../upstream/agent-orchestrator/remote-access.md), [access.md][access]).
- The Cloud unit is the **organization**, called "workspace" in the share UI. Cloud authorization is "scoped to the
  signed-in account and its organizations". The desktop uses the first organization the account returns, creates one
  if none exists, and has no organization switcher ([cloud](../upstream/agent-orchestrator/cloud.md)). The CLI takes
  `--org <id, slug or name>` ([hosts.md][hosts]).
- Organization roles: owner, admin and member. Owners and admins change compute, Coder settings, the default sandbox,
  the Cloud version, project scripts, project instructions, project environment values and project layout. Only
  admins manage billing. A project's sandbox can also be changed by the project's creator ([en.json][en]).
- Workspace members have full access: "Everyone in your workspace can open and work in every session in this project.
  Workspace admins manage who is a member" ([en.json][en]). How people join an organization is not documented in the
  repo.
- **Teams** are named groups inside a workspace, used to share sessions and projects "with a group in one step". A team
  has Owner and Member roles, needs at least one owner, and only workspace members can be owners. People can be added
  by email and get access when they sign in with that email ([en.json][en], [TeamsSection.tsx][teamsui]). Teams ship
  in dev and nightly builds only; stable builds have share links but not teams ([teams-flag.ts][teamsflag]).
- Machine-level grants: `ao token create` issues `read`, `operate` or `manage` tokens, optionally limited to project ids,
  default expiry 30 days, max 64. Anything a token sends is tagged `[via <token name>]`. Cloud API keys
  (`--host cloud`) work across one organization and stop working when their creator leaves it ([access.md][access]).
- Plans: the Free plan allows two logged-in devices; Enterprise adds "Collaborate on cloud agents" and "SSO and team
  management" ([orchestrator.inc](https://orchestrator.inc/)). Only owners and admins can start or change a plan
  ([cloud](../upstream/agent-orchestrator/cloud.md)).

## Collaborative work

- **Share session / Share project** (Cloud). The dialog is modelled on Google Docs: people and teams with a level, then
  "General access", then Copy link ([ShareSessionDialog.tsx][sharedlg]). Levels: **Can watch** ("See the chat,
  terminal and files") and **Can write** ("Take turns writing to the agent"). On a project, the write level is **Can
  start sessions**, and a project share "Includes every session, also ones started later" ([shareCopy.ts][sharecopy],
  [en.json][en]).
- A writer's share carries **Agent permissions**: Read only, Standard or Trusted. Link access is "Only people with
  access" or "Anyone signed in to Orchestrator.inc who has the link", with expiry of 1, 7 or 30 days or never. A
  write link warns that the agent "runs in your sandbox with your repository access and its secrets"
  ([shareCopy.ts][sharecopy]).
- Recipients find the item under **Shared with you**. They can leave a session or project; the owner can remove access
  or revoke a link ("People who already opened it keep their access") ([en.json][en], [shareCopy.ts][sharecopy]).
  Automation runs can be shared only to watch, with teams or by link ([en.json][en]).
- **Turn-taking in a shared chat.** A composer lease decides who writes to the agent. Others see who is present and
  who holds the turn, and can **Request turn**, **Leave line** or **Take over**. The holder's draft is shown live with
  their caret and name ([SharedComposerNotice.tsx][notice]). The Conductor migration guide maps Conductor's "Reassign
  to" to Request turn / Take over ([migrate-from-conductor][conductor]).
- **Forks** copy a session at a finished turn into an independent session with its own worktree, files, conversation
  and artifact copies. A fork never owns the original's PRs; `ao session claim-pr` moves a PR to it. Nothing syncs
  back after the fork ([session-forks](../upstream/agent-orchestrator/session-forks.md)).
- Reviews are agent reviews on the PR; reviewer runs and PR state are visible in the app and on mobile
  ([review-loop](../upstream/agent-orchestrator/review-loop.md), [remote-access](../upstream/agent-orchestrator/remote-access.md)).
  Human comments outside the repository host: not documented.
- Notifications: a notification center plus desktop toasts and phone push
  ([dashboard][dashboard], [remote-access](../upstream/agent-orchestrator/remote-access.md)).
- In Cloud, commits, PRs and agent reviews are posted as the user once the Orchestrator GitHub App is authorized;
  approvals and change requests an agent posts come from the App ([cloud](../upstream/agent-orchestrator/cloud.md)).
- Offline: local sessions keep running while clients are away; Cloud workspaces depend on the sandbox provider.
  Offline editing of shared content is not documented.

## Projects

See [projects](../upstream/agent-orchestrator/projects.md). Key facts:

- A project is a single repository, a **workspace** (a root repository plus its direct child repositories) or a
  **Scratch** directory without Git. Standalone sessions need no project. Settings live in the daemon's database, not
  a YAML file ([projects](../upstream/agent-orchestrator/projects.md), [multi-project][multiproj]).
- A project holds worker, orchestrator and reviewer role defaults (agent, model, effort, permissions), per-role rules
  (16 KB each, or a rules file), setup commands, `.worktreeinclude`, symlinks, base branch, issue intake and the
  automatic-review default ([projects](../upstream/agent-orchestrator/projects.md)).
- Every session gets its own worktree and branch. Projects do not nest.
- **Cloud projects** are created from a GitHub repository granted to the Orchestrator GitHub App, not from a local
  folder ([cloud](../upstream/agent-orchestrator/cloud.md)). Settings load and save through the control plane and use
  the same role structure as local projects; Cloud supports one reviewer ([cloud-project-settings.md][cps]).
- A **cloud workspace** checks several repositories out side by side on one branch. Local folders added to it are
  uploaded to new private GitHub repositories, leaving out files that look like secrets. Only owners and admins can
  create a multi-repository workspace ([en.json][en]).
- Cloud project settings add instructions, setup and cleanup scripts, and encrypted environment variables that "anyone
  using those sessions, and the agent, can read" ([en.json][en], [migrate-from-conductor][conductor]).
- Project home: the board groups a project's sessions into Building, Validating, In review and Ready
  ([dashboard][dashboard]).

## Artifacts

See [artifact](../upstream/agent-orchestrator/artifact.md) (the agent-facing command reference) and the Artifacts section of
[cloud](../upstream/agent-orchestrator/cloud.md). Key facts:

- Each session has an artifact directory. Agents register deliverables with `ao artifact add`; edits create versions
  automatically, a renamed file keeps its history and share link, and supporting files stay unregistered. Drafts,
  logs and scratch go to the temp directory, never the git workspace.
- `ao artifact share` publishes a private link that only the user can open; the user makes it public or invites people
  from the app's Share menu. The agent "never" makes a link public. Re-sharing updates the same link while it is
  private; once public it refuses, and only the user can change it. An HTML page carries the files it references.
- Invited-only links require sign-in with the invited email ([en.json][en]). Unpublishing stops the link for everyone.
- Cloud copies files written to the session's artifacts folder to Cloud storage; they survive pause and archive. HTML
  opens in a sandbox with no network or account access. **New artifact** starts a session whose goal is a file, not a
  PR ([cloud](../upstream/agent-orchestrator/cloud.md)).
- Deleted archived sessions keep their artifacts, view only, on the Artifacts page ([en.json][en]).

## Remote workers and shared cloud

Three remote paths. See [cloud](../upstream/agent-orchestrator/cloud.md), [byo-compute](../upstream/agent-orchestrator/byo-compute.md),
[self-hosted-remote](../upstream/agent-orchestrator/self-hosted-remote.md) and [remote-access](../upstream/agent-orchestrator/remote-access.md).

- **Your own computers and VMs ("remote hosts").** Any machine running AO can be a host. **Allow access from your
  devices** (or `ao remote on`) links it to the account, starts an authenticated listener and a `cloudflared` tunnel at
  a fixed `https://h-….useao.dev` address; the account's other desktops and phones list it within about 30 seconds.
  "Sessions stay on the machine that started them. Desktop and mobile are clients." A Linux VM installs with one
  script, needs no inbound ports and runs AO as a user service. It needs its own agent and `gh` sign-ins; pairing
  does not copy credentials. Tailscale or plain LAN can replace the tunnel. CLI commands take `--host NAME`.
- **Pairing without an account.** `ao remote pair` prints a one-time code valid for 10 minutes; each paired device
  gets its own revocable token. Devices signed in to the account share one account token and show as one row;
  `revoke --all` rotates the password. The unauthenticated primary API stays on `127.0.0.1`
  ([self-hosted-remote](../upstream/agent-orchestrator/self-hosted-remote.md)).
- **Who can use a host.** Hosts belong to one account; there is no documented sharing of a host with other people.
  A host's tokens (`ao token`) can be handed to outside agents with a scoped grant ([access.md][access]).
- **Orchestrator Cloud.** A hosted control plane stores projects, sessions, conversations and events; each session
  runs in a remote sandbox. The default sandbox is the Orchestrator VM, Coder, or a **bring-your-own-compute**
  account (Freestyle, Daytona, E2B, boat.dev) that owners and admins connect; keys stay in the control plane and never
  enter a sandbox ([cloud](../upstream/agent-orchestrator/cloud.md), [byo-compute](../upstream/agent-orchestrator/byo-compute.md),
  [en.json][en]). Agent credentials are connected per Cloud account, separate from local logins.
- **Moving sessions.** A session can move between computers via **Move to**; it "continues from a summary; the full
  conversation stays on the original computer". An agent can ask to move a session, and the user picks the target
  ([en.json][en]). The app can suggest moving work to Cloud when the computer is short of memory or on battery, but
  agents never move sessions themselves ([cloud.md command][cloudcmd]). From Cloud, **Move back to this computer**
  is offered when the free hour runs out ([cloud](../upstream/agent-orchestrator/cloud.md)).
- **What syncs.** Remote hosts: nothing; clients read the host. Cloud: the repository through GitHub, conversation
  and events in the control plane, artifacts folder files, encrypted project environment values. Uncommitted work
  survives a restore only when the checkpoint kept a Git ref ([cloud](../upstream/agent-orchestrator/cloud.md)).
- **Lending a Mac.** A Mac can lend its signed-in browser and screen to an agent running on another of the user's
  computers; the Mac connects out to that computer ([ADR 0009][adr9]).
- **Billing.** One free Cloud hour per person; minutes count only while an agent works and idle sessions pause.
  Plans have a concurrent-sandbox limit. BYO compute uses the organization's usage credits for orchestration
  ([cloud](../upstream/agent-orchestrator/cloud.md), [byo-compute](../upstream/agent-orchestrator/byo-compute.md)).
- **Self-hosting.** Remote hosts are self-hosted, but discovery and fixed addresses go through AO Cloud and
  Cloudflare, which "can see traffic". The Cloud control plane itself is not self-hostable per the docs.

## Upstream docs copied

All Apache-2.0. Docs-site links such as `/installation` resolve to repository paths that don't exist; the same pages
live at docs.orchestrator.inc.

- `upstream/agent-orchestrator/cloud.md` — `frontend/src/docs/content/guides/cloud.mdx`, 78 lines. Teams (orgs,
  roles for billing), collaboration (GitHub identity), artifacts, remote workers, billing.
- `upstream/agent-orchestrator/byo-compute.md` — `frontend/src/docs/content/guides/byo-compute.mdx`, 41 lines. Remote
  workers (organization-owned sandbox accounts).
- `upstream/agent-orchestrator/self-hosted-remote.md` — `docs/self-hosted-remote.md`, 274 lines. Remote workers
  (VM hosts, pairing, security).
- `upstream/agent-orchestrator/remote-access.md` — `frontend/src/docs/content/configuration/remote-access.mdx`, 159
  lines. Remote workers and devices (mobile pairing, tunnel, Tailscale, security model).
- `upstream/agent-orchestrator/projects.md` — `frontend/src/docs/content/configuration/projects.mdx`, 257 lines.
  Projects; also the round 1 role and reviewer configuration.
- `upstream/agent-orchestrator/session-forks.md` — `frontend/src/docs/content/guides/session-forks.mdx`, 73 lines.
  Collaboration (hand-off by fork, PR ownership).
- `upstream/agent-orchestrator/artifact.md` — `backend/internal/skillassets/using-ao/commands/artifact.md`, 138
  lines. Artifacts (registration, versions, share links).
- `upstream/agent-orchestrator/per-role-agents.md` — `frontend/src/docs/content/guides/per-role-agents.mdx`, 98
  lines. Round 1 agent-team doc (worker, orchestrator, reviewer roles).
- `upstream/agent-orchestrator/review-loop.md` — `frontend/src/docs/content/guides/review-loop.mdx`, 80 lines. Round
  1 agent-team doc (reviewer runs); collaboration (reviews).

Session and project sharing, teams and session moves have no user doc in the repo; the sections above cite the UI
source and its English strings.

[en]: https://github.com/OrchestratorInc/agent-orchestrator/blob/e489f0e1759b6211ef7c978f4c0deb4fbe447ad2/frontend/src/renderer/i18n/en.json
[access]: https://github.com/OrchestratorInc/agent-orchestrator/blob/e489f0e1759b6211ef7c978f4c0deb4fbe447ad2/backend/internal/skillassets/using-ao/commands/access.md
[hosts]: https://github.com/OrchestratorInc/agent-orchestrator/blob/e489f0e1759b6211ef7c978f4c0deb4fbe447ad2/backend/internal/skillassets/using-ao/commands/hosts.md
[cloudcmd]: https://github.com/OrchestratorInc/agent-orchestrator/blob/e489f0e1759b6211ef7c978f4c0deb4fbe447ad2/backend/internal/skillassets/using-ao/commands/cloud.md
[teamsui]: https://github.com/OrchestratorInc/agent-orchestrator/blob/e489f0e1759b6211ef7c978f4c0deb4fbe447ad2/frontend/src/renderer/components/settings/TeamsSection.tsx
[teamsflag]: https://github.com/OrchestratorInc/agent-orchestrator/blob/e489f0e1759b6211ef7c978f4c0deb4fbe447ad2/frontend/src/shared/teams-flag.ts
[sharedlg]: https://github.com/OrchestratorInc/agent-orchestrator/blob/e489f0e1759b6211ef7c978f4c0deb4fbe447ad2/frontend/src/renderer/components/ShareSessionDialog.tsx
[sharecopy]: https://github.com/OrchestratorInc/agent-orchestrator/blob/e489f0e1759b6211ef7c978f4c0deb4fbe447ad2/packages/mobile/lib/cloud/shareCopy.ts
[notice]: https://github.com/OrchestratorInc/agent-orchestrator/blob/e489f0e1759b6211ef7c978f4c0deb4fbe447ad2/packages/mobile/lib/cloud/SharedComposerNotice.tsx
[conductor]: https://github.com/OrchestratorInc/agent-orchestrator/blob/e489f0e1759b6211ef7c978f4c0deb4fbe447ad2/frontend/src/docs/content/guides/migrate-from-conductor.mdx
[dashboard]: https://github.com/OrchestratorInc/agent-orchestrator/blob/e489f0e1759b6211ef7c978f4c0deb4fbe447ad2/frontend/src/docs/content/dashboard.mdx
[multiproj]: https://github.com/OrchestratorInc/agent-orchestrator/blob/e489f0e1759b6211ef7c978f4c0deb4fbe447ad2/frontend/src/docs/content/guides/multi-project.mdx
[cps]: https://github.com/OrchestratorInc/agent-orchestrator/blob/e489f0e1759b6211ef7c978f4c0deb4fbe447ad2/docs/cloud-project-settings.md
[adr9]: https://github.com/OrchestratorInc/agent-orchestrator/blob/e489f0e1759b6211ef7c978f4c0deb4fbe447ad2/docs/adr/0009-lend-browser-and-screen.md
