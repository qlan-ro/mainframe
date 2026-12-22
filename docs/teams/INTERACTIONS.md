# How project features interact

Follow the [53 user journeys](JOURNEYS.md) across devices, accounts and changes of access. Each check starts with a journey (J) and a proposed stage (S). Repeat it when another worker, account or viewer becomes available.

The [product rules](OVERVIEW.md#how-to-read-the-design) distinguish decisions (D) from proposals (R). In particular, [R14](bots.md#updating-the-coordinator) would change how instruction edits affect Home. The examples describe expected outcomes. The [experiments](#experiments) still need to run. The comparisons use published documentation.

## Seven interactions to check first

### X01 · Local folders and remote execution

**S5, J01, J02, J28, J38, J39, J40.** James selects a website and a folder of brochures. The worker has the website at a different commit and no brochures. [VS Code Remote SSH](https://code.visualstudio.com/docs/remote/ssh#_working-with-local-tools) edits the remote filesystem and leaves synchronization to other tools. [Claude Code cloud sessions](https://code.claude.com/docs/en/claude-code-on-the-web#use-a-folder-on-your-computer-from-a-cloud-session) can reach an authorized computer through the desktop app while it is open. Those files remain separate from the cloud checkout.

**R9.** Show the worker commit, missing folders and live references before a run. A build needing both folders waits for a usable location. A question about one authorized Mac file can use a live reference. For J39, ask for a folder after attaching one brochure. The agent asks for the missing brochures. It neither looks for the folder on other machines nor suggests a destination. Close the Mac. The next read waits while a self-contained worker job continues. Reopen the result where it was written. Use a separate delegated session for a Mac build (X21). Only an explicit move carries working changes (X22). Never substitute a branch or sync folders automatically. Test E9.

### X02 · Bot skills and provider switches

**S2, J02, J03, J07, J20.** Finch works in one checkout. James switches provider on Finch's home worker and the required skill is missing. [Claude Code subagents](https://code.claude.com/docs/en/sub-agents#preload-skills-into-subagents) can preload named skills and discover others separately. A list of names alone cannot prove what a particular provider can run.

**R5.** Check required skills in the selected environment before sending. If one is missing, keep the prompt, name the gap and offer a compatible provider there or a separate direct session. An explicit switch must preserve the bot revision and recheck permissions. If a replacement would see private history, review that transfer first. No automatic downgrade or second paid attempt. Test E6.

### X03 · A private artifact inside delegated work

**S2, J03, J04, J09, J23, J41.** James approves a review of draft 4. Olivia cannot see it. Before the specialist reads it, another editor saves draft 5. [Claude Code subagents](https://code.claude.com/docs/en/sub-agents) have separate contexts and return a summary. [GitHub protected branches](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches) can invalidate approval when the reviewed diff changes.

**R10.** Name the selected revision in the handoff. Read that revision only while access still holds. If it is unavailable, ask James to review the replacement. Label a late answer "Reviewed draft 4" and offer a new review. A stale edit follows D30. A child receives only selected references, with no onward delegation of private items by default. On a project worker D20 requires explicit selection for the child too. Selecting the reference in that child's handoff is sufficient. Test E3 and E10.

### X04 · Shared knowledge while disconnected

**S4, J11, J22, J26, J28.** James has a cached guide on the Mac. The worker loses Cloud access and Olivia changes the guide. [Notion offline pages](https://www.notion.com/help/use-pages-offline) are available on the device that downloaded them. A cached Mac page says nothing about a worker's access.

**Proposed offline behavior.** James can read the cached version with a last-updated label. The worker can use a version already in its run context and identify it. It cannot claim to have checked the latest version. A request requiring current facts waits for access. On reconnect check membership before fetching changes. For an offline worker, keep Cloud publication and review available to other authorized clients. Test E4.

### X05 · Concurrent work across repositories

**S5, J06, J27, J31, J38, J40.** Two agents change a website and its API. [Codex worktrees](https://developers.openai.com/codex/app/worktrees/) give concurrent chats separate checkouts. [Git's worktree documentation](https://git-scm.com/docs/git-worktree) explains which references remain shared. Worktrees alone cannot isolate two members.

**R9 and D19.** Show each repository's starting revision and identify the primary working folder. Prepare separate directories for concurrent writers. If the second checkout fails, leave the first intact, show which source failed and launch no dependent job. On return show both diffs separately. Distinguish each job's report even when both were generated with the same filename. A failed push in one repository never implies both succeeded. Never merge across workers automatically. Test E9 and E2 with two members.

### X06 · Live sharing, private tools and credentials

**S6, J05, J09, J25, J30.** Olivia watches a branch. A tool wants James's private account. [Claude Code session sharing](https://code.claude.com/docs/en/share-sessions) warns that viewers can see connector results, file contents and subsequent messages. [Visual Studio Live Share](https://learn.microsoft.com/en-us/visualstudio/liveshare/reference/security) separates read-only terminal access from control. Read-only viewers can still learn whatever appears on screen.

**R12 and D7.** Review existing tool output before sharing. Pause before a restricted read. If private work happened separately, hold the returning result before it enters the shared branch. James can review exactly what would be disclosed, decline or continue privately. Never grant Olivia a login, raw credential, tool authority or child session. If a provider cannot enforce the pause, keep that path private. No automatic detection of every sensitive phrase is assumed. Test E5 and E10.

**R3 · J46 to J51 and J53.** In the [project sidebar](JOURNEYS.md#project-sidebar), show only authorized sessions and children. A viewer following a parent must see no private child titles, counts, activity indicators or search hits. Repeat with a personal Mac, a personal server and a project worker. Check [the access table](workers.md#viewing-a-shared-branch). Independently disconnect the viewer, James's Mac and the actual source. Verify the viewer gets no private workspace access, no replay after revocation and no automatically moved session. Test E5.

### X07 · Coordinator memory on another device

**S5, J05, J10, J14, J29.** James opens the same remote Home from Pocket while his Mac sleeps. [Claude Code memory](https://code.claude.com/docs/en/memory#storage-location) uses local project directories that can span worktrees. [ChatGPT shared projects](https://help.openai.com/en/articles/10169521-projects-in-chatgpt) restrict memory to the project. Mainframe also promises private continuity per member and supports multiple projects at the same path.

**D57 · Pocket away from Mac.** Start with the personal server in J29. James's Mac is offline. Reply to the Northwind coordinator on the server. Iris is offline on the Mac. Shared Designer is disconnected. In Pocket, connect Studio Server as well. Reply to Shared Designer and open Olivia's session read-only. Disconnect one worker and check the other still works. Wake the Mac and reopen Home. The reply appears once. Change the default worker and check both conversations stay on their original workers.

**R11 · Proposed.** Keep each personal memory entry on the personal machine that saved it, scoped to the member and, where applicable, the project ID. The coordinator's own memory stays on its personal server. The same remote conversation can continue with its existing context. Do not silently substitute the second computer's preferences, merge stores or copy memory to Cloud. If a request needs a missing entry, offer to wait or proceed without it. Reconnecting makes permitted entries available for future requests. Deleting a memory stops future retrieval and cannot erase past messages. Test E11.

## Follow the consequences

The remaining cases reuse those precedents and the linked Mainframe rules. They apply the rules to combinations that the comparison products do not establish for us.

| Check and first slice | Change between actions | Expected outcome and way back | Basis and test |
| --- | --- | --- | --- |
| X08 · S1 · J02, J04 | The source file changes while an agent creates an artifact. | Create one complete draft or report a changed source and retry. Never assemble a mixed bundle. Reopening shows the same files after source deletion. | D17, X03, E1 |
| X09 · S2 · J12, J13, J03 | The personal chat title names an appointment. Send a project question through the assistant. | Show the exact outgoing question and selected items. Omit the title, Today entries and prior messages. Return one credited reply to that chat. Repeat from another project. | J03, X03, E10 |
| X10 · S2 · J05, J08, J09 | The owner edits the coordinator while a specialist works. | Under R14, an instruction edit leaves the child linked to the same Home. The next request after sync uses the new revision. Repeat with a replacement coordinator. Only then does the child report to the archived conversation. | R14, D14, J52, X07, E6, E10 |
| X11 · S3 · J14, J15, J16, J20 | A local bot names a private folder during migration. The account changes before confirmation. | Invalidate the preview. Require the original identity and a fresh review. Olivia sees only approved settings after accepting. Missing dependencies are marked unavailable. | X01, X02, E7 |
| X12 · S3 · J17, J19, J09 | James assigns an issue to Olivia while his child awaits approval. He then leaves. | Olivia owns the issue only. She cannot approve the child. After departure close project access, leave attribution and recheck result delivery. A remaining owner manages membership. | D22, X06, E4 |
| X13 · S4 · J21, J23, J24, J25, J26 | A bundle changes before publication. A teammate publishes while Overwrite is open. Later a new version appears during review. | Refresh the review if the draft changes. Ask again if the published version changes. Cancel keeps the draft. Overwrite creates exactly one new version. Preserve comments on the original version. New HTML permissions start off for each viewer and revision. A prior approval never covers the new bundle. | D38, R10, X03, E7 |
| X14 · S4 · J18, J21, J26 | Publication succeeds but its reply is lost. Olivia loses access before retrying. | The project has exactly one published version. On reconnect Olivia sees access removed, with no version details. Quarantine her derived local draft. Never resend automatically. | X04, E7 |
| X15 · S5 · J29, J33 | Desktop and Pocket answer one approval as a provider account changes. | If the account changed first, invalidate the old prompt and request a new decision. Otherwise honor the first valid answer once. Reopen the actual outcome. Never switch payer on retry. | R5, E4, E6 |
| X16 · S6 · J03, J09, J30 | A private consult finishes after its parent branch was shared. Olivia forks during the delay. | Hold the result. If James declines, neither Olivia's history nor her fork, search or notifications gains the answer. James can open the private child if authorized. | R12, X06, E10 |
| X17 · S7 · J28, J32, J41 | Revoke access to the child's worker while the parent remains reachable. Restore access later. | An active child may finish. Give the parent only an access notice. Restoring access lets James open retained results directly. Never replay withheld content or reopen shares automatically. | D21 to D27, X03, E2, E10 |
| X18 · S7 · J31, J33, J41 | Two members run private jobs on one project worker with different files and a shared provider account. | Share only reusable dependencies safe for both. Keep private outputs, credentials, history and context separate. Disable reuse of a cache that cannot meet that test. | D19, X05, E2, E11 |
| X19 · S8 · J34, J35, J32 | Two Automatic requests race across workers. A participant loses access. | Keep unapproved costs waiting. Stop new starts on the revoked worker. The coordinator marks the missing contribution without inferring an answer. | D4, D22, D39, E8 |
| X20 · S8 · J36, J37, J11 | A linked tracker issue becomes restricted after it enters Today. | Hide its title and cached details on access loss. Keep independent personal notes. Recheck before adding project knowledge. A previously confirmed publication stays visible. | X04, E8 |

For X15, [GitHub deployment environments](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments) gate access to environment secrets on approval. Mainframe additionally binds the decision to the worker and account shown. For X18, [GitHub's cache guidance](https://docs.github.com/en/actions/reference/workflows-and-actions/dependency-caching) warns that cache readers can see sensitive files stored there. A shared build cache needs its own isolation check.

### X21 · A build on another worker

**S5, J02, J09, J27, J38, J42.** As in [T3 Code delegation](https://t3.codes/docs/remote-access#link-another-environment), the destination runs a child. Under D31, the parent stays on the server. James requests an Xcode build of commit A. Put his Mac to sleep after approval but before dispatch. Show "Waiting for This Mac" on the parent. Allow cancellation. Wake the Mac. Before reconnecting, switch its checkout to commit B. Show the mismatch and start nothing until James supplies A or approves different inputs. An uncommitted server edit never rides along.

Lose the acknowledgement after the Mac accepts the build. Recover the same child and deliver one report to the original parent, identifying the actual inputs. If the parent is offline, retain the result on the Mac. Recheck access and audience on return. Repeat from a project worker in S7. Under D20 a private job on a project worker gets no general Mac access. If James loses access to the parent, withhold delivery. See X16, X17 and E12.

### X22 · A move interrupted at handoff

**S5, J05, J28, J30, J38, J43.** Follow [T3 Code's move](https://t3.codes/docs/remote-access#continue-a-thread-on-another-machine) under D32. James moves an ordinary private coding session from his Mac to a server. Include a staged file with further unstaged edits, a deletion and a new file. Exclude an ignored local configuration file. Leave the existing server checkout and the original Mac files intact. After success, the server can work without the Mac. A link to a Mac artifact draft still shows unavailable while the Mac sleeps.

Fail before the switch and keep the original writable. Lose the reply after the switch and recover the same continuation. While the outcome is unknown, show "Checking move" and prevent a second writer. Reconnect and verify which session can accept a turn. In S7 revoke destination access before the switch, then separately after success. The first case must leave no usable destination copy. The second follows D21 to D23 and never silently reactivates the original. Test E13.

## Evidence and blockers

These checks refer to the implementation in this branch and the [prototype at `135069c72`](https://github.com/qlan-ro/mainframe/tree/135069c72545ce84f957d9e6805a7eac26a75ab0/design/canvas/proposals/projects-collab).

- **Outgoing request.** [Current delegation](../../packages/core-rs/crates/mainframe-orchestration/src/tools/delegate_task/create.rs) includes the parent title in the child prompt and defaults to the caller's project and inherited workspace. [LaunchRequest](../../packages/core-rs/crates/mainframe-orchestration/src/ports.rs) carries a workspace but no destination worker. X01, X03, X09 and X24 need the actual destination and a check of the full outgoing content.
- **Returning answer.** [Task completion](../../packages/core-rs/crates/mainframe-orchestration/src/tasks.rs) saves the outcome and queues delivery on completion. Prototype `60-runs.js` appends a specialist answer to the owner's coordinator conversation and reuses a single test-report ID. X05, X10, X16 and X17 require distinct results per run, the original parent and the current audience.
- **Skills.** [Skill discovery](../../packages/core-rs/crates/mainframe-server/src/acp_ws/session_commands/skills.rs) caches by adapter and working directory. Recheck on the destination worker within the correct member environment. An earlier discovery on the Mac cannot prove readiness there.

## Templates and shared bots

### X23 · One template, two private bots

**S3, J07, J08, J20.** James and Olivia each create a private Designer from one project template. Save different preferences for the same project and ask both Designers for a second proposal in separate sessions. Each recalls its own saved preference. Neither member sees the other's sessions or files. Verify the shared template contains no personal context. Under R13 an ordinary template edit leaves both bots unchanged. Replacing the coordinator template follows D14 instead. Repeat with one private Designer on a personal server in S5.

### X24 · One shared bot, two clients

**S7, J31, J32, J44, J45.** Both members connect to the same Designer on Studio Server. Olivia saves a project palette choice. James follows her live transcript under Sessions, then opens Designer under Bots. His own conversation uses the saved choice. He cannot approve her pending action. Each session has its own turns. As in [OpenClaw's queue](https://docs.openclaw.ai/concepts/queue), separate sessions can proceed in parallel. [Claude Code teams](https://code.claude.com/docs/en/agent-teams#assign-and-claim-tasks) coordinate claims on the same task. Test competing writes separately from retries.

**R13.** If both sessions edit the same file or saved decision, retain both proposed changes and flag the stale one. Retrying one send must never start another job. From private Home, address the shared Designer and cancel the review. No shared session, memory entry or notification appears. Repeat with just the approved project brief. Verify no private title, earlier turn or unselected attachment reaches the shared bot. A request to a private Designer still follows J03.

Revoke James's worker access during his run. His live view closes and old links stop working. Olivia retains the project bot's history, including James's attributed request, and cannot take over his approval. D24 closes separate voluntary shares of his private sessions. Neither member can open the shared bot's transcript while Studio Server is offline. Reconnect and verify permissions before restoring any view. Test E14.

## Connected replay

1. Follow [the empty-account walkthrough](JOURNEYS.md#connected-replay-and-acceptance) through project worker setup, before revocation. Keep Olivia as owner and James as member. James creates a new, unpublished draft. Use distinct fictional markers for the personal title, the draft body and the public brief.
2. In a private coordinator branch, delegate a private review job on the project worker using James's selected Mac draft. Use a neutral reference label so the private marker appears only in the draft body. Share the parent branch only after the request starts. Review what the branch already contains. Keep the child private.
3. Run three independent variants from that point. Change the draft before its first read (X03). Have Olivia fork while the result is pending, then decline disclosure when it arrives (X16). Revoke worker access before completion and reconnect both clients (X17).
4. Inspect both windows, reopen the original branch and fork, and check notifications and search. Record which revision ran, the run count and who saw each marker. A simulated pause does not prove that the private text stayed off the viewer's connection.
5. From a fresh run of J20, compare X23 with X24. Use one template, two private bots and one shared bot. Inspect the sidebar, provider inputs, worker files, notifications and saved memory for each audience.

## Experiments

Use fictional accounts and disposable workers. [E1 and E3](OVERVIEW.md#first-journey-under-review) cover private drafts and concurrent edits. [E2](workers.md#project-worker-isolation) covers isolation and revocation. The following checks test the boundaries in the journeys above.

| Experiment | What to verify |
| --- | --- |
| E4 · Reconnect | Revoke membership while one client is offline. On reconnect, check access before refreshing shared content. Race approvals from two devices. Only the first authorized answer counts. |
| E5 · View a branch | Compare whole-project and selected-member access with a third, unselected member. Check that the latter sees only the whole-project branch. Disconnect the source, revoke a share and reconnect. Verify that neither replay nor live delivery bypasses the updated audience. |
| E6 · Provider settings | Inspect the next provider request after changing instructions, provider or payer. Check the effective revision, required skills and permissions before any new work starts. |
| E7 · Retry a change | Interrupt an invitation or publication after the server accepts it. Check for one outcome. Change the account or draft and verify that an earlier confirmation cannot authorize a different change. |
| E8 · Later features | Race two requests against a spending limit. Separately, revoke tracker access and check Today, search and project knowledge for restricted details. |
| E9 · Remote inputs | Change a checkout and remove a required folder before launch. Verify the prompt survives and no build starts with substituted inputs. |

**E10 · Untested.** Repeat X03, X09, X10, X16 and X17 with disposable accounts and fictional markers. Inspect actual outbound provider context, result delivery, viewer events and saved replay after restart. A denied marker must never reach an unauthorized recipient, even briefly. One approved result reaches only the intended parent once. If this fails, keep the affected handoff or sharing route disabled. Direct private sessions remain usable.

**E11 · Untested.** Run X07 and X18 from two devices with different local memories and two users sharing one project worker. Sleep the first Mac, switch accounts, then reconnect. Inspect provider inputs and cache contents. Only selected, authorized context may travel. If isolation fails, disable the affected memory or cache reuse. Do not block sessions that need neither.

**E12 · Untested.** Repeat X21 on two disposable workers with distinguishable checkout markers. Interrupt each worker in turn, retry after a lost reply and revoke access before delivery. Verify the actual build input, one execution and one authorized report or a withheld result. If the worker cannot verify the input or deduplicate a request, require resolution before starting or retrying.

**E13 · Untested.** Move a fictional session and Git worktree between two workers. Compare commits, index, working files, excluded files and visible context. Test long history and a provider without native resume. Interrupt before and after the switch, restart both workers and attempt concurrent sends. Verify one writable continuation, no overwritten checkout and no private draft transfer. Block moves for unsupported cases and leave ordinary remote access usable.

**E14 · Untested.** Repeat X23 and X24 with two disposable identities, two personal workers and one project worker. Use distinct markers for each private bot and the shared bot. Inspect actual reads, writes, streamed events and replay after restart. Race two saves and a duplicate send. Verify history stays on the correct worker, access loss stops delivery and no private marker enters the shared bot or its provider input. If isolation or revocation fails, keep shared bots disabled while private bots remain usable.
