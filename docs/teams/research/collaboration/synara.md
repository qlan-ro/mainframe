# Synara: teams, collaboration, projects, artifacts and remote workers

Synara is a free, MIT-licensed, local-first desktop app for coding agents, forked from T3 Code
([ADR 0010][adr10], [LICENSE][lic]), with an iPhone and iPad companion. Everything runs on the user's computers. An optional hosted account API (WorkOS sign-in) adds remote
access between computers, published Artifacts and saved Inbox recaps, mostly behind the paid **Synara Alto** plan.
Repo pinned at `9892f0a`. Round 1 covered Hubs and Mates: [../synara.md](../synara.md).

## Teams, spaces and workspaces

- **Accounts and organizations.** Every user gets a personal organization the first time they use the service, named
  `Personal — <email>`. "Teams later are the same organization with more members: an invite, not a migration"
  ([API README][api-org]). WorkOS tokens carry no org claim, so the first call returns `403 organization_required`
  and the client retries with an `organization_id`; leaving an org cuts access on the next request ([API README][api-org]).
- **Sign-in**: Google, Apple, email and GitHub through WorkOS ([remote.md][remote]).
- **Hosts are user-owned, orgs are tenancy.** A host has one discoverability switch: off means only the owner sees
  it; on means "the entire org both sees and can use it (open sessions, run agents)". No per-user grants
  ([ADR 0002](../upstream/synara/0002-user-owned-hosts-discoverability.md)). ADR 0002 says the default is on with a
  consent prompt in multi-member orgs; a later follow-up says shared-workspace links "now start private and the owner
  opts in" ([follow-ups #6][followups]).
- **What actually ships is personal.** Remote v2 is titled "Personal remote connections": a pairing code belongs to
  the computer's signed-in account and workspace, and "a different account cannot redeem the code even when both
  devices belong to the same person" ([remote-connections-v2](../upstream/synara/remote-connections-v2.md)).
- **Local data is not account-scoped.** Signing in as another account on the same install does not isolate local
  history; "do not use account switching as local history isolation" ([remote.md][remote]).
- **Spaces** are a sidebar grouping of projects; projects in no Space sit in **Void**. A remote project's Space
  placement is remembered on the controlling computer only
  ([core-concepts](../upstream/synara/core-concepts.md), [remote-connections-v2](../upstream/synara/remote-connections-v2.md)).
- Hubs are per app install: "Each app keeps its own Hubs, chats, settings, and data home"
  ([hubs](../upstream/synara/hubs.md)). Shared hubs, roles or member permissions: not documented.

## Collaborative work

- Sharing a chat or session with another person, live viewing by others, comments between people, review assignment
  and presence: not documented.
- **Element comments** on an Artifact go into the user's own composer for review before sending; they are not visible
  to others unless included in the page ([core-concepts](../upstream/synara/core-concepts.md)).
- **One person, many devices.** Connected computers share one Projects, Chats, Pinned and Activity list; remote rows
  name their computer and expose Pin, Archive and Done/Undo, which always act on the owning computer
  ([core-concepts](../upstream/synara/core-concepts.md)). Search includes remote project and chat metadata but not
  message bodies ([remote-connections-v2](../upstream/synara/remote-connections-v2.md)).
- **Hand-off between computers.** **Continue on another computer** copies a settled chat plus its commits, staged,
  unstaged and untracked changes into a new worktree on the destination. The source stays in place. The next prompt
  starts a fresh provider session with bounded context; transcripts over 1,000 messages or 512 KiB are refused; retries
  reuse an operation ID ([remote-connections-v2](../upstream/synara/remote-connections-v2.md)).
- **Hand-off between providers** in the same task and environment ([core-concepts](../upstream/synara/core-concepts.md),
  [handoffs guide][handoffs]).
- **Inbox recaps** are daily snapshots saved privately to the account, per user and workspace ([API README][api-org]).
- **Conflicts.** The file editor stops autosaving and keeps the draft when the file changed on disk
  ([core-concepts](../upstream/synara/core-concepts.md)). Hub memory writes need an expected revision and conflicts
  return an error ([hubs](../upstream/synara/hubs.md)).
- **Offline.** The local workspace stays available when a remote one cannot connect; offline linked-project catalogs
  are read-only ([remote-connections-v2](../upstream/synara/remote-connections-v2.md)).

## Projects

- **A project is one folder on one computer**, preferably a Git repository. Hierarchy: Workspace > Project > Task >
  Turn, with a Goal per task and an Environment (local checkout or worktree) per task
  ([core-concepts](../upstream/synara/core-concepts.md)).
- **Multi-folder projects**: one primary folder plus extra folders; worktree mode isolates only the primary; Git
  actions and undo cover only the primary ([core-concepts](../upstream/synara/core-concepts.md)).
