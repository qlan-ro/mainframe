# What Mainframe's design is missing: collaboration, projects, artifacts and workers

This checks [OVERVIEW.md](../OVERVIEW.md) (sections Projects, Sessions, Workers and devices, Artifacts, Personal
planning and issues) against round 2 of the research. The tables are in
[COLLABORATION-COMPARISON.md](COLLABORATION-COMPARISON.md). Each gap says who already does it, how, and the default we
recommend. Product names link to their file in [collaboration/](collaboration/), which has the sources. Bot gaps from
round 1 are in [COMPARISON.md](COMPARISON.md).

## Workers and devices

The overview settles who owns a worker and that Mainframe installs and pairs it. It doesn't say how pairing works,
what the Cloud can read, or what happens to credentials, offline workers and moving sessions. Most of the gaps are
here.

1. **Pairing and connection direction.** Most products have the worker dial out, so it needs no inbound port:
   [Multica](collaboration/multica.md), [Paperclip](collaboration/paperclip.md), [Omnara](collaboration/omnara.md),
   [CodeLayer](collaboration/codelayer.md), and [Claude Projects](collaboration/claude-projects.md)' self-hosted
   runners. Pairing uses a short-lived code checked against a fingerprint ([Synara](collaboration/synara.md): 9 minutes;
   [MonoCode](collaboration/monocode.md): 15 minutes; [Cezar](collaboration/cezar.md): QR plus six digits). The result
   is a credential per client that can be revoked on its own ([Orca](collaboration/orca.md), MonoCode).
   **Default:** the worker connects out to Mainframe Cloud. It pairs with a one-time code bound to the account and the
   personal or project scope. Every client and worker gets its own revocable credential.

2. **What the Cloud can read.** The overview says the Cloud helps clients find workers and keeps no transcripts. It
   doesn't say whether the Cloud sees the traffic. [Cate](collaboration/cate.md), [CodeNomad](collaboration/codenomad.md),
   [Traycer](collaboration/traycer.md), [Vibe Kanban](collaboration/vibe-kanban.md) and
   [OpenChamber](collaboration/openchamber.md) relay only ciphertext. In [T3 Code](collaboration/t3-code.md), T3 Connect
   brokers credentials but isn't in the data path. **Default:** encrypt end to end between client and worker. The
   Cloud relays ciphertext and handles identity and discovery.

3. **Credentials on project workers.** The overview lets project workers use accounts connected for the project,
   including a member's own subscription. [Paradev](collaboration/paradev.md) warns that a member granted a host
   "reaches everything the host can", including agent sign-ins. Others keep secrets off the machine:
   [Happy](collaboration/happy.md) Cloud, [cmux](collaboration/cmux.md) and Paradev inject tokens through a proxy;
   [Zeron](collaboration/zeron.md) uses a vault that hands out short-lived grants. Sharing a
   [Multica](collaboration/multica.md) runtime never shares the tool's login. **Default:** each member's runs on a
   project worker use a separate OS user and home, so no member can read another's provider credentials. Proxy
   injection can come later.

