# @qlan-ro/mainframe-client-core

## 0.2.0

### Minor Changes

- [#1368](https://github.com/qlan-ro/mainframe/pull/1368) [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Let agents call an API with your key without showing them the key. Add passwords, tokens and keys on the new Credentials page in Settings and choose which hosts each one works for. When an agent wants to use one for the first time in a chat, Mainframe asks you in a separate window on your Mac. Mainframe then makes the request itself and removes the key from the answer.
  
  Credentials stay in the system keychain, and Mainframe tells you when it is locked. On a computer without a keychain, Mainframe asks before it saves a credential to a file without encryption. This also covers automation tokens and webhook secrets.

- [#1368](https://github.com/qlan-ro/mainframe/pull/1368) [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Hand off a chat to another of your workers, or to someone in a shared project. The conversation, unpushed commits and uncommitted changes go along. Before anything is sent, you review what goes and what stays behind, with a warning about files that look like secrets. The Git changes can be up to 50 MB.
  
  A chat you hand to your own worker opens there and leaves the old place in the sidebar. A person first accepts the chat and picks one of their own workers. You can take the offer back until they have it. An agent can suggest a hand-off, and you confirm or decline it in the chat.
  
  Chats that run in the project folder can be handed off or moved when the project also has Mainframe worktrees. The review shows commit IDs correctly when Git is set to show signatures in the log. A chat that arrives from another worker no longer shows its worktree folder as a new file in the project.
  
  Cloning a project removes the hidden partial copy that an earlier clone left in the same folder when the app stopped halfway.

- [#1368](https://github.com/qlan-ro/mainframe/pull/1368) [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Keep a project's documents and pages in its artifact library. Agents can save files from a chat as a private draft and change it later. You can compare an agent's change with the version before it, then keep or undo it.
  
  In a shared project, publish a draft when it is ready. Members can comment on it, compare versions and review the version you ask them to. Interactive HTML pages run only when you start them, and you choose for each version whether a page may use the network, save data, or use forms, dialogs and downloads.

- [#1368](https://github.com/qlan-ro/mainframe/pull/1368) [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add bots to your projects. Every project has a coordinator, and you can add specialists with their own instructions, skills and memory. Mention a bot with @ in any session of the project and read its answer there. The coordinator can suggest a question for a specialist, and nothing runs until you approve it. You can turn these suggestions off.
  
  A bot can belong to one project or to all your projects, and you choose which of your workers it runs on. Home has a personal assistant that can pass a request to a project's coordinator.
  
  In a shared project, the owner can also create a shared bot on a project worker that is set up to run one. Everyone with access to that worker can use the bot and read its conversations. Only the person who asked can stop a run or answer its permission requests.
  
  Try again on an approved question to a bot also works after you've written more in the chat.

- [#1368](https://github.com/qlan-ro/mainframe/pull/1368) [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Projects now hold your sessions, tasks, bots and artifacts in one place. Create a project from a name alone and link folders when you need them. Several projects can use the same folder, and removing a link never deletes files. A new session can use more than one of a project's folders.
  
  Home and every project have an Overview and a Chat. The Overview shows what needs you, tasks, artifacts and recent activity. Home covers all your projects, next to your plan for today.
  
  The window has a new layout. The sidebar groups sessions by project and includes the sessions on your other workers. The left rail and the session tabs are gone. Automations and Setup Advisor are in the title bar's More menu, and Settings and your account are at the bottom of the sidebar. The chat header names the open session, and you can click it to search and switch. ⌘W goes back to the previous chat, and ⌘1 to ⌘9 open the first nine sessions in the sidebar.

- [#1368](https://github.com/qlan-ro/mainframe/pull/1368) [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Run sessions on your own Linux server. Add worker installs Mainframe there over SSH, helps you set up Claude Code or Codex, and connects to it. If a step fails, you see why and can retry from that step. Use Run on in a new session to choose where it runs. If a worker is offline, its sessions stay in the sidebar, greyed out.
  
  With Mainframe Cloud, a project owner can add a worker for a shared project. That server also needs an HTTPS proxy, and the setup explains how to add one.
  
  On a remote worker, you can send one text file from your Mac along with a message, up to 128 KB.

- [#1368](https://github.com/qlan-ro/mainframe/pull/1368) [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Work on a project with other people through Mainframe Cloud. Sign in from the account menu and invite people with a single-use link. Members share tasks, project instructions and knowledge, and each person keeps their own private sessions, notes and drafts.
  
  You can share a session with chosen members or the whole project. They read it live while its worker is online, and they can continue from it in a private copy. The title bar shows who can read a session, and you can stop sharing at any time.
  
  This needs a version of Mainframe that is set up with a Mainframe Cloud address. Without one, private projects, bots and your own workers still work, and you don't need an account for them.
  
  A shared session is listed as Shared session until it has a title of its own.

- [#1368](https://github.com/qlan-ro/mainframe/pull/1368) [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Talk to your sessions, bots and personal assistant on the desktop and the phone, with your own OpenAI key. In Live, a voice talks with you and sums up the agent's answers. In Exact, you press to talk and hear the answer word for word. You can talk to a shared bot once the project's owner allows it.
  
  You can also have any reply read aloud in your device's own voice, which needs no key. On the desktop, Settings has a Voice page for keys, the voice and its speed.

### Patch Changes

- [#1375](https://github.com/qlan-ro/mainframe/pull/1375) [`c17fcb9`](https://github.com/qlan-ro/mainframe/commit/c17fcb946d7ffcbbc61a73e56575195884e98ea9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Switching a long chat to Claude and back to Codex no longer makes Codex forget the conversation.
  
  A slash command or skill sent together with a file or a long paste now runs in Claude Code and Antigravity chats.
  
  In a shared project, a bot no longer follows your old private project instructions when a delegated task's result comes back.
  
  A message waiting for background agents now offers Send now even when an older task result is stuck ahead of it.
  
  After you switch a chat to another provider, the new agent is told when an earlier file edit was refused or failed, instead of being told it was made.
  
  When you switch a chat to another provider, the agent's current task list is now passed on, including Claude tasks and Codex or Antigravity plans.
  
  Archiving the last chat in a folder no longer closes the terminals, tabs and dev servers of a new session you have open there.
  
  The "Back to" line shown when a chat returns to an earlier provider now names the model you picked.
  
  Project settings on a server now show the shared project's members and workers when you matched that server's project to it through Run on, and invitations go to that shared project.
  
  A question to a bot, or a proposal you approve, on one device now also appears in the same chat open on your other devices.
  
  Files and local server addresses in a reply from a shared bot, or from a bot on another worker, now show as plain text instead of opening something on your own computer.
  
  After a restart, a waiting permission shows its tool and details again, and a waiting plan shows its text, Keep planning and the permission choices.
  
  On the phone, "Fork from here" appears under the newest reply as soon as the turn finishes.
  
  On the phone, Send works again as soon as an archived session you have open is restored.
  
  Command output, file contents and other tool results in a chat now appear and copy exactly as they were printed, including leading spaces and tags.
  
  Pressing Enter in the tag menu now applies the highlighted tag instead of creating a new one from what you typed.
  
  Pressing Escape while renaming or recoloring a tag cancels only that change and keeps the tag menu open.
  
  A fork or side chat now opens beside the session you started it from, even if you switch to another one before it is ready.
  
  Text and files from a new session you discarded no longer reappear in the next one.
  
  An imported session keeps the name shown in the import dialog.
  
  A new session waits for the branch you just picked before it starts, and tells you if the switch didn't happen.
  
  A brief connection problem no longer resets the folder and worktree you chose for a new session.
  
  Adding another folder to a new session keeps the screenshots, notes and session mentions in your message.
  
  The @ file list now shows files created, renamed or deleted since you last searched.
  
  A chat you continued in a terminal shows the new messages when you reopen it in Mainframe.
  
  A permission request from a workflow agent stays open after the main reply ends, so the workflow can continue once you answer.
  
  Helper agents, full tool output and workflow details from before a provider switch or a cleared context open again.
  
  Switching provider in a fork whose first reply was cut off keeps that first message and its work.
  
  Switching a new fork to another provider and back keeps the effort you picked and removes the outdated switch notice.
  
  Archiving a session and deleting its worktree no longer deletes the branch it started on when the session had switched to another branch; both branches stay and you are told.
  
  Queued messages in a chat that switched provider are shown again after a restart, paused until you resume them.
  
  A message sent while a chat's worktree is being created now waits for the worktree instead of being cut off partway.
  
  The context meter now uses the new model's limit after you switch models in a Claude chat, instead of keeping the old one until the next turn ends.
  
  Attaching a chat to a worktree while its agent is still starting no longer leaves a second agent running in the old folder.
  
  Export as Markdown now saves the file to your Downloads folder in the desktop app, and says why if it could not.
  
  A setting you change on a coordinator just before opening its chat no longer shows the old value afterwards.
  
  Find in a chat now highlights the word it found in your own messages and scrolls to it, also when it was hidden behind Read more.

- [#1374](https://github.com/qlan-ro/mainframe/pull/1374) [`c29062a`](https://github.com/qlan-ro/mainframe/commit/c29062a0b2a3e2ccf65da6f6bf92d3a43657419c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Open folder in the worktree menu opens the worktree's folder.
  
  A new session sends its first message even when the chosen model does not have your default effort level. It uses the level the picker shows.
  
  A permission mode you choose in a new session while another provider is loading is kept.
  
  The Compact conversation button in the context card works for Claude sessions.
  
  When a session refuses a change of permission mode, effort or feature, the app says so and shows the reason.
  
  Antigravity chats without a chosen model keep the thinking level of the model they run on, and start even if your preferred level isn't available there.
  
  The context meter no longer shows an old number after you switch a chat to another provider or approve a plan with Clear context. It fills in again when the new session reports its usage.
  
  SVG, HEIC and other images an agent cannot read directly are now passed to it as files, so the message no longer fails.

- [#1375](https://github.com/qlan-ro/mainframe/pull/1375) [`c17fcb9`](https://github.com/qlan-ro/mainframe/commit/c17fcb946d7ffcbbc61a73e56575195884e98ea9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Multi-line values exported from your shell profile now reach agents and terminals whole.
  
  The desktop app's log now records why something failed, including the error, code and path.
  
  Changing the update channel now checks for updates right away, so the update button no longer offers a version from the old channel.
  
  The window keeps its size and position when you quit with it slightly past the left edge of the screen.
  
  Diff tabs are now read-only, so you can no longer type changes there that could never be saved.
  
  In a chat without a project, files now open from the computer the chat runs on and are marked read-only, instead of accepting edits that could not be saved.
  
  In a Markdown file's preview, links to other files and to headings now work, and images stored next to the file are shown.
  
  If a GitHub sync is interrupted, the sync report now keeps the task text that the sync had already replaced.
  
  Unlinking a GitHub repository while an import or publish is running no longer leaves tasks paired with issues from the old repository.
  
  The Result value of an automation's event trigger now says what it holds: how the chat session ended, what the other automation's last step returned, or the error it stopped with.
  
  Automations that start when another automation finishes or fails no longer offer a Chat value, which was always blank.
  
  Automations that start when a chat session finishes no longer start for the chats of automation steps or for tasks an agent delegates, so they can't restart themselves through those chats.
  
  Adding a result or form field to an earlier automation step no longer changes which value a later step sends.
  
  Review opened from a new session now shows and commits the changes in the folder or worktree chosen for that session, not the project's main folder.
  
  Importing GitHub issues now tells you how many were imported and why each of the others was not.
  
  The GitHub button on the Tasks board no longer stays on "syncing…" after a sync started on another device has ended, and the tasks that sync changed now load.
  
  A full disk or a crash while saving no longer erases your list of paired computers, and the app tells you when pairing, renaming or removing one could not be saved.
  
  Review now updates the open diff when the file changes again, and keeps your comments on their lines.
  
  You can now comment on a line in Review from the keyboard: put the cursor on it, or select lines, and press Enter.
  
  The changes button now updates after a commit in Review and when the agent finishes a turn.
  
  The changes button stays visible while the agent edits, and Mainframe scans the repository less often.
  
  If you close Review or switch sessions during a commit, a message now tells you whether the commit succeeded.
  
  You can now save a token for an HTTP request step in an automation, and each HTTP step keeps its own token. The token is deleted when you save the automation without that step, or delete the automation. A run whose token is missing says to connect it again.
  
  The command preview in an automation now shows where values are filled in and warns when quotes would stop that.
  
  Adding a question to an Ask me step after removing another no longer makes two questions share one answer.
  
  Removing a question from an Ask me step no longer hides the questions that depended on it.
  
  A Run command step set to run in the worktree now runs where the nearest earlier agent step worked, instead of always failing.

- [#1381](https://github.com/qlan-ro/mainframe/pull/1381) [`3ff64ff`](https://github.com/qlan-ro/mainframe/commit/3ff64ff1c63ac875bc8d8d8b36cebf08356b0fec) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Claude now asks for approval while it plans in an Interactive or Auto-Edits chat, and so does a helper it starts in plan mode. Before, commands could run without asking.
  
  On Claude Code older than 2.1.300, a running chat can no longer switch to Unattended. A chat started in Unattended and then changed to Interactive or Auto-Edits can't turn on plan mode there. Mainframe tells you to update Claude Code or start the session again.
  
  When a running chat can't change its model, permission mode or plan mode, Mainframe now says why.
  
  An automation's agent step shows the permission mode and model its run will use, including the defaults you saved in Settings.
  
  An automation's agent step moved from Auto to a provider without Auto now runs as Interactive.
  
  A chat you continue on another of your workers keeps its model, permission mode, plan mode, pin, tags, pull requests and bookmarks. It never gets a freer permission mode than it had.

- [#1368](https://github.com/qlan-ro/mainframe/pull/1368) [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The phone app shows the projects, bots and sessions of all your paired workers in one list. If a worker is offline, only its own chats are unavailable. You can talk to your bots, approve or decline what a coordinator suggests, and read the drafts an agent saved.
  
  With Mainframe Cloud, you can also sign in on the phone and use shared bots. To join a project or take over a chat, use Mainframe on your computer.

- [#1382](https://github.com/qlan-ro/mainframe/pull/1382) [`2c482cd`](https://github.com/qlan-ro/mainframe/commit/2c482cd02c82bc45736fd1ffa471c3e1d07f2da7) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A new session on the phone runs with the settings you chose. Retrying a failed first message, or changing the defaults on the computer, no longer swaps them. A quick double tap on the permission button no longer picks a mode, and a new session you left and reopened keeps its plan mode and model.
  
  The phone no longer loses a message without telling you. If the conversation reloads or the app restarts before a message is delivered, the message goes back to the message box. This also holds when you write something else while it is being sent. The phone says when it may have arrived anyway, and when its photos are gone. Sending it again unchanged does not deliver it twice or start a second session, and another first message does not land in a session that already started. A message that comes back keeps its quote and the sessions it names. A message that did arrive no longer comes back as unsent, and leaves the message box when the conversation shows it.
  
  A message you send, or a Stop, right after the connection returns goes out at once, also when an earlier attempt to connect hangs. Other chats open while photos still upload. A held message shows again if the phone closed the conversation while sending it.

- [#1384](https://github.com/qlan-ro/mainframe/pull/1384) [`80a513b`](https://github.com/qlan-ro/mainframe/commit/80a513bddea88543aa41dee23da445f37b069ca6) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A commit from Review now takes only the files Review lists. If the files changed after the list was loaded, nothing is committed: Review shows the updated list and keeps your message. The list also follows the work of other sessions in the same folder. A repository cloned inside your project is no longer added to the commit, and a renamed file no longer hides another change from the list. A file you marked as viewed counts as not viewed again once it changes.
  
  The shortcuts that switch sessions no longer work behind an open dialog, and ⌘W works again while the session panel floats over the chat. When the session changes behind Review, your message no longer carries over to the other session's files.
  
  Review can now continue a stopped rebase, and finish a merge where you kept your own version of every file. While a rebase is stopped, the Branch view says so instead of showing no changes.
  
  A new branch or worktree now starts at the commit you are on when no branch is checked out, so it includes the commits you just made.

- [#1383](https://github.com/qlan-ro/mainframe/pull/1383) [`ede7602`](https://github.com/qlan-ro/mainframe/commit/ede76027021bcbb7ce2a6feae83cb9397962ce08) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Work now happens in the folder you chose, or fails with a message, instead of quietly using another one.
  
  A task your agent hands off runs in the folder its own session works in, also when a project has several folders, and gets the session's additional folders. Agents can start a new worktree from a branch with characters such as #, @, + or accented letters in its name.
  
  In an automation, a command needs a project and no longer runs in the project you added last when "All projects" is chosen. Read file, Write file and Append steps with a short path use the project's folder. Steps that need no folder, such as web requests, also work when you have no project.
  
  Before the first message of a session set to another worktree or folder, the Files panel, the editor, the @ and / menus, the Codex model settings and Launch use that worktree or folder.

- [#1374](https://github.com/qlan-ro/mainframe/pull/1374) [`c29062a`](https://github.com/qlan-ro/mainframe/commit/c29062a0b2a3e2ccf65da6f6bf92d3a43657419c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Unsaved file edits no longer overwrite newer work by accident. When you come back to a file with an unsaved edit and the file has changed since, the editor says so and lets you choose. Choosing Keep mine is remembered until the file changes again. After a lost connection, open files show what changed in the meantime.
  
  Unsaved edits survive quitting, updating and a crash. The file opens with your edit and its unsaved mark, even if you had closed its tab. If there is no room to keep a copy of an edit, Mainframe tells you to save the file.
  
  The editor tells you when an open file was deleted on disk, and saving creates it again. Saving replaces a file in one step, also in an automation, so a failed save no longer leaves it empty or cut short.

- [#1376](https://github.com/qlan-ro/mainframe/pull/1376) [`0b62e5f`](https://github.com/qlan-ro/mainframe/commit/0b62e5f7985743aa77c37e722b6cad99de733512) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A dev server that is still running after its worktree was deleted now stays in the Launch section and in the phone's Sandbox, where you can stop it.
  
  The desktop launch console now keeps the line breaks a process prints, so error traces and startup banners are readable.
  
  Starting a session from a task now uses your default provider and its plan mode setting instead of always using Claude.
  
  Mainframe now warns you when you close a task whose dependencies are still open.
  
  Starting a session from a task now attaches the task's images to the message.
  
  Deleting a task, or clearing completed tasks, now also removes its attached files from disk.
  
  GitHub sync no longer removes a task's labels when your account cannot set labels on the repository.
  
  A Run command or Read file step set to treat its output as Lines can now be used in Repeat for each, and an If on it offers the list comparisons.
  
  An automation that waits past midnight inside an If or loop on today's date now continues in the branch it started, instead of switching to the other one.
  
  Mainframe now opens right away when an automation was interrupted partway, and finishes that automation's remaining steps in the background.
  
  Pressing Escape in an automation text field now closes the suggestion list and keeps it closed, so the next Enter starts a new line.
  
  The Automations sidebar now shows "Needs you" only when an automation has a question for you or its agent waits for your permission, not while its agent works or a Wait step runs.
  
  When Codex asks to change files, the permission card now names each file and shows the changes in its details.
  
  Codex chats now ask you before running a tool from your own MCP server that needs approval, instead of declining it. In Unattended mode the tool runs without asking.
  
  When Codex asks for network access, the permission card now names the site.
  
  Quitting or updating the app now gives agents time to shut down, so a dev server they started no longer keeps running.
  
  You can switch provider, or to a model that restarts the session, while a command from before an app restart is still running.
  
  A dev server or other background command that survived a restart is no longer shown as stopped when the agent's process closes, and it no longer blocks approving a plan with Clear context.
  
  A session opened in an existing worktree now remembers which project folder it belongs to, so archiving, moving or recreating that worktree works in the right repository.
  
  A skill sent as the first message of a new Codex chat now runs, even when the skill list is still loading.
  
  A message sent right after stopping an unresponsive Claude turn now starts a new turn instead of staying paused in the queue.
  
  A chat saved without a permission mode now shows Interactive, the mode its agent really runs in, instead of your current default.
  
  After you change provider defaults in Settings, an open chat keeps showing the effort and Fast settings its agent is really using.
  
  Reopening and saving an automation no longer breaks a variable that is followed directly by text, such as `.log`.
  
  Inside a Repeat within a Repeat, automation steps can now use the outer item as well as the inner one. In text there, `$item` now means the item of the outermost Repeat, and `$item_2` that of the next one in.
  
  A Claude workflow that ends while you are disconnected or in another chat now shows as finished when you return.
  
  A chat you opened while offline now loads by itself when the connection returns.
  
  Find in chat now scrolls to the matching words in long replies instead of the middle of the reply.
  
  The first Enter in Find now shows the match the bar counts as current instead of jumping to the oldest one.
  
  Closing Find in chat now returns the keyboard to where you were, or to the message field.
  
  Temporary chats no longer offer to move to a new worktree, which used to restart the agent with no memory of the conversation.
  
  When an agent shows an image again at the same path, the new message shows the current picture, and an image that failed once is tried again.
  
  File links with a line number such as src/a.ts#L42 in a reply open the file at that line.
  
  Links to files in the project root with a line number, such as package.json:12, open the file at that line.
  
  You now get the Session Error alert, also on your phone, when an agent's process dies in the middle of a turn.
  
  A turn that has to be forced to quit after you press Stop now shows as stopped instead of as an error.
  
  Reopening a chat whose agent crashed no longer leaves a process running after the chat goes idle.
  
  The context meter now updates after Claude compacts an idle chat.
  
  Automation steps that use Codex now run the skill you pick with / at the start of the prompt.
  
  Long automation notifications now reach your phone, shortened to fit.
  
  Tapping an automation notification on your phone now opens the agent's session.
  
  If the network is not ready when Mainframe starts, remote access now keeps trying until it connects.
  
  Removing a credential now also ends the requests that were waiting for it.
  
  Removing a paired device now also closes the connections it has open.
  
  A session that starts with only an image or file can now be shared, and one sent after a stopped reply no longer keeps the session from being moved.
  
  Tasks delegated from a chat without a project now run in that chat's folder, so the helper agent sees its files and saves its work there.
  
  Codex chats show pictures from connected tools as pictures and their text as plain text.
  
  Files that Codex creates or deletes show their content in the chat.
  
  Reopening, forking and restoring Codex chats, listing Codex skills and generating titles use the Executable Path from Settings.
  
  Edits by Codex helper agents show their changes after a reload.
  
  Earlier steps of a Codex sub-agent can be opened, searched and exported.
  
  The phone no longer shows an alert or plays a sound for the chat you are already reading.
  
  Sessions that finished or began to wait for you while the app was disconnected are now marked unread when it reconnects.
  
  The phone's Sandbox now shows and controls the servers of the folder its session works in, so a worktree's server is no longer mixed up with the main project's.
  
  Pairing an SSH worker again while you are using it now reconnects the app to it, without switching away and back.
  
  Adding a worker by an address you already paired on the desktop now renews that worker instead of listing it twice.
  
  Agents and terminal programs can now ask to control other Mac apps, such as Finder; macOS asks you before it allows each app.
  
  Accented letters now show and copy correctly in the built-in terminal on Macs whose shell files set no language.
  
  The built-in terminal now follows your own oh-my-zsh dotenv plugin settings.
  
  If another Mainframe background service already runs on this computer, the app now says the port is taken and connects once its own service has started.

- [#1379](https://github.com/qlan-ro/mainframe/pull/1379) [`e11ef03`](https://github.com/qlan-ro/mainframe/commit/e11ef039577dcd11a6aee9595bd66b5b99c19728) Thanks [@doruchiulan](https://github.com/doruchiulan)! - What you type goes where you are looking. Opening a session no longer puts the cursor in the chat beside it, Tab stays inside the Create project window, and ⌘T puts the cursor in the new tab's address bar. Ctrl+Tab switches chats from a terminal, and a half-typed address survives a switch to another app and no longer moves along to another session.
  
  Enter picks the highlighted file or command from the @ and / lists while the agent works, and no longer sends the message while files are still being searched. The highlight stays on the item you chose, and the list scrolls with the arrow keys. Sending two files with the same name no longer crashes the window.

- [#1385](https://github.com/qlan-ro/mainframe/pull/1385) [`35c2705`](https://github.com/qlan-ro/mainframe/commit/35c27052ee85a3df8ea219c3eab2307f637e8c5a) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A Claude chat in Unattended no longer stops when Claude Code's own safety checks ask for permission. Mainframe answers and the agent carries on, on Claude Code 2.1.345 or later. If such a command deletes files, Mainframe allows it only when it does nothing else, and every path is written out in full and lies inside the project or a temp folder, and none is a `.git`, a git checkout or worktree, or a folder directly around one. Otherwise it refuses and tells the agent how to write the delete safely. Questions, plan approvals, and anything your own ask rules, your PreToolUse hooks or your organisation want confirmed still wait for you. This guards against accidents in the commands Claude Code stops. Claude Code runs most ordinary deletes without asking, so Mainframe never sees or checks them.
- Updated dependencies [[`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9), [`070a28e`](https://github.com/qlan-ro/mainframe/commit/070a28e9970ab0bce7b66beb829e0d4e50aec120), [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9), [`c17fcb9`](https://github.com/qlan-ro/mainframe/commit/c17fcb946d7ffcbbc61a73e56575195884e98ea9), [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9), [`c17fcb9`](https://github.com/qlan-ro/mainframe/commit/c17fcb946d7ffcbbc61a73e56575195884e98ea9), [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9), [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9), [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9), [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9), [`80a513b`](https://github.com/qlan-ro/mainframe/commit/80a513bddea88543aa41dee23da445f37b069ca6), [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9), [`ede7602`](https://github.com/qlan-ro/mainframe/commit/ede76027021bcbb7ce2a6feae83cb9397962ce08), [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9), [`0b62e5f`](https://github.com/qlan-ro/mainframe/commit/0b62e5f7985743aa77c37e722b6cad99de733512), [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9), [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9)]:
  - @qlan-ro/mainframe-types@2.18.0

## 0.1.0

### Minor Changes

- [#1352](https://github.com/qlan-ro/mainframe/pull/1352) [`86db8dd`](https://github.com/qlan-ro/mainframe/commit/86db8dd896c38a82b359422b04ff4e53f0362541) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Show the HTML pages and images an agent mentions. With the new "Show files in the chat" setting on, they appear under its reply. With it off, open one from its path; the phone now opens them too. File paths look and behave like other links: hovering one shows its full path with a Copy button instead of a preview. HTML previews load on the phone. Its menu can reveal the file in Finder.
  
  Links to a local server work on the phone, where a reply containing one used to blank the chat: a tap opens the server through a tunnel. On a remote daemon the tunnel link keeps its path, opens once its address is likely to resolve, and shows and copies the tunnel's address.
  
  On the phone, tap any file path to read the file over the chat. Hold a link, or a file named on a tool row, for its full address or path and the actions the desktop menu has: open it, stop its tunnel, or copy the link or path.
  
  Select text in a reply on the phone and the menu offers Quote again, next to Copy and Look Up.

### Patch Changes

- [#1311](https://github.com/qlan-ro/mainframe/pull/1311) [`b8e36d4`](https://github.com/qlan-ro/mainframe/commit/b8e36d4f1801af8b323f7127e6820996711caf28) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Mobile push notifications keep arriving after the daemon restarts: a paired phone's push token is now saved with the device instead of only in memory, so the phone no longer has to reopen the app before it gets notified again. Removing a server on the phone now asks that daemon to stop pushing to it, and a token Expo rejects is also removed from the saved copy. A provider setting this build cannot read, such as an effort level saved by a newer version, no longer discards the other provider settings (executable path, system prompt, default model). When two quota updates arrive together, the newer one is the one saved and shown. A timer that fires just as it is replaced no longer undoes a desktop activity report or sends a file change twice.

- [#1322](https://github.com/qlan-ro/mainframe/pull/1322) [`43f1765`](https://github.com/qlan-ro/mainframe/commit/43f176537928265cc8b5990f54dc4c93e6b9fba8) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Keep a streaming reply on screen while it arrives. The last line no longer blanks and starts its reveal again when the daemon updates a reply's sources before its text, and an open thought stays open.
- Updated dependencies [[`062e0f5`](https://github.com/qlan-ro/mainframe/commit/062e0f5260f802503edc437e2142e78d308156f3), [`f802f0f`](https://github.com/qlan-ro/mainframe/commit/f802f0fbc8e90405f083a12e4c7130a8a85ac943), [`6c9c2a2`](https://github.com/qlan-ro/mainframe/commit/6c9c2a25075cb02fab16063ed0c3eb4b54fcb4f5), [`1ea1979`](https://github.com/qlan-ro/mainframe/commit/1ea19797234875cb0e003eae8c89e8868b457d5d), [`412c6ca`](https://github.com/qlan-ro/mainframe/commit/412c6cad802c04da39d613ddad1d1ccfad4fb058), [`7c42c7d`](https://github.com/qlan-ro/mainframe/commit/7c42c7dd8c5eb45566594d8e55b6546166e53e86), [`c047cdd`](https://github.com/qlan-ro/mainframe/commit/c047cdd8bca84486ad675b4ff19f4c7ce9c9971f), [`cef1aec`](https://github.com/qlan-ro/mainframe/commit/cef1aece24cd4d0eb3ad59bb05d9f3538f08846f), [`f8c1286`](https://github.com/qlan-ro/mainframe/commit/f8c1286c1bce810d3035fc24a9daef3792959ec7), [`92d0e4f`](https://github.com/qlan-ro/mainframe/commit/92d0e4fe63fbfb43f78519234b90299a3e32167d), [`46fa1be`](https://github.com/qlan-ro/mainframe/commit/46fa1beb6c702eb76ccf89367ba63921373559da), [`2edaf21`](https://github.com/qlan-ro/mainframe/commit/2edaf210a2fee9e4beea698d4be6b89ffce6512d), [`4bddadb`](https://github.com/qlan-ro/mainframe/commit/4bddadb6cd691ffaf18ab1d26f8a433ec31d152c), [`1d6a35b`](https://github.com/qlan-ro/mainframe/commit/1d6a35bf6b6a6ec7e9c5cebe120c70b95a9633d7), [`866cb00`](https://github.com/qlan-ro/mainframe/commit/866cb007e1c1f3fd1c8f36b9d4d2beb7ece3f2ac), [`26dd25b`](https://github.com/qlan-ro/mainframe/commit/26dd25bb731e0ab677d588a67d93d0b373cc3f1b), [`0ddf245`](https://github.com/qlan-ro/mainframe/commit/0ddf245643731b9d3548bb9079a6e047420e7db5), [`53dcb3e`](https://github.com/qlan-ro/mainframe/commit/53dcb3e8f436f59dd6f67259754c591dafc6354b), [`db0b753`](https://github.com/qlan-ro/mainframe/commit/db0b753d7702f4e147a037304ad77e84d8fb53a8), [`3724775`](https://github.com/qlan-ro/mainframe/commit/3724775b16b9e983ec6241ce800c71ddabd78c33), [`7de33a7`](https://github.com/qlan-ro/mainframe/commit/7de33a7418e4773e4614cc173a07f4c9310fe032), [`0dc2af9`](https://github.com/qlan-ro/mainframe/commit/0dc2af9b16b61ad8a83689007b7635d83cdeded5), [`cbd81c8`](https://github.com/qlan-ro/mainframe/commit/cbd81c837d236b3ba6171f66b633f0e82fb89ae4), [`abd524e`](https://github.com/qlan-ro/mainframe/commit/abd524ecf329786cdb0bb56c71d33998a68f3dd1), [`6cec33f`](https://github.com/qlan-ro/mainframe/commit/6cec33f5e87ff6d64955d9ad8b7d01f81575584b), [`3ba3e11`](https://github.com/qlan-ro/mainframe/commit/3ba3e11316b93f9fe129ba597de9d5c43efb8191), [`f9d26b8`](https://github.com/qlan-ro/mainframe/commit/f9d26b83e8378a010ed3f707ba38969c790306ea), [`7046b45`](https://github.com/qlan-ro/mainframe/commit/7046b4565f463d880fe6a1413895e9a3815097d7), [`3d89b38`](https://github.com/qlan-ro/mainframe/commit/3d89b389a054e29338efd5df470290d46aeefcf0), [`8df1397`](https://github.com/qlan-ro/mainframe/commit/8df1397ba783c4c439428442c3290a16e1ee2c05), [`304b594`](https://github.com/qlan-ro/mainframe/commit/304b5949b5091086e33c174c7780a52c23d158d9)]:
  - @qlan-ro/mainframe-types@2.17.0
