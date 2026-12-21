# Remote workers and shared cloud

Part of the [projects, teams, bots and artifacts design](OVERVIEW.md). Labels follow the overview.

## Remote workers

The design draws on [T3 Code's add-server flow](research/upstream/t3-code/remote-access.md), where the desktop app takes an SSH host, installs the runtime and manages the connection, and the Run on picker of [Claude's cloud environments](https://code.claude.com/docs/en/cloud-environments), which lists personal and shared environments together.

**D43 · Personal workers without Cloud (confirmed).** A signed-out user can click the avatar at the bottom of the left rail to open **Account and workers**, pair a personal server and start or reopen sessions there. Pairing and Run on must work without a Cloud account or registration with Cloud. Signing out leaves the pairing intact. The AI provider may require its own sign-in. Only project workers require Cloud membership and worker access. Test [J27](JOURNEYS.md#workers-and-live-sessions) from a fresh install.

**Add Worker (confirmed).** Add Worker asks for a server, new or existing, whether the worker is personal or belongs to the project, and which provider CLIs to install. Mainframe installs and starts the daemon, pairs the worker, installs the providers, signs in through each provider's supported flow and verifies access. One server can run several personal and project workers, each with its own environment and AI accounts. Jobs on the same project worker reuse installed dependencies and build caches, and concurrent jobs get separate working directories. Worker-level spending, model restrictions and concurrency controls are out of scope for now.

**Ownership and access (confirmed).** A personal worker belongs to one member and runs only that member's sessions, across projects. A personal worker stays personal even when its owner uses it in a shared project. It cannot become a project worker or lend its credentials to one. A project worker belongs to the project. Every project member can run on it by default, and a project owner can remove a person's access. Shared execution happens only on project workers.

**Who pays (confirmed).** The provider accounts set up on a project worker pay for the runs on it. Whoever sets up the worker chooses which account to use, a personal subscription or not. Mainframe adds no restriction or extra interface for this choice. On a personal worker, the member's own credentials pay.

**Run on (confirmed).** New Session has a Run on picker listing This Mac, the member's personal workers and the project workers they can use. Choosing a worker uses its files, terminal and tools without first starting a local agent. The session keeps the project choice made in New session, including **No project**. Project workers appear only for their own project. Ordinary sessions start private even on a project worker. The choice applies to that session only.

**Bot sessions (D33 to D35, confirmed).** Selecting a bot shows its home worker. A private bot lives on a personal worker. A shared bot uses a project worker, where authorized members can see all its sessions. Clients open the same worker history. Sharing a template creates no shared history. See [Bots](bots.md#product-rules).

### Which files a remote session uses

**R9 · Proposed setup under D31.** A project groups work. Each session runs against files on its chosen worker. Adding a folder on James's Mac, inviting Olivia or choosing a worker never uploads a directory, mounts a drive or grants teammates access to the Mac. Cloud can carry reviewed repository references. Machine paths and credentials stay with their worker.

On the first use of a folder on another worker, show the selected sources under Run on. Remember confirmed matches for this member, project and worker. Recheck them at launch. Show the actual location and revision in the session. Ask again only when a choice is missing, unavailable or changed.

| What James selected | What the worker can use | Where the result goes |
| --- | --- | --- |
| A Git repository | Confirm an existing checkout there or let Mainframe clone the chosen remote branch using access available on that worker. Show the starting commit and any known difference from the Mac. | Review the diff on the worker. Use Git to bring changes back independently, or move the session with its work under D32. |
| A folder of briefs or images | Choose a folder available on this worker. A reference to one file gives access only to that file. | Edits stay on the worker. A read-only reference leaves the original unchanged. |
| A question about shared knowledge or a published artifact | Use the member's permitted project content. A worker can use a private scratch directory if the provider needs one. | Keep session output on the worker. Publication still requires a person. |

**D42 · Missing files (confirmed).** If a session lacks a file or folder, say what is missing. The agent has no inventory of other computers' files. Never infer a destination or propose a handoff from a missing file. In J42 James explicitly requests a build on his Mac.

A file reference lets an agent use that item through Mainframe under D18 or D20. A shell command such as a build needs its inputs present on the worker. If the Mac sleeps, a new read of a Mac file waits for reconnection. A job with all its inputs on the worker continues.

For several folders, show which is the working directory and which additional sources the session needs. Resolve every required source before starting. Keep the prompt if a source is missing. James can connect it, explicitly remove it or run locally. Never substitute an empty directory, another branch or a different worker. Concurrent project jobs use separate working directories under D19.

Reopening a session keeps its original workspace, including edits made there. A folder change in project settings applies to new sessions. If the original disappears, keep the history readable on the reachable worker and ask before relinking. Never reset a checkout to make it match. See [X05](INTERACTIONS.md#x05--concurrent-work-across-repositories) for concurrent work across several repositories.

### Delegate or move

**D31 and D32 · Confirmed.** Follow [T3 Code's linked machines](https://t3.codes/docs/remote-access#link-another-environment) and [Continue on another machine](https://t3.codes/docs/remote-access#continue-a-thread-on-another-machine). No background folder sync. The member chooses when work changes machines.

| Action | Where work runs | What travels |
| --- | --- | --- |
| Open a server session on This Mac | The server continues running it. | The Mac displays the live session. Remote file links still open at their source. |
| Delegate a build to This Mac | A separate session on the Mac runs Xcode. The coordinator stays on the server. | The request, selected references and permitted report. The Mac uses its own files. |
| Continue on another worker | The destination continues the idle session in a new Git worktree. The original becomes read-only and links to the continuation. | A one-time transfer of conversation context, unpushed commits, staged and unstaged edits and new non-ignored files. Later edits stay separate. |

**R13, proposed.** Keep bot sessions on the bot's home worker. To work elsewhere, delegate a separate job. Offer D32 moves for ordinary private coding sessions. Moving a bot and its memory would be a separate feature.

**R9 · Proposed safeguards.** Show the destination, provider account, working copy and requested revision before approval. An agent can suggest a move. Only the owner can confirm one. Recheck access and inputs before execution. Use the destination's credentials and permission limits. Never transfer sign-ins, personal memory, ignored files or private artifact stores. Review any private material already quoted in the conversation. Existing file and draft links still require access to their original worker.

**Delegating.** For "build my Mac checkout," show local edits and report what actually ran. For "build this server change," require the matching inputs on the Mac. If the change exists only on the server, explain the mismatch and offer Git or a move. Never report success against a different checkout. If the Mac sleeps, an approved request can wait on the parent worker. Allow cancellation and recheck on wake. A new unsent prompt stays a draft. Losing access follows D21 to D27. See [X21](INTERACTIONS.md#x21--a-build-on-another-worker).

**Moving.** Start with an ordinary private coding session on one Git repository with a commit. A branch from Home still uses the coordinator, so R13 keeps it on its home worker. Finish or stop outstanding work and end live sharing before moving. Leave child histories and schedules on the source. Warn about any schedule that would target a read-only session. Show the conversation range, files included, exclusions and any missing setup before confirmation. Flag shortened context for long chats. Declining changes nothing.

Require both workers online and authorized. Prepare and verify the continuation without disturbing an existing checkout. If the source changes, access ends or the target conflicts, stop before switching. After success the destination can continue while the source sleeps. The full original history remains readable on its worker. See [X22](INTERACTIONS.md#x22--a-move-interrupted-at-handoff) for recovery.

### Viewing a shared branch

**R3 · Proposed.** The source worker serves just the reviewed branch history and live updates to an authenticated viewer. Cloud routes the encrypted connection and checks membership. It stores no transcript. Sharing never moves work or gives another member an account on a personal machine. [T3 Code](https://t3.codes/docs/remote-access#link-another-environment) separates following a linked thread from connecting to interact. Mainframe needs a narrower grant scoped to a single branch.

| Where the branch runs | What Olivia needs | When it stops working |
| --- | --- | --- |
| James's Mac or personal server | Current Northwind membership. James must share with the whole project or include Olivia among the selected members. No pairing or general worker access. | The source sleeps, James stops sharing or either member loses project access. |
| Studio Server, a project worker | Both people also need access to Studio Server. James's private workspace remains private. | If James loses worker access, end all his voluntary shares on that worker. If Olivia loses access, end her individual grant. Other viewers keep their access. A whole-project share still requires current worker access. |
| Shared Designer on Studio Server | D35 applies directly. Project and worker access already determine who sees the bot's conversations. | Losing either grant removes that member's view. The remaining members retain the history. |

A forwarded link grants nothing by itself. Check access before replay, on reconnect and during streaming. Stop delivery when access cannot be verified. No personal worker listing, terminal, control, approval, raw file access or child history follows a share. A fork goes to Olivia's own worker using her own provider. If [E5](INTERACTIONS.md#experiments) cannot establish that boundary, keep live sharing unavailable on the affected source. Never offer broader worker access as a workaround. Publish a reviewed artifact when readers need the outcome offline from the source.

### Working across devices

**Pocket connections (D57, confirmed).** Pocket can connect to several workers at once and groups conversations by project. Each connection is independent of the Mac app. The worker holding a conversation must be reachable and the member must still have access. Pocket shows a known conversation as offline or disconnected until its worker reconnects. Keep unsent text on the device. Never start a replacement thread or fall back to another worker. A project worker connection gives no access to a private bot on a personal server. See [bot placement](bots.md#product-rules).

**Across devices (confirmed).** When the Mac sleeps, its local sessions become unavailable. Sessions and jobs on a separate personal or project worker keep running. If an action needs approval, the agent waits even when every client is offline. The owner can follow progress and approve from Mainframe Pocket, then continue the same session on another computer. Sharing a session still gives viewers read-only access.

**Across personal workers (D18, confirmed).** A member and their agents can use that member's sessions, artifacts and other permitted items across their own reachable workers as if they were on one worker. The same project and session permissions apply. Execution stays on the original worker unless the owner explicitly moves the session under D32. Edits save where the draft lives. The member need not switch workers or start another session to use an item.

**Files and drafts on a worker (confirmed).** Files and artifact drafts an agent creates on a worker stay on that worker. Clicking a file link in a transcript opens it in the Mac app straight from the worker, over the session's encrypted connection. Edits save to the worker. Opening a link saves no persistent copy on the Mac. Only an explicit session move transfers working files. The member can still see previously discovered draft names marked offline (D29). While the worker is offline, the link shows that the file is unavailable until the worker reconnects. Publishing copies an artifact version to Cloud, so published versions stay available when the worker doesn't.

**Connection status and pending actions (default).** Mainframe shows disconnected, waiting, interrupted and unknown outcome as separate states. A client reconnects in place, and unsent work stays a draft. A retry reuses the original request ID, so a request runs once. When desktop and Pocket answer the same approval, the first answer counts.

### How Mainframe differs

- **Personal and project workers stay separate.** In Mainframe one server can host several isolated workers, and a personal worker can never become a project worker.
- **The project shares its workers.** Members have access by default. Owners can remove it for one worker. The provider account configured on the worker pays.
- **Mainframe Cloud hosts shared projects.** Members join by invitation without installing a server, then run agents locally or on workers.

See [J32 and J33](JOURNEYS.md#workers-and-live-sessions) for separate checks of worker access and retirement.

## Shared cloud

The design draws on [Vibe Kanban's split](research/upstream/vibe-kanban/cloud-index.md). The server stores shared records, and execution stays on the machine that runs it.

**What Cloud reads (confirmed).** Mainframe Cloud reads shared project records (members, tasks, published artifacts, comments) and the routing metadata it needs to connect clients and workers. Worker traffic is end-to-end encrypted, so Cloud can't read sessions. Personal memory stays on the member's machine. Each bot's memory stays on its home worker. Private drafts stay where they were made.

**Session history (confirmed).** The Mac's daemon is a local worker. Each worker keeps the history of the sessions and jobs it runs. An explicit move sends the selected conversation context directly to the new worker. Mainframe Cloud helps authorized clients find and connect to the worker. A client can open history only while it can reach that worker. Mainframe Cloud keeps no transcript archive. Published artifacts and reviews stay available in the project when a worker disappears.

**Revocation and loss (confirmed).** When access is revoked, clients clear their cached shared content. Forks a person made independently stay theirs. Drafts built from revoked content go into quarantine. Mainframe warns up front that losing a worker can lose its session history.

**Offline drafts (confirmed).** Every draft stays where it was made until its author publishes it, and reconnecting never publishes anything. While disconnected, members can read cached project content, work on private artifact drafts on their Mac and draft new Mainframe issues. Personal todos keep working. Agent work depends on provider availability. On reconnect, shared content refreshes and the author sees what changed since drafting. External trackers stay read-only.

### How Mainframe differs

- **Hosted, cached and offline.** Vibe Kanban needs a self-hosted server for collaboration and a connection to see shared issues. Mainframe hosts the server, caches shared content and supports offline drafts.
- **End-to-end encrypted sessions.** The design requires that Mainframe Cloud cannot read or archive transcripts. The selected AI provider still receives the context it needs to run the session.

## Project worker isolation

**D19 · Private environments (confirmed).** Each member has a persistent private environment on a project worker. Their working files, sessions, artifacts and configuration stay separate from other members. The worker shares infrastructure, installed dependencies and only those build caches that keep private data separate. Concurrent jobs still get separate working directories.

**D35 · Shared bots.** A shared bot has its own files, memory and transcripts on this worker. These belong to the project. D19 still protects each member's private environment. Under [the shared bot proposal](bots.md#shared-requests-and-private-work), D24 closes a member's voluntary shares while other authorized members keep access to the project bot's history. Losing access never transfers control of a running session.

**D20 · Personal resources (confirmed).** A member explicitly references a personal item in a private project worker session before its agent can access that item. The reference grants no general access to personal workers. The same restrictions on live sharing apply.

**D21 · Losing worker access (confirmed).** Revoking a member's access to one project worker immediately ends their access to everything on that worker, including earlier sessions, drafts, files and running jobs. They cannot keep reading via an open tab or a saved link. Nothing transfers automatically. Membership and access to published Cloud versions remain unchanged. For an active job, losing access has the same effect as the member disconnecting. A new connection requires restored access.

**D22 · Jobs (confirmed).** Let active runs continue on the worker. Cancel queued jobs and prevent new starts for that member. An ordinary disconnect leaves access and the queue intact. A run can leave private results that nobody can use while access is revoked.

**D23 · Restoration (confirmed).** Keep the member's environment on the worker. Restoring access to the same worker returns their existing sessions, files, drafts and any results produced in the meantime, unless cleanup removed them.

**D24 · Session sharing (confirmed).** End all voluntary shares of the member's private sessions on that worker. Viewers lose live updates and history through those shares. Independent forks and published versions survive. Sharing again requires an explicit action.

**D25 to D27 · Active jobs after revocation (confirmed).** The worker continues with the context it already has. If an action needs approval, the run waits under the usual rules. No one else inherits approval authority. Access to previously referenced personal resources ends immediately. A delegated result stays on the worker. The parent session receives only a notice that the worker is no longer accessible.

| Check | Action | Expected outcome |
| --- | --- | --- |
| W1 | James starts a second session. Olivia uses the same worker. | James can reuse his private workspace. Olivia and her tools cannot see James's private files or sessions. |
| W2 | James references one personal draft in a session on the project worker. | The agent can use that item. It cannot list unrelated private items or open another draft by guessing its path. |
| W3 | James views a draft on the worker and its published version in Cloud. The owner revokes his worker access. | James loses the draft and terminal. Desktop and Pocket cannot reopen the session or approve a pending action. The published version remains readable. |
| W4 | James has one running job and one queued when access ends. | The running job completes without intervention. The queued job never starts. James cannot watch the run or read its result on the worker. |
| W5 | The owner restores James's access before cleanup. | James reopens his original workspace and the completed result. The cancelled job stays cancelled. |
| W6 | Olivia is following James's shared session when he loses worker access. | Her live view closes and the old link stops working. Her earlier independent fork remains usable. Restoring James's access does not reopen the share. |
| W7 | A running job asks for approval after revocation. | It waits as it would during a disconnect. Mainframe neither approves nor denies on the member's behalf. |
| W8 | An agent tries to reopen a previously referenced personal draft after revocation. | The new read fails. The agent can still use the material already in its context. |
| W9 | A delegated job finishes after revocation. | The parent on James's Mac receives an access notice without result content. The result remains in James's private environment on the worker. |

**E2 · Untested.** Run W1 to W9 with two fictional accounts on a disposable worker. Check search, file links, agent tools, shell access and shared caches. Repeat after a restart. Disconnect one client before revocation and check access before it resumes on reconnect. Record how quickly an active connection closes. A simulated screen cannot establish isolation.
