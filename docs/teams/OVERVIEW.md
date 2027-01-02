# Projects, teams, bots and artifacts

This design describes how members of a project can work together while keeping their own sessions, drafts and bot memory private. It covers the proposed product, including features that have yet to ship. James and Olivia are fictional project members.

## How to read the design

**Confirmed** and **clarified** describe product decisions. **Default** marks an accepted starting point. **Proposed** and unlabelled text describe options to test. **After first release** marks later work. The numbered decisions (D) and proposals (R) are identified alongside the rules they describe. A proposed change leaves the confirmed rule in place until accepted.

- Start with the [first walkthrough](JOURNEYS.md#first-walkthrough). Create a project, start a session, then ask a specialist a question from Home.
- Use the [53 journeys](JOURNEYS.md#coverage-by-user-goal) to compare the design with the [Projects, bots and artifacts simulation](https://github.com/qlan-ro/mainframe/pull/1340). The coverage table describes one revision of that prototype.
- Follow [the same work across devices and accounts](INTERACTIONS.md) to check what happens when access, files or instructions change.
- See [Bots](bots.md) for private conversations, shared specialists and delegation.
- See [Remote workers and shared cloud](workers.md) for who can run work, who pays, what Cloud reads and what happens offline.

## Where we start

New Session already offers recent sessions and open tasks. [PR #1136, Propose a project overview for new sessions](https://github.com/qlan-ro/mainframe/pull/1136) merged a proposal board only. Keep the compact composer and shortcuts. Test a separate Project Home against the old proposal before extending it. Starting a direct provider session must stay easy even when project data fails to load.

**Project creation and direct sessions (D36, D37, D40 and D41, confirmed).** Project creation skips provider sign-in. Several projects can use the same folder. They see the same files on disk and keep separate sessions, membership and bot memory. Removing a folder from one project leaves it available to the others. Global **New session** opens **Choose a project** with nothing selected (D49). Choose a project or **No project** to open the composer. **No project** has no separate sidebar row or plus button. Sessions created this way remain listed by title (D56). The plus beside a project's **Sessions** opens the composer directly in that project. **Run on** is the only addition to the existing composer. Choose a bot from its project in the sidebar.

**Project sidebar (D41, D51, D53 and D54, confirmed).** Start with **New session**, then **My Work**, then **Projects**. The rail shortcut keeps My Work available when the sidebar is collapsed. Keep session search in the title bar only. The **Projects** header has a filter button for selecting the projects to show. Click a project name to open its Home. Each project contains **Bots** and **Sessions**, in that order. The first row under Bots reads **Coordinator** and opens the same Home. Selecting a specialist resumes your one direct conversation with that bot in the project (D55). The bot row has no new-chat action. Coordinator requests stay separate. Select a session to resume its transcript. Sessions has grouping and filtering controls. See [J53](JOURNEYS.md#project-sidebar) and [the Raycast comparison](research/collaboration/raycast-agents.md) for the proposed layout and privacy checks.

## Proposed first journey

Start with continuity across two ordinary sessions on This Mac. James can turn a file into a private draft, delete the original and continue editing in another session. He needs neither Cloud nor a repository. The [proposed sequence](JOURNEYS.md#coverage-by-user-goal) adds teams, review and remote workers later. Voice, public publishing, alternative stores and billing remain separate.

## Design rules

These rules apply across projects, including projects with no repository.

**One project ID (default).** Each project gets one permanent ID when it is created, before any sign-in. Membership, repositories, folders and worker bindings refer to it independently. Moving to Cloud keeps it.

**What a run records (default).** A template supplies instructions and skills. A bot has a home worker. A run records the requesting person, bot revision, worker, provider account and permissions. Task assignee, bot creator, worker owner and payer are recorded separately. Reassigning a task never transfers a live session, an approval or a provider login.

**Separate grants (default).** Tasks, artifacts, individual sessions and execution each have their own grant. Mainframe checks the grant on every read, including search results, counts and notifications.

**Work outlives its worker (default).** Published deliverables and reviews stay available when a worker disappears. Session history stays unavailable until its worker returns.

## Teams and membership

The design draws on [Vibe Kanban's team model](research/upstream/vibe-kanban/team-members.md) with two roles, email invitations that expire after seven days, and past contributions kept when someone leaves.

**Roles (confirmed).** A project has two roles. An Owner invites and removes members by email and manages shared settings and deletion. A Member edits all shared work. The last owner names a successor before leaving. Finer roles and approval workflows are later options.

**Optional account (confirmed).** Local projects, This Mac and personal remote workers work without a Mainframe account. Mainframe Cloud sign-in is needed for Cloud projects, collaboration and project workers. See [D43](workers.md#remote-workers). Provider sign-in stays separate. Private data stays separate per account, and Mainframe never attaches local projects to a different account without asking.

**Account avatar (D50, confirmed).** The last icon on the left rail opens **Account and workers**, even with the sidebar collapsed. It matches the other monochrome rail icons when signed out and shows the member's coloured avatar when signed in. The connection indicator shows network status separately.

**First Cloud sign-in (confirmed).** Signing in links no local project. Each project moves to Cloud only when the member chooses.

**Inviting someone to a local project (confirmed).** The first invitation moves the project to Mainframe Cloud once, in place, with its ID, shared tasks, published artifacts and approved configuration. Before confirming, the owner sees the exact list of what members will see and what stays private. Private artifacts, personal todos, credentials and existing sessions stay private, and session history stays on its worker. A failed invitation can be retried on its own without copying data again.

**Membership lifecycle (confirmed).** An invitation is bound to a verified account and expires after seven days. Owners see pending invitations above the member list and can revoke them. New members see shared tasks, comments, reviews and every published artifact version. A whole-project share includes new members. A share with selected members includes only the named recipients. Reading history requires a reachable source and, on a project worker, current worker access. Removing a member revokes their access, including individual shares, and returns their unfinished assignments to the project unassigned. They keep forks they already made, and [revocation](workers.md#shared-cloud) clears their cached shared content. Someone who rejoins gets a fresh membership without earlier individual shares. Past attribution stays.

### How Mainframe differs

- **Per project.** Vibe Kanban grants access to a whole organization. Mainframe assigns roles separately for each project.
- **Moving to Cloud.** Signing in links nothing. A local project moves to Cloud through its first invitation, after the owner reviews what will be shared.

## Collaborative work

The design draws on [Vibe Kanban](research/collaboration/vibe-kanban.md), where people collaborate on issues and agent conversations stay on the machine that ran them, and [Traycer's sharing](research/upstream/traycer/sharing.md), where collaborators view or clone an agent session without controlling it.

**Collaboration (clarified).** People collaborate on shared tasks, issues and published artifacts through comments and reviews, plus reviewed session shares and shared bot sessions. General messaging stays in tools such as Slack or Teams. Work with an agent keeps the name "session". Shared chat rooms with humans and bots are out of scope.

**Assignment and review (default).** One person owns the next step of a shared task. Assignment and mentions notify that person. Starting an agent is a separate action. A review applies to one revision, and a newer deliverable needs a fresh review.

**Session privacy (confirmed).** Ordinary sessions and private bot conversations start private. Sharing a deliverable leaves them private. Sessions with a shared project bot are visible from the first message to project members with access to its worker (D35). A shared task can show its own status.

**Sharing a private session (D7, confirmed).** The Project Home conversation is never shared. To share a private conversation, the owner branches a session, reviews the branch and shares it with the whole project or one or more selected members. Sharing the branch grants no access to delegated sessions. Private children stay private. Before sharing, Mainframe warns that viewers will see the entire branch transcript, including private content already quoted, and can keep independent forks. Viewers read the full history and follow new messages live. They can't direct the agent, approve actions or stop the run. The owner can revoke access.

**Revocation and forks (confirmed).** [Losing worker access](workers.md#project-worker-isolation) also ends sharing of the owner's sessions on that worker, even if a run continues. If restricted material, such as a private artifact or a restricted issue, is about to enter a live shared session, Mainframe pauses and asks the owner first. A viewer can fork the session into a private one with their own provider. The fork copies the visible messages through the last completed turn and rechecks access to each attachment. It copies no credentials, permissions, memory or ongoing delegations, gets no later messages, and survives revocation of the original.

**Where viewers connect (R3, proposed).** Share a read-only view of the branch from its original worker. The viewer needs project membership and must belong to the chosen audience. Viewing a branch on a personal worker requires no pairing. A project worker still requires existing worker access. The source must be online. See [the six sharing cases](JOURNEYS.md#who-can-follow-a-shared-session).

### Issues and planning

**First release (confirmed).** Native shared issues with assignment, comments and review. The external tracker board and the full daily planner ship later.

**My Work (confirmed).** Mainframe keeps a private daily list for each person across all projects. A personal todo can stand alone or link to a project. Linking doesn't share it. My Work is a candidate for the personal Home screen. The prototype can keep the current startup destination for now.

**Daily planning (after first release).** Assigned to me lists issues assigned to the member across projects and connected trackers. Each member curates Today with personal todos, follow-ups and any issue they can access. Adding an issue creates a private reference, with private notes, subtasks and agent sessions, without changing the issue.

**Project issues (after first release).** A project can use several issue sources at once, with one default for new issues. A unified board shows a source indicator and common status groups, and each tracker keeps its own board and workflow. Mainframe reads external issues through the member's account. It can't create, edit, move, assign, comment on or close them. Agents may update an issue through their own authorized tools. Mainframe doesn't delegate writes. Personal todos stay independent.

**Issue board and New issue (after first release, to settle in the prototype).** Start with native issues plus one read-only external tracker, though the model allows several. Issues keep their original statuses and group under Open, In progress, Review, Closed and Unmapped. When the default tracker is external, New issue opens that tracker's own form.

**Tracker access (after first release).** The project defines which trackers and boards it uses. Each member connects their own account and sees only what that account can access. There are no shared tracker accounts. Members without a connection can still work and see a Connect your account action. Inaccessible issue links show a restricted reference without title or contents. Information someone puts in a published artifact is visible to the project, but publishing doesn't grant access to the underlying issue.

### How Mainframe differs

- **One reviewed branch.** Traycer lets each person share all their current and future agents in a cloud task. Mainframe shares one reviewed branch, never Home, with the project or selected members. Viewers follow it live, its history stays on its worker, and forks are independent.
- **Restricted material pauses.** Mainframe asks the owner before restricted material enters a live shared session.

## Projects

The design draws on [Claude Projects](research/collaboration/claude-projects.md) with one continuous coordinator conversation beside an overview, separate threads that report back, and instructions, files, memory and optional repositories.

**Project definition (confirmed).** A project is a place for one or more people to work together on any kind of work, including research, accounting and software development. A repository is optional. A project must be useful without a team of agents. People can choose to add one. Human collaboration belongs in the project model regardless of when it ships. A project coordinator handles everyday project questions, such as finding brand assets. Specialists are optional. Project discussions get their own sessions, so a long discussion stays out of the personal assistant's thread.

**Templates and bots (D33 to D35, confirmed).** A project can share a reusable template or a bot. A template lets members create independent private bots on personal workers. A shared bot lives on a project worker. Authorized members connect to its shared memory, files and transcripts there. Each session identifies its initiator. Other authorized members can read new messages and see replies as the bot writes them. By default only the person who started the session can send messages or approve actions. They and the project owner can stop it. A member's runs and schedules end with their access. See [Bots](bots.md#product-rules).

**Bots away from the Mac (D57, confirmed).** Choose a default personal worker and override it for individual private bots. The coordinator can run on a personal server while the Mac sleeps. Pocket opens the same conversation by connecting to that server. Connect a project worker alongside it for shared bots. Changing the default never moves a conversation. [Workers](workers.md) covers availability and access.

**Project Home (confirmed).** Each member gets a private bot from the project's coordinator template. Home shows the project overview beside one continuous private conversation with that bot. A member can branch a topic into a dedicated session with its own history. Returning to Project Home always opens the Home conversation, even when the member worked in a branch more recently. The [coordinator rule](bots.md#product-rules) calls for archiving the conversation on a coordinator change. [R14](bots.md#updating-the-coordinator) proposes keeping the chat on instruction edits and starting fresh only on replacement.

Cloud projects add members, sharing and shared workers to the same page, and Home shows shared results even when the conversation's worker sleeps. Keep Needs attention, Tasks, Artifacts and Activity visible beside the conversation. Omit the Decisions card and numbered decision tracking. Use chat for project knowledge. The composer keeps @ mentions and has no suggested prompts. Use **Fork from here** below a reply to branch. A clickable **Forked into** marker under that reply reopens each branch (D45–D47).

**Repositories and folders (default).** A project can attach repositories and folders. Neither is required. When an adapter needs a directory, Mainframe gives the project a managed scratch folder. Mainframe suggests which local checkout matches a repository and the member confirms it. Each session selects the repositories it uses. Nested projects keep their own IDs. Existing repository protections still apply. See [R9](workers.md#which-files-a-remote-session-uses) for proposed handling when a selected folder exists only on another machine.

**Working across machines (D31 and D32, confirmed).** Opening a session from another device leaves it running on its worker. [Delegate a job or move the session](workers.md#delegate-or-move) when another machine needs to do the work. Delegating uses the destination's own working files. Moving takes the conversation and Git changes once, leaving the original session read-only. Neither keeps folders in sync.

**Personal memory (confirmed).** Each member has private global memory for preferences and habits, plus private memory per project for working context and unfinished ideas. **My Work → Memory** shows only global preferences. **Project Settings → Private memory** shows only that member's memory for the current project (D52). Members can inspect, edit and delete entries in either scope, independently of their provider. Memory stays on the member's machine. [R11](INTERACTIONS.md#x07--coordinator-memory-on-another-device) proposes how to continue on a different device.

**Session context and project knowledge (confirmed).** Session context stays with its conversation. The coordinator can remember preferences and useful information across the member's own sessions, privately. Project knowledge (decisions, rules, documentation, conventions) is available to members and their agents. Anything promoted from a private session needs the member's explicit confirmation of the wording. Giving the exact wording in a request to share it counts as confirmation.

**Session controls (D44, confirmed).** The transcript starts directly below the tabs. Agents follow Mainframe's system prompt or the user's instructions to save knowledge and delegate work. There's no session action row, text selection prompt or delegation picker. Existing tool permissions still apply.

### How Mainframe differs

- **Shared project, private coordinator conversations.** Claude's coordinator projects belong to one user. A Mainframe project is shared, and each member gets their own private coordinator conversation.
- **Memory has an owner.** Personal memory stays on the member's machine. Bot memory stays with the bot on its home worker.

## Artifacts

The design draws on [Paradev Pages](research/upstream/paradev/pages.md). An agent offers to publish its work at a stable link where teammates can comment. Each update keeps earlier versions available.

**Shared library.** Publishing places an artifact in the project's shared library, visible to every member and organized in folders. Publishing leaves the audience of the source session unchanged. Task visibility is a separate decision.

**Creation (confirmed).** Agents create artifacts directly for the member they work with, including from an existing file on request. New artifacts are private drafts. Creating one from existing files takes an independent copy of the selected files on the same worker. Edits never propagate between the draft and the originals. Agents never publish a new artifact or an update automatically. When a member asks an agent to publish, Mainframe shows the artifact, destination folder and changes, and the member confirms.

**Discovery in private sessions (confirmed).** Agents can search the project's shared library and the requesting member's permitted private artifacts. On project workers, D20 requires a specific reference for each personal item. Members can reference an artifact or a specific version in a session. Both work across providers and respect access. In a live shared session, the owner is asked before the agent reads a private artifact, with a note that viewers may see quoted material. Consent to read doesn't publish the artifact or give viewers access.

**Shared bot output (R13, proposed).** Everyone with bot access can already read its working files and transcript. A member can create an independent private draft from a shared file on that worker. Only the member can publish it. Keep private drafts out of the shared bot's context.

**Formats (confirmed).** Any file type. Built-in editing and previews start with Markdown and HTML. An artifact can be one file or several. A prototype with HTML, CSS, JavaScript and images has one identity and one version history, and publishing or restoring applies to the whole set.

**Interactive HTML (confirmed).** HTML previews run isolated. Network access, saved data and actions in the app are off by default. Each extra capability needs permission for one version and one viewer.

**Publishing (confirmed).** Every member can edit shared artifacts and publish updates without another member's approval. Each member edits a private draft from a published version. Readers see the latest published version. Publishing sends the whole file set as a new version at the same link, and each version also has its own fixed link. Each publication records who, when and what changed. Members can compare versions, and publishing a restored draft creates a new version.

**Overwrite or cancel (D38, confirmed).** If James publishes v2 while Olivia edits v1, her next Publish offers **Overwrite** or **Cancel**. Overwrite publishes her full draft as v3. James's changes stay in v2 and may be absent from v3. Cancel keeps v2 current and her draft private. Comparing versions is optional. Reconnecting never publishes.

**Proposed safeguard.** Confirm against the version named in the prompt. If the current version changes again, ask again before replacing it. Concurrent edits to one private draft still follow A2.3.

**Comments (default).** A comment attaches to one published version. Only people can resolve threads.

**Archive and deletion (default).** Archiving keeps the history and links. If permanent deletion ships later, it needs an owner's confirmation and leaves a reference marked unavailable.

### How Mainframe differs

- **Private until a person publishes.** Paradev defaults to organization visibility and lets listening agents republish. Mainframe starts every artifact as a private draft, a person confirms each publication, and each member's draft stays independent.
- **Any files, locked-down HTML.** An artifact can be any set of files with one history, and interactive capabilities are granted per version and viewer.

### First journey under review

**A1 · From a working file to a private draft (proposed first step).** James asks the coordinator to turn an existing project file into an artifact. He opens the draft, edits it and returns from another session on the same worker. Start on This Mac. Repeat on a remote worker when per-session worker selection is available. Neither case requires inviting a teammate.

**D16 · Confirmed.** [The creating worker keeps the draft](workers.md#remote-workers). A remote draft stays there when opened from the Mac. Reconnecting never publishes it.

**D17 · Confirmed.** The draft survives renaming, replacing or deleting any source file. This applies to the whole file set of a multi-file artifact.

| Scenario | Action | Observable outcome |
| --- | --- | --- |
| A1.1 | James turns `launch.md` into a draft and edits its headline. | Only James sees the draft. The original headline stays unchanged. |
| A1.2 | Another session replaces the original with internal notes, then deletes it. | James reopens the draft in a second session on the same worker. Both the draft and publication review show his edited headline without the internal notes. Nothing publishes automatically. |
| A1.3 | The worker disconnects before James opens the link. | The link shows unavailable until the worker returns. No persistent Mac copy appears. A previously published version remains readable in Cloud. |
| A1.4 | James creates a draft from an HTML page, stylesheet and image. Another session renames the stylesheet and removes the original image. | The draft still renders with its own stylesheet and image. |
| A1.5 | James asks an agent on his Mac to revise the draft on his personal server. | The agent updates the original draft there. James sees the edit in both sessions without switching workers. Olivia still cannot find it. |
| A1.6 | James opens a session hosted on his personal server from his Mac without moving it. | The same history opens and execution stays on the server. If the server goes offline, the session becomes unavailable. |

**D18 · Confirmed.** [Personal workers](workers.md#remote-workers) give the member and their agents the same access to their own items as a single worker. A [project worker](workers.md#project-worker-isolation) requires an explicit reference to each personal item (D20).

**Prototype gap.** The [prototype at `135069c72`](https://github.com/qlan-ro/mainframe/tree/135069c72545ce84f957d9e6805a7eac26a75ab0/design/canvas/proposals/projects-collab) assumes a draft is saved on the Mac when publication fails offline. Test the Mac and worker disconnecting separately. Show the actual draft location.

**E1 · Untested.** On a disposable worker, repeat A1.1 to A1.6 with fictional files. Inspect the original and draft contents after each action and after restarting the client. Verify that only the worker stores the remote draft. A failed remote check blocks remote editing only. The existing Claude artifact preview cache and the Markdown store proposed in [Project-scoped todo store and local project documents](https://github.com/qlan-ro/mainframe/pull/1098) do not establish this behaviour.

### A2 · Finding and editing private drafts across workers

**D28 to D30 · Confirmed.** Starting a draft by clicking Edit on a published artifact uses This Mac. An existing draft stays on its worker. Previously seen remote drafts remain listed by name while offline. The author and an agent can edit concurrently. A stale save never overwrites newer work.

| Scenario | Action | Observable outcome |
| --- | --- | --- |
| A2.1 | Olivia opens the published launch note and clicks Edit on her Mac with no draft. Two servers are available. | A private draft opens on This Mac without a worker picker. Olivia can edit it with both servers offline. James still sees the published text. |
| A2.2 | Olivia's agent created a second artifact on her server. She saw its name before it disconnected. | Only Olivia sees the name and offline status in her library. Opening, searching its contents and editing require the worker. After reconnect she opens the same draft. Losing access removes even the cached name. |
| A2.3 | Olivia and her agent start from draft revision 4. The agent saves first. Repeat with Olivia saving first. | Both can edit. The first save creates revision 5. The second editor sees the conflict and can compare and reconcile the unsaved changes with revision 5. Neither edit is silently lost. No published version changes. |

**E3 · Untested.** Repeat A2.1 to A2.3 with two independent editors. Restart the client while the server is offline and inspect local storage for a unique phrase from the remote draft body. Only its metadata may persist. Race the saves on different files of one bundle and verify the whole revision stays consistent. Prove this separately from a stale publication against a newer shared version.

## Checks to run

Use the [connected replay](JOURNEYS.md#connected-replay-and-acceptance) to test the interactions. The [experiments](INTERACTIONS.md#experiments) check which data actually moves between clients and workers.

- **Delegation.** Two members create private specialists from one template. With Ask first, declining a coordinator proposal starts no work and approving starts one run. In every mode, sending a selected private @mention starts exactly one consult immediately (D58). With Manual, the coordinator waits for an explicit request. A direct specialist session opens in every mode. A consult sends only the question and selected references and leaves the specialist's other sessions unchanged. Stop reaches every child session. After first release, test Automatic's allowance and a three-bot thread ending in a synthesis.
- **Bot access.** Create a specialist without a project and a private specialist for project A. The owner can ask both in A and only the first in B. A teammate sees neither. Sharing a reviewed template in A lets them create a separate bot there. Compare [shared Designer sessions](JOURNEYS.md#templates-and-shared-bots). Two members on different providers ask the coordinator about a shared convention and a restricted issue. Both get the convention. Only the member with tracker access gets the issue. Neither inherits the other's settings, memory or sessions.
- **Handoff privacy.** Mention a private appointment and a project issue in one personal session, then try each handoff. Only the issue reaches the coordinator, and the personal thread stays usable.
- **Sign-in and invite.** On a fresh install and after an upgrade, open a local project and start a session without signing in. Signing in links no local project. Cancelling sign-in or the invite review leaves the project local and usable and sends nothing. On confirmation, the teammate's view matches the review, IDs and the owner's links survive, a checkout can be relinked, and another project can't read results by matching a path.
- **Two-window journey.** Two local apps sign in separately, and access changes only when the invitation is accepted. One member publishes a private artifact. The other comments, edits, republishes and reviews. Both windows agree on history without sharing private drafts or source sessions. Revoking access shows what each side keeps.
- **Offline conflict.** Edit a shared artifact on both sides while one member is offline, publish from the other, reconnect. Try Cancel first, then Overwrite. Check that Cancel keeps the draft private, Overwrite creates one new version and both earlier versions still open. Repeat after access is revoked. The shared cache clears and the derived draft goes into quarantine.
- **Workers.** While signed out of Cloud, connect a personal server, install a worker and authenticate a provider. Run a session and reopen it after signing in to Cloud and signing out again. Every member can run on a project worker until an owner removes them, and a personal worker never appears for anyone else. A worker session runs alongside a local one, a remote run survives a client disconnect, a retried request produces one result, and a disconnected worker's history stays unavailable. Check [member isolation and revocation](workers.md#project-worker-isolation) separately from disconnecting.
- **Project Home.** Branch from the coordinator into a session and follow up there. Home still opens the original conversation, the branch stays reopenable, another member sees their own conversation, and sharing the branch leaves Home private. A decision saved in one session works in another without its transcript. Catch-up links open the exact todo and revision, and New Session stays usable when a list fails.
- **Local continuity.** Reopen a pinned result from another session after deleting its source, and check concurrent edits.

## References

- [Synara Mates](synara-bots.md) informed the bot design.
- [Glasshouse](https://www.harssha.com/blog/glasshouse.md), studied for this work.
