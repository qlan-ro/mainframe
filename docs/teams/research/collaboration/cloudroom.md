# Cloudroom: teams, collaboration, projects, artifacts and remote workers

Cloudroom is a desktop app (built on BB) plus a Rust Core that runs coding-agent CLIs locally, on enrolled machines, on
the user's own VPS, or in one hosted cloud sandbox per thread. Apache-2.0. The hosted cloud is a paid service; Core can
be self-hosted for one trusted user. Repo pinned at `5ba1c8e`. Round 1 (bots): [../cloudroom.md](../cloudroom.md).

Much of the team logic lives on the cloudroom.dev website, which is not in the repo. The app-side plugins below show the
contract the website answers; the server-side rules are not visible.

## Teams, spaces and workspaces

- **Account.** A Cloudroom account (website sign-in) is needed for Cloud threads, Connect and teams. Each computer
  holds its own sign-in token; resetting the password "revokes every desktop sign-in"
  ([machines guide](https://github.com/davidondrej/cloudroom/blob/5ba1c8ec300a972a90f68ebb7de1d2a04e68477f/gui/packages/templates/src/templates/room-guide-machines.md)).
  Local threads need no account traffic: "Nothing goes through Cloudroom's servers unless you access the thread
  remotely" ([local threads](https://www.cloudroom.dev/docs/local-threads)).
- **One account, many computers.** "Every computer signed in to the same Cloudroom account shows its Cloud threads"; a
  Local thread stays on its computer
  ([machines guide](https://github.com/davidondrej/cloudroom/blob/5ba1c8ec300a972a90f68ebb7de1d2a04e68477f/gui/packages/templates/src/templates/room-guide-machines.md)).
- **Business plan.** $100 per seat per month, 100,000 Cloud Credits per seat, "One team, one invoice", "Shared rules,
  API keys, and setup", "See and take over each other's Cloud threads". Enterprise from 50 seats
  ([team](https://www.cloudroom.dev/team)).
- **Organization.** The built-in Organization plugin turns on by itself for organization members
  ([org-plugin.ts](https://github.com/davidondrej/cloudroom/blob/5ba1c8ec300a972a90f68ebb7de1d2a04e68477f/gui/apps/server/src/services/cloudroom/org-plugin.ts)).
  Its contract
  ([contract.ts](https://github.com/davidondrej/cloudroom/blob/5ba1c8ec300a972a90f68ebb7de1d2a04e68477f/gui/plugins/organization/contract.ts)):
  - Roles `admin` and `member`; a member list with joined state and a `payer` flag ("nobody removes them").
  - Invites by email or by an invite link that admins can reset; invitees accept or decline.
  - A list of GitHub repos that belong to the team ("Admins pick them"). Team rules apply only to threads whose project
    remote is one of those repos
    ([settings.tsx](https://github.com/davidondrej/cloudroom/blob/5ba1c8ec300a972a90f68ebb7de1d2a04e68477f/gui/plugins/organization/settings.tsx)).
  - A global system prompt and per-repo rules. "Who edits the system prompt": admins or everyone.
  - "What members see" of teammates' Cloud threads: what owners share, everything, or nothing. "What admins see": the
    same as members, or everything including locked threads.
  - Leaving the organization: "You lose access to the team's system prompts and threads."
- **Shared projects.** A separate plugin, "On by default", shares one GitHub-repo project with named people (roles
  `owner` and `member`, invites, a per-plan limit where `max` 0 is "a plan without sharing"). Inside an organization it
  offers teammates as one-click choices
  ([shared-projects contract](https://github.com/davidondrej/cloudroom/blob/5ba1c8ec300a972a90f68ebb7de1d2a04e68477f/gui/plugins/shared-projects/contract.ts),
  [server.ts](https://github.com/davidondrej/cloudroom/blob/5ba1c8ec300a972a90f68ebb7de1d2a04e68477f/gui/plugins/shared-projects/server.ts)).
- **Self-hosting is single-user.** Core targets "a fresh VM for one trusted user"
  ([setup](https://github.com/davidondrej/cloudroom/blob/5ba1c8ec300a972a90f68ebb7de1d2a04e68477f/core/docs/setup.md));
  "Agents run without approval prompts, so give each trusted user their own machine"
  ([README](https://github.com/davidondrej/cloudroom/blob/5ba1c8ec300a972a90f68ebb7de1d2a04e68477f/README.md)).
- SSO: not documented.

## Collaborative work

- **Sharing rule.** Each member writes a plain-English rule for what may be shared. After a new Cloud thread in a team
  repo gets its first reply, the website's classifier ("Jev") reads its first messages and shares the thread with the
  team or keeps it private. "The lock button always wins. Local threads are never shared." Child threads are not
  checked
  ([settings.tsx](https://github.com/davidondrej/cloudroom/blob/5ba1c8ec300a972a90f68ebb7de1d2a04e68477f/gui/plugins/organization/settings.tsx),
  [server.ts](https://github.com/davidondrej/cloudroom/blob/5ba1c8ec300a972a90f68ebb7de1d2a04e68477f/gui/plugins/organization/server.ts)).
- **Viewing.** Teammates list shared threads (owner, title, repo, harness, model, time) and read the title and
  user/agent messages
  ([contract.ts](https://github.com/davidondrej/cloudroom/blob/5ba1c8ec300a972a90f68ebb7de1d2a04e68477f/gui/plugins/organization/contract.ts)).
  Live following is not documented.
- **Take over.** A teammate's Cloud thread becomes a new Cloud thread for the taker. "Your branch starts from theirs,
  with their unfinished work committed as WIP." The first prompt carries the title and messages ("tool output not
  included") and asks the agent to summarise before changing anything. The owner's thread is archived ("it leaves the
  owner's sidebar"). If no agent starts, the take over is undone so the thread "stays with its owner"
  ([server.ts](https://github.com/davidondrej/cloudroom/blob/5ba1c8ec300a972a90f68ebb7de1d2a04e68477f/gui/plugins/organization/server.ts)).
  Shared projects use the same take over
  ([shared-projects server.ts](https://github.com/davidondrej/cloudroom/blob/5ba1c8ec300a972a90f68ebb7de1d2a04e68477f/gui/plugins/shared-projects/server.ts)).
- **Public share links.** "Anyone with the link can view it." The page holds messages only, with "No tool output or
  files", secrets removed and pages hidden from search engines. Future replies update the link until the owner turns
  that off
  ([ThreadShareButton.tsx](https://github.com/davidondrej/cloudroom/blob/5ba1c8ec300a972a90f68ebb7de1d2a04e68477f/gui/apps/app/src/components/thread/ThreadShareButton.tsx)).
  Opening a `cloudroom://share/` link copies the thread into a new local thread after a warning that "Someone else
  wrote it"
  ([SharedThreadOpener.tsx](https://github.com/davidondrej/cloudroom/blob/5ba1c8ec300a972a90f68ebb7de1d2a04e68477f/gui/apps/app/src/components/SharedThreadOpener.tsx));
  the copy continues in Claude Code or Codex in accept-edits mode
  ([shares.ts](https://github.com/davidondrej/cloudroom/blob/5ba1c8ec300a972a90f68ebb7de1d2a04e68477f/gui/apps/server/src/services/cloudroom/shares.ts)).
- **Agents reading other threads.** `room-cli cloud thread-access [off|read|full]` sets whether Cloud agents may read
  or message the user's other threads
  ([machines guide](https://github.com/davidondrej/cloudroom/blob/5ba1c8ec300a972a90f68ebb7de1d2a04e68477f/gui/packages/templates/src/templates/room-guide-machines.md)).
- **Notifications.** Desktop and browser notifications when an agent asks, errors or finishes; phone Web Push, with
  Cloud threads notifying "from their Core, even with the computer off"
  ([push-notifications](https://github.com/davidondrej/cloudroom/blob/5ba1c8ec300a972a90f68ebb7de1d2a04e68477f/gui/plugins/push-notifications/PLUGIN_OVERVIEW.md)).
- **Tasks.** The Tasks plugin has projects, folders, labels, sub-tasks, activity comments, `@` mentions and dispatch of
  a task to a new agent thread
  ([tasks README](https://github.com/davidondrej/cloudroom/blob/5ba1c8ec300a972a90f68ebb7de1d2a04e68477f/gui/plugins/tasks/README.md)).
  Whether tasks are shared between people is not documented.
- **Offline and conflicts.** "Messages sent while offline wait on your Mac until they are delivered"
  ([cloud threads](https://www.cloudroom.dev/docs/cloud-threads)). On Teleport to Local, "If a file changed on both
  sides, your Mac's version stays. The cloud copy goes to `.cloudroom/teleport/`"
  ([teleport](https://www.cloudroom.dev/docs/teleport)).
- Presence, reviews and assignment between people: not documented.

## Projects

See [upstream/cloudroom/system-overview.md](../upstream/cloudroom/system-overview.md),
[upstream/cloudroom/room-guide-projects.md](../upstream/cloudroom/room-guide-projects.md) and
[upstream/cloudroom/worktrees.md](../upstream/cloudroom/worktrees.md).

- A project is "the top-level container, usually mapped to a repository". It has **sources**; "Each local-path source
  belongs to a specific enrolled host, so one project can map to paths on multiple machines" (system overview). Sources
  can be added by path or by cloning the Git remote on a chosen machine (projects guide).
- A built-in **Personal** project (`proj_personal`) holds projectless work, with a per-thread "Personal workspace"
  folder (projects guide,
  [personal workspace](https://github.com/davidondrej/cloudroom/blob/5ba1c8ec300a972a90f68ebb7de1d2a04e68477f/gui/plugins/environment-personal-workspace/README.md)).
- A thread runs in an **environment**: Local (the project folder), Local Worktree, Personal workspace or Cloud
  ([local threads](https://www.cloudroom.dev/docs/local-threads)). "Multiple threads can share an environment"
  (system overview). Worktrees take `.worktreeinclude`, `.bb-env-setup.sh` and `.bb-env-teardown.sh` (worktrees).
- Projects also hold attachments (images up to 10 MB, other files up to 100 MB) and can be hidden while their threads
  and loops keep running (projects guide).
- Instructions: team and per-repo system prompts reach "threads in the team's repos only, Local and Cloud; personal
  work never gets them"
  ([server.ts](https://github.com/davidondrej/cloudroom/blob/5ba1c8ec300a972a90f68ebb7de1d2a04e68477f/gui/plugins/organization/server.ts)).
  "Your skills and instructions sync one way, from your Mac to your sandboxes"
  ([cloud threads](https://www.cloudroom.dev/docs/cloud-threads)).
- Multiple repos: extra GitHub repos in Cloud environment are cloned into `/repos/<owner>/<repo>` in every sandbox,
  "for shared docs or code that all your agents need"
  ([cloud environment](https://www.cloudroom.dev/docs/cloud-environment)).
- Cross-computer identity: Cloud threads "open in a project with the same ID, GitHub repo, or name"
  ([machines guide](https://github.com/davidondrej/cloudroom/blob/5ba1c8ec300a972a90f68ebb7de1d2a04e68477f/gui/packages/templates/src/templates/room-guide-machines.md)).
  Team features key on the GitHub remote of the project
  ([server.ts](https://github.com/davidondrej/cloudroom/blob/5ba1c8ec300a972a90f68ebb7de1d2a04e68477f/gui/plugins/organization/server.ts)).
- Tools an agent installs in a Cloud sandbox "are saved for the project, so later threads already have them"
  ([cloud threads](https://www.cloudroom.dev/docs/cloud-threads)).
- Nesting and a project home screen: not documented.

## Artifacts

There is no artifact entity. Outputs are Git branches, previews, attachments and shared transcripts.

- **Branches and PRs.** Each Cloud sandbox "works on its own Git branch", for example `room/fix-login-bug-tqz7`; **Open
  pull request** asks the agent to open a PR. Archiving deletes a merged branch; unmerged branches stay until the thread
  is deleted ([cloud threads](https://www.cloudroom.dev/docs/cloud-threads)).
- **RepoSync.** Optionally commits and pushes every Cloud thread's changes to a repo's main branch after each turn,
  skipping secret-like files and files over 50 MB, never force-pushing
  ([repo-sync](https://github.com/davidondrej/cloudroom/blob/5ba1c8ec300a972a90f68ebb7de1d2a04e68477f/gui/plugins/repo-sync/PLUGIN_OVERVIEW.md)).
- **Previews.** See [upstream/cloudroom/previews.md](../upstream/cloudroom/previews.md). An agent runs
  `room-cli preview PORT` in a cloud sandbox and posts a `*.localhost` URL that the paired Mac's helper tunnels to.
  "One paired Mac is supported." Local ports are shared with `room-cli connect expose <port>`, "open only on your
  signed-in phones and browsers"
  ([connect](https://github.com/davidondrej/cloudroom/blob/5ba1c8ec300a972a90f68ebb7de1d2a04e68477f/gui/plugins/connect/PLUGIN_OVERVIEW.md)).
- **Viewing work.** The Git diff panel, file preview and worktrees "work only on Local threads"
  ([cloud threads](https://www.cloudroom.dev/docs/cloud-threads)).
- **Transcripts** are shared through public links or team sharing (see Collaborative work).
- Versioning, publishing and an artifact library: not documented.

## Remote workers and shared cloud

See [upstream/cloudroom/multiple-devices.md](../upstream/cloudroom/multiple-devices.md) and
[upstream/cloudroom/room-guide-machines.md](../upstream/cloudroom/room-guide-machines.md).

- **Where agents run.** On the Mac (Local), on enrolled execution machines, on the user's own VPS, or in Cloudroom's
  hosted sandboxes. "Every thread gets its own Linux sandbox, child threads included", unless started with
  `--shared-sandbox` ([cloud threads](https://www.cloudroom.dev/docs/cloud-threads)). Inside each sandbox, Core runs
  next to the harness and saves every event
  ([README](https://github.com/davidondrej/cloudroom/blob/5ba1c8ec300a972a90f68ebb7de1d2a04e68477f/README.md)).
- **Enrolled machines.** Settings → Machines → Add machine generates a one-line installer that installs a host daemon
  with its own data directory and service per server, verified by SHA-256 and self-updating. Signed in, the machine
  reaches the Mac through the cloudroom.run relay with its own revocable Connect credential; signed out, the server
  must be published through Tailscale Serve. Removing a machine "revokes its Cloudroom Connect credential"
  (multiple devices). An SSH provider installs Cloudroom over the user's SSH keys
  ([machine-ssh](https://github.com/davidondrej/cloudroom/blob/5ba1c8ec300a972a90f68ebb7de1d2a04e68477f/gui/plugins/machine-ssh/server.ts));
  a `manual` provider prints a private enrollment command (machines guide).
- **Other Macs on the account** appear in Settings → Machines through Connect: **Open** uses that Mac as the server for
  this window; **Run threads on it** adds it as a machine. If it does not answer within 30 seconds, the app falls back
  to this Mac (multiple devices).
- **Own VPS.** Connected in Settings → Machines; threads there "use zero Cloud Credits" and get "the same project
  setup, selected skills, instructions and agent logins" as Cloudroom's servers
  ([cloud threads](https://www.cloudroom.dev/docs/cloud-threads)). `room-cli cloud vps code` creates the one-time install
  command (machines guide).
- **Moving sessions.** Teleport moves a parent thread between Mac and cloud "with the same chat, model, and effort",
  for five harnesses. Local children move with it; branch, uncommitted changes and attachments upload while the cloud
  agent works. Ignored files, running processes, terminals and browser sessions stay behind
  ([teleport](https://www.cloudroom.dev/docs/teleport)).
- **UI reach.** Cloudroom Connect: "an outbound tunnel. No router changes or open inbound ports", at a private
  `https://<id>.cloudroom.run` address; the phone runs the app as a PWA
  ([connect](https://github.com/davidondrej/cloudroom/blob/5ba1c8ec300a972a90f68ebb7de1d2a04e68477f/gui/plugins/connect/PLUGIN_OVERVIEW.md)).
  "With your Mac off, the phone still shows and runs your Cloud threads" ([FAQ](https://www.cloudroom.dev/docs/faq)).
  A browser is only a control surface; "opening bb on a laptop does not enroll that laptop" (multiple devices).
- **What syncs.** Harness logins are kept encrypted, written into the sandbox on each wake and "removed before a sandbox
  sleeps"; skills and instructions sync one way from the Mac
  ([cloud threads](https://www.cloudroom.dev/docs/cloud-threads)). API keys, extra repos, MCP servers and a setup
  script apply to every new sandbox ([cloud environment](https://www.cloudroom.dev/docs/cloud-environment)). In an
  organization, a shared Cloud environment (API key names only, MCP addresses, repos, setup script) applies to team
  sandboxes: "Agents in team threads can read them", and "Each teammate signs in to a server themselves"
  ([settings.tsx](https://github.com/davidondrej/cloudroom/blob/5ba1c8ec300a972a90f68ebb7de1d2a04e68477f/gui/plugins/organization/settings.tsx)).
- **Who shares.** Sandboxes are per thread and per account: an agent has "no access to other users or other
  sandboxes" ([FAQ](https://www.cloudroom.dev/docs/faq)). A team-shared machine or worker pool is not documented.
- **Offline.** Cloud agents keep working "when your laptop is closed"; idle sandboxes sleep after 5 to 60 minutes by
  plan and wake on the next message. Local threads stop when the Mac sleeps
  ([cloud threads](https://www.cloudroom.dev/docs/cloud-threads), [local threads](https://www.cloudroom.dev/docs/local-threads)).
- **Billing.** Cloud Credits pay only for sandbox compute, GPUs and built-in Uncensored models; model usage stays on the
  user's own subscriptions. Free has 1,000 one-time credits; Pro $50, Super $150, Ultra $500 a month. At zero, Cloud
  threads sleep ([cloud credits](https://www.cloudroom.dev/docs/cloud-credits)).
- **Self-hosting.** Core installs on Ubuntu 24.04 with one script and a bearer token; the app connects with the server
  URL and token ([README](https://github.com/davidondrej/cloudroom/blob/5ba1c8ec300a972a90f68ebb7de1d2a04e68477f/README.md),
  [setup](https://github.com/davidondrej/cloudroom/blob/5ba1c8ec300a972a90f68ebb7de1d2a04e68477f/core/docs/setup.md)).
  "GPUs, Cloud loops, and computer use are Cloud-only" ([FAQ](https://www.cloudroom.dev/docs/faq)).

## Upstream docs copied

The repo's own docs still call the app "bb" in places (the GUI is a fork of BB).

- `upstream/cloudroom/system-overview.md` — `gui/docs/system-overview.md`, 34 lines. Projects, remote workers (data
  model: project, source, thread, environment, host).
- `upstream/cloudroom/room-guide-projects.md` — `gui/packages/templates/src/templates/room-guide-projects.md`, 106
  lines. Projects (sources per machine, Personal project, attachments).
- `upstream/cloudroom/worktrees.md` — `gui/docs/worktrees.md`, 310 lines. Projects (managed worktrees, setup and
  teardown scripts).
- `upstream/cloudroom/multiple-devices.md` — `gui/docs/multiple-devices.md`, 194 lines. Remote workers (browser
  devices, execution machines, Connect relay, other Macs, phone).
- `upstream/cloudroom/room-guide-machines.md` — `gui/packages/templates/src/templates/room-guide-machines.md`, 389
  lines. Remote workers (Cloud account, VPS, machine providers, enrollment), teams (per-account Cloud thread sync).
- `upstream/cloudroom/previews.md` — `core/docs/previews.md`, 88 lines. Artifacts (cloud previews, tunnel, pairing).
- `upstream/cloudroom/room-guide-automations.md` — `gui/packages/templates/src/templates/room-guide-automations.md`,
  88 lines. Bots: Loops, summarized in round 1.

Not copied: the organization and shared-projects scope docs the source cites (`docs/scopes/organizations.md`,
`docs/scopes/shared-projects.md`) are not in the repo at this commit; the subagents, Teleport and cloud pages live
only on cloudroom.dev.
