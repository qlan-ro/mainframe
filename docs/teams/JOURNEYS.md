# Project journeys in Mainframe

[Overview](OVERVIEW.md) · [Bots](bots.md) · [Workers](workers.md) · [Interactions](INTERACTIONS.md)

Use two Mainframe windows with fictional accounts for James and Olivia. Start with empty accounts for the [first walkthrough](#first-walkthrough). Keep what each person made for the return visit. The [four examples](#four-examples-in-two-windows) show how to try J30, J31, J39 and J50. The [glossary](#names-and-terms-by-journey) explains the names in each example.

## Evidence and limits

The last column describes the [Projects, bots and artifacts simulation](https://github.com/qlan-ro/mainframe/pull/1340) at [revision `135069c72`](https://github.com/qlan-ro/mainframe/tree/135069c72545ce84f957d9e6805a7eac26a75ab0/design/canvas/proposals/projects-collab). **Missing** means that revision has no route for the action. **Partial** names a gap. **Present** means the controls and handlers cover the example in source. These observations do not verify the running prototype or backend.

The simulation can use fictional replies. It must respond to the selected user, project, worker, files and version. The [experiments](INTERACTIONS.md#experiments) check the actual data boundaries.

## First walkthrough

### J01 · Create a project and return to it

1. James opens Mainframe with no projects. Choose **Add project**. Keep **Start with no project** available. James can stay signed out of Cloud.
2. Enter **Northwind**. A name is enough. A folder or repository is optional. Show the default coordinator and let James customize it later in project settings.
3. Choose **Create**. Northwind opens on Home with an empty overview, James's private coordinator conversation and **New session**. No sign-in or model call is part of creating a project.
4. From **Projects** in the sidebar, add **Studio** with the folder **Studio files**. Click the **Northwind** project name again. James lands back on the same Home. Olivia sees neither project.
5. In Northwind settings, attach **Studio files** too. Open the same file in both projects. An edit saved in Studio is visible when James reopens the file in Northwind. Remove the folder from Northwind. Studio still opens it. Neither project gained the other's sessions or bot memory.

Today [Add project](../../packages/ui/src/features/sessions/use-add-project.ts) opens a directory picker. The proposal seeds projects in `00-seed.js`. A project switcher cannot demonstrate creation.

### J02 · Start a session and find it tomorrow

1. James opens Northwind and clicks the global **New session**. The picker says **Choose a project**. Select **Northwind** to open the composer. Repeat from an existing session and select **No project**. Neither path should inherit a project. The plus beside **Northwind → Sessions** opens a Northwind draft directly. Check that the sidebar has no **No project** row or plus button for it. Send a message without a project, leave the session and reopen it by title.
2. Keep the existing composer. **Run on** is the only new control. It defaults to **This Mac**. James can type immediately or choose an available worker. Use the Northwind composer for the next step.
3. Send "Draft a two-line launch announcement". Read the response in a private transcript. Close the tab. Tomorrow, open that session by title under **Northwind → Sessions** and ask "Can you make it shorter?" The first reply is still there.
4. After J27, repeat on the personal server. Check that reopening the session still connects there. To talk to Finch, select **Northwind → Bots → Finch** in the sidebar (J07). Open Home from **Northwind** or **Northwind → Bots → Coordinator**. See J53.
5. Disconnect the selected worker before sending. Keep the unsent draft and let James retry or choose another worker. If the run started but the reply was lost, reopen that run without starting a second one.

The proposal's `markup/session.mjs` offers a prompt, worker and direct or job mode. In `60-runs.js`, `freshStart` can fall back to the first target when the selected one disappears. In `10-util.js`, `currentProjectName` assumes an accessible project. Test both before accepting this flow.

### J03 · Mention a specialist in the coordinator conversation

1. James creates a private Northwind specialist named Finch in J07. Check that Home has no suggested prompts above the composer. In Home, type `@Fi` or use the existing [Attach or mention menu](../../packages/ui/src/features/chat/composer/attachments/ComposerAddMenu.tsx). Distinguish bots from files and agents of the same name. Only eligible bots appear. Verify Olivia and Studio cannot discover Finch.
2. Select Finch by keyboard or pointer. Attach the Northwind draft from J04. Send "Check the launch date against the attached brief". Keep the coordinator in charge. Selecting a name alone starts nothing.
3. **D58, confirmed.** Send starts one private consult on Finch's worker immediately, even with Ask first. Check that no confirmation appears and no automatic allowance is spent. Ordinary tool approvals still apply. Use J45 for shared bots.
4. Open the linked child session from Home. Check that Finch received the actual question and selected draft. Verify that no earlier Home messages came along. Return to Home. One answer credited to Finch appears there. Reopen the child from **Northwind → Sessions**. A subsequent unaddressed question goes to the coordinator.
5. Remove the mention before sending, type its name as text, or pick a same-named file. None directly invokes the bot. If Finch becomes unavailable before dispatch, keep the request and let James choose again. Stop a running consult and verify its final status in both places.
6. Create another specialist named Iris and repeat with a different question. A provider may simulate the response, but the selected bot and supplied context must determine the child. Multiple bots joining the thread belong to J34.

The pinned prototype uses a scripted Iris handoff in `30-chat.js`. Check a user-created specialist as well as Iris and verify the question and attachment in the child session.

## Four examples in two windows

### J30 · Watch a reply arrive on another Mac

1. In James's window, open **Northwind → Sessions → Launch copy**. Choose **Share → Selected members** and select Olivia. Review the messages, including any copied from Home, and the tool output. Confirm.
2. In Olivia's window, open the notification. She can read the earlier messages in Launch copy. Leave both windows open.
3. James sends "Give me three headlines." Olivia sees his message appear. She sees the first headline while the agent is still writing the second. She never presses Refresh.
4. Olivia chooses **Fork privately** after the reply finishes. In the new chat on her Mac, she asks for a shorter headline using her own AI account. James sees none of that conversation.
5. James chooses **Stop sharing**. Olivia loses access to Launch copy. Her completed fork still opens.

Under [the sharing proposal](workers.md#viewing-a-shared-branch), James's Mac sends Olivia only this branch. Check that another project member outside the selection cannot discover it. Repeat with two selected viewers and a third unselected member in E5.

### J31 · Create two files with the same name on one server

1. James opens **Northwind → Settings → Workers**, adds **Studio Server** and verifies that Olivia has the default member access. Both people stay signed in to their own accounts on their own Macs.
2. In James's window, choose the plus beside **Northwind → Sessions**, then **Run on → Studio Server**. Ask "Create notes.txt containing Blue in my working folder."
3. In Olivia's window, choose the plus beside **Northwind → Sessions**, then **Run on → Studio Server**. Ask "Create notes.txt containing Green in my working folder."
4. Open the file link in each reply. Close and reopen both sessions. Ask each agent to read its file again.

Both jobs use the same project worker. Each person's private files stay in a separate workspace. Test actual isolation with W1 and E2.

### J39 · Ask for a folder the session cannot see

1. James attaches **brief.md** to a server chat and asks "Where is the typo?" The agent points out "Lauch" and suggests "Launch".
2. James asks "Make a PDF of every brochure in the folder." The agent replies "I can see brief.md. I need the other brochures to convert them."

The agent only knows what the session can access. See D42 and E9.

### J50 · What can Olivia reopen after she rejoins?

1. In Northwind, James opens a branch called **Launch plan**. He chooses **Share → Whole project**, reviews the transcript and audience, then confirms. The audience includes people who join later.
2. James opens another branch called **Budget**. He chooses **Share → Selected members**, selects only Olivia, reviews the branch and confirms. Olivia opens both chats and saves both links.
3. James removes Olivia from Northwind. She can no longer open either link. James invites her back. She accepts using the same account.
4. Olivia opens both links again. **Launch plan** opens with its history because she belongs to Northwind again. **Budget** stays closed because her personal invitation ended when she left. James must share Budget with her again.

This checks project membership alone. J49 adds a second requirement when a chat runs on a project worker.

## Coverage by user goal

The proposed stages cover local drafts (S1), Home and bots (S2), Cloud membership (S3), shared versions (S4), personal workers (S5), live sharing (S6), project workers (S7) and later features (S8). Repeat a journey when its dependencies become available. X refers to an interaction check, E to an experiment, A to a draft scenario and W to a worker check.

### Local projects, sessions and bots

| ID · slice | Entry and action | Result and return | Failure or recovery | Prototype source |
| --- | --- | --- | --- | --- |
| J01 · S2 | Create Northwind with just a name | Switch to Studio and back to the same Northwind Home | Repeat with **Studio files** selected during creation. Create succeeds. Removing one project's link leaves the folder and the other link intact | Missing. Seeded projects only |
| J02 · S1 | Choose a project or **No project** from global **New session**. Try the plus beside a project's **Sessions** too. | Reopen the transcript from the sidebar and continue | Keep the draft if the worker disconnects | Partial. Missing the no-project path and reliable worker selection |
| J03 · S2 | Home, select a bot with @ and send | Open child, return to credited answer | Remove the chip before sending or disconnect the bot's worker | Partial. A scripted handoff opens a session. Selecting a private bot by mention is missing |
| J04 · S1 | Ask the agent to create a brief, then make that file an artifact | Open its private draft from the transcript and library in another session | Delete the source and verify the draft still opens, A1 | Partial. Two fixed examples in `30-chat.js` |
| J05 · S2 | In Northwind Home, ask the coordinator for launch ideas. Choose the **Fork from here** icon under the reply. Name the new session **Launch copy** and ask for three headlines. | Return to Home. The original exchange remains. Reopen **Launch copy** from the **Forked into Launch copy** marker beneath the reply by click or keyboard. The sidebar opens the same branch. Only the branch has the three headlines. | Cancel before branching. The original conversation stays open and no separate session appears. | Partial. Branch tied to sample prompts |
| J06 · S2 | Project settings, attach two repositories and choose one for a session | Revisit the session and verify its working folder | Relink a moved checkout without moving another project | Missing. No repository controls |
| J07 · S2 | In the sidebar under **Projects**, choose **Northwind → Bots → New bot**. Name the bot Finch. Keep Northwind as its project. Choose **Private to me** and **This Mac**, then set its instructions and skills. Save. Select **Finch** under **Bots** in the sidebar and ask "Which launch details are missing?" | Close the tab, switch projects and return to Finch under **Northwind → Bots**. The same transcript opens. There is no **New chat** action. Repeat after asking the coordinator to consult Finch. The consult stays separate. Studio cannot see Finch. Repeat with a personal bot available in both projects. | Cancel creation or fix a missing skill. Disconnect the home worker. Keep the draft and show which worker is unavailable. | Missing. Settings lists preset roles |
| J08 · S2 | **Proposed change to the coordinator rule (R14).** After J05, James edits **Northwind → Settings → Project instructions**. He adds "Include the issue number in summaries." Save while Olivia is offline after J16. | James's existing Home shows "James updated the coordinator instructions" with **View changes**. On sync Olivia sees the same notice once in her own Home. Ask each for a summary. Both include the issue number. Their earlier messages stay private and **Launch copy** keeps its own history. | Cancel first. No notice appears. Save during a reply. The current reply finishes under the old instructions and the next uses the update. Try J52 for private preferences. Replacing the coordinator still starts a fresh Home. | Missing. No revision editor |
| J09 · S2 | Coordinator suggests a handoff, inspect context and approve | Open the working session and return to its report | Decline, stop or retry once after a lost reply | Partial. Fixed Iris job without general stop |
| J10 · S2 | Save a global preference in **My Work → Memory**. In **Northwind → Settings → Private memory**, save a separate preference. Return to My Work. | Only the global preference appears in My Work. Edit or clear it and reopen Northwind. Its private memory stays intact. Check a new session in each project. | Cancel an edit. Verify nothing changed and Olivia sees neither of James's preferences. | Missing. No memory editor |
| J11 · S2 | In a private Northwind chat, tell the agent "Save this to project knowledge. Use navy for all launch buttons." | In another session ask "What color should the launch buttons be?" After J16 Olivia asks the same question. Both get navy. Only the saved sentence is shared. Home shows no Decisions card or numbered decision log. | Repeat in a fresh project without asking the agent to share the choice. Selecting text should do nothing beyond selecting it. Check that the exchange stays private. | Missing. Preset decisions only |
| J12 · S2 | Open **My Work** just below **New session**. Add a personal todo, switch projects, return and complete it. | Reopen Today and check it remains private | Try empty input and repeat offline | Partial. `20-cloud.js` handles todos. `desktop.mjs` puts My Work at the bottom of the sidebar |
| J13 · S2 | Personal assistant, choose a project and ask, continue or delegate | Return to the personal thread for an answer or report and reopen the dedicated session | Refuse an inaccessible target without forwarding context | Partial. Fixed Fieldnotes answer and Home link |

### Cloud, membership and team work

| ID · slice | Entry and action | Result and return | Failure or recovery | Prototype source |
| --- | --- | --- | --- | --- |
| J14 · S3 | Open the monochrome avatar below Settings on the left rail. Sign in, collapse the sidebar, sign out and switch accounts. | The avatar shows the signed-in member in colour and returns to monochrome on sign-out. It remains visible when collapsed. Return to local work and verify private data stays separate. | Cancel sign-in without linking projects | Partial. Sign-in only in `20-cloud.js` |
| J15 · S3 | Northwind settings, invite Olivia and confirm the exact migration list | Reopen the same project and pending invite with old links intact | Cancel, interrupt transfer or retry delivery only | Partial. `25-members.js` combines transfer and delivery |
| J16 · S3 | Olivia signs in and accepts from My Work | Reopen shared Home with her own private conversation | Try decline, revoked, expired and wrong-account invitations | Partial. No expiry or verified identity check |
| J17 · S3 | Tasks, create an issue, assign Olivia, comment and change status | Olivia follows the notification back to the issue and replies | Keep offline draft, submit explicitly and handle stale assignment | Partial. `35-share.js` edits existing tasks only |
| J18 · S3 | Owner removes Olivia, then invites her again | Verify unassigned tasks, preserved attribution and fresh access on return | Repeat offline, check quarantine before sync | Partial. `40-artifacts.js` offers a personal copy after removal |
| J19 · S3 | Members, transfer ownership, leave, then try project deletion on a disposable project | Return to a prior link and verify unavailable state after deletion | Block last owner leaving and allow deletion cancellation | Missing. No transfer or leave controls |
| J20 · S3 | After J16, James creates Designer using J07. He opens it in **Northwind → Settings → Bots** and chooses **Share template**. Review the instructions and skills, then confirm. | Olivia opens **Northwind → Settings → Bots → Project templates → Designer**. She chooses **Create bot**, keeps **Private** and **This Mac**, then selects **Northwind → Bots → Designer** in her sidebar. Her first chat starts empty. See X23. | Check that Olivia cannot edit the project template or open James's conversations, memory or files. | Missing. Static definitions |

### Artifacts and review

| ID · slice | Entry and action | Result and return | Failure or recovery | Prototype source |
| --- | --- | --- | --- | --- |
| J21 · S4 | Artifacts, create a shared folder, review and publish a private draft | Olivia opens v1. Move or rename it and return from the same link | Cancel or change a file during review | Partial. Existing folders only |
| J22 · S4 | In **Northwind → Artifacts → Shared**, search for **Launch brief** across all shared folders. Open the result, choose **History → v1 → Copy version link**, then paste it into a session. | Publish v2. The ordinary artifact link opens v2. The link in the session still opens v1, even after archiving the artifact. | Remove Olivia from Northwind. When she reconnects, search hides the brief and her saved link stops opening it. See J18. | Missing. A sample brand lookup cannot search arbitrary artifacts |
| J23 · S4 | Olivia opens v1, edits privately and publishes v2. | Reopen History, compare, restore v1 as a draft and publish v3. | If another member publishes first, use the choice in J26. Concurrent saves to the same private draft follow A2.3. | Partial. Version conflict exists, concurrent saves to one draft do not |
| J24 · S4 | Link v2 to an issue and request review. Olivia comments, resolves and reviews | Follow the comment back to v2 and verify v3 needs new review | Publish v3 while the review is open | Partial. Version comments without a review action |
| J25 · S4 | Open a multi-file HTML preview and inspect its files, then open a binary attachment | Reopen the bundle as one revision and confirm each viewer has separate permissions | Deny network access and try again on a newer version | Partial. Fixed preview and file list in `artifacts.mjs` |
| J26 · S4 | Olivia edits a private draft from v1 offline. James publishes v2. Olivia reconnects. Nothing publishes until she clicks **Publish**. | Show "James published v2 while you were editing. Overwrite it with your draft?" **Overwrite** publishes her entire draft as v3. James's v2 stays in History. **Cancel** keeps v2 current and her draft private. | Try Cancel, reopen the draft and publish again. If a newer version appears while the prompt is open, ask again for that version. No merge step. | Partial. `40-artifacts.js` requires reconciliation before publishing |

### Workers and live sessions

| ID · slice | Entry and action | Result and return | Failure or recovery | Prototype source |
| --- | --- | --- | --- | --- |
| J27 · S5 | Stay signed out of Mainframe Cloud. Click the avatar at the bottom of the left rail and choose **Add personal worker**. Pair a server and sign in to the AI provider. | Start a session there via Run on. Sign in to Cloud, sign out, then reopen the session. Only the owner sees the personal worker. | Repeat with Cloud unavailable. Retry failed pairing and resume skipped provider setup. Project workers still require Cloud access. | Partial. The original wizard required Cloud sign-in. D43 removes that requirement for personal workers. |
| J28 · S5 | Start on the server, open a transcript file and edit the remote draft from This Mac | Reopen from another personal worker, edits still live at origin | Disconnect the server, show cached name only, then reconnect | Missing. No worker-backed file or draft route |
| J29 · S5 | Choose a personal server as your default worker. Start a coordinator conversation there and leave Iris on This Mac. Put the Mac to sleep. In Pocket, connect only to the personal server and reply to the coordinator. Then connect Studio Server as well. | Shared Designer and the coordinator both work in the same project list. Iris waits for the Mac. Wake it and reopen Home to see the same reply exactly once. Change the default and verify that existing conversations stay put. | Disconnect one worker mid-draft. Preserve the draft and keep the other connection usable. Reconnect to resume. Separately, delegate a test run and approve it from Pocket with the Mac asleep. Race two approvals or deny the request. Check that the job runs at most once. | Partial. Desktop approval only |
| J30 · S6 | James shares a reviewed branch with Olivia only. Olivia can read along as messages arrive. | Olivia sees the earlier messages and new replies as the agent writes them. She cannot type, stop a run, approve a request, browse James's Mac or open his Home. | Put James's Mac to sleep while sharing. The shared chat becomes unavailable. Wake it and recheck access. For other cases see J46 through J51. | Partial. The board offers a share and clones messages on fork. It cannot prove a viewer has access only to one transcript |
| J31 · S7 | James and Olivia use the same server. Can either see the other person's notes? | James reads Blue. Olivia reads Green. Neither person ever overwrites the other person's file. | Try opening the other person's file link. Neither person can browse the other's private files, drafts or sessions. A shared bot works differently in J44. | Partial. Wizard tied to Fieldnotes without private environment checks |
| J32 · S7 | Owner revokes worker access during a run with another queued, then restores access | Return to retained results and verify shares stay closed | Repeat with pending approval and delegated result, W3 to W9 | Missing. Connectivity toggle cannot revoke grants |
| J33 · S7 | Worker settings, reauthenticate a provider, then retire a disposable worker | Return via old links, published versions still open | Cancel removal or connect a different host at the old address | Partial. Provider setup without retirement |

### After first release, still interactive in the full prototype

| ID · slice | Entry and action | Result and return | Failure or recovery | Prototype source |
| --- | --- | --- | --- | --- |
| J34 · S8 | Invite two specialists to a private thread and ask for competing proposals | Reopen attributed replies and coordinator summary | Stop one participant and show unresolved disagreement | Missing. Single Iris response |
| J35 · S8 | First release check. Open a specialist's delegation settings. Only **Ask first** and **Manual** are available. No allowance setup is required. | Later, when Automatic delegation is ready, try setting a limit and checking what remains after a job. | Only in the later test, exhaust the allowance across workers and check which jobs wait for approval. | Partial. The proposal has a mode toggle. Limit enforcement is deferred |
| J36 · S8 | Connect a personal tracker account, filter the combined board and open an issue | Return to the source workflow, with edits handled externally | Disconnect the account and hide restricted titles | Missing. Native tasks only |
| J37 · S8 | Add an assigned issue to Today, add private notes and subtasks, then plan the day | Reopen the original issue with no private changes visible | Lose issue access and keep unrelated personal work | Partial. Private reference only |

## Which files will the worker use?

Apply [R9](workers.md#which-files-a-remote-session-uses) when J02 changes workers. The [current launch path](../../packages/core-rs/crates/mainframe-chat/src/lifecycle_manager/spawn_prep.rs) resolves a directory on the daemon host. The prototype's `60-runs.js` displays a fixed checkout of main. Neither establishes how the selected files get there.

| ID · slice | Entry and action | Result and return | Failure or recovery | Prototype source |
| --- | --- | --- | --- | --- |
| J38 · S5 | Attach the website repo on the Mac. Commit locally without pushing, edit another file, then choose the server in Run on | Confirm a worker checkout or clone. Compare its actual commit with the Mac. Reopen the session and inspect the worker diff | If the desired revision is unavailable, keep the prompt. Run on the Mac, make the commit available separately or explicitly choose another revision | Missing. Fixed checkout step |
| J39 · S5 | James attaches one file, then asks about the whole folder. | The agent explains what it needs. The chat stays on the server. | Check that the agent neither guesses where the folder lives nor proposes a job on another computer. No files change. | Missing. No check for unavailable inputs |
| J40 · S5 | Select both website and brochures. The worker has only the repository. Ask for a build using both | James selects a folder on that worker before launch. Verify the terminal location and reopen the results. Separately ask about a published artifact without selecting folders | Cancel setup, keep the prompt and start no build. Never run against a similarly named folder | Missing. No multiple-source check |
| J41 · S7 | On a project worker, start jobs for both members and delegate a review referencing one Mac file | Reopen each private workspace and check the returned review contains only the requested input | Revoke access mid-run. Block the next personal read. Changing workers never inherits a source grant | Missing. No per-member folder mapping |
| J42 · S5 | In chat, ask the coordinator on the server to have Finch build the iOS app on This Mac. Finch checks the checkout and reports any mismatch in chat. | Open the Mac child session, then return to the same remote parent for the report. Compare the revision and local edits with what was requested | Disconnect the Mac, change the checkout and reconnect it. Wait for a fresh choice if inputs changed. Repeat with a lost reply, X21 | Missing. The fixed job in `60-runs.js` starts from New Session |
| J43 · S5 | In a private Mac session commit without pushing, edit a tracked file and add a new file. Choose Continue on another worker, review and confirm | Open the continuation in a fresh server worktree. Sleep the Mac and keep coding. Wake the Mac, reopen the read-only original and follow its link. Check that later edits did not sync back | Cancel, conflict with an existing checkout, then interrupt the transfer before and after the switch. Recover one writable session, X22 | Missing. No move or read-only original |

## Templates and shared bots

| ID · slice | Entry and action | Result and return | Failure or recovery | Prototype source |
| --- | --- | --- | --- | --- |
| J44 · S7 | After J20 and J31 the owner creates Shared Designer from the same template on Studio Server. Olivia asks it for a landing page from her Mac | James follows Olivia's live transcript under **Northwind → Sessions**. He selects **Bots → Shared Designer** to ask his own question. Each person reopens their own conversation from Bots. Check attribution and the same saved brand decision in both. | James cannot type, stop or approve in Olivia's session. Disconnect the server, then reconnect. Both private Designers still work locally | Missing. No shared bot history |
| J45 · S7 | From private Home, mention Shared Designer. Review the exact request and the audience of project members with Studio Server access. Send only the shared brief | Olivia opens the attributed request on Studio Server. James follows the link from his private Home. No Home history appears | Try a private attachment, cancel, then send a permitted request. Revoke James's worker access mid-run, X24 | Missing. No audience review |

## Who can follow a shared session?

These are alternatives and edge cases for J30. Test each independently. Use a private branch with fictional data and a project that both people have joined.

| ID · slice | Entry and action | Result and return | Failure or recovery | Prototype source |
| --- | --- | --- | --- | --- |
| J46 · S6 | James shares **Launch copy** with Olivia only. She opens it from the notification. A reply mentions a Mac file, quotes one sentence and links to a private child session. | Olivia can see the quoted sentence. She cannot open the file, the child, sibling sessions or the terminal. James's Mac never appears in her **Run on** list. | Open the link under a different account. It reveals neither title nor transcript. Try opening a separately published brief. That link uses its own project permissions. | Missing. No file or worker permission checks for viewers |
| J47 · S6 | Share a branch running on a personal server. Close James's Mac while the server writes a reply. Then disconnect the server itself. | Closing the Mac changes nothing for Olivia. When the server disconnects, show "Waiting for the session's worker". On reconnect, check access and resume from the last message without duplicating text. | James stops sharing from another device while the server is offline. Olivia's link stays closed after reconnect. The server must check access before sending history. | Partial. Connectivity controls without this reconnect check |
| J48 · S6 | Olivia chooses **Fork privately** halfway through a streamed reply. James stops sharing after her fork opens. | Olivia can continue from the last completed turn on her Mac with her provider. The unfinished reply and later messages stay out. James cannot read her fork. Her copy still opens after his Mac sleeps. | Revoke before the fork is saved. No partial conversation survives. Try again with a private attachment. Only material Olivia can access may be copied. | Partial. The board copies all messages immediately |
| J49 · S7 | James tries to share a private branch on Studio Server with Olivia only. Olivia is a Northwind member without access to that project worker. | **Proposed.** Explain that she needs Studio Server access. Sharing grants none. Once both have access, James can share. Olivia still cannot browse his private workspace. | Remove Olivia's worker access while she watches. Close her view. Restore access and require a new share for her. Removing James's worker access ends all his shares there under D24. | Missing. No separate worker revocation |
| J50 · S6 | James shares one reviewed branch with the project and another with Olivia personally. She leaves and rejoins. | **Whole project** follows current membership. A **Selected members** grant ends for Olivia when she leaves. Using the same account to rejoin does not revive that grant. | In another run, change Launch plan to **Selected members** while Olivia is offline and leave her out. On reconnect she cannot read its history or new messages. Private forks she already made remain hers. | Partial. The board offers audience choices without the full membership lifecycle |
| J51 · S7 | James wants Olivia to read the outcome tomorrow while his Mac sleeps. Compare **Share session**, **Publish artifact** and starting work on Studio Server. | For the final brief, publish a reviewed version. It opens while the Mac sleeps. For a live transcript independent of the Mac, start the work on an available server and share a reviewed branch there. | Sharing never moves the session. For an eligible idle coding session, end any share and try J43 before sharing a new branch at the destination. A coordinator branch stays with its bot. | Missing. No comparison of source availability or explicit move |

## Personal coordinator instructions

| ID · slice | Entry and action | Result and return | Failure or recovery | Prototype source |
| --- | --- | --- | --- | --- |
| J52 · S3 | Under the proposed update in J08, Olivia opens **Northwind → Settings → Bots → My instructions** and writes "Use bullet points." James leaves his blank. Both ask for an issue summary. | Both summaries include issue numbers. Olivia's summary uses bullets. James's format stays unchanged. James can see the project instructions but cannot inspect her private text. Edit the project instructions again. Her preference survives. | Remove her preference. The next reply uses the project defaults. A personal preference can change formatting. It cannot remove a required issue number, expand access or approve a job. | Missing. No personal instruction field |

## Project sidebar

The hierarchy follows the [project sidebar design](OVERVIEW.md#where-we-start). In this example both projects are visible. James can open either Home by clicking the project name. The child rows illustrate a proposed way to follow delegated work.

```text
New session
My Work
Projects                  Filter
  Northwind
    Bots
      Coordinator
      Finch
      Designer
    Sessions       Group  Filter
      Get ready for launch
        Check every link
        Update the docs
      Launch copy
  Studio
    Bots
      Coordinator
      Editor
    Sessions       Group  Filter
      Review the cover
```

| ID · slice | Entry and action | Result and return | Failure or recovery | Prototype source |
| --- | --- | --- | --- | --- |
| J53 · S2 | **Projects → Filter**. Select Northwind and Studio. Click **Northwind** to open its Home. Verify the first row under **Bots** reads only **Coordinator** and opens the same Home. Choose **Bots → Finch** to talk to Finch. Under **Sessions**, open **Get ready for launch**. Search for that session from the title bar. Check that the left rail has no duplicate search icon. | **Proposed.** Group Northwind sessions by recent activity and filter to **Running**. Keep Studio and both bot lists unchanged. Expand the running session, open **Check every link**, then return to its parent. | Hide Northwind with the project filter while a draft is open. Keep the tab and draft. Show Northwind again, clear its session filter and reopen the same transcript. James shares only a reviewed parent branch with Olivia. Her window shows no private child names or counts. | Partial. `desktop.mjs` has project switching and a session list. Bots appear in settings. The proposed project tree is missing |

## Names and terms by journey

Open the [interactive checklist](JOURNEYS.html) in a browser from a local checkout. Each journey includes its glossary entry. Review marks and notes stay in that browser when storage is available. Export saves a Markdown copy.

- J01 · **James** creates two projects, **Northwind** and **Studio**. **Studio files** is a folder on his Mac. **Olivia** uses a separate account. **Home** shows a project overview and a private chat with its coordinator.
- J02 · **Northwind** is James's project. **Run on** chooses which computer runs the session. **This Mac** is the computer in front of him. **Finch** is his private bot.
- J03 · **James** owns **Northwind**. **Finch** and **Iris** are his private bots there. **Studio** is his other project. **Olivia** uses a separate account. A **child session** is a separate chat for a task the coordinator hands off.
- J04 · A **file** is the original. An **artifact** is an independent item you can publish in versions. Its **draft** is private.
- J05 · **Northwind** is James's project. **Home** includes his private chat with its coordinator. **Launch copy** is a branch, a separate chat that starts from a reply in Home.
- J06 · A **repository** tracks a set of files in Git. A **checkout** is the working folder for one copy of those files.
- J07 · **Northwind** and **Studio** are separate projects. **Finch** is James's bot for Northwind. Its **home worker** is the computer that runs it and keeps its history.
- J08 · **James** owns the **Northwind** project. **Olivia** is a member. Each has a private **Home** chat with the coordinator. **Launch copy** is a separate chat James started earlier.
- J09 · A **handoff** gives a specialist one task in a separate session. The **coordinator** brings the answer back to your chat.
- J10 · **Personal memory** holds preferences only you use. A global preference applies across projects. A project preference applies in one.
- J11 · **Northwind** is the project James shares with Olivia. **Project knowledge** is information its members and their agents can reuse.
- J12 · **My Work** is your private view across projects. **Today** is the list you choose for the day.
- J13 · The **personal assistant** works across your projects. A **coordinator** works inside one project. Each has its own conversation.
- J14 · A **Cloud account** identifies you to shared projects. **Local projects** can work on your Mac while you are signed out.
- J15 · **James** owns **Northwind**, a project on his Mac. **Olivia** is the person he wants to invite. **Cloud** hosts the records members share.
- J16 · **Olivia** is the invitee. **My Work** is her private inbox. Accepting adds **Northwind**, James's project, to her sidebar.
- J17 · An **issue** is a task that project members can see. **Olivia** is the teammate responsible for it.
- J18 · **James** owns the project. **Olivia** is the member he removes. **Quarantine** keeps drafts based on revoked content locked.
- J19 · An **owner** manages membership and deletion. **Leaving** ends your membership. **Deletion** removes the project for everyone.
- J20 · **James** and **Olivia** work on **Northwind**. The **Designer template** shares instructions and skills. Each person makes a private bot from it.
- J21 · A **draft** belongs to its author. **Publish** makes a version available in a project folder. **Olivia** is another project member.
- J22 · **Northwind** is the project. **Launch brief** is a published artifact. **v1** is its first published version. **Olivia** is a member with a saved link.
- J23 · **Olivia** is editing a published artifact. **v1**, **v2** and **v3** are successive publications. **Restore** starts a private draft from an earlier version.
- J24 · **Olivia** is the reviewer. **v2** is the version she reviews. An **issue** is the project task that requested the work.
- J25 · A **bundle** groups an HTML page, styles, scripts and images into one artifact. A **preview** runs that page with its own permissions.
- J26 · **James** and **Olivia** edit separate drafts of the same artifact. **v1** is their starting version. **v2** is the update James publishes first.
- J27 · A **personal worker** is a computer only you can use through Mainframe. A **provider** supplies the AI that runs there. **Run on** lists available computers.
- J28 · **This Mac** is James's laptop. His **personal server** runs the session and stores the file. The Mac displays the file and saves edits back to the server.
- J29 · **Pocket** is Mainframe on your phone. A **job** is a task running on another computer. An **approval** lets it take a requested action.
- J30 · **James** and **Olivia** belong to **Northwind**, a project. **Launch copy** is a separate chat James started from his private **Home** conversation. It runs on his Mac.
- J31 · **Northwind** is the project. **Studio Server** is the computer that runs jobs for Northwind. **James** owns the project. **Olivia** is a member with her own account and Mac.
- J32 · **Worker access** lets a member use one computer. **Project membership** lets them see shared project work. An owner can remove one without removing the other.
- J33 · A **worker** is a connected computer. Its **provider** runs the AI. **Retire** disconnects the computer from Mainframe.
- J34 · **Specialists** are bots with different instructions. The **coordinator** runs the discussion and compares their answers.
- J35 · **Ask first** requires approval when the coordinator proposes a handoff. **Manual** waits for an explicit request. **Automatic** would let the coordinator delegate within a limit. Direct private @mentions run immediately in every mode.
- J36 · A **tracker** is an external service such as Jira. The **combined board** shows issues you can read through your own account.
- J37 · An **issue** is a team task. **Today** is your private plan. Adding the issue keeps a link to the original.
- J38 · James's **Mac** and his **server** have separate copies of the website. A **commit** is a saved Git revision. A local commit may be missing on the server.
- J39 · **James** is working in a chat on his **personal server**. He has attached one brochure, **brief.md**. The session has no access to the rest of the folder.
- J40 · The **website** is a Git repository. **Brochures** is a separate folder on the Mac. The **worker** is the server selected to run the build.
- J41 · **James** and **Olivia** each have a private workspace on one **project worker**. A **reference** gives a job access to one selected item.
- J42 · James's coordinator runs on his server. **Finch** is his private bot on **This Mac**. Finch uses the Mac's copy of the code to build the app.
- J43 · The **Mac** runs the original coding session. The **server** is its destination. A **worktree** is a separate working copy of the repository.
- J44 · **Northwind** is James and Olivia's project. **Studio Server** runs their **Shared Designer** bot. Each also has a separate private Designer on their Mac.
- J45 · **Home** is James's private coordinator chat. **Shared Designer** is a team bot on **Studio Server**, the project's computer. **Olivia** has access to both the project and that computer.
- J46 · **Launch copy** is James's chat on his Mac. **Olivia** is the teammate he invited to read it. A **child session** is a separate chat for a delegated task.
- J47 · **James** runs the chat on a **personal server**. His Mac is just one way to open it. **Olivia** reads the shared chat from her own Mac.
- J48 · **James** shares his chat with **Olivia**. A **fork** is a separate, private conversation Olivia can continue using her own AI account.
- J49 · **Northwind** is the project. **Studio Server** is the computer that runs James's chat for Northwind. **Olivia** belongs to the project but has no access to that computer yet.
- J50 · **Northwind** is a project owned by **James**. **Olivia** is a teammate he invites. Both chats run on James's Mac. **Studio Server** is a computer the team can use in other examples. This one needs no server.
- J51 · **James** wants to share work with **Olivia**. **Studio Server** is their project's computer. It can keep running while James's Mac sleeps. A **published artifact** is a version saved in Mainframe Cloud.
- J52 · **James** owns the project. **Olivia** is a member. **Project instructions** apply to both coordinators. **My instructions** apply only to the member who wrote them.
- J53 · **James** has two projects, **Northwind** and **Studio**. **Finch**, **Designer** and **Editor** are bots. **Get ready for launch** is a session with two delegated tasks. **Olivia** is a teammate.

## Connected replay and acceptance

1. From empty state, follow J01, J02, J04, J07 and J03. Use new names and a unique phrase in the draft. Close the child tab, find it again, and check its question and reference. Switch to Studio. Nothing private from Northwind should appear there. Give Studio its own bot, **Editor**, and a session called **Review the cover**. Leave Studio's coordinator greeting unanswered.
2. In Northwind, invite Olivia through J15. Have her accept through J16. Create an issue and assign it to her through J17. Create both private Designers through J20.
3. Start **Get ready for launch** in Northwind. Delegate **Check every link** and **Update the docs** as child sessions. Keep the parent running while you try J53 with both projects visible. Share only a reviewed branch of the parent with Olivia. Check that she sees no child names or counts.
4. Publish the draft as **Launch brief** through J21. Copy the v1 link in J22. Have Olivia publish v2 through J23. James requests review through J24. Verify the v1 link and check the review after restoring v1 as v3. Repeat with a second brief for J26. Check that sharing a result exposed neither private conversation.
5. Sign out of Cloud and pair a personal server through J27. Sign back in, repeat J02 remotely with J38 to J40 and open the file through J28.
6. Northwind's coordinator stays on **This Mac** after J03. In **Studio → Settings → Bots**, choose the personal server for Studio's coordinator before sending its first message (D57). Create a private Finch in Studio on **This Mac**. From Studio Home, ask the coordinator to delegate the Mac build to that Finch through J42.
7. Move a separate idle coding session through J43. Return to Northwind. Fork **Launch copy** through J05, edit the coordinator instructions through J08 and share the reviewed **Launch copy** branch through J30. Olivia keeps her private fork when James stops sharing. Repeat with J46 to J48. Run J50 on a separate test project so removing Olivia leaves this walkthrough intact. Try J52 with both members.
8. Set up a project worker with J31 and J41. Test J49 and J51, then restore both members' access. Use the ownership transfer in J19 to make Olivia the owner and keep James as a member. Run J44 and J45 as Olivia and James before revocation. James starts a private session on the project worker and shares a branch of that session. Olivia forks it to her Mac, then revokes James's access to that worker through J32. She keeps the fork and the live share ends.
9. Repeat from a returning user's saved state. Record the board revision, journey ID, steps actually replayed, observations in both windows and any blocked step. A milestone jump can set up a failure test. It cannot demonstrate how the preceding object was created.

After the individual paths, [combine them](INTERACTIONS.md#connected-replay) to test changes of revision, access and audience while a job runs. E1 to E14 remain separate feasibility checks.