4. **Access grants and revocation.** The overview has two kinds of worker: personal, and project (any authorized
   member). Finer grants exist elsewhere: Multica (private, public, chosen members), [bb](collaboration/bb.md) box
   (everyone, named members or read-only; losing access stops that member's runs),
   [Paseo](collaboration/paseo.md) (Hub may execute only after the machine's owner grants it on that machine), Omnara
   (org machines granted per project). Synara has a single switch that shares a host with the whole org. **Default:**
   a project worker serves the members its owner grants (all by default). The owner can pause access from the worker
   itself, and revoking a member stops their running jobs.

5. **Permission ceiling per worker.** [bb](collaboration/bb.md) caps every thread on a machine at an owner-only
   `maxPermissionMode`. [TUIOS](collaboration/tuios.md) lets each machine decide what linked machines may do. Paseo
   intersects the caller's grants with the link's authority. The overview puts spending and model limits out of
   scope but says nothing about permission modes. **Default:** the worker owner sets a maximum permission mode, and no
   session or delegated job can exceed it.

6. **Moving a session onto a worker.** The overview covers reopening a session from another computer while it stays
   on its worker. It doesn't cover moving a local session to a worker before the Mac sleeps.
   [OpenChamber](collaboration/openchamber.md) moves the conversation, tracked patch and untracked files, gives the
   session a new id, redirects old links and refuses busy sessions. Synara copies a settled chat plus commits and
   changes into a new worktree, using an idempotent operation id. [Cloudroom](collaboration/cloudroom.md) teleports in
   both directions and puts conflicting files in `.cloudroom/teleport/`. [Happier](collaboration/happier.md) keeps the
   session id. **Default:** "Move to worker" applies only to settled sessions. It copies the transcript and uncommitted
   work into a new worktree on the worker and leaves the source read-only with a link to the copy.

7. **Messages and jobs for an offline worker.** The overview says history opens only while the worker is reachable,
   and that approvals wait. Others queue work durably: [Zeron](collaboration/zeron.md), CodeLayer and Paseo hold sends
   for an offline host. [Agent Deck](collaboration/agent-deck.md) and MonoCode retry under an idempotency key and mark
   uncertain deliveries. [Kandev](collaboration/kandev.md) lets tool calls wait out a 15-minute offline budget.
   [Traycer](collaboration/traycer.md) shows a read-only published copy while the host is offline. **Default:** queue
   delegated jobs and messages in the Cloud with an idempotency key and a visible "waiting for worker" state, and
   expire them after a set time. Keep no transcript copy, per the confirmed decision.

8. **Shared environment definition.** The overview says jobs reuse installed dependencies, but nothing defines the
   environment. Claude Projects owners create org-shared cloud environments and can turn personal ones off. Cloudroom
   has one org-wide Cloud environment (keys, MCP addresses, extra repos, setup script). Paradev's "Save as environment"
   snapshots a workspace. cmux proposes environment revisions with credential references. **Default:** a versioned
   project environment (setup script, environment variable references, network policy) that project workers apply.

9. **Placement.** OpenChamber sends agents to the opted-in machine with the most free slots, under an "Agents at once"
   cap. T3 Code weights machines (Prefer, Normal, Less often, Manual only) and learns which go offline. TUIOS picks a
   machine that is signed in and under its usage limit. **Default:** the member picks the worker. The choice is
   remembered per project, with no automatic placement in the first release.

10. **Hosted or bring-your-own sandboxes.** In the overview, the user always supplies a server. Several products run
    sandboxes that sleep when idle: [Agent Orchestrator](collaboration/agent-orchestrator.md) (BYO Daytona or E2B,
    keys held in the control plane), bb (Modal: pauses after 15 minutes with a snapshot), Zeron (one sandbox per
    session, up to 5 awake), [Ghostex](collaboration/ghostex.md) and [PandaCode](collaboration/pandacode.md) (in the
    user's own cloud account). Agent Deck accepts any provider through a JSON stdin/stdout contract. **Default:** not in
    the first release. Keep the worker interface narrow enough that a sandbox provider can implement it later.

## Sessions

11. **What viewers may do.** The overview gives viewers read-only access and a fork. Others go further: Happier
    (View, Edit, Manage, plus a separate switch to approve), Agent Orchestrator (a turn lease with Request turn and Take
    over), CodeLayer (time-limited multiplayer prompting with attributed messages), Omnara (queued or steering input).
    T3 Code and Ghostex let guests write messages that wait as Requests until the owner sends or declines them.
    **Default:** keep read-only. The owner-approved Requests queue is the smallest next step if viewers need a say.

12. **Handing work to another person.** The overview's fork copies the transcript. [Cloudroom](collaboration/cloudroom.md)'s
    take-over also carries the code: the new thread starts from the owner's branch with unfinished work committed as
    WIP. Agent Deck exports a redacted file. **Default:** a fork of a session on a shared worker can also branch from
    the session's pushed branch or a WIP commit, at the forker's choice.

13. **Redaction before sharing.** The overview warns that viewers see the whole transcript. Cloudroom strips secrets
    from public links, Agent Deck removes secrets, home paths and thinking blocks, and
    [Alethe](collaboration/alethe.md) runs regex redaction before display and again on save. **Default:** run a
    secret scan before sharing or forking, and show its hits in the confirmation.

## Projects

14. **One project across machines and members.** The overview tests relinking a checkout but doesn't say how a cloud
    project maps to each member's folders. Multica binds one local folder per member per daemon. Paseo's `projectKey`
    and Alethe group by normalized git remote. Nimbalyst makes every clone with the same `origin` join the team
    project. **Default:** a project has its own ID. Each member binds a folder per machine, and Mainframe suggests
    matches by git remote. A matching remote never grants membership; only an invitation does.

15. **Several repositories.** The overview makes a repo optional but doesn't allow more than one. Paperclip,
    Multica, Fusion, Kandev, Vibe Kanban, CodeLayer, T3 Code, Xum and dmux all hold several, usually with one worktree
    per repo per task. **Default:** a project holds zero or more repos. A task or session picks which ones it uses.

16. **Where project settings live.** The overview doesn't say. [T3 Code](collaboration/t3-code.md) layers settings
    (project override, environment, checked-in `t3.json`, default) and shows which layer set each value. OpenChamber
    moves each item explicitly between personal settings and a committed file. dmux and CodeLayer keep a committed file
    plus a local override. **Default:** use three layers (project in the Cloud, a committed repo file, a personal
    override) with an inspector.

17. **Restricted content inside a project.** A session can be shared with selected members. Paperclip and
    Multica support private tasks or projects with grants, CodeLayer has a private flag, and Multica has
    project-scoped guests. Omnara's operator role can run agents and approve without editing config. **Default:** keep
    selected-member session sharing. Keep project-wide work visible to every member. List guests and private tasks as later options.

## Artifacts

18. **Anchored comments.** The overview mentions comments and reviews but not what a comment attaches to.
    [Paperclip](collaboration/paperclip.md) anchors comments to passages and marks them "stale" or "orphaned" when an
    edit changes the text. Paradev pins comments to page elements and routes them to listening agents. Traycer mirrors
    threads as files that agents can only resolve. **Default:** anchor a comment to a version and a passage, and mark
    it stale instead of moving it. Agents may read comments and propose fixes, but only people resolve them.

19. **Interactive HTML artifacts.** The overview previews HTML but sets no sandbox policy. Ghostex Apps declare each
    permission in the file, and an update that adds one asks again. Kandev holds a canvas release that wants more data
    or network access until a user approves. Happy and Claude artifacts add per-artifact storage. **Default:** sandbox
    with no network or storage by default. Permissions are declared and approved per published version.

20. **Updating from the source file.** The overview lets agents create an artifact from a file. Nimbalyst's Share to
    Team keeps a link to the local file and can pull the latest shared content back into it. Cezar keeps agent output
    in a per-run folder outside the worktree, so it survives cleanup. **Default:** keep the link to the source file.
    "Update from file" creates a new private draft.

21. **Where drafts are stored.** Published artifacts stay in the project, but the overview doesn't say where private
    drafts live, or whether they survive their worker going offline. **Default:** keep drafts in the member's private
    Cloud storage, cached for offline editing, so they don't depend on a worker.

22. **Public links.** The overview leaves public publishing for later. Products that offer it limit it: Nimbalyst
    (encrypted, 1, 7 or 30 days), Ghostex (passcode and expiry), OpenChamber (link plus PIN, two days), Orca (only a
    human may enable agent publishing; unpublishing is always allowed). **Default:** project-only links first. Any later
    public link expires and can be revoked.

## Personal planning and issues

23. **One "waiting on you" list across workers.** Pocket can approve, but My Work doesn't gather what is blocked.
    [Glasshouse](collaboration/glasshouse.md) has a Needs-you queue whose cards update instead of duplicating.
    Claude Projects has Overview lanes (Waiting on you, Ready for review). Cezar's phone app totals needs-you counts
    across computers. **Default:** My Work shows approvals and questions from every reachable worker, linked to the
    exact session.

24. **Notifications that leak nothing.** [Agent Teams](collaboration/agent-teams.md) sends only fixed event labels.
    [Jean](collaboration/jean.md)'s push relay holds only the APNs key and stores nothing. **Default:** push
    notifications carry no project content, only an event type and a link.

## Decisions the owner needs to make

1. **Cloud visibility.** Should Mainframe Cloud see session traffic, or relay it end-to-end encrypted (gap 2)?
   Recommended: end-to-end encrypted.
2. **Credentials on project workers.** Can members contribute their own subscription to a shared worker, given the
   leak risk (gap 3)? Recommended: yes, only where the provider allows it, and only in a separate OS user per member.
3. **Worker grants.** Is a project worker open to all members, or only to members its owner picks (gap 4)? Should the
   owner also set a permission ceiling (gap 5)? Recommended: all members by default, revocable per member, with a
   ceiling.
4. **Moving sessions.** Do we support moving a settled local session to a worker, or only starting new sessions there
   (gap 6)? Recommended: move settled sessions; new id; source stays read-only.
5. **Offline workers.** Should the Cloud queue work for an offline worker, and how long does a queued job wait
   (gap 7)? Recommended: queue with an idempotency key; expire after 24 hours; no transcript copy.
6. **Sandboxes.** Should hosted or bring-your-own sandboxes join the roadmap as a worker type (gap 10)? Recommended:
   not in the first release.
7. **Viewer input.** Keep viewers strictly read-only, or add a Requests queue the owner approves (gap 11)?
   Recommended: read-only now; Requests next.
8. **Multiple repos.** Do projects hold several repos from the start (gap 15)? Recommended: yes, zero or more.
9. **Project settings location.** Cloud only, or layered with a committed repo file and personal overrides (gap 16)?
   Recommended: layered, with an inspector.
10. **Comments and HTML artifacts.** Adopt passage-anchored comments that go stale on edit, and per-version
    permissions for HTML artifacts (gaps 18 and 19)? Recommended: yes to both.
