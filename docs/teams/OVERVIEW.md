# Projects, teams, bots and artifacts

This document collects the product decisions for shared projects in Mainframe: teams, bots, artifacts, workers and personal planning. Decisions marked confirmed were agreed with the owner on 16 December 2026. Everything else is open. The interactive proposal on the canvas Proposals page (`Proposal-ProjectsBotsArtifacts`, PR #1340) is for exploring these ideas, not a spec. The tracker item is todo #574.

## Where we start

New Session already offers recent sessions and open tasks. [PR #1136, Propose a project overview for new sessions](https://github.com/qlan-ro/mainframe/pull/1136) merged a proposal board only. Keep the compact composer and shortcuts. Test a separate Project Home against the old proposal before extending it. Starting a direct provider session must stay easy even when project data fails to load.

## Open decisions

- **First problem.** Which problem is worth solving first: continuing work across sessions, deciding what needs attention, using a second machine, or handing work to another person? Test the smallest alternative inside the current app before adding new roles or navigation.
- **Projects without a folder.** Can people work without a local folder? How do existing nested projects and worktrees map to a project?
- **Revisions.** How do members link revisions and remove drafts or published work?
- **Timing.** When do we need workers, membership, review and automation grants? Voice, public publishing, alternative stores and billing are separate choices.
- **Project issues.** What does New issue do when the default tracker is external?
- **Issue board.** The exact status groups and the first tracker integrations.

## Projects

**Project definition (confirmed).** A project is a place for one or more people to work together on any kind of work, including research, accounting and software development. A repository is optional. A project must be useful without a team of agents; people can choose to add one. Human collaboration belongs in the project model regardless of when it ships. A project coordinator handles everyday project questions, such as finding brand assets. Specialists are optional. Project discussions get their own sessions, so a long discussion stays out of the personal assistant's thread.

**Project Home (confirmed).** Every project, local or cloud, opens the same Project Home: an overview next to the member's private conversation with the project coordinator. Each member has one continuous private conversation with the coordinator and can branch a topic into a dedicated session with its own history. Returning to Project Home always opens the original conversation, even when the member worked in a branch more recently. Cloud projects add members, sharing and shared workers to the same page.

**Optional account (confirmed).** People can install or upgrade Mainframe and use local projects and the built-in worker without a Mainframe account. Mainframe Cloud sign-in is needed for cloud projects, collaboration and remote workers. Provider sign-in stays separate.

**Inviting someone to a local project (confirmed).** The existing project moves to Mainframe Cloud in place and keeps its identity, tasks, artifacts and configuration. Before confirming, the owner sees exactly what members will see and what stays private. Private artifacts, personal todos, credentials and existing sessions stay private. Session history stays on its worker.

**Membership changes (confirmed).** New members automatically see shared artifacts with all published versions, the full history of sessions shared with the whole project, shared tasks, comments and reviews. Joining doesn't grant access to private content or to sessions shared only with selected members. Removing a member revokes project access, including individual shares. They keep independent forks they already made.

**Collaboration (clarified).** Members collaborate through shared tasks, artifacts, comments, reviews and visibility into agent sessions. General messaging stays in tools such as Slack or Teams. Work with an agent keeps the name "session". Shared chat rooms with humans and bots are out of scope.

## Bots

### Product rules

**One kind of bot (confirmed).** The project coordinator is a regular bot with coordination instructions. There is no separate bot type, runtime or orchestration engine for it. The personal assistant uses the same bot definition, scoped to a person instead of a project.

**Project bots (confirmed).** The coordinator and shared specialists have a name, role, instructions, skills and project knowledge in common across members. Each member chooses their own provider and model. Personal workers, including the local Mac, use the member's credentials. Project workers use accounts connected for the project, which can include a subscription a member chooses to contribute where the provider allows it. The requester's access to project data and external trackers still applies. Private memory and session history belong to the member. Project-funded autonomous agents with their own accounts remain a future option.

**Coordinator and sessions (confirmed).** A coordinator keeps its identity across many independent sessions, each with its own history. It can use project knowledge and saved decisions across sessions, subject to the member's access.

**Specialist visibility (confirmed).** A personal specialist is available to its owner in every project. A private project specialist is available only to its owner in one project. A shared project specialist is available to every member of the project. The owner can promote a private specialist to a shared one after reviewing the configuration that will be shared.

**Specialist delegation (confirmed).** Each member chooses a delegation mode for each specialist:

- **Ask first** (default): the coordinator proposes the work and waits for approval.
- **Manual**: the coordinator acts only on an explicit request from the member.
- **Automatic**: the coordinator delegates within the member's permissions and spending limits.

In every mode, members can open a direct conversation with any specialist available to them.

**Personal assistant handoffs (confirmed).** From the personal assistant, a member can ask the project coordinator a question and get the answer in the personal conversation, continue in a dedicated project session, or delegate background work and get a report when it finishes. In all three cases only the relevant context moves, and the original conversation stays private.

### How bots are implemented (proposed)

This is the working design. It follows the rules above and reuses Mainframe's existing chats, adapters and delegation instead of adding a bot runtime.

**Bot definition.** A bot is a stored definition:

| Field | Notes |
|---|---|
| `id`, `name`, `avatar` | Shown in the session list, transcript and Bots page |
| `instructions` | The bot's role, for example coordination or design review |
| `skills` | Skills the bot loads, resolved per provider |
| `knowledge` | Project folders, artifacts and saved decisions it may search, always filtered by the requesting member's access |
| `scope` | `personal`, `project-private` or `project-shared` |
| `ownerId`, `projectId` | `projectId` is empty for personal bots |

The definition holds no provider, model, credentials or memory. Those belong to the member who runs it.

**Coordinator.** A project stores `coordinatorBotId`. Every project has exactly one coordinator; "Make coordinator" moves the reference to another bot. A new project gets a coordinator built from default coordination instructions, which the owner can edit like any other bot.

**Per-member settings.** Each member stores, for each bot they can use: provider and model, delegation mode (specialists only) and their memory. Two members talking to the same bot never share settings, permissions, memory or sessions.

**Running a bot.** A conversation with a bot is an ordinary Mainframe session on the member's chosen adapter and worker. The session records `botId`. At session start, Mainframe builds the system context from the bot's instructions, the project's shared knowledge the member can access, and the member's own memory for that bot and project. The provider never learns about other members.

**Project Home conversation.** Project Home opens one long-lived session per member with the coordinator. "Branch into a session" forks it into a dedicated session with the same `botId`, using the existing fork path.

**Delegation.** The coordinator hands work to a specialist through Mainframe's existing delegation (`delegate_task`), not a new mechanism. The member's delegation mode decides whether the coordinator asks first, waits for an explicit request or proceeds. The delegated session records `botId` and a link to the requesting session, and the result returns to the coordinator like any delegated task result.

**Memory and knowledge.** Session context stays in its session. Personal memory is private, with a global scope and a per-project scope; members can inspect, edit and delete entries independently of their provider. Project knowledge is decisions, rules, documentation and conventions shared with members and their agents. A coordinator can propose a decision from a private session; only the member's explicit confirmation shares the wording they chose.

**Open implementation questions.**

- Where definitions live for cloud projects, and how local definitions move when a project moves to the Cloud.
- How skills and instructions translate per provider (Claude Code and Codex load skills differently).
- How automatic delegation enforces the member's spending limits.
- Whether the personal assistant gets its own Project Home-like surface in My Work.

### Bots in the interface

The proposal shows bots only on Project Home (the coordinator conversation) and in Settings › Bots. The next proposal rounds add:

1. **A Bots page** in the project header next to Tasks, Artifacts and Settings. It lists the coordinator first, then specialists, each with avatar, name, purpose, creator and a Chat button, and an empty state with New bot.
2. **A bot detail and editor** with name, avatar, instructions, skills, knowledge sources, default provider and model, and delegation mode. It says that the definition is shared while delegation and history are per member. Owners edit; other members see it read-only with "Duplicate as my bot".
3. **Direct specialist sessions and visible delegation.** New session gets a "With" picker (No bot, the coordinator, specialists). In the coordinator conversation, an "Ask first" card lets the member delegate or keep the work with the coordinator, and the linked specialist session appears in the session list.
4. **The personal assistant** in My Work, using the same bot definition, able to hand a question to a project's coordinator.

## Sessions

**Session privacy (confirmed).** Agent sessions are private by default. Teammates see the tasks and artifacts the owner shares, not the source session, its activity or its transcript, unless the owner explicitly shares the session. A shared task can show its own status.

**Explicit sharing (confirmed).** The owner can share a session with the whole project or with selected members. Before sharing, Mainframe warns that viewers will see the entire transcript, including private content already quoted, and can keep independent forks. Viewers read the full history and follow new messages live. They can't direct the agent, approve actions or stop the run. The owner can revoke access. A viewer can fork the session into a private session with their own provider. The fork is an independent copy: revoking access to the original leaves it intact, and it gets no later messages.

**Session history (revised).** The Mac's daemon is a local worker. For now, each worker alone keeps the conversation, activity and results of the direct sessions and delegated jobs it runs. Mainframe Cloud helps authorized clients find and connect to the worker. A client can open history only while it can reach that worker. Mainframe Cloud keeps no transcript archive. Published artifacts stay available in the project.

## Workers and devices

**Hosting (confirmed).** Mainframe Cloud is the only host for shared projects. Members join by invitation without installing a server. They can run agents locally, start interactive sessions on workers, or delegate jobs to workers. A personal worker is available only to its owner, across projects. A project worker is available to authorized members of that project. For either kind, the user supplies a server and grants access. Mainframe installs and starts the daemon, pairs the worker, verifies the connection, installs the selected provider CLIs, handles sign-in through each provider's supported flow and verifies access.

**Workers (confirmed).** Add Worker connects an existing server or a new one. One server can run several personal and project workers, each with its own environment and AI accounts. Personal workers stay isolated from other workers. Jobs on the same project worker reuse installed dependencies and build caches; concurrent jobs get separate working directories. Spending, model restrictions and concurrency controls are out of scope for now.

**Direct sessions (confirmed).** In New Session, choosing a worker uses its files, terminal and tools without first starting a local agent. The session stays in the current project and is private by default, even on a shared project worker. The choice applies to that session only.

**Across devices (confirmed).** When the Mac sleeps, its local sessions become unavailable. Sessions and jobs on a separate personal or project worker keep running. If an action needs approval, the agent waits even when every client is offline. The owner can follow progress and approve from Mainframe Pocket, then continue the same session on another computer. Sharing a session still gives viewers read-only access.

**Offline drafts (confirmed).** While disconnected, members can read cached project content, work on private artifact drafts and draft new Mainframe issues. Personal todos keep working. Agent work depends on provider availability. On reconnect, shared content refreshes and changes since drafting are flagged. The author reviews and publishes explicitly; reconnecting never publishes anything. External trackers stay read-only.

## Artifacts

**Organization.** Each person starts with private artifacts. Sharing an artifact places it in the project's shared area, visible to every member, where it can be organized into folders. Sharing leaves the source session private. Task visibility is a separate decision.

**Creation (confirmed).** Agents create artifacts directly for the member they work with, including from an existing file on request. New artifacts are private drafts. Agents never publish a new artifact or an update automatically. When a member asks an agent to publish, Mainframe shows the artifact, destination folder and changes, and the member confirms.

**Discovery (confirmed).** Agents can search the project's shared library and the requesting member's private artifacts. Members can reference an artifact or a specific version in a session. Both work across providers and respect access. In a live shared session, the owner is asked before the agent reads a private artifact, with a note that viewers may see quoted material. Consent to read doesn't publish the artifact or give viewers access.

**Formats (confirmed).** Any file type. Built-in editing and previews start with Markdown and HTML. An artifact can be one file or several; a prototype with HTML, CSS, JavaScript and images has one identity and one version history, and publishing or restoring applies to the whole set.

**Publishing.** Modelled on [Confluence pages](https://support.atlassian.com/confluence-cloud/docs/create-edit-and-publish-a-page/): readers see the last published version while editors work on a draft. Updating creates a new version at the same link, and earlier versions stay accessible.

**Editing access (confirmed).** Every member can edit shared artifacts, whoever created them. Private drafts stay private. Every member can publish updates without approval. Each publication records who, when and what changed. Members can compare and restore versions. Role-based access and approval workflows are later options.

**Independent drafts (confirmed).** Each member edits privately from a published version. If someone else publishes first, the draft stays intact and its author compares and reconciles against the latest version before publishing.

## Personal planning and issues

**My Work (confirmed).** Mainframe keeps a private daily list for each person across all projects. A personal todo can stand alone or link to a project; linking doesn't share it. My Work is a candidate for the personal Home screen.

**Daily planning (confirmed).** Assigned to me lists issues assigned to the member across projects and connected trackers. Each member curates Today with personal todos, follow-ups and any issue they can access. Adding an issue creates a private reference, with private notes, subtasks and agent sessions, without changing the issue.

**Project issues (confirmed).** A project can use several issue sources at once, with one default for new issues. A unified board shows a source indicator and common status groups, and each tracker keeps its own board and workflow. For now Mainframe only reads external issues: it can't create, edit, move, assign, comment on or close them. Agents may update an issue through their own authorized tools; Mainframe doesn't delegate writes. Personal todos stay independent.

**Tracker access (confirmed).** The project defines which trackers and boards it uses. Each member connects their own account and sees only what that account can access; there are no shared tracker accounts. Members without a connection can still work and see a Connect your account action. Inaccessible issue links show a restricted reference without title or contents. Information someone puts in a published artifact is visible to the project, but publishing doesn't grant access to the underlying issue.

## Memory

**Personal memory (confirmed).** Each member has private global memory for preferences and habits, plus private memory per project for working context and unfinished ideas. Members can inspect, edit and delete entries in either scope, independently of their provider.

**Session context and project knowledge (confirmed).** Session context stays with its conversation. The coordinator can remember preferences and useful information across the member's own sessions, privately. Project knowledge (decisions, rules, documentation, conventions) is available to members and their agents. Anything promoted from a private session needs the member's explicit confirmation of the wording.

## Checks to run

Candidate experiments. Scope and order are open.

- **Delegation modes.** Two members use the same specialist. With Ask first, declining starts no work and approving starts one run. With Manual, the coordinator waits for an explicit request. One member switching to Automatic doesn't stop the other from being asked. A direct specialist session opens in every mode.
- **Specialist visibility.** Create a personal specialist and a private specialist for project A. The owner sees both in A and only the personal one in B; a teammate sees neither. Cancelling sharing at review changes nothing. After confirming, the teammate can use the reviewed configuration only in A, with no access to the owner's sessions, memory or credentials.
- **Per-member access.** Two members ask the same coordinator about a shared convention and a restricted issue, on different providers. Both get the convention; only the member with tracker access gets the issue. Repeat with a specialist: neither inherits the other's provider settings, permissions, memory or sessions.
- **Handoff privacy.** Mention a private appointment and a project issue in one personal session, then try each handoff. Only the issue reaches the coordinator. The answer returns to the personal thread, continuing opens a project session, and background work reports back while the personal thread stays usable.
- **No account.** On a fresh install and after an upgrade, open a local project and start a session without signing in. Cancelling sign-in during a collaboration action leaves the project and draft usable.
- **Invite review.** Cancelling at review keeps the project local and sends nothing. On confirmation, the teammate's view matches the review and the owner's existing links still open the same project.
- **Two-window journey.** Two local apps sign in separately, review the upgrade and invite. Access changes only on acceptance. A private artifact is published, edited and republished by the other member, and both windows agree on history without sharing private drafts or source chats.
- **Workers.** Connect a server, install a worker and authenticate a provider. Compare personal and project worker visibility. A remote run survives a client disconnect, and a disconnected worker's history stays unavailable.
- **Offline conflict.** Edit a shared artifact on both sides while one member is offline, publish from the other, reconnect. The draft survives, the conflict shows, and nothing publishes until its author confirms. Repeat after access is revoked.
- **Project identity.** IDs and links survive the upgrade, a checkout can be relinked, and another project can't read results by matching a path.
- **Local continuity** (todo #390, pluggable project storage). Reopen a pinned result from another session after deleting its source, and check concurrent edits.
- **Saved decisions.** A decision saved in one coordinator session is usable in another without importing the first transcript, and the first session's history is intact.
- **Coordinator branches.** Branch from the coordinator into a design session and follow up there. Project Home still shows the original conversation; the branch stays separate and reopenable; another member sees their own conversation.
- **Project Home.** Decision IDs match between views, catch-up links open the exact todo and revision, and New Session stays usable when a list fails.
- **Worker execution** (todo #349 multi-daemon scope, todo #347 remote daemon choice). A worker session runs alongside a local one in the same project, and a delegated request produces one result on the chosen worker even after reconnect.
- **Collaboration.** Two members open the same task, comment on a linked artifact and review the same revision. Check what the reviewer sees of the source session and what changes when access is revoked.

## Tracking the work

Once scope is agreed, split approved steps into linked child todos with dependencies. Each records the spec revision, acceptance examples, owned paths, base SHA, one assignee, provider and task ID, worktree, PR and head SHA. A replacement agent reads the todo and verifies the branch before resuming, and records the last passing check and remaining work before handing off.

The tracker holds state. Claim an unblocked open todo once, then set it in progress. A provider finishing a run leaves it in progress. An independent reviewer checks the acceptance examples on the recorded head, with test evidence, rendered UI where relevant and any unverified cases. Mark a todo done only after its delivery on main and the integrated user flow are verified.

## References

- [Synara mates](synara-bots.md): another product's design for persistent agent teammates.
- [Glasshouse](https://www.harssha.com/blog/glasshouse.md) and Claude Projects, studied for this work.
- Voice chat with OpenAI or Google voice models is a separate later choice.
