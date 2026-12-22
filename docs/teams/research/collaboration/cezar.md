# Cezar: teams, collaboration, projects, artifacts and remote workers

Cezar, from Open Mercato, is a web cockpit that runs coding agent CLIs in parallel, one git worktree per task. It runs
on a laptop, a VPS or a beta desktop app, with a phone app that reaches the computer through an encrypted relay. MIT.
Self-hosted by default, with a paid hosted sandbox (Open Mercato Cloud). Repo pinned at `5712d9f`. Round 1 (bots):
[../cezar.md](../cezar.md).

## Teams, spaces and workspaces

- **No users, accounts or roles in Cezar itself.** The site says there is "no cezar account and no database"
  ([site](https://cezar.run/)). State is files: project data in `.ai/cezar`, workspace settings and the project
  registry in `~/.cezar`
  ([architecture overview](https://github.com/open-mercato/cezar/blob/5712d9f2d71254af668a0449f05fac098185f588/docs/site/content/docs/04-architecture/01-overview.mdx)).
- **The unit is a workspace**: one OS user's `~/.cezar/config.json`, which holds the project registry and global
  settings. One cockpit serves that user's whole workspace
  ([server install](../upstream/cezar/README.md), [reference](../upstream/cezar/reference.md#multiple-projects-one-cockpit)).
  `CEZ_HOME` selects another workspace, so disjoint project sets on one box get separate homes that "share nothing"
  ([server install](../upstream/cezar/README.md)).
- **Sign-in for remote access is one shared HTTP login**, not per-person identity. The installer puts nginx with
  htpasswd Basic-Auth (or ngrok `--basic-auth`) in front of the cockpit; "cezar has none of its own" authentication
  ([reference](../upstream/cezar/reference.md#remote-access-host-cezar-on-a-server)). The docs mention "a shared team
  box" as a use, but nothing separates what one person can see from another
  ([server install](../upstream/cezar/README.md)).
- **One server per project.** "Only one Cezar server works on a project's tasks at a time"; a second refuses to start
  on it ([common questions](https://github.com/open-mercato/cezar/blob/5712d9f2d71254af668a0449f05fac098185f588/docs/site/content/docs/02-guides/common-questions.mdx)).
- **Capability tiers by client, not by person.** A paired phone has what a hosted cockpit has: Manager, approvals,
  starting and answering tasks, reading diffs. It cannot open a shell, edit agent config or accounts, change the
  browse root, write webhooks, or pair and remove phones ([connect a phone](../upstream/cezar/connect-a-phone.md)).
- **Relay account.** The default phone relay, run by Open Mercato, requires a confirmed email per computer. Phones work
  48 hours without one ([connect a phone](../upstream/cezar/connect-a-phone.md)).
- **Open Mercato Cloud**: per-seat plan ("1 developer seat", unlimited sandboxes), sign-in at
  `app.openmercatocloud.com` ([Open Mercato Cloud](https://openmercatocloud.com/247agentic-cear)).
- **Enterprise**: on-premises, aimed at "your entire team", waitlist only. Roles, SSO and permissions are not
  documented ([enterprise](https://cezar.run/enterprise)).

## Collaborative work

Cezar is built for one person steering many agents. Sharing with other people is not a documented feature
([site](https://cezar.run/)). What exists:

- **Review gate.** A finished run with changes waits in `review`: read the diff, send notes back into the agent's
  session, or push a draft PR. "You stay the merge button"
  ([reference](../upstream/cezar/reference.md#core-concepts)). The gate is off by default and Autonomous mode skips it
  ([review](https://github.com/open-mercato/cezar/blob/5712d9f2d71254af668a0449f05fac098185f588/docs/site/content/docs/03-features/git-and-github/review.mdx)).
- **Comments go to the agent, not to people.** Line comments in Changes join the message box; saving one "does not
  publish a GitHub review". GitHub review comments on the task's PR show on their lines; **Reply** posts with your own
  `gh` login, **Add to chat** passes a thread to the agent ([diff comments](../upstream/cezar/diff-comments.md)).
- **Hand-off between people goes through GitHub**: draft PRs and issues ("Nothing merged without you")
  ([site](https://cezar.run/)). Hand-off to yourself: Continue a task, or open the session in the CLI
  ([handoff](https://github.com/open-mercato/cezar/blob/5712d9f2d71254af668a0449f05fac098185f588/docs/site/content/docs/03-features/tasks-and-sessions/handoff.mdx)).
- **Shareable URLs.** Every repository file view is its own URL "so a view can be refreshed or pasted to a colleague",
  and All tasks filters live in the URL ([reference](../upstream/cezar/reference.md#cockpit-tour)). These work only for
  someone who has the cockpit login.
- **Team-shared settings live in git.** A team Start app recipe sits in `.ai/cezar/config.json`; a personal recipe in
  `~/.cezar/config.json` overrides it on your computer
  ([start app recipes](https://github.com/open-mercato/cezar/blob/5712d9f2d71254af668a0449f05fac098185f588/docs/site/content/docs/03-features/settings-and-projects/start-app-recipes.mdx)).
  Skills can come from a shared team skills repo, default `open-mercato/skills`
  ([reference](../upstream/cezar/reference.md#core-concepts)).
- **Attention.** **Now** lists questions, approvals, reviews, failures and important manager messages. Handling an
  item on the computer or another phone removes it everywhere; dismissals and snoozes are kept per computer
  ([mobile app](../upstream/cezar/mobile-app.md)). Managers watch projects and raise approval cards for merges,
  automations and jobs
  ([managers](https://github.com/open-mercato/cezar/blob/5712d9f2d71254af668a0449f05fac098185f588/docs/site/content/docs/03-features/tasks-and-sessions/managers.mdx)).
- **Notifications**: browser notifications
  ([browser notifications](https://github.com/open-mercato/cezar/blob/5712d9f2d71254af668a0449f05fac098185f588/docs/site/content/docs/03-features/settings-and-projects/browser-notifications.mdx)),
  phone push through the relay and Firebase (Android only; content-free
  "Cezar needs you") ([connect a phone](../upstream/cezar/connect-a-phone.md)), and opt-in signed webhooks with Slack
  and Discord receivers
  ([README](https://github.com/open-mercato/cezar/blob/5712d9f2d71254af668a0449f05fac098185f588/README.md#documentation)).
- **Presence and live co-viewing**: not documented. Every browser on the cockpit gets the same live task stream over SSE
  ([architecture overview](https://github.com/open-mercato/cezar/blob/5712d9f2d71254af668a0449f05fac098185f588/docs/site/content/docs/04-architecture/01-overview.mdx)).
- **Offline**: "There is no offline mode". The installed web app shows the last copy, marked **Cached**
  ([remote](../upstream/cezar/remote.md)).

## Projects

- **A project is a registered folder**, normally a git repo. Folders without git are accepted but run one task at a
  time ([local project](https://github.com/open-mercato/cezar/blob/5712d9f2d71254af668a0449f05fac098185f588/docs/site/content/docs/03-features/settings-and-projects/local-project.mdx)).
  Add by opening a folder, cloning with `gh`, or New project (local repo or private GitHub repo from a template)
  ([create project](https://github.com/open-mercato/cezar/blob/5712d9f2d71254af668a0449f05fac098185f588/docs/site/content/docs/03-features/settings-and-projects/create-project.mdx)).
- **Storage**: the registry is per user; per-project state stays in the repo's `.ai/cezar/`. Removing a project drops
  only the registry entry ([reference](../upstream/cezar/reference.md#multiple-projects-one-cockpit)).
- **Project settings**: General, Tracker, Secrets, External integrations, Agents, Instructions (system prompt, branch
  naming, prompt templates), Tasks, Agent config, Worktrees, Bookmarklets
  ([reference](../upstream/cezar/reference.md#multiple-projects-one-cockpit)).
- **Instructions**: global instructions apply to every task and manager and win over project, workflow and skill
  instructions; project instructions apply to all agents
  ([system prompt](https://github.com/open-mercato/cezar/blob/5712d9f2d71254af668a0449f05fac098185f588/docs/site/content/docs/03-features/agents-and-models/system-prompt.mdx)).
- **Secrets**: workspace and project secrets, encrypted, readable only by check steps or Cezar; agent sessions never
  get them ([workspace secrets](https://github.com/open-mercato/cezar/blob/5712d9f2d71254af668a0449f05fac098185f588/docs/site/content/docs/03-features/setup-and-integrations/workspace-secrets.mdx)).
- **Multiple repos**: no nesting. Free-form **tags** group repos ("a tag is a lens, not a permission"), and **All
  tasks** filters and groups across projects
  ([reference](../upstream/cezar/reference.md#grouping-connected-repositories-tags-and-the-all-tasks-page)). Managers
  span the projects connected to them; no project owns a manager
  ([managers](https://github.com/open-mercato/cezar/blob/5712d9f2d71254af668a0449f05fac098185f588/docs/site/content/docs/03-features/tasks-and-sessions/managers.mdx)).
- **Worktrees**: one per task; retention of finished trees (default 10), idle reclaim after 7 days, branch always kept
  ([reference](../upstream/cezar/reference.md#core-concepts)).
- **Overview screens**: a Dashboard across the workspace (attention, outcomes, cycle time, cost) and per-project Tasks,
  Git, GitHub, Skills, Workflows pages ([reference](../upstream/cezar/reference.md#cockpit-tour)).
- **Tracker credentials** are per project; a proposed spec adds opt-in shared connections that a project must pick
  explicitly ([shared tracker connections](https://github.com/open-mercato/cezar/blob/5712d9f2d71254af668a0449f05fac098185f588/.ai/specs/2026-11-18-shared-tracker-connections.md)).
- `CEZ_SINGLE_PROJECT=1` limits a server to the project it started in
  ([single project](https://github.com/open-mercato/cezar/blob/5712d9f2d71254af668a0449f05fac098185f588/docs/site/content/docs/03-features/settings-and-projects/single-project.mdx)).

## Artifacts

See [upstream/cezar/2026-10-22-html-artifacts-and-impact.md](../upstream/cezar/2026-10-22-html-artifacts-and-impact.md)
(implemented design).

- **Per-run artifacts folder outside the worktree** (`artifacts/<runId>/`), passed to every agent step in the system
  prompt and as `CEZ_ARTIFACTS_DIR`, so outputs stay out of commits and survive worktree pruning. Files show live in
  the task's **Assets** view.
- **Formats**: any file. HTML renders in a sandboxed iframe with an opaque origin and a CDN allowlist for scripts;
  Markdown and images use the built-in viewers; JSON and other files get a source view or download.
- **Versions**: for the impact report, each render moves the previous version to `.versions/<n>/`; the toolbar shows
  the version and a *What changed* strip. The user can ask about or correct any element from the Assets view.
- **Other outputs**: the **Notes** tab renders the agent's handoff file
  ([task notes](https://github.com/open-mercato/cezar/blob/5712d9f2d71254af668a0449f05fac098185f588/docs/site/content/docs/03-features/tasks-and-sessions/task-notes.mdx));
  attachments reach the agent as real files ([reference](../upstream/cezar/reference.md#core-concepts)); workflow
  nodes pass outputs with `{{nodes.ID.field}}`
  ([workflow outputs](https://github.com/open-mercato/cezar/blob/5712d9f2d71254af668a0449f05fac098185f588/docs/site/content/docs/03-features/workflows-and-skills/workflow-outputs.mdx));
  Preview and Design Mode attach element notes to messages
  ([design notes](https://github.com/open-mercato/cezar/blob/5712d9f2d71254af668a0449f05fac098185f588/docs/site/content/docs/03-features/tasks-and-sessions/design-notes.mdx)).
- **Publishing or sharing artifacts with other people**: not documented. Code leaves through PRs.

## Remote workers and shared cloud

See [upstream/cezar/README.md](../upstream/cezar/README.md) (server install),
[remote.md](../upstream/cezar/remote.md), [connect-a-phone.md](../upstream/cezar/connect-a-phone.md),
[mobile-app.md](../upstream/cezar/mobile-app.md) and [settings-transfer.md](../upstream/cezar/settings-transfer.md).

- **Agents run on the Cezar host**, using its signed-in CLIs; "Nothing runs on a server you don't own"
  ([reference](../upstream/cezar/reference.md#how-it-runs-agents)). The browser and phone only control. A cockpit
  does not dispatch to other machines; there is no worker pool. Not documented beyond one host per cockpit.
- **Self-hosted server**: `server-install --platform ubuntu-vps` (nginx, Let's Encrypt, htpasswd, systemd) or
  `macosx-ngrok`; `--external-proxy` for Dokploy, Coolify or Caddy; `--domain` runs several independent cockpits on
  one box. The wizard prints every privileged command and ends with an authenticated end-to-end check.
- **Phone relay**: pair the CezarBot app by QR code plus matching six digits; both sides connect out to the relay and
  traffic is Noise end-to-end encrypted. A custom relay is allowed (`CEZ_RELAY_URL`); changing relay unpairs every
  phone. The relay sees IPs, opaque ids and traffic timing only. Wire contract:
  [RELAY_PROTOCOL.md](https://github.com/open-mercato/cezar/blob/5712d9f2d71254af668a0449f05fac098185f588/RELAY_PROTOCOL.md).
- **Several computers in one app**: the CezarBot app holds several servers with an account-switcher style list (name,
  Online/Offline, count of items needing you) and a badge totalled across computers. The cockpit never learns about
  the other computers ([mobile app](../upstream/cezar/mobile-app.md)).
- **Hosted vs desktop limits**: a hosted cockpit "has no connection to a user's desktop executor", so its review and
  merge cards decline the write ([server install](../upstream/cezar/README.md)). Design Mode needs opt-in on a hosted
  cockpit ([design mode](https://github.com/open-mercato/cezar/blob/5712d9f2d71254af668a0449f05fac098185f588/docs/site/content/docs/03-features/tasks-and-sessions/design-mode.mdx)).
- **Moving between machines**: no session sync. A settings bundle exports workspace and chosen project settings,
  prompt templates and automations; it never carries secret values, tracker connections, accounts or paths. Import
  matches projects by git remote and runs only on a local cockpit
  ([settings transfer](../upstream/cezar/settings-transfer.md)). Code moves through git (fetch, pull, push in the Git
  view) ([repo sync](https://github.com/open-mercato/cezar/blob/5712d9f2d71254af668a0449f05fac098185f588/docs/site/content/docs/03-features/git-and-github/repo-sync.mdx)).
- **Shared cloud**: Open Mercato Cloud sandboxes stay online 24/7 and hold the repo, terminal and preview; Cezar runs
  Claude Code or Codex inside. $95 per seat per month after a $75 first month, with hardware and AI credits; 7-day
  free trial ([Open Mercato Cloud](https://openmercatocloud.com/247agentic-cear)). Team sharing of a sandbox is not
  documented.
- **Billing in Cezar**: none; it uses your existing subscriptions, with usage and cost per task in the Dashboard
  ([site](https://cezar.run/)). Managers can spread new tasks across Main and Backup accounts and move a task to another
  account at a usage limit
  ([managers](https://github.com/open-mercato/cezar/blob/5712d9f2d71254af668a0449f05fac098185f588/docs/site/content/docs/03-features/tasks-and-sessions/managers.mdx)).
- **Offline**: tasks keep running on the host when clients close; scheduled tasks need the server running at start
  time ([reference](../upstream/cezar/reference.md#cockpit-tour)).

## Upstream docs copied

- `upstream/cezar/reference.md` — `docs/reference.md`, 1,582 lines. Projects, remote access, how agents run, cockpit
  tour; also the round 1 source.
- `upstream/cezar/README.md` — `docs/server-install/README.md`, 97 lines. Remote workers (self-hosting, workspaces per
  `CEZ_HOME`).
- `upstream/cezar/remote.md` — `docs/site/content/docs/03-features/settings-and-projects/remote.mdx`, 32 lines. Remote
  workers, offline cache.
- `upstream/cezar/connect-a-phone.md` — `docs/site/content/docs/03-features/setup-and-integrations/connect-a-phone.mdx`,
  104 lines. Remote workers (relay, pairing), teams (relay account, phone capability limits), notifications.
- `upstream/cezar/mobile-app.md` — `docs/site/content/docs/03-features/setup-and-integrations/mobile-app.mdx`, 83
  lines. Multi-device switching, Now list, collaboration across devices.
- `upstream/cezar/settings-transfer.md` — `docs/site/content/docs/03-features/settings-and-projects/settings-transfer.mdx`,
  51 lines. What moves between machines; project settings.
- `upstream/cezar/diff-comments.md` — `docs/site/content/docs/03-features/git-and-github/diff-comments.mdx`, 36 lines.
  Collaborative work (comments, GitHub review threads).
- `upstream/cezar/2026-10-22-html-artifacts-and-impact.md` — `.ai/specs/implemented/2026-10-22-html-artifacts-and-impact.md`,
  517 lines. Artifacts (storage, formats, sandboxing, versions).
