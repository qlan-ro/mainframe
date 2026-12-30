# Changelog

## 2.17.0


### Minor Changes

- [#1313](https://github.com/qlan-ro/mainframe/pull/1313) [`062e0f5`](https://github.com/qlan-ro/mainframe/commit/062e0f5260f802503edc437e2142e78d308156f3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Desktop, mobile and the daemon now talk ACP v2, and any standard ACP client can drive a Mainframe session. Stop gives unsent queued messages back to their composer, leaves background shells running, and says when it failed or had to force the turn to end. Approvals and questions arrive as standard permission requests and forms. Each one is answered once, and stale cards close when a chat disconnects. Session settings, slash commands, plans, sub-agents, renames and deletions stay in sync on every connected client. Update the desktop app, the mobile app and the daemon together: older clients cannot connect to this daemon.

- [#1075](https://github.com/qlan-ro/mainframe/pull/1075) [`c047cdd`](https://github.com/qlan-ro/mainframe/commit/c047cdd8bca84486ad675b4ff19f4c7ce9c9971f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Running turns show their output with one progress indicator and fold into "Worked for" once the model stops, even while agents or commands they started still run. A late result adds a "Completed" row to the turn that started the work, and the turn it wakes opens with "Agent finished" or "Command finished" instead of the hidden prompt. A notification that arrives mid-turn no longer splits that turn. Sub-agent transcripts, inline and in their tab, use the same running indicator and "Worked for" records. The indicator shows only when nothing else on screen shows the turn works (Thinking after send and after a quiet second), and a run of tool calls in a finished turn's record reads as one muted line by category ("Read files, ran commands"). A running turn shows one row per step by default; with "Show steps while a turn runs" off, a run of its calls is one live line with the running call's words.

- [#1265](https://github.com/qlan-ro/mainframe/pull/1265) [`f8c1286`](https://github.com/qlan-ro/mainframe/commit/f8c1286c1bce810d3035fc24a9daef3792959ec7) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Let agents choose the reasoning effort of the chats they start with `delegate_task` and `chat_launch`, and report the effort each delegated chat ran at. Codex chats with no effort chosen in Mainframe now run at the effort set in your Codex config instead of the model's default, and the desktop and mobile composers show it.

- [#934](https://github.com/qlan-ro/mainframe/pull/934) [`92d0e4f`](https://github.com/qlan-ro/mainframe/commit/92d0e4fe63fbfb43f78519234b90299a3e32167d) Thanks [@doruchiulan](https://github.com/doruchiulan)! - External MCP clients can wait for a chat to finish or ask for input instead of polling, and a client you allow in Settings can answer its permission prompts, questions and plan approvals for hands-free use.

- [#1099](https://github.com/qlan-ro/mainframe/pull/1099) [`1d6a35b`](https://github.com/qlan-ro/mainframe/commit/1d6a35bf6b6a6ec7e9c5cebe120c70b95a9633d7) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Agents can publish a self-contained HTML page to the transcript with the `mainframe` MCP server's new `html_render` tool. Each preview is tied to the chat and the tool call that published it. The transcript shows the preview row and keeps only a reference, never the page itself. Supported web clients run the preview in a sandboxed iframe when its row is visible.

- [#946](https://github.com/qlan-ro/mainframe/pull/946) [`3724775`](https://github.com/qlan-ro/mainframe/commit/3724775b16b9e983ec6241ce800c71ddabd78c33) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The composer is one card that carries its context: project and branch above it in a new session, ongoing work above it after that, and where the session runs, its branch and its changes below. While a turn runs, a message can be queued or steered into the turn (Settings › Chat picks which one Enter does), Stop ends the turn and its sub-agents, and messages a stop held back wait in the composer. Requests from sub-agents and delegated tasks show above the composer on their own, oldest first, and Unattended asks once per session. Picking another provider's model switches the chat without a confirmation. “Always allow” lists everything it saves and says what it leaves out: a permission mode wider than Auto-Edits, or a suggestion the app cannot read, is never saved from a prompt, whichever client answers. The command a request runs shows whole, cannot be allowed before its end was shown, and what is approved keeps its stored order whatever its script.

- [#1100](https://github.com/qlan-ro/mainframe/pull/1100) [`8df1397`](https://github.com/qlan-ro/mainframe/commit/8df1397ba783c4c439428442c3290a16e1ee2c05) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Open each agent of a Claude workflow in its own workspace Agent tab, from the unfolded workflow in Activity and from the run's panel in the transcript. The tab shows the agent's prompt, its steps from its own saved transcript, live while it runs, and its result, and says plainly when that history is missing or partial.

### Patch Changes

- [#1281](https://github.com/qlan-ro/mainframe/pull/1281) [`f802f0f`](https://github.com/qlan-ro/mainframe/commit/f802f0fbc8e90405f083a12e4c7130a8a85ac943) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Code intelligence in the editor recovers better when it reconnects. A worktree chat gets a language server rooted at its own checkout instead of sharing the main checkout's. Reloading while a slow server such as jdtls is still starting no longer sends it a second `initialize`, and the server still receives `initialized` when the first editor left before sending it. Requests a server sends while no editor is connected, or that a departing editor never answered, get a reply, so the server no longer waits for one forever. Documents a departing editor had open are closed, so reopening them after a reconnect works. The unused `LspServerConfig` type is removed.

- [#1128](https://github.com/qlan-ro/mainframe/pull/1128) [`6c9c2a2`](https://github.com/qlan-ro/mainframe/commit/6c9c2a25075cb02fab16063ed0c3eb4b54fcb4f5) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix Claude task lists and a few protocol edge cases. Deleting the last task now clears the task list, a task created after an update to a later task no longer shows twice, and a task first seen through an update keeps its active wording. Sessions whose folder is under a project saved with a trailing slash appear in that project's import list. HTML previews whose title holds emoji or other wide characters open again. A Codex retry banner no longer reads its attempt count from a date or path in the error text. ACP frames with a JSON-RPC version other than 2.0, or a response carrying both a result and an error, are rejected instead of being half read.

- [#996](https://github.com/qlan-ro/mainframe/pull/996) [`1ea1979`](https://github.com/qlan-ro/mainframe/commit/1ea19797234875cb0e003eae8c89e8868b457d5d) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Load large sub-agent and older history pages faster: the daemon sends them as binary WebSocket frames that the app inflates natively, and updates are validated by tag.

- [#1008](https://github.com/qlan-ro/mainframe/pull/1008) [`412c6ca`](https://github.com/qlan-ro/mainframe/commit/412c6cad802c04da39d613ddad1d1ccfad4fb058) Thanks [@doruchiulan](https://github.com/doruchiulan)! - In the plain transcript list (preview setting), the loaded history stays bounded: it shrinks to the newest page when you scroll back to the bottom. A jump to something not loaded (a Find match, an Activity row, a link) loads a window around it instead of everything in between, and scrolling on from it reaches the latest messages. Find in that list uses only daemon search. The daemon can now raise a connection's history floor (`_mainframe.dev/history_trim`), so a window cut back to the newest page still pages.

- [#1294](https://github.com/qlan-ro/mainframe/pull/1294) [`7c42c7d`](https://github.com/qlan-ro/mainframe/commit/7c42c7dd8c5eb45566594d8e55b6546166e53e86) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Claude chats now clear "Compacting" when Claude resumes work without adding a compaction marker.

- [#1091](https://github.com/qlan-ro/mainframe/pull/1091) [`cef1aec`](https://github.com/qlan-ro/mainframe/commit/cef1aece24cd4d0eb3ad59bb05d9f3538f08846f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Show context usage in a composer card with a progress bar and a compact action near the limit. For Claude sessions the card breaks the window down the way Claude Code's `/context` does: system prompt, system tools, MCP tools, custom agents, memory files, skills, messages, the autocompact buffer and free space, each with its tokens and share of the window. Codex sessions keep the used / limit view.

- [#1358](https://github.com/qlan-ro/mainframe/pull/1358) [`46fa1be`](https://github.com/qlan-ro/mainframe/commit/46fa1beb6c702eb76ccf89367ba63921373559da) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix nine Git bugs. Pushing a branch created from a remote branch such as `origin/main` sends its commits to a remote branch of its own name instead of onto `main`, and the message names the branch that received them. The first push of a branch sets its upstream, so Pull works and unpushed commits are counted. A push goes to the branch's configured push remote, `remote.pushDefault` or tracked remote, so a pull request checked out from a fork's URL is pushed to that fork and not to origin. Git errors leave out credentials from remote URLs. Renaming a pushed branch drops its upstream of the old name. Commits leave linked worktrees out, refuse files with unresolved conflicts and name them, and say when the only changes are inside a submodule. The Branch scope in Review compares with the repository's real default branch, on origin or locally, whichever is closer, and ignores a default branch that origin has since renamed. New files in a repository without commits show their line counts. When git refuses to abort a merge or rebase, the dialog stays open and shows the reason. A changed submodule shows the commits it moved between.

- [#989](https://github.com/qlan-ro/mainframe/pull/989) [`2edaf21`](https://github.com/qlan-ro/mainframe/commit/2edaf210a2fee9e4beea698d4be6b89ffce6512d) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add a history request that returns a page of the conversation around one item, and serve history pages and search without copying the whole conversation.

- [#999](https://github.com/qlan-ro/mainframe/pull/999) [`4bddadb`](https://github.com/qlan-ro/mainframe/commit/4bddadb6cd691ffaf18ab1d26f8a433ec31d152c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - History windows are sized by whole turns. A chat opens on its last N turns and each older page adds N more, so the transcript never starts mid-turn. N is set in Settings, Chat, "Turns to load at a time" (default 10, 2 to 50). The daemon drops whole turns from the top of a window that would send more than about 1 MB. Requests without `turns` behave as before.

- [#1020](https://github.com/qlan-ro/mainframe/pull/1020) [`866cb00`](https://github.com/qlan-ro/mainframe/commit/866cb007e1c1f3fd1c8f36b9d4d2beb7ece3f2ac) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Chats nobody has open now free their display data after 10 minutes idle, instead of keeping it until the two-hour idle cleanup. The chat's messages stay in memory, so nothing is reloaded from disk or lost, and the display is rebuilt when you return. Settings › General › Chats › Free memory of idle chats chooses 5, 10 or 30 minutes, 1 hour, or never. The two-hour idle cleanup now also frees the last copy of a chat's history it used to leave behind.

- [#1052](https://github.com/qlan-ro/mainframe/pull/1052) [`26dd25b`](https://github.com/qlan-ro/mainframe/commit/26dd25bb731e0ab677d588a67d93d0b373cc3f1b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Keep long questionnaire replies readable in ACP and carry the position of a custom answer in the structured result.

- [#965](https://github.com/qlan-ro/mainframe/pull/965) [`0ddf245`](https://github.com/qlan-ro/mainframe/commit/0ddf245643731b9d3548bb9079a6e047420e7db5) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add Back and Forward to launched previews and URL tabs, and remove the address field’s status dot.

- [#1083](https://github.com/qlan-ro/mainframe/pull/1083) [`53dcb3e`](https://github.com/qlan-ro/mainframe/commit/53dcb3e8f436f59dd6f67259754c591dafc6354b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Agent questions use shadcn Questionnaire. The question gate has native radios and checkboxes, number shortcuts, arrow keys, an always-shown "Other" field (where a note for the agent goes), and a per-question Skip beside Skip all. A question may use all the room above the composer, so three options and "Other" show whole in a 500 px window; a taller question scrolls with a fade at the cut edge and never sits behind the composer. Once answered, the same Questionnaire stays in the transcript, frozen, as a full-width card. It shows the options, the chosen answers, your own words and "Not answered" for a question left open; with several questions it pages through them with the same "N of M" counter, Back and Next. A note saved with an older answer still shows. After a reload it is rebuilt from the saved answers, the CLI's answer map or the reply text; a result none of those can read says "Answer not recorded". Codex questions get the frozen card too, kept across reloads. When Codex asks several questions, each one now receives the answer given to it, and a skipped question receives none, even when two questions share the same text. Consecutive Codex questions come back after a reload in the order they were asked.

- [#1137](https://github.com/qlan-ro/mainframe/pull/1137) [`db0b753`](https://github.com/qlan-ro/mainframe/commit/db0b753d7702f4e147a037304ad77e84d8fb53a8) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Bookmark turns in the transcript and jump back to them from the Session panel.

- [#948](https://github.com/qlan-ro/mainframe/pull/948) [`7de33a7`](https://github.com/qlan-ro/mainframe/commit/7de33a7418e4773e4614cc173a07f4c9310fe032) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Redesigned transcript
  
  - Each turn has one work row ("Worked for 2m 14s · edited 3 files"). It folds when the turn ends and opens on rows, one per step. The answer stays in view.
  - A failed step is counted in the work row, which opens on it. A step that a later one made good reads "1 failed, retried" in grey.
  - Agents, delegated tasks and workflows hold their turn open with a live count until they finish. A delegated task's result appears in its own row. A live one has Stop in its row.
  - A turn that waits on a permission reads "Waiting on you" and stays open. A turn claims an end only when its own messages say one; otherwise it reads "Worked" with a dot, which is how Claude history reads after a reload. A step that never came back reads "No result recorded", and "Stopped" only where something says so.
  - Skills, plans, schedules, monitors, worktrees and notifications are pills that stay visible when the work folds. An answered question stays as a small card.
  - User messages and the turn’s reply footer show their time on hover or focus. Messages in the middle of a turn lose their footer times. A time marker appears at the start and after a 30-minute gap.
  - Links share one style and open where Settings › General › "Open links in" says: the workspace browser or the system's. A `0.0.0.0` address counts as a local server.
  - A running background command's output is readable in its row.
  - Settings › General › Transcript (Verbose/Compact) became "Finished work" (Fold/Keep open). A stored Verbose choice starts as Keep open, Compact as Fold.
  - Code in the transcript is syntax-highlighted again.

- [#1096](https://github.com/qlan-ro/mainframe/pull/1096) [`0dc2af9`](https://github.com/qlan-ro/mainframe/commit/0dc2af9b16b61ad8a83689007b7635d83cdeded5) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix seven remote preview and tunnel failures: Run previews with the same config name in different projects or worktrees keep their own tunnels; a failed tunnel-list request shows a Retry that refetches it; a port tunnel stays up until the last client or worktree showing it leaves (Stop tunnel still ends it for everyone), and a shared preview loads only once its own claim is acknowledged, and claims again before showing a tunnel that replaced it; HTTPS dev servers keep their scheme with certificate checks on, and one whose certificate isn’t trusted (or any, on an older daemon) is refused before launch with a message, leaving a plain-HTTP tunnel on the port usable; Open in browser on a remote Run preview opens the tunnel; a timed-out tunnel DNS check stays visible with a Check again action that applies only to the tunnel it checked, as does the daemon’s DNS event; and Settings tells a running named tunnel from a saved one and keeps the config when clearing it fails, saying whether the tunnel will start again with the daemon.

- [#1360](https://github.com/qlan-ro/mainframe/pull/1360) [`cbd81c8`](https://github.com/qlan-ro/mainframe/commit/cbd81c837d236b3ba6171f66b633f0e82fb89ae4) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Settings tells you what really happened. A setting that could not be saved goes back to its old value and says why, and paired devices or a tunnel that could not be loaded show an error with Retry. The provider header says whether your own executable path works and checks it again after you change it. Removing a paired device and clearing the tunnel configuration ask first. Pairing is always visible with the reason when it is off, General rows explain themselves, and Reset appears only on changed shortcuts. In the folder picker, a pasted path can be selected at once.

- [#994](https://github.com/qlan-ro/mainframe/pull/994) [`abd524e`](https://github.com/qlan-ro/mainframe/commit/abd524ecf329786cdb0bb56c71d33998a68f3dd1) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Open a sub-agent tab faster: it fetches only its own tool call and its steps instead of paging the parent conversation back to it, and restoring a sub-agent tab on reload no longer loads parent history. The history request can now return an item's descendants.

- [#1269](https://github.com/qlan-ro/mainframe/pull/1269) [`6cec33f`](https://github.com/qlan-ro/mainframe/commit/6cec33f5e87ff6d64955d9ad8b7d01f81575584b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Deliver delegated task results to an idle parent that was stopped earlier, also after a restart, and record a result as delivered only once the parent's provider takes it. A stalled result waiting in the parent's queue can now be retried from its notice, which also restarts a released parent.

- [#1102](https://github.com/qlan-ro/mainframe/pull/1102) [`3ba3e11`](https://github.com/qlan-ro/mainframe/commit/3ba3e11316b93f9fe129ba597de9d5c43efb8191) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A tool call you reject, or one a permission rule refuses, now reads "Denied …" instead of failed, for Claude and Codex, live and in history. Opening one shows why it never ran, not the edit or output it proposed. A group counts it apart from failures ("Ran 2 commands, 1 denied"), and the turn no longer counts it as a failure. While a call waits for your approval, its row simply runs, and the question stays in the request card above the composer, now built on shadcn's Item.

- [#1073](https://github.com/qlan-ro/mainframe/pull/1073) [`f9d26b8`](https://github.com/qlan-ro/mainframe/commit/f9d26b83e8378a010ed3f707ba38969c790306ea) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The transcript now groups turns, picks each turn's answer, and shows its time, cost, end and failed steps from what the daemon stamps on each item, instead of working them out again in the app. An auto-compact in the middle of a run now stays one turn on screen. A Codex agent given more input inside the same turn now shows each round as its own turn, with its own answer, time and end, and its result is always the latest round's answer. A Claude agent resumed with `SendMessage` numbers its rounds the same on its cards and in its Agent tab.

- [#1069](https://github.com/qlan-ro/mainframe/pull/1069) [`7046b45`](https://github.com/qlan-ro/mainframe/commit/7046b4565f463d880fe6a1413895e9a3815097d7) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The daemon now works out each turn's facts itself and sends them with the transcript: which steps failed and which a later retry fixed, which calls started a sub-agent, delegated task or workflow, which messages a skill call or a task card already shows, and the turn's duration, cost and how it ended. The facts cover the whole turn, so they read the same live, after a reopen and in older pages, and they update as the turn runs. On a chat's first open, a task result whose card is older than the first window shows on its own until the full history loads a moment later. Nothing on screen changes yet; the desktop switches to these facts in a follow-up.

- [#1068](https://github.com/qlan-ro/mainframe/pull/1068) [`3d89b38`](https://github.com/qlan-ro/mainframe/commit/3d89b389a054e29338efd5df470290d46aeefcf0) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The daemon can send a chat's transcript as turn rows to a client that asks for them: a reopened chat arrives as whole turns stamped running or finished and flagged when they wait for you, older pages and jumps to a search hit come back as rows, and a reconnect resends only what changed, plus the state of any turn that moved on while the client was away. Clients that do not ask, including the mobile app, get exactly the replies and the stream they got before; the daemon advertises turn rows only to a client that asked.

- [#1277](https://github.com/qlan-ro/mainframe/pull/1277) [`304b594`](https://github.com/qlan-ro/mainframe/commit/304b5949b5091086e33c174c7780a52c23d158d9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Archiving a session with "Delete worktree" no longer removes a worktree that another open session uses, including one that attached while the archive ran, or that holds work: uncommitted changes, commits no branch, tag or remote has, a nested worktree or repository, submodule content, a paused rebase or a lock. Its branch goes only when no commit on it would be lost, and only at the commit that was checked. The app says what it kept. Deleting a worktree from the branch menu names everything the delete would lose. "Delete anyway" covers exactly the staged and working-file contents and commits it named, and the app asks again if any of them change. The app does not offer it for repositories nested in the worktree, tracked or not, submodules or a paused rebase. The delete removes the exact worktree you picked, only when it belongs to this project, and refuses a path that two registrations share. It stops every session running in the worktree, including sessions of other projects inside it, and tells them. If a session will not stop, the delete keeps the worktree, and the archive is refused and says why, so the session stays open and its worktree stays protected until it stops. A session still shutting down counts as running, on every retry. While an archive runs, neither the session nor its side chat can start again: a message, including one that would wait behind queued messages, a queue resume or an agent's result sent to it then is refused at once instead of hanging the archive or being dropped by it, and the agent's result waits to be delivered again. Each one's session stops its own background tasks before it is stopped. Discarding a temporary session whose session will not stop is refused and keeps it. Removing a project with such a session is refused too, and keeps the project and all its sessions. While a project is removed, none of its sessions can start again. A branch that moved during the delete, or that another checkout has, is rebasing or is bisecting, is kept, and the app says so. A branch replaced by a link to another branch never takes that other branch with it. No "Failed to load branches" toast follows a successful delete. When git refuses, the app says so instead of reporting success. "Delete chat" on a session whose transcript is missing, and closing a new session before it starts, no longer delete a worktree. A session launched by an agent into a worktree that has no branch now runs in that worktree instead of the project folder.


### Minor Changes

- [#1313](https://github.com/qlan-ro/mainframe/pull/1313) [`062e0f5`](https://github.com/qlan-ro/mainframe/commit/062e0f5260f802503edc437e2142e78d308156f3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Desktop, mobile and the daemon now talk ACP v2, and any standard ACP client can drive a Mainframe session. Stop gives unsent queued messages back to their composer, leaves background shells running, and says when it failed or had to force the turn to end. Approvals and questions arrive as standard permission requests and forms. Each one is answered once, and stale cards close when a chat disconnects. Session settings, slash commands, plans, sub-agents, renames and deletions stay in sync on every connected client. Update the desktop app, the mobile app and the daemon together: older clients cannot connect to this daemon.

- [#1352](https://github.com/qlan-ro/mainframe/pull/1352) [`86db8dd`](https://github.com/qlan-ro/mainframe/commit/86db8dd896c38a82b359422b04ff4e53f0362541) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Show the HTML pages and images an agent mentions. With the new "Show files in the chat" setting on, they appear under its reply. With it off, open one from its path; the phone now opens them too. File paths look and behave like other links: hovering one shows its full path with a Copy button instead of a preview. HTML previews load on the phone. Its menu can reveal the file in Finder.
  
  Links to a local server work on the phone, where a reply containing one used to blank the chat: a tap opens the server through a tunnel. On a remote daemon the tunnel link keeps its path, opens once its address is likely to resolve, and shows and copies the tunnel's address.
  
  On the phone, tap any file path to read the file over the chat. Hold a link, or a file named on a tool row, for its full address or path and the actions the desktop menu has: open it, stop its tunnel, or copy the link or path.
  
  Select text in a reply on the phone and the menu offers Quote again, next to Copy and Look Up.

- [#987](https://github.com/qlan-ro/mainframe/pull/987) [`2e85b7f`](https://github.com/qlan-ro/mainframe/commit/2e85b7ff10b76ffaca16373a2faba5d8a48b165c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add a preview setting, Settings › Chat › "Mentions and commands as chips", off by default. With it on, the composer shows `@` and `/` tokens as atomic chips: the caret steps over one in a single press, Backspace deletes it whole, and undo, copy and paste keep it a chip. Tokens typed by hand become chips once finished, and quote segments and queued-message edits show chips too. The text sent to the agent does not change.

- [#1075](https://github.com/qlan-ro/mainframe/pull/1075) [`c047cdd`](https://github.com/qlan-ro/mainframe/commit/c047cdd8bca84486ad675b4ff19f4c7ce9c9971f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Running turns show their output with one progress indicator and fold into "Worked for" once the model stops, even while agents or commands they started still run. A late result adds a "Completed" row to the turn that started the work, and the turn it wakes opens with "Agent finished" or "Command finished" instead of the hidden prompt. A notification that arrives mid-turn no longer splits that turn. Sub-agent transcripts, inline and in their tab, use the same running indicator and "Worked for" records. The indicator shows only when nothing else on screen shows the turn works (Thinking after send and after a quiet second), and a run of tool calls in a finished turn's record reads as one muted line by category ("Read files, ran commands"). A running turn shows one row per step by default; with "Show steps while a turn runs" off, a run of its calls is one live line with the running call's words.

- [#955](https://github.com/qlan-ro/mainframe/pull/955) [`e65ea9b`](https://github.com/qlan-ro/mainframe/commit/e65ea9ba81bb03e98045579f37577353db4dae3e) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Align the window palette, usage capsule, session row states, floating session panel, composer, gates, and transcript with the window redesign.

- [#1265](https://github.com/qlan-ro/mainframe/pull/1265) [`f8c1286`](https://github.com/qlan-ro/mainframe/commit/f8c1286c1bce810d3035fc24a9daef3792959ec7) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Let agents choose the reasoning effort of the chats they start with `delegate_task` and `chat_launch`, and report the effort each delegated chat ran at. Codex chats with no effort chosen in Mainframe now run at the effort set in your Codex config instead of the model's default, and the desktop and mobile composers show it.

- [#1099](https://github.com/qlan-ro/mainframe/pull/1099) [`1d6a35b`](https://github.com/qlan-ro/mainframe/commit/1d6a35bf6b6a6ec7e9c5cebe120c70b95a9633d7) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Agents can publish a self-contained HTML page to the transcript with the `mainframe` MCP server's new `html_render` tool. Each preview is tied to the chat and the tool call that published it. The transcript shows the preview row and keeps only a reference, never the page itself. Supported web clients run the preview in a sandboxed iframe when its row is visible.

- [#1313](https://github.com/qlan-ro/mainframe/pull/1313) [`062e0f5`](https://github.com/qlan-ro/mainframe/commit/062e0f5260f802503edc437e2142e78d308156f3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Replace the composer's model menu with the model picker. Search across every installed provider, star favourites, switch providers from a strip of glyph tiles, set effort on a slider with one stop per level the model supports, and change permissions on a slider. Picking a model at a new level mid-chat asks about the cache once. The `+` tile opens Settings at Providers.

- [#1007](https://github.com/qlan-ro/mainframe/pull/1007) [`a4da0b0`](https://github.com/qlan-ro/mainframe/commit/a4da0b060d669fc17be95752ef8c8aa2502c5df4) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add a preview setting, Settings › Chat › "Plain transcript list", off by default. With it on, every loaded message is a plain row under one scroll owner with browser scroll anchoring and no virtualizer, the newest rows mount first, and older pages land without moving what you are reading, including when you flick to the top. The top of the list shows a spinner with "Loading earlier messages" while a page loads, a cue while more is above, and "Beginning of conversation" at the start. The transcript no longer shows a scrollbar thumb in either list, and a chat that is still loading shows its spinner only if the load takes longer than 200 ms.

- [#1137](https://github.com/qlan-ro/mainframe/pull/1137) [`db0b753`](https://github.com/qlan-ro/mainframe/commit/db0b753d7702f4e147a037304ad77e84d8fb53a8) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Bookmark turns in the transcript and jump back to them from the Session panel.

- [#946](https://github.com/qlan-ro/mainframe/pull/946) [`3724775`](https://github.com/qlan-ro/mainframe/commit/3724775b16b9e983ec6241ce800c71ddabd78c33) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The composer is one card that carries its context: project and branch above it in a new session, ongoing work above it after that, and where the session runs, its branch and its changes below. While a turn runs, a message can be queued or steered into the turn (Settings › Chat picks which one Enter does), Stop ends the turn and its sub-agents, and messages a stop held back wait in the composer. Requests from sub-agents and delegated tasks show above the composer on their own, oldest first, and Unattended asks once per session. Picking another provider's model switches the chat without a confirmation. “Always allow” lists everything it saves and says what it leaves out: a permission mode wider than Auto-Edits, or a suggestion the app cannot read, is never saved from a prompt, whichever client answers. The command a request runs shows whole, cannot be allowed before its end was shown, and what is approved keeps its stored order whatever its script.

- [#941](https://github.com/qlan-ro/mainframe/pull/941) [`0ab667e`](https://github.com/qlan-ro/mainframe/commit/0ab667e4a7c7d40b7bb23c5c145088792d999e95) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Quieter errors, clearer focus, and no scrollbar tracks
  
  - Failed work (tools, runs, messages, error labels) is a muted rose instead of red. Red is kept for what can't be undone, Stop and limits.
  - Keyboard focus is one solid blue line everywhere, with no glow.
  - Scrollbars are thin overlay thumbs that appear while an area scrolls or is hovered, with no track and no gutter, whatever the macOS scroll bar setting.

- [#953](https://github.com/qlan-ro/mainframe/pull/953) [`320e396`](https://github.com/qlan-ro/mainframe/commit/320e3962060077c7d6626675edde383456a24b31) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A new session opens on its project: where it will run, the three sessions you used last, and open tasks to start from. Picking a task adds it to the message under anything you typed. Files, images, preview captures and code annotations sit in the composer as tiles of one size, with notes you edit in place. Captures and the editor's “Add Agent Context” now join the message you are writing instead of being sent or quoted at once, and quotes say which message they are from. The editor’s menu keeps a way to quote `path:line`, as “Quote Reference”. If a new session’s first message fails, the composer says why and lets you restore it, copy its text or discard it. Switching a draft’s project, worktree or daemon keeps your text and quotes, removes the captures, code annotations and session mentions of the old place, and offers Undo.

- [#942](https://github.com/qlan-ro/mainframe/pull/942) [`9bbd816`](https://github.com/qlan-ro/mainframe/commit/9bbd816975579c954ab2d03cff199d2158201ba1) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The session panel is a quieter index of the session. Choose which sections it shows from its new Sections menu. Every activity row leads with what it is and ends with its state: click an agent or a delegated task to open it, unfold a workflow to follow its phases, or click a monitor, background command or schedule to go to its row in the transcript. On a narrow window the panel floats above the composer, so you can keep typing. The branch, worktree and changes moved to a strip under the composer.

- [#944](https://github.com/qlan-ro/mainframe/pull/944) [`38640de`](https://github.com/qlan-ro/mainframe/commit/38640de9fca8fb8892623596269ea6a41dba2aa7) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Redesigned session list: each row is one line with the project's letter, the title and one value on the right (a spinner while it runs, "needs you" when it waits on you, or the time). Filter, sort and more appear when you hover the first group header, and you can now filter the list to running sessions or sessions that need you.

- [#948](https://github.com/qlan-ro/mainframe/pull/948) [`7de33a7`](https://github.com/qlan-ro/mainframe/commit/7de33a7418e4773e4614cc173a07f4c9310fe032) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Redesigned transcript
  
  - Each turn has one work row ("Worked for 2m 14s · edited 3 files"). It folds when the turn ends and opens on rows, one per step. The answer stays in view.
  - A failed step is counted in the work row, which opens on it. A step that a later one made good reads "1 failed, retried" in grey.
  - Agents, delegated tasks and workflows hold their turn open with a live count until they finish. A delegated task's result appears in its own row. A live one has Stop in its row.
  - A turn that waits on a permission reads "Waiting on you" and stays open. A turn claims an end only when its own messages say one; otherwise it reads "Worked" with a dot, which is how Claude history reads after a reload. A step that never came back reads "No result recorded", and "Stopped" only where something says so.
  - Skills, plans, schedules, monitors, worktrees and notifications are pills that stay visible when the work folds. An answered question stays as a small card.
  - User messages and the turn’s reply footer show their time on hover or focus. Messages in the middle of a turn lose their footer times. A time marker appears at the start and after a 30-minute gap.
  - Links share one style and open where Settings › General › "Open links in" says: the workspace browser or the system's. A `0.0.0.0` address counts as a local server.
  - A running background command's output is readable in its row.
  - Settings › General › Transcript (Verbose/Compact) became "Finished work" (Fold/Keep open). A stored Verbose choice starts as Keep open, Compact as Fold.
  - Code in the transcript is syntax-highlighted again.

- [#1330](https://github.com/qlan-ro/mainframe/pull/1330) [`69e65a4`](https://github.com/qlan-ro/mainframe/commit/69e65a40ef0c3046b97b9571b5d45b75d622ae8c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Mainframe now stores tasks and automations in mainframe.db. The upgrade keeps the old databases for recovery. Deleting an automation stops its runs and removes their chats, including delegated chats.
  
  Typing stays responsive in long conversations. Desktop and mobile start with recent sessions and let you load older ones.
  
  In Settings → General, preview and delete old chat history, completed tasks or finished automation runs across projects. You can also find automation chats whose runs are missing. Cleanup runs only when you confirm.

- [#1120](https://github.com/qlan-ro/mainframe/pull/1120) [`4c922b2`](https://github.com/qlan-ro/mainframe/commit/4c922b2ab404ff4786f1755c5de120b8c170e08e) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Move session and workspace tabs into their pane headers and add an optional Graphite sidebar on macOS.

- [#1100](https://github.com/qlan-ro/mainframe/pull/1100) [`8df1397`](https://github.com/qlan-ro/mainframe/commit/8df1397ba783c4c439428442c3290a16e1ee2c05) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Open each agent of a Claude workflow in its own workspace Agent tab, from the unfolded workflow in Activity and from the run's panel in the transcript. The tab shows the agent's prompt, its steps from its own saved transcript, live while it runs, and its result, and says plainly when that history is missing or partial.

- [#1301](https://github.com/qlan-ro/mainframe/pull/1301) [`e6b3e81`](https://github.com/qlan-ro/mainframe/commit/e6b3e819e058f1628c6b552ee5ef929596a98d4e) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Choose "Open file…" in Workspace or the command palette to browse the connected machine. Files outside the active checkout open read-only. Choose "Search project files…" to find a project file by name.

### Patch Changes

- [#1087](https://github.com/qlan-ro/mainframe/pull/1087) [`178ff9e`](https://github.com/qlan-ro/mainframe/commit/178ff9e066d3c823e5a95dbdf56fe3d02a56e55e) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Show worktree switch offers as persistent toasts. Enable toasts for tool requests, user questions, and plan approvals in Notification settings. Toasts now use the stock shadcn Sonner look, and background requests and transcript export errors appear in the same top-centre toaster as every other notice.

- [#1046](https://github.com/qlan-ro/mainframe/pull/1046) [`1671731`](https://github.com/qlan-ro/mainframe/commit/167173179c8881b3c1f1b4a8a87f0cbf153ee77b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Clear finished tasks from composer activity, count only running work, and show recent running tasks first.

- [#1328](https://github.com/qlan-ro/mainframe/pull/1328) [`73095a9`](https://github.com/qlan-ro/mainframe/commit/73095a950588cb7ed2cda37406db255cfa42f8e1) Thanks [@doruchiulan](https://github.com/doruchiulan)! - See Google Antigravity usage in the desktop sidebar and mobile Settings. Google reports separate five-hour and weekly limits for Gemini and for Claude and GPT.

- [#1359](https://github.com/qlan-ro/mainframe/pull/1359) [`fa21528`](https://github.com/qlan-ro/mainframe/commit/fa21528a17ceec2acf71696645b80713fe5eb394) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Automation runs now show the steps inside repeat, loop, retry, parallel and if blocks, numbered from 1 and marked with their status. You can also answer an Ask me form that waits inside a block.
  
  Choosing One-off for a schedule fills in the next full hour, and an empty date is an error that blocks saving.
  
  The automation editor asks before it discards unsaved changes, keeps them while you visit another view, and its extra Back button is gone.
  
  When automations, a run or the run history fail to load, the view says so and offers Retry instead of looking empty.
  
  The run list and header say how each run ended, and older runs show a clock time. The Run again button is gone; Run now does the same. Icon buttons and form fields in Automations have accessible names.
  
  The automation overview spells out conditions and the steps inside blocks. The missed-run switch keeps one label, and the welcome screen no longer shows the unavailable Describe it card.

- [#996](https://github.com/qlan-ro/mainframe/pull/996) [`1ea1979`](https://github.com/qlan-ro/mainframe/commit/1ea19797234875cb0e003eae8c89e8868b457d5d) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Load large sub-agent and older history pages faster: the daemon sends them as binary WebSocket frames that the app inflates natively, and updates are validated by tag.

- [#1006](https://github.com/qlan-ro/mainframe/pull/1006) [`5f48ba9`](https://github.com/qlan-ro/mainframe/commit/5f48ba95d4af635e232d53d646b16e5598f55019) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Start and reload now show one steady app frame and then the restored chat, instead of a cascade of intermediate screens. The window paints the app's ground colour from the first frame in both themes. The "Starting up" card only appears when the daemon takes longer than 200 ms. The New Session welcome, the "New Session" tab, "No sessions yet" and "quota unknown" stay out of sight until the last chat is back, and the session panel and side chat no longer open and close on the way. The usage capsule stays empty until the quota is known.

- [#1008](https://github.com/qlan-ro/mainframe/pull/1008) [`412c6ca`](https://github.com/qlan-ro/mainframe/commit/412c6cad802c04da39d613ddad1d1ccfad4fb058) Thanks [@doruchiulan](https://github.com/doruchiulan)! - In the plain transcript list (preview setting), the loaded history stays bounded: it shrinks to the newest page when you scroll back to the bottom. A jump to something not loaded (a Find match, an Activity row, a link) loads a window around it instead of everything in between, and scrolling on from it reaches the latest messages. Find in that list uses only daemon search. The daemon can now raise a connection's history floor (`_mainframe.dev/history_trim`), so a window cut back to the newest page still pages.

- [#1095](https://github.com/qlan-ro/mainframe/pull/1095) [`9bacc78`](https://github.com/qlan-ro/mainframe/commit/9bacc7815df59eca50168ca33bc2ba1ad501fd97) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Preview file paths, local server destinations, and footnotes directly in chat.

- [#1294](https://github.com/qlan-ro/mainframe/pull/1294) [`7c42c7d`](https://github.com/qlan-ro/mainframe/commit/7c42c7dd8c5eb45566594d8e55b6546166e53e86) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Claude chats now clear "Compacting" when Claude resumes work without adding a compaction marker.

- [#969](https://github.com/qlan-ro/mainframe/pull/969) [`0482f7e`](https://github.com/qlan-ro/mainframe/commit/0482f7eeea55f41b8d5f2de407ba0e69ac70224c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Open long Claude conversations faster by reading each transcript once for messages, plans, and used skills.

- [#1049](https://github.com/qlan-ro/mainframe/pull/1049) [`179f40e`](https://github.com/qlan-ro/mainframe/commit/179f40ea81452566ca6d0f5c461b7b85df1b0f51) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Keep Claude task notification dividers consistent between live chat and reloaded history, including after a resume or a change in direction.

- [#976](https://github.com/qlan-ro/mainframe/pull/976) [`283176e`](https://github.com/qlan-ro/mainframe/commit/283176e083c72f2c8be06ba3487b51ae005d9978) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Open Claude sessions from the main transcript and load saved sub-agent conversations on demand.

- [#1044](https://github.com/qlan-ro/mainframe/pull/1044) [`b273ffc`](https://github.com/qlan-ro/mainframe/commit/b273ffcd8ad8686e0826fff024a748108cd8de8a) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Open the shared Claude sub-agent transcript from a resume card and keep the resume acknowledgement out of the result.

- [#1127](https://github.com/qlan-ro/mainframe/pull/1127) [`f85d15c`](https://github.com/qlan-ro/mainframe/commit/f85d15cd5763a3c38bd70f0229a1c2591bc0e80c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Show when Claude is running a Stop hook and report failed hooks in the chat.

- [#1084](https://github.com/qlan-ro/mainframe/pull/1084) [`bf3fcf5`](https://github.com/qlan-ro/mainframe/commit/bf3fcf568a2bbd19046ed32e7e5ee7caf6040859) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Show prompts from other agents as user bubbles with sender attribution and expandable long text.

- [#1111](https://github.com/qlan-ro/mainframe/pull/1111) [`7b53e65`](https://github.com/qlan-ro/mainframe/commit/7b53e65b7bf5e61fe74ee0fb03d51b2f2c68a880) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Render assistant commentary between tool steps with the same typography as the answer.

- [#1077](https://github.com/qlan-ro/mainframe/pull/1077) [`23f458e`](https://github.com/qlan-ro/mainframe/commit/23f458e84667a30fb6ae19ea2cb2cb0d7563f816) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Clear stale Stop controls after Codex ends a turn. If Codex reports that there is nothing to stop, return the composer to idle without a toast and keep paused messages available to resume.

- [#1147](https://github.com/qlan-ro/mainframe/pull/1147) [`2cbaf48`](https://github.com/qlan-ro/mainframe/commit/2cbaf4813725c4aab7dc3437c30aba03d0f23cba) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Tab and session-row shortcut hints now clear when you move or click the pointer after releasing the modifier, or when document visibility changes.

- [`68861ce`](https://github.com/qlan-ro/mainframe/commit/68861ce84eb5528041e4675b02f61a06d576f6a6) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Match more window, composer, and transcript details to the redesign prototype while retaining existing controls and full labels.
  
  Picking a composer model keeps the menu open so you can adjust the reported model’s effort and options in the same visit. A tuning warning still opens separately.

- [#1129](https://github.com/qlan-ro/mainframe/pull/1129) [`fdb7de0`](https://github.com/qlan-ro/mainframe/commit/fdb7de03519ec6f509a7a97f139d48d18e07dbff) Thanks [@doruchiulan](https://github.com/doruchiulan)! - On desktop, Command-W closes the active session tab and keeps Mainframe open.

- [#1060](https://github.com/qlan-ro/mainframe/pull/1060) [`79b024b`](https://github.com/qlan-ro/mainframe/commit/79b024b430d4a2bf61cfcccfa8abdb502f0090a6) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Show the Codex history load error with a working Retry when the transcript still exists.

- [#990](https://github.com/qlan-ro/mainframe/pull/990) [`205e0d9`](https://github.com/qlan-ro/mainframe/commit/205e0d904e24b7df8e396faeacf8127f2a50fd1d) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Scan Codex conversations for pull request links without loading the whole transcript into memory.

- [#1015](https://github.com/qlan-ro/mainframe/pull/1015) [`ebab8a4`](https://github.com/qlan-ro/mainframe/commit/ebab8a4a1f51f76c2160c5df0bb9679dd7bde856) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The restored chat appears sooner at start and on reload: the startup cover lifts in the first frame the chat is drawn at its newest message, the app notices a just-started daemon within a tenth of a second instead of up to two, and the cover's spinner now shows whenever the restore takes longer than 400 ms.

- [#997](https://github.com/qlan-ro/mainframe/pull/997) [`3aa71ec`](https://github.com/qlan-ro/mainframe/commit/3aa71ecc955c09ad86ae37d7b34420fcbe0d6d53) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Open the last chat sooner after launch: the app asks for it as soon as the daemon answers, the daemon replies to the first resume before indexing the whole chat, and the adapter list and git reads no longer compete with the chat opening.

- [#1130](https://github.com/qlan-ro/mainframe/pull/1130) [`251a750`](https://github.com/qlan-ro/mainframe/commit/251a75065dfdc64df272561aabbe296cff4cca23) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Show files, preview captures, and code notes on shared composer attachment tiles. File tiles show when a read is in progress or fails during Restore.

- [#1091](https://github.com/qlan-ro/mainframe/pull/1091) [`cef1aec`](https://github.com/qlan-ro/mainframe/commit/cef1aece24cd4d0eb3ad59bb05d9f3538f08846f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Show context usage in a composer card with a progress bar and a compact action near the limit. For Claude sessions the card breaks the window down the way Claude Code's `/context` does: system prompt, system tools, MCP tools, custom agents, memory files, skills, messages, the autocompact buffer and free space, each with its tokens and share of the window. Codex sessions keep the used / limit view.

- [#1131](https://github.com/qlan-ro/mainframe/pull/1131) [`0b22d9a`](https://github.com/qlan-ro/mainframe/commit/0b22d9a81131f8ee81f28b0eb2d63652adaf14c4) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Compose the chat draft in an Input Group and focus the message field when clicking toolbar padding.

- [#1313](https://github.com/qlan-ro/mainframe/pull/1313) [`062e0f5`](https://github.com/qlan-ro/mainframe/commit/062e0f5260f802503edc437e2142e78d308156f3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The composer's model control now names the model and effort the next prompt uses. After a Codex model switch that no turn has run yet, the control no longer shows the previous model. Its tooltip names the provider and the next turn's model and effort, idle or during a turn. The tooltip and the menu add what the provider last reported when that differs. A live chat that started on a provider default keeps that model selected, and "Use CLI setting" switches it to the CLI's configured model for the next prompt and after the chat reopens. If Mainframe cannot read which model that chat holds, the control says "Model unknown" and no model is checked.

- [#1313](https://github.com/qlan-ro/mainframe/pull/1313) [`062e0f5`](https://github.com/qlan-ro/mainframe/commit/062e0f5260f802503edc437e2142e78d308156f3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The composer now shows a small context ring next to the model. Hover, focus or click the ring for token counts and context details.
  
  While the agent works, the empty field shows what Enter does and how to switch between queueing and steering with ⌥ Enter on Mac or Alt+Enter on Windows and Linux. If the agent only supports queueing, both shortcuts queue the message.
  
  The composer's right end holds one button. Stop shows only while work runs and the draft is empty. Once you type, attach or quote anything, a single send arrow takes its place and does the same thing as Enter. ⌘. still stops the turn, including while you edit a queued message.

- [#1093](https://github.com/qlan-ro/mainframe/pull/1093) [`bbd8505`](https://github.com/qlan-ro/mainframe/commit/bbd8505d12ed406559e226936235e00a4d836220) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Switch between chat and workspace in narrow windows while keeping both panes mounted. Find opens in the chat column, and the conversation Stop shortcut stays inactive in Agent tabs.

- [#1085](https://github.com/qlan-ro/mainframe/pull/1085) [`3f7e715`](https://github.com/qlan-ro/mainframe/commit/3f7e71570fa9e0597a7eb1296e013d2966d03d3f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Deliver delegated task results into the parent's running turn when possible, and show the latest child steps in the expanded task row. A steered result counts as delivered only once the provider reports reading it, and a result whose steer was cut short by a crash or restart is checked against the provider's own transcript before it is sent again. A task stays active while its child has background work, including a Codex background terminal, or a follow-up turn.

- [#1337](https://github.com/qlan-ro/mainframe/pull/1337) [`5bd7666`](https://github.com/qlan-ro/mainframe/commit/5bd76663240d1ac6a5fc9485aef3ab4cf3b8a6e3) Thanks [@dependabot](https://github.com/apps/dependabot)! - Update Streamdown, the chat's Markdown renderer, to 2.8.3, along with routine updates to other packages.

- [#1331](https://github.com/qlan-ro/mainframe/pull/1331) [`12a49c9`](https://github.com/qlan-ro/mainframe/commit/12a49c972cd58d8cc4c27ed7881744e0aa25ef6f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Show the open chat sooner when the desktop app starts. Code blocks now highlight with Shiki's WebAssembly engine, which WebKit runs about nine times faster than the JavaScript one, so the newest messages paint about 0.8 s earlier on a warm start. The newest rows paint before older ones fill in above them. The terminal code loads when the first terminal opens, and views that load tags at the same moment share one request.

- [#1333](https://github.com/qlan-ro/mainframe/pull/1333) [`240c759`](https://github.com/qlan-ro/mainframe/commit/240c75957375b43197561cd88a1de7f74cbd7c5c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Desktop startup now warms the recent conversation while WebKit starts. The chat opens directly in its usual layout, with the same formatting and tool cards throughout.

- [#1226](https://github.com/qlan-ro/mainframe/pull/1226) [`c4cfa47`](https://github.com/qlan-ro/mainframe/commit/c4cfa473f051515bbca8382576fae920e206ff43) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Show and answer delegated task requests in the shared mobile transcript's gate queue.

- [#1334](https://github.com/qlan-ro/mainframe/pull/1334) [`9bdf61e`](https://github.com/qlan-ro/mainframe/commit/9bdf61ea77078ba513db5f07dfab60dd7fe67ac1) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Open the last chat sooner after switching providers. Mainframe can now reuse verified history from Antigravity and read recent Codex turns back to the last handoff. The desktop app requests only the first page of sessions and can open local chats while the remote tunnel connects.

- [#1058](https://github.com/qlan-ro/mainframe/pull/1058) [`e1eea91`](https://github.com/qlan-ro/mainframe/commit/e1eea9141c43992acce9be0ba90102b7d1cf3039) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Show the permission mode Claude reports in the composer while keeping the requested mode for future starts. Mark a mismatch on the permission chip. Show a notice when the initial Claude report shows a fallback or Claude rejects a live Auto selection.

- [#1358](https://github.com/qlan-ro/mainframe/pull/1358) [`46fa1be`](https://github.com/qlan-ro/mainframe/commit/46fa1beb6c702eb76ccf89367ba63921373559da) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix nine Git bugs. Pushing a branch created from a remote branch such as `origin/main` sends its commits to a remote branch of its own name instead of onto `main`, and the message names the branch that received them. The first push of a branch sets its upstream, so Pull works and unpushed commits are counted. A push goes to the branch's configured push remote, `remote.pushDefault` or tracked remote, so a pull request checked out from a fork's URL is pushed to that fork and not to origin. Git errors leave out credentials from remote URLs. Renaming a pushed branch drops its upstream of the old name. Commits leave linked worktrees out, refuse files with unresolved conflicts and name them, and say when the only changes are inside a submodule. The Branch scope in Review compares with the repository's real default branch, on origin or locally, whichever is closer, and ignores a default branch that origin has since renamed. New files in a repository without commits show their line counts. When git refuses to abort a merge or rebase, the dialog stays open and shows the reason. A changed submodule shows the commits it moved between.

- [#1356](https://github.com/qlan-ro/mainframe/pull/1356) [`e4d4a96`](https://github.com/qlan-ro/mainframe/commit/e4d4a961ce4363609069877d49234c72e071fc9a) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix four UI bugs in starting or attaching sessions to git worktrees: show the first linked worktree in the new-session branch picker, avoid colliding with existing worktree folders and stop sending the first prompt when worktree creation fails, wait for in-flight worktree creation before archiving an abandoned draft, and disable detached-HEAD worktree rows in both pickers.

- [#1078](https://github.com/qlan-ro/mainframe/pull/1078) [`aa9ba2b`](https://github.com/qlan-ro/mainframe/commit/aa9ba2b149b42abee4ea8592b79e715c41d34cba) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Keep notifications above the app, centered 56 px from the top, so incoming toasts no longer resize the window content.

- [#964](https://github.com/qlan-ro/mainframe/pull/964) [`deade40`](https://github.com/qlan-ro/mainframe/commit/deade407943cda0d54a35dea341f214c8c92823f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Avoid mounting hidden tool rows when opening a conversation with completed work folded.

- [#1286](https://github.com/qlan-ro/mainframe/pull/1286) [`6b4551c`](https://github.com/qlan-ro/mainframe/commit/6b4551c843f43de95d074aad2fba97623c1a8cde) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The sidebar now nests forks under chats created since the app opened, without a restart.

- [#1323](https://github.com/qlan-ro/mainframe/pull/1323) [`bcc07cd`](https://github.com/qlan-ro/mainframe/commit/bcc07cd11ab61a9a483be26acfc35367b6d6ad39) Thanks [@doruchiulan](https://github.com/doruchiulan)! - While a turn runs, its commands and tool calls now fold into one summary row by default, on desktop and on the phone. Tap or click the row to see each step. "Show steps while a turn runs" lists every step as it runs instead: it stays in Settings → Chat on desktop and is new in the phone's Settings. A choice you already saved on desktop is kept. The phone sends its choice to the open chat right away, without reloading it.

- [#1140](https://github.com/qlan-ro/mainframe/pull/1140) [`df962f1`](https://github.com/qlan-ro/mainframe/commit/df962f1d59535a7062e67281c60fe89babb72852) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Automation task chats stay out of the sidebar, session search, session mentions, and startup selection. Open them from the automation run and its delegate task cards.

- [#1106](https://github.com/qlan-ro/mainframe/pull/1106) [`c21675e`](https://github.com/qlan-ro/mainframe/commit/c21675ec1b50d0c761fb4615dc227a35b65a31fa) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Scrolling up to the top of the plain transcript list loads one page of older messages instead of two: a page that had just landed no longer counted as the reader asking for the next one, which moved what they were reading by the second page's height.

- [#999](https://github.com/qlan-ro/mainframe/pull/999) [`4bddadb`](https://github.com/qlan-ro/mainframe/commit/4bddadb6cd691ffaf18ab1d26f8a433ec31d152c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - History windows are sized by whole turns. A chat opens on its last N turns and each older page adds N more, so the transcript never starts mid-turn. N is set in Settings, Chat, "Turns to load at a time" (default 10, 2 to 50). The daemon drops whole turns from the top of a window that would send more than about 1 MB. Requests without `turns` behave as before.

- [#1020](https://github.com/qlan-ro/mainframe/pull/1020) [`866cb00`](https://github.com/qlan-ro/mainframe/commit/866cb007e1c1f3fd1c8f36b9d4d2beb7ece3f2ac) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Chats nobody has open now free their display data after 10 minutes idle, instead of keeping it until the two-hour idle cleanup. The chat's messages stay in memory, so nothing is reloaded from disk or lost, and the display is rebuilt when you return. Settings › General › Chats › Free memory of idle chats chooses 5, 10 or 30 minutes, 1 hour, or never. The two-hour idle cleanup now also frees the last copy of a chat's history it used to leave behind.

- [#1079](https://github.com/qlan-ro/mainframe/pull/1079) [`811d08e`](https://github.com/qlan-ro/mainframe/commit/811d08e7f2304fd699a4a9f58338362e71bccc13) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Earlier messages now load above an idle compaction marker. If paging still fails after an automatic retry, the transcript shows an error and offers Retry.

- [#968](https://github.com/qlan-ro/mainframe/pull/968) [`9c67a4e`](https://github.com/qlan-ro/mainframe/commit/9c67a4eeaf36595d0cc55a8f1b75de8974a8f043) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Keep completed answers visible when Claude starts a new turn in response to a background task notification.

- [#1042](https://github.com/qlan-ro/mainframe/pull/1042) [`a96c1a9`](https://github.com/qlan-ro/mainframe/commit/a96c1a910262c6db10968bd5af369bc70f1a50d6) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Show a Claude background-task divider once when compaction splits its live reply.

- [#1054](https://github.com/qlan-ro/mainframe/pull/1054) [`c47b1d8`](https://github.com/qlan-ro/mainframe/commit/c47b1d89903a5cfebf525f75bdb288372a933a73) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Show steps from resumed Claude sub-agents live in the plain transcript and keep loaded history when the round ends.

- [#1080](https://github.com/qlan-ro/mainframe/pull/1080) [`9271e0c`](https://github.com/qlan-ro/mainframe/commit/9271e0c0466f9262d4b58a2dcec05955a11ef991) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Turn long text pastes into removable chat attachments with a plain-text preview.

- [#1313](https://github.com/qlan-ro/mainframe/pull/1313) [`062e0f5`](https://github.com/qlan-ro/mainframe/commit/062e0f5260f802503edc437e2142e78d308156f3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Open Find from the mobile chat header or edit a queued message without losing your draft, images or quote. Find keeps your place in the results when the transcript reloads. Collapse active tasks and queued messages above the keyboard, expand long commands to read them in full, and keep reconnect controls clear of the composer. An open queue list shrinks above the keyboard so the composer stays in reach, and the image viewer keeps light status bar icons.
  
  See a brief notice when a task finishes in the open chat. Retry or hide stalled results from a collapsible list. Task cards can now show results that quote their own markup, while questions pasted between results stay in the conversation.

- [#1227](https://github.com/qlan-ro/mainframe/pull/1227) [`f2cd38b`](https://github.com/qlan-ro/mainframe/commit/f2cd38bfd01e201b00c6beba12ffe931bfca4c92) Thanks [@doruchiulan](https://github.com/doruchiulan)! - On mobile, show Steer during a running turn when the agent supports it. Make Retry and Unarchive easier to tap on refused prompts in the shared transcript.

- [#1186](https://github.com/qlan-ro/mainframe/pull/1186) [`fc47d8b`](https://github.com/qlan-ro/mainframe/commit/fc47d8bae5cf6dbc7c08563c785b3c87dce3047c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fit shared transcript question, permission, and plan approval cards to phone screens.

- [#1192](https://github.com/qlan-ro/mainframe/pull/1192) [`afbaa63`](https://github.com/qlan-ro/mainframe/commit/afbaa63d98631fdb445bc4d62f288172bfae5f5e) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Make work, thinking, tool and task rows easier to read and tap in the shared mobile transcript.

- [#1317](https://github.com/qlan-ro/mainframe/pull/1317) [`a27b8c9`](https://github.com/qlan-ro/mainframe/commit/a27b8c91781b241856e70886a172475636e0178d) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The phone loads the transcript bundled with each update, so cached pages can no longer bring back long command rows or the separate search bar. Text fades smoothly as it scrolls past the top and bottom edges.

- [#1055](https://github.com/qlan-ro/mainframe/pull/1055) [`de3dd07`](https://github.com/qlan-ro/mainframe/commit/de3dd070aa61f5caa6e6f3a3482a0a48903dd9c0) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Keep the composer card and send controls within the pane when the composer is narrower than 240 pixels.
  Draw the Unattended permission outline as a border in both composer selectors.

- [#1193](https://github.com/qlan-ro/mainframe/pull/1193) [`467f2e1`](https://github.com/qlan-ro/mainframe/commit/467f2e18c9bdf21dbbdce51995caeaff7949befe) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Restore the native composer with model controls, image attachments, steering, and queue editing when the shared transcript is enabled on mobile.

- [#1135](https://github.com/qlan-ro/mainframe/pull/1135) [`06e763a`](https://github.com/qlan-ro/mainframe/commit/06e763a6bd7a4bce1b188f69c0095badca245b90) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Start new sessions with No project selected, even when viewing a project.

- [#1138](https://github.com/qlan-ro/mainframe/pull/1138) [`9c1a850`](https://github.com/qlan-ro/mainframe/commit/9c1a850eafeb7be510ce1a89053e490b87871599) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Keep chats without a project visible in the sidebar while one or more projects are selected.

- [#1300](https://github.com/qlan-ro/mainframe/pull/1300) [`6c4ff70`](https://github.com/qlan-ro/mainframe/commit/6c4ff70d982634f209e253550bbbc50e75bbac08) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Mute worktree offers and delegated chat results separately in Settings → Notifications. Switch progress, errors and stalled delivery warnings still appear.

- [#1030](https://github.com/qlan-ro/mainframe/pull/1030) [`ed1cf6a`](https://github.com/qlan-ro/mainframe/commit/ed1cf6a50ab890103e15e5944a3add850dd0500a) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Keep background task replies under the same user message, with one Worked fold and each answer visible.

- [#1032](https://github.com/qlan-ro/mainframe/pull/1032) [`f37cc7f`](https://github.com/qlan-ro/mainframe/commit/f37cc7f7385eb77261067bbbdce94f6e04fc46d3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Open running sub-agents and tasks from the activity strip above the composer with a click, Enter, or Space.

- [#993](https://github.com/qlan-ro/mainframe/pull/993) [`8cb9342`](https://github.com/qlan-ro/mainframe/commit/8cb9342290ac1fef00feb9579d0cd767245edf4a) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Opening a session, or switching to one, draws its newest messages on the first frame, already scrolled to the end.

- [#1287](https://github.com/qlan-ro/mainframe/pull/1287) [`17b7db5`](https://github.com/qlan-ro/mainframe/commit/17b7db5d490d94f52bdf15078d1669341f1713e0) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Open transcript file links in the visible workspace pane and keep main checkout files separate from worktree copies. If a file can't open, show its path and the reason.

- [#1024](https://github.com/qlan-ro/mainframe/pull/1024) [`3897844`](https://github.com/qlan-ro/mainframe/commit/3897844670122d84de4e0ef996f352e558fe447a) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Open chats that switched provider faster: the first view reads only the newest segments, and earlier transcripts load in the background.

- [#988](https://github.com/qlan-ro/mainframe/pull/988) [`9a19211`](https://github.com/qlan-ro/mainframe/commit/9a1921188efaec373708b96515f84964f0ad405c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Open long Claude conversations faster on a cold start by parsing the transcript's lines on several threads.

- [#1113](https://github.com/qlan-ro/mainframe/pull/1113) [`20747e0`](https://github.com/qlan-ro/mainframe/commit/20747e083290ee95f7e5ce35301130f610311b6a) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Show interrupted questions without a prefilled answer or a permission prompt that can no longer reach the agent. Keep declined questions marked as not answered.
   Synthetic results and saved replies of uncertain origin no longer appear as your answer.

- [#1319](https://github.com/qlan-ro/mainframe/pull/1319) [`ce216f7`](https://github.com/qlan-ro/mainframe/commit/ce216f7e20be0e794caba8ca4521e73c32e70de0) Thanks [@doruchiulan](https://github.com/doruchiulan)! - On the phone, a command without a description now shows what it does, such as "Check Git status and run tests", instead of its raw command line. Inline Python or Node.js code reads as "Run a Python script" or "Run a Node.js script". Opening the row shows the exact command while it runs, after it stops and once its full output loads. Approval and denied rows keep the command line. Desktop is unchanged.
  
  On the phone, the transcript fades just above the composer and below the top edge no longer let a thin line of text show through at larger or smaller text sizes.

- [#1036](https://github.com/qlan-ro/mainframe/pull/1036) [`97cc859`](https://github.com/qlan-ro/mainframe/commit/97cc8594fc6851868b4388f8fcb1b3559777f70f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Keep the Files toggle at the right end of the workspace tabs row as tabs open and close.

- [#1315](https://github.com/qlan-ro/mainframe/pull/1315) [`47bcbc3`](https://github.com/qlan-ro/mainframe/commit/47bcbc341ff4e0078dc5e8b0f020367da8fe9fde) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Pin and unpin now work on a chat created since the app started. The sidebar sent the chat's temporary local id, the daemon rejected it, and the chat stayed under Today.
  
  A pin or unpin that fails to save now shows an error with Try again. If the change saves but the chat list then fails to refresh, a warning says the chat was pinned or unpinned and offers Refresh.

- [#1027](https://github.com/qlan-ro/mainframe/pull/1027) [`5e4012e`](https://github.com/qlan-ro/mainframe/commit/5e4012ed40a836678b05c5ba5a08f4386f1cb7a6) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Plain transcript list (preview): the view no longer drops off the bottom right after a queued send while the reply streams. When the reply's growth moves the view up with no input, the list waits one frame and pins again; scrolling up, touch, scroll keys, a text selection drag, Find and Activity jumps still let go at once. An opt-in scroll diagnostic (command palette, "scroll diagnostics") writes a numbers-only trace to the app log on the first unexpected release.

- [#1062](https://github.com/qlan-ro/mainframe/pull/1062) [`09f0438`](https://github.com/qlan-ro/mainframe/commit/09f043827210c080bb7bf932cf88ea71e7ffe471) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Keep the plain transcript list following through changes that take rows out and put others in (a sent message being confirmed, steps folding, a turn ending), and group a turn's work: consecutive tool calls fold into one row titled by what they do, failed calls included, a described command is named by its description, the turn's work row reads Working, Thinking or Writing, a sent message shows Thinking at once, and a delegated task's result continues the open turn instead of starting a new one.

- [#1016](https://github.com/qlan-ro/mainframe/pull/1016) [`874cdfd`](https://github.com/qlan-ro/mainframe/commit/874cdfd0eded7e031b3df42c003b3d141d4eab44) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Plain transcript list (preview): a reader who scrolled up during a reply is no longer pulled back to the bottom when content below them shrinks, and a turn that ends while they read folds only once they return to the latest message. Sending no longer leaves the view a few pixels to a whole turn above the bottom. A folded turn's messages that show nothing no longer get a row each, so an older page of a large chat mounts in a fraction of the time. On launch, the cover over a restored chat no longer waits out its deadline when the plain list draws no message rows, or when the tail ends in a system marker.

- [#965](https://github.com/qlan-ro/mainframe/pull/965) [`0ddf245`](https://github.com/qlan-ro/mainframe/commit/0ddf245643731b9d3548bb9079a6e047420e7db5) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add Back and Forward to launched previews and URL tabs, and remove the address field’s status dot.

- [#1041](https://github.com/qlan-ro/mainframe/pull/1041) [`d3ee8eb`](https://github.com/qlan-ro/mainframe/commit/d3ee8eb34ea53857208904f5c1e3aa428a08a198) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Show Claude's free-text answers and skipped questions in transcript cards without displaying the raw tool reply.

- [#1050](https://github.com/qlan-ro/mainframe/pull/1050) [`e9a2c24`](https://github.com/qlan-ro/mainframe/commit/e9a2c24fa8fb9de1cd97edbfb54eaa40d4dc7cea) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Preserve custom answers in Claude multi-select question cards, including after reloading a chat.

- [#1083](https://github.com/qlan-ro/mainframe/pull/1083) [`53dcb3e`](https://github.com/qlan-ro/mainframe/commit/53dcb3e8f436f59dd6f67259754c591dafc6354b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Agent questions use shadcn Questionnaire. The question gate has native radios and checkboxes, number shortcuts, arrow keys, an always-shown "Other" field (where a note for the agent goes), and a per-question Skip beside Skip all. A question may use all the room above the composer, so three options and "Other" show whole in a 500 px window; a taller question scrolls with a fade at the cut edge and never sits behind the composer. Once answered, the same Questionnaire stays in the transcript, frozen, as a full-width card. It shows the options, the chosen answers, your own words and "Not answered" for a question left open; with several questions it pages through them with the same "N of M" counter, Back and Next. A note saved with an older answer still shows. After a reload it is rebuilt from the saved answers, the CLI's answer map or the reply text; a result none of those can read says "Answer not recorded". Codex questions get the frozen card too, kept across reloads. When Codex asks several questions, each one now receives the answer given to it, and a skipped question receives none, even when two questions share the same text. Consecutive Codex questions come back after a reload in the order they were asked.

- [#1017](https://github.com/qlan-ro/mainframe/pull/1017) [`72caea5`](https://github.com/qlan-ro/mainframe/commit/72caea55893ed66d91204b42e3cfb4366fb3a7b4) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Plain transcript list (preview): sending a message while the agent is still working no longer drops the view off the bottom. The message queues and the composer clears; the view now stays pinned to the latest output, as it does for a send while idle. Typing in the text box under a quote no longer drops it either.

- [#980](https://github.com/qlan-ro/mainframe/pull/980) [`33a906d`](https://github.com/qlan-ro/mainframe/commit/33a906d5790e132c373d43fcefc2b7190a560885) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The transcript no longer jumps to the bottom when a run starts by itself (a queued prompt, a background task, a resumed permission wait) while you are reading further up. Sending a message yourself, including Send now, Resume, Compact and review comments, always brings you back to the latest output. The scroll-to-bottom button now appears exactly when the transcript stops following. Images in answers keep a fixed-height box while they load, so the text around them no longer shifts. An image that has not loaded after 15 seconds shows its alt text instead of a skeleton.

- [#958](https://github.com/qlan-ro/mainframe/pull/958) [`b7f0fd4`](https://github.com/qlan-ro/mainframe/commit/b7f0fd49d58692efb1fbecf707f9292bac8b4c8b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Carry custom and disabled split-chat shortcuts over to their workspace chat actions when upgrading.

- [#1112](https://github.com/qlan-ro/mainframe/pull/1112) [`0d811c0`](https://github.com/qlan-ro/mainframe/commit/0d811c0be0b9b946edcc34bb78065533c83cb21c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Keep Thinking in the last settled command group's row, even when the group first appears after its commands finish.
  
  Open or close the command steps directly from Thinking. The group keeps its disclosure state when its summary returns.

- [#1114](https://github.com/qlan-ro/mainframe/pull/1114) [`bca9fc4`](https://github.com/qlan-ro/mainframe/commit/bca9fc4014371801204ffd5c0c67d8e990bdc4bd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Show Thinking in the last settled tool row after five quiet seconds in the plain transcript.
  Thinking keeps denial notes and fallback arguments available in the row's details.
  Published artifact rows keep their open actions while Thinking takes over.

- [#1134](https://github.com/qlan-ro/mainframe/pull/1134) [`7d7d4ae`](https://github.com/qlan-ro/mainframe/commit/7d7d4ae403e13487b52060b368cdde08527af545) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Hide Claude's raw compaction output from live and reopened transcripts. The compaction marker remains visible.

- [#957](https://github.com/qlan-ro/mainframe/pull/957) [`4231b4a`](https://github.com/qlan-ro/mainframe/commit/4231b4a623829b48fcbbb4a3c6eddea896925fcd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Keep the permission reader footer in view as the request grows, restore keyboard focus when the reader closes or the request is replaced, and preserve queued-message ordering across daemon switches and project removal.

- [#973](https://github.com/qlan-ro/mainframe/pull/973) [`0e0a297`](https://github.com/qlan-ro/mainframe/commit/0e0a29760dedb3685af09e310986501bea179fc4) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Open only the last failed transcript step automatically when a turn ends without a later successful step.

- [#1225](https://github.com/qlan-ro/mainframe/pull/1225) [`0adc422`](https://github.com/qlan-ro/mainframe/commit/0adc422e8e31b2036af7050185c2a1c5fa9b7d78) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Improve the shared mobile transcript with in-chat find, native navigation to forks and task chats, and live text-size updates.

- [#1090](https://github.com/qlan-ro/mainframe/pull/1090) [`0bdca2b`](https://github.com/qlan-ro/mainframe/commit/0bdca2b1a5d084b5737ccd22805ad365aaf182b1) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Show how many Plan steps are done and link the Plan disclosure to its ordered list for assistive technology.

- [#1057](https://github.com/qlan-ro/mainframe/pull/1057) [`3fd73e6`](https://github.com/qlan-ro/mainframe/commit/3fd73e6143e23b308512c438aa29dd2f6fb235af) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Keep keyboard focus in the main conversation composer when reopening a session with restored workspace conversation tabs, including side chats.

- [#1034](https://github.com/qlan-ro/mainframe/pull/1034) [`b7c426e`](https://github.com/qlan-ro/mainframe/commit/b7c426e2cb3bbf876b0b8eba930c0ea7ca15c512) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add an on-by-default Chat setting that keeps individual reads and searches visible while a turn runs in the plain transcript. Turn it off to restore automatic grouping into Explored rows.

- [#1210](https://github.com/qlan-ro/mainframe/pull/1210) [`e403c0a`](https://github.com/qlan-ro/mainframe/commit/e403c0a6bb8c73f3f70b1f97646c9617811ecd2b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Use iOS text selection in the shared transcript and offer message actions in a native sheet. Render file references as selectable text on mobile.

- [#961](https://github.com/qlan-ro/mainframe/pull/961) [`76e2d12`](https://github.com/qlan-ro/mainframe/commit/76e2d1262ab0b623998747fa9606aecd0d266467) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Show the base branch a session's worktree branch was created from in the composer strip and worktree popover.

- [#959](https://github.com/qlan-ro/mainframe/pull/959) [`04d923f`](https://github.com/qlan-ro/mainframe/commit/04d923ff0c9613a887c04cc9ffb592c3f4b20b6d) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Restore the empty Edit disclosure, reveal files opened from tool rows when they belong to the active Files tree, and show the full path on worktree markers.

- [#945](https://github.com/qlan-ro/mainframe/pull/945) [`92aa1d2`](https://github.com/qlan-ro/mainframe/commit/92aa1d2a48273bd7ff9d44852dce44633a51de15) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A popover that partly covers a scroll area keeps the clicks over its scrollbar thumb, and the required mark in an automation's question form is no longer drawn in the failed-work color.

- [#949](https://github.com/qlan-ro/mainframe/pull/949) [`3f1cb14`](https://github.com/qlan-ro/mainframe/commit/3f1cb14f07b3531f4f6c794c36d439e66d670004) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Scrolling a page with very many elements stays smooth while a scrollbar thumb is shown.

- [#979](https://github.com/qlan-ro/mainframe/pull/979) [`5457605`](https://github.com/qlan-ro/mainframe/commit/545760530e6929d699f305dcf959ed244fd6119e) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Update assistant-ui and its companion packages, including fixes for composer focus, attachment selection, and streamed Markdown.

- [#929](https://github.com/qlan-ro/mainframe/pull/929) [`60dd51a`](https://github.com/qlan-ro/mainframe/commit/60dd51a800cd139b167cdfdf32abc0ef94e96ee2) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Update the app's UI dependencies, including React 19.3, Radix UI, CodeMirror and Shiki.

- [#1082](https://github.com/qlan-ro/mainframe/pull/1082) [`c01c05c`](https://github.com/qlan-ro/mainframe/commit/c01c05cb56fb55203b007b76a519e197e7fd501d) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The Files sidebar remembers open folders and scroll position for each project or worktree. Use Collapse all in the Files header context menu to reset the tree.

- [#1096](https://github.com/qlan-ro/mainframe/pull/1096) [`0dc2af9`](https://github.com/qlan-ro/mainframe/commit/0dc2af9b16b61ad8a83689007b7635d83cdeded5) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix seven remote preview and tunnel failures: Run previews with the same config name in different projects or worktrees keep their own tunnels; a failed tunnel-list request shows a Retry that refetches it; a port tunnel stays up until the last client or worktree showing it leaves (Stop tunnel still ends it for everyone), and a shared preview loads only once its own claim is acknowledged, and claims again before showing a tunnel that replaced it; HTTPS dev servers keep their scheme with certificate checks on, and one whose certificate isn’t trusted (or any, on an older daemon) is refused before launch with a message, leaving a plain-HTTP tunnel on the port usable; Open in browser on a remote Run preview opens the tunnel; a timed-out tunnel DNS check stays visible with a Check again action that applies only to the tunnel it checked, as does the daemon’s DNS event; and Settings tells a running named tunnel from a saved one and keeps the config when clearing it fails, saying whether the tunnel will start again with the daemon.

- [#1023](https://github.com/qlan-ro/mainframe/pull/1023) [`2d57592`](https://github.com/qlan-ro/mainframe/commit/2d575929dfbe08afde6dfa0b06c47fd715c43b1b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The Claude sub-agent tab no longer has a Find bar. Pressing Cmd+F inside that tab now does nothing. It no longer opens the chat's Find on another transcript. Find in the main chat and in delegated chats works as before.

- [#1143](https://github.com/qlan-ro/mainframe/pull/1143) [`b65fc89`](https://github.com/qlan-ro/mainframe/commit/b65fc89ed7a400b86b32ecd1c55b1124748a7c51) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Restore the transcript and clear unread when reopening an offloaded chat created during the current app run.

- [#1126](https://github.com/qlan-ro/mainframe/pull/1126) [`c333ddc`](https://github.com/qlan-ro/mainframe/commit/c333ddc5c23be2f1fe8ef8aedf353b2df31a77c9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Use the chat's last reported context window when restoring the context gauge. Keep the gauge hidden on saved chats until the provider reports a window.

- [#1334](https://github.com/qlan-ro/mainframe/pull/1334) [`9bdf61e`](https://github.com/qlan-ro/mainframe/commit/9bdf61ea77078ba513db5f07dfab60dd7fe67ac1) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Restore the Mac window at the saved size on displays with different scale factors. Start loading the last chat while the desktop interface loads and keep permission updates that arrive while the sidebar opens. Keep session details from briefly squeezing the transcript when reopening a split workspace.

- [#954](https://github.com/qlan-ro/mainframe/pull/954) [`8559634`](https://github.com/qlan-ro/mainframe/commit/85596345e5db970266784886370c62b7c99f1355) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Restore the rounded corner where the navigation rail meets the main pane.

- [#1107](https://github.com/qlan-ro/mainframe/pull/1107) [`b298d81`](https://github.com/qlan-ro/mainframe/commit/b298d81a6e1938298e60e49858ec2bc42f8b30ec) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Restore compact toast pills and the inverted palette for notifications, errors, and background requests.

- [#1051](https://github.com/qlan-ro/mainframe/pull/1051) [`7225a77`](https://github.com/qlan-ro/mainframe/commit/7225a776a582a9fe739eba6e76954c9cdd3264a7) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Share resume lookups across transcript rows, and let the Bash liveness sweep sleep when no Bash tasks are running.

- [#1010](https://github.com/qlan-ro/mainframe/pull/1010) [`0769118`](https://github.com/qlan-ro/mainframe/commit/07691181b9eef76e051fb7963af96f66d7546aab) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Switching back to a chat you just had open is faster. The chat keeps its turns, and settled replies and your own messages keep their parsed markdown, so coming back no longer parses every block again. Both caches have a memory budget. The kept turns are dropped when an older page loads, the window is trimmed, a jump opens a window around its target, or a display setting changes.

- [#1327](https://github.com/qlan-ro/mainframe/pull/1327) [`f450975`](https://github.com/qlan-ro/mainframe/commit/f450975c1c68b7f6d40a6b0cf967da51d32c0d80) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Refine the sidebar Usage footer: show monochrome provider icons, inline progress bars with reset captions, and a header refresh icon when expanded; when collapsed, cycle through each provider's main limit every five seconds or focus on limits at 75%+ when any are close to exhaustion (hover pauses rotation).

- [#1110](https://github.com/qlan-ro/mainframe/pull/1110) [`8821e24`](https://github.com/qlan-ro/mainframe/commit/8821e248e597bd557cb24c91a346a6069bd2f392) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Show the tool's description in the live transcript group and step titles when a shell call provides one.

- [#1108](https://github.com/qlan-ro/mainframe/pull/1108) [`cab6dfc`](https://github.com/qlan-ro/mainframe/commit/cab6dfc2b77656e15419375cc1903c433d424912) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Hide the assistant timestamp while a turn is running. It returns to the message footer when the turn finishes. In the plain transcript, Thinking reuses the last command group’s row after it has been idle for five seconds. The finished record keeps expanded steps open when you collapse and reopen it. Running commands shimmer without a spinner. A failed command keeps the finished record in an error state after a successful retry.

- [#951](https://github.com/qlan-ro/mainframe/pull/951) [`726858f`](https://github.com/qlan-ro/mainframe/commit/726858f15f26e25b7d5661153c3e1090f8a8bd2c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Show a session that needs you when its request opened while Mainframe was connecting.

- [#1360](https://github.com/qlan-ro/mainframe/pull/1360) [`cbd81c8`](https://github.com/qlan-ro/mainframe/commit/cbd81c837d236b3ba6171f66b633f0e82fb89ae4) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Settings tells you what really happened. A setting that could not be saved goes back to its old value and says why, and paired devices or a tunnel that could not be loaded show an error with Retry. The provider header says whether your own executable path works and checks it again after you change it. Removing a paired device and clearing the tunnel configuration ask first. Pairing is always visible with the reason when it is off, General rows explain themselves, and Reset appears only on changed shortcuts. In the folder picker, a pasted path can be selected at once.

- [#1005](https://github.com/qlan-ro/mainframe/pull/1005) [`f31d7f8`](https://github.com/qlan-ro/mainframe/commit/f31d7f802f239c8af364346ff8381150b5b1abd0) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Start faster: the review panel's diff editor loads on first open instead of at launch.

- [#1037](https://github.com/qlan-ro/mainframe/pull/1037) [`688a77f`](https://github.com/qlan-ro/mainframe/commit/688a77f2bda139c2edc05d339d6de29b98c8ca68) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Keep composer model and permission menus inside short and narrow windows. Keep the full permission status visible, including the mode that applies after planning. Long model names truncate and retain their full text on hover.

- [#944](https://github.com/qlan-ro/mainframe/pull/944) [`38640de`](https://github.com/qlan-ro/mainframe/commit/38640de9fca8fb8892623596269ea6a41dba2aa7) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Session list fixes: a row's menu or rename stays with its session when the list reorders, rows catch up after the daemon reconnects, keyboard focus no longer hides under the group headers, and Today turns into Yesterday at midnight. The hover card's links are easier to read, to reach with the pointer and to reach with Tab.

- [#1038](https://github.com/qlan-ro/mainframe/pull/1038) [`c118f4b`](https://github.com/qlan-ro/mainframe/commit/c118f4bd95a20bdc3d905f1ac05d163db7450957) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Remove the caption below steered messages in the chat transcript.

- [#1365](https://github.com/qlan-ro/mainframe/pull/1365) [`cc9de95`](https://github.com/qlan-ro/mainframe/commit/cc9de95c8b53568d2d313158d2ec23369706bbb5) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Stop stays available while the agent waits for your permission, plan decision or answer. The button and ⌘. close the open request and end the turn.

- [#1123](https://github.com/qlan-ro/mainframe/pull/1123) [`518f667`](https://github.com/qlan-ro/mainframe/commit/518f667667f7dc8dd01a37375ed0356f525bee6e) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Show stopped turns and interrupted commands in the transcript with the muted stopped state.

- [#1264](https://github.com/qlan-ro/mainframe/pull/1264) [`b9bbdcb`](https://github.com/qlan-ro/mainframe/commit/b9bbdcba213684a8ab9a083e1658878eadeca4f0) Thanks [@dependabot](https://github.com/apps/dependabot)! - Update Streamdown, the chat's Markdown renderer, to 2.8.2.

- [#1322](https://github.com/qlan-ro/mainframe/pull/1322) [`43f1765`](https://github.com/qlan-ro/mainframe/commit/43f176537928265cc8b5990f54dc4c93e6b9fba8) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Keep a streaming reply on screen while it arrives. The last line no longer blanks and starts its reveal again when the daemon updates a reply's sources before its text, and an open thought stays open.

- [#991](https://github.com/qlan-ro/mainframe/pull/991) [`210adeb`](https://github.com/qlan-ro/mainframe/commit/210adeb92391e04088195c3fd36d9ec91cdaaae5) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Replies render through a streaming markdown renderer that keeps finished blocks: while an answer streams, only its last block is parsed and drawn again, so the cost of each update no longer grows with the length of the answer. An unfinished tail (an open code fence, half-written bold, a link cut mid-address) renders as what it is becoming. Code blocks in replies use the shared Code Block component and no longer end in an empty numbered line, and fenced code in user messages, the plan card, review comments and sub-agent text now renders as a code block instead of one inline run.

- [#982](https://github.com/qlan-ro/mainframe/pull/982) [`bfc3f2e`](https://github.com/qlan-ro/mainframe/commit/bfc3f2e8367c6037e53607bb24e84a56270d695d) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Load saved Claude sub-agent pages faster: the page reads only the sub-agent's file, older results arrive as previews with images fetched on demand, and the largest sub-agents stay cached between pages.

- [#1011](https://github.com/qlan-ro/mainframe/pull/1011) [`acf8463`](https://github.com/qlan-ro/mainframe/commit/acf84635bc301118100c4613d15a21291950a917) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A saved sub-agent's steps keep the reader's place when an older page loads, and stay bounded: at most three pages are held, inline and in the agent tab, and a "Later messages" button brings back the newest ones after scrolling far up. On the plain transcript list the agent tab gets the transcript's scroll owner, so a page landing at the top of the tab no longer pushes the reader's steps away.

- [#1118](https://github.com/qlan-ro/mainframe/pull/1118) [`b7b576a`](https://github.com/qlan-ro/mainframe/commit/b7b576a976a862719c63c61fb7774e69441c297d) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Keep the last call's title visible on the final tool group in a running turn until Thinking takes over.

- [#1215](https://github.com/qlan-ro/mainframe/pull/1215) [`ea04346`](https://github.com/qlan-ro/mainframe/commit/ea043464cdf6a7ab8d53d15b7c35184c69b6f94b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Show delegated task outcomes in toasts, with a retry action when delivery stalls.

- [#1026](https://github.com/qlan-ro/mainframe/pull/1026) [`6e9a432`](https://github.com/qlan-ro/mainframe/commit/6e9a43251c2ad0574147797da75da2250619def6) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Deliver delegated task results when the parent turn ends, even while background agents are still running. Pending results appear above the composer as read-only status rows.

- [#1303](https://github.com/qlan-ro/mainframe/pull/1303) [`2d50512`](https://github.com/qlan-ro/mainframe/commit/2d50512223bfb49b1992517e6ede260a58cba6b8) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Restore terminal column spacing, colours and the cursor in the packaged desktop app.

- [#1321](https://github.com/qlan-ro/mainframe/pull/1321) [`3ab39b9`](https://github.com/qlan-ro/mainframe/commit/3ab39b9f06471904dccabc854e72ddc2ac0f201c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Make pasted commands, coloured links and selected text readable in the packaged desktop terminal.

- [#1115](https://github.com/qlan-ro/mainframe/pull/1115) [`ece3fe1`](https://github.com/qlan-ro/mainframe/commit/ece3fe17cde0664117912fa03823225aab7dbfdc) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Keep Thinking on the last settled tool row when no visible content follows it, and below steered messages and prose when they come last.

- [#1045](https://github.com/qlan-ro/mainframe/pull/1045) [`d950652`](https://github.com/qlan-ro/mainframe/commit/d950652bfb3289b288f5f47ac6b1d9d86a964de6) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Align Stop buttons and elapsed times in the composer activity strip and remove the progress rings.

- [#1197](https://github.com/qlan-ro/mainframe/pull/1197) [`cf1aa2c`](https://github.com/qlan-ro/mainframe/commit/cf1aa2c0777ffeda564f2840e00eb253d34fe933) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Improve the fit of Markdown, code, diffs, and images in the mobile shared transcript.

- [#1033](https://github.com/qlan-ro/mainframe/pull/1033) [`4beca3c`](https://github.com/qlan-ro/mainframe/commit/4beca3cd32a248ad959e46bf30535377339a2d40) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Keep the macOS title bar aligned with the traffic lights at every UI scale and let the usage capsule fill the open sidebar segment.

- [#1092](https://github.com/qlan-ro/mainframe/pull/1092) [`4173474`](https://github.com/qlan-ro/mainframe/commit/4173474473f0b480ae885ea44612aa9a098c340f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Use labeled Checkpoint dividers for transcript dates, compaction, provider switches, and system notices.

- [#1102](https://github.com/qlan-ro/mainframe/pull/1102) [`3ba3e11`](https://github.com/qlan-ro/mainframe/commit/3ba3e11316b93f9fe129ba597de9d5c43efb8191) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A tool call you reject, or one a permission rule refuses, now reads "Denied …" instead of failed, for Claude and Codex, live and in history. Opening one shows why it never ran, not the edit or output it proposed. A group counts it apart from failures ("Ran 2 commands, 1 denied"), and the turn no longer counts it as a failure. While a call waits for your approval, its row simply runs, and the question stays in the request card above the composer, now built on shadcn's Item.

- [#1299](https://github.com/qlan-ro/mainframe/pull/1299) [`6d6c178`](https://github.com/qlan-ro/mainframe/commit/6d6c17857f4dc131f902899767bf3711a6408996) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Open file paths directly from assistant replies, including relative paths in inline code. A line and column after the path take you to that position in the file.

- [#1292](https://github.com/qlan-ro/mainframe/pull/1292) [`f08416f`](https://github.com/qlan-ro/mainframe/commit/f08416f1eb70d36989d129ae15eebc6b3b965214) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Keep the latest reply in view as it grows, even after scrolling inside command output. Both transcript scrollers hold your place when you select text or jump into history.

- [#1121](https://github.com/qlan-ro/mainframe/pull/1121) [`9edd5f5`](https://github.com/qlan-ro/mainframe/commit/9edd5f5da852bdf1aa07379bca18c040425a23a0) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Choose Plain transcript list or shadcn Message Scroller in Settings → Chat. Sending a message in shadcn mode resumes following the reply, even after scrolling down at the bottom of the chat.

- [#1102](https://github.com/qlan-ro/mainframe/pull/1102) [`3ba3e11`](https://github.com/qlan-ro/mainframe/commit/3ba3e11316b93f9fe129ba597de9d5c43efb8191) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Draw the transcript on shadcn Trace: a finished turn reads "Worked for 2m 4s, 1 command failed" in the fail tone with its steps under a guide line, a tool's code, diff or terminal output opens under its row with no guide line beside it, a run of calls counts what it did ("Ran 2 commands, 1 failed", "called Linear 2 times") and keeps its fail tone while a later call runs, a thought reads "Thought 12s", and a web search lists the pages it found.

- [#1101](https://github.com/qlan-ro/mainframe/pull/1101) [`a7b71f9`](https://github.com/qlan-ro/mainframe/commit/a7b71f9729358c3985fd78ddf193288b01d0084c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Remove the hover tooltip from the transcript width handle so it no longer covers the queued-messages strip; screen readers still announce the drag and double-click gestures.

- [#1073](https://github.com/qlan-ro/mainframe/pull/1073) [`f9d26b8`](https://github.com/qlan-ro/mainframe/commit/f9d26b83e8378a010ed3f707ba38969c790306ea) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The transcript now groups turns, picks each turn's answer, and shows its time, cost, end and failed steps from what the daemon stamps on each item, instead of working them out again in the app. An auto-compact in the middle of a run now stays one turn on screen. A Codex agent given more input inside the same turn now shows each round as its own turn, with its own answer, time and end, and its result is always the latest round's answer. A Claude agent resumed with `SendMessage` numbers its rounds the same on its cards and in its Agent tab.

- [#1064](https://github.com/qlan-ro/mainframe/pull/1064) [`69d7406`](https://github.com/qlan-ro/mainframe/commit/69d74065c11ad4112589a6194f63e78b623d00c3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Show a reopened session closer to how it looked live. A reopened sub-agent card shows its latest steps. A Claude sub-agent resumed with SendMessage keeps each round under the call that ran it. A Codex sub-agent card is titled by its task, with the agent's nickname beside it, and its steps keep their ids after a reload, as do Codex prompts.

- [#1071](https://github.com/qlan-ro/mainframe/pull/1071) [`7439758`](https://github.com/qlan-ro/mainframe/commit/7439758bc59ac292ff99b5242c31cbb4e4f7abdf) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The desktop now receives the transcript as turn rows. A sub-agent card shows its last three steps, whether you watched it run or reopened the chat, and an Earlier steps button loads the rest; the Agent tab still shows every step.

- [#963](https://github.com/qlan-ro/mainframe/pull/963) [`9ec306d`](https://github.com/qlan-ro/mainframe/commit/9ec306d9ad01c89195e422374c6c4bbe2c1991ce) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Make workspace terminals follow the app theme live, with readable ANSI colours and consistent padding.

- [#970](https://github.com/qlan-ro/mainframe/pull/970) [`ab16bd6`](https://github.com/qlan-ro/mainframe/commit/ab16bd66a6f105d423b8db561a003506d2d7fcfd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Stop the window from growing by gigabytes a day: the scroll fades no longer trigger a WebKit memory leak, and an artifact canvas loads only the boards of the page on show.

- [#1122](https://github.com/qlan-ro/mainframe/pull/1122) [`a8baaab`](https://github.com/qlan-ro/mainframe/commit/a8baaab84af530871a2536b50bc82475f536d830) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Move Chat, Workspace and Search to the sidebar title row, simplify the session tab bar, and show provider limits in the sidebar Usage footer. The title buttons return to the requested pane from Settings and bring hidden panes forward in narrow windows. Usage includes per-model weekly limits when picking its summary. Chat and Workspace shortcuts also work from collapsed Settings. The expanded Usage footer can refresh provider limits on demand.

- [#1277](https://github.com/qlan-ro/mainframe/pull/1277) [`304b594`](https://github.com/qlan-ro/mainframe/commit/304b5949b5091086e33c174c7780a52c23d158d9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Archiving a session with "Delete worktree" no longer removes a worktree that another open session uses, including one that attached while the archive ran, or that holds work: uncommitted changes, commits no branch, tag or remote has, a nested worktree or repository, submodule content, a paused rebase or a lock. Its branch goes only when no commit on it would be lost, and only at the commit that was checked. The app says what it kept. Deleting a worktree from the branch menu names everything the delete would lose. "Delete anyway" covers exactly the staged and working-file contents and commits it named, and the app asks again if any of them change. The app does not offer it for repositories nested in the worktree, tracked or not, submodules or a paused rebase. The delete removes the exact worktree you picked, only when it belongs to this project, and refuses a path that two registrations share. It stops every session running in the worktree, including sessions of other projects inside it, and tells them. If a session will not stop, the delete keeps the worktree, and the archive is refused and says why, so the session stays open and its worktree stays protected until it stops. A session still shutting down counts as running, on every retry. While an archive runs, neither the session nor its side chat can start again: a message, including one that would wait behind queued messages, a queue resume or an agent's result sent to it then is refused at once instead of hanging the archive or being dropped by it, and the agent's result waits to be delivered again. Each one's session stops its own background tasks before it is stopped. Discarding a temporary session whose session will not stop is refused and keeps it. Removing a project with such a session is refused too, and keeps the project and all its sessions. While a project is removed, none of its sessions can start again. A branch that moved during the delete, or that another checkout has, is rebasing or is bisecting, is kept, and the app says so. A branch replaced by a link to another branch never takes that other branch with it. No "Failed to load branches" toast follows a successful delete. When git refuses, the app says so instead of reporting success. "Delete chat" on a session whose transcript is missing, and closing a new session before it starts, no longer delete a worktree. A session launched by an agent into a worktree that has no branch now runs in that worktree instead of the project folder.
- Updated dependencies [[`062e0f5`](https://github.com/qlan-ro/mainframe/commit/062e0f5260f802503edc437e2142e78d308156f3), [`f802f0f`](https://github.com/qlan-ro/mainframe/commit/f802f0fbc8e90405f083a12e4c7130a8a85ac943), [`6c9c2a2`](https://github.com/qlan-ro/mainframe/commit/6c9c2a25075cb02fab16063ed0c3eb4b54fcb4f5), [`86db8dd`](https://github.com/qlan-ro/mainframe/commit/86db8dd896c38a82b359422b04ff4e53f0362541), [`1ea1979`](https://github.com/qlan-ro/mainframe/commit/1ea19797234875cb0e003eae8c89e8868b457d5d), [`412c6ca`](https://github.com/qlan-ro/mainframe/commit/412c6cad802c04da39d613ddad1d1ccfad4fb058), [`7c42c7d`](https://github.com/qlan-ro/mainframe/commit/7c42c7dd8c5eb45566594d8e55b6546166e53e86), [`c047cdd`](https://github.com/qlan-ro/mainframe/commit/c047cdd8bca84486ad675b4ff19f4c7ce9c9971f), [`cef1aec`](https://github.com/qlan-ro/mainframe/commit/cef1aece24cd4d0eb3ad59bb05d9f3538f08846f), [`f8c1286`](https://github.com/qlan-ro/mainframe/commit/f8c1286c1bce810d3035fc24a9daef3792959ec7), [`92d0e4f`](https://github.com/qlan-ro/mainframe/commit/92d0e4fe63fbfb43f78519234b90299a3e32167d), [`46fa1be`](https://github.com/qlan-ro/mainframe/commit/46fa1beb6c702eb76ccf89367ba63921373559da), [`2edaf21`](https://github.com/qlan-ro/mainframe/commit/2edaf210a2fee9e4beea698d4be6b89ffce6512d), [`4bddadb`](https://github.com/qlan-ro/mainframe/commit/4bddadb6cd691ffaf18ab1d26f8a433ec31d152c), [`1d6a35b`](https://github.com/qlan-ro/mainframe/commit/1d6a35bf6b6a6ec7e9c5cebe120c70b95a9633d7), [`866cb00`](https://github.com/qlan-ro/mainframe/commit/866cb007e1c1f3fd1c8f36b9d4d2beb7ece3f2ac), [`26dd25b`](https://github.com/qlan-ro/mainframe/commit/26dd25bb731e0ab677d588a67d93d0b373cc3f1b), [`0ddf245`](https://github.com/qlan-ro/mainframe/commit/0ddf245643731b9d3548bb9079a6e047420e7db5), [`53dcb3e`](https://github.com/qlan-ro/mainframe/commit/53dcb3e8f436f59dd6f67259754c591dafc6354b), [`db0b753`](https://github.com/qlan-ro/mainframe/commit/db0b753d7702f4e147a037304ad77e84d8fb53a8), [`3724775`](https://github.com/qlan-ro/mainframe/commit/3724775b16b9e983ec6241ce800c71ddabd78c33), [`7de33a7`](https://github.com/qlan-ro/mainframe/commit/7de33a7418e4773e4614cc173a07f4c9310fe032), [`0dc2af9`](https://github.com/qlan-ro/mainframe/commit/0dc2af9b16b61ad8a83689007b7635d83cdeded5), [`b8e36d4`](https://github.com/qlan-ro/mainframe/commit/b8e36d4f1801af8b323f7127e6820996711caf28), [`cbd81c8`](https://github.com/qlan-ro/mainframe/commit/cbd81c837d236b3ba6171f66b633f0e82fb89ae4), [`43f1765`](https://github.com/qlan-ro/mainframe/commit/43f176537928265cc8b5990f54dc4c93e6b9fba8), [`abd524e`](https://github.com/qlan-ro/mainframe/commit/abd524ecf329786cdb0bb56c71d33998a68f3dd1), [`6cec33f`](https://github.com/qlan-ro/mainframe/commit/6cec33f5e87ff6d64955d9ad8b7d01f81575584b), [`3ba3e11`](https://github.com/qlan-ro/mainframe/commit/3ba3e11316b93f9fe129ba597de9d5c43efb8191), [`f9d26b8`](https://github.com/qlan-ro/mainframe/commit/f9d26b83e8378a010ed3f707ba38969c790306ea), [`7046b45`](https://github.com/qlan-ro/mainframe/commit/7046b4565f463d880fe6a1413895e9a3815097d7), [`3d89b38`](https://github.com/qlan-ro/mainframe/commit/3d89b389a054e29338efd5df470290d46aeefcf0), [`8df1397`](https://github.com/qlan-ro/mainframe/commit/8df1397ba783c4c439428442c3290a16e1ee2c05), [`304b594`](https://github.com/qlan-ro/mainframe/commit/304b5949b5091086e33c174c7780a52c23d158d9)]:
  - @qlan-ro/mainframe-types@2.17.0
  - @qlan-ro/mainframe-client-core@0.1.0


## 2.16.0


### Minor Changes

- [#922](https://github.com/qlan-ro/mainframe/pull/922) [`0d9af35`](https://github.com/qlan-ro/mainframe/commit/0d9af357a7432986576b91ee9b3284ebf895e936) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Connect local MCP clients to selected projects with revocable credentials and read-only or chat-control access. Manage clients in Settings, choose a maximum permission level, and let external clients read, launch, message, stop, or configure chats.

### Patch Changes

- [#914](https://github.com/qlan-ro/mainframe/pull/914) [`c358e55`](https://github.com/qlan-ro/mainframe/commit/c358e55b54b6f17d22d4090bf0670215476d04ee) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix missing final answers after tool calls, including replay of existing chats after compaction. Give transcript items separate stable identities and preserve native tool references for result expansion.


### Patch Changes

- [#913](https://github.com/qlan-ro/mainframe/pull/913) [`1879723`](https://github.com/qlan-ro/mainframe/commit/187972381c4d539fc88a07579126e498c0393355) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Show every live task counted by the provider switch guard in Activity, including tracked Bash commands without a background flag and unknown CLI task types.

- [#912](https://github.com/qlan-ro/mainframe/pull/912) [`d5b3207`](https://github.com/qlan-ro/mainframe/commit/d5b320755ad40d8bea65a03ff281290fd1c24d29) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Show resumed child chat activity alongside its original task outcome, reflect the current session in the activity inspector, and clarify that project tasks are todos.

- Updated dependencies [[`c358e55`](https://github.com/qlan-ro/mainframe/commit/c358e55b54b6f17d22d4090bf0670215476d04ee), [`0d9af35`](https://github.com/qlan-ro/mainframe/commit/0d9af357a7432986576b91ee9b3284ebf895e936)]:
  - @qlan-ro/mainframe-types@2.16.0


## 2.15.0


### Minor Changes

- [#907](https://github.com/qlan-ro/mainframe/pull/907) [`49be5bb`](https://github.com/qlan-ro/mainframe/commit/49be5bb914500206ad90d3cb81caf40ebb0a1e7a) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add an opt-in setting to compact long idle Claude and Codex chats before the assumed prompt-cache expiry, with a quiet transcript marker.

### Patch Changes

- [#894](https://github.com/qlan-ro/mainframe/pull/894) [`17b6701`](https://github.com/qlan-ro/mainframe/commit/17b6701512fc0de0bb7afd2d7489b540ceab3cc1) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add Fable 5.1, Sonnet 5.5 and Haiku 5.5 to the Claude fallback catalog so probed aliases receive their 1M context windows.

- [#896](https://github.com/qlan-ro/mainframe/pull/896) [`5ccc00f`](https://github.com/qlan-ro/mainframe/commit/5ccc00fbc49f0fa76f339e8aaa2e5885f3f6d83d) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Preserve multi-byte UTF-8 characters split across Claude stdout reads in the live transcript.

- [#903](https://github.com/qlan-ro/mainframe/pull/903) [`3b56cda`](https://github.com/qlan-ro/mainframe/commit/3b56cda55305bc431f970a6d4b753f96b02b64b3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - When Codex loses its connection to OpenAI, the chat now shows "Reconnecting…" instead of looking frozen, and a turn that finally fails gets a clear message with a next step.


### Minor Changes

- [#907](https://github.com/qlan-ro/mainframe/pull/907) [`49be5bb`](https://github.com/qlan-ro/mainframe/commit/49be5bb914500206ad90d3cb81caf40ebb0a1e7a) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add an opt-in setting to compact long idle Claude and Codex chats before the assumed prompt-cache expiry, with a quiet transcript marker.

### Patch Changes

- [#894](https://github.com/qlan-ro/mainframe/pull/894) [`17b6701`](https://github.com/qlan-ro/mainframe/commit/17b6701512fc0de0bb7afd2d7489b540ceab3cc1) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add Fable 5.1, Sonnet 5.5 and Haiku 5.5 to the Claude fallback catalog so probed aliases receive their 1M context windows.

- [#896](https://github.com/qlan-ro/mainframe/pull/896) [`5ccc00f`](https://github.com/qlan-ro/mainframe/commit/5ccc00fbc49f0fa76f339e8aaa2e5885f3f6d83d) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Preserve multi-byte UTF-8 characters split across Claude stdout reads in the live transcript.

- [#903](https://github.com/qlan-ro/mainframe/pull/903) [`3b56cda`](https://github.com/qlan-ro/mainframe/commit/3b56cda55305bc431f970a6d4b753f96b02b64b3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - When Codex loses its connection to OpenAI, the chat now shows "Reconnecting…" instead of looking frozen, and a turn that finally fails gets a clear message with a next step.

- [#892](https://github.com/qlan-ro/mainframe/pull/892) [`9df004a`](https://github.com/qlan-ro/mainframe/commit/9df004adb8c3eda727f6b60f764be905da3f764e) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Correct GPT-6.1 Terra catalog and fallback context windows to 500K.

- [#906](https://github.com/qlan-ro/mainframe/pull/906) [`3cbdb43`](https://github.com/qlan-ro/mainframe/commit/3cbdb4340d14160e26fe962b7268fbf813439722) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Render Markdown images that point at a local file path or file:// URL inline, instead of a broken image.

- [#899](https://github.com/qlan-ro/mainframe/pull/899) [`b20f932`](https://github.com/qlan-ro/mainframe/commit/b20f932f77dab33b74637c0e01a19c8640475baa) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Choosing Rename on a session now focuses the rename input with the title selected.

- [#900](https://github.com/qlan-ro/mainframe/pull/900) [`b9b257c`](https://github.com/qlan-ro/mainframe/commit/b9b257cf3dd2db3e454050e88e8bb9a9838f285d) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Send file review comments from a draft session by creating the chat first; keep comments and show a toast when the send fails or no session is open.

- [#901](https://github.com/qlan-ro/mainframe/pull/901) [`57dd00a`](https://github.com/qlan-ro/mainframe/commit/57dd00a8f81f991acf562e41e0e437cf316f940d) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Show the command text, or "Running command", instead of the bare word "command" while an unparseable shell command runs in the compact transcript.

- [#904](https://github.com/qlan-ro/mainframe/pull/904) [`3921ca1`](https://github.com/qlan-ro/mainframe/commit/3921ca159f1392a5a0070e3be23e81878490c8a5) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Toasts follow the resolved app theme, keep the close button inside the card, clamp long descriptions to three lines and offer a Details button for the full text.

- [#905](https://github.com/qlan-ro/mainframe/pull/905) [`fdac402`](https://github.com/qlan-ro/mainframe/commit/fdac402ee425172f8b074af9c35948972ee72acb) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The chat transcript now fades at its top edge and just above the composer, and the left session sidebar labels fade out when they overflow instead of ending in an ellipsis.

- Updated dependencies [[`17b6701`](https://github.com/qlan-ro/mainframe/commit/17b6701512fc0de0bb7afd2d7489b540ceab3cc1), [`5ccc00f`](https://github.com/qlan-ro/mainframe/commit/5ccc00fbc49f0fa76f339e8aaa2e5885f3f6d83d), [`3b56cda`](https://github.com/qlan-ro/mainframe/commit/3b56cda55305bc431f970a6d4b753f96b02b64b3), [`49be5bb`](https://github.com/qlan-ro/mainframe/commit/49be5bb914500206ad90d3cb81caf40ebb0a1e7a)]:
  - @qlan-ro/mainframe-types@2.15.0


## 2.14.0


### Minor Changes

- [#889](https://github.com/qlan-ro/mainframe/pull/889) [`024caae`](https://github.com/qlan-ro/mainframe/commit/024caae520817cdb220816f6e972ba192bc17a9a) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Artifact previews: designs open on a pannable, zoomable canvas that keeps their layout, pages and notes; designs migrated from standalone Claude Design open with their own page picker; open previews follow every publish, including ones by subagents and delegated chats; a preview whose version is gone recovers on its own; and when Mainframe can't show an artifact it says so as it opens claude.ai.


### Minor Changes

- [#889](https://github.com/qlan-ro/mainframe/pull/889) [`024caae`](https://github.com/qlan-ro/mainframe/commit/024caae520817cdb220816f6e972ba192bc17a9a) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Artifact previews: designs open on a pannable, zoomable canvas that keeps their layout, pages and notes; designs migrated from standalone Claude Design open with their own page picker; open previews follow every publish, including ones by subagents and delegated chats; a preview whose version is gone recovers on its own; and when Mainframe can't show an artifact it says so as it opens claude.ai.

### Patch Changes

- Updated dependencies [[`024caae`](https://github.com/qlan-ro/mainframe/commit/024caae520817cdb220816f6e972ba192bc17a9a)]:
  - @qlan-ro/mainframe-types@2.14.0


## 2.13.0


### Minor Changes

- [#882](https://github.com/qlan-ro/mainframe/pull/882) [`b433082`](https://github.com/qlan-ro/mainframe/commit/b43308210a2e190c191d063a97e9583d03613af7) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Show Claude artifacts in the workspace: artifact cards get a clean row with an Open button, and artifact links open in Mainframe. The daemon downloads each artifact through the CLI, with no model or claude.ai sign-in, and shows it in a sandbox. Docs, Dashboards and Design Systems open on claude.ai. Inspect picks elements inside a design to send to the agent, open tabs update after a publish, and `/design` and `/slides` now work in chats.


### Minor Changes

- [#882](https://github.com/qlan-ro/mainframe/pull/882) [`b433082`](https://github.com/qlan-ro/mainframe/commit/b43308210a2e190c191d063a97e9583d03613af7) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Show Claude artifacts in the workspace: artifact cards get a clean row with an Open button, and artifact links open in Mainframe. The daemon downloads each artifact through the CLI, with no model or claude.ai sign-in, and shows it in a sandbox. Docs, Dashboards and Design Systems open on claude.ai. Inspect picks elements inside a design to send to the agent, open tabs update after a publish, and `/design` and `/slides` now work in chats.

### Patch Changes

- Updated dependencies [[`b433082`](https://github.com/qlan-ro/mainframe/commit/b43308210a2e190c191d063a97e9583d03613af7)]:
  - @qlan-ro/mainframe-types@2.13.0


## 2.12.5


### Patch Changes

- [#877](https://github.com/qlan-ro/mainframe/pull/877) [`b9f32b3`](https://github.com/qlan-ro/mainframe/commit/b9f32b3581f9e15dd4be8af5e6aca6124b20f4c7) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The status line above the composer now says what the turn is doing ("Reading src/app.ts", "Thinking", "Needs your input"). Its timer counts from when the turn really started, so it survives reopening a chat. It stays visible while background tasks run after the turn, showing "N running tasks", which opens the Activity panel.


### Patch Changes

- [#875](https://github.com/qlan-ro/mainframe/pull/875) [`208ca81`](https://github.com/qlan-ro/mainframe/commit/208ca81bf1a0f3d0955d3e27f34aa524ba2836d1) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Compact mode's activity groups now read like a status line. Live work shimmers, settled groups give counts and failures ("Read 3 files, ran 2 commands (1 failed)"), a lone finished call shows as its own row, and unfamiliar tools join the group instead of splitting it.

- [#877](https://github.com/qlan-ro/mainframe/pull/877) [`b9f32b3`](https://github.com/qlan-ro/mainframe/commit/b9f32b3581f9e15dd4be8af5e6aca6124b20f4c7) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The status line above the composer now says what the turn is doing ("Reading src/app.ts", "Thinking", "Needs your input"). Its timer counts from when the turn really started, so it survives reopening a chat. It stays visible while background tasks run after the turn, showing "N running tasks", which opens the Activity panel.

- [#878](https://github.com/qlan-ro/mainframe/pull/878) [`6ea55df`](https://github.com/qlan-ro/mainframe/commit/6ea55dfeb584a181fc7ac0dd5970e7f14fae9e6d) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The turn's live status moved from above the composer into the transcript, as in the Claude and Codex desktop apps. A status row at the end of the turn shows the phase (Thinking, Writing, Working, Needs your input, Stopping, Compacting), the elapsed time and running background tasks. When an activity group or a running tool ends the transcript, its header shows the time and tasks instead, so each turn has a single live indicator. The separate "Compacting…" pill is gone.

- Updated dependencies [[`b9f32b3`](https://github.com/qlan-ro/mainframe/commit/b9f32b3581f9e15dd4be8af5e6aca6124b20f4c7)]:
  - @qlan-ro/mainframe-types@2.12.5


## 2.12.4


### Patch Changes

- [#870](https://github.com/qlan-ro/mainframe/pull/870) [`580495e`](https://github.com/qlan-ro/mainframe/commit/580495ee8fa7ce86cf81b2a86fbccce7a2d3f5d3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Stop earlier-message scroll anchoring when the reader continues scrolling, preventing the transcript from snapping back while a loaded page settles.

- [#873](https://github.com/qlan-ro/mainframe/pull/873) [`c1fa157`](https://github.com/qlan-ro/mainframe/commit/c1fa157ece9e955824ba6d5d417f9e75570bc9f4) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Remember Claude transcript file membership across restarts, avoiding repeated header reads of unchanged sessions while detecting new, changed, replaced and deleted files.

- [#874](https://github.com/qlan-ro/mainframe/pull/874) [`de42046`](https://github.com/qlan-ro/mainframe/commit/de4204619f74d0b201ff741cb50cf609f745de63) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Display validated transcript tails after a restart without reconstructing full Claude or Codex history before the first paint.

- [#872](https://github.com/qlan-ro/mainframe/pull/872) [`1af004d`](https://github.com/qlan-ro/mainframe/commit/1af004daa70ecae6e681eccc1a29de64652eafea) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Reuse validated transcript snapshots when restoring chats after restart or idle offload, including checks for changed subagent history.

- Updated dependencies []:
  - @qlan-ro/mainframe-types@2.12.4


## 2.12.3


### Patch Changes

- [#867](https://github.com/qlan-ro/mainframe/pull/867) [`7435f8e`](https://github.com/qlan-ro/mainframe/commit/7435f8e6c496dd93374754be13f064cf376b140e) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Bound the initial transcript and earlier pages by encoded items as well as message containers, so large tool and subagent turns load progressively. Preserve parent task cards, reconnect state and find navigation within partially loaded turns.


### Patch Changes

- [#867](https://github.com/qlan-ro/mainframe/pull/867) [`7435f8e`](https://github.com/qlan-ro/mainframe/commit/7435f8e6c496dd93374754be13f064cf376b140e) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Bound the initial transcript and earlier pages by encoded items as well as message containers, so large tool and subagent turns load progressively. Preserve parent task cards, reconnect state and find navigation within partially loaded turns.

- [#866](https://github.com/qlan-ro/mainframe/pull/866) [`b1cc1ba`](https://github.com/qlan-ro/mainframe/commit/b1cc1ba06743a31d7a5567aa0ab09339d0c2d7ee) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Show chat transcripts after history and pending permissions are restored, while metadata discovery, worktree bookkeeping and session startup continue in the background. Keep late warmup work from reactivating closed chats.

- Updated dependencies [[`7435f8e`](https://github.com/qlan-ro/mainframe/commit/7435f8e6c496dd93374754be13f064cf376b140e)]:
  - @qlan-ro/mainframe-types@2.12.3


## 2.12.2


### Patch Changes

- [#864](https://github.com/qlan-ro/mainframe/pull/864) [`02a46d9`](https://github.com/qlan-ro/mainframe/commit/02a46d9a23f1535dae0a983f1c54f76b0e676a86) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Load tool-result images when they become visible instead of embedding every image in transcript replay. Preserve gallery access to original images, cache fetched pixels, and allow failed image loads to retry. Reduce Claude session warmup allocations by skipping message payloads while scanning plan and skill metadata.


### Patch Changes

- [#864](https://github.com/qlan-ro/mainframe/pull/864) [`02a46d9`](https://github.com/qlan-ro/mainframe/commit/02a46d9a23f1535dae0a983f1c54f76b0e676a86) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Load tool-result images when they become visible instead of embedding every image in transcript replay. Preserve gallery access to original images, cache fetched pixels, and allow failed image loads to retry. Reduce Claude session warmup allocations by skipping message payloads while scanning plan and skill metadata.

- Updated dependencies [[`02a46d9`](https://github.com/qlan-ro/mainframe/commit/02a46d9a23f1535dae0a983f1c54f76b0e676a86)]:
  - @qlan-ro/mainframe-types@2.12.2


## 2.12.1


### Patch Changes

- [#855](https://github.com/qlan-ro/mainframe/pull/855) [`fda17d7`](https://github.com/qlan-ro/mainframe/commit/fda17d782c50fd058e80dab9a5f2f01ac6f8b18c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add opt-in transcript windows, older-history pages and full-transcript prose search to the daemon facade. Existing clients keep full replays until they opt in.


### Patch Changes

- [#853](https://github.com/qlan-ro/mainframe/pull/853) [`3d14767`](https://github.com/qlan-ro/mainframe/commit/3d14767ea72127e3dee26eb74c0a7d48c4b8ae41) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The desktop UI now builds with the React Compiler, which memoizes components and hooks automatically so fewer of them re-render on each update. Relative times ("5m") in the session list, automation runs, archived sessions, webhook deliveries and GitHub sync now keep counting while the view sits idle.

- [#852](https://github.com/qlan-ro/mainframe/pull/852) [`eb3df82`](https://github.com/qlan-ro/mainframe/commit/eb3df82b5a00efc93a695e0ec39ee366c814124b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The app shell does less work while a chat streams. The title bar, rail, sidebar and dialog hosts no longer re-render on every streamed chunk or background chat update. A chat whose only change is cost or tokens no longer re-renders the session list. In compact mode, a streamed chunk now re-renders only the turn being written instead of every message above it.

- [#859](https://github.com/qlan-ro/mainframe/pull/859) [`38e20a9`](https://github.com/qlan-ro/mainframe/commit/38e20a97b30b1a8bd41b33cfac116695f82d1dcb) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The usage capsule fills the title bar over the open sidebar and names each limit in full ("Claude · Weekly Fable") in place of the provider dot and the 5h/wk tag; a name that doesn't fit fades out at its end.

- [#856](https://github.com/qlan-ro/mainframe/pull/856) [`23991c6`](https://github.com/qlan-ro/mainframe/commit/23991c61d32b05a62b9865d8031ef963f545467b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Open long chats at the newest messages and load earlier history on demand. Find searches the whole chat, and stepping to an older match loads through to it in one request.

- [#857](https://github.com/qlan-ro/mainframe/pull/857) [`257f7a0`](https://github.com/qlan-ro/mainframe/commit/257f7a01049ba757eb9b040d3df8c987c6719b32) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Virtualize long transcripts with lightweight rows during fast scrolling. Retain reading position, find navigation, selection and expanded tool output, reuse unchanged warm history projections, and keep virtual rows safe during draft replacement.

- Updated dependencies [[`fda17d7`](https://github.com/qlan-ro/mainframe/commit/fda17d782c50fd058e80dab9a5f2f01ac6f8b18c)]:
  - @qlan-ro/mainframe-types@2.12.1


## 2.12.0


### Minor Changes

- [#850](https://github.com/qlan-ro/mainframe/pull/850) [`e35d109`](https://github.com/qlan-ro/mainframe/commit/e35d109ed9b9f46df6e105ca37eb6f5a2b96d859) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The transcript column can now be resized: hover either edge of the conversation and drag. The width is remembered across sessions, and double-clicking an edge returns it to the default 680px. Vertical scrollbars across the app now sit a few pixels in from the edge, so the transcript's no longer touches the session panel's border.

- [#847](https://github.com/qlan-ro/mainframe/pull/847) [`851d617`](https://github.com/qlan-ro/mainframe/commit/851d61787f5fb6915328e8f8a538bf28bc5c953a) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Plan usage moves from the sidebar footer to a capsule beside the traffic lights. It cycles through every Claude and Codex limit every 4 seconds, pins a limit at 75% or more in warning (90% or more in destructive), and opens every limit at once on hover or click.

### Patch Changes

- Updated dependencies []:
  - @qlan-ro/mainframe-types@2.12.0


## 2.11.1


### Patch Changes

- [#845](https://github.com/qlan-ro/mainframe/pull/845) [`9255a1a`](https://github.com/qlan-ro/mainframe/commit/9255a1a409e02822a50a5f96d7d411a9ac02efc6) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Show a sent message's image thumbnails and file attachments immediately, including while the message is queued, instead of after the agent confirms or dequeues it. Hide the assistant message time until the agent has produced something.

- Updated dependencies []:
  - @qlan-ro/mainframe-types@2.11.1


## 2.11.0


### Minor Changes

- [#842](https://github.com/qlan-ro/mainframe/pull/842) [`fbde27f`](https://github.com/qlan-ro/mainframe/commit/fbde27ff17d90cabf83e495439027663bf3755aa) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add a Reveal in Finder button to every file preview tab, including files outside the project. HTML files now open with a Preview/Source toggle and an Open in browser button. The PDF and unsupported-file "Open externally" buttons now open the file in its default app.

- [#841](https://github.com/qlan-ro/mainframe/pull/841) [`6395e48`](https://github.com/qlan-ro/mainframe/commit/6395e487e0276f1a03586a7d55a43aaedae83575) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Settings → Providers now shows the installed and latest version of the Claude Code and Codex CLIs, and can update them in place. Mainframe works out how each CLI was installed (Homebrew, npm, pnpm, Bun, or Claude Code's native installer) and runs the matching upgrade on the daemon host, showing its output as it goes. When the install method is unknown, or the update fails on permissions, it shows the command to run in a terminal. After an update the provider's model list refreshes without restarting Mainframe; running sessions keep the previous version until they restart. Available updates also show on the update button in the left rail, next to Mainframe's own: it lists every pending update and can start each one, and a dot next to each provider in Settings marks which have one. Version checks run in the background every few hours and stay quiet when offline.


### Minor Changes

- [#842](https://github.com/qlan-ro/mainframe/pull/842) [`fbde27f`](https://github.com/qlan-ro/mainframe/commit/fbde27ff17d90cabf83e495439027663bf3755aa) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add a Reveal in Finder button to every file preview tab, including files outside the project. HTML files now open with a Preview/Source toggle and an Open in browser button. The PDF and unsupported-file "Open externally" buttons now open the file in its default app.

- [#841](https://github.com/qlan-ro/mainframe/pull/841) [`6395e48`](https://github.com/qlan-ro/mainframe/commit/6395e487e0276f1a03586a7d55a43aaedae83575) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Settings → Providers now shows the installed and latest version of the Claude Code and Codex CLIs, and can update them in place. Mainframe works out how each CLI was installed (Homebrew, npm, pnpm, Bun, or Claude Code's native installer) and runs the matching upgrade on the daemon host, showing its output as it goes. When the install method is unknown, or the update fails on permissions, it shows the command to run in a terminal. After an update the provider's model list refreshes without restarting Mainframe; running sessions keep the previous version until they restart. Available updates also show on the update button in the left rail, next to Mainframe's own: it lists every pending update and can start each one, and a dot next to each provider in Settings marks which have one. Version checks run in the background every few hours and stay quiet when offline.

- [#836](https://github.com/qlan-ro/mainframe/pull/836) [`6e736ce`](https://github.com/qlan-ro/mainframe/commit/6e736cea8ec49dae48165d28e43b6c2cf5368cc2) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Show the session's worktree in the Session panel: the worktree directory name, or "Main checkout" when the session runs in the project itself. The row replaces the branch row's `wt` badge.

### Patch Changes

- [#829](https://github.com/qlan-ro/mainframe/pull/829) [`4a49009`](https://github.com/qlan-ro/mainframe/commit/4a490092925d9561d02a47c5bda98d920b989d9b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Prefer file name matches over folder path matches in the `@` mention picker. Offer referenceable chats across projects and providers with source labels.

- [#827](https://github.com/qlan-ro/mainframe/pull/827) [`0d32eae`](https://github.com/qlan-ro/mainframe/commit/0d32eaea63eb1253277fb428157edf4a39238ddc) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The Tasks board now opens sorted by number, newest first.

- [#838](https://github.com/qlan-ro/mainframe/pull/838) [`6fd747a`](https://github.com/qlan-ro/mainframe/commit/6fd747a3edd87cee26c86c3df10ddca9bb1b9034) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix files and folders whose names contain spaces. They now show in the Changes panel without quotes, open their diffs, stage and commit, and count their lines. The `@` picker can insert and browse them, writing `@"path with spaces"`. Go-to-definition and references work in projects whose path contains a space.

- [#839](https://github.com/qlan-ro/mainframe/pull/839) [`3370b36`](https://github.com/qlan-ro/mainframe/commit/3370b365fd304daacb919fd928a7e68e770cdf82) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix the Review panel's change scopes. Branch now diffs each file against the branch's merge base instead of HEAD, so changes already committed on the branch show up, and renamed files read their original from the old path. Session now lists every file the session wrote or edited, committed or not, marked added, modified or deleted, and diffs each one from the session's own edits. When later work stops those edits from replaying, the diff compares the file with the last commit before the session started and says so. Switching scopes no longer opens the previous scope's first file. Uncommitted now lists new files inside new directories. Scopes that report no line counts no longer show `+0 −0`.

- [#833](https://github.com/qlan-ro/mainframe/pull/833) [`6fc4cb8`](https://github.com/qlan-ro/mainframe/commit/6fc4cb87e4932f24af6cca14a5bb1f4be1d22da6) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Let a text selection start on a link or file reference in chat messages without opening it, keep link text in copied selections, and keep code-block headers out of them.

- [#837](https://github.com/qlan-ro/mainframe/pull/837) [`9e18ed7`](https://github.com/qlan-ro/mainframe/commit/9e18ed736dd3bcb29abe6f099cf7c4661ca41245) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Keep following the latest response after sending a message when WebKit reports a layout scroll late, and return to the bottom when switching back to a chat you had scrolled up in.

- [#835](https://github.com/qlan-ro/mainframe/pull/835) [`04d1f18`](https://github.com/qlan-ro/mainframe/commit/04d1f18ef1d3b99d12e3d1d0a1f2fbfcf8b79ed8) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Let the editor's Markdown preview use the full pane width instead of a centered 720px column.

- Updated dependencies [[`fbde27f`](https://github.com/qlan-ro/mainframe/commit/fbde27ff17d90cabf83e495439027663bf3755aa), [`6395e48`](https://github.com/qlan-ro/mainframe/commit/6395e487e0276f1a03586a7d55a43aaedae83575)]:
  - @qlan-ro/mainframe-types@2.11.0


## 2.10.0


### Minor Changes

- [#821](https://github.com/qlan-ro/mainframe/pull/821) [`1bec111`](https://github.com/qlan-ro/mainframe/commit/1bec11112ff7d373974a5571797f5a5fca5b73c1) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Show running, waiting, and earlier Activity with source links, task details, and delegated task controls.

### Patch Changes

- [#824](https://github.com/qlan-ro/mainframe/pull/824) [`cdde79a`](https://github.com/qlan-ro/mainframe/commit/cdde79a21b6b7e5e4cab0d1804e644bb3adb4ef7) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Preserve reading position when expanding transcript details, keep bottom-following through viewport and composer resizing, and avoid idle scroll frames. Keep long compact chats at the bottom after switching and preserve reading position while a viewport is hidden. Preserve visible text during width changes and avoid WebKit scroll resets from viewport containment. Stabilize Markdown table columns while responses stream.

- [#825](https://github.com/qlan-ro/mainframe/pull/825) [`1ac8410`](https://github.com/qlan-ro/mainframe/commit/1ac84108714aec8f416af38d728e65bca5269939) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Always nest a fork under its parent in the sessions sidebar. A fork and its parent now share a group, and an active fork lifts its parent into Today instead of being listed apart from it. Only a pinned fork of an unpinned parent is still listed separately.

- [#823](https://github.com/qlan-ro/mainframe/pull/823) [`801c1fc`](https://github.com/qlan-ro/mainframe/commit/801c1fc1bb3179df4dcf97a2bdbce19d9eaceb02) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Show Fork beside Copy and Export on completed assistant turns in compact and verbose transcripts, and hide it during active turns.

- Updated dependencies []:
  - @qlan-ro/mainframe-types@2.10.0


## 2.9.0


### Minor Changes

- [#818](https://github.com/qlan-ro/mainframe/pull/818) [`5466ea6`](https://github.com/qlan-ro/mainframe/commit/5466ea6bcb38c809983aa3d3a44ee7a6ee377d1b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Open native subagent transcripts beside their parent chat and make delegated task chats read-only while preserving approval gates.

### Patch Changes

- [#819](https://github.com/qlan-ro/mainframe/pull/819) [`8d026ac`](https://github.com/qlan-ro/mainframe/commit/8d026ac714f54b99072b2b4b16b64859afa5dc6e) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Switching providers in an unsent chat now selects the new provider's default model, so a task started from the board no longer carries a Claude model into Codex.

- [#784](https://github.com/qlan-ro/mainframe/pull/784) [`4f0046b`](https://github.com/qlan-ro/mainframe/commit/4f0046b62124b8b859a3f06623d6eb76ca72dc3a) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The delegated task card's ↗ button now opens the task's chat beside the parent in a split instead of replacing it. The parent stays visible; clicking again when the task chat is already in the split just focuses it, and an archived task is still restored before opening.

- [#786](https://github.com/qlan-ro/mainframe/pull/786) [`d3e4516`](https://github.com/qlan-ro/mainframe/commit/d3e4516eeebefcb98b82fbec3efd1375ee6b5743) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Asking an agent to "spawn a Codex agent" or "ask Claude to" do something now starts a Mainframe task you can see, instead of a Claude Code plugin's hidden subagent. Delegated task results and other messages from agents now show as full-width cards on the left, like assistant replies, not on the right like your own messages. Their headers show the chat's title instead of a raw chat id. A delegated task's "Delegated by" link no longer reads "Untitled session" for a parent chat started in the same app session.

- [#820](https://github.com/qlan-ro/mainframe/pull/820) [`6e0f573`](https://github.com/qlan-ro/mainframe/commit/6e0f5731bf4d349ce3d50736104dd2aef9dbb092) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Delegated tasks now appear in the parent chat's Activity panel with their current status and a link to the child chat. The parent session stays marked as working while a delegated task runs, including after the parent's own turn ends.

- [#815](https://github.com/qlan-ro/mainframe/pull/815) [`1fb8e87`](https://github.com/qlan-ro/mainframe/commit/1fb8e87fe1a32fa899b944aa6c0351c4de53f180) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Use a right-facing Lucide Split icon for thread fork actions and lineage markers. Move "Fork from here" from user messages to assistant turns so a fork keeps the selected answer and opens with an empty composer. Move the chat/workspace toggles to the title bar's right edge and the side chat action beside the chat header's session panel button.

- Updated dependencies []:
  - @qlan-ro/mainframe-types@2.9.0


## 2.8.0


### Minor Changes

- [#772](https://github.com/qlan-ro/mainframe/pull/772) [`1bea6f0`](https://github.com/qlan-ro/mainframe/commit/1bea6f060be230257a163787e290a98c34e59f8c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fork a chat from any sent user message. Hover the message and choose "Fork from here": a new chat opens beside the parent with the conversation up to that message, and the message's text waits unsent in its composer. The parent is untouched, and a turn still running in the parent doesn't block the fork. Files are not rolled back. The button is disabled, with the reason, on a chat's first message and wherever the whole-chat Fork can't run.

- [#772](https://github.com/qlan-ro/mainframe/pull/772) [`1bea6f0`](https://github.com/qlan-ro/mainframe/commit/1bea6f060be230257a163787e290a98c34e59f8c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Agents can now see and drive other Mainframe chats. Every Claude and Codex chat gets a `mainframe` MCP server with tools to list, read, and wait on chats, launch new ones, send or steer messages, interrupt a turn, and delegate a task to a child chat whose result comes back as a message once the parent is idle. Stopping a chat also stops the work it delegated. Messages another agent wrote now appear as cards naming the sending chat instead of as your own messages.

- [#772](https://github.com/qlan-ro/mainframe/pull/772) [`1bea6f0`](https://github.com/qlan-ro/mainframe/commit/1bea6f060be230257a163787e290a98c34e59f8c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A chat an agent started names the chat that started it in its hover card, and a chat with delegated tasks shows a chip in its header listing them with live status. The `delegate_task` tool call renders as a card with the child chat's title, status, and an open link. Messages another agent queued for a busy chat appear above the composer until delivered, and each can be cancelled.

- [#772](https://github.com/qlan-ro/mainframe/pull/772) [`1bea6f0`](https://github.com/qlan-ro/mainframe/commit/1bea6f060be230257a163787e290a98c34e59f8c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A chat an agent delegated a task to now lives inside its parent's `delegate_task` card instead of the sidebar. Expanding the card shows the task chat's latest messages as they stream, with a link to open the full chat. When the task needs your permission or an answer, the card opens itself and you answer right there; the parent shows as waiting while any task below it does, and the push notification opens the parent. Task chats no longer appear in the sidebar, the archived list, or search, except one whose parent was deleted.

- [#772](https://github.com/qlan-ro/mainframe/pull/772) [`1bea6f0`](https://github.com/qlan-ro/mainframe/commit/1bea6f060be230257a163787e290a98c34e59f8c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Switch a chat between Claude and Codex without starting a new chat. After the first message, the provider tabs in the model menu show each provider's models; picking one asks to continue the chat there. The new provider gets a budgeted, verbatim selection of the chat's history with your next message, and going back to a provider that already ran in the chat resumes its earlier session with what happened since. A divider marks each switch in the thread. Switching is unavailable while a turn runs, while messages are queued, while background work is running, and in temporary or side chats; the tabs say why.


### Minor Changes

- [#772](https://github.com/qlan-ro/mainframe/pull/772) [`1bea6f0`](https://github.com/qlan-ro/mainframe/commit/1bea6f060be230257a163787e290a98c34e59f8c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fork a chat from any sent user message. Hover the message and choose "Fork from here": a new chat opens beside the parent with the conversation up to that message, and the message's text waits unsent in its composer. The parent is untouched, and a turn still running in the parent doesn't block the fork. Files are not rolled back. The button is disabled, with the reason, on a chat's first message and wherever the whole-chat Fork can't run.

- [#772](https://github.com/qlan-ro/mainframe/pull/772) [`1bea6f0`](https://github.com/qlan-ro/mainframe/commit/1bea6f060be230257a163787e290a98c34e59f8c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Agents can now see and drive other Mainframe chats. Every Claude and Codex chat gets a `mainframe` MCP server with tools to list, read, and wait on chats, launch new ones, send or steer messages, interrupt a turn, and delegate a task to a child chat whose result comes back as a message once the parent is idle. Stopping a chat also stops the work it delegated. Messages another agent wrote now appear as cards naming the sending chat instead of as your own messages.

- [#772](https://github.com/qlan-ro/mainframe/pull/772) [`1bea6f0`](https://github.com/qlan-ro/mainframe/commit/1bea6f060be230257a163787e290a98c34e59f8c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A chat an agent started names the chat that started it in its hover card, and a chat with delegated tasks shows a chip in its header listing them with live status. The `delegate_task` tool call renders as a card with the child chat's title, status, and an open link. Messages another agent queued for a busy chat appear above the composer until delivered, and each can be cancelled.

- [#772](https://github.com/qlan-ro/mainframe/pull/772) [`1bea6f0`](https://github.com/qlan-ro/mainframe/commit/1bea6f060be230257a163787e290a98c34e59f8c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A chat an agent delegated a task to now lives inside its parent's `delegate_task` card instead of the sidebar. Expanding the card shows the task chat's latest messages as they stream, with a link to open the full chat. When the task needs your permission or an answer, the card opens itself and you answer right there; the parent shows as waiting while any task below it does, and the push notification opens the parent. Task chats no longer appear in the sidebar, the archived list, or search, except one whose parent was deleted.

- [#772](https://github.com/qlan-ro/mainframe/pull/772) [`1bea6f0`](https://github.com/qlan-ro/mainframe/commit/1bea6f060be230257a163787e290a98c34e59f8c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Switch a chat between Claude and Codex without starting a new chat. After the first message, the provider tabs in the model menu show each provider's models; picking one asks to continue the chat there. The new provider gets a budgeted, verbatim selection of the chat's history with your next message, and going back to a provider that already ran in the chat resumes its earlier session with what happened since. A divider marks each switch in the thread. Switching is unavailable while a turn runs, while messages are queued, while background work is running, and in temporary or side chats; the tabs say why.

### Patch Changes

- [#772](https://github.com/qlan-ro/mainframe/pull/772) [`1bea6f0`](https://github.com/qlan-ro/mainframe/commit/1bea6f060be230257a163787e290a98c34e59f8c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - "Fork from here" works in chats that switched providers: it forks from messages in the latest provider's part of the chat, and earlier messages say why they can't. A fork of a switched chat shows the earlier providers' messages read-only and continues the latest one. A fork that switches provider before its first message hands the parent's history to the new provider. Moving a switched chat into a worktree takes every Claude session it ran along, and tool calls from every provider in the chat fold the same way.

- Updated dependencies [[`1bea6f0`](https://github.com/qlan-ro/mainframe/commit/1bea6f060be230257a163787e290a98c34e59f8c), [`1bea6f0`](https://github.com/qlan-ro/mainframe/commit/1bea6f060be230257a163787e290a98c34e59f8c), [`1bea6f0`](https://github.com/qlan-ro/mainframe/commit/1bea6f060be230257a163787e290a98c34e59f8c), [`1bea6f0`](https://github.com/qlan-ro/mainframe/commit/1bea6f060be230257a163787e290a98c34e59f8c), [`1bea6f0`](https://github.com/qlan-ro/mainframe/commit/1bea6f060be230257a163787e290a98c34e59f8c)]:
  - @qlan-ro/mainframe-types@2.8.0


## 2.7.2


### Patch Changes

- [#781](https://github.com/qlan-ro/mainframe/pull/781) [`e555846`](https://github.com/qlan-ro/mainframe/commit/e555846e431243b6c0739efbdc964847d75a26be) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Stop is back in the composer's send slot while a turn runs. After you click it, the button shows a disabled spinner and the status line reads "Stopping" until the turn ends.

- [#780](https://github.com/qlan-ro/mainframe/pull/780) [`068b588`](https://github.com/qlan-ro/mainframe/commit/068b58865965328d92eb6c2ad1a875c95dfc3705) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The find-in-chat bar (Cmd+F) closes when you switch sessions or start a new one, instead of staying open with the old search.

- [#779](https://github.com/qlan-ro/mainframe/pull/779) [`2e36c0d`](https://github.com/qlan-ro/mainframe/commit/2e36c0d3b5c0837a05b62c8d59d5481377ab8572) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A new chat no longer opens on "Couldn't load this chat" when its first history replay is interrupted by the switch from the draft to the saved chat.

- [#778](https://github.com/qlan-ro/mainframe/pull/778) [`372508d`](https://github.com/qlan-ro/mainframe/commit/372508d4a318ca52c1a51b4c054ab38c9ecde4e3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The project scope strip orders its avatars most recently used first, by each project's latest session activity; in-scope projects still lead.

- [#774](https://github.com/qlan-ro/mainframe/pull/774) [`af59284`](https://github.com/qlan-ro/mainframe/commit/af592849b2f5b6ef7a29210f934ef344086f74df) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Workflow phase rows show the combined time of the phase's agents, labelled "agent time", and an agent's tooltip shows its CLI-reported token count.

- Updated dependencies []:
  - @qlan-ro/mainframe-types@2.7.2


## 2.7.1


### Patch Changes

- [#769](https://github.com/qlan-ro/mainframe/pull/769) [`640c3be`](https://github.com/qlan-ro/mainframe/commit/640c3becdb0422f353981fc307fc90f9a21112b0) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Show a running tool on its activity group's header: while any tool in a compact group is still running, the header shows that tool's label with a spinner instead of a finished summary and a check. Expanded groups now indent their rows under a rail, so the header no longer looks like one of its own rows. Generic command rows drop the "Running"/"Ran" prefix, since the status icon already shows whether the command is running or done.

- Updated dependencies []:
  - @qlan-ro/mainframe-types@2.7.1


## 2.7.0


### Minor Changes

- [#766](https://github.com/qlan-ro/mainframe/pull/766) [`976d347`](https://github.com/qlan-ro/mainframe/commit/976d347c0745f88b8f7a6daefc7f57acba52bebc) Thanks [@doruchiulan](https://github.com/doruchiulan)! - New shell: title bar, nav rail, content card; docked session panel; sidebar Tasks and Automations views

### Patch Changes

- Updated dependencies []:
  - @qlan-ro/mainframe-types@2.7.0


## 2.6.2


### Patch Changes

- [#764](https://github.com/qlan-ro/mainframe/pull/764) [`f50f0d4`](https://github.com/qlan-ro/mainframe/commit/f50f0d40cb8ec3fffffb167468df85744a885c99) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Keep compact activity visible between tool calls, allow completed work with failed tools to collapse, and show compact nested details.

- [#762](https://github.com/qlan-ro/mainframe/pull/762) [`b9db838`](https://github.com/qlan-ro/mainframe/commit/b9db838926ebc3a2c63382db60cedbedef63f9f3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Send chat replays compressed: a client that opts in receives a `session/resume` replay as a few zlib-deflated batches instead of one frame per item, which cuts the bytes on the wire five to ten times for a remote or tunnelled daemon. The desktop client opts in; other clients keep the plain replay.

- [#763](https://github.com/qlan-ro/mainframe/pull/763) [`59df276`](https://github.com/qlan-ro/mainframe/commit/59df27603b5bbdd4c4ead3ca58c78a5ea73c32ff) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Open a cold chat without re-parsing its transcript: the daemon now keeps a per-chat snapshot of the parsed history under `<data_dir>/cache/history`, fingerprinted by the transcript files' size and mtime, and serves a cold open from it when the transcript has not changed. A changed transcript, a missing file, or a corrupt snapshot falls back to the normal parse.

- [#762](https://github.com/qlan-ro/mainframe/pull/762) [`b9db838`](https://github.com/qlan-ro/mainframe/commit/b9db838926ebc3a2c63382db60cedbedef63f9f3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Open long chats with far less data: a full `session/resume` replay now sends tool results older than the newest twenty messages as short previews that expand on demand (the desktop client opts in; other clients keep full results), and the full-result route now reads Codex rollouts too, so expanding a truncated Codex result works.

- [#761](https://github.com/qlan-ro/mainframe/pull/761) [`9932c25`](https://github.com/qlan-ro/mainframe/commit/9932c25e2fad32d128acc64d8179939401e072f3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Make the chat transcript responsive again: a streamed chunk now re-renders only the message it touched instead of every text part and tool card in the transcript, transcript-only updates no longer re-render the composer, gates and session panel, and a long chat mounts its newest messages first and reveals the rest in deferred batches instead of blocking until the whole history has rendered.

- Updated dependencies []:
  - @qlan-ro/mainframe-types@2.6.2


## 2.6.1


### Patch Changes

- [#759](https://github.com/qlan-ro/mainframe/pull/759) [`2f933a8`](https://github.com/qlan-ro/mainframe/commit/2f933a8ecabfa64cd13e27d5d946dcde241330b2) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix new chats showing no transcript at all. A session resume that read the display snapshot before the chat's first prompt seeded the incremental display projector with empty history; every message appended afterward was then silently skipped instead of being folded into the chat, so the daemon never sent any transcript items.

- Updated dependencies []:
  - @qlan-ro/mainframe-types@2.6.1


## 2.6.0


### Minor Changes

- [#751](https://github.com/qlan-ro/mainframe/pull/751) [`d1b5d72`](https://github.com/qlan-ro/mainframe/commit/d1b5d721f19eab8f0e8356d6b75b749984d672cc) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Resuming a chat after a reconnect now recovers changes to messages the client already held — a late turn-duration update, an edited item, or a deletion — instead of only items created after the last one it saw. The client negotiates this with the daemon automatically; older daemons keep working exactly as before.

- [#743](https://github.com/qlan-ro/mainframe/pull/743) [`4be487f`](https://github.com/qlan-ro/mainframe/commit/4be487f95e41ab0d59d9d890461626f2289016b8) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add optional daemon-observed start and completion timestamps for individual tool calls, including nested calls. ACP and native chat tool parts preserve those values across reconnects while the session cache is retained. Empty successful results, failures, and observed cancellation close timing without requiring output text.

  Daemon-only timing is lost after cache release, eviction, or restart unless trustworthy timestamps are present in loaded history. Legacy history remains untimed. Codex Bash currently reports tool use at completion, so its observed interval can be near zero and does not measure command execution duration.

### Patch Changes

- [#748](https://github.com/qlan-ro/mainframe/pull/748) [`88d633c`](https://github.com/qlan-ro/mainframe/commit/88d633cbb33e20b8da9a4d84dd8cff8c7b3d79f3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix two paragraphs running together with no blank line when a hidden tool call (Claude's TodoWrite, AskUserQuestion, ...) separated them — the hidden call is still never shown, but the text on either side now keeps its paragraph break.

- [#735](https://github.com/qlan-ro/mainframe/pull/735) [`54a31fb`](https://github.com/qlan-ro/mainframe/commit/54a31fbbcdfdf26c78a377f1830affdf6cb416da) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix long chats (over 2000 messages) re-rendering old turns at the bottom of the transcript, showing raw tool-use ids as tool names, and reloading the whole history on every new message. Live replies now animate only the text that is actually streaming, and the final snippet no longer pops in at the end of a turn.

- [#742](https://github.com/qlan-ro/mainframe/pull/742) [`4f82774`](https://github.com/qlan-ro/mainframe/commit/4f82774d99c10f583ba28c44ccf73af116e0ca76) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Preserve Codex command actions and reported execution duration through live messages, restored history, and UI tool metadata.

- [#754](https://github.com/qlan-ro/mainframe/pull/754) [`08590a2`](https://github.com/qlan-ro/mainframe/commit/08590a2fc9125678f34b52a023ab798795c5e01b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Keep completed answers settled when a new turn starts on daemons that advertise authoritative item streaming. Preserve the running fallback for older daemons.

  Group routine activity in Compact transcripts and fold provider-identified work when an eligible final answer arrives. Keep final text stable, native actions and protected controls available, and expand work on cancellation, failure or invalid metadata. Codex can fold during final-answer streaming; Claude requires confirmed success. History without reliable provider metadata remains visible.


### Minor Changes

- [#746](https://github.com/qlan-ro/mainframe/pull/746) [`e6af2bf`](https://github.com/qlan-ro/mainframe/commit/e6af2bfa381750702f750605c95f3d4dbbbb44eb) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add a Compact transcript option in Appearance settings, with grouped tool summaries and expandable details. Verbose remains the default.

- [#732](https://github.com/qlan-ro/mainframe/pull/732) [`f60b797`](https://github.com/qlan-ro/mainframe/commit/f60b797c0130dde91c15b673089e219120c137c3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Forking a chat now opens the fork in a split and focuses it, the same pair ⌘-click opens: beside its parent when the parent is on screen, otherwise beside the chat you're looking at. In a window too narrow for a split, the fork opens on its own until the window widens.

- [#751](https://github.com/qlan-ro/mainframe/pull/751) [`d1b5d72`](https://github.com/qlan-ro/mainframe/commit/d1b5d721f19eab8f0e8356d6b75b749984d672cc) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Resuming a chat after a reconnect now recovers changes to messages the client already held — a late turn-duration update, an edited item, or a deletion — instead of only items created after the last one it saw. The client negotiates this with the daemon automatically; older daemons keep working exactly as before.

- [#754](https://github.com/qlan-ro/mainframe/pull/754) [`08590a2`](https://github.com/qlan-ro/mainframe/commit/08590a2fc9125678f34b52a023ab798795c5e01b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Keep completed answers settled when a new turn starts on daemons that advertise authoritative item streaming. Preserve the running fallback for older daemons.

  Group routine activity in Compact transcripts and fold provider-identified work when an eligible final answer arrives. Keep final text stable, native actions and protected controls available, and expand work on cancellation, failure or invalid metadata. Codex can fold during final-answer streaming; Claude requires confirmed success. History without reliable provider metadata remains visible.

- [#731](https://github.com/qlan-ro/mainframe/pull/731) [`0ea3eb8`](https://github.com/qlan-ro/mainframe/commit/0ea3eb85d956abb2e126561970ee54337a8f918e) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Side chats now open beside their parent chat, with a draggable divider to resize them, and each chat keeps its own session rail, as in split view. In a narrow window or a split view the side chat still docks below its parent.

- [#743](https://github.com/qlan-ro/mainframe/pull/743) [`4be487f`](https://github.com/qlan-ro/mainframe/commit/4be487f95e41ab0d59d9d890461626f2289016b8) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add optional daemon-observed start and completion timestamps for individual tool calls, including nested calls. ACP and native chat tool parts preserve those values across reconnects while the session cache is retained. Empty successful results, failures, and observed cancellation close timing without requiring output text.

  Daemon-only timing is lost after cache release, eviction, or restart unless trustworthy timestamps are present in loaded history. Legacy history remains untimed. Codex Bash currently reports tool use at completion, so its observed interval can be near zero and does not measure command execution duration.

### Patch Changes

- [#740](https://github.com/qlan-ro/mainframe/pull/740) [`e128085`](https://github.com/qlan-ro/mainframe/commit/e12808556ac959912fa162bf0382a1be3db49947) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Make task editors and Quick Task resizable, and cap long descriptions with internal scrolling.

- [#754](https://github.com/qlan-ro/mainframe/pull/754) [`08590a2`](https://github.com/qlan-ro/mainframe/commit/08590a2fc9125678f34b52a023ab798795c5e01b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Codex replies now stream into the transcript as the agent writes them, instead of appearing all at once when the reply finishes. The final text still lands once, under the same message, with no duplication.

- [#741](https://github.com/qlan-ro/mainframe/pull/741) [`3aef705`](https://github.com/qlan-ro/mainframe/commit/3aef70599f909b529eae5394287e4dda1a047fef) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Delay file explorer path hints by 500ms and keep them from intercepting clicks on nearby rows.

- [#737](https://github.com/qlan-ro/mainframe/pull/737) [`f6cf803`](https://github.com/qlan-ro/mainframe/commit/f6cf803d2aa8e5213042af7d4352e4c0168c0113) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Prevent first-send session creation from being mistaken for draft abandonment when thread identity changes before draft configuration clears.

- [#748](https://github.com/qlan-ro/mainframe/pull/748) [`88d633c`](https://github.com/qlan-ro/mainframe/commit/88d633cbb33e20b8da9a4d84dd8cff8c7b3d79f3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix two paragraphs running together with no blank line when a hidden tool call (Claude's TodoWrite, AskUserQuestion, ...) separated them — the hidden call is still never shown, but the text on either side now keeps its paragraph break.

- [#735](https://github.com/qlan-ro/mainframe/pull/735) [`54a31fb`](https://github.com/qlan-ro/mainframe/commit/54a31fbbcdfdf26c78a377f1830affdf6cb416da) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix long chats (over 2000 messages) re-rendering old turns at the bottom of the transcript, showing raw tool-use ids as tool names, and reloading the whole history on every new message. Live replies now animate only the text that is actually streaming, and the final snippet no longer pops in at the end of a turn.

- [#742](https://github.com/qlan-ro/mainframe/pull/742) [`4f82774`](https://github.com/qlan-ro/mainframe/commit/4f82774d99c10f583ba28c44ccf73af116e0ca76) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Preserve Codex command actions and reported execution duration through live messages, restored history, and UI tool metadata.

- [#744](https://github.com/qlan-ro/mainframe/pull/744) [`8145d30`](https://github.com/qlan-ro/mainframe/commit/8145d3051b656a7fe5df7bc3fcb02ba3052376f9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix New sometimes failing with "Couldn't open a new session" — New no longer fails when a just-sent session finishes saving at the same moment.

- [#745](https://github.com/qlan-ro/mainframe/pull/745) [`3831add`](https://github.com/qlan-ro/mainframe/commit/3831add8548e86b1872ecacff5f1527bde24b439) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Overlapping transcript reloads no longer interfere with each other.

- [#738](https://github.com/qlan-ro/mainframe/pull/738) [`8326219`](https://github.com/qlan-ro/mainframe/commit/83262198f29e426ccd408ca3f879371b001e8437) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Allow wide markdown tables to scroll horizontally within transcript messages.

- [#747](https://github.com/qlan-ro/mainframe/pull/747) [`e3730c8`](https://github.com/qlan-ro/mainframe/commit/e3730c8e51bffb0249938010d67f86ac0f3181d8) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix a resume (reconnect mid-stream) briefly dropping the in-flight reply's text until the next partial arrived. A `session/resume` snapshot now includes the same in-flight overlay and streaming attribution a live update would show at that moment, so the replayed text matches what was already on screen.

- [#739](https://github.com/qlan-ro/mainframe/pull/739) [`ba53b7b`](https://github.com/qlan-ro/mainframe/commit/ba53b7b4363ae48ff8c36d0e9adc4f7a3d0b9c7b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix losing a text selection in a streaming reply: the selected part now holds the text shown on screen, keeps it through the end of the turn, and continues forward instead of retyping when released.

- [#752](https://github.com/qlan-ro/mainframe/pull/752) [`488b79c`](https://github.com/qlan-ro/mainframe/commit/488b79cbcc31a0f1e29aff5210d4583baefe3a02) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Smooth live reasoning text in Verbose and Compact transcripts, while keeping completed history immediate and preserving the final text when streaming ends.

- Updated dependencies [[`88d633c`](https://github.com/qlan-ro/mainframe/commit/88d633cbb33e20b8da9a4d84dd8cff8c7b3d79f3), [`54a31fb`](https://github.com/qlan-ro/mainframe/commit/54a31fbbcdfdf26c78a377f1830affdf6cb416da), [`4f82774`](https://github.com/qlan-ro/mainframe/commit/4f82774d99c10f583ba28c44ccf73af116e0ca76), [`d1b5d72`](https://github.com/qlan-ro/mainframe/commit/d1b5d721f19eab8f0e8356d6b75b749984d672cc), [`08590a2`](https://github.com/qlan-ro/mainframe/commit/08590a2fc9125678f34b52a023ab798795c5e01b), [`4be487f`](https://github.com/qlan-ro/mainframe/commit/4be487f95e41ab0d59d9d890461626f2289016b8)]:
  - @qlan-ro/mainframe-types@2.6.0


## 2.5.1


### Patch Changes

- [#728](https://github.com/qlan-ro/mainframe/pull/728) [`d10242a`](https://github.com/qlan-ro/mainframe/commit/d10242ae502717bb504c292feaa3d13956b158a0) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Show resolved model names and known context sizes for saved model aliases in the picker, toolbar, and provider settings. Preserve Claude catalog aliases and their tuning controls, distinguish different context windows, and combine equivalent choices without changing the saved model ID.

- Updated dependencies []:
  - @qlan-ro/mainframe-types@2.5.1


## 2.5.0


### Minor Changes

- [#723](https://github.com/qlan-ro/mainframe/pull/723) [`42247b2`](https://github.com/qlan-ro/mainframe/commit/42247b286a41e12d8c0cbc988d0ed19e48fe1c0c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Codex chats can now fork through the same Fork menu item, REST route and `parentChatId` lineage [#343](https://github.com/qlan-ro/mainframe/issues/343) built for Claude ([#368](https://github.com/qlan-ro/mainframe/issues/368)). Forking calls the app-server's `thread/fork` RPC with the parent's thread id and its last completed turn, so the new chat inherits the parent's history up to the fork point while the parent's own thread and turns stay untouched; the new thread's `forkedFromId` records the lineage. The capability is version-gated on Codex CLI 0.143.0 or newer (the first release with `thread/fork`'s turn-level pinning) — on an older CLI the Fork menu item and the REST route's 422 both show a version-specific reason instead of the generic "isn't available" copy, and the adapter registry now recomputes capabilities after every refresh so the UI never gets stuck on a stale pre-refresh snapshot.

- [#726](https://github.com/qlan-ro/mainframe/pull/726) [`3b3f733`](https://github.com/qlan-ro/mainframe/commit/3b3f733836c9092148a7b095041c97d5d1839be4) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Adds the side-chat panel ([#344](https://github.com/qlan-ro/mainframe/issues/344)): a compact chat docked at the bottom of a parent's chat column (its zone in a split, or the single view), with its own header showing running/waiting status, collapse, and close. The composer offers model and permission controls but no adapter switch, worktree controls, or Temporary toggle, since a side chat's adapter is a one-time copy of its parent's. The panel shows a slim, parent-keyed notice — "Earlier context was not preserved" after a no-persistence restart, or "This provider keeps its own transcript for this chat" when the adapter resumes with history — never both, and never the full-size chat notice.

### Patch Changes

- [#725](https://github.com/qlan-ro/mainframe/pull/725) [`ca40380`](https://github.com/qlan-ro/mainframe/commit/ca40380a1ce06958d2ded441c0a6c3ece16b42e7) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Honor chat model choices, Mainframe provider settings, and configured CLI models in that order for Claude and Codex. Keep explicit choices across resume, resolve CLI inheritance before resuming, and show the CLI-reported model separately from the saved selection. Report rejected live switches without saving them, and preserve configured aliases or custom models missing from the catalog.

- [#722](https://github.com/qlan-ro/mainframe/pull/722) [`e81b98b`](https://github.com/qlan-ro/mainframe/commit/e81b98be207c5b713d1d0b7e7ee9e7b14852100f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix a Claude chat showing "Transcript deleted" after its agent called `EnterWorktree` or `ExitWorktree`. The CLI moves the session transcript into the new working directory's project folder, but the daemon only looked at the stored path and the path derived from the chat's own directory. It now also searches the other Claude project folders for the session, saves the path it finds, and re-checks the location right after either worktree tool completes, so the banner no longer appears and history, tool-output lookups and resume keep working.

- [#722](https://github.com/qlan-ro/mainframe/pull/722) [`e81b98b`](https://github.com/qlan-ro/mainframe/commit/e81b98be207c5b713d1d0b7e7ee9e7b14852100f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Stop the "switch to worktree" offer from showing a chat worktrees that other sessions created. The daemon rescanned git's worktree list after any shell command that mentioned "worktree" (including `git worktree list` or a `cd` into a worktree) and offered every worktree that was new since the chat's last scan. It now rescans only after `EnterWorktree` or a command that runs `git worktree add`.

- Updated dependencies []:
  - @qlan-ro/mainframe-types@2.5.0


## 2.4.0


### Minor Changes

- [#720](https://github.com/qlan-ro/mainframe/pull/720) [`d26d714`](https://github.com/qlan-ro/mainframe/commit/d26d71418066fbdec7e0bc68bdf9a5340036e1dd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A Claude chat idle past 2 hours is now released as one unit instead of just having its CLI process killed: the daemon also drops the chat's cached message graph and removes it from the live-chat registry, and broadcasts a new `chat.offloaded` event. The desktop app drops the offloaded chat's controller and thread subtree (stashing the composer draft first), while the chat row stays visible and clickable in the sidebar. A chat with a pending permission request is never offloaded, so a session blocked on approval stays pinned. Reopening an offloaded chat shows a centered spinner over the empty thread while the daemon re-parses the chat's history from the Claude session transcript (resolved through the chat's stored transcript path, with the previous cwd-derived path as a fallback) and rebuilds the exact same message graph the chat showed live; sending the next message resumes the CLI session as before.

### Patch Changes

- [#716](https://github.com/qlan-ro/mainframe/pull/716) [`e97842e`](https://github.com/qlan-ro/mainframe/commit/e97842e818cae36dbca0ccca79f622a8c67cf6d9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Show images returned by a tool call (e.g. a screenshot from Read or an MCP tool) as clickable thumbnails on the tool card instead of a `[Image: ...]` text note or, worse, raw JSON.


### Minor Changes

- [#717](https://github.com/qlan-ro/mainframe/pull/717) [`af46807`](https://github.com/qlan-ro/mainframe/commit/af4680785904e846caf96340af0ab2c22d5d669b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add a Fork action to the sidebar row's and session tab's context menus. Forking branches a chat's conversation into a new chat that opens as the active session, nested under its parent in the sidebar. The item is disabled with a reason (adapter can't fork, no provider session yet, missing transcript or folder, or a turn in flight) when forking isn't currently possible.

- [#720](https://github.com/qlan-ro/mainframe/pull/720) [`d26d714`](https://github.com/qlan-ro/mainframe/commit/d26d71418066fbdec7e0bc68bdf9a5340036e1dd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A Claude chat idle past 2 hours is now released as one unit instead of just having its CLI process killed: the daemon also drops the chat's cached message graph and removes it from the live-chat registry, and broadcasts a new `chat.offloaded` event. The desktop app drops the offloaded chat's controller and thread subtree (stashing the composer draft first), while the chat row stays visible and clickable in the sidebar. A chat with a pending permission request is never offloaded, so a session blocked on approval stays pinned. Reopening an offloaded chat shows a centered spinner over the empty thread while the daemon re-parses the chat's history from the Claude session transcript (resolved through the chat's stored transcript path, with the previous cwd-derived path as a fallback) and rebuilds the exact same message graph the chat showed live; sending the next message resumes the CLI session as before.

- [#718](https://github.com/qlan-ro/mainframe/pull/718) [`43f6d74`](https://github.com/qlan-ro/mainframe/commit/43f6d740d68927362728b8054fa5802e60f37dc5) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add a Temporary toggle to the composer so a chat can be created as temporary. Temporary chats appear in the sidebar with a timer glyph, offer Discard instead of Archive, and cannot be combined with a worktree. Also fix the first send on a fresh install being mistaken for an abandoned draft, which archived the new chat.

- [#718](https://github.com/qlan-ro/mainframe/pull/718) [`43f6d74`](https://github.com/qlan-ro/mainframe/commit/43f6d740d68927362728b8054fa5802e60f37dc5) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Chats can now be created without a project (a hidden scratch project owns their per-chat scratch cwd under the data dir) or marked temporary at creation (excluded from default listings, refuses pin/tag/archive/unarchive, and removed only by an explicit discard or by removing its project). `Chat` gains `temporary`, `noProject` and `contextLostAt`; `POST /api/chats` accepts `noProject` and `temporary`, and a new `POST /api/chats/{id}/discard` removes a temporary chat and its scratch directory. Forking a temporary or no-project chat is refused (409), and the Fork action is disabled for them with the reason shown.

### Patch Changes

- [#715](https://github.com/qlan-ro/mainframe/pull/715) [`30f931e`](https://github.com/qlan-ro/mainframe/commit/30f931ecf0e0d2cfad03417c3bf79444448bfab6) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Give composer attachment pills a fixed width instead of a content-driven cap, so every pending attachment renders the same size regardless of file name length.

- [#708](https://github.com/qlan-ro/mainframe/pull/708) [`21b5fd8`](https://github.com/qlan-ro/mainframe/commit/21b5fd88eac0ab541527d23dd8747d3c7d7e725e) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Agent notes (the inline comment gutter used on code files and diffs) now share one note set per file tab instead of living inside a single editor view, and a submit with no active session no longer discards the notes it never sent. This lays the groundwork for adding the same review gesture to markdown, CSV and SVG viewers.

- [#714](https://github.com/qlan-ro/mainframe/pull/714) [`962e505`](https://github.com/qlan-ro/mainframe/commit/962e505bcc7c23b922cc61fd0c5f0fa279d02614) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix "New session" on selected text and the "Run in a new session" chip silently failing (or, for the chip, throwing an error toast) whenever the new-thread slot is empty right after a draft's first send — both now wait for the switched draft to settle before initializing it, and the chip shares the toolbar's project/adapter-preserving sequence instead of duplicating it. Split view now scopes the floating selection toolbar to the zone holding the selection, so the wrong zone's toolbar no longer intercepts the click.

- [#719](https://github.com/qlan-ro/mainframe/pull/719) [`d0e8fbd`](https://github.com/qlan-ro/mainframe/commit/d0e8fbd17fe6889782c9f11de89efbd58f826756) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix a second "New session" trigger (sidebar "+", tab-strip "+", ⌘N, or holding ⌘N past the OS key-repeat delay) arriving while the first draft was still initializing landing on the welcome screen's "Choose a project" state instead of staying scoped to the originating project. The draft's target now survives the initialization window, a same-target repeat is a no-op, discarding the draft returns to the session it was opened from, and auto-repeat ⌘N keydowns no longer start additional New-session sequences.

- [#713](https://github.com/qlan-ro/mainframe/pull/713) [`ac60006`](https://github.com/qlan-ro/mainframe/commit/ac6000670e3f797bb3aa27bfbdd91783d07a4640) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix a review-comment (file-reference quote) user turn rendering left-aligned instead of right-aligned like every other user message, by having the card declare its own end alignment.

- [#711](https://github.com/qlan-ro/mainframe/pull/711) [`fbae001`](https://github.com/qlan-ro/mainframe/commit/fbae0010f9747cc96eb215779117898e31afcd9d) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Stop the whole app shell from getting stuck shifted up after a scroll overshoots, by disabling rubber-banding on the root scroller.

- [#716](https://github.com/qlan-ro/mainframe/pull/716) [`e97842e`](https://github.com/qlan-ro/mainframe/commit/e97842e818cae36dbca0ccca79f622a8c67cf6d9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Show images returned by a tool call (e.g. a screenshot from Read or an MCP tool) as clickable thumbnails on the tool card instead of a `[Image: ...]` text note or, worse, raw JSON.

- Updated dependencies [[`d26d714`](https://github.com/qlan-ro/mainframe/commit/d26d71418066fbdec7e0bc68bdf9a5340036e1dd), [`e97842e`](https://github.com/qlan-ro/mainframe/commit/e97842e818cae36dbca0ccca79f622a8c67cf6d9)]:
  - @qlan-ro/mainframe-types@2.4.0


## 2.3.2


### Patch Changes

- [#698](https://github.com/qlan-ro/mainframe/pull/698) [`0b68c88`](https://github.com/qlan-ro/mainframe/commit/0b68c889995bdda629e76cab1f96940d5707248e) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Sending a message with only file attachments and no typed text now shows up as a turn with its attachment pills, both live and after reloading the session. Previously the daemon stored the turn but two guards meant to hide internal CLI plumbing erased it, so the attachments reached the agent but never appeared in the transcript.

- [#699](https://github.com/qlan-ro/mainframe/pull/699) [`d5f0ec8`](https://github.com/qlan-ro/mainframe/commit/d5f0ec8bf8bfaa90204f81d102ff3c26623e9ffa) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Codex-backed chats now report context-window usage: the rail ring and Summary row populate the same way they do for Claude chats, instead of staying empty for the life of the session.

  Also fixed: recorded context totals now survive a daemon restart instead of regressing to a coarser estimate on reload.


### Patch Changes

- [#698](https://github.com/qlan-ro/mainframe/pull/698) [`0b68c88`](https://github.com/qlan-ro/mainframe/commit/0b68c889995bdda629e76cab1f96940d5707248e) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Sending a message with only file attachments and no typed text now shows up as a turn with its attachment pills, both live and after reloading the session. Previously the daemon stored the turn but two guards meant to hide internal CLI plumbing erased it, so the attachments reached the agent but never appeared in the transcript.

- [#699](https://github.com/qlan-ro/mainframe/pull/699) [`d5f0ec8`](https://github.com/qlan-ro/mainframe/commit/d5f0ec8bf8bfaa90204f81d102ff3c26623e9ffa) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Codex-backed chats now report context-window usage: the rail ring and Summary row populate the same way they do for Claude chats, instead of staying empty for the life of the session.

  Also fixed: recorded context totals now survive a daemon restart instead of regressing to a coarser estimate on reload.

- [#706](https://github.com/qlan-ro/mainframe/pull/706) [`f0bbf3c`](https://github.com/qlan-ro/mainframe/commit/f0bbf3c7b2beb6adc25f6243a9107c7f55b6494c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Show Codex skills in the slash menu and Codex instruction files in the session context panel. Prevent context from a previous session appearing after switching chats.

- [#695](https://github.com/qlan-ro/mainframe/pull/695) [`49dc81f`](https://github.com/qlan-ro/mainframe/commit/49dc81f45a1fd87b35462240c5271eeb45c84ebc) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Every http(s) link in the transcript now offers the same menu the localhost tunnel chip already had: open in Mainframe as a workspace URL tab, open in the external browser, and copy the link. Previously only a loopback URL on a tunnel-eligible port got the in-app open action — a link to any other host offered just copy and an external-browser open, with no way to load it inside the app. The in-app row only renders for an href that already carries an `http:`/`https:` scheme, so a `mailto:` link or a relative path keeps its narrower menu instead of gaining a broken action. Opening a remote URL this way never starts a port tunnel; that stays chip-only, alongside the tunnel status badge and stop control.

- [#703](https://github.com/qlan-ro/mainframe/pull/703) [`dc5f441`](https://github.com/qlan-ro/mainframe/commit/dc5f441fdc934942e7ce65255a2ba192163fad4e) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Clicking "+" (sidebar button, sidebar New Thread row, session-tab strip, ⌘N) now opens the new draft already scoped to the active project filter, or failing that the project of the session you were on — no more landing on "Choose a project" when it's obvious where the session belongs. The welcome screen's own project picker, when it does show, now lists projects most-recently-active first, matching the sessions sidebar's ordering.

  A new draft also opens with only the chat surface — it no longer inherits the Workspace panel arrangement from the session you were on, and no longer overwrites that session's remembered layout while you're composing. Opening a Workspace on the draft and then sending the first message now hands that arrangement off to the resulting chat instead of losing it.

- [#696](https://github.com/qlan-ro/mainframe/pull/696) [`dfad3c4`](https://github.com/qlan-ro/mainframe/commit/dfad3c43f2405067f2371406d5ad1dc5914b5614) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Settings, Review, Automations, and the Tasks board dialog can now be resized by dragging their bottom-right corner. The chosen size is remembered per dialog and restored the next time it opens.

- [#705](https://github.com/qlan-ro/mainframe/pull/705) [`e3c528d`](https://github.com/qlan-ro/mainframe/commit/e3c528d9c4ee24868b8de5e1aca2186f8c35044f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A Codex web fetch now renders in the same Web card Claude's WebFetch/WebSearch use — globe glyph, "Fetch" verb, and a clickable URL — instead of showing as a plain "Search" with no link. The card's verb and target now come from the tool call's arguments rather than a Claude-specific tool name, so a fetch's body is the URL alone (Codex sends no result text to summarize) while a search still shows its result summary once one arrives. A web call with neither a URL nor a query now renders a header-only card with a disabled trigger instead of raw JSON.

- [#702](https://github.com/qlan-ro/mainframe/pull/702) [`c3593e8`](https://github.com/qlan-ro/mainframe/commit/c3593e80ccff547b1ba4a8254193569cde08a2ea) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A markdown link in the transcript whose target is a file path (an absolute path, a project-relative path, or a `file://` URI, optionally suffixed with `:line` or `:line:col`) now renders as a file reference instead of a web link: clicking it opens the file in the workspace surface through the existing open-file surface intent, jumping to the line when one is given, and its context menu offers Open file plus Copy absolute/relative path instead of Copy link/Open link. A `file://` link, which previously rendered as a dead anchor once the sanitiser stripped its href, now opens correctly. Genuine http(s) links, the localhost tunnel chip, and the smart-action chips are unchanged. The message-level path context menu (right-clicking a tool-card file-path pill) also gained an Open file item alongside its existing copy actions.

- [#700](https://github.com/qlan-ro/mainframe/pull/700) [`0ba4b2f`](https://github.com/qlan-ro/mainframe/commit/0ba4b2f94f03e7ce39cc53711cdc520931aa965d) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Typing an unrecognized `/` or `@` token in the composer no longer swallows Enter — the message now sends immediately instead of requiring Escape then a Send click. The same fix applies to automation trigger fields, where Enter now inserts a newline as intended.

- [#707](https://github.com/qlan-ro/mainframe/pull/707) [`b3d6a2d`](https://github.com/qlan-ro/mainframe/commit/b3d6a2d95b394e604346167777ccf7cd835f9ba9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The workspace file tree now supports the conventional gestures for keeping a file open: double-click, accelerator-click (⌘ on macOS, Ctrl elsewhere), or middle-click a row to open it as a permanent tab instead of the single-click preview slot. The row's context menu also gains a "Keep open" item for the same purpose.

- Updated dependencies [[`0b68c88`](https://github.com/qlan-ro/mainframe/commit/0b68c889995bdda629e76cab1f96940d5707248e), [`d5f0ec8`](https://github.com/qlan-ro/mainframe/commit/d5f0ec8bf8bfaa90204f81d102ff3c26623e9ffa)]:
  - @qlan-ro/mainframe-types@2.3.2


## 2.3.1


### Patch Changes

- [#693](https://github.com/qlan-ro/mainframe/pull/693) [`e1bb693`](https://github.com/qlan-ro/mainframe/commit/e1bb693cef9c180e802f2df107e11f81f6ddcd6f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A turn that alternates prose and tool calls reads in the order it happened again. Since the ACP facade landed, every paragraph of an assistant turn was folded into one block at the top of the message and all of its tool calls were stacked underneath, so a reply that explained a step, ran it, explained the next one, and ran that arrived as one wall of text followed by twenty terminal cards — and the paragraphs on either side of a tool call were glued together without even a space between them. The encoder now closes a run of text when a tool call, a subagent task, or a thinking block interrupts it, and resumes the text as a new item after it, which is what the renderer was always ready to draw.


### Patch Changes

- [#693](https://github.com/qlan-ro/mainframe/pull/693) [`e1bb693`](https://github.com/qlan-ro/mainframe/commit/e1bb693cef9c180e802f2df107e11f81f6ddcd6f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A turn that alternates prose and tool calls reads in the order it happened again. Since the ACP facade landed, every paragraph of an assistant turn was folded into one block at the top of the message and all of its tool calls were stacked underneath, so a reply that explained a step, ran it, explained the next one, and ran that arrived as one wall of text followed by twenty terminal cards — and the paragraphs on either side of a tool call were glued together without even a space between them. The encoder now closes a run of text when a tool call, a subagent task, or a thinking block interrupts it, and resumes the text as a new item after it, which is what the renderer was always ready to draw.

- Updated dependencies [[`e1bb693`](https://github.com/qlan-ro/mainframe/commit/e1bb693cef9c180e802f2df107e11f81f6ddcd6f)]:
  - @qlan-ro/mainframe-types@2.3.1


## 2.3.0


### Minor Changes

- [#688](https://github.com/qlan-ro/mainframe/pull/688) [`8b54f69`](https://github.com/qlan-ro/mainframe/commit/8b54f69a3dacafdc05e29e517342918f9c589399) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The daemon now speaks the Agent Client Protocol (ACP v2) for chat. A new `/acp/{adapter-profile}` WebSocket endpoint serves the full facade: version-negotiated handshake, prompt acceptance and cancellation against live sessions, delta-only streaming with stable item IDs (a growing message is never re-sent whole), provider-retry markers instead of silently dropped `api_retry` events, resume-from-cursor replay that replaces the four separate reconnect mechanisms, and permission gates raised and answered entirely on this surface. Edit/Write results stream as ACP `diff` tool-call content — structured changes plus git-patch text, with the hunks and before/after file text the desktop cards render riding the `_mainframe.dev` metadata namespace — and the subagent parent-attribution field now lives in that namespace as documented, instead of at the top level of `_meta`. Gate resolutions are pushed to every attached facade client the moment they happen (`_mainframe.dev/gate_resolved`), so a permission answered on one surface clears on the others without waiting for a resume. Truncated tool results carry their `truncated`/`fullBytes` marker through the facade too, restoring the "show full output" affordance, and chat teardown (archive, end, project removal) now clears the facade's per-chat gate and stream bookkeeping. Message content is block-indexed: a message holds an ordered list of `text` and `image` content blocks (per the pinned ACP schema), streamed as appending chunks with a full-replacement upsert for revisions — so inline images render as real images on the facade path instead of `[image]` placeholders, matching the legacy pipeline. Streaming is now token-granularity end to end: the Claude adapter passes `--include-partial-messages` when the installed CLI supports it (version-gated, probed once per executable; older CLIs degrade to block-granularity instead of failing to spawn), accumulates the stream deltas, and feeds them through the shared display pipeline, so the facade emits true sub-message text/thought chunks. Assistant item ids now anchor on the provider message id so a streaming block keeps its identity from first delta through completion, resume, and history reload; a block aborted by a provider retry or interrupt is cleared everywhere instead of lingering. The legacy chat dialect is retired outright: the daemon no longer emits `display.message.*`, `message.added`/`.updated`, `permission.requested`/`.resolved`, `message.queued.*`, `messages.cleared`, `chat.compacting`/`chat.compactDone`, or `chat.contextUsage`, and no longer accepts `message.send`/`permission.respond` — the `/acp/{profile}` facade is the only chat wire protocol. What those frames carried beyond the core ACP grammar rides the `_mainframe.dev` extension surface instead: `queue_state` (the full queued-prompt snapshot on every change and as each resume replay's closing frame), `compaction` (started/done), `transcript_cleared` (re-resume on a server-side wipe), and the CLI's own context-occupancy percentage on `usage_update`'s metadata. The desktop chat controller consumes all of these; the side-band `/` WebSocket keeps only the non-chat domains (sessions list, launch, worktree offers, background tasks, workflows, automations, plugins, tunnels, file watches, quota, notifications), and its `subscribe` reply is now `worktree.offer.snapshot` followed by `subscribe:ack`. The sessions-list unread badge rides the `chat.updated` broadcast (`displayStatus: waiting`) that every gate raise emits. The mobile client spoke the removed dialect and is broken until its own facade migration lands in its own repository — an accepted consequence of retiring the dual-surface window.

  The permission gate now renders the adapter's own ordered option list instead of a hardcoded allow/deny/always triad — button set, order, and labels come straight off the wire, styled by each option's `kind` (never its id or label), and an option kind the client doesn't recognize yet still renders and stays selectable rather than being dropped or guessed at. That tolerance now reaches the wire boundary too: the client schema admits unknown option kinds instead of dropping the whole permission request at parse time (a version-skewed daemon offering a novel kind degrades to a neutrally-styled button whose click answers as deny, never a wedged turn — spec decision 25), and the answer the client sends carries the `optionId` of the option actually clicked rather than one synthesized from the reply's behavior, so the plain half of the rich answer is truthful end to end. `reject_always` stays a recorded deviation: nothing offers it and the adapter control-response has no always-deny semantic, so it resolves as a one-shot deny (spec decision 26). The dead `_TaskProgress` tool card — unreachable since the encoder started flattening task-progress items into ordinary tool calls — is removed along with its registration, test, view-model types, and its only shared helper (`extractTaskId`/`taskResultText` in `@qlan-ro/mainframe-types`, which had no other consumer; the Rust daemon keeps its own independent mirror).

  The diff engine keeps criterion 3's no-full-resend promise on meta-only changes: an item whose metadata changes while its content is untouched (turn end attaching `turnDurationMs`, a retry marker landing) now streams as a meta-only patch with `content` omitted, instead of re-sending the item's full accumulated content — and a cleared item meta wires as an explicit `null` patch rather than silently staying stale on the client.

  A `session/request_permission` no longer drops silently when its daemon `_meta.controlRequest` payload is missing or unparseable — a version-skewed daemon build, or any non-Mainframe ACP agent that never sends the extension namespace at all. The adapter-supplied `options` are the presentation floor (spec decision 12): the client now synthesizes a minimal stand-in request and renders the generic options-only gate, falling back to the rich Plan/AskUserQuestion cards only when a real `controlRequest` carries the `input` those cards read (spec decision 27).

  A round of review fixes closes ten blockers found against the facade: a prompt queued behind a running turn now appears once, at the tail, and stays there through the dequeue instead of reordering the transcript; a partial stream interrupted by a provider retry or an aborted turn no longer leaves a blank bubble above the real answer; clearing plan-mode context empties the transcript and it stays empty, instead of a stray update resurrecting it; Codex's Always-allow option now actually persists for the rest of the session instead of re-prompting next turn, and disappears from the gate entirely when the adapter offers no way to honor it; switching the active daemon drops every cached facade connection to the old one, so a prompt sent right after a switch cannot land on the wrong daemon; and a background chat you haven't opened stops streaming and reconnecting on your behalf — the facade client detaches when a thread goes inactive and reattaches, from its last item, when you switch back. Retrying a failed slash command now resends the command, not its literal text. A handful of ordering and lifetime defects are fixed alongside: a failed `initialize` handshake or a failed gate answer no longer leaks a socket or wedges the gate; a malformed permission request gets an error reply instead of hanging the turn; the connection watchdog keeps retrying after it first fires instead of going quiet; and a chat's queued-message cache hitting its cap now tells attached clients to resync instead of silently diverging.

  Two more facade races close on the daemon side: reconnecting to a session you detached from mid-reconnect no longer resumes streaming to a surface that stopped listening, and a transcript wipe that lands while a reconnect is in flight no longer arrives ahead of the replay and blanks the transcript it was about to fill — it follows the replay instead, so the client reconnects onto the wiped state. A peer that has not completed the `initialize` handshake is now refused a subscription as well as the method it called.

  A reconnect that keeps failing no longer loops: the daemon asks the client to resync once per failure streak, the client backs off between full replays (one second doubling to thirty, then it stops and logs the chat), and only one full replay runs at a time, with a transcript wipe never dropped behind a reconnect. A prompt, cancel, or resume whose daemon-side handling crashes now answers the request with a JSON-RPC error instead of hanging it, and Stop can no longer overtake the prompt it is meant to interrupt. A Codex question whose options carry no usable labels is offered as reject-only, so no client can send Codex a blank answer.


### Minor Changes

- [#688](https://github.com/qlan-ro/mainframe/pull/688) [`8b54f69`](https://github.com/qlan-ro/mainframe/commit/8b54f69a3dacafdc05e29e517342918f9c589399) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The daemon now speaks the Agent Client Protocol (ACP v2) for chat. A new `/acp/{adapter-profile}` WebSocket endpoint serves the full facade: version-negotiated handshake, prompt acceptance and cancellation against live sessions, delta-only streaming with stable item IDs (a growing message is never re-sent whole), provider-retry markers instead of silently dropped `api_retry` events, resume-from-cursor replay that replaces the four separate reconnect mechanisms, and permission gates raised and answered entirely on this surface. Edit/Write results stream as ACP `diff` tool-call content — structured changes plus git-patch text, with the hunks and before/after file text the desktop cards render riding the `_mainframe.dev` metadata namespace — and the subagent parent-attribution field now lives in that namespace as documented, instead of at the top level of `_meta`. Gate resolutions are pushed to every attached facade client the moment they happen (`_mainframe.dev/gate_resolved`), so a permission answered on one surface clears on the others without waiting for a resume. Truncated tool results carry their `truncated`/`fullBytes` marker through the facade too, restoring the "show full output" affordance, and chat teardown (archive, end, project removal) now clears the facade's per-chat gate and stream bookkeeping. Message content is block-indexed: a message holds an ordered list of `text` and `image` content blocks (per the pinned ACP schema), streamed as appending chunks with a full-replacement upsert for revisions — so inline images render as real images on the facade path instead of `[image]` placeholders, matching the legacy pipeline. Streaming is now token-granularity end to end: the Claude adapter passes `--include-partial-messages` when the installed CLI supports it (version-gated, probed once per executable; older CLIs degrade to block-granularity instead of failing to spawn), accumulates the stream deltas, and feeds them through the shared display pipeline, so the facade emits true sub-message text/thought chunks. Assistant item ids now anchor on the provider message id so a streaming block keeps its identity from first delta through completion, resume, and history reload; a block aborted by a provider retry or interrupt is cleared everywhere instead of lingering. The legacy chat dialect is retired outright: the daemon no longer emits `display.message.*`, `message.added`/`.updated`, `permission.requested`/`.resolved`, `message.queued.*`, `messages.cleared`, `chat.compacting`/`chat.compactDone`, or `chat.contextUsage`, and no longer accepts `message.send`/`permission.respond` — the `/acp/{profile}` facade is the only chat wire protocol. What those frames carried beyond the core ACP grammar rides the `_mainframe.dev` extension surface instead: `queue_state` (the full queued-prompt snapshot on every change and as each resume replay's closing frame), `compaction` (started/done), `transcript_cleared` (re-resume on a server-side wipe), and the CLI's own context-occupancy percentage on `usage_update`'s metadata. The desktop chat controller consumes all of these; the side-band `/` WebSocket keeps only the non-chat domains (sessions list, launch, worktree offers, background tasks, workflows, automations, plugins, tunnels, file watches, quota, notifications), and its `subscribe` reply is now `worktree.offer.snapshot` followed by `subscribe:ack`. The sessions-list unread badge rides the `chat.updated` broadcast (`displayStatus: waiting`) that every gate raise emits. The mobile client spoke the removed dialect and is broken until its own facade migration lands in its own repository — an accepted consequence of retiring the dual-surface window.

  The permission gate now renders the adapter's own ordered option list instead of a hardcoded allow/deny/always triad — button set, order, and labels come straight off the wire, styled by each option's `kind` (never its id or label), and an option kind the client doesn't recognize yet still renders and stays selectable rather than being dropped or guessed at. That tolerance now reaches the wire boundary too: the client schema admits unknown option kinds instead of dropping the whole permission request at parse time (a version-skewed daemon offering a novel kind degrades to a neutrally-styled button whose click answers as deny, never a wedged turn — spec decision 25), and the answer the client sends carries the `optionId` of the option actually clicked rather than one synthesized from the reply's behavior, so the plain half of the rich answer is truthful end to end. `reject_always` stays a recorded deviation: nothing offers it and the adapter control-response has no always-deny semantic, so it resolves as a one-shot deny (spec decision 26). The dead `_TaskProgress` tool card — unreachable since the encoder started flattening task-progress items into ordinary tool calls — is removed along with its registration, test, view-model types, and its only shared helper (`extractTaskId`/`taskResultText` in `@qlan-ro/mainframe-types`, which had no other consumer; the Rust daemon keeps its own independent mirror).

  The diff engine keeps criterion 3's no-full-resend promise on meta-only changes: an item whose metadata changes while its content is untouched (turn end attaching `turnDurationMs`, a retry marker landing) now streams as a meta-only patch with `content` omitted, instead of re-sending the item's full accumulated content — and a cleared item meta wires as an explicit `null` patch rather than silently staying stale on the client.

  A `session/request_permission` no longer drops silently when its daemon `_meta.controlRequest` payload is missing or unparseable — a version-skewed daemon build, or any non-Mainframe ACP agent that never sends the extension namespace at all. The adapter-supplied `options` are the presentation floor (spec decision 12): the client now synthesizes a minimal stand-in request and renders the generic options-only gate, falling back to the rich Plan/AskUserQuestion cards only when a real `controlRequest` carries the `input` those cards read (spec decision 27).

  A round of review fixes closes ten blockers found against the facade: a prompt queued behind a running turn now appears once, at the tail, and stays there through the dequeue instead of reordering the transcript; a partial stream interrupted by a provider retry or an aborted turn no longer leaves a blank bubble above the real answer; clearing plan-mode context empties the transcript and it stays empty, instead of a stray update resurrecting it; Codex's Always-allow option now actually persists for the rest of the session instead of re-prompting next turn, and disappears from the gate entirely when the adapter offers no way to honor it; switching the active daemon drops every cached facade connection to the old one, so a prompt sent right after a switch cannot land on the wrong daemon; and a background chat you haven't opened stops streaming and reconnecting on your behalf — the facade client detaches when a thread goes inactive and reattaches, from its last item, when you switch back. Retrying a failed slash command now resends the command, not its literal text. A handful of ordering and lifetime defects are fixed alongside: a failed `initialize` handshake or a failed gate answer no longer leaks a socket or wedges the gate; a malformed permission request gets an error reply instead of hanging the turn; the connection watchdog keeps retrying after it first fires instead of going quiet; and a chat's queued-message cache hitting its cap now tells attached clients to resync instead of silently diverging.

  Two more facade races close on the daemon side: reconnecting to a session you detached from mid-reconnect no longer resumes streaming to a surface that stopped listening, and a transcript wipe that lands while a reconnect is in flight no longer arrives ahead of the replay and blanks the transcript it was about to fill — it follows the replay instead, so the client reconnects onto the wiped state. A peer that has not completed the `initialize` handshake is now refused a subscription as well as the method it called.

  A reconnect that keeps failing no longer loops: the daemon asks the client to resync once per failure streak, the client backs off between full replays (one second doubling to thirty, then it stops and logs the chat), and only one full replay runs at a time, with a transcript wipe never dropped behind a reconnect. A prompt, cancel, or resume whose daemon-side handling crashes now answers the request with a JSON-RPC error instead of hanging it, and Stop can no longer overtake the prompt it is meant to interrupt. A Codex question whose options carry no usable labels is offered as reject-only, so no client can send Codex a blank answer.

### Patch Changes

- [#686](https://github.com/qlan-ro/mainframe/pull/686) [`d702fa2`](https://github.com/qlan-ro/mainframe/commit/d702fa242d1484416e40e98ec74b3750e3bd32f6) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Make the toolbar theme toggle temporary without changing the saved appearance preference. In System mode, the next system theme transition resumes automatic light and dark switching.

- Updated dependencies [[`8b54f69`](https://github.com/qlan-ro/mainframe/commit/8b54f69a3dacafdc05e29e517342918f9c589399)]:
  - @qlan-ro/mainframe-types@2.3.0


## 2.2.0


### Patch Changes

- [#680](https://github.com/qlan-ro/mainframe/pull/680) [`23e3669`](https://github.com/qlan-ro/mainframe/commit/23e3669f5b2e0c11ac24d2ca7d51283519446e97) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Slash commands are back in the composer.

  Typing `/` listed only skills. The daemon had been serving its commands the whole time — `/launch-config` among them — but the renderer never asked for them: the Electron→Tauri rebuild carried over the daemon half of the feature and not the client half, so the endpoint answered into nothing.

  `/` now lists commands above skills, marked with a wrench so they read as a different kind of thing, and picking one sends it as an invocation rather than as the literal text `/launch-config`. A command must be the whole message — `/launch-config for the api package` is sent as an ordinary message, because a command replaces the message with its own prompt and those extra words would be dropped without a trace.

  Commands come from the daemon's registry, so a command added there appears in the composer with no further change here, and adapter-published commands will work the same way once they are re-enabled.

- [#680](https://github.com/qlan-ro/mainframe/pull/680) [`23e3669`](https://github.com/qlan-ro/mainframe/commit/23e3669f5b2e0c11ac24d2ca7d51283519446e97) Thanks [@doruchiulan](https://github.com/doruchiulan)! - `/launch-config` now generates configs that run.

  Its instructions predated variable expansion and never described how the launcher actually
  starts a process, so it produced files that validated and then failed. It told the model a
  port had to be a JSON number, when `"${PORT:-3000}"` is the form to use for an
  environment-driven port; it required a `url` on every configuration, which is optional; and
  it implied an allowlist of runtimes that does not exist.

  It also omitted the four facts that decide whether a configuration works at all: there is no
  `cwd` field, so a process in a subdirectory has to say so in its arguments; a declared port
  is injected as `PORT` and gates readiness, so a wrong one leaves the process on "starting"
  for a minute; `${VAR}` and `${VAR:-default}` resolve against the project's `.env` at parse
  time, so the model never needs to read it; and the process environment is rebuilt rather
  than inherited from a shell.

  The prompt now lives in `prompts/launch-config.md` alongside the command registry instead of
  inside the source file, so it can be reviewed and edited as prose.


### Minor Changes

- [#683](https://github.com/qlan-ro/mainframe/pull/683) [`8b36033`](https://github.com/qlan-ro/mainframe/commit/8b3603326612e354422ed51b1dd0c68a351a302f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Replace the sidebar's inline Projects list with a multi-select project scope dropdown. Any number of projects can be checked (empty = all); the trigger shows the scope, the attention hidden by it, and a hover ✕ that clears it. Selecting a project no longer switches the active session. The single-project filter persisted in `mf:filterProjectId` migrates to the new `mf:filterProjectIds` set automatically.

### Patch Changes

- [#680](https://github.com/qlan-ro/mainframe/pull/680) [`23e3669`](https://github.com/qlan-ro/mainframe/commit/23e3669f5b2e0c11ac24d2ca7d51283519446e97) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Slash commands are back in the composer.

  Typing `/` listed only skills. The daemon had been serving its commands the whole time — `/launch-config` among them — but the renderer never asked for them: the Electron→Tauri rebuild carried over the daemon half of the feature and not the client half, so the endpoint answered into nothing.

  `/` now lists commands above skills, marked with a wrench so they read as a different kind of thing, and picking one sends it as an invocation rather than as the literal text `/launch-config`. A command must be the whole message — `/launch-config for the api package` is sent as an ordinary message, because a command replaces the message with its own prompt and those extra words would be dropped without a trace.

  Commands come from the daemon's registry, so a command added there appears in the composer with no further change here, and adapter-published commands will work the same way once they are re-enabled.

- [#681](https://github.com/qlan-ro/mainframe/pull/681) [`7a888f5`](https://github.com/qlan-ro/mainframe/commit/7a888f5b9aa40dfb403a8734466f55b6eb557af9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Tell GitHub's two connect buttons apart

  With a GitHub App client ID configured, the credential field offered two buttons that both read "Connect GitHub…" — one starting device-flow sign-in, one opening the token field. Nothing distinguished them.

  Sign-in now leads as the primary action and says "Sign in with GitHub"; the token path sits below it as "Use a personal access token…". With no client ID configured, the token button is the only one and reads "Connect GitHub…" as before.

- [#680](https://github.com/qlan-ro/mainframe/pull/680) [`23e3669`](https://github.com/qlan-ro/mainframe/commit/23e3669f5b2e0c11ac24d2ca7d51283519446e97) Thanks [@doruchiulan](https://github.com/doruchiulan)! - `/launch-config` now generates configs that run.

  Its instructions predated variable expansion and never described how the launcher actually
  starts a process, so it produced files that validated and then failed. It told the model a
  port had to be a JSON number, when `"${PORT:-3000}"` is the form to use for an
  environment-driven port; it required a `url` on every configuration, which is optional; and
  it implied an allowlist of runtimes that does not exist.

  It also omitted the four facts that decide whether a configuration works at all: there is no
  `cwd` field, so a process in a subdirectory has to say so in its arguments; a declared port
  is injected as `PORT` and gates readiness, so a wrong one leaves the process on "starting"
  for a minute; `${VAR}` and `${VAR:-default}` resolve against the project's `.env` at parse
  time, so the model never needs to read it; and the process environment is rebuilt rather
  than inherited from a shell.

  The prompt now lives in `prompts/launch-config.md` alongside the command registry instead of
  inside the source file, so it can be reviewed and edited as prose.

- Updated dependencies [[`23e3669`](https://github.com/qlan-ro/mainframe/commit/23e3669f5b2e0c11ac24d2ca7d51283519446e97), [`23e3669`](https://github.com/qlan-ro/mainframe/commit/23e3669f5b2e0c11ac24d2ca7d51283519446e97)]:
  - @qlan-ro/mainframe-types@2.2.0


## 2.1.1


### Patch Changes

- [#677](https://github.com/qlan-ro/mainframe/pull/677) [`7bc0ef3`](https://github.com/qlan-ro/mainframe/commit/7bc0ef3a1db69ee19d26e4abf0b128492832e98e) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Connect GitHub by signing in, or by pasting a token.

  The previous release removed the `gh` command-line tool and left sign-in as the only option, before any app existed to sign in to — so GitHub actions could not be authenticated at all, and the editor told you to ask an administrator who does not exist on your own machine. GitHub now always accepts a pasted token, like Notion and Azure DevOps, with sign-in offered alongside it.

  Sign-in uses a GitHub App, whose access lasts eight hours and is renewed automatically in the background, so a scheduled automation running overnight keeps working.

  A GitHub App also has to be installed on the repositories you want it to touch, which is easy to miss because signing in appears to succeed. If a step then fails, it now says the app is not installed on that organization and links you to the install page, rather than reporting a plain "not found".


### Patch Changes

- [#677](https://github.com/qlan-ro/mainframe/pull/677) [`7bc0ef3`](https://github.com/qlan-ro/mainframe/commit/7bc0ef3a1db69ee19d26e4abf0b128492832e98e) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Connect GitHub by signing in, or by pasting a token.

  The previous release removed the `gh` command-line tool and left sign-in as the only option, before any app existed to sign in to — so GitHub actions could not be authenticated at all, and the editor told you to ask an administrator who does not exist on your own machine. GitHub now always accepts a pasted token, like Notion and Azure DevOps, with sign-in offered alongside it.

  Sign-in uses a GitHub App, whose access lasts eight hours and is renewed automatically in the background, so a scheduled automation running overnight keeps working.

  A GitHub App also has to be installed on the repositories you want it to touch, which is easy to miss because signing in appears to succeed. If a step then fails, it now says the app is not installed on that organization and links you to the install page, rather than reporting a plain "not found".

- Updated dependencies [[`7bc0ef3`](https://github.com/qlan-ro/mainframe/commit/7bc0ef3a1db69ee19d26e4abf0b128492832e98e)]:
  - @qlan-ro/mainframe-types@2.1.1


## 2.1.0


### Minor Changes

- [#674](https://github.com/qlan-ro/mainframe/pull/674) [`e5011d6`](https://github.com/qlan-ro/mainframe/commit/e5011d666816ce4f72ed9a9fbcc389e28964f91b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix "Run an action" steps, which could not be configured at all. The daemon described each action's parameters as JSON Schema while the editor expected a different shape, so every action rendered an empty form — no script field for Run command, no URL for an HTTP request — and the step saved with no parameters and failed when it ran. The daemon now publishes the field descriptions the editor actually needs, so the form appears.

  Two bugs fell out of making both sides share one schema. A custom working directory for Run command was written under a key the engine never read, so filling it in produced "path required" while the path sat there on screen. And "Treat output as" was tied to Run command specifically, so Read file silently lost the setting it also supports.

  The action catalog now also says whether an action is safe to repeat, which turns the Retry block's warning from a blanket disclaimer into a specific one: it names the steps that would run twice — "Retrying will run these again: Open a pull request" — and disappears entirely when everything in the block is safe.

  One removal worth noting: Notion's column picker was demonstration data with nothing behind it, offering databases and columns that did not exist. It is gone until there is a real lookup; the step takes explicit key/value pairs, as it always did in practice.

- [#674](https://github.com/qlan-ro/mainframe/pull/674) [`e5011d6`](https://github.com/qlan-ro/mainframe/commit/e5011d666816ce4f72ed9a9fbcc389e28964f91b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Automations can now run a `repeat` block's iterations concurrently. Set `concurrency` and a fan-out of agents starts together instead of one after another — the shape a review panel or a per-item agent sweep actually wants. Absent or `1` leaves the sequential path untouched.

  The engine could already hold several places at once — restarting a daemon re-attaches every waiting agent, cancelling a run reaches all of them, and checkpoint writes are transactional. What it couldn't do was start the second branch: the walker stopped at the first step that had to wait, and an agent in flight is a step that has to wait. It now starts every branch before parking, and converges as each one settles.

  Two supporting changes were needed to make that honest. A run's wake-up deadline used to be a single value, so two branches waiting on different deadlines would silently lose one; each waiting step now carries its own, and the run-level value became a cheap filter over them. And a branch that fails while its siblings are still running no longer ends the run underneath them — the run waits for every branch to settle before reporting, so an agent is never left working on a run the user already sees as finished.

  Also fixes a bug from the preceding blocks: a step lookup didn't descend into `loop` or `retry` bodies, so an `ask_agent` inside one silently lost its `expects` output contract — the JSON was never parsed and downstream tokens resolved to nothing while the step still reported success. The same gap made `keepGoing` and restart-safety decisions read the wrong values inside those blocks.

- [#674](https://github.com/qlan-ro/mainframe/pull/674) [`e5011d6`](https://github.com/qlan-ro/mainframe/commit/e5011d666816ce4f72ed9a9fbcc389e28964f91b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add a condition loop and a `break` step to Automations. `repeat` walks a list resolved once before it starts, so it can't poll or converge; the new `loop` re-tests its condition before every pass and comes in `while` and `until` flavours, which is what "keep checking until the build is green" needs. `break` leaves the innermost loop early, from inside an `if` arm too.

  Two rules are worth knowing. Before the first pass there is nothing for a condition about the loop's own body to read, so an unresolved condition there runs the pass — without that, "repeat while the build is running" would exit before running anything. And a loop must declare how many passes it may run: exhausting that ceiling fails the block rather than continuing quietly, because a poll that never went green must not read as one that did.

- [#674](https://github.com/qlan-ro/mainframe/pull/674) [`e5011d6`](https://github.com/qlan-ro/mainframe/commit/e5011d666816ce4f72ed9a9fbcc389e28964f91b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add a `parallel` block to Automations, and a control for running a repeat's iterations at once.

  `parallel` runs branches you author separately — review this diff while drafting the release note while checking the build — rather than the same steps once per item. Branches all start before the block waits, and a failing branch doesn't cut its siblings off partway; the block reports once every branch has settled.

  The concurrency setting on `repeat` shipped in the engine last release with no way to set it. It now has one, defaulting to one-at-a-time, which is what every existing automation already does.

  Both carry the same caveat, stated in the editor and the guide: steps that _wait_ — agents, forms, waits — genuinely overlap, while local work inside a single branch still runs one step at a time. Concurrency here is about how many chats can be outstanding, not about making commands faster.

  Also fixes the read-only Details pane, which rendered nothing at all for `loop` and `retry` blocks — they were added without teaching that view they exist.

- [#674](https://github.com/qlan-ro/mainframe/pull/674) [`e5011d6`](https://github.com/qlan-ro/mainframe/commit/e5011d666816ce4f72ed9a9fbcc389e28964f91b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Connect real accounts to Automations. Notion and Azure DevOps take a token you paste; GitHub signs in through a code you approve in the browser, once an OAuth App is registered for it.

  Until now "Connect" stored a placeholder string and showed a connected badge, so both token connectors looked ready and failed when they ran.

  Credentials now live in the OS keychain rather than a file on disk, and existing stored credentials move there on first start.

  Azure DevOps asks for an organization-scoped token, and says so — Microsoft stops issuing the older account-wide tokens in March 2026 and retires them in December. Notion explains why its token is manual: its API needs a server-side secret a desktop app cannot hold.

  The GitHub actions no longer need the `gh` command-line tool installed and signed in. Automations that already use them keep working without being re-edited.

- [#674](https://github.com/qlan-ro/mainframe/pull/674) [`e5011d6`](https://github.com/qlan-ro/mainframe/commit/e5011d666816ce4f72ed9a9fbcc389e28964f91b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add a `retry` block to Automations: wrap steps that fail transiently and they run again, up to a declared number of attempts, with the run failing on the last attempt's error rather than the first.

  Each attempt runs in its own frame and records its outcome, which is what makes it correct rather than merely convenient — the walk treats an already-failed step as settled, so a retry that inferred its state by replaying would skip the failed step and report success. That bookkeeping also lets a run interrupted mid-retry resume on the right attempt instead of starting over, and it stays out of the run timeline, since it is engine state rather than a step anyone wrote.

  One thing the editor says plainly rather than guarding: every attempt re-runs the whole body, including steps that already had an effect. A retry around "open a PR" opens a second one. The engine's idempotence flag is internal and never reaches the editor, so a check here would half-work; the honest version is the warning next to the field.

- [#674](https://github.com/qlan-ro/mainframe/pull/674) [`e5011d6`](https://github.com/qlan-ro/mainframe/commit/e5011d666816ce4f72ed9a9fbcc389e28964f91b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add a `wait` step to Automations, so a run can pause for a fixed delay and carry on. It parks on the run's checkpoint rather than holding a timer, which costs nothing while waiting and survives a daemon restart — a run interrupted mid-wait resumes on schedule instead of losing the delay. Durations are set as an amount plus a unit and stored canonically in seconds, capped at seven days, since anything longer is a unit mix-up far more often than an intent.

  This also fixes a latent bug it depended on: the sweep that resolves a run's `wakeAt` was never armed at boot, so `ask_agent` timeouts could not fire and a hung agent step waited forever. Arming that sweep enforces those timeouts for the first time.

- [#674](https://github.com/qlan-ro/mainframe/pull/674) [`e5011d6`](https://github.com/qlan-ro/mainframe/commit/e5011d666816ce4f72ed9a9fbcc389e28964f91b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Anything running on this machine can now raise a Mainframe notification, not just a step inside an automation run. Work that an automation launches — a todo lane, a script, a scheduled job — reaches the desktop and your phone the same way an automation's own `notify` step does.

  This closes a gap that made scheduled work silent: a lane invoked from an automation runs as a CLI session, which has no notification tool of its own, so it had no way to say a stage had started or finished.


### Minor Changes

- [#674](https://github.com/qlan-ro/mainframe/pull/674) [`e5011d6`](https://github.com/qlan-ro/mainframe/commit/e5011d666816ce4f72ed9a9fbcc389e28964f91b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix "Run an action" steps, which could not be configured at all. The daemon described each action's parameters as JSON Schema while the editor expected a different shape, so every action rendered an empty form — no script field for Run command, no URL for an HTTP request — and the step saved with no parameters and failed when it ran. The daemon now publishes the field descriptions the editor actually needs, so the form appears.

  Two bugs fell out of making both sides share one schema. A custom working directory for Run command was written under a key the engine never read, so filling it in produced "path required" while the path sat there on screen. And "Treat output as" was tied to Run command specifically, so Read file silently lost the setting it also supports.

  The action catalog now also says whether an action is safe to repeat, which turns the Retry block's warning from a blanket disclaimer into a specific one: it names the steps that would run twice — "Retrying will run these again: Open a pull request" — and disappears entirely when everything in the block is safe.

  One removal worth noting: Notion's column picker was demonstration data with nothing behind it, offering databases and columns that did not exist. It is gone until there is a real lookup; the step takes explicit key/value pairs, as it always did in practice.

- [#674](https://github.com/qlan-ro/mainframe/pull/674) [`e5011d6`](https://github.com/qlan-ro/mainframe/commit/e5011d666816ce4f72ed9a9fbcc389e28964f91b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Automations can now run a `repeat` block's iterations concurrently. Set `concurrency` and a fan-out of agents starts together instead of one after another — the shape a review panel or a per-item agent sweep actually wants. Absent or `1` leaves the sequential path untouched.

  The engine could already hold several places at once — restarting a daemon re-attaches every waiting agent, cancelling a run reaches all of them, and checkpoint writes are transactional. What it couldn't do was start the second branch: the walker stopped at the first step that had to wait, and an agent in flight is a step that has to wait. It now starts every branch before parking, and converges as each one settles.

  Two supporting changes were needed to make that honest. A run's wake-up deadline used to be a single value, so two branches waiting on different deadlines would silently lose one; each waiting step now carries its own, and the run-level value became a cheap filter over them. And a branch that fails while its siblings are still running no longer ends the run underneath them — the run waits for every branch to settle before reporting, so an agent is never left working on a run the user already sees as finished.

  Also fixes a bug from the preceding blocks: a step lookup didn't descend into `loop` or `retry` bodies, so an `ask_agent` inside one silently lost its `expects` output contract — the JSON was never parsed and downstream tokens resolved to nothing while the step still reported success. The same gap made `keepGoing` and restart-safety decisions read the wrong values inside those blocks.

- [#674](https://github.com/qlan-ro/mainframe/pull/674) [`e5011d6`](https://github.com/qlan-ro/mainframe/commit/e5011d666816ce4f72ed9a9fbcc389e28964f91b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add a condition loop and a `break` step to Automations. `repeat` walks a list resolved once before it starts, so it can't poll or converge; the new `loop` re-tests its condition before every pass and comes in `while` and `until` flavours, which is what "keep checking until the build is green" needs. `break` leaves the innermost loop early, from inside an `if` arm too.

  Two rules are worth knowing. Before the first pass there is nothing for a condition about the loop's own body to read, so an unresolved condition there runs the pass — without that, "repeat while the build is running" would exit before running anything. And a loop must declare how many passes it may run: exhausting that ceiling fails the block rather than continuing quietly, because a poll that never went green must not read as one that did.

- [#674](https://github.com/qlan-ro/mainframe/pull/674) [`e5011d6`](https://github.com/qlan-ro/mainframe/commit/e5011d666816ce4f72ed9a9fbcc389e28964f91b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add a `parallel` block to Automations, and a control for running a repeat's iterations at once.

  `parallel` runs branches you author separately — review this diff while drafting the release note while checking the build — rather than the same steps once per item. Branches all start before the block waits, and a failing branch doesn't cut its siblings off partway; the block reports once every branch has settled.

  The concurrency setting on `repeat` shipped in the engine last release with no way to set it. It now has one, defaulting to one-at-a-time, which is what every existing automation already does.

  Both carry the same caveat, stated in the editor and the guide: steps that _wait_ — agents, forms, waits — genuinely overlap, while local work inside a single branch still runs one step at a time. Concurrency here is about how many chats can be outstanding, not about making commands faster.

  Also fixes the read-only Details pane, which rendered nothing at all for `loop` and `retry` blocks — they were added without teaching that view they exist.

- [#674](https://github.com/qlan-ro/mainframe/pull/674) [`e5011d6`](https://github.com/qlan-ro/mainframe/commit/e5011d666816ce4f72ed9a9fbcc389e28964f91b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Connect real accounts to Automations. Notion and Azure DevOps take a token you paste; GitHub signs in through a code you approve in the browser, once an OAuth App is registered for it.

  Until now "Connect" stored a placeholder string and showed a connected badge, so both token connectors looked ready and failed when they ran.

  Credentials now live in the OS keychain rather than a file on disk, and existing stored credentials move there on first start.

  Azure DevOps asks for an organization-scoped token, and says so — Microsoft stops issuing the older account-wide tokens in March 2026 and retires them in December. Notion explains why its token is manual: its API needs a server-side secret a desktop app cannot hold.

  The GitHub actions no longer need the `gh` command-line tool installed and signed in. Automations that already use them keep working without being re-edited.

- [#674](https://github.com/qlan-ro/mainframe/pull/674) [`e5011d6`](https://github.com/qlan-ro/mainframe/commit/e5011d666816ce4f72ed9a9fbcc389e28964f91b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add a `retry` block to Automations: wrap steps that fail transiently and they run again, up to a declared number of attempts, with the run failing on the last attempt's error rather than the first.

  Each attempt runs in its own frame and records its outcome, which is what makes it correct rather than merely convenient — the walk treats an already-failed step as settled, so a retry that inferred its state by replaying would skip the failed step and report success. That bookkeeping also lets a run interrupted mid-retry resume on the right attempt instead of starting over, and it stays out of the run timeline, since it is engine state rather than a step anyone wrote.

  One thing the editor says plainly rather than guarding: every attempt re-runs the whole body, including steps that already had an effect. A retry around "open a PR" opens a second one. The engine's idempotence flag is internal and never reaches the editor, so a check here would half-work; the honest version is the warning next to the field.

- [#674](https://github.com/qlan-ro/mainframe/pull/674) [`e5011d6`](https://github.com/qlan-ro/mainframe/commit/e5011d666816ce4f72ed9a9fbcc389e28964f91b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add a `wait` step to Automations, so a run can pause for a fixed delay and carry on. It parks on the run's checkpoint rather than holding a timer, which costs nothing while waiting and survives a daemon restart — a run interrupted mid-wait resumes on schedule instead of losing the delay. Durations are set as an amount plus a unit and stored canonically in seconds, capped at seven days, since anything longer is a unit mix-up far more often than an intent.

  This also fixes a latent bug it depended on: the sweep that resolves a run's `wakeAt` was never armed at boot, so `ask_agent` timeouts could not fire and a hung agent step waited forever. Arming that sweep enforces those timeouts for the first time.

- [#674](https://github.com/qlan-ro/mainframe/pull/674) [`e5011d6`](https://github.com/qlan-ro/mainframe/commit/e5011d666816ce4f72ed9a9fbcc389e28964f91b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Anything running on this machine can now raise a Mainframe notification, not just a step inside an automation run. Work that an automation launches — a todo lane, a script, a scheduled job — reaches the desktop and your phone the same way an automation's own `notify` step does.

  This closes a gap that made scheduled work silent: a lane invoked from an automation runs as a CLI session, which has no notification tool of its own, so it had no way to say a stage had started or finished.

### Patch Changes

- [#669](https://github.com/qlan-ro/mainframe/pull/669) [`91c18fe`](https://github.com/qlan-ro/mainframe/commit/91c18fe23da189f5d76cd76acdcb1a469cb10d1f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Keep a session row's hover card tied to the pointer: clicking a row no longer pops the card open half a second later and leaves it wedged over the sidebar, two rows can no longer sit open at once, and a right-click now gets a context menu that Escape actually closes.

- [#671](https://github.com/qlan-ro/mainframe/pull/671) [`ae77a83`](https://github.com/qlan-ro/mainframe/commit/ae77a839f28b4a9c18f830bc3ca9be72c370b10d) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Rebuild the first-run tour as a nine-step walk of the app — projects, sessions, the sessions list and tabs, the session rail, the workspace, ⌘K, Kanban, Automations and the daemon zone. It replaces a four-step tour that skipped from step 1 to step 4, because two of its steps pointed at a composer the empty workspace never mounts. The tour now waits for a first project before opening, so every step has something real to point at, and the counter is derived from the steps it can actually show. The first-run screen says the tour is coming, so the wait reads as promised rather than missing.

- Updated dependencies [[`e5011d6`](https://github.com/qlan-ro/mainframe/commit/e5011d666816ce4f72ed9a9fbcc389e28964f91b), [`e5011d6`](https://github.com/qlan-ro/mainframe/commit/e5011d666816ce4f72ed9a9fbcc389e28964f91b), [`e5011d6`](https://github.com/qlan-ro/mainframe/commit/e5011d666816ce4f72ed9a9fbcc389e28964f91b), [`e5011d6`](https://github.com/qlan-ro/mainframe/commit/e5011d666816ce4f72ed9a9fbcc389e28964f91b), [`e5011d6`](https://github.com/qlan-ro/mainframe/commit/e5011d666816ce4f72ed9a9fbcc389e28964f91b), [`e5011d6`](https://github.com/qlan-ro/mainframe/commit/e5011d666816ce4f72ed9a9fbcc389e28964f91b), [`e5011d6`](https://github.com/qlan-ro/mainframe/commit/e5011d666816ce4f72ed9a9fbcc389e28964f91b), [`e5011d6`](https://github.com/qlan-ro/mainframe/commit/e5011d666816ce4f72ed9a9fbcc389e28964f91b)]:
  - @qlan-ro/mainframe-types@2.1.0


## 2.0.0


### Major Changes

- [#398](https://github.com/qlan-ro/mainframe/pull/398) [`17a2630`](https://github.com/qlan-ro/mainframe/commit/17a26309dd9369ac6a381642a5377cb0a81ad77e) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Mainframe 2.0 — Tauri desktop shell.

  Ships the Tauri 2 desktop app (`@qlan-ro/mainframe-app-tauri`) alongside the
  existing Electron shell. The React renderer moves into a shared
  `@qlan-ro/mainframe-ui` package consumed by both shells, the daemon ships as a
  bundled Node sidecar, and the UI is rebuilt on assistant-ui + shadcn/ui. Also
  includes the workflows engine, remote-daemon support, and a browser-mode
  Playwright e2e suite.

### Minor Changes

- [#506](https://github.com/qlan-ro/mainframe/pull/506) [`2b4cad3`](https://github.com/qlan-ro/mainframe/commit/2b4cad32bd62fba2cdde5199d1022746dfd74f9b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Codex sub-agent (CollabAgent) work now streams into the TaskCard live and reload now reconstructs sub-agent file edits and MCP calls in addition to bash commands.

- [#542](https://github.com/qlan-ro/mainframe/pull/542) [`39daa55`](https://github.com/qlan-ro/mainframe/commit/39daa550646397b31943ab6f747ea8f1fa42948d) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The Run surface can open any http/https URL in a tab, tunnelling loopback URLs on a remote daemon.

- [#510](https://github.com/qlan-ro/mainframe/pull/510) [`a8d1a56`](https://github.com/qlan-ro/mainframe/commit/a8d1a56129d30d88dc22901f59db0577b72dd326) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Retire the Node.js daemon sidecar from the Tauri shell. `externalBin` now ships only the Rust `mainframe-daemon` binary (packages/core-rs); the bundled Node runtime, `daemon.cjs` resource bundle, and the `MAINFRAME_DAEMON_IMPL` canary flag are gone. Packaged builds are smaller and no longer carry a second copy of `better-sqlite3`/`node-pty`/LSP servers alongside the app.

- [#523](https://github.com/qlan-ro/mainframe/pull/523) [`13078f0`](https://github.com/qlan-ro/mainframe/commit/13078f02c34cecea7e46c7c8c79f4acfe743bf2d) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Turn two things agents write into chat into things you can act on. A slash instruction in an assistant message becomes a chip that adds the instruction to the composer or opens a new session prefilled with it — neither sends, so you still decide. A localhost URL becomes a chip that opens the link when the daemon is your own machine, and offers to tunnel the port when it isn't, so a dev server running on a remote daemon is one click away instead of an SSH session. Tunnels are listed in the remote-access pane with a stop control, and they close when the chat's scope does.

- [#548](https://github.com/qlan-ro/mainframe/pull/548) [`4c9671d`](https://github.com/qlan-ro/mainframe/commit/4c9671dcbef9e2f6bd24a26e26a797b219bbdbab) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Claude's attention requests now raise a Mainframe notification, including a native desktop banner, with a new Chat setting to turn them off.

- [#458](https://github.com/qlan-ro/mainframe/pull/458) [`41c87af`](https://github.com/qlan-ro/mainframe/commit/41c87af258415f88863a72df4a49b5ebfb045866) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add an update channel setting (Stable / Pre-release) in Settings → General. Electron respects it via `electron-updater`'s `allowPrerelease`; Tauri resolves the newest published GitHub release directly for the pre-release channel, since its updater has no built-in concept of channels.

### Patch Changes

- [#522](https://github.com/qlan-ro/mainframe/pull/522) [`5ca7b08`](https://github.com/qlan-ro/mainframe/commit/5ca7b08e5725100ee5ea1cdb1fa58c197bdb0709) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Teach automations three things the editor will need: a `set_variable` step that names a value once and reuses it downstream, `once` schedules that fire at a single moment instead of on a repeating pattern, and webhook triggers that carry their registration. Variables resolve by scope, so a name set inside a repeat belongs to that repeat and does not leak to later steps. The engine, the scheduler, and the shared types all understand them; the editor UI for authoring them lands separately.

- [#522](https://github.com/qlan-ro/mainframe/pull/522) [`5ca7b08`](https://github.com/qlan-ro/mainframe/commit/5ca7b08e5725100ee5ea1cdb1fa58c197bdb0709) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Rebuild the automations editor around values you can name and reuse. Every text field in an automation now accepts `$name` references through the same picker, a Set value step names a result once so later steps can use it, and renaming that value rewrites every step that referred to it. Write `${name}` where a bare `$name` would run into surrounding text, as in `todo/${id}`.

  Each step that produces a value carries its own name, so reordering steps no longer silently repoints a reference at a different step. Two values sharing a name is reported as a problem on both, rather than one quietly winning.

  Webhook triggers can be registered from the editor, which now shows the signing secret alongside the URL — without it a registered hook rejected every delivery. The secret is shown on request and never leaves the editor; reveal it again any time, it does not change.

  Problems are reported on the step that caused them, including the ones the daemon finds at save time, which used to appear only as a toast. A reference to a name nothing defines is a warning rather than an error, so a prompt containing `$HOME` no longer blocks saving.

- [#528](https://github.com/qlan-ro/mainframe/pull/528) [`bbbb5e8`](https://github.com/qlan-ro/mainframe/commit/bbbb5e88adfa92d132242ddb5a1387a2f741b365) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix live background work never showing in a session. The daemon never asked its
  background-task tracker which tasks were running, so the pill above the composer
  stayed empty and the session row showed no in-progress state while agents, bash
  tasks, or workflows ran. This was reported against a workflow because a workflow
  runs longest, but it affected every kind of background work.

  Also fix orphaned background tasks staying stuck "running" forever after the
  CLI process exits (a stopped session, or a CLI crash) — the daemon now stops
  every live task for that chat on exit, so the pill and in-progress state clear
  along with it.

- [#614](https://github.com/qlan-ro/mainframe/pull/614) [`20b795e`](https://github.com/qlan-ro/mainframe/commit/20b795e57bbccf9a00f01388f882f1ef898ae362) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix pre-release update checks by enabling HTTPS for GitHub release metadata.

- [#440](https://github.com/qlan-ro/mainframe/pull/440) [`7164eb1`](https://github.com/qlan-ro/mainframe/commit/7164eb161e7a0d295bf61aef8f894e9b8c4bc237) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix chat-transcript links doing nothing in the Tauri shell. The `opener:allow-open-url` capability was a bare permission string, which enables the command but grants no URL scope, so tauri-plugin-opener rejected every click. Scope it to http/https/mailto/tel plus the app schemes the markdown renderer linkifies (slack, vscode, cursor, zed, figma, linear, notion, …), and add a release-safety test that fails if the scope regresses to the bare string.

- [#507](https://github.com/qlan-ro/mainframe/pull/507) [`f83a776`](https://github.com/qlan-ro/mainframe/commit/f83a776c67e3235286e6f1caf2ad746bcd5a9b87) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Close four Codex routing gaps that dropped or mis-rendered content in the chat view.

  Diff-unavailable edits now fall back to a plain message instead of an empty `EditFileCard`. A `Task` item with no recorded subagent children still renders as a `TaskCard` rather than vanishing. `imageGeneration` items with an inline result now survive a chat reload instead of being dropped by history conversion. `webSearch` items are now routed to the existing `WebSearch` tool card (registered in `register-cards.ts`) in both the live stream and history reload, emitted as an already-complete tool-use/tool-result pair since Codex never sends a separate result event for it.

- [#530](https://github.com/qlan-ro/mainframe/pull/530) [`dd2f683`](https://github.com/qlan-ro/mainframe/commit/dd2f683638bc003cb8ed27bdc7040fae3eb2cbd6) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A session started with a slash command now gets a title. The daemon skipped its whole title path when the first message was a command, so the session stayed "Untitled" on every client, including the phone. It now derives the same fallback title from what you typed and replaces it with the generated summary moments later.

- [#505](https://github.com/qlan-ro/mainframe/pull/505) [`750844f`](https://github.com/qlan-ro/mainframe/commit/750844f3e39905c122f05fe298ecca92dc8ebf3c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Show a live "Compacting…" pill in the transcript that resolves into "Context compacted", for Claude and Codex.

- [#496](https://github.com/qlan-ro/mainframe/pull/496) [`305c5f7`](https://github.com/qlan-ro/mainframe/commit/305c5f79273a74d379b09493db990427b533db2b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Dependency refresh: Vite 8 + plugin-react 6 in the UI package, Electron 43, assistant-ui 0.14.27, CodeMirror patch pins, and in-range updates across the workspace. Removes the unused vscode-jsonrpc dependency from core. GitHub Actions bumped to checkout@v7, setup-node@v7, upload-artifact@v7, tauri-action@v1, and import-codesign-certs@v7.

  Drops Node 20 support: the engines floor is now Node 22.12+ and CI runs Node 22. That unblocks better-sqlite3 13 (now on N-API prebuilds, ending Electron rebuild pain), nanoid 6, and @testing-library/jest-dom 7 — all taken here.

  Held back deliberately: TypeScript 7 (typescript-eslint does not support it yet) and monaco-editor 0.56 (monaco-languageclient 10.x pins 0.55.1).

- [#450](https://github.com/qlan-ro/mainframe/pull/450) [`acf8aa1`](https://github.com/qlan-ro/mainframe/commit/acf8aa1b2fb43467286c56395a921c7513402db7) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix Automations panel popovers (add trigger, add step, token picker) rendering invisibly behind the panel's own backdrop. `AutomationsHost`'s overlay used `z-[4600]`, well above the `z-50` tier every Radix popover/dropdown in the app defaults to — so clicking "+ Add a trigger" or "+ Add step" opened the menu, just painted underneath the modal. Overlay now uses `z-50`, matching every other full-screen dialog in the app.

- [#426](https://github.com/qlan-ro/mainframe/pull/426) [`1afe5a6`](https://github.com/qlan-ro/mainframe/commit/1afe5a6dd5310e633125a6e7e694eb673bff3765) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix remote-daemon pairing: auth tokens now actually persist. `keyring 3.x` needs an explicit backend feature — without one it silently uses an in-memory mock store, so `daemon_token_get` always returned `None` and the renderer opened the daemon WebSocket with no `?token=`, getting rejected ("invalid or missing token"). The app looked "connected" (HTTP/health work) but never loaded projects/chats. Enable the real OS credential stores (`apple-native`, `windows-native`, `sync-secret-service`). No entitlement change needed — a signed, non-sandboxed macOS app accesses its own login-keychain items without `keychain-access-groups`.

  Also make token storage fail loudly: `daemon_token_set` now returns a `Result` instead of swallowing keyring write failures, and the Add-remote dialog surfaces a distinct "couldn't save the credential" error instead of reporting a paired-but-tokenless connection as success.

- [#411](https://github.com/qlan-ro/mainframe/pull/411) [`f3754e6`](https://github.com/qlan-ro/mainframe/commit/f3754e69e123930d4ec78604f6332632e81117f0) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix packaged Tauri daemon launch defaults so clean app launches use port 31415 and the default Mainframe data directory unless explicitly overridden.

- [#511](https://github.com/qlan-ro/mainframe/pull/511) [`e92e89e`](https://github.com/qlan-ro/mainframe/commit/e92e89e2a820f2389c59392ded94b03619ead16e) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix a stop→restart race in the launch manager: restarting a config while its previous process was still being torn down (SIGTERM grace window) was silently ignored, leaving the preview stuck on the stopped CTA. `start` now waits for the dying process to exit and then spawns fresh; only genuinely starting/running processes still skip the duplicate start.

- [#550](https://github.com/qlan-ro/mainframe/pull/550) [`421353a`](https://github.com/qlan-ro/mainframe/commit/421353ac1518fe3df53a95fa5d67759ec7c4385e) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A project whose directory is gone is now marked unavailable in the switcher, its sessions refuse to send with the real reason instead of failing silently, and the recovery card sits above the composer in the thread's sticky footer instead of at the top of the transcript, where it stayed visible but scrolled out of reach.

- [#529](https://github.com/qlan-ro/mainframe/pull/529) [`739b8d8`](https://github.com/qlan-ro/mainframe/commit/739b8d8e9baf1a808969fcb9e32c279703900c0a) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix the Claude adapter persisting session-scoped permission grants. It used to rewrite every permission update's destination to `.claude/settings.local.json` before echoing it back to the CLI, regardless of what the CLI itself declared — most damagingly for a permission-mode change, which landed as the project's new default mode. The adapter now forwards each update's declared destination as-is, with one added rule: a mode change is never forwarded to a persisting destination, so it can only ever apply to the running session.

  The same inverted rewrite is removed from the orphaned Node daemon (`packages/core`); its `setMode` guard was not ported there, since that daemon is unshipped and kept only for its `package.json` version.

  Entries this bug already wrote into `.claude/settings.local.json` — most notably a stray `defaultMode` — are not migrated or removed by this fix. If you see one you didn't set deliberately, delete it by hand.

- [#412](https://github.com/qlan-ro/mainframe/pull/412) [`704799b`](https://github.com/qlan-ro/mainframe/commit/704799b92dcd3341b729e3e6e06d761314af2312) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix the preview capture toolbar in the Tauri app. Inspect-element and region-capture never worked: the preview child webview loads a remote origin, so Tauri's ACL silently denied every callback it invoked (picker results, navigation tracking, external-link opening). Those four callbacks now live in an inlined `preview-bridge` plugin granted to `preview-*` webviews via a remote capability. Screenshot annotation showed a blank preview in packaged builds: the production CSP blocked `data:` images, hiding the freeze-frame backdrop and capture thumbnails — `img-src` now allows `data:`. The annotation dialog also rendered _behind_ the live preview: a recreated webview is shown by default, but the visibility hook's dedup cache still held the old webview's state and suppressed the `setVisible(false)` that hides it — so the native webview composited over the annotation UI until a reload. The cache now resets whenever the webview is recreated.

  The capture toolbar's inspect/region/screenshot state is also cleaned up: inspect and region are now mutually exclusive toggles (selecting one cancels the other, clicking the active one turns it off, and a completed pick clears it), and the Restart glyph no longer duplicates the URL-bar reload icon. "Open in browser" now opens the current preview URL in the OS browser instead of silently re-navigating the embedded webview, and "Clear cache" clears the webview's Cache-API/storage entries and reloads instead of doing a plain navigate. The toggle-off teardown and "Clear cache" are implemented on both hosts (Tauri and Electron); on Electron, Clear cache also reloads bypassing the HTTP cache. Separately, an empty Run surface now keeps its split/close controls instead of hiding them behind the picker.

- [#436](https://github.com/qlan-ro/mainframe/pull/436) [`a5afda5`](https://github.com/qlan-ro/mainframe/commit/a5afda52bf5d0951f3efb7e19e1f7f4c8307b77f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix the preview and external-file surfaces: out-of-project chat file paths now open read-only instead of erroring, reopened external files stay read-only, and the Tauri preview child-webview no longer races or leaks orphans on rapid create/destroy or device-toggle remounts.

- [#645](https://github.com/qlan-ro/mainframe/pull/645) [`5015858`](https://github.com/qlan-ro/mainframe/commit/5015858fbdcbc031a5e278d4d5bb365c73964d84) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Previewing a Mainframe dev server no longer hangs on "Connecting to the daemon". The nested app was mistaking the preview webview for the host app.

- [#510](https://github.com/qlan-ro/mainframe/pull/510) [`a8d1a56`](https://github.com/qlan-ro/mainframe/commit/a8d1a56129d30d88dc22901f59db0577b72dd326) Thanks [@doruchiulan](https://github.com/doruchiulan)! - PR 3 of the Rust-daemon cutover: the Tauri shell now boots the Rust `mainframe-daemon` by default. `MAINFRAME_DAEMON_IMPL=node` (or a persisted `daemonImpl: "node"` app setting) still selects the legacy Node sidecar as a rollback path until it's retired in PR 4 — this PR only flips the unset default from Node to Rust.

- [#488](https://github.com/qlan-ro/mainframe/pull/488) [`b2fe4da`](https://github.com/qlan-ro/mainframe/commit/b2fe4da7ef9f23e658d026d3d710b21189003350) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Close six functional gaps in the Rust daemon so it matches the Node daemon:

  - **Attachments**: images and files sent with a message were silently dropped (unported `processAttachments` stub); they now become inline image content and `<attached_file_path>` prefixes.
  - **Codex model catalog**: accept the `ultra` reasoning-effort variant; the codex `model/list` response no longer fails deserialization, so the catalog populates instead of staying empty.
  - **Suggestions**: `GET /api/projects/:id/suggestions` is ported and mounted (churn + TODO-scan starting points for the Welcome panel).
  - **External sessions**: the scan/import routes are wired through the ChatManager facade instead of returning 500, so external CLI sessions can be discovered and imported.
  - **Resume re-scan**: reopening a chat re-runs PR-URL detection, @-mention extraction, and plan/skill-file extraction, matching Node.
  - **Workspace trust**: `writeWorkspaceTrust` is ported and the trust-workspace command persists trust for the chat's worktree or project root.

- [#445](https://github.com/qlan-ro/mainframe/pull/445) [`d83749e`](https://github.com/qlan-ro/mainframe/commit/d83749e76ac48d5e87fbe1eaf539dea2908b084d) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Tauri shell gains the `MAINFRAME_DAEMON_IMPL` canary flag: `rust` spawns the ported Rust daemon as an externalBin sidecar (with login-shell PATH, bundled-LSP env, identical supervision); `node` (default) keeps the existing Node sidecar untouched. The Rust binary is opt-in at build time — default `bundle`/`tauri:build` stays Node-only, and `bundle:canary`/`tauri:build:canary` (via the `tauri.rust-canary.conf.json` overlay) produces the dual-daemon build. See `docs/rust-port/CUTOVER.md` for the signing/notarization gate before shipping the canary publicly.

- [#489](https://github.com/qlan-ro/mainframe/pull/489) [`458b48c`](https://github.com/qlan-ro/mainframe/commit/458b48c2fcec6c03ce298262e382e1d90a126391) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix the Rust daemon's process-group kill silently doing nothing on Linux. `kill -TERM -<pid>` without `--` is parsed as a signal spec by Linux `kill`, which exits 0 without delivering — so stopped launch children (and sweep targets) were never signalled and ran until natural exit. Both group-kill shell-outs now pass `--` before the negative pid.

- [#489](https://github.com/qlan-ro/mainframe/pull/489) [`458b48c`](https://github.com/qlan-ro/mainframe/commit/458b48c2fcec6c03ce298262e382e1d90a126391) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix the Rust daemon killing its own cloudflared tunnel moments after it connects. The tunnel manager stopped reading the child's stdout/stderr once the tunnel registered, closing the pipes; cloudflared died on SIGPIPE at its next log write (~100ms after "ready"). A drain task now keeps reading for the child's whole life, matching the Node daemon's persistent data handlers.

- [#521](https://github.com/qlan-ro/mainframe/pull/521) [`cde52fd`](https://github.com/qlan-ro/mainframe/commit/cde52fd3cc1649ffb56782cea1ba19f16caf50ca) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add the Setup Advisor's detection engine and rule catalog. The daemon can now fingerprint a project — languages, frameworks, testing and tooling configs, git host, project size — and match it against 76 recommendations spanning MCP servers, skills, hooks, subagents, and plugins. Each recommendation carries the evidence that earned it and where its command comes from, so a third-party install is a decision rather than a surprise. A read-only `GET /api/projects/{id}/automation-recommendations` route serves the report; parsing `pyproject.toml` for Python dependencies adds the `toml` crate (declared `0.8`, resolved 0.8.23) to `packages/core-rs`.

- [#563](https://github.com/qlan-ro/mainframe/pull/563) [`f906d18`](https://github.com/qlan-ro/mainframe/commit/f906d187ef1544514d7f21a482a3f1789cbd4b04) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Browse skills.sh from the Setup Advisor. The Skills section is now one list — the skills you have, then the registry's most-installed — with search covering the whole registry rather than the visible rows. An installed row reads "Installed" and swaps to Uninstall on hover, so no row offers to install something you already have; installing asks which scope on the Install button itself, at the moment you install. Two daemon routes back it, and the list degrades to search-only when the registry catalog can't be read, keeping your installed rows. Both reads report themselves: the list waits as skeletons rather than briefly offering to install skills you already have, and a refresh or a search marks the search field while it runs.

- [#563](https://github.com/qlan-ro/mainframe/pull/563) [`f906d18`](https://github.com/qlan-ro/mainframe/commit/f906d187ef1544514d7f21a482a3f1789cbd4b04) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Install and uninstall skills from the Setup Advisor's new Skills section, run through the `skills` CLI on the daemon host.

- [#442](https://github.com/qlan-ro/mainframe/pull/442) [`4eab7ed`](https://github.com/qlan-ro/mainframe/commit/4eab7ed094a70d8c39087fb0590ca65067783ae1) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Stop leaking the daemon on quit and fail loudly on port collisions. macOS quit paths (Cmd+Q, updater relaunch) end the run loop without destroying windows, so the window-Destroyed handler never killed the daemon — the orphan kept the port and the next launch's daemon died on EADDRINUSE with no log line, leaving the UI silently talking to an old, contract-skewed daemon. The Tauri shell now also kills the daemon on RunEvent::Exit, reaps the child (no zombie), and watches for unexpected daemon exits, surfacing them through daemon:status. The daemon surfaces bind failures as logged fatal errors and reports its pid via /health so a stale port owner can be identified with one curl.

- [#462](https://github.com/qlan-ro/mainframe/pull/462) [`c213f85`](https://github.com/qlan-ro/mainframe/commit/c213f851c2790a391ec576f2e319c9ff32fb98ac) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix drag-and-drop not working on the Tasks kanban board, and add drag visual feedback.

  Tauri's native window-level drag/drop interceptor is enabled by default (`dragDropEnabled`), which swallows a drag session before the page's HTML5 `dragstart`/`dragover`/`drop` listeners ever fire. The kanban board (`TaskCard`/`TaskColumn`) and the composer's file-attachment dropzone both use plain HTML5 DnD (no native Tauri file-drop API is used anywhere), so setting `"dragDropEnabled": false` on the main window unblocks both without touching any OS-level file-drop feature.

  While fixing this, `TaskCard` now dims to 50% opacity while being dragged, and `TaskColumn` highlights with a tinted background and ring while a drag hovers over it — feedback that was previously invisible because the drag never reached the page at all.

- [#533](https://github.com/qlan-ro/mainframe/pull/533) [`88f1da1`](https://github.com/qlan-ro/mainframe/commit/88f1da1a3f87f63a1f88322005c4f0ba024b8a73) Thanks [@doruchiulan](https://github.com/doruchiulan)! - `pnpm tauri:dev` now provisions the daemon sidecar when it is missing, so a checkout that has never built one starts instead of failing in `build.rs` with an unexplained missing-resource panic.

- [#545](https://github.com/qlan-ro/mainframe/pull/545) [`5240f4f`](https://github.com/qlan-ro/mainframe/commit/5240f4fb8e3bf6775fb798b899bff92d9099c30d) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Title generation now leaves evidence when it gives up. A chat still falls back to the deterministic title taken from its first message, but each of the five ways the model-generated title can fail — the CLI exiting non-zero, an unknown adapter, an adapter with no title model, a chat closed before the title arrived, and a reply that fails the length check — now writes a daemon log line naming the reason. The CLI's own error output is captured (capped at 1 KB) instead of discarded, and a non-zero exit is treated as a failure rather than as an empty title.

- [#583](https://github.com/qlan-ro/mainframe/pull/583) [`f2a9d0b`](https://github.com/qlan-ro/mainframe/commit/f2a9d0bb2891d766f5db603c8c47e4f7c7c50f52) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix remote daemons paired over plain http: the paired scheme is now persisted and honored everywhere the endpoint is rebuilt, so an http remote connects instead of silently becoming unreachable. Plain http is refused at pairing time for any host other than loopback, with a clear explanation before a pairing code is spent.

- [#663](https://github.com/qlan-ro/mainframe/pull/663) [`6429c50`](https://github.com/qlan-ro/mainframe/commit/6429c50fe1a04eeaec25386afed93083a6518219) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Centre the macOS traffic lights on the sidebar header row, and move the Update pill to sit beside them. The lights sat 5px below the row's 24px midline in packaged builds: macOS 26 renders the classic button metrics for binaries linked against SDK ≤ 15 (every release build — the CI runner is macos-14), where the cluster centre lands at y + 2, while a locally built dev app links SDK 26 and centres at y − 2. Tuning by eye against a dev window therefore misaligned every release. tauri.conf.json now carries the packaged-correct y (22) and tauri:dev patches it to 26, so both builds centre on the same midline.

- [#661](https://github.com/qlan-ro/mainframe/pull/661) [`d34ba53`](https://github.com/qlan-ro/mainframe/commit/d34ba5327db55bed792a9feb2d117ee8dc98ab53) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The macOS traffic lights no longer vanish when the window loses focus in a
  theme that differs from the system appearance. macOS draws the inactive
  buttons for the window's appearance, and with the overlay title bar their
  backdrop is the app content — dark-appearance inactive buttons are white,
  invisible on the light theme. The native window theme now tracks the app
  theme (`setWindowTheme` on the host bridge; System follows the OS).

- [#554](https://github.com/qlan-ro/mainframe/pull/554) [`2ae8e55`](https://github.com/qlan-ro/mainframe/commit/2ae8e55c2b101a520fa77c36a1016ae356237bf9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix the degraded-chat recovery card never appearing when a session's CLI
  transcript was deleted from disk. The daemon never checked whether a
  transcript actually existed, so a chat pointing at a missing transcript kept
  showing as healthy: no recovery card, and sending a message resumed the dead
  session id instead of resetting it first.

  Reconciliation now runs both when a chat's history loads and on the periodic
  background sweep, so a chat you're not currently viewing also picks up the
  "transcript deleted" state. Restoring the transcript file still clears the
  flag on the next reconciliation.

- [#453](https://github.com/qlan-ro/mainframe/pull/453) [`cbb7673`](https://github.com/qlan-ro/mainframe/commit/cbb76730cadc6b1437e556e9698f5382fe9fa415) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix stale frontend assets surviving app updates (root cause behind the "still broken" scrollbar reports on [#438](https://github.com/qlan-ro/mainframe/issues/438)/[#443](https://github.com/qlan-ro/mainframe/issues/443)/[#446](https://github.com/qlan-ro/mainframe/issues/446)).

  Tauri's asset protocol sends no `Cache-Control`/`ETag`/`Last-Modified` headers, and since the `tauri://` origin never changes between app versions, WKWebView's disk cache could keep serving `index.html` and its referenced JS/CSS from a pre-update session after an in-place update — with no way to tell it was stale. Three separate scrollbar-CSS fixes shipped correctly but kept getting masked by this. The main window is now built manually (`"create": false` in config) with `on_web_resource_request` attaching `Cache-Control: no-store` to every asset response, so each request always hits the current bundle.

- [#578](https://github.com/qlan-ro/mainframe/pull/578) [`0f1e979`](https://github.com/qlan-ro/mainframe/commit/0f1e979f601b8ee5467b593f4dbdb89b4f7e3ea8) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The daemon no longer discards a chat's events for the client that sent the
  message. A client that sends a message and only then subscribes to the chat
  used to lose its own message's events for that connection — there was no
  replay. The sending connection is now a subscriber of the chat it sends to,
  released as usual on unsubscribe or disconnect.
- Updated dependencies [[`ce1d38d`](https://github.com/qlan-ro/mainframe/commit/ce1d38dc1408d8d70a88eed870ed24db171e71d4), [`b717a3f`](https://github.com/qlan-ro/mainframe/commit/b717a3fe7313ec68efff25cdf6b1fe5c7eca9d52), [`1e376ba`](https://github.com/qlan-ro/mainframe/commit/1e376babf480d38b43d723cfbe32c18b78c226b3), [`cc4a2ad`](https://github.com/qlan-ro/mainframe/commit/cc4a2ad3ab43f6aff608b2a5860881b584397b5d), [`2288da2`](https://github.com/qlan-ro/mainframe/commit/2288da227cdcf7ee34830ca6d4b447809c778a5c), [`5ca7b08`](https://github.com/qlan-ro/mainframe/commit/5ca7b08e5725100ee5ea1cdb1fa58c197bdb0709), [`5ca7b08`](https://github.com/qlan-ro/mainframe/commit/5ca7b08e5725100ee5ea1cdb1fa58c197bdb0709), [`7f1daf4`](https://github.com/qlan-ro/mainframe/commit/7f1daf4b30e0855457ea5a1d1226e7339d9067a4), [`6ffd7ec`](https://github.com/qlan-ro/mainframe/commit/6ffd7eca28cbbfb269babe0b088b15402dfbb62f), [`030e4dc`](https://github.com/qlan-ro/mainframe/commit/030e4dccde96df128fcc92b8b2502318e0cd8911), [`0e747c2`](https://github.com/qlan-ro/mainframe/commit/0e747c29e5c69b915df5157812c3841318d74385), [`012e0b0`](https://github.com/qlan-ro/mainframe/commit/012e0b0d05cb7350935a0693c27a47a54b549794), [`3563760`](https://github.com/qlan-ro/mainframe/commit/35637600af77f33c530621ca7335384208bf0137), [`316adb2`](https://github.com/qlan-ro/mainframe/commit/316adb2bf2d2f81dac20eed21e09139485d00d0a), [`e2ed4bf`](https://github.com/qlan-ro/mainframe/commit/e2ed4bf33603fb378106cf9d4652551ffe6f0920), [`bbd080f`](https://github.com/qlan-ro/mainframe/commit/bbd080fb33cff1bbe1bcba417e5b09ab85486549), [`7164eb1`](https://github.com/qlan-ro/mainframe/commit/7164eb161e7a0d295bf61aef8f894e9b8c4bc237), [`a8ec7b1`](https://github.com/qlan-ro/mainframe/commit/a8ec7b1878df3f9562591ab070a90bff98e8a8d2), [`eed8395`](https://github.com/qlan-ro/mainframe/commit/eed8395fd4333047d3fb7d1278f47bd697d4554c), [`8d6573e`](https://github.com/qlan-ro/mainframe/commit/8d6573ea5c406d9f634edcf99cef8d16c86aa5cd), [`1191d5a`](https://github.com/qlan-ro/mainframe/commit/1191d5a38d014e25fc86bc0d5731ca62aabe3f6c), [`25ea938`](https://github.com/qlan-ro/mainframe/commit/25ea93843e5215a5c0a7b0b1f4ee7757b868be1c), [`a38f85f`](https://github.com/qlan-ro/mainframe/commit/a38f85fde5382c0e2c34543abaab08941fc470cd), [`79280c6`](https://github.com/qlan-ro/mainframe/commit/79280c665fc7165ed545980ba279ef398b1cc319), [`82f5198`](https://github.com/qlan-ro/mainframe/commit/82f5198fed58155ab76cdb8c3bbce0e373c2851f), [`f202afd`](https://github.com/qlan-ro/mainframe/commit/f202afd5f72c5da542eb81cc8b40792f9d82c4eb), [`6275932`](https://github.com/qlan-ro/mainframe/commit/6275932c03fdac43301363122dfbcb945951abf4), [`8691fa5`](https://github.com/qlan-ro/mainframe/commit/8691fa5534814a27fefacce6921847e43ee6b37f), [`4b6c048`](https://github.com/qlan-ro/mainframe/commit/4b6c048a9fdfac3eafee8d8beb76eb4bc59d0417), [`f83a776`](https://github.com/qlan-ro/mainframe/commit/f83a776c67e3235286e6f1caf2ad746bcd5a9b87), [`b1c083c`](https://github.com/qlan-ro/mainframe/commit/b1c083c0675166d87e0d89df94d37df6e7fdc3b6), [`08c03b1`](https://github.com/qlan-ro/mainframe/commit/08c03b1686ed860c340629975b9bdcd7d324c9aa), [`527f906`](https://github.com/qlan-ro/mainframe/commit/527f9068f291f64a6453f0f4b141b8994cb368d1), [`5add23b`](https://github.com/qlan-ro/mainframe/commit/5add23bc5e0b341a60de4c71d102a451e79829cd), [`012e0b0`](https://github.com/qlan-ro/mainframe/commit/012e0b0d05cb7350935a0693c27a47a54b549794), [`750844f`](https://github.com/qlan-ro/mainframe/commit/750844f3e39905c122f05fe298ecca92dc8ebf3c), [`fe027bc`](https://github.com/qlan-ro/mainframe/commit/fe027bc6648f60cdc9871ce06df421e938d8be86), [`9e1c67b`](https://github.com/qlan-ro/mainframe/commit/9e1c67be14d2954f75d91bf69023693909af7df6), [`31746db`](https://github.com/qlan-ro/mainframe/commit/31746db8e4bcc7cd2a9188077e2ec8bcb0b87a78), [`ca7cda3`](https://github.com/qlan-ro/mainframe/commit/ca7cda36edd6a4523d959c43e3d66718dc61f6ee), [`3479a7f`](https://github.com/qlan-ro/mainframe/commit/3479a7f9c772f1baa1da6d9ff4ecdf889b7d68b1), [`f3e63b6`](https://github.com/qlan-ro/mainframe/commit/f3e63b6e3151b2dcd76b0ed737a1e3734677369f), [`4ce69b3`](https://github.com/qlan-ro/mainframe/commit/4ce69b3a35c4078605716cd2153a2da303bff9be), [`280edfc`](https://github.com/qlan-ro/mainframe/commit/280edfca572c06095b89d775cf866c76a81f280f), [`305c5f7`](https://github.com/qlan-ro/mainframe/commit/305c5f79273a74d379b09493db990427b533db2b), [`cec67c4`](https://github.com/qlan-ro/mainframe/commit/cec67c4234d02f09996e707b9932a450d46570d8), [`107cff9`](https://github.com/qlan-ro/mainframe/commit/107cff978b41e8ffe0ec0eeebefd0577368e047e), [`2b65fc4`](https://github.com/qlan-ro/mainframe/commit/2b65fc440997fb91bcc901e45734e185ac2a4151), [`fe027bc`](https://github.com/qlan-ro/mainframe/commit/fe027bc6648f60cdc9871ce06df421e938d8be86), [`8c3c4b1`](https://github.com/qlan-ro/mainframe/commit/8c3c4b1cd1abdc012eaebfa41ad56180d3a9d56f), [`f2b0314`](https://github.com/qlan-ro/mainframe/commit/f2b0314f0586174d098b058c242be60a1e19f61b), [`17500db`](https://github.com/qlan-ro/mainframe/commit/17500dbad1159190da449bdfa775dead7c89da59), [`46ff525`](https://github.com/qlan-ro/mainframe/commit/46ff52532fd86a2fcccd982d51935dd9fdd8778d), [`9c724e6`](https://github.com/qlan-ro/mainframe/commit/9c724e6d3a87433b5e59ccab2b7064dde602772b), [`46ff525`](https://github.com/qlan-ro/mainframe/commit/46ff52532fd86a2fcccd982d51935dd9fdd8778d), [`e353dcf`](https://github.com/qlan-ro/mainframe/commit/e353dcf4529ef28c74a6011ede03346d92703faa), [`46ff525`](https://github.com/qlan-ro/mainframe/commit/46ff52532fd86a2fcccd982d51935dd9fdd8778d), [`9ca92ef`](https://github.com/qlan-ro/mainframe/commit/9ca92ef6fa1823f3466a9402c05152c60541b10f), [`3124305`](https://github.com/qlan-ro/mainframe/commit/31243059da3449a0f4ad8e7fbfacc44f2b773bc3), [`c37b2e0`](https://github.com/qlan-ro/mainframe/commit/c37b2e0fc4007b85dc0780bae132af7b56249515), [`2be9b43`](https://github.com/qlan-ro/mainframe/commit/2be9b43f1773a330e8cd3ef8e28798299a7c95b8), [`aa2dce6`](https://github.com/qlan-ro/mainframe/commit/aa2dce69b38621395466777eabb5e9d0088fd17a), [`20f3266`](https://github.com/qlan-ro/mainframe/commit/20f32662d1e1d4095fc5f0e4f426e97ed3f59ad3), [`faa4676`](https://github.com/qlan-ro/mainframe/commit/faa46762880b5da4f3bd77258972cc50c6553cc9), [`ed219f7`](https://github.com/qlan-ro/mainframe/commit/ed219f779e4d7cf9fced0792cbf82e117cbb8ec3), [`012e0b0`](https://github.com/qlan-ro/mainframe/commit/012e0b0d05cb7350935a0693c27a47a54b549794), [`012e0b0`](https://github.com/qlan-ro/mainframe/commit/012e0b0d05cb7350935a0693c27a47a54b549794), [`4a84d8c`](https://github.com/qlan-ro/mainframe/commit/4a84d8c993398258407d127b20dc2afd31db4b24), [`67bbe2e`](https://github.com/qlan-ro/mainframe/commit/67bbe2e31db47c4eb81375f41c1d52c1a93afa4a), [`05fab23`](https://github.com/qlan-ro/mainframe/commit/05fab235cc642f7e1b2827cfb554ac16c53aa6fc), [`17a2630`](https://github.com/qlan-ro/mainframe/commit/17a26309dd9369ac6a381642a5377cb0a81ad77e), [`9ca92ef`](https://github.com/qlan-ro/mainframe/commit/9ca92ef6fa1823f3466a9402c05152c60541b10f), [`dcbdc72`](https://github.com/qlan-ro/mainframe/commit/dcbdc72291800a1fe026f6b9e0ada95d6b415037), [`034ac5f`](https://github.com/qlan-ro/mainframe/commit/034ac5f147bd0327edc63db4d8d04c98244a3fd8), [`421353a`](https://github.com/qlan-ro/mainframe/commit/421353ac1518fe3df53a95fa5d67759ec7c4385e), [`ac1e24d`](https://github.com/qlan-ro/mainframe/commit/ac1e24da04fa7d215107c5083a1166320059e60a), [`7af8049`](https://github.com/qlan-ro/mainframe/commit/7af8049adc78cd16f748bc8a9e7a36e358697529), [`3e3ecbe`](https://github.com/qlan-ro/mainframe/commit/3e3ecbe3aa5536c1f1191a75caf10ad5451f1359), [`1a21bd0`](https://github.com/qlan-ro/mainframe/commit/1a21bd001a67ba8fb5d05d9b6fcb503e9053502e), [`09debb6`](https://github.com/qlan-ro/mainframe/commit/09debb6ee884b41836c8e06b40859c3a08b126c8), [`a679cb9`](https://github.com/qlan-ro/mainframe/commit/a679cb95b850796dec3498b5996a896ac5f73c39), [`e5480df`](https://github.com/qlan-ro/mainframe/commit/e5480dfa900b945ab32ddf4a0bc8cadf0b4b49a5), [`739b8d8`](https://github.com/qlan-ro/mainframe/commit/739b8d8e9baf1a808969fcb9e32c279703900c0a), [`d014308`](https://github.com/qlan-ro/mainframe/commit/d01430816d09011120ee446bb438ffe0a435e02d), [`704799b`](https://github.com/qlan-ro/mainframe/commit/704799b92dcd3341b729e3e6e06d761314af2312), [`a5afda5`](https://github.com/qlan-ro/mainframe/commit/a5afda52bf5d0951f3efb7e19e1f7f4c8307b77f), [`b1e1798`](https://github.com/qlan-ro/mainframe/commit/b1e179861f28e988a5a666252534c5110de88392), [`39daa55`](https://github.com/qlan-ro/mainframe/commit/39daa550646397b31943ab6f747ea8f1fa42948d), [`5015858`](https://github.com/qlan-ro/mainframe/commit/5015858fbdcbc031a5e278d4d5bb365c73964d84), [`4ae8393`](https://github.com/qlan-ro/mainframe/commit/4ae8393e69c93c2f2eabbaf75f7d19531089e0af), [`0a0cc88`](https://github.com/qlan-ro/mainframe/commit/0a0cc88a31f22a8742225540ce4d1f24d4819579), [`32ad349`](https://github.com/qlan-ro/mainframe/commit/32ad349cb61088b807f3da5ad46d4b603832c009), [`82c23ba`](https://github.com/qlan-ro/mainframe/commit/82c23ba06b9502b22935252114e2eaf1aec5749d), [`316adb2`](https://github.com/qlan-ro/mainframe/commit/316adb2bf2d2f81dac20eed21e09139485d00d0a), [`d83749e`](https://github.com/qlan-ro/mainframe/commit/d83749e76ac48d5e87fbe1eaf539dea2908b084d), [`7c4da91`](https://github.com/qlan-ro/mainframe/commit/7c4da91cd38efed5ae4f0299a1dc7ad52353f185), [`761367d`](https://github.com/qlan-ro/mainframe/commit/761367db526cc999dd8488ad24148ebe7a073bff), [`48de6cd`](https://github.com/qlan-ro/mainframe/commit/48de6cdc1217e2641d38ba85e612d73c8430382a), [`17f377d`](https://github.com/qlan-ro/mainframe/commit/17f377d9d1e4927ee2159d25386e1bffc92efdb1), [`373f085`](https://github.com/qlan-ro/mainframe/commit/373f085472643632c3ed01e9f0ffcef4de32fb61), [`48218b7`](https://github.com/qlan-ro/mainframe/commit/48218b7e4654ad592ad361b0c5c67fe27e57cf7f), [`b93d09e`](https://github.com/qlan-ro/mainframe/commit/b93d09ed257efc28f5d71bdfc7372ea8f9a669fc), [`7f1ebda`](https://github.com/qlan-ro/mainframe/commit/7f1ebdae1222011ae39226da13d99a140bba9c67), [`f799bc5`](https://github.com/qlan-ro/mainframe/commit/f799bc50aa7896001aebef589382922717469b1a), [`181bff0`](https://github.com/qlan-ro/mainframe/commit/181bff09a3e96560a128df3bc43c0a1dbef2851f), [`8189745`](https://github.com/qlan-ro/mainframe/commit/8189745d8deb596a8f9fc5480c88bb378f73ce51), [`ef2b51c`](https://github.com/qlan-ro/mainframe/commit/ef2b51c6fdde0f5f0e8649f86055f7856ba7d7af), [`cde52fd`](https://github.com/qlan-ro/mainframe/commit/cde52fd3cc1649ffb56782cea1ba19f16caf50ca), [`ae0d26d`](https://github.com/qlan-ro/mainframe/commit/ae0d26d035b2cb4b2bad3cf6bc40a621d4985977), [`8425ab4`](https://github.com/qlan-ro/mainframe/commit/8425ab4c8c52d4d7abdfc8a3d826c3fa0f8ecc6a), [`c8db301`](https://github.com/qlan-ro/mainframe/commit/c8db301b70304c5936444327565591ff4412eabf), [`7db6b53`](https://github.com/qlan-ro/mainframe/commit/7db6b535c6ac400833446816112388917964cd71), [`219ace1`](https://github.com/qlan-ro/mainframe/commit/219ace16e7be524b8282307dcd13e5b8f185e402), [`f906d18`](https://github.com/qlan-ro/mainframe/commit/f906d187ef1544514d7f21a482a3f1789cbd4b04), [`f906d18`](https://github.com/qlan-ro/mainframe/commit/f906d187ef1544514d7f21a482a3f1789cbd4b04), [`d428031`](https://github.com/qlan-ro/mainframe/commit/d428031ac7cc14c5cd0295632db3b4990c3a0691), [`13078f0`](https://github.com/qlan-ro/mainframe/commit/13078f02c34cecea7e46c7c8c79f4acfe743bf2d), [`3e3ecbe`](https://github.com/qlan-ro/mainframe/commit/3e3ecbe3aa5536c1f1191a75caf10ad5451f1359), [`5d6a0a3`](https://github.com/qlan-ro/mainframe/commit/5d6a0a31070c0783ce2cc70536ce5768682e7e10), [`4eab7ed`](https://github.com/qlan-ro/mainframe/commit/4eab7ed094a70d8c39087fb0590ca65067783ae1), [`0548660`](https://github.com/qlan-ro/mainframe/commit/054866036d2673751b3312aa3d87bb1a71047391), [`f6b4b36`](https://github.com/qlan-ro/mainframe/commit/f6b4b36d2a330b8da39dd27acc1f5894b1005613), [`84a3788`](https://github.com/qlan-ro/mainframe/commit/84a37888837a52096d8e6efb581ed1683332a3e4), [`012e0b0`](https://github.com/qlan-ro/mainframe/commit/012e0b0d05cb7350935a0693c27a47a54b549794), [`97d17f7`](https://github.com/qlan-ro/mainframe/commit/97d17f792d9769a69829d669daa67ac24c6c50d0), [`77eb70a`](https://github.com/qlan-ro/mainframe/commit/77eb70a6bc5024422fbfe6294f206c832e5b63d7), [`c213f85`](https://github.com/qlan-ro/mainframe/commit/c213f851c2790a391ec576f2e319c9ff32fb98ac), [`f3754e6`](https://github.com/qlan-ro/mainframe/commit/f3754e69e123930d4ec78604f6332632e81117f0), [`012e0b0`](https://github.com/qlan-ro/mainframe/commit/012e0b0d05cb7350935a0693c27a47a54b549794), [`84e28ef`](https://github.com/qlan-ro/mainframe/commit/84e28ef751338b9f237a2c84647d2dff00388c16), [`6722a60`](https://github.com/qlan-ro/mainframe/commit/6722a60c1e1999c5e53c10919e9b7b7f42584f7f), [`4ac8666`](https://github.com/qlan-ro/mainframe/commit/4ac86664cb9b5d61fc3270ddd1fdd795507fa19c), [`074f06c`](https://github.com/qlan-ro/mainframe/commit/074f06c33c941c7d8dcfa2ba71e939a6c466dc61), [`fbf7f08`](https://github.com/qlan-ro/mainframe/commit/fbf7f0866550d0b62edf2b17a8478667d1b66ed9), [`2b648e8`](https://github.com/qlan-ro/mainframe/commit/2b648e8b26e33465f0fc5f60c0253a648d3aa600), [`4e0e305`](https://github.com/qlan-ro/mainframe/commit/4e0e305214495be90447fb0fc4c73361fd4119bb), [`c06fc02`](https://github.com/qlan-ro/mainframe/commit/c06fc02a5da65c7e735ec92e385b5c808c1f53df), [`69aad41`](https://github.com/qlan-ro/mainframe/commit/69aad410a149b9e608eb5b996a06b2fbabccc314), [`4c9671d`](https://github.com/qlan-ro/mainframe/commit/4c9671dcbef9e2f6bd24a26e26a797b219bbdbab), [`b614ae9`](https://github.com/qlan-ro/mainframe/commit/b614ae9bc59653f40b5415fee952f075b2eba9d6), [`f2a9d0b`](https://github.com/qlan-ro/mainframe/commit/f2a9d0bb2891d766f5db603c8c47e4f7c7c50f52), [`aeee900`](https://github.com/qlan-ro/mainframe/commit/aeee9008a8c1a7a7a8a973906e537f9ee07779c9), [`5378940`](https://github.com/qlan-ro/mainframe/commit/5378940150537f7ee721374aec81c913d1ae26c9), [`010a14c`](https://github.com/qlan-ro/mainframe/commit/010a14c4485d1315f733c2210b429663011e6ccc), [`3f63f15`](https://github.com/qlan-ro/mainframe/commit/3f63f157ffc966af0e3c0e805252beb5c5e24e1f), [`34a8780`](https://github.com/qlan-ro/mainframe/commit/34a8780d06070c05a56406c04c444863a0f25232), [`4576784`](https://github.com/qlan-ro/mainframe/commit/4576784d88678e285be80dd5ffd78bf7282db8b0), [`12a4d83`](https://github.com/qlan-ro/mainframe/commit/12a4d83a2fdb9ca688c37fc07c264bb5e1335a9c), [`ec7cca7`](https://github.com/qlan-ro/mainframe/commit/ec7cca73c60c238cec57f5e1606377a21751314b), [`6429c50`](https://github.com/qlan-ro/mainframe/commit/6429c50fe1a04eeaec25386afed93083a6518219), [`d34ba53`](https://github.com/qlan-ro/mainframe/commit/d34ba5327db55bed792a9feb2d117ee8dc98ab53), [`2077f7c`](https://github.com/qlan-ro/mainframe/commit/2077f7c2340fd01fdd2abe775d8a345c4afc4f9e), [`58b017f`](https://github.com/qlan-ro/mainframe/commit/58b017f57d7edc57ba277201c114201288d78975), [`ffa0020`](https://github.com/qlan-ro/mainframe/commit/ffa00201b9be4d794f17571f3ddce5fefb57dce3), [`d1023b0`](https://github.com/qlan-ro/mainframe/commit/d1023b04856eb740f7395dbf377c7edbeceaabb6), [`f4c77d4`](https://github.com/qlan-ro/mainframe/commit/f4c77d47241645b41c70c32dcb0f1b9b0727d886), [`77eb70a`](https://github.com/qlan-ro/mainframe/commit/77eb70a6bc5024422fbfe6294f206c832e5b63d7), [`7127094`](https://github.com/qlan-ro/mainframe/commit/7127094834d0d13a3920ccaf8fa9cac4de0018ee), [`980a5fc`](https://github.com/qlan-ro/mainframe/commit/980a5fc17be65018b70c213866c9464c28568cc9), [`980a5fc`](https://github.com/qlan-ro/mainframe/commit/980a5fc17be65018b70c213866c9464c28568cc9), [`7176cca`](https://github.com/qlan-ro/mainframe/commit/7176ccaccfd3d9edd0d553f755f83630b286559d), [`41c87af`](https://github.com/qlan-ro/mainframe/commit/41c87af258415f88863a72df4a49b5ebfb045866), [`a49f893`](https://github.com/qlan-ro/mainframe/commit/a49f893e60d934b621488f6f9b9aa58fdeaa9df2), [`5767796`](https://github.com/qlan-ro/mainframe/commit/5767796745e98c42a97f264fa67a9ab87aad2095), [`4218e89`](https://github.com/qlan-ro/mainframe/commit/4218e8941da57b79301f0e5ba87c7cb86ce08073), [`db6a25d`](https://github.com/qlan-ro/mainframe/commit/db6a25d4f1725447842b5ad35df152d6854caeda), [`5f7fdca`](https://github.com/qlan-ro/mainframe/commit/5f7fdcaaef0c5b5a0b2624cc6d1037a70d1b4dbc), [`5f7fdca`](https://github.com/qlan-ro/mainframe/commit/5f7fdcaaef0c5b5a0b2624cc6d1037a70d1b4dbc), [`f2fa02c`](https://github.com/qlan-ro/mainframe/commit/f2fa02c9312719951eef2f2a7384deb1476f98ef)]:
  - @qlan-ro/mainframe-ui@2.0.0


### Major Changes

- [#398](https://github.com/qlan-ro/mainframe/pull/398) [`17a2630`](https://github.com/qlan-ro/mainframe/commit/17a26309dd9369ac6a381642a5377cb0a81ad77e) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Mainframe 2.0 — Tauri desktop shell.

  Ships the Tauri 2 desktop app (`@qlan-ro/mainframe-app-tauri`) alongside the
  existing Electron shell. The React renderer moves into a shared
  `@qlan-ro/mainframe-ui` package consumed by both shells, the daemon ships as a
  bundled Node sidecar, and the UI is rebuilt on assistant-ui + shadcn/ui. Also
  includes the workflows engine, remote-daemon support, and a browser-mode
  Playwright e2e suite.

### Minor Changes

- [#522](https://github.com/qlan-ro/mainframe/pull/522) [`5ca7b08`](https://github.com/qlan-ro/mainframe/commit/5ca7b08e5725100ee5ea1cdb1fa58c197bdb0709) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Teach automations three things the editor will need: a `set_variable` step that names a value once and reuses it downstream, `once` schedules that fire at a single moment instead of on a repeating pattern, and webhook triggers that carry their registration. Variables resolve by scope, so a name set inside a repeat belongs to that repeat and does not leak to later steps. The engine, the scheduler, and the shared types all understand them; the editor UI for authoring them lands separately.

- [#522](https://github.com/qlan-ro/mainframe/pull/522) [`5ca7b08`](https://github.com/qlan-ro/mainframe/commit/5ca7b08e5725100ee5ea1cdb1fa58c197bdb0709) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Rebuild the automations editor around values you can name and reuse. Every text field in an automation now accepts `$name` references through the same picker, a Set value step names a result once so later steps can use it, and renaming that value rewrites every step that referred to it. Write `${name}` where a bare `$name` would run into surrounding text, as in `todo/${id}`.

  Each step that produces a value carries its own name, so reordering steps no longer silently repoints a reference at a different step. Two values sharing a name is reported as a problem on both, rather than one quietly winning.

  Webhook triggers can be registered from the editor, which now shows the signing secret alongside the URL — without it a registered hook rejected every delivery. The secret is shown on request and never leaves the editor; reveal it again any time, it does not change.

  Problems are reported on the step that caused them, including the ones the daemon finds at save time, which used to appear only as a toast. A reference to a name nothing defines is a warning rather than an error, so a prompt containing `$HOME` no longer blocks saving.

- [#465](https://github.com/qlan-ro/mainframe/pull/465) [`6ffd7ec`](https://github.com/qlan-ro/mainframe/commit/6ffd7eca28cbbfb269babe0b088b15402dfbb62f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Automations: add a read-only details view (Overview/Runs tabs, reached by clicking a library row) and make project scoping real. Automations now save non-configurably to the session's active project — the scope toggle is gone, the library filters to it, and Agent steps inherit it automatically with a real branch picker for their worktree's base branch. Also: removed the non-functional per-tool auto-approve chips (permission mode already covers this), added a short inline explanation for the agent step's "Result" token, and replaced the hardcoded model list with the live provider/model catalog.

- [#448](https://github.com/qlan-ro/mainframe/pull/448) [`030e4dc`](https://github.com/qlan-ro/mainframe/commit/030e4dccde96df128fcc92b8b2502318e0cd8911) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Replace v1 YAML workflows with Automations v2 (new /api/automations surface; /api/workflows removed).

- [#425](https://github.com/qlan-ro/mainframe/pull/425) [`0e747c2`](https://github.com/qlan-ro/mainframe/commit/0e747c29e5c69b915df5157812c3841318d74385) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Surface background work (subagents, background bash tasks, workflows) in the working indicator: the tracker registers every CLI task kind, `enrichChat` broadens the sidebar 'working' state and attaches a `backgroundActivity` payload, drain turns re-enter 'working', and a new BackgroundActivityBar chip above the composer lists live tasks.

- [#634](https://github.com/qlan-ro/mainframe/pull/634) [`a8ec7b1`](https://github.com/qlan-ro/mainframe/commit/a8ec7b1878df3f9562591ab070a90bff98e8a8d2) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add the Claude CLI's native `auto` permission mode as a fourth, capability-gated execution mode. The composer picker, provider settings, automations Ask-Agent chip, and plan gate all offer Auto for adapters that advertise it, letting Claude decide which actions need approval without leaving Mainframe's permission gate.

- [#430](https://github.com/qlan-ro/mainframe/pull/430) [`08c03b1`](https://github.com/qlan-ro/mainframe/commit/08c03b1686ed860c340629975b9bdcd7d324c9aa) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Make chat title generation adapter-aware and import Codex sessions from disk. Title generation now runs behind an optional `Adapter.generateTitle` (Claude implements it; Codex keeps its deterministic first-message title instead of cross-spawning the `claude` binary). Codex external-session import scans the rollout JSONL files under `~/.codex/sessions` — matching a session to a project by its recorded `cwd` — so sessions started outside Mainframe show up too.

- [#424](https://github.com/qlan-ro/mainframe/pull/424) [`280edfc`](https://github.com/qlan-ro/mainframe/commit/280edfca572c06095b89d775cf866c76a81f280f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Detect deleted CLI transcripts and unify degraded-chat recovery: a persisted `transcriptMissing` flag (new `transcript_missing` column) reconciled on history load and on the periodic scan, a typed `{ messages, transcriptMissing }` history payload, recovery routes (recreate-worktree, continue-here, continue-in-project-root), and one degraded-chat card in the thread replacing the composer worktree banner, with a unified sidebar marker.

- [#466](https://github.com/qlan-ro/mainframe/pull/466) [`20f3266`](https://github.com/qlan-ro/mainframe/commit/20f32662d1e1d4095fc5f0e4f426e97ed3f59ad3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Hide automation-created chats from the default sessions list. `ask_agent` steps now stamp the new chat with `automationRunId`, and the daemon excludes those chats from the default `/api/chats` list — they remain reachable directly (e.g. "Open agent chat" from a workflow run).

- [#536](https://github.com/qlan-ro/mainframe/pull/536) [`dcbdc72`](https://github.com/qlan-ro/mainframe/commit/dcbdc72291800a1fe026f6b9e0ada95d6b415037) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Reference another session from the composer with `@`.

  Typing `@` in the composer now offers other sessions in the project alongside files and agents. Picking one inserts `@label`; sending the message prepends a reference line carrying the session's transcript path, and the sent message renders the mention as a chip instead of the raw path. Session titles are now derived from what the message showed the reader, so neither a reference line nor a preview-capture block can leak into a sidebar title.

- [#480](https://github.com/qlan-ro/mainframe/pull/480) [`0a0cc88`](https://github.com/qlan-ro/mainframe/commit/0a0cc88a31f22a8742225540ce4d1f24d4819579) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add an ambient provider-quota indicator to the sidebar footer, showing headroom for Claude and Codex's account-wide rate-limit windows. Each row surfaces the tightest active window as a ring, percentage, and relative reset time, turning amber then red as it nears the wall; clicking it opens a popover listing every window (session, weekly, and Claude's model-scoped weekly windows) with absolute reset timestamps and a manual refresh. Claude quota comes from a stateless `claude -p "/usage"` pull plus the `rate_limit_event` push; Codex from the `account/rateLimits/updated` push and on-demand `rateLimits/read` pull. Numbers are always the provider's own authoritative figures — never a local estimate — and fail closed to a "quota unknown" state when data is stale, expired, or the signed-in account can't be identified, so a provider swap never shows the wrong account's headroom. State persists across daemon restarts and behaves identically under the Node and Rust (`core-rs`) daemon implementations.

- [#464](https://github.com/qlan-ro/mainframe/pull/464) [`ef2b51c`](https://github.com/qlan-ro/mainframe/commit/ef2b51c6fdde0f5f0e8649f86055f7856ba7d7af) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add a global "Default provider" setting (Settings → Providers) that picks which adapter seeds new chats, replacing the hardcoded Claude default. Also fix the top-level "Providers" nav item showing a blank pane until a specific provider was picked underneath it — it now auto-selects the first installed adapter.

- [#521](https://github.com/qlan-ro/mainframe/pull/521) [`cde52fd`](https://github.com/qlan-ro/mainframe/commit/cde52fd3cc1649ffb56782cea1ba19f16caf50ca) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add the Setup Advisor's detection engine and rule catalog. The daemon can now fingerprint a project — languages, frameworks, testing and tooling configs, git host, project size — and match it against 76 recommendations spanning MCP servers, skills, hooks, subagents, and plugins. Each recommendation carries the evidence that earned it and where its command comes from, so a third-party install is a decision rather than a surprise. A read-only `GET /api/projects/{id}/automation-recommendations` route serves the report; parsing `pyproject.toml` for Python dependencies adds the `toml` crate (declared `0.8`, resolved 0.8.23) to `packages/core-rs`.

- [#563](https://github.com/qlan-ro/mainframe/pull/563) [`f906d18`](https://github.com/qlan-ro/mainframe/commit/f906d187ef1544514d7f21a482a3f1789cbd4b04) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Browse skills.sh from the Setup Advisor. The Skills section is now one list — the skills you have, then the registry's most-installed — with search covering the whole registry rather than the visible rows. An installed row reads "Installed" and swaps to Uninstall on hover, so no row offers to install something you already have; installing asks which scope on the Install button itself, at the moment you install. Two daemon routes back it, and the list degrades to search-only when the registry catalog can't be read, keeping your installed rows. Both reads report themselves: the list waits as skeletons rather than briefly offering to install skills you already have, and a refresh or a search marks the search field while it runs.

- [#563](https://github.com/qlan-ro/mainframe/pull/563) [`f906d18`](https://github.com/qlan-ro/mainframe/commit/f906d187ef1544514d7f21a482a3f1789cbd4b04) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Install and uninstall skills from the Setup Advisor's new Skills section, run through the `skills` CLI on the daemon host.

- [#523](https://github.com/qlan-ro/mainframe/pull/523) [`13078f0`](https://github.com/qlan-ro/mainframe/commit/13078f02c34cecea7e46c7c8c79f4acfe743bf2d) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Turn two things agents write into chat into things you can act on. A slash instruction in an assistant message becomes a chip that adds the instruction to the composer or opens a new session prefilled with it — neither sends, so you still decide. A localhost URL becomes a chip that opens the link when the daemon is your own machine, and offers to tunnel the port when it isn't, so a dev server running on a remote daemon is one click away instead of an SSH session. Tunnels are listed in the remote-access pane with a stop control, and they close when the chat's scope does.

- [#551](https://github.com/qlan-ro/mainframe/pull/551) [`4e0e305`](https://github.com/qlan-ro/mainframe/commit/4e0e305214495be90447fb0fc4c73361fd4119bb) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Claude Code workflow runs now show their phases, agents and totals in a details panel, reachable from the transcript and the background-activity popover.

- [#548](https://github.com/qlan-ro/mainframe/pull/548) [`4c9671d`](https://github.com/qlan-ro/mainframe/commit/4c9671dcbef9e2f6bd24a26e26a797b219bbdbab) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Claude's attention requests now raise a Mainframe notification, including a native desktop banner, with a new Chat setting to turn them off.

- [#458](https://github.com/qlan-ro/mainframe/pull/458) [`41c87af`](https://github.com/qlan-ro/mainframe/commit/41c87af258415f88863a72df4a49b5ebfb045866) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add an update channel setting (Stable / Pre-release) in Settings → General. Electron respects it via `electron-updater`'s `allowPrerelease`; Tauri resolves the newest published GitHub release directly for the pre-release channel, since its updater has no built-in concept of channels.

- [#520](https://github.com/qlan-ro/mainframe/pull/520) [`5f7fdca`](https://github.com/qlan-ro/mainframe/commit/5f7fdcaaef0c5b5a0b2624cc6d1037a70d1b4dbc) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Offer to move a session into a worktree the agent just created. When an agent adds a worktree mid-session, the composer surfaces it as an offer: accept and the session rebinds and restarts there, dismiss and it stays dismissed for that chat. Sessions already isolated in a worktree can move to another one from the existing worktree popover.

### Patch Changes

- [#629](https://github.com/qlan-ro/mainframe/pull/629) [`ce1d38d`](https://github.com/qlan-ro/mainframe/commit/ce1d38dc1408d8d70a88eed870ed24db171e71d4) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Stop showing a padlock on providers that are installed. The boot snapshot reports every adapter as uninstalled when the CLI probe outruns the daemon's 2s cap, and the follow-up catalog event refreshed the models without clearing that flag — so a brand-new session could offer Claude's full model list while both provider tabs sat disabled. The event now carries the probe's verdict, and the client applies it.

- [#441](https://github.com/qlan-ro/mainframe/pull/441) [`b717a3f`](https://github.com/qlan-ro/mainframe/commit/b717a3fe7313ec68efff25cdf6b1fe5c7eca9d52) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Keep adapter model catalogs aligned with installed CLIs: Codex discovery now uses the configured executable, unset Codex models inherit the account default, Claude removes the explicit alias that duplicates its semantic default, and stale saved provider defaults no longer leak raw model ids into new chats.

- [#579](https://github.com/qlan-ro/mainframe/pull/579) [`feebc74`](https://github.com/qlan-ro/mainframe/commit/feebc74c25681719d71d9eb7ecf99768735d92c8) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Agent descriptions in the `@` picker come from frontmatter instead of rendering `---`.

- [#543](https://github.com/qlan-ro/mainframe/pull/543) [`25ea938`](https://github.com/qlan-ro/mainframe/commit/25ea93843e5215a5c0a7b0b1f4ee7757b868be1c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Offer the models a locally running CLIProxyAPI serves as selectable Claude-adapter models. When the proxy answers on `127.0.0.1:8317`, its catalog is merged into the Claude adapter's under `cliproxy/`-namespaced ids and appears in the composer's model picker under a "CLIProxyAPI" section, below the native Claude models. Entries read like the native ones — "OpenAI - GPT 5.6 Sol", not `gpt-5.6-sol`, with a caption naming the cut of the model and the account that answers for it — and the section is ordered by provider, then capability, instead of however the proxy happened to list them. Picking one spawns the same `claude` CLI against the proxy — `ANTHROPIC_BASE_URL` and `ANTHROPIC_AUTH_TOKEN` point the child at the endpoint, `ANTHROPIC_DEFAULT_HAIKU_MODEL`/`ANTHROPIC_SMALL_FAST_MODEL` give it a background model the proxy actually serves, and any inherited `ANTHROPIC_API_KEY` is removed so the session can't fall back to the real account.

  The proxy's API key is read from its own config file at spawn time and never stored in Mainframe's database or the OS keyring; set `MAINFRAME_CLIPROXY_CONFIG` if the config lives outside the standard Homebrew paths. Rate-limit events from a proxy session no longer update the Anthropic quota indicator, which measures a subscription the session isn't billing. Switching a chat between a proxy model and a native one respawns the CLI instead of hot-swapping the model, since the endpoint changes with it.

  Nothing changes when no proxy is running: the group is absent from the picker, and the Providers settings pane reports it as not detected. Title generation and account quota deliberately stay on the real Anthropic account.

- [#496](https://github.com/qlan-ro/mainframe/pull/496) [`305c5f7`](https://github.com/qlan-ro/mainframe/commit/305c5f79273a74d379b09493db990427b533db2b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Dependency refresh: Vite 8 + plugin-react 6 in the UI package, Electron 43, assistant-ui 0.14.27, CodeMirror patch pins, and in-range updates across the workspace. Removes the unused vscode-jsonrpc dependency from core. GitHub Actions bumped to checkout@v7, setup-node@v7, upload-artifact@v7, tauri-action@v1, and import-codesign-certs@v7.

  Drops Node 20 support: the engines floor is now Node 22.12+ and CI runs Node 22. That unblocks better-sqlite3 13 (now on N-API prebuilds, ending Electron rebuild pain), nanoid 6, and @testing-library/jest-dom 7 — all taken here.

  Held back deliberately: TypeScript 7 (typescript-eslint does not support it yet) and monaco-editor 0.56 (monaco-languageclient 10.x pins 0.55.1).

- [#423](https://github.com/qlan-ro/mainframe/pull/423) [`9c724e6`](https://github.com/qlan-ro/mainframe/commit/9c724e6d3a87433b5e59ccab2b7064dde602772b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix the context meter over-reporting (stuck near 100%): persist the CLI-reported context totals on the chat row and prefer them over the catalog-window estimate; resolve probed model windows via each entry's own resolvedModel; stop subagent, synthetic zero-usage, and cumulative result usage from corrupting the stored context size.

- [#550](https://github.com/qlan-ro/mainframe/pull/550) [`421353a`](https://github.com/qlan-ro/mainframe/commit/421353ac1518fe3df53a95fa5d67759ec7c4385e) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A project whose directory is gone is now marked unavailable in the switcher, its sessions refuse to send with the real reason instead of failing silently, and the recovery card sits above the composer in the thread's sticky footer instead of at the top of the transcript, where it stayed visible but scrolled out of reach.

- [#538](https://github.com/qlan-ro/mainframe/pull/538) [`1a21bd0`](https://github.com/qlan-ro/mainframe/commit/1a21bd001a67ba8fb5d05d9b6fcb503e9053502e) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Offer the older Claude models the CLI's own picker hides. The probed catalog is now merged with a curated list of models the API still serves — Opus 4.8/4.7/4.6/4.5/4.1 and Sonnet 4.6/4.5 — deduped against the probe by id and resolved alias. They appear under an "Older models" label in the composer's provider/model picker, and the static fallback catalog drops every retired id.

  Every model's context window, effort ladder and fast-mode flag is now taken from the CLI's own model registry instead of inferred from its family, correcting the 1M window on Opus 4.8/4.7, the xhigh effort level on Sonnet 5, and the effort ladders on Opus 4.6/4.5/4.1 and Sonnet 4.5.

- [#436](https://github.com/qlan-ro/mainframe/pull/436) [`a5afda5`](https://github.com/qlan-ro/mainframe/commit/a5afda52bf5d0951f3efb7e19e1f7f4c8307b77f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix the preview and external-file surfaces: out-of-project chat file paths now open read-only instead of erroring, reopened external files stay read-only, and the Tauri preview child-webview no longer races or leaks orphans on rapid create/destroy or device-toggle remounts.

- [#583](https://github.com/qlan-ro/mainframe/pull/583) [`f2a9d0b`](https://github.com/qlan-ro/mainframe/commit/f2a9d0bb2891d766f5db603c8c47e4f7c7c50f52) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix remote daemons paired over plain http: the paired scheme is now persisted and honored everywhere the endpoint is rebuilt, so an http remote connects instead of silently becoming unreachable. Plain http is refused at pairing time for any host other than loopback, with a clear explanation before a pairing code is spent.

- [#661](https://github.com/qlan-ro/mainframe/pull/661) [`d34ba53`](https://github.com/qlan-ro/mainframe/commit/d34ba5327db55bed792a9feb2d117ee8dc98ab53) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The macOS traffic lights no longer vanish when the window loses focus in a
  theme that differs from the system appearance. macOS draws the inactive
  buttons for the window's appearance, and with the overlay title bar their
  backdrop is the app content — dark-appearance inactive buttons are white,
  invisible on the light theme. The native window theme now tracks the app
  theme (`setWindowTheme` on the host bridge; System follows the OS).

- [#585](https://github.com/qlan-ro/mainframe/pull/585) [`7176cca`](https://github.com/qlan-ro/mainframe/commit/7176ccaccfd3d9edd0d553f755f83630b286559d) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add the `ultra` reasoning-effort level so the composer can offer and persist it.


### Major Changes

- [#398](https://github.com/qlan-ro/mainframe/pull/398) [`17a2630`](https://github.com/qlan-ro/mainframe/commit/17a26309dd9369ac6a381642a5377cb0a81ad77e) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Mainframe 2.0 — Tauri desktop shell.

  Ships the Tauri 2 desktop app (`@qlan-ro/mainframe-app-tauri`) alongside the
  existing Electron shell. The React renderer moves into a shared
  `@qlan-ro/mainframe-ui` package consumed by both shells, the daemon ships as a
  bundled Node sidecar, and the UI is rebuilt on assistant-ui + shadcn/ui. Also
  includes the workflows engine, remote-daemon support, and a browser-mode
  Playwright e2e suite.

### Minor Changes

- [#522](https://github.com/qlan-ro/mainframe/pull/522) [`5ca7b08`](https://github.com/qlan-ro/mainframe/commit/5ca7b08e5725100ee5ea1cdb1fa58c197bdb0709) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Rebuild the automations editor around values you can name and reuse. Every text field in an automation now accepts `$name` references through the same picker, a Set value step names a result once so later steps can use it, and renaming that value rewrites every step that referred to it. Write `${name}` where a bare `$name` would run into surrounding text, as in `todo/${id}`.

  Each step that produces a value carries its own name, so reordering steps no longer silently repoints a reference at a different step. Two values sharing a name is reported as a problem on both, rather than one quietly winning.

  Webhook triggers can be registered from the editor, which now shows the signing secret alongside the URL — without it a registered hook rejected every delivery. The secret is shown on request and never leaves the editor; reveal it again any time, it does not change.

  Problems are reported on the step that caused them, including the ones the daemon finds at save time, which used to appear only as a toast. A reference to a name nothing defines is a warning rather than an error, so a prompt containing `$HOME` no longer blocks saving.

- [#465](https://github.com/qlan-ro/mainframe/pull/465) [`6ffd7ec`](https://github.com/qlan-ro/mainframe/commit/6ffd7eca28cbbfb269babe0b088b15402dfbb62f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Automations: add a read-only details view (Overview/Runs tabs, reached by clicking a library row) and make project scoping real. Automations now save non-configurably to the session's active project — the scope toggle is gone, the library filters to it, and Agent steps inherit it automatically with a real branch picker for their worktree's base branch. Also: removed the non-functional per-tool auto-approve chips (permission mode already covers this), added a short inline explanation for the agent step's "Result" token, and replaced the hardcoded model list with the live provider/model catalog.

- [#448](https://github.com/qlan-ro/mainframe/pull/448) [`030e4dc`](https://github.com/qlan-ro/mainframe/commit/030e4dccde96df128fcc92b8b2502318e0cd8911) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Replace v1 YAML workflows with Automations v2 (new /api/automations surface; /api/workflows removed).

- [#425](https://github.com/qlan-ro/mainframe/pull/425) [`0e747c2`](https://github.com/qlan-ro/mainframe/commit/0e747c29e5c69b915df5157812c3841318d74385) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Surface background work (subagents, background bash tasks, workflows) in the working indicator: the tracker registers every CLI task kind, `enrichChat` broadens the sidebar 'working' state and attaches a `backgroundActivity` payload, drain turns re-enter 'working', and a new BackgroundActivityBar chip above the composer lists live tasks.

- [#634](https://github.com/qlan-ro/mainframe/pull/634) [`a8ec7b1`](https://github.com/qlan-ro/mainframe/commit/a8ec7b1878df3f9562591ab070a90bff98e8a8d2) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add the Claude CLI's native `auto` permission mode as a fourth, capability-gated execution mode. The composer picker, provider settings, automations Ask-Agent chip, and plan gate all offer Auto for adapters that advertise it, letting Claude decide which actions need approval without leaving Mainframe's permission gate.

- [#543](https://github.com/qlan-ro/mainframe/pull/543) [`25ea938`](https://github.com/qlan-ro/mainframe/commit/25ea93843e5215a5c0a7b0b1f4ee7757b868be1c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Offer the models a locally running CLIProxyAPI serves as selectable Claude-adapter models. When the proxy answers on `127.0.0.1:8317`, its catalog is merged into the Claude adapter's under `cliproxy/`-namespaced ids and appears in the composer's model picker under a "CLIProxyAPI" section, below the native Claude models. Entries read like the native ones — "OpenAI - GPT 5.6 Sol", not `gpt-5.6-sol`, with a caption naming the cut of the model and the account that answers for it — and the section is ordered by provider, then capability, instead of however the proxy happened to list them. Picking one spawns the same `claude` CLI against the proxy — `ANTHROPIC_BASE_URL` and `ANTHROPIC_AUTH_TOKEN` point the child at the endpoint, `ANTHROPIC_DEFAULT_HAIKU_MODEL`/`ANTHROPIC_SMALL_FAST_MODEL` give it a background model the proxy actually serves, and any inherited `ANTHROPIC_API_KEY` is removed so the session can't fall back to the real account.

  The proxy's API key is read from its own config file at spawn time and never stored in Mainframe's database or the OS keyring; set `MAINFRAME_CLIPROXY_CONFIG` if the config lives outside the standard Homebrew paths. Rate-limit events from a proxy session no longer update the Anthropic quota indicator, which measures a subscription the session isn't billing. Switching a chat between a proxy model and a native one respawns the CLI instead of hot-swapping the model, since the endpoint changes with it.

  Nothing changes when no proxy is running: the group is absent from the picker, and the Providers settings pane reports it as not detected. Title generation and account quota deliberately stay on the real Anthropic account.

- [#430](https://github.com/qlan-ro/mainframe/pull/430) [`08c03b1`](https://github.com/qlan-ro/mainframe/commit/08c03b1686ed860c340629975b9bdcd7d324c9aa) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Make chat title generation adapter-aware and import Codex sessions from disk. Title generation now runs behind an optional `Adapter.generateTitle` (Claude implements it; Codex keeps its deterministic first-message title instead of cross-spawning the `claude` binary). Codex external-session import scans the rollout JSONL files under `~/.codex/sessions` — matching a session to a project by its recorded `cwd` — so sessions started outside Mainframe show up too.

- [#408](https://github.com/qlan-ro/mainframe/pull/408) [`f3e63b6`](https://github.com/qlan-ro/mainframe/commit/f3e63b6e3151b2dcd76b0ed737a1e3734677369f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Surface the daemon version. `mainframe --version` (also `-v` / `version`) prints
  the installed binary's version, `mainframe status` shows the **running** daemon's
  version, and `GET /health` now returns a `version` field. The version is inlined
  into the bundle at build time (esbuild `define`), with a `package.json` fallback
  for dev and unbundled runs.

- [#424](https://github.com/qlan-ro/mainframe/pull/424) [`280edfc`](https://github.com/qlan-ro/mainframe/commit/280edfca572c06095b89d775cf866c76a81f280f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Detect deleted CLI transcripts and unify degraded-chat recovery: a persisted `transcriptMissing` flag (new `transcript_missing` column) reconciled on history load and on the periodic scan, a typed `{ messages, transcriptMissing }` history payload, recovery routes (recreate-worktree, continue-here, continue-in-project-root), and one degraded-chat card in the thread replacing the composer worktree banner, with a unified sidebar marker.

- [#657](https://github.com/qlan-ro/mainframe/pull/657) [`cec67c4`](https://github.com/qlan-ro/mainframe/commit/cec67c4234d02f09996e707b9932a450d46570d8) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The Workspace surface's Files panel is now a persistent docked sidebar on the right edge instead of a floating overlay — it resizes the content pane rather than covering it, and stays open across file picks. Its open state persists per project/worktree, and it closes only via its own toggle (no more light-dismiss on Escape or an outside click). The trigger icon changed from a folder glyph to `PanelRight`, mirroring the left sidebar's static `PanelLeftIcon`.

- [#616](https://github.com/qlan-ro/mainframe/pull/616) [`17500db`](https://github.com/qlan-ro/mainframe/commit/17500dbad1159190da449bdfa775dead7c89da59) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add a System appearance setting that follows live operating-system theme changes.

- [#466](https://github.com/qlan-ro/mainframe/pull/466) [`20f3266`](https://github.com/qlan-ro/mainframe/commit/20f32662d1e1d4095fc5f0e4f426e97ed3f59ad3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Hide automation-created chats from the default sessions list. `ask_agent` steps now stamp the new chat with `automationRunId`, and the daemon excludes those chats from the default `/api/chats` list — they remain reachable directly (e.g. "Open agent chat" from a workflow run).

- [#635](https://github.com/qlan-ro/mainframe/pull/635) [`012e0b0`](https://github.com/qlan-ro/mainframe/commit/012e0b0d05cb7350935a0693c27a47a54b549794) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Rebind any keyboard shortcut in Settings → Keybindings. Recording a chord another action holds offers to take it, and the loser is left unassigned rather than silently sharing the key.

- [#635](https://github.com/qlan-ro/mainframe/pull/635) [`012e0b0`](https://github.com/qlan-ro/mainframe/commit/012e0b0d05cb7350935a0693c27a47a54b549794) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Replace the nine independent keydown listeners with one declarative shortcut registry and a single dispatcher, add the session-tab (⌃1…⌃9, ⌃Tab/⌃⇧Tab), open-in-split (⌘⇧\\), focus-composer (⌘L) and cheat-sheet (⌘/) bindings the app lacked, and ship a read-only cheat sheet (also reachable from the command palette) that renders every declared shortcut.

- [#405](https://github.com/qlan-ro/mainframe/pull/405) [`9ca92ef`](https://github.com/qlan-ro/mainframe/commit/9ca92ef6fa1823f3466a9402c05152c60541b10f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Rename the daemon CLI to `mainframe` and add a `mainframe update` command.

  The standalone binary is now `mainframe` (the old `mainframe-daemon` name still
  ships as an alias, so existing systemd units keep working). `mainframe update`
  upgrades a standalone install in place: it downloads the matching release tarball
  for the host platform and unpacks it over `~/.mainframe/bin`. Supports
  `--pre` (include pre-releases), `--version <tag>`, and `--dir <path>`; the daemon
  keeps serving until you restart it.

- [#536](https://github.com/qlan-ro/mainframe/pull/536) [`dcbdc72`](https://github.com/qlan-ro/mainframe/commit/dcbdc72291800a1fe026f6b9e0ada95d6b415037) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Reference another session from the composer with `@`.

  Typing `@` in the composer now offers other sessions in the project alongside files and agents. Picking one inserts `@label`; sending the message prepends a reference line carrying the session's transcript path, and the sent message renders the mention as a chip instead of the raw path. Session titles are now derived from what the message showed the reader, so neither a reference line nor a preview-capture block can leak into a sidebar title.

- [#542](https://github.com/qlan-ro/mainframe/pull/542) [`39daa55`](https://github.com/qlan-ro/mainframe/commit/39daa550646397b31943ab6f747ea8f1fa42948d) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The Run surface can open any http/https URL in a tab, tunnelling loopback URLs on a remote daemon.

- [#480](https://github.com/qlan-ro/mainframe/pull/480) [`0a0cc88`](https://github.com/qlan-ro/mainframe/commit/0a0cc88a31f22a8742225540ce4d1f24d4819579) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add an ambient provider-quota indicator to the sidebar footer, showing headroom for Claude and Codex's account-wide rate-limit windows. Each row surfaces the tightest active window as a ring, percentage, and relative reset time, turning amber then red as it nears the wall; clicking it opens a popover listing every window (session, weekly, and Claude's model-scoped weekly windows) with absolute reset timestamps and a manual refresh. Claude quota comes from a stateless `claude -p "/usage"` pull plus the `rate_limit_event` push; Codex from the `account/rateLimits/updated` push and on-demand `rateLimits/read` pull. Numbers are always the provider's own authoritative figures — never a local estimate — and fail closed to a "quota unknown" state when data is stale, expired, or the signed-in account can't be identified, so a provider swap never shows the wrong account's headroom. State persists across daemon restarts and behaves identically under the Node and Rust (`core-rs`) daemon implementations.

- [#567](https://github.com/qlan-ro/mainframe/pull/567) [`316adb2`](https://github.com/qlan-ro/mainframe/commit/316adb2bf2d2f81dac20eed21e09139485d00d0a) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Replace the inspector's Changes tab and the Context/Skills/Agents bottom panel with a session panel inside the chat surface: collapsible Summary, Plan, Background Activity, Launch and Context sections on a translucent glass card. The panel floats in the whitespace beside the centred transcript and never takes width from it. It collapses to a quick-action icon rail (panel, background activity, context usage, run) when the gutter is too short for it or on demand, and a rail click brings it back — inline where there is room, floating over the transcript where there isn't. The collapse and the open sections persist across sessions. Background activity moves out of the composer footer, launch controls move off the toolbar into the rail and Launch section, the chat header's context meter is gone, and the review modal gains a Session/Uncommitted/Branch scope switcher.

- [#624](https://github.com/qlan-ro/mainframe/pull/624) [`7f1ebda`](https://github.com/qlan-ro/mainframe/commit/7f1ebdae1222011ae39226da13d99a140bba9c67) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Give session tabs a right-click menu, so the split gestures are reachable without knowing them.

  Splitting the chat surface had no discoverable entry point from the strip: ⌘-click opens a split, dragging a tab retargets one, and ⌘\ dissolves one, but a tab announced none of it. Right-clicking a tab now offers Open in Split — disabled precisely when the gesture has nowhere to go — or, on a tab already in the pair, Close Split, which dissolves it and leaves you on the session you pointed at. A parked pair dissolves without moving focus. Keep Open (on the preview tab) and Close round the menu out. The menu performs the existing gestures rather than adding new ones: the enabled state and the action now read from one shared `canOpenInSplit` predicate, so the offer can't drift from what the gesture does.

- [#573](https://github.com/qlan-ro/mainframe/pull/573) [`181bff0`](https://github.com/qlan-ro/mainframe/commit/181bff09a3e96560a128df3bc43c0a1dbef2851f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Session tabs, toolbar identity rework, and the workspace Files sidebar. Chrome-style session tabs live in the title bar (the active session is the focused tab); the toolbar's left identity section is gone and the branch manager is a compact chip in the right control cluster; the Files tree moves inside the workspace surface as a floating panel opened from the strip's Files button (the app-level Inspector pane is removed); the chat surface header grip now repositions the surface like the workspace grip does.

- [#464](https://github.com/qlan-ro/mainframe/pull/464) [`ef2b51c`](https://github.com/qlan-ro/mainframe/commit/ef2b51c6fdde0f5f0e8649f86055f7856ba7d7af) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add a global "Default provider" setting (Settings → Providers) that picks which adapter seeds new chats, replacing the hardcoded Claude default. Also fix the top-level "Providers" nav item showing a blank pane until a specific provider was picked underneath it — it now auto-selects the first installed adapter.

- [#521](https://github.com/qlan-ro/mainframe/pull/521) [`cde52fd`](https://github.com/qlan-ro/mainframe/commit/cde52fd3cc1649ffb56782cea1ba19f16caf50ca) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Surface the Setup Advisor in the toolbar. Opening it fingerprints the active project and lists the MCP servers, skills, hooks, subagents, and plugins that its stack earns, one tab per category, each command a click away from the clipboard. Every recommendation shows the signal that triggered it, and a third-party rule names its source repo and install count in a distinct chip — an aggregator install stays a decision, not a surprise.

- [#463](https://github.com/qlan-ro/mainframe/pull/463) [`c8db301`](https://github.com/qlan-ro/mainframe/commit/c8db301b70304c5936444327565591ff4412eabf) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Rebuild the sessions sidebar: compact single-line rows, a hover detail card, a one-click project switcher list, and an opt-in "Sort by Project" grouping mode.

  Session rows collapse from two lines to one — the status indicator, title, and time now share a single row, with worktree/PR/tag info reduced to small trailing glyphs. Hovering a row raises a floating detail card with the full project, worktree/branch, PR, tag, and branch-safety information the row no longer shows inline. The Projects filter bar becomes a vertical switcher list ("All projects" plus one row per project with a colored initial avatar and attention badge) instead of a wrapping pill cloud, and selecting a project is now a plain single-select switch rather than a toggle. The sessions Sort By menu gains a "Project" option that groups the list into one section per project; the time-based default is unchanged. Relative timestamps for same-day sessions now read as a short duration ("5m", "2h") instead of a clock time. The worktree glyph switches from `GitFork` to `FolderGit2` everywhere it represents a worktree (composer, toolbar, git panel, session rows), leaving the unrelated branch glyph untouched.

- [#563](https://github.com/qlan-ro/mainframe/pull/563) [`f906d18`](https://github.com/qlan-ro/mainframe/commit/f906d187ef1544514d7f21a482a3f1789cbd4b04) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Browse skills.sh from the Setup Advisor. The Skills section is now one list — the skills you have, then the registry's most-installed — with search covering the whole registry rather than the visible rows. An installed row reads "Installed" and swaps to Uninstall on hover, so no row offers to install something you already have; installing asks which scope on the Install button itself, at the moment you install. Two daemon routes back it, and the list degrades to search-only when the registry catalog can't be read, keeping your installed rows. Both reads report themselves: the list waits as skeletons rather than briefly offering to install skills you already have, and a refresh or a search marks the search field while it runs.

- [#563](https://github.com/qlan-ro/mainframe/pull/563) [`f906d18`](https://github.com/qlan-ro/mainframe/commit/f906d187ef1544514d7f21a482a3f1789cbd4b04) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Install and uninstall skills from the Setup Advisor's new Skills section, run through the `skills` CLI on the daemon host.

- [#523](https://github.com/qlan-ro/mainframe/pull/523) [`13078f0`](https://github.com/qlan-ro/mainframe/commit/13078f02c34cecea7e46c7c8c79f4acfe743bf2d) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Turn two things agents write into chat into things you can act on. A slash instruction in an assistant message becomes a chip that adds the instruction to the composer or opens a new session prefilled with it — neither sends, so you still decide. A localhost URL becomes a chip that opens the link when the daemon is your own machine, and offers to tunnel the port when it isn't, so a dev server running on a remote daemon is one click away instead of an SSH session. Tunnels are listed in the remote-access pane with a stop control, and they close when the chat's scope does.

- [#525](https://github.com/qlan-ro/mainframe/pull/525) [`84e28ef`](https://github.com/qlan-ro/mainframe/commit/84e28ef751338b9f237a2c84647d2dff00388c16) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Copy file paths and quote text straight from a chat message.

  Right-clicking a file path in a tool result offers Copy Absolute Path and Copy Relative Path. Both are derived from the same worktree and project roots that left-clicking the path opens with, so the path you copy and the file you open can never disagree. Markdown links keep their own copy/open menu, and paths inside a subagent transcript are left to the system menu.

  Selecting text in a message raises a floating toolbar with Quote and New session. Quote adds the selection to the composer as its own quote with its own comment box, so several passages — including passages from different messages — can be quoted and sent as one message. New session opens a draft on the same project, prefilled with the selection. Neither action sends anything on its own. The editor's Add Agent Context now adds a quote the same way, and a quote carrying no comment can be sent for the first time.

- [#551](https://github.com/qlan-ro/mainframe/pull/551) [`4e0e305`](https://github.com/qlan-ro/mainframe/commit/4e0e305214495be90447fb0fc4c73361fd4119bb) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Claude Code workflow runs now show their phases, agents and totals in a details panel, reachable from the transcript and the background-activity popover.

- [#559](https://github.com/qlan-ro/mainframe/pull/559) [`69aad41`](https://github.com/qlan-ro/mainframe/commit/69aad410a149b9e608eb5b996a06b2fbabccc314) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Tasks board: two-way GitHub Issues sync — link a repo, import or publish tasks, and reconcile title, body, state, and labels with an after-the-fact overwrite report.

- [#548](https://github.com/qlan-ro/mainframe/pull/548) [`4c9671d`](https://github.com/qlan-ro/mainframe/commit/4c9671dcbef9e2f6bd24a26e26a797b219bbdbab) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Claude's attention requests now raise a Mainframe notification, including a native desktop banner, with a new Chat setting to turn them off.

- [#534](https://github.com/qlan-ro/mainframe/pull/534) [`58b017f`](https://github.com/qlan-ro/mainframe/commit/58b017f57d7edc57ba277201c114201288d78975) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Warn before a model, effort, or tuning-feature change is applied to a session that already has history. The confirm names what is changing in its title, then explains that changing the model or reasoning effort invalidates the cached context, so the next message re-sends the conversation as new input and contributes to your usage or cost. It quotes the approximate size when the CLI has reported it. Nothing reaches the daemon until you confirm; cancelling leaves the control where it was. A chat with no messages, and a re-pick of the value already in effect, behave exactly as before, and a "Don't warn again" checkbox turns the confirm off for all three controls for good.

  The model picker is now inert while the assistant is working, matching the effort and features controls, so no control can reach a running CLI mid-answer.

- [#452](https://github.com/qlan-ro/mainframe/pull/452) [`f4c77d4`](https://github.com/qlan-ro/mainframe/commit/f4c77d47241645b41c70c32dcb0f1b9b0727d886) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Overhaul UI typography and text-color legibility. Re-tint the tertiary/semantic ink tokens (mf-text-3, mf-success, mf-warning) across all six themes so they clear WCAG 4.5:1, reclassify mf-text-4 as ornament-only, and add a globals.css contrast guardrail test. Re-anchor the UI scale factors (compact 0.92 / normal 1.0 / large 1.15) so normal mode renders crisp un-zoomed 13px text and compact is legible. Repair shared primitives (button icon default, menu/dropdown/command eyebrows, tooltip size) and add CountBadge + SectionHeader. Sweep every surface to promote must-read text off 10–11px, move semantic hues off text onto icons/tints, replace the invisible white-on-accent count badges with capsule-less counts, and give session-row selection a macOS-style neutral fill. Fixes hundreds of contrast and small-text findings from the 2026-07-11 legibility audit.

- [#458](https://github.com/qlan-ro/mainframe/pull/458) [`41c87af`](https://github.com/qlan-ro/mainframe/commit/41c87af258415f88863a72df4a49b5ebfb045866) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add an update channel setting (Stable / Pre-release) in Settings → General. Electron respects it via `electron-updater`'s `allowPrerelease`; Tauri resolves the newest published GitHub release directly for the pre-release channel, since its updater has no built-in concept of channels.

- [#520](https://github.com/qlan-ro/mainframe/pull/520) [`5f7fdca`](https://github.com/qlan-ro/mainframe/commit/5f7fdcaaef0c5b5a0b2624cc6d1037a70d1b4dbc) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Offer to move a session into a worktree the agent just created. When an agent adds a worktree mid-session, the composer surfaces it as an offer: accept and the session rebinds and restarts there, dismiss and it stays dismissed for that chat. Sessions already isolated in a worktree can move to another one from the existing worktree popover.

### Patch Changes

- [#629](https://github.com/qlan-ro/mainframe/pull/629) [`ce1d38d`](https://github.com/qlan-ro/mainframe/commit/ce1d38dc1408d8d70a88eed870ed24db171e71d4) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Stop showing a padlock on providers that are installed. The boot snapshot reports every adapter as uninstalled when the CLI probe outruns the daemon's 2s cap, and the follow-up catalog event refreshed the models without clearing that flag — so a brand-new session could offer Claude's full model list while both provider tabs sat disabled. The event now carries the probe's verdict, and the client applies it.

- [#441](https://github.com/qlan-ro/mainframe/pull/441) [`b717a3f`](https://github.com/qlan-ro/mainframe/commit/b717a3fe7313ec68efff25cdf6b1fe5c7eca9d52) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Keep adapter model catalogs aligned with installed CLIs: Codex discovery now uses the configured executable, unset Codex models inherit the account default, Claude removes the explicit alias that duplicates its semantic default, and stale saved provider defaults no longer leak raw model ids into new chats.

- [#418](https://github.com/qlan-ro/mainframe/pull/418) [`1e376ba`](https://github.com/qlan-ro/mainframe/commit/1e376babf480d38b43d723cfbe32c18b78c226b3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Always show the branch chip in the titlebar, for main-repo sessions too.

  The toolbar branch chip used to render only for worktree sessions, because it derived its label from the persisted `chat.branchName`, which is set only when a session runs in a worktree. It now reads the live current branch from git on mount, so a session on the shared main repo shows and can switch its branch as well. Matching the Workspace Surfaces artboard, a worktree session gets an accent-tinted chip with a fork glyph and a "WT" badge, while a main-repo session stays neutral; the tooltip names which.

- [#476](https://github.com/qlan-ro/mainframe/pull/476) [`cc4a2ad`](https://github.com/qlan-ro/mainframe/commit/cc4a2ad3ab43f6aff608b2a5860881b584397b5d) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix the session archive flow. Archiving a session with no git worktree no longer raises a confirm dialog — there was nothing to decide, since the dialog exists only to ask what should happen to the worktree.

  Sessions with a worktree are now asked before anything moves, not after. assistant-ui switches the active thread away the moment `archive()` is called, so prompting from inside the adapter changed the selected session while the dialog was still open, and cancelling stranded the user on an empty draft instead of returning them to the session they had just chosen to keep. The row now settles the question first and only then archives, so a cancel leaves both the session and the selection untouched.

  Project rows offer a remove button on hover, alongside the existing right-click menu item. The session row's archive action uses an archive icon instead of an X.

- [#568](https://github.com/qlan-ro/mainframe/pull/568) [`2288da2`](https://github.com/qlan-ro/mainframe/commit/2288da227cdcf7ee34830ca6d4b447809c778a5c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Adopt two treatments from assistant-ui's element registry. A long run now shows how long it has been going: the chat thread's working indicator gains a pulse dot and a live elapsed readout beside the rotating phrase. The session panel's Background Activity rows take the same pulse dot in place of their spinner, so working reads identically wherever it appears.

- [#522](https://github.com/qlan-ro/mainframe/pull/522) [`5ca7b08`](https://github.com/qlan-ro/mainframe/commit/5ca7b08e5725100ee5ea1cdb1fa58c197bdb0709) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Teach automations three things the editor will need: a `set_variable` step that names a value once and reuses it downstream, `once` schedules that fire at a single moment instead of on a repeating pattern, and webhook triggers that carry their registration. Variables resolve by scope, so a name set inside a repeat belongs to that repeat and does not leak to later steps. The engine, the scheduler, and the shared types all understand them; the editor UI for authoring them lands separately.

- [#557](https://github.com/qlan-ro/mainframe/pull/557) [`7f1daf4`](https://github.com/qlan-ro/mainframe/commit/7f1daf4b30e0855457ea5a1d1226e7339d9067a4) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Send a User-Agent on every automations connector request. GitHub rejects requests without one, so the `github.create_pr` and `github.list_prs` actions failed with 403 "Request forbidden by administrative rules" against the live API.

- [#635](https://github.com/qlan-ro/mainframe/pull/635) [`012e0b0`](https://github.com/qlan-ro/mainframe/commit/012e0b0d05cb7350935a0693c27a47a54b549794) Thanks [@doruchiulan](https://github.com/doruchiulan)! - ⌘T opens a blank browser tab in the workspace, ready for an address.

- [#650](https://github.com/qlan-ro/mainframe/pull/650) [`3563760`](https://github.com/qlan-ro/mainframe/commit/35637600af77f33c530621ca7335384208bf0137) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Softened the user message bubble's fill (`--bubble-tinted`) to a paler, less
  saturated tint in both themes — closer to a soft near-white blue than the
  previous saturated periwinkle. Contrast against body ink still clears WCAG
  4.5:1 by a wide margin in both themes.

- [#567](https://github.com/qlan-ro/mainframe/pull/567) [`316adb2`](https://github.com/qlan-ro/mainframe/commit/316adb2bf2d2f81dac20eed21e09139485d00d0a) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix the preview-capture card in user messages: the CSS-selector breadcrumb overflowed the card and ran off the panel edge, and its tooltip could never open.

- [#591](https://github.com/qlan-ro/mainframe/pull/591) [`e2ed4bf`](https://github.com/qlan-ro/mainframe/commit/e2ed4bf33603fb378106cf9d4652551ffe6f0920) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Center the vertical hairline dividers in the composer, main toolbar and viewer toolbars. They rendered pinned to the top of their row, sitting visibly above the icons they separate.

- [#460](https://github.com/qlan-ro/mainframe/pull/460) [`bbd080f`](https://github.com/qlan-ro/mainframe/commit/bbd080fb33cff1bbe1bcba417e5b09ab85486549) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix three chat/composer bugs: a flaky EditorTab LSP test that raced neighbor suites in full-run CI, the copy-link context-menu item giving no feedback on select, and the composer pre-send display ignoring the user's configured provider default model and permission mode.

- [#440](https://github.com/qlan-ro/mainframe/pull/440) [`7164eb1`](https://github.com/qlan-ro/mainframe/commit/7164eb161e7a0d295bf61aef8f894e9b8c4bc237) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix chat-transcript links doing nothing in the Tauri shell. The `opener:allow-open-url` capability was a bare permission string, which enables the command but grants no URL scope, so tauri-plugin-opener rejected every click. Scope it to http/https/mailto/tel plus the app schemes the markdown renderer linkifies (slack, vscode, cursor, zed, figma, linear, notion, …), and add a release-safety test that fails if the scope regresses to the bare string.

- [#527](https://github.com/qlan-ro/mainframe/pull/527) [`eed8395`](https://github.com/qlan-ro/mainframe/commit/eed8395fd4333047d3fb7d1278f47bd697d4554c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A permission prompt the agent withdraws now disappears on its own instead of waiting for an answer it can no longer use, and the next queued prompt takes its place.

- [#632](https://github.com/qlan-ro/mainframe/pull/632) [`8d6573e`](https://github.com/qlan-ro/mainframe/commit/8d6573ea5c406d9f634edcf99cef8d16c86aa5cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix background-task output never loading. The daemon derived the Claude
  CLI's spool directory from a uid it never read, so it looked for task output
  in `/tmp/claude-0` — a directory that does not exist for a normal user — and
  the output request failed as an invalid path. The same wrong directory meant
  tasks were not recovered after a daemon restart, shells writing into a
  removed worktree were never signalled, and live bash tasks were falsely
  reported as stopped. The daemon now reads its real uid.

- [#468](https://github.com/qlan-ro/mainframe/pull/468) [`1191d5a`](https://github.com/qlan-ro/mainframe/commit/1191d5a38d014e25fc86bc0d5731ca62aabe3f6c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix `mainframe update` self-update gaps: unrecognized CLI subcommands now print an error instead of silently falling through to booting the daemon (previously crashed with a confusing `EADDRINUSE`), add `mainframe help`/`-h`/`--help`, and `mainframe update` now refuses to install a release that isn't newer than the running version unless `--force` is passed.

- [#431](https://github.com/qlan-ro/mainframe/pull/431) [`a38f85f`](https://github.com/qlan-ro/mainframe/commit/a38f85fde5382c0e2c34543abaab08941fc470cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Reap orphaned child processes on daemon startup and crash so neither a quick-tunnel child nor a launch-config dev server (and its process tree) keeps running after the daemon that spawned it dies. Tunnel and launch pids share one pidfile registry; the startup sweep only kills a live pid whose recorded command and cwd still match, and kills launch children by their process group so wrapper grandchildren (pnpm → vite → esbuild) die too. A launch child's identity is its live `ps` command line captured at spawn — the kernel rewrites argv for a `#!` script (`pnpm` shows as `node .../pnpm run dev`), so recording the bare executable would never match and leak the tree. Delivery escalates SIGTERM → grace → SIGKILL for orphans that ignore the term.

- [#471](https://github.com/qlan-ro/mainframe/pull/471) [`79280c6`](https://github.com/qlan-ro/mainframe/commit/79280c665fc7165ed545980ba279ef398b1cc319) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix new chats getting created with no model when an adapter has no saved default-model setting (e.g. automation-created Codex chats), which made Codex's app-server reject the session with `Invalid request: missing field \`model\``. Chat creation now falls back to the adapter's own catalog default model, the same fallback already used for tuning resolution.

- [#541](https://github.com/qlan-ro/mainframe/pull/541) [`82f5198`](https://github.com/qlan-ro/mainframe/commit/82f5198fed58155ab76cdb8c3bbce0e373c2851f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Codex sessions now get an AI-generated title instead of the truncated first message. Titles are generated with `codex exec --ephemeral --ignore-user-config`, which leaves no session file, history entry, or thread row behind. Each adapter now titles with its own binary, so a machine with only Codex installed no longer shells out to `claude`; `provider.<adapterId>.titleBinary` still overrides it.

- [#502](https://github.com/qlan-ro/mainframe/pull/502) [`f202afd`](https://github.com/qlan-ro/mainframe/commit/f202afd5f72c5da542eb81cc8b40792f9d82c4eb) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix Codex sessions whose transcript failed to load in the Rust daemon. When a session's `thread/read` history contained an item type this port didn't know — `contextCompaction` (emitted after a context compaction) or `subAgentActivity` (multi-agent) — the whole payload failed to deserialize and the transcript rendered empty. Unrecognized items are now skipped on reload, matching the Node daemon, so the rest of the history still loads.

- [#586](https://github.com/qlan-ro/mainframe/pull/586) [`6275932`](https://github.com/qlan-ro/mainframe/commit/6275932c03fdac43301363122dfbcb945951abf4) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Codex sessions now receive image attachments. The daemon writes every image attachment to the chat's files
  directory and hands Codex the resulting path; when an image can't be delivered, the turn still sends and the
  transcript says how many images were dropped and why.

- [#643](https://github.com/qlan-ro/mainframe/pull/643) [`8691fa5`](https://github.com/qlan-ro/mainframe/commit/8691fa5534814a27fefacce6921847e43ee6b37f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Pull requests opened from a Codex session are now detected, live and on reload. PR detection moved off the Claude adapter onto the shared message stream every adapter emits, and the cold-load rescan now reads a Codex chat's rollout JSONL instead of `thread/read`, whose 0.147.0 response never carried command output.

- [#486](https://github.com/qlan-ro/mainframe/pull/486) [`4b6c048`](https://github.com/qlan-ro/mainframe/commit/4b6c048a9fdfac3eafee8d8beb76eb4bc59d0417) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Codex quota now warms up with one automatic pull at daemon boot (both Node and Rust daemons), so the ambient indicator is populated on app start instead of waiting for a manual refresh. Codex still has no polling timer — beyond boot it stays manual refresh + session pushes.

- [#507](https://github.com/qlan-ro/mainframe/pull/507) [`f83a776`](https://github.com/qlan-ro/mainframe/commit/f83a776c67e3235286e6f1caf2ad746bcd5a9b87) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Close four Codex routing gaps that dropped or mis-rendered content in the chat view.

  Diff-unavailable edits now fall back to a plain message instead of an empty `EditFileCard`. A `Task` item with no recorded subagent children still renders as a `TaskCard` rather than vanishing. `imageGeneration` items with an inline result now survive a chat reload instead of being dropped by history conversion. `webSearch` items are now routed to the existing `WebSearch` tool card (registered in `register-cards.ts`) in both the live stream and history reload, emitted as an already-complete tool-use/tool-result pair since Codex never sends a separate result event for it.

- [#637](https://github.com/qlan-ro/mainframe/pull/637) [`b1c083c`](https://github.com/qlan-ro/mainframe/commit/b1c083c0675166d87e0d89df94d37df6e7fdc3b6) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A Codex session's sub-agents now show up in the Activity panel and the rail's running count while they work, the way Claude's sub-agents already do.

- [#580](https://github.com/qlan-ro/mainframe/pull/580) [`527f906`](https://github.com/qlan-ro/mainframe/commit/527f9068f291f64a6453f0f4b141b8994cb368d1) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix: a Codex chat with no model chosen could not send a message at all — the turn-start request omitted the required model field, and Codex rejected it with a raw protocol error. Codex turns now always name a model, falling back to the one the Codex app-server itself resolved and then to the configured default, and say so plainly if no model can be found.

- [#603](https://github.com/qlan-ro/mainframe/pull/603) [`5add23b`](https://github.com/qlan-ro/mainframe/commit/5add23bc5e0b341a60de4c71d102a451e79829cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Stop a background history re-seed blanking a transcript that is already on screen. A reconnect or reattach re-reads history and replaces the thread wholesale, and the daemon answers "empty" for a chat it has no CLI session to read from yet — so one badly-timed re-seed emptied a populated thread until the next message arrived.

- [#635](https://github.com/qlan-ro/mainframe/pull/635) [`012e0b0`](https://github.com/qlan-ro/mainframe/commit/012e0b0d05cb7350935a0693c27a47a54b549794) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The command palette moves to ⌘K, the gesture it shares with every other spotlight. ⌘O goes back to meaning "open a file".

- [#505](https://github.com/qlan-ro/mainframe/pull/505) [`750844f`](https://github.com/qlan-ro/mainframe/commit/750844f3e39905c122f05fe298ecca92dc8ebf3c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Show a live "Compacting…" pill in the transcript that resolves into "Context compacted", for Claude and Codex.

- [#500](https://github.com/qlan-ro/mainframe/pull/500) [`fe027bc`](https://github.com/qlan-ro/mainframe/commit/fe027bc6648f60cdc9871ce06df421e938d8be86) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix the composer's provider-defaults staleness: the effort/features toolbar read a private once-fetched copy of provider settings, so a default-effort or default-model change made in Settings didn't reflect in the composer until an app reload. `useProviderDefaults` now reads the shared settings store the Settings pane writes optimistically, seeding it with one fetch when nothing has loaded it yet.

- [#553](https://github.com/qlan-ro/mainframe/pull/553) [`9e1c67b`](https://github.com/qlan-ro/mainframe/commit/9e1c67be14d2954f75d91bf69023693909af7df6) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The daemon now compresses HTTP responses when the client asks for it. Requests
  advertising gzip or brotli get a compressed body and a matching
  `Content-Encoding`; requests advertising nothing get exactly the bytes they got
  before. Chat history is the biggest win — a long session's transcript is highly
  repetitive JSON, re-fetched on every WebSocket subscribe acknowledgement, and it
  crosses the cloudflared tunnel uncompressed today. Responses under 1 KB, such as
  the health check, are sent raw, and the WebSocket upgrade is deliberately left
  outside the compressor.

- [#439](https://github.com/qlan-ro/mainframe/pull/439) [`31746db`](https://github.com/qlan-ro/mainframe/commit/31746db8e4bcc7cd2a9188077e2ec8bcb0b87a78) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Console launch tabs use the SquareTerminal glyph (CLI console) instead of ScrollText

- [#532](https://github.com/qlan-ro/mainframe/pull/532) [`ca7cda3`](https://github.com/qlan-ro/mainframe/commit/ca7cda36edd6a4523d959c43e3d66718dc61f6ee) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Right-clicking an opened image offers Copy Image, which puts the bitmap on the system clipboard.

- [#539](https://github.com/qlan-ro/mainframe/pull/539) [`3479a7f`](https://github.com/qlan-ro/mainframe/commit/3479a7f9c772f1baa1da6d9ff4ecdf889b7d68b1) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Keep the first user message visible after sending it in a new session. The draft controller that held the message was discarded when the session switched to its canonical id, and the blank replacement seeded itself from a history read the daemon had not written the message to yet.

- [#513](https://github.com/qlan-ro/mainframe/pull/513) [`4ce69b3`](https://github.com/qlan-ro/mainframe/commit/4ce69b3a35c4078605716cd2153a2da303bff9be) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Change the default dark theme's accent from periwinkle purple to macOS system blue (#0A84FF), matching the light theme. The dark selection tint, focus ring, command-directive tint, and code-editor selection highlight follow the new accent.

- [#496](https://github.com/qlan-ro/mainframe/pull/496) [`305c5f7`](https://github.com/qlan-ro/mainframe/commit/305c5f79273a74d379b09493db990427b533db2b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Dependency refresh: Vite 8 + plugin-react 6 in the UI package, Electron 43, assistant-ui 0.14.27, CodeMirror patch pins, and in-range updates across the workspace. Removes the unused vscode-jsonrpc dependency from core. GitHub Actions bumped to checkout@v7, setup-node@v7, upload-artifact@v7, tauri-action@v1, and import-codesign-certs@v7.

  Drops Node 20 support: the engines floor is now Node 22.12+ and CI runs Node 22. That unblocks better-sqlite3 13 (now on N-API prebuilds, ending Electron rebuild pain), nanoid 6, and @testing-library/jest-dom 7 — all taken here.

  Held back deliberately: TypeScript 7 (typescript-eslint does not support it yet) and monaco-editor 0.56 (monaco-languageclient 10.x pins 0.55.1).

- [#429](https://github.com/qlan-ro/mainframe/pull/429) [`107cff9`](https://github.com/qlan-ro/mainframe/commit/107cff978b41e8ffe0ec0eeebefd0577368e047e) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix the double vertical scrollbar on chat tool cards: Bash, Read, Edit, Write, Plan, Search, Skill, and Schedule cards no longer nest their own `overflow-y-auto` region inside the thread viewport, so only the thread scrolls vertically while wide code and terminal lines still scroll horizontally.

- [#435](https://github.com/qlan-ro/mainframe/pull/435) [`2b65fc4`](https://github.com/qlan-ro/mainframe/commit/2b65fc440997fb91bcc901e45734e185ac2a4151) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Reflect a new session's worktree and branch choice before the first message is sent.

  A new-session draft has no daemon chat yet, so the titlebar branch chip, worktree popover, and file tree used to fall back to the project root while you composed — hiding the branch you picked. The active identity now resolves from the seeded draft config, so those surfaces show the chosen branch and worktree pre-send, and the choice carries into chat creation on first send: an existing worktree attaches with the new chat, and a new worktree is created before the CLI spawns.

- [#500](https://github.com/qlan-ro/mainframe/pull/500) [`fe027bc`](https://github.com/qlan-ro/mainframe/commit/fe027bc6648f60cdc9871ce06df421e938d8be86) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Run the Tauri Playwright suite against the Rust daemon and its native mock replay adapter, remove the legacy Electron test arm, and make filtered draft creation resilient to adapter-catalog loading and reused draft slots.

- [#420](https://github.com/qlan-ro/mainframe/pull/420) [`8c3c4b1`](https://github.com/qlan-ro/mainframe/commit/8c3c4b1cd1abdc012eaebfa41ad56180d3a9d56f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix the editor jumping to the top when an open file is refreshed after an external change: applyValueUpdate now dispatches a minimal diff instead of replacing the whole document, so CodeMirror's scroll anchoring and selection mapping survive the reload.

- [#492](https://github.com/qlan-ro/mainframe/pull/492) [`f2b0314`](https://github.com/qlan-ro/mainframe/commit/f2b0314f0586174d098b058c242be60a1e19f61b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Capture full diagnostics when a render error is caught. The error boundary now
  logs the error stack and React component stack durably through the host (so
  packaged builds record crashes without devtools), and "Copy details" copies the
  full stack bundle instead of just the one-line message.

- [#404](https://github.com/qlan-ro/mainframe/pull/404) [`46ff525`](https://github.com/qlan-ro/mainframe/commit/46ff52532fd86a2fcccd982d51935dd9fdd8778d) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix archiving the active session dumping you on the empty new-session screen.

  assistant-ui's remote thread list calls `switchToNewThread()` off the archived
  thread _before_ marking it archived, so `mainThreadId` becomes a fresh
  `__LOCALID_*` draft and the existing archived-active fallback (which keyed on the
  active thread still being archived) never fired. The session router now remembers
  the last real (non-draft) thread and, when an archive bumps you onto an empty
  draft, redirects to a fallback session — the last-used one if still live, else
  the most-recently-updated non-archived session, respecting the active project
  filter. A deliberate "New" leaves the previous session regular, so it is not
  redirected.

- [#423](https://github.com/qlan-ro/mainframe/pull/423) [`9c724e6`](https://github.com/qlan-ro/mainframe/commit/9c724e6d3a87433b5e59ccab2b7064dde602772b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix the context meter over-reporting (stuck near 100%): persist the CLI-reported context totals on the chat row and prefer them over the catalog-window estimate; resolve probed model windows via each entry's own resolvedModel; stop subagent, synthetic zero-usage, and cumulative result usage from corrupting the stored context size.

- [#404](https://github.com/qlan-ro/mainframe/pull/404) [`46ff525`](https://github.com/qlan-ro/mainframe/commit/46ff52532fd86a2fcccd982d51935dd9fdd8778d) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix background sessions losing messages while another chat is open.

  A chat's live WS subscription is gated to the active thread, so a backgrounded
  chat receives no message events while dormant — the daemon still persists them,
  but the transcript stayed frozen at the pre-dormancy snapshot. On `subscribe:ack`
  the catch-up re-seed only fired for a socket reconnect or an unreconciled
  optimistic send, so simply switching back to a chat never healed the gap and the
  messages that arrived while it was backgrounded stayed invisible until a full
  reconnect.

  The controller now tracks when a live sub is torn down and treats the next
  attach as a post-dormancy reattach, re-seeding history from REST on the reattach
  ack (like a reconnect). Row-level unread notifications were unaffected — they run
  on a separate always-on session-list subscription — so this only restores the
  missed transcript content on switch-back.

- [#648](https://github.com/qlan-ro/mainframe/pull/648) [`e353dcf`](https://github.com/qlan-ro/mainframe/commit/e353dcf4529ef28c74a6011ede03346d92703faa) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix a project added from the empty first-run state never appearing until a full reload. `useProjects()` moved from a per-caller `useState` to a shared `store/projects.ts` store, so a reload issued from one mounted consumer (e.g. the "Add project" CTA) now updates every other one — the sidebar and chat surface included.

- [#404](https://github.com/qlan-ro/mainframe/pull/404) [`46ff525`](https://github.com/qlan-ro/mainframe/commit/46ff52532fd86a2fcccd982d51935dd9fdd8778d) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix two session/editor UX bugs:

  - Selecting a project filter with no sessions now opens a new-session draft
    instead of stranding the previously-selected session from another project.
  - The Markdown preview is now selectable, so its prose can be copied — the
    `mf-editor-selectable` opt-in class was referenced by the editor surfaces but
    never defined in the selection whitelist.

- [#405](https://github.com/qlan-ro/mainframe/pull/405) [`9ca92ef`](https://github.com/qlan-ro/mainframe/commit/9ca92ef6fa1823f3466a9402c05152c60541b10f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix the standalone daemon tarball (the `linux`/`darwin` release artifacts installed
  via `scripts/install.sh`) so it ships a complete `node_modules` sibling to
  `daemon.cjs`. Previously `build-standalone.sh` only copied better-sqlite3's raw
  `.node` binary, so the bundled daemon's `require('better-sqlite3')` (and the LSP
  servers + ripgrep) could not resolve and the daemon failed to start with
  `Cannot find module 'better-sqlite3'`. The standalone build now uses the same
  dependency collector as the Tauri sidecar bundler.

- [#555](https://github.com/qlan-ro/mainframe/pull/555) [`3124305`](https://github.com/qlan-ro/mainframe/commit/31243059da3449a0f4ad8e7fbfacc44f2b773bc3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Inline gate cards (plan, permission, ask-a-question) now span the same width as the composer instead of stopping ~64px short of it.

- [#611](https://github.com/qlan-ro/mainframe/pull/611) [`c37b2e0`](https://github.com/qlan-ro/mainframe/commit/c37b2e0fc4007b85dc0780bae132af7b56249515) Thanks [@doruchiulan](https://github.com/doruchiulan)! - GitHub sync: store a real personal access token instead of the Automations placeholder. The link dialog now takes a pasted PAT, the sync pill menu gains "Update GitHub token…", and an auth failure in the import dialog shows a readable message with a one-click path to fix the token. The daemon also stops offering pull requests as importable issues.

- [#558](https://github.com/qlan-ro/mainframe/pull/558) [`2be9b43`](https://github.com/qlan-ro/mainframe/commit/2be9b43f1773a330e8cd3ef8e28798299a7c95b8) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Run the GitHub actions through the `gh` CLI instead of a hand-rolled HTTP client. `github.create_pr` and `github.list_prs` no longer ask for a token — `gh` already holds one — and `github.list_prs` now resolves `@me`, which the REST search endpoint never did. When `gh` is missing or signed out, the action catalog reports both actions unavailable and the editor mutes them with the remedy instead of offering a step that always fails.

- [#446](https://github.com/qlan-ro/mainframe/pull/446) [`aa2dce6`](https://github.com/qlan-ro/mainframe/commit/aa2dce69b38621395466777eabb5e9d0088fd17a) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Style scrollbars globally instead of per-element. The warm thin scrollbar was an opt-in class covering 9 of 66 scroll containers; every other surface (markdown preview, diff viewers, workflows, tab panels, …) painted the native track — near-white under light themes and permanently visible with a mouse attached. Two @layer base rules now give every scroller the thin, hover-revealed, transparent-track treatment across all themes and schemes; [scrollbar-width:none] opt-outs still win, and the mf-thin-scrollbar class is removed.

- [#582](https://github.com/qlan-ro/mainframe/pull/582) [`faa4676`](https://github.com/qlan-ro/mainframe/commit/faa46762880b5da4f3bd77258972cc50c6553cc9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The composer loads its skills and agents independently, so a failing skills fetch no longer empties the `@` agents picker and a failing agents fetch no longer empties the `/` skills picker.

- [#587](https://github.com/qlan-ro/mainframe/pull/587) [`ed219f7`](https://github.com/qlan-ro/mainframe/commit/ed219f779e4d7cf9fced0792cbf82e117cbb8ec3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The daemon pairing code input no longer leaves setState timers running after it unmounts.

- [#512](https://github.com/qlan-ro/mainframe/pull/512) [`4a84d8c`](https://github.com/qlan-ro/mainframe/commit/4a84d8c993398258407d127b20dc2afd31db4b24) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Dismiss the image lightbox by clicking the image or the dimmed area around it.

  The lightbox closed only on clicks that landed on the overlay — the empty bands above and below the image — because the image and the dimmed space beside it sit inside the dialog's content box. Clicking anywhere that is not a control now closes it; the prev/next buttons, the counter, Escape, and the close button behave as before.

- [#639](https://github.com/qlan-ro/mainframe/pull/639) [`67bbe2e`](https://github.com/qlan-ro/mainframe/commit/67bbe2e31db47c4eb81375f41c1d52c1a93afa4a) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A pull request created during a live turn now appears in the open session without reopening it.

- [#594](https://github.com/qlan-ro/mainframe/pull/594) [`05fab23`](https://github.com/qlan-ro/mainframe/commit/05fab235cc642f7e1b2827cfb554ac16c53aa6fc) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Band long turn durations in the message timing footer. A two-hour turn read "8158.94s"; it now reads "2h 15m", matching the running indicator's own readout. Turns under a minute keep their fractional second.

- [#581](https://github.com/qlan-ro/mainframe/pull/581) [`034ac5f`](https://github.com/qlan-ro/mainframe/commit/034ac5f147bd0327edc63db4d8d04c98244a3fd8) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The composer's `@` and `/` suggestion list floats above the thread instead of growing the composer.

- [#550](https://github.com/qlan-ro/mainframe/pull/550) [`421353a`](https://github.com/qlan-ro/mainframe/commit/421353ac1518fe3df53a95fa5d67759ec7c4385e) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A project whose directory is gone is now marked unavailable in the switcher, its sessions refuse to send with the real reason instead of failing silently, and the recovery card sits above the composer in the thread's sticky footer instead of at the top of the transcript, where it stayed visible but scrolled out of reach.

- [#630](https://github.com/qlan-ro/mainframe/pull/630) [`ac1e24d`](https://github.com/qlan-ro/mainframe/commit/ac1e24da04fa7d215107c5083a1166320059e60a) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Replayed sessions now report their background work, including workflow runs. The
  mock adapter derives background-task start/end from the message stream — a
  `Workflow` tool use starts a workflow row and seeds its run, `Task`/`Agent` start
  subagent rows, a backgrounded `Bash` starts a shell row, and a matching
  `tool_result` ends whichever it was. Work a recording never resolves keeps
  running. A fixture can also ship a full `ClaudeWorkflowRun` snapshot via the
  `onWorkflowRun` recorded method, so the run panel's phases, agent grid, token
  counts and "up next" render under replay.

  Until now the Activity panel, the rail's pulse dot, `summarizeByKind` and the
  whole workflow-run surface were unreachable in mock mode — they always read
  "Nothing running" — which left them untestable as well as undemoable. Adds a
  `workflow` fixture: a four-phase release-readiness run, six agents, two phases
  still going.

- [#618](https://github.com/qlan-ro/mainframe/pull/618) [`7af8049`](https://github.com/qlan-ro/mainframe/commit/7af8049adc78cd16f748bc8a9e7a36e358697529) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Replace the last native browser tooltips with the themed `Hint`

- [#477](https://github.com/qlan-ro/mainframe/pull/477) [`3e3ecbe`](https://github.com/qlan-ro/mainframe/commit/3e3ecbe3aa5536c1f1191a75caf10ad5451f1359) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix picking a project in the "All projects" view doing nothing. The picker read the draft thread's id before anything had created one — assistant-ui only mints that id inside `switchToNewThread`, and clears it again every time a draft is committed on first send — so the handler hit its null guard and returned silently. It now creates the draft first and seeds it afterwards.

  A new session started from the picker also honors the configured default adapter, matching the path taken when a project is already selected; it previously always started on Claude.

- [#538](https://github.com/qlan-ro/mainframe/pull/538) [`1a21bd0`](https://github.com/qlan-ro/mainframe/commit/1a21bd001a67ba8fb5d05d9b6fcb503e9053502e) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Offer the older Claude models the CLI's own picker hides. The probed catalog is now merged with a curated list of models the API still serves — Opus 4.8/4.7/4.6/4.5/4.1 and Sonnet 4.6/4.5 — deduped against the probe by id and resolved alias. They appear under an "Older models" label in the composer's provider/model picker, and the static fallback catalog drops every retired id.

  Every model's context window, effort ladder and fast-mode flag is now taken from the CLI's own model registry instead of inferred from its family, correcting the 1M window on Opus 4.8/4.7, the xhigh effort level on Sonnet 5, and the effort ladders on Opus 4.6/4.5/4.1 and Sonnet 4.5.

- [#455](https://github.com/qlan-ro/mainframe/pull/455) [`09debb6`](https://github.com/qlan-ro/mainframe/commit/09debb6ee884b41836c8e06b40859c3a08b126c8) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix Codex sessions failing to start when a configured MCP server needs authentication.

  The codex binary writes tracing logs to stderr as normal operation, and the adapter escalated
  every stderr line to a fatal run error. An unauthenticated remote MCP server makes codex log an
  `rmcp` ERROR on every startup, so each Codex session died instantly with "Agent run failed"
  while the underlying run was healthy.

  stderr is now treated as a log stream. Real failures still surface: an unexpected non-zero exit
  reports its code along with the tail of recent stderr, so genuine startup crashes keep their
  diagnostics.

- [#457](https://github.com/qlan-ro/mainframe/pull/457) [`a679cb9`](https://github.com/qlan-ro/mainframe/commit/a679cb95b850796dec3498b5996a896ac5f73c39) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix toasts flickering when hovered.

  Sonner's default collapsed stack clamps every toast to the front toast's height and re-lays the
  stack out on hover. Our toast cards vary in height, so hovering moved a stacked toast ~314px out
  from under the pointer, which un-hovered it, which moved it back — a visible flicker loop. The
  toast stack is now always expanded, so hover changes no geometry.

- [#494](https://github.com/qlan-ro/mainframe/pull/494) [`e5480df`](https://github.com/qlan-ro/mainframe/commit/e5480dfa900b945ab32ddf4a0bc8cadf0b4b49a5) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix the crash on archiving a session ("Maximum update depth exceeded", React [#185](https://github.com/qlan-ro/mainframe/issues/185)).

  `useAdapters()` rebuilt its array on every render, and `useNewThreadAutoConfig` uses that array as an effect dependency — so the effect tore down and re-ran on every render. Both its body and its cleanup write to the store `ChatSurface` subscribes to, so each write re-rendered and re-armed it. Archiving the active session lands on an unresolved draft, which is the one state where that effect runs, so the loop crashed the window into the error boundary.

  `useAdapters()` is now memoized on the catalog, and `ChatSurface`'s no-active-thread fallback selects a shared idle value instead of a fresh object literal.

- [#529](https://github.com/qlan-ro/mainframe/pull/529) [`739b8d8`](https://github.com/qlan-ro/mainframe/commit/739b8d8e9baf1a808969fcb9e32c279703900c0a) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix the Claude adapter persisting session-scoped permission grants. It used to rewrite every permission update's destination to `.claude/settings.local.json` before echoing it back to the CLI, regardless of what the CLI itself declared — most damagingly for a permission-mode change, which landed as the project's new default mode. The adapter now forwards each update's declared destination as-is, with one added rule: a mode change is never forwarded to a persisting destination, so it can only ever apply to the running session.

  The same inverted rewrite is removed from the orphaned Node daemon (`packages/core`); its `setMode` guard was not ported there, since that daemon is unshipped and kept only for its `package.json` version.

  Entries this bug already wrote into `.claude/settings.local.json` — most notably a stray `defaultMode` — are not migrated or removed by this fix. If you see one you didn't set deliberately, delete it by hand.

- [#644](https://github.com/qlan-ro/mainframe/pull/644) [`d014308`](https://github.com/qlan-ro/mainframe/commit/d01430816d09011120ee446bb438ffe0a435e02d) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A permission request, a question, or a plan awaiting your answer now sits above
  the composer instead of at the end of the transcript, so it stays in view while
  you scroll back through the run it is blocking. The pinned slot caps itself at
  45% of the thread pane and scrolls inside itself, so a long plan never pushes
  the composer off screen — and, symmetrically, a long queued draft in the
  composer can no longer starve the slot down to nothing. Answering the gate
  returns the space to the transcript.

- [#412](https://github.com/qlan-ro/mainframe/pull/412) [`704799b`](https://github.com/qlan-ro/mainframe/commit/704799b92dcd3341b729e3e6e06d761314af2312) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix the preview capture toolbar in the Tauri app. Inspect-element and region-capture never worked: the preview child webview loads a remote origin, so Tauri's ACL silently denied every callback it invoked (picker results, navigation tracking, external-link opening). Those four callbacks now live in an inlined `preview-bridge` plugin granted to `preview-*` webviews via a remote capability. Screenshot annotation showed a blank preview in packaged builds: the production CSP blocked `data:` images, hiding the freeze-frame backdrop and capture thumbnails — `img-src` now allows `data:`. The annotation dialog also rendered _behind_ the live preview: a recreated webview is shown by default, but the visibility hook's dedup cache still held the old webview's state and suppressed the `setVisible(false)` that hides it — so the native webview composited over the annotation UI until a reload. The cache now resets whenever the webview is recreated.

  The capture toolbar's inspect/region/screenshot state is also cleaned up: inspect and region are now mutually exclusive toggles (selecting one cancels the other, clicking the active one turns it off, and a completed pick clears it), and the Restart glyph no longer duplicates the URL-bar reload icon. "Open in browser" now opens the current preview URL in the OS browser instead of silently re-navigating the embedded webview, and "Clear cache" clears the webview's Cache-API/storage entries and reloads instead of doing a plain navigate. The toggle-off teardown and "Clear cache" are implemented on both hosts (Tauri and Electron); on Electron, Clear cache also reloads bypassing the HTTP cache. Separately, an empty Run surface now keeps its split/close controls instead of hiding them behind the picker.

- [#436](https://github.com/qlan-ro/mainframe/pull/436) [`a5afda5`](https://github.com/qlan-ro/mainframe/commit/a5afda52bf5d0951f3efb7e19e1f7f4c8307b77f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix the preview and external-file surfaces: out-of-project chat file paths now open read-only instead of erroring, reopened external files stay read-only, and the Tauri preview child-webview no longer races or leaks orphans on rapid create/destroy or device-toggle remounts.

- [#421](https://github.com/qlan-ro/mainframe/pull/421) [`b1e1798`](https://github.com/qlan-ro/mainframe/commit/b1e179861f28e988a5a666252534c5110de88392) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix the empty preview surface after starting a New Session: the first send now selects the newly created session automatically, so a running preview on the same project/branch re-attaches without a manual sidebar click.

- [#645](https://github.com/qlan-ro/mainframe/pull/645) [`5015858`](https://github.com/qlan-ro/mainframe/commit/5015858fbdcbc031a5e278d4d5bb365c73964d84) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Previewing a Mainframe dev server no longer hangs on "Connecting to the daemon". The nested app was mistaking the preview webview for the host app.

- [#660](https://github.com/qlan-ro/mainframe/pull/660) [`4ae8393`](https://github.com/qlan-ro/mainframe/commit/4ae8393e69c93c2f2eabbaf75f7d19531089e0af) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix the zero-projects first-run screen never appearing: `reloadProjects` now shares one in-flight request across concurrently-mounted `useProjects()` consumers instead of firing a redundant fetch per mount, and `loading` now reflects only the initial load rather than flipping true on every reload — the latter previously caused an infinite mount/unmount loop between the first-run hero and the welcome screen on a fresh, project-less workspace.

- [#485](https://github.com/qlan-ro/mainframe/pull/485) [`32ad349`](https://github.com/qlan-ro/mainframe/commit/32ad349cb61088b807f3da5ad46d4b603832c009) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Ambient quota row now headlines the trusted session window instead of whichever window has the highest used percent, so a fresh session no longer gets buried behind a tighter weekly window.

- [#546](https://github.com/qlan-ro/mainframe/pull/546) [`82c23ba`](https://github.com/qlan-ro/mainframe/commit/82c23ba06b9502b22935252114e2eaf1aec5749d) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Remove Project in the sessions sidebar now opens the app's own confirmation dialog instead of a browser dialog the desktop webview never renders, so the action works at all. A removal the daemon rejects raises an error toast carrying its message and leaves the project in the list, instead of reporting a false success.

- [#445](https://github.com/qlan-ro/mainframe/pull/445) [`d83749e`](https://github.com/qlan-ro/mainframe/commit/d83749e76ac48d5e87fbe1eaf539dea2908b084d) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Pre-port hardening for the daemon Rust migration: GitService now runs raw `git` subprocesses with in-repo porcelain parsers (simple-git removed), SQLite schema evolution moved to numbered `PRAGMA user_version` migrations, black-box HTTP oracle tests added for settings/launch/attachments/tags/todos, and the wire contract frozen as generated snapshots under `docs/rust-port/`.

- [#642](https://github.com/qlan-ro/mainframe/pull/642) [`7c4da91`](https://github.com/qlan-ro/mainframe/commit/7c4da91cd38efed5ae4f0299a1dc7ad52353f185) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Replace the sidebar's hand-rolled scroll-edge fade with the shadcn `scroll-fade` utility, keeping only the sticky-header inset measurement and feeding it through the utility's mask override. The session panel's card bodies, the session tab strip, and the attachment rail now fade with content past their edges instead of clipping. The workspace tab strip also picked up the fade — it wasn't named in the brief, but leaving it clipped beside a fading session tab strip would keep the exact inconsistency this change removes.

  Engines older than the `animation-timeline: scroll()` floor (confirmed live on macOS 26.4.1; the exact lower bound is unconfirmed) now get the pre-adoption clip instead of shadcn's fallback, which pins a permanent both-edges dim.

- [#438](https://github.com/qlan-ro/mainframe/pull/438) [`761367d`](https://github.com/qlan-ro/mainframe/commit/761367db526cc999dd8488ad24148ebe7a073bff) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix dark-theme scrollbars: declare color-scheme and repair the mf-thin-scrollbar styling so surfaces no longer paint a white native track.

- [#432](https://github.com/qlan-ro/mainframe/pull/432) [`48de6cd`](https://github.com/qlan-ro/mainframe/commit/48de6cdc1217e2641d38ba85e612d73c8430382a) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix the session Context panel: report global CLAUDE.md/AGENTS.md with their real openable ~/.claude path, and stop listing duplicate skills and CLAUDE.md entries.

- [#638](https://github.com/qlan-ro/mainframe/pull/638) [`17f377d`](https://github.com/qlan-ro/mainframe/commit/17f377d9d1e4927ee2159d25386e1bffc92efdb1) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Sort the sidebar's session list by recent activity in every grouping. Grouping by project used to list each project's sessions in the order the app happened to receive them — an order that changed between restarts — and the name and status modes left their ties there too. Each section now leads with the most recently active session, and every mode resolves ties the same way.

- [#572](https://github.com/qlan-ro/mainframe/pull/572) [`373f085`](https://github.com/qlan-ro/mainframe/commit/373f085472643632c3ed01e9f0ffcef4de32fb61) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix the session panel never appearing in packaged builds: the panel's width measurement ran once before the chat surface's initializing branch gave way to the real layout row, so the observer never attached and the panel stayed permanently hidden. The host is now a state-backed callback ref that re-measures whenever the row mounts. Dev servers booted fast enough to always win that race, which is why it only ever reproduced in release builds.

- [#416](https://github.com/qlan-ro/mainframe/pull/416) [`48218b7`](https://github.com/qlan-ro/mainframe/commit/48218b7e4654ad592ad361b0c5c67fe27e57cf7f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Replace session status dots with provider logos and keep unread attention state independent of notification preferences.

  Session rows now show provider-specific logos, use full-color/animated states for working and waiting sessions, and keep unread styling keyed to both stable thread ids and daemon chat ids. Pending permissions, waiting sessions, and completed/error lifecycle updates now mark background sessions unread even when OS notifications are disabled. Read session titles use normal foreground styling, while unread titles use a heavier weight.

- [#547](https://github.com/qlan-ro/mainframe/pull/547) [`b93d09e`](https://github.com/qlan-ro/mainframe/commit/b93d09ed257efc28f5d71bdfc7372ea8f9a669fc) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix a session row's PR chip vanishing under width pressure: at most one PR ever renders inline (the most recent, created preferred over merely-mentioned), a count indicator always stands in above one PR, and hover no longer reflows the row — only the purely decorative worktree glyph and tag dots yield width, one at a time, and only ever at their own natural size.

- [#625](https://github.com/qlan-ro/mainframe/pull/625) [`f799bc5`](https://github.com/qlan-ro/mainframe/commit/f799bc50aa7896001aebef589382922717469b1a) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Keep a new session's tab open while it is a draft, and make it temporary once it is sent.

  Creating a session used to pin its tab immediately, so every new session accumulated a permanent tab wherever the pinned set happened to end. The strip now has a third slot: an unsent draft opens into it, where opening another session cannot displace it, and the first send demotes it into the ordinary preview slot — it turns italic, grows the "Keep open" pin, and the next session you open replaces it. The draft always renders last, so a new session is the end tab. The runtime's transient boot draft is told apart from a deliberate one by whether the session list had loaded when it was activated, so booting still leaves no stray "New Session" tab.

- [#443](https://github.com/qlan-ro/mainframe/pull/443) [`8189745`](https://github.com/qlan-ro/mainframe/commit/8189745d8deb596a8f9fc5480c88bb378f73ce51) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix the sessions-list scrollbar and pinned group headers. The mf-thin-scrollbar class mixed the standards scrollbar properties with ::-webkit-scrollbar rules; engines that honor the standard properties ignore the webkit rules, letting the native white classic scrollbar paint on warm panels — the class now uses the standards path only (thin, transparent, thumb on hover). Pinned group headers no longer show row content through them: the scroller's top padding opened a see-through band above the sticky header, and WKWebView's backdrop-filter does not reliably blur sibling rows scrolled beneath it — the pinned host now composites the glass tint over an opaque base. Also restores the sessions-list-scroll test hook that Virtuoso's own data-testid was overriding.

- [#619](https://github.com/qlan-ro/mainframe/pull/619) [`ae0d26d`](https://github.com/qlan-ro/mainframe/commit/ae0d26d035b2cb4b2bad3cf6bc40a621d4985977) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Mute the sidebar action labels so New Thread, Kanban and Automations sit at the same ink as the rows below them.

  Their icons were already muted, but the labels rendered at full sidebar foreground, making the three rows read as the loudest thing in the sidebar. They now use `text-muted-foreground`, the resting ink the project rows already use.

- [#504](https://github.com/qlan-ro/mainframe/pull/504) [`8425ab4`](https://github.com/qlan-ro/mainframe/commit/8425ab4c8c52d4d7abdfc8a3d826c3fa0f8ecc6a) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Sidebar now shows a session as Working while only background subagents are active.

  The sidebar's WS event router dropped `background_task.started|updated|ended` in its default case, so a session whose only live activity was a background subagent never triggered a reload — the badge stayed on Idle even though the daemon's `displayStatus` was already Working. The router now reloads the session list on all three background-task lifecycle events.

- [#470](https://github.com/qlan-ro/mainframe/pull/470) [`7db6b53`](https://github.com/qlan-ro/mainframe/commit/7db6b535c6ac400833446816112388917964cd71) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Overhaul the left sidebar's visual density and information architecture: unified per-level indentation across Projects/Sessions/Tasks/Tags (matching macOS outline conventions, full-width selection highlights on indented rows), all four root sections now independently collapsible and persisted, Context/Skills/Agents moved into the right inspector while Tasks moved into the left sidebar as its own section (per HIG, contextual detail vs. navigable collections), colored tag pills replacing neutral chips with color dots, a redesigned daemon selector card matching the mobile app's pattern, and numerous row-height/padding/font/scroll-behavior fixes throughout.

- [#475](https://github.com/qlan-ro/mainframe/pull/475) [`219ace1`](https://github.com/qlan-ro/mainframe/commit/219ace16e7be524b8282307dcd13e5b8f185e402) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The sessions list no longer reserves layout width for a scrollbar that is invisible at rest. A global `scrollbar-width: thin` made WebKit render a classic, space-reserving bar, shrinking every row by 13px to line a gutter whose thumb is transparent until hover; the list now uses a Radix ScrollArea, whose absolutely-positioned thumb overlays the rows at no layout cost.

  Fixes a latent bug in the shared `ScrollArea`: its `[&>div]:!block` rule used Tailwind v3's important-prefix syntax, which compiles to nothing under Tailwind v4, so the rule had never taken effect. Radix's `display: table` viewport wrapper now gets a viewport-bounded width as intended, restoring `truncate` on flex rows in every ScrollArea.

  The Tasks section now shows at most five tasks with a "View all N tasks" row, and sits in the bottom cluster below the flexible spacer. Project rows reserve full-strength foreground for the unread signal instead of using it at rest, matching the session-row convention.

- [#479](https://github.com/qlan-ro/mainframe/pull/479) [`d428031`](https://github.com/qlan-ro/mainframe/commit/d428031ac7cc14c5cd0295632db3b4990c3a0691) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Show context usage percentages for Codex sessions.

- [#477](https://github.com/qlan-ro/mainframe/pull/477) [`3e3ecbe`](https://github.com/qlan-ro/mainframe/commit/3e3ecbe3aa5536c1f1191a75caf10ad5451f1359) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Initialize new session composers with the same snapshotted defaults used on first send.

- [#622](https://github.com/qlan-ro/mainframe/pull/622) [`5d6a0a3`](https://github.com/qlan-ro/mainframe/commit/5d6a0a31070c0783ce2cc70536ce5768682e7e10) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Light the split pair's shared tab underline only while the split is on screen.

  A split groups two session tabs under one container in the title-bar strip, and that container drew its 2px underline unconditionally. Because a pair stays open while parked behind a third session, the strip could show three tabs wearing the selected underline at once — the pair's plus the focused tab's — leaving no way to tell which session you were actually looking at. The underline now lights on exactly the terms a lone tab's does: a member of the pair is the focused session. The container's faint tint is dropped with it, so grouping reads from the two tabs sitting adjacent rather than from a mark that outlives the split it describes.

- [#442](https://github.com/qlan-ro/mainframe/pull/442) [`4eab7ed`](https://github.com/qlan-ro/mainframe/commit/4eab7ed094a70d8c39087fb0590ca65067783ae1) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Stop leaking the daemon on quit and fail loudly on port collisions. macOS quit paths (Cmd+Q, updater relaunch) end the run loop without destroying windows, so the window-Destroyed handler never killed the daemon — the orphan kept the port and the next launch's daemon died on EADDRINUSE with no log line, leaving the UI silently talking to an old, contract-skewed daemon. The Tauri shell now also kills the daemon on RunEvent::Exit, reaps the child (no zombie), and watches for unexpected daemon exits, surfacing them through daemon:status. The daemon surfaces bind failures as logged fatal errors and reports its pid via /health so a stale port owner can be identified with one curl.

- [#552](https://github.com/qlan-ro/mainframe/pull/552) [`0548660`](https://github.com/qlan-ro/mainframe/commit/054866036d2673751b3312aa3d87bb1a71047391) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A saved provider default model that the adapter no longer offers is dropped when a new chat is created, instead of being handed to the CLI as an unknown model id.

- [#434](https://github.com/qlan-ro/mainframe/pull/434) [`f6b4b36`](https://github.com/qlan-ro/mainframe/commit/f6b4b36d2a330b8da39dd27acc1f5894b1005613) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Surface a Stop in the toolbar for any running launch config, even one started outside the toolbar.

- [#419](https://github.com/qlan-ro/mainframe/pull/419) [`84a3788`](https://github.com/qlan-ro/mainframe/commit/84a37888837a52096d8e6efb581ed1683332a3e4) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix subagent messages leaking into the main chat: partition task children by parentToolUseId (parallel and non-contiguous Tasks group correctly), end explore/progress grouping at subagent boundaries, surface in-content child tool_results, and suppress empty signature-only thinking blocks.

- [#635](https://github.com/qlan-ro/mainframe/pull/635) [`012e0b0`](https://github.com/qlan-ro/mainframe/commit/012e0b0d05cb7350935a0693c27a47a54b549794) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Switch sessions with ⌘1…⌘9, and hold ⌘ to see which number opens which tab. The strip and the sidebar both show the key, so ⌘4 stops being a guess. The Chat and Workspace surfaces move to ⌘⇧C and ⌘⇧W to free the digits.

- [#641](https://github.com/qlan-ro/mainframe/pull/641) [`97d17f7`](https://github.com/qlan-ro/mainframe/commit/97d17f792d9769a69829d669daa67ac24c6c50d0) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Order the session rail's Tasks panel by last touched, in-progress tasks above open ones, so a task you just added or edited sits at the top instead of the bottom.

- [#612](https://github.com/qlan-ro/mainframe/pull/612) [`77eb70a`](https://github.com/qlan-ro/mainframe/commit/77eb70a6bc5024422fbfe6294f206c832e5b63d7) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Keep pinned chat transcripts at the bottom across WKWebView content reflows.

- [#462](https://github.com/qlan-ro/mainframe/pull/462) [`c213f85`](https://github.com/qlan-ro/mainframe/commit/c213f851c2790a391ec576f2e319c9ff32fb98ac) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix drag-and-drop not working on the Tasks kanban board, and add drag visual feedback.

  Tauri's native window-level drag/drop interceptor is enabled by default (`dragDropEnabled`), which swallows a drag session before the page's HTML5 `dragstart`/`dragover`/`drop` listeners ever fire. The kanban board (`TaskCard`/`TaskColumn`) and the composer's file-attachment dropzone both use plain HTML5 DnD (no native Tauri file-drop API is used anywhere), so setting `"dragDropEnabled": false` on the main window unblocks both without touching any OS-level file-drop feature.

  While fixing this, `TaskCard` now dims to 50% opacity while being dragged, and `TaskColumn` highlights with a tinted background and ring while a drag hovers over it — feedback that was previously invisible because the drag never reached the page at all.

- [#411](https://github.com/qlan-ro/mainframe/pull/411) [`f3754e6`](https://github.com/qlan-ro/mainframe/commit/f3754e69e123930d4ec78604f6332632e81117f0) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix the packaged Tauri app hanging on "waiting for daemon". The daemon's CORS
  allowlist only accepted `http(s)://localhost|127.0.0.1` origins, so it never
  returned `Access-Control-Allow-Origin` for the packaged Tauri webview, whose
  page is served from the `tauri://localhost` custom scheme (`http://tauri.localhost`
  on Windows). WKWebView then blocked every daemon response as a CORS error and the
  renderer's `/health` poll could never succeed — even though the daemon was healthy.
  The allowlist now includes the Tauri webview origins.

- [#635](https://github.com/qlan-ro/mainframe/pull/635) [`012e0b0`](https://github.com/qlan-ro/mainframe/commit/012e0b0d05cb7350935a0693c27a47a54b549794) Thanks [@doruchiulan](https://github.com/doruchiulan)! - ⌘J opens a terminal in the workspace, revealing the surface if it was hidden.

- [#626](https://github.com/qlan-ro/mainframe/pull/626) [`6722a60`](https://github.com/qlan-ro/mainframe/commit/6722a60c1e1999c5e53c10919e9b7b7f42584f7f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Keep scrollbar thumbs visible in Tauri webviews.

- [#593](https://github.com/qlan-ro/mainframe/pull/593) [`4ac8666`](https://github.com/qlan-ro/mainframe/commit/4ac86664cb9b5d61fc3270ddd1fdd795507fa19c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Stop showing two working indicators at once. While a tool call was the last part of a running turn, the message rendered a bare pulse dot on top of the thread's "Working… 12s" row, with the message timestamp between them. The per-message dot is now suppressed in the main thread and kept only in nested subagent transcripts, which have no thread-level indicator.

- [#569](https://github.com/qlan-ro/mainframe/pull/569) [`074f06c`](https://github.com/qlan-ro/mainframe/commit/074f06c33c941c7d8dcfa2ba71e939a6c466dc61) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Retire the v1 layer from packages/ui. The duplicated tooltip, hint, popover, dropdown-menu and scroll-area primitives now render through their v2 counterparts; every generic `mf-*` colour and the whole v1 type scale are swept onto v2 semantics and deleted from the bridge sheet, which now holds only domain palettes and app chrome with no v2 equivalent.

- [#668](https://github.com/qlan-ro/mainframe/pull/668) [`fbf7f08`](https://github.com/qlan-ro/mainframe/commit/fbf7f0866550d0b62edf2b17a8478667d1b66ed9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Focus the terminal when you open one, so ⌘J (or a click on a terminal tab) leaves you ready to type.

- [#549](https://github.com/qlan-ro/mainframe/pull/549) [`2b648e8`](https://github.com/qlan-ro/mainframe/commit/2b648e8b26e33465f0fc5f60c0253a648d3aa600) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix attachments against a remote daemon: a stale device token used to fail the upload silently, drop the user's files from the composer, and show a bare "Failed to send" with no way back. A remote 401/403 now marks that daemon `needs-repair` in the footer (the stored token is untouched), the failed message names the cause (authorization, size, or unreachable) instead of a raw HTTP status, and the attachments the send consumed are put back into the composer instead of vanishing. Completing a re-pair swaps the live token in place, so the next send works without restarting the app.

  The Rust daemon (`packages/core-rs`, not a changeset package) now logs one structured record per attachment-upload outcome and per rejected-auth request — accepted/rejected, count, byte total, reason — with no file names, bytes, or tokens. It also stops axum's default 2 MB body limit from shadowing the daemon's explicit 30 MB layer, which was silently rejecting any attachment over ~1.5 MB with an empty-bodied 413 on every daemon, local or remote.

- [#561](https://github.com/qlan-ro/mainframe/pull/561) [`c06fc02`](https://github.com/qlan-ro/mainframe/commit/c06fc02a5da65c7e735ec92e385b5c808c1f53df) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Codex sub-agent delegations (`CollabAgent`) now render as a titled sub-agent card showing the delegated task, the sub-agent's nested transcript, and its own final message. A sub-agent's turn no longer ends the parent session's turn or moves its context gauge.

- [#560](https://github.com/qlan-ro/mainframe/pull/560) [`b614ae9`](https://github.com/qlan-ro/mainframe/commit/b614ae9bc59653f40b5415fee952f075b2eba9d6) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix plan-mode approval on the Rust daemon: approving a plan now applies the execution mode you chose, and "clear context and implement" restarts the session with the plan instead of leaving it stuck in plan mode.

- [#583](https://github.com/qlan-ro/mainframe/pull/583) [`f2a9d0b`](https://github.com/qlan-ro/mainframe/commit/f2a9d0bb2891d766f5db603c8c47e4f7c7c50f52) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix remote daemons paired over plain http: the paired scheme is now persisted and honored everywhere the endpoint is rebuilt, so an http remote connects instead of silently becoming unreachable. Plain http is refused at pairing time for any host other than loopback, with a clear explanation before a pairing code is spent.

- [#602](https://github.com/qlan-ro/mainframe/pull/602) [`aeee900`](https://github.com/qlan-ro/mainframe/commit/aeee9008a8c1a7a7a8a973906e537f9ee07779c9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Move the assistant-ui set to the 0.15 line, replacing the legacy context hooks it removes with `useAui`/`useAuiState` selectors. No user-facing change.

- [#601](https://github.com/qlan-ro/mainframe/pull/601) [`5378940`](https://github.com/qlan-ro/mainframe/commit/5378940150537f7ee721374aec81c913d1ae26c9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Internal cleanup: the shared surface-host geometry constant is retired into the surface host component itself, and the dead command-palette inspector icon entry and the unused right-rail sidebar glyph are removed. No user-visible change.

- [#604](https://github.com/qlan-ro/mainframe/pull/604) [`010a14c`](https://github.com/qlan-ro/mainframe/commit/010a14c4485d1315f733c2210b429663011e6ccc) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Session tabs now restore against the settled thread list, so a reload no longer drops every tab but the active one, and a failed or empty list no longer overwrites the persisted set.

- [#584](https://github.com/qlan-ro/mainframe/pull/584) [`3f63f15`](https://github.com/qlan-ro/mainframe/commit/3f63f157ffc966af0e3c0e805252beb5c5e24e1f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The composer's @ button opens the mention picker instead of sending the message.

- [#606](https://github.com/qlan-ro/mainframe/pull/606) [`34a8780`](https://github.com/qlan-ro/mainframe/commit/34a8780d06070c05a56406c04c444863a0f25232) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Starting a session no longer leaves a second, unselectable tab behind — the draft tab becomes the session's tab in place.

- [#636](https://github.com/qlan-ro/mainframe/pull/636) [`4576784`](https://github.com/qlan-ro/mainframe/commit/4576784d88678e285be80dd5ffd78bf7282db8b0) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The Kanban board and the Automations library each get their own in-modal project picker, seeded from the sidebar's project filter on every open. Both surfaces now always open — with no session active or a projectless draft, they offer a project picker instead of a dead click — and an in-modal change is local to that open: it never writes back to the sidebar filter and is forgotten on close.

- [#481](https://github.com/qlan-ro/mainframe/pull/481) [`12a4d83`](https://github.com/qlan-ro/mainframe/commit/12a4d83a2fdb9ca688c37fc07c264bb5e1335a9c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add GitHub sync fields to the todos plugin schema so issue creation/sync has somewhere to write closed_at, state_reason, author, and remote linkage.

- [#437](https://github.com/qlan-ro/mainframe/pull/437) [`ec7cca7`](https://github.com/qlan-ro/mainframe/commit/ec7cca73c60c238cec57f5e1606377a21751314b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Refetch todos when the Tasks modal or quick-add opens so it shows current data instead of boot-time statuses.

- [#663](https://github.com/qlan-ro/mainframe/pull/663) [`6429c50`](https://github.com/qlan-ro/mainframe/commit/6429c50fe1a04eeaec25386afed93083a6518219) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Centre the macOS traffic lights on the sidebar header row, and move the Update pill to sit beside them. The lights sat 5px below the row's 24px midline in packaged builds: macOS 26 renders the classic button metrics for binaries linked against SDK ≤ 15 (every release build — the CI runner is macos-14), where the cluster centre lands at y + 2, while a locally built dev app links SDK 26 and centres at y − 2. Tuning by eye against a dev window therefore misaligned every release. tauri.conf.json now carries the packaged-correct y (22) and tauri:dev patches it to 26, so both builds centre on the same midline.

- [#661](https://github.com/qlan-ro/mainframe/pull/661) [`d34ba53`](https://github.com/qlan-ro/mainframe/commit/d34ba5327db55bed792a9feb2d117ee8dc98ab53) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The macOS traffic lights no longer vanish when the window loses focus in a
  theme that differs from the system appearance. macOS draws the inactive
  buttons for the window's appearance, and with the overlay title bar their
  backdrop is the app content — dark-appearance inactive buttons are white,
  invisible on the light theme. The native window theme now tracks the app
  theme (`setWindowTheme` on the host bridge; System follows the OS).

- [#627](https://github.com/qlan-ro/mainframe/pull/627) [`2077f7c`](https://github.com/qlan-ro/mainframe/commit/2077f7c2340fd01fdd2abe775d8a345c4afc4f9e) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Return the transcript to its newest message when you switch sessions. Every session shares one scrolling viewport, so reading back in one session left every session opened after it parked at that same offset, mid-history.

- [#649](https://github.com/qlan-ro/mainframe/pull/649) [`ffa0020`](https://github.com/qlan-ro/mainframe/commit/ffa00201b9be4d794f17571f3ddce5fefb57dce3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fixed the first-run tutorial popover clipping off the right edge of the
  viewport on step 4 ("Open the workspace"), whose anchor sits near the right
  edge of the toolbar. The label card's horizontal position is now clamped
  against both viewport edges, not just the left.

- [#628](https://github.com/qlan-ro/mainframe/pull/628) [`d1023b0`](https://github.com/qlan-ro/mainframe/commit/d1023b04856eb740f7395dbf377c7edbeceaabb6) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Prevent release Tauri webviews from rubber-banding the app shell when scrolling past a transcript boundary.

- [#612](https://github.com/qlan-ro/mainframe/pull/612) [`77eb70a`](https://github.com/qlan-ro/mainframe/commit/77eb70a6bc5024422fbfe6294f206c832e5b63d7) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Session-panel rework and chrome cleanups: the rail is always visible and vertically centred (it used to vanish below 876px and cover the find band); Background Activity, Launch, and Tasks are now independent stacked glass panels toggled from the rail (Tasks moved out of the left sidebar); branch management left the titlebar and lives on the welcome screen and the session panel's branch row; automations can be deleted from the library, are scoped to the selected project (plus unscoped ones), and each row is annotated with its project.

- [#428](https://github.com/qlan-ro/mainframe/pull/428) [`7127094`](https://github.com/qlan-ro/mainframe/commit/7127094834d0d13a3920ccaf8fa9cac4de0018ee) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Batch of chat and editor fixes: make console log output selectable, keep the thinking indicator inline after the last message, allow expanding in-progress bash tool cards, prefill the composer when running a todo in a session, and add an agent-annotation comment gutter to the diff viewer.

- [#565](https://github.com/qlan-ro/mainframe/pull/565) [`980a5fc`](https://github.com/qlan-ro/mainframe/commit/980a5fc17be65018b70c213866c9464c28568cc9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Rebase the v2 UI clone on the stock shadcn Luma preset. The custom token layer — named type rungs, compressed spacing, `mf-*` colours, three colour schemes, three window styles — is gone; v2 now renders on the preset's sheet with the macOS system blue as `--primary`.

- [#565](https://github.com/qlan-ro/mainframe/pull/565) [`980a5fc`](https://github.com/qlan-ro/mainframe/commit/980a5fc17be65018b70c213866c9464c28568cc9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Switch the v2 UI clone from the `radix-luma` style to `radix-vega`. Luma's pill geometry was too round for this app; vega squares the controls, tightens the sidebar rows and returns inputs to outlined fields. The token sheet is unchanged — the two styles ship identical stylesheets.

- [#585](https://github.com/qlan-ro/mainframe/pull/585) [`7176cca`](https://github.com/qlan-ro/mainframe/commit/7176ccaccfd3d9edd0d553f755f83630b286559d) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add the `ultra` reasoning-effort level so the composer can offer and persist it.

- [#621](https://github.com/qlan-ro/mainframe/pull/621) [`a49f893`](https://github.com/qlan-ro/mainframe/commit/a49f893e60d934b621488f6f9b9aa58fdeaa9df2) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Shrink the update pill so it fits the title-bar row it lives in.

  "Install update — v2.0.0-rc.25 is available" measured 249px in a slot that is under 100px wide at the default sidebar width, and it rendered in bold primary — the loudest thing in otherwise muted chrome. The pill now reads Update / 47% / Restart, carries the version and the next step in its hint, and is built on the `Badge` primitive it used to hand-roll, so it inherits the focus ring and the 12px icon.

- [#556](https://github.com/qlan-ro/mainframe/pull/556) [`5767796`](https://github.com/qlan-ro/mainframe/commit/5767796745e98c42a97f264fa67a9ab87aad2095) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Keep long unbreakable text inside the user bubble.

  A message containing a token longer than the bubble — a URL, an absolute path, a long inline-code span — used to paint past the card's border and over the transcript, because neither the user card, the queued card, nor the approved-plan card opted into word breaking. All three now break a word that cannot fit, and only such a word: ordinary messages wrap exactly where they did before. The plan card no longer sets `overflow-hidden`, which was silently clipping the same content instead of showing it.

- [#615](https://github.com/qlan-ro/mainframe/pull/615) [`4218e89`](https://github.com/qlan-ro/mainframe/commit/4218e8941da57b79301f0e5ba87c7cb86ce08073) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Keep scrollbar tracks transparent in macOS WKWebView.

- [#422](https://github.com/qlan-ro/mainframe/pull/422) [`db6a25d`](https://github.com/qlan-ro/mainframe/commit/db6a25d4f1725447842b5ad35df152d6854caeda) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix the worktree chip icons staying stale after joining or creating a worktree: the composer config mirror now adopts chat updates that change only worktreePath/branchName, and the shell identity (titlebar branch chip, chat header, branch popover) re-derives custom from the remoteId-keyed thread entry so sessions created in the current app run update too.

- [#520](https://github.com/qlan-ro/mainframe/pull/520) [`5f7fdca`](https://github.com/qlan-ro/mainframe/commit/5f7fdcaaef0c5b5a0b2624cc6d1037a70d1b4dbc) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix "Could not switch worktree — No such file or directory (os error 2)" when accepting a worktree-switch offer. Claude's own worktree tool relocates the session transcript as soon as the agent enters the worktree, so by the time the daemon rebinds the chat there is nothing left to move. That absence is now expected rather than fatal. When the move does fail for a real reason, the chat restarts on its current binding instead of being left stopped and unbound, and the toast explains what happened instead of quoting the raw OS error. Moving session files also no longer overwrites a transcript that is already at the destination, so a leftover file in the old directory cannot replace the live one. After a successful move the chat's stored transcript path now follows the transcript into the worktree instead of pointing at the directory it just left.

  Worktree offers no longer go missing after a worktree is deleted and recreated at the same path. A chat now remembers each worktree it has already seen by identity rather than by path alone, and refreshes that record on every scan instead of freezing it when the chat starts. A worktree rebuilt in place is a different worktree, so it is offered again — even when the remove and the add run as a single command and the path never appears to have gone away.

  Switching worktrees mid-session no longer leaves the thread stuck on "Composing…" with a Stop button. The switch restarts the CLI, and the restart alone was being read as a turn in flight; since no turn was running, nothing ever arrived to clear it.

  Switching is now blocked while the agent is answering, rather than cutting the answer off. The offer stays on screen and says it becomes available once the response finishes.

  The composer's worktree control is blocked on the same terms. Isolating a session, moving it to another worktree, or dropping its worktree each restart the CLI, so all three now wait for the response to finish. The popover still opens and still lists the branches and worktrees on offer — they are only disabled, under a note saying when they come back — and the daemon refuses the request even if it arrives another way.

- [#433](https://github.com/qlan-ro/mainframe/pull/433) [`f2fa02c`](https://github.com/qlan-ro/mainframe/commit/f2fa02c9312719951eef2f2a7384deb1476f98ef) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Keep live file-watching reliable and stop a spurious boot-time CSP error. The editor now re-subscribes its file watches on every WebSocket reconnect and the daemon re-arms watchers after inode-replacing (atomic) saves, so external edits keep reaching the open editor and the disk-conflict banner now also shows for markdown files. The client no longer opens a doomed `ws://127.0.0.1:0` connection before the daemon target is seeded.

- Updated dependencies [[`ce1d38d`](https://github.com/qlan-ro/mainframe/commit/ce1d38dc1408d8d70a88eed870ed24db171e71d4), [`b717a3f`](https://github.com/qlan-ro/mainframe/commit/b717a3fe7313ec68efff25cdf6b1fe5c7eca9d52), [`feebc74`](https://github.com/qlan-ro/mainframe/commit/feebc74c25681719d71d9eb7ecf99768735d92c8), [`5ca7b08`](https://github.com/qlan-ro/mainframe/commit/5ca7b08e5725100ee5ea1cdb1fa58c197bdb0709), [`5ca7b08`](https://github.com/qlan-ro/mainframe/commit/5ca7b08e5725100ee5ea1cdb1fa58c197bdb0709), [`6ffd7ec`](https://github.com/qlan-ro/mainframe/commit/6ffd7eca28cbbfb269babe0b088b15402dfbb62f), [`030e4dc`](https://github.com/qlan-ro/mainframe/commit/030e4dccde96df128fcc92b8b2502318e0cd8911), [`0e747c2`](https://github.com/qlan-ro/mainframe/commit/0e747c29e5c69b915df5157812c3841318d74385), [`a8ec7b1`](https://github.com/qlan-ro/mainframe/commit/a8ec7b1878df3f9562591ab070a90bff98e8a8d2), [`25ea938`](https://github.com/qlan-ro/mainframe/commit/25ea93843e5215a5c0a7b0b1f4ee7757b868be1c), [`08c03b1`](https://github.com/qlan-ro/mainframe/commit/08c03b1686ed860c340629975b9bdcd7d324c9aa), [`280edfc`](https://github.com/qlan-ro/mainframe/commit/280edfca572c06095b89d775cf866c76a81f280f), [`305c5f7`](https://github.com/qlan-ro/mainframe/commit/305c5f79273a74d379b09493db990427b533db2b), [`9c724e6`](https://github.com/qlan-ro/mainframe/commit/9c724e6d3a87433b5e59ccab2b7064dde602772b), [`20f3266`](https://github.com/qlan-ro/mainframe/commit/20f32662d1e1d4095fc5f0e4f426e97ed3f59ad3), [`17a2630`](https://github.com/qlan-ro/mainframe/commit/17a26309dd9369ac6a381642a5377cb0a81ad77e), [`dcbdc72`](https://github.com/qlan-ro/mainframe/commit/dcbdc72291800a1fe026f6b9e0ada95d6b415037), [`421353a`](https://github.com/qlan-ro/mainframe/commit/421353ac1518fe3df53a95fa5d67759ec7c4385e), [`1a21bd0`](https://github.com/qlan-ro/mainframe/commit/1a21bd001a67ba8fb5d05d9b6fcb503e9053502e), [`a5afda5`](https://github.com/qlan-ro/mainframe/commit/a5afda52bf5d0951f3efb7e19e1f7f4c8307b77f), [`0a0cc88`](https://github.com/qlan-ro/mainframe/commit/0a0cc88a31f22a8742225540ce4d1f24d4819579), [`ef2b51c`](https://github.com/qlan-ro/mainframe/commit/ef2b51c6fdde0f5f0e8649f86055f7856ba7d7af), [`cde52fd`](https://github.com/qlan-ro/mainframe/commit/cde52fd3cc1649ffb56782cea1ba19f16caf50ca), [`f906d18`](https://github.com/qlan-ro/mainframe/commit/f906d187ef1544514d7f21a482a3f1789cbd4b04), [`f906d18`](https://github.com/qlan-ro/mainframe/commit/f906d187ef1544514d7f21a482a3f1789cbd4b04), [`13078f0`](https://github.com/qlan-ro/mainframe/commit/13078f02c34cecea7e46c7c8c79f4acfe743bf2d), [`4e0e305`](https://github.com/qlan-ro/mainframe/commit/4e0e305214495be90447fb0fc4c73361fd4119bb), [`4c9671d`](https://github.com/qlan-ro/mainframe/commit/4c9671dcbef9e2f6bd24a26e26a797b219bbdbab), [`f2a9d0b`](https://github.com/qlan-ro/mainframe/commit/f2a9d0bb2891d766f5db603c8c47e4f7c7c50f52), [`d34ba53`](https://github.com/qlan-ro/mainframe/commit/d34ba5327db55bed792a9feb2d117ee8dc98ab53), [`7176cca`](https://github.com/qlan-ro/mainframe/commit/7176ccaccfd3d9edd0d553f755f83630b286559d), [`41c87af`](https://github.com/qlan-ro/mainframe/commit/41c87af258415f88863a72df4a49b5ebfb045866), [`5f7fdca`](https://github.com/qlan-ro/mainframe/commit/5f7fdcaaef0c5b5a0b2624cc6d1037a70d1b4dbc)]:
  - @qlan-ro/mainframe-types@2.0.0


## 2.0.0-rc.29


### Patch Changes

- [#663](https://github.com/qlan-ro/mainframe/pull/663) [`6429c50`](https://github.com/qlan-ro/mainframe/commit/6429c50fe1a04eeaec25386afed93083a6518219) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Centre the macOS traffic lights on the sidebar header row, and move the Update pill to sit beside them. The lights sat 5px below the row's 24px midline in packaged builds: macOS 26 renders the classic button metrics for binaries linked against SDK ≤ 15 (every release build — the CI runner is macos-14), where the cluster centre lands at y + 2, while a locally built dev app links SDK 26 and centres at y − 2. Tuning by eye against a dev window therefore misaligned every release. tauri.conf.json now carries the packaged-correct y (22) and tauri:dev patches it to 26, so both builds centre on the same midline.

- [#661](https://github.com/qlan-ro/mainframe/pull/661) [`d34ba53`](https://github.com/qlan-ro/mainframe/commit/d34ba5327db55bed792a9feb2d117ee8dc98ab53) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The macOS traffic lights no longer vanish when the window loses focus in a
  theme that differs from the system appearance. macOS draws the inactive
  buttons for the window's appearance, and with the overlay title bar their
  backdrop is the app content — dark-appearance inactive buttons are white,
  invisible on the light theme. The native window theme now tracks the app
  theme (`setWindowTheme` on the host bridge; System follows the OS).
- Updated dependencies [[`4ae8393`](https://github.com/qlan-ro/mainframe/commit/4ae8393e69c93c2f2eabbaf75f7d19531089e0af), [`6429c50`](https://github.com/qlan-ro/mainframe/commit/6429c50fe1a04eeaec25386afed93083a6518219), [`d34ba53`](https://github.com/qlan-ro/mainframe/commit/d34ba5327db55bed792a9feb2d117ee8dc98ab53)]:
  - @qlan-ro/mainframe-ui@2.0.0-rc.29


### Patch Changes

- [#661](https://github.com/qlan-ro/mainframe/pull/661) [`d34ba53`](https://github.com/qlan-ro/mainframe/commit/d34ba5327db55bed792a9feb2d117ee8dc98ab53) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The macOS traffic lights no longer vanish when the window loses focus in a
  theme that differs from the system appearance. macOS draws the inactive
  buttons for the window's appearance, and with the overlay title bar their
  backdrop is the app content — dark-appearance inactive buttons are white,
  invisible on the light theme. The native window theme now tracks the app
  theme (`setWindowTheme` on the host bridge; System follows the OS).


### Patch Changes

- [#660](https://github.com/qlan-ro/mainframe/pull/660) [`4ae8393`](https://github.com/qlan-ro/mainframe/commit/4ae8393e69c93c2f2eabbaf75f7d19531089e0af) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix the zero-projects first-run screen never appearing: `reloadProjects` now shares one in-flight request across concurrently-mounted `useProjects()` consumers instead of firing a redundant fetch per mount, and `loading` now reflects only the initial load rather than flipping true on every reload — the latter previously caused an infinite mount/unmount loop between the first-run hero and the welcome screen on a fresh, project-less workspace.

- [#663](https://github.com/qlan-ro/mainframe/pull/663) [`6429c50`](https://github.com/qlan-ro/mainframe/commit/6429c50fe1a04eeaec25386afed93083a6518219) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Centre the macOS traffic lights on the sidebar header row, and move the Update pill to sit beside them. The lights sat 5px below the row's 24px midline in packaged builds: macOS 26 renders the classic button metrics for binaries linked against SDK ≤ 15 (every release build — the CI runner is macos-14), where the cluster centre lands at y + 2, while a locally built dev app links SDK 26 and centres at y − 2. Tuning by eye against a dev window therefore misaligned every release. tauri.conf.json now carries the packaged-correct y (22) and tauri:dev patches it to 26, so both builds centre on the same midline.

- [#661](https://github.com/qlan-ro/mainframe/pull/661) [`d34ba53`](https://github.com/qlan-ro/mainframe/commit/d34ba5327db55bed792a9feb2d117ee8dc98ab53) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The macOS traffic lights no longer vanish when the window loses focus in a
  theme that differs from the system appearance. macOS draws the inactive
  buttons for the window's appearance, and with the overlay title bar their
  backdrop is the app content — dark-appearance inactive buttons are white,
  invisible on the light theme. The native window theme now tracks the app
  theme (`setWindowTheme` on the host bridge; System follows the OS).
- Updated dependencies [[`d34ba53`](https://github.com/qlan-ro/mainframe/commit/d34ba5327db55bed792a9feb2d117ee8dc98ab53)]:
  - @qlan-ro/mainframe-types@2.0.0-rc.29


## 2.0.0-rc.28


### Patch Changes

- Updated dependencies [[`012e0b0`](https://github.com/qlan-ro/mainframe/commit/012e0b0d05cb7350935a0693c27a47a54b549794), [`3563760`](https://github.com/qlan-ro/mainframe/commit/35637600af77f33c530621ca7335384208bf0137), [`012e0b0`](https://github.com/qlan-ro/mainframe/commit/012e0b0d05cb7350935a0693c27a47a54b549794), [`cec67c4`](https://github.com/qlan-ro/mainframe/commit/cec67c4234d02f09996e707b9932a450d46570d8), [`e353dcf`](https://github.com/qlan-ro/mainframe/commit/e353dcf4529ef28c74a6011ede03346d92703faa), [`012e0b0`](https://github.com/qlan-ro/mainframe/commit/012e0b0d05cb7350935a0693c27a47a54b549794), [`012e0b0`](https://github.com/qlan-ro/mainframe/commit/012e0b0d05cb7350935a0693c27a47a54b549794), [`012e0b0`](https://github.com/qlan-ro/mainframe/commit/012e0b0d05cb7350935a0693c27a47a54b549794), [`012e0b0`](https://github.com/qlan-ro/mainframe/commit/012e0b0d05cb7350935a0693c27a47a54b549794), [`ffa0020`](https://github.com/qlan-ro/mainframe/commit/ffa00201b9be4d794f17571f3ddce5fefb57dce3)]:
  - @qlan-ro/mainframe-ui@2.0.0-rc.28


### Minor Changes

- [#657](https://github.com/qlan-ro/mainframe/pull/657) [`cec67c4`](https://github.com/qlan-ro/mainframe/commit/cec67c4234d02f09996e707b9932a450d46570d8) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The Workspace surface's Files panel is now a persistent docked sidebar on the right edge instead of a floating overlay — it resizes the content pane rather than covering it, and stays open across file picks. Its open state persists per project/worktree, and it closes only via its own toggle (no more light-dismiss on Escape or an outside click). The trigger icon changed from a folder glyph to `PanelRight`, mirroring the left sidebar's static `PanelLeftIcon`.

- [#635](https://github.com/qlan-ro/mainframe/pull/635) [`012e0b0`](https://github.com/qlan-ro/mainframe/commit/012e0b0d05cb7350935a0693c27a47a54b549794) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Rebind any keyboard shortcut in Settings → Keybindings. Recording a chord another action holds offers to take it, and the loser is left unassigned rather than silently sharing the key.

- [#635](https://github.com/qlan-ro/mainframe/pull/635) [`012e0b0`](https://github.com/qlan-ro/mainframe/commit/012e0b0d05cb7350935a0693c27a47a54b549794) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Replace the nine independent keydown listeners with one declarative shortcut registry and a single dispatcher, add the session-tab (⌃1…⌃9, ⌃Tab/⌃⇧Tab), open-in-split (⌘⇧\\), focus-composer (⌘L) and cheat-sheet (⌘/) bindings the app lacked, and ship a read-only cheat sheet (also reachable from the command palette) that renders every declared shortcut.

### Patch Changes

- [#635](https://github.com/qlan-ro/mainframe/pull/635) [`012e0b0`](https://github.com/qlan-ro/mainframe/commit/012e0b0d05cb7350935a0693c27a47a54b549794) Thanks [@doruchiulan](https://github.com/doruchiulan)! - ⌘T opens a blank browser tab in the workspace, ready for an address.

- [#650](https://github.com/qlan-ro/mainframe/pull/650) [`3563760`](https://github.com/qlan-ro/mainframe/commit/35637600af77f33c530621ca7335384208bf0137) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Softened the user message bubble's fill (`--bubble-tinted`) to a paler, less
  saturated tint in both themes — closer to a soft near-white blue than the
  previous saturated periwinkle. Contrast against body ink still clears WCAG
  4.5:1 by a wide margin in both themes.

- [#635](https://github.com/qlan-ro/mainframe/pull/635) [`012e0b0`](https://github.com/qlan-ro/mainframe/commit/012e0b0d05cb7350935a0693c27a47a54b549794) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The command palette moves to ⌘K, the gesture it shares with every other spotlight. ⌘O goes back to meaning "open a file".

- [#648](https://github.com/qlan-ro/mainframe/pull/648) [`e353dcf`](https://github.com/qlan-ro/mainframe/commit/e353dcf4529ef28c74a6011ede03346d92703faa) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix a project added from the empty first-run state never appearing until a full reload. `useProjects()` moved from a per-caller `useState` to a shared `store/projects.ts` store, so a reload issued from one mounted consumer (e.g. the "Add project" CTA) now updates every other one — the sidebar and chat surface included.

- [#635](https://github.com/qlan-ro/mainframe/pull/635) [`012e0b0`](https://github.com/qlan-ro/mainframe/commit/012e0b0d05cb7350935a0693c27a47a54b549794) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Switch sessions with ⌘1…⌘9, and hold ⌘ to see which number opens which tab. The strip and the sidebar both show the key, so ⌘4 stops being a guess. The Chat and Workspace surfaces move to ⌘⇧C and ⌘⇧W to free the digits.

- [#635](https://github.com/qlan-ro/mainframe/pull/635) [`012e0b0`](https://github.com/qlan-ro/mainframe/commit/012e0b0d05cb7350935a0693c27a47a54b549794) Thanks [@doruchiulan](https://github.com/doruchiulan)! - ⌘J opens a terminal in the workspace, revealing the surface if it was hidden.

- [#649](https://github.com/qlan-ro/mainframe/pull/649) [`ffa0020`](https://github.com/qlan-ro/mainframe/commit/ffa00201b9be4d794f17571f3ddce5fefb57dce3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fixed the first-run tutorial popover clipping off the right edge of the
  viewport on step 4 ("Open the workspace"), whose anchor sits near the right
  edge of the toolbar. The label card's horizontal position is now clamped
  against both viewport edges, not just the left.
- Updated dependencies []:
  - @qlan-ro/mainframe-types@2.0.0-rc.28


## 2.0.0-rc.27


### Patch Changes

- [#645](https://github.com/qlan-ro/mainframe/pull/645) [`5015858`](https://github.com/qlan-ro/mainframe/commit/5015858fbdcbc031a5e278d4d5bb365c73964d84) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Previewing a Mainframe dev server no longer hangs on "Connecting to the daemon". The nested app was mistaking the preview webview for the host app.

- Updated dependencies [[`a8ec7b1`](https://github.com/qlan-ro/mainframe/commit/a8ec7b1878df3f9562591ab070a90bff98e8a8d2), [`8d6573e`](https://github.com/qlan-ro/mainframe/commit/8d6573ea5c406d9f634edcf99cef8d16c86aa5cd), [`8691fa5`](https://github.com/qlan-ro/mainframe/commit/8691fa5534814a27fefacce6921847e43ee6b37f), [`b1c083c`](https://github.com/qlan-ro/mainframe/commit/b1c083c0675166d87e0d89df94d37df6e7fdc3b6), [`67bbe2e`](https://github.com/qlan-ro/mainframe/commit/67bbe2e31db47c4eb81375f41c1d52c1a93afa4a), [`ac1e24d`](https://github.com/qlan-ro/mainframe/commit/ac1e24da04fa7d215107c5083a1166320059e60a), [`d014308`](https://github.com/qlan-ro/mainframe/commit/d01430816d09011120ee446bb438ffe0a435e02d), [`5015858`](https://github.com/qlan-ro/mainframe/commit/5015858fbdcbc031a5e278d4d5bb365c73964d84), [`7c4da91`](https://github.com/qlan-ro/mainframe/commit/7c4da91cd38efed5ae4f0299a1dc7ad52353f185), [`17f377d`](https://github.com/qlan-ro/mainframe/commit/17f377d9d1e4927ee2159d25386e1bffc92efdb1), [`97d17f7`](https://github.com/qlan-ro/mainframe/commit/97d17f792d9769a69829d669daa67ac24c6c50d0), [`4576784`](https://github.com/qlan-ro/mainframe/commit/4576784d88678e285be80dd5ffd78bf7282db8b0)]:
  - @qlan-ro/mainframe-ui@2.0.0-rc.27


### Minor Changes

- [#634](https://github.com/qlan-ro/mainframe/pull/634) [`a8ec7b1`](https://github.com/qlan-ro/mainframe/commit/a8ec7b1878df3f9562591ab070a90bff98e8a8d2) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add the Claude CLI's native `auto` permission mode as a fourth, capability-gated execution mode. The composer picker, provider settings, automations Ask-Agent chip, and plan gate all offer Auto for adapters that advertise it, letting Claude decide which actions need approval without leaving Mainframe's permission gate.


### Minor Changes

- [#634](https://github.com/qlan-ro/mainframe/pull/634) [`a8ec7b1`](https://github.com/qlan-ro/mainframe/commit/a8ec7b1878df3f9562591ab070a90bff98e8a8d2) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add the Claude CLI's native `auto` permission mode as a fourth, capability-gated execution mode. The composer picker, provider settings, automations Ask-Agent chip, and plan gate all offer Auto for adapters that advertise it, letting Claude decide which actions need approval without leaving Mainframe's permission gate.

### Patch Changes

- [#632](https://github.com/qlan-ro/mainframe/pull/632) [`8d6573e`](https://github.com/qlan-ro/mainframe/commit/8d6573ea5c406d9f634edcf99cef8d16c86aa5cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix background-task output never loading. The daemon derived the Claude
  CLI's spool directory from a uid it never read, so it looked for task output
  in `/tmp/claude-0` — a directory that does not exist for a normal user — and
  the output request failed as an invalid path. The same wrong directory meant
  tasks were not recovered after a daemon restart, shells writing into a
  removed worktree were never signalled, and live bash tasks were falsely
  reported as stopped. The daemon now reads its real uid.

- [#643](https://github.com/qlan-ro/mainframe/pull/643) [`8691fa5`](https://github.com/qlan-ro/mainframe/commit/8691fa5534814a27fefacce6921847e43ee6b37f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Pull requests opened from a Codex session are now detected, live and on reload. PR detection moved off the Claude adapter onto the shared message stream every adapter emits, and the cold-load rescan now reads a Codex chat's rollout JSONL instead of `thread/read`, whose 0.147.0 response never carried command output.

- [#637](https://github.com/qlan-ro/mainframe/pull/637) [`b1c083c`](https://github.com/qlan-ro/mainframe/commit/b1c083c0675166d87e0d89df94d37df6e7fdc3b6) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A Codex session's sub-agents now show up in the Activity panel and the rail's running count while they work, the way Claude's sub-agents already do.

- [#639](https://github.com/qlan-ro/mainframe/pull/639) [`67bbe2e`](https://github.com/qlan-ro/mainframe/commit/67bbe2e31db47c4eb81375f41c1d52c1a93afa4a) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A pull request created during a live turn now appears in the open session without reopening it.

- [#630](https://github.com/qlan-ro/mainframe/pull/630) [`ac1e24d`](https://github.com/qlan-ro/mainframe/commit/ac1e24da04fa7d215107c5083a1166320059e60a) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Replayed sessions now report their background work, including workflow runs. The
  mock adapter derives background-task start/end from the message stream — a
  `Workflow` tool use starts a workflow row and seeds its run, `Task`/`Agent` start
  subagent rows, a backgrounded `Bash` starts a shell row, and a matching
  `tool_result` ends whichever it was. Work a recording never resolves keeps
  running. A fixture can also ship a full `ClaudeWorkflowRun` snapshot via the
  `onWorkflowRun` recorded method, so the run panel's phases, agent grid, token
  counts and "up next" render under replay.

  Until now the Activity panel, the rail's pulse dot, `summarizeByKind` and the
  whole workflow-run surface were unreachable in mock mode — they always read
  "Nothing running" — which left them untestable as well as undemoable. Adds a
  `workflow` fixture: a four-phase release-readiness run, six agents, two phases
  still going.

- [#644](https://github.com/qlan-ro/mainframe/pull/644) [`d014308`](https://github.com/qlan-ro/mainframe/commit/d01430816d09011120ee446bb438ffe0a435e02d) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A permission request, a question, or a plan awaiting your answer now sits above
  the composer instead of at the end of the transcript, so it stays in view while
  you scroll back through the run it is blocking. The pinned slot caps itself at
  45% of the thread pane and scrolls inside itself, so a long plan never pushes
  the composer off screen — and, symmetrically, a long queued draft in the
  composer can no longer starve the slot down to nothing. Answering the gate
  returns the space to the transcript.

- [#645](https://github.com/qlan-ro/mainframe/pull/645) [`5015858`](https://github.com/qlan-ro/mainframe/commit/5015858fbdcbc031a5e278d4d5bb365c73964d84) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Previewing a Mainframe dev server no longer hangs on "Connecting to the daemon". The nested app was mistaking the preview webview for the host app.

- [#642](https://github.com/qlan-ro/mainframe/pull/642) [`7c4da91`](https://github.com/qlan-ro/mainframe/commit/7c4da91cd38efed5ae4f0299a1dc7ad52353f185) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Replace the sidebar's hand-rolled scroll-edge fade with the shadcn `scroll-fade` utility, keeping only the sticky-header inset measurement and feeding it through the utility's mask override. The session panel's card bodies, the session tab strip, and the attachment rail now fade with content past their edges instead of clipping. The workspace tab strip also picked up the fade — it wasn't named in the brief, but leaving it clipped beside a fading session tab strip would keep the exact inconsistency this change removes.

  Engines older than the `animation-timeline: scroll()` floor (confirmed live on macOS 26.4.1; the exact lower bound is unconfirmed) now get the pre-adoption clip instead of shadcn's fallback, which pins a permanent both-edges dim.

- [#638](https://github.com/qlan-ro/mainframe/pull/638) [`17f377d`](https://github.com/qlan-ro/mainframe/commit/17f377d9d1e4927ee2159d25386e1bffc92efdb1) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Sort the sidebar's session list by recent activity in every grouping. Grouping by project used to list each project's sessions in the order the app happened to receive them — an order that changed between restarts — and the name and status modes left their ties there too. Each section now leads with the most recently active session, and every mode resolves ties the same way.

- [#641](https://github.com/qlan-ro/mainframe/pull/641) [`97d17f7`](https://github.com/qlan-ro/mainframe/commit/97d17f792d9769a69829d669daa67ac24c6c50d0) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Order the session rail's Tasks panel by last touched, in-progress tasks above open ones, so a task you just added or edited sits at the top instead of the bottom.

- [#636](https://github.com/qlan-ro/mainframe/pull/636) [`4576784`](https://github.com/qlan-ro/mainframe/commit/4576784d88678e285be80dd5ffd78bf7282db8b0) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The Kanban board and the Automations library each get their own in-modal project picker, seeded from the sidebar's project filter on every open. Both surfaces now always open — with no session active or a projectless draft, they offer a project picker instead of a dead click — and an in-modal change is local to that open: it never writes back to the sidebar filter and is forgotten on close.

- Updated dependencies [[`a8ec7b1`](https://github.com/qlan-ro/mainframe/commit/a8ec7b1878df3f9562591ab070a90bff98e8a8d2)]:
  - @qlan-ro/mainframe-types@2.0.0-rc.27


## 2.0.0-rc.26


### Patch Changes

- Updated dependencies [[`ce1d38d`](https://github.com/qlan-ro/mainframe/commit/ce1d38dc1408d8d70a88eed870ed24db171e71d4), [`7f1ebda`](https://github.com/qlan-ro/mainframe/commit/7f1ebdae1222011ae39226da13d99a140bba9c67), [`f799bc5`](https://github.com/qlan-ro/mainframe/commit/f799bc50aa7896001aebef589382922717469b1a), [`5d6a0a3`](https://github.com/qlan-ro/mainframe/commit/5d6a0a31070c0783ce2cc70536ce5768682e7e10), [`6722a60`](https://github.com/qlan-ro/mainframe/commit/6722a60c1e1999c5e53c10919e9b7b7f42584f7f), [`2077f7c`](https://github.com/qlan-ro/mainframe/commit/2077f7c2340fd01fdd2abe775d8a345c4afc4f9e), [`d1023b0`](https://github.com/qlan-ro/mainframe/commit/d1023b04856eb740f7395dbf377c7edbeceaabb6), [`a49f893`](https://github.com/qlan-ro/mainframe/commit/a49f893e60d934b621488f6f9b9aa58fdeaa9df2)]:
  - @qlan-ro/mainframe-ui@2.0.0-rc.26


### Patch Changes

- [#629](https://github.com/qlan-ro/mainframe/pull/629) [`ce1d38d`](https://github.com/qlan-ro/mainframe/commit/ce1d38dc1408d8d70a88eed870ed24db171e71d4) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Stop showing a padlock on providers that are installed. The boot snapshot reports every adapter as uninstalled when the CLI probe outruns the daemon's 2s cap, and the follow-up catalog event refreshed the models without clearing that flag — so a brand-new session could offer Claude's full model list while both provider tabs sat disabled. The event now carries the probe's verdict, and the client applies it.


### Minor Changes

- [#624](https://github.com/qlan-ro/mainframe/pull/624) [`7f1ebda`](https://github.com/qlan-ro/mainframe/commit/7f1ebdae1222011ae39226da13d99a140bba9c67) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Give session tabs a right-click menu, so the split gestures are reachable without knowing them.

  Splitting the chat surface had no discoverable entry point from the strip: ⌘-click opens a split, dragging a tab retargets one, and ⌘\ dissolves one, but a tab announced none of it. Right-clicking a tab now offers Open in Split — disabled precisely when the gesture has nowhere to go — or, on a tab already in the pair, Close Split, which dissolves it and leaves you on the session you pointed at. A parked pair dissolves without moving focus. Keep Open (on the preview tab) and Close round the menu out. The menu performs the existing gestures rather than adding new ones: the enabled state and the action now read from one shared `canOpenInSplit` predicate, so the offer can't drift from what the gesture does.

### Patch Changes

- [#629](https://github.com/qlan-ro/mainframe/pull/629) [`ce1d38d`](https://github.com/qlan-ro/mainframe/commit/ce1d38dc1408d8d70a88eed870ed24db171e71d4) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Stop showing a padlock on providers that are installed. The boot snapshot reports every adapter as uninstalled when the CLI probe outruns the daemon's 2s cap, and the follow-up catalog event refreshed the models without clearing that flag — so a brand-new session could offer Claude's full model list while both provider tabs sat disabled. The event now carries the probe's verdict, and the client applies it.

- [#625](https://github.com/qlan-ro/mainframe/pull/625) [`f799bc5`](https://github.com/qlan-ro/mainframe/commit/f799bc50aa7896001aebef589382922717469b1a) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Keep a new session's tab open while it is a draft, and make it temporary once it is sent.

  Creating a session used to pin its tab immediately, so every new session accumulated a permanent tab wherever the pinned set happened to end. The strip now has a third slot: an unsent draft opens into it, where opening another session cannot displace it, and the first send demotes it into the ordinary preview slot — it turns italic, grows the "Keep open" pin, and the next session you open replaces it. The draft always renders last, so a new session is the end tab. The runtime's transient boot draft is told apart from a deliberate one by whether the session list had loaded when it was activated, so booting still leaves no stray "New Session" tab.

- [#622](https://github.com/qlan-ro/mainframe/pull/622) [`5d6a0a3`](https://github.com/qlan-ro/mainframe/commit/5d6a0a31070c0783ce2cc70536ce5768682e7e10) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Light the split pair's shared tab underline only while the split is on screen.

  A split groups two session tabs under one container in the title-bar strip, and that container drew its 2px underline unconditionally. Because a pair stays open while parked behind a third session, the strip could show three tabs wearing the selected underline at once — the pair's plus the focused tab's — leaving no way to tell which session you were actually looking at. The underline now lights on exactly the terms a lone tab's does: a member of the pair is the focused session. The container's faint tint is dropped with it, so grouping reads from the two tabs sitting adjacent rather than from a mark that outlives the split it describes.

- [#626](https://github.com/qlan-ro/mainframe/pull/626) [`6722a60`](https://github.com/qlan-ro/mainframe/commit/6722a60c1e1999c5e53c10919e9b7b7f42584f7f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Keep scrollbar thumbs visible in Tauri webviews.

- [#627](https://github.com/qlan-ro/mainframe/pull/627) [`2077f7c`](https://github.com/qlan-ro/mainframe/commit/2077f7c2340fd01fdd2abe775d8a345c4afc4f9e) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Return the transcript to its newest message when you switch sessions. Every session shares one scrolling viewport, so reading back in one session left every session opened after it parked at that same offset, mid-history.

- [#628](https://github.com/qlan-ro/mainframe/pull/628) [`d1023b0`](https://github.com/qlan-ro/mainframe/commit/d1023b04856eb740f7395dbf377c7edbeceaabb6) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Prevent release Tauri webviews from rubber-banding the app shell when scrolling past a transcript boundary.

- [#621](https://github.com/qlan-ro/mainframe/pull/621) [`a49f893`](https://github.com/qlan-ro/mainframe/commit/a49f893e60d934b621488f6f9b9aa58fdeaa9df2) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Shrink the update pill so it fits the title-bar row it lives in.

  "Install update — v2.0.0-rc.25 is available" measured 249px in a slot that is under 100px wide at the default sidebar width, and it rendered in bold primary — the loudest thing in otherwise muted chrome. The pill now reads Update / 47% / Restart, carries the version and the next step in its hint, and is built on the `Badge` primitive it used to hand-roll, so it inherits the focus ring and the 12px icon.

- Updated dependencies [[`ce1d38d`](https://github.com/qlan-ro/mainframe/commit/ce1d38dc1408d8d70a88eed870ed24db171e71d4)]:
  - @qlan-ro/mainframe-types@2.0.0-rc.26


## 2.0.0-rc.25


### Patch Changes

- Updated dependencies [[`ae0d26d`](https://github.com/qlan-ro/mainframe/commit/ae0d26d035b2cb4b2bad3cf6bc40a621d4985977)]:
  - @qlan-ro/mainframe-ui@2.0.0-rc.25


### Patch Changes

- [#619](https://github.com/qlan-ro/mainframe/pull/619) [`ae0d26d`](https://github.com/qlan-ro/mainframe/commit/ae0d26d035b2cb4b2bad3cf6bc40a621d4985977) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Mute the sidebar action labels so New Thread, Kanban and Automations sit at the same ink as the rows below them.

  Their icons were already muted, but the labels rendered at full sidebar foreground, making the three rows read as the loudest thing in the sidebar. They now use `text-muted-foreground`, the resting ink the project rows already use.

- Updated dependencies []:
  - @qlan-ro/mainframe-types@2.0.0-rc.25


## 2.0.0-rc.24


### Patch Changes

- [#614](https://github.com/qlan-ro/mainframe/pull/614) [`20b795e`](https://github.com/qlan-ro/mainframe/commit/20b795e57bbccf9a00f01388f882f1ef898ae362) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix pre-release update checks by enabling HTTPS for GitHub release metadata.

- Updated dependencies [[`17500db`](https://github.com/qlan-ro/mainframe/commit/17500dbad1159190da449bdfa775dead7c89da59), [`7af8049`](https://github.com/qlan-ro/mainframe/commit/7af8049adc78cd16f748bc8a9e7a36e358697529), [`4218e89`](https://github.com/qlan-ro/mainframe/commit/4218e8941da57b79301f0e5ba87c7cb86ce08073)]:
  - @qlan-ro/mainframe-ui@2.0.0-rc.24


### Minor Changes

- [#616](https://github.com/qlan-ro/mainframe/pull/616) [`17500db`](https://github.com/qlan-ro/mainframe/commit/17500dbad1159190da449bdfa775dead7c89da59) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add a System appearance setting that follows live operating-system theme changes.

### Patch Changes

- [#618](https://github.com/qlan-ro/mainframe/pull/618) [`7af8049`](https://github.com/qlan-ro/mainframe/commit/7af8049adc78cd16f748bc8a9e7a36e358697529) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Replace the last native browser tooltips with the themed `Hint`

- [#615](https://github.com/qlan-ro/mainframe/pull/615) [`4218e89`](https://github.com/qlan-ro/mainframe/commit/4218e8941da57b79301f0e5ba87c7cb86ce08073) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Keep scrollbar tracks transparent in macOS WKWebView.

- Updated dependencies []:
  - @qlan-ro/mainframe-types@2.0.0-rc.24


## 2.0.0-rc.23


### Patch Changes

- Updated dependencies [[`5add23b`](https://github.com/qlan-ro/mainframe/commit/5add23bc5e0b341a60de4c71d102a451e79829cd), [`c37b2e0`](https://github.com/qlan-ro/mainframe/commit/c37b2e0fc4007b85dc0780bae132af7b56249515), [`05fab23`](https://github.com/qlan-ro/mainframe/commit/05fab235cc642f7e1b2827cfb554ac16c53aa6fc), [`77eb70a`](https://github.com/qlan-ro/mainframe/commit/77eb70a6bc5024422fbfe6294f206c832e5b63d7), [`4ac8666`](https://github.com/qlan-ro/mainframe/commit/4ac86664cb9b5d61fc3270ddd1fdd795507fa19c), [`aeee900`](https://github.com/qlan-ro/mainframe/commit/aeee9008a8c1a7a7a8a973906e537f9ee07779c9), [`5378940`](https://github.com/qlan-ro/mainframe/commit/5378940150537f7ee721374aec81c913d1ae26c9), [`010a14c`](https://github.com/qlan-ro/mainframe/commit/010a14c4485d1315f733c2210b429663011e6ccc), [`34a8780`](https://github.com/qlan-ro/mainframe/commit/34a8780d06070c05a56406c04c444863a0f25232), [`77eb70a`](https://github.com/qlan-ro/mainframe/commit/77eb70a6bc5024422fbfe6294f206c832e5b63d7)]:
  - @qlan-ro/mainframe-ui@2.0.0-rc.23


### Patch Changes

- [#603](https://github.com/qlan-ro/mainframe/pull/603) [`5add23b`](https://github.com/qlan-ro/mainframe/commit/5add23bc5e0b341a60de4c71d102a451e79829cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Stop a background history re-seed blanking a transcript that is already on screen. A reconnect or reattach re-reads history and replaces the thread wholesale, and the daemon answers "empty" for a chat it has no CLI session to read from yet — so one badly-timed re-seed emptied a populated thread until the next message arrived.

- [#611](https://github.com/qlan-ro/mainframe/pull/611) [`c37b2e0`](https://github.com/qlan-ro/mainframe/commit/c37b2e0fc4007b85dc0780bae132af7b56249515) Thanks [@doruchiulan](https://github.com/doruchiulan)! - GitHub sync: store a real personal access token instead of the Automations placeholder. The link dialog now takes a pasted PAT, the sync pill menu gains "Update GitHub token…", and an auth failure in the import dialog shows a readable message with a one-click path to fix the token. The daemon also stops offering pull requests as importable issues.

- [#594](https://github.com/qlan-ro/mainframe/pull/594) [`05fab23`](https://github.com/qlan-ro/mainframe/commit/05fab235cc642f7e1b2827cfb554ac16c53aa6fc) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Band long turn durations in the message timing footer. A two-hour turn read "8158.94s"; it now reads "2h 15m", matching the running indicator's own readout. Turns under a minute keep their fractional second.

- [#612](https://github.com/qlan-ro/mainframe/pull/612) [`77eb70a`](https://github.com/qlan-ro/mainframe/commit/77eb70a6bc5024422fbfe6294f206c832e5b63d7) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Keep pinned chat transcripts at the bottom across WKWebView content reflows.

- [#593](https://github.com/qlan-ro/mainframe/pull/593) [`4ac8666`](https://github.com/qlan-ro/mainframe/commit/4ac86664cb9b5d61fc3270ddd1fdd795507fa19c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Stop showing two working indicators at once. While a tool call was the last part of a running turn, the message rendered a bare pulse dot on top of the thread's "Working… 12s" row, with the message timestamp between them. The per-message dot is now suppressed in the main thread and kept only in nested subagent transcripts, which have no thread-level indicator.

- [#602](https://github.com/qlan-ro/mainframe/pull/602) [`aeee900`](https://github.com/qlan-ro/mainframe/commit/aeee9008a8c1a7a7a8a973906e537f9ee07779c9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Move the assistant-ui set to the 0.15 line, replacing the legacy context hooks it removes with `useAui`/`useAuiState` selectors. No user-facing change.

- [#601](https://github.com/qlan-ro/mainframe/pull/601) [`5378940`](https://github.com/qlan-ro/mainframe/commit/5378940150537f7ee721374aec81c913d1ae26c9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Internal cleanup: the shared surface-host geometry constant is retired into the surface host component itself, and the dead command-palette inspector icon entry and the unused right-rail sidebar glyph are removed. No user-visible change.

- [#604](https://github.com/qlan-ro/mainframe/pull/604) [`010a14c`](https://github.com/qlan-ro/mainframe/commit/010a14c4485d1315f733c2210b429663011e6ccc) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Session tabs now restore against the settled thread list, so a reload no longer drops every tab but the active one, and a failed or empty list no longer overwrites the persisted set.

- [#606](https://github.com/qlan-ro/mainframe/pull/606) [`34a8780`](https://github.com/qlan-ro/mainframe/commit/34a8780d06070c05a56406c04c444863a0f25232) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Starting a session no longer leaves a second, unselectable tab behind — the draft tab becomes the session's tab in place.

- [#612](https://github.com/qlan-ro/mainframe/pull/612) [`77eb70a`](https://github.com/qlan-ro/mainframe/commit/77eb70a6bc5024422fbfe6294f206c832e5b63d7) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Session-panel rework and chrome cleanups: the rail is always visible and vertically centred (it used to vanish below 876px and cover the find band); Background Activity, Launch, and Tasks are now independent stacked glass panels toggled from the rail (Tasks moved out of the left sidebar); branch management left the titlebar and lives on the welcome screen and the session panel's branch row; automations can be deleted from the library, are scoped to the selected project (plus unscoped ones), and each row is annotated with its project.

- Updated dependencies []:
  - @qlan-ro/mainframe-types@2.0.0-rc.23


## 2.0.0-rc.22


### Patch Changes

- Updated dependencies [[`e2ed4bf`](https://github.com/qlan-ro/mainframe/commit/e2ed4bf33603fb378106cf9d4652551ffe6f0920)]:
  - @qlan-ro/mainframe-ui@2.0.0-rc.22


### Patch Changes

- [#591](https://github.com/qlan-ro/mainframe/pull/591) [`e2ed4bf`](https://github.com/qlan-ro/mainframe/commit/e2ed4bf33603fb378106cf9d4652551ffe6f0920) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Center the vertical hairline dividers in the composer, main toolbar and viewer toolbars. They rendered pinned to the top of their row, sitting visibly above the icons they separate.

- Updated dependencies []:
  - @qlan-ro/mainframe-types@2.0.0-rc.22


## 2.0.0-rc.20


### Patch Changes

- Updated dependencies [[`074f06c`](https://github.com/qlan-ro/mainframe/commit/074f06c33c941c7d8dcfa2ba71e939a6c466dc61)]:
  - @qlan-ro/mainframe-ui@2.0.0-rc.20


### Patch Changes

- Updated dependencies []:
  - @qlan-ro/mainframe-types@2.0.0-rc.20


### Patch Changes

- [#569](https://github.com/qlan-ro/mainframe/pull/569) [`074f06c`](https://github.com/qlan-ro/mainframe/commit/074f06c33c941c7d8dcfa2ba71e939a6c466dc61) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Retire the v1 layer from packages/ui. The duplicated tooltip, hint, popover, dropdown-menu and scroll-area primitives now render through their v2 counterparts; every generic `mf-*` colour and the whole v1 type scale are swept onto v2 semantics and deleted from the bridge sheet, which now holds only domain palettes and app chrome with no v2 equivalent.

- Updated dependencies []:
  - @qlan-ro/mainframe-types@2.0.0-rc.20


## 2.0.0-rc.16


### Minor Changes

- [#523](https://github.com/qlan-ro/mainframe/pull/523) [`13078f0`](https://github.com/qlan-ro/mainframe/commit/13078f02c34cecea7e46c7c8c79f4acfe743bf2d) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Turn two things agents write into chat into things you can act on. A slash instruction in an assistant message becomes a chip that adds the instruction to the composer or opens a new session prefilled with it — neither sends, so you still decide. A localhost URL becomes a chip that opens the link when the daemon is your own machine, and offers to tunnel the port when it isn't, so a dev server running on a remote daemon is one click away instead of an SSH session. Tunnels are listed in the remote-access pane with a stop control, and they close when the chat's scope does.

### Patch Changes

- [#522](https://github.com/qlan-ro/mainframe/pull/522) [`5ca7b08`](https://github.com/qlan-ro/mainframe/commit/5ca7b08e5725100ee5ea1cdb1fa58c197bdb0709) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Teach automations three things the editor will need: a `set_variable` step that names a value once and reuses it downstream, `once` schedules that fire at a single moment instead of on a repeating pattern, and webhook triggers that carry their registration. Variables resolve by scope, so a name set inside a repeat belongs to that repeat and does not leak to later steps. The engine, the scheduler, and the shared types all understand them; the editor UI for authoring them lands separately.

- [#522](https://github.com/qlan-ro/mainframe/pull/522) [`5ca7b08`](https://github.com/qlan-ro/mainframe/commit/5ca7b08e5725100ee5ea1cdb1fa58c197bdb0709) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Rebuild the automations editor around values you can name and reuse. Every text field in an automation now accepts `$name` references through the same picker, a Set value step names a result once so later steps can use it, and renaming that value rewrites every step that referred to it. Write `${name}` where a bare `$name` would run into surrounding text, as in `todo/${id}`.

  Each step that produces a value carries its own name, so reordering steps no longer silently repoints a reference at a different step. Two values sharing a name is reported as a problem on both, rather than one quietly winning.

  Webhook triggers can be registered from the editor, which now shows the signing secret alongside the URL — without it a registered hook rejected every delivery. The secret is shown on request and never leaves the editor; reveal it again any time, it does not change.

  Problems are reported on the step that caused them, including the ones the daemon finds at save time, which used to appear only as a toast. A reference to a name nothing defines is a warning rather than an error, so a prompt containing `$HOME` no longer blocks saving.

- [#528](https://github.com/qlan-ro/mainframe/pull/528) [`bbbb5e8`](https://github.com/qlan-ro/mainframe/commit/bbbb5e88adfa92d132242ddb5a1387a2f741b365) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix live background work never showing in a session. The daemon never asked its
  background-task tracker which tasks were running, so the pill above the composer
  stayed empty and the session row showed no in-progress state while agents, bash
  tasks, or workflows ran. This was reported against a workflow because a workflow
  runs longest, but it affected every kind of background work.

  Also fix orphaned background tasks staying stuck "running" forever after the
  CLI process exits (a stopped session, or a CLI crash) — the daemon now stops
  every live task for that chat on exit, so the pill and in-progress state clear
  along with it.

- [#521](https://github.com/qlan-ro/mainframe/pull/521) [`cde52fd`](https://github.com/qlan-ro/mainframe/commit/cde52fd3cc1649ffb56782cea1ba19f16caf50ca) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add the Setup Advisor's detection engine and rule catalog. The daemon can now fingerprint a project — languages, frameworks, testing and tooling configs, git host, project size — and match it against 76 recommendations spanning MCP servers, skills, hooks, subagents, and plugins. Each recommendation carries the evidence that earned it and where its command comes from, so a third-party install is a decision rather than a surprise. A read-only `GET /api/projects/{id}/automation-recommendations` route serves the report; parsing `pyproject.toml` for Python dependencies adds the `toml` crate (declared `0.8`, resolved 0.8.23) to `packages/core-rs`.

- Updated dependencies [[`5ca7b08`](https://github.com/qlan-ro/mainframe/commit/5ca7b08e5725100ee5ea1cdb1fa58c197bdb0709), [`5ca7b08`](https://github.com/qlan-ro/mainframe/commit/5ca7b08e5725100ee5ea1cdb1fa58c197bdb0709), [`eed8395`](https://github.com/qlan-ro/mainframe/commit/eed8395fd4333047d3fb7d1278f47bd697d4554c), [`4ce69b3`](https://github.com/qlan-ro/mainframe/commit/4ce69b3a35c4078605716cd2153a2da303bff9be), [`4a84d8c`](https://github.com/qlan-ro/mainframe/commit/4a84d8c993398258407d127b20dc2afd31db4b24), [`cde52fd`](https://github.com/qlan-ro/mainframe/commit/cde52fd3cc1649ffb56782cea1ba19f16caf50ca), [`13078f0`](https://github.com/qlan-ro/mainframe/commit/13078f02c34cecea7e46c7c8c79f4acfe743bf2d), [`84e28ef`](https://github.com/qlan-ro/mainframe/commit/84e28ef751338b9f237a2c84647d2dff00388c16), [`5f7fdca`](https://github.com/qlan-ro/mainframe/commit/5f7fdcaaef0c5b5a0b2624cc6d1037a70d1b4dbc), [`5f7fdca`](https://github.com/qlan-ro/mainframe/commit/5f7fdcaaef0c5b5a0b2624cc6d1037a70d1b4dbc)]:
  - @qlan-ro/mainframe-ui@2.0.0-rc.16


### Minor Changes

- [#559](https://github.com/qlan-ro/mainframe/pull/559) [`69aad41`](https://github.com/qlan-ro/mainframe/commit/69aad410a149b9e608eb5b996a06b2fbabccc314) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Tasks board: two-way GitHub Issues sync — link a repo, import or publish tasks, and reconcile title, body, state, and labels with an after-the-fact overwrite report.

### Patch Changes

- [#557](https://github.com/qlan-ro/mainframe/pull/557) [`7f1daf4`](https://github.com/qlan-ro/mainframe/commit/7f1daf4b30e0855457ea5a1d1226e7339d9067a4) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Send a User-Agent on every automations connector request. GitHub rejects requests without one, so the `github.create_pr` and `github.list_prs` actions failed with 403 "Request forbidden by administrative rules" against the live API.

- [#553](https://github.com/qlan-ro/mainframe/pull/553) [`9e1c67b`](https://github.com/qlan-ro/mainframe/commit/9e1c67be14d2954f75d91bf69023693909af7df6) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The daemon now compresses HTTP responses when the client asks for it. Requests
  advertising gzip or brotli get a compressed body and a matching
  `Content-Encoding`; requests advertising nothing get exactly the bytes they got
  before. Chat history is the biggest win — a long session's transcript is highly
  repetitive JSON, re-fetched on every WebSocket subscribe acknowledgement, and it
  crosses the cloudflared tunnel uncompressed today. Responses under 1 KB, such as
  the health check, are sent raw, and the WebSocket upgrade is deliberately left
  outside the compressor.

- [#558](https://github.com/qlan-ro/mainframe/pull/558) [`2be9b43`](https://github.com/qlan-ro/mainframe/commit/2be9b43f1773a330e8cd3ef8e28798299a7c95b8) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Run the GitHub actions through the `gh` CLI instead of a hand-rolled HTTP client. `github.create_pr` and `github.list_prs` no longer ask for a token — `gh` already holds one — and `github.list_prs` now resolves `@me`, which the REST search endpoint never did. When `gh` is missing or signed out, the action catalog reports both actions unavailable and the editor mutes them with the remedy instead of offering a step that always fails.

- [#536](https://github.com/qlan-ro/mainframe/pull/536) [`dcbdc72`](https://github.com/qlan-ro/mainframe/commit/dcbdc72291800a1fe026f6b9e0ada95d6b415037) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Reference another session from the composer with `@`.

  Typing `@` in the composer now offers other sessions in the project alongside files and agents. Picking one inserts `@label`; sending the message prepends a reference line carrying the session's transcript path, and the sent message renders the mention as a chip instead of the raw path. Session titles are now derived from what the message showed the reader, so neither a reference line nor a preview-capture block can leak into a sidebar title.

- [#552](https://github.com/qlan-ro/mainframe/pull/552) [`0548660`](https://github.com/qlan-ro/mainframe/commit/054866036d2673751b3312aa3d87bb1a71047391) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A saved provider default model that the adapter no longer offers is dropped when a new chat is created, instead of being handed to the CLI as an unknown model id.

- [#551](https://github.com/qlan-ro/mainframe/pull/551) [`4e0e305`](https://github.com/qlan-ro/mainframe/commit/4e0e305214495be90447fb0fc4c73361fd4119bb) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Claude Code workflow runs now show their phases, agents and totals in a details panel, reachable from the transcript and the background-activity popover.

- [#561](https://github.com/qlan-ro/mainframe/pull/561) [`c06fc02`](https://github.com/qlan-ro/mainframe/commit/c06fc02a5da65c7e735ec92e385b5c808c1f53df) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Codex sub-agent delegations (`CollabAgent`) now render as a titled sub-agent card showing the delegated task, the sub-agent's nested transcript, and its own final message. A sub-agent's turn no longer ends the parent session's turn or moves its context gauge.

- [#560](https://github.com/qlan-ro/mainframe/pull/560) [`b614ae9`](https://github.com/qlan-ro/mainframe/commit/b614ae9bc59653f40b5415fee952f075b2eba9d6) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix plan-mode approval on the Rust daemon: approving a plan now applies the execution mode you chose, and "clear context and implement" restarts the session with the plan instead of leaving it stuck in plan mode.

- Updated dependencies [[`dcbdc72`](https://github.com/qlan-ro/mainframe/commit/dcbdc72291800a1fe026f6b9e0ada95d6b415037), [`421353a`](https://github.com/qlan-ro/mainframe/commit/421353ac1518fe3df53a95fa5d67759ec7c4385e), [`f906d18`](https://github.com/qlan-ro/mainframe/commit/f906d187ef1544514d7f21a482a3f1789cbd4b04), [`f906d18`](https://github.com/qlan-ro/mainframe/commit/f906d187ef1544514d7f21a482a3f1789cbd4b04), [`4e0e305`](https://github.com/qlan-ro/mainframe/commit/4e0e305214495be90447fb0fc4c73361fd4119bb), [`4c9671d`](https://github.com/qlan-ro/mainframe/commit/4c9671dcbef9e2f6bd24a26e26a797b219bbdbab)]:
  - @qlan-ro/mainframe-types@2.0.0-rc.16


### Minor Changes

- [#536](https://github.com/qlan-ro/mainframe/pull/536) [`dcbdc72`](https://github.com/qlan-ro/mainframe/commit/dcbdc72291800a1fe026f6b9e0ada95d6b415037) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Reference another session from the composer with `@`.

  Typing `@` in the composer now offers other sessions in the project alongside files and agents. Picking one inserts `@label`; sending the message prepends a reference line carrying the session's transcript path, and the sent message renders the mention as a chip instead of the raw path. Session titles are now derived from what the message showed the reader, so neither a reference line nor a preview-capture block can leak into a sidebar title.

- [#563](https://github.com/qlan-ro/mainframe/pull/563) [`f906d18`](https://github.com/qlan-ro/mainframe/commit/f906d187ef1544514d7f21a482a3f1789cbd4b04) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Browse skills.sh from the Setup Advisor. The Skills section is now one list — the skills you have, then the registry's most-installed — with search covering the whole registry rather than the visible rows. An installed row reads "Installed" and swaps to Uninstall on hover, so no row offers to install something you already have; installing asks which scope on the Install button itself, at the moment you install. Two daemon routes back it, and the list degrades to search-only when the registry catalog can't be read, keeping your installed rows. Both reads report themselves: the list waits as skeletons rather than briefly offering to install skills you already have, and a refresh or a search marks the search field while it runs.

- [#563](https://github.com/qlan-ro/mainframe/pull/563) [`f906d18`](https://github.com/qlan-ro/mainframe/commit/f906d187ef1544514d7f21a482a3f1789cbd4b04) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Install and uninstall skills from the Setup Advisor's new Skills section, run through the `skills` CLI on the daemon host.

- [#551](https://github.com/qlan-ro/mainframe/pull/551) [`4e0e305`](https://github.com/qlan-ro/mainframe/commit/4e0e305214495be90447fb0fc4c73361fd4119bb) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Claude Code workflow runs now show their phases, agents and totals in a details panel, reachable from the transcript and the background-activity popover.

- [#548](https://github.com/qlan-ro/mainframe/pull/548) [`4c9671d`](https://github.com/qlan-ro/mainframe/commit/4c9671dcbef9e2f6bd24a26e26a797b219bbdbab) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Claude's attention requests now raise a Mainframe notification, including a native desktop banner, with a new Chat setting to turn them off.

### Patch Changes

- [#550](https://github.com/qlan-ro/mainframe/pull/550) [`421353a`](https://github.com/qlan-ro/mainframe/commit/421353ac1518fe3df53a95fa5d67759ec7c4385e) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A project whose directory is gone is now marked unavailable in the switcher, its sessions refuse to send with the real reason instead of failing silently, and the recovery card sits above the composer in the thread's sticky footer instead of at the top of the transcript, where it stayed visible but scrolled out of reach.


### Minor Changes

- [#522](https://github.com/qlan-ro/mainframe/pull/522) [`5ca7b08`](https://github.com/qlan-ro/mainframe/commit/5ca7b08e5725100ee5ea1cdb1fa58c197bdb0709) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Rebuild the automations editor around values you can name and reuse. Every text field in an automation now accepts `$name` references through the same picker, a Set value step names a result once so later steps can use it, and renaming that value rewrites every step that referred to it. Write `${name}` where a bare `$name` would run into surrounding text, as in `todo/${id}`.

  Each step that produces a value carries its own name, so reordering steps no longer silently repoints a reference at a different step. Two values sharing a name is reported as a problem on both, rather than one quietly winning.

  Webhook triggers can be registered from the editor, which now shows the signing secret alongside the URL — without it a registered hook rejected every delivery. The secret is shown on request and never leaves the editor; reveal it again any time, it does not change.

  Problems are reported on the step that caused them, including the ones the daemon finds at save time, which used to appear only as a toast. A reference to a name nothing defines is a warning rather than an error, so a prompt containing `$HOME` no longer blocks saving.

- [#521](https://github.com/qlan-ro/mainframe/pull/521) [`cde52fd`](https://github.com/qlan-ro/mainframe/commit/cde52fd3cc1649ffb56782cea1ba19f16caf50ca) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Surface the Setup Advisor in the toolbar. Opening it fingerprints the active project and lists the MCP servers, skills, hooks, subagents, and plugins that its stack earns, one tab per category, each command a click away from the clipboard. Every recommendation shows the signal that triggered it, and a third-party rule names its source repo and install count in a distinct chip — an aggregator install stays a decision, not a surprise.

- [#523](https://github.com/qlan-ro/mainframe/pull/523) [`13078f0`](https://github.com/qlan-ro/mainframe/commit/13078f02c34cecea7e46c7c8c79f4acfe743bf2d) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Turn two things agents write into chat into things you can act on. A slash instruction in an assistant message becomes a chip that adds the instruction to the composer or opens a new session prefilled with it — neither sends, so you still decide. A localhost URL becomes a chip that opens the link when the daemon is your own machine, and offers to tunnel the port when it isn't, so a dev server running on a remote daemon is one click away instead of an SSH session. Tunnels are listed in the remote-access pane with a stop control, and they close when the chat's scope does.

- [#525](https://github.com/qlan-ro/mainframe/pull/525) [`84e28ef`](https://github.com/qlan-ro/mainframe/commit/84e28ef751338b9f237a2c84647d2dff00388c16) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Copy file paths and quote text straight from a chat message.

  Right-clicking a file path in a tool result offers Copy Absolute Path and Copy Relative Path. Both are derived from the same worktree and project roots that left-clicking the path opens with, so the path you copy and the file you open can never disagree. Markdown links keep their own copy/open menu, and paths inside a subagent transcript are left to the system menu.

  Selecting text in a message raises a floating toolbar with Quote and New session. Quote adds the selection to the composer as its own quote with its own comment box, so several passages — including passages from different messages — can be quoted and sent as one message. New session opens a draft on the same project, prefilled with the selection. Neither action sends anything on its own. The editor's Add Agent Context now adds a quote the same way, and a quote carrying no comment can be sent for the first time.

- [#520](https://github.com/qlan-ro/mainframe/pull/520) [`5f7fdca`](https://github.com/qlan-ro/mainframe/commit/5f7fdcaaef0c5b5a0b2624cc6d1037a70d1b4dbc) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Offer to move a session into a worktree the agent just created. When an agent adds a worktree mid-session, the composer surfaces it as an offer: accept and the session rebinds and restarts there, dismiss and it stays dismissed for that chat. Sessions already isolated in a worktree can move to another one from the existing worktree popover.

### Patch Changes

- [#522](https://github.com/qlan-ro/mainframe/pull/522) [`5ca7b08`](https://github.com/qlan-ro/mainframe/commit/5ca7b08e5725100ee5ea1cdb1fa58c197bdb0709) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Teach automations three things the editor will need: a `set_variable` step that names a value once and reuses it downstream, `once` schedules that fire at a single moment instead of on a repeating pattern, and webhook triggers that carry their registration. Variables resolve by scope, so a name set inside a repeat belongs to that repeat and does not leak to later steps. The engine, the scheduler, and the shared types all understand them; the editor UI for authoring them lands separately.

- [#527](https://github.com/qlan-ro/mainframe/pull/527) [`eed8395`](https://github.com/qlan-ro/mainframe/commit/eed8395fd4333047d3fb7d1278f47bd697d4554c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A permission prompt the agent withdraws now disappears on its own instead of waiting for an answer it can no longer use, and the next queued prompt takes its place.

- [#513](https://github.com/qlan-ro/mainframe/pull/513) [`4ce69b3`](https://github.com/qlan-ro/mainframe/commit/4ce69b3a35c4078605716cd2153a2da303bff9be) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Change the default dark theme's accent from periwinkle purple to macOS system blue (#0A84FF), matching the light theme. The dark selection tint, focus ring, command-directive tint, and code-editor selection highlight follow the new accent.

- [#512](https://github.com/qlan-ro/mainframe/pull/512) [`4a84d8c`](https://github.com/qlan-ro/mainframe/commit/4a84d8c993398258407d127b20dc2afd31db4b24) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Dismiss the image lightbox by clicking the image or the dimmed area around it.

  The lightbox closed only on clicks that landed on the overlay — the empty bands above and below the image — because the image and the dimmed space beside it sit inside the dialog's content box. Clicking anywhere that is not a control now closes it; the prev/next buttons, the counter, Escape, and the close button behave as before.

- [#520](https://github.com/qlan-ro/mainframe/pull/520) [`5f7fdca`](https://github.com/qlan-ro/mainframe/commit/5f7fdcaaef0c5b5a0b2624cc6d1037a70d1b4dbc) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix "Could not switch worktree — No such file or directory (os error 2)" when accepting a worktree-switch offer. Claude's own worktree tool relocates the session transcript as soon as the agent enters the worktree, so by the time the daemon rebinds the chat there is nothing left to move. That absence is now expected rather than fatal. When the move does fail for a real reason, the chat restarts on its current binding instead of being left stopped and unbound, and the toast explains what happened instead of quoting the raw OS error. Moving session files also no longer overwrites a transcript that is already at the destination, so a leftover file in the old directory cannot replace the live one. After a successful move the chat's stored transcript path now follows the transcript into the worktree instead of pointing at the directory it just left.

  Worktree offers no longer go missing after a worktree is deleted and recreated at the same path. A chat now remembers each worktree it has already seen by identity rather than by path alone, and refreshes that record on every scan instead of freezing it when the chat starts. A worktree rebuilt in place is a different worktree, so it is offered again — even when the remove and the add run as a single command and the path never appears to have gone away.

  Switching worktrees mid-session no longer leaves the thread stuck on "Composing…" with a Stop button. The switch restarts the CLI, and the restart alone was being read as a turn in flight; since no turn was running, nothing ever arrived to clear it.

  Switching is now blocked while the agent is answering, rather than cutting the answer off. The offer stays on screen and says it becomes available once the response finishes.

  The composer's worktree control is blocked on the same terms. Isolating a session, moving it to another worktree, or dropping its worktree each restart the CLI, so all three now wait for the response to finish. The popover still opens and still lists the branches and worktrees on offer — they are only disabled, under a note saying when they come back — and the daemon refuses the request even if it arrives another way.

- Updated dependencies [[`5ca7b08`](https://github.com/qlan-ro/mainframe/commit/5ca7b08e5725100ee5ea1cdb1fa58c197bdb0709), [`5ca7b08`](https://github.com/qlan-ro/mainframe/commit/5ca7b08e5725100ee5ea1cdb1fa58c197bdb0709), [`cde52fd`](https://github.com/qlan-ro/mainframe/commit/cde52fd3cc1649ffb56782cea1ba19f16caf50ca), [`13078f0`](https://github.com/qlan-ro/mainframe/commit/13078f02c34cecea7e46c7c8c79f4acfe743bf2d), [`5f7fdca`](https://github.com/qlan-ro/mainframe/commit/5f7fdcaaef0c5b5a0b2624cc6d1037a70d1b4dbc)]:
  - @qlan-ro/mainframe-types@2.0.0-rc.14


## 2.0.0-rc.15


### Minor Changes

- [#543](https://github.com/qlan-ro/mainframe/pull/543) [`25ea938`](https://github.com/qlan-ro/mainframe/commit/25ea93843e5215a5c0a7b0b1f4ee7757b868be1c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Offer the models a locally running CLIProxyAPI serves as selectable Claude-adapter models. When the proxy answers on `127.0.0.1:8317`, its catalog is merged into the Claude adapter's under `cliproxy/`-namespaced ids and appears in the composer's model picker under a "CLIProxyAPI" section, below the native Claude models. Entries read like the native ones — "OpenAI - GPT 5.6 Sol", not `gpt-5.6-sol`, with a caption naming the cut of the model and the account that answers for it — and the section is ordered by provider, then capability, instead of however the proxy happened to list them. Picking one spawns the same `claude` CLI against the proxy — `ANTHROPIC_BASE_URL` and `ANTHROPIC_AUTH_TOKEN` point the child at the endpoint, `ANTHROPIC_DEFAULT_HAIKU_MODEL`/`ANTHROPIC_SMALL_FAST_MODEL` give it a background model the proxy actually serves, and any inherited `ANTHROPIC_API_KEY` is removed so the session can't fall back to the real account.

  The proxy's API key is read from its own config file at spawn time and never stored in Mainframe's database or the OS keyring; set `MAINFRAME_CLIPROXY_CONFIG` if the config lives outside the standard Homebrew paths. Rate-limit events from a proxy session no longer update the Anthropic quota indicator, which measures a subscription the session isn't billing. Switching a chat between a proxy model and a native one respawns the CLI instead of hot-swapping the model, since the endpoint changes with it.

  Nothing changes when no proxy is running: the group is absent from the picker, and the Providers settings pane reports it as not detected. Title generation and account quota deliberately stay on the real Anthropic account.

### Patch Changes

- [#541](https://github.com/qlan-ro/mainframe/pull/541) [`82f5198`](https://github.com/qlan-ro/mainframe/commit/82f5198fed58155ab76cdb8c3bbce0e373c2851f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Codex sessions now get an AI-generated title instead of the truncated first message. Titles are generated with `codex exec --ephemeral --ignore-user-config`, which leaves no session file, history entry, or thread row behind. Each adapter now titles with its own binary, so a machine with only Codex installed no longer shells out to `claude`; `provider.<adapterId>.titleBinary` still overrides it.

- [#529](https://github.com/qlan-ro/mainframe/pull/529) [`739b8d8`](https://github.com/qlan-ro/mainframe/commit/739b8d8e9baf1a808969fcb9e32c279703900c0a) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix the Claude adapter persisting session-scoped permission grants. It used to rewrite every permission update's destination to `.claude/settings.local.json` before echoing it back to the CLI, regardless of what the CLI itself declared — most damagingly for a permission-mode change, which landed as the project's new default mode. The adapter now forwards each update's declared destination as-is, with one added rule: a mode change is never forwarded to a persisting destination, so it can only ever apply to the running session.

  The same inverted rewrite is removed from the orphaned Node daemon (`packages/core`); its `setMode` guard was not ported there, since that daemon is unshipped and kept only for its `package.json` version.

  Entries this bug already wrote into `.claude/settings.local.json` — most notably a stray `defaultMode` — are not migrated or removed by this fix. If you see one you didn't set deliberately, delete it by hand.

- Updated dependencies [[`25ea938`](https://github.com/qlan-ro/mainframe/commit/25ea93843e5215a5c0a7b0b1f4ee7757b868be1c), [`1a21bd0`](https://github.com/qlan-ro/mainframe/commit/1a21bd001a67ba8fb5d05d9b6fcb503e9053502e)]:
  - @qlan-ro/mainframe-types@2.0.0-rc.15


### Patch Changes

- [#543](https://github.com/qlan-ro/mainframe/pull/543) [`25ea938`](https://github.com/qlan-ro/mainframe/commit/25ea93843e5215a5c0a7b0b1f4ee7757b868be1c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Offer the models a locally running CLIProxyAPI serves as selectable Claude-adapter models. When the proxy answers on `127.0.0.1:8317`, its catalog is merged into the Claude adapter's under `cliproxy/`-namespaced ids and appears in the composer's model picker under a "CLIProxyAPI" section, below the native Claude models. Entries read like the native ones — "OpenAI - GPT 5.6 Sol", not `gpt-5.6-sol`, with a caption naming the cut of the model and the account that answers for it — and the section is ordered by provider, then capability, instead of however the proxy happened to list them. Picking one spawns the same `claude` CLI against the proxy — `ANTHROPIC_BASE_URL` and `ANTHROPIC_AUTH_TOKEN` point the child at the endpoint, `ANTHROPIC_DEFAULT_HAIKU_MODEL`/`ANTHROPIC_SMALL_FAST_MODEL` give it a background model the proxy actually serves, and any inherited `ANTHROPIC_API_KEY` is removed so the session can't fall back to the real account.

  The proxy's API key is read from its own config file at spawn time and never stored in Mainframe's database or the OS keyring; set `MAINFRAME_CLIPROXY_CONFIG` if the config lives outside the standard Homebrew paths. Rate-limit events from a proxy session no longer update the Anthropic quota indicator, which measures a subscription the session isn't billing. Switching a chat between a proxy model and a native one respawns the CLI instead of hot-swapping the model, since the endpoint changes with it.

  Nothing changes when no proxy is running: the group is absent from the picker, and the Providers settings pane reports it as not detected. Title generation and account quota deliberately stay on the real Anthropic account.

- [#538](https://github.com/qlan-ro/mainframe/pull/538) [`1a21bd0`](https://github.com/qlan-ro/mainframe/commit/1a21bd001a67ba8fb5d05d9b6fcb503e9053502e) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Offer the older Claude models the CLI's own picker hides. The probed catalog is now merged with a curated list of models the API still serves — Opus 4.8/4.7/4.6/4.5/4.1 and Sonnet 4.6/4.5 — deduped against the probe by id and resolved alias. They appear under an "Older models" label in the composer's provider/model picker, and the static fallback catalog drops every retired id.

  Every model's context window, effort ladder and fast-mode flag is now taken from the CLI's own model registry instead of inferred from its family, correcting the 1M window on Opus 4.8/4.7, the xhigh effort level on Sonnet 5, and the effort ladders on Opus 4.6/4.5/4.1 and Sonnet 4.5.


## 2.0.0-rc.14


### Patch Changes

- Updated dependencies [[`5ca7b08`](https://github.com/qlan-ro/mainframe/commit/5ca7b08e5725100ee5ea1cdb1fa58c197bdb0709), [`5ca7b08`](https://github.com/qlan-ro/mainframe/commit/5ca7b08e5725100ee5ea1cdb1fa58c197bdb0709), [`cde52fd`](https://github.com/qlan-ro/mainframe/commit/cde52fd3cc1649ffb56782cea1ba19f16caf50ca), [`13078f0`](https://github.com/qlan-ro/mainframe/commit/13078f02c34cecea7e46c7c8c79f4acfe743bf2d), [`5f7fdca`](https://github.com/qlan-ro/mainframe/commit/5f7fdcaaef0c5b5a0b2624cc6d1037a70d1b4dbc)]:
  - @qlan-ro/mainframe-types@2.0.0-rc.14


### Minor Changes

- [#522](https://github.com/qlan-ro/mainframe/pull/522) [`5ca7b08`](https://github.com/qlan-ro/mainframe/commit/5ca7b08e5725100ee5ea1cdb1fa58c197bdb0709) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Teach automations three things the editor will need: a `set_variable` step that names a value once and reuses it downstream, `once` schedules that fire at a single moment instead of on a repeating pattern, and webhook triggers that carry their registration. Variables resolve by scope, so a name set inside a repeat belongs to that repeat and does not leak to later steps. The engine, the scheduler, and the shared types all understand them; the editor UI for authoring them lands separately.

- [#522](https://github.com/qlan-ro/mainframe/pull/522) [`5ca7b08`](https://github.com/qlan-ro/mainframe/commit/5ca7b08e5725100ee5ea1cdb1fa58c197bdb0709) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Rebuild the automations editor around values you can name and reuse. Every text field in an automation now accepts `$name` references through the same picker, a Set value step names a result once so later steps can use it, and renaming that value rewrites every step that referred to it. Write `${name}` where a bare `$name` would run into surrounding text, as in `todo/${id}`.

  Each step that produces a value carries its own name, so reordering steps no longer silently repoints a reference at a different step. Two values sharing a name is reported as a problem on both, rather than one quietly winning.

  Webhook triggers can be registered from the editor, which now shows the signing secret alongside the URL — without it a registered hook rejected every delivery. The secret is shown on request and never leaves the editor; reveal it again any time, it does not change.

  Problems are reported on the step that caused them, including the ones the daemon finds at save time, which used to appear only as a toast. A reference to a name nothing defines is a warning rather than an error, so a prompt containing `$HOME` no longer blocks saving.

- [#521](https://github.com/qlan-ro/mainframe/pull/521) [`cde52fd`](https://github.com/qlan-ro/mainframe/commit/cde52fd3cc1649ffb56782cea1ba19f16caf50ca) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add the Setup Advisor's detection engine and rule catalog. The daemon can now fingerprint a project — languages, frameworks, testing and tooling configs, git host, project size — and match it against 76 recommendations spanning MCP servers, skills, hooks, subagents, and plugins. Each recommendation carries the evidence that earned it and where its command comes from, so a third-party install is a decision rather than a surprise. A read-only `GET /api/projects/{id}/automation-recommendations` route serves the report; parsing `pyproject.toml` for Python dependencies adds the `toml` crate (declared `0.8`, resolved 0.8.23) to `packages/core-rs`.

- [#523](https://github.com/qlan-ro/mainframe/pull/523) [`13078f0`](https://github.com/qlan-ro/mainframe/commit/13078f02c34cecea7e46c7c8c79f4acfe743bf2d) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Turn two things agents write into chat into things you can act on. A slash instruction in an assistant message becomes a chip that adds the instruction to the composer or opens a new session prefilled with it — neither sends, so you still decide. A localhost URL becomes a chip that opens the link when the daemon is your own machine, and offers to tunnel the port when it isn't, so a dev server running on a remote daemon is one click away instead of an SSH session. Tunnels are listed in the remote-access pane with a stop control, and they close when the chat's scope does.

- [#520](https://github.com/qlan-ro/mainframe/pull/520) [`5f7fdca`](https://github.com/qlan-ro/mainframe/commit/5f7fdcaaef0c5b5a0b2624cc6d1037a70d1b4dbc) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Offer to move a session into a worktree the agent just created. When an agent adds a worktree mid-session, the composer surfaces it as an offer: accept and the session rebinds and restarts there, dismiss and it stays dismissed for that chat. Sessions already isolated in a worktree can move to another one from the existing worktree popover.


## 2.0.0-rc.13


### Patch Changes

- Updated dependencies [[`f2b0314`](https://github.com/qlan-ro/mainframe/commit/f2b0314f0586174d098b058c242be60a1e19f61b)]:
  - @qlan-ro/mainframe-ui@2.0.0-rc.13


### Patch Changes

- [#502](https://github.com/qlan-ro/mainframe/pull/502) [`f202afd`](https://github.com/qlan-ro/mainframe/commit/f202afd5f72c5da542eb81cc8b40792f9d82c4eb) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix Codex sessions whose transcript failed to load in the Rust daemon. When a session's `thread/read` history contained an item type this port didn't know — `contextCompaction` (emitted after a context compaction) or `subAgentActivity` (multi-agent) — the whole payload failed to deserialize and the transcript rendered empty. Unrecognized items are now skipped on reload, matching the Node daemon, so the rest of the history still loads.

- Updated dependencies []:
  - @qlan-ro/mainframe-types@2.0.0-rc.13


### Patch Changes

- [#492](https://github.com/qlan-ro/mainframe/pull/492) [`f2b0314`](https://github.com/qlan-ro/mainframe/commit/f2b0314f0586174d098b058c242be60a1e19f61b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Capture full diagnostics when a render error is caught. The error boundary now
  logs the error stack and React component stack durably through the host (so
  packaged builds record crashes without devtools), and "Copy details" copies the
  full stack bundle instead of just the one-line message.


## 2.0.0-rc.12


### Patch Changes

- [#496](https://github.com/qlan-ro/mainframe/pull/496) [`305c5f7`](https://github.com/qlan-ro/mainframe/commit/305c5f79273a74d379b09493db990427b533db2b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Dependency refresh: Vite 8 + plugin-react 6 in the UI package, Electron 43, assistant-ui 0.14.27, CodeMirror patch pins, and in-range updates across the workspace. Removes the unused vscode-jsonrpc dependency from core. GitHub Actions bumped to checkout@v7, setup-node@v7, upload-artifact@v7, tauri-action@v1, and import-codesign-certs@v7.

  Drops Node 20 support: the engines floor is now Node 22.12+ and CI runs Node 22. That unblocks better-sqlite3 13 (now on N-API prebuilds, ending Electron rebuild pain), nanoid 6, and @testing-library/jest-dom 7 — all taken here.

  Held back deliberately: TypeScript 7 (typescript-eslint does not support it yet) and monaco-editor 0.56 (monaco-languageclient 10.x pins 0.55.1).

- Updated dependencies [[`305c5f7`](https://github.com/qlan-ro/mainframe/commit/305c5f79273a74d379b09493db990427b533db2b)]:
  - @qlan-ro/mainframe-types@2.0.0-rc.12
  - @qlan-ro/mainframe-core@2.0.0-rc.12


### Patch Changes

- [#496](https://github.com/qlan-ro/mainframe/pull/496) [`305c5f7`](https://github.com/qlan-ro/mainframe/commit/305c5f79273a74d379b09493db990427b533db2b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Dependency refresh: Vite 8 + plugin-react 6 in the UI package, Electron 43, assistant-ui 0.14.27, CodeMirror patch pins, and in-range updates across the workspace. Removes the unused vscode-jsonrpc dependency from core. GitHub Actions bumped to checkout@v7, setup-node@v7, upload-artifact@v7, tauri-action@v1, and import-codesign-certs@v7.

  Drops Node 20 support: the engines floor is now Node 22.12+ and CI runs Node 22. That unblocks better-sqlite3 13 (now on N-API prebuilds, ending Electron rebuild pain), nanoid 6, and @testing-library/jest-dom 7 — all taken here.

  Held back deliberately: TypeScript 7 (typescript-eslint does not support it yet) and monaco-editor 0.56 (monaco-languageclient 10.x pins 0.55.1).

- Updated dependencies [[`305c5f7`](https://github.com/qlan-ro/mainframe/commit/305c5f79273a74d379b09493db990427b533db2b)]:
  - @qlan-ro/mainframe-types@2.0.0-rc.12


### Patch Changes

- [#496](https://github.com/qlan-ro/mainframe/pull/496) [`305c5f7`](https://github.com/qlan-ro/mainframe/commit/305c5f79273a74d379b09493db990427b533db2b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Dependency refresh: Vite 8 + plugin-react 6 in the UI package, Electron 43, assistant-ui 0.14.27, CodeMirror patch pins, and in-range updates across the workspace. Removes the unused vscode-jsonrpc dependency from core. GitHub Actions bumped to checkout@v7, setup-node@v7, upload-artifact@v7, tauri-action@v1, and import-codesign-certs@v7.

  Drops Node 20 support: the engines floor is now Node 22.12+ and CI runs Node 22. That unblocks better-sqlite3 13 (now on N-API prebuilds, ending Electron rebuild pain), nanoid 6, and @testing-library/jest-dom 7 — all taken here.

  Held back deliberately: TypeScript 7 (typescript-eslint does not support it yet) and monaco-editor 0.56 (monaco-languageclient 10.x pins 0.55.1).


## 2.0.0-rc.11


### Patch Changes

- Updated dependencies [[`4b6c048`](https://github.com/qlan-ro/mainframe/commit/4b6c048a9fdfac3eafee8d8beb76eb4bc59d0417)]:
  - @qlan-ro/mainframe-core@2.0.0-rc.11
  - @qlan-ro/mainframe-types@2.0.0-rc.11


### Patch Changes

- Updated dependencies [[`cc4a2ad`](https://github.com/qlan-ro/mainframe/commit/cc4a2ad3ab43f6aff608b2a5860881b584397b5d), [`3e3ecbe`](https://github.com/qlan-ro/mainframe/commit/3e3ecbe3aa5536c1f1191a75caf10ad5451f1359), [`0a0cc88`](https://github.com/qlan-ro/mainframe/commit/0a0cc88a31f22a8742225540ce4d1f24d4819579), [`219ace1`](https://github.com/qlan-ro/mainframe/commit/219ace16e7be524b8282307dcd13e5b8f185e402), [`3e3ecbe`](https://github.com/qlan-ro/mainframe/commit/3e3ecbe3aa5536c1f1191a75caf10ad5451f1359)]:
  - @qlan-ro/mainframe-ui@2.0.0-rc.11


### Patch Changes

- [#486](https://github.com/qlan-ro/mainframe/pull/486) [`4b6c048`](https://github.com/qlan-ro/mainframe/commit/4b6c048a9fdfac3eafee8d8beb76eb4bc59d0417) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Codex quota now warms up with one automatic pull at daemon boot (both Node and Rust daemons), so the ambient indicator is populated on app start instead of waiting for a manual refresh. Codex still has no polling timer — beyond boot it stays manual refresh + session pushes.

- Updated dependencies []:
  - @qlan-ro/mainframe-types@2.0.0-rc.11


### Minor Changes

- [#480](https://github.com/qlan-ro/mainframe/pull/480) [`0a0cc88`](https://github.com/qlan-ro/mainframe/commit/0a0cc88a31f22a8742225540ce4d1f24d4819579) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add an ambient provider-quota indicator to the sidebar footer, showing headroom for Claude and Codex's account-wide rate-limit windows. Each row surfaces the tightest active window as a ring, percentage, and relative reset time, turning amber then red as it nears the wall; clicking it opens a popover listing every window (session, weekly, and Claude's model-scoped weekly windows) with absolute reset timestamps and a manual refresh. Claude quota comes from a stateless `claude -p "/usage"` pull plus the `rate_limit_event` push; Codex from the `account/rateLimits/updated` push and on-demand `rateLimits/read` pull. Numbers are always the provider's own authoritative figures — never a local estimate — and fail closed to a "quota unknown" state when data is stale, expired, or the signed-in account can't be identified, so a provider swap never shows the wrong account's headroom. State persists across daemon restarts and behaves identically under the Node and Rust (`core-rs`) daemon implementations.

### Patch Changes

- [#476](https://github.com/qlan-ro/mainframe/pull/476) [`cc4a2ad`](https://github.com/qlan-ro/mainframe/commit/cc4a2ad3ab43f6aff608b2a5860881b584397b5d) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix the session archive flow. Archiving a session with no git worktree no longer raises a confirm dialog — there was nothing to decide, since the dialog exists only to ask what should happen to the worktree.

  Sessions with a worktree are now asked before anything moves, not after. assistant-ui switches the active thread away the moment `archive()` is called, so prompting from inside the adapter changed the selected session while the dialog was still open, and cancelling stranded the user on an empty draft instead of returning them to the session they had just chosen to keep. The row now settles the question first and only then archives, so a cancel leaves both the session and the selection untouched.

  Project rows offer a remove button on hover, alongside the existing right-click menu item. The session row's archive action uses an archive icon instead of an X.

- [#477](https://github.com/qlan-ro/mainframe/pull/477) [`3e3ecbe`](https://github.com/qlan-ro/mainframe/commit/3e3ecbe3aa5536c1f1191a75caf10ad5451f1359) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix picking a project in the "All projects" view doing nothing. The picker read the draft thread's id before anything had created one — assistant-ui only mints that id inside `switchToNewThread`, and clears it again every time a draft is committed on first send — so the handler hit its null guard and returned silently. It now creates the draft first and seeds it afterwards.

  A new session started from the picker also honors the configured default adapter, matching the path taken when a project is already selected; it previously always started on Claude.

- [#475](https://github.com/qlan-ro/mainframe/pull/475) [`219ace1`](https://github.com/qlan-ro/mainframe/commit/219ace16e7be524b8282307dcd13e5b8f185e402) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The sessions list no longer reserves layout width for a scrollbar that is invisible at rest. A global `scrollbar-width: thin` made WebKit render a classic, space-reserving bar, shrinking every row by 13px to line a gutter whose thumb is transparent until hover; the list now uses a Radix ScrollArea, whose absolutely-positioned thumb overlays the rows at no layout cost.

  Fixes a latent bug in the shared `ScrollArea`: its `[&>div]:!block` rule used Tailwind v3's important-prefix syntax, which compiles to nothing under Tailwind v4, so the rule had never taken effect. Radix's `display: table` viewport wrapper now gets a viewport-bounded width as intended, restoring `truncate` on flex rows in every ScrollArea.

  The Tasks section now shows at most five tasks with a "View all N tasks" row, and sits in the bottom cluster below the flexible spacer. Project rows reserve full-strength foreground for the unread signal instead of using it at rest, matching the session-row convention.

- [#477](https://github.com/qlan-ro/mainframe/pull/477) [`3e3ecbe`](https://github.com/qlan-ro/mainframe/commit/3e3ecbe3aa5536c1f1191a75caf10ad5451f1359) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Initialize new session composers with the same snapshotted defaults used on first send.

- Updated dependencies [[`0a0cc88`](https://github.com/qlan-ro/mainframe/commit/0a0cc88a31f22a8742225540ce4d1f24d4819579)]:
  - @qlan-ro/mainframe-types@2.0.0-rc.10


## 2.0.0-rc.10


### Patch Changes

- Updated dependencies [[`0a0cc88`](https://github.com/qlan-ro/mainframe/commit/0a0cc88a31f22a8742225540ce4d1f24d4819579), [`d428031`](https://github.com/qlan-ro/mainframe/commit/d428031ac7cc14c5cd0295632db3b4990c3a0691), [`12a4d83`](https://github.com/qlan-ro/mainframe/commit/12a4d83a2fdb9ca688c37fc07c264bb5e1335a9c)]:
  - @qlan-ro/mainframe-types@2.0.0-rc.10
  - @qlan-ro/mainframe-core@2.0.0-rc.10


### Minor Changes

- [#480](https://github.com/qlan-ro/mainframe/pull/480) [`0a0cc88`](https://github.com/qlan-ro/mainframe/commit/0a0cc88a31f22a8742225540ce4d1f24d4819579) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add an ambient provider-quota indicator to the sidebar footer, showing headroom for Claude and Codex's account-wide rate-limit windows. Each row surfaces the tightest active window as a ring, percentage, and relative reset time, turning amber then red as it nears the wall; clicking it opens a popover listing every window (session, weekly, and Claude's model-scoped weekly windows) with absolute reset timestamps and a manual refresh. Claude quota comes from a stateless `claude -p "/usage"` pull plus the `rate_limit_event` push; Codex from the `account/rateLimits/updated` push and on-demand `rateLimits/read` pull. Numbers are always the provider's own authoritative figures — never a local estimate — and fail closed to a "quota unknown" state when data is stale, expired, or the signed-in account can't be identified, so a provider swap never shows the wrong account's headroom. State persists across daemon restarts and behaves identically under the Node and Rust (`core-rs`) daemon implementations.

### Patch Changes

- [#479](https://github.com/qlan-ro/mainframe/pull/479) [`d428031`](https://github.com/qlan-ro/mainframe/commit/d428031ac7cc14c5cd0295632db3b4990c3a0691) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Show context usage percentages for Codex sessions.

- [#481](https://github.com/qlan-ro/mainframe/pull/481) [`12a4d83`](https://github.com/qlan-ro/mainframe/commit/12a4d83a2fdb9ca688c37fc07c264bb5e1335a9c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add GitHub sync fields to the todos plugin schema so issue creation/sync has somewhere to write closed_at, state_reason, author, and remote linkage.

- Updated dependencies [[`0a0cc88`](https://github.com/qlan-ro/mainframe/commit/0a0cc88a31f22a8742225540ce4d1f24d4819579)]:
  - @qlan-ro/mainframe-types@2.0.0-rc.10


### Minor Changes

- [#480](https://github.com/qlan-ro/mainframe/pull/480) [`0a0cc88`](https://github.com/qlan-ro/mainframe/commit/0a0cc88a31f22a8742225540ce4d1f24d4819579) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add an ambient provider-quota indicator to the sidebar footer, showing headroom for Claude and Codex's account-wide rate-limit windows. Each row surfaces the tightest active window as a ring, percentage, and relative reset time, turning amber then red as it nears the wall; clicking it opens a popover listing every window (session, weekly, and Claude's model-scoped weekly windows) with absolute reset timestamps and a manual refresh. Claude quota comes from a stateless `claude -p "/usage"` pull plus the `rate_limit_event` push; Codex from the `account/rateLimits/updated` push and on-demand `rateLimits/read` pull. Numbers are always the provider's own authoritative figures — never a local estimate — and fail closed to a "quota unknown" state when data is stale, expired, or the signed-in account can't be identified, so a provider swap never shows the wrong account's headroom. State persists across daemon restarts and behaves identically under the Node and Rust (`core-rs`) daemon implementations.


## 2.0.0-rc.9


### Patch Changes

- Updated dependencies [[`1191d5a`](https://github.com/qlan-ro/mainframe/commit/1191d5a38d014e25fc86bc0d5731ca62aabe3f6c), [`79280c6`](https://github.com/qlan-ro/mainframe/commit/79280c665fc7165ed545980ba279ef398b1cc319)]:
  - @qlan-ro/mainframe-core@2.0.0-rc.9
  - @qlan-ro/mainframe-types@2.0.0-rc.9


### Patch Changes

- [#462](https://github.com/qlan-ro/mainframe/pull/462) [`c213f85`](https://github.com/qlan-ro/mainframe/commit/c213f851c2790a391ec576f2e319c9ff32fb98ac) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix drag-and-drop not working on the Tasks kanban board, and add drag visual feedback.

  Tauri's native window-level drag/drop interceptor is enabled by default (`dragDropEnabled`), which swallows a drag session before the page's HTML5 `dragstart`/`dragover`/`drop` listeners ever fire. The kanban board (`TaskCard`/`TaskColumn`) and the composer's file-attachment dropzone both use plain HTML5 DnD (no native Tauri file-drop API is used anywhere), so setting `"dragDropEnabled": false` on the main window unblocks both without touching any OS-level file-drop feature.

  While fixing this, `TaskCard` now dims to 50% opacity while being dragged, and `TaskColumn` highlights with a tinted background and ring while a drag hovers over it — feedback that was previously invisible because the drag never reached the page at all.

- Updated dependencies [[`6ffd7ec`](https://github.com/qlan-ro/mainframe/commit/6ffd7eca28cbbfb269babe0b088b15402dfbb62f), [`bbd080f`](https://github.com/qlan-ro/mainframe/commit/bbd080fb33cff1bbe1bcba417e5b09ab85486549), [`20f3266`](https://github.com/qlan-ro/mainframe/commit/20f32662d1e1d4095fc5f0e4f426e97ed3f59ad3), [`ef2b51c`](https://github.com/qlan-ro/mainframe/commit/ef2b51c6fdde0f5f0e8649f86055f7856ba7d7af), [`c8db301`](https://github.com/qlan-ro/mainframe/commit/c8db301b70304c5936444327565591ff4412eabf), [`c213f85`](https://github.com/qlan-ro/mainframe/commit/c213f851c2790a391ec576f2e319c9ff32fb98ac)]:
  - @qlan-ro/mainframe-ui@2.0.0-rc.9


### Patch Changes

- [#468](https://github.com/qlan-ro/mainframe/pull/468) [`1191d5a`](https://github.com/qlan-ro/mainframe/commit/1191d5a38d014e25fc86bc0d5731ca62aabe3f6c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix `mainframe update` self-update gaps: unrecognized CLI subcommands now print an error instead of silently falling through to booting the daemon (previously crashed with a confusing `EADDRINUSE`), add `mainframe help`/`-h`/`--help`, and `mainframe update` now refuses to install a release that isn't newer than the running version unless `--force` is passed.

- [#471](https://github.com/qlan-ro/mainframe/pull/471) [`79280c6`](https://github.com/qlan-ro/mainframe/commit/79280c665fc7165ed545980ba279ef398b1cc319) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix new chats getting created with no model when an adapter has no saved default-model setting (e.g. automation-created Codex chats), which made Codex's app-server reject the session with `Invalid request: missing field \`model\``. Chat creation now falls back to the adapter's own catalog default model, the same fallback already used for tuning resolution.

- Updated dependencies []:
  - @qlan-ro/mainframe-types@2.0.0-rc.9


### Minor Changes

- [#465](https://github.com/qlan-ro/mainframe/pull/465) [`6ffd7ec`](https://github.com/qlan-ro/mainframe/commit/6ffd7eca28cbbfb269babe0b088b15402dfbb62f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Automations: add a read-only details view (Overview/Runs tabs, reached by clicking a library row) and make project scoping real. Automations now save non-configurably to the session's active project — the scope toggle is gone, the library filters to it, and Agent steps inherit it automatically with a real branch picker for their worktree's base branch. Also: removed the non-functional per-tool auto-approve chips (permission mode already covers this), added a short inline explanation for the agent step's "Result" token, and replaced the hardcoded model list with the live provider/model catalog.

- [#466](https://github.com/qlan-ro/mainframe/pull/466) [`20f3266`](https://github.com/qlan-ro/mainframe/commit/20f32662d1e1d4095fc5f0e4f426e97ed3f59ad3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Hide automation-created chats from the default sessions list. `ask_agent` steps now stamp the new chat with `automationRunId`, and the daemon excludes those chats from the default `/api/chats` list — they remain reachable directly (e.g. "Open agent chat" from a workflow run).

- [#464](https://github.com/qlan-ro/mainframe/pull/464) [`ef2b51c`](https://github.com/qlan-ro/mainframe/commit/ef2b51c6fdde0f5f0e8649f86055f7856ba7d7af) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add a global "Default provider" setting (Settings → Providers) that picks which adapter seeds new chats, replacing the hardcoded Claude default. Also fix the top-level "Providers" nav item showing a blank pane until a specific provider was picked underneath it — it now auto-selects the first installed adapter.

- [#463](https://github.com/qlan-ro/mainframe/pull/463) [`c8db301`](https://github.com/qlan-ro/mainframe/commit/c8db301b70304c5936444327565591ff4412eabf) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Rebuild the sessions sidebar: compact single-line rows, a hover detail card, a one-click project switcher list, and an opt-in "Sort by Project" grouping mode.

  Session rows collapse from two lines to one — the status indicator, title, and time now share a single row, with worktree/PR/tag info reduced to small trailing glyphs. Hovering a row raises a floating detail card with the full project, worktree/branch, PR, tag, and branch-safety information the row no longer shows inline. The Projects filter bar becomes a vertical switcher list ("All projects" plus one row per project with a colored initial avatar and attention badge) instead of a wrapping pill cloud, and selecting a project is now a plain single-select switch rather than a toggle. The sessions Sort By menu gains a "Project" option that groups the list into one section per project; the time-based default is unchanged. Relative timestamps for same-day sessions now read as a short duration ("5m", "2h") instead of a clock time. The worktree glyph switches from `GitFork` to `FolderGit2` everywhere it represents a worktree (composer, toolbar, git panel, session rows), leaving the unrelated branch glyph untouched.

### Patch Changes

- [#460](https://github.com/qlan-ro/mainframe/pull/460) [`bbd080f`](https://github.com/qlan-ro/mainframe/commit/bbd080fb33cff1bbe1bcba417e5b09ab85486549) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix three chat/composer bugs: a flaky EditorTab LSP test that raced neighbor suites in full-run CI, the copy-link context-menu item giving no feedback on select, and the composer pre-send display ignoring the user's configured provider default model and permission mode.

- [#462](https://github.com/qlan-ro/mainframe/pull/462) [`c213f85`](https://github.com/qlan-ro/mainframe/commit/c213f851c2790a391ec576f2e319c9ff32fb98ac) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix drag-and-drop not working on the Tasks kanban board, and add drag visual feedback.

  Tauri's native window-level drag/drop interceptor is enabled by default (`dragDropEnabled`), which swallows a drag session before the page's HTML5 `dragstart`/`dragover`/`drop` listeners ever fire. The kanban board (`TaskCard`/`TaskColumn`) and the composer's file-attachment dropzone both use plain HTML5 DnD (no native Tauri file-drop API is used anywhere), so setting `"dragDropEnabled": false` on the main window unblocks both without touching any OS-level file-drop feature.

  While fixing this, `TaskCard` now dims to 50% opacity while being dragged, and `TaskColumn` highlights with a tinted background and ring while a drag hovers over it — feedback that was previously invisible because the drag never reached the page at all.

- Updated dependencies [[`6ffd7ec`](https://github.com/qlan-ro/mainframe/commit/6ffd7eca28cbbfb269babe0b088b15402dfbb62f), [`20f3266`](https://github.com/qlan-ro/mainframe/commit/20f32662d1e1d4095fc5f0e4f426e97ed3f59ad3), [`ef2b51c`](https://github.com/qlan-ro/mainframe/commit/ef2b51c6fdde0f5f0e8649f86055f7856ba7d7af)]:
  - @qlan-ro/mainframe-types@2.0.0-rc.8


## 2.0.0-rc.8


### Patch Changes

- Updated dependencies [[`6ffd7ec`](https://github.com/qlan-ro/mainframe/commit/6ffd7eca28cbbfb269babe0b088b15402dfbb62f), [`20f3266`](https://github.com/qlan-ro/mainframe/commit/20f32662d1e1d4095fc5f0e4f426e97ed3f59ad3), [`ef2b51c`](https://github.com/qlan-ro/mainframe/commit/ef2b51c6fdde0f5f0e8649f86055f7856ba7d7af)]:
  - @qlan-ro/mainframe-types@2.0.0-rc.8
  - @qlan-ro/mainframe-core@2.0.0-rc.8


### Minor Changes

- [#465](https://github.com/qlan-ro/mainframe/pull/465) [`6ffd7ec`](https://github.com/qlan-ro/mainframe/commit/6ffd7eca28cbbfb269babe0b088b15402dfbb62f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Automations: add a read-only details view (Overview/Runs tabs, reached by clicking a library row) and make project scoping real. Automations now save non-configurably to the session's active project — the scope toggle is gone, the library filters to it, and Agent steps inherit it automatically with a real branch picker for their worktree's base branch. Also: removed the non-functional per-tool auto-approve chips (permission mode already covers this), added a short inline explanation for the agent step's "Result" token, and replaced the hardcoded model list with the live provider/model catalog.

- [#466](https://github.com/qlan-ro/mainframe/pull/466) [`20f3266`](https://github.com/qlan-ro/mainframe/commit/20f32662d1e1d4095fc5f0e4f426e97ed3f59ad3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Hide automation-created chats from the default sessions list. `ask_agent` steps now stamp the new chat with `automationRunId`, and the daemon excludes those chats from the default `/api/chats` list — they remain reachable directly (e.g. "Open agent chat" from a workflow run).

- [#464](https://github.com/qlan-ro/mainframe/pull/464) [`ef2b51c`](https://github.com/qlan-ro/mainframe/commit/ef2b51c6fdde0f5f0e8649f86055f7856ba7d7af) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add a global "Default provider" setting (Settings → Providers) that picks which adapter seeds new chats, replacing the hardcoded Claude default. Also fix the top-level "Providers" nav item showing a blank pane until a specific provider was picked underneath it — it now auto-selects the first installed adapter.

### Patch Changes

- Updated dependencies [[`6ffd7ec`](https://github.com/qlan-ro/mainframe/commit/6ffd7eca28cbbfb269babe0b088b15402dfbb62f), [`20f3266`](https://github.com/qlan-ro/mainframe/commit/20f32662d1e1d4095fc5f0e4f426e97ed3f59ad3), [`ef2b51c`](https://github.com/qlan-ro/mainframe/commit/ef2b51c6fdde0f5f0e8649f86055f7856ba7d7af)]:
  - @qlan-ro/mainframe-types@2.0.0-rc.8


### Minor Changes

- [#465](https://github.com/qlan-ro/mainframe/pull/465) [`6ffd7ec`](https://github.com/qlan-ro/mainframe/commit/6ffd7eca28cbbfb269babe0b088b15402dfbb62f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Automations: add a read-only details view (Overview/Runs tabs, reached by clicking a library row) and make project scoping real. Automations now save non-configurably to the session's active project — the scope toggle is gone, the library filters to it, and Agent steps inherit it automatically with a real branch picker for their worktree's base branch. Also: removed the non-functional per-tool auto-approve chips (permission mode already covers this), added a short inline explanation for the agent step's "Result" token, and replaced the hardcoded model list with the live provider/model catalog.

- [#466](https://github.com/qlan-ro/mainframe/pull/466) [`20f3266`](https://github.com/qlan-ro/mainframe/commit/20f32662d1e1d4095fc5f0e4f426e97ed3f59ad3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Hide automation-created chats from the default sessions list. `ask_agent` steps now stamp the new chat with `automationRunId`, and the daemon excludes those chats from the default `/api/chats` list — they remain reachable directly (e.g. "Open agent chat" from a workflow run).

- [#464](https://github.com/qlan-ro/mainframe/pull/464) [`ef2b51c`](https://github.com/qlan-ro/mainframe/commit/ef2b51c6fdde0f5f0e8649f86055f7856ba7d7af) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add a global "Default provider" setting (Settings → Providers) that picks which adapter seeds new chats, replacing the hardcoded Claude default. Also fix the top-level "Providers" nav item showing a blank pane until a specific provider was picked underneath it — it now auto-selects the first installed adapter.


## 2.0.0-rc.7


### Minor Changes

- [#458](https://github.com/qlan-ro/mainframe/pull/458) [`41c87af`](https://github.com/qlan-ro/mainframe/commit/41c87af258415f88863a72df4a49b5ebfb045866) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add an update channel setting (Stable / Pre-release) in Settings → General. Electron respects it via `electron-updater`'s `allowPrerelease`; Tauri resolves the newest published GitHub release directly for the pre-release channel, since its updater has no built-in concept of channels.

### Patch Changes

- Updated dependencies [[`09debb6`](https://github.com/qlan-ro/mainframe/commit/09debb6ee884b41836c8e06b40859c3a08b126c8), [`41c87af`](https://github.com/qlan-ro/mainframe/commit/41c87af258415f88863a72df4a49b5ebfb045866)]:
  - @qlan-ro/mainframe-core@2.0.0-rc.7
  - @qlan-ro/mainframe-types@2.0.0-rc.7


### Patch Changes

- [#450](https://github.com/qlan-ro/mainframe/pull/450) [`acf8aa1`](https://github.com/qlan-ro/mainframe/commit/acf8aa1b2fb43467286c56395a921c7513402db7) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix Automations panel popovers (add trigger, add step, token picker) rendering invisibly behind the panel's own backdrop. `AutomationsHost`'s overlay used `z-[4600]`, well above the `z-50` tier every Radix popover/dropdown in the app defaults to — so clicking "+ Add a trigger" or "+ Add step" opened the menu, just painted underneath the modal. Overlay now uses `z-50`, matching every other full-screen dialog in the app.

- [#453](https://github.com/qlan-ro/mainframe/pull/453) [`cbb7673`](https://github.com/qlan-ro/mainframe/commit/cbb76730cadc6b1437e556e9698f5382fe9fa415) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix stale frontend assets surviving app updates (root cause behind the "still broken" scrollbar reports on [#438](https://github.com/qlan-ro/mainframe/issues/438)/[#443](https://github.com/qlan-ro/mainframe/issues/443)/[#446](https://github.com/qlan-ro/mainframe/issues/446)).

  Tauri's asset protocol sends no `Cache-Control`/`ETag`/`Last-Modified` headers, and since the `tauri://` origin never changes between app versions, WKWebView's disk cache could keep serving `index.html` and its referenced JS/CSS from a pre-update session after an in-place update — with no way to tell it was stale. Three separate scrollbar-CSS fixes shipped correctly but kept getting masked by this. The main window is now built manually (`"create": false` in config) with `on_web_resource_request` attaching `Cache-Control: no-store` to every asset response, so each request always hits the current bundle.

- Updated dependencies [[`f4c77d4`](https://github.com/qlan-ro/mainframe/commit/f4c77d47241645b41c70c32dcb0f1b9b0727d886)]:
  - @qlan-ro/mainframe-ui@2.0.0-rc.7


### Minor Changes

- [#458](https://github.com/qlan-ro/mainframe/pull/458) [`41c87af`](https://github.com/qlan-ro/mainframe/commit/41c87af258415f88863a72df4a49b5ebfb045866) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add an update channel setting (Stable / Pre-release) in Settings → General. Electron respects it via `electron-updater`'s `allowPrerelease`; Tauri resolves the newest published GitHub release directly for the pre-release channel, since its updater has no built-in concept of channels.

### Patch Changes

- [#455](https://github.com/qlan-ro/mainframe/pull/455) [`09debb6`](https://github.com/qlan-ro/mainframe/commit/09debb6ee884b41836c8e06b40859c3a08b126c8) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix Codex sessions failing to start when a configured MCP server needs authentication.

  The codex binary writes tracing logs to stderr as normal operation, and the adapter escalated
  every stderr line to a fatal run error. An unauthenticated remote MCP server makes codex log an
  `rmcp` ERROR on every startup, so each Codex session died instantly with "Agent run failed"
  while the underlying run was healthy.

  stderr is now treated as a log stream. Real failures still surface: an unexpected non-zero exit
  reports its code along with the tail of recent stderr, so genuine startup crashes keep their
  diagnostics.

- Updated dependencies [[`41c87af`](https://github.com/qlan-ro/mainframe/commit/41c87af258415f88863a72df4a49b5ebfb045866)]:
  - @qlan-ro/mainframe-types@2.0.0-rc.7


### Minor Changes

- [#458](https://github.com/qlan-ro/mainframe/pull/458) [`41c87af`](https://github.com/qlan-ro/mainframe/commit/41c87af258415f88863a72df4a49b5ebfb045866) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add an update channel setting (Stable / Pre-release) in Settings → General. Electron respects it via `electron-updater`'s `allowPrerelease`; Tauri resolves the newest published GitHub release directly for the pre-release channel, since its updater has no built-in concept of channels.


### Minor Changes

- [#452](https://github.com/qlan-ro/mainframe/pull/452) [`f4c77d4`](https://github.com/qlan-ro/mainframe/commit/f4c77d47241645b41c70c32dcb0f1b9b0727d886) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Overhaul UI typography and text-color legibility. Re-tint the tertiary/semantic ink tokens (mf-text-3, mf-success, mf-warning) across all six themes so they clear WCAG 4.5:1, reclassify mf-text-4 as ornament-only, and add a globals.css contrast guardrail test. Re-anchor the UI scale factors (compact 0.92 / normal 1.0 / large 1.15) so normal mode renders crisp un-zoomed 13px text and compact is legible. Repair shared primitives (button icon default, menu/dropdown/command eyebrows, tooltip size) and add CountBadge + SectionHeader. Sweep every surface to promote must-read text off 10–11px, move semantic hues off text onto icons/tints, replace the invisible white-on-accent count badges with capsule-less counts, and give session-row selection a macOS-style neutral fill. Fixes hundreds of contrast and small-text findings from the 2026-07-11 legibility audit.


## 2.0.0-rc.6


### Patch Changes

- Updated dependencies [[`030e4dc`](https://github.com/qlan-ro/mainframe/commit/030e4dccde96df128fcc92b8b2502318e0cd8911), [`d83749e`](https://github.com/qlan-ro/mainframe/commit/d83749e76ac48d5e87fbe1eaf539dea2908b084d)]:
  - @qlan-ro/mainframe-types@2.0.0-rc.6
  - @qlan-ro/mainframe-core@2.0.0-rc.6


### Patch Changes

- [#445](https://github.com/qlan-ro/mainframe/pull/445) [`d83749e`](https://github.com/qlan-ro/mainframe/commit/d83749e76ac48d5e87fbe1eaf539dea2908b084d) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Tauri shell gains the `MAINFRAME_DAEMON_IMPL` canary flag: `rust` spawns the ported Rust daemon as an externalBin sidecar (with login-shell PATH, bundled-LSP env, identical supervision); `node` (default) keeps the existing Node sidecar untouched. The Rust binary is opt-in at build time — default `bundle`/`tauri:build` stays Node-only, and `bundle:canary`/`tauri:build:canary` (via the `tauri.rust-canary.conf.json` overlay) produces the dual-daemon build. See `docs/rust-port/CUTOVER.md` for the signing/notarization gate before shipping the canary publicly.

- Updated dependencies [[`030e4dc`](https://github.com/qlan-ro/mainframe/commit/030e4dccde96df128fcc92b8b2502318e0cd8911), [`aa2dce6`](https://github.com/qlan-ro/mainframe/commit/aa2dce69b38621395466777eabb5e9d0088fd17a)]:
  - @qlan-ro/mainframe-ui@2.0.0-rc.6


### Minor Changes

- [#448](https://github.com/qlan-ro/mainframe/pull/448) [`030e4dc`](https://github.com/qlan-ro/mainframe/commit/030e4dccde96df128fcc92b8b2502318e0cd8911) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Replace v1 YAML workflows with Automations v2 (new /api/automations surface; /api/workflows removed).

### Patch Changes

- [#445](https://github.com/qlan-ro/mainframe/pull/445) [`d83749e`](https://github.com/qlan-ro/mainframe/commit/d83749e76ac48d5e87fbe1eaf539dea2908b084d) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Pre-port hardening for the daemon Rust migration: GitService now runs raw `git` subprocesses with in-repo porcelain parsers (simple-git removed), SQLite schema evolution moved to numbered `PRAGMA user_version` migrations, black-box HTTP oracle tests added for settings/launch/attachments/tags/todos, and the wire contract frozen as generated snapshots under `docs/rust-port/`.

- Updated dependencies [[`030e4dc`](https://github.com/qlan-ro/mainframe/commit/030e4dccde96df128fcc92b8b2502318e0cd8911)]:
  - @qlan-ro/mainframe-types@2.0.0-rc.6


### Minor Changes

- [#448](https://github.com/qlan-ro/mainframe/pull/448) [`030e4dc`](https://github.com/qlan-ro/mainframe/commit/030e4dccde96df128fcc92b8b2502318e0cd8911) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Replace v1 YAML workflows with Automations v2 (new /api/automations surface; /api/workflows removed).


### Minor Changes

- [#448](https://github.com/qlan-ro/mainframe/pull/448) [`030e4dc`](https://github.com/qlan-ro/mainframe/commit/030e4dccde96df128fcc92b8b2502318e0cd8911) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Replace v1 YAML workflows with Automations v2 (new /api/automations surface; /api/workflows removed).

### Patch Changes

- [#446](https://github.com/qlan-ro/mainframe/pull/446) [`aa2dce6`](https://github.com/qlan-ro/mainframe/commit/aa2dce69b38621395466777eabb5e9d0088fd17a) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Style scrollbars globally instead of per-element. The warm thin scrollbar was an opt-in class covering 9 of 66 scroll containers; every other surface (markdown preview, diff viewers, workflows, tab panels, …) painted the native track — near-white under light themes and permanently visible with a mouse attached. Two @layer base rules now give every scroller the thin, hover-revealed, transparent-track treatment across all themes and schemes; [scrollbar-width:none] opt-outs still win, and the mf-thin-scrollbar class is removed.

- Updated dependencies [[`030e4dc`](https://github.com/qlan-ro/mainframe/commit/030e4dccde96df128fcc92b8b2502318e0cd8911)]:
  - @qlan-ro/mainframe-types@2.0.0-rc.6


## 2.0.0-rc.5


### Patch Changes

- Updated dependencies [[`4eab7ed`](https://github.com/qlan-ro/mainframe/commit/4eab7ed094a70d8c39087fb0590ca65067783ae1)]:
  - @qlan-ro/mainframe-core@2.0.0-rc.5
  - @qlan-ro/mainframe-types@2.0.0-rc.5


### Patch Changes

- [#442](https://github.com/qlan-ro/mainframe/pull/442) [`4eab7ed`](https://github.com/qlan-ro/mainframe/commit/4eab7ed094a70d8c39087fb0590ca65067783ae1) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Stop leaking the daemon on quit and fail loudly on port collisions. macOS quit paths (Cmd+Q, updater relaunch) end the run loop without destroying windows, so the window-Destroyed handler never killed the daemon — the orphan kept the port and the next launch's daemon died on EADDRINUSE with no log line, leaving the UI silently talking to an old, contract-skewed daemon. The Tauri shell now also kills the daemon on RunEvent::Exit, reaps the child (no zombie), and watches for unexpected daemon exits, surfacing them through daemon:status. The daemon surfaces bind failures as logged fatal errors and reports its pid via /health so a stale port owner can be identified with one curl.

- Updated dependencies [[`8189745`](https://github.com/qlan-ro/mainframe/commit/8189745d8deb596a8f9fc5480c88bb378f73ce51)]:
  - @qlan-ro/mainframe-ui@2.0.0-rc.5


### Patch Changes

- [#442](https://github.com/qlan-ro/mainframe/pull/442) [`4eab7ed`](https://github.com/qlan-ro/mainframe/commit/4eab7ed094a70d8c39087fb0590ca65067783ae1) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Stop leaking the daemon on quit and fail loudly on port collisions. macOS quit paths (Cmd+Q, updater relaunch) end the run loop without destroying windows, so the window-Destroyed handler never killed the daemon — the orphan kept the port and the next launch's daemon died on EADDRINUSE with no log line, leaving the UI silently talking to an old, contract-skewed daemon. The Tauri shell now also kills the daemon on RunEvent::Exit, reaps the child (no zombie), and watches for unexpected daemon exits, surfacing them through daemon:status. The daemon surfaces bind failures as logged fatal errors and reports its pid via /health so a stale port owner can be identified with one curl.

- Updated dependencies []:
  - @qlan-ro/mainframe-types@2.0.0-rc.5


### Patch Changes

- [#443](https://github.com/qlan-ro/mainframe/pull/443) [`8189745`](https://github.com/qlan-ro/mainframe/commit/8189745d8deb596a8f9fc5480c88bb378f73ce51) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix the sessions-list scrollbar and pinned group headers. The mf-thin-scrollbar class mixed the standards scrollbar properties with ::-webkit-scrollbar rules; engines that honor the standard properties ignore the webkit rules, letting the native white classic scrollbar paint on warm panels — the class now uses the standards path only (thin, transparent, thumb on hover). Pinned group headers no longer show row content through them: the scroller's top padding opened a see-through band above the sticky header, and WKWebView's backdrop-filter does not reliably blur sibling rows scrolled beneath it — the pinned host now composites the glass tint over an opaque base. Also restores the sessions-list-scroll test hook that Virtuoso's own data-testid was overriding.

- Updated dependencies []:
  - @qlan-ro/mainframe-types@2.0.0-rc.5


## 2.0.0-rc.4


### Patch Changes

- Updated dependencies [[`b717a3f`](https://github.com/qlan-ro/mainframe/commit/b717a3fe7313ec68efff25cdf6b1fe5c7eca9d52), [`0e747c2`](https://github.com/qlan-ro/mainframe/commit/0e747c29e5c69b915df5157812c3841318d74385), [`a38f85f`](https://github.com/qlan-ro/mainframe/commit/a38f85fde5382c0e2c34543abaab08941fc470cd), [`08c03b1`](https://github.com/qlan-ro/mainframe/commit/08c03b1686ed860c340629975b9bdcd7d324c9aa), [`280edfc`](https://github.com/qlan-ro/mainframe/commit/280edfca572c06095b89d775cf866c76a81f280f), [`9c724e6`](https://github.com/qlan-ro/mainframe/commit/9c724e6d3a87433b5e59ccab2b7064dde602772b), [`a5afda5`](https://github.com/qlan-ro/mainframe/commit/a5afda52bf5d0951f3efb7e19e1f7f4c8307b77f), [`48de6cd`](https://github.com/qlan-ro/mainframe/commit/48de6cdc1217e2641d38ba85e612d73c8430382a), [`84a3788`](https://github.com/qlan-ro/mainframe/commit/84a37888837a52096d8e6efb581ed1683332a3e4), [`f2fa02c`](https://github.com/qlan-ro/mainframe/commit/f2fa02c9312719951eef2f2a7384deb1476f98ef)]:
  - @qlan-ro/mainframe-types@2.0.0-rc.4
  - @qlan-ro/mainframe-core@2.0.0-rc.4


### Patch Changes

- [#440](https://github.com/qlan-ro/mainframe/pull/440) [`7164eb1`](https://github.com/qlan-ro/mainframe/commit/7164eb161e7a0d295bf61aef8f894e9b8c4bc237) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix chat-transcript links doing nothing in the Tauri shell. The `opener:allow-open-url` capability was a bare permission string, which enables the command but grants no URL scope, so tauri-plugin-opener rejected every click. Scope it to http/https/mailto/tel plus the app schemes the markdown renderer linkifies (slack, vscode, cursor, zed, figma, linear, notion, …), and add a release-safety test that fails if the scope regresses to the bare string.

- [#426](https://github.com/qlan-ro/mainframe/pull/426) [`1afe5a6`](https://github.com/qlan-ro/mainframe/commit/1afe5a6dd5310e633125a6e7e694eb673bff3765) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix remote-daemon pairing: auth tokens now actually persist. `keyring 3.x` needs an explicit backend feature — without one it silently uses an in-memory mock store, so `daemon_token_get` always returned `None` and the renderer opened the daemon WebSocket with no `?token=`, getting rejected ("invalid or missing token"). The app looked "connected" (HTTP/health work) but never loaded projects/chats. Enable the real OS credential stores (`apple-native`, `windows-native`, `sync-secret-service`). No entitlement change needed — a signed, non-sandboxed macOS app accesses its own login-keychain items without `keychain-access-groups`.

  Also make token storage fail loudly: `daemon_token_set` now returns a `Result` instead of swallowing keyring write failures, and the Add-remote dialog surfaces a distinct "couldn't save the credential" error instead of reporting a paired-but-tokenless connection as success.

- [#436](https://github.com/qlan-ro/mainframe/pull/436) [`a5afda5`](https://github.com/qlan-ro/mainframe/commit/a5afda52bf5d0951f3efb7e19e1f7f4c8307b77f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix the preview and external-file surfaces: out-of-project chat file paths now open read-only instead of erroring, reopened external files stay read-only, and the Tauri preview child-webview no longer races or leaks orphans on rapid create/destroy or device-toggle remounts.

- Updated dependencies [[`0e747c2`](https://github.com/qlan-ro/mainframe/commit/0e747c29e5c69b915df5157812c3841318d74385), [`7164eb1`](https://github.com/qlan-ro/mainframe/commit/7164eb161e7a0d295bf61aef8f894e9b8c4bc237), [`31746db`](https://github.com/qlan-ro/mainframe/commit/31746db8e4bcc7cd2a9188077e2ec8bcb0b87a78), [`280edfc`](https://github.com/qlan-ro/mainframe/commit/280edfca572c06095b89d775cf866c76a81f280f), [`107cff9`](https://github.com/qlan-ro/mainframe/commit/107cff978b41e8ffe0ec0eeebefd0577368e047e), [`2b65fc4`](https://github.com/qlan-ro/mainframe/commit/2b65fc440997fb91bcc901e45734e185ac2a4151), [`8c3c4b1`](https://github.com/qlan-ro/mainframe/commit/8c3c4b1cd1abdc012eaebfa41ad56180d3a9d56f), [`9c724e6`](https://github.com/qlan-ro/mainframe/commit/9c724e6d3a87433b5e59ccab2b7064dde602772b), [`a5afda5`](https://github.com/qlan-ro/mainframe/commit/a5afda52bf5d0951f3efb7e19e1f7f4c8307b77f), [`b1e1798`](https://github.com/qlan-ro/mainframe/commit/b1e179861f28e988a5a666252534c5110de88392), [`761367d`](https://github.com/qlan-ro/mainframe/commit/761367db526cc999dd8488ad24148ebe7a073bff), [`f6b4b36`](https://github.com/qlan-ro/mainframe/commit/f6b4b36d2a330b8da39dd27acc1f5894b1005613), [`ec7cca7`](https://github.com/qlan-ro/mainframe/commit/ec7cca73c60c238cec57f5e1606377a21751314b), [`7127094`](https://github.com/qlan-ro/mainframe/commit/7127094834d0d13a3920ccaf8fa9cac4de0018ee), [`db6a25d`](https://github.com/qlan-ro/mainframe/commit/db6a25d4f1725447842b5ad35df152d6854caeda), [`f2fa02c`](https://github.com/qlan-ro/mainframe/commit/f2fa02c9312719951eef2f2a7384deb1476f98ef)]:
  - @qlan-ro/mainframe-ui@2.0.0-rc.4


### Minor Changes

- [#425](https://github.com/qlan-ro/mainframe/pull/425) [`0e747c2`](https://github.com/qlan-ro/mainframe/commit/0e747c29e5c69b915df5157812c3841318d74385) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Surface background work (subagents, background bash tasks, workflows) in the working indicator: the tracker registers every CLI task kind, `enrichChat` broadens the sidebar 'working' state and attaches a `backgroundActivity` payload, drain turns re-enter 'working', and a new BackgroundActivityBar chip above the composer lists live tasks.

- [#430](https://github.com/qlan-ro/mainframe/pull/430) [`08c03b1`](https://github.com/qlan-ro/mainframe/commit/08c03b1686ed860c340629975b9bdcd7d324c9aa) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Make chat title generation adapter-aware and import Codex sessions from disk. Title generation now runs behind an optional `Adapter.generateTitle` (Claude implements it; Codex keeps its deterministic first-message title instead of cross-spawning the `claude` binary). Codex external-session import scans the rollout JSONL files under `~/.codex/sessions` — matching a session to a project by its recorded `cwd` — so sessions started outside Mainframe show up too.

- [#424](https://github.com/qlan-ro/mainframe/pull/424) [`280edfc`](https://github.com/qlan-ro/mainframe/commit/280edfca572c06095b89d775cf866c76a81f280f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Detect deleted CLI transcripts and unify degraded-chat recovery: a persisted `transcriptMissing` flag (new `transcript_missing` column) reconciled on history load and on the periodic scan, a typed `{ messages, transcriptMissing }` history payload, recovery routes (recreate-worktree, continue-here, continue-in-project-root), and one degraded-chat card in the thread replacing the composer worktree banner, with a unified sidebar marker.

### Patch Changes

- [#441](https://github.com/qlan-ro/mainframe/pull/441) [`b717a3f`](https://github.com/qlan-ro/mainframe/commit/b717a3fe7313ec68efff25cdf6b1fe5c7eca9d52) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Keep adapter model catalogs aligned with installed CLIs: Codex discovery now uses the configured executable, unset Codex models inherit the account default, Claude removes the explicit alias that duplicates its semantic default, and stale saved provider defaults no longer leak raw model ids into new chats.

- [#431](https://github.com/qlan-ro/mainframe/pull/431) [`a38f85f`](https://github.com/qlan-ro/mainframe/commit/a38f85fde5382c0e2c34543abaab08941fc470cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Reap orphaned child processes on daemon startup and crash so neither a quick-tunnel child nor a launch-config dev server (and its process tree) keeps running after the daemon that spawned it dies. Tunnel and launch pids share one pidfile registry; the startup sweep only kills a live pid whose recorded command and cwd still match, and kills launch children by their process group so wrapper grandchildren (pnpm → vite → esbuild) die too. A launch child's identity is its live `ps` command line captured at spawn — the kernel rewrites argv for a `#!` script (`pnpm` shows as `node .../pnpm run dev`), so recording the bare executable would never match and leak the tree. Delivery escalates SIGTERM → grace → SIGKILL for orphans that ignore the term.

- [#423](https://github.com/qlan-ro/mainframe/pull/423) [`9c724e6`](https://github.com/qlan-ro/mainframe/commit/9c724e6d3a87433b5e59ccab2b7064dde602772b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix the context meter over-reporting (stuck near 100%): persist the CLI-reported context totals on the chat row and prefer them over the catalog-window estimate; resolve probed model windows via each entry's own resolvedModel; stop subagent, synthetic zero-usage, and cumulative result usage from corrupting the stored context size.

- [#436](https://github.com/qlan-ro/mainframe/pull/436) [`a5afda5`](https://github.com/qlan-ro/mainframe/commit/a5afda52bf5d0951f3efb7e19e1f7f4c8307b77f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix the preview and external-file surfaces: out-of-project chat file paths now open read-only instead of erroring, reopened external files stay read-only, and the Tauri preview child-webview no longer races or leaks orphans on rapid create/destroy or device-toggle remounts.

- [#432](https://github.com/qlan-ro/mainframe/pull/432) [`48de6cd`](https://github.com/qlan-ro/mainframe/commit/48de6cdc1217e2641d38ba85e612d73c8430382a) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix the session Context panel: report global CLAUDE.md/AGENTS.md with their real openable ~/.claude path, and stop listing duplicate skills and CLAUDE.md entries.

- [#419](https://github.com/qlan-ro/mainframe/pull/419) [`84a3788`](https://github.com/qlan-ro/mainframe/commit/84a37888837a52096d8e6efb581ed1683332a3e4) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix subagent messages leaking into the main chat: partition task children by parentToolUseId (parallel and non-contiguous Tasks group correctly), end explore/progress grouping at subagent boundaries, surface in-content child tool_results, and suppress empty signature-only thinking blocks.

- [#433](https://github.com/qlan-ro/mainframe/pull/433) [`f2fa02c`](https://github.com/qlan-ro/mainframe/commit/f2fa02c9312719951eef2f2a7384deb1476f98ef) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Keep live file-watching reliable and stop a spurious boot-time CSP error. The editor now re-subscribes its file watches on every WebSocket reconnect and the daemon re-arms watchers after inode-replacing (atomic) saves, so external edits keep reaching the open editor and the disk-conflict banner now also shows for markdown files. The client no longer opens a doomed `ws://127.0.0.1:0` connection before the daemon target is seeded.

- Updated dependencies [[`b717a3f`](https://github.com/qlan-ro/mainframe/commit/b717a3fe7313ec68efff25cdf6b1fe5c7eca9d52), [`0e747c2`](https://github.com/qlan-ro/mainframe/commit/0e747c29e5c69b915df5157812c3841318d74385), [`08c03b1`](https://github.com/qlan-ro/mainframe/commit/08c03b1686ed860c340629975b9bdcd7d324c9aa), [`280edfc`](https://github.com/qlan-ro/mainframe/commit/280edfca572c06095b89d775cf866c76a81f280f), [`9c724e6`](https://github.com/qlan-ro/mainframe/commit/9c724e6d3a87433b5e59ccab2b7064dde602772b), [`a5afda5`](https://github.com/qlan-ro/mainframe/commit/a5afda52bf5d0951f3efb7e19e1f7f4c8307b77f)]:
  - @qlan-ro/mainframe-types@2.0.0-rc.4


### Minor Changes

- [#425](https://github.com/qlan-ro/mainframe/pull/425) [`0e747c2`](https://github.com/qlan-ro/mainframe/commit/0e747c29e5c69b915df5157812c3841318d74385) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Surface background work (subagents, background bash tasks, workflows) in the working indicator: the tracker registers every CLI task kind, `enrichChat` broadens the sidebar 'working' state and attaches a `backgroundActivity` payload, drain turns re-enter 'working', and a new BackgroundActivityBar chip above the composer lists live tasks.

- [#430](https://github.com/qlan-ro/mainframe/pull/430) [`08c03b1`](https://github.com/qlan-ro/mainframe/commit/08c03b1686ed860c340629975b9bdcd7d324c9aa) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Make chat title generation adapter-aware and import Codex sessions from disk. Title generation now runs behind an optional `Adapter.generateTitle` (Claude implements it; Codex keeps its deterministic first-message title instead of cross-spawning the `claude` binary). Codex external-session import scans the rollout JSONL files under `~/.codex/sessions` — matching a session to a project by its recorded `cwd` — so sessions started outside Mainframe show up too.

- [#424](https://github.com/qlan-ro/mainframe/pull/424) [`280edfc`](https://github.com/qlan-ro/mainframe/commit/280edfca572c06095b89d775cf866c76a81f280f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Detect deleted CLI transcripts and unify degraded-chat recovery: a persisted `transcriptMissing` flag (new `transcript_missing` column) reconciled on history load and on the periodic scan, a typed `{ messages, transcriptMissing }` history payload, recovery routes (recreate-worktree, continue-here, continue-in-project-root), and one degraded-chat card in the thread replacing the composer worktree banner, with a unified sidebar marker.

### Patch Changes

- [#441](https://github.com/qlan-ro/mainframe/pull/441) [`b717a3f`](https://github.com/qlan-ro/mainframe/commit/b717a3fe7313ec68efff25cdf6b1fe5c7eca9d52) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Keep adapter model catalogs aligned with installed CLIs: Codex discovery now uses the configured executable, unset Codex models inherit the account default, Claude removes the explicit alias that duplicates its semantic default, and stale saved provider defaults no longer leak raw model ids into new chats.

- [#423](https://github.com/qlan-ro/mainframe/pull/423) [`9c724e6`](https://github.com/qlan-ro/mainframe/commit/9c724e6d3a87433b5e59ccab2b7064dde602772b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix the context meter over-reporting (stuck near 100%): persist the CLI-reported context totals on the chat row and prefer them over the catalog-window estimate; resolve probed model windows via each entry's own resolvedModel; stop subagent, synthetic zero-usage, and cumulative result usage from corrupting the stored context size.

- [#436](https://github.com/qlan-ro/mainframe/pull/436) [`a5afda5`](https://github.com/qlan-ro/mainframe/commit/a5afda52bf5d0951f3efb7e19e1f7f4c8307b77f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix the preview and external-file surfaces: out-of-project chat file paths now open read-only instead of erroring, reopened external files stay read-only, and the Tauri preview child-webview no longer races or leaks orphans on rapid create/destroy or device-toggle remounts.


### Minor Changes

- [#425](https://github.com/qlan-ro/mainframe/pull/425) [`0e747c2`](https://github.com/qlan-ro/mainframe/commit/0e747c29e5c69b915df5157812c3841318d74385) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Surface background work (subagents, background bash tasks, workflows) in the working indicator: the tracker registers every CLI task kind, `enrichChat` broadens the sidebar 'working' state and attaches a `backgroundActivity` payload, drain turns re-enter 'working', and a new BackgroundActivityBar chip above the composer lists live tasks.

- [#424](https://github.com/qlan-ro/mainframe/pull/424) [`280edfc`](https://github.com/qlan-ro/mainframe/commit/280edfca572c06095b89d775cf866c76a81f280f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Detect deleted CLI transcripts and unify degraded-chat recovery: a persisted `transcriptMissing` flag (new `transcript_missing` column) reconciled on history load and on the periodic scan, a typed `{ messages, transcriptMissing }` history payload, recovery routes (recreate-worktree, continue-here, continue-in-project-root), and one degraded-chat card in the thread replacing the composer worktree banner, with a unified sidebar marker.

### Patch Changes

- [#440](https://github.com/qlan-ro/mainframe/pull/440) [`7164eb1`](https://github.com/qlan-ro/mainframe/commit/7164eb161e7a0d295bf61aef8f894e9b8c4bc237) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix chat-transcript links doing nothing in the Tauri shell. The `opener:allow-open-url` capability was a bare permission string, which enables the command but grants no URL scope, so tauri-plugin-opener rejected every click. Scope it to http/https/mailto/tel plus the app schemes the markdown renderer linkifies (slack, vscode, cursor, zed, figma, linear, notion, …), and add a release-safety test that fails if the scope regresses to the bare string.

- [#439](https://github.com/qlan-ro/mainframe/pull/439) [`31746db`](https://github.com/qlan-ro/mainframe/commit/31746db8e4bcc7cd2a9188077e2ec8bcb0b87a78) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Console launch tabs use the SquareTerminal glyph (CLI console) instead of ScrollText

- [#429](https://github.com/qlan-ro/mainframe/pull/429) [`107cff9`](https://github.com/qlan-ro/mainframe/commit/107cff978b41e8ffe0ec0eeebefd0577368e047e) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix the double vertical scrollbar on chat tool cards: Bash, Read, Edit, Write, Plan, Search, Skill, and Schedule cards no longer nest their own `overflow-y-auto` region inside the thread viewport, so only the thread scrolls vertically while wide code and terminal lines still scroll horizontally.

- [#435](https://github.com/qlan-ro/mainframe/pull/435) [`2b65fc4`](https://github.com/qlan-ro/mainframe/commit/2b65fc440997fb91bcc901e45734e185ac2a4151) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Reflect a new session's worktree and branch choice before the first message is sent.

  A new-session draft has no daemon chat yet, so the titlebar branch chip, worktree popover, and file tree used to fall back to the project root while you composed — hiding the branch you picked. The active identity now resolves from the seeded draft config, so those surfaces show the chosen branch and worktree pre-send, and the choice carries into chat creation on first send: an existing worktree attaches with the new chat, and a new worktree is created before the CLI spawns.

- [#420](https://github.com/qlan-ro/mainframe/pull/420) [`8c3c4b1`](https://github.com/qlan-ro/mainframe/commit/8c3c4b1cd1abdc012eaebfa41ad56180d3a9d56f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix the editor jumping to the top when an open file is refreshed after an external change: applyValueUpdate now dispatches a minimal diff instead of replacing the whole document, so CodeMirror's scroll anchoring and selection mapping survive the reload.

- [#423](https://github.com/qlan-ro/mainframe/pull/423) [`9c724e6`](https://github.com/qlan-ro/mainframe/commit/9c724e6d3a87433b5e59ccab2b7064dde602772b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix the context meter over-reporting (stuck near 100%): persist the CLI-reported context totals on the chat row and prefer them over the catalog-window estimate; resolve probed model windows via each entry's own resolvedModel; stop subagent, synthetic zero-usage, and cumulative result usage from corrupting the stored context size.

- [#436](https://github.com/qlan-ro/mainframe/pull/436) [`a5afda5`](https://github.com/qlan-ro/mainframe/commit/a5afda52bf5d0951f3efb7e19e1f7f4c8307b77f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix the preview and external-file surfaces: out-of-project chat file paths now open read-only instead of erroring, reopened external files stay read-only, and the Tauri preview child-webview no longer races or leaks orphans on rapid create/destroy or device-toggle remounts.

- [#421](https://github.com/qlan-ro/mainframe/pull/421) [`b1e1798`](https://github.com/qlan-ro/mainframe/commit/b1e179861f28e988a5a666252534c5110de88392) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix the empty preview surface after starting a New Session: the first send now selects the newly created session automatically, so a running preview on the same project/branch re-attaches without a manual sidebar click.

- [#438](https://github.com/qlan-ro/mainframe/pull/438) [`761367d`](https://github.com/qlan-ro/mainframe/commit/761367db526cc999dd8488ad24148ebe7a073bff) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix dark-theme scrollbars: declare color-scheme and repair the mf-thin-scrollbar styling so surfaces no longer paint a white native track.

- [#434](https://github.com/qlan-ro/mainframe/pull/434) [`f6b4b36`](https://github.com/qlan-ro/mainframe/commit/f6b4b36d2a330b8da39dd27acc1f5894b1005613) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Surface a Stop in the toolbar for any running launch config, even one started outside the toolbar.

- [#437](https://github.com/qlan-ro/mainframe/pull/437) [`ec7cca7`](https://github.com/qlan-ro/mainframe/commit/ec7cca73c60c238cec57f5e1606377a21751314b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Refetch todos when the Tasks modal or quick-add opens so it shows current data instead of boot-time statuses.

- [#428](https://github.com/qlan-ro/mainframe/pull/428) [`7127094`](https://github.com/qlan-ro/mainframe/commit/7127094834d0d13a3920ccaf8fa9cac4de0018ee) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Batch of chat and editor fixes: make console log output selectable, keep the thinking indicator inline after the last message, allow expanding in-progress bash tool cards, prefill the composer when running a todo in a session, and add an agent-annotation comment gutter to the diff viewer.

- [#422](https://github.com/qlan-ro/mainframe/pull/422) [`db6a25d`](https://github.com/qlan-ro/mainframe/commit/db6a25d4f1725447842b5ad35df152d6854caeda) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix the worktree chip icons staying stale after joining or creating a worktree: the composer config mirror now adopts chat updates that change only worktreePath/branchName, and the shell identity (titlebar branch chip, chat header, branch popover) re-derives custom from the remoteId-keyed thread entry so sessions created in the current app run update too.

- [#433](https://github.com/qlan-ro/mainframe/pull/433) [`f2fa02c`](https://github.com/qlan-ro/mainframe/commit/f2fa02c9312719951eef2f2a7384deb1476f98ef) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Keep live file-watching reliable and stop a spurious boot-time CSP error. The editor now re-subscribes its file watches on every WebSocket reconnect and the daemon re-arms watchers after inode-replacing (atomic) saves, so external edits keep reaching the open editor and the disk-conflict banner now also shows for markdown files. The client no longer opens a doomed `ws://127.0.0.1:0` connection before the daemon target is seeded.

- Updated dependencies [[`b717a3f`](https://github.com/qlan-ro/mainframe/commit/b717a3fe7313ec68efff25cdf6b1fe5c7eca9d52), [`0e747c2`](https://github.com/qlan-ro/mainframe/commit/0e747c29e5c69b915df5157812c3841318d74385), [`08c03b1`](https://github.com/qlan-ro/mainframe/commit/08c03b1686ed860c340629975b9bdcd7d324c9aa), [`280edfc`](https://github.com/qlan-ro/mainframe/commit/280edfca572c06095b89d775cf866c76a81f280f), [`9c724e6`](https://github.com/qlan-ro/mainframe/commit/9c724e6d3a87433b5e59ccab2b7064dde602772b), [`a5afda5`](https://github.com/qlan-ro/mainframe/commit/a5afda52bf5d0951f3efb7e19e1f7f4c8307b77f)]:
  - @qlan-ro/mainframe-types@2.0.0-rc.4


## 2.0.0-rc.3


### Patch Changes

- Updated dependencies [[`f3754e6`](https://github.com/qlan-ro/mainframe/commit/f3754e69e123930d4ec78604f6332632e81117f0)]:
  - @qlan-ro/mainframe-core@2.0.0-rc.3
  - @qlan-ro/mainframe-types@2.0.0-rc.3


### Patch Changes

- [#411](https://github.com/qlan-ro/mainframe/pull/411) [`f3754e6`](https://github.com/qlan-ro/mainframe/commit/f3754e69e123930d4ec78604f6332632e81117f0) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix packaged Tauri daemon launch defaults so clean app launches use port 31415 and the default Mainframe data directory unless explicitly overridden.

- [#412](https://github.com/qlan-ro/mainframe/pull/412) [`704799b`](https://github.com/qlan-ro/mainframe/commit/704799b92dcd3341b729e3e6e06d761314af2312) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix the preview capture toolbar in the Tauri app. Inspect-element and region-capture never worked: the preview child webview loads a remote origin, so Tauri's ACL silently denied every callback it invoked (picker results, navigation tracking, external-link opening). Those four callbacks now live in an inlined `preview-bridge` plugin granted to `preview-*` webviews via a remote capability. Screenshot annotation showed a blank preview in packaged builds: the production CSP blocked `data:` images, hiding the freeze-frame backdrop and capture thumbnails — `img-src` now allows `data:`. The annotation dialog also rendered _behind_ the live preview: a recreated webview is shown by default, but the visibility hook's dedup cache still held the old webview's state and suppressed the `setVisible(false)` that hides it — so the native webview composited over the annotation UI until a reload. The cache now resets whenever the webview is recreated.

  The capture toolbar's inspect/region/screenshot state is also cleaned up: inspect and region are now mutually exclusive toggles (selecting one cancels the other, clicking the active one turns it off, and a completed pick clears it), and the Restart glyph no longer duplicates the URL-bar reload icon. "Open in browser" now opens the current preview URL in the OS browser instead of silently re-navigating the embedded webview, and "Clear cache" clears the webview's Cache-API/storage entries and reloads instead of doing a plain navigate. The toggle-off teardown and "Clear cache" are implemented on both hosts (Tauri and Electron); on Electron, Clear cache also reloads bypassing the HTTP cache. Separately, an empty Run surface now keeps its split/close controls instead of hiding them behind the picker.

- Updated dependencies [[`1e376ba`](https://github.com/qlan-ro/mainframe/commit/1e376babf480d38b43d723cfbe32c18b78c226b3), [`704799b`](https://github.com/qlan-ro/mainframe/commit/704799b92dcd3341b729e3e6e06d761314af2312), [`48218b7`](https://github.com/qlan-ro/mainframe/commit/48218b7e4654ad592ad361b0c5c67fe27e57cf7f)]:
  - @qlan-ro/mainframe-ui@2.0.0-rc.3


### Patch Changes

- [#411](https://github.com/qlan-ro/mainframe/pull/411) [`f3754e6`](https://github.com/qlan-ro/mainframe/commit/f3754e69e123930d4ec78604f6332632e81117f0) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix the packaged Tauri app hanging on "waiting for daemon". The daemon's CORS
  allowlist only accepted `http(s)://localhost|127.0.0.1` origins, so it never
  returned `Access-Control-Allow-Origin` for the packaged Tauri webview, whose
  page is served from the `tauri://localhost` custom scheme (`http://tauri.localhost`
  on Windows). WKWebView then blocked every daemon response as a CORS error and the
  renderer's `/health` poll could never succeed — even though the daemon was healthy.
  The allowlist now includes the Tauri webview origins.
- Updated dependencies []:
  - @qlan-ro/mainframe-types@2.0.0-rc.3


### Patch Changes

- [#418](https://github.com/qlan-ro/mainframe/pull/418) [`1e376ba`](https://github.com/qlan-ro/mainframe/commit/1e376babf480d38b43d723cfbe32c18b78c226b3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Always show the branch chip in the titlebar, for main-repo sessions too.

  The toolbar branch chip used to render only for worktree sessions, because it derived its label from the persisted `chat.branchName`, which is set only when a session runs in a worktree. It now reads the live current branch from git on mount, so a session on the shared main repo shows and can switch its branch as well. Matching the Workspace Surfaces artboard, a worktree session gets an accent-tinted chip with a fork glyph and a "WT" badge, while a main-repo session stays neutral; the tooltip names which.

- [#412](https://github.com/qlan-ro/mainframe/pull/412) [`704799b`](https://github.com/qlan-ro/mainframe/commit/704799b92dcd3341b729e3e6e06d761314af2312) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix the preview capture toolbar in the Tauri app. Inspect-element and region-capture never worked: the preview child webview loads a remote origin, so Tauri's ACL silently denied every callback it invoked (picker results, navigation tracking, external-link opening). Those four callbacks now live in an inlined `preview-bridge` plugin granted to `preview-*` webviews via a remote capability. Screenshot annotation showed a blank preview in packaged builds: the production CSP blocked `data:` images, hiding the freeze-frame backdrop and capture thumbnails — `img-src` now allows `data:`. The annotation dialog also rendered _behind_ the live preview: a recreated webview is shown by default, but the visibility hook's dedup cache still held the old webview's state and suppressed the `setVisible(false)` that hides it — so the native webview composited over the annotation UI until a reload. The cache now resets whenever the webview is recreated.

  The capture toolbar's inspect/region/screenshot state is also cleaned up: inspect and region are now mutually exclusive toggles (selecting one cancels the other, clicking the active one turns it off, and a completed pick clears it), and the Restart glyph no longer duplicates the URL-bar reload icon. "Open in browser" now opens the current preview URL in the OS browser instead of silently re-navigating the embedded webview, and "Clear cache" clears the webview's Cache-API/storage entries and reloads instead of doing a plain navigate. The toggle-off teardown and "Clear cache" are implemented on both hosts (Tauri and Electron); on Electron, Clear cache also reloads bypassing the HTTP cache. Separately, an empty Run surface now keeps its split/close controls instead of hiding them behind the picker.

- [#416](https://github.com/qlan-ro/mainframe/pull/416) [`48218b7`](https://github.com/qlan-ro/mainframe/commit/48218b7e4654ad592ad361b0c5c67fe27e57cf7f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Replace session status dots with provider logos and keep unread attention state independent of notification preferences.

  Session rows now show provider-specific logos, use full-color/animated states for working and waiting sessions, and keep unread styling keyed to both stable thread ids and daemon chat ids. Pending permissions, waiting sessions, and completed/error lifecycle updates now mark background sessions unread even when OS notifications are disabled. Read session titles use normal foreground styling, while unread titles use a heavier weight.

- Updated dependencies []:
  - @qlan-ro/mainframe-types@2.0.0-rc.3


## 2.0.0-rc.2


### Patch Changes

- Updated dependencies [[`f3e63b6`](https://github.com/qlan-ro/mainframe/commit/f3e63b6e3151b2dcd76b0ed737a1e3734677369f)]:
  - @qlan-ro/mainframe-core@2.0.0-rc.2
  - @qlan-ro/mainframe-types@2.0.0-rc.2


### Patch Changes

- Updated dependencies []:
  - @qlan-ro/mainframe-ui@2.0.0-rc.2


### Minor Changes

- [#408](https://github.com/qlan-ro/mainframe/pull/408) [`f3e63b6`](https://github.com/qlan-ro/mainframe/commit/f3e63b6e3151b2dcd76b0ed737a1e3734677369f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Surface the daemon version. `mainframe --version` (also `-v` / `version`) prints
  the installed binary's version, `mainframe status` shows the **running** daemon's
  version, and `GET /health` now returns a `version` field. The version is inlined
  into the bundle at build time (esbuild `define`), with a `package.json` fallback
  for dev and unbundled runs.

### Patch Changes

- Updated dependencies []:
  - @qlan-ro/mainframe-types@2.0.0-rc.2


### Patch Changes

- Updated dependencies []:
  - @qlan-ro/mainframe-types@2.0.0-rc.2


## 2.0.0-rc.1


### Patch Changes

- Updated dependencies [[`9ca92ef`](https://github.com/qlan-ro/mainframe/commit/9ca92ef6fa1823f3466a9402c05152c60541b10f), [`9ca92ef`](https://github.com/qlan-ro/mainframe/commit/9ca92ef6fa1823f3466a9402c05152c60541b10f)]:
  - @qlan-ro/mainframe-core@2.0.0-rc.1
  - @qlan-ro/mainframe-types@2.0.0-rc.1


### Patch Changes

- Updated dependencies [[`46ff525`](https://github.com/qlan-ro/mainframe/commit/46ff52532fd86a2fcccd982d51935dd9fdd8778d), [`46ff525`](https://github.com/qlan-ro/mainframe/commit/46ff52532fd86a2fcccd982d51935dd9fdd8778d), [`46ff525`](https://github.com/qlan-ro/mainframe/commit/46ff52532fd86a2fcccd982d51935dd9fdd8778d)]:
  - @qlan-ro/mainframe-ui@2.0.0-rc.1


### Minor Changes

- [#405](https://github.com/qlan-ro/mainframe/pull/405) [`9ca92ef`](https://github.com/qlan-ro/mainframe/commit/9ca92ef6fa1823f3466a9402c05152c60541b10f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Rename the daemon CLI to `mainframe` and add a `mainframe update` command.

  The standalone binary is now `mainframe` (the old `mainframe-daemon` name still
  ships as an alias, so existing systemd units keep working). `mainframe update`
  upgrades a standalone install in place: it downloads the matching release tarball
  for the host platform and unpacks it over `~/.mainframe/bin`. Supports
  `--pre` (include pre-releases), `--version <tag>`, and `--dir <path>`; the daemon
  keeps serving until you restart it.

### Patch Changes

- [#405](https://github.com/qlan-ro/mainframe/pull/405) [`9ca92ef`](https://github.com/qlan-ro/mainframe/commit/9ca92ef6fa1823f3466a9402c05152c60541b10f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix the standalone daemon tarball (the `linux`/`darwin` release artifacts installed
  via `scripts/install.sh`) so it ships a complete `node_modules` sibling to
  `daemon.cjs`. Previously `build-standalone.sh` only copied better-sqlite3's raw
  `.node` binary, so the bundled daemon's `require('better-sqlite3')` (and the LSP
  servers + ripgrep) could not resolve and the daemon failed to start with
  `Cannot find module 'better-sqlite3'`. The standalone build now uses the same
  dependency collector as the Tauri sidecar bundler.
- Updated dependencies []:
  - @qlan-ro/mainframe-types@2.0.0-rc.1


### Patch Changes

- [#404](https://github.com/qlan-ro/mainframe/pull/404) [`46ff525`](https://github.com/qlan-ro/mainframe/commit/46ff52532fd86a2fcccd982d51935dd9fdd8778d) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix archiving the active session dumping you on the empty new-session screen.

  assistant-ui's remote thread list calls `switchToNewThread()` off the archived
  thread _before_ marking it archived, so `mainThreadId` becomes a fresh
  `__LOCALID_*` draft and the existing archived-active fallback (which keyed on the
  active thread still being archived) never fired. The session router now remembers
  the last real (non-draft) thread and, when an archive bumps you onto an empty
  draft, redirects to a fallback session — the last-used one if still live, else
  the most-recently-updated non-archived session, respecting the active project
  filter. A deliberate "New" leaves the previous session regular, so it is not
  redirected.

- [#404](https://github.com/qlan-ro/mainframe/pull/404) [`46ff525`](https://github.com/qlan-ro/mainframe/commit/46ff52532fd86a2fcccd982d51935dd9fdd8778d) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix background sessions losing messages while another chat is open.

  A chat's live WS subscription is gated to the active thread, so a backgrounded
  chat receives no message events while dormant — the daemon still persists them,
  but the transcript stayed frozen at the pre-dormancy snapshot. On `subscribe:ack`
  the catch-up re-seed only fired for a socket reconnect or an unreconciled
  optimistic send, so simply switching back to a chat never healed the gap and the
  messages that arrived while it was backgrounded stayed invisible until a full
  reconnect.

  The controller now tracks when a live sub is torn down and treats the next
  attach as a post-dormancy reattach, re-seeding history from REST on the reattach
  ack (like a reconnect). Row-level unread notifications were unaffected — they run
  on a separate always-on session-list subscription — so this only restores the
  missed transcript content on switch-back.

- [#404](https://github.com/qlan-ro/mainframe/pull/404) [`46ff525`](https://github.com/qlan-ro/mainframe/commit/46ff52532fd86a2fcccd982d51935dd9fdd8778d) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix two session/editor UX bugs:
  - Selecting a project filter with no sessions now opens a new-session draft
    instead of stranding the previously-selected session from another project.
  - The Markdown preview is now selectable, so its prose can be copied — the
    `mf-editor-selectable` opt-in class was referenced by the editor surfaces but
    never defined in the selection whitelist.

- Updated dependencies []:
  - @qlan-ro/mainframe-types@2.0.0-rc.1


## 1.0.0


### Major Changes

- [#389](https://github.com/qlan-ro/mainframe/pull/389) [`d1dff85`](https://github.com/qlan-ro/mainframe/commit/d1dff8583876f611e2d9399359b7eeb685e11927) Thanks [@doruchiulan](https://github.com/doruchiulan)! - First stable release: graduate the desktop app, core, and types from 0.x to 1.0.0. This marks the Electron desktop line as stable ahead of the 2.0 Tauri major.

### Patch Changes

- Updated dependencies []:
  - @qlan-ro/mainframe-types@1.0.0


### Patch Changes

- Updated dependencies [[`d1dff85`](https://github.com/qlan-ro/mainframe/commit/d1dff8583876f611e2d9399359b7eeb685e11927)]:
  - @qlan-ro/mainframe-core@1.0.0
  - @qlan-ro/mainframe-types@1.0.0


## 0.22.2


### Patch Changes

- [#385](https://github.com/qlan-ro/mainframe/pull/385) [`193663d`](https://github.com/qlan-ro/mainframe/commit/193663df57881320dd264dccce26ae3df0f14d39) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Start the daemon before reconciling recovered Claude background tasks, and broadcast recovered tasks to connected clients once reconciliation completes.

- [#384](https://github.com/qlan-ro/mainframe/pull/384) [`6479309`](https://github.com/qlan-ro/mainframe/commit/6479309395716d1844e3ea3562148612b612d2b4) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Handle Codex app-server JSON-RPC messages that include trailing stdout bytes on the same line instead of dropping the notification as malformed.

- Updated dependencies []:
  - @qlan-ro/mainframe-types@0.22.2


### Patch Changes

- Updated dependencies [[`193663d`](https://github.com/qlan-ro/mainframe/commit/193663df57881320dd264dccce26ae3df0f14d39), [`6479309`](https://github.com/qlan-ro/mainframe/commit/6479309395716d1844e3ea3562148612b612d2b4)]:
  - @qlan-ro/mainframe-core@0.22.2
  - @qlan-ro/mainframe-types@0.22.2


## 0.22.1


### Patch Changes

- [#380](https://github.com/qlan-ro/mainframe/pull/380) [`c3136b3`](https://github.com/qlan-ro/mainframe/commit/c3136b30c423c6b0bb147bfa0555d511256c31ca) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix Codex sessions failing immediately with "Session ended unexpectedly". Non-fast turns were sending `serviceTier: 'flex'`, which models like gpt-5.5 reject with `400 Unsupported service_tier: flex`. The fast toggle now sends `serviceTier: 'fast'` only when on, and omits the field otherwise so Codex uses the account default tier. The failure reason from a failed Codex turn is now logged and surfaced in the error card instead of the generic message.

- Updated dependencies []:
  - @qlan-ro/mainframe-types@0.22.1


### Patch Changes

- Updated dependencies [[`c3136b3`](https://github.com/qlan-ro/mainframe/commit/c3136b30c423c6b0bb147bfa0555d511256c31ca)]:
  - @qlan-ro/mainframe-core@0.22.1
  - @qlan-ro/mainframe-types@0.22.1


## 0.22.0


### Minor Changes

- [#378](https://github.com/qlan-ro/mainframe/pull/378) [`b8f7c7d`](https://github.com/qlan-ro/mainframe/commit/b8f7c7d20e5e3909cd712b7a1f829776b16401e0) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Dynamic per-model effort levels + fast/ultracode/adaptive-thinking flags (composer) and Codex personality/reasoning-summary (provider settings), driven by each adapter's advertised capabilities instead of hardcoded lists. Claude applies tuning via `apply_flag_settings` (no `--effort`, which would install a masking permission layer); Codex via `turn/start`. Per-chat knobs inherit provider defaults (null = inherit, resolved once at spawn/apply).

### Patch Changes

- Updated dependencies [[`b8f7c7d`](https://github.com/qlan-ro/mainframe/commit/b8f7c7d20e5e3909cd712b7a1f829776b16401e0)]:
  - @qlan-ro/mainframe-types@0.22.0


### Minor Changes

- [#378](https://github.com/qlan-ro/mainframe/pull/378) [`b8f7c7d`](https://github.com/qlan-ro/mainframe/commit/b8f7c7d20e5e3909cd712b7a1f829776b16401e0) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Dynamic per-model effort levels + fast/ultracode/adaptive-thinking flags (composer) and Codex personality/reasoning-summary (provider settings), driven by each adapter's advertised capabilities instead of hardcoded lists. Claude applies tuning via `apply_flag_settings` (no `--effort`, which would install a masking permission layer); Codex via `turn/start`. Per-chat knobs inherit provider defaults (null = inherit, resolved once at spawn/apply).

### Patch Changes

- Updated dependencies [[`b8f7c7d`](https://github.com/qlan-ro/mainframe/commit/b8f7c7d20e5e3909cd712b7a1f829776b16401e0)]:
  - @qlan-ro/mainframe-types@0.22.0
  - @qlan-ro/mainframe-core@0.22.0


### Minor Changes

- [#378](https://github.com/qlan-ro/mainframe/pull/378) [`b8f7c7d`](https://github.com/qlan-ro/mainframe/commit/b8f7c7d20e5e3909cd712b7a1f829776b16401e0) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Dynamic per-model effort levels + fast/ultracode/adaptive-thinking flags (composer) and Codex personality/reasoning-summary (provider settings), driven by each adapter's advertised capabilities instead of hardcoded lists. Claude applies tuning via `apply_flag_settings` (no `--effort`, which would install a masking permission layer); Codex via `turn/start`. Per-chat knobs inherit provider defaults (null = inherit, resolved once at spawn/apply).


## 0.21.0


### Minor Changes

- [#371](https://github.com/qlan-ro/mainframe/pull/371) [`2346f82`](https://github.com/qlan-ro/mainframe/commit/2346f82a4bb8cddd776b51af3186019076b52b57) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Migrate the stateless chat commands from WebSocket to REST. `chat.create`, `chat.updateConfig`, `chat.interrupt`, `chat.resume`, and the queued-message edit/cancel are now REST endpoints (`POST /api/chats`, `PATCH /api/chats/:id/config`, `POST /api/chats/:id/{interrupt,resume}`, `PATCH`/`DELETE /api/chats/:id/queue/:messageId`) returning the canonical envelope; the dead `chat.end` command is removed. The WebSocket is reserved for streaming and server-push — the 7 migrated inbound handlers and their `ClientEvent` variants are gone, so unsupported sends fail at compile time. A new `subscribe:ack` lets clients confirm a subscription is registered before resuming. `chat.created` is now a pure list-sync upsert (navigation is driven by the REST caller), and the `originClientId` attribution hack is removed. Hard cutover: the desktop client is migrated in this change; the mobile client ships the matching change in its own repo.

### Patch Changes

- [#371](https://github.com/qlan-ro/mainframe/pull/371) [`2346f82`](https://github.com/qlan-ro/mainframe/commit/2346f82a4bb8cddd776b51af3186019076b52b57) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Remove the unused `chatId` parameter from `createWorktree`. The argument was never read by the function body; callers in `config-manager` and the worktree tests are updated to the four-argument signature.

- [#371](https://github.com/qlan-ro/mainframe/pull/371) [`2346f82`](https://github.com/qlan-ro/mainframe/commit/2346f82a4bb8cddd776b51af3186019076b52b57) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Remove the unused `getPreviewUrl` export from the launch module. It had no production callers — preview URLs are derived independently by the status handler — so the function, its barrel export, and its tests are deleted.

- [#371](https://github.com/qlan-ro/mainframe/pull/371) [`2346f82`](https://github.com/qlan-ro/mainframe/commit/2346f82a4bb8cddd776b51af3186019076b52b57) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Extract PR/MR URL detection out of the Claude adapter's `events.ts` into a dedicated `pr-detection.ts` module. The regexes, command matchers, and URL parsers (`parsePrUrl`, `extractPrFromToolResult`, `isPrMutationCommand`, etc.) are a self-contained concern from event dispatch and already have their own test coverage; `events.ts` now imports them back. No behavior change.

- [#371](https://github.com/qlan-ro/mainframe/pull/371) [`2346f82`](https://github.com/qlan-ro/mainframe/commit/2346f82a4bb8cddd776b51af3186019076b52b57) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Extract the shared subagent block-flattening loop in the Claude history reconstruction into one `appendAssistantBlocks` helper. `collectAgentProgressTools` and `collectSubagentAssistantBlocks` derive their parentId/content differently but appended the tool_use/text/thinking blocks with byte-for-byte identical code; that logic now lives in one place. No behavior change.

- [#371](https://github.com/qlan-ro/mainframe/pull/371) [`2346f82`](https://github.com/qlan-ro/mainframe/commit/2346f82a4bb8cddd776b51af3186019076b52b57) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Collapse the four copy-pasted capability-guard Proxy blocks in `buildPluginContext` (db, attachments, events, ui) into a single `gated(enabled, capLabel, build)` helper. Same gating behavior — the real subsystem when its capability is declared, otherwise a Proxy whose methods throw the capability error.

- [#371](https://github.com/qlan-ro/mainframe/pull/371) [`2346f82`](https://github.com/qlan-ro/mainframe/commit/2346f82a4bb8cddd776b51af3186019076b52b57) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Copy-paste consolidation in core (behavior-preserving):
  - `PluginManager`: extract the shared router-mount + `buildPluginContext` block from `loadBuiltin` and `loadPlugin` into a private `buildPluginRuntime` helper. The two paths still differ only in how they obtain the manifest and activate function; ordering and side effects are unchanged.
  - `ChatConfigManager`: extract `requireActiveChat` (getActiveChat + throw), `detachSession` (kill spawned session + null), and `applyWorktreeUpdate` (set path/branch + db update + emit) helpers, removing the same blocks copy-pasted across `updateChatConfig`/`enableWorktree`/`attachWorktree`/`disableWorktree`.
  - `ClaudeSession`: extract a `buildControlRequest` helper that owns the control_request envelope and a single `nanoid` request-id generator, replacing seven hand-rolled payloads that mixed `crypto.randomUUID` and `nanoid`.
  - Routes: add `resolveReadablePath` to `path-utils` (project-validated path, falling back to `~/.claude/`) and use it from the project-files and session-file read handlers, which previously inlined the identical dual-resolution.

- [#371](https://github.com/qlan-ro/mainframe/pull/371) [`2346f82`](https://github.com/qlan-ro/mainframe/commit/2346f82a4bb8cddd776b51af3186019076b52b57) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Decompose the Claude adapter's `events.ts` (618 lines) by lifting the two largest stream-event handlers into their own modules: `assistant-event.ts` (`handleAssistantEvent` + the V2 task accumulator) and `user-event.ts` (`handleUserEvent` + subagent-child handling + skill-injection parsing). `events.ts` keeps stream framing, the small system/control/result handlers, and the `handleEvent` dispatch, dropping to 233 lines. No behavior change; the externally imported `handleStdout`/`handleStderr`/`handleControlResponseEvent` stay in `events.ts`.

- [#371](https://github.com/qlan-ro/mainframe/pull/371) [`2346f82`](https://github.com/qlan-ro/mainframe/commit/2346f82a4bb8cddd776b51af3186019076b52b57) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Core hygiene pass (behavior-preserving):
  - Codex plan-mode handler: drop the four `as unknown as { ... }` casts of `ctx.active.session` and use the typed `AdapterSession` directly, matching the castless Claude sibling.
  - `AttachmentStore.deleteChat`: log the swallowed error instead of discarding it silently (a failure there means an invalid chatId segment, not a missing dir).
  - `git-write` route: narrow the two `catch (err: any)` handlers to `unknown` and extract the message via the codebase's standard `err instanceof Error ? err.message : String(err)` guard.

- [#371](https://github.com/qlan-ro/mainframe/pull/371) [`2346f82`](https://github.com/qlan-ro/mainframe/commit/2346f82a4bb8cddd776b51af3186019076b52b57) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Replace the positional parameter lists of `createHttpServer` (11 params) and `createServerManager` (10 params) with a single `HttpServerDeps` options object (`ServerManagerDeps = Omit<HttpServerDeps, 'lspManager'>`). Call sites now name what they pass instead of relying on argument order. Behavior unchanged.

- [#371](https://github.com/qlan-ro/mainframe/pull/371) [`2346f82`](https://github.com/qlan-ro/mainframe/commit/2346f82a4bb8cddd776b51af3186019076b52b57) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Close two issues from external review: validate the `attachmentId` path segment in `AttachmentStore.get` (a decoded `..%2F` could otherwise read another chat's attachments), and fix `isWithinBase` for a filesystem-root base so it no longer appends a double separator (a project rooted at `/` was wrongly rejected).

- [#371](https://github.com/qlan-ro/mainframe/pull/371) [`2346f82`](https://github.com/qlan-ro/mainframe/commit/2346f82a4bb8cddd776b51af3186019076b52b57) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Deep-review follow-up fixes for the tech-debt PR:
  - **Security (core):** the content-search JS fallback (used when ripgrep is unavailable) now re-resolves every enumerated file through `realpath` + project-boundary containment before reading it. Previously an in-repo symlink returned by `git ls-files` could escape the project and surface out-of-project file contents in search results.
  - **Regression (core):** todo attachment uploads accept zero-byte files again. WS10 tightened the schema to `data: z.string().min(1)`, which 400'd a legitimate empty file; relaxed to `z.string()` (length is carried by `sizeBytes`).
  - **Types:** add `ApiResponseEmpty` (`ApiOkEmpty | ApiErr`) for state-only routes that reply via `okEmpty`, and use it for the git stage/unstage/push desktop clients instead of `ApiResponse<never>`.
  - **Hygiene (core):** remove the dead, unreferenced `isGitRepo` helper from `workspace/worktree.ts`.

- [#371](https://github.com/qlan-ro/mainframe/pull/371) [`2346f82`](https://github.com/qlan-ro/mainframe/commit/2346f82a4bb8cddd776b51af3186019076b52b57) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Address thermo-nuclear review of the tech-debt branch: remove the dangling `removeWithChats` test references left after the cascade collapse (a vacuous, type-erroring assertion); delete the now-unreachable `else` branch in the git diff handler (the Zod `source` enum already rejects non-git sources); route the git/tunnel handlers through the shared `validate()` helper instead of hand-rolling identical Zod error formatting; align the todos attachment 400 with the plugin's local convention; and import `ExecutionMode` at the top of the Claude session module instead of inline.

- [#371](https://github.com/qlan-ro/mainframe/pull/371) [`2346f82`](https://github.com/qlan-ro/mainframe/commit/2346f82a4bb8cddd776b51af3186019076b52b57) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Close path-traversal, command-name and shell-interpolation seams. Fix a prefix-boundary bug in `resolveAndValidatePath` (a sibling dir sharing the base name prefix was admitted), consolidate the three divergent within-base checks onto one predicate, validate the `chatId` path segment in `AttachmentStore`, constrain the WS `command.name` to the identifier charset, and stop interpolating the probed command into the LSP `command -v` shell call.

- [#371](https://github.com/qlan-ro/mainframe/pull/371) [`2346f82`](https://github.com/qlan-ro/mainframe/commit/2346f82a4bb8cddd776b51af3186019076b52b57) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Validate 7 previously-unguarded endpoints with Zod schemas (WS10): PATCH /chats/:id/title, PUT /projects/:id/files, POST/DELETE tunnel, POST /todos/:id/attachments, GET/DELETE adapters agents and skills, GET /projects/:id/git/diff.

- [#371](https://github.com/qlan-ro/mainframe/pull/371) [`2346f82`](https://github.com/qlan-ro/mainframe/commit/2346f82a4bb8cddd776b51af3186019076b52b57) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Collapse project deletion into one transactional cascade. `remove(id)` now detaches child projects (`parent_project_id` → NULL), deletes child chats, and deletes the project atomically in a single transaction, replacing the bare `remove`/`removeWithChats` pair that could orphan chats or fail under `foreign_keys = ON`. Also prune the background-task tracker's per-chat maps when a chat ends, is archived, or its project is removed, fixing an unbounded memory leak.

- [#371](https://github.com/qlan-ro/mainframe/pull/371) [`2346f82`](https://github.com/qlan-ro/mainframe/commit/2346f82a4bb8cddd776b51af3186019076b52b57) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Log or annotate previously-silent catch blocks (WS9 tech-debt sweep).

- [#371](https://github.com/qlan-ro/mainframe/pull/371) [`2346f82`](https://github.com/qlan-ro/mainframe/commit/2346f82a4bb8cddd776b51af3186019076b52b57) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix `_TaskProgress` accumulation in `groupToolCallParts`. Adapters mark the V2 task tools (`TaskCreate`/`TaskUpdate`) as both `hidden` (never a raw tool card) and `progress` (surfaced as a single `_TaskProgress` entry), but grouping checked hidden-suppression before progress-collection in the main loop and the reverse in the explore look-ahead. The result was that progress tools were dropped outright in the main loop and surfaced only when wedged between explore tools — position-dependent. Progress now takes precedence over hidden in both paths, so `_TaskProgress` is emitted consistently regardless of position. Test fixtures now mirror the real adapter categories so this can't regress.

- [#371](https://github.com/qlan-ro/mainframe/pull/371) [`2346f82`](https://github.com/qlan-ro/mainframe/commit/2346f82a4bb8cddd776b51af3186019076b52b57) Thanks [@doruchiulan](https://github.com/doruchiulan)! - refactor(core): replace grouping sentinel round-trip with passthrough entry (WS14b)

  `applyToolGrouping` flattened DisplayContent into a parallel PartEntry model that
  only modeled text and tool-calls, smuggling every other content kind
  (thinking/image/skill_loaded/…) through grouping as a magic `\0ng:N` text string
  indexed into a side array, then decoding it back in two places via a regex.

  Replaces that with a first-class `{ type: 'passthrough'; content }` PartEntry
  variant: non-groupable content rides through grouping carrying its own data and
  parentToolUseId, and decodes by returning `part.content` directly. Removes the
  `nonGroupable` side array, the `\0ng:` encoding, and `NG_SENTINEL_RE`.

  Pure refactor — output is byte-identical, guarded by the WS14b characterization
  suite (positional interleaving, run-breaking, \_TaskProgress splice, task_group
  nesting, [#184](https://github.com/qlan-ro/mainframe/issues/184) agentId). Core tests 1627 pass.

- [#371](https://github.com/qlan-ro/mainframe/pull/371) [`2346f82`](https://github.com/qlan-ro/mainframe/commit/2346f82a4bb8cddd776b51af3186019076b52b57) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Represent grouped tool/task content as first-class typed `DisplayContent`/`PartEntry` variants (`tool_group`, `task_group`, `task_progress`) instead of sentinel tool-calls matched by name. `convertGroupedPartsToDisplay` is now an exhaustive typed switch with no `_ToolGroup`/`_TaskGroup`/`_TaskProgress` string-matching. Internal refactor with no behavioral change (scattered task-progress accumulation and dedup preserved).

- [#371](https://github.com/qlan-ro/mainframe/pull/371) [`2346f82`](https://github.com/qlan-ro/mainframe/commit/2346f82a4bb8cddd776b51af3186019076b52b57) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Normalize the daemon HTTP API to a single response envelope. Every route now returns `{ success: true, data }` (or `{ success: true }` for state-only mutations) and `{ success: false, error }` on failure, replacing the previous mix of bare objects, bare arrays, and ad-hoc `{ tasks }` / `{ ok: true }` / `{ reason }` shapes. Git read endpoints keep their not-a-git-repo "soft errors" as successful empty payloads so the existing empty-state UX is unchanged. Desktop API consumers unwrap the envelope; the mobile client already tolerates both shapes. Internal-only change with no user-facing behavior difference.

- [#371](https://github.com/qlan-ro/mainframe/pull/371) [`2346f82`](https://github.com/qlan-ro/mainframe/commit/2346f82a4bb8cddd776b51af3186019076b52b57) Thanks [@doruchiulan](https://github.com/doruchiulan)! - refactor(core): consolidate git layer - shared parsers, single base-branch detection, async worktree exec (WS5)

  The git route layer duplicated parsing and base-branch logic, and the worktree
  helper talked to git three different ways including blocking sync I/O on the
  daemon event loop.
  - Extract byte-identical `isNotGitRepo`, `parseDiffNameStatus`, `parseStatusLines`
    and the porcelain bucket parser (typo `parsePortcelainStatus` fixed to
    `parseStatusBuckets`) into one shared `git/git-parse.ts`, with direct unit tests.
  - Replace the three copies of the `['main','master']` merge-base loop with a single
    `GitService.detectBaseBranch()`; routes consume it. Response shapes unchanged.
  - Migrate `workspace/worktree.ts` off `execFileSync`/`mkdirSync` and its private
    `promisify(execFile)` onto the canonical async `execGit` + `fs/promises`;
    `createWorktree` and `getWorktrees` no longer block the event loop. Callers in
    `config-manager.ts` await accordingly.
  - Remove the dead, unexported `isGitRepo` helper (zero callers).

  Pure refactor; behavior preserved. Full build green, core tests 1611 pass.

- Updated dependencies [[`2346f82`](https://github.com/qlan-ro/mainframe/commit/2346f82a4bb8cddd776b51af3186019076b52b57), [`2346f82`](https://github.com/qlan-ro/mainframe/commit/2346f82a4bb8cddd776b51af3186019076b52b57), [`2346f82`](https://github.com/qlan-ro/mainframe/commit/2346f82a4bb8cddd776b51af3186019076b52b57), [`2346f82`](https://github.com/qlan-ro/mainframe/commit/2346f82a4bb8cddd776b51af3186019076b52b57), [`2346f82`](https://github.com/qlan-ro/mainframe/commit/2346f82a4bb8cddd776b51af3186019076b52b57)]:
  - @qlan-ro/mainframe-types@0.21.0


### Minor Changes

- [#371](https://github.com/qlan-ro/mainframe/pull/371) [`2346f82`](https://github.com/qlan-ro/mainframe/commit/2346f82a4bb8cddd776b51af3186019076b52b57) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Migrate the stateless chat commands from WebSocket to REST. `chat.create`, `chat.updateConfig`, `chat.interrupt`, `chat.resume`, and the queued-message edit/cancel are now REST endpoints (`POST /api/chats`, `PATCH /api/chats/:id/config`, `POST /api/chats/:id/{interrupt,resume}`, `PATCH`/`DELETE /api/chats/:id/queue/:messageId`) returning the canonical envelope; the dead `chat.end` command is removed. The WebSocket is reserved for streaming and server-push — the 7 migrated inbound handlers and their `ClientEvent` variants are gone, so unsupported sends fail at compile time. A new `subscribe:ack` lets clients confirm a subscription is registered before resuming. `chat.created` is now a pure list-sync upsert (navigation is driven by the REST caller), and the `originClientId` attribution hack is removed. Hard cutover: the desktop client is migrated in this change; the mobile client ships the matching change in its own repo.

### Patch Changes

- [#371](https://github.com/qlan-ro/mainframe/pull/371) [`2346f82`](https://github.com/qlan-ro/mainframe/commit/2346f82a4bb8cddd776b51af3186019076b52b57) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Deep-review follow-up fixes for the tech-debt PR:
  - **Security (core):** the content-search JS fallback (used when ripgrep is unavailable) now re-resolves every enumerated file through `realpath` + project-boundary containment before reading it. Previously an in-repo symlink returned by `git ls-files` could escape the project and surface out-of-project file contents in search results.
  - **Regression (core):** todo attachment uploads accept zero-byte files again. WS10 tightened the schema to `data: z.string().min(1)`, which 400'd a legitimate empty file; relaxed to `z.string()` (length is carried by `sizeBytes`).
  - **Types:** add `ApiResponseEmpty` (`ApiOkEmpty | ApiErr`) for state-only routes that reply via `okEmpty`, and use it for the git stage/unstage/push desktop clients instead of `ApiResponse<never>`.
  - **Hygiene (core):** remove the dead, unreferenced `isGitRepo` helper from `workspace/worktree.ts`.

- [#371](https://github.com/qlan-ro/mainframe/pull/371) [`2346f82`](https://github.com/qlan-ro/mainframe/commit/2346f82a4bb8cddd776b51af3186019076b52b57) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add stable scoped data-testids to notification toggles, skill editor save button, and capture annotation popover elements (WS12).

- [#371](https://github.com/qlan-ro/mainframe/pull/371) [`2346f82`](https://github.com/qlan-ro/mainframe/commit/2346f82a4bb8cddd776b51af3186019076b52b57) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Factor the four byte-identical leaf variants shared by `MessageContent` and `DisplayContent` into a single `LeafContent` type so the transcript and display unions stay in lockstep. Tighten `DisplayContent.permission_request.request` from `unknown` to `ControlRequest`, removing the downstream `as never` casts the erased type forced. Reuse `ToolCallResult` for the tool-card structured-result guard instead of a duplicated local type.

- [#371](https://github.com/qlan-ro/mainframe/pull/371) [`2346f82`](https://github.com/qlan-ro/mainframe/commit/2346f82a4bb8cddd776b51af3186019076b52b57) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Log or annotate previously-silent catch blocks (WS9 tech-debt sweep).

- [#371](https://github.com/qlan-ro/mainframe/pull/371) [`2346f82`](https://github.com/qlan-ro/mainframe/commit/2346f82a4bb8cddd776b51af3186019076b52b57) Thanks [@doruchiulan](https://github.com/doruchiulan)! - refactor(desktop): carry error message directly instead of sentinel round-trip (WS14a)

  The renderer destroyed an `error` block's message into an opaque frozen text
  sentinel (`\0__MF_ERROR__`) at conversion, then string-compared that sentinel at
  render time and re-scanned every message via `getExternalStoreMessages` to recover
  the message it had already discarded. Now `convert-message` carries `block.message`
  directly in the text part, and `MainframeText` identifies an error part by checking
  the current message's own blocks (no cross-message scan, no magic string). Removes
  `ERROR_PLACEHOLDER` and `findErrorMessage`. The `permission_request` placeholder is
  left for the broader WS14b/c grouping refactor. No behavior change.

- [#371](https://github.com/qlan-ro/mainframe/pull/371) [`2346f82`](https://github.com/qlan-ro/mainframe/commit/2346f82a4bb8cddd776b51af3186019076b52b57) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix a WS14c rendering regression: explore-tool groups and progress feeds run by a subagent are nested as first-class `tool_group`/`task_progress` blocks inside `task_group.calls`, but `convertMessage`'s task-group child mapper dropped them (returned `null`), so a subagent's file reads/greps and progress vanished from the Task card. The mapper now re-encodes nested `tool_group`/`task_progress` as `_ToolGroup`/`_TaskProgress` tool children — matching the top-level encoding that `TaskGroupCard` already renders and summarizes — restoring the pre-WS14c behavior.

- [#371](https://github.com/qlan-ro/mainframe/pull/371) [`2346f82`](https://github.com/qlan-ro/mainframe/commit/2346f82a4bb8cddd776b51af3186019076b52b57) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Represent grouped tool/task content as first-class typed `DisplayContent`/`PartEntry` variants (`tool_group`, `task_group`, `task_progress`) instead of sentinel tool-calls matched by name. `convertGroupedPartsToDisplay` is now an exhaustive typed switch with no `_ToolGroup`/`_TaskGroup`/`_TaskProgress` string-matching. Internal refactor with no behavioral change (scattered task-progress accumulation and dedup preserved).

- [#371](https://github.com/qlan-ro/mainframe/pull/371) [`2346f82`](https://github.com/qlan-ro/mainframe/commit/2346f82a4bb8cddd776b51af3186019076b52b57) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Normalize the daemon HTTP API to a single response envelope. Every route now returns `{ success: true, data }` (or `{ success: true }` for state-only mutations) and `{ success: false, error }` on failure, replacing the previous mix of bare objects, bare arrays, and ad-hoc `{ tasks }` / `{ ok: true }` / `{ reason }` shapes. Git read endpoints keep their not-a-git-repo "soft errors" as successful empty payloads so the existing empty-state UX is unchanged. Desktop API consumers unwrap the envelope; the mobile client already tolerates both shapes. Internal-only change with no user-facing behavior difference.

- Updated dependencies [[`2346f82`](https://github.com/qlan-ro/mainframe/commit/2346f82a4bb8cddd776b51af3186019076b52b57), [`2346f82`](https://github.com/qlan-ro/mainframe/commit/2346f82a4bb8cddd776b51af3186019076b52b57), [`2346f82`](https://github.com/qlan-ro/mainframe/commit/2346f82a4bb8cddd776b51af3186019076b52b57), [`2346f82`](https://github.com/qlan-ro/mainframe/commit/2346f82a4bb8cddd776b51af3186019076b52b57), [`2346f82`](https://github.com/qlan-ro/mainframe/commit/2346f82a4bb8cddd776b51af3186019076b52b57), [`2346f82`](https://github.com/qlan-ro/mainframe/commit/2346f82a4bb8cddd776b51af3186019076b52b57), [`2346f82`](https://github.com/qlan-ro/mainframe/commit/2346f82a4bb8cddd776b51af3186019076b52b57), [`2346f82`](https://github.com/qlan-ro/mainframe/commit/2346f82a4bb8cddd776b51af3186019076b52b57), [`2346f82`](https://github.com/qlan-ro/mainframe/commit/2346f82a4bb8cddd776b51af3186019076b52b57), [`2346f82`](https://github.com/qlan-ro/mainframe/commit/2346f82a4bb8cddd776b51af3186019076b52b57), [`2346f82`](https://github.com/qlan-ro/mainframe/commit/2346f82a4bb8cddd776b51af3186019076b52b57), [`2346f82`](https://github.com/qlan-ro/mainframe/commit/2346f82a4bb8cddd776b51af3186019076b52b57), [`2346f82`](https://github.com/qlan-ro/mainframe/commit/2346f82a4bb8cddd776b51af3186019076b52b57), [`2346f82`](https://github.com/qlan-ro/mainframe/commit/2346f82a4bb8cddd776b51af3186019076b52b57), [`2346f82`](https://github.com/qlan-ro/mainframe/commit/2346f82a4bb8cddd776b51af3186019076b52b57), [`2346f82`](https://github.com/qlan-ro/mainframe/commit/2346f82a4bb8cddd776b51af3186019076b52b57), [`2346f82`](https://github.com/qlan-ro/mainframe/commit/2346f82a4bb8cddd776b51af3186019076b52b57), [`2346f82`](https://github.com/qlan-ro/mainframe/commit/2346f82a4bb8cddd776b51af3186019076b52b57), [`2346f82`](https://github.com/qlan-ro/mainframe/commit/2346f82a4bb8cddd776b51af3186019076b52b57), [`2346f82`](https://github.com/qlan-ro/mainframe/commit/2346f82a4bb8cddd776b51af3186019076b52b57), [`2346f82`](https://github.com/qlan-ro/mainframe/commit/2346f82a4bb8cddd776b51af3186019076b52b57), [`2346f82`](https://github.com/qlan-ro/mainframe/commit/2346f82a4bb8cddd776b51af3186019076b52b57), [`2346f82`](https://github.com/qlan-ro/mainframe/commit/2346f82a4bb8cddd776b51af3186019076b52b57)]:
  - @qlan-ro/mainframe-core@0.21.0
  - @qlan-ro/mainframe-types@0.21.0


### Minor Changes

- [#371](https://github.com/qlan-ro/mainframe/pull/371) [`2346f82`](https://github.com/qlan-ro/mainframe/commit/2346f82a4bb8cddd776b51af3186019076b52b57) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Migrate the stateless chat commands from WebSocket to REST. `chat.create`, `chat.updateConfig`, `chat.interrupt`, `chat.resume`, and the queued-message edit/cancel are now REST endpoints (`POST /api/chats`, `PATCH /api/chats/:id/config`, `POST /api/chats/:id/{interrupt,resume}`, `PATCH`/`DELETE /api/chats/:id/queue/:messageId`) returning the canonical envelope; the dead `chat.end` command is removed. The WebSocket is reserved for streaming and server-push — the 7 migrated inbound handlers and their `ClientEvent` variants are gone, so unsupported sends fail at compile time. A new `subscribe:ack` lets clients confirm a subscription is registered before resuming. `chat.created` is now a pure list-sync upsert (navigation is driven by the REST caller), and the `originClientId` attribution hack is removed. Hard cutover: the desktop client is migrated in this change; the mobile client ships the matching change in its own repo.

### Patch Changes

- [#371](https://github.com/qlan-ro/mainframe/pull/371) [`2346f82`](https://github.com/qlan-ro/mainframe/commit/2346f82a4bb8cddd776b51af3186019076b52b57) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Deep-review follow-up fixes for the tech-debt PR:
  - **Security (core):** the content-search JS fallback (used when ripgrep is unavailable) now re-resolves every enumerated file through `realpath` + project-boundary containment before reading it. Previously an in-repo symlink returned by `git ls-files` could escape the project and surface out-of-project file contents in search results.
  - **Regression (core):** todo attachment uploads accept zero-byte files again. WS10 tightened the schema to `data: z.string().min(1)`, which 400'd a legitimate empty file; relaxed to `z.string()` (length is carried by `sizeBytes`).
  - **Types:** add `ApiResponseEmpty` (`ApiOkEmpty | ApiErr`) for state-only routes that reply via `okEmpty`, and use it for the git stage/unstage/push desktop clients instead of `ApiResponse<never>`.
  - **Hygiene (core):** remove the dead, unreferenced `isGitRepo` helper from `workspace/worktree.ts`.

- [#371](https://github.com/qlan-ro/mainframe/pull/371) [`2346f82`](https://github.com/qlan-ro/mainframe/commit/2346f82a4bb8cddd776b51af3186019076b52b57) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Factor the four byte-identical leaf variants shared by `MessageContent` and `DisplayContent` into a single `LeafContent` type so the transcript and display unions stay in lockstep. Tighten `DisplayContent.permission_request.request` from `unknown` to `ControlRequest`, removing the downstream `as never` casts the erased type forced. Reuse `ToolCallResult` for the tool-card structured-result guard instead of a duplicated local type.

- [#371](https://github.com/qlan-ro/mainframe/pull/371) [`2346f82`](https://github.com/qlan-ro/mainframe/commit/2346f82a4bb8cddd776b51af3186019076b52b57) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Represent grouped tool/task content as first-class typed `DisplayContent`/`PartEntry` variants (`tool_group`, `task_group`, `task_progress`) instead of sentinel tool-calls matched by name. `convertGroupedPartsToDisplay` is now an exhaustive typed switch with no `_ToolGroup`/`_TaskGroup`/`_TaskProgress` string-matching. Internal refactor with no behavioral change (scattered task-progress accumulation and dedup preserved).

- [#371](https://github.com/qlan-ro/mainframe/pull/371) [`2346f82`](https://github.com/qlan-ro/mainframe/commit/2346f82a4bb8cddd776b51af3186019076b52b57) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Normalize the daemon HTTP API to a single response envelope. Every route now returns `{ success: true, data }` (or `{ success: true }` for state-only mutations) and `{ success: false, error }` on failure, replacing the previous mix of bare objects, bare arrays, and ad-hoc `{ tasks }` / `{ ok: true }` / `{ reason }` shapes. Git read endpoints keep their not-a-git-repo "soft errors" as successful empty payloads so the existing empty-state UX is unchanged. Desktop API consumers unwrap the envelope; the mobile client already tolerates both shapes. Internal-only change with no user-facing behavior difference.


## 0.20.1


### Patch Changes

- [#363](https://github.com/qlan-ro/mainframe/pull/363) [`00f722c`](https://github.com/qlan-ro/mainframe/commit/00f722c0af68286bab1cebe463a4652f5d56a2ec) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Plugin discovery now honors `MAINFRAME_DATA_DIR` — the daemon scans `<dataDir>/plugins` instead of a hardcoded `~/.mainframe/plugins`, aligning user-plugin loading with the rest of the data-dir convention (the todos builtin already used `<dataDir>/plugins`). No change in the default install, where `<dataDir>` is `~/.mainframe`.

- Updated dependencies []:
  - @qlan-ro/mainframe-types@0.20.1


### Patch Changes

- [#363](https://github.com/qlan-ro/mainframe/pull/363) [`00f722c`](https://github.com/qlan-ro/mainframe/commit/00f722c0af68286bab1cebe463a4652f5d56a2ec) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Skip the fixed 9222 Chrome DevTools port when running under e2e (`MF_E2E=1`). The harness launches Electron instances in quick succession; the fixed port collides between launches and makes suite runs flaky. Production and normal dev are unaffected (the port is still enabled when `MF_E2E` is not set).

- [#361](https://github.com/qlan-ro/mainframe/pull/361) [`bd7330a`](https://github.com/qlan-ro/mainframe/commit/bd7330a49111cbf023ac9223c885b3602ceccb20) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix the first-run tutorial highlighting the wrong elements — steps 1 and 2 now point at the add-project and new-session buttons — and stop the projects/chats stores from being clobbered when the websocket reconnects.

- Updated dependencies [[`00f722c`](https://github.com/qlan-ro/mainframe/commit/00f722c0af68286bab1cebe463a4652f5d56a2ec)]:
  - @qlan-ro/mainframe-core@0.20.1
  - @qlan-ro/mainframe-types@0.20.1


## 0.20.0


### Minor Changes

- [#357](https://github.com/qlan-ro/mainframe/pull/357) [`86ccfd9`](https://github.com/qlan-ro/mainframe/commit/86ccfd99be4d09d485748aa8320b3f4f8a90c35a) Thanks [@doruchiulan](https://github.com/doruchiulan)! - feat(bg-tasks): reconciliation, liveness sweep, and auto-kill

  Background tasks now survive daemon restarts AND suspend/resume. On startup
  the daemon walks the Claude CLI spool directory, validates each `.output`
  file against the active chat's session ID and encoded cwd, and uses `lsof`
  (write-mode FDs only) to detect live writers. While the daemon is alive a
  60s liveness sweep watches for tasks the CLI lost track of (laptop sleep,
  missed signals, event-loop stalls); a wallclock-jump heuristic detects wake
  and skips the two-strike grace window. Recovered tasks appear in the pill
  with a `↻` marker and remain killable from the UI.

  On chat archive, chat end, project removal, and direct worktree deletion,
  a new `killTasksForChat` helper runs **before** the CLI is killed so
  `stop_task` has a live target. Any survivor is signaled via
  `lsofWriters → SIGTERM/SIGKILL`. A provenance-scoped sweep limited to spool
  files under the worktree's encoded prefix catches untracked stragglers
  without touching editors, language servers, or shells with cwd in the
  worktree.

  Fixes the bug where 7h-old phantom task rows could not be cleared after
  the CLI session lost track of them — the kill route now falls back to
  OS-level termination instead of returning 503.

### Patch Changes

- [#353](https://github.com/qlan-ro/mainframe/pull/353) [`ca461cd`](https://github.com/qlan-ro/mainframe/commit/ca461cdf58c712b6d7c5a960a50f8ea4c68f436f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Send `message.queued.snapshot` on `chat.resume` so the composer banner
  reconverges on the daemon's truth whenever the client re-opens a chat.

  Previously only the (rarely-used) `subscribe` WS handler emitted this
  snapshot; `chat.resume` (which the desktop fires every time a chat view
  mounts) just added the chat to the subscription set without seeding the
  queue state. The result: a queued message that the CLI processed while
  the client was unsubscribed (because the user had switched chats) would
  stay stranded in the composer banner forever, even though the daemon
  had already pruned the ref. The bubble's `metadata.queued` flag silently
  cleared on re-entry — `useChatSession` HTTP-refetches messages from
  JSONL, which never carries that transient flag — so the user saw a
  stuck composer entry alongside a clean message bubble.

  The two WS handlers now share a private `sendQueuedSnapshot` helper.

- Updated dependencies [[`86ccfd9`](https://github.com/qlan-ro/mainframe/commit/86ccfd99be4d09d485748aa8320b3f4f8a90c35a)]:
  - @qlan-ro/mainframe-types@0.20.0


### Minor Changes

- [#357](https://github.com/qlan-ro/mainframe/pull/357) [`86ccfd9`](https://github.com/qlan-ro/mainframe/commit/86ccfd99be4d09d485748aa8320b3f4f8a90c35a) Thanks [@doruchiulan](https://github.com/doruchiulan)! - feat(bg-tasks): reconciliation, liveness sweep, and auto-kill

  Background tasks now survive daemon restarts AND suspend/resume. On startup
  the daemon walks the Claude CLI spool directory, validates each `.output`
  file against the active chat's session ID and encoded cwd, and uses `lsof`
  (write-mode FDs only) to detect live writers. While the daemon is alive a
  60s liveness sweep watches for tasks the CLI lost track of (laptop sleep,
  missed signals, event-loop stalls); a wallclock-jump heuristic detects wake
  and skips the two-strike grace window. Recovered tasks appear in the pill
  with a `↻` marker and remain killable from the UI.

  On chat archive, chat end, project removal, and direct worktree deletion,
  a new `killTasksForChat` helper runs **before** the CLI is killed so
  `stop_task` has a live target. Any survivor is signaled via
  `lsofWriters → SIGTERM/SIGKILL`. A provenance-scoped sweep limited to spool
  files under the worktree's encoded prefix catches untracked stragglers
  without touching editors, language servers, or shells with cwd in the
  worktree.

  Fixes the bug where 7h-old phantom task rows could not be cleared after
  the CLI session lost track of them — the kill route now falls back to
  OS-level termination instead of returning 503.

- [#354](https://github.com/qlan-ro/mainframe/pull/354) [`f1e8b64`](https://github.com/qlan-ro/mainframe/commit/f1e8b64a1ea81bef5f87124d6521b768c5ac3dd2) Thanks [@doruchiulan](https://github.com/doruchiulan)! - fix: handle width-overflow across chat/status/panel/title-bar rows

  Adds two shared UI primitives, `<ScrollRow>` (horizontal scroll with
  fading-edge masks + focusin auto-scroll, LTR-only) and `<TruncatedLabel>`
  (truncate + min-w-0 + opt-in native title + forwardRef for Radix
  TooltipTrigger asChild), and refactors PR badges, the chat session bar,
  status bar, selector breadcrumb, tag filter row, context section title,
  project group names, task card header, schedule pill, context file
  items, the title bar, the skills panel, and the flat session row
  actions column to use them.

  Title bar layout was rewritten to a `[1fr_auto_1fr]` grid so the project
  name, centered search box, and launch picker can each truncate
  independently without overlapping at narrow widths.

  FlatSessionRow's time column was collapsed to one line and the hover
  actions now overlay absolutely so the actions slot doesn't reserve
  width when not hovered.

  Composer bottom row now wraps so Send/Stop stays inside the card at
  narrow widths. The deeper popover-portal port (so dropdown menus can
  live inside a `ScrollRow` without clipping) is still tracked as a
  follow-up.

  Fixes [#182](https://github.com/qlan-ro/mainframe/issues/182).

### Patch Changes

- Updated dependencies [[`86ccfd9`](https://github.com/qlan-ro/mainframe/commit/86ccfd99be4d09d485748aa8320b3f4f8a90c35a), [`ca461cd`](https://github.com/qlan-ro/mainframe/commit/ca461cdf58c712b6d7c5a960a50f8ea4c68f436f)]:
  - @qlan-ro/mainframe-core@0.20.0
  - @qlan-ro/mainframe-types@0.20.0


### Minor Changes

- [#357](https://github.com/qlan-ro/mainframe/pull/357) [`86ccfd9`](https://github.com/qlan-ro/mainframe/commit/86ccfd99be4d09d485748aa8320b3f4f8a90c35a) Thanks [@doruchiulan](https://github.com/doruchiulan)! - feat(bg-tasks): reconciliation, liveness sweep, and auto-kill

  Background tasks now survive daemon restarts AND suspend/resume. On startup
  the daemon walks the Claude CLI spool directory, validates each `.output`
  file against the active chat's session ID and encoded cwd, and uses `lsof`
  (write-mode FDs only) to detect live writers. While the daemon is alive a
  60s liveness sweep watches for tasks the CLI lost track of (laptop sleep,
  missed signals, event-loop stalls); a wallclock-jump heuristic detects wake
  and skips the two-strike grace window. Recovered tasks appear in the pill
  with a `↻` marker and remain killable from the UI.

  On chat archive, chat end, project removal, and direct worktree deletion,
  a new `killTasksForChat` helper runs **before** the CLI is killed so
  `stop_task` has a live target. Any survivor is signaled via
  `lsofWriters → SIGTERM/SIGKILL`. A provenance-scoped sweep limited to spool
  files under the worktree's encoded prefix catches untracked stragglers
  without touching editors, language servers, or shells with cwd in the
  worktree.

  Fixes the bug where 7h-old phantom task rows could not be cleared after
  the CLI session lost track of them — the kill route now falls back to
  OS-level termination instead of returning 503.


## 0.19.0


### Minor Changes

- [#327](https://github.com/qlan-ro/mainframe/pull/327) [`65db4a6`](https://github.com/qlan-ro/mainframe/commit/65db4a631bb8836a18e9df689c7ac4d1ea659858) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Answered AskUserQuestion now renders durably in thread history (desktop + mobile), parsed in core from the CLI tool_result the session already persists.

- [#346](https://github.com/qlan-ro/mainframe/pull/346) [`a6897b2`](https://github.com/qlan-ro/mainframe/commit/a6897b26f6f9184f991c8030241c6fc03f27a4ca) Thanks [@doruchiulan](https://github.com/doruchiulan)! - feat: surface Claude background tasks in chat session bar

  Adds a chat-header pill showing running and completed-with-output
  Claude background tasks (run_in_background Bash, Monitor). Kill via
  the CLI's own `stop_task` control_request; View shows a bounded tail
  of the spool file (terminal status only). MVP scope — persistence,
  auto-reap on chat archive, live tailing, and Monitor inline streaming
  are tracked as follow-up todos.

- [#328](https://github.com/qlan-ro/mainframe/pull/328) [`a592c07`](https://github.com/qlan-ro/mainframe/commit/a592c07438e2d35fea6bf8adaef6055ccb3ee3e0) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Resolve and persist absolute CLI executable paths at daemon startup; Settings shows the full path with a daemon-side file Browse; PATH fallback preserved.

- [#321](https://github.com/qlan-ro/mainframe/pull/321) [`080aae5`](https://github.com/qlan-ro/mainframe/commit/080aae5d396fc37b7bda43b8207327b8725bdfe7) Thanks [@doruchiulan](https://github.com/doruchiulan)! - External Sessions now also lists sessions from worktrees of the active project.

- [#324](https://github.com/qlan-ro/mainframe/pull/324) [`4a18fdf`](https://github.com/qlan-ro/mainframe/commit/4a18fdf0fc2eed9853b6654c2659137e983b9ab1) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Truncate oversized tool_result content in the display pipeline; fetch full output on demand from the session JSONL via a new expand endpoint.

### Patch Changes

- [#317](https://github.com/qlan-ro/mainframe/pull/317) [`5f200b4`](https://github.com/qlan-ro/mainframe/commit/5f200b448259111723d422ce9fc7f1aba3252ad0) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Branch popover horizontal resize, branch-name tooltip, friendly error when deleting the current branch.

- [#350](https://github.com/qlan-ro/mainframe/pull/350) [`d8e0519`](https://github.com/qlan-ro/mainframe/commit/d8e05193129f7cebd48af5989ad776f22c57b0af) Thanks [@doruchiulan](https://github.com/doruchiulan)! - fix(codex): stop "Duplicate key toolCallId-default" crash when two subagents share a description

  TaskGroup `agentId` now derives from the unique tool_use id instead of `taskArgs.description`, so two CollabAgent spawns in the same turn that resolve to the same role/description label no longer collide on assistant-ui's per-part React key. A defensive dedup pass in `convertMessage` guards the renderer against any future regression that lets repeated or empty toolCallIds through.

- [#348](https://github.com/qlan-ro/mainframe/pull/348) [`d006ab4`](https://github.com/qlan-ro/mainframe/commit/d006ab43acecbe0b51325d156be4f0742ea9c48d) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix ENOENT when creating a worktree from a running Codex session. `enableWorktree`/`attachWorktree` now skip the Claude-specific session file rename for non-Claude adapters; Codex resumes by `threadId + cwd` and doesn't need files relocated.

- [#315](https://github.com/qlan-ro/mainframe/pull/315) [`9f43958`](https://github.com/qlan-ro/mainframe/commit/9f439584fde42f4604bb86410b0b52adb594cc6e) Thanks [@doruchiulan](https://github.com/doruchiulan)! - fix: don't peg context bar at 100% on 1M models

  The Claude CLI's model probe doesn't report `contextWindow`, so the
  probed catalog replaced the static one with entries that had no
  window size. The renderer then fell back to a hardcoded 200k default,
  so any chat on a 1M model (e.g. `default` → Opus 4.7 1M, `opus[1m]`,
  `sonnet[1m]`) showed its context bar pegged at 100% as soon as usage
  crossed 200k — even though the real window had ~720k headroom left.

  Two changes:
  - `ClaudeAdapter.probeModels()` now reconciles probed entries with
    the static catalog by id, with a description-string fallback
    (`"1M context"`) for ids unknown to the static list.
  - `getModelContextWindow()` returns `undefined` for unknown models
    instead of silently defaulting to 200k. `ChatSessionBar` hides the
    progress segments and percentage when the window is unknown and
    the CLI hasn't reported a usage percentage of its own.

- [#318](https://github.com/qlan-ro/mainframe/pull/318) [`d485b18`](https://github.com/qlan-ro/mainframe/commit/d485b18a9a05e7ba3eea9b20dc29b875c7f2455f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix CMD-F not working when focus is outside the chat thread; archived sessions popover now receives data.

- [#332](https://github.com/qlan-ro/mainframe/pull/332) [`dcf0eb2`](https://github.com/qlan-ro/mainframe/commit/dcf0eb28efdfc75714894a8c4c16e62d00201205) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Archiving a session no longer blocks the daemon event loop — worktree removal is now async.

- [#345](https://github.com/qlan-ro/mainframe/pull/345) [`49cecfa`](https://github.com/qlan-ro/mainframe/commit/49cecfa4326b14687e6d01e2c7508b5dd217a355) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Import External Sessions: surface sessions from deleted worktrees and project subdirectories by scanning every encoded `~/.claude/projects/` directory whose prefix matches the project, then filtering by the session's own `cwd`. Drop the `new Date()` timestamp fallback that silently labelled missing-timestamp sessions as "Today"; use the JSONL file's `stat().mtime` as the always-real anchor. The popover now also displays the worktree (or subdirectory) the session ran in, and the relative-time formatter uses a single millisecond basis so "Yesterday" never appears before "Today" anymore.

- [#319](https://github.com/qlan-ro/mainframe/pull/319) [`98ea740`](https://github.com/qlan-ro/mainframe/commit/98ea740e9725571207bacbd822251273bfdfd2e3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Memory leak fixes: webview destroy, Monaco model dispose, trimmed Shiki languages, Claude CLI idle eviction (2h), renderer memory baseline logging (read via `app.getAppMetrics()` from the main process — the renderer has no `process`). Also fixes the preview webview hanging on "Waiting for localhost…" when the first navigation loses the race with the dev server: `loadURL` now retries with backoff instead of swallowing the error.

- [#308](https://github.com/qlan-ro/mainframe/pull/308) [`e49b5c8`](https://github.com/qlan-ro/mainframe/commit/e49b5c84fe00d3a85b787ba5fbd9f369a9b655d1) Thanks [@doruchiulan](https://github.com/doruchiulan)! - fix(core/claude): gate PR-URL detection on the originating tool

  Path A (URL scrape) used to run on every `tool_result` block, so any chat
  that read or grepped a file containing a PR URL would get falsely tagged
  with that PR. Path A is now restricted to:
  - `Bash` whose command matches `gh pr` / `glab mr` / `az repos pr`, or
  - `Agent` / `Task` (subagent) tool_results — whose `content` is an array
    of typed blocks rather than a string, now flattened so a PR URL in the
    subagent's final report is actually detected.

  This fixes both the false positives (PR badges from `Read`/`Grep`/`cat`)
  and the false negative where a session that opened a PR via an
  `azure-devops` subagent never registered its own PR.

- [#337](https://github.com/qlan-ro/mainframe/pull/337) [`d0f2442`](https://github.com/qlan-ro/mainframe/commit/d0f244234a38c97acf4e6c34e13877ba09b210c3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix AskUserQuestion answered-question rendering losing the question and answer text. The result parser used a blind regex that broke whenever a question or answer contained a double quote (the question text was truncated/dropped) and split every answer on commas (mangling free-text answers). It now anchors on the exact known question strings from the tool input, preserves free-text answers verbatim, and only comma-splits multi-select answers.

- [#320](https://github.com/qlan-ro/mainframe/pull/320) [`f2b5e78`](https://github.com/qlan-ro/mainframe/commit/f2b5e7896c6923a9ecbdf4417542c68bbb434dd2) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Remove Claude Agent SDK adapter (migration converts existing claude-sdk chats to claude); rename Claude CLI display label to Claude Code.

- [#344](https://github.com/qlan-ro/mainframe/pull/344) [`c47b7c1`](https://github.com/qlan-ro/mainframe/commit/c47b7c154e2556570b2e37a48895c1069cf2f42b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix sessions silently unpinning themselves after navigating away and back. `PATCH /api/chats/:id/pinned` updated SQLite but left the in-memory cached chat (`activeChats[id].chat.pinned`) stale; the next `resumeChat` broadcast `chat.updated` with the old `pinned: false` and clobbered the renderer. Same hole existed for `PATCH /api/chats/:id/effort`. Added `ChatManager.syncChatFields(chatId, partial)` and call it from both routes after the DB write, mirroring the existing `syncChatTags` pattern.

- [#351](https://github.com/qlan-ro/mainframe/pull/351) [`8e125e9`](https://github.com/qlan-ro/mainframe/commit/8e125e9926c83e062e314de068718562315b77db) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Stable mobile device identity (UUID generated on the phone, persisted in SecureStore) eliminates duplicate paired-device rows on re-pair. Tokens are now bound to a per-device `auth_epoch` counter so device removal and re-pairing actually invalidate old tokens. WebSocket upgrade and `/api/auth/status` route through the same `validateAuthedToken` check. `/api/auth/register-push` now requires a matching bearer; deleting a device also unregisters its push token. Adds `GET /api/auth/pair-status?code=…` so the CLI can detect re-pairs (same `deviceId`, no new device row). Pair-code entry on mobile is now an OTP-style 6-box input that auto-submits.

  Fixes [#148](https://github.com/qlan-ro/mainframe/issues/148), [#156](https://github.com/qlan-ro/mainframe/issues/156).

- [#342](https://github.com/qlan-ro/mainframe/pull/342) [`1859604`](https://github.com/qlan-ro/mainframe/commit/1859604708ecea42eb5fb6ee78a9ceab7dd4b33d) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Tolerate malformed JSON in todos columns. `parseTodo` now routes `labels`, `assignees`, and `dependencies` through `safeJsonArray`, which defaults to `[]` and logs the offending row instead of throwing. Historical writes left some rows with double-encoded values that crashed `JSON.parse` and took down the whole Tasks panel; one bad row no longer hides the rest.

- Updated dependencies [[`65db4a6`](https://github.com/qlan-ro/mainframe/commit/65db4a631bb8836a18e9df689c7ac4d1ea659858), [`a6897b2`](https://github.com/qlan-ro/mainframe/commit/a6897b26f6f9184f991c8030241c6fc03f27a4ca), [`a592c07`](https://github.com/qlan-ro/mainframe/commit/a592c07438e2d35fea6bf8adaef6055ccb3ee3e0), [`d485b18`](https://github.com/qlan-ro/mainframe/commit/d485b18a9a05e7ba3eea9b20dc29b875c7f2455f), [`49cecfa`](https://github.com/qlan-ro/mainframe/commit/49cecfa4326b14687e6d01e2c7508b5dd217a355), [`080aae5`](https://github.com/qlan-ro/mainframe/commit/080aae5d396fc37b7bda43b8207327b8725bdfe7), [`8e125e9`](https://github.com/qlan-ro/mainframe/commit/8e125e9926c83e062e314de068718562315b77db), [`4a18fdf`](https://github.com/qlan-ro/mainframe/commit/4a18fdf0fc2eed9853b6654c2659137e983b9ab1)]:
  - @qlan-ro/mainframe-types@0.19.0


### Minor Changes

- [#327](https://github.com/qlan-ro/mainframe/pull/327) [`65db4a6`](https://github.com/qlan-ro/mainframe/commit/65db4a631bb8836a18e9df689c7ac4d1ea659858) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Answered AskUserQuestion now renders durably in thread history (desktop + mobile), parsed in core from the CLI tool_result the session already persists.

- [#346](https://github.com/qlan-ro/mainframe/pull/346) [`a6897b2`](https://github.com/qlan-ro/mainframe/commit/a6897b26f6f9184f991c8030241c6fc03f27a4ca) Thanks [@doruchiulan](https://github.com/doruchiulan)! - feat: surface Claude background tasks in chat session bar

  Adds a chat-header pill showing running and completed-with-output
  Claude background tasks (run_in_background Bash, Monitor). Kill via
  the CLI's own `stop_task` control_request; View shows a bounded tail
  of the spool file (terminal status only). MVP scope — persistence,
  auto-reap on chat archive, live tailing, and Monitor inline streaming
  are tracked as follow-up todos.

- [#328](https://github.com/qlan-ro/mainframe/pull/328) [`a592c07`](https://github.com/qlan-ro/mainframe/commit/a592c07438e2d35fea6bf8adaef6055ccb3ee3e0) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Resolve and persist absolute CLI executable paths at daemon startup; Settings shows the full path with a daemon-side file Browse; PATH fallback preserved.

- [#333](https://github.com/qlan-ro/mainframe/pull/333) [`4140ed3`](https://github.com/qlan-ro/mainframe/commit/4140ed3b41c06f369c48c557b68c79ce4dbb620c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Sandbox selection captures ("Submit all") now send directly without a composer round-trip; sandbox capture context renders as a chevron-breadcrumb component in the composer capture area and in the sent message.

- [#324](https://github.com/qlan-ro/mainframe/pull/324) [`4a18fdf`](https://github.com/qlan-ro/mainframe/commit/4a18fdf0fc2eed9853b6654c2659137e983b9ab1) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Truncate oversized tool_result content in the display pipeline; fetch full output on demand from the session JSONL via a new expand endpoint.

### Patch Changes

- [#339](https://github.com/qlan-ro/mainframe/pull/339) [`7de5998`](https://github.com/qlan-ro/mainframe/commit/7de5998d531edecec28c36780b5f4ced98597d24) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Preserve `askUserQuestion` on AskUserQuestion tool-call results when bridging to assistant-ui. The desktop converter was flattening the result to its raw `content` string, which left the renderer with `answered=false` — the card stayed collapsed and non-clickable, hiding all questions and answers from the user even though the daemon parsed them correctly.

- [#317](https://github.com/qlan-ro/mainframe/pull/317) [`5f200b4`](https://github.com/qlan-ro/mainframe/commit/5f200b448259111723d422ce9fc7f1aba3252ad0) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Branch popover horizontal resize, branch-name tooltip, friendly error when deleting the current branch.

- [#350](https://github.com/qlan-ro/mainframe/pull/350) [`d8e0519`](https://github.com/qlan-ro/mainframe/commit/d8e05193129f7cebd48af5989ad776f22c57b0af) Thanks [@doruchiulan](https://github.com/doruchiulan)! - fix(codex): stop "Duplicate key toolCallId-default" crash when two subagents share a description

  TaskGroup `agentId` now derives from the unique tool_use id instead of `taskArgs.description`, so two CollabAgent spawns in the same turn that resolve to the same role/description label no longer collide on assistant-ui's per-part React key. A defensive dedup pass in `convertMessage` guards the renderer against any future regression that lets repeated or empty toolCallIds through.

- [#313](https://github.com/qlan-ro/mainframe/pull/313) [`abc45cf`](https://github.com/qlan-ro/mainframe/commit/abc45cf3d44a6f8297adffaf70ed4656b80e3e86) Thanks [@doruchiulan](https://github.com/doruchiulan)! - fix(desktop): always render `FolderGit` icon for the composer worktree button

  The button previously swapped between `FolderGit` (when a worktree path
  existed) and `GitBranch` (when it didn't), which made the affordance read
  as two different actions. The button is the same control either way, so
  the icon is now `FolderGit` in both states.

- [#315](https://github.com/qlan-ro/mainframe/pull/315) [`9f43958`](https://github.com/qlan-ro/mainframe/commit/9f439584fde42f4604bb86410b0b52adb594cc6e) Thanks [@doruchiulan](https://github.com/doruchiulan)! - fix: don't peg context bar at 100% on 1M models

  The Claude CLI's model probe doesn't report `contextWindow`, so the
  probed catalog replaced the static one with entries that had no
  window size. The renderer then fell back to a hardcoded 200k default,
  so any chat on a 1M model (e.g. `default` → Opus 4.7 1M, `opus[1m]`,
  `sonnet[1m]`) showed its context bar pegged at 100% as soon as usage
  crossed 200k — even though the real window had ~720k headroom left.

  Two changes:
  - `ClaudeAdapter.probeModels()` now reconciles probed entries with
    the static catalog by id, with a description-string fallback
    (`"1M context"`) for ids unknown to the static list.
  - `getModelContextWindow()` returns `undefined` for unknown models
    instead of silently defaulting to 200k. `ChatSessionBar` hides the
    progress segments and percentage when the window is unknown and
    the CLI hasn't reported a usage percentage of its own.

- [#318](https://github.com/qlan-ro/mainframe/pull/318) [`d485b18`](https://github.com/qlan-ro/mainframe/commit/d485b18a9a05e7ba3eea9b20dc29b875c7f2455f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix CMD-F not working when focus is outside the chat thread; archived sessions popover now receives data.

- [#331](https://github.com/qlan-ro/mainframe/pull/331) [`633a5bc`](https://github.com/qlan-ro/mainframe/commit/633a5bc818888deb97f7ed1429cd3e372fb71a7e) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add scoped data-testid hooks to interactive controls and dialog/modal roots
  across the desktop renderer (test-infra only; no user-facing behavior change).

- [#343](https://github.com/qlan-ro/mainframe/pull/343) [`ae53175`](https://github.com/qlan-ro/mainframe/commit/ae53175963de67994ed5b2fe4fde3b7eb69f4f6b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix the executable-path browse dialog in Settings showing "Select Project Directory". `DirectoryPickerModal` now accepts a `title` prop and defaults to "Select File" in file mode; the provider executable picker passes "Select &lt;Provider&gt; Executable".

- [#330](https://github.com/qlan-ro/mainframe/pull/330) [`20acaa3`](https://github.com/qlan-ro/mainframe/commit/20acaa3bea1b71044cd57a56176ebfea145b9a98) Thanks [@dependabot](https://github.com/apps/dependabot)! - Restore Electron binary download on clean install. Electron 42 removed its `postinstall` script, so `pnpm install --frozen-lockfile` no longer fetched `Electron.app`. A root `postinstall` now invokes Electron's own (idempotent) `install.js`.

- [#336](https://github.com/qlan-ro/mainframe/pull/336) [`684f104`](https://github.com/qlan-ro/mainframe/commit/684f1047ab5978ff55e2cf7a87e10ce24a04729f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix composer image attachments silently failing after the assistant-ui 0.14 upgrade. The library's new `fileMatchesAccept` only treats the literal `*` as a universal wildcard, so the adapter's `*/*` accept string rejected every file and nothing appeared in the composer for both the paperclip button and paste.

  Attachment rejections (file too large, unreadable, unsupported type) now surface as an error toast instead of failing silently.

- [#349](https://github.com/qlan-ro/mainframe/pull/349) [`5923774`](https://github.com/qlan-ro/mainframe/commit/5923774565dec539e867069410b7c1e5827bbfec) Thanks [@doruchiulan](https://github.com/doruchiulan)! - fix(sessions): renaming a session no longer exits editor mode when a new message arrives ([#185](https://github.com/qlan-ro/mainframe/issues/185)). The rename input now survives the list re-sort that follows an `updatedAt` bump, commits on outside pointerdown instead of blur, and is no longer nested inside a `<button>` (invalid HTML).

- [#345](https://github.com/qlan-ro/mainframe/pull/345) [`49cecfa`](https://github.com/qlan-ro/mainframe/commit/49cecfa4326b14687e6d01e2c7508b5dd217a355) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Import External Sessions: surface sessions from deleted worktrees and project subdirectories by scanning every encoded `~/.claude/projects/` directory whose prefix matches the project, then filtering by the session's own `cwd`. Drop the `new Date()` timestamp fallback that silently labelled missing-timestamp sessions as "Today"; use the JSONL file's `stat().mtime` as the always-real anchor. The popover now also displays the worktree (or subdirectory) the session ran in, and the relative-time formatter uses a single millisecond basis so "Yesterday" never appears before "Today" anymore.

- [#319](https://github.com/qlan-ro/mainframe/pull/319) [`98ea740`](https://github.com/qlan-ro/mainframe/commit/98ea740e9725571207bacbd822251273bfdfd2e3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Memory leak fixes: webview destroy, Monaco model dispose, trimmed Shiki languages, Claude CLI idle eviction (2h), renderer memory baseline logging (read via `app.getAppMetrics()` from the main process — the renderer has no `process`). Also fixes the preview webview hanging on "Waiting for localhost…" when the first navigation loses the race with the dev server: `loadURL` now retries with backoff instead of swallowing the error.

- [#325](https://github.com/qlan-ro/mainframe/pull/325) [`5fb7c25`](https://github.com/qlan-ro/mainframe/commit/5fb7c258f9fe4f796b24145359f7e1c68cacc588) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Scope assistant-ui tapClientLookup index-race crashes to a single message via a reusable per-message render boundary.

- [#338](https://github.com/qlan-ro/mainframe/pull/338) [`3664573`](https://github.com/qlan-ro/mainframe/commit/36645730f54210000fe7e973c8a7f5a22001b748) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Rebuild `better-sqlite3` against Electron's ABI when packaging. The `package` script only ran `electron-rebuild -o node-pty`, so the bundled `better-sqlite3` kept its Node-ABI prebuild and the packaged app crashed on launch with `NODE_MODULE_VERSION 137 ... requires 145`. It is now rebuilt with the module dir pointed at `@qlan-ro/mainframe-core` (where it is a declared dependency, since pnpm hoists it out of the desktop package) and `-f` to bypass a stale `.forge-meta` cache that was silently skipping the build.

- [#320](https://github.com/qlan-ro/mainframe/pull/320) [`f2b5e78`](https://github.com/qlan-ro/mainframe/commit/f2b5e7896c6923a9ecbdf4417542c68bbb434dd2) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Remove Claude Agent SDK adapter (migration converts existing claude-sdk chats to claude); rename Claude CLI display label to Claude Code.

- [#314](https://github.com/qlan-ro/mainframe/pull/314) [`af96120`](https://github.com/qlan-ro/mainframe/commit/af96120253af8cfe262a6beddd3cf5a45adc1889) Thanks [@doruchiulan](https://github.com/doruchiulan)! - fix(desktop): enrich `render-process-gone` log payload

  When the renderer crashes, the main-process log now also records the
  URL, renderer OS PID, app uptime, RSS, and crashpad dumps directory.
  The renderer PID matches the `pid` field in
  `~/Library/Logs/DiagnosticReports/*.ips` so a crash log entry can be
  matched to its system crash report without guessing by timestamp.

- [#335](https://github.com/qlan-ro/mainframe/pull/335) [`a62633b`](https://github.com/qlan-ro/mainframe/commit/a62633b81d1e75d8ae09ef5af2dab9475c5d10a4) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Revert Electron to ^41.0.3. The dependency bump in [#330](https://github.com/qlan-ro/mainframe/issues/330) raised Electron
  to ^42.1.0, but better-sqlite3@12.10.0 (the latest published version)
  cannot compile against Electron 42's V8: `v8::External::New` now requires
  a third `ExternalPointerTypeTag` argument. `electron-builder` rebuilds
  better-sqlite3 from source during macOS packaging, so the release
  workflow would fail. CI never caught this because `ci.yml` does not run
  `electron-builder` packaging — only the release workflow does, and no
  release has shipped since [#330](https://github.com/qlan-ro/mainframe/issues/330). Pinning back to Electron 41 (the version
  v0.18.2 shipped green with) unblocks releases until better-sqlite3 ships
  an Electron-42-compatible build.

- [#333](https://github.com/qlan-ro/mainframe/pull/333) [`4140ed3`](https://github.com/qlan-ro/mainframe/commit/4140ed3b41c06f369c48c557b68c79ce4dbb620c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Sandbox captures now render through the standard attachment renderers (composer thumb + user-bubble `ImageThumbs`) with a name caption beneath each thumbnail. `SandboxCaptureContext` is reduced to a consolidated metadata sidecar (name → selector breadcrumb → annotation), and `SelectorBreadcrumb`'s chevron seams are now visible via a last-segment-primary contrast (`bg-mf-accent` target, `bg-mf-hover` ancestors).

- [#326](https://github.com/qlan-ro/mainframe/pull/326) [`c5eb04d`](https://github.com/qlan-ro/mainframe/commit/c5eb04d3083a92d171b8b3d331f3643f8cd80ede) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Load the tag registry during app init so session-row tag chips render with their colours immediately instead of grey until the tag popover is opened.

- Updated dependencies [[`65db4a6`](https://github.com/qlan-ro/mainframe/commit/65db4a631bb8836a18e9df689c7ac4d1ea659858), [`a6897b2`](https://github.com/qlan-ro/mainframe/commit/a6897b26f6f9184f991c8030241c6fc03f27a4ca), [`5f200b4`](https://github.com/qlan-ro/mainframe/commit/5f200b448259111723d422ce9fc7f1aba3252ad0), [`a592c07`](https://github.com/qlan-ro/mainframe/commit/a592c07438e2d35fea6bf8adaef6055ccb3ee3e0), [`d8e0519`](https://github.com/qlan-ro/mainframe/commit/d8e05193129f7cebd48af5989ad776f22c57b0af), [`d006ab4`](https://github.com/qlan-ro/mainframe/commit/d006ab43acecbe0b51325d156be4f0742ea9c48d), [`9f43958`](https://github.com/qlan-ro/mainframe/commit/9f439584fde42f4604bb86410b0b52adb594cc6e), [`d485b18`](https://github.com/qlan-ro/mainframe/commit/d485b18a9a05e7ba3eea9b20dc29b875c7f2455f), [`dcf0eb2`](https://github.com/qlan-ro/mainframe/commit/dcf0eb28efdfc75714894a8c4c16e62d00201205), [`49cecfa`](https://github.com/qlan-ro/mainframe/commit/49cecfa4326b14687e6d01e2c7508b5dd217a355), [`080aae5`](https://github.com/qlan-ro/mainframe/commit/080aae5d396fc37b7bda43b8207327b8725bdfe7), [`98ea740`](https://github.com/qlan-ro/mainframe/commit/98ea740e9725571207bacbd822251273bfdfd2e3), [`e49b5c8`](https://github.com/qlan-ro/mainframe/commit/e49b5c84fe00d3a85b787ba5fbd9f369a9b655d1), [`d0f2442`](https://github.com/qlan-ro/mainframe/commit/d0f244234a38c97acf4e6c34e13877ba09b210c3), [`f2b5e78`](https://github.com/qlan-ro/mainframe/commit/f2b5e7896c6923a9ecbdf4417542c68bbb434dd2), [`c47b7c1`](https://github.com/qlan-ro/mainframe/commit/c47b7c154e2556570b2e37a48895c1069cf2f42b), [`8e125e9`](https://github.com/qlan-ro/mainframe/commit/8e125e9926c83e062e314de068718562315b77db), [`1859604`](https://github.com/qlan-ro/mainframe/commit/1859604708ecea42eb5fb6ee78a9ceab7dd4b33d), [`4a18fdf`](https://github.com/qlan-ro/mainframe/commit/4a18fdf0fc2eed9853b6654c2659137e983b9ab1)]:
  - @qlan-ro/mainframe-core@0.19.0
  - @qlan-ro/mainframe-types@0.19.0


### Minor Changes

- [#346](https://github.com/qlan-ro/mainframe/pull/346) [`a6897b2`](https://github.com/qlan-ro/mainframe/commit/a6897b26f6f9184f991c8030241c6fc03f27a4ca) Thanks [@doruchiulan](https://github.com/doruchiulan)! - feat: surface Claude background tasks in chat session bar

  Adds a chat-header pill showing running and completed-with-output
  Claude background tasks (run_in_background Bash, Monitor). Kill via
  the CLI's own `stop_task` control_request; View shows a bounded tail
  of the spool file (terminal status only). MVP scope — persistence,
  auto-reap on chat archive, live tailing, and Monitor inline streaming
  are tracked as follow-up todos.

### Patch Changes

- [#327](https://github.com/qlan-ro/mainframe/pull/327) [`65db4a6`](https://github.com/qlan-ro/mainframe/commit/65db4a631bb8836a18e9df689c7ac4d1ea659858) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Answered AskUserQuestion now renders durably in thread history (desktop + mobile), parsed in core from the CLI tool_result the session already persists.

- [#328](https://github.com/qlan-ro/mainframe/pull/328) [`a592c07`](https://github.com/qlan-ro/mainframe/commit/a592c07438e2d35fea6bf8adaef6055ccb3ee3e0) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Resolve and persist absolute CLI executable paths at daemon startup; Settings shows the full path with a daemon-side file Browse; PATH fallback preserved.

- [#318](https://github.com/qlan-ro/mainframe/pull/318) [`d485b18`](https://github.com/qlan-ro/mainframe/commit/d485b18a9a05e7ba3eea9b20dc29b875c7f2455f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix CMD-F not working when focus is outside the chat thread; archived sessions popover now receives data.

- [#345](https://github.com/qlan-ro/mainframe/pull/345) [`49cecfa`](https://github.com/qlan-ro/mainframe/commit/49cecfa4326b14687e6d01e2c7508b5dd217a355) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Import External Sessions: surface sessions from deleted worktrees and project subdirectories by scanning every encoded `~/.claude/projects/` directory whose prefix matches the project, then filtering by the session's own `cwd`. Drop the `new Date()` timestamp fallback that silently labelled missing-timestamp sessions as "Today"; use the JSONL file's `stat().mtime` as the always-real anchor. The popover now also displays the worktree (or subdirectory) the session ran in, and the relative-time formatter uses a single millisecond basis so "Yesterday" never appears before "Today" anymore.

- [#321](https://github.com/qlan-ro/mainframe/pull/321) [`080aae5`](https://github.com/qlan-ro/mainframe/commit/080aae5d396fc37b7bda43b8207327b8725bdfe7) Thanks [@doruchiulan](https://github.com/doruchiulan)! - External Sessions now also lists sessions from worktrees of the active project.

- [#351](https://github.com/qlan-ro/mainframe/pull/351) [`8e125e9`](https://github.com/qlan-ro/mainframe/commit/8e125e9926c83e062e314de068718562315b77db) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Stable mobile device identity (UUID generated on the phone, persisted in SecureStore) eliminates duplicate paired-device rows on re-pair. Tokens are now bound to a per-device `auth_epoch` counter so device removal and re-pairing actually invalidate old tokens. WebSocket upgrade and `/api/auth/status` route through the same `validateAuthedToken` check. `/api/auth/register-push` now requires a matching bearer; deleting a device also unregisters its push token. Adds `GET /api/auth/pair-status?code=…` so the CLI can detect re-pairs (same `deviceId`, no new device row). Pair-code entry on mobile is now an OTP-style 6-box input that auto-submits.

  Fixes [#148](https://github.com/qlan-ro/mainframe/issues/148), [#156](https://github.com/qlan-ro/mainframe/issues/156).

- [#324](https://github.com/qlan-ro/mainframe/pull/324) [`4a18fdf`](https://github.com/qlan-ro/mainframe/commit/4a18fdf0fc2eed9853b6654c2659137e983b9ab1) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Truncate oversized tool_result content in the display pipeline; fetch full output on demand from the session JSONL via a new expand endpoint.


## 0.18.2


### Patch Changes

- [#306](https://github.com/qlan-ro/mainframe/pull/306) [`0dd31dd`](https://github.com/qlan-ro/mainframe/commit/0dd31dda84e2c31e402a5ab0cf40145bda757f12) Thanks [@doruchiulan](https://github.com/doruchiulan)! - fix(core): reconcile queued-message state on every result event

  The previous gated sweep (`queueRemaining === 0`) couldn't escape the
  common stranded-state where a leftover `queuedRefs` entry kept the count
  non-zero and pinned `processState='working'` forever, while the renderer's
  composer banner showed stale rows that no event would ever clear.

  `onResult` now reconciles bidirectionally:
  - Cached `metadata.queued` with no matching ref → strip the flag and emit
    `message.queued.processed(uuid)`.
  - `queuedRef` with no matching cached message → drop the ref and emit
    `message.queued.processed(ref.uuid)`.
  - Always emits `message.queued.snapshot` so the renderer's
    `queuedMessages` map converges on the daemon's truth — defends against
    any out-of-order delivery between `message.queued` and
    `message.queued.processed`.

  `processState` now uses the post-reconcile count.

- [#302](https://github.com/qlan-ro/mainframe/pull/302) [`93416b7`](https://github.com/qlan-ro/mainframe/commit/93416b7dd668f9acdafbbd6bdbe7ff4a697a94c3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Session row redesign: PR pill, accent worktree pill, dynamic tag overflow, and stale-tag fix
  - New PR pill in session row matches the chat header `PrBadge` styling and links to the detected PR.
  - Worktree pill uses the accent colour for clearer visual distinction from user tags.
  - Tags share the title row with smart capping: title trims at 50% only when tags need the space, otherwise tags expand into the available width with a `+N` overflow that opens the tag popover.
  - Status dot is now vertically centred against the entire row (title + metadata).
  - Time column stacks day-label and time on two lines and uses short weekdays.
  - Daemon: `PUT /api/chats/:id/tags` now syncs the in-memory active chat so a subsequent `chat.updated` emission (e.g. from `resumeChat`) no longer broadcasts stale tags and clobber the renderer store.

- Updated dependencies []:
  - @qlan-ro/mainframe-types@0.18.2


### Patch Changes

- [#305](https://github.com/qlan-ro/mainframe/pull/305) [`b8288d8`](https://github.com/qlan-ro/mainframe/commit/b8288d8549ff3b4cd161d69dc2ba8613b89dd466) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Render fullview plugin zone as an overlay modal instead of replacing the center layout.

- [#302](https://github.com/qlan-ro/mainframe/pull/302) [`93416b7`](https://github.com/qlan-ro/mainframe/commit/93416b7dd668f9acdafbbd6bdbe7ff4a697a94c3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Session row redesign: PR pill, accent worktree pill, dynamic tag overflow, and stale-tag fix
  - New PR pill in session row matches the chat header `PrBadge` styling and links to the detected PR.
  - Worktree pill uses the accent colour for clearer visual distinction from user tags.
  - Tags share the title row with smart capping: title trims at 50% only when tags need the space, otherwise tags expand into the available width with a `+N` overflow that opens the tag popover.
  - Status dot is now vertically centred against the entire row (title + metadata).
  - Time column stacks day-label and time on two lines and uses short weekdays.
  - Daemon: `PUT /api/chats/:id/tags` now syncs the in-memory active chat so a subsequent `chat.updated` emission (e.g. from `resumeChat`) no longer broadcasts stale tags and clobber the renderer store.

- Updated dependencies [[`0dd31dd`](https://github.com/qlan-ro/mainframe/commit/0dd31dda84e2c31e402a5ab0cf40145bda757f12), [`93416b7`](https://github.com/qlan-ro/mainframe/commit/93416b7dd668f9acdafbbd6bdbe7ff4a697a94c3)]:
  - @qlan-ro/mainframe-core@0.18.2
  - @qlan-ro/mainframe-types@0.18.2


## 0.18.1


### Patch Changes

- Updated dependencies []:
  - @qlan-ro/mainframe-types@0.18.1


### Patch Changes

- [#300](https://github.com/qlan-ro/mainframe/pull/300) [`cf0705c`](https://github.com/qlan-ro/mainframe/commit/cf0705cde5a49b8a4aed8ed77bc8517b1bf0684c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix four issues in the Check-for-Updates menu shipped in v0.18.0: the View-menu devtools filter was case-sensitive and didn't strip the item at runtime; existing submenu items lost their `type: 'separator'`, `click` handlers, and other properties when rebuilt; and the manual-check in-flight flag could leak permanently if `electron-updater` resolved without firing a terminal event. The filter is now case-insensitive, submenu items are passed through losslessly, and a 60-second watchdog clears the flag.

- Updated dependencies []:
  - @qlan-ro/mainframe-types@0.18.1
  - @qlan-ro/mainframe-core@0.18.1


## 0.18.0


### Minor Changes

- [#290](https://github.com/qlan-ro/mainframe/pull/290) [`9998508`](https://github.com/qlan-ro/mainframe/commit/99985081bf6ab6182f9541f8d302e2082d1818e9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Review Panel modal: pre-PR review surface for the active chat. Cmd/Ctrl+Shift+R or the Review button opens a modal showing every changed file with a Monaco diff viewer (inline / split toggle) and gutter-comment widgets that post line-anchored comments back into the chat. Selection on added/removed lines is preserved and visible. Staging / commit / Open PR controls are not yet exposed in the UI; the matching git API surface ships behind it (`/api/git/stage`, `/unstage`, `/commit`, `/push`).

- [#297](https://github.com/qlan-ro/mainframe/pull/297) [`1bbb392`](https://github.com/qlan-ro/mainframe/commit/1bbb39297eefd6df50929b14631df719c3bcc850) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add session row tagging.

  Sessions can now be tagged with user-defined tags via right-click → Tags or by clicking the tag row on hover. The sessions panel header gains a tag filter row with synthetic `has-pr` and `has-worktree` chips alongside user tags; multiple selected chips combine with strict AND. The session row layout moves the worktree pill and PR badge into the title row and replaces the project · branch · time metadata line with a dedicated tag row.

### Patch Changes

- Updated dependencies [[`1bbb392`](https://github.com/qlan-ro/mainframe/commit/1bbb39297eefd6df50929b14631df719c3bcc850)]:
  - @qlan-ro/mainframe-types@0.18.0


### Minor Changes

- [#290](https://github.com/qlan-ro/mainframe/pull/290) [`9998508`](https://github.com/qlan-ro/mainframe/commit/99985081bf6ab6182f9541f8d302e2082d1818e9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Review Panel modal: pre-PR review surface for the active chat. Cmd/Ctrl+Shift+R or the Review button opens a modal showing every changed file with a Monaco diff viewer (inline / split toggle) and gutter-comment widgets that post line-anchored comments back into the chat. Selection on added/removed lines is preserved and visible. Staging / commit / Open PR controls are not yet exposed in the UI; the matching git API surface ships behind it (`/api/git/stage`, `/unstage`, `/commit`, `/push`).

- [#297](https://github.com/qlan-ro/mainframe/pull/297) [`1bbb392`](https://github.com/qlan-ro/mainframe/commit/1bbb39297eefd6df50929b14631df719c3bcc850) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add session row tagging.

  Sessions can now be tagged with user-defined tags via right-click → Tags or by clicking the tag row on hover. The sessions panel header gains a tag filter row with synthetic `has-pr` and `has-worktree` chips alongside user tags; multiple selected chips combine with strict AND. The session row layout moves the worktree pill and PR badge into the title row and replaces the project · branch · time metadata line with a dedicated tag row.

### Patch Changes

- [#299](https://github.com/qlan-ro/mainframe/pull/299) [`587c0cb`](https://github.com/qlan-ro/mainframe/commit/587c0cb19ac2d776f9971a903d14f3a2f6f8653f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add a "Check for Updates…" item to the Help menu. Triggers a manual update check and shows a native dialog when you're already on the latest version or when the check fails. Available updates continue to surface in the status bar as before.

- Updated dependencies [[`9998508`](https://github.com/qlan-ro/mainframe/commit/99985081bf6ab6182f9541f8d302e2082d1818e9), [`1bbb392`](https://github.com/qlan-ro/mainframe/commit/1bbb39297eefd6df50929b14631df719c3bcc850)]:
  - @qlan-ro/mainframe-core@0.18.0
  - @qlan-ro/mainframe-types@0.18.0


### Minor Changes

- [#297](https://github.com/qlan-ro/mainframe/pull/297) [`1bbb392`](https://github.com/qlan-ro/mainframe/commit/1bbb39297eefd6df50929b14631df719c3bcc850) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add session row tagging.

  Sessions can now be tagged with user-defined tags via right-click → Tags or by clicking the tag row on hover. The sessions panel header gains a tag filter row with synthetic `has-pr` and `has-worktree` chips alongside user tags; multiple selected chips combine with strict AND. The session row layout moves the worktree pill and PR badge into the title row and replaces the project · branch · time metadata line with a dedicated tag row.


## 0.17.3


### Patch Changes

- [#291](https://github.com/qlan-ro/mainframe/pull/291) [`e30d1dd`](https://github.com/qlan-ro/mainframe/commit/e30d1dded2fe7359a27f854372f9d00d11deea95) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Stop hiding `worktrees`/`.worktrees` directories from the file tree at any depth. The shared `IGNORED_DIRS` set (used by recursive search/list paths) was applied unconditionally to the tree route, which hid e.g. `.claude/worktrees/` even though the user expects to navigate into it. The tree route now uses a narrower allowlist (`.git`, `node_modules`); search and file listing keep the broader exclusion.

- [#294](https://github.com/qlan-ro/mainframe/pull/294) [`1bdd5a7`](https://github.com/qlan-ro/mainframe/commit/1bdd5a72ec0b01729daa0f07f33a99aa2e0a8845) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Persist detected PRs to the database. Previously they lived only in the renderer's in-memory `detectedPrs` Map, which was rebuilt by replaying events from the daemon's per-`loadChat` history scan — so PR badges only appeared on sessions the user had opened during the current daemon lifetime. PRs are now stored on the chat row (new `detected_prs` column) by both the live `onPrDetected` sink and the history-replay scan, with URL-based dedup and `mentioned → created` source upgrades. The renderer seeds its Map from `chat.detectedPrs` on chat list load, so badges show on the sidebar immediately on app start.

- [#293](https://github.com/qlan-ro/mainframe/pull/293) [`0e6bf80`](https://github.com/qlan-ro/mainframe/commit/0e6bf80807347481a7ce0d5b7ca381cff4f247b3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix [#147](https://github.com/qlan-ro/mainframe/issues/147): Queued messages don't dismiss and thinking indicator disappears while assistant is working

  Add comprehensive debug logging and test coverage for message queuing and thinking state management. Identify race conditions and edge cases where queued messages fail to dismiss or the thinking indicator flips false prematurely while the assistant is still streaming responses. Tests cover queued message lifecycle and proper thinking indicator state transitions across subagent execution.

- [#288](https://github.com/qlan-ro/mainframe/pull/288) [`202ce41`](https://github.com/qlan-ro/mainframe/commit/202ce419295737d42ee7dff580a2429296d75eb3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Stop the desktop from auto-switching its active chat when another client (e.g. mobile) creates a new session. The daemon now stamps `chat.created` events with an `originClientId` derived from the originating WebSocket connection, and the desktop only opens/selects the new chat when the event originated locally. Each client receives its own id via a new `connection.ready` event sent on WS open.

- Updated dependencies [[`1bdd5a7`](https://github.com/qlan-ro/mainframe/commit/1bdd5a72ec0b01729daa0f07f33a99aa2e0a8845), [`202ce41`](https://github.com/qlan-ro/mainframe/commit/202ce419295737d42ee7dff580a2429296d75eb3)]:
  - @qlan-ro/mainframe-types@0.17.3


### Patch Changes

- [#292](https://github.com/qlan-ro/mainframe/pull/292) [`9600737`](https://github.com/qlan-ro/mainframe/commit/960073750d8550da49b3e96fffe9fc49dba37314) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix three HIGH priority desktop UI bugs:
  - [#149](https://github.com/qlan-ro/mainframe/issues/149): Remove overflow-hidden clipping that prevented worktree dialog and "/" popover from displaying
  - [#150](https://github.com/qlan-ro/mainframe/issues/150): Reorder SystemMessage rendering logic to prioritize compaction pills and suppress unwanted artifacts
  - [#151](https://github.com/qlan-ro/mainframe/issues/151): Preserve Monaco editor scroll position when external file modifications trigger value updates

- [#294](https://github.com/qlan-ro/mainframe/pull/294) [`1bdd5a7`](https://github.com/qlan-ro/mainframe/commit/1bdd5a72ec0b01729daa0f07f33a99aa2e0a8845) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Persist detected PRs to the database. Previously they lived only in the renderer's in-memory `detectedPrs` Map, which was rebuilt by replaying events from the daemon's per-`loadChat` history scan — so PR badges only appeared on sessions the user had opened during the current daemon lifetime. PRs are now stored on the chat row (new `detected_prs` column) by both the live `onPrDetected` sink and the history-replay scan, with URL-based dedup and `mentioned → created` source upgrades. The renderer seeds its Map from `chat.detectedPrs` on chat list load, so badges show on the sidebar immediately on app start.

- [#293](https://github.com/qlan-ro/mainframe/pull/293) [`0e6bf80`](https://github.com/qlan-ro/mainframe/commit/0e6bf80807347481a7ce0d5b7ca381cff4f247b3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix [#147](https://github.com/qlan-ro/mainframe/issues/147): Queued messages don't dismiss and thinking indicator disappears while assistant is working

  Add comprehensive debug logging and test coverage for message queuing and thinking state management. Identify race conditions and edge cases where queued messages fail to dismiss or the thinking indicator flips false prematurely while the assistant is still streaming responses. Tests cover queued message lifecycle and proper thinking indicator state transitions across subagent execution.

- [#288](https://github.com/qlan-ro/mainframe/pull/288) [`202ce41`](https://github.com/qlan-ro/mainframe/commit/202ce419295737d42ee7dff580a2429296d75eb3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Stop the desktop from auto-switching its active chat when another client (e.g. mobile) creates a new session. The daemon now stamps `chat.created` events with an `originClientId` derived from the originating WebSocket connection, and the desktop only opens/selects the new chat when the event originated locally. Each client receives its own id via a new `connection.ready` event sent on WS open.

- Updated dependencies [[`e30d1dd`](https://github.com/qlan-ro/mainframe/commit/e30d1dded2fe7359a27f854372f9d00d11deea95), [`1bdd5a7`](https://github.com/qlan-ro/mainframe/commit/1bdd5a72ec0b01729daa0f07f33a99aa2e0a8845), [`0e6bf80`](https://github.com/qlan-ro/mainframe/commit/0e6bf80807347481a7ce0d5b7ca381cff4f247b3), [`202ce41`](https://github.com/qlan-ro/mainframe/commit/202ce419295737d42ee7dff580a2429296d75eb3)]:
  - @qlan-ro/mainframe-core@0.17.3
  - @qlan-ro/mainframe-types@0.17.3


### Patch Changes

- [#294](https://github.com/qlan-ro/mainframe/pull/294) [`1bdd5a7`](https://github.com/qlan-ro/mainframe/commit/1bdd5a72ec0b01729daa0f07f33a99aa2e0a8845) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Persist detected PRs to the database. Previously they lived only in the renderer's in-memory `detectedPrs` Map, which was rebuilt by replaying events from the daemon's per-`loadChat` history scan — so PR badges only appeared on sessions the user had opened during the current daemon lifetime. PRs are now stored on the chat row (new `detected_prs` column) by both the live `onPrDetected` sink and the history-replay scan, with URL-based dedup and `mentioned → created` source upgrades. The renderer seeds its Map from `chat.detectedPrs` on chat list load, so badges show on the sidebar immediately on app start.

- [#288](https://github.com/qlan-ro/mainframe/pull/288) [`202ce41`](https://github.com/qlan-ro/mainframe/commit/202ce419295737d42ee7dff580a2429296d75eb3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Stop the desktop from auto-switching its active chat when another client (e.g. mobile) creates a new session. The daemon now stamps `chat.created` events with an `originClientId` derived from the originating WebSocket connection, and the desktop only opens/selects the new chat when the event originated locally. Each client receives its own id via a new `connection.ready` event sent on WS open.


## 0.17.2


### Patch Changes

- Updated dependencies []:
  - @qlan-ro/mainframe-types@0.17.2


### Patch Changes

- [#286](https://github.com/qlan-ro/mainframe/pull/286) [`789e72a`](https://github.com/qlan-ro/mainframe/commit/789e72a0d301ef3b318c334a3e5ccc98134fffc5) Thanks [@doruchiulan](https://github.com/doruchiulan)! - fix(desktop): scope terminal tabs per session, preserve output across switches, and stop auto-creating tabs

  Terminal panel now scopes tabs by active chat (session) instead of project — switching chats no longer leaks terminals between sessions. Output is preserved across project/session switches and panel minimize via a module-level xterm cache. The `+` icon now sits next to the tabs (not the far right), the close `×` is always visible, and an empty state prompts users to click `+` to start a session. No terminal is auto-created on mount — users open one explicitly.

- Updated dependencies []:
  - @qlan-ro/mainframe-types@0.17.2
  - @qlan-ro/mainframe-core@0.17.2


## 0.17.1


### Patch Changes

- Updated dependencies []:
  - @qlan-ro/mainframe-types@0.17.1


### Patch Changes

- [#284](https://github.com/qlan-ro/mainframe/pull/284) [`4269203`](https://github.com/qlan-ro/mainframe/commit/4269203f0b8e674c3539ab6da4b73d431ca26d2d) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix TerminalPanel infinite render loop on app startup. The `getTerminals` selector returned a fresh `[]` for any project without a stored entry, causing `useSyncExternalStore` to detect a new snapshot every render and crash the renderer with React error [#185](https://github.com/qlan-ro/mainframe/issues/185) (Maximum update depth exceeded). Returns a stable empty-array reference instead. Also adds the missing `getHomedir` field to the renderer's `MainframeAPI` type so the preload contract typechecks end-to-end.

- Updated dependencies []:
  - @qlan-ro/mainframe-types@0.17.1
  - @qlan-ro/mainframe-core@0.17.1


## 0.17.0


### Minor Changes

- [#282](https://github.com/qlan-ro/mainframe/pull/282) [`cf58806`](https://github.com/qlan-ro/mainframe/commit/cf58806a5edb7c812b727f54218d5aab3b1b7f1f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - feat: chat rendering + adapter event pipeline improvements ([#133](https://github.com/qlan-ro/mainframe/issues/133) [#141](https://github.com/qlan-ro/mainframe/issues/141) [#142](https://github.com/qlan-ro/mainframe/issues/142) [#144](https://github.com/qlan-ro/mainframe/issues/144))
  - **[#133](https://github.com/qlan-ro/mainframe/issues/133)** Add canonical `normalizeTodos` utility (`todos/normalize.ts`) supporting `todoV1` (TodoWrite), `taskV2` (TaskCreate/TaskUpdate/TaskStop), and `codexTodoList` sources. Wire V2 task events into Claude adapter's `onTodoUpdate` so `chat.todos` reflects V2 task progress. Add 17 tests covering all sources and edge cases.
  - **[#141](https://github.com/qlan-ro/mainframe/issues/141)** Fix thinking indicator disappearing prematurely: Claude CLI emits `result` events for subagent (Task/Agent) turns carrying `parent_tool_use_id`; these were being routed to `onResult()` which flipped `processState` to `'idle'` while the parent session was still working. Subagent result events are now dropped at the event handler level. Add 3 regression tests.
  - **[#142](https://github.com/qlan-ro/mainframe/issues/142)** Add Find-in-Chat: `Cmd+F` / `Ctrl+F` while the chat thread is focused slides down a find bar with live-filter (80ms debounce), match counter, prev/next navigation, and `Esc` to close. Implemented via `FindBar.tsx` and `find-in-chat` zustand store.
  - **[#144](https://github.com/qlan-ro/mainframe/issues/144)** Fix Codex `todoList` items silently dropped: `TodoListItem` was defined in types but missing from both the `ThreadItem` union and the `item/completed` switch. Added the union member and a `todoList` case that normalizes items via `onTodoUpdate`. Add 3 tests.

- [#281](https://github.com/qlan-ro/mainframe/pull/281) [`1a4dd2f`](https://github.com/qlan-ro/mainframe/commit/1a4dd2f641256d447fc029ffec4c5a513fa17b2c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - feat(codex): fix AskUserQuestion option selection and add sub-agent TaskGroup grouping
  - fix(codex): extract selected option from `updatedInput.answers` when user clicks an option in AskUserQuestion (previously returned empty string, leaving Codex stuck)
  - feat(codex): render Codex sub-agent delegations as a `CollabAgent` card by handling the `collabAgentToolCall` ThreadItem on `item/started` (opens the card) and `item/completed` (closes it). `CollabAgent` is registered as a subagent tool, so the desktop's `groupTaskChildren()` promotes it to a TaskGroup card when child commands emitted on the spawned thread arrive tagged with `parentToolUseId`. Both the live event-mapper path and the chat-reload `convertThreadItems()` path emit the card so it persists across daemon HMR. Verified against Codex 0.125 strings — the `collab_agent_spawn_*` notifications assumed by the earlier draft do not exist in the binary.
  - feat(codex): use the agent's `nickname` (e.g. "Maxwell") and `role` (e.g. "explorer") from Codex's own `~/.codex/state_5.sqlite` thread registry as the TaskGroup card title and subtitle, instead of falling back to the raw spawn prompt.
  - feat(codex): pass `persistFullHistory: true` to `thread/start`/`thread/resume` (requires the existing `experimentalApi: true` capability) so spawned sub-agents stream their `commandExecution` items to the parent's notification stream.
  - feat(codex): on history reload, recover sub-agent `commandExecution` items by reading each child thread's rollout JSONL directly (`~/.codex/sessions/.../<threadId>.jsonl`). The JSON-RPC `thread/read` API filters function_call records out of child threads, so without this the reloaded TaskGroup cards lacked their nested bash commands.
  - fix(codex): on chat reload, extract `userMessage.content[0].text` from `thread/read` results — Codex stores the prompt under the nested `content` array, not the top-level `text` field. Without this fix, every reloaded chat was missing all user-typed messages.

- [#283](https://github.com/qlan-ro/mainframe/pull/283) [`c7948ed`](https://github.com/qlan-ro/mainframe/commit/c7948edae8accdf3a282a3d92bc63594991fb416) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Push tunnel status and file changes over WebSocket so the renderer reacts in real-time without polling or reopening settings. The RemoteAccessSection now updates immediately when a tunnel becomes DNS-verified, and the editor auto-reloads (or shows a "File changed on disk" banner with dirty state) when an agent modifies an open file.

  Also fix a long-standing bug where files opened from Edit/Write tool cards (which use absolute worktree paths) skipped `context.updated` subscriptions entirely — the editor and diff views now classify "external" by checking against known project/worktree bases instead of by the path's leading slash, so agent edits inside a worktree refresh open editors regardless of how the file was opened.

### Patch Changes

- [#283](https://github.com/qlan-ro/mainframe/pull/283) [`c7948ed`](https://github.com/qlan-ro/mainframe/commit/c7948edae8accdf3a282a3d92bc63594991fb416) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Improve Quick Tunnel UX so "ready" only appears when the tunnel is actually reachable. The settings panel now distinguishes three live states driven by `tunnel:status` events: **Verifying DNS…** (cloudflared registered the connection but DNS hasn't propagated yet — yellow spinner, no pairing), **Ready** (DNS verified — green dot, pairing available), and **Unreachable** (DNS check timed out — yellow dot, "DNS not yet propagated" warning, Re-check button, pairing disabled). Also bump the daemon's DNS verification budget from 15s to 45s since trycloudflare.com URLs routinely take 20–30s to propagate on first start.

- [#283](https://github.com/qlan-ro/mainframe/pull/283) [`c7948ed`](https://github.com/qlan-ro/mainframe/commit/c7948edae8accdf3a282a3d92bc63594991fb416) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Surface live tunnel status in the Named Tunnel section. Both Named and Quick tunnels now share the same status hook (`useTunnelStatus`), the same status pill (gray when idle, yellow spinner while verifying, green when ready, yellow when DNS-unreachable), and the same Start/Stop semantics. Save errors are surfaced inline. The Quick Tunnel section is hidden when a token is configured (it controls the same underlying tunnel and was confusing duplication). Daemon `tunnel:status` events now carry a `label` so subscribers can filter, and `/api/tunnel/start` falls back to the persisted token + URL when called with no body — fixing a bug where clicking Start on a configured named tunnel spawned a quick tunnel instead. The Start/Stop button label was also flipping to "Stopping…" while a start was in flight; it now reflects the in-flight action correctly.

- [#283](https://github.com/qlan-ro/mainframe/pull/283) [`c7948ed`](https://github.com/qlan-ro/mainframe/commit/c7948edae8accdf3a282a3d92bc63594991fb416) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix `file:changed` not refreshing the editor for paths the daemon resolved through a symlink (e.g. `/tmp` → `/private/tmp` on macOS). The daemon now sends a `subscribe:file:ack` event back to the requesting client carrying both the requested and resolved path; the editor accepts `file:changed` broadcasts that match either.

- Updated dependencies [[`c7948ed`](https://github.com/qlan-ro/mainframe/commit/c7948edae8accdf3a282a3d92bc63594991fb416), [`c7948ed`](https://github.com/qlan-ro/mainframe/commit/c7948edae8accdf3a282a3d92bc63594991fb416)]:
  - @qlan-ro/mainframe-types@0.17.0


### Minor Changes

- [#282](https://github.com/qlan-ro/mainframe/pull/282) [`cf58806`](https://github.com/qlan-ro/mainframe/commit/cf58806a5edb7c812b727f54218d5aab3b1b7f1f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - feat: chat rendering + adapter event pipeline improvements ([#133](https://github.com/qlan-ro/mainframe/issues/133) [#141](https://github.com/qlan-ro/mainframe/issues/141) [#142](https://github.com/qlan-ro/mainframe/issues/142) [#144](https://github.com/qlan-ro/mainframe/issues/144))
  - **[#133](https://github.com/qlan-ro/mainframe/issues/133)** Add canonical `normalizeTodos` utility (`todos/normalize.ts`) supporting `todoV1` (TodoWrite), `taskV2` (TaskCreate/TaskUpdate/TaskStop), and `codexTodoList` sources. Wire V2 task events into Claude adapter's `onTodoUpdate` so `chat.todos` reflects V2 task progress. Add 17 tests covering all sources and edge cases.
  - **[#141](https://github.com/qlan-ro/mainframe/issues/141)** Fix thinking indicator disappearing prematurely: Claude CLI emits `result` events for subagent (Task/Agent) turns carrying `parent_tool_use_id`; these were being routed to `onResult()` which flipped `processState` to `'idle'` while the parent session was still working. Subagent result events are now dropped at the event handler level. Add 3 regression tests.
  - **[#142](https://github.com/qlan-ro/mainframe/issues/142)** Add Find-in-Chat: `Cmd+F` / `Ctrl+F` while the chat thread is focused slides down a find bar with live-filter (80ms debounce), match counter, prev/next navigation, and `Esc` to close. Implemented via `FindBar.tsx` and `find-in-chat` zustand store.
  - **[#144](https://github.com/qlan-ro/mainframe/issues/144)** Fix Codex `todoList` items silently dropped: `TodoListItem` was defined in types but missing from both the `ThreadItem` union and the `item/completed` switch. Added the union member and a `todoList` case that normalizes items via `onTodoUpdate`. Add 3 tests.

- [#283](https://github.com/qlan-ro/mainframe/pull/283) [`c7948ed`](https://github.com/qlan-ro/mainframe/commit/c7948edae8accdf3a282a3d92bc63594991fb416) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Push tunnel status and file changes over WebSocket so the renderer reacts in real-time without polling or reopening settings. The RemoteAccessSection now updates immediately when a tunnel becomes DNS-verified, and the editor auto-reloads (or shows a "File changed on disk" banner with dirty state) when an agent modifies an open file.

  Also fix a long-standing bug where files opened from Edit/Write tool cards (which use absolute worktree paths) skipped `context.updated` subscriptions entirely — the editor and diff views now classify "external" by checking against known project/worktree bases instead of by the path's leading slash, so agent edits inside a worktree refresh open editors regardless of how the file was opened.

### Patch Changes

- [#278](https://github.com/qlan-ro/mainframe/pull/278) [`c01877a`](https://github.com/qlan-ro/mainframe/commit/c01877ac08589910b4762b2b3f368062608f7d35) Thanks [@doruchiulan](https://github.com/doruchiulan)! - fix(desktop): four UX fixes — transient update errors, sessions sidebar header layout, long user message collapsing, and composer double scrollbar
  - [#136](https://github.com/qlan-ro/mainframe/issues/136): Transient auto-updater errors (network loss, DNS, 5xx, rate limits) no longer surface as a persistent error banner; logged at warn instead.
  - [#138](https://github.com/qlan-ro/mainframe/issues/138): Sessions sidebar project group header row now uses a fixed-width right cluster so the project name never reflows when action buttons appear on hover.
  - [#139](https://github.com/qlan-ro/mainframe/issues/139): User message bubbles longer than 600 characters are clamped to 6 lines with a "Read more / Show less" toggle.
  - [#140](https://github.com/qlan-ro/mainframe/issues/140): Composer card caps at 14 lines via `maxHeight: 14lh`, uses `overflow-hidden` on the outer card to eliminate the double scrollbar, and sets explicit `lineHeight`/`padding` on the textarea to fix cursor offset on paste.

- [#283](https://github.com/qlan-ro/mainframe/pull/283) [`c7948ed`](https://github.com/qlan-ro/mainframe/commit/c7948edae8accdf3a282a3d92bc63594991fb416) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Improve Quick Tunnel UX so "ready" only appears when the tunnel is actually reachable. The settings panel now distinguishes three live states driven by `tunnel:status` events: **Verifying DNS…** (cloudflared registered the connection but DNS hasn't propagated yet — yellow spinner, no pairing), **Ready** (DNS verified — green dot, pairing available), and **Unreachable** (DNS check timed out — yellow dot, "DNS not yet propagated" warning, Re-check button, pairing disabled). Also bump the daemon's DNS verification budget from 15s to 45s since trycloudflare.com URLs routinely take 20–30s to propagate on first start.

- [#283](https://github.com/qlan-ro/mainframe/pull/283) [`c7948ed`](https://github.com/qlan-ro/mainframe/commit/c7948edae8accdf3a282a3d92bc63594991fb416) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Surface live tunnel status in the Named Tunnel section. Both Named and Quick tunnels now share the same status hook (`useTunnelStatus`), the same status pill (gray when idle, yellow spinner while verifying, green when ready, yellow when DNS-unreachable), and the same Start/Stop semantics. Save errors are surfaced inline. The Quick Tunnel section is hidden when a token is configured (it controls the same underlying tunnel and was confusing duplication). Daemon `tunnel:status` events now carry a `label` so subscribers can filter, and `/api/tunnel/start` falls back to the persisted token + URL when called with no body — fixing a bug where clicking Start on a configured named tunnel spawned a quick tunnel instead. The Start/Stop button label was also flipping to "Stopping…" while a start was in flight; it now reflects the in-flight action correctly.

- [#283](https://github.com/qlan-ro/mainframe/pull/283) [`c7948ed`](https://github.com/qlan-ro/mainframe/commit/c7948edae8accdf3a282a3d92bc63594991fb416) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix `file:changed` not refreshing the editor for paths the daemon resolved through a symlink (e.g. `/tmp` → `/private/tmp` on macOS). The daemon now sends a `subscribe:file:ack` event back to the requesting client carrying both the requested and resolved path; the editor accepts `file:changed` broadcasts that match either.

- [#279](https://github.com/qlan-ro/mainframe/pull/279) [`3ac3bbc`](https://github.com/qlan-ro/mainframe/commit/3ac3bbca495c40fbe6682f26b3fa7e1a50460a0d) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix terminal cwd resolving to / on mount and make terminals project-scoped.

- Updated dependencies [[`cf58806`](https://github.com/qlan-ro/mainframe/commit/cf58806a5edb7c812b727f54218d5aab3b1b7f1f), [`1a4dd2f`](https://github.com/qlan-ro/mainframe/commit/1a4dd2f641256d447fc029ffec4c5a513fa17b2c), [`c7948ed`](https://github.com/qlan-ro/mainframe/commit/c7948edae8accdf3a282a3d92bc63594991fb416), [`c7948ed`](https://github.com/qlan-ro/mainframe/commit/c7948edae8accdf3a282a3d92bc63594991fb416), [`c7948ed`](https://github.com/qlan-ro/mainframe/commit/c7948edae8accdf3a282a3d92bc63594991fb416), [`c7948ed`](https://github.com/qlan-ro/mainframe/commit/c7948edae8accdf3a282a3d92bc63594991fb416)]:
  - @qlan-ro/mainframe-core@0.17.0
  - @qlan-ro/mainframe-types@0.17.0


### Patch Changes

- [#283](https://github.com/qlan-ro/mainframe/pull/283) [`c7948ed`](https://github.com/qlan-ro/mainframe/commit/c7948edae8accdf3a282a3d92bc63594991fb416) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Surface live tunnel status in the Named Tunnel section. Both Named and Quick tunnels now share the same status hook (`useTunnelStatus`), the same status pill (gray when idle, yellow spinner while verifying, green when ready, yellow when DNS-unreachable), and the same Start/Stop semantics. Save errors are surfaced inline. The Quick Tunnel section is hidden when a token is configured (it controls the same underlying tunnel and was confusing duplication). Daemon `tunnel:status` events now carry a `label` so subscribers can filter, and `/api/tunnel/start` falls back to the persisted token + URL when called with no body — fixing a bug where clicking Start on a configured named tunnel spawned a quick tunnel instead. The Start/Stop button label was also flipping to "Stopping…" while a start was in flight; it now reflects the in-flight action correctly.

- [#283](https://github.com/qlan-ro/mainframe/pull/283) [`c7948ed`](https://github.com/qlan-ro/mainframe/commit/c7948edae8accdf3a282a3d92bc63594991fb416) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix `file:changed` not refreshing the editor for paths the daemon resolved through a symlink (e.g. `/tmp` → `/private/tmp` on macOS). The daemon now sends a `subscribe:file:ack` event back to the requesting client carrying both the requested and resolved path; the editor accepts `file:changed` broadcasts that match either.


## 0.16.1


### Patch Changes

- Updated dependencies []:
  - @qlan-ro/mainframe-types@0.16.1


### Patch Changes

- [#276](https://github.com/qlan-ro/mainframe/pull/276) [`891c685`](https://github.com/qlan-ro/mainframe/commit/891c685e4e00a4f77e779ae6520b4453cfe644ad) Thanks [@doruchiulan](https://github.com/doruchiulan)! - fix(desktop): polish BashCard and SearchCard layouts
  - BashCard: drop the JS-level 80-char hard truncation; let CSS `truncate` handle overflow responsively so commands fill the available row width before getting an ellipsis. Tooltip still shows the full command on hover.
  - SearchCard: header now renders `Grep · "pattern"` (toolName plus pattern, monospaced and truncatable). The path moves to its own subheader line wrapped in a Radix tooltip showing the full path on hover.

- Updated dependencies []:
  - @qlan-ro/mainframe-types@0.16.1
  - @qlan-ro/mainframe-core@0.16.1


## 0.16.0


### Minor Changes

- [#262](https://github.com/qlan-ro/mainframe/pull/262) [`1842f64`](https://github.com/qlan-ro/mainframe/commit/1842f642656bf5db1e3e3239c1277579e4fb9cf8) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Codex tools now render with the same unified cards as Claude. The Codex event-mapper translates Codex-native item types into Claude-shaped tool_use blocks: commandExecution → Bash, fileChange → per-file Edit/Write with parsed unified-diff (structuredPatch), mcpToolCall → mcp**<server>**<tool> for the MCPToolCard wildcard. Codex adapter declares todo_list as hidden (parity with Claude TodoWrite — TasksSection integration tracked separately).

- [#270](https://github.com/qlan-ro/mainframe/pull/270) [`8156814`](https://github.com/qlan-ro/mainframe/commit/815681439090f483fb31d1715d83f520992a3112) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Render context-compaction events as a centered "Context compacted" pill instead of a plain system text bubble. Adds `{ type: 'compaction' }` to MessageContent / DisplayContent and a `CompactionPill` component used by `SystemMessage`. Live and history-replay paths both emit the new shape. As a small parallel change, `AssistantMessage.Fallback` now routes through the shared `renderToolCard` registry so tools without an explicit Tool UI registration still get their proper card.

- [#268](https://github.com/qlan-ro/mainframe/pull/268) [`065765f`](https://github.com/qlan-ro/mainframe/commit/065765f4500db6fd4ef89d0750132b336ae24b53) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Nest subagent activity inside the parent's Task card on both live stream and history reload.

  Replaces the prompt-suppression patches in PRs [#264](https://github.com/qlan-ro/mainframe/issues/264) and [#267](https://github.com/qlan-ro/mainframe/issues/267) with a uniform rule: every Claude CLI stream-json event with `parent_tool_use_id != null` is **inlined** into the parent assistant message that owns the matching `Agent`/`Task` `tool_use`, and each inlined block is **tagged** with `parentToolUseId`. The display pipeline's `groupTaskChildren` then wraps anything tagged with the Agent's id into a `_TaskGroup`, and `TaskGroupCard` renders the new child kinds (text, thinking, skill_loaded) alongside the existing tool_call children. The dispatch prompt renders as an intro line at the top of the expanded card body.

  History reload mirrors the live behavior: the subagent JSONL collectors now also extract text and thinking blocks (in addition to tool_use and tool_result), and every inlined block carries `parentToolUseId` so the same display pipeline produces identical output. Parent-level skill loads continue to surface at the chat root; subagent-context skill loads render as inner pills inside the Task card.

  New `SessionSink.onSubagentChild(parentToolUseId, blocks)` method in `@qlan-ro/mainframe-types` is the entry point for subagent-tagged blocks. Internal-only API; no migration needed for adapters that don't emit subagent events.

- [#262](https://github.com/qlan-ro/mainframe/pull/262) [`1842f64`](https://github.com/qlan-ro/mainframe/commit/1842f642656bf5db1e3e3239c1277579e4fb9cf8) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Tool card foundations: daemon adapter is now single source of truth for hidden tools. Desktop drops two hardcoded HIDDEN lists, filters via toolCall.category. CollapsibleToolCard gains hideToggle prop and renders subHeader in both open and closed states.

### Patch Changes

- [#262](https://github.com/qlan-ro/mainframe/pull/262) [`1842f64`](https://github.com/qlan-ro/mainframe/commit/1842f642656bf5db1e3e3239c1277579e4fb9cf8) Thanks [@doruchiulan](https://github.com/doruchiulan)! - fix(core): resolve provider default model and permissionMode in plugin chat service

- [#262](https://github.com/qlan-ro/mainframe/pull/262) [`1842f64`](https://github.com/qlan-ro/mainframe/commit/1842f642656bf5db1e3e3239c1277579e4fb9cf8) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Render Codex-generated images inline in the chat. Codex's `imageGeneration` thread item carries the PNG bytes as base64 in a `result` field (camelCase fields, not snake_case as previously typed); the event-mapper now decodes that inline payload directly and falls back to reading `savedPath` from disk only if the inline result is missing. The display pipeline's `convertAssistantContent` was also missing an `image` case, so even properly emitted assistant image blocks were being dropped before reaching the UI; that branch is now wired up. Image thumbs in assistant messages also no longer force right-justification.

- Updated dependencies [[`8156814`](https://github.com/qlan-ro/mainframe/commit/815681439090f483fb31d1715d83f520992a3112), [`1842f64`](https://github.com/qlan-ro/mainframe/commit/1842f642656bf5db1e3e3239c1277579e4fb9cf8), [`065765f`](https://github.com/qlan-ro/mainframe/commit/065765f4500db6fd4ef89d0750132b336ae24b53), [`1842f64`](https://github.com/qlan-ro/mainframe/commit/1842f642656bf5db1e3e3239c1277579e4fb9cf8)]:
  - @qlan-ro/mainframe-types@0.16.0


### Minor Changes

- [#270](https://github.com/qlan-ro/mainframe/pull/270) [`8156814`](https://github.com/qlan-ro/mainframe/commit/815681439090f483fb31d1715d83f520992a3112) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Render context-compaction events as a centered "Context compacted" pill instead of a plain system text bubble. Adds `{ type: 'compaction' }` to MessageContent / DisplayContent and a `CompactionPill` component used by `SystemMessage`. Live and history-replay paths both emit the new shape. As a small parallel change, `AssistantMessage.Fallback` now routes through the shared `renderToolCard` registry so tools without an explicit Tool UI registration still get their proper card.

- [#268](https://github.com/qlan-ro/mainframe/pull/268) [`065765f`](https://github.com/qlan-ro/mainframe/commit/065765f4500db6fd4ef89d0750132b336ae24b53) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Nest subagent activity inside the parent's Task card on both live stream and history reload.

  Replaces the prompt-suppression patches in PRs [#264](https://github.com/qlan-ro/mainframe/issues/264) and [#267](https://github.com/qlan-ro/mainframe/issues/267) with a uniform rule: every Claude CLI stream-json event with `parent_tool_use_id != null` is **inlined** into the parent assistant message that owns the matching `Agent`/`Task` `tool_use`, and each inlined block is **tagged** with `parentToolUseId`. The display pipeline's `groupTaskChildren` then wraps anything tagged with the Agent's id into a `_TaskGroup`, and `TaskGroupCard` renders the new child kinds (text, thinking, skill_loaded) alongside the existing tool_call children. The dispatch prompt renders as an intro line at the top of the expanded card body.

  History reload mirrors the live behavior: the subagent JSONL collectors now also extract text and thinking blocks (in addition to tool_use and tool_result), and every inlined block carries `parentToolUseId` so the same display pipeline produces identical output. Parent-level skill loads continue to surface at the chat root; subagent-context skill loads render as inner pills inside the Task card.

  New `SessionSink.onSubagentChild(parentToolUseId, blocks)` method in `@qlan-ro/mainframe-types` is the entry point for subagent-tagged blocks. Internal-only API; no migration needed for adapters that don't emit subagent events.

- [#262](https://github.com/qlan-ro/mainframe/pull/262) [`1842f64`](https://github.com/qlan-ro/mainframe/commit/1842f642656bf5db1e3e3239c1277579e4fb9cf8) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Tool card foundations: daemon adapter is now single source of truth for hidden tools. Desktop drops two hardcoded HIDDEN lists, filters via toolCall.category. CollapsibleToolCard gains hideToggle prop and renders subHeader in both open and closed states.

- [#262](https://github.com/qlan-ro/mainframe/pull/262) [`1842f64`](https://github.com/qlan-ro/mainframe/commit/1842f642656bf5db1e3e3239c1277579e4fb9cf8) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Pill family of tool cards: U12 mobile SkillLoadedCard port + adds `skill_loaded` content type. U14 WorktreeStatusPill (EnterWorktree, ExitWorktree). U15 MCPToolCard (wildcard for `mcp__*`). U16 SchedulePill (ScheduleWakeup, CronCreate, CronDelete, CronList, Monitor). All share the centered rounded-full pill shape from SkillLoadedCard.

- [#262](https://github.com/qlan-ro/mainframe/pull/262) [`1842f64`](https://github.com/qlan-ro/mainframe/commit/1842f642656bf5db1e3e3239c1277579e4fb9cf8) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Unified chat-stream tool cards (U1-U11). Status dot moves to trailing slot. Drop Maximize2/Minimize2 toggle (whole row clickable). Outer border on compact variants. Edit/Write get Pencil action icon prepended to FileTypeIcon. Read swaps Eye → FileText + "Read" label. Search restructures pattern into subheader. TaskCard moves description to subheader with 600-char prompt tooltip. Mobile gains full content for Read/Search/Plan/AskUserQuestion/Default cards (mobile package is shipped separately as a submodule).

### Patch Changes

- [#262](https://github.com/qlan-ro/mainframe/pull/262) [`1842f64`](https://github.com/qlan-ro/mainframe/commit/1842f642656bf5db1e3e3239c1277579e4fb9cf8) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Markdown code blocks: header (language label + Copy button) and code body now share one visual surface. Drops the divider line and lighter header background.

- [#274](https://github.com/qlan-ro/mainframe/pull/274) [`47b6899`](https://github.com/qlan-ro/mainframe/commit/47b689973c6d150f4eba90638b1571185c96a4c7) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Follow-up to [#271](https://github.com/qlan-ro/mainframe/issues/271): the original 1px nudge did not actually defeat assistant-ui's autoScroll. Tracing `useThreadViewportAutoScroll.js`: the ResizeObserver callback reads `isAtBottom` from a Zustand store, and the store is only updated by the scroll event handler. Programmatic `scrollTop = X` queues the scroll event asynchronously — so the resize fires first with the stale `isAtBottom = true`, autoScroll snaps to bottom, and the just-expanded pill flies off-screen anyway. Live repro: pill viewport top went 482.5 → -5.5 (-488 px). Fix: nudge 2px (safer than 1px against sub-pixel scrollTop) AND synchronously dispatch a `scroll` event so assistant-ui's handler updates the store BEFORE the resize callback consults it. After fix: pill top 482.5 → 484.5 (+2 px, just the nudge), scrollTop 207.5 → 205.5, autoScroll skipped.

- [#271](https://github.com/qlan-ro/mainframe/pull/271) [`27908ed`](https://github.com/qlan-ro/mainframe/commit/27908ed215fcff3e52fa8fdc96aa0e0684a032e3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix expandable cards/pills jumping off-screen when toggled near the chat bottom. Adds `useExpandable` hook that nudges the chat scroller up by 1px before `setOpen` when the user is at the bottom — defeats assistant-ui's `isAtBottom < 1` autoScroll check, so the browser keeps the pill anchored to its viewport position while the new body extends downward. No JS counter-scroll, single paint, no flash. Wired into `CollapsibleToolCard` (covers Bash/Edit/Write/Read/Plan/Default/AskUserQuestion), `MCPToolCard`, `SchedulePill`, `SkillLoadedCard`, and `TaskGroupCard`. Load-bearing detail: the 1px nudge is tied to assistant-ui's `isAtBottom` threshold — verify still works on future assistant-ui upgrades.

- [#262](https://github.com/qlan-ro/mainframe/pull/262) [`1842f64`](https://github.com/qlan-ro/mainframe/commit/1842f642656bf5db1e3e3239c1277579e4fb9cf8) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Render Codex-generated images inline in the chat. Codex's `imageGeneration` thread item carries the PNG bytes as base64 in a `result` field (camelCase fields, not snake_case as previously typed); the event-mapper now decodes that inline payload directly and falls back to reading `savedPath` from disk only if the inline result is missing. The display pipeline's `convertAssistantContent` was also missing an `image` case, so even properly emitted assistant image blocks were being dropped before reaching the UI; that branch is now wired up. Image thumbs in assistant messages also no longer force right-justification.

- [#272](https://github.com/qlan-ro/mainframe/pull/272) [`487ef61`](https://github.com/qlan-ro/mainframe/commit/487ef61c22cf8803a92166dfe5a00915b906f855) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Bundle of small chat-rendering polish:
  - `ClickableFilePath` becomes `<span role="button">` with keydown handler instead of `<button>`, fixing the React hydration warning when nested inside another button (e.g. a tool-card header).
  - Markdown code blocks render header inside the same container as the body (single border, copy icon always visible), fixing double-border and inconsistent header positioning.
  - `SyntaxHighlightedCode` strips Shiki's default `<pre>` border/radius so it inherits the outer container chrome.
  - `SearchCard` subheader aligns to 35px (icon column + padding) and the result divider is full-width.
  - `WorktreeStatusPill` uses `my-2` for vertical rhythm parity with the rest of the pill family.
- Updated dependencies [[`1842f64`](https://github.com/qlan-ro/mainframe/commit/1842f642656bf5db1e3e3239c1277579e4fb9cf8), [`8156814`](https://github.com/qlan-ro/mainframe/commit/815681439090f483fb31d1715d83f520992a3112), [`1842f64`](https://github.com/qlan-ro/mainframe/commit/1842f642656bf5db1e3e3239c1277579e4fb9cf8), [`065765f`](https://github.com/qlan-ro/mainframe/commit/065765f4500db6fd4ef89d0750132b336ae24b53), [`1842f64`](https://github.com/qlan-ro/mainframe/commit/1842f642656bf5db1e3e3239c1277579e4fb9cf8), [`1842f64`](https://github.com/qlan-ro/mainframe/commit/1842f642656bf5db1e3e3239c1277579e4fb9cf8), [`1842f64`](https://github.com/qlan-ro/mainframe/commit/1842f642656bf5db1e3e3239c1277579e4fb9cf8)]:
  - @qlan-ro/mainframe-core@0.16.0
  - @qlan-ro/mainframe-types@0.16.0


### Minor Changes

- [#270](https://github.com/qlan-ro/mainframe/pull/270) [`8156814`](https://github.com/qlan-ro/mainframe/commit/815681439090f483fb31d1715d83f520992a3112) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Render context-compaction events as a centered "Context compacted" pill instead of a plain system text bubble. Adds `{ type: 'compaction' }` to MessageContent / DisplayContent and a `CompactionPill` component used by `SystemMessage`. Live and history-replay paths both emit the new shape. As a small parallel change, `AssistantMessage.Fallback` now routes through the shared `renderToolCard` registry so tools without an explicit Tool UI registration still get their proper card.

- [#268](https://github.com/qlan-ro/mainframe/pull/268) [`065765f`](https://github.com/qlan-ro/mainframe/commit/065765f4500db6fd4ef89d0750132b336ae24b53) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Nest subagent activity inside the parent's Task card on both live stream and history reload.

  Replaces the prompt-suppression patches in PRs [#264](https://github.com/qlan-ro/mainframe/issues/264) and [#267](https://github.com/qlan-ro/mainframe/issues/267) with a uniform rule: every Claude CLI stream-json event with `parent_tool_use_id != null` is **inlined** into the parent assistant message that owns the matching `Agent`/`Task` `tool_use`, and each inlined block is **tagged** with `parentToolUseId`. The display pipeline's `groupTaskChildren` then wraps anything tagged with the Agent's id into a `_TaskGroup`, and `TaskGroupCard` renders the new child kinds (text, thinking, skill_loaded) alongside the existing tool_call children. The dispatch prompt renders as an intro line at the top of the expanded card body.

  History reload mirrors the live behavior: the subagent JSONL collectors now also extract text and thinking blocks (in addition to tool_use and tool_result), and every inlined block carries `parentToolUseId` so the same display pipeline produces identical output. Parent-level skill loads continue to surface at the chat root; subagent-context skill loads render as inner pills inside the Task card.

  New `SessionSink.onSubagentChild(parentToolUseId, blocks)` method in `@qlan-ro/mainframe-types` is the entry point for subagent-tagged blocks. Internal-only API; no migration needed for adapters that don't emit subagent events.

### Patch Changes

- [#262](https://github.com/qlan-ro/mainframe/pull/262) [`1842f64`](https://github.com/qlan-ro/mainframe/commit/1842f642656bf5db1e3e3239c1277579e4fb9cf8) Thanks [@doruchiulan](https://github.com/doruchiulan)! - fix(core): resolve provider default model and permissionMode in plugin chat service

- [#262](https://github.com/qlan-ro/mainframe/pull/262) [`1842f64`](https://github.com/qlan-ro/mainframe/commit/1842f642656bf5db1e3e3239c1277579e4fb9cf8) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Pill family of tool cards: U12 mobile SkillLoadedCard port + adds `skill_loaded` content type. U14 WorktreeStatusPill (EnterWorktree, ExitWorktree). U15 MCPToolCard (wildcard for `mcp__*`). U16 SchedulePill (ScheduleWakeup, CronCreate, CronDelete, CronList, Monitor). All share the centered rounded-full pill shape from SkillLoadedCard.


## 0.15.2


### Patch Changes

- [#263](https://github.com/qlan-ro/mainframe/pull/263) [`951d249`](https://github.com/qlan-ro/mainframe/commit/951d24954be02a58d4abfec90368de98aea7d498) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Stop synthesizing duplicate "Using skill" cards from subagent JSONLs on history replay. Each subagent (Task/Agent tool) writes its own `Base directory for this skill: …` isMeta entry; live mode never surfaces those at the parent level, so promoting them on replay produced ghost SkillLoadedCards that never appeared during the live session. Skill synthesis now skips entries from subagent files and sidechain entries.

- [#264](https://github.com/qlan-ro/mainframe/pull/264) [`fad6ea5`](https://github.com/qlan-ro/mainframe/commit/fad6ea5b2fb6b063ab59eb56a8fc89d16c715e6a) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Stop the duplicate "subagent prompt" pill in live Claude sessions. CLI 2.1.118+ normalizes `agent_progress` events into top-level stream-json messages with `parent_tool_use_id` set; the subagent's first event is a string-content user message that just restates the dispatch prompt — the same text already rendered by the parent's Task card from `Agent.input.prompt`. The Claude event handler now drops just that one event (string content with `parent_tool_use_id` set and no CLI-internal tags). Subagent skill loads, text/thinking, tool_use and tool_result blocks all flow through unchanged.

- Updated dependencies []:
  - @qlan-ro/mainframe-types@0.15.2


### Patch Changes

- Updated dependencies [[`951d249`](https://github.com/qlan-ro/mainframe/commit/951d24954be02a58d4abfec90368de98aea7d498), [`fad6ea5`](https://github.com/qlan-ro/mainframe/commit/fad6ea5b2fb6b063ab59eb56a8fc89d16c715e6a)]:
  - @qlan-ro/mainframe-core@0.15.2
  - @qlan-ro/mainframe-types@0.15.2


## 0.15.1


### Patch Changes

- [#259](https://github.com/qlan-ro/mainframe/pull/259) [`f0f958d`](https://github.com/qlan-ro/mainframe/commit/f0f958d47cec4a52695aa60b6d9cd4ec6ebf53f3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - fix(claude): drop sidechain entries from history loader so subagent dispatch prompts no longer render as ghost user bubbles in the parent thread. Skill-loaded synthesis still runs first, so user-typed `/skill` invocations are preserved.

- [`eace2d6`](https://github.com/qlan-ro/mainframe/commit/eace2d648157ac64f437b5f1f70e37d65abf3f46) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Detect PR mutation commands (gh pr edit/ready/merge/close/reopen/comment/review and GitLab/Azure equivalents) so the PR badge appears when the agent mutates a PR, not only when it creates one.

- [#257](https://github.com/qlan-ro/mainframe/pull/257) [`ec184da`](https://github.com/qlan-ro/mainframe/commit/ec184da0ba81b6c34104838b7e91ed600979e24b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Stop hammering deleted worktrees with git polls. When a worktree is removed, chats bound to it are now flagged so `getEffectivePath` returns null (routes 404 cleanly) and the StatusBar pauses its branch/status poll instead of throwing `GitConstructError` on every tick.

- Updated dependencies []:
  - @qlan-ro/mainframe-types@0.15.1


### Patch Changes

- [#258](https://github.com/qlan-ro/mainframe/pull/258) [`a2e0d90`](https://github.com/qlan-ro/mainframe/commit/a2e0d909408f2f742a87a15f1265d147643d445c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix sidebar project filter drifting out of sync with the open chat. When the active chat changes (search palette, toast click, tab switch, daemon-driven activation, runtime thread switch), the filter is now cleared if the new chat lives in a different project, so the badge no longer points at a project the user is not viewing.

- [`e6c5ff1`](https://github.com/qlan-ro/mainframe/commit/e6c5ff14ed2a6fd554c5870db101d33aa4c5d741) Thanks [@doruchiulan](https://github.com/doruchiulan)! - fix(editor): apply InlineCommentWidget width after Monaco's addZone, not before. Monaco's view-zones implementation sets `domNode.style.width = '100%'` inside `_addZone`, clobbering the contentWidth-based width we were setting beforehand. The first widget happened to get corrected by a later layout event; subsequent widgets stayed at full width. Width is now re-applied after addZone, and an `onDidContentSizeChange` listener keeps every open widget in sync when a scrollbar toggles.

- [#257](https://github.com/qlan-ro/mainframe/pull/257) [`ec184da`](https://github.com/qlan-ro/mainframe/commit/ec184da0ba81b6c34104838b7e91ed600979e24b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Stop hammering deleted worktrees with git polls. When a worktree is removed, chats bound to it are now flagged so `getEffectivePath` returns null (routes 404 cleanly) and the StatusBar pauses its branch/status poll instead of throwing `GitConstructError` on every tick.

- Updated dependencies [[`f0f958d`](https://github.com/qlan-ro/mainframe/commit/f0f958d47cec4a52695aa60b6d9cd4ec6ebf53f3), [`eace2d6`](https://github.com/qlan-ro/mainframe/commit/eace2d648157ac64f437b5f1f70e37d65abf3f46), [`ec184da`](https://github.com/qlan-ro/mainframe/commit/ec184da0ba81b6c34104838b7e91ed600979e24b)]:
  - @qlan-ro/mainframe-core@0.15.1
  - @qlan-ro/mainframe-types@0.15.1


## 0.15.0


### Minor Changes

- [#251](https://github.com/qlan-ro/mainframe/pull/251) [`f065b53`](https://github.com/qlan-ro/mainframe/commit/f065b53a7d5a2e5591f361ebab96eab2ea539163) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add Settings → Notifications page with per-category OS notification toggles.

  Three toggle groups — Chat Notifications (task complete, session error), Permission Request Notifications (tool request, user question, plan approval), and Other (plugin notifications) — let users suppress OS notifications per event type without affecting in-app state, toasts, or badges. Settings are persisted via the existing general settings API as a JSON-serialized value.

### Patch Changes

- [#254](https://github.com/qlan-ro/mainframe/pull/254) [`cc78f1a`](https://github.com/qlan-ro/mainframe/commit/cc78f1a1159d9c8c3f0fce9d95279c50515be80b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix spurious empty user bubble in Explore agent / Task tool subagent threads.

  Bare `<command-name>` CLI echoes (no accompanying `<command-message>` tag) are
  now suppressed in `convertUserContent` instead of being synthesized into a
  `/commandName` bubble. An additional guard in `convertGroupedToDisplay` drops
  user messages whose display content and metadata are both empty, preventing any
  residual empty bubble from reaching the client.

  User-typed `/skill-name` invocations are unaffected — they always carry a
  `<command-message>` tag alongside `<command-name>` and continue to render
  correctly.

- Updated dependencies [[`f065b53`](https://github.com/qlan-ro/mainframe/commit/f065b53a7d5a2e5591f361ebab96eab2ea539163)]:
  - @qlan-ro/mainframe-types@0.15.0


### Minor Changes

- [#249](https://github.com/qlan-ro/mainframe/pull/249) [`4b546c4`](https://github.com/qlan-ro/mainframe/commit/4b546c49de3e6d370f44b8a74eef79619118307c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Chat quote support: highlight any text in the chat thread to surface a floating "Quote" button that prepends `> ` to each line and appends it to the composer. Find-in-path dialog widened to match the command palette width.

- [#253](https://github.com/qlan-ro/mainframe/pull/253) [`d85984e`](https://github.com/qlan-ro/mainframe/commit/d85984e4671e79ad429d1c0ffc21a5ac3a181b9d) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Show a spinner while messages load on app startup and session switch. The chat panel now displays a centered Loader2 indicator instead of a blank area whenever `getChatMessages` is in flight, and the app-level center panel shows a loading state during the initial data fetch.

- [#251](https://github.com/qlan-ro/mainframe/pull/251) [`f065b53`](https://github.com/qlan-ro/mainframe/commit/f065b53a7d5a2e5591f361ebab96eab2ea539163) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add Settings → Notifications page with per-category OS notification toggles.

  Three toggle groups — Chat Notifications (task complete, session error), Permission Request Notifications (tool request, user question, plan approval), and Other (plugin notifications) — let users suppress OS notifications per event type without affecting in-app state, toasts, or badges. Settings are persisted via the existing general settings API as a JSON-serialized value.

- [#250](https://github.com/qlan-ro/mainframe/pull/250) [`de23db7`](https://github.com/qlan-ro/mainframe/commit/de23db741b0168e01fb40bda6f1e1c9fe321cca2) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add drag-to-capture region selection in the sandbox preview tab. Users can activate "Region capture" mode (Frame icon in the toolbar), drag a rectangle over the webview, and optionally annotate the capture before adding it to the composer. The annotation appears in the capture preamble when the message is sent.

### Patch Changes

- [#255](https://github.com/qlan-ro/mainframe/pull/255) [`57c867b`](https://github.com/qlan-ro/mainframe/commit/57c867b54ec6a715e60b0ccddf529f4cb8b794dc) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Pin action button bars in Quick and Full todo dialogs to the bottom so they stay visible while scrolling long forms.

- Updated dependencies [[`cc78f1a`](https://github.com/qlan-ro/mainframe/commit/cc78f1a1159d9c8c3f0fce9d95279c50515be80b), [`f065b53`](https://github.com/qlan-ro/mainframe/commit/f065b53a7d5a2e5591f361ebab96eab2ea539163)]:
  - @qlan-ro/mainframe-core@0.15.0
  - @qlan-ro/mainframe-types@0.15.0


### Minor Changes

- [#251](https://github.com/qlan-ro/mainframe/pull/251) [`f065b53`](https://github.com/qlan-ro/mainframe/commit/f065b53a7d5a2e5591f361ebab96eab2ea539163) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add Settings → Notifications page with per-category OS notification toggles.

  Three toggle groups — Chat Notifications (task complete, session error), Permission Request Notifications (tool request, user question, plan approval), and Other (plugin notifications) — let users suppress OS notifications per event type without affecting in-app state, toasts, or badges. Settings are persisted via the existing general settings API as a JSON-serialized value.


## 0.14.0


### Minor Changes

- [#245](https://github.com/qlan-ro/mainframe/pull/245) [`9a51653`](https://github.com/qlan-ro/mainframe/commit/9a51653c3b2eb14731c62996f616bd5f238a9ddf) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add multi-zone plugin support — one plugin can now register multiple UI panels simultaneously.
  - `PluginManifest.ui` accepts both the legacy single-object shape and a new array form; both are validated by Zod and normalized internally
  - `PluginUIContext.addPanel()` now returns a stable `panelId` string for targeted removal
  - `PluginUIContext.removePanel(id?)` removes a specific panel by id, or all panels for the plugin when called without an id
  - Plugin layout store keys contributions by `(pluginId, panelId)` to support multiple panels per plugin
  - Builtin todos plugin migrated to demonstrate multi-zone: fullview Kanban board + right-top quick-add sidebar

### Patch Changes

- [#243](https://github.com/qlan-ro/mainframe/pull/243) [`1367009`](https://github.com/qlan-ro/mainframe/commit/1367009dbc2c676bef18ff2ce13c087d19a99e95) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Make `asyncHandler` return its wrapped Promise so tests can properly `await` route handlers. Previously the wrapper used a fire-and-forget `.catch(next)` which discarded the Promise, forcing tests to rely on a 50ms `setTimeout`-based polyfill that raced against `listFilesWithRipgrep`'s subprocess spawn and flaked under load. Server behavior is unchanged (Express ignores the handler's return value).

- [#247](https://github.com/qlan-ro/mainframe/pull/247) [`1ff74d5`](https://github.com/qlan-ro/mainframe/commit/1ff74d57b931dd787559a72b508d5140cdb1411b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Replace skill-injection grey bubble with a collapsible SkillLoadedCard
  - Add `skill_loaded` content block type to `MessageContent` and `DisplayContent`
  - Add `onSkillLoaded` to `SessionSink`; parse skill name, path, and content from the CLI-injected user-event text (`<skill-format>true</skill-format>`)
  - Suppress `onCliMessage` for skill-injection text; emit `onSkillLoaded` + `onSkillFile` instead
  - Cache the authoritative path extracted from the text so the `Skill` tool_use branch reuses it
  - Wire `onSkillLoaded` through `event-handler.ts` as a transient system message with a `skill_loaded` block
  - Pass `skill_loaded` blocks through `display-pipeline.ts` and `convert-message.ts` via message metadata
  - Render skill messages as a `SkillLoadedCard` (collapsible, `defaultOpen={false}`) in `SystemMessage.tsx`
  - New `SkillLoadedCard.tsx`: Zap icon + `/skillName` header with path tooltip; markdown body inside `max-h-[480px]` scrollable pane
  - Preserve user-typed `/skill-name` (and `/skill-name args`) bubbles: display-pipeline now synthesizes a readable `/cmd args` bubble from the CLI's `<command-name>`/`<command-args>` echo instead of dropping the entry

- Updated dependencies [[`1ff74d5`](https://github.com/qlan-ro/mainframe/commit/1ff74d57b931dd787559a72b508d5140cdb1411b), [`9a51653`](https://github.com/qlan-ro/mainframe/commit/9a51653c3b2eb14731c62996f616bd5f238a9ddf)]:
  - @qlan-ro/mainframe-types@0.14.0


### Patch Changes

- [#247](https://github.com/qlan-ro/mainframe/pull/247) [`1ff74d5`](https://github.com/qlan-ro/mainframe/commit/1ff74d57b931dd787559a72b508d5140cdb1411b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Replace skill-injection grey bubble with a collapsible SkillLoadedCard
  - Add `skill_loaded` content block type to `MessageContent` and `DisplayContent`
  - Add `onSkillLoaded` to `SessionSink`; parse skill name, path, and content from the CLI-injected user-event text (`<skill-format>true</skill-format>`)
  - Suppress `onCliMessage` for skill-injection text; emit `onSkillLoaded` + `onSkillFile` instead
  - Cache the authoritative path extracted from the text so the `Skill` tool_use branch reuses it
  - Wire `onSkillLoaded` through `event-handler.ts` as a transient system message with a `skill_loaded` block
  - Pass `skill_loaded` blocks through `display-pipeline.ts` and `convert-message.ts` via message metadata
  - Render skill messages as a `SkillLoadedCard` (collapsible, `defaultOpen={false}`) in `SystemMessage.tsx`
  - New `SkillLoadedCard.tsx`: Zap icon + `/skillName` header with path tooltip; markdown body inside `max-h-[480px]` scrollable pane
  - Preserve user-typed `/skill-name` (and `/skill-name args`) bubbles: display-pipeline now synthesizes a readable `/cmd args` bubble from the CLI's `<command-name>`/`<command-args>` echo instead of dropping the entry

- [#244](https://github.com/qlan-ro/mainframe/pull/244) [`92a984d`](https://github.com/qlan-ro/mainframe/commit/92a984db5156a722b57f063ea1a18fe96f137238) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix element inspect screenshot offset when Electron zoom is not 1.0 (Cmd+/-). The crop rect passed to `capturePage` is now scaled by the webview zoom factor so device-pixel coordinates align with CSS-pixel coordinates from `getBoundingClientRect`.

- [#245](https://github.com/qlan-ro/mainframe/pull/245) [`9a51653`](https://github.com/qlan-ro/mainframe/commit/9a51653c3b2eb14731c62996f616bd5f238a9ddf) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add multi-zone plugin support — one plugin can now register multiple UI panels simultaneously.
  - `PluginManifest.ui` accepts both the legacy single-object shape and a new array form; both are validated by Zod and normalized internally
  - `PluginUIContext.addPanel()` now returns a stable `panelId` string for targeted removal
  - `PluginUIContext.removePanel(id?)` removes a specific panel by id, or all panels for the plugin when called without an id
  - Plugin layout store keys contributions by `(pluginId, panelId)` to support multiple panels per plugin
  - Builtin todos plugin migrated to demonstrate multi-zone: fullview Kanban board + right-top quick-add sidebar

- [#246](https://github.com/qlan-ro/mainframe/pull/246) [`3ac285f`](https://github.com/qlan-ro/mainframe/commit/3ac285f95087916d80d90d3bc52cdf8329720bfb) Thanks [@doruchiulan](https://github.com/doruchiulan)! - feat(todos): show image preview thumbnails with remove button in Quick Todo and Todo Modal dialogs

- Updated dependencies [[`1367009`](https://github.com/qlan-ro/mainframe/commit/1367009dbc2c676bef18ff2ce13c087d19a99e95), [`1ff74d5`](https://github.com/qlan-ro/mainframe/commit/1ff74d57b931dd787559a72b508d5140cdb1411b), [`9a51653`](https://github.com/qlan-ro/mainframe/commit/9a51653c3b2eb14731c62996f616bd5f238a9ddf)]:
  - @qlan-ro/mainframe-core@0.14.0
  - @qlan-ro/mainframe-types@0.14.0


### Minor Changes

- [#245](https://github.com/qlan-ro/mainframe/pull/245) [`9a51653`](https://github.com/qlan-ro/mainframe/commit/9a51653c3b2eb14731c62996f616bd5f238a9ddf) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add multi-zone plugin support — one plugin can now register multiple UI panels simultaneously.
  - `PluginManifest.ui` accepts both the legacy single-object shape and a new array form; both are validated by Zod and normalized internally
  - `PluginUIContext.addPanel()` now returns a stable `panelId` string for targeted removal
  - `PluginUIContext.removePanel(id?)` removes a specific panel by id, or all panels for the plugin when called without an id
  - Plugin layout store keys contributions by `(pluginId, panelId)` to support multiple panels per plugin
  - Builtin todos plugin migrated to demonstrate multi-zone: fullview Kanban board + right-top quick-add sidebar

### Patch Changes

- [#247](https://github.com/qlan-ro/mainframe/pull/247) [`1ff74d5`](https://github.com/qlan-ro/mainframe/commit/1ff74d57b931dd787559a72b508d5140cdb1411b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Replace skill-injection grey bubble with a collapsible SkillLoadedCard
  - Add `skill_loaded` content block type to `MessageContent` and `DisplayContent`
  - Add `onSkillLoaded` to `SessionSink`; parse skill name, path, and content from the CLI-injected user-event text (`<skill-format>true</skill-format>`)
  - Suppress `onCliMessage` for skill-injection text; emit `onSkillLoaded` + `onSkillFile` instead
  - Cache the authoritative path extracted from the text so the `Skill` tool_use branch reuses it
  - Wire `onSkillLoaded` through `event-handler.ts` as a transient system message with a `skill_loaded` block
  - Pass `skill_loaded` blocks through `display-pipeline.ts` and `convert-message.ts` via message metadata
  - Render skill messages as a `SkillLoadedCard` (collapsible, `defaultOpen={false}`) in `SystemMessage.tsx`
  - New `SkillLoadedCard.tsx`: Zap icon + `/skillName` header with path tooltip; markdown body inside `max-h-[480px]` scrollable pane
  - Preserve user-typed `/skill-name` (and `/skill-name args`) bubbles: display-pipeline now synthesizes a readable `/cmd args` bubble from the CLI's `<command-name>`/`<command-args>` echo instead of dropping the entry


## 0.13.0


### Minor Changes

- [#240](https://github.com/qlan-ro/mainframe/pull/240) [`7e480e9`](https://github.com/qlan-ro/mainframe/commit/7e480e91d4ed02e07723fb2738ff937507e55c8c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Added an effort picker in the composer for Claude chats. Selected effort persists per chat and is passed as --effort on CLI spawn. Mid-session change is deferred.

### Patch Changes

- [#236](https://github.com/qlan-ro/mainframe/pull/236) [`ca7eac2`](https://github.com/qlan-ro/mainframe/commit/ca7eac288676d24b8303d7c3282b196939ceff78) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Session list now re-orders correctly when a chat gets new activity, switching sessions while another is being archived no longer blocks the UI, and archiving a running chat no longer leaves a stuck spinner when the dying CLI process emits a final chat.updated event.

- [#235](https://github.com/qlan-ro/mainframe/pull/235) [`b0b091a`](https://github.com/qlan-ro/mainframe/commit/b0b091aeeaebb1490cb8c5d645dd01a257c24fd3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fixed three file/diff editor issues: the editor can now open files outside the project root, collapsed editor panels can be re-expanded, and the diff editor no longer crops the first character of each line.

- Updated dependencies [[`7e480e9`](https://github.com/qlan-ro/mainframe/commit/7e480e91d4ed02e07723fb2738ff937507e55c8c)]:
  - @qlan-ro/mainframe-types@0.13.0


### Minor Changes

- [#240](https://github.com/qlan-ro/mainframe/pull/240) [`7e480e9`](https://github.com/qlan-ro/mainframe/commit/7e480e91d4ed02e07723fb2738ff937507e55c8c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Added an effort picker in the composer for Claude chats. Selected effort persists per chat and is passed as --effort on CLI spawn. Mid-session change is deferred.

### Patch Changes

- [#237](https://github.com/qlan-ro/mainframe/pull/237) [`99ae306`](https://github.com/qlan-ro/mainframe/commit/99ae306c278bdeb84c2ec3ba9c3d6925e6a6b72d) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Images in agent responses now render inline in the chat bubble instead of showing as raw base64 text.

- [#239](https://github.com/qlan-ro/mainframe/pull/239) [`65c6a0f`](https://github.com/qlan-ro/mainframe/commit/65c6a0f1fac11797883ae963f3f0bc205d91a8ca) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix active-chat restore picking an archived session on boot. The daemon returns archived chats alongside active ones (they feed the archived-sessions popover), so `useAppInit.loadData()` must skip them when restoring `mf:activeChatId` — otherwise the right pane shows a chat that isn't visible in the flat list and the user can't navigate away.

- [#235](https://github.com/qlan-ro/mainframe/pull/235) [`b0b091a`](https://github.com/qlan-ro/mainframe/commit/b0b091aeeaebb1490cb8c5d645dd01a257c24fd3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fixed diff editor gutter spacing on the modified side: restores `lineDecorationsWidth: 6` so there is breathing room between line numbers and code. Follow-up to the [#113](https://github.com/qlan-ro/mainframe/issues/113) horizontal-scroll fix — the clipping was caused by `overflow-hidden`, not the decoration width, so a non-zero value is safe now that the CSS is corrected.

- [#235](https://github.com/qlan-ro/mainframe/pull/235) [`b0b091a`](https://github.com/qlan-ro/mainframe/commit/b0b091aeeaebb1490cb8c5d645dd01a257c24fd3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix InlineCommentWidget exceeding editor viewport width and causing Monaco horizontal scrollbar divergence when typing long text.

- [#235](https://github.com/qlan-ro/mainframe/pull/235) [`b0b091a`](https://github.com/qlan-ro/mainframe/commit/b0b091aeeaebb1490cb8c5d645dd01a257c24fd3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fixed a race on startup where the selected project badge could disagree with the chats filter after reload.

- [#238](https://github.com/qlan-ro/mainframe/pull/238) [`8d1806f`](https://github.com/qlan-ro/mainframe/commit/8d1806f58bf9fe05047f7a2fbc04c8c3ca803f37) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The Quick Todo dialog no longer crops the first character of each line and its cursor sits at the correct position. The full Todo modal now responds correctly to vertical resize — the height state is applied to the DOM so dragging the resize handle taller or shorter takes effect immediately.

- [#236](https://github.com/qlan-ro/mainframe/pull/236) [`ca7eac2`](https://github.com/qlan-ro/mainframe/commit/ca7eac288676d24b8303d7c3282b196939ceff78) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Session list now re-orders correctly when a chat gets new activity, switching sessions while another is being archived no longer blocks the UI, and archiving a running chat no longer leaves a stuck spinner when the dying CLI process emits a final chat.updated event.

- [#235](https://github.com/qlan-ro/mainframe/pull/235) [`b0b091a`](https://github.com/qlan-ro/mainframe/commit/b0b091aeeaebb1490cb8c5d645dd01a257c24fd3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fixed three file/diff editor issues: the editor can now open files outside the project root, collapsed editor panels can be re-expanded, and the diff editor no longer crops the first character of each line.

- Updated dependencies [[`7e480e9`](https://github.com/qlan-ro/mainframe/commit/7e480e91d4ed02e07723fb2738ff937507e55c8c), [`ca7eac2`](https://github.com/qlan-ro/mainframe/commit/ca7eac288676d24b8303d7c3282b196939ceff78), [`b0b091a`](https://github.com/qlan-ro/mainframe/commit/b0b091aeeaebb1490cb8c5d645dd01a257c24fd3)]:
  - @qlan-ro/mainframe-types@0.13.0
  - @qlan-ro/mainframe-core@0.13.0


### Minor Changes

- [#240](https://github.com/qlan-ro/mainframe/pull/240) [`7e480e9`](https://github.com/qlan-ro/mainframe/commit/7e480e91d4ed02e07723fb2738ff937507e55c8c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Added an effort picker in the composer for Claude chats. Selected effort persists per chat and is passed as --effort on CLI spawn. Mid-session change is deferred.


## 0.12.0


### Minor Changes

- [#232](https://github.com/qlan-ro/mainframe/pull/232) [`9f76627`](https://github.com/qlan-ro/mainframe/commit/9f766277b5899be807b485fd1f7343814ef11342) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Plan mode is now a standalone toggle, orthogonal to the permission mode. Codex supports plan mode with the same approval card UX as Claude, via the requestUserInput exit prompt. The per-adapter "Start in Plan Mode" checkbox in settings replaces the old Plan radio option. Existing chats and settings with permission_mode='plan' are migrated automatically. Also fixes a race where the Thinking indicator disappeared after approving a plan with Clear Context.

- [#231](https://github.com/qlan-ro/mainframe/pull/231) [`753ccae`](https://github.com/qlan-ro/mainframe/commit/753ccae7c4ac7e2c9a9101d1b98dc80606a7d4f5) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add an Archive button to the chat panel header that opens a popover listing archived sessions with a Restore action. Archived chats stay hidden from the main list.

### Patch Changes

- [#233](https://github.com/qlan-ro/mainframe/pull/233) [`933450e`](https://github.com/qlan-ro/mainframe/commit/933450e28d508bd25f8c1d9bcda955732fbbf831) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix queued messages not clearing from the composer ([#116](https://github.com/qlan-ro/mainframe/issues/116)).

  The Claude CLI only emits `isReplay: true` acks for queued uuids when spawned with `--replay-user-messages`; without the flag, queued cleanup fell back to a cache-scan on turn completion that mis-fired when the cache was reloaded from JSONL or when the CLI exited without a final `result`. Fixes:
  - Pass `--replay-user-messages` to the Claude spawn so the CLI emits a per-uuid ack the daemon can match.
  - Route `onQueuedProcessed` back into `ChatManager.handleQueuedProcessed` so `queuedRefs` is pruned in lockstep with the composer banner.
  - Clear queued metadata and emit `message.queued.cleared` on abnormal CLI exit.
  - Drop the premature bulk-clear in `onResult` that was stripping metadata from messages the CLI hadn't dequeued yet.
  - Emit `message.queued.snapshot` to subscribing clients so the renderer's Zustand state rehydrates after a WS reconnect.

- Updated dependencies [[`9f76627`](https://github.com/qlan-ro/mainframe/commit/9f766277b5899be807b485fd1f7343814ef11342), [`933450e`](https://github.com/qlan-ro/mainframe/commit/933450e28d508bd25f8c1d9bcda955732fbbf831)]:
  - @qlan-ro/mainframe-types@0.12.0


### Minor Changes

- [#230](https://github.com/qlan-ro/mainframe/pull/230) [`29f192c`](https://github.com/qlan-ro/mainframe/commit/29f192c95f9507a6625e42d134fe599cb3f000b1) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Added the ability to delete a project from the sidebar. Two discoverable entry points route through the same confirm-and-cleanup flow:
  - Hover the project group header (in the "All" view) → trash icon fades in next to "New Session".
  - When filtered to a specific project, the active filter pill shows a chevron — clicking it opens a menu with "Delete Project".

  Confirming stops all running CLI sessions in that project, removes all its chats from the database in a transaction, and resets any active filter or selected chat that belonged to the deleted project. Files on disk are not affected.

- [#232](https://github.com/qlan-ro/mainframe/pull/232) [`9f76627`](https://github.com/qlan-ro/mainframe/commit/9f766277b5899be807b485fd1f7343814ef11342) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Plan mode is now a standalone toggle, orthogonal to the permission mode. Codex supports plan mode with the same approval card UX as Claude, via the requestUserInput exit prompt. The per-adapter "Start in Plan Mode" checkbox in settings replaces the old Plan radio option. Existing chats and settings with permission_mode='plan' are migrated automatically. Also fixes a race where the Thinking indicator disappeared after approving a plan with Clear Context.

- [#231](https://github.com/qlan-ro/mainframe/pull/231) [`753ccae`](https://github.com/qlan-ro/mainframe/commit/753ccae7c4ac7e2c9a9101d1b98dc80606a7d4f5) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add an Archive button to the chat panel header that opens a popover listing archived sessions with a Restore action. Archived chats stay hidden from the main list.

### Patch Changes

- [#233](https://github.com/qlan-ro/mainframe/pull/233) [`933450e`](https://github.com/qlan-ro/mainframe/commit/933450e28d508bd25f8c1d9bcda955732fbbf831) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix queued messages not clearing from the composer ([#116](https://github.com/qlan-ro/mainframe/issues/116)).

  The Claude CLI only emits `isReplay: true` acks for queued uuids when spawned with `--replay-user-messages`; without the flag, queued cleanup fell back to a cache-scan on turn completion that mis-fired when the cache was reloaded from JSONL or when the CLI exited without a final `result`. Fixes:
  - Pass `--replay-user-messages` to the Claude spawn so the CLI emits a per-uuid ack the daemon can match.
  - Route `onQueuedProcessed` back into `ChatManager.handleQueuedProcessed` so `queuedRefs` is pruned in lockstep with the composer banner.
  - Clear queued metadata and emit `message.queued.cleared` on abnormal CLI exit.
  - Drop the premature bulk-clear in `onResult` that was stripping metadata from messages the CLI hadn't dequeued yet.
  - Emit `message.queued.snapshot` to subscribing clients so the renderer's Zustand state rehydrates after a WS reconnect.

- Updated dependencies [[`9f76627`](https://github.com/qlan-ro/mainframe/commit/9f766277b5899be807b485fd1f7343814ef11342), [`933450e`](https://github.com/qlan-ro/mainframe/commit/933450e28d508bd25f8c1d9bcda955732fbbf831), [`753ccae`](https://github.com/qlan-ro/mainframe/commit/753ccae7c4ac7e2c9a9101d1b98dc80606a7d4f5)]:
  - @qlan-ro/mainframe-types@0.12.0
  - @qlan-ro/mainframe-core@0.12.0


### Minor Changes

- [#232](https://github.com/qlan-ro/mainframe/pull/232) [`9f76627`](https://github.com/qlan-ro/mainframe/commit/9f766277b5899be807b485fd1f7343814ef11342) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Plan mode is now a standalone toggle, orthogonal to the permission mode. Codex supports plan mode with the same approval card UX as Claude, via the requestUserInput exit prompt. The per-adapter "Start in Plan Mode" checkbox in settings replaces the old Plan radio option. Existing chats and settings with permission_mode='plan' are migrated automatically. Also fixes a race where the Thinking indicator disappeared after approving a plan with Clear Context.

### Patch Changes

- [#233](https://github.com/qlan-ro/mainframe/pull/233) [`933450e`](https://github.com/qlan-ro/mainframe/commit/933450e28d508bd25f8c1d9bcda955732fbbf831) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix queued messages not clearing from the composer ([#116](https://github.com/qlan-ro/mainframe/issues/116)).

  The Claude CLI only emits `isReplay: true` acks for queued uuids when spawned with `--replay-user-messages`; without the flag, queued cleanup fell back to a cache-scan on turn completion that mis-fired when the cache was reloaded from JSONL or when the CLI exited without a final `result`. Fixes:
  - Pass `--replay-user-messages` to the Claude spawn so the CLI emits a per-uuid ack the daemon can match.
  - Route `onQueuedProcessed` back into `ChatManager.handleQueuedProcessed` so `queuedRefs` is pruned in lockstep with the composer banner.
  - Clear queued metadata and emit `message.queued.cleared` on abnormal CLI exit.
  - Drop the premature bulk-clear in `onResult` that was stripping metadata from messages the CLI hadn't dequeued yet.
  - Emit `message.queued.snapshot` to subscribing clients so the renderer's Zustand state rehydrates after a WS reconnect.


## 0.11.1


### Patch Changes

- Updated dependencies []:
  - @qlan-ro/mainframe-types@0.11.1


### Patch Changes

- [#228](https://github.com/qlan-ro/mainframe/pull/228) [`7b82949`](https://github.com/qlan-ro/mainframe/commit/7b829498cad870ae239f7aea607bae7a6e249f23) Thanks [@doruchiulan](https://github.com/doruchiulan)! - fix(updater): publish macOS zip artifact so electron-updater can apply updates

  Squirrel.Mac auto-updates require a `.zip` of the app bundle; the release previously shipped only `.dmg`, causing the updater to fail with "ZIP file not provided" when applying an update. Also replaces native `title` attributes on the status-bar update indicator and the composer worktree button with Radix tooltips so hovercards render with the app's own styling, re-enables hoverable content on the chat link-preview tooltip so the Copy button can be reached, and adds a right-click context menu to chat links with Copy link / Open link actions.

- Updated dependencies []:
  - @qlan-ro/mainframe-types@0.11.1
  - @qlan-ro/mainframe-core@0.11.1


## 0.11.0


### Minor Changes

- [#223](https://github.com/qlan-ro/mainframe/pull/223) [`072b44f`](https://github.com/qlan-ro/mainframe/commit/072b44fb2f6e8584ae12ec451a299f609be1f4ec) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Added the ability to delete a git worktree directly from the branches popover, with a native confirm dialog and a new POST /api/projects/:id/git/delete-worktree endpoint on the daemon.

- [#223](https://github.com/qlan-ro/mainframe/pull/223) [`072b44f`](https://github.com/qlan-ro/mainframe/commit/072b44fb2f6e8584ae12ec451a299f609be1f4ec) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Added a "+" button to each worktree row in the branches popover that starts a new Claude session already attached to that worktree. The `chat.create` WebSocket message now accepts optional paired `worktreePath` and `branchName` fields, so the attachment happens atomically when the chat is born.

### Patch Changes

- [#221](https://github.com/qlan-ro/mainframe/pull/221) [`85c5cef`](https://github.com/qlan-ro/mainframe/commit/85c5ceff8519301a11928b15439a2bd0b7647805) Thanks [@doruchiulan](https://github.com/doruchiulan)! - File search now surfaces gitignored config files (e.g. .env) while still excluding build artifacts like node_modules and dist.

- Updated dependencies []:
  - @qlan-ro/mainframe-types@0.11.0


### Minor Changes

- [#221](https://github.com/qlan-ro/mainframe/pull/221) [`85c5cef`](https://github.com/qlan-ro/mainframe/commit/85c5ceff8519301a11928b15439a2bd0b7647805) Thanks [@doruchiulan](https://github.com/doruchiulan)! - `@`-picker gains terminal-style path autocomplete. Typing `/` in an `@`-token switches from fuzzy search to tree navigation; Tab completes filenames; Enter on a directory drills in.

- [#223](https://github.com/qlan-ro/mainframe/pull/223) [`072b44f`](https://github.com/qlan-ro/mainframe/commit/072b44fb2f6e8584ae12ec451a299f609be1f4ec) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Added the ability to delete a git worktree directly from the branches popover, with a native confirm dialog and a new POST /api/projects/:id/git/delete-worktree endpoint on the daemon.

- [#223](https://github.com/qlan-ro/mainframe/pull/223) [`072b44f`](https://github.com/qlan-ro/mainframe/commit/072b44fb2f6e8584ae12ec451a299f609be1f4ec) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Added a "+" button to each worktree row in the branches popover that starts a new Claude session already attached to that worktree. The `chat.create` WebSocket message now accepts optional paired `worktreePath` and `branchName` fields, so the attachment happens atomically when the chat is born.

### Patch Changes

- [#224](https://github.com/qlan-ro/mainframe/pull/224) [`29cddc7`](https://github.com/qlan-ro/mainframe/commit/29cddc7a0a9531fa0acfdebb84e1da6ec6c6afd9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The composer now preserves newlines in sent messages and caps its growth at a max height with internal scroll.

  The max-height cap is applied to an outer scroll wrapper rather than the textarea itself, so the textarea grows naturally and shares its wrapping width with the highlight overlay. With the cap on the textarea, its own scrollbar shaved the effective content width, causing the two layers to wrap at different widths and the caret to drift from the visible text. The overlay also emits a trailing zero-width marker so the caret stays aligned when the text ends with a newline.

  The global text selection color is now a neutral blue instead of the orange accent, so mentions and other accent-colored text stay readable while selected.

  The highlight overlay now seeds its text from the runtime's current state on mount instead of waiting for a subscribe event, so draft text stays visible after ancestors remount (for example, when a permission prompt closes).

- [#222](https://github.com/qlan-ro/mainframe/pull/222) [`1ee5874`](https://github.com/qlan-ro/mainframe/commit/1ee5874732bd683cdb1d379f13c72923d9031027) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Session list view mode is now derived from the project filter. Grouped view is used when 'All' is selected; flat view is used when filtering by a single project. The manual toggle is gone.

- [#223](https://github.com/qlan-ro/mainframe/pull/223) [`072b44f`](https://github.com/qlan-ro/mainframe/commit/072b44fb2f6e8584ae12ec451a299f609be1f4ec) Thanks [@doruchiulan](https://github.com/doruchiulan)! - While a worktree delete is in flight, show a spinner on that row's trash icon and disable both the trash and new-session buttons. Other worktree rows remain interactive.

- Updated dependencies [[`072b44f`](https://github.com/qlan-ro/mainframe/commit/072b44fb2f6e8584ae12ec451a299f609be1f4ec), [`85c5cef`](https://github.com/qlan-ro/mainframe/commit/85c5ceff8519301a11928b15439a2bd0b7647805), [`072b44f`](https://github.com/qlan-ro/mainframe/commit/072b44fb2f6e8584ae12ec451a299f609be1f4ec)]:
  - @qlan-ro/mainframe-core@0.11.0
  - @qlan-ro/mainframe-types@0.11.0


## 0.10.3


### Patch Changes

- [#216](https://github.com/qlan-ro/mainframe/pull/216) [`4874e77`](https://github.com/qlan-ro/mainframe/commit/4874e7789d5162a8ae5e51e1a153b08f7c11dd22) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix Files Tree in worktrees: "Copy Path" and "Reveal in Finder" now use the active chat's worktree path instead of the main project path. Also adds symlink support — symlinks to directories are expandable, symlinks to files are listed as files, and broken symlinks are skipped.

- [#220](https://github.com/qlan-ro/mainframe/pull/220) [`937e7df`](https://github.com/qlan-ro/mainframe/commit/937e7dff921e9ac3a12760e5c562d818c308cc65) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix Claude CLI model probe silently timing out and surface the tier-resolved default model in the UI.
  - Probe now reads the initialize payload from the nested `response.response.models` path the CLI uses when `subtype === 'success'` (previously always fell back to the hardcoded list).
  - `AdapterModel` gains `description` and `isDefault` so the renderer can show what the CLI picks on the current tier.
  - Claude adapter now has a hardcoded `default` entry (labelled `Default - Opus 4.7`, the current upstream default on Max) as the pre-probe stand-in for the CLI's `"default"` alias; the probe replaces it with the live one when it succeeds.
  - Probed labels are derived from the CLI's description (e.g. `Sonnet 4.6`, `Sonnet 4.6 with 1M context`, `Haiku 4.5`); the `default` entry renders as `Default - <resolved model>`.
  - Settings and composer model pickers show descriptions in Radix tooltips on row hover, and the composer keeps legacy/tier-specific chat model ids readable by falling back to `getModelLabel`.

- Updated dependencies [[`937e7df`](https://github.com/qlan-ro/mainframe/commit/937e7dff921e9ac3a12760e5c562d818c308cc65)]:
  - @qlan-ro/mainframe-types@0.10.3


### Patch Changes

- [#216](https://github.com/qlan-ro/mainframe/pull/216) [`4874e77`](https://github.com/qlan-ro/mainframe/commit/4874e7789d5162a8ae5e51e1a153b08f7c11dd22) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix Files Tree in worktrees: "Copy Path" and "Reveal in Finder" now use the active chat's worktree path instead of the main project path. Also adds symlink support — symlinks to directories are expandable, symlinks to files are listed as files, and broken symlinks are skipped.

- [#220](https://github.com/qlan-ro/mainframe/pull/220) [`937e7df`](https://github.com/qlan-ro/mainframe/commit/937e7dff921e9ac3a12760e5c562d818c308cc65) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix Claude CLI model probe silently timing out and surface the tier-resolved default model in the UI.
  - Probe now reads the initialize payload from the nested `response.response.models` path the CLI uses when `subtype === 'success'` (previously always fell back to the hardcoded list).
  - `AdapterModel` gains `description` and `isDefault` so the renderer can show what the CLI picks on the current tier.
  - Claude adapter now has a hardcoded `default` entry (labelled `Default - Opus 4.7`, the current upstream default on Max) as the pre-probe stand-in for the CLI's `"default"` alias; the probe replaces it with the live one when it succeeds.
  - Probed labels are derived from the CLI's description (e.g. `Sonnet 4.6`, `Sonnet 4.6 with 1M context`, `Haiku 4.5`); the `default` entry renders as `Default - <resolved model>`.
  - Settings and composer model pickers show descriptions in Radix tooltips on row hover, and the composer keeps legacy/tier-specific chat model ids readable by falling back to `getModelLabel`.

- [#217](https://github.com/qlan-ro/mainframe/pull/217) [`442782b`](https://github.com/qlan-ro/mainframe/commit/442782b2719ec715d7d72f294d48ce1447b8e252) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Include task title in the "Task created" toast so it matches the notification body removed in the earlier dedup fix.

- Updated dependencies [[`4874e77`](https://github.com/qlan-ro/mainframe/commit/4874e7789d5162a8ae5e51e1a153b08f7c11dd22), [`937e7df`](https://github.com/qlan-ro/mainframe/commit/937e7dff921e9ac3a12760e5c562d818c308cc65)]:
  - @qlan-ro/mainframe-core@0.10.3
  - @qlan-ro/mainframe-types@0.10.3


### Patch Changes

- [#220](https://github.com/qlan-ro/mainframe/pull/220) [`937e7df`](https://github.com/qlan-ro/mainframe/commit/937e7dff921e9ac3a12760e5c562d818c308cc65) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix Claude CLI model probe silently timing out and surface the tier-resolved default model in the UI.
  - Probe now reads the initialize payload from the nested `response.response.models` path the CLI uses when `subtype === 'success'` (previously always fell back to the hardcoded list).
  - `AdapterModel` gains `description` and `isDefault` so the renderer can show what the CLI picks on the current tier.
  - Claude adapter now has a hardcoded `default` entry (labelled `Default - Opus 4.7`, the current upstream default on Max) as the pre-probe stand-in for the CLI's `"default"` alias; the probe replaces it with the live one when it succeeds.
  - Probed labels are derived from the CLI's description (e.g. `Sonnet 4.6`, `Sonnet 4.6 with 1M context`, `Haiku 4.5`); the `default` entry renders as `Default - <resolved model>`.
  - Settings and composer model pickers show descriptions in Radix tooltips on row hover, and the composer keeps legacy/tier-specific chat model ids readable by falling back to `getModelLabel`.


## 0.10.2


### Patch Changes

- [#209](https://github.com/qlan-ro/mainframe/pull/209) [`fa0b079`](https://github.com/qlan-ro/mainframe/commit/fa0b079dac8ef37c7e866ee4bb27e1ef54dfc306) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Downgrade launch spawn failures and auto-updater network errors to `warn` and drop stack traces. These are expected user-config / connectivity conditions, not application errors.

- Updated dependencies []:
  - @qlan-ro/mainframe-types@0.10.2


### Patch Changes

- [#209](https://github.com/qlan-ro/mainframe/pull/209) [`fa0b079`](https://github.com/qlan-ro/mainframe/commit/fa0b079dac8ef37c7e866ee4bb27e1ef54dfc306) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Downgrade launch spawn failures and auto-updater network errors to `warn` and drop stack traces. These are expected user-config / connectivity conditions, not application errors.

- [#211](https://github.com/qlan-ro/mainframe/pull/211) [`e68cc02`](https://github.com/qlan-ro/mainframe/commit/e68cc0208812a6b308fee2d97d7859a443cdf323) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Prevent `TurnFooter` crashes from bringing down the whole chat turn, and log renderer-process crashes so blank-screen bugs leave a trace.
  - `TurnFooter`: local error boundary. `assistant-ui`'s `tapClientLookup` can throw `"Index N out of bounds (length: N)"` during concurrent renders when the external messages array shrinks between a parent capturing its index and a descendant hook reading it. The boundary scopes the failure to the footer and auto-resets on the next render; the rest of the turn keeps rendering.
  - `main`: listen for `render-process-gone` and log `{ reason, exitCode }`. Renderer crashes (OOM, GPU, killed) previously left no trace because React `ErrorBoundary` only catches render errors, not process-level failures.

- Updated dependencies [[`fa0b079`](https://github.com/qlan-ro/mainframe/commit/fa0b079dac8ef37c7e866ee4bb27e1ef54dfc306)]:
  - @qlan-ro/mainframe-core@0.10.2
  - @qlan-ro/mainframe-types@0.10.2


## 0.10.1


### Patch Changes

- [#206](https://github.com/qlan-ro/mainframe/pull/206) [`e6e6842`](https://github.com/qlan-ro/mainframe/commit/e6e6842e477642d9f74b63cd2585cf4e36f7106b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Suppress mobile push notifications when desktop app is active

- Updated dependencies []:
  - @qlan-ro/mainframe-types@0.10.1


### Patch Changes

- [#206](https://github.com/qlan-ro/mainframe/pull/206) [`e6e6842`](https://github.com/qlan-ro/mainframe/commit/e6e6842e477642d9f74b63cd2585cf4e36f7106b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Suppress mobile push notifications when desktop app is active

- Updated dependencies [[`e6e6842`](https://github.com/qlan-ro/mainframe/commit/e6e6842e477642d9f74b63cd2585cf4e36f7106b)]:
  - @qlan-ro/mainframe-core@0.10.1
  - @qlan-ro/mainframe-types@0.10.1


## 0.10.0


### Minor Changes

- [#196](https://github.com/qlan-ro/mainframe/pull/196) [`c4f96ee`](https://github.com/qlan-ro/mainframe/commit/c4f96ee43221ec895ed522e76f98c603e6fc3f3b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Detect GitHub PRs created during sessions and display a PR badge in the chat header. Distinguish created vs mentioned PRs using command-level detection (gh pr create, glab mr create, az repos pr create). Created PRs get a green badge and session list icon; mentioned PRs get a muted badge.

- [#197](https://github.com/qlan-ro/mainframe/pull/197) [`a583162`](https://github.com/qlan-ro/mainframe/commit/a583162c5575b75d0df54e0c14bfdc9f3bd36dd4) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add session pinning to keep important sessions at the top of the list

### Patch Changes

- [#190](https://github.com/qlan-ro/mainframe/pull/190) [`945df6a`](https://github.com/qlan-ro/mainframe/commit/945df6aca64db773db4f7ba473c660af12642be5) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Suppress mobile push notifications when desktop app is active

- [#194](https://github.com/qlan-ro/mainframe/pull/194) [`a20e262`](https://github.com/qlan-ro/mainframe/commit/a20e26247b589f4b609de295bf228e7d5846c16e) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Make files tab the default right panel tab, fix root directory tooltip regression, fix duplicated todo creation notifications

- [#200](https://github.com/qlan-ro/mainframe/pull/200) [`30cd3b1`](https://github.com/qlan-ro/mainframe/commit/30cd3b1a89c656a13e20e8d1376b7dd1edec03d1) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix Changes tab not refreshing when subagents modify files

- Updated dependencies [[`c4f96ee`](https://github.com/qlan-ro/mainframe/commit/c4f96ee43221ec895ed522e76f98c603e6fc3f3b), [`a583162`](https://github.com/qlan-ro/mainframe/commit/a583162c5575b75d0df54e0c14bfdc9f3bd36dd4), [`828fe9b`](https://github.com/qlan-ro/mainframe/commit/828fe9b5c969e69dacef109961bdcaa734e3b145)]:
  - @qlan-ro/mainframe-types@0.10.0


### Minor Changes

- [#198](https://github.com/qlan-ro/mainframe/pull/198) [`6e90f97`](https://github.com/qlan-ro/mainframe/commit/6e90f97acf021565a1202f731c2510b147618ad0) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add automatic update checking with status bar indicator

- [#196](https://github.com/qlan-ro/mainframe/pull/196) [`c4f96ee`](https://github.com/qlan-ro/mainframe/commit/c4f96ee43221ec895ed522e76f98c603e6fc3f3b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Detect GitHub PRs created during sessions and display a PR badge in the chat header. Distinguish created vs mentioned PRs using command-level detection (gh pr create, glab mr create, az repos pr create). Created PRs get a green badge and session list icon; mentioned PRs get a muted badge.

- [#197](https://github.com/qlan-ro/mainframe/pull/197) [`a583162`](https://github.com/qlan-ro/mainframe/commit/a583162c5575b75d0df54e0c14bfdc9f3bd36dd4) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add session pinning to keep important sessions at the top of the list

- [#191](https://github.com/qlan-ro/mainframe/pull/191) [`828fe9b`](https://github.com/qlan-ro/mainframe/commit/828fe9b5c969e69dacef109961bdcaa734e3b145) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add tool window registry and ZoneId type for IntelliJ-style dockable panels

### Patch Changes

- [#190](https://github.com/qlan-ro/mainframe/pull/190) [`945df6a`](https://github.com/qlan-ro/mainframe/commit/945df6aca64db773db4f7ba473c660af12642be5) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Suppress mobile push notifications when desktop app is active

- [#194](https://github.com/qlan-ro/mainframe/pull/194) [`a20e262`](https://github.com/qlan-ro/mainframe/commit/a20e26247b589f4b609de295bf228e7d5846c16e) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Make files tab the default right panel tab, fix root directory tooltip regression, fix duplicated todo creation notifications

- [#189](https://github.com/qlan-ro/mainframe/pull/189) [`afd0178`](https://github.com/qlan-ro/mainframe/commit/afd017863747e4acf41ea614b4642e6619b984db) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix memory leak: clean Maps on chat removal, add message eviction caps, unsubscribe inactive chats, cap nav stacks, clear LSP URIs

- [#200](https://github.com/qlan-ro/mainframe/pull/200) [`30cd3b1`](https://github.com/qlan-ro/mainframe/commit/30cd3b1a89c656a13e20e8d1376b7dd1edec03d1) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix Changes tab not refreshing when subagents modify files

- [#199](https://github.com/qlan-ro/mainframe/pull/199) [`f7c1133`](https://github.com/qlan-ro/mainframe/commit/f7c1133908a30ea0ea18c45fd5272b6ddd6fe87e) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix terminal resize corruption by guarding fitAddon against zero dimensions and debouncing resize events

- [#201](https://github.com/qlan-ro/mainframe/pull/201) [`80026fd`](https://github.com/qlan-ro/mainframe/commit/80026fdaea261661e9d79e5a4ec8bd8b714c6112) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Re-wire file editor into center panel split after zone-based layout rewrite

- [#193](https://github.com/qlan-ro/mainframe/pull/193) [`e26c46c`](https://github.com/qlan-ro/mainframe/commit/e26c46c2124dcb0baf679e8a5c2e572c786e86cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Parallelize startup API calls, lazy-load infrequent chat cards, add passive scroll listener

- [#195](https://github.com/qlan-ro/mainframe/pull/195) [`a6a3bd7`](https://github.com/qlan-ro/mainframe/commit/a6a3bd789454c74a39e9a7268611acc48cf4d76b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Optimize Zustand store selectors and add React.memo to list components to reduce re-renders

- Updated dependencies [[`945df6a`](https://github.com/qlan-ro/mainframe/commit/945df6aca64db773db4f7ba473c660af12642be5), [`a20e262`](https://github.com/qlan-ro/mainframe/commit/a20e26247b589f4b609de295bf228e7d5846c16e), [`c4f96ee`](https://github.com/qlan-ro/mainframe/commit/c4f96ee43221ec895ed522e76f98c603e6fc3f3b), [`a583162`](https://github.com/qlan-ro/mainframe/commit/a583162c5575b75d0df54e0c14bfdc9f3bd36dd4), [`30cd3b1`](https://github.com/qlan-ro/mainframe/commit/30cd3b1a89c656a13e20e8d1376b7dd1edec03d1), [`828fe9b`](https://github.com/qlan-ro/mainframe/commit/828fe9b5c969e69dacef109961bdcaa734e3b145)]:
  - @qlan-ro/mainframe-core@0.10.0
  - @qlan-ro/mainframe-types@0.10.0


### Minor Changes

- [#196](https://github.com/qlan-ro/mainframe/pull/196) [`c4f96ee`](https://github.com/qlan-ro/mainframe/commit/c4f96ee43221ec895ed522e76f98c603e6fc3f3b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Detect GitHub PRs created during sessions and display a PR badge in the chat header. Distinguish created vs mentioned PRs using command-level detection (gh pr create, glab mr create, az repos pr create). Created PRs get a green badge and session list icon; mentioned PRs get a muted badge.

- [#197](https://github.com/qlan-ro/mainframe/pull/197) [`a583162`](https://github.com/qlan-ro/mainframe/commit/a583162c5575b75d0df54e0c14bfdc9f3bd36dd4) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add session pinning to keep important sessions at the top of the list

- [#191](https://github.com/qlan-ro/mainframe/pull/191) [`828fe9b`](https://github.com/qlan-ro/mainframe/commit/828fe9b5c969e69dacef109961bdcaa734e3b145) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add tool window registry and ZoneId type for IntelliJ-style dockable panels


## 0.9.0


### Minor Changes

- [#182](https://github.com/qlan-ro/mainframe/pull/182) [`9626715`](https://github.com/qlan-ro/mainframe/commit/96267156d277265eef3086b25101f84884289d22) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Show Claude's TodoWrite task checklist in the Context tab

### Patch Changes

- [#181](https://github.com/qlan-ro/mainframe/pull/181) [`0d1b34f`](https://github.com/qlan-ro/mainframe/commit/0d1b34f8e41b65b3474a41c3fc18cdcd762bb6f4) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Append system prompt to Claude sessions instructing use of AskUserQuestion tool

- [#185](https://github.com/qlan-ro/mainframe/pull/185) [`a565f26`](https://github.com/qlan-ro/mainframe/commit/a565f26447784feea17ebe0e718e34285849ba5f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - fix(core): resolve provider default model and permissionMode in plugin chat service

- Updated dependencies [[`a565f26`](https://github.com/qlan-ro/mainframe/commit/a565f26447784feea17ebe0e718e34285849ba5f), [`9626715`](https://github.com/qlan-ro/mainframe/commit/96267156d277265eef3086b25101f84884289d22)]:
  - @qlan-ro/mainframe-types@0.9.0


### Minor Changes

- [#185](https://github.com/qlan-ro/mainframe/pull/185) [`a565f26`](https://github.com/qlan-ro/mainframe/commit/a565f26447784feea17ebe0e718e34285849ba5f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add integrated terminal panel with node-pty and xterm.js

- [#182](https://github.com/qlan-ro/mainframe/pull/182) [`9626715`](https://github.com/qlan-ro/mainframe/commit/96267156d277265eef3086b25101f84884289d22) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Show Claude's TodoWrite task checklist in the Context tab

### Patch Changes

- [#184](https://github.com/qlan-ro/mainframe/pull/184) [`42efa20`](https://github.com/qlan-ro/mainframe/commit/42efa2069c59429f721f5fb01809ea406a4d3fb2) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Allow app-protocol URLs (slack://, vscode://, figma://, etc.) to render as clickable links in chat messages

- Updated dependencies [[`0d1b34f`](https://github.com/qlan-ro/mainframe/commit/0d1b34f8e41b65b3474a41c3fc18cdcd762bb6f4), [`a565f26`](https://github.com/qlan-ro/mainframe/commit/a565f26447784feea17ebe0e718e34285849ba5f), [`9626715`](https://github.com/qlan-ro/mainframe/commit/96267156d277265eef3086b25101f84884289d22)]:
  - @qlan-ro/mainframe-core@0.9.0
  - @qlan-ro/mainframe-types@0.9.0


### Minor Changes

- [#182](https://github.com/qlan-ro/mainframe/pull/182) [`9626715`](https://github.com/qlan-ro/mainframe/commit/96267156d277265eef3086b25101f84884289d22) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Show Claude's TodoWrite task checklist in the Context tab

### Patch Changes

- [#185](https://github.com/qlan-ro/mainframe/pull/185) [`a565f26`](https://github.com/qlan-ro/mainframe/commit/a565f26447784feea17ebe0e718e34285849ba5f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - fix(core): resolve provider default model and permissionMode in plugin chat service


## 0.8.1


### Patch Changes

- Updated dependencies []:
  - @qlan-ro/mainframe-types@0.8.1


### Patch Changes

- [#178](https://github.com/qlan-ro/mainframe/pull/178) [`80d7698`](https://github.com/qlan-ro/mainframe/commit/80d7698832270d83cb55185e32b697e98f607d89) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Pass default model when creating new chat sessions and show compacting indicator

- Updated dependencies []:
  - @qlan-ro/mainframe-types@0.8.1
  - @qlan-ro/mainframe-core@0.8.1


## 0.8.0


### Minor Changes

- [#173](https://github.com/qlan-ro/mainframe/pull/173) [`93e366e`](https://github.com/qlan-ro/mainframe/commit/93e366e20d18ba1585695e33e27d64f5608a1a63) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add dynamic Claude model list with CLI probe on startup

  Expand the hardcoded 4-model list to all 11 known Claude models with capability flags (supportsEffort, supportsFastMode, supportsAutoMode). On daemon startup, probe the CLI via an initialize handshake to get the user's actual available models based on their subscription tier. The desktop model selector updates reactively when the probe completes.

### Patch Changes

- [#176](https://github.com/qlan-ro/mainframe/pull/176) [`4dd60b5`](https://github.com/qlan-ro/mainframe/commit/4dd60b5ad3a4a599491e47813a42ea5319c528f4) Thanks [@doruchiulan](https://github.com/doruchiulan)! - fix(core): read correct field path for context_usage control response

- [#172](https://github.com/qlan-ro/mainframe/pull/172) [`cec5426`](https://github.com/qlan-ro/mainframe/commit/cec542641047855cd60bc8a298f2ebbe365e1365) Thanks [@doruchiulan](https://github.com/doruchiulan)! - fix(core): resolve provider default model and permissionMode in plugin chat service

- Updated dependencies [[`93e366e`](https://github.com/qlan-ro/mainframe/commit/93e366e20d18ba1585695e33e27d64f5608a1a63), [`cec5426`](https://github.com/qlan-ro/mainframe/commit/cec542641047855cd60bc8a298f2ebbe365e1365)]:
  - @qlan-ro/mainframe-types@0.8.0


### Minor Changes

- [#175](https://github.com/qlan-ro/mainframe/pull/175) [`6a1107f`](https://github.com/qlan-ro/mainframe/commit/6a1107f6a10893725a433befb1dc834c3ac71df5) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add "Copy Reference" context menu action to Monaco editors

### Patch Changes

- [#173](https://github.com/qlan-ro/mainframe/pull/173) [`93e366e`](https://github.com/qlan-ro/mainframe/commit/93e366e20d18ba1585695e33e27d64f5608a1a63) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add dynamic Claude model list with CLI probe on startup

  Expand the hardcoded 4-model list to all 11 known Claude models with capability flags (supportsEffort, supportsFastMode, supportsAutoMode). On daemon startup, probe the CLI via an initialize handshake to get the user's actual available models based on their subscription tier. The desktop model selector updates reactively when the probe completes.

- [#171](https://github.com/qlan-ro/mainframe/pull/171) [`27ee58a`](https://github.com/qlan-ro/mainframe/commit/27ee58af44a8019e3fc7f3152db2f358e3849201) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix preview URL not updating when switching to a worktree session

- Updated dependencies [[`93e366e`](https://github.com/qlan-ro/mainframe/commit/93e366e20d18ba1585695e33e27d64f5608a1a63), [`4dd60b5`](https://github.com/qlan-ro/mainframe/commit/4dd60b5ad3a4a599491e47813a42ea5319c528f4), [`cec5426`](https://github.com/qlan-ro/mainframe/commit/cec542641047855cd60bc8a298f2ebbe365e1365)]:
  - @qlan-ro/mainframe-types@0.8.0
  - @qlan-ro/mainframe-core@0.8.0


### Minor Changes

- [#173](https://github.com/qlan-ro/mainframe/pull/173) [`93e366e`](https://github.com/qlan-ro/mainframe/commit/93e366e20d18ba1585695e33e27d64f5608a1a63) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add dynamic Claude model list with CLI probe on startup

  Expand the hardcoded 4-model list to all 11 known Claude models with capability flags (supportsEffort, supportsFastMode, supportsAutoMode). On daemon startup, probe the CLI via an initialize handshake to get the user's actual available models based on their subscription tier. The desktop model selector updates reactively when the probe completes.

### Patch Changes

- [#172](https://github.com/qlan-ro/mainframe/pull/172) [`cec5426`](https://github.com/qlan-ro/mainframe/commit/cec542641047855cd60bc8a298f2ebbe365e1365) Thanks [@doruchiulan](https://github.com/doruchiulan)! - fix(core): resolve provider default model and permissionMode in plugin chat service


## 0.7.0


### Minor Changes

- [#156](https://github.com/qlan-ro/mainframe/pull/156) [`fea6fe7`](https://github.com/qlan-ro/mainframe/commit/fea6fe73a2f91bfc2e607ce117cc54e27d0e0818) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add in-app toast and system notifications for agent task completion, permission requests, and plugin events

- [#160](https://github.com/qlan-ro/mainframe/pull/160) [`cf230d8`](https://github.com/qlan-ro/mainframe/commit/cf230d8e940b3ce0fb19abc076e47e5dae6cb497) Thanks [@doruchiulan](https://github.com/doruchiulan)! - feat: handle protocol events for background agents, compacting status, and context usage

- [#165](https://github.com/qlan-ro/mainframe/pull/165) [`767ed2b`](https://github.com/qlan-ro/mainframe/commit/767ed2b4f93fd2d959ed2d8324037a856decb7c8) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Queued messages: send immediately to CLI stdin instead of holding until turn completes. Messages sent while agent is busy show a "Queued" badge. Users can edit (cancel + re-send) or cancel via the CLI's native cancel_async_message protocol. Badge clears and message repositions when the CLI processes it (tracked via uuid + isReplay).

- [#164](https://github.com/qlan-ro/mainframe/pull/164) [`a6b3d19`](https://github.com/qlan-ro/mainframe/commit/a6b3d19c65c4dd60cb06959f7f45bedea97e0c20) Thanks [@doruchiulan](https://github.com/doruchiulan)! - feat(todos): dependency picker, warning notifications, and toast improvements

- [#161](https://github.com/qlan-ro/mainframe/pull/161) [`102eb0a`](https://github.com/qlan-ro/mainframe/commit/102eb0aa64042e6cb53809562c4222e44add7f7e) Thanks [@doruchiulan](https://github.com/doruchiulan)! - feat(todos): bigger titles, label autocomplete, and status change notifications

### Patch Changes

- [#153](https://github.com/qlan-ro/mainframe/pull/153) [`177be44`](https://github.com/qlan-ro/mainframe/commit/177be440aafc9170ef6c7aa7c27852bf370835fe) Thanks [@doruchiulan](https://github.com/doruchiulan)! - feat: replace slow JS content search with ripgrep for faster Find in Path on large projects. File name search now excludes .gitignore'd and binary files. Search palette is wider and resizable.

- [#159](https://github.com/qlan-ro/mainframe/pull/159) [`a46abf7`](https://github.com/qlan-ro/mainframe/commit/a46abf72d75c750d048ee90007a5b90a680ae27c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - fix(git): add --ff-only to pull commands to prevent merge commits on divergent branches

- [#159](https://github.com/qlan-ro/mainframe/pull/159) [`a46abf7`](https://github.com/qlan-ro/mainframe/commit/a46abf72d75c750d048ee90007a5b90a680ae27c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - fix(git): pass localBranch to pull service so non-current branches use fetch instead of ff-only pull

- Updated dependencies [[`fea6fe7`](https://github.com/qlan-ro/mainframe/commit/fea6fe73a2f91bfc2e607ce117cc54e27d0e0818), [`cf230d8`](https://github.com/qlan-ro/mainframe/commit/cf230d8e940b3ce0fb19abc076e47e5dae6cb497), [`767ed2b`](https://github.com/qlan-ro/mainframe/commit/767ed2b4f93fd2d959ed2d8324037a856decb7c8), [`a6b3d19`](https://github.com/qlan-ro/mainframe/commit/a6b3d19c65c4dd60cb06959f7f45bedea97e0c20)]:
  - @qlan-ro/mainframe-types@0.7.0


### Minor Changes

- [#163](https://github.com/qlan-ro/mainframe/pull/163) [`919fa40`](https://github.com/qlan-ro/mainframe/commit/919fa406bb5a006f49301a2e9d3841351f955e42) Thanks [@doruchiulan](https://github.com/doruchiulan)! - feat(desktop): make file paths in tool cards clickable to open in editor

- [#156](https://github.com/qlan-ro/mainframe/pull/156) [`fea6fe7`](https://github.com/qlan-ro/mainframe/commit/fea6fe73a2f91bfc2e607ce117cc54e27d0e0818) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add in-app toast and system notifications for agent task completion, permission requests, and plugin events

- [#160](https://github.com/qlan-ro/mainframe/pull/160) [`cf230d8`](https://github.com/qlan-ro/mainframe/commit/cf230d8e940b3ce0fb19abc076e47e5dae6cb497) Thanks [@doruchiulan](https://github.com/doruchiulan)! - feat: handle protocol events for background agents, compacting status, and context usage

- [#165](https://github.com/qlan-ro/mainframe/pull/165) [`767ed2b`](https://github.com/qlan-ro/mainframe/commit/767ed2b4f93fd2d959ed2d8324037a856decb7c8) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Queued messages: send immediately to CLI stdin instead of holding until turn completes. Messages sent while agent is busy show a "Queued" badge. Users can edit (cancel + re-send) or cancel via the CLI's native cancel_async_message protocol. Badge clears and message repositions when the CLI processes it (tracked via uuid + isReplay).

- [#162](https://github.com/qlan-ro/mainframe/pull/162) [`58346d2`](https://github.com/qlan-ro/mainframe/commit/58346d2f9a217814241dfcce7e8fac48aac009f5) Thanks [@doruchiulan](https://github.com/doruchiulan)! - feat(desktop): session rename context menu, copy tool output, scroll to diff

- [#164](https://github.com/qlan-ro/mainframe/pull/164) [`a6b3d19`](https://github.com/qlan-ro/mainframe/commit/a6b3d19c65c4dd60cb06959f7f45bedea97e0c20) Thanks [@doruchiulan](https://github.com/doruchiulan)! - feat(todos): dependency picker, warning notifications, and toast improvements

- [#158](https://github.com/qlan-ro/mainframe/pull/158) [`105deb5`](https://github.com/qlan-ro/mainframe/commit/105deb59ffcc59076e32362d4ea8f63c576c6999) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add sorting options (by number, priority, type) to the tasks board columns

- [#161](https://github.com/qlan-ro/mainframe/pull/161) [`102eb0a`](https://github.com/qlan-ro/mainframe/commit/102eb0aa64042e6cb53809562c4222e44add7f7e) Thanks [@doruchiulan](https://github.com/doruchiulan)! - feat(todos): bigger titles, label autocomplete, and status change notifications

- [#167](https://github.com/qlan-ro/mainframe/pull/167) [`26b6bf7`](https://github.com/qlan-ro/mainframe/commit/26b6bf76e2e8f02c1dca1e11edd2257581ca74ff) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Show unread and waiting count badges on project filter pills and bold unread session titles

### Patch Changes

- [#168](https://github.com/qlan-ro/mainframe/pull/168) [`c04af83`](https://github.com/qlan-ro/mainframe/commit/c04af838d05cc96107996989345b037be82e289b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Restore composer draft persistence across chat switches and clean up drafts on archive

- [#153](https://github.com/qlan-ro/mainframe/pull/153) [`177be44`](https://github.com/qlan-ro/mainframe/commit/177be440aafc9170ef6c7aa7c27852bf370835fe) Thanks [@doruchiulan](https://github.com/doruchiulan)! - feat: replace slow JS content search with ripgrep for faster Find in Path on large projects. File name search now excludes .gitignore'd and binary files. Search palette is wider and resizable.

- [#157](https://github.com/qlan-ro/mainframe/pull/157) [`8b9ce57`](https://github.com/qlan-ro/mainframe/commit/8b9ce57a6dfcd5d2ba26817e347ebf29e9519aed) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Rename default session label from "New Chat" to "Untitled session" to match mobile

- Updated dependencies [[`fea6fe7`](https://github.com/qlan-ro/mainframe/commit/fea6fe73a2f91bfc2e607ce117cc54e27d0e0818), [`177be44`](https://github.com/qlan-ro/mainframe/commit/177be440aafc9170ef6c7aa7c27852bf370835fe), [`a46abf7`](https://github.com/qlan-ro/mainframe/commit/a46abf72d75c750d048ee90007a5b90a680ae27c), [`cf230d8`](https://github.com/qlan-ro/mainframe/commit/cf230d8e940b3ce0fb19abc076e47e5dae6cb497), [`a46abf7`](https://github.com/qlan-ro/mainframe/commit/a46abf72d75c750d048ee90007a5b90a680ae27c), [`767ed2b`](https://github.com/qlan-ro/mainframe/commit/767ed2b4f93fd2d959ed2d8324037a856decb7c8), [`a6b3d19`](https://github.com/qlan-ro/mainframe/commit/a6b3d19c65c4dd60cb06959f7f45bedea97e0c20), [`102eb0a`](https://github.com/qlan-ro/mainframe/commit/102eb0aa64042e6cb53809562c4222e44add7f7e)]:
  - @qlan-ro/mainframe-types@0.7.0
  - @qlan-ro/mainframe-core@0.7.0


### Minor Changes

- [#156](https://github.com/qlan-ro/mainframe/pull/156) [`fea6fe7`](https://github.com/qlan-ro/mainframe/commit/fea6fe73a2f91bfc2e607ce117cc54e27d0e0818) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add in-app toast and system notifications for agent task completion, permission requests, and plugin events

- [#160](https://github.com/qlan-ro/mainframe/pull/160) [`cf230d8`](https://github.com/qlan-ro/mainframe/commit/cf230d8e940b3ce0fb19abc076e47e5dae6cb497) Thanks [@doruchiulan](https://github.com/doruchiulan)! - feat: handle protocol events for background agents, compacting status, and context usage

- [#165](https://github.com/qlan-ro/mainframe/pull/165) [`767ed2b`](https://github.com/qlan-ro/mainframe/commit/767ed2b4f93fd2d959ed2d8324037a856decb7c8) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Queued messages: send immediately to CLI stdin instead of holding until turn completes. Messages sent while agent is busy show a "Queued" badge. Users can edit (cancel + re-send) or cancel via the CLI's native cancel_async_message protocol. Badge clears and message repositions when the CLI processes it (tracked via uuid + isReplay).

- [#164](https://github.com/qlan-ro/mainframe/pull/164) [`a6b3d19`](https://github.com/qlan-ro/mainframe/commit/a6b3d19c65c4dd60cb06959f7f45bedea97e0c20) Thanks [@doruchiulan](https://github.com/doruchiulan)! - feat(todos): dependency picker, warning notifications, and toast improvements


## 0.6.0


### Minor Changes

- [#138](https://github.com/qlan-ro/mainframe/pull/138) [`b56da45`](https://github.com/qlan-ro/mainframe/commit/b56da45561160ece252962cbaa9036a94f711c87) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add plugin action API and quick-create todo dialog (Cmd+T)

### Patch Changes

- [#145](https://github.com/qlan-ro/mainframe/pull/145) [`c328c9c`](https://github.com/qlan-ro/mainframe/commit/c328c9ccb6663f34663131e763c622f8e1eb221b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix composer draft preservation, kill launch processes on worktree archive, add copy relative path

- [#142](https://github.com/qlan-ro/mainframe/pull/142) [`511c44d`](https://github.com/qlan-ro/mainframe/commit/511c44d36cce05a9a4a8f40945b5751e7c5716f3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - fix: stop button now works when background subagents are running

  Send SIGINT to CLI child process on interrupt to bypass the blocked stdin
  message loop. Also prevent message loss from the interrupt race condition
  by waiting for the process to fully exit before respawning.

- [#149](https://github.com/qlan-ro/mainframe/pull/149) [`c3c97ed`](https://github.com/qlan-ro/mainframe/commit/c3c97ed495071064cf94399a1bde00922af3990d) Thanks [@doruchiulan](https://github.com/doruchiulan)! - fix: branch manager bugfixes — pull safety, conflict detection, remote checkout, abort reporting, view transitions

- [#145](https://github.com/qlan-ro/mainframe/pull/145) [`c328c9c`](https://github.com/qlan-ro/mainframe/commit/c328c9ccb6663f34663131e763c622f8e1eb221b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Scope launch process statuses and logs per worktree so different worktrees of the same project show independent running state

- [#144](https://github.com/qlan-ro/mainframe/pull/144) [`6402c0e`](https://github.com/qlan-ro/mainframe/commit/6402c0e8d12ce4de231a004627e0d01655a37010) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add image attachments, filtering, and improve start-session message in todos plugin

- Updated dependencies [[`c328c9c`](https://github.com/qlan-ro/mainframe/commit/c328c9ccb6663f34663131e763c622f8e1eb221b), [`b56da45`](https://github.com/qlan-ro/mainframe/commit/b56da45561160ece252962cbaa9036a94f711c87)]:
  - @qlan-ro/mainframe-types@0.6.0


### Minor Changes

- [#138](https://github.com/qlan-ro/mainframe/pull/138) [`b56da45`](https://github.com/qlan-ro/mainframe/commit/b56da45561160ece252962cbaa9036a94f711c87) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add plugin action API and quick-create todo dialog (Cmd+T)

- [#144](https://github.com/qlan-ro/mainframe/pull/144) [`6402c0e`](https://github.com/qlan-ro/mainframe/commit/6402c0e8d12ce4de231a004627e0d01655a37010) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add image attachments, filtering, and improve start-session message in todos plugin

### Patch Changes

- [#145](https://github.com/qlan-ro/mainframe/pull/145) [`c328c9c`](https://github.com/qlan-ro/mainframe/commit/c328c9ccb6663f34663131e763c622f8e1eb221b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Fix composer draft preservation, kill launch processes on worktree archive, add copy relative path

- [#149](https://github.com/qlan-ro/mainframe/pull/149) [`c3c97ed`](https://github.com/qlan-ro/mainframe/commit/c3c97ed495071064cf94399a1bde00922af3990d) Thanks [@doruchiulan](https://github.com/doruchiulan)! - fix: branch manager bugfixes — pull safety, conflict detection, remote checkout, abort reporting, view transitions

- [#145](https://github.com/qlan-ro/mainframe/pull/145) [`c328c9c`](https://github.com/qlan-ro/mainframe/commit/c328c9ccb6663f34663131e763c622f8e1eb221b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Scope launch process statuses and logs per worktree so different worktrees of the same project show independent running state

- [#146](https://github.com/qlan-ro/mainframe/pull/146) [`1cae6a5`](https://github.com/qlan-ro/mainframe/commit/1cae6a5aa923e14a45f851e4df5bd932c3c9040f) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Replace native HTML title tooltips with Radix tooltip components across the desktop app for consistent styling and behavior

- Updated dependencies [[`c328c9c`](https://github.com/qlan-ro/mainframe/commit/c328c9ccb6663f34663131e763c622f8e1eb221b), [`511c44d`](https://github.com/qlan-ro/mainframe/commit/511c44d36cce05a9a4a8f40945b5751e7c5716f3), [`c3c97ed`](https://github.com/qlan-ro/mainframe/commit/c3c97ed495071064cf94399a1bde00922af3990d), [`c328c9c`](https://github.com/qlan-ro/mainframe/commit/c328c9ccb6663f34663131e763c622f8e1eb221b), [`b56da45`](https://github.com/qlan-ro/mainframe/commit/b56da45561160ece252962cbaa9036a94f711c87), [`6402c0e`](https://github.com/qlan-ro/mainframe/commit/6402c0e8d12ce4de231a004627e0d01655a37010)]:
  - @qlan-ro/mainframe-core@0.6.0
  - @qlan-ro/mainframe-types@0.6.0


### Minor Changes

- [#138](https://github.com/qlan-ro/mainframe/pull/138) [`b56da45`](https://github.com/qlan-ro/mainframe/commit/b56da45561160ece252962cbaa9036a94f711c87) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add plugin action API and quick-create todo dialog (Cmd+T)

### Patch Changes

- [#145](https://github.com/qlan-ro/mainframe/pull/145) [`c328c9c`](https://github.com/qlan-ro/mainframe/commit/c328c9ccb6663f34663131e763c622f8e1eb221b) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Scope launch process statuses and logs per worktree so different worktrees of the same project show independent running state


## 0.5.0


### Minor Changes

- [#124](https://github.com/qlan-ro/mainframe/pull/124) [`b180a50`](https://github.com/qlan-ro/mainframe/commit/b180a500b98c16a63069e4b97c93b0c755b62e55) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add Claude Agent SDK adapter as second builtin plugin alongside CLI adapter

- [#125](https://github.com/qlan-ro/mainframe/pull/125) [`97ebe7c`](https://github.com/qlan-ro/mainframe/commit/97ebe7cedb7a5f999d58795dd8378befe78f95ab) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add Codex builtin adapter plugin — OpenAI Codex CLI integration via app-server JSON-RPC protocol with interactive approvals, streaming events, and session management

- [#136](https://github.com/qlan-ro/mainframe/pull/136) [`cd326c6`](https://github.com/qlan-ro/mainframe/commit/cd326c65a1d73d35379624fcc8065ded83969803) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Support ${VAR:-default} variable expansion in launch.json for environment-driven port configuration

- [#135](https://github.com/qlan-ro/mainframe/pull/135) [`5c19f6f`](https://github.com/qlan-ro/mainframe/commit/5c19f6f04de7597744ee09d32b958a6e893c1329) Thanks [@doruchiulan](https://github.com/doruchiulan)! - feat: support enabling and attaching worktrees mid-session

  When a chat already has a running CLI session, enabling or attaching a worktree now stops the session, migrates CLI session files to the worktree's project directory, and respawns with --resume.

### Patch Changes

- [#123](https://github.com/qlan-ro/mainframe/pull/123) [`7d3bb30`](https://github.com/qlan-ro/mainframe/commit/7d3bb307275ed19cff61d0176074aa730dd2a569) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Keep WebSocket subscriptions alive for background chats so permission requests and status updates are not silently dropped when the user switches tabs. Emit chat.updated when permissions are enqueued/resolved so displayStatus correctly reflects 'waiting' state.

- [#119](https://github.com/qlan-ro/mainframe/pull/119) [`d59bafe`](https://github.com/qlan-ro/mainframe/commit/d59bafeef10fd3336060746c74ea11b24af82e7e) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Use the provided branch name for the worktree directory instead of a chatId prefix

- [#131](https://github.com/qlan-ro/mainframe/pull/131) [`a54c3c4`](https://github.com/qlan-ro/mainframe/commit/a54c3c4b4a89bc26949a3a10b20a50d3e2c1f0b2) Thanks [@doruchiulan](https://github.com/doruchiulan)! - feat: add inline session rename via PATCH endpoint and pencil button

- [#134](https://github.com/qlan-ro/mainframe/pull/134) [`851ec20`](https://github.com/qlan-ro/mainframe/commit/851ec2015077de39717c16cdd13a2cc0f1fb038d) Thanks [@doruchiulan](https://github.com/doruchiulan)! - feat: add todo-reader skill for querying project todos via sqlite3

- Updated dependencies []:
  - @qlan-ro/mainframe-types@0.5.0


### Patch Changes

- [#123](https://github.com/qlan-ro/mainframe/pull/123) [`7d3bb30`](https://github.com/qlan-ro/mainframe/commit/7d3bb307275ed19cff61d0176074aa730dd2a569) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Keep WebSocket subscriptions alive for background chats so permission requests and status updates are not silently dropped when the user switches tabs. Emit chat.updated when permissions are enqueued/resolved so displayStatus correctly reflects 'waiting' state.

- [#137](https://github.com/qlan-ro/mainframe/pull/137) [`3707218`](https://github.com/qlan-ro/mainframe/commit/37072188f8917544bba3bad9857af4829d6e9332) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Allow OAuth/SSO redirects to complete inside the sandbox webview instead of opening in the system browser. Persist webview sessions across app restarts via a dedicated Electron partition.

- [#135](https://github.com/qlan-ro/mainframe/pull/135) [`5c19f6f`](https://github.com/qlan-ro/mainframe/commit/5c19f6f04de7597744ee09d32b958a6e893c1329) Thanks [@doruchiulan](https://github.com/doruchiulan)! - feat: support enabling and attaching worktrees mid-session

  When a chat already has a running CLI session, enabling or attaching a worktree now stops the session, migrates CLI session files to the worktree's project directory, and respawns with --resume.

- [#131](https://github.com/qlan-ro/mainframe/pull/131) [`a54c3c4`](https://github.com/qlan-ro/mainframe/commit/a54c3c4b4a89bc26949a3a10b20a50d3e2c1f0b2) Thanks [@doruchiulan](https://github.com/doruchiulan)! - feat: add inline session rename via PATCH endpoint and pencil button

- Updated dependencies [[`b180a50`](https://github.com/qlan-ro/mainframe/commit/b180a500b98c16a63069e4b97c93b0c755b62e55), [`97ebe7c`](https://github.com/qlan-ro/mainframe/commit/97ebe7cedb7a5f999d58795dd8378befe78f95ab), [`7d3bb30`](https://github.com/qlan-ro/mainframe/commit/7d3bb307275ed19cff61d0176074aa730dd2a569), [`d59bafe`](https://github.com/qlan-ro/mainframe/commit/d59bafeef10fd3336060746c74ea11b24af82e7e), [`cd326c6`](https://github.com/qlan-ro/mainframe/commit/cd326c65a1d73d35379624fcc8065ded83969803), [`5c19f6f`](https://github.com/qlan-ro/mainframe/commit/5c19f6f04de7597744ee09d32b958a6e893c1329), [`a54c3c4`](https://github.com/qlan-ro/mainframe/commit/a54c3c4b4a89bc26949a3a10b20a50d3e2c1f0b2), [`851ec20`](https://github.com/qlan-ro/mainframe/commit/851ec2015077de39717c16cdd13a2cc0f1fb038d)]:
  - @qlan-ro/mainframe-core@0.5.0
  - @qlan-ro/mainframe-types@0.5.0


## 0.2.4

### Fixes

- Fix live session diffs and context.updated timing (#100)
- Only update session updatedAt on user message send (#99)
- Prevent stale messages when switching projects (#98)
- Deduplicate display messages by id to prevent assistant-ui crash (#96)

## 0.2.3

### Features

- Branch management popover (#92)
- Add LSP proxy for Monaco editor language features (#80)
- Add Find in Path content search from file tree (#79)
- Add reveal-in-tree for open editor files (#82)
- Add Cmd+Left/Right back/forward navigation in editor (#83)
- Derive session diffs from messages, improve branch diffs (#78)
- Add pino-pretty config for dev scripts (#81)

### Fixes

- Allow image-only messages by relaxing MessageSend schema (#93)
- Auto-refresh editor when agent edits the open file (#88)
- Prevent chat message text from overflowing container (#89)
- Restore nav-history code lost in PR #82 merge (#85)
- Allow Enter to send messages while response is in progress (#76)

### Chores

- Set up Changesets for version management (#87)
- Bump the dependencies group (#84)
- Bump pnpm/action-setup from 4 to 5 (#74)
- Add WIP disclaimer and Cloudflare Tunnel guide (#77)

## 0.2.2

### Features

- Add minimize button and toggle behavior to side panels (#73)
- Auto-refresh launch config dropdown on agent writes and window focus (#72)
- Move file view collapse button to pane header with expand strip (#71)
- Move fullview plugin buttons to left rail (#70)
- Auto-refresh file tree on agent writes, window focus, and manual trigger (#69)
- Handle deleted worktrees gracefully (#65)
- Improve tool display for Claude CLI sessions (#64)
- Copy session ID on session right-click (#51)
- Open external URLs in system browser (#56)
- Mobile view toggle for sandbox preview (#49)

### Fixes

- Preserve agent label in task groups and stable session list order (#68)
- Recover chat state after project switch and restore release notes (#67)
- Recognize Agent tool and update better-sqlite3 for Electron 41 (#66)
- Resolve multiple Changes tab bugs (#63)
- Preserve selected session when switching projects (#62)
- Show AskUserQuestion Q&A as inline chat messages (#61)
- Show skill name instead of full path in session context (#60)
- Simplify permission mode management (#59)
- Recover missed responses after tab/project switch (#58)
- Coerce numeric env values to strings in launch config schema (#57)
- Allow sending messages while agent is running (#52)
- Validate cwd before spawn, dynamic CSP for Electron (#53)
- Draft releases and deduplicate changelog (#54)

### Chores

- Bump dependencies (#55, #48, #47, #46, #45)
- macOS code signing + notarization (#50)

## 0.2.1

### Fixes

- Launch env isolation, imported sessions, macOS permissions (#43)
- Dev data dir, env vars, editor save, bottom panel fixes (#42)

## 0.2.0

### Features

- Tunnel self-check verification, named tunnel switch, fd leak fix (#41)
- Import external agent sessions (#29)
- File viewing improvements + Docker fixes (#28)
- Daemon distribution — Docker, standalone binary, CLI pairing (#26)
- Mobile companion app — tunneling, permissions, launch configs (#24)
- UX improvements — CLI path, dotfiles, context menu, selection (#20)
- DisplayMessage pipeline for client-ready messages (#19)
- Full-screen overlay when daemon connection is lost (#18)
- Custom commands infrastructure (#16)
- Replace Electron file picker with daemon-side directory browser (#14)
- Playwright E2E test suite (#9)

### Fixes

- Tunnel auth bypass via localhost exemption (#40)
- Defer CLI process spawn until first message (#22)
- Tutorial flow — action-gated steps, no overlay, modal-aware (#15)
- Sandbox security, scoping, and test coverage (#17)

### Chores

- Remove Docker support (#38)
- Electron-builder publish to non-draft release (#37)
- Repair all release pipelines (#36)
- Rename packages from @mainframe/* to @qlan-ro/mainframe-* (#35)
- Publish types to GitHub Packages (#34)
- WS event router, hook split, and stale-socket fix (#13)

## 0.1.0

Initial public release.

### Features

- Multi-session management with tabbed navigation
- Claude CLI adapter with full session lifecycle (start, resume, interrupt)
- Permission gating — review and approve each tool use before execution
- Live context window usage and cost tracking
- Session history replay via Claude CLI `--resume`
- Skills support — extend agents with project-specific tools and instructions
- Agent subagent tracking (left panel Agents tab)
- Keyboard-first navigation
- Dark theme with per-adapter accent colors