- **Worktrees** start from the last picked base branch after a fetch, run the project's setup action (up to 10 min in
  the background on remote or agent-created tasks) and can be cleaned on archive
  ([core-concepts](../upstream/synara/core-concepts.md)).
- **Linked projects** group checkouts of one repository across computers. A checkout is `{environmentId, projectId}`;
  linking never moves files or chats, and a "preferred checkout is a visible preference, not execution failover"
  ([remote-connections-v2](../upstream/synara/remote-connections-v2.md)).
- **Hubs** are project-like homes without a repository: a coordinator chat, a hub folder, linked repositories,
  instructions, memory and a Git-versioned Library ([hubs](../upstream/synara/hubs.md)).
- **Studio** is the documented mode for non-code projects with checkpoints and organized outputs ([studio guide][studio]).
- Project home or overview screen: the Hubs panel (Activity, Context) for hubs; none for plain projects
  ([hubs](../upstream/synara/hubs.md)).

## Artifacts

- **Local websites.** An agent shows a self-contained HTML page with `synara_show_visual` and `website=local`;
  **Open** previews it in the right dock; **Export HTML** saves a file. No Alto needed
  ([core-concepts](../upstream/synara/core-concepts.md)).
- **Artifacts (Alto).** The agent writes a private draft with `synara_write_artifact`: one self-contained HTML file or
  JSX defining `App`, no external assets or network, 256 KiB. Drafts "belong to the chat, account, workspace and
  execution host" ([core-concepts](../upstream/synara/core-concepts.md)).
- **Publishing.** **Share → Publish page** uploads the shown revision to `https://artifacts.trysynara.com/a/<uuid>`.
  Anyone with the link can view; only the creator can publish changes. **Update public page** keeps the link,
  **Revoke link** ends it, publishing again makes a fresh link ([core-concepts](../upstream/synara/core-concepts.md)).
  Limits: 100 publications per account, 20 writes per minute, 640 KiB per document ([API README][api-art]).
- **Hub Library**: every file change is a Git commit with **History** and **Restore**, optional push to a remote
  ([hubs](../upstream/synara/hubs.md)).
- **Synara Design canvas**: named works with ordered pages and a chat panel, independent of chats, optionally tied to
  a project, stored on the execution computer; Alto only ([core-concepts](../upstream/synara/core-concepts.md),
  [design-canvas][design]).
- **Images in replies** can be retained as private snapshots on the conversation's host
  ([core-concepts](../upstream/synara/core-concepts.md)).
- Team-shared artifact libraries, roles on artifacts: not documented.

## Remote workers and shared cloud

See [remote-connections-v2](../upstream/synara/remote-connections-v2.md), [vps](../upstream/synara/vps.md) and the
ADRs ([0015](../upstream/synara/0015-host-enrollment-and-lifecycle.md),
[0016](../upstream/synara/0016-managed-cloudflare-remote.md), [0017](../upstream/synara/0017-ssh-trusted-hosts.md)).

- **Where agents run**: on the user's own computers. A host is one running Synara server, identified by its
  environment id ([ADR 0001][adr1]). Hosted sandboxes: not documented.
- **Execution stays on the host.** "Projects, provider sessions, filesystem, Git and terminals remain owned by their
  execution host." Each remote workspace runs in its own frame inside one window
  ([remote-connections-v2](../upstream/synara/remote-connections-v2.md)).
- **Transports**: loopback > LAN > Tailscale > SSH > Cloudflare, chosen by the client
  ([ADR 0016](../upstream/synara/0016-managed-cloudflare-remote.md)). The account API provisions a managed Cloudflare
  tunnel per host; the host runs a pinned `cloudflared`. Inside it, a host-specific pinned TLS 1.3 channel
  ([remote-connections-v2](../upstream/synara/remote-connections-v2.md), [cloudflare-remote][cfr]).
- **Pairing**: the owner makes a single-use code valid nine minutes; the controller compares the root fingerprint and
  requests access; the host auto-approves a same-account device with an account grant, otherwise the owner approves
  the exact device key. Connections are directional
  ([remote-connections-v2](../upstream/synara/remote-connections-v2.md)).
- **Revocation**: the host polls an authorization snapshot every 10 s; a fresh snapshot grants a 60 s lease, expiry
  closes streams ([ADR 0016](../upstream/synara/0016-managed-cloudflare-remote.md)).
- **Headless servers**: `synara auth --device-code` links a Linux VPS to the account, `synara remote code` pairs a
  phone; no inbound ports ([vps](../upstream/synara/vps.md)).
- **Desktop-managed SSH hosts** trust OpenSSH instead of the account: the desktop copies a verified runtime, the host
  "never contacts Synara's servers", and a 0600 capability file authenticates each session
  ([ADR 0017](../upstream/synara/0017-ssh-trusted-hosts.md)).
- **Agents across computers**: the MCP gateway takes an explicit `environmentId`; calls are never replayed after a
  transport failure ([remote-connections-v2](../upstream/synara/remote-connections-v2.md)).
