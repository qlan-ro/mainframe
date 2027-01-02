# @qlan-ro/mainframe-types

## 2.18.0

### Minor Changes

- [#1368](https://github.com/qlan-ro/mainframe/pull/1368) [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Automations are harder to set up wrong. You can create one only when every step and trigger is filled in, and the editor takes you to what is missing. Automations you already saved with empty steps keep running.
  
  A new webhook automation connects its webhook right away and shows the address and secret to copy. Choices such as where a command runs are now saved. Before, the editor showed a choice it had not saved, and the run failed. A run that asks you something says Waiting at once. The list shows each automation's project, and a failed load offers Retry. File steps and file previews now leave out Mainframe's own folders.
  
  Automations of a removed project no longer keep starting and failing. They start again when you add the same folder.

- [#1386](https://github.com/qlan-ro/mainframe/pull/1386) [`af72c1f`](https://github.com/qlan-ro/mainframe/commit/af72c1f0c97c9295157413e9835578ed6be666b3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Automations show what needs an answer, what failed and what runs next. Start or stop a run from the list and open a recent run under its name. The editor previews schedules and lets you choose which project's sessions start an automation. Existing session triggers still listen to every project.
  
  A run shows upcoming steps, also inside the pass or branch it is in, readable results and questions you can answer with the keyboard. After a failure, the steps that never started stay visible. A result too long to send with the run opens with Show all. Open a failed step in the editor to fix it.
  
  A schedule set in the hour the clock skips in spring now runs when that hour ends. An automation with a one-off trigger that already ran can be edited and saved. An automation whose project was removed no longer shows a next run. An automation opens on its latest run even while the webhook of another one still has to be connected.

- [#1444](https://github.com/qlan-ro/mainframe/pull/1444) [`5a2f00e`](https://github.com/qlan-ro/mainframe/commit/5a2f00e6c0b0f1772f5fddb28723884219d04dc6) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Every bot has a face now, on your computer and on your phone. It replaces the letter beside a bot's name at the top of its chat, and it also stands in the @ list, beside each answer from a bot and in the list of bots in a project's settings. Bots in one project get different faces, and so do the coordinators of different projects. To give a bot another one, open its settings and press the face.

- [#1441](https://github.com/qlan-ro/mainframe/pull/1441) [`5171964`](https://github.com/qlan-ro/mainframe/commit/517196486d54f7613b65d42d48cfbf9c40e6bebf) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A bot that belongs to no project is now one bot with one chat, instead of a copy in every project. A new bot asks where it belongs: this project or no project. In Projects they have their own group on the desktop. On the phone they are under Personal, next to your assistant.
  
  You can still mention such a bot from Home and from any project's chat. It keeps working in its own folder, and learns the project's name, instructions and folder from your question.
  
  The chats you had with these bots in your projects stay readable. The bot starts one new chat of its own.

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A session you haven't used for a week says when you last did and offers "Catch me up": what is done, what is open and what you decided, in three short points.

- [#1386](https://github.com/qlan-ro/mainframe/pull/1386) [`af72c1f`](https://github.com/qlan-ro/mainframe/commit/af72c1f0c97c9295157413e9835578ed6be666b3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Start typing before choosing a project. Review proposed edits above the message box, keep your answers when skipping the rest of a questionnaire, and recover failed messages beside the draft. The microphone adds words to the draft for review before sending. Edit a queued message by taking it back into the draft. Stop returns all of them, with their files.
  
  Attach a task without replacing your draft, preview model and effort together, and choose a worktree when another session is using your folder. During a voice conversation, the empty message box shows what is being said. After you pick a command or skill with /, it shows which arguments that command takes.
  
  If neither Claude Code nor Codex is on your computer, a new session offers to install one and sign you in.

- [#1377](https://github.com/qlan-ro/mainframe/pull/1377) [`070a28e`](https://github.com/qlan-ro/mainframe/commit/070a28e9970ab0bce7b66beb829e0d4e50aec120) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Computer Use lets an agent see and control one Mac app you approve, such as the one your project builds. It is off until you switch it on in Settings, and it needs a Mac of your own. Mainframe then starts a small helper app that comes with it. The helper asks you to confirm, and the settings page leads you through the two macOS permissions the helper needs.
  
  An agent asks for one app at a time, in a panel on the Mac's screen. You choose whether it may only look or also click and type, and whether to always allow that app. Pressing a button or a key that may send, delete, publish or buy something needs its own approval, each time. Mainframe itself, other coding agents, terminals, code editors, automation, launcher and remote desktop apps, password managers and System Settings are always blocked.
  
  Each chat uses the app with its own model. In Settings you can choose one model for all of them, for example a quick one. The chat then hands it a goal, and the panel names the provider that gets the pictures and the one that gets the report. Temporary and side chats always use their own model.
  
  The strip above the message field says what waits for your approval or which app is in use, and has a Stop button. Each look and action is one line in the chat, without pictures or typed text. The phone shows the same state and can stop it, but not approve it.

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Sessions that a usage limit stopped say when they continue and do so by themselves at the reset, or go on with another agent that has room. Several stops send one notification. After a restart, one notice continues the sessions it cut off, and each chat says when that was. A command the restart cut off no longer comes back as a permission request, while a request you had not answered does. A session whose agent is signed out offers Sign in and then goes on. When you stop one delegated task, the main agent hears of it at once. A server left running no longer keeps an answered session spinning: its card names the command and the port. A message sent into running work says so until the agent has read it, and Take back returns it to the message box. In Unattended a question waits ten minutes and then the agent goes on with its recommended answer, or decides itself. Wait for me or beginning to answer stops that, and a list shows what was decided without you, where Change sends another answer.

- [#1368](https://github.com/qlan-ro/mainframe/pull/1368) [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Let agents call an API with your key without showing them the key. Add passwords, tokens and keys on the new Credentials page in Settings and choose which hosts each one works for. When an agent wants to use one, Mainframe asks you in a separate window on your Mac, unless you allowed it in every session before. Mainframe then makes the request itself and removes the key from the answer.
  
  Credentials stay in the system keychain, and Mainframe tells you when it is locked. On a computer without a keychain, Mainframe asks before it saves a credential to a file without encryption. This also covers automation tokens and webhook secrets.

- [#1368](https://github.com/qlan-ro/mainframe/pull/1368) [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Hand off a chat to another of your workers, or to someone in a shared project. The conversation, unpushed commits and uncommitted changes go along. The dialog opens on the worker you used last and shows what goes and what stays behind before anything is sent. A new file that looks like a secret can stay behind with one click. The Git changes can be up to 50 MB.
  
  A chat moves to your own worker in the background while you work on something else, and you can cancel until it is handed over. It then leaves its old place in the sidebar. If a worker goes offline, the chat goes on in one place only. Keep Mainframe open until the move is done. A person first accepts the chat and picks one of their own workers. You can take the offer back until they have it. An agent can suggest a hand-off, and you confirm or decline it in the chat.
  
  Chats that run in the project folder can be handed off or moved when the project also has Mainframe worktrees. The review shows commit IDs correctly when Git is set to show signatures in the log. A chat that arrives from another worker no longer shows its worktree folder as a new file in the project.
  
  Cloning a project removes the hidden partial copy that an earlier clone left in the same folder when the app stopped halfway.

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Keep keys out of your chats. A key you paste into a message is held back, and you can save it as a credential whose name takes its place. When a service refuses a saved key, the step says so, and you can replace the key on the spot. The agent then tries again once. When a program needs a key, the agent asks with one field, and Mainframe writes it to `.env.local`, which Git ignores.
  
  Pair… in Connections opens a temporary address by itself and shows it with a code that renews itself. Cancel, or leaving the page, closes that address again. When you sign in to a provider on a worker, Mainframe sees that you are done. Settings no longer explain CLIProxyAPI before you have used it, and ask for a default provider only when you have more than one.

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - The Mac tells you what your agents do while you are in another app. A banner names the session that asks, finished or failed, and a press opens it. Sessions that end within a minute share one banner, which names the ones that failed. If another computer goes away while agents work on it and isn't back after five minutes, you get one banner for that too. The switches in Settings, Notifications now cover banners and pushes to your phone.
  
  ⌘Q asks before it stops working sessions or an automation that is due soon. Close window, like the red button, closes only the window and lets them go on. A click in the Dock brings it back.
  
  Select text in another app and choose Services, New session in Mainframe. A new session opens with the text quoted.
  
  When a session's computer doesn't answer, its page says since when, how many agents were working there, and whether your own internet is the problem. One line at the bottom of the list replaces the cloud on every session.

- [#1368](https://github.com/qlan-ro/mainframe/pull/1368) [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Keep a project's documents and pages in its artifact library. Agents can save files from a chat as a private draft and change it later. You can compare an agent's change with the version before it, then keep or undo it.
  
  In a shared project, publish a draft when it is ready. Members can comment on it, compare versions and review the version you ask them to. Interactive HTML pages run only when you start them, and you choose for each version whether a page may use the network, save data, or use forms, dialogs and downloads.

- [#1368](https://github.com/qlan-ro/mainframe/pull/1368) [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add bots to your projects. Every project has a coordinator, and you can add specialists with their own instructions, skills and memory. Mention a bot with @ in any session of the project and read its answer there. The coordinator can suggest a question for a specialist, and nothing runs until you approve it. You can turn these suggestions off.
  
  A bot can belong to one project or to all your projects, and you choose which of your workers it runs on. Home has a personal assistant that can pass a request to a project's coordinator.
  
  In a shared project, the owner can also create a shared bot on a project worker that is set up to run one. Everyone with access to that worker can use the bot and read its conversations. Only the person who asked can stop a run or answer its permission requests.
  
  Try again on an approved question to a bot also works after you've written more in the chat.

- [#1368](https://github.com/qlan-ro/mainframe/pull/1368) [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Projects now hold your sessions, tasks, bots and artifacts in one place. Create a project from a name alone and link folders when you need them. Several projects can use the same folder, and removing a link never deletes files. A new session can use more than one of a project's folders.
  
  Home and every project have an Overview and a Chat. The Overview shows what needs you, tasks, artifacts and recent activity. Home covers all your projects, next to your plan for today.
  
  The window has a new layout. The sidebar groups sessions by project and includes the sessions on your other workers. The left rail and the session tabs are gone. Automations and Setup Advisor are in the title bar's More menu, and Settings and your account are at the bottom of the sidebar. The chat header names the open session, and the Search button beside it finds another one. ⌘W goes back to the previous chat, and ⌘1 to ⌘9 open the first nine sessions in the sidebar.

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - An answer you read on one device is read on all of them. The worker now remembers it, for the desktop app and the phone. A session left open while nobody is at the window stays unread elsewhere.

- [#1368](https://github.com/qlan-ro/mainframe/pull/1368) [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Run sessions on your own Linux server. Add worker installs Mainframe there over SSH, helps you set up Claude Code or Codex, and connects to it. If a step fails, you see why and can retry from that step. Setup goes on when you close its window, and Mainframe tells you when it needs you. Use Run on in a new session to choose where it runs. If a worker is offline, its sessions stay in the sidebar, greyed out.
  
  With Mainframe Cloud, a project owner can add a worker for a shared project. That server also needs an HTTPS proxy, and the setup explains how to add one.
  
  On a remote worker, you can send one text file from your Mac along with a message, up to 128 KB.
  
  A question that is still open when you switch to another worker closes without doing anything. It never removes a key, branch or task from the worker you went to.

- [#1368](https://github.com/qlan-ro/mainframe/pull/1368) [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Review comments now stay on their lines until you send them. You can edit or remove them and send them all to the agent in one message. They are still there if you close Review or a send fails.
  
  In a merge conflict, Ask agent to resolve writes a message with the conflicted files for you to check and send. Aborting a merge or rebase asks first. So does switching the branch of a folder where a delegated agent or a side chat works, also from a new session. The branch menu puts working in a new worktree first, marks branches that are not pushed and says why an action is unavailable. A push, merge, rebase, rename or new branch that fails after you closed the menu or opened another session still tells you. Creating and switching branches works with older Git versions, such as 2.39 and 2.43.
  
  Clicking + on a line outside the current selection comments on that line instead of the lines you selected earlier. Comments are no longer sent to a delegated task's read-only chat. Mainframe tells you and keeps them.

- [#1368](https://github.com/qlan-ro/mainframe/pull/1368) [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Work on a project with other people through Mainframe Cloud. Sign in from the account menu and invite people with a single-use link. Members share tasks, project instructions and knowledge, and each person keeps their own private sessions, notes and drafts.
  
  You can share a session with chosen members or the whole project. They read it live while its worker is online, and they can continue from it in a private copy. The title bar shows who can read a session, and you can stop sharing at any time.
  
  This needs a version of Mainframe that is set up with a Mainframe Cloud address. Without one, private projects, bots and your own workers still work, and you don't need an account for them.
  
  A shared session is listed as Shared session until it has a title of its own.

- [#1368](https://github.com/qlan-ro/mainframe/pull/1368) [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Talk to your sessions, bots and personal assistant on the desktop and the phone, with your own OpenAI key. In Live, a voice talks with you and sums up the agent's answers. In Exact, you press to talk and hear the answer word for word. You can talk to a shared bot once the project's owner allows it.
  
  You can also have any reply read aloud in your device's own voice, which needs no key. On the desktop, Settings has a Voice page for keys, the voice and its speed.

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - When a session ends while you aren't looking at it, one short sentence says what came out: in the phone's notice, on the session's card and in a list on Home, failed sessions first. It uses the model that names sessions and follows the same setting.

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Home says under Activity what automations did since yesterday: first what failed, then what did not run and why, then the results. A row goes once you open or dismiss it. An automation whose agent asks something stands in Needs you.
  
  A new automation runs once when your Mac is back after it was off or asleep, however many times it missed. The run says when it was due and why it is late. Automations you already have keep their setting.
  
  Create opens the new automation, which offers Try it now. The run starts with what the agent wrote, and Change the request leads back to it.
  
  A failed step shows what it sent or ran, with the values of that run filled in. A missing value is marked “empty” and names the step it should have come from. Stored tokens never appear there.
  
  When an automation fails, your phone gets one silent notice with the step and the reason, and no “Task Complete” from the agent inside it. A tap opens the run with its steps, where you can run it again or stop it.
  
  A file you take out of the message box is also removed from the worker that had it already.
  
  What a session asks about is named from its own folder: “Edit src/app.ts” in place of the whole path.
  
  Each current Claude model says in a few words what it is good for, on one line of the phone’s list.

- [#1368](https://github.com/qlan-ro/mainframe/pull/1368) [`9c3ab74`](https://github.com/qlan-ro/mainframe/commit/9c3ab74a87497bd7394844d9d5d3cf331dfa23a9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Clicking a running launch process opens its console instead of stopping it. Stop is now a separate button. A project without launch configurations offers to set them up.
  
  Files with unsaved edits are marked on their tab, and previews fill the pane. In the editor, hover and Go to definition come back on their own after a lost connection. Lists that can't load say so and offer Retry instead of looking empty, and search tells you when it failed. The folder picker uses the path you typed even if you did not press Enter. Its search shows each match as soon as the worker finds it.
  
  Mainframe is faster with many sessions, because a change in one no longer reloads the whole list.
  
  Mainframe's checks for changed files no longer lock the repository, so an agent's Git commands don't fail because of them in very large projects.
  
  In the editor, clicking a result in Find all references goes to its line, also when the file is already open. Back and Forward stay within the current project or worktree instead of opening files from another one.
  
  Saved copies of chat history are limited to about 1 GB in total, so very long chats no longer fill the disk.
  
  Removing a large worktree is no longer stopped halfway. Creating a worktree for a project whose folder was moved no longer brings back an empty folder at the old place.

### Patch Changes

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A bot you ask with @ works in your session's folder, so it can read the changes you are working on. A line above the buttons says so. A quote, file or task in the message box goes along with the question. The bot always asks before it changes anything, and its permission request stands above your message box instead of in a row of its own in the sidebar.
  
  A bot's settings have one text for what it should know, its Instructions. A memory you wrote for a bot earlier stays and the bot still gets it. The coordinator keeps My instructions and Memory.
  
  In a shared project, Home and the project's page also tell you when a teammate finishes a task you made, comments on a task you made or have, or finishes a review you asked for.
  
  When you talk to an agent, it knows that you spoke and will hear the answer. It looks up a name that voice got wrong, and answers in a few short sentences without paths or code.
  
  When the agent loses a Mac app because the Mac was locked, the app quit or you pressed Stop, one line above the message box says so, with Continue. A request for an app that nobody answered leaves such a line too. After Continue the agent asks you for the app again.

- [#1386](https://github.com/qlan-ro/mainframe/pull/1386) [`af72c1f`](https://github.com/qlan-ro/mainframe/commit/af72c1f0c97c9295157413e9835578ed6be666b3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A permission card names the file an agent wants to change, for Claude and Codex, and shows the lines the way the chat does. With several files it says how many. A file outside the folder the chat works in keeps its whole path, so a file of the main checkout and its copy in a worktree read apart. A space at the end of a name, two in a row, and any character you can’t see or could take for another are spelled out. It says when a write empties a file, when a file is only moved or deleted, and that a file Codex creates or moves can replace one that is already there.
  
  Permissions tell you that Codex runs commands in the project folder without asking under Auto-Edits. The model picker spells out Fast mode and Adaptive thinking.
  
  While you talk, the lines in the message box move with your voice, and Listening stays while the microphone is on. If nothing comes from the microphone, it says No sound and names it.
  
  The context card offers Compact only when the agent can do it, and says when Claude compacts by itself. In a narrow message box the ring drops its number.
  
  The / list says what Claude's own commands do even before Claude has described them. Find names who said each match and when, also in messages that aren't loaded.

- [#1386](https://github.com/qlan-ro/mainframe/pull/1386) [`af72c1f`](https://github.com/qlan-ro/mainframe/commit/af72c1f0c97c9295157413e9835578ed6be666b3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A task you handed to another agent shows how long it took, also when it finished after the agent that started it moved on. Pointing at a button with a cut-off name shows one tooltip with the whole name instead of two. Closing the tab of a running launch keeps it closed. In a diff, a changed word is one mark, not a row of beads.
  
  A changed file name in a merge window, a failed update, the warning under a branch name and the empty workspace each say what they need to without breaking over two lines.
  
  When you pick a folder on another of your computers, the list includes the folders you used there with Claude Code or Codex. Both computers need this version.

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

- [#1484](https://github.com/qlan-ro/mainframe/pull/1484) [`fbe9885`](https://github.com/qlan-ro/mainframe/commit/fbe9885e9c7ee5a6480f4ea1f2f4d9fb9480991a) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Interactive pages with Saved data keep changes across reloads and when you close the artifact. Two windows can save different entries without erasing each other's work. The warning clears when a save succeeds. Empty links leave the page in place.

- [#1440](https://github.com/qlan-ro/mainframe/pull/1440) [`58de669`](https://github.com/qlan-ro/mainframe/commit/58de669b391575c68fcddc6f3b7c8123e6e11d6c) Thanks [@doruchiulan](https://github.com/doruchiulan)! - In Home you mention a project's coordinator by its full name, such as "@larder-web Coordinator". Type part of either name to find it. Each coordinator is listed once.
  
  Your message goes straight into that coordinator's own conversation, with its attachments, quotes, notes, tasks and references. Home keeps one line, "Sent to larder-web / Coordinator", that opens the conversation and gets a dot when the answer is there. If the message can't be sent, your draft stays in Home.
  
  The choice between Ask, Continue in project and Delegate is gone. Chats started that way stay readable.

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - What you start, pin, hand off, share and archive is called a session everywhere. Chat is the place where you read and write, a side chat, or talking with a bot. A helper is a sub-agent, named after its provider when that is another one, such as "Codex sub-agent".
  
  Messages that say something failed name the worker, Mainframe, Claude Code or Codex, and say what you can do. They no longer speak of a daemon, a CLI or a project root. "Use CLI setting" is now "Use Claude Code's setting" or "Use Codex's setting".
  
  When a session's worktree or transcript was deleted, the card is shorter, and its last button says what it does: Archive, or Discard for a temporary session. Every permission request is refused with Deny.

- [#1386](https://github.com/qlan-ro/mainframe/pull/1386) [`af72c1f`](https://github.com/qlan-ro/mainframe/commit/af72c1f0c97c9295157413e9835578ed6be666b3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Find waiting sessions first, answer requests from the list and undo an archive. Open a project to start a session, manage workers in Settings and review queued messages one at a time. Pair by scanning a code from Remote access or `mainframe pair`, and choose whether request details appear in notifications. A short command can then be allowed or rejected from the lock screen.
  
  When two devices answer the same request, the one whose answer wasn't used now says so. A session that failed keeps saying so when the agent refuses the next message.
  
  A session archived on the phone leaves the list at once, and its worker archives it only when the time for Undo has passed and nothing new happened in it. An older worker is asked to update first. The phone asks first when archiving would stop work, and says when a side chat is deleted with the session. For a session with a worktree, the phone shows what the worker's safety check found and offers to delete the worktree only when nothing would be lost.
  
  When a launch asked something while the phone was away, the console on the phone now shows the question before you can type an answer.

- [#1375](https://github.com/qlan-ro/mainframe/pull/1375) [`c17fcb9`](https://github.com/qlan-ro/mainframe/commit/c17fcb946d7ffcbbc61a73e56575195884e98ea9) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Running a launch configuration whose port is already taken now says so instead of showing the other server's app. Docker Compose and Podman configurations still attach to containers that are already up, and a restart waits for the old server to let go of its port.
  
  When a launch script crashes, the other servers it started are stopped too.
  
  Stopping a remote preview while it is still connecting no longer shows a tunnel error.
  
  A remote preview whose tunnel dies gets a new one by itself, and says so when it can't.
  
  Closing a remote localhost tab and opening it again right away no longer fails.
  
  If the background service stops, the app now starts it again and shows why it went down.
  
  Reloading the window now ends the programs that were running in its terminal tabs.
  
  The app now repeats a failed 'at the desk' report within seconds, so your phone stops getting alerts while you work at the Mac.
  
  While you work on a paired computer from the desktop app, that computer now holds back its phone alerts. They stay held back until nobody is at any of the computers that work with it.
  
  Launch configurations your agent adds or changes show up in the list without switching chats.
  
  After the background service restarts or the connection drops, a dev server that no longer runs shows as stopped, on the desktop and on the phone.

- [#1386](https://github.com/qlan-ro/mainframe/pull/1386) [`af72c1f`](https://github.com/qlan-ro/mainframe/commit/af72c1f0c97c9295157413e9835578ed6be666b3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Open a task to read it, start a session, and return to the session from the task. Quick task keeps a draft when you close it and can create several tasks from a pasted list. Teammates can save different fields without overwriting each other.
  
  Today can finish a task for the team. The Tasks board sorts by orders such as Newest first or Most urgent first. Project pages separate work in progress from open tasks, and you can add several folders at once.

- [#1384](https://github.com/qlan-ro/mainframe/pull/1384) [`80a513b`](https://github.com/qlan-ro/mainframe/commit/80a513bddea88543aa41dee23da445f37b069ca6) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A commit from Review now takes only the files Review lists. If the files changed after the list was loaded, nothing is committed: Review shows the updated list and keeps your message. The list also follows the work of other sessions in the same folder. A repository cloned inside your project is no longer added to the commit, and a renamed file no longer hides another change from the list. A file you marked as viewed counts as not viewed again once it changes.
  
  The shortcuts that switch sessions no longer work behind an open dialog, and ⌘W works again while the session panel floats over the chat. When the session changes behind Review, your message no longer carries over to the other session's files.
  
  Review can now continue a stopped rebase, and finish a merge where you kept your own version of every file. While a rebase is stopped, the Branch view says so instead of showing no changes.
  
  A new branch or worktree now starts at the commit you are on when no branch is checked out, so it includes the commits you just made.

- [#1383](https://github.com/qlan-ro/mainframe/pull/1383) [`ede7602`](https://github.com/qlan-ro/mainframe/commit/ede76027021bcbb7ce2a6feae83cb9397962ce08) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Work now happens in the folder you chose, or fails with a message, instead of quietly using another one.
  
  A task your agent hands off runs in the folder its own session works in, also when a project has several folders, and gets the session's additional folders. Agents can start a new worktree from a branch with characters such as #, @, + or accented letters in its name.
  
  In an automation, a command needs a project and no longer runs in the project you added last when "All projects" is chosen. Read file, Write file and Append steps with a short path use the project's folder. Steps that need no folder, such as web requests, also work when you have no project.
  
  Before the first message of a session set to another worktree or folder, the Files panel, the editor, the @ and / menus, the Codex model settings and Launch use that worktree or folder.

- [#1485](https://github.com/qlan-ro/mainframe/pull/1485) [`ad5e2d3`](https://github.com/qlan-ro/mainframe/commit/ad5e2d384df59b0d690f10d106a6995d6bbfe3aa) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Work that still runs is no longer ended without a word. A session with background agents, commands or planned wake-ups is not closed for being idle. While agents or commands run in it, it can't move to another worktree, computer or provider, and the message says why. If only scheduled work would end, switching the provider lists it and asks first. Removing a project or discarding a session leaves the commands of other sessions in the same folder alone.
  
  Servers and links stop when their session goes. That covers a session that moves to another folder, a discarded session, a server whose first process had already ended, and the link of a server tab once no app has been connected for 30 minutes. Your own terminals stay open when a session changes folder, and emoji no longer shift the text in them.

- [#1386](https://github.com/qlan-ro/mainframe/pull/1386) [`af72c1f`](https://github.com/qlan-ro/mainframe/commit/af72c1f0c97c9295157413e9835578ed6be666b3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Search Settings and choose defaults for new sessions. A credential request now also shows in the session that asks, and you can allow it once or in every session. A plugged-in Mac can stay awake while remote access is on. Project settings now show who can read each note and give each bot its own page.
  
  Setup Advisor says how to apply each suggestion. It can also put the steps you select in a new session's message for an agent to carry out. You run steps that need credentials yourself.

- [#1386](https://github.com/qlan-ro/mainframe/pull/1386) [`af72c1f`](https://github.com/qlan-ro/mainframe/commit/af72c1f0c97c9295157413e9835578ed6be666b3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Search conversations and changed files, read archived sessions before restoring them, and filter sessions across projects. Undo an idle session archive and check a worktree before deleting it. Search stays fast in projects with thousands of sessions. An update that waits for a restart keeps unsent drafts and starts no new work on the way. Files attached to a draft are named afterwards and have to be added again. A failed update says why and can be downloaded again. A project's bots are grouped into yours and shared ones. The card of a failed session says why it failed. Settings of a project on another worker open from its menu, after a switch to that worker. The sidebar also shows provider limits together, warns about the one that runs out first and keeps requests and connection notices out of the way.

- [#1426](https://github.com/qlan-ro/mainframe/pull/1426) [`d4f9890`](https://github.com/qlan-ro/mainframe/commit/d4f9890c7cd2c8f33bb07d08007bb6e5deb862cd) Thanks [@doruchiulan](https://github.com/doruchiulan)! - A message you send now reaches the agent at once, also when only background agents or workflows are running and when older messages wait in the queue. Before, it waited in the queue until they finished. The message box says when a message would wait for background agents, and the phone offers Steer in every chat that has messages. A message that has to wait, for compaction for example, says what it waits for and can be taken back.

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
  
  Removing a paired device now also closes the connections it has open. Its old access stays ended when you pair it again.
  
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

- [#1386](https://github.com/qlan-ro/mainframe/pull/1386) [`af72c1f`](https://github.com/qlan-ro/mainframe/commit/af72c1f0c97c9295157413e9835578ed6be666b3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Open the session menu from the chat title. Search the conversation you’re typing in, quote a numbered point or side chat reply, and add comments directly from an edit.
  
  The session panel groups agents started together. Press ⌘I to open it and use the arrow keys to move through its rows. Its header counts queued and scheduled work. Clicking a failed launch opens its output. Use the arrow beside it to start it again.

- [#1386](https://github.com/qlan-ro/mainframe/pull/1386) [`af72c1f`](https://github.com/qlan-ro/mainframe/commit/af72c1f0c97c9295157413e9835578ed6be666b3) Thanks [@doruchiulan](https://github.com/doruchiulan)! - Add comments from files and Review to your next message, along with selections from pictures and web pages.
  
  Search Files, reopen a closed tab and switch branches from the list. Preview merge conflicts before changing your files, with the branch that deleted a file. If Mainframe can't check a merge, it says so and lets you merge anyway.
  
  While you work in the workspace, ⌘W closes the open tab and ⇧⌘[ and ⇧⌘] step through the tabs. A tab that breaks no longer takes the others with it. Close pane asks before it ends a terminal.
  
  A session open in the workspace has the same menu as in the chat column, and you rename it in its tab.
  
  Launches run in a real terminal: you can type into them, ⌃C stops them and full-screen programs follow the size of the panel. A failed preview opens its console so you can see what went wrong. Removing a project now stops its launches.
  
  A new web tab lists the servers running in your project and the last addresses you opened.
  
  Update all is gone from the branch menu. The row under New branch names the next step for your branch, such as Pull 3 commits.
  
  A new web tab opens a local page by itself once its server answers. In the terminal, a button by the selected text adds it to your message.
  
  Viewers show a file's folder, size and dimensions beside its name. Click a row of a table to read its long values in place and comment on it.
  
  The file tree lines names up by level and marks changed files. In the file search, Enter opens the first match. Files with the same name show their folder in their tabs.
  
  A comment on code marks the lines it covers while you drag and write.
