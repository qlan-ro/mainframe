# Continue on another worker

This is an explicit, one-time move of an idle private coding session. The person keeps one entry for the chat: once it is open on the destination, the original leaves every list. Nothing on the source is deleted. The destination gets the reviewed conversation text and a new Git worktree on the same branch name. There is no background file sync. This flow never pushes or changes an existing checkout. It starts a model only when the move carries a next step.

## Protocol

The desktop connects to both workers with the caller’s existing access. The destination project is chosen explicitly. The active source worker serves the session and the destination worker serves the chosen project. All routes below use the usual worker authentication and data envelope. A request to a project workspace must go through its access gateway.

1. Fetch the destination Git advertisement. The destination runs `git fetch` first, so work a remote already has does not travel. It reports a failed fetch and carries on, because its clone may already hold the needed base. Read the whole conversation on the source with `GET /api/chats/{chat}/move/conversation`. On the source, review the active session against that advertisement. Show what will move, including staged and unstaged files, new files, unpushed commits and the actual transcript text. List exclusions and the provider that will use the destination account. Include edits to files marked skip-worktree or assume-unchanged. Leave out the project’s own linked worktrees; refuse any other nested repository. Refuse a submodule with uncommitted work, and one with filtered paths, because looking for that work would start its filters. `scheduled` names the timers the chat’s agent set, as far as the conversation shows them. They end with the move. Reject incomplete or changed input. Nothing from the source reaches the destination until confirmation.
2. On confirmation, stream the reviewed Git bundle from the source to the destination, check the selected conversation again and stage on the destination. The destination imports into a fresh worktree, preserving the existing checkout. It holds reviewed text privately for activation. No destination chat can accept messages yet. If preparation fails the original is still writable.
3. Recheck access and the reviewed source. End a live share of the session. If Cloud does not confirm the end, nothing moves. Commit one permanent link from the source under the same lock as turn admission. A conflicting link fails. This commit is the only switch of ownership. Under the same lock the source then ends the chat’s provider session, where its timers live. Repeating the commit tries again if that session did not stop. The launch processes and tunnels in the chat’s directory end too, unless another open chat runs there. The files stay until the person deletes them. A turn the agent still starts by itself on a moved chat is dropped, and its session ended. The original’s session panel shows those timers as stopped. A lost reply requires reading source status before trying activation or cleanup. Never infer failure from a timeout.
4. Activate the move using the committed link. The destination creates a chat once with the imported text as completed history. The worktree goes on the source’s branch name, or that name with a short number when it is taken. The chat’s `branchName` holds the final name. Moving that chat on asks for the name without the number, so it returns to the original name wherever that is free and never collects a second number. Repeating activation returns that chat. A destination that goes offline after commit can be opened later from the original session. Losing access never makes the original writable again.
5. Tell the source which chat the original became, with `POST /api/chats/{chat}/move/arrived` and `{moveId, fingerprint, chatId}`. From then on the source leaves the original out of its lists. See [One entry](#one-entry).

## One entry

A moved chat carries `moved: {to, chatId?}`. `to` is the link of the committed move. `chatId` is the chat on the destination and is set once step 5 has reached the source.

| `moved`                       | What the lists show                                                                                                                         |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `to` alone                    | The original, marked **Moving**. The desktop that moved it finishes the move by itself. Opening the chat from the original finishes it too. |
| `to` and `chatId`             | Only the chat on the destination. The sidebar, Home, search, **Continue**, recent sessions and the phone leave the original out.            |
| `to` is `member:<membership>` | The original, marked **With** and the person’s name. The source refuses step 5 for a hand-off to a person.                                  |

The source decides this, so every device shows the same entry. `GET /api/chats?recent=` skips a finished original. `keep`, `ids` and `GET /api/chats/{chat}` still return it, so that an old link or notification can open it. A finished original no longer counts as a user of its worktree, and its task chats get rows of their own. An agent’s `chat_list` leaves it out too, while `chat_read` still reads it. The app then opens the chat named by `chatId` when it knows that worker and the worker answers. Otherwise the original opens read-only and names the worker the chat is on.

A message the person had typed and not sent goes to the chat on the destination when the app opens it. So do messages that failed, may have been sent or were taken back; their comments and captures go as the text and files that were sent. Notes on code and captures still in the message box, and a referenced file, belong to the old checkout and stay behind, and the review names them. When the message has files that only the app holds in memory, the same note says that quitting before the chat arrives loses them. Files the worker already has are not at risk. A hand-off to a person leaves every unsent message where it is. The review says so, and the read-only original still shows the failed ones to copy.

If the report in step 5 is lost, the original stays listed as **Moving**. Opening the chat from it reports again. A chat that moves back becomes a new chat with its own row, and the one it left is replaced the same way. An old link then follows each move in turn. Worker schema 84 stores the arrival.

## Bot questions

`GET /move/conversation` includes what the member asked this project’s bots from the session, in order and at its place in the transcript. Each exchange becomes two text rows, `@Finch <question>` and `Finch (project bot) answered: <answer>`. The destination’s agent reads them as history. A hand-off to a person carries them too, so the owner sees them in the review. The consult itself and what was said in it later stay on the source worker.

An answer that can’t be carried leaves a sentence in its place, and `POST /move/review` and `/offer-review` name it in `losses` as `{kind:"botAnswer",bot,question,reason}`. The reason is `unfinished` when the bot was still answering or stopped early, and `unavailable` when its chat was deleted or can’t be read.

The source worker has no record of questions sent to a shared bot or to a bot on another worker. Only the desktop that sent them knows those, so it has to name them in its review.

## Files

`POST /api/chats/{chat}/move/export-stream` answers with one binary stream: a short header with the manifest, then the bundle, at most 50 MB. `PUT /api/projects/{project}/continuations/{move}/bundle` takes the same bytes. The destination checks their length and hash and keeps them until staging, or for a day. Sending them again replaces them. Staging uses them. The writer and reader live in the Git library and work over any reliable transport, so a direct transfer between two people can reuse them.

## New files that stay

A person can keep new files out of a move, up to 200. `leaveOut` names them by exact path, taken from the review's `unstaged` list. The desktop sends it beside the advertisement to `/review` and `/offer-review`, and in the `check` of the export, the commit and a member's offer. The review answers with `git.leftOut`. The desktop refuses to go on when the answer has no `git.leftOut`, because a worker too old for this would send the file. A file deleted since is simply absent from the list. The files stay in the chat's folder on the source, whose link names them in `leftOut`. Staging takes `leftOut` for the note that opens the moved chat. A tracked file can't stay behind.

## Cloning a missing project

When the destination lacks the project, `GET /api/chats/{chat}/move/remote` gives the address of the source’s Git remote. `GET /api/projects/{project}/clone-source` answers the same for a project without a chosen session, which Run on uses. Only https and ssh addresses qualify, and credentials are removed first. The member names a folder and starts the clone as a separate step with `POST /api/projects/clones`. With `projectId` the clone becomes the first folder of that named project, as with a shared project someone joined without its code. Otherwise it becomes a project of its own. The destination uses its own Git sign-in. Poll `GET /api/projects/clones/{id}` for progress and cancel with `POST …/{id}/cancel`. A failed or cancelled clone leaves the folder as it was. The worker keeps these jobs in memory, so a restart forgets them.

## What the moved chat shows

Staging takes `source`, the link of the owner’s own worker the chat leaves, and activation takes `person`, who handed it over. The destination keeps one of them with the commits and files that came along, and with the branch name when it had to differ. The divider between the copied messages and the new ones shows them as `moved`, so the chat says “Moved from Studio” or “Handed off by Olivia”.

A copied message keeps the time it was said. One whose time the source doesn’t know shows the time of the move.

A copied tool step has only its tool’s name and output. The transcript shows it as an `imported_step`, which no client or provider acts on. Messages carry no sender, so the copy can’t name who wrote each one.

## What the chat keeps

`GET /move/conversation` returns `state`: how the chat runs, its pin, its tags with their colours, its pull requests and its bookmarks. The desktop passes it to staging, which checks it and refuses other values on a retry. Activation writes it in the transaction that creates the chat, before the next step goes out.

The moved chat never asks less than it did on the source:

- It keeps the chat’s permission mode and plan mode, whatever new chats start with on the destination.
- An Auto that the source’s provider turned down moves as Interactive, also while the chat plans, because the chat was asking.
- Another provider follows the rules of a provider switch. Auto becomes Interactive where the provider has no Auto, and plan mode ends where it has none.
- A worker that sends no `state` leaves a chat on Interactive, without plan mode.
- `POST /move/commit` takes the staged `settings` and refuses once the chat has others. A change of settings doesn’t change the chat’s `updatedAt`, so the review’s check alone would miss it.

The model, effort and other tuning belong to the provider. With another provider the destination’s defaults for it apply. They also apply to what the chat left open and to a model the destination’s catalogue doesn’t list.

A tag the destination already has keeps its colour there. A bookmark names its copied row by position, because the copied messages get new IDs. It lands on the prompt of the turn it marks. A turn the agent began by itself is copied as part of the prompt’s turn before it, so its bookmark lands there. A bookmark whose turn didn’t travel is dropped.

A chat handed to another person keeps none of this and starts under the recipient’s own defaults.

## Next step

Activation sends the move’s next step as the chat’s first message. The destination clears the stored step before it sends, so neither a retry nor a restart sends it twice. If the worker stops between the two, the step is lost and the member types it. A step that certainly never reached the agent is stored again and goes out on the next activation. Leave `nextStep` out when the session goes to another person.

## Handing a chat to a member

A project member accepts the offer in Cloud and picks one of their own workers. Cloud holds the offer and never the chat. The files and the conversation go from worker to worker over one encrypted stream. See [Hand-offs between members](CLOUD.md#hand-offs-between-members).

On the source worker, under `/api/chats/{chat}/move`:

- `POST /offer-review` compares the chat with the live branches of its Git remote, because nobody knows the recipient's worker yet. It reads the one remote the recipient would clone. It refuses a project whose remote has no branch or can't be read.
- `POST /offer` notes what the owner reviewed and agreed to. It copies nothing. The owner can keep working, and what they do until the recipient accepts goes along. `POST /offer/sent` ties the agreement to Cloud's offer.
- `POST /offer/prepare` makes an accepted chat ready to send, [as it is by then](#what-an-accepted-offer-carries).
- `POST /offer/serve` sends the prepared copy to the chosen recipient and nobody else.
- `POST /offer/complete` makes the original read-only, with `member:<membership>` as its destination, and ends its provider session, launch processes and tunnels. It works whatever still waits in a chat that already rests. `POST /offer/release` forgets an offer that ended and drops its copy.

The worker keeps its record of an offer when the chat or its project is removed, because only a signed-in device can withdraw the offer in Cloud. It deletes a prepared copy at once, refuses to send it and lists the record with `chatDeleted: true`. The device withdraws the offer and then releases the record. Worker schema 80 lets the record outlive the chat. History cleanup skips a chat with an open offer.

On the recipient's worker:

- `POST /api/projects/handoffs/receive` opens the stream and receives in the background. `GET /api/projects/handoffs/{offer}` tells how far it is.
- `POST /api/projects/{project}/continuations/take-over` prepares a worktree. The recipient looks through it with `continuations/review`. No agent starts until they send a message. If the worktree can't be prepared, what arrived stays and the recipient can try again or pick another project.
- Cloud's `complete` comes first, then `continuations/activate`.
- `POST /api/projects/handoffs/{offer}/discard` stops a transfer and removes the copy when the owner takes the chat back.

`GET /api/projects/handoffs` lists what a worker still holds. A copy whose offer was completed but that never became a chat stays there, so the recipient can finish after a crash. Every step can be repeated. A copy that arrived but was never prepared is removed after a day.

The desktop asks its workers what they hold every few seconds: the one in use, This Mac, the paired ones and every project worker opened on this device. A sender's project worker therefore stays online for the recipient after they switch away from it. An offer sent from a project worker on another computer waits until that computer runs or this one opens the worker.

When Cloud's list lacks an offer that a worker still holds, the desktop asks for that [offer's outcome](CLOUD.md#hand-offs-between-members) and lets go only when Cloud says it ended. Cloud can still answer that after the project was deleted, so the chat goes on in one place only. A received copy of a project deleted before Cloud kept those answers can still be opened. A copy on one worker is discarded once another worker of the same person completed the offer.

### What an accepted offer carries

Once Cloud says the offer was accepted, the sender's desktop asks the worker that has the chat to prepare it. The worker takes the chat's input lock, reads the conversation and the checkout as they are at that moment, and compares them with what the owner agreed to. It fetches from the Git remote again first. Then it answers `ready`, or `blocked` with the kind of hold-up.

| `by`     | What holds the chat up                                                                 | What ends it                                                                    |
| -------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `busy`   | A running turn, a pending request, queued messages, background tasks or delegated work | It ends by itself or the owner answers. The desktop asks again every 5 seconds. |
| `review` | Something the owner has not agreed to                                                  | They look through the chat again and confirm, or undo it                        |
| `files`  | A symbolic link, a submodule change or an LFS file                                     | They fix it                                                                     |
| `size`   | More than 50 MB                                                                        | They push the branch                                                            |
| `git`    | An operation in progress, conflicts, or a remote that can't be read                    | They fix it                                                                     |
| `other`  | For example a last reply that didn't finish                                            | They fix it                                                                     |

A blocked chat stays an ordinary chat. Nothing is kept or sent. The desktop tries again every 15 seconds, and the owner can press Try again. The owner reads the exact reason in the chat and finds it under Needs you. The recipient reads the kind of hold-up, never a file name.

What the owner agreed to is stored with the offer: the files that look like secrets, the ignore rules and ignored paths, and the kinds of losses the review showed (bot answers, scheduled work and ignored files). These wait for the owner's word:

- a file the ignore rules kept back when they agreed, also when the rules changed since, when the file is new or when it was forced into a commit
- a new file that looks like a secret
- a kind of loss the review didn't show

`prepare` with a `check` is that word. It covers exactly the state in the check, and any other state needs another look.

A ready chat rests: it takes no message, its provider session and timers end, and a restart doesn't change that. So nothing said after the copy was made can get lost. Cloud's `complete` is still the one switch of ownership. Until then the owner can take the chat back, which removes the copy and frees the chat, also from the phone, which shows where the offer stands. Its timers don't come back. Files that someone edits in the folder while the chat rests don't travel. They stay in the folder.

Repeating `prepare` returns the copy that exists. Worker schemas 85 and 86 hold the agreement and the moment the chat began to rest.

### Moving or offering a chat that is already offered

The owner can move a chat with a pending offer to another worker or offer it to someone else. The review says that this withdraws the offer. The desktop withdraws it with Cloud's `supersede`, which fails once the recipient accepted, then releases it on the worker and goes on. A move does this after the copy is staged and right before the commit, so a move that fails earlier leaves the offer alone. A new offer does it before the worker notes the new agreement. If a later step fails, the offer is gone and the chat stays with its owner.

An accepted offer doesn't make way. The owner has to take the chat back first. The worker refuses to move a chat while it has an offer, so a move and an acceptance can't both go through.

How two things at once end:

| At once                                                                           | Outcome                                                                                 |
| --------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| The recipient accepts while a turn runs                                           | The turn finishes and goes along                                                        |
| The owner sends a message while the chat is prepared                              | It gets in first and goes along, or it is refused and stays in the composer             |
| The recipient accepts while the owner moves the chat or offers it to someone else | Cloud lets one through. The other person reads that the chat was accepted or withdrawn. |
| The recipient accepts while the sender is offline                                 | The chat is prepared when the sender's desktop reaches its worker again, as it is then  |
| The owner takes the chat back while it is prepared                                | Nothing is kept and the chat goes on                                                    |
| A reply is lost                                                                   | Every step repeats safely                                                               |

## Ownership

The Git library owns review, bundle validation, import and status. Worker schema 62 records the source link. Schema 63 stores the destination import. The desktop orchestrates the two private connections. Neither the conversation nor the Git bundle passes through Mainframe Cloud.

A user mention or a model suggestion cannot authorize a move. The conversation that moves leaves out the suggestion itself, which would still say that nothing has moved. Omit automation sessions, scratch sessions, temporary side chats, bot conversations and busy sessions. Forks can move. A delegated session can move once its task has finished. Provider credentials and private context never enter the imported history. Treat tool output as inert text. Surface any material already quoted in a reviewed message to the person making the decision. The review’s `secrets` names every file in the bundle that looks like an environment file or a private key. It reads the commits that travel, so a staged file, one in an unpushed commit and one a later commit deleted all count. A list cut short keeps its full count.

## Recovery

A personal link stores `worker:<database id>`. Query `GET /api/projects/continuation-worker-id` on the local worker and paired workers to find it. Check the ID again on the connection used for activation or cleanup. A project worker link uses `workspace:<workspace id>` and requires fresh access. Never guess where a legacy link pointed.

One runner in the desktop carries moves out above the app shell, so a move goes on while the person opens other chats or another worker. It connects to both workers by itself and never uses the active worker for it. It stops when the app quits. Before the first byte leaves it stores a record on the device: the attempt IDs, how far the move is, the provider and the files the person left out. It never stores the conversation, a message or a token. What stands in the message box goes to the outbox at the same moment (`keep-box.ts`), as one record that replaces the ones already put back in that box. After a quit it returns to the box of the chat that goes on. The move record only names the outbox record of comments that were typed and not added, which goes again when the chat stays.

| The record says | What the runner does, also at the next start                                                                              |
| --------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `staging`       | No commit was sent. It asks the source to rule one out, then discards the copy. The chat stays, and the person reads why. |
| `committing`    | It asks the source, and shows that it is checking until the source answers.                                               |
| `committed`     | It activates, reports the arrival and removes the record. It tries again while the destination is offline.                |
| `cancelled`     | It discards the copy.                                                                                                     |

Cancel works until the commit is sent. It gives the chat back at once, and the runner then follows the `staging` row. A message that reaches the source meanwhile, for example from the phone, makes the commit refuse, and nothing moves. The destination is remembered as the last one used only after the commit.

If the commit reply is lost, the runner reads the source's status. If the read shows no link, `POST /api/chats/{chat}/move/resolve` with the move ID and fingerprint returns a link that already committed or records the attempt as cancelled and returns null. Schema 68 makes this decision durable. Commit and cancellation each check the opposite table in their write. A timeout leaves the decision unknown. Retry with the same ID. Only discard a staged copy once its commit has been ruled out. A change to that copy still blocks cleanup. An import the worker never finished holds no work: staging again replaces it, and discarding removes it.

If the destination files change after commit, open the continuation from the original session. `POST /api/projects/{project}/continuations/review` returns the path, current commit and staged and unstaged files for the exact prepared worktree. The member can cancel or accept those files. Activation checks the original receipt and the newly reviewed fingerprint again. Changing even one file invalidates the choice. A changed commit or missing worktree requires restoring it on the destination. Nothing overwrites the edited files.

Only transfer creates a bundle. Reviewing later edits on the destination still checks the commit and the 64 MiB capture limit. The new files that arrived count as part of the checkout even when a personal ignore rule on that worker matches them. It does not impose the 50 MB transfer limit. If files return to their original state while a review is open, ask the member to confirm the refreshed list.