- **Automations** can be saved on a connected computer; that host owns the scheduler and runs with the controller
  closed ([cloudflare-remote][cfr]).
- **Not available remotely**: agent browser, dev-server previews, Computer Use, device control
  ([remote-connections-v2](../upstream/synara/remote-connections-v2.md)).
- **What syncs**: navigation summaries, not transcripts; file uploads go to the owning computer. Host Secrets sync
  (E2E, [ADR 0004][adr4]) and profile sync "remain disabled"
  ([remote-connections-v2](../upstream/synara/remote-connections-v2.md)).
- **Who can use a host**: the owner; org sharing is modelled by discoverability (see Teams) but pairing is
  same-account.
- **Billing**: local use is free; "All Remote functionality requires Alto" ($9.99/month or $79.99/year); paid
  enforcement is off by default ([API README][api-bill]).
- **Self-hosting**: the account API is in the repo (WorkOS, PostgreSQL, Cloudflare) with an operator setup guide
  ([API README][api-bill], [cloudflare-remote][cfr]); a supported self-host path for end users is not documented.

## Upstream docs copied

All MIT, pinned at `9892f0a`. `docs/mates.md` was copied earlier as [../../synara-bots.md](../../synara-bots.md).

- `upstream/synara/hubs.md` — `docs/hubs.md`, 441 lines. Projects (hubs, linked repos), artifacts (Library). Round 1 bot doc.
- `upstream/synara/core-concepts.md` — `docs/core-concepts.md`, 924 lines. Projects, artifacts, multi-device lists, hand-offs.
- `upstream/synara/remote-connections-v2.md` — `docs/remote-connections-v2.md`, 352 lines. Remote workers, collaboration across devices, linked projects.
- `upstream/synara/vps.md` — `docs/vps.md`, 132 lines. Remote workers (headless Linux).
- `upstream/synara/0002-user-owned-hosts-discoverability.md` — `docs/adr/0002-…`, 10 lines. Teams (org sharing of hosts).
- `upstream/synara/0015-host-enrollment-and-lifecycle.md` — `docs/adr/0015-…`, 14 lines. Remote workers (enrollment).
- `upstream/synara/0016-managed-cloudflare-remote.md` — `docs/adr/0016-…`, 30 lines. Remote workers (transport, pairing).
- `upstream/synara/0017-ssh-trusted-hosts.md` — `docs/adr/0017-…`, 32 lines. Remote workers (SSH hosts).

[remote]: https://github.com/Emanuele-web04/synara/blob/9892f0a44dfbadbb927874b48bfa6cebf6d49402/docs/remote.md
[api-org]: https://github.com/Emanuele-web04/synara/blob/9892f0a44dfbadbb927874b48bfa6cebf6d49402/apps/api/README.md#hosts-are-account-entities-shared-through-organizations
[api-art]: https://github.com/Emanuele-web04/synara/blob/9892f0a44dfbadbb927874b48bfa6cebf6d49402/apps/api/README.md#artifact-publications
[api-bill]: https://github.com/Emanuele-web04/synara/blob/9892f0a44dfbadbb927874b48bfa6cebf6d49402/apps/api/README.md#polar--synara-alto-remote-subscriptions
[followups]: https://github.com/Emanuele-web04/synara/blob/9892f0a44dfbadbb927874b48bfa6cebf6d49402/docs/specs/remote-hosts-follow-ups.md
[handoffs]: https://github.com/Emanuele-web04/synara/blob/9892f0a44dfbadbb927874b48bfa6cebf6d49402/apps/marketing/content/docs/workflows/handoffs.mdx
[studio]: https://github.com/Emanuele-web04/synara/blob/9892f0a44dfbadbb927874b48bfa6cebf6d49402/apps/marketing/content/docs/workflows/studio.mdx
[design]: https://github.com/Emanuele-web04/synara/blob/9892f0a44dfbadbb927874b48bfa6cebf6d49402/docs/design-canvas.md
[cfr]: https://github.com/Emanuele-web04/synara/blob/9892f0a44dfbadbb927874b48bfa6cebf6d49402/docs/cloudflare-remote.md
[adr1]: https://github.com/Emanuele-web04/synara/blob/9892f0a44dfbadbb927874b48bfa6cebf6d49402/docs/adr/0001-host-equals-environment.md
[adr10]: https://github.com/Emanuele-web04/synara/blob/9892f0a44dfbadbb927874b48bfa6cebf6d49402/docs/adr/0010-attempt-based-reachability.md
[lic]: https://github.com/Emanuele-web04/synara/blob/9892f0a44dfbadbb927874b48bfa6cebf6d49402/LICENSE
[adr4]: https://github.com/Emanuele-web04/synara/blob/9892f0a44dfbadbb927874b48bfa6cebf6d49402/docs/adr/0004-e2e-encrypted-host-secrets.md
